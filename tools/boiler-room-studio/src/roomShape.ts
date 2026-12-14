import { ShapeUtils, Vector2 } from 'three'
import { type Partition, type Point, type Room, type Vec, inRoom, lerp, outline } from './model'
import { box2, cross2, dist2, distanceToLine, edges, inside, validPolygon } from './house'

/** In a profile, each station is [fraction along the slope axis, height in mm]. */
export type Roof =
  | { kind: 'vertices'; heights: number[] }
  | { kind: 'profile'; angle: number; stations: Point[] }

type Face = [Vec, Vec, Vec]
const horizontal = (v: Vec): Point => [v[0], v[2]]
const mix = (a: Point, b: Point, t: number): Point => [a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t]
const epsilon = 1e-7

export function validRoof(roof?: Roof) {
  if (!roof) return true
  const heightOK = (n: number) => Number.isFinite(n) && n > 0 && n <= 100000
  if (roof.kind === 'vertices') {
    return Array.isArray(roof.heights) && roof.heights.length >= 3 && roof.heights.length <= 256 && roof.heights.every(heightOK)
  }
  if (roof.kind !== 'profile' || !Number.isFinite(roof.angle) || !Array.isArray(roof.stations)) return false
  const s = roof.stations
  return s.length >= 2 && s.length <= 32 && s[0]?.[0] === 0 && s.at(-1)?.[0] === 1 &&
    s.every((p,i) => Array.isArray(p) && Number.isFinite(p[0]) && heightOK(p[1]) && (i === 0 || p[0] > s[i-1][0]))
}

export function maximumHeight(roof: Roof) {
  return Math.max(...(roof.kind === 'vertices' ? roof.heights : roof.stations.map(p=>p[1])))
}

/** Re-evaluate the distance axis when the footprint is stretched or rotated. */
export function profileAxis(poly: Point[], degrees: number) {
  const angle = degrees*Math.PI/180
  const dx = Math.cos(angle), dz = Math.sin(angle)
  const project = ([x,z]:Point) => x*dx+z*dz
  const distances = poly.map(project)
  const origin = Math.min(...distances)
  const span = Math.max(epsilon,Math.max(...distances)-origin)
  return { span, fraction:(p:Point) => (project(p)-origin)/span }
}

/** Clip a convex polygon by a half plane, keeping boundary vertices only once. */
function clip(points: Point[], signedDistance: (p:Point)=>number): Point[] {
  const result: Point[] = []
  for (const [a,b] of edges(points)) {
    const da = signedDistance(a), db = signedDistance(b)
    if (da >= -epsilon) result.push(a)
    if ((da < -epsilon && db > epsilon) || (da > epsilon && db < -epsilon)) result.push(mix(a,b,da/(da-db)))
  }
  return result
}

function slopeHeight(stations: Point[], fraction: number) {
  for (let i=1;i<stations.length;i++) {
    const a=stations[i-1], b=stations[i]
    if (fraction<=b[0]) return a[1]+(b[1]-a[1])*(Math.max(a[0],fraction)-a[0])/(b[0]-a[0])
  }
  return stations.at(-1)![1]
}

// Validation can query the same roof for hundreds of fittings in a single frame.
// Check the numeric input as well as identity because drafts may be edited in place.
const surfaces=new WeakMap<Room,{signature:string,faces:Face[]}>()
/** Shared read-only surface for Three.js, clearance checks and elevations. */
export function roofMesh(room: Room): Face[] {
  const signature=JSON.stringify([room.width,room.depth,room.height,room.outline,room.roof])
  const cached=surfaces.get(room)
  if (cached?.signature===signature) return cached.faces
  const faces=triangulateRoof(room)
  surfaces.set(room,{signature,faces})
  return faces
}

