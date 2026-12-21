import {resolveFaces} from './voices.mjs'
// A numeric abscissa needs two value axes. Keep the chart and its labels
// together, so moving, revealing or editing it never detaches annotations.
import {esc,units} from './model.mjs'
import {typeSets} from './type.mjs'

const px=pt=>pt*4/3
const round=n=>+n.toFixed(6)
function check(ok,why){if(!ok)throw Error('数值折线图'+why)}
const format=(digits,unit='')=>'0'+(digits?'.'+'0'.repeat(digits):'')+(unit?'"'+unit+'"':'')
function axis(min,max,step){
  const count=Math.floor((max-min)/step+1e-9)
  check(count>=1&&count<=20,'的刻度间隔无效')
  const ticks=Array.from({length:count+1},(_,i)=>min+i*step)
  const label=(n,d)=>Number(n.toFixed(d))===0?(0).toFixed(d):n.toFixed(d)
  for(let digits=0;digits<=6;digits++){
    const labels=ticks.map(n=>label(n,digits))
    if(new Set(labels).size!==ticks.length)continue
    // Non-terminating divisions need distinct, suitably precise ticks.
    if(ticks.every((n,i)=>Math.abs(n-Number(labels[i]))<=step*(digits<2?1e-9:.015)))
      return {min,max,step,ticks,labels,format:format(digits)}
  }
  throw Error('数值折线图刻度过密，请换单位或调整区间')
}

// Separating-axis test between a straight chart segment and a label box.
function crosses(a,b,{x,y,halfW,halfH}){
  const dx=b.x-a.x,dy=b.y-a.y,w=halfW+2,h=halfH+2
  return Math.min(a.x,b.x)<x+w&&Math.max(a.x,b.x)>x-w&&Math.min(a.y,b.y)<y+h&&Math.max(a.y,b.y)>y-h&&
    Math.abs((a.x-x)*dy-(a.y-y)*dx)<w*Math.abs(dy)+h*Math.abs(dx)
}
function positionLabels(points,g,w,h){
  const {left,top,bh,bw,tickSize,labelSize,yAxis}=g
  const placed=[]
  const labels=points.filter(p=>p.label)
  for(const p of labels){
    const halfW=units(p.label)*px(labelSize)*.54+2
    const halfH=px(labelSize)*.64+(/[\u4e00-\u9fff]/.test(p.label)?3:0)
    const near=points.filter(q=>Math.abs(q.i-p.i)===1)
    const below=near.every(q=>q.y<p.y)
    const options=below?['b','t','r','l']:['t','b','r','l']
    const candidates=[]
    // Keep labels near their native anchor. Small offsets let an endpoint
    // clear the axis or tuck a low reading into the bend of a line.
    for(const pos of options)for(const lift of [0,1,2])for(const offset of [0,.25,-.25,.55,-.55,1,-1]){
      const vertical=pos==='t'||pos==='b'
      if(lift&&pos!=='t')continue
      const ox=p.x+(pos==='l'?-1:pos==='r'?1:0)*(halfW+12)
      const oy=p.y+(pos==='t'?-1:pos==='b'?1:0)*(halfH+(labelSize<15?11:14))
      const x=ox+(vertical?offset*(halfW+10):0)
      const y=vertical?Math.min(oy-lift*(halfH+4),top+bh-halfH-6):oy+offset*(halfH+7)
      const box={x,y,halfW,halfH,pos,dx:round((x-ox)/w),dy:round((y-oy)/h)}
      if(pos==='b'&&y<p.y)continue
      if(x-halfW<2||x+halfW>w-2||y-halfH<g.headBottom||y+halfH>top+bh-3)continue
      if(x-halfW<left-7&&yAxis.ticks.some((_,j)=>Math.abs(y-(top+bh-j*bh/(yAxis.ticks.length-1)))<halfH+px(tickSize)*.6))continue
      if(placed.some(q=>Math.abs(x-q.x)<halfW+q.halfW+5&&Math.abs(y-q.y)<halfH+q.halfH+4))continue
      if(points.some(q=>Math.abs(x-q.x)<halfW+8&&Math.abs(y-q.y)<halfH+8))continue
      const crowded=points.slice(1).some((q,i)=>crosses(points[i],q,box))
      const onAxis=x-halfW<left+3||x+halfW>left+bw-3
      const score=Number(crowded)*100+Number(onAxis)*5+options.indexOf(pos)*2+Math.abs(offset)+lift*5
      candidates.push({...box,score})
    }
    const selected=candidates.sort((a,b)=>a.score-b.score)[0]
    check(selected,'第 '+(p.i+1)+' 点标签会重叠，请放宽图表、调整轴范围或精简 labelsAt')
    placed.push(selected)
    p.position=selected
  }
}

