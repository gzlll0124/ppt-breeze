// Count logical pages, not placements, clicks, marks or compressed file names.
// A subject may unite several physically cropped sources. No visual guessing.
const kinds={picture:'图片',lattice:'点阵图',relations:'关系图',sketch:'手绘',table:'表格',chart:'图表',interval:'图表'}
const title=s=>String(s||'').replace(/\s+/g,' ').trim().slice(0,52)
// Compare annotations in source coordinates. Moving a panel or its caption
// alone does not change what a viewer can inspect. A zoom adds a second view.
function pictureState(id,n,p,slide,nodes){
  const crop=n.crop?.every((v,j)=>v===[0,0,n.imageWidth,n.imageHeight][j])?null:n.crop
  const marks=n.zoom?[]:(p?.marks??n.marks??[]).map(m=>[m.x,m.y,m.r??m.w,m.tone??m.color]).sort()
  const labels=(p?.labels??n.labels??[]).map(l=>[l.text,l.at??[l.line?.x,l.line?.y]]).sort()
  const legend=n.partId?nodes.filter(v=>v.type==='legend'&&v.of===n.partId)
    .map(l=>[l.text,l.symbol,l.direction,l.color]).sort():[]
  return ['picture',id,crop,n.zoom?.area,marks,labels,legend,p?.locate?.rect,slide.labels]
}
function staticViews(b,slides,panels){
  const views=new Map()
  for(const page of b.pictures){
    const s=slides[page-1]
    if(s.kind==='cover'||s.kind==='closing')continue
    // Reassembling single examples into a comparison, or changing which
    // detail accompanies an overview, gives the same image a new role.
    const step=title(s.title).match(/^(?:step\s*\d+\b|第[一二三四五六七八九十\d]+步)/iu)?.[0]
    const key=[...panels.get(page)].sort().join(',')+'/'+(step||'')
    if(!views.has(key))views.set(key,[])
    views.get(key).push(page)
  }
  return [...views.values()].filter(a=>a.length>1)
}
export function subjectIndex(slides,plans){
  const seen=new Map(),buckets=new Map(),panels=new Map()
  function serial(data){
    if(!seen.has(data))seen.set(data,seen.size+1)
    return seen.get(data)
  }
  const add=(key,label,page,proof,name)=>{
    if(!buckets.has(key))buckets.set(key,{label,byPage:new Map(),states:new Set(),pictures:new Set(),placements:0})
    const b=buckets.get(key)
    const mark=serial(JSON.stringify(proof))
    if(!b.byPage.has(page))b.byPage.set(page,new Set())
    b.byPage.get(page).add(mark)
    if(proof[0]==='picture'){
      b.pictures.add(page)
      if(!panels.has(page))panels.set(page,new Set())
      panels.get(page).add(mark)
    }
    b.states.add(mark);b.placements++
    if(name&&!b.name)b.name=name
  }
  for(let i=0;i<slides.length;i++){
    const slide=slides[i]
    for(const n of plans[i]?.nodes||[]){
      if(!Object.hasOwn(kinds,n.type))continue
      const p=slide.parts?.[n.partIndex],name=p?.subject??(n.zoom?slide.parts?.find(q=>q.id===n.zoom.of)?.subject:undefined)
      let id,state,caption
      if(n.type==='picture'){
        if(!n.image)continue
        id=serial(n.image)
        state=pictureState(id,n,p,slide,plans[i].nodes)
        caption=title(n.alt)
      }else if(n.type==='lattice'){
        if(!p?.grid)continue
        id=serial(JSON.stringify(p.grid));state=[id,p.keys,p.adjacent];caption=title(p.alt)
      }else if(n.type==='relations'){
        id=serial(JSON.stringify([n.vertices.map(q=>[q.id,q.label]),n.edges.map(q=>[q.from,q.to])]))
        state=[id,p.vertices,p.edges];caption=title(p.alt)
      }else if(n.type==='sketch'){
        if(!p?.items)continue
        id=serial(JSON.stringify([p.view,p.items]))
        state=[id];caption=title(p.alt)
      }else if(n.type==='table'){
        id=serial(JSON.stringify(n.rows))
        state=[id,n.emphasisRow,n.emphasis,slide.emphasis,...(n.rowPair||[])]
        caption=title(n.rows[0].join('、'))
      }else{
        const c=n.chart||slide.chart
        if(!c)continue
        id=serial(JSON.stringify([c.type,c.categories,c.values,c.series?.map(({name,values})=>[name,values]),c.points]))
        state=[id,{...c,intervalMode:undefined}]
        caption=title(c.title)
      }
      add(n.type+'-'+id,kinds[n.type]+' · '+(caption||'第 '+(i+1)+' 页起'),i+1,state)
      if(name)add('subject-'+name,name,i+1,state,name)
    }
  }
  const out=[],covered=new Set(),list=[...buckets.values()].filter(b=>b.byPage.size>1)
  // Collapse a matching raw source only when the named subject really covers it.
  for(const b of list.filter(b=>b.name)){
    for(const [page,states] of b.byPage)for(const state of states)covered.add(page+'/'+state)
  }
  for(const b of list){
    const pages=[...b.byPage.keys()]
    if(!b.name&&pages.every(page=>[...b.byPage.get(page)].every(state=>covered.has(page+'/'+state))))continue
    let run=1,longest=1
    for(let i=1;i<pages.length;i++){
      run=pages[i]===pages[i-1]+1?run+1:1
      longest=Math.max(longest,run)
    }
    const unchanged=staticViews(b,slides,panels)
    out.push({label:b.label,pages,placements:b.placements,variants:b.states.size,longest,
      revisit:longest>=4||pages.length>=5||unchanged.length>0,grouped:!!b.name,...(unchanged.length?{unchanged}:{})})
  }
  return out
}
export function reuseNotes(items,prior=[]){
  const notes=[],seen=new Set()
  for(const x of items.filter(x=>x.revisit)){
    if(x.unchanged){
      for(const pages of x.unchanged){
        if(seen.has(pages.join())||prior.some(f=>f.code==='repeat-page'&&f.page<=pages[0]&&f.end>=pages.at(-1)))continue
        seen.add(pages.join())
        const adjacent=pages.some((p,i)=>i&&p===pages[i-1]+1)
        notes.push({page:pages[0],end:pages.at(-1),priority:adjacent?'P2':'P3',track:'art',source:'素材复用',
          code:'reuse',where:'图片焦点',evidence:'第 '+pages.join('、')+' 页重复展示「'+x.label+'」，取景、圈点和图内标注相同。',
          impact:'观众可能不清楚这次要看哪里。',fix:'若同一论点被拆开，试合并。若要看新细节，直接指向它。刻意回扣或逐步讲解可保留。'})
      }
      continue
    }
    notes.push({
      page:x.pages[0],end:x.pages.at(-1),priority:'P3',track:'art',source:'素材复用',code:'reuse',where:'同一素材的阅读任务',
      evidence:'「'+x.label+'」在第 '+x.pages.join('、')+' 页出现，最长连续 '+x.longest+' 页。',
      impact:'连续追踪可能有助于理解，也可能让听众错过新证据。',
      fix:'比较这些页的任务。用于定位、逐步拆解或首尾呼应可以保留。任务没有变化时，试着删掉一处或改用结构、数字或新样本。'
    })
  }
  return notes
}
