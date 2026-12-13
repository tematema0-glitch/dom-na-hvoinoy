import { type Pipe, type Project, type Vec, distance, matchingNodeIds, outline, pipePoints, segmentDiameter, uid, unitBounds } from './model'
import { type Workplane, add, dot, length, mul, norm, roundVec, sub, terminal, workplane } from './routing'
import { pipeSystem, planNetwork, verifiedFits } from './engineering'
import { check, segmentBox, segmentDistance, serviceBounds, volumes } from './validation'
import { draftParallels, syncParallelRoutes } from './parallelLinks'
import { inoxMatch, isInox } from './valtecInox'
import { maximumHeight } from './roomShape'

type Family='Прямая'|'По осям'|'Вдоль стены'|'Под потолком'|'Вдоль пола'|'Обход'|'Вдоль трубы'
type Candidate={family:Family;points:Vec[];length:number;cost:number}
export type RouteChoice={pipe:Pipe;label:string;length:number;fittings:number;provisional:boolean;service:boolean}
const preview=new WeakMap<Pipe,RouteChoice[]>()
export function routeChoices(draft:Pipe){return preview.get(draft)}

const orders=[[0,1,2],[0,2,1],[1,0,2],[1,2,0],[2,0,1],[2,1,0]]
function orthogonalPoints(a:Vec,b:Vec,order:number[]){
  let at=a
  return order.map(i=>{
    at=[...at]
    at[i]=b[i]
    return at
  })
}
function setAxis(p:Vec,axis:number,value:number):Vec{
  const q:Vec=[...p]
  q[axis]=value
  return q
}

function simplified(points:Vec[]):Vec[]{
  const clean:Vec[]=[]
  for(const pt of points){
    const b=clean.at(-1),a=clean.at(-2)
    if(b&&distance(b,pt)<.01)continue
    if(a&&b){
      const direction=dot(norm(sub(b,a)),norm(sub(pt,b)))
      if(direction<-.99999)return []
      if(direction>.99999)clean.pop()
    }
    clean.push(pt)
  }
  return clean
}

/** Search in three dimensions. Explicit waypoints are part of the immutable prefix.
 * Candidates are only proposals until the user accepts the visible path. */
