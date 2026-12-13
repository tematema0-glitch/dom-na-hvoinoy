import { type Point,type Vec,distance,lerp } from './model'
import { type Circuit,type Collector,type HeatSettings,type House,type HouseLevel,type HouseRoom,collectorPort,crosses,distanceToLine,edges,gap,inside } from './house'
import { checkHeatSettings } from './floorRules'
import { openingLocal, shareRoomSettings, sharedOpenings, throughOpening } from './floorShared'

type Section='body'|'feed'|'back'
type Line={type:'line';a:Vec;b:Vec;length:number;section:Section}
type Arc={type:'arc';a:Vec;b:Vec;center:Vec;basis:Vec;side:Vec;angle:number;radius:number;length:number;section:Section}
export type Curve=Line|Arc
export type Trace={parts:Curve[];body:number;feed:number;back:number;total:number;errors:string[]}
export type HeatIssue={code:string;message:string;at?:Point;blocking:boolean}
export type Checked={trace:Trace;issues:HeatIssue[]}
type StrokePoint={at:Vec;section:Section}
const add=(a:Vec,b:Vec,k=1)=>a.map((v,i)=>v+k*b[i]) as Vec
const sub=(a:Vec,b:Vec)=>add(a,b,-1)
const mul=(a:Vec,n:number)=>a.map(x=>x*n) as Vec
const dot=(a:Vec,b:Vec)=>a.reduce((n,v,i)=>n+v*b[i],0)
const unit=(v:Vec)=>mul(v,1/(Math.hypot(...v)||1))
const plane=(p:Vec):Point=>[p[0],p[2]]
export const validHeating=(s:HeatSettings)=>s.step>=s.diameter&&s.radius>=s.diameter/2&&s.tubeWall>0&&s.diameter>2*s.tubeWall&&s.reserve>=0&&s.spool>s.reserve
export const lengthLimit=(s:HeatSettings)=>Math.max(0,Math.min(s.spool-s.reserve,s.target))*1000

