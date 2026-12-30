// Advisory only. A declared reading, crop or alt gives a reason to inspect
// the slide, never evidence that a pixel, data point or axis is missing.
const clean=v=>String(v??'').normalize('NFC').trim().replace(/\s+/gu,' ')
const key=v=>clean(v).toLowerCase()
const guide=new Set(['Kicker','Page number','Source'])
const secondary=/\b(?:first|second|latter|last|final)\s+half\b|[前后]半(?:程|段|期|周)|[上下]半(?:年|月|场)/iu
const duration=/(\d+(?:\.\d+)?)\s*[-‑ ]?\s*(days?|hours?|minutes?|weeks?|months?|years?)\b|(\d+(?:\.\d+)?)\s*(天|日|分钟|小时|周|个月|年)/iu
const plot=/\b(?:plot|scatterplot|graph|chart|axis|axes|time series|light curve|spectrum|histogram)s?\b|曲线|坐标|散点图|光谱|频谱|直方图|柱状图|时间序列/iu
const subset=/\b(?:other(?:s)?|remainder|remaining|selected|selection|subset|top\s*\d+|excerpt|examples?)\b|其余|其他|节选|摘录|部分|示例|前\s*[一二三四五六七八九十\d]+\s*[项名个类]/iu
const unique=values=>[...new Set(values)]
const abbreviated=words=>words.length>4?words.slice(0,4).join('、')+'等':words.join('、')

function timeWindow(lead,detail){
  const whole=duration.exec(lead)
  if(!whole||secondary.test(lead))return
  if(secondary.test(detail))return secondary.exec(detail)[0]
  const part=/(?:\b(?:first|last|final|initial)\s+|[前后末])(\d+(?:\.\d+)?)\s*(days?|hours?|minutes?|weeks?|months?|years?|天|日|分钟|小时|周|个月|年)/iu.exec(detail)
  const unit=s=>key(s).replace(/s$/u,'').replace('日','天')
  if(part&&unit(part[2])===unit(whole[2]||whole[4])&&+part[1]<+(whole[1]||whole[3])&&!key(lead).includes(key(part[0])))return part[0]
}

// A panel letter has meaning here only when the author explicitly names it.
function panelNames(text){
  const ids=new Set()
  for(const [,a,b] of key(text).matchAll(/(?:\bpanels?\s+|子图\s*)([a-z])(?:\s*(?:–|—|-|to|through|至|到)\s*([a-z]))?(?![a-z])/gu)){
    ids.add(a)
    if(b)for(let i=a.charCodeAt(0)+1;i<=b.charCodeAt(0);i++)ids.add(String.fromCharCode(i))
  }
  for(const [,a,b] of key(text).matchAll(/(?:\bfig(?:ure)?\.?|图)\s*\d+\s*[(（]?([a-z])[)）]?(?:\s*[-–—至]\s*[(（]?([a-z])[)）]?)?(?![a-z])/gu)){
    ids.add(a)
    if(b)for(let j=a.charCodeAt(0)+1;j<=b.charCodeAt(0);j++)ids.add(String.fromCharCode(j))
  }
  return ids
}
function gridSize(text){
  const match=key(text).match(/(?:^|\D)([2-9])\s*[×x]\s*([2-9])\s*(?:(?:grid of )?(?:panels?|plots?|subplots?|examples?)\b|(?:幅|组|个)?(?:子图|小图|面板|示例))/u)
  if(match)return Number(match[1])*Number(match[2])
  const count=key(text).match(/(?:^|[^\d.])([2-9]|[1-9]\d)\s*(?:(?:panels|subplots|plots)\b|(?:幅|组|个)?(?:子图|小图|面板))/u)
  return count?Number(count[1]):0
}
const fullView=p=>!p.crop||p.crop.every((x,i)=>x===[0,0,p.imageWidth,p.imageHeight][i])