export function proposeRoute(p:Project,draft:Pipe,end:Pipe,plane:Workplane,diameter:number):{pipe?:Pipe;reason:string}{
  if(end.points.length<2)return {reason:'Укажите две разные точки.'}
  const prefix=draft.points.length?draft:{
    ...end,points:end.points.slice(0,1),nodeIds:end.nodeIds?.slice(0,1),
    diameters:[],end:undefined,branchEnd:undefined
  }
  const startPoints=pipePoints(p,prefix)
  const start=startPoints.at(-1)!,finish=pipePoints(p,end).at(-1)!
  const first=startPoints.length===1
  const wp=workplane(p,plane)
  const from=terminal(p,{at:start,anchor:first?end.start:undefined,branch:first?end.branchStart:undefined},finish,wp,diameter)
  const to=terminal(p,{at:finish,anchor:end.end,branch:end.branchEnd},start,wp,diameter)
  const prior=startPoints.at(-2)
  const lastDiameter=segmentDiameter(prefix,startPoints.length-2)
  if(prior&&lastDiameter!==diameter)from.dir=norm(sub(start,prior))

  const radius=diameter/2+(end.insulation??0)
  const catalogSeats=(p.press?.parts??[]).filter(f=>f.system===pipeSystem(end)&&f.diameters.includes(diameter)&&verifiedFits(f))
  const elbow=isInox(end)&&inoxMatch('elbow90',[diameter,diameter])
  if(elbow)catalogSeats.push(elbow)
  const seat=Math.max(65,diameter*2.35,...catalogSeats.map(f=>Math.max(...f.faces)+(f.minStraight??0)))
  const lead=Math.ceil(seat*2)
  const clearance=Math.max(radius+10,plane.setback??120)
  const roof=p.room.roof
  const maximum=roof?maximumHeight(roof):p.room.height
  const eaves=roof?Math.min(...(roof.kind==='profile'?roof.stations.map(s=>s[1]):roof.heights)):p.room.height
  const boxes=[...p.units.map(u=>({id:u.id,box:unitBounds(u)})),...volumes(p)]
  const zones=p.units.flatMap(u=>serviceBounds(u).map(zone=>zone.box))
  const seen=new Set<string>()
  const proposals:Candidate[]=[]
  const previousDelta=prior?norm(sub(start,prior)):undefined

  function offer(family:Family,legs:Vec[]){
    const points=simplified([start,...legs,finish])
    if(points.length<2)return
    const initial=norm(sub(points[1],start)),final=norm(sub(points.at(-2)!,finish))
    if(length(from.dir)&&dot(initial,from.dir)<.9999||length(to.dir)&&dot(final,to.dir)<.9999)return
    if(previousDelta&&dot(initial,previousDelta)<-.9999)return
    const key=points.map(v=>roundVec(v).join(',')).join('/')
    if(seen.has(key))return
    seen.add(key)
    let total=0,penalty=0
    for(let i=1;i<points.length;i++){
      const a=points[i-1],b=points[i]
      const span=distance(a,b)
      total+=span
      if(span<diameter)penalty+=5000
      if(a[1]<radius||a[1]>maximum-radius||b[1]<radius||b[1]>maximum-radius)return
      if(boxes.some(o=>{
        if(first&&i===1&&o.id===end.start?.unit||i===points.length-1&&o.id===end.end?.unit)return false
        if(!segmentBox(a,b,o.box,radius))return false
        if('name' in o&&p.penetrations?.some(h=>
          h.at.every((n,i)=>n>=o.box.lo[i]-1&&n<=o.box.hi[i]+1)&&
          segmentDistance(a,b,h.at,h.at)+radius<h.diameter/2))return false
        return true
      }))return
      if(zones.some(box=>segmentBox(a,b,box,radius)))penalty+=500
    }
    proposals.push({family,points,length:total,cost:total+penalty+points.length*75})
  }

  // Try port-to-port runs and terminal elbows before imposing a stand-off.
  const displacement=sub(finish,start)
  const components=[wp.u,wp.v,wp.n].map(axis=>Math.abs(dot(displacement,axis))).filter(n=>n>.01)
  if(length(from.dir)||length(to.dir)||plane.snap==='free'||components.length===1||
    plane.snap==='diag'&&components.length===2&&Math.abs(components[0]-components[1])<.01)offer('Прямая',[])
  for(const order of orders)offer('По осям',orthogonalPoints(start,finish,order))
  const lanes:{axis:number;value:number;family:Family}[]=[]
  function lane(axis:number,value:number,family:Family){
    if(lanes.some(l=>l.axis===axis&&Math.abs(l.value-value)<.1))return
    lanes.push({axis,value,family})
  }
  lane(1,clearance,'Вдоль пола')
  lane(1,eaves-clearance,'Под потолком')
  const contour=outline(p.room)
  const winding=Math.sign(contour.reduce((s,[x,z],i)=>s+x*contour[(i+1)%contour.length][1]-z*contour[(i+1)%contour.length][0],0))||1
  for(const [i,a] of contour.entries()){
    const b=contour[(i+1)%contour.length]
    if(Math.abs(a[0]-b[0])<.1)lane(0,a[0]-winding*Math.sign(b[1]-a[1])*clearance,'Вдоль стены')
    if(Math.abs(a[1]-b[1])<.1)lane(2,a[1]+winding*Math.sign(b[0]-a[0])*clearance,'Вдоль стены')
  }
  for(const axis of [0,1,2])lane(axis,(start[axis]+finish[axis])/2,'По осям')
  const near=boxes.filter(o=>o.box.lo.every((v,i)=>v<=Math.max(start[i],finish[i])+lead&&o.box.hi[i]>=Math.min(start[i],finish[i])-lead))
  for(const {box} of near.slice(0,12)){
    for(const axis of [0,1,2]){
      lane(axis,box.lo[axis]-clearance,'Обход')
      lane(axis,box.hi[axis]+clearance,'Обход')
    }
  }
  for(const other of p.pipes.slice(0,12)){
    if(other.id===end.id)continue
    const path=pipePoints(p,other)
    for(const [i,b] of path.slice(1,4).entries()){
      for(const axis of [0,1,2]){
        if(Math.abs(path[i][axis]-b[axis])>.1)continue
        const gap=Math.max(plane.gap??100,radius+segmentDiameter(other,i)/2+other.insulation+1)
        const side=start[axis]>=b[axis]?1:-1
        lane(axis,b[axis]+side*gap,'Вдоль трубы')
      }
    }
  }
  // Align one terminal with the plane of the opposite nozzle when possible.
  // This often removes an entire offset on boiler / separator connections.
  const leads=[[lead,lead],[lead*2,lead*2]]
  const forward=dot(displacement,from.dir),back=-dot(displacement,to.dir)
  if(forward>seat&&Math.abs(forward-lead)>1)leads.push([forward,lead])
  if(back>seat&&Math.abs(back-lead)>1)leads.push([lead,back])
  for(const [run,other] of leads){
    const a=add(start,mul(from.dir,run)),b=add(finish,mul(to.dir,other))
    for(const order of orders)offer('По осям',[a,...orthogonalPoints(a,b,order),b])
    for(const {axis,value,family} of lanes.slice(0,100)){
      const left=setAxis(a,axis,value),right=setAxis(b,axis,value)
      const orthogonal=[0,1,2].filter(k=>k!==axis)
      for(const k of orthogonal)offer(family,[a,left,setAxis(left,k,right[k]),right,b])
    }
  }

  // Validate a bounded, diverse shortlist with the same physical fitting model
  // used by the shop drawings and the bill of materials.
  proposals.sort((a,b)=>a.cost-b.cost)
  const shortlisted=new Set<Candidate>()
  const taken=new Map<Family,number>()
  for(const c of proposals){
    const n=taken.get(c.family)??0
    if(n<3||shortlisted.size<7)shortlisted.add(c)
    taken.set(c.family,n+1)
  }
  const choices:RouteChoice[]=[]
  const prefixIds=matchingNodeIds(prefix)
  const sizes=startPoints.slice(1).map((_,i)=>segmentDiameter(prefix,i))
  const replacing=p.pipes.find(l=>l.id===end.id)
  const lastId=replacing&&prefix.points.length<replacing.points.length?matchingNodeIds(replacing).at(-1):undefined
  const linked=p.pipes.some(l=>l.parallel?.parent===end.id)
  let reason=''
  for(const c of shortlisted){
    const tail=c.points.slice(1)
    const pipe:Pipe={...end,points:[...startPoints,...tail],diameters:[...sizes,...tail.map(()=>diameter)],
      nodeIds:[...prefixIds,...tail.map((_,i)=>i===tail.length-1&&lastId?lastId:uid())]}
    const candidate={...p,pipes:replacing?p.pipes.map(l=>l.id===pipe.id?pipe:linked&&l.parallel?structuredClone(l):l):[...p.pipes,pipe]}
    if(linked)syncParallelRoutes(candidate)
    const net=planNetwork(candidate),route=net.routes.get(pipe.id)!
    const ids=new Set([pipe.id,...candidate.pipes.filter(l=>l.parallel?.parent===pipe.id).map(l=>l.id)])
    const issues=check(candidate,net,false).filter(w=>ids.has(w.id)||!!w.other&&ids.has(w.other))
    const problem=issues.find(w=>w.kind!=='service'&&w.kind!=='unverified')
    if(problem){reason||=problem.text;continue}
    if(plane.mode==='parallel'&&!draftParallels(p,pipe,plane).length){
      reason||='Параллельная труба не помещается. Измените направление смещения или интервал.'
      continue
    }
    const service=!!issues.length||route.spans.some(span=>zones.some(z=>segmentBox(span.a,span.b,z,radius)))
    choices.push({pipe,label:c.family,length:route.geometricLength,fittings:route.fittings.length,
      provisional:route.fittings.some(f=>f.provisional),service})
  }
  const options:RouteChoice[]=[]
  function select(choice:RouteChoice|undefined,label:string){
    if(choice&&!options.some(v=>v.pipe===choice.pipe))options.push({...choice,label})
  }
  const short=[...choices].sort((a,b)=>a.length-b.length||a.fittings-b.fittings)
  const simple=[...choices].sort((a,b)=>a.fittings-b.fittings||a.length-b.length)
  const accessible=choices.find(c=>!c.service)
  if(accessible&&short[0]?.service)select(accessible,'Вне сервисных зон')
  select(short[0],'Короче')
  select(simple[0],'Меньше фитингов')
  for(const family of new Set(choices.map(c=>c.label)))select(choices.find(c=>c.label===family),family)
  for(const choice of choices.slice(0,4))select(choice,choice.label+' · '+(options.length+1))
  for(const choice of options)preview.set(choice.pipe,options)
  return options.length?{pipe:options[0].pipe,reason:''}:{reason:reason||'Проход между выбранными точками не найден. Добавьте промежуточную точку для обхода или измените отступ.'}
}
