import { type Anchor, type Pipe, type PipeLink, type Project, type Vec, anchored, distance, linkedPoint, outline, pipePoints, portVector, round, segmentDiameter, uid, matchingNodeIds } from './model'

export const add=(a:Vec,b:Vec):Vec=>[a[0]+b[0],a[1]+b[1],a[2]+b[2]]
export const sub=(a:Vec,b:Vec):Vec=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]]
export const mul=(a:Vec,n:number):Vec=>[a[0]*n,a[1]*n,a[2]*n]
export const dot=(a:Vec,b:Vec)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2]
export const cross=(a:Vec,b:Vec):Vec=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]]
export const length=(a:Vec)=>Math.hypot(...a)
export const norm=(a:Vec)=>mul(a,1/(length(a)||1))
export const between=(a:Vec,b:Vec)=>Math.acos(Math.max(-1,Math.min(1,dot(norm(a),norm(b)))))*180/Math.PI
export const clamp=(n:number,min:number,max:number)=>Math.max(min,Math.min(max,n))
export const zero:Vec=[0,0,0]
export const axes:Vec[]=[[1,0,0],[0,1,0],[0,0,1]]
export const roundVec=(p:Vec)=>p.map(round) as Vec
export const atDistance=(a:Vec,b:Vec,n:number)=>add(a,mul(norm(sub(b,a)),n))

export type PlaneKind='xy'|'xz'|'yz'|'wall'|'horizontal'|'floor'|'vertical'|'custom'
export type SnapMode='ortho'|'diag'|'free'
export type RoutingMode='manual'|'auto'|'via'|'parallel'
export type Workplane={
  kind:PlaneKind; wall:number; height:number; depth:number; yaw:number; tilt:number; snap:SnapMode;
  mode?:RoutingMode; ports?:boolean; ends?:boolean; gap?:number; count?:number; shift?:string; companionLayer?:string; setback?:number
}
export const defaultPlane:Workplane={kind:'wall',wall:0,height:1100,depth:100,yaw:0,tilt:40,snap:'free',mode:'manual',ports:true,ends:true}
export type Plane={origin:Vec;u:Vec;v:Vec;n:Vec}
export function workplane(p:Project,c:Workplane):Plane {
  if(c.kind==='wall'){
    const poly=outline(p.room),i=clamp(c.wall,0,poly.length-1),a=poly[i],b=poly[(i+1)%poly.length]
    const u=norm([b[0]-a[0],0,b[1]-a[1]]),v=axes[1]
    const area=poly.reduce((n,q,j)=>{const r=poly[(j+1)%poly.length];return n+q[0]*r[1]-r[0]*q[1]},0)
    const n=mul(cross(u,v),area<0?-1:1)
    return {origin:add([a[0],0,a[1]],mul(n,c.depth)),u,v,n}
  }
  if(c.kind==='xy')return {origin:[0,0,c.depth],u:axes[0],v:axes[1],n:axes[2]}
  if(c.kind==='yz')return {origin:[c.depth,0,0],u:axes[2],v:axes[1],n:axes[0]}
  if(c.kind==='xz'||c.kind==='horizontal'||c.kind==='floor')return {origin:[0,c.kind==='floor'?0:c.height,0],u:axes[0],v:axes[2],n:axes[1]}
  const a=c.yaw*Math.PI/180,b=(c.kind==='custom'?c.tilt:0)*Math.PI/180
  const u:Vec=[Math.cos(a),0,Math.sin(a)],v:Vec=[Math.sin(a)*Math.sin(b),Math.cos(b),-Math.cos(a)*Math.sin(b)]
  const n=cross(u,v)
  return {origin:add([0,c.kind==='custom'?c.height:0,0],mul(n,c.depth)),u,v,n}
}
/** A contextual manual route uses a plane through the actual connector/pipe end.
 * Prefer the current plane where both its view and terminal direction allow it.
 * Never move committed points or change the camera to get a drawable plane. */
