import { catalog, normalizeEquipment, type Evidence, type Item, type Port, type Vec } from './model'
import { commitConfig, defaultConfig } from './equipment'
import manufacturerData from './productData.json'

export type SourceRecord = {
  maker: string
  sku: string
  name: string
  series: string
  category: number
  section?: string
  spec?: string
  url?: string
  base?: string
  volume?: number
  size?: number[]
}

export type CatalogItem = Item & {
  sourceInfo?: {
    category?: number
    series?: string
    checked?: string
    spec?: string
    grade: 'C' | 'D'
    note?: string
  }
}
export const productGroups = [
  'Настенные газовые котлы','Напольные газовые котлы','Конденсационные котлы','Электрические котлы',
  'Твердотопливные котлы','Бойлеры косвенного нагрева','Буферные ёмкости','Теплоаккумуляторы',
  'Расширительные баки отопления','Расширительные баки водоснабжения','Гидроаккумуляторы',
  'Гидравлические разделители','Распределительные коллекторы отопления','Коллекторы тёплого пола',
  'Коллекторы водоснабжения','Насосные группы прямые','Насосные группы со смесителем',
  'Насосно-смесительные узлы','Циркуляционные насосы','Насосы водоснабжения','Скважинные насосы',
  'Насосные станции','Пластинчатые теплообменники','Сепараторы воздуха','Сепараторы шлама',
  'Комбинированные сепараторы','Грязевики','Магнитные фильтры','Фильтры механической очистки',
  'Обратные клапаны','Шаровые краны','Балансировочные клапаны','Трёхходовые клапаны','Двухходовые клапаны',
  'Термостатические смесители','Предохранительные клапаны','Группы безопасности',
  'Автоматические воздухоотводчики','Редукторы давления','Узлы подпитки','Манометры','Термометры',
  'Термоманометры','Расходомеры','Сервоприводы','Датчики температуры','Датчики давления',
  'Контроллеры отопления','Системы водоподготовки','Системы защиты от протечек','Монтажные рамы и крепления',
  'Трубы','Пресс-фитинги','Резьбовые фитинги','Сварные фитинги','Фитинги PEX',
  'Полипропиленовые фитинги','Фланцевые соединения','Теплоизоляция труб','Элементы систем снеготаяния',
]
export const records: SourceRecord[] = manufacturerData.records
export const verifiedOn = manufacturerData.checked
export const sourceURL = (r:SourceRecord) => r.url || manufacturerData.sources.valtec
export const sourceKey = (r:SourceRecord) => 'source-'+r.maker+'-'+r.sku
export const sourceName = (r:SourceRecord) =>
  r.maker+' '+r.name+(r.volume?' '+r.volume+' л':'')
const baseItem = (id:string) => structuredClone(catalog.find(v=>v.id===id)!)
export const productCatalog:CatalogItem[] = records.filter(r=>r.size && r.base).map(r=>{
  const item=baseItem(r.base!)
  const config=defaultConfig(item)
  config.manualPorts=true
  config.mount=['floor-boiler','tank','hydro'].includes(item.id)?'floor':'wall'
  if(r.volume){
    config.volume=r.volume
    config.mount=r.volume>=35?'floor':'wall'
  } else if(r.base==='tank'){
    // Store only the useful volume stated by the manufacturer.
    config.volume=Number(r.spec?.match(/(\d+)\s*л\b/u)?.[1]??r.spec?.match(/(\d+)\s*л$/u)?.[1]??0)
  }
  return {
    ...item,id:sourceKey(r),name:sourceName(r),maker:r.maker,sku:r.sku,model:r.name,
    size:r.size as Vec,url:sourceURL(r),verified:false,revision:1,price:0,
    config,ports:[],paths:[],clearance:undefined,
    sourceInfo:{category:r.category,series:r.series,spec:r.spec,checked:verifiedOn,grade:'C',
      note:'Габариты по каталогу. Координаты патрубков и зоны обслуживания требуют проверки по монтажному чертежу.'},
  }
})

