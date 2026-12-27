// One ordered category axis and one scale for two to four named series.
// Keep the data layer independent of the renderer and the office writer.
const check=(ok,message)=>{if(!ok)throw Error('多系列图表，'+message)}
const own=(obj,k)=>Object.hasOwn(obj,k)
// A short literal like L/min is shared by native labels and comparisons.
export const isRateUnit=unit=>typeof unit==='string'&&/^[A-Za-z]{1,3}\/[A-Za-z]{1,3}$/.test(unit)
function label(value,max,key){
  check(typeof value==='string'&&value.trim()&&value.length<=max&&!/[\x00-\x1f\ufffe\uffff]/.test(value),
    key+'应为单行文字，最多 '+max+' 个字符')
  return value.trim()
}
function distinct(names,key){
  const ids=names.map(v=>v.normalize('NFC').toLowerCase())
  check(new Set(ids).size===ids.length,key+'不能重复')
}
function axis(c,values){
  const lo=Math.min(...values),hi=Math.max(...values)
  for(const v of [c.min,c.max])check(v===undefined||Number.isFinite(v)&&Math.abs(v)<=1e15,'坐标范围应为有限数字')
  check((c.min===undefined||c.min<=lo)&&(c.max===undefined||c.max>=hi)&&
    (c.min===undefined||c.max===undefined||c.min<c.max),'坐标范围必须覆盖全部系列的读数')
  const lower=c.min??Math.min(0,lo),upper=c.max??Math.max(0,hi)
  const span=upper-lower||Math.abs(upper)||1
  const magnitude=10**Math.floor(Math.log10(span/4))
  const step=[1,1.25,1.5,2,2.5,3,4,5,6,8,10].map(n=>n*magnitude).find(n=>n*4>=span)
  check(Number.isFinite(step)&&step>0,'刻度间隔过小，请换算单位')
  // Leave room for endpoint labels. Retain the exact bounds the author set.
  const low=c.min??(lo>=0?0:Math.floor((lo-span*.05)/step)*step)
  const high=c.max??(hi===0&&low===0?1:hi<=0&&low<0?0:Math.ceil((hi+span*.05)/step)*step)
  const min=c.min??Math.min(lo,+low.toPrecision(14)),max=c.max??Math.max(hi,+high.toPrecision(14))
  check(min<max&&lo>=min&&hi<=max,'坐标范围必须覆盖全部系列的读数')
  check(c.type!=='bar'||min<=0&&max>=0,'分组柱形图的数轴必须包含零点')
  const n=(max-min)/step
  const steps=c.steps===undefined?(n>=2&&n<=6&&Math.abs(n-Math.round(n))<1e-8?Math.round(n):4):c.steps
  check(Number.isInteger(steps)&&steps>=2&&steps<=6,'纵轴区间数 steps 应为 2 至 6')
  return {min,max,steps}
}
export function normalizeSeries(c){
  check(!own(c,'values'),'请将全部读数放在 series 各组内，避免丢失数据')
  check(c.type==='bar'||c.type==='line','只支持分组柱形图 bar 和等距折线图 line')
  check(c.groupColors===undefined||c.groupColors===false,'按系列着色，不能同时用 groupColors 按类别着色')
  check(!own(c,'labelsAt')&&!own(c,'highlights'),'请把 labelsAt 放在要标注的系列内')
  const keys=['type','title','categories','series','focusSeries','unit','min','max','steps','digits','xTitle','groupColors']
  for(const key of Object.keys(c))check(keys.includes(key),'不支持字段 '+key.slice(0,40)+'，请检查坐标和数据含义')
  const title=label(c.title,500,'图题')
  const xTitle=c.xTitle===undefined?undefined:label(c.xTitle,80,'横轴标题 xTitle')
  const unit=c.unit===undefined?'':c.unit
  check(typeof unit==='string'&&(/^(?:%|[a-zA-Z\u4e00-\u9fff]{0,8})$/.test(unit)||isRateUnit(unit)),'请填写简短的共用单位')
  check(Array.isArray(c.categories)&&c.categories.length>=2&&c.categories.length<=10,'请给出 2 至 10 个共享类别')
  const categories=Array.from(c.categories,v=>label(v,30,'类别'))
  distinct(categories,'类别')
  check(Array.isArray(c.series)&&c.series.length>=2&&c.series.length<=4,'请提供 2 至 4 个系列。单系列仍用 values')
  const {focusSeries=0}=c
  check(Number.isInteger(focusSeries)&&focusSeries>=0&&focusSeries<c.series.length,'focusSeries 应为从 0 开始的系列序号')
  const manual=c.series.some(s=>s!=null&&own(s,'labelsAt'))
  const series=Array.from(c.series,(s,j)=>{
    const where='第 '+(j+1)+' 个系列'
    check(s&&typeof s==='object'&&!Array.isArray(s),where+'需要名称和数值')
    for(const key of Object.keys(s))check(['name','values','labelsAt','categories'].includes(key),where+'不能单独设置 '+key.slice(0,40))
    const name=label(s.name,64,where+'名称')
    if(own(s,'categories'))check(Array.isArray(s.categories)&&s.categories.length===categories.length&&
      categories.every((v,i)=>typeof s.categories[i]==='string'&&s.categories[i].trim()===v),where+'的类别或顺序与共享类别不一致')
    check(Array.isArray(s.values)&&s.values.length===categories.length,where+'的读数须与共享类别逐一对应')
    const values=Array.from(s.values,(v,i)=>{
      check(Number.isFinite(v)&&Math.abs(v)<=1e12,where+'的「'+categories[i]+'」应为有限数字，空值不能用零代替')
      return v
    })
    const labelsAt=own(s,'labelsAt')?s.labelsAt:(!manual&&j===focusSeries?[categories.length-1]:[])
    check(Array.isArray(labelsAt)&&labelsAt.length<=categories.length&&new Set(labelsAt).size===labelsAt.length&&
      [...labelsAt].every(i=>Number.isInteger(i)&&i>=0&&i<categories.length),where+'的 labelsAt 应为从 0 开始且不重复的类别序号')
    return {name,values,labelsAt:[...labelsAt].sort((a,b)=>a-b)}
  })
  distinct(series.map(s=>s.name),'系列名称')
  const values=series.flatMap(s=>s.values)
  const digits=c.digits===undefined?Math.min(4,Math.max(...values.map(n=>{
    const [d,e]=String(n).split('e')
    return (d.split('.')[1]?.length||0)-Number(e||0)
  }))):c.digits
  check(Number.isInteger(digits)&&digits>=0&&digits<=4,'小数位 digits 应为 0 至 4')
  return {type:c.type,title,...(xTitle?{xTitle}:{}),unit,categories,series,focusSeries,digits,...axis(c,values)}
}
// Excel labels round decimal ties away from zero. Keep comparisons and
// preview aligned even for values such as 1.005.
export function seriesNumber(value,digits){
  const result=new Intl.NumberFormat('en-US',{useGrouping:false,minimumFractionDigits:digits,maximumFractionDigits:digits}).format(value)
  return Number(result)===0?(0).toFixed(digits):result
}
export const valueFormat=(d,unit='')=>'0'+(d?'.'+'0'.repeat(d):'')+(unit?'"'+unit+'"':'')

