// Audit serialized ranges and cached values against the source independently.
// This reader targets fresh ppt-breeze exports, with exactly one worksheet.
import {safeLink} from './model.mjs'
const check=(ok,msg)=>{if(!ok)throw Error(msg)}
const columns='ABCDE'
export function verifySeries(tree,chart,node,t,msg,{child,children,descendants,textOf}){
  const {chart:c,plot:g,w,h}=node,bar=c.type==='bar'
  const one=(root,tag)=>children(root,tag).length===1?child(root,tag):undefined
  const is=(root,k,val)=>one(root,'c:'+k)?.a.val===String(val)
  const color=root=>one(one(root,'a:solidFill'),'a:srgbClr')?.a.val
  const fmt=(root,code)=>one(root,'c:numFmt')?.a.formatCode===code&&one(root,'c:numFmt').a.sourceLinked==='0'
  const style=(root,size,ink)=>{
    const props=descendants(one(root,'c:txPr'),'a:defRPr')
    return props.length===1&&props[0].a.sz===String(size*100)&&color(props[0])===ink&&
      one(props[0],'a:latin')?.a.typeface===g.font&&one(props[0],'a:ea')?.a.typeface===g.body
  }
  const frame=children(tree,'p:graphicFrame').find(n=>descendants(n,'c:chart').length)
  const xf=one(frame,'p:xfrm'),off=one(xf,'a:off')?.a,ext=one(xf,'a:ext')?.a
  const coords=[off?.x,off?.y,ext?.cx,ext?.cy]
  check(frame&&!one(one(frame,'p:nvGraphicFramePr'),'p:cNvPr')?.a.hidden&&[node.x,node.y,w,h].every(
    (v,i)=>coords[i]===String(Math.round(v/96*914400))),msg+'多系列图表位置或尺寸不一致')
  const body=one(chart,'c:chart'),plot=one(body,'c:plotArea'),data=one(plot,'c:'+c.type+'Chart')
  const legend=one(body,'c:legend')
  check(data&&is(chart,'lang',g.lang)&&is(body,'autoTitleDeleted',0)&&textOf(one(body,'c:title'))===g.title&&
    is(body,'dispBlanksAs','gap')&&one(chart,'c:externalData')&&is(child(chart,'c:externalData'),'autoUpdate',0),msg+'图表类型、图题、单位或工作簿关联不一致')
  check(is(legend,'legendPos','b')&&is(legend,'overlay',0)&&!descendants(legend,'c:legendEntry').length&&
    style(legend,g.legendSize,t.ink),msg+'图例缺失、被隐藏或字体不一致')
  const layout=one(one(plot,'c:layout'),'c:manualLayout')
  check(is(layout,'layoutTarget','inner')&&is(layout,'xMode','edge')&&is(layout,'yMode','edge')&&
    is(layout,'wMode','factor')&&is(layout,'hMode','factor')&&
    [['x',g.left/w],['y',g.top/h],['w',g.bw/w],['h',g.bh/h]].every(([k,v])=>is(layout,k,+v.toFixed(6))),msg+'绘图区位置不一致')
  const series=children(data,'c:ser')
  check(series.length===c.series.length&&descendants(chart,'c:ser').length===series.length&&
    plot.children.filter(v=>/Chart$/.test(v.tag)).length===1&&is(data,'varyColors',0)&&
    !['c:dPt','c:trendline','c:errBars','c:upDownBars','c:dropLines','c:hiLowLines'].some(k=>descendants(chart,k).length),
    msg+'图表系列数量或数据标记不一致')
  check(bar?is(data,'grouping','clustered')&&is(data,'barDir','col')&&is(data,'gapWidth',g.gap)&&is(data,'overlap',g.overlap):
    is(data,'grouping','standard')&&is(data,'marker',1)&&is(data,'smooth',0),msg+'请保持分组柱形或非平滑的同轴折线')
  const ids=children(data,'c:axId'),catAxis=one(plot,'c:catAx'),valAxis=one(plot,'c:valAx')
  check(ids.length===2&&ids[0].a.val!==ids[1].a.val&&plot.children.filter(v=>/Ax$/.test(v.tag)).length===2&&
    catAxis&&valAxis,msg+'需要共用一条类别轴和一条数值轴')
  for(const [i,axis] of [catAxis,valAxis].entries()){
    const range=one(axis,'c:scaling')
    check(is(axis,'axId',ids[i].a.val)&&is(axis,'crossAx',ids[1-i].a.val)&&is(axis,'axPos',i?'l':'b')&&
      is(axis,'delete',0)&&is(axis,'tickLblPos','low')&&is(axis,'crosses',!i&&bar?'autoZero':'min')&&
      !child(axis,'c:crossesAt')&&is(range,'orientation','minMax')&&!child(range,'c:logBase')&&style(axis,g.tickSize,t.muted),
      msg+'坐标轴方向、交点或刻度不一致')
    if(i===0)check(range.children.length===1&&is(axis,'tickLblSkip',1)&&is(axis,'lblOffset',g.below?260:100)&&
      children(axis,'c:title').length===Number(!!c.xTitle)&&textOf(child(axis,'c:title'))===(c.xTitle||''),msg+'类别轴标签或标题不一致')
    else check(is(range,'min',c.min)&&is(range,'max',c.max)&&is(axis,'majorUnit',g.axis.step)&&
      is(axis,'crossBetween','between')&&fmt(axis,g.axis.format),msg+'纵轴范围、刻度或单位不一致')
  }
  function reference(ser,key,col,values,where){
    const numeric=key==='val',kind=numeric?'num':'str'
    const holder=one(ser,'c:'+key),ref=one(holder,'c:'+kind+'Ref'),cache=one(ref,'c:'+kind+'Cache')
    const formula='Sheet1!$'+col+(key==='tx'?'$1':'$2:$'+col+'$'+(values.length+1))
    check(holder?.children.length===1&&ref?.children.length===2&&one(ref,'c:f')?.text===formula&&cache,where+'引用区域不一致')
    const pts=children(cache,'c:pt')
    check(is(cache,'ptCount',values.length)&&pts.length===values.length&&cache.children.length===values.length+(numeric?2:1)&&
      (!numeric||one(cache,'c:formatCode')?.text==='General'),where+'缓存数量或格式不一致')
    for(const [k,v] of values.entries()){
      const p=pts[k]
      check(p.a.idx===String(k)&&p.children.length===1&&one(p,'c:v')?.text===String(v),where+'缓存不一致 '+col+(key==='tx'?1:k+2))
    }
  }
  function offset(d,box){
    const entry=one(one(d,'c:layout'),'c:manualLayout')
    return box?.dx||box?.dy?is(entry,'xMode','factor')&&is(entry,'yMode','factor')&&
      is(entry,'x',box.dx)&&is(entry,'y',box.dy):!child(d,'c:layout')
  }
  const mask=(d,pos,ink,box)=>fmt(d,g.labelFormat)&&is(d,'dLblPos',pos)&&is(d,'showVal',1)&&
    ['showLegendKey','showCatName','showSerName','showPercent','showBubbleSize'].every(k=>is(d,k,0))&&
    !['delete','tx'].some(k=>child(d,'c:'+k))&&offset(d,box)&&style(d,box?.size||g.labelSize,ink)
  check(descendants(chart,'c:dLbls').length===c.series.filter(s=>s.labelsAt.length).length,msg+'图表标签数量不一致')
  for(const [j,ser] of series.entries()){
    const s=c.series[j],p=g.groups[j],col=columns[j+1],where=msg+'第 '+(j+1)+' 个系列「'+s.name+'」'
    check(is(ser,'idx',j)&&is(ser,'order',j),where+'序号不一致')
    reference(ser,'tx',col,[s.name],where+'名称')
    reference(ser,'cat','A',c.categories,where+'类别')
    reference(ser,'val',col,s.values,where+'读数')
    const sp=one(ser,'c:spPr'),marker=one(ser,'c:marker'),ln=one(sp,'a:ln')
    if(bar)check(color(sp)===p.color&&is(ser,'invertIfNegative',0)&&!marker&&!child(ser,'c:smooth'),where+'柱形颜色或负值显示不一致')
    else check(is(ser,'smooth',0)&&is(marker,'symbol',p.mark)&&is(marker,'size',p.marker)&&
      color(one(marker,'c:spPr'))===p.color&&color(ln)===p.color&&ln.a.w===String(Math.round(p.stroke*12700))&&
      !child(ln,'a:noFill'),where+'折线、标记或颜色不一致，禁止平滑')
    const group=one(ser,'c:dLbls'),entries=children(group,'c:dLbl')
    check(group?s.labelsAt.length&&entries.length===c.categories.length&&mask(group,bar?'outEnd':'t',p.focus?t.accent:t.ink):
      !s.labelsAt.length&&!children(ser,'c:dLbls').length,where+'标签组与原稿不一致')
    for(const [i,entry] of entries.entries()){
      const box=p.points[i].labelBox
      check(is(entry,'idx',i)&&(box?mask(entry,box.pos,box.color,box):is(entry,'delete',1)&&entry.children.length===2),
        where+'标签、单位或位置不一致 '+col+(i+2))
    }
  }
}

