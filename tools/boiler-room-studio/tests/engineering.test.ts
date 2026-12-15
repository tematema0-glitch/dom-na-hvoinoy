import assert from 'node:assert/strict'
import {test} from 'node:test'
import {newProject, makeSmartPipe, makeSketchPipe, makeUnit, anchorFor, port, type Vec} from '../src/model'
import {draftPortMatch, flowFromStartPort, portMatch, portRouteLayer, threadNominal} from '../src/connections'
import {planNetwork, verifiedFits} from '../src/engineering'
import {inoxFittingCount, inoxMatch, inoxPipe, inoxPipeRows, inoxSystem} from '../src/valtecInox'
import {buildTopology,isPortTaken,unitPortId} from '../src/topology'
import {cutCSV, cutRows, cutStock, rows, type CutRow} from '../src/takeoff'
import { confirmPortSurvey, editablePortEvidence, isInstanceSurvey } from '../src/portEvidence'
import { insertAssembly } from '../src/assemblies'
import {check} from '../src/validation'
import {manualRoutePoint} from '../src/routing'
import {schemeSvg} from '../src/schematic'
import {sheets,svg} from '../src/documents'
import {commitConfig,defaultConfig} from '../src/equipment'

const line=(points:Vec[],d=28)=>({...makeSmartPipe('supply',d,inoxSystem),points})
function bend(h=400){
  const p=newProject()
  p.pipes=[line([[500,900,450],[1100,900,450],[1100,900+h,450],[1700,900+h,450]])]
  return p
}
test('Паспорт 0526 §4 · наружный диаметр и стенка не подменяют DN',()=>{
  assert.equal(inoxFittingCount,128)
  assert.deepEqual(inoxPipeRows.map(x=>x[0]),[15,18,22,28,35,42,54,76.1,88.9,108])
  assert.equal(inoxPipe(76.1)?.sku,'VTi.900.304.7620')
  assert.equal(inoxPipe(28)?.wall,1.2)
  assert.equal(inoxPipe(25),undefined)
  const p=bend()
  const stock=rows(p).find(r=>r.category==='Трубопроводы')!
  assert.equal(stock.sku,'VTi.900.304.2812')
  assert.equal(stock.qty,1.4) // two 600 − 76 + 25 blanks and one 400 − 2 × (76 − 25) blank
  assert.equal(p.pipes[0].dn,0)
})
test('Отводы 90° и 45° · размеры от оси, зазор и глубина посадки по паспорту',()=>{
  const p=bend()
  const n=planNetwork(p),pieces=cutRows(p,n)
  assert.deepEqual(n.fittings.map(f=>f.spec?.sku),['VTi.951.I.002828','VTi.951.I.002828'])
  assert.deepEqual(n.routes.get(p.pipes[0].id)!.spans.map(s=>s.cutLength),[549,298,549])
  assert.equal(pieces[1].minimum,30)
  assert.equal(pieces[1].eligible,true)
  const elbow=inoxMatch('elbow45',[28,28])!
  assert.deepEqual(elbow.faces,[52,52])
  assert.deepEqual(elbow.insertions,[25,25])
  assert.ok(verifiedFits(elbow))
})
test('Отсутствующую и неоднозначную посадку нельзя выпускать как подтверждённую',()=>{
  for(const d of [18,22,76.1]){
    const f=inoxMatch('elbow90',[d,d])!
    assert.ok(!verifiedFits(f))
    assert.ok(inoxPipe(d)?.reason)
  }
  assert.equal(inoxMatch('elbow90',[25,25]),undefined)
  assert.equal(verifiedFits(inoxMatch('reducer',[28,22])!),false)
})
test('Недостаток прямого участка блокирует раскрой, включая соприкосновение торцов и зазор 0,1 мм',()=>{
  for(const h of [152,152.1,181.9]){
    const p=bend(h)
    assert.ok(planNetwork(p).issues.some(i=>i.kind==='geometry'),String(h))
    assert.ok(!cutRows(p).some(r=>r.eligible))
  }
  assert.ok(cutRows(bend(182))[1].eligible)
})
test('Редукционный тройник · боковое плечо соответствует d2, две половины не конфликтуют',()=>{
  const spec=inoxMatch('tee',[28,28,15])!
  assert.equal(spec.sku,'VTi.931.I.281528')
  assert.deepEqual(spec.faces,[51.5,51.5,50])
  assert.deepEqual(spec.insertions,[25,25,22.7])
  const p=newProject(),main=line([[200,600,400],[1000,600,400]])
  const branch=line([[600,600,400],[600,900,400]],15)
  branch.branchStart={pipe:main.id,segment:0,fraction:.5}
  p.pipes=[main,branch]
  const n=planNetwork(p)
  assert.deepEqual(n.issues.filter(w=>w.kind!=='open'),[])
  assert.deepEqual(n.routes.get(main.id)?.spans.map(s=>s.cutLength),[373.5,373.5])
  assert.equal(n.routes.get(branch.id)?.spans[0].cutLength,272.7)
})
test('Подбор ответной резьбы по полу и размеру остаётся предварительным до подтверждения посадки',()=>{
  const pin={...port('Магистраль',[0,0,0],33.2,[1,0,0],'Резьба наружная'),thread:'G 1"'}
  const spec=inoxMatch('thread',[28,33.2],threadNominal(pin))!
  assert.equal(spec.sku,'VTi.902.I.002806')
  assert.equal(verifiedFits(spec),false)
  pin.type='Резьба внутренняя'
  assert.equal(inoxMatch('thread',[28,33.2],threadNominal(pin))?.sku,'VTi.901.I.002806')
  pin.thread='G 3/8"'
  assert.equal(inoxMatch('thread',[28,33.2],threadNominal(pin)),undefined)
})
function socket(){
  const p=newProject(),u=makeUnit('boiler',[400,900,500])
  u.item.ports=[{...port('Подача',[0,0,0],28,[1,0,0],'Пресс'),id:'out',insertion:20,connectionSystem:inoxSystem,
    evidence:{position:{grade:'A',label:'Синтетический контрольный торец'},direction:{grade:'A',label:'Синтетический контрольный вектор'}}}]
  const pipe=line([[400,900,500],[1400,900,500]])
  pipe.start=anchorFor(u,0)
  p.units=[u];p.pipes=[pipe]
  const pin=u.item.ports[0]
  return {p,u,pipe,pin,status:()=>buildTopology(p).ports.get(unitPortId(u.id,'out'))?.status}
}
test('Глубина встроенного патрубка входит в раскрой, направление потока проверяется на обоих концах',()=>{
  const {p,pipe,pin,status}=socket()
  assert.equal(cutRows(p)[0].cut,1020)
  assert.equal(status(),'connected')
  pin.flow='in'
  assert.equal(status(),'free')
  pipe.flow='reverse'
  assert.equal(status(),'connected')
  delete pin.insertion
  assert.equal(cutRows(p)[0].eligible,false)
})
test('Несогласованный тип, артикул, назначение или серия не образуют фиктивной связи',()=>{
  const {pipe,pin,status}=socket()
  pin.connectionSystem='Не та серия'
  assert.equal(status(),'free')
  pin.connectionSystem=inoxSystem
  pin.service='cold'
  assert.equal(status(),'free')
  pin.service='supply'
  pin.type='Фланец'
  assert.equal(portMatch(pipe,pin,28).status,'blocked')
  pin.type='Резьба наружная';pin.thread='G 1'
  pin.adapterIds=['Другой артикул']
  assert.equal(status(),'free')
  pin.adapterIds=['VTi.902.I.002806']
  assert.equal(status(),'connected')
})
test('Свойства материалов различают пресс-сталь и гофру, недопустимая стенка выявляется',()=>{
  const p=bend(),a=p.pipes[0]
  a.material='Гофрированная нержавеющая сталь';a.joint='Компрессия';a.wallThickness=16
  const n=planNetwork(p)
  assert.ok(n.issues.some(w=>w.text.includes('стенки')))
  assert.ok(!n.fittings.some(f=>f.spec?.maker==='VALTEC'))
})
test('Прямая с контрольной точкой даёт одну заготовку, одноимённые независимые трассы сохраняют позиции',()=>{
  const p=newProject()
  p.pipes=[line([[0,500,500],[400,500,500],[900,500,500]]),line([[0,500,900],[900,500,900]])]
  const list=cutRows(p)
  assert.deepEqual(list.map(r=>r.cut),[900,900])
  assert.notEqual(list[0].routeId,list[1].routeId)
  const row=rows(p)[0]
  p.prices[row.id]={supplier:'Поставщик',url:'https://example.test/1',cost:50,markup:20,discount:10}
  assert.deepEqual(rows(p).map(q=>[q.supplier,q.url,q.price]),[['Поставщик','https://example.test/1',54]])
})
const blank=(id:string,cut:number):CutRow=>({id,cut,diameter:28,clear:cut,from:'А',to:'Б',qty:1,eligible:true,route:'Труба',status:'',system:'',material:'Медь'})
test('Раскрой · подбор лучше первого размещения, без смешивания разных материалов и припусков',()=>{
  const group=[60,50,30,20,20,20].map((n,i)=>blank(String(i),n))
  const solution=cutStock(group,28,100,2,[],0,0)
  assert.deepEqual(solution.missed,[])
  assert.equal(solution.bars.length,2)
  assert.ok(solution.bars.every(q=>q.left===0))
  const r=cutStock([blank('1',400)],28,1000,1,[450],2,5,10)
  assert.equal(r.bars[0].left,3)
  assert.deepEqual(r.bars[0].pieces,[445])
  assert.throws(()=>cutStock([...group,{...blank('7',35),material:'PEX-a'}],28,100,2,[],0,0))
})
test('Пересечение теплоизоляции, дубли и зона обслуживания учитываются в проверке',()=>{
  const p=newProject(),a=line([[500,700,400],[1800,700,400]]),b=line([[500,700,450],[1800,700,450]])
  p.pipes=[a,b]
  assert.equal(check(p,undefined,false).length,0)
  a.insulation=25
  assert.ok(check(p,undefined,false).some(w=>w.kind==='collision'))
  const unit=makeUnit('boiler',[900,500,950])
  unit.item.zones=[{id:'one',label:'Шаблон',kind:'service',at:[0,0,-550],size:[120,300,120]}]
  p.units=[unit,{...structuredClone(unit),id:'copy'}]
  const warnings=check(p)
  assert.ok(warnings.some(w=>w.text.includes('Дубликат')))
  assert.ok(warnings.some(w=>w.kind==='service'&&w.text.includes('Шаблон')))
})
test('Семейства · крестовина сохраняет 4 порта, оси широкого коллектора имеют ровный шаг',()=>{
  const cross=makeUnit('fit-3',[0,0,0]).item
  assert.equal(commitConfig(cross,defaultConfig(cross),cross.size).ports.length,4)
  const header=makeUnit('manifold',[0,0,0]).item
  const result=commitConfig(header,{...defaultConfig(header),spacing:150,circuits:14},header.size)
  const xs=result.ports.filter(q=>q.id?.startsWith('flow-')).map(q=>q.at[0])
  assert.equal(xs.length,14)
  assert.ok(xs.slice(1).every((x,i)=>x-xs[i]===150))
})


