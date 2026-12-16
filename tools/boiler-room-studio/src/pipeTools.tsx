import { useMemo, useState, type ChangeEvent } from 'react'
import { Check, ChevronDown, ChevronUp, CircleHelp, Copy, Crosshair, GitBranch, Link2, Minus, Plus, Settings2, Trash2, Undo2, Unplug, Waypoints, Wrench, X } from 'lucide-react'
import { type Anchor, type FittingKind, type FittingSpec, type InlinePart, type Pipe, type PipeLink, type Project, type Vec,
  anchorFor, anchored, catalog, diametersFor, distance, fmt, fittingNodeKey, matchingNodeIds, makeSmartPipe, outline, pipePoints, pName, pressSystem, resolveDimensionPoint, segmentDiameter, uid, universalPress } from './model'
import { type Fitting, type Network, fittingLabels, inlineCatalog, planNetwork, tapCatalog, verifiedFits } from './engineering'
import { add, axes, atDistance, defaultPlane, manualRoutePoint, mul, nearestLink, norm, routeTo, sub, workplane, type PlaneKind, type Workplane } from './routing'
import { deleteRun, resizeRun, splitRouteAt } from './routeEdits'
import { groupIssue, groupRoutes, offsetDirections, offsetVector, outOfSync } from './parallelLinks'
import { routeChoices } from './routeOptions'
import { PipeMaterial } from './PipeMaterial'
import { PipeEditor } from './pipeEditor'
import { detachPipeEnd, pipeRelinks } from './topology'
import { IconButton, Modal, Num, Section, Select, Txt } from './ui'
type Commit=(fn:(p:Project)=>void)=>void
const ws:[PlaneKind,string][]=[['wall','Стена'],['xy','XY · глубина Z'],['xz','XZ · высота Y'],['yz','YZ · смещение X'],['floor','Пол'],['vertical','Вертикаль по азимуту'],['custom','Наклонная']]
const pressSystems=(p:Project)=>[...new Set([universalPress,'VALTEC VT.INOX-PRESS',...p.press?.systems??[],...p.press?.parts.map(r=>r.system)??[]])]
const planeOffset=(kind:PlaneKind)=>kind==='xz'||kind==='horizontal'?'height':'depth'
const offsetLabel=(kind:PlaneKind)=>kind==='wall'?'Стена → ось':kind==='xz'||kind==='horizontal'?'Высота Y':kind==='yz'?'Смещение X':kind==='xy'?'Глубина Z':'Смещение'
const labelPipe=(p:Project,pipe:Pipe)=>pipe.label||p.layers.find(l=>l.id===pipe.layer)?.name||pipe.name

const modes=[
  {value:'manual',label:'Вручную'},{value:'auto',label:'Авто'},{value:'via',label:'Через точки'},{value:'parallel',label:'Параллельно'}
] as const

