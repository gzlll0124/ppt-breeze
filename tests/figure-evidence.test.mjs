import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {critique,critiqueText,polish} from '../scripts/quality.mjs'
import {reviewBrief} from '../scripts/art-direction.mjs'

const base={version:1,direction:'看同一模型换了批量以后延时怎样变化。'}
const spec=f=>({...base,figures:[{page:1,...f}]})
const trend={task:'trend',anchors:['Batch','Latency (ms)']}
const compare=(...anchors)=>({task:'compare',anchors})
const doc=page=>({language:'en',slides:[{title:'Latency Changes with Batch Size',cite:'Simulated measurements',
  notes:'Batch and Latency (ms) are mentioned in the notes.',...page}]})
const plot=chart=>doc({kind:'chart',body:'Batch',chart:{title:'Latency (ms)',...chart}})
const xy={type:'xy',xTitle:'Batch',categories:[0,2,4],values:[2,1,4],digits:0,labelsAt:[2],unit:'ms',min:0,max:4,steps:4}
const hits=report=>report.findings.filter(f=>f.source==='图证核对')
const codes=(d,f)=>hits(critique(d,[],spec(f))).map(r=>r.code)
const title={type:'title',rect:[55,35,1160,80],size:40}

test('原稿可继续胜出。保留两种试排的共同验收问题，不改变导出内容',()=>{
  const d=plot(xy),orig=structuredClone(d)
  const trial={page:1,chosen:'保留主图',alternative:'仅摘出最低延时',why:'要找最低值出现在哪里。',test:'能否沿横轴找到转折？'}
  const report=critique(d,[],{...spec(trend),trials:[trial]})
  assert.deepEqual(report.brief.trials,[trial])
  assert.ok(critiqueText(report).includes(trial.test))
  assert.deepEqual(report.findings,critique(d).findings)
  assert.deepEqual(critique(d,[],report.brief).brief,report.brief)
  assert.deepEqual(d,orig)
  assert.equal(Object.hasOwn(critique(d,[],base).brief,'figures'),false)
})

test('把曲线压成最优值后，说明和讲稿提及变化量也不能替代横轴',()=>{
  const d=plot({type:'interval',categories:['East','West'],values:[1,2],unit:'ms',min:0,max:4,steps:4,
    rowTitle:'Model',band:[1,2],bandLabel:'Batch'})
  assert.deepEqual(codes(d,trend),['figure-variable'])
  const report=critique(d,[],spec(trend)),[hit]=hits(report)
  assert.equal(hit.priority,'P1')
  assert.ok(report.tracks.logic.includes(hit.id))
  const result=polish(d,null,[],report.brief)
  assert.deepEqual(hits(result.after),[hit])
  assert.deepEqual(codes(d,compare('East','West','1ms')),[])
  assert.deepEqual(codes(plot(xy),trend),[])
  assert.deepEqual(codes(plot(xy),{...trend,anchors:[...trend.anchors].reverse()}),['figure-variable'])
  const repeated={...d.slides[0].chart,rowTitle:'Batch',categories:['0','−0.0']}
  assert.deepEqual(codes(plot(repeated),trend),['figure-variable'])
})

test('数据标签须可见。相同刻度、未标点和工作簿不能代替标签',()=>{
  assert.deepEqual(codes(plot(xy),compare('Batch','1ms')),['figure-anchor'])
  assert.deepEqual(codes(plot(xy),compare('Batch','1')),['figure-anchor'])
  assert.deepEqual(codes(plot(xy),compare('Batch','4ms')),[])
  const group={type:'line',categories:['A','B'],xTitle:'Batch',series:[{name:'East',values:[25,50],labelsAt:[]},
    {name:'West',values:[75,100],labelsAt:[1]}],min:0,max:100,steps:4,unit:'%'}
  assert.deepEqual(codes(plot(group),compare('East','50%')),['figure-anchor'])
  assert.deepEqual(codes(plot(group),compare('West','100%')),[])
  assert.deepEqual(codes(plot(group),compare('West','00%')),['figure-anchor'])
})

test('表格按列名核对每组取值，仅跨组变化、重复精度或缺测不能证明组内趋势',()=>{
  const f={...trend,by:'Model'}
  const table=(x,y)=>doc({kind:'table',rows:[['Batch','Model','Latency (ms)'],['1','A','14'],['2','A','12'],['1','B','11'],[x,'B',y]]})
  assert.deepEqual(codes(table('1.00','11'),f),['figure-variable'])
  assert.deepEqual(codes(table('+01.0','11'),f),['figure-variable'])
  assert.deepEqual(codes(table('2','—'),f),['figure-variable'])
  assert.deepEqual(codes(table('2','12'),f),[])
  assert.deepEqual(codes(table('2','12'),{...f,by:'Removed'}),['figure-variable'])
  assert.deepEqual(codes(table('2','12'),{...trend,anchors:['A','12']}),['figure-variable'])
})

