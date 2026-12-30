// A small, closed expression language shared by Node and the offline preview.
// The only user strings which reach a math run are recognized glyphs/numbers.
import {romanWidth,mathFrame} from './equation-office.mjs'
const greek='αβγδεζηθικλμνξοπρστυφχψω'
const functions=new Set(['\\ln','\\log','\\exp','\\sin','\\cos','\\max','\\min'])
const names='alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi omicron pi rho sigma tau upsilon phi chi psi omega'.split(' ')
const commands=new Map(Object.entries({
  partial:'∂',nabla:'∇',sum:'∑','|':'‖',
  times:'×',cdot:'·',div:'÷',pm:'±',le:'≤',leq:'≤',ge:'≥',geq:'≥',ne:'≠',neq:'≠',
  approx:'≈',to:'→',infty:'∞',star:'⋆',varepsilon:'ε',varphi:'ϕ',vartheta:'ϑ'
}))
names.forEach((name,i)=>{
  commands.set(name,greek[i])
  commands.set(name[0].toUpperCase()+name.slice(1),greek[i].toUpperCase())
})
const variable=/^[a-zA-Zα-ωϕϑ]$/u
const upright=/^[Α-ΡΣ-Ω∞⋆∂∇]$/u
const op=/^[+−±×·÷/=≈≠≤≥→,]$/u
const fail=msg=>{throw Error('公式'+msg)}

// Upright labels are literals, not a second source of commands. A numeric
// subscript in a formula such as CO_2 is a real script in both renderers.
function uprightLabel(input){
  const match=/^\\mathrm *\{((?:[A-Za-z0-9_-]|\{\d+\})+)\}/u.exec(input)
  const label=match?.[1]??'',items=[]
  let rest=label
  while(rest){
    const part=/^([A-Za-z0-9]+(?:-[A-Za-z0-9]+)*)(?:_(?:\{(\d+)\}|(\d+)))?/u.exec(rest)
    if(!part)break
    const base={kind:'letter',value:part[1],italic:false,roman:true},digits=part[2]??part[3]
    items.push(digits?{kind:'script',base,sub:{kind:'number',value:digits}}:base)
    rest=rest.slice(part[0].length)
  }
  if(!items.length||rest||label.replace(/[{}_]/gu,'').length>24)
    fail('命令 \\mathrm 仅支持短标签（最多 24 个英文字母、数字或连字符，可用数字下标）')
  const node=items.length===1?items[0]:{kind:'row',items}
  return {node:{...node,roman:true},length:match[0].length}
}

