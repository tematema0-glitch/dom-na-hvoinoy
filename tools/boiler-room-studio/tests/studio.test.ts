import assert from 'node:assert/strict'
import { test } from 'node:test'
import 'fake-indexeddb/auto'
import { type FittingSpec, type Pipe, type Project, type Vec, anchorFor, anchored, catalog, demo, distance, makeSmartPipe, makeUnit, migrateProject, newProject, portAt, uid, universalPress } from '../src/model'
import { planNetwork } from '../src/engineering'
import { backupArchive, useStore } from '../src/storage'
import { approach, defaultPlane, parallelRoute, routeTo, workplane } from '../src/routing'
import { buildTopology, detachPipeEnd, unitPortId } from '../src/topology'
import { commitConfig, defaultConfig, previewReplacement, setEquipment } from '../src/equipment'
import { check } from '../src/validation'
import { cutCSV, cutRows, rows } from '../src/takeoff'
import { captureAssembly, insertAssembly } from '../src/assemblies'
import { professionalDemo } from '../src/demo2'
import { csv, sheetSize, sheets, svg } from '../src/documents'
import { schemeSvg } from '../src/schematic'
import { newInline } from '../src/pipeTools'
import { moveEquipment, splitRouteAt } from '../src/routeEdits'
import { defaultOptions, renderPipe } from '../src/geometry'
import './orientation.test'
import './floor33.test'
import './floorSpool.test'
import './pipeRouting.test'
import './roomShape.test'
import './productCatalog.test'
import './engineering.test'
import './documents.test'
import './dimensions.test'
import './verifiedEquipment.test'
import './collectorReference.test'
import './syncProtocol.test'

