import { type Pipe, type FittingSpec, type FittingKind, pressSystem } from './model'
import { standardPress } from './connections'

// VT.INOX-PRESS passport 0526, §4 (dimensions), §5.8 (L, L1 and minimum blank).
// No default socket is interpolated. In particular 18 mm is not in the §5.8 table.
// 22 and 76.1 have inconsistent minimum blanks and therefore require manual confirmation.
export const inoxSystem='VALTEC VT.INOX-PRESS'
export const inoxSource='https://valtec.ru/document/technical/VT.INOX-PRESS-0526.pdf'
export const inoxPipeRows:[number,number,string][]=[
  [15,1,'1510'],[18,1,'1810'],[22,1.2,'2212'],[28,1.2,'2812'],[35,1.5,'3515'],
  [42,1.5,'4215'],[54,1.5,'5415'],[76.1,2,'7620'],[88.9,2,'8920'],[108,2,'10820']
]
const seating:Record<number,[number,number,number]>={
  15:[20,22.7,65.4],22:[20,23.2,66.2],28:[30,25,80],35:[40,28,96],42:[40,37,114],54:[40,42,124],
  76.1:[70,58,178],88.9:[70,70,210],108:[90,82,254]
}
export function inoxPipe(diameter:number) {
  const pipe=inoxPipeRows.find(([d])=>d===diameter)
  if(!pipe)return
  const [gap,seat,minimum]=seating[diameter]??[]
  const consistent=!!seat&&Math.abs(minimum-2*seat-gap)<.001
  const reason=!seat?'В §5.8 нет строки Ø'+diameter:consistent?'':'В §5.8 длина L + 2L₁ не совпадает с минимумом для Ø'+diameter
  return {wall:pipe[1],sku:'VTi.900.304.'+pipe[2],stock:4000,gap,minimum,insertion:consistent?seat:undefined,reason}
}
export const isInox=(pipe:Pipe)=>standardPress(pipe)&&pressSystem(pipe)===inoxSystem
export const pipeWall=(pipe:Pipe,d:number)=>isInox(pipe)?inoxPipe(d)?.wall:pipe.wallThickness
const elbows90:[string,number,number][]=[
  ["VTi.951.I.001515",15,49.5],
  ["VTi.951.I.001818",18,52.5],
  ["VTi.951.I.002222",22,65],
  ["VTi.951.I.002828",28,76],
  ["VTi.951.I.003535",35,88],
  ["VTi.951.I.004242",42,96],
  ["VTi.951.I.005454",54,117],
  ["VTi.951.I.007676",76.1,160],
  ["VTi.951.I.008989",88.9,182],
  ["VTi.951.I.108108",108,224]
]
const elbows45:[string,number,number][]=[
  ["VTi.959.I.001515",15,38],
  ["VTi.959.I.001818",18,42],
  ["VTi.959.I.002222",22,46.5],
  ["VTi.959.I.002828",28,52],
  ["VTi.959.I.003535",35,60],
  ["VTi.959.I.004242",42,65],
  ["VTi.959.I.005454",54,78.5],
  ["VTi.959.I.007676",76.1,102],
  ["VTi.959.I.008989",88.9,117],
  ["VTi.959.I.108108",108,142]
]
// VTi.931 d1 × d2 × d3, total run length L1, branch from centre L2.
// Only identical run diameters, for which a symmetric split applies.
const tees:[string,number,number,number,number,number][]=[
  ["VTi.931.I.151515",15,15,15,83,43.5],
  ["VTi.931.I.181518",18,15,18,89,45],
  ["VTi.931.I.181818",18,18,18,89,47],
  ["VTi.931.I.221522",22,15,22,96.5,47],
  ["VTi.931.I.221822",22,18,22,96.5,49],
  ["VTi.931.I.222222",22,22,22,96.5,50],
  ["VTi.931.I.281528",28,15,28,103,50],
  ["VTi.931.I.281828",28,18,28,103,52],
  ["VTi.931.I.282228",28,22,28,103,53],
  ["VTi.931.I.10876108",108,76.1,108,304,136],
  ["VTi.931.I.10889108",108,88.9,108,304,141],
  ["VTi.931.I.282828",28,28,28,95,45],
  ["VTi.931.I.108108108",108,108,108,304,151],
  ["VTi.931.I.351535",35,15,35,112,53.5],
  ["VTi.931.I.351835",35,18,35,112,55.5],
  ["VTi.931.I.352235",35,22,35,112,56.5],
  ["VTi.931.I.352835",35,28,35,112,60.5],
  ["VTi.931.I.353535",35,35,35,112,60.5],
  ["VTi.931.I.421542",42,15,42,138,57],
  ["VTi.931.I.421842",42,18,42,138,59],
  ["VTi.931.I.422242",42,22,42,138,60.5],
  ["VTi.931.I.422842",42,28,42,138,64],
  ["VTi.931.I.423542",42,35,42,138,64],
  ["VTi.931.I.424242",42,42,42,138,66.5],
  ["VTi.931.I.541554",54,15,54,159,63],
  ["VTi.931.I.541854",54,18,54,159,65],
  ["VTi.931.I.542254",54,22,54,159,66],
  ["VTi.931.I.542854",54,28,54,159,70],
  ["VTi.931.I.543554",54,35,54,159,70.5],
  ["VTi.931.I.544254",54,42,54,159,76],
  ["VTi.931.I.545454",54,54,54,159,76],
  ["VTi.931.I.762276",76.1,22,76.1,230,77.5],
  ["VTi.931.I.762876",76.1,28,76.1,230,81.5],
  ["VTi.931.I.763576",76.1,35,76.1,230,81.5],
  ["VTi.931.I.764276",76.1,42,76.1,230,87],
  ["VTi.931.I.765476",76.1,54,76.1,230,91],
  ["VTi.931.I.767676",76.1,76.1,76.1,230,120],
  ["VTi.931.I.892289",88.9,22,88.9,260,84],
  ["VTi.931.I.892889",88.9,28,88.9,260,87.5],
  ["VTi.931.I.893589",88.9,35,88.9,260,87.5],
  ["VTi.931.I.894289",88.9,42,88.9,260,93],
  ["VTi.931.I.895489",88.9,54,88.9,260,97],
  ["VTi.931.I.897689",88.9,76.1,88.9,260,126],
  ["VTi.931.I.898989",88.9,88.9,88.9,260,132],
  ["VTi.931.I.10822108",108,22,108,304,93.5],
  ["VTi.931.I.10828108",108,28,108,304,97.5],
  ["VTi.931.I.10835108",108,35,108,304,97.5],
  ["VTi.931.I.10842108",108,42,108,304,103],
  ["VTi.931.I.10854108",108,54,108,304,107]
]
const couplings:[string,number,number,number][]=[
  ["VTi.903.I.007676",76.1,76.1,156],
  ["VTi.903.I.008954",88.9,54,157],
  ["VTi.903.I.008976",88.9,76.1,180],
  ["VTi.903.I.008989",88.9,88.9,164],
  ["VTi.903.I.108076",108,76.1,196.5],
  ["VTi.903.I.108089",108,88.9,199],
  ["VTi.903.I.108108",108,108,190],
  ["VTi.903.I.001515",15,15,62],
  ["VTi.903.I.001815",18,15,65.5],
  ["VTi.903.I.001818",18,18,62.5],
  ["VTi.903.I.002215",22,15,71],
  ["VTi.903.I.002218",22,18,66],
  ["VTi.903.I.002222",22,22,63.5],
  ["VTi.903.I.002815",28,15,78],
  ["VTi.903.I.002818",28,18,72],
  ["VTi.903.I.002822",28,22,71],
  ["VTi.903.I.002828",28,28,69],
  ["VTi.903.I.003515",35,15,77],
  ["VTi.903.I.003518",35,18,76],
  ["VTi.903.I.003522",35,22,76],
  ["VTi.903.I.003528",35,28,81],
  ["VTi.903.I.003535",35,35,74],
  ["VTi.903.I.004222",42,22,87.5],
  ["VTi.903.I.004228",42,28,88],
  ["VTi.903.I.004235",42,35,93],
  ["VTi.903.I.004242",42,42,90],
  ["VTi.903.I.005428",54,28,99],
  ["VTi.903.I.005435",54,35,100],
  ["VTi.903.I.005442",54,42,112],
  ["VTi.903.I.005454",54,54,100],
  ["VTi.903.I.007635",76.1,35,139],
  ["VTi.903.I.007642",76.1,42,146],
  ["VTi.903.I.007654",76.1,54,150]
]
const threaded:[string,number,string,number][]=[
  ["VTi.901.I.001805",18,"3/4",58.5],
  ["VTi.901.I.002204",22,"1/2",55.5],
  ["VTi.901.I.002205",22,"3/4",57.5],
  ["VTi.901.I.002206",22,"1",64],
  ["VTi.901.I.002805",28,"3/4",59],
  ["VTi.901.I.002806",28,"1",64],
  ["VTi.901.I.003506",35,"1",68],
  ["VTi.901.I.003507",35,"1 1/4",70],
  ["VTi.901.I.004208",42,"1 1/2",81],
  ["VTi.901.I.005409",54,"2",96],
  ["VTi.901.I.001504",15,"1/2",55],
  ["VTi.901.I.001505",15,"3/4",56.5],
  ["VTi.901.I.001804",18,"1/2",55],
  ["VTi.902.I.001504",15,"1/2",53],
  ["VTi.902.I.001505",15,"3/4",53],
  ["VTi.902.I.001804",18,"1/2",52],
  ["VTi.902.I.001805",18,"3/4",55],
  ["VTi.902.I.002204",22,"1/2",50],
  ["VTi.902.I.002205",22,"3/4",55],
  ["VTi.902.I.002206",22,"1",57],
  ["VTi.902.I.002805",28,"3/4",55],
  ["VTi.902.I.002806",28,"1",64],
  ["VTi.902.I.003506",35,"1",65],
  ["VTi.902.I.003507",35,"1 1/4",68],
  ["VTi.902.I.004208",42,"1 1/2",75],
  ["VTi.902.I.005409",54,"2",85]
]
export const inoxFittingCount=elbows90.length+elbows45.length+tees.length+couplings.length+threaded.length

