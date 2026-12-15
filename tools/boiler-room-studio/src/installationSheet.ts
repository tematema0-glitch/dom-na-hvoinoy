import { convexHull, rotated, unitOrientation } from './orientation'
import { dimensionGeometry, dimensionText } from './dimensionGeometry'
import { type Point, type Project, type Vec, distance, fmt, linkedPoint, outline, pName, portAt, sketchPipeColor } from './model'
import { fittingLines, planNetwork } from './engineering'
import { placedMounts } from './takeoff'
import { type Paper, type Sheet, bodyFootprint, clipFootprint, isRegister, sheetSize, sheets, viewGeometry } from './drawingGeometry'
import { isInstanceSurvey, isMeasuredGrade, portConnectionLines, portUsage, positionGrade } from './portEvidence'
import { wallProfile } from './roomShape'
import { safeColor, xml } from './schematic'

const ink='#1d344b', blue='#255888', muted='#516980', pale='#a3b6c6'
const truncate=(s:string,n:number)=>s.length<=n?s:s.slice(0,n-1)+'…'
const portTitleLines=(name:string)=>{
  if(name.length<=20)return [name]
  const words=name.split(/\s+/)
  if(words.length<2)return [name]
  const total=name.length/2
  let pivot=1
  for(let i=2;i<words.length;i++)if(Math.abs(words.slice(0,i).join(' ').length-total)<Math.abs(words.slice(0,pivot).join(' ').length-total))pivot=i
  return [words.slice(0,pivot).join(' '),words.slice(pivot).join(' ')]
}
const points=(p:Point[])=>p.map(([x,y])=>x+','+y).join(' ')

