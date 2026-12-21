// A labelled, countable grid is useful for arrays, samples, seats, and unit plots.
// Site positions, category labels, and the legend share the same definitions.
const hex=/^#?[\dA-Fa-f]{6}$/,safe=/^[A-Za-z0-9]$/
const fail=m=>{throw Error('点阵图 '+m)}
const ess=v=>typeof v==='string'&&v.trim()&&v.length<=320&&!/[\u0000-\u001f]/.test(v)
export function safeLattice(p){
  const {grid,keys,alt,adjacent=[]}=p
  if(!p.id||!ess(alt))fail('需要 id 和简短替代文字 alt')
  if(!Array.isArray(grid)||!grid.length||grid.length>36||!Array.from(grid).every(r=>typeof r==='string'&&/^[.a-zA-Z0-9]{1,36}$/.test(r)&&r.length===grid[0].length))fail('grid 应该是相同长度的字符串，最多 36 × 36，空位写 .')
  if(!keys||typeof keys!=='object'||Array.isArray(keys)||Object.keys(keys).length>12)fail('请定义 1–12 种 keys')
  const all=grid.join('').replaceAll('.','')
  if(!all||all.length>420||[...all].some(v=>!Object.hasOwn(keys,v)))fail('存在未定义的标记、空图或超过 420 个点')
  const spec={}
  for(const [k,def] of Object.entries(keys)){
    if(!safe.test(k)||!def||!ess(def.label))fail('每个标记都需要单字符键和 label')
    const {label,color,shape='dot',scale=.74,count}=def
    const n=all.split(k).length-1
    if(!n||(count!==undefined&&count!==n))fail(k+' 与实际数量 '+n+' 不符')
    if(!['dot','square','diamond'].includes(shape)||typeof color!=='string'||!hex.test(color)||!Number.isFinite(scale)||scale<.24||scale>.98)fail('检查形状、六位颜色和标记的 scale')
    spec[k]={label:label.trim(),color:color.replace('#','').toUpperCase(),shape,scale,count:n}
  }
  if(!Array.isArray(adjacent)||adjacent.length>12||!Array.from(adjacent).every(v=>typeof v==='string'&&v.length===2&&[...v].every(q=>Object.hasOwn(spec,q))))fail('adjacent 需要相邻标记成对出现')
  const pitch=Math.min(p.rect[2]/grid[0].length,p.rect[3]/grid.length)
  if(Object.values(spec).some(v=>pitch*v.scale<4))fail('点太小，放大可用区域或减少列数')
  return {alt:alt.trim(),grid:grid.slice(),keys:spec,adjacent:[...new Set(adjacent)]}
}
export function safeKey(p){
  const [,,w,h]=p.rect
  if(typeof p.of!=='string'||typeof p.item!=='string'||!safe.test(p.item)||w!==h||w>58||w<6)fail('图例需指向点阵图 id 和类别，提供 6–58 的正方形区域')
  return {of:p.of,item:p.item}
}
export function resolveKeys(parts){
  const l=parts.filter(v=>v.type==='lattice')
  if(l.length>4)fail('同页最多 4 张图')
  for(const p of parts)if(p.type==='key'){
    const source=l.find(v=>v.id===p.of)
    if(!source||!Object.hasOwn(source.keys,p.item))fail('图例缺少对应的图或类别')
  }
}
const gray=c=>{const [r,g,b]=c.match(/../g).map(x=>parseInt(x,16));return Math.round(.213*r+.715*g+.072*b).toString(16).toUpperCase().padStart(2,'0').repeat(3)}
const colour=(c,t)=>t.mono?gray(c):c
export function planLattice(p,t,parts,index){
  const [x,y,w,h]=p.rect,key=p.type==='key'
  const {grid,keys,adjacent}=key?parts.find(l=>l.id===p.of):p
  const dots=[],edges=[]
  const size=Math.min(w/grid[0].length,h/grid.length)
  const X=j=>x+(w-(grid[0].length-1)*size)/2+j*size,Y=i=>y+(h-(grid.length-1)*size)/2+i*size
  const add=(k,cx,cy,n,tag)=>dots.push({cx,cy,size:n,shape:keys[k].shape,color:colour(keys[k].color,t),label:keys[k].label+' '+tag})
  if(key)add(p.item,x+w/2,y+h/2,w,'')
  else grid.forEach((row,i)=>[...row].forEach((k,j)=>{
    if(k==='.')return
    add(k,X(j),Y(i),keys[k].scale*size,(i+1)+','+(j+1))
    for(const [dy,dx] of [[0,1],[1,-1],[1,0],[1,1]]){
      const b=grid[i+dy]?.[j+dx]
      if(b&&b!=='.'&&(adjacent.includes(k+b)||adjacent.includes(b+k)))edges.push([X(j),Y(i),X(j+dx),Y(i+dy)])
    }
  }))
  return {x,y,w,h,type:'lattice',dots,edges,color:t.line,weight:Math.min(2.4,Math.max(.9,size*.052)),alt:key?keys[p.item].label:p.alt,name:'Array '+index}
}
const esc=v=>v.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const geom={dot:'ellipse',square:'rect',diamond:'diamond'}
export function latticeSVG(v){
  let s='<g role="img" aria-label="'+esc(v.alt)+'">'
  for(const [x,y,u,z] of v.edges)s+='<line x1="'+x+'" y1="'+y+'" x2="'+u+'" y2="'+z+'" stroke="#'+v.color+'" stroke-width="'+v.weight+'"/>'
  for(const a of v.dots){
    const {shape,cx:x,cy:y,color,size:w}=a,r=w/2
    const item=shape==='dot'?'<circle cx="'+x+'" cy="'+y+'" r="'+r+'"':shape==='square'?'<rect x="'+(x-r)+'" y="'+(y-r)+'" width="'+w+'" height="'+w+'"':'<path d="M'+x+' '+(y-r)+'l'+r+' '+r+'-'+r+' '+r+'-'+r+'-'+r+'z"'
    s+=item+' fill="#'+color+'"><title>'+esc(a.label)+'</title></'+(shape==='dot'?'circle':shape==='square'?'rect':'path')+'>'
  }
  return s+'</g>'
}
const emu=x=>Math.round(x*9525)
const xy=(x,y)=>' x="'+emu(x)+'" y="'+emu(y)+'"/>'
const size=(w,h)=>' cx="'+emu(w)+'" cy="'+emu(h)+'"/>'
export function latticeXML(v,first=0){
  let id=first
  const tag=(name,alt='')=>'<p:cNvPr id="'+(id++)+'" name="'+esc(name.trim())+'"'+(alt?' descr="'+esc(alt)+'"':'')+'/>'
  const origin=xy(v.x,v.y),extent=size(v.w,v.h)
  let s='<p:grpSp><p:nvGrpSpPr>'+tag(v.name,v.alt)+'<p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off'+origin+'<a:ext'+extent+'<a:chOff'+origin+'<a:chExt'+extent+'</a:xfrm></p:grpSpPr>'
  const base=(label,x,y,w,h,shape,flip='')=>'<p:sp><p:nvSpPr>'+tag(label)+'<p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm'+flip+'><a:off'+xy(x,y)+'<a:ext'+size(w,h)+'</a:xfrm><a:prstGeom prst="'+shape+'"><a:avLst/></a:prstGeom>'
  for(const [j,[x,y,u,z]] of v.edges.entries())s+=base(v.name+' edge '+(j+1),Math.min(x,u),Math.min(y,z),Math.abs(x-u),Math.abs(y-z),'line',x>u?' flipH="1"':'')+'<a:noFill/><a:ln w="'+emu(v.weight)+'"><a:solidFill><a:srgbClr val="'+v.color+'"/></a:solidFill></a:ln></p:spPr></p:sp>'
  for(const a of v.dots)s+=base(a.label,a.cx-a.size/2,a.cy-a.size/2,a.size,a.size,geom[a.shape])+'<a:solidFill><a:srgbClr val="'+a.color+'"/></a:solidFill><a:ln><a:noFill/></a:ln></p:spPr></p:sp>'
  return s+'</p:grpSp>'
}
export function installLattices(xml,page){
  const pending=new Map(page.nodes.filter(v=>v.type==='lattice').map(v=>[v.name,v]))
  if(!pending.size)return xml
  const result=xml.replace(/<p:sp>[\s\S]*?<\/p:sp>/g,shape=>{
    const name=shape.match(/<p:cNvPr\b[^>]*\bname="(Array \d+)"/)?.[1]
    if(!pending.has(name))return shape
    const v=pending.get(name)
    pending.delete(name)
    return latticeXML(v)
  })
  if(pending.size)fail('没有写入全部标记')
  return result
}
export function verifyLattices(xml,page,msg){
  const expected=page.nodes.filter(v=>v.type==='lattice')
  const found=(xml.match(/<p:grpSp>[\s\S]*?<\/p:grpSp>/g)||[]).filter(s=>/^<p:grpSp><p:nvGrpSpPr><p:cNvPr\b[^>]* name="Array \d+"/.test(s))
  if(found.length!==expected.length)throw Error(msg+'点阵图数量不符')
  expected.forEach((v,i)=>{
    const first=Number(found[i].match(/<p:cNvPr\b[^>]*\bid="(\d+)"/)?.[1])
    if(!Number.isSafeInteger(first)||first<1||found[i]!==latticeXML(v,first))throw Error(msg+'点阵图的数量、形状、连线或图例与工作稿不符')
  })
  return new Set(expected.map(v=>v.name))
}
