import { type Point, uid } from './model'
import { type Circuit, type Collector, type HeatPattern, type HouseLevel, type HouseRoom, circuitColors, collectorPort, dist2, edges, patternLabels } from './house'
import { type HeatIssue, circuitTrace, lengthLimit, loopCheck, validHeating } from './floorHeat'
import { type Bounds, type FloorCoverage, floorDomain, intersectRanges, measureCoverage } from './floorCoverage'
import { type BalanceGroup } from './floorBalance'
import type { SpoolReport } from './floorSpool'

export type Leads={collector:Collector;way:number;feed?:Point[];back?:Point[]}
export type AutoRoomResult={room:string;level?:string;name:string;complete:boolean;coverage:FloorCoverage;step:number;messages:string[];lengthsVerified:boolean;decisions?:string[]}
export type AutoResult={circuits:Circuit[];rooms:AutoRoomResult[];complete:boolean;messages:string[];replaced:string[];balance?:BalanceGroup[];spools?:SpoolReport[]}
type Tile={bounds:Bounds;key:number;step:number}
type Row={l:number;r:number;z:number}
type Pattern=Exclude<HeatPattern,'mixed'|'auto'>
type Failure={issues:Map<string,HeatIssue>;shortest:number;ways:number;trials:number}
const seam=.27
const maxLoops=24
const width=({x,right}:Bounds)=>right-x
const depth=({z,back}:Bounds)=>back-z
const measure=(b:Bounds)=>width(b)*depth(b)
const mm=(n:number)=>String(Math.round(n*10)/10)
const swap=([x,z]:Point):Point=>[z,x]
function normAngle(angle:number){return ((Math.round(angle*1000)/1000)%180+180)%180}
function rotateBox(b:Bounds):Bounds{return {x:b.z,z:b.x,right:b.back,back:b.right}}

function tilesFor(domain:ReturnType<typeof floorDomain>,step:number,mergeThreshold:number):Tile[]{
  const bands:Tile[]=[]
  const stops=domain.breaks.flatMap((z,i,all)=>{
    if(!i||!domain.angular)return [z]
    const a=all[i-1],n=Math.min(220,Math.ceil((z-a)/Math.max(35,step*.58)))
    return Array.from({length:Math.max(1,n)},(_,j)=>a+(z-a)*(j+1)/Math.max(1,n))
  })
  let previous:Tile[]=[]
  for(let i=1;i<stops.length;i++){
    const z=stops[i-1],back=stops[i],span=back-z
    if(span<.003)continue
    const margin=Math.min(.003,span/3)
    const test=[domain.slice(z+margin),domain.slice((z+back)/2),domain.slice(back-margin)]
    const row:Tile[]=[]
    for(const item of test[0]){
      const common=test.slice(1).reduce((all,at)=>{
        const band=at.find(q=>q.key===item.key)
        return band?intersectRanges(all,band.ranges):[]
      },item.ranges)
      for(const [x,right] of common){
        if(right-x<1)continue
        const match=previous.find(o=>o.key===item.key&&Math.abs(o.bounds.back-z)<.01&&Math.abs(o.bounds.x-x)<=mergeThreshold&&Math.abs(o.bounds.right-right)<=mergeThreshold)
        if(match){
          match.bounds.x=Math.max(match.bounds.x,x);match.bounds.right=Math.min(match.bounds.right,right)
          match.bounds.back=back;row.push(match)
        }else{
          const next={bounds:{x,z,right,back},step:item.step,key:item.key}
          bands.push(next);row.push(next)
        }
      }
    }
    previous=row
  }
  return bands.filter(t=>measure(t.bounds)>10)
}
function spacedRows(b:Bounds,pitch:number,phase=0):Row[]{
  const h=depth(b),n=Math.min(1600,Math.max(1,Math.ceil((h-.00001)/pitch)))
  const leftover=h-(n-1)*pitch,offset=leftover/2
  // Phase can move the lane lattice as a whole while keeping both edge strips within half a pitch.
  const play=Math.min(offset-seam,(pitch-leftover)/2)
  return Array.from({length:n},(_,i)=>({l:b.x+seam,r:b.right-seam,z:b.z+offset+phase*Math.max(0,play)+i*pitch}))
}
function stripe(rows:Row[],reversed:boolean){
  return rows.flatMap(({l,r,z},i):Point[]=>Boolean(i%2)!==reversed?[[r,z],[l,z]]:[[l,z],[r,z]])
}
function doubleStripe(rows:Row[],gap:number){
  if(rows.length<2||rows.some(r=>r.r-r.l<gap+3))return undefined
  const middle=(rows[0].l+rows[0].r)/2
  const left=rows.map(r=>({...r,r:middle-gap/2}))
  const right=rows.map(r=>({...r,l:middle+gap/2}))
  const startRight=rows.length%2===0
  return [...stripe(left,startRight),...stripe(right,!startRight).reverse()]
}

