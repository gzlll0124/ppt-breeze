import test from 'node:test'
import assert from 'node:assert/strict'
import lib from '../vendor/office.cjs'
import {readFile} from 'node:fs/promises'
import {compileStory} from '../scripts/editor.mjs'
import {plans,inspectPage,fitText} from '../scripts/layout.mjs'
import {review} from '../scripts/preview.mjs'
import {layerPass} from '../scripts/layers.mjs'
import {readingMap} from '../scripts/sequence.mjs'
import {makePptx} from '../scripts/office.mjs'
import {verify} from '../scripts/verify.mjs'
import {makePresentation} from '../scripts/present.mjs'
const {PptxGenJS,JSZip}=lib
const h={type:'title',rect:[60,48,1165,80],size:45}
const message=(s,x,y)=>({type:'text',rect:[x,y,475,104],size:28,text:s,maxLines:2,valign:'top'})
const one=(...q)=>({theme:'study',typography:'folio',slides:[{kind:'spread',title:'确认纸样',parts:[h,...q]}]})
test('连读时发现连续套用一种阅读方式和照读，提醒不拦截有意的连续对照',()=>{
  const doc={slides:['印前','印中','印后'].map(title=>({title,kind:'essay',body:title+'如何校对样稿？',notes:title+'如何校对样稿？'}))}
  const {sequence,issues}=review(doc)
  assert.deepEqual(issues,[])
  assert.equal(sequence.findings.filter(f=>f.code==='rhythm').length,1)
  assert.deepEqual(sequence.findings.filter(f=>f.code==='recite').map(f=>[f.page,f.end]),[[1,3]])
  assert.match(readingMap(sequence),/印中/)
})
test('跨栏连线和流程图独立辨识，箭头改变也算推进，中文断行不多加空格',()=>{
  const pair=one(message('测量前',60,140),message('测量后',700,140),{type:'line',rect:[255,320,900,407]},{type:'line',rect:[255,465,900,295]})
  const s={...pair.slides[0],title:'同组，\n再测一次',parts:[{...h,rect:[60,20,1165,115],size:34},...pair.slides[0].parts.slice(1)]}
  const f={...s,parts:s.parts.map(x=>x.type==='line'?{...x,arrow:true}:x)}
  const q=review({...pair,slides:[s,f]}).sequence
  assert.deepEqual(q.pages.map(p=>p.view),['连线对照','路径图解'])
  assert.equal(q.pages[0].title,'同组，再测一次')
  assert.equal(q.findings.some(x=>x.code==='repeat-page'),false)
})
test('整稿清单转义表格分隔符，重复页和空页不影响标题输出',()=>{
  const s={kind:'essay',title:'R&D | <Q>'}
  const info=review({slides:[s,s,s]}).sequence
  assert.ok(info.findings.some(f=>f.code==='repeat-page'))
  assert.match(readingMap(info),/R&D \\\| \\\<Q\\\>/)
})
test('两段对照不应补一条空结尾，短语采用文字字形，保留四段算式写法',()=>{
  const a={title:'两种问法',kind:'compare',compare:[['旧稿','请尽早提交'],['新稿','周五前发给排版同事']]}
  const t=plans({slides:[a]}).pages[0]
  assert.equal(t.nodes.filter(n=>n.type==='rule').length,1)
  assert.equal(t.nodes.filter(n=>n.name==='Count').length,0)
  assert.ok(t.nodes.filter(n=>n.name==='Expression').every(n=>n.role!=='math'))
  const b=plans({slides:[{...a,compare:[['甲','f(x) = 2x','说明',''],['乙','f(x) = 3x','对照','数量不同']]}]}).pages[0]
  assert.equal(b.nodes.filter(n=>n.role==='math').length,2)
  assert.equal(b.nodes.filter(n=>n.name==='Count').length,1)
  assert.equal(inspectPage(b).length,0)
})
test('自由页自动排两行，边界问题显示对象名，禁止重复元素标识',()=>{
  const a={...message('交给排版同事之前，请再次核对书名和作者的拼写。',62,194),id:'校样'}
  const b={...message('内容相邻',62,207),id:'交付'}
  const issue=review(one(a,b)).issues
  assert.match(issue.join(''),/part\.2 交付.*part\.1 校样/)
  const node=plans(one(a)).pages[0].nodes.find(n=>n.partId==='校样')
  assert.equal(node.y,194)
  assert.equal(node.lines.length,2)
  assert.throws(()=>plans(one(a,a)),/重复/)
})
test('辨析原话可以展示被讨论的用语，不放过实际辩解或不成立的因果比较',()=>{
  const check=title=>layerPass({slides:[{title}]}).findings
  assert.ok(check('原话中的“仅供参考”要怎么改写？').some(f=>f.code==='quotation'&&!f.block))
  for(const t of ['这次结果仅供参考','原话中的“仅供参考”也仅供参考','原句所谓“无法单独归因于”仍有争议'])assert.ok(check(t).some(f=>f.block))
})
test('真实培训示例能校验画在封面的字，按节拍重建原生手绘，错字不能从备注借',async()=>{
  const input=async n=>JSON.parse(await readFile(new URL('./fixtures/bookshop.'+n+'.json',import.meta.url),'utf8'))
  const d=await input('story'),doc=compileStory(d)
  assert.ok(d.pages[0].keep.includes('初版'))
  const out=await makePresentation(doc,await input('beats'),PptxGenJS,JSZip)
  assert.deepEqual([out.report.logical,out.report.animated,out.report.clicks,out.report.physical],[6,2,3,9])
  d.pages[0].keep.push('未见过的第三版')
  d.pages[0].reasoning='未见过的第三版'
  assert.throws(()=>compileStory(d),/第三版/)
})
test('校验全部八个方向，反向线段、移位及箭头不可静默通过',async()=>{
  const doc=one(...[[470,240],[390,325],[290,375],[170,335],[95,240],[170,155],[290,135],[422,154]].map(([x,y])=>({type:'line',rect:[290,240,x,y],size:3,arrow:true})))
  const data=await makePptx(doc,PptxGenJS,JSZip)
  await verify(data,doc,JSZip)
  const k='ppt/slides/slide1.xml'
  for(const [a,b] of [[' flipV="1"',''],['<a:tailEnd','<a:headEnd'],['cx="1714500"','cx="1614500"']]){
    const z=await JSZip.loadAsync(data),xml=await z.file(k).async('string')
    assert.ok(xml.includes(a))
    z.file(k,xml.replace(a,b))
    await assert.rejects(verify(await z.generateAsync({type:'uint8array'}),doc,JSZip),/连线/)
  }
})