test('Новый порт с собственным назначением не наследует слой другого контура прибора',()=>{
  const p=newProject(),u=makeUnit('pump',[1200,800,600])
  const feed={...line([[1200,900,600],[2900,900,600]]),start:anchorFor(u,0)}
  p.units=[u];p.pipes=[feed]
  const pin={...u.item.ports[1],service:'return',flow:'in' as const}
  assert.equal(flowFromStartPort(pin),'reverse')
  assert.equal(flowFromStartPort({...pin,flow:'out'}),'forward')
  assert.equal(flowFromStartPort({...pin,flow:'both'}),undefined)
  assert.equal(portRouteLayer(p,u.id,pin,'supply'),'return')
  const coupling={...pin,type:'Резьба внутренняя',thread:'1'}
  assert.equal(draftPortMatch(p,makeSmartPipe('supply'),u.id,coupling,28).status,'adapter')
  assert.equal(draftPortMatch(p,feed,u.id,coupling,28).status,'blocked')
  assert.equal(portRouteLayer(p,u.id,{...pin,service:undefined},'return'),'supply')
  const returnLayer=p.layers.find(l=>l.id==='return')!
  returnLayer.locked=true
  assert.equal(portRouteLayer(p,u.id,pin,'supply'),undefined)
  assert.equal(portMatch(feed,pin,28).status,'blocked')
})


