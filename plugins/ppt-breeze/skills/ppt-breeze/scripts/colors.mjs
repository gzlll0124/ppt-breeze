import {themes} from './model.mjs'
const rgb=v=>[0,2,4].map(k=>parseInt(v.slice(k,k+2),16))
export function tint(v,b,f){
  const c=rgb(b)
  return rgb(v).map((x,i)=>Math.round((1-f)*x+f*c[i]).toString(16).padStart(2,'0')).join('').toUpperCase()
}
function Y(v){
  const A=rgb(v).map(k=>k/255).map(k=>k<=.04045?k/12.92:((k+.055)/1.055)**2.4)
  return A[0]*.2126+A[1]*.7152+A[2]*.0722
}
export function contrast(a,b){
  const c=Y(a),d=Y(b);return (Math.max(c,d)+.05)/(Math.min(c,d)+.05)
}
// A named comparison travels with its rows when the table is reordered.
// The band groups both rows. With a selected column, only its cells carry the figures in bold.
export function tableCellStyle(v,t,r,c){
  const pair=v.rowPair
  const member=r>0&&pair?.includes(v.rows[r][0])
  const active=pair?member&&(c===0||v.emphasis==null||c===v.emphasis):r===v.emphasisRow||c===v.emphasis
  const fill=r===0?t.faint:member?tint(t.table,t.paper,.91):t.paper
  let color=active?t.table:!r&&!t.semantic?t.accent:t.ink
  if(member&&contrast(color,fill)<4.5)color=t.ink
  return {color,fill,bold:!r||!!active}
}
function baseColors(d){
  const base=themes[d.theme]||themes.journal
  const v=String(d.color||'').replace(/^#/,'')
  const user=/^[a-fA-F\d]{6}$/.test(v)
  if(d.theme==='study'){
    let accent=user?v.toUpperCase():base.accent
    for(let i=0;i<30&&contrast(accent,'FFFFFF')<4.5;i++)accent=tint(accent,'0B121A',.08)
    return {...base,accent,first:'D6DADF',second:accent,division:'DCE0E5',neutral:'D6DADF',semantic:true}
  }
  let hue=user?v:({journal:'61A9F8',print:'E8936C',index:'627BD9',mono:'888888'}[d.theme]||'61A9F8')
  if(Y(hue)>.92)hue=tint(hue,base.ink,.27)
  const pale=tint(hue,'FFFFFF',Y(hue)>.35?.70:.81)
  let a=user?hue:base.accent
  while(contrast(a,pale)<4.55)a=tint(a,'070C17',.09)
  return {...base,neutral:'D6DADF',ink:user?tint(a,'081324',.71):base.ink,accent:a,
    muted:user?tint(a,'4D5263',.8):base.muted,paper:'FFFFFF',
    faint:tint(hue,'FFFFFF',.86),line:tint(a,'FFFFFF',.69),
    division:tint(hue,'FFFFFF',.759),first:tint(hue,'FFFFFF',.42),second:tint(hue,a,.2)}
}
// Text, background and table accents carry different information. A bare
// theme is unchanged, with no automatic recoloring based on digit patterns.
export function colors(d){
  const extra={...(d.surface?{baseSurface:d.surface}:{}),...(d.language?{language:d.language}:{}),...(d.faces?{faces:d.faces}:{})}
  const paper={white:'FFFFFF',warm:'FCFAF5',gray:'F6F7F8'}[d.paper]
  const base={...baseColors(d),typography:d.typography,...extra}
  if(paper){
    base.paper=paper
    base.accent=foreground(base.accent,[paper])
    base.muted=foreground(base.muted,[paper])
    if(base.semantic)base.second=base.accent
  }
  const selected=(k,def)=>{
    const x=d.palette?.[k]
    return typeof x==='string'&&/^#?[a-f0-9]{6}$/i.test(x)?x.replace(/^#/,'').toUpperCase():def
  }
  function foreground(x,on){
    for(let i=0;i<40&&on.some(v=>contrast(x,v)<4.5);i++)x=tint(x,'101722',.09)
    return x
  }
  if(d.theme==='mono'){
    // Preserve neutral handouts when the author requests a warm paper.
    const gray={...themes.mono,paper:{warm:'FAFAFA',gray:'F7F7F7'}[d.paper]||'FFFFFF'}
    return {...gray,...extra,typography:d.typography,number:gray.ink,highlight:'E4E4E4',table:gray.accent,groups:d.palette?.groups,
      first:'CCCCCC',second:gray.accent,division:'DDDDDD',neutral:'D7D7D7',mono:true}
  }
  let highlight=selected('highlight','FFE994')
  // A highlighter keeps ink dark and the supporting text legible.
  for(let i=0;i<36&&contrast(highlight,base.ink)<7;i++)highlight=tint(highlight,'FFFFFF',.14)
  const number=foreground(selected('number','AC3229'),[base.paper])
  const table=d.palette?.table?foreground(selected('table',base.accent),[base.paper,base.faint]):base.accent
  return {...base,number,highlight,table,groups:d.palette?.groups}
}
