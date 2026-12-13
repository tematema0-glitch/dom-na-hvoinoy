import { type Point } from './model'
import { type HouseLevel, type HouseRoom, dist2 } from './house'
import { floorDomain } from './floorCoverage'
import { floorTrace } from './floorHeat'

type Stroke={l:number;r:number;z:number;step:number}
type Join={a:number;b:number;start:Point;end:Point;score:number}
export type LaneLayout={paths:Point[][];angle:number}
const safe=.32
const endpoint=(g:Stroke,side:number):Point=>[side?g.r:g.l,g.z]
const normAngle=(a:number)=>((a%180)+180)%180

function axes(level:HouseLevel,room:HouseRoom,angle:number,phase:number,dense:boolean,localPhase:number){
  const domain=floorDomain(level,room,angle),runs:Stroke[]=[]
  for(const step of domain.steps){
    const bands=domain.breaks.flatMap((z,i,all)=>{
      if(!i)return []
      const prev=all[i-1],mid=(prev+z)/2
      return domain.slice(mid).some(r=>r.step===step)?[[prev,z] as [number,number]]:[]
    })
    if(!bands.length)continue
    const bounds:[number,number][]=[]
    for(const band of bands){
      const before=bounds.at(-1)
      if(before&&Math.abs(before[1]-band[0])<.01)before[1]=band[1]
      else bounds.push(band)
    }
    for(const [lo,hi] of bounds){
      const span=hi-lo,n=Math.ceil((span-.0001)/step)
      if(n>950||n<1)continue
      const slack=span-(n-1)*step
      const first=lo+slack/2+(step===room.heat.step?phase:localPhase)*Math.max(0,Math.min(slack/2-safe,(step-slack)/2))
      const positions=Array.from({length:n},(_,i)=>first+i*step)
      if(dense){
        // A new branch may open between two existing scan lines near a notch
        // or a change of pitch. Give that branch a representative lane.
        for(const [a,b] of bands){
          if(a<lo||b>hi||b-a<step*.18||b-a>step*.9||positions.some(z=>z>a&&z<b))continue
          positions.push((a+b)/2)
        }
      }
      for(const z of positions){
        const here=domain.slice(z)
        for(const band of here.filter(r=>r.step===step)){
          const around=here.filter(r=>r.key!==band.key).flatMap(r=>r.ranges)
          for(const [l,r] of band.ranges){
            const lip=room.heat.diameter/2+.6
            const left=around.some(q=>Math.abs(q[1]-l)<.02)?l+lip:l+safe
            const right=around.some(q=>Math.abs(q[0]-r)<.02)?r-lip:r-safe
            if(right-left<room.heat.diameter*1.25)continue
            runs.push({l:left,r:right,z,step})
          }
        }
      }
    }
  }
  return {domain,runs:runs.sort((a,b)=>a.z-b.z||a.l-b.l).slice(0,600)}
}

function joints(runs:Stroke[],room:HouseRoom,takeUp:boolean,acrossPitch:boolean){
  const joins:Join[]=[],radius=room.heat.radius,maxStep=Math.max(...runs.map(a=>a.step))
  for(const [i,a] of runs.entries()){
    for(let j=i+1;j<runs.length;j++){
      const b=runs[j],delta=b.z-a.z
      if(delta>maxStep*1.29)break
      if(!acrossPitch&&a.step!==b.step)continue
      const overlap=Math.min(a.r,b.r)-Math.max(a.l,b.l)
      if(delta>=2*radius-.01&&delta<=Math.max(a.step,b.step)*1.29&&overlap>radius){
        for(const side of [0,1]){
          const p=endpoint(a,side),q=endpoint(b,side)
          const diff=Math.abs(p[0]-q[0]),step=Math.max(a.step,b.step)
          const append=(start:Point,end:Point,d:number)=>{
            const farA=endpoint(a,1-side),farB=endpoint(b,1-side)
            if(floorTrace([farA,start,end,farB],radius).errors.length)return
            joins.push({a:i*2+side,b:j*2+side,start,end,score:Math.abs(delta-step)+d+delta*.12+(a.step!==b.step?18:0)})
          }
          if(diff<=Math.max(radius,step*.52))append(p,q,diff)
          const x=side?Math.min(p[0],q[0]):Math.max(p[0],q[0])
          if(takeUp&&diff>.6&&diff<step*.72)append([x,p[1]],[x,q[1]],diff+4)
        }
      }
      // Connect separate parts of the same pass where the space is only
      // partitioned by a pitch boundary. The exact domain test rejects walls.
      if(delta<Math.max(a.step,b.step)*.45){
        for(const side of [0,1]){
          const p=endpoint(a,side),q=endpoint(b,1-side),directed=(q[0]-p[0])*(side?1:-1)
          if(directed<-.8||directed>maxStep*2.1)continue
          if(delta>.02&&directed<radius*.31)continue
          if(floorTrace([endpoint(a,1-side),p,q,endpoint(b,side)],radius).errors.length)continue
          joins.push({a:i*2+side,b:j*2+(1-side),start:p,end:q,score:dist2(p,q)*.6+8})
        }
      }
    }
  }
  return joins
}

