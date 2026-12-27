import test from 'node:test'
import assert from 'node:assert/strict'
import lib from '../vendor/office.cjs'
import {normalizeSlide} from '../scripts/model.mjs'
import {bandStatus,normalizeComparisons,comparisonProblems} from '../scripts/comparisons.mjs'
import {compileStory} from '../scripts/editor.mjs'
import {previewDocument} from '../scripts/preview.mjs'
import {makePptx} from '../scripts/office.mjs'
import {verify} from '../scripts/verify.mjs'

const {PptxGenJS,JSZip}=lib
const pair={from:'cell.1.1',to:'cell.2.1',target:'title',change:'up',unit:'L/min',digits:0}
const cases=[
  [pair,'相差 2 L/min'],
  [{...pair,metric:'ratio',digits:2},'为原来的 1.02 倍'],
  [{...pair,metric:'relative',digits:2},'增加 2.22%']
]
const rows=(label='Flow (L/min)',a='90',b='92')=>[['Station',label],['A',a],['B',b]]
const table=(q,title,values)=>comparisonProblems(normalizeSlide({kind:'table',title,rows:values,comparisons:[q]}))
const build=(kind,evidence,claim='Flow Increased by 2 L/min',keep=[])=>compileStory({theme:'study',language:'en',
  pages:[{kind,claim,evidence,keep,source:{label:'Simulated data'},narration:'Compare the two readings.'}]})

test('差值、倍数和相对变化均核对两个端点的完整单位，表头、单元格和标注不可截断',()=>{
  for(const [q,title] of cases){
    const cut={...q,unit:'L'},wrong=title.replace('L/min','L')
    for(const values of [rows(),rows('L/min'),rows('流量（L/min）'),rows('Flow','90 L/min','92L/min')]){
      assert.deepEqual(table(q,title,values),[])
      assert.match(table(cut,wrong,values).join(),/单位/)
    }
    assert.deepEqual(table(q,title,rows('Flow (median)','90 L/min','92 L/min')),[])
    assert.match(table(q,title,rows('Flow (kPa)','90 L/min','92 L/min')).join(),/单位/)
    for(const values of [rows('Flow (L/min)','90 L','92 L'),rows('Flow (L / min)'),rows('Flow (L／min)')])
      assert.match(table(cut,wrong,values).join(),/单位/)
    for(const values of [rows('Flow (L/s)'),rows('Flow (L)'),rows('Flow','90 L/s','92 L/min'),
      rows('Flow','90 L/min','92 L'),rows('Flow','90 L/min','92 L/min²'),rows('Flow','90 L/min','92 L/min/h')])
      assert.match(table(q,title,values).join(),/单位/)
    const note=(unit,text)=>comparisonProblems({title:text,parts:[{text:'A 90 L/min'},{text:'B 92 L/min'}],
      comparisons:normalizeComparisons([{...q,from:'part.0',to:'part.1',unit}])})
    assert.deepEqual(note('L/min',title),[])
    assert.match(note('L',wrong).join(),/单位/)
  }
})

test('核对完整差值文字，保留缩写、百分数和微秒，不把单位前缀当成单位',()=>{
  for(const suffix of ['L','L/s','l/min','L/mins','L/min/s','L/min²','L/min / s'])
    assert.ok(table(pair,'相差 2 '+suffix,rows()).length,suffix)
  for(const suffix of ['L/min','L / min','L／min','L∕min','L·min','L²'])
    assert.ok(table({...pair,unit:'L'},'相差 2 '+suffix,rows('Volume (L)')).length,suffix)
  for(const unit of ['L','ms','μs','µs','km/s','mL/min','MB/s'])
    assert.deepEqual(table({...pair,unit},'相差 2 '+unit,rows('Value ('+unit+')')),[])
  for(const unit of ['个百分点','pp','percentage points'])
    assert.deepEqual(table({...pair,unit},'相差 2 '+unit,rows('Rate (%)','90%','92%')),[])
  assert.throws(()=>build('table',{rows:rows(),comparisons:[{...pair,unit:'L'}]},'Flow Increased by 2 L'),/单位/)
  assert.throws(()=>build('table',{rows:rows(),comparisons:[pair]},'Flow Increased by 2 L'),/核对/)
})

const base={title:'Flow (L/min)',categories:['A','B'],unit:'L/min',min:0,max:100,digits:0,steps:5}
const single={...base,type:'bar',values:[90,92]}
const multi={...base,type:'line',series:[{name:'North',values:[90,80],labelsAt:[0]},{name:'South',values:[92,75],labelsAt:[0]}]}
const points=(chart,q)=>({...q,from:chart.series?'point.0.0':'point.0',to:chart.series?'point.1.0':'point.1'})

