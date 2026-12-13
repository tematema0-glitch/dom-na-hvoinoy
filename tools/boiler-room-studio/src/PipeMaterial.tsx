import { materials, segmentDiameter, universalPress, type Pipe } from './model'
import { connectionTypes, standardPress } from './connections'
import { inoxPipe, inoxSource, inoxSystem, isInox } from './valtecInox'
import { Num, Select, Txt } from './ui'

export function PipeMaterial({pipe,update}:{pipe:Pipe;update:(patch:Partial<Pipe>)=>void}){
  const profile=isInox(pipe)
  const sizes=[...new Set(pipe.points.slice(1).map((_,i)=>segmentDiameter(pipe,i)))]
  const change=(material:string,joint:string)=>{
    const system=pipe.system===inoxSystem&&!standardPress({...pipe,material,joint})?universalPress:pipe.system
    update({system,material,joint,smart:true})
  }
  return <>
    <div className="paired">
      <Select label="Материал" value={pipe.material} options={[...new Set([pipe.material,...materials])]} onChange={material=>change(material,pipe.joint)}/>
      <Select label="Соединение" value={pipe.joint} options={[...new Set([pipe.joint,...connectionTypes.filter(v=>!['Произвольное','Свободный'].includes(v))])]} onChange={joint=>change(pipe.material,joint)}/>
    </div>
    {profile&&<>
      {sizes.map(d=>{
        const c=inoxPipe(d)
        return <p className={c&&!c.reason?'hint':'route-warning'} key={d}>
          {c?'Ø'+d+' × '+c.wall+' мм · '+c.sku+' · хлыст 4 м':'Нет паспортных размеров Ø'+d}
          {c?.reason&&' · '+c.reason+'. Уточните посадку.'}
        </p>
      })}
      <a className="reference-link" target="_blank" rel="noreferrer" href={inoxSource}>Паспорт VALTEC 0526 · §4 и §5.8</a>
    </>}
    {pipe.system===inoxSystem&&!profile&&<p className="route-warning">Профиль VALTEC требует пресс-соединений и нержавеющей стали.</p>}
    {!standardPress(pipe)&&<p className="hint">Внешний размер задаётся отдельно от DN. Без своих паспортов соединителей монтажная длина предварительная.</p>}
    <details className="detail">
      <summary>DN и параметры трубы</summary>
      <div className="paired"><Num label="DN · 0 неизвестно" min={0} value={pipe.dn??0} onChange={dn=>update({dn})}/>
        {!profile&&<Num label="Стенка · 0 неизвестно" value={pipe.wallThickness??0} step={.1} suffix="мм" min={0} onChange={v=>update({wallThickness:v||undefined})}/>}
      </div>
      {!profile&&<>
        <div className="paired"><Txt label="Производитель" value={pipe.maker} onChange={maker=>update({maker})}/>
          <Txt label="Серия" value={pipe.series} onChange={series=>update({series})}/></div>
        <Txt label="Источник размеров" value={pipe.wallSource??''} onChange={wallSource=>update({wallSource})}/>
      </>}
    </details>
  </>
}
