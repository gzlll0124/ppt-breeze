import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {critique,polish} from '../scripts/quality.mjs'
import {figureScopeReview,checkFigure} from '../scripts/figure-evidence.mjs'
import {subjectIndex,reuseNotes} from '../scripts/subjects.mjs'

const media={src:'data:image/jpeg;base64,'+readFileSync(new URL('fixtures/low-rank.jpg',import.meta.url)).toString('base64')}
const header={type:'title',rect:[64,31,1152,78],size:42}
const photo={type:'image',id:'source',media,rect:[64,180,740,450],alt:'Schematic',crop:[400,100,1000,500]}
const page=(title,opts={},extras=[])=>({kind:'spread',title,notes:'Read this example.',parts:[header,{...photo,...opts},...extras]})
const doc=(...slides)=>({language:'en',slides})
const picture={type:'picture',partId:'a',image:'img',x:50,y:140,w:560,h:360}
const note=raw=>({type:'text',name:'Annotation',raw})
const legend=(text,more={})=>({type:'legend',of:'a',symbol:'dot',color:'1F52AB',text,...more})
const scope=(nodes,slide={},brief)=>figureScopeReview([slide],[{nodes}],brief)
const codes=notes=>notes.map(f=>f.code)
const repeats=(...slides)=>critique(doc(...slides)).findings.filter(f=>['reuse','repeat-page'].includes(f.code))

test('同源且同焦点按相邻和分散分级。整页一致时只保留一次整页复核',()=>{
  const a=page('Measurement'),b=page('Analysis')
  assert.deepEqual(codes(repeats(a,a)),['repeat-page'])
  const [adj]=repeats(a,b)
  assert.equal(adj.code,'reuse')
  assert.equal(adj.priority,'P2')
  assert.deepEqual([adj.page,adj.end],[1,2])
  const other=page('Local effect',{marks:[{x:750,y:260,r:18}]})
  assert.deepEqual(repeats(a,other),[])
  const [apart]=repeats(a,other,b)
  assert.equal(apart.priority,'P3')
  assert.deepEqual([apart.page,apart.end],[1,3])
  assert.deepEqual(repeats(page('Step 1  Measurement'),page('Step 2  Analysis')),[])
})

test('更换裁切、标注目标或图例是新焦点。替代文字或挪动文字坐标不算',()=>{
  const left=at=>page('Measurement',{labels:[{text:'Sample',at,to:[630,195]}]})
  const a=left([750,260]),b=left([900,300])
  assert.deepEqual(repeats(a,b),[])
  assert.equal(critique(doc(a,b)).subjects[0].variants,2)
  assert.deepEqual(repeats(a,page('Other panel',{crop:[450,100,950,500]})),[])
  const moved=page('Detail',{labels:[{text:'Sample',at:[750,260],to:[600,210]}],alt:'Different prose'})
  assert.deepEqual(codes(repeats(a,moved)),['reuse'])
  const withLegend=name=>page('Measurement',{},[{type:'legend',of:'source',symbol:'ring',text:name,rect:[844,209,340,55],size:24}])
  assert.deepEqual(repeats(withLegend('Origin'),withLegend('Reference')),[])
})

test('同一页的主图与放大区一起比。首尾回扣、独立原件及多图重复不误报或刷屏',()=>{
  const zoom=area=>({...picture,partId:'b',zoom:{of:'a',area}})
  const scenes=([first,second],slides=[{},{}])=>reuseNotes(subjectIndex(slides,[{nodes:first},{nodes:second}]))
  const set=[picture,zoom([2,3,40,50])]
  assert.deepEqual(scenes([[picture],set]),[])
  assert.deepEqual(scenes([set,[picture,zoom([2,3,40,55])]]),[])
  assert.deepEqual(scenes([set,set],[{kind:'cover'},{kind:'closing'}]),[])
  const other={...picture,image:'other',partId:'b'}
  assert.deepEqual(scenes([[picture],[other]]),[])
  assert.deepEqual(scenes([[picture],[picture,other]]),[])
  assert.deepEqual(reuseNotes(subjectIndex([{},{},{}],[[picture],[other],[picture,other]].map(nodes=>({nodes})))),[])
  assert.deepEqual(codes(scenes([[picture,other],[other,picture]])),['reuse'])
  assert.deepEqual(codes(scenes([[picture],[{...picture,crop:[0,0,640,360],imageWidth:640,imageHeight:360}]])),['reuse'])
  assert.deepEqual(scenes([[picture,picture],[]]),[])
})

