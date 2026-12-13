import { type Point, fmt, uid } from './model'
import { type Circuit, type Collector, type HeatPattern, type HouseLevel, type HouseRoom, area, box2, circuitColors, circuitInRoom, circuitRooms, collectorPort, dist2, edges, patternLabels } from './house'
import { type AutoResult, type Leads, autoLay as references, spiralShape } from './floorAuto'
import { type FloorCoverage, floorDomain, measureCoverage } from './floorCoverage'
import { type Trace, circuitTrace, floorTrace, lengthLimit, loopCheck } from './floorHeat'
import { balancedSweeps, lanePlans } from './floorLanes'
import { connectBody, freePorts } from './floorLeads'
import { balanceCost, balanceReport, type BalanceOptions } from './floorBalance'
import { checkHeatSettings, roomStrategy } from './floorRules'
import { packCoils, type LoopRow } from './floorSchedule'
import { planWholeSpools } from './floorSpoolPlanner'
import type { SpoolOptions } from './floorSpool'

export type FloorProfile='balanced'|'few'|'even'|'material'|'mount'|'coil'
export const profiles:Record<FloorProfile,string>={balanced:'Сбалансировать',few:'Минимум контуров',even:'Выровнять длины',material:'Экономить трубу',mount:'Упростить монтаж',coil:'Целая бухта на контур'}
type ConnectionMode='draft'|'required'
export type EngineOptions={profile?:FloorProfile;connection?:ConnectionMode;collectorId?:string;firstWay?:number;manual?:Leads;balance?:BalanceOptions;spool?:SpoolOptions}
type Layout={circuits:Circuit[];traces:Trace[];cost:number;step:number;seams:number}
export type Stage={done:number;total:number;room?:string;phase?:'coverage'|'pattern'|'leads'|'balance'|'done';found?:number}
const smallDefault=10
const short=(r:HouseRoom)=>r.heat.shortLoop??smallDefault

export function layoutCost(traces:Trace[],room:HouseRoom,profile:FloorProfile,pattern:HeatPattern,installed:Circuit[],
  balance?:BalanceOptions,preferred:HeatPattern[]=[],coilRemainder=0){
  const m=traces.map(t=>t.total/1000),n=m.length||1,mean=m.reduce((a,b)=>a+b,0)/n
  const width=Math.max(...m,0)-Math.min(...m,mean)
  const lead=traces.reduce((sum,t)=>sum+(t.feed+t.back)/1000,0)
  const turns=traces.reduce((sum,t)=>sum+t.parts.filter(p=>p.type==='arc').length,0)
  const minimum=short(room)
  const tiny=area(room.outline)/1e6>4?m.filter(l=>l<minimum).length:0
  const shape=box2(room.outline),slender=Math.max(shape.right-shape.x,shape.back-shape.z)/Math.max(1,Math.min(shape.right-shape.x,shape.back-shape.z))
  const patternBonus=pattern==='spiral'&&slender<2&&room.outline.length===4&&!room.zones.length?-9:0
  const mismatch=room.heat.pattern!=='auto'&&room.heat.pattern!=='mixed'&&installed.some(c=>c.settings.pattern!==room.heat.pattern)?18:0
  const templateRank=preferred.indexOf(pattern)
  const fit=templateRank<0?7:templateRank*3
  const manifoldCount=new Set(installed.flatMap(c=>c.collector?[c.collector]:[])).size
  const terms={
    few:90*n+width*.85+lead+turns*.06,
    even:58*n+width*2.2+lead*.8+turns*.06,
    material:55*n+n*mean*1.15+lead*.4+width*.2,
    mount:61*n+lead*2.3+turns*.29+width*.22,
    balanced:65*n+lead*1.25+turns*.1+width*.65+n*mean*.12,
  }
  return terms[profile==='coil'?'balanced':profile]+(room.heat.shortPolicy==='allow'?4:43)*tiny+patternBonus+mismatch+fit+
    coilRemainder*(profile==='material'?.9:.04)+manifoldCount*1.8+
    (balance?balanceCost(traces,balance)*.96:0)
}
const boxPoint=(p:Point,axis:number,value:number):Point=>axis?[p[0],value]:[value,p[1]]
function extendIn(from:Point,toward:Point,mm:number):Point{
  const l=dist2(from,toward)
  if(l<mm*2||!l)return from
  return [from[0]+(toward[0]-from[0])*mm/l,from[1]+(toward[1]-from[1])*mm/l]
}
function gapSide(a:Point,b:Point){return Math.abs(a[0]-b[0])+.15<Math.abs(a[1]-b[1])?1:0}

function* joinPaths(a:Point[],b:Point[],radius:number,preferred:number,wide=false){
  for(const left of [a,[...a].reverse()])for(const right of [b,[...b].reverse()]){
    const p=left.at(-1)!,q=right[0],dist=dist2(p,q)
    if(dist>Math.max(preferred*(wide?8:4),wide?1550:800))continue
    const before=left.at(-2)!,after=right[1]
    for(const inside of [0,radius*.3,radius*.7]){
      const P=extendIn(p,before,inside),Q=extendIn(q,after,inside)
      const withGap=[[P,Q],[P,[Q[0],P[1]] as Point,Q],[P,[P[0],Q[1]] as Point,Q]]
      const axis=gapSide(before,p),u=axis^1
      if(Math.abs(P[u]-Q[u])<radius*2.7&&Math.abs(p[axis]-q[axis])<preferred){
        const mean=(p[axis]+q[axis])/2
        for(const offset of [0,-radius*.4,radius*.4])withGap.push([boxPoint(P,axis,mean+offset),boxPoint(Q,axis,mean+offset)])
      }
      if(wide){
        for(const u of [.3,.5,.7]){
          const X=P[0]+(Q[0]-P[0])*u,Z=P[1]+(Q[1]-P[1])*u
          withGap.push([P,[X,P[1]],[X,Q[1]],Q],[P,[P[0],Z],[Q[0],Z],Q])
        }
      }
      for(const bridge of withGap){
        const joined=[...left.slice(0,-1),...bridge,...right.slice(1)]
        const clean=joined.filter((v,i)=>i===0||dist2(v,joined[i-1])>.008)
        if(floorTrace(clean,radius).errors.length)continue
        yield clean
        // A free end may touch a new return bend. The bend can cover its
        // former footprint, so try shortening just that end and rechecking.
        for(const trim of [radius*.45,radius*.82]){
          if(dist2(clean[0],Q)<preferred*1.65&&clean.length>4)
            yield [extendIn(clean[0],clean[1],trim),...clean.slice(1)]
          if(dist2(clean.at(-1)!,P)<preferred*1.65&&clean.length>4)
            yield [...clean.slice(0,-1),extendIn(clean.at(-1)!,clean.at(-2)!,trim)]
        }
      }
    }
  }
}

