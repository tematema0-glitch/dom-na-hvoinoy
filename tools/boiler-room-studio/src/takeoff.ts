import { standardPress } from './connections'
import { requiresPortSurvey } from './portEvidence'
import { isInox, inoxPipe, pipeWall } from './valtecInox'
import { loopRows, packCoils, pipeKey } from './floorSchedule'
import { anchored, diametersFor, type Item, type Pipe, type Project, distance, fmt, round } from './model'
import { type Span, fittingTakeoffKey, planNetwork, pipeSystem } from './engineering'
function terminalSurvey(p:Project,pipe:Pipe){
  const start=anchored(p,pipe.start),end=anchored(p,pipe.end)
  return {start:!!start&&requiresPortSurvey(start.pin),end:!!end&&requiresPortSurvey(end.pin)}
}
export type Row={id:string;name:string;category:string;maker:string;model:string;sku:string;unit:string;qty:number;cost:number;price:number;url:string;supplier?:string;costSet:boolean;provisional?:boolean}
export function rows(p:Project,network=planNetwork(p)){
  const list=new Map<string,Row>()
  const add=(r:Omit<Row,'price'|'maker'|'model'|'sku'|'url'|'costSet'>&Partial<Pick<Row,'maker'|'model'|'sku'|'url'|'costSet'>>)=>{
    const old=list.get(r.id)
    if(old){old.qty+=r.qty;old.provisional ||= r.provisional;return}
    const props=p.prices[r.id]??{},cost=props.cost??r.cost
    list.set(r.id,{maker:'',model:'',sku:'', ...r,url:props.url??r.url??'',supplier:props.supplier,cost,costSet:r.costSet??(props.cost!==undefined||r.cost>0),price:cost*(1+(props.markup??0)/100)*(1-(props.discount??0)/100)})
  }
  function addItem(i:Item,qty=1,tag=''){
    const key=i.config||i.revision?[i.id,i.revision??0,i.size.join('x'),i.model??'',i.sku??'',JSON.stringify(i.config)].join('|'):i.id
    const name=i.config?.volume&&['vessel','boiler-tank'].includes(i.config.family)?i.name+' · '+i.config.volume+' л':i.name
    add({id:'item-'+key+tag,name,category:i.group,maker:i.maker,model:i.model,sku:i.sku,unit:'шт.',qty,cost:i.price,url:i.url,provisional:!i.verified})
  }
  for(const u of p.units){
    const i=u.item
    if(i.purchase==='components'&&i.accessory?.length)i.accessory.forEach(a=>addItem(a))
    else addItem(i)
  }
  for(const route of network.routes.values()){
    if(route.pipe.sketch)continue
    const l=route.pipe,m=1+p.reserve/100
    const invalid=network.issues.some(w=>w.id===l.id&&w.kind!=='open')
    const survey=terminalSurvey(p,l)
    for(const s of route.spans){
      const t=s.diameter,key=['pipe',l.material,l.maker,l.series,t,l.price].join('|')
      const stock=isInox(l)?inoxPipe(t):undefined,wall=pipeWall(l,t)
      const id=(l.smart&&l.system?key+'|'+l.system:key)+(wall?'|'+wall:'')
      add({id,name:`Труба · ${l.material} Ø${t}${wall?' × '+fmt(wall):''}`,category:'Трубопроводы',maker:stock?'VALTEC':l.maker,sku:stock?.sku,model:pipeSystem(l),unit:'м',qty:s.stockLength/1000*m,cost:l.price,provisional:invalid||s.cutLength===undefined||s.segment===0&&survey.start||s.segment===route.points.length-2&&survey.end})
      if(l.insulation>0)add({id:`ins-${t}-${l.insulation}`,name:`Теплоизоляция Ø${t} × ${l.insulation}`,category:'Расходные материалы',unit:'м',qty:s.length/1000*m,cost:0})
    }
  }
  for(const f of network.fittings){
    if(f.component){
      addItem(f.component.item,1,'|Ø'+f.mouths[0].diameter)
      if(f.kind==='tap')add({id:'tap-tee|'+f.system+'|'+f.mouths.map(m=>m.diameter).join('x'),name:'Тройник под арматуру · Ø'+f.mouths.map(m=>m.diameter).join(' × '),
        category:'Фитинги',model:f.system,unit:'шт.',qty:1,cost:0,provisional:true})
      continue
    }
    add({id:fittingTakeoffKey(f),name:f.name,category:'Фитинги',maker:f.spec?.maker,sku:f.spec?.sku,model:f.system,unit:'шт.',qty:1,cost:f.spec?.price??0,provisional:f.provisional})
  }
  for(const q of placedMounts(p,network))addItem(q.item)
  if(p.house){
    for(const c of p.house.collectors)add({id:'floor-collector-'+c.id,name:'Коллектор '+c.name+' · '+c.ways+' пар',category:'Коллекторы тёплого пола',model:c.thread,unit:'шт.',qty:1,cost:c.price??0,provisional:true})
    const floor=loopRows(p.house),stock=packCoils(floor)
    for(const u of stock.coils){
      const x=u.settings
      add({id:'floor-coil|'+u.key,name:`Труба ${x.material} ${x.diameter} × ${x.tubeWall} · бухта ${x.spool} м`,category:'Трубы тёплого пола',unit:'бухта',qty:1,cost:0})
    }
    // Lines with incomplete routing remain visible as preliminary length; exclude them from coil purchases.
    for(const {c,trace} of stock.excluded)if(trace.total>0){
      const x=c.settings
      add({id:'floor-pipe-estimate|'+pipeKey(x),name:`Труба ${x.material} ${x.diameter} × ${x.tubeWall} · длина к уточнению`,category:'Трубы тёплого пола',unit:'м',qty:trace.total/1000,cost:0,provisional:true})
    }
    for(const {c,collector,trace,issues} of floor)if(collector&&c.way&&c.way<=collector.ways){
      const key=`${collector.thread}|${c.settings.diameter}×${c.settings.tubeWall}`
      add({id:'floor-connectors|'+key,name:`Пара подключений тёплого пола · ${collector.thread} / Ø${c.settings.diameter}`,category:'Коллекторы тёплого пола',unit:'компл.',qty:1,cost:0,provisional:true})
      if(c.jacket&&trace.feed+trace.back>0)add({id:'floor-jacket|'+c.jacket+'|'+c.settings.diameter,name:`Оболочка подводки Ø${c.settings.diameter} · ${c.jacket} мм`,category:'Тёплый пол · изоляция',unit:'м',qty:(trace.feed+trace.back)/1000,cost:0,provisional:issues.some(i=>i.blocking)})
    }
    for(const l of p.house.levels)for(const pass of l.passages.filter(q=>q.kind==='sleeve')){
      add({id:'floor-sleeve|'+pass.width,name:'Гильза · проход '+pass.width+' мм',category:'Тёплый пол · гильзы',unit:'шт.',qty:1,cost:0,provisional:true})
    }
  }
  for(const e of p.extras)add({id:e.id,name:e.name,category:e.category,unit:e.unit,qty:e.qty,cost:e.price})
  return [...list.values()].map(r=>({...r,qty:round(r.qty)}))
}
export type CutRow={id:string;route:string;diameter:number;clear:number;cut?:number;from:string;to:string;qty:number;status:string;system:string;minimum?:number;eligible:boolean;routeId?:string;material?:string;maker?:string;series?:string;wall?:number;stock?:number;type?:string}
export function stockKey(r:CutRow){
  return JSON.stringify([r.material,r.maker,r.series,r.diameter,r.wall,r.type])
}
export function cutRows(p:Project,network=planNetwork(p)){
  const result:CutRow[]=[]
  const fit=(route:string,seg:number,at:number[])=>network.fittings.find(f=>f.mouths.some(m=>m.route===route&&m.segment===seg&&distance(m.at,at as [number,number,number])<.15))
  for(const [routeIndex,r] of [...network.routes.values()].entries()){
    if(r.pipe.sketch)continue
    const name=r.pipe.label||p.layers.find(l=>l.id===r.pipe.layer)?.name||r.pipe.name
    // A reference point on a straight axis is not a butt joint. Keep a single blank.
    const blanks:(Span&{last:number})[]=[]
    for(const part of r.spans){
      const prev=blanks.at(-1)
      if(prev&&prev.diameter===part.diameter&&prev.last+1===part.segment&&distance(prev.b,part.a)<.001&&
          Math.abs(distance(prev.a,part.b)-prev.length-part.length)<1e-6&&
          !fit(r.pipe.id,prev.last,prev.b)&&!fit(r.pipe.id,part.segment,part.a)){
        prev.b=part.b;prev.last=part.segment;prev.length+=part.length;prev.stockLength+=part.stockLength
        prev.cutLength=prev.cutLength===undefined||part.cutLength===undefined?undefined:prev.cutLength+part.cutLength
      }else blanks.push({...part,last:part.segment})
    }
    const invalid=network.issues.find(w=>w.id===r.pipe.id&&w.kind!=='open'&&w.kind!=='clearance')
    const uncertainty=terminalSurvey(p,r.pipe)
    for(const [i,s] of blanks.entries()){
      const from=fit(r.pipe.id,s.segment,s.a), to=fit(r.pipe.id,s.last,s.b)
      const inox=isInox(r.pipe),stock=inox?inoxPipe(s.diameter):undefined
      const minStraight=Math.max(s.minGap??0,from?.spec?.minStraight??0,to?.spec?.minStraight??0,stock&&from&&to?stock.gap??0:0)
      const wrongSize=inox?!stock:standardPress(r.pipe)&&!diametersFor(p).includes(s.diameter)
      const tooShort=s.length+.0001<Math.max(5,minStraight)
      // Every blank on a terminal segment depends on that segment's axis,
      // including pieces on either side of an inline fitting on that axis.
      const survey=s.segment===0&&uncertainty.start||s.last===r.points.length-2&&uncertainty.end
      const confirmed=s.cutLength!==undefined&&!survey
      const status=wrongSize?'Вне активной пресс-системы':tooShort?minStraight&&s.length<minStraight?'Меньше минимума изделия':'Короткий зазор. Проверьте геометрию':
        survey?'До обмера патрубка':invalid?'Проверить трассу · '+invalid.text:confirmed?'Размеры заданы':'Уточнить фитинги / посадки'
      const row:CutRow={id:(routeIndex+1)+'.'+(i+1),route:name,routeId:r.pipe.id,diameter:s.diameter,clear:round(s.length),cut:confirmed?round(s.cutLength!):undefined,
        material:r.pipe.material,maker:stock?'VALTEC':r.pipe.maker,series:stock?'VTi.900.304':r.pipe.series,wall:pipeWall(r.pipe,s.diameter),stock:stock?.stock,type:pipeSystem(r.pipe),
        from:from?.name??(distance(s.a,r.points[0])<.1&&r.pipe.start?'Патрубок':'Ось / свободный торец'),
        to:to?.name??(distance(s.b,r.points.at(-1)!)<.1&&r.pipe.end?'Патрубок':'Ось / свободный торец'),qty:1,status,minimum:minStraight||undefined,
        system:p.layers.find(x=>x.id===r.pipe.layer)?.name??'',eligible:confirmed&&!wrongSize&&!tooShort&&!invalid}
      const similar=row.cut!==undefined&&result.find(q=>q.routeId===row.routeId&&q.diameter===row.diameter&&q.clear===row.clear&&q.cut===row.cut&&q.from===row.from&&q.to===row.to&&q.status===row.status)
      if(similar)similar.qty++
      else result.push(row)
    }
  }
  return result
}
export function placedMounts(p:Project,network=planNetwork(p)){
  const result:{id:string;at:[number,number,number];direction:[number,number,number];item:Item;diameter:number}[]=[]
  for(const mount of p.mounts??[]){
    const plan=network.routes.get(mount.pipe)
    if(!plan||plan.pipe.sketch||!Number.isFinite(mount.step)||mount.step<=5)continue
    for(const span of plan.spans){
      if(mount.segments&&!mount.segments.includes(span.segment))continue
      const first=Math.ceil((span.from-mount.offset)/mount.step)*mount.step+mount.offset
      for(let n=Math.max(0,first);n<span.to-.1&&result.length<3000;n+=mount.step){
        const a=(n-span.from)/span.length
        const at=span.a.map((v,i)=>v+(span.b[i]-v)*a) as [number,number,number]
        result.push({id:mount.id+':'+span.segment+':'+n,at,item:mount.item,diameter:span.diameter,direction:span.b.map((v,i)=>(v-span.a[i])/span.length) as [number,number,number]})
      }
    }
  }
  return result
}
const table=(header:string[],lines:(string|number)[][])=>'\uFEFF'+[header,...lines].map(row=>row.map(v=>'"'+String(v).replace(/"/g,'""')+'"').join(';')).join('\r\n')
export function cutCSV(p:Project){
  return table(['Отрезок','Трасса','Наружный диаметр, мм','Между торцами, мм','Монтажная длина, мм','Начало','Конец','Количество','Система','Мин. прямой, мм','Статус','Материал','Производитель','Серия','Стенка, мм','Соединение'],
    cutRows(p).map(r=>[r.id,r.route,r.diameter,r.clear,r.eligible?r.cut??'':'',r.from,r.to,r.qty,r.system,r.minimum??'',r.status,r.material??'',r.maker??'',r.series??'',r.wall??'',r.type??'']))
}
export {table as makeCsv}


type Bar={type:'bar'|'scrap';left:number;capacity:number;cuts:string[];pieces:number[];sawdust:number}
type Cut={id:string;need:number}
type Solution={bars:Bar[];missed:string[]}
function fresh(type:Bar['type'],capacity:number):Bar{return {type,capacity,left:capacity,cuts:[],pieces:[],sawdust:0}}
function placeOn(bar:Bar,c:Cut,kerf:number){
  const waste=Math.abs(bar.left-c.need)<1e-6?0:kerf
  const rest=bar.left-c.need-waste
  if(rest< -1e-6)return false
  bar.left=Math.max(0,rest)
  bar.sawdust+=waste
  bar.cuts.push(c.id);bar.pieces.push(c.need)
  return true
}
function score(result:Solution){
  const purchased=result.bars.filter(b=>b.type==='bar')
  const reused=result.bars.filter(b=>b.type==='scrap').reduce((n,b)=>n+b.capacity-b.left,0)
  return [result.missed.length,purchased.length,purchased.reduce((n,b)=>n+b.capacity,0),-reused]
}
function better(a:Solution,b:Solution){
  const x=score(a),y=score(b)
  for(let i=0;i<x.length;i++)if(Math.abs(x[i]-y[i])>1e-6)return x[i]<y[i]
  return false
}
// Stock rows with different materials / series are never assigned to the same bar.
// For a mixed list the caller must select one stock family first.
export function cutStock(rows:CutRow[],diameter:number,length:number,count:number,scraps:number[],kerf:number,reserve:number,percent=0){
  const matching=rows.filter(r=>r.diameter===diameter)
  if(new Set(matching.map(stockKey)).size>1)throw new Error('Для раскроя выберите одну серию трубы с одинаковой толщиной стенки')
  const valid=(r:CutRow)=>r.eligible&&r.cut!==undefined&&Number.isFinite(r.cut)&&r.cut>0
  const ignored=matching.filter(r=>!valid(r))
  const cuts=matching.filter(valid).flatMap(r=>Array.from({length:r.qty},(_,i)=>({
    id:r.id+(r.qty>1?'/'+(i+1):''),need:Math.ceil((r.cut!*(1+Math.max(0,percent)/100)+Math.max(0,reserve))*100-1e-7)/100
  }))).sort((a,b)=>b.need-a.need)
  kerf=Math.max(0,kerf)
  count=Math.max(0,Math.floor(count))
  const fromScraps=()=>scraps.filter(s=>Number.isFinite(s)&&s>0).map(s=>fresh('scrap',s))
  function greedy(order:Cut[],bestFit:boolean):Solution{
    const bars=fromScraps(),missed:string[]=[]
    let added=0
    for(const c of order){
      let selected:Bar|undefined
      for(const b of bars){
        if(b.left+1e-6<c.need+kerf&&Math.abs(b.left-c.need)>1e-6)continue
        if(!selected||b.left<selected.left)selected=b
        if(!bestFit)break
      }
      if(selected&&placeOn(selected,c,kerf))continue
      const next=fresh('bar',length)
      if(added<count&&placeOn(next,c,kerf)){bars.push(next);added++}
      else missed.push(c.id)
    }
    return {bars:bars.filter(b=>b.cuts.length),missed}
  }
  let best=greedy(cuts,true)
  const improve=(q:Solution)=>{if(better(q,best))best=q}
  improve(greedy(cuts,false))
  if(best.missed.length)improve(greedy([...cuts].reverse(),true))
  // Bound the search so editing the specification remains responsive.
  if(cuts.length<=18&&scraps.length<=10&&cuts.length){
    const bars=fromScraps(),missed:string[]=[]
    let visits=0
    function search(i:number,ordered:number){
      if(++visits>6000||missed.length>best.missed.length||missed.length===best.missed.length&&ordered>score(best)[1])return
      if(i===cuts.length){
        const result={bars:bars.filter(b=>b.cuts.length),missed}
        if(better(result,best))best=structuredClone(result)
        return
      }
      const seen=new Set<string>()
      for(const b of bars){
        const key=b.type+'|'+b.left+'|'+b.capacity
        if(seen.has(key))continue
        seen.add(key)
        const left=b.left,sawdust=b.sawdust
        if(!placeOn(b,cuts[i],kerf))continue
        search(i+1,ordered)
        b.left=left;b.sawdust=sawdust;b.cuts.pop();b.pieces.pop()
      }
      const next=fresh('bar',length)
      if(ordered<count&&placeOn(next,cuts[i],kerf)){
        bars.push(next);search(i+1,ordered+1);bars.pop()
      }
      if(missed.length<best.missed.length){
        missed.push(cuts[i].id);search(i+1,ordered);missed.pop()
      }
    }
    search(0,0)
  }
  return {...best,ignored}
}

export function stockPlan(p:Project,rows:CutRow[],key:string){
  const group=rows.filter(r=>stockKey(r)===key)
  const sample=group[0]
  if(!sample)throw new Error('В текущем проекте отсутствует этот тип трубы')
  const settings=p.stockSettings?.[key]??{length:sample.stock??6000,count:10,scraps:'',kerf:2,reserve:0,percent:0}
  const {length,count,scraps,kerf,reserve,percent}=settings
  const unused=scraps.trim()?scraps.trim().split(/[;\s]+/).map(x=>Number(x.replace(',','.'))):[]
  const cut=cutStock(group,sample.diameter,length,count,unused,kerf,reserve,percent)
  return {settings,cut,unused,sample}
}
