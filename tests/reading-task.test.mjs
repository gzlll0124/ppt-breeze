import test from 'node:test'
import assert from 'node:assert/strict'
import lib from '../vendor/office.cjs'
import {normalize,normalizeSlide} from '../scripts/model.mjs'
import {compileStory} from '../scripts/editor.mjs'
import {colors,tableCellStyle} from '../scripts/colors.mjs'
import {plans} from '../scripts/layout.mjs'
import {previewDocument} from '../scripts/preview.mjs'
import {makePptx} from '../scripts/office.mjs'
import {verify} from '../scripts/verify.mjs'
import {critique} from '../scripts/quality.mjs'
import {reviewTurns} from '../scripts/page-turns.mjs'
import {headingPeriod} from '../scripts/title-case.mjs'
const {JSZip,PptxGenJS}=lib
const deck=(...slides)=>({theme:'study',language:'en',palette:{table:'852549'},slides})
const rows=[['Run','Depth','Time'],['Oak','30 mm','7 min'],['Pine','30 mm','9 min'],['Elm','30 mm','5 min']]
const table=(extra={})=>({kind:'table',title:'All Runs Reach a Depth of 30 mm',rows,cite:'Simulated observations',notes:'Read down the second column.',...extra})
const head={type:'title',rect:[50,32,1180,96]}
const layout=(attrs={})=>[head,{type:'table',rect:[60,190,1140,350],...attrs}]
const node=d=>plans(d).pages[0].nodes.find(n=>n.type==='table')
const cues=(code,...slides)=>critique(deck(...slides)).findings.filter(v=>v.code===code)
test('a column follows the claim through story, layout, preview and native editable cells',async()=>{
  for(const extra of [{},{kind:'metric',metric:'30 mm',metricLabel:'Depth'},{kind:'spread',parts:layout()}]){
    const slide=table({...extra,emphasisColumn:1})
    const d=compileStory({...deck(),pages:[{claim:slide.title,evidence:slide,narration:slide.notes}]})
    assert.deepEqual(normalize(d),d)
    const v=node(d),t=colors(d)
    assert.equal(v.emphasis,1)
    assert.deepEqual(v.rows,rows)
    for(let i=1;i<rows.length;i++)for(let j=0;j<3;j++){
      const cell=tableCellStyle(v,t,i,j)
      assert.equal(cell.bold,j===1)
      assert.equal(cell.color,j===1?t.table:t.ink)
    }
    assert.ok(previewDocument(d).includes('#'+t.table))
    const bytes=await makePptx(d,PptxGenJS,JSZip)
    await verify(bytes,d,JSZip)
    const xml=await (await JSZip.loadAsync(bytes)).file('ppt/slides/slide1.xml').async('string')
    const cells=xml.match(/<a:tc>[\s\S]*?<\/a:tc>/g)
    assert.equal(cells?.length,12)
    cells.slice(3).forEach((c,j)=>assert.equal(c.includes('val="'+t.table+'"'),j%3===1))
  }
})
test('column zero, named pair, old per-table fields, and invalid choices',()=>{
  const read=extra=>node(normalize(deck(table(extra))))
  assert.equal(read({emphasisColumn:0}).emphasis,0)
  const v=read({rowPair:['Elm','Oak'],emphasisColumn:2}),t=colors(deck())
  assert.equal(tableCellStyle(v,t,1,1).bold,false)
  assert.equal(tableCellStyle(v,t,1,2).bold,true)
  assert.equal(tableCellStyle(v,t,2,2).bold,false)
  assert.equal(read({kind:'spread',parts:layout({emphasis:0})}).emphasis,0)
  assert.equal(read({kind:'spread',parts:layout({row:2})}).emphasisRow,2)
  assert.equal(read({kind:'spread',parts:layout(),emphasisRow:1}).emphasisRow,1)
  assert.equal(read({kind:'spread',parts:layout({emphasis:1}),emphasisColumn:1}).emphasis,1)
  for(const v of [-1,3,1.1,'1',false])assert.throws(()=>normalizeSlide(table({emphasisColumn:v})),/emphasisColumn/)
  assert.throws(()=>normalizeSlide({kind:'essay',title:'Depth',body:'A result',emphasisColumn:0}),/emphasisColumn/)
  assert.throws(()=>normalizeSlide(table({kind:'spread',parts:layout({emphasis:0}),emphasisColumn:2})),/重点列/)
})
test('equivalent table fields do not invent a new view of the data',()=>{
  for(const [page,part] of [[{emphasisColumn:1},{emphasis:1}],[{emphasisRow:1},{row:1}]]){
    const a=table({kind:'spread',parts:layout(part)})
    const b=table({kind:'spread',parts:layout(),...page})
    const r=critique(deck(a,b))
    assert.ok(r.findings.some(f=>f.code==='repeat-page'))
    assert.equal(r.subjects[0].variants,1)
  }
  assert.throws(()=>normalizeSlide(table({kind:'spread',parts:layout({emphasisColumn:1})})),/emphasisColumn/)
})
test('a repeated value is a prompt only when the heading names the measure and the value',()=>{
  const s=table({emphasisRow:1}),before=JSON.stringify(s)
  assert.equal(cues('shared-column',s)[0]?.priority,'P3')
  assert.equal(JSON.stringify(s),before)
  for(const title of ['Oak Has a Depth of 30 mm','All Runs Reach a Depth of 130 mm','Depth of −30 mm','Depth of 30 Mm','Depth of 30 mm²','Depth of 30 mm/s','Depth of 30 mm for the Oaken Blocks and Oak','All Runs Reach 30 mm','Depth Across Runs'])
    assert.equal(cues('shared-column',{...s,title}).length,0,title)
  for(const value of ['30 Mm','30 mm²','20 mm']){
    const variant=rows.map(r=>r.slice())
    variant[2][1]=value
    assert.equal(cues('shared-column',{...s,rows:variant}).length,0)
  }
  for(const extra of [{emphasisColumn:1},{rowPair:['Oak','Pine']},{},{emphasisRow:1,rows:rows.slice(0,3)}])
    assert.equal(cues('shared-column',table(extra)).length,0)
})
test('an unfamiliar dense array can need an entry point once, but an explicit key or labels suffice',()=>{
  const map={id:'trial',type:'lattice',rect:[60,210,180,180],alt:'Grid of three samples.',
    grid:Array(9).fill('ABCABCABC'),keys:{A:{label:'Oak',shape:'square',color:'663344'},B:{label:'Pine',shape:'dot',color:'113377'},C:{label:'Elm',shape:'diamond',color:'332255'}}}
  const sheet=(m,...more)=>({kind:'spread',title:'Sample Layout',parts:[head,m,...more],notes:'Describe one sample.'})
  const intro=sheet(map)
  const letters=structuredClone(map)
  for(const [id,key] of Object.entries(letters.keys))key.label=id
  const caption=text=>({type:'text',text,rect:[350,220,600,80]})
  for(const text of ['Each batch was collected','The least squares method'])
    assert.equal(cues('grid-entry',sheet(letters,caption(text))).length,1)
  assert.equal(cues('grid-entry',sheet(letters,caption('Group A, B and C'))).length,0)
  assert.deepEqual(cues('grid-entry',intro,intro).map(v=>v.page),[1])
  assert.equal(cues('grid-entry',sheet({...map,grid:['ABC','CBA']})).length,0)
  assert.equal(cues('grid-entry',sheet(map,{type:'text',text:'Oak, Elm and Pine',rect:[350,220,600,80]})).length,0)
  assert.equal(cues('grid-entry',sheet(map,{type:'key',of:'trial',item:'A',rect:[490,270,20,20]}),intro).length,0)
})
test('heading stops are editorial advice, never edits to the input or spoken text',()=>{
  const title='Read the Evidence.\nCheck the Result.'
  assert.equal(headingPeriod(title),true)
  assert.equal(headingPeriod('The Depth Is Uniform.'),true)
  for(const s of ['The U.S.','A Study in the U.K.','Smith et al.','Values Reach 3.6','Energy in kWh.','Is It Ready?','Read “Keep It.”','Study by J.','读数在 Fig.','Result at https://example.org.','First v = x.'])
    assert.equal(headingPeriod(s),false,s)
  const d=table({title,kind:'spread',parts:[{type:'title',rect:[50,28,1180,146],size:42},{type:'table',rect:[60,192,1140,350]}]})
  assert.equal(cues('heading-stop',d)[0]?.priority,'P3')
  assert.equal(d.title,title)
  assert.equal(normalizeSlide(d).notes,d.notes)
})
test('a final lookup task can be deliberate, and a single picture is never penalized here',()=>{
  const d=normalize(deck(table(),table(),table()))
  const pages=plans(d).pages
  const has=kind=>reviewTurns(d,pages,kind?{kind,page:3}:undefined).filter(v=>v.code==='closing-panels')
  assert.equal(has().length,0)
  pages[2].nodes.push({type:'chart',x:900,y:250,w:200,h:280})
  assert.equal(has('return').length,1)
  assert.equal(has('compare').length,0)
  pages[2].nodes.find(n=>n.type==='table').rows=[['Station','Site','Run'],['North','Hill','Oak'],['South','Valley','Elm'],['East','River','Pine']]
  assert.equal(has('return').length,0)
  pages[2].nodes.pop()
  pages[2].nodes.push({type:'picture',x:900,y:250,w:200,h:280})
  assert.equal(has().length,0)
})