export function planXY(c,t,x,y,w,h){
  const compact=w<580||h<330
  const family=resolveFaces(t,typeSets)
  const g={
    titleSize:compact?14:17.5,axisSize:compact?12.5:15,tickSize:compact?11.5:14,labelSize:compact?12:15,
    font:family?.data||'Segoe UI',body:family?.body[0]||'Microsoft YaHei',
    heading:family?.sub[0]||'Microsoft YaHei',latin:family?.sub[1]||'Segoe UI',
    xAxis:axis(c.xMin,c.xMax,c.xStep),yAxis:axis(c.min,c.max,(c.max-c.min)/c.steps),
    labelFormat:format(c.digits,c.unit),marker:compact?7:9,stroke:compact?2:2.6
  }
  const {xAxis,yAxis,tickSize,titleSize,labelSize,axisSize}=g
  const selected=new Set(c.labelsAt)
  const points=c.values.map((v,i)=>({i,label:selected.has(i)?v.toFixed(c.digits)+c.unit:''}))
  const width=str=>units(str)*px(tickSize)
  // Toggling point labels must not move the plot or change its scale.
  const halfLabel=Math.max(...c.values.map(v=>units(v.toFixed(c.digits)+c.unit)))*px(labelSize)*.54
  const halfTick=Math.max(...xAxis.labels.map(width))/2
  const left=Math.ceil(Math.max(halfTick+8,halfLabel+13,...yAxis.labels.map(s=>width(s)+19)))
  const right=Math.ceil(Math.max(halfTick+9,halfLabel+13))
  const top=compact?60:84,bottom=compact?60:78,bw=w-left-right,bh=h-top-bottom
  check(!/[\n\r]/.test(c.title+c.xTitle)&&units(c.title)*px(titleSize)<w-18&&units(c.xTitle)*px(axisSize)<bw-8,
    '图题或横轴标题过长，请缩短或放宽图表')
  check(bw>=205&&bh>=90,'区域过小，请为读数和坐标轴留出空间')
  check(bw*xAxis.step/(c.xMax-c.xMin)>halfTick*2+13&&bh/c.steps>px(tickSize)*1.3,
    '刻度文字会重叠，请减少刻度或放宽图表')
  for(const p of points){
    p.x=left+(Number(c.categories[p.i])-c.xMin)/(c.xMax-c.xMin)*bw
    p.y=top+(c.max-c.values[p.i])/(c.max-c.min)*bh
  }
  Object.assign(g,{points,left,top,bw,bh,headBottom:compact?26:36})
  positionLabels(points,g,w,h)
  const visibleLabels=[c.title,c.xTitle,...xAxis.labels,...yAxis.labels,...points.flatMap(p=>p.label?[p.label]:[])]
  return {type:'chart',name:'XY chart',x,y,w,h,chart:c,plot:g,visibleLabels}
}