export function PipeRibbon({p,draft,throughStart,plane,setPlane,diameter,setDiameter,undo,finish,cancel,details,more,press,rewrite,append,toggleSketch}:{
  toggleSketch?:()=>void;throughStart?:boolean;rewrite:(pipe:Pipe)=>void;append?:(pipe:Pipe)=>void;
  p:Project;draft:Pipe;plane:Workplane;setPlane:(w:Workplane)=>void;diameter:number;setDiameter:(n:number)=>void;undo:()=>void;finish:()=>void;cancel:()=>void;details:()=>void;more:boolean;press:()=>void
}){
  const options=diametersFor(p)
  const [precise,setPrecise]=useState(false)
  const [collapsed,setCollapsed]=useState(false)
  const [length,setLength]=useState(250)
  const [axis,setAxis]=useState('X+')
  const choices=routeChoices(draft)
  const choice=choices?.find(c=>c.pipe===draft)
  const start=pipePoints(p,draft).at(-1)
  const canExtend=!!start&&!draft.end&&!draft.branchEnd
  function extend(){
    if(!canExtend)return
    const point=add(start,mul(offsetVector(axis),length))
    ;(append??rewrite)(manualRoutePoint(p,draft,{at:point},diameter))
    setPrecise(false)
  }
  return <div className={'pipe-ribbon'+(collapsed?' ribbon-compact':'')} aria-label="Инструменты рисования трубы">
    <div className="ribbon-routing" hidden={collapsed}>
      {!draft.sketch?<select aria-label="Режим прокладки" value={plane.mode??'manual'} onChange={e=>setPlane({...plane,mode:e.target.value as Workplane['mode']})}>
        {modes.map(m=><option key={m.value} value={m.value}>{m.label}</option>)}
      </select>:<span>Без подбора фитингов</span>}
      {!draft.sketch&&choices&&choice?<select aria-label="Вариант трассы" value={choices.indexOf(choice)}
        onChange={e=>rewrite(choices[+e.target.value].pipe)}>
        {choices.map((c,i)=><option key={i} value={i}>{c.label} · {fmt(c.length)} мм · {c.fittings} фит.</option>)}
      </select>:!toggleSketch&&!draft.sketch?<span>{plane.mode==='via'?'Укажите точки пути':plane.mode==='parallel'?
        (plane.count??2)+' трубы · '+fmt(plane.gap??100)+' мм':plane.mode==='auto'?'Выберите два патрубка':'Укажите поворот'}</span>:null}
      {toggleSketch?<button className="subtle ribbon-sketch-toggle" type="button" aria-pressed={!!draft.sketch} onClick={toggleSketch}>Эскизная прокладка</button>:draft.sketch&&<strong>Эскизная прокладка</strong>}
      {throughStart&&<span title="Глубину можно изменить в параметрах трассы">По торцу</span>}
      {canExtend&&<button className="subtle" type="button" onClick={()=>setPrecise(!precise)} aria-pressed={precise}>Длина</button>}
    </div>
    {!collapsed&&choice&&(choice.service||choice.provisional)&&<div className="routing-notice">
      {choice.service?'Проверьте доступ для обслуживания. ':''}{choice.provisional?'Размеры фитингов предварительные.':''}
    </div>}
    {!collapsed&&precise&&canExtend&&<div className="routing-fields">
      <Num label="Длина участка" min={1} value={length} onChange={setLength} suffix="мм"/>
      <Select label="Направление" value={axis} options={offsetDirections} onChange={setAxis}/>
      <button className="subtle" onClick={extend}>Добавить</button>
    </div>}
    {!collapsed&&!draft.sketch&&<div className="ribbon-main">
      <div className="ribbon-heading"><Waypoints size={17}/><b>Труба</b></div>
      <div className="diameter-pills" aria-label="Наружный диаметр">
        {options.map(d=><button type="button" key={d} aria-label={'Диаметр '+d+' мм'} aria-pressed={diameter===d} className={diameter===d?'chosen':''} onClick={()=>setDiameter(d)}>{d}</button>)}
      </div>
      <button className={'ribbon-more '+(more?'chosen':'')} title="Параметры трассы" aria-label="Параметры трассы" aria-expanded={more} onClick={details}><Settings2 size={17}/></button>
    </div>}
    <div className="ribbon-sub">
      {!collapsed&&<><div className="quick-select"><select aria-label="Рабочая плоскость" value={plane.kind} onChange={e=>setPlane({...plane,kind:e.target.value as PlaneKind})}>{ws.map(([id,name])=><option value={id} key={id}>{name}</option>)}</select><ChevronDown size={12}/></div>
      {plane.kind==='wall'&&<div className="quick-select"><select aria-label="Монтажная стена" value={plane.wall} onChange={e=>setPlane({...plane,wall:+e.target.value})}>
        {outline(p.room).map((_,i)=><option value={i} key={i}>Стена {i+1}</option>)}
      </select><ChevronDown size={12}/></div>}
      {plane.kind!=='floor'&&<div className="ribbon-offset"><Num label={offsetLabel(plane.kind)} value={plane[planeOffset(plane.kind)]} step={.001}
        suffix="мм" onChange={n=>setPlane({...plane,[planeOffset(plane.kind)]:n})}/>
        {!draft.sketch&&plane.kind==='wall'&&<small>До наружной стенки трубы {fmt(plane.depth-diameter/2)} мм</small>}
      </div>}
      <div className="ribbon-spacer"/>
      {!draft.sketch&&<IconButton label="Настроить диаметры и пресс-системы" onClick={press}><Wrench size={15}/></IconButton>}</>}
      <button type="button" className="icon-btn ribbon-collapse" aria-expanded={!collapsed}
        aria-label={collapsed?'Развернуть панель трубы':'Свернуть панель трубы'}
        title={collapsed?'Развернуть панель трубы':'Свернуть панель трубы'}
        onClick={()=>setCollapsed(v=>!v)}>{collapsed?<ChevronUp size={18}/>:<ChevronDown size={18}/>}</button>
      <IconButton label="Убрать последний поворот" disabled={!draft.points.length} onClick={undo}><Undo2 size={16}/></IconButton>
      <IconButton label="Закрыть рисование" onClick={cancel}><X size={16}/></IconButton>
      <button className="primary ribbon-finish" disabled={draft.points.length<2} onClick={finish}><Check size={16}/><span>{draft.sketch?'Сохранить линию':'Завершить трубу'}</span></button>
    </div>
  </div>
}

