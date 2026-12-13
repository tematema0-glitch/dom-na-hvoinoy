import type { Point } from './model'
import { type Circuit, type Collector, type HouseLevel, type HouseRoom, collectorPort, dist2, edges } from './house'
import { floorDomain } from './floorCoverage'
import { floorTrace } from './floorHeat'
import { openingLocal, openingPoint, type SharedOpening } from './floorShared'

// Normal coordinates of parallel bands. Both sides of each divider use
// the same lanes so that moving a divider keeps the design pitch invariant.
export type StripFrame={angle:number;left:number;right:number;lanes:number[];gap:number;world:(p:Point)=>Point}
export type StripDesign={frame:StripFrame;dividers:number[];flips:number[]}

export function stripFrames(level:HouseLevel,room:HouseRoom):StripFrame[]{
  if(room.outline.length!==4||room.zones.length||room.heat.step<2*room.heat.radius)return []
  const [a,b]=edges(room.outline)[0],angle=Math.atan2(b[1]-a[1],b[0]-a[0])*180/Math.PI,s=room.heat
  return [angle,angle+90].flatMap(angle=>{
    const d=floorDomain(level,room,angle),sweep=floorDomain(level,room,angle+90)
    const spans=d.slice((d.bounds.z+d.bounds.back)/2).flatMap(q=>q.ranges)
    const depths=sweep.slice((sweep.bounds.z+sweep.bounds.back)/2).flatMap(q=>q.ranges)
    if(d.angular||spans.length!==1||depths.length!==1)return []
    const [left,right]=spans[0],middle=(d.bounds.z+d.bounds.back)/2
    const length=depths[0][1]-depths[0][0]-.66,count=Math.ceil(length/s.step),center=(depths[0][0]+depths[0][1])/2
    if(count<2||count>96)return []
    const min=center-(count-1)*s.step/2,lanes=Array.from({length:count},(_,i)=>min+i*s.step)
    if(!lanes.every(z=>d.slice(z).some(q=>q.ranges.some(([l,r])=>l<=left+.29&&r>=right-.29))))return []
    // A rotation by 90 degrees maps the length coordinate of the other
    // frame to the transverse coordinate of this frame.
    if(Math.abs(middle-center)>Math.max(s.outer,s.inner)+2)return []
    return [{angle,left:left+.33,right:right-.33,lanes,gap:(s.diameter+.8)/2,world:d.world}]
  })
}

export function stripPaths({frame,dividers,flips}:StripDesign,radius:number):Point[][]|undefined{
  const {left,right,gap,lanes,world}=frame,marks=[left,...dividers,right]
  const paths:Point[][]=[]
  for(let i=1;i<marks.length;i++){
    const l=marks[i-1]+(i>1?gap:0),r=marks[i]-(i<marks.length-1?gap:0)
    if(r-l<2*radius+.3)return
    const flip=flips[i-1]??0
    const rows=flip&2?[...lanes].reverse():lanes
    paths.push(rows.flatMap((z,j)=>((j+flip)&1?[[r,z],[l,z]]:[[l,z],[r,z]]) as Point[]).map(world))
  }
  return paths
}

export function* spoolStrips(level:HouseLevel,room:HouseRoom,collectors:Collector[],target:number,limit:number){
  const {heat:s}=room
  if(target<=0||limit<=0)return
  for(const frame of stripFrames(level,room)){
    const {left,right,lanes,gap,world}=frame,n=lanes.length
    const bends=(n-1)*(s.step-s.radius*(4-Math.PI))
    const width=right-left,start=world([left,lanes[0]]),end=world([right,lanes.at(-1)!])
    const closest=(p:Point)=>Math.min(...collectors.map(c=>{
      const port=collectorPort(c,1);return dist2(p,[port[0],port[2]])+Math.abs(port[1]-(room.elevation??0)-s.height)
    }))
    const head=closest(start),tail=closest(end)
    const nominal=Math.max(s.radius*2+.3,(target-bends)/n),perStrip=nominal+2*gap
    const lower=Math.max(1,Math.ceil((n*width+bends)/limit-.015))
    for(const count of s.count?[s.count]:[lower,...lower<8?[lower+1]:[]]){
      if(count<2||count>12||width<count*(2*s.radius+2*gap))continue
      for(const fromRight of [false,true]){
        const near=Number.isFinite(head+tail)?Math.min(head,tail)*2:0
        const estimates=[near+450,Math.max(0,near-350),near+1600,(head+tail)*.75,720,0].filter(Number.isFinite)
        for(const lead of estimates){
          const span=Math.min(perStrip,Math.max(2*s.radius+2*gap+.4,(target-bends-lead)/n+2*gap))
          const full=Math.min(count-1,Math.max(1,Math.floor((width-(count-1)*(2*s.radius+2*gap))/Math.max(1,span-2*s.radius-2*gap))))
          const remaining=(width-full*span)/(count-full)
          if(remaining<2*s.radius+gap*2-.1||(remaining-gap)*n+bends>limit+100)continue
          const widths=Array.from({length:count},(_,i)=>i<full?span:remaining)
          if(fromRight)widths.reverse()
          let x=left
          const dividers=widths.slice(0,-1).map(w=>(x+=w))
          for(const flip of [0,2])yield {frame,dividers,flips:widths.map((_,i)=>(i%2)^flip)} satisfies StripDesign
        }
      }
    }
  }
}

export function* joinThroughOpening(a:Circuit,b:Circuit,o:SharedOpening):Generator<Point[]>{
  const {radius,diameter,inner}=a.settings,margin=diameter/2+2
  const clamp=(x:number)=>Math.min(o.max-margin,Math.max(o.min+margin,x))
  const reach=Math.max(inner+radius+diameter,2*radius+5)
  for(const from of [a.points,[...a.points].reverse()])for(const to of [b.points,[...b.points].reverse()]){
    const p=from.at(-1)!,q=to[0],A=openingLocal(o,p),B=openingLocal(o,q)
    if(A[1]*B[1]>=0||dist2(p,o.origin)+dist2(q,o.origin)>5500)continue
    const side=Math.sign(A[1])
    const joins:Point[][]=[[]]
    for(const center of [clamp((A[0]+B[0])/2),clamp(A[0]),clamp(B[0]),0,clamp(o.min*.55),clamp(o.max*.55)]){
      const x=openingPoint(o,center,side*reach),y=openingPoint(o,center,-side*reach)
      const align=(u:Point,v:Point):Point=>openingPoint(o,u[0],v[1])
      joins.push([x,y],[align(A,[center,side*reach]),x,y],[x,y,align(B,[center,-side*reach])],
        [align([center,0],A),x,y,align([center,0],B)],
        [align(A,[center,side*reach]),x,y,align(B,[center,-side*reach])])
    }
    for(const middle of joins){
      const points=[...from,...middle,...to].filter((p,i,row)=>i===0||dist2(p,row[i-1])>.02)
      if(!floorTrace(points,radius).errors.length)yield points
    }
  }
}
