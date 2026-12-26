import test from 'node:test'
import assert from 'node:assert/strict'
import lib from '../vendor/office.cjs'
import {safeRelations,planRelations,relationsSVG,relationsXML,installRelations,verifyRelations} from '../scripts/relations.mjs'
import {colors,contrast} from '../scripts/colors.mjs'
import {normalize} from '../scripts/model.mjs'
import {plans} from '../scripts/layout.mjs'
import {previewDocument} from '../scripts/preview.mjs'
import {makePptx} from '../scripts/office.mjs'
import {makePresentation} from '../scripts/present.mjs'
import {verify} from '../scripts/verify.mjs'

const {JSZip,PptxGenJS}=lib
const pair=()=>({type:'relations',id:'pair',rect:[210,180,860,321],
  alt:'A & B both report to <P>.',vertices:[
    {id:'a',label:'A',at:[90,244]},
    {id:'p',label:'P',at:[410,72],shape:'square',tone:'warm',focus:true},
    {id:'b',label:'B',at:[720,244],marker:'ring',tone:'muted'}
  ],edges:[['a','p'],{from:'p',to:'b',focus:true}]})
function make(p,theme='study'){
  return planRelations({...p,...safeRelations(p)},colors({theme,language:'en',faces:{latin:{body:'Calibri'}}}),1)
}

test('连接跟随局部坐标，移动图组不重排关系或拉伸节点',()=>{
  const p=pair()
  const a=make(p)
  assert.deepEqual(a.vertices.map(n=>[n.cx,n.cy]),[[300,424],[620,252],[930,424]])
  assert.deepEqual(a.edges.map(e=>[e.x,e.y,e.u,e.v]),[[300,424,620,252],[620,252,930,424]])
  assert.ok(a.edges[1].stroke>a.edges[0].stroke)
  assert.deepEqual(safeRelations({...p,...safeRelations(p)}),safeRelations(p))
  const b=make({...p,rect:[130,90,930,360]})
  assert.deepEqual(a.vertices.map(n=>[n.cx-80,n.cy-90,n.w,n.h]),b.vertices.map(n=>[n.cx,n.cy,n.w,n.h]))
  assert.ok(a.vertices.every(n=>contrast(n.ink,n.fill)>=4.5))
  const svg=relationsSVG(a)
  assert.match(svg,/A &amp; B both report to &lt;P&gt;\./)
  assert.match(svg,/<line x1="300" y1="424" x2="620" y2="252"/)
  assert.equal((svg.match(/<text /g)||[]).length,3)
  const xml=relationsXML(a,2)
  assert.equal((xml.match(/<p:sp>/g)||[]).length,6)
  assert.equal((xml.match(/flipV="1"/g)||[]).length,1)
  assert.equal((xml.match(/<p:txBody>/g)||[]).length,3)
  assert.match(xml,/val="dash"/)
})

test('矩形标签和无色讲义保留标记与字形，文字只作数据',()=>{
  const p=pair()
  Object.assign(p.vertices[1],{shape:'box',label:'样品 <P>',width:226})
  const a=make(p,'mono'),n=a.vertices[1]
  assert.equal(n.font,'Noto Sans SC')
  assert.equal(n.w,226)
  assert.equal(n.h,62)
  for(const color of [n.ink,a.ring,...a.vertices.flatMap(v=>[v.fill,v.edge]),...a.edges.map(v=>v.color)]){
    assert.match(color,/^([\dA-F]{2})\1\1$/i)
  }
  assert.match(relationsSVG(a),/样品 &lt;P&gt;/)
  assert.match(relationsXML(a),/<a:t>样品 &lt;P&gt;<\/a:t>/)
})

test('拒绝无效邻接、叠压及标签越界，独立的交叉边仍可安排',()=>{
  const p=pair(),bad=(patch,why)=>assert.throws(()=>safeRelations({...p,...patch}),why)
  for(const edge of [['a','z'],['a','a'],['a','p','b'],{from:'a',to:'b',arrow:true},null]){
    bad({edges:[edge]},/端点|连接/)
  }
  bad({edges:[['p','a'],['a','p']]},/重复/)
  bad({edges:Array(49).fill(['p','a'])},/48/)
  bad({vertices:Array(25).fill(p.vertices[0])},/24/)
  const withMiddle=v=>[p.vertices[0],{...p.vertices[1],...v},p.vertices[2]]
  for(const shape of ['circle','square','box']){
    bad({vertices:withMiddle({shape,at:[410,244]}),edges:[['a','b']]},/穿过/)
  }
  for(const middle of [{label:'a\u0000b'},{id:'bad id'},{id:'a'},{at:[NaN,220]},{at:[90,240]},{at:[415,8]},{at:[415,32],marker:'ring'},{label:'A very long label'},{shape:'cone'},{tone:'orange'},{focus:1},{marker:'icon'}]){
    bad({vertices:withMiddle(middle)},/关系图/)
  }
  assert.doesNotThrow(()=>safeRelations({...p,vertices:[...p.vertices,{id:'d',at:[400,285],label:'D'}],
    edges:[['p','d'],['a','b']]}))
})

