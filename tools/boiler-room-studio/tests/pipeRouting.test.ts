import { pipeInsertionChoices, projectedPipeLink } from "../src/pipePick"
import { applyConstraints, axisLockConflict } from "../src/cadConstraints"
import { insertTee } from "../src/teePlacement"
import assert from 'node:assert/strict'
import {test} from 'node:test'
import { type Pipe, type Project, type Vec, anchorFor, anchored, catalog, distance, linkedPoint, makeSmartPipe, makeUnit, newProject, pipePoints, portAt, resolveDimensionPoint, uid } from '../src/model'
import { defaultPlane, dot, intersectWorkplane, norm, offsetPath, projectToWorkplane, routeTo, sub, workplane, workplaneAtRouteStart } from '../src/routing'
import { buildTopology } from '../src/topology'
import { check } from '../src/validation'
import { adjustSlope, bypassRun, deleteRun, inlineFromItem, moveEquipment, reroute, shiftRun, splitRouteAt } from '../src/routeEdits'
import { inoxSystem, inoxTees } from '../src/valtecInox'
import { planNetwork } from '../src/engineering'
import { draftParallels, outOfSync, syncParallelRoutes } from '../src/parallelLinks'
import { proposeRoute, routeChoices } from '../src/routeOptions'

function line(points:Vec[]):Pipe {
  return {...makeSmartPipe(),points,nodeIds:points.map(()=>uid()),diameters:points.slice(1).map(()=>28)}
}
function run(p:Project,through?:Vec,pins=[0,1,1,0],layer='supply',system?:string){
  const a=anchorFor(p.units[pins[0]],pins[1]),b=anchorFor(p.units[pins[2]],pins[3])
  const source=anchored(p,a)!,target=anchored(p,b)!
  const options={...defaultPlane,mode:through?'via' as const:'auto' as const}
  const wp=workplane(p,options)
  let draft=routeTo(p,makeSmartPipe(layer,28,system),{at:source.at,anchor:a},wp,'ortho',28)
  if(through){
    const waypoint=proposeRoute(p,draft,routeTo(p,draft,{at:through},wp,'ortho',28),options,28)
    assert.ok(waypoint.pipe,waypoint.reason)
    draft=waypoint.pipe
  }
  const last=routeTo(p,draft,{at:target.at,anchor:b},wp,'ortho',28)
  return proposeRoute(p,draft,last,options,28)
}
function pair(){
  const p=newProject()
  p.units.push(makeUnit('pump',[400,900,700]),makeUnit('pump',[3600,900,700]))
  return p
}
test('Автопрокладка выбирает прямую между соосными патрубками и показывает альтернативы',()=>{
  const p=pair()
  const {pipe,reason}=run(p)
  assert.ok(pipe,reason)
  assert.equal(pipe.points.length,2)
  const choices=routeChoices(pipe)!
  assert.ok(choices.length>1)
  for(const option of choices){
    const candidate={...p,pipes:[option.pipe]}
    assert.equal(buildTopology(candidate).edges.filter(e=>e.kind==='contact').length,2)
    assert.equal(check(candidate,undefined,false).filter(w=>w.kind==='collision').length,0)
    const pts=pipePoints(candidate,option.pipe)
    assert.ok(Math.abs(pts.slice(1).reduce((n,v,i)=>n+distance(v,pts[i]),0)-option.length)<.001)
  }
  assert.equal(p.pipes.length,0)
})
test('Препятствие на прямой заставляет автообход сменить плоскость',()=>{
  const p=pair()
  p.units.push(makeUnit('buffer',[2000,0,700]))
  const {pipe,reason}=run(p)
  assert.ok(pipe,reason)
  assert.ok(pipe.points.length>2)
  assert.ok(!check({...p,pipes:[pipe]},undefined,false).some(w=>w.kind==='collision'))
})
test('Полуавтоматическая прокладка сохраняет заданную фиксированную точку',()=>{
  const p=pair(),through:Vec=[1350,995,700]
  const result=run(p,through)
  assert.ok(result.pipe,result.reason)
  for(const c of routeChoices(result.pipe)!)assert.deepEqual(c.pipe.points[1],through)
})
test('При перемещении подключённого насоса перестраивается двухточечная трасса',()=>{
  const p=pair(), {pipe,reason}=run(p)
  assert.ok(pipe,reason)
  p.pipes.push(pipe)
  const u=p.units[1]
  const moved=moveEquipment(p,[u.id],{id:u.id,at:[3600,1100,700],angle:0},false)
  assert.ok(moved.pipes[0].points.length>2)
  assert.equal(planNetwork(moved).issues.length,0)
  assert.equal(buildTopology(moved).edges.filter(e=>e.kind==='contact').length,2)
  assert.equal(p.pipes[0].points.length,2)
})
test('Смещение через пространственные повороты сохраняет расстояние по нормали к каждому участку',()=>{
  const points:Vec[]=[[300,900,450],[1200,900,450],[1200,1400,450],[1200,1400,1600],[1500,1400,1900]]
  const shifted=offsetPath(points,[0,0,1],90)
  assert.equal(shifted.length,points.length)
  for(let i=1;i<points.length;i++){
    const axis=norm(sub(points[i],points[i-1])),v=sub(shifted[i],points[i])
    assert.ok(dot(axis,norm(sub(shifted[i],shifted[i-1])))>.999999)
    assert.ok(Math.abs(Math.sqrt(dot(v,v)-dot(axis,v)**2)-90)<.01)
  }
  assert.deepEqual(offsetPath(points,[1,0,0],90),[])
})
test('Привязанная группа перестраивается после смещения, разрезания и переноса через JSON',()=>{
  const p=newProject(),pipe=line([[500,1100,500],[2000,1100,500],[2000,1800,500]])
  const copies=draftParallels(p,pipe,{...defaultPlane,mode:'parallel',count:3,gap:115})
  assert.equal(copies.length,2)
  assert.equal(copies[0].layer,'return')
  p.pipes.push(pipe,...copies)
  const q=JSON.parse(JSON.stringify(p)) as Project
  q.pipes[0]=shiftRun(q,q.pipes[0],0,[0,-200,0])!
  splitRouteAt(q,q.pipes[0],0,.5)
  syncParallelRoutes(q)
  assert.equal(q.pipes[1].points.length,4)
  for(const [i,copy] of q.pipes.slice(1).entries()){
    assert.equal(outOfSync(q,copy),false)
    assert.equal(copy.points[0][1],900)
    assert.equal(copy.points[0][2],500+115*(i+1))
  }
})
test('Врезка из каталога разрезает трубу и отклоняет наложение арматуры',()=>{
  const p=newProject(),pipe=line([[500,1100,500],[2000,1100,500]])
  p.pipes.push(pipe)
  const link={pipe:pipe.id,segment:0,fraction:.4}
  const valve=catalog.find(v=>v.id==='ball')!
  const result=inlineFromItem(p,link,valve)
  assert.ok(result.part,result.reason)
  pipe.inline=[result.part]
  assert.equal(planNetwork(p).routes.get(pipe.id)!.spans.length,2)
  assert.ok(!inlineFromItem(p,link,valve).part)
  assert.ok(!inlineFromItem(p,{...link,fraction:.001},valve).part)
})
test('Уклон задаётся относительно горизонтального пробега, без перемещения начальной точки',()=>{
  const p=newProject(),pipe=line([[500,1100,500],[2000,1100,500]])
  const changed=adjustSlope(p,pipe,0,-10)!
  assert.equal(changed.points[1][1],1085)
  assert.deepEqual(changed.points[0],pipe.points[0])
})

