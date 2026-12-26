import test from 'node:test'
import assert from 'node:assert/strict'
import {prepareBeats} from '../scripts/beats.mjs'
import {readFileSync} from 'node:fs'
import {normalize} from '../scripts/model.mjs'
import {plans} from '../scripts/layout.mjs'
import {makePptx} from '../scripts/office.mjs'
import {makePresentation,checkPresentation} from '../scripts/present.mjs'
import {verify} from '../scripts/verify.mjs'
import {previewDocument} from '../scripts/preview.mjs'
import {critique} from '../scripts/quality.mjs'
import lib from '../vendor/office.cjs'
const {JSZip,PptxGenJS}=lib
const media={src:'data:image/jpeg;base64,'+readFileSync(new URL('fixtures/low-rank.jpg',import.meta.url)).toString('base64')}
const title='A Closer Look'
const parts=()=>[
  {type:'title',rect:[64,31,1152,78],size:42},
  {type:'text',text:'Follow the marks.',rect:[64,120,710,50],size:25},
  {type:'image',id:'source',rect:[64,180,740,450],alt:'Cropped illustration',media,crop:[400,100,1000,500],
    marks:[{x:750,y:260,r:18}],
    labels:[{text:'Origin',at:[750,260],to:[630,195]},{text:'Read <A> & B',at:[900,430],to:[980,500],ink:'light'}]},
  ...['ring','dot','arrow','line','dash'].map((symbol,i)=>({type:'legend',id:'key'+i,of:'source',symbol,
    text:['Sample','Reference','Direction','Current','Baseline'][i],rect:[844,209+70*i,340,55],size:24,
    ...(i===2?{direction:'NW',color:'be3427',bold:false}:{})}))
]
const doc=(p=parts())=>({language:'en',slides:[
 {kind:'cover',title:'Evidence',notes:'Look for the labelled points.'},
 {kind:'spread',title,notes:'Identify the sample.',parts:p}
]})
const score=(...sets)=>({version:1,pages:[{page:2,title,kind:'reveal',animation_beats:[
  {cue:'Start from the main question.'},
  ...sets.map((show,i)=>({cue:'Read group '+i+'.',show}))
]}]})

const xmlPath='ppt/slides/slide2.xml'
const getNodes=p=>plans(doc(p)).pages[1].nodes
const getPic=p=>getNodes(p).find(v=>v.partId==='source')
const close=(n,m)=>assert.ok(Math.abs(n-m)<1e-6,n+' differs from '+m)

test('引线按裁片和实际图面换算，两种方向的留白都不改变目标',()=>{
  const d=normalize(doc())
  assert.deepEqual(normalize(d),d)
  for(const [rect,x,y,scale] of [
    [[64,180,740,450],64,220,.74],[[64,180,740,300],134,180,.6]
  ]){
    const p=parts()
    p[2].rect=rect
    const pic=getPic(p),[first,second]=pic.labels
    assert.deepEqual([pic.x,pic.y,pic.w,pic.h],[x,y,scale*1000,scale*500])
    for(const [i,n] of pic.labels.entries()){
      const {at,to}=p[2].labels[i]
      close(n.line.x,x+(at[0]-400)*scale)
      close(n.line.y,y+(at[1]-100)*scale)
      close(n.line.x2,x+(to[0]-400)*scale)
      close(n.line.y2,y+(to[1]-100)*scale)
      close(n.y+n.h/2,n.line.y2)
    }
    assert.ok(first.x+first.w<first.line.x2&&second.x>second.line.x2)
    assert.equal(first.align,'r')
    assert.equal(second.ink,'FFFFFF')
    const m=pic.marks[0]
    close(m.x+m.w/2,first.line.x)
    close(m.y+m.h/2,first.line.y)
  }
})

test('拒绝裁掉的指向、折回的引线和叠在文字上的引线、圈点',()=>{
  const change=(label,err)=>{
    const p=parts()
    Object.assign(p[2].labels[0],label)
    assert.throws(()=>getPic(p),err)
  }
  for(const invalid of [{at:[399,400]},{to:[500,601]},{to:[700,200,300]},{at:[660,NaN]}])change(invalid,/原图像素/)
  change({text:'A\nB'},/单行/)
  change({size:13},/字号/)
  change({side:'right'},/折回/)
  change({ink:'pink'},/ink/)
  change({to:[745,260]},/10 像素/)
  change({to:[410,200]},/超出实际图片/)
  change({at:[940,505],to:[980,500]},/遮挡/)
  change({at:[1260,500],to:[570,500]},/遮挡/)
  change({at:[500,260],to:[660,260]},/圈点重叠/)
  const p=parts()
  p[2].labels=Array(9).fill(p[2].labels[0])
  assert.throws(()=>getPic(p),/1–8/)
})

