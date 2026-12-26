// Synthetic decks only. Run with node --test tests/study-layout.test.mjs.
import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import fs from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import lib from '../vendor/office.cjs'
import {readLayout} from '../scripts/layout-geometry.mjs'
import {studyLayout} from '../scripts/study-layout.mjs'

const {JSZip,PptxGenJS}=lib
const root=fileURLToPath(new URL('../',import.meta.url))
const secret='NeverPublish8472'
const rel=(id,type,target,mode='')=>`<Relationship Id="${id}" Type="urn:office/${type}" Target="${target}" ${mode}/>`
const rels=s=>'<Relationships>'+s+'</Relationships>'
const contentType='<Types><Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/></Types>'
const document=(body,tag='sld',attrs='')=>`<p:${tag} ${attrs}><p:cSld><p:spTree>${body}</p:spTree></p:cSld></p:${tag}>`
const transform=(x,y,w,h,attrs='',extra='')=>`<a:xfrm ${attrs}><a:off x="${x}" y="${y}"/><a:ext cx="${w}" cy="${h}"/>${extra}</a:xfrm>`
const ph=(type,idx)=>`<p:ph ${type?'type="'+type+'"':''} idx="${idx}"/>`
const sp=(box,placeholder='',words=secret,hidden='')=>`<p:sp><p:nvSpPr><p:cNvPr name="${secret}" ${hidden}/><p:nvPr>${placeholder}</p:nvPr></p:nvSpPr><p:spPr>${box}</p:spPr><p:txBody><a:p><a:r><a:t>${words}</a:t></a:r></a:p></p:txBody></p:sp>`
const text=(...args)=>sp(transform(...args))
const pic=(...args)=>`<p:pic><p:spPr>${transform(...args)}</p:spPr></p:pic>`
const frame=(kind,...args)=>`<p:graphicFrame>${transform(...args)}<a:graphic><a:graphicData><c:${kind}/></a:graphicData></a:graphic></p:graphicFrame>`
const heading=sp(transform(80,36,840,60),ph('title',0))
const charts=heading+frame('chart',80,156,520,300)+text(630,200,290,96)
const pair=heading+pic(80,160,380,260)+pic(540,160,380,260)+text(80,450,840,54)
function parts(slides){
  // Reversed member names, unrelated orphan slide, independent relationship IDs.
  const files={
    '[Content_Types].xml':contentType,
    'ppt/presentation.xml':'<p:presentation><p:sldIdLst>'+slides.map((_,i)=>`<p:sldId id="${i+256}" z:id="r${i}"/>`).join('')+'</p:sldIdLst><p:sldSz cx="1000" cy="600"/></p:presentation>',
    'ppt/_rels/presentation.xml.rels':rels(slides.map((_,i)=>rel('r'+i,'slide','slides/s'+(slides.length-i)+'.xml')).reverse().join('')),
    'ppt/slides/slide99.xml':document(charts),
    'ppt/notesSlides/notesSlide1.xml':'<!DOCTYPE not-read>'+secret,
    'ppt/media/original.bin':secret,'docProps/core.xml':secret
  }
  slides.forEach((s,i)=>{files['ppt/slides/s'+(slides.length-i)+'.xml']=s.startsWith('<p:sld ')?s:document(s)})
  return files
}
async function zip(slides,extra={}){
  const z=new JSZip()
  for(const [k,v] of Object.entries({...parts(slides),...extra}))z.file(k,v)
  return z.generateAsync({type:'nodebuffer',compression:'DEFLATE'})
}
async function working(t){
  const dir=await fs.mkdtemp(join(tmpdir(),'breeze-study-'))
  t.after(()=>fs.rm(dir,{recursive:true,force:true}))
  const write=async(name,bytes)=>{
    const file=join(dir,name+'.pptx')
    await fs.writeFile(file,bytes,{flag:'wx'})
    return file
  }
  return {dir,write,run:async(slides,intent='',suffix='result',extra={})=>{
    const input=await write(secret+suffix,await zip(slides,extra))
    return studyLayout({inputs:[input],output:join(dir,suffix),intent})
  }}
}
const close=(actual,expected)=>assert.ok(Math.abs(actual-expected)<1e-7,actual+' ≠ '+expected)

