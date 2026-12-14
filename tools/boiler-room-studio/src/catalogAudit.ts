import { catalog, distance, type Item, type Vec } from './model'
import { myBoiler, productCatalog, records } from './productCatalog'

const finiteVector=(point:Vec)=>point.length===3&&point.every(Number.isFinite)

export function auditEquipment(items:Item[]){
  return items.flatMap(item=>{
    const findings:{item:string;sku?:string;port?:string;check:string}[]=[]
    const flag=(check:string,port?:string)=>findings.push({item:item.id,sku:item.sku,port,check})
    if(!finiteVector(item.size)||item.size.some(n=>n<=0))flag('invalid-body-size')
    if(!item.url&&!item.evidence?.some(e=>e.url))flag('no-dimension-source')
    if(!item.ports.some(port=>port.function!=='service'))flag('no-functional-ports')
    const ids=new Set<string>()
    for(const [index,port] of item.ports.entries()){
      const id=port.id??String(index)
      if(ids.has(id))flag('duplicate-port-id',id)
      ids.add(id)
      if(!finiteVector(port.at))flag('invalid-terminal-coordinate',id)
      if(item.ports.slice(0,index).some(other=>distance(other.at,port.at)<.01))flag('coincident-terminals',id)
      if(!finiteVector(port.direction)||Math.abs(Math.hypot(...port.direction)-1)>.001)flag('non-unit-direction',id)
      if(!Number.isFinite(port.diameter)||port.diameter<=0||port.bore!==undefined&&
        (!Number.isFinite(port.bore)||port.bore<=0||port.bore>=(port.threadOutside??port.diameter)))flag('invalid-port-diameter',id)
      if(!port.recess&&Math.abs(port.at[0])<item.size[0]/2-1&&port.at[1]>1&&port.at[1]<item.size[1]-1&&Math.abs(port.at[2])<item.size[2]/2-1){
        flag('terminal-inside-body-envelope',id)
      }
      if(!port.evidence?.position?.url)flag('no-terminal-coordinate-source',id)
    }
    return findings
  })
}

export function auditCatalog(){
  const items=[...catalog,...myBoiler,...productCatalog]
  const findings=auditEquipment(items)
  const summary:Record<string,number>={}
  for(const finding of findings)summary[finding.check]=(summary[finding.check]??0)+1
  const isTarget=(maker:string)=>/veir|вейр|meibes|майбес|мейбес/i.test(maker)
  return {articles:records.length,models:items.length,referenceOnly:records.filter(r=>!r.base||!r.size).length,
    relevantArticles:records.filter(r=>isTarget(r.maker)).map(({maker,sku,name})=>({maker,sku,name})),
    relevantModels:items.filter(i=>isTarget(i.maker??'')).map(({maker,sku,name})=>({maker,sku,name})),summary,findings}
}
