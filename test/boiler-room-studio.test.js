import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import pg from 'pg';
import express from 'express';
import { gzipSync } from 'node:zlib';
import { boilerRoomStudio } from '../boiler-room-studio.js';

const database = process.env.BRS_TEST_DATABASE_URL || '';
const owner = {phone:'79990000001',password:'local-cad-test-only'};
const project = {id:'local-test',name:'Черновик',updated:1,room:{width:4000},units:[],pipes:[],dimensions:[{id:'d1',label:'Сохраняемый размер'}]};
const archive = {schemaVersion:3,projects:[project],versions:[],library:[],templates:[],active:project.id};
const prefix = '/admin/boiler-room-studio';

async function runSite(t, db='') {
 if(db)assert.ok(['localhost','127.0.0.1'].includes(new URL(db).hostname),'Use an isolated local database');
 const directory=await mkdtemp(path.join(tmpdir(),'brs-test-dist-'));
 await mkdir(path.join(directory,'assets'));
 await Promise.all([
  writeFile(path.join(directory,'index.html'),'<html><title>Isolated CAD fixture</title></html>'),
  writeFile(path.join(directory,'assets','catalog.js'),'export const isolated = true;'),
  writeFile(path.join(directory,'boiler-room-studio.zip'),'test zip fixture')
 ]);
 const port = await new Promise((resolve,reject) => {
  const net=createServer();
  net.once('error',reject);
  net.listen(0,'127.0.0.1',()=>{const {port}=net.address();net.close(()=>resolve(port));});
 });
 const base='http://127.0.0.1:'+port;
 const child=spawn(process.execPath,['server.js'],{env:{...process.env,PORT:String(port),NODE_ENV:'test',
  DATABASE_URL:db,OWNER_PHONE:owner.phone,OWNER_PASSWORD:owner.password,BRS_ASSET_DIR:directory},
  stdio:['ignore','pipe','pipe']});
 let processLog='';
 for(const stream of [child.stdout,child.stderr])stream.on('data',data=>{processLog=(processLog+data).slice(-6000);});
 t.after(()=>{if(process.env.BRS_TEST_DEBUG)process.stderr.write(processLog);});
 t.after(async()=>{child.kill();await rm(directory,{recursive:true,force:true});});
 for(let attempt=0;attempt<80;attempt++){
  if(child.exitCode!==null)break;
  try { if((await fetch(base+'/healthz')).ok)return base; } catch {}
  await delay(50);
 }
 throw new Error('Isolated site did not start');
}

