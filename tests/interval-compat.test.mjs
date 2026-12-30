import test from 'node:test'
import assert from 'node:assert/strict'
import lib from '../vendor/office.cjs'
import {normalize} from '../scripts/model.mjs'
import {plans} from '../scripts/layout.mjs'
import {makePptx} from '../scripts/office.mjs'
import {makePresentation,checkPresentation} from '../scripts/present.mjs'
import {intervalProbes} from '../scripts/interval.mjs'
import {verify} from '../scripts/verify.mjs'
const {JSZip:Zip,PptxGenJS:Lib}=lib
function sample(changes={}){
  return {language:'en',theme:'study',slides:[{kind:'chart',title:'Rates',notes:'Read the comparison.',chart:{
    type:'interval',title:'Rate (%)',categories:['A & B','C < D','E'],values:[-2,0,2],min:-3,max:3,steps:3,unit:'%',digits:1,
    highlights:[1],errors:[.5,0,.3],errorLabel:'One standard deviation',band:[-1,1],...changes}}]}
}
const key='ppt/slides/slide1.xml'
const xml=async(d)=>{
  const bytes=await makePptx(d,Lib,Zip)
  const z=await Zip.loadAsync(bytes)
  return {z,s:await z.file(key).async('string'),bytes}
}
const matches=(s,re)=>Array.from(s.matchAll(re),m=>m[1])
test('区间图按一个目标交付两种互斥表示，保留一个原生工作簿和可编辑的等比例回退图',async()=>{
  const d=sample(),{s,bytes}=await xml(d)
  const {nativeCharts,workbooks}=await verify(bytes,d,Zip)
  assert.deepEqual([nativeCharts,workbooks],[1,1])
  const [front,back]=s.split('<mc:Fallback>')
  assert.match(front,/<mc:Choice .*Requires="a14"><p:graphicFrame>/)
  assert.match(front,/<c:chart /)
  assert.match(back,/^<p:grpSp>/)
  assert.doesNotMatch(back,/<c:chart |<p:pic>/)
  const [a,b]=[front.split('<mc:Choice')[1],back].map(k=>k.match(/<p:cNvPr id="(\d+)"/)[1])
  assert.equal(a,b)
  assert.deepEqual(matches(back,/name="Category (\d+)"/g),['0','1','2'])
  assert.deepEqual(matches(back,/name="Interval (\d+)"/g),['0','2'])
  assert.deepEqual(matches(back,/name="Lower cap (\d+)"/g),['0','2'])
  assert.deepEqual(matches(back,/name="Upper cap (\d+)"/g),['0','2'])
  assert.deepEqual(matches(back,/name="Reading (\d+)"/g),['0','1','2'])
  for(const txt of ['A &amp; B','C &lt; D','One standard deviation','-2.0 ± 0.5%','0.0 ± 0.0%','2.0 ± 0.3%'])assert.ok(back.includes(txt),txt)
  const {pages,t}=plans(d)
  const pts=intervalProbes(pages[0].nodes.find(n=>n.type==='interval'),t)
  const [lo,y,w]=back.match(/name="Interval 0".*?<a:off x="(\d+)" y="(\d+)"\/><a:ext cx="(\d+)"/).slice(1).map(Number)
  assert.ok(Math.abs(lo/9525-pts[0].left)<.001)
  assert.ok(Math.abs(y/9525-pts[0].y)<.001)
  assert.ok(Math.abs((lo+w)/9525-pts[0].right)<.001)
  assert.ok(Math.abs(pts[1].x-(pts[0].x0+pts[0].x1)/2)<.001)
})
test('缺少末端线、标签、单位或移动回退图的点均拒收，不把外层 XML 有图表视为足够',async()=>{
  const d=sample(),{z,s}=await xml(d)
  for(const change of [
    q=>q.replace(/<mc:Fallback>.*?<\/mc:Fallback>/,''),
    q=>q.replace('One standard deviation','Other range'),
    q=>q.replace('-2.0 ± 0.5%','-2.0 ± 0.5'),
    q=>q.replace('A &amp; B','X'),
    q=>q.replace(/name="Upper cap 2".*?<\/p:sp>/,'name="Upper cap 2"/></p:nvSpPr></p:sp>'),
    q=>q.replace(/(name="Estimate 1".*?<a:off x=")\d+/,'$1'+'1'),
    q=>q.replace('Requires="a14"','Requires="wrong"'),
    q=>q.replace('drawingml/2006/chart">','drawingml/2006/other">'),
    q=>q.replace(/(<p:graphicFrame>.*?<a:ext cx=")\d+/,'$1'+'1')
  ]){
    const next=change(s)
    assert.notEqual(next,s)
    z.file(key,next)
    await assert.rejects(verify(await z.generateAsync({type:'uint8array'}),d,Zip),/点图/)
  }
})
test('备用图仍然完好时，也不能漏过原生端的标记变更',async()=>{
  const d=sample(), {z}=await xml(d)
  const [part]=Object.keys(z.files).filter(k=>/^ppt\/charts\/chart\d+\.xml$/.test(k))
  const src=await z.file(part).async('string')
  const changed=src.replace('<c:symbol val="circle"/>','<c:symbol val="none"/>')
  assert.notEqual(changed,src)
  z.file(part,changed)
  await assert.rejects(verify(await z.generateAsync({type:'uint8array'}),d,Zip),/点图/)
})

test('仅有参考带也保留行名、单位与带边界，非点图不接受 intervalMode',async()=>{
  const d=sample()
  delete d.slides[0].chart.errors
  delete d.slides[0].chart.errorLabel
  const {s,bytes}=await xml(d)
  assert.match(s,/name="Reference range"/)
  assert.match(s,/<a:t>2.0%<\/a:t>/)
  assert.doesNotMatch(s,/name="Lower cap /)
  assert.equal((await verify(bytes,d,Zip)).workbooks,1)
  for(const changes of [{intervalMode:'match'},{intervalMode:'portable',type:'line'},{intervalMode:false}])
    assert.throws(()=>normalize(sample(changes)),/intervalMode/)
})
test('显式原生、显式兼容与旧稿三者分流，混排也使用各自图表关联',async()=>{
  const a=sample({intervalMode:'native'}),b=sample({intervalMode:'portable'})
  const {s,bytes}=await xml(a)
  assert.doesNotMatch(s,/<mc:Choice /)
  assert.equal((await verify(bytes,a,Zip)).workbooks,1)
  assert.equal((await verify(bytes,sample(),Zip)).legacyIntervalFrames,true)
  await assert.rejects(verify(bytes,b,Zip),/兼容图形/)
  await assert.rejects(verify((await xml(b)).bytes,a,Zip),/原生点图/)
  const both={...a,slides:[...a.slides,...b.slides]}
  const {workbooks,nativeCharts}=await verify((await xml(both)).bytes,both,Zip)
  assert.deepEqual([workbooks,nativeCharts],[2,2])
})
test('点击版和分步版保持一个目标，可验旧版但不能把旧图当作显式兼容图',async()=>{
  const d=sample(),s=d.slides[0]
  s.kind='spread'
  s.parts=[{type:'title',rect:[50,40,1150,80]},{type:'text',text:'Which rates could overlap?',rect:[55,115,1110,57],size:23},
    {type:'chart',id:'range',rect:[67.1,185,1144.7,430]}]
  d.slides.unshift({kind:'cover',title:'Rates'})
  const beats={version:1,pages:[{page:2,title:s.title,kind:'reveal',animation_beats:[
    {cue:'Read the question.'},{cue:'Compare the intervals.',show:['range']}]}]}
  s.chart.intervalMode='native'
  const old=await makePresentation(d,beats,Lib,Zip)
  delete s.chart.intervalMode
  assert.ok((await checkPresentation(d,beats,old,Lib,Zip)).verified)
  s.chart.intervalMode='portable'
  await assert.rejects(checkPresentation(d,beats,old,Lib,Zip))
  const both=await makePresentation(d,beats,Lib,Zip)
  const z=await Zip.loadAsync(both.pptx)
  const page=await z.file('ppt/slides/slide2.xml').async('string')
  const key=page.match(/<mc:Choice .*?<p:cNvPr id="(\d+)"/)[1]
  assert.deepEqual([...new Set(matches(page,/<p:spTgt spid="(\d+)"/g))],[key])
  assert.ok((await checkPresentation(d,beats,both,Lib,Zip)).verified)
})
