import test from 'node:test'
import assert from 'node:assert/strict'
import lib from '../vendor/office.cjs'
import {normalize,normalizeSlide} from '../scripts/model.mjs'
import {plans} from '../scripts/layout.mjs'
import {makePptx} from '../scripts/office.mjs'
import {previewDocument} from '../scripts/preview.mjs'
import {verify} from '../scripts/verify.mjs'
import {layerPass,requireLayers} from '../scripts/layers.mjs'
import {critique} from '../scripts/quality.mjs'
import {colors,contrast,tableCellStyle} from '../scripts/colors.mjs'
import {compileStory} from '../scripts/editor.mjs'
import {seriesLabelColor} from '../scripts/series-plan.mjs'
const {PptxGenJS,JSZip}=lib
const deck=slide=>({theme:'study',typography:'folio',language:'en',slides:[slide]})
const head={type:'title',rect:[50,32,1180,96]}
const label=(text,rect,other={})=>({type:'text',text,rect,...other})
const base={title:'Two Groups Changed',notes:'Read the two adjacent rows.',cite:'Simulated data'}
const rows=[['Group','Day one','Day two'],['North','8','12'],['South','9','7'],['East','2','3']]
const table=(opt={})=>({...base,kind:'table',rows,rowPair:['North','South'],...opt})
const spread=(opt={})=>table({kind:'spread',parts:[head,{type:'table',rect:[52,190,1150,340],emphasis:2}],...opt})
const getNode=(d,type)=>plans(d).pages[0].nodes.find(n=>n.type===type)
const codes=s=>critique(deck(s)).findings.map(f=>f.code)
async function write(d){
  const bytes=await makePptx(d,PptxGenJS,JSZip)
  await verify(bytes,d,JSZip)
  return JSZip.loadAsync(bytes)
}
test('named pair follows the same two rows, leaves the source order alone, and keeps the native table editable',async()=>{
  for(const slide of [table(),table({kind:'metric',metric:'12',metricLabel:'North on day two'}),spread()]){
    const d=normalize(deck(slide)),v=getNode(d,'table'),t=colors(d)
    assert.deepEqual(v.rows,rows)
    assert.deepEqual(normalize(d),d)
    const hi=tableCellStyle(v,t,1,2)
    assert.ok(hi.bold&&hi.fill!==t.paper&&contrast(hi.color,hi.fill)>=4.5)
    assert.equal(tableCellStyle(v,t,2,0).fill,hi.fill)
    assert.equal(tableCellStyle(v,t,3,2).fill,t.paper)
    assert.equal(tableCellStyle(v,t,1,1).bold,slide.kind!=='spread')
    assert.ok(previewDocument(d).includes('#'+hi.fill))
    const z=await write(d)
    const xml=await z.file('ppt/slides/slide1.xml').async('string')
    assert.equal(xml.split('<a:tbl>').length,2)
    assert.equal(xml.split('val="'+hi.fill+'"').length-1,6)
  }
  const s=table({rows:[rows[0],rows[2],rows[3],rows[1]]})
  assert.equal(tableCellStyle(getNode(deck(s),'table'),colors(deck(s)),3,2).bold,true)
  assert.ok(codes(s).includes('comparison-focus'))
  assert.ok(!codes(table()).includes('comparison-focus'))
  assert.deepEqual(s.rows.map(r=>r[0]),['Group','South','East','North'])
})
test('pair name ambiguity, single-row conflict and misplaced options fail before rendering',()=>{
  for(const rowPair of [null,[],['East'],['East',' East '],['Group','East'],[1,2],['North','Unknown'],['East','South','North']])
    assert.throws(()=>normalizeSlide(table({rowPair})),/rowPair/)
  assert.throws(()=>normalizeSlide(table({emphasisRow:2})),/rowPair/)
  assert.throws(()=>normalizeSlide(table({rows:[...rows,rows[1]]})),/rowPair/)
  for(const bad of [{row:1},{rowPair:['East','South']}]){
    const s=spread();Object.assign(s.parts[1],bad)
    assert.throws(()=>normalizeSlide(s),/rowPair/)
  }
  const s=table({rowPair:undefined,emphasisRow:1})
  const v=getNode(deck(s),'table'),t=colors(deck(s))
  assert.deepEqual(tableCellStyle(v,t,1,0),{color:t.table,fill:t.paper,bold:true})
  assert.deepEqual(tableCellStyle(v,t,2,1),{color:t.ink,fill:t.paper,bold:false})
})
test('pair survives story compilation and verification rejects a stale band, even if cell text is intact',async()=>{
  const d=compileStory({theme:'study',title:'Two days',pages:[{claim:base.title,narration:base.notes,source:{label:base.cite},evidence:{kind:'table',rows,rowPair:['North','South']}}]})
  const z=await write(d),k='ppt/slides/slide1.xml',xml=await z.file(k).async('string')
  const v=getNode(d,'table'),shade=tableCellStyle(v,colors(d),1,0).fill
  assert.ok(shade!==colors(d).paper)
  z.file(k,xml.replace('val="'+shade+'"','val="FF00FF"'))
  await assert.rejects(verify(await z.generateAsync({type:'uint8array'}),d,JSZip),/表格对照行底色/)
})
const chart={type:'line',title:'Library pickups',unit:'books',categories:['Mon','Tue','Wed'],
  series:[{name:'West',values:[0,11,23]},{name:'East',values:[4,0,29]}],focusSeries:1}
