import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import lib from '../vendor/office.cjs'
import {parseEquation} from '../scripts/equations.mjs'
import {normalize} from '../scripts/model.mjs'
import {compileStory} from '../scripts/editor.mjs'
import {previewDocument,review} from '../scripts/preview.mjs'
import {critique,critiqueText,polish} from '../scripts/quality.mjs'
import {makePptx} from '../scripts/office.mjs'
import {makePresentation,checkPresentation} from '../scripts/present.mjs'
import {prepareBeats} from '../scripts/beats.mjs'
import {verify} from '../scripts/verify.mjs'
import {readOffice} from '../scripts/intake.mjs'

const {PptxGenJS,JSZip}=lib
const ratio='Λ = \\frac{ε_d}{ε_{d+2}}'
const example=k=>JSON.parse(readFileSync(new URL('./fixtures/equations.'+k+'.json',import.meta.url)))
const bytes=d=>makePptx(d,PptxGenJS,JSZip)
const slide=(z,n=1)=>z.file('ppt/slides/slide'+n+'.xml').async('string')
const fixture=(props={})=>({theme:'study',typography:'folio',slides:[{
  kind:'spread',title:'比较两次误差',cite:'算例',notes:'分母取后一次误差，须非零。⟦1⟧',
  parts:[
    {type:'title',rect:[64,40,1130,88],size:51},
    {type:'equation',id:'ratio',expr:ratio,rect:[64,156,540,170],size:48,align:'left',tone:'accent',...props},
    {type:'text',text:'d = 3',role:'math',rect:[626,156,480,94],size:30},
    {type:'text',text:'取第 5 次误差。',rect:[64,415,960,81],size:32}
  ],
  emphasis:[{target:'part.3',role:'highlight',text:'第 5 次'}]
}]})

test('解析封闭语法，保留下标、分式、运算顺序和字形',()=>{
  assert.deepEqual(parseEquation(ratio),parseEquation('\\Lambda=\\frac{\\epsilon_{d}}{\\varepsilon_{d+2}}'))
  assert.deepEqual(parseEquation('a_i^2'),parseEquation('a^2_i'))
  assert.deepEqual(parseEquation('(a-b)^2 + 0.45 × β'),parseEquation('(a−b)^2+0.45\\times\\beta'))
  assert.deepEqual(parseEquation('x_{k+1} ≤ 2α'),parseEquation('x_{k+1}\\leq 2\\alpha'))
  const den=parseEquation(ratio).items[2].den.items[0]
  assert.equal(den.base.value,'ε')
  assert.deepEqual(den.sub.items.map(n=>n.value),['d','+','2'])
  assert.equal(parseEquation('E=mc^2').items.at(-1).base.value,'c')
  const d=normalize(fixture())
  assert.deepEqual(normalize(d),d)
  assert.equal(d.slides[0].parts[1].expr,ratio)
})

test('拒绝原始 XML、外部命令、不完整标记、过深嵌套与未知字段',()=>{
  for(const expr of [1,null,{},['x'],'',' ','x'.repeat(257),'x\n+y','x\t+y','x\u2028+y','x\u200By',
    '<m:r/>','<script>alert(1)</script>','x&y','\\input{x}','\\sqrt{2}','\\sum_i','\\href{a}{b}',
    '\\frac','\\frac{a}','\\frac{a}{}','\\frac{a}{b','\\frac{a}b','(x+y]','x_{d+2','x^','x_{2}_1','x^2^4',
    'x_{}','_x','x^+','x++','x==2','2.3.4','1 2','x×÷2','x²','{}','('.repeat(9)+'x'+')'.repeat(9)])
    assert.throws(()=>normalize(fixture({expr})),/part\.1 ratio，公式/,String(expr))
  for(const props of [{align:'baseline'},{tone:'paper'},{size:0},{xml:'<m:r/>'},{omml:'x'},{text:'also visible'},{role:'math'}])
    assert.throws(()=>normalize(fixture(props)),/公式/)
})

