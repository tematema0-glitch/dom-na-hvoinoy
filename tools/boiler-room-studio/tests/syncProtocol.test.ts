import assert from 'node:assert/strict'
import { test } from 'node:test'
import { encodeWorkspaceSave, parseSyncReply, syncHttpDetail, singleEditedProject } from '../src/syncProtocol'

test('серверное сохранение подтверждает только следующую ожидаемую версию',()=>{
  assert.deepEqual(parseSyncReply({revision:9},'PUT',8),{revision:9,archive:null})
  for(const reply of [null,{}, {revision:'9'}, {revision:8},{revision:20},{revision:-1}]){
    assert.throws(()=>parseSyncReply(reply,'PUT',8),/версии|версию/)
  }
})
test('пустой ответ чтения допустим только для нового архива или подтверждённой версии',()=>{
  assert.deepEqual(parseSyncReply({revision:0,archive:null},'GET'),{revision:0,archive:null})
  assert.deepEqual(parseSyncReply({revision:9,archive:null},'GET',9),{revision:9,archive:null})
  assert.deepEqual(parseSyncReply({revision:9,archive:{projects:[]}},'GET',8),{revision:9,archive:{projects:[]}})
  for(const reply of [{revision:9,archive:null},{revision:9},{revision:9,archive:[]},{revision:0,archive:{}}]){
    assert.throws(()=>parseSyncReply(reply,'GET',8),/архив/)
  }
})
test('мобильная диагностика различает отказ сессии, размер и сбой сервера',()=>{
  assert.match(syncHttpDetail(401),/войдите повторно/)
  assert.match(syncHttpDetail(403),/адреса/)
  assert.match(syncHttpDetail(413),/размер/)
  assert.match(syncHttpDetail(503),/хранилище/)
  assert.match(syncHttpDetail(500),/HTTP 500/)
})

test('large saves use lossless gzip and small saves stay JSON', async () => {
  const small = {revision:2, archive:{projects:[]}}
  const json = await encodeWorkspaceSave(small)
  assert.equal(json.type,'application/json')
  assert.deepEqual(JSON.parse(await json.text()),small)

  const large = {revision:2,archive:{projects:[{notes:'Котельная Ø28 '.repeat(100000)}]}}
  const compressed = await encodeWorkspaceSave(large)
  assert.equal(compressed.type,'application/gzip')
  assert.ok(compressed.size < 100000)
  const restored = await new Response(compressed.stream().pipeThrough(new DecompressionStream('gzip'))).text()
  assert.deepEqual(JSON.parse(restored),large)
})

test('scoped save applies only to one existing edited project and leaves workspace metadata alone',()=>{
  const base:[string,string][]=[['p','one'],['q','two']]
  assert.equal(singleEditedProject(base,[['q','two'],['p','three']],'meta','meta'),'p')
  for(const rows of [base,[['p','three']],[['p','one'],['r','new']],[['p','three'],['q','four']]] as [string,string][][]){
    assert.equal(singleEditedProject(base,rows,'meta','meta'),null)
  }
  assert.equal(singleEditedProject(base,[['p','three'],['q','two']],'meta','changed metadata'),null)
  assert.equal(singleEditedProject(base,[['p','three'],['q','two']],undefined,'meta'),null)
})