test('Котёл, гидрострелка, коллектор. После смещения котла на 200 мм остаются шесть контактов без новых отводов',()=>{
  const p=newProject()
  p.units.push(makeUnit('boiler',[900,1550,250]),makeUnit('separator',[2200,725,240]),makeUnit('manifold',[3300,900,240]))
  for(const [index,pins] of [[0,0,1,0],[0,4,1,1],[1,2,2,0]].entries()){
    const result=run(p,undefined,pins,index===1?'return':'supply')
    assert.ok(result.pipe,result.reason)
    p.pipes.push(result.pipe)
  }
  const before=structuredClone(p)
  const id=p.units[0].id
  const next=moveEquipment(p,[id],{id,at:[1100,1550,250],angle:0},false)
  assert.deepEqual(p,before)
  assert.deepEqual(check(next,undefined,false),[])
  assert.equal(buildTopology(next).edges.filter(e=>e.kind==='contact').length,6)
  assert.deepEqual(next.pipes.map(l=>l.nodeIds),p.pipes.map(l=>l.nodeIds))
  assert.deepEqual(next.pipes[2],p.pipes[2])
  for(const i of [0,1]){
    const old=pipePoints(p,p.pipes[i]),moved=pipePoints(next,next.pipes[i])
    assert.equal(moved[0][0]-old[0][0],200)
    assert.deepEqual(moved.at(-1),old.at(-1))
    assert.equal(planNetwork(next).routes.get(next.pipes[i].id)!.fittings.length,planNetwork(p).routes.get(p.pipes[i].id)!.fittings.length)
  }
})

