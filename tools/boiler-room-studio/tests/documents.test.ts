import assert from 'node:assert/strict'
import { test } from 'node:test'
import { strFromU8, unzipSync } from 'fflate'
import { cadDemo } from '../src/cadDemo'
import { type Vec, makeUnit, newProject, portAt, round } from '../src/model'
import { sheetSize, sheets, svg } from '../src/documents'
import { bodyFootprint, clipFootprint, viewGeometry } from '../src/drawingGeometry'
import { drawingDxf, projectTables, specificationWorkbook } from '../src/studioExports'
import { schemeSvg } from '../src/schematic'
import { cutRows, rows } from '../src/takeoff'

test('Монтажный комплект — произвольный контур, все стены, формат и конёк потолка',()=>{
  const p=cadDemo(),seq=sheets(p)
  assert.equal(seq.filter(s=>s.id.startsWith('wall-')).length,p.room.outline!.length)
  const section=seq.find(s=>s.id==='section-x')!
  const geometry=viewGeometry(p,section)
  const h=geometry.ceiling.flat().map(q=>q[1])
  assert.equal(Math.max(...h),3450)
  assert.equal(Math.min(...h),2700)
  assert.deepEqual(['A4','A3','A2','A1'].map(paper=>sheetSize(p,seq[0],20,paper as 'A4').w),[297,420,594,841])
  assert.equal(sheetSize(p,seq[0],20,'A3').scale,20)
  assert.equal(sheetSize(p,seq[0],5,'A4').scale,50)
  for(const s of seq){
    const data=svg(p,s,20,'A3')
    assert.match(data,/Черновик. Не для монтажа/)
    assert.doesNotMatch(data,/NaN|undefined|<image\b|Infinity/)
  }
})
test('Косой разрез отсекает ближнюю часть отрезка и повёрнутого корпуса в одной плоскости',()=>{
  const p=newProject()
  p.room.outline=[[0,0],[4000,0],[4000,4000],[0,4000]]
  p.drawing={sectionAngle:45}
  const geom=viewGeometry(p,sheets(p).find(s=>s.id==='section')!)
  const clip=geom.clip([2000,600,0],[2000,600,4000])!
  assert.ok(Math.abs(clip[1][2]-2000)<.0001)
  const body=bodyFootprint(makeUnit('boiler',[2000,1300,2000],33))
  const visible=clipFootprint(body,geom)
  assert.ok(visible.length>=3&&visible.every(v=>geom.visible(v)))
  assert.ok(visible.filter(v=>Math.abs(geom.depth(v))<.001).length>=2)
  assert.equal(geom.clip([100,0,2900],[200,0,3000]),undefined)
})
test('Аннотации переезжают вместе с проекцией, старые записи остаются в координатах листа',()=>{
  const p=newProject(),plan=sheets(p)[0]
  const {origin,scale}=sheetSize(p,plan,20,'A2')
  p.notes=[
    {id:'A',view:'plan',text:'Отметка & знак',x:origin[0]+300/scale,y:origin[1]+700/scale,reference:{scale,origin}},
    {id:'B',view:'plan',text:'Старая подпись',x:31,y:34}
  ]
  const next=sheetSize(p,plan,50,'A4')
  const markup=svg(p,plan,50,'A4')
  assert.ok(markup.includes('x="'+(next.origin[0]+300/next.scale)+'" y="'+(next.origin[1]+700/next.scale)+'"'))
  assert.match(markup,/Отметка &amp; знак/)
  assert.match(markup,/x="31" y="34"[^>]+>Старая подпись/)
})
test('Ведомость отражает перемещения и повороты патрубков, включая нестандартный угол',()=>{
  const p=cadDemo()
  const u=p.units[0],pos:Vec=[981,1340,597]
  u.at=pos;u.angle=68
  const tables=projectTables(p)
  assert.equal(tables[0].cells.length,rows(p).length+1)
  assert.equal(tables[1].cells.length,p.units.length+1)
  assert.equal(tables[2].cells.length,1+p.units.reduce((n,u)=>n+u.item.ports.length,0))
  assert.equal(tables[3].cells.length,cutRows(p).length+1)
  assert.deepEqual(tables[2].cells[1].slice(4,7),portAt(u,u.item.ports[0]).map(round))
})
test('XLSX — строковые артикулы, защита от исполнения формул, кириллица и числовые ячейки',async()=>{
  const p=newProject(),u=makeUnit('boiler',[500,1200,330])
  u.item.sku='00123456'
  u.item.maker='=ПРОВЕРКА(5)&<6>'
  p.units.push(u)
  const result=specificationWorkbook(p)
  const files=unzipSync(new Uint8Array(await result.arrayBuffer()))
  const spec=strFromU8(files['xl/worksheets/sheet1.xml'])
  assert.match(spec,/00123456/)
  assert.match(spec,/=ПРОВЕРКА\(5\)&amp;&lt;6&gt;/)
  assert.doesNotMatch(spec,/<f>/)
  assert.match(spec,/<c r="H2" [^>]+><v>1<\/v>/)
  assert.throws(()=>drawingDxf(p,{id:'ports-0',name:'Выводы'},20,'A4'),/XLSX/)
})
test('Выбор на схеме соответствует модели, перенос символов не меняет ни один патрубок',()=>{
  const p=cadDemo()
  const unit=p.units[0],pipe=p.pipes[0]
  const positions=JSON.stringify([p.units,p.pipes])
  const base=schemeSvg(p)
  assert.ok(base.markup.includes('data-route="'+pipe.id+'"'))
  const before=schemeSvg(p,'all',{[unit.id]:[99,112]},[unit.id])
  assert.ok(before.markup.includes('data-x="99" data-y="112" data-owner="'+unit.id+'"'))
  assert.match(before.markup,/stroke="#2b5fe5"/)
  assert.doesNotMatch(base.markup,/stroke="#2b5fe5"/)
  assert.equal(p.scheme,undefined)
  p.scheme={[unit.id]:[105,155]}
  const restored=schemeSvg(JSON.parse(JSON.stringify(p)))
  assert.ok(restored.markup.includes('data-x="105" data-y="155"'))
  assert.equal(JSON.stringify([p.units,p.pipes]),positions)
})
