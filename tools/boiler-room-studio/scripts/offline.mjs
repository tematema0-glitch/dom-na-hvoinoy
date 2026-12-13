import { readdir, readFile, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
const files=(await readdir('dist',{recursive:true,withFileTypes:true}))
  .filter(x=>x.isFile()&&x.name!=='sw.js').map(x=>x.parentPath.replace(/^dist/,'')+'/'+x.name).sort()
const hash=createHash('sha256')
for(const path of files)hash.update(await readFile('dist'+path))
await writeFile('dist/sw.js', `
const CACHE = 'boiler-room-' + ${JSON.stringify(hash.digest('hex').slice(0,12))}
const FILES = ${JSON.stringify(files.map(x=>'.'+x))}
self.addEventListener('install', event => event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(FILES))))
self.addEventListener('activate', event => event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('boiler-room-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())))
self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET' || new URL(event.request.url).origin !== self.location.origin) return
  event.respondWith(caches.open(CACHE).then(async cache => {
    const cached = await cache.match(event.request, {ignoreSearch:true})
    if (cached) return cached
    if (event.request.mode === 'navigate') {
      const home = await cache.match('./index.html')
      if (home) return home
    }
    return fetch(event.request)
  }))
})
`)