test('Обвод сохраняет тройник, арматуру и диаметр на следующем участке. Занятый участок защищён',()=>{
  const p=newProject(),pipe=line([[450,850,450],[1950,850,450],[1950,850,2450]])
  const branch=line([[1950,850,950],[2590,850,950]])
  branch.branchStart={pipe:pipe.id,segment:1,fraction:.25}
  p.pipes.push(pipe,branch)
  const result=inlineFromItem(p,{pipe:pipe.id,segment:1,fraction:.75},catalog.find(i=>i.id==='ball')!)
  assert.ok(result.part,result.reason)
  pipe.inline=[result.part]
  const before=linkedPoint(p,branch.branchStart)!.at
  const ids=pipe.nodeIds!
  assert.equal(bypassRun(p,pipe,1,[0,1,0],200,250),undefined)
  const next=bypassRun(p,pipe,0,[0,1,0],200,250)!
  assert.deepEqual(linkedPoint(p,branch.branchStart)!.at,before)
  assert.equal(next.points.length,7)
  assert.equal(next.inline![0].segment,5)
  assert.equal(next.diameters!.length,6)
  assert.deepEqual(next.nodeIds.slice(-2),ids.slice(-2))
  assert.deepEqual(check(p,undefined,false),[])
  assert.equal(reroute(p,next).pipe,undefined)
})

test('Поворот в обход колонны с паспортными раструбами VALTEC сохраняет посадки и минимальные зазоры',()=>{
  const p=pair()
  for(const u of p.units)for(const pin of u.item.ports){
    pin.type='Пресс'
    pin.connectionSystem=inoxSystem
    pin.diameter=28
    pin.insertion=25
  }
  p.room.partitions.push({id:'c',kind:'column',from:[1800,700],to:[2200,700],thickness:450})
  const {pipe,reason}=run(p,undefined,undefined,undefined,inoxSystem)
  assert.ok(pipe,reason)
  p.pipes.push(pipe)
  const route=planNetwork(p).routes.get(pipe.id)!
  assert.ok(route.fittings.length>=4)
  assert.ok(route.fittings.every(f=>f.spec?.sku==='VTi.951.I.002828'&&!f.provisional))
  assert.ok(route.spans.every(span=>span.cutLength!==undefined&&span.cutLength>=80))
  assert.deepEqual(check(p,undefined,false),[])
})

test('Занятый выход, фланец без совместимого переходника и зарезервированный патрубок не подключаются повторно',()=>{
  const p=pair()
  const {pipe,reason}=run(p)
  assert.ok(pipe,reason)
  p.pipes.push(pipe)
  assert.equal(run(p).pipe,undefined)
  p.units[1].item.ports[0].type='Фланец'
  assert.equal(buildTopology(p).edges.filter(e=>e.kind==='contact').length,1)
  p.units[0].item.ports[1].status='reserve'
  assert.equal(buildTopology(p).edges.filter(e=>e.kind==='contact').length,0)
})

test('Плотная стена и непроходимый коридор. Невозможная прокладка не меняет проект',()=>{
  const p=pair()
  p.room.partitions.push({id:'wall',from:[2050,0],to:[2050,p.room.depth],thickness:200})
  const before=structuredClone(p)
  const result=run(p)
  assert.ok(!result.pipe&&result.reason)
  assert.deepEqual(p,before)
})

test('Перемещение магистрали не тянет за собой заблокированную обратку',()=>{
  const p=newProject(),main=line([[600,800,550],[2700,800,550]])
  const copies=draftParallels(p,main,{...defaultPlane,mode:'parallel',gap:110,count:2})
  assert.equal(copies.length,1)
  p.pipes.push(main,copies[0])
  const before=structuredClone(copies[0])
  const layer=p.layers.find(l=>l.id===copies[0].layer)!
  layer.locked=true
  p.pipes[0]=shiftRun(p,main,0,[0,200,0])!
  syncParallelRoutes(p)
  assert.deepEqual(copies[0],before)
  assert.ok(outOfSync(p,copies[0]))
  layer.locked=false
  syncParallelRoutes(p)
  assert.equal(outOfSync(p,copies[0]),false)
  assert.equal(copies[0].dn,0)
})

