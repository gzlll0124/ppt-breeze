// Some readers import XY markers but discard custom X errors and linked
// labels. Keep the workbook in the Office branch. A reader that cannot use
// it gets independent DrawingML primitives, never an overlay on a live plot.
const esc=s=>String(s).replace(/[<>&'"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&apos;','"':'&quot;'}[c]))
// Match the writer's inch conversion, including half-EMU rounding.
const u=n=>Math.round(n/96*914400)
const box=(x,y,w,h)=>'<a:off x="'+u(x)+'" y="'+u(y)+'"/><a:ext cx="'+u(w)+'" cy="'+u(h)+'"/>'
const solid=color=>'<a:solidFill><a:srgbClr val="'+color+'"/></a:solidFill>'
const empty='<a:noFill/>'
const mc='<mc:AlternateContent xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006">'
const choose='<mc:Choice xmlns:a14="http://schemas.microsoft.com/office/drawing/2010/main" Requires="a14">'
const frameName='Interval plot (workbook)'
const groupName='Interval plot'
const readingSize=17
const check=ok=>{if(!ok)throw Error('点图的原生图表、兼容图形或位置与源数据不一致')}

// Keep the full width estimated for this 17 pt, unwrapped reading. The
// category column is occupied even when the frame extends to the left of
// the plot. Preserve the native placement whenever it fits.
export function readingFrame(row,start,end,step){
  const {i,x,y,rad,side,dx,width,err,left,right}=row
  check([x,y,rad,dx,width].every(Number.isFinite)&&width>=readingSize*4/3&&['l','r','t'].includes(side))
  for(const pos of new Set([side,'r','l','t'])){
    if(pos==='t'){
      if(step>=90&&width<=end-start){
        const center=Math.max(start+width/2,Math.min(x,end-width/2))
        return {side:pos,dx:center-x,x:center-width/2,y:y-rad-18,align:'ctr'}
      }
      continue
    }
    const l=pos==='l',sign=l?-1:1
    const cap=err?(l?left:right):x
    const shift=pos===side?dx:cap-x+(err?sign*5:0)
    const anchor=x+shift+sign*(rad+8)
    const edge=l?anchor-width:anchor
    if(sign*(x+shift-cap)>=0&&edge>=start&&edge+width<=end)
      return {side:pos,dx:shift,x:edge,y,align:l?'r':'l'}
  }
  throw Error('点图第 '+(i+1)+' 项的读数没有足够空间，请放宽图框、增加行高或缩短单位')
}

function drawing(v,t,g,rows,id){
  const {c,colors:p,steps,bw,bh,top,left,tickDigits,label,split,fraction}=g
  const x0=v.x+left,y0=v.y+top,y1=y0+bh,categoryWidth=left-10
  const latin=esc(t.faces?.data||'Segoe UI'),ea=esc(t.faces?.cjk?.body||'Microsoft YaHei')
  const lang=t.language==='en'?'en-US':'zh-CN'
  let out=''
  const shape=(name,x,y,w,h,kind,color,line,size,body='')=>{
    // A nonzero interval in data units can round away entirely in EMUs.
    // Do not invent a wider band or a longer error bar to make it visible.
    const cx=u(w),cy=u(h)
    if(![cx,cy].every(Number.isSafeInteger)||cx<0||cy<0||(kind==='line'?cx+cy===0:cx===0||cy===0))
      throw Error('点图兼容图形尺寸过小 '+name+'，请放宽图框或调整横轴范围')
    const stroke=line?'<a:ln w="'+u(size)+'">'+solid(line)+'<a:prstDash val="solid"/></a:ln>':'<a:ln>'+empty+'</a:ln>'
    out+='<p:sp><p:nvSpPr><p:cNvPr id="'+(++id)+'" name="'+name+'"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>'+
      '<p:spPr><a:xfrm>'+box(x,y,w,h)+'</a:xfrm><a:prstGeom prst="'+kind+'"><a:avLst/></a:prstGeom>'+
      (color?solid(color):empty)+stroke+'</p:spPr>'+body+'</p:sp>'
  }
  const rule=(name,x,y,w,h,col,th)=>shape(name,x,y,w,h,'line',null,col,th)
  // The anchor in the centre of the text frame is the optical centre,
  // not the baseline. No auto-fit or line wrapping in these one-line labels.
  const text=(name,x,y,w,value,pt,col,align='l',bold=false)=>{
    const h=pt*1.8
    const body='<p:txBody><a:bodyPr wrap="none" lIns="0" tIns="0" rIns="0" bIns="0" anchor="ctr"><a:noAutofit/></a:bodyPr>'+
      '<a:lstStyle/><a:p><a:pPr algn="'+align+'"><a:buNone/></a:pPr><a:r><a:rPr lang="'+lang+'" sz="'+(pt*100)+'" b="'+(+bold)+'">'+
      solid(col)+'<a:latin typeface="'+latin+'"/><a:ea typeface="'+ea+'"/><a:cs typeface="'+latin+'"/></a:rPr>'+
      '<a:t>'+esc(value)+'</a:t></a:r></a:p></p:txBody>'
    shape(name,x,y-h/2,w,h,'rect',null,null,0,body)
  }
  const head=c.rowTitle||c.title,headWidth=Math.min(v.w-8,g.headW+12)
  text('Row heading',v.x+4,v.y+24,headWidth,head,18,p.ink,'l',true)
  const captionY=v.y+(split?54:24)
  let cursor=split?v.x+4:v.x+headWidth+30
  if(c.errorLabel){
    const w=label?g.errorW+8:v.x+v.w-cursor-1
    text('Uncertainty',cursor,captionY,w,c.errorLabel,16,p.muted)
    cursor+=w+20
  }
  if(c.band){
    const [a,b]=c.band.map(n=>x0+fraction(n)*bw)
    shape('Reference range',a,y0,b-a,bh,'rect',p.band)
    shape('Reference key',cursor,captionY-7,14,14,'rect','C5CAD2')
    text('Range label',cursor+20,captionY,v.x+v.w-cursor-20,label,16,p.muted)
  }
  for(let j=0;j<=steps;j++){
    const x=x0+j*bw/steps,str=(c.min+(c.max-c.min)*j/steps).toFixed(tickDigits)
    rule('Tick '+j,x,y0,0,bh,'DBDEE3',.87)
    const w=Math.min(2*(x-v.x),2*(v.x+v.w-x),Math.max(48,str.length*13+8))
    text('Scale '+j,x-w/2,y1+25,w,str,16,p.muted,'ctr')
  }
  for(let i=0;i<=rows.length;i++){
    const end=i===rows.length
    rule('Row edge '+i,x0,y0+bh*i/rows.length,bw,0,end?'A1A8B1':'D8DCE1',end?1.13:.73)
  }
  for(const row of rows){
    const {i,x,y,left:lo,right:hi,rad,err,strong,label:reading,width}=row
    text('Category '+i,v.x,y,categoryWidth,c.categories[i],17,strong?p.accent:p.muted,'r',strong)
    if(err){
      rule('Interval '+i,lo,y,hi-lo,0,p.muted,2.4)
      rule('Lower cap '+i,lo,y-6,0,12,p.muted,2.4)
      rule('Upper cap '+i,hi,y-6,0,12,p.muted,2.4)
    }
    shape('Estimate '+i,x-rad,y-rad,2*rad,2*rad,'ellipse',strong?p.accent:p.point,'FFFFFF',1.6)
    const frame=readingFrame(row,v.x+categoryWidth,v.x+v.w,bh/rows.length)
    text('Reading '+i,frame.x,frame.y,width,reading,readingSize,strong?p.accent:p.ink,frame.align,strong)
  }
  return out
}

