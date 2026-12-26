#!/usr/bin/env node
// Local, read-only studies. The HTML receives only quantized geometry and
// controlled labels. The JSON contains observations, not a placement recipe.
import fs from 'node:fs/promises'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import lib from '../vendor/office.cjs'
import {readLayout} from './layout-geometry.mjs'

const usage='node scripts/study-layout.mjs <reference.pptx ...> <new-folder> [--intent "两张图对照，图下注释"]'
const pct=n=>Math.round(100*n)
const area=b=>b.w*b.h
const right=b=>b.x+b.w,bottom=b=>b.y+b.h
const media=b=>!['text','heading'].includes(b.kind)
const larger=(a,b)=>area(b)-area(a)
const span=(a,b,c,d)=>Math.max(0,Math.min(b,d)-Math.max(a,c))
const dx=(a,b)=>span(a.x,right(a),b.x,right(b))
const dy=(a,b)=>span(a.y,bottom(a),b.y,bottom(b))
function envelope(items){
  const x=Math.min(...items.map(b=>b.x)),y=Math.min(...items.map(b=>b.y))
  return {x,y,w:Math.max(...items.map(right))-x,h:Math.max(...items.map(bottom))-y}
}

// Match the requested *material and relationship*. Do not mine reference
// words or interpret a matching shape as a verified experimental comparison.
const cues=[
  ['row',/并排|並排|左右对[照比]|横向对[照比]|双栏|\bside.by.side\b/i],
  ['column',/上下对[照比]|上下排|纵向对[照比]|\bstacked (?:figures|images|plots|panels|charts)\b/i],
  ['pair',/双图|雙圖|两[幅张组个]?图|兩[幅張組個]?圖|並列|并列|\b(pair|paired|two (?:figures|images|plots|panels|charts))\b/i],
  ['single',/单图|單圖|一[张幅个]图|一张主图|\b(single|one) (figure|image|chart|plot|panel)\b/i],
  ['compare',/对[照比]|比较|比較|對[照比]|\b(compar\w+|contrast\w*|versus|vs)\b/i],
  ['figure',/主图|插图|图片|照片|显微图|影像|图像|原图|配图|大图|[单双幅张个]图(?!表)|圖片|\b(figures?|images?|photos?|micrographs?|panels?)\b/i],
  ['chart',/图表|圖表|曲线|柱[形状]|折线|散点|误差棒|\b(charts?|plots?|graphs?)\b/i],
  ['table',/表格|数据表|明细表|\btables?\b/i],
  ['equation',/公式|推导|等式|方程|\b(equations?|formula\w*|derivation|math)\b/i],
  ['diagram',/流程|机制|示意|路径|步骤|\b(diagrams?|flow\w*|process|mechanism|steps?)\b/i],
  ['evidence',/结果|实验|数据|证据|\b(results?|data|evidence|experiments?)\b/i],
  ['note',/图注|圖註|标注|注释|说明|释义|解读|解释|\b(notes?|legend|captions?|annotations?|explanation|definitions?)\b/i],
  ['side',/旁[边侧注]|图旁|侧[边栏注]|靠[左右]|[左右]侧|[左右]文|\b(side ?notes?|sidebar|beside|alongside)\b/i],
  ['below',/图下|下方|底部|\b(below|underneath|beneath|bottom)\b/i],
  ['asymmetric',/非对称|不对称|偏[左右]|非對稱|\b(asymmetr\w+|off.centre|off.center)\b/i],
  ['wide',/全宽|通栏|横图|宽图|\b(wide|panoram\w+|full.width)\b/i],
  ['tall',/竖图|纵图|长图|\b(portrait|tall|vertical image)\b/i],
  ['opening',/开场|封面|首页|\b(cover|opening|title slide)\b/i],
  ['closing',/收束|结尾|尾页|末页|\b(closing|ending|last slide)\b/i]
]
function requested(intent){
  const keys=cues.filter(([,re])=>re.test(intent)).map(([key])=>key)
  // Avoid rewarding the same property twice.
  return keys.filter(key=>!(key==='note'&&(keys.includes('side')||keys.includes('below'))) &&
    !(key==='pair'&&(keys.includes('row')||keys.includes('column'))) &&
    !(key==='compare'&&keys.some(k=>['pair','row','column'].includes(k))) &&
    !(key==='evidence'&&keys.some(k=>['chart','figure','table'].includes(k))))
}

// Sample the union once per cell, so overlays cannot count twice. The small
// role map is kept only for grouping near-duplicates across references.
function footprint(items){
  const grid=new Uint8Array(10000),mask=new Uint8Array(20*16)
  let count=0,x=0,y=0
  for(const b of items){
    const mark=media(b)?1:b.kind==='heading'?2:4
    for(let j=pct(b.y);j<pct(bottom(b));j++)for(let i=pct(b.x);i<pct(right(b));i++){
      mask[Math.floor(j*.16)*20+Math.floor(i/5)]|=mark
      const index=j*100+i
      if(grid[index])continue
      grid[index]=1
      count++;x+=i+.5;y+=j+.5
    }
  }
  return {centerPct:{x:Math.round(x/count),y:Math.round(y/count)},coveragePct:Math.round(count/100),mask}
}

