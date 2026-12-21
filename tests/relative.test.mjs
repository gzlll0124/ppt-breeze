import test from 'node:test'
import assert from 'node:assert/strict'
import {normalizeComparisons,comparisonProblems} from '../scripts/comparisons.mjs'
import {normalizeSlide} from '../scripts/model.mjs'
import {compileStory} from '../scripts/editor.mjs'
import {review} from '../scripts/preview.mjs'

// Fictional bus counts and waiting times. No private source material is used.
const base={from:'cell.1.1',to:'cell.2.1',target:'title',change:'down',unit:'分钟'}
const relative={...base,metric:'relative',digits:0}
const ratio={...base,metric:'ratio',unit:'辆',change:'up',digits:2}
function table(q,title,x,y,header='观测值'){
  return normalizeSlide({kind:'table',title,rows:[['站点',header],['甲',x],['乙',y]],cite:'模拟公交数据',comparisons:[q]})
}
const errors=(...args)=>comparisonProblems(table(...args)).join(' ')
const clean=(...args)=>assert.equal(errors(...args),'')
const reject=(...args)=>assert.match(errors(...args),/第 1 组比较/)

test('未指定 metric 的旧差值序列化逐字保持一致，重复规范化不会增加字段',()=>{
  const old=normalizeComparisons([base])
  assert.equal(JSON.stringify(old),'[{"from":"cell.1.1","to":"cell.2.1","target":"title","change":"down","unit":"分钟","digits":1,"prefix":"","anchor":false}]')
  assert.deepEqual(normalizeComparisons(old),old)
  assert.ok(!Object.hasOwn(normalizeComparisons([{...base,metric:undefined}])[0],'metric'))
  clean(base,'等候时间缩短 12.0 分钟','25 分钟','13 分钟')
  for(const metric of ['percentage','delta','',null,0,{}])assert.throws(()=>normalizeComparisons([{...base,metric}]),/指标/)
  for(const digits of [5,-1,.5,NaN])assert.throws(()=>normalizeComparisons([{...ratio,digits}]),/小数/)
})

test('相对变化核对原始单位、百分数、方向和提示词',()=>{
  clean(relative,'约 48%','25 分钟','13 分钟')
  clean({...relative,prefix:'约'},'等候时间下降约 48％',25,13,'时长（分钟）')
  clean({...relative,prefix:'缩短约'},'等候时间缩短约 48%',25,13)
  clean({...relative,change:'up'},'等候时间增加约 48%',25,37)
  clean({...relative,unit:'个百分点'},'占比下降 48%','25%','13％')
  for(const title of ['下降约 148%','下降 0.48%','下降 48 个百分点','下降 48%个百分点','下降 –48%','下降 −48%','下降 48','下降到 48%','下降 48‰','降幅 48.0%'])reject(relative,title,25,13)
  for(const title of ['上升约 48%','提高了约 48%','增长约为 48%','增加了大约 48%','增幅为 48%','等候时间延长 48%'])
    assert.match(errors(relative,title,25,13),/方向/)
  reject({...relative,prefix:'约'},'下降 48%',25,13)
  reject({...relative,prefix:'1'},'下降 148%',25,13)
  reject({...relative,change:'up'},'等候时间增加 48%',25,13)
})

test('倍数表示终值除以起点，不接受重叠数字、倍数一词或增量写法',()=>{
  clean(ratio,'1.89 倍','100 辆','189 辆')
  clean({...ratio,prefix:'为原来的'},'到站车辆为原来的 1.89 倍','1,000','1,890','车流量（辆）')
  clean(ratio,'到站车辆增至原来的 1.89 倍',100,189)
  clean({...ratio,change:'down'},'降至原来的 0.52 倍',25,13)
  for(const title of ['11.89 倍','0.1.89 倍','1.89 倍数','1.89 倍/10 倍','1.89 倍%','1.89%','增长了 1.89 倍','降至原来的 1.89 倍'])reject(ratio,title,100,189)
  reject({...ratio,change:'equal',digits:0},'10 倍',100,100)
  reject({...ratio,change:'down',digits:0},'10 倍',100,0)
  reject({...ratio,change:'down'},'1.89 倍',100,189)
})

