import { forwardRef, type PointerEvent, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Check, X } from 'lucide-react'
import { type Project, type Unit, type Vec, distance, fmt } from './model'
import { type EditDistance, type Projection, distanceLabel, movementDistances, resizedPosition } from './cadPlacement'
import { add,clamp } from './routing'
import { dimensionGeometry, dimensionText,screenDisplacement } from './dimensionGeometry'

type Props = {
  p: Project
  unit?: Unit
  visible: boolean
  detailed: boolean
  onEdit?: (id:string)=>void
  onShift?: (id:string,part:DragPart,delta:Vec)=>void
  lineEditing?: boolean
  temporary?: Vec[]
  onMove: (id:string, at:Vec, angle:number)=>void
}

export type CadOverlay = { update:(project:Projection,width:number,height:number)=>void }
export type DragPart = 'lineOffset'|'labelShift'
type Drag = {id:string; pointer:number; part:DragPart; x:number; y:number; at:Vec; element:Element; delta?:Vec}
type Segment = { a:Vec; b:Vec; label:string; guide?:boolean; dim?:EditDistance; id?:string; anchors?:[Vec,Vec]; labelAt?:Vec }
type Edit = { dim: EditDistance; x:number; y:number; value:string }

export const CadDimensions=forwardRef<CadOverlay,Props>(function CadDimensions({p,unit,visible,detailed,onMove,onEdit,onShift,lineEditing,temporary},ref) {
  const host=useRef<HTMLDivElement>(null)
  const last=useRef<Parameters<CadOverlay['update']>|undefined>(undefined)
  const drag=useRef<Drag|undefined>(undefined)
  const suppressClick=useRef(false)
  const [edit,setEdit]=useState<Edit>()
  const [expanded,setExpanded]=useState(false)
  const distances=useMemo(()=>unit?movementDistances(p,unit):[],[unit,p])
  const lines=useMemo(()=>{
    const entries:Segment[]=[]
    if(!visible)return entries
    for(const dimension of p.dimensions??[]){
      if(dimension.hidden)continue
      const {a,b,u,v,label}=dimensionGeometry(p,dimension)
      entries.push({a:u,b:v,anchors:[a,b],labelAt:label,label:dimensionText(p,dimension),guide:dimension.guide,id:dimension.id})
    }
    if(temporary?.length===2){
      const [a,b]=temporary
      entries.push({a,b,label:fmt(distance(a,b))+' мм'})
    }
    if(!unit)return entries
    const walls=distances.filter(d=>d.key.startsWith('wall')).sort((a,b)=>a.value-b.value)
    const adjacent=walls.find(w=>Math.abs(w.direction[0]*walls[0].direction[0]+w.direction[2]*walls[0].direction[2])<.999)
    const showing=expanded||detailed?distances:[distances[0],walls[0],adjacent].filter((entry):entry is EditDistance=>!!entry)
    for(const dim of showing){
      entries.push({a:dim.a,b:dim.b,label:distanceLabel(dim),dim})
    }
    return entries
  },[p,unit,distances,expanded,detailed,visible,temporary])

  function begin(e:PointerEvent<Element>,id:string,part:DragPart){
    suppressClick.current=false
    const dimension=p.dimensions?.find(d=>d.id===id)
    if(!onShift||!dimension||dimension.locked||!e.isPrimary||e.button!==0||drag.current)return
    const {label}=dimensionGeometry(p,dimension)
    e.stopPropagation()
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current={id,pointer:e.pointerId,part,x:e.clientX,y:e.clientY,at:label,element:e.currentTarget}
  }
  function move(e:PointerEvent<Element>){
    const d=drag.current
    if(!d||d.pointer!==e.pointerId||!last.current)return
    e.stopPropagation()
    const dx=e.clientX-d.x,dy=e.clientY-d.y
    if(!d.delta&&Math.hypot(dx,dy)<5)return
    d.delta=screenDisplacement(last.current[0],d.at,dx,dy)
    suppressClick.current=true
    update(...last.current)
  }
  function finish(commit:boolean){
    const d=drag.current
    if(!d)return
    drag.current=undefined
    if(d.element.hasPointerCapture(d.pointer))d.element.releasePointerCapture(d.pointer)
    if(commit&&d.delta?.some(n=>Math.abs(n)>.01))onShift?.(d.id,d.part,d.delta)
    else if(last.current)update(...last.current)
  }
  const pointerHandlers=(id:string,part:DragPart)=>({
    onPointerDown:(e:PointerEvent<Element>)=>begin(e,id,part),
    onPointerMove:move,
    onPointerUp:(e:PointerEvent<Element>)=>{if(drag.current?.pointer===e.pointerId){e.stopPropagation();finish(true)}},
    onPointerCancel:()=>finish(false),
    onLostPointerCapture:()=>finish(false)
  })
  useLayoutEffect(()=>{
    const cancelMulti=(e:globalThis.PointerEvent)=>{
      if(!drag.current||e.pointerType!=='touch'||e.isPrimary)return
      e.stopPropagation()
      suppressClick.current=true
      finish(false)
    }
    const escape=(e:KeyboardEvent)=>{if(e.key==='Escape'&&drag.current){e.stopPropagation();suppressClick.current=true;finish(false)}}
    window.addEventListener('pointerdown',cancelMulti,true)
    window.addEventListener('keydown',escape,true)
    return ()=>{window.removeEventListener('pointerdown',cancelMulti,true);window.removeEventListener('keydown',escape,true)}
  })

  function update(project:Projection,w:number,h:number) {
    last.current=[project,w,h]
    if(!host.current)return
    const overlay=host.current
    const used:[number,number,number][]=[]
    const groups=overlay.querySelectorAll<SVGGElement>('g[data-line]')
    const labels=overlay.querySelectorAll<HTMLElement>('[data-dimension-label]')
    const small=w<550, row=small?45:31
    // Keep an unobstructed grab area on the selected body, including in
    // elevation where the zero wall setback projects into a single point.
    if(unit){
      const [x,y]=project([unit.at[0],unit.at[1]+unit.item.size[1]/2,unit.at[2]])
      used.push([x,y,small?44:36])
    }
    lines.forEach((item,index)=>{
      const group=groups[index],tag=labels[index]
      if(!group||!tag)return
      const active=drag.current?.id===item.id?drag.current:undefined
      const lineDelta=active?.part==='lineOffset'?active.delta:undefined
      const [x,y,z]=project(lineDelta?add(item.a,lineDelta):item.a),[xx,yy,zz]=project(lineDelta?add(item.b,lineDelta):item.b)
      const hide=(Math.min(z,zz)>1 || Math.max(z,zz)<-1 || !Number.isFinite(x+y+xx+yy))
      group.style.display=tag.style.display=hide?'none':''
      if(hide)return
      const line=group.querySelector('line')!
      const span=Math.hypot(xx-x,yy-y)
      const k=item.guide?Math.max(w,h)*3/Math.max(.01,span):0
      line.setAttribute('x1',String(x-(xx-x)*k))
      line.setAttribute('y1',String(y-(yy-y)*k))
      line.setAttribute('x2',String(xx+(xx-x)*k))
      line.setAttribute('y2',String(yy+(yy-y)*k))
      const hit=group.querySelector('.cad-line-hit')
      for(const key of ['x1','y1','x2','y2'])hit?.setAttribute(key,line.getAttribute(key)??'0')
      const [a,b]=group.querySelectorAll('circle')
      a.setAttribute('cx',String(x));a.setAttribute('cy',String(y))
      b.setAttribute('cx',String(xx));b.setAttribute('cy',String(yy))
      const labelDelta=active?.delta
      const [desiredX,desiredY]=item.labelAt?project(labelDelta?add(item.labelAt,labelDelta):item.labelAt):[(x+xx)/2,(y+yy)/2]
      const extensions=group.querySelector('.cad-extensions')!
      if(item.anchors){
        const [p,q]=item.anchors.map(project)
        extensions.setAttribute('d','M'+p[0]+' '+p[1]+'L'+x+' '+y+'M'+q[0]+' '+q[1]+'L'+xx+' '+yy)
      }else extensions.setAttribute('d','')
      if (desiredX < -80 || desiredX>w+80 || desiredY < -80 || desiredY>h+80) {
        tag.style.display='none'
        group.querySelector('.cad-leader')!.setAttribute('d','')
        return
      }
      const width=Math.min(w-16,tag.offsetWidth||112)
      const baseX=clamp(desiredX,width/2+7,w-width/2-7)
      let tx=baseX
      const ty=clamp(desiredY,45,h-68)
      let offset:number|undefined
      for(const delta of [0,1,-1,2,-2]){
        tx=clamp(baseX+delta*(width+8),width/2+7,w-width/2-7)
        offset=[0,1,-1,2,-2,3,-3,4,-4,5,-5,6,-6].find(n=>{
          const py=ty+n*row
          return py>=48&&py<h-52&&!(tx+width/2>w-106&&py<144)&&used.every(([u,v,uw])=>Math.abs(tx-u)>(width+uw)/2+4||Math.abs(py-v)>=row-1)
        })
        if(offset!==undefined)break
      }
      if(offset===undefined){tag.style.display='none';group.querySelector('.cad-leader')!.setAttribute('d','');return}
      const py=ty+offset*row
      used.push([tx,py,width])
      tag.style.left=tx+'px';tag.style.top=py+'px'
      group.querySelector('.cad-leader')!.setAttribute('d',Math.hypot(py-desiredY,tx-desiredX)>12?'M'+desiredX+' '+desiredY+'L'+tx+' '+py:'')
    })
  }

  useImperativeHandle(ref,()=>({update}))
  useLayoutEffect(()=>{if(last.current)update(...last.current)},[lines,lineEditing])
  useLayoutEffect(()=>{setEdit(undefined)},[p,visible,unit?.id])
  useLayoutEffect(()=>{setExpanded(false)},[unit?.id])
  const n=Number(edit?.value.trim().replace(',','.'))
  const valid=!!edit?.value.trim() && Number.isFinite(n) && n>=0 && n<=100000
  return <div ref={host} className="cad-distance-layer" hidden={!visible}>
    <svg width="100%" height="100%" aria-hidden="true">
      {lines.map((entry,i)=><g key={i} data-line={i} className={entry.guide?'cad-guide':entry.dim?'cad-editable':'cad-pinned'}>
        <line/><circle r="2.4"/><circle r="2.4"/><path className="cad-extensions"/><path className="cad-leader"/>
        {lineEditing&&onShift&&entry.id&&!p.dimensions?.find(d=>d.id===entry.id)?.locked&&<line className="cad-line-hit" {...pointerHandlers(entry.id,'lineOffset')}/>}
      </g>)}
    </svg>
    {lines.map(({dim,label,guide,id},i)=>id&&onEdit?
      <button className={'cad-distance '+(guide?'cad-guide':'cad-pinned')} key={id} data-dimension-label={i}
        aria-label={'Закреплённый размер · '+label} title="Нажмите для изменения значения. Потяните для смещения подписи."
        {...pointerHandlers(id,'labelShift')} onClick={()=>{if(!suppressClick.current)onEdit(id);suppressClick.current=false}}>{label}</button>:
      dim&&unit&&!unit.locked?
      <button className="cad-distance" key={i} data-dimension-label={i} aria-label={'Изменить · '+label}
        title={label+' · изменить размер'} onClick={e=>{
          const tag=e.currentTarget, parent=host.current!
          setEdit({dim,x:clamp(tag.offsetLeft,106,parent.clientWidth-106),y:clamp(tag.offsetTop,70,parent.clientHeight-70),value:String(Math.round(dim.value*100)/100)})
        }}>{label}</button>:
      <span key={i} className={'cad-distance '+(guide?'cad-guide':'cad-pinned')} data-dimension-label={i}>{label}</span>)}
    {unit&&!detailed&&distances.length>3&&<button className="cad-toggle-dims" aria-pressed={expanded}
      onClick={()=>setExpanded(!expanded)}>{expanded?'Свернуть размеры':'Все размеры'}</button>}
    {edit&&unit&&<form className="cad-distance-input" style={{left:edit.x,top:edit.y}} onSubmit={e=>{
      e.preventDefault()
      if(!valid)return
      onMove(unit.id,resizedPosition(unit,edit.dim,n),unit.angle)
      setEdit(undefined)
    }}>
      <label htmlFor="cad-distance-input">{edit.dim.label}, мм</label>
      <input id="cad-distance-input" inputMode="decimal" autoFocus autoComplete="off" onFocus={e=>e.target.select()}
        value={edit.value} onChange={e=>setEdit({...edit,value:e.target.value})}
        onKeyDown={e=>{if(e.key==='Escape'){e.stopPropagation();setEdit(undefined)}}}/>
      <button type="submit" disabled={!valid} aria-label="Применить размер"><Check size={18}/></button>
      <button type="button" aria-label="Отменить размер" onClick={()=>setEdit(undefined)}><X size={18}/></button>
    </form>}
  </div>
})