function pullReturnBends(path:Point[],crossing:number,low:number,high:number,radius:number,step:number,clearance:number){
  const inward=crossing+clearance
  const changed=[...path]
  for(let i=1;i<path.length-2;i++){
    const [previous,p,q,next]=path.slice(i-1,i+3)
    if(Math.abs(p[1]-q[1])>1||Math.min(p[0],q[0])>high||Math.max(p[0],q[0])<low)continue
    if(p[1]<crossing-step*.7||p[1]>=inward||Math.min(previous[1],next[1])<inward+radius)continue
    if(Math.abs(previous[0]-p[0])>1||Math.abs(next[0]-q[0])>1)continue
    changed[i]=[p[0],inward];changed[i+1]=[q[0],inward]
  }
  return changed
}

// Join two through runs with an offset. The bridge can replace the coverage
// of a neighbouring return bend, so allow that bend to move into the room.
function* joinOffsetRuns(a:Point[],b:Point[],radius:number,step:number,diameter:number){
  const orientations=(points:Point[])=>[points,[...points].reverse()]
  for(const [first,second] of [[a,b],[b,a]])for(const left of orientations(first))for(const right of orientations(second)){
    const p=left.at(-1)!,before=left.at(-2)!,q=right[0],after=right[1],lead=dist2(p,before)
    if(lead<radius||dist2(p,q)>step*4)continue
    const u=(p[0]-before[0])/lead,v=(p[1]-before[1])/lead
    const local=([x,z]:Point):Point=>[v*x-u*z,u*x+v*z]
    const world=([x,z]:Point):Point=>[v*x+u*z,-u*x+v*z]
    const end=local(p),start=local(q),forward=local(after),back=local(before)
    const low=Math.min(end[0],start[0]),high=Math.max(end[0],start[0])
    if(high-low<2*radius||Math.abs(forward[0]-start[0])>1||forward[1]-start[1]<radius)continue
    const A=left.map(local),B=right.map(local)
    for(const offset of [.49,.51,.47,.53,.42,.58,.35,.65,.8,1.05,-.2].map(n=>n*radius)){
      const height=start[1]+offset
      if(Math.abs(height-end[1])>step*.9||height-back[1]<radius||forward[1]-height<radius)continue
      for(const gap of [Math.max(diameter+3,radius*.34),Math.max(diameter+6,radius*.48),radius*.78]){
        const L=pullReturnBends(A,height,low,high,radius,step,gap)
        const R=pullReturnBends(B,height,low,high,radius,step,gap)
        const points=[...L.slice(0,-1),[end[0],height] as Point,[start[0],height] as Point,...R.slice(1)].map(world)
        if(!floorTrace(points,radius).errors.length)yield points
      }
    }
  }
}

function mergeBodies(level:HouseLevel,room:HouseRoom,body:Circuit[],kept:Circuit[],collectors:Collector[],wide=false){
  const sorted=[...body]
  let trials=0
  const minimum=Math.max(1,room.heat.count-kept.filter(c=>circuitInRoom(c,room.id)&&c.level===level.id).length)
  for(let age=0;age<6&&sorted.length>minimum&&trials<600;age++){
    let done=false
    const pairs=sorted.flatMap((a,i)=>sorted.slice(i+1).map(b=>{
      const t=[a.points[0],a.points.at(-1)!],u=[b.points[0],b.points.at(-1)!]
      return {a,b,d:Math.min(...t.flatMap(p=>u.map(q=>dist2(p,q))))}
    })).sort((a,b)=>a.d-b.d)
    for(const {a,b} of pairs){
      const rest=sorted.filter(q=>q!==a&&q!==b)
      const {radius,step,diameter}=room.heat
      const small=Math.min(floorTrace(a.points,radius).total,floorTrace(b.points,radius).total)<short(room)*1000
      function* routes(){
        if(wide&&small)yield* joinOffsetRuns(a.points,b.points,radius,step,diameter)
        yield* joinPaths(a.points,b.points,radius,step,wide)
      }
      for(const path of routes()){
        if(++trials>600)break
        const c:Circuit={...a,settings:{...a.settings,pattern:'mixed'},points:path}
        const final=[...rest,c]
        const valid=loopCheck(c,level,undefined,[...kept,...rest],collectors)
        if(valid.issues.some(i=>i.blocking))continue
        const installed=[...kept,...final]
        if(measureCoverage(level,room,installed,collectors,false).missed)continue
        if(wide&&small&&measureCoverage(level,room,installed,collectors,false,2.5).missed)continue
        sorted.splice(0,sorted.length,...final);done=true;break
      }
      if(done||trials>600)break
    }
    if(!done)break
  }
  return sorted
}

