// Captions use the same planned lines and font runs in SVG and DrawingML.
// Old one-line handwriting keeps its original markup and geometry.
import {cssFont,resolveFaces} from './voices.mjs'
import {figureParts,typeSets,subheadItalic} from './type.mjs'

export function textStyle(raw){
  if(raw.textStyle===undefined)return {}
  if(!['theme','hand'].includes(raw.textStyle))
    throw Error('手绘示意 · textStyle 请选择 theme 或 hand')
  return {textStyle:raw.textStyle}
}

// Fold an authored break only inside the same caption. In Chinese a break
// between two Han characters does not introduce an interword space.
export function nodeWords(s){
  return s.replace(/(\p{Script=Han})[ \t]*(?:\r\n?|\n)[ \t]*(?=\p{Script=Han})/gu,'$1')
    .replace(/[ \t]*(?:\r\n?|\n)[ \t]*/gu,' ')
}
export function captionWords(item){
  return item?.kind==='node'&&typeof item.text==='string'?nodeWords(item.text):item?.text
}
export const lineAdvance=(size,style)=>size*(style==='theme'?1.32:1.58)
const east=/[\u2e80-\u9fff\uf900-\ufaff\uff01-\uff60]/u
const segments=/[\u2e80-\u9fff\uf900-\ufaff\uff01-\uff60]+|[^\u2e80-\u9fff\uf900-\ufaff\uff01-\uff60]+/gu

function themeLine(text,heading,t){
  const face=resolveFaces(t,typeSets),italic=heading&&subheadItalic(t,text)
  const pair=face?.[heading?'sub':'body']||['Microsoft YaHei',t.semantic?'Segoe UI':'Aptos']
  return text.match(segments).flatMap(part=>{
    const cn=east.test(part),family=pair[cn?0:1]
    return figureParts(part,family,t).map(({text,font})=>({
      text,font,ea:pair[0],lang:cn?'zh-CN':'en-US',
      bold:heading&&!/(?:Semi[Bb]old|Bold|Black)$/u.test(font),
      italic:italic&&!cn
    }))
  })
}
export function planCaption(u,t,inherited){
  const style=u.textStyle??inherited??'hand'
  const theme=style==='theme',lines=u.text.split('\n')
  const hand=text=>/[\u2e80-\u9fff]/u.test(text)?'KaiTi':'Segoe Print'
  if(!theme&&lines.length===1)return {font:hand(u.text)}
  const rows=lines.map((text,i)=>theme?themeLine(text,u.kind==='node'&&i===0,t):
    [{text,font:hand(text),ea:'KaiTi',lang:east.test(text)?'zh-CN':'en-US',bold:true}])
  return {font:rows[0][0].font,rows,lead:lineAdvance(u.size,style),textStyle:style}
}
export function captionSVG(k,x,y,esc){
  const face=name=>esc(k.textStyle==='theme'?cssFont(name):
    name==='KaiTi'?'KaiTi, STKaiti, Kaiti SC, serif':'Segoe Print, Comic Sans MS, cursive')
  const q=n=>Math.round(n*100)/100
  return k.rows.map((row,i)=>{
    const baseline=y+(i-(k.rows.length-1)/2)*k.lead+k.size*.345
    const runs=row.map(r=>'<tspan font-family="'+face(r.font)+'"'+(r.italic?' font-style="italic"':'')+' font-weight="'+(r.bold?'700':'400')+'">'+esc(r.text)+'</tspan>').join('')
    return '<text x="'+x+'" y="'+q(baseline)+'" text-anchor="middle" xml:space="preserve" font-size="'+k.size+'" fill="#'+k.color+'">'+runs+'</text>'
  }).join('')
}