test('Office 只有一个数学框，数字正体，普通 math 仍是可编辑文字，备注和强调原样保留',async()=>{
  const d=fixture(),data=await bytes(d),z=await JSZip.loadAsync(data)
  const report=await verify(data,d,JSZip),xml=await slide(z)
  assert.equal(report.nativeEquations,1)
  assert.equal(report.notes,1)
  assert.equal(report.pictures,0)
  assert.equal((xml.match(/<a14:m\b/g)||[]).length,1)
  assert.doesNotMatch(xml,/<mc:(?:AlternateContent|Fallback)|<p:grpSp>|<p:pic>|\\frac/)
  assert.match(xml,/<a14:m xmlns:a14="http:\/\/schemas.microsoft.com\/office\/drawing\/2010\/main">/)
  assert.match(xml,/<m:jc m:val="left"/)
  assert.match(xml,/<m:f>.*<m:num><m:sSub>.*<m:den><m:sSub>/)
  const runs=[...xml.matchAll(/<m:r>.*?<\/m:r>/g)].map(m=>m[0])
  assert.deepEqual(runs.map(r=>[r.match(/<m:t>(.*?)<\/m:t>/)[1],r.match(/<m:sty m:val="(.)"/)[1]]),
    [['Λ','p'],['=','p'],['ε','i'],['d','i'],['ε','i'],['d','i'],['+','p'],['2','p']])
  assert.ok(runs.every(r=>r.includes('sz="3600"')&&r.includes('typeface="Cambria Math"')&&r.includes('val="225AD9"')))
  assert.match(xml,/<a:t>d = 3<\/a:t>/)
  assert.match(xml,/<a:highlight>/)
  const notes=await z.file('ppt/notesSlides/notesSlide1.xml').async('string')
  assert.match(notes,/分母取后一次误差/)
  assert.doesNotMatch(notes,/<a14:m/)
  const {markdown}=await readOffice(data,'pptx',JSZip)
  assert.ok(markdown.includes('Λ=\\frac{ε_{d}}{ε_{d+2}}'))
  const html=previewDocument(d)
  assert.match(html,/<mfrac>.*<msub>.*<mi>ε<\/mi>.*<mn>2<\/mn>/)
  assert.doesNotMatch(html,/<script|\\frac/)
  assert.match(html,/分母取后一次误差/)
})

test('check 拒绝结构、位置、字号、字形、内容或数量被改动的原生公式',async()=>{
  const d=fixture(),z=await JSZip.loadAsync(await bytes(d)),xml=await slide(z)
  const sp=xml.match(/<p:sp>.*?<\/p:sp>/g).find(s=>s.includes('<a14:m'))
  for(const edit of [
    s=>s.replace('m:val="bar"','m:val="noBar"'),
    s=>s.replaceAll('m:sSub','m:sSup').replaceAll('m:sub','m:sup'),
    s=>s.replace('<m:t>2</m:t>','<m:t>3</m:t>'),
    s=>s.replace('m:sty m:val="p"','m:sty m:val="i"'),
    s=>s.replace('Cambria Math','Arial'),
    s=>s.replace('sz="3600"','sz="1800"'),
    s=>s.replace('val="225AD9"','val="FFFFFF"'),
    s=>s.replace('x="609600"','x="610000"'),
    s=>s.replace(/<p:cNvPr id="\d+"/,'<p:cNvPr id="1"'),
    s=>s.replace(/<a14:m.*?<\/a14:m>/,'<a:r><a:t>Λ</a:t></a:r>'),
    s=>s.replace(/<a14:m.*?<\/a14:m>/,'$&$&'),
    ()=>''
  ]){
    const changed=edit(sp)
    assert.notEqual(changed,sp)
    z.file('ppt/slides/slide1.xml',xml.replace(sp,changed))
    await assert.rejects(verify(await z.generateAsync({type:'uint8array'}),d,JSZip),/原生公式/)
  }
})

