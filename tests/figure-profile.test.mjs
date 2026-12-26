import test from 'node:test'
import assert from 'node:assert/strict'
import {deflateSync} from 'node:zlib'
import {critique} from '../scripts/quality.mjs'
import {compareInk,inspectInk,figureBox} from '../scripts/ink.mjs'

function png(w,h,paint){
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
  const header=Buffer.alloc(13),stride=w*3+1,raw=Buffer.alloc(stride*h)
  header.writeUInt32BE(w);header.writeUInt32BE(h,4);header[8]=8;header[9]=2
  for(let j=0;j<h;j++)for(let i=0;i<w;i++)raw.set(paint(i,j),stride*j+1+3*i)
  return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',header),
    chunk('IDAT',deflateSync(raw)),chunk('IEND',Buffer.alloc(0))])
}
const white=[255,255,255],ink=[36,83,165],base={x:68,y:214,w:600,h:300,source:[600,300]}
function contours(x,y,rx=290,ry=104){
  const d=((x-300)/rx)**2+((y-150)/ry)**2
  return d<.24||d>.75&&d<1?ink:white
}
const frame=(paint,w=1280)=>png(w,w*9/16,(x,y)=>paint(x*1280/w-base.x,y*1280/w-base.y))
const get=(image,box)=>inspectInk(image,[],undefined,box)
const hits=m=>compareInk([m]).candidates.filter(f=>f.code==='figure-profile')

test('以裁片等比放入后的实际投影为界，单独记录原图、裁切和图框',()=>{
  const src='data:image/png;base64,'+png(800,600,(x,y)=>contours(x-100,y-150)).toString('base64')
  const part={type:'image',rect:[68,154,600,420],crop:[100,150,600,300],media:{src},alt:'An interior contour.'}
  const deck={language:'en',slides:[{kind:'spread',title:'A Contour in the Data',notes:'Read the contour.',
    parts:[{type:'title',rect:[60,34,1160,94],size:48},part]}]}
  const r=critique(deck),f=r.metrics[0].figure
  assert.deepEqual(f,{...base,source:[800,600],slot:part.rect,crop:part.crop})
  assert.ok(!r.findings.some(k=>k.code==='figure-profile'))
  const [note]=hits(get(frame(contours),f))
  assert.equal(note.priority,'P3')
  assert.match(note.evidence,/原图 800 × 600，裁片 600 × 300/)
  assert.match(note.fix,/勿单向拉伸/)
  const v={type:'picture',image:src,x:36,y:98,w:420,h:315}
  assert.deepEqual(figureBox({},[v]).source,[800,600])
  for(const nodes of [[v,v],[{...v,marks:[{}]}],[{...v,zoom:{}}],[{...v,image:'data:image/jpeg;base64,...'}],
    [v,{type:'text',x:105,y:160,w:60,h:32}]])assert.equal(figureBox({},nodes),undefined)
})

test('不同渲染分辨率得到接近的轮廓，不把零星像素计入主体',()=>{
  for(const width of [640,1280,1920]){
    const m=get(frame((x,y)=>x===412&&y===4?ink:contours(x,y),width),base)
    assert.equal(hits(m).length,1)
    const {bounds,coverage}=m.figure
    assert.ok(bounds.every((v,i)=>Math.abs(v-[78,260,580,208][i])<4))
    assert.ok(coverage[0]>.95&&coverage[1]>.68&&coverage[1]<.71)
  }
})

test('照片纹理、复杂背景、字少的空画布、单侧空白和正常比例均不报警',()=>{
  const noise=(x,y)=>[(x+17*y)%190,(y+11*x)%190,(x*3+y)%190]
  for(const paint of [()=>white,()=>ink,noise,(x,y)=>contours(x,y)===ink?noise(x,y):white,
    (x,y)=>y<36?[185,209,224]:contours(x,y),
    (x,y)=>x>90&&x<510&&x%24<15&&y>124&&y<151?ink:white,
    (x,y)=>contours(x,y,180,98),(x,y)=>contours(x,y,290,134),(x,y)=>contours(x,y+30)]){
    assert.deepEqual(hits(get(frame(paint),base)),[])
  }
})

test('缺少旧稿元数据、投影和源图比例不符、裁片越界或分辨率不足时跳过',()=>{
  const image=frame(contours)
  for(const box of [undefined,{},null,{...base,w:510},{...base,source:[0,0]},
    {...base,crop:[80,60,600,300]},{...base,x:NaN},{...base,y:647}]){
    assert.equal(get(image,box).figure,undefined)
  }
  assert.equal(get(frame(contours,320),base).figure,undefined)
  assert.equal(get(Buffer.from('invalid'),base),null)
})
