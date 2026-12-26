import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {mkdtemp,writeFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import path from 'node:path'
import {normalize} from '../scripts/model.mjs'
import {plans} from '../scripts/layout.mjs'
import {critique,polish} from '../scripts/quality.mjs'
import {readAssessment,preparePolish} from '../scripts/review-files.mjs'

const jpg={src:'data:image/jpeg;base64,'+readFileSync(new URL('fixtures/low-rank.jpg',import.meta.url)).toString('base64')}
const text=(text,x,y,w)=>({type:'text',text,rect:[x,y,w,56],size:30})
const panels=()=>({
  kind:'spread',title:'One Curve Remains',notes:'Look at the timing.',
  parts:[
    {type:'title',rect:[65,42,1150,98],size:68},
    text('Both panels show elapsed time.',65,151,1150),
    text('First pass',70,229,530),text('Second pass',675,229,530),
    {type:'image',id:'overview',rect:[70,314,530,244],crop:[0,0,820,410],media:jpg,alt:'First pass'},
    {type:'image',rect:[675,314,530,244],crop:[820,0,820,410],media:jpg,alt:'Second pass'}
  ]
})
const intro={kind:'cover',title:'Reading Time',notes:'Two observations.'}
const middle={kind:'essay',title:'Time Falls by 6.9 ms',body:'One comparison.',notes:'Read the interval.'}
const deck=(...tail)=>({language:'en',typography:'folio',slides:[intro,middle,...tail]})
const brief=(kind='return',page=3)=>({version:1,direction:'Follow the result.',closing:{
  kind,page,question:'One Curve Remains',evidence:['First pass','Second pass'],
  ...(kind==='compare'?{asked:'time',varied:'time',measure:'elapsed time'}:{})
}})
const cues=(report,code)=>report.findings.filter(f=>f.code===code).map(f=>{
  assert.equal(f.track,'art')
  assert.equal(f.priority,'P3')
  assert.ok(!f.auto)
  return f.page
})
const panelsOn=(d,b)=>cues(critique(d,[],b),'closing-panels')
const titlesOn=(d,b)=>cues(critique(d,[],b),'body-title-emphasis')

test('A larger title can still open another comparison. Never rewrite the closing page.',()=>{
  const d=deck(panels()),raw=structuredClone(d)
  assert.deepEqual(panelsOn(d),[3])
  assert.deepEqual(panelsOn(d,brief()),[3])
  assert.deepEqual(polish(d).doc,normalize(raw))
  assert.deepEqual(d,raw)
  const below=panels()
  for(const part of below.parts.slice(2,4))part.rect[1]=577
  assert.deepEqual(panelsOn(deck(below)),[3])
})

test('One source with a zoom, a captionless pair or a thumbnail does not imply two reading tasks',()=>{
  const z=panels()
  z.parts[5]={type:'zoom',of:'overview',area:[140,60,400,200],rect:[675,314,530,244],alt:'A detail',guide:'none'}
  assert.equal(plans(deck(z)).pages[2].nodes.filter(v=>v.zoom).length,1)
  assert.deepEqual(panelsOn(deck(z)),[])
  for(const change of [
    p=>p.splice(2,2),p=>p.splice(1,1),p=>p.pop(),
    p=>{p[5].rect=[865,314,150,110]},p=>{p[5].crop=[820,0,120,410]},
    p=>{p[0].rect=[65,42,790,98]},p=>{p[4].rect=[70,290,530,125];p[5].rect=[675,460,530,125]}
  ]){
    const s=panels()
    change(s.parts)
    const d=deck(s)
    plans(d)
    assert.deepEqual(panelsOn(d),[])
  }
})

test('An explicit closing page precedes appendices. Comparison, exercise and decision endings retain the panels.',()=>{
  const d=deck(panels(),panels())
  assert.deepEqual(panelsOn(d),[4])
  assert.deepEqual(panelsOn(d,brief('return',3)),[3])
  for(const kind of ['compare','exercise','decision']){
    const spec=brief(kind,3)
    assert.deepEqual(panelsOn(d,spec),[])
    assert.deepEqual(cues(polish(d,null,[],spec).after,'closing-panels'),[])
  }
})

test('Interior headings with local emphasis are review-only. Font changes, titleFocus and full titles stay quiet.',()=>{
  const heading=(role,text='6.9 ms')=>({...middle,emphasis:[{target:'title',role,text}]})
  const d=deck(panels())
  const runs=plans(d).pages[1].nodes.find(n=>n.name==='Title').runs.flat()
  assert.ok(runs.length>1)
  assert.deepEqual(titlesOn(d),[])
  for(const role of ['accent','number','bold','highlight']){
    const local=heading(role)
    const doc={...d,slides:[local,local,local]}
    assert.deepEqual(titlesOn(doc),[2])
    assert.deepEqual(polish(doc).doc,normalize(doc))
    assert.deepEqual(titlesOn({...d,slides:[intro,heading(role,middle.title),panels()]}),[])
  }
  const focus={...panels(),title:'One Curve\nRemains',titleFocus:{text:'Remains',italic:true}}
  Object.assign(focus.parts[0],{size:46,rect:[65,12,1150,132],maxLines:2})
  const full=heading('accent',middle.title)
  full.title+='.'
  const body={...middle,emphasis:[{target:'body',role:'bold',text:'comparison'}]}
  const special=heading('accent')
  const sample=deck(focus,full,body,{...special,kind:'cover'},{...special,kind:'closing'},special,panels())
  plans(sample)
  assert.deepEqual(titlesOn(sample),[8])
  assert.deepEqual(titlesOn(sample,brief('return',3)),[])
})

test('The saved brief survives polish. Recheck changed evidence once, keeping older reports readable.',async t=>{
  const dir=await mkdtemp(path.join(tmpdir(),'ppt-breeze-closure-'))
  t.after(()=>rm(dir,{recursive:true,force:true}))
  const spec=brief('compare')
  spec.closing.asked='latency'
  spec.closing.evidence=['Absent observation']
  const file=path.join(dir,'direction.json'),review=path.join(dir,'critique.json')
  await writeFile(file,JSON.stringify(spec))
  const d=deck(panels())
  const {report}=await readAssessment(d,{brief:file})
  const check=async data=>{
    await writeFile(review,JSON.stringify(data))
    const p=await preparePolish(d,{review})
    return JSON.parse(p.files['polish.json']).remaining.map(f=>f.code).filter(k=>k.startsWith('closing-')).sort()
  }
  assert.deepEqual(await check(report),['closing-anchor','closing-axis'])
  const legacy=structuredClone(report)
  delete legacy.brief
  assert.deepEqual(await check(legacy),['closing-anchor','closing-axis','closing-panels'])
  assert.deepEqual(await check({...report,brief:brief('compare')}),[])
})
