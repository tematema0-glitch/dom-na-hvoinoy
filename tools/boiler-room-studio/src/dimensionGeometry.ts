import { type ModelDimension,type Project,type Vec,dimensionPoint,distance,fmt,resolveDimensionPoint } from './model'
import { add,sub,mul,axes,length,norm } from './routing'

export function dimensionGeometry(p:Project,d:ModelDimension){
  const a=dimensionPoint(p,d.a),b=dimensionPoint(p,d.b)
  const end=d.axis===undefined?b:a.map((x,i)=>i===d.axis?b[i]:x) as Vec
  const offset=d.lineOffset??[0,0,0]
  const u=add(a,offset),v=add(end,offset)
  const label=add(add(mul(add(u,v),.5),mul(norm(sub(v,u)),d.labelOffset??0)),d.labelShift??[0,0,0])
  const lost=!resolveDimensionPoint(p,d.a)||!resolveDimensionPoint(p,d.b)
  return {a,b,end,u,v,label,value:distance(a,end),lost}
}

export function dimensionText(p:Project,d:ModelDimension,withName=true){
  if(d.guide)return d.label||'Направляющая'
  const {value,lost}=dimensionGeometry(p,d)
  const name=withName&&d.label&&d.label!=='Размер'?d.label+' · ':''
  return name+fmt(value)+' мм'+(lost?' · привязка потеряна':'')
}

export function proposeDimensionMove(p:Project,d:ModelDimension,side:'a'|'b',value:number){
  const source=d[side],fixed=d[side==='a'?'b':'a']
  const unit=p.units.find(u=>u.id===source.unit)
  if(d.guide||d.locked||!unit||unit.locked)throw new Error('Для изменения длины выберите незаблокированный объект.')
  if(!Number.isFinite(value)||value<0||value>100000)throw new Error('Введите расстояние от 0 до 100 000 мм.')
  if(fixed.unit===unit.id||unit.groupId&&p.units.some(u=>u.id===fixed.unit&&u.groupId===unit.groupId)){
    throw new Error('Обе точки движутся вместе. Выберите независимую опору.')
  }
  const start=resolveDimensionPoint(p,source),origin=resolveDimensionPoint(p,fixed)
  if(!start||!origin)throw new Error('У размера потеряна привязка. Постройте размер заново.')
  const delta=sub(start,origin)
  if(d.axis===undefined&&length(delta)<.001)throw new Error('Точки совпадают. Выберите проекцию X, Y или Z.')
  const direction=d.axis===undefined?norm(delta):mul(axes[d.axis],delta[d.axis]<0?-1:1)
  const move=value-(d.axis===undefined?length(delta):Math.abs(delta[d.axis]))
  return {id:unit.id,at:add(unit.at,mul(direction,move)),angle:unit.angle}
}

/** Invert the local screen projection on the camera-facing plane. */
export function screenDisplacement(project:(p:Vec)=>readonly [number,number,number],at:Vec,dx:number,dy:number):Vec|undefined{
  const [x,y]=project(at),step=10
  const columns=axes.map(axis=>{
    const [u,v]=project(add(at,mul(axis,step)))
    return [(u-x)/step,(v-y)/step]
  })
  let xx=0,xy=0,yy=0
  for(const [u,v] of columns){xx+=u*u;xy+=u*v;yy+=v*v}
  const determinant=xx*yy-xy*xy
  if(!Number.isFinite(determinant)||determinant<=1e-12)return
  const u=(yy*dx-xy*dy)/determinant,v=(xx*dy-xy*dx)/determinant
  const delta=columns.map(([x,y])=>Math.round((x*u+y*v)*100)/100) as Vec
  if(delta.every(n=>Number.isFinite(n)&&Math.abs(n)<100000))return delta
}
