import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import lib from '../vendor/office.cjs'
import {compileStory} from '../scripts/editor.mjs'
import {normalize} from '../scripts/model.mjs'
import {plans} from '../scripts/layout.mjs'
import {previewDocument,review} from '../scripts/preview.mjs'
import {contrast} from '../scripts/colors.mjs'
import {makePptx} from '../scripts/office.mjs'
import {verify} from '../scripts/verify.mjs'
import {makePresentation,checkPresentation} from '../scripts/present.mjs'

const {JSZip,PptxGenJS}=lib
const read=file=>readFileSync(new URL(file,import.meta.url),'utf8')
const figure=()=>JSON.parse(read('../references/routes.md').match(/```json\s+([\s\S]+?)```/)[1])
const sample=extension=>JSON.parse(read('./fixtures/routes.'+extension+'.json'))
const doc=(part=figure(),more={})=>({theme:'study',typography:'folio',...more,slides:[{
  kind:'spread',title:'A Classifier With Two Exits',notes:'Start at the first exit.',
  parts:[{type:'title',rect:[64,34,1120,80],size:48},part]
}]})
const layers=d=>plans(d).pages[0].nodes.find(n=>n.type==='sketch').layers
const entry=f=>f.items.find(n=>n.id==='first')
const compile=d=>makePptx(d,PptxGenJS,JSZip)
const slide=(z,i=1)=>z.file('ppt/slides/slide'+i+'.xml').async('string')
const group=xml=>xml.match(/<p:grpSp>[\s\S]*?<\/p:grpSp>/)[0]
const shape=(xml,id)=>group(xml).match(/<p:sp>[\s\S]*?<\/p:sp>/g).find(x=>x.includes('node '+id+'"'))