// Match two or more terms before suggesting that the axes are related.
// Do not count a shared unit, an alternative description or a workbook.
function omitted(categories,rows,copy){
  if(!rows?.length||subset.test(copy))return
  const names=unique(categories.map(clean)).filter(v=>/\p{L}/u.test(v))
  if(names.length<3)return
  const choices=[rows.slice(1).map(row=>row[0]),rows[0].slice(1)]
  const prose=key(copy).replace(/\s*[（(]\s*/gu,'(').replace(/\s*[）)]/gu,')')
  const alias=(v,s)=>s.split(/[()（）]/u).some(w=>key(w)===v)||prose.includes(s+'('+v+')')
  const matches=(v,s)=>alias(key(v),key(s))||alias(key(s),key(v))
  const missing=choices.map(axis=>names.filter(v=>!axis.some(s=>matches(v,s)))).sort((a,b)=>a.length-b.length)[0]
  if(missing.length&&missing.length<=names.length-2&&!rows.flat().some(v=>subset.test(v)))return missing
}

function symbolPair(charts,eqs){
  // Only raise a question for indexed functions sharing the same base symbol.
  const symbols=text=>text.replace(/\\mathrm|[{}]/gu,'').match(/[a-z]_[a-z\d]+\([a-z]\)/giu)||[]
  const axes=symbols(charts.flatMap(c=>[c.title,c.xTitle,c.rowTitle]).join(' '))
  const formula=symbols(eqs.join(' '))
  for(const a of axes){
    const b=formula.find(f=>key(f[0])===key(a[0]))
    if(b&&!formula.includes(a)&&!axes.includes(b))return [a,b]
  }
}

const axes={
  left:/左(?:侧)?\s*(?:纵|y)?\s*轴|\bleft(?:[-‑ ]hand)?\s+(?:(?:y|vertical)[-‑ ]*)?(?:axis|scale)\b/iu,
  right:/右(?:侧)?\s*(?:纵|y)?\s*轴|\bright(?:[-‑ ]hand)?\s+(?:(?:y|vertical)[-‑ ]*)?(?:axis|scale)\b/iu
}
const dual=/双\s*(?:纵|y)\s*轴|双轴(?:折线|柱线)?图|左[、和与]?右(?:两|双)?纵轴|\b(?:dual|two|twin|left and right)[-‑ ]+(?:y|vertical)[-‑ ]*ax(?:is|es)\b|\bdual[-‑ ]axis (?:plot|chart|graph)\b/iu
const curve=/曲线|折线|趋势线|拟合线|\b(?:curves?|line (?:plots?|charts?|graphs?)|trend ?lines?|dashed lines?|solid lines?)\b/iu
const sampled=/测量点|实测|采样|样本点|散点|观测点|圆点|\b(?:observations?|measurements?|samples?|measured|circles?|dots?|points?)\b/iu
function hasUnit(text,unit){
  // Preserve case and prefixes, e.g. neither MW nor W matches mW.
  const normalize=v=>clean(v).replaceAll('％','%')
  const s=normalize(text),u=normalize(unit),attached=/[a-zA-ZµμΩ°/⁻⁺\p{No}]/u
  if(!u)return false
  for(let i=s.indexOf(u);i>=0;i=s.indexOf(u,i+1))
    if(!attached.test(s[i-1]||'')&&!attached.test(s[i+u.length]||''))return true
  return false
}

// Older spreads sometimes used small one-cell grids beside text as a key.
// Require a column of differently coloured dots with separate aligned labels.
function dotRows(nodes,parts,text){
  const rows=[]
  for(const n of nodes){
    if(n.type!=='lattice'||n.dots?.length!==1||n.dots[0].shape!=='dot')continue
    const p=parts?.[n.partIndex],d=n.dots[0]
    if(p?.type!=='lattice'||p.grid?.length!==1||p.grid[0].length!==1)continue
    const label=text.find(t=>t.name==='Annotation'&&t.role!=='number'&&t.x>n.x+n.w&&t.x-n.x-n.w<=d.size*1.5&&
      Math.abs(t.y+t.h/2-d.cy)<d.size*.6&&d.size<=t.fs*1.4)
    if(label&&!sampled.test(label.raw))rows.push({d,label})
  }
  return rows.filter(a=>rows.some(b=>b.d.color!==a.d.color&&b.label!==a.label&&Math.abs(a.d.cx-b.d.cx)<a.d.size*.5))
    .map(r=>r.label.raw)
}

