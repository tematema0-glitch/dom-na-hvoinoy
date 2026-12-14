import assert from 'node:assert/strict'
import test from 'node:test'
import { Box3, Group, Vector3 } from 'three'
import { auditCatalog, auditEquipment } from '../src/catalogAudit'
import { portMatch, threadNominal } from '../src/connections'
import { commitConfig, defaultConfig, previewReplacement, setEquipment, withSizeProfile } from '../src/equipment'
import { makeModel, terminalGeometry } from '../src/geometry'
import { anchorFor, anchored, distance, equipmentEnvelope, makeSmartPipe, migrateProject, newProject, portAt, portVector, type Vec } from '../src/model'
import { axisOrientation } from '../src/orientation'
import { myBoiler } from '../src/productCatalog'
import { inoxMatch } from '../src/valtecInox'

const item=(id:string)=>structuredClone(myBoiler.find(i=>i.id==='mine-'+id)!)
const near=(a:number,b:number)=>assert.ok(Math.abs(a-b)<.001,`${a} ≠ ${b}`)

test('Viena 108161: обе размерные базы, раздельные резьбы и сервисные отверстия',()=>{
  const passport=item('viena-wtd150')
  assert.equal(passport.sku,'108161')
  assert.deepEqual(passport.size,[470,1540,470])
  const measured=withSizeProfile(passport,'owner')
  assert.deepEqual(measured.size,[460,1530,460])
  assert.equal(measured.sizeProfiles?.find(p=>p.id==='owner')?.evidence.grade,'B')
  assert.deepEqual(measured.ports.map(p=>p.id),passport.ports.map(p=>p.id))
  assert.deepEqual(measured.ports.find(p=>p.id==='coil-1-in')?.at,[233,1210,0])
  assert.deepEqual(passport.ports.find(p=>p.id==='coil-1-in')?.at,[238,1210,0])
  assert.ok(passport.ports.every(p=>p.evidence?.position?.grade==='C'))
  assert.equal(passport.ports.filter(p=>p.function==='pipe').length,6)
  const coil=passport.ports.find(p=>p.id==='coil-1-in')!
  assert.equal(coil.threadOutside,33.249)
  assert.equal(coil.dn,25)
  assert.equal(coil.bore,undefined)
  const sensor=passport.ports.find(p=>p.id==='sensor-1')!
  assert.equal(portMatch(makeSmartPipe(),sensor,22).status,'blocked')
  assert.ok(passport.mountingReferences?.some(p=>p.id==='safety'))
  assert.ok(!passport.ports.some(p=>p.id==='safety'))
})

test('Meibes ML66831.36WIMRU: торцы левой группы, 125 мм и плоское уплотнение',()=>{
  const group=item('pump-mix')
  assert.deepEqual(group.ports.map(p=>p.at),[[-62.5,386,-48],[62.5,386,-48],[-62.5,28,-48],[62.5,28,-48]])
  assert.deepEqual(group.ports.map(p=>p.direction),[[0,1,0],[0,1,0],[0,-1,0],[0,-1,0]])
  near(distance(group.ports[0].at,group.ports[1].at),125)
  assert.equal(group.ports[2].seal,'flat')
  assert.equal(portMatch(makeSmartPipe('supply'),group.ports[2],28).kind,'union')
  assert.equal(commitConfig(group,{...defaultConfig(group),hand:'right'},group.size).config?.hand,'left')
  assert.equal(group.paths?.find(p=>p.id==='flow')?.ports.join(','),'bottom-flow,top-flow')
})

test('ТЕХ22Р: порты на разных плоскостях и модельный габарит с патрубками',()=>{
  const exchanger=item('snow-exchanger')
  assert.deepEqual(exchanger.size,[75,318,119])
  assert.deepEqual(equipmentEnvelope(exchanger),[75,318,163])
  assert.deepEqual(exchanger.ports.map(p=>p.at),[[-21,298,81.5],[-21,20,81.5],[21,20,-81.5],[21,298,-81.5]])
  assert.deepEqual(exchanger.paths?.map(p=>p.ports),[['primary-in','primary-out'],['secondary-in','secondary-out']])
  assert.deepEqual(commitConfig(exchanger,defaultConfig(exchanger),exchanger.size).size,exchanger.size)
  const bounds=new Box3().setFromObject(makeModel(exchanger))
  near(bounds.getSize(new Vector3()).z,.163)
})

