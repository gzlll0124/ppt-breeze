import {test} from 'node:test'
import assert from 'node:assert/strict'
import office from '../vendor/office.cjs'
import {makePptx} from '../scripts/office.mjs'
import {plans} from '../scripts/layout.mjs'
import {makePresentation,checkPresentation} from '../scripts/present.mjs'
import {sequenceReview} from '../scripts/sequence.mjs'
import {verify} from '../scripts/verify.mjs'
import {previewDocument} from '../scripts/preview.mjs'
import {asParagraph} from '../scripts/prose.mjs'
import {joinMeasures} from '../scripts/model.mjs'
import {critique} from '../scripts/quality.mjs'
import {compareInk} from '../scripts/ink.mjs'
import {revisit,headingRefs} from '../scripts/recheck.mjs'
const {PptxGenJS,JSZip}=office
const title={type:'title',size:46,rect:[50,30,1180,90]}
const body='Latency falls by 3.8 percentage points. On the same device, throughput falls from 1,007 to 180 images per second.'
function doc(text=body,extra={},field={}){
 return {title:'Test',language:'en',typography:'folio',slides:[{kind:'spread',title:'Two Experiments',
   parts:[title,{type:'text',rect:[61,240,1162,160],maxLines:3,size:28,text,...extra}],...field}]}
}
async function bake(d){
 const b=await makePptx(d,PptxGenJS,JSZip)
 await verify(b,d,JSZip)
 const z=await JSZip.loadAsync(b)
 const xml=await z.file('ppt/slides/slide1.xml').async('string')
 return {xml,z}
}
const node=d=>plans(d).pages[0].nodes[1]
test('Use one editable paragraph and native wrapping without losing the highlighted phrase across a soft break',async()=>{
 const d=doc(body,{}, {emphasis:[{target:'part.1',role:'bold',text:'same device, throughput falls from 1,007 to 180'}]})
 const v=node(d),a=asParagraph(v)
 assert.ok(v.nativeWrap&&v.lines.length>=2);assert.deepEqual(a.lines,[body])
 assert.equal(a.runs[0].map(r=>r.text).join(''),body)
 assert.equal(a.runs[0].filter(r=>r.bold).map(r=>r.text).join(''),'same device, throughput falls from 1,007 to 180')
 const {xml,z}=await bake(d);assert.match(xml,/wrap="square"/)
 assert.equal(xml.match(/<a:p>/g).length,2)
 assert.match(previewDocument(d),/white-space:pre-wrap/)
 z.file('ppt/slides/slide1.xml',xml.replace('wrap="square"','wrap="none"'))
 await assert.rejects(verify(await z.generateAsync({type:'nodebuffer'}),d,JSZip),/自动换行/)
})
test('Preserve authored line endings, measured overrides, short labels and deliberate fixed lines',async()=>{
 for(const [t,opt] of [[body,{wrap:'fixed'}],[body,{advance:1}],[body,{role:'subhead'}],[body,{align:'center'}],[body.replace('device, ','device,\n'),{}],['Only a label',{}]]){
  const d=doc(t,opt)
  assert(!node(d).nativeWrap)
  assert.doesNotMatch((await bake(d)).xml,/wrap="square"/)
 }
 assert.throws(()=>node(doc(body,{wrap:'balance'})),/wrap/)
 assert.throws(()=>plans({slides:[{kind:'spread',title:'Review',parts:[{...title,wrap:'auto'}]}]}),/wrap/)
})
test('Localized number fonts retain units but a pair of endpoints can wrap independently',async()=>{
 const text='At 63 μs the delay changes from 10 to 20 ms. It stays below the time measured on the previous device at 90 Hz.'
 const d=doc(text,{}, {emphasis:[{target:'part.1',role:'number',text:'63'}]})
 const v=asParagraph(node(d))
 assert.equal(v.runs[0].map(r=>r.text).join(''),joinMeasures(text))
 assert.equal(joinMeasures('63 μs / 8 km/h / 5 ms / 15 days'), '63\u00a0μs / 8\u00a0km/h / 5\u00a0ms / 15 days')
 assert.match((await bake(d)).xml,/\u00a0μs/)
 assert.equal(joinMeasures('at 63 ± 17 μs and 6.1% ± 0.2%'), 'at 63\u00a0±\u00a017\u00a0μs and 6.1%\u00a0±\u00a00.2%')
 assert.equal(joinMeasures('2.14 ±\n0.02'), '2.14 ±\n0.02')
 const q=doc('Across the full scan of distances, the measured suppression factor is 2.14 ± 0.02.',{rect:[56,200,493,280],maxLines:6},{emphasis:[{target:'part.1',text:'2.14 ± 0.02',role:'accent'}]})
 assert.equal(asParagraph(node(q)).runs[0].filter(r=>r.role==='accent').map(r=>r.text).join(''),'2.14\u00a0±\u00a00.02')
 await bake(q)
})
test('Chinese soft breaks add no spaces, even with emphasis and a Latin reading',async()=>{
 const t='这次先观察时间轴，比较两个探测器接收到同一段波形的先后顺序。再核对两个站点记录的 6.9 ms 时差。'
 const d=doc(t,{rect:[70,200,650,230],maxLines:5},{emphasis:[{target:'part.1',text:'同一段波形',role:'bold'}]})
 const p=asParagraph(node(d));assert.equal(p.lines.length,1);assert.equal(p.runs[0].map(r=>r.text).join(''),joinMeasures(t))
 await bake(d)
})
test('A single gutter is actionable, but a short natural ending by itself is fine',()=>{
 const check=(ends,extra={})=>compareInk([{lines:[{x:60,width:1150,part:3,nativeWrap:true,estimated:2,fs:28,ends,...extra}]}]).candidates.map(f=>f.code)
 assert.deepEqual(check([.973,.259]),[])
 assert.deepEqual(check([.69,.54]),['short-paragraph'])
 assert.deepEqual(check([.92,.04]),['short-tail'])
 assert.ok(check([.97,.99,.77]).includes('wrap-height'))
 assert.deepEqual(check([.72,.51],{width:310}),[])
 assert.deepEqual(check([.63]),[])
})
test('Use an explicit table comparison for the title, never infer an axis from a number',()=>{
 const d=doc();const s=d.slides[0];s.title='Score Rises by 3.9 Points'
 s.rows=[['Measure','First','Second'],['One','3','6'],['Two','4','5'],['Mean','66.0','69.9']]
 s.parts=[title,{type:'table',rect:[60,155,800,330],size:22,rowHeight:74,row:1}]
 const flags=()=>critique(d).findings.filter(f=>f.code==='comparison-focus')
 assert.equal(flags().length,0)
 s.comparisons=[{target:'title',unit:'points',from:'cell.3.1',to:'cell.3.2',change:'up',prefix:'by '}]
 assert.equal(flags()[0].track,'art')
 s.parts[1].row=3;assert.equal(flags().length,0)
})
test('Match repeated critique to a unique title across changed order without ever auto-approving a slide',()=>{
 const proof=(ts,hs)=>({headings:headingRefs({slides:ts.map(title=>({title}))}),version:1,pages:ts.length,
 package:{},renderCheck:{status:'matched'},renders:hs.map((c,i)=>({page:i+1,width:1600,height:900,sha256:c.repeat(64)})),findings:[]})
 const old=proof(['A','B','C','D','E','F'],['a','b','c','d','e','f'])
 const cur=proof(['B','C','A','D','E','E'],['b','2','3','d','e','f'])
 old.findings=Array.from({length:6},(_,i)=>({page:i+1,code:'short-paragraph',where:'Text'}))
 cur.findings.push({...old.findings[1],page:2})
 const report=revisit(old,cur)
 assert.deepEqual(report.rows.map(r=>r.status),['compare','unchanged','repeat','unchanged','manual','manual'])
 assert.equal(report.rows[0].page,3)
 delete old.renderCheck
 assert.equal(revisit(old,cur).rows[0].status,'unverified')
 assert.throws(()=>revisit({version:1},cur),/上一轮/)
})
test('Soft breaks keep spaces inside one selection, not between two separate selections',async()=>{
 for(const [width,parts] of [[720,['throughput falls from 1,007 to 180 images']],[800,['same','device,']]]){
  const d=doc(body,{rect:[50,150,width,450],maxLines:12},{emphasis:parts.map(text=>({target:'part.1',role:'highlight',text}))})
  const a=asParagraph(node(d))
  assert.equal(a.runs[0].filter(r=>r.highlight).map(r=>r.text).join(''),parts.join(''))
  await bake(d)
 }
})
test('Native paragraphs obey vertical alignment in the preview and Office file',async()=>{
 for(const [valign,anchor,css] of [['top','t','flex-start'],['bottom','b','flex-end'],['middle','ctr','center']]){
  const d=doc(body,{rect:[50,145,810,300],valign,maxLines:6})
  const {xml}=await bake(d)
  assert.match(xml,new RegExp('wrap="square"[^>]*anchor="'+anchor+'"'))
  assert.match(previewDocument(d),new RegExp('display:flex;align-items:'+css))
 }
})
test('A frame from a different version, or a change in line spacing, font size or wrap mode fails verification',async()=>{
 const d=doc(body,{rect:[50,145,810,300],maxLines:12})
 const {xml,z}=await bake(d)
 const bin=z=>z.generateAsync({type:'nodebuffer'})
 const changed=doc(body,{rect:[500,145,480,300],maxLines:12,size:31})
 await assert.rejects(verify(await bin(z),changed,JSZip),/位置或尺寸/)
 for(const [re,msg] of [[/sz="\d+"/,'字号'],[/a:spcPts val="\d+"/,'行距']]){
  const pos=xml.indexOf('wrap="square"')
  z.file('ppt/slides/slide1.xml',xml.slice(0,pos)+xml.slice(pos).replace(re,m=>m.replace(/\d+/,'999')))
  await assert.rejects(verify(await bin(z),d,JSZip),new RegExp(msg))
 }
 const fixed=doc(body,{wrap:'fixed'})
 const old=await bake(fixed)
 for(const [a,b] of [['wrap="none"','wrap="square"'],['<a:r>','<a:br/><a:r>']]){
  const pos=old.xml.indexOf('name="Annotation"')
  old.z.file('ppt/slides/slide1.xml',old.xml.slice(0,pos)+old.xml.slice(pos).replace(a,b))
  await assert.rejects(verify(await bin(old.z),fixed,JSZip),/换行/)
 }
 assert(!critique(d).findings.some(f=>f.code==='orphan'))
})
test('Legacy fixed presentations still verify as a complete set, never as a mix of two layouts',async()=>{
 const d=doc(body,{id:'copy'})
 d.slides[0].parts.push({type:'text',id:'after',text:'Now check the next signal.',rect:[61,500,1000,90],size:28})
 d.slides.unshift({kind:'cover',title:'How to compare',body:'Testing a signal'})
 const score={version:1,pages:[{page:2,title:d.slides[1].title,kind:'process',
   animation_beats:[{cue:'Read the record.',show:['copy']},{cue:'Repeat with the second record.',show:['after']}]}]}
 const old=structuredClone(d);old.slides[1].parts[1].wrap='fixed'
 const a=await makePresentation(old,score,PptxGenJS,JSZip),b=await makePresentation(d,score,PptxGenJS,JSZip)
 assert.notEqual(a.html,b.html)
 assert.equal((await checkPresentation(d,score,a,PptxGenJS,JSZip)).verified,true)
 await assert.rejects(checkPresentation(d,score,{...a,steps:b.steps},PptxGenJS,JSZip))
 await assert.rejects(checkPresentation(d,score,{...b,html:a.html},PptxGenJS,JSZip))
})
test('A technical diagram, a table with an equation, and a pair of images call for different readings',()=>{
 const slide=type=>({kind:'spread',title:type,parts:[]})
 const boxes=(a,b)=>({nodes:[a,b].map((type,i)=>({type,x:65+i*605,y:130,h:390,w:490,...(type==='picture'?{image:'data:image/png;base64,abcd'}:{}),...(type==='table'?{rows:[['x'],['y']]}:{})}))})
 const pages=['Method','Measure','Results'].map(slide)
 const pair=boxes('picture','picture')
 const report=sequenceReview(pages,[boxes('picture','equation'),boxes('table','equation'),pair])
 assert.equal(new Set(report.pages.map(p=>p.view)).size,3)
 assert.ok(!report.findings.some(f=>f.code==='rhythm'))
 const repeated=pages.map((s,i)=>{const p=boxes('picture','picture');p.nodes[0].image+='abcd'.repeat(i);return p})
 assert.ok(sequenceReview(pages,repeated).findings.some(f=>f.code==='rhythm'))
})
