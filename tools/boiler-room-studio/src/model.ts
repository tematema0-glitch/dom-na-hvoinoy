import { convexHull, unitLocalPoint, unitOrientation, unitPoint, rotated, type Orientation } from './orientation'
import { ceilingAt } from './roomShape'
import type { House } from './house'
export type Vec = [number, number, number]
export type Point = [number, number]
export type Evidence = {
  grade:'A'|'B'|'C'|'D'|'Unknown'; label:string; document?:string; url?:string;
  page?:string; article?:string; revision?:string; checked?:string; note?:string; source?:'instance-survey';
}
export type SizeProfile = {id:string; name:string; size:Vec; evidence:Evidence}
export type Port = {
  id?:string; name:string; at:Vec; diameter:number; direction:Vec; type?:string;
  flow?:'in'|'out'|'both'; adapterIds?:string[]; connectionSystem?:string;
  dn?:number; system?:string; service?:string; thread?:string; insertion?:number;
  rotation?:number; projection?:number; threadStandard?:string; status?:'active'|'reserve'|'unused'
  threadOutside?:number; bore?:number; medium?:string; function?:'pipe'|'service';
  recess?:{length:number;radius:number};
  bodyFace?:'left'|'right'|'front';
  seal?:'flat';
  evidence?:Partial<Record<'position'|'direction'|'projection'|'thread'|'diameters',Evidence>>;
}
export type ServiceZone={id:string;label:string;size:Vec;at:Vec;kind:'service'|'tool'}
export type EquipmentConfig = {
  family:string; volume:number; orientation:'vertical'|'horizontal'; mount:'wall'|'floor';
  hand:'left'|'right'; variant:string; servo:boolean; insulation:boolean; spacing:number;
  pumpLength:number; diameter:number; secondaryDiameter:number; circuits:number; plates:number;
  coils:number; recirculation:boolean; connection:'top'|'bottom'|'side'; valve:string; manualPorts?:boolean
}
export type MountingReference={
  id:string;name:string;x?:number;z?:number;spacing?:number;connection:string;source:string
}
export type Item = {
  id: string; name: string; group: string; shape: string; size: Vec; color: string; price: number;
  ports: Port[]; maker?: string; model?: string; sku?: string; url?: string; image?: string;
  asset?: string; assetTransform?:{scale:Vec;at:Vec;yaw:number}; material?: string; clearance?: number; verified?: boolean;
  config?:EquipmentConfig; paths?:{id:string;name:string;ports:string[]}[];
  zones?:ServiceZone[]; mountingReferences?:MountingReference[]; revision?:number; drawing?:string; accessory?:Item[]; purchase?:'assembly'|'components';
  sizeProfiles?:SizeProfile[]; activeSizeProfile?:string; evidence?:Evidence[];
}
export type Unit = { id: string; item: Item; at: Vec; angle: number; orientation?:Orientation; locked?: boolean; axisLocks?:[boolean,boolean,boolean]; teeSpin?:number; name?: string; groupId?:string; wallLock?:{wall:number;gap:number} }
export type Layer = { id: string; name: string; color: string; visible: boolean; locked?: boolean }
export type Anchor = { unit: string; port: number; portId?:string }
export type PipeLink = { pipe: string; segment: number; fraction: number }
export type FittingKind = 'elbow90'|'elbow45'|'tee'|'reducer'|'coupler'|'thread'|'union'|'cap'
export type FittingSpec = {
  id:string; kind:FittingKind; system:string; diameters:number[]; faces:number[]; insertions:number[];
  maker?:string; sku?:string; source?:string; price?:number; clearance?:number; minStraight?:number; tool?:string; ends?:string[]; nominal?:string
}
export type InlinePart = {
  id:string; segment:number; fraction:number; item:Item; length:number; reversed?:boolean;
  spin?:number; tap?:boolean; source?:string; insertion?:number;
}
export type FittingEdit = {spec?:string; skip?:boolean; kind?:FittingKind}
export type Pipe = {
  id: string; name: string; layer: string; points: Vec[]; start?: Anchor; end?: Anchor; branchStart?: PipeLink; branchEnd?: PipeLink; diameter: number; dn: number;
  material: string; maker: string; series: string; color: string; insulation: number; price: number; joint: string; fittings: string; connectors?: boolean;
  smart?:boolean; sketch?:true; manual?:true; system?:string; diameters?:number[]; nodeIds?:string[]; inline?:InlinePart[]; ends?:['none'|'cap'|'union','none'|'cap'|'union'];
  parallel?:{parent:string;start:number;end:number;distance:number;direction:Vec;whole?:boolean;nodes?:string[]};
  wallThickness?:number; wallSource?:string;
  fittingsAt?:Record<string,FittingEdit>; flow?:'forward'|'reverse'; label?:string;
}
export type Opening = { id: string; type: string; wall: number; offset: number; width: number; sill: number; height: number; swing?: string }
export type Partition = { id: string; from: Point; to: Point; thickness: number; kind?:'column'|'beam'|'step'; bottom?:number; height?:number }
export type Room = {
  roof?:import('./roomShape').Roof;
  width: number; depth: number; height: number; thickness: number; outline?: Point[];
  openings: Opening[]; partitions: Partition[]; finish?:number; plan?: { data: string; width: number; depth: number; x: number; z: number; opacity: number };
}
export type Extra = { id: string; name: string; unit: string; qty: number; price: number; category: string }
export type Price = { cost?: number; markup?: number; discount?: number; supplier?:string; url?:string }
export type Note = { reference?:{scale:number;origin:Point}; id: string; view: string; text: string; x: number; y: number; x2?: number; y2?: number }
export type PipeMount={id:string; pipe:string; step:number; offset:number; item:Item; segments?:number[]}
export type Penetration={id:string; at:Vec; direction:Vec; diameter:number; length:number; name:string}
export const schemeVersion=3
export type DimensionSurface = {kind:'floor'|'ceiling'} | {kind:'wall';wall:number;fraction:number;side:number}
export type DimensionPipe = PipeLink & {nodes?:[string,string]; radial?:Vec}
export type DimensionRef = {point:Vec;unit?:string;portId?:string;local?:Vec;surface?:DimensionSurface;pipe?:DimensionPipe}
export type ModelDimension={id:string;a:DimensionRef;b:DimensionRef;label:string;axis?:0|1|2;lineOffset?:Vec;labelOffset?:number;labelShift?:Vec;guide?:boolean;hidden?:boolean;locked?:boolean}
export type Project = {
  drawing?:{paper?:'A1'|'A2'|'A3'|'A4';scale?:number;sheet?:string;sectionAngle?:number;sectionOffset?:number}
  stockSettings?:Record<string,{length:number;count:number;scraps:string;kerf:number;reserve:number;percent:number}>
  cad?:{revision:1;view?:import('./scene').View;wall?:number;step?:number;options?:import('./geometry').SceneOptions;camera?:unknown}
  id: string; name: string; room: Room; units: Unit[]; pipes: Pipe[]; layers: Layer[]; extras: Extra[];
  prices: Record<string, Price>; reserve: number; notes: Note[]; comment: string; created?:number; updated: number;
  press?:{diameters:number[]; parts:FittingSpec[]; systems?:string[]}; scheme?:Record<string,Point>; demoVersion?:number;
  schemaVersion?:number; house?:House; dimensions?:ModelDimension[]; mounts?:PipeMount[]; penetrations?:Penetration[];

}
export const uid = () => crypto.randomUUID()
export const round = (n: number) => Math.round(n * 100) / 100
export const distance = (a: Vec, b: Vec) => Math.hypot(b[0]-a[0], b[1]-a[1], b[2]-a[2])
export const lerp = (a: Vec, b: Vec, t: number): Vec => a.map((n, i) => n+(b[i]-n)*t) as Vec
export const fmt = (v: number) => new Intl.NumberFormat('ru-RU', {maximumFractionDigits: 2}).format(v)
export const money = (v: number) => fmt(v)+' ₽'
export const pName = (u: Unit) => u.name || u.item.name
type RoomHit={kind:'floor'|'ceiling'}|{kind:'wall';wall:number}

