import assert from 'node:assert/strict'
import test from 'node:test'
import { houseDemo } from '../src/demo3'
import { floorCsv } from '../src/floorDocs'
import { planHeating } from '../src/floorEngine'
import { measureCoverage } from '../src/floorCoverage'
import { circuitTrace, lengthLimit, loopCheck, tracePoints } from '../src/floorHeat'
import { defaultSpoolOptions, spoolScore, spoolWindow } from '../src/floorSpool'
import { type Circuit, type Collector, type House, type HouseLevel, heatDefaults, makeLevel, makeRoom, rect, validHouse } from '../src/house'
import { distance, migrateProject, newProject } from '../src/model'

function manifold(level:HouseLevel,id:string,at:Collector['at'],angle=0):Collector{
  return {id,name:id,level:level.id,at,angle,ways:1,spacing:50,barGap:175,height:500,returnHeight:380,
    diameter:16,thread:'Евроконус',cabinet:false,meters:true,servo:false}
}

function shop(width:number,maximum=99,farCollector=false):House{
  const level=makeLevel(),room=makeRoom('Цех',rect(0,0,width,2250))
  room.heat={...room.heat,pattern:'snake',target:maximum}
  level.outline=room.outline;level.rooms=[room]
  const collectors=[manifold(level,'К1',[30,1125])]
  if(farCollector)collectors.push(manifold(level,'К2',[width-30,1125]))
  return {levels:[level],collectors,circuits:[]}
}

function adjacentRooms():House{
  const level=makeLevel(),a=makeRoom('Кабинет',rect(0,0,3170,2450)),b=makeRoom('Библиотека',rect(3170,0,3170,2450))
  level.outline=rect(0,0,6340,2450);level.rooms=[a,b]
  for(const r of level.rooms){r.temperatureZone='Жилая';r.heat.pattern='snake'}
  level.passages=[{id:'door',kind:'door',at:[3170,500],width:900,name:'Дверь'},
    {id:'sleeve',kind:'sleeve',at:[3170,2240],width:410,name:'Проход к коллектору'}]
  return {levels:[level],collectors:[manifold(level,'К1',[3120,2420],-90)],circuits:[]}
}

const calculate=(h:House,mergeRooms=false)=>planHeating(h.levels.map(level=>({level,rooms:level.rooms})),h.circuits,h.collectors,{
  profile:'coil',connection:'required',spool:{...defaultSpoolOptions,mergeRooms},
},h.circuits.map(c=>c.id))

function verify(h:House,circuits:Circuit[]){
  const levels=h.levels
  for(const level of levels)for(const room of level.rooms){
    const coverage=measureCoverage(level,room,circuits,h.collectors,false,2.5)
    assert.ok(coverage.checked>0)
    assert.equal(coverage.missed,0)
  }
  const ports=new Set()
  return circuits.map(c=>{
    const level=levels.find(l=>l.id===c.level)!,col=h.collectors.find(k=>k.id===c.collector)
    const {trace,issues}=loopCheck(c,level,col,circuits,h.collectors)
    assert.ok(trace.feed>0&&trace.back>0)
    assert.ok(trace.parts.some(p=>Math.abs(p.b[1]-p.a[1])>1))
    assert.deepEqual(issues.filter(w=>w.blocking||w.code==='joint'),[])
    assert.ok(trace.total<=lengthLimit(c.settings)+1e-5)
    assert.ok(trace.total/1000+c.settings.reserve<=c.settings.spool+1e-8)
    assert.ok(!ports.has(c.collector+':'+c.way))
    ports.add(c.collector+':'+c.way)
    const points=tracePoints(trace,Math.PI/360)
    const chordLength=points.reduce((n,p,i)=>n+(i?distance(p,points[i-1]):0),0)
    assert.ok(Math.abs(chordLength-trace.total)<.1)
    return trace
  })
}

