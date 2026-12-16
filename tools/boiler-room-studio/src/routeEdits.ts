import { axisOrientation, compose, conjugate, rotated, unitOrientation, yaw, type Orientation } from './orientation'
import { type Pipe, type PipeLink, type Project, type Vec, type Item, type InlinePart, anchored, dimensionPipeLink, distance, fittingNodeKey, makeSmartPipe, matchingNodeIds, pipePoints, portVector, pressSystem, resolveDimensionPoint, segmentDiameter, uid } from './model'
import { add, atDistance, defaultPlane, dot, length, mul, norm, roundVec, routeTo, sub, workplane } from './routing'
import { detachPipeEnd, pipeRelinks } from './topology'
import { planNetwork, tapCatalog } from './engineering'
import { portMatch } from './connections'
import { proposeRoute } from './routeOptions'
import { syncParallelRoutes } from './parallelLinks'
import { check } from './validation'

/** Test the insertion in a temporary copy so a crowded segment remains unchanged. */
export function inlineFromItem(p:Project,link:PipeLink,item:Item):{part?:InlinePart;reason:string}{
  const pipe=p.pipes.find(l=>l.id===link.pipe)
  if(!pipe||link.segment<0||link.segment>=pipe.points.length-1||link.fraction<=0||link.fraction>=1)
    return {reason:'Выберите прямой участок между соединениями.'}
  if(p.layers.find(l=>l.id===pipe.layer)?.locked)return {reason:'Слой трубы заблокирован.'}
  const tap=tapCatalog.includes(item.id)
  if(!tap&&item.ports.length!==2||!item.ports.length)return {reason:'Для врезки нужны два проходных патрубка или отводной прибор.'}
  const [left,right]=item.ports
  if(!tap){
    const axis=norm(sub(right.at,left.at))
    if(dot(axis,norm(left.direction))>-.999||dot(axis,norm(right.direction))<.999)
      return {reason:'Оси патрубков расходятся. Установите изделие отдельно и подведите трубы.'}
    for(const pin of [left,right]){
      const match=portMatch(pipe,pin,segmentDiameter(pipe,link.segment))
      if(match.status==='blocked'||match.kind==='reducer')return {reason:match.reason}
    }
  }
  const part:InlinePart={id:uid(),segment:link.segment,fraction:link.fraction,
    item:{...structuredClone(item),price:item.maker==='Универсальная модель'?0:item.price},
    length:tap?item.size[0]:distance(left.at,right.at),tap}
  const next={...p,pipes:p.pipes.map(l=>l===pipe?{...l,inline:[...l.inline??[],part]}:l)}
  const network=planNetwork(next)
  const previous=planNetwork(p)
  const displaced=previous.fittings.some(f=>f.mouths.some(m=>m.route===pipe.id&&m.segment===link.segment)
    &&!network.fittings.some(q=>q.id===f.id))
  if(displaced||!network.fittings.some(f=>f.id===part.id))
    return {reason:'Недостаточно места между фитингами и ответвлениями. Перенесите врезку на свободный участок.'}
  return {part,reason:''}
}

export function splitRouteAt(p:Project,pipe:Pipe,i:number,fraction:number,downstream?:number){
  if(i<0||i>=pipe.points.length-1||fraction<.005||fraction>.995)return
  const pts=pipePoints(p,pipe),len=distance(pts[i],pts[i+1])
  if(len<4)return
  const next=structuredClone(pipe),at=atDistance(pts[i],pts[i+1],len*fraction)
  const ds=pts.slice(1).map((_,j)=>segmentDiameter(pipe,j)),old=ds[i]
  if(downstream!==undefined)for(let j=i+1;j<ds.length&&ds[j]===old;j++)ds[j]=downstream
  ds.splice(i,0,downstream??old)
  if(downstream!==undefined)[ds[i],ds[i+1]]=[old,downstream]
  next.nodeIds=matchingNodeIds(pipe);next.nodeIds.splice(i+1,0,uid());next.points.splice(i+1,0,at);next.diameters=ds
  const remap=(segment:number,f:number)=>segment<i?{segment,fraction:f}:segment>i?{segment:segment+1,fraction:f}:f<=fraction?{segment:i,fraction:f/fraction}:{segment:i+1,fraction:(f-fraction)/(1-fraction)}
  for(const a of next.inline??[])Object.assign(a,remap(a.segment,a.fraction))
  if(next.fittingsAt)next.fittingsAt=Object.fromEntries(Object.entries(next.fittingsAt).map(([k,v])=>[/^node:[0-9]+$/.test(k)?'node:'+matchingNodeIds(pipe)[Number(k.slice(5))]:k,v]))
  pipeRelinks(p,pipe,next,old=>({...old,...remap(old.segment,old.fraction)}))
  return next
}

