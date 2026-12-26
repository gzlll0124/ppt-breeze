import {test} from 'node:test'
import assert from 'node:assert/strict'
import {headingRefs,revisit,revisitText} from '../scripts/recheck.mjs'
import {compareInk} from '../scripts/ink.mjs'

const note=(page,extra={})=>({page,code:'short-paragraph',where:'正文',...extra})
function proof(titles,findings=[],width=1600,height=900){
  const headings=headingRefs({slides:titles.map(title=>({title}))})
  return {version:1,pages:titles.length,headings,findings,package:{slides:titles.length},
    renderCheck:{status:'matched'},renders:headings.map((sha256,i)=>({page:i+1,sha256,width,height}))}
}
test('只比对两版同尺寸、与各自 PPTX 核对过的放映图文件',()=>{
  const titles=['A','B'],old=proof(titles,[note(1)])
  for(const cur of [proof(titles,[],1280,720),proof(titles,[],1600,901)]){
    const state=revisit(old,cur)
    assert.equal(state.paired,false)
    assert.equal(state.rows[0].status,'unverified')
    assert.match(revisitText(state),/尺寸不同/)
  }
  for(const change of [
    r=>delete r.package,r=>r.package.slides=3,r=>r.renderCheck.status='images-only',r=>r.renders.pop(),
    r=>r.renderCheck.pptxSha256='B'.repeat(64),
    r=>delete r.renders[0].height,r=>r.renders[1].width=1200,r=>r.renders[1].page=1,
    r=>r.renders[1].sha256='A'.repeat(64),r=>r.renders[1].sha256=['a'.repeat(64)]]){
    const wrong=structuredClone(old)
    change(wrong)
    assert.equal(revisit(wrong,proof(titles)).rows[0].status,'unverified')
    assert.equal(revisit(old,wrong).paired,false)
  }
  const cur=proof(titles)
  cur.renders[0].sha256='f'.repeat(64)
  const text=revisitText(revisit(old,cur))
  assert.match(text,/文件指纹不同/)
  assert.doesNotMatch(text,/画面已变|问题已解决/)
})
test('跨页意见检查每一张图和前后邻页，整段平移仍能对应',()=>{
  const row=note(2,{end:5,code:'rhythm',where:'连续构图'})
  const old=proof(['A','B','C','D','E','F'],[row])
  const cur=proof(['F','A','B','C','D','E','G','H'])
  assert.equal(revisit(old,cur).rows[0].status,'unchanged')
  cur.renders[4].sha256='e'.repeat(64)
  const state=revisit(old,cur)
  assert.deepEqual(state.neighbors,[2,3,4,5,6,7])
  assert.equal(state.rows[0].status,'compare')
  assert.match(revisitText(state),/原第 2–5 页 → 第 3–6 页/)
  cur.findings=[{...row,page:3,end:4}]
  assert.equal(revisit(old,cur).rows[0].status,'compare')
  cur.findings[0].end=6
  assert.equal(revisit(old,cur).rows[0].status,'repeat')
  assert.match(revisitText(revisit(old,cur)),/同类提醒仍在.*文件指纹不同/)
})
test('区间内插页、换序、改名或重名时交给人工核对',()=>{
  const old=proof(['A','B','C'],[note(1,{end:3})])
  for(const titles of [['A','B','X','C'],['A','C','B'],['A','b','C'],['A','C'],['A','B','C','B']]){
    const state=revisit(old,proof(titles))
    assert.equal(state.rows[0].status,'manual')
    assert.equal(state.rows[0].page,null)
    assert.match(revisitText(state),/原第 1–3 页/)
  }
  const repeated=proof(['A','B','B'],[note(2),note('整稿')])
  assert.deepEqual(revisit(repeated,proof(['A','B'])).rows.map(r=>r.status),['manual','manual'])
})
test('翻页提醒覆盖两页或三页，未知的页码表述不推断',()=>{
  const frame=n=>({dark:n?0:1,saturated:0,brightness:n,rgb:[n,n,n]})
  for(const values of [[255,0],[255,0,0],[255,0,255],[255,255,0]]){
    const hits=compareInk(values.map(frame)).candidates
    assert.equal(hits.length,1)
    const titles=values.map((_,i)=>String(i))
    const old=proof(titles,hits),cur=proof(titles)
    const anchor=hits[0].page
    cur.renders[anchor===1?1:anchor-2].sha256='e'.repeat(64)
    assert.equal(revisit(old,cur).rows[0].status,'compare')
    for(const where of ['翻页 1 → 3','翻页 1 → 2 → 3 → 4','说明 1 → 2']){
      old.findings=[{...hits[0],where}]
      assert.equal(revisit(old,cur).rows[0].status,'manual')
    }
  }
})
test('无效页码区间和非规范标题指纹不能用于复查',()=>{
  const cur=proof(['A','B','C'])
  for(const end of [-1,0,1,2.2,4,Number.MAX_SAFE_INTEGER,Infinity,'3',null])
    assert.throws(()=>revisit(proof(['A','B','C'],[note(2,{end})]),cur),/上一轮/)
  const old=proof(['A'])
  old.headings[0]='A'.repeat(64)
  assert.throws(()=>revisit(old,cur),/上一轮/)
})
test('页题只按空白归一，不在复查结果里带出旧稿或人工批注原文',()=>{
  const old=proof(['Private\nHeading'],[note(1,{code:'human',id:'F8',where:'Quoted text',evidence:'Private detail'})])
  const next=proof(['  Private  Heading '])
  const state=revisit(old,next)
  assert.equal(state.rows[0].status,'unchanged')
  assert.match(revisitText(state),/F8/)
  assert.doesNotMatch(JSON.stringify(state)+revisitText(state),/Private|Quoted text|[a-f\d]{64}/)
})