function poly(points:Vec[],d=28):Pipe{
  const pipe=makeSmartPipe('supply',d)
  return {...pipe,points,diameters:points.slice(1).map(()=>d),nodeIds:points.map(()=>uid())}
}
test('Мышиный расчёт трассы: Ø28 → Ø22, повороты, два резьбовых подключения',()=>{
  const p=newProject(),a=makeUnit('boiler',[900,1730,308]),b=makeUnit('group',[2585,600,330])
  p.units=[a,b]
  const begin=anchorFor(a,0),end=anchorFor(b,2),start=anchored(p,begin)!,finish=anchored(p,end)!
  let line=makeSmartPipe(),plane=workplane(p,{...defaultPlane,depth:330})
  line=routeTo(p,line,{at:start.at,anchor:begin},plane,'ortho',28)
  for(const [at,d] of [[[745,1490,330],28],[[1400,1490,330],28],[[1700,1490,330],22],[[1700,1240,330],22]] as [Vec,number][]){
    line=routeTo(p,line,{at},plane,'ortho',d)
  }
  line=routeTo(p,line,{at:finish.at,anchor:end},plane,'ortho',22)
  p.pipes=[line]
  const g=planNetwork(p),fits=g.routes.get(line.id)!.fittings
  assert.equal(fits.filter(f=>f.kind==='thread').length,2)
  assert.equal(fits.filter(f=>f.kind==='reducer').length,1)
  assert.ok(fits.filter(f=>f.kind==='elbow90').length>=3)
  assert.deepEqual(g.issues,[])
  assert.equal(buildTopology(p,g).ports.get(unitPortId(a.id,a.item.ports[0].id!))?.status,'connected')
  assert.ok(cutRows(p).some(q=>q.cut===undefined));assert.ok(rows(p).some(r=>r.name.includes('Ø22')))
  const altered=structuredClone(p)
  altered.units[0].at[1]+=70
  assert.equal(planNetwork(altered).routes.get(line.id)!.points[0][1],start.at[1]+70)
})
test('Прикосновение с мелким дрожанием не добавляет изгибов по прямой',()=>{
  const p=newProject(),plane=workplane(p,defaultPlane)
  const line=poly([[600,900,320]])
  const samples:Vec[]=[[710,903,320],[760,897,320],[825,905,320],[890,902,320]]
  const result=approach(p,line,samples,{at:[980,900,320]},plane,'ortho',28)
  assert.deepEqual(result.points,[[600,900,320],[980,900,320]])
})
test('Тройник Ø28/28/15 реально разделяет магистраль и удаляется целиком',()=>{
  const p=newProject(),a=poly([[400,1200,340],[2500,1200,340]])
  const b=poly([[1450,1200,340],[1450,1600,340]],15)
  b.branchStart={pipe:a.id,segment:0,fraction:.5};p.pipes=[a,b]
  const g=planNetwork(p),part=g.fittings.find(f=>f.kind==='tee')!
  assert.ok(part&&part.name.includes('Редукционный'))
  const primary=g.routes.get(a.id)!
  assert.equal(primary.spans.length,2)
  assert.ok(primary.spans[0].b[0]<1450&&primary.spans[1].a[0]>1450)
  assert.equal(buildTopology(p,g).nodes.get(part.id)?.ports.length,3)
  assert.ok(!check(p,g,false).some(w=>w.kind==='collision'))
  p.pipes=[a]
  assert.equal(planNetwork(p).routes.get(a.id)!.spans.length,1)
  assert.ok(!rows(p).some(r=>r.name.includes('тройник')))
})
test('Простое пересечение не соединяет трубы; несовместимая серия не вставляет фитинг',()=>{
  const p=newProject(),a=poly([[400,1200,500],[2500,1200,500]]),b=poly([[1450,800,500],[1450,1600,500]],15)
  p.pipes=[a,b]
  assert.equal(planNetwork(p).fittings.length,0)
  assert.ok(check(p,undefined,false).some(w=>w.kind==='collision'))
  b.points[0]=[1450,1200,500];b.branchStart={pipe:a.id,segment:0,fraction:.5};b.system='Другая серия'
  assert.ok(planNetwork(p).issues.some(w=>w.kind==='compatibility'))
  assert.equal(planNetwork(p).fittings.length,0)
})
test('Встроенный кран вычитает монтажную длину, перемещается и попадает в спецификацию один раз',()=>{
  const p=newProject(),a=poly([[400,1200,400],[2400,1200,400]])
  p.pipes=[a]
  const part=newInline(p,{pipe:a.id,segment:0,fraction:.4},'ball')!
  a.inline=[part]
  const before=planNetwork(p).routes.get(a.id)!
  assert.equal(before.spans.length,2);assert.equal(Math.round(before.stockLength),2000-part.length)
  assert.equal(rows(p).find(r=>r.name==='Шаровой кран')?.qty,1)
  const old=before.spans[0].length
  part.fraction=.6
  const after=planNetwork(p).routes.get(a.id)!
  assert.equal(after.spans[0].length-old,400)
  assert.equal(after.stockLength,before.stockLength)
  a.inline=[]
  assert.ok(!rows(p).some(r=>r.name==='Шаровой кран'))
})
test('Редукция в существующей прямой сохраняет врезку и оставляет видимые зазоры под фитинги',()=>{
  const p=newProject(),line=poly([[400,1200,340],[2500,1200,340]])
  const b=poly([[1030,1200,340],[1030,1600,340]],15)
  b.branchStart={pipe:line.id,segment:0,fraction:.3};p.pipes=[line,b]
  const edited=splitRouteAt(p,line,0,.65,22)!
  assert.deepEqual(edited.diameters,[28,22])
  assert.ok(Math.abs(b.branchStart.fraction-.3/.65)<1e-9)
  const network=planNetwork(p)
  assert.ok(network.fittings.some(f=>f.kind==='tee')&&network.fittings.some(f=>f.kind==='reducer'))
  const mesh=renderPipe(p,edited,defaultOptions,network)
  assert.equal(mesh.children.filter(o=>o.userData.segment!==undefined).length,3)
  for(const span of network.routes.get(edited.id)!.spans){
    const object=mesh.children.find(o=>o.userData.segment===span.segment&&Math.abs(o.scale.y-span.length/1000)<.00001)
    assert.ok(object)
  }
})
test('Перемещение связанного патрубка перестраивает край трассы и оставляет тройник на исходном участке',()=>{
  const p=professionalDemo(),boiler=p.units.find(u=>u.item.id==='boiler')!
  const branch=p.pipes.find(l=>l.branchStart)!
  const before=planNetwork(p).fittings.find(f=>f.route===branch.id&&f.kind==='tee')!
  const move=moveEquipment(p,[boiler.id],{id:boiler.id,at:[boiler.at[0]+80,boiler.at[1]+180,boiler.at[2]],angle:0},false)
  const pipe=move.pipes.find(l=>l.start?.unit===boiler.id&&l.layer==='supply')!
  const connected=anchored(move,pipe.start)!
  const after=planNetwork(move)
  assert.equal(after.routes.get(pipe.id)!.points[0][1],connected.at[1])
  assert.equal(after.fittings.find(f=>f.route===branch.id&&f.kind==='tee')?.at[0],before.at[0])
  assert.ok(!after.issues.some(w=>w.id===pipe.id&&w.text.includes('ось трубы')))
  const moved=moveEquipment(p,[boiler.id],{id:boiler.id,at:[1350,820,245],angle:0},true)
  assert.ok(check(moved,undefined,false).some(w=>w.kind==='collision'&&(w.id===boiler.id||w.other===boiler.id)))
})
test('Митровый параллельный перенос сохраняет заданное межосевое расстояние',()=>{
  const p=newProject(),a=poly([[500,700,500],[1300,700,500],[1300,700,1300]])
  const q=parallelRoute(p,a,{start:0,end:1,distance:100,direction:[-1,0,1],diameter:22,layer:'return'},uid())
  assert.equal(q.points[0][2]-a.points[0][2],100)
  assert.equal(a.points[2][0]-q.points[2][0],100)
  assert.equal(q.start,undefined);assert.equal(q.end,undefined)
  p.pipes=[a,q];assert.ok(check(p,undefined,false).every(w=>w.kind!=='collision'))
  assert.ok(rows(p).some(r=>r.name.includes('Ø22')))
})
test('Подтверждённые размеры раскрывают монтажную длину с двумя посадками',()=>{
  const p=newProject(),l=poly([[500,800,400],[950,800,400],[950,1200,400],[1500,1200,400]])
  p.pipes=[l]
  const part:FittingSpec={id:uid(),kind:'elbow90',system:universalPress,diameters:[28,28],faces:[52,52],insertions:[18,18],sku:'TEST',source:'Тестовая карточка'}
  p.press={diameters:[28],parts:[part]}
  const mid=planNetwork(p).routes.get(l.id)!.spans.find(s=>s.segment===1)!
  assert.equal(mid.length,296);assert.equal(mid.cutLength,332)
  assert.match(cutCSV(p),/"332"/)
  delete part.source
  assert.equal(planNetwork(p).routes.get(l.id)!.spans.find(s=>s.segment===1)?.cutLength,undefined)
})
test('Параметрические конфигурации меняют патрубки и сохраняют независимые каналы теплообменника',()=>{
  const p=newProject(),u=makeUnit('group',[2000,1000,300])
  const config=defaultConfig(u.item),left=commitConfig(u.item,config,u.item.size)
  u.item=left;p.units=[u]
  const a=poly([portAt(u,left.ports[0]),[1949,640,300]],28);a.start=anchorFor(u,0);p.pipes=[a]
  const right=commitConfig(left,{...config,hand:'right',variant:'3way',servo:true},left.size)
  assert.equal(right.ports[0].id,left.ports[0].id)
  assert.equal(right.ports[0].at[0],-left.ports[0].at[0])
  const preview=previewReplacement(p,u,right)
  assert.equal(preview[0].status,'reroute')
  setEquipment(p,u.id,right,preview)
  assert.equal(anchored(p,a.start)?.pin.id,'supply-in')
  assert.ok(u.item.paths?.some(q=>q.id==='mix'))
  const tank=makeUnit('expansion',[750,900,400]),b=commitConfig(tank.item,{...defaultConfig(tank.item),volume:75,orientation:'horizontal',connection:'side'},[650,380,400])
  assert.equal(b.config?.volume,75);assert.equal(b.ports[0].at[0],325)
  const h=makeUnit('exchanger',[2900,900,300]);h.item=commitConfig(h.item,{...defaultConfig(h.item),plates:35},h.item.size);p.units.push(h)
  const internals=buildTopology(p).edges.filter(e=>e.kind==='internal'&&e.from.startsWith(h.id))
  assert.equal(internals.length,2)
  assert.ok(internals.every(e=>e.from.split('/')[1].split('-')[0]===e.to.split('/')[1].split('-')[0]))
})
test('Демонстрация, монтажные листы, схема и экспорты используют одну сеть',()=>{
  const p=professionalDemo(),g=planNetwork(p)
  assert.deepEqual(check(p,g,false),[])
  assert.deepEqual([p.room.width,p.room.depth,p.room.height],[4000,3000,2700])
  assert.ok(schemeSvg(p).markup.includes('Тройник (ред.)'))
  assert.match(svg(p,sheets(p)[1],20,'A3',g),/Ø28/)
  assert.equal(sheetSize(p,sheets(p)[0],20,'A3').w,420)
  assert.ok(sheets(p).length>=9)
  assert.match(csv(p),/Цена не задана/)
  const keep=p.units.slice(0,3).map(u=>u.id)
  const assembly=captureAssembly(p,[...keep,p.pipes[0].id])
  const target=newProject();const ids=insertAssembly(target,assembly,[60,0,150],90)
  assert.equal(ids.length,4);assert.equal(target.pipes.length,1)
  assert.ok(target.pipes[0].start?.unit&&target.pipes[0].start.unit!==p.pipes[0].start?.unit)
})
test('Миграция первой версии и сохранение, восстановление, резервная копия и атомарная отмена',async()=>{
  const map=new Map<string,string>()
  Object.defineProperty(globalThis,'localStorage',{value:{getItem:(k:string)=>map.get(k)??null,setItem:(k:string,v:string)=>map.set(k,v),removeItem:(k:string)=>map.delete(k)}})
  const store=useStore.getState
  const done=async()=>{for(let i=0;i<200&&store().saving;i++)await new Promise(r=>setTimeout(r,4));assert.equal(store().saving,false)}
  await store().init();await done()
  const legacy=demo()
  delete legacy.schemaVersion
  for(const u of legacy.units)u.item.ports.forEach(p=>delete p.id)
  legacy.pipes.forEach(l=>{if(l.start)delete l.start.portId;if(l.end)delete l.end.portId})
  const migrated=migrateProject(legacy)
  assert.equal(migrated.schemaVersion,3);assert.ok(migrated.pipes[0].start?.portId)
  store().importFile(legacy);await done()
  assert.ok(store().p.units[0].item.ports[0].id)
  const p=professionalDemo();store().add(p);await done()
  const branch=p.pipes.find(l=>l.branchStart)!
  store().commit(d=>{d.pipes=d.pipes.filter(l=>l.id!==branch.id)});await done()
  assert.ok(!rows(store().p).some(r=>r.name.includes('Пресс-тройник')||r.name.includes('Редукционный пресс-тройник')))
  store().undo();await done();assert.ok(planNetwork(store().p).fittings.some(f=>f.kind==='tee'))
  store().saveItem({...p.units[0].item,id:'user-model',name:'Свой котёл'});await done()
  store().version();await done()
  const backup=JSON.parse(JSON.stringify(backupArchive(store())))
  useStore.setState({projects:[],library:[],versions:[],ready:false})
  await store().init()
  assert.equal(store().p.id,p.id);assert.ok(store().library.some(i=>i.id==='user-model'));assert.ok(store().versions.length)
  store().importFile(backup);await done();assert.notEqual(store().p.id,p.id)
  assert.equal(store().storageError,'')
})

