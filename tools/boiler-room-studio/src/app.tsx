import { SceneCaptureUnavailable } from './sceneCapture'
import { describePipeLink, pipeInsertionChoices, pipeLinkLabel } from './pipePick'
import { aroundPivot, axisOrientation, compose, normalizeOrientation, rotated, sameOrientation, unitLocalPoint, unitOrientation, yaw, type Orientation } from './orientation'
import type { DragPart } from './cadDimensions'
import { lazy, Suspense, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { ArrowDownToLine, Box, Check, ChevronDown, CircleHelp, ClipboardList, Crosshair, Expand, FileText, Flame, FolderOpen, GitBranch, Hand, House, Layers3, Magnet, Maximize, Minus, Moon, MousePointer2, Move, PanelBottomClose, PanelLeftOpen, PanelRightOpen, Plus, Redo2, RotateCw, Ruler, Settings2, Sun, TriangleAlert, Wrench, Undo2, Waypoints, X } from 'lucide-react'
import { captureAssembly,insertAssembly } from './assemblies'
import { defaultSnaps, snapLabels, type CadSnaps } from './cadPlacement'
import { applyConstraints, axisLockConflict, selectionFor } from './cadConstraints'
import { type Unit,anchorFor,portAt,portVector } from './model'
import { inlineFromItem } from './routeEdits'
import { flowFromStartPort, portMatch, portRouteLayer } from './connections'
import { proposeRoute } from './routeOptions'
import { draftParallels } from './parallelLinks'
import { CadFallback } from './CadFallback'
import { DimensionDialog } from './DimensionDialog'
import { dimensionGeometry,proposeDimensionMove } from './dimensionGeometry'
import { ProjectTree,GuideDialog } from './cadPanels'
import { withCamera,backupArchive, useStore } from './storage'
import { hostedStudio, useServerSync } from './serverSync'
import { type Anchor, type DimensionRef, type ModelDimension, type Item, type Pipe, type PipeLink, type Project, type Vec, anchored, diametersFor, dimensionPoint, dimensionReference, distance, fmt, inRoom, linkedPoint, makeSketchPipe, makeSmartPipe, matchingNodeIds, outline, pipePoints, pName, pressSystem, schemeVersion, segmentDiameter, uid, unitBounds } from './model'
import { csv, download, drawingPDF, offerPDF, raster, schemePDF, sheetSize, sheets, svg, type Paper } from './documents'
import { schemeSvg } from './schematic'
import { Schematic } from './schematicUI'
import { cutCSV } from './takeoff'
import { check, physicalFingerprint, type Warning } from './validation'
import { defaultPlane, freePipeEnds, manualRoutePoint, routeTo, sub, workplane, workplaneAtRouteStart, type Workplane } from './routing'
import { moveEquipment, splitRouteAt } from './routeEdits'
import { detachPipeEnd, isPortTaken } from './topology'
import { inoxSystem } from './valtecInox'
import { pipeSystem, planNetwork } from './engineering'
import { EquipmentDialog } from './equipmentUI'
import { setEquipment } from './equipment'
import { DraftFields, InlineMenu, newInline, ParallelDialog, PipeInspector, PipeRibbon, PressDialog } from './pipeTools'
import { defaultOptions } from './geometry'
import { Scene, type Mode, type Pick, type SceneApi, type View } from './scene'
import { CatalogPanel, Inspector } from './panels'
import { Drawings, ExportDialog, LibraryDialog, ProjectsDialog, Schedule, type ExportKind } from './workflows'
import { IconButton, Modal, Select } from './ui'
import { houseDemo } from './demo3'
import { TeeDialog } from './TeeDialog'
import { insertTee, spinTee, teeCenter } from './teePlacement'

const HouseEditor=lazy(()=>import('./houseEditor').then(m=>({default:m.HouseEditor})))
type Panel='tree'|'guide'|'projects'|'library'|'export'|'settings'|'warnings'|'help'|'press'|'parallel'|'equipment'|'reducer'|'project-sync'|null
type ModePage='edit'|'schedule'|'drawings'|'scheme'|'house'|'floor'
const tools=[['select','Выбор',MousePointer2,'V'],['move','Перемещение',Move,'M'],['rotate','Поворот',RotateCw,'R'],['pipe','Рисовать трубу',Waypoints,'P'],['insert','Встроить арматуру',Wrench,'A'],['measure','Измерение',Ruler,'D'],['pan','Панорамирование',Hand,'H']] as const
const viewOptions:{value:View;label:string}[]=[{value:'iso',label:'Изометрия'},{value:'3d',label:'Свободный 3D'},{value:'top',label:'Сверху'},{value:'bottom',label:'Снизу'},{value:'front',label:'Спереди'},{value:'back',label:'Сзади'},{value:'left',label:'Слева'},{value:'right',label:'Справа'},{value:'wall',label:'Развёртка стены'}]
const useSetting=(key:string,fallback:boolean)=>{
  const [v,set]=useState(()=>{try{return JSON.parse(localStorage.getItem(key)??String(fallback)) as boolean}catch{return fallback}})
  useEffect(()=>{try{localStorage.setItem(key,String(v))}catch{}},[key,v]);return [v,set] as const
}
function PanelResize({side,width,resize}:{side:'left'|'right';width:number;resize:(side:'left'|'right',value:number)=>void}){
  const start=useRef<{x:number;width:number}|undefined>(undefined)
  const sign=side==='left'?1:-1
  return <div className={'cad-panel-resize '+side} role="separator" aria-orientation="vertical"
    aria-label={side==='left'?'Ширина библиотеки':'Ширина свойств'} aria-valuenow={width} aria-valuemin={235} aria-valuemax={480} tabIndex={0}
    onPointerDown={e=>{if(e.button!==0)return;start.current={x:e.clientX,width};e.currentTarget.setPointerCapture(e.pointerId)}}
    onPointerMove={e=>{if(start.current&&e.currentTarget.hasPointerCapture(e.pointerId))resize(side,start.current.width+sign*(e.clientX-start.current.x))}}
    onLostPointerCapture={()=>{start.current=undefined}}
    onKeyDown={e=>{if(e.key==='ArrowLeft'||e.key==='ArrowRight'){
      e.preventDefault();resize(side,width+sign*(e.key==='ArrowLeft'?-12:12))
    }}}/>
}
type MoveAction={id:string;at:Vec;angle:number;orientation?:Orientation;teeSpin?:number;dimension?:ModelDimension;target?:number}
export default function App(){
  const s=useStore(),p=s.p
  const serverSync=useServerSync()
  const [selection,select]=useState<string[]>(()=>p.units[0]?[p.units[0].id]:[]),[page,setPage]=useState<ModePage>('edit'),[panel,setPanel]=useState<Panel>(null)
  const [syncName,setSyncName]=useState('')
  const [syncBusy,setSyncBusy]=useState(false)
  const [syncMessage,setSyncMessage]=useState('')
  const copyAttempt=useRef<Project|undefined>(undefined)
  const openProjectSync=()=>{
    setSyncName(p.name.slice(0,970)+' · копия')
    setSyncMessage('')
    copyAttempt.current=undefined
    setPanel('project-sync')
  }
  async function saveSelectedProject(action:'current'|'copy'){
    if(!serverSync.saveOne||syncBusy)return
    const name=syncName.trim()
    if(action==='copy'&&!name){setSyncMessage('Введите название копии.');return}
    const copy=action==='copy'?(copyAttempt.current??={...structuredClone(withCamera(p)),id:uid(),name,created:Date.now(),updated:Date.now()}):undefined
    setSyncBusy(true)
    setSyncMessage('')
    try{
      await serverSync.saveOne(action,copy)
      setSyncMessage(copy?'Сервер подтвердил создание «'+copy.name+'». Оригинал не изменён.':'Сервер подтвердил сохранение текущего проекта.')
      copyAttempt.current=undefined
    }catch(error){setSyncMessage(error instanceof Error?error.message:'Не удалось сохранить проект.')}
    finally{setSyncBusy(false)}
  }
  const [equipmentTab,setEquipmentTab]=useState<'body'|'ports'>('body')
  const [mode,setMode]=useState<Mode>('select'),[view,setView]=useState<View>('iso'),[wall,setWall]=useState(0)
  const [tab,setTab]=useState('catalog'),[left,setLeft]=useState(()=>window.innerWidth>900),[right,setRight]=useState(()=>window.innerWidth>1020),[toolbar,setToolbar]=useState(true),[status,setStatus]=useState(true),[room,setRoom]=useState(false)
  const [options,setOptions]=useState(defaultOptions),[dark,setDark]=useSetting('brs-dark',false),[fine,setFine]=useSetting('brs-quality',true)
  const openLeft=()=>{setLeft(true);if(window.innerWidth<=900)setRight(false)}
  const openRight=()=>{setRight(true);if(window.innerWidth<=900)setLeft(false)}
  const [freeMovement,setFreeMovement]=useSetting('brs-free-movement',false)
  const [snaps,setSnaps]=useState<CadSnaps>(()=>{
    try{return {...defaultSnaps,...JSON.parse(localStorage.getItem('brs-snap-modes')??'{}')}}catch{return defaultSnaps}
  })
  useEffect(()=>{try{localStorage.setItem('brs-snap-modes',JSON.stringify(snaps))}catch{}},[snaps])
  const [panelWidth,setPanelWidth]=useState({left:260,right:318})
  const [hiddenUnits,setHiddenUnits]=useState<string[]>([])
  const resizePanel=(side:'left'|'right',value:number)=>setPanelWidth(width=>({...width,[side]:Math.min(480,Math.max(235,value))}))

  const [step,setStep]=useState(25)
  const [draft,setDraft]=useState<Pipe>(),[basePlane,setBasePlane]=useState<Workplane>(defaultPlane),[diameterRaw,setDiameter]=useState(28)
  const [localPlane,setLocalPlane]=useState<Workplane>()
  const explicitPlane=useRef(false)
  const plane=localPlane??basePlane
  const setPlane=(w:Workplane)=>{
    if((['kind','wall','depth','height','yaw','tilt'] as const).some(key=>w[key]!==plane[key]))explicitPlane.current=true
    if(localPlane)setLocalPlane(w)
    else setBasePlane(w)
  }
  const routing=mode==='pipe'&&!!draft
  const toggleRouteDetails=()=>right?setRight(false):openRight()
  const [pipeChoice,setPipeChoice]=useState<{links:PipeLink[];screen:[number,number]}>()
  const [teeDialog,setTeeDialog]=useState<{link?:PipeLink}>()
  const [partId,setPartId]=useState<string>(),[pipeSpot,setPipeSpot]=useState<PipeLink>(),[menu,setMenu]=useState<{link:PipeLink;x:number;y:number}>()
  const [block,setBlock]=useSetting('brs-block-collisions',false),[compact,setCompact]=useState(false),[groupPick,setGroupPick]=useState(false)
  const [warningType,setWarningType]=useState('critical'),[newReducerDiameter,setNewReducerDiameter]=useState(22)
  const diameters=diametersFor(p),diameter=diameters.includes(diameterRaw)?diameterRaw:diameters[0]
  const network=useMemo(()=>planNetwork(p),[p])
  const draftHistory=useRef<Pipe[]>([])
  const measureAnchors=useRef<DimensionRef[]>([])
  const [dimensionId,editDimension]=useState<string>()
  const [measureAxis,setMeasureAxis]=useState<0|1|2>()
  const activeDimension=p.dimensions?.find(d=>d.id===dimensionId)
  const [moveAxis,setMoveAxis]=useState<number>()
  const [rotationStep,setRotationStep]=useState(15),[rotationSpace,setRotationSpace]=useState<'world'|'local'>('world')
  const [pivotType,setPivotType]=useState('center'),[customPivot,setCustomPivot]=useState<Vec>()
  const [pickPivot,setPickPivot]=useState(false),[contact,setContact]=useState(false)
  const [rotationReadout,setRotationReadout]=useState<{axis:string;angle:number}>()
  const [rotationAxis,setRotationAxis]=useState('x'),[rotationValue,setRotationValue]=useState('90')
  const [heightEdit,setHeightEdit]=useState<string>()
  const [surfaceMeasure,setSurfaceMeasure]=useState(false)
  const [measure,setMeasure]=useState<Vec[]>([]),[movePending,setMovePending]=useState<MoveAction>(),[warnings,setWarnings]=useState<Warning[]>([]),[highlight,setHighlight]=useState(false)
  const [fallbackItem,setFallbackItem]=useState<Item|null>(null)
  const [toast,setToast]=useState(''),[busy,setBusy]=useState(false),[sceneError,setSceneError]=useState('')
  const [fallbackZoom,setFallbackZoom]=useState(1),[fallbackCenter,setFallbackCenter]=useState<Vec>()
  const zoom=(factor:number)=>sceneError?setFallbackZoom(v=>Math.max(.5,Math.min(5,v*factor))):api.current?.zoom(factor)
  const frame=()=>{setFallbackZoom(1);setFallbackCenter(undefined);api.current?.frame()}
  const focusAt=(at:Vec)=>{if(sceneError){setFallbackCenter(at);setFallbackZoom(2.4)}else api.current?.focus(at,1100)}
  const timer=useRef<ReturnType<typeof setTimeout>|undefined>(undefined),api=useRef<SceneApi|null>(null),itemProject=useRef(p.id)
  const clipboard=useRef<Project|undefined>(undefined)
  const loadedId=useRef('')
  const demoInFloor=useRef<string|undefined>(undefined)
  const [sheet,setSheet]=useState('plan'),[scale,setScale]=useState(20),[paper,setPaper]=useState<Paper>('A3'),[schemeSystem,setSchemeSystem]=useState('all')
  const selectedUnit=p.units.find(u=>u.id===selection[0]), selectedPipe=p.pipes.find(l=>l.id===selection[0])
  useEffect(()=>setHeightEdit(undefined),[selectedUnit?.id,mode])
  useEffect(()=>{setPivotType('center');setCustomPivot(undefined);setPickPivot(false);setRotationReadout(undefined)},[selectedUnit?.id])
  const rotation=useMemo(()=>{
    const pivot=(!selectedUnit?[0,0,0]:pivotType==='center'?selectedUnit.item.shape==='press-tee'?teeCenter(selectedUnit.item):[0,selectedUnit.item.size[1]/2,0]:
      pivotType==='custom'?customPivot??[0,0,0]:
      pivotType.startsWith('port:')?selectedUnit.item.ports.find(q=>q.id===pivotType.slice(5))?.at??[0,0,0]:[0,0,0]) as Vec
    return {pivot,space:rotationSpace,step:rotationStep}
  },[selectedUnit,pivotType,customPivot,rotationSpace,rotationStep])
  const invalid=useMemo(()=>highlight?[...new Set(warnings.filter(w=>['collision','geometry','compatibility','missing'].includes(w.kind)).flatMap(w=>[w.id,...w.other?[w.other]:[]]))]:[],[highlight,warnings])
  const mobile=()=>window.innerWidth<=900
  const notice=(text:string)=>{clearTimeout(timer.current);setToast(text);timer.current=setTimeout(()=>setToast(''),4200)}
  const init=useStore(s=>s.init)
  useEffect(()=>{void init()},[init])
  useEffect(()=>{
    if(itemProject.current===p.id)return
    itemProject.current=p.id
    setHiddenUnits([]);setTeeDialog(undefined);setLocalPlane(undefined);explicitPlane.current=false
    select(p.units[0]?[p.units[0].id]:[]);setDraft(undefined);setMeasure([]);editDimension(undefined);measureAnchors.current=[];setWarnings([]);setHighlight(false);setRoom(false);setMovePending(undefined);setPage(demoInFloor.current===p.id?'floor':'edit');setMode('select');setPartId(undefined);setMenu(undefined);setPipeChoice(undefined);setPipeSpot(undefined);draftHistory.current=[]
    demoInFloor.current=undefined
  },[p.id,p.units])
  useEffect(()=>{
    setPaper(p.drawing?.paper??'A3');setScale(p.drawing?.scale??20);setSheet(p.drawing?.sheet??'plan')
  },[p.id,p.drawing?.paper,p.drawing?.scale,p.drawing?.sheet])
  useEffect(()=>{
    if(!s.ready)return
    const loaded=p.id+':'+s.remoteGeneration
    if(loaded!==loadedId.current){
      loadedId.current=loaded
      setView(p.cad?.view??'iso');setWall(p.cad?.wall??0);setStep(p.cad?.step??25)
      setOptions({...defaultOptions,...p.cad?.options})
      return
    }
    const sync=()=>s.saveCad(p.id,{revision:1,view,wall,step,options})
    const timer=window.setTimeout(sync,140)
    window.addEventListener('pagehide',sync)
    return ()=>{clearTimeout(timer);window.removeEventListener('pagehide',sync)}
  },[p.id,s.ready,s.remoteGeneration,view,wall,step,options])
  useEffect(()=>{document.documentElement.dataset.theme=dark?'dark':'light'},[dark])
  const option=<K extends keyof typeof options>(key:K,value:typeof options[K])=>setOptions(o=>({...o,[key]:value}))
  const activeSnaps=useMemo(()=>freeMovement?Object.fromEntries(Object.keys(snaps).map(k=>[k,false])) as CadSnaps:snaps,[freeMovement,snaps])
  const activePlane=useMemo(()=>({...plane,mode:draft?.sketch?'manual' as const:plane.mode,ports:activeSnaps.ports&&plane.ports!==false,ends:activeSnaps.ends&&plane.ends!==false}),[plane,activeSnaps,draft?.sketch])
  const activeStep=activeSnaps.grid?step:0
  const freshPipe=(sketch=false)=>sketch?makeSketchPipe(p.layers.find(l=>!l.locked)?.id??'supply'):
    makeSmartPipe(p.layers.find(l=>!l.locked)?.id??'supply',diameter,inoxSystem)
  function toggleSketch(){
    if(!draft||p.pipes.some(l=>l.id===draft.id))return
    if(draft.points.length>0&&!confirm('Начать новую трассу? Точки текущего черновика не сохранятся.'))return
    setLocalPlane(undefined);explicitPlane.current=false;draftHistory.current=[]
    setDraft(freshPipe(!draft.sketch))
  }
  const confirmDiscardPipe=()=>{
    if(!draft||draft.points.length<2)return true
    const saved=p.pipes.find(l=>l.id===draft.id)
    if(saved&&saved.points.length===draft.points.length&&!draftHistory.current.length)return true
    return window.confirm(draft.sketch?'Закрыть рисование? Несохранённая эскизная линия будет удалена.':'Закрыть рисование? Несохранённая трасса будет удалена.')
  }
  const cancelPipe=()=>{
    if(!confirmDiscardPipe())return
    setLocalPlane(undefined);explicitPlane.current=false;setDraft(undefined);draftHistory.current=[];setMode('select');setMenu(undefined)
  }
  const focus=(next:Mode)=>{
    if(mode!==next&&mode==='pipe'&&!confirmDiscardPipe())return false
    api.current?.place(null);setFallbackItem(null);setMode(next);setRoom(false);setMenu(undefined)
    if(next==='pipe'){
      if(mode!==next){draftHistory.current=[];setLocalPlane(undefined);explicitPlane.current=false}
      setDraft(d=>d??freshPipe())
      if(mobile()){setRight(false);setLeft(false)}
    }else{setLocalPlane(undefined);explicitPlane.current=false;setDraft(undefined);draftHistory.current=[]}
    if(next==='measure'){setMeasure([]);measureAnchors.current=[]}
    if(next==='move'||next==='rotate'){if(mobile()){setLeft(false);setRight(false)}else openRight()}
    if(next==='insert'&&mobile())setRight(false)
    return true
  }
  function add(item:Item){
    if(!focus('select'))return
    setPage('edit')
    if(mobile()){setLeft(false);setRight(false)}
    if(sceneError)setFallbackItem(item)
    else api.current?.place(item)
  }
  function onPlace(unit:Unit,branch?:PipeLink,link?:{target:Anchor;port:number;diameter?:number}){
    if(movePending)return
    if(branch){
      if(p.pipes.find(l=>l.id===branch.pipe)?.sketch)return notice('Арматуру не добавляют к эскизной линии.')
      const {part,reason}=inlineFromItem(p,branch,unit.item)
      if(!part)return notice(reason)
      if(!confirm('Встроить '+part.item.name+' в трубу? Длина по оси '+fmt(part.length)+' мм. Проверьте подключения и монтажные размеры.'))return
      const target=structuredClone(p),line=target.pipes.find(l=>l.id===branch.pipe)!
      ;(line.inline??=[]).push(part)
      const clash=additionalWarnings(target).find(w=>w.kind==='collision')
      if(block&&clash)return notice(clash.text)
      s.commit(d=>d.pipes=target.pipes)
      select([branch.pipe]);setPartId(part.id);notice(clash?.text??'Арматура встроена в трубопровод');return
    }
    const next=structuredClone(p)
    next.units.push(unit)
    if(link){
      const a=anchored(p,link.target),pin=unit.item.ports[link.port]
      if(!a||!pin||isPortTaken(p,link.target))return notice('Патрубок занят или удалён')
      const size=link.diameter??a.pin.diameter
      if(!diameters.includes(size))return notice('Нет подходящего наружного диаметра. Добавьте размер в пресс-систему.')
      const layer=p.layers.find(k=>k.id===(a.pin.service||pin.service))??p.layers.find(k=>!k.locked)
      if(!layer||layer.locked)return notice('Слой подключения заблокирован')
      const pipe=makeSmartPipe(layer.id,size)
      const matches=[a.pin,pin].map(q=>portMatch(pipe,q,size))
      const bad=matches.find(m=>m.status==='blocked')
      if(bad)return notice(bad.reason)
      const info=matches.filter(m=>m.status!=='direct').map(m=>m.reason).join(' · ')
      if(info&&!confirm('Труба Ø'+fmt(size)+' мм. '+info+'. Сохранить предварительное подключение для проверки?'))return
      pipe.start=link.target;pipe.end=anchorFor(unit,link.port)
      pipe.points=[a.at,portAt(unit,pin)];pipe.nodeIds=[uid(),uid()];pipe.diameters=[size]
      next.pipes.push(pipe)
    }
    const clash=additionalWarnings(next).find(w=>w.kind==='collision')
    if(block&&clash)return notice(clash.text)
    s.commit(d=>{d.units=next.units;d.pipes=next.pipes})
    select([unit.id]);setPartId(undefined);setRoom(false);setMode('select')
    if(!mobile())openRight()
    notice(clash?.text??(link?'Патрубки соединены · ':'Добавлено · ')+unit.item.name)
  }
  function affected(a:MoveAction){
    const row=selectionFor(p,a.id,a.dimension?[a.id]:selection)
    return row.some(u=>u.locked)?[]:row
  }
  function plannedMove(a:MoveAction,detach:boolean){
    const moved=moveEquipment(p,affected(a).map(u=>u.id),a,detach)
    if(a.teeSpin!==undefined)moved.units=moved.units.map(u=>u.id===a.id?{...u,teeSpin:a.teeSpin}:u)
    if(!a.dimension)return moved
    const next=structuredClone(moved)
    next.dimensions=next.dimensions?.map(d=>d.id===a.dimension?.id?a.dimension:d)
    return next
  }

  function dimensionPreview(action:MoveAction,next:Project){
    if(!action.dimension||action.target===undefined)return
    const error=applyConstraints(next,p)
    if(error)throw new Error(error)
    const result=dimensionGeometry(next,action.dimension)
    if(result.lost||Math.abs(result.value-action.target)>.035)
      throw new Error('Существующая привязка, трасса или ограничение не позволяет получить заданный размер.')
  }

  function shiftDimension(id:string,part:DragPart,delta:Vec){
    s.commit(d=>{
      const dim=d.dimensions?.find(m=>m.id===id)
      if(dim&&!dim.locked)dim[part]=(dim[part]??[0,0,0]).map((v,i)=>Math.round((v+delta[i])*100)/100) as Vec
    })
  }
  function resizeDimension(d:ModelDimension,side:'a'|'b',target:number){
    const action:MoveAction={...proposeDimensionMove(p,d,side,target),dimension:d,target}
    const affectedIds=affected(action).map(u=>u.id)
    if(!affectedIds.length)throw new Error('Оборудование или группа заблокированы.')
    if(p.pipes.some(l=>p.layers.find(k=>k.id===l.layer)?.locked&&[l.start?.unit,l.end?.unit].some(id=>id&&affectedIds.includes(id))))
      throw new Error('У подключённой трубы заблокирован слой.')
    dimensionPreview(action,plannedMove(action,false))
    editDimension(undefined)
    setMovePending(action)
  }
  function additionalWarnings(candidate:Project){
    const active=check(p,network,false)
    const known=new Set(active.map(physicalFingerprint))
    return check(candidate,undefined,false).filter(w=>!known.has(physicalFingerprint(w)))
  }
  function guardedChange(change:(d:Project)=>void){
    if(!block){s.commit(change);return}
    const d=structuredClone(p)
    change(d)
    const clash=additionalWarnings(d).find(w=>w.kind==='collision')
    if(clash){setHighlight(true);notice(clash.text);return}
    s.commit(q=>Object.assign(q,d))
  }
  function applyMove(a:MoveAction,detach:boolean){
    let next:Project
    try{next=plannedMove(a,detach);const blocked=axisLockConflict(next,p);if(blocked)throw new Error(blocked);dimensionPreview(a,next)}catch(e){notice(e instanceof Error?e.message:'Размер не изменён');return}
    const issues=additionalWarnings(next)
    const severe=issues.find(w=>w.kind==='collision')
    const invalidTurn=a.orientation&&issues.find(w=>['collision','compatibility','geometry','missing'].includes(w.kind))
    if(invalidTurn&&!detach&&p.pipes.some(l=>[l.start?.unit,l.end?.unit].includes(a.id))){notice(invalidTurn.text);return}
    if(block&&severe){notice(severe.text);setMovePending(undefined);select([...selection]);return}
    s.commit(d=>{d.units=next.units;d.pipes=next.pipes;d.dimensions=next.dimensions})
    if(issues.length){setHighlight(true);notice(issues[0].text)}
    setMovePending(undefined)
  }
  function rotateUnit(axis:Vec,degrees:number,absolute=false){
    if(!selectedUnit||!Number.isFinite(degrees))return
    const u=selectedUnit
    const delta=axisOrientation(axis,degrees)
    const current=unitOrientation(u)
    const orientation=absolute?normalizeOrientation(delta):rotationSpace==='local'?compose(current,delta):compose(delta,current)
    transform(u.id,aroundPivot(u,rotation.pivot,orientation),yaw(orientation),orientation)
  }
  function transform(id:string,at:Vec,angle:number,orientation?:Orientation,teeSpin?:number){
    const u=p.units.find(u=>u.id===id)
    if(!u||u.locked)return
    if(orientation)orientation=normalizeOrientation(orientation)
    if(distance(at,u.at)<.001&&(orientation?sameOrientation(orientation,unitOrientation(u)):Math.abs(angle-u.angle)<.001))return
    if(orientation&&contact){
      const offset=unitBounds({...u,at,orientation}).lo[1]
      at=[at[0],at[1]-offset,at[2]]
    }
    const action:MoveAction={id,at,angle,orientation,teeSpin}
    const ids=affected(action).map(u=>u.id)
    if(!ids.length)return notice('В группе есть заблокированное оборудование')
    const linked=p.pipes.filter(l=>l.start&&ids.includes(l.start.unit)||l.end&&ids.includes(l.end.unit))
    if(linked.some(l=>p.layers.find(k=>k.id===l.layer)?.locked)){notice('Сначала разблокируйте слой подключённой трубы');select([...selection]);return}
    const candidate=plannedMove(action,false)
    const conflict=axisLockConflict(candidate,p)
    if(conflict)return notice(conflict)
    if(linked.length||additionalWarnings(candidate).some(w=>w.kind==='collision'))setMovePending(action)
    else applyMove(action,false)
  }
  function previewMove(id:string,at:Vec,angle:number,orientation?:Orientation){
    const action={id,at,angle,orientation}
    const next=moveEquipment(p,affected(action).map(u=>u.id),action,false,true)
    return !!axisLockConflict(next,p)||check(next,undefined,false).some(w=>w.kind==='collision'&&(w.id===id||w.other===id))
  }
  function paste(source?:Project){
    if(!source||!source.units.length&&!source.pipes.length)return notice('Сначала выберите объект для копирования')
    const next=structuredClone(p)
    const ids=insertAssembly(next,source,[Math.max(150,...source.units.map(u=>u.item.size[0]+50)),0,0],0)
    const issue=additionalWarnings(next).find(w=>w.kind==='collision')
    if(issue&&block)return notice(issue.text)
    s.commit(d=>Object.assign(d,next));select(ids);if(issue)notice(issue.text)
  }
  function duplicate(){paste(captureAssembly(p,selection))}
  function remove(){
    const ids=new Set(selection)
    if(!ids.size)return
    s.commit(d=>{
      d.units=d.units.filter(u=>{
        if(!ids.has(u.id)||u.locked||d.pipes.some(l=>d.layers.find(k=>k.id===l.layer)?.locked&&(l.start?.unit===u.id||l.end?.unit===u.id))) { ids.delete(u.id);return true }
        return false
      })
      d.pipes=d.pipes.filter(l=>!ids.has(l.id)||d.layers.find(k=>k.id===l.layer)?.locked)
      d.mounts=d.mounts?.filter(m=>d.pipes.some(l=>l.id===m.pipe))
      for(const id of ids)if(d.scheme)delete d.scheme[id]
      for(const line of d.dimensions??[])for(const ref of [line.a,line.b]){
        if(ref.unit&&ids.has(ref.unit)){ref.point=dimensionPoint(p,ref);delete ref.unit;delete ref.portId;delete ref.local}
      }
      for(const l of d.pipes){
        if(l.parallel&&!d.pipes.some(q=>q.id===l.parallel?.parent))delete l.parallel
        if(l.start&&ids.has(l.start.unit)){l.points[0]=anchored(p,l.start)?.at??l.points[0];delete l.start}
        if(l.end&&ids.has(l.end.unit)){l.points[l.points.length-1]=anchored(p,l.end)?.at??l.points.at(-1)!;delete l.end}
        if(l.branchStart&&!d.pipes.some(q=>q.id===l.branchStart?.pipe)){l.points[0]=linkedPoint(p,l.branchStart)?.at??l.points[0];delete l.branchStart}
        if(l.branchEnd&&!d.pipes.some(q=>q.id===l.branchEnd?.pipe)){l.points[l.points.length-1]=linkedPoint(p,l.branchEnd)?.at??l.points.at(-1)!;delete l.branchEnd}
      }
    })
    select([])
  }
  const replaceDraft=(next:Pipe)=>{
    if(!draft||next===draft)return
    if(next.points!==draft.points)draftHistory.current.push(draft)
    setDraft(next)
  }
  function acceptRoute(next:Pipe,complete:boolean){
    const terminal=next.branchEnd??next.branchStart
    const target=linkedPoint(p,terminal)
    if(!next.sketch&&target?.parent.sketch)return notice('Для связи с эскизной линией включите эскизную прокладку.')
    if(!next.sketch&&target&&next.points.length===1&&terminal&&[0,1].includes(terminal.fraction)){
      const size=segmentDiameter(target.parent,terminal.segment)
      next={...next,layer:target.parent.layer,diameter:size,system:pressSystem(target.parent),joint:target.parent.joint,material:target.parent.material}
      setDiameter(size)
    }
    if(!next.sketch&&target&&pipeSystem(target.parent)!==pipeSystem(next))return notice('Системы труб не совпадают. Выберите совместимый трубопровод.')
    if(!next.sketch&&target&&terminal&&[0,1].includes(terminal.fraction)&&!freePipeEnds(p,next.id).some(e=>e.branch.pipe===terminal.pipe&&e.branch.segment===terminal.segment&&e.branch.fraction===terminal.fraction))
      return notice('Торец занят или закрыт.')

    if(!draft?.points.length&&next.start){
      const source=anchored(p,next.start)
      if(source){
        const layer=next.sketch?(portRouteLayer(p,source.u.id,source.pin,next.layer)??next.layer):portRouteLayer(p,source.u.id,source.pin,next.layer)
        if(!layer)return notice('Разблокируйте или добавьте слой назначения патрубка.')
        next={...next,layer,flow:next.flow??flowFromStartPort(source.pin)}
      }
    }
    for(const [a,i] of [[next.start,0],[next.end,next.points.length-2]] as const){
      if(!a)continue
      if(!next.sketch&&isPortTaken(p,a,next.id))return notice('Патрубок уже занят. Используйте ответвление на трубе.')
      const pin=anchored(p,a)
      const match=pin&&portMatch(next,pin.pin,segmentDiameter(next,Math.max(0,i)))
      if(match?.status==='blocked'||match?.status==='unknown')return notice(match.reason)
    }
    if(!next.sketch&&draft&&plane.mode&&plane.mode!=='manual'&&(complete||plane.mode==='via'&&next.points.length>1)){
      const result=proposeRoute(p,draft,next,plane,diameter)
      if(!result.pipe)return notice(result.reason)
      next=result.pipe
    }
    if(!draft?.points.length&&(next.sketch||!plane.mode||plane.mode==='manual')&&!explicitPlane.current){
      const source=anchored(p,next.start)
      if(source)alignRoutePlane(p,source.at,portVector(source.u,source.pin))
      else{
        const end=linkedPoint(p,next.branchStart)
        if(end)alignRoutePlane(p,end.at,sub(end.b,end.a))
      }
    }
    replaceDraft(next)
    if(complete)notice('Конечная точка выбрана. Подтвердите трассу.')
  }
  function alignRoutePlane(project:Project,at:Vec,direction:Vec){
    const facing:Vec=view==='wall'?workplane(project,{...basePlane,kind:'wall',wall}).n:
      view==='top'||view==='bottom'?[0,1,0]:view==='left'||view==='right'?[1,0,0]:
      view==='front'||view==='back'?[0,0,1]:[3.9,3.2,6.7]
    setLocalPlane(workplaneAtRouteStart(project,basePlane,at,direction,facing))
  }
  function routePoint(at:Vec,anchor?:Anchor){
    if(!draft)return
    const next=draft.sketch||!plane.mode||plane.mode==='manual'?manualRoutePoint(p,draft,{at,anchor},draft.sketch?draft.diameter:diameter):routeTo(p,draft,{at,anchor},workplane(p,plane),plane.snap,diameter)
    acceptRoute(next,!!anchor&&draft.points.length>0)
  }
  function finishPipe(){
    if(!draft||draft.points.length<2)return notice('Укажите минимум две точки')
    if(p.layers.find(l=>l.id===draft.layer)?.locked)return notice('Выберите разблокированный слой')
    const previous=p.pipes.find(l=>l.id===draft.id)
    if(previous&&previous.points.length===draft.points.length&&!draftHistory.current.length)return notice('Укажите точку продолжения трубы.')
    if(draft.sketch){
      if(pipePoints(p,draft).some(q=>!q.every(Number.isFinite)))return notice('Проверьте координаты точек эскиза.')
      s.commit(project=>{if(previous)project.pipes=project.pipes.map(l=>l.id===draft.id?draft:l);else project.pipes.push(draft)})
      select([draft.id]);setPartId(undefined);setLocalPlane(undefined);explicitPlane.current=false;draftHistory.current=[];setHighlight(false)
      setDraft({...freshPipe(true),layer:draft.layer})
      notice('Эскизная линия сохранена. Можно начать следующую.');return
    }
    const existing=!!previous
    const next={...p,pipes:existing?p.pipes.map(l=>l.id===draft.id?draft:l):[...p.pipes,draft]}
    for(const [a,i] of [[draft.start,0],[draft.end,draft.points.length-2]] as const){
      const match=anchored(p,a)
      if(match){
        const status=portMatch(draft,match.pin,segmentDiameter(draft,i))
        if(status.status==='blocked')return notice(status.reason)
      }
    }
    const copies=draftParallels(p,draft,plane)
    if(plane.mode==='parallel'&&!copies.length)return notice('Нет места для группы. Измените направление или интервал между трубами.')
    next.pipes.push(...copies)
    const issues=additionalWarnings(next)
    const collision=issues.find(w=>w.kind==='collision')
    if(block&&collision)return notice(collision.text)
    const missing=issues.find(w=>['geometry','compatibility','missing'].includes(w.kind))
    const terminalIssue=issues.find(w=>w.kind==='compatibility'||
      ['geometry','missing'].includes(w.kind)&&w.at&&[draft.start||draft.branchStart?draft.points[0]:undefined,draft.end||draft.branchEnd?draft.points.at(-1):undefined].some(at=>at&&distance(at,w.at!)<.5))
    if(terminalIssue)return notice(terminalIssue.text)
    if((collision||missing)&&!confirm([collision?.text,missing?.text,'Сохранить геометрию как черновик? Исправить можно через свойства участка.'].filter(Boolean).join('\n')))return
    s.commit(p=>p.pipes=next.pipes)
    select([draft.id]);setPartId(undefined);setLocalPlane(undefined);explicitPlane.current=false;setDraft(undefined);draftHistory.current=[];setMode('select');setHighlight(!!collision)
    notice(collision?collision.text:'Трасса сохранена')
  }
  function rollbackDraft(){
    const last=draftHistory.current.pop()
    if(last){if(!last.points.length){setLocalPlane(undefined);explicitPlane.current=false}setDraft(last)}
    else if(draft?.points.length&&!p.pipes.some(l=>l.id===draft.id)){setLocalPlane(undefined);explicitPlane.current=false;setDraft(freshPipe(!!draft.sketch))}
  }
  function continuePipe(l:Pipe){
    draftHistory.current=[]
    if(l.end||l.branchEnd||l.ends?.[1]==='cap'||!freePipeEnds(p,undefined,!!l.sketch).some(e=>e.branch.pipe===l.id&&e.branch.fraction===1))return notice('Выберите свободный торец инструментом прокладки.')
    const points=pipePoints(p,l)
    const end=points.at(-1)!
    explicitPlane.current=false;alignRoutePlane(p,end,sub(end,points.at(-2)!))
    setDiameter(segmentDiameter(l,l.points.length-2));setMode('pipe');setRoom(false);setMenu(undefined);setPartId(undefined)
    setDraft({...structuredClone(l),points})
    if(mobile()){setLeft(false);setRight(false)}
  }
  function startAtPort(unit:Unit,index:number,project=p){
    const anchor=anchorFor(unit,index)
    if(isPortTaken(project,anchor))return notice('Патрубок уже занят.')
    const pin=unit.item.ports[index]
    const layer=portRouteLayer(project,unit.id,pin,freshPipe().layer)
    if(!layer)return notice('Разблокируйте или добавьте слой назначения патрубка.')
    const pipe={...makeSmartPipe(layer,pin.diameter,pin.connectionSystem??inoxSystem),flow:flowFromStartPort(pin)}
    const match=portMatch(pipe,pin,pin.diameter)
    if(match.status==='blocked'||match.status==='unknown')return notice(match.reason)
    if(!focus('pipe'))return
    if(diameters.includes(pin.diameter))setDiameter(pin.diameter)
    const at=portAt(unit,pin)
    explicitPlane.current=false;alignRoutePlane(project,at,portVector(unit,pin))
    draftHistory.current=[]
    setDraft(manualRoutePoint(project,pipe,{at,anchor},pin.diameter))
  }
  function openTee(link?:PipeLink){
    if(p.pipes.some(l=>l.id===link?.pipe&&l.sketch))return notice('В эскизе выберите точку на линии, тройник подбирать не нужно.')
    if(!focus('select'))return
    setMenu(undefined);setTeeDialog({link})
  }
  function addInline(link:PipeLink,id:string){
    if(id==='fit-5'){
      setPipeSpot(link);setMenu(undefined);setPanel('reducer');return
    }
    if(p.pipes.find(l=>l.id===link.pipe)?.sketch)return notice('Арматуру не добавляют к эскизной линии.')
    const part=newInline(p,link,id)
    if(!part)return
    const current=p.pipes.find(x=>x.id===link.pipe)!
    if(p.layers.find(l=>l.id===current.layer)?.locked)return notice('Слой трубы заблокирован')
    const edited={...current,inline:[...current.inline??[],part]}
    const next={...p,pipes:p.pipes.map(l=>l===current?edited:l)}
    const planned=planNetwork(next)
    if(!planned.fittings.some(f=>f.id===part.id))return notice('Для арматуры не хватает прямого участка. Выберите другое место.')
    const issues=additionalWarnings(next)
    if(block&&issues.some(w=>w.kind==='collision'))return notice(issues.find(w=>w.kind==='collision')!.text)
    s.commit(p=>p.pipes=next.pipes);setMenu(undefined);setMode('select');select([current.id]);setPartId(part.id);openRight()
    notice('Арматура встроена в трассу')
  }
  function chooseInsertion(link:PipeLink,screen:[number,number],part?:string){
    const picked=pipeInsertionChoices(p,[link])[0]
    setPipeChoice(undefined)
    if(!picked)return notice('Участок скрыт, заблокирован или больше не существует')
    select([link.pipe]);setPipeSpot(link);setPartId(part)
    setMenu({link,x:screen[0],y:screen[1]})
  }
  function onPick(e:Pick){
    if(movePending)return
    if(mode==='rotate'&&pickPivot&&selectedUnit&&e.at){
      setCustomPivot(unitLocalPoint(selectedUnit,e.at))
      setPivotType('custom');setPickPivot(false)
      return
    }
    if(mode==='measure'){
      if(e.at){
        const ref=dimensionReference(p,e.at,e.id,e.anchor,e.branch,e.surface)
        measureAnchors.current=measure.length===1?[...measureAnchors.current,ref]:[ref]
        setMeasure(measure.length===1?[...measure,e.at]:[e.at])
      }
      return
    }
    if(e.context){
      if((e.links?.length||e.branch)&&e.screen){
        setMenu(undefined)
        const choices=pipeInsertionChoices(p,e.links??[e.branch!])
        if(!choices.length)return notice('На этом месте нет доступного участка. Проверьте блокировку слоя.')
        if(choices.length===1)chooseInsertion(choices[0].link,e.screen,e.branch?.pipe===choices[0].link.pipe?e.part:undefined)
        else setPipeChoice({links:choices.map(choice=>choice.link),screen:e.screen})
      }else if(e.id){select([e.id]);openRight();setRoom(false)}else if(mode==='insert')notice('Нажмите на прямой участок трубы')
      return
    }
    setMenu(undefined);setPartId(e.part)
    if(e.id){
      select(ids=>e.multi||groupPick?(ids.includes(e.id!)?ids.filter(id=>id!==e.id):[...ids,e.id!]):[e.id!])
      setRoom(false);setPipeSpot(e.branch)
      if(!mobile())openRight()
    }else if(!e.multi&&!groupPick){select([]);setPipeSpot(undefined)}
  }
  function undo(){s.undo();setHighlight(false)}
  function redo(){s.redo();setHighlight(false)}
  useEffect(()=>{
    const fn=(e:KeyboardEvent)=>{
      if((e.target as HTMLElement).closest('input,select,textarea,dialog,[contenteditable]')||panel||dimensionId||movePending||teeDialog)return
      if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='z'){e.preventDefault();if(mode==='pipe'){if(!e.shiftKey)rollbackDraft()}else if(e.shiftKey)redo();else undo();return}
      if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='s'){e.preventDefault();s.version();notice('Версия проекта сохранена');return}
      if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='d'&&page==='edit'){e.preventDefault();duplicate();return}
      if(page!=='edit')return
      if((e.metaKey||e.ctrlKey)&&e.code==='KeyC'&&selection.length){e.preventDefault();clipboard.current=captureAssembly(p,selection);notice('Скопировано в буфер редактора');return}
      if((e.metaKey||e.ctrlKey)&&e.code==='KeyV'&&clipboard.current){e.preventDefault();paste(clipboard.current);return}
      if(e.key==='Escape'){if(menu){setMenu(undefined);return}if(mode==='pipe'){cancelPipe();return}focus('select');select([]);return}
      if(e.key==='Enter'&&(e.target as HTMLElement).closest('button,a,[role=button]'))return
      if(e.key==='Delete'||(e.key==='Backspace'&&mode!=='pipe')){e.preventDefault();remove();return}
      if(e.key==='Enter'&&mode==='pipe'&&draft?.points.length){e.preventDefault();finishPipe();return}
      if(e.key==='Backspace'&&mode==='pipe'){e.preventDefault();rollbackDraft();return}
      if(e.key.toLowerCase()==='f'){frame();return}
      const tool=tools.find(t=>t[3].toLowerCase()===e.key.toLowerCase())
      if(tool&&!e.ctrlKey&&!e.metaKey)focus(tool[0])
    }
    window.addEventListener('keydown',fn);return()=>window.removeEventListener('keydown',fn)
  })
  const sceneAvailable=page==='edit'&&!sceneError&&!!api.current
  const run=async(kind:ExportKind,internal=false)=>{
    if(busy)return
    const name=p.name.replace(/[^\p{L}\p{N} .·_-]/gu,'').trim()||'boiler-room'
    const current=sheets(p).find(s=>s.id===sheet)??sheets(p)[0]
    setBusy(true)
    let completed='Файл подготовлен'
    try{
      switch(kind){
        case 'project':download(JSON.stringify(withCamera({...p,cad:{revision:1,view,wall,step,options}}),null,2),name+'.json','application/json');break
        case 'backup':download(JSON.stringify(backupArchive(s),null,2),'boiler-room-backup.json');break
        case 'library':download(JSON.stringify({schemaVersion:schemeVersion,projects:[],library:s.library},null,2),'boiler-room-equipment.json','application/json');break
        case 'assemblies':download(JSON.stringify({schemaVersion:schemeVersion,projects:[],templates:s.templates.filter(t=>t.node)},null,2),'boiler-room-assemblies.json','application/json');break
        case 'scheme-svg':download(schemeSvg(p,schemeSystem).markup,name+' — принципиальная схема.svg','image/svg+xml');break
        case 'scheme-pdf':download(await schemePDF(p,schemeSystem),name+' — принципиальная схема.pdf');break
        case 'cuts':download(cutCSV(p),name+' — ведомость нарезки.csv','text/csv;charset=utf-8');break
        case 'png':
          if(!sceneAvailable||!api.current)throw new SceneCaptureUnavailable()
          download(await api.current.png(),name+' — 3D.png');break
        case 'drawing-png':{
          const size=sheetSize(p,current,scale,paper)
          const image=await raster(svg(p,current,scale,paper),size.w,size.h)
          download(await (await fetch(image)).blob(),name+' — '+current.name+'.png')
          break
        }
        case 'glb':case 'usdz':{
          const {modelExport}=await import('./modelExport')
          download(await modelExport(p,kind),name+'.'+kind)
          break
        }
        case 'csv':case 'estimate':download(csv(p,kind==='estimate'),name+(kind==='csv'?' — спецификация':' — смета')+'.csv','text/csv;charset=utf-8');break
        case 'svg':download(svg(p,current,scale,paper),name+' — '+current.name+'.svg','image/svg+xml');break
        case 'xlsx':download((await import('./studioExports')).specificationWorkbook(p),name+' — спецификация.xlsx');break
        case 'dxf':download((await import('./studioExports')).drawingDxf(p,current,scale,paper),name+' — '+current.name+'.dxf','application/dxf');break
        case 'pdf':download(await drawingPDF(p,scale,paper),name+' — чертежи.pdf');break
        case 'offer':{
          let shot:Blob|undefined
          if(sceneAvailable&&api.current){
            try{shot=await api.current.png()}catch(error){if(!(error instanceof SceneCaptureUnavailable))throw error}
          }
          if(!shot)completed='Предложение подготовлено без снимка 3D.'
          download(await offerPDF(p,shot,internal),name+' — предложение.pdf')
          break
        }
      }
      notice(completed)
    }catch(error){notice(error instanceof Error?error.message:'Не удалось экспортировать файл')}
    finally{setBusy(false)}
  }
  useEffect(()=>{const id=setTimeout(()=>setWarnings(check(p,network)),250);return()=>clearTimeout(id)},[p,network])
  const verify=()=>{setWarnings(check(p,network));setHighlight(true);setPanel('warnings')}
  const count=p.units.length+p.pipes.length
  const roomText=`${fmt(p.room.width)} × ${fmt(p.room.depth)} × ${fmt(p.room.height)} mm`
  const path=draft?.points??[]
  const draftEnded=!!(draft?.end||draft?.branchEnd)
  const total=path.slice(1).reduce((n,q,i)=>n+distance(q,path[i]),0)
  const uiMode=options.presentation?'presentation':options.technical?'technical':'realistic'
  const visual=(mode:string)=>setOptions(o=>({...o,presentation:mode==='presentation',technical:mode==='technical',systemColors:mode==='technical',perspective:mode==='presentation'||o.perspective}))
  const focusSelected=()=>{
    const part=network.fittings.find(f=>f.id===partId)
    const where=part?.at??selectedUnit?.at??(selectedPipe&&network.routes.get(selectedPipe.id)?.points[Math.floor(selectedPipe.points.length/2)])
    if(where){if(sceneError)focusAt(where);else api.current?.focus(where,selectedUnit?Math.max(...selectedUnit.item.size):450)}
  }
  const toggleFull=()=>{
    setCompact(!compact)
    if(document.fullscreenElement)void document.exitFullscreen().catch(()=>{})
    else if(!compact)void document.documentElement.requestFullscreen?.().catch(()=>{})
  }
  const preview=useMemo(()=>{
    if(!movePending)return p
    const next=plannedMove(movePending,false)
    if(movePending.dimension)applyConstraints(next,p)
    return next
  },[p,movePending,selection])
  const previewWarning=useMemo(()=>{
    if(!movePending)return null
    const issues=additionalWarnings(preview)
    return (issues.find(w=>w.kind==='collision')??issues.find(w=>w.kind!=='unverified'))?.text
  },[preview,movePending])
  const displayedWarnings=warnings.filter(w=>warningType==='all'||(warningType==='critical'?['collision','compatibility','geometry','missing'].includes(w.kind):w.kind===warningType))
  const cameraOptions=useMemo(()=>{
    const scene={...options,hiddenUnits}
    if(view==='wall')return {...scene,walls:options.walls==='none'?'none':'all',hiddenWalls:outline(p.room).map((_,i)=>i).filter(i=>i!==wall||options.hiddenWalls.includes(i))}
    return view==='3d'?{...scene,perspective:true}:scene
  },[options,hiddenUnits,view,wall,p.room.outline,p.room.width,p.room.depth])
  return <div className={'app studio2 '+(compact?'compact-mode ':'')+(options.presentation&&page==='edit'?'presentation-mode':'')}>
    <header className="topbar">
      <div className="brand"><div className="brand-mark"><Layers3 size={24} strokeWidth={1.9}/></div><div><strong>BOILER ROOM</strong><span>STUDIO <small>CAD</small></span></div></div>
      <div className="project-label">
        <button className="project-button" onClick={()=>setPanel('projects')} title="Проекты и версии"><FolderOpen size={17}/><span>{p.name}</span><ChevronDown size={13}/></button>
        {serverSync.kind==='error'?<details className="sync-diagnostic">
          <summary className="saved save-error" aria-label="Ошибка синхронизации: причина и действия"><i/>Ошибка синхронизации ⓘ</summary>
          <div className="sync-diagnostic-panel"><p role="status">{serverSync.detail||'Сервер не подтвердил сохранение.'}</p>
            <p>Перед перезагрузкой сохраните текущий проект в JSON.</p>
            <button className="subtle" onClick={serverSync.retry}>Повторить синхронизацию</button>
            <button className="subtle" onClick={()=>setPanel('projects')}>Проекты и резервная копия</button>
          </div>
        </details>:<span role="status" className={'saved '+(s.storageError||serverSync.kind==='conflict'?'save-error':'')} title={serverSync.detail||s.storageError||'Изменения хранятся в этом браузере'}><i/>{hostedStudio&&serverSync.label!=='Сохранено локально'?serverSync.label:s.storageError?'Только в памяти':s.saving?'Сохранение…':'Сохранено локально'}</span>}
        {serverSync.kind==='conflict'&&<button className="subtle cloud-conflict" onClick={openProjectSync}>Сохранить проект</button>}
      </div>
      <nav className="main-nav" aria-label="Рабочие разделы">
        <button className={page==='edit'?'active':''} onClick={()=>setPage('edit')}><Box size={16}/> <span>Котельная</span></button>
        <button aria-label="План дома" className={page==='house'?'active':''} onClick={()=>setPage('house')}><House size={16}/> <span>План дома</span></button>
        <button aria-label="Тёплый пол" className={page==='floor'?'active':''} onClick={()=>setPage('floor')}><Flame size={16}/> <span>Тёплый пол</span></button>
        <button className={page==='schedule'?'active':''} onClick={()=>setPage('schedule')}><ClipboardList size={16}/> <span>Спецификация</span></button>
        <button className={page==='scheme'?'active':''} onClick={()=>setPage('scheme')}><GitBranch size={16}/> <span>Схема</span></button>
        <button className={page==='drawings'?'active':''} onClick={()=>setPage('drawings')}><FileText size={16}/> <span>Чертежи</span></button>
      </nav>
      <div className="top-actions">
        {hostedStudio&&<a className="icon-btn studio-return" aria-label="В кабинет владельца" title="В кабинет владельца" href="/?view=admin">←</a>}
        <IconButton label={dark?'Светлая тема':'Тёмная тема'} onClick={()=>setDark(!dark)}>{dark?<Sun size={18}/>:<Moon size={18}/>}</IconButton>
        <IconButton label="Настройки" onClick={()=>setPanel('settings')}><Settings2 size={18}/></IconButton>
        <button aria-label="Экспорт" className="primary export" onClick={()=>setPanel('export')}><ArrowDownToLine size={17}/><span>Экспорт</span></button>
      </div>
    </header>
    <div className="workspace-shell">
    <div className={'editor '+(page==='edit'?'':'editor-hidden')}>
      {toolbar?<div className="toolbar">
        <div className="tool-start">
          <IconButton label="Отменить" disabled={!s.past.length} onClick={undo}><Undo2 size={18}/></IconButton>
          <IconButton label="Повторить" disabled={!s.future.length} onClick={redo}><Redo2 size={18}/></IconButton>
          <i className="divider"/>
          <IconButton label="Дерево проекта" onClick={()=>setPanel('tree')}><Layers3 size={18}/></IconButton>
          <button aria-label="Помещение"  className={'tool-text '+(room?'active':'')} onClick={()=>{if(!focus('select'))return;setRoom(!room);openRight()}}><House size={17}/> <span>Помещение</span></button>
        </div>
        <div className="tools" aria-label="Инструменты сцены">{tools.map(([k,n,Icon,shortcut])=><IconButton key={k} label={n+' ('+shortcut+')'} active={mode===k&&!room} onClick={()=>focus(k)}><Icon size={18}/></IconButton>)}</div>
        <div className="tool-end">
          <IconButton label={freeMovement?'Включить привязки':'Свободное перемещение'} active={!freeMovement} onClick={()=>setFreeMovement(v=>!v)}><Magnet size={17}/></IconButton>
          <div className="toolbar-select"><select aria-label="Шаг привязки" value={step} onChange={e=>setStep(+e.target.value)}>{[0,1,5,10,25,50,100].map(v=><option key={v} value={v}>{v?v+' mm':'Выкл.'}</option>)}</select><ChevronDown size={12}/></div>
          <IconButton label="Добавить тройник" onClick={()=>openTee()}><GitBranch size={17}/></IconButton>
          <i className="divider"/>
          <IconButton label="Проверить геометрию" className={warnings.length&&highlight?'has-warnings':''} onClick={verify}><TriangleAlert size={17}/></IconButton>
          <IconButton label="Полноэкранная рабочая область" active={compact} onClick={toggleFull}><Expand size={17}/></IconButton>
          <IconButton className="wide-tool" label="Свернуть инструменты" onClick={()=>setToolbar(false)}><PanelBottomClose size={17}/></IconButton>
        </div>
      </div>:<div className="collapsed-bar"><button className="subtle" onClick={()=>setToolbar(true)}><PanelBottomClose size={16}/> Инструменты</button></div>}
      <div className={'workspace cad-workspace '+(!left||compact||options.presentation?'no-left ':'')+(!right||compact||options.presentation?'no-right':'')}
        style={{'--cad-left':panelWidth.left+'px','--cad-right':panelWidth.right+'px'} as CSSProperties}>
        {left&&!compact&&!options.presentation&&<CatalogPanel resize={<PanelResize side="left" width={panelWidth.left} resize={resizePanel}/>} p={p} library={s.library} onAdd={add} onLibrary={()=>setPanel('library')} close={()=>setLeft(false)} tab={tab} setTab={setTab} commit={s.commit}/>}
        <div className="viewport-frame">
        <main className={'viewport '+(mode==='pipe'||mode==='measure'?'precision':'')}>
          <Scene p={preview} moveAxis={moveAxis} rotation={mode==='rotate'?rotation:undefined} cameraRevision={s.remoteGeneration} onRotationAngle={(axis,angle)=>setRotationReadout({axis,angle})} suspended={!!sceneError} onDimension={editDimension} onDimensionShift={shiftDimension} onPlace={onPlace} onView={setView} selected={selection} selectedPart={partId} options={cameraOptions} mode={mode} view={view} wall={wall}
            draft={draft} plane={activePlane} freePlacement={freeMovement} snaps={activeSnaps} drawDiameter={draft?.sketch?draft.diameter:diameter} step={activeStep} fine={fine} dark={dark} invalid={invalid} measurement={measure} surfaceMeasure={surfaceMeasure}
            onPick={onPick} onRoute={acceptRoute} onTransform={transform} onTransformPreview={previewMove} onApi={s=>api.current=s} onError={setSceneError}/>
          {sceneError&&<CadFallback p={preview} wall={wall} moveAxis={moveAxis} invalid={invalid} onTransform={transform} onNavigate={(z,c)=>{setFallbackZoom(z);setFallbackCenter(c)}} zoom={fallbackZoom} center={fallbackCenter} view={view} options={cameraOptions} mode={mode} freePlacement={freeMovement} snaps={activeSnaps} step={activeStep} selected={selection} item={fallbackItem}
            onEditDimension={editDimension} onDimensionShift={shiftDimension} surfaceMeasure={surfaceMeasure} measurement={measure} onPlace={onPlace} onPick={onPick} onCancel={()=>setFallbackItem(null)} draft={draft} plane={activePlane} diameter={draft?.sketch?draft.diameter:diameter} onRoute={acceptRoute}/>}
          <div className="view-head">
            <div className="view-caption"><div><Box size={16}/><strong>Монтажное пространство</strong></div><span>{roomText}</span></div>
            <div className="view-actions">
              {options.presentation&&<IconButton label="Выйти из презентации" onClick={()=>visual('realistic')}><X size={18}/></IconButton>}
              {!left&&!compact&&!options.presentation&&<IconButton label="Открыть библиотеку" onClick={openLeft}><PanelLeftOpen size={18}/></IconButton>}
              {!right&&!compact&&!options.presentation&&<IconButton className={routing?'desktop-route-properties':undefined} label="Открыть свойства" onClick={openRight}><PanelRightOpen size={18}/></IconButton>}
              {routing&&!compact&&!options.presentation&&<button className={'icon-btn mobile-route-settings '+(right?'active':'')} type="button" title="Параметры трассы" aria-label="Параметры трассы" aria-expanded={right} onClick={toggleRouteDetails}><Settings2 size={18}/></button>}
              <div className="view-select"><Box size={14}/><select aria-label="Вид камеры" value={view} onChange={e=>setView(e.target.value as View)}>{viewOptions.map(o=><option key={o.value} value={o.value}>{o.label}</option>)}</select><ChevronDown size={13}/></div>
            </div>
          </div>
          {view==='wall'&&<div className="wall-view"><Select label="Стена" value={String(wall)} options={outline(p.room).map((_,i)=>({value:String(i),label:'Стена '+(i+1)}))} onChange={v=>setWall(+v)}/></div>}
          {mode==='pipe'&&draft&&<><div className="route-state"><Waypoints size={15}/><span>{draft.sketch?(draftEnded?'Конец выбран · сохраните линию':path.length?fmt(total)+' мм по оси · выберите точку':'Эскиз · выберите начало на патрубке или плане'):!path.length?'Укажите начало на плоскости, патрубке или торце':draftEnded?'Конечная точка выбрана':`Ø${diameter} · ${fmt(total)} мм · можно выбрать следующую точку`}</span></div>
          </>}
          {(mode==='select'||mode==='move')&&selectedUnit&&!options.presentation&&<div className="cad-mobile-context" aria-label="Действия с оборудованием">
            <IconButton label="Пространственный поворот" onClick={()=>focus('rotate')}><RotateCw size={18}/></IconButton>
            <IconButton label="Показать выбранное" onClick={focusSelected}><Crosshair size={18}/></IconButton>
            <button type="button" className="subtle" disabled={selectedUnit.locked}
              onClick={()=>setHeightEdit(heightEdit===undefined?String(selectedUnit.at[1]):undefined)}>Высота</button>
            {mode==='move'&&<select aria-label="Ось переноса" value={moveAxis??''} onChange={e=>setMoveAxis(e.target.value===''?undefined:Number(e.target.value))}>
              <option value="">Свободно</option><option value="0">Ось X</option><option value="1">Ось Y</option><option value="2">Ось Z</option>
            </select>}
            <IconButton label="Рисовать от патрубков выбранного оборудования" onClick={()=>focus('pipe')}><Waypoints size={18}/></IconButton>
            {heightEdit!==undefined&&<form onSubmit={e=>{
              e.preventDefault()
              const h=Number(heightEdit.trim().replace(',','.'))
              if(!heightEdit.trim()||!Number.isFinite(h)||h<0||h>p.room.height)return notice('Введите высоту в пределах помещения.')
              transform(selectedUnit.id,[selectedUnit.at[0],h,selectedUnit.at[2]],selectedUnit.angle)
              setHeightEdit(undefined)
            }}><input aria-label="Высота установки, мм" inputMode="decimal" value={heightEdit}
              onChange={e=>setHeightEdit(e.target.value)} /><button className="primary" type="submit">Применить</button></form>}
          </div>}
          {mode==='rotate'&&selectedUnit&&!options.presentation&&<div className="rotation-controls" aria-label="Пространственный поворот">
            <div className="rotation-row">
              <strong>Вращение{rotationReadout?' · '+rotationReadout.axis+' '+fmt(rotationReadout.angle)+'°':''}</strong>
              <select aria-label="Система осей вращения" value={rotationSpace} onChange={e=>setRotationSpace(e.target.value as 'world'|'local')}>
                <option value="world">Оси проекта</option><option value="local">Оси объекта</option>
              </select>
              <select aria-label="Шаг вращения" value={rotationStep} onChange={e=>setRotationStep(+e.target.value)}>
                {[0,1,5,15,30,45,90].map(n=><option key={n} value={n}>{n?n+'°':'Свободно'}</option>)}
              </select>
            </div>
            <div className="rotation-row">
              <select aria-label="Центр вращения" value={pivotType} onChange={e=>setPivotType(e.target.value)}>
                <option value="center">Центр корпуса</option><option value="base">Нижняя грань</option>
                <option value="mount">Начало монтажа</option>
                {customPivot&&<option value="custom">Выбранная точка</option>}
                {selectedUnit.item.ports.filter(q=>q.id).map(q=><option key={q.id} value={'port:'+q.id}>{q.name}</option>)}
              </select>
              <button className="subtle" aria-pressed={pickPivot} onClick={()=>setPickPivot(!pickPivot)}>Точка на сцене</button>
              <label className="rotation-contact"><input type="checkbox" checked={contact} onChange={e=>setContact(e.target.checked)}/> К полу</label>
            </div>
            {pickPivot&&<span className="hint">Нажмите в сцене, чтобы задать центр вращения</span>}
            <div className="rotation-row">
              <button className="subtle axis-x" onClick={()=>rotateUnit([1,0,0],90)}>X +90°</button>
              <button className="subtle axis-y" onClick={()=>rotateUnit([0,1,0],90)}>Y +90°</button>
              <button className="subtle axis-z" onClick={()=>rotateUnit([0,0,1],90)}>Z +90°</button>
              <button className="subtle" onClick={()=>rotateUnit([1,0,0],0,true)}>Сброс</button>
            </div>
            <details><summary>Точный поворот</summary>
              <form className="rotation-row" onSubmit={e=>{
                e.preventDefault()
                const angle=Number(rotationValue.replace(',','.'))
                if(!rotationValue.trim()||!Number.isFinite(angle))return notice('Введите угол в градусах.')
                const port=selectedUnit.item.ports.find(q=>pivotType==='port:'+q.id)
                const axis:Vec=rotationAxis==='pipe'&&port?(rotationSpace==='world'?rotated(port.direction,unitOrientation(selectedUnit)):port.direction):
                  rotationAxis==='y'?[0,1,0]:rotationAxis==='z'?[0,0,1]:[1,0,0]
                rotateUnit(axis,angle)
              }}><select aria-label="Ось вращения" value={rotationAxis} onChange={e=>setRotationAxis(e.target.value)}>
                <option value="x">X</option><option value="y">Y</option><option value="z">Z</option>
                {pivotType.startsWith('port:')&&<option value="pipe">Ось патрубка</option>}
              </select><input aria-label="Угол вращения в градусах" inputMode="decimal" value={rotationValue} onChange={e=>setRotationValue(e.target.value)}/>
              <button className="primary" type="submit">Повернуть</button></form>
              <div className="rotation-row">
                <button className="subtle" onClick={()=>rotateUnit([0,1,0],-90)}>Влево</button>
                <button className="subtle" onClick={()=>rotateUnit([1,0,0],-90)}>Назад</button>
                <button className="subtle" onClick={()=>rotateUnit([1,0,0],180)}>Перевернуть</button>
                <button className="subtle" onClick={()=>rotateUnit([0,0,1],90,true)}>Горизонтально</button>
                <button className="subtle" onClick={()=>rotateUnit([1,0,0],0,true)}>Вертикально</button>
              </div>
            </details>
          </div>}
          {mode==='insert'&&!menu&&<div className="route-state"><Wrench size={15}/> Нажмите на прямой участок трубы</div>}
          {menu&&<InlineMenu x={menu.x} y={menu.y} target={describePipeLink(p,menu.link)?.name} choose={id=>addInline(menu.link,id)} close={()=>setMenu(undefined)} tee={()=>openTee(menu.link)} focusAt={()=>{const hit=linkedPoint(p,menu.link);if(hit)api.current?.focus(hit.at);setMenu(undefined)}}/>}
          {mode==='measure'&&<div className="mode-banner measure-controls"><Ruler size={16}/>
            <button className="subtle" title="Переключить ось или поверхность трубы" onClick={()=>{setSurfaceMeasure(v=>!v);setMeasure([])}}>{surfaceMeasure?'Поверхность':'Оси труб'}</button>
            {measure.length===2?<><strong>{fmt(measureAxis===undefined?distance(measure[0],measure[1]):Math.abs(measure[0][measureAxis]-measure[1][measureAxis]))} мм</strong>
              <select aria-label="Проекция измерения" value={measureAxis??''} onChange={e=>setMeasureAxis(e.target.value===''?undefined:Number(e.target.value) as 0|1|2)}>
                <option value="">Пространственная</option><option value="0">По X</option><option value="1">По Y</option><option value="2">По Z</option>
              </select>
              <button className="subtle" onClick={()=>{
                const [a,b]=measureAnchors.current
                if(!a||!b)return
                const dim:ModelDimension={id:uid(),a,b,axis:measureAxis,label:'Размер'}
                if(dimensionGeometry(p,dim).value<.01)return notice('Выберите две разные точки для этой проекции.')
                s.commit(d=>{(d.dimensions??=[]).push(dim)})
                setMeasure([]);measureAnchors.current=[];notice('Размер закреплён')
              }}>Закрепить</button>
              <button className="subtle" onClick={()=>setPanel('guide')}>Направляющая</button>
              <button className="subtle" onClick={()=>{
                const [a,b]=measureAnchors.current
                if(!a||!b)return
                s.commit(d=>{(d.dimensions??=[]).push({id:uid(),a,b,axis:measureAxis,label:'Цепочка'})})
                measureAnchors.current=[b];setMeasure([measure[1]])
              }}>Продолжить</button></>:<span>{measure.length?'Вторая точка':'Первая точка'}</span>}
          </div>}
          <div className={'view-bottom '+(mode==='pipe'?'pipe-drawing':'')}>
            <div className="axis" aria-label="Оси координат"><svg viewBox="0 0 58 54" width="58" height="54" role="img"><path d="M25 34L25 10" stroke="#419278"/><path d="M25 34L49 42" stroke="#d66762"/><path d="M25 34L8 44" stroke="#477cd0"/><circle cx="25" cy="34" r="2.4" fill="#667991"/><text x="21" y="9" fill="#419278">Y</text><text x="50" y="47" fill="#d66762">X</text><text x="1" y="53" fill="#477cd0">Z</text></svg></div>
            <div className="view-buttons"><IconButton label="Режим отображения" onClick={()=>setPanel('settings')}><Layers3 size={17}/></IconButton><i className="divider"/><IconButton label="Фокус на выбранном" disabled={!selection.length} onClick={focusSelected}><Crosshair size={16}/></IconButton><IconButton label="Уменьшить" onClick={()=>zoom(.84)}><Minus size={17}/></IconButton><IconButton label="Увеличить" onClick={()=>zoom(1.19)}><Plus size={17}/></IconButton><IconButton label="Вписать сцену (F)" onClick={frame}><Maximize size={16}/></IconButton></div>
          </div>
        </main>
          {mode==='pipe'&&draft&&<PipeRibbon toggleSketch={p.pipes.some(l=>l.id===draft.id)?undefined:toggleSketch} throughStart={!!localPlane&&!explicitPlane.current} rewrite={setDraft} append={replaceDraft} p={p} draft={draft} plane={draft.sketch?activePlane:plane} setPlane={setPlane} diameter={draft.sketch?draft.diameter:diameter} setDiameter={setDiameter}
            undo={rollbackDraft} finish={finishPipe} cancel={cancelPipe} details={toggleRouteDetails} more={right} press={()=>setPanel('press')}/>}
        </div>
        {right&&!compact&&!options.presentation&&<Inspector resize={<PanelResize side="right" width={panelWidth.right} resize={resizePanel}/>} p={p} selection={selection} commit={guardedChange} transform={transform} duplicate={duplicate} remove={remove} close={()=>setRight(false)} roomMode={room} title={routing?'Параметры трассы':!room&&selectedPipe?'Свойства трубы':undefined} notice={notice} configure={tab=>{setEquipmentTab(tab??'body');setPanel('equipment')}} routeFrom={startAtPort} spin={(u,n)=>{const q=spinTee(u,n);transform(q.id,q.at,q.angle,q.orientation,n)}}>
          {mode==='pipe'&&draft?<DraftFields p={p} draft={draft} plane={draft.sketch?activePlane:plane} setPlane={setPlane} d={diameter} setD={setDiameter}
            commit={fn=>setDraft(l=>{if(!l)return;const x=structuredClone(l);fn(x);return x})} rewrite={replaceDraft} routePoint={routePoint} finish={finishPipe}/>:
            !room&&selectedPipe?<PipeInspector p={p} pipe={selectedPipe} network={network} commit={guardedChange} partId={partId}
              choosePart={setPartId} onParallel={()=>setPanel('parallel')} onBranch={()=>openTee(pipeSpot?.pipe===selectedPipe.id?pipeSpot:{pipe:selectedPipe.id,segment:0,fraction:.5})}
              onCopy={duplicate} onContinue={()=>continuePipe(selectedPipe)} onInsert={()=>focus('insert')} remove={remove} notice={notice}/>:undefined}
        </Inspector>}
      </div>
      {toolbar&&<nav className="mobile-dock" aria-label="Мобильные инструменты">
        <IconButton label="Выбрать" active={mode==='select'&&!groupPick} onClick={()=>{setGroupPick(false);focus('select')}}><MousePointer2 size={21}/></IconButton>
        <IconButton label="Рисовать трубу" active={mode==='pipe'} onClick={()=>focus('pipe')}><Waypoints size={22}/></IconButton>
        <IconButton label="Арматура" active={mode==='insert'} onClick={()=>focus('insert')}><Wrench size={20}/></IconButton>
        <IconButton label="Переместить" active={mode==='move'} onClick={()=>focus('move')}><Move size={20}/></IconButton>
        <IconButton label="Измерить" active={mode==='measure'} onClick={()=>focus('measure')}><Ruler size={20}/></IconButton>
        <IconButton label="Панорамирование сцены" active={mode==='pan'} onClick={()=>focus('pan')}><Hand size={21}/></IconButton>
        <IconButton label="Выбрать группу" active={groupPick} onClick={()=>{focus('select');setGroupPick(!groupPick)}}><Box size={20}/></IconButton>
        <IconButton label="Отменить действие" disabled={!s.past.length} onClick={undo}><Undo2 size={20}/></IconButton>
      </nav>}
      {status?<footer className="statusbar">
        <div><span className="status-dot"/><span>{sceneError?'Монтажный вид':'Готово'}</span><i className="divider"/><span>{count} объектов</span></div>
        <div className="status-center"><Crosshair size={13}/>{selectedUnit?<code>X {fmt(selectedUnit.at[0])} <b>Y {fmt(selectedUnit.at[1])}</b> Z {fmt(selectedUnit.at[2])}</code>:selectedPipe?<code>{selectedPipe.sketch?'Эскиз':'Ø '+fmt(selectedPipe.diameter)+' мм'}</code>:<code>{roomText}</code>}{selectedUnit&&<span>mm</span>}</div>
        <div><button onClick={()=>setPanel('help')} title="Управление"><CircleHelp size={15}/> <span>Управление</span></button><i className="divider"/><button onClick={()=>setStatus(false)} title="Свернуть строку состояния" aria-label="Свернуть строку состояния"><PanelBottomClose size={15}/></button></div>
      </footer>:<button className="restore-status" onClick={()=>setStatus(true)} title="Показать строку состояния"><PanelBottomClose size={15}/></button>}
    </div>
    {(page==='house'||page==='floor')&&<Suspense fallback={<div className="plan-loading">Загрузка плана</div>}><HouseEditor key={p.id+'-'+page} p={p} floor={page==='floor'} commit={s.commit} undo={undo} redo={redo} canUndo={!!s.past.length} canRedo={!!s.future.length} notice={notice}
      openFreshDemo={()=>{const demo=houseDemo();demoInFloor.current=demo.id;s.add(demo)}}/></Suspense>}
    {page==='schedule'&&<Schedule p={p} commit={s.commit} onExport={run}/>}
    {page==='scheme'&&<Schematic selected={selection} onSelect={id=>select([id])} onOpen={id=>{select([id]);setPage('edit')}} p={p} commit={s.commit} system={schemeSystem} setSystem={setSchemeSystem} exportSvg={()=>void run('scheme-svg')} exportPdf={()=>void run('scheme-pdf')}/>}
    {page==='drawings'&&<Drawings p={p} commit={s.commit} active={sheet} setActive={setSheet} scale={scale} setScale={setScale} paper={paper} setPaper={setPaper} onExport={run}/>}
    </div>
    {pipeChoice&&<Modal title="Выберите трубу для врезки" close={()=>setPipeChoice(undefined)} footer={<button className="subtle" onClick={()=>setPipeChoice(undefined)}>Отмена</button>}>
      <p className="hint">Здесь накладываются несколько участков. Сверьте слой и координаты.</p>
      <div className="project-list">
        {pipeInsertionChoices(p,pipeChoice.links).map(choice=><button type="button" className="subtle full pipe-choice" key={choice.link.pipe+'/'+choice.link.segment}
          onClick={()=>chooseInsertion(choice.link,pipeChoice.screen)}><span><strong>{choice.name}</strong><br/><small>{pipeLinkLabel(choice)}</small></span></button>)}
      </div>
    </Modal>}
    {panel==='equipment'&&selectedUnit&&<EquipmentDialog initialTab={equipmentTab} p={p} u={selectedUnit} library={s.library} close={()=>setPanel(null)} save={s.saveItem} notice={notice} apply={(item,rows)=>{
      if(rows.some(r=>r.status!=='kept'&&p.layers.find(l=>l.id===p.pipes.find(q=>q.id===r.pipe)?.layer)?.locked))return notice('Сначала разблокируйте затронутые слои')
      const next=structuredClone(p);setEquipment(next,selectedUnit.id,item,rows)
      const warnings=additionalWarnings(next),clash=warnings.find(w=>w.kind==='collision')
      if(block&&clash)return notice(clash.text)
      if(rows.some(r=>r.status!=='kept'))s.version('Перед изменением подключённого оборудования')
      s.commit(d=>{d.units=next.units;d.pipes=next.pipes});setPanel(null);setHighlight(!!warnings.length)
      notice(warnings[0]?.text??'Конфигурация обновлена')
    }}/>}
    {panel==='reducer'&&selectedPipe&&pipeSpot&&<Modal title="Переход на другой диаметр" close={()=>setPanel(null)}>
      <Select label="Диаметр после перехода" value={String(newReducerDiameter)} options={diameters.map(d=>({value:String(d),label:'Ø'+d+' мм'}))} onChange={v=>setNewReducerDiameter(+v)}/>
      <p className="hint">Переход будет установлен в выбранной точке. Новый диаметр применяется до ближайшего участка с другим диаметром.</p>
      <button className="primary full spaced" onClick={()=>{
        if(p.layers.find(l=>l.id===selectedPipe.layer)?.locked)return notice('Слой трубы заблокирован')
        if(newReducerDiameter===segmentDiameter(selectedPipe,pipeSpot.segment))return notice('Выберите другой диаметр')
        const d=structuredClone(p)
        const q=splitRouteAt(d,selectedPipe,pipeSpot.segment,pipeSpot.fraction,newReducerDiameter)
        if(!q)return notice('Выберите точку внутри прямого участка')
        const fit=planNetwork(d).fittings.find(f=>f.route===q.id&&f.kind==='reducer'&&distance(f.at,q.points[pipeSpot.segment+1])<.1)
        if(!fit)return notice('Для этого перехода не хватает места или изделия в пресс-системе')
        const clash=additionalWarnings(d).find(w=>w.kind==='collision')
        if(block&&clash)return notice(clash.text)
        s.commit(p=>{p.pipes=d.pipes;p.dimensions=d.dimensions});setPartId(fit.id);setPanel(null);openRight()
        notice(clash?.text??'Переход установлен')
      }}><Check size={16}/> Установить переход</button>
    </Modal>}
    {panel==='press'&&<PressDialog p={p} commit={s.commit} close={()=>setPanel(null)} notice={notice}/>}
    {panel==='parallel'&&selectedPipe&&<ParallelDialog p={p} pipe={selectedPipe} onClose={()=>setPanel(null)} onApply={(l,more)=>{
      const next={...p,pipes:[...p.pipes,l,...more]},clash=additionalWarnings(next).find(w=>w.kind==='collision')
      if(block&&clash)return notice(clash.text)
      s.commit(d=>d.pipes.push(l,...more));select([l.id]);setPartId(undefined);setPanel(null);setHighlight(!!clash);notice(clash?clash.text:'Параллельная трасса создана')
    }}/>}
    {panel==='projects'&&<ProjectsDialog close={()=>setPanel(null)} notice={notice} selected={selection}/>}
    {panel==='library'&&<LibraryDialog close={()=>setPanel(null)} add={add} notice={notice}/>}
    {panel==='export'&&<ExportDialog sceneAvailable={sceneAvailable} drawingName={sheets(p).find(x=>x.id===sheet)?.name??sheets(p)[0].name} close={()=>setPanel(null)} run={run} busy={busy}/>}
    {panel==='tree'&&<ProjectTree openDimension={id=>{setPanel(null);editDimension(id)}} p={p} commit={s.commit} selected={selection} close={()=>setPanel(null)} choose={(ids,at)=>{select(ids);setRoom(false);setPanel(null);if(at)focusAt(at);if(!mobile()||p.pipes.some(pipe=>pipe.id===ids[0]))openRight()}}/>}
    {activeDimension&&<DimensionDialog key={activeDimension.id} p={p} d={activeDimension} close={()=>editDimension(undefined)}
      save={layout=>{
        s.commit(d=>{const m=d.dimensions?.find(q=>q.id===activeDimension.id);if(m&&!m.locked)Object.assign(m,layout)})
        editDimension(undefined)
      }}
      resize={(layout,side,value)=>resizeDimension({...activeDimension,...layout},side,value)}
      remove={()=>{s.commit(d=>{d.dimensions=d.dimensions?.filter(m=>m.id!==activeDimension.id||m.locked)});editDimension(undefined)}}/>}
    {panel==='guide'&&<GuideDialog refs={measureAnchors.current} commit={s.commit} close={()=>setPanel(null)}/>}
    {panel==='settings'&&<Modal title="Настройки редактора" close={()=>setPanel(null)}>
      <Select label="Визуализация" value={uiMode} options={[{value:'realistic',label:'Реалистичная'},{value:'technical',label:'Техническая'},{value:'presentation',label:'Презентационная'}]} onChange={v=>{focus('select');visual(v);if(v==='presentation')setPanel(null)}}/>
      <Select label="Отображение объектов" value={options.renderStyle??'normal'} options={[{value:'normal',label:'Сплошные поверхности'},{value:'wireframe',label:'Каркас'},{value:'xray',label:'Рентген'},{value:'mono',label:'Чёрно-белый'},{value:'isolate',label:'Изоляция выделения'}]} onChange={v=>option('renderStyle',v as typeof options.renderStyle)}/>
      <label className="toggle-row">Запретить новые физические пересечения<input type="checkbox" checked={block} onChange={e=>setBlock(e.target.checked)}/></label>
      <label className="toggle-row">Перспективная камера в 3D<input type="checkbox" checked={!!options.perspective} onChange={e=>option('perspective',e.target.checked)}/></label>
      <label className="toggle-row">Показать пол<input type="checkbox" checked={options.floor!==false} onChange={e=>option('floor',e.target.checked)}/></label>
      <button className="subtle full" onClick={()=>setPanel('press')}><Wrench size={16}/> Пресс-системы и диаметры</button>
      <details className="detail"><summary>Привязки</summary>
        <label className="toggle-row">Свободное перемещение<input type="checkbox" checked={freeMovement} onChange={e=>setFreeMovement(e.target.checked)}/></label>
        {(Object.keys(snapLabels) as (keyof CadSnaps)[]).map(key=><label key={key} className="toggle-row">{snapLabels[key]}
          <input type="checkbox" checked={snaps[key]} disabled={freeMovement} onChange={e=>setSnaps(v=>({...v,[key]:e.target.checked}))}/>
        </label>)}
      </details>
      <details className="detail"><summary>Видимость оборудования</summary>
        {p.units.map(u=><label key={u.id} className="toggle-row">{pName(u)}
          <input type="checkbox" checked={!hiddenUnits.includes(u.id)} onChange={e=>setHiddenUnits(ids=>e.target.checked?ids.filter(id=>id!==u.id):[...ids,u.id])}/>
        </label>)}
      </details>
      <Select label="Стены" value={options.walls} options={[{value:'auto',label:'Автоматически скрывать передние'},{value:'cut',label:'Монтажный разрез'},{value:'all',label:'Показать все'},{value:'ghost',label:'Прозрачные'},{value:'none',label:'Скрыть'}]} onChange={v=>option('walls',v)}/>
      <div className="hidden-walls">{outline(p.room).map((_,i)=><label key={i}><input type="checkbox" checked={!options.hiddenWalls.includes(i)} onChange={e=>option('hiddenWalls',e.target.checked?options.hiddenWalls.filter(n=>n!==i):[...options.hiddenWalls,i])}/> Стена {i+1}</label>)}</div>
      <Select label="Содержимое" value={options.only} options={[{value:'all',label:'Вся сцена'},{value:'pipes',label:'Только трубы'},{value:'equipment',label:'Только оборудование'}]} onChange={v=>option('only',v)}/>
      {([['ceiling','Показывать потолок'],['zones','Зоны обслуживания'],['systemColors','Цвета инженерных систем'],['shadows','Динамические тени']] as const).map(([k,n])=><label className="toggle-row" key={k}>{n}<input type="checkbox" checked={options[k]} onChange={e=>option(k,e.target.checked)}/></label>)}
      <label className="toggle-row">Тёмная тема<input type="checkbox" checked={dark} onChange={e=>setDark(e.target.checked)}/></label>
      <label className="toggle-row">Высокое качество<input type="checkbox" checked={fine} onChange={e=>setFine(e.target.checked)}/></label>
    </Modal>}
    {panel==='project-sync'&&<Modal title="Сохранение одного проекта" close={()=>{if(!syncBusy)setPanel(null)}}>
      <p className="hint">Остальные проекты и история на сервере не меняются. Если этот проект изменили на другом устройстве, сохраните его под новым именем.</p>
      <button className="subtle full" disabled={syncBusy} onClick={()=>void saveSelectedProject('current')}>Сохранить текущий проект</button>
      <label className="field spaced"><span>Название серверной копии</span><input value={syncName} maxLength={1000} disabled={syncBusy||!!copyAttempt.current} onChange={e=>setSyncName(e.target.value)}/></label>
      <button className="primary full spaced" disabled={syncBusy||!syncName.trim()} onClick={()=>void saveSelectedProject('copy')}>{syncBusy?'Сохранение…':'Сохранить копию проекта'}</button>
      {syncMessage&&<p role="status">{syncMessage}</p>}
    </Modal>}
    {panel==='warnings'&&<Modal title="Контроль проекта" close={()=>setPanel(null)} wide>
      <Select label="Показать" value={warningType} options={[{value:'critical',label:'Физические и соединения'},{value:'all',label:'Все замечания'},{value:'collision',label:'Физические коллизии'},{value:'open',label:'Свободные подключения'},{value:'service',label:'Обслуживание'},{value:'tool',label:'Монтажный инструмент'},{value:'unverified',label:'Неподтверждённые размеры'}]} onChange={setWarningType}/>
      <div className="split"><p className="hint">{displayedWarnings.length?'Показано '+fmt(displayedWarnings.length)+' из '+fmt(warnings.length):warningType==='collision'?'Физические коллизии не найдены':'По этому фильтру замечаний нет'}</p>{highlight&&<button className="subtle" onClick={()=>setHighlight(false)}>Снять подсветку</button>}</div>
      <div className="project-list">{displayedWarnings.map((w,i)=><button key={i} className="project-row export-row" onClick={()=>{select([w.id]);focus('select');setPage('edit');openRight();setPanel(null);if(w.at)api.current?.focus(w.at)}}><TriangleAlert size={17}/><strong>{w.text}</strong></button>)}</div>
    </Modal>}
    {panel==='help'&&<Modal title="Управление сценой" close={()=>setPanel(null)}><div className="help-list">
      <p><b>Обзор</b><span>Перетаскивание · вращение. Правая кнопка · сдвиг. Колесо · приближение.</span></p>
      <p><b>Сенсорный экран</b><span>В режиме трубы рисуйте одним пальцем. Двумя пальцами сдвигайте и масштабируйте сцену.</span></p>
      <p><b>Группа</b><span>Shift + щелчок. Координаты в свойствах и инструмент перемещения действуют на выделенные элементы.</span></p>
      {tools.map(([,n,,k])=><p key={k}><b>{n}</b><kbd>{k}</kbd></p>)}
      <p><b>Вписать сцену</b><kbd>F</kbd></p>
    </div></Modal>}
    {teeDialog&&<TeeDialog p={p} plane={plane} link={teeDialog.link} close={()=>setTeeDialog(undefined)} onApply={(unit,spec,spin,linked,startBranch)=>{
      const result=linked?insertTee(p,linked,spec,spin):{project:{...p,units:[...p.units,unit]},unit}
      if(!result.project||!result.unit)return result.reason??'Тройник не установлен.'
      const collision=additionalWarnings(result.project).find(w=>w.kind==='collision')
      if(collision&&block)return collision.text
      s.commit(d=>{d.units=result.project!.units;d.pipes=result.project!.pipes;d.dimensions=result.project!.dimensions})
      select([result.unit.id]);setTeeDialog(undefined)
      if(collision)setHighlight(true)
      if(startBranch){
        notice(collision?.text??'Тройник установлен. Укажите следующую точку ответвления.')
        startAtPort(result.unit,2,result.project)
      }else{
        if(!mobile())openRight()
        notice(collision?.text??'Тройник установлен. Ответвление можно начать от бокового патрубка.')
      }
    }}/>}
    {movePending&&<div className="cad-veil" onKeyDown={e=>{if(e.key==='Escape')setMovePending(undefined)}}><div role="dialog" aria-label="Перемещение оборудования" className="cad-pending">
      <strong>{movePending.orientation?'Предпросмотр поворота':'Предпросмотр подключений'}</strong>
      <span>{previewWarning||(movePending.orientation?'Проверьте положение и подключённые трубы':'Проверьте новую трассу перед применением')}</span>
      {movePending.orientation&&<span>Допустимость монтажного положения проверяется по паспорту изделия.</span>}
      <div><button autoFocus className="subtle" onClick={()=>{setMovePending(undefined);select([...selection])}}>Отмена</button>
      {!movePending.dimension&&p.pipes.some(l=>[l.start?.unit,l.end?.unit].includes(movePending.id))&&<button className="subtle" onClick={()=>applyMove(movePending,true)}>Отсоединить трубы</button>}
      <button className="primary" onClick={()=>applyMove(movePending,false)}>{movePending.orientation?'Применить поворот':'Перестроить соединения'}</button></div>
    </div></div>}
    {toast&&<div className="toast" role="status"><span>{toast}</span><IconButton label="Закрыть уведомление" onClick={()=>setToast('')}><X size={16}/></IconButton></div>}
  </div>
}
