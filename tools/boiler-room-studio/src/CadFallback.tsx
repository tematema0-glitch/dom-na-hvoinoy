import { useLayoutEffect,useMemo,useRef,useState,type PointerEvent } from 'react'
import { type Item,type Point,type Project,type Unit,type Vec,anchorFor,segmentDiameter,outline,pName,pipePoints,portAt,uid,unitBounds,unitVertices } from './model'
import { type Mode,type Pick,type View } from './scene'
import { type SceneOptions } from './geometry'
import { type MouseRay,type Placement,rayIntersection,surfacePlacement,nearestWall,wallMounted } from './cadPlacement'
import { ceilingAt,roofMesh } from './roomShape'
import { CadDimensions,type CadOverlay,type DragPart } from './cadDimensions'
import { type Workplane,add,cross,dot,mul,norm,routeTo,snapOnPlane,sub,workplane } from './routing'
import { navigateProjection,snapDrag,type ScreenNavigation } from './cadGesture'
import { portMatch } from './connections'
import { isPortTaken } from './topology'
import type { Pipe,PipeLink } from './model'

function projection(view:View){
  const front=([x,y]:Vec):Point=>[x,-y],top=([x,,z]:Vec):Point=>[x,z]
  const transforms:Partial<Record<View,(v:Vec)=>Point>>={
    top,front,wall:front,back:([x,y])=>[-x,-y],left:([,y,z])=>[-z,-y],right:([,y,z])=>[z,-y]
  }
  const screen=transforms[view]??(([x,y,z]:Vec):Point=>[x-z*.66,(x+z)*.34-y])
  const [a,b,c]=[[1,0,0],[0,1,0],[0,0,1]].map(v=>screen(v as Vec))
  const u:Vec=[a[0],b[0],c[0]],v:Vec=[a[1],b[1],c[1]]
  let n=norm(cross(u,v))
  // Return the ray from the visible side of the projected drawing.
  if(dot(n,[view==='left'?-1:1,1,view==='back'?-1:1])<0)n=mul(n,-1)
  const ray=(p:Point):MouseRay=>{
    const determinant=dot(u,u)*dot(v,v)-dot(u,v)**2
    const px=(p[0]*dot(v,v)-p[1]*dot(u,v))/determinant
    const py=(p[1]*dot(u,u)-p[0]*dot(u,v))/determinant
    return {origin:add(add(mul(u,px),mul(v,py)),mul(n,100000)),direction:mul(n,-1)}
  }
  return {screen,ray,n}
}

