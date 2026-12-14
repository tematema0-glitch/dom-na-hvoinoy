import { unitPoint } from './orientation'
import {
  type Anchor, type Item, type PipeLink, type Project, type Unit, type Pipe, type Vec, type Port, type Room,
  anchorFor, diametersFor, makeSmartPipe, dimensionPoint, distance, fmt, inRoom, lerp, outline, pName, portAt, portVector, pipePoints, unitBounds,
} from './model'
import { add, axes, clamp, dot, mul, norm, snapOnPlane, sub, type Plane } from './routing'
import { portMatch } from './connections'
import { isPortTaken } from './topology'
import { lowestCeiling } from './roomShape'

export const dragType = 'application/x-brs-item'
export type PlacementLink = { target: Anchor; port: number; diameter?: number }
export type Placement = {
  unit: Unit
  caption: string
  guide?: [Vec, Vec]
  link?: PlacementLink
  branch?: PipeLink
  issue?: string
}
export type Projection = (point: Vec) => readonly [number, number, number]
export type MouseRay = { origin: Vec; direction: Vec }
export type Wall = { index: number; a: Vec; tangent: Vec; inward: Vec; length: number }
export type EditDistance = {
  key: string
  label: string
  value: number
  a: Vec
  b: Vec
  direction: Vec
}

export function wallMounted(item: Item) {
  if (item.config) return item.config.mount === 'wall'
  if (['floor-boiler','solid','salt','buffer','tank','hydro','heater','heatpump','booster'].includes(item.id)) return false
  return ['boiler','group','separator','manifold','filter','entry','electrical','cascade','exchanger','mount','hydrocombo','valve','fitting','gauge','pump'].includes(item.shape) ||
    ['exchanger', 'expansion', 'uv'].includes(item.id)
}

export function cadWalls(room: Room): Wall[] {
  const polygon = outline(room)
  const sign = polygon.reduce((sum, a, i) => {
    const b = polygon[(i + 1) % polygon.length]
    return sum + a[0]*b[1] - a[1]*b[0]
  }, 0) < 0 ? -1 : 1
  return polygon.map(([x, z], index) => {
    const [xx, zz] = polygon[(index + 1) % polygon.length]
    const tangent = norm([xx - x, 0, zz - z])
    const inward: Vec = [-tangent[2]*sign, 0, tangent[0]*sign]
    return { index, a: [x, 0, z] as Vec, tangent, inward, length: Math.hypot(xx-x, zz-z) }
  }).filter(w => w.length > .01)
}

export function rayIntersection(ray: MouseRay, origin: Vec, normal: Vec): Vec | undefined {
  const speed = dot(ray.direction, normal)
  if (Math.abs(speed) < 1e-5) return
  const t = dot(sub(origin, ray.origin), normal) / speed
  if (t >= 0) return add(ray.origin, mul(ray.direction, t))
}

export function pointOnWall(wall: Wall, along: number, height: number, inset: number): Vec {
  const p = add(add(wall.a, mul(wall.tangent, along)), mul(wall.inward, inset))
  return [p[0], height, p[2]]
}

export function wallDistance(wall: Wall, point: Vec) {
  const v = sub(point, wall.a)
  const along = clamp(dot(v, wall.tangent), 0, wall.length)
  return distance(point, pointOnWall(wall, along, point[1], 0))
}

export function nearestWall(room: Room, at: Vec) {
  return cadWalls(room).sort((a,b) => wallDistance(a,at) - wallDistance(b,at))[0]
}

// Prefer the actual mounting plane. In a corner the closest wall can be
// perpendicular to the rear of a narrow, deep appliance.
export function mountingWall(room:Room,unit:Unit) {
  const rad=unit.angle*Math.PI/180
  const forward:Vec=[Math.sin(rad),0,Math.cos(rad)]
  const walls=cadWalls(room)
  const aligned=walls.filter(w=>dot(w.inward,forward)>.99999)
  return (aligned.length?aligned:walls).sort((a,b)=>wallDistance(a,unit.at)-wallDistance(b,unit.at))[0]
}

function quantize(n: number, step: number) {
  return step > 0 ? Math.round(n / step) * step : n
}

function orientToWall(u: Unit, wall: Wall, hit: Vec, floorHeight: number, step: number): Unit {
  const [width,,depth] = u.item.size
  const along = clamp(quantize(dot(sub(hit,wall.a),wall.tangent), step), width/2, Math.max(width/2, wall.length-width/2))
  const at = pointOnWall(wall, along, Math.max(0,quantize(floorHeight,step)), depth/2)
  const angle = Math.atan2(wall.inward[0], wall.inward[2])*180/Math.PI
  return {...u, at, angle}
}

