import { type Point } from './model'
import { type Circuit, type Collector, type HouseLevel, type HouseRoom, area, box2, circuitInRoom, edges } from './house'
import { atCurve, circuitTrace, roomClearance } from './floorHeat'

export type Interval=[number,number]
export type Bounds=ReturnType<typeof box2>
type BufferedEdge={a:Point;b:Point;radius:number}
const tolerance=.00001
const rotate=(angle:number)=>([x,z]:Point):Point=>[x*Math.cos(angle)-z*Math.sin(angle),x*Math.sin(angle)+z*Math.cos(angle)]
export function floorFrame(angle:number){
  const rad=angle*Math.PI/180
  return {local:rotate(-rad),world:rotate(rad)}
}
function scan(poly:Point[],z:number){
  const hits:number[]=[]
  for(let i=0;i<poly.length;i++){
    const [a,b]=[poly[i],poly[(i+1)%poly.length]]
    if((a[1]>z)===(b[1]>z))continue
    hits.push(a[0]+(b[0]-a[0])*(z-a[1])/(b[1]-a[1]))
  }
  hits.sort((a,b)=>a-b)
  const spans:Interval[]=[]
  for(let i=1;i<hits.length;i+=2)if(hits[i]-hits[i-1]>tolerance)spans.push([hits[i-1],hits[i]])
  return spans
}
function capsule({a,b,radius:r}:BufferedEdge,z:number):Interval|undefined{
  if(z<Math.min(a[1],b[1])-r||z>Math.max(a[1],b[1])+r)return
  let left=Infinity,right=-Infinity
  for(const [x,y] of [a,b]){
    const h=r*r-(z-y)**2
    if(h<0)continue
    const d=Math.sqrt(h)
    left=Math.min(left,x-d);right=Math.max(right,x+d)
  }
  const dx=b[0]-a[0],dz=b[1]-a[1],len=Math.hypot(dx,dz)
  if(len>tolerance){
    const nx=-r*dz/len,nz=r*dx/len
    const poly:Point[]=[[a[0]+nx,a[1]+nz],[b[0]+nx,b[1]+nz],[b[0]-nx,b[1]-nz],[a[0]-nx,a[1]-nz]]
    for(const [l,h] of scan(poly,z)){left=Math.min(left,l);right=Math.max(right,h)}
  }
  if(right-left>tolerance)return [left,right]
}
export function intersectRanges(a:Interval[],b:Interval[]){
  const out:Interval[]=[]
  for(const [l,r] of a)for(const [u,v] of b){
    const lo=Math.max(l,u),hi=Math.min(r,v)
    if(hi-lo>tolerance)out.push([lo,hi])
  }
  return out
}
function merge(ranges:Interval[]){
  const result:Interval[]=[]
  for(const [lo,hi] of ranges.sort((a,b)=>a[0]-b[0])){
    const last=result.at(-1)
    if(last&&last[1]>=lo-tolerance)last[1]=Math.max(last[1],hi)
    else result.push([lo,hi])
  }
  return result
}
function subtract(base:Interval[],cuts:Interval[]){
  let result=base
  for(const [a,b] of merge(cuts))result=result.flatMap(([l,r])=>{
    if(b<=l||a>=r)return [[l,r]]
    const spans:Interval[]=[]
    if(a-l>tolerance)spans.push([l,a])
    if(r-b>tolerance)spans.push([b,r])
    return spans
  })
  return result
}
export type PitchBand={key:number;step:number;ranges:Interval[]}

