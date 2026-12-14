import type { Unit, Vec } from './model'

/** Unit quaternion in Three.js order, with coordinates in millimetres. */
export type Orientation = [number,number,number,number]

export const identity:Orientation=[0,0,0,1]
export function normalizeOrientation(q:Orientation):Orientation{
  const magnitude=Math.hypot(...q)
  if(!Number.isFinite(magnitude)||magnitude<1e-10)return [...identity]
  const sign=q[3]<0?-1:1
  return q.map(n=>n*sign/magnitude) as Orientation
}
export function axisOrientation(axis:Vec,degrees:number):Orientation{
  const size=Math.hypot(...axis),angle=degrees*Math.PI/360
  if(!size||!Number.isFinite(angle))return [...identity]
  const factor=Math.sin(angle)/size
  return normalizeOrientation([axis[0]*factor,axis[1]*factor,axis[2]*factor,Math.cos(angle)])
}
export function conjugate([x,y,z,w]:Orientation):Orientation{return [-x,-y,-z,w]}
export function compose([a,b,c,d]:Orientation,[x,y,z,w]:Orientation):Orientation{
  return normalizeOrientation([d*x+a*w+b*z-c*y,d*y-a*z+b*w+c*x,d*z+a*y-b*x+c*w,d*w-a*x-b*y-c*z])
}
export function sameOrientation(a:Orientation,b:Orientation){
  return Math.abs(a.reduce((sum,n,i)=>sum+n*b[i],0))>1-1e-12
}
export const unitOrientation=(u:Unit):Orientation=>u.orientation??axisOrientation([0,1,0],u.angle)
export function rotated([x,y,z]:Vec,[a,b,c,d]:Orientation):Vec{
  const u=2*(b*z-c*y),v=2*(c*x-a*z),w=2*(a*y-b*x)
  return [x+d*u+b*w-c*v,y+d*v+c*u-a*w,z+d*w+a*v-b*u]
}
export function unitPoint(u:Unit,local:Vec):Vec{
  return rotated(local,unitOrientation(u)).map((n,i)=>n+u.at[i]) as Vec
}
export function unitLocalPoint(u:Unit,point:Vec):Vec{
  return rotated(point.map((n,i)=>n-u.at[i]) as Vec,conjugate(unitOrientation(u)))
}
export function aroundPivot(unit:Unit,pivot:Vec,orientation:Orientation):Vec{
  const fixed=unitPoint(unit,pivot)
  return rotated(pivot,orientation).map((n,i)=>fixed[i]-n) as Vec
}
// Extrinsic rotations about fixed project axes, applied X then Y then Z.
export function fromEuler([x,y,z]:Vec){
  return compose(axisOrientation([0,0,1],z),compose(axisOrientation([0,1,0],y),axisOrientation([1,0,0],x)))
}
export function toEuler([x,y,z,w]:Orientation):Vec{
  const sin=2*(w*y-z*x),deg=180/Math.PI
  if(Math.abs(sin)>=1-1e-12)return [0,Math.sign(sin)*90,Math.atan2(2*(w*z-x*y),1-2*(x*x+z*z))*deg]
  return [Math.atan2(2*(w*x+y*z),1-2*(x*x+y*y))*deg,Math.asin(sin)*deg,Math.atan2(2*(w*z+x*y),1-2*(y*y+z*z))*deg]
}
export function validOrientation(q:unknown):q is Orientation{
  return Array.isArray(q)&&q.length===4&&q.every(Number.isFinite)&&Math.abs(Math.hypot(...q)-1)<1e-6
}
export function yaw(q:Orientation){
  const front=rotated([0,0,1],q)
  return Math.hypot(front[0],front[2])<1e-8?0:Math.atan2(front[0],front[2])*180/Math.PI
}
export function convexHull(points:[number,number][]){
  const unique=[...new Map(points.map(p=>[p.map(n=>Math.round(n*1e7)).join(','),p])).values()]
    .sort((a,b)=>a[0]-b[0]||a[1]-b[1])
  if(unique.length<3)return unique
  const side=(a:[number,number],b:[number,number],c:[number,number])=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0])
  const chain=(ps:[number,number][])=>{
    const out:typeof ps=[]
    for(const p of ps){
      while(out.length>=2&&side(out[out.length-2],out[out.length-1],p)<=1e-7)out.pop()
      out.push(p)
    }
    return out.slice(0,-1)
  }
  return [...chain(unique),...chain(unique.reverse())]
}
