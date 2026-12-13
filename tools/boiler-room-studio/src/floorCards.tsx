import { useMemo, useState } from 'react'
import { ClipboardList, Flame, Layers3, PencilRuler, Ruler, Waypoints } from 'lucide-react'
import { availableArea, floorTotals, formatTube, isConnected, isVerified, loopStatus, meters, type LoopRow } from './floorSchedule'
import { type Collector, type HouseLevel, type HouseRoom, area, circuitRoomTitle, patternLabels } from './house'
import { fmt } from './model'
import { Select } from './ui'

export function FloorSummary({level,rows,open}:{level:HouseLevel;rows:LoopRow[];open:()=>void}){
  const [expanded,setExpanded]=useState(false)
  const m=useMemo(()=>floorTotals(rows),[rows])
  const surface=useMemo(()=>level.rooms.filter(r=>r.heated!==false).reduce((n,r)=>n+availableArea(level,r),0),[level])
  return <section className="floor-summary" aria-label="Итоги этажа">
    <button className="floor-summary-toggle" aria-expanded={expanded} onClick={()=>setExpanded(x=>!x)}><span><Layers3 size={15}/> Тёплый пол</span><b>{m.count} контуров</b><b>{meters(m.total)} м</b>
      {m.count>0&&<small>{m.linked}/{m.count} подключено</small>}</button>
    <div className="floor-metrics">
      <div><span>Доступная площадь</span><strong>{fmt(surface)} м²</strong></div>
      <div><span>Контуры</span><strong>{m.count}</strong></div>
      <div><span>Укладка</span><strong>{meters(m.body)} м</strong></div>
      <div><span>Подводки</span><strong>{m.linked?meters(m.feed+m.back)+' м':'—'}</strong></div>
      <div><span>{m.complete?'Полная длина':'Измерено'}</span><strong>{meters(m.total)} м</strong></div>
      <div><span>{m.plan.estimated?'Бухты · оценка':'Бухты'}</span><strong>{m.plan.coils.length} шт.</strong></div>
      <div><span>Подключено</span><strong>{m.linked} из {m.count}</strong></div>
      <button className="subtle" aria-label="Открыть ведомость контуров" onClick={open}><ClipboardList size={16}/><span>Контуры</span></button>
    </div>
  </section>
}

export function RoomCard({room,level,rows,collectors,assign,open,manual,drawing,choose}:{
  room:HouseRoom;level:HouseLevel;rows:LoopRow[];collectors:Collector[];assign:(id:string)=>void;
  open:()=>void;manual:()=>void;drawing:()=>void;choose:(r:LoopRow)=>void;
}){
  const total=useMemo(()=>floorTotals(rows),[rows]),all=area(room.outline)/1e6,available=availableArea(level,room)
  const s=room.heat
  return <section className="floor-card">
    <div className="floor-card-info"><span><Ruler size={14}/>{fmt(all)} м² помещения</span><span>{fmt(available)} м² доступно</span><span>{fmt(all-available)} м² исключено</span></div>
    <div className="floor-card-head"><b>{s.material} {s.diameter} × {fmt(s.tubeWall)} мм</b><span>{s.step} мм · {total.count} контуров</span></div>
    {rows.map(r=><button key={r.c.id} className="floor-card-route" onClick={()=>choose(r)}>
      <span><i style={{background:r.c.color}}/><b>{r.c.name}</b><small>{r.collector?r.collector.name+' · '+r.c.way:'Без подводок'}</small></span>
      <span>{meters(r.trace.body)} м укладки{isConnected(r)&&' + '+meters(r.trace.feed+r.trace.back)+' м подводок'}<b>{isConnected(r)?meters(r.trace.total)+' м':'—'}</b></span>
    </button>)}
    {rows.length>0&&<p className="floor-card-total"><span>{rows.some(r=>r.c.shared)?'Длина контуров, включая общие':total.complete?'Общая длина':'Измеренная длина'}</span><b>{meters(total.total)} м</b></p>}
    <Select label="Коллектор для автоукладки" value={room.collectorId??''} options={[{value:'',label:'Подобрать на этаже'},...collectors.map(c=>({value:c.id,label:c.name}))]} onChange={assign}/>
    <div className="floor-actions"><button className="primary" onClick={open}><Flame size={14}/> Автоукладка</button><button className="subtle" onClick={manual}><Waypoints size={14}/> Ручная</button><button className="subtle" onClick={drawing}><PencilRuler size={14}/> Чертёж</button></div>
  </section>
}

export function CollectorPorts({collector,rows,choose}:{collector:Collector;rows:LoopRow[];choose:(row:LoopRow)=>void}){
  const found=rows.filter(r=>r.c.collector===collector.id),occupied=new Set(found.map(r=>r.c.way))
  return <div className="floor-port-list"><b>{occupied.size} занято · {collector.ways-occupied.size} свободно</b>
    {Array.from({length:collector.ways},(_,i)=>i+1).map(i=>{
      const row=found.find(r=>r.c.way===i)
      return <button className="subtle" key={i} disabled={!row} onClick={()=>{if(row)choose(row)}}><i className={row?'occupied':''}/>{i} · {row?row.c.name+' · '+circuitRoomTitle(row.c,row.level):'Свободно'}</button>
    })}
  </div>
}