export function svg(p:Project,sheet:Sheet,requested:number,paper:Paper='A4',network=planNetwork(p)) {
  const view=viewGeometry(p,sheet)
  const {isPlan,isWall,isIso,isCut,wall,wallStart,wallEnd,wallLength,depth,nearWall,visible}=view
  const {w,h,gw,scale,origin:[x0,y0]}=sheetSize(p,sheet,requested,paper)
  const table=isRegister(sheet)
  const poly=outline(p.room)
  const sheetList=sheets(p)
  const sheetNumber=sheetList.findIndex(s=>s.id===sheet.id)+1
  const project=(v:Vec):Point=>{
    const q=view.project(...v)
    return [x0+q[0]/scale,y0+q[1]/scale]
  }
  const body:string[]=[]
  const line=(a:Point,b:Point,c=muted,width=.34,dash='')=>body.push(
    `<line x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}" stroke="${c}" stroke-width="${width}" ${dash?'stroke-dasharray="'+dash+'"':''}/>`)
  const draw=(a:Vec,b:Vec,c?:string,width?:number,dash?:string)=>{
    const pair=view.clip(a,b)
    if(pair)line(project(pair[0]),project(pair[1]),c,width,dash)
  }
  const text=(x:number,y:number,title:string|number,size=3.25,c=ink,anchor='start')=>body.push(
    `<text x="${x}" y="${y}" font-size="${size}" fill="${c}" text-anchor="${anchor}">${xml(title)}</text>`)
  const polygon=(poly:Point[],fill='none',stroke=ink,width=.46)=>body.push(
    `<polygon points="${points(poly)}" fill="${fill}" stroke="${stroke}" stroke-linejoin="round" stroke-width="${width}"/>`)
  const rect=(x:number,y:number,width:number,height:number,fill:string,stroke='none',weight=.3,radius=0)=>body.push(
    `<rect x="${x}" y="${y}" width="${width}" height="${height}" rx="${radius}" fill="${fill}" stroke="${stroke}" stroke-width="${weight}"/>`)
  const dot=(a:Point,r:number,fill=blue,stroke='none',weight=.32)=>body.push(
    `<circle cx="${a[0]}" cy="${a[1]}" r="${r}" fill="${fill}" stroke="${stroke}" stroke-width="${weight}"/>`)
  const tick=([x,y]:Point)=>line([x-1,y+1],[x+1,y-1],blue,.35)
  const layer=(name:string)=>body.push(`</g><g data-layer="${name}">`)
  const hasSketch=p.pipes.some(l=>l.sketch)
  const provisional=p.units.some(u=>!u.item.verified||u.item.ports.some(pt=>!isMeasuredGrade(positionGrade(pt))))||network.fittings.some(f=>f.provisional)||network.issues.length>0
  const date=new Date(p.updated).toLocaleDateString('ru-RU')
  const leaderLines:string[]=[]
  const labels:string[]=[]
  const positions:{x:number;y:number;r:number}[]=[]
  const equipmentRegisterPage=sheetList.findIndex(s=>s.id==='equipment-0')+1
  let positionedEquipment=0
  const leader=(a:Point,msg:string,c=blue,equipmentPosition?:number)=>{
    const r=msg.length*1.05+1.7
    const inside=(x:number,y:number)=>x-r>=14&&x+r<=w-14&&y>=34&&y<=h-32
    const clear=(x:number,y:number)=>!positions.some(q=>Math.abs(q.x-x)<q.r+r+1.2&&Math.abs(q.y-y)<6.4)
    const place=(x:number,y:number)=>{
      positions.push({x,y,r})
      const start=body.length
      const dx=x-a[0],dy=y-a[1]
      if(Math.hypot(dx,dy)>.1){
        // End at the badge border, not inside it. All leaders are painted before
        // all badges, so a leader can never strike through a neighboring number.
        const edge=Math.min(1,r/Math.abs(dx),2.3/Math.abs(dy))
        line(a,[x-dx*edge,y-dy*edge],c,.22)
        if(equipmentPosition!==undefined)dot(a,.46,c)
      }
      leaderLines.push(...body.splice(start))
      if(equipmentPosition!==undefined){
        positionedEquipment++
        body.push(`<g data-equipment-position="${equipmentPosition}">`)
      }
      rect(x-r,y-2.25,r*2,4.6,'white',equipmentPosition!==undefined?c:'none',.28,1.5)
      text(x,y+1.02,msg,equipmentPosition!==undefined?3.15:2.8,c,'middle')
      if(equipmentPosition!==undefined)body.push('</g>')
      labels.push(...body.splice(start))
    }
    const angles=[0,Math.PI,Math.PI/2,-Math.PI/2,Math.PI/4,-Math.PI/4,Math.PI*.75,-Math.PI*.75]
    const radii=equipmentPosition===undefined?[0,5,10,15,20,26,32]:[0,7,10,14,19,25,32,41,52]
    for(const d of radii)for(const angle of (d?angles:[0])){
      const x=a[0]+Math.cos(angle)*d,y=a[1]+Math.sin(angle)*d
      if(inside(x,y)&&clear(x,y)){place(x,y);return}
    }
    if(equipmentPosition===undefined)return
    // An unusually dense cluster still gets a position: choose the nearest
    // free point on a sheet-space grid, rather than dropping the marker.
    let nearest:Point|undefined,best=Infinity
    for(let y=34;y<=h-32;y+=7)for(let x=14+r;x<=w-14-r;x+=2*r+1.3){
      const d=(x-a[0])**2+(y-a[1])**2
      if(d<best&&clear(x,y)){nearest=[x,y];best=d}
    }
    if(nearest)place(...nearest)
  }
  const dimension=(a:Point,b:Point,value:string,offset=7)=>{
    const dx=b[0]-a[0],dy=b[1]-a[1],len=Math.hypot(dx,dy)
    if(len<.5)return
    const px=dy/len*offset,py=-dx/len*offset
    const u:Point=[a[0]+px,a[1]+py],v:Point=[b[0]+px,b[1]+py]
    line(a,u,pale,.23);line(b,v,pale,.23);line(u,v,blue,.27);tick(u);tick(v)
    const x=(u[0]+v[0])/2,y=(u[1]+v[1])/2
    leader([x,y],value)
  }

  function register(){
    const isPorts=sheet.id.startsWith('ports-')
    const page=Number(sheet.id.split('-')[1])
    const columns=isPorts?['Поз.','Оборудование','Патрубок','X','Y','Z','Ø CAD/DN','XYZ','Назначение','Соединение']:
      ['Поз.','Оборудование','Марка / модель','Ш × В × Г','X','Y от пола','Z','Геометрия']
    const stops=isPorts?[0,.045,.165,.32,.382,.444,.506,.588,.67,.762,1]:[0,.055,.295,.49,.65,.73,.82,.89,1]
    const grades={A:'A · подтвержд.',B:'B · сверено',C:'C · расчёт',D:'D · эскиз',Unknown:'Нет данных'}
    const entries:(string|string[])[][]=isPorts?p.units.flatMap((u,i)=>u.item.ports.map(pt=>{
      const grade=positionGrade(pt)
      const coordinates=portAt(u,pt)
      return [
        String(i+1),pName(u),portTitleLines(pt.name),...coordinates.map(n=>fmt(isMeasuredGrade(grade)?n:Math.round(n))),
        [fmt(pt.diameter),pt.dn?fmt(pt.dn):'—'].join(' / '),
        isInstanceSurvey(pt.evidence?.position)?['B · замер','экземпляра']:grades[grade],portUsage(pt),portConnectionLines(pt)
      ]
    })):p.units.map((u,i)=>[
      String(i+1),pName(u),[u.item.maker,u.item.model].filter(Boolean).join(' ')||'—',
      u.item.size.map(fmt).join(' × '),...u.at.map(fmt),u.item.verified?'Проверена':'Уточнить'
    ])
    const available=w-30,step=(h-67)/17
    const tableRows=[columns,...entries.slice(page*16,page*16+16)]
    const size=Math.min(4.7,step*.38)
    tableRows.forEach((row,i)=>{
      const y=35+i*step
      rect(15,y,available,step,i===0?ink:i%2?'#f2f6fa':'white')
      row.forEach((val,j)=>{
        const x=15+stops[j]*available
        const width=available*(stops[j+1]-stops[j])-3
        if(Array.isArray(val)){
          // The connection and status are separate lines. Never truncate the
          // flat-seal / unknown-standard warning even on the narrow A4 page.
          const rowSize=Math.min(size,step/(val.length+1)*1.22)
          val.forEach((value,k)=>{
            const fit=Math.min(rowSize,width/Math.max(1,value.length*.59))
            text(x+1.4,y+step/2+(k-(val.length-1)/2)*rowSize*1.03+fit*.3,value,fit,i?ink:'#ffffff')
          })
        }else{
          const key=isPorts&&j>=3&&j<=7
          const fit=key?Math.min(size,width/Math.max(1,val.length*.61)):size
          text(x+1.5,y+step/2+fit*.32,key?val:truncate(val,Math.floor(width/(fit*.64))),fit,i?ink:'#ffffff')
        }
      })
    })
    const bottom=35+tableRows.length*step
    line([15,bottom],[w-15,bottom],pale)
    text(15,bottom+5,'Координаты в проекте · X, Z в плане · Y от чистого пола · все линейные размеры в мм',3,muted)
    if(isPorts){
      text(15,bottom+10,'XYZ: A/B — по документу или замеру. C/D и «Нет данных» — до обмера; значения для компоновки.',2.9,muted)
      text(15,bottom+14,'Ø CAD — размер соединения в модели. Это не наружный диаметр резьбы и не подтверждение монтажной посадки.',2.9,muted)
    }
  }

  function drawRoom(){
    if (isPlan||isIso) {
      polygon(poly.map(([x,z])=>project([x,0,z])),'#f9fbfd')
      const area=poly.reduce((s,[x,z],i)=>s+x*poly[(i+1)%poly.length][1]-z*poly[(i+1)%poly.length][0],0)
      for(const [i,[x,z]] of poly.entries()){
        const [u,v]=poly[(i+1)%poly.length],len=Math.hypot(u-x,v-z)
        const a:Vec=[x,0,z],b:Vec=[u,0,v]
        draw(a,b,ink,isPlan?1.05:.55)
        if(isPlan)dimension(project(a),project(b),fmt(len),area>=0?8:-8)
        if(isIso&&len>0){
          const roof:Vec[]=wallProfile(p.room,i).map(([d,h])=>[x+(u-x)*d/len,h,z+(v-z)*d/len])
          draw(a,roof[0],pale,.27,'2 1')
          for(let k=1;k<roof.length;k++)draw(roof[k-1],roof[k],muted,.26,'2 1')
        }
      }
    }else if(isWall){
      const bottomA=project([wallStart[0],0,wallStart[1]])
      const bottomB=project([wallEnd[0],0,wallEnd[1]])
      const profile=wallProfile(p.room,wall).map(([s,y]):Point=>[bottomA[0]+s/scale,bottomA[1]-y/scale])
      polygon([bottomA,...profile,bottomB],'#f8fafc',ink,.62)
      dimension(bottomB,bottomA,fmt(wallLength))
      profile.forEach(q=>leader([q[0],q[1]-4],fmt((bottomA[1]-q[1])*scale)))
    }else if(isCut){
      const columnCounts=new Map<string,{q:Point;count:number}>()
      for(const [a,b] of view.ceiling){
        const start=project(a),end=project(b)
        if(Math.abs(start[0]-end[0])<.0001)continue
        line(start,end,ink,.78)
        line([start[0],y0],[end[0],y0],ink,.78)
        for(const q of [start,end]){
          const key=q[0].toFixed(4),entry=columnCounts.get(key)
          columnCounts.set(key,{q,count:(entry?.count??0)+1})
        }
      }
      for(const {q,count} of columnCounts.values())if(count===1){
        line(q,[q[0],y0],ink,.8)
        leader([q[0],q[1]-4],fmt((y0-q[1])*scale))
      }
      if(!view.ceiling.length)text(w/2,h/2,'Плоскость разреза вне помещения',4,muted,'middle')
    }else{
      for(const [i,[x,z]] of poly.entries()){
        const [x2,z2]=poly[(i+1)%poly.length]
        const len=Math.hypot(x2-x,z2-z)||1
        const profile=wallProfile(p.room,i).map(([d,y]):Vec=>[x+(x2-x)*d/len,y,z+(z2-z)*d/len])
        for(let j=1;j<profile.length;j++)draw(profile[j-1],profile[j],ink,.52)
        draw([x,0,z],profile[0],muted,.4)
        draw([x,0,z],[x2,0,z2],ink,.65)
      }
      dimension([x0+view.left/scale+gw/scale,y0],[x0+view.left/scale,y0],fmt(gw))
    }
    if(!isPlan&&!isIso){
      const left=x0+view.left/scale
      const interval=Math.max(500,Math.ceil(scale*8/500)*500)
      for(let y=0;y<=p.room.height;y+=interval){
        const v=y0-y/scale
        line([left,v],[left+gw/scale,v],pale,.17,'2 1')
        text(left-3,v+1,fmt(y),2.8,muted,'end')
      }
    }
    for(const partition of p.room.partitions){
      const {from:a,to:b,thickness}=partition
      const [x,z]=a,[u,v]=b,len=Math.hypot(u-x,v-z)||1
      const dx=(v-z)/len*thickness/2,dz=(x-u)/len*thickness/2
      const y=partition.bottom??0,height=partition.height??p.room.height
      const panel:Vec[]=[[x+dx,y,z+dz],[u+dx,y,v+dz],[u-dx,y,v-dz],[x-dx,y,z-dz]]
      if(isPlan)polygon(panel.map(project),'#d9e2ec',muted)
      else if(nearWall(panel[0])||nearWall(panel[1])){
        const visible=clipFootprint(panel,view)
        if(!visible.length)continue
        const xs=visible.map(q=>project(q)[0])
        if(!isIso)rect(Math.min(...xs),y0-(y+height)/scale,Math.max(.4,Math.max(...xs)-Math.min(...xs)),height/scale,'#e8edf3',muted)
        else for(const [i,v] of panel.entries()){
          const q=panel[(i+1)%panel.length]
          draw(v,q);draw(v,[v[0],y+height,v[2]])
          draw([v[0],y+height,v[2]],[q[0],y+height,q[2]])
        }
      }
    }
    for(const o of p.room.openings){
      if(isWall&&o.wall!==wall)continue
      const a=poly[o.wall],b=poly[(o.wall+1)%poly.length]
      if(!a||!b)continue
      const len=Math.hypot(b[0]-a[0],b[1]-a[1])
      if(!len)continue
      const at=(t:number,y:number):Vec=>[a[0]+(b[0]-a[0])*t/len,y,a[1]+(b[1]-a[1])*t/len]
      const l=at(o.offset,o.sill),r=at(o.offset+o.width,o.sill)
      if(isPlan){
        draw(l,r,'#64a1b9',1.6)
        if(o.type==='Дверь'){
          const s=(o.swing??'').startsWith('Наружу')?-1:1
          const right=(o.swing??'').endsWith('вправо')
          const hinge=right?r:l
          const open:Vec=[hinge[0]-(b[1]-a[1])/len*o.width*s,0,hinge[2]+(b[0]-a[0])/len*o.width*s]
          const closed=right?l:r
          draw(hinge,open,'#5989ac',.45)
          let prev=closed
          for(let j=1;j<=16;j++){
            const angle=j*Math.PI/32
            const q=hinge.map((c,i)=>c+(closed[i]-c)*Math.cos(angle)+(open[i]-c)*Math.sin(angle)) as Vec
            draw(prev,q,'#88a8be',.22,'1 .6')
            prev=q
          }
        }
      }else{
        const aperture=clipFootprint([l,r,at(o.offset+o.width,o.sill+o.height),at(o.offset,o.sill+o.height)],view)
        if(aperture.length>2){
          polygon(aperture.map(project),'#e6f0f7','#6595ad')
          if(isWall)leader(project(at(o.offset+o.width/2,o.sill+o.height/2)),o.type+' '+fmt(o.width)+' × '+fmt(o.height))
        }
      }
    }
  }
  function equipment(){
    for(const [i,u] of p.units.entries()){
      const [width,height,depthSize]=u.item.size
      const footprint=bodyFootprint(u)
      if(!nearWall(u.at,Math.max(850,depthSize*1.5)))continue
      if(u.orientation){
        const vertical=rotated([0,height,0],unitOrientation(u))
        const roof=footprint.map(v=>v.map((n,j)=>n+vertical[j]) as Vec)
        const edges:[Vec,Vec][]=footprint.flatMap((v,j)=>[
          [v,footprint[(j+1)%footprint.length]],[v,roof[j]],[roof[j],roof[(j+1)%roof.length]]
        ] as [Vec,Vec][])
        const known=edges.flatMap(([a,b])=>view.clip(a,b)??[])
        const contour=convexHull(known.map(project))
        if(contour.length<3)continue
        const quiet=sheet.id==='pipes'||sheet.id==='mounts'
        polygon(contour,quiet?'none':'#e6edf5',quiet?pale:'#426180',.42)
        if(isIso)for(const edge of edges){
          const clipped=view.clip(...edge)
          if(clipped)line(project(clipped[0]),project(clipped[1]),quiet?pale:'#426180',.18)
        }
        if(sheet.id!=='mounts'){
          for(const pin of u.item.ports){
            const q=portAt(u,pin)
            if(visible(q))dot(project(q),Math.max(.54,Math.min(1.5,pin.diameter/scale/2)),'white',blue,.35)
          }
          const at=contour.reduce(([x,y],[a,b]):Point=>[x+a/contour.length,y+b/contour.length],[0,0])
          if(sheet.id!=='pipes')leader(at,String(i+1),ink,i+1)
        }
        continue
      }
      const clipped=clipFootprint(footprint,view)
      if(clipped.length<2)continue
      const base=clipped.map(project)
      const roof=clipped.map(([x,y,z])=>project([x,y+height,z]))
      const round=footprint.length>4
      const minX=Math.min(...base.map(q=>q[0])),maxX=Math.max(...base.map(q=>q[0]))
      const top=Math.min(...roof.map(q=>q[1])),bottom=Math.max(...base.map(q=>q[1]))
      const center=(minX+maxX)/2
      const bodyW=maxX-minX,bodyH=bottom-top
      const fill=sheet.id==='pipes'||sheet.id==='mounts'?'none':'#e6edf5'
      const stroke=sheet.id==='pipes'||sheet.id==='mounts'?pale:'#426180'
      const weight=isCut&&footprint.some(v=>depth(v)>0)?.85:.42
      if(isPlan){
        polygon(base,fill,stroke,weight)
        if(round){
          const [x,y]=project(u.at)
          line([x-width/scale*.55,y],[x+width/scale*.55,y],muted,.18,'2 .8')
          line([x,y-depthSize/scale*.55],[x,y+depthSize/scale*.55],muted,.18,'2 .8')
        }
      }else if(isIso){
        const left=base.findIndex(q=>q[0]===minX),right=base.findIndex(q=>q[0]===maxX)
        polygon(base,fill,stroke)
        for(const j of [left,right])line(base[j],roof[j],stroke,.46)
        if(!round)for(const [k,v] of base.entries())if(v[1]===bottom)line(v,roof[k],stroke)
        polygon(roof,fill,stroke)
      }else{
        const radius=round?Math.min(bodyW*.38,bodyH*.28):Math.min(.85,bodyW/2)
        rect(minX,top,bodyW,bodyH,fill,stroke,weight,radius)
        if(u.item.shape==='boiler'||u.item.shape==='cascade'){
          rect(minX+bodyW*.16,top+bodyH*.73,bodyW*.68,bodyH*.14,'white',stroke)
          dot([center,top+bodyH*.8],Math.min(bodyW*.08,bodyH*.046),stroke)
        }else if(u.item.shape==='group'||u.item.shape==='pump'){
          if(u.item.shape==='group'){
            for(const dx of [-.24,.24])line([center+dx*bodyW,top],[center+dx*bodyW,bottom],stroke,.38)
          }
          dot([center,(top+bottom)/2],Math.min(bodyW,bodyH)*.27,'#f8fcff',stroke)
        }else if(u.item.shape==='exchanger'){
          for(let j=1;j<6;j++)line([minX+bodyW*j/6,top],[minX+bodyW*j/6,bottom],muted,.2)
        }else if(round)line([center,top-1],[center,bottom+1],muted,.17,'2 .8')
      }
      if(sheet.id!=='mounts'){
        for(const pin of u.item.ports){
          const q=portAt(u,pin)
          if(visible(q))dot(project(q),Math.max(.54,Math.min(1.5,pin.diameter/scale/2)),'white',blue,.35)
        }
        if(sheet.id!=='pipes'){
          const at:Point=isPlan?project(u.at):[center,(top+bottom)/2]
          leader(at,String(i+1),ink,i+1)
          if(isWall&&bodyW>6)leader([center,bottom+3],'+'+fmt(u.at[1]),muted)
        }
      }
    }
  }
  function plumbing(){
    const colors=new Set<string>()
    for(const route of network.routes.values()){
      const pipe=route.pipe
      if(sheet.id==='plan'&&!pipe.sketch)continue
      const c=safeColor(p.layers.find(l=>l.id===pipe.layer)?.color??pipe.color)
      const marked=new Set<number>()
      for(const span of [...route.spans].sort((a,b)=>b.length-a.length)){
        if(!nearWall(span.a)&&!nearWall(span.b))continue
        const segment=view.clip(span.a,span.b)
        if(!segment)continue
        const a=project(segment[0]),b=project(segment[1])
        const dx=b[0]-a[0],dy=b[1]-a[1],length=Math.hypot(dx,dy)
        if(pipe.sketch){
          if(length>=.15)line(a,b,sketchPipeColor,.55,'2 .85')
          else dot(a,.62,'white',sketchPipeColor,.3)
          continue
        }
        colors.add(pipe.layer)
        if(length<.15)dot(a,Math.max(.58,span.diameter/scale/2),'white',c)
        else line(a,b,c,Math.max(.37,span.diameter/scale*.7))
        if(length>12&&!marked.has(span.diameter)&&sheet.id!=='mounts'){
          marked.add(span.diameter)
          const sign=pipe.flow==='reverse'?-1:1
          if(pipe.flow){
            const x=a[0]+dx*.28,y=a[1]+dy*.28,u=sign*dx/length,v=sign*dy/length
            polygon([[x+u*2,y+v*2],[x-u*1.6-v*1.25,y-v*1.6+u*1.25],[x-u*1.6+v*1.25,y-v*1.6-u*1.25]],c,c,.16)
          }
          leader([(a[0]+b[0])/2+dy/length*3,(a[1]+b[1])/2-dx/length*3],'Ø'+fmt(span.diameter),c)
        }
      }
      if(pipe.sketch)for(const link of [pipe.branchStart,pipe.branchEnd]){
        const at=linkedPoint(p,link)?.at
        if(at&&visible(at))dot(project(at),.78,sketchPipeColor)
      }
      for(const f of route.fittings){
        if(!nearWall(f.at))continue
        for(const l of fittingLines(f))draw(l.a,l.b,c,Math.max(.48,l.r/scale*1.5))
        if(['tee','inline','reducer','tap'].includes(f.kind)&&visible(f.at)){
          const q=project(f.at)
          dot(q,1.25,'white',c,.45)
          if(f.kind==='tee')dot(q,.54,c)
          if(f.kind==='inline')line([q[0]-1,q[1]-1],[q[0]+1,q[1]+1],c,.38)
        }
      }
    }
    return p.layers.filter(l=>colors.has(l.id))
  }

  body.push('<g data-skip-cad="true">')
  rect(0,0,w,h,'white')
  rect(7,7,w-14,h-14,'none','#8fa7ba',.32)
  text(14,16,'BOILER ROOM STUDIO  /  МОНТАЖНЫЕ ЧЕРТЕЖИ',3,blue)
  text(14,25,sheet.name,5.5)
  if(isCut)text(w/2,25,fmt(view.degrees)+'° · сечение на '+fmt(view.sectionOffset)+' мм от края',3.1,muted)
  text(w-14,16,paper+'    /    '+(table?'Ведомость':isIso?'М 1:'+scale+' по осям':'М 1:'+scale),3.5,blue,'end')
  text(w-14,25,'Размеры в мм · УЧП 0.000',3,muted,'end')
  line([14,29],[w-14,29],pale,.3)
  const modelLayers=table?[]:p.layers.filter(l=>p.pipes.some(q=>q.layer===l.id))
  if(table)register()
  else{
    layer('ROOM')
    drawRoom()
    if(sheet.id!=='iso-pipes'){
      layer('EQUIPMENT')
      equipment()
    }
    if(sheet.id!=='plan'||hasSketch){
      layer('PIPES')
      modelLayers.splice(0,modelLayers.length,...plumbing())
    }
    layer('PASSAGES')
    for(const [i,g] of (p.penetrations??[]).entries()){
      if(!visible(g.at))continue
      const at=project(g.at)
      dot(at,Math.max(1.1,g.diameter/scale/2),'none','#a96032',.45)
      leader([at[0],at[1]+4],'П'+(i+1)+' Ø'+fmt(g.diameter),'#985526')
    }
    if(sheet.id==='mounts'){
      for(const [i,m] of placedMounts(p,network).entries()){
        const [x,y]=project(m.at)
        rect(x-1.2,y-1.2,2.4,2.4,'white',ink,.4)
        leader([x,y-4],'К'+(i+1),ink)
      }
    }
    layer('DIMENSIONS')
    for(const m of p.dimensions??[]){
      if(m.hidden)continue
      const {a,b,u,v,label}=dimensionGeometry(p,m)
      if(!visible(a)||!visible(b))continue
      const start=project(u),end=project(v)
      if(m.guide){
        line(start,end,'#9b6828',.22,'1.7 1.2')
        continue
      }
      const value=dimensionText(p,m)
      if(!m.lineOffset&&!m.labelShift&&m.labelOffset===undefined&&Math.hypot(start[0]-end[0],start[1]-end[1])>=.5){
        dimension(start,end,value,-5)
        continue
      }
      line(project(a),start,pale,.23);line(project(b),end,pale,.23)
      line(start,end,blue,.27);tick(start)
      if(Math.hypot(start[0]-end[0],start[1]-end[1])>.5)tick(end)
      leader(project(label),value)

    }
    body.push(...leaderLines,...labels)
    layer('NOTES')
    for(const n of p.notes.filter(n=>n.view===sheet.id)){
      // A reference stores the view origin at creation. Legacy notes stay in sheet space.
      const r=n.reference
      const position=(x:number,y:number):Point=>r&&Array.isArray(r.origin)&&r.scale>0?
        [x0+(x-r.origin[0])*r.scale/scale,y0+(y-r.origin[1])*r.scale/scale]:[x,y]
      const [x,y]=position(n.x,n.y)
      text(x,y,n.text,3.4,blue)
      if(n.x2!==undefined&&n.y2!==undefined){
        const end=position(n.x2,n.y2)
        line([x,y+1],end,blue,.29)
        dot(end,.72)
      }
    }
    body.push('</g><g data-skip-cad="true">')
    const barLength=scale<10?200:scale<20?500:1000
    const barEnd=w-15,barStart=barEnd-barLength/scale
    line([barStart,h-22],[barEnd,h-22],ink,.45)
    for(const x of [barStart,barEnd])line([x,h-23.5],[x,h-20.5],ink,.43)
    text(barEnd,h-24.5,barLength+' мм',2.9,ink,'end')
    if(sheet.id==='plan'||!modelLayers.length){
      if(positionedEquipment&&equipmentRegisterPage){
        const reference='Позиции — в ведомости оборудования, лист '+equipmentRegisterPage
        text(14,h-21,reference.length*1.8<barStart-20?reference:'Ведомость: лист '+equipmentRegisterPage,2.9,muted)
      }
    }else{
      let x=14
      for(const system of modelLayers){
        const length=11+system.name.length*2
        if(x+length>barStart-4)break
        line([x,h-22],[x+6,h-22],safeColor(system.color),.85)
        text(x+8,h-21,system.name,2.95,ink)
        x+=length
      }
    }
  }
  line([14,h-17],[w-14,h-17],pale,.3)
  text(14,h-11,truncate(p.name,Math.floor((w-160)/2)),3.1,ink)
  if(hasSketch)text(w-124,h-11,'Эскизные линии · не для монтажа',2.7,'#704696')
  else if(provisional)text(w-124,h-11,'Черновик. Не для монтажа',2.85,'#954c22')
  text(w-14,h-11,date+'   /   Лист '+sheetNumber+' из '+sheetList.length,2.9,muted,'end')
  body.push('</g>')
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}mm" height="${h}mm" viewBox="0 0 ${w} ${h}" data-origin-x="${x0}" data-origin-y="${y0}" font-family="Studio Sans, DejaVu Sans, Arial, sans-serif">${body.join('')}</svg>`
}