function splitRun(strokes:number[],runs:Stroke[],points:Map<number,Point>,capacity:number,radius:number){
  function path(from:number,to:number){
    const out:Point[]=[]
    for(let i=from;i<to;i++){
      const n=strokes[i],a=i===from?undefined:points.get(n),b=i===to-1?undefined:points.get(n^1)
      for(const p of [a??endpoint(runs[n>>1],n%2),b??endpoint(runs[n>>1],1-n%2)])
        if(!out.length||dist2(p,out.at(-1)!)>.001)out.push(p)
    }
    return out
  }
  const full=path(0,strokes.length),trace=floorTrace(full,radius)
  if(trace.total<=capacity||strokes.length>120)return [full]
  const target=trace.total/Math.ceil(trace.total/capacity),length=strokes.length
  const suffix:{count:number;penalty:number;next:number;stroke:Point[]}[]=[]
  suffix[length]={count:0,penalty:0,next:length,stroke:[]}
  // Each legal cut lands on the straight run, never inside a bend.
  for(let i=length-1;i>=0;i--)for(let j=i+1;j<=length;j++){
    if(!suffix[j])continue
    const stroke=path(i,j),q=floorTrace(stroke,radius)
    if(q.total>capacity+1)break
    if(q.errors.length)continue
    const count=1+suffix[j].count,penalty=suffix[j].penalty+(q.total-target)**2
    if(!suffix[i]||count<suffix[i].count||count===suffix[i].count&&penalty<suffix[i].penalty)suffix[i]={count,penalty,next:j,stroke}
  }
  if(!suffix[0])return [full]
  const result:Point[][]=[]
  for(let i=0;i<length;i=suffix[i].next)result.push(suffix[i].stroke)
  return result
}

function joinStrokes(runs:Stroke[],edges:Join[],room:HouseRoom,variant:number,capacity:number,balanced=false){
  const used=new Map<number,number>(),points=new Map<number,Point>()
  const parent=runs.map((_,i)=>i),length=runs.map(r=>r.r-r.l)
  const find=(n:number):number=>{while(parent[n]!==n){parent[n]=parent[parent[n]];n=parent[n]}return n}
  const bias=(edge:Join)=>variant===1?(edge.a%2)*18:variant===2?(1-edge.a%2)*18:0
  for(const e of [...edges].sort((a,b)=>a.score+bias(a)-b.score-bias(b))){
    if(used.has(e.a)||used.has(e.b))continue
    const a=find(e.a>>1),b=find(e.b>>1)
    if(a===b)continue
    const total=length[a]+length[b]+dist2(e.start,e.end)-room.heat.radius*.52
    if(!balanced&&total>capacity)continue
    parent[a]=b;length[b]=total
    used.set(e.a,e.b);used.set(e.b,e.a)
    points.set(e.a,e.start);points.set(e.b,e.end)
  }
  const visited=new Set<number>(),result:Point[][]=[]
  for(let i=0;i<runs.length*2;i++){
    if(used.has(i)||visited.has(i>>1))continue
    const path:Point[]=[],strokes:number[]=[]
    let at:number|undefined=i
    while(at!==undefined&&!visited.has(at>>1)){
      const stroke=runs[at>>1],other=at^1
      strokes.push(at)
      for(const k of [at,other]){
        const p=points.get(k)??endpoint(stroke,k%2)
        if(!path.length||dist2(p,path.at(-1)!)>.001)path.push(p)
      }
      visited.add(at>>1);at=used.get(other)
    }
    if(path.length>1)result.push(...(balanced?splitRun(strokes,runs,points,capacity,room.heat.radius):[path]))
  }
  return result
}

function rotateShallow(runs:Stroke[],room:HouseRoom){
  const taken=new Set<Stroke>(),cross:Point[][]=[]
  for(const row of runs){
    if(taken.has(row)||row.r-row.l>=room.heat.radius*2+.05)continue
    const group=[row]
    for(const other of runs){
      const last=group.at(-1)!
      if(other.z<=last.z||other.z-last.z>row.step*1.08||other.step!==row.step||taken.has(other))continue
      if(Math.abs(other.l-row.l)>row.step*.28||Math.abs(other.r-row.r)>row.step*.28||
        other.r-other.l>=room.heat.radius*2+.05)continue
      group.push(other)
    }
    if(group.length<2)continue
    const l=Math.max(...group.map(q=>q.l)),r=Math.min(...group.map(q=>q.r))
    if(r-l<room.heat.diameter)continue
    group.forEach(q=>taken.add(q));const x=(l+r)/2
    cross.push([[x,group[0].z],[x,group.at(-1)!.z]])
  }
  return {runs:runs.filter(r=>!taken.has(r)),cross}
}

