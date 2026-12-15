import assert from 'node:assert/strict'
import test from 'node:test'
import {collectorReference} from '../src/collectorReference'
import {requiresPortSurvey} from '../src/portEvidence'
import {myBoiler} from '../src/productCatalog'

test('Справка ViEiR разделяет 10 и 12 контуров и не выдумывает габарит VR121',()=>{
  for(const [count,a] of [[10,689],[12,789]]){
    const rows=collectorReference('mine-collector-'+count,count)!
    assert.deepEqual(rows.map(r=>r.sku),['VR116-'+count,'VR121-'+count+'A','VR123-'+count])
    assert.deepEqual(rows.map(r=>'a' in r?r.a:undefined),[a,undefined,a])
    assert.ok(rows.every(r=>new URL(r.url).hostname==='vieir.ru'))
  }
  assert.equal(collectorReference('mine-collector-10',12),undefined)
  assert.equal(collectorReference('floor-manifold',12),undefined)
})

test('Справка не идентифицирует персональные шаблоны и не подтверждает раскрой',()=>{
  for(const count of [10,12]){
    const item=myBoiler.find(i=>i.id==='mine-collector-'+count)!
    const before=structuredClone(item)
    assert.ok(collectorReference(item.id,count))
    assert.equal(item.sku,undefined)
    assert.equal(item.sourceInfo?.grade,'D')
    assert.equal(item.verified,false)
    assert.equal(item.config?.circuits,count)
    assert.ok(item.ports.length>=count*2)
    assert.ok(item.ports.every(requiresPortSurvey))
    assert.deepEqual(item,before)
  }
})
