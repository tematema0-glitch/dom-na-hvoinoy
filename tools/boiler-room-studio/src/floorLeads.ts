import { type Point } from './model'
import { type Circuit, type Collector, type HouseLevel, type HouseRoom, box2, collectorPort, dist2, distanceToLine, edges, gap, inside } from './house'
import { circuitTrace, floorSegmentGap, floorTrace, leadObstacles, lengthLimit, loopCheck, pipeSegments, type Trace } from './floorHeat'

type Guard={a:Point;b:Point;clearance:number}
type Port={collector:Collector;way:number}
const xy=(v:number[]):Point=>[v[0],v[2]]
const midpoint=(a:Point,b:Point):Point=>[(a[0]+b[0])/2,(a[1]+b[1])/2]
const key=(q:Point)=>q.map(n=>n.toFixed(1)).join(',')
const trim=(a:Point,b:Point,mm:number):Point=>{
  const d=dist2(a,b)||1
  return [a[0]+(b[0]-a[0])*mm/d,a[1]+(b[1]-a[1])*mm/d]
}
const inBox=(p:Point,box:ReturnType<typeof box2>,pad:number)=>p[0]>=box.x-pad&&p[0]<=box.right+pad&&p[1]>=box.z-pad&&p[1]<=box.back+pad

export function freePorts(collectors:Collector[],levelId:string,used:Circuit[],first=1){
  return collectors.filter(c=>c.level===levelId).flatMap(collector=>Array.from({length:collector.ways},(_,i)=>i+1)
    .filter(way=>way>=first&&!used.some(c=>c.collector===collector.id&&c.way===way)).map(way=>({collector,way})))
}

function bends(a:Point,b:Point,c:Point,r:number){
  const u=dist2(a,b),v=dist2(b,c)
  if(u<.01||v<.01)return Infinity
  const cos=((b[0]-a[0])*(c[0]-b[0])+(b[1]-a[1])*(c[1]-b[1]))/(u*v)
  return cos>.999999?0:cos<-.999999?Infinity:r*Math.sqrt(Math.max(0,1-cos)/(1+cos))
}

function traceGuards(circuits:Circuit[],level:HouseLevel,collectors:Collector[],height:number,d:number){
  const list:Guard[]=[]
  for(const c of circuits){
    if(c.level!==level.id)continue
    const t=circuitTrace(c,level,collectors.find(q=>q.id===c.collector))
    if(t.errors.length)continue
    for(const s of pipeSegments(t)){
      const cMin=Math.min(s.a[1],s.b[1]),cMax=Math.max(s.a[1],s.b[1])
      const clearance=(d+c.settings.diameter)/2+(s.section==='body'?0:c.jacket??0)+1.1
      if(cMin-clearance>height||cMax+clearance<height)continue
      list.push({a:xy(s.a),b:xy(s.b),clearance})
    }
  }
  return list
}

