import {useMemo,useRef,useState} from 'react'
import {CircleHelp, FilePlus2, FileSpreadsheet, Plus, SlidersHorizontal, Star, X} from 'lucide-react'
import {catalog,categories,fmt,uid,type Item,type Project} from './model'
import {useStore} from './storage'
import {Modal, SearchBox, Thumb} from './ui'
import {download} from './documents'
import {readCatalog,sampleCSV,type CatalogImport} from './catalogImport'
import {
  itemIndex,myBoiler,personalNotes,productCatalog,productGroups,records,searchMatches,sourceKey,sourceName,
  sourceURL,stockIndex,verifiedOn,type CatalogItem,type SourceRecord
} from './productCatalog'
import './productCatalog.css'

type Props={
  library:Item[];onAdd:(i:Item)=>void;onLibrary:()=>void;tab:string;setTab:(s:string)=>void
  commit:(fn:(p:Project)=>void)=>void
}
type Selection={id:string;item:CatalogItem;index:string}|{id:string;stock:SourceRecord;index:string}

const groups:Record<string,(i:Item)=>boolean>={
  'Насосные группы':i=>i.shape==='group','Насосы':i=>i.shape==='pump',
  'Коллекторы':i=>['manifold','separator'].includes(i.shape),'Баки':i=>i.shape==='tank',
}
const prepared=(item:CatalogItem):Selection=>({item,id:item.id,index:itemIndex(item)})
const generic=[...myBoiler,...catalog,...productCatalog].map(prepared)
const references:Selection[]=records.flatMap((stock,i)=>stock.size?[]:[{stock,id:sourceKey(stock),index:stockIndex[i]}])
const totalByGroup=productGroups.map((_,i)=>records.filter(r=>r.category===i+1).length)
const category=(v:Selection)=>'item' in v?v.item.sourceInfo?.category:v.stock.category
const maker=(v:Selection)=>('item' in v?v.item:v.stock).maker||'Без марки'
const title=(v:Selection)=>'item' in v?v.item.name:sourceName(v.stock)
const size=(i:Item)=>i.size.map(fmt).join(' × ')+' мм'
const unit=(r:SourceRecord)=>[52,59].includes(r.category)?'м':'шт.'
const personalGroup='Моя котельная'
const userGroup='Моя библиотека'
const all='Все позиции'
const loadIds=(key:string):string[]=>{
  try{const v=JSON.parse(localStorage.getItem('brs-catalog-'+key)??'[]');return Array.isArray(v)?v.filter(x=>typeof x==='string'):[]}catch{return []}
}
function persist(key:string,next:string[]){try{localStorage.setItem('brs-catalog-'+key,JSON.stringify(next))}catch{}}
function portrait(v:Selection){
  if('stock' in v)return <FileSpreadsheet size={22} className="cb-file"/>
  return <Thumb item={v.item}/>
}

