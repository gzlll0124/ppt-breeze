import test from 'node:test'
import assert from 'node:assert/strict'
import {planEquation} from '../scripts/equations.mjs'
import {mathFrame} from '../scripts/equation-office.mjs'
import {plans} from '../scripts/layout.mjs'
import {writePlans} from '../scripts/office.mjs'
import {verify} from '../scripts/verify.mjs'
import {makePresentation,checkPresentation} from '../scripts/present.mjs'
import lib from '../vendor/office.cjs'
const {JSZip:Zip,PptxGenJS:Lib}=lib
const tuple='q=(u,v,t_{\\mathrm{src}},t_{\\mathrm{tgt}},t_{\\mathrm{cam}})'
const part={type:'equation',id:'q',expr:tuple,size:36,align:'left',rect:[100,200,530,72]}
const topic={kind:'spread',title:'Position',notes:'Follow the point.',parts:[
  {type:'title',rect:[50,40,1160,74]},{type:'text',text:'Pick one observation.',rect:[64,124,980,46]},part]}
const plot={kind:'spread',title:'Range',notes:'Compare the two measurements.',
  chart:{type:'interval',title:'Rate',categories:['A','B'],min:0,max:1000,values:[0,1000],
    digits:4,unit:'毫克每立方米',steps:2,band:[0,100],bandLabel:'Range'},
  parts:[{type:'title',rect:[50,40,1160,74]},{type:'chart',rect:[70,170,452,360]}]}
test('多参数坐标预留标点空间，不把短配对或下标当作长列表',()=>{
  const planned=expr=>planEquation({...part,expr},'123456',0)
  const v=planned(tuple),f=mathFrame(v),before=mathFrame({...v,legacySpacing:true})
  assert.ok(f.w>before.w&&f.w<=v.w&&f.w*.75>=280)
  assert.doesNotThrow(()=>mathFrame({...v,tree:undefined}))
  assert.equal(f.x,v.x)
  assert.equal(f.h,before.h)
  for(const expr of ['(1,2)','t_{i,j,k}','(u,v)+(x,y)']){
    const w=planned(expr)
    assert.deepEqual(mathFrame(w),mathFrame({...w,legacySpacing:true}))
  }
})
async function write(doc,older){
  const set=plans(doc)
  for(const [i,p] of set.pages.entries())for(const n of p.nodes){
    if(older.includes(i)&&['equation','interval'].includes(n.type))n.legacySpacing=true
  }
  return writePlans(set,Lib,Zip)
}
test('旧的自动标签与多参数公式只允许完整旧稿回放，拒绝跨页混合和仅改宽度',async()=>{
  const doc={language:'en',slides:[topic,plot]}
  const old=await write(doc,[0,1])
  assert.equal((await verify(old,doc,Zip)).legacySpacing,true)
  assert.equal((await verify(await write(doc,[]),doc,Zip)).legacySpacing,undefined)
  for(const which of [[1],[0]])await assert.rejects(verify(await write(doc,which),doc,Zip),/版本不一致|原生公式/)
  const z=await Zip.loadAsync(old),f='ppt/slides/slide1.xml'
  z.file(f,(await z.file(f).async('string')).replace(/(name="Equation \d+"[^]*?<a:ext cx=")(\d+)/,(_,s,w)=>s+(+w+2)))
  await assert.rejects(verify(await z.generateAsync({type:'uint8array'}),doc,Zip),/原生公式/)
})
test('点击放映与分步回放匹配同一个版本的多参数坐标',async()=>{
  const doc={language:'en',slides:[{kind:'cover',title:'Queries'},topic]}
  const score={version:1,pages:[{page:2,title:topic.title,kind:'reveal',animation_beats:[
    {cue:'Locate the pixel.'},{cue:'Then show the query.',show:['q']}]}]}
  const now=await makePresentation(doc,score,Lib,Zip)
  const z=await Zip.loadAsync(await write(doc,[1]))
  const ref=(await z.file('ppt/slides/slide2.xml').async('string')).match(/<p:sp>(?:(?!<\/p:sp>)[^])*?<a14:m [^]*?<\/p:sp>/)[0]
  const tr=ref.match(/<a:xfrm>.*?<\/a:xfrm>/)[0]
  async function replace(bytes){
    const f=await Zip.loadAsync(bytes)
    for(const s of f.file(/^ppt\/slides\/slide\d+\.xml$/)){
      f.file(s.name,(await s.async('string')).replace(/<p:sp>[^]*?<\/p:sp>/g,o=>o.includes('<a14:m ')?o.replace(/<a:xfrm>.*?<\/a:xfrm>/,tr):o))
    }
    return f.generateAsync({type:'uint8array'})
  }
  const old={pptx:await replace(now.pptx),steps:await replace(now.steps),html:now.html}
  assert.ok((await checkPresentation(doc,score,old,Lib,Zip)).verified)
  await assert.rejects(checkPresentation(doc,score,{...old,steps:now.steps},Lib,Zip),/不符/)
})
