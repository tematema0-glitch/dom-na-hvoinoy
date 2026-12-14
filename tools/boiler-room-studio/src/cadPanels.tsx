import { fromEuler, toEuler, unitOrientation, yaw, type Orientation } from './orientation'
import { useState } from 'react'
import { Box,Eye,EyeOff,Lock,Ruler,Search,Trash2,Unlock,Waypoints } from 'lucide-react'
import { type DimensionRef,type Project,type Unit,type Vec,dimensionPoint,distance,fmt,pName,pipePoints,uid,unitBounds } from './model'
import { IconButton,Modal,Num,Section,Select } from './ui'
import { cadWalls,movementDistances,nearestWall,pointOnWall,resizedPosition } from './cadPlacement'
import { captureAssembly,insertAssembly } from './assemblies'
import { positionRow } from './cadConstraints'
import { check,physicalFingerprint } from './validation'
import { inRoom } from './model'
import { dimensionText } from './dimensionGeometry'

type Commit = (change:(p:Project)=>void)=>void

export function ProjectTree({p,commit,selected,close,choose,openDimension}:{
  p:Project;commit:Commit;selected:string[];close:()=>void;choose:(ids:string[],at?:Vec)=>void;openDimension:(id:string)=>void
}){
  const [query,search]=useState('')
  const visible=(s:string)=>s.toLocaleLowerCase('ru').includes(query.trim().toLocaleLowerCase('ru'))
  const groups=new Map<string,Unit[]>()
  p.units.forEach(u=>{const key=u.groupId??u.id;groups.set(key,[...(groups.get(key)??[]),u])})
  function editDimension(id:string,edit:'hidden'|'locked'|'remove'){
    commit(d=>{
      const dim=d.dimensions?.find(m=>m.id===id)
      if(!dim)return
      if(edit==='remove'){if(!dim.locked)d.dimensions=d.dimensions?.filter(m=>m.id!==id)}
      else dim[edit]=!dim[edit]
    })
  }
  return <Modal title="Дерево проекта" close={close} wide>
    <label className="cad-tree-search"><Search size={16}/><input aria-label="Поиск по проекту" value={query} onChange={e=>search(e.target.value)} placeholder="Найти оборудование, трубу или размер"/></label>
    <Section name={`Оборудование · ${p.units.length}`}>
      {[...groups.values()].filter(row=>row.some(u=>visible(pName(u)))).map(row=><div key={row[0].id} className="cad-tree-row">
        <button className={selected.includes(row[0].id)?'is-selected':''} onClick={()=>choose(row.map(u=>u.id),row[0].at)}>
          <Box size={16}/><span>{row.length>1?`Группа · ${row.map(pName).join(', ')}`:pName(row[0])}</span>{row.some(u=>u.locked)&&<Lock size={14}/>}
        </button>
      </div>)}
    </Section>
    <Section name={`Трубопроводы · ${p.pipes.length}`}>
      {p.pipes.filter(l=>visible(l.label||l.name)).map(l=><div key={l.id} className="cad-tree-row">
        <button className={selected.includes(l.id)?'is-selected':''} onClick={()=>{const pts=pipePoints(p,l);choose([l.id],pts[Math.floor(pts.length/2)])}}>
          <Waypoints size={16}/><span>{l.label||l.name}</span><small>Ø{fmt(l.diameter)}</small>
        </button>
      </div>)}
    </Section>
    <Section name="Размеры и направляющие">
      {(p.dimensions??[]).filter(d=>visible(d.label??'Размер')).map(d=><div key={d.id} className="cad-tree-row">
        <button onClick={()=>openDimension(d.id)}><Ruler size={16}/><span>{d.label??'Размер'}</span><small>{dimensionText(p,d,false)}</small></button>
        <IconButton label={d.hidden?'Показать':'Скрыть'} onClick={()=>editDimension(d.id,'hidden')}>{d.hidden?<EyeOff size={16}/>:<Eye size={16}/>}</IconButton>
        <IconButton label={d.locked?'Разблокировать размер':'Заблокировать размер'} onClick={()=>editDimension(d.id,'locked')}>{d.locked?<Lock size={15}/>:<Unlock size={15}/>}</IconButton>
        <IconButton label="Удалить размер" disabled={d.locked} onClick={()=>editDimension(d.id,'remove')}><Trash2 size={15}/></IconButton>
      </div>)}
      {!p.dimensions?.length&&<p className="hint">Закрепите размер или направляющую инструментом «Измерение».</p>}
    </Section>
  </Modal>
}

