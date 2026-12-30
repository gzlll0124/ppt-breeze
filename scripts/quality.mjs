import {reviewTurns} from './page-turns.mjs'
import {figureScopeReview} from './figure-evidence.mjs'
import {inPageReview} from './in-page-review.mjs'
import {readingBox,coverPair,figureBox,rightColumn} from './ink.mjs'
import {intervalMetrics} from './interval-ink.mjs'
import {runningText} from './prose.mjs'
// Review is read-only. Repair is intentionally narrow: no inferred data,
// re-authored claims, replaced artwork, or deck-wide restyling.
import {normalize,normalizeSlide,units} from './model.mjs'
import {layerPass} from './layers.mjs'
import {sequenceReview,titleList} from './sequence.mjs'
import {reviewBrief,splitReview,briefText,trackFor} from './art-direction.mjs'
import {balanceReview} from './balance.mjs'
import {colors} from './colors.mjs'
import {seriesLabelColor} from './series-plan.mjs'
import {layoutSlide,inspectPage} from './layout.mjs'
import {editorialReview,sameStatement} from './editor.mjs'
import {comparisonProblems,bandStatus} from './comparisons.mjs'

const severity=['P0','P1','P2','P3']

// Look only at a short label beside the head of a horizontal arrow.
// Keep this advisory. A teaching sequence can legitimately repeat an answer.
function answerEcho(s){
  const text=s.parts.filter(p=>p.type==='text'&&p.text)
  if(!text.length)return false
  const tokens=v=>v.normalize('NFC').toLowerCase().match(/[\p{L}\p{N}]+/gu)||[]
  for(const {type,arrow,rect:[x,y,u,v]} of s.parts){
    if(type!=='line'||!arrow||u-x<64||Math.abs(y-v)>24)continue
    for(const dst of text){
      const [dx,dy,,dh]=dst.rect,words=tokens(dst.text)
      const han=words.length===1&&/^\p{Script=Han}{1,8}$/u.test(words[0])
      if(words.length!==1||(!han&&words[0].length<2)||words[0].length>20||!/\p{L}/u.test(words[0])||
        /^(?:[kcmnµu]?[mgsl]|[kmg]?hz|ms|fps|mmhg|kb|mb|gb|tb|nm|pt|px|db)$/i.test(words[0])||
        dst.text.length>words[0].length+2||dx<u-12||dx-u>56||v<dy-6||v>dy+dh+6)continue
      if(text.some(src=>{
        const [sx,sy,sw,sh]=src.rect,options=tokens(src.text)
        return src!==dst&&sx<x&&x<=sx+sw+50&&y>=sy-6&&y<=sy+sh+6&&
          (options.length>=2&&options.includes(words[0])||han&&/[“”「」‘’"']/u.test(src.text)&&src.text.includes(words[0])&&src.text.length>words[0].length+2)
      }))return true
    }
  }
  return false
}

// Match the half-point rounding of the PowerPoint writer. Titles can include
// mixed runs. Preserve the displayed order, without logging any of the text.
function titlePoints(title){
  if(!title)return []
  const sizes=title.runs?.flat().filter(v=>v.text?.trim()).map(v=>v.fs??title.fs)??[]
  return [...new Set((sizes.length?sizes:[title.fs]).map(v=>Math.round(v*1.5)/2))]
}

const brief=x=>String(x).replace(/\s+/g,' ').trim().slice(0,170)
function manual(items,n){
  if(!Array.isArray(items)||items.length>500)throw Error('观众审阅须为不超过 500 条的数组')
  return items.map(x=>{
    const keep=x?.action==='keep',track=x?.track??'logic'
    if(!['logic','art'].includes(track)||!['keep','revise'].includes(x?.action??'revise'))throw Error('审阅 track 应为 logic 或 art，action 选 keep 或 revise')
    if(!x||!Number.isInteger(x.page)||x.page<1||x.page>n||(!keep&&!severity.includes(x.priority))||!(keep?['where','evidence','impact']:['where','evidence','impact','fix']).every(k=>typeof x[k]==='string'&&x[k].trim()&&x[k].length<500))throw Error('审阅请填写有效页号、优先级、位置、观察、影响和改法')
    const note={page:x.page,track,where:x.where,evidence:x.evidence,impact:x.impact,source:track==='art'?'视觉审阅':'观众审阅',code:'human'}
    if(keep)return {...note,action:'keep'}
    return {...note,priority:x.priority,fix:x.fix}
  })
}
export function critique(input,firstLook=[],spec=undefined){
  const d=normalize(input),t=colors(d)
  const comments=manual(firstLook,d.slides.length),metrics=[],rendered=[]
  const findings=comments.filter(c=>c.action!=='keep'),preserve=comments.filter(c=>c.action==='keep')
  for(const f of layerPass(d).findings)findings.push({page:f.page,priority:f.block?'P0':(f.priority??'P2'),source:'内容分层',code:f.code,where:f.field,evidence:f.text,impact:f.impact??(['anchor','scope'].includes(f.code)?'容易把两个不同的比较读成同一个结论。':'会分散对主要发现的注意力。'),fix:f.fix})
  for(const [i,s] of d.slides.entries()){
    const report=(priority,code,where,evidence,impact,fix,auto=false)=>findings.push({page:i+1,priority,code,where,evidence,impact,fix,auto,source:'结构检查'})
    const facts=comparisonProblems(s)
    for(const problem of facts)report('P0','arithmetic','比较结论',problem,'口头结论和实际数据可能相反。','比对原表的两个端点、方向、单位和标题。')
    if((s.rows||s.chart||s.metric||s.comparisons?.length)&&!s.cite&&!s.link)
      report('P1','source','数据来源','该页缺少可追溯的表号或链接。','读者无法复查量纲、来源和条件。','补充一手来源。模拟或演示值请标明。')
    if(s.chart?.type==='interval'){
      const c=s.chart
      if(!c.rowTitle)report('P1','row-title','点图行名','横轴和行名未分开标识。','读者可能把区间当成纵向的范围。','将指标名放到横轴下方，行名对齐类别。',true)
      if(c.errors&&!c.errorLabel)report('P2','error-meaning','误差棒','图内未说明 ± 的含义。','容易把标准差、标准误和区间半宽混淆。','核对原始资料，必要时在 errorLabel 或图旁写明定义。')
      if(c.band&&!c.bandLabel)report('P1','band-source','参考带','只有数值范围，未说明其统计含义。','容易把典型波动读成置信区间。','根据原文写明基准和统计量。')
      else if(bandStatus(c)==='absent')
        report('P2','band-range','参考带','注解中找不到两个实际边界。','需要用刻度猜测范围。','把两个端点直接写在图例里。',true)
      else if(bandStatus(c)==='unclear')
        report('P1','band-review','参考带','图注有数字，无法核实区间。','新旧边界可能混在一起。','对照来源手动确认区间和单位。')
    }
    if(s.image&&!s.alt&&!s.parts?.some(p=>p.type==='image'&&!p.media&&p.alt))report('P2','alt','图片','没有说明图像所表达的关系。','无法用文字复核插图与讲述的对应关系。','补充图像描述并核对方向、含义。')
    if(!s.notes)report('P3','notes','讲稿','未写讲稿。','读者很难复原口头说明。','需要时补上推导、口径或操作方法。')
    if(s.take&&!s.emphasis?.some(m=>m.target==='take')&&[s.body,s.title].some(a=>sameStatement(a,s.take)))
      report('P2','echo','补充判断','结论与标题或正文完全重复。','同一结论读了两遍，证据空间变小。','去掉重复显示，原句保留在备注。',true)
    if(s.kind==='spread'){
      if(answerEcho(s))report('P3','answer-echo','短答案',
        '横向箭头指向的短答案已出现在起点文字中。','重复列可能挤占插图和解释。','试在原选项上直接强调，再重分图文宽度。若有独立揭示目的，保留。')
      if(s.chart?.series){
        for(const p of s.parts.filter(p=>p.type==='text'&&!p.seriesKey&&p.tone==='accent')){
          if(s.chart.series.some(k=>k.name===p.text)&&t.accent!==seriesLabelColor(s.chart,t,p.text))
            report('P2','series-color','图旁系列名','该标签的强调色与图中同名系列不一致。','易把这一组认成另一组。','用 seriesKey 关联系列名，或用中性字色。')
        }
      }
      const bars=s.parts.find(v=>v.type==='deltas'),table=s.parts.find(v=>v.type==='table')
      if(bars&&table){
        const gap=bars.rect[0]-table.rect[0]-table.rect[2]
        if(gap>=0&&gap<32)report('P2','gutter','表格与差值图','两组内容的水平间距为 '+Number(gap.toFixed(1))+' 像素（画布宽 1280 像素）。','差值图靠近最右列，负值容易被看作同一单元格。','在总宽度不变时把差值区向内收。',true)
      }
      const title=s.parts.find(v=>v.type==='title')
      if(s.parts.some(v=>v.type==='text'&&/\d/.test(v.text)&&v.size>=title.size))
        report('P1','type-scale','数字层级','数字字号达到或超过标题。','数值先于比较条件进入视野。','仅缩小过大的数字，保留原文字和单位。',true)
    }
    if(s.label&&!/^(?:overview|key insights?|key takeaways?|highlights?)[:.]?$/i.test(s.label.trim())&&/[A-Z]{4,}/.test(s.label)&&d.slides.filter(v=>v.label).length===1&&d.slides.length>1)
      report('P3','label','小节标识','只有本页出现全大写英文标识。','可能没有承担导航作用。','保留会议信息，考虑将装饰眉标移入出处。')
    let plan
    try{plan=layoutSlide(s,i,t,d.theme)}
    catch(e){report('P0','fit','画布',brief(e.message),'页面无法安全放映。','精简文案、重排或拆页，再次运行检查。');continue}
    rendered[i]=plan
    const cue=balanceReview(s,plan)
    if(cue)report('P2','optical-balance',cue.where,cue.evidence,cue.impact,cue.fix)
    if(s.emphasis?.length){
      const runs=plan.nodes.flatMap(v=>v.runs?.flat()||[])
      const marks=s.emphasis
      if(marks.some(m=>m.role==='highlight'&&Array.from(m.text).length>(/[\u4e00-\u9fff]/u.test(m.text)?24:78))||
        marks.filter(m=>m.role==='highlight').length>3||marks.filter(m=>m.role==='number').length>4)
        report('P3','emphasis-density','文字重点','局部标记较多或高亮跨过长句。','读者需要再从标记里寻找结论。','先试只留决定结论的条件和同口径的关键值，核实后再取舍。')
      if(runs.some(r=>r.contrastFallback))
        report('P2','emphasis-contrast','文字和底色','自定颜色与局部背景的对比不足，当前以可读字色加粗。','这处颜色和全稿约定可能不同。','先调整底色或换一种强调方式，再看实际放映图。')
    }
    const boxes=plan.nodes.filter(v=>v.type!=='rule'&&!['Page number','Source'].includes(v.name))
    const title=boxes.find(v=>v.name==='Title')
    const b=boxes.filter(v=>v.name!=='Title'&&v.type==='text'&&/\d/.test(v.raw))
    const equations=boxes.filter(v=>v.type==='equation').length
    const focus=boxes.find(v=>v.type==='table')
    if(focus){
      if(focus.rowPair){
        const [a,b]=focus.rowPair.map(n=>s.rows.findIndex((r,i)=>i>0&&r[0]===n))
        if(Math.abs(a-b)>1)report('P3','comparison-focus','对照行',
          '两行之间隔了 '+(Math.abs(a-b)-1)+' 组数据。','听众需要跳行查找。','若行序没有时间或排名含义，试试让两行相邻。保留有意义的原序。')
      }
      const cells=(s.comparisons||[]).filter(c=>c.target==='title'&&[c.from,c.to].every(id=>id.startsWith('cell.')))
      if(cells.length===1){
        const [from,to]=[cells[0].from,cells[0].to].map(ref=>ref.split('.').slice(1).map(Number))
        const [row,col]=[focus.emphasisRow,focus.emphasis]
        const hits=([r,c])=>focus.rowPair?
          r>0&&focus.rowPair.includes(s.rows[r]?.[0])&&(col==null||c===col||c===0):row===r||col===c
        const broad=(from[0]===to[0]&&row!==from[0]&&s.rows.length>=4)||(from[1]===to[1]&&col!==from[1]&&s.rows[0].length>=4)
        if(broad&&!(hits(from)&&hits(to)))report('P3','comparison-focus','表格重点',
          '标题的对照来自 '+cells[0].from+' 和 '+cells[0].to+'，两端未同时落在所标的行或列。',
          '听众可能需要遍查其他指标才能复算标题。','先试突出两数共用的行或列。已有清楚的直接标注时，可保留。')
      }
    }
    // Only external labels can be located from layout geometry. Text baked
    // into a figure needs comparison with the underlying source at full size.
    const tight=boxes.find(t=>t.type==='text'&&t.name==='Annotation'&&t.raw.length<=64&&boxes.some(v=>{
      if(v.type!=='picture'||v.zoom)return false
      const dx=Math.max(t.x-v.x-v.w,v.x-t.x-t.w),dy=Math.max(t.y-v.y-v.h,v.y-t.y-t.h)
      return Math.min(dx,dy)<-5&&Math.max(dx,dy)>=0&&Math.max(dx,dy)<Math.min(10,t.fs*.31)
    }))
    if(tight)report('P3','figure-caption','图像与短标注',
      '图旁短标注紧贴图像边界。','图内文字可能已经说明同一对象，也可能看不出标注究竟指向哪里。',
      '先遮住标注试读。删去复述，必要标注移到对象旁并留出间隔，复看图内的坐标、符号和说明。')
    const targets=boxes.filter(v=>v.locate).map(v=>v.locate)
    const zooms=boxes.filter(v=>v.zoom).map(v=>{
      const z=v.zoom
      if(z.pixelsPerUnit<1-1e-9)report('P1','zoom-resolution','局部图 '+z.of,
        '横向只有 '+z.area[2]+' 个原图像素，投影宽约 '+Math.round(v.w)+' 个设计单位。',
        '放大可能模糊刻度或把像素边界误读为结构。','复查实际放映尺寸。优先用原始分辨率图或从矢量原页重新导出，不补画实验细节。')
      if(z.scale<1.25-1e-9)report('P2','zoom-gain','局部图 '+z.of,'相对于总览只放大了约 '+z.scale.toFixed(2)+' 倍。','并排重复了一块几乎同样大的内容。','试试只放一张大图，或收紧范围，保留单位和参照物。')
      return {of:z.of,area:z.area,scale:z.scale,pixelsPerUnit:z.pixelsPerUnit}
    })
    const prose=boxes.filter(n=>runningText(n)&&(n.w>=300||n.nativeWrap)&&n.lines.length>=2&&
      !n.fill&&!n.bold&&n.align==='left'&&n.role==='text'&&/(?:[A-Za-z]{4}|[\u3400-\u9fff]{3})/u.test(n.raw))
      .map(readingBox)
    const opening=i===0&&['cover','spread'].includes(s.kind)?coverPair(plan.nodes):undefined
    const figure=figureBox(s,plan.nodes)
    const interval=intervalMetrics(boxes,t)
    const column=i>0&&!['cover','closing'].includes(s.kind)?rightColumn(plan.nodes,s.parts):undefined
    // Review short, dominant headings against their supporting text. Do not
    // automatically shrink a type-led cover or apply a universal font cap.
    if(opening&&units(s.title)<12&&(
      (title.fs>98&&title.fs>opening.lead*2.35)||
      (title.lines.length===2&&title.h>720*.3&&title.h>opening.lead*4.5)))
      report('P3','cover-scale','封面短题','短题名占据的高度明显超过下方说明。','标题可能挤走主图或抢过副标题。','比较原稿与略小一档的题名，保留原有字形和断行。标题本身就是主视觉时可保留。')
    metrics.push({page:i+1,...(opening?{opening}:{}),...(targets.length?{targets}:{}),...(zooms.length?{zooms}:{}),...(prose.length?{prose}:{}),titleSize:title?.fs??null,titlePoints:titlePoints(title),largestNumericText:b.length?Math.max(...b.map(v=>v.fs)):null,...(equations?{equations}:{}),
      charts:boxes.filter(v=>['interval','chart'].includes(v.type)).length,images:boxes.filter(v=>v.type==='picture').length,...(figure?{figure}:{}),...(column?{rightColumn:column}:{}),...(interval?{interval}:{}),
      ...(s.rows?.slice(1).some(r=>r.some(v=>/\d/u.test(v)))?{numericTable:true}:{}),checks:s.comparisons?.length||0})
    for(const msg of inspectPage(plan)){
      if(msg.includes('数字字号')&&findings.some(f=>f.page===i+1&&f.code==='type-scale'))continue
      report('P0','geometry','版面',msg,'内容可能重叠或无法辨认。','用实际投影图定位，再改位置或换结构。')
    }
  }
  const {brief:artBrief,items}=reviewBrief(spec,d,rendered)
  const sequence=sequenceReview(d.slides,rendered,artBrief)
  findings.push(...sequence.findings,...items,...reviewTurns(d,rendered,artBrief?.closing))
  findings.push(...figureScopeReview(d.slides,rendered,artBrief))
  findings.push(...inPageReview(d,rendered,t.paper))
  for(const note of editorialReview(d.slides)){
    const page=Number(note.match(/\d+/)?.[0])
    if(!page||/数字大于|标题与结论重复|参考带表示/.test(note))continue
    findings.push({page,priority:'P2',source:'结构检查',code:'editor',where:'阅读顺序与表达',evidence:note.replace(/^第 \d+ 页，/,''),impact:'可能造成额外阅读负担。',fix:'结合相邻页和听众判断是否调整。'})
  }
  findings.sort((a,b)=>severity.indexOf(a.priority)-severity.indexOf(b.priority)||a.page-b.page)
  findings.forEach((f,i)=>{f.id='F'+(i+1)})
  return splitReview({version:1,title:d.title,pages:d.slides.length,observations:firstLook.length,metrics,findings,
    preserve,brief:artBrief,subjects:sequence.subjects,sequence:sequence.pages})
}
function apply(s,code){
  if(code==='echo'){
    if(!s.notes?.split(/\n/).some(line=>line===s.take))s.notes=[s.notes,s.take].filter(Boolean).join('\n')
    delete s.take;delete s.takeAt
  }else if(code==='gutter'){
    const t=s.parts.find(v=>v.type==='table').rect,b=s.parts.find(v=>v.type==='deltas').rect
    const shift=t[0]+t[2]+48-b[0]
    if(shift<=0||b[2]-shift<240)return false
    b[0]+=shift;b[2]-=shift
  }else if(code==='type-scale'){
    const title=s.parts.find(v=>v.type==='title')
    const cap=Math.floor(title.size*.79)
    if(cap<15)return false
    for(const v of s.parts)if(v.type==='text'&&/\d/.test(v.text)&&v.size>=title.size){v.size=cap;v.min=Math.min(cap,v.min)}
  }else if(code==='row-title'){
    const c=s.chart
    const keys=c.categories.map(x=>x.split(/[=:：]/)[0]?.trim())
    c.rowTitle=keys[0]&&keys[0].length<=8&&keys.every(x=>x===keys[0])?keys[0]:'类别'
  }else if(code==='band-range'){
    const c=s.chart
    if(bandStatus(c)!=='absent')return false
    const label=c.band.map(v=>v+c.unit).join(' 至 ')+'　'+c.bandLabel
    if(label.length>70)return false
    c.bandLabel=label
  }else return false
  return true
}
function localProof(slide,code){
  if(code==='gutter'){
    const t=slide.parts.find(v=>v.type==='table').rect,b=slide.parts.find(v=>v.type==='deltas').rect
    return Number((b[0]-t[0]-t[2]).toFixed(1))+' 像素'
  }
  if(code==='type-scale')return slide.parts.filter(v=>v.type==='text'&&/\d/.test(v.text)).map(v=>v.size).join('、')+' 像素'
  if(code==='echo')return slide.take?'在画面重复显示':'保留在讲稿'
  if(code==='row-title')return slide.chart.rowTitle||'未标出'
  if(code==='band-range')return slide.chart.bandLabel
  return ''
}
export function polish(input,scope=null,preserve=[],spec=undefined){
  const d=normalize(input),start=critique(d,[],spec),applied=[],skipped=[]
  const t=colors(d)
  for(const f of start.findings){
    if(scope&&!scope.includes(f.page)||!f.auto)continue
    if(preserve.some(m=>m.page===f.page&&m.track===f.track)){
      skipped.push({...f,reason:'本页同一审阅方向有刻意保留项，先由作者核对 '+f.where+'，未自动改动。'})
      continue
    }
    const i=f.page-1,s=d.slides[i]
    try{
      const next=structuredClone(s)
      if(!apply(next,f.code))throw Error('空间或条件不足，留给人工调整')
      const clean=normalizeSlide(next),plan=layoutSlide(clean,i,t,d.theme)
      const defects=[...inspectPage(plan),...comparisonProblems(clean)]
      if(defects.length)throw Error(defects[0])
      if(s.title!==clean.title||s.body!==clean.body||s.image?.src!==clean.image?.src||
        JSON.stringify(s.rows)!==JSON.stringify(clean.rows)||JSON.stringify(s.chart?.values)!==JSON.stringify(clean.chart?.values)||
        JSON.stringify(s.chart?.errors)!==JSON.stringify(clean.chart?.errors)||
        s.chart?.series&&JSON.stringify(s.chart)!==JSON.stringify(clean.chart))
        throw Error('证据发生变化，取消本次调整')
      d.slides[i]=clean
      applied.push({...f,before:localProof(s,f.code),after:localProof(clean,f.code)})
    }catch(e){skipped.push({...f,reason:brief(e.message)})}
  }
  return {doc:d,applied,skipped,after:critique(d,[],spec)}
}
export function critiqueText(report){
  const list=['# ppt-breeze 审阅记录','',report.title+' · '+report.pages+' 页','',
    '范围为可编辑稿的文字、坐标、数据和规则。'+(report.observations?'另录入 '+report.observations+' 条独立阅读意见。':'尚未录入独立阅读意见。'),
    '结果不包含审美分数。请另看放映图，核对听众会先得出什么判断。','']
  if(report.package)list.push('已比对导出文件。共 '+report.package.slides+' 页，含 '+report.package.notes+' 页讲稿、'+report.package.nativeTables+' 张原生表格、'+report.package.nativeCharts+' 张原生图表'+(report.package.nativeEquations?'、'+report.package.nativeEquations+' 个原生公式':'')+'、'+report.package.pictures+' 张位图和 '+report.package.drawings+' 个绘图元素。','')
  if(report.renders?.length){
    const rc=report.renderCheck
    const origin=rc?.status==='matched'?rc.renderer+' '+rc.engineVersion+' 导出记录与 PPTX、页序和逐图指纹一致。':rc?.status==='images-only'?'图片与导出清单一致。没有核对 PPTX 原文件。':'未提供导出清单。请核实图像的页序和对应版本。'
    list.push('提供了 '+report.renders.length+' 张放映图，见同目录 [缩略与原尺寸](wall.html)。'+origin,'')
    if(report.ink){
      const n=report.ink.frames.filter(Boolean).length
      list.push('相邻页色面抽样覆盖 '+n+' 页。换底、全幅照片和章节切换请结合叙事判断。','')
      const plots=(report.metrics||[]).filter(m=>m.interval?.length)
      if(plots.length)list.push('点图共 '+plots.length+' 页，其中 '+plots.filter(m=>report.ink.frames[m.page-1]?.interval).length+' 页可按预期点位抽样。笔迹只能提示可能的缺失，仍需逐页核对行名、读数、单位和误差棒。','')
      for(const [i,m] of report.ink.frames.entries()){
        const c=m?.columns
        if(!c||Math.abs(c.difference)<38)continue
        list.push('- 第 '+(i+1)+' 页　中央留有间距，正文左右两侧可见笔迹的重心估计相差 '+Math.abs(c.difference)+' 像素（按 1280 × 720，'+(c.difference>0?'右侧偏下':'左侧偏下')+'）。若两边需要对读，检查基线。阶梯式构图可保留。')
      }
      list.push('')
    }
  }
  else list.push('没有附放映图。坐标检查不能确认画面观感。','')
  const linked=report.metrics?.filter(m=>m.checks)||[]
  const unlinked=report.metrics?.filter(m=>!m.checks&&(m.charts||m.numericTable))||[]
  if(linked.length||unlinked.length){
    list.push('## 比较数据核对范围','')
    if(linked.length)list.push('- 已指定复算的比较项　'+linked.map(m=>'第 '+m.page+' 页 '+m.checks+' 组').join('、')+'。')
    if(unlinked.length)list.push('- 未指定复算的图表或数据表　见第 '+unlinked.map(m=>m.page).join('、')+' 页。')
    list.push('','其余读数和比较条件请对照原始材料。比值和拟合结果以原始精度为准。','')
  }
  const aims=report.metrics?.filter(m=>m.targets?.length)||[]
  if(aims.length)list.push('## 读图位置','',report.renders?.length?'先不看标记，再在审稿页打开「显示读图位置」，核对听众能否找到相同细节。':'拿放映图按提示找一次。导入实机图后，可在审稿页显示观察位置。','',...aims.flatMap(m=>m.targets.map(a=>'- 第 '+m.page+' 页　'+a.cue)),'')
  list.push(...titleList(report.sequence||[]),...briefText(report.brief))
  for(const code of ['logic','art']){
    const art=code==='art',group=report.findings.filter(f=>trackFor(f)===code),keep=(report.preserve||[]).filter(f=>f.track===code)
    list.push(art?'## 视觉与留白':'## 逻辑与工程','')
    list.push(art?'先缩小看第一眼，再回到原尺寸。留白是把视线引向主体、为下一拍留位，还是隔开了本属一组的信息？':'先从标题与问题说出要比较什么，再遮住文字单看图。变量、条件、分母、读数和讲稿能对上吗？','')
    for(const f of group)list.push('### '+f.id+'　'+f.priority+'　'+(f.page==='整稿'?'整稿':'第 '+f.page+' 页')+' · '+f.where,'',f.source+'　'+f.evidence,'',f.impact+' '+f.fix,'',f.auto?'可尝试局部调整，调整后复查。':'需要根据材料或实际画面判断。','')
    if(!group.length)list.push('本轮没有命中检查项。仍需复核实际投影、资料来源和图片语义。','')
    if(keep.length)list.push('### 刻意保留','',...keep.map(f=>'- 第 '+f.page+' 页　'+f.where+'　'+f.evidence+' '+f.impact),'')
    if(!keep.length&&!group.some(f=>f.code==='human'))list.push(art?'还没有录入独立视觉意见。':'还没有录入独立逻辑意见。','')
  }
  if(report.subjects?.length)list.push('## 跨页案例','',...report.subjects.map(s=>'- '+s.label+'　·　第 '+s.pages.join('、')+' 页，最长连续 '+s.longest+' 页。'),'')
  if(report.motion?.length){
    list.push('## 讲述顺序与构图','')
    for(const p of report.motion)list.push('第 '+p.page+' 页　'+(p.intent||'请复看每一步是否必要')+'　·　'+p.stops.map(v=>v.cue).join(' → '),'')
  }
  list.push('## 放映时还要看','', '1. 新听众能指出结论、对象和比较基准吗？收尾能当场回答吗？','2. 依次看入页、中途和终态，哪一步越过了还没讲到的答案？','3. 连续快速翻页，哪些页面重复了同一个任务？','4. 对照原表复算，检查轴、图例、出处和表图行距。','5. 试着缩短或挪动一组内容。如果焦点更清楚，回看旧空白是否让视线走散。','6. 颜色和字重各指什么？移除颜色后，条件和结果还能否分清？')
  return list.join('\n')+'\n'
}