function reviewLegend({p,legends,alone,slide,nodes,text,name,report}){
  const cues=[['图片描述',p.alt===slide.title?'':p.alt]]
  const labels=[...legends,...(p.labels||[])].map(l=>l.text)
  if(alone){
    const prose=text.filter(v=>v.name!=='Title').map(v=>v.raw)
    labels.push(...prose)
    cues.push(['正文',prose.join(' ')],['讲稿',slide.notes])
  }
  // A colour key does not automatically tell the audience which condition
  // a second line style or marker shape represents. Require an explicit cue.
  const visible=labels.join(' ')
  const encodings=[
    [/\bsolid\b|实线/iu,/\bdashed\b|虚线/iu,['line','dash'],'实线和虚线'],
    [/\b(?:circles?|round markers?)\b|圆点|圆形标记/iu,/\bsquares?\b|方点|方块|方形标记/iu,['ring','square'],'圆点和方块']
  ]
  const gaps=[]
  for(const [a,b,symbols,kind] of encodings){
    if(!cues.some(([,v])=>a.test(v)&&b.test(v)))continue
    if(a.test(visible)&&b.test(visible))continue
    if(symbols.every(t=>legends.some(l=>l.symbol===t||t==='ring'&&l.symbol==='dot')))continue
    gaps.push(kind)
  }
  if(gaps.length)report('figure-encoding','P3',name,'材料或讲稿提到'+gaps.join('、')+'，页内未定位到对应的完整说明。',
    '只看颜色可能分不清同组内的不同条件。','看原图是否已有清楚的图例。缺失时就近补上形状或线型与对象的对应关系。')
  const changes=[],missing=[]
  let reversed=false
  for(const l of legends){
    const m=l.sourceMark
    if(!m)continue
    const diff=[]
    if(m.symbol&&m.symbol!==l.symbol)diff.push(m.symbol+' → '+l.symbol)
    if(m.color&&key(m.color)!==key(l.color))diff.push('#'+m.color+' → #'+l.color)
    if(diff.length)changes.push('「'+l.text+'」'+diff.join('，'))
    const gap=[]
    if(m.axis&&!axes[m.axis].test(l.text)){
      gap.push(m.axis==='left'?'左轴':'右轴')
      if(axes[m.axis==='left'?'right':'left'].test(l.text))reversed=true
    }
    if(m.unit&&!hasUnit(l.text,m.unit))gap.push(m.unit)
    if(gap.length)missing.push('「'+l.text+'」中未定位到 '+gap.join('、'))
  }
  if(changes.length)report('figure-legend-mark','P2',name,'从原图记录到当前图例，'+abbreviated(changes)+'。',
    '颜色、形状或线型的变化可能让听众看错系列。','逐项对照原图。若只引用曲线趋势，实线用 line，虚线用 dash。实测点保留原标记。')
  const both=s=>axes.left.test(s)&&axes.right.test(s)
  const pair=cues.find(([,s])=>dual.test(s)||both(s))
  if(missing.length||pair&&!both(labels.join(' ')))report('figure-legend-axis',reversed?'P2':'P3',name,
    missing.length?'按原图记录，'+abbreviated(missing)+'。':pair[0]+'提到双轴，'+(alone?'对应图例、标注或正文':'对应图例或标注')+'中未同时定位到两侧轴名。',
    '不同系列的读数可能被套到同一刻度或单位上。','逐组核对系列、左轴或右轴及对应单位。原图内已清楚标出时可保留。')
  const signal=cues.find(([,s])=>curve.test(s))
  if(!signal||legends.some(l=>['line','dash'].includes(l.symbol)))return
  const dots=legends.filter(l=>l.symbol==='dot'&&!l.sourceMark?.symbol&&!sampled.test(l.text)).map(l=>l.text)
  if(!legends.length&&alone)dots.push(...dotRows(nodes,slide.parts,text))
  if(dots.length)report('figure-legend-trend','P3',name,signal[0]+'提到「'+curve.exec(signal[1])[0]+'」，「'+abbreviated(dots)+'」旁使用实心圆。',
    '圆点可能被读作采样点，尤其在曲线与实测点并存时。','若只指曲线趋势，用同色短线并保留实虚线型。若指采样点，核对原图后保留相应点形。')
}

