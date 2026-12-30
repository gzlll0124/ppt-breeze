// Probe only expected regions of a horizontal dot plot in an exported PNG.
// Keep coordinates, never workbook values, series names, pixels or OCR text.
import {intervalProbes} from './interval.mjs'

export function intervalMetrics(nodes,t){
  const v=nodes.find(n=>n.type==='interval')
  if(!v)return
  try{
    return intervalProbes(v,t).map(({i,x,y,x0,x1,left,right,rad,side,dx,width,room,step})=>
      ({i,x,y,x0,x1,left,right,rad,side,dx,width,room,step}))
  }catch{
    // Invalid geometry is handled by the chart writer. Never guess a frame.
  }
}

function valid(p,i){
  if(!p||p.i!==i||!['l','r','t'].includes(p.side))return false
  const {x,y,x0,x1,left,right,rad,dx,width,room,step}=p
  return [x,y,x0,x1,left,right,rad,dx,width,room,step].every(Number.isFinite)&&
    room>=40&&x0-room>=-.1&&x1<=1280.1&&x1-x0>=200&&x0<=left+.1&&left<=x&&x<=right&&right<=x1+.1&&
    rad>=4&&rad<=12&&step>=30&&step<=360&&y-step/2>=-.1&&y+step/2<=720.1&&
    width>=12&&width<=1280&&Math.abs(dx)<=1280
}

// Register against compact marks at the predicted centres. A blank page,
// a dark patch, a marginal crop or a grid alone does not anchor the rows.
function anchored(dark,{x,y,rad}){
  let center=0,rim=0
  for(let i=-2;i<=2;i++){
    for(let j=-2;j<=2;j++)if(dark(x+rad*i/4,y+rad*j/4))center++
    for(const sign of [-1,1])if(dark(x+rad*i/2,y+sign*rad*1.45))rim++
  }
  return center>=17&&rim<=2
}

export function intervalInk(dark,rows,scale){
  if(!Number.isFinite(scale)||scale<.5||!Array.isArray(rows)||rows.length<2||rows.length>10||!rows.every(valid))return
  const points=rows.filter(p=>anchored(dark,p))
  if(points.length<Math.max(2,Math.ceil(rows.length*2/3)))return
  const empty=(x0,y0,x1,y1)=>{
    if(x1-x0<5||y1-y0<5)return false
    // One small glyph is enough to defer to a human. Light grid lines
    // and the common reference band are below the contrast threshold.
    let mass=0
    for(let y=Math.ceil(y0);y<y1;y++)for(let x=Math.ceil(x0);x<x1;x++)
      if(dark(x+.5,y+.5)&&++mass>=4)return false
    return true
  }
  const labels=[],readings=[],bars=[]
  let sampledBars=0
  for(const p of points){
    const {i,x,y,x0,x1,left,right,rad,side,dx,width,room,step}=p
    const h=Math.min(19,step*.44)
    if(empty(x0-room+1,y-h,Math.min(x0-4,x-rad-3),y+h))labels.push(i+1)
    // Side labels can shift towards the marker if a viewer ignores the
    // native label offset. Look beyond the whisker and above/below it.
    const top=side==='t',dir=side==='r'?1:-1
    const start=x+dx+dir*(rad+8),end=start+dir*(width+6)
    const a=top?x+dx-width*.6:Math.min(start,end)-6
    const b=top?x+dx+width*.6:Math.max(start,end)+6
    const xa=Math.max(x0,a),xb=Math.min(x1,b)
    const blank=top?empty(xa,y-Math.min(49,step*.49),xb,y-rad-4):empty(xa,y-h,xb,y+h)
    if(blank){
      const lo=Math.max(x0,Math.min(a,x-width)),hi=Math.min(x1,Math.max(b,x+width))
      const gap=rad+1.5
      if(empty(lo,y-h,hi,y-gap)&&empty(lo,y+gap,hi,y+h))readings.push(i+1)
    }
    // Resolve each arm outside the marker and end caps. A zero half-width
    // or two very short arms can legitimately look like a single dot.
    const span=Math.min(x-left,right-x)-rad-6
    if(span<8||span*scale<6)continue
    sampledBars++
    if(empty(left+2,y-4,x-rad-4,y+4)&&empty(x+rad+4,y-4,right-2,y+4))bars.push(i+1)
  }
  return {rows:rows.length,points:points.length,sampledBars,blank:{labels,readings,bars}}
}

export function intervalNote(sample,page){
  if(!sample?.blank)return
  const {points,rows,blank:{labels,readings,bars}}=sample
  // A solitary short label may leave very little ink. Empty arms on both
  // sides of a long interval or missing labels over several rows warrant review.
  if(!bars.length&&labels.length<2&&readings.length<2&&!readings.some(i=>labels.includes(i)))return
  const regions=new Map()
  for(const [ids,what] of [[labels,'行名区'],[readings,'读数区'],[bars,'误差棒两侧']]){
    if(!ids.length)continue
    const key=ids.length===rows?'各行':'第 '+ids.join('、')+' 行'
    if(!regions.has(key))regions.set(key,[])
    regions.get(key).push(what)
  }
  const where=[...regions].map(([row,fields])=>row+'的'+fields.join('、')).join('，')
  return {page,priority:'P1',track:'logic',code:'interval-ink',source:'放映图取样',where:'点图显示完整性',
    evidence:'原稿共 '+rows+' 行，放映图在 '+points+' 行的点位附近有笔迹。'+where+'未采到明显笔迹。',
    impact:'标注或误差棒可能在放映时丢失或移位，影响对组别、读数和误差范围的判断。',
    fix:'在交付端放大原页，逐行核对名称、数值、单位和误差棒。若有缺失，换用能完整显示的版本，重新导出并复看。'}
}