export function* lanePlans(level:HouseLevel,room:HouseRoom,angle:number,capacity:number){
  const seen=new Set<string>()
  for(const dense of [false,true])for(const phase of [0,-.98,.98,-.5,.5])for(const axis of [angle,angle+90]){
    const separatePitch=room.zones.some(q=>q.type==='pitch')
    for(const pitchPhase of separatePitch?[phase,-.98,.98]:[phase]){
      const {domain,runs:sample}=axes(level,room,axis,phase,dense,pitchPhase)
      if(!sample.length||sample.length>=600)continue
      const {runs,cross}=rotateShallow(sample,room)
      for(const mixed of separatePitch?[false,true]:[false]){
        const edges=joints(runs,room,true,mixed)
        for(const bias of [0,1,2,3]){
        const paths=[...joinStrokes(runs,edges,room,bias%3,capacity,bias===3),...cross]
        const key=paths.map(path=>path.slice(0,3).flat().map(x=>Math.round(x)).join(',')+':'+path.length).join(';')
        if(seen.has(key))continue
        seen.add(key)
        yield {paths:paths.map(p=>p.map(domain.world)),angle:normAngle(axis)} satisfies LaneLayout
        }
      }
    }
  }
}

// A monotone sweep need not stop at a change in available width. Reserve
// every legal join, then choose cuts with the length objective instead of
// accepting the unions in distance order.
export function* balancedSweeps(level:HouseLevel,room:HouseRoom,angle:number,capacity:number,target?:number,coilTolerance?:number){
  const {heat}=room
  if(heat.step<2*heat.radius)return
  for(const direction of [angle,angle+90])for(const phase of [0,-.95,.95]){
    const {domain,runs}=axes(level,room,direction,phase,false,phase)
    if(runs.length<4||runs.length>90||runs.some((s,i)=>i>0&&(s.z-runs[i-1].z<1||s.step!==runs[i-1].step)))continue
    const bridges=new Map<string,Join>()
    for(const e of joints(runs,room,true,false).sort((a,b)=>b.score-a.score)){
      if((e.b>>1)-(e.a>>1)!==1||e.a%2!==e.b%2)continue
      bridges.set(e.a+':'+e.b,e)
    }
    const data:{end:number;length:number;points:Point[]}[][]=runs.map(()=>[])
    for(let from=0;from<runs.length;from++)for(const first of [0,1]){
      const path:Point[]=[endpoint(runs[from],first)]
      let enter=first
      for(let j=from;j<runs.length;j++){
        const current=runs[j],exit=enter^1
        const points=[...path,endpoint(current,exit)]
        const trace=floorTrace(points,heat.radius)
        if(trace.total>capacity+1)break
        if(!trace.errors.length)data[from].push({end:j+1,length:trace.total,points})
        const bridge=bridges.get((2*j+exit)+':'+(2*(j+1)+exit))
        if(!bridge)break
        path.push(bridge.start,bridge.end);enter=exit
      }
    }
    const physical=runs.reduce((n,r)=>n+r.r-r.l,0)
    const desired=target?Math.max(1,Math.min(20,Math.round(physical/target))):Math.max(1,Math.ceil(physical/capacity))
    const min=Math.max(1,Math.min(desired,Math.ceil(physical/capacity)))
    for(const count of heat.count?[heat.count]:[...new Set([min,min+1,desired,desired+1])]){
      if(count>runs.length)continue
      for(const flavor of [0,-1,1]){
        type Cut={penalty:number;paths:Point[][]}
        const states=new Map<number,Cut>([[0,{penalty:0,paths:[]}]])
        for(let j=0;j<count;j++){
          const next=new Map<number,Cut>()
          const goal=target??physical/count
          for(const [start,state] of states)for(const item of data[start]??[]){
            if(j===count-1&&item.end!==runs.length||runs.length-item.end<count-j-1)continue
            const variation=coilTolerance===undefined?.045:.009
            const error=Math.abs(item.length-goal*(1+flavor*variation*(j%2?-1:1)))
            const cost=state.penalty+(coilTolerance===undefined?(error/1000)**2:Number(error>coilTolerance)*100+error/1000)
            if(cost<(next.get(item.end)?.penalty??Infinity))next.set(item.end,{penalty:cost,paths:[...state.paths,item.points]})
          }
          states.clear()
          for(const [i,cut] of next)states.set(i,cut)
        }
        const result=states.get(runs.length)
        if(result)yield {paths:result.paths.map(p=>p.map(domain.world)),angle:normAngle(direction)} satisfies LaneLayout
      }
    }
  }
}
