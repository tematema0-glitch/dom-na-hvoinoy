import { useState, useEffect } from 'react'
import { backupArchive, readStudioSetting, useStore, writeStudioSetting, type Archive } from './storage'
import { uid } from './model'
import { encodeWorkspaceSave, parseSyncReply, syncHttpDetail } from './syncProtocol'

export const hostedStudio = import.meta.env.VITE_BRS_SERVER_SYNC === 'true'
const root = '/admin/boiler-room-studio/'
const endpoint = root+'api/workspace'
const markerKey = 'boiler-cad-server-revision'
const conflictKey = 'boiler-cad-server-conflict'
type Marker = {revision:number; fingerprint:string}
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
  const bytes=new TextEncoder().encode(stable(canonical))
  const hash=await crypto.subtle.digest('SHA-256',bytes)
  return Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('')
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
  const acknowledge=async(revision:number,signature:string)=>{
    const next={revision,fingerprint:signature}
    await writeStudioSetting(markerKey,next)
    marker=next
  }
  const conflict=async(archive:Archive)=>{
    await writeStudioSetting(conflictKey,{at:Date.now(),archive} satisfies Conflict)
    paused=true
    report({label:'Конфликт версий',kind:'conflict',detail:'Локальный архив сохранён. Объединение оставит обе копии изменённых проектов.'})
  }
  const schedule=(delay=650)=>{
    clearTimeout(timer)
    if(!stopped)timer=window.setTimeout(()=>void flush(),delay)
  }
  async function flush(merge=false){
    if(stopped||!useStore.getState().ready||paused&&!merge)return
    if(inFlight){again=true;return}
    if(!navigator.onLine){report({label:'Без соединения · локально',kind:'offline'});return}
    inFlight=true
    try{
      if(!loaded){marker=await readStudioSetting<Marker>(markerKey);loaded=true}
      const remote=await request('GET',undefined,merge?undefined:marker?.revision)
      if(!remote)throw new Error('Сервер вернул неизвестную версию')
      if(stopped)return
      const device=capture(), signature=await fingerprint(device)
      if(remote.archive&&remote.revision!==marker?.revision){
        const remoteSignature=await fingerprint(remote.archive)
        if(remoteSignature===signature){
          await acknowledge(remote.revision,signature)
          paused=false
          report({label:'Сохранено на сервере',kind:'synced'})
          return
        }
        const unchanged=marker?.fingerprint===signature
        const freshDemo=!marker&&device.projects.length===1&&device.projects[0].id===useStore.getState().initialDemoId&&
          !device.versions.length&&!device.library.length&&!device.templates.length&&!device.installerProfiles?.length
        const localProjects=new Map(device.projects.map(p=>[p.id,p]))
        const overlaps=remote.archive.projects.some(p=>localProjects.has(p.id)&&stable(p)!==stable(localProjects.get(p.id)))
        if(!merge&&!unchanged&&(marker||overlaps)){await conflict(device);return}
        if(merge)await writeStudioSetting(conflictKey,{at:Date.now(),archive:device} satisfies Conflict)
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
        await acknowledge(remote.revision,baseline?await fingerprint(baseline):remoteSignature)
        paused=false
        again=true
        return
      }
      if(marker&&remote.revision===marker.revision&&signature===marker.fingerprint){
        paused=false
        report({label:'Сохранено на сервере',kind:'synced'})
        return
      }
      if(marker&&remote.revision===0&&!merge){await conflict(device);return}
      report({label:'Сохранение на сервере…',kind:'sending'})
      const accepted=await request('PUT',{revision:remote.revision,archive:device})
      if(!accepted){await conflict(capture());return}
      await acknowledge(accepted.revision,signature)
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
  return {
    merge:()=>void flush(true),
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
  const [retry,setRetry]=useState<{merge:()=>void;retry:()=>void}>()
  useEffect(()=>{
    if(!hostedStudio)return
    const sync=startSync(setStatus)
    setRetry(sync)
    return sync.stop
  },[])
  return {...status,merge:retry?.merge,retry:retry?.retry}
}
