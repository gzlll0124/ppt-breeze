import test from 'node:test'
import assert from 'node:assert/strict'
import {density,editorialReview} from '../scripts/editor.mjs'
import {critique} from '../scripts/quality.mjs'
import {normalize,units} from '../scripts/model.mjs'
import {makePptx} from '../scripts/office.mjs'
import {verify} from '../scripts/verify.mjs'
import office from '../vendor/office.cjs'
const {PptxGenJS,JSZip}=office
test('Prose density distinguishes an English full stop from decimal points and academic abbreviations',()=>{
  const a='The value is 0.1% in Fig. 8 of the archived report.'
  const b='A second test used 1.22%.'
  assert.equal(density({body:a+' '+b}).longest,Math.round(units(a)))
  const c='A. Chen used Eq. 4 in Sec. 7 with no changes.'
  assert.equal(density({body:c+' Tests followed.'}).longest,Math.round(units(c)))
  const body='We measured two input settings under clean conditions. The second run changed temperature alone.'
  assert.ok(density({body}).longest<46)
  assert.equal(editorialReview([{kind:'essay',title:'Run A',body}]).length,0)
  assert.ok(density({body:'图中共 3 项。每项重复五次。'}).longest<10)
  assert.ok(editorialReview([{title:'A',body:body.replace('. The',' and the')}]).some(x=>x.includes('偏长')))
})
test('Mathematical brackets keep their characters and use a math font inside regular labels and notes',async()=>{
  const n=normalize({theme:'study',slides:[{kind:'spread',title:'欧氏空间中的内积',parts:[
    {type:'title',rect:[52,40,1100,81]},
    {type:'text',rect:[55,249,1130,104],text:'向量 ⟨u, v⟩ 与普通文字共存\n保留 A & B 和小于号 < 3'}
  ],notes:'第 1 行 ⟨p, q⟩。\n第 2 行保留。'}]})
  const raw=await makePptx(n,PptxGenJS,JSZip)
  await verify(raw,n,JSZip)
  const zip=await JSZip.loadAsync(raw)
  for(const path of ['ppt/slides/slide1.xml','ppt/notesSlides/notesSlide1.xml']){
    const xml=await zip.file(path).async('string')
    for(const c of ['⟨','⟩']){
      const r=[...xml.matchAll(/<a:r>[\s\S]*?<\/a:r>/g)].find(x=>x[0].includes(c))[0]
      assert.match(r,/typeface="Cambria Math"/)
      assert.ok(!/[\u4e00-\u9fff]/u.test(r))
    }
  }
})
test('Image part alt text satisfies the main image description and independent decorative images are flagged',()=>{
  const image={w:8,h:4,src:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAgAAAAECAIAAAA8r+mnAAAAIElEQVR4nGP4r8IAQgdASGBnnMDOOPaMr+wZXxmoJwEAfTQraZ+v37MAAAAASUVORK5CYII='}
  const n=normalize({slides:[{kind:'spread',title:'保留正确图注',image,parts:[
    {type:'title',rect:[55,44,970,75]},
    {type:'image',alt:'两组材料的色差',rect:[52,220,480,260]},
    {type:'image',media:image,alt:'装饰插图',rect:[621,220,480,260]}
  ]}]})
  assert.equal(critique(n).findings.some(x=>x.code==='alt'),false)
  assert.ok(editorialReview(n.slides).some(x=>x.includes('补空')))
})
