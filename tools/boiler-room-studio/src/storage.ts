import { validOrientation } from './orientation'
import { type DimensionRef,resolveDimensionPoint } from './model'
import { heatDefaults, validHouse } from './house'
import { readInstallerProfiles, type InstallerProfile } from './floorProfiles'
import { create } from 'zustand'
import { migrateProject, normalizeEquipment, schemeVersion, type Item, type Project, uid } from './model'
import { cadDemo } from './cadDemo'
import { validRoof } from './roomShape'
import { applyConstraints } from './cadConstraints'
import { getCadCamera,setCadCamera,type CadCamera } from './cadCamera'

export function withCamera(p:Project):Project{
  const camera=getCadCamera(p.id)
  return camera?{...p,cad:{...p.cad,revision:1,camera}}:p
}
function loadCamera(p:Project){
  if(p.cad?.camera)setCadCamera(p.id,p.cad.camera as CadCamera)
}
export type Version={name?:string;id:string; projectId:string; date:number; project:Project}
export type Template={id:string; name:string; project:Project; node:boolean}
export type Archive={schemaVersion?:number;preferences?:Record<string,string>;projects:Project[];library:Item[];versions:Version[];templates:Template[];
  active?:string;installerProfiles?:InstallerProfile[]}
const stores=['projects','library','versions','templates','settings'] as const
type Table=typeof stores[number]
let opening:Promise<IDBDatabase>|undefined
const db=()=>opening??=new Promise((resolve,reject)=>{
  const req=indexedDB.open('boiler-room-studio',1)
  req.onupgradeneeded=()=>stores.forEach(t=>req.result.createObjectStore(t,{keyPath:'id'}))
  req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error)
})
async function all<T>(table:Table):Promise<T[]>{
  const base=await db()
  return new Promise((resolve,reject)=>{
    const req=base.transaction(table,'readonly').objectStore(table).getAll()
    req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error)
  })
}
export async function readStudioSetting<T>(id:string):Promise<T|undefined>{
  const base=await db()
  return new Promise((resolve,reject)=>{
    const req=base.transaction('settings','readonly').objectStore('settings').get(id)
    req.onsuccess=()=>resolve(req.result?.value);req.onerror=()=>reject(req.error)
  })
}
export async function writeStudioSetting(id:string,value:unknown){
  await write([['settings',{id,value} as {id:string}]])
}
async function write(entries:[Table,{id:string}][]){
  const base=await db()
  return new Promise<void>((resolve,reject)=>{
    const tx=base.transaction([...new Set(entries.map(([t])=>t))],'readwrite')
    entries.forEach(([t,v])=>tx.objectStore(t).put(v))
    tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error)
  })
}
const point=(a:unknown,n:number)=>Array.isArray(a)&&a.length===n&&a.every(Number.isFinite)
const image=(v:string|undefined)=>!v||/^data:image\//i.test(v)
const positive=(v:number|undefined)=>v===undefined||Number.isFinite(v)&&v>0
function validItem(i:Item){
  return i&&typeof i.id==='string'&&typeof i.name==='string'&&typeof i.shape==='string'&&point(i.size,3)&&i.size.every(n=>n>0)&&
    (!i.asset||/^data:/i.test(i.asset))&&image(i.image)&&(!i.drawing||/^data:(application\/pdf|image\/)/i.test(i.drawing))&&
    Array.isArray(i.ports)&&i.ports.every(p=>p&&typeof p.name==='string'&&point(p.at,3)&&point(p.direction,3)&&Number.isFinite(p.diameter)&&p.diameter>0&&
      positive(p.threadOutside)&&positive(p.bore)&&(p.bore===undefined||p.bore<(p.threadOutside??p.diameter))&&
      (!p.recess||positive(p.recess.length)&&positive(p.recess.radius)))&&
    (!i.zones||Array.isArray(i.zones)&&i.zones.every(z=>z&&point(z.size,3)&&point(z.at,3)))
}
function validDimensionRef(r:DimensionRef){
  if(!r||!point(r.point,3)||r.local!==undefined&&!point(r.local,3))return false
  if(r.unit!==undefined&&typeof r.unit!=='string'||r.portId!==undefined&&typeof r.portId!=='string')return false
  if(r.pipe&&(
    typeof r.pipe.pipe!=='string'||!Number.isInteger(r.pipe.segment)||r.pipe.segment<0||
    !Number.isFinite(r.pipe.fraction)||r.pipe.fraction<0||r.pipe.fraction>1||
    r.pipe.nodes!==undefined&&(!Array.isArray(r.pipe.nodes)||r.pipe.nodes.length!==2||!r.pipe.nodes.every(id=>typeof id==='string'))||
    r.pipe.radial!==undefined&&!point(r.pipe.radial,3)
  ))return false
  if(r.surface){
    if(r.surface.kind==='wall')return Number.isInteger(r.surface.wall)&&r.surface.wall>=0&&Number.isFinite(r.surface.fraction)&&Number.isFinite(r.surface.side)
    return r.surface.kind==='floor'||r.surface.kind==='ceiling'
  }
  return true
}
function guard(v:unknown):v is Project{
  if(!v||typeof v!=='object')return false
  const p=v as Project
  return (p.schemaVersion===undefined||Number.isInteger(p.schemaVersion)&&p.schemaVersion<=schemeVersion)&&
    typeof p.id==='string'&&typeof p.name==='string'&&p.room&&
    [p.room.width,p.room.depth,p.room.height,p.room.thickness].every(n=>Number.isFinite(n)&&n>0)&&
    validRoof(p.room.roof)&&(!p.room.outline||(p.room.outline.length>=3&&p.room.outline.every(a=>point(a,2))))&&
    (!p.room.plan||image(p.room.plan.data)&&[p.room.plan.x,p.room.plan.z,p.room.plan.width,p.room.plan.depth,p.room.plan.opacity].every(Number.isFinite))&&
    Array.isArray(p.room.openings)&&p.room.openings.every(o=>o&&[o.wall,o.offset,o.width,o.sill,o.height].every(Number.isFinite))&&
    Array.isArray(p.room.partitions)&&p.room.partitions.every(q=>q&&point(q.from,2)&&point(q.to,2)&&Number.isFinite(q.thickness)&&(q.height===undefined||Number.isFinite(q.height)&&q.height>0)&&(q.bottom===undefined||Number.isFinite(q.bottom)))&&
    Array.isArray(p.units)&&p.units.every(u=>u&&typeof u.id==='string'&&point(u.at,3)&&Number.isFinite(u.angle)&&(u.orientation===undefined||validOrientation(u.orientation))&&(!u.wallLock||Number.isInteger(u.wallLock.wall)&&Number.isFinite(u.wallLock.gap))&&validItem(u.item))&&
    Array.isArray(p.pipes)&&p.pipes.every(l=>l&&l.points?.length>=2&&l.points.every(a=>point(a,3))&&Number.isFinite(l.diameter)&&l.diameter>0&&(l.sketch===undefined||l.sketch===true)&&
      (!l.parallel||point(l.parallel.direction,3)&&Number.isFinite(l.parallel.distance)&&Number.isInteger(l.parallel.start)&&Number.isInteger(l.parallel.end))&&(!l.diameters||Array.isArray(l.diameters)&&l.diameters.every(d=>Number.isFinite(d)&&d>0))&&
      (!l.inline||Array.isArray(l.inline)&&l.inline.every(r=>r&&validItem(r.item)&&[r.segment,r.fraction,r.length].every(Number.isFinite))))&&
    Array.isArray(p.layers)&&Array.isArray(p.extras)&&Array.isArray(p.notes)&&
    p.notes.every(n=>n&&typeof n.text==='string'&&[n.x,n.y].every(Number.isFinite)&&(n.x2===undefined||Number.isFinite(n.x2))&&(n.y2===undefined||Number.isFinite(n.y2)))&&
    (!p.scheme||Object.values(p.scheme).every(at=>point(at,2)))&&
    (!p.penetrations||Array.isArray(p.penetrations)&&p.penetrations.every(g=>g&&point(g.at,3)&&point(g.direction,3)&&[g.diameter,g.length].every(Number.isFinite)))&&
    (!p.dimensions||Array.isArray(p.dimensions)&&p.dimensions.every(d=>d&&typeof d.id==='string'&&
      [d.a,d.b].every(validDimensionRef)&&(d.label===undefined||typeof d.label==='string')&&
      (d.lineOffset===undefined||point(d.lineOffset,3))&&(d.labelOffset===undefined||Number.isFinite(d.labelOffset))&&(d.labelShift===undefined||point(d.labelShift,3))&&
      (d.axis===undefined||[0,1,2].includes(d.axis))))&&
    validHouse(p.house)&&!!p.prices&&typeof p.comment==='string'
}
type Store=Archive&{
  p:Project; past:Project[]; future:Project[]; ready:boolean; saving:boolean; storageError:string;remoteGeneration:number;initialDemoId:string;installerProfiles:InstallerProfile[];
  init:()=>Promise<void>; commit:(change:(draft:Project)=>void)=>void; open:(id:string)=>void; add:(p:Project)=>void; openMissingServerProject:(raw:unknown)=>void;
  undo:()=>void;redo:()=>void; saveCad:(id:string,cad:Project["cad"])=>void; version:(name?:string)=>void; restore:(v:Version)=>void; saveItem:(i:Item)=>void;
  saveRemoteArchive:(archive:Archive)=>Promise<void>; saveTemplate:(t:Template)=>void; importFile:(v:unknown)=>void;
  saveInstallerProfile:(p:InstallerProfile)=>void; removeInstallerProfile:(id:string)=>void;
}
const failed=new Set<string>()
let pending=0
const PENDING='boiler-room-recovery'
const JOURNAL='boiler-room-recovery-v2'
type Recovery={active?:string;projects:Project[]}
export function readRecovery():Recovery{
  const result:Recovery={projects:[]}
  try{
    const old=JSON.parse(localStorage.getItem(PENDING)??'null')
    if(guard(old)){result.projects.push(old);result.active=old.id}
  }catch{}
  try{
    const current=JSON.parse(localStorage.getItem(JOURNAL)??'null') as Recovery|null
    if(current&&Array.isArray(current.projects)){
      for(const project of current.projects.filter(guard)){
        const earlier=result.projects.findIndex(p=>p.id===project.id)
        if(earlier<0)result.projects.push(project)
        else if(result.projects[earlier].updated<=project.updated)result.projects[earlier]=project
      }
      if(typeof current.active==='string')result.active=current.active
    }
  }catch{}
  return result
}
function writeRecovery(recovery:Recovery){
  try{
    if(recovery.projects.length||recovery.active)localStorage.setItem(JOURNAL,JSON.stringify(recovery))
    else localStorage.removeItem(JOURNAL)
    localStorage.removeItem(PENDING)
  }catch{}
}
export const preferenceKeys=['brs-dark','brs-quality','brs-block-collisions','brs-catalog-favorites','brs-catalog-recent']
export function backupArchive(s:Archive):Archive{
  const preferences:Record<string,string>={}
  for(const key of preferenceKeys)try{const value=localStorage.getItem(key);if(value!==null)preferences[key]=value}catch{}
  return {schemaVersion:schemeVersion,projects:s.projects.map(withCamera),library:s.library,versions:s.versions,templates:s.templates,active:s.active,preferences,
    installerProfiles:s.installerProfiles}
}
export const useStore=create<Store>((set,get)=>{
  const boot=cadDemo()
  function persist(entries:[Table,{id:string}][]){
    pending++
    const ids=entries.map(([t,v])=>t+'-'+v.id)
    const projects=entries.filter(([t])=>t==='projects').map(([,p])=>p as Project)
    const active=entries.find(([table,value])=>table==='settings'&&value.id==='active')?.[1] as {id:string;value:string}|undefined
    if(projects.length||active){
      const pending=readRecovery()
      writeRecovery({active:active?.value??pending.active,projects:[
        ...pending.projects.filter(p=>!projects.some(q=>p.id===q.id)),...projects
      ]})
    }
    set({saving:true})
    return write(entries).then(()=>{
      ids.forEach(id=>failed.delete(id))
      if(projects.length||active){
        const pending=readRecovery()
        const unsaved=pending.projects.filter(p=>!projects.some(q=>q.id===p.id&&(p.updated<q.updated||JSON.stringify(p)===JSON.stringify(q))))
        writeRecovery({active:pending.active===active?.value?undefined:pending.active,projects:unsaved})
      }
      return true
    }).catch(()=>{ids.forEach(id=>failed.add(id));return false}).finally(()=>set({saving:--pending>0,storageError:failed.size?'Изменения в памяти. Сохраните резервную копию JSON.':''}))
  }
  function use(p:Project,past:Project[]=[],future:Project[]=[]){
    const projects=[...get().projects.filter(x=>x.id!==p.id),p]
    set({p,projects,past,future,active:p.id})
    persist([['projects',p],['settings',{id:'active',value:p.id} as {id:string}]])
  }
  function putProfiles(installerProfiles:InstallerProfile[]){
    set({installerProfiles})
    persist([['settings',{id:'installer-profiles',value:installerProfiles} as {id:string}]])
  }
  return {
    p:boot,initialDemoId:boot.id,projects:[boot],library:[],versions:[],templates:[],past:[],future:[],installerProfiles:[],ready:false,saving:false,storageError:'',remoteGeneration:0,
    init:async()=>{
      try{
        const [projects,library,versions,templates,settings]=await Promise.all([
          all<Project>('projects'),all<Item>('library'),all<Version>('versions'),all<Template>('templates'),all<{id:string;value:unknown}>('settings')
        ])
        const recovery=readRecovery()
        const recovered=new Set<string>()
        for(const candidate of recovery.projects){
          const index=projects.findIndex(p=>p.id===candidate.id)
          if(index<0){projects.push(candidate);recovered.add(candidate.id)}
          else if(projects[index].updated<=candidate.updated){projects[index]=candidate;recovered.add(candidate.id)}
        }
        const id=recovery.active??settings.find(s=>s.id==='active')?.value
        const prior=projects.filter(q=>(q.schemaVersion??1)<schemeVersion)
        const backed=new Set(versions.map(v=>v.id))
        const retained=prior.filter(q=>!backed.has(q.id+'-before-v3')).map(q=>({id:q.id+'-before-v3',projectId:q.id,date:Date.now(),project:q}))
        if(retained.length)await write(retained.map(v=>['versions',v]))
        versions.push(...retained)
        const migrated=projects.map(migrateProject)
        const p=migrated.find(p=>p.id===id)??migrated.sort((a,b)=>b.updated-a.updated)[0]??boot
        const installerProfiles=readInstallerProfiles(settings.find(s=>s.id==='installer-profiles')?.value,heatDefaults)
        set({p,projects:migrated.length?migrated:[p],library:library.map(normalizeEquipment),versions,templates,active:p.id,installerProfiles})
        if(recovery.projects.length||recovery.active||!projects.length){
          const preserved=migrated.filter(project=>recovered.has(project.id))
          if(!migrated.length)preserved.push(p)
          // Include newer stored copies to acknowledge any stale journal entries.
          for(const candidate of recovery.projects){
            if(!preserved.some(project=>project.id===candidate.id)){
              const current=migrated.find(project=>project.id===candidate.id)
              if(current)preserved.push(current)
            }
          }
          persist([...preserved.map(project=>['projects',project] as [Table,Project]),['settings',{id:'active',value:p.id} as {id:string}]])
        }
      }catch{set({storageError:'Локальное хранилище недоступно. Используйте экспорт JSON.'})}
      finally{set({ready:true})}
    },
    saveCad:(id,cad)=>{
      const {p,ready}=get()
      if(cad&&p.cad?.camera)cad={...cad,camera:p.cad.camera}
      const ordered=(value:unknown)=>JSON.stringify(value,(_key,v)=>v&&typeof v==='object'&&!Array.isArray(v)
        ?Object.fromEntries(Object.keys(v).sort().map(key=>[key,v[key]])):v)
      if(!ready||id!==p.id||ordered(cad)===ordered(p.cad))return
      const next={...p,cad,updated:Math.max(Date.now(),p.updated+1)}
      set({p:next,projects:get().projects.map(x=>x.id===id?next:x)})
      persist([['projects',next]])
    },
    commit:(change)=>{
      const {p,past}=get(),next=structuredClone(p)
      change(next)
      const conflict=applyConstraints(next,p)
      if(conflict){window.alert(conflict);return}
      for(const d of next.dimensions??[]){
        const previous=p.dimensions?.find(n=>n.id===d.id)
        for(const key of ['a','b'] as const){
          const at=resolveDimensionPoint(next,d[key])??(previous&&resolveDimensionPoint(p,previous[key]))
          if(at)d[key].point=at
        }
      }
      next.updated=Math.max(Date.now(),p.updated+1)
      const versions=get().versions,auto=versions.filter(v=>v.projectId===p.id&&v.id.startsWith('auto:')).sort((a,b)=>b.date-a.date)
      if(!auto.length||next.updated-auto[0].date>=300000){
        const v={id:auto.length>=8?auto.at(-1)!.id:'auto:'+uid(),projectId:p.id,project:withCamera(p),date:next.updated,name:'Контрольная точка'}
        set({versions:[v,...versions.filter(x=>x.id!==v.id)]})
        persist([['versions',v]])
      }
      use(next,[...past.slice(-59),p],[])
    },
    open:id=>{const p=get().projects.find(p=>p.id===id);if(p)use(p)},
    add:p=>use({...p,press:p.press??(get().p.press?structuredClone(get().p.press):undefined)}),
    openMissingServerProject:raw=>{
      if(!guard(raw))throw new Error('Сервер вернул проект неизвестного формата.')
      if(get().projects.some(q=>q.id===raw.id))
        throw new Error('На устройстве уже есть проект с таким ID. Локальная версия не изменена.')
      const p=migrateProject(raw)
      loadCamera(p)
      use(p)
    },
    undo:()=>{const {past,p,future}=get();const previous=past.at(-1);if(previous)use({...previous,cad:p.cad,updated:Date.now()},past.slice(0,-1),[p,...future])},
    redo:()=>{const {past,p,future}=get();if(future.length)use({...future[0],cad:p.cad,updated:Date.now()},[...past,p],future.slice(1))},
    version:name=>{const p=withCamera(get().p);const v={name,id:uid(),projectId:p.id,date:Date.now(),project:structuredClone(p)};set({versions:[v,...get().versions]});persist([['versions',v]])},
    restore:v=>{const {p,past}=get();loadCamera(v.project);use({...migrateProject(structuredClone(v.project)),updated:Date.now()},[...past,p])},
    saveItem:raw=>{const i=normalizeEquipment(raw);set({library:[...get().library.filter(o=>o.id!==i.id),i]});persist([['library',i]])},
    saveTemplate:t=>{set({templates:[...get().templates,t]});persist([['templates',t]])},
    saveInstallerProfile:raw=>{
      const [profile]=readInstallerProfiles([raw],heatDefaults)
      if(profile)putProfiles([...get().installerProfiles.filter(p=>p.id!==profile.id),profile])
    },
    removeInstallerProfile:id=>putProfiles(get().installerProfiles.filter(p=>p.id!==id)),
    saveRemoteArchive:async archive=>{
      if(!Array.isArray(archive.projects)||!archive.projects.length||!archive.projects.every(guard)||
        !Array.isArray(archive.library)||!archive.library.every(validItem)||
        !Array.isArray(archive.versions)||!archive.versions.every(v=>v&&typeof v.id==='string'&&guard(v.project))||
        !Array.isArray(archive.templates)||!archive.templates.every(t=>t&&typeof t.id==='string'&&guard(t.project))){
        throw new Error('Серверный архив не прошёл проверку формата')
      }
      const projects=archive.projects.map(migrateProject),library=archive.library.map(normalizeEquipment)
      const installerProfiles=readInstallerProfiles(archive.installerProfiles,heatDefaults)
      const p=projects.find(q=>q.id===archive.active)??projects[0]
      const entries:[Table,{id:string}][]=[
        ...projects.map(q=>['projects',q] as [Table,Project]),
        ...library.map(q=>['library',q] as [Table,Item]),
        ...archive.versions.map(v=>['versions',v] as [Table,Version]),
        ...archive.templates.map(t=>['templates',t] as [Table,Template]),
        ['settings',{id:'active',value:p.id} as {id:string}],
        ['settings',{id:'installer-profiles',value:installerProfiles} as {id:string}]
      ]
      for(const q of projects)setCadCamera(q.id,(q.cad?.camera as CadCamera|undefined)??null)
      if(archive.preferences)for(const key of preferenceKeys){
        const value=archive.preferences[key]
        if(typeof value==='string'&&value.length<40000)try{localStorage.setItem(key,value)}catch{}
      }
      set({p,projects,library,versions:archive.versions,templates:archive.templates,installerProfiles,
        active:p.id,past:[],future:[],remoteGeneration:get().remoteGeneration+1})
      if(!await persist(entries))throw new Error('Не удалось записать серверный архив в IndexedDB')
    },
    importFile:v=>{
      if(guard(v)){const q={...migrateProject(v),id:uid(),updated:Date.now()};loadCamera(q);use(q);return}
      if(!v||typeof v!=='object')throw new Error('Структура проекта не распознана')
      const a=v as Archive
      if(!Array.isArray(a.projects)||!a.projects.every(guard)||!a.projects.length&&!Array.isArray(a.library)&&!Array.isArray(a.templates))throw new Error('Структура проекта не распознана')
      if(a.preferences&&typeof a.preferences==='object')for(const key of preferenceKeys){
        const v=a.preferences[key]
        if(typeof v==='string'&&v.length<40000)try{localStorage.setItem(key,v)}catch{}
      }
      const sources=a.projects, mapped=new Map(sources.map(p=>[p.id,uid()]))
      const projects=sources.map(p=>({...migrateProject(p),id:mapped.get(p.id)!}))
      projects.forEach(loadCamera)
      const library=Array.isArray(a.library)?a.library.filter(validItem).map(normalizeEquipment):[]
      const versions=Array.isArray(a.versions)?a.versions.filter(v=>v&&guard(v.project)&&mapped.has(v.projectId)).map(v=>({...v,id:uid(),projectId:mapped.get(v.projectId)!,project:{...v.project,id:mapped.get(v.projectId)!}})):[]
      const templates=Array.isArray(a.templates)?a.templates.filter(t=>t&&guard(t.project)).map(t=>({...t,id:uid()})):[]
      const importedProfiles=readInstallerProfiles(a.installerProfiles,heatDefaults)
      if(importedProfiles.length)putProfiles([...get().installerProfiles.filter(p=>!importedProfiles.some(q=>q.id===p.id)),...importedProfiles])
      const target=projects.find(p=>p.id===mapped.get(a.active??''))??projects[0]
      set({projects:[...get().projects,...projects],library:[...get().library.filter(item=>!library.some(i=>i.id===item.id)),...library],versions:[...versions,...get().versions],templates:[...get().templates,...templates]})
      const entries=[...projects.map(p=>['projects',p] as [Table,Project]),...library.map(i=>['library',i] as [Table,Item]),...versions.map(i=>['versions',i] as [Table,Version]),...templates.map(i=>['templates',i] as [Table,Template])]
      if(entries.length)persist(entries)
      if(target)use(target)
    }
  }
})
