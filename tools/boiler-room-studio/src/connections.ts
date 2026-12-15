import { type Pipe, type Port, type Project, pressSystem } from './model'

export const connectionTypes = [
  'Пресс', 'Резьба внутренняя', 'Резьба наружная', 'Накидная гайка', 'Американка', 'Фланец',
  'Сварка', 'Компрессия', 'Аксиальное', 'Пайка', 'Евроконус', 'Быстроразъёмное',
  'Раструб', 'Подключение насоса', 'Произвольное', 'Свободный',
]
type PortMatch = {
  status:'direct'|'adapter'|'unknown'|'blocked'
  kind?:'thread'|'union'|'reducer'
  reason:string
}

export const standardPress = (pipe:Pipe) => pipe.material === 'Нержавеющая сталь' && pipe.joint === 'Пресс'
const generic = (s?:string) => (s ?? '').toLowerCase().trim().replace(/ё/g, 'е')
export function threadForm(pin:Port){
  return /^\s*(Rp|Rc|R|G)(?=\s|\d|$)/i.exec(pin.threadStandard??pin.thread??'')?.[1].toLowerCase()
}
export function threadNominal(pin:Port) {
  const size = pin.thread?.trim()
  if (!size) return
  const side = generic(pin.type)
  const type = side.includes('внутр') ? 'резьба наружная' : side.includes('наруж') ? 'резьба внутренняя' : side
  const form=threadForm(pin)
  const rawSize=size.replace(/^\s*(Rp|Rc|R|G)(?=\s|\d)\s*/i,'')
  // Where both ISO 7 female alternatives exist, keep Rp as the default search
  // label. Stock adapters without seal/thread evidence cannot satisfy it.
  const mate=form==='r'?'Rp':form==='rp'||form==='rc'?'R':form==='g'?'G':pin.threadStandard?.trim()
  return [type,mate,rawSize].filter(Boolean).join(' ')
}

const services=new Set(['supply','return','cold','hot','gas','circ','drain','sewer'])

/** A multifunction unit can connect distinct circuits. Its other ports don't
 * establish the layer for a port with an explicit service. */
export function portRouteLayer(p:Project,unit:string,pin:Port,fallback:string):string|undefined{
  const open=(id:string|undefined)=>p.layers.find(l=>l.id===id&&!l.locked)?.id
  if(pin.service&&(services.has(pin.service)||p.layers.some(l=>l.id===pin.service)))return open(pin.service)
  const joined=p.pipes.find(l=>(l.start?.unit===unit||l.end?.unit===unit)&&open(l.layer))
  return joined?.layer??open(fallback)??p.layers.find(l=>!l.locked)?.id
}

export function flowFromStartPort(pin:Port):Pipe['flow']{
  return pin.flow==='in'?'reverse':pin.flow==='out'?'forward':undefined
}

export function draftPortMatch(p:Project,pipe:Pipe,unit:string,pin:Port,diameter:number):PortMatch{
  if(pipe.sketch||pipe.points.length)return portMatch(pipe,pin,diameter)
  const layer=portRouteLayer(p,unit,pin,pipe.layer)
  return layer?portMatch({...pipe,layer},pin,diameter):
    {status:'blocked',reason:'Разблокируйте или добавьте слой назначения патрубка.'}
}

export function portMatch(pipe:Pipe, pin:Port, diameter:number):PortMatch {
  if(pin.function==='service')return {status:'blocked',reason:'Сервисное отверстие не предназначено для подключения трубы'}
  if(pipe.sketch)return {status:'direct',reason:'Эскизная привязка без проверки совместимости'}
  if (pin.status === 'unused' || pin.status === 'reserve') {
    return {status:'blocked', reason:'Сделайте патрубок рабочим перед подключением'}
  }
  if (!(pin.diameter > 0) || !(diameter > 0)) return {status:'blocked', reason:'Задайте наружные диаметры обоих соединений'}
  const type = generic(pin.type)
  const joint = generic(pipe.joint)
  const series = pin.connectionSystem || pin.system
  if (pin.service && services.has(pin.service) && pin.service !== pipe.layer) {
    return {status:'blocked', reason:'Назначение патрубка отличается от системы трассы. Проверьте слой и назначение'}
  }
  if (type.includes('резь')) {
    if (joint.includes('резь') && type === joint) return {status:'blocked',reason:'Обе резьбы одного исполнения. Нужна муфта или ниппель'}
    const form=threadForm(pin)
    if(form==='r'&&type.includes('внутр')||(form==='rp'||form==='rc')&&type.includes('наруж')){
      return {status:'blocked',reason:'R обозначает наружную, а Rp и Rc — внутреннюю резьбу. Уточните исполнение патрубка'}
    }
    if(pin.seal==='flat')return {status:'adapter',kind:'union',reason:'Требуется ответная накидная гайка с плоским уплотнением и проверенной монтажной длиной'}
    return {status:'adapter',kind:'thread',reason:threadNominal(pin) ?? 'Уточните тип и размер ответной резьбы'}
  }
  if (/американ|гайк|разъем|евроконус|подключение насоса/.test(type)) {
    return {status:'adapter',kind:'union',reason:'Требуется ответная часть соединения «'+pin.type+'»'}
  }
  if (!type || type === 'произвольное' || type === 'свободный') {
    return {status:'unknown',reason:'Задайте тип патрубка и размеры ответной части'}
  }
  if (type !== joint) return {status:'blocked',reason:'Соединения «'+pin.type+'» и «'+pipe.joint+'» требуют отдельного переходника'}
  if (series && series !== pressSystem(pipe)) return {status:'blocked',reason:'Разные серии соединений. Проверьте технический паспорт переходника'}
  if (diameter !== pin.diameter) return {status:'adapter',kind:'reducer',reason:'Нужен переход между диаметрами'}
  if (['пресс','аксиальное','компрессия','фланец'].includes(joint) && !series) {
    return {status:'unknown',reason:'Совпадают диаметры. Уточните серию соединения и ответную часть'}
  }
  if (joint === 'фланец' && (!pin.dn || !pipe.dn || pin.dn !== pipe.dn)) {
    return {status:'blocked',reason:'Проверьте DN и исполнение обоих фланцев'}
  }
  return {status:'direct',reason:'Согласованы тип соединения и наружный диаметр'}
}