export function workplaneAtRouteStart(p:Project,preferred:Workplane,at:Vec,direction:Vec,viewNormal:Vec):Workplane{
  const tangent=norm(direction),facing=norm(viewNormal)
  const normal=(config:Workplane)=>workplane(p,config).n
  const suitable=(config:Workplane)=>Math.abs(dot(normal(config),tangent))<1e-7
  const facingScore=(config:Workplane)=>Math.abs(dot(normal(config),facing))
  let chosen=preferred.kind==='floor'&&Math.abs(at[1])>1e-7?{...preferred,kind:'xz' as const}:preferred
  if(!suitable(chosen)||facingScore(chosen)<.05){
    const options=[chosen,...(['xy','xz','yz'] as const).map(kind=>({...preferred,kind}))]
    const projected=sub(facing,mul(tangent,dot(facing,tangent)))
    if(length(projected)>.05){
      const n=norm(projected)
      options.push({...preferred,kind:'custom',yaw:Math.atan2(-n[0],n[2])*180/Math.PI,tilt:Math.asin(clamp(n[1],-1,1))*180/Math.PI})
    }
    chosen=options.filter(suitable).sort((a,b)=>facingScore(b)-facingScore(a))[0]??chosen
  }
  if(chosen.kind==='floor')return {...chosen,mode:'manual'}
  if(chosen.kind==='xz'||chosen.kind==='horizontal')return {...chosen,mode:'manual',height:at[1]}
  const frame=workplane(p,{...chosen,depth:0})
  return {...chosen,mode:'manual',depth:dot(sub(at,frame.origin),frame.n)}
}
export function snapOnPlane(at:Vec,plane:Plane,step:number){
  if(!step)return at
  const q=sub(at,plane.origin)
  const snap=(v:number)=>Math.round(v/step)*step
  return add(plane.origin,add(mul(plane.u,snap(dot(q,plane.u))),mul(plane.v,snap(dot(q,plane.v)))))
}
function planeAxes(plane:Plane):Vec[]{return [plane.u,plane.v,plane.n]}
export type RouteTarget={at:Vec; anchor?:Anchor; branch?:PipeLink}
/** Only explicit sockets/taps may move a route point off the drawing plane. */
export function projectToWorkplane(at:Vec,plane:Plane):Vec {
  const delta=sub(at,plane.origin)
  return add(plane.origin,add(mul(plane.u,dot(delta,plane.u)),mul(plane.v,dot(delta,plane.v))))
}
export function intersectWorkplane(origin:Vec,direction:Vec,plane:Plane):Vec|undefined{
  const scale=dot(direction,plane.n)
  if(Math.abs(scale)<1e-8)return
  const t=dot(sub(plane.origin,origin),plane.n)/scale
  if(t<0)return
  return projectToWorkplane(add(origin,mul(direction,t)),plane)
}

/** Append one confirmed point. Fitting validation never adds nodes to a manual route. */
export function manualRoutePoint(p:Project,pipe:Pipe,target:RouteTarget,d:number):Pipe{
  const last=pipePoints(p,pipe).at(-1)
  const at=anchored(p,target.anchor)?.at??linkedPoint(p,target.branch)?.at??target.at
  if(!at.every(Number.isFinite)||last&&(pipe.end||pipe.branchEnd||distance(last,at)<1e-6))return pipe
  const points=[...pipe.points,[...at] as Vec],nodeIds=[...matchingNodeIds(pipe),uid()]
  if(!last)return {...pipe,manual:true,points,nodeIds,start:target.anchor,branchStart:target.branch}
  return {...pipe,manual:true,points,nodeIds,diameters:[...pipe.points.slice(1).map((_,i)=>segmentDiameter(pipe,i)),d],end:target.anchor,branchEnd:target.branch}
}

export function freePipeEnds(p:Project,exclude?:string,sketch=false){
  return p.pipes.flatMap(pipe=>{
    const layer=p.layers.find(l=>l.id===pipe.layer),points=pipePoints(p,pipe)
    if(!sketch&&pipe.sketch||pipe.id===exclude||points.length<2||layer?.visible===false||layer?.locked)return []
    return ([false,true] as const).flatMap(end=>{
      if((end?pipe.end||pipe.branchEnd:pipe.start||pipe.branchStart)||pipe.ends?.[end?1:0]==='cap')return []
      const branch:PipeLink={pipe:pipe.id,segment:end?points.length-2:0,fraction:end?1:0}
      if(p.pipes.some(other=>(sketch||!other.sketch)&&[other.branchStart,other.branchEnd].some(b=>b?.pipe===branch.pipe&&b.segment===branch.segment&&b.fraction===branch.fraction)))return []
      return [{branch,at:points[end?points.length-1:0]}]
    })
  })
}
const lead=(d:number)=>Math.max(62,d*2.15)
function tapDir(branch:ReturnType<typeof linkedPoint>,toward:Vec,plane:Plane):Vec{
  if(!branch)return zero
  const axis=norm(sub(branch.b,branch.a))
  const projected=sub(toward,mul(axis,dot(toward,axis)))
  if(length(projected)>1e-4){
    const opts=planeAxes(plane).flatMap(a=>[a,mul(a,-1)]).filter(a=>Math.abs(dot(a,axis))<.001)
    const dir=opts.sort((a,b)=>dot(b,projected)-dot(a,projected))[0]
    if(dir&&dot(dir,projected)>.3*length(projected))return dir
    return norm(projected)
  }
  return norm(cross(axis,Math.abs(dot(axis,axes[1]))>.9?axes[0]:axes[1]))
}
export function terminal(p:Project,t:RouteTarget,toward:Vec,plane:Plane,d:number):{at:Vec;dir:Vec} {
  const pin=anchored(p,t.anchor)
  if(pin)return {at:pin.at,dir:portVector(pin.u,pin.pin)}
  const tap=linkedPoint(p,t.branch)
  if(tap)return {at:tap.at,dir:tapDir(tap,sub(toward,tap.at),plane)}
  return {at:t.at,dir:zero}
}

