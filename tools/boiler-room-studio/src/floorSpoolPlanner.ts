import { type Circuit, type Collector, type HouseLevel, type HouseRoom, circuitInRoom, circuitRooms, patternLabels } from './house'
import { type Point, fmt, uid } from './model'
import type { AutoResult, Leads } from './floorAuto'
import type { EngineOptions, HeatingSelection, Stage } from './floorEngine'
import { measureCoverage } from './floorCoverage'
import { lengthLimit, loopCheck, type Trace } from './floorHeat'
import { freePorts } from './floorLeads'
import { compareSpool, defaultSpoolOptions, spoolScore, spoolWindow, type SpoolScore } from './floorSpool'
import { joinThroughOpening, spoolStrips, stripPaths, type StripDesign } from './floorSpoolGeometry'
import { shareRoomSettings, sharedOpenings } from './floorShared'
import { checkHeatSettings } from './floorRules'
import { balancedSweeps } from './floorLanes'

type Ports=ReturnType<typeof freePorts>
type Body={circuits:Circuit[];design?:StripDesign}
type Plan={ids:string[];circuits:Circuit[];score:SpoolScore}
type State={selected:Plan[];resolved:Set<string>;installed:Circuit[];skipped:number;score:SpoolScore}
type Services={
  draft:(level:HouseLevel,room:HouseRoom,kept:Circuit[],collectors:Collector[],offer:(bodies:Circuit[][])=>void,old:Circuit[])=>AutoResult;
  connect:(level:HouseLevel,room:HouseRoom,bodies:Circuit[],ports:Ports,kept:Circuit[],collectors:Collector[],
    rich:boolean,manual:Leads|undefined,max:number,allowed?:(c:Circuit,p:Ports[number])=>boolean,priority?:(c:Circuit,trace:Trace)=>number,
    accept?:(circuits:Circuit[])=>boolean)=>Circuit[][];
  make:(level:HouseLevel,room:HouseRoom,paths:Point[][],angle:number,pattern:'snake'|'mixed')=>Circuit[];
}

const empty=():SpoolScore=>({full:0,remaining:0,unverified:0,deficit:0,leads:0})
const sum=(a:SpoolScore,b:SpoolScore):SpoolScore=>({full:a.full+b.full,remaining:a.remaining+b.remaining,
  unverified:a.unverified+b.unverified,deficit:a.deficit+b.deficit,leads:a.leads+b.leads})
const blocked=(issue:{blocking:boolean;code:string})=>issue.blocking||issue.code==='joint'
const fingerprint=(circuits:Circuit[])=>circuits.map(c=>[c.room,c.shared?.room,c.collector,c.way,
  ...c.points.flatMap(p=>p.map(x=>Math.round(x*10))),c.feed,c.back]).map(a=>JSON.stringify(a)).sort().join('|')
const allocation=(circuits:Circuit[])=>circuits.map(c=>c.room+':'+(c.shared?.room??'')+':'+(c.collector??'')+':'+(c.way??'')).sort().join('|')

function keepDifferentAllocations<T>(ordered:T[],size:number,key:(x:T)=>string){
  const keys=new Set<string>()
  const diverse=ordered.filter(x=>{
    const k=key(x);if(keys.has(k))return false
    keys.add(k);return true
  })
  return [...new Set([...ordered.slice(0,Math.ceil(size/2)),...diverse,...ordered])].slice(0,size)
}

export function planWholeSpools(selection:HeatingSelection[],existing:Circuit[],collectors:Collector[],options:EngineOptions,
  replaceIds:string[],progress:((state:Stage)=>void)|undefined,services:Services):AutoResult{
  const result:AutoResult={circuits:[],rooms:[],complete:true,messages:[],replaced:[],spools:[]}
  for(const {level,rooms} of selection){
    const floor=planLevel(level,rooms,existing.filter(c=>c.level===level.id),collectors,options,replaceIds,progress,services)
    result.circuits.push(...floor.circuits);result.replaced.push(...floor.replaced);result.rooms.push(...floor.rooms)
    result.complete&&=floor.complete
    result.messages.push(...floor.messages);result.spools!.push(...floor.spools!)
  }
  result.complete&&=result.rooms.length>0
  return result
}