test('图例只在同一图内比较。相同符号与不同颜色、方向或形状可以并存',()=>{
  const a=legend('Station'),b=legend('Depot')
  const [f]=scope([picture,a,b])
  assert.equal(f.code,'figure-legend')
  assert.equal(f.priority,'P2')
  assert.match(f.evidence,/Station.*Depot/u)
  for(const item of [{color:'569388'},{symbol:'ring'},{of:'b'},{text:'Station'}])
    assert.deepEqual(scope([picture,a,{...b,...item}]),[])
  assert.deepEqual(scope([picture,legend('Up',{symbol:'arrow',direction:'N'}),legend('Down',{symbol:'arrow',direction:'S'})]),[])
})

test('有读图声明时合并裁图复看，标注和图例匹配后仍需核对原图',()=>{
  const crop={...picture,crop:[20,15,520,180],alt:'Response plot',labels:[{text:'Signal'}]}
  const nodes=[crop,legend('Fit'),legend('Background',{of:'b'})]
  const task={page:1,of:'a',task:'compare',anchors:['Signal','Fit','Background']}
  const hit=checkFigure(task,nodes)
  assert.match(hit.evidence,/另请看原图内能否辨认「Background」/u)
  assert.match(hit.fix,/四边.*颜色/u)
  assert.deepEqual(scope(nodes,{}, {figures:[task]}),[])
  assert.deepEqual(codes(scope(nodes)),['figure-crop'])
  assert.deepEqual(scope([{...crop,alt:'Landscape'}]),[])
  assert.deepEqual(scope([{...crop,crop:[0,0,640,360],imageWidth:640,imageHeight:360}]),[])
})

test('图面范围复核接入 critique。主句已说明范围、完整双图及讲稿提及不重复提醒',()=>{
  const title='A Survey in 24 Days'
  const d=doc(page(title,{alt:'The final 8 days'}))
  const original=structuredClone(d)
  const report=critique(d)
  const hit=report.findings.find(f=>f.code==='figure-window')
  assert.ok(hit&&report.tracks.logic.includes(hit.id))
  assert.match(hit.evidence,/24 Days.*final 8 days/u)
  assert.equal(hit.auto,undefined)
  assert.deepEqual(polish(d).doc.slides[0].title,title)
  assert.deepEqual(d,original)
  assert.deepEqual(codes(scope([picture,note('后半程')],{title:'10 天共统计 41 个事件'})),['figure-window'])
  assert.deepEqual(scope([picture,note('The second half')],{title,body:'Only the second half is shown.'}),[])
  assert.deepEqual(scope([picture,note('The final 5 hours')],{title}),[])
  assert.deepEqual(scope([picture],{title,notes:'The second half'}),[])
  assert.deepEqual(scope([{...picture,alt:'First half'},{...picture,partId:'b',alt:'Second half'}],{title}),[])
})

test('大幅未指派图只在部分明确分配时轻提示。局部放大、贴图标注和小附图另计',()=>{
  const b={...picture,partId:'b',x:655}
  const tasks={figures:[{page:1,of:'a',task:'detail',anchors:['signal']}]}
  const [hit]=scope([picture,b],{},tasks)
  assert.equal(hit.code,'figure-coverage')
  assert.equal(hit.where,'图 b')
  assert.equal(hit.priority,'P3')
  assert.match(hit.evidence,/50%/u)
  for(const change of [{w:100},{labels:[{text:'Trace'}]},{zoom:{of:'a'}}])
    assert.deepEqual(scope([picture,{...b,...change}],{},tasks),[])
  assert.deepEqual(scope([picture,b,{...note('Trace'),x:670,w:500}],{},tasks),[])
  assert.deepEqual(scope([picture,b]),[])
  assert.deepEqual(scope([picture,b],{},{figures:[...tasks.figures,{...tasks.figures[0],of:'b'}]}),[])
})