const entry=(name,val)=>'<c:'+name+' val="'+val+'"/>'
const fill=color=>'<a:solidFill><a:srgbClr val="'+color+'"/></a:solidFill>'
const noLine='<a:ln><a:noFill/></a:ln>'
const line=(color,pt)=>'<a:ln w="'+Math.round(pt*12700)+'">'+fill(color)+'<a:prstDash val="solid"/><a:round/></a:ln>'
const fonts=(latin,ea)=>'<a:latin typeface="'+esc(latin)+'"/><a:ea typeface="'+esc(ea)+'"/><a:cs typeface="'+esc(latin)+'"/>'
const style=(g,pt,color,bold=false)=>'<c:txPr><a:bodyPr rot="0"/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="'+(pt*100)+'" b="'+(+bold)+'">'+fill(color)+fonts(g.font,g.body)+'</a:defRPr></a:pPr><a:endParaRPr lang="zh-CN"/></a:p></c:txPr>'
function title(g,t,value,axis){
  const size=axis?g.axisSize:g.titleSize
  const manual='<c:layout><c:manualLayout><c:xMode val="edge"/><c:yMode val="edge"/><c:x val="0"/><c:y val="0"/></c:manualLayout></c:layout>'
  return '<c:title><c:tx><c:rich><a:bodyPr rot="0"/><a:lstStyle/><a:p><a:pPr algn="'+(axis?'ctr':'l')+'"/><a:r><a:rPr lang="zh-CN" sz="'+(100*size)+'" b="'+(axis||t.typography==='folio'?0:1)+'">'+
    fill(axis?t.muted:t.ink)+fonts(axis?g.font:g.latin,axis?g.body:g.heading)+'</a:rPr><a:t>'+esc(value)+'</a:t></a:r></a:p></c:rich></c:tx>'+
    (axis?'<c:layout/>':manual)+entry('overlay',axis?0:1)+'</c:title>'
}
const numFmt=code=>'<c:numFmt formatCode="'+esc(code)+'" sourceLinked="0"/>'
const mask='<c:showLegendKey val="0"/><c:showVal val="1"/><c:showCatName val="0"/><c:showSerName val="0"/><c:showPercent val="0"/><c:showBubbleSize val="0"/>'
function dataLabels(g,t){
  if(!g.points.some(p=>p.label))return ''
  const label=numFmt(g.labelFormat)+'<c:spPr>'+fill(t.paper)+noLine+'</c:spPr>'+style(g,g.labelSize,t.ink,true)
  const offset=({dx,dy})=>dx||dy?'<c:layout><c:manualLayout><c:xMode val="factor"/><c:yMode val="factor"/>'+
    entry('x',dx)+entry('y',dy)+'</c:manualLayout></c:layout>':''
  return '<c:dLbls>'+g.points.map(p=>'<c:dLbl>'+entry('idx',p.i)+
    (p.label?offset(p.position)+label+entry('dLblPos',p.position.pos)+mask:entry('delete',1))+'</c:dLbl>').join('')+
    label+entry('dLblPos','t')+mask+'</c:dLbls>'
}
function valueAxis(v,t,horizontal){
  const {chart:c,plot:g}=v
  const {min,max,step,format}=horizontal?g.xAxis:g.yAxis
  const grid='<c:majorGridlines><c:spPr>'+line(horizontal?t.neutral:t.line,horizontal?.55:.8)+'</c:spPr></c:majorGridlines>'
  return '<c:valAx>'+entry('axId',horizontal?12001:12002)+'<c:scaling><c:orientation val="minMax"/>'+entry('max',max)+entry('min',min)+'</c:scaling>'+
    entry('delete',0)+entry('axPos',horizontal?'b':'l')+grid+(horizontal?title(g,t,c.xTitle,true):'')+numFmt(format)+
    '<c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="low"/>'+
    '<c:spPr>'+line(t.muted,.7)+'</c:spPr>'+style(g,g.tickSize,t.muted)+
    entry('crossAx',horizontal?12002:12001)+'<c:crosses val="min"/>'+entry('majorUnit',step)+'</c:valAx>'
}
// The bundled scatter writer owns the frame, numeric caches, formulas,
// embedded workbook and relationship IDs. Replace only the chart design.
export function styleXY(original,v,t){
  const {chart:c,plot:g,w,h}=v
  const ref=original.match(/<c:tx>[\s\S]*?<\/c:tx>/)?.[0]
  const data=original.match(/<c:xVal>[\s\S]*?<\/c:yVal>/)?.[0]
  check(ref&&data&&original.includes('<c:scatterChart>')&&original.includes('<c:externalData '),'缺少原生数据')
  const marker='<c:marker><c:symbol val="circle"/>'+entry('size',g.marker)+'<c:spPr>'+fill(t.accent)+line(t.paper,1.2)+'</c:spPr></c:marker>'
  const series='<c:ser>'+entry('idx',0)+entry('order',0)+ref+'<c:spPr>'+line(t.accent,g.stroke)+'</c:spPr>'+marker+
    dataLabels(g,t)+data+entry('smooth',0)+'</c:ser>'
  const layout='<c:layout><c:manualLayout><c:layoutTarget val="inner"/><c:xMode val="edge"/><c:yMode val="edge"/><c:wMode val="factor"/><c:hMode val="factor"/>'+
    entry('x',round(g.left/w))+entry('y',round(g.top/h))+entry('w',round(g.bw/w))+entry('h',round(g.bh/h))+'</c:manualLayout></c:layout>'
  const shape='<c:spPr>'+(g.clearCanvas?'<a:noFill/>':fill(t.paper))+noLine+'</c:spPr>'
  const chart='<c:lang val="zh-CN"/><c:roundedCorners val="0"/><c:chart>'+title(g,t,c.title,false)+'<c:autoTitleDeleted val="0"/><c:plotArea>'+layout+
    '<c:scatterChart><c:scatterStyle val="lineMarker"/><c:varyColors val="0"/>'+series+entry('axId',12001)+entry('axId',12002)+'</c:scatterChart>'+
    valueAxis(v,t,true)+valueAxis(v,t,false)+shape+'</c:plotArea><c:plotVisOnly val="1"/><c:dispBlanksAs val="gap"/><c:showDLblsOverMax val="1"/></c:chart>'+shape
  return original.replace(/<c:date1904\b[\s\S]*?(?=<c:externalData )/,()=>chart)
}