function orthogonal(a:Vec,b:Vec,plane:Plane,snap:SnapMode,preferred?:Vec,avoid?:Vec):Vec[]{
  const ds=planeAxes(plane).map(axis=>({axis,move:dot(sub(b,a),axis)})).filter(d=>Math.abs(d.move)>1e-4)
  if(!ds.length)return []
  if(snap==='free'||ds.length===1)return [b]
  const score=(part:typeof ds[number])=>Math.abs(part.move)+((preferred?dot(norm(mul(part.axis,part.move)),preferred):0)+(avoid?dot(norm(mul(part.axis,part.move)),avoid):0))*1e5
  ds.sort((a,b)=>score(b)-score(a))
  const res:Vec[]=[]
  let pt=a
  for(let i=0;i<ds.length;i++){
    const d=ds[i],next=ds[i+1]
    if(snap==='diag'&&next&&Math.min(Math.abs(d.move),Math.abs(next.move))>=55&&Math.abs(dot(d.axis,plane.n))<.01&&Math.abs(dot(next.axis,plane.n))<.01){
      const step=Math.min(Math.abs(d.move),Math.abs(next.move))
      if(Math.abs(d.move)>step+1e-4)res.push(pt=add(pt,mul(d.axis,d.move-Math.sign(d.move)*step)))
      pt=add(pt,add(mul(d.axis,Math.sign(d.move)*step),mul(next.axis,Math.sign(next.move)*step)))
      if(Math.abs(next.move)>step+1e-4)res.push(pt=add(pt,mul(next.axis,next.move-Math.sign(next.move)*step)))
      else res.push(pt)
      i++
    }else res.push(pt=add(pt,mul(d.axis,d.move)))
  }
  res[res.length-1]=b
  return res
}
/** A point sequence can retain deliberately placed diameter changes, even on a straight line. */
export function routeTo(p:Project,pipe:Pipe,target:RouteTarget,plane:Plane,snap:SnapMode,d:number,preferred?:Vec):Pipe {
  const points=pipePoints(p,pipe),last=points.at(-1)
  if(!last)return {...pipe,points:[target.at],nodeIds:[uid()],start:target.anchor,branchStart:target.branch}
  if(pipe.end||pipe.branchEnd||distance(last,target.at)<.6)return pipe
  const first=points.length===1
  const from=first?terminal(p,{at:last,anchor:pipe.start,branch:pipe.branchStart},target.at,plane,d):{at:last,dir:zero}
  const to=terminal(p,target,from.at,plane,d)
  const leadFrom=length(from.dir)>0,leadTo=length(to.dir)>0
  const chord=norm(sub(to.at,from.at))
  const direct=(!leadFrom||dot(chord,from.dir)>.999)&&(!leadTo||dot(chord,to.dir)<-.999)
  let next:Vec[]
  if(direct&&(leadFrom||leadTo))next=[to.at]
  else{
    const previous=points.length>=2?norm(sub(last,points[points.length-2])):undefined
    let fromPoint=leadFrom?add(from.at,mul(from.dir,lead(d))):from.at
    const toPoint=leadTo?add(to.at,mul(to.dir,lead(d))):to.at
    // When changing size at a corner, give the reducer its own straight seat.
    const changing=points.length>1&&segmentDiameter(pipe,points.length-2)!==d
    const tail=changing&&previous&&dot(norm(sub(toPoint,from.at)),previous)<.999
    if(tail)fromPoint=add(from.at,mul(previous,lead(Math.max(segmentDiameter(pipe,points.length-2),d))))
    const path=orthogonal(fromPoint,toPoint,plane,snap,preferred,tail?previous:undefined)
    next=[...(leadFrom||tail?[fromPoint]:[]),...path,...(leadTo?[to.at]:[])]
  }
  const dots=[...pipe.points],ids=matchingNodeIds(pipe),ds=points.slice(1).map((_,i)=>segmentDiameter(pipe,i))
  // Keep extension stable after model edits. Remove only zero-length steps and same-size, forward collinear points.
  for(const point of next){
    if(distance(dots.length===pipe.points.length?last:dots.at(-1)!,point)<.6)continue
    if(dots.length>pipe.points.length&&ds.at(-1)===d){
      const a=dots.at(-2)!,b=dots.at(-1)!
      if(dot(norm(sub(b,a)),norm(sub(point,b)))>.99999){dots[dots.length-1]=roundVec(point);continue}
    }
    dots.push(roundVec(point));ds.push(d);ids.push(uid())
  }
  return {...pipe,points:dots,diameters:ds,nodeIds:ids,end:target.anchor,branchEnd:target.branch}
}