export function DraftFields({p,draft,plane,setPlane,d,setD,commit,rewrite,routePoint,finish}:{
  p:Project;draft:Pipe;plane:Workplane;setPlane:(w:Workplane)=>void;d:number;setD:(n:number)=>void;
  commit:(patch:(l:Pipe)=>void)=>void;rewrite:(q:Pipe)=>void;routePoint:(pt:Vec,a?:Anchor)=>void;finish:()=>void
}){
  const start=draft.points.at(-1)??workplane(p,plane).origin
  const [point,setPoint]=useState<Vec>(start)
  const [segLength,setSegLength]=useState(250),[axis,setAxis]=useState('X+')
  const [surface,setSurface]=useState(false)
  const projected=useMemo(()=>planNetwork({...p,pipes:[...p.pipes.filter(l=>l.id!==draft.id),draft]}),[p,draft])
  const plan=projected.routes.get(draft.id)
  const issue=projected.issues.find(w=>w.id===draft.id&&w.kind!=='open')
  if(draft.sketch)return <Section name="Эскизная прокладка">
    <p className="hint">Точки в миллиметрах; без фитингов, закупки и раскроя.</p>
    <Select label="Слой" value={draft.layer} options={p.layers.filter(l=>!l.locked).map(l=>({value:l.id,label:l.name}))} onChange={layer=>commit(l=>l.layer=layer)}/>
    <div className="triple">{point.map((v,i)=><Num key={i} label={['X','Y','Z'][i]} value={v} onChange={n=>setPoint(q=>q.map((w,j)=>i===j?n:w) as Vec)}/>)}</div>
    <button className="subtle full" onClick={()=>routePoint(point)}><Plus size={16}/> Поставить точку</button>
  </Section>
  return <>
    <Section name="Трасса">
      <Select label="Режим прокладки" value={plane.mode??'manual'} options={[...modes]} onChange={mode=>setPlane({...plane,mode:mode as Workplane['mode']})}/>
      {plane.mode&&plane.mode!=='manual'&&<Num label="Отступ от стены, пола и потолка" suffix="мм" value={plane.setback??120} min={1} onChange={setback=>setPlane({...plane,setback})}/>}
      {plane.mode==='parallel'&&<>
        <div className="paired">
          <Num label="Всего труб" min={2} max={12} value={plane.count??2} onChange={n=>setPlane({...plane,count:Math.round(n)})}/>
          <Num label="Между осями" min={1} value={plane.gap??100} suffix="мм" onChange={gap=>setPlane({...plane,gap})}/>
        </div>
        <Select label="Сторона смещения" value={plane.shift??'Z+'} options={offsetDirections} onChange={shift=>setPlane({...plane,shift})}/>
        <Select label="Слой параллельных труб" value={plane.companionLayer??''}
          options={[{value:'',label:'Парная система'},...p.layers.filter(l=>!l.locked).map(l=>({value:l.id,label:l.name}))]}
          onChange={companionLayer=>setPlane({...plane,companionLayer:companionLayer||undefined})}/>
        <p className="hint">К выбранным патрубкам подключается основная труба. У параллельных труб концы свободны.</p>
      </>}
      <Select label="Инженерная система" value={draft.layer} options={p.layers.filter(l=>!l.locked||l.id===draft.layer).map(l=>({value:l.id,label:l.name}))} onChange={v=>commit(l=>l.layer=v)}/>
      <Select label="Пресс-система" value={pressSystem(draft)} options={pressSystems(p)} onChange={v=>commit(l=>l.system=v)}/>
      <Select label="Диаметр следующего участка" value={String(d)} options={diametersFor(p).map(n=>({value:String(n),label:'Ø'+n+' мм'}))} onChange={v=>setD(+v)}/>
      <Select label="Рабочая плоскость" value={plane.kind} options={ws.map(([value,label])=>({value,label}))} onChange={v=>setPlane({...plane,kind:v as PlaneKind})}/>
      {plane.kind==='wall'&&<Select label="Стена" value={String(plane.wall)} options={outline(p.room).map((_,i)=>({value:String(i),label:'Стена '+(i+1)}))} onChange={v=>setPlane({...plane,wall:+v})}/>}
      {['xy','yz','wall','vertical','custom'].includes(plane.kind)&&<><Num label={plane.kind==='wall'?(surface?'Зазор до наружной поверхности':'Стена → ось'):offsetLabel(plane.kind)} suffix="мм" value={surface&&plane.kind==='wall'?plane.depth-d/2:plane.depth} onChange={n=>setPlane({...plane,depth:n+(surface&&plane.kind==='wall'?d/2:0)})}/>
      {plane.kind==='wall'&&<label className="toggle-row">От наружной поверхности<input type="checkbox" checked={surface} onChange={e=>setSurface(e.target.checked)}/></label>}</>}
      {['xz','horizontal','custom'].includes(plane.kind)&&<Num label="Высота над чистым полом" value={plane.height} suffix="мм" onChange={n=>setPlane({...plane,height:n})}/>}
      {['vertical','custom'].includes(plane.kind)&&<Num label="Азимут" value={plane.yaw} suffix="°" onChange={n=>setPlane({...plane,yaw:n})}/>}
      {plane.kind==='custom'&&<Num label="Наклон" value={plane.tilt} suffix="°" onChange={n=>setPlane({...plane,tilt:n})}/>}
      <label className="toggle-row">Привязка к патрубкам<input type="checkbox" checked={plane.ports!==false} onChange={e=>setPlane({...plane,ports:e.target.checked})}/></label>
      <label className="toggle-row">Привязка к торцам труб<input type="checkbox" checked={plane.ends!==false} onChange={e=>setPlane({...plane,ends:e.target.checked})}/></label>
      <p className="hint">Клики по плоскости сохраняют её глубину. Alt временно отключает магниты. Для перехода по нормали укажите новую глубину и добавьте точку по нужной оси.</p>
      <Select label={draft.points.length?'Конечный патрубок':'Начальный патрубок'} value="" options={[{value:'',label:'Выбрать патрубок'},...p.units.flatMap(u=>u.item.ports.map((pin,i)=>({value:u.id+':'+i,label:pName(u)+' · '+pin.name})))]} onChange={v=>{
        const [id,i]=v.split(':'),u=p.units.find(q=>q.id===id)
        if(!u)return
        const a=anchorFor(u,+i),hit=anchored(p,a)
        if(hit)routePoint(hit.at,a)
      }}/>
      {issue&&<p className="route-warning">{issue.text}</p>}
      {plan&&draft.points.length>=2&&<div className="route-summary"><strong>{fmt(plan.geometricLength)} мм</strong><span>{plan.fittings.length} фит.</span></div>}
      <div className="fit-preview">{plan?.fittings.map(f=><span key={f.id}>{f.name}</span>)}</div>
    </Section>
    <Section name="Размеры и координаты">
      <div className="triple">{point.map((v,i)=><Num key={i} label={['X','Y','Z'][i]} value={v} onChange={n=>setPoint(q=>q.map((w,j)=>i===j?n:w) as Vec)}/>)}</div>
      <button className="subtle full" onClick={()=>routePoint(point)}><Plus size={16}/> Поставить точку</button>
      <div className="paired spaced"><Num label="Длина участка" value={segLength} min={1} onChange={setSegLength} suffix="мм"/><Select label="Направление" value={axis} options={['X+','X−','Y+','Y−','Z+','Z−']} onChange={setAxis}/></div>
      <button className="subtle full" disabled={!draft.points.length||!!(draft.end||draft.branchEnd)} onClick={()=>{
        const a=axes['XYZ'.indexOf(axis[0])],n=axis[1]==='+'?segLength:-segLength
        const point=add(start,a.map(v=>v*n) as Vec)
        rewrite(manualRoutePoint(p,draft,{at:point},d))
      }}><Plus size={16}/> Участок по оси</button>
      <button className="primary full spaced" disabled={draft.points.length<2} onClick={finish}><Check size={16}/> Завершить трубу</button>
    </Section>
  </>
}

