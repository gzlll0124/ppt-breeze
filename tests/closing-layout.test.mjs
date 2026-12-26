import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import {tmpdir} from 'node:os'
import {mkdtemp,writeFile,rm} from 'node:fs/promises'
import {critique} from '../scripts/quality.mjs'
import {plans,inspectPage} from '../scripts/layout.mjs'
import {readWall} from '../scripts/visual-review.mjs'
import {makePptx} from '../scripts/office.mjs'
import {verify} from '../scripts/verify.mjs'
import office from '../vendor/office.cjs'

const intro={kind:'cover',title:'The Signal',notes:'Look for the signal.'}
const body={kind:'essay',title:'The Signal Persists',body:'We repeat the observation.',notes:'Look again.'}
const close={kind:'closing',title:'One Signal Remains',body:'The timing agrees in both runs.',notes:'Compare the timing.',cite:'Demonstration'}
const deck=slide=>({theme:'study',language:'en',typography:'folio',faces:{latin:{cover:'Palatino Linotype',title:'Constantia'}},slides:[intro,body,{...close,...slide}]})
const item=(pg,name)=>pg.nodes.find(n=>n.name===name)
test('A short closing statement reads as one group, with a cover face and the source outside it',async()=>{
  const d=deck({}),[start,middle,end]=plans(d).pages
  const title=item(end,'Title'),copy=item(end,'Body')
  assert.equal(title.font,item(start,'Title').font)
  assert.notEqual(title.font,item(middle,'Title').font)
  assert.ok(title.fs>item(middle,'Title').fs&&copy.fs<title.fs)
  assert.ok(title.y>104&&copy.y>=title.y+title.h+19)
  assert.ok(copy.y+copy.h+40<item(end,'Source').y)
  assert.equal(item(end,'Page number').raw,'3')
  assert.deepEqual(inspectPage(end),[])
  const {PptxGenJS,JSZip}=office
  const pptx=await makePptx(d,PptxGenJS,JSZip)
  await verify(pptx,d,JSZip)
})
test('Authored line breaks, emphasis and Chinese punctuation stay editable',()=>{
  for(const values of [
    {title:'Two Readings,\nOne Signal',titleFocus:{text:'One Signal',scale:1.15}},
    {title:'两次测量的结果一致',body:'两个信号的到达时间只差一毫秒。',emphasis:[{target:'body',role:'bold',text:'一毫秒'}]},
    {title:'A Longer Result Leaves Room for a Second Line',body:''},
    {body:''}
  ]){
    const pg=plans(deck(values)).pages.at(-1),title=item(pg,'Title')
    assert.equal(title.raw,values.title||close.title)
    assert.equal(title.role,'display')
    assert.ok(title.lines.length<=2)
    if(values.titleFocus)assert.equal(title.runs[1][0].text,values.titleFocus.text)
    if(values.emphasis)assert.ok(item(pg,'Body').runs.flat().some(x=>x.text==='一毫秒'&&x.bold))
    if(values.body==='')assert.equal(item(pg,'Body'),undefined)
    assert.deepEqual(inspectPage(pg),[])
  }
})
test('A checklist, a reading panel, a label or a second paragraph keeps its own hierarchy',()=>{
  for(const values of [
    {body:'Check the signal.\nRepeat the test.'},
    {body:'',readouts:[['Start','Record the trace.'],['Finish','Check the time.']]},
    {label:'When to repeat'},
    {take:'Repeat for another pair.'}
  ]){
    const page=plans(deck(values)).pages.at(-1)
    assert.equal(item(page,'Title').role,'title')
    if(values.readouts)assert.equal(page.nodes.filter(n=>n.name==='Reading label').length,2)
    if(values.label)assert.equal(item(page,'Kicker').raw,values.label)
    if(values.take)assert.equal(item(page,'Finding').raw,values.take)
    assert.deepEqual(inspectPage(page),[])
  }
})
test('Closing review uses the declared end of the talk, including when an appendix follows',async t=>{
  const dir=await mkdtemp(path.join(tmpdir(),'breeze-turn-'))
  t.after(()=>rm(dir,{recursive:true,force:true}))
  // A minimal JPEG dimension marker is enough for the offline contact sheet.
  const header=Buffer.from('ffd8ffc000110800b4014003011100021100031100ffd9','hex')
  for(let n=1;n<=6;n++)await writeFile(path.join(dir,'page-0'+n+'.jpg'),header)
  const m=critique(deck({title:'Two Readings,\nOne Signal',titleFocus:{text:'One Signal',scale:1.15}})).metrics
  const pts=m[2].titlePoints
  assert.equal(pts.length,2)
  assert.ok(pts[1]>pts[0]&&pts[0]===Math.round(m[2].titleSize*1.5)/2)
  const {wall}=await readWall(dir,6,null,m,4)
  assert.ok(wall.includes('题名 '+pts.join(' / ')+' 磅'))
  assert.match(wall,/id="sizes"/)
  assert.doesNotMatch((await readWall(dir,6,null,[{page:1,titlePoints:['<img>']}])).wall,/id="sizes"/)
  assert.match(wall,/id="turn"/)
  assert.match(wall,/#ends:checked~main figure:not\(#p1\):not\(#p4\):not\(:target\)/)
  assert.match(wall,/#turn:checked~main figure:not\(#p1\):not\(#p3\):not\(#p4\):not\(:target\)/)
  assert.equal(wall.match(/<figure id=/g).length,6)
  assert.doesNotMatch(wall,/<script/)
  assert.doesNotMatch((await readWall(dir,6,null,[],2)).wall,/id="turn"/)
  assert.match((await readWall(dir,6)).wall,/:not\(#p5\):not\(#p6\)/)
  await assert.rejects(readWall(dir,6,null,[],7),/收尾页码/)
})
