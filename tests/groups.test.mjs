import test from 'node:test'
import assert from 'node:assert/strict'
import lib from '../vendor/office.cjs'
import {normalizeGroups,resolveGroups,patchBarColors,verifyBarColors} from '../scripts/groups.mjs'

const groups=[{name:'甲',color:'205BD2'},{name:'乙',color:'AB3020'},{name:'丙',color:'#ffea92'}]
const bar=(...categories)=>({type:'bar',groupColors:true,categories})
const contrast=(a,b)=>{
  const y=c=>[0,2,4].reduce((v,k,i)=>{
    const x=parseInt(c.slice(k,k+2),16)/255
    return v+[.2126,.7152,.0722][i]*(x<=.04045?x/12.92:((x+.055)/1.055)**2.4)
  },0)
  return (y(b)+.05)/(y(a)+.05)
}
test('同名类目随顺序移动，不随柱的位置换色',()=>{
  const original=structuredClone(groups)
  const normalized=normalizeGroups(groups)
  assert.equal(normalized[2].color,'FFEA92')
  assert.deepEqual(normalizeGroups(normalized),normalized)
  const first=resolveGroups(normalized,bar('甲','乙','丙'),'study')
  assert.deepEqual(first.slice(0,2),['205BD2','AB3020'])
  assert.deepEqual(resolveGroups(groups,bar('丙','甲'),'study'),[first[2],first[0]])
  assert.deepEqual(resolveGroups(groups,bar('乙','甲'),'study'),[first[1],first[0]])
  assert.deepEqual(groups,original)
})
test('亮黄柱加深后仍为暖色，黑白讲义不用类别色',()=>{
  for(const theme of ['study','index','journal','print']){
    const palette=resolveGroups(groups,bar('丙','乙','甲'),theme)
    for(const c of palette){
      assert.match(c,/^[A-F0-9]{6}$/)
      assert.ok(contrast(c,theme==='print'?'FFFCF7':'FFFFFF')>=3)
    }
    const [r,g,b]=palette[0].match(/../g).map(x=>parseInt(x,16))
    assert.ok(r>g&&g>b&&b===0)
  }
  assert.deepEqual(resolveGroups(groups,bar('乙','甲','丙'),'mono'),['282828','282828','282828'])
})
test('默认稿件沿用原有配色，分类名须完全匹配',()=>{
  assert.equal(resolveGroups(undefined,{type:'bar'}),undefined)
  assert.equal(resolveGroups(groups,{type:'line',groupColors:false}),undefined)
  assert.equal(patchBarColors('原始文档',undefined),'原始文档')
  assert.throws(()=>resolveGroups(groups,bar('甲方','甲')),/甲方/)
  assert.throws(()=>resolveGroups(groups,bar('甲','未声明'),'mono'),/未声明/)
  assert.throws(()=>resolveGroups(groups,{...bar('甲','乙'),type:'line'}),/柱形图/)
  assert.throws(()=>resolveGroups(groups,{...bar('甲','乙'),groupColors:'true'}),/柱形图/)
  const special=[{name:'__proto__',color:'AA22CC'},{name:'constructor',color:'3355AA'}]
  assert.deepEqual(resolveGroups(special,bar('constructor','__proto__')),['3355AA','AA22CC'])
})
test('空表、同名冲突、非法色码及掺入标签会被拒绝',()=>{
  for(const bad of [undefined,{},[],new Array(2),[null],[{name:' ',color:'203040'}],[...groups,{name:' 甲 ',color:'206677'}]])
    assert.throws(()=>normalizeGroups(bad),/分类/)
  for(const color of [undefined,123456,'123','#PPP055','##B03040','CCDDEEAA','\uFB000011','fffccc"/><a:alpha val="0'])
    assert.throws(()=>normalizeGroups([{name:'甲',color}]),/颜色/)
})

async function native(type='bar',extra=false){
  const {PptxGenJS,JSZip}=lib
  const deck=new PptxGenJS()
  deck.layout='LAYOUT_WIDE'
  const series=[{name:'测量值',labels:['甲','乙','丙'],values:[0,-3,7]}]
  if(extra)series.push({name:'另一组',labels:['甲','乙','丙'],values:[1,2,3]})
  deck.addSlide().addChart(deck.ChartType[type],series,{
    x:1,y:1,w:8,h:4,showTitle:false,showLegend:false,showValue:true,
    chartColors:['225AD9'],barDir:'col',barGrouping:'clustered',dataLabelPosition:'outEnd'
  })
  const zip=await JSZip.loadAsync(await deck.write({outputType:'uint8array'}))
  const path=Object.keys(zip.files).find(k=>/^ppt\/charts\/chart\d+\.xml$/.test(k))
  return zip.file(path).async('string')
}
test('原生柱形图的类目、工作簿引用、负数和零均保持不变',async()=>{
  const xml=await native(),colors=resolveGroups(groups,bar('甲','乙','丙'))
  const edited=patchBarColors(xml,colors)
  verifyBarColors(edited,colors)
  assert.equal(patchBarColors(edited,colors),edited)
  assert.equal(edited.replace(/<c:dPt>[\s\S]*?<\/c:dPt>/g,'').replace('<c:varyColors val="1"/>','<c:varyColors val="0"/>'),xml)
  const pts=Array.from(edited.matchAll(/<c:dPt><c:idx val="(\d+)"\/>.*?<a:srgbClr val="(\w+)"\/>.*?<\/c:dPt>/g),m=>[Number(m[1]),m[2]])
  assert.deepEqual(pts,colors.map((c,i)=>[i,c]))
  const mono=resolveGroups(groups,bar('甲','乙','丙'),'mono')
  verifyBarColors(patchBarColors(edited,mono),mono)
})
test('复核会发现漏柱、序号对调、负值反色和隐藏透明度',async()=>{
  const base=await native(),colors=resolveGroups(groups,bar('甲','乙','丙'))
  const xml=patchBarColors(base,colors)
  const point=xml.match(/<c:dPt>[\s\S]*?<\/c:dPt>/)[0]
  for(const broken of [
    base,xml.replace(point,''),xml.replace(point,point+point),
    xml.replace('AB3020','ABBEEF'),xml.replace('<c:dPt><c:idx val="1"/>','<c:dPt><c:idx val="2"/>'),
    xml.replace('<c:varyColors val="1"/>','<c:varyColors val="0"/>'),
    xml.replace('<c:invertIfNegative val="0"/>','<c:invertIfNegative val="1"/>'),
    xml.replace('val="AB3020"/>','val="AB3020"><a:alpha val="0"/></a:srgbClr>'),
    xml.replace('</c:barChart>',point+'</c:barChart>'),
    xml.replace('<c:ptCount val="3"/>','<c:ptCount val="2"/>')
  ])assert.throws(()=>verifyBarColors(broken,colors),/柱形图/)
  assert.throws(()=>verifyBarColors(xml,[...colors].reverse()),/颜色/)
})
test('不接受其他图表、多个系列、色值注入或类目数量漂移',async()=>{
  const base=await native(),colors=resolveGroups(groups,bar('甲','乙','丙'))
  for(const source of [await native('line'),await native('bar',true)])assert.throws(()=>patchBarColors(source,colors),/单系列/)
  assert.throws(()=>patchBarColors(base,colors.slice(1)),/数量|颜色数/)
  assert.throws(()=>patchBarColors(base,['AC3322','000000"/>','441122']),/颜色/)
})