test('nested child origins, unequal scales, flips, physical rotation and malformed shapes',async()=>{
  const group=(x,s)=>`<p:grpSp><p:grpSpPr>${x}</p:grpSpPr>${s}</p:grpSp>`
  const outer=transform(100,100,500,300,'flipH="1"','<a:chOff x="20" y="10"/><a:chExt cx="250" cy="150"/>')
  const inner=transform(20,10,100,75,'','<a:chOff x="30" y="10"/><a:chExt cx="50" cy="25"/>')
  const shapes=group(outer,group(inner,pic(30,10,25,25)))+pic(300,100,100,200,'rot="5400000"')+
    pic(-20,0,100,120)+pic(980,0,500,80)+pic(10,10,'NaN',20)+pic(0,0,0,2)+
    group(transform(0,0,1,1),pic(1,2,3,4))+sp(transform(20,20,100,100),'',secret,'hidden="1"')
  const {objects,counters}= (await readLayout(await zip([shapes]),JSZip)).pages[0]
  assert.equal(objects.length,3)
  for(const [i,expected] of [[0,[.5,1/6,.1,.25]],[1,[.25,.25,.2,1/6]],[2,[0,0,.08,.2]]]){
    for(const [j,k] of ['x','y','w','h'].entries())close(objects[i][k],expected[j])
  }
  assert.equal(counters.clipped,1)
  assert.equal(counters.invalid,4)
})

test('slide placeholder index resolves layout then master type, retaining partial overrides',async()=>{
  const body=sp('',ph('',4))+sp('',ph('',5))+sp(transform(100,100,200,200),ph('ftr',6))
  const layout=sp('',ph('ctrTitle',4))+sp('<a:xfrm><a:off x="160" y="180"/></a:xfrm>',ph('obj',5))
  const master=sp(transform(80,36,840,60),ph('title',22))+sp(transform(10,10,500,300),ph('body',31))
  const raw=await zip([body],{
    'ppt/slides/_rels/s1.xml.rels':rels(rel('r7','slideLayout','../slideLayouts/other.xml')),
    'ppt/slideLayouts/other.xml':document(layout,'sldLayout'),
    'ppt/slideLayouts/_rels/other.xml.rels':rels(rel('r1','slideMaster','/ppt/slideMasters/first.xml')),
    'ppt/slideMasters/first.xml':document(master,'sldMaster')
  })
  const result=await readLayout(raw,JSZip)
  assert.doesNotMatch(JSON.stringify(result),new RegExp(secret))
  const {objects,counters}=result.pages[0]
  assert.equal(counters.inherited,2)
  assert.deepEqual(objects.map(b=>b.kind),['heading','text'])
  close(objects[0].x,.08);close(objects[1].x,.16);close(objects[1].y,.3)
  close(objects[1].w,.5);close(objects[1].h,.5)
})

test('a horizontal pair with a shared caption outranks a stack and mixed media',async t=>{
  const {run}=await working(t)
  const column=pic(80,80,840,180)+pic(80,290,840,180)+text(80,490,840,54)
  const mixed=heading+pic(80,160,380,260)+frame('tbl',540,160,380,260)+text(80,450,840,54)
  const result=await run([column,mixed,charts,pair],'two images side by side with a caption below')
  assert.equal(result.language,'en')
  assert.equal(result.summary.matches,1)
  const best=result.examples[0]
  assert.equal(best.page,4)
  assert.deepEqual(best.matched,['row','figure','below'])
  assert.deepEqual(best.pair,{axis:'row',gapPct:8})
  assert.deepEqual(best.annotation,{side:'below',scope:'pair',gapPct:5,spanPct:9})
  assert.deepEqual(best.marginsPct,{left:8,top:6,right:8,bottom:16})
  assert.equal(best.centerPct.x,50)
  assert.match(best.guide.avoid,/scale bars/)
  assert.ok(result.examples.slice(1).every(v=>v.fit==='partial'&&v.missing.includes('row')))
})

test('overlays count once, intentional offsets survive, empty strips include the margin',async t=>{
  const {run}=await working(t)
  const result=await run([pic(120,100,400,300)+text(140,120,200,80)],'单图，非对称')
  const d=result.examples[0]
  assert.equal(d.coveragePct,20)
  assert.equal(d.lead.areaPct,20)
  assert.deepEqual(d.centerPct,{x:32,y:42})
  assert.equal(d.asymmetric,true)
  assert.equal(d.fit,'match')
  assert.equal(d.annotation,null)
  assert.deepEqual(d.clearStrip,{side:'right',spanPct:48})
  assert.match(d.guide.balance,/偏置/)
  assert.match(d.guide.spacing,/含页边距/)
})