test('仅在作者对复合图、内文都显式提及分图时比对面板。物理局部与纯描述不猜画面',()=>{
  const full={...picture,alt:'Panels A–D show the apparatus and three data series.'}
  const content=note('Panel A shows the optical path.')
  assert.deepEqual(codes(scope([full,content])),['figure-coverage'])
  assert.deepEqual(scope([full,content,note('Panels B through D compare the recordings.')]),[])
  assert.deepEqual(scope([full,note('The apparatus and response.')]),[])
  assert.deepEqual(scope([{...full,crop:[0,0,80,80]},content]),[])
  assert.deepEqual(codes(scope([{...picture,alt:'子图 a 至 c'},note('子图 a 解释测量方法。')])),['figure-coverage'])
  assert.deepEqual(scope([{...picture,alt:'Solar panel array'},content]),[])
})

test('图表有共同分类再检查未列出的标签。节选、别名、转置和独立维度不强配',()=>{
  const chart={type:'chart',chart:{type:'bar',categories:['Layer','Bath','Filter']}}
  const table={type:'table',rows:[['Stage','Value'],['Layer','12'],['Bath','34']]}
  const [hit]=scope([chart,table])
  assert.equal(hit.code,'figure-categories')
  assert.match(hit.evidence,/Filter/u)
  assert.deepEqual(scope([chart,table,note('Selected stages')]),[])
  assert.deepEqual(scope([chart,{...table,rows:[...table.rows,['Output (Filter)','45']]}]),[])
  assert.deepEqual(scope([chart,{...table,rows:[...table.rows,['Output','45']]},note('Output (Filter)')]),[])
  assert.deepEqual(scope([{...chart,chart:{...chart.chart,categories:['Layer','Bath','Filter (Output)']}},{...table,rows:[...table.rows,['Output','45']]}]),[])
  assert.deepEqual(scope([chart,{...table,rows:[['Stage','Bath','Filter','Layer'],['Value','1','2','3']]}]),[])
  assert.deepEqual(scope([chart,{...table,rows:[['Stage','Value'],['Bath','1'],['A','2']]}]),[])
  assert.deepEqual(scope([chart,{...table,rows:[...table.rows,['Others','45']]}]),[])
})

test('表格可与叠加的图例、引线对读。声明中的预期组别仅作核对线索，替代文字不作数据',()=>{
  const table={type:'table',rows:[['Group','Value'],['Layer','12'],['Bath','34']]}
  const pic={...picture,alt:'Layer, Bath, Filter',labels:[{text:'Layer'}]}
  const nodes=[table,pic,legend('Bath')]
  assert.deepEqual(scope(nodes),[])
  const [seen]=scope([...nodes,legend('Filter',{symbol:'ring'})])
  assert.equal(seen.code,'figure-categories')
  assert.match(seen.evidence,/图例或标注中「Filter」/u)
  const task={page:1,of:'a',task:'compare',anchors:['Layer','Bath','Filter']}
  const [expected]=scope(nodes,{}, {figures:[task]})
  assert.equal(expected.priority,'P3')
  assert.match(expected.evidence,/核对清单中「Filter」/u)
  assert.deepEqual(scope(nodes,{}, {figures:[{...task,of:'b'}]}),[])
})

test('仅核对同名带下标函数。换元关系已写明或不同量时保留',()=>{
  const chart={type:'chart',chart:{title:'p_L(t)'}}
  const eq=raw=>({type:'equation',raw})
  assert.deepEqual(codes(scope([chart,eq(String.raw`P_{\mathrm{err}}(r)`)])),['figure-symbol'])
  assert.deepEqual(scope([chart,eq('p_L(t)=p_{err}(r)')]),[])
  assert.deepEqual(scope([chart,eq('q_X(r)')]),[])
  assert.deepEqual(figureScopeReview([{}],[undefined]),[])
})