// Move the boundary between two sweeps by joining their open ends and
// cutting a different return. The original lane pitch stays unchanged.
function* repartitionBodies(room:HouseRoom,body:Circuit[],balance?:BalanceOptions){
  const length=(c:Circuit)=>floorTrace(c.points,c.settings.radius).body
  const limit=lengthLimit(room.heat),r=room.heat.radius
  const lengths=new Map(body.map(c=>[c.id,length(c)]))
  const pairs=body.flatMap((a,i)=>body.slice(i+1).map(b=>({a,b,d:Math.abs(lengths.get(a.id)!-lengths.get(b.id)!)})))
    .sort((a,b)=>b.d-a.d).slice(0,4)
  let ways=0
  const turn=(p:Point,q:Point)=>[q[0]-p[0],q[1]-p[1]] as Point
  for(const {a,b,d} of pairs){
    if(d<1200)continue
    for(const combined of joinPaths(a.points,b.points,r,room.heat.step,true)){
      if(++ways>75)return
      const trace=floorTrace(combined,r)
      if(trace.errors.length||trace.total>2*limit)continue
      const prefix=[0]
      for(let i=1;i<combined.length;i++)prefix[i]=prefix[i-1]+dist2(combined[i-1],combined[i])
      const sum=prefix.at(-1)!,target=balance?.target?Math.min(sum-1000,balance.target*1000):sum/2
      const cuts=combined.flatMap((p,i)=>{
        if(i<1||i>combined.length-3)return []
        const q=combined[i+1],left=turn(combined[i-1],p),right=turn(q,combined[i+2])
        const a=Math.hypot(...left),b=Math.hypot(...right),s=dist2(p,q)
        if(!a||!b||(left[0]*right[0]+left[1]*right[1])/(a*b)> -.94||s>room.heat.step*1.8||s<room.heat.diameter+.1)return []
        return [{i,error:Math.min(Math.abs(prefix[i]-target),Math.abs(sum-prefix[i+1]-target))}]
      }).sort((a,b)=>a.error-b.error).slice(0,6)
      for(const cut of cuts){
        const left=combined.slice(0,cut.i+1),right=combined.slice(cut.i+1)
        const lengths=[floorTrace(left,r).total,floorTrace(right,r).total]
        if(Math.max(...lengths)>limit||Math.min(...lengths)<room.heat.diameter||
          Math.abs(lengths[0]-lengths[1])>=d-20&&balance?.target===undefined)continue
        const draft=[...body]
        draft[draft.indexOf(a)]={...a,points:left,settings:{...a.settings,pattern:'mixed'}}
        draft[draft.indexOf(b)]={...b,points:right,settings:{...b.settings,pattern:'mixed'}}
        yield draft
      }
    }
  }
}

function makeCircuits(level:HouseLevel,room:HouseRoom,paths:Point[][],angle:number,pattern:HeatPattern){
  return paths.map((points,i):Circuit=>({id:uid(),name:'ТП-'+String(i+1).padStart(2,'0'),room:room.id,level:level.id,settings:{...room.heat,angle,pattern},
    points,color:circuitColors[i%circuitColors.length],origin:'auto'}))
}

function coverBay(level:HouseLevel,room:HouseRoom,bodies:Circuit[],kept:Circuit[],collectors:Collector[]){
  const cover=(c:Circuit[],mask=false)=>measureCoverage(level,room,[...kept,...c],collectors,mask,undefined,false)
  const initial=cover(bodies,true)
  const open=initial.uncoveredRuns.filter(r=>r.width>2)
  if(!open.length)return
  const span=box2(open.flatMap(r=>[[r.x,r.z],[r.x+r.width,r.z+r.height]] as Point[]))
  const vertical=span.back-span.z>span.right-span.x,along=vertical?1:0,cross=along^1
  const lo=vertical?span.z:span.x,hi=vertical?span.back:span.right
  if(hi-lo<room.heat.radius*2)return
  const domain=floorDomain(level,room,vertical?0:90),row=domain.slice(domain.local(vertical?[span.x,(lo+hi)/2]:[(lo+hi)/2,span.z])[1])
  const pitch=room.heat.step,band=vertical?[span.x,span.right]:[span.z,span.back],center=(band[0]+band[1])/2
  const ranges=row.flatMap(r=>r.ranges).filter(([a,b])=>center>=a-pitch/3&&center<=b+pitch/3)
  const width=vertical?span.right-span.x:span.back-span.z
  const axes=[center,center-width*.3,center+width*.3,band[0]+1.5,band[1]-1.5,...ranges.flatMap(([a,b])=>[a+.6,b-.6])]
  let closest:{miss:number;items:Circuit[]}|undefined
  const both=(items:Circuit[])=>[...kept,...items]
  for(const [i,c] of bodies.entries())for(const path of [c.points,[...c.points].reverse()]){
    const end=path.at(-1)!,before=path.at(-2)!,reach=room.heat.radius
    if(Math.abs(before[along]-end[along])>1||Math.min(Math.abs(end[along]-lo),Math.abs(end[along]-hi))>pitch*1.2)continue
    for(const x of axes){
      const coordinate=x
      if((coordinate-end[cross])*(end[cross]-before[cross])<-.01||Math.abs(coordinate-end[cross])>pitch*1.6)continue
      const bend=boxPoint(end,cross,coordinate)
      const head=end[along]<(hi+lo)/2
      for(const extra of [0,reach*.25,reach*.65]){
        const tail=boxPoint(bend,along,head?hi+extra:lo-extra)
        const changed={...c,points:[...path.slice(0,-1),bend,tail]}
        const items=bodies.map((q,j)=>i===j?changed:q)
        if(loopCheck(changed,level,undefined,both(items),collectors).issues.some(q=>q.blocking))continue
        const miss=cover(items).uncovered
        if(!miss)return items
        if(miss<initial.uncovered&&(!closest||miss<closest.miss))closest={miss,items}
      }
    }
  }
  if(!closest||closest.miss>.002)return
  // A very small residual at a re-entrant wall can be corrected with a
  // phase shift. Verify the whole layout since a shift may open another gap.
  const target=cover(closest.items,true).uncoveredRuns[0]
  const active=[...closest.items].sort((a,b)=>{
    const location:Point=[target.x+target.width/2,target.z+target.height/2]
    const distance=(c:Circuit)=>Math.min(...c.points.map(p=>dist2(p,location)))
    return distance(a)-distance(b)
  })
  for(const change of [-1.2,1.2,-2.4,2.4,-3.6,3.6,-4.8,4.8]){
    for(const selected of [...active.slice(0,4),undefined]){
      const items=closest.items.map(c=>selected&&c!==selected?c:({...c,points:c.points.map(p=>boxPoint(p,cross,p[cross]+change))}))
      if(cover(items).missed)continue
      if(items.every(c=>!loopCheck(c,level,undefined,both(items),collectors).issues.some(q=>q.blocking)))return items
    }
  }
}

