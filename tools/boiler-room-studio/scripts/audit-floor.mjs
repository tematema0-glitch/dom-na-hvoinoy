import { build } from 'esbuild'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve, join } from 'node:path'
import { spawnSync } from 'node:child_process'

const output=resolve(process.argv[2]??'/tmp/boiler-floor-audit.json')
const directory=mkdtempSync(join(tmpdir(),'boiler-audit-'))
try{
  const file=join(directory,'audit.cjs')
  await build({stdin:{resolveDir:process.cwd(),contents:`
    import { writeFileSync } from 'node:fs'
    import { houseDemo } from './src/demo3'
    import { autoLay } from './src/floorAuto'
    import { loopCheck, lengthLimit } from './src/floorHeat'
    import { floorTotals,loopRows,packCoils,verticalTravel } from './src/floorSchedule'
    import { area } from './src/house'
    import { measureCoverage } from './src/floorCoverage'
    import old from './tests/fixtures/floor-v3.json'
    import baseline from './tests/fixtures/floor-v32-demo.json'
    const house=houseDemo().house,level=house.levels[0]
    const tasks=[],summaries={}
    function add(name,level,room,all,collectors,expected,version){
      const circuits=all.filter(c=>c.room===room.id)
      const {eligible,covered,uncovered,missed,resolution}=measureCoverage(level,room,circuits,collectors,false,2.5)
      const lengths=circuits.map(c=>{
        const collector=collectors.find(q=>q.id===c.collector)
        const {trace,issues}=loopCheck(c,level,collector,all,collectors)
        return {id:c.id,name:c.name,cap:lengthLimit(c.settings),length:trace.total,body:trace.body,leads:trace.feed+trace.back,feed:trace.feed,back:trace.back,
          issueCodes:issues.map(q=>q.code),blocking:issues.some(q=>q.blocking)}
      })
      console.log(name+' · '+area(room.outline)/1e6+' м² общего пола · '+covered.toFixed(4)+' / '+eligible.toFixed(4)+' м² · '+missed+' пробелов')
      tasks.push({name,version,expected,room,level,circuits,collectors,lengths,usable:eligible,covered,uncovered,resolution})
    }
    const kitchen=old.level.rooms.find(r=>r.id==='kitchen'),hall=old.level.rooms.find(r=>r.id==='hall')
    add('Кухня 3.0, старый контур',old.level,kitchen,old.circuits,old.collectors,false)
    for(const room of [kitchen,hall]){
      const recheck=autoLay(old.level,room)
      if(!recheck.complete)throw Error(recheck.messages.join(' '))
      add(room.name+' · исходный план',old.level,room,recheck.circuits,[],true)
    }
    for(const [version,model] of [['3.2',baseline],['3.3',house]]){
      for(const floor of model.levels)for(const room of floor.rooms)add(room.name+' · демо '+version,floor,room,model.circuits,model.collectors,true,version)
      const rows=loopRows(model),t=floorTotals(rows)
      const coils=p=>({count:p.coils.length,purchased:p.purchased,left:p.left,usage:p.usage,excluded:p.excluded.length,estimated:p.estimated})
      summaries[version]={...Object.fromEntries(['count','body','feed','back','total','linked','complete'].map(k=>[k,t[k]])),
        short:rows.filter(r=>r.trace.body<10000).length,shortTotal:rows.filter(r=>r.trace.total<10000).length,
        blocking:rows.filter(r=>r.issues.some(i=>i.blocking)).length,warnings:rows.flatMap(r=>r.issues.map(i=>i.code)).reduce((a,c)=>(a[c]=(a[c]??0)+1,a),{}),
        confirmed:coils(packCoils(rows)),preliminary:coils(packCoils(rows,true)),
        rows:rows.map(r=>({name:r.c.name,room:r.room.name,pattern:r.c.settings.pattern,step:r.c.settings.step,radius:r.c.settings.radius,body:r.trace.body,
          feed:r.trace.feed,back:r.trace.back,vertical:verticalTravel(r),total:r.trace.total,collector:r.collector?.name,way:r.c.way,issues:r.issues.map(q=>q.code)}))}
    }
    writeFileSync(process.argv[2],JSON.stringify({tasks,summaries}))
  `},outfile:file,bundle:true,platform:'node',format:'cjs'})
  const check=spawnSync(process.execPath,[file,output],{stdio:'inherit'})
  process.exitCode=check.status??1
}finally{rmSync(directory,{recursive:true,force:true})}
