import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import lib from '../vendor/office.cjs'
import {parseEquation,planEquation,equationSVG} from '../scripts/equations.mjs'
import {mathFrame,equationShape} from '../scripts/equation-office.mjs'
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

test('函数和多字母正体上下标在原生数学和预览中一致，普通相邻变量的语义保持不变',async()=>{
  const expr='\\ln F_L(t)=\\ln F_0+t\\ln(1-2\\epsilon)'
  const d=fixture({expr,size:21})
  for(const e of ['\\log_2(x)+\\exp(-t)','P_{\\mathrm{err}}^{\\mathrm{fit}}=R_\\star','P_\\mathrm{err}=\\frac{x}{y}'])
    d.slides.push(fixture({expr:e,size:25}).slides[0])
  const data=await bytes(d),z=await JSZip.loadAsync(data),html=previewDocument(d)
  assert.equal((await verify(data,d,JSZip)).nativeEquations,4)
  const plain=parseEquation('ln(x)').items.slice(0,2)
  assert.deepEqual(plain.map(n=>[n.value,n.italic]),[['l',true],['n',true]])
  assert.deepEqual(parseEquation('R_⋆'),parseEquation('R_\\star'))
  for(const [page,word] of [[1,'ln'],[2,'exp'],[2,'log'],[3,'err'],[3,'fit'],[3,'⋆'],[4,'err']]){
    const xml=await slide(z,page)
    const run=xml.match(/<m:r>.*?<\/m:r>/g).find(v=>v.includes('<m:t>'+word+'</m:t>'))
    assert.match(run,/<m:sty m:val="p"/)
    assert.ok(html.includes('<mi mathvariant="normal">'+word+'</mi>'))
  }
  assert.match(await slide(z,1),/<m:t>\u2009<\/m:t>/)
  assert.match(html,/<mi mathvariant="normal">ln<\/mi><mspace width="0.167em"\/><msub>/)
  assert.match(html,/<msub><mi mathvariant="normal">log<\/mi><mn>2<\/mn>/)
  assert.match(html,/<msubsup><mi>P<\/mi><mi mathvariant="normal">err<\/mi><mi mathvariant="normal">fit<\/mi>/)
  assert.match(html,/aria-label="ln F_\{L\}\(t\)=ln F_\{0\}\+t ln\(1−2ε\)"/)
  assert.match(previewDocument(fixture({expr:'20^{+15}_{-6}\\mathrm{d}'})),/<\/msubsup><mspace width="0.167em"\/><mi mathvariant="normal">d<\/mi>/)
})

test('正体命令只允许受限标签，函数后缺项、伪造旧标记、注入与宏均拒绝',()=>{
  for(const expr of ['\\ln','x+\\log','\\log_2','\\exp(-t)+\\ln=2','\\ln()','(\\exp)','\\lnx',
    '\\mathrm','\\mathrm{}','\\mathrm{a b}','\\mathrm{a-}','\\mathrm{3--D}','\\mathrm{_2}','\\mathrm{a_b}','\\mathrm{a^b}',
    '\\mathrm{'+('a'.repeat(25))+'}','\\mathrm{\\frac{x}{y}}','\\mathrm{a\u200bb}','\\mathrm{a}{b}',
    '\\mathrm{<m:t/>}','\\mathrm{a"&b}','\\mathrm{χ}','\\text{err}','\\operatorname{log}(x)','R_★',
    '('.repeat(8)+'\\mathrm{x}'+')'.repeat(8)])
    assert.throws(()=>normalize(fixture({expr})),/公式/,expr)
  assert.throws(()=>normalize(fixture({legacyEquationFrame:true})),/公式/)
})

test('预留区不随实际数学框缩小，左中右和垂直中点准确，稀疏区域不改变形状与字号',()=>{
  const shape=(expr,rect,align='center',size=28)=>planEquation({expr,rect,size,align},'222222',0)
  const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-6,a+' vs '+b)
  for(const expr of ['20^{+15}_{-6}\\mathrm{d}','18.767^{+0.004}_{-0.003}\\mathrm{d}',
    '\\ln F_L(t)\\approx\\ln F_0-2\\epsilon t','1/\\Lambda_{3/5}=\\epsilon_5/\\epsilon_3',
    '\\delta\\approx(\\frac{R_p}{R_\\star})^2','1.7\\times10^{-6}','P_{\\mathrm{err}}']){
    const reference=mathFrame(shape(expr,[12,7,802,216]))
    for(const [align,a] of [['left',0],['center',.5],['right',1]]){
      const rect=[64,120,1148,460],v=shape(expr,rect,align),box=mathFrame(v)
      assert.deepEqual([v.x,v.y,v.w,v.h],rect)
      near(box.w,reference.w);near(box.h,reference.h)
      near(box.x+a*box.w,v.x+a*v.w);near(box.y+.5*box.h,v.y+.5*v.h)
      assert.ok(box.w<v.w&&box.h<v.h)
      const xml=equationShape(v,3)
      const m=xml.match(/<a:off x="(\d+)" y="(\d+)"\/><a:ext cx="(\d+)" cy="(\d+)"\/>/)
      for(const [i,px] of [box.x,box.y,box.w,box.h].entries())assert.ok(Math.abs(px*9525-Number(m[i+1]))<=1)
      assert.match(xml,/sz="2100"/)
      assert.match(equationSVG(v),/x="64" y="120" width="1148" height="460"/)
    }
  }
  const aspect=v=>{const b=mathFrame(v);return b.w/b.h}
  assert.ok(aspect(shape('\\frac{a}{b}',[64,120,450,210]))<aspect(shape('a/b',[64,120,450,210])))
  const height=expr=>mathFrame(shape(expr,[64,120,750,225])).h
  assert.ok(height('x^{+a}_{-b}')>height('x^{+a}'))
  assert.ok(height('(a+b)^t')>height('x^t'))
  assert.ok(height('\\frac{x_1}{y_2}')>height('\\frac{x}{y}'))
  assert.equal(height('1.7\\times10^{-6}'),height('1.6\\times10^{-7}'))
  // Older valid slots sometimes have room for the glyph but not the extra
  // padding. Never change point size, or start refusing these documents.
  const compact=shape('x',[30.5,50.5,31,48],'right',40)
  near(aspect(compact),aspect(shape('x',[30,50,500,220],'right',40)))
  assert.ok(mathFrame(compact).w<=31)
  assert.match(equationShape(compact,1),/sz="3000"/)
  assert.throws(()=>shape('x',[30,50,30,48],'right',40),/公式放不下/)
})