test('Численная посадка не разрешает раскрой по приблизительной отметке оборудования',()=>{
  const {p,u,pipe,pin}=socket()
  pipe.label='Приблизительный торец'
  pin.evidence!.position!.grade='C'
  const b=socket()
  b.u.at[1]+=800
  b.pipe.points=b.pipe.points.map(([x,y,z])=>[x,y+800,z])
  b.pipe.label='Контрольный торец'
  p.units.push(b.u);p.pipes.push(b.pipe)
  const rows=cutRows(p)
  assert.deepEqual(rows.map(r=>[r.clear,r.cut,r.eligible]),[[1000,undefined,false],[1000,1020,true]])
  assert.equal(rows[0].status,'До обмера патрубка')
  const plan=cutStock(rows,28,4000,1,[],0,0)
  assert.deepEqual(plan.ignored.map(r=>r.id),[rows[0].id])
  assert.deepEqual(plan.bars.flatMap(b=>b.cuts),[rows[1].id])
  const csv=cutCSV(p).split('\r\n')
  assert.match(csv[1],/"1000";""/)
  assert.match(csv[2],/"1000";"1020"/)
  pin.evidence!.position!.grade='B'
  assert.equal(cutRows(p)[0].eligible,true)
  pin.evidence!.direction!.grade='D'
  assert.equal(cutRows(p)[0].eligible,false)
  pin.evidence!.direction!.grade='A'
  delete pin.evidence!.position
  assert.equal(cutRows(p)[0].eligible,false)
})


