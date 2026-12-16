import { useState, useEffect } from 'react'
import { backupArchive, readStudioSetting, useStore, writeStudioSetting, type Archive } from './storage'
import { uid, type Project } from './model'
import { encodeWorkspaceSave, parseSyncReply, syncHttpDetail, singleEditedProject } from './syncProtocol'

export const hostedStudio = import.meta.env.VITE_BRS_SERVER_SYNC === 'true'
const root = '/admin/boiler-room-studio/'
const endpoint = root+'api/workspace'
const markerKey = 'boiler-cad-server-revision'
const conflictKey = 'boiler-cad-server-conflict'
type Marker = {revision:number; fingerprint:string; metadata?:string; projects?:[string,string][]}
type ServerArchive = {revision:number; archive:Archive|null}
type Conflict = {at:number; archive:Archive}
type SyncStatus = {label:string; kind:'local'|'sending'|'synced'|'offline'|'error'|'conflict'; detail?:string}
const local:SyncStatus = {label:'Сохранено локально',kind:'local'}

function stable(value:unknown):string {
  if(value===null||typeof value!=='object')return JSON.stringify(value)??'null'
  if(Array.isArray(value))return '['+value.map(stable).join(',')+']'
  const entries=Object.entries(value).filter(([,v])=>v!==undefined).sort(([a],[b])=>a<b?-1:a>b?1:0)
  return '{'+entries.map(([key,v])=>JSON.stringify(key)+':'+stable(v)).join(',')+'}'
}
const ordered=<T extends {id:string}>(values:T[])=>[...values].sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0)
function capture():Archive{
  const a=backupArchive(useStore.getState())
  return {...a,projects:ordered(a.projects),library:ordered(a.library),versions:ordered(a.versions),
    templates:ordered(a.templates),installerProfiles:ordered(a.installerProfiles??[])}
}
async function fingerprint(a:Archive){
  const canonical={...a,projects:ordered(a.projects),library:ordered(a.library),versions:ordered(a.versions),
    templates:ordered(a.templates),installerProfiles:ordered(a.installerProfiles??[])}
  return hashValue(canonical)
}
async function hashValue(value:unknown){
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(stable(value)))
  return Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('')
}
const projectMarks=(projects:Project[])=>Promise.all(projects.map(async p=>[p.id,await hashValue(p)] as [string,string]))
function metadataMark(a:Archive){
  const {projects:_,...metadata}=a
  return hashValue(metadata)
}
export type ServerProjectRow={id:string;name:string;updated:number;units:number}
async function readServerProjectPath(suffix:string,signal:AbortSignal){
  const res=await fetch(endpoint+'/projects'+suffix,{credentials:'same-origin',cache:'no-store',signal})
  if(res.status===404)throw new Error('Серверный список или проект не найден.')
  if(!res.ok)throw new Error(syncHttpDetail(res.status))
  return await res.json()
}
export async function listServerProjects(signal:AbortSignal):Promise<ServerProjectRow[]>{
  const result=await readServerProjectPath('',signal)
  if(!Array.isArray(result?.projects)||!result.projects.every((r:ServerProjectRow)=>r&&
      typeof r.id==='string'&&typeof r.name==='string'&&Number.isFinite(r.updated)&&Number.isInteger(r.units)))
    throw new Error('Сервер вернул неверный список проектов.')
  return result.projects
}
export async function getServerProject(id:string,signal:AbortSignal):Promise<Project>{
  const result=await readServerProjectPath('/'+encodeURIComponent(id),signal)
  if(result?.project?.id!==id)throw new Error('Сервер вернул другой проект.')
  return result.project
}
export function openCheckedServerProject(project:Project){
  const store=useStore.getState()
  const existing=store.projects.find(p=>p.id===project.id)
  if(!existing){store.openMissingServerProject(project);return}
  if(stable(existing)!==stable(project))
    throw new Error('На устройстве есть другая версия. Она не изменена. Серверный вариант можно скачать кнопкой JSON.')
  store.open(existing.id)
}

