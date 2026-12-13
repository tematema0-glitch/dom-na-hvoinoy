import type { Vec } from './model'

export type CadCamera = {
  view: string
  wall: number
  perspective: boolean
  position: Vec
  target: Vec
  zoom: number
  span: number
}

const key = (id: string) => 'boiler.room.camera.v1.' + id

function vector(value: unknown): value is Vec {
  return Array.isArray(value) && value.length === 3 && value.every(n => Number.isFinite(n) && Math.abs(n) < 1000)
}

export function getCadCamera(id: string): CadCamera | null {
  try {
    const value = JSON.parse(localStorage.getItem(key(id)) || 'null')
    if (!value || !vector(value.position) || !vector(value.target)) return null
    if (!Number.isFinite(value.span) || value.span <= 0 || !Number.isFinite(value.zoom) || value.zoom <= 0) return null
    return value
  } catch {
    return null
  }
}

export function setCadCamera(id: string, value: CadCamera | null) {
  try {
    const previous=localStorage.getItem(key(id)),next=value?JSON.stringify(value):null
    if(previous===next)return
    if (next) localStorage.setItem(key(id), next)
    else localStorage.removeItem(key(id))
    if(typeof window!=='undefined')window.dispatchEvent(new Event('boiler-room-camera'))
  } catch {
    // An unavailable browser preference store must never block modelling.
  }
}
