import test from 'node:test'
import assert from 'node:assert/strict'
import {deflateSync} from 'node:zlib'
import {mkdtemp,writeFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import path from 'node:path'
import {critique} from '../scripts/quality.mjs'
import {inspectInk,compareInk} from '../scripts/ink.mjs'
import {intervalInk} from '../scripts/interval-ink.mjs'
import {readAssessment,preparePolish} from '../scripts/review-files.mjs'

const doc=(overrides={})=>({theme:'study',language:'en',slides:[{
  kind:'spread',title:'Measured Times',notes:'Compare the intervals.',cite:'Synthetic observations',
  chart:{type:'interval',title:'Time',rowTitle:'Group',unit:'ms',categories:['Baseline','Treatment'],
    values:[45,85],errors:[7,9],errorLabel:'Uncertainty',digits:0,min:0,max:120,steps:4,...overrides},
  parts:[{type:'title',rect:[60,42,1160,75],size:42},{type:'chart',rect:[60,146,1160,480]}]
}]})
const metrics=d=>critique(d).metrics[0].interval

// Small indexed PNG fixtures. The strokes carry no actual letters or values.
function chunk(name,data){
  const b=Buffer.alloc(data.length+12)
  b.writeUInt32BE(data.length);b.write(name,4);data.copy(b,8)
  let crc=0xffffffff
  for(const c of b.subarray(4,-4)){
    crc^=c
    for(let i=0;i<8;i++)crc=crc&1?0xedb88320^(crc>>>1):crc>>>1
  }
  b.writeUInt32BE((crc^0xffffffff)>>>0,b.length-4)
  return b
}
function frame(rows,{scale=1,labels=true,readings=true,bars=true,points=true,shift=false}={}){
  const w=1280*scale,h=720*scale,raw=Buffer.alloc((w+1)*h)
  const rect=(x,y,dx,dy,color=1)=>{
    for(let j=Math.round(y*scale);j<Math.round((y+dy)*scale);j++)
      raw.fill(color,j*(w+1)+1+Math.round(x*scale),j*(w+1)+1+Math.round((x+dx)*scale))
  }
  const text=(x,y)=>{for(let j=0;j<4;j++)rect(x+10*j,y-7,5,14)}
  const show=(flag,i)=>flag===true||Array.isArray(flag)&&flag.includes(i)
  for(const {i,x,y,x0,x1,left,right,rad,step,side,dx} of rows){
    rect(x0,y-step/2,x1-x0,step,2)
    rect(x0,y-step/2,x1-x0,1,3)
    rect(x,y-step/2,1,step,3)
    if(show(labels,i))text(x0-62,y)
    if(show(readings,i)){
      const origin=x+(shift?0:dx)
      if(side==='t')text(x-18,y-30)
      else text(side==='r'?origin+rad+8:origin-rad-43,y)
    }
    if(show(bars,i)&&right>left){
      rect(left,y-1.2,right-left,2.4)
      for(const end of [left,right])rect(end-1.2,y-4,2.4,8)
    }
    if(show(points,i))for(let j=Math.round((y-rad)*scale);j<(y+rad)*scale;j++){
      const half=Math.sqrt(Math.max(0,rad*rad-((j+.5)/scale-y)**2))
      if(half)rect(x-half,j/scale,half*2,1/scale)
    }
  }
  const head=Buffer.alloc(13)
  head.writeUInt32BE(w);head.writeUInt32BE(h,4);head[8]=8;head[9]=3
  return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',head),
    chunk('PLTE',Buffer.from([255,255,255,45,78,101,236,238,241,216,220,225])),
    chunk('IDAT',deflateSync(raw)),chunk('IEND',Buffer.alloc(0))])
}
const inspect=(rows,options)=>inspectInk(frame(rows,options),[],undefined,undefined,undefined,rows)
const alerts=s=>compareInk([null,s]).candidates.filter(f=>f.code==='interval-ink')
const onlyPoints={labels:false,readings:false,bars:false}

test('按点位定位后复核行名、读数、误差棒。浅带与网格不能代替内容，三种缺失合并为一项 P1',()=>{
  const rows=metrics(doc())
  assert.deepEqual(rows.map(v=>v.side),['t','t'])
  assert.doesNotMatch(JSON.stringify(rows),/Baseline|Treatment|Group|Uncertainty|label|value|err|ms/u)
  for(const scale of [.5,1,1.5]){
    const normal=inspect(rows,{scale})
    assert.equal(normal.interval.points,2)
    assert.deepEqual(alerts(normal),[])
    const missing=inspect(rows,{...onlyPoints,scale})
    assert.deepEqual(missing.interval,{rows:2,points:2,sampledBars:2,blank:{labels:[1,2],readings:[1,2],bars:[1,2]}})
    const hits=alerts(missing)
    assert.deepEqual(hits.map(f=>[f.page,f.priority,f.track]),[[2,'P1','logic']])
    assert.match(hits[0].evidence,/行名.*读数.*误差棒/u)
    assert.match(hits[0].fix,/放大.*重新导出/u)
    assert.equal(hits[0].auto,undefined)
  }
})

