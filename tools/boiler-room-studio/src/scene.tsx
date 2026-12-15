import { captureScenePng } from './sceneCapture'
import { projectedPipeLink } from './pipePick'
import { aroundPivot, unitOrientation, yaw, type Orientation } from './orientation'
import { useEffect, useMemo, useRef, useState } from 'react'
import * as T from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { TransformControls } from 'three/addons/controls/TransformControls.js'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { type Anchor, type PipeLink, type Project, type Vec, type Point, fmt, unitBounds, outline, pName, type Pipe, distance, linkedPoint, anchored, pipePoints } from './model'
import { disposeGenerated, mountGeometry, roomGeometry, unitGeometry, renderPipe, renderDraft, portMarkers, vec, type SceneOptions } from './geometry'
import { add, approach, between, defaultPlane, freePipeEnds, intersectWorkplane, manualRoutePoint, mul, nearestLink, projectToWorkplane, routeTo, snapOnPlane, sub, norm, dot, workplane, type RouteTarget, type Workplane } from './routing'
import { planNetwork } from './engineering'
import { check } from './validation'
import { draftParallels } from './parallelLinks'
import { draftPortMatch } from './connections'
import { isPortTaken } from './topology'
import { type Item, dimensionPoint } from './model'
import { getCadCamera, setCadCamera } from './cadCamera'
import { CadDimensions, type CadOverlay,type DragPart } from './cadDimensions'
import { closestGuide, routePlaneSnap, type CadSnaps } from './cadPlacement'
import { installPlacement, type PlacementEvents } from './cadInteraction'
import { Check, X, House } from 'lucide-react'
import { orientCube, styleContent, type RenderStyle } from './cadViews'
import './cadScene.css'

export type View = 'iso'|'3d'|'top'|'bottom'|'front'|'back'|'left'|'right'|'wall'
export type Mode = 'select'|'move'|'rotate'|'pipe'|'measure'|'pan'|'insert'
export type Pick = { links?:PipeLink[]; id?:string; part?:string; at?:Vec; anchor?:Anchor; branch?:PipeLink; surface?:{kind:'floor'|'ceiling'}|{kind:'wall';wall:number}; multi?:boolean; context?:boolean; screen?:[number,number]; snap?:string }
export type SceneApi = { place:(item:Item|null)=>void; png:()=>Promise<Blob>; frame:()=>void; zoom:(factor:number)=>void; focus:(at:Vec,extent?:number)=>void }
type Props=PlacementEvents & {
  onView?:(view:View)=>void; moveAxis?:number; rotation?:{pivot:Vec;space:'world'|'local';step:number}; onRotationAngle?:(axis:string,angle:number)=>void; cameraRevision?:number; onDimension?:(id:string)=>void; onDimensionShift?:(id:string,part:DragPart,delta:Vec)=>void; suspended?:boolean; p:Project; selected:string[]; selectedPart?:string; options:SceneOptions & {renderStyle?:RenderStyle}; mode:Mode; view:View; wall:number; draft?:Pipe; step:number; dark:boolean; fine:boolean;
  plane?:Workplane; freePlacement?:boolean; snaps:CadSnaps; drawDiameter?:number; invalid:string[]; measurement:Vec[]; surfaceMeasure?:boolean; onPick:(p:Pick)=>void;
  onRoute?:(pipe:Pipe,complete:boolean)=>void; onTransform:(id:string,at:Vec,angle:number,orientation?:Orientation)=>void;
  onTransformPreview?:(id:string,at:Vec,angle:number,orientation?:Orientation)=>boolean; onApi:(api:SceneApi)=>void; onError:(s:string)=>void
}
type Camera=T.OrthographicCamera|T.PerspectiveCamera
type Engine={renderer:T.WebGLRenderer; camera:Camera; controls:OrbitControls; transform:TransformControls; stage:T.Scene; content:T.Group; guides:T.Group; ports:T.Group; draft:T.Group; ghost:T.Group; draw:()=>void; frame:(restore?:boolean)=>void; applyQuality:()=>void; resetGhost:()=>void}
const world=(v:T.Vector3):Vec=>[v.x*1000,v.y*1000,v.z*1000]
const clear=(g:T.Group)=>{g.children.forEach(disposeGenerated);g.clear()}
function grid(p:Project,dark:boolean){
  const span=18,a:number[]=[],b:number[]=[]
  const x=p.room.width/2000,z=p.room.depth/2000
  for(let i=-36;i<=36;i++){
    const dest=i%4===0?b:a,q=i*.25
    dest.push(x-span/2,-.166,z+q,x+span/2,-.166,z+q,x+q,-.167,z-span/2,x+q,-.167,z+span/2)
  }
  const g=new T.Group()
  for(const [i,values] of [a,b].entries()){
    const geom=new T.BufferGeometry()
    geom.setAttribute('position',new T.Float32BufferAttribute(values,3))
    const o=new T.LineSegments(geom,new T.LineBasicMaterial({color:dark?(i?'#546075':'#3a4351'):(i?'#c7cdd0':'#d8dce0'),transparent:true,opacity:i?.7:.55}))
    o.userData={disposeGeometry:true,disposeMaterial:true}
    g.add(o)
  }
  return g
}
const drawingGuide=new T.MeshStandardMaterial({color:'#2d6cf8',metalness:.18,roughness:.62,depthTest:false})
const socketsMaterial=new T.MeshBasicMaterial({color:'#4085ff',depthTest:false})
const guideBall=new T.SphereGeometry(.024,12,8)

