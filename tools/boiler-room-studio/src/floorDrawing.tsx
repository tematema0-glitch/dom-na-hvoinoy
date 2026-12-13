import { type PointerEvent, useEffect, useMemo, useRef, useState } from 'react'
import { type HouseLevel, type Collector, type Circuit, area, box2, collectorPort, dist2, edges, labelAnchor } from './house'
import { type Point, fmt } from './model'
import { type LoopRow } from './floorSchedule'
import { type Trace } from './floorHeat'
import { type FloorCoverage, type MaskRun } from './floorCoverage'
import { floorPath } from './floorDocs'

type Bounds={x:number;z:number;w:number;h:number}
const plot=(p:Point[])=>p.map(q=>q.join(',')).join(' ')
export const drawingLayers={walls:'Стены и проходы',body:'Трубы укладки',leads:'Подводки',collectors:'Коллекторы',dimensions:'Размеры',zones:'Запретные зоны и шаг',warnings:'Геометрические предупреждения'} as const
export type DrawingLayer=keyof typeof drawingLayers
type Props={
  level:HouseLevel; rows:LoopRow[]; collectors:Collector[]; room?:string; selected?:string; marked?:string;
  floor:boolean; coverage:FloorCoverage[]; tool:string; grid:number; pen:Point[]; cursor?:Point; preview?:Trace; invalid?:boolean; fit:number;
  pick:(point:Point,target:string|null,dragged:boolean)=>void; move:(p:Point,drag:boolean)=>void;
  dimension:(i:number)=>void; focus?:Point; measured:Point[]; layers?:DrawingLayer[];
}
export function FloorDrawing({level,rows,collectors,room,selected,marked,floor,coverage,tool,grid,pen,cursor,preview,invalid,fit,pick,move,dimension,focus,measured,layers}:Props){
  const initial=()=>{
    const b=box2(level.outline),g=Math.max(460,(b.right-b.x)*.055)
    return {x:b.x-g,z:b.z-g,w:b.right-b.x+2*g,h:b.back-b.z+2*g}
  }
  const labels=useMemo(()=>new Map(level.rooms.map(r=>[r.id,labelAnchor(r.outline)])),[level.rooms])
  const [view,setView]=useState(initial),ref=useRef<SVGSVGElement>(null)
  const pointers=useRef(new Map<number,Point>()),press=useRef<{xy:Point;target:string|null;mode:'draw'|'pan'|'tap';dragged:boolean}|undefined>(undefined)
  const pair=useRef<{middle:Point;d:number}|undefined>(undefined),scale=useRef<DOMMatrix|undefined>(undefined)
  useEffect(()=>{setView(initial())},[level.id,fit])
  useEffect(()=>{
    if(focus)setView(v=>({x:focus[0]-v.w/4,z:focus[1]-v.h/4,w:v.w/2,h:v.h/2}))
  },[focus])
  function coord(p:Point,matrix=ref.current?.getScreenCTM()?.inverse()??undefined):Point{
    if(!matrix)return [0,0]
    const q=new DOMPoint(...p).matrixTransform(matrix)
    return [q.x,q.y]
  }
  function transform(mid:Point,last:Point,k:number,matrix?:DOMMatrix){
    const a=coord(mid,matrix),b=coord(last,matrix)
    setView(v=>{
      const f=Math.max(.4,Math.min(2.5,k))
      if(v.w*f<350||v.w*f>120000)return v
      return {x:b[0]+(v.x-a[0])*f,z:b[1]+(v.z-a[1])*f,w:v.w*f,h:v.h*f}
    })
  }
  useEffect(()=>{
    const svg=ref.current
    if(!svg)return
    const wheel=(e:WheelEvent)=>{
      e.preventDefault();const a:Point=[e.clientX,e.clientY];transform(a,a,Math.exp(e.deltaY*.0016))
    }
    svg.addEventListener('wheel',wheel,{passive:false})
    return ()=>svg.removeEventListener('wheel',wheel)
  },[])
  function down(e:PointerEvent<SVGSVGElement>){
    if(e.button>1)return
    const xy:Point=[e.clientX,e.clientY],key=(e.target as SVGElement).closest('[data-plan-id]')?.getAttribute('data-plan-id')??null
    pointers.current.set(e.pointerId,xy);e.currentTarget.setPointerCapture(e.pointerId);scale.current=ref.current?.getScreenCTM()?.inverse()??undefined
    if(pointers.current.size>1){
      press.current=undefined;const [a,b]=[...pointers.current.values()];pair.current={middle:[(a[0]+b[0])/2,(a[1]+b[1])/2],d:dist2(a,b)};return
    }
    const mode=e.button===1||tool==='pan'?'pan':tool==='manual'?'draw':'tap'
    press.current={xy,target:key,mode,dragged:false}
  }
  function moving(e:PointerEvent<SVGSVGElement>){
    const xy:Point=[e.clientX,e.clientY]
    if(pointers.current.has(e.pointerId))pointers.current.set(e.pointerId,xy)
    if(pointers.current.size>1){
      const [a,b]=[...pointers.current.values()],m:Point=[(a[0]+b[0])/2,(a[1]+b[1])/2],d=dist2(a,b)
      if(pair.current)transform(m,pair.current.middle,pair.current.d/Math.max(10,d))
      pair.current={middle:m,d};return
    }
    if(pair.current)return
    const k=press.current
    if(k?.mode==='pan'){
      transform(xy,k.xy,1);k.xy=xy;return
    }
    const drag=k?.mode==='draw'&&(k.dragged||dist2(k.xy,xy)>8)
    if(drag&&k&&!k.dragged){k.dragged=true;move(coord(k.xy),true)}
    move(coord(xy),!!drag)
  }
  function finish(e:PointerEvent<SVGSVGElement>,cancelled=false){
    const k=press.current
    pointers.current.delete(e.pointerId)
    if(!pointers.current.size)pair.current=undefined
    press.current=undefined
    if(k&&k.mode!=='pan'&&!cancelled)pick(coord([e.clientX,e.clientY]),k.target,k.dragged)
  }
  const mask=useMemo(()=>{
    const path=(runs:MaskRun[])=>runs.map(r=>`M${r.x.toFixed(2)},${r.z.toFixed(2)}h${r.width.toFixed(2)}v${r.height.toFixed(2)}h${(-r.width).toFixed(2)}Z`).join('')
    return coverage.map(c=>({room:c.room,covered:path(c.coveredRuns),open:path(c.uncoveredRuns)}))
  },[coverage])
  const label=(at:Point,value:string,key:string,props={})=><text key={key} x={at[0]} y={at[1]} textAnchor="middle" fontSize={view.w/62} {...props}>{value}</text>
  const thick=Math.max(24,view.w*.0025),dot=Math.max(26,view.w*.0024),b=box2(level.outline)
  const visible=(key:DrawingLayer)=>!layers||layers.includes(key)
  const detail=view.w<8700
  const base=Math.max(150,grid||100),large=base<250?base*5:base*2
  return <svg className={'floor-plan '+(tool==='pan'?'pan':'')} ref={ref} viewBox={[view.x,view.z,view.w,view.h].join(' ')} role="group" aria-label="Редактируемый план этажа"
    onPointerDown={down} onPointerMove={moving} onPointerUp={e=>finish(e)} onPointerCancel={e=>finish(e,true)} onContextMenu={e=>e.preventDefault()}>
    <defs>
      <pattern id="small-plan-grid" width={large} height={large} patternUnits="userSpaceOnUse"><path d={`M${large} 0H0V${large}`} fill="none" stroke="var(--plan-grid)" strokeWidth={Math.max(3,view.w/1800)}/></pattern>
      <pattern id="plan-block" width={150} height={150} patternUnits="userSpaceOnUse"><path d="M0 150L150 0M-75 75L75 -75M75 225L225 75" stroke="#b08260" strokeWidth="12" opacity=".45"/></pattern>
    </defs>
    <rect x={view.x-view.w} y={view.z-view.h} width={view.w*3} height={view.h*3} fill="url(#small-plan-grid)"/>
    <polygon points={plot(level.outline)} className="plan-outline" strokeWidth={visible('walls')?Math.max(18,level.wall*.26):0}/>
    {level.underlay&&<image href={level.underlay.data} x={level.underlay.origin[0]} y={level.underlay.origin[1]} width={level.underlay.width} height={level.underlay.height} opacity={level.underlay.opacity} transform={`rotate(${level.underlay.angle} ${level.underlay.origin.join(' ')})`} pointerEvents="none"/>}
    {level.rooms.map(r=>{
      const active=r.id===room,[x,z]=labels.get(r.id)!
      return <g key={r.id}>
        <polygon points={plot(r.outline)} className={'plan-room '+(active?'active':'')} strokeWidth={visible('walls')?Math.max(thick,level.wall*.26):0} fillOpacity={level.underlay? .18 : .84} data-plan-id={'room:'+r.id}/>
        <g className="plan-room-label" pointerEvents="none">{label([x,z],r.name,'name')}{label([x,z+view.w/47],fmt(area(r.outline)/1e6)+' м²','area',{className:'plan-label-unit'})}</g>
        {visible('zones')&&r.zones.map(q=><g data-plan-id={'zone:'+q.id} key={q.id}>
          <polygon points={plot(q.outline)} fill={q.type==='pitch'?'#659ac34a':'url(#plan-block)'} stroke={marked===q.id?'#ea764c':q.type==='pitch'?'#659ac3':'#ab8265'} strokeWidth={thick*.8} strokeDasharray={`${dot*2} ${dot}`}/>
          {detail&&label(q.outline[0],q.type==='pitch'?q.step+' мм':q.name,'zone',{className:'plan-zone-label'})}
        </g>)}
      </g>
    })}
    {mask.map(m=><g key={m.room} data-coverage-room={m.room} pointerEvents="none">
      <path d={m.covered} className="coverage-mask-covered"/><path d={m.open} className="coverage-mask-open"/>
    </g>)}
    {visible('walls')&&level.lines.map(l=><line key={l.id} data-plan-id={'line:'+l.id} x1={l.from[0]} y1={l.from[1]} x2={l.to[0]} y2={l.to[1]} stroke={marked===l.id?'#e36f4b':l.kind==='joint'||l.kind==='pour'?'#a77a53':'#7c899b'} strokeWidth={Math.max(thick,l.width*(l.kind==='joint'||l.kind==='pour'?.18:1))} strokeDasharray={l.kind==='joint'||l.kind==='pour'?'90 55':undefined} strokeLinecap="round"/>)}
    {visible('walls')&&level.passages.map(s=><g key={s.id} data-plan-id={'pass:'+s.id}>
      <circle cx={s.at[0]} cy={s.at[1]} r={Math.max(dot*2,s.width/6)} className={'plan-passage '+(marked===s.id?'active':'')} strokeWidth={thick*.8}/>
      {detail&&label([s.at[0],s.at[1]-dot*3.8],s.kind==='sleeve'?'Гильза':s.kind==='window'?'Окно':'Проход','label',{className:'plan-zone-label'})}
    </g>)}
    {floor&&rows.map(({c,trace,issues})=>{
      const fading=!!selected&&selected!==c.id,start=c.points[0],end=c.points.at(-1),broken=visible('warnings')&&issues.some(x=>x.blocking)
      const arrow=trace.parts.find(p=>p.section==='body'&&p.type==='line'&&p.length>dot*8)
      return <g opacity={fading?.25:1} key={c.id} className="plan-loop" data-plan-id={'loop:'+c.id}>
        {(['body','feed','back'] as const).filter(s=>visible(s==='body'?'body':'leads')).map(section=>{
          const d=floorPath(trace,section)
          return <g key={section}><path d={d} fill="none" stroke="transparent" strokeWidth={dot*5}/><path d={d} fill="none" stroke={broken?'#ad514c':c.color} strokeWidth={Math.max(c.settings.diameter,thick*(selected===c.id?1.53:.82))} strokeDasharray={section==='body'?undefined:section==='feed'?`${dot*2.4} ${dot*.7}`:`${dot*1.05} ${dot*.9}`} strokeLinecap="round"/></g>
        })}
        {visible('body')&&start&&<circle cx={start[0]} cy={start[1]} r={dot*1.55} fill={c.color}/>}
        {visible('body')&&end&&<circle cx={end[0]} cy={end[1]} r={dot*1.22} fill="var(--plan-bg)" stroke={c.color} strokeWidth={thick*.8}/>}
        {visible('body')&&start&&(!fading||detail)&&label([start[0]+view.w*.026,start[1]-dot*3],c.name,c.id,{className:'plan-loop-label',fill:c.color})}
        {visible('body')&&arrow&&(selected===c.id||detail)&&<path d={`M${-dot} ${-dot}L${dot} 0L${-dot} ${dot}`} fill="none" stroke={c.color} strokeWidth={thick*.6}
          transform={`translate(${(arrow.a[0]+arrow.b[0])/2} ${(arrow.a[2]+arrow.b[2])/2}) rotate(${Math.atan2(arrow.b[2]-arrow.a[2],arrow.b[0]-arrow.a[0])*180/Math.PI})`}/>}
        {broken&&selected===c.id&&issues.filter(i=>i.at).map((i,n)=><circle key={i.code+n} cx={i.at![0]} cy={i.at![1]} r={dot*3} fill="none" stroke="#ce383e" strokeWidth={thick}/>)}
      </g>
    })}
    {floor&&visible('collectors')&&collectors.map(c=>{
      const parts=[false,true].map(isBack=>({q:collectorPort(c,1,isBack),end:collectorPort(c,c.ways,isBack),isBack,color:isBack?'#377eaa':'#bd5546'}))
      return <g key={c.id} data-plan-id={'collector:'+c.id}>
        <circle cx={c.at[0]} cy={c.at[1]} r={dot*6} fill="transparent"/>
        {parts.map(({q,end,color,isBack})=><g key={color}>
          <line x1={q[0]} y1={q[2]} x2={end[0]} y2={end[2]} stroke={color} strokeWidth={dot*1.65} strokeLinecap="round"/>
          {Array.from({length:c.ways},(_,i)=>{const v=collectorPort(c,i+1,isBack),picked=rows.some(r=>r.c.id===selected&&r.c.collector===c.id&&r.c.way===i+1)
            return <circle key={i} cx={v[0]} cy={v[2]} r={dot*(picked?1.9:.85)} fill={picked?'#eec16c':color} stroke="var(--plan-bg)" strokeWidth={dot*.25}/>
          })}
        </g>)}
        {label([c.at[0],c.at[1]-dot*4.5],c.name,c.id,{className:'plan-loop-label',fill:marked===c.id?'#bd5546':undefined})}
      </g>
    })}
    {visible('dimensions')&&room&&tool==='select'&&level.rooms.find(r=>r.id===room)&&edges(level.rooms.find(r=>r.id===room)!.outline).map(([a,b],i)=>{
      const txt:Point=[(a[0]+b[0])/2,(a[1]+b[1])/2-dot*2.2]
      return <g key={i} data-plan-id={'dim:'+i} role="button" tabIndex={0} aria-label={'Размер стороны '+(i+1)+' · '+fmt(dist2(a,b))+' мм'} onKeyDown={e=>{if(e.key==='Enter')dimension(i)}}>
        <rect x={txt[0]-view.w*.036} y={txt[1]-view.w*.014} width={view.w*.072} height={view.w*.02} rx={dot*.7} className="plan-dim-box"/>
        {label(txt,fmt(dist2(a,b)),''+i,{className:'plan-annotation'})}
      </g>
    })}
    {pen.length>0&&!preview&&<polyline points={plot([...pen,...cursor?[cursor]:[]])} fill="none" stroke="#227da7" strokeWidth={thick*1.26} strokeDasharray={`${dot*2} ${dot}`} pointerEvents="none"/>}
    {preview&&(['body','feed','back'] as const).map(section=><path key={section} d={floorPath(preview,section)} fill="none" stroke={invalid?'#bd4c4c':'#146aa7'} strokeWidth={thick*1.2} strokeDasharray={thick*2} pointerEvents="none"/>)}
    {pen.map((p,i)=><circle key={i} cx={p[0]} cy={p[1]} r={dot*(i===0?1.25:.7)} fill="#2484ac" pointerEvents="none"/>)}
    {pen.length&&cursor&&!['manual','feed','back'].includes(tool)?label([(pen.at(-1)![0]+cursor[0])/2,(pen.at(-1)![1]+cursor[1])/2-dot*2],fmt(dist2(pen.at(-1)!,cursor))+' мм','measure',{className:'plan-annotation'}):null}
    {measured.length>0&&(()=>{const a=measured[0],q=measured[1]??cursor;if(!q)return null
      return <g pointerEvents="none"><line x1={a[0]} y1={a[1]} x2={q[0]} y2={q[1]} stroke="#1576a5" strokeWidth={thick}/>
        {[a,q].map((p,i)=><circle key={i} cx={p[0]} cy={p[1]} r={dot} fill="#1576a5"/>)}
        {label([(a[0]+q[0])/2,(a[1]+q[1])/2-dot*3],fmt(dist2(a,q))+' мм','ruler',{className:'plan-annotation'})}</g>
    })()}
    <path d={`M${b.x},${b.back+dot*5}h${Math.min(1000,view.w/4)}`} stroke="var(--muted)" strokeWidth={dot*.65}/>
    {view.w>=4000&&label([b.x+500,b.back+dot*10],'1 м','scale',{className:'plan-annotation'})}
  </svg>
}
