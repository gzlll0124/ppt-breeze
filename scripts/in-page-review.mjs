// These checks surface relative differences for the reader. None can
// rewrite the author's text, change a colour or move a shape.
import {labelCollision} from './routes.mjs'
import {mathFrame} from './equation-office.mjs'
import {emphasisTargets} from './emphasis.mjs'
import {whitePaperReview} from './ink.mjs'
import {startsWithUnit,units} from './model.mjs'

const column=(a,b)=>Math.min(a.x+a.w,b.x+b.w)-Math.max(a.x,b.x)
const row=(a,b)=>Math.min(a.y+a.h,b.y+b.h)-Math.max(a.y,b.y)
const sameRow=(a,b)=>row(a,b)>=Math.min(a.h,b.h)*.65
const sides=(a,b)=>sameRow(a,b)&&column(a,b)<=0
const isPair=(arr,test)=>arr.some((a,i)=>arr.slice(i+1).some(b=>test(a,b)))
const words=n=>n.type==='text'&&['Body','Annotation','Subtitle','Finding','Interpretation','Metric explanation','Evidence','Reading note','Description'].includes(n.name)
function hasFraction(t){
  if(!t||typeof t!=='object')return false
  return t.kind==='fraction'||Object.values(t).some(hasFraction)
}
function inlineMismatch(eq,labels){
  // Compare text size, not the reserved rectangle or height of a fraction.
  for(const e of eq){
    if(hasFraction(e.tree))continue
    const box=mathFrame(e)
    for(const l of labels){
      if(l.lines?.length!==1||e.fs<=l.fs*1.52||!sides(box,l)||-column(box,l)>l.fs*3)continue
      if(Math.abs((box.y+box.h/2)-(l.y+l.h/2))>l.fs*.48)continue
      return [e.fs,l.fs].map(v=>+(v*.75).toFixed(1))
    }
  }
}
const precise=/(?:^|[^\d.])(?:0|[1-9]\d*)\.\d{4,}(?![\d.eE])/u
const reason=/(?:±|⁺|₋|\+\s*\d+(?:\.\d+)?\s*\/?\s*[−-]\s*\d+(?:\.\d+)?|\b(?:s\.?d\.?|s\.?e\.?|ci|uncertaint(?:y|ies)|resolution|(?:measurement|reported|instrument|decimal|numerical) precision|precision (?:of|is|to|reflects)|significant (?:digits|figures)|error bars?|standard deviations?|confidence interval|rounding|quoted digits|as reported)\b|误差范围|误差棒|不确定度|有效数字|(?:测量|读数|仪器|报告|显示|数值|原表)精度|精确到|置信|分辨率|保留.{0,8}位)/iu
function needsPrecision(s,labels){
  if(!s.rows||s.rows.length<3)return false
  const ctx=[s.title,s.body,s.notes,s.cite,s.take,s.detail,...labels.map(x=>x.raw)].filter(Boolean).join(' ')
  if(reason.test(ctx))return false
  const [heads,...rows]=s.rows
  if(heads.some(h=>reason.test(h)))return false
  return heads.some((h,j)=>j>0&&!/\b(?:version|date|identifier|id|doi|time stamp|build|code)\b|编号|日期|版本/iu.test(h)&&
    rows.filter(r=>precise.test(r[j])).length>=2&&!rows.some(r=>reason.test(r[j])))
}
const star=/(?:^|[^\p{L}\p{N}])[Rr]\s*_?\s*★(?!★)|(?:^|[^★])★\s*(?:[=≈×÷/]|[²³])/u
const recipe=/(?:[Λλ]\d+\s*\/\s*\d+(?!\d)|(?:^|[^A-Za-z0-9Α-Ωα-ω_])[A-Za-zΑ-Ωα-ω]\s*[_^]\s*(?:\{[^}\n]{1,20}\}|[\d+-]+)\s*(?:[≈=]|$)|\d(?:\.\d+)?\s*\+\s*\d+(?:\.\d+)?\s*\/\s*[-−]\s*\d+(?:\.\d+)?\s*(?:d\b|(?:m|µ|μ|n)?s\b|%|天|秒|$))/u
function manualMath(s,t){
  const bits=[s.title,s.body,s.take,s.detail,...t.filter(n=>n.type==='text'&&!['Source','Page number','Kicker'].includes(n.name)).map(x=>x.raw),...(s.rows?.flat()||[])].filter(Boolean)
  return bits.some(v=>recipe.test(v)||star.test(v)&&/[=≈δΛε]|[Rr]\s*[_★]|行星|半径/iu.test(v))
}
function unpairedEmphasis(s){
  if(!s.emphasis?.length)return false
  for(const {target,text} of emphasisTargets(s)){
    if(!/^(?:body|take|detail|part\.\d+|readout\.\d+\.1|compare\.\d+\.[23])$/u.test(target))continue
    const marks=s.emphasis.filter(v=>v.target===target)
    if(marks.length!==1||!/\d/u.test(marks[0].text))continue
    const match=text.match(/(?:^|\s|从|由)(?:from\s+)?(\d+(?:\.\d+)?%?)\s*(?:versus|vs\.?|to|→|对比|与|到|至)\s*(\d+(?:\.\d+)?%?)(?![\d%]|\.\d)/iu)
    if(!match)continue
    const [a,b]=match.slice(1)
    if([a,b].every(v=>/^(?:19|20)\d{2}$/u.test(v)))continue
    // A deliberate stand-alone result or a difference gets no warning.
    if(a!==b&&a.endsWith('%')===b.endsWith('%')&&[a,b].includes(marks[0].text.trim()))return true
  }
  return false
}
function isSiblingText(v){
  return words(v)&&['book','classic','text','humanist'].includes(v.role)&&!v.fill&&!v.bold&&
    !/["“「《]/u.test(v.raw)&&v.raw.replace(/\s/gu,'').length>=25
}
function peerDrift(a,b){
  if(a.name!==b.name||a.font===b.font||a.role===b.role||a.align!==b.align)return false
  if(Math.abs(a.fs-b.fs)>Math.min(a.fs,b.fs)*.17)return false
  if(/[一-龥]/u.test(a.raw)!==/[一-龥]/u.test(b.raw))return false
  return sides(a,b)&&Math.abs(a.y-b.y)<Math.max(a.fs,b.fs)||
    Math.abs(a.x-b.x)<.65*Math.min(a.fs,b.fs)&&Math.abs(a.w-b.w)<.18*Math.min(a.w,b.w)&&
    row(a,b)<=0&&-row(a,b)<Math.min(a.fs,b.fs)*2.7
}
function gridDrift(a,b){
  // Avoid calling differently shaped sources a failed alignment.
  if(!sides(a,b)||Math.min(a.w,b.w)<156||Math.min(a.h,b.h)<92||
    Math.min(a.h,b.h)/Math.max(a.h,b.h)<.76||Math.abs(a.w*b.h/(a.h*b.w)-1)>.07)return false
  const gap=Math.abs(a.h-b.h),offset=Math.abs(a.y-b.y)
  return gap>.12*Math.max(a.h,b.h)||offset>.11*Math.min(a.h,b.h)&&Math.abs(a.y+a.h-b.y-b.h)>.11*Math.min(a.h,b.h)
}
// The visible digits can hug an edge even when the box spans the picture.
// Accept a single measurement, never the start of a caption or a series name.
function shortReading(n){
  if(n.type!=='text'||n.name!=='Annotation'||n.fill||n.lines?.length!==1)return
  const raw=n.raw.trim(),m=/^[≈~+−±<>≤≥-]?\s*(?:\d+(?:[.,]\d+)*|\.\d+)\s*([^\d\s]*)$/u.exec(raw)
  if(!m||/^(?:19|20)\d{2}$/u.test(raw))return
  const unit=m[1].replace('％','%')
  if(unit&&!/^(?:×|倍|秒|毫秒|米|厘米|毫米)$/u.test(unit)&&startsWithUnit.exec(unit)?.[0]!==unit)return
  const w=Math.min(n.w,units(raw)*n.fs),room=n.w-w
  return {n,unit,w,x:n.x+(n.align==='center'?room/2:n.align==='right'?room:0)}
}
function figureReadings(nodes,pics){
  if(pics.length<2)return
  const values=nodes.map(shortReading).filter(Boolean)
  if(values.length<2)return
  const numeric=new Set(values.map(v=>v.n)),matches=[]
  for(const p of pics){
    if(p.w<156||p.h<92||p.labels?.length||p.marks?.length)continue
    const bottom=p.y+p.h
    for(const v of values){
      const {n,w,unit}=v,gap=n.y-bottom
      // Very tight labels are already covered by figure-caption.
      if(gap<Math.min(10,n.fs*.31)||gap>Math.min(p.h*.45,n.fs*2.6)||w>p.w*.48||column(v,p)<w*.9)continue
      const end=n.y+n.h+1.5*n.fs
      // A caption stack, repeated table rows, or a guide gives the reader
      // a different anchor. A separate block under another picture needn't.
      if(nodes.some(t=>{
        if(t===n||t===p||['Source','Page number'].includes(t.name))return false
        if(t.type==='rule')return Math.max(t.y,t.y2)>=bottom&&Math.min(t.y,t.y2)<=end&&
          Math.max(t.x,t.x2)>=p.x-n.fs&&Math.min(t.x,t.x2)<=p.x+p.w+n.fs
        if(t.type==='text'&&t.lines?.length===1&&!numeric.has(t)&&
          Math.abs(t.y+t.h/2-n.y-n.h/2)<.3*Math.min(t.h,n.h))return true
        return t.y+t.h>bottom+1&&t.y<end&&column(t,p)>.15*Math.min(t.w,p.w)
      }))continue
      matches.push({p,n,unit,offset:(v.x+w/2-p.x-p.w/2)/p.w})
    }
  }
  return matches.find(a=>Math.abs(a.offset)>.24&&matches.some(b=>
    a.unit===b.unit&&sides(a.p,b.p)&&sameRow(a.n,b.n)&&!gridDrift(a.p,b.p)&&
    -column(a.p,b.p)<.7*Math.min(a.p.w,b.p.w)&&Math.abs(a.p.y+a.p.h-b.p.y-b.p.h)<.1*Math.min(a.p.h,b.p.h)&&
    Math.min(a.p.w,b.p.w)>.72*Math.max(a.p.w,b.p.w)&&Math.min(a.n.fs,b.n.fs)>.8*Math.max(a.n.fs,b.n.fs)))
}
// Ask about colour, never re-rank the author's choices. A greater loss can
// itself be the point. Don't guess the direction of a difference or index.
function metricDirection(label){
  if(/\b(?:change|drop|gain|difference|reduction|improvement|delta|increase|decrease|gap)\b|变化|变动|改善|差值|下降|提升|降低|增幅|Δ/iu.test(label))return 0
  const lower=/(?:\b(?:errors?|latency|rmse|mae|wer)\b|错误率|误差|延迟|↓)/iu.test(label)
  const higher=/(?:\b(?:accuracy|acc|success rate|solve rate|fidelity|recall)\b|准确率|正确率|成功率|保真度|召回率|↑)/iu.test(label)
  if(lower||higher)return lower===higher?0:lower?-1:1
}
function sameScale(cells){
  const parsed=cells.map(x=>/^([+-]?\d+(?:\.\d+)?)\s*(%|ms|s|pp)?$/u.exec(x.trim().replace('％','%').replace('−','-')))
  if(parsed.every(x=>x&&x[2]===parsed[0][2]&&Number.isFinite(+x[1])))return parsed.map(x=>+x[1])
}
function adverseFocus(t,s){
  if(!t?.emphasisRow||t.rowPair||t.emphasis!=null||!t.rows||t.rows.length<3||t.emphasisRow>=t.rows.length)return
  const [head,...rows]=t.rows,k=t.emphasisRow-1,focus=rows[k]
  const name=focus[0]?'「'+focus[0]+'」':'第 '+(k+1)+' 行'
  const baseline=/^(?:standard|baseline|reference|control|before|原始|基准|基线|对照组?|之前)$/iu
  // A row may itself compare two methods under the same named metric.
  // A local metric outranks a more general headline. A changed denominator,
  // unmatched unit or benefit on another axis makes this a judgement call.
  const labels=head.map(v=>v.trim().toLowerCase().split(/\s*[·:：|]\s*/u))
  const rowMetrics=[]
  let paired=false
  for(let j=1;j<labels.length;j++){
    const label=labels[j],scope=label.slice(0,-1).join(' ')
    if(!baseline.test(label.at(-1)))continue
    const peers=labels.map((_,i)=>i).filter(i=>i>0&&i!==j&&labels[i].slice(0,-1).join(' ')===scope)
    if(peers.length!==1||(!scope&&head.length!==3))continue
    const other=peers[0]
    if(metricDirection(labels[other].at(-1))!==undefined)continue
    paired=true
    const dir=metricDirection(scope)??metricDirection(focus[0])??metricDirection(head[0])??
      metricDirection([s.title,s.body,s.take,s.detail].filter(Boolean).join(' '))
    const pair=sameScale([focus[j],focus[other]])
    if(!dir||!pair||(pair[1]-pair[0])*dir>0)return
    if(pair[1]!==pair[0])rowMetrics.push('「'+head[j]+'」为 '+focus[j]+'，「'+head[other]+'」为 '+focus[other])
  }
  if(paired)return rowMetrics.length?'强调行'+name+'中，'+rowMetrics.join('。另有')+'。请复核变化方向。':undefined
  // Compare each explicit metric across rows. With several metrics, never
  // call a trade-off a regression. With no named baseline, only flag an
  // unambiguously worst row, not every method which is short of first place.
  // With multiple candidate controls require agreement across the table.
  const refs=rows.flatMap((r,i)=>baseline.test(r[0].trim())?[i]:[])
  const ref=refs.length===1?refs[0]:-1
  const metrics=[]
  for(let j=1;j<head.length;j++){
    const dir=metricDirection(head[j])
    if(!dir)continue
    const values=sameScale(rows.map(row=>row[j]))
    if(!values)return
    const delta=values.map(x=>(values[k]-x)*dir)
    const peers=ref>=0&&ref!==k?[ref]:rows.map((_,i)=>i).filter(i=>i!==k)
    if(peers.some(i=>delta[i]>0))return
    const other=peers.find(i=>delta[i]<0)
    if(other!==undefined)metrics.push('「'+head[j]+'」为 '+focus[j]+'，'+(rows[other][0]||'第 '+(other+1)+' 行')+'为 '+rows[other][j])
  }
  if(metrics.length)return '强调行'+name+'的'+metrics.join('。另有')+'。'
}

// Compare only what is on the slide. Speaker notes can explain an estimate
// but cannot tell a reader which trials or examples a highlighted rate keeps.
function visibleReadings(nodes){
  return nodes.flatMap(v=>v.type==='table'?(v.rows||[]).flat():v.type==='legend'?[v.text]:
    v.type==='text'&&!['Source','Page number','Kicker'].includes(v.name)?[v.raw]:[]).filter(Boolean)
}
function extraFilter(words){
  const text=words.join(' ')
  if(!/(?:\b(?:extra|further|additional|stricter|tighter|also)\b.{0,38}\b(?:post[- ]?select\w*|filter\w*|discard\w*|reject\w*|exclud\w*|dropp\w*)\b|(?:额外|进一步|再|更严).{0,8}(?:筛选|后选择|剔除|排除|丢弃))/iu.test(text))return false
  if(/\b(?:fewer|retention|acceptance|coverage|yield|sample size|pass rate|surviving|fraction (?:kept|retained)|out of \d+)\b|保留率|接受率|通过率|覆盖率|更少|减少|样本量|仅剩/iu.test(text))return false
  // A reported uncertainty is part of one reading. Avoid treating an
  // optical or signal filter as a change in which observations were kept.
  const values=text.replace(/\s*±\s*\d+(?:\.\d+)?\s*[%％]?/gu,'')
  const distinct=new Set(values.match(/\d+(?:\.\d+)?\s*[%％]|\d+\.\d+/gu)?.map(v=>v.replace(/\s/g,'')))
  const selection=/\b(?:post[- ]?select\w*|trials?|runs?|samples?|cases?|participants?|patients?|examples?|events?|observations?)\b|样本|患者|轮次|试验|实验组|个案|受试者|后选择/iu.test(text)
  if(!selection&&/\b(?:signal|image|low[- ]pass|high[- ]pass|noise|optical|kernel|bandpass)\b|滤光|滤波|卷积/iu.test(text))return false
  return distinct.size>=(selection?2:3)
}
function checkNotation(pages,hits){
  const compact=pages.filter(v=>v.compact),explicit=pages.filter(v=>v.explicit)
  if(!compact.length||!explicit.length)return
  const a=compact[0],b=explicit[0]
  const ids=pages.map(x=>x.page)
  hits.push({code:'uncertainty-style',priority:'P3',track:'logic',source:'版面复看',page:Math.max(a.page,b.page),pages:ids,
    where:'测量不确定度',evidence:'第 '+b.page+' 页有 '+b.explicit+(a.page===b.page?'，同页还有 ':'，第 '+a.page+' 页有 ')+a.compact+'。',
    impact:'读者需要在两种误差写法间切换。',
    fix:'同类读数尽量统一记法。先核对括号对应的末位、单位和误差类型，不把置信区间或标准误直接改成标准差。'})
}

export function inPageReview(d,plans,paper){
  const hits=[],notations=[],rim=whitePaperReview(paper)
  let paperNote
  for(const [i,s] of d.slides.entries()){
    if(!plans[i])continue
    const add=(code,where,evidence,impact,fix,track='art')=>{
      const f={page:i+1,priority:'P3',track,source:'版面复看',code,where,evidence,impact,fix}
      hits.push(f)
      return f
    }
    const nodes=plans[i].nodes,labels=nodes.filter(words),eqs=nodes.filter(n=>n.type==='equation')
    const clash=nodes.filter(n=>n.type==='sketch'&&n.layers).map(n=>labelCollision(n.layers)).find(Boolean)
    if(clash)add('route-label','分支标注','「'+clash+'」的文字范围可能与节点或连接线相交。','听众可能读错分支。','在渲染图上确认这行字指向哪条路。必要时把标注移到线旁留白处。')
    const visible=visibleReadings(nodes),readings=visible.join('\n')
    const compact=readings.match(/(?:^|[^a-zA-Z\d.])(\d+\.\d+\(\d{1,3}\))(?![a-zA-Z\d])/u)?.[1]
    const explicit=readings.match(/\d+\.\d+ *± *\d+\.\d+/u)?.[0]
    if(compact||explicit)notations.push({page:i+1,compact,explicit})
    if(extraFilter(visible))add('selection-basis','额外筛选的代价',
      '同页并列多项读数并提到额外筛选，未找到保留量或覆盖变化。',
      '听众可能以为各组按相同的纳入条件得到。',
      '先比同条件结果，再说明谁被筛掉、还保留多少或方向如何。没有统计就不估算比例。','logic')
    if(manualMath(s,nodes))
      add('math-text','数学记号','正文或表内出现紧连的脚标、上下偏差或黑五星。','下标范围或星号含义容易读错。','核对变量和单位。用正式上下标或原生公式，星号用 ⋆ 或 *。保留真正表示等级或名称的符号。','logic')
    if(needsPrecision(s,labels))
      add('reading-precision','表格读数','同一列有多项保留四位以上小数，未见精度说明。','投影时难判断哪些差别值得比较。','查原表的测量分辨率和不确定度。必要精度照录并讲清用途，不能自行补误差。','logic')
    if(unpairedEmphasis(s))
      add('comparison-weight','正文中成对的数字','同口径形式的两端只有一项加了强调。','读者可能只注意到单边数值。','需要对读时试强调两端或只标差值。主角确实是新结果时可以保留。')
    if(s.kind==='cover'||s.kind==='closing')continue
    const adverse=nodes.filter(v=>v.type==='table').map(v=>adverseFocus(v,s)).find(Boolean)
    if(adverse)add('metric-emphasis','对比的颜色含义',adverse,
      '若同一强调色在前文表示收益，听众可能把较差读数当成推荐。','核对指标方向和整套配色。需要解释损失时可突出变化量或明示代价。若颜色始终跟踪同一对象，可保留。')
    const pair=inlineMismatch(eqs,labels)
    if(pair)add('inline-math-size','公式与同行标签','同行公式和短标签约为 '+pair.join(' 与 ')+' 磅。','公式可能挤掉读数的含义。','在放映图上比较字面高度和基线。独立主公式可保留，同行读数按标签的视觉等级试排。')
    if(isPair(labels.filter(isSiblingText),peerDrift))
      add('peer-type','并列解释','相似位置、字号和长度的两段解释使用不同字体角色。','读者可能误以为两段权重不同。','先看是否同层。同层试用相同正文角色，引用或独立语种可例外。')
    const pics=nodes.filter(n=>n.type==='picture'&&!n.zoom)
    if(isPair(pics,gridDrift))
      add('peer-image','并排图片','同排相近比例的图框高度或起点不同。','等尺度对照可能需要反复对齐视线。','先对齐有效数据区，检查坐标和刻度。原图维度不同或有主次时保留差异，不拉伸。')
    const reading=figureReadings(nodes,pics)
    if(reading)add('figure-readings','并排图下的独立读数',
      '两幅并排图下各有一个短读数。按字宽估算，其中一项的中心相对上图中线偏'+(reading.offset<0?'左':'右')+'约图宽的 '+Math.round(Math.abs(reading.offset)*100)+'%。',
      '数字靠近图边，听众可能看不出它对应哪幅图。','先试把各读数的中心对准各自上方图片的中心，再缩小复看。若读数与行名、说明或图中数据点已有明确对齐关系，可保留原位。')
    if(pics.some(rim)){
      if(!paperNote){
        paperNote=add('figure-paper','图像外沿与纸色','','可能看到白色矩形边界。','比较白纸试排或调整白边。指定纸色可以保留，原始像素和色标不改。')
        paperNote.pages=[]
      }
      paperNote.pages.push(i+1)
    }
  }
  checkNotation(notations,hits)
  if(paperNote)paperNote.evidence='第 '+paperNote.pages.slice(0,8).join('、')+(paperNote.pages.length>8?' 等':'')+' 页有图像四周采样近白，页面底色为 #'+paper+'。'
  return hits
}
