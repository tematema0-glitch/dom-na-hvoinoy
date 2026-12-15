import {
  type Anchor, type EquipmentConfig, type Item, type Port, type Project, type ServiceZone, type Unit, type Vec,
  anchorFor, catalog, normalizeEquipment, port, uid,
} from './model'
import { unconfirmInstanceSurvey } from './portEvidence'
import { pipeConnections, detachPipeEnd } from './topology'

export function equipmentFamily(i:Item){
  if(i.config)return i.config.family
  if(i.id==='exchanger'||i.shape==='exchanger')return 'exchanger'
  if(i.shape==='group')return 'group'
  if(['manifold','separator','hydrocombo'].includes(i.shape)&&i.id!=='uv')return 'headers'
  if(i.id==='tank'||i.id==='heater')return 'boiler-tank'
  if(['expansion','hydro','buffer'].includes(i.id)||i.shape==='tank'&&i.id!=='salt')return 'vessel'
  if(i.shape==='column'||i.shape==='filter'||i.id==='salt'||i.id==='control'||i.id==='uv')return 'water'
  if(['valve','fitting','gauge','pump'].includes(i.shape))return 'valve'
  return 'generic'
}
const names:Record<string,string>={group:'Насосная группа',headers:'Коллектор / гидрострелка',exchanger:'Теплообменник',vessel:'Бак',water:'Водоподготовка','boiler-tank':'Бойлер',valve:'Арматура',generic:'Корпус'}
export const familyName=(i:Item)=>names[equipmentFamily(i)]??'Корпус'
export function defaultConfig(i:Item):EquipmentConfig{
  if(i.config)return structuredClone(i.config)
  return {
    family:equipmentFamily(i),volume:i.id==='tank'?150:i.id==='expansion'?18:i.id==='hydro'?50:100,
    orientation:'vertical',mount:['tank','column'].includes(i.shape)?'floor':'wall',
    hand:'left',variant:i.shape==='separator'?'separator':i.shape==='manifold'?'manifold':i.id==='mixgroup'?'3way':i.id==='exchanger'?'brazed':'straight',
    servo:false,insulation:true,spacing:i.shape==='group'?102:i.shape==='manifold'?235:105,pumpLength:130,
    diameter:i.ports[0]?.diameter??28,secondaryDiameter:i.ports.at(-1)?.diameter??22,
    circuits:3,plates:20,coils:1,recirculation:i.id==='tank',connection:i.shape==='tank'?'bottom':'side',
    valve:'Стандартный регулирующий',manualPorts:false,
  }
}
function p(id:string,name:string,c:Vec,d:number,dir:Vec,service?:string,type='Резьба внутренняя'):Port {
  return {...port(name,c,d,dir,type),id,service}
}
const A:Vec=[-1,0,0],B:Vec=[1,0,0],UP:Vec=[0,1,0],DOWN:Vec=[0,-1,0],Z:Vec=[0,0,1]
function connectors(c:EquipmentConfig,size:Vec,i:Item){
  const [w,h,d]=size,od=c.diameter,secondary=c.secondaryDiameter
  let ports:Port[]=[],paths:NonNullable<Item['paths']>=[],shape=i.shape
  const way=(id:string,name:string,...ports:string[])=>paths.push({id,name,ports})
  if(c.family==='group'){
    const sign=c.hand==='left'?-1:1,H=Math.min(c.spacing,w-26)/2,X1=H*sign,X2=-X1
    ports=[p('supply-in','Подача вход',[X1,0,0],od,DOWN,'supply'),p('return-out','Обратка выход',[X2,0,0],od,DOWN,'return'),
      p('supply-out','Подача выход',[X1,h,0],secondary,UP,'supply'),p('return-in','Обратка вход',[X2,h,0],secondary,UP,'return')]
    way('flow','Подача через насос','supply-in','supply-out')
    way('return','Обратный ход','return-in','return-out')
    if(c.variant==='3way'||c.variant==='thermo')way('mix','Смесительный клапан','return-in','supply-out')
    if(c.variant==='thermo')shape='group'
  }else if(c.family==='vessel'){
    const pos=c.connection==='side'?[w/2,h*.35,0] as Vec:c.connection==='top'?[0,h,0] as Vec:[0,0,0] as Vec
    ports=[p('vessel','Патрубок бака',pos,od,c.connection==='side'?B:c.connection==='top'?UP:DOWN)]
  }else if(c.family==='exchanger'){
    shape='exchanger'
    ports=[p('primary-in','Первичный · вход',[-w*.29,h*.76,d/2],od,Z,'primary'),
      p('primary-out','Первичный · выход',[-w*.29,h*.23,d/2],od,Z,'primary'),
      p('secondary-in','Вторичный · вход',[w*.29,h*.23,d/2],secondary,Z,'secondary'),
      p('secondary-out','Вторичный · выход',[w*.29,h*.76,d/2],secondary,Z,'secondary')]
    if(c.orientation==='horizontal'){
      for(const q of ports){
        const [x,y,z]=q.at
        q.at=[(y/h-.5)*w,(.5-x/w)*h,z]
      }
    }
    way('primary','Первичный контур','primary-in','primary-out')
    way('secondary','Вторичный контур','secondary-in','secondary-out')
  }else if(c.family==='headers'){
    if(c.variant==='separator'){
      shape='separator'
      ports=[p('primary-in','Подача вход',[-w/2,h*.78,0],od,A,'supply'),
        p('primary-out','Обратка выход',[-w/2,h*.22,0],od,A,'return'),
        p('secondary-out','Подача выход',[w/2,h*.78,0],secondary,B,'supply'),
        p('secondary-in','Обратка вход',[w/2,h*.22,0],secondary,B,'return')]
      way('primary-path','Камера гидроразделителя',...ports.map(o=>o.id!))
    }else{
      shape=c.variant==='combined'?'hydrocombo':'manifold'
      ports=[p('main-flow','Подача',[-w/2,h*.65,0],od,A,'supply'),p('main-return','Обратка',[w/2,h*.32,0],od,B,'return')]
      for(let j=0;j<c.circuits;j++){
        const x=(j-(c.circuits-1)/2)*c.spacing
        const a=x
        const pin=[a,c.connection==='bottom'?0:h,0] as Vec
        const dir=c.connection==='side'?Z:c.connection==='bottom'?DOWN:UP
        if(c.connection==='side'){pin[1]=h*.70;pin[2]=d/2}
        ports.push(p('flow-'+j,'Контур '+(j+1)+' · подача',pin,secondary,dir,'supply'))
        const ret=[a,c.connection==='side'?h*.28:c.connection==='bottom'?h:0,c.connection==='side'?d/2:0] as Vec
        ports.push(p('return-'+j,'Контур '+(j+1)+' · обратка',ret,secondary,c.connection==='side'?Z:c.connection==='bottom'?UP:DOWN,'return'))
      }
      way('flow-channel','Коллектор подачи',...ports.filter(o=>o.service==='supply').map(o=>o.id!))
      way('return-channel','Коллектор обратки',...ports.filter(o=>o.service==='return').map(o=>o.id!))
      if(c.variant==='combined')way('hydraulic-separator','Камера гидроразделителя','main-flow','main-return')
    }
  }else if(c.family==='boiler-tank'){
    const side=c.connection==='side',top=c.connection==='top'
    ports=[p('coil-1-in','Змеевик · подача',[w/2,h*.68,0],od,B,'primary'),p('coil-1-out','Змеевик · обратка',[w/2,h*.34,0],od,B,'primary'),
      p('hot','Горячая вода',side?[-w/2,h*.88,0]:[0,h,0],secondary,side?A:UP,'hot'),
      p('cold','Холодная вода',top?[w*.12,h,0]:side?[-w/2,h*.21,0]:[0,0,0],secondary,top?UP:side?A:DOWN,'cold')]
    way('coil-1','Теплообменник 1','coil-1-in','coil-1-out')
    if(c.coils===2){
      ports.push(p('coil-2-in','Змеевик 2 · подача',[w/2,h*.84,0],od,B,'secondary'),p('coil-2-out','Змеевик 2 · обратка',[w/2,h*.50,0],od,B,'secondary'))
      way('coil-2','Теплообменник 2','coil-2-in','coil-2-out')
    }
    if(c.recirculation)ports.push(p('recirculation','Рециркуляция',[-w/2,h*.58,0],secondary,A,'circ'))
    way('water','Бак ГВС',...ports.filter(p=>['hot','cold','circ'].includes(p.service??'')).map(o=>o.id!))
  }else if(c.family==='water'){
    if(i.id==='salt')ports=[p('brine','Солевой раствор',[0,h,0],secondary,UP,'brine')]
    else{
      const y=i.shape==='filter'||i.shape==='column'?h*.91:h*.5
      ports=[p('in','Вход',[-w/2,y,0],od,A,'cold'),p('out','Выход',[w/2,y,0],secondary,B,'cold')]
      way('water-path','Обработка воды','in','out')
    }
  }else if(c.family==='valve'){
    const start=p('in','Вход',[-w/2,h*.43,0],od,A,undefined,c.variant==='external'?'Резьба наружная':c.variant==='press'?'Пресс':'Резьба внутренняя')
    const angled=c.connection==='top',out=p('out','Выход',angled?[0,h,0]:[w/2,h*.43,0],secondary,angled?UP:B,undefined,start.type)
    ports=[start,...(i.ports.length===1?[]:[out])]
    if(i.id==='threeway'||i.id==='fit-2'||i.id==='fit-3')ports.push(p('branch','Ответвление',[0,h,0],secondary,UP,undefined,start.type))
    if(i.id==='fit-3')ports.push(p('branch2','Ответвление 2',[0,0,0],secondary,DOWN,undefined,start.type))
    if(ports.length>1)way('passage','Корпус арматуры',...ports.map(o=>o.id!))
  }else{
    const original=normalizeEquipment(i)
    const factor=size.map((n,j)=>n/Math.max(1,i.size[j]))
    ports=original.ports.map(q=>({...q,at:q.at.map((n,j)=>n*factor[j]) as Vec}))
    paths=original.paths??[]
  }
  return {ports,paths,shape}
}
export function commitConfig(i:Item,c:EquipmentConfig,rawSize:Vec):Item{
  if(c.manualPorts||!!i.evidence?.length){
    const original=normalizeEquipment(i)
    const ports=original.ports.map(q=>{
      const length=Math.hypot(...q.direction)
      return length>0&&Number.isFinite(length)?{...q,direction:q.direction.map(v=>v/length) as Vec}:q
    })
    const config=i.sku==='ML66831.36WIMRU'?{...defaultConfig(i),insulation:c.insulation,manualPorts:true}:{...structuredClone(c),manualPorts:true}
    return {...i,size:[...rawSize],config,ports,paths:original.paths}
  }
  if(i.sku==='ML66831.36WIMRU'){
    // Factory handedness and mechanical data are frozen for this article.
    const factory=defaultConfig(i)
    return {...i,config:{...factory,hand:'left',variant:'3way',spacing:125,pumpLength:180,servo:true,
      insulation:c.insulation,manualPorts:true}}
  }
  let size=[...rawSize] as Vec
  if(c.family==='headers'&&c.variant!=='separator')size[0]=Math.max(size[0],(c.circuits-1)*c.spacing+80)
  if(c.family==='group')size[0]=Math.max(size[0],c.spacing+62)
  if(c.family==='exchanger')size[2]=Math.max(size[2],Math.min(350,Math.round(c.plates*2.15+18)))
  const base=connectors(c,size,i)
  const original=normalizeEquipment(i)
  // Preserve the manufacturer's identity only when the incoming record has a source and the user keeps its geometry.
  const selectedPorts=c.manualPorts?original.ports:base.ports.map(p=>{
    const matched=original.ports.find(o=>o.id===p.id)
    const old=matched&&unconfirmInstanceSurvey(matched)
    return old?{...old,...p,type:c.family==='valve'?p.type:old.type??p.type}:p
  })
  return {...i,verified:false,size,shape:base.shape,config:structuredClone(c),ports:selectedPorts,paths:c.manualPorts?original.paths:base.paths}
}
export function withSizeProfile(item:Item,profileId:string):Item {
  const profile=item.sizeProfiles?.find(p=>p.id===profileId)
  return profile?{...resizeEquipmentBody(item,profile.size),activeSizeProfile:profile.id}:item
}
export function resizeEquipmentBody(item:Item,size:Vec):Item {
  const ports=item.ports.map(port=>{
    if(!port.bodyFace)return port
    const axis=port.bodyFace==='front'?2:0, sign=port.bodyFace==='left'?-1:1
    const at=[...port.at] as Vec
    at[axis]+=sign*(size[axis]-item.size[axis])/2
    return at[axis]===port.at[axis]?port:{...unconfirmInstanceSurvey(port,['position']),at}
  })
  return {...item,ports,size:[...size],verified:false,activeSizeProfile:undefined,zones:item.zones?.map(zone=>zone.id==='anode-access'&&item.sku==='108161'
    ?{...zone,size:[size[0],zone.size[1],size[2]],at:[zone.at[0],size[1],zone.at[2]]}:zone)}
}
function portName(s:string){return s.toLowerCase().replace(/ё/g,'е').replace(/[^а-яa-z0-9]/g,'')}
export type ReplacementRow={pipe:string;edge:'start'|'end';from:string;to?:string;next?:Anchor;status:'kept'|'adapter'|'reroute'|'lost'}
export function previewReplacement(p:Project,unit:Unit,next:Item):ReplacementRow[]{
  const used=new Set<number>()
  return pipeConnections(p,unit.id).map(link=>{
    const old=link.port
    const sorted=next.ports
    let index=old?.id&&!old.id.startsWith('port-')?sorted.findIndex(a=>a.id===old.id):-1
    if(index<0&&old){
      const candidates=sorted.map((pin,j)=>({pin,j})).filter(({pin,j})=>portName(pin.name)===portName(old.name)&&!used.has(j))
      if(candidates.length===1)index=candidates[0].j
    }
    if(index<0&&old?.service){
      const options=sorted.map((a,j)=>({a,j})).filter(q=>q.a.service===old.service&&!used.has(q.j))
      if(options.length===1)index=options[0].j
    }
    if(index<0&&old&&next.id===unit.item.id)index=sorted.findIndex(a=>a.id===old.id)
    if(index>=0&&used.has(index))index=-1
    if(index>=0&&sorted[index].function==='service'&&old?.function!=='service')index=-1
    if(index<0||!old)return {pipe:link.pipe.id,edge:link.edge,from:old?.name??'Патрубок',status:'lost'}
    used.add(index)
    const a=sorted[index],matched=anchorFor({...unit,item:next},index)
    const changed=old.at.some((v,i)=>Math.abs(v-a.at[i])>.01)||old.direction.some((v,i)=>Math.abs(v-a.direction[i])>.01)
    const incompatible=old.diameter!==a.diameter||old.type!==a.type||old.thread!==a.thread||old.threadStandard!==a.threadStandard||old.system!==a.system||old.connectionSystem!==a.connectionSystem||old.dn!==a.dn||old.status!==a.status||old.flow!==a.flow||old.service!==a.service||old.insertion!==a.insertion||old.function!==a.function||old.threadOutside!==a.threadOutside||old.bore!==a.bore||JSON.stringify(old.adapterIds)!==JSON.stringify(a.adapterIds)
    return {pipe:link.pipe.id,edge:link.edge,from:old.name,to:a.name,next:matched,status:incompatible?'adapter':changed?'reroute':'kept'}
  })
}
export function setEquipment(p:Project,unitId:string,n:Item,rows:ReplacementRow[]){
  const u=p.units.find(u=>u.id===unitId)
  if(!u)return
  for(const r of rows){
    const l=p.pipes.find(l=>l.id===r.pipe)
    if(!l)continue
    if(r.next)l[r.edge]=r.next
    else detachPipeEnd(p,l,r.edge)
  }
  u.item={...normalizeEquipment(n),revision:(u.item.revision??0)+1}
}
export const zoneNames=['Доступ к фильтру','Демонтаж насоса','Откручивание американки','Открытие крышки','Замена УФ-лампы','Загрузка соли','Доступ к крану','Снятие теплоизоляции','Пресс-инструмент']
export const defaultZone=(i:Item,label:string):ServiceZone=>({id:uid(),label,size:[i.size[0],i.size[1],350],at:[0,0,i.size[2]/2+175],kind:label==='Пресс-инструмент'?'tool':'service'})
export function fromCatalogue(id:string){return catalog.find(i=>i.id===id)}