function personal(base:string,key:string,name:string,note:string,settings?:Parameters<typeof defaultConfig>[0]['config']):CatalogItem{
  const raw=baseItem(base)
  const item=settings?commitConfig(raw,settings,raw.size):raw
  return {...normalizeEquipment(item),id:'mine-'+key,name,model:undefined,sku:undefined,revision:1,price:0,
    group:'Моя котельная',verified:false,sourceInfo:{grade:'D',note}}
}
function circuitGroup(circuits:number,designation:string){
  const config=defaultConfig(baseItem('floor-manifold'))
  config.circuits=circuits
  config.spacing=50
  config.secondaryDiameter=20
  config.connection='bottom'
  return personal('floor-manifold','collector-'+circuits,designation+' · '+circuits+' контуров',
    'Труба 20×2 мм по заданию. Шаг выходов 50 мм и корпус взяты из редактируемого шаблона. Требуется паспорт.',config)
}
const vaillantManual='https://vaillant.tech/images/Vaillant/Instrukcii/Po%20montazu/1%20ecoTEC%20plus%20cs.pdf'
const meibesManual='https://www.meibes.kz/assets/downloads/Catl_Flamco-Comap_RUS_2023-04.pdf#page=19'
const meibesCard='https://onlinethermo.ru/catalog/zaporno-reguliruyushchaya-armatura/gruppy-bystrogo-montazha/17541/'
const meibesDrawing='https://onlinethermo.ru/local/download/?id=54446'
const texCard='https://xn----9sblbbasarddhgpalalendxueoj50a.xn--p1ai/shop/payanye/teploekspert/s-raznesennym-podklyucheniem/teh22r-50n-3-4-teploobmennik-plastinchatyj-payanyj-teploekspert/'
const texDimensions:Evidence={grade:'A',label:'Пакет 75 × 318 × 119 мм; межосевое 42 × 278 мм; DN20; 50 пластин',url:texCard,document:'Карточка и схема производителя',article:'ТЕХ22Р-50Н-3/4',checked:'2026-12-14'}
const texTerminal:Evidence={...texDimensions,grade:'C',label:'Торец по схеме: вылет около 22 мм ±5 мм',note:'Отметки X/Y определены от центра симметрии по межосевым размерам. Вылет по боковому виду. Назначение контуров выбрано для данного проекта.'}
const texSize:Vec=[75,318,119]
const texPort=(id:string,name:string,front:boolean,upper:boolean,flow:'in'|'out'):Port=>({
  id,name,at:[front?-21:21,texSize[1]/2+(upper?139:-139),(front?1:-1)*(texSize[2]/2+22)],direction:[0,0,front?1:-1],
  diameter:20,dn:20,projection:22,type:'Резьба наружная',thread:'3/4',flow,service:front?'primary':'secondary',
  function:'pipe',medium:front?'Первичная сторона · вода':'Вторичная сторона · теплоноситель снеготаяния',
  evidence:{position:texTerminal,direction:texDimensions,projection:texTerminal,thread:{...texDimensions,grade:'C',label:'3/4″ по карточке; наружное исполнение по виду. Буквенный стандарт не указан.'}},
})
const meibesDimensions:Evidence={grade:'A',label:'MeiFlow MK, поколение 8: рис. 1 · В420 × Ш250 × Г246, шаг 125 мм, ось 75 мм от задней плоскости',document:'Паспорт насосной группы MK (Поколение 8)',page:'3, рис. 1',url:meibesDrawing,checked:'2026-12-14',note:'На с. 4 напечатано В240, что расходится с рис. 1 и карточкой артикула. Карточка приводит глубину 255 мм.'}
const meibesPosition:Evidence={...meibesDimensions,grade:'C',label:'Расчётное положение торца по рис. 1 · ориентировочно ±8 мм',note:'Вертикальная база 420 мм, сверху около 34 мм до торца, снизу около 28 мм. Рисунок показывает правую компоновку. Артикул с префиксом ML имеет подачу слева.'}
const meibesThread:Evidence={...meibesDimensions,label:'Верх — 1″ ВР, низ — 1½″ НР под плоское уплотнение',page:'3–4',note:'Буквенное обозначение стандарта резьбы в паспорте отсутствует.'}
const meibesSize:Vec=[250,420,246]
const meibesPitch=125
const meibesPorts=(size:Vec):Port[]=>[
  ['top-flow','Верхняя подача · слева',true,true],['top-return','Верхняя обратка · справа',true,false],
  ['bottom-flow','Нижняя подача · слева',false,true],['bottom-return','Нижняя обратка · справа',false,false],
].map(([id,name,upper,supply])=>({
  id:String(id),name:String(name),at:[supply?-meibesPitch/2:meibesPitch/2,upper?size[1]-34:28,75-size[2]/2],
  direction:[0,upper?1:-1,0],type:upper?'Резьба внутренняя':'Резьба наружная',thread:upper?'1':'1 1/2',seal:upper?undefined:'flat',
  // diameter is the nominal CAD connector bore proxy (DN25), not the thread major OD.
  diameter:25,dn:25,projection:upper?22:16,service:supply?'supply':'return',
  flow:upper===supply?'out':'in',medium:'Вода / пропиленгликоль до 40%',function:'pipe',
  recess:{length:upper?34:28,radius:34},
  evidence:{position:meibesPosition,direction:meibesDimensions,projection:meibesPosition,thread:meibesThread},
}))
const vienaCard='https://www.viena-rus.ru/katalog/boylery-kosvennogo-nagreva/boyler-viena-duplex/boyler-viena-wtd-150-l-napolnyy-nastennyy-nerzh-stal-duplex-2205-moshchnost-zmeevika-35kvt/'
const vienaManual='https://www.viena-rus.ru/upload/iblock/413/jh35tynah7q8l1c6j2wkni342exqkh42.pdf'
const vienaPassport:Evidence={grade:'A',label:'Габариты WTD150L · правое исполнение',document:'Паспорт WTD100L / WTD150L / WTD200L из карточки 108161',article:'108161',url:vienaManual,page:'1 (PDF 2)',checked:'2026-12-14'}
const vienaPhoto:Evidence={grade:'C',label:'Расчётное положение по подписанным видам изделия 108161',article:'108161',url:vienaCard,checked:'2026-12-14',note:'Масштабирование по высоте 1540 мм. Погрешность оценочная: Y ±35 мм, радиальная отметка ±12 мм, угол ±15°. Не использовать как монтажный чертёж.'}
const vienaThreads=[
  ['coil-1-in','Подача змеевика','G 1 · DN25'],['coil-1-out','Обратка змеевика','G 1 · DN25'],
  ['cold','Вход ХВС','G 3/4'],['hot','Выход ГВС','G 3/4'],['recirculation','Рециркуляция','G 1/2'],
  ['drain','Слив бака','G 1'],['safety','Предохранительный клапан','G 1/2'],
  ['sensor-1','Гильза датчика 1 · сервис','G 1/2'],['sensor-2','Гильза датчика 2 · сервис','G 1/2'],
  ['anode','Магниевый анод · сервис','G 3/4'],['inspection','Технологическое отверстие · сервис','G 1 1/4 · DN32'],
]
const vienaSize:Vec=[470,1540,470]
function vienaPorts(size:Vec):Port[]{
  // The pictures are nearly side-on. The front is defined by the Viena logo.
  const positions:[string,number,Port['bodyFace'],string,Port['flow'],number,number][]=[
    ['hot',1360,'right','hot','out',20,26.441],['coil-1-in',1210,'right','supply','in',25,33.249],
    ['sensor-1',1060,'right','service','both',15,20.955],['sensor-2',590,'right','service','both',15,20.955],
    ['recirculation',460,'right','circ','in',15,20.955],['coil-1-out',325,'right','return','out',25,33.249],
    ['cold',175,'right','cold','in',20,26.441],['drain',165,'left','drain','out',25,33.249],
    ['anode',1370,'left','service','both',20,26.441],['inspection',185,'front','service','both',32,41.910],
  ]
  return positions.map(([id,y,face,service,flow,dn,major])=>{
    const [,name,thread]=vienaThreads.find(ref=>ref[0]===id)!
    const projection=3
    const extent=(face==='front'?size[2]:size[0])/2+projection
    return {id,name,at:face==='front'?[0,y,extent]:[face==='right'?extent:-extent,y,0],
      direction:face==='front'?[0,0,1]:[face==='right'?1:-1,0,0],bodyFace:face,
      type:'Резьба внутренняя',thread:thread.replace(/^G /,'').split(' · ')[0],threadStandard:'G',
      threadOutside:major,diameter:dn,dn,service,flow,projection,function:service==='service'?'service':'pipe',
      medium:service==='service'?undefined:service==='supply'||service==='return'?'Теплоноситель змеевика':'Вода ГВС',
      evidence:{position:vienaPhoto,direction:vienaPhoto,projection:vienaPhoto,
        thread:{...vienaPassport,label:'Номинал G по паспорту. Внутреннее исполнение по фотографии',grade:'C'},
        diameters:{grade:'C',label:'Наружный диаметр сопрягаемой резьбы по номиналу G (ISO 228-1). Фактический проход не измерен.'}}}
  })
}
const regional=productCatalog.find(item=>item.maker==='Vaillant'&&item.sku==='0010043979')!
const vaillant:CatalogItem={...structuredClone(regional),id:'mine-vaillant',group:'Моя котельная',
  name:'Vaillant ecoTEC plus VU 25CS/1-5 (N-INT4) R1',model:'VU 25CS/1-5 (N-INT4) R1',sku:'0010024665',
  size:[440,720,348],revision:2,url:vaillantManual,
  evidence:[{grade:'A',label:'Габариты 440 × 720 × 348 мм, оси ряда подключений и сервисные зазоры',document:'Руководство Vaillant ecoTEC plus CS',revision:'0020282280_02',article:'0010024665',url:vaillantManual,page:'7, 11, 72',checked:'2026-12-14'},
    {grade:'Unknown',label:'Высоты торцов и применимость к ревизии R1'}],
  mountingReferences:[
    {id:'heating-flow',name:'Подача отопления',x:-100,z:6,connection:'G 3/4',source:'0020282280_02, с. 11, 13 и 72'},
    {id:'heating-return',name:'Обратка отопления',x:100,z:6,connection:'G 3/4',source:'0020282280_02, с. 11, 13 и 72'},
    {id:'coil-flow',name:'Подача накопителя',x:-55,z:-44,connection:'G 1/2',source:'0020282280_02, с. 11, 13 и 72'},
    {id:'coil-return',name:'Обратка накопителя',x:55,z:-44,connection:'G 1/2',source:'0020282280_02, с. 11, 13 и 72'},
    {id:'gas',name:'Газовый штуцер котла',x:0,connection:'Ø15 мм',source:'0020282280_02, с. 11, 13 и 72'},
    {id:'safety',name:'Вывод предохранительного клапана',connection:'Ø15 мм',source:'0020282280_02, с. 72'},
    {id:'condensate',name:'Отвод конденсата',connection:'Дренажный шланг Ø19 мм',source:'0020282280_02, с. 13–14 и 72'},
    {id:'flue',name:'Ось дымохода',x:0,z:-49,connection:'Ø60/100 мм',source:'0020282280_02, с. 11 и 72'}
  ],
  zones:[
    {id:'top-60-100',kind:'service',label:'Над котлом с дымоходом Ø60/100',size:[440,248,348],at:[0,720,0]},
    {id:'below',kind:'service',label:'Под котлом',size:[440,180,348],at:[0,-180,0]},
    {id:'left',kind:'service',label:'Слева',size:[5,720,348],at:[-222.5,0,0]},
    {id:'right',kind:'service',label:'Справа',size:[5,720,348],at:[222.5,0,0]},
    {id:'front',kind:'service',label:'Перед котлом',size:[440,720,500],at:[0,0,424]}
  ],
  sourceInfo:{grade:'C',category:3,series:'ecoTEC plus',spec:'VU 25CS/1-5 N-INT4 · 0010024665',checked:'2026-12-13',
    note:'Руководство 0020282280_02 подтверждает соответствие артикула модели, габариты, оси ряда подключений и отступы. Маркировка R1 и высоты торцов над плоскостью нижней грани требуют подтверждения. Справочные оси не используются для построения труб.'}}