test('同页多图不得拼接标签。关系只剩局部时提示检查两端，不从 alt 猜测',()=>{
  const media={src:'data:image/jpeg;base64,'+readFileSync(new URL('fixtures/low-rank.jpg',import.meta.url)).toString('base64')}
  const d=doc({kind:'spread',parts:[title,{type:'image',id:'full',media,alt:'U and V',rect:[55,120,510,450]},
    {type:'zoom',of:'full',id:'piece',area:[920,115,440,330],alt:'U and V',rect:[670,138,510,430]}]})
  const rel={task:'relation',anchors:['U','V']}
  assert.deepEqual(codes(d,rel),['figure-target'])
  assert.deepEqual(codes(d,{...rel,of:'missing'}),['figure-target'])
  const [hit]=hits(critique(d,[],spec({...rel,of:'piece'})))
  assert.equal(hit.code,'figure-view')
  assert.equal(hit.priority,'P2')
  const [local]=hits(critique(d,[],spec({task:'detail',of:'piece',anchors:['U']})))
  assert.equal(local.priority,'P3')
  assert.equal(local.auto,undefined)
})

test('图例只匹配所指图片。标签可见时仍需确认图内证据，局部图不继承总览图例',()=>{
  const nodes=[
    {type:'text',raw:'Read the map'},
    {type:'picture',partId:'full',labels:[{text:'Origin'}]},
    {type:'legend',of:'full',text:'Station'},
    {type:'picture',partId:'neighbor'},
    {type:'legend',of:'neighbor',text:'Airport'},
    {type:'picture',partId:'piece',zoom:{of:'full'}}
  ]
  const figures=['full','neighbor','piece'].map(of=>({of,page:1,task:'relation',anchors:['Origin','Station','Airport']}))
  const closing={page:1,kind:'return',question:'Read the map',evidence:['Origin','Station']}
  const {items}=reviewBrief({...base,figures,closing},doc({}),[{nodes}])
  assert.deepEqual(items.map(i=>i.code),['figure-view','figure-view','figure-view'])
  assert.match(items[0].evidence,/图上标注「Origin」。找到对应图例「Station」。/)
  assert.match(items[1].evidence,/找到对应图例「Airport」。/)
  assert.doesNotMatch(items[2].evidence,/找到/)
  assert.equal(items[2].priority,'P2')
})

test('要求直接路径时按相邻点核线，普通定位不强行连线，重复标签不猜端点',()=>{
  const graph={type:'relations',id:'links',rect:[200,165,800,320],alt:'A connects to C via B, not directly.',
    vertices:[{id:'x',label:'A',at:[90,157]},{id:'y',label:'B',at:[285,69]},{id:'z',label:'C',at:[480,157]}],
    edges:[['y','x'],['y','z']]}
  const d=doc({kind:'spread',title:'A bridge',parts:[title,graph]})
  const check=(task,...anchors)=>codes(d,{of:'links',task,anchors})
  assert.deepEqual(check('path','A','B','C'),[])
  assert.deepEqual(check('relation','A','C'),[])
  assert.deepEqual(check('path','A','C'),['figure-path'])
  assert.deepEqual(check('path','A','C1'),['figure-anchor'])
  const closing={page:1,kind:'return',question:'A bridge',evidence:['A','B','C']}
  assert.ok(!critique(d,[],{...base,closing}).findings.some(f=>f.code==='closing-anchor'))
  graph.vertices.push({id:'xx',label:'A',at:[690,157]})
  assert.deepEqual(check('path','A','B'),['figure-path'])
})

test('可选声明严格校验且不把试排要求加到旧版记录',()=>{
  const d=plot(xy)
  for(const bad of [{task:'toString'},{of:'../external'},{by:'Batch'},{page:2},{anchors:['x','x']},{anchors:['a','b','c']},{anchors:['a','']},{ignore:true}])
    assert.throws(()=>critique(d,[],spec({...trend,...bad})),/方向稿/)
  assert.throws(()=>critique(d,[],spec({...compare('A','B'),by:'group'})),/方向稿/)
  assert.throws(()=>critique(d,[],{...base,figures:null}),/方向稿/)
})