async function writeProject(project:Project,revision?:number,returnConflict=false){
  const copy=revision===undefined
  const body=await encodeWorkspaceSave({project,revision})
  const controller=new AbortController()
  const timer=window.setTimeout(()=>controller.abort(),25000)
  try{
    const response=await fetch(endpoint+'/projects'+(copy?'':'/'+encodeURIComponent(project.id)),{
      method:copy?'POST':'PUT',credentials:'same-origin',cache:'no-store',signal:controller.signal,
      headers:{'Content-Type':body.type,'X-Boiler-Room-Studio':'1'},body})
    if(response.status===409&&returnConflict)return null
    if(response.status===409)throw new Error('В это время серверная версия изменилась или копия уже была создана. Проверьте список проектов.')
    if(!response.ok)throw new Error(syncHttpDetail(response.status))
    const result=await response.json()
    if(result?.projectId!==project.id||!Number.isSafeInteger(result?.revision)||result.revision<1||
      revision!==undefined&&result.revision!==revision+1)throw new Error('Сервер не подтвердил запись выбранного проекта.')
    return result.revision as number
  }finally{clearTimeout(timer)}
}
function preserveBoth(server:Archive,device:Archive):Archive{
  const copyIds=new Map<string,string>()
  const existing=new Map(server.projects.map(p=>[p.id,p]))
  const projects=[...server.projects]
  for(const candidate of device.projects){
    const same=existing.get(candidate.id)
    if(!same){projects.push(candidate);continue}
    if(stable(same)===stable(candidate))continue
    const id=uid()
    copyIds.set(candidate.id,id)
    projects.push({...candidate,id,name:candidate.name.slice(0,970)+' · локальная копия'})
  }
  function extend<T extends {id:string}>(remote:T[],items:T[]){
    const known=new Map(remote.map(row=>[row.id,row]))
    return [...remote,...items.flatMap(item=>{
      const prior=known.get(item.id)
      return !prior?[item]:stable(prior)===stable(item)?[]:[{...item,id:uid()}]
    })]
  }
  const versions=device.versions.map(version=>{
    const id=copyIds.get(version.projectId)
    return id?{...version,id:uid(),projectId:id,project:{...version.project,id}}:version
  })
  return {...server,projects,active:server.active??device.active,
    library:extend(server.library,device.library),versions:extend(server.versions,versions),
    templates:extend(server.templates,device.templates),
    installerProfiles:extend(server.installerProfiles??[],device.installerProfiles??[])}
}
async function request(method:'GET'|'PUT',body?:{revision:number;archive:Archive},since?:number){
  const controller=new AbortController()
  const timer=window.setTimeout(()=>controller.abort(),25000)
  try{
    const url=since===undefined?endpoint:endpoint+'?revision='+since
    const encoded=body?await encodeWorkspaceSave(body):undefined
    const res=await fetch(url,{method,credentials:'same-origin',cache:'no-store',
      headers:encoded?{'Content-Type':encoded.type,'X-Boiler-Room-Studio':'1'}:undefined,
      body:encoded,signal:controller.signal})
    if(method==='PUT'&&res.status===409)return null
    if(!res.ok)throw new Error(syncHttpDetail(res.status))
    const value=await res.json().catch(()=>{throw new Error('Сервер вернул не JSON. Проверьте вход в кабинет владельца.')})
    return parseSyncReply(value,method,body?.revision??since) as ServerArchive
  }catch(error){
    if(controller.signal.aborted)throw new Error('Сервер не ответил за 25 секунд. Повторите синхронизацию.')
    if(error instanceof TypeError)throw new Error('Нет ответа от сервера. Проверьте соединение и повторите синхронизацию.')
    throw error
  }finally{clearTimeout(timer)}
}

