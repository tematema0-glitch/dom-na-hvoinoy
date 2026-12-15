import { collectorReference, identifiedCollector, vr116Passport } from './collectorReference'
import { connectionTypes } from './connections'
import { lazy, Suspense, useMemo, useState } from 'react'
import { Check, PencilRuler, Plus, Save, Trash2 } from 'lucide-react'
import { type EquipmentConfig, type Evidence, type Item, type Project, type Unit, type Vec, catalog, distance, equipmentEnvelope, fmt, port, uid } from './model'
import { commitConfig, defaultConfig, defaultZone, familyName, previewReplacement, resizeEquipmentBody, withSizeProfile, type ReplacementRow, zoneNames } from './equipment'
import { canConfirmPortSurvey, confirmPortSurvey, editablePortEvidence as editable, isInstanceSurvey, unconfirmInstanceSurvey, type SurveyField } from './portEvidence'
import { myBoiler, productCatalog } from './productCatalog'
import { IconButton, Modal, Num, Select, Txt, fileData } from './ui'
const variantList:Record<string,{value:string;label:string}[]>={
  group:[{value:'straight',label:'Прямая'},{value:'3way',label:'С трёхходовым клапаном'},{value:'thermo',label:'С термостатическим клапаном'}],
  exchanger:[{value:'brazed',label:'Паяный'},{value:'service',label:'Разборный'}],
  headers:[{value:'manifold',label:'Коллектор'},{value:'separator',label:'Гидрострелка'},{value:'combined',label:'Совмещённый'}],
  valve:[{value:'internal',label:'Внутренняя резьба'},{value:'external',label:'Наружная резьба'},{value:'press',label:'Пресс'}],
}
const PortViewport=lazy(()=>import('./portViewport').then(m=>({default:m.PortViewport})))
const faces={front:'Перед',back:'Зад',left:'Левая',right:'Правая',top:'Верх',bottom:'Низ'} as const
export const portTypes=connectionTypes
function EvidenceList({entries}:{entries:Evidence[]}){
  return <ul>{entries.map((e,j)=><li key={j}>
    <strong>{e.grade} · {e.label}</strong>
    {e.url&&/^https:\/\//i.test(e.url)&&<> · <a href={e.url} target="_blank" rel="noreferrer">{e.document??'Источник'}</a></>}
    {[e.revision,e.article,e.page&&'с. '+e.page,e.checked,e.note].filter(Boolean).map((text,k)=><span key={k}> · {text}</span>)}
  </li>)}</ul>
}
function CollectorReference({id,circuits}:{id:string;circuits:number}){
  const rows=collectorReference(id,circuits)
  if(!rows)return null
  const identified=identifiedCollector(id,circuits)
  return <details className="detail"><summary>{identified?`ViEiR ${identified.sku} · размеры и источники`:'Сверить коллектор ViEiR'}</summary>
    {identified&&<>
      <p>Артикул из <a href={identified.offer} target="_blank" rel="noreferrer">карточки владельца</a>. <a href={identified.factory} target="_blank" rel="noreferrer">Заводской каталог</a>: размер A без входных кранов — {identified.factoryA} мм, шаг отводов — 50 мм. Магистраль 1″, отводы под евроконус 3/4″.</p>
      <p>{identified.sku==='VR123-12A'?<><a href="https://vieir.ru/upload/iblock/642/w5a9uuut7hopvohmzwtcvb5gy80b5i1j.pdf#page=4" target="_blank" rel="noreferrer">Паспорт серии</a>: на общей схеме A — 676 мм для 12 отводов.</>:<><a href="https://vieir.ru/upload/iblock/e77/juyg8qujq4u6z71f6eam8rxbv0sey05t.pdf#page=4" target="_blank" rel="noreferrer">Паспорт серии</a>: на общей схеме A — 526 мм для 10 отводов.</>} Это не отдельные размеры A без кранов для точных артикулов. Не подставлять в модель автоматически.</p>
      <p>У продавца указано {identified.sellerLength} мм без границ замера. Это не координаты торцов. Размеры модели и связи существующих проектов не заменяются.</p>
      <p><strong>Другие исполнения для сравнения:</strong></p>
    </>}
    <p>Справка для {circuits} контуров. Не меняет модель, патрубки и ведомость нарезки.</p>
    <ul>{rows.map(row=><li key={row.sku}><a href={row.url} target="_blank" rel="noreferrer">{row.sku}</a>{' · '}
      {row.series==='116'?<>с кранами, A {row.a} мм по паспорту</>:row.series==='121'?<>без кранов, G 1″ × 3/4″; размеров A/B/C в карточке нет</>:<>с кранами, воздухоотводчик и слив встроены; A {row.a} мм по карточке</>}
    </li>)}</ul>
    <p><a href={vr116Passport} target="_blank" rel="noreferrer">Чертёж VR116</a>: A замеряют с кранами и концевым узлом по размерной линии, B — между осями гребёнок (210–260 мм), C — между соседними выходами (50 мм). У VR123 в карточке те же A/B/C, поэтому одной длины для различения двух серий мало.</p>
    <p>У VR116 выходы под евроконус 3/4″ с наружной резьбой. PEX-a 20×2 мм — размер трубы, не резьбы. Торцы и посадку по этим данным не определить.</p>
    <p>Для уточнения установленной геометрии нужны оба торца, оси гребёнок и размеры сборки с арматурой и без неё.</p>
  </details>
}
export function EquipmentDialog({p,u,library,close,apply,save,notice,initialTab='body'}:{
  p:Project;u:Unit;initialTab?:'body'|'ports';library:Item[];close:()=>void;apply:(i:Item,rows:ReplacementRow[])=>void;save:(i:Item)=>void;notice:(s:string)=>void
}){
  const [item,setItem]=useState<Item>(()=>structuredClone(u.item)),[config,setC]=useState(()=>defaultConfig(u.item))
  const [manual,setManual]=useState(!!u.item.config?.manualPorts),[source,setSource]=useState('')
  const [tab,setTab]=useState<string>(initialTab)
  const [dimensionPort,setDimensionPort]=useState('')
  const [face,setFace]=useState<keyof typeof faces>('front'),[selectedPort,setSelectedPort]=useState<string>(),[action,setAction]=useState<'orbit'|'add'|'move'>('orbit')
  const factory=[...myBoiler,...productCatalog,...catalog].find(candidate=>candidate.id===item.id)
  const resetFactory=()=>{
    if(!factory)return
    setItem(structuredClone(factory));setC(defaultConfig(factory));setManual(!!factory.config?.manualPorts)
    setSelectedPort(undefined);setDimensionPort('')
  }
  const update=(fn:(q:Item)=>void)=>setItem(i=>{const q=structuredClone(i);fn(q);return q})
  const set=<K extends keyof EquipmentConfig>(key:K,v:EquipmentConfig[K])=>setC(c=>({...c,[key]:v}))
  const prepared=useMemo(()=>commitConfig(item,{...config,manualPorts:manual},item.size),[item,config,manual])
  const rows=useMemo(()=>previewReplacement(p,u,prepared),[p,u,prepared])
  const family=config.family
  const show=(f:string[])=>f.includes(family)
  const variant=variantList[family]?.some(q=>q.value===config.variant)?config.variant:variantList[family]?.[0]?.value??''
  const preparedWithVariants=variant===config.variant||!variantList[family]?prepared:commitConfig(item,{...config,variant,manualPorts:manual},item.size)
  const finalRows=prepared===preparedWithVariants?rows:previewReplacement(p,u,preparedWithVariants)
  const dimensionA=prepared.ports.find(q=>q.id===selectedPort),dimensionB=prepared.ports.find(q=>q.id===dimensionPort)
  const safe=()=>preparedWithVariants.name.trim()&&preparedWithVariants.ports.every(pin=>
    Math.hypot(...pin.direction)>.001&&(pin.bore===undefined||pin.bore<(pin.threadOutside??pin.diameter)))
  const resize=(j:number,value:number)=>setItem(current=>{
    const size=[...current.size] as Vec;size[j]=value
    return resizeEquipmentBody(current,size)
  })
  const portEdit=(id:string,fields:Partial<NonNullable<Item['ports'][number]['evidence']>>,fn:(pin:Item['ports'][number])=>void)=>update(q=>{
    const pin=q.ports.find(o=>o.id===id)
    if(pin){fn(pin);pin.evidence={...pin.evidence,...fields};if(fields.position||fields.direction){delete pin.recess;delete pin.bodyFace}q.verified=false}
  })
  const confirmSurvey=(pin:Item['ports'][number],field:SurveyField)=>{
    const what=field==='position'?'координаты торца XYZ, мм':'вектор направления'
    const vector=field==='position'?pin.at:pin.direction
    if(!window.confirm(`Подтвердить ${what} патрубка «${pin.name}» (${vector.map(fmt).join(' / ')}) по фактическому замеру? Отметка относится только к этому экземпляру.`))return
    update(q=>{
      const index=q.ports.findIndex(o=>o.id===pin.id)
      if(index<0)return
      q.ports[index]=confirmPortSurvey(q.ports[index],field,new Date().toLocaleDateString('ru-RU'))
    })
  }
  const saveConfigured=()=>{
    if(!safe())return notice('Укажите название и направление каждого патрубка')
    save({...preparedWithVariants,ports:preparedWithVariants.ports.map(pin=>unconfirmInstanceSurvey(pin)),id:uid(),group:'Моя библиотека',revision:(item.revision??0)+1});notice('Конфигурация сохранена в личную библиотеку')
  }
  return <Modal title="Параметры оборудования" close={close} wide>
    <div className="dialog-tabs">{[['body','Конфигурация'],['ports','Патрубки и связи'],['zones','Обслуживание']].map(([id,n])=><button key={id} className={id===tab?'current':''} onClick={()=>setTab(id)}>{n}</button>)}</div>
    {tab==='body'&&<div className="dialog-grid">
      <div>
        <Select label="Заменить изделием из каталога" value={source} options={[{value:'',label:'Текущее оборудование'},...[...catalog,...library].filter(x=>x.id!==u.item.id).map(i=>({value:i.id,label:i.name}))]} onChange={id=>{
          const o=[...catalog,...library].find(o=>o.id===id)??u.item
          setItem(structuredClone(o));setC(defaultConfig(o));setManual(!!o.config?.manualPorts);setSource(id)
        }}/>
        <Txt label="Наименование для спецификации" value={item.name} onChange={n=>update(i=>i.name=n)}/>
        <div className="paired"><Txt label="Производитель" value={item.maker??''} onChange={n=>update(i=>i.maker=n)}/><Txt label="Модель" value={item.model??''} onChange={n=>update(i=>i.model=n)}/></div>
        <div className="paired"><Txt label="Артикул" value={item.sku??''} onChange={n=>update(i=>i.sku=n)}/><Num label="Цена закупки" value={item.price} min={0} suffix="₽" onChange={n=>update(i=>i.price=n)}/></div>
        {item.sizeProfiles&&<Select label="Габариты экземпляра" value={item.activeSizeProfile??''} options={[{value:'',label:'Индивидуальная настройка'},...item.sizeProfiles.map(profile=>({value:profile.id,label:profile.name}))]} onChange={id=>setItem(i=>id?withSizeProfile(i,id):{...i,activeSizeProfile:undefined})}/>}
        {item.sizeProfiles&&<Num label="Диаметр корпуса (Ш = Г)" value={Math.min(item.size[0],item.size[2])} min={1} suffix="мм" onChange={v=>setItem(i=>resizeEquipmentBody(i,[v,i.size[1],v]))}/>}
        <div className="triple">{item.size.map((n,j)=><Num key={j} label={['Ширина','Высота','Глубина'][j]} value={n} min={1} suffix="мм" onChange={v=>resize(j,v)}/>)}</div>
        {factory&&<button type="button" className="subtle spaced" onClick={resetFactory}>Вернуть параметры каталога</button>}
        {!!item.evidence?.length&&<details className="detail"><summary>Достоверность и источники размеров</summary>
          {item.sizeProfiles?.filter(profile=>profile.id===item.activeSizeProfile).map(profile=><p key={profile.id}>{profile.evidence.grade} · {profile.name}</p>)}
          {item.sizeProfiles&&!item.activeSizeProfile&&<p>Индивидуальные габариты экземпляра.</p>}
          <EvidenceList entries={item.evidence}/>
        </details>}
        <CollectorReference id={item.id} circuits={config.circuits}/>
        <p className="hint">Габарит корпуса · {prepared.size.map(fmt).join(' × ')} мм</p>
        {prepared.ports.some(pin=>pin.evidence)&&<p className="hint">Габарит модели с патрубками · {equipmentEnvelope(prepared).map(fmt).join(' × ')} мм</p>}
        <label className="subtle file-field full spaced"><PencilRuler size={16}/> {item.drawing?'Заменить габаритный чертёж':'Приложить габаритный чертёж'}<input type="file" accept="image/*,application/pdf" onChange={async e=>{const f=e.target.files?.[0];if(f){const data=await fileData(f);update(i=>i.drawing=data)}}}/></label>
        {item.asset&&<details className="detail"><summary>Масштаб и нулевая точка 3D-файла</summary>
          <div className="triple">{(item.assetTransform?.scale??[1,1,1]).map((n,j)=><Num key={j} label={'Коэфф. '+['X','Y','Z'][j]} value={n} min={.01} onChange={v=>update(i=>{i.assetTransform??={scale:[1,1,1],at:[0,0,0],yaw:0};i.assetTransform.scale[j]=v})}/>)}</div>
          <div className="triple">{(item.assetTransform?.at??[0,0,0]).map((n,j)=><Num key={j} label={'Сдвиг '+['X','Y','Z'][j]} value={n} suffix="мм" onChange={v=>update(i=>{i.assetTransform??={scale:[1,1,1],at:[0,0,0],yaw:0};i.assetTransform.at[j]=v})}/>)}</div>
          <Num label="Поворот модели" value={item.assetTransform?.yaw??0} suffix="°" onChange={v=>update(i=>{i.assetTransform??={scale:[1,1,1],at:[0,0,0],yaw:0};i.assetTransform.yaw=v})}/>
        </details>}
        {item.drawing&&<a className="reference-link" href={item.drawing} download="Габаритный чертёж">Скачать приложенный чертёж</a>}
      </div>
      <div>
        <h3>{familyName(item)}</h3>
        {variantList[family]&&<Select label="Исполнение" value={variant} options={variantList[family]} onChange={v=>set('variant',v)}/>}
        {show(['group'])&&<>
          {item.sku!=='ML66831.36WIMRU'&&<div className="paired"><Select label="Положение насоса" value={config.hand} options={[{value:'left',label:'Слева'},{value:'right',label:'Справа'}]} onChange={v=>set('hand',v as 'left'|'right')}/>
          <Num label="Монтажная длина насоса" value={config.pumpLength} min={50} max={350} suffix="мм" onChange={n=>set('pumpLength',n)}/></div>}
          <label className="toggle-row">Теплоизоляционный кожух<input type="checkbox" checked={config.insulation} onChange={e=>set('insulation',e.target.checked)}/></label>
          <label className="toggle-row">Сервопривод<input type="checkbox" checked={config.servo} onChange={e=>set('servo',e.target.checked)}/></label>
        </>}
        {show(['group','headers'])&&item.sku!=='ML66831.36WIMRU'&&<Num label="Расстояние между осями" value={config.spacing} min={20} max={800} suffix="мм" onChange={n=>set('spacing',n)}/>}
        {family==='headers'&&variant!=='separator'&&<Num label="Количество контуров" value={config.circuits} min={1} max={16} onChange={n=>set('circuits',Math.round(n))}/>}
        {show(['exchanger','vessel'])&&!manual&&<Select label="Ориентация" value={config.orientation} options={[{value:'vertical',label:'Вертикально'},{value:'horizontal',label:'Горизонтально'}]} onChange={v=>{
          set('orientation',v as EquipmentConfig['orientation'])
          if(family==='exchanger')update(i=>{const [w,h,d]=i.size;i.size=[h,w,d]})
        }}/>}
        {show(['vessel','boiler-tank','exchanger','water'])&&<Select label="Крепление" value={config.mount} options={[{value:'wall',label:'Настенное'},{value:'floor',label:'Напольное'}]} onChange={v=>set('mount',v as EquipmentConfig['mount'])}/>}
        {show(['vessel','boiler-tank'])&&<Num label="Объём по данным пользователя" value={config.volume} min={1} max={3000} suffix="л" onChange={n=>set('volume',n)}/>}
        {show(['vessel','boiler-tank','headers','valve'])&&<Select label="Положение патрубка" value={config.connection} options={[{value:'top',label:'Верх'},{value:'bottom',label:'Низ'},{value:'side',label:'Сбоку'}]} onChange={v=>set('connection',v as EquipmentConfig['connection'])}/>}
        {family==='boiler-tank'&&<>
          <Num label="Змеевики" value={config.coils} min={1} max={2} onChange={n=>set('coils',Math.round(n))}/>
          <label className="toggle-row">Патрубок рециркуляции<input type="checkbox" checked={config.recirculation} onChange={e=>set('recirculation',e.target.checked)}/></label>
        </>}
        {family==='exchanger'&&(item.id==='mine-snow-exchanger'?<p>Пакет из {config.plates} пластин</p>:<Num label="Количество пластин" value={config.plates} min={2} max={120} onChange={n=>set('plates',Math.round(n))}/>)}
        {family==='water'&&<Select label="Управляющий клапан" value={config.valve} options={['Стандартный регулирующий','Цифровой','Механический']} onChange={v=>set('valve',v)}/>}
        {['group','headers','water'].includes(family)&&<details className="detail"><summary>Комплектация для закупки</summary>
          <Select label="Спецификация" value={item.purchase??'assembly'} options={[{value:'assembly',label:'Закупка узла целиком'},{value:'components',label:'Закупка компонентов'}]} onChange={v=>update(i=>i.purchase=v as Item['purchase'])}/>
          {item.purchase==='components'&&<>
            <Select label="Добавить компонент" value="" options={[{value:'',label:'Выбрать'},...[...catalog,...library].filter(i=>i.id!==item.id).map(i=>({value:i.id,label:i.name}))]} onChange={v=>{
              const o=[...catalog,...library].find(i=>i.id===v);if(o)update(i=>{i.accessory??=[];i.accessory.push(structuredClone(o))})
            }}/>
            {(item.accessory??[]).map((o,k)=><div className="split" key={k}><small>{o.name}</small><IconButton label="Убрать из комплектации" onClick={()=>update(i=>i.accessory!.splice(k,1))}><Trash2 size={14}/></IconButton></div>)}
          </>}
        </details>}
        {family!=='generic'&&<div className="paired"><Num label="Вход / магистраль" value={config.diameter} min={1} suffix="мм" onChange={n=>set('diameter',n)}/><Num label="Выход / контур" value={config.secondaryDiameter} min={1} suffix="мм" onChange={n=>set('secondaryDiameter',n)}/></div>}
      </div>
    </div>}
    {tab==='ports'&&<>
      <CollectorReference id={item.id} circuits={config.circuits}/>
      <div className="port-visual">
        <div className="port-view-actions">
          <Select label="Грань" value={face} options={Object.entries(faces).map(([value,label])=>({value,label}))} onChange={v=>setFace(v as keyof typeof faces)}/>
          <button className={action==='orbit'?'primary':'subtle'} onClick={()=>setAction('orbit')}>Обзор</button>
          <button className={action==='add'?'primary':'subtle'} onClick={()=>setAction('add')}>Добавить на корпус</button>
          <button className={action==='move'?'primary':'subtle'} disabled={!selectedPort} onClick={()=>setAction('move')}>Перенести</button>
        </div>
        <Suspense fallback={<p className="hint">Загрузка модели</p>}><PortViewport item={preparedWithVariants} face={face} selected={selectedPort} action={action} onChange={value=>{
          if(typeof value==='string'){setSelectedPort(value);return}
          const id=action==='move'?selectedPort:uid()
          if(!id)return
          update(q=>{
            if(!manual){q.ports=structuredClone(prepared.ports);q.paths=structuredClone(prepared.paths??[])}
            const old=q.ports.find(p=>p.id===id)
            if(old){
              const throwMm=old.projection??28
              old.at=value.at.map((n,j)=>n+value.direction[j]*(throwMm-28)) as Vec
              old.direction=value.direction;delete old.bodyFace;delete old.recess
              old.evidence={...old.evidence,position:editable,direction:editable}
            }
            else q.ports.push({...port('Патрубок '+(q.ports.length+1),value.at),id,direction:value.direction,projection:28,status:'reserve',evidence:{position:editable,direction:editable,projection:editable}})
            q.verified=false
          })
          setManual(true);setAction('orbit');setSelectedPort(id)
        }}/></Suspense>
        <p className="hint">{action==='orbit'?'Выберите патрубок в сцене или списке.':'Нажмите на поверхность, чтобы задать ось и торец патрубка.'}</p>
      </div>
      <label className="toggle-row">Точные координаты и ручные связи <input type="checkbox" checked={manual} disabled={!!item.evidence?.length} onChange={e=>{
        if(e.target.checked){update(i=>{i.ports=structuredClone(prepared.ports);i.paths=structuredClone(prepared.paths??[])})}
        setManual(e.target.checked)
      }}/></label>
      {!!prepared.mountingReferences?.length&&<details className="detail"><summary>Справочные отверстия и оси</summary>
        <p>Показаны данные источника. Присоединение трубы требует координат торца.</p>
        <ul>{prepared.mountingReferences.map(r=><li key={r.id}>{r.name} · {r.connection}{r.x!==undefined&&` · X ${r.x} мм`}{r.z!==undefined&&` · Z ${r.z} мм`}{r.spacing!==undefined&&` · шаг ${r.spacing} мм`} · {r.source}</li>)}</ul>
      </details>}
      {prepared.ports.length>1&&dimensionA&&<div className="paired">
        <Select label="Измерить от выбранного патрубка до" value={dimensionPort} options={[{value:'',label:'Выбрать патрубок'},...prepared.ports.filter(q=>q.id!==selectedPort).map(q=>({value:q.id!,label:q.name}))]} onChange={setDimensionPort}/>
        {dimensionB&&dimensionA!==dimensionB&&<output>{fmt(distance(dimensionA.at,dimensionB.at))} мм между центрами торцов</output>}
      </div>}
      <div className="dialog-grid">{prepared.ports.map((pin,i)=><article className={'point-row '+(selectedPort===pin.id?'port-selected':'')} key={pin.id}>
        <div className="split"><button className="subtle" onClick={()=>setSelectedPort(pin.id)}>{pin.name}</button>{manual&&<IconButton label="Удалить патрубок" onClick={()=>update(q=>{const id=q.ports[i].id;q.ports.splice(i,1);q.paths?.forEach(c=>{c.ports=c.ports.filter(v=>v!==id)})})}><Trash2 size={15}/></IconButton>}</div>
        <code>{pin.at.map(fmt).join(' / ')} мм · Ø{pin.diameter}</code>
        {manual&&<>
          <div className="paired"><Txt label="Назначение" value={pin.name} onChange={v=>update(q=>q.ports[i].name=v)}/><Txt label="Инженерная система" value={pin.service??''} onChange={v=>update(q=>q.ports[i].service=v)}/></div>
          <div className="triple">{pin.at.map((n,j)=><Num key={j} label={['X торца','Y торца','Z торца'][j]} value={n} suffix="мм" precision={6} onChange={v=>portEdit(pin.id!,{position:editable},q=>q.at[j]=v)}/>)}</div>
          <div className="triple">{pin.direction.map((n,j)=><Num key={j} label={['Вектор X','Вектор Y','Вектор Z'][j]} value={item.ports.find(q=>q.id===pin.id)?.direction[j]??n} precision={6} onChange={v=>portEdit(pin.id!,{direction:editable},q=>q.direction[j]=v)}/>)}</div>
          {(canConfirmPortSurvey(pin,'position')||canConfirmPortSurvey(pin,'direction')||isInstanceSurvey(pin.evidence?.position)||isInstanceSurvey(pin.evidence?.direction))&&<div className="detail">
            <p className="hint">Замер только для этого экземпляра. Посадка и резьба не подтверждаются.</p>
            {(['position','direction'] as const).map(field=>{
              const name=field==='position'?'XYZ торца':'Направление',entry=pin.evidence?.[field]
              return isInstanceSurvey(entry)?<p key={field}>{name}: по замеру · {entry?.checked}</p>:
                canConfirmPortSurvey(pin,field)&&<button className="subtle" type="button" key={field} onClick={()=>confirmSurvey(pin,field)}>{field==='position'?'Подтвердить XYZ по замеру':'Подтвердить направление по замеру'}</button>
            })}
          </div>}
          <div className="paired"><Num label="Наружный Ø соединения / трубы" suffix="мм" min={1} value={pin.diameter} onChange={v=>portEdit(pin.id!,{diameters:editable},q=>q.diameter=v)}/><Num label="DN" value={pin.dn??0} min={0} onChange={v=>portEdit(pin.id!,{diameters:editable},q=>q.dn=v||undefined)}/></div>
          <div className="paired"><Num label="Наружный Ø резьбы" suffix="мм" min={0} precision={6} value={pin.threadOutside??0} onChange={v=>portEdit(pin.id!,{diameters:editable},q=>q.threadOutside=v||undefined)}/><Num label="Ø прохода" suffix="мм" min={0} precision={6} value={pin.bore??0} onChange={v=>portEdit(pin.id!,{diameters:editable},q=>q.bore=v||undefined)}/></div>
          <Select label="Использование" value={pin.function??'pipe'} options={[{value:'pipe',label:'Подключение трубы'},{value:'service',label:'Сервисное отверстие'}]} onChange={v=>update(q=>q.ports[i].function=v as 'pipe'|'service')}/>
        </>}
        <div className="paired"><Select label="Статус" value={pin.status??'active'} options={[{value:'active',label:'Рабочий'},{value:'reserve',label:'Резервный'},{value:'unused',label:'Не используется'}]} onChange={v=>{if(!manual){setManual(true);update(q=>{q.ports=structuredClone(prepared.ports);q.paths=prepared.paths})}update(q=>q.ports[i].status=v as 'active'|'reserve'|'unused')}}/>
        {manual&&<Select label="Тип соединения" value={pin.type??'Резьба внутренняя'} options={[...new Set([pin.type??'Резьба внутренняя',...portTypes])]} onChange={v=>update(q=>q.ports[i].type=v)}/>}</div>
        {manual&&<div className="paired"><Txt label="Резьба (например, G 1)" value={pin.thread??''} onChange={v=>update(q=>q.ports[i].thread=v)}/><Txt label="Стандарт резьбы" value={pin.threadStandard??''} onChange={v=>update(q=>q.ports[i].threadStandard=v)}/>
        <Num label="Выступ / монтажная длина" value={pin.projection??28} min={0} max={2000} suffix="мм" precision={6} onChange={n=>portEdit(pin.id!,{projection:editable},q=>{
          if(q.bodyFace){const delta=n-(q.projection??28);q.at=q.at.map((value,j)=>value+delta*q.direction[j]) as Vec;if(delta)q.evidence=unconfirmInstanceSurvey(q,['position']).evidence}
          q.projection=n
        })}/>
        <Num label="Глубина посадки" value={pin.insertion??0} min={0} suffix="мм" onChange={n=>update(q=>q.ports[i].insertion=n)}/>
        <Txt label="Серия соединения" value={pin.connectionSystem??pin.system??''} onChange={v=>update(q=>{q.ports[i].connectionSystem=v;q.ports[i].system=v})}/><Num label="Ориентация" value={pin.rotation??0} suffix="°" onChange={n=>update(q=>q.ports[i].rotation=n)}/>
        <Select label="Поток у патрубка" value={pin.flow??'both'} options={[{value:'both',label:'Любое направление'},{value:'in',label:'Вход'},{value:'out',label:'Выход'}]} onChange={v=>update(q=>q.ports[i].flow=v as 'in'|'out'|'both')}/>
        <Txt label="Разрешённые переходники" placeholder="Артикулы через запятую" value={pin.adapterIds?.join(', ')??''} onChange={v=>update(q=>q.ports[i].adapterIds=[...new Set(v.split(/[,;]+/).map(x=>x.trim()).filter(Boolean))])}/></div>}
        {!!pin.evidence&&<details className="detail"><summary>Достоверность патрубка</summary><EvidenceList entries={Object.values(pin.evidence)}/></details>}
      </article>)}</div>
      {manual&&<button className="subtle full" onClick={()=>update(q=>q.ports.push({...port('Новый патрубок',[0,0,0]),id:uid(),status:'reserve',evidence:{position:editable,direction:editable,projection:editable}}))}><Plus size={16}/> Добавить патрубок</button>}
      <div className="spaced"><h3>Внутренние каналы</h3>
      {(prepared.paths??[]).map((c,k)=><details key={c.id} className="detail"><summary>{c.name}</summary>
        {manual&&<Txt label="Название канала" value={c.name} onChange={v=>update(q=>{q.paths![k].name=v})}/>}
        {prepared.ports.map(pin=><label key={pin.id} className="toggle-row">{pin.name}<input type="checkbox" checked={c.ports.includes(pin.id!)} disabled={!manual} onChange={e=>update(q=>{const a=q.paths![k];a.ports=e.target.checked?[...a.ports,pin.id!]:a.ports.filter(x=>x!==pin.id)})}/></label>)}
        {manual&&<button className="subtle" onClick={()=>update(q=>q.paths!.splice(k,1))}><Trash2 size={15}/> Удалить канал</button>}
      </details>)}{!prepared.paths?.length&&<p className="hint">Внутренние каналы не заданы.</p>}
      {manual&&<button className="subtle full spaced" onClick={()=>update(q=>{q.paths??=[];q.paths.push({id:uid(),name:'Контур',ports:[]})})}><Plus size={16}/> Добавить канал</button>}</div>
    </>}
    {tab==='zones'&&<>
      <Select label="Добавить монтажную зону" value="" options={[{value:'',label:'Выбрать назначение'},...zoneNames]} onChange={v=>v&&update(i=>{i.zones??=[];i.zones.push(defaultZone(i,v))})}/>
      {(item.zones??[]).map((z,i)=><div key={z.id} className="point-row">
        <div className="split"><strong>{z.label}</strong><IconButton label="Удалить зону" onClick={()=>update(q=>q.zones!.splice(i,1))}><Trash2 size={15}/></IconButton></div>
        <div className="triple">{z.size.map((n,j)=><Num label={['Ширина','Высота','Глубина'][j]} suffix="мм" min={1} key={j} value={n} onChange={v=>update(q=>q.zones![i].size[j]=v)}/>)}</div>
        <div className="triple">{z.at.map((n,j)=><Num label={['X','Y','Z'][j]} suffix="мм" key={j} value={n} onChange={v=>update(q=>q.zones![i].at[j]=v)}/>)}</div>
      </div>)}
    </>}
    {finalRows.length>0&&<div className="relink-preview"><h3>Подключения после изменения</h3>
      {finalRows.map(r=><div key={r.pipe+r.edge}><span>{r.from}{r.to&&r.to!==r.from?' → '+r.to:''}</span><b className={'relink-'+r.status}>{{kept:'Сохраняется',adapter:'Проверить переход',reroute:'Изменятся координаты',lost:'Останется свободный конец'}[r.status]}</b></div>)}</div>}
    <div className="dialog-actions"><button className="subtle" onClick={saveConfigured}><Save size={16}/> В личную библиотеку</button><button className="primary" onClick={()=>{if(!safe())return notice('Проверьте название, направления и диаметры патрубков');if(finalRows.some(r=>r.status==='lost')&&!window.confirm('Изменение оставит свободные концы труб. Применить?'))return;apply(preparedWithVariants,finalRows)}}><Check size={16}/> Применить</button></div>
  </Modal>
}
