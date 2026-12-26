import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import lib from '../vendor/office.cjs'
import {compileStory} from '../scripts/editor.mjs'
import {normalize} from '../scripts/model.mjs'
import {plans} from '../scripts/layout.mjs'
import {comparisonProblems} from '../scripts/comparisons.mjs'
import {previewDocument,review} from '../scripts/preview.mjs'
import {makePptx} from '../scripts/office.mjs'
import {verify} from '../scripts/verify.mjs'
import {critique,polish} from '../scripts/quality.mjs'
import {makePresentation,checkPresentation} from '../scripts/present.mjs'

const {PptxGenJS,JSZip}=lib
const story=JSON.parse(await readFile(new URL('./fixtures/errors.story.json',import.meta.url),'utf8'))
const example=()=>compileStory(structuredClone(story))
const slide=patch=>{
  const d=structuredClone(story.pages[0].evidence.chart)
  return {kind:'chart',title:'Measured times',cite:'Synthetic example',notes:'Compare the uncertainty of each observation.',chart:{...d,...patch}}
}
const deck=patch=>({theme:'study',language:'en',slides:[slide(patch)]})
const chart='ppt/charts/chart1.xml',sheet='xl/worksheets/sheet1.xml'
const read=(z,key)=>z.file(key).async('string')
const pack=z=>z.generateAsync({type:'uint8array'})
const bookName=z=>Object.keys(z.files).find(k=>k.endsWith('.xlsx'))
const book=z=>z.file(bookName(z)).async('uint8array').then(b=>JSZip.loadAsync(b))
async function render(d){
  const bytes=await makePptx(d,PptxGenJS,JSZip)
  const audit=await verify(bytes,d,JSZip)
  return {bytes,z:await JSZip.loadAsync(bytes),audit}
}

test('误差棒在测量系列上，正负端共用 G 列，读数引用 H 列，每张图只有一份工作簿',async()=>{
  const d=example(),{z,audit}=await render(d)
  assert.deepEqual(normalize(d),d)
  assert.deepEqual([audit.nativeCharts,audit.workbooks,audit.drawings,audit.pictures],[2,2,0,0])
  const xml=await read(z,chart)
  const series=[...xml.matchAll(/<c:ser>([\s\S]*?)<\/c:ser>/g)].map(m=>m[1])
  assert.equal(series.length,2)
  assert.equal((xml.match(/<c:errBars>/g)||[]).length,1)
  assert.match(series[0],/<c:errBars><c:errDir val="x"\/><c:errBarType val="both"\/><c:errValType val="cust"\/><c:noEndCap val="0"\/>/)
  assert.doesNotMatch(series[1],/<c:errBars>/)
  assert.equal((series[0].match(/Sheet1!\$G\$2:\$G\$4/g)||[]).length,2)
  for(const [i,value] of ['85 ± 7 μs','119 ± 13 μs','291 ± 6 μs'].entries()){
    assert.ok(series[0].includes('Sheet1!$H$'+(i+2)))
    assert.ok(series[0].includes('<c:v>'+value+'</c:v>'))
  }
  assert.match(xml,/<c:lang val="en-US"\/>/)
  assert.doesNotMatch(xml,/<a:gradFill|灰带|zh-CN/)
  const raw=await read(z,'ppt/charts/chart2.xml')
  assert.match(raw,/<a:gradFill/)
  assert.match(raw,/<c:errBars>/)
  const wb=await book(z),cells=await read(wb,sheet)
  assert.match(cells,/<c r="G4"><v>6<\/v>/)
  assert.match(cells,/<c r="H4" t="str"><f>TEXT\(B4,&quot;0&quot;\).*TEXT\(G4,&quot;0&quot;\).*<\/f><v>291 ± 6 μs<\/v>/)
  assert.match(cells,/Half-width \(μs\)/)
  assert.match(cells,/Value and uncertainty/)
  assert.match(cells,/Source  Illustrative timing data/)
  assert.doesNotMatch(cells,/行位置|标签位置|参考带|来源|<c r="E2"|<c r="F2"/)
  assert.match(await read(wb,'xl/sharedStrings.xml'),/<t>Category<\/t>/)
})