export function GuideDialog({refs,commit,close}:{refs:DimensionRef[];commit:Commit;close:()=>void}){
  const [angle,setAngle]=useState(0),[offset,setOffset]=useState(0),[kind,setKind]=useState('line')
  const [a,b]=refs
  const dx=(b?.point[0]??0)-(a?.point[0]??0),dz=(b?.point[2]??0)-(a?.point[2]??0)
  const length=Math.hypot(dx,dz),base=Math.atan2(dz,dx)
  function save(){
    if(!a||!b)return
    const theta=base+(kind==='square'?Math.PI/2:kind==='angle'?angle*Math.PI/180:0)
    const start:Vec=[a.point[0]-Math.sin(theta)*offset,a.point[1],a.point[2]+Math.cos(theta)*offset]
    const end:Vec=[start[0]+Math.cos(theta)*length,start[1],start[2]+Math.sin(theta)*length]
    const direct=kind==='line'&&offset===0
    commit(p=>{
      (p.dimensions??=[]).push({id:uid(),a:direct?a:{point:start},b:direct?b:{point:end},guide:true,label:'Направляющая'})
    });close()
  }
  return <Modal title="Направляющая" close={close}>
    <Select label="Построение" value={kind} onChange={setKind} options={[{value:'line',label:'По двум точкам / параллельно'},{value:'square',label:'Перпендикулярно на плане'},{value:'angle',label:'Под углом на плане'}]}/>
    {kind==='angle'&&<Num label="Угол от измеренного направления" value={angle} suffix="°" onChange={setAngle}/>}
    <Num label="Смещение" value={offset} suffix="мм" onChange={setOffset}/>
    <div className="dialog-actions"><button className="primary" onClick={save} disabled={!b||length<.01&&(kind!=='line'||offset!==0)}>Сохранить</button></div>
  </Modal>
}

