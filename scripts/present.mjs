import {prepareBeats} from './beats.mjs'
import {timedSlide,progressiveSlide} from './timing.mjs'
import {writePlans} from './office.mjs'
import {previewPage,sharedZooms} from './preview.mjs'
import {verify} from './verify.mjs'
import {esc} from './model.mjs'

function rehearsal(pack){
  // Local, script-free storyboard. A fragment anchor changes a whole state.
  // Printing shows exactly one complete, static page per logical slide.
  const {frames,base,report}=pack
  const images=sharedZooms(base.pages)
  const en=base.d.language==='en',back=en?'Previous':'上一步'
  const rows=report.guide.map((g,i)=>{
    const last=i===report.guide.length-1
    const prev=i?'<a href="#s'+i+'">'+back+'</a>':'<span>'+back+'</span>'
    const target='#s'+(last?1:i+2)
    const next='<a href="'+target+'">'+(en?(last?'Restart':g.last?'Next slide':'Next'):(last?'回到开头':g.last?'下一页':'下一步'))+'</a>'
    const edits=g.step?pack.byPage.get(g.page).changes[g.step-1]:[]
    const decorate=(node,content)=>{
      const a=edits.find(e=>e.id===node.partId)
      if(!a)return content
      const cls=a.action==='wipe'?(node.x===node.x2?(node.y2>node.y?'down':'up'):(node.x2>node.x?'right':'left')):a.color?'focus':'new'
      return '<g class="'+cls+'">'+content+'</g>'
    }
    const img=previewPage(frames.pages[i],frames.t,frames.d.slides[i].title,'s'+(i+1),decorate,images)
    const caption=g.cue||''
    return '<section id="s'+(i+1)+'" style="--d:'+(g.duration_ms||0)+'ms"><a class="step" href="'+target+'">'+img+'</a><nav>'+prev+'<span>'+g.page+' / '+report.logical+'　'+esc(caption)+'</span>'+next+'</nav></section>'
  })
  const prints=base.pages.map((pg,i)=>'<article>'+previewPage(pg,base.t,base.d.slides[i].title,'print'+(i+1),null,images)+'</article>').join('')
  const styles='*{box-sizing:border-box}body{margin:0;background:#eaeaea;color:#232323;font:17px/1.5 system-ui}section,article{display:none}section:target,main:not(:has(:target)) section:first-child{display:block;width:min(100%,1450px,calc((100dvh - 95px)*16/9));margin:2vh auto}svg{width:100%;height:auto;display:block}a{color:#254990}nav{display:grid;grid-template-columns:max-content auto max-content;gap:1em;padding:14px 1em;text-align:center;align-items:center;background:white}nav span:first-child{color:#777}@media (prefers-reduced-motion:no-preference){.new,.focus,.right,.left,.down,.up{animation:show var(--d) ease-out;transform-box:stroke-box}.focus{animation-name:refocus}.right{animation-name:east}.left{animation-name:west}.down{animation-name:south}.up{animation-name:north}@keyframes show{from{opacity:0}}@keyframes refocus{from{opacity:.65}}@keyframes east{from{clip-path:inset(0 100% 0 0)}to{clip-path:inset(0)}}@keyframes west{from{clip-path:inset(0 0 0 100%)}to{clip-path:inset(0)}}@keyframes south{from{clip-path:inset(0 0 100% 0)}to{clip-path:inset(0)}}@keyframes north{from{clip-path:inset(100% 0 0 0)}to{clip-path:inset(0)}}}@page{size:13.33333in 7.5in;margin:0}@media print{body{background:white}main{display:none}article{display:block;break-after:page}article:last-child{break-after:auto}}'
  return '<!doctype html><html lang="'+(en?'en-US':'zh-CN')+'"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src data:; style-src \'unsafe-inline\'"><title>'+esc(base.d.title)+' · '+(en?'Rehearsal':'节拍预演')+'</title><style>'+styles+'</style>'+images.defs+'<main>'+rows.join('')+'</main>'+prints+'</html>'
}

