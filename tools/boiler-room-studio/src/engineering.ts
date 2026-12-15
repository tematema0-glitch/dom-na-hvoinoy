import { standardPress, portMatch, threadNominal } from './connections'
import { isInox, inoxMatch, inoxPipe, inoxSystem, pipeWall } from './valtecInox'
import {
  type FittingKind, type FittingSpec, type InlinePart, type Pipe, type Project, type Vec,
  anchored, distance, fmt, fittingNodeKey, linkedPoint, pipePoints, portVector, pressSystem, segmentDiameter, stainlessDiameters, universalPress,
} from './model'
import { add, atDistance, between, clamp, cross, dot, length, mul, norm, sub } from './routing'

export const fittingLabels:Record<FittingKind,string>={
  elbow90:'Пресс-отвод 90°',elbow45:'Пресс-отвод 45°',tee:'Пресс-тройник',reducer:'Пресс-переходник',
  coupler:'Пресс-муфта',thread:'Пресс-переход на резьбу',union:'Разъёмное соединение',cap:'Пресс-заглушка',
}
export const inlineCatalog=['ball','check','strainer','filter','pump','fit-6','fit-5','drain','air','gauge','thermometer','balance','threeway']
export const tapCatalog=['drain','air','gauge','thermometer']
const commonReductions:Record<number,number[]>={18:[15],22:[15,18],28:[15,18,22],35:[22,28],42:[22,28,35],54:[28,35,42]}
type Socket = {route:string; segment:number; s:number; direction:Vec; diameter:number}
export type Mouth={at:Vec;direction:Vec;diameter:number;insertion?:number;route?:string;segment?:number}
export type Fitting = {
  id:string;route:string;key:string;kind:FittingKind|'angle'|'inline'|'tap';at:Vec;name:string;mouths:Mouth[];
  provisional:boolean;spec?:FittingSpec;component?:InlinePart;devicePort?:Vec; nominal?:string; system:string
}
export type Span = {
  route:string;segment:number;from:number;to:number;a:Vec;b:Vec;diameter:number;length:number;
  stockLength:number;cutLength?:number;minGap?:number;
}
export type Issue = {id:string;text:string;kind:'geometry'|'missing'|'compatibility'|'clearance'|'open';at?:Vec}
export type RoutePlan = {pipe:Pipe;points:Vec[];spans:Span[];fittings:Fitting[];geometricLength:number;stockLength:number}
export type Network={routes:Map<string,RoutePlan>;issues:Issue[];fittings:Fitting[]}
type Cut={lo:number;hi:number;lower?:number;upper?:number;part?:string;minStraight?:number}
type Axis={a:Vec;b:Vec;dir:Vec;len:number;d:number;cuts:Cut[];planned:boolean;startSeat?:number;endSeat?:number}
type RouteState={pipe:Pipe;points:Vec[];axes:Axis[];fittings:Fitting[]}
const equalDs=(a:number[],b:number[])=>a.length===b.length&&a.every((x,i)=>x===b[i])
const roundDiameter=(n:number)=>fmt(n)
const labelSizes=(ds:number[])=>ds.map(roundDiameter).join(' × ')
export const verifiedFits=(spec:FittingSpec)=>Boolean(spec.source?.trim())&&spec.diameters.length>0&&spec.diameters.every(d=>Number.isFinite(d)&&d>0)&&spec.diameters.length===spec.faces.length&&spec.faces.length===spec.insertions.length&&
  spec.faces.every((n,i)=>Number.isFinite(n)&&n>0&&Number.isFinite(spec.insertions[i])&&spec.insertions[i]>=0&&spec.insertions[i]<=n)