export function surfacePlacement(p: Project, unit: Unit, ray: MouseRay, step: number, wallIndex?: number, free = false, ceiling = false): Placement | undefined {
  const [width,height,depth] = unit.item.size
  const walls = cadWalls(p.room)
  const floor = rayIntersection(ray, [0,0,0], axes[1])
  const mounted = wallMounted(unit.item)
  if (!walls.length) return
  if (mounted && !free && !ceiling) {
    // Intersect the actual screen ray with each inside face. Reject the hidden
    // foreground face even when both near and far walls intersect the ray.
    const faces = walls.flatMap(w => {
      if (wallIndex !== undefined && wallIndex !== w.index) return []
      if (dot(w.inward,ray.direction) >= -.0001) return []
      const q = rayIntersection(ray, w.a, w.inward)
      if (!q) return []
      const along = dot(sub(q,w.a), w.tangent)
      if (along < -.1 || along > w.length+.1 || q[1]<0 || q[1] > p.room.height*2) return []
      return [{w,q}]
    }).sort((a,b) => distance(a.q,ray.origin)-distance(b.q,ray.origin))
    const wall = faces[0]?.w ?? ((wallIndex !== undefined && walls.find(w => w.index === wallIndex)) ||
      (floor && nearestWall(p.room,floor)) || walls[0])
    const hit = faces[0]?.q ?? floor ?? wall.a
    const elevation = faces[0] ? hit[1] - height/2 : unit.at[1] || Math.min(1200,p.room.height-height)
    const result = orientToWall(unit, wall, hit, elevation, step)
    result.at[1] = Math.min(result.at[1], Math.max(0,lowestCeiling(p.room,unitBounds(result).corners)-height))
    return {unit:result, caption:'Стена '+(wall.index+1)}
  }
  const level = ceiling ? p.room.height-height : free ? unit.at[1] : 0
  const q = rayIntersection(ray, [0,level,0], axes[1]) ??
    rayIntersection(ray, [0,0,Math.max(depth/2,unit.at[2])], axes[2]) ??
    rayIntersection(ray, [Math.max(width/2,unit.at[0]),0,0], axes[0])
  if (!q) return
  const at: Vec = [quantize(q[0],step),level,quantize(q[2],step)]
  const result = {...unit,at}
  const b = unitBounds(result)
  if(!free)for (const k of [0,2] as const) {
    const extent = k === 0 ? p.room.width : p.room.depth
    result.at[k] += Math.max(-b.lo[k],0) - Math.max(b.hi[k]-extent,0)
  }
  if (ceiling) result.at[1]=lowestCeiling(p.room,unitBounds(result).corners)-height
  return {unit:result,caption:ceiling?'Потолок':free?'Свободно':'Пол'}
}

export function closestGuide(p: Project, at: Vec, tolerance: number) {
  let best: Vec | undefined
  for (const line of p.dimensions??[]) {
    if (!line.guide || line.hidden) continue
    const a=dimensionPoint(p,line.a), b=dimensionPoint(p,line.b), tangent=norm(sub(b,a))
    if (distance(a,b)<.01) continue
    const projected=add(a,mul(tangent,dot(sub(at,a),tangent)))
    const delta=distance(projected,at)
    if(delta<tolerance){ best=projected; tolerance=delta }
  }
  return best
}

export const snapLabels={
  grid:'Координатная сетка',walls:'Стены',axes:'Оси оборудования',centers:'Центры оборудования',ports:'Патрубки',
  ends:'Торцы труб',mount:'Монтажная плоскость при перемещении',directions:'Параллельно и перпендикулярно',angles:'Углы 45°',
  guides:'Направляющие',
}
export type CadSnaps=Record<keyof typeof snapLabels,boolean>
export const defaultSnaps:CadSnaps={grid:true,walls:false,axes:false,centers:false,ports:true,ends:true,mount:false,directions:false,angles:false,guides:false}

