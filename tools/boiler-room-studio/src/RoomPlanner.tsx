import { useRef, useState, type PointerEvent } from 'react'
import { Box, DoorOpen, House, PenLine, Plus, Trash2, Undo2 } from 'lucide-react'
import { type Opening, type Partition, type Point, type Project, type Room, type Vec, fmt, outline, uid, unitBounds } from './model'
import { area, box2, dist2, distanceToLine, edges, labelAnchor, perimeter, rect, validPolygon } from './house'
import { ceilingAt, lowestCeiling, maximumHeight, openingError, partFootprint, partIssue, profileAxis, roofMesh, roomWithContour, type Roof } from './roomShape'
import { IconButton, Modal, Num, Select } from './ui'
import './roomPlanner.css'

type Props = {p:Project; commit:(change:(p:Project)=>void)=>void; notice:(message:string)=>void}
type Page = 'plan'|'roof'|'openings'|'structures'
type Drag = {key:'point'|'part'|'opening'|'height'; index:number; start:Point; room:Room; frame:Frame; y0?:number}
type Frame = {x:number; z:number; scale:number}
const tabOptions = [
  ['plan','План',PenLine],['roof','Потолок',House],['openings','Проёмы',DoorOpen],['structures','Конструкции',Box]
] as const
const openingKinds=['Дверь','Окно','Вентиляция','Проходка']
const shapes=[['','Перегородка'],['column','Колонна'],['beam','Балка'],['step','Ступень']]
const nameOfPart=(part:Partition)=>shapes.find(([key])=>key===(part.kind??''))?.[1]??'Конструкция'
const center=(a:Point,b:Point):Point=>[(a[0]+b[0])/2,(a[1]+b[1])/2]
const angleOf=(a:Point,b:Point)=>Math.atan2(b[1]-a[1],b[0]-a[0])*180/Math.PI
const along=(from:Point,length:number,degrees:number):Point=>[
  from[0]+length*Math.cos(degrees*Math.PI/180),from[1]+length*Math.sin(degrees*Math.PI/180)
].map(n=>Math.round(n*100)/100) as Point

function fitFrame(points:Point[]):Frame {
  const b=box2(points)
  const scale=Math.min(500/Math.max(b.right-b.x,250),330/Math.max(b.back-b.z,250))
  return {x:320-(b.x+b.right)*scale/2,z:220-(b.z+b.back)*scale/2,scale}
}

function pointer(e:PointerEvent<SVGSVGElement>):Point {
  const matrix=e.currentTarget.getScreenCTM()
  if(!matrix)return [0,0]
  const point=new DOMPoint(e.clientX,e.clientY).matrixTransform(matrix.inverse())
  return [point.x,point.y]
}

function validContour(poly:Point[]) {
  if(!validPolygon(poly))return false
  const b=box2(poly)
  return b.right-b.x>=250 && b.back-b.z>=250 && edges(poly).every(([a,b])=>dist2(a,b)>=20)
}

function roofPreset(mode:string,room:Room):Roof|undefined {
  const high=room.height,low=Math.max(300,high-600)
  if(mode==='vertices')return {kind:'vertices',heights:outline(room).map(p=>Math.round(ceilingAt(room,...p)))}
  const angle=room.roof?.kind==='profile'?room.roof.angle:0
  if(mode==='slope')return {kind:'profile',angle,stations:[[0,low],[1,high]]}
  if(mode==='gable')return {kind:'profile',angle,stations:[[0,low],[.5,high],[1,low]]}
  if(mode==='mansard')return {kind:'profile',angle,stations:[[0,low],[.2,high-150],[.5,high],[.8,high-150],[1,low]]}
  return undefined
}

function movedPart(part:Partition,point:Point):Partition {
  const mid=center(part.from,part.to)
  const translate=(q:Point):Point=>[q[0]+point[0]-mid[0],q[1]+point[1]-mid[1]]
  return {...part,from:translate(part.from),to:translate(part.to)}
}

export function RoomPlanner(props:Props) {
  const [open,setOpen]=useState(false)
  return <>
    <div className="room-planner-launch"><button className="primary" onClick={()=>setOpen(true)}>
      <PenLine size={16}/>План и скаты потолка
    </button></div>
    {open&&<Editor {...props} close={()=>setOpen(false)}/>}
  </>
}

