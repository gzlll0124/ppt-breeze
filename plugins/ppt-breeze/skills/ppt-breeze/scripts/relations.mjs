// A small, explicitly positioned undirected graph. A diagram describes
// neighbourhoods, not a gate schedule, timing, distance or measured data.
import {esc,units} from './model.mjs'
import {tint,contrast} from './colors.mjs'
import {resolveFaces} from './voices.mjs'
import {typeSets} from './type.mjs'

const check=(ok,msg)=>{if(!ok)throw Error('关系图 · '+msg)}
const id=s=>typeof s==='string'&&/^[\p{L}][\p{L}\p{N}_.-]{0,47}$/u.test(s)
const copy=(s,limit)=>typeof s==='string'&&s.trim().length>0&&s.length<=limit&&
  !/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069\ud800-\udfff\ufffe\uffff]/u.test(s)
const number=(v,lo,hi)=>Number.isFinite(v)&&v>=lo&&v<=hi
const fields=(o,keys)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).every(k=>keys.includes(k))
const pad=node=>node.marker?10:1.5
const half=(node,i)=>(i===0&&node.shape==='box'?node.width:node.diameter)/2+pad(node)

// Reject a line that could be read as an extra adjacency. A crossing
// between two edges remains a visual decision for the author.
function through(a,b,node){
  const p=a.at.map((x,i)=>x-node.at[i]),d=a.at.map((x,i)=>b.at[i]-x)
  if(node.shape==='circle'){
    const t=Math.max(0,Math.min(1,-(p[0]*d[0]+p[1]*d[1])/(d[0]**2+d[1]**2)))
    return Math.hypot(p[0]+t*d[0],p[1]+t*d[1])<half(node,0)+2
  }
  let low=0,high=1
  for(let i=0;i<2;i++){
    const h=half(node,i)+2
    if(!d[i]){if(Math.abs(p[i])>=h)return false;continue}
    const u=(-h-p[i])/d[i],v=(h-p[i])/d[i]
    low=Math.max(low,Math.min(u,v));high=Math.min(high,Math.max(u,v))
  }
  return low<high
}
export function safeRelations(p){
  const {rect,alt,size=26,diameter=62}=p
  check(id(p.id)&&copy(alt,500),'请提供 id 和能说明连接关系的 alt')
  check(Array.isArray(rect)&&rect.length===4&&Array.from(rect).every(Number.isFinite)&&
    rect[0]>=0&&rect[1]>=0&&rect[2]>0&&rect[3]>0&&rect[0]+rect[2]<=1280&&rect[1]+rect[3]<=720,'请核对图的区域')
  check(number(size,16,42)&&number(diameter,28,200),'size 为 16 至 42，diameter 为 28 至 200')
  const fs=Math.round(size*1.5)/1.5
  check(Array.isArray(p.vertices)&&p.vertices.length>=2&&p.vertices.length<=24,'请提供 2 至 24 个节点')
  const used=new Map()
  const vertices=Array.from(p.vertices,v=>{
    check(fields(v,['id','label','at','shape','tone','focus','marker','diameter','width']),'请核对节点字段')
    const {id:key,at,shape='circle',tone='accent',focus=false,diameter:d=diameter,marker}=v
    check(id(key)&&!used.has(key)&&copy(v.label,48),'节点需要唯一 id 和单行短标签 label')
    check(['circle','square','box'].includes(shape)&&['accent','warm','muted','ink'].includes(tone),'请核对节点形状和颜色角色')
    check(typeof focus==='boolean'&&(marker===undefined||marker==='ring'),'focus 用布尔值，marker 可用 ring')
    check(number(d,28,200)&&(shape==='box'||v.width===undefined),'请核对直径，只有 box 能另设 width')
    check(Array.isArray(at)&&at.length===2&&Array.from(at).every(Number.isFinite),'at 要用区域内的中心坐标 [x,y]')
    const label=v.label.trim(),measure=(units(label)+.18)*fs
    const node={id:key,label,at:[...at],shape,tone,focus,diameter:d,...(marker?{marker}:{})}
    if(shape==='box'){
      node.width=v.width===undefined?Math.max(d,Math.ceil(measure+18)):v.width
      check(number(node.width,28,640),'box 宽度为 28 至 640')
    }
    const space=shape==='circle'?Math.sqrt(Math.max(0,(d-4)**2-fs**2)):(node.width??d)-8
    check(measure<=space&&d>=fs*1.3,key+' 标签过长，请缩短、增大节点或改用 box')
    check(at.every((v,i)=>v>=half(node,i)&&v+half(node,i)<=rect[i+2]),key+' 的节点或标记超出图内范围')
    for(const prev of used.values()){
      const gap=at.map((v,i)=>Math.abs(v-prev.at[i]))
      const overlap=shape==='circle'&&prev.shape==='circle'
        ?Math.hypot(...gap)<half(node,0)+half(prev,0)+2
        :gap.every((v,i)=>v<half(node,i)+half(prev,i)+2)
      check(!overlap,prev.id+' 与 '+key+' 重叠或太近')
    }
    used.set(key,node)
    return node
  })
  check(Array.isArray(p.edges)&&p.edges.length>0&&p.edges.length<=48,'请提供 1 至 48 条连接')
  const pairs=new Set()
  const edges=Array.from(p.edges,e=>{
    check(Array.isArray(e)?e.length===2:fields(e,['from','to','focus']),'边需要两个端点，可选 focus')
    const {from,to,focus=false}=Array.isArray(e)?{from:e[0],to:e[1]}:e
    check(used.has(from)&&used.has(to)&&from!==to&&typeof focus==='boolean','端点需指向两个不同的已有节点，focus 用布尔值')
    const pair=[from,to].sort().join('/')
    check(!pairs.has(pair),pair+' 的连接重复')
    pairs.add(pair)
    for(const n of vertices)if(n.id!==from&&n.id!==to)
      check(!through(used.get(from),used.get(to),n),pair+' 的连线穿过 '+n.id+'，请调整节点位置')
    return {from,to,focus}
  })
  return {alt:alt.trim(),size:fs,diameter,vertices,edges}
}