function triangulateRoof(room: Room): Face[] {
  const poly = outline(room)
  const triangles = ShapeUtils.triangulateShape(poly.map(([x,z])=>new Vector2(x,z)),[])
  const roof = validRoof(room.roof) ? room.roof : undefined
  if (!roof || roof.kind === 'vertices') {
    return triangles.map(face => face.map(i => [poly[i][0],roof?.heights[i] ?? room.height,poly[i][1]]) as Face)
  }

  // Splitting each base triangle keeps both sides of every ridge even in a concave room.
  const {fraction} = profileAxis(poly,roof.angle)
  const surface: Face[] = []
  const vertex = (p:Point):Vec => [p[0],slopeHeight(roof.stations,fraction(p)),p[1]]
  for (const face of triangles) {
    const triangle = face.map(i=>poly[i])
    for (let i=1;i<roof.stations.length;i++) {
      const strip = clip(clip(triangle,p=>fraction(p)-roof.stations[i-1][0]),p=>roof.stations[i][0]-fraction(p))
      for (let j=2;j<strip.length;j++) {
        if (Math.abs(cross2(strip[0],strip[j-1],strip[j]))>epsilon)
          surface.push([vertex(strip[0]),vertex(strip[j-1]),vertex(strip[j])])
      }
    }
  }
  return surface
}

function faceHeight(face: Face, q: Point) {
  const [a,b,c] = face.map(horizontal)
  const denom = cross2(a,b,c)
  const u = cross2(q,b,c)/denom, v = cross2(a,q,c)/denom
  return face[0][1]*u + face[1][1]*v + face[2][1]*(1-u-v)
}

export function ceilingAt(room:Room,x:number,z:number) {
  const roof=room.roof
  if (!roof || !validRoof(roof)) return room.height
  const poly=outline(room)
  if (roof.kind==='profile') return slopeHeight(roof.stations,profileAxis(poly,roof.angle).fraction([x,z]))
  const face=roofMesh(room).find(f=>inside([x,z],f.map(horizontal)))
  return face ? faceHeight(face,[x,z]) : room.height
}

export function wallProfile(room:Room,index:number):Point[] {
  const poly=outline(room), a=poly[index], b=poly[(index+1)%poly.length]
  if (!a || !b) return []
  const len=dist2(a,b)
  const roof=room.roof
  if (!roof || !validRoof(roof)) return [[0,room.height],[len,room.height]]
  if (roof.kind==='vertices') return [[0,roof.heights[index]??room.height],[len,roof.heights[(index+1)%poly.length]??room.height]]
  const {fraction}=profileAxis(poly,roof.angle)
  const first=fraction(a),last=fraction(b)
  const result:Point[]=[[0,slopeHeight(roof.stations,first)],[len,slopeHeight(roof.stations,last)]]
  if (Math.abs(first-last)>epsilon) {
    for (const [u,h] of roof.stations) {
      const t=(u-first)/(last-first)
      if (t>epsilon && t<1-epsilon) result.push([len*t,h])
    }
  }
  return result.sort((a,b)=>a[0]-b[0])
}

export function lowestCeiling(room:Room, corners:Vec[]) {
  if (!room.roof || !corners.length) return room.height
  if (corners.length===1) return ceilingAt(room,...horizontal(corners[0]))
  if (corners.length===2) return Math.min(...sectionHeights(room,horizontal(corners[0]),horizontal(corners[1])).map(s=>s[1]))
  const footprint=corners.map(horizontal)
  const orientation=Math.sign(cross2(footprint[0],footprint[1],footprint[2]))
  let low=Infinity
  for (const face of roofMesh(room)) {
    let patch=face.map(horizontal)
    for (const [a,b] of edges(footprint)) patch=clip(patch,q=>orientation*cross2(a,b,q))
    for (const q of patch) low=Math.min(low,faceHeight(face,q))
  }
  return Number.isFinite(low)?low:room.height
}

function crossing(a: Point, b: Point, c: Point, d: Point) {
  const da=cross2(c,d,a), db=cross2(c,d,b)
  if (Math.abs(da-db)<epsilon) return
  const t=da/(da-db)
  if (t>0 && t<1 && distanceToLine(mix(a,b,t),c,d)<.001) return t
}

