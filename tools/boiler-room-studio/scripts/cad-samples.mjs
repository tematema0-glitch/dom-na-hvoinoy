import { build } from 'esbuild'
import { mkdtemp, mkdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)

const out = resolve(process.argv[2] ?? 'samples')
const staging = await mkdtemp(join(tmpdir(), 'studio-cad-sheets-'))
try {
  await mkdir(out, { recursive: true })
  const script = join(staging, 'render.cjs')
  await build({
    stdin: {
      resolveDir: process.cwd(),
      contents: `
        import {readFileSync,writeFileSync} from 'node:fs'
        import {join} from 'node:path'
        import {sheets,svg} from './src/documents'
        import {schemeSvg} from './src/schematic'
        import {specificationWorkbook} from './src/studioExports'
        import {records,productGroups,myBoiler} from './src/productCatalog'
        const p=JSON.parse(readFileSync('docs/examples/boiler-demo.json','utf8'))
        export async function render(out,stage){
          const drawings=sheets(p)
          drawings.forEach((sheet,i)=>writeFileSync(join(stage,i+'.svg'),svg(p,sheet,20,'A3')))
          writeFileSync(join(out,'boiler-demo.json'),JSON.stringify(p,null,2))
          writeFileSync(join(out,'boiler-scheme.svg'),schemeSvg(p).markup)
          writeFileSync(join(out,'boiler-specification.xlsx'),new Uint8Array(await specificationWorkbook(p).arrayBuffer()))
          const report=productGroups.map((name,i)=>{
            const list=records.filter(r=>r.category===i+1)
            const n=list.filter(r=>r.size&&r.base).length
            const families=new Set(list.map(r=>r.maker+' '+r.series)).size
            return [name,families,list.length,n,list.length-n].join(';')
          })
          const personal=myBoiler.map(r=>[r.name,r.sku??'',r.maker??''].join(';'))
          writeFileSync(join(out,'catalog-counts.csv'),'\\uFEFFКатегория;Семейства;Артикулы;Модели C;Только спецификация\\n'+report.join('\\n')+'\\n')
          writeFileSync(join(out,'my-boiler.csv'),'\\uFEFFНазвание;Артикул;Производитель\\n'+personal.join('\\n')+'\\n')
          return drawings.length
        }
      `
    },
    outfile: script, bundle: true, platform: 'node', format: 'cjs'
  })
  const count = await require(script).render(out,staging)
  if (!count) throw new Error('Монтажные листы отсутствуют')
  const pdf = (input, filename) => execFileSync('inkscape', [input, '--export-type=pdf','--export-filename='+filename],{stdio:'inherit'})
  const pages = Array.from({length:count}, (_,i) => join(staging, i+'.pdf'))
  pages.forEach((page,i) => pdf(join(staging,i+'.svg'),page))
  execFileSync('pdfunite', [...pages,join(out,'boiler-installation-A3.pdf')],{stdio:'inherit'})
  pdf(join(out,'boiler-scheme.svg'),join(out,'boiler-scheme.pdf'))
  console.log('Листов A3:', count)
} finally {
  await rm(staging,{recursive:true,force:true})
}
