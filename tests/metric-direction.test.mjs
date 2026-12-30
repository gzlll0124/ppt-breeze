import test from 'node:test'
import assert from 'node:assert/strict'
import {review} from '../scripts/preview.mjs'
import {critique,polish} from '../scripts/quality.mjs'
import {normalize} from '../scripts/model.mjs'
const table=(rows,opts={})=>({language:'en',slides:[{kind:'table',title:'Comparing the alternatives',
  rows,emphasisRow:1,cite:'Synthetic table',notes:'Compare results on the same test.',...opts}]})
const hits=(rows,opts)=>review(table(rows,opts)).pageFindings.filter(f=>f.code==='metric-emphasis')
test('多行多指标核对同一强调行。方向相反的两个指标均退化时只报一次，绝不重排数据',()=>{
  const rows=[['Method','Error (%)','Accuracy (%)'],['New','7','84'],['Baseline','3','90'],['Earlier','8','81']]
  const d=table(rows),result=hits(rows)
  assert.equal(result.length,1)
  assert.match(result[0].evidence,/Error.*7.*3.*Accuracy.*84.*90/)
  assert.equal(result[0].priority,'P3')
  assert.equal(critique(d).findings.filter(f=>f.code==='metric-emphasis').length,1)
  assert.deepEqual(polish(d).doc,normalize(d))
  assert.equal(hits(rows,{emphasisRow:2}).length,0)
  assert.equal(hits([['模型','大小','准确率'],['甲','2B','77％'],['乙','1B','79%'],['丙','3B','85%']]).length,1)
  assert.equal(hits([['Method','WER ↓'],['A','5'],['B','4'],['C','3']]).length,1)
})
test('多个参照未指定主次，只有整表方向一致时才提醒',()=>{
  const r=[['Protocol','Latency'],['Variant','7'],['Control','5'],['Reference','4'],['Other','3']]
  assert.equal(hits(r).length,1)
  assert.equal(hits([...r,['Earlier','8']]).length,0)
  assert.equal(hits([r[0],r[1],['Control','8'],r[3],r[4]]).length,0)
})
test('方法横排时只比较同一行和同一评测，支持基准列前后交换',()=>{
  const rows=[['Model','Dataset A · standard','Dataset A · method'],
    ['Small','2.6','0.4'],['Medium','3.2','1.6'],['Large','6.5','14.3'],['Tiny','2.2','0.5'],['XL','15.6','46.9']]
  const opts={body:'The smallest model loses accuracy.'}
  const [hit]=hits(rows,opts)
  assert.match(hit.evidence,/Small.*2\.6.*0\.4/)
  assert.equal(hits(rows,{...opts,emphasisRow:3}).length,0)
  assert.equal(hits(rows).length,0)
  assert.equal(hits(rows.map(([x,a,b])=>[x,b,a]),opts).length,1)
  assert.equal(hits([['Model','Dataset A · standard','Dataset B · method'],...rows.slice(1)],opts).length,0)
  assert.equal(hits([['模型','基线','改版'],['小','12ms','25ms'],['大','18ms','17ms']],{title:'两种模型的延迟'}).length,1)
  assert.equal(hits([['Model','Size','Accuracy · baseline','Accuracy · update'],...rows.slice(1).map(([n,a,b])=>[n,'4',a,b])]).length,1)
})
test('单行多组对读时要看所有指标，不用标题盖掉局部条件',()=>{
  const names=['Test','Accuracy · Baseline','Accuracy · New','Latency · Baseline','Latency · New']
  const hold=['Control','93','90','4','5']
  const line=vals=>hits([names,['Current',...vals],hold])
  assert.equal(line(['90','90','7','9']).length,1)
  assert.equal(line(['90','89','7','6']).length,0)
  assert.equal(line(['90','89','7','8']).length,1)
  const metric=[['Metric','Baseline','Method'],['Error (%)','5','2'],['Accuracy (%)','90','80']]
  assert.equal(hits(metric,{title:'Accuracy Improves'}).length,0)
  assert.equal(hits(metric,{emphasisRow:2}).length,1)
  for(const scope of ['Error reduction','Error ↑']){
    const cols=['Test',scope+' · Baseline',scope+' · Update']
    assert.equal(hits([cols,['Main','10','20'],['Test','6','8']],{title:'Classification Error'}).length,0)
  }
})

test('不猜测未知量、变化量或不完整的量纲，不把取舍和同色列当成单行误标',()=>{
  for(const rows of [
    [['Group','Latency','Accuracy'],['B','6','81'],['A','5','79'],['C','4','80']],
    [['Group','Error'],['B','6%'],['A','5'],['C','4%']],
    [['Group','Latency'],['B','8ms'],['A','6ms'],['C','5s']],
    [['Group','Accuracy'],['B','7'],['A','7'],['C','7']],
    [['Group','Accuracy'],['B','7'],['A','6'],['C','8']],
    [['Group','Accuracy'],['B','7'],['A','—'],['C','8']],
    [['Group','Error reduction'],['B','22'],['A','10'],['C','9']],
    [['Group','Score'],['B','6'],['A','7'],['C','9']],
    [['Group','Error ↑'],['B','10'],['A','9'],['C','8']]
  ])assert.deepEqual(hits(rows),[],JSON.stringify(rows))
  const rows=[['Method','Error (%)'],['B','10'],['A','7'],['C','8']]
  assert.deepEqual(hits(rows,{emphasisRow:undefined,emphasisColumn:1}),[])
  assert.deepEqual(hits(rows,{emphasisRow:1,emphasisColumn:1}),[])
  assert.deepEqual(hits(rows,{emphasisRow:undefined,rowPair:['B','A']}),[])
})