// One precision rule for category charts. Ticks are independent of the
// point labels: three divisions of [0,1] need two decimal places, for example.
export function valueAxis(c){
  const step=(c.max-c.min)/c.steps
  const ticks=Array.from({length:c.steps+1},(_,i)=>i===c.steps?c.max:c.min+step*i)
  const suffix=c.unit==='%'?'%':''
  for(let d=0;d<=6;d++){
    const labels=ticks.map(v=>seriesNumber(v,d))
    if(new Set(labels).size!==ticks.length)continue
    if(ticks.every((v,i)=>Math.abs(v-Number(labels[i]))<=step*(d<2?1e-9:.015))){
      return {step,ticks,labels:labels.map(s=>s+suffix),format:valueFormat(d,suffix)}
    }
  }
  throw Error((c.series?'多系列图表':'图表')+'的刻度过密，请调整单位或区间数')
}
export function seriesPoint(chart,key){
  const [,j,i]=key.split('.')
  check(i!==undefined,'比较项 '+key+' 需要同时指定系列和类别，例如 point.1.0')
  const group=chart.series[j]
  check(group&&Number.isFinite(group.values[i]),'比较项 '+key+' 超出系列或类别范围')
  check(group.labelsAt.includes(Number(i)),'请在「'+group.name+'」的 labelsAt 中标出参与比较的读数 '+key)
  return seriesNumber(group.values[i],chart.digits)
}