export function approach(p:Project,pipe:Pipe,samples:Vec[],target:RouteTarget,plane:Plane,snap:SnapMode,d:number,preferred?:Vec){
  if(samples.length<3||!pipe.points.length||snap==='free')return routeTo(p,pipe,target,plane,snap,d,preferred)
  // A turn has to depart from a straight stroke by several tube diameters.
  // Recursive simplification retains deliberate L/Z corners with consistent geometry.
  const tolerance=Math.max(54,d*2.25)
  const a=pipePoints(p,pipe).at(-1)!
  const chain=[a,...samples,target.at]
  function simplify(lo:number,hi:number):number[]{
    const start=chain[lo],end=chain[hi],v=sub(end,start),sq=dot(v,v)
    let best=0,index=-1
    for(let i=lo+1;i<hi;i++){
      const t=sq?clamp(dot(sub(chain[i],start),v)/sq,0,1):0
      const error=distance(chain[i],add(start,mul(v,t)))
      if(error>best){best=error;index=i}
    }
    return best>=tolerance&&index>=0?[...simplify(lo,index),index,...simplify(index,hi)]:[]
  }
  const nodes=simplify(0,chain.length-1).slice(0,14)
  let current=pipe
  for(const i of nodes){
    if(distance(current.points.at(-1)!,chain[i])<tolerance)continue
    current=routeTo(p,current,{at:chain[i]},plane,snap,d)
  }
  return routeTo(p,current,target,plane,snap,d,preferred)
}

export function nearestLink(path:Vec[],at:Vec,pipe:string,minGap=0):PipeLink|undefined{
  let closest=Infinity,result:PipeLink|undefined
  for(let i=0;i<path.length-1;i++){
    const a=path[i],v=sub(path[i+1],a),sq=dot(v,v),len=Math.sqrt(sq)
    if(len<Math.max(1,2*minGap))continue
    const margin=minGap/len
    const f=clamp(dot(sub(at,a),v)/sq,margin,1-margin)
    const dist=distance(at,add(a,mul(v,f)))
    if(dist<closest){closest=dist;result={pipe,segment:i,fraction:f}}
  }
  return result
}

export type OffsetRoute={start:number;end:number;distance:number;direction:Vec;diameter:number;layer:string}
/** Parallel transport keeps the gap through turns in different planes. Each miter
 * belongs to both offset axes. A fold or a collapsed leg has no valid offset. */
export function offsetPath(pts:Vec[],direction:Vec,gap:number):Vec[]{
  if(pts.length<2||!Number.isFinite(gap)||gap<=0)return []
  const dirs=pts.slice(1).map((b,i)=>norm(sub(b,pts[i])))
  if(dirs.some(d=>length(d)<.99))return []
  const first=dirs[0]
  let lateral=sub(direction,mul(first,dot(first,direction)))
  if(length(lateral)<1e-6)return []
  lateral=mul(norm(lateral),gap)
  const points=[roundVec(add(pts[0],lateral))]
  for(let i=1;i<dirs.length;i++){
    const prev=dirs[i-1],next=dirs[i],den=1+dot(prev,next)
    if(den<1e-4)return []
    const t=-dot(lateral,next)/den
    const corner=add(lateral,mul(prev,t))
    points.push(roundVec(add(pts[i],corner)))
    lateral=add(corner,mul(next,t))
  }
  points.push(roundVec(add(pts.at(-1)!,lateral)))
  if(dirs.some((d,i)=>dot(d,sub(points[i+1],points[i]))<.6))return []
  return points
}

export function parallelRoute(p:Project,pipe:Pipe,opt:OffsetRoute,newId:string):Pipe{
  const pts=pipePoints(p,pipe).slice(opt.start,opt.end+2)
  const points=offsetPath(pts,opt.direction,opt.distance)
  const {start,end,branchStart,branchEnd,inline,ends,fittingsAt,parallel,...copy}=pipe
  void [start,end,branchStart,branchEnd,inline,ends,fittingsAt,parallel]
  const sameSize=opt.diameter===pipe.diameter
  return {...copy,id:newId,smart:true,points,diameter:opt.diameter,dn:sameSize?pipe.dn:0,
    wallThickness:sameSize?pipe.wallThickness:undefined,wallSource:sameSize?pipe.wallSource:undefined,
    diameters:points.slice(1).map(()=>opt.diameter),nodeIds:points.map(()=>uid()),layer:opt.layer,flow:undefined}
}
