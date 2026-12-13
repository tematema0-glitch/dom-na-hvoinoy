import { useEffect, useRef, useState } from 'react'
import * as T from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { disposeGenerated, makeModel, vec } from './geometry'
import { type Item, type Vec } from './model'

type Face='front'|'back'|'top'|'bottom'|'left'|'right'
const offsets:Record<Face,Vec>={front:[0,0,1],back:[0,0,-1],left:[-1,0,0],right:[1,0,0],top:[0,1,.0001],bottom:[0,-1,.0001]}
type Hit={at:Vec;direction:Vec}
export function PortViewport({item,face,selected,action,onChange}:{item:Item;face:Face;selected?:string;action:'orbit'|'add'|'move';onChange:(v:Hit|string)=>void}){
  const holder=useRef<HTMLDivElement>(null),work=useRef({action,onChange,face,selected})
  work.current={action,onChange,face,selected}
  const engine=useRef<{setFace:(f:Face)=>void;ports:()=>void;render:()=>void}>(null)
  const [unavailable,setUnavailable]=useState(false)
  // Geometry changes with equipment edits. Selection and editing mode reuse the current GL context.
  useEffect(()=>{
    const el=holder.current
    if(!el)return
    let sceneRenderer:T.WebGLRenderer
    try{sceneRenderer=new T.WebGLRenderer({antialias:true})}catch{setUnavailable(true);return}
    const scene=new T.Scene(),camera=new T.OrthographicCamera(-1,1,1,-1,.01,40)
    scene.background=new T.Color('#e6edf5')
    sceneRenderer.setPixelRatio(Math.min(1.6,window.devicePixelRatio));el.appendChild(sceneRenderer.domElement)
    const controls=new OrbitControls(camera,sceneRenderer.domElement),height=item.size[1]/1000,extent=Math.max(...item.size)/1000
    controls.target.set(0,height/2,0);controls.enablePan=false;controls.maxPolarAngle=Math.PI-.002
    scene.add(new T.HemisphereLight(0xffffff,0xb3bfd3,2.43))
    const sun=new T.DirectionalLight(0xffffff,2.5);sun.position.set(-2,4,5);scene.add(sun)
    const render=()=>{if(!active)return;controls.enabled=work.current.action==='orbit';sceneRenderer.render(scene,camera)}
    let active=true
    const model=makeModel(item,render);scene.add(model)
    const points=new T.Group();scene.add(points)
    const sphere=new T.SphereGeometry(Math.max(.012,extent*.023),10,8)
    const idle=new T.MeshBasicMaterial({color:'#2c75ac',depthTest:false}),focus=new T.MeshBasicMaterial({color:'#e18443',depthTest:false})
    const ports=()=>{
      points.clear()
      item.ports.forEach((p,i)=>{
        const m=new T.Mesh(sphere,p.id===work.current.selected?focus:idle);m.position.copy(vec(p.at));m.userData.port=p.id??String(i);m.renderOrder=50;points.add(m)
      })
      render()
    }
    const setFace=(f:Face)=>{
      camera.position.copy(controls.target).addScaledVector(new T.Vector3(...offsets[f]),extent*3+.5)
      camera.zoom=1;camera.updateProjectionMatrix();controls.update();render()
    }
    const resize=new ResizeObserver(()=>{
      const w=el.clientWidth,h=el.clientHeight
      if(!w||!h)return
      const half=Math.max(.09,extent*.69),aspect=w/h
      camera.top=half;camera.bottom=-half;camera.left=-half*aspect;camera.right=half*aspect
      camera.updateProjectionMatrix();sceneRenderer.setSize(w,h);render()
    })
    resize.observe(el);controls.addEventListener('change',render)
    ports();setFace(work.current.face)
    engine.current={setFace,ports,render}
    const click=(e:PointerEvent)=>{
      if(!e.isPrimary||e.button!==0)return
      const rect=sceneRenderer.domElement.getBoundingClientRect(),mouse=new T.Vector2((e.clientX-rect.left)/rect.width*2-1,1-(e.clientY-rect.top)/rect.height*2),ray=new T.Raycaster()
      ray.setFromCamera(mouse,camera)
      const action=work.current.action
      const p=ray.intersectObjects(points.children)[0]
      if(p&&action!=='add'){work.current.onChange(p.object.userData.port);return}
      if(action==='orbit')return
      const hit=ray.intersectObject(model,true).find(r=>r.face&&r.object instanceof T.Mesh&&!(r.object.material instanceof T.MeshBasicMaterial))
      if(!hit?.face)return
      e.preventDefault()
      const normal=hit.face.normal.clone().applyMatrix3(new T.Matrix3().getNormalMatrix(hit.object.matrixWorld)).normalize()
      const at=hit.point.clone().addScaledVector(normal,.028)
      work.current.onChange({at:at.toArray().map(n=>Math.round(n*1000)) as Vec,direction:normal.toArray().map(n=>Math.round(n*1000)/1000) as Vec})
    }
    sceneRenderer.domElement.addEventListener('pointerup',click)
    return ()=>{
      active=false;engine.current=null;resize.disconnect();controls.dispose()
      sceneRenderer.domElement.removeEventListener('pointerup',click);sceneRenderer.domElement.remove()
      disposeGenerated(model);sphere.dispose();idle.dispose();focus.dispose();sceneRenderer.dispose()
    }
  },[item])
  useEffect(()=>{engine.current?.setFace(face)},[face])
  useEffect(()=>{engine.current?.ports()},[selected])
  useEffect(()=>{engine.current?.render()},[action])
  return <div className="port-viewport" ref={holder}>{unavailable&&<span>WebGL недоступен. Добавьте патрубок численно.</span>}</div>
}