export function CadFallback({p,view,options,mode,step,selected,item,onPlace,onPick,onCancel,draft,plane,diameter,onRoute,onEditDimension,onDimensionShift,surfaceMeasure,measurement,zoom=1,center,onNavigate,onTransform,moveAxis}:{
  p:Project;view:View;options:SceneOptions;mode:Mode;step:number;selected:string[];item:Item|null;
  onPlace:(u:Unit)=>void;onPick:(e:Pick)=>void;onCancel:()=>void;draft?:Pipe;plane:Workplane;diameter:number;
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
  const {screen,ray,n}=useMemo(()=>projection(view),[view])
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
    const wall=wallMounted(m.unit.item)?nearestWall(p.room,m.unit.at):undefined
    const normal:Vec=moveAxis!==undefined?mul(current.direction,-1):wall?.inward??[0,1,0]
    const a=rayIntersection(m.ray,m.unit.at,normal),b=rayIntersection(current,m.unit.at,normal)
    const delta=a&&b?sub(b,a):sub(current.origin,m.ray.origin)
    m.next={...m.unit,at:snapDrag(m.unit.at,delta,step,moveAxis)}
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
      const plane3=workplane(p,plane)
      const point=rayIntersection(r,plane3.origin,plane3.n)
      if(point)return snapOnPlane(point,plane3,step)
    }
    return rayIntersection(r,[0,0,0],[0,1,0])
  }
  function handlePosition(e:PointerEvent){
    const r=mouseRay(e)
    if(template&&r)return surfacePlacement(p,template,r,step)
  }
  function directionPick(e:PointerEvent){
    if(item){
      const possible=handlePosition(e)
      if(possible){onPlace(possible.unit);setHover(undefined);onCancel()}
      return
    }
    const at=worldPoint(e)
    if(!at)return
    if(mode==='pipe'&&draft){onRoute(routeTo(p,draft,{at},workplane(p,plane),plane.snap,diameter),false);return}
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
  const pathHit=(e:PointerEvent,id:string,path:Vec[],i:number)=>{
    const svg=ref.current,ctm=svg?.getScreenCTM();if(!svg||!ctm)return
    const world=new DOMPoint(e.clientX,e.clientY).matrixTransform(ctm.inverse())
    const a=screen(path[i]),b=screen(path[i+1]),dx=b[0]-a[0],dy=b[1]-a[1]
    const fraction=Math.max(0,Math.min(1,((world.x-a[0])*dx+(world.y-a[1])*dy)/(dx*dx+dy*dy||1)))
    const at=add(path[i],mul(sub(path[i+1],path[i]),fraction))
    const branch:PipeLink={pipe:id,segment:i,fraction}
    if(mode==='pipe'&&draft)onRoute(routeTo(p,draft,{at,branch},workplane(p,plane),plane.snap,diameter),draft.points.length>0)
    else {
      const pipe=p.pipes.find(l=>l.id===id)
      const tangent=norm(sub(path[i+1],path[i]))
      const side=norm(sub(n,mul(tangent,dot(n,tangent))))
      const picked=surfaceMeasure&&mode==='measure'&&pipe?add(at,mul(side,segmentDiameter(pipe,i)/2)):at
      onPick({at:picked,id,branch,context:mode==='insert',screen:[e.clientX,e.clientY]})
    }
  }
  const routes=options.only==='equipment'?[]:p.pipes.filter(l=>p.layers.find(k=>k.id===l.layer)?.visible!==false)
  const units=options.only==='pipes'?[]:[...p.units].sort((a,b)=>dot(a.at,n)-dot(b.at,n))
  return <div className="cad-projection">
    <svg ref={ref} viewBox={viewBox} role="group" aria-label="Интерактивный монтажный вид" onPointerUp={directionPick}
      onPointerDownCapture={pointerDown} onPointerMoveCapture={pointerMove}
      onPointerUpCapture={e=>pointerEnd(e,true)} onPointerCancelCapture={e=>pointerEnd(e,false)}
      onPointerMove={e=>{
        if(item){setHover(handlePosition(e));return}
        if(mode==='pipe'&&draft?.points.length){
          const at=worldPoint(e);if(at)setRouteHover(routeTo(p,draft,{at},workplane(p,plane),plane.snap,diameter))
        }
      }} onPointerLeave={e=>{if(!e.currentTarget.hasPointerCapture(e.pointerId))pointers.current.delete(e.pointerId);setHover(undefined);setRouteHover(undefined)}}>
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
          <polyline points={pts(path)} fill="none" stroke={selected.includes(l.id)?'#5572fb':p.layers.find(k=>k.id===l.layer)?.color??l.color} strokeWidth={selected.includes(l.id)?4:2.5} strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke"/>
          {!item&&path.slice(1).map((b,i)=>{
            const [x1,y1]=screen(path[i]),[x2,y2]=screen(b)
            return <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} stroke="transparent" strokeWidth="16" vectorEffect="non-scaling-stroke"
              onPointerUp={e=>{e.stopPropagation();pathHit(e,l.id,path,i)}}/>
          })}
        </g>
      })}
      {!item&&(mode==='pipe'||mode==='measure')&&units.flatMap(u=>u.item.ports.map((pin,i)=>{
        const at=portAt(u,pin),[cx,cy]=screen(at),anchor=anchorFor(u,i)
        const state=mode==='pipe'&&draft?portMatch(draft,pin,diameter).status:'direct'
        const occupied=mode==='pipe'&&draft&&isPortTaken(p,anchor,draft.id)
        const color=occupied||state==='blocked'?'#9ca8b8':state==='direct'?'#138179':'#c77d24'
        return <circle key={u.id+'/'+i} cx={cx} cy={cy} r={Math.max(w,h)/146} fill={color} stroke="white" vectorEffect="non-scaling-stroke" onPointerUp={e=>{
          e.stopPropagation()
          if(mode==='pipe'&&draft)onRoute(routeTo(p,draft,{at,anchor},workplane(p,plane),plane.snap,diameter),draft.points.length>0)
          else onPick({id:u.id,at,anchor})
        }}><title>{pName(u)+' · '+pin.name}</title></circle>
      }))}
      {draft&&<polyline points={pts((routeHover?.id===draft.id?routeHover:draft).points)} fill="none" stroke="#425bde" strokeWidth="3" vectorEffect="non-scaling-stroke" pointerEvents="none"/>}
      {item&&hover&&equipment(hover.unit,true)}
      {movePreview&&equipment(movePreview,true)}
    </svg>
    <CadDimensions ref={overlay} p={p} visible={!item&&!options.presentation} detailed={false}
      temporary={measurement} onEdit={onEditDimension} onShift={onDimensionShift} lineEditing={mode==='measure'} onMove={()=>{}}/>
    <div className="cad-projection-hint">
      {item?<><strong>{item.name}</strong><span>Выберите место на {hover?.caption.startsWith('Пол')?'полу':'сцене'}</span><button className="subtle" onClick={onCancel}>Отмена</button></>:<span>Монтажный вид · WebGL 2 недоступен</span>}
    </div>
  </div>
}
