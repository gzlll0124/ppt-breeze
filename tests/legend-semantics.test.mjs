import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {normalize} from '../scripts/model.mjs'
import {plans} from '../scripts/layout.mjs'
import {makePptx} from '../scripts/office.mjs'
import {makePresentation,checkPresentation} from '../scripts/present.mjs'
import {verify} from '../scripts/verify.mjs'
import {previewDocument} from '../scripts/preview.mjs'
import {critique,polish} from '../scripts/quality.mjs'
import {figureScopeReview} from '../scripts/figure-evidence.mjs'
import lib from '../vendor/office.cjs'
const {JSZip,PptxGenJS}=lib

const media={src:'data:image/jpeg;base64,'+readFileSync(new URL('fixtures/low-rank.jpg',import.meta.url)).toString('base64')}
const page=(parts=[],notes='Follow the data.',alt='An illustration')=>({kind:'spread',title:'Recorded Signal',notes,parts:[
  {type:'title',rect:[64,31,1152,78],size:42},
  {type:'image',id:'a',media,rect:[64,180,670,450],alt},...parts
]})
const doc=(...slides)=>({language:'en',slides})
const entry=(text,extra={})=>({type:'legend',of:'a',text,symbol:'dot',color:'A15735',size:22,rect:[770,220,440,55],...extra})
const pic={type:'picture',image:'one',partId:'a',x:10,y:130,w:500,h:400}
const note=raw=>({type:'text',name:'Annotation',raw})
const review=(...nodes)=>figureScopeReview([{}],[{nodes}])
const codes=items=>items.map(f=>f.code)

test('方块与柱形在预览和原生分组里同色同形。原图核对记录不进入放映画面',async()=>{
  const d=normalize(doc(page([
    entry('Current',{symbol:'bar',sourceMark:{symbol:'bar',color:'a15735',unit:'PrivateUnit'}}),
    entry('Reference',{symbol:'square',color:'2C68AB',rect:[770,308,440,55]})
  ])))
  assert.deepEqual(normalize(d),d)
  const keys=plans(d).pages[0].nodes.filter(n=>n.type==='legend')
  const [bar,square]=keys.map(n=>n.labels[0].box)
  assert.ok(bar.h>2*bar.w)
  assert.equal(square.h,square.w)
  const html=previewDocument(d)
  for(const b of [bar,square])assert.ok(html.includes('<rect x="'+b.x+'" y="'+b.y+'" width="'+b.w+'" height="'+b.h+'" fill="#'+b.fill+'"/>'))
  const bytes=await makePptx(d,PptxGenJS,JSZip)
  assert.equal((await verify(bytes,d,JSZip)).drawings,2)
  const zip=await JSZip.loadAsync(bytes),path='ppt/slides/slide1.xml',xml=await zip.file(path).async('string')
  assert.doesNotMatch(xml+html,/PrivateUnit/)
  for(const k of keys){
    const b=k.labels[0].box,emu=n=>Math.round(n*9525)
    const shape=xml.split('name="'+k.name+' '+k.symbol+' 1"')[1]?.split('</p:sp>')[0]
    assert.ok(shape?.includes('<a:prstGeom prst="rect">'))
    assert.ok(shape.includes('<a:srgbClr val="'+b.fill+'"/>'))
    assert.ok(shape.includes('<a:ext cx="'+(emu(b.x+b.w)-emu(b.x))+'" cy="'+(emu(b.y+b.h)-emu(b.y))+'"/>'))
    zip.file(path,xml.replace(shape,shape.replace('prst="rect"','prst="ellipse"')))
    await assert.rejects(verify(await zip.generateAsync({type:'uint8array'}),d,JSZip),/图像标注|圈点/)
  }
})