// IDs are local to a slide. Match the same source pixels, same crop and
// same series label before comparing keys across pages. Keep distinct panels
// and similarly named conditions independent, even within a shared subject.
function compareKeys(history,p,legends,page,name,report){
  if(!p.image||!legends.length)return
  if(!history.has(p.image))history.set(p.image,new Map())
  const view=history.get(p.image)
  const crop=p.crop?.every((v,i)=>v===[0,0,p.imageWidth,p.imageHeight][i])?null:p.crop
  for(const l of legends){
    if(!l.symbol||!l.color||legends.some(o=>o!==l&&clean(o.text)===clean(l.text)))continue
    const id=JSON.stringify([crop,clean(l.text)]),mark=[l.symbol,l.direction,'#'+l.color.toUpperCase()].filter(Boolean).join(' ')
    if(!view.has(id))view.set(id,new Map())
    const marks=view.get(id),prev=marks.entries().next().value
    if(marks.has(mark))continue
    if(prev&&prev[1]<page)report('figure-legend-shift','P2',name,'同一原图、同一取景下，「'+l.text+'」在第 '+prev[1]+' 页用 '+prev[0]+'，本页用 '+mark+'。',
      '换页后可能把同一系列认作另一组。','核对原图的颜色、形状、线型与方向。若两页讲不同条件，在图旁区分名称。')
    marks.set(mark,page)
  }
}

