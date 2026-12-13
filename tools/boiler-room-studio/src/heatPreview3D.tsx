import { useEffect, useRef, useState } from 'react'
import * as T from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { type Collector, type HouseLevel, collectorPort, box2, edges } from './house'
import { type LoopRow } from './floorSchedule'
import { atCurve, type Trace } from './floorHeat'

class Centerline extends T.Curve<T.Vector3>{
  private offsets:number[]=[]
  constructor(private trace:Trace){
    super();let n=0;this.offsets=trace.parts.map(c=>(n+=c.length))
  }
  getPoint(t:number,v=new T.Vector3()){
    const length=t*this.trace.total
    let a=0,b=this.offsets.length-1
    while(a<b){const m=(a+b)>>1;if(this.offsets[m]<length)a=m+1;else b=m}
    const q=this.trace.parts[a]
    return v.set(...atCurve(q,Math.max(0,Math.min(1,(length-(this.offsets[a-1]??0))/q.length)))).multiplyScalar(.001)
  }
  getPointAt(t:number,v?:T.Vector3){return this.getPoint(t,v)}
  getTangentAt(t:number,d=new T.Vector3()){return d.subVectors(this.getPoint(Math.min(1,t+.000005)),this.getPoint(Math.max(0,t-.000005))).normalize()}
}

export function HeatPreview3D({level,rows,collectors,selected,walls,technical}:{level:HouseLevel;rows:LoopRow[];collectors:Collector[];selected?:string;walls:boolean;technical:boolean}){
  const host=useRef<HTMLDivElement>(null),[error,setError]=useState('')
  useEffect(()=>{
    const el=host.current
    if(!el)return
    let renderer:T.WebGLRenderer
    try{renderer=new T.WebGLRenderer({antialias:true,powerPreference:'high-performance'})}
    catch{setError('WebGL недоступен. Используйте монтажный план.');return}
    const scene=new T.Scene();scene.background=new T.Color(technical?0xe8edf4:0xd8dfe6)
    const b=box2(level.outline),camera=new T.PerspectiveCamera(39,1,.03,100),center=new T.Vector3((b.right+b.x)/2000,0,(b.back+b.z)/2000)
    const size=Math.max(b.right-b.x,b.back-b.z)/1000
    camera.position.copy(center).add(new T.Vector3(size*.55,size*.95,size*.7))
    renderer.setPixelRatio(Math.min(window.devicePixelRatio,1.6))
    el.appendChild(renderer.domElement)
    const controls=new OrbitControls(camera,renderer.domElement)
    controls.target.copy(center);controls.maxPolarAngle=Math.PI*.49;controls.enableDamping=false;controls.update()
    scene.add(new T.HemisphereLight(0xffffff,0xa7adbf,2.5))
    const light=new T.DirectionalLight(0xffffff,2);light.position.set(8,10,6);scene.add(light)
    const floor=new T.Shape(level.outline.map(([x,z])=>new T.Vector2(x/1000,-z/1000)))
    const surface=new T.Mesh(new T.ShapeGeometry(floor),new T.MeshStandardMaterial({color:technical?0xf7f8fa:0xc7c0b6,roughness:.86,side:T.DoubleSide}));surface.rotation.x=-Math.PI/2;scene.add(surface)
    const wallMaterial=new T.MeshStandardMaterial({color:0xd5dfeb,transparent:true,opacity:.28,depthWrite:false})
    if(walls)for(const [a,b] of [...edges(level.outline),...level.rooms.flatMap(r=>edges(r.outline))]){
      const dx=b[0]-a[0],dz=b[1]-a[1],width=Math.hypot(dx,dz)/1000,height=level.height/1000
      const wall=new T.Mesh(new T.BoxGeometry(width,height,.07),wallMaterial)
      wall.position.set((a[0]+b[0])/2000,height/2,(a[1]+b[1])/2000);wall.rotation.y=-Math.atan2(dz,dx);scene.add(wall)
    }
    for(const {c,trace} of rows){
      if(trace.total<1||trace.errors.length)continue
      const curve=new Centerline(trace),segments=Math.min(14000,Math.max(16,Math.ceil(trace.total/45),trace.parts.length*5)),faded=!!selected&&selected!==c.id
      const mesh=new T.Mesh(new T.TubeGeometry(curve,segments,c.settings.diameter/2000,6,false),new T.MeshStandardMaterial({color:c.color,roughness:.54,opacity:faded?.19:1,transparent:faded}))
      scene.add(mesh)
    }
    for(const c of collectors){
      const base=new T.Group(),finish=new T.MeshStandardMaterial({color:0xa4aebb,metalness:.55,roughness:.36})
      for(const back of [false,true]){
        const a=collectorPort(c,1,back),b=collectorPort(c,c.ways,back),bar=new T.Mesh(new T.CylinderGeometry(.018,.018,Math.max(.09,Math.hypot(b[0]-a[0],b[2]-a[2])/1000+.11),12),finish)
        bar.position.set((a[0]+b[0])/2000,a[1]/1000,(a[2]+b[2])/2000)
        bar.quaternion.setFromUnitVectors(new T.Vector3(0,1,0),new T.Vector3(Math.cos(c.angle*Math.PI/180),0,Math.sin(c.angle*Math.PI/180)))
        base.add(bar)
        for(let i=1;i<=c.ways;i++){
          const pos=collectorPort(c,i,back),port=new T.Mesh(new T.CylinderGeometry(.01,.009,.047,10),finish);port.position.set(pos[0]/1000,pos[1]/1000-.018,pos[2]/1000);base.add(port)
        }
      }
      scene.add(base)
    }
    const render=()=>renderer.render(scene,camera)
    controls.addEventListener('change',render)
    const resize=new ResizeObserver(()=>{
      if(!el.clientWidth||!el.clientHeight)return
      renderer.setSize(el.clientWidth,el.clientHeight);camera.aspect=el.clientWidth/el.clientHeight;camera.updateProjectionMatrix();render()
    })
    resize.observe(el);render()
    return ()=>{
      resize.disconnect();controls.dispose();scene.traverse(o=>{
        if(o instanceof T.Mesh){o.geometry.dispose();(o.material as T.Material).dispose()}
      });wallMaterial.dispose();renderer.dispose();renderer.domElement.remove()
    }
  },[level,rows,collectors,selected,walls,technical])
  return <div className="floor-3d" ref={host}>{error&&<p className="plan-empty">{error}</p>}</div>
}
