import assert from 'node:assert/strict'
import test from 'node:test'
import { type Circuit, type House, makeLevel, makeRoom, rect, heatDefaults } from '../src/house'
import { minimumBend, knowledge, pipeProducts } from '../src/floorKnowledge'
import { checkHeatSettings, roomStrategy } from '../src/floorRules'
import { calculateRoom, planHeating } from '../src/floorEngine'
import { circuitTrace, lengthLimit, loopCheck } from '../src/floorHeat'
import { measureCoverage } from '../src/floorCoverage'
import { balanceReport } from '../src/floorBalance'
import { approveFloor, draftMark, floorApproved, floorReview } from '../src/floorApproval'
import { floorSheet, floorSheets } from '../src/floorDocs'
import { houseDemo } from '../src/demo3'
import { makeInstallerProfile, readInstallerProfiles } from '../src/floorProfiles'
import { migrateProject } from '../src/model'
import { backupArchive, useStore } from '../src/storage'
import demo32 from './fixtures/floor-v32-demo.json'

const baseline=()=>structuredClone(demo32) as House
const houseFrom=(id:string)=>{
  const h=baseline()
  h.levels[0].rooms=h.levels[0].rooms.filter(r=>r.id===id)
  h.circuits=h.circuits.filter(c=>c.room===id)
  return h
}

test('3.3: паспорт трубы и выбранный способ изгиба влияют на допустимость',()=>{
  assert.equal(new Set(knowledge.map(r=>r.id)).size,knowledge.length)
  assert.ok(pipeProducts.every(p=>knowledge.some(r=>r.id==='pipe-'+p.id&&r.source.url)))
  const s={...heatDefaults,diameter:16,tubeWall:2,product:'uponor-comfort-plus',bendMethod:'hand' as const,radius:80}
  assert.equal(minimumBend(s),128)
  assert.equal(minimumBend({...s,bendMethod:'supported'}),80)
  assert.equal(minimumBend({...s,product:'kan-bluepert',material:'PE-RT'}),80)
  assert.ok(checkHeatSettings(s).some(r=>r.severity==='block'))
  assert.ok(!checkHeatSettings({...s,bendMethod:'supported'}).some(r=>r.severity==='block'))
  assert.ok(checkHeatSettings({...s,tubeWall:2.3}).some(r=>r.message.includes('паспортом')))
  const level=makeLevel(),room=makeRoom('Проверка паспорта',rect(0,0,3200,2800))
  level.rooms=[room];room.heat=s
  const result=calculateRoom(level,room,[],[])
  assert.equal(result.complete,false)
  assert.equal(result.circuits.length,0)
  assert.match(result.messages.join(' '),/128 мм/)
  assert.equal(room.heat.radius,80)
})

test('3.3: адаптивные шаблоны и отступ ГОСТ активируются по данным проекта',()=>{
  const h=baseline(),l=h.levels[0],bath=l.rooms.find(r=>r.id==='bath')!,hall=l.rooms.find(r=>r.id==='hall')!
  assert.ok(roomStrategy(l,bath).templates.some(t=>t.id==='shower'))
  assert.ok(roomStrategy(l,bath).templates.some(t=>t.id==='edge-pitch'))
  assert.ok(roomStrategy(l,hall).stitch)
  const r=makeRoom('Жилая',rect(0,0,3750,3400))
  assert.equal(roomStrategy(l,r).preferred[0],'spiral')
  const s={...heatDefaults,inner:25,outer:25}
  assert.ok(!checkHeatSettings(s).some(f=>f.id==='gost-70834-9.1.4'))
  assert.ok(checkHeatSettings({...s,gost70834:true}).some(f=>f.id==='gost-70834-9.1.4'&&f.severity==='block'))
})

test('3.3: Г-образный коридор выравнивается с обеими подводками на существующих парах',()=>{
  const h=baseline(),l=h.levels[0],r=l.rooms.find(q=>q.id==='hall')!
  const prior=h.circuits.filter(c=>c.room===r.id),other=h.circuits.filter(c=>c.room!==r.id)
  const full=(loops:Circuit[])=>loops.map(c=>circuitTrace(c,l,h.collectors.find(k=>k.id===c.collector)).total)
  const spread=(xs:number[])=>Math.max(...xs)-Math.min(...xs)
  const options={
    profile:'even',connection:'required',balance:{scope:'room',tolerance:1},
  } as const
  const result=planHeating([{level:l,rooms:[r]}],h.circuits,h.collectors,options,prior.map(c=>c.id))
  assert.equal(result.complete,true)
  assert.ok(result.balance![0].difference!>35)
  assert.ok(result.circuits.every(c=>!loopCheck(c,l,h.collectors.find(k=>k.id===c.collector)).issues.some(i=>i.code==='joint')))
  const planned=houseDemo().house!.levels[0]
  assert.deepEqual(planned.rooms,l.rooms)
  const runs=planHeating([{level:planned,rooms:[r]}],h.circuits,h.collectors,options,prior.map(c=>c.id))
  assert.equal(runs.complete,true,runs.messages.join(' '))
  assert.equal(runs.circuits.length,2)
  assert.ok(spread(full(runs.circuits))<spread(full(prior))*.3)
  assert.equal(runs.balance?.[0].measured,2)
  assert.equal(runs.balance?.[0].reached,false)
  assert.ok(runs.balance![0].difference!>1)
  assert.equal(measureCoverage(planned,r,[...other,...runs.circuits],h.collectors,false,2.5).missed,0)
  for(const c of runs.circuits){
    const {trace,issues}=loopCheck(c,planned,h.collectors.find(k=>k.id===c.collector),[...other,...runs.circuits],h.collectors)
    assert.equal(issues.filter(i=>i.blocking||i.code==='joint').length,0)
    assert.ok(trace.feed>0&&trace.back>0&&trace.total<lengthLimit(c.settings))
    assert.ok(trace.parts.some(p=>Math.abs(p.a[1]-p.b[1])>1))
  }
})