function wallBasis(room:Room,index:number){
  const vertices=outline(room),a=vertices[index],b=vertices[(index+1)%vertices.length]
  if(!a||!b)return
  const dx=b[0]-a[0],dz=b[1]-a[1],length=Math.hypot(dx,dz)
  if(length<.01)return
  return {a,tx:dx/length,tz:dz/length,length}
}

function pipeRadial(a:Vec,b:Vec,direction:Vec){
  const size=distance(a,b)
  if(size<1e-6)return
  const tangent=b.map((v,i)=>(v-a[i])/size) as Vec
  const cross=(v:Vec,w:Vec):Vec=>[v[1]*w[2]-v[2]*w[1],v[2]*w[0]-v[0]*w[2],v[0]*w[1]-v[1]*w[0]]
  const norm=(v:Vec)=>v.map(n=>n/(Math.hypot(...v)||1)) as Vec
  // A stored surface direction remains normal to the current pipe axis.
  const first=norm(cross(Math.abs(tangent[1])<.95?[0,1,0]:[1,0,0],tangent))
  const second=cross(tangent,first)
  return norm(first.map((n,i)=>n*direction[0]+second[i]*direction[1]) as Vec)
}

export function dimensionReference(
  p:Project,point:Vec,object?:string,anchor?:Anchor,branch?:PipeLink,surface?:RoomHit
):DimensionRef{
  const match=anchored(p,anchor)
  const u=match?.u??p.units.find(q=>q.id===object)
  if(u){
    return {point,unit:u.id,portId:match?.pin.id,local:unitLocalPoint(u,point)}
  }
  const link=linkedPoint(p,branch)
  if(branch&&link){
    const ids=matchingNodeIds(link.parent)
    const offset=point.map((v,i)=>v-link.at[i]) as Vec
    const n=pipeRadial(link.a,link.b,[1,0,0]),v=pipeRadial(link.a,link.b,[0,1,0])
    const dot=(a:Vec,b:Vec)=>a.reduce((sum,x,i)=>sum+x*b[i],0)
    const radial:Vec|undefined=n&&v&&Math.hypot(...offset)>.01?[dot(n,offset),dot(v,offset),0]:undefined
    return {point,pipe:{...branch,nodes:link.parent.nodeIds?[ids[branch.segment],ids[branch.segment+1]]:undefined,radial}}
  }
  if(surface?.kind==='wall'){
    const wall=wallBasis(p.room,surface.wall)
    if(wall){
      const x=point[0]-wall.a[0],z=point[2]-wall.a[1]
      return {point,surface:{...surface,fraction:(x*wall.tx+z*wall.tz)/wall.length,side:-x*wall.tz+z*wall.tx}}
    }
  }else if(surface)return {point,surface}
  return {point}
}

