import * as T from 'three'
import { type Project, type Pipe } from './model'

export type RenderStyle='normal'|'wireframe'|'xray'|'mono'|'isolate'

function visibleItems(p:Project,selection:string[]){
  const ids=new Set(selection)
  const links=new Set<string>()
  const selectedUnit=selection.some(id=>p.units.some(u=>u.id===id))
  const isLinked=(line:Pipe)=>[line.start?.unit,line.end?.unit,line.branchStart?.pipe,line.branchEnd?.pipe]
    .some(id=>id&&ids.has(id))
  for(const line of p.pipes)if(ids.has(line.id)||selectedUnit&&isLinked(line))links.add(line.id)
  // Follow intentional branch links in both directions. A crossing alone is unrelated.
  let changed=true
  while(changed){
    changed=false
    for(const line of p.pipes){
      const branches=[line.branchStart?.pipe,line.branchEnd?.pipe].filter((id):id is string=>!!id)
      for(const parent of branches){
        if(links.has(parent)===links.has(line.id))continue
        links.add(line.id);links.add(parent)
        changed=true
      }
    }
  }
  for(const line of p.pipes)if(links.has(line.id)){
    ids.add(line.id)
    if(line.start)ids.add(line.start.unit)
    if(line.end)ids.add(line.end.unit)
  }
  return ids
}

/** Material caches are shared with the real assembly. Override only display instances. */
export function styleContent(p:Project,selection:string[],content:T.Group,ports:T.Group,style?:RenderStyle) {
  if(!style || style==='normal')return
  if(style==='isolate'){
    if(!selection.length)return
    const ids=visibleItems(p,selection)
    for(const group of content.children)group.visible=ids.has(group.userData.id)
    for(const pin of ports.children)pin.visible=ids.has(pin.userData.anchor.unit)
    return
  }
  const materials=new Map<T.Material,T.Material>()
  content.traverse(o=>{
    if(!(o instanceof T.Mesh) || Array.isArray(o.material))return
    const original:T.Material=o.material
    let material=materials.get(original)
    if(!material){
      if(style==='mono'){
        material=new T.MeshStandardMaterial({color:0xe8e9ec,roughness:.8,metalness:.1})
      }else if(style==='wireframe'){
        material=new T.MeshBasicMaterial({color:0x51789a,transparent:true,opacity:.6,wireframe:true})
      }else{
        material=original.clone()
        material.transparent=true;material.opacity=Math.min(.28,original.opacity)
        material.depthWrite=false
      }
      materials.set(original,material)
    }
    if(o.userData.disposeMaterial)original.dispose()
    o.material=material
    o.userData.disposeMaterial=true
  })
}

export function orientCube(cube:HTMLDivElement, camera:T.Camera) {
  // CSS has a downward Y axis, so reflect both sides of the camera rotation.
  const e=new T.Matrix4().makeRotationFromQuaternion(camera.quaternion.clone().invert()).elements
  for(const i of [1,4,6,9])e[i]*=-1
  cube.style.transform='matrix3d('+e.join(',')+')'
}
