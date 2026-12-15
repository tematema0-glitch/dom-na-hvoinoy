import { fmt, linkedPoint, sketchPipeColor, type Point, type Project } from './model'
import { type Collector, circuitRoomTitle } from './house'
import { isConnected, loopRows, meters } from './floorSchedule'
import { draftMark, floorApproved } from './floorApproval'
import { type GraphEdge, type GraphNode, type Topology, buildTopology } from './topology'
export const xml=(s:unknown)=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!))
export const safeColor=(paint:string|undefined)=>paint&&/^#[a-f0-9]{6}$/i.test(paint)?paint:'#71829a'
type Datum={node:GraphNode;index:number;portPositions:Map<string,Point>;at:Point}
export type SchemeLayout={w:number;h:number;markup:string}
// Presentation only: a sketch can dock to a tube without adding a fitting or
// occupying a real port. Split the drawing edge, never the engineering network.
function withSketchDocks(p:Project,graph:Topology,system:string){
  const edges=graph.edges
  const tubeEdges=new Map<string,GraphEdge[]>()
  for(const edge of edges)if(edge.kind==='tube'&&edge.route&&(system==='all'||edge.layer===system)){
    const list=tubeEdges.get(edge.route)??[]
    list.push(edge);tubeEdges.set(edge.route,list)
  }
  const cuts=new Map<string,Map<number,[string,string]>>()
  const docks=new Set<string>()
  const contacts:GraphEdge[]=[]
  for(const pipe of p.pipes)if(pipe.sketch&&(system==='all'||pipe.layer===system)){
    const source=graph.network.routes.get(pipe.id)
    if(!source)continue
    for(const [side,link] of [['start',pipe.branchStart],['end',pipe.branchEnd]] as const){
      if(!link||link.pipe===pipe.id)continue
      const from=pipe.id+'/node/'+(side==='end'?source.points.length-1:0)+'/port'
      const dock=linkedPoint(p,link)
      if(!dock||!graph.ports.has(from))continue
      for(const edge of tubeEdges.get(link.pipe)??[]){
        if(!edge.id.startsWith(link.pipe+'/tube/'+link.segment+'/'))continue
        const A=graph.ports.get(edge.from)!,B=graph.ports.get(edge.to)!
        const d=B.at.map((x,i)=>x-A.at[i]),offset=dock.at.map((x,i)=>x-A.at[i])
        const squared=d.reduce((sum,x)=>sum+x*x,0)
        if(!squared)continue
        const fraction=d.reduce((sum,x,i)=>sum+x*offset[i],0)/squared
        if(fraction<-.00001||fraction>1.00001||Math.hypot(...offset.map((x,i)=>x-fraction*d[i]))>.25)continue
        const t=Math.round(Math.max(0,Math.min(1,fraction))*100000)
        const end=t===0?A:t===100000?B:undefined
        const id=end?.object??edge.id+'/sketch-dock/'+t
        if(end){
          // Do not turn a physical fitting into a sketch symbol.
          if(graph.nodes.get(id)?.kind!=='fitting')docks.add(id)
          contacts.push({id:from+'/dock',kind:'contact',from,to:end.id,route:pipe.id,layer:pipe.layer})
        }else{
          let node=graph.nodes.get(id)
          if(!node){
            node={id,kind:'junction',name:'Эскизный узел',ports:[],at:dock.at}
            graph.nodes.set(id,node);docks.add(id)
          }
          const port=(name:string)=>{
            const key=id+'/'+name
            if(!graph.ports.has(key)){
              node.ports.push(key)
              graph.ports.set(key,{...A,id:key,object:id,label:'Эскизный узел',at:dock.at})
            }
            return key
          }
          const split=cuts.get(edge.id)??new Map()
          split.set(t,[port('before'),port('after')]);cuts.set(edge.id,split)
          contacts.push({id:from+'/dock',kind:'contact',from,to:port(from),route:pipe.id,layer:pipe.layer})
        }
        break
      }
    }
  }
  graph.edges=edges.flatMap(edge=>{
    const split=cuts.get(edge.id)
    if(!split)return [edge]
    let from=edge.from
    const pieces:GraphEdge[]=[]
    for(const [t,[before,after]] of [...split].sort((a,b)=>a[0]-b[0])){
      pieces.push({...edge,id:edge.id+'/piece/'+t,from,to:before});from=after
    }
    return [...pieces,{...edge,from}]
  }).concat(contacts)
  return docks
}

