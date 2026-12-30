import test from 'node:test'
import assert from 'node:assert/strict'
import {layerPass,requireLayers} from '../scripts/layers.mjs'
import {compileStory} from '../scripts/editor.mjs'
import {critique,polish} from '../scripts/quality.mjs'
import {review} from '../scripts/preview.mjs'

const readings=[['Model','Standard','CoT'],['LaMDA 137B','6.5%','14.3%'],['PaLM 540B','17.9%','56.9%']]
const table=rows=>({kind:'table',title:'Results by Model',rows,cite:'Table 2'})
const source=table(readings)
const end=body=>({kind:'closing',title:'Large Model Gains',body})
const only=report=>report.findings.filter(f=>f.code==='condition-scope')
const hints=(...slides)=>only(layerPass({slides}))
const pair='6.5% → 14.3%'

test('两组同任务的读数各指回自己的模型，不拼接不同模型的端点',()=>{
  const [a,b]=hints(source,end(pair+' · 17.9% → 56.9%'))
  assert.match(a.text,/6\.5%.*14\.3%.*第 1 页.*LaMDA 137B/u)
  assert.match(b.text,/17\.9%.*56\.9%.*第 1 页.*PaLM 540B/u)
  assert.deepEqual([a.page,a.field,a.priority,a.block],[2,'body','P2',false])
  assert.deepEqual(hints(source,end('6.5% → 56.9%')),[])
  assert.deepEqual(hints(source,end('LaMDA 137B '+pair+' · PaLM 540B 17.9% → 56.9%')),[])
})

test('末页表头或正文可回扣读数，正文、表头、图注及图中标注任一处可见即可',()=>{
  const row=heading=>table([['Task',heading],['GSM8K',pair]])
  assert.equal(hints(source,row('Large model gains'))[0].field,'rows.1.1')
  assert.deepEqual(hints(source,row('LaMDA 137B gains')),[])
  const grid=table([['Large model gains','Before','After'],['GSM8K','6.5%','14.3%']])
  assert.match(hints(source,grid)[0].field,/rows\.1\.1.*rows\.1\.2/u)
  for(const label of [{body:'LaMDA 137B'},{take:'LaMDA-137B'},{detail:'LaMDA at 137B'},
    {labels:['LaMDA (137B)','Other models']},{parts:[{type:'text',text:'LaMDA 137B'}]},
    {parts:[{type:'image',labels:[{text:'LaMDA 137B'}]}]},{chart:{title:'LaMDA 137B'}}]){
    assert.deepEqual(hints(source,{...grid,...label}),[],JSON.stringify(label))
  }
  assert.equal(hints(source,{...grid,body:'LaMDA 1370B',notes:'LaMDA 137B',alt:'LaMDA 137B'})[0].page,2)
})

test('交换行列时先对齐两端的标签，不把不同模型两行的单点读数串起来',()=>{
  const rotated=heading=>table([['Prompt',heading],['Standard','6.5%'],['CoT','14.3%']])
  const [f]=hints(source,rotated('Large model gains'))
  assert.equal(f.field,'rows.1.1 / rows.2.1')
  assert.match(f.text,/LaMDA 137B/u)
  assert.deepEqual(hints(source,rotated('LaMDA 137B gains')),[])
  assert.deepEqual(hints(source,table([['Model','Scores'],['One 7B','6.5%'],['Two 9B','14.3%']])),[])
})

test('无单位小数和百分数仅作 P3，故事稿与工作稿同判，讲稿和元数据不替代屏幕上的对象',()=>{
  const story={language:'en',pages:[
    {kind:'table',claim:source.title,source:{label:'Table 2'},narration:'Two experiments.',
      evidence:{rows:[readings[0],['Small 8B','3.2','1.6'],['LaMDA 137B','6.5','14.3']]}},
    {kind:'closing',claim:'Large-Scale CoT Lifts GSM8K From 6.5% to 14.3%',context:'Scale matters.',
      narration:'LaMDA 137B',reasoning:'LaMDA 137B',source:{url:'https://example.org/LaMDA-137B'}}]}
  const d=compileStory(story),before=structuredClone(d)
  const [f]=only(layerPass(story))
  assert.deepEqual([f.page,f.priority,f.field,f.block],[2,'P3','title',false])
  assert.deepEqual(only(requireLayers(d)),[f])
  const [issue]=only(critique(d))
  assert.equal(issue.track,'logic')
  assert.equal(issue.priority,'P3')
  assert.ok(!issue.auto)
  const audit=review(d)
  assert.ok(audit.warnings.some(t=>t.includes('LaMDA 137B')))
  assert.ok(!audit.issues.some(t=>t.includes('LaMDA 137B')))
  assert.equal(polish(d).doc.slides[1].title,d.slides[1].title)
  assert.deepEqual(d,before)
  story.pages[1].show='LaMDA 137B'
  assert.deepEqual(only(layerPass(story)),[])
})