const meibesBase=baseItem('mixgroup')
const meibes:CatalogItem={...meibesBase,id:'mine-pump-mix',group:'Моя котельная',revision:3,
  name:'Flamco Meibes MeiFlow MK DN25 · FB2 · подача слева',maker:'Flamco Meibes',
  model:'MeiFlow MK DN25 FB2',sku:'ML66831.36WIMRU',url:meibesManual,size:meibesSize,ports:meibesPorts(meibesSize),
  paths:[{id:'flow',name:'Подача через насос',ports:['bottom-flow','top-flow']},{id:'return',name:'Обратная линия',ports:['top-return','bottom-return']},{id:'mix',name:'Трёхходовой смеситель',ports:['top-return','top-flow']}],verified:false,price:0,
  config:{...defaultConfig(meibesBase),hand:'left',variant:'3way',servo:true,spacing:meibesPitch,pumpLength:180,diameter:25,manualPorts:true},
  evidence:[{grade:'A',label:'Подача слева, Wilo PARA SC 25-7.0 и трёхпозиционный привод 230 В',document:'Каталог Flamco–Comap 2023',article:'ML66831.36WIMRU',url:meibesManual,page:'18 (PDF 19)',checked:'2026-12-14'},
    meibesDimensions,meibesPosition,meibesThread,
    {grade:'Unknown',label:'Габариты без кожуха, точный выступ на версии WIMRU и сервисные зоны'}],
  mountingReferences:[
    {id:'top-flow',name:'Верхняя подача · слева',spacing:125,connection:'1″ ВР',source:meibesCard},
    {id:'top-return',name:'Верхняя обратка · справа',spacing:125,connection:'1″ ВР',source:meibesCard},
    {id:'bottom-flow',name:'Нижняя подача · слева',spacing:125,connection:'1½″ НР под плоское уплотнение',source:meibesCard},
    {id:'bottom-return',name:'Нижняя обратка · справа',spacing:125,connection:'1½″ НР под плоское уплотнение',source:meibesCard}
  ],
  sourceInfo:{grade:'C',category:17,series:'MeiFlow MK DN25',spec:'Две одинаковые группы · Wilo PARA SC 25-7.0 · привод 230 В, 3 позиции',
    checked:'2026-12-14',note:'Четыре порта рассчитаны по рисунку MK поколения 8 и ориентированы для левого изделия. Отметки торцов расчетные, требуют обмера.'}}
