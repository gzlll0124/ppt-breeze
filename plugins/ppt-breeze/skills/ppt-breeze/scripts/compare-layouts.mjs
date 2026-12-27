import {lstat,readFile,mkdir,writeFile,realpath} from 'node:fs/promises'
import path from 'node:path'
import {createHash} from 'node:crypto'
import lib from '../vendor/office.cjs'
import {verify} from './verify.mjs'
import {readWall} from './visual-review.mjs'
import {plans} from './layout.mjs'
import {esc} from './model.mjs'
import {visible} from './layers.mjs'
import {previewPage,sharedZooms} from './preview.mjs'

const check=(ok,message)=>{if(!ok)throw new Error(message)}
const digest=data=>createHash('sha256').update(data).digest('hex')
const mib=1024*1024
const unique=values=>[...new Set(values)].sort((a,b)=>a-b)
const usage='compare-layouts <A 目录> <B 目录> <新目录> [--pages 1,4-6] [--renders-a 目录 --renders-b 目录] [--question "看什么"]'
function args(argv){
  const [a,b,out,...flags]=argv
  const valid=v=>typeof v==='string'&&v.trim()&&!v.startsWith('--')
  check([a,b,out].every(valid)&&flags.length%2===0,usage)
  const options={}
  for(let i=0;i<flags.length;i+=2){
    const k=flags[i],v=flags[i+1]
    check(['--pages','--renders-a','--renders-b','--question'].includes(k)&&!Object.hasOwn(options,k)&&valid(v),usage)
    options[k]=v
  }
  const {'--pages':pages,'--renders-a':ra,'--renders-b':rb,'--question':question='哪种排法更容易看出这一页的重点？'}=options
  check(!!ra===!!rb,'请同时提供 --renders-a 与 --renders-b，也可以都不提供')
  check([...question].length<=200&&!/[\x00-\x1f\x7f]/u.test(question),'比较问题限单行 200 字')
  return {a,b,out:path.resolve(out),pages,ra,rb,question}
}
function selectPages(raw,total){
  if(raw===undefined)return Array.from({length:total},(_,i)=>i+1)
  const selected=[]
  for(const token of raw.split(',')){
    const m=/^(\d+)(?:-(\d+))?$/.exec(token.trim())
    const first=Number(m?.[1]),last=Number(m?.[2]??first)
    check(first>=1&&first<=last&&last<=total,'页码须在 1–'+total+' 之间，示例 --pages 1,4-6')
    for(let i=first;i<=last;i++)selected.push(i)
  }
  return unique(selected)
}
async function read(file,limit){
  const stat=await lstat(file)
  check(stat.isFile()&&!stat.isSymbolicLink()&&stat.size<=limit*mib,'需要不超过 '+limit+' MiB 的普通文件 '+path.basename(file))
  return readFile(file)
}
async function destination(out,inputs){
  // Resolve even an existing junction above a not-yet-created output folder.
  let current=out
  while(true){
    try{await lstat(current);break}
    catch(e){if(e.code!=='ENOENT'||path.dirname(current)===current)throw e;current=path.dirname(current)}
  }
  check(current!==out,'输出目录已存在，请指定新目录')
  const dest=path.join(await realpath(current),path.relative(current,out))
  for(const input of inputs.filter(Boolean)){
    const rel=path.relative(await realpath(input),dest)
    check(path.isAbsolute(rel)||rel==='..'||rel.startsWith('..'+path.sep),'输出目录须在两个输入目录和放映图目录之外')
  }
}
async function deck(folder){
  const data=await read(path.join(folder,'deck.json'),40)
  return plans(JSON.parse(data.toString('utf8').replace(/^\uFEFF/,'')))
}
async function frames(folder,dir,doc){
  const file=path.join(folder,'slides.pptx'),pptx=await read(file,70)
  await verify(pptx,doc.d,lib.JSZip)
  const {renders,renderCheck}=await readWall(dir,doc.pages.length,file)
  if(renderCheck.status==='matched')check(renderCheck.pptxSha256===digest(pptx),'核验期间 PPTX 已变化，请重新导出')
  return {renders,dir,status:renderCheck.status}
}

