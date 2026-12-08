import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { get as httpGet } from 'node:http';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { INDEXNOW_HOME } from '../indexnow-seo.js';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');

async function getFreePort(){
 return new Promise((resolve,reject)=>{
  const server=createServer();
  server.once('error',reject);
  server.listen(0,'127.0.0.1',()=>{
   const address=server.address();
   server.close(error=>error?reject(error):resolve(address.port));
  });
 });
}

test('static assets remain correctly served on repeated visits',async t=>{
 const port=await getFreePort();
 const child=spawn(process.execPath,['server.js'],{
  cwd:root,
  env:{...process.env,DATABASE_URL:'',PORT:String(port),NODE_ENV:'test'},
  stdio:'ignore'
 });
 t.after(()=>{if(child.exitCode===null)child.kill();});
 const base=`http://127.0.0.1:${port}`;
 let ready=false;
 for(let attempt=0;attempt<60;attempt++){
  if(child.exitCode!==null)throw new Error('Test server exited early');
  try{const res=await fetch(base+'/');if(res.ok){ready=true;break;}}catch{}
  await delay(100);
 }
 assert.equal(ready,true,'Test server did not start');

 for(let attempt=0;attempt<8;attempt++){
  const css=await fetch(base+'/_next/static/css/index.Lc-UNUed.css');
  assert.equal(css.status,200);
  assert.match(css.headers.get('content-type')||'',/^text\/css/);
  assert.match(css.headers.get('cache-control')||'',/immutable/);
  assert.ok((await css.text()).length>1000);
  const image=await fetch(base+'/exterior.jpeg');
  assert.equal(image.status,200);
  assert.match(image.headers.get('content-type')||'',/^image\/jpeg/);
  assert.ok((await image.arrayBuffer()).byteLength>1000);
 }
 const js=await fetch(base+'/_next/static/chunks/index-signature-1.js');
 assert.equal(js.status,200);
 assert.match(js.headers.get('content-type')||'',/javascript/);
 for(const url of ['/_next/static/css/not-found.css','/cdn-cgi/challenge-platform/scripts/jsd/main.js','/missing-photo.webp']){
  const res=await fetch(base+url);
  assert.equal(res.status,404,url);
  assert.doesNotMatch(res.headers.get('content-type')||'',/text\/html/,url);
 }
 const page=await fetch(base+'/');
 assert.equal(page.status,200);
 assert.match(page.headers.get('cache-control')||'',/no-store/);
 const body=await page.text();
 assert.match(body,/114076900/);
 assert.doesNotMatch(body,/\/cdn-cgi\/challenge-platform\//);
 const spa=await fetch(base+'/friends');
 assert.equal(spa.status,200);
 assert.match(spa.headers.get('content-type')||'',/text\/html/);

 await t.test('server and hydration data describe the same public page',async()=>{
  const head=body.split('</head>')[0];
  const title=head.match(/<title>([^<]+)<\/title>/)[1];
  const description=head.match(/<meta name="description" content="([^"]+)"/)[1];
  const payloads=[...body.matchAll(/\.rsc\.push\(("(?:\\.|[^"\\])*")\)<\/script>/g)]
   .map(match=>JSON.parse(match[1]));
  const metadata=payloads.find(payload=>payload.includes('"name":"description"'));
  assert.ok(metadata?.includes('"children":'+JSON.stringify(title)));
  assert.ok(metadata.includes('"content":'+JSON.stringify(description)));
  assert.equal(head.match(/rel="canonical" href="([^"]+)"/)[1],INDEXNOW_HOME);
  assert.equal(page.headers.get('x-robots-tag'),null);
  const referral=await fetch(base+'/?utm_source=maps&ref=FRIEND');
  assert.equal(referral.status,200);
  assert.equal(referral.headers.get('x-robots-tag'),null);
  assert.equal(await referral.text(),body);
 });

 await t.test('only public landing URLs are candidates for the search index',async()=>{
  for(const path of ['/friends','/?view=admin','/?view=club','/?view=classic','/?view=booking','/?book=1','/?arrival=2026-12-30&guests=15']){
   const response=await fetch(base+path);
   assert.equal(response.status,200,path);
   assert.match(response.headers.get('x-robots-tag')||'',/noindex/,path);
   assert.match(await response.text(),/<meta name="robots" content="noindex, nofollow">/,path);
  }
  const preview=await fetch(base+'/?view=off-experience');
  assert.equal(preview.status,401);
  assert.match(preview.headers.get('x-robots-tag')||'',/noindex/);
  for(const path of ['/unknown-search-page','/unknown/subpage/','/gallery/']){
   const response=await fetch(base+path);
   assert.equal(response.status,404,path);
   assert.doesNotMatch(await response.text(),/<title>/,path);
  }
 });

 await t.test('homepage aliases preserve query strings on GET and HEAD',async()=>{
  const query='?view=classic&ref=DOM%2B1&utm_source=maps';
  for(const method of ['GET','HEAD']){
   for(const path of ['/index','/index.html','/index.html/']){
    const response=await fetch(base+path+query,{method,redirect:'manual'});
    assert.equal(response.status,301,path);
    assert.equal(response.headers.get('location'),'/'+query,path);
   }
  }
  const www='www.'+new URL(INDEXNOW_HOME).hostname;
  for(const [path,target] of [['/index.html','/'],['/robots.txt','/robots.txt']]){
   const response=await new Promise((resolve,reject)=>{
    httpGet(base+path+query,{headers:{Host:www}},res=>{res.resume();resolve(res);}).on('error',reject);
   });
   assert.equal(response.statusCode,301);
   assert.equal(response.headers.location,new URL(target+query,INDEXNOW_HOME).href);
  }
 });
});