function validate(level:HouseLevel,room:HouseRoom,c:Circuit[],kept:Circuit[],collectors:Collector[],profile:FloorProfile,balance?:BalanceOptions):Layout|undefined{
  const roomCount=kept.filter(r=>circuitInRoom(r,room.id)&&r.level===level.id).length
  if(room.heat.count&&c.length+roomCount!==room.heat.count)return
  const all=[...kept,...c]
  const traces:Trace[]=[],rows:LoopRow[]=[]
  let jointWarnings=0
  for(const body of [...c,...kept.filter(r=>circuitInRoom(r,room.id)&&r.level===level.id)]){
    const collector=collectors.find(q=>q.id===body.collector),check=loopCheck(body,level,collector,all,collectors)
    if(check.issues.some(i=>i.blocking)||check.trace.total>lengthLimit(room.heat)+.00001)return
    jointWarnings+=check.issues.filter(i=>i.code==='joint').length
    if(c.includes(body)){
      traces.push(check.trace);rows.push({...check,c:body,level,room,collector,area:0})
    }
  }
  const coverage=measureCoverage(level,room,all,collectors,false)
  if(!coverage.checked||coverage.missed)return
  const cost=layoutCost(traces,room,profile,c[0]?.settings.pattern??room.heat.pattern,c,balance,roomStrategy(level,room).preferred,packCoils(rows).left)
  return {circuits:c,traces,cost,step:room.heat.step,seams:jointWarnings}
}

const rankLayout=(a:Layout,b:Layout)=>a.seams-b.seams||a.cost-b.cost

function mergeSlots(count:number,limit:number){
  return Math.max(1,Math.min(limit,count))
}
function shapeAspect(room:HouseRoom){
  const b=box2(room.outline)
  return Math.max(b.right-b.x,b.back-b.z)/Math.max(1,Math.min(b.right-b.x,b.back-b.z))
}

function* rectangleSpirals(level:HouseLevel,room:HouseRoom){
  const pitch=room.heat.step,radius=room.heat.radius,limit=lengthLimit(room.heat)
  if(pitch<2*radius)return
  const [a,b]=edges(room.outline).sort(([a,b],[c,d])=>dist2(c,d)-dist2(a,b))[0]
  const longEdge=Math.atan2(b[1]-a[1],b[0]-a[0])*180/Math.PI
  for(const angle of [longEdge,longEdge+90]){
    const d=floorDomain(level,room,angle),range=d.slice((d.bounds.z+d.bounds.back)/2)[0]?.ranges
    if(!range||range.length!==1||d.angular)continue
    const roomBounds={x:range[0][0]+.31,right:range[0][1]-.31,z:0,back:0}
    const inverse=floorDomain(level,room,angle+90),other=inverse.slice((inverse.bounds.z+inverse.bounds.back)/2)[0]?.ranges
    if(!other||other.length!==1)continue
    roomBounds.z=other[0][0]+.31;roomBounds.back=other[0][1]-.31
    const depth=roomBounds.back-roomBounds.z,width=roomBounds.right-roomBounds.x
    const estimate=width*depth/pitch,first=room.heat.count||Math.max(1,Math.ceil(estimate/limit-.06))
    for(const count of room.heat.count?[first]:[first,first+1,first+2]){
      const height=depth/count
      if(height<pitch*3)continue
      for(const [inclW,inclH] of [[true,true],[true,false],[false,true],[false,false]]){
        const adjusted=(span:number,fit:boolean)=>fit?Math.max(0,(span%pitch)/2):0
        const gx=adjusted(width,inclW),gz=adjusted(height,inclH)
        for(const min of [pitch+radius*.15,2*pitch+radius*.36,3*pitch+radius*.15]){
          const paths=Array.from({length:count},(_,n)=>spiralShape({
            x:roomBounds.x+gx,right:roomBounds.right-gx,
            z:roomBounds.z+n*height+Math.max(n?.12:0,gz),back:roomBounds.z+(n+1)*height-Math.max(n<count-1?.12:0,gz),
          },pitch,min))
          if(paths.some(q=>q.length<6||floorTrace(q,radius).errors.length))continue
          yield makeCircuits(level,room,paths.map(p=>p.map(d.world)),((angle%180)+180)%180,'spiral')
        }
      }
    }
  }
}

