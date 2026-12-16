import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { backupCadProjects, readCadBackupConfig } from '../boiler-room-backup.js';

const project={id:'352cfa66-904c-4645-8fbb-33431fbfa7f0',name:'Fixture',units:[]};
const repo='example-owner/cad-private';
const token='fixture-only';
const projectIds=[project.id];
const backupRepo={id:123,private:true,visibility:'private',archived:false,full_name:repo,default_branch:'main'};
const fakeResponse=(status,data)=>({status,ok:status<300,json:async()=>data});
const pool={query:async(sql,params)=>{
 assert.match(sql,/ANY\(\$1::text\[\]\)/);
 assert.deepEqual(params,[projectIds]);
 return {rows:[{project}]};
}};
const hashOf=bytes=>createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');

test('CAD backup configuration denies public-site or general archive repositories and requires an allowlist',()=>{
 assert.ok(readCadBackupConfig({BRS_BACKUP_REPO:repo,BRS_BACKUP_TOKEN:token,BRS_BACKUP_PROJECT_IDS:project.id}));
 for(const name of ['example-owner/dom-na-hvoinoy','example-owner/chatgpt-archive','https://bad.example/repo']){
  assert.equal(readCadBackupConfig({BRS_BACKUP_REPO:name,BRS_BACKUP_TOKEN:token,BRS_BACKUP_PROJECT_IDS:project.id}),null);
 }
 assert.equal(readCadBackupConfig({BRS_BACKUP_REPO:repo,BRS_BACKUP_TOKEN:token}),null);
});
test('CAD backup refuses public destinations before reading any project',async()=>{
 await assert.rejects(backupCadProjects({pool:{query:()=>assert.fail('read before privacy check')},
  repo,token,projectIds,fetcher:async()=>fakeResponse(200,{...backupRepo,private:false,visibility:'public'})}),/private repository/);
});
test('CAD backup writes an exact separate JSON once and skips unchanged data',async()=>{
 let sha=null,writes=0;
 const fetcher=async(url,options)=>{
  assert.ok(url.startsWith('https://api.github.com/repos/'+repo));
  assert.equal(options.redirect,'error');
  if(!url.includes('/contents/'))return fakeResponse(200,backupRepo);
  if(options.method==='PUT'){
   const body=JSON.parse(options.body),bytes=Buffer.from(body.content,'base64');
   assert.equal(body.branch,'main');
   assert.deepEqual(JSON.parse(bytes.toString()),project);
   sha=hashOf(bytes);writes++;
   return fakeResponse(201,{content:{sha}});
  }
  return sha?fakeResponse(200,{type:'file',sha}):fakeResponse(404,{});
 };
 assert.deepEqual(await backupCadProjects({pool,repo,token,projectIds,fetcher}),{written:1,unchanged:0,failed:0,missing:0});
 assert.deepEqual(await backupCadProjects({pool,repo,token,projectIds,fetcher}),{written:0,unchanged:1,failed:0,missing:0});
 assert.equal(writes,1);
});
test('CAD backup must stop that write if the repository becomes public',async()=>{
 let checks=0;
 const fetcher=async(url,options)=>{
  if(options.method==='PUT')assert.fail('attempted to write to a public repo');
  if(url.includes('/contents/'))return fakeResponse(404,{});
  return fakeResponse(200,++checks===1?backupRepo:{...backupRepo,private:false,visibility:'public'});
 };
 assert.deepEqual(await backupCadProjects({pool,repo,token,projectIds,fetcher}),{written:0,unchanged:0,failed:1,missing:0});
});
