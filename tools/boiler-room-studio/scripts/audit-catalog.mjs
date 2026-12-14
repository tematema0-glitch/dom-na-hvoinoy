import { build } from 'esbuild'

const bundle=await build({stdin:{contents:`import {auditCatalog} from './src/catalogAudit'; export default auditCatalog()`,resolveDir:process.cwd()},
  bundle:true,platform:'node',format:'esm',write:false})
const {default:result}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64'))
if(process.argv.includes('--summary')){
  const {findings,...summary}=result
  console.log(JSON.stringify(summary,null,2))
}else console.log(JSON.stringify(result,null,2))