test('读数靠图框时核对左右侧。保留阅读器对原生标签的小幅移位',()=>{
  const rows=metrics(doc({values:[4,116],errors:[4,4]}))
  assert.deepEqual(rows.map(v=>v.side),['r','l'])
  assert.deepEqual(alerts(inspect(rows)),[])
  assert.deepEqual(alerts(inspect(rows,{shift:true})),[])
  for(const field of ['labels','readings','bars']){
    const m=inspect(rows,{[field]:false})
    assert.deepEqual(m.interval.blank[field],[1,2])
    assert.equal(alerts(m).length,1)
    for(const other of ['labels','readings','bars'])if(other!==field)assert.deepEqual(m.interval.blank[other],[])
  }
})

test('短误差、零误差和仅有公共参考带的点图，不要求出现长横线',()=>{
  const noBars=doc({band:[40,50],bandLabel:'Range 40–50 ms'})
  delete noBars.slides[0].chart.errors
  delete noBars.slides[0].chart.errorLabel
  for(const d of [doc({errors:[0,1]}),doc({errors:[0,0]}),noBars]){
    const rows=metrics(d),ink=inspect(rows,{bars:false})
    assert.equal(ink.interval.sampledBars,0)
    assert.deepEqual(alerts(ink),[])
    const [hit]=alerts(inspect(rows,onlyPoints))
    assert.match(hit.evidence,/行名.*读数/u)
    assert.doesNotMatch(hit.evidence,/误差棒/u)
  }
})

test('避免把空页、低分辨率、大片深色或错位数据当作已定位点图。单个短行名留给人工',()=>{
  const rows=metrics(doc())
  for(const options of [{points:false,bars:false},{...onlyPoints,points:[0]},{...onlyPoints,scale:.25}]){
    const ink=inspect(rows,options)
    assert.equal(ink.interval,undefined)
    assert.deepEqual(alerts(ink),[])
  }
  assert.equal(intervalInk(()=>true,rows,1),undefined)
  assert.equal(intervalInk(()=>false,[...rows,{i:2}],1),undefined)
  assert.equal(intervalInk(()=>false,[{...rows[0],x:Infinity},rows[1]],1),undefined)
  assert.deepEqual(alerts(inspect(rows,{labels:[1]})),[])
  const [hit]=alerts(inspect(rows,{bars:[1]}))
  assert.match(hit.evidence,/第 1 行.*误差棒/u)
})

test('实机 PNG 从审稿墙进入逻辑轨，打磨保留人工复核项，不覆盖图表或声称已验收',async t=>{
  const dir=await mkdtemp(path.join(tmpdir(),'ppt-breeze-interval-'))
  t.after(()=>rm(dir,{recursive:true,force:true}))
  const d=doc(),rows=metrics(d)
  assert.ok(!critique(d).findings.some(f=>f.code==='interval-ink'))
  await writeFile(path.join(dir,'page-01.png'),frame(rows,onlyPoints))
  const {report,files}=await readAssessment(d,{renders:dir})
  assert.equal(report.renderCheck.status,'unbound')
  const hit=report.findings.find(f=>f.code==='interval-ink')
  assert.ok(hit&&report.tracks.logic.includes(hit.id))
  assert.match(files['wall.html'],/点图显示完整性/u)
  assert.match(files['critique.md'],/P1.*点图显示完整性/u)
  assert.match(files['critique.md'],/点图共 1 页，其中 1 页可按预期点位抽样/u)
  const review=path.join(dir,'critique.json')
  await writeFile(review,files['critique.json'])
  const polished=await preparePolish(d,{review})
  const log=JSON.parse(polished.files['polish.json'])
  assert.deepEqual(log.remaining.filter(f=>f.code==='interval-ink'),[hit])
  assert.ok(!log.applied.some(f=>f.code==='interval-ink'))
  assert.deepEqual(polished.doc.slides[0].chart.errors,d.slides[0].chart.errors)
  await writeFile(path.join(dir,'page-01.png'),frame(rows,{...onlyPoints,scale:.25}))
  const small=await readAssessment(d,{renders:dir})
  assert.match(small.files['critique.md'],/点图共 1 页，其中 0 页可按预期点位抽样/u)
  assert.ok(!small.report.findings.some(f=>f.code==='interval-ink'))
})