test('Замер XYZ, направления и монтажная посадка имеют независимые условия раскроя',()=>{
  const {p,u,pin}=socket()
  const checked='15.12.2026'
  const draft={...pin,evidence:{position:editablePortEvidence,projection:editablePortEvidence}}
  const xyz=confirmPortSurvey(draft,'position',checked)
  assert.ok(isInstanceSurvey(xyz.evidence?.position))
  assert.equal(xyz.evidence?.projection,draft.evidence.projection)
  assert.equal(xyz.evidence?.thread,undefined)
  assert.equal(xyz.evidence?.direction,undefined)
  u.item.ports[0]=xyz
  assert.equal(cutRows(p)[0].eligible,false)
  const measured=confirmPortSurvey(xyz,'direction',checked)
  assert.equal(measured.insertion,20)
  u.item.ports[0]=JSON.parse(JSON.stringify(measured))
  assert.equal(cutRows(p)[0].cut,1020)
  assert.equal(cutRows(p)[0].eligible,true)
  u.item.ports[0]={...measured,insertion:undefined}
  assert.equal(cutRows(p)[0].eligible,false)
  for(const data of [{status:'reserve'},{status:'unused'},{function:'service'}] as const){
    const blocked={...draft,...data}
    assert.equal(confirmPortSurvey(blocked,'position',checked),blocked)
    u.item.ports[0]={...measured,...data}
    assert.equal(cutRows(p)[0].eligible,false)
  }
  const invalid={...draft,direction:[0,0,0] as Vec}
  assert.equal(confirmPortSurvey(invalid,'direction',checked),invalid)
  u.item.ports[0]=measured
  const copy=newProject()
  insertAssembly(copy,p,[0,100,0],0)
  assert.equal(copy.units[0].item.ports[0].evidence?.position?.grade,'D')
  assert.equal(copy.units[0].item.ports[0].evidence?.direction?.grade,'D')
  assert.ok(isInstanceSurvey(u.item.ports[0].evidence?.position))
})

