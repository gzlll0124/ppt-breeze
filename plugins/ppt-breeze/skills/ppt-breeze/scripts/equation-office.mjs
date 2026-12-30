// Only the fixed nodes produced by parseEquation are mapped to Office Math.
// A formula is one ordinary, transparent PowerPoint text shape. No second
// picture, group or AlternateContent fallback is placed over the equation.
const ns14='http://schemas.microsoft.com/office/drawing/2010/main'
const nsMath='http://schemas.openxmlformats.org/officeDocument/2006/math'
const emu=n=>Math.round(n*9525)
const face='Cambria Math'
const fonts=['latin','ea','cs'].map(k=>'<a:'+k+' typeface="'+face+'"/>').join('')
const esc=s=>s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;')
function mathBody(v){
  const sz=Math.round(v.fs*75)
  const style='<a:rPr lang="en-US" sz="'+sz+'" dirty="0"><a:solidFill><a:srgbClr val="'+v.color+'"/></a:solidFill>'+fonts+'</a:rPr>'
  const control='<m:ctrlPr>'+style+'</m:ctrlPr>'
  const element=(tag,body)=>'<m:'+tag+'>'+body+'</m:'+tag+'>'
  function render(n){
    switch(n.kind){
      case 'row':return n.items.map(v=>render(v)+(v.spaceAfter?render({kind:'operator',value:'\u2009'}):'')).join('')
      case 'radical':
        return element('rad',element('radPr','<m:degHide m:val="1"/>'+control)+element('deg','')+element('e',render(n.body)))
      case 'sum':{
        const props='<m:chr m:val="∑"/><m:limLoc m:val="'+(n.sub&&n.sup?'undOvr':'subSup')+'"/><m:grow m:val="0"/>'+
          '<m:subHide m:val="'+(n.sub?0:1)+'"/><m:supHide m:val="'+(n.sup?0:1)+'"/>'+control
        return element('nary',element('naryPr',props)+element('sub',n.sub?render(n.sub):'')+
          element('sup',n.sup?render(n.sup):'')+element('e',render(n.body)))
      }
      case 'fraction':
        return element('f',element('fPr','<m:type m:val="bar"/>'+control)+element('num',render(n.num))+element('den',render(n.den)))
      case 'fenced':
        return element('d',element('dPr','<m:begChr m:val="'+n.open+'"/><m:endChr m:val="'+n.close+'"/><m:grow m:val="1"/>'+control)+element('e',render(n.body)))
      case 'script':{
        const tag=n.sub&&n.sup?'sSubSup':n.sub?'sSub':'sSup'
        return element(tag,element(tag+'Pr',control)+element('e',render(n.base))+
          (n.sub?element('sub',render(n.sub)):'')+(n.sup?element('sup',render(n.sup)):''))
      }
      case 'number':case 'operator':case 'letter':
        return element('r','<m:rPr><m:sty m:val="'+(n.italic?'i':'p')+'"/></m:rPr>'+style+element('t',esc(n.roman?n.value.replaceAll('-','‐'):n.value)))
      default:throw Error('公式结构不受支持')
    }
  }
  const align={left:'l',center:'ctr',right:'r'}[v.align]
  // Older formula frames left the text direction implicit. Preserve their
  // exact body only for whole-file checks of pre-natural-frame exports.
  const direction=v.legacyEquationFrame?'':' vert="horz"'
  return '<p:txBody><a:bodyPr wrap="none"'+direction+' lIns="0" tIns="0" rIns="0" bIns="0" anchor="ctr"><a:noAutofit/></a:bodyPr>'+
    '<a:lstStyle/><a:p><a:pPr algn="'+align+'"><a:buNone/></a:pPr>'+
    '<a14:m xmlns:a14="'+ns14+'"><m:oMathPara xmlns:m="'+nsMath+'">'+
    '<m:oMathParaPr><m:jc m:val="'+v.align+'"/></m:oMathParaPr><m:oMath>'+render(v.tree)+
    '</m:oMath></m:oMathPara></a14:m></a:p></p:txBody>'
}
// Frame estimates are in em. Only the renderer knows the exact glyph metrics.
// Use script sizes, unary signs and the shape of a fraction rather than the
// length of its linear transcription. A/B and a stacked fraction differ.
const advances=new Map([
  ['ι',.27],['ilΙ',.34],['jtIJ',.405],['cerszεζτ',.49],['⋆',.52],
  ['bfhnopqvxyγδηνξορχκυμLSΓΖΡΣΞΧΕ',.565],['adgkuαβθπσϑΑΒΔΛΤΥ',.62],
  ['ABCEFGPRTVXYZΚΘΟΠΝΗΩ',.66],['DHKNOQUφϕψ',.73],['wωΦΨΜ',.77],['mM∞',.85],['W',.97]
].flatMap(([letters,w])=>[...letters].map(c=>[c,w])))
// Approximate Cambria Math upright advances, including narrow i/l and wide m.
export function romanWidth(text){
  let w=0
  for(const c of text)w+=c==='-' ? .33 : /[ilj]/u.test(c) ? .275 : /[ftIJ]/u.test(c) ? .32 : /[crsz]/u.test(c) ? .43 :
    /[aegvxy]/u.test(c) ? .49 : /[mwMW]/u.test(c) ? .83 : /[A-Z]/u.test(c) ? .625 : .55
  return w
}
function naturalSize(n,script=false,unary=false){
  if(!n)return {w:0,h:0}
  switch(n.kind){
    case 'row':{
      const terms=n.items.map((v,i)=>naturalSize(v,script,i===0||n.items[i-1].kind==='operator'))
      return {w:terms.reduce((s,v,i)=>s+v.w+(n.items[i].spaceAfter ? .167 : 0),0),h:Math.max(...terms.map(v=>v.h))}
    }
    case 'radical':{
      const body=naturalSize(n.body,script)
      // Cambria Math switches to taller radical glyphs for stacked content.
      const h=body.h<1.32?body.h+.25:body.h<2.4?2.4:body.h*1.36
      return {w:body.w+.98+.06*Math.max(0,h-2),h}
    }
    case 'sum':{
      const body=naturalSize(n.body,script),lo=naturalSize(n.sub,true),hi=naturalSize(n.sup,true)
      const both=n.sub&&n.sup,limit=Math.max(lo.w,hi.w)
      const w=both?Math.max(1.48,.69*limit+.21):1.53+.72*Math.max(.55,limit)
      const h=(both?3.24:2.55)+.65*(Math.max(0,lo.h-1.2)+Math.max(0,hi.h-1.2))
      const nested=n.body.items?.[0]?.kind==='sum'
      return {w:body.w+w+(nested ? .34 :0),h:Math.max(h,body.h)}
    }
    case 'fraction':{
      const top=naturalSize(n.num),bottom=naturalSize(n.den)
      const extra=v=>v.kind==='script'?(v.sub&&v.sup ? .26 : .195):
        v.kind==='row'?Math.max(0,...v.items.map(extra)):0
      return {w:Math.max(top.w,bottom.w)+.045,h:top.h+bottom.h-.155+extra(n.num)+extra(n.den)}
    }
    case 'script':{
      const base=naturalSize(n.base,script),high=naturalSize(n.sup,true),low=naturalSize(n.sub,true)
      const tail=n.sub&&(n.sub.kind==='script'||/[gjpqyβμρφψ]/u.test(n.sub.value||'')||
        n.sub.items?.some(v=>v.value==='/'||/[gjpqyβμρφψ]/u.test(v.value||'')))
      // A power on parentheses sits higher than a power on a digit.
      // Separate upper and lower bounds need space on both sides of the baseline.
      const h=Math.max(0,high.h-1.2,low.h-1.2)*.67
      if(n.base.open==='‖'&&base.h<1.4)return {w:base.w+.7*Math.max(high.w,low.w)+.09,h:1.26+h}
      const lift=!n.sup ? 0 : base.h>1.29 ? .21 : n.base.kind==='fenced' ? .15 : n.sub ? 0 : .045
      const label=[n.sub,n.sup].find(f=>f?.roman&&f.value?.includes('-'))
      const pad=label?romanWidth(label.value)*.06:n.base.value==='∇'&&n.sub?.kind==='letter'? .24 : n.roman ? .07 : 0
      return {w:base.w+.7*Math.max(high.w,low.w)+(n.sub?.kind==='letter' ? .06 : .093)+pad,
        h:base.h+h+(n.sub&&n.sup ? .18 : tail ? .097 : 0)+lift}
    }
    case 'fenced':{
      const body=naturalSize(n.body,script)
      if(n.open==='‖'&&body.h<1.4)return {w:body.w+1.1,h:1.2}
      const nested=n.body.items.some(i=>i.kind==='fenced')
      return {w:body.w+.83*Math.sqrt(body.h/1.2),h:body.h+(body.h>=1.29 ? .11 : nested ? .153 : 0)}
    }
    case 'number':return {w:n.value.length*.556-(n.value.includes('.') ? .35 : 0),h:1.2}
    case 'operator':return {w:n.value===',' ? .21 : n.value==='/' ? .49 : n.value==='·' ? .73 :
      (unary||script)&&/^[+−±]$/u.test(n.value) ? .755 : /^[=≈≠≤≥→]$/u.test(n.value) ? 1.3 : 1.19,h:1.2}
    case 'letter':return {w:n.roman?romanWidth(n.value):(advances.get(n.value)??.60),h:1.2}
    default:throw Error('公式结构不受支持')
  }
}
export function mathFrame(v){
  const size=naturalSize(v.tree)
  size.w+=.238
  // In a coordinate list Office adds punctuation spacing between its
  // arguments. Reserve a thin space at each separator of longer tuples.
  // Don't widen thousands separators, short pairs or summation indices.
  if(!v.legacySpacing)for(const n of v.tree?.items??[]){
    if(n.kind!=='fenced'||n.open==='‖')continue
    const commas=n.body.items.filter(x=>x.kind==='operator'&&x.value===',').length
    if(commas>1)size.w+=commas*.17
  }
  // planEquation already checks the reserved area. Fit the padded frame
  // with a single ratio, including tight legacy slots; do not resize type.
  const k=Math.min(1.04,v.w/(size.w*v.fs),v.h/(size.h*v.fs))
  const w=size.w*k*v.fs,h=size.h*k*v.fs
  return {x:v.x+(v.w-w)*({left:0,center:.5,right:1}[v.align]),y:v.y+(v.h-h)/2,w,h}
}
export function equationShape(v,id=0){
  const box=v.legacyEquationFrame?v:mathFrame(v)
  const x=emu(box.x),y=emu(box.y)
  const w=v.legacyEquationFrame?emu(box.w):Math.min(emu(box.w),emu(v.x+v.w)-x)
  const h=v.legacyEquationFrame?emu(box.h):Math.min(emu(box.h),emu(v.y+v.h)-y)
  return '<p:sp><p:nvSpPr><p:cNvPr id="'+id+'" name="'+v.name+'" descr="'+esc(v.raw)+'"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr>'+
    '<p:spPr><a:xfrm><a:off x="'+x+'" y="'+y+'"/><a:ext cx="'+w+'" cy="'+h+'"/></a:xfrm>'+
    '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/><a:ln><a:noFill/></a:ln></p:spPr>'+mathBody(v)+'</p:sp>'
}
export function installEquations(xml,page){
  const todo=new Map(page.nodes.filter(v=>v.type==='equation').map(v=>[v.name,v]))
  if(!todo.size)return xml
  const result=xml.replace(/<p:sp>[\s\S]*?<\/p:sp>/g,sp=>{
    const name=sp.match(/<p:cNvPr\b[^>]*\bname="(Equation \d+)"/)?.[1]
    if(!todo.has(name))return sp
    const v=todo.get(name)
    todo.delete(name)
    return equationShape(v)
  })
  if(todo.size)throw Error('公式未写入，请检查导出结构')
  return result
}