export function resizeRun(p:Project,pipe:Pipe,segment:number,size:number):Pipe|undefined{
  if(pipe.parallel||!Number.isFinite(size)||size<.6)return
  const points=pipePoints(p,pipe),a=points[segment],b=points[segment+1]
  if(!a||!b||distance(a,b)<.6)return
  if(segment+1===points.length-1&&(pipe.end||pipe.branchEnd)){
    if(segment===0&&(pipe.start||pipe.branchStart))return
    points[segment]=atDistance(b,a,size)
  }else points[segment+1]=atDistance(a,b,size)
  if(points.slice(1).some((q,i)=>distance(q,points[i])<.6))return
  return {...pipe,points}
}

export function deleteRun(p:Project,pipe:Pipe,segment:number):string|undefined{
  if(segment<0||segment>=pipe.points.length-1||pipe.points.length<3)return 'Для удаления последнего участка удалите трубопровод.'
  if(pipe.parallel||p.pipes.some(l=>l.parallel?.parent===pipe.id)||p.mounts?.some(m=>m.pipe===pipe.id))
    return 'Перед удалением отсоедините параллельные трубы и опоры.'
  if(pipe.inline?.some(f=>f.segment===segment)||p.pipes.some(l=>[l.branchStart,l.branchEnd].some(b=>b?.pipe===pipe.id&&b.segment===segment)))
    return 'Сначала отсоедините арматуру и подключения этого участка.'
  const pts=pipePoints(p,pipe),ids=matchingNodeIds(pipe),ds=pts.slice(1).map((_,i)=>segmentDiameter(pipe,i))
  const leftSize=segment+1,rightStart=segment+1
  const hasLeft=leftSize>=2,hasRight=pts.length-rightStart>=2,rightId=hasLeft?uid():pipe.id
  const left:Pipe={...pipe,points:pts.slice(0,leftSize),diameters:ds.slice(0,segment),nodeIds:ids.slice(0,leftSize),
    end:undefined,branchEnd:undefined,ends:pipe.ends?[pipe.ends[0],'none']:undefined}
  const right:Pipe={...pipe,id:rightId,points:pts.slice(rightStart),diameters:ds.slice(rightStart),nodeIds:ids.slice(rightStart),
    start:undefined,branchStart:undefined,ends:pipe.ends?['none',pipe.ends[1]]:undefined}
  left.inline=pipe.inline?.filter(f=>f.segment<segment)
  right.inline=pipe.inline?.filter(f=>f.segment>segment).map(f=>({...f,segment:f.segment-rightStart}))
  if(pipe.fittingsAt){
    left.fittingsAt={};right.fittingsAt={}
    for(let i=1;i<pts.length-1;i++){
      if(i===segment||i===segment+1)continue
      const fit=pipe.fittingsAt[fittingNodeKey(pipe,i)]
      if(fit)(i<segment?left:right).fittingsAt!['node:'+ids[i]]=fit
    }
    for(const key of ['start','branchStart','end','branchEnd'] as const){
      const value=pipe.fittingsAt[key]
      if(value)(key==='start'||key==='branchStart'?left:right).fittingsAt![key]=value
    }
  }
  // Resolve the old physical point before replacing either half of the pipe.
  for(const dim of p.dimensions??[])for(const r of [dim.a,dim.b]){
    if(r.pipe?.pipe!==pipe.id)continue
    const link=dimensionPipeLink(pipe,r.pipe)
    const point=link&&resolveDimensionPoint(p,r)
    if(!link||!point)continue
    const nodes:[string,string]=[ids[link.segment],ids[link.segment+1]]
    r.point=point
    // Keep the removed node pair as an unresolved reference, not a free dimension.
    r.pipe={...r.pipe,...link,nodes}
    if(link.segment>segment)r.pipe={...r.pipe,pipe:rightId,segment:link.segment-rightStart}
  }
  const index=p.pipes.findIndex(l=>l.id===pipe.id)
  p.pipes.splice(index,1,...[...(hasLeft?[left]:[]),...(hasRight?[right]:[])])
  for(const l of p.pipes)for(const key of ['branchStart','branchEnd'] as const){
    const old=l[key]
    if(old?.pipe===pipe.id&&old.segment>segment)l[key]={...old,pipe:rightId,segment:old.segment-rightStart}
  }
}
export function setRoutePoints(p:Project,pipe:Pipe,points:Vec[]):Pipe|undefined{
  const original=pipePoints(p,pipe)
  if(pipe.parallel||points.length!==original.length||points.some(q=>q.some(v=>!Number.isFinite(v))))return
  const last=points.length-1
  if((pipe.start||pipe.branchStart)&&distance(points[0],original[0])>1e-6)return
  if((pipe.end||pipe.branchEnd)&&distance(points[last],original[last])>1e-6)return
  if(points.slice(1).some((pt,j)=>distance(pt,points[j])<.6))return
  return {...pipe,points}
}

