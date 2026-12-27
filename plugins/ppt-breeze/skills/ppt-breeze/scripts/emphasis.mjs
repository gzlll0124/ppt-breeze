// Keep emphasis separate from copy. Each annotation points to the exact
// text in one field, not to a pixel, an XML offset, or a Markdown token.
import {contrast} from './colors.mjs'
const roles=['bold','highlight','number','accent']
const titles={title:'标题',body:'正文',take:'判断句',metric:'关键数字',metricLabel:'数字说明',sideTitle:'解说标题',focus:'醒目数字',detail:'解说',byline:'署名',label:'小节名'}
const allowed=x=>typeof x==='string'&&x.trim()
const error=msg=>{throw Error(msg)}
export function emphasisTargets(s={}){
  const list=[]
  const add=(target,label,v)=>{
    if(allowed(v))list.push({target,label,text:v.trim().replace(/\r\n?/g,'\n')})
  }
  for(const [field,label] of Object.entries(titles)){
    if(field==='body'&&s.kind==='ledger')continue
    add(field,label,s[field])
  }
  for(const [k,p] of (s.parts||[]).entries()){
    if(p.type==='text')add('part.'+k,'文字 '+(k+1),p.text)
  }
  for(const [i,r] of (s.readouts||[]).entries()){
    add('readout.'+i+'.0','解说 '+(i+1)+' 标题',r[0])
    add('readout.'+i+'.1','解说 '+(i+1)+' 正文',r[1])
  }
  for(const [i,r] of (s.compare||[]).entries()){
    for(const [j,v] of r.entries())add('compare.'+i+'.'+j,'对照 '+(i+1)+' · '+['小标题','表达式','解释','小结'][j],v)
  }
  for(const [i,v] of (s.labels||[]).entries())add('label.'+i,'图注 '+(i+1),v)
  if(s.kind==='ledger'){
    const rows=String(s.body||'').split(/\n+/).map(x=>x.trim()).filter(Boolean)
    for(const [i,row] of rows.entries()){
      const m=row.match(/^(.{1,22}?)(?:\s*｜\s*|：)(.+)$/)
      if(m){
        add('item.'+i+'.0','分项 '+(i+1)+' 标题',m[1])
        add('item.'+i+'.1','分项 '+(i+1)+' 内容',m[2])
      }else add('item.'+i+'.0','分项 '+(i+1),row)
    }
  }
  return list
}
// One-based, non-overlapping occurrences. Keep the offset in the original
// string so it still refers to the same text after automatic line wrapping.
function locate(entry,hit){
  const text=hit.text
  if(!allowed(text)||text.trim()!==text||text.length>3200||/[\u0000-\u001f]/u.test(text))
    error('强调片段请使用同一段内的原文，去掉首尾空格')
  const source=entry.text
  if(hit.occurrence!=null&&(!Number.isInteger(hit.occurrence)||hit.occurrence<1||hit.occurrence>source.length))
    error('请用从 1 开始的出现次数定位重复片段')
  let from=-1,seen=0,pos=0
  do{
    from=source.indexOf(text,pos)
    if(from<0)error(entry.label+'的强调片段已失效，请重新选择或移除「'+text.slice(0,32)+'」')
    pos=from+text.length
    seen++
  }while(seen<(hit.occurrence||1))
  if(hit.occurrence==null&&source.includes(text,pos))error('同一位置的文字多次出现，请选择第几次')
  if(/[\uD800-\uDBFF]$/.test(source.slice(0,from))||/[\uDC00-\uDFFF]/.test(source[pos]||'')||/^[\p{M}\u200d]/u.test(source.slice(pos))||/^[\p{M}\u200d]/u.test(text))error('请选中完整字符')
  if(hit.role==='number'){
    if(!/[0-9０-９]/.test(text))error('关键数字需要包含数字')
    // Reject partial scientific notation, a detached percent sign or
    // cutting into a decimal even when the selection includes words.
    const tokens=/[+\-−±]?(?:[0-9０-９]+(?:[,，][0-9０-９]{3})*)(?:[.．][0-9０-９]+)?(?:[eE][+−-]?\d+|[⁻⁺]?[⁰¹²³⁴⁵⁶⁷⁸⁹]+)?(?:[ \u00A0\u202F]*[%％‰])?/gu
    for(const m of source.matchAll(tokens)){
      const start=m.index,end=m.index+m[0].length
      if((from>start&&from<end)||(pos>start&&pos<end))
        error('请完整选中数字及其符号、小数和百分号')
    }
    const left=source.slice(0,from),right=source.slice(pos)
    if((/^[0-9０-９]/.test(text)&&/(?:[0-9０-９][,.，．]?|[.．+−±-])$/.test(left))||
       (/[0-9０-９]$/.test(text)&&/^(?:[0-9０-９]|[,.，．][0-9０-９]|[%％‰])/.test(right)))
      error('请完整选中数字及其符号、小数和百分号')
  }
  return [from,pos]
}
export function normalizeEmphasis(s,raw=s.emphasis){
  if(raw==null)return []
  if(!Array.isArray(raw)||raw.length>48)error('每页的 emphasis 应为不超过 48 项的数组')
  if(!raw.length)return []
  const fields=new Map(emphasisTargets(s).map(f=>[f.target,f])),used=[]
  return raw.map(hit=>{
    const f=fields.get(hit?.target)
    if(!f)error('找不到强调对应的文字位置，请重新选择或移除')
    if(f.target.startsWith('part.')&&s.parts?.[Number(f.target.slice(5))]?.seriesKey&&hit.role!=='bold')error('seriesKey 已绑定系列颜色，只能叠加粗体')
    if(!roles.includes(hit.role))error('强调可选数字、底色、加粗或追踪色')
    const [a,b]=locate(f,hit)
    if(used.some(v=>v.field===f.target&&a<v.b&&b>v.a))error('同一段文字不能叠加多种强调，请缩小选区或更换原有强调')
    used.push({field:f.target,a,b})
    return {target:f.target,text:hit.text,role:hit.role,...(hit.occurrence!=null?{occurrence:hit.occurrence}:{})}
  })
}
// Resolve by field identity, not by searching the whole slide. Two labels
// or duplicate experiment values may have identical copy on the same page.
function binding(s,txt){
  const map=new Map()
  const bind=(key,node,start=0)=>{if(node)map.set(key,{node,start})}
  const by=(name)=>txt.filter(v=>v.name===name)
  const one=name=>txt.find(v=>v.name===name)
  const cv=one('Cover value')
  bind('title',cv||one('Title'))
  bind('body',cv?one('Title'):one('Subtitle')||one('Body'))
  bind('byline',one('Byline'));bind('take',one('Finding'));bind('label',one('Kicker'))
  const count=one('Metric')
  bind('metric',count,s.waffle&&s.metricLabel?s.metricLabel.length+3:0)
  bind('metricLabel',s.waffle?count:one('Metric explanation'))
  const focus=one('Focus')
  bind('focus',focus)
  if(s.focus&&s.sideTitle&&focus?.raw===s.focus+' '+s.sideTitle)bind('sideTitle',focus,s.focus.length+1)
  else bind('sideTitle',one('Panel heading'))
  bind('detail',one('Interpretation'))
  if(s.kind==='spread'){
    const notes=by('Annotation')
    let n=0
    s.parts.forEach((p,index)=>{if(p.type==='text')bind('part.'+index,notes[n++])})
  }
  for(const [col,name] of ['Reading label','Reading note'].entries())
    by(name).forEach((v,j)=>bind('readout.'+j+'.'+col,v))
  for(const [col,name] of ['Panel heading','Expression','Explanation','Count'].entries()){
    let k=0
    const actual=by(name)
    for(const [j,row] of (s.compare||[]).entries())if(row[col])bind('compare.'+j+'.'+col,actual[k++])
  }
  by('Figure label').forEach((v,j)=>bind('label.'+j,v))
  if(s.kind==='ledger'){
    let k=0
    for(const v of txt){
      if(v.name==='Point')bind('item.'+(k++)+'.0',v)
      if(v.name==='Item')bind('item.'+k+'.0',v)
      if(v.name==='Evidence')bind('item.'+(k++)+'.1',v)
    }
  }
  return map
}
function styledRun(text,base,t,role){
  if(!role)return {text,color:base.color,bold:base.bold}
  if(role==='highlight')return {text,color:t.ink,bold:base.bold,highlight:t.highlight,role}
  const requested=role==='number'?t.number:role==='accent'?t.accent:t.ink
  const bg=base.fill||t.paper
  const color=contrast(requested,bg)>=4.5?requested:
    contrast(base.color,bg)>=4.5?base.color:contrast('000000',bg)>contrast('FFFFFF',bg)?'000000':'FFFFFF'
  return {text,color,bold:true,role,...(color!==requested?{contrastFallback:true}:{})}
}
export function markText(s,nodes,t){
  if(!s.emphasis?.length)return
  const fields=new Map(emphasisTargets(s).map(f=>[f.target,f]))
  const places=binding(s,nodes.filter(v=>v.type==='text'))
  const groups=new Map()
  for(const hit of s.emphasis){
    const entry=fields.get(hit.target),{node,start}=places.get(hit.target)||{}
    if(!node||!entry||node.raw.slice(start,start+entry.text.length)!==entry.text)
      error('没有显示强调所对应的文字，请核对版式和位置 '+hit.target)
    const [a,b]=locate(entry,hit)
    if(!groups.has(node))groups.set(node,[])
    groups.get(node).push({a:a+start,b:b+start,role:hit.role})
  }
  for(const [v,hits] of groups){
    let cursor=0
    hits.sort((a,b)=>a.a-b.a)
    if(v.nativeWrap)v.marksInText=hits
    v.runs=v.lines.map(line=>{
      const lo=v.raw.indexOf(line,cursor),hi=lo+line.length
      if(lo<0||v.raw.slice(cursor,lo).trim())error('自动换行后无法确定强调位置')
      cursor=hi
      const mark=(a,b,role)=>{
        if(b>a)parts.push(styledRun(v.raw.slice(a,b),v,t,role))
      }
      let k=lo
      const parts=[]
      for(const {a,b,role} of hits){
        if(a>=hi||b<=lo)continue
        mark(k,Math.max(a,lo))
        mark(Math.max(a,lo),Math.min(b,hi),role)
        k=Math.min(b,hi)
      }
      mark(k,hi)
      return parts
    })
    if(v.raw.slice(cursor).trim()||!v.runs.flat().some(p=>p.role))
      error('强调片段没有出现在排版结果中')
  }
}
