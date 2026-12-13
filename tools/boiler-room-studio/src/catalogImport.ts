import { catalog, type Item, normalizeEquipment, type Port, uid, type Vec } from './model'
import { defaultConfig } from './equipment'
import type { CatalogItem } from './productCatalog'

export const sampleCSV = [
  'name;maker;model;sku;base;width;height;depth;price;url',
  'Мой бак;Мастерская;Бак 24;Пример-24;expansion;300;440;300;;',
].join('\r\n')

function parseCsv(text:string):Record<string,string>[] {
  const separator=text.split(/\r?\n/,1)[0].includes(';')?';':','
  const rows:string[][]=[]
  let row:string[]=[], quoted=false, cell=''
  for(let i=0;i<text.length;i++){
    const c=text[i]
    if(c==='"'){
      if(quoted && text[i+1]==='"'){cell+='"'; i++}
      else quoted=!quoted
    }else if(!quoted && c===separator){
      row.push(cell.trim())
      cell=''
    }else if(!quoted && c==='\n'){
      row.push(cell.trim())
      if(row.some(Boolean))rows.push(row)
      row=[]
      cell=''
    }else cell+=c
  }
  if(quoted)throw Error('Незакрытые кавычки в CSV.')
  row.push(cell.trim())
  if(row.some(Boolean))rows.push(row)
  const fields=rows.shift()??[]
  if(!fields.includes('name')||new Set(fields).size!==fields.length)throw Error('Проверьте заголовки CSV по образцу.')
  return rows.map((r,i)=>{
    if(r.length!==fields.length)throw Error('Неверное число полей в строке '+(i+2))
    return Object.fromEntries(fields.map((key,index)=>[key,r[index]]))
  })
}

function readText(value:unknown):string {
  if(value==null)return ''
  if(typeof value!=='string' && typeof value!=='number')throw Error('Неверный формат текста')
  return String(value).trim()
}
function number(value:unknown){
  const n=Number(readText(value).replace(',','.'))
  if(!Number.isFinite(n))throw Error('Некорректное число')
  return n
}
function vector(value:unknown):Vec {
  if(!Array.isArray(value)||value.length!==3||value.some(n=>n==null||readText(n)===''))throw Error('Нужны три значения в мм')
  return value.map(number) as Vec
}
function readPorts(raw:unknown):Port[]{
  if(raw===undefined)return []
  if(!Array.isArray(raw))throw Error('Патрубки должны быть массивом')
  const ids=new Set<string>()
  return raw.map((p,i)=>{
    const id=readText(p.id)||'port-'+i
    const at=vector(p.at),direction=vector(p.direction),diameter=number(p.diameter)
    if(ids.has(id)||!readText(p.name)||Math.hypot(...direction)<.0001 || diameter<=0)throw Error('Проверьте ID, ось и диаметр патрубка '+(i+1))
    ids.add(id)
    const result:Port={id,at,direction,diameter,name:readText(p.name)}
    for(const k of ['type','service','system','thread','threadStandard'] as const)if(p[k])result[k]=readText(p[k])
    for(const k of ['dn','rotation','projection','insertion'] as const){
      if(p[k]==null)continue
      const n=number(p[k])
      if(k!=='rotation'&&n<0)throw Error('Отрицательное значение размера патрубка')
      result[k]=n
    }
    if(['active','reserve','unused'].includes(p.status))result.status=p.status
    return result
  })
}

function readEntry(raw:Record<string,unknown>):CatalogItem{
  const name=readText(raw.name),maker=readText(raw.maker),model=readText(raw.model),sku=readText(raw.sku)
  const size=vector(raw.size??[raw.width,raw.height,raw.depth])
  if(!name || size.some(n=>n<=0||n>100000))throw Error('Укажите название и положительные габариты в мм')
  const template=catalog.find(i=>raw.base?i.id===raw.base:i.shape===raw.shape)
  if(!template)throw Error('Укажите существующий базовый тип, например boiler или tank')
  const price=number(raw.price??0)
  const ports=readPorts(raw.ports)
  const url=readText(raw.url)
  if(url&&!/^https?:\/\/[^\s]+$/i.test(url))throw Error('Неверный адрес документации')
  if(price<0)throw Error('Отрицательная цена')
  const config=defaultConfig(template)
  config.manualPorts=true
  if(['floor-boiler','solid','heatpump'].includes(template.id))config.mount='floor'
  const color=/^#[0-9a-f]{6}$/i.test(readText(raw.color))?readText(raw.color):template.color
  return {...normalizeEquipment({...template,id:uid(),name,price,size,color,sku,maker,model,url,ports,
    verified:false,group:'Моя библиотека',config,revision:1}),sourceInfo:{grade:'D',note:'Данные пользователя. Проверьте привязки и монтажные размеры.'}}
}

function naturalKey(i:Item) {
  return [i.maker,i.sku||i.model||i.name].map(v=>v?.trim().toLowerCase()||'').join('|')
}

export type CatalogImport = {items:CatalogItem[]; added:number; updated:number; duplicates:number; errors:string[]}
export function readCatalog(text:string,format:'csv'|'json',library:Item[]):CatalogImport{
  const clean=text.replace(/^\uFEFF/,'')
  const data=format==='csv'?parseCsv(clean):JSON.parse(clean)
  const records=Array.isArray(data)?data:data?.library
  if(!Array.isArray(records)||!records.length)throw Error('Файл должен содержать список изделий.')
  if(records.length>10000)throw Error('Разделите импорт на части до 10 000 изделий.')
  const byKey=new Map(library.map(i=>[naturalKey(i),i]))
  const seen=new Set<string>()
  const result:CatalogImport={items:[],added:0,updated:0,duplicates:0,errors:[]}
  records.forEach((raw,i)=>{
    try{
      if(raw&&['asset','drawing','zones','accessory','paths','image','config'].some(key=>raw[key]!=null)){
        throw Error('Сложное изделие перенесите через восстановление резервной копии JSON')
      }
      const item=readEntry(raw)
      const key=naturalKey(item)
      if(seen.has(key)){result.duplicates++;return}
      seen.add(key)
      const old=byKey.get(key)
      if(old){
        if(!item.sku||!item.maker||old.asset||old.zones?.length||old.paths?.length||old.image||old.drawing||old.accessory?.length||
           old.ports.length&&!item.ports.length){
          result.duplicates++
          return
        }
        item.id=old.id
        item.revision=(old.revision??1)+1
        result.updated++
      }else result.added++
      result.items.push(item)
    }catch(error){
      result.errors.push('Позиция '+(i+1)+' · '+(error instanceof Error?error.message:'проверьте значения'))
    }
  })
  return result
}
