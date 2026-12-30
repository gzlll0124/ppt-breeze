/* Named, authored comparisons. Arithmetic uses the displayed endpoints, not a
   range guessed from a slide's prose. Keep source and wording checks separate. */
import {isRateUnit,seriesNumber,seriesPoint} from './series.mjs'
const assert=(v,m)=>{if(!v)throw Error(m)}
const ref=/^(?:cell\.[0-7]\.[0-5]|point\.(?:[0-3]\.)?[0-9]|part\.\d{1,3})$/
const percentUnit=v=>['个百分点','pp','percentage point','percentage points'].includes(v)
// A separate, read-only index for the editorial pass. Two numbers in the
// same paragraph are not a pair. Keep direction, signs and complete units.
const quantity=String.raw`([+-]?\d+(?:\.\d+)?)(?:\s*(%|‰|[A-Za-zμµ]{1,8}(?:\/[A-Za-z]{1,3})?|个百分点|毫秒|分钟|小时|秒|天|次|人|件|元|倍))?`
const scalar=new RegExp('^'+quantity+'$','u')
const transition=String.raw`(?:→|->|⇒|(?:升|增|降|减|提高|提升|下降|降低|增长)?[至到]|\b[Tt][Oo]\b)`
const interval=new RegExp(String.raw`(?<![\w%+±<>≤≥/.-]|\d,)`+quantity+'\\s*'+transition+'\\s*'+quantity+
  String.raw`(?![\w%‰⁰-⁹²³]|[.,]\d|\s*[±/^]|·[A-Za-zμµ])`,'gu')