export function Scene(props:Props){
  const host=useRef<HTMLDivElement>(null),tag=useRef<HTMLDivElement>(null),dims=useRef<SVGSVGElement>(null),readout=useRef<HTMLDivElement>(null),portLabel=useRef<HTMLDivElement>(null)
  const ref=useRef(props);ref.current=props
  const engine=useRef<Engine|null>(null)
  const overlay=useRef<CadOverlay>(null)
  const cube=useRef<HTMLDivElement>(null)
  const placement=useRef<ReturnType<typeof installPlacement>|null>(null)
  const [positioning,setPositioning]=useState<{label:string;warning:boolean;pending:boolean}>()
  const [surface,setSurface]=useState<'auto'|'floor'|'ceiling'>('auto')
  const network=useMemo(()=>planNetwork(props.p),[props.p.room,props.p.units,props.p.pipes,props.p.press,props.p.layers,props.p.mounts])
  const partNames=useRef(network);partNames.current=network
  useEffect(()=>{
    const el=host.current!
    let renderer:T.WebGLRenderer
    try{renderer=new T.WebGLRenderer({antialias:true,alpha:false,preserveDrawingBuffer:false,powerPreference:'high-performance'})}
    catch{ref.current.onError('WebGL 2 недоступен. Откройте редактор в браузере с аппаратным ускорением.');return}
    renderer.outputColorSpace=T.SRGBColorSpace;renderer.toneMapping=T.ACESFilmicToneMapping;renderer.toneMappingExposure=1.12
    renderer.shadowMap.enabled=true;renderer.shadowMap.type=T.PCFSoftShadowMap;renderer.shadowMap.autoUpdate=false
    el.prepend(renderer.domElement)
    const stage=new T.Scene(),ortho=new T.OrthographicCamera(-5,5,5,-5,.01,100),perspective=new T.PerspectiveCamera(38,1,.04,120)
    let camera:Camera=ortho
    const controls=new OrbitControls(camera,renderer.domElement)
    controls.enableDamping=true;controls.dampingFactor=.132;controls.minZoom=.27;controls.maxZoom=12
    controls.minDistance=.25;controls.maxDistance=36;controls.maxPolarAngle=Math.PI*.54
    controls.touches.TWO=T.TOUCH.DOLLY_PAN
    const transform=new TransformControls(camera,renderer.domElement)
    transform.setSize(.69);stage.add(transform.getHelper())
    const content=new T.Group(),guides=new T.Group(),ports=new T.Group(),draftGuide=new T.Group(),ghost=new T.Group()
    stage.add(content,guides,ports,draftGuide,ghost)
    stage.add(new T.HemisphereLight('#f4f7ff','#a8a59f',1.65))
    const sun=new T.DirectionalLight('#fff6e8',2.45)
    sun.position.set(-2,8,6);sun.target.position.set(2,0,1.2)
    sun.shadow.camera.left=-6;sun.shadow.camera.right=6;sun.shadow.camera.top=6;sun.shadow.camera.bottom=-6
    sun.shadow.mapSize.set(1024,1024);sun.shadow.normalBias=.023;sun.shadow.bias=-.00018
    stage.add(sun,sun.target)
    const rim=new T.DirectionalLight('#d8e6ff',.48);rim.position.set(6,4,-3);stage.add(rim)
    const pmrem=new T.PMREMGenerator(renderer),room=new RoomEnvironment()
    const env=pmrem.fromScene(room,.05);room.dispose()
    stage.environment=env.texture;stage.environmentIntensity=.87
    let frameID=0,previewID=0,contextLost=false,contextEpoch=0,active=true,w=1,h=1,ratio=1,span=5.7
    const project=(p:Vec)=>{
      const v=vec(p).project(camera)
      return [(v.x+1)*w/2,(1-v.y)*h/2,v.z] as const
    }
    const renderDimensions=()=>{
      const d=dims.current,t=tag.current,{p,selected,mode,view,measurement,options}=ref.current
      if(!d||!t)return
      const lines=[...d.querySelectorAll('g')].map(g=>({g,line:g.querySelector('line')!,text:g.querySelector('text')!}))
      const {width,depth}=p.room
      const dimLines:[Vec,Vec,string][]=[[[0,-45,depth+240],[width,-45,depth+240],fmt(width)+' мм'],[[width+240,-45,0],[width+240,-45,depth],fmt(depth)+' мм']]
      if(measurement.length===2)dimLines.push([measurement[0],measurement[1],fmt(distance(measurement[0],measurement[1]))+' мм'])
      lines.forEach((o,i)=>{
        const dim=dimLines[i],show=dim&&(i===2||options.technical&&view==='iso')&&!options.presentation
        o.g.style.display=show?'':'none'
        if(!show)return
        const [a,b,s]=dim,[x1,y1]=project(a),[x2,y2]=project(b)
        for(const [k,v] of Object.entries({x1,y1,x2,y2}))o.line.setAttribute(k,String(v))
        o.text.setAttribute('x',String((x1+x2)/2));o.text.setAttribute('y',String((y1+y2)/2-6));o.text.textContent=s
      })
      const u=p.units.find(o=>o.id===selected[0])
      t.style.display=u&&mode==='select'&&view==='iso'&&!options.presentation&&options.only!=='pipes'?'':'none'
      if(u){
        const [x,y]=project([u.at[0],u.at[1]+u.item.size[1]+75,u.at[2]])
        t.style.left=x+'px';t.style.top=y+'px';t.querySelector('span')!.textContent=pName(u)
      }
    }
    const adjustWalls=()=>{
      const {p,options}=ref.current
      if(options.walls!=='auto')return
      const poly=outline(p.room)
      const orientation=poly.reduce((n,a,i)=>{const b=poly[(i+1)%poly.length];return n+a[0]*b[1]-a[1]*b[0]},0)>=0?1:-1
      const {x,z}=camera.position,look=camera.getWorldDirection(new T.Vector3())
      const point:Point=[x*1000,z*1000]
      for(const w of content.children[0]?.children??[]){
        const wall=w.userData.wallPlane as {a:Point;b:Point}|undefined
        if(!wall)continue
        const {a,b}=wall,dx=b[0]-a[0],dz=b[1]-a[1]
        const side=orientation*(dx*(point[1]-a[1])-dz*(point[0]-a[0]))/Math.hypot(dx,dz)
        const lookingIn=orientation*(dx*look.z-dz*look.x)>.07*Math.hypot(dx,dz)
        w.visible=side>=-p.room.thickness*.55||!lookingIn
      }
    }
    const draw=()=>{
      if(frameID||!active||contextLost)return
      frameID=requestAnimationFrame(()=>{
        frameID=0
        if(!active||contextLost)return
        controls.update()
        adjustWalls();renderer.render(stage,camera)
        if(cube.current)orientCube(cube.current,camera)
        renderDimensions()
        overlay.current?.update(project,w,h)
      })
    }
    const frustum=()=>{
      ortho.left=-span*ratio/2;ortho.right=span*ratio/2;ortho.top=span/2;ortho.bottom=-span/2
      perspective.aspect=ratio
      ortho.updateProjectionMatrix();perspective.updateProjectionMatrix()
    }
    const applyQuality=()=>{
      const {options,dark,fine}=ref.current
      renderer.setPixelRatio(Math.min(window.devicePixelRatio,options.presentation?2:fine?1.5:1))
      renderer.setSize(w,h,false)
      renderer.shadowMap.enabled=options.shadows
      sun.castShadow=options.shadows
      renderer.shadowMap.needsUpdate=options.shadows
      stage.background=new T.Color(dark?'#252d3b':options.presentation?'#dee4e8':'#edf0f2')
      renderer.toneMappingExposure=options.presentation?1.22:1.12
      rim.intensity=options.presentation?.95:.48
      stage.fog=options.presentation?null:new T.Fog(stage.background,13,27)
      draw()
    }
    const resize=()=>{
      w=el.clientWidth||1;h=el.clientHeight||1;ratio=w/h
      frustum();applyQuality()
    }
    const frame=()=>{
      const {p,view,wall,options}=ref.current
      camera=options.perspective&&(view==='iso'||view==='3d')?perspective:ortho
      if(engine.current)engine.current.camera=camera
      controls.object=camera;transform.camera=camera
      const {width,depth,height}=p.room
      const target=new T.Vector3(width/2000,height/2350,depth/2000)
      const max=Math.max(width,depth,height)/1000
      span=Math.max(max*1.18, max*1.36/Math.max(.48,ratio))
      controls.target.copy(target)
      camera.up.set(0,1,0)
      const vectors:Record<View,T.Vector3>={
        '3d':new T.Vector3(3.9,3.2,6.7),bottom:new T.Vector3(0,-9,.00001),iso:new T.Vector3(3.9,3.2,6.7),top:new T.Vector3(0,9,.00001),front:new T.Vector3(0,0,9),
        back:new T.Vector3(0,0,-9),left:new T.Vector3(-9,0,0),right:new T.Vector3(9,0,0),wall:new T.Vector3(0,0,9)
      }
      if(view==='wall'){
        const a=outline(p.room),i=Math.min(wall,a.length-1),[x,z]=a[i],[x2,z2]=a[(i+1)%a.length]
        controls.target.set((x+x2)/2000,height/2000,(z+z2)/2000)
        const plane=workplane(p,{...defaultPlane,wall:i})
        vectors.wall=new T.Vector3(...plane.n).multiplyScalar(8)
      }
      controls.enableRotate=view==='iso'||view==='3d'
      if(view==='top'||view==='bottom')controls.target.y=0
      if(view==='iso')controls.target.y-=.13
      const offset=vectors[view]
      if(camera===perspective)offset.setLength(span/(2*Math.tan(19*Math.PI/180)))
      camera.position.copy(controls.target).add(offset)
      camera.zoom=1;frustum();controls.update();draw()
    }
    function recallCamera() {
      const {p,view,wall}=ref.current
      const saved=getCadCamera(p.id)
      if(!saved || saved.view!==view || saved.wall!==wall || saved.perspective!==(camera===perspective))return
      span=saved.span
      camera.position.fromArray(saved.position)
      controls.target.fromArray(saved.target)
      camera.zoom=saved.zoom
      frustum();controls.update();draw()
    }
    let cameraTimer=0,restoringCamera=false
    function saveCamera(){
      const {p,view,wall}=ref.current
      if(el.clientHeight<1||el.clientWidth<1)return
      setCadCamera(p.id,{view,wall,position:camera.position.toArray(),target:controls.target.toArray(),
        zoom:camera.zoom,span,perspective:camera===perspective})
    }
    function cameraMoved(){
      draw()
      if(restoringCamera)return
      window.clearTimeout(cameraTimer)
      cameraTimer=window.setTimeout(saveCamera,200)
    }
    const resetGhost=()=>{
      cancelAnimationFrame(previewID);previewID=0
      clear(ghost)
      if(readout.current)readout.current.style.display='none'
      if(portLabel.current)portLabel.current.style.display='none'
      draw()
    }
    engine.current={renderer,camera,controls,transform,stage,content,guides,ports,draft:draftGuide,ghost,draw,frame:(restore=true)=>{
      window.clearTimeout(cameraTimer)
      restoringCamera=true
      try{frame();if(restore)recallCamera()}finally{restoringCamera=false}
    },applyQuality,resetGhost}
    const observer=new ResizeObserver(resize)
    observer.observe(el);resize();frame()
    controls.addEventListener('change',cameraMoved)
    window.addEventListener('pagehide',saveCamera)
    let moved=false,previewAt=0
    let original:{at:T.Vector3;quaternion:T.Quaternion}|undefined
    const proposal=(object:T.Object3D)=>{
      const state=ref.current, id=object.userData.id as string
      const u=state.p.units.find(q=>q.id===id)
      if(!u)return
      const q=object.quaternion.toArray() as Orientation
      return {id,at:state.mode==='rotate'?aroundPivot(u,state.rotation?.pivot??[0,0,0],q):world(object.position),
        angle:state.mode==='rotate'?yaw(q):u.angle,orientation:state.mode==='rotate'?q:undefined}
    }
    transform.addEventListener('change',draw)
    transform.addEventListener('objectChange',()=>{
      if(contextLost||!transform.object||performance.now()-previewAt<75)return
      previewAt=performance.now()
      const next=proposal(transform.object)
      if(!next)return
      const collide=ref.current.onTransformPreview?.(next.id,next.at,next.angle,next.orientation)
      transform.object.traverse(o=>{
        if(o.userData.bounds&&o instanceof T.LineSegments&&o.material instanceof T.LineBasicMaterial)o.material.color.set(collide?'#ef5f44':'#2675f3')
      })
      if(next.orientation&&original){
        const angle=original.quaternion.angleTo(transform.object.quaternion)*180/Math.PI
        ref.current.onRotationAngle?.(transform.axis||'',angle)
      }
    })
    transform.addEventListener('dragging-changed',ev=>{
      controls.enabled=!ev.value
      const object=transform.object
      if(ev.value&&object){
        moved=true
        original={at:object.position.clone(),quaternion:object.quaternion.clone()}
      }
      if(!ev.value&&object){
        const next=proposal(object)
        if(original){
          object.position.copy(original.at)
          object.quaternion.copy(original.quaternion)
          original=undefined
        }
        if(next&&!contextLost)ref.current.onTransform(next.id,next.at,next.angle,next.orientation)
      }
      draw()
    })
    const pointer=new T.Vector2(),ray=new T.Raycaster()
    function pick(x:number,y:number,isTouch:boolean,route=false,alt=false,inserting=false):Pick{
      const {mode,step,p,plane=defaultPlane,snaps}=ref.current
      const r=el.getBoundingClientRect()
      const localX=x-r.left,localY=y-r.top
      pointer.set(localX/r.width*2-1,-localY/r.height*2+1)
      ray.setFromCamera(pointer,camera)
      const manual=route&&mode==='pipe'&&(!plane.mode||plane.mode==='manual')
      if((route&&(!manual||plane.ports!==false)&&!alt)||mode==='measure'){
        let best=Infinity, anchor:Anchor|undefined
        const radius=isTouch?25:14
        for(const port of ports.children){
          if(!port.visible)continue
          const [px,py,pz]=project(world(port.position)),d=Math.hypot(px-localX,py-localY)
          if(d>=radius||Math.abs(pz)>1)continue
          const candidate=port.userData.anchor as Anchor, draft=ref.current.draft
          let score=d
          if(route&&draft){
            const pin=anchored(p,candidate)
            if(!pin)continue
            const match=draftPortMatch(p,draft,pin.u.id,pin.pin,ref.current.drawDiameter??draft.diameter)
            if(match.status==='blocked'||!draft.sketch&&isPortTaken(p,candidate,draft.id))score+=radius*2
            else if(match.status!=='direct')score+=radius*.25
          }
          if(score<best){best=score;anchor=candidate}
        }
        const pin=anchored(p,anchor)
        if(pin)return {anchor,at:pin.at,screen:[localX,localY],snap:pin.pin.name}
      }
      if(manual){
        const screen:[number,number]=[localX,localY]
        if(!alt&&plane.ends!==false){
          let best=isTouch?25:12,selected:ReturnType<typeof freePipeEnds>[number]|undefined
          for(const end of freePipeEnds(p,ref.current.draft?.id,!!ref.current.draft?.sketch)){
            const [px,py,z]=project(end.at),d=Math.hypot(px-localX,py-localY)
            if(d<best&&Math.abs(z)<=1){best=d;selected=end}
          }
          if(selected)return {...selected,screen,snap:'Свободный торец'}
        }
        if(!alt&&ref.current.draft?.sketch&&plane.ends!==false){
          const hit=ray.intersectObjects(content.children.filter(o=>o.userData.pipe&&o.visible),true).find(h=>{
            let group:T.Object3D|null=h.object
            while(group&&!group.userData.pipe)group=group.parent
            return !!group&&group.userData.id!==ref.current.draft?.id
          })
          let group:T.Object3D|null=hit?.object??null
          while(group&&!group.userData.pipe)group=group.parent
          const pipe=p.pipes.find(l=>l.id===group?.userData.id&&p.layers.find(k=>k.id===l.layer)?.visible!==false)
          if(hit&&pipe){
            const branch=nearestLink(pipePoints(p,pipe),world(hit.point),pipe.id,0)
            const at=linkedPoint(p,branch)?.at
            if(branch&&at)return {branch,at,screen,snap:'Точка на трассе'}
          }
        }
        const wp=workplane(p,plane),at=intersectWorkplane(world(ray.ray.origin),ray.ray.direction.toArray(),wp)
        if(!at)return {screen,snap:'Плоскость видна с ребра. Выберите другой вид или плоскость.'}
        if(alt)return {at,screen}
        const mm=span*1000/h/camera.zoom
        const result=routePlaneSnap(p,at,wp,snaps,step,Math.max(.2,mm*(isTouch?16:8)),ref.current.draft)
        return {at:result.at,screen,snap:result.label}
      }
      const pool=route?content.children.filter(g=>g.userData.pipe):mode==='measure'?[...content.children.filter(c=>c.userData.id),...(content.children[0]?.children.filter(w=>w.visible)??[])]:content.children.filter(c=>c.userData.id)
      const visible=(q:T.Object3D|null):boolean=>!!q&&(q===stage||q.visible&&visible(q.parent))
      const items=ray.intersectObjects(pool,true).filter(q=>visible(q.object)&&!q.object.userData.bounds)
      const closest=items[0]
      let hit=closest?.object as T.Object3D|undefined,part:string|undefined
      let measuredSurface:Pick['surface']
      while(hit&&!hit.userData.id){
        part??=hit.userData.part
        measuredSurface??=hit.userData.dimensionSurface
        hit=hit.parent??undefined
      }
      let branch:PipeLink|undefined
      const pipe=p.pipes.find(l=>l.id===hit?.userData.id)
      if(pipe&&closest)branch=nearestLink(pipePoints(p,pipe),world(closest.point),pipe.id,3)
      if(inserting&&(!hit||pipe)&&ref.current.options.only!=='equipment'){
        const links:PipeLink[]=branch?[branch]:[]
        const location:Point=[localX,localY]
        const end=(at:Vec)=>{
          const [x,y,z]=project(at)
          const weight=camera instanceof T.PerspectiveCamera?-vec(at).applyMatrix4(camera.matrixWorldInverse).z:1
          return {xy:[x,y] as Point,weight,z}
        }
        for(const plan of partNames.current.routes.values()){
          const layer=p.layers.find(l=>l.id===plan.pipe.layer)
          if(layer?.visible===false)continue
          for(const span of plan.spans){
            const a=end(span.a),b=end(span.b)
            if(Math.abs(a.z)>1||Math.abs(b.z)>1)continue
            const length=distance(plan.points[span.segment],plan.points[span.segment+1])
            if(length<6)continue
            const link=projectedPipeLink(location,a,b,{pipe:plan.pipe.id,segment:span.segment,fraction:span.from/length},
              span.to/length,isTouch?10:8)
            if(link)links.push(link)
          }
        }
        if(links.length)return {links,branch,part,screen:[localX,localY]}
      }
      if(!branch&&route){
        let best=isTouch?10:5
        for(const plan of partNames.current.routes.values()){
          const layer=p.layers.find(l=>l.id===plan.pipe.layer)
          if(layer?.visible===false||layer?.locked)continue
          for(const s of plan.spans){
            const [x1,y1,z1]=project(s.a),[x2,y2,z2]=project(s.b)
            if(Math.min(z1,z2)>1||Math.max(z1,z2)<-1)continue
            const dx=x2-x1,dy=y2-y1,sq=dx*dx+dy*dy
            if(sq<3)continue
            const t=Math.max(.01,Math.min(.99,((localX-x1)*dx+(localY-y1)*dy)/sq))
            const d=Math.hypot(x1+t*dx-localX,y1+t*dy-localY)
            if(d<best){
              best=d;branch={pipe:plan.pipe.id,segment:s.segment,fraction:(s.from+t*(s.to-s.from))/distance(plan.points[s.segment],plan.points[s.segment+1])}
            }
          }
        }
      }
      if(branch&&route){
        const o=linkedPoint(p,branch)
        if(o&&p.layers.find(l=>l.id===o.parent.layer)?.locked!==true)return {id:o.parent.id,branch,at:o.at,screen:[localX,localY]}
      }
      const wp=route?workplane(p,plane):workplane(p,{...defaultPlane,kind:'floor'})
      const planePoint=intersectWorkplane(world(ray.ray.origin),ray.ray.direction.toArray(),wp)
      if(route&&!planePoint)return {screen:[localX,localY],snap:'Плоскость видна с ребра. Выберите другой вид или плоскость.'}
      const at=mode==='measure'&&closest?(branch&&!ref.current.surfaceMeasure?linkedPoint(p,branch)?.at??world(closest.point):world(closest.point)):planePoint?snapOnPlane(planePoint,wp,step):undefined
      if(at&&step&&(mode==='measure'||route)&&!(mode==='measure'&&(branch||measuredSurface))){
        const threshold=isTouch?22:10
        const near:Vec[]=[]
        const vertices=outline(p.room)
        for(const [vx,vz] of vertices)near.push([vx,0,vz],[vx,p.room.height,vz])
        for(const dim of p.dimensions??[])if(!dim.hidden){
          near.push(dimensionPoint(p,dim.a),dimensionPoint(p,dim.b))
        }
        if(mode==='measure'&&hit){
          const unit=p.units.find(u=>u.id===hit?.userData.id)
          if(unit){
            const bounds=unitBounds(unit)
            for(const c of bounds.corners)near.push(c,[c[0],bounds.hi[1],c[2]])
            near.push(unit.at,[unit.at[0],bounds.hi[1],unit.at[2]])
          }
        }
        const snap=closestGuide(p,at,Math.max(1,span*1000/h/camera.zoom*threshold))
        if(snap)near.push(snap)
        let best=threshold, point:Vec|undefined
        for(const candidate of near){
          const target=route?projectToWorkplane(candidate,wp):candidate
          const [px,py,pz]=project(target)
          const d=Math.hypot(px-localX,py-localY)
          if(d<best&&Math.abs(pz)<=1){best=d;point=target}
        }
        if(point)return {id:hit?.userData.id,at:point,screen:[localX,localY]}
      }
      return {id:hit?.userData.id,part,branch:route?undefined:branch,surface:measuredSurface??(!closest&&mode==='measure'?{kind:'floor'}:undefined),at,screen:[localX,localY]}
    }
    type Stroke={id:number;x:number;y:number;started:boolean;base:Pipe;samples:Vec[];drag:boolean;preferred?:Vec;cancel?:boolean}
    let stroke:Stroke|undefined,press:{x:number;y:number}|undefined,hover:{x:number;y:number;touch:boolean;alt:boolean}|undefined
    const touches=new Set<number>()
    function targetAt(q:Pick,pipe:Pipe):RouteTarget|undefined{
      if(!q.at)return
      if(q.anchor&&pipe.start?.unit===q.anchor.unit&&pipe.start?.port===q.anchor.port)return
      if(q.branch?.pipe===pipe.id)return
      if(q.branch&&pipe.branchStart?.pipe===q.branch.pipe&&pipe.branchStart.segment===q.branch.segment&&Math.abs(pipe.branchStart.fraction-q.branch.fraction)<.02)return
      return {at:q.at,anchor:q.anchor,branch:q.branch}
    }
    function candidate(base:Pipe,q:Pick,samples:Vec[],preferred?:Vec){
      const {p,plane=defaultPlane,drawDiameter}=ref.current
      const target=targetAt(q,base)
      if(!target)return
      if(!plane.mode||plane.mode==='manual')return manualRoutePoint(p,base,target,drawDiameter??base.diameter)
      const wp=workplane(p,plane)
      return approach(p,base,samples,target,wp,plane.snap,drawDiameter??base.diameter,preferred)
    }
    function preview(){
      previewID=0
      const {p,draft,mode,drawDiameter}=ref.current
      if(mode!=='pipe'||!hover||(!stroke&&!draft))return resetGhost()
      const q=pick(hover.x,hover.y,hover.touch,true,hover.alt),base=stroke?.base??draft!
      clear(ghost)
      if(q.at){
        const marker=new T.Mesh(guideBall,socketsMaterial)
        marker.position.copy(vec(q.at));marker.renderOrder=98;ghost.add(marker)
      }
      const hint=portLabel.current
      if(hint){
        const pin=anchored(p,q.anchor),branch=linkedPoint(p,q.branch)
        hint.style.display=pin||branch||q.snap?'':'none'
        if(q.screen){
          hint.style.left=q.screen[0]+'px';hint.style.top=q.screen[1]+'px'
          hint.textContent=pin?pin.pin.name+' · Ø'+pin.pin.diameter:q.snap??(branch?'Врезка в участок '+(q.branch!.segment+1):'')
        }
      }
      if(stroke?.drag&&q.at&&!q.anchor&&!q.branch&&stroke.samples.length<96){
        const last=stroke.samples.at(-1)??stroke.base.points.at(-1)
        if(!last||distance(q.at,last)>=18)stroke.samples.push(q.at)
        if(!stroke.preferred&&last&&distance(q.at,last)>40){
          const wp=workplane(p,ref.current.plane??defaultPlane),d=norm(sub(q.at,last))
          stroke.preferred=[wp.u,wp.v].flatMap(a=>[a,[-a[0],-a[1],-a[2]] as Vec]).sort((a,b)=>dot(b,d)-dot(a,d))[0]
        }
      }
      const computed=base.points.length?candidate(base,q,stroke?.samples??[],stroke?.preferred):undefined
      const out=readout.current
      if(out){
        out.style.display=q.at?'':'none'
        out.textContent=q.at?'X '+fmt(q.at[0])+' · Y '+fmt(q.at[1])+' · Z '+fmt(q.at[2])+' мм':''
      }
      if(computed&&computed.points.length>base.points.length){
        draftGuide.visible=false
        const copies=draftParallels(p,computed,ref.current.plane??defaultPlane,false)
        const pp={...p,pipes:[...p.pipes.filter(l=>l.id!==computed.id),computed,...copies]},plan=planNetwork(pp)
        const collision=check(pp,plan,false).find(w=>w.kind==='collision'&&(w.id===computed.id||w.other===computed.id))
        for(const pipe of [computed,...copies])ghost.add(renderDraft(pp,pipe,plan,!!collision))
        if(out){
          const a=computed.points.at(-2)!,b=computed.points.at(-1)!,previous=computed.points.at(-3)
          const angle=previous?' · '+fmt(between(sub(a,previous),sub(b,a)))+'°':''
          const issue=collision?.text??plan.issues.find(w=>w.id===computed.id&&w.kind!=='open')?.text
          out.textContent+=' · Ø'+(drawDiameter??computed.diameter)+' · '+fmt(distance(a,b))+' мм'+angle+(issue?' · '+issue:'')
        }
      }else draftGuide.visible=true
      draw()
    }
    function schedulePreview(x:number,y:number,touch:boolean,alt=false){
      hover={x,y,touch,alt}
      if(!previewID)previewID=requestAnimationFrame(preview)
    }
    const down=(e:PointerEvent)=>{
      if(contextLost||renderer.getContext().isContextLost())return
      if(controller.handled(e)){press=undefined;return}
      press={x:e.clientX,y:e.clientY};moved=false
      if(e.pointerType==='touch'){
        touches.add(e.pointerId)
        if(touches.size>1){press=undefined;if(stroke)stroke.cancel=true;resetGhost();draftGuide.visible=true;return}
      }
      const {mode,draft,p,plane=defaultPlane,drawDiameter}=ref.current
      if(mode!=='pipe'||!draft||e.button!==0||!e.isPrimary)return
      let base=draft,started=false
      if(!base.points.length){
        const q=pick(e.clientX,e.clientY,e.pointerType==='touch',true,e.altKey),target=targetAt(q,base)
        if(!target)return
        if(plane.mode&&plane.mode!=='manual')base=routeTo(p,base,target,workplane(p,plane),plane.snap,drawDiameter??base.diameter)
        else base=manualRoutePoint(p,base,target,drawDiameter??base.diameter)
        started=true
      }
      stroke={id:e.pointerId,x:e.clientX,y:e.clientY,base,started,samples:[],drag:false}
      schedulePreview(e.clientX,e.clientY,e.pointerType==='touch',e.altKey)
    }
    const updateTranslationSnap=(e:PointerEvent)=>transform.setTranslationSnap(!e.altKey&&ref.current.step?ref.current.step/1000:null)
    const move=(e:PointerEvent)=>{
      if(contextLost||ref.current.mode!=='pipe'||touches.size>1||e.pointerType==='touch'&&!stroke||stroke?.cancel)return
      if(stroke&&stroke.id===e.pointerId&&Math.hypot(e.clientX-stroke.x,e.clientY-stroke.y)>12)stroke.drag=true
      schedulePreview(e.clientX,e.clientY,e.pointerType==='touch',e.altKey)
    }
    const up=(e:PointerEvent)=>{
      touches.delete(e.pointerId)
      if(contextLost||renderer.getContext().isContextLost()||controller.handled(e)||e.button!==0)return
      const {mode,onPick,onRoute,plane=defaultPlane}=ref.current
      if(mode==='pipe'){
        if(stroke?.id!==e.pointerId)return
        const s=stroke;stroke=undefined
        resetGhost();draftGuide.visible=true
        if(s.cancel||(!plane.mode||plane.mode==='manual')&&s.drag)return
        if(s.started&&!s.drag){onRoute?.(s.base,false);return}
        const q=pick(e.clientX,e.clientY,e.pointerType==='touch',true,e.altKey)
        const newDraft=candidate(s.base,q,s.samples,s.preferred)
        if(newDraft&&newDraft.points.length>s.base.points.length)onRoute?.(newDraft,!!(q.anchor||q.branch))
        else if(s.started)onRoute?.(s.base,false)
        return
      }
      if(mode==='pan'||moved||!press||Math.hypot(e.clientX-press.x,e.clientY-press.y)>8)return
      const q=pick(e.clientX,e.clientY,e.pointerType==='touch',false,false,mode==='insert')
      onPick({...q,multi:e.shiftKey,context:mode==='insert'})
    }
    const cancel=(e:PointerEvent)=>{touches.delete(e.pointerId);if(stroke?.id===e.pointerId)stroke=undefined;resetGhost();draftGuide.visible=true}
    const leave=()=>{if(!stroke){resetGhost();draftGuide.visible=true}}
    const menu=(e:MouseEvent)=>{
      e.preventDefault()
      if(contextLost||ref.current.mode==='pipe')return
      const q=pick(e.clientX,e.clientY,false,false,false,true)
      if(q.links?.length||q.branch||q.part||q.id)ref.current.onPick({...q,context:true})
    }
    const canvas=renderer.domElement
    const controller=installPlacement({
      canvas,camera:()=>camera,controls,stage,props:()=>ref.current,draw,project,pick,
      transformHandle:()=>!!(transform.object&&transform.axis),
      status:(label,warning,pending)=>{
        if(!active)return
        if(!label){setPositioning(undefined);setSurface('auto');return}
        setPositioning(previous=>previous?.label===label&&previous.pending===pending&&previous.warning===warning?previous:{label,warning,pending})
      }
    })
    placement.current=controller
    canvas.addEventListener('pointerdown',updateTranslationSnap,{capture:true});canvas.addEventListener('pointermove',updateTranslationSnap,{capture:true})
    canvas.addEventListener('pointerdown',down,{capture:true});canvas.addEventListener('pointermove',move)
    canvas.addEventListener('pointerup',up);canvas.addEventListener('pointercancel',cancel);canvas.addEventListener('pointerleave',leave);canvas.addEventListener('contextmenu',menu)
    const lose=(e:Event)=>{
      e.preventDefault()
      contextLost=true;contextEpoch++
      cancelAnimationFrame(frameID);frameID=0
      const captured=new Set(touches)
      if(stroke)captured.add(stroke.id)
      stroke=undefined;press=undefined;hover=undefined;touches.clear()
      resetGhost();draftGuide.visible=true
      if(transform.dragging)transform.pointerUp(null)
      for(const id of captured)if(canvas.hasPointerCapture(id))canvas.releasePointerCapture(id)
      controller.end()
      ref.current.onError('Соединение с графическим процессором потеряно.')
    }
    const restore=()=>{
      if(!active)return
      contextLost=false;renderer.shadowMap.needsUpdate=true
      ref.current.onError('');resize();draw()
    }
    canvas.addEventListener('webglcontextlost',lose)
    canvas.addEventListener('webglcontextrestored',restore)
    ref.current.onApi({
      place:controller.place,
      frame,
      zoom:factor=>{
        if(camera===ortho){camera.zoom=T.MathUtils.clamp(camera.zoom*factor,.27,12);camera.updateProjectionMatrix()}
        else camera.position.copy(controls.target.clone().lerp(camera.position,1/factor))
        cameraMoved()
      },
      focus:(at,extent=550)=>{
        const v=vec(at),offset=camera.position.clone().sub(controls.target)
        controls.target.copy(v);camera.position.copy(v).add(offset)
        if(camera===ortho){camera.zoom=T.MathUtils.clamp(span/Math.max(extent*2.4/1000,.7),1,6);camera.updateProjectionMatrix()}
        else camera.position.copy(v.clone().add(offset.setLength(Math.max(extent*3.9/1000,1.5))))
        controls.update();cameraMoved()
      },
      png:()=>{
        const epoch=contextEpoch
        const canCapture=()=>active&&!contextLost&&epoch===contextEpoch&&!renderer.getContext().isContextLost()&&canvas.width>0&&canvas.height>0
        const visible=[guides.visible,ports.visible,draftGuide.visible,ghost.visible]
        const restoreVisibility=()=>{[guides.visible,ports.visible,draftGuide.visible,ghost.visible]=visible;draw()}
        return captureScenePng(canCapture,()=>{
          guides.visible=ports.visible=draftGuide.visible=ghost.visible=false
          try{renderer.render(stage,camera)}catch(error){restoreVisibility();throw error}
          if(!canCapture())restoreVisibility()
        },done=>{
          try{canvas.toBlob(done,'image/png')}finally{restoreVisibility()}
        })
      },

    })
    return ()=>{
      active=false
      canvas.removeEventListener('pointerdown',updateTranslationSnap,true);canvas.removeEventListener('pointermove',updateTranslationSnap,true)
      canvas.removeEventListener('webglcontextlost',lose)
      canvas.removeEventListener('webglcontextrestored',restore)
      controller.dispose();placement.current=null
      controls.removeEventListener('change',cameraMoved)
      window.removeEventListener('pagehide',saveCamera)
      window.clearTimeout(cameraTimer)
      engine.current=null;cancelAnimationFrame(frameID);cancelAnimationFrame(previewID);observer.disconnect();controls.dispose();transform.dispose()
      for(const g of [content,guides,ports,draftGuide,ghost])clear(g)
      env.dispose();pmrem.dispose();renderer.dispose();canvas.remove()
    }
  },[])
  const {p,selected,selectedPart,options,mode,view,wall,draft,step,dark,fine,invalid,plane,drawDiameter,rotation,cameraRevision}=props
  useEffect(()=>{engine.current?.frame()},[view,wall,p.id,p.room.width,p.room.height,p.room.depth,options.perspective,cameraRevision])
  useEffect(()=>{if(placement.current?.active())placement.current.end()},[p.id])
  useEffect(()=>{if(mode!=='select'&&placement.current?.active())placement.current.end()},[mode])
  useEffect(()=>{engine.current?.applyQuality()},[dark,fine,options.shadows,options.presentation])
  useEffect(()=>{
    const e=engine.current
    if(!e)return
    e.transform.detach();clear(e.content);clear(e.guides);clear(e.ports)
    if(!options.presentation)e.guides.add(grid(p,dark))
    e.content.add(roomGeometry(p.room,options,e.draw))
    const visibleUnits=options.only==='pipes'?[]:p.units.filter(u=>!options.hiddenUnits?.includes(u.id))
    for(const u of visibleUnits){
      const g=unitGeometry(u,options,e.draw)
      if(selected[0]===u.id&&!u.locked&&mode==='rotate'){
        const pivot=vec(rotation?.pivot??[0,0,0])
        const handle=new T.Group()
        handle.userData.id=u.id
        handle.quaternion.set(...unitOrientation(u))
        handle.position.copy(g.position).add(pivot.clone().applyQuaternion(handle.quaternion))
        g.position.copy(pivot.negate())
        g.quaternion.identity()
        handle.add(g)
        e.content.add(handle)
        e.transform.attach(handle)
      }else{
        e.content.add(g)
        if(selected[0]===u.id&&!u.locked&&mode==='move')e.transform.attach(g)
      }
      if(!options.presentation&&(selected.includes(u.id)||invalid.includes(u.id)||options.technical||['boiler','exchanger','tank'].includes(u.item.shape))){
        const [w,h,d]=u.item.size.map(n=>n/1000+.014)
        const box=new T.BoxGeometry(w,h,d)
        const frame=new T.LineSegments(new T.EdgesGeometry(box),new T.LineBasicMaterial({color:invalid.includes(u.id)?'#e84b3c':selected.includes(u.id)?'#2565e8':'#84919f',transparent:true,opacity:.88}))
        box.dispose()
        frame.userData={bounds:true,disposeGeometry:true,disposeMaterial:true}
        frame.position.y=h/2;g.add(frame)
      }
    }
    if(options.only!=='equipment')for(const pipe of p.pipes){
      if(p.layers.find(l=>l.id===pipe.layer)?.visible===false)continue
      const flagged=!options.presentation&&invalid.includes(pipe.id)
      const marked=!options.presentation&&selected.includes(pipe.id)
      const g=renderPipe(p,flagged||marked?{...pipe,color:flagged?'#ee775c':'#7ba6f6'}:pipe,flagged||marked?{...options,systemColors:false}:options,network)
      g.userData.pipe=true
      if(selectedPart){
        const part=network.fittings.find(f=>f.id===selectedPart&&f.route===pipe.id)
        if(part){
          const ring=new T.Mesh(guideBall,drawingGuide)
          ring.position.copy(vec(part.at));ring.renderOrder=100;g.add(ring)
        }
      }
      e.content.add(g)
    }
    if(options.only!=='equipment')e.content.add(mountGeometry(p,network))
    if(!options.presentation&&(mode==='pipe'||mode==='measure'||options.technical))for(const u of visibleUnits)e.ports.add(...portMarkers(u))
    styleContent(p,selected,e.content,e.ports,options.renderStyle)
    e.transform.setMode(mode==='rotate'?'rotate':'translate')
    const locks=mode==='move'?p.units.find(u=>u.id===selected[0])?.axisLocks:undefined
    e.transform.showX=!locks?.[0];e.transform.showY=!locks?.[1];e.transform.showZ=!locks?.[2]
    e.transform.setSpace(mode==='rotate'?rotation?.space??'world':'world')
    e.transform.setTranslationSnap(step?step/1000:null)
    e.transform.setRotationSnap(rotation?.step?rotation.step*Math.PI/180:null)
    e.controls.mouseButtons.LEFT=mode==='pipe'||mode==='insert'?null:mode==='pan'?T.MOUSE.PAN:T.MOUSE.ROTATE
    e.controls.touches.ONE=mode==='pipe'||mode==='insert'?null:mode==='pan'?T.TOUCH.PAN:T.TOUCH.ROTATE
    e.renderer.shadowMap.needsUpdate=options.shadows
    e.draw()
  },[p.id,p.room,p.units,p.pipes,p.layers,p.mounts,selected,selectedPart,options,mode,step,dark,invalid,network,rotation])
  useEffect(()=>{
    const e=engine.current
    if(!e)return
    e.resetGhost();clear(e.draft);e.draft.visible=true
    const previous=e.guides.getObjectByName('route-plane')
    if(previous){disposeGenerated(previous);previous.removeFromParent()}
    if(mode==='pipe'&&plane){
      const wp=workplane(p,plane),size=Math.max(p.room.width,p.room.depth,p.room.height)
      const center:Vec=[p.room.width/2,p.room.height/2,p.room.depth/2]
      const middle=add(wp.origin,add(mul(wp.u,dot(sub(center,wp.origin),wp.u)),mul(wp.v,dot(sub(center,wp.origin),wp.v))))
      const corners=[[-1,-1],[1,-1],[1,1],[-1,1],[-1,-1]].map(([x,y])=>vec(add(middle,add(mul(wp.u,x*size*.55),mul(wp.v,y*size*.55)))))
      const border=new T.Line(new T.BufferGeometry().setFromPoints(corners),new T.LineBasicMaterial({color:'#5483c5',transparent:true,opacity:.56,depthTest:false}))
      border.userData={disposeGeometry:true,disposeMaterial:true};border.renderOrder=89
      const group=new T.Group()
      group.name='route-plane'
      group.add(border)
      e.guides.add(group)
    }
    if(mode==='pipe'&&draft?.points.length){
      const copies=draftParallels(p,draft,plane??defaultPlane,false)
      const project={...p,pipes:[...p.pipes.filter(l=>l.id!==draft.id),draft,...copies]}
      const network=planNetwork(project)
      for(const pipe of [draft,...copies])e.draft.add(renderDraft(project,pipe,network))
    }
    e.draw()
  },[p,mode,draft,plane,drawDiameter,selected,selectedPart,options,step,dark,invalid,network,rotation])
  useEffect(()=>{
    const e=engine.current
    if(!e||mode!=='pipe'||!draft)return
    for(const group of e.ports.children){
      const anchor=group.userData.anchor as Anchor
      const pin=anchored(p,anchor),mesh=group.children[0]
      if(!pin||!(mesh instanceof T.Mesh)||!(mesh.material instanceof T.MeshBasicMaterial))continue
      const match=draftPortMatch(p,draft,pin.u.id,pin.pin,drawDiameter??draft.diameter)
      const occupied=!draft.sketch&&isPortTaken(p,anchor,draft.id)
      mesh.material.color.set(occupied||match.status==='blocked'?'#9ca8b8':match.status==='direct'?'#138179':'#c77d24')
    }
    e.draw()
  },[mode,draft,drawDiameter,p,options,selected])
  useEffect(()=>engine.current?.draw(),[props.measurement])
  const hit=p.units.find(u=>u.id===selected[0]),b=hit?unitBounds(hit):null
  return <div className="scene" ref={host} aria-label="Интерактивная 3D-сцена" aria-hidden={props.suspended||undefined} style={props.suspended?{visibility:'hidden'}:undefined}>
    <svg className="scene-dims" ref={dims} width="100%" height="100%" aria-hidden="true">
      <defs><marker id="tick" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M 3 9 L 7 1" stroke="currentColor" strokeWidth="1.3"/></marker></defs>
      {[0,1,2].map(i=><g key={i}><line markerStart="url(#tick)" markerEnd="url(#tick)"/><text textAnchor="middle"/></g>)}
    </svg>
    {!options.presentation&&props.onView&&<div className="cad-navigation" aria-label="Навигационный куб">
      <div className="cad-cube" ref={cube}>
        {([['top','Верх'],['front','Перед'],['right','Справа'],['left','Слева'],['back','Сзади']] as const).map(([face,label])=>
          <button key={face} data-view={face} aria-label={'Камера · '+label} onClick={()=>{if(view===face)engine.current?.frame(false);else props.onView?.(face)}}>{label}</button>)}
      </div>
      <button className="cad-home" title="Изометрия" aria-label="Изометрия" onClick={()=>{
        props.onView?.('iso')
        requestAnimationFrame(()=>engine.current?.frame(false))
      }}><House size={16}/></button>
    </div>}
    <CadDimensions ref={overlay} p={p} visible={!options.presentation&&!positioning} detailed={options.technical} onEdit={props.onDimension} onShift={props.onDimensionShift} lineEditing={mode==='measure'}
      unit={selected.length===1&&options.only!=='pipes'&&(mode==='select'||mode==='move')?hit:undefined} onMove={props.onTransform}/>
    {positioning&&<div className={'cad-placement'+(positioning.warning?' has-warning':'')} role="status">
      <span>{positioning.label}</span>
      {positioning.pending&&<div>
        {(['auto','floor','ceiling'] as const).map((face,i)=><button key={face} type="button" aria-pressed={surface===face}
          onClick={()=>{setSurface(face);placement.current?.setFace(face)}}>{['Авто','Пол','Потолок'][i]}</button>)}
        <button aria-label="Отменить размещение" title="Отменить размещение" onClick={()=>placement.current?.end()}><X size={16}/></button>
        <button aria-label="Поставить оборудование" title="Поставить оборудование" onClick={()=>placement.current?.accept()}><Check size={16}/></button>
      </div>}
    </div>}
    <div ref={tag} className="scene-tag" style={{display:'none'}}><i/><span/></div>
    <div ref={portLabel} className="port-hint" style={{display:'none'}}/>
    <div ref={readout} className="live-pipe" style={{display:'none'}}/>
    {options.technical&&b&&<div className="tech-caption">X {fmt(b.lo[0])} · Y {fmt(b.lo[1])} · Z {fmt(b.lo[2])} мм</div>}
  </div>
}