test('Геометрия точного торца и направления сохраняет базу при вращении XYZ',()=>{
  for(const id of ['viena-wtd150','pump-mix','snow-exchanger']){
    const component=item(id)
    for(const pin of component.ports){
      const mesh=terminalGeometry(new Group(),pin)!
      const face=new Vector3(...pin.at).divideScalar(1000)
      const axis=new Vector3(...pin.direction)
      near(mesh.position.distanceTo(face),0)
      const geometry=mesh.geometry.attributes.position
      let furthest=-Infinity
      for(let i=0;i<geometry.count;i++){
        const vertex=new Vector3().fromBufferAttribute(geometry,i).applyQuaternion(mesh.quaternion)
        furthest=Math.max(furthest,vertex.dot(axis))
      }
      near(furthest,0)
      const quarterTurns=[(x:number,y:number,z:number):Vec=>[x,-z,y],(x:number,y:number,z:number):Vec=>[z,y,-x],(x:number,y:number,z:number):Vec=>[-y,x,z]]
      for(const [index,rotationAxis] of ([[1,0,0],[0,1,0],[0,0,1]] as Vec[]).entries()){
        const u={id,angle:0,item:component,at:[700,900,450] as Vec,orientation:axisOrientation(rotationAxis,90)}
        const expected=quarterTurns[index](...pin.at).map((value,j)=>value+u.at[j]) as Vec
        near(distance(portAt(u,pin),expected),0)
        near(distance(portVector(u,pin),quarterTurns[index](...pin.direction)),0)
        near(Math.hypot(...portVector(u,pin)),1)
        near(distance(portAt(u,pin),u.at),Math.hypot(...pin.at))
      }
    }
  }
})

test('Изменение экземпляра сохраняет ID соединений после расчёта и JSON round trip',()=>{
  const p=newProject(),component=item('viena-wtd150')
  const u={id:'boiler-instance',at:[800,0,720] as Vec,angle:0,item:component}
  p.units.push(u)
  const index=component.ports.findIndex(pin=>pin.id==='coil-1-out')
  const anchor=anchorFor(u,index)
  p.pipes.push({...makeSmartPipe('return',28),end:anchor,points:[[1900,325,720],portAt(u,component.ports[index]) ]})
  const resized=withSizeProfile(component,'owner')
  const changes=previewReplacement(p,u,resized)
  assert.equal(changes[0].status,'reroute')
  setEquipment(p,u.id,resized,changes)
  const restored=migrateProject(JSON.parse(JSON.stringify(p)))
  assert.equal(restored.pipes[0].end?.portId,'coil-1-out')
  assert.deepEqual(anchored(restored,restored.pipes[0].end)?.at,[1033,325,720])
  assert.deepEqual(component.size,[470,1540,470])
})

test('Резьбовые переходы G и ISO 7 не смешиваются',()=>{
  const pin=item('viena-wtd150').ports.find(p=>p.id==='coil-1-in')!
  assert.equal(threadNominal(pin),'резьба наружная G 1')
  assert.ok(inoxMatch('thread',[28,25],threadNominal(pin)))
  const conical={...pin,threadStandard:'Rp'}
  assert.equal(threadNominal(conical),'резьба наружная R 1')
  assert.equal(inoxMatch('thread',[28,25],threadNominal(conical)),undefined)
  assert.equal(portMatch(makeSmartPipe('supply'),{...pin,threadStandard:'R'},28).status,'blocked')
})

test('Аудит проходит весь каталог, артикул VEIR не подставляется в личные коллекторы',()=>{
  const audit=auditCatalog()
  assert.equal(audit.articles,2475)
  assert.ok(audit.referenceOnly>0)
  assert.ok(audit.relevantModels.some(i=>i.sku==='ML66831.36WIMRU'))
  assert.ok(myBoiler.filter(i=>i.id.startsWith('mine-collector-')).every(i=>!i.sku))
  assert.deepEqual(auditEquipment(['viena-wtd150','pump-mix','snow-exchanger'].map(item)).filter(row=>!row.check.startsWith('no-')),[])
})
