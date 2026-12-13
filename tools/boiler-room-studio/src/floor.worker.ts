import { type Circuit, type Collector, type HouseLevel, type HouseRoom } from './house'
import { type AutoResult } from './floorAuto'
import { planHeating, type EngineOptions, type HeatingSelection, type Stage } from './floorEngine'
import { measureCoverage, type FloorCoverage } from './floorCoverage'
import { loopCheck } from './floorHeat'

type Input={existing:Circuit[];collectors:Collector[]}
export type LayRequest=Input&({kind:'layout';selection:HeatingSelection[];options:EngineOptions;replaceIds:string[]}
  |{kind:'coverage';level:HouseLevel;rooms:HouseRoom[]})
export type LayMessage=Stage&{result?:AutoResult;coverage?:FloorCoverage[];error?:string}
self.onmessage=(event:MessageEvent<LayRequest>)=>{
  const request=event.data,{existing,collectors}=request,total=request.kind==='layout'?
    request.selection.reduce((n,s)=>n+s.rooms.length,0):request.rooms.length
  const notify=(data:LayMessage)=>self.postMessage(data)
  try{
    if(request.kind==='coverage'){
      const {level,rooms}=request
      const checked=existing.filter(c=>c.level===level.id&&!loopCheck(c,level,collectors.find(q=>q.id===c.collector),existing,collectors).issues.some(i=>i.blocking))
      const coverage=rooms.map(room=>measureCoverage(level,room,checked,collectors))
      notify({done:total,total,coverage})
    }else{
      const result=planHeating(request.selection,existing,collectors,request.options,request.replaceIds,notify)
      notify({done:total,total,result})
    }
  }catch(e){notify({done:0,total,error:e instanceof Error?e.message:String(e)})}
}
