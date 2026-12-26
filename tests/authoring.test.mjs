import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import lib from '../vendor/office.cjs'
import {normalize} from '../scripts/model.mjs'
import {compileStory} from '../scripts/editor.mjs'
import {fromText} from '../scripts/draft.mjs'
import {layerPass} from '../scripts/layers.mjs'
import {critique} from '../scripts/quality.mjs'
import {plans} from '../scripts/layout.mjs'
import {contrast,colors} from '../scripts/colors.mjs'
import {normalizeEmphasis} from '../scripts/emphasis.mjs'
import {previewDocument,review} from '../scripts/preview.mjs'
import {makePptx} from '../scripts/office.mjs'
import {verify} from '../scripts/verify.mjs'
const {JSZip,PptxGenJS}=lib
const story=()=>JSON.parse(readFileSync(new URL('./fixtures/cache.story.json',import.meta.url)))
const deck=(...slides)=>({theme:'study',slides})
const body=(text='三组同口径')=>({kind:'essay',title:'试验',body:text,notes:'原始说明'})
const role=(text,role='number',target='body')=>({text,role,target})
const writer=(doc)=>makePptx(doc,PptxGenJS,JSZip)
async function damaged(doc,edit,rx){
  const z=await JSZip.loadAsync(await writer(doc))
  const f='ppt/slides/slide1.xml',base=await z.file(f).async('string'),after=edit(base)
  assert.notEqual(after,base)
  z.file(f,after)
  await assert.rejects(verify(await z.generateAsync({type:'uint8array'}),doc,JSZip),rx)
}
test('完整模拟案例从草稿到讲稿、手绘、图表和工作簿都能往返',async()=>{
  const raw=story(),d=compileStory(raw)
  assert.deepEqual(layerPass(raw),{pages:2,findings:[]})
  assert.equal(d.typography,'folio')
  assert.deepEqual(review(d).issues,[])
  assert.deepEqual(normalize(d),d)
  assert.match(previewDocument(d),/读缓存/)
  const bytes=await writer(d),stats=await verify(bytes,d,JSZip)
  assert.equal(stats.notes,2);assert.equal(stats.workbooks,1);assert.ok(stats.drawings>7)
  const xml=await (await JSZip.loadAsync(bytes)).file('ppt/slides/slide1.xml').async('string')
  assert.match(xml,/<a:custGeom>/);assert.match(xml,/<a:t>写缓存<\/a:t>/);assert.match(xml,/<p:grpSp>/)
})
test('相同的文字再现时按字段与序号命中，只修改正确片段',async()=>{
  const s=body('第一批 19%，下一批 19%。')
  assert.throws(()=>normalizeEmphasis(s,[role('19%')]),/多次/)
  s.emphasis=[{...role('19%'),occurrence:2},role('第一批','bold')]
  const d=deck(s)
  const runs=plans(d).pages[0].nodes.filter(v=>v.runs).flatMap(v=>v.runs.flat())
  assert.equal(runs.filter(v=>v.role==='number').length,1)
  assert.equal(runs.at(-2).text,'19%')
  await verify(await writer(d),d,JSZip)
  s.body='下一批 19%。'
  assert.throws(()=>normalize(d),/失效/)
})
test('拒绝截断符号、科学记数、百分号、小数及原文重叠',()=>{
  for(const [src,sel] of [['减少 1.14 倍','1.1'],['变化 −4.3%','4.3%'],['值为 5e-6','5'],['误差 24 %','24'],['约 1,200 人','1,2']])
    assert.throws(()=>normalizeEmphasis(body(src),[role(sel)]),/完整/)
  const s=body('第 1 批')
  assert.throws(()=>normalizeEmphasis(s,[role('第 1','bold'),role('1')]),/叠加/)
  assert.throws(()=>normalizeEmphasis(s,[role('第 1','bold','part.1')]),/找不到/)
  assert.throws(()=>normalizeEmphasis(s,[role('第')]),/数字/)
})
test('分项标题中的空格、空小结、同名文字不产生跨对象错位',async()=>{
  const s={...body('评审： 10 人\n访谈： 20 人'),kind:'ledger',emphasis:[role('10','number','item.0.1')]}
  const u={kind:'compare',title:'读数',compare:[['甲','x','条件一',''],['乙','z','条件二','40']],emphasis:[role('40','number','compare.1.3')]}
  for(const slide of [s,u])await verify(await writer(deck(slide)),deck(slide),JSZip)
})
test('黑白讲义和深底选区使用可读字色',()=>{
  const t=colors({theme:'mono',color:'EF0000',palette:{number:'A12819'}})
  for(const k of ['ink','number','accent','table','faint','highlight'])assert.match(t[k],/^([a-fA-F0-9]{2})\1\1$/)
  const s={kind:'spread',title:'试验',parts:[{type:'title',rect:[40,20,600,70]},
    {type:'text',rect:[80,240,420,80],tone:'paper',fill:'accent',text:'变化 48%'}],emphasis:[role('48%','number','part.1')]}
  const v=plans(deck(s)).pages[0].nodes.find(q=>q.runs)
  assert.ok(contrast(v.runs.flat().find(k=>k.role).color,v.fill)>=4.5)
  assert.ok(critique(deck(s)).findings.some(f=>f.code==='emphasis-contrast'))
})
test('作者预检检查可见字段，不从讲稿、替代文字和链接推断结论',async()=>{
  const raw=story(),phrase='按公式计算，仅适用于本例'
  raw.pages[0].reasoning=phrase;raw.pages[0].evidence.parts[2].alt=phrase
  assert.equal(layerPass(raw).findings.length,0)
  const s=body('只描述结果。')
  s.notes='图中将系数并入 B。无法单独归因于配置。'
  assert.equal(layerPass(deck(s)).findings.length,0)
  s.body=phrase
  assert.throws(()=>previewDocument(deck(s)),/推导/)
  await assert.rejects(writer(deck(s)),/推导/)
  assert.equal(s.body,phrase)
  for(const prop of [{title:'这无法单独归因于缓存'}, {rows:[['正文'],[phrase]]},{chart:{bandLabel:'波动幅度为作者报告的近似值'}},{parts:[{text:'图中将 α/r 并入 B'}]},{cite:'文献一\n文献二'}])
    assert.ok(layerPass(deck(prop)).findings.some(f=>f.block))
})
test('不能用全组极差解释两个端点，次要提示不自动删改正文',()=>{
  const s={...body(),title:'宽度从 8 增到 64',metric:'0.5',metricLabel:'五组最大差距'}
  assert.ok(layerPass(deck(s)).findings.some(f=>f.block&&f.code==='scope'))
  const v=body('这个数字可能大约是 17。')
  assert.ok(layerPass(deck(v)).findings.some(f=>!f.block&&f.code==='hedge'))
  assert.equal(v.body,'这个数字可能大约是 17。')
})
test('短出处只有一行，过长的出处不能偷偷换行',()=>{
  const s=body()
  s.cite='测试'.repeat(80)
  assert.throws(()=>plans(deck(s)),/精简/)
})
test('研究新稿优先书页。既有稿件不自动换字体，其他主题可以自由选',()=>{
  assert.equal(normalize(deck(body())).typography,undefined)
  const s=story();delete s.typography
  assert.equal(compileStory(s).typography,'folio')
  assert.equal(fromText('第一段。第二段。',{theme:'study'}).doc.typography,'folio')
  for(const t of ['folio','journal','lecture'])assert.equal(compileStory({...s,typography:t}).typography,t)
  assert.throws(()=>normalize({...deck(body()),typography:'random'}),/字体搭配/)
})
test('检查英文章首的斜体以及缺失的字体和手绘标签',async()=>{
  const d={...deck({kind:'cover',title:'Design for learning',body:'An illustration'}),typography:'folio'}
  assert.match(previewDocument(d),/font-style="italic"/)
  await damaged(d,s=>s.replace(' i="1"',''),/斜体/)
  await damaged(d,s=>s.replaceAll('typeface="Georgia"','typeface="Arial"'),/字体/)
  await damaged(compileStory(story()),s=>s.replace('<a:t>查数据库','<a:t>修改数据'),/手绘/)
})
test('手绘笔迹可复现，文字被转义，非法坐标和非标准填色会被拒绝',()=>{
  const s=story()
  const sketch=s.pages[0].evidence.parts[2]
  sketch.items[0].text='A<B'
  const d=compileStory(s)
  assert.equal(previewDocument(d),previewDocument(normalize(d)))
  assert.ok(previewDocument(d).includes('A&lt;B'))
  sketch.items[0].tone='url(x)'
  assert.throws(()=>compileStory(s),/颜色/)
  sketch.items[0].tone='ink';sketch.items[0].at=[1,9]
  assert.throws(()=>compileStory(s),/超出/)
})
