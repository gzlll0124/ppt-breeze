// Optional, authored two-line title. Keep one native shape, one reading-order
// entry, and both lines in the speaker's outline. Never split prose by width.
import {colorAt} from './surface.mjs'
import {contrast} from './colors.mjs'
import {resolveFaces} from './voices.mjs'
import {typeSets} from './type.mjs'
const fail=msg=>{throw Error('titleFocus · '+msg)}
const looksLikeCode=v=>/\b(?:[A-Z]{2,}|[B-HJ-Z])\b|[a-z][A-Z]|\b[A-Za-z]-[A-Za-z]\b/.test(v)
const plainWords=v=>/^\p{Script=Latin}[\p{Script=Latin}\p{M} \-’'.,!?…:–—]*$/u.test(v)&&!looksLikeCode(v)
const canGrow=v=>plainWords(v)||(/\p{Script=Han}/u.test(v)&&/^[\p{Script=Han}\p{Script=Latin}\p{M} ，、。！？…——《》“”.,!?'’:-]+$/u.test(v)&&!looksLikeCode(v))
const round=n=>Math.round(1.5*n)/1.5

export function normalizeTitleFocus(s,f){
  if(!['cover','closing','spread'].includes(s.kind))fail('适用于封面、结尾与自由排版题名')
  if(!f||typeof f!=='object'||Array.isArray(f)||typeof f.text!=='string'||
     Object.keys(f).some(k=>!['text','scale','italic'].includes(k)))fail('请填写 text，可选 scale 和 italic')
  const lines=s.title.split('\n')
  if(lines.length!==2||lines.some(l=>!l.trim()||l.trim()!==l)||lines.filter(l=>l===f.text).length!==1)
    fail('请手动断成两行，text 须与其中唯一一行的原文完全一致')
  if(s.emphasis?.some(e=>e.target==='title'))fail('请勿在同一标题叠加 emphasis 和 titleFocus')
  if(s.kind==='spread'){
    const p=s.parts.find(v=>v.type==='title')
    if(!['title','display'].includes(p.role)||p.maxLines===1)fail('自由排版的标题需要两行空间，role 为 title 或 display')
    if(p.fill||p.tone&&p.tone!=='ink')fail('题名沿用纸面和全稿配色，请移除标题的填色与自定义字色')
  }
  const scale=f.scale===undefined?1:f.scale
  if(!Number.isFinite(scale)||scale<1||scale>1.25)fail('scale 使用 1 至 1.25 的数字')
  if(scale>1&&!canGrow(f.text))fail('数字、代号和算式不放大，可改用等大正体')
  if(f.italic!==undefined&&typeof f.italic!=='boolean')fail('italic 使用布尔值')
  if(f.italic&&!plainWords(f.text))fail('斜体留给自然英文短语，汉字、代号、数字和公式保持正体')
  return {text:f.text,scale,...(f.italic===undefined?{}:{italic:f.italic})}
}

function wantsItalic(f,t){
  return plainWords(f.text)&&(f.italic??t.faces?.latin?.italicCover??true)
}
// Fixed pitch lets PowerPoint and the SVG preview keep the same line count.
// Reserve the italic's final stroke and descenders before allocating space.
export function fitTitleFocus(s,t,w,h,size,min,lh,units){
  const f=s.titleFocus,lines=s.title.split('\n'),i=lines.indexOf(f.text)
  const italic=wantsItalic(f,t)
  for(let x=size;x>=min-.01;x-=2/3){
    const fs=round(x),large=round(fs*f.scale)
    const lead=round(Math.max(fs*lh,large*1.13))
    if(2*lead>h+.05)continue
    const wide=lines.some((l,j)=>(units(l)*1.028+(j===i&&italic ? .13 : 0))*(j===i?large:fs)+3>w)
    if(!wide)return {fs,lead,lines}
  }
  fail('两行标题放不下。先缩短题名，或增大标题区域，或把 scale 调回 1')
}

export function styleTitleFocus(s,t,nodes,surface){
  const f=s.titleFocus,v=nodes.find(o=>o.name==='Title')
  if(!v||v.runs||v.lines.length!==2||v.raw!==s.title)fail('标题丢失、变形或出现多重标记')
  const family=resolveFaces(t,typeSets)
  const on=surface?[0,.5,1].flatMap(k=>[0,.5,1].map(j=>colorAt(surface,(v.x+k*v.w)/1280,(v.y+j*v.h)/720))):[t.paper]
  const visible=c=>on.every(b=>contrast(c,b)>=4.5)
  if(!visible(t.ink))fail('请把标题移到与正文字色对比足够的纸面')
  const accent=visible(t.accent)?t.accent:t.ink
  v.bold=false;v.italic=false;v.color=t.ink
  v.runs=v.lines.map(text=>{
    const pick=text===f.text
    const latin=/^[\p{Script=Latin}\p{N}\p{M}\p{P}\p{Zs}\p{Sm}]+$/u.test(text)
    const font=latin?(family?.cover||v.font):v.font
    return [{text,font,bold:false,italic:pick&&wantsItalic(f,t),color:pick?accent:t.ink,fs:pick?round(v.fs*f.scale):v.fs}]
  })
}