function bestBodies(level:HouseLevel,room:HouseRoom,reference:AutoResult,kept:Circuit[],collectors:Collector[],profile:FloorProfile,
  balance?:BalanceOptions,previous:Circuit[]=[]){
  const candidates:Layout[]=[],signature=new Set<string>(),near:{circuits:Circuit[];coverage:FloorCoverage}[]=[]
  const strategy=roomStrategy(level,room)
  function record(c:Circuit[],forRoom=room){
    const key=c.map(q=>q.points.map(p=>p.map(n=>Math.round(n*.1)).join(',')).join(' ')).join(';')
    if(signature.has(key))return
    signature.add(key)
    const test=validate(level,forRoom,c,kept,collectors,profile,balance)
    if(test)candidates.push(test)
    else if(c.length>0&&c.length<(candidates[0]?.circuits.length??7)&&room.outline.length+room.zones.length>4){
      const coverage=measureCoverage(level,forRoom,[...kept,...c],collectors,false)
      if(coverage.uncovered>0&&coverage.uncovered<.13)near.push({circuits:c,coverage})
    }
  }
  if(reference.complete){
    const original=reference.circuits,checkRoom={...room,heat:{...room.heat,step:reference.rooms[0].step}}
    record(original,checkRoom)
    if(!room.heat.count&&original.length>1&&room.outline.length+room.zones.length>4){
      record(mergeBodies(level,checkRoom,original,kept,collectors,strategy.stitch),checkRoom)
    }
  }
  if(previous.length){
    const paths=previous.map(c=>({...c,collector:undefined,way:undefined,feed:undefined,back:undefined}))
    record(paths)
    if(!room.heat.count&&strategy.stitch)record(mergeBodies(level,room,paths,kept,collectors,true))
  }
  const basic=room.outline.length===4&&room.zones.length===0
  const preference=room.heat.pattern
  const fixed=room.heat.count>0
  if(basic&&preference==='auto'&&!fixed&&shapeAspect(room)<2){
    const spiral=references(level,{...room,heat:{...room.heat,pattern:'spiral'}},kept,collectors)
    if(spiral.complete&&spiral.circuits.some(c=>c.settings.pattern==='spiral'))record(spiral.circuits)
  }
  if(basic&&(preference==='spiral'||preference==='auto'&&shapeAspect(room)<2)){
    for(const spiral of rectangleSpirals(level,room)){
      record(spiral)
      if(candidates.filter(c=>c.circuits.every(q=>q.settings.pattern==='spiral')).length>=3)break
    }
  }
  const [angle,...axes]=strategy.directions
  const extraAxis=axes.find(a=>Math.abs((a-angle+360)%90)>.001)
  for(const [i,direction] of [angle,...(extraAxis===undefined?[]:[extraAxis])].entries()){
    let tested=0
    for(const proposal of lanePlans(level,room,direction,lengthLimit(room.heat))){
      if(++tested>mergeSlots(i?38:basic?24:124,150))break
      if(proposal.paths.length>Math.min(24,(candidates[0]?.circuits.length??24)+2))continue
      const pattern:HeatPattern=basic?'snake':'mixed'
      const circuits=makeCircuits(level,room,proposal.paths,proposal.angle,pattern)
      const before=candidates.length
      record(circuits)
      if(candidates.length>before&&circuits.length>1&&!fixed&&strategy.stitch&&circuits.length<=6){
        record(mergeBodies(level,room,circuits,kept,collectors))
      }
      if(basic&&candidates.length>=8)break
    }
  }
  const repairCounts=new Map<number,number>()
  for(const best of near.sort((a,b)=>a.coverage.uncovered-b.coverage.uncovered)){
    const count=best.circuits.length,attempt=repairCounts.get(count)??0
    if(attempt>=4)continue
    repairCounts.set(count,attempt+1)
    const repaired=coverBay(level,room,best.circuits,kept,collectors)
    if(repaired){
      record(repaired)
      if(!fixed)record(mergeBodies(level,room,repaired,kept,collectors,strategy.stitch))
      break
    }
  }
  // Rank existing alternatives first so the bounded recut search starts at
  // candidates that already cover the whole room.
  const starting=[...candidates].sort(rankLayout).slice(0,strategy.stitch||balance?4:1)
  if(balance||strategy.stitch){
    for(const sweep of balancedSweeps(level,room,room.heat.angle,lengthLimit(room.heat),balance?.target?balance.target*1000:undefined)){
      record(makeCircuits(level,room,sweep.paths,sweep.angle,basic?'snake':'mixed'))
    }
    for(const c of starting){
      if(strategy.stitch&&c.circuits.length>1&&!fixed&&c.traces.some(t=>t.body<short(room)*1000)){
        const selected={...room,heat:{...room.heat,step:c.step}}
        record(mergeBodies(level,selected,c.circuits,kept,collectors,true),selected)
      }
      let tested=0
      for(const option of repartitionBodies(room,c.circuits,balance)){
        if(++tested>14)break
        record(option,{...room,heat:{...room.heat,step:c.step}})
      }
    }
  }
  const sorted=candidates.sort(rankLayout),minimum=Math.min(...sorted.map(x=>x.circuits.length))
  // Keep diverse coverage candidates for lead routing, which can make a
  // seemingly good body layout infeasible.
  return [...new Set([...sorted.slice(0,7),...sorted.filter(x=>x.circuits.length===minimum).slice(0,5),
    ...sorted.filter(x=>x.seams>0).slice(0,4)])]
}

function attachLayout(level:HouseLevel,room:HouseRoom,bodies:Circuit[],ports:ReturnType<typeof freePorts>,existing:Circuit[],
  collectors:Collector[],rich:boolean,manual?:Leads,options=1,
  allowed?:(c:Circuit,p:ReturnType<typeof freePorts>[number])=>boolean,priority?:(c:Circuit,trace:Trace)=>number,
  accept?:(circuits:Circuit[])=>boolean){
  let trials=0,checks=0
  const out:Circuit[]=[],valid:Circuit[][]=[]
  const usedPorts=new Set<string>()
  const allocations=new Set<string>()
  function go(i:number):boolean{
    if(checks>=24)return true
    if(i===bodies.length){
      const key=out.map(c=>c.collector+':'+c.way).join('|')
      if(!allowed||!allocations.has(key)){
        const proposed=[...out]
        if(accept&&!accept(proposed)){checks++;return false}
        valid.push(proposed);allocations.add(key)
      }
      return valid.length>=options
    }
    if(trials>(rich?32:82))return false
    const body=bodies[i],start=body.points[0],end=body.points.at(-1)!
    const score=(p:typeof ports[number])=>{
      const a=collectorPort(p.collector,p.way),b=collectorPort(p.collector,p.way,true)
      return Math.min(dist2(start,[a[0],a[2]])+dist2(end,[b[0],b[2]]),dist2(end,[a[0],a[2]])+dist2(start,[b[0],b[2]]))
    }
    for(const p of ports.filter(p=>!allowed||allowed(body,p)).sort((a,b)=>score(a)-score(b)).slice(0,Math.max(allowed?6:4,bodies.length+1))){
      const key=p.collector.id+':'+p.way
      if(usedPorts.has(key))continue
      for(const points of [body.points,[...body.points].reverse()]){
        trials++
        const known=manual?.collector.id===p.collector.id&&manual.way===p.way?manual:undefined
        const owner=allowed?level.rooms.find(r=>r.id===body.room)??room:room
        for(const c of connectBody(level,owner,{...body,points},p,[...existing,...out,...bodies.slice(i+1)],collectors,rich,known,
          priority?t=>priority(body,t):undefined)){
          out.push(c);usedPorts.add(key)
          if(go(i+1))return true
          usedPorts.delete(key);out.pop()
        }
      }
    }
    return false
  }
  go(0)
  return valid
}