export function InlineMenu({x,y,target,choose,close,tee,focusAt}:{x:number;y:number;target?:string;choose:(id:string)=>void;close:()=>void;tee:()=>void;focusAt:()=>void}){
  return <div className="inline-pop" style={{left:`clamp(8px, ${x}px, calc(100% - 256px))`,top:`clamp(55px, ${y}px, calc(100% - 325px))`}}>
    <div className="inline-pop-head"><Wrench size={16}/><b>{target||'Участок трубы'}</b><IconButton label="Закрыть меню участка" onClick={close}><X size={16}/></IconButton></div>
    <button onClick={tee} className="inline-action"><GitBranch size={16}/> Установить тройник</button>
    <button onClick={focusAt} className="inline-action"><Crosshair size={16}/> Фокус на участке</button>
    <div className="inline-list" aria-label="Встроить арматуру">
      {inlineCatalog.map(id=>{const item=catalog.find(v=>v.id===id)!;return <button key={id} onClick={()=>choose(id)}><Plus size={14}/>{item.name}</button>})}
    </div>
  </div>
}

export function ParallelDialog({p,pipe,onApply,onClose}: {p:Project;pipe:Pipe;onApply:(l:Pipe,more:Pipe[])=>void;onClose:()=>void}){
  const alternatives:Record<string,string>={supply:'return',return:'supply',cold:'hot',hot:'cold'}
  const [gap,setGap]=useState(100),[direction,setDirection]=useState('Z+'),[d,setD]=useState(segmentDiameter(pipe,0))
  const [layer,setLayer]=useState(alternatives[pipe.layer]??pipe.layer)
  const [from,setFrom]=useState(1),[to,setTo]=useState(pipe.points.length-1)
  const [count,setCount]=useState(2),[linked,setLinked]=useState(true)
  const copies=useMemo(()=>groupRoutes(p,pipe,{start:from-1,end:to-1,distance:gap,direction:offsetVector(direction),diameter:d,layer},count,linked),
    [p,pipe,from,to,gap,direction,d,layer,count,linked])
  const problem=useMemo(()=>p.layers.some(l=>l.id===layer&&!l.locked)?groupIssue(p,pipe,copies):'Выберите доступный слой.',[p,pipe,copies,layer])
  return <Modal title="Параллельная труба" close={onClose}>
    <div className="paired"><Num label="Расстояние между осями" value={gap} min={1} suffix="мм" onChange={setGap}/><Select label="Смещение" value={direction} options={['X+','X−','Y+','Y−','Z+','Z−']} onChange={setDirection}/></div>
    <div className="paired"><Num label="Первый участок" value={from} min={1} max={to} onChange={n=>setFrom(Math.round(n))}/><Num label="Последний участок" value={to} min={from} max={pipe.points.length-1} onChange={n=>setTo(Math.round(n))}/></div>
    <div className="paired"><Select label="Диаметр" value={String(d)} options={diametersFor(p).map(n=>({value:String(n),label:'Ø'+n+' мм'}))} onChange={n=>setD(+n)}/>
    <Select label="Назначение" value={layer} options={p.layers.filter(k=>!k.locked).map(l=>({value:l.id,label:l.name}))} onChange={setLayer}/></div>
    <Num label="Всего труб с основной" value={count} min={2} max={12} onChange={n=>setCount(Math.round(n))}/>
    <label className="toggle-row">Следовать за основной трубой<input type="checkbox" checked={linked} onChange={e=>setLinked(e.target.checked)}/></label>
    {problem?<p className="route-warning" role="alert">{problem}</p>:
      <p className="hint">Новых труб — {copies.length}. Концы свободны для подключения.</p>}
    <div className="dialog-actions"><button disabled={!!problem} className="primary" onClick={()=>onApply(copies[0],copies.slice(1))}>
      <Copy size={16}/> Создать</button></div>
  </Modal>
}

