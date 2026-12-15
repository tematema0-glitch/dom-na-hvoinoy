import {type Evidence,type Port} from './model'

export const positionGrade=(pin:Port):Evidence['grade']=>pin.evidence?.position?.grade??'Unknown'
export const isMeasuredGrade=(grade:Evidence['grade'])=>grade==='A'||grade==='B'
export function requiresPortSurvey(pin:Port){
  if(pin.status==='reserve'||pin.status==='unused'||pin.function==='service')return true
  return !isMeasuredGrade(positionGrade(pin))||
    !!pin.evidence?.direction&&!isMeasuredGrade(pin.evidence.direction.grade)
}
export function portUsage(pin:Port){
  const purpose=pin.function==='service'?'Сервис':'Труба'
  return [purpose,...(pin.status==='reserve'?['Резерв']:pin.status==='unused'?['Не используется']:[])]
}

export function portThread(pin:Port){
  const thread=pin.thread?.trim(),standard=pin.threadStandard?.trim()
  if(!thread)return standard||''
  if(/^(?:G|R[pc]?|NPT|BSP[PT]?|M)(?=\s|\d)/i.test(thread))return thread
  return [standard,thread].filter(Boolean).join(' ')
}
export function portConnectionLines(pin:Port){
  const thread=portThread(pin)
  const type=pin.type?.trim()||'Тип не задан'
  const formKnown=!!pin.threadStandard?.trim()||/^(?:G|R[pc]?|NPT|BSP[PT]?|M)(?=\s|\d)/i.test(thread)
  const form=/резьб/i.test(type)||!!pin.thread
  return [
    [type,thread].filter(Boolean).join(' · '),
    pin.seal==='flat'?'Плоское уплотнение':'',
    form&&!formKnown?'Стандарт не указан':''
  ].filter(Boolean)
}
