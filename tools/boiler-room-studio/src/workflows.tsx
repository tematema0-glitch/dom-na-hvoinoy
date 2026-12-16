import { getServerProject, hostedStudio, listServerProjects, openCheckedServerProject, type ServerProjectRow } from './serverSync'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Archive, Box, ClipboardList, Copy, Database, Download, File, FileDown, FilePlus, FileText, FolderOpen, History, Image, LayoutTemplate, Plus, Save, Trash2, Upload } from 'lucide-react'
import { type Item, type Port, type Project, type Vec, demo, fmt, manufacturers, money, newProject, pipePoints, pName, port, templateNames, uid } from './model'
import { captureAssembly, insertAssembly } from './assemblies'
import { professionalDemo } from './demo2'
import { cadDemo } from './cadDemo'
import { isRegister, viewGeometry } from './drawingGeometry'
import './documentViews.css'
import { houseDemo } from './demo3'
import { cutRows } from './takeoff'
import { StockOptimizer } from './StockOptimizer'
import { backupArchive, writeStudioSetting, useStore } from './storage'
import { download, raster, rows, sheetSize, sheets, svg, type Paper } from './documents'
import { IconButton, Modal, Num, Section, Select, Txt, fileData } from './ui'
type Commit=(fn:(p:Project)=>void)=>void
export type ExportKind='xlsx'|'dxf'|'project'|'backup'|'png'|'drawing-png'|'glb'|'usdz'|'csv'|'estimate'|'svg'|'pdf'|'offer'|'scheme-svg'|'scheme-pdf'|'cuts'|'library'|'assemblies'
const groups=['Котельное оборудование','Горячее водоснабжение','Отопление','Водоподготовка','Трубопроводы','Фитинги','Арматура','Крепёж','Расходные материалы','Монтажные работы','Доставка','Дополнительные работы']
const blank=():Item=>({id:uid(),name:'',group:'Моя библиотека',size:[400,600,300],color:'#d3dae0',shape:'boiler',price:0,material:'Окрашенная сталь',ports:[]})
export function LibraryDialog({close,add,notice}:{close:()=>void;add:(i:Item)=>void;notice:(v:string)=>void}){
  const library=useStore(s=>s.library),save=useStore(s=>s.saveItem)
  const [i,setItem]=useState(blank),[busy,setBusy]=useState(false)
  const patch=(fn:(i:Item)=>void)=>setItem(i=>{const n=structuredClone(i);fn(n);return n})
  const patchPort=(at:number,fn:(p:Port)=>void)=>patch(i=>fn(i.ports[at]))
  const localAsset=async(files:FileList|null)=>{
    const all=Array.from(files??[]),main=all.find(f=>/\.(glb|gltf)$/i.test(f.name))
    if(!main)return notice('Выберите файл GLB или GLTF')
    setBusy(true)
    try{
      const data=/\.glb$/i.test(main.name)?await fileData(main):await (async()=>{
        const gltf=JSON.parse(await main.text())
        for(const ref of [...gltf.buffers??[],...gltf.images??[]]){
          if(!ref.uri||ref.uri.startsWith('data:'))continue
          const key=decodeURIComponent(String(ref.uri)).split('/').at(-1)
          const asset=all.find(f=>f.name===key)
          if(!asset)throw new Error('Не выбран файл '+key)
          ref.uri=await fileData(asset)
        }
        return 'data:model/gltf+json;charset=utf-8,'+encodeURIComponent(JSON.stringify(gltf))
      })()
      patch(i=>{i.asset=data;if(!i.name)i.name=main.name.replace(/\.[^.]+$/,'')})
    }catch(e){notice(e instanceof Error?e.message:'Ошибка импорта модели')}
    finally{setBusy(false)}
  }
  const submit=(place:boolean)=>{
    if(!i.name.trim()){notice('Введите наименование оборудования');return}
    save(i)
    if(place)add(i)
    close()
    notice('Оборудование сохранено в библиотеке')
  }
  return <Modal title="Своё оборудование" close={close} wide>
    <div className="dialog-grid">
      <div>
        {library.length>0&&<Select label="Запись библиотеки" value={library.some(x=>x.id===i.id)?i.id:''} options={[{value:'',label:'Создать модель'},...library.map(l=>({value:l.id,label:l.name}))]} onChange={id=>setItem(structuredClone(library.find(x=>x.id===id)??blank()))}/>}
        <Txt label="Наименование" value={i.name} onChange={v=>patch(i=>i.name=v)} placeholder="Например, коллектор на 4 контура"/>
        <div className="paired"><label className="field"><span>Производитель</span><input list="manufacturers" key={i.id} defaultValue={i.maker} onBlur={e=>patch(i=>i.maker=e.target.value)}/><datalist id="manufacturers">{manufacturers.map(n=><option value={n} key={n}/>)}</datalist></label><Txt label="Модель" value={i.model??''} onChange={v=>patch(i=>i.model=v)}/></div>
        <div className="paired"><Txt label="Артикул" value={i.sku??''} onChange={v=>patch(i=>i.sku=v)}/><Num label="Стоимость" value={i.price} min={0} onChange={v=>patch(i=>i.price=v)} suffix="₽"/></div>
        <Txt label="Ссылка на товар" value={i.url??''} onChange={v=>patch(i=>i.url=v)}/>
        <Select label="Форма корпуса" value={i.shape} options={[{value:'boiler',label:'Настенный корпус'},{value:'tank',label:'Вертикальная ёмкость'},{value:'column',label:'Колонна'},{value:'machine',label:'Корпус с вентиляцией'},{value:'pump',label:'Насос'},{value:'valve',label:'Арматура'}]} onChange={v=>patch(i=>i.shape=v)}/>
        <div className="triple">{i.size.map((n,j)=><Num key={j} label={['Ширина','Высота','Глубина'][j]} min={1} suffix="mm" value={n} onChange={v=>patch(i=>i.size[j]=v)}/>)}</div>
        <div className="paired"><Txt label="Материал" value={i.material??''} onChange={v=>patch(i=>i.material=v)}/><Num label="Зона обслуживания" min={0} suffix="mm" value={i.clearance??0} onChange={v=>patch(i=>i.clearance=v)}/></div>
        <label className="toggle-row">Цвет <input type="color" value={i.color} onChange={e=>patch(i=>i.color=e.target.value)}/></label>
        <div className="paired">
          <label className="subtle file-field"><Image size={15}/> {i.image?'Заменить фото':'Фотография'}<input type="file" accept="image/*" onChange={async e=>{const f=e.target.files?.[0];if(f){const v=await fileData(f);patch(i=>i.image=v)}}}/></label>
          <label className="subtle file-field"><Upload size={15}/> {i.asset?'Заменить 3D':'Импорт GLB / GLTF'}<input type="file" multiple onChange={e=>void localAsset(e.target.files)}/></label>
        </div>
      </div>
      <div><h3>Точки подключения</h3><p className="hint">X и Z относительно центра корпуса. Y — от его нижней грани.</p>
        {i.ports.map((pt,k)=><div className="point-row" key={k}>
          <div className="split"><strong>Патрубок {k+1}</strong><IconButton label="Удалить патрубок" onClick={()=>patch(i=>i.ports.splice(k,1))}><Trash2 size={15}/></IconButton></div>
          <Txt label="Назначение" value={pt.name} onChange={v=>patchPort(k,p=>p.name=v)}/>
          <div className="triple">{pt.at.map((n,d)=><Num key={d} label={['X','Y','Z'][d]} value={n} onChange={v=>patchPort(k,p=>p.at[d]=v)}/>)}</div>
          <div className="paired"><Num label="Диаметр" min={1} value={pt.diameter} onChange={v=>patchPort(k,p=>p.diameter=v)}/><Txt label="Тип" value={pt.type??'Резьба'} onChange={v=>patchPort(k,p=>p.type=v)}/></div>
          <div className="triple">{pt.direction.map((n,d)=><Num key={d} label={'Вектор '+['X','Y','Z'][d]} value={n} onChange={v=>patchPort(k,p=>p.direction[d]=v)}/>)}</div>
        </div>)}
        <button className="subtle full" onClick={()=>patch(i=>i.ports.push(port('Подключение',[0,0,0])))}><Plus size={16}/> Добавить патрубок</button>
      </div>
    </div>
    <div className="dialog-actions"><button className="subtle" onClick={()=>submit(false)} disabled={busy}><Save size={16}/> Сохранить</button><button className="primary" onClick={()=>submit(true)} disabled={busy}><Plus size={17}/> Сохранить и разместить</button></div>
  </Modal>
}