export function newInline(p:Project,link:PipeLink,id:string){
  const l=p.pipes.find(pipe=>pipe.id===link.pipe),item=catalog.find(i=>i.id===id)
  if(!l||!item)return
  const part:InlinePart={id:uid(),segment:link.segment,fraction:link.fraction,item:{...structuredClone(item),price:0},length:Math.max(40,item.size[0]),tap:tapCatalog.includes(id)}
  if(id==='fit-5')part.length=90
  return part
}
export function PipeInspector({p,pipe,network,commit,partId,choosePart,onParallel,onBranch,onInsert,onContinue,onCopy,remove,notice}:{
  p:Project;pipe:Pipe;network:Network;commit:Commit;partId?:string;choosePart:(x?:string)=>void;
  onParallel:()=>void;onBranch:()=>void;onInsert:()=>void;onContinue:()=>void;onCopy:()=>void;remove:()=>void;notice:(s:string)=>void
}){
  const plan=network.routes.get(pipe.id)!,pts=plan.points, locked=p.layers.find(l=>l.id===pipe.layer)?.locked
  const [editing,setEditing]=useState<number>()
  const [editingPoint,setEditingPoint]=useState<number>()
  const editor=(editing!==undefined||editingPoint!==undefined)&&<PipeEditor p={p} pipe={pipe} commit={commit} focus={editing??-1} initialPoint={editingPoint} onClose={()=>{setEditing(undefined);setEditingPoint(undefined)}}/>
  const part=plan.fittings.find(f=>f.id===partId)
  const patch=(fn:(q:Pipe)=>void)=>commit(d=>{if(!locked)fn(d.pipes.find(l=>l.id===pipe.id)!)})
  const setD=(i:number,d:number)=>patch(q=>{const ds=pts.slice(1).map((_,j)=>segmentDiameter(q,j));ds[i]=d;q.diameters=ds;q.smart=true})
  const split=(i:number)=>commit(d=>{if(!locked)splitRouteAt(d,pipe,i,.5)})
  const branchDepend=(i:number)=>p.pipes.some(l=>[l.branchStart,l.branchEnd].some(e=>e?.pipe===pipe.id&&[i-1,i].includes(e.segment)))||pipe.inline?.some(q=>q.segment===i-1||q.segment===i)
  function removePoint(i:number){
    if(pipe.parallel||p.pipes.some(l=>l.parallel?.parent===pipe.id)||p.mounts?.some(m=>m.pipe===pipe.id))return notice('Перед удалением узла отсоедините параллельные трубы и опоры.')
    if(branchDepend(i))return notice('Сначала перенесите или отсоедините фитинг в соседнем участке')
    if(segmentDiameter(pipe,i-1)!==segmentDiameter(pipe,i))return notice('Сначала согласуйте диаметры соседних участков')
    commit(p=>{
      const next=structuredClone(pipe);next.diameters=pts.slice(1).map((_,j)=>segmentDiameter(next,j))
      next.nodeIds=matchingNodeIds(pipe);next.nodeIds.splice(i,1);next.points.splice(i,1);next.diameters.splice(i,1)
      next.inline?.filter(a=>a.segment>i).forEach(a=>a.segment--)
      if(next.fittingsAt)next.fittingsAt=Object.fromEntries(Object.entries(next.fittingsAt).flatMap(([k,v])=>{
        const n=Number(k.slice(5))
        return k===fittingNodeKey(pipe,i)?[]:[[/^node:[0-9]+$/.test(k)?'node:'+matchingNodeIds(pipe)[n]:k,v]]
      }))
      pipeRelinks(p,pipe,next,old=>old.segment>i?{...old,segment:old.segment-1}:old.segment<i-1?old:undefined)
    })
  }
  if(pipe.sketch)return <fieldset disabled={locked}>
    {editor}
    <Section name="Эскизная линия">
      <div className="route-summary"><strong>{fmt(plan.geometricLength)} мм</strong><span>По оси трассы</span></div>
      <p className="hint">Фитинги и монтажные длины не рассчитаны. Линия не входит в закупку и раскрой.</p>
      <Txt label="Обозначение" value={pipe.label??''} placeholder="Эскизная линия" onChange={v=>patch(q=>q.label=v)}/>
      <Select label="Слой" value={pipe.layer} options={p.layers.filter(l=>!l.locked||l.id===pipe.layer).map(l=>({value:l.id,label:l.name}))} onChange={v=>patch(q=>q.layer=v)}/>
      <button className="subtle full spaced" onClick={()=>setEditingPoint((pipe.start||pipe.branchStart)?1:0)}>Редактировать точки эскиза</button>
      {!pipe.end&&!pipe.branchEnd&&<button className="subtle full spaced" onClick={onContinue}>Продолжить от конца</button>}
      <button className="subtle full spaced" onClick={onCopy}>Копировать линию</button>
      <button className="subtle full spaced" onClick={remove}>Удалить линию</button>
    </Section>
  </fieldset>
  return <fieldset disabled={locked}>
    {editor}
    <Section name={part?'Фитинг / арматура':'Трубопровод'}>
      {part?<PartFields part={part} p={p} pipe={pipe} patch={patch} clear={()=>choosePart()} notice={notice}/>:<>
        <div className="route-summary"><strong>{fmt(plan.geometricLength)} мм</strong><span>По оси трассы</span></div>
        <div className="route-summary"><strong>{fmt(plan.stockLength)} мм</strong><span>Труба без запаса</span></div>
        {!pipe.parallel&&<button className="subtle full spaced" onClick={()=>setEditing(-1)}><Waypoints size={15}/> Изменить трассу</button>}
        <div className="paired spaced"><button className="subtle" onClick={onBranch}><GitBranch size={15}/> Врезка</button><button className="subtle" onClick={onInsert}><Wrench size={15}/> Арматура</button></div>
        <button className="subtle full spaced" onClick={onParallel}><Copy size={15}/> Параллельная труба</button>
        <button className="subtle full spaced" onClick={onCopy}><Copy size={15}/> Копировать трубопровод</button>
        {!pipe.end&&!pipe.branchEnd&&pipe.ends?.[1]!=='cap'&&<button className="subtle full spaced" onClick={onContinue}><Waypoints size={15}/> Продолжить от конца</button>}
      </>}
    </Section>
    <Section name="Свойства трассы">
      <Txt label="Обозначение" value={pipe.label??''} placeholder={labelPipe(p,pipe)} onChange={v=>patch(q=>q.label=v)}/>
      <Select label="Слой" value={pipe.layer} options={p.layers.filter(l=>!l.locked||l.id===pipe.layer).map(l=>({value:l.id,label:l.name}))} onChange={v=>patch(q=>q.layer=v)}/>
      <Select label="Пресс-система" value={pressSystem(pipe)} options={[...new Set([pressSystem(pipe),...pressSystems(p)])]} onChange={v=>patch(q=>{q.system=v;q.smart=true})}/>
      <PipeMaterial pipe={pipe} update={values=>patch(q=>Object.assign(q,values))}/>
      {pipe.parallel&&<>
        <p className="hint">Связана с трассой «{labelPipe(p,p.pipes.find(l=>l.id===pipe.parallel!.parent)??pipe)}» · {fmt(pipe.parallel.distance)} мм между осями</p>
        {outOfSync(p,pipe)&&<p className="route-warning">Расстояние нарушено. Проверьте отводы и привязки концов.</p>}
        <button className="subtle full" onClick={()=>patch(q=>delete q.parallel)}><Unplug size={15}/> Снять связь для правки</button>
      </>}
      <div className="paired"><Num label="Теплоизоляция" value={pipe.insulation} min={0} onChange={n=>patch(q=>q.insulation=n)} suffix="мм"/><Num label="Закупка за метр" min={0} value={pipe.price} suffix="₽" onChange={n=>patch(q=>q.price=n)}/></div>
      <Select label="Направление потока" value={pipe.flow??''} options={[{value:'',label:'Не указано'},{value:'forward',label:'Начало → конец'},{value:'reverse',label:'Конец → начало'}]} onChange={v=>patch(q=>q.flow=v as Pipe['flow']||undefined)}/>
      {(['start','end'] as const).map((end,i)=><Select key={end} label={i?'Конечное соединение':'Начальное соединение'} value={pipe.ends?.[i]??'none'} options={[{value:'none',label:'Автоматически'},{value:'cap',label:'Заглушка'},{value:'union',label:'Разъёмное соединение'}]} onChange={v=>patch(q=>{q.ends??=['none','none'];q.ends[i]=v as 'none'|'cap'|'union';if(v==='cap')detachPipeEnd(p,q,end)})}/>)}
    </Section>
    <Section name="Участки и отрезки">
      {pts.slice(1).map((b,i)=>{
        const cur=segmentDiameter(pipe,i),spans=plan.spans.filter(s=>s.segment===i)
        return <details className="detail pipe-detail" key={i}><summary>{i+1}. Ø{cur} · {fmt(distance(pts[i],b))} мм</summary>
          <Select label="Наружный диаметр" value={String(cur)} options={[...new Set([cur,...diametersFor(p)])].map(n=>({value:String(n),label:'Ø'+n+' мм'}))} onChange={v=>setD(i,+v)}/>
          <Num label="Свой наружный диаметр" value={cur} min={1} step={.1} suffix="мм" onChange={v=>setD(i,v)}/>
          {spans.map((s,j)=><p className="hint" key={j}>{i+1}.{j+1} · между фитингами {fmt(s.length)} мм · нарезка {s.cutLength===undefined?'требуются размеры':fmt(s.cutLength)+' мм'}</p>)}
          {!pipe.parallel&&<Num label="Осевая длина участка" value={distance(pts[i],b)} min={.6} step={.001} suffix="мм" onChange={n=>{
            const next=resizeRun(p,pipe,i,n)
            if(!next){notice('Для изменения длины освободите один конец участка.');return}
            patch(q=>q.points=next.points)
          }}/>}
          {!pipe.parallel&&<>
            <button className="subtle full spaced" onClick={()=>setEditing(i)}><Waypoints size={15}/> Сместить, задать уклон или обвод</button>
            <button className="subtle full spaced" onClick={()=>split(i)}><Plus size={15}/> Разделить участок</button>
            {pts.length>2&&<button className="subtle full spaced" onClick={()=>{
              const next=structuredClone(p),reason=deleteRun(next,pipe,i)
              if(reason){notice(reason);return}
              const lost=(p.dimensions??[]).filter((d,j)=>
                (['a','b'] as const).some(key=>d[key].pipe?.pipe===pipe.id&&resolveDimensionPoint(p,d[key])&&
                  !resolveDimensionPoint(next,next.dimensions![j][key]))).length
              if(confirm('Удалить участок '+(i+1)+'? Остальные участки останутся на своих местах.'+
                (lost?' Будут потеряны привязки размеров: '+lost+'. Последние точки сохранятся.':'')))
                commit(d=>{d.pipes=next.pipes;d.dimensions=next.dimensions})
            }}><Trash2 size={15}/> Удалить участок</button>}
          </>}
        </details>
      })}
    </Section>
    <Section name="Крепления">
      {(p.mounts??[]).filter(m=>m.pipe===pipe.id).map(m=><div className="point-row" key={m.id}>
        <div className="split"><strong>{m.item.name}</strong><IconButton label="Удалить расстановку креплений" onClick={()=>commit(d=>d.mounts=d.mounts?.filter(q=>q.id!==m.id))}><Trash2 size={15}/></IconButton></div>
        <div className="paired"><Num label="Шаг, заданный пользователем" min={50} suffix="мм" value={m.step} onChange={v=>commit(d=>{d.mounts!.find(q=>q.id===m.id)!.step=v})}/>
        <Num label="Начальный сдвиг" min={0} suffix="мм" value={m.offset} onChange={v=>commit(d=>{d.mounts!.find(q=>q.id===m.id)!.offset=v})}/></div>
      </div>)}
      <button className="subtle full" disabled={(p.mounts??[]).some(q=>q.pipe===pipe.id)} onClick={()=>commit(d=>{d.mounts??=[];d.mounts.push({id:uid(),pipe:pipe.id,step:500,offset:120,item:structuredClone(catalog.find(i=>i.id==='clamp')!)})})}><Plus size={15}/> Расставить хомуты</button>
    </Section>
    <Section name="Узлы и фитинги">
      {plan.fittings.map(f=><button className={'fit-choice '+(partId===f.id?'chosen':'')} key={f.id} onClick={()=>choosePart(f.id)}>{f.name}{f.provisional&&<small>Примерные размеры</small>}</button>)}
      {pts.map((pt,i)=>{
        const side=i===0?'start':i===pts.length-1?'end':undefined
        const attached=side?(pipe[side]??pipe[side==='start'?'branchStart':'branchEnd']):undefined
        return <details className="detail" key={i}><summary>Точка {i+1} · {pt.map(fmt).join(' / ')}</summary>
          {side&&attached?<button className="subtle full" onClick={()=>patch(q=>detachPipeEnd(p,q,side))}><Unplug size={15}/> Отсоединить</button>:<button className="subtle full" onClick={()=>setEditingPoint(i)}>Изменить координаты</button>}
          {!side&&<div className="paired">
            <button className="subtle" onClick={()=>patch(q=>{q.fittingsAt??={};q.fittingsAt[fittingNodeKey(q,i)]={kind:'coupler'}})}><Link2 size={15}/> Муфта</button>
            <button className="subtle" onClick={()=>removePoint(i)}><Trash2 size={15}/> Узел</button>
          </div>}
        </details>
      })}
      <button className="subtle full spaced" onClick={remove}><Trash2 size={15}/> Удалить трассу</button>
    </Section>
  </fieldset>
}

