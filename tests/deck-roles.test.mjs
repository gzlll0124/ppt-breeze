import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import lib from '../vendor/office.cjs'
import {compileStory} from '../scripts/editor.mjs'
import {normalize} from '../scripts/model.mjs'
import {plans} from '../scripts/layout.mjs'
import {comparisonProblems} from '../scripts/comparisons.mjs'
import {previewDocument} from '../scripts/preview.mjs'
import {makePptx} from '../scripts/office.mjs'
import {verify} from '../scripts/verify.mjs'
import {critique} from '../scripts/quality.mjs'
import {makePresentation,checkPresentation} from '../scripts/present.mjs'
import {prepareBeats} from '../scripts/beats.mjs'
const {JSZip,PptxGenJS}=lib
const asset=async f=>JSON.parse(await readFile(new URL('./fixtures/'+f+'.json',import.meta.url),'utf8'))
const paper=async()=>compileStory(await asset('willow.story'))
const pack=async d=>makePptx(d,PptxGenJS,JSZip)
const zip=async bytes=>JSZip.loadAsync(bytes)
const zfile=async(z,f)=>z.file(f).async('string')
test('同一组位置在两页出现，移动、尺寸差异不报警，错换色义或形状提醒',async()=>{
 const d=await paper(),pick=d=>critique(d).findings.filter(f=>f.code==='legend-shift')
 const keys=d.slides[2].parts.find(p=>p.type==='lattice').keys
 keys.D.scale=.85
 assert.equal(pick(d).length,0)
 keys.D.color=keys.M.color
 assert.equal(pick(d)[0].page,3)
 const ref=await paper()
 for(const i of [0,2])ref.slides[i].parts.find(p=>p.type==='lattice').subject='The same device'
 ref.slides[0].parts.find(p=>p.type==='lattice').keys.M.shape='diamond'
 assert.equal(pick(ref)[0].track,'art')
})
test('同源图例、实际数量、位置、图例类别及电子稿无障碍文字',async()=>{
 const d=await paper(),v=plans(d).pages[2].nodes.filter(v=>v.type==='lattice')
 assert.deepEqual(v.map(n=>n.dots.length),[101,1,1,1])
 assert.equal(v[0].edges.length,168)
 assert.deepEqual(v.slice(1).map(n=>n.dots[0].shape),['dot','square','diamond'])
 assert.match(previewDocument(d),/49 data sites/)
 const map=d.slides[2].parts.find(n=>n.type==='lattice')
 map.keys.D.count=51
 assert.throws(()=>normalize(d),/实际数量 49/)
 map.keys.D.count=49
 d.slides[2].parts.find(p=>p.type==='key').item='X'
 assert.throws(()=>normalize(d),/图例缺少/)
})
test('英文倍数核对原生图表，拒绝截取别的倍数和把总量当增量',async()=>{
 const s=(await paper()).slides[6]
 for(const body of ['2.4 times as long','A 2.4× ratio','Grew to 2.4 times the reference'])
   assert.deepEqual(comparisonProblems({...s,body}),[])
 for(const body of ['2.4 times more','increased by 2.4 times','12.4 times as long','2.45 times as long','2.4 times shorter','fell to 2.4 times','2.4×3','2.4%']){
   assert.ok(comparisonProblems({...s,body}).length,body)
 }
 const alt=structuredClone(s)
 alt.chart.values[2]=280
 assert.deepEqual(comparisonProblems(alt),[]) // 280 / 119 rounds to 2.4, too.
 alt.chart.values[2]=270
 assert.ok(comparisonProblems(alt).length)
})
test('两种用途在同进程重建，英文公式、图表、表头、备注与图例均可核对',async()=>{
 for(const [f,count] of [['willow',9],['theater',5]]){
   const d=compileStory(await asset(f+'.story')),b=await pack(d),report=await verify(b,d,JSZip),z=await zip(b)
   assert.equal(report.slides,count)
   assert.equal(report.notes,count)
   if(f==='willow'){
     assert.equal(report.nativeEquations,5)
     assert.equal(report.nativeCharts,2)
     assert.equal(report.nativeTables,2)
     const notes=await zfile(z,'ppt/notesSlides/notesSlide2.xml')
     assert.doesNotMatch(notes,/来源|讲稿/)
     assert.match(await zfile(z,'ppt/slides/slide1.xml'),/<a:gradFill/)
     assert.match(await zfile(z,'ppt/slides/slide4.xml'),/<a:stCxn /)
   }else{
     const chart=await zfile(z,'ppt/charts/chart1.xml')
     assert.match(chart,/typeface="STZhongsong"/)
     assert.match(chart,/typeface="Microsoft YaHei"/)
     assert.match(chart,/typeface="Segoe UI"/)
     assert.match(chart,/<c:spPr><a:noFill\/><a:ln><a:noFill\/><\/a:ln><\/c:spPr><\/c:plotArea>/)
   }
 }
})
test('换工作稿数据字形后两张图表继承，表格字形也重验',async()=>{
 const d=await paper()
 d.faces.data='Arial'
 const b=await pack(d),z=await zip(b)
 await verify(b,d,JSZip)
 for(const k of [1,2])assert.match(await zfile(z,'ppt/charts/chart'+k+'.xml'),/typeface="Arial"/)
})
test('背景、图例、点类型与表头字号被篡改时拒收',async()=>{
 const d=await paper(),b=await pack(d)
 for(const [i,match,change,r] of [
  [1,'ang="0" scaled="0"','ang="100" scaled="0"',/渐变/],
  [3,'prst="diamond"','prst="ellipse"',/点阵图/],
  [3,'name="Data qubit"','name="Unrelated"',/点阵图/],
  [5,/(<a:tbl>[\s\S]*?<a:rPr\b[^>]*\bsz=")\d+"/,'$1'+'900"',/表格字号/]
 ]){
   const z=await zip(b),f='ppt/slides/slide'+i+'.xml',original=await zfile(z,f),edited=original.replace(match,change)
   assert.notEqual(edited,original)
   z.file(f,edited)
   await assert.rejects(verify(await z.generateAsync({type:'nodebuffer'}),d,JSZip),r)
 }
})
test('英文点击提示、图组和最后一拍相符，放映稿与工作簿一起验证',async()=>{
 const d=await paper(),score=await asset('willow.beats')
 const demo=prepareBeats(d,score)
 assert.deepEqual([demo.report.animated,demo.report.clicks,demo.report.physical],[3,6,15])
 assert.match(demo.native.d.slides[1].notes,/\[On entry\].*\n\[Click 1\]/)
 const result=await makePresentation(d,score,PptxGenJS,JSZip)
 assert.ok((await checkPresentation(d,score,result,PptxGenJS,JSZip)).verified)
 assert.match(result.html,/Next slide/)
 assert.doesNotMatch(result.html,/下一步|点击 \d|上一步/)
})