test('hidden, flattened and near-duplicate slides remain visible as gaps in the sequence',async t=>{
  const {run}=await working(t)
  const alternate='<mc:AlternateContent><mc:Choice>'+charts+'</mc:Choice><mc:Fallback>'+pair+'</mc:Fallback></mc:AlternateContent>'
  const result=await run([alternate,document(pair,'sld','show="0"'),pic(0,0,1000,600),charts,heading,pair],'一张图表配侧注')
  assert.deepEqual(result.summary,{references:1,pages:6,hidden:1,filtered:2,repeated:1,examples:1,matches:1})
  assert.deepEqual(result.intent,['single','chart','side'])
  const r=result.references[0],d=result.examples[0]
  assert.equal(r.sequence[1].skip,'hidden')
  assert.equal(r.sequence[2].skip,'flattened')
  assert.equal(r.sequence[3].repeat,true)
  assert.equal(r.sequence[4].skip,'sparse')
  assert.deepEqual(r.anchor,{leftPct:8,pages:3})
  assert.equal(d.repeats,1)
  assert.equal(d.nextPct,d.coveragePct)
  assert.deepEqual(d.annotation,{side:'right',scope:'lead',gapPct:3,spanPct:29})
})

test('ignore recurring edge furniture but retain repeated evidence and adjacent rhythm',async t=>{
  const {run}=await working(t)
  const edge=pic(0,528,1000,72)
  const result=await run([charts+edge,pair+edge,charts+edge])
  assert.equal(result.references[0].counters.edge,3)
  assert.equal(result.summary.repeated,1)
  assert.equal(result.summary.examples,2)
  assert.ok(result.examples.every(d=>d.marginsPct.bottom>=16))
  const d=result.examples.find(d=>d.page===2)
  assert.equal(d.previousPct,d.nextPct)
  assert.ok(d.previousPct<d.coveragePct)
})

test('Office math and native diagrams stay abstract, missing structures are explicit',async t=>{
  const {run}=await working(t)
  const math='<p:sp><p:spPr>'+transform(80,180,460,120)+'</p:spPr><p:txBody><a:p><a14:m><m:oMath><m:r><m:t>'+secret+'</m:t></m:r></m:oMath></a14:m></a:p></p:txBody></p:sp>'
  const diagram='<p:grpSp><p:grpSpPr>'+transform(120,140,680,340,'','<a:chOff x="0" y="0"/><a:chExt cx="680" cy="340"/>')+'</p:grpSpPr><p:cxnSp/><p:cxnSp/><p:cxnSp/>'+text(60,60,120,70)+'</p:grpSp>'
  const slides=[heading+diagram,heading+math+text(570,180,320,110)]
  const result=await run(slides,'公式配侧注')
  assert.equal(result.examples[0].lead.kind,'equation')
  assert.equal(result.examples[0].fit,'match')
  const missing=await run(slides,'table','second')
  assert.equal(missing.summary.matches,0)
  assert.ok(missing.examples.every(d=>d.fit==='unmatched'&&d.missing.includes('table')))
  assert.ok(missing.examples.some(d=>d.lead.kind==='diagram'))
  const empty=await run([pic(0,0,1000,600),document(charts,'sld','show="false"')],'opening','empty')
  assert.equal(empty.examples.length,0)
  assert.equal(empty.summary.filtered,1)
})

