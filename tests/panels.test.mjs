import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,dirname,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {spawnSync} from 'node:child_process'
import lib from '../vendor/office.cjs'
import {normalize} from '../scripts/model.mjs'
import {plans} from '../scripts/layout.mjs'
import {previewDocument,review} from '../scripts/preview.mjs'
import {makePptx} from '../scripts/office.mjs'
import {verify} from '../scripts/verify.mjs'

const {PptxGenJS,JSZip}=lib
// A real 8 x 4 PNG with four bands of two pixels each.
const png={w:8,h:4,src:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAgAAAAECAIAAAA8r+mnAAAAIElEQVR4nGP4r8IAQgdASGBnnMDOOPaMr+wZXxmoJwEAfTQraZ+v37MAAAAASUVORK5CYII='}
const jpgPath=fileURLToPath(new URL('./fixtures/low-rank.jpg',import.meta.url))
const jpg={w:2172,h:724,src:'data:image/jpeg;base64,'+readFileSync(jpgPath).toString('base64')}
const title={type:'title',rect:[48,20,1184,80]}
const image=(x,more={})=>({type:'image',rect:[x,140,360,260],...more})
const panel=(more={})=>image(460,{media:png,alt:'局部 <B> & "C"',crop:[4,0,2,4],...more})
const spread=(parts,more={})=>({kind:'spread',title:'对照实验',parts:[title,...parts],...more})
const mixed=()=>spread([image(60,{crop:[1,1,4,2]}),panel(),image(860,{media:jpg,alt:'全景'})],{image:png,alt:'局部 A'})
const single=()=>spread([image(60)],{image:png,alt:'完整图'})
const marked=()=>{
  const m={x:2,y:2,r:.5}
  return spread([
    image(60,{crop:[1,1,4,2],marks:[m,{...m,x:4,tone:'ink'}]}),
    image(460,{media:png,alt:'整图',marks:[m]}),
    image(860,{media:png,alt:'单列',crop:[1,0,2,4],marks:[{...m,tone:'paper'}]})
  ],{image:png,alt:'局部'})
}
const doc=(...slides)=>({slides})
const build=d=>makePptx(d,PptxGenJS,JSZip)
const check=(bytes,d)=>verify(bytes,d,JSZip)

test('主图和独立图可重复使用同一图源，按各自裁切后的比例居中',()=>{
  const d=doc(mixed())
  const normalized=normalize(d)
  assert.deepEqual(normalize(normalized),normalized)
  assert.deepEqual(review(d).issues,[])
  const pics=plans(d).pages[0].nodes.filter(v=>v.type==='picture')
  assert.deepEqual(pics.map(({x,y,w,h})=>[x,y,w,h]),[[60,180,360,180],[575,140,130,260],[860,210,360,120]])
  assert.deepEqual(pics.map(p=>p.image),[png.src,png.src,jpg.src])
  const html=previewDocument(d)
  assert.match(html,/<svg x="60" y="180" width="360" height="180" viewBox="1 1 4 2" overflow="hidden"/)
  assert.match(html,/<svg x="575" y="140" width="130" height="260" viewBox="4 0 2 4" overflow="hidden"/)
  assert.match(html,/<image width="8" height="4"/)
  assert.match(html,/<title>局部 &lt;B&gt; &amp; &quot;C&quot;<\/title>/)
  assert.equal(html.split(png.src).length-1,2)
  assert.ok(html.includes(jpg.src))
})

test('独立图片上限为五张，主图有且只有一个位置，无主图时也能显示',async()=>{
  const parts=Array.from({length:5},(_,i)=>panel({rect:[40+i*200,180,180,360]}))
  const all=spread([...parts,image(900,{rect:[1040,180,180,360]})],{image:png,alt:'主图'})
  const d=doc(spread(parts),all,single())
  assert.equal((await check(await build(d),d)).pictures,12)
  for(const [s,rx] of [
    [spread([...parts,panel()]),/5 张/],
    [spread([image(60)]),/主图/],
    [spread([panel()],{image:png}),/对应关系/],
    [spread([image(60),image(460)],{image:png}),/对应关系/],
    [spread([image(60,{imageSlot:1})],{image:png}),/compose/],
    [spread([panel({rect:[1000,600,300,220]})]),/超出/],
    [spread([panel({type:'text',text:'误填'})]),/仅图片/]
  ])assert.throws(()=>normalize(doc(s)),rx)
})

test('主图和独立图均拒绝空裁切、小数像素和越界，独立图必须提供有效图片和替代文字',()=>{
  for(const crop of [[],[1,2,3],[0,0,9,4],[1,0,8,4],[0,1,8,4],[0,0,0,1],[1,1,1,-1],[-1,0,2,1],[1.5,0,1,1],['0',0,1,1],[0,0,1,NaN]]){
    const bad=[spread([image(60,{crop})],{image:png}),spread([panel({crop})])]
    for(const s of bad)assert.throws(()=>normalize(doc(s)),/裁切/)
  }
  for(const alt of [undefined,'','   ',42,'\u0000'])assert.throws(()=>normalize(doc(spread([panel({alt})]))),/alt/)
  for(const media of [null,{...png,w:20000},{...png,h:0},{...png,w:10000,h:5000},{...png,src:'https://example.org/p.png'},
    {...jpg,src:'data:image/svg+xml;base64,PHN2Zy8+'},{...png,src:png.src.replace('image/png','image/jpeg')}]){
    assert.throws(()=>normalize(doc(spread([panel({media})]))),/图片/)
  }
  const edge=doc(spread([panel({crop:[7,3,1,1]})]))
  assert.deepEqual(review(edge).issues,[])
})

test('未标尺寸时读取文件头，物理裁片沿用旧高度时在排版前拒绝拉伸',()=>{
  for(const {src,w,h} of [png,jpg]){
    const page=spread([image(60,{media:{src},alt:'原比例'})])
    const media=normalize(doc(page)).slides[0].parts[1].media
    assert.deepEqual(media,{src,w,h})
    const wrong={src,w,h:h+2}
    assert.throws(()=>normalize(doc(spread([image(60)],{image:wrong}))),/宽高比/)
    assert.throws(()=>normalize(doc(spread([image(60,{media:wrong,alt:'原比例'})]))),/宽高比/)
  }
})
test('像素裁切使用文件头中的真实宽高，旧单图仍允许等比例尺寸',()=>{
  const scaled={...png,w:16,h:8}
  const legacy=spread([image(60)],{image:scaled})
  assert.deepEqual(review(doc(legacy)).issues,[])
  assert.throws(()=>normalize(doc(spread([image(60,{crop:[0,0,8,4]})],{image:scaled}))),/原图像素/)
  assert.throws(()=>normalize(doc(spread([panel({media:{...jpg,w:1200,h:400}})]))),/原图像素/)
  assert.throws(()=>normalize(doc(spread([panel({media:{...png,src:png.src.slice(0,38)}})]))),/原图像素/)
})

test('同一原图坐标跟随三种裁切和缩放，SVG 与原生空心圆使用相同位置',async()=>{
  const d=doc(marked())
  assert.deepEqual(normalize(normalize(d)),normalize(d))
  assert.deepEqual(review(d).issues,[])
  const circles=plans(d).pages[0].nodes.flatMap(v=>v.marks||[])
  assert.deepEqual(circles.map(m=>[m.x+m.w/2,m.y+m.h/2,m.w/2]),[
    [150,270,45],[330,270,45],[550,270,22.5],[1040,270,32.5]
  ])
  const html=previewDocument(d)
  assert.equal((html.match(/<circle /g)||[]).length,4)
  assert.match(html,/<circle cx="150" cy="270" r="45" fill="none" stroke="#225EAA" stroke-width="3"/)
  assert.match(html,/<circle cx="1040" cy="270" r="32.5" fill="none" stroke="#FFFFFF".*?drop-shadow\(0 0 1px #112D4B\)/)
  const bytes=await build(d),info=await check(bytes,d)
  assert.equal(info.pictures,3)
  assert.equal(info.drawings,4)
  const z=await JSZip.loadAsync(bytes)
  const xml=await z.file('ppt/slides/slide1.xml').async('string')
  assert.equal((xml.match(/prst="ellipse"/g)||[]).length,4)
  assert.equal((xml.match(/<\/a:prstGeom><a:noFill\/><a:ln w="28575">/g)||[]).length,4)
  assert.match(xml,/<a:off x="1000125" y="2143125"\/><a:ext cx="857250" cy="857250"\/>/)
  assert.match(xml,/<a:glow rad="19050"><a:srgbClr val="FFFFFF">/)
  assert.equal(await z.file('ppt/media/image-1-1.png').async('base64'),png.src.split(',')[1])
})

test('圈点拒绝非法数值和裁切外区域，图片与其他元素相交仍报错',()=>{
  const m={x:5,y:2,r:.5}
  const invalid=[{...m,x:3},{...m,r:1.5},{...m,y:3.8},{...m,tone:'url()'},null]
  for(const k of ['x','y','r'])for(const value of [NaN,Infinity,-1,0,null,'1'])invalid.push({...m,[k]:value})
  for(const bad of invalid)assert.throws(()=>normalize(doc(spread([panel({marks:[bad]})]))),/圈点/)
  for(const marks of [m,Array(119).fill(m)])assert.throws(()=>normalize(doc(spread([panel({marks})]))),/圈点/)
  assert.throws(()=>plans(doc(spread([panel({marks:[{...m,r:.001}]})]))),/圈点显示半径/)
  const scaled={...png,w:16,h:8}
  assert.throws(()=>normalize(doc(spread([image(60,{media:scaled,alt:'图',marks:[m]})]))),/原图像素/)
  const page=marked()
  page.parts.push({type:'text',text:'遮挡',rect:[120,240,100,60]})
  assert.match(review(doc(page)).issues.join(' '),/元素相交/)
})

test('校验器拒绝错位、填实、变色、移到底层、删除和额外添加的圈点',async()=>{
  const d=doc(marked()),z=await JSZip.loadAsync(await build(d))
  const file='ppt/slides/slide1.xml',xml=await z.file(file).async('string')
  const firstPic=xml.match(/<p:pic>[\s\S]*?<\/p:pic>/)[0]
  const first=xml.match(/<p:sp>[\s\S]*?<\/p:sp>/g).find(sp=>sp.includes('Figure 1 mark 1'))
  const variants=[
    xml.replace(first,first.replace('x="1000125"','x="1000126"')),
    xml.replace(first,first.replace('<a:noFill/>','<a:solidFill><a:srgbClr val="000000"/></a:solidFill>')),
    xml.replace(first,first.replace('225EAA','FF0000')),
    xml.replace(first,first.replace('19050','19051')),
    xml.replace(firstPic+first,first+firstPic),
    xml.replace(first,''),
    xml.replace('</p:spTree>',first+'</p:spTree>')
  ]
  for(const changed of variants){
    assert.notEqual(changed,xml)
    z.file(file,changed)
    await assert.rejects(check(await z.generateAsync({type:'uint8array'}),d),/圈点/)
  }
})

test('每个 PowerPoint 图片均保留原始字节、独立裁切和替代文字，旧单图没有裁切',async()=>{
  const d=doc(mixed(),spread([panel({media:jpg,alt:'JPEG 裁切',crop:[100,200,400,500]})]),single())
  const bytes=await build(d)
  assert.equal((await check(bytes,d)).pictures,5)
  const z=await JSZip.loadAsync(bytes)
  const xml=await z.file('ppt/slides/slide1.xml').async('string')
  assert.equal((xml.match(/<p:pic>/g)||[]).length,3)
  assert.match(xml,/descr="局部 &lt;B&gt; &amp; &quot;C&quot;"/)
  assert.deepEqual(xml.match(/<a:srcRect [^>]+>/g),[
    '<a:srcRect l="12500" t="25000" r="37500" b="25000"/>',
    '<a:srcRect l="50000" t="0" r="25000" b="0"/>'
  ])
  assert.match(await z.file('ppt/slides/slide2.xml').async('string'),/<a:srcRect l="4604" t="27624" r="76980" b="3315"\/>/)
  assert.doesNotMatch(await z.file('ppt/slides/slide3.xml').async('string'),/srcRect/)
  for(const [path,media] of [['image-1-1.png',png],['image-1-2.png',png],['image-1-3.jpeg',jpg],['image-2-1.jpeg',jpg]]){
    assert.equal(await z.file('ppt/media/'+path).async('base64'),media.src.split(',')[1])
  }
})

test('校验实际导出的图片数、每张图的关系、字节、裁切、位置和尺寸',async()=>{
  const d=doc(mixed()),bytes=await build(d)
  const file='ppt/slides/slide1.xml'
  const z=await JSZip.loadAsync(bytes)
  const xml=await z.file(file).async('string')
  for(const [from,to,rx] of [
    ['l="50000"','l="49999"',/裁切/],
    [/<a:srcRect [^>]+>/,'',/裁切/],
    ['<a:stretch>','<a:srcRect l="0"/><a:stretch>',/裁切/],
    ['<a:off x="5476875"','<a:off x="5476876"',/位置或尺寸/],
    ['<a:ext cx="1238250"','<a:ext cx="1238249"',/位置或尺寸/],
    ['descr="局部 A"','descr="全景"',/替代文字/],
    ['r:embed="rId2"','r:embed="rId3"',/插图/],
    [/<p:pic>[\s\S]*?<\/p:pic>/,'',/图片数量/]
  ]){
    const changed=xml.replace(from,to)
    assert.notEqual(changed,xml)
    z.file(file,changed)
    await assert.rejects(check(await z.generateAsync({type:'uint8array'}),d),rx)
  }
  z.file(file,xml)
  z.file('ppt/media/image-1-2.png',Buffer.from(jpg.src.split(',')[1],'base64'))
  await assert.rejects(check(await z.generateAsync({type:'uint8array'}),d),/第 2 幅插图与当前稿件不一致/)
})

test('compose 按 --image 的顺序解析主图和独立图，可重复引用同一个槽',async t=>{
  const root=resolve(tmpdir()),dir=mkdtempSync(join(root,'ppt-breeze-panels-'))
  t.after(()=>{if(dirname(dir)===root)rmSync(dir,{recursive:true,force:true})})
  const cli=fileURLToPath(new URL('../scripts/ppt-breeze.mjs',import.meta.url))
  const local=join(dir,'source.png')
  writeFileSync(local,Buffer.from(png.src.split(',')[1],'base64'))
  let seq=0
  function compose(evidence){
    const story=join(dir,++seq+'.json'),dest=join(dir,'out-'+seq)
    writeFileSync(story,JSON.stringify({pages:[{claim:'图源',kind:'spread',evidence}]}))
    const {status,stderr}=spawnSync(process.execPath,[cli,'compose',story,dest,'--image',local,'--image',jpgPath],{encoding:'utf8'})
    return {status,stderr,dest}
  }
  const {status,stderr,dest}=compose({imageSlot:1,alt:'原图',parts:[
    title,image(60,{crop:[1,1,4,2]}),image(460,{imageSlot:1,alt:'局部',crop:[4,0,2,4],marks:[{x:5,y:2,r:.5}]}),image(860,{imageSlot:2,alt:'全景'})]})
  assert.equal(status,0,stderr)
  const d=JSON.parse(readFileSync(join(dest,'deck.json'),'utf8'))
  assert.equal(d.slides[0].image.src,png.src)
  assert.equal(d.slides[0].parts[2].media.src,png.src)
  assert.deepEqual(d.slides[0].parts[2].marks,[{x:5,y:2,r:.5,tone:'accent'}])
  assert.equal(d.slides[0].parts[3].media.src,jpg.src)
  assert.ok(!JSON.stringify(d).includes('imageSlot'))
  assert.equal((await check(readFileSync(join(dest,'slides.pptx')),d)).pictures,3)
  for(const [opts,rx] of [[{imageSlot:0},/从 1 开始/],[{imageSlot:3},/--image/],[{imageSlot:1},/alt/],[{imageSlot:1,media:png},/同时指定/]]){
    const result=compose({parts:[title,image(60,opts)]})
    assert.notEqual(result.status,0)
    assert.match(result.stderr,rx)
  }
})
