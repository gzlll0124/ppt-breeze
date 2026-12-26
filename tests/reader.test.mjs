import test from 'node:test'
import assert from 'node:assert/strict'
import lib from '../vendor/office.cjs'
import {compileStory} from '../scripts/editor.mjs'
import {normalize} from '../scripts/model.mjs'
import {colors,contrast} from '../scripts/colors.mjs'
import {review,previewDocument} from '../scripts/preview.mjs'
import {makePptx} from '../scripts/office.mjs'
import {verify} from '../scripts/verify.mjs'
import {critique,polish} from '../scripts/quality.mjs'
import {readingMap} from '../scripts/sequence.mjs'
const {PptxGenJS,JSZip}=lib
const table=(title,label)=>({kind:'table',title,label,rows:[['Plant','Height'],['Birch','2 m'],['Elm','3 m']],notes:'Measure each tree from the ground.'})
const root=(...slides)=>({title:'Urban trees',theme:'study',language:'en',slides})
const tip=(doc,id)=>critique(doc).findings.find(f=>f.code===id)
const txt=(text,x,y,w,size=26)=>({type:'text',rect:[x,y,w,60],size,text})
const free=(...rest)=>root({kind:'spread',title:'Measure from the Ground',parts:[{type:'title',rect:[56,40,1140,83],size:44},...rest]})

test('连读页题，已有结果的表格页先写发现，练习和原题可照用',()=>{
  for(const heading of ['Results','研究方法','Which Tree Is Taller?','哪棵树更高？']){
    const doc=root(table(heading)),f=tip(doc,'title-claim')
    assert.equal(f?.track,'logic')
    assert.ok(!f.auto)
    assert.ok(readingMap(review(doc).sequence).includes(heading))
    assert.equal(polish(doc).doc.slides[0].title,heading)
  }
  assert.equal(tip(root({kind:'cover',title:'Which Tree Is Taller?'},{kind:'essay',title:'Estimate First?',body:'Pick one before you measure.'},table('The Elm Is One Metre Taller')),'title-claim'),undefined)
})
test('剔除装饰需判断语境，不将文中的词、专业标记、图源和讲稿当作标签',()=>{
  for(const label of ['KEY INSIGHT','Overview','重点提示','💡']){
    const doc=root(table('The Elm Is Taller',label)),f=tip(doc,'ornament')
    assert.equal(f?.track,'art')
    assert.ok(!f.auto)
    assert.equal(polish(doc).doc.slides[0].label,label)
  }
  const mention=root({...table('A City Overview','H₂O'),cite:'KEY INSIGHT',notes:'🌲'},table('The Elm Is Taller','LIGO'))
  assert.equal(tip(mention,'ornament'),undefined)
  assert.ok(tip(free(txt('Measure from the Ground.',65,405,1024)),'title-echo'))
  const numbers=free(txt('A gain of 12 m',65,405,1024))
  numbers.slides[0].title='A gain of 1.2 m'
  assert.equal(tip(numbers,'title-echo'),undefined)
})
test('公式距离依据行内内容和对齐边，宽空框不构成拥挤',()=>{
  const eq={type:'equation',expr:'x = 2',align:'right',size:36,rect:[60,210,420,80]}
  const near=txt('metres above the ground',482,220,560)
  assert.equal(tip(free(eq,near),'equation-gap')?.track,'art')
  assert.ok(!tip(free({...eq,align:'left'},near),'equation-gap'))
  assert.ok(!tip(free(eq,{...near,rect:[530,220,560,60]}),'equation-gap'))
  assert.ok(tip(free({...eq,size:60},near),'equation-scale'))
})
test('纸色从故事稿传到工作稿、预览、演示与结构校验，默认保留原稿',async()=>{
  const body={title:'Oak',theme:'study',pages:[{claim:'Measure Height',kind:'essay',context:'Stand level with the base.',narration:'Read the scale.'}]}
  for(const [paper,color] of [[undefined,'FFFFFF'],['white','FFFFFF'],['warm','FCFAF5'],['gray','F6F7F8']]){
    const deck=compileStory({...body,paper}),theme=colors(deck)
    assert.equal(Object.hasOwn(deck,'paper'),paper!==undefined)
    assert.equal(theme.paper,color)
    assert.ok(contrast(theme.paper,theme.accent)>=4.5)
    assert.ok(previewDocument(deck).includes('fill="#'+color+'"'))
    const bytes=await makePptx(deck,PptxGenJS,JSZip),z=await JSZip.loadAsync(bytes)
    assert.equal((await verify(bytes,deck,JSZip)).notes,1)
    const key='ppt/slides/slide1.xml',src=await z.file(key).async('string')
    assert.ok(src.includes('<a:srgbClr val="'+color+'"/>'))
    z.file(key,src.replace('val="'+color+'"','val="123456"'))
    await assert.rejects(verify(await z.generateAsync({type:'uint8array'}),deck,JSZip),/纸色/)
  }
  assert.equal(colors(compileStory({...body,theme:'mono',paper:'warm'})).paper,'FAFAFA')
  for(const bad of ['navy','000000','__proto__','',{},null])assert.throws(()=>normalize({...root(table('Elm')),paper:bad}),/paper/)
})
test('渐变从所选纸色出发，关掉渐变不应抹去纸色',async()=>{
  const d={...root(table('The Elm Is Taller'),{...table('Height in Metres'),surface:false}),paper:'warm',surface:{color:'DDEEFA',strength:.5}}
  const file=await makePptx(d,PptxGenJS,JSZip),z=await JSZip.loadAsync(file)
  await verify(file,d,JSZip)
  assert.match(await z.file('ppt/slides/slide1.xml').async('string'),/<a:gradFill\b[^>]*><a:gsLst><a:gs pos="0"><a:srgbClr val="FCFAF5"/)
  assert.match(await z.file('ppt/slides/slide2.xml').async('string'),/<p:bg><p:bgPr><a:solidFill><a:srgbClr val="FCFAF5"/)
})