/** Convert a saved, possibly reversed node pair to the current segment. */
export function dimensionPipeLink(line:Pipe,ref:DimensionPipe):PipeLink|undefined{
  let {segment,fraction}=ref
  if(ref.nodes){
    const [a,b]=ref.nodes,ids=matchingNodeIds(line)
    segment=ids.findIndex((id,i)=>id===a&&ids[i+1]===b)
    if(segment<0){
      segment=ids.findIndex((id,i)=>id===b&&ids[i+1]===a)
      if(segment<0)return
      fraction=1-fraction
    }
  }
  if(!Number.isInteger(segment)||segment<0||segment>=line.points.length-1||!Number.isFinite(fraction))return
  return {pipe:line.id,segment,fraction}
}

export function resolveDimensionPoint(p:Project,r:DimensionRef):Vec|undefined{
  if(r.unit){
    const u=p.units.find(q=>q.id===r.unit),a=u?.item.ports.find(q=>r.portId&&q.id===r.portId)
    if(u&&a)return portAt(u,a)
    if(u&&r.local&&!r.portId)return portAt(u,{at:r.local,name:'',diameter:0,direction:[0,1,0]})
    return
  }
  if(r.pipe){
    const {pipe,radial}=r.pipe
    const line=p.pipes.find(l=>l.id===pipe)
    const current=line&&dimensionPipeLink(line,r.pipe)
    const link=current&&linkedPoint(p,current)
    if(!line||!current||!link)return
    if(!radial)return link.at
    const direction=pipeRadial(link.a,link.b,radial)
    const radius=segmentDiameter(line,current.segment)/2
    return direction?link.at.map((x,i)=>x+direction[i]*radius) as Vec:undefined
  }
  if(r.surface?.kind==='wall'){
    const f=r.surface,wall=wallBasis(p.room,f.wall)
    if(!wall)return
    return [wall.a[0]+wall.tx*f.fraction*wall.length-wall.tz*f.side,r.point[1],
      wall.a[1]+wall.tz*f.fraction*wall.length+wall.tx*f.side]
  }
  if(r.surface?.kind==='floor')return [r.point[0],0,r.point[2]]
  if(r.surface?.kind==='ceiling')return [r.point[0],ceilingAt(p.room,r.point[0],r.point[2]),r.point[2]]
  return r.point
}

export function dimensionPoint(p:Project,r:DimensionRef):Vec{
  return resolveDimensionPoint(p,r)??r.point
}

