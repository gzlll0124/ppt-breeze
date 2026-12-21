import test from 'node:test'
import assert from 'node:assert/strict'
import lib from '../vendor/office.cjs'
import {compileStory} from '../scripts/editor.mjs'
import {normalize} from '../scripts/model.mjs'
import {plans} from '../scripts/layout.mjs'
import {previewDocument,review} from '../scripts/preview.mjs'
import {makePptx} from '../scripts/office.mjs'
import {makePresentation} from '../scripts/present.mjs'
import {verify} from '../scripts/verify.mjs'

const {PptxGenJS,JSZip}=lib
// Fictional head counts at irregular times after a small shop opens.
const chart={type:'xy',title:'店内顾客（人）',xTitle:'营业时间（小时）',categories:['0','0.5','1','2','2.5','3','4'],
  values:[0,4,13,20,22,11,5],digits:0,unit:'人',min:0,max:24,steps:3,xMin:0,xMax:4,xStep:1}
const page=(patch={})=>({kind:'chart',title:'开门后两个半小时客流最高',chart:{...chart,...patch},cite:'模拟店内人数',notes:'逐次记录店内人数。'})
const deck=patch=>({theme:'study',typography:'folio',slides:[page(patch)]})
const key=(z,j=0)=>Object.keys(z.files).filter(f=>/^ppt\/charts\/chart\d+\.xml$/.test(f)).sort((a,b)=>a.localeCompare(b,undefined,{numeric:true}))[j]
const sheet='xl/worksheets/sheet1.xml'
const bytes=zip=>zip.generateAsync({type:'uint8array'})
const read=(z,file)=>z.file(file).async('string')
const bookName=zip=>Object.keys(zip.files).find(f=>f.endsWith('.xlsx'))
async function write(d){
  const file=await makePptx(d,PptxGenJS,JSZip)
  const audit=await verify(file,d,JSZip)
  return {file,audit,z:await JSZip.loadAsync(file)}
}
function node(d){
  return plans(d).pages[0].nodes.find(v=>v.type==='chart')
}

test('不等时间间隔保留两条数值轴、直线圆点、可编辑标题与独立的数值工作簿',async()=>{
  const d=deck(),{z,audit}=await write(d)
  assert.deepEqual([audit.nativeCharts,audit.workbooks,audit.drawings,audit.pictures],[1,1,0,0])
  const xml=await read(z,key(z))
  assert.equal((xml.match(/<c:valAx>/g)||[]).length,2)
  assert.equal((xml.match(/<c:ser>/g)||[]).length,1)
  assert.match(xml,/<c:scatterStyle val="lineMarker"\/>/)
  assert.match(xml,/<c:smooth val="0"\/>/)
  assert.match(xml,/<c:symbol val="circle"\/>/)
  assert.doesNotMatch(xml,/<c:(?:legend|catAx|lineChart|trendline)>/)
  for(const label of [chart.title,chart.xTitle])assert.ok(xml.includes('<a:t>'+label+'</a:t>'))
  assert.match(xml,/<c:xVal>\s*<c:numRef>\s*<c:f>Sheet1!\$A\$2:\$A\$8<\/c:f>/)
  assert.match(xml,/<c:yVal>\s*<c:numRef>\s*<c:f>Sheet1!\$B\$2:\$B\$8<\/c:f>/)
  const labels=[...xml.matchAll(/<c:dLbl><c:idx val="(\d+)"\/>([\s\S]*?)<\/c:dLbl>/g)]
  assert.deepEqual(labels.filter(m=>m[2].includes('<c:showVal val="1"/>')).map(m=>Number(m[1])),[0,4,6])
  const book=await JSZip.loadAsync(await z.file(bookName(z)).async('uint8array'))
  const rows=await read(book,sheet)
  for(const [j,n] of chart.values.entries()){
    assert.ok(rows.includes('<c r="A'+(j+2)+'"><v>'+chart.categories[j]+'</v></c>'))
    assert.ok(rows.includes('<c r="B'+(j+2)+'"><v>'+n+'</v></c>'))
  }
  assert.ok(rows.includes(page().cite))
})

test('预览按实测横坐标定位，读数可以隐藏，图框和两端点不跳动',async()=>{
  const d=deck(),blank=deck({labelsAt:[]}),html=previewDocument(d)
  const xs=[...html.matchAll(/<circle cx="([^"]+)"/g)].map(m=>Number(m[1]))
  assert.equal(xs.length,chart.values.length)
  for(const [i,x] of xs.entries())assert.ok(Math.abs((x-xs[0])/(xs.at(-1)-xs[0])-Number(chart.categories[i])/4)<1e-6)
  assert.match(html,/<polyline /)
  assert.match(html,/>22人<\/text>/)
  assert.doesNotMatch(html,/>13人<\/text>/)
  assert.deepEqual(node(blank).plot.points.map(p=>[p.x,p.y]),node(d).plot.points.map(p=>[p.x,p.y]))
  assert.doesNotMatch(previewDocument(blank),/>\d+人<\/text>/)
  const {z}=await write(blank)
  assert.doesNotMatch(await read(z,key(z)),/<c:dLbls>/)
  assert.deepEqual(review(d).issues,[])
})

