import { createHash } from 'node:crypto';

const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const maxBackupBytes = 8 * 1024 * 1024;

export function readCadBackupConfig(env) {
 const repo=env.BRS_BACKUP_REPO?.trim(), token=env.BRS_BACKUP_TOKEN?.trim();
 const projectIds=[...new Set((env.BRS_BACKUP_PROJECT_IDS??'').split(',').map(s=>s.trim()).filter(Boolean))];
 if(!repo||!token||!projectIds.length||projectIds.length>20||
    !/^[a-z0-9-]+\/[a-z0-9_.-]+$/i.test(repo)||!projectIds.every(id=>uuid.test(id))||
    /\/(?:dom-na-hvoinoy|chatgpt-archive)$/i.test(repo))return null;
 return {repo,token,projectIds};
}

export async function backupCadProjects({pool,repo,token,projectIds,fetcher=globalThis.fetch}) {
 const config=readCadBackupConfig({BRS_BACKUP_REPO:repo,BRS_BACKUP_TOKEN:token,BRS_BACKUP_PROJECT_IDS:projectIds?.join(',')});
 if(!config)throw new Error('BRS backup is not configured');
 const api='https://api.github.com/repos/'+config.repo;
 const request=(suffix,options={})=>fetcher(api+suffix,{
  ...options,redirect:'error',signal:AbortSignal.timeout(15000),headers:{
   Accept:'application/vnd.github+json',Authorization:'Bearer '+config.token,'X-GitHub-Api-Version':'2022-11-28',
   ...(options.body?{'Content-Type':'application/json'}:{})}
 });
 async function verifyPrivate(){
  const response=await request('');
  if(!response.ok)throw new Error('GitHub backup repository check: HTTP '+response.status);
  const target=await response.json();
  if(target.private!==true||target.visibility!=='private'||target.archived!==false||
     target.full_name?.toLowerCase()!==config.repo.toLowerCase()||!target.default_branch)
   throw new Error('GitHub backup requires the configured dedicated private repository');
  return target;
 }
 const target=await verifyPrivate();
 // Export only explicitly selected current projects, never the whole archive,
 // booking records, account data, app settings or authentication data.
 const data=await pool.query(
  `SELECT p.value AS project FROM boiler_cad_workspace w
   CROSS JOIN LATERAL jsonb_array_elements(w.archive->'projects') AS p(value)
   WHERE w.id=1 AND p.value->>'id'=ANY($1::text[])`,[config.projectIds]);
 const results={written:0,unchanged:0,failed:0,missing:config.projectIds.length-data.rows.length};
 for(const {project} of data.rows){
  try{
   if(!config.projectIds.includes(project?.id))throw new Error('Invalid project in backup');
   const bytes=Buffer.from(JSON.stringify(project,null,2)+'\n');
   if(bytes.length>maxBackupBytes)throw new Error('Project exceeds GitHub backup limit');
   const hash=createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');
   const suffix='/contents/projects/'+encodeURIComponent(project.id)+'.json';
   const old=await request(suffix+'?ref='+encodeURIComponent(target.default_branch));
   if(!old.ok&&old.status!==404)throw new Error('GitHub project check: HTTP '+old.status);
   const item=old.ok?await old.json():null;
   if(item&&(item.type!=='file'||!/^[a-f\d]{40}$/i.test(item.sha)))throw new Error('Unexpected GitHub backup path format');
   if(item?.sha===hash){results.unchanged++;continue;}
   const current=await verifyPrivate();
   if(current.id!==target.id||current.default_branch!==target.default_branch)throw new Error('GitHub backup destination changed');
   const result=await request(suffix,{method:'PUT',body:JSON.stringify({
    message:'Back up CAD project '+project.id,branch:target.default_branch,sha:item?.sha,
    content:bytes.toString('base64')
   })});
   if(!result.ok)throw new Error('GitHub project backup: HTTP '+result.status);
   if((await result.json()).content?.sha!==hash)throw new Error('GitHub did not confirm project checksum');
   results.written++;
  }catch{results.failed++;}
 }
 return results;
}

export function startCadBackup({pool,ensureSchema,env=process.env,log=console}){
 const config=readCadBackupConfig(env);
 if(!pool||!config)return;
 let running=false;
 const run=async()=>{
  if(running)return;
  running=true;
  try{
   await ensureSchema();
   const result=await backupCadProjects({pool,...config});
   if(result.missing||result.failed)log.warn('CAD GitHub backup incomplete',result);
   else log.info('CAD GitHub backup verified',result);
  }catch{log.warn('CAD GitHub backup postponed; check repository access and storage connectivity');}
  finally{running=false;}
 };
 const start=setTimeout(run,5*60*1000);
 const daily=setInterval(run,24*60*60*1000);
 start.unref();daily.unref();
}