export const port = (name: string, at: Vec, diameter = 25, direction: Vec = [0,-1,0], type = 'Резьба'): Port => ({ name, at, diameter, direction, type })
export const catalog: Item[] = []
function item(id: string, name: string, group: string, shape: string, size: Vec, color: string, price: number, ports?: Port[]) {
  const [w,h,d] = size
  const pins=ports??[port('Вход',[-w/2,h/2,0],25,[-1,0,0]),port('Выход',[w/2,h/2,0],25,[1,0,0])]
  catalog.push({id,name,group,shape,size,color,price,ports:pins.map((p,i)=>({...p,id:p.id??'port-'+i})), maker:'Универсальная модель', clearance:group==='Котельное оборудование'?450:undefined})
}
const heat = 'Котельное оборудование', hot = 'Горячее водоснабжение', rad = 'Отопление', water = 'Водоподготовка', valve = 'Арматура', mount = 'Крепёж', fit = 'Фитинги'
item('boiler','Настенный газовый котёл',heat,'boiler',[460,695,330],'#edf0ef',58500,[
  port('Подача отопления',[-155,0,22]),port('Горячая вода',[-80,0,22],20),port('Газ',[0,0,22],20),port('Холодная вода',[80,0,22],20),port('Обратка отопления',[155,0,22])
])
item('floor-boiler','Напольный газовый котёл',heat,'boiler',[550,850,650],'#e0e6e8',68000)
item('electric','Электрический котёл',heat,'boiler',[385,655,250],'#dce7e9',36000)
item('solid','Твердотопливный котёл',heat,'boiler',[630,1200,740],'#58646b',93000)
item('heatpump','Тепловой насос',heat,'machine',[850,900,480],'#d6dcdf',188000)
item('cascade','Каскад котлов',heat,'cascade',[1050,720,350],'#edf0ef',127000)
item('buffer','Буферная ёмкость',heat,'tank',[650,1650,650],'#67717b',65000)
item('tank','Бойлер косвенного нагрева',hot,'tank',[560,1430,560],'#dde4e8',44500,[
  port('Змеевик · подача',[280,970,0],25,[1,0,0]),port('Змеевик · обратка',[280,630,0],25,[1,0,0]),
  port('Горячая вода',[0,1430,0],20,[0,1,0]), port('Холодная вода',[280,270,0],20,[1,0,0])
])
item('heater','Накопительный водонагреватель',hot,'tank',[470,910,470],'#edf1f4',17700)
item('recirc','Насос рециркуляции',hot,'pump',[180,185,155],'#a73531',8500)
item('thermo','Термостатический смеситель',hot,'valve',[138,110,85],'#b59459',3200)
item('separator','Гидравлический разделитель',rad,'separator',[215,540,133],'#272d34',10500,[
  port('Подача вход',[-107.5,425,0],25,[-1,0,0]),port('Обратка выход',[-107.5,105,0],25,[-1,0,0]),
  port('Подача выход',[107.5,425,0],25,[1,0,0]),port('Обратка вход',[107.5,105,0],25,[1,0,0])
])
item('manifold','Распределительный коллектор',rad,'manifold',[800,185,135],'#55626c',9700,[
  port('Подача',[-400,90,0],25,[-1,0,0]),port('Обратка',[400,90,0],25,[1,0,0]),
  port('Контур 1',[-235,185,0],25,[0,1,0]),port('Контур 2',[0,185,0],25,[0,1,0]),port('Контур 3',[235,185,0],25,[0,1,0])
])
item('group','Прямая насосная группа',rad,'group',[190,438,155],'#232d35',18500,[
  port('Подача вход',[-51,0,0]),port('Обратка выход',[51,0,0]),port('Подача выход',[-51,438,0],25,[0,1,0]),port('Обратка вход',[51,438,0],25,[0,1,0])
])
item('mixgroup','Смесительная насосная группа',rad,'group',[210,460,165],'#262c32',22000)
item('pump','Циркуляционный насос',rad,'pump',[190,190,165],'#be3630',9750)
item('expansion','Расширительный бак',rad,'tank',[370,415,370],'#b42e33',6970,[port('Вход',[0,0,0])])
item('floor-manifold','Коллектор тёплого пола',rad,'manifold',[780,260,125],'#bbc4c4',12400)
item('safety','Группа безопасности',rad,'gauge',[170,130,75],'#b29768',1900)
item('air','Автоматический воздухоотводчик',rad,'filter',[53,98,53],'#b6995d',1100,[port('Вход',[0,0,0],15)])
item('exchanger','Пластинчатый теплообменник',rad,'machine',[250,315,130],'#9aa8b2',11000)
item('hydro','Гидроаккумулятор',water,'tank',[440,800,440],'#2960a2',11500)
item('booster','Станция повышения давления',water,'machine',[470,435,355],'#3d6578',25000)
item('filter','Механический фильтр',water,'filter',[150,265,140],'#476780',2900)
item('bb10','Корпус Big Blue 10',water,'filter',[190,340,180],'#3265aa',4800)
item('bb20','Корпус Big Blue 20',water,'filter',[190,605,180],'#2c65ae',5650,[
  port('Вход',[-95,555,0],25,[-1,0,0]),port('Выход',[95,555,0],25,[1,0,0])
])
for (const [id,name,color] of [
  ['aeration','Колонна аэрации','#33475e'],['iron','Колонна обезжелезивания','#385b83'],['soft','Колонна умягчения','#395d87']
]) item(id,name,water,'column',[320,1310,320],color,24200,[port('Вход',[-135,1280,0],25,[-1,0,0]),port('Выход',[135,1280,0],25,[1,0,0])])
item('salt','Солевой бак',water,'tank',[370,780,370],'#b5c1cb',6500)
item('control','Управляющий клапан',water,'valve',[170,145,140],'#444d56',11800)
item('uv','УФ-стерилизатор',water,'separator',[155,530,100],'#a1aeb5',15800)
item('compressor','Компрессор',water,'machine',[400,310,230],'#42506a',13300)
item('dose','Система дозирования',water,'pump',[190,220,130],'#415a72',14600)
item('leak','Система защиты от протечек',water,'machine',[165,125,80],'#eef2ee',8500)
for (const [id,name,shape] of [
  ['ball','Шаровой кран','valve'],['check','Обратный клапан','valve'],['reducer','Редуктор давления','gauge'],
  ['strainer','Грязевик','filter'],['threeway','Трёхходовой клапан','valve'],['balance','Балансировочный клапан','valve'],
  ['gauge','Манометр','gauge'],['thermometer','Термометр','gauge'],['drain','Сливной кран','valve'],['meter','Счётчик воды','gauge']
]) item(id,name,valve,shape,[105,100,75],'#b89b66',1300)
for (const [id,name,size] of [
  ['rail','Монтажная шина',[500,45,30]],['bracket','Кронштейн',[65,130,165]],['clamp','Хомут',[60,42,45]],['stud','Шпилька',[18,160,18]],
  ['support','Опора',[85,115,85]],['fastener','Крепёж',[30,50,30]],['insulation','Теплоизоляция',[80,150,80]],['cable','Кабельный канал',[500,40,35]]
] as [string,string,Vec][]) item(id,name,mount,id==='clamp'?'valve':'mount',size,'#aeb9c3',130,[])
export const fittingNames = ['Угол 90°','Угол 45°','Тройник','Крестовина','Муфта','Переходник','Американка','Ниппель','Сгон','Футорка','Заглушка','Пресс-фитинг','Резьбовое соединение','Разъёмное соединение','Фланец','Обвод']
fittingNames.forEach((name,i) => {
  const ports = [port('Вход',[-45,30,0],25,[-1,0,0])]
  if (i===0 || i===1) ports.push(port('Выход',[i===1?32:0,i===1?64:75,0],25,i===1?[0.707,0.707,0]:[0,1,0]))
  else if (i!==10) ports.push(port('Выход',[45,30,0],i===5?20:25,[1,0,0]))
  if ([2,3].includes(i)) ports.push(port('Ответвление',[0,75,0],25,[0,1,0]))
  if (i===3) ports.push(port('Ответвление',[0,0,0]))
  item('fit-'+i,name,fit,'fitting',[90,75,65],'#aeb6b8',280,ports)
})
export const entryNames = ['Холодная вода','Горячая вода','Рециркуляция ГВС','Подача отопления','Обратка отопления','Канализация','Газ','Дымоход','Вентиляция','Электрический щит','Розетка','Кабельный вывод']
entryNames.forEach((name,i)=>item('entry-'+i,name,'Инженерные вводы',i>=9?'electrical':'entry',[90,90,60],['#4795d5','#ed9650','#935fc4','#d94740','#235fae','#798696','#dfbb35'][i%7],0,[port(name,[0,45,30],i===5?110:i===7?100:25,[0,0,1])]))
export const categories = [heat,hot,rad,water,valve,mount,fit,'Инженерные вводы','Моя библиотека']
export const manufacturers = ['BAXI','Vaillant','Protherm','Viessmann','Bosch','STOUT','VALTEC','FAR','Grundfos','Wilo','DAB','Flamco','Reflex']
export const materials = ['Полипропилен','Армированный полипропилен','Медь','Нержавеющая сталь','Углеродистая сталь','Оцинкованная сталь','Металлопластик','PEX','PEX-a','PEX-b','PEX-c','PE-RT','Полиэтилен','ПНД','Гофрированная нержавеющая сталь','Канализационная труба']
export const layers: Layer[] = [
  {id:'supply',name:'Подача отопления',color:'#ec5b49',visible:true},{id:'return',name:'Обратка отопления',color:'#316ac2',visible:true},
  {id:'cold',name:'Холодная вода',color:'#55b5e9',visible:true},{id:'hot',name:'Горячая вода',color:'#e89546',visible:true},
  {id:'circ',name:'Рециркуляция',color:'#a472d4',visible:true},{id:'gas',name:'Газ',color:'#e8bc36',visible:true},
  {id:'sewer',name:'Канализация',color:'#858c98',visible:true},{id:'drain',name:'Дренаж',color:'#56a578',visible:true}
]
export function newProject(name = 'Новая котельная'): Project {
  const now=Date.now()
  return {id:uid(),name,created:now,room:{width:4000,depth:3000,height:2700,thickness:160,openings:[],partitions:[]},
    units:[],pipes:[],layers:structuredClone(layers),extras:[],prices:{},reserve:0,notes:[],comment:'',updated:now,schemaVersion:schemeVersion}
}
export function makeUnit(id:string,at:Vec,angle=0): Unit {
  return {id:uid(),item:structuredClone(catalog.find(each=>each.id===id)!),at,angle}
}
export function makePipe(layer='supply'): Pipe {
  return {id:uid(),name:'Трубопровод',layer,points:[],diameter:25,dn:20,material:'Нержавеющая сталь',
    maker:'',series:'',color:'#9faeb9',insulation:0,price:430,joint:'Пресс',fittings:'auto'}
}
export const stainlessDiameters=[15,18,22,28,35,42,54,76.1,88.9,108]
export const universalPress='Универсальная нержавеющая система'
export function makeSmartPipe(layer='supply',diameter=28,system=universalPress):Pipe {
  return {...makePipe(layer),diameter,dn:0,smart:true,system,diameters:[],nodeIds:[],color:'#bac4ca',price:0}
}
export const sketchPipeLabel='Эскизная прокладка'
export const sketchPipeColor='#8651bc'
export function makeSketchPipe(layer='supply'):Pipe{
  return {...makeSmartPipe(layer,20),name:sketchPipeLabel,sketch:true,smart:false,system:undefined,price:0,connectors:false,fittings:'none'}
}
export const matchingNodeIds=(pipe:Pipe)=>pipe.points.map((_,i)=>pipe.nodeIds?.[i]??'legacy-'+i)
export const fittingNodeKey=(pipe:Pipe,i:number)=>'node:'+(pipe.nodeIds?.[i]??i)
export const segmentDiameter=(pipe:Pipe,i:number)=>pipe.diameters?.[i]??pipe.diameter
export const pressSystem=(pipe:Pipe)=>pipe.system??(pipe.smart?universalPress:pipe.series||universalPress)
export function diametersFor(p:Project){
  const list=p.press?.diameters?.filter(n=>Number.isFinite(n)&&n>0&&n<=200)??stainlessDiameters
  return list.length?[...new Set(list)].sort((a,b)=>a-b):stainlessDiameters
}
export function portVector(u:Unit,p:Port):Vec {
  const v=rotated(p.direction,unitOrientation(u))
  const l=Math.hypot(...v)
  return l?v.map(n=>n/l) as Vec:[0,0,0]
}
export function outline(r:Room): Point[] {
  return r.outline?.length ? r.outline : [[0,0],[r.width,0],[r.width,r.depth],[0,r.depth]]
}
export function portAt(u:Unit,p:Port): Vec {
  return unitPoint(u,p.at)
}
export function anchored(p:Project,a:Anchor|undefined) {
  if(!a) return
  const u=p.units.find(u=>u.id===a.unit)
  const index=a.portId?u?.item.ports.findIndex(q=>q.id===a.portId):a.port
  const pin=index===undefined?undefined:u?.item.ports[index]
  return u&&pin?{at:portAt(u,pin),pin,u,index:index!}:undefined
}
export const anchorFor=(u:Unit,i:number):Anchor=>({unit:u.id,port:i,portId:u.item.ports[i]?.id})
/** Local assembly envelope of an item and explicitly modeled terminal cylinders. */
export function equipmentEnvelope(item:Item){
  const [width,height,depth]=item.size
  const lo:Vec=[-width/2,0,-depth/2],hi:Vec=[width/2,height,depth/2]
  for(const port of item.ports){
    if(!port.evidence&&port.threadOutside===undefined&&port.bore===undefined&&port.function===undefined)continue
    const length=Math.hypot(...port.direction)
    if(!length)continue
    const radius=(port.threadOutside??port.diameter)/2
    for(let i=0;i<3;i++){
      const axis=port.direction[i]/length
      const reach=radius*Math.sqrt(Math.max(0,1-axis*axis))
      const root=port.at[i]-axis*(port.projection??28)
      lo[i]=Math.min(lo[i],Math.min(port.at[i],root)-reach)
      hi[i]=Math.max(hi[i],Math.max(port.at[i],root)+reach)
    }
  }
  return hi.map((n,i)=>n-lo[i]) as Vec
}
export function normalizeEquipment(item:Item){
  if(item.ports.every(p=>!!p.id))return item
  return {...item,ports:item.ports.map((p,i)=>({...p,id:p.id??'port-'+i}))}
}
export function migrateProject(project:Project):Project{
  if(project.schemaVersion===schemeVersion&&project.units.every(u=>u.item.ports.every(p=>p.id)))return project
  const units=project.units.map(u=>({...u,item:normalizeEquipment(u.item)}))
  const links=(a:Anchor|undefined)=>{
    if(!a||a.portId)return a
    const u=units.find(x=>x.id===a.unit)
    return u&&u.item.ports[a.port]?anchorFor(u,a.port):a
  }
  return {...project,schemaVersion:schemeVersion,units,pipes:project.pipes.map(pipe=>({...pipe,start:links(pipe.start),end:links(pipe.end)}))}
}
export function linkedPoint(p:Project, link:PipeLink|undefined, visited=new Set<string>()) {
  if(!link)return
  const parent=p.pipes.find(pipe=>pipe.id===link.pipe)
  if(!parent||visited.has(parent.id))return
  const pts=pipePoints(p,parent,visited)
  const a=pts[link.segment],b=pts[link.segment+1]
  if(a&&b&&Number.isFinite(link.fraction))return {at:lerp(a,b,Math.min(1,Math.max(0,link.fraction))),a,b,parent}
}
export function pipePoints(p:Project,pipe:Pipe,visited=new Set<string>()):Vec[] {
  const next=new Set(visited).add(pipe.id)
  return pipe.points.map((pt,i) => {
    const first=i===0,last=i===pipe.points.length-1
    const a=first?pipe.start:last?pipe.end:undefined
    const linked=first?pipe.branchStart:last?pipe.branchEnd:undefined
    return anchored(p,a)?.at??linkedPoint(p,linked,next)?.at??pt
  })
}
export function endFittings(p:Project,pipe:Pipe){
  if(pipe.points.length<2||pipe.connectors===false)return []
  const ends=[{at:pipe.start,branch:pipe.branchStart,index:0,to:1},
    {at:pipe.end,branch:pipe.branchEnd,index:pipe.points.length-1,to:pipe.points.length-2}]
  return ends.flatMap(end=>{
    const target=anchored(p,end.at)
    const branch=linkedPoint(p,end.branch)
    const diameter=target?.pin.diameter??(branch?segmentDiameter(branch.parent,end.branch!.segment):undefined)
    if(!diameter||(!branch&&diameter===pipe.diameter))return []
    return [{...end,branch,diameter,name:branch?'Тройник':'Переходник'}]
  })
}
export function bends(points:Vec[]) {
  return points.flatMap((p,i)=>{
    if(i===0||i===points.length-1) return []
    const a=points[i-1], b=points[i+1], d1=distance(a,p), d2=distance(b,p)
    if(!d1||!d2) return []
    const dot=p.reduce((sum,n,j)=>sum+((n-a[j])*(b[j]-n))/(d1*d2),0)
    const angle=Math.round(Math.acos(Math.max(-1,Math.min(1,dot)))*180/Math.PI)
    return angle>1 ? [{i,angle,at:p,max:Math.min(d1,d2)*.43}] : []
  })
}
export const templateNames = [
  'Газовый котёл с бойлером косвенного нагрева','Газовый котёл с резервным электрокотлом','Отопление с гидрострелкой',
  'Тёплые полы и радиаторы','Котельная с рециркуляцией ГВС','Водоснабжение из скважины','Комплексная водоподготовка'
]
export function demo(template=0, initial=false): Project {
  const p=newProject(initial?'Котельная · Загородный дом':templateNames[template])
  p.room.openings=[
    {id:uid(),type:'Окно',wall:0,offset:2830,width:900,height:620,sill:1840},
    {id:uid(),type:'Дверь',wall:2,offset:840,width:870,height:2050,sill:0,swing:'Внутрь, вправо'},
  ]
  const add=(id:string,at:Vec,angle=0)=>{const u=makeUnit(id,at,angle);p.units.push(u);return u}
  const boiler=add('boiler',[1180,1570,250])
  const tank=add('tank',[505,55,510])
  const sep=add('separator',[1780,920,240])
  const manifold=add('manifold',[2495,720,230])
  const g1=add('group',[2260,1095,230])
  const g2=add('group',[2495,1095,230])
  const g3=add('group',[2730,1095,230])
  const filter=add('bb20',[3530,1070,245])
  const col=add('soft',[3330,40,630])
  add('salt',[3720,35,680])
  const exp=add('expansion',[1510,1380,255])
  const cold=add('entry-0',[3920,730,780],-90)
  const gas=add('entry-6',[955,810,60])
  const heatOut=add('entry-3',[2700,1790,60])
  const heatRet=add('entry-4',[2860,1660,60])
  const connect=(a:Unit,i:number,b:Unit,j:number,layer:string,mids:Vec[]=[])=>{
    const pipe=makePipe(layer)
    const pa=portAt(a,a.item.ports[i]),pb=portAt(b,b.item.ports[j])
    pipe.points=[pa,...mids,pb];pipe.start={unit:a.id,port:i};pipe.end={unit:b.id,port:j}
    pipe.diameter=a.item.ports[i].diameter;pipe.dn=pipe.diameter===25?20:15
    p.pipes.push(pipe)
  }
  connect(boiler,0,sep,0,'supply',[[1025,1335,272],[1025,1335,380],[1580,1335,380],[1580,1345,380],[1580,1345,240]])
  connect(boiler,4,sep,1,'return',[[1335,1230,272],[1335,1230,325],[1570,1230,325],[1570,1025,325],[1570,1025,240]])
  connect(boiler,1,tank,2,'hot',[[1100,1460,272],[1100,1460,480],[505,1460,480],[505,1550,480],[505,1550,510]])
  connect(boiler,2,gas,0,'gas',[[1180,1210,272],[1180,1210,175],[955,1210,175],[955,855,175]])
  connect(sep,2,manifold,0,'supply',[[2020,1345,240],[2020,810,240],[2020,810,230]])
  connect(sep,3,manifold,1,'return',[[1975,1025,240],[1975,1025,353],[2930,1025,353],[2930,810,353],[2930,810,230]])
  for(const [i,g] of [g1,g2,g3].entries()){
    const x=g.at[0]
    connect(g,0,manifold,i+2,'supply',[[x-51,945,230],[x,945,230]])
  }
  connect(g1,2,heatOut,0,'supply',[[2209,1835,230],[2209,1835,90]])
  connect(g3,3,heatRet,0,'return',[[2781,1705,230],[2860,1705,230]])
  connect(filter,1,cold,0,'cold',[[3820,1625,245],[3820,990,245],[3820,990,780],[3820,775,780]])
  connect(filter,0,col,1,'cold',[[3370,1625,245],[3370,1625,420],[3530,1625,420],[3530,1320,420],[3530,1320,630]])
  connect(exp,0,boiler,3,'cold',[[1510,1280,255],[1510,1280,275],[1260,1280,275]])
  if(template===1) add('electric',[650,1600,240])
  if(template===2) add('mixgroup',[2500,1100,620])
  if(template===3) add('floor-manifold',[1100,625,550])
  if(template===4) add('recirc',[830,1320,610])
  if(template===5) { add('booster',[1200,0,1800]);add('hydro',[650,0,1710]) }
  if(template===6) { add('iron',[3000,0,1280]);add('aeration',[3530,0,1320]);add('uv',[3050,900,230]) }
  return p
}
export function inRoom(r:Room,x:number,z:number) {
  const poly=outline(r)
  let inside=false
  for(let i=0,j=poly.length-1;i<poly.length;j=i++){
    const [a,b]=poly[i], [c,d]=poly[j]
    if ((a-x)*(d-b)===(b-z)*(c-a) && x>=Math.min(a,c) && x<=Math.max(a,c) && z>=Math.min(b,d) && z<=Math.max(b,d)) return true
    if ((b>z)!==(d>z) && x<(c-a)*(z-b)/(d-b)+a) inside=!inside
  }
  return inside
}
export function unitVertices(u:Unit,extra=0):Vec[]{
  const [w,h,d]=u.item.size
  const base:Vec[]=[[-w/2,0,-d/2],[w/2,0,-d/2],[w/2,0,d/2+extra],[-w/2,0,d/2+extra]]
  return [...base,...base.map(([x,,z]):Vec=>[x,h,z])].map(v=>unitPoint(u,v))
}
export type UnitBounds={corners:Vec[];lo:Vec;hi:Vec;vertices?:Vec[];axes?:Vec[]}
export function unitBounds(u:Unit,extra=0):UnitBounds{
  const vertices=unitVertices(u,extra)
  const lo=vertices[0].map((_,i)=>Math.min(...vertices.map(v=>v[i]))) as Vec
  const hi=vertices[0].map((_,i)=>Math.max(...vertices.map(v=>v[i]))) as Vec
  const corners=u.orientation?convexHull(vertices.map(([x,,z])=>[x,z])).map(([x,z]):Vec=>[x,lo[1],z]):vertices.slice(0,4)
  const axes:Vec[]=([ [1,0,0],[0,1,0],[0,0,1] ] as Vec[]).map(axis=>rotated(axis,unitOrientation(u)))
  return {corners,lo,hi,vertices,axes}
}
