import { axisOrientation, compose, normalizeOrientation } from './orientation'
import { unconfirmInstanceSurvey } from './portEvidence'
import { type Project, type Vec, pipePoints, uid } from './model'
export function captureAssembly(p:Project,selection:string[]){
  const picked=new Set(selection),units=p.units.filter(u=>picked.has(u.id)).map(u=>structuredClone(u))
  const pipeIds=new Set(p.pipes.filter(l=>picked.has(l.id)||l.start&&l.end&&picked.has(l.start.unit)&&picked.has(l.end.unit)).map(l=>l.id))
  const pipes=p.pipes.filter(l=>pipeIds.has(l.id)).map(l=>{
    const q=structuredClone(l);q.points=pipePoints(p,l)
    if(q.start&&!picked.has(q.start.unit))delete q.start
    if(q.end&&!picked.has(q.end.unit))delete q.end
    if(q.branchStart&&!pipeIds.has(q.branchStart.pipe))delete q.branchStart
    if(q.branchEnd&&!pipeIds.has(q.branchEnd.pipe))delete q.branchEnd
    return q
  })
  return {...structuredClone(p),units,pipes,house:undefined,dimensions:p.dimensions?.filter(m=>m.a.unit&&m.b.unit&&picked.has(m.a.unit)&&picked.has(m.b.unit)),mounts:p.mounts?.filter(m=>pipeIds.has(m.pipe)),notes:[],scheme:undefined,extras:[]}
}
export function insertAssembly(target:Project,origin:Project,move:Vec,angle:number,mirror=false){
  if(mirror&&origin.units.some(u=>u.item.sku||u.item.asset))throw new Error('Для заводского или импортированного изделия выберите подтверждённое исполнение.')
  const uids=new Map(origin.units.map(u=>[u.id,uid()])),pids=new Map(origin.pipes.map(l=>[l.id,uid()]))
  const all=[...origin.units.map(u=>u.at),...origin.pipes.flatMap(p=>p.points)]
  const at=all[0]??[0,0,0]
  const c=Math.cos(angle*Math.PI/180),s=Math.sin(angle*Math.PI/180)
  const position=([x,y,z]:Vec):Vec=>{
    const dx=(x-at[0])*(mirror?-1:1),dz=z-at[2]
    return [at[0]+move[0]+c*dx+s*dz,y+move[1],at[2]+move[2]-s*dx+c*dz]
  }
  const groups=new Map<string,string>()
  for(const unit of origin.units){
    if(unit.groupId&&!groups.has(unit.groupId))groups.set(unit.groupId,uid())
    const q={...structuredClone(unit),id:uids.get(unit.id)!,at:position(unit.at),angle:angle+(mirror?-unit.angle:unit.angle),locked:false,wallLock:undefined,groupId:unit.groupId?groups.get(unit.groupId):undefined}
    q.item.ports=q.item.ports.map(pin=>unconfirmInstanceSurvey(pin))
    if(unit.orientation){
      const [x,y,z,w]=unit.orientation
      q.orientation=compose(axisOrientation([0,1,0],angle),mirror?normalizeOrientation([x,-y,-z,w]):unit.orientation)
    }
    if(mirror){
      // Reflect local connection geometry together with the item, including directional ports.
      q.item={...q.item,ports:q.item.ports.map(p=>({...p,at:[-p.at[0],p.at[1],p.at[2]],direction:[-p.direction[0],p.direction[1],p.direction[2]]})),
        zones:q.item.zones?.map(z=>({...z,at:[-z.at[0],z.at[1],z.at[2]]}))}
      if(q.item.config?.family==='group')q.item.config={...q.item.config,hand:q.item.config.hand==='right'?'left':'right'}
    }
    target.units.push(q)
  }
  for(const d of origin.dimensions??[]){
    if(!d.a.unit||!d.b.unit||!uids.has(d.a.unit)||!uids.has(d.b.unit))continue
    ;(target.dimensions??=[]).push({...structuredClone(d),id:uid(),a:{...d.a,point:position(d.a.point),unit:uids.get(d.a.unit)},b:{...d.b,point:position(d.b.point),unit:uids.get(d.b.unit)}})
  }
  for(const line of origin.pipes){
    const l=structuredClone(line),id=pids.get(l.id)!
    target.pipes.push({...l,id,points:l.points.map(position),
      parallel:l.parallel&&pids.has(l.parallel.parent)?{...l.parallel,parent:pids.get(l.parallel.parent)!,direction:position(l.parallel.direction).map((v,i)=>v-position([0,0,0])[i]) as Vec}:undefined,
      inline:l.inline?.map(part=>({...part,id:uid(),spin:mirror?-(part.spin??0):part.spin})),
      start:l.start&&uids.has(l.start.unit)?{...l.start,unit:uids.get(l.start.unit)!}:undefined,
      end:l.end&&uids.has(l.end.unit)?{...l.end,unit:uids.get(l.end.unit)!}:undefined,
      branchStart:l.branchStart&&pids.has(l.branchStart.pipe)?{...l.branchStart,pipe:pids.get(l.branchStart.pipe)!}:undefined,
      branchEnd:l.branchEnd&&pids.has(l.branchEnd.pipe)?{...l.branchEnd,pipe:pids.get(l.branchEnd.pipe)!}:undefined,
    })
  }
  for(const mount of origin.mounts??[])if(pids.has(mount.pipe)){
    target.mounts??=[];target.mounts.push({...structuredClone(mount),id:uid(),pipe:pids.get(mount.pipe)!})
  }
  if(origin.press){
    target.press??={diameters:[...origin.press.diameters],parts:[]}
    target.press.parts.push(...origin.press.parts.filter(f=>!target.press?.parts.some(q=>q.id===f.id)))
    target.press.systems=[...new Set([...target.press.systems??[],...origin.press.systems??[]])]
  }
  return [...uids.values(),...pids.values()]
}