import './floor.test'

test('Проект 3.0 сохраняет план и непрерывные трассы вместе с котельной',async()=>{
  const {houseDemo}=await import('../src/demo3')
  const store=useStore.getState,p=houseDemo()
  const done=async()=>{for(let i=0;i<200&&store().saving;i++)await new Promise(r=>setTimeout(r,4));assert.equal(store().saving,false)}
  const starting=p.house!.circuits.length
  store().add(p);await done()
  store().commit(d=>{d.house!.levels[0].name='Этаж заново';d.house!.circuits.pop()});await done()
  store().undo();await done()
  assert.equal(store().p.house?.circuits.length,starting)
  store().redo();await done()
  assert.equal(store().p.house?.circuits.length,starting-1)
  useStore.setState({projects:[],ready:false});await store().init()
  assert.equal(store().p.id,p.id)
  assert.equal(store().p.house?.levels[0].name,'Этаж заново')
  assert.equal(store().p.house?.circuits.length,starting-1)
  store().importFile(JSON.parse(JSON.stringify(backupArchive(store()))));await done()
  assert.ok(store().p.house?.circuits[0].collector)
})

import './floor32.test'

test('Журнал восстанавливает последние изменения двух проектов и выбранный проект',async()=>{
  const {readRecovery}=await import('../src/storage')
  const a=newProject('Журнал · Котельная'),b=newProject('Журнал · Мансарда')
  a.units.push(makeUnit('boiler',[500,1200,180]))
  b.room.roof={kind:'profile',angle:0,stations:[[0,2200],[.5,3000],[1,2200]]}
  localStorage.setItem('boiler-room-recovery-v2',JSON.stringify({active:b.id,projects:[a,b]}))
  assert.equal(readRecovery().projects.length,2)
  await useStore.getState().init()
  for(let i=0;i<200&&useStore.getState().saving;i++)await new Promise(resolve=>setTimeout(resolve,4))
  assert.equal(useStore.getState().p.id,b.id)
  assert.deepEqual(useStore.getState().p.room.roof,b.room.roof)
  assert.deepEqual(useStore.getState().projects.find(p=>p.id===a.id)?.units,a.units)
  assert.deepEqual(readRecovery(),{projects:[]})
})

test('USDZ из модели формируется без WebGL и содержит геометрию в метрах',async()=>{
  const {modelExport}=await import('../src/modelExport')
  const {unzipSync,strFromU8}=await import('fflate')
  const p=newProject()
  p.units.push(makeUnit('boiler',[800,1200,180]))
  const model=await modelExport(p,'usdz')
  assert.equal(model.type,'model/vnd.usdz+zip')
  const files=unzipSync(new Uint8Array(await model.arrayBuffer()))
  const content=strFromU8(files['model.usda'])
  assert.match(content,/metersPerUnit\s*=\s*1/)
  assert.ok(Object.keys(files).some(key=>key.startsWith('geometries/')))
})
import './pointEditor.test'
