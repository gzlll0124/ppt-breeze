import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {review} from '../scripts/preview.mjs'
import {critique} from '../scripts/quality.mjs'
const essay=(body,more={})=>({kind:'essay',title:'Performance on the test set',body,notes:'Use the same group.',...more})
function flagged(code,...slides){
  const doc={language:'en',slides}
  const result=review(doc)
  const chosen=result.pageFindings.filter(v=>v.code===code)
  const complete=critique(doc).findings.filter(v=>v.code===code)
  assert.deepEqual(chosen.map(v=>v.evidence),complete.map(v=>v.evidence))
  assert.deepEqual(result.issues,[])
  assert.ok(chosen.every(f=>f.priority==='P3'))
  return chosen
}
test('跨页对照括号末位和正负误差，整套只提醒一次，不混入来源和讲稿',()=>{
  const first=essay('The probability was 0.015 ± 0.002.')
  const next={kind:'table',title:'Precision across trials',rows:[['Group','Estimate'],['Reference','0.973(4)'],['New','0.997(2)']],notes:'Read the estimates.',cite:'Table'}
  const key='uncertainty-style'
  const hits=flagged(key,first,next,essay('The value is 0.891(7).'))
  assert.equal(hits.length,1)
  assert.deepEqual(hits[0].pages,[1,2,3])
  assert.match(hits[0].evidence,/0\.015 ± 0\.002.*0\.973\(4\)/)
  assert.equal(flagged(key,essay('两个读数为0.73(5)和0.76 ± 0.02。')).length,1)
  assert.equal(flagged(key,first,essay('The standard deviation was 0.02.',{cite:'Journal 1.2(3)',notes:'A value of 1.8(2).'})).length,0)
  assert.equal(flagged(key,next,essay('A rate of 0.47(2).')).length,0)
})
test('额外筛选组须说明保留样本如何变化，已有说明就不提醒，也不强求一个比例',()=>{
  const txt='Rates rose from 0.74 to 0.79. Extra filtering gave 0.87.'
  const key='selection-basis'
  assert.equal(flagged(key,essay(txt,{notes:'This filter kept fewer trials.'})).length,1)
  assert.equal(flagged(key,essay(txt+' Fewer trials passed.')).length,0)
  assert.equal(flagged(key,essay('With extra postselection, 0.802 ± 0.008 became 0.87 ± 0.02.')).length,1)
  assert.equal(flagged(key,essay('Extra postselection gave 0.87 ± 0.02 for these trials.')).length,0)
  assert.equal(flagged(key,essay('Additional filtering of the signal at 1.0, 1.3 and 1.6 MHz.')).length,0)
  assert.equal(flagged(key,essay('Rates rose from 0.74 to 0.79.')).length,0)
  assert.equal(flagged(key,essay('两组命中率为 54% 和 60%，额外筛选后达 73%。')).length,1)
  assert.equal(flagged(key,essay('两组命中率为 54% 和 60%，额外筛选后达 73%，覆盖率减少。')).length,0)
})
test('颜色外还有线型或点形时检查第二层图例，已标明就不重复提醒',()=>{
  const jpg=readFileSync(new URL('fixtures/low-rank.jpg',import.meta.url)).toString('base64')
  const sheet=(alt,more=[])=>({kind:'spread',title:'Comparing the two methods',notes:'Read the chart.',parts:[
    {type:'title',rect:[60,50,1120,70]},
    {type:'image',id:'x',rect:[90,180,450,375],alt,media:{src:'data:image/jpeg;base64,'+jpg}},...more]})
  const line=(symbol,y,text)=>({type:'legend',symbol,text,rect:[695,y,450,82],of:'x',color:'3F586A'})
  const key='figure-encoding',source='The source uses both solid and dashed curves.'
  const a=line('line',210,'Method A'),b=line('dash',352,'Method B')
  assert.equal(flagged(key,sheet(source,[a])).length,1)
  assert.equal(flagged(key,sheet(source,[a,b])).length,0)
  assert.equal(flagged(key,sheet('Results in two groups',[a])).length,0)
  assert.equal(flagged(key,sheet('圆点与方块指两组读数。',[line('ring',230,'control')])).length,1)
  assert.equal(flagged(key,sheet('圆点与方块指两组读数。',[line('ring',230,'control'),line('square',322,'test')])).length,0)
})
