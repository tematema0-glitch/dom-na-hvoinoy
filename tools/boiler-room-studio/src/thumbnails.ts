import * as T from 'three'
import { defaultOptions, unitGeometry } from './geometry'
import type { Item } from './model'
let renderer:T.WebGLRenderer|undefined
let unavailable=false
const cache=new Map<string,string>()
export function equipmentThumbnail(i:Item){
  const key=JSON.stringify([i.id,i.size,i.shape,i.color,i.ports,i.config])
  if(cache.has(key))return cache.get(key)
  if(unavailable||i.asset)return
  try{
    if(!renderer){
      renderer=new T.WebGLRenderer({antialias:true,alpha:false,powerPreference:'low-power'})
      renderer.setSize(112,112,false);renderer.outputColorSpace=T.SRGBColorSpace
      renderer.toneMapping=T.ACESFilmicToneMapping;renderer.toneMappingExposure=1.15
    }
    const stage=new T.Scene()
    stage.background=new T.Color('#e8edf4')
    stage.add(new T.HemisphereLight('#f2f6ff','#9eafbc',2.6))
    const sun=new T.DirectionalLight('#fff4e8',2.8);sun.position.set(1,3,3);stage.add(sun)
    const unit=unitGeometry({id:'thumbnail',item:i,angle:0,at:[0,0,0]},defaultOptions)
    stage.add(unit)
    const [w,h,d]=i.size.map(x=>x/1000)
    const size=Math.max(w,h,d)*.76
    const camera=new T.OrthographicCamera(-size,size,size,-size,.001,200)
    camera.position.set(size*1.7,h/2+size*1.12,size*2.9);camera.lookAt(0,h/2,0)
    renderer.render(stage,camera)
    const data=renderer.domElement.toDataURL('image/webp',.86)
    if(cache.size>=150)cache.delete(cache.keys().next().value!)
    cache.set(key,data)
    return data
  }catch{
    unavailable=true
    return undefined
  }
}