// Compare the visible evidence, never score the coordinates or typefaces.
const clean=v=>String(v??'').replace(/\s+/gu,' ').trim()
function summary(s,page){
  const copy=visible(s).filter(([key])=>!/^(title|rows|chart)(\.|$)/.test(key)).map(([,v])=>clean(v)).sort()
  const evidence=(s.parts||[]).map(p=>{
    if(p.type==='deltas')return [p.from,p.to,p.lowerBetter,p.digits]
    if(p.type==='equation')return p.expr
    if(p.type==='legend')return [p.of,p.symbol,p.direction,p.color,p.text]
    if(p.type==='image'&&(p.labels||p.marks))return [p.id,p.marks,p.labels?.map(l=>[l.at,l.text])]
    if(p.type==='lattice')return [p.grid,p.adjacent,Object.keys(p.keys).sort().map(k=>[k,p.keys[k].label])]
    if(p.type==='relations'){
      const labels=new Map(p.vertices.map(v=>[v.id,v.label]))
      return [[...labels.values()].sort(),p.edges.map(e=>[labels.get(e.from),labels.get(e.to)].sort()).sort()]
    }
  }).filter(Boolean).map(v=>JSON.stringify(v)).sort()
  const pictures=page.nodes.filter(n=>n.type==='picture').map(n=>digest(n.image)+'/'+(n.crop||[]).join(',')).sort()
  const data=[s.rows,s.chart,s.matrix,s.waffle?.total,s.waffle?.filled,evidence]
  return {'标题':clean(s.title),'正文或标注':copy,'数据或图表设置':data,'图源或裁切':pictures,'出处':clean(s.cite)}
}
function changes(a,b,index){
  const content=x=>summary(x.d.slides[index],x.pages[index])
  const first=content(a),second=content(b)
  return Object.keys(first).filter(key=>JSON.stringify(first[key])!==JSON.stringify(second[key]))
}