test('同一对象的不同筛选条件可改变判断，只提示遗漏的条件',()=>{
  const filtered=table([['设备','筛选条件','前（ms）','后（ms）'],['东区','工作日','25','13'],['东区','周末','30','27']])
  const f=hints(filtered,end('东区等待时间从 25 ms 降至 13 ms'))[0]
  assert.match(f.text,/工作日/u)
  assert.doesNotMatch(f.text,/东区/u)
  assert.deepEqual(hints(filtered,end('东区工作日从 25 ms 降至 13 ms')),[])
  assert.deepEqual(hints(filtered,end('东区从 25 s 降至 13 s')),[])
  const [defense]=layerPass({slides:[end('按公式计算，仅适用于本例。')]}).findings
  assert.ok(defense.block)
  assert.match(defense.fix,/保留.*筛选条件.*反例/u)
})

test('原文中明确成对的模型读数、分组解说和系列标签可回查，隐藏图点不作为声明',()=>{
  const body='Orchid 7B 从 6.5％ 升至 14.3％。Cedar 9B 从 17.9％ 升至 56.9％。'
  const prose={kind:'essay',title:'Scores',body}
  assert.match(hints(prose,end(pair))[0].text,/Orchid 7B/u)
  const grouped={kind:'essay',title:'不同人群',readouts:[['初次到访',pair],['再次到访','17.9% → 56.9%']]}
  assert.match(hints(grouped,end(pair))[0].text,/初次到访/u)
  const chart={kind:'chart',title:'Groups',chart:{type:'line',title:'Rate (%)',unit:'%',digits:1,
    categories:['Start','End'],series:[
      {name:'East',values:[6.5,14.3],labelsAt:[0,1]},
      {name:'West',values:[17.9,56.9],labelsAt:[0,1]}]}}
  assert.match(hints(chart,end(pair))[0].text,/East/u)
  chart.chart.series[0].labelsAt=[1]
  assert.deepEqual(hints(chart,end(pair)),[])
})

test('非相邻数列只按显式比较绑定，不猜测整行中哪个值是端点',()=>{
  const page={...table([['Group','Baseline','n','Test'],['North','25','115','13'],['South','20','130','8']]),
    title:'Latency Fell by 12 ms'}
  assert.deepEqual(hints(page,end('25 ms → 13 ms')),[])
  page.comparisons=[1,2].map(i=>({from:'cell.'+i+'.1',to:'cell.'+i+'.3',change:'down',target:'title',unit:'ms',digits:0}))
  const result=requireLayers({slides:[page,end('25 ms → 13 ms')]})
  assert.match(only(result)[0].text,/North/u)
})

test('孤立读数、部分数字相同、反向、不同单位和有歧义的来源保持安静',()=>{
  for(const text of ['6.5%','14.3%','6.5% and 14.3%','6.5% → 14.31%','16.5% → 14.3%','14.3% → 6.5%',
    '−6.5% → 14.3%','6.5 ms → 14.3 ms','6.5% → 14.3%/day','6.5% → 14.3% ± 0.3%','56.51%']){
    assert.deepEqual(hints(source,end(text)),[],text)
  }
  assert.deepEqual(hints(table(readings.slice(0,2)),end(pair)),[])
  assert.deepEqual(hints(table([...readings,['Third 7B','6.5%','14.3%']]),end(pair)),[])
  assert.deepEqual(hints(source,{...end('Summary'),notes:pair,alt:pair}),[])
  assert.deepEqual(hints({...end('Results'),notes:'Model A '+pair+'; Model B 17.9% → 56.9%'},end(pair)),[])
})