function aligned(a,b){
  if(!b||area(b)<area(a)*.6)return null
  const horizontal=dy(a,b)>=.75*Math.max(a.h,b.h)&&dx(a,b)<.005
  const vertical=dx(a,b)>=.75*Math.max(a.w,b.w)&&dy(a,b)<.005
  if(!horizontal&&!vertical)return null
  const gap=horizontal?Math.max(a.x-right(b),b.x-right(a)):Math.max(a.y-bottom(b),b.y-bottom(a))
  return {axis:horizontal?'row':'column',gapPct:Math.max(0,pct(gap))}
}
const lateral=side=>side==='left'||side==='right'
function directions(a,b){
  const across=dx(a,b)/Math.min(a.w,b.w),along=dy(a,b)/Math.min(a.h,b.h)
  return [['left',a.x-right(b),along],['right',b.x-right(a),along],
    ['below',b.y-bottom(a),across],['above',a.y-bottom(b),across]]
}
function neighboringText(a,items,scope){
  const found=[]
  for(const b of items){
    if(b.kind!=='text'||b.y>.91||b.h>.4||area(b)<.002||b.w<.055)continue
    if(items.some(c=>media(c)&&dx(c,b)*dy(c,b)>area(b)*.2))continue
    for(const [side,gap,overlap] of directions(a,b)){
      if(overlap<.55||gap<-.005||gap>.115)continue
      // A small label under one panel is not a caption for the whole row.
      if(scope==='pair'&&(lateral(side)?dy(a,b)/a.h:dx(a,b)/a.w)<.55)continue
      if(side==='above'&&b.y<.16)continue
      found.push({region:b,side,scope,gapPct:Math.max(0,pct(gap)),spanPct:pct(lateral(side)?b.w:b.h),
        cost:gap+(1-overlap)*.03+(side==='above'?.025:0)+(scope==='pair'?0:.005)})
    }
  }
  return found
}
// Width or height of a clear strip adjacent to the entire object. A strip
// might be intentional breathing room. It is not proof a caption will fit.
function clearStrip(a,items){
  const limits={left:a.x,right:1-right(a),below:1-bottom(a)}
  for(const b of items){
    if(b===a||dx(a,b)*dy(a,b)>=area(b)*.99)continue
    for(const [side,gap,overlap] of directions(a,b)){
      if(side==='above'||overlap<=0)continue
      if(gap<0&&(side==='left'?b.x>=a.x:side==='right'?right(b)<=right(a):bottom(b)<=bottom(a)))continue
      limits[side]=Math.min(limits[side],Math.max(0,gap))
    }
  }
  const [side,space]=Object.entries(limits).sort((a,b)=>b[1]-a[1])[0]
  return {side,spanPct:pct(space)}
}
function measure(page,reference,aspect,needs,first,last){
  const objects=page.objects.sort(larger)
  if(!objects.length)return page.counters.background?'flattened':'empty'
  if(page.counters.background&&!objects.some(media)&&objects.length<3)return 'flattened'
  const visuals=objects.filter(b=>media(b)&&(area(b)>=.02||b.kind!=='picture'))
  if(!visuals.length&&objects.length<2)return 'sparse'
  if(!visuals.length&&objects.length>36)return 'complex'
  if(!objects.some(b=>area(b)>.014))return 'sparse'
  if(!objects.some(b=>b.kind==='heading')){
    const head=objects.find(b=>b.kind==='text'&&b.y<.14&&b.h<.17&&b.w>=.36)
    if(head)head.kind='heading'
  }
  const lead=visuals[0]||objects[0],next=visuals[1]||objects.find(b=>b!==lead&&b.kind!=='heading')
  const large=visuals.filter(b=>area(b)>=.32*area(lead))
  const pair=large.length===2?aligned(lead,next):null
  const bounds=envelope(objects),{centerPct,coveragePct,mask}=footprint(objects)
  const marginsPct={left:pct(bounds.x),top:pct(bounds.y),right:pct(1-right(bounds)),bottom:pct(1-bottom(bounds))}
  const target=pair?envelope([lead,next]):lead
  const nearby=visuals.length?neighboringText(lead,objects,'lead'):[]
  if(pair)nearby.push(...neighboringText(target,objects,'pair'))
  const requestedSide=side=>needs.includes('side')&&lateral(side)||needs.includes('below')&&side==='below'
  nearby.sort((a,b)=>Number(requestedSide(b.side))-Number(requestedSide(a.side))||a.cost-b.cost)
  const {region,cost,...note}=nearby[0]||{}
  const annotation=region?note:null
  const strip=!annotation&&visuals.length?clearStrip(target,objects):null
  const displaced=Math.abs(centerPct.x-50)>=7||(!pair&&visuals.length>0&&Math.abs(lead.x+lead.w/2-.5)>=.12)
  const kinds=new Set(visuals.map(b=>b.kind))
  const specific=needs.filter(k=>['chart','table','figure','diagram','equation'].includes(k))
  const kind=specific[0]==='figure'?'picture':specific[0]
  const pairFits=!!pair&&(specific.length!==1||lead.kind===kind&&next.kind===kind)
  const features={
    pair:pairFits,row:pairFits&&pair.axis==='row',column:pairFits&&pair.axis==='column',
    single:large.length===1&&(specific.length!==1||lead.kind===kind),compare:!!pair||kinds.has('table'),
    figure:kinds.has('picture'),chart:kinds.has('chart'),table:kinds.has('table'),
    equation:kinds.has('equation'),diagram:kinds.has('diagram'),evidence:!!visuals.length,
    note:!!annotation,side:lateral(annotation?.side),below:annotation?.side==='below',
    asymmetric:displaced,wide:visuals.length>0&&lead.w>=.68,
    tall:visuals.length>0&&aspect*lead.w/lead.h<=.85,opening:page.page===first,closing:page.page===last
  }
  const matched=needs.filter(k=>features[k]),missing=needs.filter(k=>!features[k])
  const fit=!needs.length?'browse':!missing.length?'match':matched.length?'partial':'unmatched'
  const relation=pair?.axis||(!visuals.length?'text':large.length>=3?'cluster':
    annotation?lateral(annotation.side)?'beside':'stack':large.length===2?'unequal':'single')
  const summarize=b=>b?{kind:b.kind,areaPct:pct(area(b))}:null
  const data={reference,page:page.page,fit,matched,missing,relation,lead:summarize(lead),secondary:summarize(next),
    pair,annotation,clearStrip:strip,centerPct,coveragePct,marginsPct,asymmetric:displaced,
    previousPct:null,nextPct:null,repeats:0}
  return {data,objects,lead,next,mask,aspect,region,
    family:[relation,lead.kind,annotation?.side,displaced].join('/'),
    order:[matched.length,Number(!page.counters.invalid),Number(!!annotation||!!pair),
      Number(visuals.length>0),Number(!features.opening&&!features.closing),-Math.max(0,objects.length-16)]}
}