test('拒绝原始 XML、外部命令、不完整标记、过深嵌套与未知字段',()=>{
  for(const expr of [1,null,{},['x'],'',' ','x'.repeat(257),'x\n+y','x\t+y','x\u2028+y','x\u200By',
    '<m:r/>','<script>alert(1)</script>','x&y','\\input{x}','\\sqrt{}','\\sum_i','\\href{a}{b}',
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

// Recreate the exact pre-tightening transforms independently of mathFrame.
async function reserveFrames(data,d,{guide,onlyPage,boxOnly=false}={}){
  const z=await JSZip.loadAsync(data)
  for(const file of z.file(/^ppt\/slides\/slide\d+\.xml$/)){
    const slide=Number(file.name.match(/slide(\d+)\.xml$/)[1])
    const page=guide?guide[slide-1].page:slide
    if(onlyPage&&page!==onlyPage)continue
    const xml=await file.async('string')
    z.file(file.name,xml.replace(/<p:sp>[\s\S]*?<\/p:sp>/g,sp=>{
      if(!sp.includes('<a14:m '))return sp
      const n=Number(sp.match(/name="Equation (\d+)"/)[1])
      const [x,y,w,h]=d.slides[page-1].parts[n-1].rect.map(v=>Math.round(9525*v))
      const pos='<a:xfrm><a:off x="'+x+'" y="'+y+'"/><a:ext cx="'+w+'" cy="'+h+'"/></a:xfrm>'
      const old=sp.replace(/<a:xfrm>.*?<\/a:xfrm>/,pos)
      return boxOnly?old:old.replace(' vert="horz"','')
    }))
  }
  return z.generateAsync({type:'uint8array'})
}

test('只接受整套准确的旧版公式框，拒绝新版回填大框、跨页混用、替换分步文件和旧版不支持的语法',async()=>{
  const d=compileStory(example('story')),score=example('beats')
  const current=await bytes(d)
  assert.equal((await verify(current,d,JSZip)).legacyEquationFrames,undefined)
  assert.equal((await verify(await reserveFrames(current,d),d,JSZip)).legacyEquationFrames,true)
  for(const opt of [{onlyPage:2},{boxOnly:true}]){
    const changed=await reserveFrames(current,d,opt)
    await assert.rejects(verify(changed,d,JSZip),/原生公式/)
  }
  for(const expr of ['\\ln(x)','P_{\\mathrm{err}}','R_\\star','\\sqrt{a}','\\sum_i x_i','\\|x\\|','\\nabla f','\\partial x']){
    const next=fixture({expr}),bad=await reserveFrames(await bytes(next),next)
    await assert.rejects(verify(bad,next,JSZip),/原生公式/)
  }
  const now=await makePresentation(d,score,PptxGenJS,JSZip)
  const old={pptx:await reserveFrames(now.pptx,d),
    steps:await reserveFrames(now.steps,d,{guide:now.report.guide}),html:now.html}
  const validate=files=>checkPresentation(d,score,files,PptxGenJS,JSZip)
  assert.ok((await validate(old)).verified)
  await assert.rejects(validate({...now,steps:old.steps}),/兼容分步版/)
  await assert.rejects(validate({...old,steps:now.steps}),/不符/)
  await assert.rejects(validate({...old,html:old.html+'x'}),/不符/)
})

test('同一放映包可同时沿用旧公式框和旧换行，但不能换入自动换行预演',async()=>{
  const d=compileStory(example('story')),score=example('beats')
  const p=d.slides[0].parts[1]
  Object.assign(p,{text:'The distance from the target is measured in centimetres. Measure first along the horizontal axis, then along the vertical axis.',
    rect:[66,132,1080,114],size:27,min:24,maxLines:3})
  const fixed=structuredClone(d)
  fixed.slides[0].parts[1].wrap='fixed'
  const old=await makePresentation(fixed,score,PptxGenJS,JSZip)
  const auto=await makePresentation(d,score,PptxGenJS,JSZip)
  assert.notEqual(auto.html,old.html)
  const files={pptx:await reserveFrames(old.pptx,d),
    steps:await reserveFrames(old.steps,d,{guide:old.report.guide}),html:old.html}
  assert.ok((await checkPresentation(d,score,files,PptxGenJS,JSZip)).verified)
  await assert.rejects(checkPresentation(d,score,{...files,html:auto.html},PptxGenJS,JSZip),/不符/)
})
