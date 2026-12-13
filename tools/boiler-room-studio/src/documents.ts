import { type Project, fmt, money, round } from './model'
import { planNetwork } from './engineering'
import { rows } from './takeoff'
import { floorCollectorSheets, schemeSvg } from './schematic'
export { rows } from './takeoff'
export { check, type Warning } from './validation'
const escape=(s:unknown)=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!))
import { type Paper, sheets, sheetSize } from './drawingGeometry'
import { svg } from './installationSheet'
export { type Sheet, type Paper, sheets, sheetSize } from './drawingGeometry'
export { svg } from './installationSheet'
export function download(blob:Blob|string,name:string,type='application/octet-stream'){
  const url=URL.createObjectURL(typeof blob==='string'?new Blob([blob],{type}):blob)
  const a=document.createElement('a');a.href=url;a.download=name;a.click()
  setTimeout(()=>URL.revokeObjectURL(url),1000)
}
export function csv(p:Project,estimate=false){
  const head=['№','Наименование','Раздел','Производитель','Модель','Артикул','Ед. изм.','Количество','Цена закупки','Сумма закупки','Поставщик','Ссылка','Тип данных']
  if(estimate)head.push('Цена заказчика','Сумма заказчика','Прибыль')
  const data=rows(p).map((r,i)=>{
    const values:(string|number)[]=[i+1,r.name,r.category,r.maker,r.model,r.sku,r.unit,r.qty,r.costSet?r.cost:'Цена не задана',r.costSet?round(r.qty*r.cost):'',r.supplier??'',r.url,r.provisional?'Предварительно':'']
    if(estimate)values.push(r.costSet?round(r.price):'',r.costSet?round(r.qty*r.price):'',r.costSet?round(r.qty*(r.price-r.cost)):'')
    return values
  })
  return '\uFEFF'+[head,...data].map(row=>row.map(v=>'"'+String(v).replace(/"/g,'""')+'"').join(';')).join('\r\n')
}
export async function raster(input:string,w:number,h:number) {
  const u=URL.createObjectURL(new Blob([input],{type:'image/svg+xml;charset=utf-8'}))
  try{
    const img=new Image();img.src=u;await img.decode()
    const c=document.createElement('canvas');const px=Math.min(300/25.4,6000/Math.max(w,h))
    c.width=Math.ceil(w*px);c.height=Math.ceil(h*px);c.getContext('2d')!.drawImage(img,0,0,c.width,c.height)
    return c.toDataURL('image/png')
  }finally{URL.revokeObjectURL(u)}
}
type PdfSheet={w:number;h:number;markup:string|(()=>string)}
const yieldDocumentFrame=()=>new Promise<void>(resolve=>setTimeout(resolve,0))
const sheetMarkup=(sheet:PdfSheet)=>typeof sheet.markup==='string'?sheet.markup:sheet.markup()
export async function pagesPdf(p:Project,sequence:PdfSheet[],vectorOnly=false){
  if(!sequence.length)throw new Error('В проекте нет листов для экспорта.')
  const {jsPDF}=await import('jspdf')
  const initial=sequence[0],newDoc=()=>new jsPDF({orientation:initial.w>=initial.h?'landscape':'portrait',unit:'mm',format:[initial.w,initial.h],compress:true})
  let doc=newDoc()
  doc.setProperties({title:p.name,creator:'BOILER ROOM STUDIO 3.3.1'})
  if(typeof DOMParser!=='undefined'){
    try{
      const [{default:font},{svg2pdf}]=await Promise.all([import('./pdfFont'),import('svg2pdf.js')])
      doc.addFileToVFS('StudioSans.ttf',font);doc.addFont('StudioSans.ttf','Studio Sans','normal');doc.setFont('Studio Sans')
      for(const [i,s] of sequence.entries()){
        await yieldDocumentFrame()
        if(i)doc.addPage([s.w,s.h],s.w>=s.h?'landscape':'portrait')
        const el=new DOMParser().parseFromString(sheetMarkup(s),'image/svg+xml').documentElement
        // svg2pdf measures aligned text through the browser's fallback font.
        // Explicit x positions keep right/centre alignment true to the embedded PDF face.
        doc.setFont('Studio Sans')
        for(const t of el.querySelectorAll('text[text-anchor]')){
          const anchor=t.getAttribute('text-anchor')
          if(anchor!=='end'&&anchor!=='middle')continue
          const x=Number(t.getAttribute('x')),size=Number(t.getAttribute('font-size'))
          if(!Number.isFinite(x)||!(size>0))continue
          const width=doc.getStringUnitWidth(t.textContent??'')*size
          t.setAttribute('x',String(x-width*(anchor==='end'?1:.5)))
          t.setAttribute('text-anchor','start')
        }
        await svg2pdf(el,doc,{x:0,y:0,width:s.w,height:s.h,loadImages:false,loadExternalStyleSheets:false})
      }
      return doc.output('blob')
    }catch(e){if(vectorOnly)throw e;doc=newDoc()}
  }
  if(vectorOnly)throw new Error('Векторный PDF недоступен в этой среде')
  for(const [i,s] of sequence.entries()){
    if(i)doc.addPage([s.w,s.h],s.w>=s.h?'landscape':'portrait')
    doc.addImage(await raster(sheetMarkup(s),s.w,s.h),'PNG',0,0,s.w,s.h,undefined,'FAST')
  }
  return doc.output('blob')
}
export async function drawingPDF(p:Project,scale:number,paper:Paper='A4'){
  const network=planNetwork(p)
  return pagesPdf(p,sheets(p).map(s=>{const size=sheetSize(p,s,scale,paper);return {...size,markup:()=>svg(p,s,scale,paper,network)}}),true)
}
export async function schemePDF(p:Project,system='all'){
  return pagesPdf(p,system==='floor-heating'?floorCollectorSheets(p):[schemeSvg(p,system)],true)
}
export async function offerPDF(p:Project,shot:Blob|undefined,includeCost:boolean){
  const {jsPDF}=await import('jspdf')
  const chart=rows(p)
  const doc=new jsPDF({unit:'mm',format:'a4',compress:true})
  let data=''
  if(shot)data=await new Promise<string>(resolve=>{const r=new FileReader();r.onload=()=>resolve(String(r.result));r.readAsDataURL(shot)})
  const total=chart.reduce((sum,r)=>sum+r.qty*r.price,0)
  const pages=Math.max(1,Math.ceil(chart.length/20))
  for(let n=0;n<pages;n++){
    if(n)doc.addPage()
    const header=`<rect width="210" height="297" fill="white"/><text x="14" y="18" fill="#295be6" font-size="4">BOILER ROOM STUDIO</text><text x="14" y="30" font-size="7" font-weight="bold">Коммерческое предложение</text><text x="14" y="39" font-size="4.5">${escape(p.name)}</text>`
    const photo=n===0&&data?`<image x="14" y="46" width="182" height="82" href="${data}" preserveAspectRatio="xMidYMid meet"/>`:''
    const y0=photo?136:52
    const list=chart.slice(n*20,n*20+20).map((r,i)=>`<text x="14" y="${y0+i*5.6}" font-size="3.05">${escape(r.name.slice(0,61))}</text><text x="138" y="${y0+i*5.6}" font-size="3.05">${fmt(r.qty)} ${r.unit}</text>${includeCost?`<text x="163" y="${y0+i*5.6}" font-size="3.05" text-anchor="end">${escape(r.costSet?money(r.qty*r.cost):'—')}</text>`:''}<text x="196" y="${y0+i*5.6}" font-size="3.05" text-anchor="end">${escape(r.costSet?money(r.qty*r.price):'Цена не задана')}</text>`).join('')
    const comment=n===pages-1?p.comment.match(/.{1,90}(?:\s|$)|.{1,90}/gu)?.slice(0,4).map((s,i)=>`<text x="14" y="${257+i*4.2}" font-size="3.15">${escape(s)}</text>`).join('')??'':''
    const footer=`${comment}<text x="14" y="280" font-size="5" font-weight="bold">${n===pages-1?'Итого '+escape(money(total)):''}</text><text x="196" y="282" font-size="3" text-anchor="end">${n+1} / ${pages}</text>`
    const markup=`<svg xmlns="http://www.w3.org/2000/svg" width="210mm" height="297mm" viewBox="0 0 210 297" font-family="Arial,sans-serif" fill="#202942">${header}${photo}${list}${footer}</svg>`
    doc.addImage(await raster(markup,210,297),'PNG',0,0,210,297,undefined,'FAST')
  }
  return doc.output('blob')
}
