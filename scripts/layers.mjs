// Inspect authored copy, not notes, alt text, URLs or XML. A phrase matcher
// can flag a suspect sentence. It cannot decide whether a claim is true.
import {captionWords} from './sketch-type.mjs'
import {comparisonProblems,pairedReadings} from './comparisons.mjs'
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
    arr(p.items).forEach((k,j)=>add('drawing.'+i+'.'+j,captionWords(k)))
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
// Read titles together before polishing individual sentences. Scope words
// are clues to revisit an argument, never permission to drop null findings,
// change effect sizes or resolve an open question with outside information.
const minor=/\b(?:slightly|modestly) (?:outperform\w*|exceed\w*|better|worse|higher|lower|faster|slower|improv\w*|reduc\w*|increas\w*|decreas\w*|more|less)\b|\b(?:improv\w*|increas\w*|decreas\w*|rose|fell|changed) (?:only )?(?:slightly|modestly)\b|(?:仅|只)?(?:略微?|稍微?|小幅|轻微|微弱)(?:优于|超过|好于|领先|劣于|高于|低于|提升|提高|改善|增长|下降|降低)/iu
const unresolved=/\b(?:remains?|is|are|still|leaves?) (?:largely |poorly )?(?:uncertain|unknown|unresolved|undetermined|unconstrained|unconfirmed|unclear)\b|\b(?:uncertain|unknown|unresolved|undetermined|unconstrained|unconfirmed|unclear)$|(?:尚未|仍未|依然未|还未|未能|仍待|尚待)(?:充分|完全|准确)?(?:确定|锁定|测定|解决|明确|证实|验证)|(?:仍然|仍|尚|依然)不(?:清楚|明确|确定)/iu
const oneReading=/\b(?:one|a single|1)\s+\p{L}{3,}\b|(?:一|1)\s*(?:次|个|项|组|条|例|台|枚|种)|单次/iu
const followUp=/\b(?:a |the )?(?:subsequent|later|follow[- ]up) (?:stud(?:y|ies)|publications?|papers?|observations?|measurements?|experiments?)\b|(?:后续|随后|后来的|跟进)(?:的)?(?:研究|论文|观测|实验|测量)/iu
const headingOf=s=>String(s.title||'').normalize('NFC').replace(/“[^”]*”|「[^」]*」|‘[^’]*’|"[^"]*"/gu,' ').replace(/\s+/gu,' ').trim().replace(/[。.!！]$/u,'')
function sameIssue(a,b){
  const labels=t=>t.replace(/^A\s/u,'').match(/\b(?![asi]\b)(?:[a-zA-Z]\d*|\d+)\b/gu)||[]
  const l=labels(a),r=labels(b)
  if(l.length&&r.length&&!l.some(id=>r.includes(id)))return false
  const terms=t=>[...t.toLowerCase().replace(unresolved,' ').matchAll(/[a-z][a-z0-9-]{3,}|(?=(\p{Script=Han}{2}))/gu)]
    .map(m=>m[1]||m[0]).filter(w=>!/^(?:remain\w*|known|only|still|leaves?|result\w*|question\w*|problem\w*|value\w*|issue\w*|这些|这一|结果|问题|参数|测量|实验|研究)$/u.test(w))
  const right=new Set(terms(b))
  return terms(a).some(w=>right.has(w))
}
function stanceHints(slides){
  const hints=[]
  const add=(i,code,field,text,impact,fix)=>hints.push({page:i+1,code,field,text:text.slice(0,115),impact,fix,block:false,priority:'P3'})
  const titles=slides.map(headingOf),open=titles.map(t=>unresolved.test(t)&&!/[?？]$/u.test(t))
  const recurring=open.map((yes,i)=>yes&&i>0&&(open[i-1]||oneReading.test(titles[i-1])&&oneReading.test(titles[i]))&&
    sameIssue(titles[i-1],titles[i]))
  for(const [i,s] of slides.entries()){
    const t=titles[i]
    const end=s.kind==='closing'||i+1===slides.length&&!slides.some(p=>p.kind==='closing')
    if(!/[?？]$/u.test(t)&&minor.test(t)&&!/\d\s*(?:%|％|倍|个?百分点|\b(?:points?|percent|fold)\b)/iu.test(t))
      add(i,'title-stance','title',t,'形容幅度的词可能取代了可核对的比较。','有同条件数据时试写出对象和实际差异。措辞准确体现效应大小时保留，不夸大结果。')
    else if(open[i]&&(i===0||end)&&!recurring[i])
      add(i,'title-stance','title',t,'未定参数可能占据了主结论的位置。','对照开场的问题。若未决本身就是发现，保留。若只是次要限制，优先讲本次研究能回答的事，不补写未提供的结果。')
    if(recurring[i]&&!recurring[i-1])
      add(i,'open-sequence','title',titles[i-1]+' → '+t,open[i-1]?'相邻页的标题都停留在尚未确定的结果。':'同一项单次读数和它的局限可能各占了一页。','检查对象和新增证据。若只是重复同一限制，合并为一处，收尾回应核心问题。不同未决问题或逐步验证可分别保留。')
    // A neighbouring table number is not a numerical claim about a later paper.
    const source=[s.title,s.body,s.take,s.detail,...arr(s.parts).filter(p=>p.type==='text').map(p=>p.text)]
      .flatMap(v=>String(v||'').split(/[。！？;；]|(?<=[.!?])\s+/u)).find(v=>followUp.test(v)&&/\d/u.test(v)&&
      !/\b(?:will|would|could|future|propos\w*|planned|needs?|should)\b|建议|有待|计划|未来|预期|预计|拟在|拟用/iu.test(v))
    if(source&&!/(?<!\d)(?:19|20)\d{2}(?!\d)/u.test(s.cite||''))
      add(i,'follow-up-source','source',source,'后续读数可能被误当作原文结果。','先核对是否属于原文。外部跟进研究须获准，并单列出处与年份。已在配套来源表中列明即可。')
  }
  return hints
}
// A repeated pair can lose its subject when an author shortens a recap.
// Use only visible, named comparisons, never notes, an image's alt text or
// an unprinted data point. No subject is inferred from a gain or a lone value.
const scopeHeading=/^(?:models?|model (?:size|family)|cohorts?|(?:sub)?groups?|conditions?|filters?|subsets?|samples?|segments?|populations?|regions?|devices?|configurations?|settings?|datasets?|methods?|模型(?:规模)?|组别|分组|条件|筛选(?:条件)?|子集|样本|人群|地区|设备|配置|实验组|数据集|方法)$/iu
const namedObject=/(?<![\w-])(?:[A-Z][A-Za-z0-9_.-]*[ ‑-]+\d+(?:\.\d+)?\s*[BMT]|(?:[Mm]odel|[Gg]roup|[Cc]ohort|[Cc]ondition|[Ff]ilter)\s+[A-Z]\d*)(?![\w-])|(?:模型|组别|条件)\s*(?:[A-Z]\d*|[甲乙丙丁一二三四五六七八九])/gu
const scopeKey=v=>String(v??'').normalize('NFKC').toLowerCase().replace(/\s+/gu,' ').trim()
  .replace(/([a-z])[ ‐‑–-]+(?:at )?\(?(\d+(?:\.\d+)?)\s*([bmt])\)?(?!\w)/gu,'$1 $2$3')
