/* Named, authored comparisons. Arithmetic uses the displayed endpoints, not a
   range guessed from a slide's prose. Keep source and wording checks separate. */
import {seriesNumber,seriesPoint} from './series.mjs'
const assert=(v,m)=>{if(!v)throw Error(m)}
const ref=/^(?:cell\.[0-7]\.[0-5]|point\.(?:[0-3]\.)?[0-9]|part\.\d{1,3})$/
const percentUnit=v=>['个百分点','pp','percentage point','percentage points'].includes(v)
export function normalizeComparisons(value){
  assert(Array.isArray(value)&&value.length<=12,'每页最多核对 12 组比较')
  return value.map(input=>{
    const {from,to,target,change,unit,digits=1,prefix='',anchor=false,metric}=input||{}
    assert(metric===undefined||metric==='ratio'||metric==='relative','比较指标仅支持 ratio 倍数或 relative 相对变化，普通差值请省略 metric')
    assert([from,to].every(v=>typeof v==='string'&&ref.test(v))&&from!==to,'请指定两处不同的表格、图表或标注数据')
    assert(['title','body','take','detail'].includes(target),'请选择核对标题、正文、判断或解说')
    assert(['up','down','equal'].includes(change),'比较方向应为 up、down 或 equal')
    assert(typeof unit==='string'&&(/^(?:[a-zA-Z\u4e00-\u9fa5]{1,8}|[μµ]s)$/.test(unit)||percentUnit(unit)),'请注明比较项的单位。原始数据为百分数时填“个百分点”')
    assert(Number.isInteger(digits)&&digits>=0&&digits<=4,'比较结果保留 0 至 4 位小数')
    assert(typeof prefix==='string'&&prefix.length<=40&&!/[\r\n]/.test(prefix),'检查比较结果前的提示词')
    assert(typeof anchor==='boolean','请用布尔值指定是否核对参考带')
    return {from,to,target,change,unit,digits,prefix,anchor,...(metric?{metric}:{})}
  })
}
function operand(s,reference,unit,metric){
  const [kind,a,b]=reference.split('.')
  if(kind==='point'){
    if(s.chart?.series){
      assert(s.chart.unit===(percentUnit(unit)?'%':unit),'比较项单位与图表不符')
      return seriesPoint(s.chart,reference)
    }
    assert(b===undefined,'单系列图表请用 point.类别序号 引用读数')
    const v=s.chart?.values?.[a]
    assert(Number.isFinite(v),'所比较的图表数据点已移除')
    assert(s.chart.unit===(percentUnit(unit)?'%':unit)||(!s.chart.unit&&!percentUnit(unit)),'比较项单位与图表不符')
    return s.chart.errors?seriesNumber(v,s.chart.digits):v.toFixed(s.chart.digits)
  }
  const text=kind==='cell'?s.rows?.[a]?.[b]:s.parts?.[a]?.text
  assert(typeof text==='string','所比较的表格或标注已移除')
  let val=text.replace(/[−–]/g,'-').replace(/％/g,'%')
    .replace(/\d{1,3}(?:,\d{3})+(?:\.\d+)?/g,x=>x.replaceAll(',',''))
  const suffix=percentUnit(unit)?'%':unit
  if(metric)val=val.replace(/([+-])\s+(?=\d)/g,'$1')
  // Match the entire suffix. A suffix test alone mistakes 万元 for 元.
  const parts=[...val.matchAll(/(?<![\d.,])([+-]?\d+(?:\.\d+)?)(?![\d.]|\s*,\d)\s*(%|[A-Za-zμµ\u4e00-\u9fa5]+)?/gu)]
  const part=parts[0]
  const bare=kind==='cell'&&suffix!=='%'&&part&&!part[2]
  assert(parts.length===1&&(part[2]===suffix||bare),'每一处比较项只放一个带有准确单位的数值，请先统一单位')
  if(metric){
    const before=val.slice(0,part.index).trimEnd(),rest=val.slice(part.index+part[0].length).trimStart()
    assert(!/[+\-±<>≤≥]$/.test(before),'比较项只能使用单一数值，不能用区间或界限')
    assert((!bare||val.trim()===part[1])&&!/^[%‰/／·]/.test(rest),'比较项单位不完整，请先统一单位')
  }
  if(bare||metric&&kind==='cell'){
    const label=s.rows[0][b]?.match(/[（(]([a-zA-Z\u4e00-\u9fa5%％]{1,8})[）)]\s*$/u)?.[1]?.replace('％','%')
    assert(!label||label===suffix,'表头和比较项的单位不一致，请先统一单位')
  }
  return part[1]
}
// Only append an interval when the source label contains no other endpoints.
// Never prepend a new interval to an obsolete one.
export function bandStatus(c){
  if(c?.type!=='interval'||!c.band||!c.bandLabel)return 'missing'
  const t=c.bandLabel.replace(/％/g,'%').replace(/−/g,'-')
  const tolerance=t.match(/±\s*(\d+(?:\.\d+)?)\s*(个百分点|%)/u)
  if(c.unit==='%'&&tolerance&&tolerance[2]==='个百分点'&&Math.abs((c.band[1]-c.band[0])/2-Number(tolerance[1]))>1e-8)return 'conflict'
  const range=/([+-]?\d+(?:\.\d+)?)\s*([%A-Za-zμµ\u4e00-\u9fa5]{0,6}?)\s*(?:至|到|~|～|–|—|-|\.\.)\s*([+-]?\d+(?:\.\d+)?)\s*([%A-Za-zμµ]*)/gu
  const matches=[...t.matchAll(range)]
  if(matches.length){
    const valid=matches.every(m=>Number(m[1])===c.band[0]&&Number(m[3])===c.band[1]&&
      (!m[2]||m[2]===c.unit)&&(!m[4]||m[4]===c.unit))
    return valid?'ok':'conflict'
  }
  const rest=t.replace(/±\s*\d+(?:\.\d+)?/gu,'')
  return /\d/.test(rest)?'unclear':'absent'
}
const fold=t=>String(t||'').replace(/\s+/g,'')
// Parse only the digits shown on the slide. Scaling both endpoints to the
// same integer unit lets us round once, including exact decimal ties.
function measure(q,a,b){
  assert(q.metric==='ratio'||q.metric==='relative','未知比较指标')
  assert([a,b].every(t=>/^[+-]?\d+(?:\.\d+)?$/.test(t)&&Number.isFinite(Number(t))),'请提供有限的十进制数值')
  const dp=Math.max(...[a,b].map(t=>t.split('.')[1]?.length||0))
  const [base,end]=[a,b].map(t=>{
    const [whole,fraction='']=t.split('.')
    return BigInt(whole+fraction.padEnd(dp,'0'))
  })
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
  const text=String(rounded).padStart(q.digits+1,'0')
  const value=q.digits?text.slice(0,-q.digits)+'.'+text.slice(-q.digits):text
  return value+(ratio?'倍':'%')
}
// Validate the absolute multiplier. Relative increases ("N times more")
// have a different reading. Preserve word boundaries in the original string.
function englishMultiplier(line,q,wanted){
  const matches=String(line||'').matchAll(/(\d+(?:\.\d+)?)(?:\s+times\b|\s*×)/ig)
  for(const m of matches){
    if(m[1]!==wanted)continue
    const lead=line.slice(0,m.index).trimEnd(),tail=line.slice(m.index+m[0].length).trimStart()
    if(!fold(lead).endsWith(fold(q.prefix))||/[+\-−–—±\d.,/<>≤≥≠]$/.test(lead)||/^(?:[\d%‰/／×]|[.,]\d)/.test(tail))continue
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
function checkMeasureText(s,q,a,b){
  const value=measure(q,a,b),hay=fold(s[q.target]).replace(/％/g,'%'),prefix=fold(q.prefix)
  if(q.metric==='ratio'&&englishMultiplier(s[q.target],q,value.slice(0,-1)))return
  let pos=hay.indexOf(value)
  while(pos>=0){
    const lead=hay.slice(0,pos),tail=hay.slice(pos+value.length)
    // A numeric prefix must not turn 148% into 48%. 倍数 is a noun and
    // a slash or another unit would change the meaning of the result.
    if(lead.endsWith(prefix)&&!/[+\-−–—－±\d.,/<>≤≥≠]$/.test(lead)&&
      !/^(?:[\dA-Za-z%‰/／倍]|数|率|个百分点|[.,]\d)/.test(tail)){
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
    pos=hay.indexOf(value,pos+1)
  }
  assert(false,'从 '+a+' 到 '+b+'，请核对「'+(q.prefix||'')+value+'」')
}
function checkDifference(s,q,x,y){
  const dp=q.digits,n=Math.abs(y-x),scale=10**dp,v=(Math.round((n+Number.EPSILON*Math.max(1,Math.abs(x),Math.abs(y)))*scale)/scale).toFixed(dp)
  const expected=fold(q.prefix)+v+fold(q.unit),hay=fold(s[q.target])
  const pos=hay.indexOf(expected)
  assert((q.change==='up'&&y>x||q.change==='down'&&y<x||q.change==='equal'&&x===y)&&(q.change==='equal'||+v>0),'两端为 '+x+' 和 '+y+'，请重看增减方向和小数位')
  assert(pos>=0&&(q.prefix||!pos||!/[+\-−±\d.,]/.test(hay[pos-1])),'从 '+x+' 到 '+y+'，请核对「'+q.prefix+v+' '+q.unit+'」')
  const lead=hay.slice(Math.max(0,pos-18),pos+fold(q.prefix).length)
  const direction=/(?:提高|增加|上升|多出|增长|高出|高|提升|多|涨|上升了|增加了|提高了|提升了|高了|[+]|gained|(?:rose|increased|gained|grew|climbed|higher)by)$/i.test(lead)?'up':
    /(?:降低|减少|下降|少了|低了|低于|低|下降了|减少了|降低了|下跌|跌|[-−]|lost|(?:fell|decreased|lost|dropped|declined|lower)by)$/i.test(lead)?'down':null
  assert(!direction||direction===q.change,'比较文字的增减方向与数据不符')
}
export function comparisonProblems(s){
  const out=[]
  for(const [i,q] of (s.comparisons||[]).entries()){
    try{
      const a=operand(s,q.from,q.unit,q.metric),b=operand(s,q.to,q.unit,q.metric)
      const x=Number(a)
      if(q.metric)checkMeasureText(s,q,a,b)
      else checkDifference(s,q,x,Number(b))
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
