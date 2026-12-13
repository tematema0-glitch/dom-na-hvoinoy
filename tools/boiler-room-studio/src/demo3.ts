import sample from './demo3-data.json'
import { professionalDemo } from './demo2'
import { boilerSync, type House } from './house'
import { schemeVersion } from './model'

export function houseDemo(){
  const p=professionalDemo()
  p.name='Демонстрационный дом 3.3 · 126 м²'
  p.comment='Демонстрация укладки восьми помещений. Для выравнивания коридора в существующем шве отмечены две проектные гильзы. Два контура ванной ожидают трассировки подводок.'
  p.schemaVersion=schemeVersion
  p.demoVersion=3.3
  p.house=structuredClone(sample) as House
  boilerSync(p)
  return p
}
