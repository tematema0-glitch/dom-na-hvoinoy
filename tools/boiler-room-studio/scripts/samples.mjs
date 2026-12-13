import { build } from 'esbuild'
import { mkdtemp, mkdir, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { spawnSync } from 'node:child_process'
const out=resolve(process.argv[2]??'samples')
await mkdir(out,{recursive:true})
const staging=await mkdtemp(join(tmpdir(),'boiler-samples-'))
try{
  const script=join(staging,'render.cjs')
  await build({stdin:{contents:`
    import { writeFileSync } from 'node:fs'
    import { join } from 'node:path'
    import { professionalDemo } from './src/demo2'
    import { csv, sheets, svg } from './src/documents'
    import { schemeSvg } from './src/schematic'
    import { cutCSV } from './src/takeoff'
    const dir=process.argv[2], out=process.argv[3], project=professionalDemo()
    const save=(dir,name,data)=>writeFileSync(join(dir,name),data)
    save(out,'Демо — Котельная 2.0.json',JSON.stringify(project,null,2))
    save(out,'Спецификация.csv',csv(project))
    save(out,'Ведомость нарезки.csv',cutCSV(project))
    save(out,'Принципиальная схема.svg',schemeSvg(project).markup)
    sheets(project).forEach((s,i)=>save(dir,'sheet-'+String(i+1).padStart(2,'0')+'.svg',svg(project,s,20,'A3')))
    console.log(sheets(project).length)
  `,resolveDir:process.cwd()},outfile:script,bundle:true,platform:'node',format:'cjs'})
  const rendered=spawnSync(process.execPath,[script,staging,out],{encoding:'utf8'})
  if(rendered.status!==0)throw Error(rendered.stderr||'Не удалось сформировать демонстрационный проект')
  const pages=(await readdir(staging)).filter(name=>name.endsWith('.svg')).length,pdf=[]
  const run=(exe,args)=>{
    const r=spawnSync(exe,args,{stdio:'pipe',encoding:'utf8'})
    if(r.status!==0)throw Error(r.stderr||(r.error?.message??'Ошибка '+exe))
  }
  for(let i=0;i<pages;i++){
    const name='sheet-'+String(i+1).padStart(2,'0'),p=join(staging,name+'.pdf')
    run('inkscape',[join(staging,name+'.svg'),'--export-type=pdf','--export-filename='+p])
    pdf.push(p)
  }
  run('pdfunite',[...pdf,join(out,'Монтажные чертежи A3.pdf')])
  run('inkscape',[join(out,'Принципиальная схема.svg'),'--export-type=pdf','--export-filename='+join(out,'Принципиальная схема.pdf')])
  console.log('Сформировано монтажных листов:',pages)
}finally{await rm(staging,{recursive:true,force:true})}
