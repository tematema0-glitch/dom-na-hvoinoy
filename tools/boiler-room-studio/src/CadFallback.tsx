import { useLayoutEffect,useMemo,useRef,useState,type PointerEvent } from 'react'
import { type Item,type Point,type Project,type Unit,type Vec,anchorFor,segmentDiameter,outline,pName,pipePoints,portAt,uid,unitBounds,unitVertices } from './model'
import { type Mode,type Pick,type View } from './scene'
import { type SceneOptions } from './geometry'
import { type MouseRay,type Placement,rayIntersection,surfacePlacement,nearestWall,wallMounted,routePlaneSnap,type CadSnaps } from './cadPlacement'
import { ceilingAt,roofMesh } from './roomShape'
import { CadDimensions,type CadOverlay,type DragPart } from './cadDimensions'
import { type Workplane,add,cross,dot,freePipeEnds,intersectWorkplane,manualRoutePoint,mul,norm,routeTo,snapOnPlane,sub,workplane } from './routing'
import { navigateProjection,snapDrag,type ScreenNavigation } from './cadGesture'
import { draftPortMatch } from './connections'
import { check } from './validation'
import { isPortTaken } from './topology'
import type { Pipe,PipeLink } from './model'

import { projectedPipeLink } from './pipePick'

function projection(view:View,wallPlane:ReturnType<typeof workplane>){
  const front=([x,y]:Vec):Point=>[x,-y],top=([x,,z]:Vec):Point=>[x,z]
  const transforms:Partial<Record<View,(v:Vec)=>Point>>={
    top,bottom:([x,,z])=>[x,-z],front,wall:v=>[dot(v,cross(wallPlane.v,wallPlane.n)),-v[1]],back:([x,y])=>[-x,-y],left:([,y,z])=>[z,-y],right:([,y,z])=>[-z,-y]
  }
  const screen=transforms[view]??(([x,y,z]:Vec):Point=>[x-z*.66,(x+z)*.34-y])
  const [a,b,c]=[[1,0,0],[0,1,0],[0,0,1]].map(v=>screen(v as Vec))
  const u:Vec=[a[0],b[0],c[0]],v:Vec=[a[1],b[1],c[1]]
  let n=norm(cross(u,v))
  // Return the ray from the visible side of the projected drawing.
  const face:Vec=view==='wall'?wallPlane.n:view==='left'?[-1,0,0]:view==='right'?[1,0,0]:view==='top'?[0,1,0]:view==='bottom'?[0,-1,0]:view==='back'?[0,0,-1]:[1,1,1]
  if(dot(n,face)<0)n=mul(n,-1)
  const ray=(p:Point):MouseRay=>{
    const determinant=dot(u,u)*dot(v,v)-dot(u,v)**2
    const px=(p[0]*dot(v,v)-p[1]*dot(u,v))/determinant
    const py=(p[1]*dot(u,u)-p[0]*dot(u,v))/determinant
    return {origin:add(add(mul(u,px),mul(v,py)),mul(n,100000)),direction:mul(n,-1)}
  }
  return {screen,ray,n}
}

