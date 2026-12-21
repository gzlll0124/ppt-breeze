// Reuse the bundled writer for the native frame, OPC relationships and
// workbook shell. Never turn a series, legend or data label into a shape.
import {esc,safeLink,units} from './model.mjs'
const item=(key,v)=>'<c:'+key+' val="'+v+'"/>'
const fill=color=>'<a:solidFill><a:srgbClr val="'+color+'"/></a:solidFill>'
const noLine='<a:ln><a:noFill/></a:ln>'
const line=(color,pt)=>'<a:ln w="'+Math.round(pt*12700)+'">'+fill(color)+'<a:prstDash val="solid"/><a:round/></a:ln>'
const fonts=(latin,ea)=>'<a:latin typeface="'+esc(latin)+'"/><a:ea typeface="'+esc(ea)+'"/><a:cs typeface="'+esc(latin)+'"/>'
const style=(g,pt,color,bold=false)=>'<c:txPr><a:bodyPr rot="0"/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="'+(pt*100)+'" b="'+Number(bold)+'">'+
  fill(color)+fonts(g.font,g.body)+'</a:defRPr></a:pPr><a:endParaRPr lang="'+g.lang+'"/></a:p></c:txPr>'
const numFmt=s=>'<c:numFmt formatCode="'+esc(s)+'" sourceLinked="0"/>'
const round=n=>+n.toFixed(6)
const col=j=>'BCDE'[j]
function title(g,t,text,axis=false){
  const layout=axis?'<c:layout/>':'<c:layout><c:manualLayout><c:xMode val="edge"/><c:yMode val="edge"/><c:x val="0"/><c:y val="0"/></c:manualLayout></c:layout>'
  return '<c:title><c:tx><c:rich><a:bodyPr rot="0"/><a:lstStyle/><a:p><a:pPr algn="'+(axis?'ctr':'l')+'"/><a:r><a:rPr lang="'+g.lang+
    '" sz="'+(100*(axis?g.tickSize:g.titleSize))+'" b="'+(axis||t.typography==='folio'?0:1)+'">'+fill(t.ink)+
    fonts(axis?g.font:g.latin,axis?g.body:g.heading)+'</a:rPr><a:t>'+esc(text)+'</a:t></a:r></a:p></c:rich></c:tx>'+layout+item('overlay',axis?0:1)+'</c:title>'
}
function ref(tag,formula,values,numeric=false){
  const kind=numeric?'num':'str'
  const points=values.map((v,i)=>'<c:pt idx="'+i+'"><c:v>'+esc(v)+'</c:v></c:pt>').join('')
  return '<c:'+tag+'><c:'+kind+'Ref><c:f>Sheet1!'+formula+'</c:f><c:'+kind+'Cache>'+
    (numeric?'<c:formatCode>General</c:formatCode>':'')+item('ptCount',values.length)+points+
    '</c:'+kind+'Cache></c:'+kind+'Ref></c:'+tag+'>'
}
function labels(g,s,t){
  if(!s.points.some(p=>p.label))return ''
  const show=item('showLegendKey',0)+item('showVal',1)+item('showCatName',0)+item('showSerName',0)+item('showPercent',0)+item('showBubbleSize',0)
  const offset=b=>b.dx||b.dy?'<c:layout><c:manualLayout>'+item('xMode','factor')+item('yMode','factor')+
    item('x',b.dx)+item('y',b.dy)+'</c:manualLayout></c:layout>':''
  const one=b=>offset(b)+numFmt(g.labelFormat)+'<c:spPr>'+(b.pos==='inEnd'||g.clearCanvas&&g.barWidth?'<a:noFill/>':fill(t.paper))+noLine+'</c:spPr>'+
    style(g,b.size||g.labelSize,b.color,true)+item('dLblPos',b.pos)+show
  const entries=s.points.map(p=>'<c:dLbl>'+item('idx',p.i)+(p.label?one(p.labelBox):item('delete',1))+'</c:dLbl>').join('')
  return '<c:dLbls>'+entries+one({pos:g.barWidth?'outEnd':'t',color:s.focus?t.accent:t.ink})+'</c:dLbls>'
}
function series(g,s,j,t,c){
  const end=c.categories.length+1,letter=col(j)
  const mark='<c:marker>'+item('symbol',s.mark)+item('size',s.marker)+'<c:spPr>'+fill(s.color)+line(t.paper,1)+'</c:spPr></c:marker>'
  const paint=g.barWidth?'<c:spPr>'+fill(s.color)+noLine+'</c:spPr>'+item('invertIfNegative',0):
    '<c:spPr>'+line(s.color,s.stroke)+'</c:spPr>'+mark
  return '<c:ser>'+item('idx',j)+item('order',j)+ref('tx','$'+letter+'$1',[s.name])+paint+labels(g,s,t)+
    ref('cat','$A$2:$A$'+end,c.categories)+ref('val','$'+letter+'$2:$'+letter+'$'+end,c.series[j].values,true)+
    (g.barWidth?'':item('smooth',0))+'</c:ser>'
}
function axes(g,c,t){
  const ticks=item('majorTickMark','none')+item('minorTickMark','none')+item('tickLblPos','low')
  const font=style(g,g.tickSize,t.muted)
  return '<c:catAx>'+item('axId',31001)+'<c:scaling>'+item('orientation','minMax')+'</c:scaling>'+item('delete',0)+item('axPos','b')+
    (c.xTitle?title(g,t,c.xTitle,true):'')+ticks+'<c:spPr>'+line(t.muted,.75)+'</c:spPr>'+font+
    item('crossAx',31002)+item('crosses',g.barWidth?'autoZero':'min')+item('auto',0)+item('lblAlgn','ctr')+
    item('lblOffset',g.below?260:100)+item('tickLblSkip',1)+item('tickMarkSkip',1)+item('noMultiLvlLbl',1)+'</c:catAx>'+
    '<c:valAx>'+item('axId',31002)+'<c:scaling>'+item('orientation','minMax')+item('max',c.max)+item('min',c.min)+'</c:scaling>'+
    item('delete',0)+item('axPos','l')+'<c:majorGridlines><c:spPr>'+line(t.line,.75)+'</c:spPr></c:majorGridlines>'+numFmt(g.axis.format)+
    ticks+'<c:spPr>'+noLine+'</c:spPr>'+font+item('crossAx',31001)+item('crosses','min')+item('crossBetween','between')+
    item('majorUnit',g.axis.step)+'</c:valAx>'
}
export function styleSeries(original,v,t){
  const {chart:c,plot:g,w,h}=v
  const tag='c:'+c.type+'Chart'
  if(!original.includes('<'+tag+'>')||(original.match(/<c:ser>/g)||[]).length!==g.groups.length||
    !original.includes('<c:date1904 ')||!original.includes('<c:externalData '))throw Error('多系列图表缺少原生图表或内嵌数据')
  const body=g.groups.map((s,j)=>series(g,s,j,t,c)).join('')
  const layout='<c:layout><c:manualLayout><c:layoutTarget val="inner"/><c:xMode val="edge"/><c:yMode val="edge"/><c:wMode val="factor"/><c:hMode val="factor"/>'+
    item('x',round(g.left/w))+item('y',round(g.top/h))+item('w',round(g.bw/w))+item('h',round(g.bh/h))+'</c:manualLayout></c:layout>'
  const start=g.barWidth?item('barDir','col')+item('grouping','clustered'):item('grouping','standard')
  const end=g.barWidth?item('gapWidth',g.gap)+item('overlap',g.overlap):item('marker',1)+item('smooth',0)
  const area='<c:spPr>'+(g.clearCanvas?'<a:noFill/>':fill(t.paper))+noLine+'</c:spPr>'
  const legend='<c:legend>'+item('legendPos','b')+'<c:layout/>'+item('overlay',0)+style(g,g.legendSize,t.ink)+'</c:legend>'
  const chart=item('lang',g.lang)+item('roundedCorners',0)+'<c:chart>'+title(g,t,g.title)+item('autoTitleDeleted',0)+'<c:plotArea>'+layout+
    '<'+tag+'>'+start+item('varyColors',0)+body+end+item('axId',31001)+item('axId',31002)+'</'+tag+'>'+
    axes(g,c,t)+area+'</c:plotArea>'+legend+item('plotVisOnly',1)+item('dispBlanksAs','gap')+item('showDLblsOverMax',1)+'</c:chart>'+area
  return original.replace(/<c:date1904\b[\s\S]*?(?=<c:externalData )/,()=>chart)
}

