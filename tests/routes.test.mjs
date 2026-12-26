import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import lib from '../vendor/office.cjs'
import {compileStory} from '../scripts/editor.mjs'
import {normalize} from '../scripts/model.mjs'
import {plans} from '../scripts/layout.mjs'
import {layerPass} from '../scripts/layers.mjs'
import {contrast} from '../scripts/colors.mjs'
import {previewDocument,review} from '../scripts/preview.mjs'
import {makePptx} from '../scripts/office.mjs'
import {verify} from '../scripts/verify.mjs'
import {makePresentation,checkPresentation} from '../scripts/present.mjs'
const {JSZip,PptxGenJS}=lib
const sample=ext=>JSON.parse(readFileSync(new URL('./fixtures/routes.'+ext+'.json',import.meta.url)))
const title={type:'title',rect:[64,34,1120,80],size:48}
const doc=(...parts)=>({theme:'study',slides:[{kind:'spread',title:'练习',notes:'讲稿',parts:[title,...parts]}]})
const node=(id,x,y,extra={})=>({kind:'node',id,text:id,at:[x,y],width:142,height:68,...extra})
const link=(from,to,extra={})=>({kind:'link',from,to,...extra})
const sketch=(items,y=128)=>({type:'sketch',rect:[54,y,1120,232],view:[1120,232],alt:'先 A 再 B',seed:7,items})
const compile=d=>makePptx(d,PptxGenJS,JSZip)
const slide=(z,i=1)=>z.file('ppt/slides/slide'+i+'.xml').async('string')
const group=xml=>xml.match(/<p:grpSp>[\s\S]*?<\/p:grpSp>/g)
const xmlNodes=xml=>new Map([...xml.matchAll(/<p:cNvPr id="(\d+)" name="Sketch \d+ node ([^"]+)"/g)].map(m=>[m[2],m[1]]))
const connections=xml=>[...xml.matchAll(/<a:stCxn id="(\d+)" idx="(\d+)"\/><a:endCxn id="(\d+)" idx="(\d+)"\/>/g)].map(m=>m.slice(1))

test('分支通过本页对象 id 绑定两端，笔迹、强调和标签同属一个形状',async()=>{
  const s=sample('story'),d=compileStory(s)
  assert.deepEqual(layerPass(s),{pages:2,findings:[]})
  assert.deepEqual(normalize(d),d)
  const audit=review(d)
  assert.deepEqual(audit.issues,[])
  assert.equal(audit.sequence.pages[1].view,'路径图解')
  const html=previewDocument(d)
  assert.equal(html,previewDocument(normalize(d)))
  assert.match(html,/fill="#FFEA99"/)
  assert.match(html,/沿着上面的蓝线走一遍/)
  const bytes=await compile(d),totals=await verify(bytes,d,JSZip)
  assert.equal(totals.notes,2)
  assert.equal(totals.pictures,0)
  const xml=await slide(await JSZip.loadAsync(bytes),2),ids=xmlNodes(xml)
  assert.equal(ids.size,4)
  assert.deepEqual(connections(xml),[
    [ids.get('in'),'3',ids.get('look'),'1'],
    [ids.get('look'),'3',ids.get('shelf'),'1'],
    [ids.get('look'),'3',ids.get('hold'),'1']
  ])
  assert.equal(xml.match(/prst="bentConnector3"/g).length,2)
  assert.equal(xml.match(/<a:tailEnd type="arrow"/g).length,3)
  assert.equal(xml.match(/<a:cxn ang=/g).length,8)
  const boxes=group(xml)[0].match(/<p:sp>[\s\S]*?<\/p:sp>/g)
  assert.equal(boxes.length,6) // four self-contained nodes and two independent labels
  assert.match(boxes[1],/node look.*<a:custGeom>.*<a:path .*<a:path .*<a:t>查预约<\/a:t>/s)
  assert.doesNotMatch(boxes[1],/txBox/)
  assert.match(boxes[2],/node hold.*<a:srgbClr val="FFEA99"\/>.*<a:t>放预约架<\/a:t>/s)
  assert.match(xml,/descr="收到还书后先查预约/)
})
test('跨图重用节点名、自定义笔划和引用先后顺序不会串线',async()=>{
  const a=node('源',150,160,{text:'Input & A',width:202}),b=node('B',942,64,{text:'B < C',focus:'frame'})
  const ink={kind:'arrow',points:[[92,62],[238,62]],tone:'accent'}
  const d=doc(sketch([a,ink,b,link('B','源',{arrow:false})]),sketch([link('源','B'),a,b],384))
  const html=previewDocument(d)
  assert.match(html,/Input &amp; A/)
  assert.match(html,/B &lt; C/)
  assert.match(html,/Segoe Print/)
  const bytes=await compile(d)
  await verify(bytes,d,JSZip)
  const xml=await slide(await JSZip.loadAsync(bytes))
  const [one,two]=group(xml),first=xmlNodes(one),second=xmlNodes(two)
  assert.notEqual(first.get('源'),second.get('源'))
  assert.deepEqual(connections(one),[[first.get('B'),'1',first.get('源'),'3']])
  assert.deepEqual(connections(two),[[second.get('源'),'3',second.get('B'),'1']])
  assert.match(one,/<a:xfrm flipH="1">/)
  assert.doesNotMatch(one,/<a:tailEnd/)
  assert.match(two,/<a:xfrm flipV="1">/)
  assert.match(two,/<a:tailEnd/)
  const ids=[...xml.matchAll(/<p:cNvPr id="(\d+)"/g)].map(m=>m[1])
  assert.equal(ids.length,new Set(ids).size)
})
test('移动节点后重新选边，按缩放后的实际连接点输出无宽度的竖线',async()=>{
  const d=normalize(doc(sketch([node('A',200,64),node('B',850,64),link('B','A')])))
  const drawing=d.slides[0].parts[1]
  const reading=()=>plans(d).pages[0].nodes.find(n=>n.type==='sketch').layers[2]
  assert.deepEqual(reading().points,[[779,64],[271,64]])
  drawing.items[1].at=[200,180]
  drawing.rect=[54,128,840,232]
  assert.deepEqual(reading().points,[[200,146],[200,98]])
  const bytes=await compile(d)
  await verify(bytes,d,JSZip)
  const xml=await slide(await JSZip.loadAsync(bytes)),ids=xmlNodes(xml)
  assert.deepEqual(connections(xml),[[ids.get('B'),'0',ids.get('A'),'2']])
  const xf=xml.match(/<p:cxnSp>.*?<a:xfrm flipV="1"><a:off x="(\d+)" y="(\d+)"\/><a:ext cx="(\d+)" cy="(\d+)"\/>/s)
  assert.deepEqual(xf.slice(1).map(Number),[54+200*.75,128+29+98*.75,0,48*.75].map(n=>Math.round(n*9525)))
})
test('靠近对角的节点自动选取更清楚的入射角，显式连接点仍优先',()=>{
  const read=extra=>{
    const d=doc(sketch([node('A',144,65),node('B',292,155),link('A','B',extra)]))
    return plans(d).pages[0].nodes.find(n=>n.type==='sketch').layers[2]
  }
  const route=read()
  assert.equal(route.start%2+route.end%2,1)
  assert.deepEqual(read({start:'bottom',end:'left'}).points,[[144,99],[221,155]])
})
test('非法端点、冲突节点、画框越界与过度强调在导出前报告',()=>{
  const a=node('A',130,110),b=node('B',960,110),c=node('C',530,110)
  for(const [items,message] of [
    [[a,b,link('A','lost')],/找不到.*lost/],
    [[a,b,link('A','A')],/自身/],
    [[a,b,link('A','B',{start:'east'})],/连接点/],
    [[a,b,link('A','B',{start:'left'})],/朝向错误/],
    [[a,b,link('A','B',{arrow:'no'})],/箭头/],
    [[a,b,link('A','B',{points:[[1,2],[3,4]]})],/points/],
    [[a,b,link('A','B',{text:'说明'})],/分支说明/],
    [[node('A',100,11,{size:12,height:22,outline:false}),node('B',910,11,{size:12,height:22,outline:false}),link('A','B',{pen:8})],/笔尖超出/],
    [[a,b,a],/重复的节点/],
    [[a,b,c,link('A','B')],/穿过节点 C/],
    [[a,b,node('C',164,100)],/范围相交/],
    [[a,node('C',278,110),link('A','C')],/间隙/],
    [[node('A',71,110)],/超出画布/],
    [[node('A',100,110,{text:'不应塞入超长的标签'})],/框过小/],
    [[a,b,c].map(v=>({...v,focus:'frame'})),/最多突出两个/],
    [[node('A',110,110,{focus:'glow'})],/focus/],
    [[node('A',110,110,{focus:'wash',outline:false})],/轮廓/],
    [[node('A',110,110,{tone:'url(x)'})],/颜色/],
    [[node('A',110,110,{tone:'#FFFFFF'})],/加深/],
    [[node('A',110,110,{id:'x" hidden="1'})],/节点 id/]
  ])assert.throws(()=>plans(doc(sketch(items))),message)
  assert.throws(()=>plans(doc(sketch([a]),sketch([b,link('B','A')],384))),/找不到/)
})
test('主题、低对比自选高亮和单色稿都保留清楚的文字与复笔',()=>{
  const s=sample('story')
  s.palette.highlight='222222'
  for(const theme of ['study','print','journal','index','mono']){
    const {pages}=plans(compileStory({...s,theme}))
    const nodes=pages[1].nodes.find(v=>v.type==='sketch').layers.filter(l=>l.kind==='node')
    assert.ok(nodes.every(k=>contrast(k.fill,k.color)>=4.5))
    assert.equal(nodes.find(k=>k.focus==='frame').paths.length,2)
    if(theme==='mono')for(const n of nodes)for(const c of [n.fill,n.color,n.stroke])assert.match(c,/^(..)\1\1$/)
  }
})
test('校验能发现改绑、失去连接点、消失的箭头、重复 id 和标签改动',async()=>{
  const d=compileStory(sample('story')),z=await JSZip.loadAsync(await compile(d)),xml=await slide(z,2)
  for(const changed of [
    xml.replace(/<a:endCxn id="\d+"/,'<a:endCxn id="1"'),
    xml.replace('idx="3"','idx="0"'),
    xml.replace(/<a:cxn ang="0">.*?<\/a:cxn>/,''),
    xml.replace(/<a:tailEnd [^>]+\/>/,''),
    xml.replace(/id="\d+" name="Sketch 1 node look"/,'id="1" name="Sketch 1 node look"'),
    xml.replace('<a:t>查预约','<a:t>查书名')
  ]){
    assert.notEqual(changed,xml)
    z.file('ppt/slides/slide2.xml',changed)
    await assert.rejects(verify(await z.generateAsync({type:'uint8array'}),d,JSZip),/手绘/)
  }
})
test('整图一次显现，入页不残留线和标签，兼容版终态保留双端绑定',async()=>{
  const d=compileStory(sample('story')),score=sample('beats')
  const result=await makePresentation(d,score,PptxGenJS,JSZip)
  assert.equal((await checkPresentation(d,score,result,PptxGenJS,JSZip)).verified,true)
  const live=await slide(await JSZip.loadAsync(result.pptx),2)
  const steps=await JSZip.loadAsync(result.steps)
  const id=group(live)[0].match(/<p:cNvPr id="(\d+)"/)[1]
  assert.deepEqual([...new Set([...live.matchAll(/<p:spTgt spid="(\d+)"/g)].map(m=>m[1]))],[id])
  assert.doesNotMatch(await slide(steps,2),/<p:cxnSp>|放预约架|<p:grpSp>/)
  assert.equal(connections(await slide(steps,3)).length,3)
  assert.match(result.html,/查预约/)
})
