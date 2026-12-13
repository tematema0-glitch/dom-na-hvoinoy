import type { HeatSettings } from './house'

export type RuleKind='standard'|'manufacturer'|'practice'|'preference'
export type Source={document:string;edition:string;section:string;url?:string}
export type KnowledgeRule={
  id:string; kind:RuleKind; purpose:string; applies:string; source:Source;
  allowed:string; recommended:string; exceptions:string; priority:number;
  consequence:string; check:'automatic'|'manual'|'strategy';
}
export type PipeProduct={
  id:string; name:string; material:HeatSettings['material']; size:[number,number][];
  radiusFactor:number; supportedFactor?:number; conditions:string; source:Source; basis?:Source;
}
export const knowledgeRevision='2026-11-27 / 3.3'
export const sourceGost={
  document:'ГОСТ Р 70834-2023. Системы водяного отопления, встроенные в пол',
  edition:'Приказ Росстандарта № 595-ст от 28.07.2023, введён 01.04.2024',
  section:'9.1',url:'https://protect.gost.ru/gost/details/019bf528-1fcc-4ceb-9b84-0fec3cfec119',
}
const gostText='https://meganorm.ru/mega_doc/norm/gost-r_gosudarstvennyj-standart/0/gost_r_70834-2023_natsionalnyy_standart_rossiyskoy.html'
const sp60={
  document:'СП 60.13330.2020. Отопление, вентиляция и кондиционирование воздуха',
  edition:'С изменениями № 1–6; изменение № 6 действует с 07.07.2026',
  section:'Приложение Б',url:'https://protect.gost.ru/sp/details/b00f766e-b861-4cc7-a448-c65906490262',
}
const sp29={
  document:'СП 29.13330.2011. Полы',edition:'С изменениями № 1–4',section:'5.27',
  url:'https://protect.gost.ru/sp/changesdetails/a3aee15e-eeed-4f0d-a35f-5507d1cbe5e4',
}
const practice:Source={document:'Монтажные критерии BOILER ROOM STUDIO',edition:'3.3',section:'Варианты трасс'}
const rehau={
  document:'REHAU Flächenheizung/-kühlung Wohnbau',
  edition:'Апрель 2024, официальный документ 1035456',section:'03.01.05, таблицы 03-6 и 03-7',
  url:'https://www.rehau.com/downloads/1035456/flaechenheizung-kuehlung-wohnbau-.pdf',
}
const tece={
  document:'TECEfloor Technical Information',edition:'TG 2018 GB',section:'System pipes, 3-6–3-7',
  url:'https://www.tece.com/sites/default/files/media-documents/main/2021-02/TG_2018%20GB%20TECEfloor.pdf',
}
const valtec={
  document:'VALTEC. Трубопроводы VALTEC PE-X/EVOH',
  edition:'Документ изготовителя, сверено 27.11.2026',section:'Изгиб трубы, рис. 3',
  url:'https://valtec.ru/document/article/valtec_pex_evoh.html',
}
const uponor={
  document:'Uponor Nubos underfloor heating/cooling system',
  edition:'1141645 v1_11_2023_EN',section:'Технические данные Comfort Pipe PLUS, с. 41',
  url:'https://brandportal.uponor.com/m/66eeb7f729f98d82/original/TI-Nubos-UFH-C-EN-1141645-v1.pdf',
}
const uponorSmart={...uponor,section:'Технические данные Uponor Smart UFH (PE-RT Type II), с. 42'}
const kan={
  document:'KAN-therm Surface Heating and Cooling System',
  edition:'2025, EN',section:'Properties of KAN-therm heating/cooling pipes, p. 76',
  url:'https://ae.kan-therm.com/resfile/open/1249/kan-therm-surface-heating-EN-2025.pdf',
}
export const pipeProducts:readonly PipeProduct[]=[
  {id:'kan-bluepert',name:'KAN-therm bluePERT',material:'PE-RT',size:[[12,2],[14,2],[16,2],[17,2],[18,2],[20,2],[25,2.5]],
    radiusFactor:5,conditions:'Радиус относится к серии bluePERT для панельного отопления и охлаждения.',source:kan,
    basis:{document:'KAN-therm bluePERT',edition:'Декларация № 150/KAN-DWU/24',section:'Размеры, п. 8, с. 2',
      url:'https://kan-therm.com/media/2024/09/150.KAN-DWU-24-Rury-bluePERT-.pdf'}},
  {id:'rehau-rautherm-s',name:'REHAU RAUTHERM S',material:'PEX',size:[[17,2],[20,2],[25,2.3],[32,2.9]],
    radiusFactor:5,conditions:'Холодный изгиб без приспособлений при температуре от 0 °C.',source:rehau},
  {id:'tece-slq-pert2',name:'TECEfloor SLQ PE-RT II',material:'PE-RT',size:[[14,2],[16,2],[17,2],[20,2]],
    radiusFactor:5,conditions:'Системная труба PE-RT типа II из указанной серии.',source:tece},
  {id:'tece-slq-pex-c',name:'TECEfloor SLQ PE-Xc',material:'PEX',size:[[14,2],[16,2],[17,2],[20,2]],
    radiusFactor:5,conditions:'Системная труба SLQ PE-Xc из указанной серии.',source:tece},
  {id:'uponor-comfort-plus',name:'Uponor Comfort Pipe PLUS (Nubos)',material:'PEX',size:[[14,2],[16,2]],
    radiusFactor:8,supportedFactor:5,conditions:'Ручной изгиб 8D. Изгиб с предусмотренной поддержкой 5D. Область применения серии Nubos.',source:uponor},
  {id:'uponor-smart-pert2',name:'Uponor Smart UFH (Nubos)',material:'PE-RT',size:[[14,2],[16,2]],
    radiusFactor:8,supportedFactor:5,conditions:'Ручной изгиб 8D. Изгиб с предусмотренной поддержкой 5D. Область применения серии Nubos.',source:uponorSmart},
  {id:'valtec-vp1620',name:'VALTEC PE-Xb/EVOH VP1620',material:'PEX',size:[[16,2]],
    radiusFactor:5,supportedFactor:3,conditions:'Ручной изгиб при комнатной температуре 5D. С трубогибом или кондуктором 3D.',
    source:valtec,basis:{document:'VALTEC PE-Xb/EVOH 16 × 2 мм',edition:'Карточка VP1620',section:'Характеристики',
    url:'https://valtec.ru/catalog/sistemy_vodyanogo_teplogo_pola/truby_dlya_vodyanogo_teplogo_pola/truba_iz_sshitogo_politilena_pex_evoh_16_mm_200_m_vp16203.html'}},
]
export const productFor=(s:Pick<HeatSettings,'product'>)=>pipeProducts.find(p=>p.id===s.product)
export const productMatches=(p:PipeProduct,s:HeatSettings)=>p.material===s.material&&p.size.some(([d,w])=>d===s.diameter&&Math.abs(w-s.tubeWall)<.0001)
export const minimumBend=(s:HeatSettings)=>{
  const product=productFor(s)
  return product&&productMatches(product,s)?
    (s.bendMethod==='supported'?product.supportedFactor??product.radiusFactor:product.radiusFactor)*s.diameter:undefined
}