const callout=(extra={},g=chart)=>({...base,kind:'spread',chart:g,parts:[head,
  {type:'chart',rect:[45,148,820,440]},label(undefined,[925,260,260,70],{seriesKey:'East',strong:true,...extra})]})
test('a labelled native series follows its name through reordering and falls back to readable neutral text',async()=>{
  for(const c of [chart,{...chart,series:[...chart.series].reverse(),focusSeries:0},{...chart,focusSeries:0}]){
    const d=normalize(deck(callout({},c))),t=colors(d)
    assert.deepEqual(d,normalize(d))
    assert.equal(d.slides[0].parts[2].text,'East')
    const n=plans(d).pages[0].nodes.find(n=>n.partIndex===2)
    assert.equal(n.color,seriesLabelColor(d.slides[0].chart,t,'East'))
    assert.ok(contrast(n.color,t.paper)>=4.5)
    if(c.series[c.focusSeries].name==='East')assert.equal(n.color,t.accent)
    await write(d)
  }
  const t=colors({theme:'mono'})
  assert.equal(seriesLabelColor(chart,t,'East'),t.ink)
})
test('series identity cannot silently change on edits; named conflicts prompt a review',()=>{
  for(const extra of [{text:'West'},{seriesKey:'West End'},{tone:'accent'},{fill:'paper'}])
    assert.throws(()=>normalizeSlide(callout(extra)),/seriesKey/)
  const s=callout()
  s.emphasis=[{target:'part.2',text:'East',role:'accent'}]
  assert.throws(()=>normalizeSlide(s),/seriesKey/)
  assert.ok(codes(callout({text:'West',seriesKey:undefined,tone:'accent'})).includes('series-color'))
  assert.ok(!codes(callout()).includes('series-color'))
})
test('redundant arrow endpoints are an advisory, not an automatic rewrite',()=>{
  const slide=(word,source='a photo of a dog')=>({...base,kind:'spread',parts:[head,
    label(source,[400,280,410,75]),{type:'line',rect:[810,310,914,310],arrow:true},label(word,[940,280,230,70])]})
  const s=slide('Dog')
  const f=critique(deck(s)).findings.find(f=>f.code==='answer-echo')
  assert.ok(f&&f.priority==='P3'&&!f.auto)
  assert.equal(s.parts.length,4)
  assert.ok(codes(slide('猫','“一只猫的照片”')).includes('answer-echo'))
  assert.ok(!codes(slide('ms','Latency in ms')).includes('answer-echo'))
  for(const n of [slide('Dog','a photo of a hotdog'),slide('cat'),slide('dog food'),slide('12','a value of 12')])
    assert.ok(!codes(n).includes('answer-echo'))
})
test('screen-only helpfulness slogans are checked even in captions, legends, table cells and chart labels',async()=>{
  const bad=[{body:'Lower is better · log scale'},{parts:[{type:'legend',text:'Accuracy (HIGHER IS BETTER)'}]},
    {parts:[{type:'image',labels:[{text:'越小越好'}]}]},{parts:[{type:'zoom',caption:'Smaller-is-better'}]},
    {chart:{title:'误差越低越好。'}},{rows:[['Score','Higher\nis better']]},{cite:'Fewer are better.'},
    {body:'The lower, the better.'},{parts:[{type:'sketch',items:[{text:'越快越好！'}]}]}]
  for(const value of bad)assert.ok(layerPass(deck({...base,...value})).findings.some(f=>f.code==='direction'&&f.block),JSON.stringify(value))
  assert.ok(layerPass({pages:[{claim:'Score',evidence:{body:'Higher is better'}}]}).findings[0].block)
  const d=deck({...base,kind:'essay',body:'Lower is better'})
  assert.throws(()=>requireLayers(d),/优劣提示/)
  await assert.rejects(makePptx(d,PptxGenJS,JSZip),/优劣提示/)
})
test('keep comparison conditions, log units, notes, narrow quoted lessons and internal ordering',()=>{
  for(const body of ['Lower is better understood in context.','A lower error rate means fewer retries.','Log scale · events per cycle','改写原句“越高越好”','Replace the phrase “higher is better”.','单位为毫秒。负值表示提前。'])
    assert.doesNotThrow(()=>requireLayers(deck({...base,body,notes:'Lower is better',alt:'Lower is better',parts:[{type:'deltas',lowerBetter:true}]})))
})
