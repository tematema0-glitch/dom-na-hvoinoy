import { type Item, type Pipe, type Unit, type Vec, anchorFor, makeSmartPipe, makeUnit, newProject, port, portAt, segmentDiameter, uid, universalPress } from './model'
import { commitConfig, defaultConfig } from './equipment'
type End=[Unit,number]
export function professionalDemo(){
  const p=newProject('Котельная · Загородный дом 2.0')
  p.demoVersion=2
  p.comment='Демонстрационная компоновка. Универсальные габариты и цены используются для примера. Монтажные размеры уточняются по документации выбранной пресс-системы.'
  p.room.openings=[
    {id:uid(),type:'Окно',wall:0,offset:3030,width:760,height:530,sill:1960},
    {id:uid(),type:'Дверь',wall:2,offset:1220,width:900,height:2050,sill:0,swing:'Внутрь, влево'},
  ]
  const place=(id:string,at:Vec,custom?:(i:Item)=>Item,angle=0)=>{
    const u=makeUnit(id,at,angle)
    if(custom)u.item=custom(u.item)
    u.item.ports=u.item.ports.map((q,i)=>({...q,status:'reserve',id:q.id??'port-'+i}))
    p.units.push(u);return u
  }
  const param=(i:Item,changes:Partial<ReturnType<typeof defaultConfig>>,size=i.size)=>commitConfig(i,{...defaultConfig(i),...changes},size)
  const boiler=place('boiler',[835,1730,245])
  const electric=place('electric',[1500,1810,218],i=>({...i,ports:[
    {...port('Подача',[-90,0,24],22,[0,-1,0],'Резьба наружная'),id:'feed'},
    {...port('Обратка',[90,0,24],22,[0,-1,0],'Резьба наружная'),id:'return'},
    ]}))
  const tank=place('tank',[445,0,665],i=>param(i,{diameter:28,secondaryDiameter:22,volume:150,connection:'side'}))
  const sep=place('separator',[1800,840,222],i=>param(i,{diameter:28,secondaryDiameter:28}))
  const header=place('manifold',[2585,780,222],i=>param(i,{diameter:28,secondaryDiameter:22,circuits:3,spacing:232,connection:'top'}))
  const g1=place('group',[2404,1280,222],i=>param(i,{diameter:22,secondaryDiameter:22,hand:'left',variant:'straight',spacing:102}))
  const g2=place('mixgroup',[2636,1280,222],i=>param(i,{diameter:22,secondaryDiameter:22,hand:'left',variant:'3way',servo:true,spacing:102}))
  const g3=place('group',[2868,1280,222],i=>param(i,{diameter:22,secondaryDiameter:22,hand:'left',variant:'straight',spacing:102}))
  const exp=place('expansion',[1360,780,210],i=>param(i,{volume:18,diameter:18,connection:'bottom',mount:'wall'}))
  place('hydro',[865,0,1310],i=>param(i,{volume:50,diameter:28,connection:'side'}))
  const column=place('soft',[3380,0,645],i=>param(i,{diameter:22,secondaryDiameter:22}))
  const salt=place('salt',[3790,0,675])
  const filter=place('bb20',[3525,1150,232],i=>param(i,{diameter:22,secondaryDiameter:22}))
  place('uv',[3140,340,725])
  const hot=place('entry-1',[240,2200,55])
  const cold=place('entry-0',[3840,1655.55,55])
  const supply=place('entry-3',[2353,2260,55])
  const back=place('entry-4',[2919,2080,55])
  place('entry-6',[1135,2390,55])
  place('entry-9',[365,1840,50])
  place('entry-7',[903,2520,55])
  place('entry-5',[3915,95,1020])
  const point=(e:End)=>portAt(e[0],e[0].item.ports[e[1]])
  function route(name:string,a:End,b:End,layer:string,d:number,way:Vec[]){
    const r=makeSmartPipe(layer,d)
    r.label=name;r.price=430;r.points=[point(a),...way,point(b)];r.diameters=r.points.slice(1).map(()=>d);r.nodeIds=r.points.map(()=>uid())
    r.start=anchorFor(...a);r.end=anchorFor(...b)
    a[0].item.ports[a[1]].status='active';b[0].item.ports[b[1]].status='active'
    p.pipes.push(r);return r
  }
  const sp=point([sep,0]),rt=point([sep,1]),bd=point([boiler,0]),br=point([boiler,4])
  const main=route('Подача от котла',[boiler,0],[sep,0],'supply',28,[
    [bd[0],1510,bd[2]],[bd[0],1510,438],[1550,1510,438],[1550,sp[1],438],[1550,sp[1],sp[2]],
  ])
  route('Обратка котла',[boiler,4],[sep,1],'return',28,[
    [br[0],1350,br[2]],[br[0],1350,570],[1595,1350,570],[1595,rt[1],570],[1595,rt[1],rt[2]],
  ])
  const pt=point([tank,0])
  const tee=makeSmartPipe('supply',22)
  tee.label='Змеевик бойлера';tee.points=[[1180,1510,438],[1180,pt[1],438],[1180,pt[1],pt[2]],pt]
  tee.diameters=[22,22,22];tee.nodeIds=tee.points.map(()=>uid());tee.end=anchorFor(tank,0)
  tee.branchStart={pipe:main.id,segment:2,fraction:(1180-bd[0])/(1550-bd[0])}
  tank.item.ports[0].status='active';p.pipes.push(tee)
  const se=point([sep,2]), he=point([header,0])
  route('Подача коллектора',[sep,2],[header,0],'supply',28,[
    [2080,se[1],se[2]],[2080,he[1],he[2]],
  ])
  const hr=point([header,1]),sr=point([sep,3])
  route('Обратка коллектора',[header,1],[sep,3],'return',28,[
    [3120,hr[1],hr[2]],[3120,hr[1],440],[3120,650,440],[1995,650,440],[1995,sr[1],440],[1995,sr[1],sr[2]],
  ])
  for(const [i,g] of [g1,g2,g3].entries()){
    const endPin=2+i*2
    route('Контур '+(i+1)+' · подача',[header,endPin],[g,0],'supply',22,[])
  }
  const s1=point([g1,2]),s2=point([supply,0])
  route('Подача в дом',[g1,2],[supply,0],'supply',22,[
    [s1[0],s2[1],s1[2]],
  ])
  const r1=point([g3,3]),r2=point([back,0])
  route('Обратка из дома',[g3,3],[back,0],'return',22,[
    [r1[0],r2[1],r1[2]],
  ])
  const f=point([filter,1]),ce=point([cold,0])
  route('Водопроводный ввод',[filter,1],[cold,0],'cold',22,[
    [ce[0],f[1],f[2]],
  ])
  const cu=point([column,1]),inlet=point([filter,0])
  route('Фильтр и колонна',[filter,0],[column,1],'cold',22,[
    [3250,inlet[1],inlet[2]],[3250,inlet[1],435],[3250,cu[1],435],[3730,cu[1],435],[3730,cu[1],cu[2]],
  ])
  void [electric,exp,salt,hot]
  return p
}
