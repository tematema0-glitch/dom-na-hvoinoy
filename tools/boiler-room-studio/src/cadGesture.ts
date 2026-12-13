import { type Point, type Vec } from './model'

export type ScreenNavigation = { center:Point; zoom:number; midpoint:Point; span:number; scale:number; viewport:Point }

/** Keep the model point under the original finger midpoint under the current midpoint. */
export function navigateProjection(start:ScreenNavigation,midpoint:Point,span:number){
  const zoom=Math.max(.5,Math.min(5,start.zoom*span/Math.max(1,start.span)))
  const scale=start.scale*zoom/start.zoom
  const center=start.center.map((v,i)=>v+(start.midpoint[i]-start.viewport[i])/start.scale-(midpoint[i]-start.viewport[i])/scale) as Point
  return {center,zoom}
}

export function snapDrag(original:Vec,delta:Vec,step:number,axis?:number):Vec{
  return original.map((v,i)=>axis!==undefined&&axis!==i?v:Math.round((v+delta[i])*(step?1/step:100))/(step?1/step:100)) as Vec
}