test('图例只引用同页图片。箭头方向、文字宽度、颜色与符号分别校验',()=>{
  const p=parts()
  const reject=(delta,message)=>{
    const parts=p.map((n,i)=>i===3?{...n,...delta}:n)
    assert.throws(()=>getNodes(parts),message)
  }
  reject({of:'key1'},/同页原图/)
  reject({of:''},/图片 id/)
  reject({symbol:'flag'},/图例仅支持/)
  reject({direction:'S'},/只有箭头/)
  for(const direction of ['north','toString',null])reject({symbol:'arrow',direction},/指定箭头方向/)
  reject({color:'#112233'},/十六进制/)
  reject({rect:[845,230,65,30]},/放不进图例/)
  reject({labels:p[2].labels},/labels/)
  for(const direction of ['N','NE','E','SE','S','SW','W','NW']){
    p[5].direction=direction
    const a=getNodes(p).find(n=>n.partId==='key2').labels[0].line
    assert.equal(Math.sign(a.x2-a.x),direction.includes('W')?-1:direction.includes('E')?1:0)
    assert.equal(Math.sign(a.y2-a.y),direction.includes('N')?-1:direction.includes('S')?1:0)
  }
})

test('预览、可编辑分组与图证共用图上文字。缩放裁片仍须人工核对',async()=>{
  const d=normalize(doc()),html=previewDocument(d)
  assert.match(html,/viewBox="400 100 1000 500"/)
  assert.match(html,/<line x1="323" y1="338.4" x2="234.2" y2="290.3"/)
  assert.match(html,/fill="#FFFFFF">Read &lt;A&gt; &amp; B<\/text>/)
  assert.match(html,/stroke-dasharray="/)
  const arrow=html.match(/rotate\(([^)]+)\)"[^>]+fill="#BE3427"/)
  assert.ok(arrow)
  close(Number(arrow[1]),-135)
  const report=critique(d,[],{version:1,direction:'Find the sample.',figures:[
    {task:'relation',page:2,of:'source',anchors:['Origin','Sample']}
  ],closing:{kind:'return',page:2,question:title,evidence:['Origin','Sample']}})
  const hit=report.findings.find(f=>f.code==='figure-view')
  assert.equal(hit.priority,'P2')
  assert.match(hit.evidence,/图上标注「Origin」。找到对应图例「Sample」。/)
  assert.ok(!report.findings.some(f=>f.code==='closing-anchor'))
  const bytes=await makePptx(d,PptxGenJS,JSZip),verified=await verify(bytes,d,JSZip)
  assert.equal(verified.pictures,1)
  assert.equal(verified.drawings,8)
  const zip=await JSZip.loadAsync(bytes),xml=await zip.file(xmlPath).async('string')
  const groups=xml.match(/<p:grpSp>[\s\S]*?<\/p:grpSp>/g)
  assert.equal(groups.length,6)
  assert.equal((groups.join('').match(/<p:cNvSpPr txBox="1"/g)||[]).length,7)
  assert.match(xml,/<a:t>Read &lt;A&gt; &amp; B<\/a:t>/)
  assert.match(xml,/<a:tailEnd type="triangle"\/>/)
  assert.match(xml,/<a:prstDash val="dash"\/>/)
  for(const [before,after] of [
    ['>Sample<','>Other<'],['>Origin<','>Fake<'],['type="triangle"','type="none"'],
    ['val="dash"','val="solid"'],['val="BE3427"','val="123456"'],
    ['flipH="1"','flipH="0"'],['name="Legend 4"','name="Other 4"']
  ]){
    const changed=xml.replace(before,after)
    assert.notEqual(changed,xml)
    zip.file(xmlPath,changed)
    await assert.rejects(verify(await zip.generateAsync({type:'uint8array'}),d,JSZip),/图像标注/)
  }
})

test('同页两图不能借用对方的图例，换绑标注后验收失败',async()=>{
  const p=parts().slice(0,3)
  p[2].rect=[64,172,560,330]
  p.push({type:'image',id:'neighbor',rect:[664,172,550,330],media,alt:'Adjacent sample'},
    {...parts()[3],of:'neighbor',rect:[664,535,340,55]})
  const d=normalize(doc(p))
  const figures=['source','neighbor'].map(of=>({of,page:2,task:'compare',anchors:['Origin','Sample']}))
  const report=critique(d,[],{version:1,direction:'Read each panel.',figures})
  const reads=report.findings.filter(f=>f.code==='figure-view')
  const first=reads.find(f=>f.where.endsWith('source')).evidence
  const second=reads.find(f=>f.where.endsWith('neighbor')).evidence
  assert.match(first,/找到图上标注「Origin」/)
  assert.doesNotMatch(first,/对应图例/)
  assert.match(second,/找到对应图例「Sample」/)
  assert.doesNotMatch(second,/图上标注/)
  const bytes=await makePptx(d,PptxGenJS,JSZip)
  assert.equal((await verify(bytes,d,JSZip)).pictures,2)
  const zip=await JSZip.loadAsync(bytes),xml=await zip.file(xmlPath).async('string')
  const moved=xml.replace(/(<p:grpSp>[\s\S]*?<\/p:grpSp>)(<p:pic>[\s\S]*?<\/p:pic>)/,'$2$1')
  assert.notEqual(moved,xml)
  zip.file(xmlPath,moved)
  await assert.rejects(verify(await zip.generateAsync({type:'uint8array'}),d,JSZip),/没有跟随对应图片/)
})

test('放大框和连接线不能穿过总览标签，框内完整文字不误拦',async()=>{
  const p=parts().slice(0,3)
  p[1].rect=[60,115,510,50]
  p[2].rect=[60,120,520,480]
  p[2].labels=[{text:'Peak',at:[750,260],to:[630,195]}]
  const zoom={type:'zoom',id:'detail',of:'source',area:[530,150,400,300],
    rect:[690,132,520,480],guide:'pair',alt:'Magnified panel'}
  p.push(zoom)
  assert.throws(()=>getNodes(p),/框或引线穿过图内标注/)
  zoom.area=[420,125,400,300]
  const imageCount=async()=>{
    const d=normalize(doc(p))
    return (await verify(await makePptx(d,PptxGenJS,JSZip),d,JSZip)).pictures
  }
  assert.equal(await imageCount(),2)
  zoom.area=[400,160,70,70]
  zoom.guide='line'
  assert.throws(()=>getNodes(p),/框或引线穿过图内标注/)
  zoom.guide='none'
  assert.equal(await imageCount(),2)
  assert.throws(()=>normalize(doc([...p,{...parts()[3],of:'detail'}])),/同页原图/)
})

test('入页不泄露图例，原图与引线同拍，图例可同拍或稍后揭示',async()=>{
  const d=doc()
  assert.throws(()=>prepareBeats(d,score(['source'])),/先展示图像/)
  const beats=score(['source','key0'],['key1','key2','key3','key4'])
  const out=await makePresentation(d,beats,PptxGenJS,JSZip)
  const verified=await checkPresentation(d,beats,out,PptxGenJS,JSZip)
  assert.deepEqual([verified.clicks,verified.physical],[2,4])
  const live=await (await JSZip.loadAsync(out.pptx)).file(xmlPath).async('string')
  const steps=await JSZip.loadAsync(out.steps)
  const read=i=>steps.file('ppt/slides/slide'+i+'.xml').async('string')
  assert.doesNotMatch(await read(2),/<p:pic>|name="(?:Figure labels|Legend) /)
  const first=await read(3),last=await read(4)
  assert.match(first,/name="Figure labels 1"/)
  assert.match(first,/>Sample</)
  assert.doesNotMatch(first,/>Direction</)
  assert.match(last,/>Direction</)
  const targets=out.report.pages[0].targets
  for(const name of ['Figure','Figure 1 mark 1','Figure labels 1','Legend 4','Legend 6']){
    const id=live.match(new RegExp('<p:cNvPr id="(\\d+)" name="'+name+'"'))[1]
    assert.ok(live.includes('<p:spTgt spid="'+id+'"/>'))
    assert.equal(targets.find(t=>t.spid===Number(id)).step,name==='Legend 6'?2:1)
  }
})
