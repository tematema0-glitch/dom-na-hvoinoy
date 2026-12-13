import { type Project, type Point, type Unit, type Vec, outline, lerp, portAt } from './model'
import { roofMesh } from './roomShape'

export type Sheet={id:string;name:string}
export type Paper='A4'|'A3'|'A2'|'A1'
export const formats:Record<Paper,Point>={A4:[297,210],A3:[420,297],A2:[594,420],A1:[841,594]}

export function sheets(p:Project):Sheet[]{
  const views:Sheet[]=[
    {id:'plan',name:'План помещения и оборудования'},
    {id:'pipes',name:'План трубопроводов'},
    {id:'front',name:'Вид спереди'},{id:'side',name:'Вид сбоку'},
    ...outline(p.room).map((_,i)=>({id:'wall-'+i,name:'Развёртка стены '+(i+1)})),
    {id:'section-x',name:'Продольный разрез А–А'},
    {id:'section-z',name:'Поперечный разрез Б–Б'},
    {id:'section',name:'Произвольный разрез В–В'},
    {id:'iso',name:'Аксонометрия оборудования'},
    {id:'iso-pipes',name:'Изометрия трубопроводов'},
  ]
  if (p.mounts?.length || p.penetrations?.length) views.push({id:'mounts',name:'Крепления и проходки'})
  for (const [prefix,name,total] of [
    ['equipment','Ведомость оборудования',p.units.length],
    ['ports','Координаты выводов',p.units.reduce((n,u)=>n+u.item.ports.length,0)]
  ] as const){
    const count=Math.ceil(total/16)
    for(let i=0;i<count;i++)views.push({id:prefix+'-'+i,name:name+(count>1?' · '+(i+1)+' / '+count:'')})
  }
  return views
}

const epsilon=.0001
export const isRegister=(sheet:Sheet)=>/^(equipment|ports)-/.test(sheet.id)
export function viewGeometry(p:Project,sheet:Sheet) {
  const {room}=p, poly=outline(room), name=sheet.id
  const isPlan=['plan','pipes','mounts'].includes(name),isIso=name.startsWith('iso')
  const isCut=name.startsWith('section'),isWall=name.startsWith('wall-')
  const wall=isWall?Number(name.slice(5)):0
  const wallStart=poly[wall]??poly[0],wallEnd=poly[(wall+1)%poly.length]??poly[1]
  const wallLength=Math.hypot(wallEnd[0]-wallStart[0],wallEnd[1]-wallStart[1])||1
  const degrees=name==='section'?(p.drawing?.sectionAngle??45):name==='side'||name==='section-z'?90:0
  const angle=isWall?Math.atan2(wallEnd[1]-wallStart[1],wallEnd[0]-wallStart[0]):degrees*Math.PI/180
  const ux=Math.cos(angle),uz=Math.sin(angle)
  const along=(x:number,z:number)=>ux*x+uz*z
  const across=(x:number,z:number)=>-uz*x+ux*z
  const lo=Math.min(...poly.map(q=>across(...q))), hi=Math.max(...poly.map(q=>across(...q)))
  const sectionOffset=name==='section'?Math.max(0,Math.min(hi-lo,p.drawing?.sectionOffset??((hi-lo)/2))):(hi-lo)/2
  const depth=(q:Vec)=>across(q[0],q[2])-(isWall?across(...wallStart):lo+sectionOffset)
  const project=(x:number,y:number,z:number):Point => {
    if(isIso)return [(x-z)*Math.sqrt(3)/2,(x+z)/2-y]
    if(isPlan)return [x,z]
    return [along(x,z)-(isWall?along(...wallStart):0),-y]
  }
  const limits=isWall?[wallStart,wallEnd]:poly
  const profile=limits.flatMap(([x,z])=>[project(x,0,z),project(x,room.height,z)])
  const left=Math.min(...profile.map(q=>q[0])), top=Math.min(...profile.map(q=>q[1]))
  const gw=Math.max(...profile.map(q=>q[0]))-left, gh=Math.max(...profile.map(q=>q[1]))-top
  const clip=(a:Vec,b:Vec):[Vec,Vec]|undefined=>{
    if(!isCut)return [a,b]
    const da=depth(a), db=depth(b)
    if(da>epsilon && db>epsilon)return
    if(da<=epsilon && db<=epsilon)return [a,b]
    const at=lerp(a,b,da/(da-db))
    return da>epsilon?[at,b]:[a,at]
  }
  const nearWall=(v:Vec,threshold=850)=>{
    const x=project(...v)[0]
    return !isWall || (Math.abs(depth(v))<=threshold&&x>=-epsilon&&x<=wallLength+epsilon)
  }
  const visible=(v:Vec)=>nearWall(v)&&(!isCut||depth(v)<=epsilon)
  // Intersect the actual ceiling triangles using the same plane as the pipe/body clipping.
  const ceiling:[Vec,Vec][]=[]
  if(isCut)for(const face of roofMesh(room)){
    const hits:Vec[]=[]
    for(let j=0;j<3;j++){
      const a=face[j], b=face[(j+1)%3], da=depth(a), db=depth(b)
      if(Math.abs(da)<epsilon)hits.push(a)
      else if(Math.abs(db)>=epsilon&&da*db<0)hits.push(lerp(a,b,da/(da-db)))
    }
    if(hits.length===2)ceiling.push([hits[0],hits[1]])
  }
  return {isCut,isWall,isPlan,isIso,wall,wallLength,wallStart,wallEnd,clip,visible,nearWall,
    project,depth,ceiling,degrees,sectionOffset,angle,range:hi-lo,gw,gh,left,top}
}

export function sheetSize(p:Project,sheet:Sheet,scale:number,paper:Paper='A4'){
  const {gw,gh,left,top}=viewGeometry(p,sheet)
  const [w,h]=formats[paper]??formats.A4
  const required=Math.max(gw/(w-74),gh/(h-88))
  const target=Number.isFinite(scale)&&scale>0?scale:20
  const used=isRegister(sheet)?1:[target,...[5,10,20,25,50,100,200,500].filter(n=>n>target)].find(n=>n>=required)??Math.ceil(required/50)*50
  const origin:Point=[(w-gw/used)/2-left/used,(h-gh/used)/2+2-top/used]
  return {w,h,gw,gh,scale:used,origin}
}

export function bodyFootprint(u:Unit):Vec[]{
  const [w,,d]=u.item.size
  const round=['tank','separator','column','filter','gauge','entry'].includes(u.item.shape)&&u.item.config?.orientation!=='horizontal'
  const corners:Point[]=round?Array.from({length:36},(_,i)=>[Math.cos(i*Math.PI/18)*w/2,Math.sin(i*Math.PI/18)*d/2]):
    [[-w/2,-d/2],[w/2,-d/2],[w/2,d/2],[-w/2,d/2]]
  return corners.map(([x,z])=>portAt(u,{name:'',at:[x,0,z],direction:[0,1,0],diameter:0}))
}

export function clipFootprint(points:Vec[],v:ReturnType<typeof viewGeometry>){
  if(!v.isCut)return points
  const visible:Vec[]=[]
  for(const [i,a] of points.entries()){
    const b=points[(i+1)%points.length]
    if(v.depth(a)<=epsilon)visible.push(a)
    if((v.depth(a)>epsilon)!==(v.depth(b)>epsilon))visible.push(lerp(a,b,v.depth(a)/(v.depth(a)-v.depth(b))))
  }
  return visible
}
