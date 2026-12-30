// A node, its ink and its editable label share one shape. A link stores
// references, never cached absolute coordinates from an earlier layout.
import {contrast} from './colors.mjs'
import {textStyle,lineAdvance,planCaption,captionSVG} from './sketch-type.mjs'

const check=(ok,message)=>{if(!ok)throw Error('手绘示意 · '+message)}
const validId=id=>typeof id==='string'&&/^[\p{L}][\p{L}\p{N}_.-]{0,47}$/u.test(id)
const finite=(n,min,max)=>Number.isFinite(n)&&n>=min&&n<=max
const sides=['top','left','bottom','right'] // DrawingML rectangle site order
const normals=[[0,-1],[-1,0],[0,1],[1,0]]
const q=n=>Math.round(n*100)/100

// A conservative per-line estimate. Neither output wraps or shrinks text.
function span(text){
  let total=0
  for(const ch of text){
    if(/[iljI!.,:;|' ()\[\]]/.test(ch))total+=.42
    else if(/[MWwm@&]/.test(ch))total+=1.04
    else if(/[A-Z0-9]/.test(ch))total+=.8
    else if(/[a-z+/=?<>_-]/.test(ch))total+=.65
    else total+=1.04
  }
  return total
}
export function safeNode(raw,w,h,str,inherited){
  const {kind,id,at,size=26,focus,outline=true}=raw
  check(validId(id),'节点 id 须以字母或汉字开头，限 48 个字符')
  const style=textStyle(raw),message='节点 '+id+' 需要一至两行非空短文字，每行最多 42 个字符'
  check(typeof raw.text==='string'&&!/[\t\v\f\u0085\u2028\u2029]/u.test(raw.text),message)
  const lines=raw.text.split(/\r\n?|\n/u)
  check(lines.length<=2&&lines.every(line=>line.trim().length<=42),message)
  const clean=lines.map(line=>str(line,42))
  check(clean.every(Boolean),message)
  const text=clean.join('\n')
  check(focus===undefined||focus==='frame'||focus==='wash','节点 '+id+' 的 focus 只支持 frame 或 wash')
  check(typeof outline==='boolean'&&(outline||!focus),'节点 '+id+' 的 outline 应为布尔值，重点节点须保留轮廓')
  const tone=raw.tone??(focus==='frame'?'accent':'ink')
  const pen=raw.pen??(focus?2.9:1.85)
  check(finite(size,12,52)&&finite(pen,.7,8),'检查节点 '+id+' 的字号和线宽')
  const extra=(clean.length-1)*lineAdvance(size,style.textStyle??inherited)
  const printed=Math.max(...clean.map(span))*size
  const width=raw.width??Math.ceil(printed+size*(outline?1.4:.7)+pen)
  const height=raw.height??Math.ceil(size*2.35+pen+extra)
  const room=outline?Math.max(size*.4,pen*2+5):0
  check(finite(width,printed+room,w)&&finite(height,size*1.55+room*.5+extra,h),
    '节点 '+id+' 的框过小或超过画布，请缩短「'+text+'」或调整宽高')
  const margin=outline?pen/2:0
  check(Array.isArray(at)&&at.length===2&&finite(at[0],width/2+margin,w-width/2-margin)&&
    finite(at[1],height/2+margin,h-height/2-margin),'节点 '+id+' 的坐标或笔尖超出画布')
  return {kind,id,text,...style,at:[...at],width,height,size,tone,pen,...(focus?{focus}:{}),...(!outline?{outline}:{})}
}
export function safeLink(raw){
  const {kind,from,to,start,end,route='straight',arrow=true,tone='ink',pen=2.6}=raw
  check(validId(from)&&validId(to),'连线须用 from 和 to 指定节点 id')
  const name='连线 '+from+' → '+to+' '
  check(from!==to,name+'不可连接自身')
  check([start,end].every(side=>side===undefined||sides.includes(side)),name+'连接点只能用 top、left、bottom 或 right')
  check(route==='straight'||route==='elbow',name+'只支持 straight 或 elbow')
  check(typeof arrow==='boolean'&&finite(pen,.7,8),name+'检查箭头开关和线宽')
  check(!Object.hasOwn(raw,'points'),name+'端点由节点确定，请移除 points')
  check(raw.text==null&&raw.label==null,name+'分支说明请另写 kind 为 label 的文字')
  return {kind,from,to,...(start?{start}:{}),...(end?{end}:{}),route,arrow,tone,pen}
}
function anchor(n,index){
  const [x,y]=normals[index]
  return [n.at[0]+x*n.width/2,n.at[1]+y*n.height/2]
}
const opposite=i=>(i+2)%4
function facing(a,b,start,end){
  const p=anchor(a,start),q=anchor(b,end),dx=q[0]-p[0],dy=q[1]-p[1]
  const dot=i=>normals[i][0]*dx+normals[i][1]*dy
  // Prefer an approach perpendicular to both edges. A diagonal between
  // close corners can be clearer than a line grazing two opposite sides.
  const score=Math.min(dot(start),-dot(end))/Math.hypot(dx,dy)
  return {start,end,p,q,score}
}
function sites(u,a,b){
  if(u.start||u.end){
    const start=u.start?sides.indexOf(u.start):opposite(sides.indexOf(u.end))
    return facing(a,b,start,u.end?sides.indexOf(u.end):opposite(start))
  }
  const h=b.at[0]>a.at[0]?3:1,v=b.at[1]>a.at[1]?2:0
  if(u.route==='elbow')return facing(a,b,h,opposite(h))
  return [[h,h],[v,v],[h,v],[v,h]].map(([s,t])=>facing(a,b,s,opposite(t)))
    .sort((x,y)=>y.score-x.score)[0]
}
// Clip a straight segment to an expanded box. A third node must not hide
// any part of a link, even when it is drawn after the connector.
function hits(a,b,node,pad){
  let from=0,to=1
  for(const axis of [0,1]){
    const d=b[axis]-a[axis],center=node.at[axis]-a[axis]
    const r=(axis?node.height:node.width)/2+pad
    if(!d){
      if(Math.abs(center)>r)return false
      continue
    }
    const l=(center-r)/d,h=(center+r)/d
    from=Math.max(from,Math.min(l,h));to=Math.min(to,Math.max(l,h))
  }
  return from<=to
}
// Labels float independently. A near collision is a cue to check the
// rendered page, never a reason to invalidate a working presentation.
export function labelCollision(layers){
  const nodes=layers.filter(n=>n.kind==='node')
  if(!nodes.length)return
  const links=layers.filter(n=>n.kind==='link')
  for(const l of layers.filter(n=>n.kind==='label')){
    const box={at:l.at,width:Math.min(l.width,span(l.text)*l.size),height:l.size}
    const touches=nodes.some(n=>Math.abs(n.at[0]-l.at[0])<(n.width+box.width)/2&&
      Math.abs(n.at[1]-l.at[1])<(n.height+box.height)/2)
    if(touches||links.some(n=>n.points.slice(1).some((b,i)=>hits(n.points[i],b,box,n.pen/2))))return l.text
  }
}
function routeLink(u,nodes,[w,h]){
  const a=nodes.get(u.from),b=nodes.get(u.to),name='连线 '+u.from+' → '+u.to+' '
  check(a&&b,name+'找不到同一图内的节点 '+(!a?u.from:u.to))
  const elbow=u.route==='elbow'
  const {start,end,p,q,score}=sites(u,a,b)
  check(!elbow||(start%2===1&&end===opposite(start)),name+'横向折线须连接左右两条相对的边')
  check(score>0,name+'连接点朝向错误，线会穿过起点或终点')
  const mid=(p[0]+q[0])/2
  const points=elbow?[p,[mid,p[1]],[mid,q[1]],q]:[p,q]
  const length=elbow?Math.abs(q[0]-p[0])/2:Math.hypot(q[0]-p[0],q[1]-p[1])
  check(length>=(u.arrow?Math.max(14,u.pen*5):u.pen*2),name+'节点间隙过小，请为连线留出空间')
  for(const n of nodes.values())if(n!==a&&n!==b){
    check(!points.slice(1).some((v,i)=>hits(points[i],v,n,(u.pen+n.pen)/2)),name+'穿过节点 '+n.id+'，请调整布局或连接点')
  }
  const [x,y]=points.at(-2),angle=Math.atan2(q[1]-y,q[0]-x)
  const wing=d=>[q[0]-4.6*u.pen*Math.cos(angle+d),q[1]-4.6*u.pen*Math.sin(angle+d)]
  const head=u.arrow?[wing(-.43),q,wing(.43)]:[]
  const pad=u.pen/2
  check([...points,...head].every(([x,y])=>finite(x,pad,w-pad)&&finite(y,pad,h-pad)),name+'笔尖超出画布')
  return {start,end,points,head}
}
export function resolveRoutes(items,view){
  const nodes=new Map(),links=new Map()
  let marks=0
  for(const n of items)if(n.kind==='node'){
    check(!nodes.has(n.id),'重复的节点 id '+n.id)
    if(n.focus)check(++marks<=2,'每张图最多突出两个节点，请保留一条讲解主线')
    for(const v of nodes.values()){
      const margin=(v.pen+n.pen)/2
      check(Math.abs(n.at[0]-v.at[0])>=(n.width+v.width)/2+margin||
        Math.abs(n.at[1]-v.at[1])>=(n.height+v.height)/2+margin,
        '节点 '+v.id+' 和 '+n.id+' 的范围相交')
    }
    nodes.set(n.id,n)
  }
  for(const u of items)if(u.kind==='link')links.set(u,routeLink(u,nodes,view))
  return links
}

// Draw each half-edge independently, touching all four actual midpoint
// sites. The uneven outline and the retrace stay inside the shape box.
function border(n,seed){
  const {width:w,height:h}=n
  let state=seed+1
  for(const c of n.id)state=(Math.imul(state,31)+c.codePointAt(0))>>>0
  const random=()=>((state=(Math.imul(state,1664525)+1013904223)>>>0)/4294967296)
  const corner=()=>1+random()*2.2
  const points=[[0,h/2],[corner(),corner()],[w/2,0],[w-corner(),corner()],
    [w,h/2],[w-corner(),h-corner()],[w/2,h],[corner(),h-corner()],[0,h/2]]
  const path=[points[0]]
  for(let j=1;j<points.length;j++){
    const [x,y]=points[j-1],[u,v]=points[j],dx=u-x,dy=v-y
    const steps=Math.max(3,Math.ceil(Math.hypot(dx,dy)/8)),phase=random()*4
    for(let k=1;k<steps;k++){
      const f=k/steps
      const offset=Math.sin(Math.PI*f)*(.75+.55*Math.sin(6*f+phase)+.52*random())
      path.push([q(x+dx*f-(j%4<2?Math.sign(dy)*offset:0)),q(y+dy*f+(j%4>=2?Math.sign(dx)*offset:0))])
    }
    path.push(points[j])
  }
  if(n.focus!=='frame')return [path]
  // A second, shorter pass around the bottom corner, like a pen mark.
  const extra=path.slice(path.indexOf(points[5]),-1).map(([x,y])=>
    [q(4+x*(w-8)/w+random()-.5),q(4+y*(h-8)/h+random()-.5)])
  return [path,extra]
}
export function routeLayer(u,c,t,seed,links,inherited){
  check(contrast(c,t.paper)>=3,'请加深节点或连线的颜色 '+(u.id||u.from+' → '+u.to))
  if(u.kind==='link')return {...u,...links.get(u),color:c}
  const fill=u.focus==='wash'?t.highlight:t.paper
  const color=contrast(c,fill)>=4.5?c:t.ink
  return {...u,fill,...planCaption(u,t,inherited),color,stroke:c,paths:u.outline===false?[]:border(u,seed)}
}
export function routeSVG(n,esc){
  const path=pts=>'M'+pts.map(([x,y])=>q(x)+' '+q(y)).join(' L')
  if(n.kind==='link'){
    const head=n.head.length?' '+path(n.head):''
    return '<path d="'+path(n.points)+head+'" fill="none" stroke="#'+n.color+'" stroke-width="'+n.pen+'"/>'
  }
  const [x,y]=n.at
  let out='<g transform="translate('+(x-n.width/2)+' '+(y-n.height/2)+')">'
  for(const [i,pts] of n.paths.entries()){
    out+='<path d="'+path(pts)+(i?'':' Z')+'" stroke="#'+n.stroke+'" stroke-width="'+n.pen+'" fill="'+(i?'none':'#'+n.fill)+'"/>'
  }
  if(n.rows)return out+captionSVG(n,n.width/2,n.height/2,esc)+'</g>'
  const face=n.font==='KaiTi'?'KaiTi, STKaiti, Kaiti SC, serif':'Segoe Print, Comic Sans MS, cursive'
  return out+'<text x="'+n.width/2+'" y="'+q(n.height/2+n.size*.345)+'" text-anchor="middle" xml:space="preserve" font-family="'+face+'" font-size="'+n.size+'" font-weight="bold" fill="#'+n.color+'">'+esc(n.text)+'</text></g>'
}
