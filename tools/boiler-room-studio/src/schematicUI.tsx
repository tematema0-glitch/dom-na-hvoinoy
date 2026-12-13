import { useMemo, useRef, useState } from 'react'
import { Box, Download, GitBranch, RotateCcw } from 'lucide-react'
import { type Project, type Point, pName } from './model'
import { schemeSvg } from './schematic'
import { Select } from './ui'

type Props={
  p:Project;commit:(fn:(p:Project)=>void)=>void;system:string;setSystem:(n:string)=>void
  exportSvg:()=>void;exportPdf:()=>void;selected:string[];onSelect:(id:string)=>void;onOpen:(id:string)=>void
}
type Drag={id:string;pointer:number;x:number;y:number;at:Point;latest?:Point}
export function Schematic({p,commit,system,setSystem,exportSvg,exportPdf,selected,onSelect,onOpen}:Props){
  const [temp,setTemp]=useState<Record<string,Point>>({})
  const [zoom,setZoom]=useState(100)
  const active=useRef<Drag|undefined>(undefined)
  const rendered=useMemo(()=>schemeSvg(p,system,temp,selected),[p,system,temp,selected])
  const uid=selected[0]
  const u=p.units.find(u=>u.id===uid)
  const pipe=p.pipes.find(l=>l.id===uid)
  const title=u?pName(u):pipe?pipe.label||'Трубопровод Ø'+pipe.diameter:undefined
  const hit=(el:HTMLElement,x:number,y:number)=>{
    const m=el.querySelector('svg')?.getScreenCTM()
    return m?new DOMPoint(x,y).matrixTransform(m.inverse()):undefined
  }
  const cancel=()=>{active.current=undefined;setTemp({})}
  return <main className="document-page drawings">
    <div className="doc-head"><div><p className="upper"><GitBranch size={16}/> Схема соединений</p><h1>Принципиальная схема</h1><p>{p.name}</p></div><button className="primary" onClick={exportPdf}><Download size={17}/> PDF</button></div>
    <div className="doc-controls">
      <Select label="Инженерная система" value={system} options={[{value:'all',label:'Все системы'},...p.layers.map(l=>({value:l.id,label:l.name})),...p.house?.circuits.length?[{value:'floor-heating',label:'Коллекторы тёплого пола'}]:[]]} onChange={setSystem}/>
      <Select label="Просмотр" value={String(zoom)} options={[100,150,200,300].map(v=>({value:String(v),label:v+' %'}))} onChange={v=>setZoom(+v)}/>
      <button className="subtle" onClick={exportSvg}><Download size={16}/> SVG</button>
      {system!=='floor-heating'&&<button className="subtle" disabled={!Object.keys(p.scheme??{}).length} onClick={()=>commit(d=>delete d.scheme)}><RotateCcw size={15}/> Сбросить компоновку</button>}
      {title&&system!=='floor-heating'&&<button className="subtle" title={title} onClick={()=>onOpen(uid)}><Box size={16}/> Показать в 3D</button>}
    </div>
    <div className="sheet scheme-sheet"><div style={{width:zoom+'%'}} onPointerDown={e=>{
      if(!e.isPrimary||e.button!==0||active.current)return
      const el=(e.target as Element).closest<SVGGElement>('[data-node],[data-route]')
      if(!el)return
      const owner=el.dataset.owner??el.dataset.route
      if(owner)onSelect(owner)
      const point=hit(e.currentTarget,e.clientX,e.clientY)
      const {node:id,x,y}=el.dataset
      if(!id||!point||x===undefined||y===undefined)return
      active.current={id,pointer:e.pointerId,x:point.x,y:point.y,at:[+x,+y]}
      e.currentTarget.setPointerCapture(e.pointerId)
    }} onPointerMove={e=>{
      const a=active.current
      if(a?.pointer!==e.pointerId)return
      const pos=hit(e.currentTarget,e.clientX,e.clientY)
      if(!pos||(!a.latest&&Math.hypot(pos.x-a.x,pos.y-a.y)<1.5))return
      a.latest=[Math.min(rendered.w-42,Math.max(42,a.at[0]+pos.x-a.x)),Math.min(rendered.h-52,Math.max(57,a.at[1]+pos.y-a.y))]
      setTemp({[a.id]:a.latest})
    }} onPointerUp={e=>{
      const a=active.current
      if(a?.pointer!==e.pointerId)return
      const latest=a.latest
      if(latest)commit(d=>{d.scheme??={};d.scheme[a.id]=latest})
      cancel()
    }} onPointerCancel={cancel} dangerouslySetInnerHTML={{__html:rendered.markup}}/></div>
    {system!=='floor-heating'&&<p className="hint spaced">{title&&<strong>{title} · </strong>}Выберите оборудование или трубу, чтобы найти в 3D. Перетащите обозначение для изменения схемы. Положение в котельной сохранится.</p>}
  </main>
}