export function planRelations(p,t,index){
  const [x,y,w,h]=p.rect,faces=resolveFaces(t,typeSets)
  const colors={accent:t.accent,warm:t.mono?t.ink:'B54A1B',ink:t.ink,muted:t.muted}
  const vertices=p.vertices.map(n=>{
    const cx=x+n.at[0],cy=y+n.at[1],color=colors[n.tone]
    const weak=n.tone==='muted',fill=n.focus?color:tint(color,t.paper,weak?.96:.90)
    const edge=n.focus?color:tint(color,t.paper,weak?.4:.20)
    const ink=n.focus?'FFFFFF':tint(color,t.ink,.24)
    const cjk=/[\u3000-\u9fff\uf900-\ufaff]/u.test(n.label)
    const font=faces?.body[cjk?0:1]||(cjk?'Microsoft YaHei':'Calibri')
    return {...n,cx,cy,w:n.width??n.diameter,h:n.diameter,fill,edge,font,
      ink:contrast(ink,fill)>=4.5?ink:t.ink}
  })
  const byId=new Map(vertices.map(v=>[v.id,v]))
  const quiet=vertices.some(v=>v.focus)||p.edges.some(e=>e.focus)
  const edges=p.edges.map(e=>{
    const a=byId.get(e.from),b=byId.get(e.to)
    return {...e,x:a.cx,y:a.cy,u:b.cx,v:b.cy,stroke:e.focus?4:2.4,
      color:e.focus?t.accent:tint(t.muted,t.paper,quiet?.58:.28)}
  })
  return {type:'relations',name:'Relations '+index,x,y,w,h,alt:p.alt,vertices,edges,fs:p.size,ring:t.number||t.ink,
    lang:t.language==='en'?'en-US':'zh-CN'}
}

