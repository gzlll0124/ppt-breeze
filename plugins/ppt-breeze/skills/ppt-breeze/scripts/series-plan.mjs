import {resolveFaces} from './voices.mjs'
// Chart coordinates are relative to the native graphicFrame. The legend,
// title and selective labels travel with the series when the chart moves.
import {esc,units} from './model.mjs'
import {typeSets} from './type.mjs'
import {contrast} from './colors.mjs'
import {seriesNumber} from './series.mjs'

const px=pt=>pt*4/3
const cn=/[\u3000-\u9fff]/
const check=(ok,message)=>{if(!ok)throw Error('多系列图表，'+message)}
const fmt=n=>+n.toFixed(4)
const format=(d,unit='')=>'0'+(d?'.'+'0'.repeat(d):'')+(unit?'"'+unit+'"':'')
function yAxis(c){
  const step=(c.max-c.min)/c.steps
  const ticks=Array.from({length:c.steps+1},(_,i)=>i===c.steps?c.max:c.min+step*i)
  for(let d=0;d<=6;d++){
    const labels=ticks.map(v=>seriesNumber(v,d))
    if(new Set(labels).size!==ticks.length)continue
    if(ticks.every((v,i)=>Math.abs(v-Number(labels[i]))<=step*(d<2?1e-9:.015))){
      const suffix=c.unit==='%'?'%':''
      return {step,ticks,labels:labels.map(s=>s+suffix),format:format(d,suffix)}
    }
  }
  throw Error('多系列图表的刻度过密，请调整单位或区间数')
}
function assignInks(t,focus,count){
  // Avoid a near-duplicate when the user changes the accent. Marks also
  // differ by shape, so a printed line does not rely on hue alone.
  const distance=(a,b)=>Math.hypot(...[0,2,4].map(i=>parseInt(a.slice(i,i+2),16)-parseInt(b.slice(i,i+2),16)))
  const pool=t.mono?['878787','515151','6D6D6D']:['748597','987251','38796E','785C83','49576B','886170']
  const inks=[t.accent]
  for(const color of pool)if(t.mono||inks.every(v=>distance(v,color)>=62))inks.push(color)
  for(const color of pool)if(!inks.includes(color))inks.push(color)
  let next=0
  return Array.from({length:count},(_,i)=>{
    const k=i===focus?0:++next
    return {color:inks[k],mark:['circle','square','diamond','triangle'][k],focus:i===focus}
  })
}
function intersects(a,b,box){
  const dx=b.x-a.x,dy=b.y-a.y,w=box.rx+3,h=box.ry+3
  return Math.abs((a.x-box.x)*dy-(a.y-box.y)*dx)<w*Math.abs(dy)+h*Math.abs(dx)&&
    Math.min(a.x,b.x)<box.x+w&&Math.max(a.x,b.x)>box.x-w&&
    Math.min(a.y,b.y)<box.y+h&&Math.max(a.y,b.y)>box.y-h
}
function position(g,w,h,t){
  const {groups,left,top,bh,labelSize,barWidth,zero}=g
  const points=groups.flatMap(s=>s.points)
  const placed=[]
  const close=(a,b,dx,dy)=>Math.abs(a.x-b.x)<a.rx+dx&&Math.abs(a.y-b.y)<a.ry+dy
  for(const p of points.filter(v=>v.label)){
    const s=groups[p.j]
    const higher=points.filter(v=>v.i===p.i&&v.y<p.y).length>=groups.length/2
    const options=barWidth?['outEnd','inEnd']:higher?['b','t','r','l']:['t','b','r','l']
    const valid=[]
    const sizes=labelSize>12?[labelSize,12.5,11.5]:[labelSize,11.5]
    for(const size of sizes)for(const pos of options){
      const rx=Math.ceil(units(p.label)*px(size)*.54+3),ry=Math.ceil(px(size)*.62)
      const inward=pos==='inEnd'
      if(inward&&(barWidth<2*rx+4||Math.abs(zero-p.y)<2*ry+11))continue
      const vx=pos==='l'?-1:pos==='r'?1:0
      const vy=barWidth?(p.value<0?1:-1)*(inward?-1:1):pos==='t'?-1:pos==='b'?1:0
      const ox=p.x+vx*(rx+12),oy=p.y+vy*(ry+(barWidth?6:12))
      // A short horizontal nudge must leave a column label anchored over
      // its own bar. Line endpoints can also use the outer plot margins.
      const nudge=barWidth?Math.min(16,barWidth*.46):Math.min(rx*.5,12)
      const outward=p.j<(groups.length-1)/2?-1:1
      const offsets=inward?[0]:[0,.5,-.5,1,-1].map(v=>v*nudge*outward)
      for(const shift of offsets)for(const lift of barWidth&&!inward?[0,8,16]:[0]){
        const x=ox+(vx?0:shift),y=oy+(vx?shift:vy*lift)
        const b={x,y,rx,ry,pos,size,dx:+((x-ox)/w).toFixed(6),dy:+((y-oy)/h).toFixed(6),
          color:inward?(contrast(t.paper,s.color)>=4.5?t.paper:t.ink):s.focus?t.accent:t.ink}
        if(x-rx<left-2||x+rx>w-2||y-ry<g.headBottom||y+ry>top+bh+g.below)continue
        if(placed.some(q=>close(b,q,q.rx+6,q.ry+5)))continue
        if(!barWidth&&points.some(q=>close(b,q,8,8)))continue
        const obscures=barWidth?points.some(q=>p!==q&&Math.abs(x-q.x)<rx+barWidth/2+1&&
          Math.max(zero,q.y)>y-ry&&Math.min(zero,q.y)<y+ry):
          groups.some(o=>o.points.slice(1).some((z,i)=>intersects(o.points[i],z,b)))
        if(obscures)continue
        const score=(labelSize-size)*5+options.indexOf(pos)*4+Math.abs(shift)*.5+lift
        valid.push({...b,score})
      }
    }
    const best=valid.sort((a,b)=>a.score-b.score)[0]
    check(best,'「'+s.name+'」第 '+(p.i+1)+' 个读数会遮挡其他数据，请放宽图表、调整坐标范围或精简 labelsAt')
    placed.push(best)
    p.labelBox=best
  }
}
export function planSeries(c,t,x,y,w,h){
  const compact=w<600||h<335
  const family=resolveFaces(t,typeSets)
  const titleSize=compact?14:17.5,tickSize=compact?11.5:13.5,labelSize=compact?12:14,legendSize=compact?12:14
  const count=c.series.length,n=c.categories.length
  const stated=/^[a-z]+$/i.test(c.unit)?new RegExp('(?:^|[^a-zA-Z])'+c.unit+'(?:$|[^a-zA-Z])').test(c.title):
    c.title.replace(/％/g,'%').includes(c.unit)
  const title=c.unit&&!stated?c.title+(cn.test(c.title)?'（'+c.unit+'）':' ('+c.unit+')'):c.title
  const axis=yAxis(c)
  const spacing=compact?21:30
  const legendWidths=c.series.map(s=>Math.ceil(units(s.name)*px(legendSize)*1.06)+(c.type==='line'?42:30))
  const legendWidth=legendWidths.reduce((a,b)=>a+b)+spacing*(count-1)
  const left=Math.ceil(Math.max(...axis.labels.map(s=>units(s)*px(tickSize)))+24)
  const suffix=/^[A-Za-z]+$/.test(c.unit)&&c.unit!=='x'?' '+c.unit:c.unit
  const readings=c.series.map(s=>s.values.map(v=>seriesNumber(v,c.digits)+suffix))
  const endWidth=Math.max(...readings.map(row=>units(row.at(-1))))*px(labelSize)*1.08+26
  const right=c.type==='line'?Math.max(16,Math.min(130,Math.ceil((endWidth-(w-left)/(2*n))/(1-1/(2*n))))):16
  const headBottom=compact?29:38
  const top=headBottom+(compact?36:44)
  // Negative bars may need room for an outside end label below the scale.
  const below=c.type==='bar'&&c.min<0?(compact?27:32):0
  const bottom=(compact?72:89)+below+(c.xTitle?(compact?28:34):0)
  const bw=w-left-right,bh=h-top-bottom,slot=bw/n
  const step=bh/(c.max-c.min),at=value=>top+(c.max-value)*step
  const zero=at(0)
  const gap=100,overlap=-10
  const barWidth=c.type==='bar'?slot/(count+gap/100-(count-1)*overlap/100):0
  check(units(title)*px(titleSize)*1.05<w-18&&(!c.xTitle||units(c.xTitle)*px(tickSize)<bw-16),'图题或横轴标题过长，请缩短或放宽图表')
  check(bw>=210&&bh>=86&&bh/c.steps>=px(tickSize)*1.3,'图表高度不足，请增大图表或减少刻度')
  check(legendWidth<w-35,'图例过长，请缩短系列名或放宽图表')
  check(Math.max(...c.categories.map(units))*px(tickSize)*1.06+9<slot,'横轴标签过长，请缩短类别名或放宽图表')
  check(c.type==='line'||barWidth>=10,'柱形过窄，请减少类别或放宽图表')
  const palette=assignInks(t,c.focusSeries,count)
  const groups=c.series.map((s,j)=>{
    const ink=palette[j],offset=(j-(count-1)/2)*barWidth*(1-overlap/100)
    const points=s.values.map((value,i)=>({
      j,i,value,x:left+(i+.5)*slot+offset,y:at(value),
      label:s.labelsAt.includes(i)?readings[j][i]:''
    }))
    const marker=ink.focus?(compact?7:8):(compact?5:6)
    const stroke=ink.focus?(compact?2.3:3):(compact?1.5:1.9)
    return {...ink,name:s.name,points,stroke,marker}
  })
  const g={left,top,bw,bh,slot,headBottom,below,axis,groups,barWidth,gap,overlap,zero,title,titleSize,
    legendSize,legendWidth,legendWidths,spacing,tickSize,labelSize,labelFormat:format(c.digits,suffix),
    font:family?.data||'Segoe UI',body:family?.body[0]||'Microsoft YaHei',
    heading:family?.sub[0]||'Microsoft YaHei',latin:family?.sub[1]||'Segoe UI',
    lang:t.language==='en'?'en-US':'zh-CN'}
  position(g,w,h,t)
  const visibleLabels=[title,...(c.xTitle?[c.xTitle]:[]),...axis.labels,...c.categories,...groups.map(s=>s.name),
    ...groups.flatMap(s=>s.points.filter(p=>p.label).map(p=>p.label))]
  return {type:'chart',name:'Series chart',chart:c,x,y,w,h,plot:g,visibleLabels}
}

