import {joinMeasures} from './model.mjs'

// The layout estimate reserves the box. Its soft breaks are not the author's.
// Preserve explicit lines, one-line labels, measured overrides and artwork.
const names=new Set(['Body','Subtitle','Annotation','Explanation','Interpretation','Reading note'])
export const runningText=n=>n.type==='text'&&names.has(n.name)
export function flows(v,part){
  return runningText(v)&&v.role==='text'&&v.align==='left'&&
    !v.fill&&!v.bold&&v.lines.length>1&&!/[\n\t]/u.test(v.raw)&&
    part?.wrap!=='fixed'&&part?.advance===undefined&&v.w>=v.fs*8&&
    /(?:\p{L}{3}|[\u3400-\u9fff])/u.test(v.raw)
}
// Reassemble soft breaks by indexing the source, not joining with spaces:
// auto breaks within a Chinese sentence need no spaces, Latin words do.
// A regular space within a measurement can turn into one nonbreaking space.
// Offsets are unchanged even if digits and units use different fonts.
export function asParagraph(v){
  if(!v.nativeWrap||v.lines.length===1)return v
  const raw=v.raw,line=joinMeasures(raw)
  const out={...v,lines:[line]}
  if(!v.runs)return out
  let pos=0
  const pieces=[]
  for(const row of v.runs){
    const text=row.map(r=>r.text).join('')
    const at=raw.indexOf(text,pos)
    if(at<0||raw.slice(pos,at).trim())throw Error('正文断行与原文不一致')
    if(at>pos){
      // Match the authored selection, not the neighbors' fonts. Separate
      // selections may look identical and a single one may span a number.
      const hit=v.marksInText?.find(h=>h.a<pos&&h.b>at)
      const gap=line.slice(pos,at)
      const ref=hit&&pieces.at(-1)?.role===hit.role?pieces.at(-1):null
      pieces.push({text:gap,bold:ref?.bold??v.bold,color:ref?.color??v.color,
        ...(ref?{role:ref.role,highlight:ref.highlight}:{})})
    }
    pos=at
    for(const r of row){
      const end=pos+r.text.length
      pieces.push({...r,text:line.slice(pos,end)})
      pos=end
    }
  }
  if(pos!==raw.length||pieces.map(r=>r.text).join('')!==line)throw Error('正文的格式范围与原文不一致')
  return {...out,runs:[pieces]}
}
