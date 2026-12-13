import { type Point, type Project, type Vec, uid } from './model'

export type HeatPattern='spiral'|'snake'|'double'|'mixed'|'auto'
export type HeatSettings={
  material:'PEX'|'PE-RT'; diameter:number; tubeWall:number; step:number; radius:number;
  outer:number; inner:number; spool:number; reserve:number; target:number; tolerance:number; hard:boolean;
  pattern:HeatPattern; angle:number; height:number; mode:'cover'|'target'; pitch:'fixed'|'range';
  minStep:number; maxStep:number; count:number; shortLoop?:number;
  product?:string; bendMethod?:'hand'|'supported'; gost70834?:boolean; shortPolicy?:'merge'|'allow';
}
export type HeatZone={id:string;name:string;type:'exclude'|'leads'|'pitch';outline:Point[];offset:number;step?:number}
export type HouseRoom={id:string;name:string;outline:Point[];heat:HeatSettings;zones:HeatZone[];collectorId?:string;locks?:number[];elevation?:number;heated?:boolean;temperatureZone?:string}
export type PlanLine={id:string;name:string;from:Point;to:Point;kind:'partition'|'joint'|'pour'|'column';width:number;locked?:boolean}
export type Passage={id:string; name:string; at:Point; width:number; kind:'door'|'window'|'sleeve'}
export type Underlay={data:string;name:string;origin:Point;width:number;height:number;angle:number;opacity:number;locked:boolean;page?:number}
export type HouseLevel={id:string;name:string;elevation:number;height:number;wall:number;finish:number;outline:Point[];rooms:HouseRoom[];lines:PlanLine[];passages:Passage[];underlay?:Underlay}
export type Collector={id:string;level:string;name:string;at:Point;angle:number;ways:number;spacing:number;barGap:number;height:number;returnHeight?:number;thread:string;diameter:number;reversed?:boolean;cabinet:boolean;meters:boolean;servo:boolean;price?:number}
export type Circuit={
  id:string; name:string; level:string; room:string; color:string; points:Point[]; settings:HeatSettings; origin:'auto'|'manual';
  collector?:string; way?:number; feed?:Point[]; back?:Point[]; jacket?:number; note?:string;
  shared?:{room:string;passage:string};
}
export const circuitRooms=(c:Circuit)=>c.shared?[c.room,c.shared.room]:[c.room]
export const circuitInRoom=(c:Circuit,room:string)=>c.room===room||c.shared?.room===room
export const circuitRoomTitle=(c:Circuit,l:HouseLevel)=>circuitRooms(c).map(id=>l.rooms.find(r=>r.id===id)?.name??'Помещение не найдено').join(' + ')
export type FloorApproval={at:number; signature:string}
export type House={levels:HouseLevel[];collectors:Collector[];circuits:Circuit[];boiler?:{level:string;room:string};floorApproval?:FloorApproval}
export const heatDefaults:HeatSettings={
  material:'PEX',diameter:16,tubeWall:2,step:150,radius:65,outer:100,inner:90,spool:100,reserve:1,target:99,tolerance:.5,hard:true,
  pattern:'auto',angle:0,height:38,mode:'cover',pitch:'fixed',minStep:125,maxStep:175,count:0
}
export const circuitColors=['#c35233','#1769bd','#27745e','#8b51ad','#ba7320','#d04467','#23768b','#6567ac']
export const patternLabels:Record<HeatPattern,string>={auto:'Оптимальная схема',spiral:'Улитка',snake:'Змейка',double:'Двойная змейка',mixed:'Комбинированная'}
export const rect=(x:number,z:number,w:number,h:number):Point[]=>[[x,z],[x+w,z],[x+w,z+h],[x,z+h]]
export function makeLevel(n=1):HouseLevel{
  return {id:uid(),name:'Этаж '+n,elevation:(n-1)*3000,height:2700,wall:220,finish:12,outline:rect(0,0,12000,10000),rooms:[],lines:[],passages:[]}
}
export function makeRoom(name:string,outline:Point[]):HouseRoom{
  return {id:uid(),name,outline,heat:{...heatDefaults},zones:[]}
}
export const makeHouse=():House=>({levels:[makeLevel()],collectors:[],circuits:[]})
export const dist2=(a:Point,b:Point)=>Math.hypot(a[0]-b[0],a[1]-b[1])
export const cross2=(a:Point,b:Point,c:Point)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0])
export function edges(poly:Point[]):[Point,Point][]{return poly.map((a,i)=>[a,poly[(i+1)%poly.length]])}
export const area=(poly:Point[])=>Math.abs(edges(poly).reduce((n,[a,b])=>n+a[0]*b[1]-b[0]*a[1],0))/2
export const perimeter=(poly:Point[])=>edges(poly).reduce((n,[a,b])=>n+dist2(a,b),0)
export function box2(poly:Point[]){
  return {x:Math.min(...poly.map(a=>a[0])),z:Math.min(...poly.map(a=>a[1])),right:Math.max(...poly.map(a=>a[0])),back:Math.max(...poly.map(a=>a[1]))}
}
export function distanceToLine(p:Point,a:Point,b:Point){
  const x=b[0]-a[0],y=b[1]-a[1],l=x*x+y*y,t=l?Math.max(0,Math.min(1,((p[0]-a[0])*x+(p[1]-a[1])*y)/l)):0
  return dist2(p,[a[0]+t*x,a[1]+t*y])
}
export function inside(p:Point,poly:Point[]){
  let yes=false
  for(const [a,b] of edges(poly)){
    if(distanceToLine(p,a,b)<1e-5)return true
    if((a[1]>p[1])!==(b[1]>p[1])&&p[0]<(b[0]-a[0])*(p[1]-a[1])/(b[1]-a[1])+a[0])yes=!yes
  }
  return yes
}
export function crosses(a:Point,b:Point,c:Point,d:Point){
  return cross2(a,b,c)*cross2(a,b,d)<-1e-5&&cross2(c,d,a)*cross2(c,d,b)<-1e-5
}
export function gap(p:Point,poly:Point[]){return Math.min(...edges(poly).map(([a,b])=>distanceToLine(p,a,b)))}
export function labelAnchor(poly:Point[]):Point{
  const b=box2(poly)
  let best:Point=[(b.x+b.right)/2,(b.z+b.back)/2],clear=inside(best,poly)?gap(best,poly):-1
  for(let j=0;j<=15;j++)for(let i=0;i<=15;i++){
    const q:Point=[b.x+(b.right-b.x)*(i+.5)/16,b.z+(b.back-b.z)*(j+.5)/16]
    if(!inside(q,poly))continue
    const d=gap(q,poly)
    if(d>clear){best=q;clear=d}
  }
  return best
}
export function validPolygon(poly:Point[]){
  if(poly.length<3||poly.length>256||area(poly)<2500)return false
  const all=edges(poly)
  return all.every(([a,b],i)=>dist2(a,b)>1&&!all.some(([c,d],j)=>j>i+1&&!(i===0&&j===all.length-1)&&
    (crosses(a,b,c,d)||Math.min(distanceToLine(a,c,d),distanceToLine(b,c,d),distanceToLine(c,a,b),distanceToLine(d,a,b))<.001)))
}
export function boilerSync(p:Project){
  const link=p.house?.boiler
  const level=p.house?.levels.find(l=>l.id===link?.level),room=level?.rooms.find(r=>r.id===link?.room)
  if(!room||!level)return
  const b=box2(room.outline)
  p.room={...p.room,width:b.right-b.x,depth:b.back-b.z,height:p.room.roof?p.room.height:level.height,thickness:level.wall,
    outline:room.outline.map(([x,z])=>[x-b.x,z-b.z]),finish:level.finish}
}
export function changePlanEdge(poly:Point[],index:number,length:number,fix:'start'|'end',locks:number[]=[]){
  const a=poly[index],j=(index+1)%poly.length,b=poly[j]
  if(!a||!b||!Number.isFinite(length)||length<25||locks.includes(index))return
  const i=fix==='start'?j:index
  const neighbors=[i,(i-1+poly.length)%poly.length].filter(n=>n!==index)
  if(neighbors.some(n=>locks.includes(n)))return
  const current=dist2(a,b);if(!current)return
  const anchor=fix==='start'?a:b,point=poly[i],next=poly.map(q=>[...q] as Point)
  next[i]=[anchor[0]+(point[0]-anchor[0])*length/current,anchor[1]+(point[1]-anchor[1])*length/current]
  return validPolygon(next)?next:undefined
}
export function collectorPort(c:Collector,n:number,back=false):Vec{
  const shift=(n-1-(c.ways-1)/2)*c.spacing
  const y=c.angle*Math.PI/180,d=back===!!c.reversed?-c.barGap/2:c.barGap/2
  return [c.at[0]+shift*Math.cos(y)-d*Math.sin(y),back?(c.returnHeight??c.height):c.height,c.at[1]+shift*Math.sin(y)+d*Math.cos(y)]
}
function finitePoint(x:unknown):x is Point{return Array.isArray(x)&&x.length===2&&x.every(n=>Number.isFinite(n)&&Math.abs(n)<2e6)}
const points=(x:unknown):x is Point[]=>Array.isArray(x)&&x.length<=20000&&x.every(finitePoint)
export const validHeat=(s:HeatSettings|undefined)=>!!s&&['PEX','PE-RT'].includes(s.material)&&Object.hasOwn(patternLabels,s.pattern)&&
  [s.diameter,s.tubeWall,s.step,s.radius,s.outer,s.inner,s.spool,s.reserve,s.target,s.tolerance,s.angle,s.height,s.minStep,s.maxStep,s.count].every(Number.isFinite)&&
  s.diameter>0&&s.tubeWall>0&&s.tubeWall*2<s.diameter&&s.step>=20&&s.radius>=1&&s.spool>=.1&&s.target>=.1&&s.height>=0&&s.outer>=0&&s.inner>=0&&s.reserve>=0&&
  (s.product===undefined||typeof s.product==='string'&&s.product.length<120)&&(s.gost70834===undefined||typeof s.gost70834==='boolean')&&
  (s.bendMethod===undefined||s.bendMethod==='hand'||s.bendMethod==='supported')&&
  (s.shortPolicy===undefined||s.shortPolicy==='merge'||s.shortPolicy==='allow')&&(s.shortLoop===undefined||Number.isFinite(s.shortLoop)&&s.shortLoop>=0)