test('故事稿只接受实际显示的关键读数，按指定点复核差值',async()=>{
  const story={theme:'study',pages:[{kind:'chart',claim:'从开门到峰值增加 22 人',source:{label:'模拟记录'},narration:'看曲线的最高点。',
    evidence:{chart:{...chart,labelsAt:[4,0]},comparisons:[{from:'point.0',to:'point.4',change:'up',target:'title',digits:0,unit:'人'}]},
    keep:[chart.title,chart.xTitle,'0人','22人']}]}
  const d=compileStory(story)
  assert.deepEqual(d.slides[0].chart.labelsAt,[0,4])
  assert.deepEqual(normalize(d),d)
  await write(d)
  story.pages[0].keep.push('13人')
  assert.throws(()=>compileStory(story),/漏掉/)
  story.pages[0].keep.pop()
  story.pages[0].evidence.chart.labelsAt=[0]
  assert.throws(()=>compileStory(story),/labelsAt/)
})

test('数字与数字字符串可递减，负号、小数和百分数单位不会变成百分比缩放',async()=>{
  const d=deck({title:'空位率（%）',xTitle:'距整点的时间（小时）',categories:[2,1.5,'1',0,'−0.5',-1,-2],
    values:[12.4,10,9,5.5,4.4,6,9.8],unit:'%',digits:1,xMin:-2,xMax:2,xStep:.5,labelsAt:[0,4,6]})
  assert.equal(node(d).plot.points[0].x>node(d).plot.points[1].x,true)
  assert.match(previewDocument(d),/>4\.4%<\/text>/)
  const {z}=await write(d)
  const xml=await read(z,key(z))
  assert.match(xml,/formatCode="0\.0&quot;%&quot;" sourceLinked="0"/)
  assert.match(xml,/<c:majorUnit val="0\.5"\/>/)
  assert.match(xml,/<c:v>-0\.5<\/c:v>/)
})

test('拒绝非数字、重复或折返横坐标、错误范围、过密刻度和不存在的标签',()=>{
  const xx=[0,.5,1,2,2.5,3,4]
  for(const v of ['','0.5%','2秒','0x1',' ',{},null,Infinity,NaN,'1e300',.5,.4])
    assert.throws(()=>normalize(deck({categories:[0,.5,v,...xx.slice(3)]})))
  for(const patch of [{xMin:1},{xMax:3},{xMax:Infinity},{xMin:null},{xStep:0},{xStep:-1},{xStep:NaN},{xStep:.01},
    {xTitle:''},{xTitle:'小时\n分钟'},{labelsAt:null},{labelsAt:[7]},{labelsAt:[-1]},{labelsAt:[2,2]},{labelsAt:['2']},
    {labelsAt:[.1]},{groupColors:true},{categories:xx.slice(1)},{unit:['%']}])assert.throws(()=>normalize(deck(patch)))
  assert.throws(()=>plans(deck({xStep:.2,xMin:100000,xMax:100004,categories:xx.map(x=>x+100000)})),/刻度/)
})

