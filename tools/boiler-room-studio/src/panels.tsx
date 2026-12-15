import type { Orientation } from './orientation'
import { roomWithContour, validRoomContour } from './roomShape'
import { anchorFor } from './model'
import { isPortTaken } from './topology'
import {ProductBrowser} from './ProductBrowser'
import { RoomPlanner } from './RoomPlanner'
import { PositionTools } from './cadPanels'
import { useState } from 'react'
import { Box, Copy, Eye, EyeOff, Grid2X2, Layers3, Lock, PanelLeftClose, PanelRightClose, Plus, RotateCw, PencilRuler, Settings2, Trash2, Unlock, Unplug, BrickWall } from 'lucide-react'
import { type Item, type Project, type Unit, type Pipe, type Room, type Vec, type Opening, fmt, fittingNames, materials, outline, pipePoints, portAt, uid, distance } from './model'
import { useStore } from './storage'
import { IconButton, Num, Section, Select, Txt, ItemPreview, fileData } from './ui'

type Commit=(fn:(p:Project)=>void)=>void
export function CatalogPanel({resize,p,library,onAdd,onLibrary,close,tab,setTab,commit}:{resize?:React.ReactNode;p:Project;library:Item[];onAdd:(i:Item)=>void;onLibrary:()=>void;close:()=>void;tab:string;setTab:(s:string)=>void;commit:Commit}){
  return <aside className="sidebar catalog-panel">{resize}<div className="panel-title"><div><Box size={18}/><h2>Библиотека</h2></div><IconButton label="Свернуть библиотеку" onClick={close}><PanelLeftClose size={17}/></IconButton></div>
    <div className="side-tabs">
      <button className={tab==='catalog'?'current':''} onClick={()=>setTab('catalog')}><Grid2X2 size={15}/> Каталог</button>
      <button className={tab==='layers'?'current':''} onClick={()=>setTab('layers')}><Layers3 size={16}/> Слои</button>
    </div>
    {tab==='layers'?<div className="sidebar-body layers-body">
      <p className="upper">Инженерные системы</p>
      {p.layers.map(l=><div className="layer" key={l.id}>
        <input type="color" aria-label={'Цвет '+l.name} value={l.color} onChange={e=>commit(d=>{d.layers.find(x=>x.id===l.id)!.color=e.target.value})}/>
        <button className="layer-name" onClick={()=>commit(d=>{const only=d.layers.filter(x=>x.visible).length===1&&l.visible;d.layers.forEach(x=>x.visible=only||x.id===l.id)})} title="Показать отдельно">{l.name}</button>
        <IconButton label={l.visible?'Скрыть слой':'Показать слой'} onClick={()=>commit(d=>{d.layers.find(x=>x.id===l.id)!.visible=!l.visible})}>{l.visible?<Eye size={15}/>:<EyeOff size={15}/>}</IconButton>
        <IconButton label={l.locked?'Разблокировать слой':'Блокировать слой'} onClick={()=>commit(d=>{d.layers.find(x=>x.id===l.id)!.locked=!l.locked})}>{l.locked?<Lock size={14}/>:<Unlock size={14}/>}</IconButton>
      </div>)}
      <button className="subtle full" onClick={()=>commit(d=>d.layers.forEach(l=>l.visible=true))}>Показать все слои</button>
    </div>:<ProductBrowser library={library} onAdd={onAdd} onLibrary={onLibrary} tab={tab} setTab={setTab} commit={commit}/>}
  </aside>
}

