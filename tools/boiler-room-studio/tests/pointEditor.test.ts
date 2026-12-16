import assert from 'node:assert/strict'
import { test } from 'node:test'
import { makeSketchPipe, makeSmartPipe, newProject, type Vec } from '../src/model'
import { setRoutePoints, shiftRunRange } from '../src/routeEdits'

test('a range moves all connected corners atomically while retaining ports and inline parts',()=>{
  const p=newProject()
  const pipe=makeSmartPipe('supply',28)
  pipe.points=[[2200,1500,174],[2200,1415,174],[2200,1415,390],
    [1960,1415,390],[1960,2140,390],[1960,2140,235],[1297,2140,235]]
  pipe.start={unit:'fixed-in',port:0}
  pipe.end={unit:'fixed-out',port:0}
  pipe.nodeIds=pipe.points.map((_,i)=>'node-'+i)
  const moved=shiftRunRange(p,pipe,1,2,[0,-47,0])
  assert.ok(moved)
  assert.deepEqual(moved.points.slice(1,4).map(q=>q[1]),[1368,1368,1368])
  assert.deepEqual(moved.points[0],pipe.points[0])
  assert.deepEqual(moved.points.at(-1),pipe.points.at(-1))
  assert.deepEqual(moved.start,pipe.start)
  assert.deepEqual(moved.end,pipe.end)
  assert.deepEqual(moved.nodeIds,pipe.nodeIds)
  assert.deepEqual(pipe.points.slice(1,4).map(q=>q[1]),[1415,1415,1415])
  assert.equal(shiftRunRange(p,pipe,0,2,[0,-47,0]),undefined)
  assert.equal(shiftRunRange(p,pipe,1,5,[0,-47,0]),undefined)
})

test('sketch edits retain identities and links and refuse stationary or attached endpoints',()=>{
  const p=newProject()
  const pipe=makeSketchPipe('supply')
  pipe.points=[[100,100,100],[200,100,100],[300,100,100]]
  pipe.start={unit:'fixed-start',port:0}
  pipe.nodeIds=['a','b','c']
  const addCorner:Vec[]=[[100,100,100],[200,140,130],[300,100,100]]
  const edited=setRoutePoints(p,pipe,addCorner)
  assert.ok(edited?.sketch)
  assert.deepEqual(edited.nodeIds,pipe.nodeIds)
  assert.deepEqual(edited.points,addCorner)
  assert.equal(setRoutePoints(p,pipe,[[101,100,100],addCorner[1],addCorner[2]]),undefined)
  assert.equal(setRoutePoints(p,pipe,[addCorner[0],addCorner[0],addCorner[2]]),undefined)
})
