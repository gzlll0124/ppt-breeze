// Inspect authored copy, not notes, alt text, URLs or XML. A phrase matcher
// can flag a suspect sentence. It cannot decide whether a claim is true.
import {comparisonProblems} from './comparisons.mjs'
const arr=v=>Array.isArray(v)?v:[]
export function visible(s){
  const out=[]
  const add=(field,text)=>{if(typeof text==='string'&&text.trim())out.push([field,text])}
  for(const k of ['title','body','take','focus','metric','metricLabel','sideTitle','detail','byline','label'])add(k,s[k])
  for(const key of ['readouts','rows','compare','labels']){
    arr(s[key]).forEach((r,i)=>Array.isArray(r)?r.forEach((v,j)=>add(key+'.'+i+'.'+j,v)):add(key+'.'+i,r))
  }
  for(const [i,p] of arr(s.parts).entries()){
    add('part.'+i,p.text??p.seriesKey);add('caption.'+i,p.caption)
    arr(p.items).forEach((k,j)=>add('drawing.'+i+'.'+j,k.text))
    if(p.type==='image')arr(p.labels).forEach((k,j)=>add('label.'+i+'.'+j,k?.text))
    if(p.type==='relations')arr(p.vertices).forEach((k,j)=>add('vertex.'+i+'.'+j,k?.label))
  }
  function strings(obj,prefix){
    if(typeof obj==='string')return add(prefix,obj)
    if(!obj||typeof obj!=='object')return
    for(const [k,v] of Object.entries(obj))strings(v,prefix+'.'+k)
  }
  if(s.chart)strings(s.chart,'chart')
  if(s.flow)strings(s.flow,'flow')
  return out
}
// Generic reading hints add no scale or comparator. Match the finished
// phrase, not "a lower bound is better understood" or hidden sort flags.
const direction=/(?:\b(?:lower|higher|larger|smaller|bigger|fewer|more|less)(?:[\s‐‑–-]+(?:is|are)[\s‐‑–-]+|,\s*the\s+)better\b|越[高低大小多少快慢]\s*越好|愈[高低大小多少快慢]\s*愈好)(?=\s*(?:$|[.·,，。:：;；!！?？|/()\[\]\u3000（）【】“”"'‘’「」\-–—↑↓]))/iu
const directionFix='删去泛泛的优劣提示，保留指标、单位、刻度和参照组。方向难懂时直接说数值变化意味着什么。'
const causal=/无法(?:单独|直接|严格)?归因|不能(?:单独|直接|严格)?归因|(?:两者|二者|两组)条件不同.{0,14}(?:无法|不能|不可)|(?:cannot|can['’]t) (?:be )?(?:solely |directly )?attribut(?:e|ed)\b/i
const defense=/仅适用于本例|按公式计算|图中(?:已|把|将|为简化).{0,30}并入|波动(?:幅度)?为作者报告的近似值|差(?:距|异)在作者报告的波动范围内|仅供参考|不代表(?:实际|真实|所有)|适用范围仅限|for illustrative purposes only|only applies to this example/i
const explain=/这里的.{0,20}仅表示|(?:不能|不应|不可)据此|尚不能证明|仍需(?:验证|更多|追加)|还需要追加|此处(?:省略|假定)|为(?:方便|简化)(?:读图|作图|起见)|图中(?:省略|没有画|未画出)|(?:for simplicity|cannot be interpreted as|does not imply|not statistically significant)\b/i
const hedge=/(?:可能|一般|通常|大约|约|基本|大致|或许|似乎|估计|接近)(?:会|为|是|在)?\s*(?:可能|通常|大约|约|基本|大致|或许|似乎|估计|接近)(?!计)|\b(?:may|might|roughly|about|typically) (?:roughly|possibly|about|approximately)\b/i
const range=/(\d+(?:\.\d+)?)\s*(?:→|->|至|增到|增至|到|降到|降至|\bto\b)\s*(\d+(?:\.\d+)?)/i
const spread=/(?:各组|全部|全组|所有|[一二三四五六七八九\d]+组|最大|全距).{0,9}(?:极差|差距|差值|跨度)|(?:极差|最大差距)|(?:overall |maximum )?(?:spread|range) across/i
function slideOf(doc){
  // A story may still contain image slots. Text review needs no image bytes.
  if(Array.isArray(doc?.slides)&&doc.slides.length)return doc.slides
  if(Array.isArray(doc?.pages)&&doc.pages.length)return doc.pages.map(p=>({...p.evidence,title:p.claim,body:p.context||p.evidence?.body,cite:p.source?.label||p.evidence?.cite}))
  throw Error('请提供有 pages 的故事稿或有 slides 的工作稿')
}
export function layerPass(doc){
  const slides=slideOf(doc),findings=[]
  for(const [i,s] of slides.entries()){
    const report=(code,field,text,fix,block=false)=>findings.push({page:i+1,code,field,text:text.trim().slice(0,115),fix,block})
    for(const [field,copy] of visible(s)){
      if(direction.test(copy)){
        const quoted=copy.replace(/“[^”\n]+”|「[^」\n]+」|‘[^’\n]+’|"[^"\n]+"/gu,'')
        const lesson=!direction.test(quoted)&&/(?:原话|反例|措辞|替换|改写|原句|\b(?:wording|phrase|rewrite|replace)\b)/iu.test(quoted)
        report(lesson?'quotation':'direction',field,copy,lesson?'核对引文是否确为讲解对象。':directionFix,!lesson)
      }
      for(const sentence of copy.split(/[\n。！？；;]|(?<=[.!?])\s+/u).filter(v=>v.trim())){
        // A lesson can quote the exact wording it teaches people to replace.
        // Keep comparison and footer checks independent of this narrow exception.
        const quotes=/“[^”\n]+”|「[^」\n]+」|‘[^’\n]+’|"[^"\n]+"/gu
        const outside=sentence.replace(quotes,'')
        if(defense.test(sentence)&&!defense.test(outside)&&!causal.test(sentence)&&/(?:原话|引文|病句|反例|措辞|这句|表述|这段话|替换|改写|逐字|原句)/u.test(outside)){
          report('quotation',field,sentence,'核对是否在辨析原话。引文本身是教学材料时保留，作者自己的限定放入备注。')
          continue
        }
        if(causal.test(sentence))
          report('anchor',field,sentence,'先换同条件数据，或改写成证据能支持的比较。把控制变量差异写入备注。',true)
        else if(defense.test(sentence))
          report('defense',field,sentence,'把推导、口径和例外移入本页备注，正文改成能直接讲的结论。',true)
        else if(explain.test(sentence))
          report('boundary',field,sentence,'核对这是研究发现还是技术说明。说明移入备注，必要条件用短标签表达。')
        else if(hedge.test(sentence))
          report('hedge',field,sentence,'不确定性通常只需一个词。核对数字后保留最准确的表达。')
      }
    }
    if(s.cite){
      if(direction.test(s.cite))report('direction','cite',s.cite,directionFix,true)
      if(/[\r\n]/.test(s.cite))report('footer','cite',s.cite,'页脚限一行，保留出处和必要的短口径。其余移入讲稿。',true)
      else if(causal.test(s.cite)||defense.test(s.cite)||explain.test(s.cite))
        report('footer','cite',s.cite,'页脚保留出处，把解释和限制写进备注。',true)
    }
    const m=String(s.title||'').match(range)
    const hero=[s.metric,s.metricLabel,s.focus,s.sideTitle,...arr(s.emphasis).filter(e=>e?.role==='number').map(e=>e.text)].filter(Boolean).join(' ')
    if(m&&spread.test(hero))report('scope','title / metric',m[0]+' · '+hero,'标题比较两端，主数字却是全组范围。请计算同一对数据，或重写标题。',true)
    if(m&&s.chart?.type==='interval'&&arr(s.chart.highlights).length===2){
      const ticks=s.chart.highlights.map(n=>String(s.chart.categories[n]??'').trim().match(/(?:^|[=:：\s])(\d+(?:\.\d+)?)$/)?.[1])
      if(ticks.every(Boolean)&&!ticks.map(Number).includes(Number(m[1]))&&!ticks.map(Number).includes(Number(m[2])))continue
      if(ticks.every(Boolean)&&ticks.some(v=>![+m[1],+m[2]].includes(+v)))
        report('scope','chart.highlights',m[0]+' · '+ticks.join(' / '),'核对横轴类别与标题的起终点，确认是否比较同一组设置。')
    }
  }
  return {pages:slides.length,findings}
}
export function issuesFor(report,block=true){
  return report.findings.filter(f=>f.block===block).map(f=>'第 '+f.page+' 页，'+f.field+'「'+f.text+'」'+f.fix)
}
export function requireLayers(d){
  const result=layerPass(d)
  const errors=issuesFor(result)
  for(const [i,s] of d.slides.entries())for(const e of comparisonProblems(s))errors.push('第 '+(i+1)+' 页，'+e)
  if(errors.length)throw Error(errors.join('\n'))
  return result
}
