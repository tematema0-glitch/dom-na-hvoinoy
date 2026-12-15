import { type Anchor, type Pipe, type PipeLink, type Project, type Vec, anchorFor, anchored, dimensionPipeLink, resolveDimensionPoint, matchingNodeIds, distance, portVector, linkedPoint, pipePoints, segmentDiameter } from './model'
import { type Fitting, type Network, planNetwork } from './engineering'
import { portMatch } from './connections'

export type GraphPort={
  id:string; object:string; label:string; at:Vec; direction:Vec; diameter:number; type:string;
  dn?:number; thread?:string; system?:string; insertion?:number; status:'connected'|'free'|'reserve'|'unused'
}
export type GraphNode={id:string;kind:'equipment'|'fitting'|'free'|'junction'; name:string;ports:string[];at:Vec; item?:string}
export type GraphEdge={id:string;from:string;to:string;kind:'tube'|'contact'|'internal';route?:string;diameter?:number; layer?:string;label?:string}
export type Topology={nodes:Map<string,GraphNode>;ports:Map<string,GraphPort>;edges:GraphEdge[];network:Network}
export const unitPortId=(unit:string,pin:string)=>unit+'/'+pin
export function buildTopology(p:Project,network=planNetwork(p)):Topology{
  const nodes=new Map<string,GraphNode>(),ports=new Map<string,GraphPort>(),edges:GraphEdge[]=[]
  const used=new Set<string>()
  const connect=(e:GraphEdge)=>{
    edges.push(e)
    if(e.kind!=='internal'&&!network.routes.get(e.route??'')?.pipe.sketch){used.add(e.from);used.add(e.to)}
  }
  for(const u of p.units){
    const ids=u.item.ports.map((port,i)=>{
      const local=port.id??'port-'+i,id=unitPortId(u.id,local),pin=anchored(p,anchorFor(u,i))!
      ports.set(id,{id,object:u.id,label:port.name,at:pin.at,direction:portVector(u,port),diameter:port.diameter,
        type:port.type??'Не указан',dn:port.dn,thread:port.thread,system:port.connectionSystem??port.system,insertion:port.insertion,
        status:port.status==='reserve'||port.status==='unused'?port.status:'free'})
      return id
    })
    nodes.set(u.id,{id:u.id,kind:'equipment',name:u.name??u.item.name,ports:ids,at:u.at,item:u.item.id})
    for(const path of u.item.paths??[]){
      const ps=path.ports.map(port=>unitPortId(u.id,port)).filter(id=>ports.has(id))
      for(let i=1;i<ps.length;i++)connect({id:u.id+'/'+path.id+'/'+i,kind:'internal',from:ps[0],to:ps[i],label:path.name})
    }
  }
  const location=new Map<string,{id:string;at:Vec;segment:number}[]>()
  function addFit(f:Fitting){
    const keys=f.mouths.map((m,i)=>{
      const id=f.id+'/'+i
      ports.set(id,{id,object:f.id,label:f.name,at:m.at,direction:m.direction,diameter:m.diameter,
        type:network.routes.get(m.route??f.route)?.pipe.joint??'Не указан',system:f.system,insertion:m.insertion,status:'free'})
      if(m.route!==undefined&&m.segment!==undefined){
        const list=location.get(m.route)??[]
        list.push({id,at:m.at,segment:m.segment});location.set(m.route,list)
      }
      return id
    })
    if(f.devicePort){
      const id=f.id+'/device'
      ports.set(id,{id,object:f.id,label:f.name,at:f.devicePort,direction:[0,0,0],diameter:f.spec?.diameters.at(-1)??f.mouths[0]?.diameter??0,type:f.kind==='thread'?'Резьба':'Разъёмное',status:'free'})
      keys.push(id)
    }
    nodes.set(f.id,{id:f.id,kind:'fitting',name:f.name,ports:keys,at:f.at,item:f.component?.item.id})
    if(f.kind!=='cap')for(let i=1;i<keys.length;i++)connect({id:f.id+'/internal/'+i,kind:'internal',from:keys[0],to:keys[i],route:f.route})
  }
  for(const f of network.fittings)addFit(f)
  for(const route of network.routes.values()){
    const {pipe,points,spans}=route
    const locate=(at:Vec,segment:number,edgeName:string,terminal:'a'|'b',d:number)=>{
      const mouth=location.get(pipe.id)?.find(f=>f.segment===segment&&distance(at,f.at)<.3)
      if(mouth)return mouth.id
      const pointId=points.findIndex(pt=>distance(pt,at)<.2)
      const unresolved=pointId>0&&pointId<points.length-1&&network.issues.some(w=>w.id===pipe.id&&w.at&&distance(w.at,at)<.2&&w.kind!=='open')
      const node=pipe.id+(pointId>=0&&!unresolved?'/node/'+pointId:'/cut/'+edgeName+'/'+terminal)
      const id=node+'/port'
      if(!ports.has(id)){
        const end=unresolved||pointId===0||pointId===points.length-1
        ports.set(id,{id,object:node,label:end?'Конец':'Ось трассы',at,direction:[0,0,0],diameter:d,type:'Труба',status:'free'})
        nodes.set(node,{id:node,kind:end?'free':'junction',name:end?'Свободный конец':'Точка трассы',ports:[id],at})
      }
      return id
    }
    for(const [i,g] of spans.entries()){
      const tag=g.segment+'/'+i
      connect({id:pipe.id+'/tube/'+tag,from:locate(g.a,g.segment,tag,'a',g.diameter),to:locate(g.b,g.segment,tag,'b',g.diameter),
        kind:'tube',route:pipe.id,diameter:g.diameter,layer:pipe.layer,label:pipe.label})
    }
    for(const i of [0,1]){
      const key=i?'end':'start',a=i?pipe.end:pipe.start, pin=anchored(p,a)
      if(!pin||!points.length)continue
      const pinId=unitPortId(pin.u.id,pin.pin.id??'port-'+pin.index)
      const d=segmentDiameter(pipe,i?points.length-2:0)
      const match=portMatch(pipe,pin.pin,d)
      const mismatch=pipe.smart&&match.status==='adapter'
      const invalid=network.issues.some(issue=>issue.id===pipe.id&&
        (issue.kind==='compatibility'||issue.kind==='geometry'||issue.kind==='missing')&&
        issue.at&&distance(issue.at,pin.at)<.3)
      if(pipe.sketch&&match.status==='blocked'||invalid||pipe.smart&&(match.status==='blocked'||match.status==='unknown'))continue
      const f=nodes.get(pipe.id+'/'+key)
      const plain=pipe.id+'/node/'+(i?points.length-1:0)+'/port'
      if(f?.ports.includes(f.id+'/device'))connect({id:pipe.id+'/'+key+'/contact',kind:'contact',from:f.id+'/device',to:pinId,route:pipe.id,layer:pipe.layer})
      else if(!mismatch&&ports.has(plain))connect({id:pipe.id+'/'+key+'/contact',kind:'contact',from:plain,to:pinId,route:pipe.id,layer:pipe.layer})
    }
  }
  for(const [id,port] of ports)if(used.has(id))port.status='connected'
  return {nodes,ports,edges,network}
}