test('年份、数据分组和统计量的括注不会被误作物理单位',()=>{
  for(const note of ['2019/2020','Train/Test','R²']){
    for(const unit of ['ms','L/min']){
      const q={...pair,unit},title='Value ('+note+')',claim='Value Increased by 2 '+unit
      assert.deepEqual(table(q,claim,rows(title,'90 '+unit,'92 '+unit)),[])
      assert.deepEqual(table(q,claim,rows(title)),[])
      assert.doesNotThrow(()=>build('chart',{chart:{...single,title,unit},comparisons:[points(single,q)]},claim))
    }
  }
})

test('单位只接受一层短斜杠，拒绝空分母、公式字符、嵌套和非字符串',()=>{
  for(const unit of ['L/','/min','L//min','L/min/s','L / min','kg/m²','L/minute','L/"s"','L/<s>','L/s\n',['L/min']]){
    assert.throws(()=>normalizeComparisons([{...pair,unit}]),/单位/)
    for(const chart of [single,multi])
      assert.throws(()=>normalizeSlide({kind:'chart',title:'Flow',chart:{...chart,unit}}),/单位/)
  }
})

test('图题注明的速率与单系列、多系列比较必须一致，缺少单系列 unit 时也不能将速率写成体积',()=>{
  for(const [q,title] of cases){
    for(const chart of [single,multi,{...single,unit:undefined}]){
      const point=points(chart,q)
      assert.doesNotThrow(()=>build('chart',{chart,comparisons:[point]},title))
      assert.doesNotThrow(()=>build('chart',{chart:{...chart,title:'Flow (median)'},comparisons:[point]},title))
      assert.throws(()=>build('chart',{chart:{...chart,title:'Flow (kPa)'},comparisons:[point]},title),/单位/)
      assert.throws(()=>build('chart',{chart,comparisons:[{...point,unit:'L'}]},title.replace('L/min','L')),/单位/)
      assert.throws(()=>build('chart',{chart:{...chart,title:'Flow (L/s)'},comparisons:[point]},title),/单位/)
    }
  }
})

test('原生表格保留表头与读数中的速率，图表预览和可编辑标签都保留分母',async()=>{
  const d=build('table',{rows:rows('Flow (L/min)','90 L/min','92 L/min'),comparisons:[pair]})
  const data=await makePptx(d,PptxGenJS,JSZip)
  assert.equal((await verify(data,d,JSZip)).nativeTables,1)
  const z=await JSZip.loadAsync(data),slide=await z.file('ppt/slides/slide1.xml').async('string')
  const cells=[...slide.matchAll(/<a:tc>([\s\S]*?)<\/a:tc>/g)].map(m=>[...m[1].matchAll(/<a:t>(.*?)<\/a:t>/g)].map(t=>t[1]).join(''))
  assert.deepEqual(cells,d.slides[0].rows.flat())
  for(const chart of [single,{...single,type:'line'},multi,{...multi,type:'bar'},
    {...single,type:'xy',categories:[0,1],xTitle:'Time (s)'},
    {...single,type:'interval',band:[89,91],bandLabel:'89 L/min–91 L/min',highlights:[0,1]}]){
    const doc=build('chart',{chart,comparisons:[points(chart,pair)]},undefined,['90 L/min','92 L/min'])
    const html=previewDocument(doc)
    assert.match(html,/>92L\/min</)
    const bytes=await makePptx(doc,PptxGenJS,JSZip)
    assert.equal((await verify(bytes,doc,JSZip)).nativeCharts,1)
    const zip=await JSZip.loadAsync(bytes),f='ppt/charts/chart1.xml',xml=await zip.file(f).async('string')
    assert.ok(xml.includes('formatCode="0&quot;L/min&quot;"'))
    zip.file(f,xml.replace('0&quot;L/min&quot;','0&quot;L&quot;'))
    await assert.rejects(verify(await zip.generateAsync({type:'uint8array'}),doc,JSZip),/单位|标签/)
  }
})

test('参考带核对完整速率，两端点的误差标签保留相同单位',async()=>{
  const chart={...single,type:'interval',band:[89,91],bandLabel:'89–91 L/min',highlights:[0,1]}
  assert.equal(bandStatus(chart),'ok')
  for(const bandLabel of ['89–91 L','89 L/s–91 L/min','89–91 L/min²','89–91 L/min/s'])
    assert.equal(bandStatus({...chart,bandLabel}),'conflict')
  const doc=build('chart',{chart:{...chart,errors:[1,2],errorLabel:'Uncertainty'},comparisons:[{...points(chart,pair),anchor:true}]})
  assert.match(previewDocument(doc),/>92 ± 2 L\/min</)
  const bytes=await makePptx(doc,PptxGenJS,JSZip)
  assert.equal((await verify(bytes,doc,JSZip)).nativeCharts,1)
  const zip=await JSZip.loadAsync(bytes),f='ppt/charts/chart1.xml',xml=await zip.file(f).async('string')
  assert.ok(xml.includes('92 ± 2 L/min'))
  zip.file(f,xml.replace('92 ± 2 L/min','92 ± 2 L'))
  await assert.rejects(verify(await zip.generateAsync({type:'uint8array'}),doc,JSZip),/标签/)
})
