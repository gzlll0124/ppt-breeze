import test from 'node:test'
import assert from 'node:assert/strict'
import {critique,polish} from '../scripts/quality.mjs'
import {authorPrompt} from '../scripts/draft.mjs'
import {sequenceReview} from '../scripts/sequence.mjs'
import {checkFigure,figureScopeReview} from '../scripts/figure-evidence.mjs'
import {parseEquation} from '../scripts/equations.mjs'
import {normalize} from '../scripts/model.mjs'
const table=(name,rows,head=['Sample','Error (%)'])=>({kind:'table',title:name,cite:'Synthetic observations',
  rows:[head,...rows],notes:'Use the row labels to identify the sample.'})
const a=['Reference','4'],b=['Variant','7'],c=['Control','5'],d=['Other','6']
const doc=(...slides)=>({language:'en',slides})
const find=(r,k)=>r.findings.filter(f=>f.code===k)
const brief=figures=>({version:1,direction:'Follow the readings on one scale.',figures})
const compare={task:'compare',anchors:['Reference','Variant']}
const look={task:'appearance',anchors:['surface of the material'],page:1}
test('按听众的观察任务验图。数字能回答多大，但不能代替形状样例',()=>{
  const data=doc(table('Surface Changes',[a,b]))
  const review=tasks=>critique(data,[],brief(tasks))
  assert.equal(find(review([]),'figure-example').length,0)
  assert.equal(find(review([look]),'figure-example')[0].priority,'P2')
  assert.equal(find(review([{...compare,page:1}]),'figure-example').length,0)
  assert.equal(checkFigure(look,[{type:'picture',alt:'Two samples'}]).code,'figure-view')
  assert.equal(checkFigure({...look,of:'b'},[{type:'picture',partId:'a'}]).code,'figure-example')
  assert.match(authorPrompt({audience:'现场工程师',pages:9}),/现场工程师.*9 页.*证据不足时减页/u)
  assert.doesNotMatch(authorPrompt({source:'unseen',mode:'topic'}),/unseen/)
})
test('图号、子图范围和网格仅在有明确局部任务时触发复看',()=>{
  const pic={type:'picture',imageWidth:500,imageHeight:400}
  const review=(alt,title,other={},tasks=[])=>figureScopeReview([{title}],[{nodes:[{...pic,alt,...other}]}],brief(tasks))
  const full={crop:[0,0,500,400]}
  for(const desc of ['Fig. 4a–e','Figure 4(a)–(e)','图 4a 至 e','5 panels','8 幅子图','3×3 panels','3 × 3 个子图']){
    const hit=review(desc,'Panel A Shows the Process',full)
    assert.equal(hit[0]?.code,'figure-coverage',desc)
    assert.equal(review(desc,'Panels A–E Cover the Run').length,0)
  }
  assert.equal(review('3×3 sensor','Panel A').length,0)
  assert.equal(review('Noisy sensors at 1.5 panels per second','Panel A').length,0)
  assert.equal(review('5 plots','Common trend',{},[{...look,task:'compare'}]).length,0)
  assert.equal(review('3×3 grid of plots','Response',{crop:[0,0,150,100]},[{...look,task:'detail'}]).length,0)
  assert.equal(review('3×3 grid of plots','Response',{},[{...look,task:'detail'}])[0].code,'figure-coverage')
})
test('表格方向只标出明确的单行反向强调，允许作者强调代价',()=>{
  const flagged=(rows,label,more)=>find(critique(doc({...table('Change',rows,['Group',label]),emphasisRow:2,...more})),'metric-emphasis')
  assert.equal(flagged([a,b],'Error (%)')[0].priority,'P3')
  assert.equal(flagged([b,a],'正确率').length,1)
  assert.equal(flagged([a,b],'准确率').length,0)
  assert.equal(flagged([a,b],'Error reduction').length,0)
  assert.equal(flagged([a,b],'Cost').length,0)
  assert.equal(flagged([a,['Response','7%']],'Error (%)').length,0)
  assert.equal(flagged([a,b,c],'Latency').length,1)
  assert.equal(flagged([['A','4'],b,c],'Latency',{emphasisRow:3}).length,0)
  assert.equal(flagged([a,b],'Error (%)',{emphasisRow:1}).length,0)
})
test('跨页找到单行子表与原表，基线重复时每组只建议一次，不自动改页',()=>{
  const data=doc(table('First Result',[a]),table('Second Result',[b]),
    {kind:'essay',title:'A Different Question',body:'Read the cross section.'},table('Entire Set',[a,b,c]))
  const report=critique(data)
  const [hit]=find(report,'table-thread')
  assert.deepEqual([hit.page,hit.end,hit.priority],[1,4,'P3'])
  assert.match(hit.evidence,/1、2、4/)
  assert.deepEqual(polish(data).doc,normalize(data))
  const series=doc(table('First',[a,b,c]),table('Second',[a,b,d]),table('Third',[a,b,c,d]))
  assert.equal(find(critique(series),'table-thread').length,1)
  assert.equal(find(critique(series),'rhythm').length,0)
  const control=doc(table('Initial',[a]),table('Later',[b],['Sample','Accuracy (%)']))
  assert.equal(find(critique(control),'table-thread').length,0)
  assert.equal(find(critique(doc(table('One',[a,b]))),'table-thread').length,0)
  assert.equal(find(critique(doc(table('Step 1',[a]),table('Step 2',[b]))),'table-thread').length,0)
})
test('连续追踪同一读数允许对齐，换阅读任务或出现原样复读则保留提醒',()=>{
  const series=doc(...[1,2,3].map(x=>table('Zone '+x,[['Reference',String(x)],['Variant',String(x+10)]])))
  const plan=brief([1,2,3].map(page=>({page,...compare})))
  assert.equal(find(critique(series),'rhythm').length,1)
  assert.equal(find(critique(series,[],plan),'rhythm').length,0)
  series.slides[1]=series.slides[0]
  assert.equal(find(critique(series,[],plan),'repeat-page').length,1)
  const other=brief([{page:1,...compare},{page:2,...compare}])
  assert.equal(find(critique(series,[],other),'rhythm').length,1)
})
function run(kinds,step=-1){
  const slides=kinds.map((k,i)=>({kind:'spread',title:(i===step?'Step ':'Pass ')+(i+1)}))
  const text=(raw,x,y)=>({type:'text',name:'Annotation',raw,x,y,w:160,h:45,fs:23,lines:[raw]})
  const plans=kinds.map((k,i)=>({nodes:[{...text('Run '+i,53,30),name:'Title'},...(
    ['f','indexed','data'].includes(k)?[...(k==='f'?[]:['1','2',k==='data'?'5':'3'].flatMap((v,j)=>[
      text(v,108+j*407,165),text('Short explanation',100+j*407,350)])),
      text('Input',100,260),text('Filter',490,260),text('Output',945,260),
      {type:'rule',arrow:true,x:280,x2:430,y:285,y2:285},{type:'rule',arrow:true,x:680,x2:830,y:285,y2:285}]:
    k==='p'?[{type:'picture',image:'sample',x:65,y:150,w:645,h:356}]:
    [{type:'equation',raw:'x = '+i,tree:parseEquation('x = '+i),x:50,y:120,w:1120,h:140,fs:27},
      text('Initial state',99,385),text('After applying the operator',642,385)]
  )]}))
  return sequenceReview(slides,plans)
}
test('识别单式与空流程交替，保留有样例、提问或分步练习的转折',()=>{
  assert.equal(find(run(['f','e','f','e']),'derivation-thread').length,1)
  assert.equal(find(run(['f','e','indexed','e']),'derivation-thread').length,1)
  assert.equal(find(run(['f','e','data','e']),'derivation-thread').length,0)
  assert.equal(find(run(['e','e','e']),'derivation-thread').length,1)
  assert.equal(find(run(['f','p','f','e']),'derivation-thread').length,0)
  assert.equal(find(run(['f','e','f','e'],1),'derivation-thread').length,0)
  assert.equal(find(run(['f','f','f']),'derivation-thread').length,0)
})
test('图例核对记录不同不表示画面有变化',()=>{
  const s=axis=>({kind:'spread',title:'Read the Color Key',parts:[{type:'legend',text:'Samples',symbol:'bar',sourceMark:{axis}}]})
  const p={nodes:[{type:'legend',text:'Samples',symbol:'bar'}]}
  assert.equal(find(sequenceReview([s('left'),s('right')],[p,p]),'repeat-page').length,1)
})