export function schemeSvg(p:Project,system='all',fixed?:Record<string,Point>,selection:string[]=[]):SchemeLayout{
  if(system==='floor-heating')return heatingScheme(p)
  const graph=buildTopology(p),fittings=graph.network.fittings
  const sketchDocks=withSketchDocks(p,graph,system)
  const external=graph.edges.filter(e=>e.kind!=='internal'&&(system==='all'||e.layer===system))
  const getNode=(port:string)=>graph.ports.get(port)?.object
  const related=new Set(external.flatMap(e=>[getNode(e.from),getNode(e.to)]))
  // Plain pipe ends touching a unit are pass-through graph vertices, not open mouths.
  const contacts=new Set(external.filter(e=>e.kind==='contact').flatMap(e=>[e.from,e.to]))
  const visible=[...graph.nodes.values()].filter(n=>n.kind==='equipment'&&(system==='all'||related.has(n.id))||
    related.has(n.id)&&(sketchDocks.has(n.id)||n.kind==='free'&&!n.ports.some(k=>contacts.has(k))||n.kind==='fitting'&&fittings.some(f=>f.id===n.id&&['tee','reducer','inline','tap'].includes(f.kind))))
  const chosen=new Set(visible.map(n=>n.id))
  type Chained={a:string;b:string;routes:string[];forward?:boolean;diameter?:number;layer?:string}
  const adjacent=new Map<string,GraphEdge[]>()
  const walking=[...external,...graph.edges.filter(e=>e.kind==='internal'&&graph.nodes.get(getNode(e.from)??'')?.kind==='fitting'&&!chosen.has(getNode(e.from)??''))]
  for(const e of walking)for(const k of [e.from,e.to]){
    const q=adjacent.get(k)??[];q.push(e);adjacent.set(k,q)
  }
  const counted=new Set<string>(),links:Chained[]=[]
  for(const start of visible.flatMap(v=>v.ports)){
    for(const e of adjacent.get(start)??[]){
      if(counted.has(e.id))continue
      const queue=[{edge:e,port:start,prev:new Set<string>(),routes:[] as string[],forward:undefined as boolean|undefined,diameter:undefined as number|undefined,layer:undefined as string|undefined}]
      while(queue.length){
        const trail=queue.shift()!,edge=trail.edge
        if(trail.prev.has(edge.id))continue
        const target=edge.from===trail.port?edge.to:edge.from
        const path=new Set(trail.prev).add(edge.id)
        const routes=[...new Set([...trail.routes,...edge.route?[edge.route]:[]])]
        const forward=trail.forward??(edge.kind==='tube'?edge.from===trail.port:undefined)
        const diameter=trail.diameter??edge.diameter,layer=trail.layer??edge.layer
        if(chosen.has(getNode(target)??'')){
          if(start!==target&&[...path].some(id=>!counted.has(id))){
            path.forEach(id=>counted.add(id));links.push({a:start,b:target,routes,diameter,layer,forward})
          }
        }else for(const next of adjacent.get(target)??[])if(!path.has(next.id))queue.push({port:target,edge:next,prev:path,routes,diameter,layer,forward})
      }
    }
  }
  const sequence:GraphNode[]=[],pending=new Set(visible.map(n=>n.id))
  const edgesByNode=new Map<string,Set<string>>()
  for(const l of links){
    const a=getNode(l.a)!,b=getNode(l.b)!
    for(const [k,v] of [[a,b],[b,a]]){const values=edgesByNode.get(k)??new Set();values.add(v);edgesByNode.set(k,values)}
  }
  const rank=(n:GraphNode)=>(edgesByNode.get(n.id)?.size??0)+(p.units.find(u=>u.id===n.id)?.item.shape==='boiler'?10:0)
  const preferred=visible.filter(n=>n.kind==='equipment').sort((a,b)=>rank(b)-rank(a))
  for(const n of [...preferred,...visible]){
    if(!pending.has(n.id))continue
    const q=[n.id]
    while(q.length){
      const id=q.shift()!
      if(!pending.delete(id))continue
      sequence.push(graph.nodes.get(id)!)
      q.push(...edgesByNode.get(id)??[])
    }
  }
  const columns=sequence.length>20?6:sequence.length>11?5:4
  const dx=84,dy=75,header=37
  const layout=new Map<string,Datum>()
  for(const [i,node] of sequence.entries()){
    const pin=fixed?.[node.id]??p.scheme?.[node.id]
    const at:Point=Array.isArray(pin)&&pin.length===2&&pin.every(Number.isFinite)?pin:[42+i%columns*dx,header+38+Math.floor(i/columns)*dy]
    layout.set(node.id,{at,node,index:i+1,portPositions:new Map()})
  }
  // Place the connected ports on the side facing their opposite ends.
  for(const d of layout.values()){
    const sides:[string[],string[]]=[[],[]]
    for(const port of d.node.ports){
      const link=links.find(l=>l.a===port||l.b===port)
      if(!link)continue
      const other=layout.get(getNode(link.a===port?link.b:link.a)??'')
      if(!other)continue
      const delta=other.at[0]-d.at[0]
      sides[delta===0?(other.at[1]<d.at[1]?0:1):delta<0?0:1].push(port)
    }
    const half=d.node.kind==='equipment'?16:d.node.kind==='free'||sketchDocks.has(d.node.id)?2.5:8
    for(const [side,ids] of sides.entries())for(const [i,id] of ids.entries()){
      const y=(i-(ids.length-1)/2)*Math.min(3.8,(d.node.kind==='equipment'?17:6)/Math.max(1,ids.length-1))
      d.portPositions.set(id,[d.at[0]+(side?half:-half),d.at[1]+y])
    }
  }
  const w=Math.max(350,columns*dx, ...[...layout.values()].map(n=>n.at[0]+43))
  const h=Math.max(210,header+Math.ceil(sequence.length/columns)*dy+32,...[...layout.values()].map(n=>n.at[1]+66))
  const raw:string[]=[]
  const text=(x:number,y:number,v:unknown,size=3.3,anchor='start',color='#283b53')=>{
    raw.push(`<text x="${x}" y="${y}" text-anchor="${anchor}" fill="${color}" font-size="${size}">${xml(v)}</text>`)
  }
  const line=(a:Point,b:Point,c='#456383',width=.46,dash='')=>raw.push(`<line x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}" stroke="${c}" stroke-width="${width}" ${dash?'stroke-dasharray="'+dash+'"':''}/>`)
  raw.push(`<rect width="${w}" height="${h}" fill="#fff"/><rect x="7" y="7" width="${w-14}" height="${h-14}" fill="none" stroke="#abb8ca" stroke-width=".32"/>`)
  text(15,18,'BOILER ROOM STUDIO  /  ИНЖЕНЕРНЫЕ СИСТЕМЫ',4.1,'start','#2456ca')
  text(15,27,'Принципиальная схема · '+p.name.slice(0,55),6)
  text(w-15,26,system==='all'?'Все системы':p.layers.find(l=>l.id===system)?.name??'',3.7,'end')
  const openCount=visible.filter(n=>n.kind==='free'&&!sketchDocks.has(n.id)).length,detached=visible.filter(n=>n.kind==='equipment'&&!edgesByNode.has(n.id)).length
  text(w-15,17,'Свободных концов '+openCount+'   /   Без связей '+detached,3.2,'end',openCount||detached?'#9b4c23':'#196957')
  line([15,32],[w-15,32],'#91a7bd',.25)
  if(!sequence.length)text(w/2,h/2,'Добавьте оборудование и соединения',5,'middle','#64758b')
  const drawn:[Point,Point][]=[],labelSlots:Point[]=[]
  function chooseChannel(a:Point,b:Point,A:Datum,B:Datum){
    const margin=4
    let best=Infinity,selected=Math.max(header+4,Math.min(a[1],b[1])-24)
    const obstructions=[...layout.values()]
    for(let y=header+margin;y<h-36;y+=4){
      if(Math.abs(a[1]-y)<4||Math.abs(b[1]-y)<4)continue
      const x1=Math.min(a[0],b[0]),x2=Math.max(a[0],b[0])
      const clip=obstructions.reduce((n,q)=>{
        const [x,c]=q.at,wide=q.node.kind==='equipment'?18:10
        const top=c-(q.node.kind==='equipment'?14:7), bottom=c+(q.node.kind==='equipment'?30:14)
        const touchesBody=x1<x+wide&&x2>x-wide&&y>top&&y<c+12
        const touchesText=x1<x+34&&x2>x-34&&y>=c+6&&y<bottom
        const crossesBody=q!==A&&q!==B&&[a,b].some(v=>Math.abs(v[0]-x)<wide&&Math.max(v[1],y)>top&&Math.min(v[1],y)<bottom)
        return n+Number(touchesBody||touchesText||crossesBody)
      },0)
      const crossings=drawn.reduce((n,[u,v])=>n+Number(Math.abs(u[0]-v[0])<.1&&u[0]>x1&&u[0]<x2&&y>Math.min(u[1],v[1])&&y<Math.max(u[1],v[1]))+
        Number(Math.abs(u[1]-v[1])<1.6&&x1<Math.max(u[0],v[0])&&x2>Math.min(u[0],v[0])&&Math.abs(y-u[1])<2.4)*4+
        Number(Math.abs(u[1]-v[1])<.1&&[a,b].some(q=>q[0]>Math.min(u[0],v[0])&&q[0]<Math.max(u[0],v[0])&&u[1]>Math.min(q[1],y)&&u[1]<Math.max(q[1],y))),0)
      const score=clip*390+crossings*36+Math.abs(a[1]-y)+Math.abs(b[1]-y)
      if(score<best){best=score;selected=y}
    }
    drawn.push([a,[a[0],selected]],[[a[0],selected],[b[0],selected]],[[b[0],selected],b])
    return selected
  }
  for(const [i,l] of links.entries()){
    const A=layout.get(getNode(l.a)??''),B=layout.get(getNode(l.b)??'')
    const a=A?.portPositions.get(l.a),b=B?.portPositions.get(l.b)
    if(!A||!B||!a||!b)continue
    const stub=(d:Datum,pin:Point):Point=>{
      const side=pin[0]>d.at[0]?1:-1
      const connected=[...d.portPositions.values()].filter(pt=>Math.sign(pt[0]-d.at[0])===side)
      const reach=32+Math.min(7,connected.indexOf(pin)*2.1)
      return [d.at[0]+side*reach,pin[1]]
    }
    const start=stub(A,a),end=stub(B,b)
    const y=chooseChannel(start,end,A,B)
    const sketch=l.routes.some(r=>graph.network.routes.get(r)?.pipe.sketch)
    const C=sketch?sketchPipeColor:safeColor(p.layers.find(z=>z.id===l.layer)?.color)
    const points:Point[]=[a,start,[start[0],y],[end[0],y],end,b]
    const highlighted=l.routes.some(r=>selection.includes(r))||selection.includes(A.node.id)||selection.includes(B.node.id)
    if(l.routes.length)raw.push(`<g data-route="${xml(l.routes[0])}"><title>${xml(A.node.name)} → ${xml(B.node.name)}</title>`)
    if(selection.length||fixed)raw.push(`<polyline points="${points.map(v=>v.join(',')).join(' ')}" fill="none" stroke="#3268ee" stroke-opacity="${highlighted?.18:0}" stroke-width="4" pointer-events="stroke"/>`)
    raw.push(`<polyline points="${points.map(v=>v.join(',')).join(' ')}" fill="none" stroke="white" stroke-width="1.55"/><polyline points="${points.map(v=>v.join(',')).join(' ')}" fill="none" stroke="${C}" stroke-width="${highlighted?1.15:.66}" ${sketch?'stroke-dasharray="2 .85"':''}/>`)
    if(!sketch&&l.diameter&&Math.abs(start[0]-end[0])>13){
      const mid=(start[0]+end[0])/2
      for(const x of [mid,mid+11,mid-11,mid+21,mid-21]){
        if(x<Math.min(start[0],end[0])+4||x>Math.max(start[0],end[0])-4||labelSlots.some(q=>Math.abs(q[0]-x)<10&&Math.abs(q[1]-y)<3))continue
        labelSlots.push([x,y]);text(x,y-1.45,'Ø'+l.diameter,2.85,'middle','#344f72');break
      }
    }
    const rp=p.pipes.find(q=>q.id===l.routes[0])
    if(rp?.flow&&l.forward!==undefined){
      const m=(start[0]+end[0])/2,sgn=(end[0]>=start[0]?1:-1)*(l.forward===(rp.flow==='forward')?1:-1)
      if(Math.abs(start[0]-end[0])>10)raw.push(`<path d="M${m+sgn*2},${y} L${m-sgn*2},${y-1.3} L${m-sgn*2},${y+1.3} Z" fill="${C}"/>`)
    }
    if(l.routes.length)raw.push('</g>')
  }
  for(const d of layout.values()){
    const {node,at:[x,y]}=d,part=fittings.find(f=>f.id===node.id),num=p.units.findIndex(u=>u.id===node.id)+1
    const owner=node.kind==='equipment'?node.id:part?.route??external.find(e=>node.ports.includes(e.from)||node.ports.includes(e.to))?.route
    raw.push(`<g data-node="${xml(node.id)}" data-x="${x}" data-y="${y}" ${owner?'data-owner="'+xml(owner)+'"':''}><title>${xml(node.name)}</title>`)
    if(owner&&selection.includes(owner))raw.push(`<rect x="${x-19}" y="${y-13}" width="38" height="26" rx="3" fill="#d9e8ff" stroke="#2b5fe5" stroke-width=".75"/>`)
    if(node.kind==='equipment'){
      raw.push(`<rect x="${x-16}" y="${y-11}" width="32" height="22" rx="1" fill="#fff" fill-opacity=".92"/>`)
      const unit=p.units.find(u=>u.id===node.id)
      const shape=unit?.item.shape
      if(shape==='pump'||shape==='group')raw.push(`<circle cx="${x}" cy="${y}" r="7.4" stroke="#365e8a" fill="none" stroke-width=".55"/>`)
      if(shape==='boiler'||shape==='cascade')raw.push(`<rect x="${x-7}" y="${y-7}" width="14" height="14" stroke="#365e8a" stroke-width=".58" fill="none"/>`)
      if(shape==='exchanger')raw.push(`<path d="M${x-5} ${y-7}h10v14h-10Z" fill="none" stroke="#365e8a" stroke-width=".45"/>`)
      for(const [id,pin] of d.portPositions)if(external.some(e=>e.from===id||e.to===id))line(pin,[pin[0]<x?x-8.5:x+8.5,pin[1]],'#748899',.35)
      if(shape==='gauge'||shape==='sensor')raw.push(`<circle cx="${x}" cy="${y}" r="6" fill="none" stroke="#365e8a" stroke-width=".5"/>`)
      const path=shape==='gauge'||shape==='sensor'?`M${x},${y}l4,-3M${x},${y+6}v2`:
        shape==='valve'||shape==='mixer'?`M${x-6},${y-4}l12,8v-8l-12,8ZM${x},${y}v-6m-3,0h6`:
        shape==='entry'?`M${x-7},${y}H${x+6}M${x-4},${y-4}V${y+4}M${x},${y-3}L${x+5},${y}L${x},${y+3}`:
        shape==='electrical'?`M${x+2},${y-7}L${x-4},${y+1}H${x}L${x-2},${y+7}L${x+5},${y-2}H${x+1}Z`:
        shape==='separator'?`M${x-7},${y-4}h4v-3h6v3h4m-14,8h4v3h6v-3h4M${x-3},${y-4}v8m6-8v8`:
        shape==='tank'||shape==='column'?`M${x-4},${y-7}Q${x},${y-10} ${x+4},${y-7}V${y+7}Q${x},${y+10} ${x-4},${y+7}Z`:
        shape==='pump'||shape==='group'?`M${x-3},${y-5} L${x+5},${y} L${x-3},${y+5}Z`:
        shape==='exchanger'?`M${x-7},${y+4} L${x-4},${y-4} L${x},${y+4} L${x+4},${y-4} L${x+7},${y+4}`:
        shape==='filter'?`M${x-5},${y-5} L${x+5},${y-5} L${x+2},${y+6} L${x-2},${y+6}Z`:
        shape==='manifold'?`M${x-8},${y}H${x+8}M${x-5},${y}v-5M${x},${y}v-5M${x+5},${y}v-5`:
        `M${x-5},${y+5} L${x-1},${y-5} L${x+2},${y+1} L${x+5},${y-3} V${y+5}Z`
      raw.push(`<path d="${path}" stroke="#365e8a" stroke-width=".7" fill="none"/>`)
      text(x-14,y-6,'№'+num,2.9)
      const words=node.name.split(' '),lines=['']
      for(const word of words){if((lines.at(-1)!+' '+word).length>28&&lines.length<2)lines.push(word);else lines[lines.length-1]=(lines.at(-1)!+' '+word).trim()}
      lines.forEach((v,i)=>text(x,y+16+i*4,v.slice(0,33),3.3,'middle'))
      const routes=graph.edges.filter(e=>e.kind==='internal'&&getNode(e.from)===node.id)
      const internalNames=[...new Set(routes.map(e=>e.label))].filter(Boolean)
      if(internalNames.length>1)text(x,y+25,internalNames.map(n=>n?.split(' ')[0]).join(' / ').slice(0,39),2.6,'middle','#627c95')
      if(!d.portPositions.size)text(x+14,y-6,'—',3,'end','#b25d25')
    }else if(sketchDocks.has(node.id)){
      raw.push(`<circle data-sketch-dock="true" cx="${x}" cy="${y}" r="2.8" fill="${sketchPipeColor}"/>`)
      text(x,y+9,'Эскизный узел',2.8,'middle',sketchPipeColor)
    }else if(node.kind==='free'){
      text(x,y+9,'Свободный конец',2.8,'middle','#9b4c23')
      raw.push(`<circle cx="${x}" cy="${y}" r="2.5" stroke="#71839a" stroke-width=".55" fill="white"/>`)
    }else{
      raw.push(`<rect x="${x-8}" y="${y-4.5}" width="16" height="9" rx="1.6" fill="#fff" stroke="#71839a" stroke-width=".5"/>`)
      if(part?.kind==='tee'||part?.kind==='tap'){
        line([x-5,y],[x+5,y]);line([x,y],[x,y-3])
        raw.push(`<circle cx="${x}" cy="${y}" r="1" fill="#365e8a"/>`)
      }else if(part?.kind==='reducer')raw.push(`<path d="M${x-4},${y-2.5} L${x+4},${y-1} V${y+1} L${x-4},${y+2.5} Z" fill="none" stroke="#365e8a" stroke-width=".5"/>`)
      else raw.push(`<path d="M${x-4},${y-2.7} L${x+4},${y+2.7} V${y-2.7} L${x-4},${y+2.7} Z" fill="none" stroke="#365e8a" stroke-width=".5"/>`)
      text(x,y+9,part?.kind==='tee'?(part.mouths[0].diameter===part.mouths[2]?.diameter?'Тройник':'Тройник (ред.)'):part?.kind==='reducer'?'Редукция':node.name.slice(0,24),2.9,'middle')
    }
    for(const [id,a] of d.portPositions)if(external.some(e=>e.from===id||e.to===id)){
      const port=graph.ports.get(id)!
      raw.push(`<circle cx="${a[0]}" cy="${a[1]}" r=".72" fill="#44678f"><title>${xml(port.label)} Ø${port.diameter}</title></circle>`)
    }
    raw.push('</g>')
  }
  let footerX=15
  for(const l of p.layers.filter(l=>links.some(k=>k.layer===l.id))){
    line([footerX,h-16],[footerX+6,h-16],safeColor(l.color),.8)
    text(footerX+8,h-14.9,l.name,3)
    footerX+=Math.max(40,18+l.name.length*1.85)
  }
  text(w-15,h-11,links.some(l=>l.routes.some(r=>graph.network.routes.get(r)?.pipe.sketch))?'Без масштаба · Пунктир: эскиз, не для монтажа':'Без масштаба · Фактические связи модели',3,'end')
  return {w,h,markup:`<svg xmlns="http://www.w3.org/2000/svg" width="${w}mm" height="${h}mm" viewBox="0 0 ${w} ${h}" font-family="Studio Sans, DejaVu Sans, Arial, sans-serif">${raw.join('')}</svg>`}
}


