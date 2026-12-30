// Geometry is authored from the source, never guessed from a bitmap.
// DrawingML and the web preview share the exact same seeded pen strokes.
import {safeNode,safeLink,resolveRoutes,routeLayer,routeSVG} from './routes.mjs'
import {textStyle,planCaption,captionSVG} from './sketch-type.mjs'
import {contrast} from './colors.mjs'
const ok=(x,m)=>{if(!x)throw Error('手绘示意 · '+m)}
const num=(x,lo,hi)=>{ok(Number.isFinite(x)&&x>=lo&&x<=hi,'请核对坐标、尺寸与线宽');return x}
const rgb=/^#[A-F0-9]{6}$/i
const roles=['ink','muted','accent','line','paper','neutral','table']
const q=n=>Math.round(n*100)/100
function pair(v,w,h,pad=0){
  ok(Array.isArray(v)&&v.length===2,'坐标应为 [x, y]')
  return [num(v[0],pad,w-pad),num(v[1],pad,h-pad)]
}
export function safeSketch(raw,str){
  const alt=str(raw.alt,600),style=textStyle(raw)
  ok(alt&&typeof raw.alt==='string','写清图要解释的关系')
  const view=pair(raw.view,1600,1200),[w,h]=view
  ok(w>=60&&h>=60,'画布过小')
  ok(Array.isArray(raw.items)&&raw.items.length>0&&raw.items.length<=80,'每个示意图需要 1 至 80 个图元')
  const seed=num(raw.seed??29,0,999999)
  ok(Number.isInteger(seed),'种子须为整数')
  let vertices=0,ink=0
  const items=Array.from(raw.items,u=>{
    const {kind,tone='ink'}=u||{}
    ok(['stroke','arrow','dash','face','dot','ring','box','label','node','link'].includes(kind),'未知笔画类型')
    ok(typeof tone==='string'&&(roles.includes(tone)||rgb.test(tone)),'颜色应为色彩角色或 #RRGGBB')
    ok(u.textStyle===undefined||kind==='node'||kind==='label','textStyle 仅用于图、节点或标注')
    if(kind==='node')return safeNode(u,w,h,str,style.textStyle)
    if(kind==='link')return safeLink(u)
    if(kind==='label'){
      const at=pair(u.at,w,h),text=str(u.text,42),size=num(u.size??23,12,52)
      ok(typeof u.text==='string'&&text&&!/[\r\n\u0085\u2028\u2029]/u.test(u.text),'标注仅支持一行短文字')
      const units=Array.from(text).reduce((a,b)=>a+(/[\u2e80-\u9fff]/u.test(b)?1.08:/[A-Z0-9]/.test(b)?.84:.69),0)
      const width=num(u.width??Math.ceil((units+.4)*size),size, w)
      ok(units*size<=width*1.15&&at[0]>=width/2&&at[0]+width/2<=w&&at[1]>=size*.84&&at[1]+size*.84<=h,'标注过长或超出画布 '+text)
      return {kind,at,tone,size,width,text,...textStyle(u)}
    }
    const pen=num(u.pen??2.6,.7,8)
    if(['dot','ring','box'].includes(kind)){
      const size=num(u.size??20,6,180)
      return {kind,tone,pen,size,at:pair(u.at,w,h,size/2+pen+2)}
    }
    const min=kind==='face'?3:2
    ok(Array.isArray(u.points)&&u.points.length>=min&&u.points.length<=40,'路径的顶点数不正确')
    const points=Array.from(u.points,v=>pair(v,w,h,pen+4))
    vertices+=points.length
    for(let j=1;j<points.length;j++){
      const n=Math.hypot(points[j][0]-points[j-1][0],points[j][1]-points[j-1][1])
      ok(n>=2,'相邻顶点重合或距离太小')
      ink+=n
      if(kind==='arrow'&&j===points.length-1)ok(n>=14,'箭身太短')
    }
    if(kind==='face')ok(points.length<=16,'请简化着色区域')
    ok(vertices<=210&&ink<=14000,'请减少路径或拆图')
    return {kind,tone,pen,points}
  })
  ok(items.filter(p=>p.kind==='face').length<=5&&items.some(p=>p.kind!=='label'),'示意图需要笔画，着色区域不超过五个')
  resolveRoutes(items,view)
  return {alt,seed,view,items,...style}
}
function ink(p,t){
  let state=p.seed||17
  const rnd=()=>((state=(Math.imul(1664525,state)+1013904223)>>>0)/4294967296-.5)*2
  const layers=[]
  function push(paths,color,weight,fill=null,kind){
    if(!paths.length)return
    const geom=paths.map(path=>path.map(([x,y])=>{
      ok(x>=0&&x<=p.view[0]&&y>=0&&y<=p.view[1],'箭头或笔尖超出画框')
      return [q(x),q(y)]
    }))
    layers.push({geom,color,weight:q(weight),fill,...(kind?{kind}:{})})
  }
  function tint(c,share){
    return c.match(/../g).map(s=>Math.round(255-(255-parseInt(s,16))*share).toString(16).padStart(2,'0')).join('').toUpperCase()
  }
  function edge(a,b,s=1){
    const [x,y]=a,dx=b[0]-x,dy=b[1]-y,d=Math.hypot(dx,dy)
    if(d<1)return [a,b]
    const n=Math.max(3,Math.ceil(d/6)),wave=Math.min(d/95,1.9)*s*rnd(),phase=rnd()*3
    return Array.from({length:n+1},(_,k)=>{
      const f=k/n
      const o=k>0&&k<n?Math.sin(f*Math.PI)*(wave+Math.sin(f*7+phase)*.65*s+.29*s*rnd()):0
      return [x+f*dx-o*dy/d,y+f*dy+o*dx/d]
    })
  }
  const chain=points=>points.slice(1).flatMap((b,i)=>edge(points[i],b).slice(i?1:0))
  function hatch(pts,c){
    // Clip parallel strokes to the authored polygon, including concave faces.
    const [width,height]=p.view
    const slope=.63,lines=[],soft=[]
    for(let i=0;i<width*slope+height;i+=6.5+rnd()*1.15){
      const xs=[]
      for(let j=0;j<pts.length;j++){
        const a=pts[j],b=pts[(j+1)%pts.length],lo=a[1]+slope*a[0],hi=b[1]+slope*b[0]
        if((lo<=i&&hi>i)||(hi<=i&&lo>i))xs.push(a[0]+(i-lo)/(hi-lo)*(b[0]-a[0]))
      }
      xs.sort((a,b)=>a-b)
      for(let j=1;j<xs.length;j+=2){
        const l=xs[j-1]+3+rnd()*2.2,r=xs[j]-3+rnd()*2.2
        if(r-l<5)continue
        const seg=edge([l,i-l*slope],[r,i-r*slope],.78)
        lines.push(seg)
        if(rnd()>.33)soft.push(seg.map(([x,y])=>[x,y+1.7]))
      }
    }
    push(lines,tint(c,.34),1.48)
    push(soft,tint(c,.22),1.04)
  }
  const links=resolveRoutes(p.items,p.view)
  for(const u of p.items){
    const c=rgb.test(u.tone)?(t.mono?t.muted:u.tone.slice(1).toUpperCase()):t[u.tone]
    const {kind,pen,points}=u
    if(kind==='node'||kind==='link'){
      layers.push(routeLayer(u,c,t,p.seed,links,p.textStyle))
    }else if(kind==='label'){
      const caption=planCaption(u,t,p.textStyle)
      const color=(p.textStyle||u.textStyle)&&contrast(c,t.paper)<4.5?t.ink:c
      layers.push({...u,...caption,color})
    }else if(kind==='face'){
      const polygon=[...points,points[0]]
      push([chain(polygon)],c,0,tint(c,.115))
      hatch(points,c)
      push([chain(polygon)],c,pen)
      push([chain(polygon)],c,pen*.4)
    }else if(kind==='dot'||kind==='ring'||kind==='box'){
      const [x,y]=u.at,r=u.size/2
      const outline=()=>{
        if(kind==='box'){
          const ps=[[-1,-1],[1,-1],[1,1],[-1,1]].map(([a,b])=>[x+r*a+rnd()*1.25,y+r*b+rnd()*1.25])
          return chain([...ps,ps[0]])
        }
        const pts=Array.from({length:28},(_,j)=>{
          const a=j*Math.PI/14,d=r+Math.sin(3*a)*.43+rnd()*.44
          return [x+d*Math.cos(a),y+d*Math.sin(a)]
        })
        return [...pts,pts[0]]
      }
      push([outline()],c,pen,kind==='dot'?c:t.paper)
      if(kind!=='dot')push([outline()],c,pen*.46)
    }else if(kind==='dash'){
      const strokes=[]
      for(let j=1;j<points.length;j++){
        const [x,y]=points[j-1],dx=points[j][0]-x,dy=points[j][1]-y,d=Math.hypot(dx,dy)
        const pos=f=>[x+f*dx/d+rnd()*.62,y+f*dy/d+rnd()*.62]
        for(let z=0;z<d-2;z+=13+rnd()*1.6)strokes.push(edge(pos(z),pos(Math.min(d,z+7+rnd())),.48))
      }
      push(strokes,c,pen,null,kind)
    }else{
      const path=chain(points)
      push([path],c,pen,null,kind)
      if(kind==='arrow'){
        const [x,y]=points.at(-1),[a,b]=points.at(-2),angle=Math.atan2(y-b,x-a),len=11+pen*1.6
        const wing=v=>[x-len*Math.cos(angle+v),y-len*Math.sin(angle+v)]
        push([chain([wing(-.43),[x,y],wing(.5)])],c,pen)
      }
    }
  }
  return layers
}
export function planSketch(p,t,id){
  const [X,Y,W,H]=p.rect,[w,h]=p.view,s=Math.min(W/w,H/h)
  const v={type:'sketch',name:'Sketch '+id,alt:p.alt,x:X+(W-w*s)/2,y:Y+(H-h*s)/2,w:w*s,h:h*s,scale:s,layers:ink(p,t)}
  for(const a of v.layers)if(a.text)ok(a.size*s>=13,'请放大标注或整个示意图')
  return v
}
const escape=s=>String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;')
export function sketchSVG(v){
  let out='<g transform="translate('+v.x+' '+v.y+') scale('+v.scale+')" stroke-linejoin="round" stroke-linecap="round"><title>'+escape(v.alt)+'</title>'
  for(const a of v.layers){
    if(a.kind==='node'||a.kind==='link'){
      out+=routeSVG(a,escape)
      continue
    }
    if(a.rows){
      out+=captionSVG(a,a.at[0],a.at[1],escape)
      continue
    }
    if(a.text){
      out+='<text x="'+a.at[0]+'" y="'+q(a.at[1]+a.size*.345)+'" text-anchor="middle" font-family="'+a.font+', cursive" font-size="'+a.size+'" font-weight="bold" fill="#'+a.color+'">'+escape(a.text)+'</text>'
      continue
    }
    const d=a.geom.map(pts=>'M'+pts.map(p=>p.join(' ')).join(' L')+(a.fill?' Z':'')).join(' ')
    out+='<path d="'+d+'" stroke="'+(a.weight?'#'+a.color:'none')+'" stroke-width="'+a.weight+'" fill="'+(a.fill?'#'+a.fill:'none')+'"/>'
  }
  return out+'</g>'
}