function PartFields({part,p,pipe,patch,clear,notice}:{part:Fitting;p:Project;pipe:Pipe;patch:(f:(q:Pipe)=>void)=>void;clear:()=>void;notice:(s:string)=>void}){
  const component=part.component
  const source=part.key==='branchStart'?pipe.branchStart:part.key==='branchEnd'?pipe.branchEnd:undefined
  const parent=source&&p.pipes.find(l=>l.id===source.pipe)
  const pts=parent?pipePoints(p,parent):[]
  const sourceLength=source&&pts[source.segment+1]?distance(pts[source.segment],pts[source.segment+1]):0
  const options=p.press?.parts.filter(f=>f.kind===part.kind&&f.system===part.system)??[]
  const adjust=(fn:(item:InlinePart)=>void)=>patch(q=>{const item=q.inline?.find(i=>i.id===part.id);if(item)fn(item)})
  return <>
    <div className="part-head"><div><b>{part.name}</b><small>{part.provisional?'Универсальная геометрия · монтажные размеры не подтверждены':'Размеры заданы по документу'}</small></div><IconButton label="Вернуться к трассе" onClick={clear}><X size={15}/></IconButton></div>
    {!!options.length&&<Select label="Изделие из каталога" value={pipe.fittingsAt?.[part.key]?.spec??''} options={[{value:'',label:'Автоматически'},...options.map(o=>({value:o.id,label:[o.maker,o.sku,o.diameters.join(' × ')].filter(Boolean).join(' · ')}))]} onChange={v=>patch(q=>{q.fittingsAt??={};q.fittingsAt[part.key]={...q.fittingsAt[part.key],spec:v||undefined}})}/>}
    {source&&<Num label="Положение тройника вдоль трубы" value={sourceLength*source.fraction} min={1} max={sourceLength-1} suffix="мм" onChange={n=>patch(q=>{const a=part.key==='branchStart'?q.branchStart:q.branchEnd;if(a)a.fraction=n/sourceLength})}/>}
    {component&&<>
      <Num label="Участок" min={1} max={pipe.points.length-1} value={component.segment+1} onChange={v=>adjust(a=>a.segment=Math.round(v)-1)}/>
      <Num label="Положение вдоль участка" min={1} max={99} suffix="%" value={component.fraction*100} onChange={v=>adjust(a=>a.fraction=v/100)}/>
      <Num label="Монтажная длина" min={5} suffix="мм" value={component.length} onChange={v=>adjust(a=>a.length=v)}/>
      <Num label="Поворот вокруг оси" suffix="°" value={component.spin??0} onChange={v=>adjust(a=>a.spin=v)}/>
      <label className="toggle-row">Развернуть направление<input type="checkbox" checked={!!component.reversed} onChange={e=>adjust(a=>a.reversed=e.target.checked)}/></label>
      <Txt label="Документ с монтажными размерами" value={component.source??''} onChange={v=>adjust(a=>a.source=v)}/>
      <Num label="Глубина посадки" min={0} max={component.length/2} value={component.insertion??0} suffix="мм" onChange={v=>adjust(a=>a.insertion=v)}/>
      <button className="subtle full" onClick={()=>{patch(q=>q.inline=q.inline?.filter(c=>c.id!==component.id));clear()}}><Trash2 size={15}/> Удалить арматуру</button>
    </>}
    {!component&&<button className="subtle full spaced" onClick={()=>{
      if(source)patch(q=>detachPipeEnd(p,q,part.key==='branchStart'?'start':'end'))
      else if(part.kind==='cap')patch(q=>{if(q.ends)q.ends[part.key==='end'?1:0]='none'})
      else return notice('Чтобы снять фитинг, измените угол, диаметр или подключение его участка')
      clear()
    }}><Unplug size={15}/> Снять соединение</button>}
  </>
}

