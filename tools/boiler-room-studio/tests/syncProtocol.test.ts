import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseSyncReply, syncHttpDetail } from '../src/syncProtocol'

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
