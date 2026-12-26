import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {normalize} from '../scripts/model.mjs'
import {plans,inspectPage} from '../scripts/layout.mjs'
import {makePptx,writePlans} from '../scripts/office.mjs'
import {verify} from '../scripts/verify.mjs'
import {previewDocument} from '../scripts/preview.mjs'
import {critique} from '../scripts/quality.mjs'
import {prepareBeats} from '../scripts/beats.mjs'
import {timedSlide} from '../scripts/timing.mjs'
import {makePresentation,checkPresentation} from '../scripts/present.mjs'
import lib from '../vendor/office.cjs'
const {PptxGenJS,JSZip}=lib
const jpg={src:'data:image/jpeg;base64,'+readFileSync(new URL('fixtures/low-rank.jpg',import.meta.url)).toString('base64'),w:2172,h:724}
const parts=()=>[
  {type:'title',rect:[64,22,1140,76],size:40},
  {type:'image',id:'origin',rect:[60,120,520,480],crop:[400,100,1000,500],media:jpg,alt:'Overall view'},
  {type:'zoom',id:'panel',of:'origin',area:[900,150,400,300],rect:[690,132,520,480],alt:'Magnified right panel',guide:'pair'}
]
const title='A Closer View'
const deck=(p=parts(),add={})=>({language:'en',title,slides:[
  {kind:'cover',title,notes:'The starting point.'},
  {kind:'spread',title,parts:p,notes:'Check the smaller region.',...add}]})
const planned=d=>plans(d).pages[1]
const figs=d=>planned(d).nodes.filter(n=>n.type==='picture')
const bounds=g=>[g.x,g.y,g.w,g.h].map(x=>Math.round(x*1e6)/1e6)
const exported=async d=>makePptx(d,PptxGenJS,JSZip)
const spec=ids=>({version:1,pages:[{page:2,title,kind:'reveal',animation_beats:[{cue:'Observe the initial layout.'},{show:ids,cue:'Look closer.'}]}]})
const xmlPath='ppt/slides/slide2.xml'