function description(v:Selection){
  const item='item' in v?v.item:null
  const stock='stock' in v?v.stock:null
  const meta=item?.sourceInfo
  const cat=category(v)
  const url=stock?sourceURL(stock):item?.url
  const lines=[
    ['Раздел',cat?productGroups[cat-1]:item?.group],
    ['Производитель',maker(v)],['Серия',meta?.series||stock?.series],['Артикул',item?.sku||stock?.sku],
    ['Исполнение',meta?.spec||stock?.spec],
    ['Ш × В × Г',item?size(item):undefined],['Подключения',item?item.ports.length?item.ports.map(p=>[p.name,'Ø'+fmt(p.diameter),p.thread,p.type].filter(Boolean).join(' · ')).join('\n'):'Положения не заданы':undefined],
    ['Проверка источника',stock?verifiedOn:meta?.checked],
  ]
  return <section className="cb-sheet" key={v.id}>
    <h3>{portrait(v)}{title(v)}</h3>
    <p>{stock?'Только для спецификации. Габариты и координаты подключений не проверены.':meta?.grade==='C'?'C · Приближённый корпус по каталожным габаритам':'D · Предварительная геометрия'}</p>
    {meta?.note&&<p>{meta.note}</p>}
    {item?.mountingReferences?.length?<details><summary>Подтверждённые оси и соединения</summary>
      <dl>{item.mountingReferences.map(ref=><div key={ref.id}><dt>{ref.name}</dt><dd>{[
        ref.connection,ref.x!==undefined?'X '+fmt(ref.x)+' мм':'',ref.z!==undefined?'Z '+fmt(ref.z)+' мм':'',
        ref.spacing!==undefined?'Межосевое '+fmt(ref.spacing)+' мм':''
      ].filter(Boolean).join(' · ')}</dd></div>)}</dl>
    </details>:null}
    <dl>{lines.map(([k,value])=>value?<div key={k}><dt>{k}</dt><dd>{value}</dd></div>:null)}</dl>
    {url&&/^https?:\/\//i.test(url)&&<a href={url} target="_blank" rel="noopener noreferrer">Открыть источник ↗</a>}
  </section>
}

export function ProductBrowser({library,onAdd,onLibrary,tab,setTab,commit}:Props){
  const importFile=useStore(s=>s.importFile), saveItem=useStore(s=>s.saveItem)
  const [query,setQuery]=useState(''), [section,setSection]=useState(personalGroup)
  const [brand,setBrand]=useState(''),[diameter,setDiameter]=useState(''),[type,setType]=useState('')
  const [favorite,setFavorite]=useState(()=>loadIds('favorites')), [recent,setRecent]=useState(()=>loadIds('recent'))
  const [history,setHistory]=useState(()=>loadIds('history'))
  const [details,showDetails]=useState<Selection>(),[pin,setPin]=useState<Selection>()
  const [preview,setPreview]=useState<CatalogImport>(),[message,notify]=useState('')
  const [showImport,setShowImport]=useState(false),[filters,setFilters]=useState(false),[limit,setLimit]=useState(24)
  const body=useRef<HTMLDivElement>(null)
  const pool=useMemo(()=>[...library.map(prepared),...generic,...references],[library])
  const brands=useMemo(()=>Array.from(new Set(pool.map(maker))).sort(),[pool])
  const diameters=useMemo(()=>Array.from(new Set(pool.flatMap(v=>'item' in v?v.item.ports.map(port=>port.diameter):[]))).sort((a,b)=>a-b),[pool])
  const visible=useMemo(()=>{
    const source=pool.filter(v=>{
      if(brand&&maker(v)!==brand)return false
      if(type==='stock'&&'item' in v||type==='model'&&'stock' in v)return false
      if(diameter&&('stock' in v||!v.item.ports.some(pin=>pin.diameter===Number(diameter))))return false
      if(query&&!searchMatches(v.index,query))return false
      if(tab==='favorite')return favorite.includes(v.id)
      if(tab==='recent')return recent.includes(v.id)
      if(tab==='frequent')return history.includes(v.id)
      if(section===all)return true
      if(section==='3D')return 'item' in v&&v.item.sourceInfo?.grade==='C'
      if(section===userGroup)return library.some(i=>i.id===v.id)
      if(Number(section)>0)return category(v)===Number(section)
      return 'item' in v&&(groups[section]?.(v.item)??v.item.group===section)
    })
    if(tab==='frequent'){
      const counts=new Map<string,number>()
      history.forEach(id=>counts.set(id,(counts.get(id)??0)+1))
      source.sort((a,b)=>counts.get(b.id)!-counts.get(a.id)!)
    }
    if(tab==='recent')source.sort((a,b)=>recent.indexOf(a.id)-recent.indexOf(b.id))
    return source
  },[pool,library,history,recent,favorite,section,query,brand,diameter,tab,type])

  function reset(){
    setLimit(24)
    if(body.current)body.current.scrollTop=0
    notify('')
  }
  function changeGroup(next:string){
    reset()
    setTab('catalog')
    setSection(next)
    if(query&&!visible.length)setQuery('')
  }
  function toggle(id:string){
    const values=favorite.includes(id)?favorite.filter(x=>x!==id):[id,...favorite]
    setFavorite(values);persist('favorites',values)
  }
  function track(id:string){
    const values=[id,...recent.filter(x=>x!==id)].slice(0,30)
    setRecent(values);persist('recent',values)
    const next=[id,...history].slice(0,400)
    setHistory(next);persist('history',next)
  }
  function add(row:Selection){
    track(row.id)
    showDetails(undefined)
    if('item' in row)return onAdd(row.item)
    const r=row.stock
    const name=sourceName(r)+' · '+r.sku+(r.spec?' · '+r.spec:'')
    commit(d=>{
      const entry=d.extras.find(e=>e.name===name&&e.unit===unit(r))
      if(entry)entry.qty++
      else d.extras.push({id:uid(),name,unit:unit(r),qty:1,category:'Расходные материалы',price:0})
    })
    notify('В спецификацию добавлено 1 '+unit(r)+' · '+r.sku)
  }
  function save(item:CatalogItem){
    const stored=library.find(i=>item.sku&&item.maker?i.sku===item.sku&&item.maker===i.maker:i.name===item.name)
    if(!stored)saveItem({...structuredClone(item),group:userGroup,id:uid()})
    showDetails(undefined)
    notify(stored?'Изделие уже есть в вашей библиотеке':'Сохранено в «Моя библиотека»')
  }
  async function parse(file:File){
    try{
      if(file.size>15*1024*1024)throw Error('Файл больше 15 МБ. Разделите его на части.')
      setPreview(readCatalog(await file.text(),file.name.toLowerCase().endsWith('.csv')?'csv':'json',library))
    }catch(error){
      setPreview({items:[],errors:[error instanceof Error?error.message:'Ошибка чтения файла'],duplicates:0,added:0,updated:0})
    }
  }
  const shortcuts=[['favorite','Избранное'],['recent','Недавние'],['frequent','Частые']]
  const comparing=pin&&details&&pin.id!==details.id
  const hasFilters=Boolean(brand||diameter||type)
  return <>
    <div className="catalog-search cb-search">
      <div className="cb-inline">
        <SearchBox value={query} onChange={s=>{reset();setQuery(s);if(s&&!query){setSection(all);setTab('catalog')}}}/>
        <button title="Фильтры каталога" aria-label="Фильтры каталога" className={filters||hasFilters?'chosen':''} aria-expanded={filters} onClick={()=>setFilters(!filters)}><SlidersHorizontal size={16}/></button>
      </div>
      <select aria-label="Категория оборудования" value={tab==='catalog'?section:tab} onChange={e=>{
        if(shortcuts.some(([id])=>id===e.target.value)){reset();setTab(e.target.value)}
        else changeGroup(e.target.value)
      }}>
        <option>{personalGroup}</option>
        <option value={userGroup}>{userGroup} · {library.length}</option>
        <option>{all}</option>
        <option value="3D">По габаритам · {productCatalog.length}</option>
        {shortcuts.map(([id,text])=><option key={id} value={id}>{text}</option>)}
        <optgroup label="Модели и шаблоны">{[...categories.filter(g=>g!==userGroup),...Object.keys(groups)].map(g=><option key={g}>{g}</option>)}</optgroup>
        <optgroup label="Артикулы производителей">{productGroups.map((name,i)=>totalByGroup[i]>0?<option key={name} value={i+1}>{name} · {totalByGroup[i]}</option>:null)}</optgroup>
      </select>
    </div>
    <div className="sidebar-body cb-body" ref={body}>
      {filters&&<div className="cb-filters">
        <select aria-label="Производитель" value={brand} onChange={e=>{reset();setBrand(e.target.value)}}><option value="">Все производители</option>{brands.map(b=><option key={b}>{b}</option>)}</select>
        <select aria-label="Диаметр патрубка в каталоге" value={diameter} onChange={e=>{reset();setDiameter(e.target.value)}}><option value="">Любой патрубок</option>{diameters.map(n=><option key={n} value={n}>Ø {fmt(n)} мм</option>)}</select>
        <select aria-label="Наличие модели" value={type} onChange={e=>{reset();setType(e.target.value)}}><option value="">Все типы данных</option><option value="model">С 3D-моделью</option><option value="stock">Только спецификация</option></select>
        <button className="subtle" onClick={()=>{reset();setBrand('');setDiameter('');setType('');setFilters(false)}}>Сбросить фильтры</button>
      </div>}
      {pin&&<button className="cb-msg" onClick={()=>setPin(undefined)}>Сравнить с «{title(pin)}» · откройте другую карточку <X size={13}/></button>}
      {message&&<button className="cb-msg" role="status" onClick={()=>notify('')}>{message} <X size={13}/></button>}
      <div className="item-list">
        {tab==='catalog'&&section===personalGroup&&<details className="cb-notes"><summary>Что нужно уточнить</summary>{personalNotes.map(n=><p key={n}>{n}</p>)}</details>}
        <p className="upper">{query?'Результаты':'Позиции'} <span>{visible.length}</span></p>
        {visible.slice(0,limit).map(v=>{
          const liked=favorite.includes(v.id)
          const item='item' in v?v.item:null
          const pick=item?'Разместить '+item.name:'Добавить в спецификацию '+title(v)
          const grade=item?.sourceInfo?.grade??'D'
          return <div key={v.id} className="cb-card">
            <button type="button" className="item" title={pick} aria-label={pick} draggable={!!item}
              onDragStart={e=>{
                if(!item){e.preventDefault();return}
                e.dataTransfer.effectAllowed='copy'
                e.dataTransfer.setData('application/x-brs-item',JSON.stringify(item))
              }}
              onDragEnd={e=>{if(e.dataTransfer.dropEffect==='copy')track(v.id)}}
              onClick={()=>add(v)}>
              {portrait(v)}
              <span className="item-info">
                <strong>{title(v)}</strong>
                <small>{'stock' in v?[v.stock.sku,v.stock.spec].filter(Boolean).join(' · '):size(v.item)}</small>
                <small className={'cb-grade '+(grade==='C'?'cb-grade-c':'')}>{item?grade==='C'?'C · По габаритам':'D · Предварительно':'+ В спецификацию'}</small>
              </span>
            </button>
            <div className="cb-actions">
              <button aria-pressed={liked} title={liked?'Убрать из избранного':'В избранное'} aria-label={liked?'Убрать из избранного':'В избранное'} className={liked?'chosen':''} onClick={()=>toggle(v.id)}><Star size={15} fill={liked?'currentColor':'none'}/></button>
              <button title="Карточка и сравнение" aria-label={'Карточка '+title(v)} onClick={()=>showDetails(v)}><CircleHelp size={16}/></button>
            </div>
          </div>
        })}
        {visible.length>limit&&<button className="subtle full" onClick={()=>setLimit(n=>n+24)}>Показать ещё {Math.min(24,visible.length-limit)}</button>}
        {!visible.length&&<><p className="hint">Совпадений нет.</p><button className="subtle full" onClick={()=>{reset();setSection(all);setTab('catalog');setQuery('');setBrand('');setDiameter('');setType('')}}>Показать всё</button></>}
      </div>
    </div>
    <div className="catalog-footer cb-inline">
      <button className="subtle" onClick={onLibrary}><Plus size={15}/> Своё изделие</button>
      <button className="subtle" title="Импорт CSV или JSON" aria-label="Импорт CSV или JSON" onClick={()=>{setPreview(undefined);setShowImport(true)}}><FilePlus2 size={16}/></button>
    </div>
    {details&&<Modal title={comparing?'Сравнение':'Карточка изделия'} wide={!!comparing} close={()=>showDetails(undefined)} footer={<>
      <button className="subtle" onClick={()=>{setPin(pin?.id===details.id?undefined:details);showDetails(undefined)}}>{pin?.id===details.id?'Снять сравнение':'Сравнить'}</button>
      {'item' in details&&!library.some(i=>i.id===details.id)&&<button className="subtle" onClick={()=>save(details.item)}>В мою библиотеку</button>}
      <button className="primary" onClick={()=>add(details)}>{'item' in details?'Разместить':'В спецификацию · 1 '+unit(details.stock)}</button>
    </>}>
      <div className="cb-sheets">{comparing&&description(pin!)}{description(details)}</div>
    </Modal>}
    {showImport&&<Modal title="Импорт в мою библиотеку" close={()=>setShowImport(false)} footer={<>
      <button className="subtle" onClick={()=>setShowImport(false)}>Отмена</button>
      <button className="primary" disabled={!preview?.items.length} onClick={()=>{
        if(!preview?.items.length)return
        importFile({projects:[],library:preview.items})
        setShowImport(false)
        changeGroup(userGroup)
        setQuery('');setBrand('');setType('');setDiameter('')
        notify('Записано изделий · '+preview.items.length)
      }}>Применить {preview?.items.length||''}</button>
    </>}>
      <div className="cb-import">
        <p>CSV в UTF-8 или массив JSON. Габариты в мм, порядок Ш × В × Г. Поле base задаёт тип корпуса. Координаты патрубков можно указать в массиве ports в JSON.</p>
        <button className="subtle" onClick={()=>download('\uFEFF'+sampleCSV,'Образец.csv','text/csv;charset=utf-8')}>Скачать пример CSV</button>
        <details><summary>Типы корпуса</summary>{catalog.map(c=><p key={c.id}><code>{c.id}</code> · {c.name}</p>)}</details>
        <p>При совпадении производителя и артикула запись библиотеки обновится после подтверждения. Установленные экземпляры останутся без изменений.</p>
        <input aria-label="Файл каталога" type="file" accept=".csv,.json" onChange={e=>{const f=e.target.files?.[0];setPreview(undefined);if(f)void parse(f);e.target.value=''}}/>
        {preview&&<>
          <strong>Новых {preview.added} · Обновлений {preview.updated} · Пропущено {preview.duplicates} · Ошибок {preview.errors.length}</strong>
          {preview.errors.slice(0,12).map(e=><p className="cb-grade" key={e}>{e}</p>)}
          {preview.items.slice(0,30).map(i=><p key={i.id}>{i.name} · {i.sku} · {size(i)} · патрубков {i.ports.length}</p>)}
          {preview.items.length>30&&<p>Показаны первые 30 изделий.</p>}
        </>}
      </div>
    </Modal>}
  </>
}
