import test from 'node:test'
import assert from 'node:assert/strict'
import {deflateSync} from 'node:zlib'
import {critique,polish} from '../scripts/quality.mjs'
import {inPageReview} from '../scripts/in-page-review.mjs'
import {whitePaperReview} from '../scripts/ink.mjs'
import {planEquation} from '../scripts/equations.mjs'

function png(w,h,paint,channels=3){
  const chunk=(name,data)=>{
    const bytes=Buffer.alloc(data.length+12)
    bytes.writeUInt32BE(data.length);bytes.write(name,4);data.copy(bytes,8)
    let crc=0xffffffff
    for(const c of bytes.subarray(4,-4)){
      crc^=c
      for(let j=0;j<8;j++)crc=(crc>>>1)^(crc&1?0xedb88320:0)
    }
    bytes.writeUInt32BE((crc^0xffffffff)>>>0,bytes.length-4)
    return bytes
  }
  const header=Buffer.alloc(13),stride=w*channels+1,raw=Buffer.alloc(stride*h)
  header.writeUInt32BE(w);header.writeUInt32BE(h,4);header[8]=8;header[9]=channels===3?2:6
  for(let j=0;j<h;j++)for(let i=0;i<w;i++)raw.set(paint(i,j),stride*j+1+channels*i)
  return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',header),
    chunk('IDAT',deflateSync(raw)),chunk('IEND',Buffer.alloc(0))])
}

const data=(paint,ch)=>'data:image/png;base64,'+png(160,100,paint,ch).toString('base64')
const white=[255,255,255],ink=[21,38,46]
const fig=data((x,y)=>x>34&&x<124&&y>30&&y<71?ink:white)
const pic={type:'picture',image:fig,x:54,y:140,w:435,h:272,imageWidth:160,imageHeight:100}
const title={type:'title',rect:[64,40,1152,76],size:42}
const sheet=(extra={},nodes=[])=>inPageReview({slides:[{kind:'spread',...extra}]},[{nodes}],'FFFFFF').map(f=>f.code)
const article=(paper='warm')=>({language:'en',paper,slides:['First reading','Second reading'].map(t=>({
  kind:'spread',title:t,notes:'Look at the center.',parts:[title,{type:'image',media:{src:fig},rect:[75,185,630,390],alt:'Sample'}]
}))})

