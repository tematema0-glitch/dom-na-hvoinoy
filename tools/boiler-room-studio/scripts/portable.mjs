import { build } from 'esbuild'
import { writeFile, readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'

const require=createRequire(import.meta.url)
const target=['safari16.4','chrome105']
const localWorkers={
  name:'local-workers',
  setup(plugin){
    plugin.onResolve({filter:/\?worker&inline$/},args=>{
      const name=args.path.replace(/\?worker&inline$/,'')
      const file=name.startsWith('.')?resolve(args.resolveDir,name.endsWith('.worker')?name+'.ts':name):require.resolve(name)
      return {path:file,namespace:'inline-worker'}
    })
    plugin.onLoad({filter:/.*/,namespace:'inline-worker'},async args=>{
      const compiled=await build({entryPoints:[args.path],bundle:true,format:'iife',target,minify:true,write:false})
      return {contents:`export default function LocalWorker() {
        const url=URL.createObjectURL(new Blob([${JSON.stringify(compiled.outputFiles[0].text)}],{type:'text/javascript'}))
        try { return new Worker(url) } finally { setTimeout(()=>URL.revokeObjectURL(url),60000) }
      }`}
    })
  }
}
const result=await build({
  entryPoints:['src/main.tsx'],outfile:'portable.js',write:false,bundle:true,format:'iife',target,minify:true,jsx:'automatic',
  define:{'import.meta.env.PROD':'false','import.meta.env.VITE_BRS_SERVER_SYNC':'undefined','process.env.NODE_ENV':'"production"'},
  loader:{'.woff2':'dataurl','.woff':'dataurl'},plugins:[localWorkers],legalComments:'inline',
})
const html=await readFile('index.html','utf8')
const script=result.outputFiles.find(f=>f.path.endsWith('.js')).text.replace(/<\/script/gi,'<\\/script')
const css=result.outputFiles.find(f=>f.path.endsWith('.css')).text
const markup=html.replace(/\s*<link[^>]*>/g,'').replace('</head>',`<style>${css}</style></head>`)
  .replace(/<script type="module" src="[^"]+"><\/script>/,()=>`<script>${script}</script>`)
await writeFile(process.argv[2]??'BOILER ROOM STUDIO 3.3.1.html',markup)