test('Геометрическая подсказка не вытягивает трубу из выбранной плоскости',()=>{
  const p=newProject()
  const xy=workplane(p,{...defaultPlane,kind:'xy',depth:140})
  assert.deepEqual(projectToWorkplane([620,410,0],xy),[620,410,140])
  assert.deepEqual(intersectWorkplane([620,410,-200],[0,0,1],xy),[620,410,140])
  assert.deepEqual(intersectWorkplane([500,220,-100],[.5,19/24,1],xy),[620,410,140])
  assert.equal(intersectWorkplane([620,410,0],[1,0,0],xy),undefined)
})

test('Точная врезка образует два проходных подключения и свободное ответвление',()=>{
  const p=newProject()
  const main={...line([[600,850,1300],[3200,850,1300]]),system:inoxSystem}
  p.pipes=[main]
  const spec=inoxTees(28).find(s=>s.diameters.every(n=>n===28))!
  const link={pipe:main.id,segment:0,fraction:925/2600}
  const result=insertTee(p,link,spec,90)
  assert.ok(result.project&&result.unit,result.reason)
  const [left,right]=result.project.pipes
  const [a,b,c]=result.unit.item.ports
  assert.deepEqual(left.end,anchorFor(result.unit,0))
  assert.deepEqual(right.start,anchorFor(result.unit,1))
  assert.ok(distance(pipePoints(result.project,left).at(-1)!,portAt(result.unit,a))<.001)
  assert.ok(distance(pipePoints(result.project,right)[0],portAt(result.unit,b))<.001)
  assert.ok(distance(portAt(result.unit,c),[1525,850,1300+spec.faces[2]])<.001)
  assert.equal(p.pipes.length,1)
  assert.match(insertTee(p,{...link,fraction:.001},spec,0).reason??'',/недостаточно места/)
})

test('Блокировка оси неведущего объекта запрещает групповое смещение и сохраняет движение по свободной оси',()=>{
  const p=newProject()
  const a={...makeUnit('pump',[1200,900,1300]),groupId:'locks'}
  const b={...makeUnit('pump',[2400,900,1300]),groupId:'locks',axisLocks:[true,false,false] as [boolean,boolean,boolean]}
  p.units=[a,b]
  const ids=[a.id,b.id]
  const bad=moveEquipment(p,ids,{id:a.id,at:[1400,900,1300],angle:a.angle},false)
  assert.equal(bad.units[1].at[0],2600)
  assert.match(axisLockConflict(bad,p)??'',/заблокирована координата X/)
  assert.equal(applyConstraints(bad,p),axisLockConflict(bad,p))
  const good=moveEquipment(p,ids,{id:a.id,at:[1200,970,1300],angle:a.angle},false)
  assert.equal(applyConstraints(good,p),undefined)
  assert.deepEqual(good.units.map(u=>u.at),[[1200,970,1300],[2400,970,1300]])
  assert.deepEqual(p.units.map(u=>u.at),[[1200,900,1300],[2400,900,1300]])
})

test('Деление трубы сохраняет закреплённые осевые и радиальные размеры, включая обратную пару узлов',()=>{
  const p=newProject()
  const pipe=line([[600,850,1300],[3200,850,1300],[3200,850,2350]])
  const [a,b,c]=pipe.nodeIds!
  p.pipes.push(pipe)
  p.dimensions=[
    {id:'center',label:'До оси',a:{point:[0,0,0]},b:{point:[0,0,0],pipe:{pipe:pipe.id,segment:0,fraction:.25,nodes:[a,b]}}},
    {id:'radial',label:'До наружной поверхности',a:{point:[0,0,0]},b:{point:[0,0,0],pipe:{pipe:pipe.id,segment:0,fraction:.25,nodes:[b,a],radial:[0,1,0]}}},
    {id:'next',label:'Дальше по трассе',a:{point:[0,0,0]},b:{point:[0,0,0],pipe:{pipe:pipe.id,segment:1,fraction:.4,nodes:[b,c]}}},
  ]
  const original=p.dimensions.map(d=>resolveDimensionPoint(p,d.b))
  const candidate=structuredClone(p)
  assert.ok(splitRouteAt(candidate,candidate.pipes[0],0,.5))
  assert.deepEqual(candidate.dimensions!.map(d=>resolveDimensionPoint(candidate,d.b)),original)
  assert.deepEqual(candidate.dimensions!.map(d=>d.b.pipe?.segment),[0,1,2])
  assert.equal(p.dimensions[0].b.pipe?.fraction,.25)
})