export function shiftRunRange(p:Project,pipe:Pipe,first:number,last:number,offset:Vec):Pipe|undefined{
  if(!Number.isInteger(first)||!Number.isInteger(last)||first<0||last<first||last>=pipe.points.length-1)return
  if(first===0&&(pipe.start||pipe.branchStart)||last===pipe.points.length-2&&(pipe.end||pipe.branchEnd))return
  const points=pipePoints(p,pipe).map((pt,i)=>i>=first&&i<=last+1?add(pt,offset):pt)
  return setRoutePoints(p,pipe,points)
}

export function shiftRun(p:Project,pipe:Pipe,i:number,offset:Vec):Pipe|undefined{
  return shiftRunRange(p,pipe,i,i,offset)
}

export function adjustSlope(p:Project,pipe:Pipe,i:number,perMille:number):Pipe|undefined{
  if(pipe.parallel||i<0||i>=pipe.points.length-1)return
  const points=pipePoints(p,pipe)
  const a=points[i],b=points[i+1]
  const run=Math.hypot(b[0]-a[0],b[2]-a[2])
  if(run<.1)return
  const fixedEnd=i===points.length-2&&(pipe.end||pipe.branchEnd)
  if(fixedEnd&&i===0&&(pipe.start||pipe.branchStart))return
  const delta=perMille*run/1000
  if(fixedEnd)points[i]=[a[0],b[1]-delta,a[2]]
  else points[i+1]=[b[0],a[1]+delta,b[2]]
  return {...pipe,points}
}

/** Preserve attached tees, dependent routes, and explicitly configured joints. */
export function reroute(p:Project,pipe:Pipe):{pipe?:Pipe;reason:string}{
  const bound=p.pipes.some(t=>[t.branchStart,t.branchEnd].some(b=>b?.pipe===pipe.id))
  if(pipe.parallel||pipe.inline?.length||bound||Object.keys(pipe.fittingsAt??{}).some(k=>k.startsWith('node:'))||
    pipe.diameters?.some(d=>d!==segmentDiameter(pipe,0)))
    return {reason:'На трассе есть зависимые участки, арматура или переходы. Измените свободный участок отдельно.'}
  const points=pipePoints(p,pipe)
  const prefix:Pipe={...pipe,points:points.slice(0,1),nodeIds:matchingNodeIds(pipe).slice(0,1),diameters:[],end:undefined,branchEnd:undefined}
  return proposeRoute(p,prefix,{...pipe,points},defaultPlane,segmentDiameter(pipe,0))
}

export function bypassRun(p:Project,pipe:Pipe,i:number,direction:Vec,gap:number,margin:number){
  const points=pipePoints(p,pipe),a=points[i],b=points[i+1]
  if(pipe.parallel||!a||!b||gap<1||margin<1||distance(a,b)<=2*margin)return
  const axis=norm(sub(b,a))
  if(Math.abs(dot(axis,direction))>.001)return
  const occupied=pipe.inline?.some(part=>part.segment===i)||p.pipes.some(other=>
    [other.branchStart,other.branchEnd].some(link=>link?.pipe===pipe.id&&link.segment===i))
  if(occupied)return
  const before=atDistance(a,b,margin),after=atDistance(b,a,margin),step=mul(direction,gap)
  const path=[before,add(before,step),add(after,step),after]
  const ids=matchingNodeIds(pipe)
  const diameters=points.slice(1).map((_,k)=>segmentDiameter(pipe,k))
  diameters.splice(i,0,...path.map(()=>diameters[i]))
  points.splice(i+1,0,...path)
  const updated={...structuredClone(pipe),points,nodeIds:[...ids],diameters}
  if(pipe.fittingsAt)updated.fittingsAt=Object.fromEntries(Object.entries(pipe.fittingsAt).map(([k,v])=>
    [/^node:[0-9]+$/.test(k)?'node:'+ids[Number(k.slice(5))]:k,v]))
  updated.nodeIds.splice(i+1,0,...path.map(()=>uid()))
  for(const part of updated.inline??[])if(part.segment>i)part.segment+=path.length
  const run=distance(a,b)
  pipeRelinks(p,pipe,updated,link=>{
    if(link.segment<i)return link
    if(link.segment>i)return {...link,segment:link.segment+path.length}
    // Keep the axial station; the middle of the detour moves by the specified offset.
    const position=Math.max(0,Math.min(run,run*link.fraction))
    return position<=margin?{...link,fraction:position/margin}
      :position>=run-margin?{...link,segment:i+4,fraction:(position-run+margin)/margin}
      :{...link,segment:i+2,fraction:(position-margin)/(run-2*margin)}
  })
  return updated
}

