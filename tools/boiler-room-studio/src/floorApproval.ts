import { type House, circuitInRoom } from './house'
import { houseChecks } from './floorHeat'
import { measureCoverage } from './floorCoverage'
import { checkHeatSettings } from './floorRules'
import { knowledgeRevision } from './floorKnowledge'
import { fmt } from './model'

export const draftMark='Черновик. Не для монтажа'
export type ReviewIssue={scope:string;id:string;message:string;critical:boolean}
const cached=new WeakMap<House,ReviewIssue[]>()
const eligible=(h:House)=>h.levels.flatMap(level=>level.rooms.filter(r=>r.heated!==false).map(room=>({level,room})))

export function floorReview(h:House){
  const stored=cached.get(h)
  if(stored)return stored
  const result:ReviewIssue[]=[],checked=houseChecks(h),rooms=eligible(h)
  const bad=new Set<string>()
  if(!h.circuits.length)result.push({id:'no-circuits',scope:'Проект',message:'Нет построенных контуров.',critical:true})
  for(const c of h.circuits.filter(c=>!h.levels.some(l=>l.id===c.level))){
    result.push({id:'missing-level',scope:c.name,message:'Этаж контура не найден.',critical:true})
  }
  for(const row of checked){
    for(const warning of row.issues){
      const critical=warning.blocking||warning.code==='unassigned'||warning.code==='joint'
      result.push({scope:row.c.name,id:warning.code,message:warning.message,critical})
      if(critical)bad.add(row.c.id)
    }
  }
  for(const {level,room} of rooms){
    const allocated=h.circuits.filter(c=>circuitInRoom(c,room.id)&&c.level===level.id)
    for(const warning of checkHeatSettings(room.heat)){
      result.push({scope:room.name,id:warning.id,message:warning.message,critical:warning.severity==='block'})
    }
    // A changed room prescription invalidates circuit evidence even when
    // the stored route still meets its original settings.
    for(const c of allocated){
      const s=room.heat,old=c.settings
      const different=['diameter','tubeWall','material','product','bendMethod','radius','height','inner','outer','gost70834'] as const
      if(different.some(key=>s[key]!==old[key])){
        result.push({scope:c.name,id:'settings-changed',message:'Труба построена с другими параметрами. Перепроверьте контур после правки проекта.',critical:true})
        bad.add(c.id)
      }
      const currentLimit=Math.min(s.target,s.spool-s.reserve)*1000
      if(checked.some(row=>row.c.id===c.id&&row.trace.total>currentLimit+.01)){
        result.push({scope:c.name,id:'new-length-limit',message:'Полная длина превышает актуальный предел комнаты.',critical:true})
        bad.add(c.id)
      }
    }
    const valid=allocated.filter(c=>!bad.has(c.id))
    const coverage=measureCoverage(level,room,valid,h.collectors,false)
    if(coverage.checked&&coverage.missed){
      result.push({scope:room.name,id:'coverage',message:'Без проверенной укладки '+fmt(coverage.uncovered)+' м² доступной площади.',critical:true})
    }
  }
  cached.set(h,result)
  return result
}

export function floorSignature(h:House){
  const prepared=h.levels.map(({id,name,elevation,outline,rooms,lines,passages,wall,finish})=>({id,name,elevation,outline,rooms,lines,passages,wall,finish}))
  const payload=JSON.stringify([knowledgeRevision,prepared,h.collectors,h.circuits])
  let a=2166136261,b=5381
  for(let i=0;i<payload.length;i++){
    const code=payload.charCodeAt(i)
    a=Math.imul(a^code,16777619)
    b=Math.imul(b,33)^code
  }
  return (a>>>0).toString(36)+'-'+(b>>>0).toString(36)+'-'+payload.length.toString(36)
}

export function floorApproved(h:House|undefined){
  return !!h?.floorApproval&&h.floorApproval.signature===floorSignature(h)&&!floorReview(h).some(r=>r.critical)
}
export function approveFloor(h:House,at:number){
  if(floorReview(h).some(r=>r.critical))return false
  h.floorApproval={signature:floorSignature(h),at}
  return true
}
