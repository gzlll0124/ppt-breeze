import {inspectInk,compareInk,strip} from './ink.mjs'
// Standalone contact sheet for an independent first look. No browser capture,
// parsing of private paths or invented visual score. Use only local exports.
import path from 'node:path'
import {createHash} from 'node:crypto'
import {lstat,readFile,readdir} from 'node:fs/promises'
import {imageSize} from './model.mjs'
const check=(v,m)=>{if(!v)throw Error('放映图 · '+m)}
const digits=n=>String(n).padStart(2,'0')
async function receipt(dir,renders,pptx){
  const file=path.join(dir,'render.json')
  const st=await lstat(file).catch(err=>{if(err.code!=='ENOENT')throw err})
  if(!st)return {status:'unbound'}
  check(st.isFile()&&!st.isSymbolicLink()&&st.size<=1024*1024,'请核对 render.json')
  const m=JSON.parse((await readFile(file,'utf8')).replace(/^\uFEFF/,''))
  check(m?.version===1&&typeof m.renderer==='string'&&/^[\w .-]{1,64}$/.test(m.renderer)&&typeof m.engineVersion==='string'&&/^[\w .-]{1,64}$/.test(m.engineVersion),'未知渲染记录')
  check(/^[a-f0-9]{64}$/.test(m.pptxSha256)&&Array.isArray(m.frames)&&m.frames.length===renders.length,'清单与页数不符')
  const textAlerts=[]
  for(const [i,r] of renders.entries()){
    const v=m.frames[i]
    if(v?.textAlerts!==undefined){
      check(Array.isArray(v.textAlerts)&&v.textAlerts.length<=4096,'文字边界记录无效')
      for(const f of v.textAlerts){
        check(Number.isInteger(f?.shape)&&f.shape>0&&f.shape<=100000&&(f.unchecked===true||
          [f.dx,f.dy].every(n=>Number.isFinite(n)&&n>=0&&n<100000)),'文字边界数值无效')
        if(f.unchecked===true||f.dx>=3||f.dy>=4)textAlerts.push({page:i+1,shape:f.shape,...(f.unchecked===true?{unchecked:true}:{dx:f.dx,dy:f.dy})})
      }
    }
    check(v?.page===r.page&&v.file===r.file&&v.sha256===r.sha256&&m.width===r.width&&m.height===r.height,'第 '+r.page+' 页与导出记录不符，请重新渲染')
  }
  if(pptx){
    const p=await lstat(pptx)
    check(p.isFile()&&!p.isSymbolicLink()&&p.size<256*1024*1024,'请传入同一份本地 PPTX')
    const hash=createHash('sha256').update(await readFile(pptx)).digest('hex')
    check(hash===m.pptxSha256,'放映图来自另一版 PPTX，请用当前文件重新渲染')
  }
  return {status:pptx?'matched':'images-only',renderer:m.renderer,engineVersion:m.engineVersion,pptxSha256:m.pptxSha256,
    ...(m.textAlertsAvailable===false?{textAlertsAvailable:false}:{}),...(textAlerts.length?{textAlerts}:{})}
}
const safe=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
const percent=(n,base)=>(n/base*100).toFixed(4)+'%'
function locateMarkup(targets){
  return targets.map(({x,y,w,h})=>'<i aria-hidden="true" style="left:'+percent(x,1280)+';top:'+percent(y,720)+';width:'+percent(w,1280)+';height:'+percent(h,720)+'"></i>').join('')
}
// Reuse the same images in both views. Do not load deck text, duplicate
// bitmaps or embed review marks in the export.
export async function readWall(dir,count,pptx,metrics=[],last=count){
  check(Number.isInteger(last)&&last>=1&&last<=count,'收尾页码须在静态稿范围内')
  const d=await lstat(dir)
  check(d.isDirectory()&&!d.isSymbolicLink(),'请提供本地静态稿的实机图目录')
  const files=new Map()
  for(const file of await readdir(dir)){
    const m=file.match(/^page-(\d{1,4})\.(png|jpe?g)$/i)
    if(!m)continue
    const i=Number(m[1])
    check(i>=1&&i<=count&&!files.has(i),'图像页码重复或超出静态稿范围 '+file)
    files.set(i,file)
  }
  const sizes=new Map(metrics.filter(m=>Array.isArray(m.titlePoints)&&m.titlePoints.length&&
    m.titlePoints.every(x=>Number.isFinite(x)&&x>0&&x<1000)).map(m=>[m.page,m.titlePoints]))
  const sights=new Map(metrics.filter(m=>m.targets?.length).map(m=>[m.page,m.targets]))
  const copy=new Map(metrics.filter(m=>m.prose?.length).map(m=>[m.page,m.prose]))
  const figures=new Map(metrics.filter(m=>m.figure).map(m=>[m.page,m.figure]))
  const columns=new Map(metrics.filter(m=>m.rightColumn).map(m=>[m.page,m.rightColumn]))
  const intervals=new Map(metrics.filter(m=>m.interval?.length).map(m=>[m.page,m.interval]))
  const renders=[],cards=[],frames=[]
  let total=0
  for(let i=1;i<=count;i++){
    const file=files.get(i)
    check(file,'缺少第 '+i+' 页，请按 page-01.png 或 page-01.jpg 编号')
    const src=path.join(dir,file),st=await lstat(src)
    total+=st.size
    check(st.isFile()&&!st.isSymbolicLink()&&st.size<=20*1024*1024&&total<=140*1024*1024,'请用普通图像文件，单页不超过 20 MiB，整套不超过 140 MiB')
    const raw=await readFile(src),{type,w,h}=imageSize(raw.toString('latin1'))
    check(type==='png'?(/\.png$/i.test(file)&&raw.subarray(-8).toString('hex')==='49454e44ae426082'):(/\.jpe?g$/i.test(file)&&raw.readUInt16BE(raw.length-2)===0xffd9),'图片截断或扩展名不符 '+file)
    check(w>=320&&w<=8192&&Math.abs(w*9-h*16)<=16,'需要完整 16:9 放映图 '+file)
    check(!renders.length||renders[0].width===w&&renders[0].height===h,'请在同一尺寸导出整套静态稿')
    frames.push(type==='png'?inspectInk(raw,copy.get(i),i===1?metrics.find(m=>m.page===1)?.opening:undefined,figures.get(i),columns.get(i),intervals.get(i)):null)
    renders.push({page:i,file,width:w,height:h,sha256:createHash('sha256').update(raw).digest('hex')})
    const size=sizes.get(i)
    const caption=size?'<small>题名 '+size.join(' / ')+' 磅</small>':''
    const aims=sights.get(i)||[]
    const hints=aims.map(a=>'<aside>'+safe(a.cue)+'</aside>').join('')
    cards.push('<figure id="p'+i+'"><a href="#p'+i+'" aria-label="放大第 '+i+' 页"><img alt="第 '+i+' 页" width="'+w+'" height="'+h+'" src="data:image/'+type+';base64,'+raw.toString('base64')+'">'+locateMarkup(aims)+'</a><figcaption>'+digits(i)+' / '+digits(count)+caption+'<span>'+(i>1?'<a href="#p'+(i-1)+'">上一页</a>':'')+'<a href="#grid">缩略图</a>'+(i<count?'<a href="#p'+(i+1)+'">下一页</a>':'')+'</span></figcaption>'+hints+'</figure>')
  }
  const ink=compareInk(frames)
  const opening=frames[0]?.opening
  const space=opening?'<p class="space">封面题名与说明的可见间距约 '+opening.gap+' 像素，按 1280 × 720 折算。</p>':''
  const width=Math.round(renders[0].width/4)
  const mode=(id,label)=>'<input type="radio" name="view" id="'+id+'"'+(id==='all'?' checked':'')+'><label for="'+id+'">'+label+'</label>'
  const views=count>2&&last>1?mode('all','整套')+mode('ends','并排看首尾')+(last>=3?mode('turn','开场、前页与收尾'):''):''
  const switches=views+(sizes.size?'<input type="checkbox" id="sizes"><label for="sizes">查看题名字号</label>':'')+(sights.size?'<input type="checkbox" id="locate"><label for="locate">显示读图位置</label>':'')
  const wall='<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>ppt-breeze · 视觉初审</title>'+
  '<style>*{box-sizing:border-box}body{color:#1b2025;background:#edeeef;font:16px/1.55 system-ui,sans-serif;margin:0;padding:18px}h1{font-size:22px;margin:0 0 4px}p{margin:0 0 18px}main{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,'+width+'px),'+width+'px));gap:1em;justify-content:start}figure{margin:0;min-width:0}img{display:block;width:100%;height:auto;box-shadow:0 0 0 1px #d1d4d6}figcaption{font:14px/1.6 system-ui;color:#47505a;padding-top:6px;display:flex;justify-content:space-between;align-items:center}figcaption span,figcaption small{display:none}.space{display:none;color:#47505a;font-size:14px;margin:6px 0}#sizes:checked~.space{display:block}#sizes:checked~main figure:not(:target) figcaption small{display:inline;font-size:13px}figcaption a{color:#222e3a;padding:9px}figure:target{position:fixed;inset:0;z-index:1;background:#edeeef;overflow:auto;padding:0 12px}figure:target img{width:auto;max-width:none;margin:0 auto}figure:target figcaption{background:#edeeef;position:sticky;bottom:0;left:0;padding:8px 0}figure:target span{display:flex;align-items:center}a:focus-visible{outline:3px solid #b73425;outline-offset:3px}input{width:17px;height:17px;margin:0 7px 0 0;vertical-align:middle;accent-color:#214c7c}label{display:inline-block;margin:8px 22px 8px 0;cursor:pointer}main{margin-top:12px}#ends:checked~main{grid-template-columns:repeat(2,minmax(0,1fr));max-width:1660px}#turn:checked~main{grid-template-columns:repeat(3,minmax(0,1fr));max-width:2160px}#ends:checked~main figure:not(#p1):not(#p'+last+'):not(:target),#turn:checked~main figure:not(#p1):not(#p'+(last-1)+'):not(#p'+last+'):not(:target){display:none}.answer{display:none;margin:6px 0;color:#344152}#ends:checked~.ends,#turn:checked~.turn{display:block}@media(max-width:920px){#turn:checked~main,#ends:checked~main{grid-template-columns:1fr}}figure>a{display:block;position:relative}figure:target>a{width:max-content;margin:auto}aside,i{display:none}#locate:checked~main aside{display:block;margin:5px 0 0;color:#253a50}#locate:checked~main i{display:block;position:absolute;outline:2px solid #174b9a;box-shadow:0 0 0 4px #fff;pointer-events:none}@media(max-width:640px){body{padding:10px}main{display:block}figure{margin-bottom:15px}figure:target{margin:0}figure:target img{width:min(1600px,220vw)}}@media print{input,label,aside,i{display:none!important}figure:target>a{width:100%}figure:target{position:static}figure:target img{width:100%}figure{break-inside:avoid}}</style>'+
  '<h1 id="grid">先看画面，再读讲稿</h1><p>哪一处最先被看见？哪里需要来回找？点图放大，检查图注、空白和阅读顺序。</p>'+strip(ink)+switches+space+'<p class="answer ends">开场让人留意什么？收尾用哪条证据回答？只看构图和语气，能否认出它们属于同一场讲述？</p><p class="answer turn">前一页还在分析什么？翻到收尾时，听众能直接带走哪一句？</p><main>'+cards.join('')+'</main></html>'
  return {renders,wall,ink,renderCheck:await receipt(dir,renders,pptx)}
}