const spreadsheet='http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const xml='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
const excelString=text=>esc(text.replace(/_(?=x[\dA-Fa-f]{4}_)/g,'_x005F_'))
function sheetStyles(){
  const font=bold=>'<font>'+(bold?'<b/>':'')+'<sz val="11"/><name val="Calibri"/></font>'
  const xf='numFmtId="0" fillId="0" borderId="0"'
  return xml+'<styleSheet xmlns="'+spreadsheet+'"><fonts count="2">'+font(false)+font(true)+'</fonts>'+
    '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>'+
    '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>'+
    '<cellStyleXfs count="1"><xf '+xf+' fontId="0"/></cellStyleXfs><cellXfs count="2"><xf '+xf+' fontId="0" xfId="0"/>'+
    '<xf '+xf+' fontId="1" xfId="0" applyFont="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>'
}
export async function writeSeriesSheet(book,s,t){
  const c=s.chart,en=t.language==='en',count=c.series.length
  const headers=[c.xTitle||(en?'Category':'类别'),...c.series.map(group=>group.name)]
  const strings=[...new Set([...headers,...c.categories])]
  const source=[s.cite,safeLink(s.link)].filter(Boolean).join('   ')
  const str=(cell,text)=>'<c r="'+cell+'" t="s"'+(cell.slice(1)==='1'?' s="1"':'')+'><v>'+strings.indexOf(text)+'</v></c>'
  const row=(r,cells)=>'<row r="'+r+'">'+cells+'</row>'
  let rows=row(1,headers.map((v,j)=>str('ABCDE'[j]+'1',v)).join(''))
  c.categories.forEach((name,i)=>{
    // The stock sheet leaves zero cells empty. Serialize every measured
    // value explicitly, including zero, across every series column.
    const r=i+2
    rows+=row(r,str('A'+r,name)+c.series.map((group,j)=>'<c r="'+col(j)+r+'"><v>'+group.values[i]+'</v></c>').join(''))
  })
  const last=c.categories.length+(source?3:1)
  if(source)rows+=row(last,'<c r="A'+last+'" t="inlineStr"><is><t>'+excelString((en?'Source  ':'来源  ')+source)+'</t></is></c>')
  const cols=headers.map((v,j)=>{
    const width=Math.ceil(5+2*Math.max(units(v),...(!j?c.categories.map(units):[])))
    return '<col min="'+(j+1)+'" max="'+(j+1)+'" width="'+Math.min(66,Math.max(j?20:25,width))+'" customWidth="1"/>'
  }).join('')
  book.file('xl/styles.xml',sheetStyles())
  book.file('xl/sharedStrings.xml',xml+'<sst xmlns="'+spreadsheet+'" count="'+(headers.length+c.categories.length)+'" uniqueCount="'+strings.length+'">'+
    strings.map(v=>'<si><t>'+excelString(v)+'</t></si>').join('')+'</sst>')
  book.file('xl/worksheets/sheet1.xml',xml+'<worksheet xmlns="'+spreadsheet+'"><dimension ref="A1:'+col(count-1)+last+'"/>'+
    '<sheetViews><sheetView tabSelected="1" workbookViewId="0"/></sheetViews><sheetFormatPr baseColWidth="10" defaultRowHeight="19"/>'+
    '<cols>'+cols+'</cols><sheetData>'+rows+'</sheetData></worksheet>')
  // These sheets use plain ranges. Do not leave stale, unreferenced Excel
  // table metadata in the newly generated embedded workbook.
  book.remove('xl/tables/table1.xml')
  book.remove('xl/worksheets/_rels/sheet1.xml.rels')
  const manifest='[Content_Types].xml'
  book.file(manifest,(await book.file(manifest).async('string')).replace(/<Override PartName="\/xl\/tables\/table1\.xml"[^>]*\/>/g,''))
}
