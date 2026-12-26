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
      case 'row':return n.items.map(render).join('')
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
        return element('r','<m:rPr><m:sty m:val="'+(n.italic?'i':'p')+'"/></m:rPr>'+style+element('t',esc(n.value)))
      default:throw Error('公式结构不受支持')
    }
  }
  const align={left:'l',center:'ctr',right:'r'}[v.align]
  return '<p:txBody><a:bodyPr wrap="none" lIns="0" tIns="0" rIns="0" bIns="0" anchor="ctr"><a:noAutofit/></a:bodyPr>'+
    '<a:lstStyle/><a:p><a:pPr algn="'+align+'"><a:buNone/></a:pPr>'+
    '<a14:m xmlns:a14="'+ns14+'"><m:oMathPara xmlns:m="'+nsMath+'">'+
    '<m:oMathParaPr><m:jc m:val="'+v.align+'"/></m:oMathParaPr><m:oMath>'+render(v.tree)+
    '</m:oMath></m:oMathPara></a14:m></a:p></p:txBody>'
}
export function equationShape(v,id=0){
  return '<p:sp><p:nvSpPr><p:cNvPr id="'+id+'" name="'+v.name+'" descr="'+esc(v.raw)+'"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr>'+
    '<p:spPr><a:xfrm><a:off x="'+emu(v.x)+'" y="'+emu(v.y)+'"/><a:ext cx="'+emu(v.w)+'" cy="'+emu(v.h)+'"/></a:xfrm>'+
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