export function figureScopeReview(slides,plans,brief){
  const out=[],history=new Map()
  slides.forEach((s,i)=>{
    const page=i+1,nodes=plans[i]?.nodes
    if(!nodes||['cover','closing'].includes(s.kind)||brief?.closing?.page===page)return
    const report=(code,priority,where,evidence,impact,fix)=>{
      const previous=out.find(f=>f.page===page&&f.code===code)
      if(previous&&previous.priority<=priority)return
      const finding={page,code,priority,where,track:'logic',source:'图面复看',evidence,impact,fix}
      if(previous)Object.assign(previous,finding)
      else out.push(finding)
    }
    const text=nodes.filter(v=>v.type==='text'&&!guide.has(v.name))
    const copy=text.map(v=>v.raw).join(' ')
    const charts=nodes.filter(v=>v.type==='chart'||v.type==='interval').map(v=>v.chart).filter(Boolean)
    const tables=nodes.filter(v=>v.type==='table')
    const compare=(terms,where,declared=false)=>{
      if(tables.length!==1||!terms?.length)return
      const gap=omitted(terms,tables[0].rows,copy)
      if(gap)report('figure-categories',declared?'P3':'P2','图表对照',where+'「'+abbreviated(gap)+'」未按原名出现在表格行列标题中。',
        '可能是别名，也可能只列了部分组别。','对齐简称与全称。若为节选，说明选择依据，需要合计时核对余项。')
    }
    if(charts.length===1&&charts[0].type!=='xy')compare(charts[0].categories,'图中')
    const pair=symbolPair(charts,nodes.filter(v=>v.type==='equation').map(v=>v.raw))
    if(pair)report('figure-symbol','P3','公式与坐标','坐标用「'+pair[0]+'」，同页公式用「'+pair[1]+'」。',
      '同名变量的下标或自变量有变化。','若指同一量，统一符号或标明换元关系。确为不同量时保留。')
    const pics=nodes.filter(v=>v.type==='picture'&&!v.zoom)
    if(!pics.length)return
    const tasks=(brief?.figures||[]).filter(f=>f.page===page)
    const bound=v=>tasks.some(f=>f.of?f.of===v.partId:pics.length+charts.length+tables.length===1)
    const total=pics.reduce((sum,v)=>sum+v.w*v.h,0)
    for(const p of pics){
      const name=p.partId?'图 '+p.partId:'图片'
      const legends=p.partId?nodes.filter(v=>v.type==='legend'&&v.of===p.partId):[]
      const alone=pics.length===1&&!charts.length&&!tables.length
      reviewLegend({p,legends,alone,slide:s,nodes,text,name,report})
      compareKeys(history,p,legends,page,name,report)
      compare([...legends,...(p.labels||[])].map(l=>l.text),name+'的图例或标注中')
      // A compare task can name expected groups on a screenshot. It cannot
      // prove that those groups actually appear in the cropped pixels.
      const expected=p.partId&&tasks.find(f=>f.of===p.partId&&f.task==='compare')
      if(expected)compare(expected.anchors,name+'的核对清单中',true)
      const keys=new Map()
      for(const l of legends){
        if(!l.symbol||!l.color)continue
        const k=[l.symbol,l.direction,key(l.color)].join('/')
        if(keys.has(k)&&key(keys.get(k))!==key(l.text))report('figure-legend','P2',name,
          '「'+keys.get(k)+'」与「'+l.text+'」使用同色、同形、同方向的图例。','两项映射可能无法区分。','按原图核对颜色、形状或线型。若属于同一组，可合并名称。')
        keys.set(k,l.text)
      }
      if(pics.length>1&&pics.some(bound)&&!bound(p)&&p.w*p.h>=.3*total&&!p.labels?.length&&!legends.length&&
        !text.some(t=>t.name!=='Title'&&t.w<=p.w*1.15&&Math.abs(t.x+t.w/2-p.x-p.w/2)<.25*p.w)){
        report('figure-coverage','P3',name,'本页只为部分配图指定了读图任务。这幅图占图片面积约 '+Math.round(100*p.w*p.h/total)+'%。',
          '另一块主要画面的作用需要复看。','看正文能否指到这里。若已有对应说明可保留，否则在图旁加标注，或只裁出要讲的部分。')
      }
    }
    if(pics.length===1){
      const p=pics[0],lead=[s.title,s.kind==='spread'?'':s.body,...text.filter(v=>['Subtitle','Body'].includes(v.name)).map(v=>v.raw)].join(' ')
      const detail=[p.alt,copy,...(p.labels||[]).map(l=>l.text)].join(' ')
      const partial=timeWindow(lead,detail)
      if(partial)report('figure-window','P2','时间范围','标题或主句提到「'+duration.exec(lead)[0]+'」，配图描述或页内标注还提到「'+partial+'」。',
        '听众可能把全程总数当成局部画面能数出的点。','核对横轴和图示时段。若图为局部，在主句写清范围，或把完整时段并排展示。')
      const panels=panelNames(p.alt),named=panelNames([lead,copy,...(p.labels||[]).map(l=>l.text)].join(' '))
      const count=Math.max(panels.size,gridSize(p.alt))
      const local=tasks.some(f=>f.task==='detail'&&(!f.of||f.of===p.partId)&&f.anchors.length===1)
      const narrow=named.size===1&&(!panels.size||panels.has([...named][0]))
      if(fullView(p)&&count>1&&(narrow||local&&!named.size&&count>=3)&&!nodes.some(q=>q.zoom)){
        const focus=narrow?'页内只点名子图「'+[...named][0]+'」。':'读图任务只要求定位一处细节。'
        report('figure-coverage','P3','复合图','配图描述涉及 '+count+' 个面板，'+focus,
          '需要核实其余面板、插图或趋势箭头是否也在支撑主张。','若讲共同趋势，保留能对读的组合。只讲一处就物理裁切，带回对应的坐标和共用色标，移走邻图残片。')
      }
    }
    const cropped=pics.find(p=>!fullView(p)&&!bound(p)&&plot.test(p.alt))
    if(cropped)report('figure-crop','P3','裁图边缘',(cropped.partId?'图「'+cropped.partId+'」':'本页配图')+'使用原图的局部区域。',
      '裁切可能带走轴名、单位或共用图例，也可能留下相邻面板的一角。','放大检查四边、轴线、子图字母与残点。逐组核对颜色和形状的含义，必要时补回映射。')
  })
  return out
}
