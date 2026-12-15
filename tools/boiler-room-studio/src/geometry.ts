import { unitOrientation } from './orientation'
import * as T from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { type Item, type Port, type Unit, type Room, type Vec, type Project, type Point, outline, portAt, anchorFor, sketchPipeColor } from './model'

import { elbowCore, planNetwork, type Fitting, type Network } from './engineering'
import { placedMounts } from './takeoff'
import { roofMesh, wallProfile, sectionHeights } from './roomShape'
import { add, atDistance, mul } from './routing'
import { rotateAround } from './engineering'

export const vec = (p:Vec) => new T.Vector3(p[0]/1000,p[1]/1000,p[2]/1000)
const metal = '#9faab0', brass = '#a78a51', dark = '#292f34'
const geometries = new Map<string,T.BufferGeometry>()
const materials = new Map<string,T.MeshStandardMaterial>()
const modelCache = new Map<string,Promise<T.Group>>()
const localAssets=new T.LoadingManager()
localAssets.setURLModifier(url=>/^(data:|blob:)/i.test(url)?url:'data:application/octet-stream;base64,')
const assetLoader = new GLTFLoader(localAssets)
function mat(color:string, metallic=0, rough=.51, alpha=1) {
  const key=[color,metallic,rough,alpha].join()
  if(!materials.has(key)) materials.set(key,new T.MeshStandardMaterial({color,metalness:metallic,roughness:rough,opacity:alpha,transparent:alpha<1,depthWrite:alpha===1}))
  return materials.get(key)!
}
function geo(key:string,create:()=>T.BufferGeometry) {
  if(!geometries.has(key)) geometries.set(key,create())
  return geometries.get(key)!
}
function mesh(g:T.Object3D,geom:T.BufferGeometry,m:T.Material,x=0,y=0,z=0) {
  const o=new T.Mesh(geom,m);o.position.set(x,y,z);o.castShadow=true;o.receiveShadow=true;g.add(o);return o
}
function box(g:T.Object3D,w:number,h:number,d:number,x:number,y:number,z:number,color:string|T.Material,r=0) {
  if(w<=0||h<=0||d<=0) return
  return mesh(g,geo(['b',w,h,d,r].join(),()=>r?new RoundedBoxGeometry(w,h,d,2,r):new T.BoxGeometry(w,h,d)),typeof color==='string'?mat(color):color,x,y,z)
}
function cyl(g:T.Object3D,r:number,h:number,x:number,y:number,z:number,color:string,rot=0,metallic=0,sides=20,r2=r) {
  if(r<=0 || h<=0) return
  const m=mesh(g,geo(['c',r,h,r2,sides].join(),()=>new T.CylinderGeometry(r,r2,h,sides)),mat(color,metallic),x,y,z)
  m.rotation.x=rot
  return m
}
function sphere(g:T.Object3D,r:number,x:number,y:number,z:number,color:string,sy=1,sz=1) {
  const m=mesh(g,geo('s'+r,()=>new T.SphereGeometry(r,24,12)),mat(color,.12),x,y,z);m.scale.set(1,sy,sz);return m
}
function ring(g:T.Object3D,r:number,t:number,x:number,y:number,z:number,color:string,rx=0,ry=0) {
  const m=mesh(g,geo(['ring',r,t].join(),()=>new T.TorusGeometry(r,t,8,28)),mat(color,.52),x,y,z);m.rotation.set(rx,ry,0)
  return m
}
const up=new T.Vector3(0,1,0)
export function tube(g:T.Object3D,a:T.Vector3,b:T.Vector3,r:number,color:string,m=.42,sides=14) {
  const ab=b.clone().sub(a),len=ab.length()
  if(len<.00001)return
  const middle=a.clone().lerp(b,.5)
  const o=mesh(g,geo(['tube',r,sides].join(),()=>new T.CylinderGeometry(r,r,1,sides)),mat(color,m,m>.8?.26:.51),middle.x,middle.y,middle.z)
  o.scale.y=len
  o.quaternion.setFromUnitVectors(up,ab.normalize())
  return o
}
export function terminalGeometry(group:T.Object3D,port:Port){
  const face=vec(port.at), axis=new T.Vector3(...port.direction).normalize()
  const length=(port.projection??28)/1000
  const outer=(port.threadOutside??port.diameter)/2000,inner=(port.bore??0)/2000
  if(!(outer>0&&inner>=0&&inner<outer&&length>=0)||axis.lengthSq()===0)return
  const geom=geo(['terminal',outer,inner,length].join(),()=>new T.LatheGeometry([
    new T.Vector2(inner,-length),new T.Vector2(outer,-length),new T.Vector2(outer,0),
    new T.Vector2(inner,0),new T.Vector2(inner,-length),
  ],48))
  const terminal=mesh(group,geom,mat(port.function==='service'?metal:brass,.66))
  terminal.position.copy(face)
  terminal.quaternion.setFromUnitVectors(up,axis)
  terminal.userData.portId=port.id
  return terminal
}
function dial(g:T.Object3D,r:number,x:number,y:number,z:number,accent='#d8443b') {
  cyl(g,r,.023,x,y,z,metal,Math.PI/2,.7)
  cyl(g,r*.84,.006,x,y,z+.014,'#eef0e9',Math.PI/2)
  for(let j=0;j<9;j++) {
    const a=(j/8)*4.5-.67
    const tick=box(g,r*.045,r*.14,.002,x+Math.cos(a)*r*.66,y+Math.sin(a)*r*.66,z+.018,dark)
    tick?.rotateZ(a-Math.PI/2)
  }
  box(g,r*.048,r*.72,.003,x,y+r*.12,z+.019,accent)?.rotateZ(-.48)
  cyl(g,r*.1,.004,x,y,z+.019,accent,Math.PI/2)
}
const labelCache=new Map<string,T.CanvasTexture>()
function label(g:T.Object3D,str:string,x:number,y:number,z:number,w:number,h:number,color='#d3e2ed',background='') {
  if(typeof document==='undefined')return
  const key=[str,color,background].join()
  if(!labelCache.has(key)){
    const c=document.createElement('canvas');c.width=384;c.height=96
    const ctx=c.getContext('2d')!
    if(background){ctx.fillStyle=background;ctx.fillRect(0,0,384,96)}
    ctx.fillStyle=color;ctx.font='bold 46px system-ui';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(str,192,50,370)
    const map=new T.CanvasTexture(c);map.colorSpace=T.SRGBColorSpace;labelCache.set(key,map)
  }
  const m=new T.Mesh(geo(['label',w,h].join(),()=>new T.PlaneGeometry(w,h)),new T.MeshBasicMaterial({map:labelCache.get(key),transparent:true,depthWrite:false}))
  m.position.set(x,y,z);m.userData.disposeMaterial=true;g.add(m)
}
export function makeModel(item:Item,onAsset?:()=>void) {
  const g=new T.Group()
  const [w,h,d]=item.size.map(n=>n/1000)
  const c=item.color, y=h/2, z=d/2, cfg=item.config
  const b=(W:number,H:number,D:number,X:number,Y:number,Z:number,C:string|T.Material,R=0)=>box(g,W,H,D,X,Y,Z,C,R)
  const cy=(R:number,H:number,X:number,Y:number,Z:number,C:string,A=0,M=0,S=20)=>cyl(g,R,H,X,Y,Z,C,A,M,S)
  if(item.asset){
    const placeholder=b(w,h,d,0,y,0,c,.012)
    if(!modelCache.has(item.asset))modelCache.set(item.asset,assetLoader.loadAsync(item.asset).then(r=>r.scene))
    g.userData.assetReady=modelCache.get(item.asset)!.then(model=>{
      if(g.userData.disposed)return
      const copy=model.clone(true), bounds=new T.Box3().setFromObject(copy), dim=bounds.getSize(new T.Vector3()), center=bounds.getCenter(new T.Vector3())
      copy.scale.set(w/(dim.x||1),h/(dim.y||1),d/(dim.z||1))
      copy.position.set(-center.x*copy.scale.x,-bounds.min.y*copy.scale.y,-center.z*copy.scale.z)
      const shell=new T.Group()
      if(item.assetTransform){
        const t=item.assetTransform
        shell.position.copy(vec(t.at));shell.rotation.y=t.yaw*Math.PI/180
        shell.scale.set(...t.scale)
      }
      shell.add(copy)
      copy.traverse(o=>{if(o instanceof T.Mesh){o.castShadow=true;o.receiveShadow=true}})
      if(placeholder)g.remove(placeholder)
      g.add(shell);onAsset?.()
    }).catch(()=>onAsset?.())
  } else if(item.sku==='0010024665'&&(item.revision??0)>=2) {
    b(w*.96,h*.97,d*.89,0,y,-d*.055,'#bfc4c6',.008)
    b(w,h,d*.23,0,y,d*.385,c,.01)
    b(w*.55,h*.092,.006,0,h*.125,z-.002,'#313b40',.008)
    b(w*.19,h*.053,.006,0,h*.125,z+.002,'#153e43',.005)
    label(g,'Vaillant',0,h*.78,z+.002,w*.35,h*.056,'#52595b')
    // Plan position and diameters from the manual. The adapter height is not represented.
    if(h>.06){
      ring(g,.050,.001,0,h,-.049,metal,Math.PI/2)
      ring(g,.030,.001,0,h,-.049,'#53636a',Math.PI/2)
    }
  } else if(item.sku==='ТЕХ22Р-50Н-3/4'){
    const plates=cfg?.plates??50, pitch=d/plates
    for(let i=0;i<plates;i++)b(w,h,pitch*.98,0,y,-d/2+(i+.5)*pitch,i%2?'#9ca8af':'#c3cdd2',.002)
    // The catalog package is separate from the unknown terminal lengths.
  } else if(['boiler','cascade'].includes(item.shape)) {
    const count=item.shape==='cascade'?2:1
    for(let i=0;i<count;i++){
      const W=w/count-.025*(count-1),x=(i-(count-1)/2)*w/count
      b(W*.95,h*.95,d*.9,x,y,-d*.035,'#a9b0b2',.014)
      b(W,h,d*.29,x,y,z*.73,c,.028)
      b(W*.94,h*.065,.021,x,h*.15,z*.98,'#d6dadd',.009)
      b(W*.51,h*.158,.019,x,h*.235,z*.997,'#26313a',.012)
      b(W*.215,h*.075,.009,x,h*.245,z+0.011,'#123441',.004)
      label(g,'54 °C',x,h*.248,z+.017,W*.17,h*.046,'#aae4ec')
      for(const j of [-1,1])cy(.012,.008,x+j*W*.19,h*.237,z+.013,'#758388',Math.PI/2)
      label(g,'BOILER',x,h*.76,z+.001,W*.35,h*.07,'#5c6a73')
      b(W*.62,.043,.051,x,h*.025,-z*.82,'#6e7a81',.005)
      cy(W*.16,.1,x,h-.015,-z*.15,'#aab4bd',0,.44)
      cy(W*.11,.11,x,h-.005,-z*.15,'#69777f',0,.3)
    }
  } else if(item.shape==='exchanger'){
    const count=Math.min(35,Math.max(4,cfg?.plates??18)), gap=d*.80/count
    const caseColor=cfg?.variant==='service'?'#546371':'#b79262'
    b(w,h,d*.16,0,y,-d*.42,caseColor,.007)
    b(w,h,d*.16,0,y,d*.42,metal,.008)
    for(let i=0;i<count;i++)b(w*.93,h*.90,gap*.68,0,y,-d*.38+i*gap,i%2?'#97a6ad':'#c0c9cd',.007)
    const hardware=cfg?.variant==='service'?brass:'#7b8e99'
    for(const X of [-w*.44,w*.44])for(const Y of [h*.10,h*.90]){
      cy(Math.min(w,h)*.026,d*.99,X,Y,0,hardware,Math.PI/2,.65)
      cy(Math.min(w,h)*.039,.013,X,Y,d*.52,metal,Math.PI/2,.65,6)
    }
    if(cfg?.mount==='wall')b(w*.74,h*.18,.03,0,h*.65,-d*.56,'#586875',.006)
    else for(const X of [-w*.39,w*.39])b(w*.13,h*.04,d*.9,X,h*.02,0,dark,.005)
    label(g,'PLATE',0,h*.52,z+.001,w*.30,h*.085,'#4d5f6d')
  } else if(item.sku==='108161'&&item.sizeProfiles?.length){
    const cap=Math.min(h*.05,.055)
    for(const [height,Y,color] of [[h-2*cap,y,c],[cap,h-cap/2,'#303942'],[cap,cap/2,'#303942']] as const){
      const shell=cy(w/2,height,0,Y,0,color,0,.18,64)
      if(shell)shell.scale.z=d/w
    }
  } else if(item.shape==='tank'&&cfg?.orientation==='horizontal'){
    const r=Math.min(h*.43,d*.5,w*.34),left=-w/2+r*.70,right=w/2-r*.70
    tube(g,new T.Vector3(left,y,0),new T.Vector3(right,y,0),r,c,.22,28)
    const l=sphere(g,r,left,y,0,c),rr=sphere(g,r,right,y,0,c);l.scale.x=.7;rr.scale.x=.7
    for(const X of [left,right]){
      ring(g,r*.995,.004,X,y,0,metal,0,Math.PI/2)
      b(w*.1,y*.56,d*.57,X,y*.28,-d*.05,cfg.mount==='wall'?metal:dark,.008)
    }
    label(g,Math.round(cfg.volume)+' L',0,y,r+.004,w*.21,h*.14,'#edf5f7',dark)
  } else if(['tank','column','separator','cylinder'].includes(item.shape)){
    const r=Math.min(w,d)/2
    const small=item.shape==='separator'
    const column=item.shape==='column'
    const red=item.id==='expansion' || item.config?.family==='vessel'&&item.color==='#b42e33'
    const crown=Math.min(h*.125,r*.42)
    const base=red?.025:Math.min(h*.14,r*.38)
    const top=column ? h*.94 : h-crown
    const low=base+crown
    cy(r,Math.max(.001,top-low),0,(top+low)/2,0,c,0,.18,28)
    sphere(g,r,0,low,0,c,crown/r)
    if(!column)sphere(g,r,0,top,0,c,crown/r)
    ring(g,r*.993,small?.004:.007,0,low,0,red?'#792729':'#aab0b1',Math.PI/2)
    if(!column)ring(g,r*.989,small?.004:.006,0,top,0,small?dark:'#b1bac0',Math.PI/2)
    if(item.shape==='tank'&&!red){
      if(cfg?.mount==='wall')for(const Y of [h*.24,h*.71])b(r*1.52,.04,.04,0,Y,-r*.98,metal,.006)
      else {
        cy(r*.88,base,0,base/2,0,'#363d45')
        for(const X of [-r*.58,r*.58])b(r*.27,.036,r*.62,X,.018,r*.3,metal,.007)
      }
      b(r*.94,h*.069,.013,0,h*.69,r*.993,'#343e47',.007)
      label(g,cfg?.volume?cfg.volume+' L':'THERMO',0,h*.69,r+.009,r*.7,h*.045)
    }
    if(column){
      cy(r*1.015,h*.08,0,h*.04,0,dark,0,.15,28)
      cy(r*.57,h*.085,0,h*.925,0,'#24313e')
      b(r*(cfg?.valve==='Механический'?1.2:1.55),h*.08,r*1.42,0,h*.955,r*.05,cfg?.valve==='Цифровой'?'#425769':'#2b333e',.013)
      b(r*.83,h*.037,.018,0,h*.963,r*.8,'#0d202a',.004)
      label(g,'SERVICE',0,h*.963,r*.87,r*.71,h*.032,'#80d5e7')
    }
    if(red) label(g,(cfg?.volume??18)+' L',0,h*.48,r+.003,r*.8,h*.115,'#f2dbd2')
  } else if(item.sku==='ML66831.36WIMRU'&&item.ports.some(p=>p.id==='bottom-flow')){
    const lane=item.ports.find(p=>p.id==='bottom-flow')!
    const x=lane.at[0]/1000, axisDepth=lane.at[2]/1000
    const lower=item.ports.find(p=>p.id==='bottom-return')
    const upper=item.ports.find(p=>p.id==='top-flow')
    if(cfg?.insulation!==false){
      const side=Math.min(.025,w*.11)
      b(w,h,.024,0,y,-z+.012,c,.004)
      for(const sign of [-1,1])b(side,h,d-.024,sign*(w-side)/2,y,.012,c,.006)
      const shroud=Math.min(.024,d*.16)
      const span=h*.58
      b(w-2*side,span,shroud,0,y,z-shroud/2,'#343e47',.01)
    }
    for(const [bottom,top] of [['bottom-flow','top-flow'],['bottom-return','top-return']]){
      const a=item.ports.find(p=>p.id===bottom),q=item.ports.find(p=>p.id===top)
      if(!a||!q)continue
      const root=(pin:Port)=>vec(pin.at).addScaledVector(new T.Vector3(...pin.direction).normalize(),-(pin.projection??28)/1000)
      tube(g,root(a),root(q),.016,metal,.84)
      dial(g,w*.17,q.at[0]/1000,q.at[1]/1000-h*.095,Math.min(z-.02,axisDepth+.094),bottom==='bottom-flow'?'#eb5349':'#558ade')
    }
    const pumpMount=(cfg?.pumpLength??180)/1000
    const pumpY=(upper?.at[1]??h*1000)/1000-.078-pumpMount/2
    cy(.045,.065,x,pumpY,axisDepth+.035,'#4b5651',Math.PI/2,.24)
    b(.052,.031,.011,x,pumpY,axisDepth+.072,'#273236',.004)
    const valveY=lane.at[1]/1000+.058
    if(lower)tube(g,new T.Vector3(x,valveY,axisDepth),new T.Vector3(lower.at[0]/1000,valveY,lower.at[2]/1000),.014,brass,.65)
    cy(.026,.044,x,valveY,axisDepth,brass,0,.65,8)
    if(cfg?.servo)b(.072,.050,.052,x,valveY+.021,axisDepth+.040,'#2b4761',.005)
  } else if(item.shape==='group') {
    const pitch=Math.min(w-.024,(cfg?.spacing??w*1000*.54)/1000)/2,lane=cfg?.hand==='right'?pitch:-pitch
    const pumpL=(cfg?.pumpLength??130)/1000
    const exactMeibes=item.sku==='ML66831.36WIMRU'
    if(cfg?.insulation!==false){
      b(w,h*.91,d*.68,0,y,d*.12,c,.019)
      b(w*.90,h*.78,d*.22,0,h*.47,d*.37,'#333e47',.011)
    }
    for(const X of [-pitch,pitch]){
      tube(g,new T.Vector3(X,h*.06,0),new T.Vector3(X,h*.94,0),Math.min(.022,w*.085),'#b6bdc2',.84)
      for(const Y of [h*.065,h*.94]){
        cy(w*.114,h*.12,X,Y,0,brass,0,.68,6)
        cy(w*.099,h*.045,X,Y+(Y>y?.018:-.018),0,metal,0,.68,6)
      }
      dial(g,w*.17,X,h*.76,z*.85,X===lane?'#eb5349':'#558ade')
    }
    cy(w*.268,Math.min(.087,pumpL*.7),lane,h*.38,z*.65,exactMeibes?'#4b5651':'#b33835',Math.PI/2,.24)
    cy(w*.208,d*.34,lane,h*.38,z*.99,'#30343b',Math.PI/2,.23)
    b(w*.21,h*.048,.011,lane,h*.38,z*1.38,'#547f91',.003)
    if(exactMeibes)label(g,'Wilo PARA',lane,h*.39,z*1.415,w*.17,h*.033,'#edf5ef')
    for(const Y of [h*.38-pumpL*.32,h*.38+pumpL*.32])cy(w*.097,.023,lane,Y,0,metal,0,.62,6)
    if(cfg?.variant==='3way'||cfg?.variant==='thermo'){
      const Y=h*.245
      tube(g,new T.Vector3(-pitch,Y,0),new T.Vector3(pitch,Y,0),.018,brass,.6,10)
      const mixer=exactMeibes?lane:-lane
      cy(.031,.050,mixer,Y,0,brass,0,.66,8)
      if(cfg.servo)b(.086,.064,.054,mixer,Y+.036,z*.52,'#2b4761',.009)
      else cy(.030,.020,-lane,Y,.045,cfg.variant==='thermo'?'#e5dfd3':'#703638',Math.PI/2)
    }
    b(w*.8,.018,.036,0,h*.48,-z*.82,'#929fa4',.003)
  } else if(item.shape==='manifold'||item.shape==='hydrocombo'){
    for(const sy of [.32,.65]){
      const c1=sy>.5?'#a2b1bb':'#8197ac'
      tube(g,new T.Vector3(-w*.495,h*sy,0),new T.Vector3(w*.495,h*sy,0),h*.115,c1,.79,20)
      ring(g,h*.119,.004,-w*.43,h*sy,0,sy>.5?'#ad4844':'#3867a3',0,Math.PI/2)
      ring(g,h*.119,.004,w*.43,h*sy,0,sy>.5?'#ad4844':'#3867a3',0,Math.PI/2)
    }
    for(const p of item.ports.filter(p=>p.id?.startsWith('flow-')||p.id?.startsWith('return-'))){
      const v=vec(p.at),hRef=p.service==='supply'?.65:.32
      tube(g,new T.Vector3(v.x,h*hRef,0),v,p.diameter/1720,brass,.68,10)
    }
    if(!cfg)for(const mul of [-.29,0,.29]){
      cy(h*.108,h*.38,w*mul,h*.77,0,brass,0,.69,6)
      cy(h*.105,h*.37,w*mul,h*.23,0,brass,0,.68,6)
    }
    if(item.shape==='hydrocombo'){
      cy(Math.min(h*.23,d*.44),h*.92,-w*.36,y,.012,'#5f7687',0,.59)
      for(const Y of [h*.13,h*.86])cy(Math.min(h*.25,d*.46),.019,-w*.36,Y,.012,metal,0,.47)
    }
    b(w*.78,h*.22,.018,0,h*.5,-d*.39,'#495660',.004)
    for(const sign of [-1,1])b(.028,h*.91,.038,sign*w*.36,y,-d*.32,metal,.006)
  } else if(item.shape==='filter'){
    const r=Math.min(w,d)/2
    cy(r*.82,h*.72,0,h*.405,0,c,0,.14,24)
    sphere(g,r*.82,0,h*.085,0,c,h*.086/(r*.82))
    cy(r,h*.19,0,h*.84,0,'#232c36',0,.18)
    cy(r*.91,h*.095,0,h*.93,0,'#36414f')
    ring(g,r*.89,.006,0,h*.77,0,'#0e2d5a',Math.PI/2)
    for(let i=0;i<12;i++){
      const a=i*Math.PI/6
      b(r*.13,h*.47,r*.16,Math.cos(a)*r*.77,h*.38,Math.sin(a)*r*.77,c,.004)?.rotateY(Math.PI/2-a)
    }
    label(g,item.id==='bb20'?'BIG BLUE':'FILTER',0,h*.62,r*.849,w*.75,h*.067,'#eaf4fb')
  } else if(item.shape==='pump'){
    cy(w*.36,h*.65,0,y,0,metal,0,.58)
    cy(w*.38,d*.52,0,y,d*.16,c,Math.PI/2,.19)
    cy(w*.29,d*.31,0,y,d*.4,'#242b30',Math.PI/2)
    b(w*.34,h*.087,.009,0,y,z*1.12,'#7593a4',.005)
    for(let i=0;i<8;i++)b(w*.067,h*.12,d*.32,Math.sin(i*Math.PI/4)*w*.35,y+Math.cos(i*Math.PI/4)*w*.35,d*.16,c,.003)
  } else if(item.shape==='gauge'){
    b(w*.66,h*.3,d*.71,0,h*.22,0,brass,.006)
    dial(g,Math.min(w,h)*.32,0,h*.65,d*.22)
  } else if(item.shape==='valve'){
    cy(Math.min(d,w)*.37,h*.28,0,h*.43,0,c,0,.65,6)
    tube(g,new T.Vector3(-w*.5,h*.42,0),new T.Vector3(w*.5,h*.42,0),d*.24,c,.63,10)
    b(w*.85,h*.11,d*.23,w*.08,h*.83,0,'#ba2c34',.004)
    cy(w*.099,h*.33,0,h*.68,0,metal,0,.65,6)
  } else if(item.shape==='press-tee'){
    const center=new T.Vector3(0,d/2,0)
    for(const p of item.ports){
      const mouth=vec(p.at)
      tube(g,center,mouth,p.diameter/1700,c,.90,18)
      collar(g,center,mouth,p.diameter/2000,c)
    }
    return g
  } else if(item.shape==='fitting') {
    const center=new T.Vector3(0,.03,0)
    for(const p of item.ports)tube(g,center,vec(p.at),Math.min(d*.27,p.diameter/1650),c,.62)
  } else if(item.shape==='entry') {
    b(w,h,.02,0,y,-z,c,.008)
    cy(w*.32,d*.8,0,y,.006,metal,Math.PI/2,.63,10)
    cy(w*.21,.003,0,y,z+.003,c,Math.PI/2)
  } else if(item.shape==='electrical'){
    b(w,h,d,0,y,0,'#e3e5e0',.005)
    for(const x of [-.17,.17])cy(w*.06,.002,x*w,y,z+.001,'#34383e',Math.PI/2)
  } else if(item.shape==='mount'){
    b(w,h,d,0,y,0,c,.003)
    if(w>.09) for(let i=1;i<6;i++)cy(h*.095,.002,(i/6-.5)*w,y,z+.001,'#626d78',Math.PI/2)
  } else {
    b(w,h,d,0,y,0,c,.016)
    b(w*.92,h*.79,.013,0,y,z,'#95a3ae',.009)
    for(let i=0;i<7;i++)b(w*.66,h*.033,.015,0,h*(.24+i*.065),z+.005,'#495665',.003)
    b(w*.26,h*.07,.01,-w*.17,h*.83,z+.008,'#253a46',.002)
  }
  for(const p of item.ports.filter(p=>!['entry','electrical'].includes(item.shape)||p.projection!==undefined)) {
    if(p.evidence||p.threadOutside!==undefined||p.bore!==undefined||p.function){terminalGeometry(g,p);continue}
    const a=vec(p.at), dir=new T.Vector3(...p.direction).normalize()
    const b=a.clone().addScaledVector(dir,-Math.max(.009,(p.projection??28)/1000))
    tube(g,a,b,p.diameter/1640,brass,.63,8)
    tube(g,a.clone().addScaledVector(dir,-.006),a.clone().addScaledVector(dir,-.017),p.diameter/1380,metal,.66,6)
    tube(g,a,a.clone().addScaledVector(dir,-.002),p.diameter/2400,'#302d29',.25,12)
  }
  return g
}

