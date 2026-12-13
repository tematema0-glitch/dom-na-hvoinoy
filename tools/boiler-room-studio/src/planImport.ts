import type { Underlay } from './house'

async function png(input:Blob,limit=2600){
  const url=URL.createObjectURL(input)
  try{
    const image=new Image();image.src=url;await image.decode()
    const scale=Math.min(1,limit/Math.max(image.naturalWidth,image.naturalHeight))
    const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(image.naturalWidth*scale));canvas.height=Math.max(1,Math.round(image.naturalHeight*scale))
    canvas.getContext('2d')!.drawImage(image,0,0,canvas.width,canvas.height)
    return {data:canvas.toDataURL('image/png'),width:canvas.width,height:canvas.height}
  }finally{URL.revokeObjectURL(url)}
}
export async function importUnderlay(file:File,page=1):Promise<{value:Underlay;pages:number}>{
  if(file.size>30*1024*1024)throw new Error('Файл превышает 30 МБ')
  let data:string,width:number,height:number,pages=1,selected=page
  if(/\.pdf$/i.test(file.name)){
    const [{getDocument,GlobalWorkerOptions},{default:LocalWorker}]=await Promise.all([import('pdfjs-dist'),import('pdfjs-dist/build/pdf.worker.min.mjs?worker&inline')])
    const worker=new LocalWorker()
    GlobalWorkerOptions.workerPort=worker
    const task=getDocument({data:new Uint8Array(await file.arrayBuffer()),isEvalSupported:false,useSystemFonts:true,disableFontFace:false})
    try{
      const pdf=await task.promise
      pages=pdf.numPages;selected=Math.max(1,Math.min(page,pages))
      const p=await pdf.getPage(selected),base=p.getViewport({scale:1}),view=p.getViewport({scale:Math.min(3,2600/Math.max(base.width,base.height))})
      const canvas=document.createElement('canvas');canvas.width=Math.ceil(view.width);canvas.height=Math.ceil(view.height)
      await p.render({canvasContext:canvas.getContext('2d')!,viewport:view}).promise
      data=canvas.toDataURL('image/png');width=canvas.width;height=canvas.height
    }finally{await task.destroy();GlobalWorkerOptions.workerPort=null;worker.terminate()}
  }else {
    let source:Blob=file
    if(/\.svg$/i.test(file.name)){
      const svg=new DOMParser().parseFromString(await file.text(),'image/svg+xml')
      if(svg.documentElement.localName!=='svg'||svg.querySelector('parsererror'))throw new Error('Файл SVG повреждён')
      svg.querySelectorAll('script,foreignObject,style,image,animate,set,animateMotion,animateTransform').forEach(x=>x.remove())
      for(const el of [svg.documentElement,...svg.querySelectorAll('*')])for(const attr of [...el.attributes]){
        if(/^on/i.test(attr.name)||(/href$/i.test(attr.name)&&!attr.value.startsWith('#'))||/url\(\s*['"]?(?!#)/i.test(attr.value))el.removeAttribute(attr.name)
      }
      source=new Blob([new XMLSerializer().serializeToString(svg)],{type:'image/svg+xml'})
    }else if(!/\.(jpe?g|png)$/i.test(file.name))throw new Error('Выберите PNG, JPG, SVG или PDF')
    ;({data,width,height}=await png(source))
  }
  const factor=10000/width
  return {value:{data,name:file.name,width:width*factor,height:height*factor,origin:[0,0],angle:0,opacity:.6,locked:false,page:/\.pdf$/i.test(file.name)?selected:undefined},pages}
}