function repeated(a,b){
  if(a.family!==b.family||Math.abs(a.aspect-b.aspect)>.1||a.data.fit!==b.data.fit||
    a.data.matched.join()!==b.data.matched.join()||a.data.secondary?.kind!==b.data.secondary?.kind)return false
  let similar=0,total=0
  for(let i=0;i<a.mask.length;i++)if(a.mask[i]||b.mask[i]){
    total++
    if(a.mask[i]===b.mask[i])similar++
  }
  return similar>=total*.85
}
// Only suppress recurring picture furniture at the outer edges. Repeated
// scientific evidence in the middle can be the subject of a multi-slide run.
function edgeKey(b){
  if(b.kind!=='picture')return null
  if(b.w>.88&&b.h<.18&&(b.y<.015||bottom(b)>.985))return b.y<.015?'top':'bottom'
  if(area(b)<.02&&(b.y<.08||bottom(b)>.91))return [b.x,b.y,b.w,b.h].map(n=>Math.round(n*30)).join(',')
  return null
}
function collect(deck,reference,needs,unique){
  const visible=deck.pages.filter(p=>p.skip!=='hidden'),sequence=[],valid=[]
  const counters={invalid:0,clipped:0,inherited:0,ignored:0,background:0,edge:0}
  const edges=new Map()
  for(const p of visible)for(const k of new Set(p.objects?.map(edgeKey))){
    if(k)edges.set(k,(edges.get(k)||0)+1)
  }
  for(const p of deck.pages){
    if(p.counters)for(const k of Object.keys(p.counters))counters[k]+=p.counters[k]
    if(p.objects)p.objects=p.objects.filter(b=>{
      if(edges.get(edgeKey(b))>=Math.max(3,visible.length*.5)){counters.edge++;return false}
      return true
    })
    const item=p.skip||measure(p,reference,deck.aspect,needs,visible[0]?.page,visible.at(-1)?.page)
    if(typeof item==='string'){sequence.push({page:p.page,skip:item});continue}
    const d=item.data
    const same=unique.find(b=>repeated(item,b))
    if(same)same.data.repeats++
    else unique.push(item)
    sequence.push({page:p.page,coveragePct:d.coveragePct,lead:d.lead.kind,repeat:!!same})
    valid.push(d)
  }
  for(let i=0;i<valid.length;i++){
    valid[i].previousPct=valid[i-1]?.coveragePct??null
    valid[i].nextPct=valid[i+1]?.coveragePct??null
  }
  const margins=valid.map(d=>d.marginsPct.left).sort((a,b)=>a-b)
  const left=margins[Math.floor(margins.length/2)]
  const near=margins.filter(v=>Math.abs(v-left)<=2).length
  const anchor=margins.length>=3&&near>=margins.length*.6?{leftPct:left,pages:near}:null
  return {reference,sequence,counters,anchor}
}
function choose(items,needs){
  const selected=[],seen=new Set()
  items.sort((a,b)=>{
    for(let i=0;i<a.order.length;i++)if(a.order[i]!==b.order[i])return b.order[i]-a.order[i]
    return 0
  })
  const max=items[0]?.data.matched.length
  // Put different solutions to the same problem beside each other first.
  for(let n=max;n>=0;n--){
    if(needs.length&&n===0&&max>0)continue
    const group=items.filter(v=>v.data.matched.length===n)
    for(const v of group)if(!seen.has(v.family)){selected.push(v);seen.add(v.family)}
    for(const v of group)if(!selected.includes(v))selected.push(v)
  }
  const exact=selected.filter(v=>v.data.fit==='match').length
  return selected.slice(0,!needs.length?10:max===0?2:exact?Math.min(10,exact+2):5)
}

