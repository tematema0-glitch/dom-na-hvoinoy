import assert from 'node:assert/strict'
import test from 'node:test'
import { autoLay, planFloor } from '../src/floorAuto'
import { measureCoverage } from '../src/floorCoverage'
import legacyFloor from './fixtures/floor-v3.json'
import { circuitTrace, houseChecks, lengthLimit, loopCheck, roundedTrace, tracePoints } from '../src/floorHeat'
import { type Circuit, type Collector, type HouseLevel, area, changePlanEdge, makeLevel, makeRoom, rect, validHouse, validPolygon } from '../src/house'
import { houseDemo } from '../src/demo3'
import { floorCsv, floorSheet, floorSheets } from '../src/floorDocs'
import { addStrokePoint, loopRows, packCoils } from '../src/floorSchedule'
import { distance, type Vec } from '../src/model'

const fixture=()=>{
  const level=makeLevel(),room=makeRoom('Тест',rect(0,0,5800,4800))
  level.rooms.push(room)
  return {level,room}
}
test('Планы: прямоугольник и Г-комната; изменение геометрии и блокировка стороны',()=>{
  const {level,room}=fixture()
  const l=makeRoom('Г-комната',[[6000,0],[11500,0],[11500,1500],[9100,1500],[9100,4400],[6000,4400]])
  level.rooms.push(l)
  assert.equal(area(room.outline)/1e6,27.84)
  assert.equal(area(l.outline)/1e6,17.24)
  assert.ok(validPolygon(l.outline))
  assert.ok(changePlanEdge(l.outline,0,5500,'start'))
  assert.equal(changePlanEdge(l.outline,0,5200,'start',[1]),undefined)
  assert.ok(!validPolygon([[0,0],[200,200],[0,200],[200,0]]))
})
test('Ручная линия: точный радиус, длина дуги и независимая проверка длины по хордам',()=>{
  let p=addStrokePoint([], [200,200])
  p=addStrokePoint(p,[400,205]);p=addStrokePoint(p,[600,180]);p=addStrokePoint(p,[602,600])
  assert.deepEqual(p,[[200,200],[600,200],[600,600]])
  const t=roundedTrace(p.map(a=>({at:[a[0],38,a[1]] as Vec,section:'body'})),65)
  assert.equal(t.errors.length,0)
  assert.ok(Math.abs(t.total-(670+65*Math.PI/2))<1e-9)
  const pts=tracePoints(t,Math.PI/2000)
  const numeric=pts.slice(1).reduce((sum,q,i)=>sum+distance(q,pts[i]),0)
  assert.ok(Math.abs(numeric-t.total)<.001)
  assert.match(roundedTrace([{at:[0,0,0],section:'body'},{at:[40,0,0],section:'body'},{at:[40,0,35],section:'body'}],65).errors[0],/радиус/)
})
test('Площадь 5800 × 4800: покрытие при любом предпочтении схемы и пределе 99 м',()=>{
  const {level,room}=fixture()
  for(const pattern of ['spiral','snake','double'] as const){
    room.heat.pattern=pattern;room.heat.mode='target';room.heat.hard=false
    const old=structuredClone(room.heat),checked=autoLay(level,room)
    assert.deepEqual(room.heat,old)
    assert.ok(checked.complete,pattern+' '+checked.messages.join('; '))
    assert.equal(checked.rooms[0].coverage.missed,0)
    assert.equal(checked.circuits.length,2)
    if(checked.circuits.some(c=>c.settings.pattern!==pattern))assert.match(checked.messages.join(' '),/Предложена другая схема/)
    for(const c of checked.circuits){
      const trace=loopCheck(c,level,undefined,checked.circuits)
      assert.ok(trace.trace.total<=99000&&trace.trace.total>70000)
      assert.equal(c.settings.step,150)
      assert.ok(!trace.issues.some(i=>i.blocking))
    }
  }
})
test('Кухня 3.0: маска находит пустой центр, перерасчёт сохраняет данные до применения',()=>{
  const {level,circuits,collectors}=structuredClone(legacyFloor) as {level:HouseLevel;circuits:Circuit[];collectors:Collector[]}
  const room=level.rooms.find(r=>r.id==='kitchen')!
  assert.equal(area(room.outline)/1e6,27.84)
  const old=measureCoverage(level,room,circuits,collectors)
  assert.ok(old.uncovered>9)
  assert.ok(old.uncoveredRuns.some(r=>r.x<4500&&r.x+r.width>4500&&r.z<2400&&r.z+r.height>=2400))
  const [automatic]=circuits,before=JSON.stringify(level)
  const repl=planFloor(level,[room],circuits,collectors,undefined,[automatic.id])
  assert.ok(repl.complete)
  assert.deepEqual(repl.replaced,[automatic.id])
  assert.equal(repl.circuits.length,2)
  assert.equal(JSON.stringify(level),before)
  assert.equal(circuits[0].id,automatic.id)
  const retained={...automatic,origin:'manual' as const}
  const clash=planFloor(level,[room],[retained],collectors,{collector:collectors[0],way:1},[])
  assert.equal(clash.complete,false)
  assert.deepEqual(clash.replaced,[])
  assert.match(clash.rooms[0].messages.join(' '),/Нет свободной пары/)
})
test('Г-образный коридор 28,32 м²: оба рукава и проверка с интервалом 2,5 мм',()=>{
  const level=structuredClone(legacyFloor.level) as HouseLevel,room=level.rooms.find(r=>r.id==='hall')!
  assert.equal(area(room.outline)/1e6,28.32)
  const checked=autoLay(level,room)
  assert.ok(checked.complete)
  assert.ok(checked.circuits.length>=2)
  const refined=measureCoverage(level,room,checked.circuits,[],false,2.5)
  assert.equal(refined.missed,0)
  assert.ok(refined.eligible>24.5&&refined.eligible<24.8)
  assert.ok(checked.circuits.some(c=>c.points.some(([,z])=>z<4500)))
  assert.ok(checked.circuits.some(c=>c.points.some(([x])=>x>10000)))
})
test('Кухня с двумя парами: подводки, вертикали, полная длина и точное положение проходов',()=>{
  const h=houseDemo().house!,level=h.levels[0],room=level.rooms.find(r=>r.id==='kitchen')!,col=h.collectors[0]
  const plan=autoLay(level,room,[],[col],{collector:col,way:1})
  assert.ok(plan.complete&&plan.rooms[0].lengthsVerified,plan.messages.join(' '))
  assert.deepEqual(plan.circuits.map(c=>c.way).sort(),[1,2])
  for(const c of plan.circuits){
    const t=circuitTrace(c,level,col),points=tracePoints(t,Math.PI/2400)
    const numeric=points.slice(1).reduce((n,v,i)=>n+distance(v,points[i]),0)
    assert.ok(t.total<=99000&&t.total>84000)
    assert.ok(t.feed>300&&t.back>300)
    assert.ok(t.parts.find(p=>p.section==='feed')!.a[1]>c.settings.height)
    assert.ok(t.parts.findLast(p=>p.section==='back')!.b[1]>c.settings.height)
    assert.ok(Math.abs(t.total-(t.body+t.feed+t.back))<1e-6)
    assert.ok(Math.abs(t.total-numeric)<.035)
    assert.deepEqual(loopCheck(c,level,col,plan.circuits,[col]).issues,[])
    const noPass={...level,passages:[]}
    assert.ok(loopCheck(c,noPass,col).issues.some(i=>i.code==='wall'))
    const wrongPass={...level,passages:level.passages.map(s=>s.id.startsWith('kitchen-sleeve-')?{...s,at:[s.at[0]+275,s.at[1]] as [number,number]}:s)}
    assert.ok(loopCheck(c,wrongPass,col).issues.some(i=>i.code==='wall'))
  }
  const taller={...col,height:col.height+9000}
  assert.ok(loopCheck(plan.circuits[0],level,taller).issues.some(i=>i.code==='length'))
  const fewer={...col,ways:1}
  const incomplete=autoLay(level,room,[],[fewer],{collector:fewer,way:1})
  assert.equal(incomplete.complete,false)
  assert.ok(!incomplete.rooms[0].lengthsVerified||incomplete.rooms[0].coverage.missed>0)
})
test('Все комнаты демо: покрытие, предел, запретные зоны и отсутствие коллизий',()=>{
  const h=houseDemo().house!,level=h.levels[0]
  for(const room of level.rooms){
    const rows=h.circuits.filter(c=>c.room===room.id)
    const c=measureCoverage(level,room,rows,h.collectors,false,2.5)
    assert.equal(c.missed,0,room.name)
    assert.ok(c.eligible>0&&c.covered===c.eligible)
    for(const item of rows){
      const check=loopCheck(item,level,h.collectors.find(q=>q.id===item.collector),h.circuits,h.collectors)
      assert.ok(check.trace.total<=lengthLimit(item.settings))
      assert.ok(!check.issues.some(i=>i.blocking),item.name)
    }
  }
})
test('Невыполнимый разворот: частичный результат нельзя применить на всём этаже',()=>{
  const {level,room}=fixture(),small=makeRoom('Малая комната',rect(6500,200,1100,1000))
  level.rooms.push(small)
  room.heat={...room.heat,step:80,radius:90,count:1}
  const result=planFloor(level,level.rooms,[],[],undefined,[])
  assert.equal(result.complete,false)
  const [failed,passed]=result.rooms
  assert.match(failed.messages.join(' '),/меньше двух радиусов/)
  assert.ok(failed.coverage.uncovered>20)
  assert.ok(passed.complete)
})
test('Невозможная цель, отступы, запретная зона, другой шаг, пересечения и редактирование',()=>{
  const {level,room}=fixture()
  room.outline=[[0,0],[4100,0],[4100,1600],[2950,1600],[2950,4300],[0,4300]]
  room.zones=[{id:'no',type:'exclude',outline:rect(500,2100,900,1300),offset:50,name:'Тумба'},{id:'pitch',type:'pitch',outline:rect(1900,1600,1050,2650),offset:0,name:'Кромка',step:175}]
  const proposed=autoLay(level,room)
  assert.ok(proposed.circuits.some(c=>c.settings.step===175))
  const c=proposed.circuits[0]
  assert.ok(c.points.length>3)
  assert.ok(!loopCheck(c,level,undefined,proposed.circuits).issues.some(i=>i.blocking))
  const crossing={...c,points:[[200,200],[2200,200],[2200,2200],[400,2200],[400,440],[3000,440]] as Circuit['points']}
  assert.ok(loopCheck(crossing,level).issues.some(i=>i.code==='intersection'))
  const smaller={...level,rooms:[{...room,outline:rect(0,0,800,800)}]}
  assert.ok(loopCheck(c,smaller).issues.some(i=>i.code==='bounds'))
  room.heat.mode='target'
  const closest=autoLay(smaller,smaller.rooms[0])
  assert.ok(closest.messages.length)
  assert.ok(closest.circuits.every(q=>circuitTrace(q,smaller).total<99000))
})
test('Коллектор: выделенные пары, отказ от дублирования и расчёт непрерывных бухт',()=>{
  const p=houseDemo(),h=p.house!,l=h.levels[0],col=h.collectors[0],c=h.circuits[0]
  const copy={...c,id:'duplicated'}
  assert.ok(loopCheck(copy,l,col,[c],h.collectors).issues.some(i=>i.code==='assignment'))
  const row=loopRows(h).find(r=>r.c.id===c.id)!
  const small=[20,21,43,38].map((m,i)=>({...row,c:{...c,id:'t'+i},trace:{...row.trace,total:m*1000}}))
  const plan=packCoils(small)
  assert.equal(plan.coils.length,2)
  assert.ok(plan.coils.every(k=>k.left>=0))
  assert.equal(plan.coils.flatMap(q=>q.ids).length,4)
})
test('Габариты листа и масштаб контрольной линейки; CSV использует ту же модель',()=>{
  const p=houseDemo(),h=p.house!,home=floorSheets(p)[0]
  assert.ok(validHouse(JSON.parse(JSON.stringify(h))))
  const a3=floorSheet(p,home,50,'A3')
  assert.equal(a3.w,420);assert.equal(a3.h,297);assert.ok(a3.fixed)
  assert.match(a3.markup,/x1="14" y1="270" x2="34" y2="270"/)
  assert.match(a3.markup,/Масштаб 1:50/)
  assert.match(a3.markup,/ТП-01/)
  const a4=floorSheet(p,home,20,'A4')
  assert.equal(a4.w,297);assert.equal(a4.h,210);assert.ok(!a4.fixed)
  assert.match(a4.markup,/масштаб не выдержан/)
  assert.match(floorCsv(p),/"97[.]86";"1";"100";"1[.]14";"Б-01"/)
  assert.ok(houseChecks(h).filter(r=>r.issues.some(i=>i.blocking)).length===0)
})

