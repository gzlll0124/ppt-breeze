// A spread can ease from the paper colour towards a chosen edge.
// This is the real slide background, not an animated, selectable overlay.
const angles={right:0,bottom:5400000,left:10800000,top:16200000}
const pt={left:'0% 50%',right:'100% 50%',top:'50% 0%',bottom:'50% 100%'}
const flip={left:'right',right:'left',top:'bottom',bottom:'top'}
export function parseSurface(input){
  if(input===undefined)return
  if(input===false)return false
  const err=()=>{throw Error('surface 需要六位颜色和有效方向。span、reach 与 strength 在 0.001 到 1 之间。')}
  if(!input||typeof input!=='object'||Array.isArray(input))err()
  const {edge='right',color,strength=1,span=1,reach=1,reason}=input
  if(Object.keys(input).some(k=>!['edge','color','strength','span','reach','reason'].includes(k)))err()
  if(typeof color!=='string'||!/^#?[A-F0-9]{6}$/i.test(color)||typeof edge!=='string'||!Object.hasOwn(angles,edge))err()
  if(![span,strength,reach].every(n=>Number.isFinite(n)&&n>=.001&&n<=1))err()
  if(reason!==undefined&&(typeof reason!=='string'||reason.length>480||!reason.trim()||/[\u0000-\u001f]/.test(reason)))err()
  return {edge,color:color.replace(/^#/,'').toUpperCase(),span,strength,...(reach<1?{reach}:{}),...(reason?{reason:reason.trim()}:{})}
}
const channels=v=>v.match(/../g).map(x=>parseInt(x,16))
const rgb=a=>a.map(x=>Math.round(x).toString(16).padStart(2,'0')).join('').toUpperCase()
const fade=(a,b,p)=>a.map((q,i)=>q*(1-p)+b[i]*p)
export function getSurface(raw,paper,mono){
  if(!raw)return
  const {edge,strength,span}=raw,from=channels(paper)
  let to=channels(raw.color)
  if(mono)to=Array(3).fill(.2126*to[0]+.7152*to[1]+.0722*to[2])
  const end=rgb(fade(from,to,strength))
  // Reach is measured inside the active span. It can bring the tint up
  // to the visible print edge, without ever laying paint on an image.
  const start=Math.round(1e5*(1-span))
  const finish=Math.max(start+1,Math.round(1e5*(1-span+span*(raw.reach??1))))
  return {edge,start,paper,end,...(finish<1e5?{finish}:{})}
}
export function colorAt(v,x,y){
  const k=({right:x,left:1-x,bottom:y,top:1-y})[v.edge]
  const f=Math.max(0,Math.min(1,(k*1e5-v.start)/((v.finish??1e5)-v.start)))
  return rgb(fade(channels(v.paper),channels(v.end),f))
}
function stops(v){
  return [[0,v.paper],...(v.start?[[v.start,v.paper]]:[]),...(v.finish?[[v.finish,v.end]]:[]),[100000,v.end]]
}
export function surfaceXml(v){
  const s=stops(v).map(([p,c])=>'<a:gs pos="'+p+'"><a:srgbClr val="'+c+'"/></a:gs>').join('')
  return '<p:bg><p:bgPr><a:gradFill rotWithShape="1"><a:gsLst>'+s+'</a:gsLst><a:lin ang="'+angles[v.edge]+'" scaled="0"/></a:gradFill><a:effectLst/></p:bgPr></p:bg>'
}
export function setBackground(xml,v){
  if(!v)return xml
  if(!xml.includes('<p:bg>'))throw Error('无法写入指定底色')
  return xml.replace(/<p:bg>[\s\S]*?<\/p:bg>/,surfaceXml(v))
}
export function backgroundSVG(plan,prefix){
  const v=plan.surface
  if(!v)return '<rect x="0" y="0" width="1280" height="720" fill="#'+plan.paper+'"/>'
  const id='wash-'+String(prefix).replace(/[^\w-]/g,'')+'-'+v.edge+'-'+v.paper+'-'+v.end+'-'+v.start+(v.finish?'-'+v.finish:'')
  const [x,y]=pt[flip[v.edge]].split(' '),[u,w]=pt[v.edge].split(' ')
  const s=stops(v).map(([p,c])=>'<stop offset="'+(p/1e5)+'" stop-color="#'+c+'"/>').join('')
  return '<defs><linearGradient id="'+id+'" x1="'+x+'" y1="'+y+'" x2="'+u+'" y2="'+w+'">'+s+'</linearGradient></defs><rect x="0" y="0" width="1280" height="720" fill="url(#'+id+')"/>'
}
export function checkBackground(xml,page,msg){
  const s=xml.match(/<p:bg>[\s\S]*?<\/p:bg>/g)||[]
  if(page.surface){
    if(s.length!==1||s[0]!==surfaceXml(page.surface))throw Error(msg+' 背景色、渐变范围或方向不一致')
  }else{
    if(s.some(t=>t.includes('<a:gradFill')))throw Error(msg+' 出现未指定渐变')
    const fill=s[0]?.match(/<a:solidFill>\s*<a:srgbClr val="([0-9A-Fa-f]{6})"\s*\/>\s*<\/a:solidFill>/)
    if(s.length!==1||fill?.[1].toUpperCase()!==page.paper)throw Error(msg+' 纸色与工作稿不一致')
  }
}