test('复合上标、可伸缩括号与分数的平方保持分组，另存文字可读',async()=>{
  const expr='(α + β)^{-2} = \\frac{1}{[α + β]}^2'
  const d=fixture({expr,size:27,align:'right'})
  const data=await bytes(d),xml=await slide(await JSZip.loadAsync(data))
  await verify(data,d,JSZip)
  assert.match(xml,/<m:jc m:val="right"/)
  assert.match(xml,/<m:begChr m:val="\("/)
  assert.match(xml,/<m:begChr m:val="\["/)
  assert.match(xml,/<m:e><m:f>.*<\/m:f><\/m:e><m:sup>/)
  assert.match(previewDocument(d),/<msup><mfrac>/)
  const {markdown}=await readOffice(data,'pptx',JSZip)
  assert.ok(markdown.includes('(α+β)^{−2}=\\frac{1}{[α+β]}^{2}'))
})

test('审稿能区分两道式子，检查框大小与相交，打磨和 keep 保留完整表达式',async()=>{
  const d=fixture()
  d.slides.push(fixture({expr:'Λ = \\frac{ε_d}{ε_{d+4}}'}).slides[0])
  const audit=critique(d)
  assert.equal(audit.metrics[0].equations,1)
  assert.ok(!audit.findings.some(f=>f.code==='repeat-page'))
  assert.equal(polish(d).doc.slides[0].parts[1].expr,ratio)
  const small=fixture({rect:[64,156,60,30]})
  assert.ok(critique(small).findings.some(f=>f.code==='fit'&&f.evidence.includes('公式放不下')))
  await assert.rejects(bytes(small),/公式放不下/)
  assert.ok(review(fixture({rect:[64,380,540,180]})).issues.some(t=>t.includes('相交')))
  const [s]=d.slides,story={pages:[{kind:'spread',claim:s.title,evidence:{parts:s.parts},keep:[ratio]}]}
  assert.ok(compileStory(story))
  story.pages[0].keep=['2']
  assert.throws(()=>compileStory(story),/漏掉关键口径/)
  const anchored=key=>critique(d,[],{version:1,direction:'先认分母',closing:{
    page:1,kind:'exercise',question:s.title,evidence:[key]
  }}).findings.some(f=>f.code==='closing-anchor')
  assert.equal(anchored(ratio),false)
  assert.equal(anchored('2'),true)
})

test('公开样例含双标和数值分式，点击整式，分步版和预演按拍显现',async()=>{
  const d=compileStory(example('story')),beats=example('beats')
  assert.deepEqual(review(d).issues,[])
  const base=await JSZip.loadAsync(await bytes(d))
  const result=await makePresentation(d,beats,PptxGenJS,JSZip),live=await JSZip.loadAsync(result.pptx)
  const steps=await JSZip.loadAsync(result.steps),second=await slide(live,2)
  assert.equal(result.report.package.nativeEquations,7)
  assert.match(critiqueText({...critique(d),package:result.report.package}),/7 个原生公式/)
  assert.match(await slide(live),/<m:sSubSup>.*<m:sub>.*<m:sup>/)
  assert.match(result.html,/<msubsup>/)
  assert.equal(second.replace(/<p:timing>.*?<\/p:timing>/,''),await slide(base,2))
  const ids=[...second.matchAll(/<p:cNvPr id="(\d+)" name="Equation \d+"/g)].map(m=>+m[1])
  assert.deepEqual(result.report.pages[0].targets.slice(0,2).map(t=>t.spid),ids)
  for(const [i,count] of [0,1,2,2].entries())
    assert.equal(((await slide(steps,i+2)).match(/<a14:m\b/g)||[]).length,count)
  assert.ok((await checkPresentation(d,beats,result,PptxGenJS,JSZip)).verified)
  const p=beats.pages[0]
  p.effect='wipe'
  assert.throws(()=>prepareBeats(d,beats),/wipe/)
  p.effect='focus'
  p.animation_beats=[{cue:'观察分母。'},{cue:'关注整个算式。',highlight:['ratio']}]
  assert.throws(()=>prepareBeats(d,beats),/聚焦/)
})