test('Обвод сохраняет привязку размера к оси в том же продольном сечении',()=>{
  const p=newProject()
  const pipe=line([[600,850,1300],[3200,850,1300]])
  const nodes=pipe.nodeIds! as [string,string]
  p.pipes.push(pipe)
  p.dimensions=[{id:'center',label:'До оси',a:{point:[0,0,0]},b:{point:[1900,850,1300],pipe:{pipe:pipe.id,segment:0,fraction:.5,nodes}}}]
  const next=structuredClone(p)
  assert.ok(bypassRun(next,next.pipes[0],0,[0,1,0],300,350))
  assert.equal(next.dimensions![0].b.pipe?.segment,2)
  assert.deepEqual(resolveDimensionPoint(next,next.dimensions![0].b),[1900,1150,1300])
  assert.deepEqual(resolveDimensionPoint(p,p.dimensions[0].b),[1900,850,1300])
})


test('Удаление участка сохраняет последнюю точку потерянного размера и привязку на оставшейся трассе',()=>{
  const p=newProject()
  const pipe=line([[600,850,1300],[1200,850,1300],[2200,850,1300],[3200,850,1300]])
  const [a,b,c,d]=pipe.nodeIds!
  p.pipes=[pipe]
  p.dimensions=[
    {id:'lost',label:'Удалённая ось',a:{point:[0,850,1300]},b:{point:[200,850,1300],pipe:{pipe:pipe.id,segment:0,fraction:.25,nodes:[c,b]}}},
    {id:'kept',label:'Оставшаяся поверхность',a:{point:[0,850,1300]},b:{point:[300,850,1300],pipe:{pipe:pipe.id,segment:0,fraction:.25,nodes:[d,c],radial:[0,1,0]}}},
    {id:'first',label:'Первая ось',a:{point:[0,850,1300]},b:{point:[400,850,1300],pipe:{pipe:pipe.id,segment:0,fraction:.5,nodes:[a,b]}}},
  ]
  const [lost,kept,first]=p.dimensions
  assert.deepEqual(resolveDimensionPoint(p,lost.b),[1950,850,1300])
  assert.deepEqual(resolveDimensionPoint(p,kept.b),[2950,864,1300])
  assert.equal(deleteRun(p,pipe,1),undefined)
  assert.equal(p.pipes.length,2)
  assert.equal(resolveDimensionPoint(p,lost.b),undefined)
  assert.deepEqual(lost.b.point,[1950,850,1300])
  assert.ok(lost.b.pipe)
  assert.equal(kept.b.pipe?.pipe,p.pipes[1].id)
  assert.deepEqual(resolveDimensionPoint(p,kept.b),[2950,864,1300])
  assert.deepEqual(resolveDimensionPoint(p,first.b),[900,850,1300])
})

test('Врезка тройника читает обратный порядок узлов размера и сохраняет его физическую точку',()=>{
  const p=newProject()
  const pipe={...line([[600,850,1300],[3200,850,1300]]),system:inoxSystem}
  const [a,b]=pipe.nodeIds!
  p.pipes=[pipe]
  p.dimensions=[
    {id:'before',label:'До тройника',a:{point:[0,850,1300]},b:{point:[0,850,1300],pipe:{pipe:pipe.id,segment:0,fraction:.8,nodes:[b,a]}}},
    {id:'after',label:'После тройника',a:{point:[0,850,1300]},b:{point:[0,850,1300],pipe:{pipe:pipe.id,segment:0,fraction:.25,nodes:[b,a]}}},
  ]
  const spec=inoxTees(28).find(s=>s.diameters.every(n=>n===28))!
  const result=insertTee(p,{pipe:pipe.id,segment:0,fraction:925/2600},spec,90)
  assert.ok(result.project,result.reason)
  for(const [i,dim] of result.project.dimensions!.entries()){
    assert.equal(dim.b.pipe?.pipe,result.project.pipes[i].id)
    assert.ok(distance(resolveDimensionPoint(result.project,dim.b)!,resolveDimensionPoint(p,p.dimensions[i].b)!)<1e-6)
  }
})