// Slices of the admissible pipe-axis region, with wall offsets and physical pipe radius.
export function floorDomain(level:HouseLevel,room:HouseRoom,angle=0){
  const {local,world}=floorFrame(angle),s=room.heat
  const outer=room.outline.map(local),bounds=box2(outer)
  const wall=edges(room.outline).map(([a,b])=>({a:local(a),b:local(b),radius:roomClearance(level,room,s,a,b)}))
  const forbidden=room.zones.filter(q=>q.type!=='pitch').map(q=>({outline:q.outline.map(local),margin:Math.max(0,q.offset)+s.diameter/2}))
  const pitch=room.zones.filter(q=>q.type==='pitch'&&q.step&&q.step>0).map(q=>({outline:q.outline.map(local),step:q.step!}))
  const block=[...wall,...forbidden.flatMap(q=>edges(q.outline).map(([a,b])=>({a,b,radius:q.margin}))),
    ...level.lines.filter(q=>q.kind==='column'||q.kind==='partition').map(q=>({a:local(q.from),b:local(q.to),
      radius:q.width/2+s.diameter/2+(s.gost70834?50:0)}))]
  const breaks=[bounds.z,bounds.back,...block.flatMap(q=>[q.a[1]-q.radius,q.a[1],q.a[1]+q.radius,q.b[1]-q.radius,q.b[1],q.b[1]+q.radius]),
    ...pitch.flatMap(q=>q.outline.map(p=>p[1]))].filter(z=>z>=bounds.z&&z<=bounds.back).sort((a,b)=>a-b)
    .filter((z,i,all)=>i===0||z-all[i-1]>.0001)
  const angular=[...edges(outer),...forbidden.flatMap(q=>edges(q.outline)),...pitch.flatMap(q=>edges(q.outline))].some(([a,b])=>Math.abs(a[0]-b[0])>.02&&Math.abs(a[1]-b[1])>.02)
  function slice(z:number):PitchBand[]{
    const shell=scan(outer,z)
    if(!shell.length)return []
    const cuts:Interval[]=forbidden.flatMap(q=>scan(q.outline,z))
    for(const o of block){const cut=capsule(o,z);if(cut)cuts.push(cut)}
    let free=subtract(shell,cuts)
    const result:PitchBand[]=[]
    for(const [i,p] of pitch.entries()){
      const r=scan(p.outline,z),ranges=intersectRanges(free,r)
      if(ranges.length)result.push({key:i+1,step:p.step,ranges})
      if(r.length)free=subtract(free,r)
    }
    if(free.length)result.push({key:0,step:s.step,ranges:free})
    return result
  }
  return {bounds,breaks,angle,angular,local,world,slice,steps:[...new Set([s.step,...pitch.map(q=>q.step)])],minStep:Math.min(s.step,...pitch.map(q=>q.step))}
}

export type MaskRun={x:number;z:number;width:number;height:number}
export type FloorCoverage={
  room:string; eligible:number; covered:number; uncovered:number; excluded:number;
  resolution:number; checked:number; missed:number; maxDistance:number; maxOverrun:number;
  coveredRuns:MaskRun[];uncoveredRuns:MaskRun[];
}

type Span={a:Point;b:Point;angle:number}

function bodySpans(circuits:Circuit[],level:HouseLevel,collectors:Collector[]){
  const spans:Span[]=[]
  for(const c of circuits){
    const trace=circuitTrace(c,level,collectors.find(x=>x.id===c.collector))
    if(trace.errors.length)continue
    const angle=c.settings.angle*Math.PI/180
    for(const part of trace.parts){
      if(part.section!=='body')continue
      const n=part.type==='line'?1:Math.max(2,Math.ceil(part.angle/Math.sqrt(.4/part.radius)))
      for(let i=0;i<n;i++){
        const a=atCurve(part,i/n),b=atCurve(part,(i+1)/n)
        spans.push({a:[a[0],a[2]],b:[b[0],b[2]],angle})
      }
    }
  }
  return spans
}
function convexHull(pts:Point[]){
  const sorted=pts.sort(([x,z],[u,v])=>x-u||z-v)
  const walk=(ordered:Point[])=>{
    const row:Point[]=[]
    for(const c of ordered){
      while(row.length>1){
        const [a,b]=[row.at(-2)!,row.at(-1)!]
        if((b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0])>1e-6)break
        row.pop()
      }
      row.push(c)
    }
    return row.slice(0,-1)
  }
  return [...walk(sorted),...walk(sorted.reverse())]
}
function squareSweep(s:Span,half:number){
  const q=Math.cos(s.angle)*half,v=Math.sin(s.angle)*half
  const corners:Point[]=[[q-v,v+q],[q+v,v-q],[-q-v,-v+q],[-q+v,-v-q]]
  const poly=convexHull([s.a,s.b].flatMap(([x,z])=>corners.map(([u,w]):Point=>[x+u,z+w])))
  const ys=poly.map(p=>p[1])
  return {poly,z:Math.min(...ys),back:Math.max(...ys)}
}
function axisDistance(x:number,z:number,{a,b}:Span){
  const dx=b[0]-a[0],dz=b[1]-a[1],ss=dx*dx+dz*dz
  const t=ss?Math.min(1,Math.max(0,((x-a[0])*dx+(z-a[1])*dz)/ss)):0
  return Math.hypot(x-a[0]-t*dx,z-a[1]-t*dz)
}

