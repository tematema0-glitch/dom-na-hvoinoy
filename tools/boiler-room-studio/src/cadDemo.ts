import { professionalDemo } from './demo2'
import { type Project,type Vec,makeUnit,uid,dimensionReference,catalog } from './model'
import { commitConfig,defaultConfig } from './equipment'
import { inlineFromItem } from './routeEdits'

/** Independent training project. Never merge these examples with someone's installation. */
export function cadDemo():Project{
  const p=professionalDemo()
  p.name='Котельная · Мансарда'
  p.comment='Учебная компоновка. Универсальные компоненты, цены и точки подключения требуют проверки. Отдельные узлы оставлены для подключения. Черновик. Не для монтажа.'
  Object.assign(p.room,{width:5600,depth:3300,height:3450,outline:[[0,0],[5600,0],[5600,2600],[4900,3300],[0,3300]],roof:{kind:'profile',angle:0,stations:[[0,2700],[.5,3450],[1,2700]]}})
  p.room.openings[1].wall=3
  const place=(id:string,at:Vec,params:Partial<ReturnType<typeof defaultConfig>>={})=>{
    const u=makeUnit(id,at)
    u.item=commitConfig(u.item,{...defaultConfig(u.item),...params},u.item.size)
    u.item.ports.forEach(q=>q.status='reserve')
    p.units.push(u)
    return u
  }
  const electric=structuredClone(p.units[1])
  electric.id=uid();electric.at=[4430,1670,218];electric.name='Электрокотёл 18 кВт · учебный'
  p.units[1].name='Электрокотёл 25 кВт · учебный'
  p.units.push(electric)
  place('floor-manifold',[4700,610,230],{circuits:12,diameter:28,secondaryDiameter:20,spacing:55})
  place('group',[4870,1610,222],{diameter:22,secondaryDiameter:22,hand:'left',variant:'straight',spacing:102})
  place('exchanger',[5260,1630,220],{diameter:22,secondaryDiameter:22}).name='Теплообменник снеготаяния · учебный'
  place('pump',[5250,1120,240])
  place('expansion',[4360,0,490],{volume:24,diameter:18,connection:'bottom',mount:'floor'})
  const u=p.units[0]
  p.dimensions=[{id:uid(),label:'Низ котла',a:{point:[u.at[0],0,u.at[2]]},b:dimensionReference(p,u.at,u.id),axis:1},
  {id:uid(),label:'Монтажная ось',a:{point:[0,0,1050]},b:{point:[5600,0,1300]},guide:true}]
  const valve=catalog.find(i=>i.id==='ball')!
  const {part}=inlineFromItem(p,{pipe:p.pipes[0].id,segment:2,fraction:.28},valve)
  if(part)p.pipes[0].inline=[part]
  return p
}