const labelPairs={
  pair:['两区对齐','Aligned pair'],single:['单一主区','One dominant area'],compare:['对照或表格','Pair or table'],
  figure:['图片','Picture'],picture:['图片','Picture'],chart:['原生图表','Native chart'],table:['表格','Table'],
  equation:['公式','Equation'],diagram:['图解','Diagram'],evidence:['图、表或公式','Visual evidence'],
  note:['邻近文字','Adjacent text'],side:['侧注','Side note'],below:['下方','Below'],above:['上方','Above'],
  left:['左侧','Left'],right:['右侧','Right'],asymmetric:['偏置','Asymmetry'],wide:['宽幅主区','Wide focus'],
  tall:['竖向主区','Tall focus'],opening:['开场','Opening'],closing:['收尾','Closing'],heading:['题名区','Heading'],
  row:['横向对读','Across one row'],column:['纵向对读','Down one column'],text:['文字','Text'],
  cluster:['多组证据','Several regions'],beside:['图文并读','Notes alongside'],stack:['上下排图文','Notes above or below'],
  unequal:['一主一次','Unequal emphasis'],match:['可试排','Try this relation'],partial:['部分相符','Partial fit'],
  unmatched:['缺少所需结构','No structural match'],browse:['观察','Study'],hidden:['隐藏','Hidden'],complex:['过密','Dense'],
  flattened:['疑似整页图片','Possibly flattened'],empty:['缺少可读对象','No usable objects'],sparse:['结构不足','Too little structure']
}
function language(en){
  const L=(zh,eng)=>en?eng:zh
  const label=key=>labelPairs[key][en?1:0]
  const list=keys=>keys.map(label).join(' · ')
  return {L,label,list}
}

function guidance(d,{L,label}){
  const {lead,pair,annotation:a,clearStrip:s}=d
  let adapt,avoid
  if(pair&&lead.kind==='picture'&&d.secondary.kind==='picture'){
    adapt=pair.axis==='row'?
      L('把同一观察点放在接近的高度。若长条件名串到另一图下，改试上下排，各自紧跟说明。','Align corresponding details at a similar height. If labels run into the next image, try stacking with separate captions.'):
      L('让同一观察点沿竖直方向对齐。若细节需要更多高度，改试等高并排，保留原比例。','Align corresponding details vertically. If fine features need more height, try a row while preserving each aspect ratio.')
    avoid=L('取景、倍率或观察条件不同时，分别标明比例尺与条件，避免让人误读成同一尺度。','When framing, magnification or conditions differ, show separate scale bars and labels to prevent false equivalence.')
  }else if(pair){
    adapt=pair.axis==='row'?
      L('先对齐两图真正的读数基线。长轴名放不下时，把两图上下排，共用一条横轴。','Align the reading baselines. If axis labels collide, stack the panels with a shared horizontal scale.'):
      L('让同一横坐标在两图上下相接。若要比较轮廓，另试等高并排。','Line up corresponding x positions. Try equal heights side by side when comparing outlines.')
    avoid=L('单位、量程或观察条件不同，先分开标明。框一样大容易让人误以为尺度相同。','Equal frames suggest equal scales. Identify different units, ranges or conditions before placing panels together.')
  }else if(lead.kind==='table'){
    adapt=L('按最长行名定首列宽，把比较的两列移到一起。另试只留下改变判断的几行。','Size the first column for the longest label and put comparable values together. Try a second cut with only decisive rows.')
    avoid=L('听众只需要辨认趋势时，密表会拖慢扫读。改画趋势，原表留作备查。','A dense table slows down a trend reading. Plot the change and keep exact values for reference.')
  }else if(lead.kind==='equation'){
    adapt=L('把符号释义贴近首次出现的位置。长推导另试沿等号分行，给分式上下留空。','Keep definitions near first use. Try splitting a long derivation at equality signs with room for fractions.')
    avoid=L('缩小公式会先丢失上下标。若仍需来回找条件，把推导拆到下一页。','Subscripts disappear first when equations shrink. Move the derivation to another slide if conditions are hard to track.')
  }else if(lead.kind==='chart'){
    adapt=L('先试最长刻度和单位，把要读出的差值放在对应的两点旁。再比较整幅图加一句图下注。','Start with the longest tick and unit. Compare a direct label at the two readings with a full-width plot and a caption.')
    avoid=L('图例、误差范围或端点被压缩时，先撤掉旁栏，把变化写进页题。','Remove the side column if it squeezes the legend, uncertainty bounds or endpoints. State the change in the heading.')
  }else if(lead.kind==='diagram'){
    adapt=L('沿一个输入追到输出，把短标签放到发生变化的连线上。再试分两步揭示同一张图。','Trace one input to its output and label the changing link. Try revealing the same diagram in two passes.')
    avoid=L('并列条件没有先后时，别沿用有方向的流程。用共同基准对读。','Do not imply a sequence between parallel conditions. Put them against a shared baseline.')
  }else if(lead.kind==='picture'){
    adapt=d.asymmetric?
      L('让主图朝向要指认的细节，把条件放在另一侧。再试把说明移到图下，比较细节能否放大。','Let the picture lean toward the detail under discussion. Try moving the condition below it and enlarging the detail.'):
      L('先按原比例试放主图，直接标出一个观察点。另试整图与局部对照，保留比例尺。','Fit the image at its original aspect and mark one observation. Compare an overview and a detail with the scale bar intact.')
    avoid=L('关键细节靠边或各图取景不同时，别为对齐裁掉比例尺、边界或反例。','When framing differs or details sit near an edge, protect scale bars, boundaries and counterexamples from cropping.')
  }else{
    adapt=L('只留下一个主判断和改变它的条件。另试把条件移回证据旁，缩小预览再读一遍。','Keep one claim and the condition that changes it. Try moving that condition beside the evidence and read again at thumbnail size.')
    avoid=L('需要核对数据时，换成能读数的图表。不要把每句话都装进等大的框。','If the audience must verify numbers, show the data. Avoid placing every sentence in an equal box.')
  }
  if(d.relation==='cluster'){
    adapt=L('只留下回答同一问题的几组证据，共用图例。再试一张总览和一张关键局部。','Keep only regions that answer the same question and share a legend. Compare an overview with one decisive detail.')
    avoid=L('各区内容若不能共用尺度或图例，先分组再读。别用等分卡片凑齐数量。','Group panels by compatible scales and legends. Equal boxes can make unrelated evidence look comparable.')
  }
  const across=a?lateral(a.side):s&&lateral(s.side)
  const unit=across?L('页宽','slide width'):L('页高','slide height')
  const target=a?.scope==='pair'||(!a&&pair)?L('两区整体','the pair'):pair?L('其中一区','one panel'):L('主区','the lead')
  const spacing=a?L(
    `${target}${label(a.side)}有文字，间隔约为${unit}的 ${a.gapPct}%，文字区占${unit}的 ${a.spanPct}%。请核对它说明的对象。`,
    `${label(a.side)} of ${target} · gap ≈ ${a.gapPct}% of ${unit}, text band ≈ ${a.spanPct}%. Verify what this text describes.`):
    s?L(`未找到相邻说明。${target}${label(s.side)}的连续空带最深约为${unit}的 ${s.spanPct}%，含页边距。`,
      `No adjacent note detected. ${label(s.side)} of ${target}, the clear strip reaches ≈ ${s.spanPct}% of ${unit}, including the margin.`):
    L('未识别出可测的图文间距。','No measurable figure-to-text gap.')
  const balance=d.asymmetric?
    L('先保留偏置。若它引导视线从证据走向解释，移动文字比把主区拉回中央更有效。','Test the offset first. If it leads the eye from evidence to explanation, move the text before centering the main object.'):
    L('在缩略图上检查第一眼能否找到主角。几何居中也可能有一侧更抢眼。','At thumbnail size, check where the eye lands. A geometrically centered layout can still feel one-sided.')
  return {spacing,balance,adapt,avoid}
}