export const myBoiler:CatalogItem[]=[
  vaillant,
  personal('electric','electric-25','Электрокотёл 25 кВт','Позиция из прежних вариантов. Фактическая установка, марка и типоразмер не установлены.'),
  {...personal('electric','electric-18','Protherm Скат 18 кВт','Поколение не установлено. Для 18 KE /14 заводское руководство указывает 410 × 740 × 315 мм и G 3/4. Вариант глубиной 310 мм и межосевое 235 мм требуют уточнения.'),
    maker:'Protherm',model:'Скат 18 кВт',url:'https://nasos-dom.ru/image/catalog/dokument/teploteh/ustanovka-protherm-skat-nasos-dom.ru.pdf',size:[410,740,310],ports:[],paths:[],
    evidence:[{grade:'A',label:'18 KE /14 RU, UA: 410 × 740 × 315 мм, подача и обратка G 3/4',document:'Руководство Ray Protherm',revision:'0020266028_01',page:'31–32',url:'https://nasos-dom.ru/image/catalog/dokument/teploteh/ustanovka-protherm-skat-nasos-dom.ru.pdf',checked:'2026-12-14',note:'Применимость к установленному котлу требует сверки шильдика.'}],
    config:{...defaultConfig(baseItem('electric')),manualPorts:true}},
  {...personal('tank','viena-wtd150','Viena Duplex WTD150L · 150 л · правый','Артикул и размеры подтверждены в заводской карточке. Координаты торцов получены по фото, за исключением предохранительного клапана, положение которого не определено.'),
    maker:'Viena',model:'Duplex WTD150L',sku:'108161',url:vienaCard,revision:2,
    size:vienaSize,activeSizeProfile:'passport',sizeProfiles:[
      {id:'passport',name:'Паспорт WTD150L · Ø470 × 1540',size:vienaSize,evidence:vienaPassport},
      {id:'owner',name:'Замер владельца · Ø460 × 1530',size:[460,1530,460],evidence:{grade:'B',label:'Габариты экземпляра по замеру владельца'}},
    ],
    evidence:[vienaPassport,vienaPhoto,{...vienaPassport,label:'Перечень отверстий и номиналы резьб WTD150L'},
      {grade:'D',label:'Предварительные отметки змеевика: 1200 и 390 мм, разница 810 мм, вылет 28 мм, угол 30°',note:'База отсчёта угла и тип резьбы по внутреннему/наружному исполнению неизвестны.'},
      {grade:'Unknown',label:'Торец группы безопасности, действительные вылеты, глубины посадки и проходные сечения'}],
    mountingReferences:vienaThreads.map(([id,name,connection])=>({id,name,connection,source:'Паспорт WTD150L, с. 1. Координаты торцов в паспорте отсутствуют.'})),
    zones:[{id:'anode-access',label:'Доступ сверху · паспорт WTD150L, с. 3',kind:'service',size:[vienaSize[0],300,vienaSize[2]],at:[0,vienaSize[1],0]}],
    ports:vienaPorts(vienaSize),paths:[{id:'coil-1',name:'Змеевик',ports:['coil-1-in','coil-1-out']},{id:'water',name:'Бак ГВС',ports:['hot','cold','recirculation','drain']}],
    config:{...defaultConfig(baseItem('tank')),volume:150,mount:'floor',manualPorts:true}},
  circuitGroup(12,'Тёплый пол'),circuitGroup(10,'Снеготаяние'),
  {...personal('exchanger','snow-exchanger','Теплоэксперт ТЕХ22Р-50Н-3/4 · снеготаяние',
      'Разнесённые порты подтверждены по заводским видам. Вылет 22 мм расчётный. Первичный и вторичный контуры изолированы.'),
    maker:'Теплоэксперт',model:'ТЕХ22Р-50Н-3/4',sku:'ТЕХ22Р-50Н-3/4',url:texCard,revision:2,
    size:texSize,evidence:[texDimensions,texTerminal,{grade:'Unknown',label:'Буквенный стандарт резьбы, глубина посадки, действительный вылет и полный монтажный габарит'}],
    ports:[texPort('primary-in','Первичный · вход сверху',true,true,'in'),texPort('primary-out','Первичный · выход снизу',true,false,'out'),
      texPort('secondary-in','Вторичный · вход снизу',false,false,'in'),texPort('secondary-out','Вторичный · выход сверху',false,true,'out')],
    paths:[{id:'primary',name:'Первичный контур',ports:['primary-in','primary-out']},{id:'secondary',name:'Вторичный контур',ports:['secondary-in','secondary-out']}],
    config:{...defaultConfig(baseItem('exchanger')),plates:50,manualPorts:true}},
  personal('manifold','header','Распределительный коллектор','Нужны типоразмер и шаг выходов.'),
  personal('group','pump-group','Насосная группа','Нужны исполнение, оси и монтажная длина насоса.'),
  meibes,
  personal('pump','circulator','Циркуляционный насос · тип Wilo Para','Семейство указано в задании. Нужны полная маркировка, длина и резьба.'),
  personal('expansion','expansion','Расширительный бак','Нужны объём, габариты и положение подключения.'),
  personal('hydro','hydro','Гидроаккумулятор','Нужны исполнение и артикул.'),
  personal('separator','separator','Гидравлический разделитель','Нужны диаметр и отметки осей.'),
]
export const personalNotes=[
  'В текущей конфигурации две независимые левые группы ML66831.36WIMRU. Общий коллектор под ними не предусмотрен. Прежние шаблоны и элементы для сравнения сохранены.',
  'Первично-вторичные кольца, несколько источников и раздельные отопительные контуры требуют подтверждённой схемы.',
  'Aquario, сепараторы воздуха и шлама, арматура, трубы и фитинги — нужны точные обозначения. Артикулы Aquario доступны в справочнике.',
]