function marker(s,x,y,t){
  const r=px(s.marker)/2
  const props=' fill="#'+s.color+'" stroke="#'+t.paper+'" stroke-width="1.25"/>'
  if(s.mark==='circle')return '<circle cx="'+fmt(x)+'" cy="'+fmt(y)+'" r="'+fmt(r)+'"'+props
  const coords=s.mark==='square'?[[-1,-1],[1,-1],[1,1],[-1,1]]:
    s.mark==='diamond'?[[0,-1.2],[1.2,0],[0,1.2],[-1.2,0]]:[[0,-1.2],[1.1,.9],[-1.1,.9]]
  return '<polygon points="'+coords.map(([u,v])=>fmt(x+u*r)+','+fmt(y+v*r)).join(' ')+'"'+props
}
export function seriesSVG(v,t,{text,line,rect}){
  const {chart:c,plot:g,x,y,w,h}=v
  const {left,top,bw,bh,axis,slot,barWidth,groups,tickSize,legendSize}=g
  const x0=x+left,x1=x0+bw,y1=y+top+bh
  const data=(u,v,label,anchor='middle',size=tickSize,color=t.muted)=>text(u,v,label,px(size),color,anchor,false,cn.test(label)?g.body:g.font)
  let svg='<g role="img" aria-label="'+esc([g.title,...groups.map(s=>s.name)].join(' · '))+'">'
  svg+=text(x+4,y+px(g.titleSize)*1.26,g.title,px(g.titleSize),t.ink,'start',t.typography!=='folio',cn.test(g.title)?g.heading:g.latin)
  axis.labels.forEach((label,i)=>{
    const at=y1-i*bh/c.steps
    svg+=line(x0,at,x1,at,t.line,1)+data(x0-11,at+px(tickSize)*.35,label,'end')
  })
  const baseline=barWidth?y+g.zero:y1
  svg+=line(x0,baseline,x1,baseline,t.muted,1)
  for(const [i,name] of c.categories.entries())svg+=data(x0+(i+.5)*slot,y1+g.below+px(tickSize)*1.57,name)
  if(c.xTitle)svg+=data(x0+bw/2,y1+g.below+px(tickSize)*3.25,c.xTitle,'middle',tickSize,t.ink)
  for(const s of groups){
    svg+='<g aria-label="'+esc(s.name)+'">'
    if(barWidth){
      for(const p of s.points)svg+=rect(x+p.x-barWidth/2,y+Math.min(g.zero,p.y),barWidth,Math.abs(g.zero-p.y),s.color)
    }else{
      svg+='<polyline fill="none" stroke="#'+s.color+'" stroke-width="'+fmt(px(s.stroke))+'" stroke-linejoin="round" points="'+
        s.points.map(p=>fmt(x+p.x)+','+fmt(y+p.y)).join(' ')+'"/>'
      for(const p of s.points)svg+=marker(s,x+p.x,y+p.y,t)
    }
    svg+='</g>'
  }
  for(const s of groups)for(const p of s.points)if(p.label){
    const b=p.labelBox
    if(b.pos!=='inEnd'&&!(g.clearCanvas&&g.barWidth))svg+=rect(x+b.x-b.rx,y+b.y-b.ry,2*b.rx,2*b.ry,t.paper)
    svg+=text(x+b.x,y+b.y+px(b.size)*.35,p.label,px(b.size),b.color,'middle',true,g.font)
  }
  let lx=x+(w-g.legendWidth)/2
  const ly=y+h-px(legendSize)*1.04
  for(const [j,s] of groups.entries()){
    if(barWidth)svg+=rect(lx,ly-7,16,14,s.color)
    else svg+=line(lx,ly,lx+32,ly,s.color,px(s.stroke))+marker(s,lx+16,ly,t)
    svg+=data(lx+(barWidth?24:40),ly+px(legendSize)*.35,s.name,'start',legendSize,t.ink)
    lx+=g.legendWidths[j]+g.spacing
  }
  return svg+'</g>'
}
