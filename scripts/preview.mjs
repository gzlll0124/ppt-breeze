import {tableCellStyle} from './colors.mjs'
import {latticeSVG} from './lattice.mjs'
import {relationsSVG} from './relations.mjs'
import {guidesSVG} from './figure-labels.mjs'
import {backgroundSVG} from './surface.mjs'
import {interfaceText} from './voices.mjs'
import {layerPass,issuesFor,requireLayers} from './layers.mjs'
import {tableFont,figureParts} from './type.mjs'
import {sketchSVG} from './sketch.mjs'
import {equationSVG} from './equations.mjs'
import * as intervals from './interval.mjs'
import {xySVG} from './xy.mjs'
import {seriesSVG} from './series-plan.mjs'
import {esc,safeLink,numericColumn} from './model.mjs'
import {comparisonProblems} from './comparisons.mjs'
import {sequenceReview} from './sequence.mjs'
import {editorialReview} from './editor.mjs'
import {plans,inspectPage} from './layout.mjs'
import {asParagraph} from './prose.mjs'
const fmt=n=>+n.toFixed(2)
export function cssFont(face){
  if(face==='STXingkai')return 'STXingkai,华文行楷,STKaiti,KaiTi,Kaiti SC,serif'
  if(face==='STKaiti')return 'STKaiti,KaiTi,Kaiti SC,serif'
  if(face.startsWith('Noto Serif SC'))return face+',Noto Serif SC,STZhongsong,Songti SC,SimSun,serif'
  if(face==='Segoe UI Semibold')return 'Segoe UI Semibold,Segoe UI,Aptos,Helvetica,Arial,sans-serif'
  if(face==='Baskerville Old Face')return 'Baskerville Old Face,Baskerville,Garamond,Georgia,serif'
  if(face==='Garamond')return 'Garamond,EB Garamond,Baskerville,Georgia,serif'
  if(face==='STZhongsong')return 'STZhongsong,STSong,Songti SC,Noto Serif SC,SimSun,serif'
  if(face==='Georgia')return 'Georgia,Times New Roman,serif'
  if(face==='Cambria Math')return 'Cambria Math,Georgia,serif'
  return face+',Aptos,Microsoft YaHei,PingFang SC,Noto Sans SC,Cambria Math,STIX Two Math,Noto Sans Math,Arial,sans-serif'
}
const line=(x,y,u,v,c,w=1.3,end='')=>'<line x1="'+fmt(x)+'" x2="'+fmt(u)+'" y1="'+fmt(y)+'" y2="'+fmt(v)+'" stroke="#'+c+'" stroke-width="'+w+'" '+end+'/>'
const rect=(x,y,w,h,c)=>'<rect x="'+fmt(x)+'" y="'+fmt(y)+'" width="'+fmt(w)+'" height="'+fmt(h)+'" fill="#'+c+'"/>'
const text=(x,y,str,size,c,anchor='start',bold=false,face='Microsoft YaHei',italic=false,parts=null)=>'<text '+(italic?'font-style="italic" ':'')+'x="'+fmt(x)+'" y="'+fmt(y)+'" fill="#'+c+'" font-family="'+cssFont(face)+'" font-size="'+fmt(size)+'" text-anchor="'+anchor+'" font-weight="'+(bold?'700':'400')+'" xml:space="preserve">'+(parts?.length>1?parts.map(p=>'<tspan font-family="'+cssFont(p.font)+'">'+esc(p.text)+'</tspan>').join(''):esc(str))+'</text>'
function chart(node,t){
  if(node.chart.series)return seriesSVG(node,t,{text,line,rect})
  const {chart:c,x,y,w,h}=node,n=c.values.length
  if(c.type==='xy')return xySVG(node,t,{text,line})
  const {axis,margin,readings}=node
  const lo=c.min,hi=c.max,bw=w-margin-34,bh=h-81,x0=x+margin,y0=y+33
  const px=i=>x0+(i+.5)*bw/n,py=v=>y0+bh*(hi-v)/(hi-lo)
  let s=''
  for(let k=0;k<=c.steps;k++){
    const v=axis.ticks[k]
    s+=line(x0,py(v),x0+bw,py(v),t.line,1)
    s+=text(x0-10,py(v)+6,axis.labels[k],16,t.muted,'end',false,t.faces?.data||'Aptos')
  }
  if(c.type==='line')s+='<polyline fill="none" stroke="#'+t.accent+'" stroke-width="4" stroke-linejoin="round" points="'+c.values.map((v,i)=>fmt(px(i))+','+fmt(py(v))).join(' ')+'"/>'
  c.values.forEach((v,i)=>{
    if(c.type==='line')s+='<circle fill="#'+t.accent+'" stroke="white" stroke-width="2" cx="'+fmt(px(i))+'" cy="'+fmt(py(v))+'" r="7"/>'
    else s+=rect(px(i)-bw*.25/n,Math.min(py(0),py(v)),bw*.5/n,Math.abs(py(v)-py(0)),node.groupColors?.[i]||t.accent)
    s+=text(px(i),py(v)+(v<0&&c.type==='bar'?24:-17),readings[i],19.33,t.ink,'middle',false,t.faces?.data||'Segoe UI Semibold')
    s+=text(px(i),y0+bh+30,c.categories[i],17,t.muted,'middle',false,t.faces?.[t.language==='en'?'latin':'cjk']?.body||'Aptos')
  })
  return s
}
function table(node,t){
  const {x,y,w,rows,widths,rowH}=node
  let s=''
  rows.forEach((r,j)=>{
    const fill=tableCellStyle(node,t,j,0).fill
    if(!j||fill!==t.paper)s+=rect(x,y+j*rowH,w,rowH,fill)
    const fs=j===0&&node.headSize?node.headSize:node.fs
    let start=x
    r.forEach((val,k)=>{
      const right=numericColumn(rows,k)
      const {color,bold}=tableCellStyle(node,t,j,k)
      const face=tableFont(t,val,right,j===0)
      const lines=val.split('\n')
      for(const [row,value] of lines.entries()){
        const parts=figureParts(value,face,t)
        const baseline=y+(j+.5)*rowH+fs*(.35+1.24*(row-(lines.length-1)/2))
        s+=text(start+(right?widths[k]-11:11),baseline,value,fs,color,
          right?'end':'start',bold,parts.length===1?parts[0].font:face,false,parts)
      }
      start+=widths[k]
    })
    s+=line(x,y+(j+1)*rowH,x+w,y+(j+1)*rowH,t.line,1.1)
  })
  return s
}
// Use browser text flow for the native equivalent of character highlights.
// An inline background moves with the glyphs even for a centered mixed run.
function markedText(v){
  const {x,y,w,h,fs,align,lead,font}=v
  const rows=(v.runs||v.lines.map(text=>[{text,bold:v.bold,color:v.color}])).map(line=>{
    const fragments=line.map(r=>'<span style="color:#'+r.color+';font-weight:'+(r.bold?'700':'400')+';'+(r.font?'font-family:'+cssFont(r.font)+';font-style:'+(r.italic?'italic':'normal')+';':'')+(r.fs!==undefined?'font-size:'+fmt(r.fs)+'px;':'')+(r.highlight?'background-color:#'+r.highlight+';':'')+'">'+esc(r.text)+'</span>').join('')
    if(v.nativeWrap)return '<div style="width:100%;line-height:'+fmt(lead)+'px;white-space:pre-wrap;text-wrap:wrap;word-break:normal;margin:0;padding:0">'+fragments+'</div>'
    return '<div style="height:'+fmt(lead)+'px;line-height:'+fmt(lead)+'px;white-space:pre;margin:0;padding:0">'+fragments+'</div>'
  }).join('')
  if(v.nativeWrap)return '<foreignObject x="'+fmt(x)+'" y="'+fmt(y)+'" width="'+fmt(w)+'" height="'+fmt(h)+'" overflow="visible"><div xmlns="http://www.w3.org/1999/xhtml" style="display:flex;align-items:'+(v.valign==='top'?'flex-start':v.valign==='bottom'?'flex-end':'center')+';height:100%;width:100%;font-family:'+cssFont(font)+';font-size:'+fmt(fs)+'px;text-align:left">'+rows+'</div></foreignObject>'
  const top=y+(h-v.runs.length*lead)/2
  return '<foreignObject x="'+fmt(x)+'" y="'+fmt(top)+'" width="'+fmt(w)+'" height="'+fmt(lead*v.runs.length)+'" overflow="visible"><div xmlns="http://www.w3.org/1999/xhtml" style="margin:0;padding:0;font-family:'+cssFont(font)+';font-style:'+(v.italic?'italic':'normal')+';font-size:'+fmt(fs)+'px;text-align:'+align+';letter-spacing:normal">'+rows+'</div></foreignObject>'
}
// One inert, in-document source per linked figure. Independent <use>
// viewports retain the original crop coordinates on screen and on paper.
export function sharedZooms(pages){
  const ids=new Map()
  for(const page of pages)for(const n of page.nodes)if(n.zoom&&!ids.has(n.image))ids.set(n.image,'zoom-src-'+(ids.size+1))
  const content=Array.from(ids,([uri,id])=>'<image id="'+id+'" width="1" height="1" preserveAspectRatio="none" href="'+uri+'"/>').join('')
  const defs=content?'<svg xmlns="http://www.w3.org/2000/svg" aria-hidden="true" style="position:absolute;width:0;height:0"><defs>'+content+'</defs></svg>':''
  return {ids,defs}
}
export function previewPage(plan,t,title='幻灯片',prefix='pg',decorate=null,images=null) {
  let s='<svg xmlns="http://www.w3.org/2000/svg" role="img" aria-label="'+esc(title)+'" width="1280" height="720" viewBox="0 0 1280 720"><title>'+esc(title)+'</title>'+backgroundSVG(plan,prefix)
  const fragment=v=>{
    let s=''
    const {x,y,w,h}=v
    if(v.type==='cell'||v.type==='bar')s+=rect(x,y,w,h,v.color)
    if(v.type==='rule'){
      const {x2,y2,thickness,color}=v
      s+=line(x,y,x2,y2,color,thickness)
      if(v.arrow){
        const a=Math.atan2(y2-y,x2-x)
        s+='<path fill="#'+color+'" d="M '+fmt(x2)+' '+fmt(y2)+[a-.42,a+.42].map(b=>' L '+fmt(x2-12*Math.cos(b))+' '+fmt(y2-12*Math.sin(b))).join('')+' Z"/>'
      }
    }
    if(v.type==='sketch')s+=sketchSVG(v)
    if(v.type==='lattice')s+=latticeSVG(v)
    if(v.type==='relations')s+=relationsSVG(v)
    if(v.type==='legend')s+=guidesSVG(v)
    if(v.type==='equation')s+=equationSVG(v)
    if(v.type==='picture'){
      const frame=' x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'"'
      // Each nested viewport clips its own image without document-wide SVG IDs.
      if(v.crop)s+='<svg'+frame+' viewBox="'+v.crop.join(' ')+'" overflow="hidden" preserveAspectRatio="none" style="width:'+w+'px;height:'+h+'px">'
      const bounds=v.crop?' width="'+v.imageWidth+'" height="'+v.imageHeight+'" preserveAspectRatio="none"':frame
      const id=images?.ids.get(v.image)
      if(id){
        const transform=v.crop?'scale('+v.imageWidth+' '+v.imageHeight+')':'translate('+x+' '+y+') scale('+w+' '+h+')'
        s+='<use href="#'+id+'" transform="'+transform+'"><title>'+esc(v.alt)+'</title></use>'
      }else s+='<image'+bounds+' href="'+v.image+'"><title>'+esc(v.alt)+'</title></image>'
      if(v.crop)s+='</svg>'
      for(const m of v.marks||[]){
        if(m.shape==='rect'){
          s+='<rect x="'+m.x+'" y="'+m.y+'" width="'+m.w+'" height="'+m.h+'" fill="none" stroke="#'+m.color+'" stroke-width="'+m.stroke+'"/>'
          continue
        }
        const glow='drop-shadow(0 0 '+m.glow/2+'px #'+m.halo+')'
        s+='<circle cx="'+(m.x+m.w/2)+'" cy="'+(m.y+m.h/2)+'" r="'+m.w/2+'" fill="none" stroke="#'+m.color+'" stroke-width="'+m.stroke+'" style="filter:'+glow+' '+glow+'"/>'
      }
    }
    if(v.guideGroup)s+=guidesSVG(v.guideGroup)
    if(v.type==='text'){
      if(v.fill)s+=rect(x,y,w,h,v.fill)
      if(v.nativeWrap)return s+markedText(asParagraph(v))
      if(v.runs)return s+markedText(v)
      const anchor=v.align==='center'?'middle':v.align==='right'?'end':'start'
      v.lines.forEach((st,j)=>{s+=text(x+(anchor==='middle'?w/2:anchor==='end'?w:0),y+(h-v.lines.length*v.lead)/2+(j+.5)*v.lead+v.fs*.347,st,v.fs,v.color,anchor,v.bold,v.font,v.italic)})
    }
    if(v.type==='table')s+=table(v,t)
    if(v.type==='interval')s+=intervals.intervalSVG(v,t)
    if(v.type==='chart')s+=chart(v,t)
    return s
  }
  for(const v of plan.nodes){
    const inner=fragment(v)
    s+=decorate?decorate(v,inner):inner
  }
  return s+'</svg>'
}
export function review(doc){
  const {d,t,pages}=plans(doc)
  const issues=pages.flatMap((p,i)=>[...inspectPage(p),...comparisonProblems(d.slides[i])].map(m=>'第 '+(i+1)+' 页，'+m))
  const warnings=d.slides.flatMap((s,i)=>{
    const m=[]
    if((s.chart||s.rows||s.metric)&&!s.cite&&!s.link)m.push('数值页还没有来源')
    if(s.image&&!s.alt&&!s.parts?.some(p=>p.type==='image'&&!p.media&&p.alt))m.push('插图缺少替代文字')
    if(s.title.match(/[。.]$/))m.push('确认标题末尾的句号是否需要')
    if(!s.notes)m.push('讲稿留空')
    return m.map(v=>'第 '+(i+1)+' 页，'+v)
  })
  const pass=layerPass(d)
  const sequence=sequenceReview(d.slides,pages)
  return {issues:[...issues,...issuesFor(pass)],warnings:[...warnings,...issuesFor(pass,false),...editorialReview(d.slides),
    ...sequence.findings.map(f=>f.evidence+' '+f.fix)],pages:pages.map(p=>p.nodes.length),sequence}
}
export function previewDocument(doc){
  const {d,t,pages}=plans(doc)
  requireLayers(d)
  const images=sharedZooms(pages)
  const sections=images.defs+pages.map((plan,i)=>{
    const s=d.slides[i],url=safeLink(s.link)
    return '<section id="p'+(i+1)+'">'+previewPage(plan,t,s.title,'pg',null,images)+'<details><summary>'+interfaceText(t).caption(i+1)+'</summary><p>'+esc(s.notes)+'</p>'+(url?'<a href="'+esc(url)+'" rel="noreferrer" target="_blank">'+esc(s.cite||url)+'</a>':esc(s.cite))+'</details></section>'
  }).join('')
  return '<!doctype html><html lang="'+interfaceText(t).lang+'"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src data:; style-src \'unsafe-inline\'"><title>'+esc(d.title)+'</title><style>*{box-sizing:border-box}body{background:#edf0f5;margin:0;font:17px/1.6 system-ui;color:#102e3c}section{max-width:1280px;margin:2.8vh auto}svg{display:block;width:100%;height:auto}details{padding:12px 20px;background:#fafbfc;white-space:pre-wrap}summary{cursor:pointer}a{color:#2b5f9a}@page{size:13.33333in 7.5in;margin:0}@media print{section{width:100%;margin:0;break-after:page;break-inside:avoid}section:last-child{break-after:auto}details{display:none}body{background:white}}</style>'+sections+'</html>'
}
