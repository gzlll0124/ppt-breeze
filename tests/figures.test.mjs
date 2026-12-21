import test from 'node:test'
import assert from 'node:assert/strict'
import lib from '../vendor/office.cjs'
import {figureParts} from '../scripts/type.mjs'
import {plans} from '../scripts/layout.mjs'
import {previewDocument} from '../scripts/preview.mjs'
import {makePptx} from '../scripts/office.mjs'
import {verify} from '../scripts/verify.mjs'
const {PptxGenJS,JSZip}=lib
const deck=slide=>({theme:'study',typography:'folio',slides:[slide]})
const ready=async d=>{
  const bytes=await makePptx(d,PptxGenJS,JSZip)
  await verify(bytes,d,JSZip)
  const z=await JSZip.loadAsync(bytes)
  return {z,s:await z.file('ppt/slides/slide1.xml').async('string')}
}
const sample=(role='title')=>deck({kind:'spread',title:'数据与实验',body:'',notes:'示例',parts:[
  {type:'title',rect:[54,55,900,99],size:56,role},
  {type:'text',rect:[54,205,510,97],size:33,role:'text',text:'117 ÷ 50 ≈ 2.34'},
  {type:'text',rect:[54,331,1130,90],size:28,role:'text',text:'In 2024, the rate was 3.5%.'},
  {type:'text',rect:[54,441,515,91],size:28,role:'math',text:'x₁ + x₂ = 4'},
  {type:'text',rect:[54,568,500,60],size:22,text:'汇报人：________'}
],emphasis:[{target:'part.1',role:'number',text:'2.34'},{target:'part.2',role:'highlight',text:'rate was 3.5%'}]})
test('书页用齐线数字排整条算式，保留红色结果、数学角色和正文原字体',async()=>{
  const d=sample(),{pages,t}=plans(d)
  const [a,b,c,m]=pages[0].nodes.filter(v=>v.type==='text')
  assert.equal(a.font,'Noto Serif SC Black')
  assert.equal(b.font,'Segoe UI')
  assert.ok(b.runs[0].at(-1).bold)
  assert.equal(b.runs[0].at(-1).color,t.number)
  assert.equal(c.font,'Corbel')
  assert.equal(m.font,'Cambria Math')
  const val=c.runs.flat().find(r=>r.text==='3.5%')
  assert.equal(val.font,'Segoe UI')
  assert.equal(val.highlight,t.highlight)
  assert.equal(c.runs.flat().map(r=>r.text).join(''),c.raw)
  const {s}=await ready(d)
  assert.match(s,/117 ÷ 50 ≈ /)
  assert.match(previewDocument(d),/font-family:Segoe UI,[^"]+">3\.5%/)
})
test('表格、段内数字和指数的标点保持在同一个可编辑片段里',async()=>{
  const parts=figureParts('样本 1,250，变化 −1.5% 或 2.5e-4，阈值 10⁻⁶','Corbel',{typography:'folio'})
  assert.deepEqual(parts.filter(p=>p.font==='Segoe UI').map(p=>p.text),['1,250','−1.5%','2.5e-4','10⁻⁶'])
  const d=deck({kind:'table',title:'表格样例',rows:[['日期','测试批次'],['第 3 月','11 and 12'],['第 4 月','15 each']],notes:'示例'})
  const {s}=await ready(d)
  assert.match(s,/<a:t>11<\/a:t>/)
  assert.match(s,/<a:t> and <\/a:t>/)
  assert.match(previewDocument(d),/<tspan font-family="Segoe UI,[^"]+">11<\/tspan>/)
})
test('科学计数法单独成格及多行文字仍按原始分段输出',async()=>{
  for(const v of ['1e-4','1.2e-9','a\nb 2','test 1\n2','² A3\nC4','第 3 月\n0.5%','A.1\n\nB.2']){
    const d=deck({kind:'table',title:'读数',rows:[['样本','观测'],['一',v],['二','15 each']],notes:'示例'})
    const {s}=await ready(d)
    const markup=previewDocument(d)
    assert.ok(s.includes('typeface="Segoe UI"'))
    if(v==='1e-4')assert.match(markup,/<text [^>]*font-family="Segoe UI,[^>]+>1e-4<\/text>/)
  }
})
test('英文标题保留斜体，片段级字体回退与旧式数字混入可检出',async()=>{
  const d=deck({kind:'cover',title:'Spring 2028',body:'Test',byline:'Presenter: ___'})
  const v=plans(d).pages[0].nodes.find(v=>v.name==='Title')
  assert.ok(v.italic)
  assert.equal(v.runs[0][1].font,'Segoe UI')
  assert.equal(v.runs[0][1].italic,false)
  const {z,s}=await ready(d)
  const bad=s.replaceAll('typeface="Segoe UI"','typeface="Georgia"')
  assert.notEqual(s,bad)
  z.file('ppt/slides/slide1.xml',bad)
  await assert.rejects(verify(await z.generateAsync({type:'uint8array'}),d,JSZip),/字体/)
})
test('只强调数字的一部分时，负号和百分号也沿用正体数据字体',async()=>{
  const d=deck({kind:'cover',title:'Loss −3.5%',emphasis:[{target:'title',role:'highlight',text:'3.5'}]})
  const t=plans(d).pages[0].nodes.find(v=>v.name==='Title')
  const runs=t.runs.flat().slice(1)
  assert.deepEqual(runs.map(v=>v.text),['−','3.5','%'])
  assert.ok(runs.every(v=>v.font==='Segoe UI'&&v.italic===false))
  assert.deepEqual(runs.map(v=>!!v.highlight),[false,true,false])
  await ready(d)
})
test('横向点图刻度和数值字体随导出校验',async()=>{
  const d=deck({kind:'chart',title:'两次读数',chart:{type:'interval',title:'得分',categories:['甲','乙'],values:[2,3],min:1,max:4,digits:1,band:[1.8,2.2],rowTitle:'组别',bandLabel:'参考带 1.8 至 2.2'}})
  const {z}=await ready(d)
  const file='ppt/charts/chart1.xml'
  const chart=await z.file(file).async('string')
  assert.ok(chart.includes('typeface="Segoe UI"'))
  z.file(file,chart.replaceAll('typeface="Segoe UI"','typeface="Georgia"'))
  await assert.rejects(verify(await z.generateAsync({type:'uint8array'}),d,JSZip),/字体/)
})
test('书写感只改指定短标题，署名可编辑，其他页面不会自动加署名',async()=>{
  for(const [role,font] of [['xingkai','STXingkai'],['kai','STKaiti']]){
    const d=sample(role)
    d.slides.push({kind:'essay',title:'继续讲数据',body:'普通正文'})
    const [one,two]=plans(d).pages
    assert.equal(one.nodes.find(v=>v.name==='Title').font,font)
    assert.ok(one.nodes.find(v=>v.name==='Title').bold===false)
    assert.equal(two.nodes.find(v=>v.name==='Title').font,'Noto Serif SC Black')
    assert.ok(!two.nodes.some(v=>v.raw?.includes('汇报人')))
    const {s}=await ready(d)
    assert.ok(s.includes('typeface="'+font+'"'))
    assert.match(s,/<a:t>汇报人：________<\/a:t>/)
  }
  const d=sample()
  d.slides[0].parts[1].role='xingkai'
  assert.throws(()=>plans(d),/短标题/)
})
