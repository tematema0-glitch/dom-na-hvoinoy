import assert from 'node:assert/strict'
import test from 'node:test'
import {calculateRoom,planHouseFloor} from '../src/floorEngine'
import {connectBody, freePorts} from '../src/floorLeads'
import {circuitTrace, lengthLimit, loopCheck} from '../src/floorHeat'
import {measureCoverage} from '../src/floorCoverage'
import {floorSheet, floorSheets} from '../src/floorDocs'
import {loopRows, packCoils, verticalTravel} from '../src/floorSchedule'
import {houseDemo} from '../src/demo3'
import {migrateProject} from '../src/model'
import {floorCollectorSheets} from '../src/schematic'
import {type Circuit,type Collector,type House,type HouseRoom,collectorPort,makeLevel,makeRoom,rect,validHouse} from '../src/house'
import before from './fixtures/floor-v31-demo.json'

function roomFixture(w=3000,d=2700){
  const level=makeLevel(),room=makeRoom('Испытание',rect(1600,1600,w,d))
  level.rooms.push(room)
  return {level,room}
}
function manifold(level:string,at:Collector['at'],id='test-k'):Collector{
  return {id,name:id,level,at,angle:0,ways:1,spacing:50,barGap:175,height:505,returnHeight:355,
    diameter:16,thread:'Евроконус',cabinet:false,meters:true,servo:false}
}
function expectGeometry(level:ReturnType<typeof makeLevel>,room:HouseRoom,result:ReturnType<typeof calculateRoom>,collectors:Collector[]=[]){
  assert.equal(result.complete,true,result.rooms[0].messages.join('; '))
  assert.equal(measureCoverage(level,room,result.circuits,collectors,false,2.5).missed,0)
  for(const c of result.circuits){
    const {trace,issues}=loopCheck(c,level,collectors.find(q=>q.id===c.collector),result.circuits,collectors)
    assert.ok(trace.total<=lengthLimit(c.settings))
    assert.equal(issues.filter(i=>i.blocking).length,0)
    assert.ok(trace.parts.filter(a=>a.type==='arc').every(a=>a.radius>=c.settings.radius))
  }
}
test('3.2: цель 99 м ограничивает полную длину, оптимизация не дополняет один малый контур',()=>{
  const {level,room}=roomFixture()
  const result=calculateRoom(level,room,[],[])
  expectGeometry(level,room,result)
  assert.equal(result.circuits.length,1)
  assert.ok(circuitTrace(result.circuits[0],level).body<85000)
  assert.equal(room.heat.step,150)
})
test('3.2: чередующиеся витки улитки и непрерывное соединение в центре',()=>{
  const {level,room}=roomFixture(3046,3346)
  room.heat.pattern='spiral'
  const result=calculateRoom(level,room,[],[])
  expectGeometry(level,room,result)
  const [spiral]=result.circuits
  assert.equal(spiral.settings.pattern,'spiral')
  assert.ok(spiral.points.length>20)
  assert.ok(Math.abs(spiral.points[0][0]-spiral.points.at(-1)![0])<151)
})
test('3.2: узкая полоса и двойная змейка',()=>{
  const {level,room}=roomFixture(1300,5600)
  room.heat.pattern='snake'
  const snake=calculateRoom(level,room,[],[])
  expectGeometry(level,room,snake)
  assert.equal(snake.circuits.length,1)
  assert.equal(snake.circuits[0].settings.pattern,'snake')
  Object.assign(room,{outline:rect(1600,1600,3700,2950),heat:{...room.heat,pattern:'double'}})
  const double=calculateRoom(level,room,[],[])
  expectGeometry(level,room,double)
  assert.equal(double.circuits.length,1)
  assert.equal(double.circuits[0].settings.pattern,'double')
})
test('3.2: соединение обеих подводок через разрешённый проём, разные отметки и предел',()=>{
  const level=makeLevel(),technical=makeRoom('Коридор',rect(0,0,1200,4000)),r=makeRoom('Кабинет',rect(1200,0,1800,4000))
  level.rooms=[technical,r]
  level.passages=[{id:'s',name:'Гильза',kind:'sleeve',at:[1200,1400],width:850}]
  const c:Circuit={id:'f',name:'ТП-01',level:level.id,room:r.id,settings:{...r.heat,step:175,target:10},
    points:[[1500,1300],[2550,1300],[2550,1475],[1500,1475]],color:'#a00',origin:'auto'}
  const col=manifold(level.id,[365,1387.5])
  const [joined]=connectBody(level,r,c,{collector:col,way:1},[],[col])
  assert.ok(joined)
  const trace=circuitTrace(joined,level,col)
  assert.ok(trace.body>2000&&trace.feed>1100&&trace.back>1050)
  const h={levels:[level],collectors:[col],circuits:[joined]}
  assert.equal(collectorPort(col,1,true)[1],355)
  assert.equal(collectorPort(col,1)[1],505)
  assert.ok(Math.abs(verticalTravel(loopRows(h)[0])-(505+355-2*c.settings.height))<.001)
  assert.ok(loopCheck(joined,{...level,passages:[]},col).issues.some(i=>i.code==='wall'))
  const raised={...col,height:9600}
  assert.ok(loopCheck(joined,level,raised,[],[raised]).issues.some(i=>i.code==='length'))
})
test('3.2: несколько коллекторов, занятая пара и нехватка выходов',()=>{
  const h=structuredClone(before) as House,l=h.levels[0],r=l.rooms.find(r=>r.id==='kitchen')!
  const col=h.collectors[0],other={...col,id:'alternative'}
  assert.deepEqual(freePorts([col,other],l.id,h.circuits).map(p=>[p.collector.id,p.way]),[[other.id,1],[other.id,2]])
  const unavailable=calculateRoom(l,r,[],[{...col,ways:1}],{connection:'required'})
  assert.equal(unavailable.complete,false)
  assert.match(unavailable.rooms[0].messages.join(' '),/пар/)
})
test('3.2: перерасчёт ванной объединяет проходы, охраняет душевую и смену шага',()=>{
  const h=structuredClone(before) as House,l=h.levels[0],r=l.rooms.find(r=>r.id==='bath')!
  const saved=h.circuits.filter(c=>c.room===r.id)
  const preview=planHouseFloor(l,[r],saved,[],{connection:'draft'},saved.map(c=>c.id))
  expectGeometry(l,r,preview)
  assert.ok(preview.circuits.length<=4)
  assert.deepEqual(preview.replaced,saved.map(c=>c.id))
  assert.equal(preview.rooms[0].step,175)
  assert.equal(r.zones[1].step,150)
  assert.ok(preview.circuits.some(q=>q.settings.step===150||q.settings.pattern==='mixed'))
  assert.ok(validHouse(h))
})
test('3.2: препятствия и колонна не пропускают трубы; фактическое покрытие проверено',()=>{
  const {level,room}=roomFixture(4400,3800)
  const obstacle=(n:number,x:number,z:number)=>({id:'block'+n,name:'Препятствие',type:'exclude' as const,offset:45,
    outline:rect(x,z,600,500)})
  room.outline=rect(2000,2000,4400,3800)
  room.zones=[obstacle(1,2600,2550),obstacle(2,4900,4700)]
  const blocked=calculateRoom(level,room,[],[])
  expectGeometry(level,room,blocked)
  assert.ok(blocked.rooms[0].coverage.excluded>1)
  room.zones=[]
  level.lines=[{id:'col',name:'Колонна',from:[4350,3420],to:[4350,3680],width:250,kind:'column'}]
  const column=calculateRoom(level,room,[],[])
  expectGeometry(level,room,column)
  assert.ok(column.circuits.length<=3)
})
test('3.2: L-коридор и П-план не дробятся по горизонтальным сечениям',()=>{
  const l=(structuredClone(before) as House).levels[0],hall=l.rooms.find(r=>r.id==='hall')!
  const result=calculateRoom(l,hall,[],[])
  expectGeometry(l,hall,result)
  assert.equal(result.circuits.length,2)
  const {level,room}=roomFixture()
  room.outline=[[1200,1200],[5400,1200],[5400,5000],[4120,5000],[4120,2580],[2480,2580],[2480,5000],[1200,5000]]
  const u=calculateRoom(level,room,[],[])
  expectGeometry(level,room,u)
  assert.ok(u.circuits.length<=3)
})
test('3.2: коллизия и частичное покрытие блокируют применение, ручная трасса сохраняется',()=>{
  const {level,room}=roomFixture(5800,4800)
  const first=calculateRoom(level,room,[],[])
  const [manual,second]=first.circuits
  const original={...manual,origin:'manual' as const}
  const old=[original,second],unchanged=structuredClone(old)
  const stages:string[]=[]
  const preview=planHouseFloor(level,[room],old,[],{connection:'draft'},[second.id],s=>stages.push(s.phase??''))
  assert.deepEqual(preview.replaced,[second.id])
  assert.deepEqual(old,unchanged)
  assert.ok(stages.includes('pattern')&&stages.at(-1)==='done')
  assert.ok(preview.circuits.every(c=>c.id!==original.id))
  const partial=measureCoverage(level,room,[manual],[],false)
  assert.ok(partial.uncovered>1)
  const collision={...manual,id:'dup'}
  assert.ok(loopCheck(collision,level,undefined,[manual]).issues.some(q=>q.code==='intersection'))
})
test('3.2: оптимизация бухт без сращивания и полноценные векторные листы',()=>{
  const p=houseDemo(),h=p.house!,rows=loopRows(h),verified=rows.find(r=>r.trace.feed>0&&r.trace.back>0)!
  const lengths=[44,37,30,29,26,26]
  const parts=lengths.map((m,i)=>({...verified,c:{...verified.c,id:'coil-'+i,settings:{...verified.c.settings,reserve:1}},trace:{...verified.trace,total:m*1000}}))
  const plan=packCoils(parts)
  assert.equal(plan.coils.length,2)
  assert.equal(plan.coils.flatMap(b=>b.cuts).length,lengths.length)
  assert.ok(plan.coils.every(b=>b.left>=0&&b.used+b.reserve+b.left===b.capacity))
  const sheets=floorSheets(p)
  for(const kind of ['plan','room','register','coils','leads','collectors']){
    const sheet=floorSheet(p,sheets.find(s=>s.kind===kind)!,50,'A3')
    assert.match(sheet.markup,/<svg /)
    assert.match(sheet.markup,/BOILER ROOM STUDIO 3.3/)
    assert.ok(!sheet.markup.includes('NaN'))
  }
  assert.ok(validHouse(JSON.parse(JSON.stringify(h))))
  const manifoldPages=floorCollectorSheets(p)
  assert.ok(manifoldPages.length>1)
  for(const c of h.collectors)assert.ok(manifoldPages.some(page=>page.markup.includes(c.name+' ·')))
  assert.ok(validHouse(before as House))
  const old=migrateProject({...p,demoVersion:3.1,house:structuredClone(before) as House})
  assert.deepEqual(old.house,before)
})
