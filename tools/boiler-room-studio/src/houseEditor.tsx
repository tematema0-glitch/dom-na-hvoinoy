import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowDownToLine, BookOpen, Box, Check, ChevronRight, CircleSlash, DraftingCompass, Eraser, Flame, Hand, Layers3, Map, Maximize, MousePointer2, PencilRuler, Plus, Redo2, Ruler, ScanLine, ShieldCheck, Square, Undo2, Waypoints } from 'lucide-react'
import { type Circuit, type Collector, type HeatSettings, type HeatZone, type House, type HouseRoom, type Passage, type PlanLine, area, boilerSync, box2, changePlanEdge, circuitColors, circuitInRoom, circuitRooms, circuitRoomTitle, dist2, distanceToLine, edges, gap, inside, makeHouse, makeLevel, makeRoom, patternLabels, perimeter, rect, validPolygon } from './house'
import { type Point, type Project, fmt, uid } from './model'
import { lengthLimit, loopCheck, pipeSegments } from './floorHeat'
import { type AutoResult, type Leads } from './floorAuto'
import { type FloorCoverage } from './floorCoverage'
import { type LayMessage, type LayRequest } from './floor.worker'
import FloorWorker from './floor.worker?worker&inline'
import { type FloorProfile, type Stage, profiles } from './floorEngine'
import { addStrokePoint, formatTube, isConnected, loopRows, meters, packCoils, snapPlan, verticalTravel, type LoopRow } from './floorSchedule'
import { FloorDrawing, type DrawingLayer, drawingLayers } from './floorDrawing'
import { CollectorPorts, FloorRegister, FloorSummary, RoomCard } from './floorCards'
import { CollectorFields, defaultPitchSteps, HeatFields, PlanCoordinates } from './floorFields'
import { floorCsv, floorPdf, floorSheet, floorSheets } from './floorDocs'
import { download, raster, type Paper } from './documents'
import { IconButton, Modal, Num, Select, Txt } from './ui'
import { explainBalance, type BalanceOptions, type BalanceScope } from './floorBalance'
import { approveFloor, draftMark, floorApproved, floorReview } from './floorApproval'
import { BalanceFields, InstallerProfiles, KnowledgeBook } from './floorDecisionUI'
import { type InstallerProfile } from './floorProfiles'
import { useStore } from './storage'
import { defaultSpoolOptions, spoolWindow, type SpoolOptions } from './floorSpool'

const HeatPreview3D=lazy(()=>import('./heatPreview3D').then(m=>({default:m.HeatPreview3D})))
type Tool='select'|'pan'|'room'|'outline'|'line'|'pass'|'zone'|'collector'|'manual'|'feed'|'back'|'measure'|'calibrate'
const names:Record<Tool,string>={select:'Выбрать',pan:'Сдвиг',room:'Комната',outline:'Контур дома',line:'Стена / шов',pass:'Проход',zone:'Зона',collector:'Коллектор',manual:'Труба',feed:'Подводка подачи',back:'Подводка обратки',measure:'Линейка',calibrate:'Калибровка'}
const hints:Record<Tool,string>={select:'Выберите комнату или элемент',pan:'Перетащите план, чтобы сдвинуть его',room:'Укажите углы комнаты. Нажмите на первый угол для замыкания',outline:'Укажите углы наружного контура',line:'Укажите начало и конец',pass:'Укажите место прохода на границе',zone:'Укажите границы зоны и замкните контур',collector:'Укажите положение коллектора',manual:'Проведите трубу одним пальцем или задайте углы щелчками',feed:'Задайте точки от коллектора к началу укладки',back:'Задайте точки от конца укладки к коллектору',measure:'Выберите две точки',calibrate:'Укажите две точки на подложке с известным расстоянием'}
type AutoSetup={roomIds:string[];active:string;settings:Record<string,HeatSettings>;collect:string;way:number;
  replace:'keep'|'auto'|'all';mode:'required'|'draft';profile:FloorProfile;original?:string;scope:BalanceScope;balance:BalanceOptions;steps:number[];
  spool:SpoolOptions;temperatureZones:Record<string,string>}
const phases={pattern:'Выбор схемы и границ',leads:'Поиск доступных подводок',coverage:'Проверка покрытия',
  balance:'Сравнение длин выбранной группы',done:'Проверка завершена'}
const planKey=(level:string,room:string)=>level+'/'+room
const scopeOptions=[{value:'room',label:'Комната'},{value:'group',label:'Выбранные комнаты'},{value:'collector',label:'Один коллектор'},
  {value:'level',label:'Весь этаж'},{value:'house',label:'Весь дом'}]
type Props={p:Project;floor:boolean;commit:(change:(p:Project)=>void)=>void;undo:()=>void;redo:()=>void;canUndo:boolean;canRedo:boolean;notice:(s:string)=>void;openFreshDemo:()=>void}