test('3.3: короткий участок вокруг душевой встраивается в соседний ход без потери покрытия',()=>{
  const h=baseline(),level=h.levels[0],room=level.rooms.find(r=>r.id==='bath')!
  const existing=h.circuits.filter(c=>c.level===level.id&&c.room===room.id)
  const other=h.circuits.filter(c=>!existing.includes(c))
  assert.equal(existing.length,4)
  const result=calculateRoom(level,room,other,h.collectors,{connection:'draft'})
  assert.equal(result.complete,true,result.messages.join(' '))
  assert.equal(result.circuits.length,3)
  assert.equal(measureCoverage(level,room,[...other,...result.circuits],h.collectors,false,2.5).missed,0)
  for(const c of result.circuits){
    const {trace,issues}=loopCheck(c,level,undefined,[...other,...result.circuits],h.collectors)
    assert.ok(trace.body>10000&&trace.total<lengthLimit(c.settings))
    assert.ok(!issues.some(i=>i.blocking||i.code==='joint'),JSON.stringify(issues))
  }
  assert.equal(h.collectors.length,11)
})

test('3.3: выравнивание дома, этажа и коллектора использует полные длины',()=>{
  const h=houseFrom('master'),l=h.levels[0],other=structuredClone(l)
  other.id='second-floor';other.name='Второй этаж'
  const second=h.collectors.filter(c=>h.circuits.some(q=>q.collector===c.id)).map(c=>({...c,id:c.id+'-2',level:other.id}))
  const copied=h.circuits.map(c=>({...c,id:c.id+'-2',level:other.id,collector:c.collector+'-2'}))
  h.levels.push(other);h.collectors.push(...second);h.circuits.push(...copied)
  const house=balanceReport(h.levels,h.circuits,h.collectors,{scope:'house',tolerance:.5})[0]
  assert.equal(house.measured,4)
  assert.ok(house.reached&&house.target!>56)
  assert.equal(balanceReport(h.levels,h.circuits,h.collectors,{scope:'level',tolerance:.5}).length,2)
  const onCollector=balanceReport(h.levels,h.circuits,h.collectors,{scope:'collector',tolerance:.5,target:99},second[0].id)[0]
  assert.equal(onCollector.measured,1)
  assert.equal(onCollector.reached,false)
  const missing={...copied[0],collector:undefined}
  const group=balanceReport(h.levels,[...h.circuits.slice(0,-2),missing],h.collectors,{scope:'group',tolerance:1})[0]
  assert.equal(group.measured,2)
  assert.equal(group.circuits,3)
  assert.equal(group.reached,false)
  const result=planHeating(h.levels.map(level=>({level,rooms:level.rooms})),h.circuits,h.collectors,{
    connection:'required',profile:'even',balance:{scope:'house',tolerance:.5},
  },h.circuits.map(c=>c.id))
  assert.equal(result.complete,true,result.messages.join(' '))
  assert.equal(result.balance?.[0].measured,4)
  assert.ok(result.balance?.[0].reached)
  assert.equal(new Set(result.circuits.map(c=>c.collector+':'+c.way)).size,4)
})

test('3.3: черновик сохраняется, геометрическая правка отзывает утверждение',()=>{
  const p=houseDemo()
  assert.ok(floorReview(p.house!).some(i=>i.id==='unassigned'&&i.critical))
  assert.equal(approveFloor(p.house!,1),false)
  assert.ok(floorSheet(p,floorSheets(p)[0],50,'A3').markup.includes(draftMark))
  p.house=houseFrom('master')
  assert.ok(approveFloor(p.house,2),floorReview(p.house).map(i=>i.message).join('; '))
  assert.ok(floorApproved(p.house))
  assert.ok(!floorSheet(p,floorSheets(p)[0],50,'A3').markup.includes(draftMark))
  const edit=structuredClone(p)
  edit.house.levels[0].rooms[0].heat.target=40
  assert.equal(floorApproved(edit.house),false)
  assert.ok(floorReview(edit.house).some(r=>r.id==='new-length-limit'))
  assert.ok(migrateProject(edit).house?.circuits.length)
  const state=useStore.getState()
  state.add(edit);state.version()
  assert.equal(useStore.getState().p.house!.circuits.length,2)
  assert.ok(useStore.getState().versions.some(v=>v.project.id===edit.id))
})

test('3.3: профиль хранится в резервной копии и не включает применение ГОСТ',()=>{
  const profile=makeInstallerProfile('installer-33','Мой профиль',{...heatDefaults,gost70834:true,shortPolicy:'merge'},[150,175,150],
    {scope:'collector',tolerance:2,target:75},'even')
  assert.deepEqual(profile.steps,[150,175])
  assert.ok(!Object.hasOwn(profile.heat,'gost70834'))
  const state=useStore.getState()
  state.saveInstallerProfile(profile)
  const archive=backupArchive(useStore.getState())
  assert.deepEqual(readInstallerProfiles(JSON.parse(JSON.stringify(archive.installerProfiles)),heatDefaults),[profile])
  state.removeInstallerProfile(profile.id)
  state.importFile(archive)
  assert.deepEqual(useStore.getState().installerProfiles.find(p=>p.id===profile.id),profile)
})
