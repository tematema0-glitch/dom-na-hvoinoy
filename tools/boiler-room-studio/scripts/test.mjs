import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { build } from 'esbuild'
const temp=await mkdtemp(join(tmpdir(),'boiler-studio-test-'))
try{
  const file=join(temp,'suite.cjs')
  await build({entryPoints:['tests/studio.test.ts'],outfile:file,bundle:true,platform:'node',format:'cjs'})
  const result=spawnSync(process.execPath,[file],{stdio:'inherit'})
  process.exitCode=result.status??1
}finally{await rm(temp,{recursive:true,force:true})}
