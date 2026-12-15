import { type Project,type Unit,type Vec,unitBounds,inRoom,pName } from './model'
import { cadWalls } from './cadPlacement'
import { moveEquipment } from './routeEdits'
import { syncParallelRoutes } from './parallelLinks'

export function axisLockConflict(next:Project,previous:Project){
  const locked=new Map(previous.units.filter(u=>u.axisLocks?.some(Boolean)).map(u=>[u.id,u]))
  for(const u of next.units){
    const before=locked.get(u.id)
    if(!before)continue
    const axis=before.axisLocks!.findIndex((lock,i)=>lock&&Math.abs(u.at[i]-before.at[i])>1e-6)
    if(axis!==-1)return 'У «'+pName(before)+'» заблокирована координата '+'XYZ'[axis]+'. Снимите фиксацию или выберите другое направление.'
  }
}

export function applyConstraints(p:Project,previous?:Project){
  const axisConflict=previous&&axisLockConflict(p,previous)
  if(axisConflict)return axisConflict
  const walls=cadWalls(p.room)
  for(const u of p.units){
    const before=previous?.units.find(q=>q.id===u.id)
    // Constraints act on explicit placement or a changed lock, never on model or port edits.
    if(previous&&before&&u.at.every((n,i)=>n===before.at[i])&&u.wallLock?.wall===before.wallLock?.wall&&u.wallLock?.gap===before.wallLock?.gap)continue
    const lock=u.wallLock
    if(!lock)continue
    const wall=walls[lock.wall]
    if(!wall){
      if(previous)continue
      return 'Стена привязки удалена. Снимите фиксацию в свойствах оборудования.'
    }
    if(previous){
      if(before&&Math.abs((u.at[0]-before.at[0])*wall.inward[0]+(u.at[2]-before.at[2])*wall.inward[2])>.001)
        return 'Отступ от стены '+(lock.wall+1)+' зафиксирован у '+u.item.name+'. Снимите фиксацию для перемещения по нормали.'
      continue
    }
    const gap=Math.min(...unitBounds(u).corners.map(c=>wall.inward[0]*(c[0]-wall.a[0])+wall.inward[2]*(c[2]-wall.a[2])))
    if(Math.abs(gap-lock.gap)<.02)continue
    const at=u.at.map((v,i)=>v+(lock.gap-gap)*wall.inward[i]) as Vec
    const lockedAxis=u.axisLocks?.some((lock,i)=>lock&&Math.abs(at[i]-u.at[i])>1e-6)
    const lockedPipe=p.pipes.some(l=>(l.start?.unit===u.id||l.end?.unit===u.id)&&p.layers.some(k=>k.id===l.layer&&k.locked))
    if(u.locked||u.groupId||lockedAxis||lockedPipe||unitBounds({...u,at}).corners.some(v=>!inRoom(p.room,v[0],v[2])))
      return 'Конфликт фиксации у стены '+(lock.wall+1)+' · '+u.item.name+'. Снимите блокировку, группировку или привязку.'
    const moved=moveEquipment(p,[u.id],{id:u.id,at,angle:u.angle},false)
    p.units=moved.units;p.pipes=moved.pipes
  }
  syncParallelRoutes(p,previous)
}

export function selectionFor(p:Project,id:string,selected:string[]){
  const ids=new Set(selected.includes(id)?selected:[id])
  const groups=new Set(p.units.filter(u=>ids.has(u.id)&&u.groupId).map(u=>u.groupId))
  return p.units.filter(u=>ids.has(u.id)||u.groupId&&groups.has(u.groupId))
}

export function positionRow(p:Project,units:Unit[],base:Unit,method:string,axis:0|2,gap:number){
  const sorted=units.slice().sort((a,b)=>a.at[axis]-b.at[axis])
  const spans=sorted.map(u=>{const b=unitBounds(u);return b.hi[axis]-b.lo[axis]})
  const low=unitBounds(sorted[0]).lo[axis],high=unitBounds(sorted.at(-1)!).hi[axis]
  const free=high-low-spans.reduce((s,v)=>s+v,0)
  const step=method==='equal'?free/(sorted.length-1):gap
  let edge=method==='symmetric'?((axis===0?p.room.width:p.room.depth)-spans.reduce((s,v)=>s+v,0)-step*(units.length-1))/2:low
  let out=p
  for(const [i,u] of sorted.entries()){
    const at=[...u.at] as Vec
    if(method==='center')at[axis]=base.at[axis]
    else if(method==='top')at[1]=base.at[1]+base.item.size[1]-u.item.size[1]
    else if(method==='bottom')at[1]=base.at[1]
    else {at[axis]=edge+spans[i]/2;edge+=spans[i]+step}
    if(at.some((v,j)=>v!==u.at[j]))out=moveEquipment(out,[u.id],{id:u.id,at,angle:u.angle},false)
  }
  return out
}
