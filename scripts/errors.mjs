// Errors are absolute half-widths in the same units as the measured values.
// A common reference band, when present, has a separate meaning.
import {seriesNumber} from './series.mjs'
const check=(ok,message)=>{if(!ok)throw Error('误差棒，'+message)}
const places=x=>{
  const [decimal,e]=String(x).split('e')
  return Math.max(0,(decimal.split('.')[1]?.length||0)-Number(e||0))
}
const suffix=unit=>/^[A-Za-zμµ]/.test(unit)?' '+unit:unit
export function normalizeErrors(c){
  check(c.type==='interval','errors 只适用于横向 interval 点图')
  check(Array.isArray(c.errors)&&c.errors.length===c.values.length,'errors 需与 values 逐点对应')
  check([...c.values].every(Number.isFinite)&&[...c.categories].every(s=>typeof s==='string'&&s.trim()),'类别和读数不能留空')
  check(c.unit===undefined||typeof c.unit==='string','请填写与测量值共用的单位')
  check(c.errorLabel===undefined||typeof c.errorLabel==='string'&&c.errorLabel.trim()&&
    !/[\x00-\x1f\ufffe\uffff]/.test(c.errorLabel)&&c.errorLabel.length<=70,'errorLabel 应为 70 个字符以内的单行文字')
  check(!c.bandLabel||c.band,'请先提供 band 的上下限，再填写 bandLabel')
  check([c.min,c.max].every(x=>x===undefined||Number.isFinite(x)),'横轴范围须为有限数字')
  const errors=Array.from(c.errors,(e,i)=>{
    check(Number.isFinite(e)&&e>=0&&e<=1e12,'第 '+(i+1)+' 项半宽应为非负有限数字')
    return e
  })
  const readings=[...c.values,...errors]
  const digits=c.digits===undefined?Math.min(4,Math.max(...readings.map(places))):c.digits
  check(Number.isInteger(digits)&&digits>=0&&digits<=4,'小数位 digits 应为 0 至 4')
  check(errors.every(e=>e===0||Number(seriesNumber(e,digits))>0),'非零误差会显示为零，请增加 digits 或换算单位')
  const bounds=c.values.flatMap((v,i)=>[v-errors[i],v+errors[i]])
  if(Array.isArray(c.band)&&c.band.length===2&&c.band.every(Number.isFinite))bounds.push(...c.band)
  const lo=Math.min(...bounds),hi=Math.max(...bounds)
  const span=hi-lo||Math.abs(hi)||1
  const min=c.min??Math.min(0,lo-span*.15),max=c.max??Math.max(0,hi+span*.15)
  const near=(u,v)=>Math.abs(u-v)<=Number.EPSILON*Math.max(Math.abs(u),Math.abs(v))*4
  check(min<max&&(lo>=min||near(lo,min))&&(hi<=max||near(hi,max)),'横轴范围须覆盖每个测量值加减误差后的两端和参考带')
  return {errors,min,max,digits,...(c.errorLabel?{errorLabel:c.errorLabel.trim()}:{})}
}
export function errorText(c,i){
  return seriesNumber(c.values[i],c.digits)+' ± '+seriesNumber(c.errors[i],c.digits)+suffix(c.unit)
}
export function labelFormula(c,row){
  const fmt='0'+(c.digits?'.'+'0'.repeat(c.digits):'')
  const unit=suffix(c.unit)
  return 'TEXT(B'+row+',"'+fmt+'")&" ± "&TEXT(G'+row+',"'+fmt+'")'+(unit?'&"'+unit+'"':'')
}
export function errorPositions(c,bw,bh,w,chars){
  const rowH=bh/c.values.length
  const scale=bw/(c.max-c.min)
  return c.values.map((value,i)=>{
    const label=errorText(c,i)
    const length=chars(label)*24+17
    const left=(value-c.min)*scale,right=bw-left,half=c.errors[i]*scale
    // Above is robust to changes in error width. For a short row or a
    // point at either edge, move the label past the nearest end cap.
    if(rowH>=90&&Math.min(left,right)>length/2+5)return {label,pos:'t',dx:0}
    const pos=right>=half+length+26?'r':left>=half+length+26?'l':''
    check(pos,'第 '+(i+1)+' 项的读数会碰到误差棒或图框，请增大图表或调整横轴范围')
    return {label,pos,dx:+((pos==='r'?1:-1)*(half+5)/w).toFixed(6)}
  })
}
export function intervalHeaders(c,en){
  const unit=c.unit?(en?' ('+c.unit+')':'（'+c.unit+'）'):''
  return en?['Category',c.title,'Row position','Label position','Band low','Band high','Half-width'+unit,'Value and uncertainty']:
    ['类目',c.title,'行位置','标签位置','参考带下限','参考带上限','误差半宽'+unit,'读数及不确定度']
}