export function makeLeadRouter(level:HouseLevel,diameter:number,radius:number) {
  const obstacles=leadObstacles(level),clear=diameter/2+1.2
  const transits=level.rooms.flatMap(r=>r.zones.filter(q=>q.type==='leads').map(q=>q.outline))
  const portals:Point[]=[]
  const push=(p:Point)=>{if(inside(p,level.outline))portals.push(p)}
  for(const p of level.passages){
    if(p.kind==='window'||p.width<=2*clear)continue
    const near=obstacles.walls.filter(w=>distanceToLine(p.at,w.a,w.b)<Math.max(15,level.wall*.32))
    for(const {a,b,width} of near){
      const len=dist2(a,b)
      const dx=(b[0]-a[0])/len,dz=(b[1]-a[1])/len,reach=Math.max(radius+12,width/2+clear+radius)
      const run=Math.min(p.width/2-clear-1,Math.max(diameter*1.6,23))
      for(const lane of [0,-run,run])for(const side of [-1,1]){
        push([p.at[0]+dx*lane-side*dz*reach,p.at[1]+dz*lane+side*dx*reach])
      }
    }
  }
  for(const poly of transits){
    const g=box2(poly),center:Point=[(g.x+g.right)/2,(g.z+g.back)/2]
    push(center)
    for(const v of poly)push(trim(v,center,Math.min(dist2(v,center)/2,radius*1.2)))
  }
  // The perimeter between the wall and its specified heating offset can
  // carry return leads. Add corner nodes on both sides of each partition.
  for(const r of level.rooms)for(const [i,v] of r.outline.entries()){
    const prev=r.outline[(i+r.outline.length-1)%r.outline.length],next=r.outline[(i+1)%r.outline.length]
    const a=trim(v,prev,1),b=trim(v,next,1)
    for(const span of [clear+Math.max(5,radius*.2),clear+radius*.7]){
      for(const sign of [-1,1]){
        const p:Point=[v[0]+sign*span*(a[0]+b[0]-2*v[0]),v[1]+sign*span*(a[1]+b[1]-2*v[1])]
        if(inside(p,r.outline))push(p)
      }
    }
  }
  for(const w of obstacles.walls.filter(w=>w.width>0)){
    const d=dist2(w.a,w.b),dx=(w.b[0]-w.a[0])/d,dz=(w.b[1]-w.a[1])/d,pad=w.width/2+clear+radius
    for(const [x,z] of [w.a,w.b])for(const f of [-1,1])for(const g of [-1,1])push([x+pad*(f*dx-g*dz),z+pad*(f*dz+g*dx)])
  }

  function search(start:Point,target:Point,after:Point,guards:Guard[],bias:number){
    const stretch=dist2(start,target)
    const hull=box2([start,target])
    const middle=midpoint(start,target)
    const candidates=[...new Map(portals.filter(p=>inBox(p,hull,Math.max(2400,stretch*.65))).map(p=>[key(p),p])).values()]
      .sort((a,b)=>dist2(start,a)+dist2(target,a)-dist2(start,b)-dist2(target,b))
      .slice(0,65)
    const projected=([x,z]:Point):Point[]=>[[x,start[1]],[start[0],z],[x,target[1]],[target[0],z]]
    const nodes=[start,target,...new Map([...candidates,...projected(target),...candidates.slice(0,13).flatMap(projected),middle]
      .filter(p=>inside(p,level.outline)&&dist2(p,start)>3&&dist2(p,target)>3).map(p=>[key(p),p])).values()]
    const edgeCache=new Map<string,boolean>()
    const clearLine=(i:number,j:number)=>{
      const id=Math.min(i,j)+':'+Math.max(i,j)
      const cached=edgeCache.get(id);if(cached!==undefined)return cached
      const a=nodes[i],b=nodes[j],span=box2([a,b])
      const hit=guards.some(g=>!(Math.max(g.a[0],g.b[0])<span.x-g.clearance||Math.min(g.a[0],g.b[0])>span.right+g.clearance||
        Math.max(g.a[1],g.b[1])<span.z-g.clearance||Math.min(g.a[1],g.b[1])>span.back+g.clearance)&&floorSegmentGap(a,b,g.a,g.b)<g.clearance)
      const ok=!hit&&obstacles.legal(a,b,clear)
      edgeCache.set(id,ok);return ok
    }
    type State={path:number[];score:number;length:number;tangent:number}
    const queue:State[]=[{path:[0],score:stretch,length:0,tangent:radius}],known=new Map<string,number>()
    for(let attempts=0;attempts<620&&queue.length;attempts++){
      queue.sort((a,b)=>b.score-a.score)
      const q=queue.pop()!,i=q.path.at(-1)!,past=q.path.at(-2)
      if(i===1)return q.path.slice(1,-1).map(index=>nodes[index])
      if(q.path.length>10)continue
      const current=nodes[i],previous=past===undefined?undefined:nodes[past]
      for(let j=1;j<nodes.length;j++){
        if(j===i||q.path.includes(j))continue
        const next=nodes[j],len=dist2(current,next)
        if(len<diameter*.8||!clearLine(i,j))continue
        const turn=previous?bends(previous,current,next,radius):radius
        if(previous&&q.tangent+turn>dist2(previous,current)+.01)continue
        if(turn+(j===1?bends(current,target,after,radius):0)>len+.01)continue
        const insideService=transits.some(poly=>inside(midpoint(current,next),poly))
        const length=q.length+len*(insideService?.91:1)+turn*.42+(bias===0?0:Math.abs(next[bias>0?0:1]-current[bias>0?0:1])*.1)
        const edge=i+':'+j
        if(length>=(known.get(edge)??Infinity)-.01)continue
        known.set(edge,length);queue.push({path:[...q.path,j],length,score:length+dist2(next,target)*.88,tangent:turn})
      }
    }
  }

  function alternatives(body:Point[],port:Point,guards:Guard[],rich:boolean){
    const target=body[0],after=body[1],reach=radius+13,stub=trim(target,after,-reach)
    const raw:(Point[]|undefined)[]=[undefined,[stub],[[stub[0],port[1]],stub],[[port[0],stub[1]],stub],
      [[target[0],port[1]]],[[port[0],target[1]]]]
    if(rich){
      for(const bias of [0,1,-1]){
        const found=search(port,target,after,guards,bias)
        if(found)raw.push(found)
      }
      const shifted=search(port,stub,target,guards,0)
      if(shifted)raw.push([...shifted,stub])
    }
    const unique=new Map<string,Point[]>()
    for(const points of raw){
      const path=(points??[]).filter((p,i,row)=>dist2(p,i?row[i-1]:port)>.02&&dist2(p,target)>.02)
      if(path.some(p=>!inside(p,level.outline)))continue
      const line=[port,...path,target]
      if(line.slice(1).some((p,i)=>!obstacles.legal(line[i],p,clear-.8)))continue
      if(!floorTrace([...line,after],radius).errors.length)unique.set(path.map(key).join(';'),path)
    }
    return [...unique.values()]
  }
  return alternatives
}