let floorTexture:T.CanvasTexture|undefined
let wallTexture:T.CanvasTexture|undefined
function tile(floor:boolean){
  if(typeof document==='undefined')return null
  if(floor&&floorTexture)return floorTexture
  if(!floor&&wallTexture)return wallTexture
  const c=document.createElement('canvas');c.width=256;c.height=256
  const ctx=c.getContext('2d')!, im=ctx.createImageData(256,256)
  for(let y=0;y<256;y++)for(let x=0;x<256;x++){
    const n=(x*1229+y*1093+(x*y*31)%997)%79/79
    const f=(floor?184:230)+(n-.5)*(floor?13:8)+3*Math.sin(x/29+y/23)
    const edge=x<2||y<2||x>254||y>254
    const k=(y*256+x)*4
    im.data.set(edge?(floor?[143,144,138,255]:[201,202,195,255]):[f+4,f+3,f,255],k)
  }
  ctx.putImageData(im,0,0)
  const tex=new T.CanvasTexture(c);tex.colorSpace=T.SRGBColorSpace;tex.wrapS=tex.wrapT=T.RepeatWrapping;tex.anisotropy=8
  if(floor)floorTexture=tex;else wallTexture=tex
  return tex
}
function textureOn(o:T.Mesh|undefined, floor:boolean, w:number,h:number,d?:number) {
  if(!o)return
  const map=tile(floor)
  if(!map)return
  const tex=map.clone()
  tex.repeat.set(w/(floor?.56:.59),h/(floor?.56:.31))
  o.material = new T.MeshStandardMaterial({map:tex,color:floor?'#d6d6d0':'#f4f3ed',roughness:.88,transparent:(o.material as T.Material).transparent,opacity:(o.material as T.Material).opacity})
  o.userData.disposeMaterial=true
  o.material.addEventListener('dispose',()=>tex.dispose())
  void d
}
export type SceneOptions = { renderStyle?:'normal'|'wireframe'|'xray'|'mono'|'isolate'; walls: string; ceiling: boolean; floor?:boolean; presentation?:boolean; perspective?:boolean; only: string; technical:boolean; zones:boolean; systemColors:boolean; shadows:boolean; hiddenWalls:number[]; hiddenUnits?:string[] }
export const defaultOptions:SceneOptions={walls:'auto',ceiling:false,only:'all',technical:false,zones:false,systemColors:false,shadows:true,hiddenWalls:[]}