test('Редактор патрубков, удаление связи и сохранённый размер используют устойчивые идентификаторы',async()=>{
  const { professionalDemo }=await import('../src/demo2')
  const { previewReplacement,setEquipment }=await import('../src/equipment')
  const { anchored, dimensionPoint, dimensionReference, portAt }=await import('../src/model')
  const p=professionalDemo(),l=p.pipes.find(l=>l.start)!,old=anchored(p,l.start)!
  const heater=p.units.find(u=>u.id===old.u.id)!
  const storedRef=dimensionReference(p,old.at,old.u.id,l.start)
  const copy=structuredClone(heater.item)
  copy.ports[old.index]={...old.pin,at:[old.pin.at[0]+16,old.pin.at[1],old.pin.at[2]],thread:'1″',threadStandard:'ISO 228',type:'Резьба внутренняя'}
  copy.ports.push({...old.pin,id:'manual-on-shell-1',name:'Пользовательская линия',direction:[1,0,0],at:[200,400,0]})
  const affected=previewReplacement(p,heater,copy)
  assert.ok(affected.some(q=>q.pipe===l.id&&q.edge==='start'&&q.status==='adapter'))
  setEquipment(p,heater.id,copy,affected)
  assert.equal(l.start?.portId,old.pin.id)
  assert.deepEqual(dimensionPoint(p,storedRef),portAt(heater,copy.ports[old.index]))
  const clean=structuredClone(heater.item)
  clean.ports=clean.ports.filter(q=>q.id!==old.pin.id)
  const recheck=previewReplacement(p,heater,clean)
  assert.ok(recheck.some(q=>q.pipe===l.id&&q.edge==='start'&&q.status==='lost'))
  setEquipment(p,heater.id,clean,recheck)
  assert.equal(l.start,undefined)
  assert.ok(p.pipes.some(q=>q.id===l.id))
})
test('Ведомость: подтверждённые отрезки раскраиваются с припуском и остатками',async()=>{
  const {cutStock,rows}=await import('../src/takeoff')
  const base={route:'Подача',diameter:28,clear:390,cut:400,from:'Отвод',to:'Тройник',qty:2,status:'Размеры заданы',system:'Отопление',eligible:true}
  const result=cutStock([{...base,id:'1'},{...base,id:'2',eligible:false}],28,1000,1,[420],2,3)
  assert.equal(result.bars.length,2)
  assert.deepEqual(result.bars.map(q=>q.left),[15,595])
  assert.equal(result.missed.length,0)
  assert.equal(result.ignored.length,1)
  const p=houseDemo()
  const items=rows(p)
  const model=loopRows(p.house!)
  assert.equal(items.filter(r=>r.name.includes('Пара подключений')).reduce((n,r)=>n+r.qty,0),model.filter(r=>r.c.way).length)
  assert.equal(items.filter(r=>r.unit==='бухта').reduce((n,r)=>n+r.qty,0),packCoils(model).coils.length)
})