type UnitProps={u:Unit;p:Project;commit:Commit;transform:(id:string,at:Vec,angle:number,orientation?:Orientation)=>void;duplicate:()=>void;remove:()=>void;saved:(i:Item)=>void;selection:string[];configure:(tab?:'body'|'ports')=>void;routeFrom:(u:Unit,i:number)=>void;spin:(u:Unit,n:number)=>void}
function UnitFields({u,p,commit,transform,duplicate,remove,saved,selection,configure,routeFrom,spin}:UnitProps){
  const [tab,setTab]=useState('props')
  const patch=(fn:(u:Unit)=>void)=>commit(d=>fn(d.units.find(x=>x.id===u.id)!))
  const [w,h,d]=u.item.size
  return <>
    <ItemPreview item={u.item}/>
    <div className="side-tabs inspector-tabs">
      <button className={tab==='props'?'current':''} onClick={()=>setTab('props')}>Параметры</button>
      <button className={tab==='ports'?'current':''} onClick={()=>setTab('ports')}>Подключения <span>{u.item.ports.length}</span></button>
    </div>
    <div className="sidebar-body inspector-body">
    {tab==='props'?<>
      <PositionTools u={u} p={p} commit={commit} transform={transform} selection={selection}/>
      {u.item.shape==='press-tee'&&<Section name="Ответвление тройника">
        <Num label="Угол ответвления" value={u.teeSpin??0} suffix="°" onChange={n=>spin(u,n)}/>
        <div className="cad-tee-angles">{[0,90,180,270].map(n=><button className="subtle" key={n} onClick={()=>spin(u,n)}>{n}°</button>)}</div>
        {!isPortTaken(p,anchorFor(u,2))&&<button className="subtle full spaced" onClick={()=>routeFrom(u,2)}>Проложить от ответвления</button>}
      </Section>}
      <Section name="Конфигурация">
        <button className="subtle full" onClick={()=>configure('body')}><PencilRuler size={16}/> Размеры и патрубки</button>
        {u.item.config&&<p className="hint spaced">{u.item.config.family==='group'?(u.item.config.hand==='left'?'Насос слева':'Насос справа'):u.item.config.volume&&['vessel','boiler-tank'].includes(u.item.config.family)?u.item.config.volume+' л · универсальная модель':'Параметрическая модель'}</p>}
      </Section>
      <Section name="Габариты">
        <div className="property"><span>Ширина</span><b>{fmt(w)} <small>mm</small></b></div>
        <div className="property"><span>Высота</span><b>{fmt(h)} <small>mm</small></b></div>
        <div className="property"><span>Глубина</span><b>{fmt(d)} <small>mm</small></b></div>
      </Section>
      <Section name="Монтаж">
        <Txt label="Имя в проекте" value={u.name??u.item.name} onChange={v=>patch(x=>{x.name=v})}/>
        <Num label="Зона обслуживания" min={0} value={u.item.clearance??0} onChange={n=>patch(x=>{x.item.clearance=n})} suffix="mm"/>
        <button className="subtle full" onClick={()=>saved({...u.item,id:uid(),group:'Моя библиотека'})}><Plus size={15}/> В мою библиотеку</button>
      </Section>
    </>:<Section name="Точки подключения">
      <button className="primary full" onClick={()=>configure('ports')}><PencilRuler size={15}/> Патрубки</button>
      {u.item.ports.length===0&&<p className="hint">У модели нет заданных подключений</p>}
      {u.item.ports.map((a,i)=>{
        const at=portAt(u,a)
        return <div className="point-row" key={i}><strong>{a.name}</strong><code>{at.map(fmt).join(' / ')} mm</code><span className="hint">Ø{fmt(a.diameter)} мм · {a.type??'Подключение'}</span>{!isPortTaken(p,anchorFor(u,i))&&a.status!=='reserve'&&a.status!=='unused'&&a.function!=='service'&&<button className="subtle" onClick={()=>routeFrom(u,i)}>Начать трубу</button>}</div>
      })}
      {p.pipes.some(l=>l.start?.unit===u.id||l.end?.unit===u.id)&&<button className="subtle full" onClick={()=>commit(d=>{
        for(const l of d.pipes){
          if(d.layers.find(k=>k.id===l.layer)?.locked)continue
          const pts=pipePoints(d,l)
          if(l.start?.unit===u.id){l.points[0]=pts[0];delete l.start}
          if(l.end?.unit===u.id){l.points[l.points.length-1]=pts.at(-1)!;delete l.end}
        }
      })}><Unplug size={15}/> Отсоединить трубопроводы</button>}
    </Section>}
    </div>
    <div className="inspector-footer">
      <IconButton label="Дублировать" onClick={duplicate}><Copy size={17}/></IconButton>
      <IconButton label={u.locked?'Разблокировать':'Зафиксировать положение'} active={u.locked} onClick={()=>patch(x=>{x.locked=!x.locked})}>{u.locked?<Lock size={17}/>:<Unlock size={17}/>}</IconButton>
      <IconButton label="Повернуть на 90°" onClick={()=>transform(u.id,u.at,u.angle+90)}><RotateCw size={17}/></IconButton>
      <IconButton label="Удалить выделенное" className="danger-icon" onClick={remove}><Trash2 size={17}/></IconButton>
    </div>
  </>
}

