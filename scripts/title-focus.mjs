// The author chooses a phrase on one line or one of two explicit lines.
// Keep one native title, one reading-order entry and the original outline.
import {colorAt} from './surface.mjs'
import {contrast} from './colors.mjs'
import {resolveFaces} from './voices.mjs'
import {typeSets} from './type.mjs'
const fail=msg=>{throw Error('titleFocus · '+msg)}
const looksLikeCode=v=>/\b(?:[A-Z]{2,}|[B-HJ-Z])\b|[a-z][A-Z]|\b[A-Za-z]-[A-Za-z]\b/.test(v)
const plainWords=v=>/^\p{Script=Latin}[\p{Script=Latin}\p{M} \-’'.,!?…:–—]*$/u.test(v)&&!looksLikeCode(v)
const canGrow=v=>plainWords(v)||(/\p{Script=Han}/u.test(v)&&/^[\p{Script=Han}\p{Script=Latin}\p{M} ，、。！？…——《》“”.,!?'’:-]+$/u.test(v)&&!looksLikeCode(v))
const round=n=>Math.round(1.5*n)/1.5

function checkInline(title,text){
  const start=title.indexOf(text),end=start+text.length
  if(/[\n\t\u2028\u2029]/u.test(title)||text!==text.trim()||!/[\p{L}\p{N}]/u.test(text))
    fail('inline 需要单行题名与不含首尾空格的短语')
  if(start<0||start!==title.lastIndexOf(text))fail('请选题名中只出现一次的原文')
  const left=title.slice(0,start),right=title.slice(end)
  if(!/[\p{L}\p{N}]/u.test(left+right))fail('行内强调只选题名的一部分')
  // Include the sign and unit of a reading. Keep an apostrophe or hyphen
  // inside its word. Do not require spaces around a Chinese phrase.
  const words=/[\p{Script=Latin}\p{N}\p{M}_]+(?:[-‐‑’'][\p{Script=Latin}\p{N}\p{M}_]+)*/gu
  const numbers=/[+\-−±]?\p{Nd}+(?:[,.，．]\p{Nd}+)*(?:[eE][+−-]?\p{Nd}+)?(?:[ \u00a0\u202f]*[%％‰°])?/gu
  for(const pattern of [words,numbers])for(const m of title.matchAll(pattern)){
    const a=m.index,b=a+m[0].length
    if(a<start&&start<b||a<end&&end<b)fail('请完整选择词语、代号或读数')
  }
  if(/[\uD800-\uDBFF\u200d]$/.test(left)||/^[\uDC00-\uDFFF\u200d\p{M}]/u.test(right)||
     /^[\p{M}\u200d]|\u200d$/u.test(text))fail('请选中完整字符')
}

export function normalizeTitleFocus(s,f){
  if(!['cover','closing','spread'].includes(s.kind))fail('适用于封面、结尾与自由排版题名')
  if(!f||typeof f!=='object'||Array.isArray(f)||typeof f.text!=='string'||
     Object.keys(f).some(k=>!['text','mode','scale','italic'].includes(k)))fail('请填写 text，可选 mode、scale 和 italic')
  const inline=f.mode==='inline'
  if(f.mode!==undefined&&!inline)fail('单行题名用 mode: "inline"，原有两行题名省略 mode')
  const lines=s.title.split('\n')
  if(inline)checkInline(s.title,f.text)
  else if(lines.length!==2||lines.some(l=>!l.trim()||l.trim()!==l)||lines.filter(l=>l===f.text).length!==1)
    fail('请手动断成两行，text 须与其中唯一一行的原文完全一致')
  if(s.emphasis?.some(e=>e.target==='title'))fail('请勿在同一标题叠加 emphasis 和 titleFocus')
  if(s.kind==='spread'){
    const p=s.parts.find(v=>v.type==='title')
    if(!['title','display'].includes(p.role))fail('自由排版的题名请用 title 或 display 角色')
    if(!inline&&p.maxLines===1)fail('自由排版的两行题名需要两行空间')
    if(p.fill||p.tone&&p.tone!=='ink')fail('题名沿用纸面和全稿配色，请移除标题的填色与自定义字色')
  }
  const scale=f.scale===undefined?1:f.scale
  if(inline&&scale!==1)fail('行内题名保持等大，省略 scale 或使用 1')
  if(!Number.isFinite(scale)||scale<1||scale>1.25)fail('scale 使用 1 至 1.25 的数字')
  if(scale>1&&!canGrow(f.text))fail('数字、代号和算式不放大，可改用等大正体')
  if(f.italic!==undefined&&typeof f.italic!=='boolean')fail('italic 使用布尔值')
  if(f.italic&&!plainWords(f.text))fail('斜体留给自然英文短语，汉字、代号、数字和公式保持正体')
  return {text:f.text,scale,...(inline?{mode:'inline'}:{}),...(f.italic===undefined?{}:{italic:f.italic})}
}

function wantsItalic(f,t){
  return plainWords(f.text)&&(f.italic??t.faces?.latin?.italicCover??true)
}
// Fixed pitch lets PowerPoint and the SVG preview keep the same line count.
// Reserve the italic's final stroke and descenders before allocating space.
export function fitTitleFocus(s,t,w,h,size,min,lh,units){
  const f=s.titleFocus,lines=s.title.split('\n'),i=f.mode==='inline'?0:lines.indexOf(f.text)
  const italic=wantsItalic(f,t)
  for(let x=size;x>=min-.01;x-=2/3){
    const fs=round(x),large=round(fs*f.scale)
    const lead=round(Math.max(fs*lh,large*1.13))
    if(lines.length*lead>h+.05)continue
    const wide=lines.some((l,j)=>(units(l)*1.028+(j===i&&italic ? .13 : 0))*(j===i?large:fs)+3>w)
    if(!wide)return {fs,lead,lines}
  }
  if(f.mode==='inline')fail('单行题名放不下。请缩短文字、扩大标题区域或改选自然停顿处的两行方案')
  fail('两行标题放不下。先缩短题名，或增大标题区域，或把 scale 调回 1')
}

export function styleTitleFocus(s,t,nodes,surface){
  const f=s.titleFocus,v=nodes.find(o=>o.name==='Title')
  const inline=f.mode==='inline'
  if(!v||v.runs||v.lines.length!==(inline?1:2)||v.raw!==s.title)fail('标题丢失、变形或出现多重标记')
  const family=resolveFaces(t,typeSets)
  const on=surface?[0,.5,1].flatMap(k=>[0,.5,1].map(j=>colorAt(surface,(v.x+k*v.w)/1280,(v.y+j*v.h)/720))):[t.paper]
  const visible=c=>on.every(b=>contrast(c,b)>=4.5)
  if(!visible(t.ink))fail('请把标题移到与正文字色对比足够的纸面')
  const accent=visible(t.accent)?t.accent:t.ink
  v.bold=false;v.italic=false;v.color=t.ink
  function run(text){
    const pick=text===f.text
    const latin=/^[\p{Script=Latin}\p{N}\p{M}\p{P}\p{Zs}\p{Sm}]+$/u.test(text)
    const font=latin?(family?.cover||v.font):v.font
    return {text,font,bold:false,italic:pick&&wantsItalic(f,t),color:pick?accent:t.ink,fs:pick?round(v.fs*f.scale):v.fs}
  }
  v.runs=v.lines.map(line=>{
    if(!inline)return [run(line)]
    const i=line.indexOf(f.text)
    return [line.slice(0,i),f.text,line.slice(i+f.text.length)].filter(Boolean).map(run)
  })
}
