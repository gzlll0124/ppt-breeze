import test from 'node:test'
import assert from 'node:assert/strict'
import lib from '../vendor/office.cjs'
import {plans} from '../scripts/layout.mjs'
import {intervalProbes,intervalSVG} from '../scripts/interval.mjs'
import {portableInterval} from '../scripts/interval-compat.mjs'
import {intervalInk,intervalMetrics} from '../scripts/interval-ink.mjs'
import {makePptx} from '../scripts/office.mjs'
import {progressiveSlide} from '../scripts/timing.mjs'
import {verify} from '../scripts/verify.mjs'

const {JSZip:Zip,PptxGenJS:Lib}=lib
const file='ppt/slides/slide1.xml'
const deck=(chart={},rect=[67.1,170,1011.7,360])=>({theme:'study',language:'en',slides:[{
  kind:'spread',title:'Rates',notes:'Read the comparison.',
  chart:{type:'interval',title:'Rate',categories:['A','B'],values:[5,95],min:0,max:100,unit:'ms',steps:4,digits:0,
    errors:[5,5],errorLabel:'One SD',band:[0,100],bandLabel:'Range',highlights:[1],...chart},
  parts:[{type:'title',rect:[50,40,1160,70]},{type:'chart',rect}]
}]})
async function render(d){
  const bytes=await makePptx(d,Lib,Zip),z=await Zip.loadAsync(bytes)
  const s=await z.file(file).async('string')
  const check=async next=>{
    z.file(file,next)
    return verify(await z.generateAsync({type:'uint8array'}),d,Zip)
  }
  return {s,check,z}
}
function bounds(s,name){
  const part=s.split('name="'+name+'"')[1].split('</p:sp>')[0]
  const [,x,y,w,h]=part.match(/<a:off x="(-?\d+)" y="(-?\d+)"\/><a:ext cx="(-?\d+)" cy="(-?\d+)"/)
  return {x:+x/9525,y:+y/9525,w:+w/9525,h:+h/9525}
}
const probes=d=>{
  const {pages,t}=plans(d)
  return intervalProbes(pages[0].nodes.find(n=>n.type==='interval'),t)
}

test('直接调用备用分支，朝外的锚点恰在边界或越界时换侧并保留完整宽度',()=>{
  // The normal error-bar planner already checks its side offsets. Exercise
  // the defensive case independently, with a stale offset on each edge.
  const c={title:'Rate',categories:['A','B'],values:[0,100],min:0,max:100,unit:'ms',steps:4,digits:0,band:[20,80]}
  const v={x:60,y:120,w:560,h:330,chart:c},rows=intervalProbes(v,{language:'en'})
  const g={c,colors:{},headW:56,steps:4,bw:411,bh:226,left:104,top:55,tickDigits:0,label:'Range',fraction:n=>n/100}
  const xml='<p:graphicFrame><p:cNvPr id="2" name="Interval plot"/><p:xfrm><a:off x="571500" y="1143000"/>'+
    '<a:ext cx="5334000" cy="3143250"/></p:xfrm><c:chart r:id="rId1"/></p:graphicFrame>'
  for(const delta of [-1,0,1]){
    const stale=[{...rows[0],side:'l',dx:-88-delta},{...rows[1],side:'r',dx:29+delta}]
    const s=portableInterval(xml,v,{},g,stale)
    const a=bounds(s,'Reading 0'),b=bounds(s,'Reading 1')
    assert.ok(a.x>rows[0].x+rows[0].rad&&b.x+b.w<rows[1].x-rows[1].rad)
    assert.ok(Math.abs(a.w-rows[0].width)<.001&&Math.abs(b.w-rows[1].width)<.001)
  }
  for(const width of [-1,0,1,NaN,Infinity])
    assert.throws(()=>portableInterval(xml,v,{},g,[{...rows[0],width},rows[1]]),/点图/)
})

function narrow(h,values=[500,800]){
  const d=deck({values,max:1000,digits:4,unit:'毫克每立方米',steps:2},[70,170,452,h])
  delete d.slides[0].chart.errors
  delete d.slides[0].chart.errorLabel
  return d
}

test('窄参考带图的长单位移到点上方，不挤占类别列，行高不足时明确提示',async()=>{
  const d=narrow(360),{s,check}=await render(d)
  for(const row of probes(d)){
    const b=bounds(s,'Reading '+row.i)
    assert.ok(Math.abs(b.w-row.width)<.001&&b.x>=row.x0&&b.x+b.w<=522.001)
    assert.ok(b.y>=row.y-row.step/2&&b.y+b.h<row.y-row.rad)
    assert.ok(s.includes('<a:t>'+row.label+'</a:t>'))
  }
  assert.equal((await check(s)).workbooks,1)
  await assert.rejects(render(narrow(220)),/读数没有足够空间/)
  // With the same short rows, a full-width left label can use the gap
  // between category text and plot without overlapping either category.
  const edge=narrow(220)
  edge.slides[0].chart.values=[0,1000]
  edge.slides[0].chart.highlights=[]
  const right=probes(edge)[1],valid=await render(edge)
  const category=bounds(valid.s,'Category 1'),reading=bounds(valid.s,'Reading 1')
  assert.ok(reading.x>=category.x+category.w&&reading.x<right.x0)
  assert.ok(Math.abs(reading.w-right.width)<.001)
  assert.equal((await valid.check(valid.s)).workbooks,1)
})