export function calculateRoom(level:HouseLevel,room:HouseRoom,kept:Circuit[],collectors:Collector[],settings:EngineOptions={},
  onStage?:(phase:Stage['phase'],found?:number)=>void,offer?:(layouts:Layout[])=>void,previous:Circuit[]=[]):AutoResult{
  const profile=settings.profile??'balanced',mode=settings.connection??'draft'
  const balance:BalanceOptions|undefined=settings.balance??(profile==='even'?{scope:'room',tolerance:room.heat.tolerance}:undefined)
  const strategy=roomStrategy(level,room)
  const saved=kept.filter(r=>r.level===level.id&&circuitInRoom(r,room.id))
  const eligible=collectors.filter(c=>c.level===level.id&&(!(settings.collectorId||room.collectorId)||c.id===(settings.collectorId||room.collectorId)))
  const compatible=eligible.filter(c=>c.diameter===room.heat.diameter)
  const ports=freePorts(compatible,level.id,kept,settings.firstWay??1)
  const old=previous.filter(c=>c.level===level.id&&c.room===room.id)
  const unchanged=['diameter','tubeWall','material','product','bendMethod','radius','height','inner','outer','gost70834','step'] as const
  const reusable=(!room.heat.count||old.length+saved.length===room.heat.count)&&old.every(c=>
    unchanged.every(key=>c.settings[key]===room.heat[key])&&
    (room.heat.pattern==='auto'||room.heat.pattern==='mixed'||room.heat.pattern===c.settings.pattern))?old:[]
  onStage?.('pattern')
  const findings=checkHeatSettings(room.heat,room.zones.flatMap(z=>z.type==='pitch'&&z.step?[z.step]:[]))
  if(findings.some(f=>f.severity==='block')){
    const messages=findings.map(f=>f.message)
    return {circuits:[],rooms:[{room:room.id,level:level.id,name:room.name,complete:false,lengthsVerified:false,step:room.heat.step,
      coverage:measureCoverage(level,room,saved,collectors),messages}],complete:false,messages,replaced:[]}
  }
  const reference=references(level,room,kept,collectors,undefined,strategy)
  const variants=bestBodies(level,room,reference,kept,collectors,profile,balance,reusable)
  const safest=variants.filter(v=>v.seams===variants[0]?.seams)
  const fewest=Math.min(...safest.map(v=>v.circuits.length))
  const selected=balance&&balance.target===undefined?safest.find(v=>v.circuits.length===fewest):variants[0]
  const connectedChoices:Layout[]=[]
  const decisions:string[]=[]
  const seenLayouts=new Set<string>()
  const recordConnected=(layout:Layout)=>{
    const key=JSON.stringify(layout.circuits.map(({collector,way,points,feed,back})=>[collector,way,points,feed,back]))
    if(seenLayouts.has(key))return
    seenLayouts.add(key);connectedChoices.push(layout)
  }
  let chosen=selected,blocked=''
  if(mode==='required'){
    onStage?.('leads',selected?.circuits.length)
    if(saved.some(c=>!c.collector||!c.way))blocked='В комнате есть сохранённые контуры без назначения. Подключите их или подтвердите замену.'
    else if(!eligible.length)blocked='У комнаты нет доступного коллектора. Назначьте коллектор на этом этаже.'
    else if(!compatible.length)blocked='На выбранных коллекторах нет пары для трубы Ø'+room.heat.diameter+' мм. Проверьте размер подключения.'
    else if(!ports.length&&(!selected||selected?.circuits.length>0))blocked='Нет свободных пар. Освободите выход, измените назначение комнаты или добавьте коллектор.'
    else if(selected?.circuits.length===0)chosen=selected
    else{
      // Direct routes come first. For ambiguous links the visibility search
      // uses the existing tubes and the open, marked passage polygons.
      const attempt=(rich:boolean)=>{
        const slots=variants.filter(v=>v.circuits.length<=ports.length)
        const withDrafts=balance?[...new Set([...slots.slice(0,8),...slots.filter(v=>v.seams>0).slice(0,3)])]:slots
        for(const layout of withDrafts.slice(0,rich?3:balance?11:6)){
          for(const connected of attachLayout(level,room,layout.circuits,ports,kept,collectors,rich,settings.manual,rich?1:balance?3:2)){
            const checked=validate(level,{...room,heat:{...room.heat,step:layout.step}},connected,kept,collectors,profile,balance)
            if(checked)recordConnected(checked)
          }
          if(connectedChoices.length>=(balance?10:4))break
        }
      }
      // Include the already installed geometry when it is still a valid
      // solution to the same request. A rerun may improve it or keep it.
      if(reusable.length&&reusable.every(c=>ports.some(p=>p.collector.id===c.collector&&p.way===c.way))){
        const checked=validate(level,room,reusable,kept,collectors,profile,balance)
        if(checked)recordConnected(checked)
      }
      attempt(false)
      if(!connectedChoices.length||balance){
        for(const col of compatible.slice(0,3)){
          if(connectedChoices.length>5)break
          if(!ports.some(p=>p.collector.id===col.id))continue
          const manual=settings.manual?.collector.id===col.id?settings.manual:{collector:col,way:settings.firstWay??1}
          const old=references(level,room,kept,collectors,manual,strategy)
          if(old.complete&&old.rooms[0].lengthsVerified){
            const attached=validate(level,{...room,heat:{...room.heat,step:old.rooms[0].step}},old.circuits,kept,collectors,profile,balance)
            if(attached)recordConnected(attached)
            if(connectedChoices.length&&!balance)break
          }
        }
      }
      if(!connectedChoices.length)attempt(true)
      const measured=(layout:Layout)=>layout.traces.map(t=>t.total/1000)
      const acceptable=(layout:Layout)=>{
        if(!balance||!layout.traces.length)return 0
        const values=measured(layout)
        return Number(Math.max(...values)-Math.min(...values)>balance.tolerance+1e-6||
          balance.target!==undefined&&values.some(v=>Math.abs(v-balance.target!)>balance.tolerance+1e-6))
      }
      const seamCount=Math.min(...connectedChoices.map(a=>a.seams))
      const unambiguous=connectedChoices.filter(a=>a.seams===seamCount)
      const fewestConnected=Math.min(...unambiguous.map(a=>a.circuits.length))
      const ranked=balance&&balance.target===undefined?unambiguous.filter(a=>a.circuits.length===fewestConnected):unambiguous
      const attached=ranked.sort((a,b)=>acceptable(a)-acceptable(b)||a.cost-b.cost)[0]
      if(attached){
        chosen=attached
        if(attached.seams)blocked='Вариант пересекает размеченный шов без гильзы. Проверьте переход перед монтажным выпуском.'
        if(balance&&connectedChoices.some(c=>c.seams>attached.seams&&balanceCost(c.traces,balance)<balanceCost(attached.traces,balance)-.01)){
          decisions.push('У варианта с меньшей разницей длин есть переход через шов без гильзы. Сохранён вариант с обозначенными переходами.')
        }
      }
      else if(selected&&ports.length<selected.circuits.length)blocked='Для найденной раскладки требуется '+selected.circuits.length+' пар, доступно '+ports.length+'. Выберите другие коллекторы или измените число пар.'
      else if(selected)blocked='Поиск не нашёл обе непрерывные подводки в пределах длины и радиуса. Проверьте проходы, коридоры подводок и соседние трубы.'
    }
  }
  if(!chosen){
    reference.rooms[0].level=level.id
    if(blocked){reference.complete=false;reference.rooms[0].complete=false;reference.rooms[0].messages.unshift(blocked)}
    return reference
  }
  onStage?.('coverage',chosen.circuits.length)
  const results=chosen.circuits,all=[...saved,...results],step=chosen.step
  const coverage=measureCoverage(level,{...room,heat:{...room.heat,step}},all,collectors)
  const connected=all.length>0&&all.every(c=>{
    const col=collectors.find(x=>x.id===c.collector)
    const q=circuitTrace(c,level,col)
    return q.feed>0&&q.back>0&&!q.errors.length
  })
  const complete=coverage.missed===0&&coverage.checked>0&&!blocked&&(mode==='draft'||connected)
  const messages=findings.filter(f=>f.severity==='warning').map(f=>f.message)
  if(blocked)messages.push(blocked)
  else if(chosen.seams)messages.push('В раскладке есть переход через размеченный шов без гильзы.')
  if(!connected&&mode==='draft')messages.push('Предварительная укладка. Для полной длины и закупки проложите подводки.')
  if(room.heat.pattern!=='auto'&&results.some(c=>c.settings.pattern!==room.heat.pattern))messages.push('Предложена схема '+[...new Set(results.map(c=>patternLabels[c.settings.pattern]))].join(', ')+'. Схема применяется после подтверждения.')
  if(step!==room.heat.step)messages.push('Предложен шаг '+step+' мм. Проверьте его перед применением.')
  const small=chosen.traces.filter(t=>t.total/1000<short(room)).length
  if(small&&area(room.outline)>4e6)messages.push('Осталось '+small+' трасс короче '+short(room)+' м. Среди проверенных соединений и переразбиений полностью допустимое объединение не найдено.')
  if(complete){
    const patterns=[...new Set(results.map(c=>patternLabels[c.settings.pattern]))]
    if(patterns.length)decisions.push(patterns.join(', ')+' · направлений в допустимых вариантах '+new Set(variants.flatMap(v=>v.circuits.map(c=>c.settings.angle))).size+
      ' · вариантов полного покрытия '+variants.length+'.')
    if(reusable.length>results.length){
      decisions.push('Существующие осевые трассы проверены. Новый вариант уменьшил количество заменяемых контуров с '+reusable.length+' до '+results.length+'.')
    }else if(reference.complete&&reference.circuits.length>results.length){
      decisions.push('Найденная трассировка сократила число контуров с '+reference.circuits.length+' до '+results.length+' при полном покрытии.')
    }
    if(connectedChoices.length){
      const lead=chosen.traces.reduce((s,t)=>s+t.feed+t.back,0)/1000
      decisions.push('Сравнено вариантов с проверенными подводками · '+connectedChoices.length+'. Общая длина подводок выбранных контуров '+fmt(lead)+' м.')
    }
  }
  if(complete)offer?.(connectedChoices.length?[...new Set([chosen,...connectedChoices])].slice(0,7):[chosen,...variants.filter(v=>v!==chosen).slice(0,5)])
  const reports=balance?balanceReport([level],all,collectors,balance,settings.collectorId,c=>complete&&!!c.way):undefined
  return {circuits:results,complete,rooms:[{room:room.id,level:level.id,name:room.name,step,coverage,messages,decisions,lengthsVerified:connected,complete}],messages,replaced:[],balance:reports}
}

