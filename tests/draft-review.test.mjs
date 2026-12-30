import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {existsSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {review} from '../scripts/preview.mjs'
import {critique} from '../scripts/quality.mjs'
import {readAssessment,preparePolish} from '../scripts/review-files.mjs'

const jpg=fileURLToPath(new URL('fixtures/low-rank.jpg',import.meta.url))
const media={src:'data:image/jpeg;base64,'+readFileSync(jpg).toString('base64')}
const header={type:'title',rect:[64,31,1152,78],size:42}
const page=(title,alt,image={media})=>({kind:'spread',title,notes:'Inspect the image.',
  parts:[header,{type:'image',id:'source',rect:[64,180,740,450],alt,...image}]})
const codes=report=>report.pageFindings.map(f=>f.code)
const task={version:1,direction:'Locate the detail.',figures:[{page:1,of:'source',task:'detail',anchors:['corner']}]}

test('出稿直接提示图面和同页问题，保留旧警告、原稿和独立审稿的边界',()=>{
  const caption=(x,text,role)=>({type:'text',rect:[x,170,515,90],size:24,text,role})
  const d={language:'en',slides:[
    page('A Survey in 20 Days','The final 10 days'),
    page('Panel A shows the optical path','Panels A–D show the apparatus and three data series.'),
    {kind:'table',title:'Test of 1/Λ3/5',rows:[['Mode','Error'],['A','1%'],['B','2%']],emphasisRow:2,notes:'Compare the rows.',cite:'Test'},
    {kind:'table',title:'Fitted results',rows:[['Group','Rate'],['A','0.1576'],['B','0.9983']],cite:'Test'},
    {kind:'spread',title:'Signals',notes:'Compare the measurements.',parts:[header,
      caption(50,'The first sample is measured at noon.','book'),caption(660,'The second sample is measured at night.','text'),
      {type:'text',text:'Temperature',rect:[52,432,168,32],size:22},
      {type:'equation',rect:[241,359,760,180],expr:'1.7 × 10^{-6}',size:42,align:'left'}]}
  ]}
  const original=structuredClone(d),audit=review(d),full=critique(d)
  assert.deepEqual(d,original)
  assert.deepEqual(audit.issues,[])
  assert.ok(audit.warnings.every(w=>typeof w==='string'))
  assert.ok(audit.warnings.some(w=>w.includes('讲稿留空')))
  assert.deepEqual(codes(audit),['figure-window','figure-coverage','math-text','metric-emphasis','reading-precision','inline-math-size','peer-type'])
  for(const f of audit.pageFindings){
    const matches=audit.warnings.filter(w=>w.includes('['+f.priority+' '+f.code+']')&&w.includes('第 '+f.page+' 页'))
    assert.equal(matches.length,1)
    assert.ok(matches[0].includes(f.evidence)&&matches[0].includes(f.fix))
    assert.equal(full.findings.filter(h=>h.page===f.page&&h.code===f.code&&h.evidence===f.evidence).length,1)
  }
  assert.ok(full.findings.some(f=>f.code==='table-span'))
  assert.deepEqual(codes(review({slides:[page('Survey in 20 Days','10 days')]})),[])
  assert.deepEqual(codes(review({slides:[{...d.slides[2],title:'δ ≈ (R/R★)²',emphasisRow:1}]})),['math-text'])
})

test('白边复查读取实际纸色，一条提醒保留全部相关页码',()=>{
  // 64 × 48 RGB sample with a dark central rectangle and a white rim.
  const src='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAAAwCAIAAAAuKetIAAAAWElEQVR4nO3PAQ2AMAADwWmYBhTg3xuIIOHZuE8F9Ma1eKM+8DSAOoA6gDqAOoA6gDqAun8A5nG+OQAAAAAAAAAAAICdAF8OoA6gDqAOoA6gDqAOoG55wA3b3kS8TtRISgAAAABJRU5ErkJggg=='
  const slides=['Early signal','Later signal'].map(s=>page(s,'Sample',{media:{src}}))
  const warm=review({slides,paper:'warm'})
  assert.deepEqual(codes(warm),['figure-paper'])
  assert.deepEqual(warm.pageFindings[0].pages,[1,2])
  assert.equal(warm.warnings.filter(w=>w.includes('figure-paper')).length,1)
  assert.match(warm.warnings.find(w=>w.includes('figure-paper')),/\] 第 1、2 页.*#[A-F0-9]{6}/u)
  assert.deepEqual(codes(review({slides,paper:'white'})),[])
})

test('未指定任务不猜图。声明读图目标后保留方向稿和面板复核两项提示',()=>{
  const d={slides:[page('Overview','3×3 grid of plots')]}
  assert.deepEqual(codes(review(d)),[])
  assert.deepEqual(codes(review(d,task)),['figure-view','figure-coverage'])
  assert.throws(()=>review(d,{...task,figures:[{...task.figures[0],page:2}]}),/页码/u)
  const closing={version:1,direction:'Read the outcome.',closing:{page:1,kind:'return',question:'Overview',evidence:['Missing detail']}}
  const audit=review(d,closing)
  assert.deepEqual(codes(audit),['closing-anchor'])
  assert.equal(audit.pageFindings[0].priority,'P1')
  assert.deepEqual(audit.issues,[])
})

test('CLI 出稿与检查共用方向稿，打磨继承独立审稿中的方向，允许显式更新',t=>{
  const dir=mkdtempSync(join(tmpdir(),'breeze-draft-review-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const cli=fileURLToPath(new URL('../scripts/ppt-breeze.mjs',import.meta.url))
  const save=(name,obj)=>writeFileSync(join(dir,name),'\uFEFF'+JSON.stringify(obj))
  const read=name=>JSON.parse(readFileSync(join(dir,name),'utf8'))
  const run=(...args)=>spawnSync(process.execPath,[cli,...args],{cwd:dir,encoding:'utf8',windowsHide:true})
  const ok=(...args)=>{
    const r=run(...args)
    assert.equal(r.status,0,r.stderr)
    return JSON.parse(r.stdout)
  }
  const {kind,title,parts,notes}=page('Overview','3×3 grid of plots',{imageSlot:1})
  save('story.json',{language:'en',pages:[{kind,claim:title,narration:notes,evidence:{parts}}]})
  save('brief.json',task)
  const args=['--brief','brief.json']
  const composed=ok('compose','story.json','first',...args,'--image',jpg)
  assert.deepEqual(codes(composed),['figure-view','figure-coverage'])
  assert.deepEqual(read('first/review.json'),composed)
  const deck='first/deck.json'
  assert.equal(read(deck).brief,undefined)
  const built=ok('build',deck,'second',...args)
  assert.deepEqual(read('second/review.json'),built)
  assert.deepEqual(built.pageFindings,composed.pageFindings)
  assert.deepEqual(codes(ok('check',deck)),[])
  assert.deepEqual(ok('check',deck,...args).pageFindings,built.pageFindings)
  const checked=ok('check',deck,'first/slides.pptx',...args)
  assert.equal(checked.package.slides,1)
  assert.deepEqual(checked.pageFindings,built.pageFindings)
  ok('critique',deck,'analysis',...args)
  const previous=['--review','analysis/critique.json']
  const polished=ok('polish',deck,'third',...previous)
  assert.deepEqual(polished.pageFindings,built.pageFindings)
  assert.deepEqual(read('third/polish.json').brief.figures,task.figures)
  save('updated.json',{version:1,direction:'Discuss the complete figure.'})
  const updated=ok('polish',deck,'last',...previous,'--brief','updated.json')
  assert.deepEqual(codes(updated),[])
  assert.equal(read('last/polish.json').brief.direction,'Discuss the complete figure.')
  save('invalid.json',{...task,version:2})
  const invalid=run('build',deck,'invalid','--brief','invalid.json')
  assert.notEqual(invalid.status,0)
  assert.match(invalid.stderr,/version 1/u)
  assert.equal(existsSync(join(dir,'invalid')),false)
  assert.notEqual(run('build',deck,'--brief').status,0)
  assert.equal(existsSync(join(dir,'--brief')),false)
  for(const flags of [['--brief'],[...args,...args],['--unknown','brief.json']])
    assert.notEqual(run('check',deck,...flags).status,0)
})

test('显式替换方向稿时，不再引用旧版撤下的收尾问题',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'breeze-draft-brief-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const d={slides:[page('Overview','Diagram')]}
  const brief=join(dir,'brief.json'),review=join(dir,'critique.json')
  const spec={version:1,direction:'Trace the signal.'}
  writeFileSync(brief,JSON.stringify({...spec,closing:{page:1,kind:'return',question:'Overview',evidence:['Missing detail']}}))
  const {report}=await readAssessment(d,{brief})
  assert.ok(report.findings.some(f=>f.code==='closing-anchor'))
  writeFileSync(review,JSON.stringify(report))
  writeFileSync(brief,JSON.stringify(spec))
  const {files}=await preparePolish(d,{review,brief})
  assert.equal(JSON.parse(files['polish.json']).remaining.some(f=>f.code==='closing-anchor'),false)
})
