import { test } from 'node:test'
import assert from 'node:assert/strict'
import { anchorFor, dimensionReference, makePipe, makeUnit, newProject, portAt, portVector, resolveDimensionPoint, unitBounds, type Unit, type Vec } from '../src/model'
import { aroundPivot, axisOrientation, compose, conjugate, rotated, sameOrientation, unitOrientation, unitPoint, type Orientation } from '../src/orientation'
import { moveEquipment } from '../src/routeEdits'
import { captureAssembly, insertAssembly } from '../src/assemblies'
import { check } from '../src/validation'
import { svg, sheets } from '../src/documents'
import { useStore } from '../src/storage'

const close=(actual:Vec,expected:Vec)=>actual.forEach((v,i)=>assert.ok(Math.abs(v-expected[i])<1e-6,`${actual} ≠ ${expected}`))
const X:Vec=[1,0,0],Y:Vec=[0,1,0],Z:Vec=[0,0,1]
const orientation=(unit:Unit,axis:Vec,degrees:number):Unit=>({...unit,orientation:axisOrientation(axis,degrees)})

test('Spatial orientation rotates each axis and matches saved legacy yaw',()=>{
  close(rotated(Y,axisOrientation(X,90)),Z)
  close(rotated(Z,axisOrientation(Y,90)),X)
  close(rotated(X,axisOrientation(Z,90)),Y)
  close(rotated(Y,axisOrientation(X,180)),[0,-1,0])
  close(rotated(X,axisOrientation(Z,270)),[0,-1,0])
  const unit=makeUnit('boiler',[710,230,530],90)
  const pin=unit.item.ports[0]
  close(portAt(unit,pin),[710+pin.at[2],230+pin.at[1],530-pin.at[0]])
})

test('Successive local and world rotations preserve length and undo with the inverse',()=>{
  const rotate=compose(axisOrientation(X,90),axisOrientation(Z,90)),v:Vec=[8,17,25]
  close(rotated(v,rotate),rotated(rotated(v,axisOrientation(Z,90)),axisOrientation(X,90)))
  close(rotated(rotated(v,rotate),conjugate(rotate)),v)
})

test('Rotation around an attached port preserves its coordinates and rotates all ports and dimensions',()=>{
  const p=newProject(),u=makeUnit('boiler',[1400,600,1300])
  p.units.push(u)
  const first=u.item.ports[0],pivot=first.at
  const proposed=axisOrientation(X,90)
  const at=aroundPivot(u,pivot,proposed)
  const next=moveEquipment(p,[u.id],{id:u.id,at,angle:0,orientation:proposed},false)
  const target=next.units[0]
  close(portAt(u,first),portAt(target,first))
  for(const [index,pin] of u.item.ports.entries()){
    if(!pin.direction.every(n=>n===0))close(portVector(target,pin),rotated(portVector(u,pin),proposed))
    const ref=dimensionReference(p,portAt(u,pin),u.id,anchorFor(u,index))
    close(resolveDimensionPoint(next,ref)!,unitPoint(target,pin.at))
  }
  const bodyRef=dimensionReference(p,unitPoint(u,[0,100,20]),u.id)
  close(resolveDimensionPoint(next,bodyRef)!,unitPoint(target,[0,100,20]))
})

test('Pipe anchors and orientation survive copy, JSON and Undo/Redo',()=>{
  const p=newProject(),u=makeUnit('boiler',[1100,900,1100]),pipe=makePipe()
  p.units.push(u)
  pipe.start=anchorFor(u,0)
  pipe.points=[portAt(u,u.item.ports[0]),[1300,600,1500]]
  p.pipes.push(pipe)
  useStore.getState().add(p)
  const q=axisOrientation(X,90)
  const candidate=moveEquipment(p,[u.id],{id:u.id,at:u.at,angle:0,orientation:q},false)
  useStore.getState().commit(d=>{d.units=candidate.units;d.pipes=candidate.pipes})
  const read=()=>useStore.getState().p
  assert.deepEqual(read().pipes[0].start,pipe.start)
  assert.ok(sameOrientation(unitOrientation(read().units[0]),q))
  useStore.getState().undo()
  assert.equal(read().units[0].orientation,undefined)
  useStore.getState().redo()
  assert.deepEqual(JSON.parse(JSON.stringify(read())).units[0].orientation,read().units[0].orientation)
  const assembly=captureAssembly(read(),[u.id])
  const copy=newProject()
  insertAssembly(copy,assembly,[210,0,0],90)
  assert.ok(sameOrientation(unitOrientation(copy.units[0]),compose(axisOrientation(Y,90),q)))
})

test('Tilted units have transformed bounds, report room collisions and change projected sheets',()=>{
  const p=newProject(),u=makeUnit('boiler',[1600,140,1100])
  p.units.push(u)
  const sheet=sheets(p).find(s=>s.id==='side')!,normal=svg(p,sheet,20)
  p.units[0]=orientation(u,X,180)
  assert.ok(unitBounds(p.units[0]).lo[1]<0)
  assert.ok(check(p).some(issue=>issue.id===u.id&&issue.kind==='collision'))
  p.units[0]=orientation(u,X,90)
  assert.notEqual(svg(p,sheet,20),normal)
})