export function parseEquation(expr){
  if(typeof expr!=='string'||!expr.trim()||expr.length>256||/[\u0000-\u001f\u007f]/u.test(expr))
    fail(' expr 需要 1 至 256 个字符的单行表达式。JSON 中反斜杠要写两次')
  const tokens=[]
  for(let i=0;i<expr.length;){
    if(expr[i]===' '){i++;continue}
    const match=/^(?:\\(?:[A-Za-z]+|\|)|[0-9]+(?:\.[0-9]+)?|.)/u.exec(expr.slice(i))
    if(!match)fail('不支持换行')
    const raw=match[0]
    let value=raw==='-'?'−':raw
    if(raw==='\\mathrm'){
      const {node,length}=uprightLabel(expr.slice(i))
      tokens.push(node)
      i+=length
      continue
    }
    if(raw.startsWith('\\')&&!['\\frac','\\sqrt'].includes(raw)&&!functions.has(raw)){
      value=commands.get(raw.slice(1))
      if(!value)fail('不支持命令 '+raw.slice(0,25))
    }
    tokens.push(value)
    i+=raw.length
  }
  let pos=0
  const peek=()=>tokens[pos]
  const take=()=>tokens[pos++]
  const number=v=>/^[0-9]/.test(v)
  function symbol(v,depth){
    if(v?.roman){
      if(depth>=8)fail('嵌套超过 8 层，请拆成几步')
      return v
    }
    if(number(v))return {kind:'number',value:v}
    if(variable.test(v)||upright.test(v))return {kind:'letter',value:v,italic:variable.test(v)}
    fail('缺少变量、数字或分组，或含不支持的字符（第 '+pos+' 项）')
  }
  function group(depth,what='分子和分母'){
    if(take()!=='{')fail(what+'需用 { } 括起')
    return row('}',depth+1)
  }
  function operand(depth){
    // A braced operand may be followed by more factors. Preserve its scope
    // in ink, in the accessible name and in the Office expression tree.
    const body=group(depth)
    return body.items.length===1&&body.items[0].kind==='fenced'?body.items[0]:
      {kind:'fenced',open:'(',close:')',body}
  }
  function scripts(item,depth){
    if(peek()!=='_'&&peek()!=='^')return item
    const out=item.kind==='sum'||item.kind==='script'?item:{kind:'script',base:item}
    while(peek()==='_'||peek()==='^'){
      const attr=take()==='_'?'sub':'sup'
      if(out[attr])fail('同一项不能重复指定上标或下标')
      const arg=peek()==='{'?group(depth):symbol(take(),depth)
      out[attr]=arg.kind==='row'&&arg.items.length===1?arg.items[0]:arg
    }
    return out
  }
  function row(end,depth,term=false){
    if(depth>8)fail('嵌套超过 8 层，请拆成几步')
    const items=[]
    let expect=true,sign=true
    while(pos<tokens.length&&peek()!==end){
      // Without braces the summand is one product, up to a relation,
      // a comma or the next binary sign. Leave the parent delimiter alone.
      if(term&&!expect&&/^[+−±=≈≠≤≥→,]$/u.test(peek()))break
      const token=take()
      if(op.test(token)){
        if(expect&&(!sign||!['+','−','±'].includes(token)))fail('运算符前缺少表达式')
        items.push({kind:'operator',value:token})
        sign=!expect
        expect=true
        continue
      }
      let item
      if(token==='\\frac'){
        item={kind:'fraction',num:group(depth),den:group(depth)}
      }else if(token==='\\sqrt'){
        item={kind:'radical',body:group(depth,'根号内的式子')}
      }else if(token==='∑'){
        item=scripts({kind:'sum'},depth)
        if(!peek()||op.test(peek())||peek()===end)fail('求和号后需要被加项')
        item.body=peek()==='{'?operand(depth):row(end,depth+1,true)
      }else if(functions.has(token)){
        item={kind:'letter',value:token.slice(1),italic:false,roman:true}
      }else if(token==='('||token==='['||token==='‖'){
        const close=token==='('?')':token==='['?']':'‖'
        item={kind:'fenced',open:token,close,body:row(close,depth+1)}
      }else{
        if(number(token)&&items.at(-1)?.kind==='number')fail('数字间缺少运算符')
        item=symbol(token,depth)
      }
      if(item.kind!=='sum')item=scripts(item,depth)
      const prior=items.at(-1)
      // A coefficient and a named function, or a measurement and its
      // upright unit, need a thin space without making one text run.
      if(!expect&&(functions.has(token)||token.roman&&(prior.base??prior).kind==='number'))prior.spaceAfter=true
      if(functions.has(token)){
        if(!peek()||op.test(peek())||peek()===end||[')',']','}'].includes(peek()))fail(token+' 后需要参数')
        // Keep a bare argument visually distinct, including after a log base.
        if(!['(','[','{'].includes(peek()))item.spaceAfter=true
      }
      items.push(item)
      if(functions.has(token)&&peek()==='{')items.push(operand(depth))
      expect=false
    }
    if(expect)fail('分组为空或运算符后缺少表达式')
    if(!term&&end&&take()!==end)fail('分组缺少 '+end)
    return {kind:'row',items}
  }
  return row(null,0)
}