test('无逐点误差时，换侧、上移及贴边偏移在原生图、兼容图、预览和投影取样中一致',async()=>{
  const key='ppt/charts/chart1.xml'
  for(const [values,sides] of [[[125,970],['r','l']],[[500,800],['t','t']],[[500,935],['t','t']]]){
    const d=narrow(360,values),{s,z,check}=await render(d)
    const {pages,t}=plans(d),v=pages[0].nodes.find(n=>n.type==='interval')
    const rows=intervalProbes(v,t),ink=intervalMetrics([v],t),svg=intervalSVG(v,t)
    const native=await z.file(key).async('string')
    const labels=native.match(/<c:ser>.*?<\/c:ser>/)[0].match(/<c:dLbl>.*?<\/c:dLbl>/g)
    const boxes=rows.map(r=>bounds(s,'Reading '+r.i))
    assert.deepEqual(rows.map(r=>r.side),sides)
    assert.deepEqual(ink.map(r=>[r.side,r.dx]),rows.map(r=>[r.side,r.dx]))
    for(const {i,x,y,rad,label,side,dx} of rows){
      const b=boxes[i],top=side==='t',right=side==='r'
      const anchor=top?'middle':right?'start':'end'
      const text=svg.match(/<text [^>]*>[^<]*<\/text>/g).find(q=>q.endsWith('>'+label+'</text>'))
      const [,sx,sy]=text.match(/<text x="([^"]+)" y="([^"]+)"/)
      assert.ok(text.includes('text-anchor="'+anchor+'"'))
      const expected=top?x+dx:x+dx+(right?1:-1)*(rad+8)
      assert.ok(Math.abs(+sx-expected)<.001&&Math.abs(+sy-(top?y-rad-10:y+7.6))<.001)
      assert.ok(Math.abs(b.x+(top?b.w/2:right?0:b.w)-expected)<.001)
      assert.ok(labels[i].includes('<c:dLblPos val="'+side+'"/>'))
      const size=labels[i].match(/<c:w val="([^"]+)"\/><c:h val="([^"]+)"\/>/)
      assert.ok(size&&Math.abs(+size[1]*v.w-b.w)<.001&&Math.abs(+size[2]*v.h-30)<.001)
      assert.ok(labels[i].includes('wrap="none"'))
      assert.ok(labels[i].includes('<a:pPr algn="'+(top?'ctr':right?'l':'r')+'">'))
      const factor=Number(labels[i].match(/<c:x val="([^"]+)"/)?.[1]||0)
      assert.ok(Math.abs(factor*v.w-dx)<.001)
    }
    // A narrow swatch near the left edge of a shifted reading must land
    // inside the sampling window even when it is far from the marker.
    const points=(x,y)=>ink.some(p=>Math.hypot(x-p.x,y-p.y)<p.rad)
    const text=(x,y)=>boxes.some(b=>Math.abs(x-b.x-9)<3&&Math.abs(y-b.y-b.h/2)<3)
    assert.deepEqual(intervalInk((x,y)=>points(x,y)||text(x,y),ink,1).blank.readings,[])
    assert.deepEqual(intervalInk(points,ink,1).blank.readings,[1,2])
    assert.equal((await check(s)).workbooks,1)
    d.slides[0].chart.intervalMode='native'
    const single=await render(d)
    assert.equal(await single.z.file(key).async('string'),native)
    assert.equal((await single.check(single.s)).workbooks,1)
    single.z.file(key,native.replace(/<c:dLblPos val="[rt]"\/>/,'<c:dLblPos val="l"/>'))
    await assert.rejects(single.check(single.s),/数值标签/)
  }
})

test('原生图表为长类目保留完整宽度，禁止只改某一项的宽度或换行',async()=>{
  const d=narrow(375,[100,900]),s=d.slides[0]
  s.chart.categories=['Prior intervention','Current intervention']
  s.chart.unit='mL/L'
  s.parts[1].rect[2]=640
  const {z,check,s:slide}=await render(d),key='ppt/charts/chart1.xml'
  const native=await z.file(key).async('string')
  const series=native.match(/<c:ser>.*?<\/c:ser>/g)
  assert.equal((series[1].match(/wrap="none"/g)||[]).length,2)
  assert.equal((await check(slide)).workbooks,1)
  for(const replaced of [native.replace('wrap="none"','wrap="square"'),
    native.replace(/(<c:dLbl>.+?<c:w val=")[^"]+/, '$1'+'0.002')]){
    z.file(key,replaced)
    await assert.rejects(check(slide),/数值标签|坐标|原生图表/)
  }
})