export function spiralShape(b:Bounds,step:number,min:number):Point[]{
  const p:Point[]=[[b.x,b.z]]
  let {x,z,right,back}=b
  for(let i=0;i<500;i++){
    const q:Point=i%4===0?[right,z]:i%4===1?[right,back]:i%4===2?[x,back]:[x,z+2*step]
    if(dist2(q,p.at(-1)!)<min)break
    p.push(q)
    if(i%4===3){x+=2*step;z+=2*step;right-=2*step;back-=2*step}
    if(i%4===2)continue
    if(right-x<min||back-z<min)break
  }
  if(p.length<2)return []
  const normals=p.slice(1).map((b,i):Point=>{
    const a=p[i],l=dist2(a,b)
    return [-(b[1]-a[1])/l,(b[0]-a[0])/l]
  })
  const returnLine=p.map(([x,z],i):Point=>{
    const a=normals[Math.max(0,i-1)],b=normals[Math.min(i,normals.length-1)]
    const scale=step/(1+a[0]*b[0]+a[1]*b[1])
    return [x+scale*(a[0]+b[0]),z+scale*(a[1]+b[1])]
  })
  return [...p,...returnLine.reverse()]
}

function bankChunks<T>(items:T[],count:number,reverse:boolean,preferEven:boolean):T[][]{
  const base=Math.floor(items.length/count),extra=items.length%count
  const sizes=Array.from({length:count},(_,j)=>base+Number(reverse?count-j<=extra:j<extra))
  if(preferEven){
    const odd=sizes.flatMap((q,i)=>q%2?[i]:[])
    for(let j=1;j<odd.length;j+=2){
      const a=odd[j-1],b=odd[j]
      if(sizes[b]>1){sizes[a]++;sizes[b]--}
      else if(sizes[a]>1){sizes[a]--;sizes[b]++}
    }
  }
  let i=0
  return sizes.map(n=>{const bank=items.slice(i,i+n);i+=n;return bank})
}