function Editor({p,commit,close}:Props&{close:()=>void}) {
  const [room,setRoom]=useState(()=>structuredClone(p.room))
  const [tab,setTab]=useState<Page>('plan')
  const [detached,setDetached]=useState(false)
  const level=p.house?.levels.find(l=>l.id===p.house?.boiler?.level)
  const linked=!!level&&!detached
  const [vertex,setVertex]=useState(0)
  const [openingIndex,setOpening]=useState(0)
  const [partIndex,setPart]=useState(0)
  const [grid,setGrid]=useState(50)
  const [draw,setDraw]=useState<Point[]|null>(null)
  const [newLength,setLength]=useState(1000)
  const [newAngle,setAngle]=useState(0)
  const [hover,setHover]=useState<Point>()
  const [warning,setWarning]=useState('')
  const [roofIndex,setRoofIndex]=useState(0)
  const drag=useRef<Drag | undefined>(undefined)
  const poly=outline(room),roof=room.roof
  const closed=edges(poly)
  const wall=closed[vertex]??closed[0]
  const opening=room.openings[openingIndex],part=room.partitions[partIndex]
  const iso=tab==='roof'
  const axis=roof?.kind==='profile'?profileAxis(poly,roof.angle):undefined
  const isometric=([x,y,z]:Vec):Point=>[(x-z)*.83,(x+z)*.39-y]
  const roofCorners=poly.map(([x,z]):Vec=>[x,ceilingAt(room,x,z),z])
  const faces=iso?roofMesh(room):[]
  const frame=drag.current?.frame??fitFrame(iso
    ? [...poly.map(([x,z])=>isometric([x,0,z])),...faces.flat().map(isometric)]
    : [...poly,...(draw??[])])
  const xy=([x,z]:Point):Point=>[frame.x+x*frame.scale,frame.z+z*frame.scale]
  const toPoint=([x,z]:Point):Point=>[Math.round((x-frame.x)/frame.scale/grid)*grid,Math.round((z-frame.z)/frame.scale/grid)*grid]
  function snapPoint(screen:Point,free:boolean):Point {
    const raw:Point=[(screen[0]-frame.x)/frame.scale,(screen[1]-frame.z)/frame.scale]
    if(free)return [Math.round(raw[0]),Math.round(raw[1])]
    const point=toPoint(screen)
    if(!draw?.length)return point
    if(draw.length>=3&&dist2(xy(draw[0]),screen)<=20)return draw[0]
    for(const axis of [0,1] as const){
      const match=[draw.at(-1)!,draw[0]].find(p=>Math.abs(p[axis]-raw[axis])*frame.scale<8)
      if(match)point[axis]=match[axis]
    }
    return point
  }
  const planPoints=(points:Point[])=>points.map(p=>xy(p).join(',')).join(' ')
  const roofPoints=(points:Vec[])=>planPoints(points.map(isometric))
  const showWidth=iso?0:Math.max(3,Math.min(18,room.thickness*frame.scale))
  const updateRoof=(roof?:Roof)=>{
    setRoom({...room,roof,height:roof?maximumHeight(roof):linked?level.height:room.height})
    setWarning('')
  }

  function changePoly(points:Point[],source=room) {
    if(!validContour(points)){
      setWarning('Недопустимый контур. Проверьте пересечения и длины стен.')
      return false
    }
    setRoom(roomWithContour(source,points))
    if(source.roof?.kind==='vertices'&&roofIndex>=points.length)setRoofIndex(0)
    setWarning('')
    return true
  }

  function startNewShape(points:Point[]) {
    const bounds=box2(points)
    const normalized:Point[]=points.map(([x,z])=>[x-bounds.x,z-bounds.z])
    if(changePoly(normalized,room)){
      setVertex(0)
      setDraw(null)
      setHover(undefined)
      if(room.openings.length)setWarning('Изменён контур. Проверьте номера стен и положения проёмов.')
    }
  }

  function appendPoint(point:Point) {
    if(!draw)return
    const previous=draw.at(-1)
    if(previous&&dist2(previous,point)<20){
      setWarning('Слишком короткая стена. Задайте не менее 20 мм.')
      return
    }
    if(draw.length>2&&dist2(draw[0],point)<.02){
      startNewShape(draw)
      return
    }
    setDraw([...draw,point])
    setHover(undefined)
    setWarning('')
  }

  function editWall(length:number,angle:number) {
    if(linked)return
    const points=[...poly]
    points[(vertex+1)%points.length]=along(wall[0],length,angle)
    changePoly(points)
  }

  function splitWall() {
    const next=structuredClone(room)
    const points=[...poly]
    const mid=center(...wall)
    const half=dist2(...wall)/2
    if(next.openings.some(o=>o.wall===vertex&&o.offset<half&&o.offset+o.width>half)){
      setWarning('Точка деления попала в проём. Переместите проём перед делением.')
      return
    }
    next.openings.forEach(o=>{
      if(o.wall===vertex&&o.offset>=half){o.offset-=half;o.wall++}
      else if(o.wall>vertex)o.wall++
    })
    if(next.roof?.kind==='vertices')next.roof.heights.splice(vertex+1,0,ceilingAt(room,...mid))
    points.splice(vertex+1,0,mid)
    if(changePoly(points,next))setVertex(vertex+1)
  }

  function removeVertex() {
    if(room.openings.some(o=>o.wall===vertex||o.wall===(vertex+poly.length-1)%poly.length)){
      setWarning('На соседней стене есть проём. Сначала перенесите его на другую стену.')
      return
    }
    const next=structuredClone(room)
    if(next.roof?.kind==='vertices'){
      next.roof.heights.splice(vertex,1)
      next.height=maximumHeight(next.roof)
    }
    next.openings.forEach(o=>{if(o.wall>vertex)o.wall--})
    if(changePoly(poly.filter((_,i)=>i!==vertex),next))setVertex(0)
  }

  function patchOpening(patch:Partial<Opening>) {
    setWarning('')
    setRoom({...room,openings:room.openings.map((o,i)=>i===openingIndex?{...o,...patch}:o)})
  }

  function addOpening(type:string) {
    const length=dist2(...wall)
    const [w,height,sill]=type==='Дверь'?[900,2050,0]:type==='Окно'?[900,850,1000]:[200,200,1600]
    const width=Math.min(w,Math.floor(length))
    const offset=Math.round((length-width)/2)
    const o={id:uid(),type,wall:vertex,offset,width,height,sill,swing:'Внутрь, вправо'}
    setOpening(room.openings.length)
    setRoom({...room,openings:[...room.openings,o]})
    setWarning('')
  }

  function patchPart(patch:Partial<Partition>) {
    setRoom({...room,partitions:room.partitions.map((part,i)=>i===partIndex?{...part,...patch}:part)})
  }

  function addPart(value:string) {
    const kind=(value||undefined) as Partition['kind']
    const width=kind==='column'?250:kind==='step'?850:1000
    const thickness=kind==='column'?250:kind==='step'?330:150
    const height=kind==='beam'?220:kind==='step'?170:undefined
    const mid=labelAnchor(poly)
    const q=movedPart({id:uid(),kind,from:[-width/2,0],to:[width/2,0],thickness,height,bottom:0},mid)
    if(kind==='beam')q.bottom=Math.max(0,Math.floor(lowestCeiling(room,partFootprint(q))+.001)-height!)
    setPart(room.partitions.length)
    setRoom({...room,partitions:[...room.partitions,q]})
  }

  function moveOpening(index:number,point:Point,base=room) {
    const o=base.openings[index]
    if(!o)return
    const candidates=closed.map(([a,b],i)=>({i,a,b,d:distanceToLine(point,a,b)})).sort((a,b)=>a.d-b.d)
    const {i,a,b}=candidates[0]
    const len=dist2(a,b)
    const t=((point[0]-a[0])*(b[0]-a[0])+(point[1]-a[1])*(b[1]-a[1]))/len
    const offset=Math.round(Math.max(0,Math.min(t-o.width/2,len-o.width)))
    setRoom({...base,openings:base.openings.map((o,j)=>index===j?{...o,wall:i,offset}:o)})
    setVertex(i)
    setWarning('')
  }

  function changeRoofHeight(source:Room,index:number,value:number) {
    const next=structuredClone(source.roof)
    if(!next)return
    if(next.kind==='vertices')next.heights[index]=value
    else next.stations[index][1]=value
    updateRoof(next)
  }

  function dragStart(event:PointerEvent<SVGSVGElement>) {
    if(!event.isPrimary||event.button!==0)return
    event.preventDefault()
    const start=pointer(event)
    const point=toPoint(start)
    const target=(event.target as Element).closest('[data-room-hit]')?.getAttribute('data-room-hit')
    const [element,number]=(target??'').split('-')
    const index=Number(number)
    function grab(key:Drag['key'],index:number,y0?:number){
      drag.current={key,index,start,room,frame,y0}
      event.currentTarget.setPointerCapture(event.pointerId)
    }
    if(tab==='plan'&&draw){
      appendPoint(snapPoint(start,event.altKey))
    }else if(tab==='plan'&&element==='point'){
      setVertex(index)
      if(!linked)grab('point',index)
    }else if(tab==='plan'&&element==='wall'){
      setVertex(index)
    }else if(tab==='roof'&&element==='height'){
      setRoofIndex(index)
      if(roof)grab('height',index,roof.kind==='profile'?roof.stations[index][1]:roof.heights[index])
    }else if(tab==='openings'){
      if(element==='opening'){
        setOpening(index)
        setVertex(room.openings[index].wall)
        grab('opening',index)
      }else if(opening){
        moveOpening(openingIndex,point)
      }else if(element==='wall'){
        setVertex(index)
      }
    }else if(tab==='structures'){
      if(element==='part'){
        setPart(index)
        grab('part',index)
      }else if(part){
        patchPart(movedPart(part,point))
      }
    }
  }

  function dragMove(event:PointerEvent<SVGSVGElement>) {
    if(!event.isPrimary)return
    const d=drag.current
    const screen=pointer(event)
    if(!d){
      if(draw)setHover(snapPoint(screen,event.altKey))
      return
    }
    const dx=screen[0]-d.start[0],dz=screen[1]-d.start[1]
    const snapped=(d:number)=>Math.round(d/frame.scale/grid)*grid
    if(d.key==='point'){
      const vertices=[...outline(d.room)]
      const original=vertices[d.index]
      vertices[d.index]=[original[0]+snapped(dx),original[1]+snapped(dz)]
      changePoly(vertices,d.room)
    }else if(d.key==='part'){
      const base=d.room.partitions[d.index]
      const c=center(base.from,base.to)
      const updated=movedPart(base,[c[0]+snapped(dx),c[1]+snapped(dz)])
      setRoom({...d.room,partitions:d.room.partitions.map((q,i)=>i===d.index?updated:q)})
    }else if(d.key==='opening'){
      moveOpening(d.index,toPoint(screen),d.room)
    }else if(d.key==='height'){
      changeRoofHeight(d.room,d.index,Math.min(25000,Math.max(300,d.y0!-snapped(dz))))
    }
  }

  function finishDrag(cancel=false){
    const d=drag.current
    drag.current=undefined
    if(d)setRoom(r=>cancel?d.room:{...r})
  }
  const pins:Vec[]=roof?.kind==='profile'&&axis
    ? roof.stations.map(([s,height])=>{
        const candidates:Point[]=[]
        for(const [a,b] of closed){
          const sa=axis.fraction(a),sb=axis.fraction(b)
          if(Math.abs(s-sa)<.00001)candidates.push(a)
          if((sa-s)*(sb-s)<0){
            const t=(s-sa)/(sb-sa)
            candidates.push([a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t])
          }
        }
        const point=candidates.sort((a,b)=>a[0]+a[1]-b[0]-b[1])[0]??poly[0]
        return [point[0],height,point[1]]
      })
    : roof?.kind==='vertices'?roofCorners:[]
  const issue=openingError(room)??room.partitions.map((q,i)=>{
    const error=partIssue(room,q)
    if(error)return nameOfPart(q)+' '+(i+1)+' · '+error
  }).find(Boolean)
  const error=warning||issue
  function apply() {
    if(issue||draw)return
    commit(d=>{
      d.room=room
      if(detached&&d.house)delete d.house.boiler
    })
    close()
  }

  const wallOptions=closed.map(([a,b],i)=>({value:String(i),label:'Стена '+(i+1)+' · '+fmt(dist2(a,b))+' мм'}))
  const partSize=part?dist2(part.from,part.to):0
  const activeWall=tab==='plan'||tab==='openings'
  const editHeight=roof?.kind==='vertices'?roof.heights[roofIndex]:roof?.stations[roofIndex]?.[1]
  const gridSpacing=grid<50?100:grid
  const plotGrid=gridSpacing*Math.max(1,Math.ceil(17/(gridSpacing*frame.scale)))*frame.scale
  const mode=roof?.kind==='vertices'?'vertices':!roof?'flat':roof.stations.length===2?'slope':roof.stations.length===3?'gable':'mansard'

  return <Modal title="План и потолок котельной" close={close} wide footer={<>
    <span className={'room-plan-message'+(error?' is-error':'')} role="status">{error||'Изменения применятся одним действием.'}</span>
    <button className="subtle" onClick={close}>Отменить</button>
    <button className="primary" disabled={!!issue||!!draw} onClick={apply}>Применить</button>
  </>}>
    <div className="room-planner">
      <div className="room-tools">
        {tabOptions.map(([id,label,Icon])=><button key={id} aria-pressed={tab===id}
          disabled={!!draw&&id!=='plan'} onClick={()=>{setTab(id);setWarning('')}}><Icon size={16}/>{label}</button>)}
      </div>
      <div className="room-plan-canvas">
        <svg aria-label={iso?'Высоты потолка':'План котельной'} viewBox="0 0 640 440" onPointerDown={dragStart}
          onPointerMove={dragMove} onPointerUp={()=>finishDrag()} onPointerCancel={()=>finishDrag(true)}
          onPointerLeave={()=>setHover(undefined)} onLostPointerCapture={()=>finishDrag()}>
          <defs><pattern id="room-plan-grid" x={frame.x} y={frame.z} width={plotGrid} height={plotGrid} patternUnits="userSpaceOnUse">
            <circle cx="1" cy="1" r="1" fill="var(--edge-strong)"/>
          </pattern></defs>
          <rect width="640" height="440" fill="url(#room-plan-grid)"/>
          {iso?<g>
            <polygon points={planPoints(poly.map(([x,z])=>isometric([x,0,z])))} fill="var(--surface)" stroke="var(--edge-strong)" strokeWidth={2}/>
            {closed.map(([[x,z],[x2,z2]],i)=><polygon key={i}
              points={roofPoints([[x,0,z],[x2,0,z2],roofCorners[(i+1)%poly.length],roofCorners[i]])}
              fill="var(--edge)" fillOpacity=".5" stroke="var(--faint)" strokeWidth="1.3"/>)}
            {faces.map((face,i)=><polygon key={i} points={roofPoints(face)} fill="var(--blue-bg)"
              fillOpacity=".94" stroke="var(--blue)" strokeOpacity=".5" strokeWidth="1.3"/>)}
            {pins.map((pin,i)=>{
              const [x,z]=xy(isometric(pin))
              return <g key={i} data-room-hit={'height-'+i}>
                <circle cx={x} cy={z} r="23" fill="transparent" style={{cursor:'ns-resize'}}/>
                <circle className="room-pin" data-active={roofIndex===i?'':undefined} cx={x} cy={z} r={roofIndex===i?9:6}/>
                <text className="room-roof-label" x={x} y={z-17} textAnchor="middle">{fmt(pin[1])}</text>
              </g>
            })}
          </g>:<>
            <g opacity={draw&&draw.length?0.23:1}>
              <polygon points={planPoints(poly)} fill="var(--surface)" stroke="var(--edge-strong)" strokeWidth={showWidth} strokeLinejoin="round"/>
              {p.units.map(u=><polygon key={u.id} points={planPoints(unitBounds(u).corners.map(q=>[q[0],q[2]]))}
                fill="var(--edge)" stroke="var(--edge-strong)" pointerEvents="none"/>)}
              {closed.map(([a,b],i)=>{
                const [x,z]=xy(a),[x2,z2]=xy(b)
                const length=dist2(a,b)
                const label=xy(center(a,b))
                const rotation=angleOf(a,b),angle=rotation>90?rotation-180:rotation< -90?rotation+180:rotation
                return <g key={i} data-room-hit={'wall-'+i}>
                  <line x1={x} y1={z} x2={x2} y2={z2} stroke={i===vertex&&activeWall?'var(--blue)':'var(--secondary)'} strokeWidth={i===vertex&&activeWall?4:2}/>
                  <line className="room-hit" x1={x} y1={z} x2={x2} y2={z2}/>
                  {(length*frame.scale>72||i===vertex)&&<text transform={'translate('+label.join(' ')+') rotate('+angle+')'} y={-12} textAnchor="middle">{fmt(length)}</text>}
                </g>
              })}
              {room.partitions.map((q,i)=>{
                const [x,z]=xy(q.from),[x2,z2]=xy(q.to)
                return <g key={q.id} data-room-hit={'part-'+i} pointerEvents={tab==='structures'?'auto':'none'}>
                  <line x1={x} y1={z} x2={x2} y2={z2} strokeWidth={Math.max(3,q.thickness*frame.scale)}
                    stroke={tab==='structures'&&i===partIndex?'var(--blue)':'var(--faint)'} opacity=".85"/>
                  <line className="room-hit" x1={x} y1={z} x2={x2} y2={z2}/>
                </g>
              })}
              {room.openings.map((o,i)=>{
                const side=closed[o.wall]
                if(!side)return null
                const [x,z]=xy(along(side[0],o.offset,angleOf(...side)))
                const w=o.width*frame.scale
                const right=o.swing?.endsWith('вправо')
                const orientation=Math.sign(closed.reduce((n,[a,b])=>n+a[0]*b[1]-a[1]*b[0],0))||1
                const swing=(o.swing?.startsWith('Наружу')?-1:1)*orientation
                const color=tab==='openings'&&openingIndex===i?'var(--blue)':'var(--green)'
                return <g key={o.id} data-room-hit={'opening-'+i} pointerEvents={tab==='openings'?'auto':'none'}
                  transform={'translate('+x+' '+z+') rotate('+angleOf(...side)+')'}>
                  <rect x="0" y={-showWidth/2-1} width={w} height={showWidth+2} fill="var(--surface)" stroke={color} strokeWidth="1.5"/>
                  {o.type==='Дверь'?<g transform={'translate('+(right?w:0)+' 0) scale('+(right?-1:1)+' '+swing+')'}>
                    <line x2="0" y2={w} stroke={color} strokeWidth="2"/>
                    <path d={'M0 '+w+' A'+w+' '+w+' 0 0 0 '+w+' 0'} fill="none" stroke={color} strokeDasharray="4 3"/>
                  </g>:<line x2={w} stroke={color} strokeWidth="3"/>}
                  <line className="room-hit" x2={w}/>
                </g>
              })}
              {tab==='plan'&&!draw&&poly.map((q,i)=>{
                const [x,z]=xy(q)
                return <g key={i} data-room-hit={'point-'+i}>
                  <circle cx={x} cy={z} r="19" fill="transparent"/>
                  <circle className="room-pin" cx={x} cy={z} r={i===vertex?8:5} data-active={i===vertex?'':undefined}/>
                </g>
              })}
            </g>
            {draw&&draw.length>0&&<g>
              <polyline points={planPoints(draw)} stroke="var(--blue)" strokeWidth={4} strokeLinejoin="round" fill="none"/>
              {draw.map((q,i)=><circle key={i} className="room-pin" cx={xy(q)[0]} cy={xy(q)[1]} r={i===0?9:5}/>)}
              {hover&&<g>
                <polyline points={planPoints([draw.at(-1)!,hover])} stroke="var(--blue)" strokeWidth={2} strokeDasharray="5 4" fill="none"/>
                <text className="room-roof-label" x={xy(center(draw.at(-1)!,hover))[0]} y={xy(center(draw.at(-1)!,hover))[1]-13} textAnchor="middle">
                  {fmt(dist2(draw.at(-1)!,hover))} мм
                </text>
              </g>}
            </g>}
          </>}
        </svg>
        <div className="room-plan-stats">
          {draw?<><strong>Углов {draw.length}</strong>
            {draw.length>1&&<span>Последняя стена {fmt(dist2(draw.at(-2)!,draw.at(-1)!))} мм</span>}
            {draw.length>2&&<span>До замыкания {fmt(dist2(draw[0],draw.at(-1)!))} мм</span>}</>
          :<><strong>{fmt(area(poly)/1e6)} м²</strong>
            <span>Периметр {fmt(perimeter(poly)/1000)} м</span>
            <span>Стен {poly.length}</span></>}
        </div>
      </div>
      <div className="room-plan-sidebar">
        {tab==='plan'&&<>
          {p.house?.boiler&&<label className="room-control">
            <input type="checkbox" checked={detached} disabled={!!draw||detached&&JSON.stringify(poly)!==JSON.stringify(outline(p.room))}
              onChange={e=>{
                setDetached(e.target.checked)
                if(!e.target.checked)setRoom({...room,thickness:p.room.thickness,height:room.roof?room.height:level?.height??p.room.height})
              }}/>
            Отвязать контур от плана дома
          </label>}
          {linked&&<p className="hint">Контур задан на плане дома. Скаты, проёмы и конструкции доступны без отвязки.</p>}
          {!linked&&!draw&&<>
            <button className="primary" onClick={()=>{setDraw([]);setWarning('')}}><PenLine size={16}/>Нарисовать контур</button>
            <div className="paired">
              <button className="subtle" onClick={()=>startNewShape(rect(0,0,room.width,room.depth))}>Прямоугольник</button>
              <button className="subtle" onClick={()=>{
                const {width:w,depth:d}=room
                startNewShape([[0,0],[w,0],[w,d*.6],[w*.6,d*.6],[w*.6,d],[0,d]])
              }}>Г-образный</button>
            </div>
            <p className="hint">Тяните угол на плане или выберите стену и задайте длину от её начала.</p>
            <Select label="Изменить стену" options={wallOptions} value={String(vertex)} onChange={v=>setVertex(+v)}/>
            <div className="paired" key={vertex}>
              <Num label="Длина" value={dist2(...wall)} min={20} max={50000} suffix="мм" onChange={n=>editWall(n,angleOf(...wall))}/>
              <Num label="Угол от оси X" value={angleOf(...wall)} min={-360} max={360} suffix="°" onChange={n=>editWall(dist2(...wall),n)}/>
            </div>
            <div className="paired">
              <button className="subtle" onClick={splitWall}>Разделить</button>
              <button className="subtle" onClick={removeVertex} disabled={poly.length<=3}>Удалить угол</button>
            </div>
            <Num label="Толщина стен" value={room.thickness} min={25} max={1500} suffix="мм" onChange={thickness=>setRoom({...room,thickness})}/>
          </>}
          {draw&&<>
            <p className="hint">Наметьте углы по порядку. Для замыкания нажмите первую точку. Alt временно отключает привязки. Угол отсчитывается по часовой стрелке от горизонтали вправо.</p>
            <div className="paired">
              <Num label="Длина стены" value={newLength} min={20} max={50000} suffix="мм" onChange={setLength}/>
              <Num label="Направление" value={newAngle} min={-360} max={360} suffix="°" onChange={setAngle}/>
            </div>
            <button className="subtle" onClick={()=>{
              const a=draw.at(-1)??[0,0]
              if(!draw.length)setDraw([a,along(a,newLength,newAngle)])
              else appendPoint(along(a,newLength,newAngle))
            }}><Plus size={15}/> Стена по длине</button>
            <button className="primary" disabled={draw.length<3} onClick={()=>startNewShape(draw)}>Замкнуть контур</button>
            <div className="paired">
              <button className="subtle" disabled={!draw.length} onClick={()=>{setDraw(draw.slice(0,-1));setWarning('')}}><Undo2 size={16}/>Назад</button>
              <button className="subtle" onClick={()=>{setDraw(null);setWarning('');setHover(undefined)}}>Прервать</button>
            </div>
          </>}
          {!linked&&<Select label="Привязка к сетке" value={String(grid)} options={[1,10,25,50,100,250].map(n=>({value:String(n),label:n+' мм'}))} onChange={v=>setGrid(+v)}/>}
        </>}
        {tab==='roof'&&<>
          <Select label="Форма потолка" value={mode} options={[
            {value:'flat',label:'Горизонтальный'},
            {value:'slope',label:'Односкатный'},
            {value:'gable',label:'Двускатный'},
            {value:'mansard',label:'Мансардный / ломаный'},
            {value:'vertices',label:'По высотам вершин'}
          ]} onChange={v=>{setRoofIndex(0);updateRoof(roofPreset(v,room))}}/>
          {!roof&&linked&&<p className="hint">Высота {fmt(level.height)} мм задана в параметрах этажа. Чтобы задать её отдельно, отвяжите контур на вкладке «План».</p>}
          {!roof&&!linked&&<Num label="Высота потолка" value={room.height} min={300} max={25000} suffix="мм" onChange={height=>setRoom({...room,height})}/>}
          {roof&&<p className="hint">Нажмите на отметку и потяните вверх или вниз. Для точного ввода задайте высоту в миллиметрах.</p>}
          {roof?.kind==='profile'&&axis&&<>
            <Num label="Направление ската" value={roof.angle} min={-360} max={360} suffix="°" onChange={angle=>updateRoof({...roof,angle})}/>
            <div className="paired">
              <button className="subtle" onClick={()=>updateRoof({...roof,angle:0})}>Вдоль X</button>
              <button className="subtle" onClick={()=>updateRoof({...roof,angle:90})}>Вдоль Z</button>
            </div>
            <div className="room-divider"/>
            <h3>Профиль · {fmt(axis.span)} мм</h3>
            {roof.stations.map(([s,h],i)=>{
              const end=i===roof.stations.length-1
              const offsetLabel=roof.stations.length===3?'Конёк от края':'От края'
              return <div className="room-stop" key={i}>
                {i===0||end?<strong>{i===0?'Начало':'Конец'}</strong>:<Num label={offsetLabel}
                  value={s*axis.span} min={roof.stations[i-1][0]*axis.span+1} max={roof.stations[i+1][0]*axis.span-1}
                  suffix="мм" onChange={v=>{
                    const stations=structuredClone(roof.stations)
                    stations[i][0]=v/axis.span
                    updateRoof({...roof,stations})
                    setRoofIndex(i)
                  }}/>}
                <Num label={'Высота '+(i+1)} value={h} min={300} max={25000} suffix="мм"
                  onChange={v=>{changeRoofHeight(room,i,v);setRoofIndex(i)}}/>
                {i>0&&!end?<IconButton label="Убрать перелом" onClick={()=>{
                  updateRoof({...roof,stations:roof.stations.filter((_,j)=>j!==i)})
                  setRoofIndex(0)
                }}><Trash2 size={15}/></IconButton>:<div style={{width:32}}/>}
              </div>
            })}
            <button className="subtle" disabled={roof.stations.length>=32} onClick={()=>{
              const stations=structuredClone(roof.stations)
              let gap=0,index=1
              for(let i=1;i<stations.length;i++){
                const width=stations[i][0]-stations[i-1][0]
                if(width>gap){gap=width;index=i}
              }
              stations.splice(index,0,center(stations[index-1],stations[index]))
              updateRoof({...roof,stations})
              setRoofIndex(index)
            }}><Plus size={15}/>Линия перелома</button>
          </>}
          {roof?.kind==='vertices'&&<>
            <Select label="Вершина" value={String(roofIndex)} options={poly.map((_,i)=>({value:String(i),label:'Угол '+(i+1)}))} onChange={v=>setRoofIndex(+v)}/>
            <Num key={roofIndex} label="Высота вершины" value={editHeight??room.height} min={300} max={25000} suffix="мм" onChange={n=>changeRoofHeight(room,roofIndex,n)}/>
            <p className="hint">Между углами построены плоские треугольные участки. Их границы показаны на схеме.</p>
          </>}
        </>}
        {tab==='openings'&&<>
          <Select label="Стена для нового проёма" options={wallOptions} value={String(vertex)} onChange={v=>setVertex(+v)}/>
          <div className="paired">{openingKinds.map(type=><button className="subtle" key={type} onClick={()=>addOpening(type)}><Plus size={15}/>{type}</button>)}</div>
          {opening&&<>
            <div className="room-divider"/>
            <Select label="Редактировать проём" options={room.openings.map((o,i)=>({value:String(i),label:o.type+' '+(i+1)}))}
              value={String(openingIndex)} onChange={v=>{setOpening(+v);setVertex(room.openings[+v].wall)}}/>
            <p className="hint">Потяните проём за цветной участок или укажите новую точку на стене.</p>
            <Select label="Стена проёма" options={wallOptions} value={String(opening.wall)} onChange={v=>{setVertex(+v);patchOpening({wall:+v})}}/>
            <div className="paired" key={opening.id}>
              {(['offset','width','sill','height'] as const).map((key,i)=><Num key={key} label={['От угла','Ширина','От пола','Высота'][i]}
                value={opening[key]} min={i%2?10:0} max={60000} suffix="мм" onChange={n=>patchOpening({[key]:n})}/>)}
            </div>
            {opening.type==='Дверь'&&<Select label="Открывание" value={opening.swing??'Внутрь, вправо'} options={['Внутрь, вправо','Внутрь, влево','Наружу, вправо','Наружу, влево']}
              onChange={swing=>patchOpening({swing})}/>}
            <button className="subtle" onClick={()=>{setRoom({...room,openings:room.openings.filter(o=>o.id!==opening.id)});setOpening(0);setWarning('')}}>
              <Trash2 size={15}/>Удалить проём
            </button>
          </>}
        </>}
        {tab==='structures'&&<>
          <div className="paired">{shapes.map(([kind,name])=><button className="subtle" key={kind} onClick={()=>addPart(kind)}><Plus size={15}/>{name}</button>)}</div>
          {part&&<>
            <Select label="Редактировать" value={String(partIndex)} options={room.partitions.map((q,i)=>({value:String(i),label:nameOfPart(q)+' '+(i+1)}))}
              onChange={v=>setPart(+v)}/>
            <p className="hint">Перетащите объект или укажите его центр на плане. Высота и отметка задаются от чистого пола.</p>
            <div className="paired" key={part.id}>
              <Num label="Длина" min={10} max={50000} suffix="мм" value={partSize} onChange={n=>patchPart({to:along(part.from,n,angleOf(part.from,part.to))})}/>
              <Num label="Ширина" min={10} max={50000} suffix="мм" value={part.thickness} onChange={thickness=>patchPart({thickness})}/>
              <Num label="Угол" min={-360} max={360} value={angleOf(part.from,part.to)} suffix="°" onChange={v=>patchPart({to:along(part.from,partSize,v)})}/>
              <Num label="От пола" value={part.bottom??0} min={0} max={room.height} suffix="мм" onChange={bottom=>patchPart({bottom})}/>
            </div>
            <label className="room-control">
              <input type="checkbox" checked={part.height===undefined} onChange={e=>patchPart({height:e.target.checked?undefined:Math.max(10,room.height-(part.bottom??0))})}/>
              До потолка
            </label>
            {part.height!==undefined&&<Num label="Высота конструкции" min={10} max={25000} value={part.height} suffix="мм" onChange={height=>patchPart({height})}/>}
            <button className="subtle" onClick={()=>{setRoom({...room,partitions:room.partitions.filter(q=>q.id!==part.id)});setPart(0)}}><Trash2 size={15}/>Удалить</button>
          </>}
        </>}
      </div>
    </div>
  </Modal>
}
