import {units} from './model.mjs'
import {mathFrame} from './equation-office.mjs'

// Compare a pair of like-sized evidence blocks. The rendered bounds are only
// a cue for a second look. They cannot tell us where a bitmap's data lie.
const right=v=>v.x+v.w
const bottom=v=>v.y+v.h
const middle=v=>v.y+v.h/2
const centre=v=>v.x+v.w/2
const ratio=(a,b)=>Math.min(a,b)/Math.max(a,b)
const large=v=>v.w>=260&&v.h>=140

// Repeated column positions and numeric rows distinguish a text-built table
// from a caption, a staggered explanation, or two columns of prose.
function textTable(cells,minRows=4){
  const rows=[]
  for(const v of cells.slice().sort((a,b)=>middle(a)-middle(b))){
    if(!rows.length||middle(v)-middle(rows.at(-1)[0])>8)rows.push([])
    rows.at(-1).push(v)
  }
  const aligned=(a,b)=>a.length===b.length&&a.every((v,i)=>
    Math.abs(centre(v)-centre(b[i]))<18||Math.abs(v.x-b[i].x)<12||Math.abs(right(v)-right(b[i]))<12)
  for(const row of rows)row.sort((a,b)=>a.x-b.x)
  for(const [i,head] of rows.entries()){
    if(head.length<2)continue
    let j=i+1
    while(j<rows.length&&aligned(head,rows[j])&&rows[j].some(v=>/[0-9０-９]/.test(v.raw)))j++
    if(j-i<minRows)continue
    const grid=rows.slice(i,j).flat()
    const x=Math.min(...grid.map(v=>v.x)),y=Math.min(...grid.map(v=>v.y))
    return {type:'table',x,y,w:Math.max(...grid.map(right))-x,h:Math.max(...grid.map(bottom))-y}
  }
  return null
}
// Count the reading task, including mirrored layouts and native equations.
// A legend, an inset or a second panel is not a column of interpretation.
const sideArt=new Set(['picture','table','interval','chart','sketch','lattice','relations'])
const peripheral=new Set(['Title','Subtitle','Source','Page number','Kicker','Legend','Caption','Axis title'])
export function sideReading(nodes){
  const plots=nodes.filter(v=>sideArt.has(v.type)&&large(v))
  if(plots.length!==1)return
  const plot=plots[0],left=centre(plot)<640
  const gap=v=>left?v.x-right(plot):plot.x-right(v)
  const side=nodes.filter(v=>(v.type==='equation'||v.type==='text'&&!peripheral.has(v.name)&&!v.fill&&v.w>=100)&&
    gap(v)>=-1&&middle(v)>=plot.y&&middle(v)<=bottom(plot))
  if(!side.length||textTable(side.filter(v=>v.type==='text'),3))return
  const linked=nodes.some(v=>v.type==='rule'&&v.arrow||v.type==='legend')
  if(linked||plot.type==='table'||side.length>4)return {detached:false}
  // Look at ink rather than the generous alignment box around a short value.
  const readings=side.filter(v=>/^\s*[≈~+−±<>≤≥-]*\d[\d.,\s×+−±^_{}%‰–-]*(?:\p{L}{1,7})?\s*$/u.test(v.raw))
  if(readings.length!==2||side.some(v=>v.lines?.length>1))return {detached:false}
  const [a,b]=readings
  const distance=v=>{
    if(v.type==='equation')return gap(v.tree?mathFrame(v):v)
    const room=Math.max(0,v.w-units(v.raw)*v.fs)
    const inward=v.align==='center' ? .5 : Number((v.align==='right')===left)
    return gap(v)+room*inward
  }
  const size=Math.max(a.fs,b.fs)
  return {detached:Math.abs(middle(a)-middle(b))>size*3&&ratio(a.fs,b.fs)>.9&&
    a.color===b.color&&Math.min(distance(a),distance(b))>size*3}
}
function includeHeading(v,labels){
  if(!['picture','chart'].includes(v.type))return v
  // A separately typeset axis title can sit over the plot. Do not fold
  // unrelated text or the pair of independent findings below into it.
  const head=labels.find(t=>v.y-bottom(t)>=-1&&v.y-bottom(t)<=26&&
    t.w<=v.w*1.1&&t.h<=52&&Math.abs(centre(t)-centre(v))<=v.w*.12)
  return head?{...v,y:head.y,h:bottom(v)-head.y}:v
}
// Match a condition to the displayed expression directly beneath it. A
// deliberate display equation on its own, a variable key or an axis legend
// should not inherit an unrelated text size.
function reviewExplanations(nodes,labels,figures,report){
  const parts=labels.filter(n=>n.name!=='Title'&&!n.fill&&n.w>=160)
  const math=nodes.filter(n=>n.type==='equation'&&n.w>=120&&/[=≈≃≡∝<>≤≥]/u.test(n.raw))
  const readings=parts.filter(n=>n.role==='number'&&/^\s*[+−±≈~<>=-]*\d/u.test(n.raw))
  if(!math.length&&!readings.length)return
  const anchor=n=>n.align==='center'?centre(n):n.align==='right'?right(n):n.x
  const same=(a,b)=>a.align===b.align&&Math.abs(anchor(a)-anchor(b))<=22&&ratio(a.w,b.w)>.58
  const divider=(t,e)=>nodes.some(n=>n.type==='rule'&&Math.abs(n.y2-n.y)<=2&&n.y>=bottom(t)&&n.y<=e.y&&
    Math.min(right(t),Math.max(n.x,n.x2))-Math.max(t.x,Math.min(n.x,n.x2))>=Math.min(e.w,t.w)*.5)
  const contextual=({t,e})=>figures.some(f=>(right(f)<=e.x+1||right(e)<=f.x+1)&&
    middle(e)>=f.y&&middle(e)<=bottom(f))||parts.some(v=>v!==t&&v!==e&&same(v,e)&&
    v.y>=bottom(e)-1&&v.y-bottom(e)<=Math.min(108,e.fs*2.75)&&!divider(e,v))
  const pairs=[]
  for(const e of [...math,...readings]){
    if(e.fs<28)continue
    const choice=parts.filter(t=>!['number','mono','math'].includes(t.role)&&t.lines?.length===1&&
      (/\p{Script=Han}{2}/u.test(t.raw)||(t.raw.match(/\p{L}/gu)||[]).length>=3)&&same(t,e)&&e.y-bottom(t)>=-1&&e.y-bottom(t)<=Math.min(52,1.5*t.fs))
      .sort((a,b)=>bottom(b)-bottom(a))
    const t=choice[0]
    if(!t||e.fs-t.fs<7||t.fs/e.fs>.78||divider(t,e))continue
    if(nodes.some(v=>v!==t&&v!==e&&v.type!=='rule'&&middle(v)>bottom(t)&&middle(v)<e.y&&right(v)>t.x&&v.x<right(t)))continue
    pairs.push({t,e})
  }
  // A lone dramatic contrast needs stronger evidence than a repeated pattern.
  const hit=pairs.find(p=>p.t.fs/p.e.fs<=.67&&contextual(p))||
    pairs.find(({t,e})=>pairs.some(p=>p.t!==t&&same(p.e,e)&&Math.abs(p.t.fs-t.fs)<=2))
  if(hit){
    const {t,e}=hit,kind=e.type==='equation'?'公式':'读数'
    report('explanation-scale',kind+'与说明','「'+t.raw.slice(0,44)+'」约 '+Math.round(t.fs)+'，下方'+kind+'约 '+Math.round(e.fs)+' 设计像素。',
      '如果这行说明界定了对象或条件，听众可能只读到结果。','把说明和结果一起缩小看。先试放大说明或收短措辞，再检查行长和分式间距。独立推导和刻意放大的读数可保留。')
  }
  // Count the equation in a mixed column. Ordinary two-level rows and
  // several stable pairs of variable / definition are deliberately quiet.
  for(const eq of math){
    const stack=[...parts,...math].filter(v=>same(v,eq)&&Math.abs(middle(v)-middle(eq))<255)
      .sort((a,b)=>middle(a)-middle(b))
    if(stack.length<4||!stack.some(v=>readings.includes(v)))continue
    if(stack.some((v,i)=>i&&(v.y<bottom(stack[i-1])-1||v.y-bottom(stack[i-1])>86||divider(stack[i-1],v))))continue
    const sizes=stack.map(v=>Math.round(v.fs))
    if(new Set(stack.map(v=>v.color)).size<3||new Set(sizes).size<3||Math.max(...sizes)-Math.min(...sizes)<10)continue
    report('column-rhythm','公式所在栏的层级','把公式算在内，同一栏从上到下的字号约为 '+sizes.join('、')+'，用了至少三种文字颜色。',
      '定义、结果和解释可能被看成互不相关的几条信息。','试把定义和结果连成一组。保留一个主要落点，移走重复解释。区分实验组的颜色和必要条件要保留。')
    return new Set(stack)
  }
}
// Read a column from top to bottom. Compare relationships, not total blank
// area: a narrow seat map, for instance, needs its empty aisle.
export function reviewColumns(slide,nodes,report){
  if(slide.kind!=='spread')return
  const labels=nodes.filter(v=>v.type==='text'&&['Title','Annotation','Subtitle'].includes(v.name)&&v.w>=142)
  const part=v=>slide.parts[v.partIndex]
  const align=(a,b)=>Math.abs(a.x-b.x)<28&&Math.abs(middle(b)-middle(a))>8
  const figures=nodes.filter(v=>['chart','interval','picture','table','sketch'].includes(v.type)&&large(v))
  const members=labels.filter(v=>v.w>=220&&v.align==='left'&&!v.fill)
  const mixedColumn=reviewExplanations(nodes,labels,figures,report)
  const seen=new Set()
  for(const first of members){
    if(seen.has(first))continue
    const col=members.filter(v=>v===first||!seen.has(v)&&align(first,v)&&ratio(first.w,v.w)>.58).sort((a,b)=>a.y-b.y)
    col.forEach(v=>seen.add(v))
    const sizes=col.filter(v=>v.name!=='Title').map(v=>Math.round(v.fs))
    const changes=sizes.filter((n,j)=>j&&Math.abs(n-sizes[j-1])>=2).length
    if(sizes.length>=5&&!col.some(n=>mixedColumn?.has(n))&&new Set(sizes).size>=4&&changes>=3&&Math.max(...sizes)-Math.min(...sizes)>=8)
      report('column-rhythm','同栏的字号变化','从上往下约为 '+sizes.join('、')+' 设计像素。','连续切换字号可能让结果和说明争夺视线。','先删掉读了也不改变理解的小标签。再把相同任务的句子统一成一个字号，只留一个主要落点。')
    const bridge=col.find((v,j)=>j>0&&j<col.length-1&&v.lines.length===1&&v.fs<=26&&
      Math.min(col[j-1].fs,col[j+1].fs)>1.3*v.fs&&col[j+1].y-bottom(col[j-1])<175&&part(v)?.tone==='muted')
    if(bridge)report('small-bridge','两段大字之间','「'+bridge.raw.slice(0,52)+'」比上下两段都小。','这行字可能打断原本连贯的对话或判断。','遮住再读。若信息不变就删掉或移入备注。关键条件请直接写进判断或相邻的表头。')
  }
  // Three or more compact row identifiers sharing a distant outside edge.
  // Skip quantities, decimal columns, header keys and seat maps built on a grid.
  const codes=labels.filter(v=>v.name!=='Title'&&v.align!=='center'&&/^(?:[A-Z]{1,3}\d{1,4}|\d{1,4}[A-Z]{1,3})$/.test(v.raw)&&v.w>=v.fs*4)
  for(const code of codes){
    const column=codes.filter(v=>Math.abs(centre(code)-centre(v))<8&&v.align===code.align&&
      labels.some(a=>right(a)<=v.x+2&&a.w>=140&&Math.abs(middle(a)-middle(v))<10&&a.w+v.w>=385))
    if(column.length<3)continue
    report('identifier-gap','表格中的短编号','同列至少有三个短编号贴在宽列一边。','视线可能越过大片空白才能把名称和编号配对。','把整列靠近名称，再将列名和编号居中对齐。金额、测量值等仍按读数对齐。')
    break
  }
  // Quiet captions beside free-standing display art are easy to mistake
  // for a unit, instruction or takeaway. Do not erase meaning by guessing.
  const art=nodes.filter(v=>v.type==='picture'&&v.w>=250&&v.h>=90)
  const backdrop=art.length||figures.length||nodes.filter(n=>n.type==='rule').length>=5
  const aside=labels.find(v=>v.name==='Annotation'&&v.fs<=23&&v.align==='center'&&v.lines.length===1&&
    v.w>=320&&part(v)?.tone==='muted'&&(v.y<128||v.y>575||art.some(f=>Math.abs(centre(v)-centre(f))<48&&Math.abs(v.y-bottom(f))<55))&&
    !labels.some(n=>n!==v&&n.align===v.align&&Math.abs(n.y-v.y)<12))
  if(aside&&backdrop&&!slide.parts.some(p=>['lattice','key','deltas'].includes(p.type)))
    report('aside-owner','图外的小字','「'+aside.raw.slice(0,64)+'」单独落在图解或图像附近。','听众可能猜不出它是坐标单位、读图提示还是旁白。','试着遮住它。重复画面的旁白可以删。坐标量和单位贴回对应的轴，必要提示直接放进讲解句。')
  if(!figures.length)return
  for(const f of figures){
    const isLeft=centre(f)<640
    const side=members.filter(v=>v.name!=='Title'&&v.w>240&&v.lines.length>1&&
      (isLeft?v.x>=right(f)-1:right(v)<=f.x+1)&&v.y>=f.y-36&&v.y<bottom(f)+4)
    if(side.length<2)continue
    const ref=side.sort((a,b)=>bottom(b)-bottom(a))[0],last=bottom(ref)
    const next=labels.filter(v=>v.y>last&&v.fs>=ref.fs&&v.w>=280&&
      (align(ref,v)||v.x<centre(ref)&&right(v)>centre(ref)||v.y>bottom(f)&&v.w>720))
      .sort((a,b)=>a.y-b.y)[0]
    if(!next||next.y-last<112||nodes.some(v=>v.type!=='rule'&&v.y<next.y-2&&bottom(v)>last+2&&v.x<right(ref)&&right(v)>ref.x))continue
    report('separated-result','图旁说明与下方读数','说明结束到下一组文字约隔 '+Math.round(next.y-last)+' 设计像素。','两处文字若在回答同一问题，读者可能漏掉结果。','先试把结论接在对应说明后面。若是分步揭示、全页小结或有意停顿，可保留距离。')
    break
  }
}