function normalizeSearch(value:string){
  return value.toLowerCase().replaceAll('ё','е')
    .replace(/ва[йи]?л+ант/g,'vaillant').replace(/бакси/g,'baxi').replace(/в[ае]лтек/g,'valtec')
    .replace(/акварио/g,'aquario').replace(/вило/g,'wilo')
    .replace(/nasos/g,'насос').replace(/kot[eё]l/g,'котел').replace(/kran/g,'кран')
    .replace(/kol+ektor/g,'коллектор').replace(/b[oа]iler/g,'бойлер').replace(/valtek/g,'valtec')
    .replace(/гидрострелк[а-я]*/g,'гидравлический разделитель')
    .replace(/гребенк[а-я]*/g,'коллектор').replace(/шаровик[а-я]*/g,'шаровой кран')
    .replace(/(\d+)\s*(?:дюйм[а-я]*|″|["“”])/g,'$1inch')
    .replace(/(\d+)\s*(?:квт|kw)/g,'$1 kw').replace(/([0-9]),([0-9])/g,'$1.$2')
    .replace(/[^\p{L}\p{N}./]+/gu,' ').trim()
}
function nearWord(word:string,query:string) {
  if(query.length<5 || /\d/.test(query) || Math.abs(word.length-query.length)>1)return false
  let i=0,j=0,changes=0
  while (i<word.length && j<query.length) {
    if(word[i]===query[j]){i++;j++;continue}
    if(++changes>1)return false
    if(word.length>=query.length)i++
    if(word.length<=query.length)j++
  }
  return changes+word.length-i+query.length-j<=1
}
export function indexText(text:string){
  const value=normalizeSearch(text)
  return /разъемн|полусгон|сгон .*разъемн|американк/.test(value)?value+' американка':value
}
export function searchMatches(index:string,query:string){
  const words=normalizeSearch(query).split(' ')
  return words.every(word=>{
    if(!word)return true
    if(/^\d+(?:\/\d+)?inch$/.test(word))return index.split(' ').includes(word)
    if(index.includes(word))return true
    return index.split(' ').some(other=>nearWord(other,word))
  })
}
export const stockIndex=records.map(r=>indexText([r.maker,r.sku,r.series,r.name,r.spec,r.section,productGroups[r.category-1]].join(' ')))
export function itemIndex(i:CatalogItem){
  const c=i.config, src=i.sourceInfo
  return indexText([i.name,i.maker,i.model,i.sku,i.group,src?.series,src?.spec,i.size.join(' '),
    /электрокотёл/i.test(i.name)?'электрический котел':'',
    src?.category?productGroups[src.category-1]:'',c?.family==='headers'?c.circuits+' контуров '+c.circuits+' выходов '+c.spacing+' мм':'',
    c?.family==='group'?c.spacing+' мм '+c.pumpLength+' мм':'',
    ...i.ports.map(p=>[p.name,p.type,p.thread,p.diameter,p.dn].join(' '))].join(' '))
}