function contrast([a,b],{L}){
  if(!b||a.fit==='unmatched'||b.fit!==a.fit)return null
  if(a.pair&&b.pair&&a.pair.axis!==b.pair.axis)return L(
    '前两例分别横排和纵排。横排给每张图留出更大高度，纵排保留更多宽度。用最长的条件名试一次，再选能直接对读的方向。',
    'The first two examples use different axes. A row preserves height, a column gives labels more width. Test both with the longest condition label.')
  if(a.annotation&&b.annotation&&lateral(a.annotation.side)!==lateral(b.annotation.side))return L(
    '前两例把说明放在不同方向。先保持图的比例，试读最小的标记，再看把文字移到上下方能否多留出图宽。',
    'The first two examples place notes on different axes. Keep the image proportional and test whether moving notes above or below makes the smallest marks easier to read.')
  if(a.pair||b.pair)return L(
    '比较前两例时，先遮住说明。眼睛能否沿同一条线找到两个读数？若要上下反复寻找，优先对齐比较对象。',
    'Hide the notes in the first two studies. Can the eye find both readings along one line? If it has to hunt, align the two observations first.')
  const delta=Math.abs(a.lead.areaPct-b.lead.areaPct)
  if(delta>=5&&a.lead.kind===b.lead.kind)return L(
    `前两例的主区占比相差约 ${delta} 个百分点。换成同一份材料，检查放大主体后，必要条件是否仍能紧贴证据。`,
    `The first two lead areas differ by about ${delta} percentage points. Try the same material at each scale and check whether the conditions stay close to the evidence.`)
  return L('先对照前两例的文字位置。把最短的结论分别放进页题和证据旁，试读哪一种更少来回扫视。',
    'Compare the first two text placements. Try the short claim in the heading and beside the evidence. Which needs less backtracking?')
}