function floorShape(poly:Point[]) {
  const shape=new T.Shape()
  poly.forEach(([x,z],i)=>i?shape.lineTo(x/1000,-z/1000):shape.moveTo(x/1000,-z/1000));shape.closePath()
  return shape
}
export function roomGeometry(r:Room,opt:SceneOptions,onAsset?:()=>void){
  const g=new T.Group(), poly=outline(r), h=r.height/1000, t=r.thickness/1000
  const shape=floorShape(poly)
  const base=new T.ExtrudeGeometry(shape,{depth:.14,bevelEnabled:false})
  const slab=mesh(g,base,mat('#8c9699'),0,-.155,0);slab.rotateX(-Math.PI/2)
  const floorGeom=new T.ShapeGeometry(shape)
  const floor=mesh(g,floorGeom,new T.MeshStandardMaterial({map:tile(true),color:'#e6e5df',roughness:.94}))
  slab.userData.disposeGeometry=true
  floor.userData.dimensionSurface={kind:'floor'}
  floor.userData.disposeGeometry=true
  floor.userData.disposeMaterial=true
  const uv=floorGeom.attributes.uv
  for(let i=0;i<uv.count;i++)uv.setXY(i,uv.getX(i)/.55,uv.getY(i)/.55)
  floor.rotateX(-Math.PI/2)
  if(opt.floor===false){floor.visible=false;slab.visible=false}
  if(r.plan&&opt.floor!==false) {
    const plan=new T.Mesh(new T.PlaneGeometry(r.plan.width/1000,r.plan.depth/1000),new T.MeshBasicMaterial({transparent:true,opacity:r.plan.opacity,depthWrite:false}))
    plan.rotateX(-Math.PI/2);plan.position.set((r.plan.x+r.plan.width/2)/1000,.003,(r.plan.z+r.plan.depth/2)/1000);g.add(plan)
    plan.userData.disposeGeometry=true
    plan.userData.disposeMaterial=true
    let disposed=false
    plan.material.addEventListener('dispose',()=>{disposed=true;plan.material.map?.dispose()})
    new T.TextureLoader().load(r.plan.data,tex=>{
      if(disposed){tex.dispose();return}
      tex.colorSpace=T.SRGBColorSpace
      plan.material.map=tex
      plan.material.needsUpdate=true
      onAsset?.()
    })
  }
  if(opt.ceiling){
    const geometry=new T.BufferGeometry()
    const vertices=roofMesh(r).flat(2).map(n=>n/1000)
    geometry.setAttribute('position',new T.Float32BufferAttribute(vertices,3))
    geometry.computeVertexNormals()
    const surface=new T.MeshStandardMaterial({color:'#e7e8e2',roughness:.82,transparent:true,opacity:.54,depthWrite:false,side:T.DoubleSide})
    const top=mesh(g,geometry,surface)
    top.userData={ceiling:true,dimensionSurface:{kind:'ceiling'},disposeGeometry:true,disposeMaterial:true}
    top.castShadow=false
  }
  if(opt.only!=='all')return g
  const orientation=Math.sign(poly.reduce((sum,a,i)=>{
    const b=poly[(i+1)%poly.length]
    return sum+a[0]*b[1]-a[1]*b[0]
  },0))||1
  const wall=(a:Point,b:Point,thickness:number,height:number,oi:number,inner=false,bottom=0,fixedTop=false)=>{
    if(height<=0)return
    const dx=(b[0]-a[0])/1000,dz=(b[1]-a[1])/1000,length=Math.hypot(dx,dz)
    if(length<.002)return
    const w=new T.Group();w.rotation.y=-Math.atan2(dz,dx)
    w.position.set(a[0]/1000,0,a[1]/1000);g.add(w)
    if(!inner){
      w.userData.dimensionSurface={kind:'wall',wall:oi}
      if(opt.walls==='auto')w.userData.wallPlane={a,b}
    }
    const tint=opt.walls==='ghost'?.25:1
    const color=mat('#d7d9d3',0,.82,tint)
    const shift=inner?0:-orientation*thickness/2
    const profile:Point[]=fixedTop ? [[0,height],[length,height]]
      : (inner?sectionHeights(r,a,b):wallProfile(r,oi)).map(([s,y])=>[s/1000,y/1000])
    const topAt=(s:number)=>{
      for(let i=1;i<profile.length;i++){
        const [x0,h0]=profile[i-1],[x1,h1]=profile[i]
        if(s<=x1)return Math.min(height,h0+(h1-h0)*(s-x0)/(x1-x0))
      }
      return Math.min(height,profile.at(-1)![1])
    }
    const holes=r.openings.filter(o=>o.wall===oi).map(o=>({...o,l:Math.max(0,o.offset/1000),right:Math.min(length,(o.offset+o.width)/1000),bottom:Math.max(0,o.sill/1000),top:Math.min(height,(o.sill+o.height)/1000)})).filter(o=>o.right>o.l&&o.top>o.bottom)
    const xs=[...new Set([0,length,...profile.map(q=>q[0]),...holes.flatMap(o=>[o.l,o.right])])].sort((a,b)=>a-b)
    const segment=(left:number,right:number,bottom:number,top:number)=>{
      const l=Math.min(top,topAt(left)),r=Math.min(top,topAt(right))
      if(Math.max(l,r)<=bottom || right-left<.0001)return
      if(Math.abs(l-r)<.00001){
        const o=box(w,right-left,l-bottom,thickness,(left+right)/2,(bottom+l)/2,shift,color)
        textureOn(o,false,right-left,l-bottom)
        return
      }
      const crossing=left+(right-left)*(bottom-l)/(r-l)
      const x0=l<bottom?crossing:left,x1=r<bottom?crossing:right
      const shape=new T.Shape()
      shape.moveTo(x0,bottom)
      shape.lineTo(x1,bottom)
      if(r>bottom)shape.lineTo(x1,r)
      if(l>bottom)shape.lineTo(x0,l)
      shape.closePath()
      const piece=mesh(w,new T.ExtrudeGeometry(shape,{depth:thickness,bevelEnabled:false}),color,0,0,shift-thickness/2)
      piece.userData.disposeGeometry=true
      textureOn(piece,false,1,1)
    }
    for(let i=1;i<xs.length;i++){
      const mid=(xs[i]+xs[i-1])/2
      const gaps=holes.filter(o=>mid>o.l&&mid<o.right).sort((a,b)=>a.bottom-b.bottom)
      let y=bottom
      for(const hole of gaps){segment(xs[i-1],xs[i],y,hole.bottom);y=Math.max(y,hole.top)}
      segment(xs[i-1],xs[i],y,height)
    }
    for(const o of holes){
      if(o.type==='Проходка')continue
      const W=o.right-o.l,H=o.top-o.bottom,mid=(o.l+o.right)/2,ym=(o.bottom+o.top)/2
      for(const x of [o.l+.022,o.right-.022])box(w,.043,H,thickness*.84,x,ym,shift,'#d4d9d8')
      if(o.type==='Дверь'){
        if(height>.5){
          box(w,W,.043,thickness*.88,mid,o.top-.022,shift,'#d6dad9')
          const inward=(o.swing??'').startsWith('Внутрь')
          const right=(o.swing??'').endsWith('вправо')
          const leaf=new T.Group();leaf.position.set(right?o.right-.045:o.l+.045,ym,shift)
          leaf.rotation.y=(right?-1:1)*(inward?-1:1)*orientation*Math.PI/3;w.add(leaf)
          box(leaf,W-.08,H-.05,.036,(right?-1:1)*(W-.08)/2,0,0,'#a9a39a')
          box(leaf,.11,.02,.057,(right?-1:1)*(W-.15),-.14,.018,'#60696c',.004)
        }
      } else if(o.type==='Окно'){
        for(const y of [o.bottom+.021,o.top-.021])box(w,W,.043,thickness*.82,mid,y,shift,'#e1e3df')
        box(w,.047,H,.054,mid,ym,shift,'#e5e7e4')
        box(w,W-.087,H-.086,.021,mid,ym,shift,mat('#a2bac8',.08,.15,.53))
        box(w,W+.088,.034,thickness+.083,mid,o.bottom+.012,shift+.034,'#e4e5df')
      } else {
        box(w,W,H,.021,mid,ym,shift,'#737e82')
        for(let y=o.bottom+.037;y<o.top;y+=.04)box(w,W-.025,.012,.035,mid,y,shift+.028,'#c4cdcf')
      }
    }
    if(height>.45&&opt.walls!=='ghost'&&!fixedTop){
      for(let i=1;i<profile.length;i++){
        const x=profile[i-1][0],x2=profile[i][0],y=topAt(x),y2=topAt(x2)
        const cap=box(w,Math.hypot(x2-x,y2-y),.021,thickness+.007,(x+x2)/2,(y+y2)/2+.006,shift,'#c4c9c6')
        if(cap)cap.rotation.z=Math.atan2(y2-y,x2-x)
      }
    }
  }
  if(opt.walls!=='none')poly.forEach((a,i)=>{
    if(!opt.hiddenWalls.includes(i))wall(a,poly[(i+1)%poly.length],t,opt.walls==='cut'&&[1,2].includes(i)? Math.min(h,.18):h,i)
  })
  for(const k of r.partitions){
    const bottom=(k.bottom??0)/1000
    const height=k.height===undefined?h:bottom+k.height/1000
    const cut=opt.walls==='cut'&&!k.kind
    if(opt.walls!=='none'||k.kind==='step')wall(k.from,k.to,k.thickness/1000,cut?Math.min(height,1.2):height,-1,true,bottom,k.height!==undefined)
  }
  return g
}
const staticModels=new Map<string,T.Group>()
function sharedModel(item:Item,onAsset?:()=>void){
  if(item.asset)return makeModel(item,onAsset)
  const key=JSON.stringify([item.id,item.shape,item.size,item.color,item.ports,item.material,item.config])
  const cached=staticModels.get(key)
  if(cached)return cached.clone(true)
  const model=makeModel(item,onAsset)
  model.updateMatrixWorld(true)
  const batches=new Map<T.Material,T.Mesh[]>()
  for(const child of model.children){
    if(child instanceof T.Mesh&&child.material instanceof T.MeshStandardMaterial){
      const list=batches.get(child.material)??[]
      list.push(child);batches.set(child.material,list)
    }
  }
  for(const [m,list] of batches)if(list.length>1){
    const batch=list.map(o=>(o.geometry.index?o.geometry.toNonIndexed():o.geometry.clone()).applyMatrix4(o.matrixWorld))
    const geom=mergeGeometries(batch)
    batch.forEach(o=>o.dispose())
    if(geom){model.remove(...list);mesh(model,geom,m)}
  }
  if(staticModels.size>100)staticModels.delete(staticModels.keys().next().value!)
  staticModels.set(key,model)
  return model.clone(true)
}
export function unitGeometry(u:Unit,options:SceneOptions,onAsset?:()=>void){
  const item=u.item.sku==='ML66831.36WIMRU'&&options.technical&&u.item.config?
    {...u.item,config:{...u.item.config,insulation:false}}:u.item
  const g=sharedModel(item,onAsset)
  g.position.copy(vec(u.at));g.quaternion.set(...unitOrientation(u));g.userData.id=u.id
  if(options.zones && u.item.clearance) {
    const [w,,d]=u.item.size.map(n=>n/1000),c=u.item.clearance/1000
    box(g,w,Math.min(u.item.size[1]/1000,.65),c,0,Math.min(u.item.size[1]/2000,.325),d/2+c/2,mat('#3098ea',0,.7,.12))
  }
  if(options.zones)for(const zone of u.item.zones??[]){
    const dims=vec(zone.size),at=vec(zone.at)
    const o=box(g,dims.x,dims.y,dims.z,at.x,at.y+dims.y/2,at.z,mat(zone.kind==='tool'?'#ed9c27':'#419bd4',0,.7,.18))
    if(o){o.castShadow=false;o.receiveShadow=false}
  }
  return g
}
function collar(g:T.Object3D,from:T.Vector3,mouth:T.Vector3,r:number,steel:string,isThread=false){
  const travel=mouth.clone().sub(from)
  const len=travel.length()
  if(len<.0001)return
  const face=travel.clone().normalize()
  const depth=Math.min(len,r*1.12)
  tube(g,mouth.clone().addScaledVector(face,-depth),mouth,r*1.19,steel,.9,18)
  const groove=mouth.clone().addScaledVector(face,-depth*.30)
  tube(g,groove,groove.clone().addScaledVector(face,-Math.min(.0016,depth*.25)),r*1.205,'#78868e',.9,18)
  if(isThread)tube(g,from,mouth.clone().addScaledVector(face,-depth),r*1.30,'#9da7ae',.88,6)
}
function cone(g:T.Object3D,a:T.Vector3,b:T.Vector3,r1:number,r2:number,color:string){
  const len=a.distanceTo(b)
  if(!len)return
  const o=mesh(g,geo(['cone',r1,r2].join(),()=>new T.CylinderGeometry(r2,r1,1,18)),mat(color,.9,.28))
  o.position.copy(a).lerp(b,.5);o.scale.y=len
  o.quaternion.setFromUnitVectors(up,b.clone().sub(a).normalize())
}
class ElbowArc extends T.Curve<T.Vector3> {
  constructor(private center:T.Vector3,private radius:T.Vector3,private axis:T.Vector3,private phi:number){super()}
  getPoint(t:number,target=new T.Vector3()){return target.copy(this.radius).applyAxisAngle(this.axis,this.phi*t).add(this.center)}
}
function inlineGeometry(group:T.Group,f:Fitting,steel:string){
  const part=f.component!,item=part.item
  const [a,b,branch]=f.mouths,center=vec(f.at)
  const axis=new T.Vector3(...b.direction).normalize()
  const local=sharedModel(item),ports=item.ports
  if(f.kind==='tap'&&branch){
    tube(group,vec(a.at),vec(b.at),a.diameter/1640,steel,.90,18)
    tube(group,center,vec(branch.at),branch.diameter/1550,steel,.90,16)
    for(const m of f.mouths)collar(group,center,vec(m.at),m.diameter/2000,steel)
    const pin=ports[0],at=pin?vec(pin.at):new T.Vector3()
    const dir=pin?new T.Vector3(...pin.direction).normalize():new T.Vector3(0,-1,0)
    const outward=vec(branch.at).sub(center).normalize()
    if(dir.lengthSq())local.quaternion.setFromUnitVectors(dir,outward.clone().negate())
    local.position.copy(vec(branch.at)).sub(at.applyQuaternion(local.quaternion))
    group.add(local)
    return
  }
  const [left,right]=ports
  if(left&&right){
    const l=vec(left.at),r=vec(right.at),native=r.clone().sub(l),target=part.reversed?axis.clone().negate():axis
    const s=Math.max(.005,vec(a.at).distanceTo(vec(b.at))-Math.max(a.diameter,b.diameter)/1400)
    if(native.lengthSq()>1e-7){
      if(Math.abs(native.x)>.999*native.length())local.scale.x=s/native.length()
      local.quaternion.setFromUnitVectors(native.normalize(),target)
      local.quaternion.premultiply(new T.Quaternion().setFromAxisAngle(axis,(part.spin??0)*Math.PI/180))
      local.position.copy(center).sub(l.lerp(r,.5).multiply(local.scale).applyQuaternion(local.quaternion))
    }else local.position.copy(center)
  }else local.position.copy(center).add(new T.Vector3(0,-item.size[1]/2000,0))
  group.add(local)
  for(const m of [a,b]){
    const mouth=vec(m.at), start=mouth.clone().addScaledVector(new T.Vector3(...m.direction),-m.diameter/1120)
    tube(group,start,mouth,m.diameter/1750,steel,.9,16)
    collar(group,start,mouth,m.diameter/2000,steel,true)
  }
}
export function fittingGeometry(f:Fitting,steel:string){
  const g=new T.Group()
  g.userData={part:f.id}
  const [a,b,c]=f.mouths,center=vec(f.at)
  if(!a)return g
  if(f.component){inlineGeometry(g,f,steel);return g}
  if(f.kind.startsWith('elbow')||f.kind==='angle'){
    if(!b)return g
    const A=vec(a.at),B=vec(b.at),core=elbowCore(f)
    if(!core)return g
    const t1=vec(core.A),t2=vec(core.B)
    const arc=new ElbowArc(vec(core.center),vec(core.radial),new T.Vector3(...core.axis),core.phi)
    const geom=new T.TubeGeometry(arc,10,a.diameter/1830,14,false)
    const o=mesh(g,geom,mat(steel,.9,.28));o.userData.disposeGeometry=true
    tube(g,t1,A,a.diameter/1830,steel,.9,16);tube(g,t2,B,b.diameter/1830,steel,.9,16)
    collar(g,t1,A,a.diameter/2000,steel);collar(g,t2,B,b.diameter/2000,steel)
  }else if(f.kind==='tee'&&b&&c){
    tube(g,vec(a.at),vec(b.at),a.diameter/1700,steel,.90,18)
    tube(g,center,vec(c.at),c.diameter/1680,steel,.90,18)
    for(const m of f.mouths)collar(g,center,vec(m.at),m.diameter/2000,steel)
  }else if(f.kind==='reducer'&&b){
    const A=vec(a.at),B=vec(b.at)
    const innerA=A.clone().lerp(center,.56),innerB=B.clone().lerp(center,.56)
    tube(g,A,innerA,a.diameter/1850,steel,.90,18);tube(g,B,innerB,b.diameter/1850,steel,.90,18)
    cone(g,innerA,innerB,a.diameter/1850,b.diameter/1850,steel)
    collar(g,innerA,A,a.diameter/2000,steel);collar(g,innerB,B,b.diameter/2000,steel)
  }else{
    const pre=f.kind==='thread'||f.kind==='union'||f.kind==='reducer'
    const cap=f.kind==='cap',start=b?vec(b.at):center,end=vec(a.at)
    tube(g,start,end,a.diameter/(cap?1560:1690),steel,.88,cap?18:pre?12:16)
    if(pre)tube(g,start,start.clone().lerp(end,.57),a.diameter/1550,'#9da7ae',.88,6)
    for(const m of f.mouths)collar(g,center,vec(m.at),m.diameter/2000,steel,pre)
  }
  return g
}
export function disposeGenerated(o:T.Object3D){
  o.traverse(n=>{
    if(n.userData.assetReady)n.userData.disposed=true
    if((n instanceof T.Mesh||n instanceof T.Line)&&n.userData.disposeGeometry)n.geometry.dispose()
    if((n instanceof T.Mesh||n instanceof T.Line)&&n.userData.disposeMaterial)(n.material as T.Material).dispose()
  })
}
export function renderPipe(project:Project,p:Project['pipes'][number],opt:SceneOptions,network?:Network){
  const plan=(network??planNetwork(project)).routes.get(p.id)
  const group=new T.Group();group.userData={id:p.id}
  if(!plan)return group
  const color=opt.systemColors?project.layers.find(l=>l.id===p.layer)?.color??p.color:(p.smart&&p.color==='#bac4ca'?'#c3cdd3':p.color)
  if(p.sketch){
    for(const span of plan.spans){
      const shape=tube(group,vec(span.a),vec(span.b),.009,sketchPipeColor,.82,8)
      if(shape){shape.userData.segment=span.segment;shape.castShadow=false;shape.receiveShadow=false}
    }
    return group
  }
  const steel=opt.systemColors?color:'#c4ccd1'
  for(const span of plan.spans){
    const a=vec(span.a),b=vec(span.b),r=span.diameter/2000
    const line=tube(group,a,b,r+p.insulation/1000,p.insulation?'#43505c':color,opt.systemColors?.29:.92,16)
    if(line)line.userData.segment=span.segment
  }
  for(const f of plan.fittings)group.add(fittingGeometry(f,steel))
  return group
}
export function mountGeometry(p:Project,network:Network){
  const group=new T.Group()
  for(const mount of placedMounts(p,network)){
    const holder=new T.Group(),r=mount.diameter/2000
    const circle=ring(holder,r+.005,.0037,0,0,0,'#84959f')
    holder.quaternion.setFromUnitVectors(new T.Vector3(0,0,1),new T.Vector3(...mount.direction))
    holder.position.copy(vec(mount.at));group.add(holder)
    box(holder,r*1.1,.026,.025,0,r+.012,0,'#8898a3',.004)
    circle.castShadow=false
  }
  for(const hole of p.penetrations??[]){
    const pos=vec(hole.at),o=ring(group,hole.diameter/2000,.005,pos.x,pos.y,pos.z,'#b28058')
    o.quaternion.setFromUnitVectors(new T.Vector3(0,0,1),new T.Vector3(...hole.direction).normalize())
  }
  return group
}
export function renderDraft(p:Project,pipe:Project['pipes'][number],network:Network,collision=false){
  const group=renderPipe(p,{...pipe,color:collision?'#e45144':'#6b90ff'},{...defaultOptions,shadows:false,systemColors:false},network)
  group.traverse(o=>{o.castShadow=false;o.receiveShadow=false})
  const start=pipe.points.at(-1)
  if(start){
    const loc=vec(start),mark=sphere(group,.021,loc.x,loc.y,loc.z,'#4676ef')
    mark.castShadow=false
  }
  return group
}
export function portMarkers(u:Unit) {
  return u.item.ports.map((p,i)=>{
    const g=new T.Group();g.position.copy(vec(portAt(u,p)));g.userData={anchor:anchorFor(u,i)}
    const o=sphere(g,.048,0,0,0,'#2876ee')
    o.material=new T.MeshBasicMaterial({color:'#2580fc',depthTest:false})
    o.userData.disposeMaterial=true
    o.renderOrder=50; o.castShadow=false
    return g
  })
}