test('篡改横纵坐标、范围、系列、标签、字体及工作簿均会被拒绝',async()=>{
  const d=deck(),{file}=await write(d)
  const book=await JSZip.loadAsync(file)
  const embedded=bookName(book)
  for(const [path,before,after,reason] of [
    [key,'<c:v>0.5</c:v>','<c:v>0.6</c:v>',/横轴/],
    [key,'<c:v>13</c:v>','<c:v>30</c:v>',/纵轴/],
    [key,'Sheet1!$A$2:$A$8','Sheet1!$B$2:$B$8',/数据区域/],
    [key,'<c:smooth val="0"/>','<c:smooth val="1"/>',/平滑/],
    [key,'<c:majorUnit val="1"/>','<c:majorUnit val="2"/>',/刻度/],
    [key,'<c:max val="24"/>','<c:max val="30"/>',/纵轴/],
    [key,'<c:delete val="1"/>','<c:delete val="0"/>',/标签/],
    [key,'<c:showVal val="1"/>','<c:showVal val="0"/>',/标签/],
    [key,'<a:t>'+chart.xTitle+'</a:t>','<a:t>另一单位</a:t>',/横轴标题/],
    [key,'<a:latin typeface="Segoe UI"/>','<a:latin typeface="Georgia"/>',/标签|字体/],
    [sheet,'<c r="A3"><v>0.5</v>','<c r="A3"><v>0.6</v>',/工作簿.*A3/],
    [sheet,'<c r="A2"><v>0</v>','<c r="A2" t="s"><v>0</v>',/工作簿.*A2/],
    [sheet,'<c r="B2"><v>0</v>','<c r="B2"><v></v>',/工作簿.*B2/],
    [sheet,'<c r="B4"><v>13</v>','<c r="B4"><f>12+1</f><v>13</v>',/工作簿/],
    ['xl/sharedStrings.xml',chart.xTitle,'时间（秒）',/工作簿横轴标题/],
    ['xl/workbook.xml','name="Sheet1"','name="NewData"',/工作簿/],
    [sheet,page().cite,'别的来源',/工作簿缺少来源/]
  ]){
    const z=await JSZip.loadAsync(file)
    const pkg=path===key?z:await JSZip.loadAsync(await z.file(embedded).async('uint8array'))
    const fileName=path===key?key(z):path
    const xml=await read(pkg,fileName)
    assert.ok(xml.includes(before),before)
    pkg.file(fileName,xml.replace(before,()=>after))
    if(pkg!==z)z.file(embedded,await bytes(pkg))
    await assert.rejects(verify(await bytes(z),d,JSZip),reason,before)
  }
})

test('自由页中的图表整体揭示，首帧隐藏，后续帧只有一个图表及工作簿',async()=>{
  const sample={w:8,h:4,src:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAgAAAAECAIAAAA8r+mnAAAAIElEQVR4nGP4r8IAQgdASGBnnMDOOPaMr+wZXxmoJwEAfTQraZ+v37MAAAAASUVORK5CYII='}
  const slide={...page(),kind:'spread',parts:[
    {type:'title',rect:[56,40,1150,72]},
    {type:'text',rect:[60,195,300,88],size:27,text:'哪一时刻人最多？',id:'prompt'},
    {type:'image',media:sample,rect:[60,301,280,140],alt:'分区示意',marks:[{x:1,y:2,r:.5}]},
    {type:'chart',rect:[385,155,820,445],id:'count'}]}
  const d={theme:'study',slides:[{kind:'cover',title:'店内客流'},slide]}
  const score={version:1,pages:[{page:2,title:slide.title,kind:'reveal',animation_beats:[
    {cue:'试着猜一猜。'},{cue:'按开门后的时间读图。',show:['count']}]}]}
  const result=await makePresentation(d,score,PptxGenJS,JSZip)
  assert.equal(result.report.pages[0].targets.length,1)
  assert.equal(result.report.package.nativeCharts,1)
  assert.equal(result.report.package.pictures,1)
  const native=await JSZip.loadAsync(result.pptx)
  const xml=await read(native,'ppt/slides/slide2.xml')
  const id=xml.match(/<p:graphicFrame>[\s\S]*?<p:cNvPr id="(\d+)"/)?.[1]
  assert.equal(Number(id),result.report.pages[0].targets[0].spid)
  const z=await JSZip.loadAsync(result.steps)
  assert.equal(Object.keys(z.files).filter(f=>f.endsWith('.xlsx')).length,1)
  assert.doesNotMatch(await read(z,'ppt/slides/slide2.xml'),/<c:chart /)
  assert.equal((await read(z,'ppt/slides/slide3.xml')).match(/<c:chart /g)?.length,1)
  assert.match(await read(z,key(z)),/<c:scatterChart>/)
})

test('不同主题与数据字体、自动范围、转义、旧式类目表和混合图稿',async()=>{
  for(const [theme,typography,font] of [['study','folio','Segoe UI'],['mono','journal','Bahnschrift'],['print','lecture','Calibri'],['index',undefined,'Segoe UI']]){
    const d=deck({xMin:undefined,xMax:undefined,xStep:undefined,xTitle:'Hours < 5 & open',title:'A "count" & B'})
    Object.assign(d,{theme,typography})
    d.slides.unshift(page({type:'line',categories:chart.categories.map(x=>x+'时')}))
    d.slides.push(page({type:'bar'}))
    const {z,audit}=await write(d)
    assert.equal(audit.workbooks,3)
    assert.match(await read(z,key(z)),/<c:lineChart>/)
    assert.match(await read(z,key(z,2)),/<c:barChart>/)
    const xy=await read(z,key(z,1))
    assert.ok(xy.includes('<a:latin typeface="'+font+'"/>'))
    assert.match(xy,/Hours &lt; 5 &amp; open/)
    const html=previewDocument(d)
    assert.ok(html.includes('Hours &lt; 5 &amp; open'))
  }
})
