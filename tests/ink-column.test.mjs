import test from 'node:test'
import assert from 'node:assert/strict'
import {deflateSync} from 'node:zlib'
import {critique} from '../scripts/quality.mjs'
import {rightColumn,inspectInk,compareInk} from '../scripts/ink.mjs'

// Draw only the visible strokes. The same geometry can hold different
// type, a longer expression, or a shorter column in the exported frame.
function png(rects,scale=1){
  const w=1280*scale,h=720*scale,raw=Buffer.alloc((w+1)*h)
  for(const [x,y,width,height] of rects)for(let j=y*scale;j<(y+height)*scale;j++){
    for(let i=x*scale;i<(x+width)*scale;i++)if(i%(16*scale)<10*scale)raw[j*(w+1)+i+1]=1
  }
  const chunk=(key,data)=>{
    const b=Buffer.alloc(12+data.length)
    b.writeUInt32BE(data.length);b.write(key,4);data.copy(b,8)
    let crc=0xffffffff
    for(const c of b.subarray(4,-4)){
      crc^=c
      for(let k=0;k<8;k++)crc=crc&1?0xedb88320^(crc>>>1):crc>>>1
    }
    b.writeUInt32BE((crc^0xffffffff)>>>0,b.length-4)
    return b
  }
  const head=Buffer.alloc(13)
  head.writeUInt32BE(w);head.writeUInt32BE(h,4);head[8]=8;head[9]=3
  return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',head),
    chunk('PLTE',Buffer.from([255,255,255,21,55,72])),chunk('IDAT',deflateSync(raw)),chunk('IEND',Buffer.alloc(0))])
}
const title={type:'title',rect:[58,38,1160,80],size:48}
const side={type:'lattice',rect:[58,178,600,426],alt:'Measurements',id:'data',
  grid:['aaaa','aaaa','aaaa'],keys:{a:{label:'Sample',color:'215274'}}}
const text=(y,w=450)=>({type:'text',text:'Measured result',rect:[728,y,w,46],size:26})
const formula=(y,h)=>({type:'equation',align:'left',expr:'\\frac{x}{y}=z',rect:[728,y,440,h],size:28})
const blocks=[text(204),formula(266,104),text(396,464),formula(476,176)]
function metric(parts){
  const page={kind:'spread',title:'Two Independent Observations',parts:[title,side,...parts]}
  const r=critique({language:'en',slides:[page,page]})
  assert.equal(r.metrics.length,2)
  assert.equal(r.metrics[0].rightColumn,undefined)
  assert.ok(!r.findings.some(f=>f.code==='short-column'))
  return r.metrics[1].rightColumn
}
const art=[[66,58,562,40],[64,186,584,408]]
const mixed=(bottom=630,extent=162)=>[...art,[728,214,218,24],[728,280,160,24],
  [728,332,146,22],[728,406,256,24],[728,bottom-68,extent,22],[728,bottom-22,146,22]]
const inspect=(rects,column,scale)=>inspectInk(png(rects,scale),[],undefined,undefined,column)
const hits=frame=>compareInk([null,frame]).candidates

test('同一组文字框中，以最长可见笔迹和公式字底判断右栏留白',()=>{
  const column=metric(blocks)
  assert.ok(column)
  assert.doesNotMatch(JSON.stringify(column),/Measured|Observations|frac|Sample/)
  for(const scale of [.5,1,1.5]){
    const frame=inspect(mixed(),column,scale),c=frame.rightColumn
    assert.equal(c.equations,2)
    assert.ok(Math.abs(c.right-296)<10&&Math.abs(c.bottom-90)<4)
    const [note]=hits(frame)
    assert.equal(note.code,'short-column')
    assert.equal(note.priority,'P3')
    assert.ok(!note.auto)
    assert.match(note.evidence,/公式.*距右边.*距下边/)
  }
  assert.deepEqual(hits(inspect(mixed(536),column)),[])
  assert.deepEqual(hits(inspect(mixed(630,410),column)),[])
  assert.deepEqual(hits(inspect(mixed().slice(2),column)),[])
  assert.deepEqual(hits(inspect(mixed(),column,.25)),[])
  assert.deepEqual(hits(inspect(mixed(),undefined)),[])
})

