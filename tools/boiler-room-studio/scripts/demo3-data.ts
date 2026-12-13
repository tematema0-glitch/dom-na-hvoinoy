import { writeFileSync } from 'node:fs'
import { calculateRoom } from '../src/floorEngine'
import { connectBody } from '../src/floorLeads'
import { measureCoverage } from '../src/floorCoverage'
import { loopCheck } from '../src/floorHeat'
import { circuitColors, type Circuit, type Collector, type House } from '../src/house'
import previous from '../tests/fixtures/floor-v31-demo.json'

const house=structuredClone(previous) as House,level=house.levels[0],kitchen=house.collectors[0]
house.circuits=[]
level.passages.push({id:'hall-body-sleeve',name:'Гильза контура коридора в шве',at:[4500,5503.32],width:70,kind:'sleeve'})
const placements:Record<string,{route:number;at:Collector['at'];angle:number;gap:number;reversed?:boolean}[]>={
  master:[{route:0,at:[11743.345,36],angle:90,gap:175},{route:1,at:[9696.655,36],angle:90,gap:175}],
  bedroom:[{route:0,at:[11826.68,6436],angle:90,gap:206},{route:1,at:[11826.68,10464],angle:270,gap:206}],
  bath:[{route:1,at:[4782.25,9164],angle:270,gap:206,reversed:true}],
  wash:[{route:0,at:[5364,9402],angle:180,gap:206}],
  hall:[{route:0,at:[11735,4836],angle:90,gap:206,reversed:true},{route:1,at:[1864,2335],angle:180,gap:206}],
  boiler:[{route:0,at:[3964,6615],angle:180,gap:206}],
  utility:[{route:0,at:[3964,9945],angle:180,gap:206,reversed:true}],
}
for(const room of level.rooms){
  room.heat={...room.heat,pattern:room.id==='kitchen'?'snake':'auto',count:0,shortLoop:10}
  const result=calculateRoom(level,room,house.circuits,house.collectors,{connection:room.id==='kitchen'?'required':'draft'})
  if(!result.complete)throw Error(room.name+' · '+result.messages.join(' | '))
  const planned=result.circuits
  for(const placement of placements[room.id]??[]){
    const draft=planned[placement.route]
    const name='К'+(house.collectors.length+1)
    const collector:Collector={...kitchen,id:'demo-32-'+room.id+'-'+placement.route,name,ways:1,spacing:50,at:placement.at,
      barGap:placement.gap,angle:placement.angle,height:425,returnHeight:332,reversed:placement.reversed}
    const saved=[...house.circuits,...planned.filter(c=>c!==draft)],collectors=[...house.collectors,collector]
    const candidates=[draft.points,[...draft.points].reverse()].flatMap(points=>
      connectBody(level,room,{...draft,points},{collector,way:1},saved,collectors))
    const linked=candidates.find(c=>!measureCoverage(level,room,[...saved,c],collectors,false,2.5).missed)
    if(!linked)throw Error(room.name+' · не удалось подключить '+name)
    planned[placement.route]=linked;house.collectors.push(collector)
  }
  const aligned=planned.filter(c=>c.collector).map(c=>c.collector)
  if(aligned.length&&new Set(aligned).size===1&&aligned.length===planned.length)room.collectorId=aligned[0]
  const cover=measureCoverage(level,room,planned,house.collectors,false,2.5)
  if(cover.missed)throw Error(room.name+' · без труб '+cover.uncovered+' м²')
  for(const c of planned){
    const number=house.circuits.length+1
    const item:Circuit={...c,id:'demo-loop-'+number,name:'ТП-'+String(number).padStart(2,'0'),color:circuitColors[(number-1)%circuitColors.length]}
    house.circuits.push(item)
  }
  console.log(room.name,planned.length+' контуров',cover.covered.toFixed(4)+' м²',
    planned.filter(c=>c.collector).length+' подкл.')
}
for(const c of house.circuits){
  const result=loopCheck(c,level,house.collectors.find(q=>q.id===c.collector),house.circuits,house.collectors)
  if(result.issues.some(i=>i.blocking))throw Error(c.name+' · '+JSON.stringify(result.issues))
}
writeFileSync('src/demo3-data.json',JSON.stringify(house)+'\n')