function variants(points:Point[],b:Bounds,rich:boolean){
  if(!rich)return [points]
  const out:Point[][]=[]
  for(const flipX of [false,true])for(const flipZ of [false,true]){
    const path=points.map(([x,z]):Point=>[flipX?b.x+b.right-x:x,flipZ?b.z+b.back-z:z])
    out.push(path,[...path].reverse())
  }
  return out
}
function leadPaths(start:Point,other:Point,port:Point,radius:number,manual?:Point[]):(Point[]|undefined)[]{
  if(manual?.length)return [manual]
  const l=dist2(start,other)
  if(l<.02)return [undefined]
  const dx=(start[0]-other[0])/l,dz=(start[1]-other[1])/l
  const leadOut:Point=[start[0]+(radius+12)*dx,start[1]+(radius+12)*dz]
  const [x,z]=port
  // Straight run, aligned entry, then two orthogonal approach variants.
  const paths=[undefined,[leadOut],[[leadOut[0],z] as Point,leadOut],[[x,leadOut[1]] as Point,leadOut]]
  return paths.map(path=>path?.filter((p,i)=>dist2(p,i?path[i-1]:port)>.05&&dist2(p,start)>.05))
}
function chooseWay(lead:Leads|undefined,existing:Circuit[]){
  return lead?Array.from({length:lead.collector.ways},(_,i)=>i+1)
    .filter(i=>i>=lead.way&&!existing.some(c=>c.collector===lead.collector.id&&c.way===i)):[undefined]
}
function arrangeTile(tile:Tile,pattern:Pattern,count:number,switchAxis:boolean,alternate:boolean,phase:number,separation:number,alignEnds:boolean,yieldPath:(paths:Point[][],bounds:Bounds)=>Circuit[]|undefined){
  let b=switchAxis?rotateBox(tile.bounds):tile.bounds
  const limit=tile.step
  const rows=spacedRows(b,limit,phase)
  if(pattern==='snake'||pattern==='double'){
    if(count>rows.length)return
    const pieces=bankChunks(rows,count,alternate,alignEnds)
    const drawable=pieces.every(g=>width(b)>2*seam&&
      (g.length<=1||limit>=2*separation&&width(b)>separation+.5))
    if(!drawable)return
    const paths=pieces.map(g=>pattern==='double'?doubleStripe(g,count>1?separation/4+1:separation/3):stripe(g,false))
    if(paths.some(v=>!v||v.length<2))return
    return yieldPath(paths as Point[][],b)
  }
  if(count>1){
    const h=depth(b)/count
    const paths=Array.from({length:count},(_,i)=>spiralShape({x:b.x+seam,z:b.z+i*h+(i?4:seam),
      right:b.right-seam,back:b.z+(i+1)*h-(i<count-1?4:seam)},limit,Math.max(2*separation+.03,limit+separation*(alternate?1.05:.15))))
    if(paths.every(g=>g.length>2))return yieldPath(paths,b)
    return
  }
  b={x:b.x+seam,z:b.z+seam,right:b.right-seam,back:b.back-seam}
  const poly=spiralShape(b,limit,Math.max(2*separation+.03,limit+separation*(alternate?1.05:.15)))
  if(poly.length>2)return yieldPath([poly],b)
}

