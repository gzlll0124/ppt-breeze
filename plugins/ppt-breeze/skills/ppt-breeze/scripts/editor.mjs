/* The writer supplies a claim and evidence. The compiler controls placement,
   not meaning. It never tries to infer causation or rewrite measured values. */
import {captionWords,nodeWords} from './sketch-type.mjs'
import {normalize,normalizeSlide,clean,units,compactMeasures,startsWithUnit} from './model.mjs'
import {comparisonProblems} from './comparisons.mjs'
import {layoutSlide} from './layout.mjs'
import {colors} from './colors.mjs'
import {visible} from './layers.mjs'
// Only the advisory density check uses these boundaries. Never rewrite prose
// or split decimal numbers, abbreviations, document identifiers or initials.
function sentences(t){
  const out=[]
  for(const s of clean(t).split(/(?<=[。？！!?])\s*|\n+/u).filter(Boolean)){
    let start=0
    for(const m of s.matchAll(/\.\s+(?=[“"‘'(]?[A-Z0-9\u4e00-\u9fff])/gu)){
      const before=s.slice(Math.max(start,m.index-22),m.index)
      if(/(?:^|\s|\()(?:[A-Z]|(?:[A-Za-z]\.)+[A-Za-z]|Mrs?|Ms|Dr|Prof|Sr|Jr|St|vs|etc|cf|vol|No|p{1,2}|Eq[s]?|Fig[s]?|Ref[s]?|Sec|Tab|et al)$/iu.test(before))continue
      out.push(s.slice(start,m.index+1))
      start=m.index+m[0].length
    }
    if(s.length>start)out.push(s.slice(start))
  }
  return out
}
const meaningful=s=>s.replace(/^(?:总的来说，|我们可以看到，|从图中我们可以看出，|在这里我们可以发现，|值得注意的是，|需要指出的是，|接下来我们来看一下)/u,'').trim()
export const numberTokens=t=>String(t||'').match(/(?:±|[<>≤≥≈+-])?\d[\d,]*(?:\.\d+)?(?:%|％|万|亿|倍|GB|MB|K|M|k)?/g)||[]
function copyText(slide){
  return [slide.body,slide.detail,slide.take,...(slide.compare||[]).map(a=>a[2]),...(slide.readouts||[]).map(a=>a[1]),
    ...(slide.parts||[]).filter(p=>p.type==='text'&&units(p.text)>6).map(p=>p.text)].filter(Boolean).join('\n')
}
export function density(slide){return statsFor(copyText(slide))}
function statsFor(text){
  return {characters:text.replace(/\s/g,'').length,units:Math.round(units(text)),longest:Math.round(Math.max(0,...sentences(text).map(units)))}
}
// Questions, emphasis, decimals and spaces can change meaning. Only a
// single optional sentence-ending period is insignificant here.
export const sameStatement=(a,b)=>{
  const key=v=>String(v??'').trim().replace(/(?<![.。!?！？])[。.]$/u,'').trimEnd()
  return Boolean(key(a))&&key(a)===key(b)
}
function tooLong(text,stats,kind){
  const dataPage=['chart','table','metric','figure','flow'].includes(kind)
  if(!/[A-Za-z]{3}/.test(text)||/\p{Script=Han}/u.test(text))return stats.longest>46||stats.units>(dataPage?75:108)
  // Read complete English sentences separately from short axis labels.
  const prose=sentences(text)
  let total=0
  for(const sentence of prose){
    const words=(sentence.match(/[\p{L}\d]+(?:[.,'’–-][\p{L}\d]+)*/gu)||[]).length
    if(words<5)continue
    if(words>21||units(sentence)>64||(prose.length===1&&stats.longest>46&&words>=13))return true
    total+=words
  }
  return total>(dataPage?35:56)
}
export function editorialReview(slides){
  const hints=[]
  for(const [i,s] of slides.entries()){
    const prefix='第 '+(i+1)+' 页，'
    const text=copyText(s)
    if([...(s.image?[s.alt]:[]),...(s.parts||[]).filter(p=>p.type==='image').map(p=>p.alt)].some(alt=>alt&&/填补空白|点缀|纯装饰|占位图|装饰插图|氛围图/.test(alt)))hints.push(prefix+'删掉只为补空的插图，重排证据或保留呼吸空间。')
    if(s.chart?.type==='line'){
      const values=s.chart.categories.map(x=>Number(String(x).match(/-?\d+(?:\.\d+)?(?=[^\d]*$)/)?.[0]))
      if(values.length>2&&values.every(Number.isFinite)&&values.slice(2).some((x,j)=>Math.abs(x-values[j+1]-(values[1]-values[0]))>1e-6))hints.push(prefix+'横轴数值间距不等。等距折线容易误导，考虑使用 xy 数值横轴或分组柱图。')
    }
    if(s.chart?.type==='interval'&&s.chart.band&&!s.chart.bandLabel)hints.push(prefix+'请注明参考带表示的量和基准。')
    if(s.kind==='spread'){
      const heading=s.parts.find(v=>v.type==='title')
      if(s.parts.some(v=>v.type==='text'&&v.size>heading?.size&&/\d/.test(v.text)))hints.push(prefix+'数字大于页标题，请检查信息层级。')
    }
    // Rhythm is evaluated on actual placed nodes by sequenceReview.
    const copy=visible(s).map(([,str])=>str).join('\n')
    if(/仅适用于本例|图中把.+并入|不构成.+建议|限于篇幅/.test([s.body,s.detail,s.take].join(' ')))hints.push(prefix+'若不影响结论，把技术说明或通用限定放到演讲备注。')
    if(tooLong(text,statsFor(text),s.kind))hints.push(prefix+'解释偏长，可将次要说明放进讲稿。')
    if(/^(?:引言|背景介绍|研究背景|研究结果|核心优势|总结|研究意义|概述|相关工作|数据分析|亮点|研究方法|发展趋势)$/.test(s.title))hints.push(prefix+'标题只有主题，可改成这一页能证明的具体发现。')
    if(/赋能|颠覆性|全方位|引领未来|重塑未来|强势来袭|范式跃迁|开启新纪元|值得注意的是|众所周知|我们可以看到/.test(copy))hints.push(prefix+'有套话，换成可以验证的现象。')
    if(s.take&&sameStatement(s.title,s.take))hints.push(prefix+'标题与结论重复。')
  }
  return hints
}
export function condense(raw){
  const s=structuredClone(raw),moved=[]
  // Move full sentences only. Avoid hiding qualifiers or limitations.
  const caveat=/(?:但|然而|不过|仅限|只适用|除外|不能|未必|尚未|并非|前提|样本|假设|估计|条件|对照|区间|误差|不代表|未控制|需要注意|注意到|模拟|示例|不显著|置信|基线|不适用|至少|最多|可能|尚无|相同|限于|低于|高于|依赖|风险|仅当|小于|大于|没有|禁止|不足|无效|无关|不到|缺少|依然|并不|不能|不宜|无法|下降|上升|未达|不含|不可|两倍|一半|only |however|except |without |unless |if |assum|\b(?:not|no|but|under|above|below|less|more|up to|insufficient|limited|lack|out of)\b)/i
  for(const k of ['body','detail']){
    if(!s[k]||s.kind==='ledger'||s.emphasis?.some(v=>v.target===k))continue
    const cap=k==='detail'?37:s.kind==='essay'?70:35
    let used=0
    const paragraphs=[]
    for(const paragraph of clean(s[k]).split(/\n/)){
      const parts=paragraph.match(/[^。？！!?]+[。？！!?]*|[。？！!?]+/gu)||[]
      const keep=[]
      for(const line of parts){
        const edited=meaningful(line)||line.trim()
        if(!edited)continue
        if(!used||caveat.test(edited)||numberTokens(edited).length||used+units(edited)<=cap){
          keep.push((keep.length&&/^\s/.test(line)?' ':'')+edited)
          used+=units(edited)
        }else moved.push(line.trim())
      }
      if(keep.length)paragraphs.push(keep.join(''))
    }
    s[k]=paragraphs.join('\n')
  }
  if(moved.length)s.notes=[s.notes,...moved].filter(Boolean).join('\n')
  return {slide:s,moved}
}
// Numeric fragments must not be satisfied by page numbers, metadata, larger
// numbers or an opposite sign. Whitespace between the value and its unit may vary.
function containsVisible(hay,key){
  const fold=v=>compactMeasures(String(v).normalize('NFC')).replace(/[ \t\u00a0\u202f\u3000]+/g,' ').trim()
  hay=fold(hay);key=fold(key)
  if(!key)return false
  for(let i=hay.indexOf(key);i!==-1;i=hay.indexOf(key,i+1)){
    const left=hay.slice(0,i),right=hay.slice(i+key.length)
    if(/^\d/.test(key)&&/[\d+−\-±<≥≤>≈]$|\d[.,]$/.test(left))continue
    if(/^\.\d/.test(key)&&/\d$/.test(left))continue
    if(/\d$/.test(key)&&(/^(?:\d|[.,]\d|[%％])/.test(right)||startsWithUnit.test(right)||/^ (?:M|K)\b/.test(right)))continue
    if(/\d[A-Za-zμµ°²³/]+$/u.test(key)&&/^[A-Za-zμµ°²³/]/u.test(right))continue
    return true
  }
  return false
}
export function compileStory(input){
  if(!input||!Array.isArray(input.pages)||!input.pages.length)throw Error('请按写作结构提供 pages。')
  const slides=input.pages.map((p,i)=>{
    const x={...p.evidence,kind:p.kind||p.evidence?.kind||'essay',title:p.claim,
      body:p.context||p.evidence?.body||'',cite:p.source?.label||p.evidence?.cite||'',
      link:p.source?.url||p.evidence?.link||'',notes:[p.narration,p.reasoning].filter(Boolean).join('\n')}
    if(!x.title)throw Error('第 '+(i+1)+' 页缺少一句可核对的标题。')
    if(p.show)x.label=p.show
    const s=normalizeSlide(x)
    const mismatches=comparisonProblems(s)
    if(mismatches.length)throw Error('第 '+(i+1)+' 页，'+mismatches[0])
    if(p.keep!=null){
      if(!Array.isArray(p.keep))throw Error('keep 必须为文字数组')
      const drawn=layoutSlide(s,i,colors(input),input.theme||'journal')
      const visible=drawn.nodes.flatMap(v=>v.type==='text'&&!['Source','Page number'].includes(v.name)?v.raw:v.type==='table'?v.rows.flat():v.type==='relations'?v.vertices.map(n=>n.label):v.type==='picture'&&v.labels?v.labels.map(l=>l.text):v.type==='legend'?[v.text]:v.type==='sketch'?v.layers.map(captionWords).filter(Boolean):v.visibleLabels?v.visibleLabels:['chart','interval'].includes(v.type)?[v.chart.title,v.chart.bandLabel||'',...v.chart.categories,...v.chart.values.map(y=>y.toFixed(v.chart.digits)+v.chart.unit)]:[]).join('\n')
      // Match an entire authored equation, never use an isolated exponent or
      // subscript to satisfy a promised measurement elsewhere on the slide.
      const equations=new Set(drawn.nodes.filter(v=>v.type==='equation').map(v=>s.parts[v.partIndex].expr))
      const captions=drawn.nodes.filter(n=>n.type==='sketch').flatMap(n=>n.layers.filter(k=>k.kind==='node').map(captionWords))
      const inCaption=key=>typeof key==='string'&&/[\r\n]/u.test(key)&&captions.some(t=>containsVisible(t,nodeWords(key)))
      for(const key of p.keep)if(!equations.has(key)&&!containsVisible(visible,key)&&!inCaption(key))throw Error('第 '+(i+1)+' 页漏掉关键口径或数据「'+key+'」')
    }
    if((['chart','table','metric'].includes(s.kind)||s.rows||s.chart)&&!(s.cite||s.link))throw Error('第 '+(i+1)+' 页必须给出数字出处或注明模拟算例。')
    return s
  })
  return normalize({version:1,title:input.title,theme:input.theme||'journal',color:input.color,typography:input.typography??(input.theme==='study'?'folio':undefined),palette:input.palette,paper:input.paper,surface:input.surface,faces:input.faces,language:input.language,slides})
}