/** Resolve every crossed triangle and wall boundary instead of testing a fixed number of samples. */
export function pipeOutsideShell(room:Room, a:Vec, b:Vec, radius:number, allowed:(point: Vec)=>boolean|undefined) {
  const start=horizontal(a),end=horizontal(b)
  const positions=new Set([0,1])
  const perimeter=edges(outline(room))
  for (const [c,d] of perimeter) {
    const t=crossing(start,end,c,d)
    if (t!==undefined) positions.add(t)
    // The nearest point to a re-entrant corner may lie between two samples.
    const lengthSq=dist2(start,end)**2
    if (lengthSq>epsilon) {
      const k=((c[0]-start[0])*(end[0]-start[0])+(c[1]-start[1])*(end[1]-start[1]))/lengthSq
      if (k>0 && k<1) positions.add(k)
    }
  }
  // Only an explicit pipe opening exempts this wall. Sample both sides of
  // its shrunken clearance envelope to detect oblique cuts through the jamb.
  const sleeves=room.openings.filter(o=>o.type==='Проходка' && perimeter[o.wall]).map(o=>{
    const [c,d]=perimeter[o.wall],len=dist2(c,d)
    const project=(v:Vec)=> ((v[0]-c[0])*(d[0]-c[0])+(v[2]-c[1])*(d[1]-c[1]))/len
    const normal=(v:Vec)=>cross2(c,d,horizontal(v))/len
    const cuts=(start:number,end:number,limits:number[])=>{
      if(Math.abs(end-start)<epsilon)return
      for(const bound of limits){
        const t=(bound-start)/(end-start)
        if(t>0&&t<1)positions.add(t)
      }
    }
    const left=o.offset+radius, right=o.offset+o.width-radius
    const low=o.sill+radius, high=o.sill+o.height-radius
    cuts(project(a),project(b),[left,right])
    cuts(a[1],b[1],[low,high])
    cuts(normal(a),normal(b),[-room.thickness,-radius,radius,room.thickness])
    return {wall:o.wall,fits:(v:Vec)=>Math.abs(normal(v))<=room.thickness+epsilon &&
      project(v)>=left-epsilon && project(v)<=right+epsilon && v[1]>=low-epsilon && v[1]<=high+epsilon}
  })
  const faces=room.roof?roofMesh(room):[]
  for (const face of faces) {
    for (const [c,d] of edges(face.map(horizontal))) {
      const t=crossing(start,end,c,d)
      if (t!==undefined) positions.add(t)
    }
  }
  const cuts=[...positions].sort((a,b)=>a-b)
  for (let i=1;i<cuts.length;i++) positions.add((cuts[i-1]+cuts[i])/2)
  for (const t of positions) {
    const q=lerp(a,b,t)
    if (allowed(q)) continue
    const plan=horizontal(q)
    if (q[1]<radius-1 || !inRoom(room,...plan)&&!sleeves.some(s=>s.fits(q))) return true
    if (perimeter.some(([c,d],i)=>distanceToLine(plan,c,d)<radius-1 && !sleeves.some(s=>s.wall===i&&s.fits(q)))) return true
    if (!faces.length && q[1]+radius>room.height+1) return true
    for (const face of faces) {
      if (!inside(plan,face.map(horizontal))) continue
      const y=faceHeight(face,plan)
      const dx=faceHeight(face,[plan[0]+1,plan[1]])-y
      const dz=faceHeight(face,[plan[0],plan[1]+1])-y
      if (q[1]+radius*Math.hypot(1,dx,dz)>y+1) return true
    }
  }
  return false
}

