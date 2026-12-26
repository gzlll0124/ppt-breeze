import test from 'node:test'
import assert from 'node:assert/strict'
import {deflateSync} from 'node:zlib'
import {inspectInk,compareInk,strip,readingBox} from '../scripts/ink.mjs'
import {getSurface,colorAt,parseSurface,backgroundSVG} from '../scripts/surface.mjs'
import {propose} from '../scripts/try-type.mjs'
import {normalize} from '../scripts/model.mjs'
import {plans} from '../scripts/layout.mjs'
import {critique} from '../scripts/quality.mjs'
import {compileStory} from '../scripts/editor.mjs'
import {familyName} from '../scripts/voices.mjs'

function chunk(name,p){
 const b=Buffer.alloc(12+p.length);b.writeUInt32BE(p.length,0);b.write(name,4);p.copy(b,8)
 let crc=0xffffffff
 for(const item of b.subarray(4,-4)){
   crc^=item
   for(let j=0;j<8;j++)crc=(crc&1)?0xedb88320^(crc>>>1):crc>>>1
 }
 b.writeUInt32BE((crc^0xffffffff)>>>0,b.length-4)
 return b
}
function image(fill,palette=null,extra=0){
 const w=320,h=180,stride=1+w*(palette?1:3),p=Buffer.alloc(h*stride+extra)
 for(let j=0;j<h;j++)for(let i=0;i<w;i++)p.set(fill(i,j),stride*j+1+i*(palette?1:3))
 const header=Buffer.alloc(13);header.writeUInt32BE(w);header.writeUInt32BE(h,4)
 header[8]=8;header[9]=palette?3:2
 return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',header),...(palette?[chunk('PLTE',Buffer.from(palette.flat()))]:[]),chunk('IDAT',deflateSync(p)),chunk('IEND',Buffer.alloc(0))])
}
const white=[255,255,255],navy=[18,40,78],red=[173,26,28]
const page=fill=>inspectInk(image(fill))
const paper=page(()=>white),deep=page(()=>navy)
test('按转场判断，一个深色中插、暗色整稿、同色提亮与小红字分开处理',()=>{
 const half=page(x=>x<143?navy:white),small=page((x,y)=>x<110&&y<20?red:white),wash=page(x=>[255-x/9,255-x/13,255])
 const hot=page(x=>x>200?red:white)
 const peek=compareInk([paper,deep,paper])
 assert.equal(peek.candidates.length,1)
 assert.equal(peek.candidates[0].page,2)
 assert.match(peek.candidates[0].where,/1 → 2 → 3/)
 assert.equal(compareInk([deep,deep,deep]).candidates.length,0)
 assert.equal(compareInk([paper,wash,paper,small]).candidates.length,0)
 assert.equal(compareInk([paper,half,paper]).candidates.length,1)
 assert.equal(compareInk([paper,hot,paper]).candidates.length,1)
 assert.match(strip(peek),/href="#p2"/)
})
test('Rendered line ends detect a column of short paragraphs but ignore a single deliberate stop',()=>{
 const area=y=>({x:664,y,w:400,h:84,lines:2,manual:true,part:y/100})
 const png=image((x,y)=>x>=166&&x<234&&[52,62,77,87].some(k=>Math.abs(y-k)<=2)?navy:white)
 const a=inspectInk(png,[area(190),area(290)])
 assert.equal(a.lines.length,2)
 assert.ok(a.lines[0].ends.every(n=>n>.60&&n<.72))
 assert.ok(compareInk([a]).candidates.some(c=>c.code==='short-column'))
 assert.equal(compareInk([inspectInk(png,[area(190)])]).candidates.length,0)
 assert.equal(inspectInk(image(()=>white),[area(190),area(290)]).lines,undefined)
})
test('Windows 索引色、超限解压和缺页不误判',()=>{
 const indexed=inspectInk(image((x,y)=>[x<164?1:0],[white,navy]))
 assert.ok(indexed.dark>.46&&indexed.dark<.56)
 assert.equal(inspectInk(image(()=>[3],[white,navy])),null)
 assert.equal(inspectInk(image(()=>red,null,2)),null)
 assert.equal(inspectInk(Buffer.alloc(0)),null)
 assert.equal(compareInk([paper,null,deep]).candidates.length,0)
 assert.equal(strip(compareInk([null])), '')
})
test('两个有间距的区域估计相对落墨偏移，连续画面不强切两栏',()=>{
 const paint=(x,y)=>((x>30&&x<123&&y>55&&y<88)||(x>183&&x<284&&y>82&&y<115))?navy:white
 const c=page(paint).columns
 assert.ok(c.difference>88&&c.difference<116)
 assert.equal(page((x,y)=>y>55&&y<70?navy:white).columns,undefined)
})
test('渐变范围、方向和单色输出，单页能取消全局背景',()=>{
 const s=parseSurface({color:'#003366',edge:'bottom',span:.5,strength:.5})
 const p=getSurface(s,'FFFFFF')
 assert.equal(colorAt(p,.3,.5),'FFFFFF')
 assert.equal(colorAt(p,.2,1),'8099B3')
 const mono=getSurface(s,'FFFFFF',true)
 assert.equal(new Set(mono.end.match(/../g)).size,1)
 assert.doesNotMatch(backgroundSVG({surface:p},'a" onload="evil'),/ onload=/)
 for(const t of [{...s,edge:'corner'},{...s,strength:2},{color:'red'},{color:'123456',span:0},{...s,arbitrary:1}])assert.throws(()=>parseSurface(t))
 const {pages}=plans({version:1,title:'测试',theme:'study',surface:s,slides:[{title:'题目',body:'入口'},{title:'第二张',body:'读数',surface:false}]})
 assert.equal(pages[0].surface.end,p.end);assert.equal(pages[1].surface,undefined)
})
test('本机试字不读取文件路径，按脚本和用途选择，继承数字',()=>{
 const d={slides:[{title:'Teaching'}],faces:{data:'Segoe UI'}}
 for(const name of ['url(evil)','C:/test','a"','monospace','@file','sans-serif','a;b'])assert.throws(()=>familyName(name))
 const a=propose(d,new Set(['Georgia']),[{latin:{title:'Georgia'}},{latin:{body:'Georgia'}},{latin:{cover:'Unknown'}}])
 assert.equal(a.available[0].faces.data,'Segoe UI')
 assert.deepEqual(a.skipped[0].absent,['Unknown'])
 assert.throws(()=>normalize({...d,language:'auto'}))
 assert.throws(()=>propose(d,new Set(['Not installed'])))
})
const slide=parts=>({kind:'spread',claim:'Where to look',evidence:{parts:[{type:'title',rect:[60,40,1120,78],size:48},...parts]}})
test('局部数字权重、同色深底对比与编号阅读任务区分，均不触发自动改稿',()=>{
 const check=(txt,bg=false)=>{
  const s=slide([{type:'text',text:txt,role:'number',rect:[350,430,865,127],size:44}])
  s.evidence.surface=bg
  return critique(compileStory({title:'Reader',pages:[s]})).findings
 }
 const cue=check('84%').find(n=>n.code==='numeric-weight')
 assert.equal(cue.track,'art');assert.ok(!cue.auto)
 assert.ok(!check('HW-271').some(n=>n.code==='numeric-weight'))
 assert.ok(check('Reading',{color:'0F1426',edge:'bottom',span:1}).some(n=>n.code==='surface-contrast'))
})
test('短表拉宽建议先试紧凑排列，明确指定表头字号不被静默缩小',()=>{
 const data={title:'读数',pages:[slide([{type:'table',rect:[60,160,1120,360],fit:'fill',headSize:26,size:24}])]}
 data.pages[0].evidence.rows=[['组','数'],['A','1'],['B','2']]
 data.pages[0].source={label:'模拟'}
 const first=compileStory(data)
 assert.ok(critique(first).findings.some(n=>n.code==='table-span'))
 data.pages[0].evidence.parts[1].fit='compact'
 const d=compileStory(data),n=plans(d).pages[0].nodes.find(n=>n.type==='table')
 assert.ok(n.w<320);assert.equal(n.headSize,26)
 assert.ok(!critique(d).findings.some(f=>f.code==='table-span'))
})
test('A hard split before a reading needs evidence from the actual rendered line',()=>{
 const box=(raw,fs=25)=>readingBox({x:664,y:190,w:400,h:84,raw,fs,partIndex:2,lines:raw.includes('\n')?raw.split('\n'):[raw,'4.5 ms']})
 const frame=(area,edge)=>inspectInk(image((x,y)=>x>=166&&x<edge&&[52,62].some(k=>Math.abs(y-k)<=2)?navy:white),[area])
 const warnings=(raw,edge=234)=>compareInk([frame(box(raw),edge)]).candidates.filter(f=>f.code==='quantity-break')
 assert.equal(warnings('Latency fell by\n4.5 ms on average.').length,1)
 assert.equal(warnings('The average was\n125 Hz.').length,1)
 assert.equal(warnings('Output rose by\n10.2%.').length,1)
 assert.equal(warnings('Output rose by\n1.75×, respectively.').length,1)
 assert.equal(warnings('Results from\n2020–2023 follow.').length,0)
 assert.equal(warnings('The average was\n125 Hz.',256).length,0)
 assert.equal(warnings('Results from trial one.\n2. Replicate the run.').length,0)
 assert.equal(warnings('Latency fell by 4.5 ms on average.').length,0)
 assert.equal(warnings('Latency fell by\none quarter.').length,0)
 assert.equal(warnings('Delay fell by\n123456789123 ms.').length,0)
 assert.equal(warnings('Latency fell by\n4.5 ms on average.',166).length,0)
 assert.equal(compareInk([null]).candidates.length,0)
 assert(!JSON.stringify(box('Latency fell by\n4.5 ms on average.')).includes('Latency'))
})

test('Cover spacing is measured from the rendered letters, independently of the text frame',()=>{
  const pair={title:{x:72,y:88,w:480,h:136},note:{x:72,y:250,w:480,h:142},lead:40,room:206}
  function real(top){
    const data=image((x,y)=>x>20&&x<107&&x%5!==0&&(
      (y>=30&&y<46)||(y>=top&&y<top+7)||(y>=top+10&&y<top+17)
    )?[15,24,45]:[255,255,255])
    return inspectInk(data,[],pair)
  }
  const close=real(63),spaced=real(67)
  assert.equal(close.opening.lines,2)
  assert.equal(spaced.opening.gap-close.opening.gap,16)
  assert.ok(compareInk([close]).candidates.some(c=>c.code==='cover-spacing'))
  assert.ok(!compareInk([spaced]).candidates.some(c=>c.code==='cover-spacing'))
  assert.ok(!inspectInk(image(()=>[30,30,30]),[],pair).opening)
  assert.ok(!inspectInk(image(()=>white),[],pair).opening)
})