// Only this fixed function executes in the standalone file. No user text enters it.
function client(){
  const $=id=>document.getElementById(id)
  const select=$('page'),total=Number(select.dataset.total)
  const buttons=[...document.querySelectorAll('button[data-mode]')]
  let mode='pair',detail=null
  function show(){
    const current=Number(select.value),active=detail?.side||mode
    const ids=detail?[detail.page]:mode==='ends'?[...new Set([1,total])]:
      mode==='near'?[current-1,current,current+1].filter(i=>i>=1&&i<=total):[current]
    const sides=['A','B'].includes(active)?[active]:['A','B']
    const grid=$('grid')
    grid.replaceChildren()
    grid.dataset.size=String(ids.length===1?sides.length:ids.length)
    grid.classList.toggle('solo',sides.length===1)
    grid.classList.toggle('detail',!!detail)
    for(const b of buttons)b.setAttribute('aria-pressed',String(b.dataset.mode===active))
    $('back').hidden=!detail
    $('prev').disabled=select.selectedIndex===0
    $('next').disabled=select.selectedIndex===select.length-1
    const hints=ids.filter(i=>$('A'+i).dataset.diff).map(i=>'第 '+i+' 页的'+$('A'+i).dataset.diff+'不同')
    $('check').textContent=hints.length?'先核对内容，再比较排版。'+hints.join('，')+'。':''
    $('check').hidden=!hints.length
    $('caption').textContent=active==='ends'?'开场提出了什么，最后一页回答了吗？布局是否相似由内容决定。':
      active==='near'?'连着翻页时，哪一版更容易跟上讲解？':'两版都合适，可以都保留。换一种排法没有帮助时，沿用原版。'
    for(const side of sides)for(const page of ids){
      const frame=document.createElement('figure')
      const caption=document.createElement('figcaption')
      caption.textContent=side+'　/　第 '+page+' 页'
      const slide=document.createElement('button')
      slide.className='frame'
      slide.setAttribute('aria-label',(detail?'返回对照':'单看 '+side+' 第 '+page+' 页'))
      const template=$(side+page)
      slide.append((template.dataset.ref?$(template.dataset.ref):template).content.cloneNode(true))
      slide.onclick=()=>{
        if(detail)return $('back').click()
        detail={side,page,top:window.scrollY}
        show()
        if($('back').getBoundingClientRect().top<0)$('back').scrollIntoView()
      }
      frame.append(caption,slide)
      grid.append(frame)
    }
  }
  function choose(next){
    if(detail&&['A','B'].includes(next))detail.side=next
    else{detail=null;mode=next}
    show()
  }
  function move(by){
    const at=select.selectedIndex+by
    if(at>=0&&at<select.length){select.selectedIndex=at;select.onchange()}
  }
  for(const b of buttons)b.onclick=()=>choose(b.dataset.mode)
  select.onchange=()=>{detail=null;if(mode==='ends')mode='pair';show()}
  $('prev').onclick=()=>move(-1)
  $('next').onclick=()=>move(1)
  $('back').onclick=()=>{const top=detail?.top||0;detail=null;show();window.scrollTo(0,top)}
  document.addEventListener('keydown',e=>{
    if(e.altKey||e.ctrlKey||e.metaKey||e.target===select)return
    if(e.key==='Escape'&&detail)$('back').click()
    else if(e.key==='ArrowLeft')move(-1)
    else if(e.key==='ArrowRight')move(1)
    else if(['a','b'].includes(e.key.toLowerCase()))choose(e.key.toUpperCase())
    else return
    e.preventDefault()
  })
  show()
}
const css=`
*{box-sizing:border-box}
body{margin:0;background:#f6f7f8;color:#1c2430;font:15px/1.55 system-ui,"Microsoft YaHei",sans-serif}
main{max-width:1820px;margin:auto;padding:clamp(14px,2.4vw,42px)}
header,nav,.group{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
header,nav{justify-content:space-between}
header{color:#515d6a;font-size:14px}
strong{color:#174e88;letter-spacing:.02em}
h1{margin:16px 0 20px;font-size:clamp(19px,2vw,29px);line-height:1.35;overflow-wrap:anywhere}
button,select{font:inherit;background:white;border:1px solid #cbd2da;border-radius:6px;padding:7px 12px;color:inherit;cursor:pointer;min-height:39px}
button[aria-pressed=true]{background:#174e88;color:white;border-color:#174e88}
button:disabled{opacity:.45;cursor:default}
button:not(:disabled):hover,select:hover{border-color:#1764b2}
button:focus-visible,select:focus-visible{outline:3px solid #408bd5;outline-offset:2px}
#check{border-left:3px solid #b06b1d;color:#76430e;padding-left:10px}
#grid{display:grid;gap:14px clamp(12px,1.6vw,28px);margin-top:14px}
#grid[data-size="2"]{grid-template-columns:repeat(2,minmax(0,1fr))}
#grid[data-size="3"]{grid-template-columns:repeat(3,minmax(0,1fr))}
#grid.solo{max-width:min(100%,max(680px,124vh));margin-inline:auto}
figure{margin:0;min-width:0}
figcaption{font-size:14px;color:#485a70;font-weight:600;margin-bottom:6px}
.frame{display:block;width:100%;padding:0;background:white;border-radius:0;overflow:hidden;text-align:left;line-height:normal;cursor:zoom-in}
.frame>svg,.frame>img{display:block;width:100%;height:auto}
.detail .frame{cursor:zoom-out}
.detail figure{overflow-x:auto}
.detail .frame{min-width:680px}
.detail figcaption{position:sticky;left:0}
footer{color:#536376;font-size:14px;margin-top:18px;padding-top:12px;border-top:1px solid #d6dce3}
footer p{margin:0 0 5px}
@media(max-width:840px){#grid[data-size="2"],#grid[data-size="3"]{grid-template-columns:minmax(0,1fr)}.group{gap:5px}button,select{padding:7px 10px}header{display:block}header span{display:block;margin-top:6px}}
`
const status={matched:'已核验 PPTX 与放映图的对应关系',unbound:'放映图未绑定 PPTX',preview:'本地排版预览，未核验实机放映'}
function buildHTML({question,pages,total,renderA,renderB},content){
  const code='('+client.toString().replace(/\r\n?/g,'\n')+')()'
  const hash=createHash('sha256').update(code).digest('base64')
  const receipt=renderA===renderB?'A / B　'+status[renderA]:'A　'+status[renderA]+'　·　B　'+status[renderB]
  const options=pages.map(i=>'<option value="'+i+'">第 '+i+' 页 / '+total+'</option>').join('')
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'sha256-${hash}'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>构图对照 · PPT Breeze</title><style>${css}</style></head>
<body><main><header><strong>PPT Breeze　/　构图对照</strong><span>${receipt}</span></header>
<h1>${esc(question)}</h1>
<nav aria-label="查看对照"><div class="group"><button id="prev">上一页</button>
<select id="page" aria-label="选择对照页" data-total="${total}">${options}</select>
<button id="next">下一页</button></div>
<div class="group"><button id="back" hidden>返回</button><button data-mode="A">A</button><button data-mode="B">B</button>
<button data-mode="pair">并排</button><button data-mode="near">前后页</button><button data-mode="ends">首尾连看</button></div></nav>
<p id="check" role="status" hidden></p><div id="grid"></div>
<footer><p id="caption"></p>点击画面放大或返回。按 A / B 切换版本，方向键翻页。仅供本地查看，不记录选择。</footer>
<noscript>请在允许本地脚本的浏览器里查看对照。</noscript></main>
${content}<script>${code}</script></body></html>`
}

export async function runCompareLayouts(argv){
  const {a,b,out,pages:raw,ra,rb,question}=args(argv)
  await destination(out,[a,b,ra,rb])
  const A=await deck(a),B=await deck(b),total=A.pages.length
  check(total===B.pages.length,'两份静态稿的总页数须一致，请先核对页码')
  const pages=selectPages(raw,total)
  const context=unique([1,total,...pages.flatMap(i=>[i-1,i,i+1])].filter(i=>i>=1&&i<=total))
  const left=ra?await frames(a,ra,A):null,right=rb?await frames(b,rb,B):null
  if(left){
    const x=left.renders[0],y=right.renders[0]
    check(x.width===y.width&&x.height===y.height,'请用相同分辨率导出两份放映图')
  }
  const result={file:path.join(out,'index.html'),pages,total,differences:[],
    renderA:left?.status||'preview',renderB:right?.status||'preview'}
  const seen=new Map(),chunks=[]
  let size=0
  function append(str){
    size+=Buffer.byteLength(str)
    check(size<=96*mib,'对照文件超过 96 MiB，请减少 --pages 范围或降低图片分辨率')
    chunks.push(str)
  }
  // Rebuild from trusted drawing functions. Never read existing HTML, speaker notes or links into the page.
  const images=left?null:sharedZooms(context.flatMap(i=>[A,B].map(doc=>({
    nodes:doc.pages[i-1].nodes.filter(n=>n.type==='picture').map(n=>({zoom:true,image:n.image}))
  }))))
  if(images)append(images.defs)
  for(const i of context){
    const diff=changes(A,B,i-1)
    if(diff.length)result.differences.push({page:i,changes:diff})
    for(const [side,doc,wall] of [['A',A,left],['B',B,right]]){
      const id=side+i
      const head='<template id="'+id+'"'+(side==='A'?' data-diff="'+esc(diff.join('、'))+'"':'')
      if(!wall){
        const svg=previewPage(doc.pages[i-1],doc.t,doc.d.slides[i-1].title,id,null,images)
        append(head+'>'+svg+'</template>')
        continue
      }
      const frame=wall.renders[i-1]
      const data=await read(path.join(wall.dir,frame.file),20)
      check(digest(data)===frame.sha256,'核验期间放映图已变化，请重新导出')
      const ref=seen.get(frame.sha256)
      if(ref)append(head+' data-ref="'+ref+'"></template>')
      else{
        const type=/\.png$/i.test(frame.file)?'png':'jpeg'
        append(head+'><img alt="'+side+' 第 '+i+' 页" src="data:image/'+type+';base64,'+data.toString('base64')+'"></template>')
        seen.set(frame.sha256,id)
      }
    }
  }
  const html=buildHTML({...result,question},chunks.join(''))
  check(Buffer.byteLength(html)<=96*mib,'对照文件超过 96 MiB，请减少 --pages 范围')
  await mkdir(path.dirname(out),{recursive:true})
  await mkdir(out,{mode:0o700})
  await writeFile(result.file,html,{flag:'wx',mode:0o600})
  return result
}