test('方块与竖柱按独立图例的节拍揭示，兼容版也保留可编辑符号和文字',async()=>{
  const d=doc({kind:'cover',title:'Two Series',notes:'Compare the two series.'},page([
    entry('Level',{id:'level',symbol:'bar',sourceMark:{symbol:'bar'}}),
    entry('Reference',{id:'reference',symbol:'square',rect:[770,308,440,55]})
  ]))
  const score={version:1,pages:[{page:2,title:d.slides[1].title,kind:'reveal',animation_beats:[
    {cue:'Locate both series.'},{cue:'Read the bars.',show:['level']},{cue:'Read the squares.',show:['reference']}
  ]}]}
  const out=await makePresentation(d,score,PptxGenJS,JSZip)
  const verified=await checkPresentation(d,score,out,PptxGenJS,JSZip)
  assert.equal(verified.clicks,2)
  const steps=await JSZip.loadAsync(out.steps)
  const frame=i=>steps.file('ppt/slides/slide'+i+'.xml').async('string')
  assert.doesNotMatch(await frame(2),/name="Legend /)
  const first=await frame(3),both=await frame(4)
  assert.match(first,/name="Legend \d+ bar 1"[\s\S]*?>Level</u)
  assert.doesNotMatch(first,/ square 1"|>Reference</u)
  assert.match(both,/name="Legend \d+ square 1"[\s\S]*?>Reference</u)
})

test('原图记录仅允许有限的可选字段。旧稿无此字段时沿用原表达',()=>{
  const withMark=sourceMark=>normalize(doc(page([entry('Signal',{sourceMark})]))).slides[0].parts[2]
  assert.ok(!Object.hasOwn(withMark(undefined),'sourceMark'))
  assert.deepEqual(withMark({color:'a15735',unit:' mW '}).sourceMark,{color:'A15735',unit:'mW'})
  for(const invalid of [null,[],{},'line',{axis:'bottom'},{unit:' '},{unit:'kg\nm'},{unit:'x'.repeat(41)},
    {color:'#123456'},{color:'EFD'},{symbol:'wave'},{symbol:'line',caption:'not shown'}])
    assert.throws(()=>withMark(invalid),/sourceMark/)
})

test('原图符号、线型与颜色逐项对照，冲突合并为可复核意见，避免补画或自动改图',()=>{
  const a=entry('Model',{symbol:'dot',sourceMark:{symbol:'line',color:'00aabb'}})
  const b=entry('Baseline',{symbol:'line',rect:[770,308,440,55],sourceMark:{symbol:'dash'}})
  const d=doc(page([a,b],'Follow the curves.')),before=structuredClone(d)
  const report=critique(d),hits=report.findings.filter(f=>f.code.startsWith('figure-legend'))
  assert.deepEqual(codes(hits),['figure-legend-mark'])
  assert.equal(hits[0].priority,'P2')
  assert.ok(report.tracks.logic.includes(hits[0].id))
  assert.match(hits[0].evidence,/Model.*line → dot.*#00AABB → #A15735.*Baseline.*dash → line/u)
  assert.equal(hits[0].auto,undefined)
  assert.equal(polish(d).doc.slides[0].parts[2].symbol,'dot')
  assert.deepEqual(d,before)
  assert.deepEqual(review(pic,{...a,symbol:'line',color:'00AABB'},{...b,symbol:'dash'}),[])
})

test('双纵轴提示只核对对应图面的可见信息。描述、备注和邻图不能代替映射',()=>{
  const dual={...pic,alt:'A line on the left axis and bars on the right y-axis.'}
  const line=entry('Mass · left axis (kg)',{symbol:'line'})
  const bar=entry('Level · right axis (mm)',{symbol:'bar'})
  const [hit]=review(dual,note('Mass (kg)'),note('Mean (kg/year)'))
  assert.equal(hit.code,'figure-legend-axis')
  assert.equal(hit.priority,'P3')
  assert.match(hit.fix,/系列.*单位/u)
  assert.deepEqual(review(dual,line,bar),[])
  const mixed=review(dual,line,{...bar,of:'b'},{...pic,partId:'b'},note('Level · right axis (mm)'))
  assert.deepEqual(codes(mixed),['figure-legend-axis'])
  assert.equal(mixed[0].where,'图 a')
  assert.doesNotMatch(mixed[0].evidence,/正文/u)
  assert.deepEqual(review({...dual,labels:[{text:'左轴为质量（kg）'},{text:'右轴为水位（mm）'}]}),[])
  assert.deepEqual(review(dual,note('质量读左纵轴（kg），水位读右纵轴（mm）。')),[])
  for(const alt of ['Upper and lower plots share the horizontal axis.','The x and y axes','两图共用横轴','左图与右图各有纵轴'])
    assert.deepEqual(review({...pic,alt}),[])
  for(const alt of ['Dual y-axis chart','Dual-axis chart','双纵轴图','双轴折线图','双 Y 轴对照图'])
    assert.deepEqual(codes(review({...pic,alt})),['figure-legend-axis'])
  const notes='The left axis is in kg. The right axis is in mm.'
  assert.deepEqual(codes(figureScopeReview([{notes}],[{nodes:[pic]}])),['figure-legend-axis'])
  assert.deepEqual(figureScopeReview([{notes}],[{nodes:[pic,{...pic,partId:'b'}]}]),[])
})

test('有原图记录时逐项核对轴和单位，不能用其他系列、相似量级或部分字符冒充',()=>{
  const line=entry('Signal · left axis (mW)',{symbol:'line',sourceMark:{axis:'left',unit:'mW'}})
  const bar=entry('Level · right axis (mm)',{symbol:'bar',sourceMark:{axis:'right',unit:'mm'}})
  assert.deepEqual(review(pic,line,bar),[])
  const [hit]=review(pic,{...line,text:'Signal · right axis (MW)'},bar)
  assert.equal(hit.priority,'P2')
  assert.match(hit.evidence,/左轴.*mW/)
  const two=review({...pic,alt:'Dual y-axis chart'},{...pic,partId:'b'},{...line,of:'b',text:'Signal · right y‑axis (mW)'})
  assert.deepEqual(two.map(f=>[f.where,f.priority]),[['图 b','P2']])
  for(const unit of ['W','MW','mW/s','mWh']){
    const [gap]=review(pic,{...line,text:'Signal · left axis ('+unit+')'},bar)
    assert.equal(gap.code,'figure-legend-axis')
    assert.equal(gap.priority,'P3')
  }
  assert.deepEqual(review(pic,entry('比例，左轴（％）',{sourceMark:{axis:'left',unit:'%'}})),[])
})

test('曲线旁只有圆点时轻提示。明确表示点、点线并列或没有曲线线索时保留',()=>{
  const a=entry('Group A'),b=entry('Group B',{color:'112233'})
  const trend={...pic,alt:'Two response curves'}
  const [hit]=review(trend,a,b)
  assert.equal(hit.code,'figure-legend-trend')
  assert.equal(hit.priority,'P3')
  assert.match(hit.evidence,/Group A.*Group B/u)
  assert.match(hit.fix,/同色短线.*实虚线型.*采样点/u)
  assert.deepEqual(review(trend,{...a,sourceMark:{symbol:'dot'}}),[])
  assert.deepEqual(review(trend,entry('Measured points')),[])
  assert.deepEqual(review(trend,entry('实测点')),[])
  assert.deepEqual(review(trend,a,{...b,symbol:'dash'}),[])
  assert.deepEqual(review(pic,a,b),[])
  assert.deepEqual(review(trend,{...a,of:'b'}),[])
  assert.deepEqual(review({...pic,alt:'Scatter plot'},a,b),[])
  assert.deepEqual(figureScopeReview([{title:trend.alt}],[{nodes:[trend,a,b]}]),[])
})

test('旧稿仅对独图、明确曲线、多色单点同列且各有同行名称的组合轻提示',()=>{
  const dot=(i,color)=>({type:'lattice',id:'item'+i,alt:'Condition '+i,rect:[778,245+80*i,22,22],
    grid:['A'],keys:{A:{shape:'dot',color,label:'Condition '+i}}})
  const label=i=>({type:'text',text:'Condition '+i,rect:[814,230+80*i,340,52],size:26})
  const parts=[dot(0,'784A37'),label(0),dot(1,'4477AD'),label(1)]
  const findings=(p,notes='Follow the colored curves.')=>critique(doc(page(p,notes))).findings.filter(f=>f.code==='figure-legend-trend')
  assert.equal(findings(parts).length,1)
  assert.deepEqual(findings(parts,'Follow the plotted points.'),[])
  assert.deepEqual(findings(parts.slice(0,3)),[])
  assert.deepEqual(findings([dot(0,'4477AD'),...parts.slice(1)]),[])
  assert.deepEqual(findings([{...parts[0],grid:['AA']},...parts.slice(1)]),[])
  assert.deepEqual(findings([{...parts[0],rect:[680,245,22,22]},...parts.slice(1)]),[])
  assert.deepEqual(findings([...parts,{...page().parts[1],id:'other',rect:[64,120,95,48]}]),[])
})

test('跨页只追踪同源、同裁片、同名且唯一的系列。换页内 id、挪位置无碍，重复改色不刷屏',()=>{
  const a=entry('Exposure 1 s',{symbol:'line'}),b={...a,symbol:'dash'}
  const check=(...arr)=>figureScopeReview(arr.map(()=>({})),arr.map(nodes=>({nodes}))).filter(f=>f.code==='figure-legend-shift')
  const [hit]=check([pic,a],[{...pic,partId:'new',x:300},{...b,of:'new'}],[pic,b])
  assert.equal(hit.page,2)
  assert.equal(hit.priority,'P2')
  assert.match(hit.evidence,/第 1 页.*line.*dash/u)
  assert.equal(check([pic,a],[pic,b],[pic,b]).length,1)
  assert.equal(check([pic,a],[{...pic,crop:[0,0,500,400],imageWidth:500,imageHeight:400},{...a,color:'F16544'}]).length,1)
  assert.deepEqual(check([pic,a],[{...pic,crop:[100,0,400,400]},b]),[])
  assert.deepEqual(check([pic,a],[{...pic,image:'other'},b]),[])
  assert.deepEqual(check([pic,a],[pic,{...b,text:'Exposure 2 s'}]),[])
  assert.deepEqual(check([pic,a,b],[pic,b]),[])
  assert.deepEqual(check([pic,a],[pic,{...a,color:a.color.toLowerCase()}]),[])
  assert.deepEqual(check([pic,a],[pic,a]),[])
})
