import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import lib from '../vendor/office.cjs'
import {compileStory} from '../scripts/editor.mjs'
import {normalize} from '../scripts/model.mjs'
import {plans,inspectPage} from '../scripts/layout.mjs'
import {previewDocument} from '../scripts/preview.mjs'
import {makePptx} from '../scripts/office.mjs'
import {verify} from '../scripts/verify.mjs'
import {readOffice} from '../scripts/intake.mjs'

const {JSZip,PptxGenJS}=lib
const face='Palatino Linotype'
const eng={theme:'study',typography:'folio',language:'en',faces:{latin:{cover:face},data:'Segoe UI'},color:'205895'}
const demo={kind:'cover',title:'Two walls,\none echo',titleFocus:{text:'one echo',scale:1.18},body:'Can you tell which wall the sound hit first?',notes:'Let the class listen before estimating the distance.'}
const deck=(s=demo)=>({...structuredClone(eng),slides:[structuredClone(s)]})
const page=(s=demo)=>plans(deck(s)).pages[0]
const title=p=>p.nodes.find(n=>n.name==='Title')
async function pack(d){
  const result=await makePptx(d,PptxGenJS,JSZip)
  await verify(result,d,JSZip)
  return result
}
async function xml(d){return (await JSZip.loadAsync(await pack(d))).file('ppt/slides/slide1.xml').async('string')}
test('题名保留一个原生框，两个段落可分别编辑，第一行正体，第二行稍大且为真斜体',async()=>{
  const d=deck(), p=page(),v=title(p),[a,b]=v.runs.flat()
  assert.deepEqual(normalize(normalize(d)),normalize(d))
  assert.deepEqual(inspectPage(p),[])
  assert.equal(a.italic,false);assert.equal(b.italic,true)
  assert(a.font===face&&b.font===face&&a.fs<b.fs&&!a.bold&&!b.bold&&a.color!==b.color)
  const s=await xml(d)
  assert.equal((s.match(/name="Title"/g)||[]).length,1)
  assert(s.includes('<a:t>Two walls,</a:t>')&&s.includes('<a:t>one echo</a:t>'))
  const h=previewDocument(d)
  assert(h.includes('font-style:italic')&&h.includes('>one echo</span>')&&h.includes('>Two walls,</span>'))
  const pulled=await readOffice(await pack(d),'pptx',JSZip)
  assert.match(JSON.stringify(pulled),/Two walls, one echo/)
})
test('用 story 写入强调原句，再转出实际题名，标题行序和备注保留',async()=>{
 const d=compileStory({...eng,pages:[{kind:'cover',claim:demo.title,evidence:{titleFocus:demo.titleFocus},context:demo.body,narration:demo.notes,keep:['Two walls,','one echo']}]})
 assert.equal(d.slides[0].titleFocus.text,'one echo');assert.equal(d.slides[0].notes,demo.notes)
 await pack(d)
})
test('可强调第一行、两行等大，可明确选择正体或遵守本机字体设定',async()=>{
  const s={...demo,titleFocus:{text:'Two walls,'}}
  const [a,b]=title(page(s)).runs.flat()
  assert(a.italic&&!b.italic&&a.fs===b.fs)
  const d=deck(s);d.faces.latin.italicCover=false
  assert(!title(plans(d).pages[0]).runs.flat().some(r=>r.italic))
  const art=deck({...s,titleFocus:{...s.titleFocus,italic:false}})
  assert(!title(plans(art).pages[0]).runs.flat().some(r=>r.italic))
  await pack(art)
})
test('结尾和自由页保持标题的身份，旧稿不指定则保持原斜体行为',async()=>{
  const close={...demo,kind:'closing',title:'One room,\ntwo arrivals',titleFocus:{text:'two arrivals'}}
  const p={type:'title',id:'headline',rect:[100,180,890,270],size:82,min:52}
  const spread={...demo,kind:'spread',parts:[p,{type:'body',rect:[100,480,900,130],size:34}]}
  const d={...eng,slides:[{kind:'cover',title:'Sound in rooms'},spread,close]}
  const pp=plans(d).pages
  assert.equal(title(pp[1]).partId,'headline')
  assert.equal(title(pp[2]).runs[1][0].font,face)
  for(const pg of pp)assert.deepEqual(inspectPage(pg),[])
  const old=plans({typography:'folio',slides:[{kind:'cover',title:'Quiet rooms'}]})
  assert(title(old.pages[0]).italic&&!title(old.pages[0]).runs)
  await pack(d)
})
test('数字、缩写、汉字与混排保持正体，百分数使用齐线字体',async()=>{
  for(const value of ['24.8%','GPU','Q and V','X','GPT-4','FlashAttention','孔隙','3.2 ms','Q + K','pH 7','90％']){
    const s={...demo,title:'What we measured\n'+value,titleFocus:{text:value}}
    const t=title(page(s))
    assert(!t.runs[1].some(r=>r.italic))
    for(const r of t.runs[1])if(/[0-9]/.test(r.text))assert.equal(r.font,'Segoe UI')
    assert.throws(()=>page({...s,titleFocus:{text:value,italic:true}}),/titleFocus/)
    if(!['孔隙'].includes(value))assert.throws(()=>page({...s,titleFocus:{text:value,scale:1.2}}),/titleFocus/)
    await pack(deck(s))
  }
})
test('两行都是读数时，交给数字字族，投影文件的行内字体也要一致',async()=>{
  const testSlide={...demo,title:'24%\n32%',titleFocus:{text:'32%'}}
  const d=deck(testSlide),v=title(page(testSlide)),runs=v.runs.flat()
  assert.equal(v.font,'Segoe UI')
  assert(runs.length===2&&runs.every(r=>r.font==='Segoe UI'&&!r.italic&&r.fs===v.fs))
  const raw=await xml(d)
  const head=raw.match(/<p:sp>[\s\S]*?name="Title"[\s\S]*?<\/p:sp>/)[0]
  assert.equal((head.match(/<a:latin typeface="Segoe UI"/g)||[]).length,2)
  assert(!head.includes('Palatino Linotype'))
  const web=previewDocument(d)
  assert(web.includes('>32%</span>')&&!web.includes('Palatino Linotype'))
})
test('常见运算符与技术符号不做放大或斜体，连字符构成的自然词可以试排',()=>{
  for(const text of ['x−y','x-y','x÷y','a≤b','x≈y','T×V','a·b','F₁','ΔW','x+y','A/B','x^z','∂f','Δ','∑','θ']){
    const s={...demo,title:'测量\n'+text,titleFocus:{text}}
    assert(!title(page(s)).runs.flat().some(r=>r.italic),text)
    assert.throws(()=>page({...s,titleFocus:{text,scale:1.2}}),/titleFocus/,text)
  }
  const word='long-term effects'
  assert(title(page({...demo,title:'Short study,\n'+word,titleFocus:{text:word,scale:1.05}})).runs[1][0].italic)
})
test('混排齐线读数在非焦点行，另一行仍可使用真斜体，其他字段可单独高亮',async()=>{
 const d=deck({...demo,title:'From 24.8%\none echo',emphasis:[{target:'body',role:'bold',text:'which wall'}]})
 const v=title(plans(d).pages[0]);assert(v.runs[1][0].italic&&v.runs[0].some(r=>r.font==='Segoe UI'&&!r.italic))
 await pack(d)
})
test('拒绝断错标题、重复标记、过分放大、无效参数及放不下的两行',()=>{
  for(const bad of [false,[],null,{},'test',{text:'one echo',scale:3},{text:'one echo',scale:NaN},{text:'one echo',italic:'true'},{text:'one echo',color:'blue'},{text:'echo'},{text:'one echo',scale:null}]){
    assert.throws(()=>page({...demo,titleFocus:bad}),/titleFocus/)
  }
  for(const title of ['one echo','one echo\none echo','one echo\nwonder\nagain','one echo\n   second','A very long title '.repeat(5).trim()+'\none echo']){
    assert.throws(()=>page({...demo,title}),/titleFocus/)
  }
  assert.throws(()=>page({...demo,kind:'essay'}),/titleFocus/)
  assert.throws(()=>page({...demo,emphasis:[{target:'title',role:'bold',text:'walls'}]}),/titleFocus/)
  for(const opt of [{maxLines:1},{fill:'faint'},{role:'kai'},{tone:'muted'},{rect:[101,67,90,130]}])
    assert.throws(()=>page({...demo,kind:'spread',body:'',parts:[{type:'title',rect:[100,100,780,250],size:80,...opt}]}),/titleFocus/)
})
test('改动实际成品的焦点字号、斜体或颜色，核验均须失败',async()=>{
 const d=deck(),base=await pack(d)
 for(const which of ['size','italic','color']){
    const z=await JSZip.loadAsync(base),f='ppt/slides/slide1.xml',raw=await z.file(f).async('string')
    const mod=raw.replace(/<a:rPr\b[^>]*>[\s\S]*?<\/a:rPr>/g,r=>!r.includes(' i="1"')?r:which==='size'?r.replace(/sz="\d+"/,'sz="1100"'):which==='italic'?r.replace(' i="1"',' i="0"'):r.replace(/srgbClr val="[A-F0-9]+"/,'srgbClr val="FFFFFF"'))
    assert.notEqual(raw,mod)
    z.file(f,mod)
    await assert.rejects(verify(await z.generateAsync({type:'uint8array'}),d,JSZip))
 }
})
test('点击版和拆步版保留封面的两行字与书写方式',async()=>{
 const {makePresentation,checkPresentation}=await import('../scripts/present.mjs')
 const asset=async k=>JSON.parse(await readFile(new URL('./fixtures/bookshop.'+k+'.json',import.meta.url),'utf8'))
 const doc=compileStory(await asset('story')),score=await asset('beats')
 doc.slides[0]={...demo}
 const out=await makePresentation(doc,score,PptxGenJS,JSZip)
 assert((await checkPresentation(doc,score,out,PptxGenJS,JSZip)).verified)
 for(const kind of ['pptx','steps']){
   const z=await JSZip.loadAsync(out[kind])
   const first=await z.file('ppt/slides/slide1.xml').async('string')
   assert(first.includes('one echo')&&first.includes(' i="1"')&&first.includes('Two walls,'))
 }
})
test('标题纸色与大小受检，颜色不会盲目跨越深色区域',()=>{
 const d=deck({...demo,surface:{color:'000000',edge:'right',strength:1,span:1}})
 assert.throws(()=>plans(d),/titleFocus/)
 const a=deck({...demo,titleFocus:{text:'one echo',scale:1.25}})
 const f=title(plans(a).pages[0]);assert.equal(f.runs[1][0].fs,110)
})
test('未指定时，历史样稿的布局、题名与注释不增加新字段',async()=>{
 for(const k of ['willow','theater','bookshop','cache']){
   const d=compileStory(JSON.parse(await readFile(new URL('./fixtures/'+k+'.story.json',import.meta.url),'utf8')))
   assert(!d.slides.some(s=>'titleFocus' in s));assert(plans(d).pages.length>1)
 }
})

