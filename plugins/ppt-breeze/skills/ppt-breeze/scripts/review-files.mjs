import {createHash} from 'node:crypto'
import {readFile,stat} from 'node:fs/promises'
import {critique,critiqueText,polish} from './quality.mjs'
import {normalize} from './model.mjs'
import {splitReview,trackFor} from './art-direction.mjs'
import {headingRefs,revisit,revisitText} from './recheck.mjs'
const measuredText=new Set(['cover-spacing','short-column','quantity-break','short-paragraph','short-tail','wrap-height'])
export const fingerprint=doc=>createHash('sha256').update(JSON.stringify(normalize(doc))).digest('hex')
async function input(file){
  if((await stat(file)).size>4*1024*1024)throw Error('审阅记录超过 4 MiB')
  return JSON.parse((await readFile(file,'utf8')).replace(/^\uFEFF/,''))
}
export const readBrief=file=>file?input(file):undefined
function parsePages(s,count){
  if(!s)return null
  const list=new Set()
  for(const t of s.split(',')){
    const m=t.trim().match(/^(\d{1,3})(?:-(\d{1,3}))?$/)
    if(!m)throw Error('页码示例 1,4-6')
    const start=+m[1],end=+(m[2]||m[1])
    if(start<1||start>end||end>count)throw Error('页码超出范围')
    for(let j=start;j<=end;j++)list.add(j)
  }
  return [...list]
}
export async function readAssessment(d,flags,verifyFile){
  const {observations,pptx}=flags
  const report=critique(d,observations?await input(observations):[],await readBrief(flags.brief))
  const extras={}
  if(flags.renders){
    const {readWall}=await import('./visual-review.mjs')
    const {wall,renders,ink,renderCheck}=await readWall(flags.renders,report.pages,pptx,report.metrics,report.brief?.closing?.page)
    report.renders=renders
    report.renderCheck=renderCheck
    for(const hit of renderCheck.textAlerts||[]){
      report.findings.push({id:'R'+(report.findings.length+1),priority:hit.unchecked?'P2':'P1',track:'art',
        page:hit.page,code:'text-limit',where:'放映对象 '+hit.shape,source:'实机正文',
        evidence:hit.unchecked?'PowerPoint 未能测量此处文字。':'正文边界可能超出文字框，水平 '+hit.dx+' 磅，垂直 '+hit.dy+' 磅。',
        impact:'自动折行或字体替换后，文字可能侵入邻图。',fix:'实际查看断行、边缘和邻近对象。必要时精简、给足空间或单独指定断点，放映后再判断。'})
    }
    report.ink=ink
    for(const item of ink.candidates)report.findings.push({id:'R'+(report.findings.length+1),priority:'P3',track:'art',source:measuredText.has(item.code)?'实机正文':'实机图相邻页',...item})
    extras['wall.html']=wall
  }
  if(flags.beats){
    const {prepareBeats}=await import('./beats.mjs')
    const track=prepareBeats(d,await input(flags.beats)).report
    report.motion=track.motion
    for(const s of track.motion)for(const note of s.notes)report.findings.push({id:'R'+(report.findings.length+1),priority:'P3',page:s.page,track:'art',source:'讲解动线',code:'route',where:'点击顺序',evidence:note,impact:'可能需要听众在讲解中途回头寻找关键对象。',fix:'查看入页、前一拍和当前拍。刻意回望可保留，否则重组同一讲解动作。'})
  }
  report.fingerprint=fingerprint(d)
  report.headings=headingRefs(normalize(d))
  if(pptx){
    try{report.package=await verifyFile(pptx,d)}
    catch(e){report.findings.unshift({id:'FILE',priority:'P0',page:'整稿',source:'交付检查',code:'file',where:'导出文件',evidence:e.message,impact:'文件内容未通过比对。',fix:'确保输入和文稿对应同一个版本，重新生成并核查。'})}
  }
  splitReview(report)
  if(flags.previous)report.revisit=revisit(await input(flags.previous),report)
  const second=report.revisit?revisitText(report.revisit):''
  return {report,files:{...extras,'critique.json':JSON.stringify(report,null,2),'critique.md':critiqueText(report)+second}}
}
export async function preparePolish(d,flags){
  const before=flags.review?await input(flags.review):null
  if(before&&before.fingerprint!==fingerprint(d))throw Error('评审记录与当前文稿版本不一致，请先重新 critique。')
  const selected=parsePages(flags.pages,d.slides.length)
  if(before?.preserve&&!Array.isArray(before.preserve))throw Error('请核对审稿报告的保留项')
  if(before&&(!Array.isArray(before.findings)||before.pages!==d.slides.length||before.version!==1))throw Error('审阅报告格式不符合当前版本，请重新审稿。')
  const spec=flags.brief?await readBrief(flags.brief):before?.brief??undefined
  const result=polish(d,selected,before?.preserve??[],spec)
  const brief=result.after.brief
  // Retain legacy findings only if no current or prior closing brief exists.
  // An explicit replacement can withdraw the previous closing question.
  const legacyClosing=!before?.brief?.closing&&!brief?.closing
  const manual=before?.findings?.filter(f=>measuredText.has(f.code)||['human','file','route','page-transition','text-limit','figure-profile','interval-ink'].includes(f.code)||
    (legacyClosing&&['closing-axis','closing-anchor'].includes(f.code)))||[]
  const data={input:fingerprint(d),output:fingerprint(result.doc),selected,applied:result.applied,skipped:result.skipped,
    remaining:[...manual,...result.after.findings],preserve:before?.preserve||[],brief,pages:d.slides.length}
  const list=['# ppt-breeze 打磨记录','',d.title+' · '+d.slides.length+' 页','',
    (selected?'选中第 '+selected.join('、')+' 页。':'范围为整份文稿。')+'仅按局部规则修改。数据、结论、插图和用户给出的审阅意见保留。','',
    '## 已调整','',...(data.applied.length?data.applied.map(f=>'- 第 '+f.page+' 页　'+f.where+'　'+f.before+' → '+f.after):['没有发现可安全自动调整的项目。']),'',
    ...(data.preserve.length?['## 复核时仍要保留','',...data.preserve.map(f=>'- 第 '+f.page+' 页　'+f.where+'　'+f.evidence+' '+f.impact),'']:[]),
    '## 仍需检查','',...(!data.skipped.length&&!data.remaining.length?['未发现其他可由规则定位的问题。']:[]),...data.skipped.map(f=>'- 第 '+f.page+' 页　'+f.reason),
    ...data.remaining.map(f=>'- '+(trackFor(f)==='art'?'视觉':'逻辑')+'　'+f.priority+'　'+(f.page==='整稿'?'整稿':'第 '+f.page+' 页')+'　'+f.evidence+' '+f.fix),
    '','请用原生放映检查这些页面及其相邻页。新版本的独立阅读结果需另行确认。','']
  return {doc:result.doc,brief,files:{'polish.json':JSON.stringify(data,null,2),'polish.md':list.join('\n')}}
}
