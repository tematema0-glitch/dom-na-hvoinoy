import {useMemo, useState} from 'react'
import {type Pipe, type Project, type Vec, distance, fmt, pipePoints, segmentDiameter} from './model'
import {adjustSlope, bypassRun, reroute, setRoutePoints, shiftRunRange} from './routeEdits'
import {routeChoices, type RouteChoice} from './routeOptions'
import {offsetDirections, offsetVector, syncParallelRoutes} from './parallelLinks'
import {mul} from './routing'
import {check, physicalFingerprint} from './validation'
import {Modal, Num, Select} from './ui'

type View='iso'|'top'|'front'|'side'
type Edit='route'|'move'|'level'|'slope'|'bypass'|'points'
const actions=[
  {value:'points',label:'Редактировать точки'},
  {value:'route',label:'Перестроить трассу'},
  {value:'move',label:'Сдвинуть участок'},
  {value:'level',label:'Изменить высоту оси'},
  {value:'slope',label:'Изменить уклон'},
  {value:'bypass',label:'Добавить обвод'}
]
const views=[
  {value:'iso',label:'Изометрия'},{value:'top',label:'Сверху'},
  {value:'front',label:'Спереди'},{value:'side',label:'Сбоку'}
]

function RoutePreview({before,after,view}:{before:Vec[];after:Vec[];view:View}){
  function project([x,y,z]:Vec){
    if(view==='front')return [x,-y]
    if(view==='side')return [z,-y]
    if(view==='top')return [x,z]
    return [(x-z)*Math.sqrt(3)/2,(x+z)/2-y]
  }
  const all=[...before,...after].map(project)
  const x=all.map(v=>v[0]),y=all.map(v=>v[1])
  const x0=Math.min(...x),y0=Math.min(...y)
  const width=Math.max(...x)-x0,height=Math.max(...y)-y0
  const scale=Math.min(350/Math.max(width,1),150/Math.max(height,1))
  function place(pt:Vec){
    const [x,y]=project(pt)
    return [190+scale*(x-x0-width/2),90+scale*(y-y0-height/2)]
  }
  return <svg role="img" viewBox="0 0 380 180" width="100%" aria-label="Изменение трассы. Штрихом показан исходный маршрут">
    <polyline points={before.map(place).join(' ')} fill="none" stroke="var(--muted)" strokeWidth="2" strokeDasharray="5 4"/>
    <polyline points={after.map(place).join(' ')} fill="none" stroke="var(--blue)" strokeWidth="2.5" strokeLinejoin="round"/>
    {after.map((pt,i)=>{
      const [x,y]=place(pt)
      return <circle key={i} cx={x} cy={y} r={i===0||i===after.length-1?4:2.5} fill="var(--surface)" stroke="var(--blue)" strokeWidth={1.5}/>
    })}
  </svg>
}