test('起点严格为正，终值可为零，相等端点单独处理',()=>{
  for(const q of [ratio,relative]){
    for(const [x,y] of [[0,5],[-1,2],['− 3','10'],[10,-4],['','8'],['10','—'],['10','无'],['10','2 和 3']])reject(q,'1.89 倍，约 48%',x,y)
    reject({...q,from:'cell.4.1'},'1.89 倍，约 48%',25,13)
  }
  clean({...ratio,change:'down'},'为原来的 0.00 倍',25,0)
  clean(relative,'等候时间减少 100%',25,0)
  clean({...relative,change:'equal'},'相对变化为 0%',25,25)
  clean({...ratio,change:'equal'},'为原来的 1.00 倍',25,25)
  reject({...relative,change:'equal'},'增加 0%',25,25)
})

test('单位必须与原始数据及表头一致，百分比输入沿用既有单位约定',()=>{
  for(const [x,y,header] of [['25 秒','13 分钟'],['25 分钟','13 分钟/人'],['25 分钟','13 分钟','时长（秒）'],['25','13','时长（秒）'],['25%','13%'],['25','13（秒）']]){
    assert.match(errors(relative,'下降约 48%',x,y,header),/单位/)
  }
  assert.throws(()=>normalizeComparisons([{...relative,unit:'%'}]),/单位/)
  clean({...ratio,unit:'个百分点'},'比例为原来的 1.89 倍','10%','18.9%','满载率（％）')
  reject({...ratio,unit:'辆'},'1.89 倍','100 台','189 辆')
  reject(ratio,'1.89 倍','≤100 辆','189 辆')
  reject(ratio,'1.89 倍','100 辆','±189 辆')
})

test('仅对最终计算结果四舍五入，避免舍入为相等、零或虚假的全部下降',()=>{
  clean(ratio,'为原来的 1.01 倍','1,000','1,005')
  clean(ratio,'为原来的 2.68 倍',200,535)
  clean({...relative,digits:2},'等候时间下降 2.68%','40.000','38.930')
  clean({...relative,digits:2,change:'up'},'等候时间增长 2.68%','40.000','41.070')
  reject(ratio,'2.67 倍',200,535)
  for(const [q,title,x,y] of [[ratio,'1.00 倍',1000,1001],[{...ratio,change:'down'},'0.00 倍',1000,1],
    [relative,'减少 0%',1000,999],[relative,'减少 100%',1000,1]]){
    assert.match(errors(q,title,x,y),/四舍五入/)
  }
})

test('图表用已显示的小数位，支持区间锚点和绑定独立文字标注',()=>{
  const q={...relative,unit:'个百分点',from:'point.0',to:'point.1',anchor:true}
  const slide=normalizeSlide({kind:'chart',title:'准点率下降 48%',comparisons:[q],
    chart:{type:'interval',title:'模拟准点率',categories:['甲','乙'],values:[25.04,12.96],digits:1,unit:'%',min:0,max:30,band:[24,26],highlights:[0,1]}})
  assert.deepEqual(comparisonProblems(slide),[])
  assert.match(comparisonProblems({...slide,chart:{...slide.chart,highlights:[0]}}).join(' '),/同时标出/)
  assert.match(comparisonProblems({...slide,chart:{...slide.chart,unit:'辆'}}).join(' '),/单位/)
  const parts=[{text:'上午 100 辆'},{text:'下午 189 辆'}]
  const example={body:'与上午相比，下午为 1.89 倍',parts,comparisons:[{...ratio,from:'part.0',to:'part.1',target:'body'}]}
  assert.deepEqual(comparisonProblems(example),[])
  assert.match(comparisonProblems({...example,parts:parts.slice(0,1)}).join(' '),/移除/)
})

test('compose、复查和再编辑按同一组比较项查出变动后的错误',()=>{
  const page={kind:'table',claim:'到站车辆为原来的 1.89 倍',context:'到站车辆增加约 89%',source:{label:'模拟公交数据'},
    evidence:{rows:[['站点','车流量（辆）'],['甲','100'],['乙','189']],
      comparisons:[ratio,{...ratio,target:'body',metric:'relative',digits:0,prefix:'约'}]}}
  const d=compileStory({pages:[page]})
  assert.deepEqual(review(d).issues,[])
  d.slides[0].rows[2][1]='180'
  const issues=review(d).issues.join(' ')
  assert.match(issues,/1\.80倍/)
  assert.match(issues,/80%/)
  assert.throws(()=>compileStory({pages:[{...page,claim:'到站车辆为原来的 1.89 倍数'}]}),/比较/)
})