test('参考带、网格、端帽与读数可共用绘图区，切换动画的备用节点不计入图形',async()=>{
  const d=deck({},[60.01,170,1011.17,360]),{s,check}=await render(d)
  const label=bounds(s,'Range label'),group=bounds(s,'Interval plot')
  assert.equal(Math.round((label.x+label.w-group.x-group.w)*9525),1)
  const animated=progressiveSlide(s,300)
  assert.equal((animated.match(/<mc:AlternateContent /g)||[]).length,2)
  const result=await check(animated)
  assert.deepEqual([result.drawings,result.nativeCharts,result.workbooks],[0,1,1])
  for(const row of probes(d)){
    const b=bounds(s,'Reading '+row.i)
    assert.ok(Math.abs(b.w-row.width)<.001)
    assert.ok(row.side==='r'?b.x>row.right:b.x+b.w<row.left)
  }
})

test('贴右边缘的最外层严格贴齐，子形状允许 1 EMU 取整差，超过仍拒绝',async()=>{
  const {s,check}=await render(deck({},[60.04,170,1219.96,360]))
  const label=bounds(s,'Range label')
  assert.equal(Math.round((label.x+label.w)*9525),12192001)
  assert.equal((await check(s)).nativeCharts,1)
  const tooWide=s.replace(/(name="Range label".*?<a:ext cx=")(\d+)/,(_,pre,num)=>pre+(+num+1))
  await assert.rejects(check(tooWide),/元素越界/)
})

test('数据跨度过大使非零区间舍入到零 EMU 时拒绝导出，不人为加宽参考带或误差棒',async()=>{
  for(const band of [true,false]){
    const d=deck({max:1e12,values:[1e11,2e11],steps:2,band:[1,2],errors:[1,1]})
    const c=d.slides[0].chart
    if(band){delete c.errors;delete c.errorLabel}
    else{delete c.band;delete c.bandLabel}
    await assert.rejects(render(d),band?/点图兼容图形尺寸过小 Reference range/:/点图兼容图形尺寸过小 Interval 0/)
  }
})

test('独立校验备用形状的尺寸、画布、所属分组和分组坐标，再核对源数据',async()=>{
  const {s,check}=await render(deck())
  for(const [pattern,value,reason] of [
    [/(name="Reading 0".*?<a:ext cx=")\d+/,'-1',/点图兼容图形.*尺寸.*Reading 0/],
    [/(name="Reading 0".*?<a:ext cx=")\d+/,'0',/点图兼容图形.*越界.*Reading 0/],
    [/(name="Estimate 1".*?<a:off x=")\d+/,'12192000',/点图兼容图形.*越界.*Estimate 1/],
    [/(name="Lower cap 0".*?<a:off x="\d+" y=")\d+/,'6858000',/点图兼容图形.*越界.*Lower cap 0/],
    [/(name="Reading 1".*?<a:off x=")\d+/,'0',/点图兼容图形.*分组内元素.*Reading 1/],
    [/(<mc:Fallback>.*?<a:chOff x=")\d+/,'1',/点图兼容图形.*分组坐标/],
    [/(<mc:Fallback>.*?<a:ext cx=")\d+/,'12192000',/点图兼容图形.*越界.*Interval plot/]
  ]){
    const next=s.replace(pattern,(_,prefix)=>prefix+value)
    assert.notEqual(next,s)
    await assert.rejects(check(next),reason)
  }
  await assert.rejects(check(s.replace('5 ± 5 ms','6 ± 5 ms')),/与源数据不一致/)
})

test('检查其余备用分支和嵌套分组，额外的图表副本仍须拒收',async()=>{
  const {s,check}=await render(deck())
  const [ac]=s.match(/<mc:AlternateContent .*?<\/mc:AlternateContent>/)
  const group=ac.split('<mc:Fallback>')[1].split('</mc:Fallback>')[0]
  const bad=group.replace(/(name="Reading 1".*?<a:off x=")\d+/,(_,prefix)=>prefix+'12192000')
  for(const next of [s.replace(ac,()=>ac+ac.replace(group,()=>bad)),
    s.replace('</p:grpSp>',()=>bad+'</p:grpSp>')])
    await assert.rejects(check(next),/点图兼容图形.*越界.*Reading 1/)
  await assert.rejects(check(s.replace(ac,()=>ac+ac)),/点图/)
})