function wireframe(v,{L,label}){
  const width=640,height=Math.round(width/v.aspect),{x,y}=v.data.centerPct
  const grid=(n,length)=>Math.round(Math.round(n*50)*length/50)
  const draw=b=>{
    const X=grid(b.x,width),Y=grid(b.y,height)
    const w=Math.max(5,grid(right(b),width)-X),h=Math.max(4,grid(bottom(b),height)-Y)
    const lead=b===v.lead||v.data.pair&&b===v.next
    if(!media(b)){
      const band=b.kind==='heading'||lead,rows=band||h<10?1:h>height*.105?3:2
      return Array.from({length:rows},(_,i)=>{
        const line=Math.min(band?14:5,Math.max(2,Math.round(h/(rows*2))))
        return `<rect x="${X}" y="${Y+Math.round(h*(i+.5)/rows-line/2)}" width="${Math.round(w*(i===rows-1&&rows>1?.76:1))}" height="${line}" fill="${b===v.region?'#a95426':band?'#192d36':'#7e8e93'}"/>`
      }).join('')
    }
    const mark=b.kind==='picture'?`M0 0L${w} ${h}M0 ${h}L${w} 0`:
      b.kind==='table'?`M0 ${h/3}H${w}M0 ${2*h/3}H${w}M${w/2} 0V${h}`:
      b.kind==='chart'?`M${w*.2} ${h*.15}V${h*.8}H${w*.84}`:
      b.kind==='equation'?`M${w*.3} ${h*.4}H${w*.7}M${w*.3} ${h*.6}H${w*.7}`:''
    return `<g transform="translate(${X} ${Y})" stroke="${lead?'#236663':'#7c9397'}"><rect width="${w}" height="${h}" fill="${lead?'#c5ddd9':'#e4eae9'}" stroke-width="2"/><path d="${mark}" fill="none" opacity=".56"/></g>`
  }
  const desc=label(v.data.relation)+' · '+label(v.data.lead.kind)+' · '+L('重心','Center')+' '+x+'%, '+y+'%'
  const body=v.objects.filter(media).map(draw).join('')+v.objects.filter(b=>!media(b)).map(draw).join('')
  return `<svg class="wire" viewBox="0 0 ${width} ${height}" role="img" aria-label="${desc}"><title>${desc}</title>${body}<g transform="translate(${grid(x/100,width)} ${grid(y/100,height)})"><circle r="8" fill="white"/><path d="M-8 0H8M0 -8V8" stroke="#b03b1e" stroke-width="4"/></g></svg>`
}