test('导出后验收核对连接、位置、文字及组的唯一性',()=>{
  const a=make(pair()),page={nodes:[a]}
  const raw='<p:sp><p:nvSpPr><p:cNvPr id="2" name="Relations 1"/></p:nvSpPr></p:sp>'
  const xml=installRelations(raw,page).replace(/<p:cNvPr id="(\d+)"/g,(_,id)=>'<p:cNvPr id="'+(+id+2)+'"')
  assert.equal(xml,relationsXML(a,2))
  assert.deepEqual(verifyRelations(xml,page),new Set(['Relations 1']))
  assert.throws(()=>verifyRelations('<p:cNvPr id="2" name="Title"/>'+xml,page),/重复/)
  for(const bad of ['',xml+xml,xml.replace('link a p','link a b'),xml.replace('>A<','>C<'),xml.replace('flipV="1"','flipV="0"'),xml.replace('val="dash"','val="solid"')]){
    assert.throws(()=>verifyRelations(bad,page),/关系图/)
  }
  assert.throws(()=>installRelations('',page),/缺少/)
})

test('工作稿到 PPTX 的整条路径保留可编辑图、标签和摘要',async()=>{
  const graph=pair(),doc={language:'en',theme:'study',slides:[{
    title:'Two Samples Share a Probe',kind:'spread',notes:'Follow both lines to the same probe.',
    parts:[{type:'title',rect:[60,34,1160,94],size:48},graph]
  }]}
  const d=normalize(doc)
  assert.deepEqual(normalize(d),d)
  const n=plans(d).pages[0].nodes.find(n=>n.type==='relations')
  assert.equal(n.partId,'pair')
  assert.match(previewDocument(d),/A &amp; B both report to &lt;P&gt;\./)
  const bytes=await makePptx(d,PptxGenJS,JSZip)
  assert.equal((await verify(bytes,d,JSZip)).pictures,0)
  const z=await JSZip.loadAsync(bytes),part='ppt/slides/slide1.xml'
  const xml=await z.file(part).async('string')
  assert.match(xml,/<a:t>A<\/a:t>/)
  z.file(part,xml.replace('>B<','>Z<'))
  await assert.rejects(verify(await z.generateAsync({type:'uint8array'}),d,JSZip),/关系图/)
})

test('五个测点与四个探头整组揭示，保留同页手绘的连接点',async()=>{
  const sensors=Array.from({length:5},(_,i)=>({id:'s'+i,label:'S'+(i+1),at:[40+140*i,187]}))
  const probes=sensors.slice(1).map((_,i)=>({id:'a'+i,label:'A'+(i+1),at:[110+140*i,47],
    shape:'square',tone:'warm',diameter:58,...(i===3?{marker:'ring'}:{})}))
  const graph={type:'relations',id:'pairs',rect:[577,204,655,249],diameter:68,size:27,
    alt:'Each probe connects two adjacent sensors.',vertices:[...sensors,...probes],
    edges:probes.flatMap(({id},i)=>[[id,'s'+i],[id,'s'+(i+1)]])}
  const flow={type:'sketch',id:'route',rect:[54,208,468,204],view:[468,204],alt:'Read before comparing.',items:[
    {kind:'node',id:'first',text:'Read',at:[105,100],width:142,height:68},
    {kind:'node',id:'last',text:'Check',at:[363,100],width:142,height:68},
    {kind:'link',from:'first',to:'last'}]}
  const title='Each Probe Checks a Pair'
  const doc={language:'en',theme:'study',slides:[
    {kind:'cover',title:'Measurement',body:'Pairs of sensors',notes:'Locate each sensor.'},
    {kind:'spread',title,notes:'Trace both ends of the last pair.',
      parts:[{type:'title',rect:[60,34,1160,94],size:48},graph,flow]}]}
  const score={version:1,pages:[{page:2,title,kind:'reveal',
    animation_beats:[{cue:'Read both values.'},{cue:'Locate the probes.',show:['pairs']}]}]}
  const r=await makePresentation(doc,score,PptxGenJS,JSZip)
  const read=(z,i)=>z.file('ppt/slides/slide'+i+'.xml').async('string')
  const live=await read(await JSZip.loadAsync(r.pptx),2),steps=await JSZip.loadAsync(r.steps)
  const group=live.match(/<p:cNvPr id="(\d+)" name="Relations \d+"/)[1]
  assert.ok(live.includes('<p:spTgt spid="'+group+'"/>'))
  assert.equal((live.match(/name="Relations \d+ link /g)||[]).length,8)
  assert.equal((live.match(/name="Relations \d+ node /g)||[]).length,9)
  assert.equal((live.match(/name="Relations \d+ mark /g)||[]).length,1)
  for(const xml of [live,await read(steps,2),await read(steps,3)]){
    const ids=[...xml.matchAll(/<p:cNvPr id="(\d+)" name="Sketch \d+ node /g)].map(m=>m[1])
    assert.equal(ids.length,2)
    assert.ok(xml.includes('<a:stCxn id="'+ids[0]+'"')&&xml.includes('<a:endCxn id="'+ids[1]+'"'))
  }
  assert.doesNotMatch(await read(steps,2),/name="Relations /)
  assert.match(await read(steps,3),/name="Relations /)
})