export const knowledge:readonly KnowledgeRule[]=[
  {id:'gost-70834-9.1.4',kind:'standard',purpose:'Отступы труб при применении ГОСТ Р 70834',applies:'Встроенное водяное отопление. Проектом принят ГОСТ Р 70834.',
    source:{...sourceGost,section:'9.1.4',url:gostText},allowed:'От вертикальных элементов ≥ 50 мм. От дымоходов, открытых каминов и закрытых шахт ≥ 200 мм.',
    recommended:'Учитывать наружную поверхность трубы при проверке зазора.',exceptions:'Удалённость от дымоходов и шахт проверяется по строительному плану. Программа проверяет стены и обозначенные колонны.',
    priority:100,consequence:'Несоблюдение проверяемого зазора блокирует монтажный выпуск.',check:'automatic'},
  {id:'gost-70834-9.1.10',kind:'standard',purpose:'Деформационные швы бетонной стяжки',applies:'Встроенное водяное отопление с бетонной стяжкой по ГОСТ Р 70834.',
    source:{...sourceGost,section:'9.1.10',url:gostText},allowed:'Бесшовный участок ≤ 40 м², каждая сторона ≤ 8 м; шов между помещениями с разными температурными режимами.',
    recommended:'Задать согласованный план швов до выбора зон укладки.',exceptions:'Оцениваются реальные участки стяжки и температурные режимы, а не габаритный прямоугольник комнаты.',
    priority:100,consequence:'Согласовать конструкцию стяжки и расположение швов.',check:'manual'},
  {id:'gost-70834-9.1.3',kind:'standard',purpose:'Непрерывность трубы под стяжкой',applies:'Монтаж водяного пола по ГОСТ Р 70834.',
    source:{...sourceGost,section:'9.1.3',url:gostText},allowed:'При неизбежном соединении применяют подходящее неразъёмное соединение и наносят его на конструктивный план.',
    recommended:'Один непрерывный отрезок из бухты на контур.',exceptions:'Проектируемые программой контуры без подстяжечных соединений; исключения оцениваются вручную.',
    priority:95,consequence:'Раскрой не предусматривает сращивание трубы.',check:'automatic'},
  {id:'gost-70834-9.1.1',kind:'standard',purpose:'Длина подающей трассы от коллектора',applies:'Распределение контуров встроенного водяного отопления.',
    source:{...sourceGost,section:'9.1.1–9.1.2',url:gostText},allowed:'Положение коллектора оценивается по длине подающих труб. Направление подачи проверяют по фактическим теплопотерям.',
    recommended:'Среди доступных пар сравнивать реальные пути подачи.',exceptions:'Редактор сравнивает существующие коллекторы. Теплопотери и положение наружных зон проверяются отдельно.',
    priority:85,consequence:'Длинный обход увеличивает метраж. Новый коллектор включается только по решению пользователя.',check:'strategy'},
  {id:'sp29-joints',kind:'standard',purpose:'Совмещение швов покрытия и стяжки',applies:'Полы при возможных перепадах температуры в покрытии.',
    source:sp29,allowed:'Швы покрытия совмещаются с швами соответствующих нижних слоёв.',
    recommended:'Сверить план швов с конструкцией пола.',exceptions:'В модели есть положение швов на плане, но нет проверки всех слоёв пола.',
    priority:100,consequence:'Проверить узлы швов перед монтажным выпуском.',check:'manual'},
  {id:'sp60-floor-review',kind:'standard',purpose:'Проверка отопления и температурного режима',applies:'Проектирование систем отопления в области применения СП 60.13330.2020.',
    source:sp60,allowed:'Параметры сверяются с назначением помещения, расчётом отопления и применимыми пунктами.',
    recommended:'Проверить теплотехническую часть отдельно.',exceptions:'Геометрия труб не позволяет установить режим температуры или гидравлики.',
    priority:100,consequence:'Монтажный выпуск в редакторе подтверждает только проверенные геометрические данные.',check:'manual'},
  ...pipeProducts.map((p):KnowledgeRule=>({id:'pipe-'+p.id,kind:'manufacturer',purpose:p.name,applies:p.conditions,source:p.source,
    allowed:'Минимальный радиус '+p.radiusFactor+' × наружный диаметр'+(p.supportedFactor?', с указанным приспособлением '+p.supportedFactor+' × наружный диаметр.':'.'),
    recommended:'Не переносить ограничения на другие серии.',exceptions:'Иной способ изгиба учитывают только после сверки его отдельной инструкции.',
    priority:100,consequence:'Меньший радиус или другой размер блокируют монтажный выпуск.',check:'automatic'})),
  {id:'mount-pattern',kind:'practice',purpose:'Выбор схемы по форме',applies:'Автоматический выбор схемы.',
    source:practice,allowed:'Улитка, змейка, двойная змейка или комбинированная трасса после проверки геометрии.',
    recommended:'Для компактных прямоугольных зон проверять улитку; для вытянутых — змейку; для зон с уступами и препятствиями — связь проходов.',
    exceptions:'Непригодный вариант исключается при нехватке места, длины или доступа к коллектору.',
    priority:55,consequence:'Выбранная схема меняет оценку кандидата, допустимость устанавливает геометрия.',check:'strategy'},
  {id:'mount-joint',kind:'practice',purpose:'Защищённый переход через обозначенный шов',applies:'В модели есть линия деформационного шва.',
    source:practice,allowed:'Для монтажного выпуска переходы через размеченные швы должны быть обозначены гильзой.',
    recommended:'Расположить проходы и выделить коридоры подводок до укладки.',
    exceptions:'В карточках черновика оставляется замечание до согласования узла.',priority:80,
    consequence:'Без размеченной защиты монтажный выпуск блокируется.',check:'automatic'},
  {id:'mount-join-short',kind:'practice',purpose:'Объединение коротких проходов',applies:'В одном помещении у смежных участков есть место для связи.',
    source:practice,allowed:'Самостоятельный участок допустим после проверки полного покрытия, радиуса, соединения и более простых вариантов.',
    recommended:'Сначала связать короткую зону с соседним ходом или изменить разделение.',
    exceptions:'Отдельное маленькое помещение и физически изолированная зона могут иметь короткий контур.',
    priority:60,consequence:'Нерациональное разбиение ухудшает оценку, но не отменяет геометрических ограничений.',check:'strategy'},
  {id:'user-loop-budget',kind:'preference',purpose:'Длина и равномерность',applies:'Лимит и допустимая разница введены пользователем.',
    source:{...practice,section:'Параметры проекта'},allowed:'Длина не выше меньшего из предела контура и бухты за вычетом запаса.',
    recommended:'Сравнивать рассчитанные расстояния между длинами, не добавляя лишних петель.',
    exceptions:'Без пары коллектора полная длина не установлена.',priority:90,consequence:'Превышение лимита исключает кандидата; отклонение диапазона показывается числом.',check:'automatic'},
]
export const knowledgeById=new Map(knowledge.map(rule=>[rule.id,rule]))