test('offline CLI with two sources never persists words, metadata, paths, notes, links or raw geometry',async t=>{
  const {dir,write}=await working(t)
  const external=rels(rel('web','hyperlink','https://example.invalid/'+secret,'TargetMode="External"')+
    rel('linked','image','file:///never-read','TargetMode="External"'))
  const linked='<p:pic><p:blipFill><a:blip r:link="linked"/></p:blipFill><p:spPr>'+transform(0,0,600,300)+'</p:spPr></p:pic>'
  const first=await write(secret,await zip([charts+linked],{'ppt/slides/_rels/s1.xml.rels':external}))
  const second=await write('second',await zip([pair]))
  const original=await fs.readFile(first)
  const output=join(dir,'report')
  const cli=(...args)=>spawnSync(process.execPath,[join(root,'scripts/study-layout.mjs'),...args],
    {cwd:dir,encoding:'utf8',windowsHide:true,env:{...process.env,NODE_PATH:''}})
  const result=cli(first,second,output,'--intent','one chart with side notes </script>'+secret)
  assert.equal(result.status,0,result.stderr)
  assert.equal(JSON.parse(result.stdout).references,2)
  assert.deepEqual((await fs.readdir(output)).sort(),['index.html','study.json'])
  const html=await fs.readFile(join(output,'index.html'),'utf8')
  const json=await fs.readFile(join(output,'study.json'),'utf8')
  const report=JSON.parse(json)
  assert.equal(report.examples[0].reference,1)
  assert.equal(report.examples[0].fit,'match')
  assert.ok(!('objects' in report.examples[0]))
  assert.doesNotMatch(result.stdout+html+json,new RegExp(secret+'|\\.pptx|\\.xml|<script|https?:|file:|data:image|example\\.invalid|\\bNaN\\b|Infinity','i'))
  assert.ok(!html.includes(dir)&&!json.includes(dir))
  assert.match(html,/default-src 'none'/)
  assert.match(html,/<svg class="wire"/)
  assert.equal((html.match(/<article /g)||[]).length,report.examples.length)
  const collision=cli(first,output)
  assert.notEqual(collision.status,0)
  assert.doesNotMatch(collision.stderr,new RegExp(secret))
  assert.equal(await fs.readFile(join(output,'study.json'),'utf8'),json)
  assert.deepEqual(await fs.readFile(first),original)
  assert.notEqual(cli(first,output,'--intent').status,0)
  assert.notEqual(cli(first,output,'--bad',secret).status,0)
  assert.equal(cli('--help').status,0)
})

test('genuine bundled writer deck works without relying on synthetic XML prefixes',async t=>{
  const {dir,write}=await working(t)
  const ppt=new PptxGenJS()
  ppt.author=secret;ppt.title=secret
  const slide=ppt.addSlide()
  slide.addText(secret,{x:.5,y:.5,w:8,h:.7,objectName:secret})
  slide.addTable([[secret,'1'],['A','2']],{x:.5,y:1.6,w:6,h:2})
  slide.addText(secret,{x:6.8,y:1.6,w:2.6,h:.7})
  slide.addNotes(secret)
  const file=await write('writer',await ppt.write({outputType:'nodebuffer',compression:true}))
  const report=await studyLayout({inputs:[file],output:join(dir,'out'),intent:'表格'})
  assert.equal(report.examples[0].lead.kind,'table')
  assert.equal(report.summary.matches,1)
  assert.doesNotMatch(JSON.stringify(report),new RegExp(secret))
})

test('reject unsafe packages before making the output directory and redact failures',async t=>{
  const {dir,write}=await working(t)
  const valid=await write('valid',await zip([charts]))
  const link=target=>({'ppt/_rels/presentation.xml.rels':rels(rel('r0','slide',target))})
  const bad=[
    Buffer.from('not a package'),await zip([charts],{'word/vbaProject.bin':'macro'}),
    await zip([charts],{'../outside.xml':'unsafe'}),
    await zip([charts],{'[Content_Types].xml':contentType.replace('</Types>','<Default ContentType="macroEnabled"/></Types>')}),
    await zip([charts],{'ppt/slides/s1.xml':'<!DOCTYPE sld>'+document(charts)}),
    await zip([charts],link('../../ppt/slides/s1.xml')),
    await zip([charts],link('https://example.invalid/'+secret)),
    await zip([charts],{'ppt/slides/_rels/s1.xml.rels':rels(rel('x','slideLayout','../slideLayouts/x.xml','TargetMode="External"'))}),
    await zip([charts],{'ppt/slides/s1.xml':'<p:sld>'+'a'.repeat(6*1024*1024)+'</p:sld>'}),
    await zip([charts],{'ppt/presentation.xml':parts([charts])['ppt/presentation.xml'].replace('cx="1000"','cx="0"')})
  ]
  const target=join(dir,'absent')
  for(const [i,bytes] of bad.entries()){
    const file=await write(secret+i,bytes)
    await assert.rejects(studyLayout({inputs:[valid,file],output:target}),e=>!e.message.includes(secret)&&e.message.includes('第 2 份'))
    await assert.rejects(fs.stat(target),{code:'ENOENT'})
  }
  await assert.rejects(studyLayout({inputs:['//server/share/private.pptx'],output:target}),/本地/)
  await assert.rejects(studyLayout({inputs:[valid],output:'https://example.invalid/'}),/本地/)
  await assert.rejects(studyLayout({inputs:[valid],output:target,intent:'a'.repeat(501)}),/intent/)
  await assert.rejects(studyLayout({inputs:Array(9).fill(valid),output:target}),/intent/)
  await assert.rejects(fs.stat(target),{code:'ENOENT'})
})
