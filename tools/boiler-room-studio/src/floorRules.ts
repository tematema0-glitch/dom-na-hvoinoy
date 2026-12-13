import type { Point } from './model'
import { area, box2, cross2, dist2, edges, inside, type HeatPattern, type HeatSettings, type HouseLevel, type HouseRoom } from './house'
import { knowledgeById, minimumBend, productFor, productMatches } from './floorKnowledge'

export type RuleFinding={id:string; message:string; severity:'block'|'warning'|'info'}
const advisory=(id:string,message:string):RuleFinding=>({id,message,severity:'warning'})
const blocked=(id:string,message:string):RuleFinding=>({id,message,severity:'block'})
export function checkHeatSettings(s:HeatSettings,pitches:number[]=[]):RuleFinding[]{
  const findings:RuleFinding[]=[]
  const pipe=productFor(s)
  if(s.product&&!pipe)findings.push(blocked('pipe-unavailable','Выбранная труба отсутствует в локальном каталоге. Укажите проверенную серию.'))
  if(pipe&&!productMatches(pipe,s))findings.push(blocked('pipe-'+pipe.id,'Материал или размер трубы расходится с паспортом '+pipe.name+'.'))
  if(pipe&&s.bendMethod==='supported'&&!pipe.supportedFactor)findings.push(blocked('pipe-'+pipe.id,'Для '+pipe.name+' в базе подтверждён радиус ручного изгиба. Сверьте способ монтажа.'))
  const r=minimumBend(s)
  if(r&&s.radius<r)findings.push(blocked('pipe-'+pipe!.id,pipe!.name+' требует радиус от '+r+' мм. В проекте '+s.radius+' мм.'))
  if(s.gost70834&&Math.min(s.inner,s.outer)<50)findings.push(blocked('gost-70834-9.1.4','Для принятого ГОСТ Р 70834 отступ от вертикальных элементов должен быть от 50 мм. Проверьте оба отступа.'))
  if(Math.min(s.step,...pitches)<2*s.radius)findings.push(advisory('mount-pattern','Указанный шаг уже диаметра разворота '+(2*s.radius)+' мм. Проверяются дуги и переходы между проходами.'))
  return findings
}
export const ruleLabel=(id:string)=>knowledgeById.get(id)?.source.section

type Shape='square'|'rectangle'|'corridor'|'l-shape'|'u-shape'|'niche'|'bath'|'shower'|'column'|'obstacles'|'zones'|'edge-pitch'
export type MountingTemplate={
  id:Shape; label:string; patterns:HeatPattern[]; rotate:boolean; stitch:boolean;
}
const mixed=['mixed','snake','double'] satisfies HeatPattern[]
const regular=['spiral','double','snake'] satisfies HeatPattern[]
export const mountingTemplates:readonly MountingTemplate[]=[
  {id:'square',label:'Компактная площадь',patterns:regular,rotate:true,stitch:false},
  {id:'rectangle',label:'Прямоугольник',patterns:regular,rotate:true,stitch:false},
  {id:'corridor',label:'Вытянутый проход',patterns:['snake','mixed','double','spiral'],rotate:true,stitch:true},
  {id:'l-shape',label:'Г-образная зона',patterns:mixed,rotate:true,stitch:true},
  {id:'u-shape',label:'П-образная зона',patterns:mixed,rotate:true,stitch:true},
  {id:'niche',label:'Помещение с нишей',patterns:mixed,rotate:true,stitch:true},
  {id:'bath',label:'Ванная',patterns:mixed,rotate:true,stitch:true},
  {id:'shower',label:'Зона вокруг душа',patterns:mixed,rotate:true,stitch:true},
  {id:'column',label:'Обход колонны',patterns:mixed,rotate:true,stitch:true},
  {id:'obstacles',label:'Обход препятствий',patterns:mixed,rotate:true,stitch:true},
  {id:'zones',label:'Зоны разных шагов',patterns:mixed,rotate:true,stitch:true},
  {id:'edge-pitch',label:'Краевая зона меньшего шага',patterns:mixed,rotate:true,stitch:true},
]
type RoomStrategy={templates:MountingTemplate[]; preferred:HeatPattern[]; directions:number[]; stitch:boolean}
const clean=(angle:number)=>Math.round(((angle%180+180)%180)*1e4)/1e4
export function roomStrategy(level:HouseLevel,room:HouseRoom):RoomStrategy{
  const shape=new Set<Shape>()
  const side=edges(room.outline).sort(([a,b],[x,y])=>dist2(x,y)-dist2(a,b))[0]
  if(!side)return {templates:[],preferred:[],directions:[room.heat.angle],stitch:false}
  const [a,b]=side,phi=Math.atan2(b[1]-a[1],b[0]-a[0]),long=clean(phi*180/Math.PI)
  const aligned=room.outline.map(([x,z]):Point=>[x*Math.cos(phi)+z*Math.sin(phi),-x*Math.sin(phi)+z*Math.cos(phi)])
  const frame=box2(aligned),ratio=(frame.right-frame.x)/Math.max(1,frame.back-frame.z)
  const ortho=edges(aligned).every(([a,b])=>Math.abs(a[0]-b[0])<1||Math.abs(a[1]-b[1])<1)
  const voids=room.outline.map((p,i,ps)=>cross2(ps[(i+ps.length-1)%ps.length],p,ps[(i+1)%ps.length]))
  const positive=voids.filter(v=>v>1).length,negative=voids.filter(v=>v< -1).length,reflex=Math.min(positive,negative)
  const exclusions=room.zones.filter(z=>z.type==='exclude')
  const pitches=room.zones.filter(z=>z.type==='pitch')
  if(pitches.some(z=>(z.step??room.heat.step)<room.heat.step))shape.add('edge-pitch')
  if(pitches.length||room.zones.some(z=>z.type==='leads'))shape.add('zones')
  if(exclusions.some(z=>/душ|shower/i.test(z.name)))shape.add('shower')
  if(/ванн|санузел|bath/i.test(room.name))shape.add('bath')
  if(level.lines.some(l=>l.kind==='column'&&[l.from,l.to].some(p=>inside(p,room.outline))))shape.add('column')
  if(exclusions.length)shape.add('obstacles')
  if(ortho&&reflex===1)shape.add('l-shape')
  if(ortho&&reflex===2&&room.outline.length===8)shape.add('u-shape')
  if(reflex>0)shape.add('niche')
  if(ratio>=2.6||area(room.outline)/(Math.max(1,frame.right-frame.x)*Math.max(1,frame.back-frame.z))<.52)shape.add('corridor')
  if(ortho&&room.outline.length===4)shape.add(ratio<1.2?'square':'rectangle')
  if(!shape.size)shape.add('niche')
  const templates=[...shape].map(id=>mountingTemplates.find(t=>t.id===id)!)
  const preferred=[...new Set(templates.flatMap(t=>t.patterns))]
  const directions=[...new Set([clean(room.heat.angle),long,clean(long+90)])]
  return {templates,preferred,directions,stitch:templates.some(t=>t.stitch)}
}
