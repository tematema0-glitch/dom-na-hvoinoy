import {type Evidence,type Port} from './model'

export const positionGrade=(pin:Port):Evidence['grade']=>pin.evidence?.position?.grade??'Unknown'
export const isMeasuredGrade=(grade:Evidence['grade'])=>grade==='A'||grade==='B'
export type SurveyField='position'|'direction'
export const editablePortEvidence:Evidence={grade:'D',label:'Индивидуальный ввод · источник и измерение не подтверждены'}
export const isWorkingPort=(pin:Port)=>pin.status!=='reserve'&&pin.status!=='unused'&&pin.function!=='service'
export const isInstanceSurvey=(entry?:Evidence)=>entry?.source==='instance-survey'&&entry.grade==='B'
export function canConfirmPortSurvey(pin:Port,field:SurveyField){
  const vector=field==='position'?pin.at:pin.direction
  return isWorkingPort(pin)&&!isMeasuredGrade(pin.evidence?.[field]?.grade??'Unknown')&&
    vector.every(Number.isFinite)&&(field==='position'||Math.hypot(...vector)>.001)
}
export function confirmPortSurvey(pin:Port,field:SurveyField,checked:string):Port{
  if(!canConfirmPortSurvey(pin,field))return pin
  const label=field==='position'?'XYZ торца по замеру экземпляра':'Направление по замеру экземпляра'
  return {...pin,evidence:{...pin.evidence,[field]:{grade:'B',source:'instance-survey',checked,label}}}
}
export function unconfirmInstanceSurvey(pin:Port,fields:SurveyField[]=['position','direction']):Port{
  if(!fields.some(field=>isInstanceSurvey(pin.evidence?.[field])))return pin
  const evidence={...pin.evidence}
  for(const field of fields)if(isInstanceSurvey(evidence[field]))evidence[field]=editablePortEvidence
  return {...pin,evidence}
}
export function requiresPortSurvey(pin:Port){
  if(!isWorkingPort(pin))return true
  const direction=pin.evidence?.direction
  return !isMeasuredGrade(positionGrade(pin))||
    (isInstanceSurvey(pin.evidence?.position)||!!direction)&&!isMeasuredGrade(direction?.grade??'Unknown')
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