/** Slide an existing elbow train instead of inserting a pair of very short
 * elbows at the moved nozzle. An axial component only changes the length
 * of the current run. Pass the transverse component to the next elbow.
 * Never propagate through an occupied run or the opposite terminal. */
function slideElbows(p:Project,next:Project,pipe:Pipe,moved:string[]){
  const original=pipePoints(p,pipe),points=pipePoints(next,pipe)
  const n=points.length
  if(n<2||pipe.parallel)return
  const occupied=(segment:number)=>pipe.inline?.some(f=>f.segment===segment)||
    p.pipes.some(t=>[t.branchStart,t.branchEnd].some(b=>b?.pipe===pipe.id&&b.segment===segment))
  const atStart=!!pipe.start&&moved.includes(pipe.start.unit),atEnd=!!pipe.end&&moved.includes(pipe.end.unit)
  if(atStart&&atEnd&&distance(sub(points[0],original[0]),sub(points[n-1],original[n-1]))<.001&&
     !p.pipes.some(t=>t.branchStart?.pipe===pipe.id||t.branchEnd?.pipe===pipe.id)){
    const shift=sub(points[0],original[0])
    for(let i=1;i<n-1;i++)points[i]=add(original[i],shift)
  }else{
    const dir=atStart?1:-1
    let i=atStart?0:n-1
    let shift=sub(points[i],original[i])
    while(length(shift)>.001){
      const j=i+dir
      if(j<0||j>=n||occupied(Math.min(i,j)))return
      const axis=norm(sub(original[j],original[i]))
      shift=sub(shift,mul(axis,dot(axis,shift)))
      if(length(shift)<.001)break
      if(j===0||j===n-1)return
      points[j]=add(original[j],shift)
      i=j
    }
  }
  for(let i=1;i<n;i++){
    const before=norm(sub(original[i],original[i-1])),after=sub(points[i],points[i-1])
    if(dot(before,after)<.6||dot(before,norm(after))<.99999)return
  }
  for(const [a,i,j] of [[pipe.start,0,1],[pipe.end,n-1,n-2]] as const){
    const pin=anchored(next,a)
    if(pin&&dot(portVector(pin.u,pin.pin),norm(sub(points[j],points[i])))<.9999)return
  }
  return {...pipe,points}
}

