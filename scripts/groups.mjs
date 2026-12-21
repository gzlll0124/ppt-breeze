// A category keeps its own color even if another slide omits or reorders it.
// Only the display colors are adjusted. The original palette stays editable.
const hex=/^[0-9A-Fa-f]{6}$/
function check(ok,message){if(!ok)throw Error(message)}
export function normalizeGroups(raw){
  check(Array.isArray(raw)&&raw.length>0,'分类配色需要非空的名称与颜色列表')
  const names=new Set()
  return Array.from(raw,entry=>{
    const name=typeof entry?.name==='string'?entry.name.trim():''
    const color=typeof entry?.color==='string'?entry.color.trim().replace(/^#/,''):''
    check(name&&name.length<=30&&!/[\u0000-\u001f\u007f\ufffe\uffff]/.test(name),'分类名称应与图表类目一致，限 1 至 30 个字符')
    check(!names.has(name),'分类名称重复「'+name+'」')
    check(hex.test(color),'分类「'+name+'」需要六位十六进制颜色')
    names.add(name)
    return {name,color:color.toUpperCase()}
  })
}

// Lower HSL lightness while keeping hue and saturation. A yellow highlight
// becomes gold when used on a bar. Value labels stay in the regular ink.
function visible(color,theme){
  if(theme==='mono')return '282828'
  const rgb=[0,2,4].map(k=>parseInt(color.slice(k,k+2),16))
  const linear=n=>n<=.04045?n/12.92:((n+.055)/1.055)**2.4
  const luminance=channels=>channels.reduce((v,n,i)=>v+linear(n/255)*[.2126,.7152,.0722][i],0)
  const paper=theme==='print'?luminance([255,252,247]):1
  const original=(Math.max(...rgb)+Math.min(...rgb))/2
  const span=y=>Math.min(y,255-y)
  for(let step=0;step<=255;step++){
    const light=Math.max(0,original-step)
    const scale=span(light)/(span(original)||1)
    const candidate=rgb.map(c=>Math.round(light+(c-original)*scale))
    if((paper+.05)/(luminance(candidate)+.05)>=3)
      return candidate.map(c=>c.toString(16).padStart(2,'0')).join('').toUpperCase()
  }
}

export function resolveGroups(groups,chart,theme='study'){
  if(chart?.groupColors==null||chart.groupColors===false)return undefined
  check(chart.groupColors===true&&chart.type==='bar','仅柱形图可用 groupColors: true 启用分类配色')
  check(Array.isArray(chart.categories)&&chart.categories.length,'分类配色缺少柱形图类目')
  const lookup=new Map(normalizeGroups(groups).map(({name,color})=>[name,color]))
  return Array.from(chart.categories,name=>{
    check(lookup.has(name),'全稿分类配色缺少类目「'+name+'」，请按原名指定颜色')
    return visible(lookup.get(name),theme)
  })
}

// Work on the native, single-series bar chart emitted by the bundled writer.
// Keep the label formatting, both caches and worksheet references byte-for-byte.
function barParts(xml,colors){
  check(typeof xml==='string'&&Array.isArray(colors)&&colors.length>0&&
    Array.from(colors).every(c=>typeof c==='string'&&hex.test(c)),'柱形图颜色必须逐项提供六位十六进制值')
  const only=(text,pattern,label)=>{
    const matches=[...text.matchAll(pattern)]
    check(matches.length===1,'无法确认单系列柱形图的'+label)
    return matches[0]
  }
  const chart=only(xml,/<c:barChart>[\s\S]*?<\/c:barChart>/g,'类型')
  const series=only(xml,/<c:ser>[\s\S]*?<\/c:ser>/g,'系列')
  check(chart[0].includes(series[0]),'数据系列不在柱形图中')
  const vary=only(chart[0],/<c:varyColors val="([01])"\/>/g,'颜色选项')
  for(const area of ['cat','val']){
    const source=only(series[0],new RegExp('<c:'+area+'>[\\s\\S]*?</c:'+area+'>','g'),'数据区域')
    const count=only(source[0],/<c:ptCount val="(\d+)"\/>/g,'数据项数')
    check(Number(count[1])===colors.length,'柱形图类目、数值与颜色数不一致')
  }
  // CT_BarSer holds dPt after invertIfNegative and before labels/categories.
  const slot=series[0].match(/<c:invertIfNegative val="0"\/>([\s\S]*?)(?=<c:dLbls>|<c:cat>)/)
  check(slot,'无法定位柱形图分类颜色，或负值会被反色')
  const old=slot[1],outside=xml.slice(0,series.index+slot.index)+xml.slice(series.index+slot.index+slot[0].length)
  check(!/<c:dPt\b/.test(outside)&&!old.replace(/<c:dPt>[\s\S]*?<\/c:dPt>/g,'').trim(),'柱形图分类颜色位置异常')
  const start=series.index+slot.index+slot[0].length-old.length
  const points=colors.map((c,i)=>'<c:dPt><c:idx val="'+i+'"/><c:invertIfNegative val="0"/>'+
    '<c:spPr><a:solidFill><a:srgbClr val="'+c.toUpperCase()+'"/></a:solidFill></c:spPr></c:dPt>').join('')
  return {vary,start,old,points}
}

export function patchBarColors(xml,colors){
  if(colors===undefined)return xml
  const {vary,start,old,points}=barParts(xml,colors)
  return (xml.slice(0,start)+points+xml.slice(start+old.length)).replace(vary[0],'<c:varyColors val="1"/>')
}

export function verifyBarColors(xml,colors){
  if(colors===undefined)return
  const {vary,old,points}=barParts(xml,colors)
  check(vary[1]==='1'&&old.trim().replace(/>\s+</g,'><')===points,'柱形图分类颜色、顺序或负值标记与原稿不一致')
}
