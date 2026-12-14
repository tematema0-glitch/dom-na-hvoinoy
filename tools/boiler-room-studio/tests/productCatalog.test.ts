import {test} from 'node:test'
import assert from 'node:assert/strict'
import {catalog, type Item} from '../src/model'
import {productGroups, records, productCatalog, myBoiler, sourceKey, sourceURL, stockIndex, itemIndex, searchMatches} from '../src/productCatalog'
import {readCatalog, sampleCSV} from '../src/catalogImport'

test('All SKU, manufacturer and model identifiers are unique',()=>{
  assert.equal(productGroups.length,60)
  assert.equal(records.length,new Set(records.map(r=>sourceKey(r).toUpperCase())).size)
  assert.ok(records.every(r=>r.category>=1&&r.category<=60&&r.sku.trim()&&r.name.trim()&&sourceURL(r).startsWith('https://')))
  const all=[...catalog,...myBoiler,...productCatalog]
  assert.equal(all.length,new Set(all.map(i=>i.id)).size)
  console.log({sku:records.length,models:productCatalog.length,personal:myBoiler.length,universal:catalog.length})
})
test('Verified cabinet envelopes stay separate from unverified connections',()=>{
  const sizes=new Map(records.filter(r=>r.size).map(r=>[sourceKey(r),r.size]))
  assert.equal(productCatalog.length,sizes.size)
  for(const item of productCatalog){
    assert.deepEqual(item.size,sizes.get(item.id))
    assert.ok(item.size.every(n=>n>0&&Number.isFinite(n)))
    assert.equal(item.sourceInfo?.grade,'C')
    assert.ok(!item.verified)
    assert.equal(item.ports.length,0)
    assert.ok(item.config?.manualPorts)
  }
  assert.ok(myBoiler.every(i=>!i.verified))
  const vaillant=myBoiler.find(i=>i.id==='mine-vaillant')!
  assert.equal(vaillant.sku,'0010024665')
  assert.deepEqual(vaillant.size,[440,720,348])
  assert.equal(vaillant.sourceInfo?.grade,'C')
  assert.equal(vaillant.ports.length,0)
  assert.deepEqual(vaillant.mountingReferences?.filter(r=>r.id.startsWith('heating-')).map(r=>[r.x,r.z]),[[-100,6],[100,6]])
  assert.deepEqual(vaillant.mountingReferences?.filter(r=>r.id.startsWith('coil-')).map(r=>[r.x,r.z]),[[-55,-44],[55,-44]])
  const meibes=myBoiler.find(i=>i.id==='mine-pump-mix')!
  assert.equal(meibes.sku,'ML66831.36WIMRU')
  assert.deepEqual(meibes.size,[250,420,246])
  assert.equal(meibes.config?.hand,'left')
  assert.equal(meibes.config?.pumpLength,180)
  assert.ok(meibes.mountingReferences?.every(r=>r.spacing===125))
  assert.equal(meibes.ports.length,4)
  assert.ok(meibes.ports.every(p=>p.evidence?.position?.grade==='C'))
  assert.deepEqual(productCatalog.find(i=>i.sku==='0010043979')?.size,[440,720,348])
})
test('Separate personal variants retain 10 and 12 supply/return pairs',()=>{
  for(const count of [10,12]){
    const item=myBoiler.find(i=>i.config?.circuits===count)!
    assert.equal(item.ports.length,count*2+2)
    assert.equal(new Set(item.ports.map(p=>p.id)).size,item.ports.length)
    assert.equal(item.ports.filter(p=>p.diameter===20).length,count*2)
    assert.ok(searchMatches(itemIndex(item),count+' выходов'))
  }
})
test('Queries distinguish metric diameters, thread sizes, transliteration and typos',()=>{
  const find=(text:string)=>records.filter((_,i)=>searchMatches(stockIndex[i],text))
  assert.ok(find('американка 1 дюйм').some(r=>r.sku==='VTr.728.N.0006'))
  assert.ok(!find('американка 1 дюйм').some(r=>r.spec==='1/2"'))
  assert.ok(find('Вайлант 25CS').some(r=>r.sku==='0010043979'))
  assert.ok(find('бакси 24 кВт').some(r=>r.name==='ECO Life 24 F'))
  assert.ok(find('валтек').length>0)
  assert.ok(searchMatches(itemIndex(catalog.find(i=>i.id==='boiler')!),'kotel газовы'))
  assert.ok(searchMatches(itemIndex(catalog.find(i=>i.id==='boiler')!),'газвый'))
  assert.ok(searchMatches(itemIndex(catalog.find(i=>i.id==='separator')!),'гидрострелка'))
  assert.ok(searchMatches(itemIndex(catalog.find(i=>i.id==='pump')!),'nasos'))
})
test('CSV supports escaped names, BOM, duplicate control and versioned updates',()=>{
  const csv='\uFEFF'+sampleCSV.replace('Мой бак','"Бак; ""свой"""')
  const result=readCatalog(csv+'\r\n'+csv.split('\r\n')[1],'csv',[])
  assert.equal(result.duplicates,1)
  assert.equal(result.added,1)
  assert.equal(result.items[0].name,'Бак; "свой"')
  assert.equal(result.items[0].ports.length,0)
  const updated=readCatalog(sampleCSV,'csv',result.items)
  assert.equal(updated.updated,1)
  assert.equal(updated.items[0].id,result.items[0].id)
  assert.equal(updated.items[0].revision,2)
  assert.equal(result.items[0].revision,1)
  assert.throws(()=>readCatalog('name;maker\n"','csv',[]))
})
test('JSON import protects installed data and rejects invalid ports, dimensions and URLs',()=>{
  const good={name:'Контрольный образец',maker:'Мастерская',sku:'Пример-24',base:'boiler',size:[440,720,348],
    ports:[{id:'p',name:'Вход',diameter:22,direction:[0,-1,0],at:[0,0,0],thread:'G 1'}]}
  const batch=[good,{...good,ports:[...good.ports,...good.ports]},{...good,size:[1,-1,0]},{...good,asset:'blob:'},{...good,url:'javascript:alert(1)'}]
  const result=readCatalog(JSON.stringify(batch),'json',[])
  assert.equal(result.errors.length,4)
  assert.equal(result.added,1)
  assert.equal(result.items[0].ports[0].thread,'G 1')
  const old:Item[]=structuredClone(result.items)
  assert.equal(readCatalog(sampleCSV,'csv',old).duplicates,1)
  assert.deepEqual(old,result.items)
})