async function login(base) {
 const response=await fetch(base+'/api/admin/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(owner)});
 assert.equal(response.status,200);
 const cookie=response.headers.get('set-cookie').split(';',1)[0];
 return cookie;
}

test('CAD gates all entry points with the real owner session and keeps assets private',async t=>{
 const base=await runSite(t);
 const resources=['/','/assets/catalog.js','/downloads/boiler-room-studio.zip','/api/workspace','/api/workspace/projects','/api/workspace/projects/any','/icon.png','/sw.js'];
 for(const cookie of ['', 'hvoinaya_member=guest; hvoinaya_admin=expired']){
  for(const entry of resources){
   const response=await fetch(base+prefix+entry,{headers:{cookie}});
   assert.equal(response.status,401,entry);
   assert.match(response.headers.get('cache-control'),/no-store/);
   assert.match(response.headers.get('x-robots-tag'),/noindex/);
  }
 }
 for(const entry of ['/assets/catalog.js','/tools/boiler-room-studio/dist/index.html','/boiler-room-studio.js']){
  assert.equal((await fetch(base+entry)).status,404,entry);
 }
 const cookie=await login(base);
 const open=entry=>fetch(base+prefix+entry,{headers:{cookie}});
 const front=await open('/');
 assert.equal(front.status,200);
 assert.match(front.headers.get('content-security-policy'),/frame-ancestors 'none'/);
 assert.match(await front.text(),/Isolated CAD/);
 const js=await open('/assets/catalog.js');
 assert.equal(js.status,200);
 assert.match(js.headers.get('cache-control'),/no-store/);
 const zip=await open('/downloads/boiler-room-studio.zip');
 assert.equal(zip.status,200);
 assert.match(zip.headers.get('content-disposition'),/attachment/);
 assert.equal(await zip.text(),'test zip fixture');
 assert.equal((await open('/sw.js')).status,404);
 await fetch(base+'/api/admin/logout',{method:'POST',headers:{cookie}});
 assert.equal((await open('/')).status,401);
 const home=await (await fetch(base+'/')).text();
 assert.doesNotMatch(home,/boiler-room-studio\/(?:assets|downloads)/);
});

test('PostgreSQL persists CAD drafts and arbitrates concurrent owner sessions', {skip:!database}, async t=>{
 const base=await runSite(t,database);
 const db=new pg.Pool({connectionString:database});
 t.after(()=>db.end());
 const guest='cad-local-test-guest-device';
 const hash=createHash('sha256').update(guest).digest('hex');
 await db.query("INSERT INTO members(id,name,phone,code) VALUES ('cad-guest','Test Guest','79990000002','CADGUEST')");
 await db.query("INSERT INTO member_devices(token_hash,member_id,expires_at) VALUES($1,'cad-guest',now()+interval '1 hour')",[hash]);
 const guestHeaders={cookie:'hvoinaya_device='+guest};
 const me=await (await fetch(base+'/api/me',{headers:guestHeaders})).json();
 assert.equal(me.loggedIn,true);
 for(const entry of ['/','/assets/catalog.js','/api/workspace','/downloads/boiler-room-studio.zip']){
  assert.equal((await fetch(base+prefix+entry,{headers:guestHeaders})).status,401);
 }
 const [a,b]=await Promise.all([login(base),login(base)]);
 const url=base+prefix+'/api/workspace';
 const get=cookie=>fetch(url,{headers:{cookie}});
 const put=(cookie,revision,data,headers={})=>fetch(url,{method:'PUT',headers:{
  cookie,'Content-Type':'application/json','X-Boiler-Room-Studio':'1',Origin:base,...headers
 },body:JSON.stringify({revision,archive:data})});
 assert.equal((await fetch(base+prefix+'/api/ready',{headers:{cookie:a}})).status,200);
 assert.deepEqual(await (await get(a)).json(),{revision:0,archive:null});
 assert.equal((await put(a,0,archive,{Origin:'https://other.invalid'})).status,403);
 assert.equal((await put(a,0,archive,{'X-Boiler-Room-Studio':'0'})).status,403);
 assert.equal((await put(a,0,archive,{'Sec-Fetch-Site':'cross-site'})).status,403);
 assert.equal((await put(a,0,{...archive,projects:[1]})).status,400);
 assert.equal((await put('',0,archive)).status,401);
 assert.equal((await put(a,0,archive)).status,200);
 const saved=await (await get(b)).json();
 assert.equal(saved.revision,1);
 assert.deepEqual(saved.archive,archive);
 const unchanged=await (await fetch(url+'?revision=1',{headers:{cookie:b}})).json();
 assert.equal(unchanged.archive,null);
 const version=name=>({...archive,projects:[{...project,name}]});
 const writes=await Promise.all([put(a,1,version('A')),put(b,1,version('B'))]);
 assert.deepEqual(writes.map(r=>r.status).sort(),[200,409]);
 const updated=await (await get(b)).json();
 assert.equal(updated.revision,2);
 assert.equal(updated.archive.projects[0].name,writes[0].ok?'A':'B');
 assert.equal(updated.archive.projects[0].dimensions[0].id,'d1');
 assert.equal((await put(a,1,archive)).status,409);
 assert.equal((await get(a)).headers.get('cache-control'),'private, no-store');
 const bookings=await db.query('SELECT count(*)::int AS count FROM bookings');
 assert.equal(bookings.rows[0].count,0);
});

test('CAD accepts a compressed large archive without weakening owner and revision checks',async t=>{
 const app=express();
 const mock={revision:0,archive:null};
 const pool={query:async(sql,args)=>{
  if(sql.includes('CREATE TABLE'))return {rows:[]};
  if(sql.startsWith('SELECT'))return {rows:mock.revision?[{
   revision:mock.revision,archive:args[0]===mock.revision?null:mock.archive
  }]:[]};
  if(sql.includes('INSERT INTO')?mock.revision!==0:args[1]!==mock.revision)return {rows:[]};
  mock.archive=JSON.parse(args[0]);
  return {rows:[{revision:++mock.revision}]};
 }};
 const canonicalOrigin='https://owner.example';
 app.use(prefix,boilerRoomStudio({pool,canonicalOrigin,assetDirectory:tmpdir(),requireAdmin:(req,res)=>{
  if(req.get('cookie')==='owner=fixture')return true;
  res.sendStatus(401);
  return false;
 }}));
 const server=await new Promise(resolve=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s));});
 t.after(()=>server.close());
 const url='http://127.0.0.1:'+server.address().port+prefix+'/api/workspace';
 const headers={Cookie:'owner=fixture',Origin:canonicalOrigin,'X-Boiler-Room-Studio':'1','Content-Type':'application/gzip'};
 const largeProject={...project,notes:'Проверка '.repeat(750000)};
 const largeArchive={...archive,projects:[largeProject],
  versions:[{id:'cp',projectId:project.id,project:largeProject}]};
 const bytes=Buffer.from(JSON.stringify({revision:0,archive:largeArchive}));
 const body=gzipSync(bytes);
 assert.ok(bytes.length>8*1024*1024);
 assert.ok(bytes.length<32*1024*1024);
 assert.ok(body.length<1024*1024);
 const put=(body,extra={})=>fetch(url,{method:'PUT',headers:{...headers,...extra},body});
 assert.equal((await put(body,{Cookie:''})).status,401);
 assert.equal((await put(body,{Origin:'https://other.invalid'})).status,403);
 assert.equal((await put(body,{'Sec-Fetch-Site':'cross-site'})).status,403);
 assert.equal((await put(body,{'Content-Encoding':'gzip'})).status,415);
 assert.equal((await put(Buffer.from('not gzip'))).status,400);
 assert.equal((await put(gzipSync(Buffer.from('not json')))).status,400);
 assert.equal((await put(gzipSync(Buffer.alloc(32*1024*1024+1,65)))).status,413);
 assert.equal(mock.revision,0);
 const accepted=await put(body);
 assert.equal(accepted.status,200);
 assert.equal((await accepted.json()).revision,1);
 assert.equal((await put(body)).status,409);
 const device=await (await fetch(url,{headers:{Cookie:headers.Cookie}})).json();
 assert.equal(device.revision,1);
 assert.deepEqual(device.archive,largeArchive);
 const old=await put(JSON.stringify({revision:1,archive}),{'Content-Type':'application/json'});
 assert.equal(old.status,200);
 assert.deepEqual(mock.archive,archive);
});

