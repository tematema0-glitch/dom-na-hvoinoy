import type { HeatSettings } from './house'
import { lengthLimit, type Trace } from './floorHeat'

export type SpoolOptions={remainder:number;mergeRooms:boolean}
export const defaultSpoolOptions:SpoolOptions={remainder:1,mergeRooms:false}

export function spoolWindow(s:HeatSettings,remainder:number){
  const allowance=Math.min(s.spool,Math.max(0,Number.isFinite(remainder)?remainder:1))
  const minimum=Math.max(0,s.spool-allowance-s.reserve)*1000
  const limit=lengthLimit(s)
  return {minimum,limit,possible:s.reserve<s.spool&&minimum<=limit+1e-5,
    consumptionMin:s.spool-allowance,consumptionMax:s.spool}
}

export type SpoolScore={full:number;remaining:number;unverified:number;deficit:number;leads:number}
export type SpoolReport=SpoolScore&{level:string;examined:number;merged:number}

export function spoolScore(rows:{settings:HeatSettings;trace:Trace;verified:boolean}[],remainder:number):SpoolScore{
  const score:SpoolScore={full:0,remaining:0,unverified:0,deficit:0,leads:0}
  for(const {settings,trace,verified} of rows){
    if(!verified||!trace.feed||!trace.back){score.unverified++;continue}
    const w=spoolWindow(settings,remainder)
    if(trace.total>=w.minimum-1e-5&&trace.total<=w.limit+1e-5)score.full++
    else score.remaining++
    score.deficit+=Math.max(0,(w.minimum-trace.total)/1000)
    score.leads+=(trace.feed+trace.back)/1000
  }
  return score
}

export const compareSpool=(a:SpoolScore,b:SpoolScore)=>b.full-a.full||a.remaining-b.remaining||
  a.unverified-b.unverified||a.deficit-b.deficit||a.leads-b.leads
