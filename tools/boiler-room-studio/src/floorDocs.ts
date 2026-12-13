import { type Point, type Project, fmt, round } from './model'
import { area, box2, circuitInRoom, circuitRoomTitle, dist2, edges, labelAnchor } from './house'
import { type Trace, atCurve, circuitTrace } from './floorHeat'
import { floorTotals, formatTube, isConnected, loopRows, loopStatus, meters, packCoils, verticalTravel } from './floorSchedule'
import { makeCsv } from './takeoff'
import { type Paper, pagesPdf } from './documents'
import { draftMark, floorApproved } from './floorApproval'

export const esc=(v:unknown)=>String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]!))
const safePaint=(c:string)=>/^#[0-9a-f]{6}$/i.test(c)?c:'#426f96'
const pt=(p:Point)=>p.map(n=>+n.toFixed(3)).join(',')
export function floorPath(trace:Trace,section: 'body'|'feed'|'back',map:(p:Point)=>Point=p=>p,scale=1){
  let prior='',commands=''
  for(const c of trace.parts){
    if(c.section!==section){prior='';continue}
    const a=pt(map([c.a[0],c.a[2]])),b=pt(map([c.b[0],c.b[2]]))
    if(a!==prior)commands+='M'+a
    if(c.type==='arc'&&Math.abs(c.basis[1])+Math.abs(c.side[1])<1e-5){
      const r=+(c.radius*scale).toFixed(3)
      const turn=c.basis[0]*c.side[2]-c.basis[2]*c.side[0]>0?1:0
      commands+='A'+r+','+r+' 0 0 '+turn+' '+b
    }else if(c.type==='arc'){
      for(let i=1;i<=8;i++){const p=atCurve(c,i/8);commands+='L'+pt(map([p[0],p[2]]))}
    }else commands+='L'+b
    prior=b
  }
  return commands
}
export type FloorSheet={id:string;title:string;level:string;room?:string;circuit?:string;kind:'plan'|'room'|'loop'|'register'|'leads'|'collectors'|'coils'}
export const floorSheets=(p:Project):FloorSheet[]=>p.house?.levels.flatMap(l=>[
  {id:'floor-'+l.id,level:l.id,title:l.name+' · план укладки',kind:'plan' as const},
  {id:'leads-'+l.id,level:l.id,title:l.name+' · трассы подводок',kind:'leads' as const},
  {id:'collectors-'+l.id,level:l.id,title:l.name+' · коллекторы и пары',kind:'collectors' as const},
  ...l.rooms.map(r=>({id:'room-'+r.id,level:l.id,room:r.id,title:r.name+' · монтажный план',kind:'room' as const})),
  ...p.house!.circuits.filter(c=>c.level===l.id).map(c=>({id:'loop-'+c.id,level:l.id,room:c.room,circuit:c.id,title:c.name+' · контур укладки',kind:'loop' as const})),
  {id:'register-'+l.id,level:l.id,title:l.name+' · ведомость и коллекторы',kind:'register' as const},
  {id:'coils-'+l.id,level:l.id,title:l.name+' · закупка труб',kind:'coils' as const},
])??[]
export function floorSheet(p:Project,sheet:FloorSheet,requested:number,paper:Paper='A3',details=true){
  const h=p.house!,level=h.levels.find(l=>l.id===sheet.level)!
  const approved=floorApproved(h)
  const room=level.rooms.find(r=>r.id===sheet.room)
  const all=h.circuits.filter(c=>c.level===level.id&&(!room||circuitInRoom(c,room.id))&&(!sheet.circuit||c.id===sheet.circuit))
  const drawnRooms=room?level.rooms.filter(r=>r.id===room.id||all.some(c=>circuitInRoom(c,r.id))):level.rooms
  const rows=loopRows(h).filter(r=>all.some(c=>c.id===r.c.id))
  const collectors=h.collectors.filter(c=>c.level===level.id)
  const mapSheet=sheet.kind==='plan'||sheet.kind==='room'||sheet.kind==='loop'||sheet.kind==='leads'
  const leadsOnly=sheet.kind==='leads'
  const w=paper==='A3'?420:297,ht=paper==='A3'?297:210,x0=14,y0=35,bottom=ht-30
  const geometries=!room?level.outline:[...drawnRooms.flatMap(r=>r.outline),...all.flatMap(c=>{
    const col=h.collectors.find(q=>q.id===c.collector)
    return [...c.feed??[],...c.back??[],...col?[col.at]:[]]
  })]
  const b=box2(geometries)
  const fit=Math.max((b.right-b.x)/(w-110),(b.back-b.z)/(bottom-y0-12))
  const desired=requested===-1?[10,20,25,50,100,200].find(n=>n>=fit):requested
  const denominator=desired&&Number.isFinite(desired)&&desired>0&&fit<=desired?desired:Math.max(1,fit)
  const fixed=denominator===desired
  const map=([a,z]:Point):Point=>[x0+15+(a-b.x)/denominator,y0+(z-b.z)/denominator]
  const o:string[]=[]
  const line=(a:Point,b:Point,stroke='#738091',weight=.25)=>o.push(`<line x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}" stroke="${stroke}" stroke-width="${weight}"/>`)
  const text=(x:number,y:number,v:unknown,size=3.05,anchor='start',color='#293a4a')=>o.push(`<text x="${x}" y="${y}" font-size="${size}" text-anchor="${anchor}" fill="${color}">${esc(v)}</text>`)
  const planLabel=(x:number,y:number,v:unknown,size=3.05)=>text(x,y,v,size,'middle','#182b3c')
  const polygon=(poly:Point[],fill:string,stroke:string,width:number)=>o.push(`<polygon points="${poly.map(q=>pt(map(q))).join(' ')}" fill="${fill}" stroke="${stroke}" stroke-width="${width}" stroke-linejoin="round"/>`)
  const dot=(q:Point,color:string,r=1)=>o.push(`<circle cx="${q[0]}" cy="${q[1]}" r="${r}" fill="${color}"/>`)
  const tick=(q:Point)=>line([q[0]-1,q[1]+1],[q[0]+1,q[1]-1],'#4e6074',.29)
  function dimension(a:Point,b:Point,offset:number){
    const u=map(a),v=map(b),dx=v[0]-u[0],dy=v[1]-u[1],d=Math.hypot(dx,dy)
    if(d<6)return
    const n:Point=[dy/d*offset,-dx/d*offset]
    const q:Point=[u[0]+n[0],u[1]+n[1]],r:Point=[v[0]+n[0],v[1]+n[1]]
    line(u,q);line(v,r);line(q,r);tick(q);tick(r)
    const x=(q[0]+r[0])/2,y=(q[1]+r[1])/2-1.1
    text(x,y,fmt(dist2(a,b)),2.65,'middle')
  }
  o.push(`<rect width="${w}" height="${ht}" fill="white"/><rect x="6" y="6" width="${w-12}" height="${ht-12}" fill="none" stroke="#a4afbc" stroke-width=".28"/>`)
  text(14,15,'BOILER ROOM STUDIO 3.3.1  /  ТЁПЛЫЙ ПОЛ',3.15,'start','#325d87')
  text(14,24,sheet.title,5.4)
  text(w-130,16,p.name.slice(0,63),3.15)
  text(w-130,23,'Миллиметры · отметка чистого пола '+fmt(level.elevation),2.9,'start','#617287')
  text(w-130,31,approved?'Геометрический выпуск утверждён':draftMark,3.1,'start',approved?'#29715c':'#92391c')
  line([14,28],[w-14,28],'#a4afbc',.28)
  if(mapSheet){
    if(!room)polygon(level.outline,'#f7f9fc','#3e546c',1.05)
    for(const r of drawnRooms){
      polygon(r.outline,'#fff','#5d6c7e',.65)
      for(const z of r.zones){
        polygon(z.outline,z.type==='pitch'?'#e7f2f9':'#efe5d7',z.type==='pitch'?'#4a789e':'#ad794d',.35)
        const zb=box2(z.outline),q=map([(zb.x+zb.right)/2,(zb.z+zb.back)/2])
        text(q[0],q[1],z.type==='pitch'?'Шаг '+z.step:z.name,2.55,'middle')
        if(details&&room)edges(z.outline).slice(0,2).forEach(([a,b])=>dimension(a,b,2.9))
      }
    }
    const within=([x,z]:Point)=>x>=b.x-45&&x<=b.right+45&&z>=b.z-45&&z<=b.back+45
    for(const l of level.lines){
      if(room&&(!within(l.from)||!within(l.to)))continue
      const a=map(l.from),b=map(l.to)
      if(l.kind==='joint'||l.kind==='pour')o.push(`<path d="M${pt(a)}L${pt(b)}" fill="none" stroke="#9b7649" stroke-width=".42" stroke-dasharray="2 1"/>`)
      else line(a,b,'#748294',Math.max(.5,l.width/denominator))
    }
    const passageLabels:{left:number;right:number;baseline:number}[]=[]
    for(const pass of level.passages)if(pass.kind!=='window'&&(!room||within(pass.at))){
      const q=map(pass.at);dot(q,'#3a7a65',.9)
      if(!details||!room&&!leadsOnly)continue
      const name=(pass.kind==='sleeve'?'Гильза':'Проход')+' '+fmt(pass.width),width=name.length*1.23
      const layout=[-1.3,-4.6,3.3,-7.9,6.6].flatMap(baseline=>[1,-1].map(side=>{
        const left=q[0]+side*1.8-(side<0?width:0)
        return {left,right:left+width,baseline:q[1]+baseline,side}
      })).find(t=>t.left>=12&&t.right<=w-12&&t.baseline>=32&&t.baseline<=bottom&&
        !passageLabels.some(b=>Math.abs(t.baseline-b.baseline)<2.9&&t.left<b.right+.6&&b.left<t.right+.6))
      if(!layout)continue
      passageLabels.push(layout)
      const x=layout.side>0?layout.left:layout.right
      if(Math.abs(layout.baseline-q[1])>2.2)line(q,[x,layout.baseline-.9],'#648c7e',.22)
      text(x,layout.baseline,name,2.35,layout.side>0?'start':'end')
    }
    for(const {c,trace} of rows){
      for(const section of ['body','feed','back'] as const){
        if(section==='body'&&leadsOnly)continue
        const d=floorPath(trace,section,map,1/denominator)
        if(d)o.push(`<path d="${d}" fill="none" stroke="${safePaint(c.color)}" stroke-width="${Math.max(leadsOnly?.56:.32,c.settings.diameter/denominator*.79)}" opacity="${section==='body'||leadsOnly?1:.73}" ${section==='body'?'':section==='feed'?'stroke-dasharray="3 1"':'stroke-dasharray="1 1"'} stroke-linecap="round"/>`)
      }
      const start=c.points[0],end=c.points.at(-1)
      if(start&&end&&(!leadsOnly||c.collector)){
        const a=map(start),b=map(end);dot(a,safePaint(c.color),1.01);dot(b,'#fff',.91);o.push(`<circle cx="${b[0]}" cy="${b[1]}" r="1" fill="none" stroke="${safePaint(c.color)}" stroke-width=".33"/>`)
        text(a[0]+1.8,a[1]-1.8,c.name,2.7,'start',safePaint(c.color))
        const body=trace.parts.filter(q=>q.section==='body'&&q.length>500)
        const marks=leadsOnly?[]:body.length?[body[0],...(details&&body.length>3?[body[Math.floor(body.length/2)]]:[])]:[]
        for(const q of marks){const A=atCurve(q,.48),B=atCurve(q,.53),v=map([A[0],A[2]]),u=map([B[0],B[2]]),angle=Math.atan2(u[1]-v[1],u[0]-v[0])*180/Math.PI
          o.push(`<path d="M -1.6,-1.05 L 1.45,0 -1.6,1.05" transform="translate(${u[0]} ${u[1]}) rotate(${angle})" stroke="${safePaint(c.color)}" stroke-width=".5" fill="none"/>`)
        }
        if(room&&details&&body.length){
          const nearest=edges(room.outline).map(([u,v])=>{const t=Math.max(0,Math.min(1,((start[0]-u[0])*(v[0]-u[0])+(start[1]-u[1])*(v[1]-u[1]))/dist2(u,v)**2));const q:Point=[u[0]+(v[0]-u[0])*t,u[1]+(v[1]-u[1])*t];return {q,d:dist2(start,q)}}).sort((a,b)=>a.d-b.d)[0]
          const q=map(nearest.q)
          line(q,a,safePaint(c.color),.3);text(a[0]+2,a[1]+3,fmt(nearest.d)+' до первой оси',2.45,'start',safePaint(c.color))
        }
      }
    }
    for(const collector of collectors.filter(q=>!room||rows.some(r=>r.collector?.id===q.id))){
      const g=map(collector.at);dot(g,'#153951',1.36);planLabel(g[0]+3.2,g[1]-1.55,collector.name,2.8)
    }
    const rb=room?box2(room.outline):box2(level.outline)
    dimension([rb.x,rb.z],[rb.right,rb.z],4.4)
    dimension([rb.x,rb.back],[rb.x,rb.z],5.5)
    if(room&&details&&room.outline.length>4)edges(room.outline).forEach(([a,b])=>{
      if(Math.abs(dist2(a,b)-(rb.right-rb.x))>.1&&Math.abs(dist2(a,b)-(rb.back-rb.z))>.1)dimension(a,b,2.7)
    })
    if(!room||drawnRooms.length>1)for(const r of drawnRooms){
      const q=map(labelAnchor(r.outline))
      planLabel(q[0],q[1],r.name,3.1);planLabel(q[0],q[1]+3.3,fmt(area(r.outline)/1e6)+' м²',2.55)
    }
    const sx=Math.min(w-57,x0+24+(b.right-b.x)/denominator)
    text(sx,38,leadsOnly?'ПОДВОДКИ':'КОНТУРЫ',3.15)
    rows.slice(0,Math.floor((bottom-52)/12.5)).forEach((r,i)=>{
      const y=46+i*12.5
      line([sx,y-1],[sx+4,y-1],safePaint(r.c.color),.65);text(sx+6,y,r.c.name+' · '+(r.collector?r.collector.name+'/'+r.c.way:'без подводок'),2.75)
      text(sx,y+3.5,formatTube(r.c)+' · шаг '+r.c.settings.step,2.63)
      text(sx,y+7,isConnected(r)?(leadsOnly?meters(r.trace.feed)+' / '+meters(r.trace.back)+' м · подача / обратка':meters(r.trace.body)+' + '+meters(r.trace.feed+r.trace.back)+' = '+meters(r.trace.total)+' м'):meters(r.trace.body)+' м укладки · нужны подводки',2.6)
    })
    if(rows.length>Math.floor((bottom-52)/12.5))text(sx,bottom-2,'Остальные — в ведомости',2.6)
    const active=rows.find(r=>!!sheet.circuit&&r.c.id===sheet.circuit)
    if(active){text(sx,bottom-9,'Монтажный запас '+fmt(active.c.settings.reserve)+' м',2.6);text(sx,bottom-4,loopStatus(active),2.6)}
    if(room&&details&&rows.length){
      text(sx,bottom-19,'Оси от стен ≥ '+fmt(room.heat.inner+room.heat.diameter/2)+' / '+fmt(room.heat.outer+room.heat.diameter/2)+' мм',2.5)
      text(sx,bottom-14,'Внутренняя / наружная · базовый шаг '+room.heat.step+' мм',2.5)
    }
    const length=1000/denominator
    line([x0,bottom+3],[x0+length,bottom+3],'#293a4a',.55)
    tick([x0,bottom+3]);tick([x0+length,bottom+3]);text(x0+length/2,bottom+1,'1000',2.6,'middle')
  }else if(sheet.kind==='register'){
    const head:Point[]=[[15,36],[36,36],[83,36],[118,36],[153,36],[174,36],[201,36],[225,36],[251,36]]
    const {coils}=packCoils(rows)
    const values=['Контур','Помещение','Коллектор / выход','Труба','Шаг','Укладка, м','Подводки, м','Полная, м','Статус']
    head.forEach(([x,y],i)=>text(x,y,values[i],2.8))
    line([14,39],[w-14,39],'#a4afbc',.28)
    const maxRows=Math.max(1,Math.floor((bottom-77)/5.65))
    rows.slice(0,maxRows).forEach((r,i)=>{
      const title=circuitRoomTitle(r.c,r.level)
      const vals=[r.c.name,title.length>33?title.slice(0,31)+'…':title,r.collector?r.collector.name+' / '+r.c.way:'—',formatTube(r.c),r.c.settings.step,meters(r.trace.body),isConnected(r)?meters(r.trace.feed+r.trace.back):'—',isConnected(r)?meters(r.trace.total):'—',loopStatus(r)]
      head.forEach(([x],j)=>text(x,45+i*5.65,vals[j],2.65,'start',j===0?safePaint(r.c.color):undefined))
    })
    if(rows.length>maxRows)text(14,46+maxRows*5.65,'Полная ведомость со всеми контурами доступна в CSV',2.65)
    const y=52+Math.min(rows.length,maxRows)*5.65
    text(14,y,rows.length+' контуров · '+meters(rows.reduce((n,r)=>n+r.trace.body,0))+' м укладки · '+coils.length+' бухт для подключённых контуров',3.2)
    text(14,y+6,'Обозначение пар и монтажные отметки приведены на листе коллекторов.',2.7)
  }else if(sheet.kind==='collectors'){
    const contentsPerPage=paper==='A3'?12:7
    for(const [i,col] of collectors.slice(0,contentsPerPage).entries()){
      const cy=43+i*16,used=rows.filter(r=>r.c.collector===col.id)
      text(14,cy-3,col.name+' · X '+fmt(col.at[0])+' · Z '+fmt(col.at[1]),2.85)
      text(14,cy+1.5,'Подача '+fmt(col.height)+' · обратка '+fmt(col.returnHeight??col.height),2.65)
      text(14,cy+5.7,used.length+' / '+col.ways+' пар занято',2.6)
      const pitch=Math.min(13,(w-82)/col.ways)
      line([85,cy-2],[85+(col.ways-1)*pitch,cy-2],'#bd6050',.5)
      line([85,cy+3],[85+(col.ways-1)*pitch,cy+3],'#3576a6',.5)
      for(let j=1;j<=col.ways;j++){const x=85+(j-1)*pitch,r=used.find(r=>r.c.way===j)
        dot([x,cy-2],'#bd6050',.72);dot([x,cy+3],'#3576a6',.72)
        text(x,cy+.95,r?r.c.name:j,2.35,'middle')
      }
    }
    if(!collectors.length)text(14,49,'Коллекторы на этаже ещё не размещены.',3)
    if(collectors.length>contentsPerPage)text(14,bottom-6,'Показано '+contentsPerPage+' из '+collectors.length+' коллекторов. Полная ведомость доступна в редакторе.',2.7)
  }else{
    const packing=floorTotals(rows).plan
    const cols=[14,33,57,107,190,222,248]
    ;['Бухта','Длина, м','Труба','Контуры','Использовано, м','Запас, м','Остаток, м'].forEach((s,i)=>text(cols[i],37,s,2.95))
    line([14,40],[w-14,40],'#a4afbc',.28)
    const shown=Math.floor((bottom-70)/6.6)
    packing.coils.slice(0,shown).forEach((c,i)=>{
      const values=[c.id,fmt(c.capacity),c.settings.material+' '+c.settings.diameter+' × '+fmt(c.settings.tubeWall),c.cuts.map(k=>k.name+(k.estimated?'*':'')).join(', '),fmt(c.used),fmt(c.reserve),fmt(c.left)]
      values.forEach((v,j)=>text(cols[j],46+i*6.6,v,2.7))
    })
    text(14,bottom-12,packing.coils.length+' бухт · закупочная длина '+fmt(packing.purchased)+' м · остаток '+fmt(packing.left)+' м · использование '+fmt(packing.usage)+'%',3)
    if(packing.estimated)text(14,bottom-7,'* Предварительная длина укладки. Подводки этих контуров ещё предстоит учесть.',2.75)
    if(packing.excluded.length||packing.coils.length>shown)text(14,bottom-2,'Исключено из расчёта '+packing.excluded.length+'. Подробности доступны в ведомости проекта.',2.65)
  }
  line([14,bottom+9],[w-14,bottom+9],'#a4afbc',.29)
  text(14,bottom+15,!mapSheet?'Ведомость · '+paper:fixed?'Масштаб 1:'+denominator+' · '+paper+' · печать 100%':'Подогнано под '+paper+' · заданный масштаб не выдержан',2.8)
  text(14,bottom+19,'Объект '+p.name.slice(0,54)+'   /   '+new Date(p.updated).toLocaleDateString('ru-RU')+'   /   формат проекта '+(p.schemaVersion??3),2.65)
  text(w-40,bottom+15,'Лист '+(floorSheets(p).findIndex(s=>s.id===sheet.id)+1),2.8)
  if(mapSheet)text(w-131,bottom+19,'Длинный штрих — подача · короткий — обратка · круги — вход и выход',2.65)
  return {w,h:ht,fixed,denominator,markup:`<svg xmlns="http://www.w3.org/2000/svg" width="${w}mm" height="${ht}mm" viewBox="0 0 ${w} ${ht}" font-family="Studio Sans, DejaVu Sans, Arial, sans-serif">${o.join('')}</svg>`}
}
export function floorPdf(p:Project,sheets:FloorSheet[],scale:number,paper:Paper,details:boolean){
  return pagesPdf(p,sheets.map(s=>floorSheet(p,s,scale,paper,details)),true)
}
export function floorCsv(p:Project,level?:string){
  const rows=p.house?loopRows(p.house).filter(r=>!level||r.level.id===level):[]
  const {coils}=packCoils(rows)
  const status=floorApproved(p.house)?'Геометрический выпуск утверждён':draftMark
  return makeCsv(['Контур','Этаж','Помещение','Коллектор','Выход','Труба','Наружный диаметр, мм','Площадь укладки (оценка), м²','Шаг, мм','Радиус, мм','Укладка, м','Подводки, м','Всего, м','Запас, м','Бухта, м','Остаток бухты, м','Бухта','Статус','Подача, м','Обратка, м','Вертикали в подводках, м','Монтажный выпуск · '+status],
    rows.map(r=>{const u=coils.find(c=>c.ids.includes(r.c.id)),linked=isConnected(r);return [r.c.name,r.level.name,circuitRoomTitle(r.c,r.level),r.c.way?r.collector?.name??'':'',r.c.way??'',formatTube(r.c),r.c.settings.diameter,round(r.area),r.c.settings.step,r.c.settings.radius,round(r.trace.body/1000),linked?round((r.trace.feed+r.trace.back)/1000):'',linked?round(r.trace.total/1000):'',r.c.settings.reserve,r.c.settings.spool,u?round(u.left):'',u?.id??'',loopStatus(r),linked?round(r.trace.feed/1000):'',linked?round(r.trace.back/1000):'',linked?round(verticalTravel(r)/1000):'',status]}))
}