export function safeEquation(p){
  const extra=Object.keys(p).find(k=>!['type','expr','rect','size','id','align','tone'].includes(k))
  if(extra!==undefined)fail('不支持字段 '+extra.slice(0,25))
  const size=p.size??36,align=p.align??'center'
  if(!Number.isFinite(size)||size<14||size>128)fail('字号应在 14 至 128 之间')
  if(!['left','center','right'].includes(align))fail('对齐只支持 left、center 或 right')
  if(p.tone!=null&&!['ink','accent','muted'].includes(p.tone))fail('字色只支持 ink、accent 或 muted')
  parseEquation(p.expr)
  return {expr:p.expr.trim(),size,align}
}

// Linear notation for accessibility and manuscript checks. Keep the grouping
// of both operands so that a stacked ratio cannot become a product.
function linearEquation(n){
  const script=(name,z)=>z?name+'{'+linearEquation(z)+'}':''
  const operand=z=>z.kind==='fraction'?'('+linearEquation(z)+')':linearEquation(z)
  switch(n.kind){
    case 'row':return n.items.map((z,i)=>(n.items[i-1]?.value==='/'?operand(z):linearEquation(z))+(z.spaceAfter?' ':'')).join('')
    case 'radical':return '√('+linearEquation(n.body)+')'
    case 'sum':return '∑'+script('_',n.sub)+script('^',n.sup)+'('+linearEquation(n.body)+')'
    case 'fraction':return '('+linearEquation(n.num)+')/('+linearEquation(n.den)+')'
    case 'script':return operand(n.base)+script('_',n.sub)+script('^',n.sup)
    case 'fenced':return n.open+linearEquation(n.body)+n.close
    default:return n.value
  }
}

// Keep the existing conservative layout reservation and the actual Office
// object distinct. The slot is still used for overlap and slide boundaries.
function extent(n){
  if(!n)return {w:0,h:0}
  if(n.kind==='row'){
    const boxes=n.items.map(extent)
    return {w:boxes.reduce((w,b,i)=>w+b.w+(n.items[i].spaceAfter ? .167 : 0),0),h:Math.max(...boxes.map(b=>b.h))}
  }
  if(n.kind==='fenced'){
    const body=extent(n.body)
    return {w:body.w+(n.open==='‖'?1.15:.94),h:body.h}
  }
  if(n.kind==='radical'){
    const body=extent(n.body)
    return {w:body.w+1.24,h:body.h<=1.38 ? body.h+.55 : Math.max(2.48,body.h*1.39)}
  }
  if(n.kind==='sum'){
    const body=extent(n.body),lo=extent(n.sub),hi=extent(n.sup)
    const both=n.sub&&n.sup,limit=Math.max(lo.w,hi.w)
    const w=both?Math.max(1.62,.78*limit+.3):1.63+.78*Math.max(.6,limit)
    return {w:body.w+w,h:Math.max(body.h,(both?3.32:2.65)+.78*(Math.max(0,lo.h-1)+Math.max(0,hi.h-1)))}
  }
  if(n.kind==='fraction'){
    const a=extent(n.num),b=extent(n.den)
    return {w:Math.max(a.w,b.w)+.45,h:a.h+b.h+.4}
  }
  if(n.kind==='script'){
    const a=extent(n.base),l=extent(n.sub),u=extent(n.sup)
    return {w:a.w+.78*Math.max(l.w,u.w)+.1,h:a.h+.38*(l.h+u.h)}
  }
  if(n.kind==='number')return {w:n.value.length*.59,h:1}
  if(n.roman)return {w:romanWidth(n.value),h:1}
  if(n.kind==='operator')return {w:n.value===',' ? .5 : 1.25,h:1}
  return {w:/[MWmwΩ∞]/.test(n.value)?1:/[A-ZΑ-Ω]/u.test(n.value) ? .79 : .64,h:1}
}

