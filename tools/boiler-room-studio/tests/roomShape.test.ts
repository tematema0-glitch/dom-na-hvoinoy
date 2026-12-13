import { test } from 'node:test'
import assert from 'node:assert/strict'
import { type Room, type Vec, type Point, newProject, makeUnit, outline } from '../src/model'
import { boilerSync, makeHouse, makeRoom, rect } from '../src/house'
import { check } from '../src/validation'
import { ceilingAt, lowestCeiling, openingError, pipeOutsideShell, roofMesh, roomWithContour, sectionHeights, validRoof, wallProfile } from '../src/roomShape'

const near = (x:number,y:number) => assert.ok(Math.abs(x-y)<1e-5, x+' ≠ '+y)
const never = () => false
const wallRoom = ():Room => ({...newProject().room,width:4000,depth:3000,height:3200,
  roof:{kind:'profile',angle:0,stations:[[0,2200],[.5,3200],[1,2000]]}})

test('Скаты и конёк совпадают в разрезе и на обеих торцевых стенах',()=>{
  const r=wallRoom()
  assert.deepEqual(wallProfile(r,0),[[0,2200],[2000,3200],[4000,2000]])
  assert.deepEqual(wallProfile(r,2),[[0,2000],[2000,3200],[4000,2200]])
  assert.deepEqual(wallProfile(r,1),[[0,2000],[3000,2000]])
  near(ceilingAt(r,1200,120),2800)
  near(ceilingAt(r,3700,1800),2180)
  const section=sectionHeights(r,[350,700],[3500,700])
  assert.ok(section.some(([s,y])=>Math.abs(s-1650)<.0001 && Math.abs(y-3200)<.0001))
  assert.equal(ceilingAt(newProject().room,50,100),newProject().room.height)
})

test('Площадь проекции ломаного потолка над Г-образной комнатой сохраняется при повороте профиля',()=>{
  const poly:Point[]=[[0,0],[4000,0],[4000,1500],[1200,1500],[1200,3000],[0,3000]]
  for(const angle of [0,90,35,-148,180]){
    const r=roomWithContour(wallRoom(),poly)
    r.roof={kind:'profile',angle,stations:[[0,1800],[.2,2500],[.6,3200],[.8,2900],[1,1750]]}
    const triangles=roofMesh(r)
    const area=triangles.reduce((sum,[a,b,c])=>sum+Math.abs((b[0]-a[0])*(c[2]-a[2])-(b[2]-a[2])*(c[0]-a[0]))/2,0)
    near(area,4000*1500+1200*1500)
    for(const face of triangles){
      const x=face.reduce((n,q)=>n+q[0],0)/3,z=face.reduce((n,q)=>n+q[2],0)/3
      assert.ok(x<=1200||z<=1500)
      near(ceilingAt(r,x,z),face.reduce((n,q)=>n+q[1],0)/3)
    }
  }
})

test('Независимые высоты вершин задают плоскость и сохраняются при обмене JSON',()=>{
  const r=wallRoom()
  r.roof={kind:'vertices',heights:[1900,2300,3200,2800]}
  const restored=JSON.parse(JSON.stringify(r)) as Room
  for(const x of [0,50,400,2060,4000])for(const z of [0,100,1000,3000]){
    near(ceilingAt(restored,x,z),1900+.1*x+.3*z)
  }
  assert.ok(!validRoof({kind:'profile',angle:0,stations:[[0,1000],[.9,2200],[.9,1600],[1,1600]]}))
  assert.ok(!validRoof({kind:'vertices',heights:[1200,Infinity,2300]}))
})

test('Контроль оборудования проверяет внутренний минимум потолка и положение объёма по высоте',()=>{
  const r=wallRoom()
  r.roof={kind:'profile',angle:0,stations:[[0,3200],[.5,1800],[1,3200]]}
  const corners:Vec[]=[[1600,0,500],[2300,0,500],[2300,0,1400],[1600,0,1400]]
  near(lowestCeiling(r,corners),1800)
  const p=newProject()
  p.room=r
  const u=makeUnit('boiler',[2000,1300,1000])
  u.item={...u.item,size:[700,610,350]}
  p.units.push(u)
  assert.ok(check(p).some(q=>q.id===u.id&&q.kind==='collision'))
  u.at[1]=1000
  assert.ok(!check(p).some(q=>q.id===u.id&&q.kind==='collision'))
})

test('Трасса пересекает узкую нишу между обычными точками выборки, проверка учитывает наружный радиус',()=>{
  const r=wallRoom()
  r.outline=[[0,0],[411,0],[411,950],[490,950],[490,0],[4000,0],[4000,3000],[0,3000]]
  assert.equal(pipeOutsideShell(r,[150,900,450],[3500,900,450],9,never),true)
  assert.equal(pipeOutsideShell(r,[150,900,960],[3500,900,960],12,never),true)
  assert.equal(pipeOutsideShell(r,[150,900,980],[3500,900,980],12,never),false)
  assert.equal(pipeOutsideShell(r,[200,2200,1400],[3500,2200,1400],30,never),false)
  assert.equal(pipeOutsideShell(r,[200,2200,1400],[3500,2450,1400],30,never),true)
  assert.equal(pipeOutsideShell(r,[60,900,500],[-60,900,500],9,()=>true),false)
})

test('Предпросмотр проёмов блокирует выход за скат и наложение одного проёма на другой',()=>{
  const r=wallRoom()
  r.openings=[{id:'one',type:'Окно',wall:0,offset:3100,width:900,sill:1200,height:900}]
  assert.match(openingError(r)!,/потолка/)
  r.openings[0].sill=900
  assert.equal(openingError(r),undefined)
  r.openings.push({id:'two',type:'Дверь',wall:0,offset:2600,width:750,sill:0,height:2000})
  assert.match(openingError(r)!,/пересечение/)
  r.openings[1].offset=1700
  assert.equal(openingError(r),undefined)
})

test('Высоты скатов котельной сохраняются при редактировании связанного этажа дома',()=>{
  const p=newProject()
  p.room=wallRoom()
  p.house=makeHouse()
  const level=p.house.levels[0]
  const room=makeRoom('Котельная',rect(100,300,4000,3000))
  level.rooms=[room]
  p.house.boiler={level:level.id,room:room.id}
  boilerSync(p)
  assert.equal(p.room.height,3200)
  assert.deepEqual(outline(p.room),rect(0,0,4000,3000))
  near(ceilingAt(p.room,2000,1200),3200)
})
