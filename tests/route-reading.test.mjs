import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {compileStory} from '../scripts/editor.mjs'
import {plans} from '../scripts/layout.mjs'
import {checkFigure} from '../scripts/figure-evidence.mjs'
import {layerPass} from '../scripts/layers.mjs'
import {review} from '../scripts/preview.mjs'

const story=()=>JSON.parse(readFileSync(new URL('./fixtures/routes.story.json',import.meta.url)))
const path=(ls,anchors)=>checkFigure({page:2,of:'route',task:'path',anchors},[{type:'sketch',partId:'route',layers:ls}])
function example(text='查\n预约',keep='查预约'){
  const s=story(),p=s.pages[1],f=p.evidence.parts.find(p=>p.type==='sketch')
  Object.assign(f.items.find(k=>k.id==='look'),{text,width:202,height:120,size:23})
  p.keep=[keep]
  return s
}
test('跨行节点保留原意，keep 依然发现缺失的词句',()=>{
  const d=compileStory(example())
  const l=plans(d).pages[1].nodes.find(n=>n.type==='sketch').layers
  const a=l.find(n=>n.id==='look')
  assert.equal(a.text,'查\n预约')
  assert.equal(path(l,['查预约','放预约架']),undefined)
  assert.doesNotThrow(()=>compileStory(example('查\n预约','查\n预约')))
  assert.doesNotThrow(()=>compileStory(example('Check\navailability','Check\navailability')))
  assert.equal(path(l,['查\n预约','放预约架']),undefined)
  const en=compileStory(example('Check\navailability','Check availability'))
  assert.match(en.slides[1].parts.find(p=>p.type==='sketch').items.find(k=>k.id==='look').text,/Check\navailability/)
  assert.throws(()=>compileStory(example('Check\navailability','Check other')),/漏掉关键口径或数据/)
})
test('换行不能藏起限定套话，也不把两个独立说明拼在一起',()=>{
  const s=example('for illustrative\npurposes only')
  const issues=x=>layerPass(x).findings.filter(n=>n.code==='defense')
  assert.equal(issues(s).length,1)
  const k=s.pages[1].evidence.parts.find(p=>p.type==='sketch').items.filter(p=>p.kind==='node')
  k.forEach((n,i)=>n.text=i===0?'for illustrative':'purposes only')
  assert.equal(issues(s).length,0)
})
test('带方向的连接检查逐段比对可见节点，双向关系和手画线保留复看余地',()=>{
  const node=(id,text)=>({kind:'node',id,text})
  const ls=[node('a','Early\nexit'),node('b','Test'),node('c','Return now'),
    {kind:'link',from:'a',to:'b',arrow:true},{kind:'link',from:'b',to:'c',arrow:true}]
  assert.equal(path(ls,['Early exit','Test','Return now']),undefined)
  for(const anchors of [['Test','Early exit'],['Early exit','Return now']]){
    const r=path(ls,anchors)
    assert.equal(r.code,'figure-path')
    assert.equal(r.priority,'P1')
  }
  ls[3].arrow=false
  assert.equal(path(ls,['Test','Early exit']),undefined)
  for(const extra of [[node('d','Test')],[{kind:'stroke'}],[{kind:'arrow'}]]){
    assert.equal(path([...ls,...extra],['Return now','Test']).priority,'P3')
  }
  assert.equal(path(ls.slice(0,3),['Test','Early exit']).priority,'P3')
  assert.equal(path(ls,['Early','Test']).priority,'P3')
})
test('真实排版中保留自由笔迹的语义，不能把补画的返回路线误判为反向硬错误',()=>{
  const d=compileStory(story()),f=d.slides[1].parts.find(n=>n.type==='sketch')
  const check=()=>checkFigure({page:2,task:'path',of:'route',anchors:['Save','Pass']},plans(d).pages[1].nodes)
  f.view=[1000,280]
  f.items=[{kind:'node',id:'a',text:'Pass',at:[180,144]},{kind:'node',id:'b',text:'Save',at:[800,144]},
    {kind:'link',from:'a',to:'b'}]
  assert.equal(check().priority,'P1')
  for(const kind of ['arrow','stroke','dash']){
    f.items[3]={kind,points:[[800,95],[800,35],[180,35],[180,95]]}
    assert.equal(check().priority,'P3')
  }
})
const body=(copy,title='Early Exits')=>({kind:'spread',title,body:copy,notes:'Explain the test.',parts:[
  {type:'title',rect:[70,35,1160,85],size:42},
  {type:'body',rect:[70,150,1120,260],size:26,maxLines:5}
]})
const cues=(...slides)=>review({theme:'study',slides}).sequence.findings.filter(f=>f.code==='route-trial')
test('文稿存在显式分支才建议试图，至多提示一次，不计图数，不替专业图或首尾页做主',()=>{
  const start=body('Review the scoring rule.'),end=body('Scoring limits unnecessary work.')
  const a=body('If the score reaches 0.90, return the label. Otherwise run another block.')
  const b=body('若达到阈值，返回当前预测；否则继续计算。','提前返回')
  for(const p of [a,b]){
    const result=cues(start,p,p,end)
    assert.equal(result.length,1)
    assert.equal(result[0].page,2)
    assert.equal(result[0].priority,'P3')
    assert.equal(cues(p,start,p).length,0)
  }
  for(const title of ['An optical path','Optical paths','Pulse sequences','Quantum circuits','Timing diagrams'])
    assert.equal(cues(start,{...a,title},end).length,0)
  assert.equal(cues(start,{...b,title:'量子电路'},end).length,0)
  const withFigure=compileStory(story()).slides[1]
  assert.equal(cues(start,{...withFigure,body:b.body},end).length,0)
  assert.equal(cues(start,body('A short, direct observation.'),end).length,0)
})
