import type { Circuit, Collector, HouseLevel } from './house'
import { circuitTrace, type Trace } from './floorHeat'
import { fmt } from './model'

export type BalanceScope='room'|'group'|'collector'|'level'|'house'
export type BalanceOptions={scope:BalanceScope; tolerance:number; target?:number}
export const balanceScopes:Record<BalanceScope,string>={room:'В каждой комнате',group:'В выбранных комнатах',collector:'На выбранном коллекторе',level:'На всём этаже',house:'Во всём доме'}
export type BalanceGroup={
  label:string; circuits:number; measured:number; min?:number; max?:number; difference?:number;
  target?:number; tolerance:number; deviation?:number; reached:boolean; missing:string[];
}
type Entry={c:Circuit;level:HouseLevel;trace:Trace;verified:boolean}
const mean=(x:number[])=>x.reduce((a,b)=>a+b,0)/x.length
const spread=(x:number[])=>x.length?Math.max(...x)-Math.min(...x):0

function summary(label:string,rows:Entry[],options:BalanceOptions):BalanceGroup{
  const known=rows.filter(r=>r.verified).map(r=>r.trace.total/1000),missing=rows.filter(r=>!r.verified).map(r=>r.c.name)
  const target=options.target??(known.length?mean(known):undefined),difference=known.length?spread(known):undefined
  const deviation=target!==undefined&&known.length?Math.max(...known.map(v=>Math.abs(v-target))):undefined
  const reached=known.length>0&&!missing.length&&difference!<=options.tolerance+.000001&&
    (options.target===undefined||deviation!<=options.tolerance+.000001)
  return {label,circuits:rows.length,measured:known.length,min:known.length?Math.min(...known):undefined,
    max:known.length?Math.max(...known):undefined,difference,target,tolerance:options.tolerance,deviation,reached,missing}
}

export function balanceReport(levels:HouseLevel[],circuits:Circuit[],collectors:Collector[],options:BalanceOptions,collectorId?:string,verified?:(c:Circuit)=>boolean){
  const byLevel=new Map(levels.map(l=>[l.id,l])),byCollector=new Map(collectors.map(c=>[c.id,c]))
  const groups=new Map<string,{label:string;rows:Entry[]}>()
  for(const c of circuits){
    const l=byLevel.get(c.level),col=c.collector&&byCollector.get(c.collector)||undefined
    if(!l||options.scope==='collector'&&c.collector!==collectorId)continue
    const trace=circuitTrace(c,l,col),valid=!!col&&trace.feed>0&&trace.back>0&&!trace.errors.length&&(verified?.(c)??true)
    const key=options.scope==='room'?l.id+'/'+c.room:options.scope==='level'?l.id:options.scope
    let group=groups.get(key)
    if(!group){
      const label=options.scope==='room'?l.rooms.find(r=>r.id===c.room)?.name??l.name:
        options.scope==='level'?l.name:options.scope==='collector'?col?.name??'Коллектор':balanceScopes[options.scope]
      group={label,rows:[]};groups.set(key,group)
    }
    group.rows.push({c,level:l,trace,verified:valid})
  }
  if(!groups.size)return [summary(balanceScopes[options.scope],[],options)]
  return [...groups.values()].map(g=>summary(g.label,g.rows,options))
}

export function balanceCost(traces:Trace[],balance:BalanceOptions,neighbours:number[]=[]){
  const lengths=[...traces.map(t=>t.total/1000),...neighbours]
  if(!lengths.length)return 0
  const ideal=balance.target??mean(lengths),difference=spread(lengths)
  const error=lengths.reduce((n,m)=>n+Math.abs(m-ideal),0)/lengths.length
  return 2.8*difference+5*Math.max(0,difference-balance.tolerance)+error*4
}
export function explainBalance(r:BalanceGroup){
  if(r.missing.length||!r.measured)return 'Полная длина подтверждена у '+r.measured+' из '+r.circuits+' контуров. Для выравнивания нужны обе подводки.'
  if(r.measured===1)return 'Один контур · полная длина '+fmt(r.min!)+' м'+(r.reached?'':'. Отклонение от цели '+fmt(r.deviation!)+' м')+'.'
  const line='Разница '+fmt(r.difference!)+' м при допуске '+fmt(r.tolerance)+' м. Цель '+fmt(r.target!)+' м, наибольшее отклонение '+fmt(r.deviation!)+' м.'
  return r.reached?line+' Допуск выдержан.':line+' Представлен лучший проверенный вариант по заданным ограничениям.'
}
