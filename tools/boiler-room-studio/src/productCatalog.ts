import { catalog, normalizeEquipment, type Item, type Vec } from './model'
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
const regional=productCatalog.find(item=>item.maker==='Vaillant'&&item.sku==='0010043979')!
const vaillant:CatalogItem={...structuredClone(regional),id:'mine-vaillant',group:'Моя котельная',
  name:'Vaillant ecoTEC plus VU 25CS/1-5 (N-INT4) R1',model:'VU 25CS/1-5 (N-INT4) R1',sku:'0010024665',
  size:[440,720,348],revision:2,url:vaillantManual,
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
const meibes:CatalogItem={...meibesBase,id:'mine-pump-mix',group:'Моя котельная',revision:2,
  name:'Flamco Meibes MeiFlow MK DN25 · FB2 · подача слева',maker:'Flamco Meibes',
  model:'MeiFlow MK DN25 FB2',sku:'ML66831.36WIMRU',url:meibesManual,size:[250,420,255],ports:[],paths:[],verified:false,price:0,
  config:{...defaultConfig(meibesBase),hand:'left',variant:'3way',servo:true,spacing:125,pumpLength:180,diameter:25,manualPorts:true},
  mountingReferences:[
    {id:'top-flow',name:'Верхняя подача · слева',spacing:125,connection:'1″ ВР',source:meibesCard},
    {id:'top-return',name:'Верхняя обратка · справа',spacing:125,connection:'1″ ВР',source:meibesCard},
    {id:'bottom-flow',name:'Нижняя подача · слева',spacing:125,connection:'1½″ НР под плоское уплотнение',source:meibesCard},
    {id:'bottom-return',name:'Нижняя обратка · справа',spacing:125,connection:'1½″ НР под плоское уплотнение',source:meibesCard}
  ],
  sourceInfo:{grade:'C',category:17,series:'MeiFlow MK DN25',spec:'Две одинаковые группы · Wilo PARA SC 25-7.0 · привод 230 В, 3 позиции',
    checked:'2026-12-13',note:'Артикул и левая подача подтверждены заводскими каталогами. Размеры кожуха, шаг, резьбы и монтажная длина насоса сверены по карточке артикула. Глубина и высота торцов патрубков, оси крепления и сервисные зоны требуют монтажного чертежа.'}}
export const myBoiler:CatalogItem[]=[
  vaillant,
  personal('electric','electric-25','Электрокотёл 25 кВт','Позиция из прежних вариантов. Фактическая установка, марка и типоразмер не установлены.'),
  {...personal('electric','electric-18','Protherm Скат 18 кВт','Поколение не установлено. Для 18 KE /14 заводское руководство указывает 410 × 740 × 315 мм и G 3/4. Вариант глубиной 310 мм и межосевое 235 мм требуют уточнения.'),
    maker:'Protherm',model:'Скат 18 кВт',url:'https://nasos-dom.ru/image/catalog/dokument/teploteh/ustanovka-protherm-skat-nasos-dom.ru.pdf',size:[410,740,310],ports:[],paths:[],
    config:{...defaultConfig(baseItem('electric')),manualPorts:true}},
  {...personal('tank','viena-wtd150','Viena Duplex WTD150L · 150 л','Правостороннее исполнение и 108161 ожидают проверки. Габариты по данным владельца; заводские высоты, углы и выступание патрубков пока не подтверждены.'),
    maker:'Viena',model:'Duplex WTD150L',url:'https://santehmarket.ru/upload/iblock/b31/rjnx9ic9q91th6v0dofouh38msproayh.pdf',
    size:[470,1540,470],ports:[],paths:[],config:{...defaultConfig(baseItem('tank')),volume:150,mount:'floor',manualPorts:true}},
  circuitGroup(12,'Тёплый пол'),circuitGroup(10,'Снеготаяние'),
  {...personal('exchanger','snow-exchanger','Теплоэксперт ТЕХ22Р-50Н-3/4 · снеготаяние',
      'Исполнение с разнесением подключений по двум сторонам. По данным владельца пакет 75 × 318 × 119 мм, оси 42 × 278 мм, DN20. Толщина пакета не является полным монтажным габаритом. Торцы и назначение каждого вывода требуют заводского чертежа.'),
    maker:'Теплоэксперт',model:'ТЕХ22Р-50Н-3/4',sku:'ТЕХ22Р-50Н-3/4',url:'https://teploexpert.pro/',
    size:[75,318,119],ports:[],paths:[],config:{...defaultConfig(baseItem('exchanger')),plates:50,manualPorts:true}},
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
