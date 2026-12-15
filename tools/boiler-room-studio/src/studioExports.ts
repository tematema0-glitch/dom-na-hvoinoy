import { portThread, portUsage } from './portEvidence'
import { unitOrientation } from './orientation'
import { strToU8, zipSync } from 'fflate'
import { type Project, pName, portAt, portVector, round } from './model'
import { type Paper, type Sheet, sheetSize, svg } from './documents'
import { planNetwork } from './engineering'
import { cutRows, placedMounts, rows } from './takeoff'
import { isRegister } from './drawingGeometry'
import { xml } from './schematic'

type Cell = string | number | undefined
type Table = { name: string; widths: number[]; cells: Cell[][] }
const sheetNS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const relNS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const packageNS = 'http://schemas.openxmlformats.org/package/2006/relationships'
const mime = 'application/vnd.openxmlformats-officedocument.spreadsheetml'
const column = (index: number) => String.fromCharCode(65 + index)
const clean = (s: string) => xml(s.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '').slice(0, 32767))
const styles = `<styleSheet xmlns="${sheetNS}">
  <fonts count="2"><font><sz val="10"/><name val="Calibri"/></font><font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts>
  <fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF1C4268"/><bgColor indexed="64"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFF0F5F9"/><bgColor indexed="64"/></patternFill></fill>
  </fills>
  <borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="3">${[0, 2, 3].map(fill => `<xf numFmtId="0" fontId="${fill === 2 ? 1 : 0}" fillId="${fill}" borderId="0" xfId="0" applyAlignment="1" applyFill="1" applyFont="1"><alignment wrapText="1" vertical="center"/></xf>`).join('')}</cellXfs>
  <cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`

function worksheet({ widths, cells }: Table) {
  const columns = widths.map((width, i) => `<col min="${i+1}" max="${i+1}" width="${width}" customWidth="1"/>`).join('')
  const body = cells.map((row, i) => {
    const lineCount = Math.max(1, ...row.map((v, j) => Math.ceil(String(v ?? '').length / (widths[j] * .82))))
    const data = row.map((value, j) => {
      if (value === undefined || value === '') return ''
      const address = `r="${column(j)}${i+1}" s="${i === 0 ? 1 : i % 2 ? 0 : 2}"`
      if (typeof value === 'number' && Number.isFinite(value)) return `<c ${address}><v>${value}</v></c>`
      // An inline string also preserves leading zeroes in SKUs and prevents formula injection.
      return `<c ${address} t="inlineStr"><is><t xml:space="preserve">${clean(String(value))}</t></is></c>`
    }).join('')
    return `<row r="${i+1}" ht="${Math.min(160, Math.max(i === 0 ? 36 : 24, lineCount * 16))}" customHeight="1">${data}</row>`
  }).join('')
  return `<worksheet xmlns="${sheetNS}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${columns}</cols><sheetData>${body}</sheetData><autoFilter ref="A1:${column(widths.length-1)}${cells.length}"/><pageSetup orientation="landscape" paperSize="8" fitToWidth="1" fitToHeight="0"/></worksheet>`
}