function universalFaces(kind:FittingKind|'angle',ds:number[]){
  const main=ds[0],d=Math.max(...ds)
  if(kind==='elbow90')return ds.map(()=>Math.max(25,Math.round(d*1.31+9)))
  if(kind==='elbow45'||kind==='angle')return ds.map(()=>Math.max(19,Math.round(d*.66+12)))
  if(kind==='tee')return ds.map((r,i)=>Math.round(i===2?d*.73+r*.73+10:main*1.13+11))
  if(kind==='reducer')return ds.map(r=>Math.round((maxOf(d,r)+r)*.53+8))
  if(kind==='coupler')return ds.map(()=>Math.round(d*.63+8))
  return ds.map(r=>Math.round(r*.82+10))
}
const maxOf=(a:number,b:number)=>a>b?a:b
export function pipeSystem(pipe:Pipe){
  return standardPress(pipe)?pressSystem(pipe):[pipe.material,pipe.joint,pipe.series].filter(Boolean).join(' · ')
}
function libraryMatch(project:Project,kind:FittingKind|'angle',ds:number[],system:string,override:string|undefined,legacy:boolean,nominal?:string,approved?:string[],other=false){
  if(kind==='angle')return legacy?{faces:universalFaces(kind,ds),spec:undefined}:undefined
  const allowed=(s:FittingSpec)=>!approved?.length||approved.includes(s.id)||!!s.sku&&approved.includes(s.sku)
  const valid=(s:FittingSpec)=>allowed(s)&&s.kind===kind&&s.system===system&&equalDs(s.diameters,ds)&&(!nominal||s.nominal?.toLowerCase()===nominal.toLowerCase())&&s.faces.length===ds.length&&s.faces.every(f=>Number.isFinite(f)&&f>0)
  const list=project.press?.parts??[]
  const spec=override?list.find(s=>s.id===override&&valid(s)):list.find(valid)
  if(spec)return {faces:spec.faces,spec}
  if(system===inoxSystem){
    const builtIn=inoxMatch(kind,ds,nominal)
    if(builtIn&&allowed(builtIn)&&(!override||override===builtIn.id))return {faces:builtIn.faces,spec:builtIn}
    return undefined
  }
  if(override||approved?.length)return undefined
  if(other)return {faces:universalFaces(kind,ds),spec:undefined}
  if(system!==universalPress&&!legacy)return undefined
  if(legacy)return {faces:universalFaces(kind,ds),spec:undefined}
  if(!stainlessDiameters.includes(ds[0]))return undefined
  if(kind==='reducer'||kind==='tee'){
    const x=ds[0],y=kind==='tee'?ds[2]:ds[1],high=Math.max(x,y),low=Math.min(x,y)
    if(!stainlessDiameters.includes(y)||kind==='tee'&&y>x||high!==low&&!commonReductions[high]?.includes(low))return undefined
  } else if(!['thread','union'].includes(kind)&&ds.some(d=>!stainlessDiameters.includes(d)))return undefined
  return {faces:universalFaces(kind,ds),spec:undefined}
}
function sameAxisDirection(a:Vec,b:Vec){return dot(norm(a),norm(b))>.999}
function labelRoute(p:Project,pipe:Pipe){return pipe.label||p.layers.find(x=>x.id===pipe.layer)?.name||pipe.name}
export function planNetwork(project:Project):Network {
  const issues:Issue[]=[],parts:Fitting[]=[]
  const routes=new Map<string,RouteState>(project.pipes.map(pipe=>{
    const points=pipePoints(project,pipe)
    return [pipe.id,{pipe,points,axes:points.slice(1).map((b,i)=>{
      const a=points[i],v=sub(b,a)
      return {a,b,dir:norm(v),len:length(v),d:segmentDiameter(pipe,i),cuts:[],planned:true}
    }),fittings:[]}]
  }))
  const warn=(s:RouteState,kind:Issue['kind'],text:string,at?:Vec)=>issues.push({id:s.pipe.id,text:labelRoute(project,s.pipe)+' · '+text,kind,at})
  const socket=(s:RouteState,index:number,end:boolean):Socket=>({
    route:s.pipe.id,segment:index,s:end?s.axes[index].len:0,direction:mul(s.axes[index].dir,end?-1:1),diameter:s.axes[index].d,
  })
  type Claim={route:string;segment:number;cut:Cut}
  function make(owner:RouteState,key:string,kind:FittingKind|'angle',at:Vec,sockets:Socket[],ds:number[],external?:Vec,nominal?:string,approved?:string[]){
    const override=owner.pipe.fittingsAt?.[key]
    if(override?.skip&&kind!=='tee'){
      if(owner.pipe.smart)warn(owner,'missing','соединитель отключён. Проверьте непрерывность трассы',at)
      return
    }
    if(override?.kind&&['union','thread','cap'].includes(override.kind)&&sockets.length===1&&!key.includes('branch'))kind=override.kind
    const system=pipeSystem(owner.pipe)
    const fit=libraryMatch(project,kind,ds,system,override?.spec,!owner.pipe.smart,nominal,approved,!standardPress(owner.pipe))
    const rawTitle=kind==='angle'?'Отвод':kind==='tee'&&ds[0]!==ds[2]?'Редукционный пресс-тройник':fittingLabels[kind]
    const title=standardPress(owner.pipe)?rawTitle:rawTitle.replace(/пресс-/i,'')+' · '+owner.pipe.joint
    const dimensions=nominal?'Ø'+roundDiameter(ds[0])+' × '+nominal:'Ø'+labelSizes(ds)
    if(!fit){
      warn(owner,'missing',`нет подходящего изделия · ${title} ${dimensions}${approved?.length?' в разрешённом списке':''}`,at)
      return
    }
    const spec=fit.spec,confirmed=spec?verifiedFits(spec):false
    const cuts:Claim[]=[],mouths=sockets.map((s,i)=>{
      const ax=routes.get(s.route)!.axes[s.segment]
      const available=s.s<=.01?ax.len:s.s>=ax.len-.01?ax.len:Math.min(s.s,ax.len-s.s)
      const pos=!owner.pipe.smart&&!spec?Math.min(fit.faces[i],available*.39):fit.faces[i]
      const sign=dot(s.direction,ax.dir)>=0?1:-1
      const end=s.s+pos*sign
      cuts.push({route:s.route,segment:s.segment,cut:{
        lo:Math.min(s.s,end),hi:Math.max(s.s,end),part:owner.pipe.id+'/'+key,minStraight:spec?.minStraight,
        lower:sign<0?(confirmed?spec!.insertions[i]:undefined):0,
        upper:sign>0?(confirmed?spec!.insertions[i]:undefined):0,
      }})
      return {at:add(at,mul(s.direction,pos)),direction:s.direction,diameter:s.diameter,route:s.route,segment:s.segment,insertion:confirmed?spec!.insertions[i]:undefined}
    })
    if(!place(owner,cuts,title,at))return
    const part:Fitting={id:owner.pipe.id+'/'+key,route:owner.pipe.id,key,kind,at,system,name:`${title} · ${dimensions}${spec?.sku?' · '+spec.sku:''}`,mouths,provisional:!confirmed,spec,devicePort:external,nominal}
    owner.fittings.push(part);parts.push(part)
    return part
  }
  function place(owner:RouteState,claims:Claim[],name:string,at:Vec){
    for(const c of claims){
      const ax=routes.get(c.route)?.axes[c.segment]
      if(!ax||c.cut.lo<-.05||c.cut.hi>ax.len+.05||ax.cuts.some(q=>c.cut.lo<q.hi-.05&&c.cut.hi>q.lo+.05)){
        warn(owner,'geometry',`недостаточно прямого участка для «${name}»`,at)
        return false
      }
    }
    for(const c of claims)routes.get(c.route)!.axes[c.segment].cuts.push(c.cut)
    return true
  }
  const loadedPins=new Set<string>()
  for(const s of routes.values()){
    const {pipe,points,axes}=s
    if(pipe.sketch||!axes.length)continue
    for(const [i,axis] of axes.entries()){
      if(axis.len<.6)warn(s,'geometry','нулевая длина участка '+(i+1),axis.a)
      const wall=pipeWall(pipe,axis.d)
      if(!(axis.d>0)||wall!==undefined&&(!(wall>0)||wall*2>=axis.d))warn(s,'compatibility','проверьте наружный диаметр и толщину стенки',axis.a)
      if(pipe.system===inoxSystem&&!standardPress(pipe))warn(s,'compatibility','профиль VALTEC VT.INOX-PRESS не соответствует материалу либо соединению',axis.a)
      if(isInox(pipe)&&!inoxPipe(axis.d))warn(s,'compatibility',`Ø${axis.d} отсутствует в профиле VTi.900.304`,axis.a)
      if(standardPress(pipe)&&!isInox(pipe)&&!(project.press?.diameters??stainlessDiameters).includes(axis.d)&&
        !(project.press?.parts??[]).some(f=>f.system===pressSystem(pipe)&&f.diameters.includes(axis.d)))warn(s,'compatibility',`Ø${axis.d} отсутствует в текущем каталоге труб. Проверьте исходную серию`,axis.a)
    }
    for(let i=1;i<axes.length;i++){
      const a=axes[i-1],b=axes[i]
      if(a.len<.6||b.len<.6)continue
      const key=fittingNodeKey(pipe,i),at=points[i], angle=between(a.dir,b.dir)
      const sockets=[socket(s,i-1,true),socket(s,i,false)]
      if(angle>1.5&&pipe.smart&&pipe.fittings==='none'&&standardPress(pipe)){
        warn(s,'missing','для этого поворота нужен отвод. Включите автоматическую установку фитингов',at)
        continue
      }
      if(a.d!==b.d){
        if(angle>1.5)warn(s,'geometry','для смены диаметра необходим прямой участок',at)
        else make(s,key,'reducer',at,sockets,[a.d,b.d])
      }else if(angle>1.5&&pipe.fittings!=='none'){
        const kind=Math.abs(angle-90)<1.5?'elbow90':Math.abs(angle-45)<1.5?'elbow45':'angle'
        if(angle>170){warn(s,'geometry','обратный ход трубы в одной точке',at);continue}
        if(kind==='angle'&&pipe.smart){warn(s,'missing',`нет отвода на ${Math.round(angle)}°. Используйте 90° или 45°`,at);continue}
        if(pipe.smart&&pipe.fittings==='Угол 45°'&&kind!=='elbow45'||pipe.smart&&pipe.fittings==='Угол 90°'&&kind!=='elbow90'){
          warn(s,'compatibility','выбранный тип отвода не соответствует углу',at)
          continue
        }
        if(!pipe.smart&&kind==='angle'){
          // Legacy projects retain their free-angle elbow geometry.
          const f=Math.min(axes[i-1].len/3,axes[i].len/3,a.d*1.35)
          if(f<19){continue}
        }
        make(s,key,kind,at,sockets,[a.d,b.d])
      }else if(angle<=1.5&&pipe.fittingsAt?.[key]?.kind==='coupler')make(s,key,'coupler',at,sockets,[a.d,b.d])
    }
    for(const isEnd of [false,true]){
      const key=isEnd?'end':'start', index=isEnd?axes.length-1:0
      const axis=axes[index],a=socket(s,index,isEnd)
      const portLink=isEnd?pipe.end:pipe.start
      const tapLink=isEnd?pipe.branchEnd:pipe.branchStart
      const pin=anchored(project,portLink)
      const at=isEnd?axis.b:axis.a
      if(tapLink)continue
      if(!pin){
        if(portLink)warn(s,'compatibility','потеряна ссылка на патрубок оборудования',at)
        if(pipe.ends?.[isEnd?1:0]==='cap')make(s,key,'cap',at,[a],[axis.d])
        else warn(s,'open','открытый конец трассы',at)
        continue
      }
      const anchorKey=portLink!.unit+':'+(pin.pin.id??pin.index)
      if(loadedPins.has(anchorKey))warn(s,'compatibility','к патрубку подведено несколько труб. Используйте тройник',at)
      loadedPins.add(anchorKey)
      if(pipe.smart&&!sameAxisDirection(a.direction,portVector(pin.u,pin.pin)))warn(s,'geometry','ось трубы не совпадает с направлением патрубка',at)
      const match=portMatch(pipe,pin.pin,axis.d)
      if(pipe.smart&&(match.status==='blocked'||match.status==='unknown')){
        warn(s,'compatibility',match.reason,at)
        continue
      }
      const flow=pin.pin.flow
      if(pipe.smart&&flow&&flow!=='both'&&flow!==((pipe.flow==='reverse')===isEnd?'out':'in')){
        warn(s,'compatibility','направление потока не совпадает с патрубком. Разверните трассу',at)
        continue
      }
      const needs=axis.d!==pin.pin.diameter||pipe.smart&&match.status==='adapter'
      if(pipe.connectors===false&&needs){warn(s,'compatibility','для патрубка требуется соединительная деталь',at);continue}
      const kind=pipe.smart&&pipe.ends?.[isEnd?1:0]==='union'?'union':pipe.smart?match.kind:needs?'reducer':undefined
      if(kind){
        make(s,key,kind,at,[a],[axis.d,pin.pin.diameter],at,kind==='thread'?threadNominal(pin.pin):undefined,pin.pin.adapterIds)
      }else if(match.status==='direct'){
        const seat=pin.pin.insertion
        if(seat!==undefined&&(!Number.isFinite(seat)||seat<0))warn(s,'geometry','некорректная глубина посадки патрубка',at)
        if(isEnd)axis.endSeat=seat
        else axis.startSeat=seat
      }
    }
    for(const part of pipe.inline??[]){
      const ax=axes[part.segment]
      if(!ax||ax.len<1){warn(s,'geometry','арматура потеряла участок трассы · '+part.item.name);continue}
      const d=ax.d, along=clamp(part.fraction,0,1)*ax.len, at=atDistance(ax.a,ax.b,along)
      const len=part.length,half=part.tap?Math.round(d*1.18+11):len/2
      const known=!part.tap&&!!part.source?.trim()&&Number.isFinite(part.insertion)&&part.insertion!>=0&&part.insertion!<=half
      const fitName=part.item.name
      if(!Number.isFinite(len)||len<=2){warn(s,'geometry','задайте монтажную длину «'+fitName+'»',at);continue}
      if(!place(s,[{route:pipe.id,segment:part.segment,cut:{part:part.id,lo:along-half,hi:along+half,lower:known?part.insertion:undefined,upper:known?part.insertion:undefined}}],fitName,at))continue
      const left=mul(ax.dir,-1),right=ax.dir
      const side=norm(sub([0,1,0],mul(right,right[1])))
      const normal=length(side)>.02?side:norm(cross(right,[0,0,1]))
      const spin=(part.spin??0)*Math.PI/180
      const up=add(mul(normal,Math.cos(spin)),mul(cross(right,normal),Math.sin(spin)))
      const mouths:Mouth[]=[
        {at:add(at,mul(left,half)),direction:left,diameter:d,route:pipe.id,segment:part.segment},
        {at:add(at,mul(right,half)),direction:right,diameter:d,route:pipe.id,segment:part.segment},
      ]
      if(part.tap)mouths.push({at:add(at,mul(up,half)),direction:up,diameter:part.item.ports[0]?.diameter??15})
      const f:Fitting={id:part.id,route:pipe.id,key:'inline:'+part.id,name:fitName,at,kind:part.tap?'tap':'inline',mouths,
        provisional:!known,component:part,system:pipeSystem(pipe)}
      s.fittings.push(f);parts.push(f)
    }
  }
  for(const s of routes.values()){
    if(s.pipe.sketch)continue
    for(const isEnd of [false,true]){
      const l=isEnd?s.pipe.branchEnd:s.pipe.branchStart
      if(!l||!s.axes.length)continue
      const link=linkedPoint(project,l),parent=routes.get(l.pipe),ax=parent?.axes[l.segment]
      const key=isEnd?'branchEnd':'branchStart'
      if(!link||!parent||!ax||parent===s){warn(s,'open','ответвление потеряло опорный участок');continue}
      if(parent.pipe.sketch){warn(s,'compatibility','монтажная труба не может опираться на эскизную линию',link.at);continue}
      if(pipeSystem(s.pipe)!==pipeSystem(parent.pipe)||s.pipe.layer!==parent.pipe.layer){
        warn(s,'compatibility','разные слои или системы соединений. Проверьте назначение труб и материал',link.at);continue
      }
      const index=isEnd?s.axes.length-1:0,branch=socket(s,index,isEnd)
      const along=clamp(l.fraction,0,1)*ax.len
      const base={route:parent.pipe.id,segment:l.segment,s:along,diameter:ax.d}
      const atStart=l.fraction===0&&l.segment===0,atEnd=l.fraction===1&&l.segment===parent.axes.length-1
      if((atStart||atEnd)&&(s.pipe.manual||parent.pipe.manual)){
        const edge=atStart?'start':'end'
        if(parent.pipe[edge]||parent.pipe[atStart?'branchStart':'branchEnd']||parent.pipe.ends?.[atStart?0:1]==='cap'){
          warn(s,'compatibility','торец другой трубы занят или закрыт',link.at);continue
        }
        const terminal=socket(parent,l.segment,atEnd)
        if(ax.d!==branch.diameter||dot(terminal.direction,branch.direction)>-.999){
          warn(s,'compatibility','для прямой муфты трубы должны быть соосны и иметь один наружный диаметр',link.at);continue
        }
        if(make(s,key,'coupler',link.at,[terminal,branch],[ax.d,ax.d])){
          const open=issues.findIndex(w=>w.id===parent.pipe.id&&w.kind==='open'&&w.at&&distance(w.at,link.at)<.01)
          if(open>=0)issues.splice(open,1)
        }
        continue
      }
      if(Math.abs(dot(ax.dir,branch.direction))>.025&&(s.pipe.smart||parent.pipe.smart)){
        warn(s,'geometry','ответвление должно выходить под 90° к трубе',link.at);continue
      }
      make(s,key,'tee',link.at,[{...base,direction:mul(ax.dir,-1)},{...base,direction:ax.dir},branch],[ax.d,ax.d,branch.diameter])
    }
  }
  const out=new Map<string,RoutePlan>()
  for(const s of routes.values()){
    if(s.pipe.sketch){
      const spans=s.axes.flatMap((ax,i):Span[]=>ax.len>1e-6?[{route:s.pipe.id,segment:i,a:ax.a,b:ax.b,from:0,to:ax.len,
        diameter:s.pipe.diameter,length:ax.len,stockLength:0}]:[])
      out.set(s.pipe.id,{pipe:s.pipe,points:s.points,spans,fittings:[],geometricLength:s.axes.reduce((n,a)=>n+a.len,0),stockLength:0})
      continue
    }
    const spans:Span[]=[]
    for(const [i,ax] of s.axes.entries()){
      const cuts=ax.cuts.sort((a,b)=>a.lo-b.lo)
      const unknown=(at:Vec)=>issues.some(w=>w.id===s.pipe.id&&w.kind!=='open'&&w.at&&distance(w.at,at)<.15)
      let prior:Cut|undefined
      const connectedStart=i===0&&s.pipe.start
      const connectedEnd=i===s.axes.length-1&&s.pipe.end
      let from=0,insertion:number|undefined=unknown(ax.a)?undefined:connectedStart?ax.startSeat:0
      function span(to:number,allowance:number|undefined,next?:Cut){
        const exposed=to-from
        if(exposed<=.0001){
          if(prior&&next&&prior.part!==next.part)warn(s,'geometry','между фитингами нет места для трубы',add(ax.a,mul(ax.dir,from)))
          return
        }
        const minGap=Math.max(prior?.minStraight??0,next?.minStraight??0,
          (prior||from===0&&connectedStart&&ax.startSeat!==undefined)&&(next||to===ax.len&&connectedEnd&&ax.endSeat!==undefined)&&isInox(s.pipe)?inoxPipe(ax.d)?.gap??0:0)
        if(exposed+.0001<minGap)warn(s,'geometry',`между торцами ${fmt(exposed)} мм. Нужно не менее ${fmt(minGap)} мм`,add(ax.a,mul(ax.dir,from)))
        spans.push({route:s.pipe.id,segment:i,a:add(ax.a,mul(ax.dir,from)),b:add(ax.a,mul(ax.dir,to)),from,to,diameter:ax.d,
          length:exposed,minGap,stockLength:exposed+(insertion??0)+(allowance??0),
          cutLength:insertion!==undefined&&allowance!==undefined?exposed+insertion+allowance:undefined})
      }
      for(const cut of cuts){
        span(Math.min(cut.lo,ax.len),cut.lower,cut)
        prior=cut
        from=Math.max(from,cut.hi);insertion=cut.upper
      }
      span(ax.len,unknown(ax.b)?undefined:connectedEnd?ax.endSeat:0)
    }
    for(const span of spans)if(span.length<Math.max(5,span.diameter*.1)){
      warn(s,'clearance',`Зазор между геометрическими торцами ${fmt(span.length)} мм · проверьте монтажную длину и доступ инструмента`,span.a)
    }
    out.set(s.pipe.id,{pipe:s.pipe,points:s.points,spans,fittings:s.fittings,geometricLength:s.axes.reduce((n,a)=>n+a.len,0),
      stockLength:spans.reduce((n,a)=>n+a.stockLength,0)})
  }
  return {routes:out,issues:issues.filter((w,i)=>issues.findIndex(v=>v.id===w.id&&v.text===w.text&&v.at?.join()===w.at?.join())===i),fittings:parts}
}
export function fittingTakeoffKey(f:Fitting){
  return f.component?'inline|'+f.component.item.id+'|'+f.mouths[0].diameter:
    ['fit',f.kind,f.system,f.spec?.id??f.name].join('|')
}
export function rotateAround(v:Vec,axis:Vec,ang:number){
  const cs=Math.cos(ang),sn=Math.sin(ang)
  return add(add(mul(v,cs),mul(cross(axis,v),sn)),mul(axis,dot(axis,v)*(1-cs)))
}
export function resolveInline(pipe:Pipe,id:string){return pipe.inline?.find(f=>f.id===id)}
export function projectAtSpan(plan:RoutePlan,j:number,fraction:number){
  const a=plan.points[j],b=plan.points[j+1]
  return a&&b?atDistance(a,b,distance(a,b)*fraction):undefined
}