function planLevel(source:HouseLevel,selected:HouseRoom[],existing:Circuit[],collectors:Collector[],options:EngineOptions,
  replaceIds:string[],progress:((state:Stage)=>void)|undefined,{draft,connect,make}:Services):AutoResult{
  const {remainder,mergeRooms}=options.spool??defaultSpoolOptions
  const ordered=selected.filter(r=>r.heated!==false)
  const rooms=new Map(ordered.map(room=>[room.id,room]))
  const level={...source,rooms:source.rooms.map(r=>rooms.get(r.id)??r)}
  const replace=new Set(replaceIds)
  const retained=existing.filter(c=>c.shared||!rooms.has(c.room)||!replace.has(c.id))
  const old=existing.filter(c=>!retained.includes(c))
  const collectorsById=new Map(collectors.map(c=>[c.id,c]))
  const ports=freePorts(collectors,level.id,retained,options.firstWay??1)
  const allowed=(c:Circuit,p:Ports[number])=>p.collector.diameter===c.settings.diameter&&
    (!options.collectorId||options.collectorId===p.collector.id)&&circuitRooms(c).every(id=>{
      const fixed=rooms.get(id)?.collectorId
      return !fixed||fixed===p.collector.id
    })
  const legal=(c:Circuit,items:Circuit[],connected:boolean)=>{
    const q=loopCheck(c,level,collectorsById.get(c.collector??''),items,collectors)
    return !q.issues.some(blocked)&&(!connected||q.trace.feed>0&&q.trace.back>0)?q.trace:undefined
  }
  const relevant=(r:HouseRoom,all:Circuit[])=>all.filter(c=>circuitInRoom(c,r.id))
  const fullCoverage=(r:HouseRoom,all:Circuit[])=>{
    const q=measureCoverage(level,r,all,collectors,false)
    return q.checked>0&&!q.missed
  }
  const solutions:Plan[]=[]
  const seen=new Set<string>()
  const bodies=new Map<string,Body[]>()
  const notes=new Map<string,string[]>()
  const required=options.connection!=='draft'

  function measure(items:Circuit[],group:HouseRoom[],connected:boolean):Trace[]|undefined{
    const all=[...retained,...items]
    const checked=new Map(all.filter(c=>items.includes(c)||group.some(r=>circuitInRoom(c,r.id))).map(c=>[c,legal(c,all,connected)]))
    const geometry=['step','diameter','material','tubeWall','radius','inner','outer','height','product','bendMethod','gost70834','spool','reserve'] as const
    if(items.some(c=>!checked.get(c)))return
    for(const r of group){
      const loops=relevant(r,all)
      if(!loops.length||r.heat.count&&loops.length!==r.heat.count)return
      if(!loops.every(c=>geometry.every(k=>c.settings[k]===r.heat[k])&&
        (!c.collector||!r.collectorId||r.collectorId===c.collector)&&
        (checked.get(c)?.total??Infinity)<=lengthLimit(r.heat)+.00001)||!fullCoverage(r,all))return
    }
    return items.map(c=>checked.get(c)!)
  }

  function record(items:Circuit[],group:HouseRoom[],traces:Trace[]){
    const ids=group.map(r=>r.id)
    const key=ids.join('/')+':'+fingerprint(items)
    if(seen.has(key))return
    seen.add(key)
    solutions.push({ids,circuits:items,score:spoolScore(items.map((c,i)=>({settings:c.settings,trace:traces[i],verified:required})),remainder)})
  }

  function connectCandidate(group:HouseRoom[],body:Body,rich=false,only?:Ports){
    if(!required){
      const traces=measure(body.circuits,group,false)
      if(traces)record(body.circuits,group,traces)
      return []
    }
    const candidates=only??ports
    if(body.circuits.length>candidates.length)return []
    const filtered=candidates.filter(p=>body.circuits.some(c=>allowed(c,p)))
    if(filtered.length<body.circuits.length)return []
    const output:{circuits:Circuit[];traces:Trace[]}[]=[]
    const priority=(c:Circuit,t:Trace)=>Number(t.total+1e-5<spoolWindow(c.settings,remainder).minimum)
    const accept=(connected:Circuit[])=>{
      const traces=measure(connected,group,true)
      if(!traces)return false
      record(connected,group,traces);output.push({circuits:connected,traces})
      return true
    }
    connect(level,group[0],body.circuits,filtered,retained,collectors,rich,options.manual,rich?1:3,allowed,priority,accept)
    return output
  }

  function refine(room:HouseRoom,body:Body,attached:{circuits:Circuit[];traces:Trace[]}[]){
    if(!body.design||!attached.length)return
    const goal=spoolWindow(room.heat,remainder)
    if(!goal.possible)return
    const {frame}=body.design,ideal=(goal.minimum+goal.limit)/2
    const first=attached[0]
    const near=first.traces.flatMap((trace,i)=>{
      const distance=ideal-trace.total
      return trace.total<goal.minimum&&distance<8500?[{i,distance}]:[]
    }).sort((a,b)=>a.distance-b.distance)[0]
    if(!near)return
    const ix=Math.min(near.i,body.design.dividers.length-1),direction=ix===near.i?1:-1
    const matching=ports.filter(p=>first.circuits.some(c=>c.collector===p.collector.id&&c.way===p.way))
    for(const multiplier of [1,.88,1.14]){
      const dividers=[...body.design.dividers]
      dividers[ix]+=direction*near.distance/frame.lanes.length*multiplier
      const designed={...body.design,dividers}
      const paths=stripPaths(designed,room.heat.radius)
      if(!paths)continue
      const circuits=make(level,room,paths,frame.angle,'snake')
      if(measure(circuits,[room],false))connectCandidate([room],{circuits},false,matching)
    }
  }

  for(const [i,room] of ordered.entries()){
    progress?.({done:i,total:ordered.length,room:room.name,phase:'pattern'})
    const std=checkHeatSettings(room.heat,room.zones.flatMap(z=>z.type==='pitch'&&z.step?[z.step]:[]))
    if(std.some(x=>x.severity==='block')){notes.set(room.id,std.map(x=>x.message));continue}
    const current=old.filter(c=>c.room===room.id)
    const fittedPorts=ports.filter(p=>allowed({room:room.id,settings:room.heat} as Circuit,p))
    const range=spoolWindow(room.heat,remainder)
    const strict={...room,heat:{...room.heat,pitch:'fixed',mode:'cover'} as HouseRoom['heat']}
    const candidates:Body[]=[]
    const add=(c:Circuit[],design?:StripDesign)=>{
      if(!candidates.some(b=>fingerprint(b.circuits)===fingerprint(c))&&measure(c,[room],false))candidates.push({circuits:c,design})
    }
    const reference=draft(level,strict,retained,collectors,values=>values.forEach(c=>add(c)),current)
    const prior=measure(current,[room],required)
    if(prior)record(current,[room],prior)
    if(current.length)add(current.map(c=>({...c,collector:undefined,way:undefined,feed:undefined,back:undefined})))
    // Compare translated dividers at the specified pitch. Feeds are measured
    // on the complete, rounded 3D trace for every accepted arrangement.
    const designs=[...spoolStrips(level,strict,fittedPorts.map(p=>p.collector),(range.minimum+range.limit)/2,range.limit)]
    if(!designs.length&&range.possible&&(room.outline.length!==4||room.zones.length)){
      const goal=Math.max(1000,(range.minimum+range.limit)/2-2400)
      let layouts=0
      for(const sweep of balancedSweeps(level,strict,room.heat.angle,range.limit,goal,Math.max(300,remainder*500))){
        add(make(level,room,sweep.paths,sweep.angle,'mixed'))
        if(++layouts>=10)break
      }
    }
    const frames=[...new Set(designs.map(q=>q.frame))]
    for(const design of frames.flatMap(f=>designs.filter(q=>q.frame===f).filter((_,j)=>j%4===0).slice(0,12))){
      const paths=stripPaths(design,room.heat.radius)
      if(paths)add(make(level,room,paths,design.frame.angle,'snake'),design)
    }
    bodies.set(room.id,candidates)
    progress?.({done:i,total:ordered.length,room:room.name,phase:'leads',found:candidates.length})
    for(const body of candidates.slice(0,26)){
      const connected=connectCandidate([room],body)
      if(connected.length&&!solutions.some(p=>p.ids[0]===room.id&&p.score.full>=body.circuits.length-1))refine(room,body,connected)
    }
    if(required&&!solutions.some(p=>p.ids[0]===room.id)){
      for(const body of candidates.slice(0,2)){
        if(connectCandidate([room],body,true).length)break
      }
    }
    if(!required||solutions.some(p=>p.ids[0]===room.id))continue
    const message=fittedPorts.length===0?'Нет свободной совместимой пары коллектора.':
      candidates.length?'С этими проходами, радиусом и соседними трассами допустимые подводки пока не найдены.':
        reference.rooms[0]?.messages[0]??'Укладку на заданном шаге построить не удалось.'
    notes.set(room.id,[message])
  }

  if(mergeRooms)for(const [i,a] of ordered.entries())for(const b of ordered.slice(i+1)){
    if(a.heat.count||b.heat.count||!shareRoomSettings(a,b))continue
    const openings=sharedOpenings(level,a,b)
    if(!openings.length)continue
    const until=spoolWindow(a.heat,remainder),maximum=Math.min(lengthLimit(a.heat),lengthLimit(b.heat))
    let attempts=0,accepted=0,deep=0
    combinations:for(const A of (bodies.get(a.id)??[]).slice(0,4))for(const B of (bodies.get(b.id)??[]).slice(0,4)){
      const first=A.circuits.map(c=>({c,len:legal(c,retained,false)?.total??Infinity})).sort((x,y)=>x.len-y.len).slice(0,2)
      const second=B.circuits.map(c=>({c,len:legal(c,retained,false)?.total??Infinity})).sort((x,y)=>x.len-y.len).slice(0,2)
      for(const x of first)for(const y of second)for(const o of openings.slice(0,3)){
        if(x.len+y.len>maximum+100)continue
        const rest=[...A.circuits.filter(c=>c!==x.c),...B.circuits.filter(c=>c!==y.c)]
        for(const points of joinThroughOpening(x.c,y.c,o)){
          if(++attempts>160||accepted>=6)break combinations
          const combined={...x.c,id:uid(),points,shared:{room:b.id,passage:o.passage.id},
            settings:{...x.c.settings,target:Math.min(a.heat.target,b.heat.target),pattern:'mixed' as const}}
          const items=[combined,...rest]
          if(!measure(items,[a,b],false))continue
          let mounted=connectCandidate([a,b],{circuits:items},false)
          if(required&&!mounted.length&&deep<2){deep++;mounted=connectCandidate([a,b],{circuits:items},true)}
          if(mounted.length||!required)accepted++
          if(mounted.some(v=>v.traces[0].total>=until.minimum)&&accepted>=2)break combinations
        }
      }
    }
  }

  progress?.({done:ordered.length,total:ordered.length,phase:'balance'})
  const choices=new Map(ordered.map(r=>[r.id,keepDifferentAllocations(solutions.filter(p=>p.ids.includes(r.id))
    .sort((a,b)=>compareSpool(a.score,b.score)),15,p=>allocation(p.circuits))]))
  const additions=(state:State,plan:Plan)=>{
    const all=[...retained,...state.installed,...plan.circuits]
    return plan.circuits.every(c=>legal(c,all,required))
  }
  let frontier:State[]=[{selected:[],resolved:new Set(),installed:[],skipped:0,score:empty()}]
  for(const room of ordered.sort((a,b)=>(choices.get(a.id)?.length??0)-(choices.get(b.id)?.length??0))){
    const next:State[]=[]
    for(const state of frontier){
      if(state.resolved.has(room.id)){next.push(state);continue}
      const previous=old.filter(c=>c.room===room.id)
      const guard=[...state.installed,...previous]
      if(state.selected.every(p=>p.circuits.every(c=>legal(c,[...retained,...guard],required)))){
        next.push({...state,skipped:state.skipped+1,resolved:new Set([...state.resolved,room.id]),installed:guard})
      }
      for(const plan of choices.get(room.id)??[]){
        if(plan.ids.some(id=>state.resolved.has(id))||!additions(state,plan))continue
        next.push({selected:[...state.selected,plan],resolved:new Set([...state.resolved,...plan.ids]),
          installed:[...state.installed,...plan.circuits],score:sum(state.score,plan.score),skipped:state.skipped})
      }
    }
    const distinct=new Set<string>()
    const ranked=next.sort((a,b)=>a.skipped-b.skipped||compareSpool(a.score,b.score)).filter(q=>{
      const key=[...q.resolved].sort().join(',')+':'+fingerprint(q.installed)
      if(distinct.has(key))return false
      distinct.add(key);return true
    })
    frontier=keepDifferentAllocations(ranked,14,q=>[...q.resolved].sort().join(',')+':'+allocation(q.installed))
  }
  const best=frontier[0],chosen=best?.selected??[],done=new Set(chosen.flatMap(p=>p.ids))
  const circuits=chosen.flatMap(p=>p.circuits),replaced=old.filter(c=>done.has(c.room)).map(c=>c.id)
  const persisted=[...retained,...old.filter(c=>!done.has(c.room)),...circuits]
  const summaries=selected.map(room=>{
    const rows=relevant(room,persisted)
    const plan=chosen.find(p=>p.ids.includes(room.id))
    const coverage=measureCoverage(level,room,persisted,collectors,true,undefined,false)
    const lines=rows.map(c=>({settings:c.settings,trace:loopCheck(c,level,collectorsById.get(c.collector??''),persisted,collectors).trace,
      verified:!!legal(c,persisted,true)}))
    const score=spoolScore(lines,remainder),range=spoolWindow(room.heat,remainder)
    const messages=plan?[]:[...(notes.get(room.id)??['Допустимый вариант для помещения не вошёл в общую раскладку.'])]
    if(!plan&&rows.length)messages.push('Сохранена исходная укладка.')
    if(!range.possible)messages.push('Для целевого расхода нужна трасса от '+fmt(range.minimum/1000)+' м. Действующий предел трассы '+fmt(range.limit/1000)+' м.')
    else if(score.remaining)messages.push('Остаточные контуры · '+score.remaining+'. Проверенные площади, шаг, маршруты и доступные пары ограничили заполнение бухт.')
    const decisions=plan?.ids.length===2?['Один непрерывный контур проходит через отмеченный проход общей температурной зоны.']:[]
    if(plan&&room.heat.pattern!=='auto'){
      const patterns=[...new Set(rows.map(c=>c.settings.pattern))]
      if(patterns.some(p=>p!==room.heat.pattern))messages.push('Предложена схема '+patterns.map(p=>patternLabels[p]).join(', ')+'. Изменение применяется после подтверждения.')
    }
    return {room:room.id,level:level.id,name:room.name,complete:!!plan,coverage,step:room.heat.step,messages,decisions,lengthsVerified:lines.length>0&&lines.every(q=>q.verified)}
  })
  const measured=persisted.filter(c=>circuitRooms(c).some(id=>rooms.has(id))).map(c=>{
    const trace=loopCheck(c,level,collectorsById.get(c.collector??''),persisted,collectors).trace
    return {settings:c.settings,trace,verified:!!legal(c,persisted,true)}
  })
  const score=spoolScore(measured,remainder),merged=circuits.filter(c=>c.shared).length
  const messages=['Подключения и границы сравнивались по всему этажу. Показан лучший найденный вариант в пределах конечного поиска.']
  if(mergeRooms&&!merged)messages.push('Допустимого общего контура среди проверенных пар помещений не найдено. Для объединения нужны совместимые настройки, общая температурная зона и отмеченный проход.')
  if(!required)messages.push('Предварительная раскладка: для подтверждения расхода бухты нужны обе подводки.')
  return {circuits,rooms:summaries,complete:required&&done.size===ordered.length&&ordered.length>0,messages,replaced,
    spools:[{...score,level:level.name,examined:solutions.length,merged}]}
}