export function routePlaneSnap(p:Project,at:Vec,plane:Plane,active:CadSnaps,step:number,tolerance:number,draft?:Pipe){
  const flatten=(q:Vec)=>sub(q,mul(plane.n,dot(sub(q,plane.origin),plane.n)))
  const choices:{at:Vec;label:string;error:number}[]=[]
  const addSnap=(pt:Vec,label:string)=>{const error=distance(pt,at);if(error<=tolerance)choices.push({at:pt,label,error})}
  if(active.walls)for(const wall of cadWalls(p.room)){
    const projectedNormal=sub(wall.inward,mul(plane.n,dot(plane.n,wall.inward))),scale=dot(projectedNormal,wall.inward)
    if(scale<1e-8)continue
    const point=sub(at,mul(projectedNormal,dot(sub(at,wall.a),wall.inward)/scale))
    const along=dot(sub(point,wall.a),wall.tangent)
    if(along>=-tolerance&&along<=wall.length+tolerance)addSnap(point,'Стена '+(wall.index+1))
  }
  if(active.axes||active.centers)for(const u of p.units){
    const center=flatten(unitPoint(u,[0,u.item.size[1]/2,0]))
    if(active.centers)addSnap(center,'Центр · '+pName(u))
    if(active.axes)for(const axis of unitBounds(u).axes??[]){
      const direction=norm(sub(axis,mul(plane.n,dot(axis,plane.n))))
      if(dot(direction,direction)>.5)addSnap(add(center,mul(direction,dot(sub(at,center),direction))),'Ось · '+pName(u))
    }
  }
  if(active.guides){
    const guide=closestGuide(p,at,tolerance)
    if(guide)addSnap(flatten(guide),'Направляющая')
  }
  if(draft&&(active.directions||active.angles)){
    const points=pipePoints(p,draft),last=points.at(-1),before=points.at(-2)
    if(last){
      const origin=flatten(last),delta=sub(at,origin),dir=before?sub(origin,flatten(before)):plane.u
      const base=Math.atan2(dot(dir,plane.v),dot(dir,plane.u)),angle=Math.atan2(dot(delta,plane.v),dot(delta,plane.u))
      const quantum=(active.angles?45:90)*Math.PI/180,heading=base+Math.round((angle-base)/quantum)*quantum
      const axis=add(mul(plane.u,Math.cos(heading)),mul(plane.v,Math.sin(heading)))
      addSnap(add(origin,mul(axis,dot(delta,axis))),active.angles?'Угол '+fmt((heading-base)*180/Math.PI)+'°':'Параллельно / перпендикулярно')
    }
  }
  const best=choices.sort((a,b)=>a.error-b.error)[0]
  if(best)return best
  return active.grid&&step?{at:snapOnPlane(at,plane,step),label:'Сетка '+step+' мм'}:{at}
}

export function alignPlacement(p:Project, placement:Placement, tolerance:number, axis?:number,active:CadSnaps=defaultSnaps):Placement {
  const unit=placement.unit
  const at=[...unit.at] as Vec
  const bounds=unitBounds(unit)
  const wall=mountingWall(p.room,unit)
  const flush=wall && wallMounted(unit.item) && Math.abs(wallDistance(wall,at)-unit.item.size[2]/2)<.1
  const movable=(k:number) => !unit.axisLocks?.[k]&&(axis===undefined || axis===k) &&
    (!flush || Math.abs(wall.inward[k])<.001) && (k!==1 || unit.at[1]>.01)
  const guide=active.guides?closestGuide(p,at,tolerance):undefined
  if(guide && guide.every((n,k)=>movable(k)||Math.abs(n-at[k])<.001)) {
    return {...placement,unit:{...unit,at:guide},caption:'Направляющая',guide:[at,guide]}
  }
  let result = placement
  for (const k of [0,1,2] as const) {
    if(!movable(k))continue
    let best=tolerance, offset=0
    for (const neighbor of p.units) {
      if(neighbor.id===unit.id)continue
      const other=unitBounds(neighbor)
      const candidates:[number,string][]=[]
      if(active.axes)candidates.push([neighbor.at[k]-unit.at[k],'Монтажная ось'])
      if(active.centers)candidates.push([(other.lo[k]+other.hi[k]-bounds.lo[k]-bounds.hi[k])/2,'Центр корпуса'])
      for(const [delta,label] of candidates){
        if(Math.abs(delta)>=best)continue
        best=Math.abs(delta)
        offset=delta
        result={...placement,caption:label+' · '+pName(neighbor),guide:[at,neighbor.at]}
      }
    }
    at[k]+=offset
  }
  return {...result,unit:{...unit,at}}
}

const isAvailable = (port:Port) => !port.status || port.status==='active'

function compatible(a:Port,b:Port) {
  if(!isAvailable(a) || !isAvailable(b) || a.diameter!==b.diameter)return false
  if(a.service && b.service && a.service!==b.service)return false
  if(a.system && b.system && a.system!==b.system)return false
  if(a.flow && a.flow!=='both' && a.flow===b.flow)return false
  if(a.threadStandard && b.threadStandard && a.threadStandard!==b.threadStandard)return false
  if(a.thread && b.thread && a.thread!==b.thread)return false
  if(a.dn && b.dn && a.dn!==b.dn)return false
  // Only a *suggested* short pipe between collinear sockets. Separate thread
  // adapters and series compatibility are checked by the normal route planner.
  const allowed=(pin:Port)=>!!pin.type && /пресс|резьб|американ|гайк/i.test(pin.type)
  return allowed(a)&&allowed(b)
}