export function xySVG(v,t,{text,line}){
  const {chart:c,plot:g,x,y,h}=v
  const {left,top,bw,bh,xAxis,yAxis,points,tickSize,labelSize}=g
  const x0=x+left,y0=y+top,x1=x0+bw,y1=y0+bh
  const data=(x,y,label,anchor='middle')=>text(x,y,label,px(tickSize),t.muted,anchor,false,g.font)
  let svg='<g role="img" aria-label="'+esc(c.title+'，'+c.xTitle)+'">'
  svg+=text(x+4,y+px(g.titleSize)*1.27,c.title,px(g.titleSize),t.ink,'start',t.typography!=='folio',/[\u3000-\u9fff]/.test(c.title)?g.heading:g.latin)
  svg+=text(x0+bw/2,y+h-10,c.xTitle,px(g.axisSize),t.muted,'middle',false,/[\u3000-\u9fff]/.test(c.xTitle)?g.body:g.font)
  xAxis.ticks.forEach((n,i)=>{
    const at=x0+(n-c.xMin)/(c.xMax-c.xMin)*bw
    svg+=line(at,y0,at,y1,t.neutral,px(.55))+data(at,y1+px(tickSize)*1.5,xAxis.labels[i])
  })
  yAxis.ticks.forEach((n,i)=>{
    const at=y1-(n-c.min)/(c.max-c.min)*bh
    svg+=line(x0,at,x1,at,t.line,px(.8))+data(x0-10,at+px(tickSize)*.35,yAxis.labels[i],'end')
  })
  svg+=line(x0,y0,x0,y1,t.muted,px(.7))+line(x0,y1,x1,y1,t.muted,px(.7))
  svg+='<polyline fill="none" stroke="#'+t.accent+'" stroke-width="'+round(px(g.stroke))+'" stroke-linejoin="round" points="'+
    points.map(p=>round(x+p.x)+','+round(y+p.y)).join(' ')+'"/>'
  for(const p of points){
    svg+='<circle cx="'+round(x+p.x)+'" cy="'+round(y+p.y)+'" r="'+round(px(g.marker)/2)+'" fill="#'+t.accent+'" stroke="#'+t.paper+'" stroke-width="1.6"/>'
    if(p.label){
      const b=p.position
      svg+='<rect x="'+round(x+b.x-b.halfW)+'" y="'+round(y+b.y-b.halfH)+'" width="'+round(2*b.halfW)+'" height="'+round(2*b.halfH)+'" fill="#'+t.paper+'"/>'
      svg+=text(x+b.x,y+b.y+px(labelSize)*.35,p.label,px(labelSize),t.ink,'middle',true,g.font)
    }
  }
  return svg+'</g>'
}