test('Бухта: цель расхода и предельная длина трассы заданы отдельно',()=>{
  const range=spoolWindow(heatDefaults,1)
  assert.equal(range.minimum,98000)
  assert.equal(range.limit,99000)
  assert.equal(range.consumptionMin,99)
  assert.equal(spoolWindow({...heatDefaults,target:80},1).possible,false)
  const trace={parts:[],body:95500,feed:1500,back:1500,total:98500,errors:[]}
  assert.equal(spoolScore([{settings:heatDefaults,trace,verified:true}],1).full,1)
  assert.equal(spoolScore([{settings:heatDefaults,trace:{...trace,back:0},verified:true}],1).unverified,1)
  assert.equal(spoolScore([{settings:heatDefaults,trace:{...trace,total:99001},verified:true}],1).full,0)
})

test('Бухта: прямоугольный цех перераспределяет границу в пользу одной полной бухты',()=>{
  const h=shop(8500,99,true),r=calculate(h)
  assert.equal(r.complete,true,r.rooms[0].messages.join(' '))
  assert.equal(r.spools![0].full,1)
  assert.equal(r.spools![0].remaining,1)
  assert.equal(r.circuits.length,2)
  const [large,small]=verify(h,r.circuits).sort((a,b)=>b.total-a.total)
  assert.ok(large.total>=98000&&small.total<35000)
  assert.equal(h.collectors.length,2)
})

test('Бухта: две комнаты общей зоны покрывает одна непрерывная трасса после согласия',()=>{
  const h=adjacentRooms(),without=calculate(h)
  assert.ok(without.circuits.every(c=>!c.shared))
  const result=calculate(h,true),[c]=result.circuits
  assert.ok(result.complete,result.rooms.flatMap(r=>r.messages).join(' '))
  assert.equal(result.circuits.length,1)
  assert.equal(result.spools![0].full,1)
  assert.equal(result.spools![0].merged,1)
  assert.equal(c.shared?.passage,'door')
  const [trace]=verify(h,[c])
  assert.ok(trace.total>98000&&trace.total<99000)
  const p=newProject();p.house={...h,circuits:[c]}
  assert.ok(validHouse(p.house))
  assert.deepEqual(migrateProject(p).house?.circuits[0].shared,c.shared)
  assert.match(floorCsv(p),/Кабинет \+ Библиотека/)
  const level=structuredClone(h.levels[0]);level.rooms[1].temperatureZone='Отдельная зона'
  assert.ok(loopCheck(c,level,h.collectors[0]).issues.some(q=>q.code==='shared'&&q.blocking))
  level.rooms[1].temperatureZone='Жилая'
  level.passages=level.passages.filter(q=>q.id!=='door')
  assert.ok(loopCheck(c,level,h.collectors[0]).issues.some(q=>q.code==='shared'&&q.blocking))
})

test('Бухта: узкая планировка покрыта, предел 80 м остаётся отдельным ограничением',()=>{
  const h=shop(3000,80),r=calculate(h)
  assert.equal(r.complete,true)
  assert.equal(r.spools![0].full,0)
  assert.equal(r.spools![0].remaining,1)
  assert.match(r.rooms[0].messages.join(' '),/от 98 м.*80 м/)
  const [trace]=verify(h,r.circuits)
  assert.ok(trace.total<80000)
})

test('Бухта: в той же глубине цех 6,96 м расходует 99–100 м с запасом',()=>{
  const h=shop(6960),r=calculate(h)
  assert.equal(r.complete,true)
  assert.equal(r.spools![0].full,1)
  const [trace]=verify(h,r.circuits)
  assert.ok(trace.total/1000+r.circuits[0].settings.reserve>=99)
})

test('Бухта: демонстрационная кухня учитывает реальные варианты обеих подводок',()=>{
  const h=houseDemo().house!,level=h.levels[0],room=level.rooms.find(q=>q.id==='kitchen')!
  const yesterday=h.circuits.filter(c=>c.room===room.id)
  assert.ok(yesterday.every(c=>circuitTrace(c,level,h.collectors.find(k=>k.id===c.collector)).total<98000))
  const result=planHeating([{level,rooms:[room]}],h.circuits,h.collectors,{profile:'coil',connection:'required'},yesterday.map(c=>c.id))
  assert.equal(result.complete,true,result.rooms[0].messages.join(' '))
  assert.equal(result.spools![0].full,1)
  assert.equal(result.circuits.length,2)
})