export type HeatingSelection={level:HouseLevel;rooms:HouseRoom[]}
const roomKey=(level:string,room:string)=>level+'/'+room
type RoomAlternatives={level:HouseLevel;room:HouseRoom;choices:Layout[]}
export function planHeating(selection:HeatingSelection[],existing:Circuit[],collectors:Collector[],settings:EngineOptions,
  replaceIds:string[],progress?:(state:Stage)=>void):AutoResult{
  if(settings.profile==='coil')return planWholeSpools(selection,existing,collectors,settings,replaceIds,progress,{
    draft:(level,room,kept,collectors,offer,previous)=>calculateRoom(level,room,kept,collectors,{connection:'draft'},
      undefined,layouts=>offer(layouts.map(q=>q.circuits)),previous),
    connect:attachLayout,make:makeCircuits,
  })
  const levels=selection.map(s=>s.level),requested=selection.flatMap(({level,rooms})=>rooms.map(room=>({level,room})))
  const codes=new Set(requested.map(({level,room})=>roomKey(level.id,room.id))),ids=new Set(replaceIds)
  // A room-by-room recalculation retains a shared route as a single pipe.
  const replaced=existing.filter(c=>!c.shared&&codes.has(roomKey(c.level,c.room))&&ids.has(c.id)).map(c=>c.id)
  const retained=existing.filter(c=>!replaced.includes(c.id)),staged:Circuit[]=[]
  const result:AutoResult={circuits:[],rooms:[],complete:requested.length>0,messages:[],replaced}
  const alternatives:RoomAlternatives[]=[]
  const collectorMap=new Map(collectors.map(c=>[c.id,c]))
  const levelMap=new Map(levels.map(l=>[l.id,l]))
  const balance=settings.balance
  // Routes crossing a service space are assigned before the heating of that space.
  const order=[...requested].sort(({room:a},{room:b})=>Number(a.zones.some(z=>z.type==='leads'))-Number(b.zones.some(z=>z.type==='leads'))||
    Number(!!b.collectorId)-Number(!!a.collectorId))
  order.forEach(({level,room},done)=>{
    const trial=calculateRoom(level,room,[...retained,...staged],collectors,settings,
      (phase,found)=>progress?.({done,total:order.length,room:room.name,phase,found}),
      choices=>{if(balance&&choices.length>1)alternatives.push({level,room,choices})},
      existing.filter(c=>replaced.includes(c.id)&&c.level===level.id&&c.room===room.id))
    result.rooms.push(...trial.rooms);result.circuits.push(...trial.circuits)
    result.complete&&=trial.complete
    if(trial.complete)staged.push(...trial.circuits)
    progress?.({done:done+1,total:order.length,room:room.name,phase:'done',found:trial.circuits.length})
  })
  const kept=retained.filter(c=>circuitRooms(c).some(id=>codes.has(roomKey(c.level,id))))
  const objective=(circuits:Circuit[])=>{
    if(!balance)return 0
    const all=[...kept,...circuits]
    const scores=balanceReport(levels,all,collectors,balance,settings.collectorId)
    const length=all.reduce((sum,c)=>{
      const l=levelMap.get(c.level),col=c.collector?collectorMap.get(c.collector):undefined
      return sum+(l?circuitTrace(c,l,col).total:0)
    },0)
    const delta=scores.reduce((n,s)=>n+20*(s.circuits-s.measured)+4*(s.difference??0)+(s.deviation??0)*3+
      Math.max(0,(s.difference??0)-balance.tolerance)*6,0)
    return delta+all.length*5+length*.00024
  }
  if(balance&&balance.scope!=='room'&&settings.connection==='required'&&result.complete&&alternatives.length){
    progress?.({done:order.length,total:order.length,phase:'balance'})
    let score=objective(result.circuits),exchanged=0
    for(let pass=0;pass<2;pass++){
      for(const {level,room,choices} of alternatives){
        const rest=result.circuits.filter(c=>roomKey(c.level,c.room)!==roomKey(level.id,room.id))
        for(const choice of choices){
          const rooms=[...rest,...choice.circuits],next=objective(rooms)
          if(next>=score-.0001)continue
          const whole=[...retained,...rooms]
          if(choice.circuits.some(c=>loopCheck(c,level,collectorMap.get(c.collector??''),whole,collectors).issues.some(i=>i.blocking||i.code==='joint')))continue
          result.circuits=rooms;score=next;exchanged++
          const summary=result.rooms.find(q=>q.level===level.id&&q.room===room.id)!
          summary.step=choice.step
          summary.coverage=measureCoverage(level,{...room,heat:{...room.heat,step:choice.step}},whole,collectors)
          summary.decisions=['Сравнение полного метража группы выбрало другой допустимый вариант в этой комнате.']
        }
      }
    }
    if(exchanged)result.messages.push('На этапе выравнивания группы обновлено вариантов · '+exchanged+'.')
  }
  if(balance){
    const output=[...kept,...result.circuits],verified=new Set<string>()
    for(const c of output){
      const level=levelMap.get(c.level),col=collectorMap.get(c.collector??'')
      if(level&&col&&!loopCheck(c,level,col,[...retained,...result.circuits],collectors).issues.some(i=>i.blocking||i.code==='joint'))verified.add(c.id)
    }
    result.balance=balanceReport(levels,output,collectors,balance,settings.collectorId,c=>verified.has(c.id))
    if(!result.complete)for(const group of result.balance)group.reached=false
    if(result.balance.some(b=>!b.reached&&b.measured>1)){
      result.messages.push('Допуск не выдержан в проверенных разбиениях и назначениях пар. На плане показан допустимый вариант с рассчитанной разницей.')
    }
  }
  return result
}

export function planHouseFloor(level:HouseLevel,rooms:HouseRoom[],existing:Circuit[],collectors:Collector[],settings:EngineOptions,
  replaceIds:string[],progress?:(state:Stage)=>void):AutoResult{
  return planHeating([{level,rooms}],existing,collectors,settings,replaceIds,progress)
}