export function connectBody(level:HouseLevel,room:HouseRoom,c:Circuit,port:Port,used:Circuit[],collectors:Collector[],
  rich=false,manual?:{feed?:Point[];back?:Point[]},priority?:(trace:Trace)=>number){
  const {collector,way}=port,route=makeLeadRouter(level,c.settings.diameter,c.settings.radius)
  const body=c.points, reversed=[...body].reverse(),p=xy(collectorPort(collector,way)),q=xy(collectorPort(collector,way,true))
  const height=(room.elevation??0)+c.settings.height
  const guards=rich?traceGuards(used,level,collectors,height,c.settings.diameter):[]
  if(rich){
    // Its own entry/exit remain open at the physical radius of the tube.
    const clearance=2*c.settings.radius
    const own=traceGuards([c],level,collectors,height,c.settings.diameter)
    guards.push(...own.filter(g=>![body[0],body.at(-1)!].some(t=>distanceToLine(t,g.a,g.b)<clearance)))
  }
  const head=manual?.feed?.length?[manual.feed]:route(body,p,guards,rich)
  const tail=manual?.back?.length?[[...manual.back].reverse()]:route(reversed,q,guards,rich)
  const candidates:{c:Circuit;cost:number;rank:number}[]=[]
  for(const feed of head.slice(0,10))for(const back of tail.slice(0,10)){
    const proposed={...c,collector:collector.id,way,feed,back:[...back].reverse()}
    const check=loopCheck(proposed,level,collector,used,collectors)
    if(check.issues.some(i=>i.blocking)||check.trace.total>lengthLimit(c.settings))continue
    candidates.push({c:proposed,cost:check.trace.feed+check.trace.back+(feed.length+back.length)*35,rank:priority?.(check.trace)??0})
  }
  return candidates.sort((a,b)=>a.rank-b.rank||a.cost-b.cost).slice(0,4).map(a=>a.c)
}
