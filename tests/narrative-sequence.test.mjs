import test from 'node:test'
import assert from 'node:assert/strict'
import {layerPass,requireLayers} from '../scripts/layers.mjs'
import {sequenceReview,readingMap} from '../scripts/sequence.mjs'
import {sideReading} from '../scripts/balance.mjs'
import {plans} from '../scripts/layout.mjs'
import {planEquation} from '../scripts/equations.mjs'
import {critique,polish} from '../scripts/quality.mjs'

const talk=(...slides)=>({theme:'study',slides})
const start={kind:'cover',title:'The Timing Experiment'}
const finish={kind:'closing',title:'A Narrower Window'}
const page=(title,body='')=>({kind:'essay',title,body})
const result=title=>({kind:'chart',title,chart:{type:'bar',title:'Elapsed time (s)',categories:['A','B'],values:[15,17]}})
function seq(...slides){
  const {d,pages}=plans(talk(...slides))
  return sequenceReview(d.slides,pages)
}
const all=(report,code)=>report.findings.filter(f=>f.code===code)
const has=(report,code)=>all(report,code).length>0

test('用语气和连读提示复核主次，讲稿、明确数值、引语、阴性发现不自动升格',()=>{
  const d=talk(start,page('The New Filter Modestly Improves Precision'),
    page('The Period Remains Uncertain'),page('The Period Is Still Unresolved'),
    {...finish,title:'The Period Remains Unresolved'})
  const hints=requireLayers(d).findings
  assert.deepEqual(hints.map(f=>[f.page,f.code]),[[2,'title-stance'],[4,'open-sequence']])
  assert.ok(hints.every(f=>!f.block&&f.priority==='P3'))
  const quiet=talk(start,page('No Evidence of an Increase'),page('Wider Beams Are Slightly Faster by 2%'),
    page('“Modestly Outperforms” 是怎样的评价'),{...finish,notes:'The period remains uncertain.'})
  assert.equal(layerPass(quiet).findings.length,0)
  assert.throws(()=>requireLayers(talk(page('结果','按公式计算，仅适用于本例。'))),/推导|说明/)
})
test('末页的未决问题只交给人复核，即使它就是研究结果，也不改写证据',()=>{
  const d=talk(start,page('The Atoms Moved Together'),{...finish,title:'The Mechanism Remains Uncertain'})
  const f=all(critique(d),'title-stance')[0]
  assert.equal(f.priority,'P3')
  assert.equal(f.track,'logic')
  assert.match(f.fix,/本身就是发现/)
  assert.equal(polish(d).doc.slides[2].title,d.slides[2].title)
  assert.equal(has(layerPass(talk(start,page('质量尚未确定'),{...finish,title:'质量仍不明确'})),'open-sequence'),true)
  assert.equal(has(layerPass(talk(start,page('质量尚未确定'),{...finish,title:'机制仍不明确'})),'open-sequence'),false)
  const separate=layerPass(talk(start,page('Group A Remains Uncertain'),{...finish,title:'Group B Remains Uncertain'}))
  assert.equal(has(separate,'open-sequence'),false)
  const single=layerPass(talk(start,page('Only One Pulse Was Recorded'),page('One Pulse Leaves the Frequency Uncertain'),finish))
  assert.deepEqual(all(single,'open-sequence').map(f=>f.page),[3])
})
test('后续读数提醒核对授权和来源；有出处、后续计划及仅在备注出现的数字不误判',()=>{
  const claim='A follow-up study measured 6.2 s.'
  const story={pages:[{claim:'Study',source:{label:'Original analysis'}},
    {claim:'A shorter interval',context:claim},
    {claim:'Follow-up',context:claim,source:{label:'Independent observations (2025)'}},
    {claim:'A follow-up study could test 6 groups'},
    {claim:'The Model Reached 72%',context:'The authors ran a follow-up experiment. Table 11 shows results.'},
    {claim:'A new experiment',notes:claim}]}
  assert.deepEqual(all(layerPass(story),'follow-up-source').map(f=>f.page),[2])
})
test('全稿分栏按实际图文位置统计，不连续、镜像和不同图种也能识别，半数不报',()=>{
  const table={kind:'table',title:'Timing by Run',rows:[['Run','Time (s)'],['A','15'],['B','17'],['C','16']]}
  const side=i=>({...(i===2?table:result('Timing Across Groups '+i)),detail:'The reference group finished first.',variant:i%2})
  const first=[start,side(1),page('A Pause'),side(2),page('A Shorter Run'),side(3)]
  const r=seq(...first,finish)
  const f=all(r,'side-concentration')[0]
  assert.equal(f.track,'art')
  assert.equal(f.priority,'P3')
  assert.match(f.evidence,/2、4、6/)
  assert.match(readingMap(r),/全宽图/)
  assert.equal(has(r,'rhythm'),false)
  assert.equal(has(seq(...first,page('Another Run'),finish),'side-concentration'),false)
  assert.equal(has(seq(start,side(1),side(2),finish),'side-concentration'),false)
})
test('只把疏离且同权的数字作为线索，图边就地标注、连接线、并排图证保留',()=>{
  const pic={type:'picture',image:'sample',x:50,y:110,w:675,h:430}
  const num=(raw,y,x=850)=>({type:'text',name:'Annotation',x,y,w:300,h:50,fs:30,raw,lines:[raw],color:'224466'})
  const pair=[num('20 d',170),num('18.8 d',365)]
  assert.ok(sideReading([pic,...pair]).detached)
  assert.ok(!sideReading([pic,...pair.map(n=>({...n,x:750}))]).detached)
  assert.ok(!sideReading([pic,...pair,{type:'rule',arrow:true}]).detached)
  assert.ok(!sideReading([pic,...pair,{...pic,x:850,w:330}]))
  const formulas=['12^{+3}_{-4}s','11.7^{+0.5}_{-0.4}s'].map((expr,i)=>planEquation({expr,rect:[785,160+i*200,455,125],size:26},'333333',i))
  assert.ok(sideReading([pic,...formulas]).detached)
  assert.ok(!sideReading([pic,formulas[0],{...formulas[1],color:'004488'}]).detached)
  assert.ok(!sideReading([pic,{type:'text',name:'Source',x:800,y:330,w:420,h:35}]))
  const cells=[['Day','Value'],['Mon','17'],['Tue','18']].flatMap((r,i)=>r.map((v,j)=>({...num(v,180+i*85,840+j*185),w:160})))
  assert.equal(sideReading([pic,...cells]),undefined)
  const slides=[start,page('Time Estimates'),finish]
  const highlighted=sequenceReview(slides,[null,{nodes:[pic,...pair]},null])
  assert.equal(all(highlighted,'detached-readings')[0].track,'art')
  assert.doesNotThrow(()=>sequenceReview([start,page('An Incomplete Page'),finish],[null,null,null]))
})
test('同样的说明移到图中另一个目标时不当作重复页',()=>{
  const one=x=>({nodes:[{type:'picture',image:'same',x:10,y:170,w:1000,h:300,labels:[{text:'读数',line:{x,y:290}}]}]})
  const slides=[page('读数'),page('读数')]
  assert.equal(has(sequenceReview(slides,[one(90),one(310)]),'repeat-page'),false)
  assert.equal(has(sequenceReview(slides,[one(90),one(90)]),'repeat-page'),true)
})
test('末页可回扣数字，整句复读才提醒，不把小数、量纲和比较关系归一',()=>{
  const sentence='The delay fell to 1.2 seconds.'
  const r=body=>seq(start,page('Timing Improved',sentence),{...finish,body})
  assert.match(all(r(sentence),'closing-data-echo')[0].evidence,/第 2 页/)
  for(const text of ['The delay fell to 12 seconds.','The delay fell to 1.2 minutes.','The delay rose to 1.2 seconds.','At 1.2 seconds, the signal now arrives before the bell.'])
    assert.equal(has(r(text),'closing-data-echo'),false)
  const local='治疗后复发率降至 9%。'
  assert.ok(has(seq(start,page('复发率',local),{...finish,body:local}),'closing-data-echo'))
})
test('标题仅复述显眼的图形时提示；含具体对象或条件的结论保持不变',()=>{
  const r=seq(start,result('Figure 2 Shows the Results'),result('曲线上升'),result('The Curve Rises After Exposure'),result('Delays Rose by 2 Seconds'),finish)
  assert.deepEqual(all(r,'title-description').map(f=>f.page),[2,3])
})
test('两页单步推导或计数指向同一量时才建议合看，互不相干的对象和出处分开',()=>{
  const eq=(title,expr,cite)=>({kind:'spread',title,cite,parts:[
    {type:'title',rect:[60,48,1165,80],size:45},{type:'equation',rect:[110,260,980,135],size:34,expr}]})
  const first=eq('The Average Delay','F_{t}=a+b','Test A')
  const second=eq('The Next Estimate','y=F_{t}+c','Test A')
  const linked=(a,b)=>has(seq(start,a,b,finish),'split-step')
  assert.ok(linked(first,second))
  assert.ok(!linked(first,{...second,cite:'Test B'}))
  assert.ok(!linked(first,eq('The Next Estimate','y=F_{z}+c','Test A')))
  assert.ok(!linked(first,{...second,title:'What happens next?'}))
  const count={kind:'metric',title:'One Crossing',metric:'1',metricLabel:'crossing'}
  assert.ok(linked(count,eq('The Crossing Time','T=d/v')))
  assert.ok(!linked(count,second))
})
