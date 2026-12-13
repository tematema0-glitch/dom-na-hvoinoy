import type { Point } from './model'
import { type HouseLevel, type HouseRoom, type Passage, edges, inside } from './house'

const matching=['material','diameter','tubeWall','product','bendMethod','radius','step','height','inner','outer','spool','reserve','gost70834'] as const

export function shareRoomSettings(a:HouseRoom,b:HouseRoom){
  const zone=a.temperatureZone?.trim().toLocaleLowerCase('ru')
  return !!zone&&zone===b.temperatureZone?.trim().toLocaleLowerCase('ru')&&a.heated!==false&&b.heated!==false&&
    (a.elevation??0)===(b.elevation??0)&&matching.every(key=>a.heat[key]===b.heat[key])&&
    !(a.collectorId&&b.collectorId&&a.collectorId!==b.collectorId)
}

export type SharedOpening={passage:Passage;a:Point;b:Point;origin:Point;tangent:Point;normal:Point;min:number;max:number}
const dot=(a:Point,b:Point)=>a[0]*b[0]+a[1]*b[1]
const from=(a:Point,b:Point):Point=>[a[0]-b[0],a[1]-b[1]]

export function sharedOpenings(level:HouseLevel,first:HouseRoom,second:HouseRoom):SharedOpening[]{
  const openings:SharedOpening[]=[]
  for(const [a,b] of edges(first.outline)){
    const len=Math.hypot(...from(b,a))
    const tangent:Point=[(b[0]-a[0])/len,(b[1]-a[1])/len],normal:Point=[-tangent[1],tangent[0]]
    const along=(p:Point)=>dot(from(p,a),tangent), across=(p:Point)=>dot(from(p,a),normal)
    const at=(x:number,y:number):Point=>[a[0]+x*tangent[0]+y*normal[0],a[1]+x*tangent[1]+y*normal[1]]
    for(const [c,d] of edges(second.outline)){
      if(Math.max(Math.abs(across(c)),Math.abs(across(d)))>1)continue
      const lo=Math.max(0,Math.min(along(c),along(d))),hi=Math.min(len,Math.max(along(c),along(d)))
      if(hi-lo<first.heat.diameter+3)continue
      for(const passage of level.passages){
        if(passage.kind==='window'||Math.abs(across(passage.at))>Math.max(18,level.wall*.4))continue
        const center=along(passage.at),low=Math.max(lo,center-passage.width/2),high=Math.min(hi,center+passage.width/2)
        if(high-low<first.heat.diameter+3)continue
        const middle=(low+high)/2,minus=at(middle,-5),plus=at(middle,5)
        if(!((inside(minus,first.outline)&&inside(plus,second.outline))||(inside(plus,first.outline)&&inside(minus,second.outline))))continue
        openings.push({passage,a:at(lo,0),b:at(hi,0),origin:at(middle,0),tangent,normal,min:low-middle,max:high-middle})
      }
    }
  }
  return openings
}

export const openingPoint=(o:SharedOpening,along:number,across:number):Point=>
  [o.origin[0]+along*o.tangent[0]+across*o.normal[0],o.origin[1]+along*o.tangent[1]+across*o.normal[1]]

export const openingLocal=(o:SharedOpening,p:Point):Point=>[dot(from(p,o.origin),o.tangent),dot(from(p,o.origin),o.normal)]

export function throughOpening(o:SharedOpening,a:Point,b:Point,depth:number,clearance:number){
  const [x,z]=openingLocal(o,a),[u,v]=openingLocal(o,b)
  const delta=v-z
  const t=delta===0?0:Math.min((-depth-z)/delta,(depth-z)/delta)
  const s=delta===0?1:Math.max((-depth-z)/delta,(depth-z)/delta)
  if(s<0||t>1||delta===0&&Math.abs(z)>depth)return false
  const p=x+(u-x)*Math.max(0,t),q=x+(u-x)*Math.min(1,s)
  return Math.min(p,q)>=o.min+clearance&&Math.max(p,q)<=o.max-clearance
}
