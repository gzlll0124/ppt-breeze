import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {mkdtemp,writeFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import path from 'node:path'
import {critique,critiqueText} from '../scripts/quality.mjs'
import {readAssessment,preparePolish} from '../scripts/review-files.mjs'
import {compileStory} from '../scripts/editor.mjs'
import {normalizeSlide} from '../scripts/model.mjs'
import {readWall} from '../scripts/visual-review.mjs'
import {subjectIndex} from '../scripts/subjects.mjs'
import {review} from '../scripts/preview.mjs'
import {prepareBeats} from '../scripts/beats.mjs'

const asset=name=>new URL('./fixtures/'+name,import.meta.url)
const load=name=>JSON.parse(readFileSync(asset('bookshop.'+name+'.json')))
const books=()=>compileStory(load('story'))
const art={page:1,track:'art',action:'keep',where:'商品码',evidence:'视线先到代码。',impact:'能从后排看清末位。'}
const anIssue={page:2,priority:'P2',where:'订单',evidence:'版次需要查找。',impact:'容易认错书。',fix:'对齐版次。'}
const first={type:'title',rect:[45,45,1180,72],size:45}
const text=(text,y)=>({type:'text',text,rect:[56,y,1010,78],size:30})
const closing={page:1,kind:'compare',question:'两种排法谁更准？',asked:'排法',varied:'排法',measure:'测试准确率',evidence:['66.0%','73.5%']}
const compare=()=>({slides:[{kind:'spread',title:closing.question,parts:[first,text('测试准确率',161),text('按行 66.0%',276),text('按列 73.5%',414)],cite:'练习用数据',notes:'条件、反例和估计误差都在此处。'}]})
const assess=(changes={},doc=compare())=>critique(doc,[],{version:1,direction:'两种排法并列，读相同任务的测试结果。',closing:{...closing,...changes}}).findings.filter(f=>f.code.startsWith('closing'))
const tmp=async t=>{
  const root=await mkdtemp(path.join(tmpdir(),'ppt-breeze-wall-'))
  t.after(()=>rm(root,{recursive:true,force:true}))
  return root
}
const write=(root,file,obj)=>writeFile(path.join(root,file),Buffer.isBuffer(obj)?obj:JSON.stringify(obj))
test('先读观感和先读论据分别保留，旧意见仍可用，建议保留不等于缺陷',()=>{
 const d=books(),c=critique(d,[art,anIssue,{...anIssue,track:'art'}],load('brief'))
 assert.equal(c.preserve.length,1)
 assert.equal(c.findings.filter(f=>f.code==='human').length,2)
 assert.equal(c.tracks.art.length,1);assert.equal(c.tracks.logic.length,1)
 assert.equal(c.subjects[0].longest,2);assert.equal(c.subjects[0].revisit,false)
 assert.match(critiqueText(c),/刻意保留/);assert.match(critiqueText(c),/逻辑与工程/)
 assert.throws(()=>critique(d,[{...art,track:'perfect'}]),/track/)
 assert.throws(()=>critique(d,[{...art,impact:''}]),/审阅/)
 assert.throws(()=>critique(d,[{...art,action:'delete'}]),/action/)
})
test('结尾可由独立可见的题目、指标和读数回答，变量相悖另报',()=>{
 assert.deepEqual(assess(),[])
 assert.deepEqual(assess({asked:'训练层数'}).map(f=>f.code),['closing-axis'])
 const d=compare()
 d.slides[0].notes='核心证据 99.9%'
 d.slides[0].cite='数据来自附录 99.9%'
 assert.deepEqual(assess({evidence:['99.9%']},d).map(f=>f.code),['closing-anchor'])
 assert.deepEqual(assess({measure:'准确率均值'}).map(f=>f.code),['closing-anchor'])
})
test('不能拿数字子串、符号相反的数或百分比冒充指定读数',()=>{
 for(const v of ['173.5%','−73.5%','-73.5%','73.50%','735%']){
  const d=compare()
  d.slides[0].parts.at(-1).text='按列 '+v
  assert.deepEqual(assess({},d).map(f=>f.code),['closing-anchor'],v)
 }
 assert.deepEqual(assess({evidence:['73.5']}).map(f=>f.code),['closing-anchor'])
 assert.deepEqual(assess({evidence:['73.5 %']}).map(f=>f.code),[])
})
test('未声明变量的练习页不强加比较，试排必须有不同的方案',()=>{
 const d=books(),b=load('brief')
 assert.deepEqual(critique(d,[],b).findings,[])
 assert.throws(()=>critique(d,[],{...b,closing:{...b.closing,asked:'训练层数'}}),/只有比较页/)
 assert.throws(()=>critique(d,[],{...b,trials:[{page:1,chosen:'x',alternative:' x ',why:'内容'}]}),/相同/)
 assert.throws(()=>critique(d,[],{...b,trials:[{page:7,chosen:'x',alternative:'y',why:'内容'}]}),/页码/)
})
test('案例按逻辑页计，跨图、跨裁切统计，独立素材无须知道标签',()=>{
 const cases=[1,2,3,4,6],slides=Array.from({length:6},(_,i)=>({parts:[{subject:cases.includes(i+1)?'同一本书':'另一例'}]}))
 const p=slides.map((s,i)=>({nodes:[0,1].map(j=>({type:'picture',partIndex:0,image:'p'+i,crop:[j,0,123,111]}))}))
 let got=subjectIndex(slides,p)
 assert.equal(got.length,1)
 assert.deepEqual(got[0],{label:'同一本书',pages:cases,placements:10,variants:10,longest:4,revisit:true,grouped:true})
 got=subjectIndex(slides.slice(0,3),p.slice(0,3));assert.equal(got[0].revisit,false)
})
test('表格改重点行后应计作同一材料两种读法，不能误判重复页面',()=>{
 const make=row=>({kind:'spread',title:'核对订单',notes:'看高亮。',cite:'训练样例',rows:[['版次','商品码'],['新版','031'],['旧版','013']],parts:[first,{type:'table',row,rect:[90,195,900,340]}]})
 const result=review({slides:[make(1),make(2)]})
 assert.equal(result.sequence.subjects[0].variants,2)
 assert.equal(result.sequence.findings.some(f=>f.code==='repeat-page'),false)
 assert.equal(review({slides:[make(1),make(1)]}).sequence.findings.some(f=>f.code==='repeat-page'),true)
})
test('只检查声明的顺序。刻意回看或旧节拍不臆测',()=>{
 const d=books(),beats=load('beats')
 let m=prepareBeats(d,beats).report.motion
 assert.deepEqual(m.map(v=>v.notes),[[],[]])
 beats.pages[0].route='right'
 m=prepareBeats(d,beats).report.motion
 assert.equal(m[0].notes.length,1)
 delete beats.pages[0].route;delete beats.pages[0].intent
 assert.equal(prepareBeats(d,beats).report.motion[0].notes.length,0)
 beats.pages[0].route='overlap'
 assert.throws(()=>prepareBeats(d,beats),/动线/)
})
test('明确拒绝当前无法表达的额外系列，避免漏掉第二条曲线',()=>{
 const d={kind:'chart',title:'这两项在同一周测量',chart:{type:'line',title:'每周件数',categories:['1','2'],values:[15,28]}}
 assert.deepEqual(normalizeSlide(d).chart.values,[15,28])
 d.chart.series=[{name:'旧版',values:[11,26]}]
 assert.throws(()=>normalizeSlide(d),/避免丢失数据/)
})
test('来自不同 PPTX 的同尺寸同页数图片也会被拒绝，手工导出明确标记未绑定',async t=>{
 const root=await tmp(t),pic=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAUAAAAC0AQMAAADfKmdSAAAAA1BMVEX///+nxBvIAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAHklEQVRYhe3BMQEAAADCoPVPbQ0PoAAAAAAAAAB+DRzUAAHw43eDAAAAAElFTkSuQmCC','base64')
 const hash=buf=>createHash('sha256').update(buf).digest('hex')
 const pptx=path.join(root,'deck.pptx'),bytes=Buffer.from('receipt-fixture')
 const manifest={version:1,renderer:'PowerPoint',engineVersion:'16.0',width:320,height:180,pptxSha256:hash(bytes),frames:[{page:1,file:'page-01.png',sha256:hash(pic)}]}
 await writeFile(pptx,bytes);await write(root,'page-01.png',pic)
 const old=await readWall(root,1,pptx)
 assert.equal(old.renderCheck.status,'unbound')
 assert.match(old.wall,/data:image\/png;base64/);assert.doesNotMatch(old.wall,/<script/i)
 await write(root,'render.json',manifest)
 assert.equal((await readWall(root,1,pptx)).renderCheck.status,'matched')
 assert.equal((await readWall(root,1)).renderCheck.status,'images-only')
 await writeFile(pptx,Buffer.from('another file'))
 await assert.rejects(()=>readWall(root,1,pptx),/另一版/)
 manifest.frames[0].sha256=hash('wrong');await write(root,'render.json',manifest)
 await assert.rejects(()=>readWall(root,1),/导出记录/)
 await assert.rejects(()=>readWall(root,2),/缺少/)
 await write(root,'page-1.png',pic);await assert.rejects(()=>readWall(root,1),/重复/)
})
test('打磨保留分轨、试排与结尾矛盾，视觉保留项暂停同页自动视觉修复',async t=>{
 const root=await tmp(t),d=compare()
 const f=path.join(root,'critique.json')
 Object.assign(d.slides[0].parts[2],{size:52})
 await write(root,'look.json',[art,anIssue].map(a=>({...a,page:1})))
 await write(root,'brief.json',{version:1,direction:'看两组读数。',closing:{...closing,asked:'层数'}})
 const {report}=await readAssessment(d,{observations:path.join(root,'look.json'),brief:path.join(root,'brief.json')})
 await write(root,'critique.json',report)
 const p=await preparePolish(d,{review:f})
 const log=JSON.parse(p.files['polish.json'])
 assert.equal(log.preserve.length,1)
 assert.ok(log.skipped.some(v=>v.code==='type-scale'))
 assert.ok(log.remaining.some(v=>v.code==='closing-axis'))
 assert.equal(p.doc.slides[0].parts[2].size,52)
 assert.ok(log.remaining.some(v=>v.code==='human'&&v.track==='logic'))
 assert.equal(log.brief.closing.asked,'层数')
})
