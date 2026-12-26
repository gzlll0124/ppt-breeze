import {test} from 'node:test'
import assert from 'node:assert/strict'
import {critique,polish} from '../scripts/quality.mjs'
import {fingerprint,preparePolish} from '../scripts/review-files.mjs'
import {review} from '../scripts/preview.mjs'
import {readFileSync} from 'node:fs'
import {compileStory} from '../scripts/editor.mjs'
const story=JSON.parse(readFileSync(new URL('./fixtures/lora.story.json',import.meta.url)))
const rows=structuredClone(story.pages[3])
const graph=structuredClone(story.pages.find(v=>v.evidence?.chart))
const doc=()=>compileStory({...story,pages:[rows,graph]})
function drift(){
  const d=doc()
  const p=d.slides[0].parts,t=p.find(v=>v.type==='table'),b=p.find(v=>v.type==='deltas')
  b.rect[0]=t.rect[0]+t.rect[2]
  const chart=d.slides[1].chart
  chart.rowTitle='';chart.bandLabel='论文报告的典型波动 ±0.5 个百分点'
  return d
}
test('只读诊断与独立观察并列，不改变稿件',()=>{
  const d=drift(),initial=JSON.stringify(d)
  const c=critique(d,[{page:1,priority:'P1',where:'图注',evidence:'示例意见',impact:'示例影响',fix:'示例操作'}])
  assert.equal(JSON.stringify(d),initial)
  assert.equal(c.observations,1)
  assert.deepEqual(c.findings.map(v=>v.code).sort(),['band-range','gutter','human','row-title'])
})
test('只改选中页，未选页面的每个字段保持不变',async()=>{
  const d=drift()
  const p=await preparePolish(d,{pages:'1'})
  assert.equal(p.doc.slides[0].parts[3].rect[0],743)
  assert.deepEqual(p.doc.slides[1],d.slides[1])
  await assert.rejects(preparePolish(d,{pages:'3'}),/范围/)
})
test('打磨保持数据与出处，第二次运行没有重复改动',()=>{
  const d=drift(),r=polish(d)
  assert.equal(r.applied.length,3)
  assert.equal(r.after.findings.length,0)
  assert.deepEqual(r.doc.slides[1].chart.values,d.slides[1].chart.values)
  assert.deepEqual(r.doc.slides[0].rows,d.slides[0].rows)
  assert.equal(r.doc.slides[1].cite,d.slides[1].cite)
  assert.equal(polish(r.doc).applied.length,0)
  assert.equal(review(r.doc).issues.length,0)
})
test('保护关键数字，无法局部修复的错误不会被抹掉',()=>{
  const d=doc()
  d.slides[1].chart.values[4]=73.1
  assert.ok(critique(d).findings.some(f=>f.priority==='P0'))
  assert.ok(polish(d).after.findings.some(f=>f.priority==='P0'))
})
test('重复结论只归入备注，已有备注保留',()=>{
  const d={slides:[{kind:'essay',title:'结论',body:'解释',take:'结论。',notes:'原话'}]}
  assert.equal(polish(d).doc.slides[0].notes,'原话\n结论。')
})
test('标题、图表值、备注或图像改变后，旧审阅不可直接套用',()=>{
  const d=doc(),f=fingerprint(d)
  d.slides[1].notes+='补充'
  assert.notEqual(f,fingerprint(d))
})
test('同一版没有命中规则，仍保留读者提出的问题',()=>{
  const d=doc(),obs={page:2,priority:'P1',where:'标题',evidence:'看不懂',impact:'不明确',fix:'请说明'}
  const c=critique(d,[obs])
  assert.equal(c.findings.length,1)
  assert.equal(c.findings[0].source,'观众审阅')
})

import lib from '../vendor/office.cjs'
import {makePptx} from '../scripts/office.mjs'
import {verify} from '../scripts/verify.mjs'
import {readAssessment} from '../scripts/review-files.mjs'
import {comparisonProblems} from '../scripts/comparisons.mjs'
test('疑问句、强调句和数字分隔有意义，不能当作重复文案',()=>{
  for(const [title,take] of [['建议量产？','建议量产。'],['建议量产！','建议量产。'],['1 2','12'],['on site','onsite']]){
    const d={slides:[{kind:'essay',title,body:'试验完成。',take,notes:'不建议量产。'}]}
    assert.equal(polish(d).doc.slides[0].take,take)
    assert.ok(!critique(d).findings.some(f=>f.code==='echo'))
    assert.ok(!review(d).warnings.some(m=>m.includes('标题与结论重复')))
  }
})
test('完整句子被移入备注时，否定句中的片段不能代替原句',()=>{
  const item={kind:'essay',title:'建议量产',body:'试验完成。',take:'建议量产。',notes:'不建议量产。'}
  assert.equal(polish({slides:[item]}).doc.slides[0].notes,'不建议量产。\n建议量产。')
  item.notes='不建议量产。\n建议量产。'
  assert.equal(polish({slides:[item]}).doc.slides[0].notes,item.notes)
})
const prices=(x,y,unit='元',header='成本')=>({kind:'table',title:'费用增加 1.0 '+unit,rows:[['方案',header],['A',x],['B',y]],cite:'模拟',notes:'核查',
  comparisons:[{from:'cell.1.1',to:'cell.2.1',target:'title',change:'up',unit,prefix:'增加',digits:1}]})