test('Выбор места врезки не зависит от порядка трасс, скрытые и заблокированные слои исключены',()=>{
  const p=newProject()
  const front={...makeSmartPipe('supply'),id:'front',points:[[600,850,1300],[3200,850,1300]] as Vec[]}
  const rear={...makeSmartPipe('return'),id:'rear',points:[[600,850,1000],[3200,850,1000]] as Vec[]}
  const picks=[{pipe:'front',segment:0,fraction:.5},{pipe:'rear',segment:0,fraction:.5},{pipe:'rear',segment:0,fraction:.7}]
  p.pipes=[front,rear]
  const choices=pipeInsertionChoices(p,picks)
  assert.deepEqual(choices.map(row=>row.at[2]).sort(),[1000,1300])
  p.pipes.reverse()
  assert.deepEqual(pipeInsertionChoices(p,picks).map(row=>row.link),choices.map(row=>row.link))
  const supply=p.layers.find(l=>l.id==='supply')!
  supply.locked=true
  assert.deepEqual(pipeInsertionChoices(p,picks).map(row=>row.link.pipe),['rear'])
  supply.locked=false;supply.visible=false
  assert.deepEqual(pipeInsertionChoices(p,picks).map(row=>row.link.pipe),['rear'])
})
test('Проекция врезки учитывает отступы от торцов и перспективную глубину',()=>{
  const link={pipe:'p',segment:0,fraction:.2}
  const iso=projectedPipeLink([50,6],{xy:[0,0]},{xy:[100,0]},link,.8,8)
  const perspective=projectedPipeLink([50,6],{xy:[0,0],weight:1},{xy:[100,0],weight:3},link,.8,8)
  assert.equal(iso?.fraction,.5)
  assert.ok(Math.abs(perspective!.fraction-.35)<1e-9)
  assert.equal(projectedPipeLink([50,9],{xy:[0,0]},{xy:[100,0]},link,.8,8),undefined)
  assert.equal(projectedPipeLink([0,0],{xy:[0,0]},{xy:[0,0]},link,.8,8),undefined)
})

test('Стартовая плоскость проходит через торец, не меняет направление и не трогает настройки свободной трубы',()=>{
  const p=newProject()
  const start:Vec=[1525,850,1000],base={...defaultPlane}
  const cases:[typeof base,Vec,Vec,number][]=[
    [base,[0,1,0],[0,0,1],1000],
    [{...base,kind:'xy'},[1,0,0],[0,0,1],1000],
    [{...base,kind:'yz'},[0,1,0],[1,0,0],1525],
    [{...base,kind:'xz'},[1,0,0],[0,1,0],850],
    [{...base,kind:'floor'},[0,0,1],[0,1,0],850],
    [{...base,kind:'wall',wall:2},[0,1,0],[0,0,1],p.room.depth-1000],
  ]
  for(const [prev,direction,view,n] of cases){
    const local=workplaneAtRouteStart(p,prev,start,direction,view),frame=workplane(p,local)
    assert.ok(distance(projectToWorkplane(start,frame),start)<1e-6)
    assert.ok(Math.abs(dot(direction,frame.n))<1e-6)
    assert.equal(local.kind==='xz'?local.height:local.depth,n)
  }
  assert.deepEqual(base,defaultPlane)
})
test('Если плоскость не содержит направление, подбирается видимая; ось в глубину остаётся доступна численно',()=>{
  const p=newProject(),start:Vec=[633,941,1170]
  for(const [axis,view] of [[[1,1,1],[0,0,1]],[[0,0,1],[0,0,1]],[[0,1,0],[1,0,0]]] as [Vec,Vec][]){
    const local=workplaneAtRouteStart(p,defaultPlane,start,axis,view),frame=workplane(p,local)
    assert.ok(distance(projectToWorkplane(start,frame),start)<1e-6)
    assert.ok(Math.abs(dot(axis,frame.n))<1e-6)
    const inView=intersectWorkplane([start[0]+400*view[0],start[1]+400*view[1],start[2]+400*view[2]],view.map(n=>-n) as Vec,frame)
    if(axis[2]===1&&axis[0]===0&&axis[1]===0)assert.equal(inView,undefined)
    else assert.ok(inView)
  }
})
