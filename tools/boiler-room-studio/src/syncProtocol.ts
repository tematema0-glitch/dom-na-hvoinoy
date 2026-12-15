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
