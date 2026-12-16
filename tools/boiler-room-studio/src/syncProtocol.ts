import { gzipSync } from 'fflate'

const compressAboveBytes = 1024 * 1024
export async function encodeWorkspaceSave(value:unknown){
  const json=JSON.stringify(value)
  const blob=new Blob([json],{type:'application/json'})
  if(blob.size<compressAboveBytes)return blob
  // Materialize the gzip so fetch can send it with a known length, including
  // in browsers which do not support streaming request bodies.
  if(typeof CompressionStream==='function'){
    try{
      const data=await new Response(blob.stream().pipeThrough(new CompressionStream('gzip'))).blob()
      return new Blob([data],{type:'application/gzip'})
    }catch{/* Fall back to the already bundled compressor. */}
  }
  const bytes=new Uint8Array(gzipSync(new Uint8Array(await blob.arrayBuffer()),{level:3}))
  return new Blob([bytes],{type:'application/gzip'})
}

const maxRevision=2147483647
const isObject=(value:unknown):value is Record<string,unknown>=>value!==null&&typeof value==='object'&&!Array.isArray(value)

export function syncHttpDetail(status:number){
  const detail:Record<number,string>={
    400:'Сервер отклонил формат архива или номер версии.',
    401:'Откройте кабинет владельца в другой вкладке и войдите повторно.',
    403:'Сервер не разрешил запись с этого адреса. Откройте редактор из кабинета владельца.',
    413:'Архив превышает допустимый размер запроса. Скачайте резервную копию.',
    415:'Сервер не принял формат запроса.',
    429:'Слишком много запросов. Повторите немного позже.',
    502:'Хостинг не смог связаться с приложением.',
    503:'Серверное хранилище временно недоступно.',
    504:'Хостинг не дождался ответа приложения.'
  }
  return (detail[status]??'Сервер не завершил синхронизацию.')+' (HTTP '+status+')'
}

export function parseSyncReply(value:unknown,method:'GET'|'PUT',expectedRevision?:number){
  if(!isObject(value)||typeof value.revision!=='number'||!Number.isInteger(value.revision)||
    value.revision<0||value.revision>maxRevision)throw new Error('Сервер вернул некорректный номер версии.')
  const revision=value.revision
  if(method==='PUT'){
    if(expectedRevision===undefined||revision!==expectedRevision+1)
      throw new Error('Сервер не подтвердил ожидаемую версию.')
    return {revision,archive:null}
  }
  const archive=value.archive
  if(revision===0?archive!==null:archive===null?revision!==expectedRevision:!isObject(archive))
    throw new Error('Сервер не вернул ожидаемый архив.')
  return {revision,archive}
}


// Scope routine edits only when the acknowledged server workspace had exactly
// these projects and the archive metadata (including version history) is unchanged.
export function singleEditedProject(
  baseline:readonly [string,string][]|undefined,
  current:readonly [string,string][],
  baselineMetadata:string|undefined,
  metadata:string
):string|null{
  if(!baseline||!baselineMetadata||baselineMetadata!==metadata||baseline.length!==current.length)return null
  const byId=new Map(baseline)
  let changed:string|null=null
  for(const [id,hash] of current){
    if(!byId.has(id))return null
    if(byId.get(id)===hash)continue
    if(changed!==null)return null
    changed=id
  }
  return changed
}