// The saved vertices describe construction axes. Tangent lines and circular fillets
// are derived once, with the same radii for drawing, validation and takeoff.
export function roundedTrace(raw:StrokePoint[],radius:number):Trace{
  const pts=raw.filter((q,i)=>i===0||distance(raw[i-1].at,q.at)>.001)
  const errors:string[]=[],parts:Curve[]=[]
  const corner:(Arc|undefined)[]=[]
  for(let i=1;i<pts.length-1;i++){
    const a=pts[i-1].at,p=pts[i].at,b=pts[i+1].at,v=unit(sub(p,a)),w=unit(sub(b,p)),c=Math.min(1,Math.max(-1,dot(v,w)))
    if(c>.999999)continue
    if(c<-.999999){errors.push('Разворот в одной точке · узел '+(i+1));continue}
    const angle=Math.acos(c),d=radius*Math.tan(angle/2)
    const start=add(p,v,-d),end=add(p,w,d),n=unit(add(w,v,-c)),center=add(start,n,radius)
    corner[i]={type:'arc',a:start,b:end,center,basis:mul(n,-1),side:v,angle,radius,length:angle*radius,
      section:pts[i].section===pts[i+1].section?pts[i].section:pts[i].section==='body'?pts[i+1].section:pts[i].section}
  }
  for(let i=1;i<pts.length;i++){
    const a=corner[i-1]?.b??pts[i-1].at,b=corner[i]?.a??pts[i].at,axis=sub(pts[i].at,pts[i-1].at)
    const slack=dot(sub(b,a),unit(axis))
    if(slack<-.01)errors.push('Для радиуса '+radius+' мм не хватает длины возле узла '+i)
    else if(slack>.001)parts.push({type:'line',a,b,length:distance(a,b),section:pts[i].section})
    if(corner[i])parts.push(corner[i]!)
  }
  const length=(k:Section)=>parts.filter(s=>s.section===k).reduce((n,v)=>n+v.length,0)
  return {parts,body:length('body'),feed:length('feed'),back:length('back'),total:parts.reduce((n,v)=>n+v.length,0),errors}
}
export function floorTrace(points:Point[],radius:number){
  return roundedTrace(points.map(([x,z])=>({at:[x,0,z],section:'body'})),radius)
}
export function atCurve(c:Curve,t:number):Vec{
  if(t<=0)return c.a
  if(t>=1)return c.b
  if(c.type==='line')return lerp(c.a,c.b,t)
  return add(add(c.center,c.basis,c.radius*Math.cos(t*c.angle)),c.side,c.radius*Math.sin(t*c.angle))
}
export function tracePoints(trace:Trace,maxAngle=Math.PI/24,lineStep=Infinity){
  return trace.parts.flatMap((c,i)=>{
    const n=c.type==='arc'?Math.max(2,Math.ceil(c.angle/maxAngle)):Math.max(1,Math.ceil(c.length/lineStep))
    return Array.from({length:n+(i===0?1:0)},(_,k)=>atCurve(c,(k+(i?1:0))/n))
  })
}
export function circuitTrace(c:Circuit,level:HouseLevel,collector?:Collector){
  const room=level.rooms.find(r=>r.id===c.room)
  const elevation=room?.elevation??0,y=c.settings.height+elevation
  const raw:StrokePoint[]=[]
  const point=(p:Point,section:Section)=>raw.push({at:[p[0],y,p[1]],section})
  const connected=collector&&collector.level===level.id&&Number.isInteger(c.way)&&c.way!>=1&&c.way!<=collector.ways&&c.points.length>=2
  if(connected){
    const a=collectorPort(collector,c.way!)
    raw.push({at:a,section:'feed'});point(plane(a),'feed')
    c.feed?.forEach(p=>point(p,'feed'))
  }
  c.points.forEach((p,i)=>point(p,i===0&&connected?'feed':'body'))
  if(connected){
    c.back?.forEach(p=>point(p,'back'))
    const b=collectorPort(collector,c.way!,true)
    point(plane(b),'back');raw.push({at:b,section:'back'})
  }
  return roundedTrace(raw,c.settings.radius)
}
export function roomClearance(level:HouseLevel,room:HouseRoom,s:HeatSettings,a:Point,b:Point){
  const mid:Point=[(a[0]+b[0])/2,(a[1]+b[1])/2]
  return ((gap(a,level.outline)<1&&gap(b,level.outline)<1&&gap(mid,level.outline)<1)?s.outer:s.inner)+s.diameter/2
}
function segmentGap(a:Point,b:Point,c:Point,d:Point){
  return crosses(a,b,c,d)?0:Math.min(distanceToLine(a,c,d),distanceToLine(b,c,d),distanceToLine(c,a,b),distanceToLine(d,a,b))
}
function segmentGap3(p:Vec,q:Vec,r:Vec,s:Vec){
  const a=sub(q,p),b=sub(s,r),w=sub(p,r),aa=dot(a,a),bb=dot(b,b),ab=dot(a,b),aw=dot(a,w),bw=dot(b,w),den=aa*bb-ab*ab
  const cl=(n:number)=>Math.max(0,Math.min(1,n))
  let x=den>1e-8?cl((ab*bw-bb*aw)/den):0,y=bb?cl((ab*x+bw)/bb):0
  x=aa?cl((ab*y-aw)/aa):0;y=bb?cl((ab*x+bw)/bb):0
  return distance(lerp(p,q,x),lerp(r,s,y))
}
export type HeatSegment={a:Vec;b:Vec;at:number;length:number;section:Section}
export function pipeSegments(trace:Trace):HeatSegment[]{
  let at=0
  return trace.parts.flatMap(c=>{
    const n=c.type==='line'?Math.ceil(c.length/240):Math.max(3,Math.ceil(c.angle/Math.min(Math.PI/24,Math.sqrt(.8/c.radius))))
    return Array.from({length:n},(_,i)=>{
      const a=atCurve(c,i/n),b=atCurve(c,(i+1)/n),l=c.length/n
      const obj={a,b,at,length:l,section:c.section};at+=l;return obj
    })
  })
}
function intersectsPipe(trace:Trace,d:number,jacket:number,others:{trace:Trace;diameter:number;jacket:number}[]){
  const size=220,cells=new Map<string,HeatSegment[]>()
  const cellKeys=(s:HeatSegment,margin:number)=>{
    const xs=Math.floor((Math.min(s.a[0],s.b[0])-margin)/size),xe=Math.floor((Math.max(s.a[0],s.b[0])+margin)/size)
    const ys=Math.floor((Math.min(s.a[2],s.b[2])-margin)/size),ye=Math.floor((Math.max(s.a[2],s.b[2])+margin)/size)
    const k:string[]=[];for(let x=xs;x<=xe;x++)for(let y=ys;y<=ye;y++)k.push(x+':'+y)
    return k
  }
  const dia=(s:HeatSegment,d:number,jacket:number)=>s.section==='body'?d:d+2*jacket
  const own=pipeSegments(trace)
  for(const s of own){
    const found=new Set<HeatSegment>()
    for(const k of cellKeys(s,d+2*jacket))for(const q of cells.get(k)??[])found.add(q)
    for(const q of found){
      const clearance=(dia(s,d,jacket)+dia(q,d,jacket))/2
      if(s.at-q.at-q.length<clearance*1.75)continue
      if(segmentGap3(q.a,q.b,s.a,s.b)<clearance+.05)return plane(s.a)
    }
    for(const k of cellKeys(s,0)){const list=cells.get(k)??[];list.push(s);cells.set(k,list)}
  }
  for(const other of others){
    const maxClearance=(other.diameter+d)/2+jacket+other.jacket
    for(const s of pipeSegments(other.trace)){
      const found=new Set<HeatSegment>()
      for(const k of cellKeys(s,maxClearance))for(const q of cells.get(k)??[])found.add(q)
      for(const q of found)if(segmentGap3(q.a,q.b,s.a,s.b)<(dia(q,d,jacket)+dia(s,other.diameter,other.jacket))/2+.05)return plane(s.a)
    }
  }
}
function hasPass(level:HouseLevel,a:Point,b:Point,l:Point,r:Point,clearance:number,sleeve=false,thickness=0){
  const dx=r[0]-l[0],dz=r[1]-l[1],length=Math.hypot(dx,dz)
  if(length<.01)return false
  const x=dx/length,z=dz/length
  const across=(p:Point)=>(p[1]-l[1])*x-(p[0]-l[0])*z
  const along=(p:Point)=>(p[0]-l[0])*x+(p[1]-l[1])*z
  const t0=across(a),t1=across(b),range=clearance+thickness/2
  const A=along(a),B=along(b)
  let from=0,to=1
  if(Math.abs(t1-t0)>.000001){
    const t=(-range-t0)/(t1-t0),u=(range-t0)/(t1-t0)
    from=Math.min(1,Math.max(0,Math.min(t,u)));to=Math.max(0,Math.min(1,Math.max(t,u)))
  }
  const p=A+(B-A)*from,q=A+(B-A)*to
  const lo=Math.max(0,Math.min(p,q)),hi=Math.min(length,Math.max(p,q))
  return level.passages.some(d=>{
    if(sleeve?d.kind!=='sleeve':d.kind==='window')return false
    if(distanceToLine(d.at,l,r)>Math.max(18,level.wall*.4))return false
    const center=along(d.at),edge=d.width/2-clearance
    return edge>0&&lo>=center-edge&&hi<=center+edge
  })
}export function leadWalls(level:HouseLevel){
  return [...level.rooms.flatMap(r=>edges(r.outline).map(([a,b])=>({a,b,width:0}))),
    ...level.lines.filter(q=>q.kind==='partition').map(q=>({a:q.from,b:q.to,width:q.width}))]
}
export function leadObstacles(level:HouseLevel){
  const walls=leadWalls(level),blocks=level.rooms.flatMap(r=>r.zones.filter(z=>z.type==='exclude'))
  const columns=level.lines.filter(l=>l.kind==='column')
  return {walls,legal(a:Point,b:Point,clearance:number){
    const mid:Point=[(a[0]+b[0])/2,(a[1]+b[1])/2]
    if(![a,mid,b].every(p=>inside(p,level.outline)))return false
    if(walls.some(({a:l,b:r,width})=>segmentGap(a,b,l,r)<clearance+width/2&&!hasPass(level,a,b,l,r,clearance,false,width)))return false
    if(blocks.some(z=>inside(mid,z.outline)||edges(z.outline).some(([l,r])=>segmentGap(a,b,l,r)<Math.max(0,z.offset)+clearance)))return false
    return !columns.some(l=>segmentGap(a,b,l.from,l.to)<l.width/2+clearance)
  }}
}
export const floorSegmentGap=segmentGap
export function loopCheck(c:Circuit,level:HouseLevel,collector?:Collector,otherCircuits:Circuit[]=[],collectors:Collector[]=collector?[collector]:[]):Checked{
  const room=level.rooms.find(r=>r.id===c.room),trace=circuitTrace(c,level,collector),issues:HeatIssue[]=[]
  const put=(code:string,message:string,blocking=true,at?:Point)=>{
    if(!issues.some(i=>i.code===code))issues.push({code,message,blocking,at})
  }
  if(c.points.length<2||!room)put('missing','Требуется помещение и минимум две точки')
  const other=c.shared&&level.rooms.find(r=>r.id===c.shared!.room)
  const opening=other&&room&&shareRoomSettings(room,other)?sharedOpenings(level,room,other).find(p=>p.passage.id===c.shared!.passage):undefined
  if(c.shared&&!opening)put('shared','Проверьте общий проход, параметры укладки и температурную зону двух помещений')
  if(other&&collector&&[room,other].some(r=>r?.collectorId&&r.collectorId!==collector.id))put('assignment','Для двух помещений назначены разные коллекторы')
  if(trace.errors.length)put('radius',trace.errors[0])
  if(!collector||collector.level!==level.id||!Number.isInteger(c.way)||c.way!<1||c.way!>collector.ways||!trace.feed||!trace.back)
    put('unassigned','Назначьте пару коллектора и проверьте обе подводки',false)
  if(collector&&c.way!==undefined&&otherCircuits.some(q=>q.id!==c.id&&q.collector===collector.id&&q.way===c.way))put('assignment','Этот выход коллектора уже занят')
  if(collector&&collector.diameter!==c.settings.diameter)put('diameter','Диаметр выбранной пары коллектора отличается от диаметра контура')
  if(!validHeating(c.settings))put('settings','Проверьте диаметр, толщину стенки, шаг, запас и радиус')
  for(const rule of checkHeatSettings(c.settings).filter(r=>r.severity==='block'))put(rule.id,rule.message)
  if(c.settings.shortLoop!==undefined&&trace.total>0&&trace.total<c.settings.shortLoop*1000)put('short','Длина ниже выбранного порога '+c.settings.shortLoop+' м',false)
  const maxLength=c.origin==='manual'&&!c.settings.hard?(c.settings.spool-c.settings.reserve)*1000:lengthLimit(c.settings)
  if(trace.total>maxLength+.00001)put('length','Длина превышает меньший из пределов: длину контура и длину бухты за вычетом запаса')
  if(other&&room&&trace.total>Math.min(lengthLimit(other.heat),lengthLimit(room.heat))+.00001)
    put('length','Длина превышает допустимый предел одного из помещений')
  const jacket=Math.max(0,c.jacket??0),walls=level.rooms.flatMap(r=>edges(r.outline))
  const blocks=level.rooms.flatMap(r=>r.zones.filter(z=>z.type==='exclude'))
  if(room&&!trace.errors.length){
    const bodyRooms=other&&opening?[room,other]:[room]
    const onOpeningWall=(a:Point,b:Point)=>!!opening&&[a,b].every(p=>Math.abs(openingLocal(opening,p)[1])<1.1)
    const bodyEdges=bodyRooms.flatMap(r=>edges(r.outline).map(([a,b])=>({a,b,d:roomClearance(level,r,c.settings,a,b),opening:onOpeningWall(a,b)})))
    const zoneEdges=bodyRooms.flatMap(r=>r.zones.filter(z=>z.type!=='pitch'))
    const visited=new Set<string>()
    for(const p of trace.parts){
      const n=p.type==='arc'?Math.max(3,Math.ceil(p.angle/Math.min(Math.PI/24,Math.sqrt(.8/p.radius)))):1
      for(let k=0;k<n;k++){
        const a=plane(atCurve(p,k/n)),b=plane(atCurve(p,(k+1)/n)),mid:Point=[(a[0]+b[0])/2,(a[1]+b[1])/2]
        const sag=p.type==='arc'?p.radius*(1-Math.cos(p.angle/n/2)):0
        const clearance=c.settings.diameter/2+(p.section==='body'?0:jacket)
        if(p.section==='body'){
          const locations=bodyRooms.filter(r=>inside(mid,r.outline))
          if(opening)for(const r of locations)visited.add(r.id)
          if(!locations.length||bodyEdges.some(w=>segmentGap(a,b,w.a,w.b)<w.d+sag-.025&&
            !(w.opening&&opening&&throughOpening(opening,a,b,w.d+sag,clearance+sag))))
            put('bounds','Основная укладка выходит за границу или заданный отступ',true,mid)
        }else{
          if(!inside(mid,level.outline)||!inside(a,level.outline)||!inside(b,level.outline))put('outside-lead','Подводка выходит за наружный контур',true,mid)
          if(walls.some(([l,r])=>segmentGap(a,b,l,r)<clearance+sag&&!hasPass(level,a,b,l,r,clearance)))put('wall','Подводка пересекает стену без обозначенного прохода',true,mid)
          if(level.lines.some(l=>l.kind==='partition'&&segmentGap(a,b,l.from,l.to)<clearance+l.width/2+sag&&!hasPass(level,a,b,l.from,l.to,clearance,false,l.width)))put('wall','Подводка пересекает перегородку без обозначенного прохода',true,mid)
        }
        const zones=p.section==='body'?zoneEdges:blocks
        if(zones.some(z=>inside(mid,z.outline)||edges(z.outline).some(([l,r])=>segmentGap(a,b,l,r)<Math.max(0,z.offset)+clearance+sag)))put('zone','Труба заходит в запретную зону',true,mid)
        if(level.lines.some(l=>l.kind==='column'&&segmentGap(a,b,l.from,l.to)<l.width/2+clearance+sag-.025))put('column','Труба пересекает колонну',true,mid)
        const guardedPartition=(l:HouseLevel['lines'][number],margin:number)=>segmentGap(a,b,l.from,l.to)<l.width/2+margin+sag-.025&&
          !(opening&&l.kind==='partition'&&onOpeningWall(l.from,l.to)&&throughOpening(opening,a,b,l.width/2+margin+sag,clearance+sag))
        if(p.section==='body'&&c.settings.gost70834&&level.lines.some(l=>(l.kind==='column'||l.kind==='partition')&&guardedPartition(l,clearance+50)))
          put('gost-70834-9.1.4','Зазор от поверхности трубы до вертикального элемента меньше 50 мм при принятом ГОСТ Р 70834',true,mid)
        if(p.section==='body'&&level.lines.some(l=>l.kind==='partition'&&guardedPartition(l,clearance)))put('wall','Основная укладка пересекает перегородку',true,mid)
        if(level.lines.some(l=>l.kind==='joint'&&segmentGap(a,b,l.from,l.to)<clearance&&!hasPass(level,a,b,l.from,l.to,clearance,true)))put('joint','Пересечение деформационного шва без отмеченной гильзы',false,mid)
      }
    }
    if(opening&&visited.size<2)put('shared','У общего контура должна быть укладка в обоих помещениях')
  }
  if(!trace.errors.length){
    const others=otherCircuits.filter(q=>q.id!==c.id&&q.level===c.level).map(q=>({trace:circuitTrace(q,level,collectors.find(x=>x.id===q.collector)),diameter:q.settings.diameter,jacket:q.jacket??0}))
    const p=intersectsPipe(trace,c.settings.diameter,jacket,others)
    if(p)put('intersection','Пересечение или наложение труб',true,p)
  }
  return {trace,issues}
}
export function houseChecks(h:House){
  return h.circuits.flatMap(c=>{
    const level=h.levels.find(l=>l.id===c.level)
    return level?[{c,level,...loopCheck(c,level,h.collectors.find(v=>v.id===c.collector),h.circuits,h.collectors)}]:[]
  })
}