type Props={p:Project;pipe:Pipe;focus:number;initialPoint?:number;onClose:()=>void;commit:(change:(next:Project)=>void)=>void}
export function PipeEditor({p,pipe,focus,initialPoint,onClose,commit}:Props){
  const [action,setAction]=useState<Edit>(pipe.sketch||initialPoint!==undefined?'points':focus<0&&!pipe.manual?'route':'move')
  const [i,setSegment]=useState(Math.max(focus,0)),[last,setLast]=useState(Math.max(focus,0))
  const [node,setNode]=useState(initialPoint??((pipe.start||pipe.branchStart)?1:0))
  const [editedPoints,setEditedPoints]=useState(()=>structuredClone(pipePoints(p,pipe)))
  const nodeLocked=node===0&&!!(pipe.start||pipe.branchStart)||node===pipe.points.length-1&&!!(pipe.end||pipe.branchEnd)
  const [axis,setAxis]=useState('Y+'),[gap,setGap]=useState(200),[margin,setMargin]=useState(200)
  const [slope,setSlope]=useState(0),[option,setOption]=useState(0)
  const [view,setView]=useState<View>('iso')
  const points=pipePoints(p,pipe)
  const [level,setLevel]=useState(points[i][1])
  const known=useMemo(()=>new Set(check(p,undefined,false).map(physicalFingerprint)),[p])
  const routes=useMemo(()=>action==='route'?reroute(p,pipe):undefined,[p,pipe,action])
  const choices:RouteChoice[]=routes?.pipe?routeChoices(routes.pipe)??[]:[]
  const result=useMemo(()=>{
    const next={...p,pipes:structuredClone(p.pipes),dimensions:structuredClone(p.dimensions)}
    let edited:Pipe|undefined
    let reason=''
    switch(action){
      case 'route':
        if(p.dimensions?.some(d=>[d.a,d.b].some(ref=>ref.pipe?.pipe===pipe.id))){
          reason='К трассе привязан размер. Для сохранения привязки измените отдельный участок.'
          break
        }
        edited=choices[option]?.pipe
        reason=routes?.reason??''
        break
      case 'points':
        edited=setRoutePoints(p,pipe,editedPoints)
        reason='Проверьте координаты: точки не должны совпадать, подключённые концы закреплены.'
        break
      case 'move':
        edited=shiftRunRange(p,pipe,i,last,mul(offsetVector(axis),gap))
        break
      case 'level':
        edited=shiftRunRange(p,pipe,i,last,[0,level-pipePoints(p,pipe)[i][1],0])
        break
      case 'slope':
        edited=adjustSlope(p,pipe,i,slope)
        reason='Выберите участок с горизонтальной проекцией и свободным концом.'
        break
      case 'bypass':
        edited=bypassRun(next,pipe,i,offsetVector(axis),gap,margin)
        reason='Проверьте поперечное направление, отступы от концов и наличие врезок. Занятый участок сначала разделите.'
    }
    if(!edited)return {error:reason||'Конец участка закреплён. Выберите промежуточный участок или добавьте обвод.'}
    next.pipes[next.pipes.findIndex(l=>l.id===pipe.id)]=edited
    syncParallelRoutes(next)
    const issues=check(next,undefined,false).filter(w=>!known.has(physicalFingerprint(w)))
    const problem=issues.find(w=>!['service','unverified'].includes(w.kind))
    return {next,edited,error:problem?.text,warning:issues[0]?.text}
  },[p,pipe,action,axis,i,last,editedPoints,level,gap,margin,slope,option,routes,known])
  const after=result.edited&&result.next?pipePoints(result.next,result.edited):[]
  const actual=after.slice(1).reduce((length,v,j)=>length+distance(v,after[j]),0)
  const apply=()=>{
    if(!result.next||result.error)return
    const {pipes,dimensions}=result.next
    commit(d=>{d.pipes=pipes;d.dimensions=dimensions})
    onClose()
  }
  return <Modal title="Редактирование трассы" close={onClose} footer={<>
    <button className="subtle" onClick={onClose}>Отменить</button>
    <button className="primary" onClick={apply} disabled={!!result.error||!result.edited}>Применить</button>
  </>}>
    <div className="paired">
      <Select label="Действие" options={pipe.sketch?actions.filter(a=>a.value==='points'):actions} value={action} onChange={v=>setAction(v as Edit)}/>
      <Select label="Проекция" options={views} value={view} onChange={v=>setView(v as View)}/>
    </div>
    {action==='route'&&choices.length>0&&<Select label="Варианты" value={String(option)} onChange={v=>setOption(+v)}
      options={choices.map((choice,i)=>({value:String(i),label:choice.label+' · '+fmt(choice.length)+' мм · '+choice.fittings+' фит.'}))}/>}
    {action!=='route'&&action!=='points'&&<Select label="Участок" value={String(i)} onChange={v=>{setSegment(+v);setLast(+v);setLevel(points[+v][1])}}
      options={points.slice(1).map((pt,i)=>({value:String(i),label:(i+1)+' · '+fmt(distance(pt,points[i]))+' мм · Ø'+segmentDiameter(pipe,i)}))}/>}
    {(action==='level'||action==='move')&&<Select label="Последний участок диапазона" value={String(last)}
      onChange={v=>setLast(+v)} options={points.slice(1).map((pt,j)=>({value:String(j),label:(j+1)+' · '+fmt(distance(pt,points[j]))+' мм'})).slice(i)}/>}
    {action==='points'&&<>
      <Select label="Точка трассы" value={String(node)} onChange={v=>setNode(+v)}
        options={editedPoints.map((pt,j)=>({value:String(j),label:(j+1)+' · '+pt.map(fmt).join(' / ')}))}/>
      {nodeLocked?<p className="hint">Эта точка привязана к патрубку или другой трубе.</p>:
        <div className="triple">
          {(['X','Y','Z'] as const).map((axis,k)=><Num key={axis} label={axis} suffix="мм" step={.1}
            value={editedPoints[node][k]} onChange={n=>setEditedPoints(old=>old.map((pt,j)=>j===node?pt.map((v,l)=>l===k?n:v) as Vec:pt))}/>)}
        </div>}
      <p className="hint">Измените все нужные точки, затем нажмите «Применить». До этого проект не меняется.</p>
    </>}
    {(action==='move'||action==='bypass')&&<div className="paired">
      <Select label="Сторона" options={offsetDirections} value={axis} onChange={setAxis}/>
      <Num label="Смещение" value={gap} min={1} suffix="мм" onChange={setGap}/>
    </div>}
    {action==='bypass'&&<Num label="Прямой участок с каждого конца" value={margin} min={1} suffix="мм" onChange={setMargin}/>}
    {action==='level'&&<Num label="Высота начала участка над полом" value={level} min={0} suffix="мм" onChange={setLevel}/>}
    {action==='slope'&&<Num label="Подъём по ходу трубы" value={slope} step={.1} suffix="мм/м" onChange={setSlope}/>}
    <RoutePreview before={points} after={after} view={view}/>
    {after.length>1&&<p className="hint">Новая длина по оси {fmt(actual)} мм. Штрихом показана исходная трасса.</p>}
    {(result.error||result.warning)&&<p className="route-warning" role="alert">{result.error||result.warning}</p>}
  </Modal>
}