test('Эскиз связывает разные патрубки в масштабе без подбора резьбы и закупки',()=>{
  const p=newProject()
  const a=makeUnit('pump',[700,900,450]),b=makeUnit('pump',[2250,1170,500])
  a.item.ports=[{...a.item.ports[0],diameter:15,type:'Фланец',service:'return'}]
  b.item.ports=[{...b.item.ports[0],diameter:54,type:'Резьба внутренняя',thread:'G 1/2',service:'hot'}]
  p.units=[a,b]
  const start=anchorFor(a,0),end=anchorFor(b,0)
  assert.equal(portMatch(makeSmartPipe(),a.item.ports[0],28).status,'blocked')
  assert.equal(portMatch(makeSketchPipe(),a.item.ports[0],20).status,'direct')
  assert.equal(portMatch(makeSketchPipe(),{...b.item.ports[0],function:'service'},20).status,'blocked')
  let draft=manualRoutePoint(p,makeSketchPipe(),{at:[0,0,0],anchor:start},20)
  draft=manualRoutePoint(p,draft,{at:[1375,1105,745]},20)
  draft=manualRoutePoint(p,draft,{at:[0,0,0],anchor:end},20)
  const base=rows(p)
  p.pipes=[draft]
  const network=planNetwork(p),plan=network.routes.get(draft.id)!
  assert.deepEqual(network.issues,[])
  assert.deepEqual(network.fittings,[])
  assert.deepEqual(plan.points,draft.points)
  assert.equal(plan.stockLength,0)
  assert.ok(plan.geometricLength>1500)
  assert.ok(plan.spans.every(s=>s.cutLength===undefined))
  assert.deepEqual(rows(p),base)
  assert.deepEqual(cutRows(p),[])
  assert.equal(isPortTaken(p,start),false)
  const graph=buildTopology(p)
  assert.equal(graph.ports.get(unitPortId(a.id,a.item.ports[0].id!))?.status,'free')
  assert.equal(graph.edges.filter(e=>e.route===draft.id&&e.kind==='contact').length,2)
  assert.match(schemeSvg(p).markup,/stroke-dasharray="2 .85"/)
  assert.match(svg(p,sheets(p)[0],20,'A3'),/Эскизные линии · не для монтажа/)
  assert.match(svg(p,sheets(p)[0],20,'A3'),/stroke="#8651bc"[^>]+stroke-dasharray="2 .85"/)
  // Port anchors stay tied to equipment movement, including after JSON round trip.
  const restored=JSON.parse(JSON.stringify(p)) as typeof p
  restored.units[0].at[0]+=100
  assert.equal(planNetwork(restored).routes.get(draft.id)!.points[0][0],plan.points[0][0]+100)
})

test('Эскизное ответвление не режет монтажную трубу и не влияет на её раскрой',()=>{
  const p=newProject(),main=line([[400,850,900],[2600,850,900]],28)
  p.pipes=[main]
  const before=planNetwork(p),takeoff=cutRows(p)
  let sketch=manualRoutePoint(p,makeSketchPipe('cold'),{at:[0,0,0],branch:{pipe:main.id,segment:0,fraction:.4}},20)
  sketch=manualRoutePoint(p,sketch,{at:[1780,1200,900]},20)
  p.pipes.push(sketch)
  const after=planNetwork(p)
  assert.deepEqual(after.fittings,before.fittings)
  assert.deepEqual(after.routes.get(main.id),before.routes.get(main.id))
  assert.deepEqual(cutRows(p),takeoff)
  assert.equal(check(p,after,false).some(w=>w.id===sketch.id),false)
  const scheme=schemeSvg(p).markup
  assert.match(scheme,/data-sketch-dock="true"/)
  assert.equal((scheme.match(/>Свободный конец<\/text>/g)??[]).length,3)
  assert.equal((scheme.match(/data-route=/g)??[]).length,3)
  assert.doesNotMatch(schemeSvg(p,'cold').markup,/data-sketch-dock/)
  assert.deepEqual(planNetwork(p).fittings,before.fittings)
})