// Compare the actual saved parts, not just the counters in report.json. This
// targets a fresh export. Office can rewrite equivalent XML after a re-save.
async function matchParts(actual,expected,JSZip,label){
  const open=b=>JSZip.loadAsync(b,{checkCRC32:true})
  const [a,b]=await Promise.all([open(actual),open(expected)])
  const paths=z=>Object.keys(z.files).filter(k=>!z.files[k].dir&&k!=='docProps/core.xml').sort()
  const keys=paths(b)
  if(JSON.stringify(paths(a))!==JSON.stringify(keys))throw Error(label+' 文件结构与预期不符')
  for(const k of keys){
    const [x,y]=await Promise.all([a.file(k).async('uint8array'),b.file(k).async('uint8array')])
    if(k.endsWith('.xlsx')&&label!=='工作簿'){await matchParts(x,y,JSZip,'工作簿');continue}
    if(x.length!==y.length||!x.every((v,i)=>v===y[i])){
      const m=k.match(/^ppt\/(?:slides\/slide|notesSlides\/notesSlide)(\d+)\.xml$/)
      const page=m?' 第 '+m[1]+' 张':''
      throw Error(label+page+' 与节拍和终稿不符。请核对新导出的文件 '+k)
    }
  }
}
export async function checkPresentation(doc,score,files,PptxGenJS,JSZip){
  async function compare(ref){
    await matchParts(files.pptx,ref.pptx,JSZip,'原生放映版')
    await matchParts(files.steps,ref.steps,JSZip,'兼容分步版')
    if(files.html!==ref.html)throw Error('本地预演文档与终稿不符')
  }
  const pack=prepareBeats(doc,score)
  const ref=await exportPackage(pack,PptxGenJS,JSZip)
  try{await compare(ref)}catch(err){
    // Every native slide, step and storyboard must match a single full
    // build. Legacy frame selection requires a verified native package.
    const hasWrap=pack.base.pages.some(p=>p.nodes.some(n=>n.nativeWrap))
    let legacy=false,oldPlot=false,oldSpacing=false
    if(ref.report.package.nativeEquations||pack.native.pages.some(p=>p.nodes.some(n=>n.type==='interval'))){
      try{
        const saved=await verify(files.pptx,pack.native.d,JSZip)
        legacy=!!saved.legacyEquationFrames
        oldPlot=!!saved.legacyIntervalFrames
        oldSpacing=!!saved.legacySpacing
      }
      catch{throw err}
    }
    const wrapModes=[]
    if(legacy||oldPlot||oldSpacing)wrapModes.push('current')
    if(hasWrap)wrapModes.push('fixed')
    let matched=false
    for(const wrap of wrapModes){
      const old=prepareBeats(doc,score)
      for(const p of [...old.native.pages,...old.frames.pages])for(const n of p.nodes){
        if(wrap==='fixed')delete n.nativeWrap
        if(oldSpacing&&['interval','equation'].includes(n.type))n.legacySpacing=true
        if(legacy&&n.type==='equation')n.legacyEquationFrame=true
        if(oldPlot&&n.type==='interval')n.legacyIntervalFrame=true
      }
      try{await compare(await exportPackage(old,PptxGenJS,JSZip));matched=true;break}catch{}
    }
    if(!matched)throw err
  }
  return {logical:ref.report.logical,animated:ref.report.animated,clicks:ref.report.clicks,physical:ref.report.physical,verified:true}
}
const bytes=z=>z.generateAsync({type:'uint8array',compression:'DEFLATE',compressionOptions:{level:6}})
export async function makePresentation(doc,score,PptxGenJS,JSZip){
  return exportPackage(prepareBeats(doc,score),PptxGenJS,JSZip)
}
async function exportPackage(pack,PptxGenJS,JSZip){
  const {native,frames,byPage,report}=pack
  const main=await JSZip.loadAsync(await writePlans(native,PptxGenJS,JSZip))
  for(const [number,plan] of byPage){
    const key='ppt/slides/slide'+number+'.xml'
    const original=await main.file(key).async('string')
    const {xml,log}=timedSlide(original,native.pages[number-1],plan)
    if(xml.replace(/<p:timing>[\s\S]*?<\/p:timing>/,'')!==original)throw Error('终态与静态稿不符')
    report.pages.find(s=>s.page===number).targets=log
    main.file(key,xml)
  }
  const pptx=await bytes(main)
  report.package=await verify(pptx,native.d,JSZip)
  const alt=await JSZip.loadAsync(await writePlans(frames,PptxGenJS,JSZip))
  for(const g of report.guide){
    const key='ppt/slides/slide'+g.physical+'.xml'
    alt.file(key,progressiveSlide(await alt.file(key).async('string'),g.duration_ms))
  }
  const steps=await bytes(alt)
  return {pptx,steps,report,html:rehearsal(pack)}
}
