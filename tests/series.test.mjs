import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import lib from '../vendor/office.cjs'
import {normalize,normalizeSlide} from '../scripts/model.mjs'
import {compileStory} from '../scripts/editor.mjs'
import {comparisonProblems} from '../scripts/comparisons.mjs'
import {plans} from '../scripts/layout.mjs'
import {previewDocument,review} from '../scripts/preview.mjs'
import {critique,polish} from '../scripts/quality.mjs'
import {colors,contrast} from '../scripts/colors.mjs'
import {makePptx,writePlans} from '../scripts/office.mjs'
import {verify} from '../scripts/verify.mjs'
import {makePresentation,checkPresentation} from '../scripts/present.mjs'
import {planSeries} from '../scripts/series-plan.mjs'
import {seriesNumber} from '../scripts/series.mjs'

const {PptxGenJS,JSZip}=lib
const story=JSON.parse(await readFile(new URL('./fixtures/series.story.json',import.meta.url),'utf8'))
const groups=()=>[{name:'West',values:[0,11,23]},{name:'East',values:[4,0,29]}]
const chart=(patch={})=>({type:'bar',title:'Library pickups',unit:'books',categories:['Mon','Tue','Wed'],series:groups(),focusSeries:1,...patch})
const slide=(patch={})=>({kind:'chart',title:'East closed Wednesday ahead',chart:chart(patch),cite:'Simulated log',notes:'First look at Wednesday.'})
const deck=(patch={})=>({theme:'study',typography:'folio',slides:[slide(patch)]})
const node=d=>plans(d).pages[0].nodes.find(n=>n.type==='chart')
const part=(z,k)=>z.file(typeof k==='function'?k(z):k).async('string')
const toBytes=z=>z.generateAsync({type:'uint8array'})
const sheet='xl/worksheets/sheet1.xml'
const charts=z=>Object.keys(z.files).filter(k=>/^ppt\/charts\/chart\d+\.xml$/.test(k)).sort((a,b)=>a.localeCompare(b,undefined,{numeric:true}))
const first=z=>charts(z)[0]
const bookName=z=>Object.keys(z.files).find(k=>k.endsWith('.xlsx'))
const readBook=z=>z.file(bookName(z)).async('uint8array').then(buf=>JSZip.loadAsync(buf))
const chartSeries=xml=>[...xml.matchAll(/<c:ser>([\s\S]*?)<\/c:ser>/g)].map(m=>m[1])
async function render(doc){
  const bytes=await makePptx(doc,PptxGenJS,JSZip)
  const audit=await verify(bytes,doc,JSZip)
  return {bytes,audit,z:await JSZip.loadAsync(bytes)}
}
async function damaged(doc,bytes,key,find,replace,reason){
  const z=await JSZip.loadAsync(bytes)
  if(typeof key==='function')key=key(z)
  const pkg=key.startsWith('ppt/')?z:await readBook(z)
  const before=await part(pkg,key)
  const after=typeof find==='function'?find(before):before.replace(find,()=>replace)
  assert.notEqual(after,before,String(find))
  pkg.file(key,after)
  if(z!==pkg)z.file(bookName(z),await toBytes(pkg))
  await assert.rejects(verify(await toBytes(z),doc,JSZip),reason,String(find))
}
test('示例可复写、审稿、打磨和导出，图题、图例和选择性读数都在图表内',async()=>{
  const doc=compileStory(story)
  assert.deepEqual(normalize(doc),doc)
  assert.deepEqual(review(doc).issues,[])
  assert.ok(!critique(doc).findings.some(f=>f.priority==='P0'))
  assert.deepEqual(polish(doc).doc.slides.map(v=>v.chart),doc.slides.map(v=>v.chart))
  const {z,audit}=await render(doc)
  assert.deepEqual([audit.nativeCharts,audit.workbooks,audit.pictures,audit.drawings],[2,2,0,0])
  for(const [i,s] of doc.slides.entries()){
    const xml=await part(z,charts(z)[i])
    const series=chartSeries(xml)
    assert.equal(series.length,2)
    assert.match(xml,/<c:legend><c:legendPos val="b"\/>/)
    assert.equal((xml.match(/<c:catAx>/g)||[]).length,1)
    assert.equal((xml.match(/<c:valAx>/g)||[]).length,1)
    assert.ok(xml.includes('<a:t>'+s.chart.title+'</a:t>'))
    for(const [j,data] of s.chart.series.entries()){
      const raw=series[j],col='BC'[j],end=s.chart.categories.length+1
      for(const ref of ['$'+col+'$1','$A$2:$A$'+end,'$'+col+'$2:$'+col+'$'+end])assert.ok(raw.includes('<c:f>Sheet1!'+ref+'</c:f>'))
      assert.ok(raw.includes('<c:v>'+data.name+'</c:v>'))
      const visible=[...raw.matchAll(/<c:dLbl><c:idx val="(\d+)"\/>([\s\S]*?)<\/c:dLbl>/g)].filter(m=>m[2].includes('<c:showVal val="1"/>'))
      assert.deepEqual(visible.map(m=>Number(m[1])),data.labelsAt)
      if(data.labelsAt.length)assert.match(raw,/formatCode="0&quot;%&quot;" sourceLinked="0"/)
    }
    if(!i)assert.match(xml,/<c:barDir val="col"\/><c:grouping val="clustered"\/>/)
    else{
      assert.match(xml,/<c:lineChart><c:grouping val="standard"\/>/)
      assert.equal((xml.match(/<c:smooth val="0"\/>/g)||[]).length,3)
      assert.doesNotMatch(xml,/<c:trendline|<c:smooth val="1"/)
    }
  }
})
test('四个系列在 B 至 E 列独立保存，保留零、负数、小数、类别及带转义符号的名称',async()=>{
  const names=['A & B','North < 4','East "5"','South']
  const series=names.map((name,j)=>({name,values:[j===2?-4-j:j,0,j+8.25],labelsAt:[]}))
  const doc=deck({series,xTitle:'Day & time',categories:['Mon < noon','Tue & Wed','Thu'],unit:'ms'})
  doc.slides[0].link='https://example.org/table?day=1&mode=2'
  const {z}=await render(doc),xml=await part(z,first),book=await readBook(z)
  const rows=await part(book,sheet),strings=await part(book,'xl/sharedStrings.xml')
  assert.equal(chartSeries(xml).length,4)
  assert.equal(Object.keys(z.files).filter(k=>k.endsWith('.xlsx')).length,1)
  assert.doesNotMatch(xml,/<c:dLbls>/)
  for(const encoded of ['A &amp; B','North &lt; 4','East &quot;5&quot;','Mon &lt; noon','Tue &amp; Wed','Day &amp; time']){
    assert.ok(strings.includes(encoded))
    assert.ok(xml.includes(encoded))
  }
  assert.ok(rows.includes('https://example.org/table?day=1&amp;mode=2'))
  assert.ok(rows.includes('ref="A1:E6"'))
  assert.ok(!rows.includes('<f>'))
  for(const [j,s] of series.entries())for(const [i,value] of s.values.entries())
    assert.ok(rows.includes('<c r="'+'BCDE'[j]+(i+2)+'"><v>'+value+'</v></c>'))
  assert.equal(normalize(doc).slides[0].chart.digits,2)
  assert.ok(node(doc).chart.min<=-6)
  assert.ok(node(doc).chart.max>=11.25)
  assert.equal(seriesNumber(1.005,2),'1.01')
  assert.equal(seriesNumber(-1.005,2),'-1.01')
})
test('英文图题标出单位，工作簿类别和来源跟随英文语言设置',async()=>{
  const d=deck({title:'Response times',unit:'s',series:groups()})
  const pack=plans(d)
  pack.t={...pack.t,language:'en'}
  pack.pages[0].nodes=pack.pages[0].nodes.map(v=>v.type==='chart'?planSeries(v.chart,pack.t,v.x,v.y,v.w,v.h):v)
  const z=await JSZip.loadAsync(await writePlans(pack,PptxGenJS,JSZip))
  const xml=await part(z,first),book=await readBook(z)
  assert.match(xml,/<c:lang val="en-US"\/>/)
  assert.match(xml,/<a:t>Response times \(s\)<\/a:t>/)
  assert.match(await part(book,sheet),/<t>Source  Simulated log<\/t>/)
  assert.match(await part(book,'xl/sharedStrings.xml'),/<t>Category<\/t>/)
})
test('小于 1% 的数据可以保留三位小数，纵轴和标签的百分号都不触发乘百换算',async()=>{
  for(const type of ['bar','line']){
    const doc=deck({type,unit:'%',title:'Return rate (%)',min:0,max:.8,steps:4,digits:3,
      series:[{name:'West',values:[.680,.307,.159],labelsAt:[2]},{name:'East',values:[.750,.413,.202],labelsAt:[0,2]}]})
    doc.slides[0].detail='Compare the last two readings.'
    const html=previewDocument(doc)
    assert.match(html,/>0\.750%<\/text>/)
    assert.match(html,/>0\.8%<\/text>/)
    const {z}=await render(doc),xml=await part(z,first)
    assert.match(xml,/formatCode="0\.000&quot;%&quot;" sourceLinked="0"/)
    assert.match(xml,/formatCode="0\.0&quot;%&quot;" sourceLinked="0"/)
    assert.match(xml,/<c:v>0\.75<\/c:v>/)
    assert.match(await part(await readBook(z),sheet),/<c r="C2"><v>0\.75<\/v>/)
  }
})
test('预览只显示指定读数，支持一个强调系列，主题、灰阶和折线标记仍可辨认',async()=>{
  const d=deck(),c=node(d).chart
  assert.deepEqual(c.series.map(s=>s.labelsAt),[[],[2]])
  const html=previewDocument(d)
  assert.match(html,/>29 books<\/text>/)
  assert.doesNotMatch(html,/>23 books<\/text>/)
  const labels=groups();labels[0].labelsAt=[2,1]
  const plan=node(deck({series:labels}))
  assert.deepEqual(plan.chart.series.map(s=>s.labelsAt),[[1,2],[]])
  const noLabels=groups();noLabels[1].labelsAt=[]
  assert.deepEqual(node(deck({series:noLabels})).plot.groups.map(s=>s.points.map(p=>[p.x,p.y])),
    node(d).plot.groups.map(s=>s.points.map(p=>[p.x,p.y])))
  for(const theme of ['mono','study','print','journal','index']){
    const series=[...groups(),{name:'South',values:[3,13,24]},{name:'North',values:[5,7,18]}]
    const doc={...deck({type:'line',unit:'ms',series,focusSeries:3}),theme,color:'748597'}
    const colorsForTheme=colors(doc),g=node(doc).plot
    assert.equal(g.groups[3].color,colorsForTheme.accent)
    assert.equal(new Set(g.groups.map(v=>v.color)).size,4)
    assert.equal(new Set(g.groups.map(v=>v.mark)).size,4)
    assert.ok(g.groups.every(v=>contrast(v.color,colorsForTheme.paper)>=3))
    assert.ok(g.groups[3].stroke>g.groups[0].stroke)
    assert.equal((previewDocument(doc).match(/<polyline /g)||[]).length,4)
    await render(doc)
  }
})
test('绑定系列和类别的比较只能引用已显示的读数，原稿和另一个系列都不会充当默认端点',async()=>{
  const copy=structuredClone(story),page=copy.pages[0]
  const q=page.evidence.comparisons[0]
  q.from='point.2'
  assert.throws(()=>compileStory(copy),/系列和类别/)
  q.from='point.2.2'
  assert.throws(()=>compileStory(copy),/超出/)
  q.from='point.0.1'
  assert.throws(()=>compileStory(copy),/labelsAt/)
  q.from='point.0.2'
  page.keep.push('87%')
  assert.throws(()=>compileStory(copy),/漏掉/)
  page.keep.pop()
  page.evidence.chart.series[1].values[2]=88
  assert.throws(()=>compileStory(copy),/核对/)
  page.claim='East led by 7 percentage points'
  page.keep[page.keep.indexOf('89%')]='88%'
  q.unit='percentage points'
  const d=compileStory(copy)
  assert.deepEqual(comparisonProblems(d.slides[0]),[])
  await render(d)
  page.claim='East decreased by 7 percentage points'
  assert.throws(()=>compileStory(copy),/方向/)
  page.claim='East increased by 7 percentage points'
  q.unit='ms'
  assert.throws(()=>compileStory(copy),/单位/)
  assert.throws(()=>normalizeSlide({...slide(),chart:{type:'bar',title:'Single',categories:['X','Y'],values:[1,2]},comparisons:[q]}),/单系列/)
})
test('错误的列、类目、系列名、空值、范围和冲突的绘图含义在导出前被拒绝',()=>{
  const standard=groups(),bad=patch=>[standard[0],{...standard[1],...patch}]
  for(const patch of [
    {series:undefined},{series:null},{series:[]},{series:[standard[0]]},{series:new Array(2)},{series:[...standard,...standard,...standard]},
    {categories:['Mon','Mon','Wed']},{categories:['Mon',null,'Wed']},{categories:new Array(3)},
    {type:'xy'},{type:'interval'},{smooth:true},{xStep:1},{groupColors:true},{values:[1,2,3]},{labelsAt:[]},{highlights:[0]},
    {focusSeries:2},{focusSeries:-1},{focusSeries:.5},{focusSeries:'1'},{title:'\n'},{unit:['%']},{digits:5},{steps:9},
    {min:null},{max:NaN},{min:Infinity},{max:25},{max:0},{steps:0},
    {series:bad({name:' WEst '})},{series:bad({name:''})},{series:bad({name:null})},{series:bad({unit:'hours'})},
    {series:bad({categories:['Wed','Tue','Mon']})},{series:bad({categories:['Mon','Tue']})},
    {series:bad({values:[5,6]})},{series:bad({values:[2,3,4,5]})},{series:bad({values:new Array(3)})},
    ...[NaN,Infinity,null,'3',1e13].map(v=>({series:bad({values:[0,v,1]})})),
    ...[[0,0],[-1],[3],[.5],['1'],null,new Array(2)].map(labelsAt=>({series:bad({labelsAt})}))
  ])assert.throws(()=>normalize(deck(patch)),/多系列图表/)
  const positive=standard.map(s=>({...s,values:[11,13,14]}))
  assert.throws(()=>normalize(deck({series:positive,min:3})),/零点/)
  const aligned=bad({categories:['Mon','Tue','Wed']})
  assert.deepEqual(normalize(deck({series:aligned})),normalize(deck()))
  assert.throws(()=>plans(deck({series:bad({name:'MMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMM'})})),/图例过长/)
  assert.throws(()=>plans(deck({categories:['M'.repeat(28),'Tue','Wed']})),/标签过长/)
  assert.ok(review(deck({type:'line',categories:['1','2','10']})).warnings.some(v=>v.includes('间距')))
})
test('原生图表第二组名称、类别、数值和引用、图例、刻度、标记与标签篡改均可定位',async()=>{
  const doc=deck({type:'line',unit:'%'}),{bytes}=await render(doc)
  const second=(find,replace)=>xml=>{
    const target=chartSeries(xml)[1]
    return xml.replace(target,()=>target.replace(find,()=>replace))
  }
  for(const [before,after,problem] of [
    ['<c:v>East</c:v>','<c:v>Wrong</c:v>',/名称缓存/],
    ['Sheet1!$C$1','Sheet1!$B$1',/名称引用/],
    ['Sheet1!$A$2:$A$4','Sheet1!$C$2:$C$4',/类别引用/],
    ['<c:v>Tue</c:v>','<c:v>Mon</c:v>',/类别缓存/],
    ['Sheet1!$C$2:$C$4','Sheet1!$B$2:$B$4',/读数引用/],
    ['<c:v>29</c:v>','<c:v>30</c:v>',/缓存.*C4/],
    ['<c:v>0</c:v>','<c:v></c:v>',/缓存.*C3/],
    ['<c:order val="1"/>','<c:order val="0"/>',/序号/],
    ['<c:smooth val="0"/>','<c:smooth val="1"/>',/平滑/],
    ['<c:symbol val="circle"/>','<c:symbol val="none"/>',/标记/],
    ['<c:showVal val="1"/>','<c:showVal val="0"/>',/标签/],
    ['<c:delete val="1"/>','<c:delete val="0"/>',/标签/],
    ['0&quot;%&quot;','0%',/单位/],
    ['<a:srgbClr val="225AD9"/>','<a:srgbClr val="000000"/>',/颜色/]
  ])await damaged(doc,bytes,first,second(before,after),null,problem)
  for(const [before,after,problem] of [
    ['<c:legendPos val="b"/>','<c:legendPos val="r"/>',/图例/],
    ['<c:grouping val="standard"/>','<c:grouping val="stacked"/>',/折线/],
    ['<c:orientation val="minMax"/>','<c:orientation val="maxMin"/>',/方向/],
    [/<c:max val="[^"]+"\/>/,'<c:max val="2"/>',/范围/],
    [/<c:majorUnit val="[^"]+"\/>/,'<c:majorUnit val="100"/>',/范围/],
    ['<c:catAx>','<c:catAx/><c:catAx>',/轴/],
    ['<c:legend>','<c:legend><c:legendEntry/>',/图例/]
  ])await damaged(doc,bytes,first,before,after,problem)
})
test('工作簿直接换掉第二数据列、零、表头、类别、引用工作表或插入公式都会被拒绝',async()=>{
  const doc=deck(),{bytes}=await render(doc)
  for(const [key,before,after,problem] of [
    [sheet,'<c r="B3"><v>11</v>','<c r="B3"><v>99</v>',/工作簿.*B3/],
    [sheet,'<c r="C4"><v>29</v>','<c r="C4"><v>77</v>',/工作簿.*C4/],
    [sheet,'<c r="C3"><v>0</v>','<c r="C3"><v></v>',/工作簿.*C3/],
    [sheet,'<c r="C3"><v>0</v>','<c r="C3" t="s"><v>0</v>',/工作簿.*C3/],
    [sheet,'<c r="C4">','<c r="C4"><f>30-1</f>',/工作簿/],
    [sheet,'<c r="C4">','<c r="B4">',/工作簿.*C4/],
    [sheet,'<row r="3">','<row r="3" hidden="1">',/工作簿/],
    [sheet,'Simulated log','Other log',/工作簿.*来源/],
    ['xl/sharedStrings.xml','East','West 2',/表头.*C1/],
    ['xl/sharedStrings.xml','Wed','Thu',/类别.*A4/],
    ['xl/workbook.xml','name="Sheet1"','name="Sheet2"',/表名/],
    ['xl/_rels/workbook.xml.rels','worksheets/sheet1.xml','worksheets/sheet2.xml',/关联/]
  ])await damaged(doc,bytes,key,before,after,problem)
  for(const [before,after] of [['clustered','stacked'],['<c:overlap val="-10"/>','<c:overlap val="100"/>']])
    await damaged(doc,bytes,first,before,after,/分组柱形/)
})
test('自由页按图表整体揭示，分步版入页无数据，终态只嵌一个含两列读数的工作簿',async()=>{
  const s={...slide(),kind:'spread',parts:[{type:'title',rect:[56,40,1150,72]},
    {type:'text',text:'Which branch led?',rect:[60,201,310,144],size:26,id:'prompt'},
    {type:'chart',rect:[395,145,805,455],id:'chart'}]}
  const d={theme:'study',slides:[{kind:'cover',title:'Pickups'},s]}
  const score={version:1,pages:[{page:2,title:s.title,kind:'reveal',animation_beats:[
    {cue:'First look at the question.'},{cue:'Compare the rightmost pair.',show:['chart']}]}]}
  const result=await makePresentation(d,score,PptxGenJS,JSZip)
  assert.equal(result.report.pages[0].targets.length,1)
  assert.equal(result.report.package.nativeCharts,1)
  const z=await JSZip.loadAsync(result.steps)
  assert.equal(Object.keys(z.files).filter(k=>k.endsWith('.xlsx')).length,1)
  assert.doesNotMatch(await part(z,'ppt/slides/slide2.xml'),/<c:chart /)
  assert.match(await part(z,'ppt/slides/slide3.xml'),/<c:chart /)
  assert.equal(chartSeries(await part(z,first)).length,2)
  assert.ok((await checkPresentation(d,score,result,PptxGenJS,JSZip)).verified)
})
test('旧式分类着色、xy 和单系列图与多系列共用导出流程，工作簿彼此独立',async()=>{
  const one=slide()
  const bar={...one,chart:{type:'bar',title:'Visits',categories:['A','B'],values:[0,2],groupColors:true}}
  const xy={...one,chart:{type:'xy',title:'Visits',categories:[0,1,3],xTitle:'Hours',values:[0,13,4]}}
  const interval={...one,chart:{type:'interval',title:'Visits',rowTitle:'Day',categories:['A','B'],values:[3,5],
    band:[2,4],bandLabel:'Range 2 to 4',min:0,max:7}}
  const single={...one,chart:{type:'line',title:'Visits',categories:['A','B'],values:[0,5]}}
  const doc={theme:'study',palette:{groups:[{name:'A',color:'637890'},{name:'B',color:'335577'}]},
    slides:[bar,one,xy,slide({type:'line'}),single,interval]}
  const {audit,z}=await render(doc)
  assert.equal(audit.workbooks,6)
  assert.equal(audit.nativeCharts,6)
  assert.equal(chartSeries(await part(z,charts(z)[3])).length,2)
  assert.equal(chartSeries(await part(z,charts(z)[4])).length,1)
  assert.match(await part(z,first),/<c:dPt>/)
  assert.match(await part(z,charts(z)[2]),/<c:scatterChart>/)
  assert.match(await part(z,charts(z)[5]),/<c:scatterStyle val="marker"/)
  const scene={...slide({unit:'ms'}),kind:'spread',parts:[{type:'title',rect:[56,40,1150,72]},
    {type:'text',text:'Read Wednesday',rect:[60,201,310,144],size:24,id:'prompt'},
    {type:'chart',rect:[395,145,805,455],id:'chart'}]}
  doc.slides.push(scene)
  const score={version:1,pages:[{page:7,title:scene.title,kind:'reveal',animation_beats:[
    {cue:'Find the final pair.'},{cue:'Read the second series.',show:['chart']}]}]}
  const result=await makePresentation(doc,score,PptxGenJS,JSZip)
  assert.equal(result.report.package.workbooks,7)
  assert.ok((await checkPresentation(doc,score,result,PptxGenJS,JSZip)).verified)
  for(const bytes of [result.pptx,result.steps]){
    const pkg=await JSZip.loadAsync(bytes)
    assert.deepEqual(charts(pkg),Array.from({length:7},(_,j)=>'ppt/charts/chart'+(j+1)+'.xml'))
    assert.ok(pkg.file('ppt/embeddings/Microsoft_Excel_Worksheet7.xlsx'))
  }
})