const inline=text=>({mode:'inline',text})
test('单行题名在一段内保留两端空格、等大字、原文和讲稿，预览与放映稿一致',async()=>{
  const claim='The Shape of Water',focus={...inline('Shape'),italic:true}
  const d=compileStory({...eng,pages:[{kind:'cover',claim,evidence:{titleFocus:focus},context:demo.body,narration:demo.notes}]})
  assert.deepEqual(normalize(normalize(d)),normalize(d))
  assert.equal(d.slides[0].notes,demo.notes)
  const v=title(plans(d).pages[0])
  assert.deepEqual(v.lines,[claim])
  assert.deepEqual(v.runs[0].map(r=>r.text),['The ','Shape',' of Water'])
  assert(v.runs[0].every(r=>r.fs===v.fs&&r.font===face&&!r.bold))
  assert.deepEqual(v.runs[0].map(r=>r.italic),[false,true,false])
  const [a,b,c]=v.runs[0]
  assert.equal(a.color,c.color);assert.notEqual(a.color,b.color)
  const file=await pack(d),slide=await (await JSZip.loadAsync(file)).file('ppt/slides/slide1.xml').async('string')
  const shape=slide.match(/<p:sp>[\s\S]*?name="Title"[\s\S]*?<\/p:sp>/)[0]
  assert.equal((shape.match(/<a:p>/g)||[]).length,1)
  assert.equal((shape.match(/ i="1"/g)||[]).length,1)
  assert.equal([...shape.matchAll(/<a:t>([^<]*)<\/a:t>/g)].map(m=>m[1]).join(''),claim)
  assert(JSON.stringify(await readOffice(file,'pptx',JSZip)).includes(claim))
  const html=previewDocument(d)
  assert.match(html,/>The <\/span><span [^>]*font-style:italic[^>]*>Shape<\/span><span [^>]*> of Water<\/span>/)
})
test('首尾可以采用不同的题名结构，单行强调不改变自由页手定的阅读顺序',async()=>{
  const spread={kind:'spread',title:'One Point, Many Masks',titleFocus:inline('Many Masks'),
    parts:[{type:'title',id:'result',rect:[58,31,1164,106],size:66,role:'display',align:'center',maxLines:1}]}
  const close={kind:'closing',title:'Long-Term Effects Remain',titleFocus:{...inline('Long-Term Effects'),italic:false}}
  const d={...eng,slides:[demo,spread,close]}
  const pages=plans(d).pages
  assert.deepEqual(pages.map(p=>title(p).lines.length),[2,1,1])
  const middle=title(pages[1])
  assert.equal(middle.align,'center');assert.equal(middle.partId,'result')
  assert.equal(middle.fs,66)
  assert.equal(middle.runs[0][1].italic,true)
  const [left,right]=title(pages[2]).runs[0]
  assert(!left.italic&&!right.italic&&left.color!==right.color)
  for(const p of pages)assert.deepEqual(inspectPage(p),[])
  await pack(d)
})
test('完整的读数、中文和技术代号在行内不强加斜体，数字短题和说明不对调',async()=>{
  for(const [word,phrase] of [['24.8%','At 24.8% Accuracy'],['24%','24% gain'],['GPT-4','Results on GPT-4'],['LoRA','Using LoRA'],['一个逻辑比特','五个猫比特守住一个逻辑比特']]){
    const s={...demo,title:phrase,titleFocus:inline(word)}
    const p=page(s),v=title(p),runs=v.runs.flat()
    assert.equal(v.raw,phrase)
    assert(p.nodes.some(n=>n.raw===demo.body))
    assert.equal(runs.map(r=>r.text).join(''),phrase)
    assert(runs.every(r=>!r.italic&&r.fs===v.fs))
    assert.equal(runs.filter(r=>r.color!==v.color).map(r=>r.text).join(''),word)
    for(const r of runs)if(/\d/.test(r.text))assert.equal(r.font,'Segoe UI')
    assert.throws(()=>page({...s,titleFocus:{...s.titleFocus,italic:true}}),/titleFocus/)
    await pack(deck(s))
  }
})
test('行内不猜重复位置，不拆单词、数字或字符，不把放不下的单行强制拆开',()=>{
  const s={...demo,title:'One Point, Many Masks',titleFocus:inline('Many Masks')}
  for(const [line,fragment] of [['Two\nWords','Two'],['Old Claim','New'],['One Word','One Word'],['Echo, Echo','Echo'],['Echoes','Echo'],['Long-Term Plan','Term'],["Earth’s Orbit",'Earth'],['−1.5% Error','1.5%'],['1.5% Error','1.5'],['A 20.5 ms Test','5 ms'],['Cafe\u0301 Focus','Cafe'],['A \ud83d\udd2c Study','A \ud83d'],['A B',' A'],['A B',''],['A, B',',']]){
    assert.throws(()=>page({...s,title:line,titleFocus:inline(fragment)}),/titleFocus/,line)
  }
  for(const changed of [{scale:1.01},{mode:'auto'},{mode:null},{mode:false},{italic:'yes'},{occurrence:1}]){
    assert.throws(()=>page({...s,titleFocus:{...s.titleFocus,...changed}}),/titleFocus/)
  }
  assert.throws(()=>page({...s,emphasis:[{target:'title',role:'bold',text:'Point'}]}),/titleFocus/)
  for(const rect of [[64,130,235,400],[64,130,1130,25]]){
    assert.throws(()=>page({...s,kind:'spread',body:'',parts:[{type:'title',rect,size:64,min:60}]}),/titleFocus/)
  }
})
