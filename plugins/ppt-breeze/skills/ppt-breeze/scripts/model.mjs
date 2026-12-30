import {normalizeTitleFocus} from './title-focus.mjs'
import {parseSurface} from './surface.mjs'
/* ppt-breeze presentation interchange. Pure data: no URLs for images, markup, scripts or CSS. */
import {pickVoices,languageTag} from './voices.mjs'
import {selectType} from './type.mjs'
import {normalizeComparisons} from './comparisons.mjs'
import {safeParts} from './spread.mjs'
import {inspectJpeg,inspectPng} from './image-header.mjs'
import {normalizeEmphasis} from './emphasis.mjs'
import {normalizeGroups,resolveGroups} from './groups.mjs'
import {isRateUnit,normalizeSeries,seriesPoint} from './series.mjs'
import {normalizeErrors} from './errors.mjs'
export const themes = Object.freeze({
  study: {name:'技术研究',ink:'202327',accent:'225AD9',muted:'565C66',line:'D6D9DE',faint:'F1F2F4',paper:'FFFFFF',serif:false,head:'Segoe UI Semibold'},
  journal: {name:'研究报告',ink:'112D4B',accent:'225EAA',muted:'435C79',line:'BECFE2',faint:'E4F1FF',paper:'FFFFFF',serif:true,head:'Georgia'},
  index:   {name:'业务简报',ink:'172840',accent:'2255A0',muted:'4B6079',line:'BFCCDB',faint:'ECF1F7',paper:'FFFFFF',serif:false,head:'Aptos Display'},
  print:   {name:'杂志专栏',ink:'2C2420',accent:'9C391D',muted:'6B574A',line:'CEBEB0',faint:'F6EDE3',paper:'FFFCF7',serif:true,head:'Georgia'},
  mono:    {name:'黑白讲义',ink:'121212',accent:'282828',muted:'515151',line:'ACACAC',faint:'EEEEEE',paper:'FFFFFF',serif:false,head:'Aptos Display'}
})
export const kinds=Object.freeze({cover:'封面',essay:'正文',ledger:'分项说明',compare:'对照',figure:'图文',metric:'关键数字',chart:'数据图',table:'表格',flow:'双分支示意',closing:'结语',spread:'自由排版'})
export function numericColumn(rows,k){
  return k>0&&rows.slice(1).every(row=>{
    const cell=row[k].trim()
    return !cell||/^[-–—]$/.test(cell)||/^(?:[+\-−±≈<>≤≥]?\s*[\d.,]+(?:\s*[×÷/+]\s*[\d.,]+)*(?:\s*(?:%|％|M|K|GB|MB|ms|s|倍|万|亿|人|次|元|秒|个百分点))?)$/.test(cell)
  })
}
export const labelOf=s=>s.title.replace(/\s*\n\s*/g,' ').trim()
export const imagePattern=/^data:image\/(?:jpeg|png);base64,[A-Za-z0-9+/]+={0,2}$/
export const clean=t=>String(t??'').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g,'').replace(/\r\n?/g,'\n').trim()
export const esc=t=>String(t??'').replace(/[&"'<>]/g,x=>({'&':'&amp;','"':'&quot;',"'":'&apos;','<':'&lt;','>':'&gt;'}[x]))
export function safeLink(raw){
  if(!raw) return ''
  try { const u=new URL(raw);return /^https?:$/.test(u.protocol)&&!u.username&&!u.password?u.href:'' } catch{return ''}
}
const fields=['focus','label','title','byline','body','metric','metricLabel','sideTitle','detail','take','notes','cite','link','alt']
function assert(ok,msg){if(!ok)throw Error(msg)}
function str(v,max=2000){
  assert(v==null||typeof v==='string'||typeof v==='number','内容应为纯文字或数字')
  const s=clean(v);assert(s.length<=max,'单个文字字段过长，请分段或拆页');return s
}
function cell(v){return str(v,500)}
function numericAxis(c,title){
  const xTitle=cell(c.xTitle)
  assert(xTitle&&!/[\r\n]/.test(xTitle+title),'数值折线图需要单行图题和横轴标题 xTitle')
  const categories=Array.from(c.categories,v=>{
    const s=cell(v).replace(/^−/,'-')
    assert(s.length<=30&&/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(s)&&Math.abs(Number(s))<=1e12,
      '横轴请填纯数字，单位写进 xTitle')
    return s
  })
  const xs=categories.map(Number),direction=Math.sign(xs[1]-xs[0])
  assert(direction&&xs.slice(1).every((v,j)=>Math.sign(v-xs[j])===direction),'横轴数据应严格递增或递减，不能重复或折返')
  const {xMin=Math.min(...xs),xMax=Math.max(...xs)}=c
  assert([xMin,xMax].every(v=>Number.isFinite(v)&&Math.abs(v)<=1e12)&&xMin<=Math.min(...xs)&&xMax>=Math.max(...xs),
    '横轴范围必须覆盖全部数据')
  const span=xMax-xMin
  const divisions=[5,4,6,3,2].find(n=>Math.abs(span/n-Math.round(span/n))<1e-10)??4
  const {xStep=span/divisions}=c
  assert(Number.isFinite(xStep)&&xStep>0&&xStep<=span*(1+1e-10)&&span/xStep<=20+1e-10,
    '横轴主刻度间隔 xStep 应为正数，可划分 1 至 20 个区间')
  const last=xs.length-1,peak=c.values.indexOf(Math.max(...c.values))
  const turning=peak>0&&peak<last?peak:c.values.indexOf(Math.min(...c.values))
  const {labelsAt=turning>0&&turning<last?[0,turning,last]:[0,last]}=c
  assert(Array.isArray(labelsAt)&&labelsAt.length<=xs.length&&new Set(labelsAt).size===labelsAt.length&&
    [...labelsAt].every(j=>Number.isInteger(j)&&j>=0&&j<=last),'labelsAt 应为不重复的数据点序号，从 0 开始')
  return {categories,xTitle,xMin,xMax,xStep,labelsAt:[...labelsAt].sort((a,b)=>a-b)}
}
// Binary strings from browser atob() and the CLI's Buffer.toString('latin1')
// address exactly the same source pixels, including JPEGs with APP markers.
export function imageSize(data){
  const u16=i=>data.charCodeAt(i)*256+data.charCodeAt(i+1)
  const u32=i=>u16(i)*65536+u16(i+2)
  if(data.length>=33&&data.startsWith('\x89PNG\r\n\x1a\n\0\0\0\rIHDR'))return {type:'png',w:u32(16),h:u32(20)}
  if(data.startsWith('\xff\xd8')){
    let i=2
    while(data.charCodeAt(i)===255){
      while(data.charCodeAt(i)===255)i++
      const mark=data.charCodeAt(i++)
      if(!mark||mark===217||mark===218)break
      if(mark===1||(mark>=208&&mark<=215))continue
      const length=u16(i)
      if(!(length>=2&&i+length<=data.length))break
      if(mark>=192&&mark<=194&&length>=8)return {type:'jpeg',w:u16(i+5),h:u16(i+3)}
      i+=length
    }
  }
  throw Error('支持标准 PNG 或 JPEG，请先移除照片中不宜公开的定位等元数据。')
}
function encodedSize(src){
  const start=src.indexOf(',')+1
  // PNG dimensions are in the first 24 bytes. JPEG's SOF may follow a
  // variable number of APP segments. Read the full payload only if needed.
  const png=src.startsWith('data:image/png;'),limit=png?48:8192
  try{
    const head=src.slice(start,start+limit)
    try{return imageSize(atob(head))}catch{
      if(!png&&start+limit<src.length)return imageSize(atob(src.slice(start)))
    }
  }catch{}
  throw Error('无法读取原图像素尺寸，请使用标准 PNG 或 JPEG')
}
function safeImage(raw){
  const {src}=raw||{}
  assert(typeof src==='string'&&src.length<12000000&&imagePattern.test(src)&&/^data:image\/(?:png;base64,iVBORw0KGgo|jpeg;base64,\/9j\/)/.test(src),'图片须使用有效 PNG 或 JPEG，禁止外链')
  const native=encodedSize(src)
  const {w,h}=raw.w===undefined&&raw.h===undefined?native:raw
  assert([w,h,native.w,native.h].every(v=>Number.isInteger(v)&&v>=1&&v<20000)&&
    w*h<=40000000&&native.w*native.h<=40000000,'请提供合理的图片尺寸')
  assert(w*native.h===h*native.w,'图片宽高比与原图像素不一致。请核对换图后的尺寸，或省略 w 和 h 自动读取 '+native.w+' × '+native.h+'。')
  return {src,w,h}
}
function checkPixelSource({src,w,h},linked=false){
  if(linked){
    const [header,payload]=src.split(',')
    const read=header.startsWith('data:image/png;')?inspectPng:inspectJpeg
    const {size}=read(Buffer.from(payload,'base64'))
    assert(size[0]===w&&size[1]===h,'放大图所用的图片尺寸必须与原图像素一致')
    return
  }
  const info=encodedSize(src)
  assert(info.w===w&&info.h===h,'裁切或圈点所用的图片尺寸必须与原图像素一致')
}
export function normalizeSlide(raw) {
  assert(raw && typeof raw==='object','页面结构不正确')
  const s={kind:raw.kind||'essay',variant:raw.variant===1?1:0}
  if(raw.surface!==undefined)s.surface=parseSurface(raw.surface)
  assert(Object.hasOwn(kinds,s.kind),'未知版式 '+str(s.kind))
  for(const k of fields) if(raw[k]!=null)s[k]=str(raw[k],k==='notes'?20000:3200)
  assert(s.title,'请填写页标题')
  if(s.link)assert(safeLink(s.link),'来源链接应为 http 或 https 地址')
  const permitted={image:['cover','figure','spread'],matrix:['cover'],rows:['table','metric','spread'],chart:['chart','spread'],compare:['compare'],flow:['flow'],byline:['cover'],metric:['metric'],metricLabel:['metric']}
  for(const [key,allowed] of Object.entries(permitted)){
    if(raw[key]!=null&&raw[key]!=='')assert(allowed.includes(s.kind),kinds[s.kind]+'页不能显示 '+key+'，请更换类型或移入讲稿')
  }
  if(s.kind==='cover')assert(!s.take,'封面的结论请写在副标题或讲稿中')
  if(['cover','compare','ledger'].includes(s.kind)||s.kind==='metric'&&raw.rows)
    assert(!s.focus&&!s.sideTitle&&!s.detail,'此版式没有独立侧栏，请将突出数字、读图提示或补充解释移入正文或讲稿')
  if(raw.takeAt!=null){
    assert(['auto','lead','side','caption'].includes(raw.takeAt),'判断句可随内容放置、置于标题下、放进侧栏或紧贴图表')
    s.takeAt=raw.takeAt
  }
  if(raw.labels){
    assert(s.kind==='figure'&&Array.isArray(raw.labels)&&raw.labels.length>=2&&raw.labels.length<=4,'图文页可用 2 到 4 个分图图注')
    s.labels=raw.labels.map(cell)
    if(raw.labelWeights){
      assert(Array.isArray(raw.labelWeights)&&raw.labelWeights.length===s.labels.length&&raw.labelWeights.every(x=>Number.isFinite(x)&&x>0&&x<=10000),'分图宽度须和图注一一对应，填写正数即可')
      s.labelWeights=raw.labelWeights.slice()
    }
    assert(s.labels.every(x=>x.length>0),'请补齐分图图注，或改用普通说明')
  }
  if(raw.waffle){
    const {total,filled,columns}=raw.waffle
    assert(s.kind==='metric'&&[total,filled,columns].every(Number.isInteger)&&total>=2&&total<=400&&columns>=2&&columns<=20&&total%columns===0&&total/columns<=20&&filled>=0&&filled<=total,'比例图仅用于关键数字，须为 2 至 400 个格子，每行列数相同，长宽不超过 20 格')
    const rate=s.metric?.match(/^(\d+(?:\.\d+)?)\s*[%％]$/)
    assert(rate,'比例图需要一个百分数作为关键数字')
    const dp=(rate[1].split('.')[1]||'').length
    assert(dp<=6&&Math.abs(Number(rate[1])-100*filled/total)<=.5*10**(-dp)+1e-10,'图示着色比例和关键数字不符，请核对分母与保留位数')
    s.waffle={total,filled,columns}
  }
  if(raw.readouts){
    assert(['figure','table','chart','flow','essay','closing'].includes(s.kind),'本页不支持分段解说')
    assert(!s.focus&&!s.detail&&!s.sideTitle,'分段解说和普通侧栏只能选一个')
    assert(Array.isArray(raw.readouts)&&raw.readouts.length>=2&&raw.readouts.length<=3&&raw.readouts.every(a=>Array.isArray(a)&&a.length===2&&a.every(x=>typeof x==='string'&&x.trim())),'解说需要 2 或 3 组标题和说明')
    s.readouts=raw.readouts.map(a=>a.map(cell))
  }
  if(raw.image)s.image=safeImage(raw.image)
  if(raw.matrix){
    const {m,n,r}=raw.matrix
    assert([m,n,r].every(Number.isInteger)&&r>0&&r<Math.min(m,n)&&Math.max(m,n)<=12,'低秩示例须满足 0 < r < min(m,n) 且边长不超过 12')
    s.matrix={m,n,r}
  }
  if(s.kind==='cover')assert(!(s.image&&s.matrix),'封面只能选插图或矩阵之一')
  if(s.kind==='figure')assert(s.image,'请先添加图像')
  if(s.kind==='metric') assert(s.metric,'请填写关键数字及单位')
  if(s.kind==='table'||(['metric','spread'].includes(s.kind)&&raw.rows)){
    assert(Array.isArray(raw.rows)&&raw.rows.length>=2&&raw.rows.length<=8,'表格需含标题行，共 2 至 8 行')
    const n=raw.rows[0]?.length
    assert(n>=2&&n<=6&&raw.rows.every(row=>Array.isArray(row)&&row.length===n),'请对齐表格的 2 至 6 列')
    s.rows=raw.rows.map(row=>row.map(cell))
    if(raw.emphasisRow!=null){
      assert(Number.isInteger(raw.emphasisRow)&&raw.emphasisRow>0&&raw.emphasisRow<s.rows.length,'需标出一个有效的数据行')
      s.emphasisRow=raw.emphasisRow
    }
  }
  if(raw.emphasisColumn!=null){
    const c=raw.emphasisColumn
    assert(s.rows&&Number.isInteger(c)&&c>=0&&c<s.rows[0].length,'emphasisColumn 须指向表内的一列，从 0 起')
    s.emphasisColumn=c
  }
  if(raw.rowPair!==undefined){
    const pair=raw.rowPair
    assert(s.rows&&Array.isArray(pair)&&pair.length===2&&pair.every(n=>typeof n==='string'&&n.trim()),'rowPair 需要一张表和两个非空首列行名')
    s.rowPair=pair.map(cell)
    assert(new Set(s.rowPair).size===2&&s.rowPair.every(n=>s.rows.slice(1).filter(r=>r[0]===n).length===1),'rowPair 的两个行名须不同且分别唯一匹配一个数据行')
    assert(s.emphasisRow==null,'rowPair 和单行强调只能选一种')
  }
  if(s.kind==='compare'){
    assert(Array.isArray(raw.compare)&&raw.compare.length===2&&raw.compare.every(v=>Array.isArray(v)&&v.length>=2&&v.length<=4),'对照内容应为两组，每组 2 至 4 段')
    s.compare=raw.compare.map(r=>Array.from({length:4},(_,j)=>cell(r[j]??'')))
    assert(s.compare.every(r=>r[0]&&r.slice(1).some(Boolean)),'每组对照至少提供对象和一处内容')
  }
  if(s.kind==='flow'){
    const f=raw.flow
    assert(Array.isArray(f?.steps)&&f.steps.length===2&&Array.isArray(f.captions)&&f.captions.length===3,'双分支图须包含两步变换和三个说明')
    s.flow={input:cell(f.input),output:cell(f.output),top:cell(f.top),steps:f.steps.map(cell),captions:f.captions.map(cell)}
  }
  if(raw.chart&&Object.hasOwn(raw.chart,'intervalMode'))
    assert(raw.chart.type==='interval'&&['native','portable'].includes(raw.chart.intervalMode),'intervalMode 仅适用于 interval，选 portable 或 native')
  if(raw.chart&&Object.hasOwn(raw.chart,'series')){
    s.chart=normalizeSeries(raw.chart)
  }else if(s.kind==='chart'||(s.kind==='spread'&&raw.chart!=null)){
    const c=raw.chart
    assert(!c||!Object.hasOwn(c,'focusSeries'),'focusSeries 只用于多系列图表')
    assert(['line','bar','interval','xy'].includes(c?.type)&&Array.isArray(c.categories)&&Array.isArray(c.values),'图表需要 line、bar、interval 或 xy 以及类目和数值')
    assert(c.values.length>=2&&c.values.length<=10&&c.values.length===c.categories.length,'图表需要 2 至 10 个成对数据点')
    assert(c.values.every(v=>Number.isFinite(v)&&Math.abs(v)<=1e12),'数值必须为有限数字，比例请按百分数输入')
    const uncertainty=Object.hasOwn(c,'errors')?normalizeErrors(c):undefined
    assert(uncertainty||!Object.hasOwn(c,'errorLabel'),'errorLabel 需要逐点填写 errors')
    if(c.type==='xy'){
      assert([c.min,c.max].every(v=>v===undefined||Number.isFinite(v))&&[...c.values].every(Number.isFinite),'纵轴范围和读数必须为有限数字')
      assert(c.unit===undefined||typeof c.unit==='string','请使用简短的计量单位')
    }else assert(c.categories.every(v=>typeof v==='string'&&v.trim()&&v.length<=30),'请缩短或补上图表分类')
    const lo=Math.min(...c.values),hi=Math.max(...c.values), span=hi-lo||Math.abs(hi)||1
    const min=uncertainty?.min??(Number.isFinite(c.min)?c.min:Math.min(0,lo-span*.2))
    const max=uncertainty?.max??(Number.isFinite(c.max)?c.max:Math.max(0,hi+span*.2))
    assert(min<max&&lo>=min&&hi<=max,'坐标范围必须覆盖全部数据')
    assert(c.type!=='bar'||(min<=0&&max>=0),'柱状图的数轴必须包含零点')
    const digits=uncertainty?.digits??c.digits??Math.min(4,Math.max(...c.values.map(x=>String(x).split('.')[1]?.length||0)))
    assert(Number.isInteger(digits)&&digits>=0&&digits<=4,'图表小数位应为 0 至 4 之间的整数')
    const unit=c.unit??''
    assert(typeof unit==='string'&&(/^(?:%|[a-zA-Z\u4e00-\u9fa5]{0,6}|[μµ]s)$/.test(unit)||isRateUnit(unit)),'请使用简短的计量单位')
    const steps=c.steps??((max-min)%4===0?4:(max-min)%3===0?3:(max-min)%5===0?5:4)
    assert(Number.isInteger(steps)&&steps>=2&&steps<=6,'纵轴区间数应为 2 至 6')
    s.chart={steps,title:cell(c.title),type:c.type,categories:c.categories.map(cell),values:[...c.values],min,max,unit,digits}
    if(c.type==='xy')Object.assign(s.chart,numericAxis(c,s.chart.title))
    if(c.groupColors!=null){
      assert(typeof c.groupColors==='boolean'&&c.type==='bar','分组配色仅适用于柱形图，请指定布尔值')
      if(c.groupColors)s.chart.groupColors=true
    }
    if(c.type==='interval'){
      if(c.intervalMode)s.chart.intervalMode=c.intervalMode
      if(!uncertainty||Object.hasOwn(c,'band'))assert(Array.isArray(c.band)&&c.band.length===2&&c.band.every(Number.isFinite)&&min<=c.band[0]&&c.band[0]<c.band[1]&&c.band[1]<=max,'参考带须在数轴范围内，且下界小于上界')
      const selected=c.highlights||[]
      assert(Array.isArray(selected)&&selected.every(j=>Number.isInteger(j)&&j>=0&&j<c.values.length),'所标记的数据行不存在')
      assert(!s.sideTitle&&!s.detail&&!s.focus&&!s.readouts,'参考带点图需要全宽，请在副题中说明重要数据。')
      Object.assign(s.chart,uncertainty,{...(c.band?{band:[...c.band]}:{}),highlights:[...new Set(selected)],bandLabel:str(c.bandLabel||'',70),rowTitle:str(c.rowTitle||'',15)})
    }
    assert(s.chart.title,'请给图表加上指标名')
  }
  if(s.kind==='spread'){
    assert(!s.take&&!s.label&&!s.focus&&!s.detail&&!s.sideTitle,'自由排版的补充信息请直接放入 parts，讲稿和来源单独保留。')
    s.parts=safeParts(raw.parts,s,str,safeImage)
    // Legacy uncropped images may use proportionally reduced dimensions.
    const origins=new Set(s.parts.filter(p=>p.type==='zoom').map(p=>p.of))
    for(const p of s.parts)if(p.crop||p.marks||p.locate||p.labels||origins.has(p.id))checkPixelSource(p.media||s.image,origins.has(p.id))
  }else if(raw.parts!=null)throw Error('内容元素仅适用于自由排版页')
  if(raw.comparisons!=null)s.comparisons=normalizeComparisons(raw.comparisons)
  for(const q of s.comparisons||[]){
    for(const key of [q.from,q.to])if(key.startsWith('point.')){
      if(s.chart?.series)seriesPoint(s.chart,key)
      else{
        assert(key.split('.').length===2,'单系列图表请用 point.类别序号 引用读数')
        if(s.chart?.type==='xy')assert(s.chart.labelsAt.includes(Number(key.slice(6))),'请在 labelsAt 中标出参与比较的读数 '+key)
      }
    }
  }
  const emphasis=normalizeEmphasis(s,raw.emphasis??[])
  if(emphasis.length)s.emphasis=emphasis
  if(raw.titleFocus!==undefined)s.titleFocus=normalizeTitleFocus(s,raw.titleFocus)
  return s
}
export function normalizePalette(input){
  const palette={}
  if(input==null)return palette
  assert(typeof input==='object'&&!Array.isArray(input),'palette 需按用途指定色值')
  for(const [k,v] of Object.entries(input)){
    if(k==='groups'){palette.groups=normalizeGroups(v);continue}
    assert(['table','number','highlight'].includes(k),'未知配色用途 '+k.slice(0,30))
    assert(typeof v==='string'&&/^#?[a-f0-9]{6}$/i.test(v),'请用六位十六进制颜色指定 '+k)
    palette[k]=v.replace(/^#/,'').toUpperCase()
  }
  return palette
}
export function normalize(doc){
  assert(doc&&Array.isArray(doc.slides)&&doc.slides.length&&doc.slides.length<=120,'文稿应有 1 至 120 页')
  if(doc.version!=null)assert(doc.version===1,'不支持的 ppt-breeze 格式版本')
  const title=str(doc.title||doc.slides[0]?.title,120)
  assert(title,'请填写文稿名')
  const theme=doc.theme||'journal'
  assert(Object.hasOwn(themes,theme),'未知主题')
  const color=doc.color?str(doc.color,7).replace(/^#/,'').toUpperCase():''
  if(color&&!/^[A-F0-9]{6}$/.test(color))throw Error('配色请用六位十六进制色值，例如 #83B7F4')
  const palette=normalizePalette(doc.palette)
  const {paper}=doc
  if(paper!==undefined)assert(['white','warm','gray'].includes(paper),'paper 应选 white、warm 或 gray')
  const faces=pickVoices(doc.faces),language=languageTag(doc.language)
  const typography=selectType(doc.typography)??(faces?'folio':undefined)
  return {version:1,title,theme,...(paper?{paper}:{}),...(doc.surface!==undefined?{surface:parseSurface(doc.surface)}:{}),...(language?{language}:{}),...(faces?{faces}:{}),...(typography?{typography}:{}),...(color?{color}:{}),...(Object.keys(palette).length?{palette}:{}),slides:doc.slides.map((v,i)=>{
    try{
      const s=normalizeSlide(v)
      if(s.chart?.groupColors)resolveGroups(palette.groups,s.chart,theme)
      return s
    }catch(e){throw Error('第 '+(i+1)+' 页，'+e.message)}
  })}
}
export function fallbackSplit(text){
  return clean(text).split(/\n+/).map(x=>x.trim()).filter(Boolean)
}
export function readingUnits(ch){
  if(/[\u3000-\u9fff\uf900-\ufaff\uff00-\uffef]/u.test(ch))return 1.02
  if(/[ilI.,'!:;()\s|]/.test(ch))return .32
  if(/[MW@%wm]/.test(ch))return .91
  if(/[A-ZΑ-Ω]/.test(ch))return .72
  if(/[a-z0-9]/.test(ch))return .58
  return .77
}
export const units=t=>Array.from(t).reduce((n,c)=>n+readingUnits(c),0)
// Keep a reading and its unit on the same line, including trailing stops.
// Match on the original string so that an explicit line break always wins.
const number=String.raw`[−±+≈<>≤≥-]?\d+(?:[,.]\d+)*(?:[–-]\d+(?:\.\d+)?)?`
const unit=String.raw`(?:[kMGTP]?i?[Bb]|[kMGT]?bps|[kMGT]?Hz|[pnumμµ]?s|sec|min|h|hr|dB|[nμµmkc]?m|[μµmk]?g|[pmμµnmkMGT]?[AWVJ]|[μµmk]?mol|[mμµ]?L|°[CF]|K|[kM]?Pa|ppm|atm|k?cal|fps|rpm|px|pt|%|‰|σ)[²³]?`
const unitText=unit+'(?:[·/]'+unit+'){0,2}(?![\\p{Script=Latin}\\d_/·])'
const quantity=number+String.raw`[ \t\u00a0\u202f]+`+unitText
// A chart format may join "95ms", while authors write "95 ms".
// Compare whole measured quantities only; do not strip arbitrary spaces.
const gap=new RegExp('(\\d)[ \\t\\u00a0\\u202f\\u3000]+(?='+unitText+')','gu')
export const compactMeasures=t=>t.replace(gap,'$1')
// Keep the uncertainty with its estimate. Do not tie two independent
// observations together, and never conceal an explicit line break.
const estimate=/(?<!\d)\d+(?:[.,]\d+)*[%％]?[ \u00a0\u202f]*±[ \u00a0\u202f]*\d+(?:[.,]\d+)*[%％]?/gu
const glue=s=>s.replace(/ /g,'\u00a0')
export const joinMeasures=t=>t.replace(gap,glue).replace(estimate,glue)
export const startsWithUnit=new RegExp('^(?:'+unitText+'|(?:M|K)(?![A-Za-z]))','u')
const word=String.raw`[a-zA-Z0-9Α-ω]+(?:[.,'’/%+−–-][a-zA-Z0-9Α-ω]+)*[%²³]?`
const chunk=new RegExp('[([{“‘]?(?:'+quantity+'|'+word+')'+String.raw`[)\]}”’％,.!?%:]*|.`,'gu')
const ending=/^[，。、。！？；：）】》”’％,.!?%):]/
export function wrap(raw,capacity){
  const result=[]
  for (const line of clean(raw).split(/\n/)) {
    let part='',size=0
    for(const word of line.match(chunk)||[]){
      const next=units(word)
      const hangs=ending.test(word.at(-1))&&size+next<capacity+.3
      if(part&&size+next>capacity&&!hangs){
        if(ending.test(word)&&part.length>1){
          const chars=Array.from(part);const last=chars.pop()
          if(!/[a-zA-Z0-9]/.test(last)){result.push(chars.join('').trimEnd());part=last;size=units(last)}
          else {result.push(part.trimEnd());part='';size=0}
        }else{result.push(part.trimEnd());part='';size=0}
      }
      if(!part&&!word.trim())continue
      part+=word;size+=next
    }
    if(part.trim())result.push(part.trim())
  }
  return result
}