const shapes={circle:'ellipse',square:'roundRect',box:'rect'}
export function relationsSVG(v){
  let out='<g role="img" aria-label="'+esc(v.alt)+'">'
  for(const a of v.edges)out+='<line x1="'+a.x+'" y1="'+a.y+'" x2="'+a.u+'" y2="'+a.v+'" stroke="#'+a.color+'" stroke-width="'+a.stroke+'"/>'
  for(const n of v.vertices){
    const shape=(r,style)=>n.shape==='circle'
      ?'<circle cx="'+n.cx+'" cy="'+n.cy+'" r="'+(n.w/2+r)+'" '+style+'/>'
      :'<rect x="'+(n.cx-n.w/2-r)+'" y="'+(n.cy-n.h/2-r)+'" width="'+(n.w+2*r)+'" height="'+(n.h+2*r)+'" rx="'+(n.shape==='square'?(n.w+2*r)/6:0)+'" '+style+'/>'
    out+=shape(0,'fill="#'+n.fill+'" stroke="#'+n.edge+'" stroke-width="2"')
    if(n.marker)out+=shape(8,'fill="none" stroke="#'+v.ring+'" stroke-width="2" stroke-dasharray="8 6"')
    out+='<text x="'+n.cx+'" y="'+(n.cy+v.fs*.34)+'" text-anchor="middle" font-family="'+esc(n.font)+',sans-serif" font-size="'+v.fs+'" font-weight="700" fill="#'+n.ink+'">'+esc(n.label)+'</text>'
  }
  return out+'</g>'
}
const emu=x=>Math.round(x*9525)
const fill=c=>c?'<a:solidFill><a:srgbClr val="'+c+'"/></a:solidFill>':'<a:noFill/>'
function frame(x,y,w,h,group=false,flip=false){
  const off=' x="'+emu(x)+'" y="'+emu(y)+'"/>',ext=' cx="'+emu(w)+'" cy="'+emu(h)+'"/>'
  return '<a:xfrm'+(flip?' flipV="1"':'')+'><a:off'+off+'<a:ext'+ext+(group?'<a:chOff'+off+'<a:chExt'+ext:'')+'</a:xfrm>'
}
function label(n,v){
  const face=esc(n.font)
  return '<p:txBody><a:bodyPr anchor="ctr" wrap="none" lIns="0" rIns="0" tIns="0" bIns="0"><a:noAutofit/></a:bodyPr><a:lstStyle/>'+
    '<a:p><a:pPr algn="ctr" marL="0" indent="0"><a:spcBef><a:spcPts val="0"/></a:spcBef><a:spcAft><a:spcPts val="0"/></a:spcAft><a:buNone/></a:pPr>'+
    '<a:r><a:rPr lang="'+v.lang+'" sz="'+Math.round(v.fs*75)+'" b="1">'+fill(n.ink)+'<a:latin typeface="'+face+'"/><a:ea typeface="'+face+'"/></a:rPr><a:t>'+esc(n.label)+'</a:t></a:r></a:p></p:txBody>'
}
// Edges sit behind opaque vertices. The source holds the graph, while
// PowerPoint retains ordinary editable lines and labelled shapes.
export function relationsXML(v,first=0){
  let next=first
  const tag=(suffix,alt='')=>'<p:cNvPr id="'+next+++'" name="'+v.name+suffix+'"'+(alt?' descr="'+esc(alt)+'"':'')+'/>'
  let out='<p:grpSp><p:nvGrpSpPr>'+tag('',v.alt)+'<p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr>'+frame(v.x,v.y,v.w,v.h,true)+'</p:grpSpPr>'
  const draw=(suffix,bounds,shape,c,ink,stroke,dash=false,body='')=>{
    out+='<p:sp><p:nvSpPr>'+tag(suffix)+'<p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>'+bounds+
      '<a:prstGeom prst="'+shape+'"><a:avLst/></a:prstGeom>'+fill(c)+'<a:ln w="'+emu(stroke)+'">'+fill(ink)+
      (dash?'<a:prstDash val="dash"/>':'')+'</a:ln></p:spPr>'+body+'</p:sp>'
  }
  for(const {from,to,x,y,u,v:z,color,stroke} of v.edges){
    draw(' link '+from+' '+to,frame(Math.min(x,u),Math.min(y,z),Math.abs(u-x),Math.abs(z-y),false,(u-x)*(z-y)<0),'line',null,color,stroke)
  }
  for(const n of v.vertices){
    const box=r=>frame(n.cx-n.w/2-r,n.cy-n.h/2-r,n.w+2*r,n.h+2*r)
    draw(' node '+n.id,box(0),shapes[n.shape],n.fill,n.edge,2,false,label(n,v))
    if(n.marker)draw(' mark '+n.id,box(8),shapes[n.shape],null,v.ring,2,true)
  }
  return out+'</p:grpSp>'
}
export function installRelations(xml,page){
  const pending=new Map(page.nodes.filter(n=>n.type==='relations').map(n=>[n.name,n]))
  if(!pending.size)return xml
  const out=xml.replace(/<p:sp>[\s\S]*?<\/p:sp>/g,sp=>{
    const name=sp.match(/<p:cNvPr\b[^>]*\bname="(Relations \d+)"/)?.[1]
    if(!pending.has(name))return sp
    const v=pending.get(name)
    pending.delete(name)
    return relationsXML(v)
  })
  check(!pending.size,'缺少应写入的分组')
  return out
}
export function verifyRelations(xml,page,msg=''){
  const expected=page.nodes.filter(n=>n.type==='relations')
  const found=(xml.match(/<p:grpSp>[\s\S]*?<\/p:grpSp>/g)||[]).filter(g=>/^<p:grpSp><p:nvGrpSpPr><p:cNvPr\b[^>]* name="Relations \d+"/.test(g))
  check(found.length===expected.length,msg+'分组数量不符')
  const ids=new Set()
  if(expected.length)for(const [tag] of xml.matchAll(/<p:cNvPr\b[^>]*>/g)){
    const key=Number(tag.match(/\bid="(\d+)"/)?.[1])
    check(Number.isSafeInteger(key)&&key>0&&!ids.has(key),msg+'图组所在页的对象 id 缺失或重复')
    ids.add(key)
  }
  expected.forEach((n,i)=>{
    const first=Number(found[i].match(/<p:cNvPr\b[^>]*\bid="(\d+)"/)?.[1])
    check(Number.isSafeInteger(first)&&first>0&&found[i]===relationsXML(n,first),msg+'连接、标签或位置与工作稿不符')
  })
  return new Set(expected.map(n=>n.name))
}