export function balanceReview(s,plan){
  if(s.kind!=='spread'||s.parts?.some(v=>v.type==='deltas'))return null
  const nodes=plan.nodes
  const main=nodes.filter(v=>['picture','table','chart','interval'].includes(v.type)&&large(v))
  if(!main.length||main.length>2||!main.some(v=>v.type!=='table'))return null
  const labels=nodes.filter(v=>v.type==='text'&&['Annotation','Panel heading'].includes(v.name))
  if(main.length===1){
    const plot=main[0]
    const opposite=centre(plot)>640?v=>right(v)<=plot.x:v=>v.x>=right(plot)
    const table=textTable(labels.filter(opposite))
    if(!table||!large(table))return null
    main.push(table)
  }
  const [a,b]=main.sort((a,b)=>a.x-b.x).map(v=>includeHeading(v,labels))
  const shared=Math.min(bottom(a),bottom(b))-Math.max(a.y,b.y)
  if(right(a)>b.x||centre(a)>=640||centre(b)<=640||ratio(a.w,b.w)<.54||
    ratio(a.h,b.h)<.6||shared<Math.min(a.h,b.h)*.62)return null
  const delta=middle(b)-middle(a)
  if(Math.abs(delta)<40)return null
  const paired=a.type==='table'||b.type==='table'
  // A shared top or baseline is often the intended alignment for images of
  // different proportions. Don't turn that into a centering requirement.
  if(!paired&&(Math.abs(a.y-b.y)<6||Math.abs(bottom(a)-bottom(b))<6))return null
  const noun=v=>v.type==='table'?'表':'图'
  return {
    where:paired?'并排的表格与图':'两幅并排的图',
    evidence:'按排版外框估算，左'+noun(a)+'中心比右'+noun(b)+'中心'+(delta>0?'高':'低')+'约 '+Math.round(Math.abs(delta))+' 像素（画布宽 1280 像素）。',
    impact:paired?'横向对读时可能看串行。图例和轴标题也会影响图框中心的位置。':'视线从一幅图移到另一幅图时，可能要重新找比较位置。',
    fix:paired?'先确认错落是否有意。若表行对应图中数据点，保持逐行对齐，优先调整轴标题、图注或图内留白。':'先看两图的比较位置和图注，保留有意的错落。若视线跳动明显，可微调两图后再看缩略图。'
  }
}