const frames=xml=>[...xml.matchAll(/<p:graphicFrame>[\s\S]*?<\/p:graphicFrame>/g)].map(r=>r[0]).filter(v=>v.includes('<c:chart '))
const ids=xml=>[...xml.matchAll(/<p:cNvPr\b[^>]*\bid="(\d+)"/g)].map(m=>+m[1])
function wrapper(frame,v,t,g,rows,start){
  const [id]=ids(frame),xy=box(v.x,v.y,v.w,v.h)
  const source=frame.replace('id="'+id+'" name="'+groupName+'"','id="'+id+'" name="'+frameName+'"')
  check(id>0&&source!==frame&&frame.includes('<p:xfrm>'+xy+'</p:xfrm>'))
  const group='<p:grpSp><p:nvGrpSpPr><p:cNvPr id="'+id+'" name="'+groupName+'"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>'+
    '<p:grpSpPr><a:xfrm>'+xy+xy.replace('a:off','a:chOff').replace('a:ext','a:chExt')+'</a:xfrm></p:grpSpPr>'
  // Keep the same animation target in the two mutually exclusive branches.
  // Put only the fallback inside a group. Some readers would otherwise
  // draw the chart and fallback text on top of one another.
  return mc+choose+source+'</mc:Choice><mc:Fallback>'+group+drawing(v,t,g,rows,start)+'</p:grpSp></mc:Fallback></mc:AlternateContent>'
}
export function portableInterval(xml,v,t,g,rows=g.rows){
  const list=frames(xml)
  check(list.length===1)
  return xml.replace(list[0],()=>wrapper(list[0],v,t,g,rows,Math.max(...ids(xml))))
}
export function checkIntervalFrame(xml,v,t,g,rows=g.rows){
  const list=frames(xml),frame=list[0]
  check(list.length===1&&!/\bhidden="(?:1|true)"/.test(frame))
  check(frame.includes('<a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart">')&&
    frame.includes('xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart"'))
  const tree=xml.split('</p:spTree>')[0]
  if(!frame.includes('name="'+frameName+'"')){
    check(frame.includes('name="'+groupName+'"')&&frame.includes('<p:xfrm>'+box(v.x,v.y,v.w,v.h)+'</p:xfrm>')&&
      !tree.includes('<mc:Fallback>')&&!tree.includes('<mc:Choice '))
    return 'legacy'
  }
  const groups=[...tree.matchAll(/<mc:AlternateContent\b[\s\S]*?<\/mc:AlternateContent>/g)]
  check(groups.length===1&&groups[0][0].includes(frame))
  const base=frame.replace('name="'+frameName+'"','name="'+groupName+'"')
  const all=ids(tree.replace(groups[0][0],()=>base))
  check(new Set(all).size===all.length&&groups[0][0]===wrapper(base,v,t,g,rows,Math.max(...all)))
  return 'portable'
}