export async function verifySeriesSheet(book,s,t,msg,{readPart,child,children,descendants}){
  const c=s.chart,fail=msg+'多系列图表工作簿'
  const [root,workbook,links,sheet,ss,styles]=await Promise.all(['_rels/.rels','xl/workbook.xml','xl/_rels/workbook.xml.rels',
    'xl/worksheets/sheet1.xml','xl/sharedStrings.xml','xl/styles.xml'].map(key=>readPart(book,key)))
  const relationship=(parent,kind,path,id)=>{
    const entries=children(parent,'Relationship')
    const matches=entries.filter(v=>v.a.Type?.endsWith('/'+kind))
    const a=matches[0]?.a
    return matches.length===1&&!a.TargetMode&&a.Target===path&&(!id||a.Id===id)&&entries.filter(v=>v.a.Id===a.Id).length===1
  }
  const tabs=children(child(workbook,'sheets'),'sheet')
  check(relationship(root,'officeDocument','xl/workbook.xml')&&children(workbook,'sheets').length===1&&
    tabs.length===1&&tabs[0].a.name==='Sheet1'&&!tabs[0].a.state&&tabs[0].a['r:id']&&
    relationship(links,'worksheet','worksheets/sheet1.xml',tabs[0].a['r:id'])&&relationship(links,'sharedStrings','sharedStrings.xml')&&
    Object.keys(book.files).filter(k=>/^xl\/worksheets\/[^/]+\.xml$/.test(k)).length===1,fail+'关联、表名或表数不一致')
  const formats=children(child(styles,'cellXfs'),'xf')
  check(relationship(links,'styles','styles.xml')&&formats.length===2&&formats.every(f=>f.a.numFmtId==='0'),fail+'数字格式不一致')
  check(children(sheet,'sheetData').length===1&&!descendants(sheet,'f').length&&!descendants(sheet,'mergeCell').length&&
    !descendants(sheet,'col').some(n=>n.a.hidden||Number(n.a.width)<=0),fail+'仅允许可见的原始读数')
  const strings=children(ss,'si').map(v=>{
    check(v.children.length===1&&child(v,'t'),fail+'字符串格式不正确')
    return child(v,'t').text
  })
  const encode=text=>text.replace(/_(?=x[\dA-Fa-f]{4}_)/g,'_x005F_')
  const en=t.language==='en',source=[s.cite,safeLink(s.link)].filter(Boolean).join('   ')
  const rows=[[c.xTitle||(en?'Category':'类别'),...c.series.map(o=>o.name)],
    ...c.categories.map((name,i)=>[name,...c.series.map(o=>o.values[i])])]
  const names=[...rows[0],...c.categories]
  check(ss.a.count===String(names.length)&&ss.a.uniqueCount===String(strings.length)&&
    strings.length===new Set(names).size&&new Set(strings).size===strings.length,fail+'字符串数量不一致')
  const actual=children(child(sheet,'sheetData'),'row')
  const last=rows.length+(source?2:0)
  check(actual.length===rows.length+Number(!!source)&&child(sheet,'dimension')?.a.ref==='A1:'+columns[c.series.length]+last,fail+'数据范围不一致')
  for(const [i,expected] of rows.entries()){
    const row=actual[i],cells=children(row,'c')
    check(row.a.r===String(i+1)&&!row.a.hidden&&cells.length===expected.length,fail+'第 '+(i+1)+' 行缺失、重复或被隐藏')
    for(const [j,value] of expected.entries()){
      const cell=cells[j],address=columns[j]+(i+1),v=child(cell,'v')?.text
      check(cell.a.r===address&&cell.children.length===1&&(i?!cell.a.s:cell.a.s==='1'),fail+'单元格地址或样式不一致 '+address)
      if(typeof value==='number')check((!cell.a.t||cell.a.t==='n')&&v===String(value),fail+'数字不一致 '+address)
      else check(cell.a.t==='s'&&/^\d+$/.test(v)&&strings[Number(v)]===encode(value),fail+(i?'类别':'表头')+'不一致 '+address)
    }
  }
  if(source){
    const row=actual.at(-1),cell=child(row,'c')
    check(row.a.r===String(last)&&!row.a.hidden&&row.children.length===1&&cell?.a.r==='A'+last&&cell.a.t==='inlineStr'&&
      child(child(cell,'is'),'t')?.text===encode((en?'Source  ':'来源  ')+source),fail+'缺少来源')
  }
}