test('单位要完整匹配，万元和元、毫秒和秒、ms 和 s 都不能混用',()=>{
  for(const entry of [prices('1万元','2元'),prices('1 毫秒','2 秒','秒'),prices('1 ms','2 s','s'),prices('1','2','元','成本（万元）')]){
    const d={slides:[entry]}
    assert.ok(review(d).issues.some(v=>v.includes('单位')))
    assert.ok(critique(d).findings.some(f=>f.priority==='P0'))
  }
  assert.deepEqual(comparisonProblems(prices('1,000 元','1,001 元')),[])
  assert.deepEqual(comparisonProblems(prices('1','2','元','成本（元）')),[])
})
test('比较文字不能把增加写成减少，不能拿同句另一个数当作唯一端点',()=>{
  const v=prices('1元','2元')
  v.title='费用减少 1.0 元';v.comparisons[0].prefix='减少'
  assert.match(comparisonProblems(v).join(' '),/方向/)
  assert.match(comparisonProblems(prices('1元和1元','2元')).join(' '),/数值/)
})
test('图注仍写旧区间时，拒绝往旧数值前面再加新区间',()=>{
  const d=doc(), c=d.slides[1].chart
  c.bandLabel='灰带覆盖 73.2% 至 74.2%，典型波动 ±0.5 个百分点'
  assert.ok(review(d).issues.some(m=>m.includes('区间')))
  assert.ok(critique(d).findings.some(f=>f.priority==='P0'))
  assert.equal(polish(d).doc.slides[1].chart.bandLabel,c.bandLabel)
  c.bandLabel='相对第 8 组'
  assert.ok(critique(d).findings.some(f=>f.code==='band-review'&&!f.auto))
})
test('讲稿与来源须从当前页备注正文逐段核实，否定词和地址不可遗漏',async()=>{
  const {JSZip,PptxGenJS}=lib
  const item={kind:'essay',title:'试验',body:'试验完成。',notes:'不建议量产。\n复查样件。',cite:'试产记录',link:'https://example.org/b'}
  const a={slides:[item]}
  const bytes=await makePptx(a,PptxGenJS,JSZip)
  await verify(bytes,a,JSZip)
  for(const diff of [{notes:'建议量产。\n复查样件。'},{notes:''},{notes:'复查样件。\n不建议量产。'},{cite:'记录'},{link:'https://example.org/c'}]){
    const b={slides:[{...item,...diff}]}
    const res=await readAssessment(b,{pptx:'demo'},(_,v)=>verify(bytes,v,JSZip))
    assert.ok(res.report.findings.some(f=>f.priority==='P0'&&f.code==='file'&&f.evidence.includes('讲稿或来源')))
  }
})
test('拒绝同名同尺寸文件中的另一幅插图',async()=>{
  const {JSZip,PptxGenJS}=lib
  const art=readFileSync(new URL('./fixtures/attention.jpg',import.meta.url))
  const img={src:'data:image/jpeg;base64,'+art.toString('base64'),w:1200,h:400}
  const d={slides:[{kind:'figure',title:'演示图片',image:img,notes:'解释输入和输出。'}]}
  const bytes=await makePptx(d,PptxGenJS,JSZip)
  await verify(bytes,d,JSZip)
  // Both test photographs are 2172 × 724. Changing content without changing
  // aspect ratio must be caught by the actual package-image comparison.
  img.src='data:image/jpeg;base64,'+readFileSync(new URL('./fixtures/low-rank.jpg',import.meta.url)).toString('base64')
  await assert.rejects(verify(bytes,d,JSZip),/插图/)
  img.src='data:image/jpeg;base64,'+readFileSync(new URL('./fixtures/adapters.jpg',import.meta.url)).toString('base64')
  await assert.rejects(verify(bytes,d,JSZip),/宽高比/)
})
test('报告保留修改前后的实际值，单页打磨不把其余问题报成解决',async()=>{
  const result=await preparePolish(drift(),{pages:'1'})
  const output=JSON.parse(result.files['polish.json'])
  assert.deepEqual(output.selected,[1])
  assert.equal(output.applied.length,1)
  assert.equal(output.applied[0].before,'0 像素')
  assert.equal(output.applied[0].after,'48 像素')
  assert.ok(output.remaining.some(f=>f.page===2))
  assert.match(result.files['polish.md'],/0 像素 → 48 像素/)
})
test('区间文字与半宽必须能同时成立',()=>{
  const d=doc()
  d.slides[1].chart.bandLabel='典型波动 ±0.3 个百分点'
  assert.ok(review(d).issues.some(m=>m.includes('波动幅度')))
  assert.equal(polish(d).applied.length,0)
})
