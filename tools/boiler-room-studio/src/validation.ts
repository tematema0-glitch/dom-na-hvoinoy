import { sameOrientation, unitOrientation, unitPoint } from './orientation'
import {lowestCeiling,pipeOutsideShell} from './roomShape'
import {outOfSync} from './parallelLinks'
import { type Point, type Project, type Unit, type Vec, anchored, distance, inRoom, lerp, outline, pName, portVector, unitBounds } from './model'
import { type Network, fittingLines, planNetwork, type Issue } from './engineering'
import { buildTopology } from './topology'
import { add, between, clamp, dot, length, mul, norm, sub } from './routing'
type Box=ReturnType<typeof unitBounds>
export type Warning={id:string;text:string;kind:Issue['kind']|'collision'|'service'|'tool'|'unverified';at?:Vec;other?:string}
function overlap(a:Box,b:Box){
  if(!a.lo.every((n,i)=>n<b.hi[i]-1&&a.hi[i]>b.lo[i]+1))return false
  const ax=boxAxes(a),bx=boxAxes(b)
  const axes=[...ax,...bx,...ax.flatMap(u=>bx.map(v=>[
    u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]
  ] as Vec)).filter(v=>length(v)>1e-7).map(norm)]
  const av=boxVertices(a),bv=boxVertices(b)
  return axes.every(axis=>{
    const u=av.map(v=>dot(v,axis)),v=bv.map(v=>dot(v,axis))
    return Math.min(...u)<Math.max(...v)-1&&Math.min(...v)<Math.max(...u)-1
  })
}
function boxAxes(box:Box):Vec[]{
  if(box.axes)return box.axes
  const ps=box.corners
  return ps.length>=4?[norm(sub(ps[1],ps[0])),[0,1,0],norm(sub(ps[3],ps[0]))]:[[1,0,0],[0,1,0],[0,0,1]]
}
function boxVertices(box:Box):Vec[]{
  return box.vertices??[...box.corners,...box.corners.map(([x,,z]):Vec=>[x,box.hi[1],z])]
}
function bounds(points:Vec[]):Box {
  const lo=points[0].map((_,i)=>Math.min(...points.map(pt=>pt[i]))) as Vec
  const hi=points[0].map((_,i)=>Math.max(...points.map(pt=>pt[i]))) as Vec
  return {lo,hi,corners:points}
}
function touches(a:Vec,b:Vec,lo:Vec,hi:Vec){
  let min=0,max=1
  for(let i=0;i<3;i++){
    const d=b[i]-a[i]
    if(Math.abs(d)<.0001){if(a[i]<=lo[i]||a[i]>=hi[i])return false;continue}
    const p=(lo[i]-a[i])/d,q=(hi[i]-a[i])/d
    min=Math.max(min,Math.min(p,q));max=Math.min(max,Math.max(p,q))
    if(min>=max)return false
  }
  return true
}
export function segmentBox(a:Vec,b:Vec,box:Box,radius:number){
  const axes=boxAxes(box)
  const local=(v:Vec):Vec=>axes.map(axis=>dot(v,axis)) as Vec
  const sample=boxVertices(box).map(local)
  const min=axes.map((_,i)=>Math.min(...sample.map(v=>v[i]))-radius) as Vec
  const max=axes.map((_,i)=>Math.max(...sample.map(v=>v[i]))+radius) as Vec
  return touches(local(a),local(b),min,max)
}
export function segmentDistance(p:Vec,q:Vec,r:Vec,s:Vec){
  const a=sub(q,p),b=sub(s,r),w=sub(p,r)
  const aa=dot(a,a),bb=dot(b,b),ab=dot(a,b),aw=dot(a,w),bw=dot(b,w),den=aa*bb-ab*ab
  const proj=(v:number)=>clamp(v,0,1)
  let x=den>1e-8?proj((ab*bw-bb*aw)/den):0
  let y=bb?proj((ab*x+bw)/bb):0
  x=aa?proj((ab*y-aw)/aa):0
  y=bb?proj((ab*x+bw)/bb):0
  return distance(lerp(p,q,x),lerp(r,s,y))
}
function wallBounds(a:Point,b:Point,thick:number,maxH:number,bottom=0,shift=0){
  const d=norm([b[0]-a[0],0,b[1]-a[1]])
  const normal:Vec=[-d[2],0,d[0]]
  const A:Vec=[a[0],bottom,a[1]],B:Vec=[b[0],bottom,b[1]]
  const corners=[add(A,mul(normal,shift-thick/2)),add(B,mul(normal,shift-thick/2)),add(B,mul(normal,shift+thick/2)),add(A,mul(normal,shift+thick/2))]
  const box=bounds(corners);box.hi[1]=maxH;box.corners=corners
  return box
}
export function serviceBounds(u:Unit){
  const result:{id:string;box:Box;label:string;kind:'service'|'tool'}[]=[]
  if(u.item.clearance)result.push({id:'standard',box:unitBounds(u,u.item.clearance),label:'Зона обслуживания',kind:'service'})
  for(const z of u.item.zones??[]){
    const v=unitPoint(u,z.at)
    const proxy={...u,item:{...u.item,size:z.size},at:v}
    result.push({id:z.id,box:unitBounds(proxy),label:z.label,kind:z.kind})
  }
  return result
}
export function volumes(p:Project){
  const poly=outline(p.room)
  const winding=Math.sign(poly.reduce((sum,[x,z],i)=>sum+x*poly[(i+1)%poly.length][1]-z*poly[(i+1)%poly.length][0],0))||1
  const interior=p.room.partitions.map((k,i)=>({id:k.id,name:(k.kind==='column'?'Колонна ':k.kind==='beam'?'Балка ':k.kind==='step'?'Ступень ':'Перегородка ')+(i+1),box:wallBounds(k.from,k.to,k.thickness,(k.bottom??0)+(k.height??p.room.height),k.bottom??0)}))
  const doors=p.room.openings.filter(o=>o.type==='Дверь').flatMap(o=>{
    const a=poly[o.wall],b=poly[(o.wall+1)%poly.length]
    if(!a||!b)return []
    const len=Math.hypot(b[0]-a[0],b[1]-a[1])
    if(!len)return []
    const r=(d:number):Point=>[a[0]+(b[0]-a[0])*d/len,a[1]+(b[1]-a[1])*d/len]
    const shift=(o.swing??'').startsWith('Наружу')?-.5:.5
    return [{id:o.id,name:'Ход двери',box:wallBounds(r(o.offset),r(o.offset+o.width),o.width,o.sill+o.height,o.sill,o.width*shift*winding)}]
  })
  return [...interior,...doors]
}
type PhysicalSegment={id:string;route:string;a:Vec;b:Vec;r:number;name:string;kind:'tube'|'fitting';touchRoute?:string[];part?:string;box?:Box}
export function check(p:Project, network:Network=planNetwork(p),includeOpen=true):Warning[]{
  const warnings:Warning[]=network.issues.filter(w=>includeOpen||w.kind!=='open').map(w=>({...w}))
  const say=(id:string,text:string,kind:Warning['kind'],at?:Vec,other?:string)=>warnings.push({id,text,kind,at,other})
  const ids=new Set<string>()
  for(const el of [...p.units,...p.pipes]){
    if(ids.has(el.id))say(el.id,'Повторяется идентификатор элемента. Проверьте связи проекта','compatibility')
    ids.add(el.id)
  }
  const units=p.units.map(u=>({u,b:unitBounds(u)}))
  const structures=volumes(p)
  for(const [i,{u,b}] of units.entries()){
    const name=pName(u)
    if(b.lo[1]<-.01||b.hi[1]>lowestCeiling(p.room,b.corners)+.01||!b.corners.every(v=>inRoom(p.room,v[0],v[2])))say(u.id,`${name} выходит за пределы помещения`,'collision',u.at)
    for(const {u:v,b:c} of units.slice(i+1))if(overlap(b,c))say(u.id,u.item.id===v.item.id&&distance(u.at,v.at)<.1&&sameOrientation(unitOrientation(u),unitOrientation(v))?`Дубликат «${name}» в одной точке`:`«${name}» пересекает «${pName(v)}»`,'collision',u.at,v.id)
    for(const q of structures)if(overlap(b,q.box))say(u.id,`«${name}» пересекает: ${q.name}`,'collision',u.at,q.id)
    for(const zone of serviceBounds(u))for(const {u:v,b:c} of units){
      if(u!==v&&overlap(zone.box,c)&&!overlap(b,c))say(u.id,`${zone.label} «${name}» перекрыта «${pName(v)}»`,zone.kind,u.at,v.id)
    }
  }
  const lines:PhysicalSegment[]=[]
  const toolChecks:Array<()=>void>=[]
  for(const plan of network.routes.values()){
    if(plan.pipe.sketch)continue
    if (outOfSync(p,plan.pipe)) say(plan.pipe.id,'Не удалось сохранить межосевое расстояние. Проверьте закреплённые концы и отводы.','geometry',plan.points[0])
    const l=plan.pipe,name=l.label??p.layers.find(x=>x.id===l.layer)?.name??l.name
    for(const s of plan.spans)lines.push({id:l.id,route:l.id,a:s.a,b:s.b,r:s.diameter/2+(l.insulation??0),name,kind:'tube'})
    for(const f of plan.fittings){
      const touchRoute=f.mouths.map(m=>m.route??f.route)
      if(f.provisional&&includeOpen)say(l.id,`Нет подтверждённых монтажных размеров · ${f.name}`,'unverified',f.at)
      for(const leg of fittingLines(f))lines.push({id:l.id,route:l.id,...leg,name:f.name,kind:'fitting',touchRoute,part:f.id})
      const clear=f.spec?.clearance
      if(clear&&clear>0)toolChecks.push(()=>{
        const solid=units.find(({b})=>f.at.every((n,i)=>n>=b.lo[i]-clear&&n<=b.hi[i]+clear))
        const neighbor=lines.find(x=>!touchRoute.includes(x.route)&&segmentDistance(x.a,x.b,f.at,f.at)<clear+x.r)
        if(solid||neighbor)say(l.id,`Нет пространства для монтажного инструмента · ${f.name}`,'tool',f.at,solid?.u.id??neighbor?.id)
      })
      if(f.spec?.minStraight)for(const m of f.mouths){
        const matched=network.routes.get(m.route??'')?.spans.find(s=>s.segment===m.segment&&(distance(s.a,m.at)<.1||distance(s.b,m.at)<.1))
        if(matched&&matched.length<f.spec.minStraight)say(l.id,`Прямой участок меньше требования изделия · ${f.name}`,'geometry',m.at)
      }
    }
  }
  // Resolve tool access against the complete network, independent of pipe creation order.
  toolChecks.forEach(run=>run())
  const service=units.flatMap(({u})=>serviceBounds(u).filter(z=>z.id!=='standard').map(z=>({u,z})))
  const routes=network.routes
  for(const line of lines){
    const route=routes.get(line.route)!,l=route.pipe
    const allowed=(at:Vec)=>p.penetrations?.some(h=>distance(at,h.at)<Math.max(h.diameter/2,h.length/2)&&line.r<h.diameter/2)
    if(pipeOutsideShell(p.room,line.a,line.b,line.r,allowed)){
      say(line.id,`${line.name} выходит за пределы помещения`,'collision',line.a)
    }
    for(const {u,z} of service)if(segmentBox(line.a,line.b,z.box,line.r))
      say(line.id,`${line.name} перекрывает «${z.label}» у «${pName(u)}»`,z.kind,lerp(line.a,line.b,.5),u.id)
    for(const o of structures)if(segmentBox(line.a,line.b,o.box,line.r)&&!p.penetrations?.some(h=>{
      return line.r<h.diameter/2&&segmentDistance(line.a,line.b,h.at,h.at)<h.diameter/2-line.r&&h.at.every((n,i)=>n>=o.box.lo[i]-1&&n<=o.box.hi[i]+1)
    }))say(line.id,`${line.name} пересекает: ${o.name}`,'collision',lerp(line.a,line.b,.5),o.id)
    for(const {u,b} of units){
      // The recess belongs to this terminal, and only its coaxial lead can use it.
      const recessed=[l.start,l.end].some(anchor=>{
        if(anchor?.unit!==u.id)return false
        const terminal=anchored(p,anchor),recess=terminal?.pin.recess
        if(!terminal||!recess||line.r>recess.radius)return false
        const axis=portVector(u,terminal.pin), offsets=[line.a,line.b].map(at=>sub(at,terminal.at))
        if(!offsets.every(offset=>length(sub(offset,mul(axis,dot(offset,axis))))<.5))return false
        const start=Math.min(...offsets.map(offset=>dot(offset,axis)))
        return start>=-(terminal.pin.insertion??0)-.5&&start<=recess.length+line.r
      })
      if(recessed)continue
      const tailStart=l.start?.unit===u.id&&distance(line.a,route.points[0])<.5
      const tailEnd=l.end?.unit===u.id&&(distance(line.b,route.points.at(-1)!)<.5||distance(line.a,route.points.at(-1)!)<.5)
      const tail=tailStart||tailEnd
      const trim=tail?Math.min(.5,(line.r+8)/Math.max(1,distance(line.a,line.b))):0
      const a=tailStart||tailEnd&&distance(line.a,route.points.at(-1)!)<.5?lerp(line.a,line.b,trim):line.a
      const c=tailEnd&&distance(line.b,route.points.at(-1)!)<.5?lerp(line.b,line.a,trim):line.b
      if(segmentBox(a,c,b,line.r-1))say(line.id,`${line.name} пересекает «${pName(u)}»`,'collision',lerp(a,c,.5),u.id)
    }
  }
  const broad=lines.map(q=>({...q,min:Math.min(q.a[0],q.b[0])-q.r,max:Math.max(q.a[0],q.b[0])+q.r})).sort((a,b)=>a.min-b.min)
  for(let i=0;i<broad.length;i++)for(let j=i+1;j<broad.length&&broad[j].min<broad[i].max;j++){
    const a=broad[i],b=broad[j]
    if(a.part&&a.part===b.part)continue
    const near=Math.min(distance(a.a,b.a),distance(a.a,b.b),distance(a.b,b.a),distance(a.b,b.b))
    if(near<.3&&(a.route===b.route||a.touchRoute?.includes(b.route)||b.touchRoute?.includes(a.route)))continue
    if(a.route===b.route&&(a.kind==='fitting'&&near<a.r*2||b.kind==='fitting'&&near<b.r*2))continue
    if(segmentDistance(a.a,a.b,b.a,b.b)<a.r+b.r-2)say(a.id,`${a.name} · физическое пересечение с «${b.name}»`,'collision',lerp(a.a,a.b,.5),b.id)
  }
  if(includeOpen){
    const graph=buildTopology(p,network)
    for(const node of graph.nodes.values())if(node.kind==='equipment'){
      for(const id of node.ports){
        const port=graph.ports.get(id)!
        if(port.status==='free')say(node.id,`${node.name} · свободен патрубок «${port.label}»`,'open',port.at)
      }
    }
  }
  return warnings.filter((w,i)=>warnings.findIndex(v=>v.id===w.id&&v.kind===w.kind&&v.text===w.text&&v.other===w.other)===i)
}
export function physicalFingerprint(w:Warning){
  return w.kind+':'+[w.id,w.other].filter(Boolean).sort().join('/')+':'+w.text
}