test('文档中的科研示例可以直接生成、校验和预览，两个段落属于同一个节点',async()=>{
  const d=normalize(doc())
  assert.deepEqual(normalize(d),d)
  assert.deepEqual(review(d).issues,[])
  const fig=layers(d),a=fig.find(n=>n.id==='first'),s=previewDocument(d)
  assert.deepEqual(a.rows.map(v=>v[0].font),['Georgia','Corbel'])
  assert.equal(fig.find(n=>n.kind==='label').font,'Corbel')
  assert.doesNotMatch(s,/Segoe Print/)
  assert.match(s,/Georgia[^"]*" font-weight="700">First exit/)
  assert.match(s,/Corbel[^"]*" font-weight="400">Compute a score/)
  const ys=[...s.matchAll(/<text x="[\d.]+" y="([\d.]+)"[^>]*><tspan[^>]*>(First exit|Compute a score)</g)].map(m=>Number(m[1]))
  assert.equal(ys.length,2)
  assert.ok(Math.abs(ys[1]-ys[0]-a.lead)<.02)
  assert.ok(Math.abs((ys[0]+ys[1])/2-a.size*.345-a.height/2)<.02)
  const pptx=await compile(d)
  await verify(pptx,d,JSZip)
  const xml=await slide(await JSZip.loadAsync(pptx)),first=shape(xml,'first')
  assert.equal((first.match(/<a:p>/g)||[]).length,2)
  assert.match(first,/wrap="none"[^>]*anchor="ctr"/)
  assert.match(first,/<a:latin typeface="Georgia"\/>.*<a:t>First exit<\/a:t>.*<a:latin typeface="Corbel"\/>.*<a:t>Compute a score<\/a:t>/s)
  assert.equal(first.split('<a:lnSpc><a:spcPts val="'+Math.round(a.lead*75)+'"/>').length,3)
  assert.equal(group(xml).match(/<p:cxnSp>/g).length,3)
  assert.equal(group(xml).match(/<a:stCxn/g).length,3)
  assert.equal(group(xml).match(/<a:endCxn/g).length,3)
})

test('旧稿省略选项与显式指定手写完全一致，单独替换一处不会改到别的节点',async()=>{
  const a=compileStory(sample('story')),b=structuredClone(a)
  const f=b.slides[1].parts.find(p=>p.type==='sketch')
  f.textStyle='hand'
  const xml=async d=>group(await slide(await JSZip.loadAsync(await compile(d)),2))
  assert.equal(await xml(a),await xml(b))
  assert.equal(previewDocument(a),previewDocument(b))
  f.textStyle='theme'
  f.items.find(n=>n.id==='look').textStyle='hand'
  f.items.find(n=>n.kind==='label').textStyle='hand'
  const mixed=await xml(b)
  assert.match(shape(mixed,'look'),/typeface="KaiTi"/)
  assert.doesNotMatch(shape(mixed,'shelf'),/typeface="KaiTi"/)
  assert.match(previewDocument(b),/KaiTi/)
})

test('中英文、紧邻数字、独立标注和逐项覆盖都跟随实际字族',async()=>{
  const f=figure()
  entry(f).text='第 2 层 A\nScore ≥ 0.90'
  const faces={cjk:{subhead:'DengXian',body:'Microsoft YaHei'},latin:{subhead:'Cambria',body:'Arial'},data:'Calibri'}
  const d=doc(f,{faces,theme:'journal'}),ls=layers(d),a=ls.find(n=>n.id==='first')
  assert.deepEqual(a.rows.map(r=>r.map(g=>g.text).join('')),['第 2 层 A','Score ≥ 0.90'])
  assert.deepEqual(a.rows.map(r=>[...new Set(r.map(g=>g.font))]),[['DengXian','Calibri','Cambria'],['Arial','Calibri']])
  assert.equal(ls.find(n=>n.kind==='label').font,'Arial')
  const b=await compile(d),xml=shape(await slide(await JSZip.loadAsync(b)),'first'),svg=previewDocument(d)
  await verify(b,d,JSZip)
  for(const font of ['DengXian','Cambria','Arial','Calibri']){
    assert.ok(xml.includes('typeface="'+font+'"'))
    assert.ok(svg.includes('font-family="'+font))
  }
  f.textStyle='hand'
  f.items.at(-1).textStyle='theme'
  entry(f).text='Head A\n下一层'
  const hand=layers(doc(f,{typography:'journal'}))
  assert.deepEqual(hand[3].rows.map(r=>r[0].font),['Segoe Print','KaiTi'])
  assert.equal(hand.at(-1).font,'Corbel')
  assert.equal(hand.at(-2).font,'Segoe Print')
  await verify(await compile(doc(f)),doc(f),JSZip)
})

test('讲义风只在合适的英文小标题上沿用原稿斜体，数字、汉字和自选字体除外',async()=>{
  const f=figure(),d=doc(f,{typography:'lecture'})
  const svg=previewDocument(d),xml=shape(await slide(await JSZip.loadAsync(await compile(d))),'first')
  assert.match(svg,/font-style="italic" font-weight="700">First exit/)
  assert.match(xml,/i="1"[^>]*>.*<a:t>First exit<\/a:t>/)
  assert.equal((xml.match(/ i="1"/g)||[]).length,1)
  const read=()=>layers(d).find(n=>n.id==='first').rows[0]
  d.faces={latin:{subhead:'Arial'}}
  assert.ok(read().every(r=>!r.italic))
  delete d.faces
  entry(f).text='第 3 层\nConfidence'
  assert.ok(read().every(r=>!r.italic))
  entry(f).text='Head 2\nScore'
  assert.ok(read().every(r=>!r.italic))
})
test('按最长行定宽，两行加高，CRLF 归一化，移动时仍按实际边缘绑定',async()=>{
  const f=figure(),a=entry(f)
  a.text=' A \r\n Compute a score '
  const d=normalize(doc(f)),first=entry(d.slides[0].parts[1])
  assert.equal(first.text,'A\nCompute a score')
  a.text='Compute a score'
  const one=entry(normalize(doc(f)).slides[0].parts[1])
  assert.equal(first.width,one.width)
  assert.ok(first.height>one.height)
  first.at=[195,180]
  const edge=layers(d)[0]
  assert.deepEqual(edge.points[0],[195+first.width/2,180])
  const f2=d.slides[0].parts[1]
  f2.rect=[60,216,870,270]
  const b=await compile(d),xml=await slide(await JSZip.loadAsync(b)),id=shape(xml,'first').match(/<p:cNvPr id="(\d+)"/)[1]
  assert.ok(group(xml).includes('<a:stCxn id="'+id+'" idx="3"/>'))
  assert.ok(shape(xml,'first').includes('<a:lnSpc><a:spcPts val="'+Math.round(layers(d)[3].lead*.75*75)+'"/>'))
  await verify(b,d,JSZip)
})

test('非法换行、窄框、文字风格拼写及多余重点会被拒绝',()=>{
  function reject(fn,re){
    const f=figure()
    fn(f,entry(f))
    assert.throws(()=>plans(doc(f)),re)
  }
  for(const t of ['\nA','A\n ','A\nB\nC','a\tb','A\u2028B',123,'ok\n'+'i'.repeat(43)])
    reject((_,a)=>a.text=t,/节点|文字/)
  reject((_,a)=>a.height=58,/框过小/)
  reject((_,a)=>a.width=140,/框过小/)
  reject(f=>f.items.at(-1).text='Yes\nNo',/标注/)
  reject(f=>f.textStyle='Theme',/textStyle/)
  reject(f=>f.items[0].textStyle='theme',/textStyle/)
  reject(f=>f.items.at(-1).textStyle=null,/textStyle/)
  reject((_,a)=>a.textStyle='handwriting',/textStyle/)
  reject((_,a)=>Object.assign(a,{outline:true,focus:'wash',width:309}),/最多突出/)
  reject((_,a)=>a.at=[320,180],/重叠|相碰|相交/)
  reject(f=>f.items.push({kind:'node',id:'x',text:'A\nB',size:16,width:46,at:[345,180]}),/穿过节点/)
})
test('独立标注压住两行节点或连接线时提示人工复看，不改布局也不阻断输出',()=>{
  const f=figure(),label=f.items.at(-1)
  const clashes=()=>review(doc(f)).pageFindings.filter(r=>r.code==='route-label')
  label.textStyle='hand'
  label.tone='#FFFFFF'
  assert.ok(contrast(layers(doc(f)).at(-1).color,'FFFFFF')>=4.5)
  assert.deepEqual(clashes(),[])
  for(const at of [[962,279],[698,239]]){
    label.at=at
    assert.equal(clashes()[0].priority,'P3')
    assert.deepEqual(normalize(doc(f)).slides[0].parts[1].items.at(-1).at,at)
  }
})
test('不同主题不降低文字对比，重点复笔和浅底继续生效',()=>{
  for(const theme of ['study','journal','print','index','mono']){
    const d=doc(figure(),{theme,palette:{highlight:'222222'}})
    const ls=layers(d)
    for(const k of ls.filter(n=>n.kind==='node'||n.kind==='label'))assert.ok(contrast(k.fill||'FFFFFF',k.color)>=4.5)
    assert.equal(ls.find(n=>n.focus==='frame').paths.length,2)
    assert.equal(ls.find(n=>n.focus==='wash').paths.length,1)
  }
})
test('校验器拒收任一行掉字、换字族、行距损坏或连接错位的稿件',async()=>{
  const d=doc(),z=await JSZip.loadAsync(await compile(d)),xml=await slide(z),first=shape(xml,'first')
  for(const modified of [
    xml.replace('Compute a score','Compute something else'),
    xml.replace(first,first.replace('typeface="Corbel"','typeface="Segoe Print"')),
    xml.replace(first,first.replace(/<a:lnSpc>.*?<\/a:lnSpc>/,'')),
    xml.replace(/<a:endCxn id="\d+"/,'<a:endCxn id="1"')
  ]){
    assert.notEqual(modified,xml)
    z.file('ppt/slides/slide1.xml',modified)
    await assert.rejects(verify(await z.generateAsync({type:'uint8array'}),d,JSZip),/手绘/)
  }
})
test('两行科研节点整组显现，静态步骤版保留同样的文字和绑定',async()=>{
  const d=compileStory(sample('story')),beats=sample('beats'),page=d.slides[1]
  const i=page.parts.findIndex(p=>p.type==='sketch')
  page.parts[i]={...figure(),id:page.parts[i].id,rect:[60,232,1160,360]}
  const p=await makePresentation(d,beats,PptxGenJS,JSZip)
  assert.equal((await checkPresentation(d,beats,p,PptxGenJS,JSZip)).verified,true)
  const live=await slide(await JSZip.loadAsync(p.pptx),2),steps=await JSZip.loadAsync(p.steps)
  assert.doesNotMatch(await slide(steps,2),/<p:cxnSp>|Compute a score/)
  assert.equal(group(await slide(steps,3)),group(live))
  assert.match(p.html,/Compute a score/)
})
