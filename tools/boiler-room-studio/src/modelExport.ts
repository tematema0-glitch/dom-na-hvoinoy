import { Group } from 'three'
import { type Project } from './model'
import { defaultOptions,disposeGenerated,mountGeometry,renderPipe,roomGeometry,unitGeometry } from './geometry'
import { planNetwork } from './engineering'

export async function modelExport(project:Project,format:'glb'|'usdz'):Promise<Blob>{
  const scene=new Group()
  const options={...defaultOptions,walls:'all',ceiling:false,shadows:false}
  try {
    scene.add(roomGeometry({...project.room,plan:undefined},options))
    const equipment=project.units.map(unit=>unitGeometry(unit,options))
    scene.add(...equipment)
    await Promise.all(equipment.map(object=>object.userData.assetReady))
    const network=planNetwork(project)
    for(const pipe of project.pipes)scene.add(renderPipe(project,pipe,options,network))
    scene.add(mountGeometry(project,network))
    scene.updateMatrixWorld(true)
    if(format==='usdz'){
      const {USDZExporter}=await import('three/addons/exporters/USDZExporter.js')
      const data=await new USDZExporter().parseAsync(scene,{quickLookCompatible:true,includeAnchoringProperties:false})
      const bytes=new Uint8Array(data.length)
      bytes.set(data)
      return new Blob([bytes.buffer],{type:'model/vnd.usdz+zip'})
    }
    const {GLTFExporter}=await import('three/addons/exporters/GLTFExporter.js')
    const data=await new GLTFExporter().parseAsync(scene,{binary:true})
    return new Blob([data as ArrayBuffer],{type:'model/gltf-binary'})
  } finally {
    disposeGenerated(scene)
  }
}