export function pipeConnections(p:Project,id:string){
  return p.pipes.flatMap(pipe=>['start','end'].flatMap(edge=>{
    const pin=pipe[edge as 'start'|'end']
    return pin?.unit===id?[{pipe,edge:edge as 'start'|'end',anchor:pin,port:anchored(p,pin)?.pin,at:pipePoints(p,pipe)[edge==='start'?0:pipe.points.length-1]}]:[]
  }))
}
export function isPortTaken(p:Project,a:Anchor,ignore?:string){
  const q=anchored(p,a)
  if(!q)return false
  return p.pipes.some(pipe=>!pipe.sketch&&pipe.id!==ignore&&[pipe.start,pipe.end].some(pin=>{
    const b=anchored(p,pin)
    return b?.u.id===q.u.id&&b.index===q.index
  }))
}
export function detachPipeEnd(p:Project,pipe:Pipe,edge:'start'|'end'){
  const pts=pipePoints(p,pipe),i=edge==='start'?0:pts.length-1,key=edge==='start'?'branchStart':'branchEnd'
  pipe.points[i]=pts[i];delete pipe[edge];delete pipe[key]
}
export function pipeRelinks(project:Project,source:Pipe,replacement:Pipe,resolve:(old:PipeLink,at:Vec)=>PipeLink|undefined){
  for(const l of project.pipes)if(l.id!==source.id)for(const end of ['branchStart','branchEnd'] as const){
    const link=l[end]
    if(link?.pipe!==source.id)continue
    const old=linkedPoint(project,link)
    if(old){const at=old.at;l.points[end==='branchStart'?0:l.points.length-1]=at;l[end]=resolve(link,at)}
  }
  const ids=matchingNodeIds(replacement)
  const oldIds=matchingNodeIds(source)
  for(const dim of project.dimensions??[])for(const ref of [dim.a,dim.b]){
    if(ref.pipe?.pipe!==source.id)continue
    const old=dimensionPipeLink(source,ref.pipe)
    const where=old&&linkedPoint(project,old)
    if(!old||!where)continue
    const point=resolveDimensionPoint(project,ref)
    if(point)ref.point=point
    const next=resolve(old,where.at)
    if(!next||!ids[next.segment]||!ids[next.segment+1]){
      // Retain the real old pair and the last visible position if it no longer exists.
      ref.pipe.nodes??=[oldIds[old.segment],oldIds[old.segment+1]]
      continue
    }
    ref.pipe={...ref.pipe,...next,nodes:[ids[next.segment],ids[next.segment+1]]}
  }
  const index=project.pipes.findIndex(pipe=>pipe.id===source.id)
  if(index>=0)project.pipes[index]=replacement
}
