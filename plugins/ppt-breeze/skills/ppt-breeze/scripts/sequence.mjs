// Read the whole talk. These are cues to revisit the manuscript, never a
// style score. Measurements use laid-out objects, not names of page presets.
import {headingPeriod,titleTrial} from './title-case.mjs'
import {units} from './model.mjs'
import {equationSpace} from './equations.mjs'
import {subjectIndex,reuseNotes} from './subjects.mjs'

const trim=t=>String(t||'').normalize('NFC').replace(/\s+/gu,' ').trim()
const heading=t=>trim(String(t||'').replace(/([，。？！、：；）])\s*[\r\n]+\s*(?=[\u3400-\u9fff（《「])/gu,'$1'))
const simple=t=>trim(t).replace(/[\s。！？，、；：,.!?;:"“”《》]/gu,'')
const guide=new Set(['Source','Page number','Kicker'])
const front=new Set(['Title','Subtitle'])
const charts=new Set(['interval','chart'])
const focus=new Set(['picture','table','interval','chart','sketch','equation','lattice','relations'])
const isVisual=v=>focus.has(v.type)&&(v.type!=='lattice'||v.dots.length>1)
const mid=v=>v.y+v.h/2
function shape(nodes,parts=[]){
 const pieces=nodes.filter(n=>!front.has(n.name)&&!['rule','bar','cell'].includes(n.type))
 const main=pieces.filter(isVisual)
 const base=pieces.filter(v=>v.type==='text')
 const connectors=nodes.filter(v=>v.type==='rule'&&v.arrow)
 const slopes=nodes.filter(v=>v.type==='rule'&&Math.abs(v.x2-v.x)>=150&&Math.abs(v.y2-v.y)>=12)
 const drawnArrows=parts.filter(p=>p.type==='sketch').reduce((n,p)=>n+(p.items?.filter(l=>l.kind==='arrow'||(l.kind==='link'&&l.arrow)).length||0),0)
 if(connectors.length+drawnArrows>=2)return '路径图解'
 if(main.length===0&&slopes.length>=2)return '连线对照'
 if(!pieces.length)return nodes.some(n=>['rule','cell','bar'].includes(n.type))?'示意':'短题'
 if(main.length&&main.every(v=>v.type==='equation'))return main.length>1?'多式推导或对照':base.length?'公式与解说':'单式'
 if(main.length===1){
   const m=main[0],other=base.some(v=>v.w>=100&&(v.x+v.w<=m.x+2||m.x+m.w<=v.x+2)&&mid(v)>=m.y-12&&mid(v)<=m.y+m.h+12)
   if(other&&m.w<1000)return m.type==='sketch'?'手绘与侧文':['picture','lattice','relations'].includes(m.type)?'配图与侧文':'图表与侧文'
   if(m.type==='table')return '单表'
   if(charts.has(m.type))return '单图表'
   return '单幅图解'
 }
 if(main.length>=2){
   // Reading a diagram beside its equation is a different task from
   // comparing two peer plots, even if their centers share a baseline.
   const numeric=main.some(v=>v.type==='table'||charts.has(v.type))
   if(main.some(v=>v.type==='equation'))return numeric?'数据与公式':'图示与公式'
   const [a,b]=main.slice().sort((a,b)=>b.w*b.h-a.w*a.h)
   return Math.abs(mid(a)-mid(b))<.4*Math.max(a.h,b.h)?'并列图证':'分层图证'
 }
 if(base.some(v=>['Item','Point','Reading label'].includes(v.name)))return '分行讲解'
 if(base.some(v=>['Expression','Count'].includes(v.name)))return '双栏对读'
 if(nodes.some(n=>['cell','bar'].includes(n.type)||n.name==='Path'))return '示意'
 const lhs=base.filter(v=>v.x+v.w<=665),rhs=base.filter(v=>v.x>=596)
 if(lhs.length&&rhs.length&&lhs.some(a=>rhs.some(b=>Math.abs(mid(a)-mid(b))<Math.max(a.h,b.h)+24)))return '双栏文字'
 return base.length<=1?'整段文字':'分层文字'
}
function summarize(slide,plan,index,imageId){
 if(!plan)return {page:index+1,title:heading(slide.title),view:'未排出'}
 const items=plan.nodes.filter(n=>!guide.has(n.name))
 const text=items.filter(n=>n.type==='text')
 const ink=text.map(n=>simple(n.raw)).filter(Boolean)
 const wording=simple(slide.notes)
 const recite=wording.length>=6&&(wording===ink.join('')||wording===ink.slice(1).join('')||ink.includes(wording))
 const scanned=text.filter(n=>n.name!=='Title')
 const body=scanned.reduce((n,v)=>n+units(v.raw),0)
 const visual=items.filter(isVisual)
 const cramped=scanned.filter(v=>v.fs<19&&v.lines.length>1).length
 const shortTail=scanned.filter(v=>!v.nativeWrap&&v.lines.length>1&&!v.raw.includes('\n')&&(units(v.lines.at(-1))<2.2||/^[A-Za-z]{1,8}[.!?]?$/.test(v.lines.at(-1).trim())&&units(v.lines.at(-2))>16)&&units(v.lines.at(-2))>9)
 const view=slide.kind==='cover'?'封面':shape(items,slide.parts||[])
 const read=items.flatMap(v=>v.type==='text'?[v.raw]:v.type==='legend'?[v.text]:v.type==='relations'?v.vertices.map(x=>x.label):v.type==='lattice'?[JSON.stringify(slide.parts?.[v.partIndex]?.grid||'')]:v.type==='equation'?[JSON.stringify(v.tree)]:v.type==='table'?v.rows.flat():v.chart?.series?v.visibleLabels:v.chart?[v.chart.title,...v.chart.categories,...v.chart.values.map(String)]:v.type==='sketch'?v.layers.filter(r=>r.text).map(r=>r.text):[]).map(trim)
 const trial=titleTrial(slide,text.find(n=>n.name==='Title'),units)
 return {page:index+1,title:heading(slide.title),...(trial?{titleTrial:trial}:{}),view,bodyUnits:Math.round(body),recite,
  cramped,tail:shortTail.map(n=>trim(n.lines.at(-1))),visuals:visual.length,
  small:body<12&&!visual.length&&!items.some(v=>['cell','bar','rule'].includes(v.type)),
  key:JSON.stringify([read,items.filter(v=>v.type==='picture').map(q=>[imageId(q.image),q.crop,q.marks,q.labels?.map(l=>l.text)]),items.filter(v=>v.type==='rule'&&(v.arrow||(v.x!==v.x2&&v.y!==v.y2))).map(v=>[v.x,v.y,v.x2,v.y2,v.arrow]),slide.flow,slide.waffle,slide.matrix,items.filter(v=>v.type==='table').map(v=>[v.emphasisRow,v.emphasis,...(v.rowPair||[])]),slide.parts?.filter(p=>['sketch','relations','legend'].includes(p.type)),slide.chart,slide.emphasis])}
}
// Flag structure, never rewrite the speaker's claim. A real audience
// question, quotation or legend may be the entire purpose of this page.
const generic=/^(?:研究背景|实验结果|研究方法|数据分析|核心发现|关键洞察|总结|overview|key insights?|takeaways?|results?|findings|analysis|method(?:s|ology)?|summary)$/iu
const sticker=/^(?:(?:\p{Emoji_Presentation}|\p{Extended_Pictographic}\uFE0F)(?:\p{Emoji_Modifier}|\uFE0F|\u200D)?\s*){1,5}$/u
const badge=/^(?:overview|key insights?|key takeaways?|highlights?|核心观点|重点提示|关键洞察|本页小结)$/iu
const labelText=t=>trim(t).replace(/[：:。.!！]$/u,'').trim()
function editorialCues(s,p,plan,report){
  if(!plan)return
  const data=['chart','table','metric','compare'].includes(s.kind)||plan.nodes.some(v=>['chart','interval','table'].includes(v.type))
  const text=plan.nodes.filter(v=>v.type==='text'&&!['Source','Page number'].includes(v.name))
  const title=labelText(p.title)
  if(s.kind!=='cover'&&data&&(/[?？]$/u.test(title)||generic.test(title))){
    report(p,p,'title-claim','标题与结果','「'+p.title.slice(0,60)+'」下方已有对照数据。','只读标题时可能漏掉结果。','研究或决策页写清谁和谁相比、结果如何。原题、引语和需要现场作答的练习可以保留。')
  }
  if(headingPeriod(s.title))report(p,p,'heading-stop','英文题名','英文题名以句号收尾。','读起来可能像一段讲稿。','自拟标题试省去句末句号，讲清一个意思。保留缩写、原题和引语。','P3')
  const token=text.find(v=>v.name!=='Title'&&(badge.test(labelText(v.raw))||sticker.test(trim(v.raw))))
  if(token)report(p,p,'ornament','短标签','有独立的「'+trim(token.raw).slice(0,28)+'」。','额外的视觉落点可能争夺注意力。','遮住后仍能理解就删去。保留有用途的导航、图例和被讨论的符号。','P3')
  // Keep punctuation inside a statement: 1.2 and 12, or 1–2 and 12,
  // cannot be treated as the same result. A short name may be a series key.
  const phrase=/\p{L}+\s+\p{L}+/u.test(title)||(title.match(/\p{Script=Han}/gu)||[]).length>=5
  const echo=phrase&&text.find(v=>['Subtitle','Annotation','Body'].includes(v.name)&&labelText(heading(v.raw))===title)
  if(echo)report(p,p,'title-echo','重复文案','有一处说明与页题相同。','同一结论出现两遍，挤占了证据空间。','若没有对读或演示用途，去掉复述，重新安排图文距离。','P3')
  const equations=plan.nodes.filter(v=>v.type==='equation')
  if(!equations.length)return
  const head=text.find(v=>v.name==='Title')
  if(head&&equations.some(v=>v.fs>head.fs*1.15)&&text.some(v=>v.name!=='Title'))
    report(p,p,'equation-scale','公式字号','公式字号明显大于有配文的页题。','可能盖过解释和条件。','先试与邻文接近的字号，分式单独留足高度。如果本页重点就是推导，可保持大式子。','P3')
  for(const v of equations){
    const near=equationSpace(v,text)
    if(!near)continue
    report(p,p,'equation-gap','公式与说明',v.name+' 和相邻说明的'+near.side+'间距估计只有 '+near.gap+' 像素。','公式和说明可能粘连。','复看放映图。拉开公式与说明的距离，行内式对正文基线，分式对数学中轴。','P3')
    break
  }
}
function streak(rows,compare,min,act){
 for(let i=0;i<rows.length;){
   let j=i+1
   while(j<rows.length&&compare(rows[j-1],rows[j]))j++
   if(j-i>=min)act(rows[i],rows[j-1])
   i=j
 }
}
export function sequenceReview(slides,plans){
 const images=new Map()
 const imageId=v=>{if(!images.has(v))images.set(v,images.size);return images.get(v)}
 const pages=slides.map((s,i)=>summarize(s,plans[i],i,imageId)),findings=[]
 const report=(a,b,code,where,observed,impact,fix,priority='P2')=>{
    const section=a.page===b.page?'第 '+a.page+' 页':'第 '+a.page+'–'+b.page+' 页'
    findings.push({page:a.page,end:b.page,priority,code,source:'整稿连读',where,evidence:section+'，'+observed,impact,fix})
 }
 streak(pages,(a,b)=>!!a.key&&a.key===b.key,2,(a,b)=>report(a,b,'repeat-page','信息推进','可见文案与主要素材相同。','连看时可能误以为没有翻页。','对照讲稿和强调位置。若没有演示变化或刻意回扣，合并重复页。'))
 streak(pages,(a,b)=>a.view===b.view&&!['封面','未排出'].includes(a.view),3,(a,b)=>{
   if(findings.some(f=>f.code==='repeat-page'&&f.page===a.page&&f.end===b.page))return
   const label=a.view
   const choice=label==='图表与侧文'?'若有一页是讲步骤，试把动作贴到图上。若展示变化，考虑保持同一轴和位置。':
     ['整段文字','双栏文字','短题','分层文字','分行讲解'].includes(label)?'连读标题，合并对同一问题的回答。讲操作可换成实际例子，保留需要逐步揭示的画面。':
     '核对相邻页是否便于比较或观察变化。读法相同时保留对齐，目标发生变化再换构图。'
   report(a,b,'rhythm','连续构图','连续 '+(b.page-a.page+1)+' 页都用“'+label+'”。','需要分清连续对照和惯性套版。',choice,'P3')
 })
 streak(pages,(a,b)=>a.recite&&b.recite,2,(a,b)=>report(a,b,'recite','讲稿与画面','讲稿与一段或整页可见文字相同。','现场说明可能没有补充信息。','若不是朗读训练或逐字引述，补一个原因、演示动作、停顿或连接下一页的问法。'))
 for(const [k,p] of pages.entries()){
   editorialCues(slides[k],p,plans[k],report)
   if(p.view==='封面'||p.view==='未排出')continue
   if(p.cramped)report(p,p,'small-copy','投影可读性','有 '+p.cramped+' 处多行正文小于 19 设计像素。','投影时可能先失去解释文字。','先缩短长句、放大主要证据或拆页，再考虑减字号。','P3')
   if(p.tail?.length)report(p,p,'orphan','行尾','自动换行留下「'+p.tail[0].slice(0,16)+'」单独一行。','行尾可能过碎。','略调行宽或改短前一句，复看实机。','P3')
   if(k>0&&p.view==='短题'&&p.bodyUnits===0&&!trim(slides[k].notes))
     report(p,p,'empty-page','口头承接','画面只有标题，讲稿为空。','可能漏掉证据或转场。','确认是否有意停顿。若是章节题页，可在讲稿交代为什么转到这里。','P3')
   if(k>0&&k+1<pages.length&&p.bodyUnits>102&&pages[k-1].small&&pages[k+1].small)
     report(p,p,'pace','前后页密度','这页解释集中，紧邻两页文字很少。','可能把连续内容挤在一处。','先判断邻页是否有意停顿，再考虑把条件前移或让结果占下页。不要配无关图片。','P3')
 }
 const subjects=subjectIndex(slides,plans)
 findings.push(...reuseNotes(subjects))
 return {pages:pages.map(({key,small,tail,cramped,...r})=>r),findings,subjects}
}
export function titleList(pages){
 const trials=pages.filter(p=>p.titleTrial)
 if(!trials.length)return []
 const line=s=>s.replaceAll('\n',' / ').replace(/([\\|*_<>$`[\]])/g,'\\$1')
 return ['## 英文标题试读','','新写的英文题名优先试 Title Case。下列候选不改原稿。专名、单位、引文或作者指定的写法优先。确定后同步更新题名强调、原文定位和讲解节拍。','',...trials.map(p=>'- 第 '+p.page+' 页　'+line(p.titleTrial.choice)+(p.titleTrial.checkFit?'　·　请复核断行和字宽':'')),'']
}
export function readingMap(seq){
 const escape=s=>String(s).replace(/([\\|*_<>$`[\]])/g,'\\$1')
 const rows=['# 整稿连读','','先遮住画面，只读页题。能否复述问题、证据和结论？结果页若仍需读图才知道谁高谁低，先改标题。现场练习可保留提问。','','| 页 | 标题 | 主要构图 |','| --- | --- | --- |']
 for(const p of seq.pages)rows.push('| '+p.page+' | '+escape(p.title)+' | '+p.view+' |')
 if(seq.pages.some(p=>p.titleTrial))rows.push('',...titleList(seq.pages))
 if(seq.subjects?.length){
   rows.push('','## 跨页素材','','按内容与作者标记归组。同页多图只算一页。连续追踪、回扣、追问和讲解新关系都可以复用。','')
   for(const x of seq.subjects)rows.push('- '+escape(x.label)+'　·　第 '+x.pages.join('、')+' 页　·　最长连续 '+x.longest+' 页'+(x.revisit?'　·　请判断每次出现是否推动讲解':''))
 }
 if(seq.findings.length)rows.push('','## 需要回看','',...seq.findings.map(f=>'- '+escape(f.evidence)+' '+f.fix))
 else rows.push('','没有发现机械重复的线索。仍要看真实放映图，复述主张，并核对图、条件和数字。')
 return rows.join('\n')+'\n'
}
