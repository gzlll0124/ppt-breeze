// Review a run of evidence, not the number of words on a slide. The author
// decides whether a comparison, demonstration or pause deserves its own page.
const clean=x=>String(x??'').normalize('NFC').trim().replace(/\s+/gu,' ')
const ignores=n=>['Title','Kicker','Source','Page number','Subtitle'].includes(n.name)
const step=s=>s.animation_beats?.length||/[?？]$/u.test(clean(s.title))||
  /^(?:(?:step|exercise|round)\s*\d+\b|第[一二三四五六七八九十\d]+[步轮]|练习\s*\d+)/iu.test(clean(s.title))
const onlyTable=nodes=>nodes.filter(v=>!['rule','text'].includes(v.type))
const rowId=row=>JSON.stringify(row.map(clean))
const sequenceKey=f=>JSON.stringify([f.task,f.anchors,f.by])

// Keep a common frame for a declared repeated observation. Do not infer
// sameness merely from the slide kind, subject, or reading direction.
export function sharedReading(brief){
  const keys=new Map()
  for(const f of brief?.figures||[]){
    if(!keys.has(f.page))keys.set(f.page,[])
    keys.get(f.page).push(sequenceKey(f))
  }
  return (a,b)=>{
    const x=keys.get(a.page),y=keys.get(b.page)
    return !!x&&x.length===y?.length&&x.every((v,i)=>v===y[i])
  }
}

function tableEntry(s,p,nodes){
  const content=onlyTable(nodes)
  if(content.length!==1||content[0].type!=='table')return
  const [head,...data]=content[0].rows
  if(!data.length||!data.some(r=>r.slice(1).some(v=>/\d/u.test(v))))return
  return {p,head:rowId(head),rows:new Set(data.map(rowId)),data,source:clean(s.cite)}
}
function sharedTable(a,b){
  if(a.head!==b.head||a.p.key===b.p.key)return false
  const common=[...a.rows].filter(r=>b.rows.has(r)).length
  if(common===Math.min(a.rows.size,b.rows.size)){
    // Re-highlighting an otherwise identical table is often a deliberate build.
    return a.rows.size!==b.rows.size
  }
  if(common>=2&&common*2>=Math.min(a.rows.size,b.rows.size))return true
  return a.rows.size===1&&b.rows.size===1&&Math.abs(a.p.page-b.p.page)===1&&
    (!a.source||!b.source||a.source===b.source)
}
function tableRuns(tables,report){
  const pending=new Set(tables)
  for(const row of pending){
    const group=[row]
    pending.delete(row)
    // Include a later consolidated table even if other sections intervene.
    for(const a of group)for(const b of pending)if(sharedTable(a,b)){
      group.push(b)
      pending.delete(b)
    }
    if(group.length<2)continue
    group.sort((a,b)=>a.p.page-b.p.page)
    const seen=new Set(),again=new Set()
    for(const t of group)for(const r of t.rows){
      if(seen.has(r))again.add(JSON.parse(r)[0])
      seen.add(r)
    }
    const evidence=again.size?'重复行包括「'+[...again].slice(0,2).map(v=>v.slice(0,40)).join('、')+'」。':'相邻表各只有一条数据。'
    report(row.p,group.at(-1).p,'table-thread','对照表的增量',
      '第 '+group.map(t=>t.p.page).join('、')+' 页表头相同。'+evidence,
      '听众要来回翻页找出新增的对照。相同表头也可能对应不同条件。',
      '先核对样本、单位和实验条件。同口径试把基线列一次，按组比较新增行。条件不同或需要分步读表时保留分讲。','P3')
  }
}

// An equation followed by an example and a measurement is not a repetitive
// run. Look for an alternation of ungrounded arrows and lone equations, or
// a repeated single-formula layout with two short explanations beneath it.
function stage(nodes){
  const figures=nodes.filter(n=>!['text','rule'].includes(n.type))
  const copy=nodes.filter(n=>n.type==='text'&&!ignores(n))
  const arrows=nodes.filter(n=>n.type==='rule'&&n.arrow)
  const ordinals=copy.filter(n=>/^\d+[.)、]?$/u.test(clean(n.raw)))
  const numbered=ordinals.length===arrows.length+1&&ordinals.every((n,i)=>parseInt(n.raw,10)===i+1)
  const count=copy.length-(numbered?ordinals.length:0)
  if(figures.length===0&&arrows.length===2&&count>=3&&count<=6&&
      copy.every(n=>clean(n.raw).length<=70)&&!copy.some(n=>/[=≈±→]|(?:\d+\.?\d*)\s*[%％]/u.test(n.raw)))return 'arrows'
  if(figures.length!==1||arrows.length)return
  const eq=figures[0]
  if(eq.type!=='equation'&&!(eq.type==='picture'&&/\b(?:eq\.|equation|formula)\s*[(\d]|公式\s*[（(\d]/iu.test(eq.alt)))return
  const under=copy.filter(n=>n.y>=eq.y+eq.h-2)
  const pair=under.some(a=>under.some(b=>a.x+a.w<=b.x+4&&Math.abs(a.y-b.y)<Math.max(a.h,b.h)))
  return pair?'pair':'equation'
}
export function continuity(pages,slides,plans,brief,report){
  const tables=[]
  let run=[]
  const flush=()=>{
    const arrows=run.filter(r=>r.kind==='arrows'),count=run.length-arrows.length
    const pairs=run.filter(r=>r.kind==='pair')
    const alternating=arrows.length>=2&&count>=2&&run.filter((r,i)=>i&&(r.kind==='arrows')!==(run[i-1].kind==='arrows')).length>=3
    if(alternating||pairs.length>=3){
      report(run[0].p,run.at(-1).p,'derivation-thread','推导与过程',
        alternating?count+' 页单式与 '+arrows.length+' 页简短箭头图交替。':pairs.length+' 页反复在一道公式下并排放解释。',
        '翻页打断推导，听众可能看不到变量或状态怎样变化。',
        '先试把变换写成连贯的短推导，标清哪一步改变目标。用同一例子展示输入、中间态和结果。确有独立推理或课堂练习时分开。','P3')
    }
    run=[]
  }
  for(const [i,p] of pages.entries()){
    const s=slides[i],nodes=plans[i]?.nodes
    if(!nodes||s.kind==='cover'||s.kind==='closing'||brief?.closing?.page===p.page||step(s)){
      flush()
      continue
    }
    const entry=tableEntry(s,p,nodes)
    if(entry)tables.push(entry)
    const kind=stage(nodes)
    if(kind)run.push({p,kind})
    else flush()
  }
  flush()
  tableRuns(tables,report)
}
