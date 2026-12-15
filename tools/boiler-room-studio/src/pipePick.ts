import { distance, fmt, linkedPoint, segmentDiameter, type PipeLink, type Point, type Project } from './model'

export type ScreenEnd={xy:Point;weight?:number}
export function projectedPipeLink(pointer:Point,a:ScreenEnd,b:ScreenEnd,link:PipeLink,to:number,tolerance:number):PipeLink|undefined{
  const dx=b.xy[0]-a.xy[0],dy=b.xy[1]-a.xy[1],sq=dx*dx+dy*dy
  const wa=a.weight??1,wb=b.weight??1
  if(!Number.isFinite(sq)||sq<3||wa<=0||wb<=0)return
  const t=Math.max(0,Math.min(1,((pointer[0]-a.xy[0])*dx+(pointer[1]-a.xy[1])*dy)/sq))
  if(Math.hypot(a.xy[0]+t*dx-pointer[0],a.xy[1]+t*dy-pointer[1])>tolerance)return
  // Convert the position on screen to the corresponding point in the original span.
  const fraction=t*wa/((1-t)*wb+t*wa)
  return {...link,fraction:link.fraction+(to-link.fraction)*fraction}
}
export function pipeInsertionChoices(p:Project,links:PipeLink[]){
  const unique=new Map<string,ReturnType<typeof describePipeLink>>()
  for(const link of links){
    const key=link.pipe+'/'+link.segment
    if(unique.has(key))continue
    const choice=describePipeLink(p,link)
    if(choice&&!p.pipes.some(l=>l.id===link.pipe&&l.sketch)&&choice.layer?.visible!==false&&!choice.layer?.locked)unique.set(key,choice)
  }
  return [...unique.values()].filter(choice=>choice!==undefined).sort((a,b)=>
    a.name.localeCompare(b.name,'ru')||a.layerName.localeCompare(b.layerName,'ru')||
    a.at[0]-b.at[0]||a.at[1]-b.at[1]||a.at[2]-b.at[2]||a.link.pipe.localeCompare(b.link.pipe)||a.link.segment-b.link.segment)
}
export function describePipeLink(p:Project,link:PipeLink){
  const hit=linkedPoint(p,link)
  if(!hit||distance(hit.a,hit.b)<6)return
  const layer=p.layers.find(l=>l.id===hit.parent.layer)
  return {link,layer,layerName:layer?.name??'Без слоя',name:hit.parent.label?.trim()||hit.parent.name,
    at:hit.at,diameter:segmentDiameter(hit.parent,link.segment)}
}
export function pipeLinkLabel(choice:NonNullable<ReturnType<typeof describePipeLink>>){
  return `${choice.layerName} · Ø${fmt(choice.diameter)} · участок ${choice.link.segment+1} · X/Y/Z ${choice.at.map(fmt).join(' / ')} мм`
}
