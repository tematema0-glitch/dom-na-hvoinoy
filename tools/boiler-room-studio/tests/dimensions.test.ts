import test from 'node:test'
import assert from 'node:assert/strict'
import { dimensionGeometry, dimensionText,proposeDimensionMove } from '../src/dimensionGeometry'
import { type ModelDimension,anchorFor,dimensionPoint,dimensionReference,makeSmartPipe,makeUnit,newProject,portAt,uid } from '../src/model'
import { moveEquipment } from '../src/routeEdits'
import { sheets,svg } from '../src/documents'

test('Размеры · вращение корпуса и патрубка, перенос по числу и сохранение оформления',()=>{
  let p=newProject()
  const u=makeUnit('boiler',[900,1400,300])
  p.units.push(u)
  const pin=u.item.ports[0],at=portAt(u,pin)
  const d:ModelDimension={id:uid(),a:{point:[0,0,0]},b:dimensionReference(p,at,u.id,anchorFor(u,0)),label:'Ось патрубка',axis:1,lineOffset:[-200,0,40],labelOffset:80}
  const body=dimensionReference(p,[u.at[0]+120,u.at[1]+35,u.at[2]],u.id)
  p=moveEquipment(p,[u.id],{id:u.id,at:u.at,angle:90},false)
  assert.deepEqual(dimensionPoint(p,d.b),portAt(p.units[0],pin))
  const rotated=dimensionPoint(p,body)
  assert.ok(Math.abs(rotated[2]-(u.at[2]-120))<.001)
  const action=proposeDimensionMove(p,d,'b',1900)
  p=moveEquipment(p,[u.id],action,false)
  const g=dimensionGeometry(p,d)
  assert.equal(g.value,1900)
  assert.equal(g.u[0],-200)
  assert.equal(g.label[1],1030)
  assert.throws(()=>proposeDimensionMove(p,{...d,locked:true},'b',1400),/незаблокированный/)
  assert.throws(()=>proposeDimensionMove(p,{...d,a:body},'b',1400),/движутся вместе/)
})

test('Размеры · ось и поверхность трубы следуют за трассой, диагональный размер и проекция различаются',()=>{
  const p=newProject(),pipe=makeSmartPipe('supply',28)
  pipe.points=[[500,900,300],[1500,900,300]]
  pipe.nodeIds=[uid(),uid()]
  p.pipes.push(pipe)
  const hit={pipe:pipe.id,segment:0,fraction:.4}
  const r=dimensionReference(p,[900,914,300],undefined,undefined,hit)
  const axis=dimensionReference(p,[900,900,300],undefined,undefined,hit)
  const d:ModelDimension={id:uid(),a:axis,b:r,label:'Радиус'}
  assert.equal(dimensionGeometry(p,d).value,14)
  pipe.points=[[500,950,300],[1500,950,300]]
  pipe.diameters=[42]
  assert.deepEqual(dimensionPoint(p,r),[900,971,300])
  assert.equal(dimensionGeometry(p,{...d,axis:0}).value,0)
  assert.equal(dimensionGeometry(p,{...d,axis:1}).value,21)
  pipe.nodeIds=[uid(),uid()]
  assert.match(dimensionText(p,d),/привязка потеряна/)
})

test('Размеры · стены и высота потолка пересчитываются, SVG использует сохранённое оформление и актуальное значение',()=>{
  const p=newProject()
  const wall=dimensionReference(p,[1200,1000,0],undefined,undefined,undefined,{kind:'wall',wall:0})
  const ceiling=dimensionReference(p,[1200,2700,900],undefined,undefined,undefined,{kind:'ceiling'})
  const floor=dimensionReference(p,[1200,0,900],undefined,undefined,undefined,{kind:'floor'})
  const d:ModelDimension={id:uid(),a:floor,b:ceiling,label:'Высота испытания',axis:1,lineOffset:[210,0,0],labelOffset:150}
  p.dimensions=[d]
  p.room.width=5000
  p.room.height=3100
  assert.deepEqual(dimensionPoint(p,wall),[1500,1000,0])
  assert.equal(dimensionGeometry(p,d).value,3100)
  const view=sheets(p).find(s=>s.id==='front')!
  const original=svg(p,view,20,'A3')
  assert.match(original,/Высота испытания/)
  assert.match(original,/3[\s\u00a0]100/)
  const q=JSON.parse(JSON.stringify(p))
  assert.equal(svg(q,view,20,'A3'),original)
  q.dimensions[0].lineOffset=[470,0,0]
  assert.notEqual(svg(q,view,20,'A3'),original)
  assert.equal(dimensionGeometry(q,q.dimensions[0]).value,3100)
})

test('Сенсорный редактор · экранное смещение подписи и линии не меняет измеряемую длину',async()=>{
  const {screenDisplacement}=await import('../src/dimensionGeometry')
  const p=newProject()
  const d:ModelDimension={id:uid(),a:{point:[0,0,0]},b:{point:[800,0,0]},label:'Контроль'}
  const project=([x,y,z]:[number,number,number])=>[(x-z)/4,y/2,0] as const
  const offset=screenDisplacement(project,[400,0,0],50,20)!
  const initial=dimensionGeometry(p,d)
  const moved=dimensionGeometry(p,{...d,labelShift:offset})
  assert.deepEqual(initial.u,moved.u)
  assert.deepEqual(initial.v,moved.v)
  assert.equal(moved.value,800)
  assert.equal(project(moved.label)[0]-project(initial.label)[0],50)
  assert.equal(project(moved.label)[1]-project(initial.label)[1],20)
  const line=dimensionGeometry(p,JSON.parse(JSON.stringify({...d,lineOffset:offset})))
  assert.notDeepEqual(line.u,initial.u)
  assert.equal(line.value,800)
})

test('Сенсорный редактор · панорамирование с масштабом вокруг центра жеста и фиксация оси переноса',async()=>{
  const {navigateProjection,snapDrag}=await import('../src/cadGesture')
  const {zoom,center}=navigateProjection({center:[1000,800],zoom:1,midpoint:[220,180],span:60,scale:.1,viewport:[195,300]},[230,200],120)
  assert.equal(zoom,2)
  assert.deepEqual(center,[1075,100])
  assert.deepEqual(snapDrag([123,137,313],[42,37,11],25,1),[123,175,313])
})
