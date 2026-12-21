import test from 'node:test'
import assert from 'node:assert/strict'
import lib from '../vendor/office.cjs'
import {makePresentation,checkPresentation} from '../scripts/present.mjs'
import {prepareBeats} from '../scripts/beats.mjs'
import {makePptx} from '../scripts/office.mjs'
const {PptxGenJS,JSZip}=lib
const title={type:'title',rect:[60,45,1170,90],size:48}
const text=(id,word,x,y,w=280)=>({id,type:'text',rect:[x,y,w,64],text:word,size:28,align:'center'})
const rule=(id,x,y,end,last)=>({type:'line',id,rect:[x,y,end,last],size:3,tone:'accent',arrow:true})
const page=(name,...parts)=>({title:name,kind:'spread',notes:'请试着解释自己会怎么做。',parts:[title,...parts]})
export function fixture(){
  const pages=[
    {kind:'cover',title:'书店收到一本退书',body:'新同事上岗练习',notes:'先看一本退回来的书。'},
    page('书从哪里来，又该去哪里？',text('book','收到退书',45,276),text('read','查还书单',500,276),text('point','送检查台',950,276),rule('arrow',315,308,496,308),rule('again',787,308,956,308)),
    page('先找分区，再看架位',text('district','历史区',70,308),rule('east',336,338,474,338),text('shelf','书架 7',484,308),rule('west',932,338,788,338),text('number','架位编号',940,308)),
    page('借出时间和归还时间相隔几天？',text('from','周一借出',126,311),text('end','周四归还',684,311)),
    {kind:'compare',title:'两处编号各管一件事',compare:[['区域','从哪边走'],['架位','具体放在哪一格']],notes:'让新人自己找。'},
    {kind:'closing',title:'请把这本书放回原位',body:'先核对单据，再去找书架。',notes:'演示结束。'}]
  const score={version:1,pages:[
    {page:2,title:pages[1].title,kind:'process',animation_beats:[
      {cue:'从退书开始。',show:['book']},{cue:'核实单据。',show:['arrow','read']},{cue:'去检查台。',show:['again','point']}]},
    {page:3,title:pages[2].title,kind:'process',effect:'wipe',animation_beats:[
      {cue:'找书架。'},{cue:'沿着分区查找。',show:['east']},{cue:'用架位核实。',show:['west']}]},
    {page:4,title:pages[3].title,kind:'derivation',effect:'focus',animation_beats:[
      {cue:'哪一天算第一天？'},{cue:'从借出算起。',highlight:['from']},{cue:'走到周四。',highlight:['end'],dim:['from']}]}
  ]}
  return {doc:{version:1,theme:'study',typography:'folio',title:'上岗练习',slides:pages},score}
}
test('同一终稿与坐标，逐组点击，按讲稿提示和相同页码展开',async()=>{
  const {doc,score}=fixture()
  const result=await makePresentation(doc,score,PptxGenJS,JSZip)
  const {report}=result
  assert.deepEqual([report.animated,report.clicks,report.logical,report.physical],[3,6,6,12])
  const base=await JSZip.loadAsync(await makePptx(doc,PptxGenJS,JSZip))
  const live=await JSZip.loadAsync(result.pptx),steps=await JSZip.loadAsync(result.steps)
  for(let num=1;num<=6;num++){
    const f='ppt/slides/slide'+num+'.xml'
    const xml=await live.file(f).async('string')
    assert.equal(xml.replace(/<p:timing>[\s\S]*?<\/p:timing>/,''),await base.file(f).async('string'))
    const active=num>=2&&num<=4
    assert.equal((xml.match(/nodeType="clickEffect"/g)||[]).length,active?2:0)
    const nums=[...xml.matchAll(/<p:cTn id="(\d+)"/g)].map(m=>m[1])
    assert.equal(new Set(nums).size,nums.length)
    const notes=await live.file('ppt/notesSlides/notesSlide'+num+'.xml').async('string')
    assert.equal(notes.includes('[点击 2]'),active)
    if(num===3){assert.match(xml,/wipe\(right\)/);assert.match(xml,/wipe\(left\)/)}
    if(num===4){
      assert.match(xml,/<p:animClr/)
      assert.match(xml,/<p:bldP spid="3" grpId="1"/)
    }
  }
  for(const f of report.guide){
    const xml=await steps.file('ppt/slides/slide'+f.physical+'.xml').async('string')
    assert.equal(xml.includes('<p:fade'),f.step>0)
    assert.ok(!xml.includes('type="slidenum"'))
    assert.ok(!xml.includes('<p:timing>'))
    if(f.page===2){
      assert.ok(xml.includes('收到退书'))
      assert.equal(xml.includes('查还书单'),f.step>0)
      assert.equal(xml.includes('送检查台'),f.step>1)
    }
  }
  assert.ok(!result.html.includes('<script'))
  assert.equal((result.html.match(/<article>/g)||[]).length,6)
})
test('实际产物回查能抓到额外点击和旧的分步画面',async()=>{
  const {doc,score}=fixture()
  const r=await makePresentation(doc,score,PptxGenJS,JSZip)
  assert.ok((await checkPresentation(doc,score,r,PptxGenJS,JSZip)).verified)
  for(const what of ['pptx','steps']){
    const z=await JSZip.loadAsync(r[what]),k='ppt/slides/slide2.xml'
    const old=await z.file(k).async('string')
    const next=what==='pptx'?old.replace('nodeType="withEffect"','nodeType="clickEffect"'):old.replace('收到退书','已寄出')
    assert.notEqual(old,next)
    z.file(k,next)
    await assert.rejects(checkPresentation(doc,score,{...r,[what]:await z.generateAsync({type:'uint8array'})},PptxGenJS,JSZip),/与节拍和终稿不符/)
  }
})
test('拒绝空首屏、未知对象、无意义点击、过多点击、过慢和花哨动画',()=>{
  const mods=[s=>s.page=1,s=>s.title='换过页序',s=>s.effect='bounce',s=>s.duration_ms=450,
    s=>s.animation_beats[1].cue='',s=>s.animation_beats[1].show=[],
    s=>s.animation_beats[2].show.push('arrow'),s=>s.animation_beats[2].show.push('xxx'),
    s=>s.animation_beats.push({},{},{}),s=>s.animation_beats[0].show=['arrow'],
    s=>{s.animation_beats[0].show=[];s.animation_beats[2].show.push('book')},
    s=>s.animation_beats[1].dim=['book'],s=>s.effect='wipe']
  for(const modify of mods){
    const {doc,score}=fixture()
    modify(score.pages[0])
    assert.throws(()=>prepareBeats(doc,score))
  }
})
test('图表按需揭示，初始帧不需要空工作簿，最终帧保留可编辑工作簿',async()=>{
  const {doc,score}=fixture()
  doc.slides[1]={...page('两周退书量',text('first','先看数量',45,260),{type:'chart',id:'vol',rect:[411,182,788,397]}),
    chart:{type:'bar',title:'退书（本）',categories:['第一周','第二周'],values:[0,8],unit:'本'},cite:'虚构练习'}
  score.pages=[{page:2,title:doc.slides[1].title,kind:'reveal',animation_beats:[{cue:'先猜一下。'},{cue:'现在看对照。',show:['vol']}]}]
  const r=await makePresentation(doc,score,PptxGenJS,JSZip)
  const alt=await JSZip.loadAsync(r.steps)
  assert.equal(Object.keys(alt.files).filter(f=>/\.xlsx$/.test(f)).length,1)
  assert.doesNotMatch(await alt.file('ppt/slides/slide2.xml').async('string'),/<c:chart/)
  assert.match(await alt.file('ppt/slides/slide3.xml').async('string'),/<c:chart/)
  assert.equal(r.report.package.nativeCharts,1)
})
