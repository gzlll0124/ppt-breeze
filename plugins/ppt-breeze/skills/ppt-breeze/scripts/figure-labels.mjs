// Source-pixel callouts follow the fitted image. A detached key refers to one
// identified image, never to every figure that happens to be on the slide.
import {esc,units} from './model.mjs'
import {resolveFaces} from './voices.mjs'
import {typeSets} from './type.mjs'
import {crosses} from './zoom.mjs'

const check=(ok,msg)=>{if(!ok)throw Error('图像标注 · '+msg)}
function caption(o,min,max,fallback){
  check(typeof o?.text==='string'&&o.text.trim()&&o.text.length<=60&&!/[\x00-\x1f\x7f-\x9f\u200b-\u200f\u2028-\u202e\u2066-\u2069\ud800-\udfff\ufffe\uffff]/u.test(o.text),'需要单行短标签，最多 60 个字符')
  const size=o.size??fallback
  check(Number.isFinite(size)&&size>=min&&size<=max,'标注字号应在 '+min+'–'+max+' 之间')
  return {text:o.text.trim(),size:Math.round(size*1.5)/1.5}
}
export function safeLabels(items,media,crop){
  check(Array.isArray(items)&&items.length>=1&&items.length<=8,'单图可放 1–8 个引线标签')
  const [x,y,w,h]=crop||[0,0,media.w,media.h]
  function point(p){
    check(Array.isArray(p)&&p.length===2&&p.every(Number.isFinite)&&p[0]>=x&&p[0]<=x+w&&p[1]>=y&&p[1]<=y+h,'引线两端都应是可见区域内的原图像素坐标')
    return [...p]
  }
  return Array.from(items,l=>{
    const spec=caption(l,14,44,22),at=point(l.at),to=point(l.to)
    const ink=l.ink??'dark',side=l.side??(to[0]<at[0]?'left':'right')
    check(['light','dark'].includes(ink)&&['left','right'].includes(side),'ink 可取 light 或 dark，side 可取 left 或 right')
    check((to[0]-at[0])*(side==='left'?-1:1)>=0,'引线不应折回穿过标签')
    return {...spec,at,to,ink,side}
  })
}
const arrows={E:[1,0],W:[-1,0],S:[0,1],N:[0,-1],NE:[1,-1],SE:[1,1],NW:[-1,-1],SW:[-1,1]}
const symbols=['ring','dot','arrow','dash','line','square','bar']
const hex=v=>typeof v==='string'&&/^[\da-f]{6}$/i.test(v)
// These are optional observations about the source. Keep them separate from
// the projected key so a discrepancy can be reviewed without altering the art.
function sourceMark(m){
  check(m&&typeof m==='object'&&!Array.isArray(m)&&Object.keys(m).length&&
    Object.keys(m).every(k=>['symbol','color','axis','unit'].includes(k)),'sourceMark 仅记录原图的 symbol、color、axis 或 unit，至少填写一项')
  const out={}
  if(Object.hasOwn(m,'symbol')){
    check(symbols.includes(m.symbol),'sourceMark.symbol 需为支持的图例符号')
    out.symbol=m.symbol
  }
  if(Object.hasOwn(m,'color')){
    check(hex(m.color),'sourceMark.color 应为 6 位十六进制')
    out.color=m.color.toUpperCase()
  }
  if(Object.hasOwn(m,'axis')){
    check(['left','right'].includes(m.axis),'sourceMark.axis 取 left 或 right')
    out.axis=m.axis
  }
  if(Object.hasOwn(m,'unit')){
    check(typeof m.unit==='string'&&m.unit.trim()&&m.unit.length<=40&&!/[\p{Cc}\p{Cf}\p{Cs}\u2028\u2029\ufffe\uffff]/u.test(m.unit),'sourceMark.unit 需要单行单位，最多 40 个字符')
    out.unit=m.unit.trim()
  }
  return out
}
export function safeLegend(p){
  const spec=caption(p,14,48,25),symbol=p.symbol
  check(typeof p.of==='string'&&p.of.trim(),'图例须用 of 指明图片 id')
  check(symbols.includes(symbol),'图例仅支持空心圆、实心点、箭头、虚线、实线、方块或柱形')
  if(p.color!=null)check(hex(p.color),'图例颜色应为 6 位十六进制')
  if(symbol==='arrow')check(typeof p.direction==='string'&&Object.hasOwn(arrows,p.direction),'请用 N、NE、E、SE、S、SW、W、NW 指定箭头方向')
  else check(p.direction==null,'只有箭头可指定方向')
  if(p.bold!=null)check(typeof p.bold==='boolean','bold 需要布尔值')
  if(p.sourceMark!==undefined)spec.sourceMark=sourceMark(p.sourceMark)
  return {...spec,of:p.of,symbol,...(p.color?{color:p.color.toUpperCase()}:{}),...(p.direction?{direction:p.direction}:{}),bold:p.bold??true}
}
function typography({text,size,bold=true},t){
  const zh=/[\u3000-\u9fff\uf900-\ufaff]/u.test(text)
  const font=resolveFaces(t,typeSets)?.body[zh?0:1]||(zh?'Microsoft YaHei':'Calibri')
  return {text,fs:size,bold,font,lang:zh?'zh-CN':'en-US',w:(units(text)*1.08+.28)*size,h:size*1.38}
}
const touches=(a,b)=>a.x<b.x+b.w&&b.x<a.x+a.w&&a.y<b.y+b.h&&b.y<a.y+a.h
export function planLabels(pic,ls,crop,ratio,t,number){
  const {x,y,w,h}=pic
  const project=([u,v])=>[x+(u-(crop?.[0]??0))*ratio,y+(v-(crop?.[1]??0))*ratio]
  const labels=ls.map(l=>{
    const [a,b]=project(l.at),[c,d]=project(l.to)
    const spec=typography(l,t),left=l.side==='left',ink=l.ink==='light'?'FFFFFF':'161D26'
    const tx=left?c-spec.w-l.size*.36:c+l.size*.36,ty=d-spec.h/2
    check(Math.hypot(c-a,d-b)>=10,'显示后的引线不足 10 像素，请拉开或移除冗余说明')
    check(tx>=x+1&&ty>=y+1&&tx+spec.w<=x+w-1&&ty+spec.h<=y+h-1,'“'+l.text+'”超出实际图片范围，请移动 to 或放大图面')
    return {...spec,x:tx,y:ty,ink,align:left?'r':'l',line:{x:a,y:b,x2:c,y2:d,stroke:Math.max(1.4,l.size*.064),color:ink}}
  })
  for(const a of labels){
    for(const b of labels)if(a!==b)check(!touches(a,b)&&!crosses(a.line,b),'相邻的引线或标签遮挡了文字')
    for(const m of pic.marks||[])check(!touches(a,m),'标签与圈点重叠')
  }
  pic.labels=labels
  pic.guideGroup={name:'Figure labels '+number,x,y,w,h,labels}
}
export function planLegend(p,t,index){
  const [x,y,w,h]=p.rect,txt=typography(p,t),cy=y+h/2,fs=p.size
  const cx=x+.73*fs,color=p.color||t.accent,stroke=Math.max(2,fs*.092)
  const a={...txt,x:x+fs*1.85,y:cy-txt.h/2,align:'l',ink:t.ink}
  check(txt.h<=h&&a.x+txt.w<=x+w,'“'+p.text+'”放不进图例，请增大图例范围或精简名称')
  if(p.symbol==='ring'||p.symbol==='dot'){
    const r=fs*(p.symbol==='dot'?.32:.44)
    a.circle={x:cx-r,y:cy-r,w:2*r,h:2*r,fill:p.symbol==='dot'?color:null,color,stroke}
  }else if(p.symbol==='square'||p.symbol==='bar'){
    const bar=p.symbol==='bar',w=fs*(bar?.46:.72),h=fs*(bar?1.04:.72)
    a.box={x:cx-w/2,y:cy-h/2,w,h,fill:color}
  }else{
    const [dx,dy]=p.direction?arrows[p.direction]:[1,0],r=fs*(dy?.54:.63)
    a.line={x:cx-dx*r,y:cy-dy*r,x2:cx+dx*r,y2:cy+dy*r,stroke,color,dash:p.symbol==='dash',arrow:p.symbol==='arrow'}
  }
  return {type:'legend',of:p.of,text:p.text,symbol:p.symbol,direction:p.direction,color,
    ...(p.sourceMark?{sourceMark:p.sourceMark}:{}),x,y:a.y,w:a.x+a.w-x,h:a.h,name:'Legend '+(index+1),labels:[a]}
}
export function guidesSVG(g){
  let out=''
  for(const n of g.labels){
    if(n.box){
      const {x,y,w,h,fill}=n.box
      out+='<rect x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" fill="#'+fill+'"/>'
    }
    if(n.circle){
      const a=n.circle
      out+='<circle cx="'+(a.x+a.w/2)+'" cy="'+(a.y+a.h/2)+'" r="'+a.w/2+'" fill="'+(a.fill?'#'+a.fill:'none')+'" stroke="#'+a.color+'" stroke-width="'+a.stroke+'"/>'
    }
    if(n.line){
      const {x,y,x2,y2,stroke,color,dash,arrow}=n.line
      out+='<line x1="'+x+'" y1="'+y+'" x2="'+x2+'" y2="'+y2+'" stroke="#'+color+'" stroke-width="'+stroke+'"'+(dash?' stroke-dasharray="'+3*stroke+' '+2*stroke+'"':'')+'/>'
      if(arrow){
        const angle=Math.atan2(y2-y,x2-x),a=stroke*3.4,b=stroke*1.6
        out+='<path transform="translate('+x2+' '+y2+') rotate('+angle*180/Math.PI+')" d="M0 0 L-'+a+' '+b+' L-'+a+' -'+b+'Z" fill="#'+color+'"/>'
      }
    }
    out+='<text x="'+(n.align==='r'?n.x+n.w:n.x)+'" y="'+(n.y+n.h/2+n.fs*.34)+'" text-anchor="'+(n.align==='r'?'end':'start')+'" font-family="'+esc(n.font)+'" font-size="'+n.fs+'" font-weight="'+(n.bold?700:400)+'" fill="#'+n.ink+'">'+esc(n.text)+'</text>'
  }
  return out
}