export function PipeFields({pipe,p,change,draft=false}:{pipe:Pipe;p:Project;change:(fn:(pipe:Pipe)=>void)=>void;draft?:boolean}){
  const disabled=!draft&&p.layers.find(l=>l.id===pipe.layer)?.locked
  const set=<K extends keyof Pipe>(key:K,value:Pipe[K])=>change(x=>{x[key]=value})
  const pts=draft?pipe.points:pipePoints(p,pipe)
  return <fieldset disabled={disabled}>
    <Section name="Параметры трубы">
      <Select label="Система" value={pipe.layer} options={p.layers.filter(l=>!l.locked||l.id===pipe.layer).map(l=>({value:l.id,label:l.name}))} onChange={v=>set('layer',v)}/>
      <Select label="Материал" value={pipe.material} options={materials} onChange={v=>set('material',v)}/>
      <div className="paired"><Num label="Наружный Ø" min={1} max={1000} value={pipe.diameter} onChange={v=>set('diameter',v)} suffix="mm"/><Num label="Условный проход" min={1} value={pipe.dn} onChange={v=>set('dn',v)} suffix="mm"/></div>
      <div className="paired"><Num label="Изоляция" min={0} value={pipe.insulation} onChange={v=>set('insulation',v)} suffix="mm"/><Num label="Цена / м" min={0} value={pipe.price} onChange={v=>set('price',v)} suffix="₽"/></div>
      <Txt label="Производитель" value={pipe.maker} onChange={v=>set('maker',v)}/>
      <Txt label="Серия" value={pipe.series} onChange={v=>set('series',v)}/>
      <Select label="Тип соединения" value={pipe.joint} options={['Пресс','Резьба','Сварка','Пайка','Компрессия','Раструб']} onChange={v=>set('joint',v)}/>
      <Select label="Фитинги поворота" value={pipe.fittings} options={[{value:'auto',label:'По углу трассы'},{value:'none',label:'Без фитингов'},...fittingNames]} onChange={v=>set('fittings',v)}/>
      <label className="toggle-row">Автофитинги на концах <input type="checkbox" checked={pipe.connectors!==false} onChange={e=>set('connectors',e.target.checked)}/></label>
      <label className="toggle-row">Цвет материала <input type="color" value={pipe.color} onChange={e=>set('color',e.target.value)}/></label>
    </Section>
    {!draft&&<Section name="Точки трассы">
      <p className="hint">Длина по оси · {fmt(pts.slice(1).reduce((n,q,i)=>n+distance(q,pts[i]),0))} mm</p>
      {pts.map((pt,i)=>{
        const anchor=i===0?pipe.start??pipe.branchStart:i===pts.length-1?pipe.end??pipe.branchEnd:undefined
        return <div className="point-row" key={i}><div className="split"><strong>{i+1}. {anchor?('port' in anchor?'Патрубок':'Врезка в трубу'):'Узел трассы'}</strong>{anchor&&<IconButton label="Отсоединить точку" onClick={()=>change(x=>{x.points[i]=pt;if(i===0){delete x.start;delete x.branchStart}else{delete x.end;delete x.branchEnd}})}><Unplug size={14}/></IconButton>}
        {!anchor&&pts.length>2&&<IconButton label="Удалить узел" onClick={()=>change(x=>{x.points.splice(i,1)})}><Trash2 size={14}/></IconButton>}</div>
        {anchor?<code>{pt.map(fmt).join(' / ')} mm</code>:<div className="triple">{pt.map((n,j)=><Num key={j} label={['X','Y','Z'][j]} value={n} onChange={v=>change(x=>{x.points[i][j]=v})}/>)}</div>}</div>
      })}
      <button className="subtle full" onClick={()=>change(x=>{const i=pts.length-2;x.points.splice(i+1,0,pts[i].map((n,j)=>(n+pts[i+1][j])/2) as Vec)})}><Plus size={15}/> Добавить узел</button>
    </Section>}
  </fieldset>
}
export function RoomFields({p,commit,notice}:{p:Project;commit:Commit;notice:(s:string)=>void}){
  const r=p.room,linked=!!p.house?.boiler
  const patch=(fn:(r:Room)=>void)=>commit(d=>fn(d.room))
  function dims(k:'width'|'depth'|'height'|'thickness',v:number){
    patch(r=>{if(r.outline&&(k==='width'||k==='depth'))r.outline.forEach(q=>{const i=k==='width'?0:1;q[i]*=v/r[k]});r[k]=v})
  }
  const changeOpening=(id:string,fn:(o:Opening)=>void)=>patch(r=>fn(r.openings.find(o=>o.id===id)!))
  const add=(type:string)=>patch(r=>r.openings.push({id:uid(),type,wall:0,offset:200,width:type==='Дверь'?900:type==='Окно'?800:200,height:type==='Дверь'?2050:type==='Окно'?650:250,sill:type==='Дверь'?0:type==='Окно'?1400:1800,swing:'Внутрь, вправо'}))
  const pointEdit=(i:number,j:number,n:number)=>{
    const vertices=structuredClone(outline(r));vertices[i][j]=n
    if(!validRoomContour(vertices)){notice('Контур пересекает себя или содержит слишком короткую стену.');return}
    commit(d=>d.room=roomWithContour(d.room,vertices))
  }
  const [custom,setCustom]=useState(!!r.outline)
  return <>
    <RoomPlanner p={p} commit={commit} notice={notice}/>
    <Section name="Размеры помещения">
      {linked?<p className="hint">Габариты и высота связаны с комнатой. Измените их в разделе «План дома».</p>:<>
      <div className="paired">
        <Num label="Длина X" min={500} max={50000} value={r.width} onChange={v=>dims('width',v)} suffix="mm"/>
        <Num label="Ширина Z" min={500} max={50000} value={r.depth} onChange={v=>dims('depth',v)} suffix="mm"/>
        {r.roof?<div className="field"><span>Верх скатов</span><strong>{fmt(r.height)} мм</strong></div>:<Num label="Потолок Y" min={500} max={12000} value={r.height} onChange={v=>dims('height',v)} suffix="мм"/>}
        <Num label="Толщина стен" min={25} max={1500} value={r.thickness} onChange={v=>dims('thickness',v)} suffix="mm"/>
      </div>
      <Select label="Контур" value={!r.outline?'rect':custom?'custom':'l'} options={[{value:'rect',label:'Прямоугольный'},{value:'l',label:'Г-образный'},{value:'custom',label:'Произвольный'}]} onChange={v=>{
        setCustom(v==='custom')
        if(v==='rect')patch(r=>{delete r.outline;r.openings=r.openings.filter(o=>o.wall<4)})
        else if(v==='l')patch(r=>{const {width:w,depth:d}=r;r.outline=[[0,0],[w,0],[w,d*.57],[w*.6,d*.57],[w*.6,d],[0,d]]})
        else patch(r=>{r.outline??=outline(r)})
      }}/>
      {custom&&outline(r).map((pt,i)=><div className="point-row" key={i}><div className="split"><strong>Вершина {i+1}</strong><IconButton label="Удалить вершину" disabled={outline(r).length<=3} onClick={()=>patch(r=>{r.outline!.splice(i,1);r.openings=r.openings.filter(o=>o.wall<r.outline!.length)})}><Trash2 size={14}/></IconButton></div><div className="paired"><Num label="X" value={pt[0]} onChange={v=>pointEdit(i,0,v)}/><Num label="Z" value={pt[1]} onChange={v=>pointEdit(i,1,v)}/></div></div>)}
      {custom&&<button className="subtle full" onClick={()=>patch(r=>{const pts=r.outline!,a=pts.at(-1)!,b=pts[0];pts.push([(a[0]+b[0])/2,(a[1]+b[1])/2])})}><Plus size={15}/> Вершина</button>}
      </>}
    </Section>
    <Section name="Стены и проёмы">
      <div className="paired"><button className="subtle" onClick={()=>add('Окно')}><Plus size={14}/> Окно</button><button className="subtle" onClick={()=>add('Дверь')}><Plus size={14}/> Дверь</button></div>
      <div className="paired"><button className="subtle" onClick={()=>add('Вентиляция')}><Plus size={14}/> Вентиляция</button><button className="subtle" onClick={()=>patch(r=>r.partitions.push({id:uid(),from:[r.width*.55,300],to:[r.width*.55,1300],thickness:100}))}><Plus size={14}/> Перегородка</button></div>
      <button className="subtle full" onClick={()=>patch(r=>r.partitions.push({id:uid(),kind:'column',from:[r.width*.72-125,r.depth*.44],to:[r.width*.72+125,r.depth*.44],thickness:250}))}><Plus size={14}/> Колонна</button>
      {r.openings.map(o=><details className="detail" key={o.id}><summary>{o.type} · стена {o.wall+1}</summary>
        <Select label="Стена" value={String(o.wall)} options={outline(r).map((_,i)=>({value:String(i),label:'Стена '+(i+1)}))} onChange={v=>changeOpening(o.id,o=>o.wall=Number(v))}/>
        <div className="paired">{(['offset','width','sill','height'] as const).map((k,i)=><Num key={k} label={['От начала','Ширина','От пола','Высота'][i]} min={i%2?10:0} value={o[k]} onChange={v=>changeOpening(o.id,o=>o[k]=v)} suffix="mm"/>)}</div>
        {o.type==='Дверь'&&<Select label="Открывание" value={o.swing??'Внутрь, вправо'} options={['Внутрь, вправо','Внутрь, влево','Наружу, вправо','Наружу, влево']} onChange={v=>changeOpening(o.id,o=>o.swing=v)}/>}
        <button className="subtle full" onClick={()=>patch(r=>{r.openings=r.openings.filter(x=>x.id!==o.id)})}><Trash2 size={14}/> Удалить проём</button></details>)}
      {r.partitions.map((k,i)=><details key={k.id} className="detail"><summary>{k.kind==='column'?'Колонна':k.kind==='beam'?'Балка':k.kind==='step'?'Ступень':'Перегородка'} {i+1}</summary>
        {(['from','to'] as const).map((key,j)=><div className="paired" key={key}>{k[key].map((n,d)=><Num key={d} label={(j?'Конец ':'Начало ')+(d?'Z':'X')} value={n} onChange={v=>patch(r=>{r.partitions[i][key][d]=v})}/>)}</div>)}
        <Num label="Толщина" value={k.thickness} min={10} suffix="mm" onChange={v=>patch(r=>{r.partitions[i].thickness=v})}/>
        <button className="subtle full" onClick={()=>patch(r=>{r.partitions=r.partitions.filter(x=>x.id!==k.id)})}><Trash2 size={14}/> Удалить</button></details>)}
    </Section>
    <Section name="Проходы и защитные гильзы">
      {(p.penetrations??[]).map((g,i)=><details className="detail" key={g.id}><summary>{g.name} · Ø{g.diameter} мм</summary>
        <Txt label="Обозначение" value={g.name} onChange={v=>commit(d=>d.penetrations![i].name=v)}/>
        <div className="triple">{g.at.map((n,j)=><Num key={j} label={['X','Y','Z'][j]} value={n} suffix="мм" onChange={v=>commit(d=>d.penetrations![i].at[j]=v)}/>)}</div>
        <div className="paired"><Num label="Внутренний диаметр" value={g.diameter} min={1} suffix="мм" onChange={v=>commit(d=>d.penetrations![i].diameter=v)}/>
        <Num label="Длина" value={g.length} min={1} suffix="мм" onChange={v=>commit(d=>d.penetrations![i].length=v)}/></div>
        <Select label="Ось гильзы" value={g.direction.findIndex(v=>v!==0).toString()} options={[{value:'0',label:'X'},{value:'1',label:'Y'},{value:'2',label:'Z'}]} onChange={v=>commit(d=>d.penetrations![i].direction=[0,1,2].map(i=>i===+v?1:0) as Vec)}/>
        <button className="subtle full" onClick={()=>commit(d=>d.penetrations=d.penetrations?.filter(x=>x.id!==g.id))}><Trash2 size={15}/> Удалить гильзу</button>
      </details>)}
      <button className="subtle full" onClick={()=>commit(d=>{d.penetrations??=[];d.penetrations.push({id:uid(),name:'Гильза',at:[d.room.width/2,900,0],direction:[0,0,1],diameter:70,length:d.room.thickness})})}><Plus size={15}/> Добавить проход</button>
    </Section>
    <Section name="Подложка плана">
      <label className="subtle file-field full"><Plus size={15}/> Загрузить изображение<input type="file" accept="image/*" onChange={async e=>{
        const f=e.target.files?.[0];if(!f)return
        try{
          const data=await fileData(f),img=new Image();img.src=data;await img.decode()
          patch(r=>{r.plan={data,width:r.width,depth:Math.round(r.width*img.naturalHeight/img.naturalWidth),x:0,z:0,opacity:.65}})
        }catch{notice('Не удалось прочитать изображение')}
      }}/></label>
      {r.plan&&<><div className="paired">
        {(['width','depth','x','z'] as const).map((key,i)=><Num key={key} label={['Ширина','Длина','Сдвиг X','Сдвиг Z'][i]} value={r.plan![key]} min={i<2?1:undefined} onChange={v=>patch(r=>{r.plan![key]=v})} suffix="mm"/>)}
      </div><Num label="Прозрачность" min={0} max={100} value={Math.round(r.plan.opacity*100)} suffix="%" onChange={v=>patch(r=>{r.plan!.opacity=v/100})}/>
      <button className="subtle full" onClick={()=>patch(r=>{delete r.plan})}><Trash2 size={14}/> Удалить подложку</button></>}
    </Section>
  </>
}
export function Inspector({resize,p,selection,commit,transform,duplicate,remove,close,roomMode,title,children,notice,configure,routeFrom,spin}:{title?:string;resize?:React.ReactNode;p:Project;selection:string[];commit:Commit;transform:UnitProps['transform'];duplicate:()=>void;remove:()=>void;close:()=>void;roomMode:boolean;children?:React.ReactNode;notice:(s:string)=>void;configure:(tab?:'body'|'ports')=>void;routeFrom:(u:Unit,i:number)=>void;spin:(u:Unit,n:number)=>void}){
  const u=p.units.find(u=>u.id===selection[0]),l=p.pipes.find(l=>l.id===selection[0])
  const save=useStore(s=>s.saveItem)
  return <aside className="sidebar inspector">{resize}<div className="panel-title"><div><Settings2 size={18}/><h2>{title??(roomMode?'Помещение':'Свойства')}</h2></div><IconButton label="Свернуть свойства" onClick={close}><PanelRightClose size={17}/></IconButton></div>
    {children?<div className="sidebar-body inspector-body">{children}</div>:roomMode?<div className="sidebar-body inspector-body"><RoomFields key={p.id} p={p} commit={commit} notice={notice}/></div>:u?<UnitFields key={u.id} u={u} p={p} commit={commit} transform={transform} duplicate={duplicate} remove={remove} selection={selection} configure={configure} routeFrom={routeFrom} spin={spin} saved={i=>{save(i);notice('Модель добавлена в библиотеку')}}/>:l?
      <><div className="sidebar-body inspector-body"><PipeFields key={l.id} pipe={l} p={p} change={fn=>commit(d=>fn(d.pipes.find(p=>p.id===l.id)!))}/></div><div className="inspector-footer"><IconButton label="Удалить трубопровод" onClick={remove}><Trash2 size={17}/></IconButton></div></>:
      <div className="empty-inspector"><BrickWall size={27}/><p>Выберите элемент на сцене</p><small>Здесь появятся координаты, размеры и подключения.</small></div>}
  </aside>
}
