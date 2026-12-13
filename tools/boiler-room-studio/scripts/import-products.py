"""Rebuild the offline catalog from downloaded manufacturer files (Python + openpyxl, PyMuPDF, lxml).

Use a directory with baxi.csv, baxi.xml, vaillant.vu, valtec.xlsx, valtec.pdf and aquario.{well,aux,circ,station}.
See catalog-report.md for provenance. This script is not required by the editor.
"""
import argparse
import csv
import json
import re
from collections import Counter
from pathlib import Path

import fitz
import openpyxl
from lxml import html, etree

parser = argparse.ArgumentParser()
parser.add_argument('sources', type=Path)
parser.add_argument('--checked', required=True, help='Дата проверки, ГГГГ-ММ-ДД')
parser.add_argument('--output', type=Path, default=Path('src/productData.json'))
options = parser.parse_args()
folder = options.sources
records = {}
urls = {
    'baxi': 'https://baxi.ru/catalog.csv',
    'baxiModels':'https://baxi.ru/catalog.xml',
    'valtec': 'https://valtec.ru/document/valtec-full-price-2026-12-03.xlsx',
    'drawings': 'https://valtec.ru/document/TechCat_compressed.pdf',
    'vaillant': 'https://www.vaillant.kz/page.php?pID=135&lng=eng',
}


def add(maker, sku, category, series, name, **fields):
    key = (maker, sku.strip().upper())
    if not key[1] or key in records:
        return
    records[key] = dict(maker=maker, sku=sku.strip(), category=category, series=series,
                        name=name.strip(), **{k: v for k, v in fields.items() if v})


def document(source):
    return html.fromstring((folder/source).read_text(encoding='utf-8'))


def baxi():
    classes = {
        'Настенные газовые котлы': 1,
        'Напольные газовые котлы с чугунным теплообменником': 2,
        'Настенные газовые конденсационные котлы': 3,
        'Напольные газовые конденсационные котлы': 3,
        'Настенные электрические котлы': 4,
        'Бойлеры косвенного нагрева': 6
    }
    names = {
        'eco_life':'ECO Life','eco_nova_2025':'ECO Nova','eco_4s':'ECO-4s',
        'ecofour':'ECO Four','luna3':'LUNA-3','luna_3_comfort':'LUNA-3 Comfort',
        'nuvola3comfort':'NUVOLA-3 Comfort','eco_star':'ECO Star','eco_classic':'ECO Classic',
        'eco_home':'ECO Home','slim':'SLIM','slimhps':'SLIM HPS','slimef':'SLIM EF',
        'duoteccompact':'Duo-tec Compact','lunaduotec':'LUNA Duo-tec E','nuvoladuotec':'NUVOLA Duo-tec+',
        'lunaduotecmp':'LUNA Duo-tec MP','luna_platinum':'LUNA Platinum+','lunaairinplus':'LUNA AIR IN Plus',
        'power_ht_1_50_1_250':'POWER HT+','ampera_lite':'AMPERA Lite','ampera_plus':'AMPERA Plus',
        'ampera_pro':'AMPERA Pro','ubc':'UBC'
    }
    feed = etree.parse(str(folder/'baxi.xml'), etree.XMLParser(resolve_entities=False, no_network=True))
    models = {o.findtext('productCode'): o.findtext('model') for o in feed.xpath('//offer')}
    with (folder/'baxi.csv').open(encoding='utf-8-sig') as source:
        for row in csv.DictReader(source):
            cat = classes.get(row['Категория'])
            if cat is None:
                continue
            url = row['Ссылка на продукт']
            series = names[url.rsplit('/',1)[-1]]
            h, w, d, diameter = [value.replace(' мм','') for field, value in row.items()
                                if field.startswith('Габаритные')]
            size = [int(w or diameter), int(h), int(d or diameter)]
            description = [row['Мощность'] or row['Макс. полезная тепловая мощность'],
                           row['Тип установки'], row['Контур ГВС'], row['Полезный объем бойлера']]
            add('BAXI',row['Артикул'],cat,series,series+' '+models[row['Артикул']],url=url,
                size=size,base='tank' if cat==6 else 'floor-boiler' if 'Напольные' in row['Категория']
                else 'electric' if cat==4 else 'boiler',spec=' · '.join(filter(bool,description)))


def vaillant():
    table = document('vaillant.vu').xpath('//tr[.//th[contains(.,"VU 25CS")]]/ancestor::table')[0]
    rows = [[' '.join(c.text_content().split()) for c in r.xpath('th|td')] for r in table.xpath('.//tr')]
    values = {r[0]: r[-4:] for r in rows if len(r)>=5}
    for i, model in enumerate(rows[0][-4:]):
        size = [int(values[f'{key}, мм'][i]) for key in ('Ширина','Высота','Глубина')]
        add('Vaillant',values['Артикул'][i],3,'ecoTEC plus',f'ecoTEC plus {model} (N-INT4)',
            url=urls['vaillant'],size=size,base='boiler',spec='Версия для Казахстана')


def aquario():
    for group, category in [('well',21),('circ',19),('aux',20),('station',22)]:
        for card in document('aquario.'+group).xpath('//a[@href][.//span[@class="field-sku-wrap"]][.//h3]'):
            sku = card.xpath('string(.//span[@class="field-sku-wrap"])').strip()
            name = card.xpath('string(.//h3)').strip()
            specs = [' '.join(tag.text_content().split()) for tag in card.xpath('.//div[@class="tech-params"]')]
            if name and sku and card.get('href').startswith('https://aquario.ru/'):
                add('Aquario',sku,category,re.split(r'[- /]',name)[0],name,url=card.get('href'),
                    spec=' · '.join(specs))


