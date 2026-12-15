import { useState } from 'react'
import type { FittingSpec, PipeLink, Project, Unit, Vec } from './model'
import { distance, fmt, linkedPoint, pressSystem, segmentDiameter } from './model'
import { verifiedFits } from './engineering'
import { axisOrientation, compose } from './orientation'
import { add, mul, workplane, type Workplane } from './routing'
import { teeCatalog, makeTee } from './teePlacement'
import { describePipeLink, pipeLinkLabel } from './pipePick'
import { Modal, Num, Select } from './ui'

export function TeeDialog({p,plane,link,close,onApply}:{
  p:Project;plane:Workplane;link?:PipeLink;close:()=>void;onApply:(unit:Unit,spec:FittingSpec,spin:number,placement?:PipeLink,startBranch?:boolean)=>string|void
}){
  const picked=linkedPoint(p,link)
  const length=picked?distance(picked.a,picked.b):0
  const [offset,setOffset]=useState(()=>picked?distance(picked.a,picked.at):0)
  const placement=link&&length>0?{...link,fraction:Math.max(0,Math.min(1,offset/length))}:link
  const hit=linkedPoint(p,placement)
  const available=teeCatalog(p,hit&&pressSystem(hit.parent),hit&&link?segmentDiameter(hit.parent,link.segment):undefined)
  const [id,setId]=useState(available.find(s=>verifiedFits(s)&&s.diameters.every(n=>n===28))?.id??available[0]?.id??'')
  const [spin,setSpin]=useState(0),[position,setPosition]=useState<'plane'|'xyz'>(link?'xyz':'plane')
  const [at,setAt]=useState<Vec>(hit?.at??[p.room.width/2,p.room.height/2,p.room.depth/2])
  const [uv,setUV]=useState([500,700])
  const [angles,setAngles]=useState<Vec>([0,0,0])
  const [problem,setProblem]=useState('')
  const choice=placement&&describePipeLink(p,placement)
  const spec=available.find(s=>s.id===id)
  const wp=workplane(p,plane)
  const center=position==='plane'?add(wp.origin,add(mul(wp.u,uv[0]),mul(wp.v,uv[1]))):at
  function apply(startBranch=false){
    if(!spec)return
    const orientation=compose(axisOrientation([0,0,1],angles[2]),compose(axisOrientation([0,1,0],angles[1]),axisOrientation([1,0,0],angles[0])))
    setProblem(onApply(makeTee(spec,center,orientation),spec,spin,placement,startBranch)??'')
  }
  return <Modal title={link?'Установить тройник':'Добавить отдельный тройник'} close={close} footer={<>
    <button className="subtle" onClick={close}>Отмена</button>
    <button className="primary" disabled={!spec} onClick={()=>apply()}>Установить</button>
    {link&&<button className="subtle" disabled={!spec} onClick={()=>apply(true)}>Установить и начать ответвление</button>}
  </>}>
    {!available.length&&<p role="status">В каталоге нет тройника для этой трубы. Добавьте карточку изделия с монтажными длинами в настройках пресс-системы.</p>}
    {!!available.length&&<Select label="Изделие" options={available.map(s=>({value:s.id,label:[s.maker,s.sku??s.id,s.diameters.join(' × ')+' мм'].filter(Boolean).join(' · ')}))} value={id} onChange={setId}/>}
    {spec&&<p className="hint">От оси до торцов {spec.faces.map(fmt).join(' / ')} мм. {verifiedFits(spec)?'Посадки '+spec.insertions.map(fmt).join(' / ')+' мм.':'Монтажные данные предварительные. Длина реза требует проверки.'}</p>}
    {link?<>{choice&&<p className="hint"><strong>{choice.name}</strong> · {pipeLinkLabel(choice)}</p>}<Num label="От начала участка до оси тройника" value={offset} min={0} max={length} suffix="мм" step={0.1} precision={2} onChange={setOffset}/>
      <p className="hint">Участок {link.segment+1} · {fmt(length)} мм. Центр врезки X/Y/Z {(hit?.at??at).map(fmt).join(' / ')} мм</p>
      <Num label="Угол ответвления" value={spin} suffix="°" onChange={setSpin}/>
      <div className="cad-tee-angles">{[0,90,180,270].map(angle=><button className="subtle" aria-pressed={angle===spin} key={angle} onClick={()=>setSpin(angle)}>{angle}°</button>)}</div>
    </>:<>
      <Select label="Положение центра" value={position} options={[{value:'plane',label:'На активной монтажной плоскости'},{value:'xyz',label:'Точные координаты X/Y/Z'}]} onChange={v=>setPosition(v as typeof position)}/>
      {position==='xyz'?<div className="triple">{at.map((n,i)=><Num key={i} label={'XYZ'[i]+' центра'} value={n} suffix="мм" onChange={value=>setAt(v=>v.map((x,j)=>i===j?value:x) as Vec)}/>)}</div>:
        <div className="paired">{uv.map((n,i)=><Num key={i} label={i===0?'Вдоль плоскости U':'Вдоль плоскости V'} value={n} suffix="мм" onChange={value=>setUV(v=>v.map((x,j)=>i===j?value:x))}/>)}</div>}
      <p className="hint">Центр X/Y/Z {center.map(fmt).join(' / ')} мм</p>
      <div className="triple">{angles.map((n,i)=><Num key={i} label={'Поворот '+'XYZ'[i]} value={n} suffix="°" onChange={value=>setAngles(v=>v.map((x,j)=>i===j?value:x) as Vec)}/>)}</div>
    </>}
    {problem&&<p className="route-warning" role="status">{problem}</p>}
  </Modal>
}
