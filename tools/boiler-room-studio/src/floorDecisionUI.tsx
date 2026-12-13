import { useState } from 'react'
import { balanceScopes, type BalanceOptions, type BalanceScope } from './floorBalance'
import { knowledge, knowledgeRevision, type RuleKind } from './floorKnowledge'
import { makeInstallerProfile, type InstallerProfile } from './floorProfiles'
import { type HeatSettings } from './house'
import type { FloorProfile } from './floorEngine'
import { Num, Select, Txt } from './ui'
import { uid } from './model'

const ruleKinds:Record<RuleKind,string>={
  standard:'Нормативные документы',manufacturer:'Ограничения производителей',practice:'Монтажные рекомендации',preference:'Предпочтения проекта',
}
export function KnowledgeBook(){
  const [kind,setKind]=useState<RuleKind>('manufacturer')
  return <div className="plan-field-stack">
    <Select label="Раздел базы" value={kind} options={Object.entries(ruleKinds).map(([value,label])=>({value,label}))} onChange={v=>setKind(v as RuleKind)}/>
    <small className="hint">Локальная редакция {knowledgeRevision}</small>
    {knowledge.filter(r=>r.kind===kind).map(r=><details className="plan-details knowledge-rule" key={r.id}>
      <summary>{r.purpose}</summary>
      <dl><dt>Применимость</dt><dd>{r.applies}</dd><dt>Допустимые значения</dt><dd>{r.allowed}</dd>
        <dt>Рекомендация</dt><dd>{r.recommended}</dd><dt>Исключения</dt><dd>{r.exceptions}</dd>
        <dt>Результат проверки</dt><dd>{r.consequence}</dd></dl>
      <small>{r.id} · приоритет {r.priority} · {r.check==='automatic'?'Проверка модели':r.check==='strategy'?'Выбор трассы':'Проверить вручную'}</small>
      <p>{r.source.document} · {r.source.edition} · {r.source.section}{r.source.url&&<> · <a href={r.source.url} target="_blank" rel="noreferrer">Источник</a></>}</p>
    </details>)}
  </div>
}

export function BalanceFields({value,update}:{value:BalanceOptions;update:(value:BalanceOptions)=>void}){
  return <div className="plan-field-stack">
    <Select label="Выравнивать длины" value={value.scope} options={Object.entries(balanceScopes).map(([value,label])=>({value,label}))}
      onChange={v=>update({...value,scope:v as BalanceScope})}/>
    <div className="fields-two">
      <Num label="Разница не более" value={value.tolerance} min={.1} max={50} step={.1} suffix="м" onChange={tolerance=>update({...value,tolerance})}/>
      <Num label="Цель (0 — авто)" value={value.target??0} min={0} max={800} step={.1} suffix="м" onChange={v=>update({...value,target:v>0?v:undefined})}/>
    </div>
    <div className="plan-presets" aria-label="Допуск выравнивания">{[.5,1,2,5].map(tolerance=><button key={tolerance}
      className={value.tolerance===tolerance?'active':''} onClick={()=>update({...value,tolerance})}>{tolerance} м</button>)}</div>
  </div>
}

export function InstallerProfiles({profiles,settings,balance,priority,presets,load,save,remove,setPresets}:{
  profiles:InstallerProfile[];settings:HeatSettings;balance:BalanceOptions;priority:FloorProfile;presets:number[];
  load:(p:InstallerProfile)=>void;save:(p:InstallerProfile)=>void;remove:(id:string)=>void;setPresets:(steps:number[])=>void;
}){
  const [active,setActive]=useState(''),[name,setName]=useState(''),[stepList,setStepList]=useState<string>()
  const found=profiles.find(r=>r.id===active)
  return <details className="plan-details">
    <summary>Профили монтажника</summary>
    <Select label="Сохранённый профиль" value={found?.id??''} options={[{value:'',label:'Новый профиль'},...profiles.map(p=>({value:p.id,label:p.name}))]}
      onChange={id=>{setActive(id);setStepList(undefined);const p=profiles.find(q=>q.id===id);setName(p?.name??'');if(p)load(p)}}/>
    <Txt label="Название профиля" value={name} onChange={setName}/>
    <Txt label="Шаги, мм через пробел" value={stepList??presets.join(' ')} onChange={v=>{
      setStepList(v)
      setPresets([...new Set(v.split(/[;,\s]+/).map(Number).filter(n=>n>=20&&n<=2000))].slice(0,16))
    }}/>
    <div className="split">
      <button className="primary" disabled={!name.trim()} onClick={()=>{
        const id=found?.id??uid()
        save(makeInstallerProfile(id,name.trim(),settings,presets,balance,priority));setActive(id)
      }}>Сохранить профиль</button>
      {found&&<button className="subtle" onClick={()=>{if(confirm('Удалить профиль «'+found.name+'»?')){remove(found.id);setActive('');setName('')}}}>Удалить профиль</button>}
    </div>
  </details>
}