export function HouseEditor({p,floor,commit,undo,redo,canUndo,canRedo,notice,openFreshDemo}:Props){
  const [empty]=useState(makeHouse),h=p.house??empty
  const [levelId,setLevelId]=useState(h.levels[0]?.id),level=h.levels.find(l=>l.id===levelId)??h.levels[0]
  const [roomId,setRoomId]=useState<string>(),room=level.rooms.find(r=>r.id===roomId)??level.rooms[0]
  const [selected,setSelected]=useState<string>(),circuit=h.circuits.find(c=>c.id===selected&&c.level===level.id)
  const [marked,setMarked]=useState<string>(),collector=h.collectors.find(c=>c.id===marked&&c.level===level.id),[movingCollector,setMovingCollector]=useState<string>()
  const [tool,setTool]=useState<Tool>('select'),[step,setStep]=useState(25),[ortho,setOrtho]=useState(true)
  const [pen,setPen]=useState<Point[]>([]),[cursor,setCursor]=useState<Point>(),penRef=useRef<Point[]>([]),[measured,setMeasured]=useState<Point[]>([])
  const [preview,setPreview]=useState<AutoResult>(),[progress,setProgress]=useState<Stage>(),worker=useRef<Worker|undefined>(undefined)
  const [useCollector,setUseCollector]=useState(''),[useWay,setUseWay]=useState(1)
  const [auto,setAuto]=useState<AutoSetup>(),previewOrigin=useRef<Project|undefined>(undefined),appliedSetup=useRef<AutoSetup|undefined>(undefined)
  const [coverage,setCoverage]=useState<FloorCoverage[]>([]),[showCoverage,setShowCoverage]=useState(false),[mapFrom,setMapFrom]=useState<number>()
  const [running,setRunning]=useState<'layout'|'coverage'>('layout')
  const [side,setSide]=useState<'left'|'right'|null>(null),[view,setView]=useState<'plan'|'3d'|'solid'>('plan'),[walls,setWalls]=useState(true)
  const [layers,setLayers]=useState<DrawingLayer[]>(Object.keys(drawingLayers) as DrawingLayer[])
  const [version,setFit]=useState(0),[focus,setFocus]=useState<Point>(),[length,setLength]=useState(0),[dIndex,setDim]=useState<number>(),[fix,setFix]=useState<'start'|'end'>('start')
  const [dialog,setDialog]=useState<'layers'|'register'|'documents'|'rectangle'|'calibrate'|'auto'|'knowledge'|'approval'|null>(null),[docID,setDocID]=useState(''),[scale,setScale]=useState(-1),[paper,setPaper]=useState<Paper>('A3'),[detail,setDetail]=useState(true),[exportBusy,setExportBusy]=useState(false)
  const [wRect,setWRect]=useState(4000),[hRect,setHRect]=useState(3000),[nameRect,setNameRect]=useState('Комната')
  const [kind,setKind]=useState<PlanLine['kind']>('partition'),[passKind,setPassKind]=useState<Passage['kind']>('door'),[zoneKind,setZoneKind]=useState<HeatZone['type']>('exclude')
  const [sourceFile,setSourceFile]=useState<File>(),[pageNumber,setPageNumber]=useState(1),[pageCount,setPageCount]=useState(1)
  const installerProfiles=useStore(s=>s.installerProfiles),saveProfile=useStore(s=>s.saveInstallerProfile),removeProfile=useStore(s=>s.removeInstallerProfile)
  const availableRooms=useMemo(()=>h.levels.flatMap(l=>l.rooms.filter(r=>r.heated!==false).map(r=>({key:planKey(l.id,r.id),level:l,room:r}))),[h.levels])
  const review=useMemo(()=>dialog==='approval'?floorReview(h):[],[dialog,h])
  const approved=useMemo(()=>floor&&floorApproved(h),[floor,h])
  const rows=useMemo(()=>loopRows(h),[h]),localRows=useMemo(()=>rows.filter(r=>r.level.id===level.id),[rows,level.id]),localCollectors=useMemo(()=>h.collectors.filter(c=>c.level===level.id),[h.collectors,level.id])
  const roomRows=useMemo(()=>localRows.filter(r=>room&&circuitInRoom(r.c,room.id)),[localRows,room?.id])
  const demo=p.demoVersion!==undefined||p.name.toLocaleLowerCase('ru').startsWith('демонстрационный дом')
  const oldDemo=demo&&((p.demoVersion??0)<3.3||localRows.length>0&&localRows.every(r=>!isConnected(r)))
  const neighboringAxes=useMemo(()=>tool==='manual'?roomRows.filter(r=>r.c.id!==circuit?.id).flatMap(r=>pipeSegments(r.trace)
    .map(s=>[[s.a[0],s.a[2]],[s.b[0],s.b[2]]] as [Point,Point])):[],[tool,roomRows,circuit?.id])
  const purchase=useMemo(()=>packCoils(rows,true),[rows])
  const row=rows.find(r=>r.c.id===circuit?.id),sheets=useMemo(()=>floorSheets(p),[p.house]),doc=sheets.find(s=>s.id===docID)??sheets.find(s=>s.level===level.id)
  const docImage=useMemo(()=>dialog==='documents'&&doc?floorSheet(p,doc,scale,paper,detail):undefined,[dialog,doc,scale,paper,detail,p])
  const autoCollector=localCollectors.find(c=>c.id===useCollector)
  const modalCollector=h.collectors.find(c=>c.id===auto?.collect)
  const drawnCoverage=useMemo(()=>showCoverage?(preview?.rooms.filter(r=>r.level===level.id).map(r=>r.coverage)??(mapFrom===p.updated?coverage:[])):[],[showCoverage,preview,mapFrom,p.updated,coverage,level.id])
  const zone=level.rooms.flatMap(r=>r.zones).find(z=>z.id===marked),line=level.lines.find(x=>x.id===marked),pass=level.passages.find(x=>x.id===marked)

  function draw(next:Point[]){penRef.current=next;setPen(next)}
  function begin(next:Tool){draw([]);setTool(next);setView('plan');setPreview(undefined);setSide(null);setLength(0);setMovingCollector(undefined);if(next==='measure')setMeasured([])}
  useEffect(()=>()=>worker.current?.terminate(),[])
  useEffect(()=>{
    const escape=(e:KeyboardEvent)=>{if(e.key==='Escape'&&!document.querySelector('dialog[open]')){cancelWorker();setPreview(undefined);setSide(null);draw([]);setTool('select');setMovingCollector(undefined)}}
    window.addEventListener('keydown',escape);return()=>window.removeEventListener('keydown',escape)
  },[])
  const edit=(update:(h:House)=>void)=>commit(d=>{d.house??=structuredClone(h);update(d.house);boilerSync(d)})
  const editLevel=(update:(l:typeof level)=>void)=>edit(h=>update(h.levels.find(l=>l.id===level.id)!))
  const editRoom=(update:(r:HouseRoom)=>void)=>room&&editLevel(l=>update(l.rooms.find(r=>r.id===room.id)!))
  const editCircuit=(update:(c:Circuit)=>void)=>circuit&&edit(h=>update(h.circuits.find(c=>c.id===circuit.id)!))
  function selectLevel(id:string,keepPreview=false){
    cancelWorker()
    if(!keepPreview){setPreview(undefined);setShowCoverage(false)}
    setCoverage([]);setLevelId(id);setRoomId(undefined);setSelected(undefined);setMarked(undefined);setUseCollector('');draw([]);setFit(n=>n+1)
  }
  function selectRoom(id:string){
    setRoomId(id);setMarked(undefined);setSelected(undefined)
    if(!preview){setCoverage([]);setShowCoverage(false)}
  }
  function chooseRow(r:LoopRow,focus=false){
    if(r.level.id!==level.id)selectLevel(r.level.id)
    setSelected(r.c.id);setRoomId(r.c.room);setMarked(undefined);setView('plan')
    if(focus&&r.c.points[0])setFocus([...r.c.points[0]])
    if(window.innerWidth<940)setSide('right')
  }
  function geometry(next:Point[],name:string){
    if(!validPolygon(next)){notice('Контур должен быть замкнутым, без пересечений и вырожденных сторон');return}
    if(tool==='outline')editLevel(l=>{l.outline=next})
    else if(tool==='zone'&&room){
      if(next.some(q=>!inside(q,room.outline))){notice('Зона должна находиться внутри комнаты');return}
      const id=uid();editRoom(r=>r.zones.push({id,name:zoneKind==='pitch'?'Зона другого шага':zoneKind==='leads'?'Только подводки':'Без укладки',type:zoneKind,outline:next,offset:10,step:zoneKind==='pitch'?100:undefined}));setMarked(id)
    }else{
      if(next.some(q=>!inside(q,level.outline))){notice('Комната выходит за наружный контур. Измените контур здания.');return}
      const r=makeRoom(name,next);editLevel(l=>l.rooms.push(r));selectRoom(r.id)
    }
    begin('select')
  }
  function nextName(){
    const used=new Set(h.circuits.map(c=>c.name))
    let n=1;while(used.has('ТП-'+String(n).padStart(2,'0')))n++
    return 'ТП-'+String(n).padStart(2,'0')
  }
  const working=useMemo<Circuit|undefined>(()=>room&&(tool==='manual'||(circuit&&['feed','back'].includes(tool)))?{
    ...(circuit??{id:'preview',name:'Новый контур',level:level.id,room:room.id,settings:{...room.heat},origin:'manual' as const,color:circuitColors[h.circuits.length%circuitColors.length]}),
    points:tool==='manual'?pen:circuit!.points,collector:circuit?.collector??autoCollector?.id,way:circuit?.way??(autoCollector?useWay:undefined),
    feed:tool==='feed'?pen:circuit?.feed,back:tool==='back'?pen:circuit?.back,
  }:undefined,[tool,room,circuit,pen,autoCollector?.id,useWay,level.id,h.circuits.length])
  const manual=useMemo(()=>working&&working.points.length>=2?loopCheck(working,level,h.collectors.find(c=>c.id===working.collector),h.circuits,h.collectors):undefined,[working,level,h.collectors,h.circuits])
  function saveStroke(){
    if(!working||!manual)return
    if(circuit&&tool!=='manual'){
      editCircuit(c=>{if(tool==='feed')c.feed=pen;else if(tool==='back')c.back=pen})
      const issue=manual.issues.find(i=>i.blocking)
      if(issue)notice('Подводка сохранена для правки. '+issue.message)
      begin('select');return
    }
    const issue=manual.issues.find(i=>i.blocking)
    const item={...working,id:circuit?.id??uid(),name:circuit?.name??nextName()}
    if(circuit)editCircuit(c=>Object.assign(c,item));else edit(h=>h.circuits.push(item))
    begin('select');setSelected(item.id);notice(issue?'Черновик сохранён. '+issue.message:item.name+' · '+meters(manual.trace.total)+' м')
  }
  function snapped(at:Point,grid=step,base:Point=[0,0]){
    const hit=level.rooms.flatMap(r=>r.outline).concat(level.outline).find(x=>dist2(x,at)<Math.max(12,step))
    return hit??snapPlan(at,base,grid)
  }
  function manualPt(at:Point){
    const origin=penRef.current[0]
    if(!room)return
    const r=box2(room.outline),base:Point=origin??[r.x+room.heat.inner+room.heat.diameter/2,r.z+room.heat.inner+room.heat.diameter/2]
    const settings=circuit?.settings??room.heat
    const pitch=step?settings.step:0,pt=snapPlan(at,base,pitch)
    const next=addStrokePoint(penRef.current,pt,Math.max(8,pitch*.65,settings.radius*.45),ortho)
    if(next!==penRef.current)draw(next)
  }
  function pick(at:Point,key:string|null,dragged:boolean){
    const [type,id]=(key??'').split(':')
    const q=snapped(at)
    if(tool==='select'){
      if(type==='room')selectRoom(id)
      if(type==='loop'){const hit=h.circuits.find(c=>c.id===id);setSelected(id);setRoomId(hit?.room);setMarked(undefined)}
      if(['collector','line','pass','zone'].includes(type)){setMarked(id);setSelected(undefined)}
      if(type==='dim'){setLength(0);setDim(+id)}
      if(key&&window.innerWidth<940&&type!=='dim')setSide('right')
      return
    }
    if(tool==='measure'){setMeasured(m=>m.length===1?[...m,q]:[q]);return}
    if(tool==='manual'){if(!dragged)manualPt(at);return}
    if(tool==='feed'||tool==='back'){draw(addStrokePoint(penRef.current,q,10,ortho));return}
    if(tool==='calibrate'){const n=[...penRef.current.slice(0,1),at];draw(n);if(n.length===2)setDialog('calibrate');return}
    if(tool==='pass'){
      const candidates=[...level.rooms.flatMap(r=>edges(r.outline)),...edges(level.outline),...level.lines.filter(l=>l.kind==='partition'||l.kind==='joint').map(l=>[l.from,l.to] as [Point,Point])]
      const [a,b]=candidates.sort(([a,b],[c,d])=>distanceToLine(q,a,b)-distanceToLine(q,c,d))[0]
      const t=Math.max(0,Math.min(1,((q[0]-a[0])*(b[0]-a[0])+(q[1]-a[1])*(b[1]-a[1]))/dist2(a,b)**2)),at:Point=[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t]
      const id=uid();editLevel(l=>l.passages.push({id,kind:passKind,at,width:passKind==='sleeve'?250:850,name:passKind==='window'?'Окно':passKind==='sleeve'?'Гильза':'Дверной проём'}));begin('select');setMarked(id);return
    }
    if(tool==='collector'){
      if(!inside(q,level.outline)){notice('Выберите точку внутри контура этажа');return}
      if(movingCollector){
        edit(h=>{h.collectors.find(c=>c.id===movingCollector)!.at=q})
        begin('select');setMarked(movingCollector);return
      }
      const c:Collector={id:uid(),level:level.id,name:'К'+(h.collectors.length+1),at:q,angle:0,ways:4,spacing:50,barGap:120,height:480,thread:'Евроконус 3/4″',diameter:16,cabinet:true,meters:true,servo:false}
      edit(h=>h.collectors.push(c));begin('select');setMarked(c.id);setUseCollector(c.id);return
    }
    if(tool==='room'&&length===-1){geometry(rect(q[0],q[1],wRect,hRect),nameRect);return}
    let v=q
    const current=penRef.current,last=current.at(-1)
    if(last&&ortho)v=Math.abs(q[0]-last[0])>=Math.abs(q[1]-last[1])?[q[0],last[1]]:[last[0],q[1]]
    if(last&&length>0&&dist2(v,last)>1){const f=length/dist2(v,last);v=[last[0]+(v[0]-last[0])*f,last[1]+(v[1]-last[1])*f];setLength(0)}
    if(current.length>=3&&dist2(q,current[0])<Math.max(60,step*2)){geometry(current,'Комната '+(level.rooms.length+1));return}
    if(last&&dist2(v,last)<1)return
    if(tool==='line'&&last){
      const id=uid();editLevel(l=>l.lines.push({id,kind,from:last,to:v,name:kind==='partition'?'Перегородка':kind==='joint'?'Деформационный шов':kind==='column'?'Колонна':'Граница стяжки',width:kind==='column'?300:kind==='partition'?110:25}))
      begin('select');setMarked(id);return
    }
    draw([...current,v])
  }
  function openAuto(all=false,fromCircuit=false){
    if(progress||!room)return
    if(room.heated===false&&!all){notice('Комната исключена из укладки. Включите отопление в свойствах.');return}
    const active=planKey(level.id,room.id),selected=availableRooms.filter(r=>all?r.level.id===level.id:r.key===active)
    if(!selected.length)return
    const previous=fromCircuit?circuit:undefined
    const collector=all?undefined:localCollectors.find(c=>c.id===(previous?.collector??room.collectorId??autoCollector?.id))
    setAuto({roomIds:selected.map(r=>r.key),active:selected.some(r=>r.key===active)?active:selected[0].key,
      settings:Object.fromEntries(availableRooms.map(r=>[r.key,{...r.room.heat}])),
      temperatureZones:Object.fromEntries(availableRooms.map(r=>[r.key,r.room.temperatureZone??''])),spool:{...defaultSpoolOptions},
      collect:collector?.id??'',way:collector?.id===previous?.collector?previous?.way??1:useWay,replace:'auto',
      mode:all||localCollectors.length?'required':'draft',profile:'balanced',original:fromCircuit?previous?.id:undefined,
      scope:all?'level':'room',balance:{scope:all?'level':'room',tolerance:room.heat.tolerance},steps:defaultPitchSteps})
    setDialog('auto')
  }
  function chooseScope(a:AutoSetup,scope:BalanceScope,collect=a.collect){
    const activeCollector=h.collectors.find(c=>c.id===collect)
    const local=availableRooms.filter(r=>r.level.id===level.id)
    const activeLocal=local.find(r=>r.key===a.active)??local.find(r=>r.room.id===room?.id)??local[0]
    const attached=activeCollector?availableRooms.filter(r=>r.level.id===activeCollector.level&&
      (r.room.collectorId===collect||h.circuits.some(c=>c.level===r.level.id&&circuitInRoom(c,r.room.id)&&c.collector===collect))):[]
    const selected=scope==='house'?availableRooms:scope==='level'?local:scope==='collector'?
      (attached.length?attached:activeCollector?local.filter(r=>r.key===activeLocal?.key&&r.level.id===activeCollector.level):[]):
      scope==='group'?availableRooms.filter(r=>a.roomIds.includes(r.key)):(activeLocal?[activeLocal]:[])
    const roomIds=selected.map(r=>r.key),active=roomIds.includes(a.active)?a.active:roomIds[0]??a.active
    return {...a,scope,roomIds,active,collect:scope==='house'||scope==='group'?'':collect,
      mode:scope==='collector'?'required':a.mode,way:scope!==a.scope?1:a.way,balance:{...a.balance,scope}}
  }
  function loadInstaller(a:AutoSetup,profile:InstallerProfile){
    const heat={...a.settings[a.active],...profile.heat,product:profile.heat.product,bendMethod:profile.heat.bendMethod}
    const next=profile.priority==='coil'?chooseProfile(a,'coil'):chooseScope(a,profile.balance.scope)
    return {...next,settings:{...a.settings,[next.active]:{...heat,gost70834:a.settings[next.active].gost70834}},
      steps:profile.steps,profile:profile.priority,balance:{...profile.balance}}
  }
  function chooseProfile(a:AutoSetup,profile:FloorProfile):AutoSetup{
    return profile==='coil'?{...chooseScope(a,'level',''),profile,mode:'required',way:1}:{...a,profile}
  }
  function replacementIds(setup:AutoSetup){
    return h.circuits.filter(c=>!c.shared&&setup.roomIds.includes(planKey(c.level,c.room))&&
      (setup.replace==='all'||setup.replace==='auto'&&c.origin==='auto')).map(c=>c.id)
  }
  function cancelWorker(){
    worker.current?.terminate();worker.current=undefined;setProgress(undefined)
  }
  function runFloor(request:LayRequest){
    let w:Worker
    try{w=new FloorWorker()}catch{notice('Не удалось запустить расчёт в фоновом потоке');return}
    worker.current=w
    const revision=p.updated
    setRunning(request.kind);setProgress({done:0,total:request.kind==='layout'?
      request.selection.reduce((n,s)=>n+s.rooms.length,0):request.rooms.length})
    w.onmessage=({data}:MessageEvent<LayMessage>)=>{
      if(worker.current!==w)return
      if(data.result||data.coverage||data.error)cancelWorker()
      else setProgress(data)
      if(data.result){setPreview(data.result);setShowCoverage(true);setSide(null)}
      if(data.coverage){setCoverage(data.coverage);setMapFrom(revision);setShowCoverage(true)}
      if(data.error)notice(data.error)
    }
    w.onerror=()=>{if(worker.current===w){cancelWorker();notice('Расчёт остановился до получения результата')}}
    w.postMessage(request)
  }
  function startAuto(){
    if(!auto||progress)return
    const selection=h.levels.map(l=>({level:l,rooms:l.rooms.filter(r=>auto.roomIds.includes(planKey(l.id,r.id)))
      .map(r=>({...r,heat:auto.settings[planKey(l.id,r.id)],temperatureZone:auto.temperatureZones[planKey(l.id,r.id)]||undefined}))})).filter(s=>s.rooms.length)
    if(!selection.length||auto.scope==='collector'&&!modalCollector)return
    const previous=h.circuits.find(c=>c.id===auto.original&&c.collector===modalCollector?.id&&c.way===auto.way)
    const lead:Leads|undefined=previous&&modalCollector?{collector:modalCollector,way:auto.way,feed:previous.feed,back:previous.back}:undefined
    const replaceIds=replacementIds(auto)
    begin('select');setDialog(null);previewOrigin.current=p;appliedSetup.current=auto
    runFloor({kind:'layout',selection,existing:h.circuits,collectors:h.collectors,
      options:{profile:auto.profile,connection:auto.mode,collectorId:auto.collect||undefined,firstWay:auto.way,manual:lead,
        balance:auto.profile==='even'?auto.balance:undefined,spool:auto.profile==='coil'?auto.spool:undefined},replaceIds})
  }
  function toggleCoverage(){
    if(showCoverage&&drawnCoverage.length){setShowCoverage(false);return}
    setView('plan')
    if(preview){setShowCoverage(true);return}
    if(!room||progress)return
    runFloor({kind:'coverage',level,rooms:[room],existing:h.circuits,collectors:h.collectors})
  }
  function acceptAuto(){
    const setup=appliedSetup.current
    if(!preview?.circuits.length||!setup)return
    if(previewOrigin.current!==p){notice('Проект изменился. Запустите расчёт заново.');setPreview(undefined);return}
    const touched=new Set(preview.circuits.flatMap(c=>circuitRooms(c).map(id=>planKey(c.level,id))))
    edit(h=>{
      const ids=new Set(preview.replaced)
      h.circuits=h.circuits.filter(c=>!ids.has(c.id)||!circuitRooms(c).every(id=>touched.has(planKey(c.level,id))))
      for(const l of h.levels)for(const draft of l.rooms){
        const key=planKey(l.id,draft.id),input=setup.settings[key]
        if(input&&touched.has(key)){
          const used=preview.circuits.filter(c=>c.level===l.id&&circuitInRoom(c,draft.id)),patterns=new Set(used.map(c=>c.settings.pattern))
          draft.heat={...input,step:preview.rooms.find(r=>r.level===l.id&&r.room===draft.id)?.step??input.step,
            pattern:input.pattern==='auto'||!patterns.size?input.pattern:patterns.size===1?used[0].settings.pattern:'mixed'}
          if(setup.profile==='coil')draft.temperatureZone=setup.temperatureZones[key]||undefined
        }
      }
      const previousNames=new globalThis.Map(p.house?.circuits.map(c=>[c.id,c.name])),used=new Set(h.circuits.map(c=>c.name));let i=1
      for(const c of preview.circuits){
        const previous=previousNames.get(c.id)
        if(previous&&!used.has(previous)){
          h.circuits.push({...c,name:previous});used.add(previous);continue
        }
        while(used.has('ТП-'+String(i).padStart(2,'0')))i++
        const name='ТП-'+String(i++).padStart(2,'0')
        h.circuits.push({...c,name});used.add(name)
      }
    })
    if(preview.circuits.length===1&&preview.circuits[0].level===level.id)setSelected(preview.circuits[0].id)
    else setSelected(undefined)
    notice((preview.complete?'Сохранено контуров · ':'Черновик сохранён · контуров ')+preview.circuits.length)
    setPreview(undefined);setShowCoverage(false)
  }
  async function loadUnderlay(file:File,page=1){
    try{
      const {importUnderlay}=await import('./planImport'),r=await importUnderlay(file,page)
      setSourceFile(file);setPageNumber(r.value.page??1);setPageCount(r.pages)
      editLevel(l=>{l.underlay=r.value});notice('Подложка загружена. Для масштаба выберите две точки.')
    }catch(e){notice(e instanceof Error?e.message:'Не удалось открыть подложку')}
  }
  async function saveDoc(format:'pdf'|'svg'|'png'|'all'){
    if(!doc||!docImage)return
    setExportBusy(true)
    try{
      const name=doc.title.replace(/[ /\\]/g,'-')
      if(format==='svg')download(docImage.markup,name+'.svg','image/svg+xml')
      else if(format==='png')download(await (await fetch(await raster(docImage.markup,docImage.w,docImage.h))).blob(),name+'.png')
      else download(await floorPdf(p,format==='all'?sheets:[doc],scale,paper,detail),(format==='all'?'Тёплый пол — комплект':name)+'.pdf')
    }catch(e){notice(e instanceof Error?e.message:'Не удалось экспортировать чертёж')}
    finally{setExportBusy(false)}
  }

  const previewRows=useMemo(()=>preview?.circuits.filter(c=>c.level===level.id).map(c=>{
    const collector=h.collectors.find(q=>q.id===c.collector)
    return {...loopCheck(c,level,collector),c,level,room:level.rooms.find(r=>r.id===c.room),collector,area:0}
  }),[preview,level,h.collectors])
  const shownRows=previewRows?[...localRows.filter(r=>!preview?.replaced.includes(r.c.id)||
    !previewRows.some(q=>circuitInRoom(q.c,r.c.room))),...previewRows]:localRows
  const spoolTarget=auto?.profile==='coil'&&auto.settings[auto.active]?spoolWindow(auto.settings[auto.active],auto.spool.remainder):undefined
  const tabs=(floor?[
    ['select',MousePointer2],['manual',Waypoints],['collector',Layers3],['zone',CircleSlash],['measure',Ruler],['pan',Hand],
  ]:[
    ['select',MousePointer2],['room',Square],['outline',ScanLine],['line',DraftingCompass],['pass',ChevronRight],['measure',Ruler],['pan',Hand],
  ]) as [Tool,typeof Ruler][]
  const actionName=tool==='manual'?(manual?.issues.some(i=>i.blocking)?'Сохранить черновик':'Сохранить контур'):tool==='feed'||tool==='back'?'Сохранить подводку':'Замкнуть контур'
  return <div className={'house-editor '+(floor?'floor-editor':'')}>
    <div className="house-bar">
      <div className="house-tool-group"><IconButton label="Отмена" onClick={undo} disabled={!canUndo}><Undo2 size={16}/></IconButton><IconButton label="Повтор" onClick={redo} disabled={!canRedo}><Redo2 size={16}/></IconButton></div>
      <div className="house-tool-group desktop-plan-tools">{tabs.map(([id,Icon])=><button className={id===tool?'active':''} title={hints[id]} aria-label={names[id]} key={id} onClick={()=>{if(id==='manual')setSelected(undefined);begin(id)}}><Icon size={16}/><span>{names[id]}</span></button>)}</div>
      <div className="house-tool-group">
        {floor&&<button aria-label="Автоукладка" className="plan-auto" disabled={!room||!!progress} onClick={()=>openAuto()}><Flame size={16}/><span>Автоукладка</span></button>}
        {floor&&<button onClick={()=>setDialog('register')}><PencilRuler size={16}/><span>Контуры</span></button>}
        {floor&&<IconButton label="Инженерная база" onClick={()=>setDialog('knowledge')}><BookOpen size={16}/></IconButton>}
        {floor&&<IconButton label="Проверка монтажного выпуска" active={approved} onClick={()=>setDialog('approval')}><ShieldCheck size={16}/></IconButton>}
        {floor&&<IconButton label="Карта покрытия" disabled={!room||!!progress} active={showCoverage} onClick={toggleCoverage}><Map size={16}/></IconButton>}
        <IconButton label="Вписать план" onClick={()=>{setFit(v=>v+1);setFocus(undefined)}}><Maximize size={16}/></IconButton>
        <IconButton label="Параметры плана" onClick={()=>setDialog('layers')}><Layers3 size={16}/></IconButton>
      </div>
    </div>
    {floor&&<FloorSummary level={level} rows={localRows} open={()=>setDialog('register')}/>}
    {floor&&oldDemo&&<aside className="demo-copy-note"><span>Вы открыли сохранённую копию демо.</span>
      <button className="subtle" onClick={()=>{cancelWorker();openFreshDemo()}}>Открыть свежую копию</button>
    </aside>}
    <div className="house-workspace">
      <aside className={'house-left '+(side==='left'?'mobile-open':'')} aria-label="Этажи и комнаты">
        <div className="house-side-title"><span>Структура дома</span><IconButton label="Новый этаж" onClick={()=>{const l=makeLevel(h.levels.length+1);edit(h=>h.levels.push(l));selectLevel(l.id)}}><Plus size={16}/></IconButton></div>
        <div className="house-scroll">
          {h.levels.map(l=><div key={l.id} className="house-level">
            <button className={level.id===l.id?'active':''} onClick={()=>selectLevel(l.id)}><Layers3 size={15}/><strong>{l.name}</strong><span>{fmt(l.elevation/1000)} м</span></button>
            {l.id===level.id&&<div className="house-rooms">
              {l.rooms.map(r=><button className={r.id===room?.id?'active':''} key={r.id} onClick={()=>{selectRoom(r.id);setSide(null)}}><Square size={13}/><span>{r.name}</span><small>{fmt(area(r.outline)/1e6)} м²</small></button>)}
              <button onClick={()=>{begin('room');setNameRect('Комната '+(level.rooms.length+1));setDialog('rectangle')}}><Plus size={13}/><span>Комната по размерам</span></button>
            </div>}
          </div>)}
          {floor&&<><div className="house-side-title"><span>Контуры этажа</span><IconButton label="Ведомость контуров" onClick={()=>setDialog('register')}><PencilRuler size={16}/></IconButton></div>
            <div className="house-rooms">{localRows.map(r=><button className={r.c.id===selected?'active':''} key={r.c.id} onClick={()=>{setSelected(r.c.id);setRoomId(r.c.room);setMarked(undefined);setSide(null)}}><i className="loop-swatch" style={{background:r.c.color}}/><span>{r.c.name}</span><small>{meters(r.trace.total)} м</small></button>)}</div>
          </>}
        </div>
        {floor&&<div className="house-side-bottom"><button className="subtle full" onClick={()=>setDialog('register')}>Ведомость контуров</button><button className="subtle full" disabled={!doc} onClick={()=>{setDocID('floor-'+level.id);setDialog('documents')}}>Чертежи тёплого пола</button></div>}
      </aside>
      <main className="house-canvas">
        <div className="house-view"><button className={view==='plan'?'active':''} onClick={()=>setView('plan')}>План</button>{floor&&<><button className={view==='3d'?'active':''} onClick={()=>setView('3d')}><Box size={14}/> 3D</button><button className={view==='solid'?'active':''} onClick={()=>setView('solid')}>Материалы</button>{view!=='plan'&&<button onClick={()=>setWalls(!walls)} aria-pressed={walls}>{walls?'Скрыть стены':'Показать стены'}</button>}</>}</div>
        {view==='plan'?<FloorDrawing level={level} rows={shownRows} collectors={localCollectors} room={room?.id} selected={selected} marked={marked} floor={floor} coverage={drawnCoverage} tool={tool} grid={step} pen={pen} cursor={cursor} pick={pick} layers={layers}
          move={(pt,drag)=>{if(drag&&tool==='manual')manualPt(pt);if(tool!=='select'&&tool!=='pan')setCursor(snapped(pt))}} preview={manual?.trace} invalid={manual?.issues.some(i=>i.blocking)} fit={version} focus={focus} dimension={setDim} measured={tool==='measure'?measured:[]}/>:
          <Suspense fallback={<div className="plan-empty">Загрузка 3D</div>}><HeatPreview3D level={level} rows={shownRows} collectors={localCollectors} selected={selected} walls={walls} technical={view==='3d'}/></Suspense>}
        {!level.rooms.length&&tool==='select'&&view==='plan'&&<div className="plan-empty"><strong>Создайте первую комнату</strong><button className="primary" onClick={()=>{begin('room');setNameRect('Комната 1');setDialog('rectangle')}}>Комната по размерам</button><button className="subtle" onClick={()=>begin('room')}>Нарисовать на плане</button></div>}
        {tool!=='select'&&tool!=='pan'&&<div className="plan-instruction"><div><strong>{names[tool]}</strong><small>{hints[tool]}</small></div>
          {tool==='line'&&<select aria-label="Тип линии" value={kind} onChange={e=>setKind(e.target.value as PlanLine['kind'])}><option value="partition">Стена</option><option value="joint">Шов</option><option value="pour">Стяжка</option><option value="column">Колонна</option></select>}
          {tool==='pass'&&<select aria-label="Тип прохода" value={passKind} onChange={e=>setPassKind(e.target.value as Passage['kind'])}><option value="door">Дверь</option><option value="window">Окно</option><option value="sleeve">Гильза</option></select>}
          {tool==='zone'&&<select aria-label="Тип зоны" value={zoneKind} onChange={e=>setZoneKind(e.target.value as HeatZone['type'])}><option value="exclude">Без труб</option><option value="leads">Только подводки</option><option value="pitch">Другой шаг</option></select>}
          {pen.length>=1&&<IconButton label="Удалить последнюю точку" onClick={()=>draw(pen.slice(0,-1))}><Undo2 size={17}/></IconButton>}
          {pen.length>0&&['room','outline','line','zone'].includes(tool)&&<input aria-label="Точная длина следующей стороны, мм" title="Точная длина следующей стороны, мм" type="number" min="0" value={length||''} onChange={e=>setLength(+e.target.value)} placeholder="Длина, мм"/>}
          {((pen.length>=3&&['room','outline','zone'].includes(tool))||((tool==='manual'||tool==='feed'||tool==='back')&&!!manual))&&<button className="primary" onClick={()=>['room','outline','zone'].includes(tool)?geometry(pen,'Комната '+(level.rooms.length+1)):saveStroke()}><Check size={15}/>{actionName}</button>}
          <IconButton label="Отменить инструмент" onClick={()=>begin('select')}><Eraser size={16}/></IconButton>
        </div>}
        {manual&&working&&<div className="plan-live">
          <strong>{working.name}</strong><span>Ø{working.settings.diameter} · укладка {meters(manual.trace.body)} м</span><span>Подводки {meters(manual.trace.feed+manual.trace.back)} м</span><b>{meters(manual.trace.total)} м измерено</b><span>До предела {meters(lengthLimit(working.settings)-manual.trace.total)} м · от стены {cursor&&room?fmt(gap(cursor,room.outline)):'—'} мм</span>
          {cursor&&neighboringAxes.length>0&&<span>До соседней оси {fmt(neighboringAxes.reduce((m,[a,b])=>Math.min(m,distanceToLine(cursor,a,b)),Infinity))} мм</span>}
          {manual.issues[0]&&<small>{manual.issues[0].message}</small>}
        </div>}
        {progress&&<div className="plan-preview"><strong>{running==='layout'?'Автоукладка':'Карта покрытия'} {progress.done} / {progress.total}</strong>
          {progress.room&&<span>{progress.room} · {progress.phase&&phases[progress.phase]}{progress.found!==undefined?' · трасс '+progress.found:''}</span>}
          <progress value={progress.done} max={progress.total}/><button className="subtle" onClick={cancelWorker}>Остановить</button></div>}
        {preview&&<div className="plan-preview plan-preview-result" aria-live="polite">
          <strong className={preview.complete?'':'auto-result-warning'}>{preview.complete?'Площадь покрыта':preview.spools?'Проверка этажа · есть замечания':'Раскладка неполная'}</strong>
          <div className="plan-preview-details">
          {preview.spools?.map(s=><div className="spool-result" key={s.level}>
            <strong>Целые бухты · {s.full}</strong><span>Остаточные · {s.remaining} · без подтверждённой длины · {s.unverified}</span>
            <small>{s.examined} проверенных вариантов · {s.merged} общих контуров</small>
          </div>)}
          {preview.rooms.map(r=><div key={planKey(r.level??level.id,r.room)} className="auto-result-room">
            <button className="auto-result-focus" onClick={()=>{
              const shown=h.levels.find(l=>l.id===r.level)??level
              if(shown.id!==level.id)selectLevel(shown.id,true)
              const gap=r.coverage.uncoveredRuns[0],target=shown.rooms.find(q=>q.id===r.room)
              const b=target&&box2(target.outline)
              setRoomId(r.room);setSelected(undefined);setShowCoverage(true);setView('plan')
              if(gap)setFocus([gap.x+gap.width/2,gap.z+gap.height/2])
              else if(b)setFocus([(b.x+b.right)/2,(b.z+b.back)/2])
            }}><strong>{r.name}{r.level!==level.id?' · '+(h.levels.find(l=>l.id===r.level)?.name??''):''}</strong><span>{r.coverage.eligible?fmt(Math.min(r.coverage.missed?99.99:100,r.coverage.covered/r.coverage.eligible*100)):'0'}%</span></button>
            <span>Покрыто {fmt(r.coverage.covered)} из {fmt(r.coverage.eligible)} м²{r.coverage.uncovered>0?' · без труб '+(r.coverage.uncovered<.01?'<0,01':fmt(r.coverage.uncovered))+' м²':''}</span>
            {previewRows?.filter(q=>circuitInRoom(q.c,r.room)&&q.c.level===(r.level??level.id)).map(q=><small key={q.c.id}>
              {q.c.shared&&circuitRoomTitle(q.c,q.level)+' · '}{patternLabels[q.c.settings.pattern]} · {q.c.settings.step} мм · {meters(q.trace.body)} м укладка
              {isConnected(q)?' + '+meters(q.trace.feed+q.trace.back)+' м подводки = '+meters(q.trace.total)+' м':' · без подводок'}
              {preview.spools&&isConnected(q)&&' · '+fmt(q.trace.total/1000+q.c.settings.reserve)+' м с запасом'}
            </small>)}
            {r.messages.map((m,i)=><small className="plan-warning" key={i}>{m}</small>)}
            {r.decisions?.map((m,i)=><small key={'decision'+i}>{m}</small>)}
          </div>)}
          {preview.balance?.map((b,i)=><div key={i} className={b.reached?'balance-result':'balance-result plan-warning'}>
            <strong>{b.label}</strong><small>{explainBalance(b)}</small>
          </div>)}
          {preview.messages.map((m,i)=><small key={'global'+i}>{m}</small>)}
          {preview.replaced.length>0&&<small>К замене при применении · {preview.replaced.length} контуров</small>}
          {!preview.complete&&preview.circuits.length>0&&<small>Черновик меняет только комнаты, где построены новые трассы. Предыдущая раскладка доступна через отмену.</small>}
          {!preview.spools&&<small>Показан лучший вариант из проверенных.</small>}
          </div>
          <div className="split plan-preview-actions"><button className="subtle" onClick={()=>{setPreview(undefined);setShowCoverage(false)}}>Закрыть</button>
            <button className="primary" disabled={!preview.circuits.length||previewOrigin.current!==p} onClick={acceptAuto}>
              {preview.complete&&preview.rooms.every(r=>r.lengthsVerified)?'Применить':'Сохранить черновик'}
            </button>
          </div>
        </div>}
        {view==='plan'&&drawnCoverage.length>0&&<div className="coverage-legend">
          <strong>Геометрическое покрытие</strong><span><i className="mask-covered"/>Покрыто</span><span><i className="mask-open"/>Без трубы</span>
          <small>Полушаг по двум осям укладки · расчёт по осевой линии</small>
          {!preview&&drawnCoverage.map(c=><small key={c.room}>{fmt(c.covered)} из {fmt(c.eligible)} м² · вне зоны {fmt(c.excluded)} м²</small>)}
        </div>}
        <div className="house-canvas-status"><span>{view==='plan'?hints[tool]:'Поворот · перетаскивание. Масштаб · жест или колесо.'}</span><span>{tool==='measure'&&measured.length===2?'X '+fmt(Math.abs(measured[0][0]-measured[1][0]))+' · Z '+fmt(Math.abs(measured[0][1]-measured[1][1]))+' мм':level.name+' · мм'}</span></div>
      </main>
      <aside className={'house-right '+(side==='right'?'mobile-open':'')} aria-label="Свойства">
        <div className="house-side-title"><span>{circuit?'Контур':collector?'Коллектор':zone?'Зона':pass?'Проход':line?'Линия плана':room?'Помещение':'Этаж'}</span><IconButton label="Закрыть свойства" className="plan-close" onClick={()=>setSide(null)}><ChevronRight size={15}/></IconButton></div>
        <div className="house-scroll plan-properties">
          {collector?<><CollectorPorts collector={collector} rows={localRows} choose={r=>chooseRow(r,true)}/><button className="subtle full" onClick={()=>{begin('collector');setMovingCollector(collector.id)}}>Переместить на плане</button>
          <CollectorFields c={collector} update={values=>{
            if(values.ways!==undefined&&h.circuits.some(c=>c.collector===collector.id&&(c.way??0)>values.ways!)){notice('Сначала переназначьте контуры с удаляемых выходов');return}
            edit(h=>Object.assign(h.collectors.find(c=>c.id===collector.id)!,values))
          }} remove={()=>{
            if(h.circuits.some(c=>c.collector===collector.id)&&!confirm('Снять назначения контуров этому коллектору? Основные трассы сохранятся.'))return
            edit(h=>{h.collectors=h.collectors.filter(c=>c.id!==collector.id);h.circuits.forEach(c=>{if(c.collector===collector.id){delete c.collector;delete c.way}})});setMarked(undefined)
          }}/></>:line?<div className="plan-field-stack">
            <Txt label="Обозначение" value={line.name} onChange={name=>editLevel(l=>{l.lines.find(q=>q.id===line.id)!.name=name})}/>
            <Num label="Ширина" min={1} value={line.width} suffix="мм" onChange={v=>editLevel(l=>{l.lines.find(q=>q.id===line.id)!.width=v})}/>
            <label className="toggle-row">Заблокировать ось<input type="checkbox" checked={!!line.locked} onChange={e=>editLevel(l=>{l.lines.find(q=>q.id===line.id)!.locked=e.target.checked})}/></label>
            <strong>Длина {fmt(dist2(line.from,line.to))} мм</strong>
            {!line.locked&&<PlanCoordinates points={[line.from,line.to]} update={([a,b])=>{if(dist2(a,b)>1)editLevel(l=>Object.assign(l.lines.find(q=>q.id===line.id)!,{from:a,to:b}))}}/>}
            <button className="subtle" disabled={line.locked} onClick={()=>{editLevel(l=>{l.lines=l.lines.filter(q=>q.id!==line.id)});setMarked(undefined)}}>Удалить</button>
          </div>:pass?<div className="plan-field-stack">
            <Txt label="Обозначение" value={pass.name} onChange={name=>editLevel(l=>{l.passages.find(q=>q.id===pass.id)!.name=name})}/>
            <Num label="Ширина прохода" value={pass.width} min={10} max={3000} suffix="мм" onChange={width=>editLevel(l=>{l.passages.find(q=>q.id===pass.id)!.width=width})}/>
            <PlanCoordinates points={[pass.at]} update={([at])=>editLevel(l=>{l.passages.find(q=>q.id===pass.id)!.at=at})}/>
            <button className="subtle" onClick={()=>{editLevel(l=>{l.passages=l.passages.filter(q=>q.id!==pass.id)});setMarked(undefined)}}>Удалить</button>
          </div>:zone?<div className="plan-field-stack">
            <Txt label="Обозначение" value={zone.name} onChange={name=>editLevel(l=>{l.rooms.flatMap(r=>r.zones).find(z=>z.id===zone.id)!.name=name})}/>
            <Num label="Отступ от зоны" value={zone.offset} min={0} max={2000} suffix="мм" onChange={offset=>editLevel(l=>{l.rooms.flatMap(r=>r.zones).find(z=>z.id===zone.id)!.offset=offset})}/>
            {zone.type==='pitch'&&<Num label="Шаг в зоне" value={zone.step??100} min={20} max={2000} suffix="мм" onChange={step=>editLevel(l=>{l.rooms.flatMap(r=>r.zones).find(z=>z.id===zone.id)!.step=step})}/>}
            <PlanCoordinates points={zone.outline} update={outline=>{if(validPolygon(outline))editLevel(l=>{l.rooms.flatMap(r=>r.zones).find(z=>z.id===zone.id)!.outline=outline})}}/>
            <button className="subtle" onClick={()=>{editLevel(l=>l.rooms.forEach(r=>{r.zones=r.zones.filter(z=>z.id!==zone.id)}));setMarked(undefined)}}>Удалить зону</button>
          </div>:circuit&&row?<div className="plan-field-stack">
            <Txt label="Номер контура" value={circuit.name} onChange={name=>editCircuit(c=>{c.name=name.trim()||c.name})}/>
            <div className="plan-note"><i className="loop-swatch" style={{background:circuit.color}}/> {room?.name} · {formatTube(circuit)} · {circuit.settings.step} мм · {patternLabels[circuit.settings.pattern]}</div>
            <div className="plan-metrics"><span>Укладка<strong>{meters(row.trace.body)} м</strong></span><span>Подача<strong>{isConnected(row)?meters(row.trace.feed)+' м':'—'}</strong></span><span>Обратка<strong>{isConnected(row)?meters(row.trace.back)+' м':'—'}</strong></span></div>
            <div className="plan-metrics"><span>Вертикали в подводках<strong>{isConnected(row)?meters(verticalTravel(row))+' м':'—'}</strong></span><span>Полная длина<strong>{isConnected(row)?meters(row.trace.total)+' м':'—'}</strong></span><span>Остаток бухты<strong>{(()=>{const coil=purchase.coils.find(b=>b.ids.includes(circuit.id));return coil?fmt(coil.left)+' м':'—'})()}</strong></span></div>
            <div className="plan-note">{isConnected(row)?'Подключён': 'Ожидает подводок'} · {row.issues.some(i=>i.blocking)?'Есть геометрическая ошибка':row.issues.length?'Есть замечания':'Геометрия проверена'}</div>
            {row.issues.map(i=><button className={'plan-issue '+(i.blocking?'critical':'')} key={i.code} onClick={()=>{if(i.at){setView('plan');setFocus([...i.at]);setSide(null)}}}>{i.message}</button>)}
            <Select label="Коллектор" value={circuit.collector??''} options={[{value:'',label:'Назначить позже'},...localCollectors.map(c=>({value:c.id,label:c.name}))]} onChange={k=>{
              const col=localCollectors.find(c=>c.id===k),pair=col&&Array.from({length:col.ways},(_,i)=>i+1).find(i=>!h.circuits.some(q=>q.id!==circuit.id&&q.collector===k&&q.way===i))
              if(col&&!pair){notice('У коллектора нет свободной пары');return}
              editCircuit(c=>{c.collector=col?.id;c.way=pair})
            }}/>
            {row.collector&&<><Select label="Пара выходов" value={String(circuit.way??'')} options={Array.from({length:row.collector.ways},(_,i)=>i+1).filter(i=>!h.circuits.some(q=>q.id!==circuit.id&&q.collector===circuit.collector&&q.way===i)).map(n=>String(n))} onChange={v=>editCircuit(c=>{c.way=+v})}/>
              <div className="fields-two"><button className="subtle" onClick={()=>{begin('feed');draw(circuit.feed??[])}}>Подача</button><button className="subtle" onClick={()=>{begin('back');draw(circuit.back??[])}}>Обратка</button></div>
              <Num label="Оболочка подводки" value={circuit.jacket??0} min={0} max={100} suffix="мм" onChange={jacket=>editCircuit(c=>{c.jacket=jacket})}/>
            </>}
            {circuit.shared&&<p className="hint">Общий контур · {circuitRoomTitle(circuit,level)}</p>}
            {!circuit.shared&&<div className="fields-two"><button className="subtle" onClick={()=>{begin('manual');draw(circuit.points)}}>Продолжить / править конец</button><button className="subtle" onClick={()=>openAuto(false,true)}>Переложить комнату</button></div>}
            <button className="subtle" disabled={!doc} onClick={()=>{setDocID('loop-'+circuit.id);setDialog('documents')}}>Монтажный лист</button>
            <details className="plan-details"><summary>Параметры и узлы контура</summary><HeatFields settings={circuit.settings} update={v=>editCircuit(c=>Object.assign(c.settings,v))}/><PlanCoordinates points={circuit.points} update={points=>editCircuit(c=>{c.points=points})}/></details>
            {!circuit.shared&&<button className="subtle" onClick={()=>{const dupe={...structuredClone(circuit),id:uid(),name:nextName(),collector:undefined,way:undefined,points:circuit.points.map(([x,z]):Point=>[x+circuit.settings.step,z+circuit.settings.step])};edit(h=>h.circuits.push(dupe));setSelected(dupe.id);notice('Копия смещена на один шаг. Проверьте границы и пересечения.')}}>Копировать со смещением</button>}
            <button className="subtle" onClick={()=>{edit(h=>{h.circuits=h.circuits.filter(c=>c.id!==circuit.id)});setSelected(undefined)}}>Удалить контур</button>
          </div>:room?<div className="plan-field-stack">
            <Txt label="Название" value={room.name} onChange={name=>editRoom(r=>{r.name=name.trim()||r.name})}/>
            <div className="plan-metrics"><span>Площадь<strong>{fmt(area(room.outline)/1e6)} м²</strong></span><span>Периметр<strong>{meters(perimeter(room.outline))} м</strong></span></div>
            {floor?<>
              <label className="toggle-row">Отопление пола в комнате<input type="checkbox" checked={room.heated!==false} onChange={e=>editRoom(r=>{r.heated=e.target.checked?undefined:false})}/></label>
              <RoomCard room={room} level={level} rows={roomRows} collectors={localCollectors} assign={id=>editRoom(r=>{r.collectorId=id||undefined})}
                open={()=>openAuto()} manual={()=>{setSelected(undefined);begin('manual')}} drawing={()=>{setDocID('room-'+room.id);setDialog('documents')}} choose={r=>chooseRow(r)}/>
              <details className="plan-details"><summary>Параметры укладки комнаты</summary>
                <Txt label="Температурная зона" value={room.temperatureZone??''} onChange={v=>editRoom(r=>{r.temperatureZone=v.trim().slice(0,80)||undefined})}/>
                <HeatFields settings={room.heat} update={v=>editRoom(r=>Object.assign(r.heat,v))}/>
              </details>
              <div className="plan-field-stack link-controls">
                <Select label="Коллектор для ручной укладки" value={useCollector} options={[{value:'',label:'Назначить после укладки'},...localCollectors.map(c=>({value:c.id,label:c.name}))]} onChange={v=>{setUseCollector(v);setUseWay(1)}}/>
                {autoCollector&&<Num label="Первый доступный выход от" value={useWay} min={1} max={autoCollector.ways} onChange={setUseWay}/>}
                <button className="subtle full" disabled={!!progress} onClick={()=>openAuto(true)}>Уложить весь этаж</button>
                {room.zones.map(z=><button className="subtle" key={z.id} onClick={()=>setMarked(z.id)}>{z.name}{z.step?' · '+z.step+' мм':''}</button>)}
              </div>
            </>:<>
              <Num label="Уровень чистого пола" value={room.elevation??0} suffix="мм" onChange={elevation=>editRoom(r=>{r.elevation=elevation})}/>
              <details className="plan-details"><summary>Координаты углов</summary><PlanCoordinates points={room.outline} update={outline=>{if(!validPolygon(outline)){notice('Некорректный контур');return}editRoom(r=>{r.outline=outline})}}/></details>
              <p className="hint">Нажмите размер стороны на плане для численного редактирования.</p>
              <button className="subtle full" disabled={h.boiler?.room===room.id} onClick={()=>{
                if(p.units.length&&!confirm('Привязать габариты котельной к этой комнате? Положение оборудования относительно начала координат котельной сохранится.'))return
                edit(h=>{h.boiler={level:level.id,room:room.id}});notice('Размеры котельной связаны с комнатой')
              }}>{h.boiler?.room===room.id?'Связано с котельной':'Назначить котельной'}</button>
              <button className="subtle full" onClick={()=>{
                if(h.circuits.some(q=>q.level===level.id&&circuitInRoom(q,room.id))&&!confirm('Удалить комнату и её контуры, включая общие? Действие можно отменить.'))return
                edit(h=>{const l=h.levels.find(l=>l.id===level.id)!;l.rooms=l.rooms.filter(q=>q.id!==room.id);h.circuits=h.circuits.filter(q=>q.level!==level.id||!circuitInRoom(q,room.id));if(h.boiler?.room===room.id&&h.boiler.level===level.id)delete h.boiler})
              }}>Удалить комнату</button>
            </>}
          </div>:<p className="hint">{floor?'Сначала создайте комнату в плане дома.':'Создайте комнату с точными размерами или нарисуйте контур.'}</p>}
        </div>
        {floor&&<div className="house-side-bottom"><button className="subtle full" onClick={()=>setDialog('register')}>Ведомость</button><button className="subtle full" disabled={!doc} onClick={()=>{setDocID(room?'room-'+room.id:'floor-'+level.id);setDialog('documents')}}><ArrowDownToLine size={15}/> Чертежи</button></div>}
      </aside>
      {side&&<button className="house-mobile-backdrop" aria-label="Закрыть панель" onClick={()=>setSide(null)}/>}
    </div>
    <nav className="house-mobile-tools" aria-label="Инструменты плана">
      <button className={side==='left'?'active':''} onClick={()=>setSide(side==='left'?null:'left')}><Layers3 size={19}/>Этажи</button>
      <button className={tool==='select'?'active':''} onClick={()=>begin('select')}><MousePointer2 size={19}/>Выбрать</button>
      <button className={tool===(floor?'manual':'room')?'active':''} disabled={floor&&!room} onClick={()=>{if(floor)setSelected(undefined);begin(floor?'manual':'room')}}>{floor?<Waypoints size={20}/>:<Square size={19}/>} {floor?'Труба':'Комната'}</button>
      <button className={tool==='pan'?'active':''} onClick={()=>begin('pan')}><Hand size={19}/>Сдвиг</button>
      <button className={side==='right'?'active':''} onClick={()=>setSide(side==='right'?null:'right')}><DraftingCompass size={19}/>Свойства</button>
    </nav>
    {dialog==='auto'&&auto&&<Modal title="Автоукладка" close={()=>setDialog(null)} footer={
      <><button className="subtle" onClick={()=>setDialog(null)}>Закрыть</button>
        <button className="primary" disabled={!auto.roomIds.length||auto.scope==='collector'&&!modalCollector} onClick={startAuto}>Рассчитать</button></>
    }>
      <div className="plan-field-stack auto-setup">
        <Select label="Оптимизация" value={auto.profile} options={Object.entries(profiles).map(([value,label])=>({value,label}))}
          onChange={v=>setAuto(a=>a&&chooseProfile(a,v as FloorProfile))}/>
        {auto.profile==='coil'?<p className="hint">Совместный расчёт этажа · {auto.roomIds.length} помещений</p>:
          <Select label="Зона расчёта" value={auto.scope} options={scopeOptions}
            onChange={scope=>setAuto(a=>a&&chooseScope(a,scope as BalanceScope,scope==='level'?'':a.collect))}/>}
        {auto.roomIds.length>1&&<Select label="Настройки помещения" value={auto.active}
          options={availableRooms.filter(r=>auto.roomIds.includes(r.key)).map(r=>({value:r.key,label:r.room.name+(r.level.id===level.id?'':' · '+r.level.name)}))}
          onChange={active=>setAuto(a=>a&&{...a,active})}/>}
        {auto.roomIds.length===1&&<strong>{availableRooms.find(r=>r.key===auto.active)?.room.name}</strong>}
        {auto.settings[auto.active]&&<HeatFields key={auto.active} layout stockOutside={auto.profile==='coil'} presets={auto.steps} settings={auto.settings[auto.active]} update={values=>setAuto(a=>a&&({...a,settings:{...a.settings,[a.active]:{...a.settings[a.active],...values}}}))}/>}
        {spoolTarget&&<div className="plan-field-stack spool-options">
          <div className="fields-two">
            <Num label="Длина бухты" value={auto.settings[auto.active].spool} suffix="м" min={.1} max={1000} step={.1}
              onChange={spool=>setAuto(a=>a&&({...a,settings:{...a.settings,[a.active]:{...a.settings[a.active],spool}}}))}/>
            <Num label="Монтажный запас" value={auto.settings[auto.active].reserve} suffix="м" min={0} max={100} step={.1}
              onChange={reserve=>setAuto(a=>a&&({...a,settings:{...a.settings,[a.active]:{...a.settings[a.active],reserve}}}))}/>
          </div>
          {auto.roomIds.length>1&&<button className="subtle" onClick={()=>setAuto(a=>{
            if(!a)return a
            const {spool,reserve}=a.settings[a.active]
            return {...a,settings:{...a.settings,...Object.fromEntries(a.roomIds.map(id=>[id,{...a.settings[id],spool,reserve}]))}}
          })}>Применить бухту и запас ко всему этажу</button>}
          <strong>Цель расхода {fmt(spoolTarget.consumptionMin)}–{fmt(spoolTarget.consumptionMax)} м с запасом</strong>
          <small className={spoolTarget.possible?'hint':'plan-warning'}>Цель трассы от {fmt(spoolTarget.minimum/1000)} м с двумя подводками. Предел трассы {fmt(spoolTarget.limit/1000)} м.</small>
          <Num label="Допустимый остаток бухты" value={auto.spool.remainder} suffix="м" min={0} max={10} step={.1} onChange={remainder=>setAuto(a=>a&&{...a,spool:{...a.spool,remainder}})}/>
          <label className="toggle-row"><span>Разрешить общие контуры соседних помещений</span>
            <input type="checkbox" checked={auto.spool.mergeRooms} onChange={e=>setAuto(a=>a&&{...a,spool:{...a.spool,mergeRooms:e.target.checked}})}/>
          </label>
          {auto.spool.mergeRooms&&<><Txt label="Температурная зона этого помещения" placeholder="Например, Жилая 22 °C"
            value={auto.temperatureZones[auto.active]??''} onChange={v=>setAuto(a=>a&&({...a,temperatureZones:{...a.temperatureZones,[a.active]:v.trim().slice(0,80)}}))}/>
            <small className="hint">В настройках каждой комнаты пары задайте одинаковую температурную зону. Нужен отмеченный проход и совместимые параметры трубы.</small></>}
        </div>}
        <Select label="Коллектор" value={auto.mode==='draft'?'draft':auto.collect} options={[
          {value:'',label:auto.scope==='collector'?'Выбрать коллектор':'Подобрать на соответствующем этаже'},
          ...(auto.scope==='collector'?h.collectors:['room','level'].includes(auto.scope)?localCollectors:[]).map(c=>({value:c.id,label:c.name})),
          ...auto.scope==='collector'?[]:[{value:'draft',label:'Предварительно без подводок'}]]}
          onChange={v=>setAuto(a=>a&&(a.scope==='collector'?chooseScope(a,a.scope,v):{...a,collect:v==='draft'?'':v,mode:v==='draft'?'draft':'required',way:1}))}/>
        {auto.profile==='even'&&<BalanceFields value={auto.balance} update={value=>setAuto(a=>a&&({...chooseScope(a,value.scope),balance:value}))}/>}
        {auto.settings[auto.active]&&<InstallerProfiles profiles={installerProfiles} settings={auto.settings[auto.active]} presets={auto.steps}
          balance={auto.balance} priority={auto.profile} load={p=>setAuto(a=>a&&loadInstaller(a,p))}
          save={saveProfile} remove={removeProfile} setPresets={steps=>setAuto(a=>a&&{...a,steps})}/>}
        <details className="plan-details"><summary>Оптимизация и существующие контуры</summary>
          {modalCollector&&<Num label="Использовать свободные пары начиная с" value={auto.way} min={1} max={modalCollector.ways} onChange={v=>setAuto(a=>a&&{...a,way:Math.round(v)})}/>}
          <Select label="Контуры выбранных помещений" value={auto.replace} options={[{value:'auto',label:'Заменить автоматические, сохранить ручные'},{value:'keep',label:'Сохранить все существующие'},{value:'all',label:'Заменить автоматические и ручные'}]}
          onChange={v=>setAuto(a=>a&&{...a,replace:v as AutoSetup['replace']})}/>
        </details>
        {(auto.scope==='group'||auto.scope==='level')&&availableRooms.length>1&&<details className="plan-details"><summary>Помещения в расчёте · {auto.roomIds.length}</summary>
          {availableRooms.filter(r=>auto.scope==='group'||r.level.id===level.id).map(r=><label className="toggle-row" key={r.key}>{r.room.name}{r.level.id!==level.id?' · '+r.level.name:''}
            <input type="checkbox" checked={auto.roomIds.includes(r.key)} onChange={e=>setAuto(a=>{
              if(!a)return a
              const roomIds=e.target.checked?[...a.roomIds,r.key]:a.roomIds.filter(id=>id!==r.key)
              return {...a,roomIds,active:roomIds.includes(a.active)?a.active:roomIds[0]??a.active}
            })}/>
          </label>)}
        </details>}
        <p className="hint">{replacementIds(auto).length
          ?'К замене при применении · '+replacementIds(auto).length+' контуров. До подтверждения они хранятся в проекте.'
          :'Расчёт учитывает сохранённые трассы и свободные пары коллектора.'}</p>
      </div>
    </Modal>}
    {dialog==='knowledge'&&<Modal title="Инженерная база" close={()=>setDialog(null)}><KnowledgeBook/></Modal>}
    {dialog==='approval'&&<Modal title="Проверка монтажного выпуска" close={()=>setDialog(null)}>
      <div className="plan-field-stack">
        <strong>{approved?'Геометрический выпуск утверждён':draftMark}</strong>
        {review.length>0?<ul className="floor-review">{review.map((i,n)=><li key={i.scope+i.id+n} className={i.critical?'critical':''}>
          <strong>{i.scope}</strong> · {i.message}
        </li>)}</ul>:<p>Критических геометрических замечаний не найдено.</p>}
        <p className="hint">Монтажный выпуск подтверждает проверенные размеры и связи текущей редакции.</p>
        <div className="dialog-actions"><button className="subtle" onClick={()=>setDialog('documents')}>Открыть чертежи</button>
          <button className="primary" disabled={approved||review.some(i=>i.critical)} onClick={()=>{edit(d=>approveFloor(d,Date.now()));notice('Геометрический выпуск утверждён')}}>Утвердить выпуск</button>
        </div>
      </div>
    </Modal>}
    {dialog==='layers'&&<Modal title="Настройки плана" close={()=>setDialog(null)}>
      <div className="plan-field-stack">
        {floor&&<details className="plan-details"><summary>Слои отображения</summary>
          {(Object.keys(drawingLayers) as DrawingLayer[]).map(k=><label className="toggle-row" key={k}>{drawingLayers[k]}<input type="checkbox" checked={layers.includes(k)} onChange={e=>setLayers(v=>e.target.checked?[...v,k]:v.filter(x=>x!==k))}/></label>)}
        </details>}
        <Txt label="Название этажа" value={level.name} onChange={v=>editLevel(l=>{l.name=v.trim()||l.name})}/>
        <div className="fields-two"><Num label="Высота потолка" value={level.height} min={500} max={8000} onChange={v=>editLevel(l=>{l.height=v})} suffix="мм"/><Num label="Отметка этажа" value={level.elevation} suffix="мм" onChange={v=>editLevel(l=>{l.elevation=v})}/></div>
        <div className="fields-two"><Num label="Толщина стены" value={level.wall} min={15} max={1200} onChange={v=>editLevel(l=>{l.wall=v})} suffix="мм"/><Num label="Чистовая отделка" value={level.finish} min={0} max={250} suffix="мм" onChange={v=>editLevel(l=>{l.finish=v})}/></div>
        <Select label="Привязка" value={String(step)} options={[{value:'0',label:'Свободно'},...['1','5','10','25','50','100'].map(v=>({value:v,label:v+' мм'}))]} onChange={v=>setStep(+v)}/>
        <label className="toggle-row">Горизонталь и вертикаль<input type="checkbox" checked={ortho} onChange={e=>setOrtho(e.target.checked)}/></label>
        <div className="plan-presets">{(floor?['collector','zone','measure','select']:['outline','line','pass','measure'] as Tool[]).map(v=><button key={v} onClick={()=>{begin(v as Tool);setDialog(null)}}>{names[v as Tool]}</button>)}</div>
        <label className="field"><span>Импорт подложки</span><input type="file" accept=".png,.jpg,.jpeg,.svg,.pdf" onChange={e=>{const f=e.target.files?.[0];if(f)void loadUnderlay(f)}}/></label>
        {level.underlay&&<>
          <span className="plan-note">{level.underlay.name}</span>
          {pageCount>1&&<Num label={'Страница PDF (из '+pageCount+')'} value={pageNumber} min={1} max={pageCount} onChange={v=>{if(sourceFile)void loadUnderlay(sourceFile,Math.round(v))}}/>}
          <Num label="Непрозрачность" value={Math.round(level.underlay.opacity*100)} min={0} max={100} suffix="%" onChange={v=>editLevel(l=>{l.underlay!.opacity=v/100})}/>
          <label className="toggle-row">Блокировать подложку<input type="checkbox" checked={level.underlay.locked} onChange={e=>editLevel(l=>{l.underlay!.locked=e.target.checked})}/></label>
          {!level.underlay.locked&&<>
            <div className="fields-two"><Num label="Начало X" value={level.underlay.origin[0]} suffix="мм" onChange={v=>editLevel(l=>{l.underlay!.origin[0]=v})}/><Num label="Начало Z" value={level.underlay.origin[1]} suffix="мм" onChange={v=>editLevel(l=>{l.underlay!.origin[1]=v})}/></div>
            <Num label="Поворот" value={level.underlay.angle} suffix="°" onChange={v=>editLevel(l=>{l.underlay!.angle=v})}/>
            <div className="fields-two"><button className="subtle" onClick={()=>{begin('calibrate');setDialog(null)}}>Калибровать</button><button className="subtle" onClick={()=>editLevel(l=>{delete l.underlay})}>Убрать подложку</button></div>
          </>}
        </>}
      </div>
    </Modal>}
    {dialog==='calibrate'&&pen.length===2&&<Modal title="Масштаб подложки" close={()=>{begin('select');setDialog(null)}}>
      <Num label="Фактическое расстояние" value={length||Math.round(dist2(pen[0],pen[1]))} suffix="мм" min={1} onChange={setLength}/>
      <button className="primary spaced" onClick={()=>{
        const d=dist2(pen[0],pen[1]);if(!d)return notice('Нужны две разные точки')
        const k=(length||Math.round(d))/d
        editLevel(l=>{const u=l.underlay;if(!u||u.locked)return
          u.width*=k;u.height*=k;u.origin=[pen[0][0]+(u.origin[0]-pen[0][0])*k,pen[0][1]+(u.origin[1]-pen[0][1])*k]
        })
        begin('select');setDialog(null)
      }}>Применить масштаб</button>
    </Modal>}
    {dialog==='rectangle'&&<Modal title="Комната по размерам" close={()=>{setDialog(null);begin('select')}}>
      <Txt label="Название" value={nameRect} onChange={setNameRect}/>
      <div className="fields-two"><Num label="Ширина" value={wRect} min={250} max={100000} suffix="мм" onChange={setWRect}/><Num label="Глубина" value={hRect} min={250} max={100000} suffix="мм" onChange={setHRect}/></div>
      <p className="hint">После ввода коснитесь плана, чтобы поместить левый верхний угол, или создайте комнату от начала координат.</p>
      <div className="dialog-actions"><button className="subtle" onClick={()=>{setDialog(null);begin('room');setLength(-1)}}>Указать на плане</button><button className="primary" onClick={()=>{setDialog(null);geometry(rect(...level.outline[0],wRect,hRect),nameRect)}}>Создать от начала</button></div>
    </Modal>}
    {dIndex!==undefined&&room&&<Modal title={'Размер стороны '+(dIndex+1)} close={()=>{setDim(undefined);setLength(0)}}>
      <Num key={dIndex} label="Длина стороны" value={length||dist2(...edges(room.outline)[dIndex])} min={25} suffix="мм" onChange={setLength}/>
      <Select label="Фиксированная точка" value={fix} options={[{value:'start',label:'Начало'},{value:'end',label:'Конец'}]} onChange={v=>setFix(v as 'start'|'end')}/>
      <label className="toggle-row">Заблокировать размер<input type="checkbox" checked={!!room.locks?.includes(dIndex)} onChange={e=>editRoom(r=>{r.locks=e.target.checked?[...r.locks??[],dIndex]:r.locks?.filter(i=>i!==dIndex)})}/></label>
      <button className="primary spaced" disabled={!!room.locks?.includes(dIndex)} onClick={()=>{
        if(!length){setDim(undefined);return}
        const n=changePlanEdge(room.outline,dIndex,length,fix,room.locks)
        if(!n)return notice('Размер несовместим с границами или блокировками')
        editRoom(r=>{r.outline=n});setDim(undefined);setLength(0)
      }}>Применить</button>
    </Modal>}
    {dialog==='register'&&<Modal title="Ведомость контуров" close={()=>setDialog(null)} wide>
      <FloorRegister rows={rows} focus={r=>{chooseRow(r,true);setDialog(null)}}/>
      <div className="dialog-actions"><button className="subtle" onClick={()=>download(floorCsv(p),'Ведомость контуров.csv','text/csv;charset=utf-8')}>CSV</button><button className="primary" disabled={!doc} onClick={()=>{setDocID('register-'+level.id);setDialog('documents')}}>Монтажный лист</button></div>
    </Modal>}
    {dialog==='documents'&&doc&&docImage&&<Modal title="Монтажные чертежи тёплого пола" close={()=>setDialog(null)} wide>
      <div className="plan-doc-settings"><Select label="Лист" value={doc.id} options={sheets.map(s=>({value:s.id,label:s.title}))} onChange={setDocID}/>
        <Select label="Формат" value={paper} options={['A4','A3']} onChange={s=>setPaper(s as Paper)}/>
        <Select label="Масштаб" value={String(scale)} options={[{value:'-1',label:'По габаритам листа'},{value:'0',label:'Вписать на лист'},...['10','20','25','50','100','200'].map(s=>({value:s,label:'1:'+s}))]} onChange={v=>setScale(+v)}/>
        <label className="toggle-row">Размеры<input type="checkbox" checked={detail} onChange={e=>setDetail(e.target.checked)}/></label>
      </div>
      <div className="plan-sheet"><img alt={doc.title} src={'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(docImage.markup)}/></div>
      <div className="dialog-actions">{(['svg','png','pdf','all'] as const).map(k=><button key={k} disabled={exportBusy} className={k==='all'?'primary':'subtle'} onClick={()=>void saveDoc(k)}>{k==='all'?'Весь комплект PDF':k.toUpperCase()}</button>)}</div>
    </Modal>}
  </div>
}