/** Height at every change in slope, including the interior edges of the vertex triangulation. */
export function sectionHeights(room: Room, from: Point, to: Point): Point[] {
  const len=dist2(from,to)
  if (!room.roof) return [[0,room.height],[len,room.height]]
  const cuts=[0,1]
  for (const face of roofMesh(room)) {
    for (const [a,b] of edges(face.map(horizontal))) {
      const t=crossing(from,to,a,b)
      if (t!==undefined && !cuts.some(c=>Math.abs(t-c)<epsilon)) cuts.push(t)
    }
  }
  return cuts.sort((a,b)=>a-b).map(t=>[t*len,ceilingAt(room,...mix(from,to,t))])
}

export function openingError(room: Room) {
  const poly=outline(room)
  for (const [i,o] of room.openings.entries()) {
    const a=poly[o.wall],b=poly[(o.wall+1)%poly.length]
    const label=o.type+' '+(i+1)
    if (!a || !b) return label+' · выберите существующую стену.'
    const length=dist2(a,b)
    if (o.offset<0 || o.width<=0 || o.offset+o.width>length+.01) return label+' · уменьшите ширину или отступ от угла.'
    const from=mix(a,b,o.offset/length),to=mix(a,b,(o.offset+o.width)/length)
    const clearance=Math.min(...sectionHeights(room,from,to).map(p=>p[1]))
    if (o.sill<0 || o.height<=0 || o.sill+o.height>clearance+.01) return label+' · проём выше потолка или ниже пола.'
    if (room.openings.slice(0,i).some(other=>other.wall===o.wall &&
      o.offset<other.offset+other.width && o.offset+o.width>other.offset &&
      o.sill<other.sill+other.height && o.sill+o.height>other.sill))
      return label+' · пересечение с другим проёмом на стене '+(o.wall+1)+'.'
  }
}

export function validRoomContour(poly:Point[]){
  if(!validPolygon(poly))return false
  const box=box2(poly)
  return box.right-box.x>=250&&box.back-box.z>=250&&edges(poly).every(([a,b])=>dist2(a,b)>=20)
}

export function roomWithContour(r: Room, outline: Point[]): Room {
  const xs=outline.map(p=>p[0]),zs=outline.map(p=>p[1])
  const width=Math.max(...xs)-Math.min(...xs), depth=Math.max(...zs)-Math.min(...zs)
  const roof=r.roof?.kind==='vertices' ? {
    kind:'vertices' as const,
    heights:outline.map((q,i)=>r.roof?.kind==='vertices' ? r.roof.heights[i]??ceilingAt(r,...q) : r.height)
  } : r.roof
  return {...r,width,depth,outline,roof,height:roof?maximumHeight(roof):r.height}
}

export function partFootprint(part:Partition):Vec[] {
  const a=part.from,b=part.to
  const k=part.thickness/(2*Math.max(epsilon,dist2(a,b)))
  const dx=(b[1]-a[1])*k,dz=(a[0]-b[0])*k
  return [[a[0]+dx,0,a[1]+dz],[b[0]+dx,0,b[1]+dz],[b[0]-dx,0,b[1]-dz],[a[0]-dx,0,a[1]-dz]]
}

export function partIssue(room:Room,part:Partition) {
  const poly=outline(room),bounds=partFootprint(part),outline2d=bounds.map(horizontal)
  if(dist2(part.from,part.to)<1||part.thickness<1)return 'задайте длину и ширину.'
  if(outline2d.some(q=>!inside(q,poly))||edges(outline2d).some(([a,b])=>{
    const cuts=[0,1]
    for(const [c,d] of edges(poly)){
      const t=crossing(a,b,c,d)
      if(t!==undefined)cuts.push(t)
    }
    cuts.sort((a,b)=>a-b)
    return cuts.some((s,i)=>i>0&&!inside(mix(a,b,(s+cuts[i-1])/2),poly))
  }))return 'переместите конструкцию внутрь помещения.'
  const clearance=lowestCeiling(room,bounds)
  if((part.bottom??0)+(part.height??1)>clearance+.01)return 'уменьшите высоту или отметку от пола. До потолка '+Math.floor(clearance)+' мм.'
}
