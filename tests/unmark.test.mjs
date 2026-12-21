import test from 'node:test'
import assert from 'node:assert/strict'
import office from '../vendor/office.cjs'
import {makePptx} from '../scripts/office.mjs'
import {verify} from '../scripts/verify.mjs'

const {PptxGenJS,JSZip}=office
const check=(bytes,d)=>verify(bytes,d,JSZip)
async function roundTrip(d){
  const bytes=await makePptx(d,PptxGenJS,JSZip)
  await check(bytes,d)
  return bytes
}
// The copy, geometry and raw values are identical. Only the styling has
// changed. A previous export must not be accepted in either direction.
async function dated(marked,clear,error){
  const plain=structuredClone(marked)
  clear(plain.slides[0])
  const before=await roundTrip(marked),after=await roundTrip(plain)
  await assert.rejects(check(before,plain),error)
  await assert.rejects(check(after,marked),error)
}
for(const [role,text] of [['number','14'],['bold','读者'],['highlight','第二轮'],['accent','⟨A⟩']]){
  test('撤掉 '+role+' 后能发现仍带有旧格式的文件',async()=>{
    const slide={kind:'essay',title:'问卷 ⟨A⟩',body:'第一轮有 14 名读者。\n第二轮请读者复核 ⟨A⟩。',
      emphasis:[{target:'body',text,role,...(role==='bold'?{occurrence:2}:{})}]}
    await dated({theme:'study',slides:[slide]},s=>delete s.emphasis,/局部强调|局部底色/)
  })
}
const rows=[['组别','时长'],['甲 ⟨A⟩','12'],['乙',''],['丙','20']]
test('撤销表格重点行后不应残留额外字重和颜色',async()=>{
  const slide={kind:'table',title:'试读用时',rows,emphasisRow:1}
  await dated({theme:'study',palette:{table:'713271'},slides:[slide]},s=>delete s.emphasisRow,/表格重点/)
})
test('撤销重点列时保留普通表头和其他重点行',async()=>{
  const slide={kind:'spread',title:'试读用时',rows,parts:[
    {type:'title',rect:[46,30,1120,90]},
    {type:'table',rect:[46,156,1120,440],emphasis:1,row:3}
  ]}
  await dated({theme:'journal',palette:{table:'954230'},slides:[slide]},s=>delete s.parts[1].emphasis,/表格重点/)
})
const bar={kind:'chart',title:'试读用时',chart:{type:'bar',title:'分钟',categories:['甲','乙'],values:[0,20]}}
test('取消分类配色后应识别残留的各柱颜色',async()=>{
  const marked=structuredClone(bar)
  marked.chart.groupColors=true
  const palette={groups:[{name:'甲',color:'674411'},{name:'乙',color:'3D4488'}]}
  await dated({theme:'study',palette,slides:[marked]},s=>delete s.chart.groupColors,/柱形图/)
})
test('无标注旧稿的数学字体回退、页码字段、普通柱形图和折线图仍能验证',async()=>{
  const d={slides:[
    {kind:'essay',title:'两次试读',body:'甲 ⟨A⟩ 与乙 ⟨B⟩。\n再读一次。'},
    {kind:'table',title:'试读用时',rows},
    bar,{...bar,chart:{...bar.chart,type:'line'}}
  ]}
  const z=await JSZip.loadAsync(await roundTrip(d))
  const xml=await z.file('ppt/slides/slide1.xml').async('string')
  assert.match(xml,/typeface="Cambria Math"/)
  assert.match(xml,/type="slidenum"/)
})
