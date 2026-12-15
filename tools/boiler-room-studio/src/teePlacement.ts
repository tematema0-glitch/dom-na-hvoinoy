import type { FittingSpec, Item, Pipe, PipeLink, Project, Unit, Vec } from './model'
import { anchorFor, dimensionPipeLink, distance, fittingNodeKey, linkedPoint, matchingNodeIds, pipePoints, pressSystem, segmentDiameter, uid } from './model'
import { portMatch, standardPress } from './connections'
import { planNetwork, verifiedFits } from './engineering'
import { aroundPivot, axisOrientation, compose, normalizeOrientation, rotated, unitOrientation, yaw, type Orientation } from './orientation'
import { add, cross, dot, mul, norm, sub } from './routing'
import { inoxPipe, inoxSystem, inoxTees } from './valtecInox'

export function teeCatalog(p:Project,system?:string,runDiameter?:number){
  const parts=p.press?.parts.filter(s=>s.kind==='tee'&&s.diameters.length===3&&s.faces.length===3&&
    s.faces.every(n=>Number.isFinite(n)&&n>0)&&(!system||s.system===system)&&
    (runDiameter===undefined||s.diameters[0]===runDiameter&&s.diameters[1]===runDiameter))??[]
  return [...parts,...(!system||system===inoxSystem?inoxTees(runDiameter):[])]
}

const directions:Vec[]=[[-1,0,0],[1,0,0],[0,1,0]]
const names=['Основной вход','Основной выход','Ответвление']
export const teeCenter=(item:Pick<Item,'size'>):Vec=>[0,item.size[2]/2,0]

export function teeItem(spec:FittingSpec):Item{
  const confirmed=verifiedFits(spec)
  // Catalogue faces and insertion are used for fabrication. The outside body is an envelope.
  const radius=Math.max(...spec.diameters)*.72
  const size:Vec=[2*Math.max(spec.faces[0],spec.faces[1]),spec.faces[2]+radius,2*radius]
  const at=teeCenter({size})
  return {
    id:spec.id,name:'Тройник · '+(spec.sku??spec.id)+' · '+spec.diameters.join(' × ')+' мм',group:'Фитинги',
    shape:'press-tee',size,color:'#adb9c1',price:spec.price??0,maker:spec.maker,sku:spec.sku,model:spec.system,
    url:spec.source,verified:confirmed,
    evidence:[{grade:confirmed?'A':'C',label:'Монтажные размеры тройника',url:spec.source,note:'Торцы и посадки по карточке изделия. Внешний контур модели оценочный.'}],
    ports:directions.map((direction,i)=>({
      id:'tee-'+i,name:names[i],at:add(at,mul(direction,spec.faces[i])),direction,diameter:spec.diameters[i],
      type:spec.ends?.[i]??'Пресс',connectionSystem:spec.system,insertion:confirmed?spec.insertions[i]:undefined,projection:spec.faces[i],
      ...(i===2&&spec.nominal?{thread:spec.nominal}:{}),
    })),
    paths:[{id:'tee',name:'Камера тройника',ports:['tee-0','tee-1','tee-2']}],
  }
}

export function makeTee(spec:FittingSpec,center:Vec,orientation:Orientation=[0,0,0,1],spin=0):Unit{
  const item=teeItem(spec)
  return {id:uid(),item,at:sub(center,rotated(teeCenter(item),orientation)),angle:yaw(orientation),orientation,teeSpin:spin}
}

export function spinTee(u:Unit,angle:number){
  const orientation=compose(unitOrientation(u),axisOrientation([1,0,0],angle-(u.teeSpin??0)))
  return {...u,orientation,at:aroundPivot(u,teeCenter(u.item),orientation),angle:yaw(orientation),teeSpin:angle}
}