function usefulBranches(tiles:Tile[],diameter:number,phase:number){
  const boxes=tiles.filter(t=>{
    const {bounds:b,step}=t
    // Keep long narrow aisles. Near a rounded corner, a thin sliver is scored
    // by the actual neighbouring pipe rather than seeding a tiny isolated loop.
    return Math.max(width(b),depth(b))>=Math.max(step*.46,diameter*2)&&Math.min(width(b),depth(b))>=Math.max(1,step*phase)
  }).sort((a,b)=>measure(b.bounds)-measure(a.bounds))
  return boxes.slice(0,96).map(t=>({...t,bounds:{...t.bounds}}))
}
function signedBuffer(tiles:Tile[],diameter:number){
  const d=diameter/2+.4
  return tiles.map(a=>{
    const b={...a.bounds},other=tiles.filter(q=>q!==a).map(q=>q.bounds),prev=a.bounds
    const overlap=(start:number,end:number,l:number,h:number)=>Math.min(end,h)-Math.max(start,l)>d*2
    if(other.some(q=>Math.abs(q.right-prev.x)<.02&&overlap(q.z,q.back,prev.z,prev.back)))b.x+=d
    if(other.some(q=>Math.abs(q.x-prev.right)<.02&&overlap(q.z,q.back,prev.z,prev.back)))b.right-=d
    // Run lattices normally straddle a transverse partition without an extra gap.
    return {...a,bounds:b}
  }).filter(t=>width(t.bounds)>1&&depth(t.bounds)>1)
}
function diagnostic(failure:Failure,lead:Leads|undefined,count:number,limit:number,minStep:number,radius:number){
  const lines:string[]=[]
  if(lead&&!failure.ways)lines.push('Нет свободной пары на выбранном коллекторе. Освободите пару или укажите другой коллектор.')
  if(lead&&failure.ways>0&&Number.isFinite(failure.shortest))lines.push('Свободных пар у коллектора · '+failure.ways+'. Для более мелкого деления может понадобиться дополнительная пара.')
  if(count>0)lines.push('Требуется ровно '+count+' контуров. Выберите автоматическое количество или укажите другое.')
  if(Number.isFinite(failure.shortest)&&failure.shortest>limit)lines.push('Предел контура '+mm(limit/1000)+' м. Кратчайший из отклонённых по длине вариантов · '+mm(failure.shortest/1000)+' м. Добавьте контур или приблизьте коллектор.')
  if(minStep<radius*2)lines.push('Шаг '+mm(minStep)+' мм меньше двух радиусов ('+mm(2*radius)+' мм). Увеличьте шаг или проверьте паспортный радиус трубы. Развороты с меньшим радиусом не применены.')
  for(const error of failure.issues.values()){
    const at=error.at?' (X '+mm(error.at[0])+', Z '+mm(error.at[1])+' мм)':''
    const correction=error.code==='wall'?' Отметьте проход или задайте путь подводки через дверь.':
      error.code==='intersection'?' Проверьте существующие контуры и маршруты подводок.':
      error.code==='radius'?' Проверьте место для разворота и ориентацию подводок.':
      error.code==='bounds'||error.code==='zone'||error.code==='column'?' Проверьте отступы, форму помещения и зоны без труб.':''
    if(!lines.some(s=>s.startsWith(error.message)))lines.push(error.message+at+'.'+correction)
    if(lines.length>=6)break
  }
  return lines
}
export function autoLay(level:HouseLevel,room:HouseRoom,existing:Circuit[]=[],collectors:Collector[]=[],lead?:Leads,
  strategy?:{preferred:HeatPattern[];directions:number[]}):AutoResult{
  const s=room.heat,limit=lengthLimit(s)
  const required=Math.max(0,Math.min(20,Math.round(s.count))),available=chooseWay(lead,existing)
  const failure:Failure={issues:new Map(),shortest:Infinity,ways:available.length,trials:0}
  const allCollectors=lead&&!collectors.some(c=>c.id===lead.collector.id)?[...collectors,lead.collector]:collectors
  const saved=existing.filter(c=>c.level===level.id&&c.room===room.id).map(c=>({c,...loopCheck(c,level,allCollectors.find(q=>q.id===c.collector),existing,allCollectors)}))
  const retain=saved.filter(q=>q.trace.total<=limit+.00001&&!q.issues.some(i=>i.blocking)).map(q=>q.c)
  const blockingSaved=saved.filter(q=>!retain.includes(q.c))
  let best:Circuit[]=[],bestDeficit=Infinity,bestRoom=room
  const roomLayout=()=>{
    const coverage=measureCoverage(level,bestRoom,[...retain,...best],allCollectors)
    const verified=[...retain,...best].length>0&&[...retain,...best].every(c=>c.collector&&c.way&&allCollectors.some(q=>q.id===c.collector&&q.level===c.level&&q.ways>=c.way!))
    return {coverage,verified}
  }
  const result=(messages:string[])=>{
    const {coverage,verified}=roomLayout(),complete=!blockingSaved.length&&coverage.checked>0&&coverage.missed===0&&(!required||retain.length+best.length===required)
    if(!coverage.checked)messages.push('После вычета отступов и запретных зон не осталось доступной площади.')
    if(!complete&&coverage.uncovered>.0000001){
      messages.push('Осталось без трубы '+(coverage.uncovered<.01?'<0,01':String(Math.round(coverage.uncovered*100)/100))+' из '+mm(coverage.eligible)+' м² доступной площади. Откройте карту покрытия, чтобы увидеть разрывы.')
    }
    if(complete&&best.length===0)messages.push('Существующие контуры уже покрывают доступную площадь.')
    if(complete&&!verified)messages.push('Подводки не назначены. Показан монтажный план укладки. Полную длину нужно проверить после подключения коллектора.')
    return {circuits:best,rooms:[{room:room.id,name:room.name,complete,coverage,step:bestRoom.heat.step,messages,lengthsVerified:verified}],complete,messages,replaced:[]}
  }
  if(!validHeating(s)||!(limit>=100))return result(['Проверьте диаметр, шаг, радиус и запас. Радиус должен быть не меньше половины наружного диаметра, доступная длина — не менее 0,1 м.'])
  if(blockingSaved.length){
    const messages=blockingSaved.slice(0,4).map(q=>q.c.name+': '+(q.trace.total>limit+.00001?'полная длина '+mm(q.trace.total/1000)+' м превышает предел '+mm(limit/1000)+' м.':(q.issues.find(i=>i.blocking)?.message??'ошибка геометрии')+'.'))
    return result([...messages,'Исправьте сохранённую трассу или выберите её замену.'])
  }
  if(retain.length){
    const original=measureCoverage(level,room,retain,allCollectors,false)
    bestDeficit=original.uncovered
    if(original.checked&&original.missed===0&&(!required||retain.length===required))return result([])
  }
  if(lead&&!available.length)return result(diagnostic(failure,lead,required,limit,s.step,s.radius))
  const angles=[...new Set([...(strategy?.directions??[]),normAngle(s.angle),normAngle(s.angle+90),...edges(room.outline).sort(([a,b],[c,d])=>dist2(c,d)-dist2(a,b)).slice(0,8)
    .flatMap(([a,b])=>{const angle=Math.atan2(b[1]-a[1],b[0]-a[0])*180/Math.PI;return [normAngle(angle),normAngle(angle+90)]})])]
  const standardPatterns:Pattern[]=['spiral','snake','double']
  const preferred=strategy?.preferred.filter((p):p is Pattern=>p==='snake'||p==='spiral'||p==='double')??[]
  const requested:Pattern[]=[...new Set([...(s.pattern==='mixed'||s.pattern==='auto'?[]:[s.pattern]),...preferred,...standardPatterns])]
  const stepChoices=s.pitch==='range'?[...new Set([s.step,s.minStep,s.maxStep,(s.minStep+s.maxStep)/2])].filter(d=>d>=s.minStep&&d<=s.maxStep):[s.step]
  const maxTries=lead?2200:1500
  function register(circuits:Circuit[],placedRoom:HouseRoom){
    const coverage=measureCoverage(level,placedRoom,[...retain,...circuits],allCollectors,false)
    const deficit=coverage.uncovered
    const complete=!blockingSaved.length&&coverage.checked>0&&coverage.missed===0&&(!required||retain.length+circuits.length===required)
    if(complete||deficit<bestDeficit-.00000001||(deficit<=bestDeficit+.00000001&&circuits.length>0&&circuits.length<best.length)){
      best=circuits;bestDeficit=deficit;bestRoom=placedRoom
    }
    return complete
  }
  for(const step of stepChoices){
    const placedRoom={...room,heat:{...s,step}}
    for(const angle of angles){
      const domain=floorDomain(level,placedRoom,angle)
      for(const trim of [.25,.08]){
        const decomp=usefulBranches(tilesFor(domain,step,Math.max(.05,step*(trim===.25?.13:.045))),s.diameter,trim)
        if(!decomp.length)continue
        let bestCount=Infinity,bestPlan:Circuit[]|undefined
        const earlyGoal=required||Math.max(1,Math.ceil(decomp.reduce((sum,t)=>sum+measure(t.bounds)/t.step,0)/limit))
        layout: for(const pattern of requested)for(const switched of [false,true])for(const phase of [0,.75,-.75]){
          if(failure.trials>=maxTries)break layout
          const boxes=signedBuffer(decomp,s.diameter)
          const out:Circuit[]=[]
          const remainingCount=required?required-retain.length:0
          if(required&&remainingCount<boxes.length)continue
          const quota=boxes.map(()=>1)
          if(required)for(let left=boxes.length;left<remainingCount;left++){
            let max=0
            for(let j=1;j<boxes.length;j++)if(measure(boxes[j].bounds)/quota[j]>measure(boxes[max].bounds)/quota[max])max=j
            quota[max]++
          }
          const runAttempt=(geometry:Point[][],bounds:Bounds,tile:Tile):Circuit[]|undefined=>{
            const trial:Circuit[]=[]
            for(const [gi,path] of geometry.entries()){
              let accepted: Circuit|undefined
              const used=[...existing,...out,...trial]
              const ways=chooseWay(lead,used).sort((a,b)=>{
                if(a===undefined||b===undefined||!lead)return 0
                const p=domain.world(switched?swap(path[0]):path[0])
                const dist=(n:number)=>{const at=collectorPort(lead.collector,n);return Math.hypot(p[0]-at[0],p[1]-at[2])}
                return dist(a)-dist(b)
              })
              if(!ways.length)failure.issues.set('ports',{code:'ports',message:'Для разбиения не хватает свободных пар коллектора',blocking:true})
              // Reflect a single loop about its envelope. For groups reverse
              // within each bank so their exact pitch and separation are preserved.
              const transforms=geometry.length===1?variants(path,bounds,!!lead):lead?[path,[...path].reverse(),path.map(([x,z]):Point=>[bounds.x+bounds.right-x,z]),path.map(([x,z]):Point=>[bounds.x+bounds.right-x,z]).reverse()]:[path]
              for(const way of ways){
                for(const points of transforms){
                  const world=points.map(p=>domain.world(switched?swap(p):p))
                  const start=world[0],end=world.at(-1)!
                  const a=lead&&way?collectorPort(lead.collector,way):undefined,b=lead&&way?collectorPort(lead.collector,way,true):undefined
                  const head=a?leadPaths(start,world[1],[a[0],a[2]],s.radius,way===lead?.way?lead?.feed:undefined):[undefined]
                  const tail=b?leadPaths(end,world.at(-2)!,[b[0],b[2]],s.radius,way===lead?.way?lead?.back?.slice().reverse():undefined):[undefined]
                  for(const feed of head){
                    for(const back of tail){
                      if(failure.trials>=maxTries)return
                      failure.trials++
                      const order=existing.length+out.length+gi
                      const c:Circuit={id:'layout-'+out.length+'-'+gi,name:room.name,level:level.id,room:room.id,color:circuitColors[order%circuitColors.length],origin:'auto',
                        settings:{...s,mode:'cover',hard:true,step:tile.step,pattern,angle:normAngle(angle+(switched?90:0))},points:world,
                        collector:lead?.collector.id,way,feed,back:back?.slice().reverse()}
                      const trace=circuitTrace(c,level,lead?.collector)
                      if(!trace.errors.length&&trace.total>limit+.00001){
                        failure.shortest=Math.min(failure.shortest,trace.total);continue
                      }
                      if(trace.errors.length){if(!failure.issues.has('radius'))failure.issues.set('radius',{code:'radius',message:trace.errors[0],blocking:true});continue}
                      const invalid=loopCheck(c,level,lead?.collector,used,allCollectors).issues.filter(i=>i.blocking)
                      for(const issue of invalid)if(!failure.issues.has(issue.code))failure.issues.set(issue.code,issue)
                      if(!invalid.length){accepted=c;break}
                    }
                    if(accepted)break
                  }
                  if(accepted)break
                }
                if(accepted)break
              }
              if(!accepted)return
              trial.push(accepted)
            }
            return trial
          }
          for(const [i,tile] of boxes.entries()){
            const take=available[0]===undefined?maxLoops:available.length
            const remaining=Math.min(maxLoops-out.length,take-out.length,bestCount-out.length-1)
            const estimate=measure(tile.bounds)/tile.step
            const single=required?[quota[i]]:Array.from({length:Math.max(0,Math.min(remaining,Math.ceil(estimate/limit)+4))},(_,k)=>k+1)
            for(const parts of single){
              if(parts>remaining||failure.trials>=maxTries)break
              let routed: Circuit[]|undefined
              const variants=lead&&parts>1?[[false,true],[true,true],[false,false],[true,false]]:[[false,false],[true,false]]
              for(const [alternate,even] of variants){
                routed=arrangeTile(tile,pattern,parts,switched,alternate,phase,s.radius,even,(paths,bounds)=>runAttempt(paths,bounds,tile))
                if(routed)break
              }
              if(routed){out.push(...routed);break}
            }
          }
          if(!out.length||out.length>=bestCount)continue
          if(register(out,placedRoom)){
            bestCount=out.length;bestPlan=out
            if(bestCount<=earlyGoal)break layout
          }
        }
        if(bestPlan){
          bestRoom=placedRoom
          const changes=bestPlan.some(c=>c.settings.pattern!==s.pattern)&&s.pattern!=='mixed'&&s.pattern!=='auto'?['Предложена другая схема для полного покрытия: '+[...new Set(bestPlan.map(c=>patternLabels[c.settings.pattern]))].join(', ')+'. Исходная схема остаётся предпочтением комнаты.']:[]
          if(step!==s.step)changes.push('Предложен шаг '+mm(step)+' мм в указанном диапазоне. Применение подтвердит новый шаг комнаты.')
          if(bestPlan.some(c=>normAngle(c.settings.angle)!==normAngle(s.angle)))changes.push('Направления укладки в предложении: '+[...new Set(bestPlan.map(c=>mm(c.settings.angle)+'°'))].join(', ')+'.')
          best=bestPlan.map((c,i)=>({...c,id:uid(),name:'ТП-'+String(existing.length+i+1).padStart(2,'0')}))
          return result(changes)
        }
      }
    }
  }
  const reasons=diagnostic(failure,lead,required,limit,floorDomain(level,room).minStep,s.radius)
  if(retain.length)reasons.unshift('Сохранённые трассы учитываются как физические препятствия. Проверьте их на плане или явно выберите замену.')
  if(failure.trials>=maxTries)reasons.push('В пределах поиска полный вариант не найден. Попробуйте другой угол, меньшее количество препятствий или отдельно задайте проходы подводок.')
  if(!reasons.length)reasons.push('Ни один проверенный вариант не покрыл всю доступную площадь. Измените направление или разбейте помещение на зоны около непокрытых участков.')
  if(best.length)best=best.map((c,i)=>({...c,id:uid(),name:'Проверка '+(i+1)}))
  return result(reasons)
}

export function planFloor(level:HouseLevel,rooms:HouseRoom[],existing:Circuit[],collectors:Collector[],lead:Leads|undefined,replaceIds:string[],progress?:(done:number)=>void):AutoResult{
  const selected=new Set(rooms.map(r=>r.id)),chosen=new Set(replaceIds)
  const replaced=existing.filter(c=>chosen.has(c.id)&&c.level===level.id&&selected.has(c.room)).map(c=>c.id)
  const keep=existing.filter(c=>!replaced.includes(c.id))
  const result:AutoResult={circuits:[],rooms:[],complete:rooms.length>0,messages:[],replaced}
  const staged:Circuit[]=[]
  rooms.forEach((room,i)=>{
    const plan=autoLay(level,room,[...keep,...staged],collectors,lead)
    result.rooms.push(...plan.rooms)
    result.circuits.push(...plan.circuits)
    result.complete&&=plan.complete
    if(plan.complete)staged.push(...plan.circuits)
    progress?.(i+1)
  })
  return result
}
