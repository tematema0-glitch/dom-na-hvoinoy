import {useMemo,useState} from 'react'
import {fmt, type Project} from './model'
import {cutRows, stockKey, stockPlan} from './takeoff'
import {Num,Select,Txt} from './ui'

type Settings=NonNullable<Project['stockSettings']>[string]

export function StockOptimizer({p,save}:{p:Project;save:(patch:Partial<Project>)=>void}){
  const [selected,select]=useState('')
  const rows=useMemo(()=>cutRows(p),[p])
  const stocks=new Map(rows.map(row=>[stockKey(row),row]))
  if(!rows.length)return null
  const key=stocks.has(selected)?selected:stockKey(rows[0])
  const {settings,cut,unused}=stockPlan(p,rows,key)
  const patch=(data:Partial<Settings>)=>save({stockSettings:{...p.stockSettings,[key]:{...settings,...data}}})
  const {length,count,scraps,kerf,reserve,percent}=settings
  const purchased=cut.bars.filter(b=>b.type==='bar').length
  const distributed=cut.bars.reduce((sum,b)=>sum+b.cuts.length,0)
  const waste=cut.bars.reduce((sum,b)=>sum+b.sawdust,0)
  const remains=cut.bars.reduce((sum,b)=>sum+b.left,0)
  const excluded=cut.ignored.reduce((sum,r)=>sum+r.qty,0)
  return <details className="detail spaced"><summary>Раскрой закупаемых труб</summary>
    <p className="hint">Для каждого материала, серии и размера используется отдельный раскрой. Введите имеющиеся остатки через пробел. Припуск в процентах добавляется к длине детали до прибавления запаса в миллиметрах.</p>
    <div className="plan-doc-settings">
      <Select label="Труба" value={key} options={[...stocks].map(([value,r])=>({value,label:[r.material,'Ø'+fmt(r.diameter)+(r.wall?' × '+fmt(r.wall):''),r.maker,r.series,r.type].filter(Boolean).join(' · ')}))} onChange={select}/>
      <Num label="Длина хлыста" value={length} min={1} suffix="мм" onChange={length=>patch({length})}/>
      <Num label="Доступно хлыстов" value={count} min={0} max={10000} onChange={n=>patch({count:Math.floor(n)})}/>
      <Num label="Ширина реза" value={kerf} min={0} step={.1} suffix="мм" onChange={kerf=>patch({kerf})}/>
      <Num label="Запас на деталь" value={reserve} min={0} suffix="мм" onChange={reserve=>patch({reserve})}/>
      <Num label="Доп. припуск" value={percent} min={0} max={100} step={.5} suffix="%" onChange={percent=>patch({percent})}/>
      <Txt label="Имеющиеся остатки, мм" value={scraps} placeholder="550 820 1900" onChange={scraps=>patch({scraps})}/>
    </div>
    {unused.some(d=>!Number.isFinite(d)||d<=0)&&<p className="route-warning">Проверьте длины остатков. Ошибочные значения пропущены.</p>}
    <p><strong>{purchased} хлыстов · {fmt(purchased*length/1000)} м</strong> · {distributed} деталей · {fmt(remains)} мм остатков · {fmt(waste)} мм на резы</p>
    {!!excluded&&<p className="route-warning">Исключено из раскроя · {excluded} шт. Проверьте статус строк {cut.ignored.map(r=>r.id).join(', ')}.</p>}
    {!!cut.missed.length&&<p className="route-warning">Нет места для {cut.missed.join(', ')}. Проверьте длину хлыста, количество и припуск.</p>}
    {!!cut.bars.length&&<div className="table-wrap"><table><thead><tr><th>Источник</th><th>Длина, мм</th><th>Позиция · заготовка с припуском, мм</th><th>Остаток, мм</th></tr></thead><tbody>
      {cut.bars.map((bar,i)=><tr key={i}><td>{i+1} · {bar.type==='bar'?'Хлыст':'Остаток'}</td><td>{fmt(bar.capacity)}</td><td>{bar.cuts.map((id,j)=>id+' · '+fmt(bar.pieces[j])).join(' / ')}</td><td>{fmt(bar.left)}</td></tr>)}
    </tbody></table></div>}
    <p className="hint">Подбор ограничен по числу вариантов. Абсолютный минимум отходов не гарантирован. Размеры для раскроя не заменяют проверку коллизий.</p>
  </details>
}
