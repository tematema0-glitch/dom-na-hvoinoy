import { validHeat, type HeatSettings } from './house'
import { balanceScopes, type BalanceOptions } from './floorBalance'
import type { FloorProfile } from './floorEngine'

type PreferenceKeys='material'|'diameter'|'tubeWall'|'step'|'radius'|'outer'|'inner'|'spool'|'reserve'|'target'|
  'product'|'bendMethod'|'pattern'|'pitch'|'minStep'|'maxStep'|'shortLoop'|'shortPolicy'
export type InstallerProfile={
  id:string;name:string;heat:Pick<HeatSettings,PreferenceKeys>;steps:number[];
  balance:BalanceOptions;priority:FloorProfile;
}
const keys:PreferenceKeys[]=['material','diameter','tubeWall','step','radius','outer','inner','spool','reserve','target','product',
  'bendMethod','pattern','pitch','minStep','maxStep','shortLoop','shortPolicy']

export function makeInstallerProfile(id:string,name:string,s:HeatSettings,steps:number[],balance:BalanceOptions,priority:FloorProfile):InstallerProfile{
  const heat=Object.fromEntries(keys.filter(k=>s[k]!==undefined).map(k=>[k,s[k]])) as InstallerProfile['heat']
  return {id,name,heat,steps:[...new Set(steps)].filter(n=>n>=20&&n<=2000).slice(0,16),balance:{...balance},priority}
}

export function readInstallerProfiles(input:unknown,base:HeatSettings):InstallerProfile[]{
  if(!Array.isArray(input))return []
  const result=new Map<string,InstallerProfile>()
  for(const profile of input.slice(0,100)){
    if(!profile||typeof profile.id!=='string'||profile.id.length>100||typeof profile.name!=='string'||!profile.name.trim()||
      !profile.heat||typeof profile.heat!=='object'||!Array.isArray(profile.steps)||!profile.balance)continue
    const merged={...base,...profile.heat},balance=profile.balance as BalanceOptions
    if(!validHeat(merged)||!Object.hasOwn(balanceScopes,balance.scope)||!Number.isFinite(balance.tolerance)||balance.tolerance<=0||
      (balance.target!==undefined&&(!Number.isFinite(balance.target)||balance.target<=0))||
      !['balanced','few','even','material','mount','coil'].includes(profile.priority))continue
    const safe=makeInstallerProfile(profile.id,profile.name.trim().slice(0,100),merged,profile.steps.filter(Number.isFinite),balance,profile.priority)
    result.set(safe.id,safe)
  }
  return [...result.values()]
}
