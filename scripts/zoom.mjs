// A detail and its two outlines share one source region in original pixels.
// No raster resampling, colour changes, guessed units or generated scale bar.
const check=(ok,msg)=>{if(!ok)throw Error('局部放大'+msg)}
const fields=['type','id','of','area','rect','alt','tone','guide','mat']
export function safeZoom(p,el,str){
  check(Object.keys(p).every(k=>fields.includes(k)),'只需 of、area、rect、alt，可加 id、tone、guide、mat。不要再次提供图片或裁切。')
  check(typeof p.of==='string'&&p.of,'需要 of 指向本页总览图的 id')
  check(typeof p.alt==='string'&&str(p.alt,3200),'需要在 alt 中说明放大后可读出的细节')
  check(p.tone==null||['accent','ink','muted','paper'].includes(p.tone),'请选择可辨认的框线颜色')
  check(p.guide===undefined||['none','line','pair'].includes(p.guide),'的 guide 可选 none、line 或 pair')
  const mat=p.mat===undefined?0:p.mat
  check(Number.isFinite(mat)&&mat>=0&&mat<=24&&2*mat<Math.min(el.rect[2],el.rect[3]),'的 mat 留边应在 0 到 24 之间，且须保留图像空间')
  return {...el,of:p.of,area:p.area,alt:str(p.alt,3200),guide:p.guide??'none',mat}
}

export function resolveZooms(parts,slide,safeCrop){
  const seen=new Map(),windows=new Set()
  for(const p of parts){
    if(p.type==='image'&&p.id)seen.set(p.id,p)
    if(p.type!=='zoom')continue
    const parent=seen.get(p.of)
    check(parent,'必须引用前面已排好的 image，不能引用文字、另一幅局部或后面的图片')
    const media=parent.media||slide.image
    p.area=safeCrop(p.area,media)
    const [x,y,w,h]=p.area,[l,t,cw,ch]=parent.crop||[0,0,media.w,media.h]
    check(x>=l&&y>=t&&x+w<=l+cw&&y+h<=t+ch,'的观察区须在总览可见范围内，请按原图左上角填写像素坐标')
    check(w<cw||h<ch,'的范围与整幅总览相同')
    const key=JSON.stringify([p.of,p.area])
    check(!windows.has(key),'不应重复展示同一观察区')
    windows.add(key)
  }
}

// Use actual fitted boxes. In particular, a tall image inside a wide author
// rectangle has a horizontal offset even when there is no source crop.
export function projectPixels(box,crop,scale,area){
  const [x,y,w,h]=area
  return {x:box.x+(x-(crop?.[0]??0))*scale,y:box.y+(y-(crop?.[1]??0))*scale,w:w*scale,h:h*scale}
}

function bridges(a,b,overview,mode){
  const dx=Math.max(b.x-overview.x-overview.w,overview.x-b.x-b.w)
  const dy=Math.max(b.y-overview.y-overview.h,overview.y-b.y-b.h)
  check(Math.max(dx,dy)>=4-1e-9,'图和总览之间要留出框线间距，不能覆盖总览')
  if(mode==='none')return []
  const horizontal=dx>=dy,positive=horizontal?b.x>overview.x:b.y>overview.y
  const edge=(r,far,f)=>horizontal?[r.x+(far?r.w:0),r.y+r.h*f]:[r.x+r.w*f,r.y+(far?r.h:0)]
  return (mode==='line'?[.5]:[0,1]).map(f=>[...edge(a,positive,f),...edge(b,!positive,f)])
}

export function drawZoom(p,s,t,{picture,nodes,rule}){
  const parent=s.parts.find(v=>v.id===p.of),media=parent.media||s.image
  const view=nodes.find(n=>n.type==='picture'&&n.partId===p.of)
  const scale=view.w/(parent.crop?.[2]??media.w)
  const area=projectPixels(view,parent.crop,scale,p.area)
  const [l,top,width,height]=p.rect,m=p.mat
  picture(l+m,top+m,width-2*m,height-2*m,{media,crop:p.area,alt:p.alt})
  const detail=nodes.at(-1)
  const {x,y,w,h}=detail,ratio=w/area.w
  check(ratio>1.000001,'后的实际尺寸没有变大，请缩小选择区或增大局部图的可用空间')
  check(Math.min(area.w,area.h)>=4-1e-9,'框过小，请先放大总览或重新取景')
  const color=t[p.tone||'accent']
  const frame={x:x-m,y:y-m,w:w+2*m,h:h+2*m}
  const segments=bridges(area,frame,view,p.guide)
  if(view.labels?.length){
    const {x:a,y:b,w:c,h:d}=area
    const paths=[[a,b,a+c,b],[a,b+d,a+c,b+d],[a,b,a,b+d],[a+c,b,a+c,b+d],...segments]
    for(const label of view.labels){
      const pad={x:label.x-1.1,y:label.y-1.1,w:label.w+2.2,h:label.h+2.2}
      check(!paths.some(([x,y,x2,y2])=>crosses({x,y,x2,y2},pad)),'框或引线穿过图内标注 “'+label.text+'”，请调整标注位置或取景')
    }
  }
  const serial=nodes.filter(n=>n.type==='picture').length
  const outline=(rect,label,stroke)=>({...rect,name:'Figure '+serial+' '+label,shape:'rect',stroke,color})
  detail.marks=[outline(area,'region',2.1),outline(frame,'detail',1.5)]
  detail.zoom={of:p.of,area:p.area.slice(),scale:ratio,pixelsPerUnit:p.area[2]/w,guide:p.guide}
  for(const seg of segments){
    rule(...seg,color,1.2)
    nodes.at(-1).zoomGuide=p.of
  }
}

// Segment vs. interior of a third object. The source and destination are
// excluded, but other plots, captions and source credits remain protected.
export function crosses(r,b){
  let lo=0,hi=1
  for(const [start,end,min,max] of [[r.x,r.x2,b.x,b.x+b.w],[r.y,r.y2,b.y,b.y+b.h]]){
    const d=end-start
    if(!d){if(start<=min||start>=max)return false;continue}
    const a=(min-start)/d,c=(max-start)/d
    lo=Math.max(lo,Math.min(a,c));hi=Math.min(hi,Math.max(a,c))
  }
  return lo<hi
}
