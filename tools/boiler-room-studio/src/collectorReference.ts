// Manufacturer comparison only. Never apply these rows to equipment geometry or cut lists.
const references={
  10:[
    {sku:'VR116-10',series:'116',url:'https://vieir.ru/product/vr116-10-raspred-kol-gru-10v-s-ras-s-kran-ner-2-1sh/',a:689},
    {sku:'VR121-10A',series:'121',url:'https://vieir.ru/product/vr121-10a-gruppa-kollektorov-s-raskhod-10-vykh-nerzh-bez-kranov-1-x3-4-vieir-2-1sht/'},
    {sku:'VR123-10',series:'123',url:'https://vieir.ru/product/vr123-10-gruppa-kollektorov-s-raskhodomerami-s-vozdukhootvodchikami-s-kranami-1-x3-4-10vykh-2-1sht/',a:689},
  ],
  12:[
    {sku:'VR116-12',series:'116',url:'https://vieir.ru/product/vr116-12-raspred-kol-gru-12v-s-ras-s-kran-ner-2-1sh/',a:789},
    {sku:'VR121-12A',series:'121',url:'https://vieir.ru/product/vr121-12a-gruppa-kollektorov-s-raskhod-12-vykh-nerzh-bez-kranov-1-x3-4-vieir-2-1sht/'},
    {sku:'VR123-12',series:'123',url:'https://vieir.ru/product/vr123-12-gruppa-kollektorov-s-raskhodomerami-s-vozdukhootvodchikami-s-kranami-1-x3-4-12vykh-2-1sht/',a:789},
  ],
} as const

export const vr116Passport='https://vieir.ru/upload/iblock/b17/t7q9pq6wpabm5a621zxf627yxcxxgqw0.pdf#page=4'
export function collectorReference(id:string,circuits:number){
  if(id==='mine-collector-10'&&circuits===10)return references[10]
  if(id==='mine-collector-12'&&circuits===12)return references[12]
  return undefined
}

// Identity from supplied seller cards; these are not dimensions of installed pipe ends.
const identified={
  'mine-collector-10':{count:10,sku:'VR113-10A',factoryA:506,sellerLength:570,offer:'https://www.ozon.ru/product/284241717/',factory:'https://boiler-gas.ru/content/Docs/katalog-vieir.pdf#page=196'},
  'mine-collector-12':{count:12,sku:'VR123-12A',factoryA:606,sellerLength:685,offer:'https://www.ozon.ru/product/2001523708/',factory:'https://boiler-gas.ru/content/Docs/katalog-vieir.pdf#page=200'},
} as const
export function identifiedCollector(id:string,circuits:number){
  const found=identified[id as keyof typeof identified]
  return found?.count===circuits?found:undefined
}
