import { spawnSync } from 'node:child_process'
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises'
import path from 'node:path'
import { tmpdir } from 'node:os'
import { strToU8, zipSync } from 'fflate'

const destination=path.resolve(process.argv[2]??'dist-amvera')
const base='/admin/boiler-room-studio/'
const run=(cmd,args,options={})=>{
  const result=spawnSync(cmd,args,{stdio:'inherit',...options})
  if(result.status!==0)throw result.error??new Error(cmd+' failed with exit '+result.status)
}
const temporary=await mkdtemp(path.join(tmpdir(),'brs-amvera-'))
try{
  await mkdir(destination,{recursive:true})
  run(process.execPath,['node_modules/vite/bin/vite.js','build','--base',base,'--outDir',destination,'--emptyOutDir'],
    {env:{...process.env,VITE_BRS_SERVER_SYNC:'true'}})
  const index=path.join(destination,'index.html')
  const template=await readFile(index,'utf8')
  await writeFile(index,template.replace(/^\s*<link rel="manifest"[^>]+>\n/m,'\n'))
  await rm(path.join(destination,'manifest.webmanifest'),{force:true})
  const html='BOILER-ROOM-STUDIO-CAD.html'
  run(process.execPath,['scripts/portable.mjs',path.join(temporary,html)])
  const instructions='Распакуйте ZIP и откройте BOILER-ROOM-STUDIO-CAD.html двойным нажатием.\nДля переноса проектов откройте «Проекты» → «Резервная копия» или «Импорт JSON».\n'
  const files={[html]:await readFile(path.join(temporary,html)),
    'Открыть.txt':strToU8(instructions),
    'Лицензии/Inter.txt':await readFile('public/licenses/inter.txt'),
    'Лицензии/DejaVu.txt':await readFile('public/licenses/dejavu.txt')}
  await writeFile(path.join(destination,'boiler-room-studio.zip'),zipSync(files,{level:9}))
}finally{
  await rm(temporary,{recursive:true,force:true})
}
