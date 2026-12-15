import { unitPoint, unitOrientation } from './orientation'
import * as T from 'three'
import { type OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { type Item, type Unit, type PipeLink, type Vec, type Project, normalizeEquipment, uid, fmt, linkedPoint, distance, unitBounds } from './model'
import { type SceneOptions, unitGeometry, vec, disposeGenerated } from './geometry'
import { type Mode, type Pick, type View } from './scene'
import {
  type CadSnaps, type MouseRay, type Placement, type PlacementLink, type Projection, dragType, wallMounted,
  surfacePlacement, alignPlacement, mountingWall, rayIntersection, socketPlacements, movementDistances
} from './cadPlacement'
import { add, sub, mul, dot, axes, clamp, norm, workplane, type Workplane } from './routing'
import { inlineCatalog } from './engineering'
import { check } from './validation'

export type PlacementEvents = {
  onPlace?: (unit: Unit, branch?: PipeLink, link?: PlacementLink) => void
  onTransform: (id: string, at: Vec, angle: number) => void
  onPick: (pick: Pick) => void
}

type PlacementState = PlacementEvents & {
  p: Project
  moveAxis?: number; freePlacement?:boolean; snaps:CadSnaps; plane?:Workplane; mode: Mode; view: View; wall: number; options: SceneOptions; step: number; selected: string[]
}

type Input = {
  canvas: HTMLCanvasElement
  camera: () => T.Camera
  controls: OrbitControls
  stage: T.Scene
  props: () => PlacementState
  draw: () => void
  project: Projection
  pick: (x:number, y:number, touch:boolean, route?:boolean) => Pick
  status: (label:string, warning:boolean, pending:boolean) => void
  transformHandle: () => boolean
}

type Cursor = { x:number; y:number; touch:boolean; noSnap:boolean }
type Gesture = { id:number; start:Cursor; ray:MouseRay; active:boolean; pick?:Pick }
const axisKey = ['x','y','z']
const world = (v:T.Vector3):Vec => [v.x*1000, v.y*1000, v.z*1000]
const localPointer = (e:PointerEvent|DragEvent):Cursor => ({
  x:e.clientX, y:e.clientY, touch:'pointerType' in e && e.pointerType==='touch', noSnap:e.altKey
})

function readProduct(event:DragEvent):Item|undefined {
  try {
    const value=JSON.parse(event.dataTransfer?.getData(dragType)||'null')
    if (typeof value?.name==='string' && typeof value.id==='string' &&
      Array.isArray(value.ports) && Array.isArray(value.size) && value.size.length===3 &&
      value.size.every((n:unknown)=>typeof n==='number' && Number.isFinite(n) && n>0)) return value
  } catch { /* Browsers protect drag data outside dragstart and drop. */ }
}

/** Placement is a preview transaction. Equipment in the project never mutates mid-drag. */
export function installPlacement(input:Input) {
  const {canvas,controls,stage,props,draw,project}=input
  const preview = new T.Group()
  const raycaster=new T.Raycaster()
  const guide = new T.Line(
    new T.BufferGeometry().setFromPoints([new T.Vector3(), new T.Vector3()]),
    new T.LineDashedMaterial({color:0x2588ec,dashSize:.047,gapSize:.021,depthTest:false})
  )
  guide.renderOrder=90
  guide.visible=false
  const portDots = new T.Points(
    new T.BufferGeometry(),new T.PointsMaterial({size:10,sizeAttenuation:false,color:0x2878e9,depthTest:false,transparent:true,opacity:.9})
  )
  portDots.renderOrder=91
  portDots.visible=false
  stage.add(preview,guide,portDots)
  let model:T.Group|undefined
  let source:Unit|undefined
  let cursor:Cursor|undefined
  let pending:Placement|undefined
  let gesture:Gesture|undefined
  let drag=false, adding=false, axis:number|undefined, face:'auto'|'floor'|'ceiling'='auto', cycle=0
  let frame=0
  let previousIssue='', checkedAt=-Infinity
  const touches=new Set<number>(),hold=new Set<number>()
  const handled=new WeakSet<Event>()
  const state=()=>props().mode
  function getRay(q:Cursor):MouseRay{
    const box=canvas.getBoundingClientRect()
    raycaster.setFromCamera(new T.Vector2((q.x-box.left)*2/box.width-1,1-(q.y-box.top)*2/box.height),input.camera())
    return {origin:world(raycaster.ray.origin), direction:raycaster.ray.direction.toArray()}
  }

  function clearPreview(){
    if(model){
      model.traverse(o=>{
        if(o instanceof T.Mesh && Array.isArray(o.material))o.material.forEach(m=>m.dispose())
      })
      disposeGenerated(model)
      preview.remove(model)
      model=undefined
    }
    guide.visible=portDots.visible=false
    preview.visible=false
    pending=undefined
    previousIssue=''
    checkedAt=-Infinity
    draw()
  }
  function end(){
    cancelAnimationFrame(frame)
    frame=0
    if(gesture && canvas.hasPointerCapture(gesture.id))canvas.releasePointerCapture(gesture.id)
    controls.enabled=true
    source=undefined
    cursor=undefined
    gesture=undefined
    adding=drag=false
    axis=undefined
    face='auto'
    cycle=0
    canvas.style.cursor=''
    clearPreview()
    input.status('',false,false)
  }

  function drawPreview(place:Placement) {
    if(!model){
      model=unitGeometry(place.unit,{...props().options,zones:true},draw)
      model.traverse(o=>{
        if(!(o instanceof T.Mesh))return
        const material = (m:T.Material)=>{
          const clone=m.clone()
          clone.opacity=Math.min(m.opacity,.55)
          clone.transparent=true
          clone.depthWrite=false
          return clone
        }
        o.material=Array.isArray(o.material)?o.material.map(material):material(o.material)
        o.userData.disposeMaterial=!Array.isArray(o.material)
        o.castShadow=false
      })
      preview.add(model)
    }
    model.position.copy(vec(place.unit.at))
    model.quaternion.set(...unitOrientation(place.unit))
    preview.visible=true
    guide.visible=!!place.guide
    if(place.guide){
      const [a,b]=place.guide
      guide.geometry.setFromPoints([vec(a),vec(b)])
      guide.geometry.computeBoundingSphere()
      guide.computeLineDistances()
    }
    pending=place
    const {p}=props()
    const now=performance.now()
    if(now-checkedAt>110){
      checkedAt=now
      const next={...p,units:[...p.units.filter(u=>u.id!==place.unit.id),place.unit]}
      const issues=place.branch?[]:check(next,undefined,false).filter(i=>i.id===place.unit.id||i.other===place.unit.id)
      previousIssue=issues.find(i=>i.kind==='collision')?.text??issues.find(i=>i.kind==='service')?.text??''
    }
    const dimensions=movementDistances(p,place.unit)
    const left=dimensions.filter(d=>d.key.startsWith('wall')).sort((a,b)=>a.value-b.value).slice(0,2)
    const label=[place.caption,...dimensions.slice(0,2).concat(left).map(d=>d.label+' '+fmt(d.value))].join(' · ')
    const hint=!adding&&!cursor?.touch&&axis===undefined?' · X/Y/Z — по оси':''
    input.status(label+' мм'+(previousIssue?' · '+previousIssue:hint),!!previousIssue,adding&&!drag)
    draw()
  }

  function moveExisting(u:Unit,start:Gesture,ray:MouseRay,step:number,noSnap:boolean):Placement|undefined{
    const {p,view,snaps,plane}=props()
    const front=norm(world(input.camera().getWorldDirection(new T.Vector3())))
    const wall=mountingWall(p.room,u)
    const normal=axis!==undefined ? norm(sub(front,mul(axes[axis],dot(front,axes[axis])))) :
      !noSnap&&snaps.mount&&plane?workplane(p,plane).n:!noSnap&&snaps.walls&&wall&&wallMounted(u.item)&&view!=='top' ? wall.inward : front
    const workNormal=Math.abs(dot(normal,ray.direction))>.05?normal:front
    const first=rayIntersection(start.ray,u.at,workNormal)
    const next=rayIntersection(ray,u.at,workNormal)
    if(!first||!next)return
    const delta=sub(next,first)
    const snap=(n:number)=>step?Math.round(n/step)*step:n
    const mounted=!noSnap&&!snaps.mount&&snaps.walls&&wall&&wallMounted(u.item)&&view!=='top'&&axis===undefined
    const at=mounted?
      add(u.at,add(mul(wall.tangent,snap(dot(delta,wall.tangent))),[0,snap(delta[1]),0])):
      u.at.map((n,i)=>axis!==undefined&&axis!==i?n:n+snap(delta[i])) as Vec
    const result=at.map((n,i)=>u.axisLocks?.[i]?u.at[i]:n) as Vec
    return {unit:{...u,at:result},caption:axis!==undefined?'По оси '+axisKey[axis].toUpperCase():step?'Сетка '+step+' мм':'Перемещение'}
  }

  function update(){
    frame=0
    if(!source||!cursor)return
    const {p,view,wall,snaps}=props(),q=cursor
    const step=q.noSnap?0:props().step
    const r=canvas.getBoundingClientRect()
    const x=q.x-r.left,y=q.y-r.top
    const ray=getRay(q)
    const px=(mm:number)=>{
      const a=project(source!.at)
      return Math.max(...axes.map(n=>{
        const b=project(add(source!.at,mul(n,mm)))
        return Math.hypot(a[0]-b[0],a[1]-b[1])
      }))
    }
    const radius=q.touch?24:14
    const tolerance=clamp(radius*100/Math.max(1,px(100)),1,140)
    const choices: Placement[]=[]
    if(adding&&snaps.ports&&!q.noSnap&&face==='auto'){
      choices.push(...socketPlacements(p,source,project,x,y,radius))
      if(inlineCatalog.includes(source.item.id)||['valve','pump','filter'].includes(source.item.shape)){
        const hit=input.pick(q.x,q.y,q.touch,true)
        const target=linkedPoint(p,hit.branch)
        if(hit.branch&&target){
          const tangent=norm(sub(target.b,target.a))
          const at=sub(target.at,[0,source.item.size[1]/2,0])
          const angle=Math.atan2(-tangent[2],tangent[0])*180/Math.PI
          choices.push({unit:{...source,at,angle},caption:'Врезка · '+target.parent.name,
            branch:hit.branch,guide:[target.a,target.b]})
        }
      }
    }
    const free=face==='floor'||face==='auto'&&(props().freePlacement===true||q.noSnap)
    const surface=adding?surfacePlacement(p,free?{...source,at:[0,0,0]}:source,ray,step,view==='wall'?wall:undefined,free,face==='ceiling'):
      gesture&&moveExisting(source,gesture,ray,step,q.noSnap)
    if(surface){
      if(face==='floor')surface.caption='Пол'
      const candidate=!q.noSnap&&face!=='ceiling'?alignPlacement(p,surface,tolerance,axis,snaps):surface
      if(axis!==undefined)candidate.caption='Ось '+axisKey[axis].toUpperCase()+' · '+candidate.caption
      choices.push(candidate)
    }
    if(!choices.length){
      pending=undefined
      preview.visible=guide.visible=false
      input.status('Выберите монтажную поверхность',true,adding&&!drag)
      draw()
      return
    }
    const selected=choices[cycle%choices.length]
    if(choices.length>1)selected.caption+=' · Tab '+(cycle%choices.length+1)+'/'+choices.length
    drawPreview(selected)
  }

  function schedule(q:Cursor){
    cursor=q
    if(!frame)frame=requestAnimationFrame(update)
  }
  function place(item:Item|null,fromDrag=false){
    end()
    if(!item || !props().onPlace)return
    adding=true
    drag=fromDrag
    source={id:uid(),at:[0,0,0],angle:0,item:normalizeEquipment(structuredClone(item))}
    if(props().step){
      const points=props().p.units.flatMap(u=>u.item.ports.map(pin=>{
        const point=vec(unitPoint({...u,at:[0,0,0]},pin.at))
        return point.add(vec(u.at))
      }))
      if(points.length){
        portDots.geometry.dispose()
        portDots.geometry=new T.BufferGeometry().setFromPoints(points)
        portDots.visible=true
      }
    }
    canvas.style.cursor='crosshair'
    if(!drag){
      const box=canvas.getBoundingClientRect()
      schedule({x:box.left+box.width*.5,y:box.top+box.height*.5,touch:false,noSnap:false})
    }
  }

  function accept(){
    if(frame){cancelAnimationFrame(frame);update()}
    if(!pending)return
    const chosen=pending, fresh=adding
    end()
    if(fresh)props().onPlace?.(chosen.unit,chosen.branch,chosen.link)
    else props().onTransform(chosen.unit.id,chosen.unit.at,chosen.unit.angle)
  }

  function down(e:PointerEvent){
    if(e.pointerType==='touch')touches.add(e.pointerId)
    if(touches.size>1){
      if(!gesture&&!hold.size)return
      // A second finger always navigates. Abort a drag transaction without
      // dropping the selected catalog item or committing its temporary pose.
      if(gesture){
        const first=gesture.id
        gesture=undefined
        if(!adding)end()
        hold.add(first)
      }
      hold.add(e.pointerId)
      handled.add(e)
      return
    }
    if(e.button!==0 || !e.isPrimary || e.shiftKey || e.metaKey || e.ctrlKey || input.transformHandle())return
    const q=localPointer(e)
    if(!adding){
      const {p,selected,options}=props()
      if(!['select','move'].includes(state())||options.presentation)return
      const pick=input.pick(q.x,q.y,q.touch)
      const unit=p.units.find(u=>u.id===pick.id)
      if(!unit || unit.locked || !selected.includes(unit.id))return
      source=unit
      axis=props().moveAxis
      gesture={id:e.pointerId,start:q,ray:getRay(q),active:false,pick}
    }else gesture={id:e.pointerId,start:q,ray:getRay(q),active:true}
    if(q.touch) {
      // OrbitControls tracks live pointer IDs, including the first finger.
      // Suppress single-finger moves below and release both for pinch/pan.
      handled.add(e)
    }else{
      e.stopImmediatePropagation()
      controls.enabled=false
      canvas.setPointerCapture(e.pointerId)
    }
    if(adding)schedule(q)
  }
  function move(e:PointerEvent){
    if(!source || drag || touches.size>1 || hold.has(e.pointerId) || gesture&&gesture.id!==e.pointerId)return
    if(gesture&&!gesture.active) {
      if(Math.hypot(e.clientX-gesture.start.x,e.clientY-gesture.start.y)<(gesture.start.touch?9:4)){e.stopImmediatePropagation();return}
      gesture.active=true
      canvas.style.cursor='grabbing'
    }
    e.stopImmediatePropagation()
    schedule(localPointer(e))
  }
  function up(e:PointerEvent){
    touches.delete(e.pointerId)
    if(hold.delete(e.pointerId)){handled.add(e);return}
    if(!gesture || gesture.id!==e.pointerId)return
    if(gesture.start.touch)handled.add(e)
    else e.stopImmediatePropagation()
    if(!gesture.active){
      const pick=gesture.pick
      end()
      if(pick)props().onPick(pick)
      return
    }
    cursor=localPointer(e)
    cancelAnimationFrame(frame)
    update()
    if(pending)accept()
    else end()
  }
  function cancel(e:PointerEvent){
    touches.delete(e.pointerId)
    hold.delete(e.pointerId)
    if(gesture?.id===e.pointerId)end()
  }
  function dragStart(e:DragEvent){
    const item=readProduct(e)
    if(item)place(item,true)
  }
  function dragOver(e:DragEvent){
    if(!e.dataTransfer?.types.includes(dragType))return
    e.preventDefault()
    e.dataTransfer.dropEffect='copy'
    if(drag)schedule(localPointer(e))
  }
  function drop(e:DragEvent){
    if(!e.dataTransfer?.types.includes(dragType))return
    e.preventDefault()
    const item=readProduct(e)
    if(item && source?.item.id!==item.id)place(item,true)
    if(!drag)return
    cursor=localPointer(e)
    cancelAnimationFrame(frame)
    update()
    if(pending)accept()
    else end()
  }
  function dragEnd(){if(drag)end()}
  function key(e:KeyboardEvent){
    if(!source || (e.target as HTMLElement)?.closest('input,textarea,dialog,select,[contenteditable]'))return
    const k=axisKey.indexOf(e.key.toLowerCase())
    if(e.key==='Escape')end()
    else if(e.key==='Enter' && adding)accept()
    else if(e.key==='Tab'){cycle++;update()}
    else if(k>=0 && !adding && gesture?.active){axis=axis===k?undefined:k;update()}
    else return
    e.preventDefault()
    e.stopImmediatePropagation()
  }
  canvas.addEventListener('pointerdown',down,true)
  canvas.addEventListener('pointermove',move,true)
  canvas.addEventListener('pointerup',up,true)
  canvas.addEventListener('pointercancel',cancel,true)
  canvas.addEventListener('dragover',dragOver)
  canvas.addEventListener('drop',drop)
  document.addEventListener('dragstart',dragStart)
  document.addEventListener('dragend',dragEnd)
  window.addEventListener('keydown',key,true)
  return {
    place,accept,end,
    setFace(value:typeof face){face=value;cycle=0;update()},
    preview:()=>pending,
    active:()=>!!source,
    handled:(event:Event)=>handled.has(event),
    dispose(){
      end()
      canvas.removeEventListener('pointerdown',down,true)
      canvas.removeEventListener('pointermove',move,true)
      canvas.removeEventListener('pointerup',up,true)
      canvas.removeEventListener('pointercancel',cancel,true)
      canvas.removeEventListener('dragover',dragOver)
      canvas.removeEventListener('drop',drop)
      document.removeEventListener('dragstart',dragStart)
      document.removeEventListener('dragend',dragEnd)
      window.removeEventListener('keydown',key,true)
      stage.remove(preview,guide,portDots)
      guide.geometry.dispose();guide.material.dispose()
      portDots.geometry.dispose();portDots.material.dispose()
    }
  }
}