const css=`
*{box-sizing:border-box}body{margin:0;background:#f9f8f4;color:#1c3038;font:16px/1.65 system-ui,"Microsoft YaHei",sans-serif}
main{max-width:1210px;margin:auto;padding:44px 5vw 68px}
h1,h2,h3,p,dl,figure{margin:0}h1,h2{font-family:Georgia,"Songti SC",SimSun,serif;line-height:1.22}
h1{font-size:clamp(32px,4.4vw,53px);margin:.38em 0}h2{font-size:26px;margin:28px 0 8px}
small,.quiet,figcaption{color:#52626a;font-size:14px}small{letter-spacing:.09em;font-weight:600}
header{padding-bottom:24px;border-bottom:2px solid}header p{max-width:62em}
b,dt,a{color:#165d5a}a{text-underline-offset:4px}
.key{margin-top:12px;font-size:14px}.key strong,.warn{color:#97351d}
.samples{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));column-gap:5%}
article{break-inside:avoid;border-top:1px solid #96a6a8;padding:18px 0 32px;scroll-margin:20px}
article:target{border-top:3px solid #9d4126}h3{font-size:21px;margin:4px 0 12px;line-height:1.4}
.wire{display:block;width:100%;max-height:410px;background:white;outline:1px solid #d8dcda}
figcaption{font-variant-numeric:tabular-nums;margin-top:9px}
article p,details,.sequence{margin-top:11px}dt{font-weight:600}dd{margin:0}
dl{display:grid;grid-template-columns:max-content 1fr;column-gap:16px;row-gap:9px;margin-top:14px}
summary{cursor:pointer;color:#265c60;font-weight:600}.sequence{margin-bottom:15px;break-inside:avoid}
.strip{display:flex;align-items:end;gap:2px;height:56px;border-bottom:1px solid #b0bcb8;margin:6px 0;overflow-x:auto}
.strip>*{display:block;min-width:1px;width:38px;background:#759d99}.strip a{background:#1b5e59}
.strip .repeat{background:#9aaba9}.strip .skip{background:#d2d3d1}
.strip a:focus,.strip a:hover{background:#a53d21}footer{border-top:1px solid #96a6a8;padding-top:15px}
@media(max-width:760px){main{padding:26px 5vw}.samples{grid-template-columns:1fr}.strip{gap:1px}dl{column-gap:10px}}
@media print{body{background:white;font-size:11pt}main{padding:0}.wire,.strip{print-color-adjust:exact}article{break-inside:avoid}details{display:none}}
`
const anchor=d=>'r'+d.reference+'p'+d.page
function render(report,picks,locale){
  const {L,label,list}=locale,{summary,examples,intent}=report
  const source=d=>L(`参考 ${d.reference} · 第 ${d.page} 页`,`Reference ${d.reference} · Slide ${d.page}`)
  const pages=new Set(examples.map(anchor))
  const rhythm=report.references.map(r=>{
    const bars=r.sequence.map(s=>{
      const d={reference:r.reference,page:s.page},id=anchor(d)
      const title=source(d)+' · '+(s.skip?label(s.skip):label(s.lead)+' '+s.coveragePct+'%')
      const open=pages.has(id)?'a href="#'+id+'"':'span'
      return `<${open} title="${title}" class="${s.skip?'skip':s.repeat?'repeat':''}" style="height:${Math.max(5,s.coveragePct||0)}%"></${open==='span'?'span':'a'}>`
    }).join('')
    const a=r.anchor
    const stable=a?L(`${a.pages} 页的左边距接近 ${a.leftPct}%（相差不超过 2 个百分点）。`,
      `${a.pages} slides have left margins within two percentage points of ${a.leftPct}%.`):
      L('没有足够证据认定左边距连续稳定。','No clear recurring left margin.')
    const c=r.counters
    const detail=[['background','略去整页图','Full images omitted'],['edge','略去重复边图','Edge images omitted'],
      ['invalid','跳过异常位置','Invalid regions'],['clipped','裁到页内','Clipped'],['inherited','继承位置','Inherited']]
      .filter(([key])=>c[key]).map(([key,zh,en])=>L(zh,en)+' '+c[key]).join(' · ')
    return `<div class="sequence"><b>${L('参考','Reference')} ${r.reference}</b>　${stable}<div class="strip">${bars}</div><p class="quiet">${detail}</p></div>`
  }).join('')
  const studies=examples.map((d,i)=>{
    const {centerPct:c,marginsPct:m,guide:g}=d
    const role=label(d.lead.kind)+' '+d.lead.areaPct+'%'+(d.secondary?' · '+label(d.secondary.kind)+' '+d.secondary.areaPct+'%':'')
    const topic=d.relation==='text'?L('文字层次','Text hierarchy'):label(d.relation)
    const fit=`<span class="${d.missing.length?'warn':''}">${label(d.fit)}</span>`
    const fitText=d.missing.length?`<p class="warn">${L('未见所需结构','Missing')} · ${list(d.missing)}</p>`:''
    const gap=d.pair?L(`两区间隔约为${d.pair.axis==='row'?'页宽':'页高'}的 ${d.pair.gapPct}%。`,
      `The gap between regions is ≈ ${d.pair.gapPct}% of slide ${d.pair.axis==='row'?'width':'height'}. `):''
    const sequence=[d.previousPct,d.coveragePct,d.nextPct].map(n=>n===null?'—':n+'%').join(' → ')
    const repeats=d.repeats?L(`另有 ${d.repeats} 页近似。`,`${d.repeats} similar slide(s).`):''
    return `<article id="${anchor(d)}"><small>${source(d)}　${fit}</small><h3>${topic}　${role}</h3>
      <figure>${wireframe(picks[i],locale)}<figcaption>
      ${L('重心','Center')} (${c.x}%, ${c.y}%)　${L('边距 左 / 上 / 右 / 下','Margins L / T / R / B')} · ${m.left}% / ${m.top}% / ${m.right}% / ${m.bottom}%<br>
      ${L('前页、本页、后页的覆盖率','Coverage before, here, after')} · ${sequence}　${repeats}</figcaption></figure>
      ${fitText}<p>${gap}${g.spacing}</p>
      <dl><dt>${L('试排','Try')}</dt><dd>${g.adapt}</dd><dt>${L('慎用','Avoid')}</dt><dd>${g.avoid}</dd></dl>
      <details><summary>${L('怎样检查重心','Check the balance')}</summary><p>${g.balance}</p></details></article>`
  }).join('')
  const intro=!intent.length?L('按不同图文关系浏览。先写自己的判断，再挑两种读法试排。','Browse different relationships. Write your claim first, then try two reading orders.'):
    summary.matches?L(`${summary.matches} 个示例符合所列结构条件。先比较它们如何分配空间，再换成自己的证据。`,
      `Structural matches shown · ${summary.matches}. Compare how the examples use space, then test your own material.`):
      L('没有完全相符的例子。下方只供对照，先补齐所需证据。','No full match. Use the contrasts below to identify what is missing.')
  const title=L('从参考稿读出图文主次','How a slide directs attention')
  return `<!doctype html><html lang="${report.language}"><head><meta charset="utf-8">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
  <meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><style>${css}</style></head>
  <body><main><header><small>PPT BREEZE　/　LAYOUT STUDY</small><h1>${title}</h1>
  <p><b>${list(intent)||L('结构浏览','Structure survey')}</b>　${intro}</p>
  <p class="key">${L('青色为图、表或公式，线条为文字，棕色标出可能的说明。','Teal marks visuals and formulas, lines show text, brown marks a possible note. ')}<strong>＋</strong> ${L('标出几何重心。线框取整，不显示原文和原图。','marks the geometric center. Frames are rounded. Source content is omitted.')}</p></header>
  <details${summary.references===1?' open':''}><summary>${L('查看翻页时的疏密变化','Review rhythm across slides')} · ${summary.references} ${L('份参考稿',summary.references===1?'reference':'references')}</summary><p class="quiet">${L('按原顺序显示对象外框的覆盖率，重叠只算一次。深色柱可跳到下方案例。','Bar height shows box coverage in slide order, counting overlaps once. Dark bars link to the studies below.')}</p>
  ${rhythm}<p class="quiet">${L(`共 ${summary.pages} 页，隐藏 ${summary.hidden} 页，略过 ${summary.filtered} 页，合并近似版面 ${summary.repeated} 页。`,
    `${summary.pages} slides · ${summary.hidden} hidden · ${summary.filtered} filtered · ${summary.repeated} similar layouts collapsed.`)}</p></details>
  <section><h2>${L('并排看，再换一种排法','Compare and adapt')}</h2>
  ${report.contrast?`<p style="margin-bottom:16px">${report.contrast}</p>`:''}
  <div class="samples">${studies||L('没有可比的内部结构。请换用保留独立文字和图形对象的演示稿。','No comparable structure. Try a deck with separate text and figure objects.')}</div></section>
  <footer class="quiet">${L('外框面积按整页计，重心从左上角量起。示意不反映颜色、实际字形、动画或图内内容。请回到原页验证图注归属和留白意图。参考编号按输入顺序，保留在本地。','Areas refer to the full canvas. Centers start at the top left. Boxes omit colors, glyphs, animations and image contents. Confirm annotations and deliberate whitespace on the original slide. Reference numbers follow input order. Keep these studies local.')}</footer>
  </main></body></html>`
}