export function PositionTools({u,p,commit,transform,selection}:{u:Unit;p:Project;commit:Commit;transform:(id:string,at:Vec,angle:number,orientation?:Orientation)=>void;selection:string[]}){
  const angles=toEuler(unitOrientation(u))
  const rotate=(i:number,value:number)=>{const next=[...angles] as Vec;next[i]=value;const q=fromEuler(next);transform(u.id,u.at,yaw(q),q)}
  const walls=cadWalls(p.room),dims=movementDistances(p,u),selected=p.units.filter(q=>selection.includes(q.id))
  const [wall,setWall]=useState(''),[axis,setAxis]=useState('0'),[gap,setGap]=useState(120),[count,setCount]=useState(3)
  const [problem,setProblem]=useState(''),[candidate,setCandidate]=useState<Project>()
  const targetWall=walls[Number(wall===''?(nearestWall(p.room,u.at)?.index??0):wall)]
  function transfer(){
    if(!targetWall||u.locked||u.wallLock)return
    if(targetWall.length<u.item.size[0]){setProblem('Оборудование шире выбранной стены');return}
    const start=targetWall.a,tangent=targetWall.tangent
    const along=Math.max(u.item.size[0]/2,Math.min(targetWall.length-u.item.size[0]/2,(u.at[0]-start[0])*tangent[0]+(u.at[2]-start[2])*tangent[2]))
    const next=pointOnWall(targetWall,along,u.at[1],u.item.size[2]/2)
    if(unitBounds({...u,at:next}).corners.some(v=>!inRoom(p.room,v[0],v[2]))){
      const angle=Math.atan2(targetWall.inward[0],targetWall.inward[2])*180/Math.PI
      if(unitBounds({...u,at:next,angle}).corners.some(v=>!inRoom(p.room,v[0],v[2]))){setProblem('Габарит выходит за контур помещения');return}
    }
    const q=fromEuler([0,Math.atan2(targetWall.inward[0],targetWall.inward[2])*180/Math.PI,0])
    transform(u.id,next,yaw(q),q)
  }
  function applyRow(action:string){
    const connected=p.pipes.filter(l=>selected.some(u=>l.start?.unit===u.id||l.end?.unit===u.id))
    if(selected.some(u=>u.locked||u.wallLock)||connected.some(l=>p.layers.find(k=>k.id===l.layer)?.locked)){setProblem('Снимите блокировки и отступы с выделенных объектов');return}
    review(positionRow(p,selected,u,action,Number(axis) as 0|2,gap))
  }
  function review(next:Project){
    const known=new Set(check(p,undefined,false).map(physicalFingerprint))
    const issues=check(next,undefined,false).filter(w=>['collision','compatibility','geometry','missing'].includes(w.kind)&&!known.has(physicalFingerprint(w)))
    setProblem(issues[0]?.text??'');setCandidate(next)
  }
  function copy(mirror=false){
    const next=structuredClone(p),source=captureAssembly(p,selection),n=mirror?2:count
    try{for(let i=1;i<n;i++)insertAssembly(next,source,axis==='0'?[gap*i,0,0]:[0,0,gap*i],0,mirror)}
    catch(e){setProblem(e instanceof Error?e.message:'Копирование невозможно');return}
    review(next)
  }
  const lock=()=>commit(d=>{
    const unit=d.units.find(q=>q.id===u.id)!
    if(unit.wallLock){delete unit.wallLock;return}
    const dim=dims.find(k=>k.key==='wall-'+targetWall?.index)
    if(dim&&targetWall)unit.wallLock={wall:targetWall.index,gap:Math.max(0,dim.value)}
  })
  return <Section name="Монтажное положение">
    <div className="cad-position-grid">{dims.slice(0,2).map(dim=><Num key={dim.key} label={dim.label} value={dim.value} min={0} suffix="мм" onChange={v=>transform(u.id,resizedPosition(u,dim,v),u.angle)}/>)}</div>
    <div className="cad-position-grid"><Select label="Монтажная стена" value={String(targetWall?.index??0)} options={walls.map(w=>({value:String(w.index),label:'Стена '+(w.index+1)}))} onChange={setWall}/>
    <Num label="Поворот вокруг Y" value={angles[1]} precision={5} suffix="°" onChange={v=>rotate(1,v)}/></div>
    <div className="paired compact"><button className="subtle" disabled={u.locked||!!u.wallLock} onClick={transfer}>Перенести к стене</button>
    <button className="subtle" disabled={!u.wallLock&&!dims.some(d=>d.key==='wall-'+targetWall?.index)} onClick={lock}>{u.wallLock?'Снять фиксацию':'Фиксировать отступ'}</button></div>
    <details className="plan-details spaced"><summary>Отступы и оси</summary>
      {dims.slice(2).map(dim=><Num key={dim.key} label={dim.label} value={dim.value} min={0} suffix="мм" onChange={v=>transform(u.id,resizedPosition(u,dim,v),u.angle)}/>)}
    </details>
    <details className="plan-details spaced"><summary>Абсолютные координаты</summary>
      <p className="hint">Начало локальных координат корпуса, обычно центр нижней грани.</p>
      <div className="triple">{['X','Y','Z'].map((key,i)=><fieldset key={key} disabled={!!u.locked||!!u.axisLocks?.[i]}>
        <Num label={key} value={u.at[i]} suffix="мм" onChange={v=>{const at=[...u.at] as Vec;at[i]=v;transform(u.id,at,u.angle)}}/>
      </fieldset>)}</div>
      <div className="cad-axis-locks">{['X','Y','Z'].map((axis,i)=><label key={axis}>
        <input type="checkbox" checked={!!u.axisLocks?.[i]} onChange={e=>commit(d=>{
          const item=d.units.find(q=>q.id===u.id)!
          item.axisLocks??=[false,false,false];item.axisLocks[i]=e.target.checked
        })}/> Блок. {axis}
      </label>)}</div>
    </details>
    <details className="plan-details spaced"><summary>Повороты X, Y, Z</summary>
      <p className="hint">Абсолютная ориентация вокруг осей проекта, в порядке X → Y → Z.</p>
      <fieldset disabled={u.locked}><div className="triple">{angles.map((angle,i)=><Num key={i} label={'Угол '+'XYZ'[i]} value={angle} precision={5} suffix="°" onChange={value=>rotate(i,value)}/>)}</div></fieldset>
    </details>
    <details className="plan-details spaced"><summary>Выравнивание и копирование</summary>
      <div className="cad-position-grid"><Select label="Направление" value={axis} onChange={setAxis} options={[{value:'0',label:'Вдоль X'},{value:'2',label:'Вдоль Z'}]}/>
      <Num label="Шаг массива / зазор" value={gap} min={0} suffix="мм" onChange={setGap}/></div>
      {selected.length>1&&<div className="cad-command-grid">
        {Object.entries({center:'По центру',top:'По верхнему краю',bottom:'На одной высоте',equal:'Равномерно',symmetric:'Симметрично',gap:'С зазором'}).map(([v,label])=><button key={v} className="subtle" onClick={()=>applyRow(v)}>{label}</button>)}
        <button className="subtle" onClick={()=>commit(d=>{const id=uid();d.units.filter(q=>selection.includes(q.id)).forEach(q=>q.groupId=id)})}>Сгруппировать</button>
        <button className="subtle" onClick={()=>commit(d=>d.units.filter(q=>q.groupId&&selected.some(s=>s.groupId===q.groupId)).forEach(q=>{delete q.groupId}))}>Разгруппировать</button>
      </div>}
      <Num label="Число в массиве" value={count} min={2} max={24} onChange={n=>setCount(Math.round(n))}/>
      <div className="paired compact"><button className="subtle" onClick={()=>copy()} disabled={!gap}>Создать массив</button><button className="subtle" onClick={()=>copy(true)} disabled={!gap||selected.some(q=>q.item.asset||q.item.verified)}>Зеркальная копия</button></div>
    </details>
    {problem&&!candidate&&<p role="status" className="hint">{problem}</p>}
    {candidate&&<Modal title="Подтвердите размещение" close={()=>setCandidate(undefined)}>
      <p>{problem||'Проверка новых пересечений и подключений завершена.'}</p>
      <button className="primary" onClick={()=>{commit(d=>{d.units=candidate.units;d.pipes=candidate.pipes;d.dimensions=candidate.dimensions;d.mounts=candidate.mounts});setCandidate(undefined)}}>Применить</button>
    </Modal>}
  </Section>
}
