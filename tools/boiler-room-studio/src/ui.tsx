import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Box, ChevronDown, CircleGauge, Component, Droplets, Fan, Flame, GitBranch, Pipette, PlugZap, Search, ThermometerSun, Wrench, X } from 'lucide-react'
import { type Item, fmt } from './model'
import type { CatalogItem } from './productCatalog'
export function IconButton({label,children,onClick,active,disabled,className=''}:{label:string;children:ReactNode;onClick:()=>void;active?:boolean;disabled?:boolean;className?:string}){
  return <button type="button" title={label} aria-label={label} aria-pressed={active} onClick={onClick} disabled={disabled} className={'icon-btn '+(active?'active ':'')+className}>{children}</button>
}
export function Num({label,value,min,max,step=1,onChange,suffix,precision}:{label:string;value:number;min?:number;max?:number;step?:number;onChange:(n:number)=>void;suffix?:string;precision?:number}){
  const control=useRef<HTMLInputElement>(null)
  const format=(n:number)=>String(precision===undefined?n:Number(n.toFixed(precision)))
  const display=format(value)
  useEffect(()=>{if(control.current&&document.activeElement!==control.current)control.current.value=display},[display])
  return <label className="field"><span>{label}</span><span className="input-wrap"><input ref={control} type="number" min={min} max={max} step={step} defaultValue={display} onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur()}} onBlur={e=>{
    if(e.currentTarget.value===display)return
    const n=e.currentTarget.valueAsNumber
    const v=Number.isFinite(n)?Math.min(max??Infinity,Math.max(min??-Infinity,n)):value
    if(v!==value)onChange(v)
    // Show committed props until a change is accepted (some edits require confirmation).
    e.currentTarget.value=display
  }}/>{suffix&&<small>{suffix}</small>}</span></label>
}
export function Txt({label,value,onChange,placeholder,type='text'}:{label:string;value:string;onChange:(v:string)=>void;placeholder?:string;type?:string}){
  return <label className="field"><span>{label}</span><input type={type} key={value} defaultValue={value} placeholder={placeholder} onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur()}} onBlur={e=>{if(e.target.value!==value)onChange(e.target.value)}}/></label>
}
export function Select({label,value,options,onChange}:{label:string;value:string;options:(string|{value:string;label:string})[];onChange:(k:string)=>void}){
  return <label className="field"><span>{label}</span><span className="select-wrap"><select value={value} onChange={e=>onChange(e.target.value)}>{options.map(o=>typeof o==='string'?<option key={o}>{o}</option>:<option key={o.value} value={o.value}>{o.label}</option>)}</select><ChevronDown size={13}/></span></label>
}
export function Section({name,children}:{name:string;children:ReactNode}){
  return <section className="panel-section"><h3>{name}</h3>{children}</section>
}
export function Modal({title,close,children,wide,footer}:{title:string;close:()=>void;children:ReactNode;wide?:boolean;footer?:ReactNode}){
  const ref=useRef<HTMLDialogElement>(null)
  useEffect(()=>{const d=ref.current;d?.showModal();return()=>d?.close()},[])
  return <dialog className={'modal'+(wide?' modal-wide':'')+(footer?' modal-with-footer':'')} ref={ref} onCancel={e=>{e.preventDefault();close()}} onClick={e=>{if(e.target===e.currentTarget)close()}}>
    <div className="modal-inner"><header><h2>{title}</h2><IconButton label="Закрыть" onClick={close}><X size={20}/></IconButton></header>
      <div className="modal-content">{children}</div>{footer&&<footer className="modal-footer">{footer}</footer>}
    </div>
  </dialog>
}
export const categoryIcons=[Flame,Droplets,GitBranch,Pipette,CircleGauge,Wrench,Component,PlugZap,Box]
export function Thumb({item}: {item:Item}){
  const holder=useRef<HTMLSpanElement>(null)
  const [thumbnail,setThumbnail]=useState('')
  useEffect(()=>{
    setThumbnail('')
    const target=holder.current
    if(!target||item.image||item.asset)return
    let stale=false
    const observer=new IntersectionObserver(([entry])=>{
      if(!entry.isIntersecting)return
      observer.disconnect()
      void import('./thumbnails').then(({equipmentThumbnail})=>{
        if(!stale){const src=equipmentThumbnail(item);if(src)setThumbnail(src)}
      }).catch(()=>{})
    })
    observer.observe(target)
    return ()=>{stale=true;observer.disconnect()}
  },[item.id,item.image,item.asset,item.size.join('/'),item.config])
  if(item.image||thumbnail)return <span className="thumb" ref={holder}><img draggable={false} alt="" src={item.image||thumbnail}/></span>
  const Icon=item.shape==='pump'?Fan:item.shape==='gauge'?CircleGauge:item.shape==='entry'?PlugZap:item.shape==='fitting'?Component:item.shape==='valve'?GitBranch:item.shape==='machine'?ThermometerSun:Box
  const geometric=['boiler','cascade','tank','column','filter','group','separator','manifold'].includes(item.shape)
  return <span className="thumb" ref={holder} style={{'--part':item.color} as React.CSSProperties}>
    {geometric?<i className={'mini mini-'+item.shape}><b/><em/></i>:<Icon size={21} strokeWidth={1.35}/>}
  </span>
}
export function ItemPreview({item}:{item:CatalogItem}){
  const origin=item.sourceInfo?.grade==='C'?'C · По габаритам':item.sourceInfo?.grade==='D'?'D · Предварительно':item.verified?item.maker:'Универсальная модель'
  return <div className="item-preview"><Thumb item={item}/><div><strong>{item.name}</strong><span>{origin}</span><code>{item.size.map(fmt).join(' × ')} мм</code></div></div>
}
export function SearchBox({value,onChange}:{value:string;onChange:(s:string)=>void}){
  return <label className="search"><Search size={16}/><input value={value} onChange={e=>onChange(e.target.value)} placeholder="Поиск по каталогу" aria-label="Поиск по каталогу"/>{value&&<IconButton label="Очистить поиск" onClick={()=>onChange('')}><X size={13}/></IconButton>}</label>
}
export function fileData(file:File){
  return new Promise<string>((resolve,reject)=>{
    const f=new FileReader();f.onload=()=>resolve(String(f.result));f.onerror=()=>reject(f.error);f.readAsDataURL(file)
  })
}