function local(name){
  if(typeof name!=='string'||!name.trim()||/^[/\\]{2}|[\u0000-\u001f]/.test(name)||
    name.replace(/^[a-zA-Z]:[/\\]/,'').includes(':'))throw Error('请使用本地文件和目录。')
  return path.resolve(name)
}
async function loadFile(file){
  const info=await fs.lstat(file)
  if(!info.isFile()||info.isSymbolicLink()||info.size>25*1024*1024)throw Error()
  const handle=await fs.open(file,'r')
  let bytes
  try{
    const stat=await handle.stat()
    if(!stat.isFile()||stat.size!==info.size||info.ino!==stat.ino||info.dev!==stat.dev)throw Error()
    bytes=Buffer.alloc(stat.size)
    for(let at=0;at<bytes.length;){
      const result=await handle.read(bytes,at,bytes.length-at,at)
      if(!result.bytesRead)throw Error()
      at+=result.bytesRead
    }
  }finally{await handle.close()}
  return readLayout(bytes,lib.JSZip)
}
export async function studyLayout({inputs,output,intent=''}={}){
  if(!Array.isArray(inputs)||!inputs.length||inputs.length>8||typeof intent!=='string'||intent.length>500)throw Error(usage)
  const dest=local(output)
  const needs=requested(intent),unique=[],references=[]
  const english=/[A-Za-z]/.test(intent)&&!/[\u3400-\u9fff]/.test(intent)
  const locale=language(english)
  let pages=0
  for(const [i,name] of inputs.entries()){
    const file=local(name)
    if(path.extname(file).toLowerCase()!=='.pptx')throw Error('只接受 .pptx 演示稿。')
    let deck
    try{deck=await loadFile(file)}
    catch{throw Error('无法安全读取第 '+(i+1)+' 份参考稿。请检查文件、内部引用、宏、加密和大小限制（每份 25 MiB、250 页）。')}
    pages+=deck.pages.length
    if(pages>500)throw Error('每次合计最多 500 页，请分批处理。')
    references.push(collect(deck,i+1,needs,unique))
  }
  const picks=choose(unique,needs)
  const examples=picks.map(({data})=>({...data,guide:guidance(data,locale)}))
  const sequence=references.flatMap(r=>r.sequence)
  const summary={references:references.length,pages,hidden:sequence.filter(s=>s.skip==='hidden').length,
    filtered:sequence.filter(s=>s.skip&&s.skip!=='hidden').length,repeated:sequence.filter(s=>s.repeat).length,
    examples:examples.length,matches:examples.filter(d=>d.fit==='match').length}
  const report={version:1,language:english?'en':'zh-CN',intent:needs,summary,references,contrast:contrast(examples,locale),examples}
  const html=render(report,picks,locale)
  try{
    await fs.mkdir(path.dirname(dest),{recursive:true})
    await fs.mkdir(dest,{mode:0o700})
    const options={flag:'wx',mode:0o600}
    await fs.writeFile(path.join(dest,'study.json'),JSON.stringify(report,null,2)+'\n',options)
    await fs.writeFile(path.join(dest,'index.html'),html,options)
  }catch(error){
    throw Error(error.code==='EEXIST'?'目标已存在，请换一个新目录。':'无法写入结果，请检查新目录和可用空间。')
  }
  return report
}
export async function runStudy(args){
  const paths=[...args]
  if(paths.length===1&&['-h','--help','help'].includes(paths[0])){console.log(usage);return}
  const index=paths.indexOf('--intent')
  let intent=''
  if(index!==-1){
    if(index!==paths.length-2||!paths.at(-1)?.trim()||paths.at(-1).startsWith('--'))throw Error(usage)
    intent=paths.pop();paths.pop()
  }
  if(paths.length<2||paths.some(p=>p.startsWith('--')))throw Error(usage)
  const output=paths.pop()
  const report=await studyLayout({inputs:paths,output,intent})
  console.log(JSON.stringify(report.summary,null,2))
  return report
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  runStudy(process.argv.slice(2)).catch(error=>{console.error('ppt-breeze  '+error.message);process.exitCode=1})
}