export function inoxTees(runDiameter?:number){
  return tees.filter(([,d])=>runDiameter===undefined||runDiameter===d)
    .map(([,d,arm,e])=>inoxMatch('tee',[d,e,arm])!)
}

export function inoxMatch(kind:FittingKind,diameters:number[],nominal?:string):FittingSpec|undefined {
  const [d,e,arm]=diameters
  function build(sku:string,faces:number[],provisional=false):FittingSpec {
    const seats=diameters.map(x=>inoxPipe(x)?.insertion)
    const insertions=provisional||seats.some(x=>x===undefined)?[]:seats as number[]
    return {id:sku,sku,maker:'VALTEC',system:inoxSystem,source:inoxSource,kind,diameters,nominal,faces,insertions}
  }
  if(kind==='elbow90'||kind==='elbow45'){
    const row=(kind==='elbow90'?elbows90:elbows45).find(x=>x[1]===d&&e===d)
    if(row)return build(row[0],[row[2],row[2]])
  }
  if(kind==='tee'&&e===d){
    const row=tees.find(x=>x[1]===d&&x[2]===arm&&x[3]===e)
    if(row)return build(row[0],[row[4]/2,row[4]/2,row[5]])
  }
  if(kind==='coupler'&&d===e||kind==='reducer'&&d!==e){
    const row=couplings.find(x=>x[1]===Math.max(d,e)&&x[2]===Math.min(d,e))
    // The installation datum for unequal sockets is not dimensioned separately.
    if(row)return build(row[0],[row[3]/2,row[3]/2],d!==e)
  }
  if(kind==='thread'&&nominal){
    const tag=nominal.toLowerCase()
    if(/\b(?:r|rp|rc)(?=\s|\d)/.test(tag))return undefined
    const prefix=tag.includes('наруж')?'VTi.901.':tag.includes('внутр')?'VTi.902.':undefined
    const size=tag.replace(/[″"'”]/g,'').trim().match(/(?:^|[\sgr])(1\s+\d+\/\d+|\d+\/\d+|\d+)$/)?.[1]?.replace(/\s+/g,' ')
    const row=threaded.find(x=>prefix&&x[0].startsWith(prefix)&&x[1]===d&&x[2]===size)
    // Candidate by sex and nominal size only. Confirm the thread form and installed length.
    if(row)return build(row[0],[row[3]],true)
  }
}
