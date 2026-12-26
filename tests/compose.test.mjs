import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import lib from '../vendor/office.cjs'
import {compileStory,editorialReview} from '../scripts/editor.mjs'
import {normalize} from '../scripts/model.mjs'
import {colors,contrast} from '../scripts/colors.mjs'
import {review,previewDocument} from '../scripts/preview.mjs'
import {makePptx} from '../scripts/office.mjs'
import {verify} from '../scripts/verify.mjs'
import {authorPrompt} from '../scripts/draft.mjs'

const material=name=>fs.readFileSync(new URL('./fixtures/'+name,import.meta.url))
const input=JSON.parse(material('lora.story.json').toString())
for(const page of input.pages){
  if(!page.evidence?.imageSlot)continue
const jpg=material(['','low-rank.jpg','adapters.jpg','attention.jpg'][page.evidence.imageSlot])
let off=2
while(![192,193,194].includes(jpg[off+1])&&off<jpg.length-9)off+=2+jpg.readUInt16BE(off+2)
page.evidence.image={w:jpg.readUInt16BE(off+7),h:jpg.readUInt16BE(off+5),src:'data:image/jpeg;base64,'+jpg.toString('base64')}
}
function changed(edit){
  const data=structuredClone(input)
  edit(data.pages)
  return ()=>compileStory(data)
}
test('7 页例稿的讲稿、原生表、散点图、工作簿和手稿均能往返',async()=>{
  const data=compileStory(input)
  const result=review(data)
  assert.deepEqual(result.issues,[])
  assert.deepEqual(result.warnings,[])
  assert.match(previewDocument(data),/73\.8%/)
  const {JSZip,PptxGenJS}=lib
  const bytes=await makePptx(data,PptxGenJS,JSZip)
  const meta=await verify(bytes,data,JSZip)
  for(const [k,v] of Object.entries({slides:7,notes:7,pictures:3,workbooks:1,nativeCharts:1,nativeTables:2}))assert.equal(meta[k],v,k)
  const wrong=structuredClone(data)
  wrong.slides[5].chart.values[1]=73.6
  await assert.rejects(verify(bytes,wrong,JSZip))
})
for(const [label,edit,rx] of [
  ['不把五组极差当作两点之差',p=>{p[5].context=p[5].context.replace('0.3','0.5')},/比较/],
  ['对照方向翻转',p=>{p[3].evidence.rows[1][1]='92.0%'},/增减/],
  ['只修改端点，标题不变',p=>{p[4].evidence.parts[3].text='仅微调 V    73.7%'},/3\.3/],
  ['百分数之差必须用百分点',p=>{p[4].claim=p[4].claim.replace(' 个百分点','%')},/百分点/],
  ['参考带偏离基准',p=>{p[5].evidence.chart.band[1]=74.2},/中心/],
  ['漏标一个比较点',p=>{p[5].evidence.chart.highlights=[4]},/同时标出/],
  ['单层方格比例漂移',p=>{p[1].evidence.waffle.filled=2},/比例/],
  ['删除数据页出处',p=>{delete p[3].source},/出处/],
  ['备注里的数据不能冒充页上数字',p=>{p[2].keep.push('α\/r')},/漏掉/],
  ['不截取长数值中的短数字',p=>{p[3].keep.push('1.7%')},/漏掉/],
  ['页码不能满足关键数字要求',p=>{p[2].keep.push('3')},/漏掉/],
  ['表内混用两个单位',p=>{p[3].evidence.rows[2][2]='73.4'},/单位/],
  ['图表范围须覆盖数据',p=>{p[5].evidence.chart.min=73.5},/范围/],
  ['差值和表格错行',p=>{p[3].evidence.parts[3].rect[1]+=20},/差值条/],
  ['非法超出页面',p=>{p[4].evidence.parts[0].rect[0]=888},/超出/],
  ['图片不从外部加载',p=>{p[2].evidence.image.src='https://example.org/a.jpg'},/禁止外链/]
])test(label,()=>assert.throws(changed(edit),rx))
test('修改工作稿的两个值后，重新导出仍能发现标题滞后',()=>{
  const d=compileStory(input)
  d.slides[3].rows[1][2]='90.8%'
  assert.match(review(d).issues.join(' '),/1\.3/)
})
test('同一个例稿可换色，浅色文字在纸面上自动加深',()=>{
  for(const color of ['FFFFFF','A1D1FF','B0371A','424242']){
    const t=colors({theme:'study',color})
    assert.ok(contrast(t.accent,t.paper)>=4.5)
    assert.equal(t.neutral,'D6DADF')
    assert.equal(t.paper,'FFFFFF')
  }
})
test('横轴数值间距不等时发出提醒',()=>{
  assert.match(editorialReview([{kind:'chart',title:'示例',chart:{type:'line',categories:['1','2','4','8','64']}}]).join(''),/间距/)
})
test('主题模式不会带出已隐藏的原文',()=>{
  const source='a local draft'
  assert.ok(!authorPrompt({source,mode:'topic'}).includes(source))
  assert.ok(authorPrompt({source,mode:'material'}).includes(source))
})
test('插图只做点缀时发出编辑提醒',()=>{
  assert.match(editorialReview([{kind:'figure',title:'一组样本',image:{},alt:'填补空白'}]).join(''),/插图/)
})
test('只保留受支持的内容，预览中的文字经过转义',()=>{
  const doc=normalize({slides:[{kind:'essay',title:'<example>',body:'待确认的摘要',unused:'not meant for delivery'}]})
  const html=previewDocument(doc)
  assert.match(html,/&lt;example&gt;/)
  assert.ok(!html.includes('not meant for delivery'))
})