const grouping=[{value:'room',label:'Помещения'},{value:'collector',label:'Коллекторы'},{value:'level',label:'Этажи'},{value:'diameter',label:'Диаметры'},{value:'length',label:'Длины'}]
export function FloorRegister({rows,focus}:{rows:LoopRow[];focus:(r:LoopRow)=>void}){
  const [group,setGroup]=useState('room'),[view,setView]=useState<'routes'|'coils'>('routes')
  const totals=useMemo(()=>floorTotals(rows),[rows])
  const arranged=useMemo(()=>{
    const blocks=new Map<string,LoopRow[]>()
    const list=group==='length'?[...rows].sort((a,b)=>b.trace.total-a.trace.total):rows
    for(const r of list){
      const key=group==='room'?circuitRoomTitle(r.c,r.level):group==='collector'?r.collector?.name??'Без коллектора':
        group==='level'?r.level.name:group==='diameter'?'Ø '+r.c.settings.diameter+' мм':r.trace.total<10000?'До 10 м':r.trace.total<50000?'10–50 м':'От 50 м'
      if(!blocks.has(key))blocks.set(key,[])
      blocks.get(key)!.push(r)
    }
    return [...blocks]
  },[rows,group])
  return <div className="floor-register-body">
    <div className="floor-register-nav">
      <button className={view==='routes'?'primary':'subtle'} onClick={()=>setView('routes')}>Контуры</button>
      <button className={view==='coils'?'primary':'subtle'} onClick={()=>setView('coils')}>Раскрой бухт</button>
      {view==='routes'&&<Select label="Группировать" value={group} options={grouping} onChange={setGroup}/>}
    </div>
    {view==='routes'?<><div className="plan-register floor-register-table"><table><thead><tr>{['Контур','Помещение','Коллектор','Пара','Труба','Шаг','Схема','Укладка, м','Подводки, м','Полная, м','Подключение','Геометрия'].map(s=><th key={s}>{s}</th>)}</tr></thead>
      {arranged.map(([name,routes])=><tbody key={name}><tr className="floor-register-group"><th colSpan={12}>{name} · {routes.length}</th></tr>
        {routes.map(r=><tr key={r.c.id}><td><button className="subtle" onClick={()=>focus(r)}>{r.c.name}</button></td><td>{circuitRoomTitle(r.c,r.level)}</td><td>{r.collector?.name??'—'}</td><td>{r.c.way??'—'}</td>
        <td>{formatTube(r.c)}</td><td>{r.c.settings.step}</td><td>{patternLabels[r.c.settings.pattern]}</td><td>{meters(r.trace.body)}</td><td>{isConnected(r)?meters(r.trace.feed+r.trace.back):'—'}</td>
        <td>{isConnected(r)?meters(r.trace.total):'—'}</td><td>{isConnected(r)?'Подключён':'Без подводок'}</td><td>{r.issues.some(i=>i.blocking)?loopStatus(r):r.issues.some(i=>i.code!=='unassigned')?'Есть замечания':'Проверено'}</td></tr>)}</tbody>)}</table></div>
      <div className="floor-register-mobile">
        {arranged.map(([name,routes])=><section key={name}><h3>{name}</h3>{routes.map(r=>{
          const linked=isConnected(r)
          return <button className="floor-register-loop" key={r.c.id} onClick={()=>focus(r)}>
            <span className="floor-register-loop-head"><b><i className="loop-swatch" style={{background:r.c.color}}/>{r.c.name}</b>
              <span>{r.collector&&r.c.way?r.collector.name+' / '+r.c.way:'Без подводок'}</span></span>
            {group!=='room'&&<span>{circuitRoomTitle(r.c,r.level)}</span>}
            <span>{formatTube(r.c)} · шаг {r.c.settings.step} мм · {patternLabels[r.c.settings.pattern]}</span>
            <span>Укладка {meters(r.trace.body)} м{linked?' · подводки '+meters(r.trace.feed+r.trace.back)+' м':''}</span>
            <span>{linked?'Полная '+meters(r.trace.total)+' м · с запасом '+fmt(r.trace.total/1000+r.c.settings.reserve)+' м':loopStatus(r)}</span>
          </button>
        })}</section>)}
      </div></>:
      <div className="plan-register"><table><thead><tr>{['Бухта','Ёмкость, м','Контуры','Использовано, м','Запас, м','Остаток, м'].map(s=><th key={s}>{s}</th>)}</tr></thead>
        <tbody>{totals.plan.coils.map(c=><tr key={c.id}><td>{c.id}</td><td>{fmt(c.capacity)}</td><td>{c.cuts.map(c=>c.name+(c.estimated?'*':'')).join(', ')}</td>
          <td>{fmt(c.used)}</td><td>{fmt(c.reserve)}</td><td>{fmt(c.left)}</td></tr>)}</tbody></table></div>}
    <div className="floor-register-total"><b>{totals.count} контуров</b><span>Укладка {meters(totals.body)} м</span><span>Подводки {meters(totals.feed+totals.back)} м</span>
      <span>{totals.plan.coils.length} бухт · {fmt(totals.plan.purchased)} м</span><span>Остаток {fmt(totals.plan.left)} м</span><span>Использование {fmt(totals.plan.usage)}%</span></div>
    {totals.plan.estimated&&<p className="hint">* Предварительный раскрой по длине укладки. После подключения пересчитайте бухты.</p>}
    {totals.plan.excluded.length>0&&<p className="hint">{totals.plan.excluded.length} трасс исключено из закупки из-за геометрии или предела бухты.</p>}
    {!totals.plan.proved&&<p className="hint">Показан лучший найденный раскрой. Минимальность числа бухт не доказана.</p>}
  </div>
}