export function elbowCore(f:Fitting){
  const [a,b]=f.mouths
  if(!a||!b)return
  const u=a.direction,v=b.direction
  const t=Math.min(distance(f.at,a.at),distance(f.at,b.at))*.76
  const A=add(f.at,mul(u,t)),B=add(f.at,mul(v,t))
  const n=norm(add(u,v)),center=add(f.at,mul(n,t/Math.max(.04,Math.cos(between(u,v)*Math.PI/360))))
  const radial=sub(A,center),other=sub(B,center),axis=norm(cross(radial,other))
  if(length(axis)<.1)return
  return {A,B,center,radial,axis,phi:between(radial,other)*Math.PI/180}
}
export function fittingLines(f:Fitting){
  const [a,b]=f.mouths
  if(!a)return []
  if(f.kind.startsWith('elbow')||f.kind==='angle'){
    const core=elbowCore(f)
    if(core&&b){
      const {A,B,center,radial,axis,phi}=core
      const points=[a.at,A,...Array.from({length:7},(_,i)=>add(center,rotateAround(radial,axis,phi*(i+1)/8))),B,b.at]
      return points.slice(1).map((b,i)=>({a:points[i],b,r:a.diameter*.61}))
    }
  }
  return f.mouths.map(m=>({a:f.at,b:m.at,r:m.diameter*.61}))
}