const emu=v=>Math.round(v*9525)
function bounds({x,y,w,h,x2=x+w,y2=y+h},group=false){
  const dx=emu(x2)-emu(x),dy=emu(y2)-emu(y)
  const o=' x="'+emu(Math.min(x,x2))+'" y="'+emu(Math.min(y,y2))+'"/>',e=' cx="'+Math.abs(dx)+'" cy="'+Math.abs(dy)+'"/>'
  return '<a:xfrm'+(dx<0?' flipH="1"':'')+(dy<0?' flipV="1"':'')+'><a:off'+o+'<a:ext'+e+(group?'<a:chOff'+o+'<a:chExt'+e:'')+'</a:xfrm>'
}
const fill=c=>c?'<a:solidFill><a:srgbClr val="'+c+'"/></a:solidFill>':'<a:noFill/>'
function groupXML(g,start=0){
  let id=start
  const tag=(suffix='')=>'<p:cNvPr id="'+id+++'" name="'+g.name+suffix+'"/>'
  let out='<p:grpSp><p:nvGrpSpPr>'+tag()+'<p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr>'+bounds(g,true)+'</p:grpSpPr>'
  function draw(k,o,shape,body='',name=shape){
    out+='<p:sp><p:nvSpPr>'+tag(' '+name+' '+k)+'<p:cNvSpPr'+(body?' txBox="1"':'')+'/><p:nvPr/></p:nvSpPr><p:spPr>'+bounds(o)+
      '<a:prstGeom prst="'+shape+'"><a:avLst/></a:prstGeom>'+fill(o.fill)+'<a:ln w="'+emu(o.stroke||0)+'">'+fill(o.color)+
      (o.dash?'<a:prstDash val="dash"/>':'')+(o.arrow?'<a:tailEnd type="triangle"/>':'')+'</a:ln></p:spPr>'+body+'</p:sp>'
  }
  for(const [k,n] of g.labels.entries()){
    if(n.box)draw(k+1,n.box,'rect','',g.symbol)
    else draw(k+1,n.circle||n.line,n.circle?'ellipse':'line')
    const face=esc(n.font)
    draw(k+1,n,'rect','<p:txBody><a:bodyPr anchor="ctr" wrap="none" lIns="0" rIns="0" tIns="0" bIns="0"><a:noAutofit/></a:bodyPr><a:lstStyle/>'+
      '<a:p><a:pPr algn="'+n.align+'" marL="0" indent="0"><a:spcBef><a:spcPts val="0"/></a:spcBef><a:spcAft><a:spcPts val="0"/></a:spcAft><a:buNone/></a:pPr>'+
      '<a:r><a:rPr lang="'+n.lang+'" sz="'+Math.round(n.fs*75)+'" b="'+Number(n.bold)+'">'+fill(n.ink)+'<a:latin typeface="'+face+'"/><a:ea typeface="'+face+'"/></a:rPr>'+
      '<a:t>'+esc(n.text)+'</a:t></a:r></a:p></p:txBody>')
  }
  return out+'</p:grpSp>'
}
const groups=page=>page.nodes.flatMap(v=>v.type==='legend'?[v]:v.guideGroup?[v.guideGroup]:[])
export function installGuides(xml,page){
  const todo=new Map(groups(page).map(g=>[g.name,g]))
  if(!todo.size)return xml
  const out=xml.replace(/<p:sp>[\s\S]*?<\/p:sp>/g,sp=>{
    const key=sp.match(/<p:cNvPr\b[^>]*\bname="((?:Figure labels|Legend) \d+)"/)?.[1]
    if(!todo.has(key))return sp
    const g=todo.get(key)
    todo.delete(key)
    return groupXML(g)
  })
  check(!todo.size,'缺少图例或标签的插入位置')
  return out
}
export function verifyGuides(xml,page,msg=''){
  const gs=groups(page)
  const found=(xml.match(/<p:grpSp>[\s\S]*?<\/p:grpSp>/g)||[]).filter(g=>/^<p:grpSp><p:nvGrpSpPr><p:cNvPr\b[^>]* name="(?:Figure labels|Legend) \d+"/.test(g))
  check(gs.length===found.length,msg+'分组数量不符')
  if(gs.length){
    const ids=new Set()
    for(const [token] of xml.matchAll(/<p:cNvPr\b[^>]*>/g)){
      const id=Number(token.match(/\bid="(\d+)"/)?.[1])
      check(Number.isSafeInteger(id)&&id>0&&!ids.has(id),msg+'分组对象编号缺失或重复')
      ids.add(id)
    }
  }
  gs.forEach((g,i)=>{
    const first=Number(found[i].match(/<p:cNvPr\b[^>]*\bid="(\d+)"/)?.[1])
    check(found[i]===groupXML(g,first),msg+'图例或标注的对象、符号、位置、图文样式不一致')
  })
  return new Set(gs.map(g=>g.name))
}