test('局部跟随裁切、等比拟合和留白，沿用同一原图坐标系',()=>{
  const d=deck(),normal=normalize(d)
  assert.deepEqual(normalize(normal),normal)
  assert.equal(JSON.stringify(normal).split('data:image').length,2)
  const [main,detail]=figs(d)
  assert.deepEqual(bounds(main),[60,230,520,260])
  assert.deepEqual(bounds(detail),[690,177,520,390])
  assert.deepEqual(bounds(detail.marks[0]),[320,256,208,156])
  assert.deepEqual(bounds(detail.marks[1]),bounds(detail))
  assert.equal(detail.zoom.scale,2.5)
  assert.equal(main.image,detail.image)
  assert.deepEqual(inspectPage(planned(d)),[])
  const html=previewDocument(d)
  assert.match(html,/viewBox="900 150 400 300"/)
  assert.equal(html.split(jpg.src).length,2)
  assert.equal((html.match(/<use href="#zoom-src-1"/g)||[]).length,2)
  assert.match(html,/<rect x="320" y="256" width="208" height="156" fill="none"/)
  const report=critique(d)
  assert.ok(report.findings.some(v=>v.code==='zoom-resolution'&&v.page===2))
  assert.equal(report.metrics[1].zooms[0].scale,2.5)
})
test('精确到达 4 个单位间隔或 1.25 倍增益时，浮点尾差不会误报',()=>{
  const p=parts()
  Object.assign(p[1],{rect:[60,120,448,510],crop:[400,100,525,400]})
  Object.assign(p[2],{rect:[512,120,410,510],area:[400,100,120,100]})
  assert.deepEqual(inspectPage(planned(deck(p))),[])
  Object.assign(p[1],{rect:[60,120,340,510],crop:[400,100,500,400]})
  Object.assign(p[2],{rect:[680,120,204,510],area:[400,100,240,100]})
  assert.ok(!critique(deck(p)).findings.some(v=>v.code==='zoom-gain'))
  p[2].rect[2]=202
  assert.ok(critique(deck(p)).findings.some(v=>v.code==='zoom-gain'))
})
test('总览可用主图，有水平余量时先扣除偏移，标注与框选可共存',()=>{
  const p=parts()
  delete p[1].media
  Object.assign(p[1],{rect:[25,120,570,510],crop:[400,25,600,600],marks:[{x:490,y:280,r:40}],locate:{rect:[670,125,300,200],cue:'Read the scale.'}})
  Object.assign(p[2],{area:[670,125,300,200],tone:'ink',guide:'none'})
  const d=deck(p,{image:jpg,alt:'Overall photo'}),[view,inset]=figs(d)
  assert.deepEqual(bounds(view),[55,120,510,510])
  assert.deepEqual(bounds(inset.marks[0]),[284.5,205,255,170])
  assert.deepEqual(bounds(view.locate),bounds(inset.marks[0]))
  assert.equal(planned(d).nodes.filter(v=>v.zoomGuide).length,0)
  assert.equal(view.marks.length,1)
})
test('在上、下、左、右布局中引线始终连接相邻边，不强制一个方向',()=>{
  for(const [a,b,horizontal] of [[[550,160,560,350],[30,160,410,420],true],[[300,360,530,250],[390,111,330,235],false],[[300,100,520,260],[520,367,360,270],false]]){
    const p=parts()
    Object.assign(p[1],{rect:a}); Object.assign(p[2],{guide:'line',rect:b})
    const plan=planned(deck(p)),line=plan.nodes.find(n=>n.zoomGuide),[r,q]=plan.nodes.find(n=>n.zoom).marks
    assert.ok(line)
    if(horizontal){assert.equal(line.x,r.x);assert.equal(line.x2,q.x+q.w)}
    else if(a[1]>b[1]){assert.equal(line.y,r.y);assert.equal(line.y2,q.y+q.h)}
    else{assert.equal(line.y,r.y+r.h);assert.equal(line.y2,q.y)}
  }
})
test('留边只改变局部显示尺寸，引线停在外框，放大倍数按图像尺寸复算',async()=>{
  const p=parts()
  p[2].mat=10
  const d=deck(p),[,detail]=figs(d)
  assert.deepEqual(bounds(detail),[700,184.5,500,375])
  assert.deepEqual(bounds(detail.marks[1]),[690,174.5,520,395])
  assert.equal(detail.zoom.scale,500/208)
  assert.equal(planned(d).nodes.find(n=>n.zoomGuide).x2,690)
  assert.equal((await verify(await exported(d),d,JSZip)).pictures,2)
  for(const mat of [null,'2',-1,25,NaN]){p[2].mat=mat;assert.throws(()=>normalize(deck(p)),/留边/)}
})
test('方向元数据异常的原图不能以错误方向框取局部，即使水平镜像不改变图片尺寸',()=>{
  const p=parts()
  const buf=Buffer.from(jpg.src.split(',')[1],'base64')
  const app=Buffer.from('ffe1002245786966000049492a0008000000010012010300010000000200000000000000','hex')
  const src='data:image/jpeg;base64,'+Buffer.concat([buf.subarray(0,2),app,buf.subarray(2)]).toString('base64')
  p[1].media={...jpg,src}
  assert.throws(()=>normalize(deck(p)),/方向元数据/)
})
test('拒绝图源错配、越界、假放大、循环引用和高风险的覆盖',()=>{
  for(const [delta,re] of [
    [{of:'absent'},/引用/],[{of:'panel'},/引用/],[{of:''},/需要 of/],
    [{area:[400,100,1000,500]},/相同/],[{area:[300,300,450,300]},/可见范围/],
    [{area:[2111,75,100,200]},/超出/],[{area:[901.5,150,10,20]},/整数/],
    [{area:[901,150,3,100]},/框过小/],[{area:[901,151,0,200]},/为空/],
    [{alt:' '},/alt/],[{guide:'arrow'},/guide/],[{guide:null},/guide/],[{tone:'faint'},/颜色/],
    [{crop:[1,2,3,4]},/仅图片/],[{media:jpg},/仅图片/],[{imageSlot:5},/imageSlot/],
    [{scale:3},/只需/],[{rect:[700,132,190,190]},/没有变大/],[{rect:[300,150,600,350]},/覆盖/]
  ]){
    const p=parts();Object.assign(p[2],delta)
    assert.throws(()=>planned(deck(p)),re)
  }
  const p=parts()
  p[1].media={...jpg,w:2171}
  delete p[1].crop
  assert.throws(()=>planned(deck(p)),/原图像素/)
  const q=parts()
  q.push({...q[2],id:'duplicate'})
  assert.throws(()=>planned(deck(q)),/重复展示/)
})
test('穿过第三方图文的引线会被查出，关闭引线可保留成对的定位框',async()=>{
  const p=parts()
  p.push({type:'text',rect:[593,176,82,66],text:'G',size:40})
  assert.match(inspectPage(planned(deck(p))).join(''),/引线经过/)
  await assert.rejects(exported(deck(p)),/引线/)
  p[2].guide='none'
  assert.deepEqual(inspectPage(planned(deck(p))),[])
})
test('PPTX 中总览和局部共享图源，仍可单独编辑，文件复查能识别移动、遮蔽和替图',async()=>{
  const d=deck(),bytes=await exported(d)
  const report=await verify(bytes,d,JSZip)
  assert.equal(report.pictures,2)
  const z=await JSZip.loadAsync(bytes)
  assert.equal(Object.keys(z.files).filter(k=>k.startsWith('ppt/media/')&&!k.endsWith('/')).length,1)
  const xml=await z.file(xmlPath).async('string')
  assert.equal((xml.match(/<p:pic>/g)||[]).length,2)
  assert.equal((xml.match(/<a:srcRect\b/g)||[]).length,2)
  assert.match(xml,/name="Figure 2 region"/)
  const tamper=async(fn,re)=>{
    const altered=fn(xml)
    assert.notEqual(xml,altered)
    z.file(xmlPath,altered)
    await assert.rejects(verify(await z.generateAsync({type:'uint8array'}),d,JSZip),re)
  }
  await tamper(x=>x.replace(/(name="Figure 2 region".*?<a:off x=")\d+/,'$1x'),/位置或尺寸/)
  await tamper(x=>x.replace(/(name="Figure 2 detail".*?)<a:noFill\/>/,'$1<a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill>'),/空心矩形/)
  await tamper(x=>x.replace(/(name="Figure 2".*?<a:srcRect l=")\d+/,'$1x'),/裁切范围/)
  await tamper(x=>x.replace('name="Figure 2 region"','name="Figure 2 detail"'),/放大框/)
  for(const name of ['Figure','Figure 2','Rule'])await tamper(x=>x.replace('name="'+name+'"','name="'+name+'" hidden="1"'),/隐藏/)
  await tamper(x=>x.replace(/(name="Figure 2".*?<a:prstGeom prst=")rect/,'$1ellipse'),/轮廓/)
  await tamper(x=>x.replace(/(name="Rule".*?<a:srgbClr val="[^"]+")\/>/,'$1><a:alpha val="0"/></a:srgbClr>'),/透明/)
  await tamper(x=>x.replace(/(name="Page number".*?<a:off )x="\d+" y="\d+"/,'$1x="5715000" y="1857375"'),/引线经过/)
  await tamper(x=>x.replace(/(name="Figure 2".*?r:embed=")rId\d+/,'$1rId402'),/关联文件/)
})
test('总览必须先出现，局部图、定位框、边框和引线在同一拍揭示，静态终态完整',async()=>{
  const d=deck(),seq=prepareBeats(d,spec(['panel'])),s=seq.byPage.get(2)
  assert.equal(s.states[0].nodes.filter(n=>n.type==='picture').length,1)
  assert.equal(s.states[0].nodes.filter(n=>n.zoomGuide||n.zoom).length,0)
  assert.equal(s.states[1].nodes.filter(n=>n.type==='picture').length,2)
  const base=await JSZip.loadAsync(await exported(d))
  const timed=timedSlide(await base.file(xmlPath).async('string'),seq.native.pages[1],s)
  assert.equal(timed.log.length,5)
  assert.equal(timed.log.filter(n=>n.first).length,1)
  assert.ok(timed.log.every(step=>step.part==='panel'&&step.step===1))
  const frames=await JSZip.loadAsync(await writePlans(seq.frames,PptxGenJS,JSZip))
  assert.equal(((await frames.file(xmlPath).async('string')).match(/<p:pic>/g)||[]).length,1)
  assert.equal(((await frames.file('ppt/slides/slide3.xml').async('string')).match(/<p:pic>/g)||[]).length,2)
  assert.throws(()=>prepareBeats(d,spec(['origin'])),/先展示总览图/)
})
test('预演和打印只嵌入一份完整原图，裁切坐标和放映核验仍可用',async()=>{
  const d=deck(),score=spec(['panel'])
  const files=await makePresentation(d,score,PptxGenJS,JSZip)
  assert.equal(files.html.split(jpg.src).length,2)
  assert.equal((files.html.match(/<use href="#zoom-src-1"/g)||[]).length,5)
  assert.ok((await checkPresentation(d,score,files,PptxGenJS,JSZip)).verified)
})
