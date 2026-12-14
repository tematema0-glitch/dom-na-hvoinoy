import { type Pipe, type Project, type Vec, distance, matchingNodeIds, pipePoints, segmentDiameter, uid } from './model'
import { type OffsetRoute, type Workplane, axes, mul, offsetPath, parallelRoute } from './routing'
import { check } from './validation'

export const offsetDirections=['X+','X−','Y+','Y−','Z+','Z−']
export function offsetVector(direction:string):Vec{
  return mul(axes['XYZ'.indexOf(direction[0])],direction[1]==='+'?1:-1)
}

export function groupRoutes(p:Project,pipe:Pipe,opt:OffsetRoute,count:number,linked=true) {
  const result:Pipe[]=[]
  const sourceIds=matchingNodeIds(pipe).slice(opt.start,opt.end+2)
  for(let i=1;i<count;i++){
    const gap=opt.distance*i
    const copy=parallelRoute(p,pipe,{...opt,distance:gap},uid())
    if(copy.points.length<2)return []
    if(linked)copy.parallel={
      parent:pipe.id,start:opt.start,end:opt.end,distance:gap,direction:opt.direction,
      whole:opt.start===0&&opt.end===pipe.points.length-2,nodes:sourceIds
    }
    result.push(copy)
  }
  return result
}

export function groupIssue(p:Project,pipe:Pipe,copies:Pipe[]){
  if(!copies.length)return 'Выберите направление поперёк первого участка или уменьшите межосевое расстояние.'
  const draft={...p,pipes:[...p.pipes.filter(l=>l.id!==pipe.id),pipe,...copies]}
  const ids=new Set(copies.map(c=>c.id))
  const issue=check(draft,undefined,false).find(w=>
    (ids.has(w.id)||!!w.other&&ids.has(w.other))&&
    ['collision','geometry','clearance','compatibility','missing'].includes(w.kind))
  return issue?.text
}

export function draftParallels(p:Project,pipe:Pipe,plane:Workplane,validate=true):Pipe[]{
  if(plane.mode!=='parallel'||pipe.points.length<2)return []
  const paired:Record<string,string>={supply:'return',return:'supply',cold:'hot',hot:'cold'}
  const layer=plane.companionLayer??paired[pipe.layer]??pipe.layer
  if(!p.layers.some(l=>l.id===layer&&!l.locked))return []
  const copies=groupRoutes(p,pipe,{
    start:0,end:pipe.points.length-2,direction:offsetVector(plane.shift??'Z+'),
    distance:plane.gap??100,diameter:segmentDiameter(pipe,0),layer
  },plane.count??2)
  return validate&&groupIssue(p,pipe,copies)?[]:copies
}

/** Rebuild free linked copies within the same transaction as the parent edit.
 * If an anchored or occupied section would disappear, leave its geometry intact. */
export function syncParallelRoutes(project:Project,previousProject?:Project){
  const lines=new Map(project.pipes.map(l=>[l.id,l]))
  const oldLines=new Map(previousProject?.pipes.map(l=>[l.id,l]))
  const visited=new Set<string>()
  function update(pipe:Pipe){
    const link=pipe.parallel
    if(!link||visited.has(pipe.id))return
    visited.add(pipe.id)
    if(project.layers.find(l=>l.id===pipe.layer)?.locked)return
    const source=lines.get(link.parent)
    if(!source||source===pipe){delete pipe.parallel;return}
    update(source)
    const oldSource=oldLines.get(source.id),oldCopy=oldLines.get(pipe.id)
    if(previousProject&&oldSource&&oldCopy&&JSON.stringify(oldCopy.parallel)===JSON.stringify(link)&&
      JSON.stringify(matchingNodeIds(source))===JSON.stringify(matchingNodeIds(oldSource))&&
      JSON.stringify(pipePoints(project,source))===JSON.stringify(pipePoints(previousProject,oldSource)))return
    const ids=matchingNodeIds(source)
    const oldKeys=link.nodes
    const start=link.whole?0:oldKeys?ids.indexOf(oldKeys[0]):link.start
    const stop=link.whole?ids.length-1:oldKeys?ids.indexOf(oldKeys.at(-1)!):link.end+1
    if(start<0||stop<=start||stop>=ids.length)return
    const points=offsetPath(pipePoints(project,source).slice(start,stop+1),link.direction,link.distance)
    if(!points.length)return
    const previous=pipePoints(project,pipe)
    if((pipe.start||pipe.branchStart)&&distance(previous[0],points[0])>.1)return
    if((pipe.end||pipe.branchEnd)&&distance(previous.at(-1)!,points.at(-1)!)>.1)return
    const keys=ids.slice(start,stop+1)
    if(keys.length!==previous.length||oldKeys&&keys.some((key,i)=>oldKeys[i]!==key)){
      const branches=project.pipes.some(l=>l.branchStart?.pipe===pipe.id||l.branchEnd?.pipe===pipe.id)
      if(branches||pipe.inline?.length||Object.keys(pipe.fittingsAt??{}).length)return
      const priorNodes=matchingNodeIds(pipe)
      pipe.nodeIds=keys.map(key=>priorNodes[oldKeys?.indexOf(key)??-1]??uid())
      const sizes=keys.slice(0,-1).map((key,i)=>{
        const index=oldKeys?.indexOf(key)??i
        return segmentDiameter(pipe,index<0?Math.max(0,i-1):index)
      })
      pipe.diameters=sizes
    }
    pipe.points=points
    pipe.parallel={...link,start,end:stop-1,nodes:keys}
  }
  project.pipes.forEach(update)
}

export function outOfSync(p:Project,pipe:Pipe){
  const link=pipe.parallel
  if(!link)return false
  const source=p.pipes.find(l=>l.id===link.parent)
  if(!source)return true
  const path=pipePoints(p,source)
  const target=offsetPath(link.whole?path:path.slice(link.start,link.end+2),link.direction,link.distance)
  const actual=pipePoints(p,pipe)
  return actual.length!==target.length||actual.some((a,i)=>distance(a,target[i])>.1)
}
