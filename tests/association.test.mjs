import test from 'node:test'
import assert from 'node:assert/strict'
import {inPageReview} from '../scripts/in-page-review.mjs'
import {critique,polish} from '../scripts/quality.mjs'
import {normalize} from '../scripts/model.mjs'

const picture=x=>({type:'picture',x,y:150,w:340,h:220})
const label=(x,raw,extra={})=>({type:'text',name:'Annotation',role:'number',raw,lines:[raw],
  x,y:410,w:340,h:40,fs:30,align:'left',...extra})
const left=picture(50),right=picture(450),a=label(50,'2.75'),b=label(450,'1.62')
const flags=report=>report.findings.filter(f=>f.code==='figure-readings')
function count(nodes,kind='spread'){
  const hits=inPageReview({slides:[{kind}]},[{nodes}],'FFFFFF')
  return hits.filter(f=>f.code==='figure-readings').length
}

test('按排版后的图边和数字字面比较，同一排只提醒一次',()=>{
  assert.equal(count([left,right,a,b]),1)
  assert.equal(count([left,right,picture(850),a,b,label(850,'1.90')]),1)
  assert.equal(count([left,right,{...a,align:'right'},{...b,align:'right'}]),1)
  assert.equal(count([left,right,{...a,align:'center'},b]),1)
  assert.equal(count([left,right,{...a,align:'center'},{...b,align:'center'}]),0)
  // Tight boxes placed on each picture's centre already read as centred.
  assert.equal(count([left,right,{...a,x:189,w:64},{...b,x:589,w:64}]),0)
  // Conversely centring inside a narrow box at the edge still leaves a bias.
  assert.equal(count([left,right,{...a,w:80,align:'center'},{...b,w:80,align:'center'}]),1)
})

test('只认同单位的短读数，略过标签、年份、整句、换行和大段文字',()=>{
  for(const [one,two] of [['−3%','+4％'],['12 ms','9 ms'],['7 倍','5 倍']])
    assert.equal(count([left,right,label(50,one),label(450,two)]),1)
  for(const [one,two] of [['2015','2024'],['12 ms','7 s'],['3D','4D'],['12 组','7 组'],
    ['2.7% 误差','1.8% 误差'],['3 ms faster','4 ms faster'],['0.34567890123','0.23456789012']])
    assert.equal(count([left,right,label(50,one),label(450,two)]),0,one)
  for(const change of [{name:'Page number'},{lines:['2','.75']},{fill:'FFFFFF'},{name:'Source'}])
    assert.equal(count([left,right,{...a,...change},b]),0)
})

test('保留行名、标注组、表格、引线及刻意留出的分区',()=>{
  for(const extra of [
    [label(850,'平均时间',{role:'text'})],
    [label(50,'低温组',{role:'text',y:467}),label(450,'常温组',{role:'text',y:467})],
    [label(50,'低温组',{role:'text',y:372,h:28})],
    [label(50,'1.73',{y:475}),label(450,'2.52',{y:475})],
    [{type:'table',x:40,y:470,w:750,h:140}],
    [{type:'rule',x:44,x2:798,y:394,y2:394}],
    [{type:'rule',x:420,x2:420,y:146,y2:464}],
    [{type:'rule',x:54,x2:120,y:412,y2:312,arrow:true}]
  ])assert.equal(count([left,right,a,b,...extra]),0)
  assert.equal(count([left,right,{...a,y:373},{...b,y:373}]),0)
})

test('单图、非同排、远距、局部图和已就地标注的图不推断归属',()=>{
  for(const nodes of [[left,a,b],[left,right,a],[left,right,a,{...b,y:450}],
    [left,right,{...a,y:540},{...b,y:540}],[left,{...right,zoom:true},a,b],
    [left,{...right,labels:[{}]},a,b],[left,{...right,marks:[{}]},a,b],
    [left,{...right,y:100},a,b],[left,{...right,w:180},a,b],
    [left,picture(850),a,label(850,'2.90')],[left,right,{...a,x:370,w:90},b]])
    assert.equal(count(nodes),0)
  for(const kind of ['cover','closing'])assert.equal(count([left,right,a,b],kind),0)
})

test('同一对图已有明显的图框错位时，避免重复要求调整读数',()=>{
  const nodes=[left,{...right,y:190,h:180,w:278},a,b]
  const reports=inPageReview({slides:[{kind:'spread'}]},[{nodes}],'FFFFFF')
  assert.deepEqual(reports.map(f=>f.code),['peer-image'])
})

test('共有说明在另一幅图下时仍复核，P3 不会移动对象或改变原稿',()=>{
  const src='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAFklEQVQImWMQkTdgEJE3aAATIvIG/wEW0wOMpiWmZwAAAABJRU5ErkJggg=='
  const parts=[{type:'title',rect:[60,40,1160,80],size:45},
    ...[35,445,855].map(x=>({type:'image',rect:[x,140,390,310],media:{src},alt:'样本'})),
    {type:'text',rect:[75,495,310,40],text:'平均时间',size:24,role:'subhead'},
    {type:'text',rect:[75,540,310,40],text:'单位为毫秒',size:22},
    ...[485,895].map((x,i)=>({type:'text',rect:[x,495,310,90],text:i?'8.35':'9.51',role:'number',size:34}))]
  const doc={paper:'white',slides:[{kind:'spread',title:'两组耗时不同',notes:'对照两组平均时间。',parts}]}
  const original=structuredClone(doc),report=critique(doc)
  assert.ok(!report.findings.some(f=>f.priority==='P0'))
  assert.deepEqual(flags(report).map(f=>[f.page,f.track,f.priority,!!f.auto]),[[1,'art','P3',false]])
  assert.match(flags(report)[0].fix,/各自.*中心/u)
  assert.deepEqual(polish(doc).doc,normalize(original))
  assert.deepEqual(doc,original)
  for(const part of parts.filter(p=>p.role==='number'))part.align='center'
  assert.deepEqual(flags(critique(doc)),[])
})
