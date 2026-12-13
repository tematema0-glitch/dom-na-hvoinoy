import { type Circuit, type Collector, type HeatPattern, type HeatSettings, type HeatZone, type HouseLevel, type HouseRoom, patternLabels } from './house'
import { type Point } from './model'
import { Num, Select, Txt } from './ui'
import { minimumBend, pipeProducts, productFor } from './floorKnowledge'
import { checkHeatSettings } from './floorRules'

const patterns=Object.entries(patternLabels).map(([value,label])=>({value,label}))
export const defaultPitchSteps=[75,100,125,150,200,250,300]
export function HeatFields({settings:s,update,advanced=true,layout=false,presets=defaultPitchSteps,stockOutside=false}:{
  settings:HeatSettings;update:(values:Partial<HeatSettings>)=>void;advanced?:boolean;layout?:boolean;presets?:number[];stockOutside?:boolean;
}){
  const n=(key:keyof HeatSettings,label:string,min:number,max:number,suffix='мм',step=1)=><Num key={key} label={label} value={Number(s[key]??10)} min={min} max={max} suffix={suffix} step={step} onChange={v=>update({[key]:v})}/>
  const product=productFor(s),minBend=minimumBend(s)
  return <>
    <Select label="Схема укладки" value={s.pattern} options={patterns} onChange={v=>update({pattern:v as HeatPattern})}/>

    <div className="fields-two">{n('step','Шаг укладки',20,2000)}{n('radius','Мин. радиус',1,1500)}</div>
    <div className="fields-two">{n('target','Полный предел',.1,800,'м',.1)}{n('count','Контуров (0 — авто)',0,20,'')}</div>
    <div className="plan-presets" aria-label="Шаг укладки">{presets.map(step=><button key={step} className={s.step===step?'active':''} onClick={()=>update({step})}>{step}</button>)}</div>
    {checkHeatSettings(s).filter(r=>r.severity==='block').map(r=><p key={r.id+r.message} className="plan-warning">{r.message}</p>)}
    {layout&&<div className="fields-two">{n('diameter','Наружный Ø',6,100)}{n('outer','Наружный отступ',0,1500)}{n('inner','Внутренний отступ',0,1500)}{n('angle','Предпочтительный угол',-180,180,'°')}</div>}
    {advanced&&<details className="plan-details"><summary>{stockOutside?'Труба и ограничения':'Труба, отступы и запас'}</summary>
      <Select label="Материал" value={s.material} options={['PEX','PE-RT']} onChange={v=>update({material:v as HeatSettings['material']})}/>
      <Select label="Серия трубы" value={s.product??''} options={[{value:'',label:'Параметры заданы вручную'},...pipeProducts.map(p=>({value:p.id,label:p.name}))]}
        onChange={value=>update({product:value||undefined,bendMethod:'hand'})}/>
      {product?.supportedFactor&&<Select label="Способ изгиба" value={s.bendMethod??'hand'} options={[{value:'hand',label:'Вручную'},{value:'supported',label:'С указанным приспособлением'}]} onChange={v=>update({bendMethod:v as HeatSettings['bendMethod']})}/>}
      {product&&<p className="hint">{product.conditions}{minBend?' Минимум для выбранной трубы '+minBend+' мм.':''} {product.source.url&&<a href={product.source.url} target="_blank" rel="noreferrer">Паспорт или руководство</a>}</p>}
      {minBend&&minBend>s.radius?<button className="subtle" onClick={()=>update({radius:minBend})}>Задать радиус {minBend} мм</button>:null}
      <label className="toggle-row">Применять ГОСТ Р 70834 в проекте<input type="checkbox" checked={!!s.gost70834} onChange={e=>update({gost70834:e.target.checked||undefined})}/></label>
      <div className="fields-two">{!layout&&n('diameter','Наружный Ø',6,100)}{n('tubeWall','Стенка',.1,(s.diameter-.1)/2,'мм',.1)}</div>
      <div className="plan-presets" aria-label="Диаметр трубы">{[16,17,20].map(diameter=><button key={diameter} className={s.diameter===diameter?'active':''} onClick={()=>update({diameter})}>Ø{diameter}</button>)}</div>
      {!layout&&<div className="fields-two">{n('outer','Наружный отступ',0,1500)}{n('inner','Внутренний отступ',0,1500)}</div>}
      {!stockOutside&&<><div className="fields-two">{n('spool','Бухта',.1,1000,'м',.1)}{n('reserve','Монтажный запас',0,100,'м',.1)}</div>
      <div className="plan-presets" aria-label="Длина бухты">{[100,200,240,300,500].map(spool=><button key={spool} className={s.spool===spool?'active':''} onClick={()=>update({spool})}>{spool} м</button>)}</div></>}
      {n('shortLoop','Предупреждать о контурах короче',0,100,'м',1)}
      <Select label="Короткие зоны" value={s.shortPolicy??'merge'} options={[{value:'merge',label:'Предпочитать объединение'},{value:'allow',label:'Допускать отдельный контур'}]}
        onChange={v=>update({shortPolicy:v as HeatSettings['shortPolicy']})}/>
      <div className="fields-two">{!layout&&n('angle','Угол укладки',-180,180,'°')}{n('height','Отметка оси',0,600)}</div>
      {!layout&&<label className="toggle-row">Ограничивать ручной контур этим пределом<input type="checkbox" checked={s.hard} onChange={e=>update({hard:e.target.checked})}/></label>}
      <Select label="Изменение шага" value={s.pitch} options={[{value:'fixed',label:'Фиксированный шаг'},{value:'range',label:'Диапазон шага'}]} onChange={pitch=>update({pitch:pitch as HeatSettings['pitch']})}/>
      {s.pitch==='range'&&<div className="fields-two">{n('minStep','Мин. шаг',20,2000)}{n('maxStep','Макс. шаг',s.minStep,2000)}</div>}
    </details>}
  </>
}
export function CollectorFields({c,update,remove}:{c:Collector;update:(k:Partial<Collector>)=>void;remove:()=>void}){
  return <div className="plan-field-stack">
    <Txt label="Обозначение" value={c.name} onChange={name=>update({name:name.trim()||c.name})}/>
    <div className="fields-two"><Num label="Пар подключений" value={c.ways} min={1} max={24} onChange={ways=>update({ways:Math.round(ways)})}/><Num label="Межосевое" value={c.spacing} min={30} max={500} suffix="мм" onChange={spacing=>update({spacing})}/></div>
    <div className="fields-two"><Num label="Высота подачи" value={c.height} min={0} max={2500} suffix="мм" onChange={height=>update({height})}/><Num label="Высота обратки" value={c.returnHeight??c.height} min={0} max={2500} suffix="мм" onChange={returnHeight=>update({returnHeight})}/></div>
    <Num label="Межосевое гребёнок на плане" value={c.barGap} min={30} max={650} suffix="мм" onChange={barGap=>update({barGap})}/>
    <div className="fields-two"><Num label="Положение X" value={c.at[0]} suffix="мм" onChange={x=>update({at:[x,c.at[1]]})}/><Num label="Положение Z" value={c.at[1]} suffix="мм" onChange={z=>update({at:[c.at[0],z]})}/></div>
    <div className="fields-two"><Num label="Ориентация" value={c.angle} min={-360} max={360} suffix="°" onChange={angle=>update({angle})}/><Num label="Диаметр подключения" value={c.diameter} min={6} max={80} suffix="мм" onChange={diameter=>update({diameter})}/></div>
    <div className="fields-two"><Txt label="Тип резьбы / размер" value={c.thread} onChange={thread=>update({thread})}/><Num label="Закупочная цена" value={c.price??0} min={0} suffix="₽" onChange={price=>update({price})}/></div>
    {([['cabinet','Коллекторный шкаф'],['meters','Расходомеры'],['servo','Сервоприводы'],['reversed','Поменять гребёнки местами']] as const).map(([key,label])=><label className="toggle-row" key={key}>{label}<input type="checkbox" checked={!!c[key]} onChange={e=>update({[key]:e.target.checked})}/></label>)}
    <button className="subtle" onClick={remove}>Удалить коллектор</button>
  </div>
}
export function PlanCoordinates({points,update}:{points:Point[];update:(next:Point[])=>void}){
  return <div className="plan-coords">{points.slice(0,300).map((point,i)=><div className="fields-two" key={i}>
    <Num label={(i+1)+'. X'} value={point[0]} suffix="мм" onChange={x=>update(points.map((p,j)=>j===i?[x,p[1]]:p))}/>
    <Num label={(i+1)+'. Z'} value={point[1]} suffix="мм" onChange={z=>update(points.map((p,j)=>j===i?[p[0],z]:p))}/>
  </div>)}</div>
}
