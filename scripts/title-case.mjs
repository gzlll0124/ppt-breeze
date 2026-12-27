// Editorial suggestion only. Existing copy, quoted text, beat anchors,
// measurement units and bound strings must never be rewritten on import.
const minor=new Set('a an the and but for nor or so yet as at by in of on per to via vs'.split(' '))
const protectedWords=new Set('pH dB bps kbps atm kcal kJ cal eV mAh kPa cmH2O mA μA μm ms ns ps µs μs mm cm km nm min sec kg mg lb oz ml mmol mol kB kHz GHz kW kWh bpm fps rpm px pt dpi ppb ppm log sin cos tan ln exp argmax rms'.split(' '))
const token=/“[^”]*”|"[^"]*"|‘[^’]*’|'[^'\n]*'|\x60[^\x60]*\x60|[\p{L}\p{M}\p{N}_]+(?:[’'][\p{L}]+)*/gu
export function titleCase(text){
  if(typeof text!=='string'||/[\p{Script=Han}\p{Script=Katakana}\p{Script=Hiragana}\p{Script=Hangul}]|:\/\/|[<=>\\{}^@]|(?:^|\s)[A-Za-z]\s*[-+*/×÷±−]\s*\w/u.test(text))return text
  const words=[...text.matchAll(token)]
  if(!words.some(([s])=>/^[a-zA-Z]{3,}$/.test(s)))return text
  let i=0
  return text.replace(token,(s,k)=>{
    const j=i++,prev=words[j-1],prevWord=prev?.[0]||''
    if(!/^[A-Za-z]+(?:['’][a-z]+)*$/.test(s)||/[A-Z]/.test(s.slice(1))||protectedWords.has(s))return s
    if(/^\d/.test(prevWord)&&/^(?:[a-z]|min|[a-z]{1,3}bps|[a-z]*mol)$/.test(s))return s
    const before=text.slice(prev?prev.index+prevWord.length:0,k)
    const main=!j||j===words.length-1||/[:—!?]/u.test(before)||/,\s*\n/.test(before)
    if(s.length===1&&!/^a$/i.test(s))return s
    if(!main&&minor.has(s.toLowerCase()))return s
    return s[0].toUpperCase()+s.slice(1)
  })
}
// Review generated English headings without altering source strings or spoken cues.
// Ambiguous trailing dots in citations, initialisms, units and code are left alone.
export function headingPeriod(text){
  const s=String(text??'').trim()
  if(!/[a-z]\.$/i.test(s)||!/[a-z]{2,}\s/i.test(s)||/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]|:\/\/|["“”‘\x60]|(?:^|\s)\x27/u.test(s))return false
  if(protectedWords.has(s.slice(0,-1).split(/\s+/).at(-1))||/[<=>\\{}^@]/.test(s))return false
  return !/(?:^|\s)(?:[a-z]|[\w-]*\.[\w.-]+|al|etc|figs?|refs?|inc|corp|co|ltd|jr|sr|prof|dr|vs|no|vol|approx|misc|est|min|max|std|dept|univ)\.$/i.test(s)
}
export function titleTrial(slide,node,measure){
  const t=slide.title,choice=titleCase(t)
  if(!node||choice===t)return
  const lines=choice.split('\n')
  const wider=lines.length===node.lines.length&&lines.some((s,i)=>{
    const r=node.runs?.[i]||[]
    return (measure(s)*1.028+(r.some(v=>v.italic)||node.italic ? .13 : 0))*Math.max(node.fs,...r.map(v=>v.fs||0))+3>node.w
  })
  return {choice,checkFit:wider||lines.length!==node.lines.length}
}