export function socketPlacements(p:Project, unit:Unit, project:Projection, x:number,y:number,radius:number) {
  const list:{score:number;placement:Placement}[]=[]
  const sizes=diametersFor(p)
  for(const other of p.units){
    if(other.id===unit.id)continue
    other.item.ports.forEach((pin,index)=>{
      const target=anchorFor(other,index)
      const point=portAt(other,pin), [px,py,pz]=project(point)
      const score=Math.hypot(px-x,py-y)
      if(score>radius || Math.abs(pz)>1 || isPortTaken(p,target))return
      const outward=portVector(other,pin)
      unit.item.ports.forEach((incoming,port)=>{
        if(!compatible(pin,incoming))return
        const layer=p.layers.find(l=>l.id===(pin.service||incoming.service))??p.layers.find(l=>!l.locked)
        if(!layer || layer.locked) return
        // Never reinterpret a legacy nominal size as a real pipe OD. For a
        // threaded pair an adapter proposal needs explicit user confirmation.
        const threaded=[pin,incoming].every(port=>/резьб|американ|гайк/i.test(port.type??''))
        const diameter=sizes.includes(pin.diameter)?pin.diameter:threaded?sizes.find(n=>n>=pin.diameter):undefined
        if(!diameter)return
        const pipe=makeSmartPipe(layer.id,diameter)
        const matches=[pin,incoming].map(port=>portMatch(pipe,port,diameter))
        if(matches.some(m=>m.status==='blocked'))return
        const local=portVector({...unit,angle:0},incoming)
        const angle=Math.abs(outward[1])>.999?other.angle:
          (Math.atan2(-outward[0],-outward[2])-Math.atan2(local[0],local[2]))*180/Math.PI
        const aligned:Unit={...unit,at:[0,0,0],angle}
        if(dot(portVector(aligned,incoming),outward)>-.9999)return
        const end=add(point,mul(outward,150))
        aligned.at=sub(end,portAt(aligned,incoming))
        const b=unitBounds(aligned)
        if(b.lo[1]<-.1 || b.hi[1]>lowestCeiling(p.room,b.corners)+.1 ||
          !b.corners.every(c=>inRoom(p.room,c[0],c[2])))return
        const confirmation=matches.some(m=>m.status!=='direct')
        list.push({score:score+(confirmation?radius:0),placement:{unit:aligned,
          caption:'Патрубок · '+pin.name+' → '+incoming.name+' · Ø'+fmt(diameter)+(confirmation?' · проверить переходы':''),
          link:{target,port,diameter},guide:[point,end]}})
      })
    })
  }
  return list.sort((a,b)=>a.score-b.score).map(s=>s.placement)
}

export function movementDistances(p:Project,u:Unit):EditDistance[] {
  const b=unitBounds(u)
  const high=lowestCeiling(p.room,b.corners)
  const top=b.vertices?.find(v=>v[1]===b.hi[1])??add(u.at,[0,u.item.size[1],0])
  const bottom=u.orientation?b.vertices?.find(v=>v[1]===b.lo[1])??u.at:u.at
  const dims:EditDistance[]=[
    {key:'floor',label:'От пола',value:b.lo[1],a:[bottom[0],0,bottom[2]],b:bottom,direction:[0,1,0]},
    {key:'ceiling',label:'До потолка',value:high-top[1],a:[top[0],high,top[2]],b:top,direction:[0,-1,0]}
  ]
  const walls=cadWalls(p.room)
  for(const wall of walls){
    const c=b.corners.map(v=>dot(sub(v,wall.a),wall.tangent))
    if(Math.min(...c)>wall.length+.01 || Math.max(...c)<-.01)continue
    const value=Math.min(...b.corners.map(v=>dot(sub(v,wall.a),wall.inward)))
    if(value<-.01)continue
    const along=clamp(dot(sub(u.at,wall.a),wall.tangent),0,wall.length)
    const a=pointOnWall(wall,along,u.at[1]+u.item.size[1]/2,0)
    const toward=add(a,mul(wall.inward,value))
    if(![.25,.5,.75].every(f=>{ const q=lerp(a,toward,f);return inRoom(p.room,q[0],q[2]) }))continue
    dims.push({key:'wall-'+wall.index,label:'Стена '+(wall.index+1),value,a,b:toward,direction:wall.inward})
  }
  let nearest:EditDistance|undefined
  for(const other of p.units){
    if(other.id===u.id)continue
    const a=unitPoint(other,[0,other.item.size[1]/2,0])
    const center=unitPoint(u,[0,u.item.size[1]/2,0])
    const value=distance(a,center)
    if(value<.01 || nearest && nearest.value<=value)continue
    nearest={key:'neighbor',label:'Между центрами',a,b:center,direction:norm(sub(center,a)),value}
  }
  if(nearest)dims.push(nearest)
  return dims
}

export function resizedPosition(u:Unit,dim:EditDistance,value:number) {
  return add(u.at,mul(dim.direction,value-dim.value))
}

export function distanceLabel(dim: EditDistance) {
  return dim.label + ' · ' + fmt(dim.value) + ' мм'
}