test('短说明对比同页实机标题，单句、正常字高和短末行不作整栏判断',()=>{
  const parts=[text(272),text(324),text(376)],column=metric(parts)
  const lines=h=>parts.map((p,i)=>[728,p.rect[1]+10,[268,202,128][i],h])
  const frame=inspect([...art,...lines(14)],column)
  assert.equal(frame.rightColumn.lines,3)
  assert.match(hits(frame)[0].evidence,/3 行.*标题/)
  assert.deepEqual(hits(inspect([...art,...lines(24)],column)),[])
  assert.deepEqual(hits(inspect([...art,...lines(14).slice(0,2)],metric(parts.slice(0,2)))),[])
  assert.deepEqual(hits(inspect([...art,...lines(14),[728,282,430,14]],column)),[])
})

test('居中、图例、跨栏结论和错落的说明保留原设计',()=>{
  assert.equal(metric(blocks.map(v=>({...v,align:'center'}))),undefined)
  assert.equal(metric([...blocks,{type:'key',of:'data',item:'a',rect:[694,218,18,18]}]),undefined)
  assert.equal(metric([...blocks,{...text(656),rect:[64,656,1150,40]}]),undefined)
  assert.equal(metric([{...text(204),rect:[780,204,410,46]},...blocks.slice(1)]),undefined)
  assert.equal(rightColumn([]),undefined)
})

test('整栏和旧的短段线索只提示一次。优先保留定位到读数或溢出的线索',()=>{
  const frame=inspect(mixed(),metric(blocks))
  const a={x:728,width:446,part:2,ends:[.52,.41],fs:26}
  const codes=b=>hits({...frame,lines:[a,b]}).map(c=>c.code)
  assert.deepEqual(codes({...a,part:4}),['short-column'])
  assert.deepEqual(codes({...a,manual:true,quantityBreak:{line:0,need:.1}}),['quantity-break'])
  assert.deepEqual(codes({...a,nativeWrap:true,estimated:1}),['wrap-height'])
  assert.deepEqual(codes({...a,nativeWrap:true,estimated:2,ends:[.62,.12]}),['short-tail'])
})

test('仅跳过确认的封面说明与署名，仍核对封面间距和溢出',()=>{
  const credits={x:64,width:542,manual:true,ends:[.73,.52],fs:24,coverText:true}
  const opening={gap:20,lines:2,lead:36,spaceBelow:112}
  const codes=lines=>compareInk([{opening,lines}]).candidates.map(c=>c.code)
  assert.deepEqual(codes([credits]),['cover-spacing'])
  assert.deepEqual(codes([credits,credits]),['cover-spacing'])
  assert.deepEqual(codes([{...credits,nativeWrap:true,estimated:1}]),['cover-spacing','wrap-height'])
  assert.deepEqual(codes([{...credits,coverText:undefined}]),['cover-spacing','short-paragraph'])
  assert.deepEqual(hits({lines:[credits]}).map(c=>c.code),['short-paragraph'])
})

test('封面另有短段时逐框核对，右栏和署名同栏的正文都保留提示',()=>{
  const box=(text,y,size,x=64)=>({type:'text',text,size,rect:[x,y,520,text.includes('\n')?84:36]})
  for(const x of [704,64]){
    const parts=[{...title,role:'display',rect:[64,66,540,94]},
      box('A reading\nat two sites',182,28),box('Field Survey\nResearch Team',338,24),
      box('Field Notes, 2021',426,22),box('Measurements show\na stable temperature.',x===64?496:338,24,x)]
    const draft={language:'en',slides:[{kind:'spread',title:'Readings',parts}]}
    const {opening,prose}=critique(draft).metrics[0]
    const strokes=prose.flatMap(a=>[0,1].map(i=>[a.x,Math.round(a.y+a.h*i/2)+6,248+i*48,16]))
    const page=png([[64,96,286,36],...strokes])
    const frame=inspectInk(page,prose,opening)
    assert.deepEqual(frame.lines.filter(a=>a.coverText).map(a=>a.part),[1,2])
    const notes=compareInk([frame]).candidates.filter(a=>a.code.startsWith('short-'))
    assert.deepEqual(notes.map(a=>[a.code,a.where]),[['short-paragraph','正文 part.4']])
    assert.doesNotMatch(JSON.stringify([opening,frame]),/Research Team|Measurements|Field Notes/)
    parts[3].text='Further reading'
    assert.equal(critique(draft).metrics[0].opening.byline,undefined)
    parts[3].text='Field Notes, 2021'
    parts[2].text='Measurements show\na stable temperature.'
    assert.equal(critique(draft).metrics[0].opening.byline,undefined)
  }
})