// Clip the swept half-pitch squares against the available intervals at each
// station. The check covers the entire width of the slice, including narrow
// gaps that a grid of point samples could step over.
export function measureCoverage(level:HouseLevel,room:HouseRoom,circuits:Circuit[],collectors:Collector[],withMask=true,resolution?:number,distances=withMask):FloorCoverage{
  const domain=floorDomain(level,room),b=domain.bounds
  const size=resolution??Math.max(1,Math.min(8,domain.minStep/12),depthLimit(b))
  const spans=bodySpans(circuits.filter(c=>circuitInRoom(c,room.id)&&c.level===level.id),level,collectors)
  const profiles=new Map(domain.steps.map(pitch=>[pitch,{pending:spans.map(s=>squareSweep(s,pitch/2+.23)).sort((a,b)=>a.z-b.z),active:[] as ReturnType<typeof squareSweep>[],i:0}]))
  const open:MaskRun[]=[],filled:MaskRun[]=[]
  const stops=[...domain.breaks,b.z,b.back].sort((a,b)=>a-b).filter((z,i,a)=>!i||z-a[i-1]>1e-5)
  let eligible=0,covered=0,checked=0,missed=0,maxDistance=0,maxOverrun=0,index=0
  for(let j=1;j<stops.length;j++){
    const start=stops[j-1],end=stops[j],n=Math.max(1,Math.ceil((end-start)/size))
    for(let i=0;i<n;i++){
      const height=(end-start)/n,z0=start+height*i,z=z0+height/2
      const row=domain.slice(z)
      for(const band of row){
        const group=profiles.get(band.step)!
        group.active=group.active.filter(q=>q.back>z)
        while(group.i<group.pending.length&&group.pending[group.i].z<=z){
          const o=group.pending[group.i++]
          if(o.back>z)group.active.push(o)
        }
        const cuts=merge(group.active.flatMap(q=>scan(q.poly,z)))
        const missing=subtract(band.ranges,cuts)
        const intervals=withMask?intersectRanges(band.ranges,cuts):[]
        const total=band.ranges.reduce((n,[x,r])=>n+(r-x)*height,0)
        let deficit=0
        for(const [x,r] of missing){
          if(r-x<=.025)continue // tolerance of the geometry kernel, in mm
          deficit+=(r-x)*height;missed++
          if(withMask)open.push({x,z:z0,width:r-x,height})
        }
        eligible+=total;covered+=total-deficit;checked+=band.ranges.length
        if(!withMask)continue
        for(const [x,r] of intervals)filled.push({x,z:z0,width:r-x,height})
        if(distances&&index%4===0&&spans.length)for(const [a,r] of band.ranges){
          // Independently expose Euclidean distance on a coarser reporting grid.
          const columns=Math.max(1,Math.ceil((r-a)/26))
          for(let j=0;j<columns;j++){
            const x=a+(r-a)*(j+.5)/columns
            let near=Infinity
            for(const sp of spans){
              if(Math.max(sp.a[1],sp.b[1])+near<z||Math.min(sp.a[1],sp.b[1])-near>z||
                Math.max(sp.a[0],sp.b[0])+near<x||Math.min(sp.a[0],sp.b[0])-near>x)continue
              near=Math.min(near,axisDistance(x,z,sp))
            }
            maxDistance=Math.max(maxDistance,near);maxOverrun=Math.max(maxOverrun,near-band.step/2)
          }
        }
      }
      index++
    }
  }
  return {room:room.id,eligible:eligible/1e6,covered:covered/1e6,uncovered:Math.max(0,eligible-covered)/1e6,
    excluded:Math.max(0,area(room.outline)-eligible)/1e6,resolution:size,checked,missed,maxDistance,maxOverrun,coveredRuns:filled,uncoveredRuns:open}
}
const depthLimit=(b:Bounds)=>(b.back-b.z)/11000