function mentions(text,key){
  for(let i=text.indexOf(key);i!==-1;i=text.indexOf(key,i+1)){
    if(/^\w/u.test(key)&&/\w/u.test(text[i-1]||''))continue
    if(/\w$/u.test(key)&&/\w/u.test(text[i+key.length]||''))continue
    return true
  }
  return false
}
function conditions(s,item){
  if(item.vertical)return []
  const [field,i,k]=item.field.split('.')
  const tags=[]
  function add(axis,name){
    const label=String(name??'').trim()
    if(!/\p{L}/u.test(label))return
    if(/^(?:model|模型)/u.test(axis)||/^(?:model |模型)|\d\s*[BMT]$/iu.test(label))axis='model'
    tags.push({axis:axis+'|'+item.unit,name:label,key:scopeKey(label)})
  }
  if(field==='rows'&&+i){
    const row=s.rows[i]
    for(const [j,head] of arr(s.rows[0]).entries()){
      const axis=scopeKey(head)
      if(scopeHeading.test(axis))add(axis,row[j])
    }
  }
  if((field==='compare'||field==='readouts')&&+k>0)add(field,s[field][i][0])
  if(item.series)add('series',item.series)
  if(!tags.length){
    const clause=item.clause??(item.row?String(s.rows[i][0]):'')
    const names=[...new Set(clause.match(namedObject))]
    if(names.length===1)add('named',names[0])
  }
  return tags
}
function conditionHints(slides,copies){
  const hints=[],prior=new Map(),alternatives=new Map()
  for(const [i,s] of slides.entries()){
    const readings=pairedReadings(s,copies[i])
    if(!readings.length)continue
    const shown=scopeKey([...copies[i].map(([,t])=>t),s.cite].join('\n'))
    const reported=new Set()
    for(const r of readings){
      const sources=prior.get(r.key)
      if(!sources||reported.has(r.key))continue
      // Only a bare pair of decimal readings may also be shown as %.
      // That case is a prompt to verify the unit, never a conversion.
      const matches=new Map()
      for(const p of sources.values()){
        if(p.unit!==r.unit&&!(p.unit===''&&r.unit==='%'||p.unit==='%'&&r.unit===''))continue
        if(r.vertical&&!r.labels.every((label,j)=>label&&scopeKey(label)===scopeKey(p.labels?.[j])))continue
        if(!matches.has(p.id)||p.unit===r.unit)matches.set(p.id,p)
      }
      if(matches.size!==1)continue
      const [p]=matches.values()
      const missing=p.tags.filter(t=>alternatives.get(t.axis).size>1&&!mentions(shown,t.key))
      if(!missing.length)continue
      const linked=r.unit&&p.unit===r.unit&&(p.row||p.series)
      hints.push({page:i+1,field:r.field,code:'condition-scope',priority:linked?'P2':'P3',block:false,
        text:r.text.slice(0,45)+' · 第 '+p.page+' 页「'+missing.map(t=>t.name).join('、').slice(0,60)+'」',
        impact:'前文比较了不同对象或条件，读者可能把一组读数当成通用结果。',
        fix:'回查原始材料，核实两端、单位和适用条件。若是同一组读数，在正文、表头或图注保留必要的对象或筛选条件。不同组分开说明，推导可留在备注。'})
      reported.add(r.key)
    }
    for(const r of readings){
      const tags=conditions(s,r)
      if(!tags.length)continue
      for(const t of tags){
        if(!alternatives.has(t.axis))alternatives.set(t.axis,new Set())
        alternatives.get(t.axis).add(t.key)
      }
      if(!prior.has(r.key))prior.set(r.key,new Map())
      const sources=prior.get(r.key),id=JSON.stringify(tags.map(t=>t.key)),key=r.unit+id
      if(!sources.has(key)||r.row||r.series)sources.set(key,{...r,id,tags,page:i+1})
    }
  }
  return hints
}
function slideOf(doc){
  // A story may still contain image slots. Text review needs no image bytes.
  if(Array.isArray(doc?.slides)&&doc.slides.length)return doc.slides
  if(Array.isArray(doc?.pages)&&doc.pages.length)return doc.pages.map(p=>({...p.evidence,kind:p.kind||p.evidence?.kind,title:p.claim,body:p.context||p.evidence?.body,label:p.show||p.evidence?.label,cite:p.source?.label||p.evidence?.cite}))
  throw Error('请提供有 pages 的故事稿或有 slides 的工作稿')
}
export function layerPass(doc){
  const slides=slideOf(doc),findings=[],copies=slides.map(visible)
  for(const [i,s] of slides.entries()){
    const report=(code,field,text,fix,block=false)=>findings.push({page:i+1,code,field,text:text.trim().slice(0,115),fix,block})
    for(const [field,copy] of copies[i]){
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
          report('quotation',field,sentence,'核对是否在辨析原话。引文本身是教学材料时保留，补充解释可放入备注。')
          continue
        }
        if(causal.test(sentence))
          report('anchor',field,sentence,'先换同条件数据，或改写成证据能支持的比较。影响判断的差异贴近读数，控制变量的细节可写入备注。',true)
        else if(defense.test(sentence))
          report('defense',field,sentence,'正文说清结论，保留影响判断的组别、筛选条件和反例。把推导和次要说明移入本页备注。',true)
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
        report('footer','cite',s.cite,'页脚保留出处。影响判断的条件贴近读数，补充解释写进备注。',true)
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
  findings.push(...stanceHints(slides),...conditionHints(slides,copies))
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