function startSync(report:(status:SyncStatus)=>void){
  let marker:Marker|undefined,loaded=false,inFlight=false,stopped=false,again=false,paused=false
  let timer:number|undefined
  const acknowledge=async(revision:number,signature:string,archive:Archive,scopedBaseline=true)=>{
    const next:Marker={revision,fingerprint:signature,projects:await projectMarks(archive.projects),
      metadata:scopedBaseline?await metadataMark(archive):undefined}
    await writeStudioSetting(markerKey,next)
    marker=next
  }
  const conflict=async(archive:Archive)=>{
    await writeStudioSetting(conflictKey,{at:Date.now(),archive} satisfies Conflict)
    paused=true
    report({label:'Конфликт версий',kind:'conflict',detail:'Локальные правки сохранены. Можно отправить только текущий проект, не объединяя архив.'})
  }
  const schedule=(delay=650)=>{
    clearTimeout(timer)
    if(!stopped)timer=window.setTimeout(()=>void flush(),delay)
  }
  async function flush(){
    if(stopped||!useStore.getState().ready||paused)return
    if(inFlight){again=true;return}
    if(!navigator.onLine){report({label:'Без соединения · локально',kind:'offline'});return}
    inFlight=true
    try{
      if(!loaded){marker=await readStudioSetting<Marker>(markerKey);loaded=true}
      const remote=await request('GET',undefined,marker?.revision)
      if(!remote)throw new Error('Сервер вернул неизвестную версию')
      if(stopped)return
      const device=capture(), signature=await fingerprint(device)
      if(remote.archive&&remote.revision!==marker?.revision){
        const remoteSignature=await fingerprint(remote.archive)
        if(remoteSignature===signature){
          await acknowledge(remote.revision,signature,device)
          paused=false
          report({label:'Сохранено на сервере',kind:'synced'})
          return
        }
        const unchanged=marker?.fingerprint===signature
        const freshDemo=!marker&&device.projects.length===1&&device.projects[0].id===useStore.getState().initialDemoId&&
          !device.versions.length&&!device.library.length&&!device.templates.length&&!device.installerProfiles?.length
        const localProjects=new Map(device.projects.map(p=>[p.id,p]))
        const overlaps=remote.archive.projects.some(p=>localProjects.has(p.id)&&stable(p)!==stable(localProjects.get(p.id)))
        if(!unchanged&&(marker||overlaps)){await conflict(device);return}
        // Adopt only if the workspace did not change while checking the response.
        const current=capture()
        if(stable(current)!==stable(device)){again=true;return}
        const combined=unchanged
          ? {...remote.archive,projects:[...remote.archive.projects,...device.projects.filter(p=>!remote.archive!.projects.some(q=>q.id===p.id))]}
          : preserveBoth(remote.archive,device)
        report({label:'Синхронизация…',kind:'sending'})
        const saving=useStore.getState().saveRemoteArchive(combined)
        // The freshly seeded local demo is kept, without writing a server revision just for opening another device.
        const baseline=freshDemo||unchanged?capture():null
        await saving
        await acknowledge(remote.revision,baseline?await fingerprint(baseline):remoteSignature,baseline??remote.archive,!baseline)
        paused=false
        again=true
        return
      }
      if(marker&&remote.revision===marker.revision&&signature===marker.fingerprint){
        paused=false
        report({label:'Сохранено на сервере',kind:'synced'})
        return
      }
      if(marker&&remote.revision===0){await conflict(device);return}
      report({label:'Сохранение на сервере…',kind:'sending'})
      if(marker&&remote.revision===marker.revision&&remote.revision>0&&marker.metadata){
        const metadata=await metadataMark(device)
        if(marker.metadata===metadata){
          const marks=await projectMarks(device.projects)
          const changedId=singleEditedProject(marker.projects,marks,marker.metadata,metadata)
          const changed=changedId&&device.projects.find(p=>p.id===changedId)
          if(changed){
            const saved=await writeProject(changed,remote.revision,true)
            if(saved===null){await conflict(capture());return}
            await acknowledge(saved,signature,device)
            paused=false
            report({label:'Сохранено на сервере',kind:'synced'})
            return
          }
        }
      }
      const accepted=await request('PUT',{revision:remote.revision,archive:device})
      if(!accepted){await conflict(capture());return}
      await acknowledge(accepted.revision,signature,device)
      paused=false
      report({label:'Сохранено на сервере',kind:'synced'})
    }catch(error){
      if(!stopped)report(navigator.onLine?{label:'Ошибка синхронизации',kind:'error',detail:error instanceof Error?error.message:undefined}:
        {label:'Без соединения · локально',kind:'offline'})
    }finally{
      inFlight=false
      if(again){again=false;schedule()}
    }
  }
  const changed=()=>{
    if(!paused)report(navigator.onLine?{label:'Ожидает синхронизации',kind:'local'}:{label:'Без соединения · локально',kind:'offline'})
    schedule()
  }
  const refocus=()=>schedule(0)
  const offline=()=>report({label:'Без соединения · локально',kind:'offline'})
  const hide=()=>{if(document.visibilityState==='hidden')void flush()}
  const unsubscribe=useStore.subscribe((a,b)=>{
    if(a.ready!==b.ready||a.projects!==b.projects||a.library!==b.library||a.templates!==b.templates||
      a.versions!==b.versions||a.installerProfiles!==b.installerProfiles||a.active!==b.active)changed()
  })
  window.addEventListener('online',refocus)
  window.addEventListener('offline',offline)
  window.addEventListener('focus',refocus)
  window.addEventListener('boiler-room-camera',changed)
  document.addEventListener('visibilitychange',hide)
  const poll=window.setInterval(()=>{if(!document.hidden)refocus()},30000)
  schedule(0)
  async function saveOne(action:'copy'|'current',copy?:Project){
    if(inFlight||!paused)throw new Error('Дождитесь проверки синхронизации.')
    inFlight=true
    try{
      const device=capture()
      const current=device.projects.find(p=>p.id===device.active)
      if(!current)throw new Error('Не выбран проект.')
      await writeStudioSetting(conflictKey,{at:Date.now(),archive:device} satisfies Conflict)
      if(action==='copy'){
        if(!copy)throw new Error('Не подготовлена копия.')
        await writeProject(copy)
        return
      }
      const remote=await request('GET')
      const server=remote?.archive?.projects.find(p=>p.id===current.id)
      if(!remote?.archive)throw new Error('Серверный архив недоступен. Локальная версия сохранена.')
      if(!server){
        if(!marker?.projects||new Map(marker.projects).has(current.id))
          throw new Error('Нельзя подтвердить, что этого проекта раньше не было на сервере. Сохраните копию.')
        await writeProject(current)
        return
      }
      const currentHash=await hashValue(current),serverHash=await hashValue(server)
      if(currentHash===serverHash)return
      if(new Map(marker?.projects??[]).get(current.id)!==serverHash)
        throw new Error('На сервере есть другая версия именно этого проекта или нельзя подтвердить исходную. Сохраните копию.')
      await writeProject(current,remote.revision)
      if(marker){
        const projects=new Map(marker.projects)
        projects.set(current.id,currentHash)
        const next:Marker={...marker,projects:[...projects]}
        await writeStudioSetting(markerKey,next)
        marker=next
      }
    }finally{inFlight=false}
  }
  return {
    saveOne,
    retry:()=>schedule(0),
    stop:()=>{
      stopped=true;clearTimeout(timer);clearInterval(poll);unsubscribe()
      window.removeEventListener('online',refocus)
      window.removeEventListener('offline',offline)
      window.removeEventListener('focus',refocus)
      window.removeEventListener('boiler-room-camera',changed)
      document.removeEventListener('visibilitychange',hide)
    }
  }
}
export function useServerSync(){
  const [status,setStatus]=useState(local)
  const [retry,setRetry]=useState<{saveOne:(action:'copy'|'current',copy?:Project)=>Promise<void>;retry:()=>void}>()
  useEffect(()=>{
    if(!hostedStudio)return
    const sync=startSync(setStatus)
    setRetry(sync)
    return sync.stop
  },[])
  return {...status,saveOne:retry?.saveOne,retry:retry?.retry}
}