export function validHouse(h:House|undefined){
  return !h||Array.isArray(h.levels)&&h.levels.every(l=>l&&typeof l.id==='string'&&typeof l.name==='string'&&
    [l.elevation,l.height,l.wall,l.finish].every(Number.isFinite)&&points(l.outline)&&validPolygon(l.outline)&&
    (!l.underlay||typeof l.underlay.data==='string'&&/^data:image\/(png|jpeg|webp);/i.test(l.underlay.data)&&finitePoint(l.underlay.origin)&&
      [l.underlay.width,l.underlay.height,l.underlay.opacity,l.underlay.angle].every(Number.isFinite))&&
    Array.isArray(l.rooms)&&l.rooms.every(r=>r&&typeof r.id==='string'&&typeof r.name==='string'&&points(r.outline)&&validPolygon(r.outline)&&validHeat(r.heat)&&
      (r.heated===undefined||typeof r.heated==='boolean')&&
      (r.temperatureZone===undefined||typeof r.temperatureZone==='string'&&r.temperatureZone.length<=80)&&
      Array.isArray(r.zones)&&r.zones.every(z=>z&&typeof z.id==='string'&&points(z.outline)&&validPolygon(z.outline)&&Number.isFinite(z.offset)))&&
    Array.isArray(l.lines)&&l.lines.every(a=>a&&finitePoint(a.from)&&finitePoint(a.to)&&Number.isFinite(a.width))&&
    Array.isArray(l.passages)&&l.passages.every(a=>a&&finitePoint(a.at)&&Number.isFinite(a.width)))&&
    Array.isArray(h.collectors)&&h.collectors.every(c=>c&&finitePoint(c.at)&&typeof c.id==='string'&&typeof c.name==='string'&&
      typeof c.thread==='string'&&[c.angle,c.ways,c.spacing,c.barGap,c.height,c.diameter].every(Number.isFinite)&&
      Number.isInteger(c.ways)&&c.ways>=1&&c.ways<=24&&h.levels.some(l=>l.id===c.level))&&
    Array.isArray(h.circuits)&&h.circuits.every(c=>c&&typeof c.id==='string'&&typeof c.name==='string'&&h.levels.some(l=>l.id===c.level&&l.rooms.some(r=>r.id===c.room))&&points(c.points)&&validHeat(c.settings)&&(!c.feed||points(c.feed))&&(!c.back||points(c.back))&&
      (c.shared===undefined||c.shared&&typeof c.shared.room==='string'&&c.shared.room!==c.room&&typeof c.shared.passage==='string'))&&
    (!h.floorApproval||Number.isFinite(h.floorApproval.at)&&typeof h.floorApproval.signature==='string'&&h.floorApproval.signature.length<100)
}