const cleanReading=t=>String(t??'').replace(/％/g,'%').replace(/−/g,'-').trim()
const decimalKey=v=>v.includes('.')?v.replace(/0+$/u,'').replace(/\.$/u,''):v
export function pairedReadings(s,copy){
  const out=[]
  function add(field,a,b,left='',right='',context={}){
    if(left!==right||!left&&(!a.includes('.')||!b.includes('.')))return
    const x=decimalKey(a),y=decimalKey(b)
    if(x===y)return
    out.push({field,key:x+'→'+y,unit:left,...context})
  }
  for(const [field,content] of copy){
    for(const clause of cleanReading(content).split(/[。！？；;]|(?<=[.!?])\s+/u)){
      for(const [text,a,left,b,right] of clause.matchAll(interval)){
        if(!left&&right&&/^(?:in|on|to|for|from|under|after|before|by|at|with|and|or|of|as|than|while|is|was)$/iu.test(right))continue
        add(field,a,b,left||right,right,{clause:clause.replace(text,''),text})
      }
    }
  }
  const rows=Array.isArray(s.rows)?s.rows:[]
  const columnUnit=j=>cleanReading(rows[0]?.[j]).match(/[（(]([^（）()]+)[）)]$/u)?.[1]?.trim()||''
  const group=(i,j,k,declared='',end=i)=>{
    const a=cleanReading(rows[i]?.[j]).match(scalar),b=cleanReading(rows[end]?.[k]).match(scalar)
    if(!a||!b)return
    const u=a[2]||columnUnit(j)||declared,v=b[2]||columnUnit(k)||declared
    if([a[2],b[2],columnUnit(j),columnUnit(k),declared].some(t=>t&&t!==u))return
    const vertical=i!==end
    const labels=vertical?[rows[i][0],rows[end][0]]:[rows[0]?.[j],rows[0]?.[k]]
    add('rows.'+i+'.'+j+' / rows.'+end+'.'+k,a[1],b[1],u,v,
      {row:i,vertical,labels,text:a[0]+' → '+b[0]})
  }
  for(const [i,row] of rows.entries())if(i&&Array.isArray(row)){
    for(let j=0;j+1<row.length;j++)group(i,j,j+1)
  }
  // Transposed recap tables must also match the two original labels.
  if(rows.length===3&&Array.isArray(rows[0]))for(let j=1;j<rows[0].length;j++)group(1,j,j,'',2)
  // Non-adjacent or reordered columns need an explicit binding.
  for(const q of Array.isArray(s.comparisons)?s.comparisons:[]){
    const a=/^cell\.(\d+)\.(\d+)$/u.exec(q?.from),b=/^cell\.(\d+)\.(\d+)$/u.exec(q?.to)
    if(a&&b&&a[1]===b[1]&&+a[1]>0&&typeof q.unit==='string')group(+a[1],+a[2],+b[2],percentUnit(q.unit)?'%':q.unit)
  }
  // Only two visibly labelled points of a named series. Never connect the
  // last value of one series to the first value of another.
  const chart=s.chart
  if(Array.isArray(chart?.series))chart.series.forEach((series,i)=>{
    if(!Array.isArray(series?.labelsAt)||series.labelsAt.length!==2)return
    const [j,k]=series.labelsAt.slice().sort((a,b)=>a-b)
    const endpoints=[series.values?.[j],series.values?.[k]]
    if(!endpoints.every(Number.isFinite))return
    const unit=chart.unit??'',d=chart.digits
    const [a,b]=endpoints.map(v=>Number.isInteger(d)&&d>=0&&d<=4?seriesNumber(v,d):String(v))
    add('chart.series.'+i,a,b,unit,unit,{series:series.name,text:a+unit+' → '+b+unit})
  })
  return out
}
// Never accept just the numerator, even for unsupported notation (e.g. m/s²).
const continuesUnit=tail=>/^[%％‰/／∕⁄·⋅^⁰¹²³⁴-⁹⁺⁻]/u.test(tail)
function checkUnitLabel(text,suffix,checkSimple){
  const label=isRateUnit(text)?text:text?.match(/[（(]([^（）()]+)[）)]\s*$/u)?.[1].trim().replace('％','%')
  if(!label)return
  // A slash or exponent alone need not indicate a unit (Train/Test, R²).
  const compound=/^[A-Za-zμµ%]{1,3}\s*[/／∕⁄·⋅]/u.test(label)||
    label.startsWith(suffix)&&continuesUnit(label.slice(suffix.length).trimStart())
  const simple=isRateUnit(suffix)?/^[A-Za-zμµ%]{1,3}$/.test(label):
    checkSimple&&/^[a-zA-Zμµ\u4e00-\u9fa5%]{1,8}$/u.test(label)
  if(compound||simple)assert(label===suffix,'表头或图题和比较项的单位不一致，请先统一单位')
}
export function normalizeComparisons(value){
  assert(Array.isArray(value)&&value.length<=12,'每页最多核对 12 组比较')
  return value.map(input=>{
    const {from,to,target,change,unit,digits=1,prefix='',anchor=false,metric}=input||{}
    assert(metric===undefined||metric==='ratio'||metric==='relative','比较指标仅支持 ratio 倍数或 relative 相对变化，普通差值请省略 metric')
    assert([from,to].every(v=>typeof v==='string'&&ref.test(v))&&from!==to,'请指定两处不同的表格、图表或标注数据')
    assert(['title','body','take','detail'].includes(target),'请选择核对标题、正文、判断或解说')
    assert(['up','down','equal'].includes(change),'比较方向应为 up、down 或 equal')
    assert(typeof unit==='string'&&(/^(?:[a-zA-Z\u4e00-\u9fa5]{1,8}|[μµ]s)$/.test(unit)||isRateUnit(unit)||percentUnit(unit)),'请注明比较项的单位。原始数据为百分数时填“个百分点”')
    assert(Number.isInteger(digits)&&digits>=0&&digits<=4,'比较结果保留 0 至 4 位小数')
    assert(typeof prefix==='string'&&prefix.length<=40&&!/[\r\n]/.test(prefix),'检查比较结果前的提示词')
    assert(typeof anchor==='boolean','请用布尔值指定是否核对参考带')
    return {from,to,target,change,unit,digits,prefix,anchor,...(metric?{metric}:{})}
  })
}
function operand(s,reference,unit,metric){
  const [kind,a,b]=reference.split('.')
  const suffix=percentUnit(unit)?'%':unit
  if(kind==='point'){
    checkUnitLabel(s.chart?.title,suffix,false)
    if(s.chart?.series){
      assert(s.chart.unit===suffix,'比较项单位与图表不符')
      return seriesPoint(s.chart,reference)
    }
    assert(b===undefined,'单系列图表请用 point.类别序号 引用读数')
    const v=s.chart?.values?.[a]
    assert(Number.isFinite(v),'所比较的图表数据点已移除')
    assert(s.chart.unit===suffix||(!s.chart.unit&&suffix!=='%'),'比较项单位与图表不符')
    const fixed=s.chart.type==='xy'||(s.chart.type==='interval'&&!s.chart.errors)
    return fixed?v.toFixed(s.chart.digits):seriesNumber(v,s.chart.digits)
  }
  const text=kind==='cell'?s.rows?.[a]?.[b]:s.parts?.[a]?.text
  assert(typeof text==='string','所比较的表格或标注已移除')
  let val=text.replace(/[−–]/g,'-').replace(/％/g,'%')
    .replace(/\d{1,3}(?:,\d{3})+(?:\.\d+)?/g,x=>x.replaceAll(',',''))
  if(metric)val=val.replace(/([+-])\s+(?=\d)/g,'$1')
  // Match the entire suffix. A suffix test alone mistakes 万元 for 元.
  const parts=[...val.matchAll(/(?<![\d.,])([+-]?\d+(?:\.\d+)?)(?![\d.]|\s*,\d)\s*(%|[A-Za-zμµ\u4e00-\u9fa5]+(?:\/[A-Za-z]+)?)?/gu)]
  const part=parts[0]
  const bare=kind==='cell'&&suffix!=='%'&&part&&!part[2]
  assert(parts.length===1&&(part[2]===suffix||bare),'每一处比较项只放一个带有准确单位的数值，请先统一单位')
  const rest=val.slice(part.index+part[0].length).trimStart()
  assert((!bare||val.trim()===part[1])&&!continuesUnit(rest),'比较项单位不完整，请先统一单位')
  if(metric){
    const before=val.slice(0,part.index).trimEnd()
    assert(!/[+\-±<>≤≥]$/.test(before),'比较项只能使用单一数值，不能用区间或界限')
  }
  if(kind==='cell')checkUnitLabel(s.rows[0][b],suffix,bare||metric)
  return part[1]
}
// Only append an interval when the source label contains no other endpoints.
// Never prepend a new interval to an obsolete one.
export function bandStatus(c){
  if(c?.type!=='interval'||!c.band||!c.bandLabel)return 'missing'
  const t=c.bandLabel.replace(/％/g,'%').replace(/−/g,'-')
  const tolerance=t.match(/±\s*(\d+(?:\.\d+)?)\s*(个百分点|%)/u)
  if(c.unit==='%'&&tolerance&&tolerance[2]==='个百分点'&&Math.abs((c.band[1]-c.band[0])/2-Number(tolerance[1]))>1e-8)return 'conflict'
  const range=/([+-]?\d+(?:\.\d+)?)\s*([%A-Za-zμµ\u4e00-\u9fa5/]{0,7}?)\s*(?:至|到|~|～|–|—|-|\.\.)\s*([+-]?\d+(?:\.\d+)?)\s*([%A-Za-zμµ/]*)/gu
  const matches=[...t.matchAll(range)]
  if(matches.length){
    const valid=matches.every(m=>Number(m[1])===c.band[0]&&Number(m[3])===c.band[1]&&
      (!m[2]||m[2]===c.unit)&&(!m[4]||m[4]===c.unit)&&!continuesUnit(t.slice(m.index+m[0].length).trimStart()))
    return valid?'ok':'conflict'
  }
  const rest=t.replace(/±\s*\d+(?:\.\d+)?/gu,'')
  return /\d/.test(rest)?'unclear':'absent'
}
const fold=t=>String(t||'').replace(/\s+/g,'')
// Parse only the digits shown on the slide. Scaling both endpoints to the
// same integer unit lets us round once, including exact decimal ties.
function scaledPair(a,b){
  assert([a,b].every(t=>/^[+-]?\d+(?:\.\d+)?$/.test(t)&&Number.isFinite(Number(t))),'请提供有限的十进制数值')
  const dp=Math.max(...[a,b].map(t=>t.split('.')[1]?.length||0))
  const [base,end]=[a,b].map(t=>{
    const [whole,fraction='']=t.split('.')
    return BigInt(whole+fraction.padEnd(dp,'0'))
  })
  return {base,end,denominator:10n**BigInt(dp)}
}
function decimals(n,digits){
  const text=String(n).padStart(digits+1,'0')
  return digits?text.slice(0,-digits)+'.'+text.slice(-digits):text
}
// Work from the decimal strings, not binary subtraction. The comparison
// and its adjacent difference plot must agree even at a rounding boundary.
export function difference(a,b,digits){
  const {base,end,denominator}=scaledPair(a,b)
  const magnitude=base>end?base-end:end-base
  const rounded=(magnitude*10n**BigInt(digits)+denominator/2n)/denominator
  assert(!magnitude||rounded>0n,'非零差值会显示为零，请增加小数位或换用更小的单位')
  const sign=end>base?1:end<base?-1:0
  const text=decimals(rounded,digits)
  return {sign,text,value:sign*Number(text)}
}
function measure(q,a,b){
  assert(q.metric==='ratio'||q.metric==='relative','未知比较指标')
  const {base,end}=scaledPair(a,b)
  assert(base>0n&&end>=0n,'计算倍数或相对变化时，起点必须为正数，终点不能为负数')
  const direction=base===end?'equal':end>base?'up':'down'
  assert(q.change===direction,'两端为 '+a+' 和 '+b+'，请核对增减方向')
  const ratio=q.metric==='ratio',scale=10n**BigInt(q.digits)
  const numerator=ratio?end:(base>end?base-end:end-base)*100n
  const rounded=(numerator*scale+base/2n)/base
  const falseZero=numerator>0n&&rounded===0n
  const falseEquality=ratio&&base!==end&&rounded===scale
  const falseTotalLoss=!ratio&&base>end&&end>0n&&rounded===100n*scale
  assert(!falseZero&&!falseEquality&&!falseTotalLoss,'四舍五入会掩盖实际变化，请增加小数位')
  return decimals(rounded,q.digits)+(ratio?'倍':'%')
}
// Validate the absolute multiplier. Relative increases ("N times more")
// have a different reading. Preserve word boundaries in the original string.
function englishMultiplier(line,q,wanted){
  const matches=String(line||'').matchAll(/(\d+(?:\.\d+)?)(?:\s+times\b|\s*×)/ig)
  for(const m of matches){
    if(m[1]!==wanted)continue
    const lead=line.slice(0,m.index).trimEnd(),tail=line.slice(m.index+m[0].length).trimStart()
    if(!fold(lead).endsWith(fold(q.prefix))||/[+\-−–—±\d.,/<>≤≥≠]$/.test(lead)||continuesUnit(tail)||/^(?:[\d×]|[.,]\d)/.test(tail))continue
    const verb=lead.replace(/\s+(?:about|approximately|roughly|nearly)$/i,'')
    assert(!/\b(?:by|gained|lost|added|increased|decreased|reduced|grew|rose|fell)$/i.test(verb)&&
      !/^(?:more|less|higher|lower|longer|shorter|better|worse|faster|slower|larger|smaller|greater|fewer)\b/i.test(tail),
      '英文倍数请用 times as … as、times the … 或明确的 × 比值，避免把增量和总量混读')
    const direction=/\b(?:increased|grew|rose|climbed) to$/i.test(verb)?'up':
      /\b(?:decreased|reduced|fell|dropped|shrank) to$/i.test(verb)?'down':null
    assert(!direction||direction===q.change,'英文方向与倍数不符')
    return true
  }
  return false
}
// English word boundaries carry meaning: 'by 48% after tuning' is a change,
// 'to 48%' is a level. Do not collapse the sentence into a single word.
function englishChange(lead,tail,change){
  const qualifier=/(?:\b(?:approximately|about|roughly|nearly|almost|around|approx\.?)|[~≈])\s*$/i
  const before=lead.replace(qualifier,'').trimEnd()
  const baseline=/^of\s+(?:(?:the|its|their|our)\s+)?(?:baseline|(?:original|previous|initial|starting)\s+(?:value|level|rate|time|amount|baseline|latency|score))\b/i
  assert(!/\b(?:to|from|reached|reaches|at)$/i.test(before)&&(!baseline.test(tail)||/\bby$/i.test(before)),'请区分变化幅度与终值，英文变化量可以用 by')
  const verb=before.replace(/\b(?:by|of)$/i,'').trimEnd().replace(qualifier,'').trimEnd()
  // "Improved" may mean a reduction in latency, error rate or loss.
  const left=/\b(?:increas(?:e[ds]?|ing)|grew|grow(?:s|th)?|ris(?:e[sn]?|ing)|rose|climb(?:s|ed)?|gain(?:ed|s)?|higher|up|doubled)$/i.test(verb)?'up':
    /\b(?:decreas(?:e[ds]?|ing)|reduc(?:e[ds]?|tion)|fell|falls?|fallen|declin(?:e[ds]?|ing)|drop(?:ped|s)?|cut(?:s)?|shrank|lost|shorter|lower|down)$/i.test(verb)?'down':null
  const right=/^(?:higher|more|larger|longer|increase|gain|rise|growth)\b/i.test(tail)?'up':
    /^(?:lower|less|smaller|shorter|decrease|reduction|drop|decline|fall)\b/i.test(tail)?'down':null
  assert((!left||left===change)&&(!right||right===change),'英文比较的增减方向与数据不符')
}
function checkMeasureText(s,q,a,b){
  const value=measure(q,a,b),original=String(s[q.target]||'').replace(/％/g,'%'),prefix=fold(q.prefix)
  if(q.metric==='ratio'&&englishMultiplier(s[q.target],q,value.slice(0,-1)))return
  for(const m of original.matchAll(/\d+(?:\.\d+)?\s*(?:%|倍)/g)){
    if(fold(m[0])!==value)continue
    const rawLead=original.slice(0,m.index).trimEnd(),rawTail=original.slice(m.index+m[0].length)
    const lead=fold(rawLead),tail=rawTail.trimStart()
    // A numeric prefix must not turn 148% into 48%. 倍数 is a noun and
    // a slash or another unit would change the meaning of the result.
    if(lead.endsWith(prefix)&&!/[+\-−–—－±\d.,/<>≤≥≠]$/.test(lead)&&
      !/^[A-Za-z]/.test(rawTail)&&!continuesUnit(tail)&&!/^(?:[\d倍]|数|率|个百分点|[.,]\d|pp\b|percentage\s+points?\b)/i.test(tail)){
      if(q.metric==='relative')englishChange(rawLead,tail,q.change)
      const before=lead.replace(/(?:大约|约|大概|接近|将近|近|约为|约有|左右)$/u,'')
      const verb=before.replace(/(?:原来|原先|原值|此前|之前|基准值?|基线|对照组?)的?$/u,'').replace(/(?:了|至|到|为)$/u,'')
      const direction=/(?:提高|增加|上升|增长|提升|高出|多出|增幅|涨幅|扩大|延长|增|涨|升|高|多)$/.test(verb)?'up':
        /(?:降低|减少|下降|下跌|降幅|跌幅|缩短|缩小|低于|低|少|降|减|跌)$/.test(verb)?'down':
        /(?:相等|相同|不变|持平)$/.test(verb)?'equal':null
      assert(!direction||direction===q.change,'比较文字的增减方向与数据不符')
      if(q.metric==='ratio')assert(!/(?:增加|提高|增长|提升|减少|下降|降低|高出|多出)了?$/.test(before),'倍数请写成“为原来的”或“增至”，避免混淆总量与增量')
      else assert(!/(?:升|降|增|减|涨|跌|提高|降低|减少|增加)(?:至|到)$/.test(before),'相对变化请说明增减幅度，不能把变化率写成终值')
      return
    }
  }
  assert(false,'从 '+a+' 到 '+b+'，请核对「'+(q.prefix||'')+value+'」')
}
function checkDifference(s,q,x,y){
  const {text:v,sign}=difference(x,y,q.digits)
  assert(q.change===(sign>0?'up':sign<0?'down':'equal'),'两端为 '+x+' 和 '+y+'，请重看增减方向和小数位')
  const original=String(s[q.target]||''),prefix=fold(q.prefix)
  // Compare literal units, keeping pp distinct from ppm and m from m/s.
  for(const m of original.matchAll(/\d+(?:\.\d+)?/g)){
    if(m[0]!==v)continue
    const rawLead=original.slice(0,m.index).trimEnd(),lead=fold(rawLead)
    if(!lead.endsWith(prefix)||(!prefix&&/[+\-−±\d.,]$/.test(lead)))continue
    const rest=original.slice(m.index+m[0].length).trimStart().replace(/\s+/g,' ')
    if(!rest.startsWith(q.unit))continue
    const tail=rest.slice(q.unit.length)
    if(continuesUnit(tail.trimStart())||/[A-Za-z]$/.test(q.unit)&&/^[A-Za-zμµ\d]/.test(tail))continue
    englishChange(rawLead,tail.trimStart(),q.change)
    const direction=/(?:提高|增加|上升|多出|增长|高出|高|提升|多|涨|上升了|增加了|提高了|提升了|高了|[+])$/u.test(lead)?'up':
      /(?:降低|减少|下降|少了|低了|低于|低|下降了|减少了|降低了|下跌|跌|[-−])$/u.test(lead)?'down':null
    assert(!direction||direction===q.change,'比较文字的增减方向与数据不符')
    return
  }
  assert(false,'从 '+x+' 到 '+y+'，请核对「'+q.prefix+v+' '+q.unit+'」')
}
export function comparisonProblems(s){
  const out=[]
  for(const [i,q] of (s.comparisons||[]).entries()){
    try{
      const a=operand(s,q.from,q.unit,q.metric),b=operand(s,q.to,q.unit,q.metric)
      const x=Number(a)
      if(q.metric)checkMeasureText(s,q,a,b)
      else checkDifference(s,q,a,b)
      if(q.anchor){
        const c=s.chart
        assert(c?.type==='interval'&&c.band&&q.from.startsWith('point.')&&q.to.startsWith('point.'),'此核对需要一张带参考区间的点图')
        assert(Math.abs((c.band[0]+c.band[1])/2-x)<1e-8,'参考带中心应为对照值 '+x)
        assert([q.from,q.to].every(k=>c.highlights.includes(+k.slice(6))),'请同时标出所比较的两组数据')
      }
    }catch(e){out.push('第 '+(i+1)+' 组比较，'+e.message)}
  }
  if(bandStatus(s.chart)==='conflict')
    out.push('参考带的文字区间、波动幅度或单位与图中边界不一致，请对照来源核实。')
  return out
}
