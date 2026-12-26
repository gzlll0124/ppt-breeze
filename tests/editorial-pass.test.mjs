import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile,mkdtemp,writeFile,unlink,rmdir} from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import {titleCase,titleTrial} from '../scripts/title-case.mjs'
import {normalize,wrap,units} from '../scripts/model.mjs'
import {previewDocument} from '../scripts/preview.mjs'
import {compileStory} from '../scripts/editor.mjs'
import {plans,inspectPage} from '../scripts/layout.mjs'
import {critique,critiqueText,polish} from '../scripts/quality.mjs'
import {preparePolish,fingerprint} from '../scripts/review-files.mjs'
import {reviewColumns} from '../scripts/balance.mjs'
import {reviewTurns} from '../scripts/page-turns.mjs'
import {getSurface,colorAt,parseSurface,backgroundSVG} from '../scripts/surface.mjs'
import {makePptx} from '../scripts/office.mjs'
import {verify} from '../scripts/verify.mjs'
import lib from '../vendor/office.cjs'
const {JSZip,PptxGenJS}=lib
const pack=async d=>{const b=await makePptx(d,PptxGenJS,JSZip);await verify(b,d,JSZip);return JSZip.loadAsync(b)}
const asset=async name=>compileStory(JSON.parse(await readFile(new URL('./fixtures/'+name+'.story.json',import.meta.url),'utf8')))
const title={type:'title',rect:[22,15,900,88],size:40}
function slide(parts,extra={}){return {kind:'spread',title:'Annual Report',parts:[title,...parts],...extra}}
const doc=s=>normalize({slides:[s],language:'en'})
const pixel={w:8,h:4,src:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAgAAAAECAIAAAA8r+mnAAAAIElEQVR4nGP4r8IAQgdASGBnnMDOOPaMr+wZXxmoJwEAfTQraZ+v37MAAAAASUVORK5CYII='}
const crop={type:'image',rect:[20,110,600,480],crop:[2,1,4,2],media:pixel,alt:'Two rows',locate:{rect:[3,1,1,2],cue:'look here only'}}


const byTitle={type:'title',rect:[58,30,1156,78],size:48}
const copy=(text,y,size=24,more={})=>({type:'text',rect:[57,y,453,55],text,size,min:size,align:'left',...more})
const mathRow=(y,size=38,expr='y = ax + b',more={})=>({type:'equation',rect:[57,y,453,91],expr,size,align:'left',...more})
const sample=(...parts)=>({title:'Model behavior',slides:[{kind:'spread',title:'A Linear Response',parts:[byTitle,...parts]}]})
const art=(d,code)=>critique(d).findings.filter(f=>f.code===code)
test('Check adjacent conditions and numbers without rewriting a spatial layout or changing any size',()=>{
 for (const first of ['For dilute solutions','浓度较低时','室温']){
  const d=sample(copy(first,150,24),mathRow(220,39),copy('The slope is positive.',370,27))
  const orig=structuredClone(d)
  const r=art(d,'explanation-scale')
  assert.equal(r.length,1)
  assert.equal(r[0].track,'art')
  assert(!r[0].auto)
  assert.ok(r[0].evidence.includes(first))
  assert.deepEqual(orig,d)
  assert.equal(polish(d).doc.slides[0].parts[1].size,24)
  assert.equal(polish(d).doc.slides[0].parts[2].size,39)
 }
 const axis=sample(copy('Mean separation',160,22),copy('6.2 mm',225,38,{role:'number'}),copy('Same reference frame',365,27))
 assert.equal(art(axis,'explanation-scale').length,1)
})
test('Exclude standalone derivations, isolated variables, remote columns and unrelated stacked labels',()=>{
 const label=copy('For large samples',160),eq=mathRow(221,40),tail=copy('Compare both fits.',360,26)
 for(const parts of [[label,eq],[copy('x',160),eq,tail],[copy('For large samples',160,33),eq,tail],
  [label,mathRow(221,40,'x'),tail],[label,{...eq,rect:[680,221,454,86]},tail],
  [copy('For large samples',150),mathRow(420,40),copy('Compare both fits.',543,26)],
  [label,eq,copy('Additional note',580,21)],
  [label,eq,{type:'line',rect:[58,215,498,215],tone:'line',size:1},tail],
  [label,copy('Slope',217,24,{rect:[57,218,210,40]}),mathRow(277,40),tail]]){
   assert.deepEqual(art(sample(...parts),'explanation-scale').map(f=>f.evidence),[])
 }
})
test('Repeated condition and formula pairs get one review cue for the page',()=>{
 const parts=[copy('For the first fit',151,25),mathRow(217,33),copy('For the second fit',347,25),mathRow(413,33,'y = bx + c')]
 assert.equal(art(sample(...parts),'explanation-scale').length,1)
 assert.equal(art(sample(...parts.slice(0,3)),'explanation-scale').length,0)
})
test('A calculation and its reading count as one stack, stable treatment does not trigger a warning',()=>{
 const parts=[copy('Yield ratio',152,30),mathRow(226,33),copy('1.58',338,38,{role:'number',tone:'accent'}),copy('Equal yields give one.',410,24,{tone:'muted'})]
 const d=sample(...parts),r=art(d,'column-rhythm')
 assert.equal(r.length,1)
 assert.equal(r[0].track,'art')
 assert(!r[0].auto)
 assert.equal(art(sample(...parts.slice(0,3)),'column-rhythm').length,0)
 assert.equal(art(sample(...parts.map(n=>({...n,tone:'ink'}))),'column-rhythm').length,0)
 assert.equal(art(sample(...parts.map(n=>n.type==='equation'?{...n,size:30}:{...n,size:30,min:30})),'column-rhythm').length,0)
})

test('Title Case reads phrases across lines and leaves proper spellings, units, code, symbols and quotes intact',()=>{
 for(const [raw,want] of [
  ['Can we sit\ntogether?','Can We Sit\nTogether?'],
  ['Two detectors,\none chirp','Two Detectors,\nOne Chirp'],
  ['a seat for one,\na pair for two','A Seat for One,\nA Pair for Two'],
  ['the state-of-the-art method','The State-of-the-Art Method'],
  ['the question: is it safe?','The Question: Is It Safe?'],
  ['FlashAttention and LoRA at 6.9 ms','FlashAttention and LoRA at 6.9 ms'],
  ['a serial link at 9600 bps','A Serial Link at 9600 bps'],
  ['a model for 1 atm and 4 kcal','A Model for 1 atm and 4 kcal'],
  ['a 14 μs test at low pH','A 14 μs Test at Low pH'],
  ['an iPhone and a GPU','An iPhone and a GPU'],
  ['the “quiet hours” trial','The “quiet hours” Trial'],
  ['a + b is linear','a + b is linear'],['r = 8 under load','r = 8 under load'],
  ['模型 for mobile','模型 for mobile']]){
   assert.equal(titleCase(raw),want);assert.equal(titleCase(want),want)
 }
 const t='How light travels'
 assert.equal(titleTrial({title:t},{w:399,fs:42,lines:[t]},units).checkFit,true)
})
test('Value bindings allow SI spacing but still reject missing units, changed magnitude and partial units',()=>{
 const story=keep=>({pages:[{kind:'chart',claim:'Response Times',source:{label:'Fictional measurements'},keep,evidence:{chart:{
  type:'bar',title:'Response times',categories:['Off','On'],values:[95,68],unit:'ms',min:0,max:100,digits:0}}}]})
 for(const k of ['95 ms','95\u00a0ms','95ms','68\u202fms'])assert.equal(compileStory(story([k])).slides.length,1)
 for(const k of ['95','5 ms','95 m','95 s','96 ms'])assert.throws(()=>compileStory(story([k])),/漏掉/)
 for(const t of ['195 ms','95 ms/Hz','95.0 ms','−95 ms','95 msec']){
   assert.throws(()=>compileStory({pages:[{claim:'Time Elapsed',context:t,keep:['95 ms']}]}),/漏掉/)
 }
})

test('Title candidates stay out of authored titles, existing emphasis, notes and speaker instructions',async()=>{
 const s={kind:'cover',title:'Two sites,\none echo',titleFocus:{text:'one echo',scale:1.14},notes:'Keep the old spelling.'}
 const d=doc(s),raw=JSON.stringify(d),r=critique(d)
 assert.match(critiqueText(r),/Two Sites, \/ One Echo/)
 assert.equal(r.findings.some(f=>f.code==='title-case'),false)
 assert.equal(JSON.stringify(d),raw)
 const zip=await pack(d),xml=await zip.file('ppt/slides/slide1.xml').async('string')
 assert.match(xml,/one echo/);assert.doesNotMatch(xml,/One Echo/)
})
test('Wrap keeps a complete quantity, punctuation and regular Latin pairs together without changing any characters',()=>{
 for(const x of ['6.9 ms','1.1 μs','8 km/h','20 W/m²','6.5–7.4 ms','(42 Hz).','−10 °C','2.5\u00a0GB','18.2\u202fkg']){
   const t='Hanford followed '+x+' again.'
   const lines=wrap(t,units('Hanford followed 6.9')+.05)
   assert.ok(lines.some(a=>a.includes(x)),x+' '+lines.join('|'))
   assert.equal(lines.join(' '),t)
 }
 assert.deepEqual(wrap('6.9\nms',60),['6.9','ms'])
 assert.ok(wrap('请测量 3 ms再比较结果。',6).some(v=>v.includes('3 ms')))
})
test('Existing two-line copy still fits when final punctuation uses the margin',async()=>{
 const d=doc(slide([{type:'text',text:'The power consumption is 100 mW.',rect:[20,140,346,300],size:28,min:28,maxLines:2}]))
 const page=plans(d).pages[0]
 assert.deepEqual(page.nodes[1].lines,['The power','consumption is 100 mW.'])
 assert.deepEqual(inspectPage(page),[]);await pack(d)
})
test('A measured advance changes the line breaks, never glyphs or the external box',async()=>{
 const text='As the orbit shrinks, the waves grow stronger and their peaks draw closer.'
 const part={type:'text',rect:[691,176,539,101],size:30,min:30,maxLines:2,text}
 const use=p=>plans(doc(slide([p]))).pages[0].nodes[1]
 assert.throws(()=>use(part),/放不下/)
 const v=use({...part,advance:.85})
 assert.equal(v.w,539);assert.equal(v.lines.join(' '),text)
 for(const f of [{advance:.5},{advance:1.18},{advance:.86,role:'mono'},{advance:.86,fill:'faint'},{advance:.9,text:'混排 test'}])
  assert.throws(()=>use({...part,...f}),/实测/)
 await pack(doc(slide([{...part,advance:.85}])))
})
test('A cropped target uses the inner picture coordinates and remains absent from SVG, projected text and notes',async()=>{
 const d=doc(slide([crop],{notes:'Wait for an answer.'}))
 const r=critique(d)
 assert.deepEqual(r.metrics[0].targets,[{x:170,y:200,w:150,h:300,cue:'look here only'}])
 assert.match(critiqueText(r),/look here only/)
 assert.doesNotMatch(previewDocument(d),/look here only/)
 const z=await pack(d)
 for(const path of ['ppt/slides/slide1.xml','ppt/notesSlides/notesSlide1.xml'])
  assert.doesNotMatch(await z.file(path).async('string'),/look here only/)
 for(const locate of [null,{rect:[1,1,2,2],cue:'cut'},{rect:[3,1,1,1],cue:'    '},{...crop.locate,x:null}]){
  assert.throws(()=>doc(slide([{...crop,locate}])),/locate/)
 }
 assert.throws(()=>doc(slide([{...crop,crop:undefined,media:{...pixel,w:10}}])),/原图/)
})
test('A wash can reach the print edge early. Horizontal, vertical and reversed directions agree across formats',async()=>{
 for(const edge of ['left','right','top','bottom']){
  const raw=parseSurface({color:'FFDDBB',edge,span:.8,reach:.25})
  const style=getSurface(raw,'FFFFFF',false)
  const sample=k=>colorAt(style,...(edge==='right'?[k,0]:edge==='left'?[1-k,0]:edge==='bottom'?[0,k]:[0,1-k]))
  assert.equal(style.finish,40000);assert.equal(sample(.2),'FFFFFF');assert.equal(sample(.4),'FFDDBB');assert.equal(sample(.6),'FFDDBB')
  assert.match(backgroundSVG({surface:style},'s'),/offset="0.4"/)
  const z=await pack(doc({title:'Paper',body:'See the edges.',surface:raw}))
  assert.match(await z.file('ppt/slides/slide1.xml').async('string'),/a:gs pos="40000"/)
 }
 assert.deepEqual(parseSurface({color:'0F1416',reach:1}),parseSurface({color:'0F1416'}))
 for(const reach of [null,'1',0,-1,1.01,NaN])assert.throws(()=>parseSurface({color:'CCCCCC',reach}))
})
const phrase=(s,x,y,w,fs,lines=1)=>({type:'text',name:'Annotation',raw:s,role:'text',fs,x,y,w,h:fs*lines*1.2,align:'left',lines:Array(lines).fill(s)})
function warnings(n){
 const found=[]
 const parts=n.map((v,i)=>{v.partIndex=i;return {tone:v.color||'ink'}})
 reviewColumns({kind:'spread',parts},n,code=>found.push(code))
 return found
}
test('A small interruption and widths that separate a short seat code from its row are flagged, not automatically removed',async()=>{
 const d=await asset('coach')
 assert(!critique(d).findings.some(f=>['identifier-gap','small-bridge','closing-weight'].includes(f.code)))
 const last=d.slides.at(-1)
 assert.equal(last.parts.find(v=>v.text==='Seat').align,'center')
 for(const p of last.parts.filter(v=>['3B','1A','1B'].includes(v.text))){assert.equal(p.align,'center');p.align='right'}
 assert.ok(critique(d).findings.some(f=>f.code==='identifier-gap'&&!f.auto))
 const n=[phrase('A Long Title',54,155,535,61,2),{...phrase('A small caption',54,325,532,20),color:'muted'},phrase('Try this seat',54,396,539,35,2)]
 assert.ok(warnings(n).includes('small-bridge'))
})
test('Varying five sizes in a column, orphaned captions, and a separated conclusion have distinct evidence',()=>{
 const col=[29,27,27,24,36,26].map((f,j)=>phrase('Paragraph',640,157+j*81,550,f))
 assert.ok(warnings(col).includes('column-rhythm'))
 assert.ok(!warnings(col.map((v,j)=>({...v,fs:j%2?30:35}))).includes('column-rhythm'))
 const pic={type:'picture',x:60,y:140,w:480,h:393}
 const aside={...phrase('A photograph',54,586,483,20),color:'muted',align:'center'}
 assert.ok(warnings([pic,aside]).includes('aside-owner'))
 const captions=[phrase('Noise',600,185,550,26,2),phrase('The test',600,288,550,26,2)]
 assert.ok(warnings([pic,...captions,phrase('A result',600,602,550,33)]).includes('separated-result'))
 assert.ok(!warnings([pic,...captions,phrase('A result',600,405,550,33)]).includes('separated-result'))
})
test('A newly positioned closing title cannot conceal a long procedure, short labels do not count',()=>{
 const old=phrase('First',30,15,1200,40);old.name='Title'
 const last={...old,raw:'Last',x:180,y:85,fs:66}
 const blocks=[1,2,3,4].map(j=>phrase('Run the full procedure with identical devices.',630,100*j,520,28,3))
 const doc={slides:[{},{}]}
 const check=b=>reviewTurns(doc,[{nodes:[old]},{nodes:[last,...b]}])
 assert.ok(check(blocks).some(f=>f.code==='closing-weight'))
 assert.ok(!check(blocks.map(v=>({...v,lines:['label']}))).some(f=>f.code==='closing-weight'))
})
test('Manual image review findings survive polish until a new render replaces them',async()=>{
 const d=doc({title:'First Trial',body:'Check the column.'})
 const dir=await mkdtemp(path.join(os.tmpdir(),'fold-ink-')),source=path.join(dir,'ink.json')
 try{
   await writeFile(source,JSON.stringify({fingerprint:fingerprint(d),version:1,pages:1,findings:['short-column','quantity-break'].map(code=>({code,evidence:code,fix:'Check',page:1,track:'art',priority:'P3'}))}))
   const v=await preparePolish(d,{review:source})
   for(const code of ['short-column','quantity-break']){
     assert.equal(JSON.parse(v.files['polish.json']).remaining.filter(f=>f.code===code).length,1)
     assert.ok(v.files['polish.md'].includes(code))
   }
 }finally{await unlink(source);await rmdir(dir)}
})