function parseNumbers(v:string){return v.trim().split(/[\s;×x]+/i).filter(Boolean).map(x=>Number(x.replace(',','.')))}
const blankSpec=(system=universalPress):FittingSpec=>({id:uid(),kind:'elbow90',system,diameters:[28,28],faces:[47,47],insertions:[0,0]})
export function PressDialog({p,commit,close,notice}:{p:Project;commit:Commit;close:()=>void;notice:(s:string)=>void}){
  const [part,setPart]=useState(()=>blankSpec()),[od,setOd]=useState(diametersFor(p).join(' ')),[sys,setSys]=useState((p.press?.systems??[]).join('\n'))
  const [ds,setDs]=useState(part.diameters.join(' ')),[fs,setFs]=useState(part.faces.join(' ')),[ins,setIns]=useState(part.insertions.join(' '))
  const patch=(fn:(s:FittingSpec)=>void)=>setPart(old=>{const u={...old};fn(u);return u})
  const load=(s:FittingSpec)=>{setPart(structuredClone(s));setDs(s.diameters.join(' '));setFs(s.faces.join(' '));setIns(s.insertions.join(' '))}
  const save=()=>{
    const diameters=parseNumbers(od),spec={...part,diameters:parseNumbers(ds),faces:parseNumbers(fs),insertions:parseNumbers(ins)}
    const count=spec.kind==='cap'?1:spec.kind==='tee'?3:2
    if(!diameters.length||diameters.some(n=>!Number.isFinite(n)||n<1||n>200))return notice('Введите диаметры от 1 до 200 мм через пробел')
    if(!spec.system.trim()||spec.diameters.length!==count||spec.faces.length!==count||spec.insertions.length!==count||
      spec.diameters.some(n=>!Number.isFinite(n)||n<1)||spec.faces.some(n=>!Number.isFinite(n)||n<=0)||spec.insertions.some((n,i)=>!Number.isFinite(n)||n<0||n>spec.faces[i]))return notice('Проверьте число патрубков, размеры и посадки')
    commit(d=>{d.press={diameters,systems:[...new Set(sys.split('\n').map(x=>x.trim()).filter(Boolean))],parts:[...(d.press?.parts??[]).filter(x=>x.id!==spec.id),spec]}})
    notice('Каталог пресс-фитингов сохранён');close()
  }
  const lists=()=>{const diameters=parseNumbers(od);if(!diameters.length||diameters.some(n=>!Number.isFinite(n)||n<1||n>200))return notice('Введите диаметры от 1 до 200 мм через пробел')
    commit(d=>{d.press={parts:d.press?.parts??[],diameters,systems:[...new Set(sys.split('\n').map(x=>x.trim()).filter(Boolean))]}});close()
  }
  return <Modal title="Пресс-системы и размеры" close={close} wide>
    <div className="dialog-grid">
      <div><h3>Рабочий набор</h3><Txt label="Наружные диаметры, мм" value={od} onChange={setOd}/>
        <label className="field"><span>Имена пресс-систем, по одной в строке</span><textarea rows={4} value={sys} onChange={(e:ChangeEvent<HTMLTextAreaElement>)=>setSys(e.target.value)}/></label>
        <button className="subtle full" onClick={lists}><Check size={16}/> Сохранить набор</button>
        <p className="hint spaced">Артикулы и подтверждённые размеры вводятся по документации производителя.</p>
      </div>
      <div>
        <h3>Фитинг</h3>
        <Select label="Карточка" value={(p.press?.parts??[]).some(x=>x.id===part.id)?part.id:''} options={[{value:'',label:'Новое изделие'},...(p.press?.parts??[]).map(r=>({value:r.id,label:[fittingLabels[r.kind],r.sku,r.diameters.join(' × ')].filter(Boolean).join(' · ')}))]} onChange={id=>load(p.press?.parts.find(x=>x.id===id)??blankSpec())}/>
        <div className="paired"><Select label="Тип" value={part.kind} options={Object.entries(fittingLabels).map(([value,label])=>({value,label}))} onChange={v=>patch(f=>f.kind=v as FittingKind)}/><Txt label="Пресс-система" value={part.system} onChange={v=>patch(f=>f.system=v)}/></div>
        <div className="paired"><Txt label="Производитель" value={part.maker??''} onChange={v=>patch(f=>f.maker=v)}/><Txt label="Артикул" value={part.sku??''} onChange={v=>patch(f=>f.sku=v)}/></div>
        <Txt label="Диаметры портов в порядке вход / выход / ответвление" value={ds} onChange={setDs}/>
        <Txt label="Расстояния от пересечения осей до торцов, мм" value={fs} onChange={setFs}/>
        <Txt label="Глубины посадки для каждого порта, мм" value={ins} onChange={setIns}/>
        <Txt label="Документ-источник" value={part.source??''} onChange={v=>patch(f=>f.source=v)}/>
        <Txt label="Резьбовой патрубок · тип и номинал" value={part.nominal??''} placeholder="например, резьба наружная G 1" onChange={v=>patch(f=>f.nominal=v)}/>
        <div className="paired"><Num label="Минимум прямого участка" suffix="мм" value={part.minStraight??0} min={0} onChange={v=>patch(f=>f.minStraight=v)}/><Num label="Зазор для клещей" suffix="мм" value={part.clearance??0} min={0} onChange={v=>patch(f=>f.clearance=v)}/></div>
        <div className="paired"><Txt label="Профиль инструмента" value={part.tool??''} onChange={v=>patch(f=>f.tool=v)}/><Num label="Закупочная цена" suffix="₽" value={part.price??0} min={0} onChange={v=>patch(f=>f.price=v)}/></div>
        <button className="primary full" onClick={save}><Check size={16}/> Сохранить фитинг</button>
      </div>
    </div>
  </Modal>
}