export function projectTables(p: Project): Table[] {
  const network = planNetwork(p)
  const list = rows(p, network)
  return [
    { name: 'Спецификация', widths: [7,44,28,21,24,17,10,14,18,18,24,28,42], cells: [
      ['№','Наименование','Раздел','Производитель','Модель','Артикул','Ед.','Количество','Цена, ₽','Закупка, ₽','Проверка','Поставщик','Ссылка'],
      ...list.map((r, i) => [i+1,r.name,r.category,r.maker,r.model,r.sku,r.unit,r.qty,r.costSet ? r.cost : 'Цена не задана',
        r.costSet ? round(r.qty*r.cost) : undefined, r.provisional ? 'Предварительно' : '',r.supplier,r.url])
    ] },
    { name: 'Оборудование', widths: [9,40,22,25,18,13,13,13,13,13,13,11,15,15,15,15], cells: [
      ['Поз.','Наименование','Производитель','Модель','Артикул','Ширина, мм','Высота, мм','Глубина, мм','X, мм','Y от пола, мм','Z, мм','Азимут, °','Qx','Qy','Qz','Qw'],
      ...p.units.map((u,i) => [i+1,pName(u),u.item.maker,u.item.model,u.item.sku,...u.item.size,...u.at.map(round),u.angle,...unitOrientation(u).map(n=>Number(n.toFixed(7)))])
    ] },
    { name: 'Выводы', widths: [9,38,27,17,14,14,14,14,14,25,25,14,14,17,14,10,10,10,12,30,44,20,18], cells: [
      ['Поз.','Оборудование','Патрубок','Система','X, мм','Y от пола, мм','Z, мм','Ø соединения CAD, мм','DN','Соединение','Резьба',
        'Наружный Ø резьбы','Ø прохода','Вылет, мм','Посадка, мм','dX','dY','dZ','Оценка XYZ','Использование','Источник координат','Уплотнение','Статус патрубка'],
      ...p.units.flatMap((u,i) => u.item.ports.map(port => [i+1,pName(u),port.name,port.system??port.service,...portAt(u,port).map(round),port.diameter,port.dn,port.type,
        portThread(port),port.threadOutside,port.bore,port.projection,port.insertion,
        ...portVector(u,port).map(n=>Number(n.toFixed(7))),port.evidence?.position?.grade??'Unknown',port.function==='service'?'Сервисное отверстие':'Трубопровод',port.evidence?.position?.url,port.seal==='flat'?'Плоское уплотнение':undefined,portUsage(port)[1]??'Рабочий']))
    ] },
    { name: 'Заготовки', widths: [12,25,23,11,16,16,28,28,13,34], cells: [
      ['№','Трасса','Система','Ø, мм','В свету, мм','Нарезка, мм','Начало','Конец','Количество','Проверка'],
      ...cutRows(p,network).map(r => [r.id,r.route,r.system,r.diameter,r.clear,r.eligible ? r.cut : undefined,r.from,r.to,r.qty,r.status])
    ] },
    { name: 'Крепления и проходки', widths: [10,23,44,16,16,16,16], cells: [
      ['Поз.','Вид','Наименование','Ø, мм','X, мм','Y от пола, мм','Z, мм'],
      ...placedMounts(p,network).map((m,i) => ['К'+(i+1),'Крепление',m.item.name,m.diameter,...m.at.map(round)]),
      ...(p.penetrations ?? []).map((g,i) => ['П'+(i+1),'Проходка',g.name,g.diameter,...g.at.map(round)])
    ] }
  ]
}

export function specificationWorkbook(p: Project) {
  const tables = projectTables(p)
  const files: Record<string, Uint8Array> = {}
  function put(path: string, value: string) {
    files[path] = strToU8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' + value)
  }
  put('[Content_Types].xml', `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
    <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
    <Default Extension="xml" ContentType="application/xml"/>
    <Override PartName="/xl/workbook.xml" ContentType="${mime}.sheet.main+xml"/>
    <Override PartName="/xl/styles.xml" ContentType="${mime}.styles+xml"/>
    ${tables.map((_,i) => `<Override PartName="/xl/worksheets/sheet${i+1}.xml" ContentType="${mime}.worksheet+xml"/>`).join('')}</Types>`)
  put('_rels/.rels', `<Relationships xmlns="${packageNS}"><Relationship Id="rId1" Type="${relNS}/officeDocument" Target="xl/workbook.xml"/></Relationships>`)
  put('xl/workbook.xml', `<workbook xmlns="${sheetNS}" xmlns:r="${relNS}"><sheets>${tables.map((t,i) => `<sheet name="${clean(t.name)}" sheetId="${i+1}" r:id="rId${i+1}"/>`).join('')}</sheets></workbook>`)
  put('xl/_rels/workbook.xml.rels', `<Relationships xmlns="${packageNS}">${tables.map((_,i) => `<Relationship Id="rId${i+1}" Type="${relNS}/worksheet" Target="worksheets/sheet${i+1}.xml"/>`).join('')}<Relationship Id="styles" Type="${relNS}/styles" Target="styles.xml"/></Relationships>`)
  put('xl/styles.xml',styles)
  tables.forEach((t,i) => put(`xl/worksheets/sheet${i+1}.xml`,worksheet(t)))
  return new Blob([zipSync(files, {level: 6}).slice().buffer], {type: mime+'.sheet'})
}

