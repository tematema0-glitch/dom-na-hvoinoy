export class SceneCaptureUnavailable extends Error {
  constructor(){
    super('Снимок 3D недоступен. В экспорте можно выбрать «Чертёж PNG» или повторить снимок после восстановления 3D.')
  }
}

/** A context can disappear while the browser encodes the previous frame. */
export async function captureScenePng(
  available:()=>boolean,
  draw:()=>void,
  encode:(done:(blob:Blob|null)=>void)=>void,
  timeout=12000,
){
  if(!available())throw new SceneCaptureUnavailable()
  draw()
  if(!available())throw new SceneCaptureUnavailable()
  return new Promise<Blob>((resolve,reject)=>{
    const limit=setTimeout(()=>reject(new SceneCaptureUnavailable()),timeout)
    try{
      encode(blob=>{
        clearTimeout(limit)
        if(!available()||!blob?.size)reject(new SceneCaptureUnavailable())
        else resolve(blob)
      })
    }catch(error){
      clearTimeout(limit)
      if(!available())reject(new SceneCaptureUnavailable())
      else reject(error)
    }
  })
}