export function insertTee(p:Project,link:PipeLink,spec:FittingSpec,spin:number):{project?:Project;unit?:Unit;reason?:string}{
  const hit=linkedPoint(p,link)
  if(!hit)return {reason:'Участок трубы удалён.'}
  const {parent,at,a,b}=hit,segment=link.segment
  if(p.layers.some(l=>l.id===parent.layer&&l.locked))return {reason:'Слой трубы заблокирован.'}
  if(parent.parallel||p.pipes.some(l=>l.parallel?.parent===parent.id)||p.mounts?.some(m=>m.pipe===parent.id))
    return {reason:'Перед врезкой отсоедините параллельные трубы и снимите опоры с этой трассы.'}
  const diameter=segmentDiameter(parent,segment)
  if(!standardPress(parent)||pressSystem(parent)!==spec.system||spec.diameters[0]!==diameter||spec.diameters[1]!==diameter)
    return {reason:'Нужен тройник той же системы и с наружным диаметром трубы на обоих проходных патрубках.'}
  const route=planNetwork(p).routes.get(parent.id)
  const along=distance(a,at),low=along-spec.faces[0],high=along+spec.faces[1]
  const span=route?.spans.find(s=>s.segment===segment&&s.from<low&&s.to>high)
  const gap=Math.max(spec.minStraight??0,spec.system===inoxSystem?inoxPipe(diameter)?.gap??0:0,.6)
  if(!span||low-span.from<gap||span.to-high<gap)
    return {reason:'Для тройника и двух прямых участков недостаточно места. Сместите точку врезки или выберите другой участок.'}
  const axis=norm(sub(b,a))
  const align=axis[0]<-.999999999?axisOrientation([0,1,0],180):normalizeOrientation([0,-axis[2],axis[1],1+axis[0]])
  const currentUp=rotated([0,1,0],align),reference:Vec=Math.abs(axis[1])>.999?[0,0,1]:[0,1,0]
  const up=norm(sub(reference,mul(axis,dot(reference,axis))))
  const base=Math.atan2(dot(cross(currentUp,up),axis),dot(currentUp,up))*180/Math.PI
  const unit=makeTee(spec,at,compose(axisOrientation(axis,base+spin),align),spin)
  if(unit.item.ports.slice(0,2).some(pin=>portMatch(parent,pin,diameter).status!=='direct'))
    return {reason:'Проходные патрубки тройника требуют переходника.'}

  const points=pipePoints(p,parent),ids=matchingNodeIds(parent),ds=points.slice(1).map((_,i)=>segmentDiameter(parent,i))
  const start=add(at,mul(axis,-spec.faces[0])),end=add(at,mul(axis,spec.faces[1]))
  const rightId=uid()
  const left:Pipe={...structuredClone(parent),points:[...points.slice(0,segment+1),start],diameters:ds.slice(0,segment+1),
    nodeIds:[...ids.slice(0,segment+1),uid()],ends:parent.ends?[parent.ends[0],'none']:undefined,end:anchorFor(unit,0),branchEnd:undefined}
  const right:Pipe={...structuredClone(parent),id:rightId,points:[end,...points.slice(segment+1)],diameters:ds.slice(segment),
    nodeIds:[uid(),...ids.slice(segment+1)],ends:parent.ends?['none',parent.ends[1]]:undefined,start:anchorFor(unit,1),branchStart:undefined}
  const remap=(ref:PipeLink):PipeLink|undefined=>{
    if(ref.pipe!==parent.id||ref.segment<segment)return ref
    if(ref.segment>segment)return {...ref,pipe:rightId,segment:ref.segment-segment}
    const len=distance(a,b),s=len*ref.fraction
    if(s<=low)return {...ref,fraction:s/low}
    if(s>=high)return {pipe:rightId,segment:0,fraction:(s-high)/(len-high)}
  }
  left.inline=[];right.inline=[]
  for(const part of parent.inline??[]){
    const ref=remap({...part,pipe:parent.id})
    if(!ref)return {reason:'Точка врезки занята арматурой.'}
    ;(ref.pipe===parent.id?left:right).inline!.push({...part,segment:ref.segment,fraction:ref.fraction})
  }
  if(parent.fittingsAt){
    left.fittingsAt={};right.fittingsAt={}
    for(const [i,id] of ids.entries()){
      const value=parent.fittingsAt[fittingNodeKey(parent,i)]
      if(value)(i<=segment?left:right).fittingsAt!['node:'+id]=value
    }
    for(const key of ['start','branchStart','end','branchEnd'] as const){
      const value=parent.fittingsAt[key]
      if(value)(key==='start'||key==='branchStart'?left:right).fittingsAt![key]=value
    }
  }
  const project=structuredClone(p)
  const index=project.pipes.findIndex(l=>l.id===parent.id)
  project.pipes.splice(index,1,left,right);project.units.push(unit)
  for(const l of project.pipes)for(const key of ['branchStart','branchEnd'] as const){
    const old=l[key]
    if(!old||old.pipe!==parent.id)continue
    const next=remap(old)
    if(!next)return {reason:'В этом месте уже есть подключение к трубе.'}
    l[key]=next
  }
  for(const dim of project.dimensions??[])for(const r of [dim.a,dim.b]){
    if(r.pipe?.pipe!==parent.id)continue
    const link=dimensionPipeLink(parent,r.pipe)
    if(!link)continue
    const next=remap(link)
    if(!next)return {reason:'На месте врезки закреплён размер. Перенесите его привязку.'}
    const ids=matchingNodeIds(next.pipe===rightId?right:left)
    r.pipe={...r.pipe,...next,nodes:[ids[next.segment],ids[next.segment+1]]}
  }
  return {project,unit}
}