// Reuse the actual drawing projection and undo sheet scaling. DXF units are millimetres.
export function drawingDxf(p: Project, sheet: Sheet, scale: number, paper: Paper) {
  if (isRegister(sheet)) throw new Error('Для ведомостей используйте XLSX. Для DXF выберите геометрический вид.')
  const drawing = new DOMParser().parseFromString(svg(p,sheet,scale,paper),'image/svg+xml')
  if (drawing.querySelector('parsererror')) throw new Error('Не удалось прочитать лист чертежа')
  const {h, scale: factor} = sheetSize(p,sheet,scale,paper)
  const out: string[] = []
  function group(code: number, v: number|string) {
    if (typeof v === 'number' && !Number.isFinite(v)) throw new Error('Проверьте размеры проекции')
    out.push(String(code), typeof v === 'string' ? v : String(Math.round(v*1e5)/1e5))
  }
  group(0,'SECTION');group(2,'HEADER');group(9,'$ACADVER');group(1,'AC1015')
  group(9,'$INSUNITS');group(70,4);group(9,'$MEASUREMENT');group(70,1);group(0,'ENDSEC')
  group(0,'SECTION');group(2,'ENTITIES')
  const originX = Number(drawing.documentElement.getAttribute('data-origin-x'))
  const originY = Number(drawing.documentElement.getAttribute('data-origin-y') ?? h)
  let handle=256
  function coordinate(x: number, y: number, idx=0) {
    group(10+idx,(x-originX)*factor);group(20+idx,(originY-y)*factor);group(30+idx,0)
  }
  for(const node of drawing.querySelectorAll('line,polygon,polyline,rect,circle,ellipse,text')) {
    if(node.closest('[data-skip-cad]')) continue
    const n=(name:string)=>Number(node.getAttribute(name))
    const emit=(type:string,subtype:string)=>{
      group(0,type);group(5,(handle++).toString(16));group(100,'AcDbEntity')
      group(8,node.closest('[data-layer]')?.getAttribute('data-layer')??'NOTES')
      group(100,'AcDb'+subtype)
    }
    const segment=(x:number,y:number,u:number,v:number)=>{
      if(Math.hypot(x-u,y-v)<1e-6)return
      emit('LINE','Line');coordinate(x,y);coordinate(u,v,1)
    }
    switch(node.localName) {
      case 'line': segment(n('x1'),n('y1'),n('x2'),n('y2'));break
      case 'polygon':case 'polyline': case 'rect': {
        const x=n('x'),y=n('y'),w=n('width'),h=n('height')
        const points=node.localName==='rect'?[[x,y],[x+w,y],[x+w,y+h],[x,y+h]]:
          (node.getAttribute('points')??'').trim().split(/\s+/).map(v=>v.split(',').map(Number))
        for(let i=0;i<points.length-(node.localName==='polyline'?1:0);i++){
          const [a,b]=points[i],[c,d]=points[(i+1)%points.length]
          segment(a,b,c,d)
        }
        break
      }
      case 'circle':
        emit('CIRCLE','Circle');coordinate(n('cx'),n('cy'));group(40,n('r')*factor);break
      case 'ellipse': {
        const point=(i:number)=>[n('cx')+Math.cos(i*Math.PI/24)*n('rx'),n('cy')+Math.sin(i*Math.PI/24)*n('ry')]
        for(let i=0;i<48;i++){const [x,y]=point(i),[u,v]=point(i+1);segment(x,y,u,v)}
        break
      }
      case 'text': {
        const content=(node.textContent??'').replace(/[\r\n]/g,' ').replace(/[^\x20-\x7e]/g,s=>'\\U+'+s.charCodeAt(0).toString(16).padStart(4,'0').toUpperCase())
        if (!content)break
        emit('TEXT','Text');coordinate(n('x'),n('y'));group(40,n('font-size')*factor);group(1,content)
        const anchor=node.getAttribute('text-anchor')
        if(anchor==='middle'||anchor==='end'){group(72,anchor==='middle'?1:2);coordinate(n('x'),n('y'),1)}
        group(100,'AcDbText')
        break
      }
    }
  }
  group(0,'ENDSEC');group(0,'EOF')
  return out.join('\r\n')+'\r\n'
}
