import test from 'node:test'
import assert from 'node:assert/strict'
import {balanceReview} from '../scripts/balance.mjs'
import {plans} from '../scripts/layout.mjs'

const spread={kind:'spread'}
const photo=(x,y,w,h)=>({type:'picture',x,y,w,h})
const label=(x,y,w,raw)=>({type:'text',name:'Annotation',raw,x,y:y-16,w,h:32})
const review=nodes=>balanceReview(spread,{nodes})
const grid=(ys=[187,253,343,433])=>ys.flatMap((y,i)=>[
  label(58,y,220,['样本','甲组','乙组','丙组'][i]),
  label(290,y,110,i?String(7*i):'数量'),
  label(431,y,134,i?String(8*i):'价格')
])
const below=[576,625].flatMap(y=>[label(57,y,535,'左侧补充'),label(670,y,545,'右侧补充')])
const mirror=nodes=>nodes.map(v=>({...v,x:1280-v.x-v.w}))

test('比较连续三行数据和独立图，保留逐行对应，既不改稿也不计入图下解说',()=>{
  const nodes=[...grid(),photo(622,188,591,370),...below].reverse()
  const previous=structuredClone(nodes)
  const r=review(nodes)
  assert.match(r.evidence,/左表中心比右图中心高约 63 像素/)
  assert.match(r.fix,/逐行对齐/)
  assert.doesNotMatch(Object.values(r).join(''),/[：:；;]/)
  assert.equal(r.auto,undefined)
  assert.deepEqual(nodes,previous)
  assert.deepEqual(r,review(nodes.filter(v=>!below.includes(v))))
  assert.match(review(mirror(nodes)).evidence,/左图中心比右表中心低约 63 像素/)
})
test('轴标题移到表头同一高度后，计入图题并保留有意义的小幅不对称',()=>{
  const nodes=[...grid([193,270,355,440]),label(660,193,512,'单位成本'),photo(622,222,591,281),...below]
  assert.equal(review(nodes),null)
  assert.equal(review(mirror(nodes)),null)
  assert.equal(review([...grid(),photo(622,143,591,370)]),null)
})
test('采用实际排版的表格和图形尺寸，不照搬预留区域',()=>{
  const media={w:8,h:4,src:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAgAAAAECAIAAAA8r+mnAAAAIElEQVR4nGP4r8IAQgdASGBnnMDOOPaMr+wZXxmoJwEAfTQraZ+v37MAAAAASUVORK5CYII='}
  const s={...spread,title:'样本比较',rows:[['样本','数量'],['甲','1'],['乙','2'],['丙','3']],parts:[
    {type:'title',rect:[54,25,1172,82]},
    {type:'table',rect:[60,140,505,400]},
    {type:'image',media,alt:'比较三组样本',rect:[620,170,600,440]}
  ]}
  const {pages:[page]}=plans({slides:[s]})
  assert.equal(page.nodes.find(v=>v.type==='table').h,340)
  assert.equal(page.nodes.find(v=>v.type==='picture').h,300)
  assert.match(balanceReview(s,page).evidence,/高约 50 像素/)
  s.parts[2].rect[1]-=50
  assert.equal(balanceReview(s,plans({slides:[s]}).pages[0]),null)
})
test('只提醒可比较的大图，跳过封面、配文、上下叠放、大小图与多图拼版',()=>{
  const a=photo(50,150,540,300),b=photo(660,205,540,300)
  assert.match(review([a,b]).evidence,/高约 55 像素/)
  assert.equal(balanceReview({kind:'cover'},{nodes:[a,b]}),null)
  assert.equal(review([a,...below,label(620,260,540,'一段解说')]),null)
  assert.equal(review([a,photo(660,150,540,410)]),null)
  assert.equal(review([a,photo(660,40,540,410)]),null)
  assert.equal(review([a,photo(660,390,540,300)]),null)
  assert.equal(review([a,photo(920,235,270,180)]),null)
  assert.equal(review([a,b,photo(150,400,330,175)]),null)
  assert.equal(review([a,...grid().map(v=>({...v,x:v.x+624,raw:'解释'}))]),null)
})