def category_of(sheet, section, sku, name):
    section = section.lower()
    text = name.lower().replace('ё','е')
    if text.startswith(('сменн','ручка','фильтрующ','размотчик','кольцо','пластина','монтажная планка','набор','комплект','каталог','подложка','лента','втулка','гильза','планка')):
        return
    if text.startswith('кронштейн'): return 51
    if sheet == 0:
        if section.startswith(('металлопластиковые','трубы')): return 52
        if section.startswith('пресс-фитинги'): return 53
        if section.startswith('аксиальные'): return 56
    if sheet == 2:
        if section.startswith('полипропиленовые трубы'): return 52
        if section.startswith('полипропиленовые фитинги'): return 57
    if sheet == 3:
        if sku.startswith('VTi.900.'): return 52
        if sku.startswith('VTi.9') and section.startswith('фитинги') and 'кольцо' not in text: return 53
        if sku.startswith('VTi.58'): return 54
    if sheet in (0, 2, 5, 6, 15) and 'кран шаров' in text: return 31
    if sheet == 7 and section.startswith('резьбовые'): return 54
    if sheet == 8:
        if 'магнит' in text: return 28
        if 'шламо' in text or 'дешламатор' in text: return 25
        if text.startswith('фильтр'): return 27 if 'косой' in text else 29
    if sheet == 9:
        if section.startswith('коллекторные блоки') and 'коллекторн' in text: return 14
        if 'смесительн' in text and 'узел' in text: return 18
        if section.startswith('трубы для водяного'): return 52
    if sheet in (9,11,13):
        if 'датчик температуры' in text: return 46
        if 'сервопривод' in text: return 45
        if text.startswith('контроллер'): return 48
    if sheet == 12:
        if text.startswith('коллекторный блок') and 'тепл' in text: return 14
        if text.startswith('коллектор ') and 'водоснабжен' in section: return 15
        if text.startswith('расходомер'): return 44
    if sheet == 14:
        if 'балансировочн' in text and 'клапан' in text: return 32
        if 'редуктор давления' in text: return 39
        if 'обратный клапан' in text or 'клапан обратный' in text: return 30
        if 'термостатич' in text and 'смесител' in text: return 35
        if 'трехходов' in text: return 33
        if 'двухходов' in text: return 34
    if sheet == 15:
        if text.startswith('манометр'): return 41
        if text.startswith('термометр'): return 42
        if text.startswith('термоманометр'): return 43
    if sheet == 16:
        if 'воздухоотводчик автоматич' in text: return 38
        if text.startswith('клапан предохранительный'): return 36
        if text.startswith('группа безопасности'): return 37
    if sheet == 17:
        if text.startswith(('гидравлическ','гидроразделитель')): return 12
        if text.startswith(('насосная группа','группа быстрого монтажа')):
            if 'прямая' in text or 'без смесит' in text: return 16
            if 'смеcител' in text or 'смесител' in text or 'трехходов' in text: return 17
        if text.startswith('распределительный коллектор'): return 13
        if 'смесительн' in text and 'узел' in text: return 18
    if sheet == 18:
        if text.startswith('насос циркуляционный'): return 19
        if text.startswith('насос повышения давления'): return 20
    if sheet == 20:
        if sku.startswith(('VT.RV.R.', 'VT.F.R.')): return 9
        if sku.startswith('VT.A.R.'): return 10
        if sku.startswith(('VT.AO.B.', 'VT.AV.B.')): return 11
    if sheet in (22,0,2) and section.startswith('теплоизоляция'): return 59
    if sheet in (20,23) and 'кронштейн' in text: return 51


def valtec():
    book = openpyxl.load_workbook(folder/'valtec.xlsx',read_only=True,data_only=True)
    for index,sheet in enumerate(book.worksheets):
        section = name = ''
        for row in sheet.values:
            if len(row)<5: continue
            if row[0]:
                section = str(row[0]).strip()
                name = ''
            if not row[1] or row[1]=='Артикул': continue
            sku = str(row[1]).strip()
            if row[2]: name = ' '.join(str(row[2]).split())
            cat = category_of(index,section,sku,name)
            if not cat or not name: continue
            spec = ' '.join(str(row[3] or '').split())
            add('VALTEC', sku, cat, '.'.join(sku.split('.')[:2]), name, spec=spec, section=section)
    doc = fitz.open(folder/'valtec.pdf')
    for page, series in [(719,'VT.A.R'), (722,'VT.AV.B'), (731,'VT.RV.R')]:
        body = ' '.join(doc[page-1].get_text().split())
        pattern = re.escape(series)+r'\.\d{6}' + (r' [12]' if page==719 else '') + r' (\d+) (\d+) (\d+)'
        for m in re.finditer(pattern,body):
            sku = m.group(0).split()[0]
            row = records.get(('VALTEC',sku))
            if not row: continue
            vol,w,h = map(int,m.groups())
            row.update(size=[w,h,w],base='expansion' if page==731 else 'hydro',series=series,
                       url=urls['drawings']+'#page='+str(page),volume=vol)


baxi()
vaillant()
valtec()
aquario()
assert all(all(0<n<=20000 for n in r['size']) for r in records.values() if 'size' in r)
print(len(records), 'articles', Counter(r['category'] for r in records.values()))
print('Dimensioned', Counter(r['category'] for r in records.values() if 'size' in r))
options.output.write_text(json.dumps(dict(checked=options.checked,sources=urls,records=list(records.values())),
                                     ensure_ascii=False,separators=(',',':')).replace('},{','},\n{')+'\n')