test('single-project sync preserves the rest of the archive and rejects stale writes',{skip:!database},async t=>{
 const base=await runSite(t,database);
 const cookie=await login(base);
 const db=new pg.Pool({connectionString:database});
 t.after(()=>db.end());
 const initial={...archive,projects:[project,{...project,id:'leave-me',name:'Другая котельная'}],
  versions:[{id:'cp',projectId:project.id,project}],preferences:{keep:'yes'}};
 // The existing database test can leave a workspace row. This test runs
 // against a disposable database and uses the next revision.
 const prior=await db.query('SELECT revision FROM boiler_cad_workspace WHERE id=1').catch(()=>({rows:[]}));
 const rev=prior.rows[0]?.revision??0;
 const url=base+prefix+'/api/workspace';
 const common={cookie,Origin:base,'X-Boiler-Room-Studio':'1','Content-Type':'application/json'};
 const send=(path,method,body,more={})=>fetch(url+path,{method,headers:{...common,...more},body:JSON.stringify(body)});
 assert.equal((await send('','PUT',{revision:rev,archive:initial})).status,200);
 const copy={...project,id:'unique-copy',name:'Точная копия'};
 assert.equal((await send('/projects','POST',{project:copy},{cookie:''})).status,401);
 assert.equal((await send('/projects','POST',{project:copy},{Origin:'https://other.invalid'})).status,403);
 assert.equal((await send('/projects','POST',{project:copy})).status,201);
 assert.equal((await send('/projects','POST',{project:copy})).status,200);
 assert.equal((await send('/projects','POST',{project:{...copy,name:'Conflict'}})).status,409);
 const changed={...project,name:'Подтверждённое обновление'};
 assert.equal((await send('/projects/'+project.id,'PUT',{revision:rev+1,project:changed})).status,409);
 assert.equal((await send('/projects/'+project.id,'PUT',{revision:rev+2,project:changed})).status,200);
 const remote=await (await fetch(url,{headers:{cookie}})).json();
 assert.equal(remote.revision,rev+3);
 assert.deepEqual(remote.archive,{...initial,projects:[changed,initial.projects[1],copy]});
 const list=await fetch(url+'/projects',{headers:{cookie}});
 assert.equal(list.status,200);
 const catalog=await list.json();
 assert.deepEqual(catalog.projects.find(p=>p.id===copy.id),{id:copy.id,name:copy.name,updated:copy.updated,units:0});
 assert.deepEqual(await (await fetch(url+'/projects/'+copy.id,{headers:{cookie}})).json(),{project:copy});
 assert.equal((await fetch(url+'/projects/unknown',{headers:{cookie}})).status,404);
 assert.equal((await (await fetch(url,{headers:{cookie}})).json()).revision,remote.revision);

});