export function planEquation(p,color,index){
  const tree=parseEquation(p.expr),[x,y,w,h]=p.rect,fs=p.size
  const box=extent(tree),minW=Math.ceil((box.w+.12)*fs),minH=Math.ceil((box.h+.18)*fs)
  if(w<minW||h<minH)fail('放不下，按当前字号请至少预留约 '+minW+' × '+minH+'，或拆开长式')
  return {type:'equation',name:'Equation '+(index+1),tree,raw:linearEquation(tree),x,y,w,h,fs,align:p.align??'center',color}
}

// The estimated ink can occupy much less of a wide Office frame. Only flag
// close neighbours at the ink edge. A real baseline still needs a render.
export function equationSpace(v,words){
  const {x,y,w,h}=mathFrame(v)
  for(const t of words){
    if(t.type!=='text'||t.name==='Title'||!['Annotation','Subtitle','Body'].includes(t.name))continue
    const gap=Math.min(t.fs,v.fs)*.4
    const dx=Math.max(t.x-x-w,x-t.x-t.w),dy=Math.max(t.y-y-h,y-t.y-t.h)
    // Side by side, only the touching text alignment is informative. A
    // paragraph box often extends far beyond its last word.
    const facing=t.x>=x+w?t.align==='left':t.align==='right'
    if((dy<0&&facing&&dx>=0&&dx<gap)||(dx<0&&dy>=0&&dy<gap&&t.w<=2*w)){
      return {part:t.partIndex,side:dx>=0?'水平':'上下',gap:Math.round(Math.max(dx,dy))}
    }
  }
}

function mathML(n){
  const render=mathML
  switch(n.kind){
    case 'row':return '<mrow>'+n.items.map(v=>render(v)+(v.spaceAfter?'<mspace width="0.167em"/>':'')).join('')+'</mrow>'
    case 'radical':return '<msqrt>'+render(n.body)+'</msqrt>'
    case 'sum':{
      const tag=n.sub&&n.sup?'munderover':n.sub?'msub':n.sup?'msup':''
      const op='<mo largeop="true" movablelimits="false">∑</mo>'
      const head=tag?'<'+tag+'>'+op+[n.sub,n.sup].filter(Boolean).map(render).join('')+'</'+tag+'>':op
      return '<mrow>'+head+render(n.body)+'</mrow>'
    }
    case 'fraction':return '<mfrac>'+render(n.num)+render(n.den)+'</mfrac>'
    case 'fenced':return '<mrow><mo>'+n.open+'</mo>'+render(n.body)+'<mo>'+n.close+'</mo></mrow>'
    case 'script':{
      const tag=n.sub&&n.sup?'msubsup':n.sub?'msub':'msup'
      return '<'+tag+'>'+[n.base,n.sub,n.sup].filter(Boolean).map(render).join('')+'</'+tag+'>'
    }
    case 'letter':return '<mi'+(n.italic?'':' mathvariant="normal"')+'>'+n.value+'</mi>'
    case 'number':return '<mn>'+n.value+'</mn>'
    case 'operator':return '<mo>'+n.value+'</mo>'
    default:fail('结构不受支持')
  }
}
export function equationSVG(v){
  const justify={left:'flex-start',center:'center',right:'flex-end'}[v.align]
  return '<foreignObject x="'+v.x+'" y="'+v.y+'" width="'+v.w+'" height="'+v.h+'" overflow="visible">'+
    '<div xmlns="http://www.w3.org/1999/xhtml" style="display:flex;align-items:center;justify-content:'+justify+';height:100%;width:100%;color:#'+v.color+';font-size:'+v.fs+'px">'+
    '<math xmlns="http://www.w3.org/1998/Math/MathML" displaystyle="true" aria-label="'+v.raw+'" style="font-family:Cambria Math,STIX Two Math,math">'+mathML(v.tree)+'</math></div></foreignObject>'
}
