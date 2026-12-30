// A horizontal dot plot is a native XY chart. Column B is the measured
// x coordinate. Columns C/D position category text on discrete rows.
// The reference band is a step fill on the plot itself, never a per-dot CI.
import {errorPositions,errorText,intervalHeaders,labelFormula} from './errors.mjs'
import {valueFormat} from './series.mjs'
import {portableInterval,checkIntervalFrame,readingFrame} from './interval-compat.mjs'
import {interfaceText} from './voices.mjs'
const check=(ok,msg)=>{if(!ok)throw Error('点图'+msg)}
const xml=s=>String(s).replace(/[<>&'"]/g,c=>({'<':'&lt;','>':'&gt;','&':'&amp;',"'":'&apos;','"':'&quot;'}[c]))
const nfmt=(n,d)=>Number(n).toFixed(d)
const color=(s,fallback)=>/^[a-fA-F0-9]{6}$/.test(s)?s.toUpperCase():fallback
const font='Segoe UI',cn='Microsoft YaHei'
const decimal=n=>+n.toFixed(6)
function precision(values,d){
  for(let places=d;places<=6;places++)
    if(values.every(n=>Math.abs(Number(nfmt(n,places))-n)<1e-9))return places
  // A recurring decimal cannot be printed exactly. Keep labels distinct.
  for(let places=Math.max(d,2);places<=6;places++)
    if(new Set(values.map(n=>nfmt(n,places))).size===values.length)return places
  throw Error('点图刻度过密，请换用更合适的单位')
}
const chars=s=>Array.from(s).reduce((a,b)=>a+(/[\u3000-\u9fff\uff00-\uffef]/.test(b)?1:.55),0)
function geometry(v,t={}){
  const {chart:c,w,h}=v
  check(c&&Array.isArray(c.values)&&Array.isArray(c.categories)&&c.values.length===c.categories.length&&c.values.length>=2,'需要配对的数值和类目')
  const {min,max,band}=c,n=c.values.length,d=c.digits??1,unit=c.unit||''
  check(Number.isInteger(d)&&d>=0&&d<=4&&Number.isFinite(min)&&Number.isFinite(max)&&min<max,'坐标范围或精度无效')
  check(c.errors&&!band||Array.isArray(band)&&band.length===2&&band.every(Number.isFinite)&&min<=band[0]&&band[0]<band[1]&&band[1]<=max,'参考带应位于横轴范围内')
  check(c.values.every(a=>Number.isFinite(a)&&a>=min&&a<=max),'数值超出横轴范围')
  const bandDigits=band?precision(band,d):d
  const label=band?c.bandLabel||(t.language==='en'?'Reference range ':'灰带范围 ')+nfmt(band[0],bandDigits)+unit+' – '+nfmt(band[1],bandDigits)+unit:''
  const hi=new Set(c.highlights||[])
  const steps=c.steps??3
  check(Number.isInteger(steps)&&steps>0&&steps<=10,'刻度数应在 1 至 10 之间')
  const ticks=Array.from({length:steps+1},(_,i)=>min+(max-min)*i/steps)
  const tickDigits=precision(ticks,d)
  const tickWidth=12*Math.max(...ticks.map(value=>nfmt(value,tickDigits).length))
  const headW=chars(c.rowTitle||c.title)*25.5,captionW=chars(label)*22+30+(c.errorLabel?chars(c.errorLabel)*22+42:0)
  check(Math.max(headW,captionW)<w-24&&!/[\r\n]/.test(c.title+label+(c.rowTitle||'')),'请缩短图题或参考带说明，并去掉换行')
  const split=headW+captionW+90>w
  const left=Math.ceil(Math.max(104,c.rowTitle?headW+28:0,tickWidth/2+8,Math.max(...c.categories.map(chars))*23.5+32))
  const right=Math.max(45,tickWidth/2+8),top=split?86:55,bottom=49,bw=w-left-right,bh=h-top-bottom
  check(bw>=285&&bh>=n*31,'区域过小，请加宽图表或减少类目')
  check(bw/steps>tickWidth+8,'刻度文字会重叠，请减少刻度或改用更合适的单位')
  const colors={accent:color(t.accent,'215ACB'),ink:color(t.ink,'202326'),muted:color(t.muted,'59616A'),line:'D8DCE2',paper:color(t.paper,'FFFFFF'),band:'ECEEF1',point:'727882'}
  const fraction=x=>(x-min)/(max-min)
  const g={c,n,d,unit,label,hi,steps,tickDigits,split,colors,bw,bh,left,right,top,bottom,fraction,headW,errorW:chars(c.errorLabel||'')*22}
  return {...g,w,h,rows:rows(v,g)}
}
// Resolve the side and any horizontal shift once, before serializing any
// branch. Offsets stay in pixels until the native chart needs a factor.
function rows(v,g){
  const {c,hi,d,unit,left:room,bw,bh,top,n,fraction}=g
  const positions=c.errors?errorPositions(c,bw,bh,v.w,chars):undefined
  const x0=v.x+room,x1=x0+bw,step=bh/n
  return c.values.map((value,i)=>{
    const x=x0+fraction(value)*bw,y=v.y+top+(i+.5)*step,strong=hi.has(i)
    const err=c.errors?.[i]||0,half=err*bw/(c.max-c.min)
    const rad=(c.errors?(strong?10:8):(strong?14:12))*2/3
    const label=positions?.[i].label??nfmt(value,d)+unit
    const side=positions?.[i].pos??((1-fraction(value))*bw<chars(label)*23+28?'l':'r')
    const row={i,x,y,x0,x1,left:x-half,right:x+half,rad,err,value,side,dx:(positions?.[i].dx||0)*v.w,
      width:chars(label)*24+17,room,step,label,strong}
    const frame=readingFrame(row,v.x+(room-10),v.x+v.w,step)
    return {...row,side:frame.side,dx:frame.dx}
  })
}
export function intervalProbes(v,t){
  return geometry(v,t).rows
}
export function intervalReadings(v,t){
  const {c,label,rows}=geometry(v,t)
  return [c.title,c.rowTitle||'',label,c.errorLabel||'',...c.categories,...rows.map(p=>p.label)]
}
export function addInterval(sl,v,t,lib){
  const {c}=geometry(v,t)
  // Ask PptxGenJS to own the native frame, relationship IDs and workbook.
  // Only the chart part is replaced after the surrounding package exists.
  sl.addChart(lib.ChartType.line,[{name:c.title,labels:[...c.categories],values:[...c.values]}],{
    x:v.x/96,y:v.y/96,w:v.w/96,h:v.h/96,objectName:'Interval plot',showLegend:false,showTitle:false
  })
}
const fill=c=>'<a:solidFill><a:srgbClr val="'+c+'"/></a:solidFill>'
const noLine='<a:ln><a:noFill/></a:ln>'
const line=(c,pt)=>'<a:ln w="'+Math.round(pt*12700)+'">'+fill(c)+'<a:prstDash val="solid"/></a:ln>'
const fonts=f=>'<a:latin typeface="'+f+'"/><a:ea typeface="'+cn+'"/><a:cs typeface="'+f+'"/>'
const textStyle=(size,col,bold=false,face=font,align='')=>'<c:txPr><a:bodyPr rot="0"'+
  (align?' wrap="none" anchorCtr="0"':'')+'/><a:lstStyle/><a:p><a:pPr'+(align?' algn="'+align+'"':'')+'><a:defRPr sz="'+(size*100)+'" b="'+(+bold)+'">'+fill(col)+fonts(face)+'</a:defRPr></a:pPr><a:endParaRPr lang="zh-CN"/></a:p></c:txPr>'
const run=(str,sz,col,b=false,face=cn)=>'<a:r><a:rPr lang="zh-CN" sz="'+(sz*100)+'" b="'+(+b)+'">'+fill(col)+fonts(face)+'</a:rPr><a:t>'+xml(str)+'</a:t></a:r>'
const entry=(tag,i)=>'<c:'+tag+' val="'+i+'"/>'
const f=(col,row)=>'Sheet1!$'+col+'$'+row
const sref=(col,row,value)=>'<c:strRef><c:f>'+f(col,row)+'</c:f><c:strCache><c:ptCount val="1"/><c:pt idx="0"><c:v>'+xml(value)+'</c:v></c:pt></c:strCache></c:strRef>'
function numref(col,values){
  return '<c:numRef><c:f>'+f(col,2)+':$'+col+'$'+(values.length+1)+'</c:f><c:numCache><c:formatCode>General</c:formatCode>'+entry('ptCount',values.length)+values.map((v,i)=>'<c:pt idx="'+i+'"><c:v>'+v+'</c:v></c:pt>').join('')+'</c:numCache></c:numRef>'
}
const marker=(size,col)=>'<c:marker><c:symbol val="circle"/>'+entry('size',size)+'<c:spPr>'+fill(col)+line('FFFFFF',1.2)+'</c:spPr></c:marker>'
const mask=x=>'<c:showLegendKey val="0"/><c:showVal val="0"/>'+entry('showCatName',+x)+'<c:showSerName val="0"/><c:showPercent val="0"/><c:showBubbleSize val="0"/>'
function errorBars(g){
  const half=numref('G',g.c.errors)
  return '<c:errBars>'+entry('errDir','x')+entry('errBarType','both')+entry('errValType','cust')+entry('noEndCap',0)+
    '<c:plus>'+half+'</c:plus><c:minus>'+half+'</c:minus><c:spPr>'+line(g.colors.muted,1.8)+'</c:spPr></c:errBars>'
}
// PowerPoint can wrap long auto-sized captions to several lines, even
// truncating the unit. Disabling wrap alone leaves the text centred over
// the marker. Reserve the measured size and keep the point-relative offset.
function chartCaption(g,i,category=false){
  const row=g.rows[i],{c}=g,dx=category?0:decimal(row.dx/g.w)
  const width=category?chars(c.categories[i])*23.5+20:row.width
  const sized=!g.autoCaptions&&width>g.w/6
  const align=sized?(category||row.side==='l'?'r':row.side==='r'?'l':'ctr'):''
  const modes=sized?entry('wMode','factor')+entry('hMode','factor'):''
  const size=sized?entry('w',decimal(width/g.w))+entry('h',decimal(30/g.h)):''
  const placement=dx||sized?'<c:layout><c:manualLayout>'+entry('xMode','factor')+entry('yMode','factor')+
    modes+entry('x',dx)+entry('y',0)+size+'</c:manualLayout></c:layout>':''
  const value=category?'<c:tx>'+sref('A',i+2,c.categories[i])+'</c:tx>':
    c.errors?'<c:tx>'+sref('H',i+2,row.label)+'</c:tx>':readingFormat(g)
  return {xml:placement+value,align}
}
const readingFormat=g=>'<c:numFmt formatCode="'+xml(valueFormat(g.d,g.unit))+'" sourceLinked="0"/>'
function points(g,labels){
  const {n,c,colors:p,hi,rows}=g
  const kind=+labels
  const number=readingFormat(g)
  const ys=c.values.map((_,i)=>n-i)
  let s='<c:ser>'+entry('idx',kind)+entry('order',kind)
  if(!labels)s+='<c:tx>'+sref('B',1,c.title)+'</c:tx>'
  s+='<c:spPr>'+noLine+'</c:spPr>'
  s+=labels?'<c:marker><c:symbol val="none"/></c:marker>':marker(c.errors?8:12,p.point)
  if(!labels)for(let i=0;i<n;i++)if(hi.has(i))s+='<c:dPt>'+entry('idx',i)+marker(c.errors?10:14,p.accent)+'</c:dPt>'
  s+='<c:dLbls>'
  for(let i=0;i<n;i++){
    const strong=hi.has(i),col=strong?p.accent:(labels?p.muted:p.ink)
    s+='<c:dLbl>'+entry('idx',i)
    const caption=chartCaption(g,i,labels)
    s+=caption.xml+textStyle(17,col,strong,font,caption.align)+entry('dLblPos',labels?'l':rows[i].side)+mask(!labels&&!c.errors)+'</c:dLbl>'
  }
  s+=(labels||c.errors?'':number)+textStyle(17,p.ink)+entry('dLblPos',labels?'l':'r')+mask(!labels&&!c.errors)+'</c:dLbls>'
  if(!labels&&c.errors)s+=errorBars(g)
  s+='<c:xVal>'+numref(labels?'D':'B',labels?c.values.map(()=>c.min):c.values)+'</c:xVal>'
  s+='<c:yVal>'+numref('C',ys)+'</c:yVal><c:smooth val="0"/></c:ser>'
  return s
}
function axis(g,horizontal){
  const {c,tickDigits:d,colors:p,n,steps}=g
  const lo=horizontal?c.min:.5,hi=horizontal?c.max:n+.5
  const num='0'+(d?'.'+'0'.repeat(d):'')
  const grid='<c:majorGridlines><c:spPr>'+line(horizontal?'DBDEE3':'D8DCE1',horizontal?.65:.55)+'</c:spPr></c:majorGridlines>'
  return '<c:valAx>'+entry('axId',horizontal?11001:11002)+'<c:scaling><c:orientation val="minMax"/>'+entry('max',hi)+entry('min',lo)+'</c:scaling>'+
    '<c:delete val="0"/>'+entry('axPos',horizontal?'b':'l')+grid+'<c:numFmt formatCode="'+num+'" sourceLinked="0"/>'+
    '<c:majorTickMark val="none"/><c:minorTickMark val="none"/>'+entry('tickLblPos',horizontal?'low':'none')+
    '<c:spPr>'+(horizontal?line('A1A8B1',.85):noLine)+'</c:spPr>'+textStyle(16,p.muted)+
    entry('crossAx',horizontal?11002:11001)+'<c:crosses val="min"/>'+entry('majorUnit',horizontal?(hi-lo)/steps:1)+'</c:valAx>'
}
function bandStops(g){
  const {c,colors:p,fraction}=g
  const [a,b]=c.band.map(v=>Math.round(fraction(v)*100000))
  return [[0,p.paper],[Math.max(0,a-1),p.paper],[a,p.band],[b,p.band],[Math.min(100000,b+1),p.paper],[100000,p.paper]]
}
function resolveChartType(xml,t){
  if(!t.faces)return xml
  const data=t.faces.data||font,body=t.faces.cjk?.body||cn
  return xml.replace(/typeface="(?:Segoe UI|Microsoft YaHei)"/g,s=>'typeface="'+(s.includes('Segoe UI')?data:body)+'"')
}
function chartPart(v,t,rid,g){
  const {c,label,left,top,bw,bh,colors:p}=g
  const gap=g.split?'</a:p><a:p><a:pPr algn="l"/>':run('　　',17,p.ink)
  const head=run(c.rowTitle||c.title,18,p.ink,true,t.language==='en'?font:cn)+
    (c.errorLabel?gap+run(c.errorLabel,16,p.muted,false,font):'')+
    (label?(c.errorLabel?run('　　',17,p.ink):gap)+run('■ ',16,'C5CAD2')+run(label,16,p.muted,false,font):'')
  const title='<c:title><c:tx><c:rich><a:bodyPr/><a:lstStyle/><a:p><a:pPr algn="l"/>'+head+'</a:p></c:rich></c:tx>'+
    '<c:layout><c:manualLayout><c:xMode val="edge"/><c:yMode val="edge"/><c:x val="0"/><c:y val="0"/></c:manualLayout></c:layout><c:overlay val="1"/></c:title>'
  const layout='<c:layout><c:manualLayout><c:layoutTarget val="inner"/><c:xMode val="edge"/><c:yMode val="edge"/><c:wMode val="factor"/><c:hMode val="factor"/>'+
    entry('x',decimal(left/v.w))+entry('y',decimal(top/v.h))+entry('w',decimal(bw/v.w))+entry('h',decimal(bh/v.h))+'</c:manualLayout></c:layout>'
  const gradient=c.band?bandStops(g).map(([pos,col])=>'<a:gs pos="'+pos+'"><a:srgbClr val="'+col+'"/></a:gs>').join(''):''
  const bg='<c:spPr>'+(c.band?'<a:gradFill rotWithShape="1"><a:gsLst>'+gradient+'</a:gsLst><a:lin ang="0" scaled="0"/></a:gradFill>':fill(p.paper))+noLine+'</c:spPr>'
  const chart='<?xml version="1.0" encoding="UTF-8" standalone="yes"?><c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'+
    entry('lang',interfaceText(t).lang)+'<c:roundedCorners val="0"/><c:chart>'+title+'<c:autoTitleDeleted val="0"/><c:plotArea>'+layout+
    '<c:scatterChart><c:scatterStyle val="marker"/><c:varyColors val="0"/>'+points(g,false)+points(g,true)+entry('axId',11001)+entry('axId',11002)+'</c:scatterChart>'+
    axis(g,true)+axis(g,false)+bg+'</c:plotArea><c:plotVisOnly val="1"/><c:dispBlanksAs val="gap"/></c:chart>'+
    '<c:spPr>'+fill(p.paper)+noLine+'</c:spPr><c:externalData r:id="'+rid+'"><c:autoUpdate val="0"/></c:externalData></c:chartSpace>'
  return resolveChartType(t.language==='en'?chart.replaceAll('lang="zh-CN"','lang="en-US"'):chart,t)
}
async function part(z,path){
  const f=z.file(path)
  check(f,'缺少 '+path)
  return f.async('string')
}
function target(links,id,kind,folder){
  const rels=[...links.matchAll(/<Relationship\b[^>]*\/>/g)].map(m=>m[0])
  const matches=rels.filter(x=>x.includes('Id="'+id+'"')&&x.includes('/'+kind+'"')&&!x.includes('TargetMode='))
  check(/^rId\d+$/.test(id)&&matches.length===1,'缺少内部关联')
  const path=matches[0].match(/\bTarget="([^"]+)"/)?.[1]?.replace(/^\/ppt\/|^\.\.\//,'')
  check(path?.startsWith(folder+'/')&&/^[\w./-]+$/.test(path)&&path.split('/').length===2,'关联路径无效')
  return 'ppt/'+path
}
async function resources(zip,no){
  const slide=await part(zip,'ppt/slides/slide'+no+'.xml')
  const id=slide.match(/<c:chart\b[^>]*\br:id="(rId\d+)"/)?.[1]
  const rels=await part(zip,'ppt/slides/_rels/slide'+no+'.xml.rels')
  const path=target(rels,id,'chart','charts')
  const current=await part(zip,path)
  const rid=current.match(/<c:externalData\b[^>]*\br:id="(rId\d+)"/)?.[1]
  const links=await part(zip,path.replace('/charts/','/charts/_rels/')+'.rels')
  const bookName=target(links,rid,'package','embeddings')
  check(zip.file(bookName),'缺少内嵌工作簿')
  return {path,current,rid,bookName}
}
const key='xl/worksheets/sheet1.xml'
export async function patchInterval(zip,slideNumber,v,t,JSZip){
  const {path,rid,bookName}=await resources(zip,slideNumber)
  const book=await JSZip.loadAsync(await zip.file(bookName).async('uint8array'))
  let sheet=await part(book,key)
  const g=geometry(v,t),{n,c}=g
  const titles=intervalHeaders(c,t.language==='en')
  const end=c.errors?'H':'F',last=c.errors?8:6
  sheet=sheet.replace(/<row r="(\d+)"[^>]*>[\s\S]*?<\/row>/g,(row,r)=>{
    const j=Number(r)
    if(j>n+1)return row
    const text=(k,s)=>'<c r="'+k+r+'" t="inlineStr"><is><t>'+xml(s)+'</t></is></c>'
    const value=(k,num)=>'<c r="'+k+r+'"><v>'+num+'</v></c>'
    let more=j===1?text('C',titles[2])+text('D',titles[3])+(c.band?text('E',titles[4])+text('F',titles[5]):''):
      value('C',n+2-j)+value('D',c.min)+(j===2&&c.band?value('E',c.band[0])+value('F',c.band[1]):'')
    if(c.errors)more+=j===1?text('G',titles[6])+text('H',titles[7]):
      value('G',c.errors[j-2])+'<c r="H'+r+'" t="str"><f>'+xml(labelFormula(c,j))+'</f><v>'+xml(errorText(c,j-2))+'</v></c>'
    if(j>1&&c.values[j-2]===0)row=row.replace('<c r="B'+r+'"><v></v></c>',value('B',0))
    return row.replace('spans="1:2"','spans="1:'+last+'"').replace('</row>',()=>more+'</row>')
  }).replace(/<dimension ref="A1:B(\d+)"\/>/,'<dimension ref="A1:'+end+'$1"/>')
  const extra=c.errors?'<col min="3" max="4" width="18" customWidth="1"/><col min="5" max="6" width="'+(c.band?16:3)+'" customWidth="1"/>'+
    '<col min="7" max="7" width="22" customWidth="1"/><col min="8" max="8" width="32" customWidth="1"/>':'<col min="3" max="6" width="16" customWidth="1"/>'
  sheet=sheet.replace('<sheetData>','<cols><col min="1" max="1" width="'+(c.errors?28:17)+'" customWidth="1"/><col min="2" max="2" width="32" customWidth="1"/>'+extra+'</cols><sheetData>')
  book.file(key,sheet)
  const ss='xl/sharedStrings.xml'
  book.file(ss,(await part(book,ss)).replace(/<si><t(?: xml:space="preserve")?><\/t><\/si>/,'<si><t>'+titles[0]+'</t></si>'))
  if(c.errors){
    // The writer leaves an unused table with the original two-column range.
    // Column H contains string formulas, cached for non-calculating viewers.
    book.remove('xl/tables/table1.xml')
    book.remove('xl/worksheets/_rels/sheet1.xml.rels')
    const manifest='[Content_Types].xml',styles='xl/styles.xml'
    book.file(manifest,(await part(book,manifest)).replace(/<Override PartName="\/xl\/tables\/table1\.xml"[^>]*\/>/g,''))
    const xf='numFmtId="0" fontId="0" fillId="0" borderId="0"'
    const normal='<cellStyleXfs count="1"><xf '+xf+'/></cellStyleXfs><cellXfs count="1"><xf '+xf+' xfId="0"/></cellXfs>'+
      '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>'
    book.file(styles,(await part(book,styles)).replace('<dxfs ',normal+'<dxfs '))
  }
  zip.file(bookName,await book.generateAsync({type:'uint8array',compression:'DEFLATE'}))
  zip.file(path,chartPart(v,t,rid,v.legacySpacing?{...g,autoCaptions:true}:g))
  if(!v.legacyIntervalFrame&&c.intervalMode!=='native'){
    const key='ppt/slides/slide'+slideNumber+'.xml'
    zip.file(key,portableInterval(await part(zip,key),v,t,g))
  }
}

const decode=s=>s.replace(/&(amp|lt|gt|quot|apos|#39);/g,(_,k)=>({amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",'#39':"'"}[k]))
export async function verifyInterval(zip,slideNumber,v,JSZip,t={},frames=new Set(),spacing=new Set()){
  const {current:chart,bookName,rid}=await resources(zip,slideNumber)
  const g=geometry(v,t),{n,c,hi,label}=g
  // 0.5.0 used automatic caption sizes. Only accept its complete chart
  // representation, with the same data, positions and workbook checks.
  const current=chartPart(v,t,rid,g)
  if(current.includes('wrap="none"')){
    if(!chart.includes('wrap="none"')&&chart===chartPart(v,t,rid,{...g,autoCaptions:true}))g.autoCaptions=true
    spacing.add(g.autoCaptions?'old':'current')
    check(spacing.size===1,'原生图表读数框与整稿的版本不一致')
  }
  const series=[...chart.matchAll(/<c:ser>([\s\S]*?)<\/c:ser>/g)].map(m=>m[1])
  check(series.length===2&&chart.includes('<c:scatterStyle val="marker"/>'),'必须为无连线的横向散点图')
  check(chart.includes('<a:t>'+xml(c.rowTitle||c.title)+'</a:t>')&&(!label||chart.includes('<a:t>'+xml(label)+'</a:t>')),'标题或参考带说明缺失')
  const bars=chart.match(/<c:errBars\b/g)||[]
  check(bars.length===Number(!!c.errors),'误差棒缺失或重复')
  if(c.errors){
    check(series[0].includes(errorBars(g))&&!series[1].includes('<c:errBars'),'误差棒方向、半宽、缓存或单元格引用不一致')
    check(chart.includes(entry('lang',interfaceText(t).lang))&&(!c.errorLabel||chart.includes('<a:t>'+xml(c.errorLabel)+'</a:t>')),'误差说明或语言不一致')
    const lang='lang="'+interfaceText(t).lang+'"'
    check(series[0].includes(sref('B',1,c.title))&&(chart.match(/<c:valAx>/g)||[]).length===2&&[true,false].every(
      horizontal=>chart.includes(resolveChartType(axis(g,horizontal).replaceAll('lang="zh-CN"',lang),t))),'误差棒坐标轴、量程或标题不一致')
    check((chart.match(/<c:xVal>/g)||[]).length===2&&(chart.match(/<c:yVal>/g)||[]).length===2&&
      !chart.includes('<c:trendline')&&series.every(s=>s.includes(entry('smooth',0))),'误差棒测量值或行位置不一致')
  }
  check(series[0].includes('<c:xVal>'+numref('B',c.values)+'</c:xVal>'),'横轴数据与原稿不一致')
  check(series[1].includes('<c:xVal>'+numref('D',c.values.map(()=>c.min))+'</c:xVal>'),'行标签锚点错误')
  for(const s of series)check(s.includes('<c:yVal>'+numref('C',c.values.map((_,i)=>n-i))+'</c:yVal>')&&s.includes('<c:spPr>'+noLine+'</c:spPr>'),'行位置或连线不正确')
  const axisX=chart.match(/<c:valAx>([\s\S]*?)<\/c:valAx>/)?.[1]||''
  check(axisX.includes(entry('max',c.max)+entry('min',c.min))&&axisX.includes(entry('majorUnit',(c.max-c.min)/g.steps)),'横轴刻度不正确')
  const stops=[...chart.matchAll(/<a:gs pos="(\d+)"><a:srgbClr val="([A-Fa-f0-9]{6})"\/><\/a:gs>/g)]
  if(c.band)check(stops.length===6&&bandStops(g).every(([pos],i)=>Number(stops[i][1])===pos)&&stops[2][2]===stops[3][2]&&stops[2][2]!==stops[0][2]&&chart.includes('<a:lin ang="0" scaled="0"/>'),'参考带边界或填色不正确')
  else check(!stops.length&&!chart.includes('<a:gradFill'),'未设置参考带的点图出现了底带')
  const labels=[...series[1].matchAll(/<c:dLbl>([\s\S]*?)<\/c:dLbl>/g)]
  check(labels.length===n&&c.categories.every((s,i)=>labels[i][1].includes(entry('idx',i))&&labels[i][1].includes(sref('A',i+2,s))),'类别标签或顺序有误')
  const selected=[...series[0].matchAll(/<c:dPt><c:idx val="(\d+)"\/>/g)].map(m=>Number(m[1]))
  check(selected.length===hi.size&&new Set(selected).size===hi.size&&selected.every(j=>hi.has(j)),'重点类别与原稿不一致')
  const values=[...series[0].matchAll(/<c:dLbl>([\s\S]*?)<\/c:dLbl>/g)]
  if(!c.errors){
    const expected=readingFormat(g),formats=series[0].match(/<c:numFmt\b[^>]*>/g)||[]
    check(formats.length===n+1&&formats.every(f=>f===expected)&&
      values.every(([,s])=>s.includes(expected)&&!/<c:(?:tx|delete)\b/.test(s)),'数值标签的小数位或单位不一致')
  }
  check(values.length===n&&values.every(([_,s],i)=>s.includes(entry('idx',i))&&s.includes(mask(!c.errors))&&
    s.includes(entry('dLblPos',g.rows[i].side))&&s.includes(chartCaption(g,i).xml)&&
    (!c.errors||!s.includes('<c:delete')&&(s.match(/<c:tx>/g)||[]).length===1)),'数值标签或误差标签缺失、错误或错位')
  check([axisX,...values.map(m=>m[1]),...labels.map(m=>m[1])].every(s=>s.includes(resolveChartType(fonts(font),t))),'数值标签或刻度字体不符')
  const book=await JSZip.loadAsync(await zip.file(bookName).async('uint8array'),{checkCRC32:true})
  const sheet=await part(book,key)
  const ss=await part(book,'xl/sharedStrings.xml')
  const strings=[...ss.matchAll(/<si><t(?: [^>]*)?>([^<]*)<\/t><\/si>/g)].map(m=>decode(m[1]))
  const cells=new Map()
  for(const m of sheet.matchAll(/<c r="([A-H]\d+)"([^>]*)>([\s\S]*?)<\/c>/g)){
    check(!cells.has(m[1]),'工作簿单元格重复')
    const val=m[3].match(/<v>([^<]*)<\/v>/)?.[1]
    if(c.errors&&m[1][0]==='H'&&m[1]!=='H1'){
      const j=Number(m[1].slice(1))
      check(j>=2&&j<=n+1&&m[2]===' t="str"'&&m[3]==='<f>'+xml(labelFormula(c,j))+'</f><v>'+xml(errorText(c,j-2))+'</v>','工作簿误差标签或公式不一致 '+m[1])
      cells.set(m[1],decode(val))
      continue
    }
    if(c.errors&&m[1][0]==='G'&&m[1]!=='G1')check(!m[2]&&m[3]==='<v>'+c.errors[Number(m[1].slice(1))-2]+'</v>','工作簿误差半宽不一致 '+m[1])
    if(c.errors&&/^B\d+$/.test(m[1])&&m[1]!=='B1')check(!m[2]&&m[3]==='<v>'+c.values[Number(m[1].slice(1))-2]+'</v>','工作簿中心值不一致 '+m[1])
    cells.set(m[1],m[2].includes('t="s"')?strings[Number(val)]:m[2].includes('t="inlineStr"')?decode(m[3].match(/<t>([^<]*)<\/t>/)?.[1]||''):val?.trim()?Number(val):undefined)
  }
  const titles=intervalHeaders(c,t.language==='en')
  check(cells.get('A1')===titles[0]&&cells.get('B1')===c.title,'工作簿指标名错误')
  if(c.errors){
    const headers=c.band?'ABCDEFGH':'ABCDGH'
    for(const col of headers)check(cells.get(col+'1')===titles[col.charCodeAt(0)-65],'工作簿表头不一致 '+col+'1')
    const tabs=await part(book,'xl/workbook.xml'),links=await part(book,'xl/_rels/workbook.xml.rels')
    check(tabs.includes('<sheet name="Sheet1" sheetId="1" r:id="rId1"/>')&&(tabs.match(/<sheet /g)||[]).length===1&&
      /<Relationship Id="rId1" Type="[^"]+\/worksheet" Target="worksheets\/sheet1\.xml"\/>/.test(links),'工作簿工作表关联不一致')
    const count=6*(n+1)+(c.band?4:0)+Number(!!(v.cite||v.link))
    check(cells.size===count&&(sheet.match(/<c\b/g)||[]).length===count&&(sheet.match(/<f\b/g)||[]).length===n&&
      !sheet.includes('hidden="1"')&&!sheet.includes('hidden="true"'),'工作簿不应有额外的数值、隐藏行列或公式')
    const rows=[...sheet.matchAll(/<row r="(\d+)"[^>]*>([\s\S]*?)<\/row>/g)]
    check(rows.length===n+1+Number(!!(v.cite||v.link))&&rows.every(([,r,contents],i)=>
      Number(r)===(i<=n?i+1:n+3)&&[...contents.matchAll(/<c r="[A-H](\d+)"/g)].every(m=>m[1]===r)),'工作簿行序与单元格不一致')
    const source=[v.cite,v.link].filter(Boolean).join('   ')
    if(source)check(cells.get('A'+(n+3))===interfaceText(t).source+'  '+source,'工作簿来源不一致')
  }
  for(let i=0;i<n;i++){
    const j=i+2
    check(cells.get('A'+j)===c.categories[i]&&cells.get('B'+j)===c.values[i],'工作簿第 '+j+' 行类目或测量值不一致')
    check(cells.get('C'+j)===n-i&&cells.get('D'+j)===c.min,'工作簿第 '+j+' 行位置错误')
    if(c.errors)check(cells.get('G'+j)===c.errors[i]&&cells.get('H'+j)===errorText(c,i),'工作簿第 '+j+' 行误差或标签不一致')
  }
  if(c.band)check(cells.get('E2')===c.band[0]&&cells.get('F2')===c.band[1],'工作簿参考带不一致')
  else check(!cells.has('E2')&&!cells.has('F2'),'工作簿出现额外的参考带')
  if(v.cite)check(cells.get('A'+(n+3))?.includes(v.cite),'工作簿缺少来源')
  check(chart===chartPart(v,t,rid,g),'标记、图内位置或坐标与源数据不一致')
  const slide=await part(zip,'ppt/slides/slide'+slideNumber+'.xml')
  const mode=checkIntervalFrame(slide,v,t,g)
  if(c.intervalMode==='native')check(mode==='legacy','应保留原生点图')
  else{
    if(c.intervalMode==='portable')check(mode==='portable','缺少指定的兼容图形')
    frames.add(mode)
    check(frames.size===1,'不能混用两种区间图导出方式')
  }
  return bookName
}

// Render the same inner plot coordinates as the native PowerPoint chart.
export function intervalSVG(v,t){
  const font=t.faces?.data||'Segoe UI',cn=t.faces?.cjk?.body||'Microsoft YaHei'
  const {c,n,label,colors:p,left,top,bw,bh,steps,tickDigits,split,fraction,rows}=geometry(v,t)
  const x0=v.x+left,y0=v.y+top,y1=y0+bh,px=x=>x0+fraction(x)*bw
  const txt=(x,y,str,size,col,anchor='start',bold=false,face=font)=>'<text x="'+decimal(x)+'" y="'+decimal(y)+'" fill="#'+col+'" text-anchor="'+anchor+'" font-family="'+face+','+cn+',sans-serif" font-size="'+decimal(size*4/3)+'" font-weight="'+(bold?700:400)+'" xml:space="preserve">'+xml(str)+'</text>'
  const rule=(a,b,u,e,col,thickness)=>'<line x1="'+decimal(a)+'" y1="'+decimal(b)+'" x2="'+decimal(u)+'" y2="'+decimal(e)+'" stroke="#'+col+'" stroke-width="'+thickness+'"/>'
  let s='<g role="img" aria-label="'+xml([c.title,c.errorLabel,label].filter(Boolean).join(t.language==='en'?', ':'，'))+'">'
  const gap=split?'x="'+decimal(v.x+4)+'" dy="30"':'dx="46"'
  s+='<text x="'+decimal(v.x+4)+'" y="'+decimal(v.y+32)+'" font-family="'+(t.language==='en'?font:cn)+',sans-serif" xml:space="preserve"><tspan fill="#'+p.ink+'" font-size="24" font-weight="700">'+xml(c.rowTitle||c.title)+'</tspan>'
  const caption=' fill="#'+p.muted+'" font-size="21.33" font-family="'+font+','+cn+',monospace">'
  if(c.errorLabel)s+='<tspan '+gap+caption+xml(c.errorLabel)+'</tspan>'
  if(label)s+='<tspan '+(c.errorLabel?'dx="46"':gap)+' font-size="21.33" fill="#C5CAD2">■ </tspan><tspan'+caption+xml(label)+'</tspan>'
  s+='</text>'
  if(c.band){
    const [a,b]=c.band.map(px)
    s+='<rect x="'+decimal(a)+'" y="'+decimal(y0)+'" width="'+decimal(b-a)+'" height="'+decimal(bh)+'" fill="#'+p.band+'"/>'
  }
  for(let j=0;j<=steps;j++){
    const x=x0+j*bw/steps
    s+=rule(x,y0,x,y1,'DBDEE3',.87)
    s+=txt(x,y1+33,nfmt(c.min+(c.max-c.min)*j/steps,tickDigits),16,p.muted,'middle')
  }
  for(let i=0;i<=n;i++){
    const y=y0+i*bh/n
    s+=rule(x0,y,x0+bw,y,i===n?'A1A8B1':'D8DCE1',i===n?1.13:.73)
  }
  for(const {i,x,y,strong,rad,side,dx,label:reading,left:low,right:high,err} of rows){
    s+=txt(x0-10,y+7.6,c.categories[i],17,strong?p.accent:p.muted,'end',strong)
    if(err){
      s+='<g data-error="'+i+'">'+rule(low,y,high,y,p.muted,2.4)+rule(low,y-6,low,y+6,p.muted,2.4)+rule(high,y-6,high,y+6,p.muted,2.4)+'</g>'
    }
    s+='<circle cx="'+decimal(x)+'" cy="'+decimal(y)+'" r="'+decimal(rad)+'" fill="#'+(strong?p.accent:p.point)+'" stroke="#FFFFFF" stroke-width="1.6"/>'
    const right=side==='r'
    if(side==='t')s+=txt(x+dx,y-rad-10,reading,17,strong?p.accent:p.ink,'middle',strong)
    else s+=txt(x+(right?1:-1)*(rad+8)+dx,y+7.6,reading,17,strong?p.accent:p.ink,right?'start':'end',strong)
  }
  return s+'</g>'
}