export function CadFallback({p,view,wall,options,mode,step,snaps,invalid,selected,item,onPlace,onPick,onCancel,draft,plane,diameter,onRoute,onEditDimension,onDimensionShift,surfaceMeasure,measurement,zoom=1,center,onNavigate,onTransform,moveAxis,freePlacement=false}:{
  p:Project;view:View;wall:number;options:SceneOptions;mode:Mode;step:number;snaps:CadSnaps;invalid:string[];selected:string[];item:Item|null;
  freePlacement?:boolean;onPlace:(u:Unit)=>void;onPick:(e:Pick)=>void;onCancel:()=>void;draft?:Pipe;plane:Workplane;diameter:number;
  onRoute:(next:Pipe,complete:boolean)=>void
  onEditDimension:(id:string)=>void;onDimensionShift:(id:string,part:DragPart,delta:Vec)=>void;surfaceMeasure:boolean;measurement:Vec[];zoom?:number;center?:Vec;onNavigate:(zoom:number,center:Vec)=>void;onTransform:(id:string,at:Vec,angle:number)=>void;moveAxis?:number
}){
  const ref=useRef<SVGSVGElement>(null)
  const overlay=useRef<CadOverlay>(null)
  const pointers=useRef(new Map<number,Point>())
  const blocked=useRef(new Set<number>())
  const nav=useRef<ScreenNavigation|undefined>(undefined)
  const moving=useRef<{id:number;start:Point;ray:MouseRay;unit:Unit;next?:Unit}|undefined>(undefined)
  const [movePreview,setMovePreview]=useState<Unit>()
  const [hover,setHover]=useState<Placement>(),[routeHover,setRouteHover]=useState<Pipe>()
  const template=useMemo(()=>item?{id:uid(),item:structuredClone(item),at:[0,0,0] as Vec,angle:0}:null,[item])
  const {screen,ray,n}=useMemo(()=>projection(view,workplane(p,{...plane,kind:'wall',wall})),[view,p.room,wall])
  const manual=!plane.mode||plane.mode==='manual'
  const plot=workplane(p,plane)
  const draftProject=routeHover??draft
  const routeIssue=useMemo(()=>draftProject&&draftProject.points.length>=2?
    check({...p,pipes:[...p.pipes.filter(l=>l.id!==draftProject.id),draftProject]},undefined,false)
      .find(w=>w.kind==='collision'&&(w.id===draftProject.id||w.other===draftProject.id)):undefined,[p,draftProject])
  const addPoint=(base:Pipe,at:Vec,anchor?:ReturnType<typeof anchorFor>,branch?:PipeLink)=>
    manual?manualRoutePoint(p,base,{at,anchor,branch},diameter):routeTo(p,base,{at,anchor,branch},plot,plane.snap,diameter)
  const [readout,setReadout]=useState<Vec>()
  const routePress=useRef<Point|undefined>(undefined)

  const contour=outline(p.room),floor=contour.map(([x,z]):Vec=>[x,0,z]),ceiling=contour.map(([x,z]):Vec=>[x,ceilingAt(p.room,x,z),z])
  const framing=[...floor,...ceiling,...p.units.flatMap(u=>unitBounds(u).corners)].map(screen)
  const minX=Math.min(...framing.map(v=>v[0]))-290,minY=Math.min(...framing.map(v=>v[1]))-290
  const w=Math.max(...framing.map(v=>v[0]))-minX+290,h=Math.max(...framing.map(v=>v[1]))-minY+290
  const sizeX=w/zoom,sizeY=h/zoom
  const [cx,cy]=center?screen(center):[minX+w/2,minY+h/2]
  const viewBox=`${cx-sizeX/2} ${cy-sizeY/2} ${sizeX} ${sizeY}`
  useLayoutEffect(()=>{
    const svg=ref.current
    if(!svg)return
    function update(){
      const box=svg!.getBoundingClientRect(),ctm=svg!.getScreenCTM()
      if(!ctm)return
      overlay.current?.update(point=>{
        const [x,y]=screen(point)
        return [ctm.a*x+ctm.c*y+ctm.e-box.left,ctm.b*x+ctm.d*y+ctm.f-box.top,0]
      },box.width,box.height)
    }
    const observer=new ResizeObserver(update)
    observer.observe(svg);update()
    return ()=>observer.disconnect()
  },[screen,viewBox,p,measurement,options.presentation])
  const pts=(vs:Vec[])=>vs.map(screen).map(pt=>pt.join(',')).join(' ')
  function mouseRay(e:PointerEvent):MouseRay|undefined{
    const svg=ref.current,ctm=svg?.getScreenCTM()
    if(!svg||!ctm)return
    const point=new DOMPoint(e.clientX,e.clientY).matrixTransform(ctm.inverse())
    return ray([point.x,point.y])
  }
  function midpoint():{mid:Point;span:number}{
    const [a,b]=pointers.current.values()
    return b?{mid:[(a[0]+b[0])/2,(a[1]+b[1])/2],span:Math.max(1,Math.hypot(a[0]-b[0],a[1]-b[1]))}:{mid:a,span:1}
  }
  function pointerDown(e:PointerEvent<SVGSVGElement>){
    if(e.button!==0)return
    blocked.current.delete(e.pointerId)
    if(mode==='pipe')routePress.current=[e.clientX,e.clientY]
    pointers.current.set(e.pointerId,[e.clientX,e.clientY])
    if(pointers.current.size>1||mode==='pan'){
      const box=e.currentTarget.getBoundingClientRect()
      const matrix=e.currentTarget.getScreenCTM()
      if(!matrix||matrix.a<=0)return
      const {mid,span}=midpoint()
      nav.current={center:[cx,cy],zoom,midpoint:mid,span,scale:matrix.a,viewport:[box.left+box.width/2,box.top+box.height/2]}
      for(const id of pointers.current.keys()){
        blocked.current.add(id)
        e.currentTarget.setPointerCapture(id)
      }
      moving.current=undefined
      setHover(undefined);setMovePreview(undefined);setRouteHover(undefined)
      return
    }
    if(mode!=='move'||item||!e.isPrimary)return
    const unitId=(e.target as Element).closest('[data-unit]')?.getAttribute('data-unit')
    const unit=p.units.find(u=>u.id===unitId)
    const r=mouseRay(e)
    if(unit&&!unit.locked&&r){
      e.currentTarget.setPointerCapture(e.pointerId)
      moving.current={id:e.pointerId,start:[e.clientX,e.clientY],ray:r,unit}
    }
  }
  function pointerMove(e:PointerEvent<SVGSVGElement>){
    if(!pointers.current.has(e.pointerId))return
    pointers.current.set(e.pointerId,[e.clientX,e.clientY])
    if(nav.current){
      const {mid,span}=midpoint()
      const result=navigateProjection(nav.current,mid,span)
      onNavigate(result.zoom,ray(result.center).origin)
      e.stopPropagation()
      return
    }
    if(blocked.current.has(e.pointerId)){e.stopPropagation();return}
    const m=moving.current
    if(!m||m.id!==e.pointerId||Math.hypot(e.clientX-m.start[0],e.clientY-m.start[1])<6&&!m.next)return
    const current=mouseRay(e)
    if(!current)return
    const wall=!e.altKey&&snaps.walls&&wallMounted(m.unit.item)?nearestWall(p.room,m.unit.at):undefined
    const normal:Vec=moveAxis===undefined&&!e.altKey&&snaps.mount?plot.n:wall?.inward??mul(current.direction,-1)
    const a=rayIntersection(m.ray,m.unit.at,normal),b=rayIntersection(current,m.unit.at,normal)
    const delta=a&&b?sub(b,a):sub(current.origin,m.ray.origin)
    m.next={...m.unit,at:snapDrag(m.unit.at,delta,e.altKey?0:step,moveAxis)}
    setMovePreview(m.next)
    e.stopPropagation()
  }
  function pointerEnd(e:PointerEvent<SVGSVGElement>,accept:boolean){
    pointers.current.delete(e.pointerId)
    const m=moving.current
    if(m?.id===e.pointerId){
      moving.current=undefined
      setMovePreview(undefined)
      e.stopPropagation()
      if(accept&&m.next)onTransform(m.next.id,m.next.at,m.next.angle)
      else if(accept)onPick({id:m.unit.id,at:m.unit.at})
    }
    if(blocked.current.delete(e.pointerId)||!accept)e.stopPropagation()
    if(pointers.current.size<2)nav.current=undefined
  }
  function worldPoint(e:PointerEvent){
    const r=mouseRay(e)
    if(!r)return
    if(mode==='pipe'){
      const point=intersectWorkplane(r.origin,r.direction,plot)
      if(!point||e.altKey)return point
      const mm=1/(ref.current?.getScreenCTM()?.a??1)
      return manual?routePlaneSnap(p,point,plot,snaps,step,Math.max(.2,mm*8),draft).at:snapOnPlane(point,plot,step)
    }
    return rayIntersection(r,[0,0,0],[0,1,0])
  }
  function handlePosition(e:PointerEvent){
    const r=mouseRay(e)
    if(template&&r)return surfacePlacement(p,template,r,e.altKey?0:step,view==='wall'?wall:undefined,e.altKey||freePlacement)
  }
  function directionPick(e:PointerEvent){
    if(item){
      const possible=handlePosition(e)
      if(possible){onPlace(possible.unit);setHover(undefined);onCancel()}
      return
    }
    if(e.button!==0||mode==='pipe'&&(!routePress.current||Math.hypot(e.clientX-routePress.current[0],e.clientY-routePress.current[1])>12))return
    if(mode==='insert'){
      if(!pickInsertion(e))onPick({context:true})
      return
    }
    const at=worldPoint(e)
    if(!at)return
    if(mode==='pipe'&&draft){onRoute(addPoint(draft,at),false);return}
    onPick({at,surface:mode==='measure'?{kind:'floor'}:undefined})
  }
  function equipment(u:Unit,ghost=false){
    const vertices=unitVertices(u),lo=vertices.slice(0,4),hi=vertices.slice(4)
    const faces=lo.map((a,i)=>[a,lo[(i+1)%lo.length],hi[(i+1)%lo.length],hi[i]])
      .sort((a,b)=>a.reduce((s,v)=>s+dot(v,n),0)-b.reduce((s,v)=>s+dot(v,n),0))
    const color=u.item.color||'#c4cbd0',active=selected.includes(u.id)
    const measureFace=(e:PointerEvent,face:Vec[])=>{
      if(mode!=='measure'||item||ghost)return
      const ray=mouseRay(e)
      if(!ray)return
      const at=rayIntersection(ray,face[0],cross(sub(face[1],face[0]),sub(face[2],face[0])))
      if(at){e.stopPropagation();onPick({id:u.id,at})}
    }
    return <g key={u.id} data-unit={ghost?undefined:u.id} opacity={ghost?.48:1} className={ghost?'cad-ghost':'cad-projected-equipment'} role={ghost?undefined:'button'} aria-label={ghost?undefined:pName(u)}
      pointerEvents={ghost||item||mode==='pipe'?'none':undefined}
      onPointerUp={e=>{
        if(ghost||item||mode==='pipe')return
        e.stopPropagation()
        if(mode!=='measure')onPick({id:u.id,at:u.at,multi:e.shiftKey})
      }}>
      <title>{pName(u)}</title>
      {faces.map((face,i)=><polygon key={i} points={pts(face)} onPointerUp={e=>measureFace(e,face)} fill={color} fillOpacity={i===3?.9:.7} stroke={active?'#4469f4':'#657586'} strokeWidth={active?2:1} vectorEffect="non-scaling-stroke"/>)}
      <polygon points={pts(hi)} onPointerUp={e=>measureFace(e,hi)} fill={color} stroke={active?'#4469f4':'#657586'} vectorEffect="non-scaling-stroke"/>
    </g>
  }
  function pickInsertion(e:PointerEvent){
    const svg=ref.current,ctm=svg?.getScreenCTM();if(!svg||!ctm)return false
    const client=(at:Vec):Point=>{
      const [x,y]=screen(at),q=new DOMPoint(x,y).matrixTransform(ctm)
      return [q.x,q.y]
    }
    const pointer:Point=[e.clientX,e.clientY],links:PipeLink[]=[]
    for(const l of routes){
      const path=pipePoints(p,l)
      for(let i=0;i<path.length-1;i++){
        const link=projectedPipeLink(pointer,{xy:client(path[i])},{xy:client(path[i+1])},
          {pipe:l.id,segment:i,fraction:0},1,e.pointerType==='touch'?10:8)
        if(link)links.push(link)
      }
    }
    if(!links.length)return false
    const rect=svg.getBoundingClientRect()
    onPick({links,context:true,screen:[e.clientX-rect.left,e.clientY-rect.top]})
    return true
  }
  const pathHit=(e:PointerEvent,id:string,path:Vec[],i:number)=>{
    const svg=ref.current,ctm=svg?.getScreenCTM();if(!svg||!ctm)return
    if((mode==='insert'||e.button===2&&mode!=='pipe'&&mode!=='measure')&&pickInsertion(e))return
    const world=new DOMPoint(e.clientX,e.clientY).matrixTransform(ctm.inverse())
    const a=screen(path[i]),b=screen(path[i+1]),dx=b[0]-a[0],dy=b[1]-a[1]
    const fraction=Math.max(0,Math.min(1,((world.x-a[0])*dx+(world.y-a[1])*dy)/(dx*dx+dy*dy||1)))
    const at=add(path[i],mul(sub(path[i+1],path[i]),fraction))
    const branch:PipeLink={pipe:id,segment:i,fraction}
    if(mode==='pipe'&&draft){if(e.altKey||manual&&(!draft.sketch||plane.ends===false))directionPick(e);else onRoute(addPoint(draft,at,undefined,branch),draft.points.length>0)}
    else {
      const pipe=p.pipes.find(l=>l.id===id)
      const tangent=norm(sub(path[i+1],path[i]))
      const side=norm(sub(n,mul(tangent,dot(n,tangent))))
      const picked=surfaceMeasure&&mode==='measure'&&pipe?add(at,mul(side,segmentDiameter(pipe,i)/2)):at
      onPick({at:picked,id,branch,context:mode==='insert'||e.button===2,screen:[e.clientX-e.currentTarget.closest('svg')!.getBoundingClientRect().left,e.clientY-e.currentTarget.closest('svg')!.getBoundingClientRect().top]})
    }
  }
  const routes=options.only==='equipment'?[]:p.pipes.filter(l=>p.layers.find(k=>k.id===l.layer)?.visible!==false)
  const units=options.only==='pipes'?[]:p.units.filter(u=>!options.hiddenUnits?.includes(u.id)).sort((a,b)=>dot(a.at,n)-dot(b.at,n))
  return <div className="cad-projection">
    <svg ref={ref} viewBox={viewBox} role="group" aria-label="Интерактивный монтажный вид" onPointerUp={directionPick}
      onPointerDownCapture={pointerDown} onPointerMoveCapture={pointerMove}
      onPointerUpCapture={e=>pointerEnd(e,true)} onPointerCancelCapture={e=>pointerEnd(e,false)}
      onPointerMove={e=>{
        if(item){setHover(handlePosition(e));return}
        if(mode==='pipe'&&draft){
          const at=worldPoint(e);setReadout(at)
          setRouteHover(at&&draft.points.length?addPoint(draft,at):undefined)
        }
      }} onPointerLeave={e=>{if(!e.currentTarget.hasPointerCapture(e.pointerId))pointers.current.delete(e.pointerId);setHover(undefined);setRouteHover(undefined);setReadout(undefined)}} onContextMenu={e=>e.preventDefault()}>
      <defs><pattern id="cad-projected-grid" width="100" height="100" patternUnits="userSpaceOnUse"><path d="M100 0H0V100" fill="none" stroke="#aac0da" strokeWidth="2" opacity=".55"/></pattern></defs>
      {options.floor!==false&&<polygon points={pts(floor)} fill="url(#cad-projected-grid)" stroke="#97abba" vectorEffect="non-scaling-stroke"/>}
      {options.walls!=='none'&&floor.map((a,i)=>{
        const j=(i+1)%floor.length,b=floor[j],edge=sub(b,a)
        if(options.hiddenWalls.includes(i)||options.walls!=='all'&&dot(n,[-edge[2],0,edge[0]])<0)return null
        return <polygon key={i} onPointerUp={e=>{
          if(mode!=='measure'||item)return
          const ray=mouseRay(e),point=ray&&rayIntersection(ray,a,[-edge[2],0,edge[0]])
          if(point){e.stopPropagation();onPick({at:point,surface:{kind:'wall',wall:i}})}
        }} points={pts([a,b,ceiling[j],ceiling[i]])} fill="#b9c9d6" fillOpacity={options.walls==='ghost'?.1:.34} stroke="#a1b3c2" vectorEffect="non-scaling-stroke"/>
      })}
      {options.ceiling&&roofMesh(p.room).map((triangle,i)=><polygon key={i} points={pts(triangle)}
        fill="#a2b3c1" fillOpacity=".13" stroke="#95a7b8" vectorEffect="non-scaling-stroke"
        onPointerUp={e=>{
          if(mode!=='measure'||item)return
          const [a,b,c]=triangle,ray=mouseRay(e)
          const point=ray&&rayIntersection(ray,a,cross(sub(b,a),sub(c,a)))
          if(point){e.stopPropagation();onPick({at:point,surface:{kind:'ceiling'}})}
        }}/>) }
      {units.map(u=>equipment(u))}
      {routes.map(l=>{
        const path=pipePoints(p,l)
        return <g key={l.id}>
          <polyline points={pts(path)} fill="none" stroke={invalid.includes(l.id)?'#df5241':selected.includes(l.id)?'#5572fb':l.sketch?'#8651bc':p.layers.find(k=>k.id===l.layer)?.color??l.color} strokeDasharray={l.sketch?'6 4':undefined} strokeWidth={selected.includes(l.id)?4:2.5} strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke"/>
          {!item&&path.slice(1).map((b,i)=>{
            const [x1,y1]=screen(path[i]),[x2,y2]=screen(b)
            return <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} stroke="transparent" strokeWidth="16" vectorEffect="non-scaling-stroke"
              onPointerUp={e=>{e.stopPropagation();pathHit(e,l.id,path,i)}}/>
          })}
        </g>
      })}
      {!item&&(mode==='measure'||mode==='pipe'&&(!manual||plane.ports!==false))&&units.flatMap(u=>u.item.ports.map((pin,i)=>{
        const at=portAt(u,pin),[cx,cy]=screen(at),anchor=anchorFor(u,i)
        const state=mode==='pipe'&&draft?draftPortMatch(p,draft,u.id,pin,diameter).status:'direct'
        const occupied=mode==='pipe'&&draft&&!draft.sketch&&isPortTaken(p,anchor,draft.id)
        const color=occupied||state==='blocked'?'#9ca8b8':state==='direct'?'#138179':'#c77d24'
        return <circle key={u.id+'/'+i} cx={cx} cy={cy} r={Math.max(w,h)/146} fill={color} stroke="white" vectorEffect="non-scaling-stroke" onPointerUp={e=>{
          e.stopPropagation()
          if(mode==='pipe'&&draft){if(e.altKey)directionPick(e);else if(e.button===0)onRoute(addPoint(draft,at,anchor),draft.points.length>0)}
          else onPick({id:u.id,at,anchor})
        }}><title>{pName(u)+' · '+pin.name}</title></circle>
      }))}
      {!item&&mode==='pipe'&&manual&&draft&&plane.ends!==false&&freePipeEnds(p,draft.id,!!draft.sketch).map(({at,branch})=>{
        const [x,y]=screen(at)
        return <rect key={branch.pipe+'/'+branch.fraction} x={x-16} y={y-16} width={32} height={32} fill="#2863a6" stroke="white" onPointerUp={e=>{
          e.stopPropagation()
          if(e.altKey)directionPick(e);else if(e.button===0)onRoute(addPoint(draft,at,undefined,branch),draft.points.length>0)
        }}><title>Свободный торец</title></rect>
      })}
      {draft&&<polyline points={pts((routeHover?.id===draft.id?routeHover:draft).points)} fill="none" stroke={routeIssue?"#df5241":"#425bde"} strokeWidth="3" vectorEffect="non-scaling-stroke" pointerEvents="none"/>}
      {item&&hover&&equipment(hover.unit,true)}
      {movePreview&&equipment(movePreview,true)}
    </svg>
    <CadDimensions ref={overlay} p={p} visible={!item&&!options.presentation} detailed={false}
      temporary={measurement} onEdit={onEditDimension} onShift={onDimensionShift} lineEditing={mode==='measure'} onMove={()=>{}}/>
    {mode==='pipe'&&readout&&<div className="live-pipe">
      XYZ {readout.map(n=>Number(n.toFixed(2))).join(' / ')} мм{routeIssue?' · '+routeIssue.text:''}
    </div>}
    <div className="cad-projection-hint">
      {item?<><strong>{item.name}</strong><span>Выберите место на {hover?.caption.startsWith('Пол')?'полу':'сцене'}</span><button className="subtle" onClick={onCancel}>Отмена</button></>:<span>Монтажный вид · WebGL 2 недоступен</span>}
    </div>
  </div>
}
