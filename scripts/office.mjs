import {installLattices} from './lattice.mjs'
import {installRelations} from './relations.mjs'
import {installGuides} from './figure-labels.mjs'
import {setBackground} from './surface.mjs'
import {interfaceText} from './voices.mjs'
import {tableFont,figureParts} from './type.mjs'
import {requireLayers} from './layers.mjs'
import {installSketches} from './sketch-office.mjs'
import {installEquations} from './equation-office.mjs'
import * as intervals from './interval.mjs'
import {styleXY} from './xy.mjs'
import {styleSeries,writeSeriesSheet} from './series-office.mjs'
import {valueFormat} from './series.mjs'
import {numberChartParts} from './chart-parts.mjs'
import {patchBarColors} from './groups.mjs'
import {plans,inspectPage,sourceRect} from './layout.mjs'
import {esc,safeLink,numericColumn} from './model.mjs'
const box=v=>({x:v.x/96,y:v.y/96,w:v.w/96,h:v.h/96})
const pt=n=>Math.round(n*1.5)/2
const fontCN='Microsoft YaHei'
function addChart(sl,v,t,lib){
  const c=v.chart,line=c.type==='line'
  if(c.series){
    const groups=c.series.map(s=>({name:s.name,labels:[...c.categories],values:[...s.values]}))
    sl.addChart(line?lib.ChartType.line:lib.ChartType.bar,groups,
      {...box(v),objectName:v.name,showTitle:false,showLegend:true,lineSmooth:false,barDir:'col',barGrouping:'clustered'})
    return
  }
  if(c.type==='xy'){
    sl.addChart(lib.ChartType.scatter,[{name:c.xTitle,values:c.categories.map(Number)},{name:c.title,values:[...c.values]}],
      {...box(v),objectName:'XY chart',showTitle:false,showLegend:false,lineSmooth:false})
    return
  }
  const fmt=valueFormat(c.digits,c.unit)
  const {axis}=v
  const opts={...box(v),objectName:'Chart',showTitle:false,showLegend:false,showValue:true,
    chartColors:[t.accent],chartArea:{fill:{color:t.paper,...(v.clearCanvas?{transparency:100}:{})}},plotArea:{fill:{color:t.paper,...(v.clearCanvas?{transparency:100}:{})}},
    catAxisLabelColor:t.muted,catAxisLabelFontFace:t.faces?.[t.language==='en'?'latin':'cjk']?.body||fontCN,catAxisLabelFontSize:12,
    catAxisLineShow:true,catAxisLineColor:t.line,catAxisLabelPos:'low',
    catAxisMajorTickMark:'none',catAxisMinorTickMark:'none',catAxisLabelRotate:0,
    catAxisLineSize:1,catAxisOrientation:'minMax',catAxisTitleFontFace:fontCN,
    valAxisLabelColor:t.muted,valAxisLabelFontSize:12.5,valAxisLabelFontFace:t.faces?.data||'Segoe UI',
    valAxisMinVal:c.min,valAxisMaxVal:c.max,valAxisMajorUnit:axis.step,
    valAxisLineShow:false,valAxisMajorTickMark:'none',valAxisMinorTickMark:'none',
    valAxisLabelFormatCode:axis.format,valGridLine:{color:t.line,size:.7,style:'solid'},
    catAxisLabelFrequency:1,
    dataLabelPosition:line?'t':'outEnd',dataLabelColor:t.ink,dataLabelFormatCode:fmt,
    dataLabelFontSize:14.5,dataLabelFontFace:/[\u4e00-\u9fff]/.test(c.unit)?t.faces?.cjk?.body||fontCN:t.faces?.data||'Segoe UI Semibold',dataLabelFontBold:false,
    lineSize:2.8,lineDataSymbol:'circle',lineDataSymbolSize:8,
    lineDataSymbolLineColor:t.paper,lineDataSymbolLineSize:1,
    lineSmooth:false,barDir:'col',barGrouping:'clustered',showLabel:false,
    valAxisOrientation:'minMax',valAxisLabelPos:'low'}
  sl.addChart(line?lib.ChartType.line:lib.ChartType.bar,[{name:c.title,labels:c.categories,values:c.values}],opts)
}
function addTable(sl,v,t){
  const none={type:'none',pt:0,color:t.paper},bottom={type:'solid',pt:.8,color:t.line}
  const right=v.rows[0].map((_,k)=>numericColumn(v.rows,k))
  const data=v.rows.map((r,j)=>r.map((val,i)=>{
    const fontFace=tableFont(t,val,right[i],j===0)
    // PptxGenJS interprets embedded newlines in rich runs inconsistently.
    // Break only after the last fragment of each intended cell paragraph.
    let text=String(val)
    if(t.typography&&/\d/.test(text)){
      const lines=text.split('\n')
      const pieces=lines.flatMap((line,k)=>{
        const parts=figureParts(line,fontFace,t)
        return parts.map((p,n)=>({text:p.text,options:{fontFace:p.font,breakLine:k<lines.length-1&&n===parts.length-1}}))
      })
      if(pieces.some(p=>p.options.fontFace!==fontFace))text=pieces
    }
    return {text,options:{
      fontFace,...(v.headSize?{fontSize:pt(j===0?v.headSize:v.fs)}:{}),
      color:i===v.emphasis||j===v.emphasisRow?t.table:j===0?(t.semantic?t.ink:t.accent):t.ink,fill:{color:j===0?t.faint:t.paper},bold:j===0||i===v.emphasis||j===v.emphasisRow,
      border:[none,none,bottom,none],align:right[i]?'right':'left',valign:'middle'
    }}
  }))
  sl.addTable(data,{...box(v),autoPage:false,fontFace:fontCN,fontSize:pt(v.fs),objectName:'Evidence table',colW:v.widths.map(n=>n/96),
    rowH:v.rowH/96,margin:[0,.095,0,.095],verbose:false,paraSpaceBefore:0,paraSpaceAfter:0,
    valign:'middle',align:'left',border:[none,none,bottom,none]})
}
function notesParagraphs(s,t) {
  const locale=interfaceText(t)
  const src=[s.cite,safeLink(s.link)].filter(Boolean)
  const cue=(s.notes||'').split(/\n/).filter(Boolean)
  const row=(v,b=false)=>'<a:p><a:pPr marL="'+(b?0:228600)+'" indent="'+(b?0:-195000)+'">'+(b?'<a:buNone/>':'<a:buChar char="•"/>')+'</a:pPr><a:r><a:rPr lang="'+locale.lang+'" sz="1200" b="'+(b?1:0)+'"/><a:t>'+esc(v)+'</a:t></a:r></a:p>'
  return [(cue.length?row(locale.notes,true):''),...cue.map(v=>row(v)),(cue.length&&src.length?'<a:p/><a:p/>':''),(src.length?row(locale.source,true):''),...src.map(v=>row(v))].join('')||'<a:p/>'
}
// Split only the original text run inside each generated paragraph. Each
// word remains part of its text box. a:highlight follows text when edited.
function markDrawingML(xml,page){
  const nodes=page.nodes.filter(v=>v.type==='text')
  if(!nodes.some(v=>v.runs))return xml
  let idx=0
  const result=xml.replace(/<p:txBody>[\s\S]*?<\/p:txBody>/g,body=>{
    const node=nodes[idx++]
    if(!node?.runs)return body
    let line=0
    const marked=body.replace(/<a:r>(<a:rPr\b[^>]*>[\s\S]*?<\/a:rPr>)<a:t>([^<]*)<\/a:t><\/a:r>/g,(_,props,raw)=>{
      const pieces=node.runs[line++]
      if(!pieces||pieces.map(r=>r.text).join('')!==node.lines[line-1])throw Error('强调拆分影响原文')
      return pieces.map(run=>{
        const fill='<a:solidFill><a:srgbClr val="'+run.color+'"/></a:solidFill>'+
          (run.highlight?'<a:highlight><a:srgbClr val="'+run.highlight+'"/></a:highlight>':'')
        let style=props.replace(/^<a:rPr([^>]*)>/,(_,attrs)=>'<a:rPr'+attrs.replace(/ b="[^"]*"/g,'')+' b="'+(run.bold?'1':'0')+'">')
          .replace(/<a:solidFill>[\s\S]*?<\/a:solidFill>/,fill)
        if(run.fs!==undefined)style=style.replace(/^<a:rPr([^>]*)>/,(_,attrs)=>
          '<a:rPr'+attrs.replace(/ sz="[^"]*"/g,'')+' sz="'+Math.round(pt(run.fs)*100)+'">')
        if(run.font){
          style=style.replace(/<a:(?:latin|ea|cs)\b[^>]*\/>/g,tag=>tag.replace(/typeface="[^"]*"/,'typeface="'+esc(run.font)+'"'))
            .replace(/^<a:rPr([^>]*)>/,(_,a)=>'<a:rPr'+a.replace(/ i="[^"]*"/g,'')+' i="'+(run.italic?'1':'0')+'">')
        }
        return '<a:r>'+style+'<a:t>'+esc(run.text)+'</a:t></a:r>'
      }).join('')
    })
    if(line!==node.runs.length)throw Error('导出时强调位置与换行不一致')
    return marked
  })
  if(idx!==nodes.length)throw Error('导出时文字结构发生变化')
  return result
}
// Certain mathematical brackets are absent from common CJK fonts. Keep
// editable text, hyperlink and language properties. Switch the symbol alone,
// including inside speaker notes, without changing the original characters.
function mathFallback(xml){
  const special=/([⟦-⟯⟵-⟿⨀-⨉]+)/u
  if(!special.test(xml))return xml
  return xml.replace(/<a:r>(<a:rPr\b[^>]*?\/>|<a:rPr\b[^>]*>(?:(?!<\/a:r>)[\s\S])*?<\/a:rPr>)<a:t>([^<]*)<\/a:t><\/a:r>/g,(all,props,body)=>{
    if(!special.test(body)||props.includes('typeface="Cambria Math"'))return all
    let math=props.replace(/^<a:rPr([^<>]*)\/>$/,'<a:rPr$1></a:rPr>')
    const fam='<a:latin typeface="Cambria Math"/><a:ea typeface="Cambria Math"/><a:cs typeface="Cambria Math"/>'
    if(/<a:(?:latin|ea|cs)\b/.test(math)){
      math=math.replace(/<a:(?:latin|ea|cs)\b[^>]*\/>/g,t=>t.replace(/typeface="[^"]*"/,'typeface="Cambria Math"').replace(/ charset="[^"]*"/,''))
    }else math=math.replace('</a:rPr>',fam+'</a:rPr>')
    return body.split(special).map((v,i)=>v?'<a:r>'+(i%2?math:props)+'<a:t>'+v+'</a:t></a:r>':'').join('')
  })
}
// Group factual cell grids so that dragging a matrix or a proportion plot
// moves one editable figure. Each cell remains a native shape within it.
function groupCells(page){
  const matches=Array.from(page.matchAll(/<p:sp>[\s\S]*?<\/p:sp>/g))
  const groups=[]
  let last=null
  for(const m of matches){
    const xml=m[0],key=xml.match(/name="(ΔW|A|B|Share) (?:\d+,\d+|\d+ of \d+)"/)?.[1]
    if(!key||xml.includes('<p:txBody>')){last=null;continue}
    const box=xml.match(/<a:off x="(\d+)" y="(\d+)"\/><a:ext cx="(\d+)" cy="(\d+)"\/>/)
    if(!box)throw Error('无法确认原生矩阵坐标')
    const [,x,y,w,h]=box.map(Number)
    if(!last||last.key!==key){
      last={start:m.index,key,x,y,r:x+w,b:y+h}
      groups.push(last)
    }
    last.x=Math.min(last.x,x);last.y=Math.min(last.y,y)
    last.r=Math.max(last.r,x+w);last.b=Math.max(last.b,y+h)
    last.end=m.index+xml.length
  }
  for(const {start,end,key,x,y,r,b} of groups.reverse()){
    const xy=' x="'+x+'" y="'+y+'"/>',wh=' cx="'+(r-x)+'" cy="'+(b-y)+'"/>'
    const label=key==='Share'?'参数占比':'矩阵 '+key
    const item='<p:grpSp><p:nvGrpSpPr><p:cNvPr id="0" name="'+label+'"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off'+xy+'<a:ext'+wh+'<a:chOff'+xy+'<a:chExt'+wh+'</a:xfrm></p:grpSpPr>'+page.slice(start,end)+'</p:grpSp>'
    page=page.slice(0,start)+item+page.slice(end)
  }
  return page
}
// Keep the full PNG/JPEG and the fitted shape. Set the source window from
// pixels directly, without rounding an enlarged copy to slide coordinates.
function cropPictures(xml,page){
  const pics=page.nodes.filter(v=>v.type==='picture')
  if(!pics.some(v=>v.crop))return xml
  let index=0
  const result=xml.replace(/<p:pic>[\s\S]*?<\/p:pic>/g,pic=>{
    const v=pics[index++]
    if(!v?.crop)return pic
    if(!pic.includes('<a:stretch>')||pic.includes('<a:srcRect'))throw Error('不能确认图片裁切位置')
    const {l,t,r,b}=sourceRect(v)
    return pic.replace('<a:stretch>','<a:srcRect l="'+l+'" t="'+t+'" r="'+r+'" b="'+b+'"/><a:stretch>')
  })
  if(index!==pics.length)throw Error('导出时图片数量发生变化')
  return result
}
// A native glow keeps the ring visible over dark ink without a second shape
// that could be separated from the ring when editing in PowerPoint.
function outlineMarks(xml,page){
  const marks=new Map(page.nodes.flatMap(v=>(v.marks||[]).map(m=>[m.name,m])))
  if(!marks.size)return xml
  return xml.replace(/<p:sp>[\s\S]*?<\/p:sp>/g,shape=>{
    const mark=marks.get(shape.match(/<p:cNvPr\b[^>]*\bname="([^"]+)"/)?.[1])
    if(!mark||mark.shape==='rect')return shape
    const effect='<a:effectLst><a:glow rad="'+Math.round(mark.glow*9525)+'"><a:srgbClr val="'+mark.halo+'"><a:alpha val="100000"/></a:srgbClr></a:glow></a:effectLst>'
    return shape.replace('</p:spPr>',effect+'</p:spPr>')
  })
}
// A zoom has an independent editable crop but doesn't need another bitmap.
// Only coalesce byte-identical, page-local media generated by this writer.
async function shareZoomMedia(zip,num,plan){
  if(!plan.nodes.some(v=>v.zoom))return
  const key='ppt/slides/_rels/slide'+num+'.xml.rels'
  const xml=await zip.file(key).async('string')
  const bySize=new Map(),alias=new Map()
  const targets=new Set([...xml.matchAll(/Target="\.\.\/media\/(image-\d+-\d+\.(?:jpeg|png|jpg))"/g)].map(m=>m[1]))
  for(const name of targets){
    if(!name.startsWith('image-'+num+'-'))continue
    const data=await zip.file('ppt/media/'+name).async('uint8array')
    const size=name.split('.').pop()+data.length
    const candidates=bySize.get(size)||[]
    const same=candidates.find(other=>data.every((v,i)=>v===other.data[i]))
    if(same)alias.set(name,same.name)
    else{candidates.push({name,data});bySize.set(size,candidates)}
  }
  if(!alias.size)return
  zip.file(key,xml.replace(/Target="\.\.\/media\/([^"]+)"/g,(m,name)=>alias.has(name)?'Target="../media/'+alias.get(name)+'"':m))
  for(const name of alias.keys())zip.remove('ppt/media/'+name)
}
async function postprocess(zip,d,JSZip,pages,t){
  await numberChartParts(zip)
  // PptxGenJS may register a master for every page even if only one exists.
  const ct='[Content_Types].xml'
  const manifest=await zip.file(ct).async('string')
  zip.file(ct,manifest.replace(/<Override\b[^>]*?PartName="\/(ppt\/slideMasters\/slideMaster[0-9]+\.xml)"[^>]*?\/>/g,(all,key)=>zip.file(key)?all:''))
  let chartIndex=0
  for(const [i,s] of d.slides.entries()){
    const num=i+1
    await shareZoomMedia(zip,num,pages[i])
    const notes='ppt/notesSlides/notesSlide'+num+'.xml'
    const xml=await zip.file(notes).async('string')
    const updated=xml.replace(/<p:sp>[\s\S]*?<\/p:sp>/g,block=>block.includes('type="body"')?
      block.replace(/<p:txBody>[\s\S]*?<\/p:txBody>/,'<p:txBody><a:bodyPr/><a:lstStyle/>'+notesParagraphs(s,t)+'</p:txBody>'):block)
    zip.file(notes,mathFallback(updated))
    {
      const key='ppt/slides/slide'+num+'.xml'
      const page=setBackground(outlineMarks(cropPictures(await zip.file(key).async('string'),pages[i]),pages[i]),pages[i].surface)
      const corrected=markDrawingML(page,pages[i]).replace(/<p:sp>[\s\S]*?<\/p:sp>/g,sp=>sp.includes('name="Page number"')?sp.replace('<a:r>','<a:fld id="{A191CC20-E9CC-4455-977D-'+String(num).padStart(12,'0')+'}" type="slidenum">').replace('</a:r>','</a:fld>'):sp)
      // Each drawable has a unique drawing ID, including table frames.
      let id=0
      const figures=installRelations(installLattices(groupCells(mathFallback(corrected)),pages[i]),pages[i])
      const objects=installEquations(installSketches(installGuides(figures,pages[i]),pages[i]),pages[i])
      zip.file(key,objects.replace(/<p:cNvPr\b[^>]*>/g,tag=>tag.replace(/\bid="\d+"/,'id="'+(++id)+'"')))
    }
    if(!s.chart)continue
    const idx=++chartIndex
    const grouped=pages[i].nodes.find(v=>v.type==='chart'&&v.groupColors)
    if(grouped||s.chart.type==='xy'||s.chart.series){
      const chartPath=Object.keys(zip.files).filter(f=>/^ppt\/charts\/chart\d+\.xml$/.test(f)).sort((a,b)=>a.localeCompare(b,undefined,{numeric:true}))[idx-1]
      if(!chartPath)throw Error('该页缺少原生图表')
      const chart=await zip.file(chartPath).async('string')
      const style=s.chart.series?styleSeries:styleXY
      zip.file(chartPath,grouped?patchBarColors(chart,grouped.groupColors):style(chart,pages[i].nodes.find(v=>v.type==='chart'),t))
    }
    const files=Object.keys(zip.files).filter(f=>/^ppt\/embeddings\/.*\.xlsx$/.test(f)).sort((a,b)=>a.localeCompare(b,undefined,{numeric:true}))
    const path=files[idx-1]
    if(!path)throw Error('图表缺失内嵌工作簿')
    const book=await JSZip.loadAsync(await zip.file(path).async('uint8array'))
    if(s.chart.series){
      await writeSeriesSheet(book,s,t)
      zip.file(path,await book.generateAsync({type:'uint8array',compression:'DEFLATE'}))
      continue
    }
    const key='xl/worksheets/sheet1.xml'
    const n=s.chart.values.length+3
    const source=[s.cite,safeLink(s.link)].filter(Boolean).join('   ')
    let worksheet=await book.file(key).async('string')
    if(s.chart.type==='xy')worksheet=worksheet.replace('<sheetData>','<cols><col min="1" max="2" width="32" customWidth="1"/></cols><sheetData>')
    // A blank cell and a measured zero have different semantics in Excel.
    s.chart.values.forEach((value,j)=>{
      if(value===0)worksheet=worksheet.replace(new RegExp('(<c [^>]*r="B'+(j+2)+'"[^>]*>)([\\s\\S]*?)(</c>)'),(_,open,contents,close)=>open+contents.replace(/<v>\s*<\/v>|<v\s*\/>/,'<v>0</v>')+close)
    })
    if(source){
      worksheet=worksheet.replace('</sheetData>','<row r="'+n+'"><c r="A'+n+'" t="inlineStr"><is><t>'+esc(interfaceText(t).source+'  '+source)+'</t></is></c></row></sheetData>')
      .replace(/<dimension ref="[^"]*"\/>/,'<dimension ref="A1:B'+n+'"/>')
    }
    book.file(key,worksheet)
    zip.file(path,await book.generateAsync({type:'uint8array',compression:'DEFLATE'}))
    if(s.chart.type==='interval')await intervals.patchInterval(zip,num,pages[i].nodes.find(n=>n.type==='interval'),t,JSZip)
  }
}
export async function makePptx(doc,PptxGenJS,JSZip){
  const {d,t,pages}=plans(doc)
  requireLayers(d)
  return writePlans({d,t,pages},PptxGenJS,JSZip)
}
// Internal renderer for already compiled frames. Compute geometry only once,
// so a presenter click never moves a label or rescales the remaining evidence.
import {asParagraph} from './prose.mjs'
export async function writePlans({d,t,pages},PptxGenJS,JSZip){
  pages=pages.map(p=>({...p,nodes:p.nodes.map(asParagraph)}))
  const pptx=new PptxGenJS()
  pptx.layout='LAYOUT_WIDE';pptx.title=d.title;pptx.author='ppt-breeze';pptx.company='';pptx.subject=d.title
  pptx.theme={headFontFace:t.head,bodyFontFace:t.faces?.[d.language==='en'?'latin':'cjk']?.body||fontCN,lang:interfaceText(t).lang}
  for(const [i,plan] of pages.entries()){
    const s=d.slides[i],sl=pptx.addSlide(),issues=inspectPage(plan)
    if(issues.length)throw Error('第 '+(i+1)+' 页，'+issues[0])
    sl.background={color:plan.paper}
    let pictureNumber=0
    for(const v of plan.nodes){
      if(v.type==='text'){
        const options={...box(v),objectName:v.name,fontFace:v.font,fontSize:pt(v.fs),align:v.align,valign:v.nativeWrap&&v.valign||'middle',lang:interfaceText(t).lang,
          color:v.color,bold:v.bold,...(v.italic?{italic:true}:{}),margin:0,paraSpaceAfter:0,paraSpaceBefore:0,lineSpacing:pt(v.lead),wrap:!!v.nativeWrap,
          transparency:0,indent:0,breakLine:false,rtlMode:false}
        if(v.fill)options.fill={color:v.fill}
        sl.addText(v.lines.join('\n'),options)
      }
      if(v.type==='rule'){
        const flipH=v.x2<v.x,flipV=v.y2<v.y
        const opt={x:Math.min(v.x,v.x2)/96,y:Math.min(v.y,v.y2)/96,w:Math.abs(v.x-v.x2)/96,h:Math.abs(v.y-v.y2)/96,
          objectName:v.arrow?'Direction':'Rule',line:{color:v.color,width:v.thickness*.75}}
        // The bounding rectangle loses the sign of a slope. An upward line
        // needs a reflected local frame, and arrows must follow source order.
        if(v.x2!==v.x&&v.y2!==v.y&&flipH!==flipV)opt.flipV=true
        const reversed=flipH||(v.x===v.x2&&flipV)
        if(v.arrow)opt.line[reversed?'beginArrowType':'endArrowType']='triangle'
        sl.addShape(pptx.ShapeType.line,opt)
      }
      if(v.type==='cell'||v.type==='bar')sl.addShape(pptx.ShapeType.rect,{...box(v),objectName:v.name,fill:{color:v.color},line:{transparency:100}})
      if(['lattice','relations','legend','sketch','equation'].includes(v.type))sl.addShape(pptx.ShapeType.rect,{...box(v),objectName:v.name})
      if(v.type==='picture'){
        sl.addImage({...box(v),data:v.image,altText:v.alt,objectName:++pictureNumber===1?'Figure':'Figure '+pictureNumber})
        for(const m of v.marks||[])sl.addShape(m.shape==='rect'?pptx.ShapeType.rect:pptx.ShapeType.ellipse,{...box(m),objectName:m.name,line:{color:m.color,width:m.stroke*.75}})
        if(v.guideGroup)sl.addShape(pptx.ShapeType.rect,{...box(v),objectName:v.guideGroup.name})
      }
      if(v.type==='table')addTable(sl,v,t)
      if(v.type==='interval')intervals.addInterval(sl,v,t,pptx)
      if(v.type==='chart')addChart(sl,v,t,pptx)
    }
    sl.addNotes(' ')
  }
  const zip=await JSZip.loadAsync(await pptx.write({outputType:'uint8array'}))
  await postprocess(zip,d,JSZip,pages,t)
  return zip.generateAsync({type:'uint8array',compression:'DEFLATE',compressionOptions:{level:6}})
}
