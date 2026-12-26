import test from 'node:test'
import assert from 'node:assert/strict'
import lib from '../vendor/office.cjs'
import {compileStory} from '../scripts/editor.mjs'
import {previewDocument} from '../scripts/preview.mjs'
import {plans} from '../scripts/layout.mjs'
import {critique,critiqueText} from '../scripts/quality.mjs'
import {makePptx} from '../scripts/office.mjs'
import {verify} from '../scripts/verify.mjs'
import {comparisonProblems,normalizeComparisons} from '../scripts/comparisons.mjs'

const {JSZip,PptxGenJS}=lib
const source={label:'Simulated data'}
const build=(...pages)=>compileStory({language:'en',theme:'study',title:'Ablations',pages:pages.map(p=>({source,narration:'Simulated comparison.',...p}))})
const delta={from:'cell.1.1',to:'cell.2.1',target:'title',change:'down',unit:'ms',digits:0}
function errors(title,change='down',params={}){
  const comparisons=normalizeComparisons([{...delta,metric:'relative',change,...params}])
  return comparisonProblems({title,rows:[['Model','Latency (ms)'],['Base','25'],['Test',change==='down'?'13':change==='up'?'37':'25']],comparisons}).join(' ')
}
test('Relative changes distinguish English direction, magnitude and endpoint',()=>{
  for(const title of ['Latency Decreased by 48% After Tuning','Latency Fell by Roughly 48%','Latency Dropped 48%','A 48% Reduction in Latency','Latency Was 48% Lower','A drop of approximately 48%','Latency decreased\nby 48%','Latency declined by 48% on the test set','下降了大约 48％']){
    assert.equal(errors(title),'',title)
  }
  for(const title of ['Latency Increased by 48%','Latency Grew by About 48%','Latency Rose 48%','Latency Fell to 48%','Latency Decreased to About 48%','Latency Reached 48%','Latency Was 48% Higher','A 48% Increase in Latency','Latency Increased 48% After Tuning','Latency Fell by 148%','Latency Fell by 48%ms','Latency Fell by 48%/week','Latency Fell by 48% percentage points']){
    assert.notEqual(errors(title),'',title)
  }
  assert.equal(errors('Latency Rose by 48% After Retraining','up'),'')
  assert.notEqual(errors('Latency Dropped by 48%','up'),'')
  assert.equal(errors('Relative change was 0%','equal'),'')
  assert.notEqual(errors('Latency decreased by 0%','equal'),'')
  assert.equal(errors('Latency Fell by Almost 48%','down',{prefix:'Almost'}),'')
  assert.notEqual(errors('Latency Fell by 48%','down',{prefix:'Almost'}),'')
})
test('A contradictory headline is stopped before building a slide',()=>{
  const evidence={rows:[['Model','Latency (ms)'],['Base','25'],['Test','13']],comparisons:[{...delta,metric:'relative'}]}
  const slide=claim=>build({kind:'table',claim,evidence})
  assert.throws(()=>slide('Latency Increased by 48%'),/方向/)
  assert.throws(()=>slide('Latency Decreased to 48%'),/终值/)
  assert.doesNotThrow(()=>slide('Latency Decreased by 48% After Tuning'))
})
test('A level relative to baseline differs from a percentage change. Improvement has no fixed sign.',()=>{
  for(const title of ['Latency Was 48% of Baseline','Latency Is 48% of Its Original Value','Latency Reached 48% of the Initial Level']){
    assert.match(errors(title),/终值/,title)
  }
  for(const title of ['Latency Was 48% Lower Than Baseline','Latency Decreased by 48% to 13 ms','Latency Dropped by 48% Relative to Baseline','Latency Improved by 48%']){
    assert.equal(errors(title),'',title)
  }
  assert.equal(errors('Throughput Improved by 48%','up'),'')
  assert.equal(errors('Training Loss 48% Higher','up'),'')
})
test('An absolute change must not silently bind to an endpoint or another unit',()=>{
  const testDelta=title=>errors(title,'down',{metric:undefined})
  assert.equal(testDelta('Latency Fell by 12 ms After Tuning'),'')
  assert.equal(testDelta('Latency Was 12 ms Lower'),'')
  for(const bad of ['Latency Fell to 12 ms','Latency Increased by About 12 ms','Latency Was 12 ms Higher','Latency Fell by 12 msec','Latency Fell by 12 ms/sample']){
    assert.notEqual(testDelta(bad),'',bad)
  }
})
test('Visible point labels, required readings and named comparisons round the same decimal ties',async()=>{
  const spec={kind:'chart',claim:'Latency Increased by 0.09 ms',evidence:{
    chart:{type:'line',title:'Latency (ms)',categories:['A','B'],values:[1.005,1.10],min:0,max:1.2,steps:4,digits:2,unit:'ms'},
    comparisons:[{...delta,from:'point.0',to:'point.1',digits:2,change:'up'}]
  }}
  for(const type of ['line','bar']){
    spec.evidence.chart.type=type
    const doc=build({...spec,keep:['1.01 ms','1.10 ms']})
    assert.match(previewDocument(doc),/>1\.01ms</)
    assert.throws(()=>build({...spec,keep:['1.00 ms']}),/关键/)
    const bytes=await makePptx(doc,PptxGenJS,JSZip)
    assert.equal((await verify(bytes,doc,JSZip)).nativeCharts,1)
    const z=await JSZip.loadAsync(bytes),f='ppt/charts/chart1.xml'
    const xml=await z.file(f).async('string')
    assert.match(xml,/<c:v>1\.005<\/c:v>/)
    z.file(f,xml.replace('0.00&quot;ms&quot;','0.00&quot;s&quot;'))
    await assert.rejects(verify(await z.generateAsync({type:'uint8array'}),doc,JSZip),/单位/)
  }
})
const spread=(rows,digits=1)=>({kind:'spread',claim:'Accuracy Increased by 0.1 pp',evidence:{
  rows:[['Set','Baseline','Tuned'],...rows],
  comparisons:[{...delta,to:'cell.1.2',change:'up',unit:'pp',digits:1}],
  parts:[{type:'title',rect:[54,44,1172,72],size:40},{type:'table',rect:[54,211,641,257]},{type:'deltas',rect:[751,211,475,257],from:1,to:2,digits,caption:'Accuracy change (pp)'}]
}})
const rows=[['A','90.00%','90.05%'],['B','90.10%','90.15%']]
test('The review lists the scope of arithmetic checks privately without inventing a failed test',()=>{
  const unlinked={kind:'table',claim:'Most Runs Finished Within 25 ms',evidence:{rows:[['Run','Time (ms)'],['A','25'],['B','13']]}}
  const d=build(spread(rows),unlinked)
  const before=JSON.stringify(d)
  const r=critique(d),md=critiqueText(r)
  assert.match(md,/已指定复算的比较项　第 1 页 1 组/)
  assert.match(md,/未指定复算的图表或数据表　见第 2 页/)
  assert.ok(!r.findings.some(f=>f.code==='arithmetic'))
  assert.equal(JSON.stringify(d),before)
  assert.ok(!previewDocument(d).includes('比较数据核对范围'))
})
test('Decimal ties have the same slope, text and geometry in the table, headline, preview and editable PPTX',async()=>{
  const doc=build(spread([...rows,['C','90.05%','90.00%'],['D','90.11%','90.11%']]))
  const bars=plans(doc).pages[0].nodes.filter(n=>n.type==='bar')
  assert.equal(bars.length,3)
  assert.equal(new Set(bars.map(n=>n.w.toFixed(6))).size,1)
  assert.ok(bars[2].x<bars[0].x)
  const bytes=await makePptx(doc,PptxGenJS,JSZip)
  const zip=await JSZip.loadAsync(bytes)
  const xml=await zip.file('ppt/slides/slide1.xml').async('string')
  for(const s of [xml,previewDocument(doc)]){
    assert.equal(s.split('>+0.1<').length-1,2)
    assert.ok(s.includes('>−0.1<'))
    assert.ok(s.includes('>0.0<'))
  }
  assert.equal((await verify(bytes,doc,JSZip)).nativeTables,1)
})
test('Do not print a false zero for an actual change or silently remove a decimal comma',()=>{
  const tryWith=(entry,d=1)=>plans(build(spread([rows[0],entry],d)))
  assert.throws(()=>tryWith(['B','90.10%','90.11%']),/小数位/)
  assert.doesNotThrow(()=>tryWith(['B','90.10%','90.11%'],2))
  assert.throws(()=>tryWith(['B','90,1%','90,2%']),/可比较/)
  assert.doesNotThrow(()=>tryWith(['B','1,000.00%','1,000.10%']))
})
const plot=(edits={})=>build({kind:'chart',claim:'Loss Falls Across Epochs',evidence:{chart:{
  type:'line',title:'Validation loss',categories:['1','2','3'],values:[0.003,0.002,0.001],min:0,max:0.004,steps:4,digits:3,...edits
}}})
function ticks(doc){
  return [...previewDocument(doc).matchAll(/<text [^>]*text-anchor="end"[^>]*>([^<]+)<\/text>/g)].map(m=>m[1]).slice(0,doc.slides[0].chart.steps+1)
}
test('Offline and native axes retain distinct fractional ticks',async()=>{
  const doc=plot()
  assert.deepEqual(ticks(doc),['0.000','0.001','0.002','0.003','0.004'])
  assert.deepEqual(ticks(plot({type:'bar',unit:'%',min:-.004})),['-0.004%','-0.002%','0.000%','0.002%','0.004%'])
  assert.deepEqual(ticks(plot({type:'bar',max:1,steps:3})),['0.00','0.33','0.67','1.00'])
  const bytes=await makePptx(doc,PptxGenJS,JSZip)
  const z=await JSZip.loadAsync(bytes),f='ppt/charts/chart1.xml'
  const xml=await z.file(f).async('string')
  assert.match(xml,/<c:valAx>[\s\S]*?<c:numFmt formatCode="0\.000" sourceLinked="0"/)
  assert.equal((await verify(bytes,doc,JSZip)).nativeCharts,1)
  for(const [old,value] of [['majorUnit val="0.001"','majorUnit val="0.01"'],['max val="0.004"','max val="0.003"'],['orientation val="minMax"','orientation val="maxMin"'],['formatCode="0.000"','formatCode="0"']]){
    const edit=xml.replace(/<c:valAx>[\s\S]*?<\/c:valAx>/,m=>m.replace(old,value))
    assert.notEqual(edit,xml)
    z.file(f,edit)
    await assert.rejects(verify(await z.generateAsync({type:'uint8array'}),doc,JSZip),/刻度|范围/)
  }
})