test('白边按实际显示范围判断，忽略透明、空白和不可读文件',()=>{
  const rim=whitePaperReview('FBF9F4')
  assert.equal(rim(pic),true)
  assert.equal(rim({...pic,crop:[40,32,80,38]}),false)
  assert.equal(rim({...pic,crop:[0,0,160,100],imageWidth:222}),false)
  assert.equal(rim({...pic,image:data(()=>white)}),false)
  assert.equal(rim({...pic,image:data((x,y)=>x>34&&x<124&&y>30&&y<71?[...ink,255]:[...white,0],4)}),false)
  assert.equal(rim({...pic,image:fig.slice(0,90)}),false)
  assert.equal(rim({...pic,zoom:true}),false)
  assert.equal(whitePaperReview('FFFFFF')(pic),false)
})
test('整稿只提示一次白框，不改纸色，不影响首尾',()=>{
  const doc=article(),copy=structuredClone(doc)
  const matches=d=>critique(d).findings.filter(f=>f.code==='figure-paper')
  const out=matches(doc)
  assert.equal(out.length,1)
  assert.deepEqual(out[0].pages,[1,2])
  assert.equal(out[0].priority,'P3')
  assert.ok(!out[0].auto)
  assert.equal(matches(article('white')).length,0)
  polish(doc)
  assert.deepEqual(doc,copy)
  const plans=[{nodes:[pic]},{nodes:[pic]}]
  assert.deepEqual(inPageReview({slides:[{kind:'cover'},{kind:'closing'}]},plans,'FAF8F3'),[])
})
test('有效数字只提醒未交代精度的数列，不能替作者补误差',()=>{
  const rows=[['Batch','Fitted rate'],['A','0.2768'],['B','0.2784']]
  const doc={language:'en',slides:[{kind:'table',title:'Batch estimates',rows,notes:'Read across the rows.'}]}
  const flags=critique(doc).findings.filter(f=>f.code==='reading-precision')
  assert.deepEqual(flags.map(f=>[f.priority,f.track,!!f.auto]),[['P3','logic',false]])
  assert.deepEqual(sheet({rows,notes:'The resolution is 0.0001.'}),[])
  assert.deepEqual(sheet({rows:[rows[0],rows[1],['B','0.2784 ± 0.0001']]}),[])
  assert.deepEqual(sheet({rows:[['A','version'],...rows.slice(1)]}),[])
  assert.deepEqual(sheet({rows:rows.slice(0,2)}),[])
})
test('同级说明使用混杂的字体时才复核，引用和中英文可各自选字',()=>{
  const a={type:'text',name:'Annotation',raw:'The first sample is measured at noon.',x:50,y:123,w:460,h:64,role:'book',font:'Georgia',align:'left',fs:25}
  const b={...a,x:604,font:'Calibri',role:'text',raw:'The second sample is measured at night.'}
  assert.deepEqual(sheet({},[a,b]),['peer-type'])
  for(const d of [{bold:true},{role:a.role},{raw:'“The second sample is measured at night.”'},{raw:'原文保留这段中文说明，以便台下的读者可以对照查阅数据来源。'}])
    assert.deepEqual(sheet({},[a,{...b,...d}]),[])
})
test('同类图像的错位不等于原图比例不同，主次分明时保留',()=>{
  const other={...pic,x:650}
  assert.deepEqual(sheet({},[pic,{...other,y:188}]),['peer-image'])
  for(const delta of [{},{h:200},{w:212,h:134},{x:70,y:390},{zoom:true,y:180}])
    assert.deepEqual(sheet({},[pic,{...other,...delta}]),[])
})
test('同行读数对比字面，不把预留框或分式总高度当字号',()=>{
  const tag={type:'text',name:'Annotation',x:52,y:235,w:168,h:28,fs:22,raw:'Room temperature',lines:['Room temperature']}
  const eq=(expr,size=42)=>planEquation({rect:[241,159,760,180],expr,size,align:'left'},'202024',0)
  assert.deepEqual(sheet({},[tag,eq('1.7 × 10^{-6}')]),['inline-math-size'])
  assert.deepEqual(sheet({},[tag,eq('1.7 × 10^{-6}',24)]),[])
  assert.deepEqual(sheet({},[tag,eq('\\frac{1}{2}')]),[])
  assert.deepEqual(sheet({},[{...tag,y:120},eq('2')]),[])
})
test('只提醒疑似手拼数学，保留合法下标、星级和普通斜线',()=>{
  for(const body of ['1/Λ3/5 = ε5/ε3','20 +15/−6 d','δ = (R/R★)²','x_1 = 5'])
    assert.deepEqual(sheet({body}),['math-text'],body)
  for(const body of ['A ★★ hotel','1/Λ₃/₅ = ε₅/ε₃','20⁺¹⁵₋₆ d','δ ≈ (R/R⋆)²','14/35','Quality ★★★★★'])
    assert.deepEqual(sheet({body}),[],body)
})
test('只提醒两端可直接对读的单侧数值强调，差值可单独标出',()=>{
  const pair=(texts,body='The rate fell from 2.6% to 1.2%.')=>sheet({body,emphasis:texts.map(text=>({target:'body',text,role:'bold'}))})
  assert.deepEqual(pair(['2.6%']),['comparison-weight'])
  assert.deepEqual(pair(['1.2%'],'误差从2.6%到1.2%。'),['comparison-weight'])
  assert.deepEqual(pair(['2.6%','1.2%']),[])
  assert.deepEqual(pair(['1.4 points'],'At 2.6% versus 1.2%, the difference is 1.4 points.'),[])
  assert.deepEqual(pair(['2.6%'],'The new sample reached 2.6%.'),[])
})
test('正负方向不是误差范围，分类指标 precision 也不是精度说明',()=>{
  for(const sign of ['+','−','-']){
    const rows=[['Model','Precision'],['Method_1',sign+'0.1522'],['Method_2',sign+'0.2627']]
    assert.deepEqual(sheet({rows}),['reading-precision'])
    for(const name of ['Annotation','Reading note']){
      assert.deepEqual(sheet({rows},[{type:'text',name,raw:'The resolution is 0.0001.'}]),[])
    }
  }
})
test('自由排版正文按文字对象比较，不跨对象串联强调',()=>{
  const slide={kind:'spread',title:'Measured error',parts:[title,
    {type:'text',text:'The error fell from 4.3% to 2.3%.',rect:[70,260,700,130],size:29},
    {type:'text',text:'Hold the input fixed.',rect:[70,410,700,100],size:28}],
    emphasis:[{target:'part.1',text:'4.3%',role:'bold'},{target:'part.2',text:'input',role:'bold'}],notes:'Compare the two cases.'}
  const flags=()=>critique({language:'en',slides:[slide]}).findings.filter(f=>f.code==='comparison-weight')
  assert.equal(flags().length,1)
  slide.emphasis.push({target:'part.1',text:'2.3%',role:'bold'})
  assert.equal(flags().length,0)
})
test('数学提示覆盖可见读数与对照算式，跳过星级、年份和出处',()=>{
  for(const name of ['Expression','Metric','Finding','Interpretation']){
    assert.deepEqual(sheet({},[{type:'text',name,raw:'20 +15/−6 d'}]),['math-text'])
  }
  assert.deepEqual(sheet({body:'Four ★★★★'}),[])
  assert.deepEqual(sheet({},[{type:'text',name:'Source',raw:'Equation x_1 = 4'}]),[])
  assert.deepEqual(sheet({body:'The period from 2020 to 2021.',emphasis:[{target:'body',text:'2021',role:'number'}]}),[])
})