export function moveEquipment(p:Project,units:string[],a:{id:string;at:Vec;angle:number;orientation?:Orientation},detach:boolean,preview=false){
    const current=p.units.find(u=>u.id===a.id)
    if(!current)return p
    const ids=units,angle=a.angle-current.angle
    const turn=a.orientation?compose(a.orientation,conjugate(unitOrientation(current))):axisOrientation([0,1,0],angle)
    const next={...p,units:p.units.map(u=>{
      if(!ids.includes(u.id))return u
      const offset=u.at.map((n,i)=>n-current.at[i]) as Vec
      const relative=a.orientation?rotated(offset,turn):offset
      const at=relative.map((n,i)=>n+a.at[i]) as Vec
      const orientation=a.orientation||u.orientation?compose(turn,unitOrientation(u)):undefined
      return {...u,at,orientation,angle:orientation?yaw(orientation):u.angle+angle}
    })}
    next.pipes=p.pipes.map(l=>{
      if(![l.start?.unit,l.end?.unit].some(id=>id&&ids.includes(id)))return l
      const movedEnds=(['start','end'] as const).filter(edge=>{
        const anchor=l[edge]
        if(!anchor||!ids.includes(anchor.unit))return false
        const before=anchored(p,anchor),after=anchored(next,anchor)
        return !before||!after||distance(before.at,after.at)>1e-6||distance(portVector(before.u,before.pin),portVector(after.u,after.pin))>1e-6
      })
      if(!movedEnds.length)return l
      const q=structuredClone(l)
      if(!detach&&q.smart&&!q.manual){
        const slide=slideElbows(p,next,q,ids)
        if(slide)return slide
        if(!preview&&q.points.length===2&&(q.start||q.end)){
          const proposal=reroute(next,q)
          if(proposal.pipe)return proposal.pipe
        }
      }
      for(const edge of movedEnds){
        const anchor=q[edge]
        if(!anchor||!ids.includes(anchor.unit))continue
        if(detach){detachPipeEnd(p,q,edge);continue}
        if(!q.smart||q.manual)continue
        const first=edge==='start',existing=pipePoints(p,l)
        const segment=first?0:q.points.length-2
        const referenced=q.inline?.some(f=>f.segment===segment)||p.pipes.some(t=>[t.branchStart,t.branchEnd].some(b=>b?.pipe===q.id&&b.segment===segment))
        const pin=anchored(next,anchor)
        if(!pin||referenced||q.points.length<3)continue
        const pt=first?existing[1]:existing.at(-2)!
        const d=segmentDiameter(q,segment),st=makeSmartPipe(q.layer,d,pressSystem(q))
        st.points=[pin.at];st.start=anchor
        const build=routeTo(next,st,{at:pt},workplane(next,defaultPlane),'ortho',d)
        const extra=build.points.length-2
        if(extra<0)continue
        const oldDs=q.points.slice(1).map((_,i)=>segmentDiameter(q,i)),pointIds=matchingNodeIds(q),newIds=matchingNodeIds(build)
        if(q.fittingsAt)q.fittingsAt=Object.fromEntries(Object.entries(q.fittingsAt).map(([key,v])=>[/^node:[0-9]+$/.test(key)?'node:'+pointIds[+key.slice(5)]:key,v]))
        if(first){
          q.points.splice(0,2,...build.points);q.diameters=[...build.diameters!,...oldDs.slice(1)]
          q.inline?.forEach(x=>x.segment+=extra)
          q.nodeIds=[pointIds[0],...newIds.slice(1,-1),...pointIds.slice(1)]
        }else{
          q.points.splice(-2,2,...[...build.points].reverse());q.diameters=[...oldDs.slice(0,-1),...[...build.diameters!].reverse()];q.nodeIds=[...pointIds.slice(0,-1),...newIds.slice(1,-1).reverse(),pointIds.at(-1)!]
        }
      }
      return q
    })
    // A branch on an unchanged segment retains the same physical point
    // even if the adjusted terminal added indices before it.
    const routeById=new Map(next.pipes.map(l=>[l.id,l]))
    next.pipes=next.pipes.map(l=>{
      let changed=l
      for(const edge of ['branchStart','branchEnd'] as const){
        const b=l[edge]
        if(!b)continue
        const old=p.pipes.find(q=>q.id===b.pipe),updated=routeById.get(b.pipe)
        if(!old||!updated||old===updated)continue
        const nodeIds=matchingNodeIds(old),ids=matchingNodeIds(updated)
        const idx=ids.findIndex((id,i)=>i<ids.length-1&&id===nodeIds[b.segment]&&ids[i+1]===nodeIds[b.segment+1])
        if(idx>=0&&idx!==b.segment)changed={...changed,[edge]:{...b,segment:idx}}
      }
      return changed
    })
    if(next.pipes.some(l=>l.parallel)){
      // The caller still owns the original objects, including untouched companions.
      next.pipes=next.pipes.map(l=>l.parallel?structuredClone(l):l)
      syncParallelRoutes(next)
    }
    if(!detach&&!preview){
      // Check the whole moved assembly before replacing any more runs.
      // Branches, mixed diameters and inserted parts guard against global reroutes.
      const affected=next.pipes.filter((l,i)=>l!==p.pipes[i]&&l.smart&&!l.parallel&&p.pipes[i].points.length>2)
      const conflicts=affected.length?check(next,undefined,false):[]
      for(const line of affected){
        if(!conflicts.some(w=>w.kind!=='service'&&w.kind!=='unverified'&&(w.id===line.id||w.other===line.id)))continue
        const rebuilt=reroute(next,line)
        if(rebuilt.pipe){
          next.pipes[next.pipes.indexOf(line)]=rebuilt.pipe
          syncParallelRoutes(next)
        }
      }
    }
    return next
}