function ServerProjects({close,notice}:{close:()=>void;notice:(text:string)=>void}){
  const [rows,setRows]=useState<ServerProjectRow[]>()
  const [error,setError]=useState('')
  const [action,setAction]=useState('')
  const [retry,setRetry]=useState(0)
  const activeRequest=useRef<AbortController|null>(null)
  useEffect(()=>()=>activeRequest.current?.abort(),[])
  useEffect(()=>{
    let disposed=false
    const controller=new AbortController()
    setRows(undefined);setError('')
    const timer=setTimeout(()=>controller.abort(),15000)
    listServerProjects(controller.signal).then(result=>{
      if(!controller.signal.aborted)setRows(result)
    }).catch(e=>{if(!disposed){
      setError(e?.name==='AbortError'?'Сервер не ответил на запрос списка.':e?.message||'Не удалось получить серверный список.')
    }}).finally(()=>clearTimeout(timer))
    return ()=>{disposed=true;clearTimeout(timer);controller.abort()}
  },[retry])
  async function respond(row:ServerProjectRow,asDownload=false){
    if(activeRequest.current)return
    setAction(row.id);setError('')
    const controller=new AbortController();activeRequest.current=controller
    const timer=setTimeout(()=>controller.abort(),15000)
    try{
      const project=await getServerProject(row.id,controller.signal)
      if(controller.signal.aborted)return
      if(asDownload){
        const safe=project.name.replace(/[\\/:*?"<>|]/g,'-').slice(0,100)||'boiler-room-project'
        download(JSON.stringify(project,null,2),safe+'.json','application/json')
      }else{
        openCheckedServerProject(project);close();notice('Проект открыт с сервера')
      }
    }catch(e){setError(e instanceof Error&&e.name!=='AbortError'?e.message:'Сервер не ответил на запрос проекта.')}
    finally{clearTimeout(timer);activeRequest.current=null;setAction('')}
  }
  return <section aria-label="Серверные проекты">
    <div className="dialog-actions left"><button className="subtle" disabled={!!action} onClick={()=>setRetry(x=>x+1)}>Обновить список с сервера</button></div>
    <p className="hint">Открывает один проект с сервера, не заменяя локальные черновики.</p>
    {error&&<p role="alert">{error}</p>}
    {!rows&&!error&&<p role="status">Загружаю список с сервера…</p>}
    {rows?.length===0&&<p className="hint">На сервере нет проектов.</p>}
    <div className="project-list">{rows?.map(row=><div className="project-row" key={row.id}><FolderOpen size={20}/>
      <button disabled={!!action} onClick={()=>void respond(row)}><strong>{row.name}</strong><small>{row.units} элементов · {new Date(row.updated).toLocaleString('ru-RU')}</small></button>
      <button className="subtle" aria-label={'Скачать JSON: '+row.name} disabled={!!action} onClick={()=>void respond(row,true)}>JSON</button>
    </div>)}</div>
  </section>
}

export function ProjectsDialog({close,notice,selected}:{close:()=>void;notice:(v:string)=>void;selected:string[]}){
  const s=useStore()
  const [tab,setTab]=useState('projects')
  const [versionName,setVersionName]=useState('')
  const [nodeName,setNodeName]=useState('Монтажный узел'),[rotate,setRotate]=useState(0),[shift,setShift]=useState<Vec>([250,0,250])
  const [mirror,setMirror]=useState(false)
  const open=(p:Project)=>{s.add(p);close()}
  const backup=()=>download(JSON.stringify(backupArchive(s),null,2),'boiler-room-backup.json','application/json')
  return <Modal title="Проекты" close={close} wide>
    <div className="dialog-tabs project-tabs">{[['projects','Мои объекты',FolderOpen],['versions','Версии',History],['templates','Шаблоны',LayoutTemplate],...(hostedStudio?[['server','С сервера',Database]]:[])].map(([key,title,Icon])=>{
      const C=Icon as typeof FolderOpen
      return <button key={String(key)} className={tab===key?'current':''} onClick={()=>setTab(String(key))}><C size={16}/>{String(title)}</button>
    })}</div>
    {tab==='projects'?<>
      <div className="dialog-actions left"><button className="primary" onClick={()=>open(newProject())}><FilePlus size={16}/> Новый проект</button>
      <label className="subtle file-field"><Upload size={16}/> Импорт JSON<input type="file" accept=".json,application/json" onChange={async e=>{
        const file=e.target.files?.[0];if(!file)return
        try{const raw=await file.text();const parsed=JSON.parse(raw);await writeStudioSetting('import-source:'+uid(),{name:file.name,date:Date.now(),json:raw});s.importFile(parsed);close();notice('Проект импортирован')}catch(e){notice(e instanceof Error?e.message:'Файл не распознан')}
      }}/></label><button className="subtle" onClick={backup}><Database size={16}/> Резервная копия</button>{hostedStudio&&<a className="subtle" href="/admin/boiler-room-studio/downloads/boiler-room-studio.zip" download>Автономная версия ZIP</a>}</div>
      <Txt label="Название текущего объекта" value={s.p.name} onChange={v=>s.commit(p=>p.name=v.trim()||p.name)}/>
      <div className="project-list">{[...s.projects].sort((a,b)=>b.updated-a.updated).map(p=><div className="project-row" key={p.id}><FolderOpen size={20}/><button onClick={()=>{s.open(p.id);close()}}><strong>{p.name}</strong><small>{p.units.length} элементов · {new Date(p.updated).toLocaleString('ru-RU')}</small></button>{p.id===s.p.id&&<span className="status-pill">Открыт</span>}<IconButton label="Копировать проект" onClick={()=>open({...structuredClone(p),id:uid(),name:p.name+' · копия',updated:Date.now()})}><Copy size={17}/></IconButton></div>)}</div>
    </>:tab==='server'?<ServerProjects close={close} notice={notice}/>:tab==='versions'?<>
      <div className="dialog-actions left">
        <label className="field">Название версии<input value={versionName} onChange={e=>setVersionName(e.target.value)} placeholder="Например, до переноса котла"/></label>
        <button className="primary" onClick={()=>{s.version(versionName.trim());setVersionName('');notice('Версия сохранена')}}><Save size={16}/> Сохранить версию</button></div>
      {s.versions.filter(v=>v.projectId===s.p.id).map(v=><div className="project-row" key={v.id}><History size={17}/><div><strong>{v.name||v.project.name}</strong><small>{new Date(v.date).toLocaleString('ru-RU')} · {v.project.name}</small></div><button className="subtle" onClick={()=>{s.restore(v);close();notice('Версия восстановлена')}}>Восстановить</button></div>)}
      {!s.versions.some(v=>v.projectId===s.p.id)&&<p className="hint">Сохранённых версий пока нет.</p>}
    </>:<>
      <button className="project-row export-row demo-template" onClick={()=>open(cadDemo())}><LayoutTemplate size={19}/><span><strong>Котельная с мансардой</strong><small>Монтажные размеры, скаты и обвязка оборудования</small></span><Plus size={16}/></button>
      <button className="project-row export-row demo-template" onClick={()=>open(houseDemo())}><LayoutTemplate size={19}/><span><strong>Демонстрационный дом 3.3 · 126 м²</strong><small>Первый этаж, котельная, контуры тёплого пола и коллекторы</small></span><Plus size={16}/></button>
      <button className="project-row export-row demo-template" onClick={()=>open(professionalDemo())}><LayoutTemplate size={19}/><span><strong>Котельная · Загородный дом 2.0</strong><small>Демо с разными диаметрами, врезкой и параметрическими узлами</small></span><Plus size={16}/></button>
      <div className="dialog-actions left"><button className="subtle" onClick={()=>{s.saveTemplate({id:uid(),name:s.p.name,project:structuredClone(s.p),node:false});notice('Шаблон сохранён')}}><Save size={16}/> Сохранить проект как шаблон</button>
      <button className="subtle" disabled={!selected.length} onClick={()=>{
        const p=captureAssembly(s.p,selected)
        s.saveTemplate({id:uid(),name:nodeName.trim()||'Монтажный узел',project:p,node:true});notice('Монтажный узел сохранён')
      }}><Box size={16}/> Сохранить выделенный узел</button></div>
      <Txt label="Имя выделенного узла" value={nodeName} onChange={setNodeName}/>
      {!!s.templates.some(t=>t.node)&&<details className="detail"><summary>Положение при вставке узла</summary>
        <div className="triple">{shift.map((n,i)=><Num key={i} label={'Сдвиг '+['X','Y','Z'][i]} value={n} suffix="мм" onChange={v=>setShift(q=>q.map((w,j)=>i===j?v:w) as Vec)}/>)}</div>
        <Num label="Поворот сборки" value={rotate} suffix="°" onChange={setRotate}/>
        <label className="toggle-row">Отразить по X<input type="checkbox" checked={mirror} onChange={e=>setMirror(e.target.checked)}/></label>
      </details>}
      {templateNames.map((n,i)=><div className="project-row" key={n}><LayoutTemplate size={18}/><button onClick={()=>open(demo(i))}><strong>{n}</strong><small>Редактируемый пример</small></button><Plus size={16}/></div>)}
      {s.templates.map(t=><div className="project-row" key={t.id}><Box size={19}/><button onClick={()=>{
        if(!t.node){open({...structuredClone(t.project),id:uid(),updated:Date.now()});return}
        s.commit(p=>{insertAssembly(p,t.project,shift,rotate,mirror)});close()
      }}><strong>{t.name}</strong><small>{t.node?'Вставить монтажный узел':'Создать из шаблона'}</small></button><Plus size={16}/></div>)}
    </>}
  </Modal>
}
export function ExportDialog({close,run,busy,sceneAvailable,drawingName}:{close:()=>void;run:(k:ExportKind,internal:boolean)=>void;busy:boolean;sceneAvailable:boolean;drawingName:string}){
  const [internal,setInternal]=useState(false)
  const register=useStore(s=>/^(equipment|ports)-/.test(s.p.drawing?.sheet??''))
  const types:[ExportKind,string,string,typeof File][]=[
    ['pdf','Комплект монтажных чертежей','PDF · план, стены, изометрия',FileText],
    ['scheme-pdf','Принципиальная схема','PDF · граф подключений',FileText],
    ['scheme-svg','Принципиальная схема','SVG · редактируемый вектор',File],
    ['cuts','Ведомость нарезки','CSV · отрезки и посадка',ClipboardList],
    ['offer','Коммерческое предложение',sceneAvailable?'PDF · изображение, перечень, стоимость':'PDF · перечень и стоимость, без снимка 3D',ClipboardList],
    ['png','Визуализация 3D',sceneAvailable?'PNG · текущий вид сцены':'Недоступна · выберите «Чертёж PNG»',Image],
    ['drawing-png','Чертёж PNG','PNG · '+drawingName,Image],
    ['svg','Активный технический лист','SVG · векторный чертёж',File],
    ['xlsx','Спецификация и нарезка','XLSX · материалы, оборудование, выводы, заготовки и крепления',ClipboardList],
    ['dxf','Активный технический лист','DXF · геометрия в миллиметрах',File],
    ['csv','Спецификация','CSV · материалы и количества',ClipboardList],
    ['estimate','Смета','CSV · закупка, продажа и прибыль',ClipboardList],
    ['project','Редактируемый проект','JSON · геометрия, каталог и примечания',Archive],
    ['glb','Трёхмерная модель','GLB · сцена в метрах',Box],
    ['usdz','Просмотр на iPhone','USDZ · Apple Quick Look',Box],
    ['library','Личная библиотека','JSON · оборудование и модели',Archive],
    ['assemblies','Монтажные узлы','JSON · сохранённые сборки',Box],
    ['backup','Резервная копия','JSON · проекты, версии и настройки',Database],
  ]
  return <Modal title="Экспорт проекта" close={close}><label className="toggle-row export-toggle"><input type="checkbox" checked={internal} onChange={e=>setInternal(e.target.checked)}/> Показывать закупочные цены в предложении</label>
    <div className="project-list">{types.filter(([k])=>k!=='dxf'||!register).map(([k,n,h,Icon])=><button className="project-row export-row" key={k} disabled={busy||k==='png'&&!sceneAvailable} onClick={()=>run(k,internal)}><Icon size={19}/><span><strong>{n}</strong><small>{h}</small></span><Download size={17}/></button>)}</div>
    {busy&&<p className="hint">Формирование файла…</p>}
  </Modal>
}
export function Schedule({p,commit,onExport}:{p:Project;commit:Commit;onExport:(k:ExportKind)=>void}){
  const [mode,setMode]=useState('spec')
  const [extra,setExtra]=useState(false)
  const [choice,setChoice]=useState('Все разделы')
  const all=useMemo(()=>rows(p),[p]),cuts=useMemo(()=>mode==='cuts'?cutRows(p):[],[p,mode]), list=all.filter(r=>choice==='Все разделы'||r.category===choice)
  const cost=all.reduce((s,r)=>s+r.qty*r.cost,0),sales=all.reduce((s,r)=>s+r.qty*r.price,0)
  return <main className="document-page">
    <div className="doc-head"><div><p className="upper">Материалы проекта</p><h1>{mode==='spec'?'Спецификация':mode==='cuts'?'Ведомость нарезки':'Смета'}</h1><p>{p.name}</p></div><div className="doc-downloads"><button className="primary" onClick={()=>onExport('xlsx')}><FileDown size={17}/> XLSX</button><button className="subtle" onClick={()=>onExport(mode==='spec'?'csv':mode==='cuts'?'cuts':'estimate')}><FileDown size={17}/> CSV</button></div></div>
    <div className="doc-tabs"><button className={mode==='spec'?'current':''} onClick={()=>setMode('spec')}>Спецификация</button><button className={mode==='estimate'?'current':''} onClick={()=>setMode('estimate')}>Смета</button><button className={mode==='cuts'?'current':''} onClick={()=>setMode('cuts')}>Нарезка</button></div>
    {mode==='cuts'?<><p className="hint spaced">Монтажная длина появляется, когда заданы подтверждённые посадки обоих соединений.</p>
    <div className="table-wrap spaced"><table><thead><tr><th>Отрезок</th><th>Трасса</th><th>Ø, мм</th><th>Между торцами, мм</th><th>Нарезка, мм</th><th>Начало</th><th>Конец</th><th>Кол-во</th><th>Статус</th></tr></thead>
    <tbody>{cuts.map(r=><tr key={r.id}><td>{r.id}</td><td>{r.route}</td><td>{r.diameter}</td><td>{fmt(r.clear)}</td><td>{r.cut===undefined?'Требуются размеры':fmt(r.cut)}</td><td>{r.from}</td><td>{r.to}</td><td>{r.qty}</td><td>{r.status}</td></tr>)}</tbody></table></div><StockOptimizer p={p} save={patch=>commit(d=>Object.assign(d,patch))}/></>:<>
    <div className="summary-grid">
      <div><small>Позиций</small><b>{all.length}</b></div>
      <div><small>Себестоимость по введённым ценам</small><b>{money(cost)}</b></div>
      <div><small>Для заказчика</small><b>{money(sales)}</b></div>
      {mode==='estimate'&&<div><small>Прибыль</small><b>{money(sales-cost)}</b></div>}
    </div>
    <div className="doc-controls">
      <Select label="Раздел" value={choice} options={['Все разделы',...new Set(all.map(r=>r.category))]} onChange={setChoice}/>
      <Num label="Запас труб и изоляции" min={0} max={400} value={p.reserve} suffix="%" onChange={v=>commit(p=>p.reserve=v)}/>
      <button className="subtle" onClick={()=>setExtra(!extra)}><Plus size={17}/> Добавить позицию</button>
    </div>
    <div className="table-wrap"><table>
      <thead><tr><th>№</th><th>Наименование</th><th>Раздел</th>{mode==='spec'&&<><th>Производитель / модель</th><th>Артикул</th></>}<th>Кол-во</th><th>Закупка / ед.</th>{mode==='estimate'&&<><th>Наценка</th><th>Скидка</th></>}<th>Сумма</th><th>Поставщик и ссылка</th></tr></thead>
      <tbody>{list.map((r,i)=><tr key={r.id}>
        <td>{i+1}</td><td><strong>{r.name}</strong>{r.provisional&&<small className="provisional-row">Предварительная позиция</small>}{/^https?:\/\//.test(r.url)&&<a href={r.url} target="_blank" rel="noreferrer">Товар</a>}</td><td>{r.category}</td>
        {mode==='spec'&&<><td>{[r.maker,r.model].filter(Boolean).join(' / ')||'—'}</td><td>{r.sku||'—'}</td></>}
        <td>{fmt(r.qty)} {r.unit}</td>
        <td>{mode==='estimate'?<Num label="₽" value={r.cost} min={0} onChange={v=>commit(p=>{p.prices[r.id]={...p.prices[r.id],cost:v}})}/>:r.costSet?money(r.cost):'Цена не задана'}</td>
        {mode==='estimate'&&(['markup','discount'] as const).map(k=><td key={k}><Num label="%" value={p.prices[r.id]?.[k]??0} min={0} max={k==='discount'?100:10000} onChange={v=>commit(p=>{p.prices[r.id]={...p.prices[r.id],[k]:v}})}/></td>)}
        <td>{r.costSet?money(r.qty*(mode==='estimate'?r.price:r.cost)):'—'}</td>
        <td><details className="supplier-cell"><summary>{r.supplier||'Указать поставщика'}</summary>
          <Txt label="Поставщик" value={r.supplier??''} onChange={v=>commit(d=>{d.prices[r.id]={...d.prices[r.id],supplier:v.trim()}})}/>
          <Txt label="Ссылка на товар" value={r.url??''} type="url" onChange={v=>commit(d=>{d.prices[r.id]={...d.prices[r.id],url:v.trim()}})}/>
        </details></td>
      </tr>)}</tbody>
    </table>{list.length===0&&<p className="hint empty-table">В этом разделе пока нет позиций.</p>}</div>
    {extra&&<div className="extra-box"><div className="split"><h3>Ручные позиции</h3><button className="subtle" onClick={()=>commit(p=>p.extras.push({id:uid(),name:'Монтажные работы',category:'Монтажные работы',unit:'усл.',qty:1,price:0}))}><Plus size={15}/> Строка</button></div>
      {p.extras.map(e=><div className="extra-row" key={e.id}>
        <Txt label="Наименование" value={e.name} onChange={v=>commit(p=>{p.extras.find(t=>t.id===e.id)!.name=v})}/>
        <Select label="Раздел" value={e.category} options={groups} onChange={v=>commit(p=>{p.extras.find(t=>t.id===e.id)!.category=v})}/>
        <Txt label="Единица" value={e.unit} onChange={v=>commit(p=>{p.extras.find(t=>t.id===e.id)!.unit=v})}/>
        <Num label="Кол-во" value={e.qty} min={0} onChange={v=>commit(p=>{p.extras.find(t=>t.id===e.id)!.qty=v})}/>
        <Num label="Стоимость" value={e.price} min={0} onChange={v=>commit(p=>{p.extras.find(t=>t.id===e.id)!.price=v})}/>
        <IconButton label="Удалить позицию" onClick={()=>commit(p=>{p.extras=p.extras.filter(t=>t.id!==e.id)})}><Trash2 size={16}/></IconButton>
      </div>)}
    </div>}
    <div className="extra-box"><Txt label="Комментарий к коммерческому предложению" value={p.comment} onChange={v=>commit(p=>p.comment=v)} placeholder="Условия поставки и монтажа"/>
    <button className="subtle" onClick={()=>onExport('offer')}><Download size={16}/> PDF предложения</button></div></>}
  </main>
}
export function Drawings({p,commit,active,setActive,scale,setScale,paper,setPaper,onExport}:{p:Project;commit:Commit;active:string;setActive:(s:string)=>void;scale:number;setScale:(n:number)=>void;paper:Paper;setPaper:(v:Paper)=>void;onExport:(k:ExportKind)=>void}){
  const seq=sheets(p),sheet=seq.find(s=>s.id===active)??seq[0]
  const table=isRegister(sheet)
  const size=sheetSize(p,sheet,scale,paper)
  const view=viewGeometry(p,sheet)
  const markup=useMemo(()=>svg(p,sheet,scale,paper),[p,sheet.id,scale,paper])
  const [zoom,setZoom]=useState(100)
  const [imageError,setImageError]=useState('')
  const patch=(change:Project['drawing'])=>commit(d=>{d.drawing={...d.drawing,...change}})
  const png=async()=>{
    setImageError('')
    try{
      const image=await raster(markup,size.w,size.h)
      download(await (await fetch(image)).blob(),sheet.name+'.png')
    }catch{setImageError('Не удалось подготовить PNG. Попробуйте меньший формат листа.')}
  }
  const [kind,setKind]=useState('Подпись'),[note,setNote]=useState(''),[mark,setMark]=useState(false),[start,setStart]=useState<[number,number]|null>(null)
  return <main className="document-page drawings">
    <div className="doc-head"><div><p className="upper">Монтажная документация</p><h1>Чертежи</h1><p>{p.name}</p></div><button className="primary" onClick={()=>onExport('pdf')}><Download size={17}/> Комплект PDF</button></div>
    <div className="doc-controls">
      <Select label="Лист" value={sheet.id} options={seq.map(s=>({value:s.id,label:s.name}))} onChange={s=>{setStart(null);setMark(false);setActive(s);patch({sheet:s})}}/>
      <Select label="Формат" value={paper} options={['A4','A3','A2','A1']} onChange={v=>{setStart(null);setPaper(v as Paper);patch({paper:v as Paper})}}/>
      {!table&&<Select label="Масштаб" value={String(scale)} options={[5,10,20,25,50].map(n=>({value:String(n),label:'1:'+n}))} onChange={n=>{setStart(null);setScale(+n);patch({scale:+n})}}/>}
      <Select label="Просмотр" value={String(zoom)} options={[100,150,200,300].map(n=>({value:String(n),label:n+' %'}))} onChange={n=>setZoom(+n)}/>
      {!table&&<button className="subtle" aria-pressed={mark} onClick={()=>{setMark(!mark);setStart(null)}}><Plus size={16}/> Аннотация</button>}
      <button className="subtle" onClick={()=>onExport('svg')}><Download size={16}/> SVG</button>
      <button className="subtle" onClick={()=>void png()}><Download size={16}/> PNG</button>
      {!table&&<button className="subtle" onClick={()=>onExport('dxf')}><Download size={16}/> DXF</button>}
    </div>
    {imageError&&<p role="alert">{imageError}</p>}
    {sheet.id==='section'&&<div className="doc-controls">
      <Num label="Угол плоскости в плане" value={view.degrees} min={-360} max={360} suffix="°" onChange={sectionAngle=>patch({sectionAngle,sectionOffset:undefined})}/>
      <Num label="От края помещения" value={view.sectionOffset} min={0} max={view.range} suffix="мм" onChange={sectionOffset=>patch({sectionOffset})}/>
      <input className="section-slider" aria-label="Сдвиг секущей плоскости" type="range" min={0} max={view.range} value={view.sectionOffset}
        onChange={e=>patch({sectionOffset:e.currentTarget.valueAsNumber})}/>
    </div>}
    {!table&&size.scale!==scale&&<p className="hint spaced">Для этого листа выбран масштаб 1:{sheetSize(p,sheet,scale,paper).scale}, чтобы сохранить поля листа.</p>}
    {mark&&<div className="doc-controls annotation">
      <Select label="Тип" value={kind} options={['Подпись','Комментарий','Выноска','Размер']} onChange={v=>{setStart(null);setKind(v)}}/>
      <Txt label="Текст" value={note} onChange={setNote} placeholder="Введите подпись"/>
      <span className="hint">{start?'Укажите вторую точку':kind==='Размер'||kind==='Выноска'?'Укажите две точки на листе':'Укажите место на листе'}</span>
    </div>}
    <div className="sheet drawing-scroll">
      <div className={mark?'mark':''} style={{width:zoom+'%'}} onClick={e=>{
      if(!mark)return
      const svg=e.currentTarget.querySelector('svg'),ctm=svg?.getScreenCTM()
      if(!ctm)return
      const at=new DOMPoint(e.clientX,e.clientY).matrixTransform(ctm.inverse())
      const {w,h,scale:actual,origin}=sheetSize(p,sheet,scale,paper)
      if(at.x<0||at.y<0||at.x>w||at.y>h)return
      if((kind==='Размер'||kind==='Выноска')&&!start){setStart([at.x,at.y]);return}
      const [x,y]=start??[at.x,at.y]
      const text=kind==='Размер'?fmt(Math.hypot(at.x-x,at.y-y)*actual)+' мм':note||kind
      commit(p=>p.notes.push({id:uid(),view:sheet.id,text,x,y,reference:{scale:actual,origin},x2:start?at.x:undefined,y2:start?at.y:undefined}));setStart(null)
    }} dangerouslySetInnerHTML={{__html:markup}}/>
    </div>
    {p.notes.filter(n=>n.view===sheet.id).map(n=><div className="split note-row" key={n.id}>{n.text}<IconButton label="Удалить аннотацию" onClick={()=>commit(p=>{p.notes=p.notes.filter(q=>q.id!==n.id)})}><Trash2 size={15}/></IconButton></div>)}
  </main>
}
