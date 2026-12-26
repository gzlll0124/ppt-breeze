import test from 'node:test'
import assert from 'node:assert/strict'
import {plans,inspectPage} from '../scripts/layout.mjs'
import {critique,polish} from '../scripts/quality.mjs'
import {coverPair,compareInk} from '../scripts/ink.mjs'

const sample=(title,body,extras={})=>({theme:'study',typography:'folio',slides:[
  {kind:'cover',title,body,byline:'Field group',notes:'Open the discussion.',...extras}
]})
const note='The same instrument records two signals over a single observation window.'
function layout(d){
  const pg=plans(d).pages[0]
  assert.deepEqual(inspectPage(pg),[])
  return Object.fromEntries(pg.nodes.filter(n=>n.name).map(v=>[v.name,v]))
}
test('A short name or acronym does not trigger display inflation',()=>{
  for(const name of ['A','Radar','MAE','量子纠错','光']){
    const {Title,Subtitle,Byline}=layout(sample(name,note))
    const longer=layout(sample('One Longer Title',note))
    assert.equal(Title.fs,longer.Title.fs)
    assert.ok(Subtitle.y+Subtitle.h<Byline.y-16)
    assert.equal(Subtitle.bold,false)
  }
})
test('Full sentences get a small gap increase without moving the title or byline',()=>{
  for(const [title,body]of [['Radar',note],['量子纠错','同一块芯片上多放一些量子比特能让存储更加可靠吗？'],['Two Traces,\nOne Source',note]]){
    const opts=title.includes('\n')?{titleFocus:{text:'One Source',scale:1.07}}:{}
    const a=layout(sample(title,'A short label',opts)),b=layout(sample(title,body,opts))
    assert.deepEqual(a.Title,b.Title)
    assert.deepEqual(a.Byline,b.Byline)
    const delta=b.Subtitle.y-a.Subtitle.y
    assert.ok(delta>0&&delta<=b.Subtitle.lead*.5)
    assert.ok(b.Subtitle.y+b.Subtitle.h<a.Byline.y)
  }
  assert.equal(layout(sample('No Subtitle','')).Subtitle,undefined)
  const numeric=layout(sample('60%','The share is rising'))
  assert.equal(numeric.Title.raw,'The share is rising')
  assert.ok(numeric['Cover value'])
})
test('A hand-placed cover keeps its coordinates. Scale suggestions never apply automatically',()=>{
  const d={slides:[{kind:'spread',title:'Echo',notes:'Test the layout.',parts:[
   {type:'title',rect:[80,100,920,204],role:'display',size:124,min:120},
   {type:'text',rect:[81,334,950,117],text:note,maxLines:3,size:29,min:26,role:'text'}
  ]}]}
  const r=critique(d)
  const issue=r.findings.find(x=>x.code==='cover-scale')
  assert.equal(issue.track,'art')
  assert.equal(issue.priority,'P3')
  const changed=polish(d).doc.slides[0]
  assert.equal(changed.parts[0].size,124)
  assert.deepEqual(changed.parts[1].rect,d.slides[0].parts[1].rect)
  assert.ok(!JSON.stringify(r.metrics[0].opening).includes(note))
})
test('Credits, other columns and text over a picture are not caption pairs',()=>{
  const title={name:'Title',type:'text',role:'display',x:40,y:90,w:500,h:160}
  const copy={name:'Annotation',type:'text',role:'text',x:45,y:285,w:510,h:110,lead:40,fs:33,raw:note}
  for(const other of [{...copy,name:'Byline'},{...copy,x:650},{...copy,name:'Source'}])assert.equal(coverPair([title,other]),undefined)
  assert.equal(coverPair([title,copy,{type:'picture',x:50,y:281,w:450,h:340}]),undefined)
  assert.ok(coverPair([title,copy]))
  const check=(gap,lines,spaceBelow)=>compareInk([{opening:{gap,lines,spaceBelow,lead:40}}]).candidates.some(c=>c.code==='cover-spacing')
  assert.equal(check(25,2,175),true)
  assert.equal(check(70,2,200),true)
  assert.equal(check(70,2,20),false)
  assert.equal(check(25,1,200),false)
  assert.equal(check(90,2,200),false)
})
