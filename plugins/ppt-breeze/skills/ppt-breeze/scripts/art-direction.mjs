// Observations are author judgments. No aesthetic score and no inference
// of meaning from keyword similarity, bounding-box area or subject names.
import {checkFigure,figureTask,shown} from './figure-evidence.mjs'
const designCodes=new Set(['optical-balance','rhythm','orphan','pace','small-copy','type-scale','gutter','label','emphasis-density','reuse','route','placement','ornament','equation-gap','equation-scale'])
export function trackFor(f){
  if(['zoom-gain','answer-echo','series-color','comparison-focus','figure-caption','cover-scale'].includes(f.code))return 'art'
  if(f.track==='art'||f.track==='logic')return f.track
  return designCodes.has(f.code)?'art':'logic'
}
const ok=(v,m)=>{if(!v)throw Error('方向稿 · '+m)}
const clean=t=>String(t||'').normalize('NFC').replace(/\s+/gu,'').trim()
function sentence(t,name){
  ok(typeof t==='string'&&t.trim()&&t.length<=500&&!/[\u0000-\u001f]/u.test(t),name+' 须为不超过 500 字的单行文字')
  return t.trim()
}
function only(v,keys){
  ok(v&&typeof v==='object'&&!Array.isArray(v),'请提供对象')
  for(const k of Object.keys(v))ok(keys.includes(k),'未知字段 '+k)
}
function page(n,d){
  ok(Number.isInteger(n)&&n>=1&&n<=d.slides.length,'请提供现有页码')
  return n
}
// A short visible number must match the whole token, including sign and unit.
// Keep prose matching forgiving about line breaks and split runs.
function located(text,phrase){
  const key=clean(phrase)
  let offset=0
  while(offset<text.length){
    const i=text.indexOf(key,offset)
    if(i<0)break
    const start=text.slice(0,i),end=text.slice(i+key.length)
    const left=/^\d/.test(key)&&/(?:[\d.+±−-]|\d,)$/.test(start)
    const right=/\d$/.test(key)&&/^(?:[\d%％]|[.,]\d)/.test(end)
    if(!left&&!right)return true
    offset=i+1
  }
  return false
}
function visible(plan){
  // Deliberately exclude speaker notes, source text, alt text and data
  // that might only exist in a workbook. Check a phrase within one element.
  return plan.nodes.flatMap(v=>{
    if(['Page number','Source'].includes(v.name))return []
    if(v.type==='text')return [v.raw]
    if(v.type==='table')return v.rows.flat()
    if(v.type==='sketch')return v.layers.flatMap(a=>a.text?[a.text]:[])
    if(v.type==='relations')return v.vertices.map(q=>q.label)
    if(v.type==='picture')return (v.labels||[]).map(q=>q.text).filter(Boolean)
    if(v.type==='legend')return [v.text]
    return []
  }).map(clean)
}
export function reviewBrief(spec,d,plans){
  if(spec===undefined)return {items:[]}
  only(spec,['version','direction','trials','figures','closing'])
  ok(spec.version===1,'使用 version 1')
  const brief={version:1,direction:sentence(spec.direction,'direction'),trials:[]},items=[]
  const trials=spec.trials??[]
  ok(Array.isArray(trials)&&trials.length<=120,'trials 应为试排数组')
  for(const t of trials){
    only(t,['page','chosen','alternative','why','test'])
    const v={page:page(t.page,d)}
    for(const k of ['chosen','alternative','why'])v[k]=sentence(t[k],k)
    if(t.test!==undefined)v.test=sentence(t.test,'test')
    ok(clean(v.chosen)!==clean(v.alternative),'两种构图不能相同')
    brief.trials.push(v)
  }
  if(spec.figures!==undefined){
    ok(Array.isArray(spec.figures)&&spec.figures.length<=240,'figures 应为最多 240 条的数组')
    brief.figures=spec.figures.map(f=>{
      only(f,['page','task','of','anchors','by'])
      const v={page:page(f.page,d),task:f.task}
      ok(typeof v.task==='string'&&Object.hasOwn(figureTask,v.task),'图证 task 选 trend、compare、relation、path、appearance 或 detail')
      if(f.of!==undefined){
        ok(typeof f.of==='string'&&/^[\p{L}][\p{L}\p{N}_.-]{0,47}$/u.test(f.of),'of 需要本页图表或插图的 id')
        v.of=f.of
      }
      ok(Array.isArray(f.anchors)&&f.anchors.length>=(['detail','appearance'].includes(v.task)?1:2)&&f.anchors.length<=12,'列出图中要找的 anchors，最多 12 项。detail 和 appearance 至少 1 项，其他任务至少 2 项')
      v.anchors=f.anchors.map(t=>sentence(t,'anchors'))
      ok(v.task!=='trend'||v.anchors.length===2,'trend 按顺序填变化量和指标两项')
      const names=v.anchors.map(shown)
      ok(v.task==='path'?!names.some((s,i)=>s===names[i-1]):new Set(names).size===names.length,'请核对图中重复的定位项')
      if(f.by!==undefined){
        ok(v.task==='trend','by 只用于 trend 分组表格')
        v.by=sentence(f.by,'by')
        ok(!names.includes(shown(v.by)),'分组列与变化量、指标应分开')
      }
      const p=plans[v.page-1]
      if(p){
        const finding=checkFigure(v,p.nodes)
        if(finding)items.push(finding)
      }
      return v
    })
  }
  if(spec.closing!=null){
    const c=spec.closing
    only(c,['page','kind','question','evidence','asked','varied','measure'])
    const v={page:page(c.page,d),kind:c.kind,question:sentence(c.question,'question')}
    ok(['compare','decision','exercise','return'].includes(c.kind),'结尾类型为 compare、decision、exercise 或 return')
    ok(Array.isArray(c.evidence)&&c.evidence.length>0&&c.evidence.length<=12,'给出 1 至 12 段能在画面上找到的证据文字')
    v.evidence=c.evidence.map(x=>sentence(x,'evidence'))
    ok(new Set(v.evidence.map(clean)).size===v.evidence.length,'重复的证据定位')
    const warn=(code,evidence,impact,fix)=>items.push({code,track:'logic',source:'收尾核对',priority:'P1',page:v.page,where:'提问与证据',evidence,impact,fix})
    if(v.kind==='compare'){
      for(const k of ['asked','varied','measure'])v[k]=sentence(c[k],k)
      if(clean(v.asked)!==clean(v.varied))
        warn('closing-axis','独立复述的提问变量为「'+v.asked+'」，图证变化的是「'+v.varied+'」。','听众可能在回答另一道题。','先排除同义表述。若所问不同，把题目移到有相应证据的一页，或换成能回答本题的实验。')
    }else ok(!['asked','varied','measure'].some(k=>k in c),'只有比较页才填变量与指标')
    const p=plans[v.page-1]
    if(p){
      const lines=visible(p)
      const equations=new Set(p.nodes.filter(n=>n.type==='equation').map(n=>clean(d.slides[v.page-1].parts[n.partIndex].expr)))
      const missing=[v.question,...v.evidence,...(v.measure?[v.measure]:[])].filter(x=>!equations.has(clean(x))&&!lines.some(t=>located(t,x)))
      if(missing.length)warn('closing-anchor','未在独立可见文本中定位「'+missing.join('」「')+'」。','备注、图片描述或源表可能替代了屏幕证据。','对照真实放映画面。检查文字、单位及对应关系。若在图像或图表内部，人工核实后记录。')
    }
    brief.closing=v
  }
  return {brief,items}
}
export function splitReview(report){
  const hits={logic:[],art:[]}
  for(const f of report.findings){
    f.track=trackFor(f)
    hits[f.track].push(f.id)
  }
  report.tracks=hits
  return report
}
export function briefText(brief){
  if(!brief)return []
  const lines=['## 画面先让人看到什么','',brief.direction,'']
  for(const t of brief.trials)lines.push('**第 '+t.page+' 页**　'+t.chosen,'',...(t.test?['共同验收问题　'+t.test,'']:[]),'另一个方案　'+t.alternative,'','选择依据　'+t.why,'')
  if(brief.figures?.length){
    lines.push('## 遮住题目和解说再读图','')
    for(const f of brief.figures)lines.push('- 第 '+f.page+' 页'+(f.of?' · '+f.of:'')+'　'+figureTask[f.task]+'　'+f.anchors.join(f.task==='path'?' — ':'、')+(f.by?'，按「'+f.by+'」分组':''))
    lines.push('','程序只核对指定图表中的标签、列或连线。请对照原始资料和放映画面，另查趋势方向、最优点和图片细节是否支持结论。','')
  }
  const c=brief.closing
  if(c){
    lines.push('## 收尾能否当场回答','','第 '+c.page+' 页　'+c.question,'')
    if(c.kind==='compare')lines.push('提问关注「'+c.asked+'」，图证改变「'+c.varied+'」，读数为「'+c.measure+'」。','')
    lines.push('屏幕证据　'+c.evidence.join('　·　'),'','变量由审阅者分别填写。脚本只能提示声明差异和核对短语位置，不能代替看图或推断因果。','')
  }
  return lines
}