test('HTML 误差棒随比例尺定位，图上的完整读数可用于 keep，审稿保留参考带和不确定度的区别',()=>{
  const d=example(),html=previewDocument(d)
  const v=plans(d).pages[0].nodes.find(v=>v.type==='interval')
  assert.ok(v.visibleLabels.includes('291 ± 6 μs'))
  const segments=[...html.matchAll(/<g data-error="(\d+)"><line x1="([^"]+)" y1="[^"]+" x2="([^"]+)"/g)]
  assert.equal(segments.length,6)
  const lengths=segments.map(m=>Number(m[3])-Number(m[2]))
  assert.ok(Math.abs(lengths[0]/lengths[1]-7/13)<1e-6)
  assert.ok(Math.abs(lengths[2]/lengths[0]-6/7)<1e-6)
  assert.ok(html.includes('>119 ± 13 μs</text>'))
  assert.deepEqual(review(d).issues,[])
  assert.deepEqual(critique(d).findings.filter(f=>f.code.startsWith('band-')),[])
  assert.deepEqual(polish(d).doc.slides.map(s=>s.chart),d.slides.map(s=>s.chart))
  const altered=structuredClone(story)
  altered.pages[0].keep.push('119 ± 14 μs')
  assert.throws(()=>compileStory(altered),/漏掉/)
  const noLabel=deck()
  delete noLabel.slides[0].chart.errorLabel
  assert.ok(critique(noLabel).findings.some(f=>f.code==='error-meaning'))
  assert.ok(!review(noLabel).warnings.some(f=>f.includes('参考带')))
})
test('英文长行名在预览、原生点图和工作簿中逐字保留',async()=>{
  const categories=['Median physical','Best physical','Logical, d = 7']
  const d=deck({categories,rowTitle:'Measurement'})
  const html=previewDocument(d),{z}=await render(d)
  const xml=await read(z,chart),strings=await read(await book(z),'xl/sharedStrings.xml')
  for(const [i,name] of categories.entries()){
    assert.ok(html.includes('>'+name+'</text>'))
    assert.ok(xml.includes('<c:v>'+name+'</c:v>'))
    assert.ok(xml.includes('Sheet1!$A$'+(i+2)))
    assert.ok(strings.includes('<t>'+name+'</t>'))
  }
  assert.deepEqual(review(d).issues,[])
})
test('零、不对称位置、负数、小数和自动量程均以中心加减半宽为准',async()=>{
  const d=deck({values:[-10,0,11],errors:[1.2,0,2.3],digits:1,min:-11.2,max:13.3,unit:'µs'})
  const {z}=await render(d)
  const html=previewDocument(d)
  assert.match(html,/>0\.0 ± 0\.0 µs<\/text>/)
  assert.equal((html.match(/data-error=/g)||[]).length,2)
  assert.match(html,/>-10\.0 ± 1\.2 µs<\/text>/)
  const xml=await read(z,chart)
  assert.match(xml,/<c:dLblPos val="r"\/>/)
  assert.match(xml,/<c:dLblPos val="l"\/>/)
  assert.match(await read(await book(z),sheet),/<c r="G3"><v>0<\/v>/)
  const auto=deck({values:[1,5,9],errors:[2,1,7.85],min:undefined,max:undefined,digits:undefined})
  const c=normalize(auto).slides[0].chart
  assert.ok(c.min<=-1&&c.max>=16.85)
  assert.equal(c.digits,2)
  await render(auto)
  await render(deck({values:[.1,.15,.2],errors:[.1,.1,.1],digits:2,min:0,max:.3}))
})
test('拒绝列长差异、空值、负半宽、未覆盖误差端点的轴和会舍入为零的半宽',()=>{
  for(const patch of [{errors:null},{errors:'7'},{errors:[]},{errors:[1,2]},{errors:new Array(3)},
    {errors:[0,0,-1]},{errors:[0,0,Infinity]},{errors:[0,0,NaN]},{errors:[0,0,null]},{errors:[0,0,'4']},
    {min:79},{max:296},{max:NaN},{min:null},{errorLabel:'one\ntwo'},{errorLabel:42},{bandLabel:'100–150'},
    {errors:[1,1,.1],digits:0},{type:'xy'},{type:'bar'},{type:'line'},{unit:'μs"raw'},{unit:['μs']},
    {values:new Array(3)},{categories:new Array(3)}])assert.throws(()=>normalize(deck(patch)))
  const missing=deck()
  delete missing.slides[0].chart.errors
  assert.throws(()=>normalize(missing),/errorLabel/)
  delete missing.slides[0].chart.errorLabel
  assert.throws(()=>normalize(missing),/参考带/)
})
test('只比较中心值，不把各点半宽当作共用参考带的中心',async()=>{
  const d=deck(),s=d.slides[0]
  s.title='Time increased by 34 μs'
  s.comparisons=[{from:'point.0',to:'point.1',target:'title',change:'up',digits:0,unit:'μs'}]
  await render(d)
  s.comparisons[0].anchor=true
  assert.match(comparisonProblems(normalize(d).slides[0]).join(''),/带参考区间/)
  s.chart.band=[81,89]
  s.chart.bandLabel='Reference 81–89 μs'
  s.chart.highlights=[0,1]
  await render(d)
  s.chart.bandLabel='Reference 80–89 μs'
  assert.match(comparisonProblems(normalize(d).slides[0]).join(''),/边界/)
})
test('修改方向、正负端公式、缓存、标签、测量值、半宽或工作表关联会被拒绝',async()=>{
  const d=deck(),{bytes}=await render(d)
  for(const [path,before,after,reason] of [
    [chart,'<c:errDir val="x"/>','<c:errDir val="y"/>',/误差棒/],
    [chart,'<c:errBarType val="both"/>','<c:errBarType val="plus"/>',/误差棒/],
    [chart,'<c:errValType val="cust"/>','<c:errValType val="fixedVal"/>',/误差棒/],
    [chart,'<c:plus><c:numRef><c:f>Sheet1!$G$2','<c:plus><c:numRef><c:f>Sheet1!$B$2',/误差棒/],
    [chart,'<c:minus><c:numRef><c:f>Sheet1!$G$2','<c:minus><c:numRef><c:f>Sheet1!$G$3',/误差棒/],
    [chart,'<c:v>13</c:v>','<c:v>14</c:v>',/误差棒/],
    [chart,'<c:max val="350"/>','<c:max val="290"/>',/量程/],
    [chart,'Sheet1!$H$4','Sheet1!$H$3',/标签/],
    [chart,'291 ± 6 μs','291 ± 7 μs',/标签/],
    [chart,'Reported uncertainty','Wrong definition',/误差说明/],
    [sheet,'<c r="B4"><v>291','<c r="B4"><v>292',/工作簿.*B4/],
    [sheet,'<c r="G4"><v>6','<c r="G4"><v>8',/工作簿.*G4/],
    [sheet,'<c r="G4"><v>6','<c r="G4"><f>2*3</f><v>6',/工作簿.*G4/],
    [sheet,'TEXT(G4,','TEXT(G3,',/工作簿.*H4/],
    [sheet,'291 ± 6 μs','291 ± 8 μs',/工作簿.*H4/],
    [sheet,'Half-width (μs)','Standard deviation',/工作簿表头/],
    [sheet,'Synthetic example','Other data',/工作簿来源/],
    ['xl/workbook.xml','name="Sheet1"','name="New"',/工作簿/]
  ]){
    const z=await JSZip.loadAsync(bytes),pkg=path===chart?z:await book(z)
    const original=await read(pkg,path)
    assert.ok(original.includes(before),before)
    pkg.file(path,original.replace(before,()=>after))
    if(pkg!==z)z.file(bookName(z),await pack(pkg))
    await assert.rejects(verify(await pack(z),d,JSZip),reason,before)
  }
})
test('旧参考带不出现误差棒，中文工作簿字段保留，移除逐点误差不能复用带棒文件',async()=>{
  const d=deck({title:'耗时（μs）',rowTitle:'条件',errorLabel:'测量不确定度',band:[100,140],bandLabel:'参考范围 100–140 μs'})
  d.language='zh'
  const {bytes,z}=await render(d)
  assert.match(await read(await book(z),sheet),/误差半宽（μs）/)
  const old=structuredClone(d)
  delete old.slides[0].chart.errors
  delete old.slides[0].chart.errorLabel
  const legacy=await render(old)
  assert.doesNotMatch(await read(legacy.z,chart),/<c:errBars|Sheet1!\$H\$/)
  assert.match(await read(await book(legacy.z),sheet),/参考带下限/)
  await assert.rejects(verify(bytes,old,JSZip),/误差棒/)
  await assert.rejects(verify(legacy.bytes,d,JSZip),/误差棒/)
})
test('分步稿随点图整体显示误差棒和标签，工作簿随终态出现',async()=>{
  const s={...slide(),kind:'spread',parts:[{type:'title',rect:[50,35,1170,88]},
    {type:'text',text:'Find the widest bar',size:23,id:'prompt',rect:[55,211,274,100]},
    {type:'chart',id:'times',rect:[363,145,847,454]}]}
  const d={theme:'study',language:'en',slides:[{kind:'cover',title:'Timing'},s]}
  const score={version:1,pages:[{page:2,title:s.title,kind:'reveal',animation_beats:[
    {cue:'Read the prompt.'},{cue:'Compare the widths.',show:['times']}]}]}
  const result=await makePresentation(d,score,PptxGenJS,JSZip)
  const z=await JSZip.loadAsync(result.steps)
  assert.doesNotMatch(await read(z,'ppt/slides/slide2.xml'),/<c:chart /)
  assert.match(await read(z,'ppt/slides/slide3.xml'),/<c:chart /)
  assert.equal(Object.keys(z.files).filter(k=>k.endsWith('.xlsx')).length,1)
  assert.match(await read(z,chart),/<c:errBars>/)
  assert.ok((await checkPresentation(d,score,result,PptxGenJS,JSZip)).verified)
})