type ManifoldBlock={col:Collector;first:number;last:number}
const manifoldHeight=(block:ManifoldBlock)=>(block.last-block.first+1)*13+26
export function floorCollectorSheets(p:Project):SchemeLayout[]{
  const pages:ManifoldBlock[][]=[[]]
  let height=0
  for(const col of p.house?.collectors??[]){
    for(let first=1;first<=col.ways;first+=8){
      const block={col,first,last:Math.min(col.ways,first+7)},size=manifoldHeight(block)
      if(height+size>146){pages.push([]);height=0}
      pages.at(-1)!.push(block);height+=size
    }
  }
  return pages.map((blocks,i)=>heatingScheme(p,blocks,{i,count:pages.length}))
}
function heatingScheme(p:Project,blocks?:ManifoldBlock[],page?:{i:number;count:number}):SchemeLayout{
  const h=p.house,rows=h?loopRows(h):[],w=297
  const groups=blocks??(h?.collectors??[]).map(col=>({col,first:1,last:col.ways}))
  const ht=page?210:Math.max(210,67+groups.reduce((n,b)=>n+manifoldHeight(b),0)),labels:string[]=[]
  const text=(x:number,y:number,v:unknown,size=3.2,color='#294258')=>labels.push(`<text x="${x}" y="${y}" font-size="${size}" fill="${color}">${xml(v)}</text>`)
  const path=(d:string,color:string,dash='')=>labels.push(`<path d="${d}" stroke="${color}" stroke-width=".55" fill="none" ${dash?'stroke-dasharray="'+dash+'"':''}/>`)
  labels.push(`<rect width="${w}" height="${ht}" fill="#fff"/><rect x="7" y="7" width="${w-14}" height="${ht-14}" fill="none" stroke="#abc" stroke-width=".3"/>`)
  text(14,16,'BOILER ROOM STUDIO · 3.3.1',4,'#326398');text(14,26,'Подключения коллекторов тёплого пола',5.7)
  text(14,32,p.name,3.2)
  const approved=floorApproved(h)
  text(182,32,approved?'Геометрический выпуск утверждён':draftMark,3.1,approved?'#29715c':'#92391c')
  let y=40
  if(!groups.length)text(14,y+12,'Установите коллекторы и назначьте пары контуров в разделе «Тёплый пол».')
  for(const {col,first,last} of groups){
    const red='#b35141',blue='#346f97'
    text(14,y+1,col.name+' · '+col.thread+' · отметки '+fmt(col.height)+' / '+fmt(col.returnHeight??col.height)+' мм',3.75)
    text(15,y+7,'Подача',2.8,red);text(40,y+7,'Обратка',2.8,blue)
    const a=y+11,b=a+(last-first+1)*13
    path(`M23 ${a}V${b}`,red);path(`M48 ${a}V${b}`,blue)
    for(let i=first;i<=last;i++){
      const Y=a+(i-first+1)*13-6,r=rows.find(r=>r.c.collector===col.id&&r.c.way===i)
      text(14,Y+1,i,2.8)
      if(!r){
        path(`M23 ${Y}h5m20 0h5`,'#8a9daf','2 1')
        text(67,Y+1,'Резерв / нет назначения',2.8,'#708395');continue
      }
      const ok=isConnected(r),dash=ok?'':'1.4 1'
      path(`M23 ${Y-2}H60`,red,dash);path(`M48 ${Y+2}H60`,blue,dash)
      path(`M60 ${Y-2}h21a2 2 0 0 1 0 4H60`,safeColor(r.c.color),dash)
      text(89,Y+1,r.c.name+' · '+circuitRoomTitle(r.c,r.level).slice(0,47)+' · Ø'+r.c.settings.diameter+(ok?' · '+meters(r.trace.total)+' м':' · проверить подводки'),3)
    }
    y=b+15
  }
  const rest=rows.filter(r=>!r.c.collector||!r.c.way)
  if(rest.length&&(!page||page.i===page.count-1)){
    const note=rest.length>12?rest.length+' · см. ведомость':rest.map(r=>r.c.name).join(', ')
    text(14,page?188:y+8,'Контуры без назначения · '+note,2.85)
  }
  text(14,ht-13,'Схема подключений · без масштаба',2.9)
  if(page)text(w-38,ht-13,'Лист '+(page.i+1)+' / '+page.count,2.9)
  return {w,h:ht,markup:`<svg xmlns="http://www.w3.org/2000/svg" width="${w}mm" height="${ht}mm" viewBox="0 0 ${w} ${ht}" font-family="Studio Sans, DejaVu Sans, Arial, sans-serif">${labels.join('')}</svg>`}
}
