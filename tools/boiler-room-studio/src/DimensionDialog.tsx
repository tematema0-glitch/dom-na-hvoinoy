import { useState } from 'react'
import { type ModelDimension,type Project,type Vec,fmt,pName } from './model'
import { dimensionGeometry } from './dimensionGeometry'
import { Modal,Select } from './ui'

type Layout = Pick<ModelDimension,'label'|'axis'|'lineOffset'|'labelOffset'|'hidden'|'labelShift'>

const axes=[{value:'',label:'Пространственная'},{value:'0',label:'По X · ширина'},{value:'1',label:'По Y · высота'},{value:'2',label:'По Z · глубина'}]
const number=(s:string)=>s.trim()?Number(s.replace(',','.')):NaN

export function DimensionDialog({p,d,close,save,resize,remove}:{
  p:Project;d:ModelDimension;close:()=>void;save:(layout:Layout)=>void
  resize:(layout:Layout,side:'a'|'b',value:number)=>void;remove:()=>void
}){
  const [name,setName]=useState(d.label??'Размер')
  const [axis,setAxis]=useState(d.axis)
  const [offset,setOffset]=useState((d.lineOffset??[0,0,0]).map(String))
  const [labelShift,setLabelShift]=useState(d.labelShift)
  const [along,setAlong]=useState(String(d.labelOffset??0))
  const [side,setSide]=useState<'a'|'b'>(d.b.unit?'b':'a')
  const [target,setTarget]=useState('')
  const [error,setError]=useState('')
  const {value,lost}=dimensionGeometry(p,{...d,axis})
  const movable=(['a','b'] as const).flatMap(id=>{
    const unit=p.units.find(u=>u.id===d[id].unit)
    return unit&&!unit.locked?[{value:id,label:(id==='a'?'Первая точка · ':'Вторая точка · ')+pName(unit)}]:[]
  })
  const chosen=movable.some(o=>o.value===side)?side:movable[0]?.value
  function layout():Layout{
    const lineOffset=offset.map(number) as Vec,labelOffset=number(along)
    if(![...lineOffset,labelOffset].every(n=>Number.isFinite(n)&&Math.abs(n)<=100000))throw new Error('Смещение должно быть числом от −100 000 до 100 000 мм.')
    return {label:name.trim()||'Размер',axis,lineOffset,labelOffset,labelShift}
  }
  function apply(move:boolean){
    try{
      if(move&&chosen)resize(layout(),chosen,number(target))
      else save(layout())
    }catch(e){setError(e instanceof Error?e.message:'Размер не изменён.')}
  }
  return <Modal title={d.guide?'Направляющая':'Закреплённый размер'} close={close}>
    {!d.guide&&<p className="dimension-current">Текущее значение <strong>{fmt(value)} мм</strong></p>}
    {lost&&<p className="hint" role="status">Привязка потеряна. Показаны последние сохранённые координаты.</p>}
    {d.locked?<p className="hint">Размер заблокирован. Разблокируйте его в дереве проекта.</p>:<>
      <label className="field"><span>Название</span><input value={name} onChange={e=>setName(e.target.value)} maxLength={70}/></label>
      {!d.guide&&<Select label="Проекция размера" value={axis===undefined?'':String(axis)} options={axes}
        onChange={v=>{setAxis(v===''?undefined:Number(v) as 0|1|2);setTarget('')}}/>}
      <details className="dim-layout"><summary>Расположение линии и подписи</summary>
        <p className="hint">Смещения влияют только на оформление.</p>
        <div className="fields-grid">{['X','Y','Z'].map((key,i)=><label className="field" key={key}>
          <span>Линия {key}, мм</span><input inputMode="decimal" value={offset[i]} onChange={e=>setOffset(offset.map((v,j)=>j===i?e.target.value:v))}/>
        </label>)}</div>
        {!!labelShift?.some(n=>n!==0)&&<button className="subtle" type="button" onClick={()=>setLabelShift([0,0,0])}>Сбросить положение подписи</button>}
        {!d.guide&&<label className="field"><span>Подпись вдоль линии, мм</span><input inputMode="decimal" value={along} onChange={e=>setAlong(e.target.value)}/></label>}
      </details>
      {!d.guide&&chosen&&!lost&&<form className="dimension-move" onSubmit={e=>{e.preventDefault();apply(true)}}>
        <Select label="Переместить" value={chosen} options={movable} onChange={v=>setSide(v as 'a'|'b')}/>
        <label className="field"><span>Новое значение, мм</span><input value={target} placeholder={fmt(value)} inputMode="decimal" onChange={e=>setTarget(e.target.value)}/></label>
        <button className="primary" type="submit" disabled={!target.trim()}>Предпросмотр перемещения</button>
      </form>}
      {!d.guide&&!chosen&&!lost&&<p className="hint">Числовое перемещение доступно для точки, закреплённой на оборудовании.</p>}
      {error&&<p role="alert" className="hint">{error}</p>}
      <div className="dialog-actions">
        <button className="subtle" onClick={()=>save({label:d.label,axis:d.axis,lineOffset:d.lineOffset,labelOffset:d.labelOffset,labelShift:d.labelShift,hidden:!d.hidden})}>{d.hidden?'Показать':'Скрыть'}</button>
        <button className="subtle" onClick={remove}>Удалить размер</button>
        <button className="subtle" onClick={()=>apply(false)}>Сохранить оформление</button>
      </div>
    </>}
  </Modal>
}
