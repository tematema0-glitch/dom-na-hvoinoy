import { houseChecks, type Checked } from './floorHeat'
import { type Circuit, type Collector, type House, type HouseLevel, type HouseRoom, area, circuitInRoom, dist2 } from './house'
import { floorDomain } from './floorCoverage'
import { type Point, fmt, round } from './model'

export type LoopRow=Checked&{c:Circuit;level:HouseLevel;room?:HouseRoom;collector?:Collector;area:number}
export const meters=(mm:number)=>fmt(round(mm/1000))
const cache=new WeakMap<House,LoopRow[]>()
export function loopRows(h:House):LoopRow[]{
  const saved=cache.get(h)
  if(saved)return saved
  const rows=houseChecks(h).map(row=>{
    const room=row.level.rooms.find(r=>r.id===row.c.room)
    const footprint=row.c.points.length>=3?area(row.c.points):0
    // Estimate area by the occupied lane length and pitch, bounded by room area.
    const occupied=row.trace.body>0?row.trace.body*row.c.settings.step:footprint
    const roomsArea=row.level.rooms.filter(r=>circuitInRoom(row.c,r.id)).reduce((n,r)=>n+area(r.outline),0)
    return {...row,room,collector:h.collectors.find(q=>q.id===row.c.collector),area:Math.min(roomsArea||occupied,occupied)/1e6}
  })
  cache.set(h,rows);return rows
}
export const loopStatus=(r:LoopRow)=>r.issues.some(w=>w.blocking)?'Ошибка геометрии':r.issues.some(w=>w.code==='unassigned')?'Без подводок':r.issues.length?'Есть замечания':'Геометрия проверена'
export const pipeKey=(s:Circuit['settings'])=>[s.material,s.diameter,s.tubeWall,s.spool].join('|')
export type CoilCut={id:string;name:string;length:number;reserve:number;estimated:boolean}
export type Coil={id:string;key:string;capacity:number;left:number;ids:string[];settings:Circuit['settings'];cuts:CoilCut[];used:number;reserve:number}
export const isConnected=(row:LoopRow)=>!!row.collector&&row.trace.feed>0&&row.trace.back>0&&!row.issues.some(w=>w.blocking||w.code==='unassigned')
export const isVerified=isConnected
type Packing={left:number;cuts:CoilCut[]}
function packSorted(items:CoilCut[],capacity:number){
  const initial:Packing[]=[]
  for(const part of items){
    const need=part.length+part.reserve
    let bin=initial.filter(b=>b.left>=need-1e-8).sort((a,b)=>a.left-b.left)[0]
    if(!bin){bin={left:capacity,cuts:[]};initial.push(bin)}
    bin.left-=need;bin.cuts.push(part)
  }
  const required=Math.ceil((items.reduce((n,c)=>n+c.length+c.reserve,0)-1e-8)/capacity)
  let trials=0
  if(items.length>45)return {bins:initial,proved:initial.length===required}
  for(let count=required;count<initial.length;count++){
    const bins=Array.from({length:count},():Packing=>({left:capacity,cuts:[]}))
    const fit=(i:number):boolean=>{
      if(i===items.length)return true
      if(++trials>18000)return false
      const part=items[i],need=part.length+part.reserve,tested=new Set<string>()
      for(const bin of [...bins].sort((a,b)=>a.left-b.left)){
        const state=bin.left.toFixed(7)
        if(bin.left<need-1e-8||tested.has(state))continue
        tested.add(state);bin.left-=need;bin.cuts.push(part)
        if(fit(i+1))return true
        bin.cuts.pop();bin.left+=need
      }
      return false
    }
    if(fit(0))return {bins,proved:true}
    if(trials>18000)return {bins:initial,proved:false}
  }
  return {bins:initial,proved:true}
}
export function packCoils(rows:LoopRow[],includeDraft=false){
  const coils:Coil[]=[],excluded:LoopRow[]=[]
  const groups=new Map<string,{settings:Circuit['settings'];cuts:CoilCut[]}>()
  let proved=true,estimated=false
  for(const row of rows){
    const attached=isVerified(row),length=(attached?row.trace.total:row.trace.body)/1000
    const s=row.c.settings,key=pipeKey(s)
    if(length<=0||row.issues.some(i=>i.blocking)||!attached&&!includeDraft||length+s.reserve>s.spool+1e-8){excluded.push(row);continue}
    if(!groups.has(key))groups.set(key,{settings:s,cuts:[]})
    groups.get(key)!.cuts.push({id:row.c.id,name:row.c.name,length,reserve:s.reserve,estimated:!attached})
    estimated||=!attached
  }
  for(const [key,{settings,cuts}] of groups){
    cuts.sort((a,b)=>b.length+b.reserve-a.length-a.reserve||a.name.localeCompare(b.name,'ru'))
    const packed=packSorted(cuts,settings.spool)
    proved&&=packed.proved
    for(const bin of packed.bins)coils.push({id:'Б-'+String(coils.length+1).padStart(2,'0'),key,settings,cuts:bin.cuts,
      ids:bin.cuts.map(c=>c.id),capacity:settings.spool,left:Math.max(0,bin.left),
      used:bin.cuts.reduce((n,q)=>n+q.length,0),reserve:bin.cuts.reduce((n,q)=>n+q.reserve,0)})
  }
  const purchased=coils.reduce((s,c)=>s+c.capacity,0),left=coils.reduce((s,c)=>s+c.left,0)
  return {coils,excluded,proved,estimated,purchased,left,reserve:coils.reduce((s,c)=>s+c.reserve,0),
    used:coils.reduce((s,c)=>s+c.used,0),usage:purchased?100*(purchased-left)/purchased:0}
}
const availableCache=new WeakMap<HouseLevel,Map<HouseRoom,number>>()
export function availableArea(level:HouseLevel,room:HouseRoom){
  if(!availableCache.has(level))availableCache.set(level,new Map())
  const stored=availableCache.get(level)!
  if(stored.has(room))return stored.get(room)!
  const d=floorDomain(level,room)
  let total=0
  for(let i=1;i<d.breaks.length;i++){
    const lo=d.breaks[i-1],hi=d.breaks[i],n=Math.max(1,Math.ceil((hi-lo)/12)),step=(hi-lo)/n
    for(let j=0;j<n;j++)for(const band of d.slice(lo+(j+.5)*step)){
      total+=step*band.ranges.reduce((s,[a,b])=>s+b-a,0)
    }
  }
  const result=total/1e6;stored.set(room,result);return result
}
export function floorTotals(rows:LoopRow[]){
  const body=rows.reduce((n,r)=>n+r.trace.body,0),feed=rows.reduce((n,r)=>n+r.trace.feed,0),back=rows.reduce((n,r)=>n+r.trace.back,0)
  const linked=rows.filter(isVerified).length
  return {count:rows.length,body,feed,back,total:body+feed+back,linked,complete:linked===rows.length&&rows.length>0,
    plan:packCoils(rows,true),confirmed:packCoils(rows)}
}
export function verticalTravel(row:LoopRow){
  return row.trace.parts.reduce((n,p)=>n+(p.section==='body'?0:Math.abs(p.b[1]-p.a[1])),0)
}
export const formatTube=(c:Circuit)=>c.settings.material+' '+c.settings.diameter+' × '+fmt(c.settings.tubeWall)
export function snapPlan(p:Point,origin:Point,step:number):Point{
  return step?[origin[0]+Math.round((p[0]-origin[0])/step)*step,origin[1]+Math.round((p[1]-origin[1])/step)*step]:p.map(Math.round) as Point
}
export function addStrokePoint(points:Point[],pt:Point,min=5,orthogonal=true){
  const last=points.at(-1)
  if(!last)return [pt]
  let at=pt
  if(orthogonal)at=Math.abs(at[0]-last[0])>=Math.abs(at[1]-last[1])?[at[0],last[1]]:[last[0],at[1]]
  if(dist2(last,at)<min)return points
  if(points.length>1){
    const prev=points.at(-2)!,dx=last[0]-prev[0],dz=last[1]-prev[1],vx=at[0]-last[0],vz=at[1]-last[1]
    if(Math.abs(dx*vz-dz*vx)<.01&&dx*vx+dz*vz>0)return [...points.slice(0,-1),at]
  }
  return [...points,at]
}
