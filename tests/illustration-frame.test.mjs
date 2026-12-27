import test from 'node:test'
import assert from 'node:assert/strict'
import lib from '../vendor/office.cjs'
import {plans,inspectPage} from '../scripts/layout.mjs'
import {verify} from '../scripts/verify.mjs'
import {makePptx} from '../scripts/office.mjs'
import {previewDocument} from '../scripts/preview.mjs'

const {PptxGenJS,JSZip}=lib
const pixels='iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAFklEQVQImWMQkTdgEJE3aAATIvIG/wEW0wOMpiWmZwAAAABJRU5ErkJggg=='
const src='data:image/png;base64,'+pixels
function pair(rect){
  const left=rect[0]<100
  const first={kind:'cover',title:'Close to the Edge',notes:'A simple rendering check.'}
  const last={kind:'spread',title:'The Curve Remains',notes:'The illustration occupies one edge.',cite:'Illustration credit',
   parts:[{type:'title',rect:[left?800:45,190,400,160],size:34},
     {type:'image',alt:'Corner illustration',media:{src},rect}]}
  return {theme:'study',slides:[first,last]}
}
test('reserve only the fitted corner, never a transparent guess or blank margin',()=>{
  for(const [r,num,sx] of [[[560,0,720,720],false,54],[[0,0,720,720],true,740],
      [[1200,640,80,80],false,54],[[880,0,400,720],true,54]]){
    const d=pair(r),page=plans(d).pages[1],src=page.nodes.find(n=>n.name==='Source')
    assert.deepEqual(inspectPage(page),[])
    assert.equal(page.nodes.some(n=>n.name==='Page number'),num)
    assert.equal(src.x,sx)
    assert.equal(src.raw,d.slides[1].cite)
  }
  const d=pair([560,0,720,720])
  d.slides[1].cite='A long source title with detailed background and methods. '.repeat(5)
  assert.throws(()=>plans(d))
})
test('the embedded alpha PNG stays separate from editable text and uses no drawing mask or crop',async()=>{
  const d=pair([560,0,720,720]),bytes=await makePptx(d,PptxGenJS,JSZip)
  await verify(bytes,d,JSZip)
  const z=await JSZip.loadAsync(bytes),file='ppt/slides/slide2.xml'
  const slide=await z.file(file).async('string')
  const pic=slide.match(/<p:pic>[\s\S]*?<\/p:pic>/)[0]
  assert.match(pic,/<a:prstGeom prst="rect"/)
  assert.doesNotMatch(pic,/<a:(?:custGeom|srcRect)/)
  assert.match(slide,/<a:t>The Curve Remains<\/a:t>/)
  assert.ok(previewDocument(d).includes(src))
  const media=Object.keys(z.files).find(n=>n.startsWith('ppt/media/')&&n.endsWith('.png'))
  assert.equal(await z.file(media).async('base64'),pixels)
  z.file(file,slide.replace(pic,pic.replace('<a:prstGeom','<a:custGeom/><a:prstGeom')))
  await assert.rejects(verify(await z.generateAsync({type:'uint8array'}),d,JSZip),/轮廓/)
  z.file(file,slide)
  z.file(media,Buffer.from(pixels,'base64').subarray(0,-4))
  await assert.rejects(verify(await z.generateAsync({type:'uint8array'}),d,JSZip),/与当前稿件不一致/)
})
