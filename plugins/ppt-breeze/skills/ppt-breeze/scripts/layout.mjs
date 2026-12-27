import {fitTitleFocus,styleTitleFocus} from './title-focus.mjs'
import {getSurface} from './surface.mjs'
import {flows} from './prose.mjs'
import {arrange} from './spread.mjs'
import {projectPixels,crosses} from './zoom.mjs'
import {planLabels} from './figure-labels.mjs'
import {colors,contrast} from './colors.mjs'
import {applyType,alignFigures} from './type.mjs'
import {markText} from './emphasis.mjs'
import {resolveGroups} from './groups.mjs'
import {planXY} from './xy.mjs'
import {planSeries} from './series-plan.mjs'
import {seriesNumber,valueAxis} from './series.mjs'
import {intervalReadings} from './interval.mjs'
import {normalize,wrap,units,fallbackSplit} from './model.mjs'
export const W=1280,H=720
// DrawingML describes the four removed margins in thousandths of a percent.
export function sourceRect({crop,imageWidth,imageHeight}){
  const [x,y,w,h]=crop
  const percent=(pixels,total)=>Math.round(pixels*100000/total)
  return {l:percent(x,imageWidth),t:percent(y,imageHeight),
    r:percent(imageWidth-x-w,imageWidth),b:percent(imageHeight-y-h,imageHeight)}
}
const letters=/[\u3000-\u9fff\uff00-\uffef]/
export const fontFor=(role,t,raw)=>{
  const cn=letters.test(raw)
  if(role==='mono')return 'Consolas'
  if(role==='xingkai'&&cn)return 'STXingkai'
  if(role==='kai'&&cn)return 'STKaiti'
  if(role==='book')return cn?'STZhongsong':'Baskerville Old Face'
  if(role==='humanist')return cn?'Microsoft YaHei':'Candara'
  if(role==='classic')return cn?'STZhongsong':'Garamond'
  if(t.semantic&&role==='title')return cn?'Microsoft YaHei':'Segoe UI Semibold'
  if(t.semantic&&role==='number')return cn?'Microsoft YaHei':'Segoe UI'
  if(t.semantic&&role==='text')return cn?'Microsoft YaHei':'Segoe UI'
  if(role==='number')return cn?'Microsoft YaHei':'Segoe UI Semibold'
  if(role==='title'||role==='display')return cn?(t.serif?'STZhongsong':'Microsoft YaHei'):t.head
  if(role==='math')return 'Cambria Math'
  return cn?'Microsoft YaHei':'Aptos'
}
const q=n=>Math.round(n*1.5)/1.5
export function fitText(str,w,h,initial,minimum,lh=1.35,maxRows=30){
  let lines,lead,fs
  for(let v=initial;v>=minimum-.01;v-=2/3){
    fs=q(v); lead=q(fs*lh);lines=wrap(str,(w-3)/(fs*1.028))
    if(lines.length<=maxRows&&lines.length*lead<=h+.05&&lines.every(l=>units(l)*fs<=w+1))
      return {lines,lead,fs}
  }
  throw Error('文字放不下，请拆页或精简「'+str.slice(0,19).replace(/\n/g,' ')+'」')
}
function weightsFor(rows,w,h,opt={}){
  const cols=rows[0].length
  if(opt.fit||opt.size||opt.headSize||opt.rowHeight){
    const high=opt.size??(w>950?26.7:24.7)
    for(let size=high;size>=(opt.size?high:16);size-=2/3){
      const fs=q(size),head=opt.headSize??fs
      const lengths=rows[0].map((_,j)=>Math.max(...rows.map((r,i)=>Math.max(...r[j].split('\n').map(line=>units(line)))*(i?fs:head)*(i?1.045:1.055)))+27)
      const total=lengths.reduce((a,b)=>a+b,0)
      const minH=Math.max(...rows.map((r,i)=>Math.max(...r.map(v=>v.split('\n').length))*(i?fs:head)*1.32+7))
      const rowH=opt.rowHeight??Math.min(h/rows.length,Math.max(minH,Math.min(82,Math.round(2.65*Math.max(fs,head)))))
      if(total>w+.01||rowH+.01<minH||rowH*rows.length>h+.01)continue
      const extra=Math.max(0,Math.min(w-total,opt.fit==='compact'?Math.max(16,fs*1.25)*(cols-1):w))
      return {fs,headSize:head,widths:lengths.map(n=>n+extra/cols),rowH}
    }
    throw Error('所选表格字号或行高放不下，请放宽区域、压缩列名或将单位移至表头')
  }
  for(let size=(w>950?26.7:24.7);size>=16;size-=2/3){
    const fs=q(size),base=rows[0].map((_,j)=>Math.max(...rows.map(r=>units(r[j])))*fs*1.04+28)
    const total=base.reduce((a,b)=>a+b,0)
    if(total<=w){return {fs,widths:base.map(n=>n+(w-total)/cols),rowH:Math.min(h/rows.length,rows.length<=3?(w>950?96:84):rows.length===4?85:78)}}
  }
  throw Error('表格太宽，请缩短单元格文字或改用全宽表格')
}
export function layoutSlide(s,i,t,theme='journal'){
  const nodes=[],a=t.accent,ink=t.ink,muted=t.muted,paper=t.paper
  const margin=theme==='print'?66:48,end=W-margin,span=W-2*margin,flipped=!!s.variant
  function txt(name,raw,x,y,w,h,size,style={}){
    if(!raw)return
    const role=style.role||'text'
    const fitting=[w*(style.measure||1),h,size,style.min??Math.max(17,size-6),style.lh||1.36]
    const fit=name==='Title'&&s.titleFocus?fitTitleFocus(s,t,...fitting,units):fitText(raw,...fitting,style.maxRow)
    const height=fit.lines.length*fit.lead
    const top=y+(style.valign==='top'?0:style.valign==='bottom'?h-height:(h-height)/2)
    nodes.push({type:'text',name,raw,x,y:style.fill?y:top,w,h:style.fill?h:height,fill:style.fill,role,font:fontFor(role,t,raw),color:style.color||ink,align:style.align||'left',bold:style.bold??false,...fit})
    if(style.valign==='top'||style.valign==='bottom')nodes.at(-1).valign=style.valign
    return height
  }
  function rule(x,y,x2,y2,color=t.line,thickness=1.3,arrow=false){nodes.push({type:'rule',x,y,x2,y2,color,thickness,arrow})}
  function pageFoot(){
    txt('Source',s.cite,margin,673,span-78,38,14.67,{min:13.33,maxRow:1,lh:1.21,color:muted})
    txt('Page number',String(i+1),end-60,675,60,32,15.3,{min:13.33,align:'right',color:muted})
  }
  // Only a short, unadorned close can use the whole page as one reading group.
  // Keep any supplied panels, notes, citations and authored geometry intact.
  function shortClosing(){
    if(s.kind!=='closing'||s.label||s.take||s.readouts||s.sideTitle||s.detail||s.focus||
        s.body?.includes('\n')||s.title.split('\n').length>2||!/[\p{L}]{2,}/u.test(s.title)||
        units(s.title)>34||units(s.body||'')>76)return false
    const x=margin+32,w=span-64,lines=s.title.split('\n')
    const size=Math.min(s.body?84:96,Math.max(66,(w-10)/Math.max(1,...lines.map(units))))
    const hStyle={role:'display',min:52,lh:1.18,maxRow:lines.length,bold:!t.serif,valign:'top'}
    const bStyle={role:'text',min:27,lh:1.32,maxRow:3,valign:'top'}
    let heading,copy,bodySize
    try{
      if(s.titleFocus)heading=fitTitleFocus(s,t,w,255,size,hStyle.min,hStyle.lh,units)
      else{
        // Try the authored line count first. A longer phrase may wrap naturally.
        try{heading=fitText(s.title,w,255,size,hStyle.min,hStyle.lh,hStyle.maxRow)}
        catch{
          if(lines.length>1)return false
          hStyle.maxRow=2
          heading=fitText(s.title,w,255,size,hStyle.min,hStyle.lh,2)
        }
      }
      bodySize=Math.min(37,heading.fs*.55)
      if(s.body)copy=fitText(s.body,w,159,bodySize,bStyle.min,bStyle.lh,bStyle.maxRow)
    }catch{return false}
    const hh=heading.lead*heading.lines.length,bh=copy?copy.lead*copy.lines.length:0
    const gap=copy?Math.max(20,heading.fs*.36):0
    const top=(s.cite?325:338)-(hh+gap+bh)/2
    txt('Title',s.title,x,top,w,255,size,hStyle)
    if(copy)txt('Body',s.body,x,top+hh+gap,w,159,bodySize,bStyle)
    return true
  }
  let pictureNumber=0
  function picture(x,y,w,h,{media=s.image,alt=s.alt,crop,marks,locate,labels}={}){
    const sw=crop?.[2]??media.w,sh=crop?.[3]??media.h
    const ratio=Math.min(w/sw,h/sh)
    const pw=ratio*sw,ph=ratio*sh
    const pic={type:'picture',image:media.src,alt:alt||s.title,x:x+(w-pw)/2,y:y+(h-ph)/2,w:pw,h:ph,
      ...(crop?{crop,imageWidth:media.w,imageHeight:media.h}:{})}
    if(locate)pic.locate={cue:locate.cue,...projectPixels(pic,crop,ratio,locate.rect)}
    pictureNumber++
    // Only these contained annotations may overlap the picture. Their source
    // coordinates survive changes to the crop, scale and centering margins.
    if(marks)pic.marks=marks.map((m,i)=>{
      const radius=m.r*ratio
      if(radius<1)throw Error('圈点显示半径不足 1 像素，请增大半径或放大图片')
      const cx=pic.x+(m.x-(crop?.[0]??0))*ratio,cy=pic.y+(m.y-(crop?.[1]??0))*ratio
      const color=t[m.tone],halo=contrast(color,'FFFFFF')>=3?'FFFFFF':t.ink
      return {name:'Figure '+pictureNumber+' mark '+(i+1),x:cx-radius,y:cy-radius,w:2*radius,h:2*radius,
        color,halo,stroke:Math.min(3,radius*.5),glow:Math.min(2,radius*.3)}
    })
    if(labels)planLabels(pic,labels,crop,ratio,t,pictureNumber)
    nodes.push(pic)
  }
  function grid(x,y,cell,r,c,color,label){
    for(let j=0;j<r;j++)for(let k=0;k<c;k++)nodes.push({type:'cell',x:x+k*cell,y:y+j*cell,w:cell-1.9,h:cell-1.9,color,name:label+' '+(j+1)+','+(k+1)})
    txt('Variable',label,x-20,y-62,cell*c+40,52,38,{role:'math',align:'center',lh:1.16})
    txt('Dimension',r+' × '+c,x-26,y+r*cell+8,c*cell+52,38,22,{color:muted,align:'center'})
  }
  function lowRank(x0,y0,limit){
    const {m,n,r}=s.matrix
    const cell=Math.min(32,(limit-154)/(n*2+r),280/Math.max(m,n)),gap=77
    const x=x0+(limit-2*gap-cell*(n*2+r))/2, lx=x+cell*n, bx=lx+gap,rx=bx+cell*r
    grid(x,y0-m*cell/2,cell,m,n,t.first,'ΔW')
    grid(bx,y0-m*cell/2,cell,m,r,t.second,'B')
    grid(rx+gap,y0-r*cell/2,cell,r,n,a,'A')
    for(const [pos,op] of [[lx,'='],[rx,'×']]) txt('Operator',op,pos+4,y0-31,gap-8,62,40,{role:'math',align:'center'})
  }
  function table(x,y,w,h,opt={}){
    const f=weightsFor(s.rows,w,h,opt)
    if(opt.fit==='compact'){
      const span=f.widths.reduce((a,b)=>a+b,0)
      x+=(w-span)*({left:0,center:.5,right:1}[opt.align||'center'])
      w=span
    }
    const height=f.rowH*s.rows.length
    nodes.push({type:'table',name:'Data',rows:s.rows,x,y:y+(h-height)/2,w,h:height,emphasisRow:s.emphasisRow,...(s.emphasisColumn==null?{}:{emphasis:s.emphasisColumn}),...(s.rowPair?{rowPair:s.rowPair}:{}),...f})
  }
  // The same measured plot can occupy a standard page or an authored region.
  function plot(x,y,w,h,custom=false){
    const c=s.chart
    if(c.series){
      nodes.push(planSeries(c,t,x,y,w,h))
      return
    }
    if(c.type==='xy'){
      nodes.push(planXY(c,t,x,y,w,h))
      return
    }
    if(c.type==='interval'){
      const footer=c.rowTitle?42:0
      const plot={type:'interval',name:c.title,x,y,w,h:h-footer,chart:c}
      if(c.errors)plot.visibleLabels=intervalReadings(plot,t)
      nodes.push(plot)
      if(footer)txt('Horizontal axis',c.title,x+38,y+h-footer,w-54,footer,23.3,{align:'center',bold:true,maxRow:1,min:17.3})
      return
    }
    txt('Panel heading',c.title,x,y,w,45,23.3,{bold:true,min:18,maxRow:1})
    const axis=valueAxis(c),readings=c.values.map(v=>seriesNumber(v,c.digits)+c.unit)
    const margin=Math.max(69,Math.ceil(Math.max(...axis.labels.map(units))*16)+18)
    const slot=(w-margin-34)/c.values.length
    if(Math.max(...c.categories.map(units))*17>slot+(custom?0:13/c.values.length))throw Error('横轴标签过长，请缩短类目名或放宽图表')
    if(custom&&Math.max(...readings.map(units))*19.33+6>slot)
      throw Error('数据标签会挤在一起，请放宽图表或精简单位')
    const groupColors=resolveGroups(t.groups,c,theme)
    nodes.push({type:'chart',name:c.title,x,y:y+53,w,h:h-54,chart:c,axis,readings,margin,
      visibleLabels:[c.title,...c.categories,...readings],...(groupColors?{groupColors}:{})})
  }
  // Determine the width and height of the interpretation from actual copy.
  // A number and its short unit form one phrase. No dedicated bottom banner.
  function sidePlan(w,h,topLimit=40,includeTake=false){
    const compactFocus=s.focus&&s.sideTitle&&units(s.focus+' '+s.sideTitle)<w/31
    const entries=[]
    const part=(name,raw,size,lo,options={})=>{
      if(!raw)return
      entries.push({name,raw,size,lo,gap:entries.length?options.gap??16:0,group:options.group??0,...options})
    }
    if(s.readouts){
      for(const [i,[label,desc]] of s.readouts.entries()){
        part('Reading label',label,28.7,22,{bold:true,color:a,gap:36,group:i,max:2})
        part('Reading note',desc,24.7,19.3,{gap:7,group:i,lh:1.46})
      }
    }else{
      const fs=Math.min(31.3,topLimit*.69)
      const headline=compactFocus?s.focus+' '+s.sideTitle:s.focus
      part('Focus',headline,fs,Math.min(24,fs-1),{color:a,bold:true,role:'number',max:1})
      if(!compactFocus)part('Panel heading',s.sideTitle,29.3,22,{color:s.focus?ink:a,bold:true,gap:8,max:2})
      part('Interpretation',s.detail,25.3,20,{gap:18,lh:1.58})
    }
    if(includeTake)part('Finding',s.take,24.7,19.3,{color:a,bold:true,gap:24,lh:1.46,group:99})
    for(let step=0;step<=12;step++){
      let used=0,penalty=0,items=[]
      try{
        for(const e of entries){
          const size=Math.max(e.lo,e.size-step*2/3),lead=e.lh||1.28
          const fit=fitText(e.raw,w,h,size,e.lo,lead,e.max)
          const gap=e.gap*Math.max(.64,1-step*.04),height=fit.lines.length*fit.lead
          if(fit.lines.length>1&&units(fit.lines.at(-1))<Math.min(4,w/fit.fs*.26))penalty+=10
          penalty+=Math.max(0,e.size-fit.fs)*2.7
          used+=gap;items.push({...e,...fit,y:used,height,gap});used+=height
        }
      }catch{continue}
      if(used>h+.01)continue
      // Distribute space between related paragraphs. Do not stretch line spacing.
      const groups=items.filter(v=>v.name==='Reading label').length
      if(groups>1){
        const more=Math.min(34,(h-used)*.61/(groups-1))
        items.forEach(e=>{e.y+=Math.min(e.group,groups-1)*more;if(e.name==='Reading label'&&e.group)e.gap+=more})
        used+=more*(groups-1)
      }
      return {items,used,penalty}
    }
    throw Error('说明文字过长，请把推导移到讲稿，或拆成两页')
  }
  function drawSide(p,x,centre,w){
    const start=centre-p.used/2
    for(const e of p.items){
      if((e.name==='Reading label'&&e.group>0)||(e.name==='Finding'&&e.gap>0))
        rule(x,start+e.y-e.gap/2,x+w,start+e.y-e.gap/2,t.line,1.05)
      const role=e.role||'text'
      nodes.push({type:'text',name:e.name,raw:e.raw,x,y:start+e.y,w,h:e.height,role,font:fontFor(role,t,e.raw),color:e.color||ink,align:'left',bold:!!e.bold,fs:e.fs,lead:e.lead,lines:e.lines})
    }
  }
  function allocation(h,headingSize,attach){
    const gap=52
    let best
    for(const ratio of [.34,.37,.31,.40,.28,.43,.46]){
      try{
        const sw=Math.round((span-gap)*ratio),mw=span-sw-gap
        const p=sidePlan(sw,h-16,headingSize,attach)
        let score=p.penalty+Math.abs(ratio-.34)*35
        let height=h
        if(s.kind==='table'){
          const f=weightsFor(s.rows,mw,h)
          height=f.rowH*s.rows.length
          score+=Math.max(0,25-f.fs)*4.5
        }
        if(s.kind==='figure'){
          height=Math.min(h,mw*s.image.h/s.image.w)
          const filled=height*s.image.w/s.image.h
          score+=40*(1-height/h)+27*(1-filled/mw)
        }
        if(s.chart?.series)planSeries(s.chart,t,0,0,mw,h)
        else if(s.chart?.type==='xy')planXY(s.chart,t,0,0,mw,h)
        else if(s.kind==='chart'&&Math.max(...s.chart.categories.map(units))*17>(mw-90)/s.chart.values.length)continue
        if(s.kind==='flow'&&mw<706)continue
        if(['essay','closing'].includes(s.kind)&&s.body){
          const f=fitText(s.body,mw,h,36,20,1.52)
          score+=(36-f.fs)*1.5
          height=f.lines.length*f.lead
        }
        score+=17*Math.abs(height-p.used)/h
        if(!best||score<best.score)best={sw,mw,gap,p,score,height}
      }catch{}
    }
    if(!best)throw Error('图文组合放不下，请缩短说明或横轴标签，也可把表格改为全宽')
    return best
  }
  function shareGraphic(x,y,w,h,titleLimit){
    const {total,filled,columns}=s.waffle,rows=total/columns
    const cap=Math.min(titleLimit*.61,28.7)
    const label=[s.metricLabel,s.metric].filter(Boolean).join('   ')
    const note=fitText(label,w,98,cap,20,1.28,2)
    const noteH=note.lead*note.lines.length,gap=18
    const pitch=Math.min((h-noteH-gap)/rows,(w-32)/columns,22.5)
    if(pitch<7)throw Error('比例图空间不足，请减小格数或简写比例说明')
    const size=rows*pitch,x0=x+(w-columns*pitch)/2,y0=y+(h-size-noteH-gap)/2
    for(let k=0;k<total;k++){
      const filledCell=k<filled
      const pad=Math.min(2,pitch*.105)
      nodes.push({type:'cell',x:x0+k%columns*pitch,y:y0+Math.floor(k/columns)*pitch,w:pitch-pad,h:pitch-pad,
        color:filledCell?a:t.division,name:'Share '+(k+1)+' of '+total})
    }
    txt('Metric',label,x,y0+size+gap,w,noteH,cap,{role:'number',min:20,lh:1.28,maxRow:2,color:a,bold:true,align:'center'})
  }
  if(s.kind==='spread'){
    arrange(s,t,{nodes,txt,picture,rule,table,plot})
    // A picture reaching a bottom corner reserves that side of the footer.
    // Use its fitted frame, not its requested box or the panel's transparent pixels.
    const edges=nodes.filter(n=>n.type==='picture'&&!n.zoom&&n.y+n.h>=H-1)
    const left=Math.max(54,...edges.filter(n=>n.x<=1).map(n=>n.x+n.w+20))
    const rightEdge=edges.filter(n=>n.x+n.w>=W-1)
    const right=Math.min(1158,...rightEdge.map(n=>n.x-20))
    if(s.cite){
      if(right-left<60)throw Error('插图占满页脚，请为来源留出位置')
      txt('Source',s.cite,left,669,right-left,35,15.3,{min:13.33,maxRow:1,color:muted})
    }
    if(i>0&&!rightEdge.length&&left<=1170)txt('Page number',String(i+1),1170,669,56,35,15.33,{min:13.33,color:muted,align:'right',role:'mono'})
  }else if(s.kind==='cover'){
    const graphic=!!(s.matrix||s.image)
    const available=span-40
    const captionCost=Math.max(...s.title.split('\n').map(units))
    const floor=Math.min(available*.54,Math.max(available*.36,captionCost*80))
    const gw=s.image?Math.min(available-floor,Math.max(available*.36,585*s.image.w/s.image.h)):604
    const gx=flipped?margin:s.image?end-gw:628
    const x=graphic&&flipped?(s.image?gx+gw+40:698):margin
    const tw=!graphic?span:s.image?available-gw:flipped?W-x-margin:555
    txt('Kicker',s.label,x,50,tw,54,23.3,{color:a,bold:true,lh:1.2,min:16})
    if(graphic&&s.matrix)lowRank(gx,365,gw)
    if(graphic&&s.image)picture(gx,63,gw,594)
    const top=theme==='print'?146:160
    const short=units(s.title)<5.8&&!s.title.includes('\n')
    const isValue=/^[±+−≈-]?\d[\d.,，%％/: ×]*[A-Za-z\u4e00-\u9fff]{0,5}$/.test(s.title)
    const valueFirst=isValue&&!!s.body&&s.titleFocus?.mode!=='inline'
    // A short name uses the same title scale as the rest of the cover.
    // Leave the selected typeface and an explicitly laid out spread alone.
    const titleSize=isValue?42:graphic?89:flipped?94:88
    const intendedLines=s.title.split('\n').length
    let coverLines=3
    const coverMeasure=s.image&&letters.test(s.title) ? .92 : 1
    if(intendedLines<=3&&(intendedLines>1||captionCost<10)){
      try{
        const x=fitText(s.title,tw*coverMeasure,short?243:278,titleSize,isValue?30:46,1.19,intendedLines)
        if(intendedLines>1||x.fs>=titleSize*.66)coverLines=intendedLines
      }catch{}
    }
    if(valueFirst){
      txt('Title',s.body,x,top,tw,257,70,{role:'title',min:41,lh:1.2,bold:!t.serif,maxRow:3,valign:'bottom'})
      txt('Cover value',s.title,x,top+277,tw,108,35.3,{role:'number',min:25,lh:1.3,color:a,bold:true,maxRow:1,valign:'top'})
    }else txt('Title',s.title,x,top,tw,short?243:278,titleSize,{role:isValue?'number':'display',min:isValue?30:46,lh:1.19,bold:!isValue&&!(s.image&&t.serif),maxRow:coverLines,measure:coverMeasure,valign:'bottom'})
    if(!graphic&&theme==='print')rule(x,127,x+tw,127,a,2)
    if(!valueFirst&&s.body){
      const dense=s.body.includes('\n')||units(s.body)>Math.min(18,tw/32)
      const subtitleSize=short?32:28
      const titleBottom=top+(short?243:278)
      // A full sentence needs a little more air than a name or short label.
      // Respect the byline and avoid pushing the supporting line down on its own.
      const room=(s.byline?610:650)-titleBottom-116
      const gap=Math.min(room,21+(dense?Math.round(subtitleSize*.45):0))
      txt('Subtitle',s.body,x,titleBottom+gap,tw,116,subtitleSize,{min:19,lh:1.33,maxRow:3,valign:'top'})
    }
    txt('Byline',s.byline,x,619,tw,55,22,{bold:true,min:16})
  }else if(shortClosing()){
    pageFoot()
  }else{
    const hasBody=!!s.body&&!['essay','closing','ledger'].includes(s.kind)
    const hasSide=!!(s.detail||s.sideTitle||s.focus||s.readouts)
    const visual=['figure','table','chart','flow'].includes(s.kind)
    const automatic=visual&&hasSide&&!s.readouts?'side':(s.kind==='table'||s.kind==='figure')&&!hasSide&&hasBody?'caption':'lead'
    const position=s.take?(s.takeAt&&s.takeAt!=='auto'?s.takeAt:automatic):''
    const tip=s.take&&position==='side'
    if(tip&&(!hasSide||!['figure','table','chart','flow','essay','closing'].includes(s.kind)))throw Error('本页没有解说栏，请改为自动放置判断句')
    if(position==='caption'&&!visual)throw Error('图注位置仅适用于图、表和示意页')
    let cursor=s.label?63:43
    txt('Kicker',s.label,margin,26,span,29,17.3,{min:14,bold:true,color:a,maxRow:1})
    const titleHeight=txt('Title',s.title,margin,cursor,span,s.titleFocus?142:69,48,{role:'title',min:32,lh:1.22,maxRow:1,bold:!t.serif,valign:'top'})
    const titleSize=nodes.at(-1).fs
    cursor+=titleHeight+12
    if(hasBody)cursor+=txt('Subtitle',s.body,margin,cursor,span,70,24.7,{min:19,lh:1.37,maxRow:2,valign:'top',color:muted})+7
    if(position==='lead'){
      cursor+=txt('Finding',s.take,margin,cursor,span,74,26,{bold:!hasBody,color:a,min:20,maxRow:2,lh:1.37,valign:'top'})+7
    }
    const cap=position==='caption'?fitText(s.take,span,84,24.7,19.33,1.38,2):null
    const capH=cap?cap.lead*cap.lines.length+23:0
    const contentEnd=s.cite?641:658
    const top=cursor+(hasBody||position==='lead'?24:30),bottom=contentEnd-capH,bh=bottom-top
    const centre=(top+bottom)/2
    let tail=bottom
    if(bh<230)throw Error('标题区信息过多，请合并一句说明或拆页')
    const textOnly=['essay','closing'].includes(s.kind)&&!s.body&&hasSide
    const alloc=hasSide&&s.kind!=='metric'&&!textOnly?allocation(bh,titleSize,tip):null
    const sideW=alloc?.sw??0,mainW=alloc?.mw??span
    const sx=flipped?margin:end-sideW,mx=flipped?end-mainW:margin
    switch(s.kind){
      case 'compare':{
        const gutter=84,tw=(span-gutter)/2
        // Both groups share baselines. Omitted rows claim no space, even on
        // the two-line form. A short spoken phrase should not look like maths.
        const specs=[
          ['Panel heading',29.3,21.3,1.36,2],
          ['Expression',Math.min(38.7,titleSize*.8),24,1.32,3],
          ['Explanation',25.3,19.3,1.5,5],
          ['Count',24.7,18,1.38,2]]
        const active=specs.flatMap((_,k)=>s.compare.some(row=>row[k])?[k]:[])
        let fit
        for(let n=0;n<=12&&!fit;n++){
          try{
            const heights=active.map(k=>{
              const [,size,min,lh,rows]=specs[k]
              return Math.max(...s.compare.map(row=>{
                if(!row[k])return 0
                const f=fitText(row[k],tw,bh,Math.max(min,size-n*2/3),min,lh,rows)
                return f.lead*f.lines.length
              }))
            })
            const textH=heights.reduce((a,b)=>a+b,0),gap=Math.min(32,Math.min(14+bh*.034,(bh-textH)/Math.max(1,heights.length-1)))
            if(gap>=14)fit={heights,gap,n,total:textH+gap*(heights.length-1)}
          }catch{/* Retry a smaller type size before asking the editor to split. */}
        }
        if(!fit)throw Error('对照文字太多，请压缩成同一问题的两种回答或分成两页')
        const start=top+(bh-fit.total)*.46
        rule(640,start-13,640,start+fit.total+13)
        s.compare.forEach((row,j)=>{
          const x=margin+(flipped?1-j:j)*(tw+gutter)
          let y=start
          active.forEach((k,m)=>{
            const [name,size,min,lh,maxRow]=specs[k],val=row[k],height=fit.heights[m]
            const formula=k===1&&!letters.test(val)&&/[=^∑√≤≥∫α-ω₀-₉]/u.test(val)
            if(val&&k===3)rule(x,y-fit.gap*.51,x+tw,y-fit.gap*.51)
            txt(name,val,x,y,tw,height,Math.max(min,size-fit.n*2/3),
              {role:formula?'math':k===1?'subhead':'text',bold:k===0||k===3,color:k===0?a:ink,min,lh,maxRow,valign:'top'})
            y+=height+fit.gap
          })
        });break}
      case 'metric':{
        const box=!!(s.rows||hasSide),space=48
        let tw=box?Math.round(span*(s.waffle ? .355 : .335)):span
        if(s.rows){
          for(const share of [.38,.35,.32,.29,.26]){
            const trial=Math.round(span*share)
            try{const fit=weightsFor(s.rows,span-trial-space,bh)
              tw=trial;if(fit.fs>=23.3)break
            }catch{}
          }
        }
        const x=box&&flipped?end-tw:margin
        const dataX=flipped?margin:margin+tw+space,dataW=span-tw-space
        if(s.rows){table(dataX,top,dataW,bh);if(s.emphasisRow!=null)nodes.at(-1).emphasisRow=s.emphasisRow}
        else if(hasSide)drawSide(sidePlan(dataW,bh-22,titleSize),dataX,centre,dataW)
        if(s.waffle)shareGraphic(x,top,tw,bh,titleSize)
        else {
          const fs=Math.min(33.3,titleSize*.7),brief=s.metricLabel||''
          const value=fitText(s.metric,tw,75,fs,21,1.28,1)
          const desc=brief?fitText(brief,tw,bh-95,26,19.3,1.47):null
          const height=value.lead+(desc?desc.lead*desc.lines.length+14:0)
          const start=centre-height/2
          txt('Metric',s.metric,x,start,tw,value.lead,fs,{min:21,role:'number',maxRow:1,lh:1.28,color:a,bold:true})
          if(desc)txt('Metric explanation',brief,x,start+value.lead+14,tw,height-value.lead-14,26,{min:19.3,lh:1.47,valign:'top'})
        }
        break}
      case 'figure':case 'table':case 'chart':case 'flow':{
        const x=hasSide?mx:margin,w=hasSide?mainW:span
        if(hasSide){
          const p=alloc.p
          drawSide(p,sx,centre,sideW)
          if(!s.readouts&&s.kind!=='table'){
            const mid=flipped?mx-alloc.gap/2:mx+w+alloc.gap/2
            const edge=Math.min(bh*.48,Math.max(alloc.height*.33,p.used*.49))
            rule(mid,centre-edge,mid,centre+edge)
          }
        }
        if(s.kind==='figure'){
          if(s.labels){
            const n=s.labels.length,strip=61
            const pt=Math.min((bh-strip)*s.image.w/s.image.h,w)
            const ph=pt*s.image.h/s.image.w
            const start=centre-(ph+strip)/2
            picture(x,start,w,ph)
            const weights=s.labelWeights||s.labels.map(()=>1),sum=weights.reduce((v,z)=>v+z,0)
            let origin=x+(w-pt)/2
            for(const [j,l] of s.labels.entries()){
              const each=pt*weights[j]/sum
              txt('Figure label',l,origin+6,start+ph+9,each-12,strip-10,26.7,{min:18.67,bold:true,align:'center',color:a,maxRow:2,lh:1.28})
              origin+=each
            }
          }else picture(x,top,w,bh)
        }
        if(s.kind==='table')table(x,top,w,bh)
        if((s.kind==='figure'||s.kind==='table')&&cap){
          const frame=nodes.at(-1)
          tail=Math.max(frame.y+frame.h,hasSide?centre+alloc.p.used/2:0)
        }
        if(s.kind==='chart')plot(x,top,w,bh)
        if(s.kind==='flow'){
          const {input,top:main,steps:[lo,up],output,captions:c}=s.flow
          const mid=top+bh*.49,base=x+w*.14,ex=x+w*.843,sub=mid+100,maj=mid-100
          const label=(v,cx,cy,width=120,fs=32,color=ink)=>txt('Path',v,cx-width/2,cy-27,width,54,fs,{role:'math',color,align:'center',min:18,maxRow:1})
          const caption=(v,cx,cy,width)=>txt('Description',v,cx-width/2,cy-21,width,42,21.3,{min:16,maxRow:1,align:'center',color:muted})
          label(input,x+31,mid,62)
          rule(x+63,mid,base,mid,muted,2);rule(base,maj,base,sub,muted,2)
          const ax=base+(ex-base)*.24,bx=base+(ex-base)*.695,half=(ex+base)/2
          rule(base,maj,half-81,maj,ink,2,true);label(main,half,maj,145,38);caption(c[0],half,maj+53,275)
          rule(half+81,maj,ex,maj,ink,2)
          rule(base,sub,ax-51,sub,a,2.5,true);label(lo,ax,sub,90,36,a);caption(c[1],ax,sub+53,193)
          rule(ax+51,sub,bx-113,sub,a,2.5,true);label(up,bx,sub,213,32,a);caption(c[2],bx,sub+53,220)
          rule(bx+112,sub,ex,sub,a,2.5)
          rule(ex,maj,ex,mid-32,ink,2,true);rule(ex,sub,ex,mid+32,a,2.5,true)
          label('+',ex,mid,48,41);rule(ex+24,mid,x+w-58,mid,ink,2,true);label(output,x+w-24,mid,47)
        }break}
      case 'ledger':{
        const parts=fallbackSplit(s.body)
        if(!parts.length||parts.length>5)throw Error('分项说明需要 1 至 5 行')
        const pitch=bh/parts.length
        parts.forEach((line,j)=>{
          const z=top+pitch*j,split=line.match(/^(.{1,22}?)(?:\s*｜\s*|：)(.+)$/)
          if(j)rule(margin,z,end,z)
          if(split){
            txt('Item',split[1].trim(),flipped?end-span*.29:margin,z+4,span*.29,pitch-8,27,{min:19,color:a,bold:true})
            txt('Evidence',split[2].trim(),flipped?margin:margin+span*.33,z+4,span*.67,pitch-8,24.7,{min:18,lh:1.38})
          }else txt('Point',line,margin,z+4,span,pitch-8,27,{min:19,lh:1.45})
        });break}
      case 'closing':case 'essay':{
        if(textOnly){
          if(s.readouts){
            const titleW=Math.max(span*.2,Math.min(span*.39,Math.max(...s.readouts.map(v=>units(v[0])))*30+33))
            const n=s.readouts.length,extra=tip?82:0,pitch=Math.min((bh-extra)/n,n===2?173:146)
            const origin=centre-(pitch*n+extra)/2
            for(const [j,[k,v]] of s.readouts.entries()){
              const y=origin+j*pitch
              if(j)rule(margin,y,end,y)
              txt('Reading label',k,flipped?end-titleW:margin,y+6,titleW,pitch-12,30,{color:a,min:20,bold:true})
              txt('Reading note',v,flipped?margin:margin+titleW+38,y+6,span-titleW-38,pitch-12,27,{min:20,lh:1.47})
            }
            if(tip)txt('Finding',s.take,margin,origin+n*pitch,span,extra,24,{min:20,color:a})
          }else{
            const wide=span*.89
            drawSide(sidePlan(wide,bh-22,titleSize,tip),flipped?end-wide:margin,centre,wide)
          }
          break
        }
        const feature=hasSide
        const x=feature?mx:margin,w=feature?mainW:(flipped?span*.81:span*.97)
        const size=Math.min(titleSize*.82,s.kind==='closing'?40:units(s.body||'')<62?35:29.3)
        if(feature)drawSide(alloc.p,sx,centre,sideW)
        txt('Body',s.body,flipped&&!feature?end-w:x,top,w,bh,size,{min:20,lh:1.6,role:s.kind==='closing'?'display':'text',valign:'middle'})
        break}
    }
    if(cap)txt('Finding',s.take,margin,tail+23,span,capH-23,24.7,{color:a,min:19.33,lh:1.38,maxRow:2,valign:'top'})
    pageFoot()
  }
  applyType(s,nodes,t,i)
  for(const n of nodes)if(flows(n,s.parts?.[n.partIndex]))n.nativeWrap=true
  markText(s,nodes,t)
  const surface=getSurface(s.surface??t.baseSurface,paper,theme==='mono')
  if(s.titleFocus)styleTitleFocus(s,t,nodes,surface)
  alignFigures(nodes,t)
  if(surface)for(const n of nodes)if(n.type==='chart'){n.clearCanvas=true;if(n.plot)n.plot.clearCanvas=true}
  return {paper,nodes,...(surface?{surface}:{})}
}
export const plans=doc=>{
  const d=normalize(doc), t=colors(d)
  const pages=d.slides.map((s,i)=>{try{return layoutSlide(s,i,t,d.theme)}catch(e){throw Error('第 '+(i+1)+' 页，'+e.message)}})
  return {d,t,pages}
}
export function inspectPage(plan){
  const issues=[]
  const describe=v=>(v.name||v.type)+(v.partIndex==null?'':' (part.'+v.partIndex+(v.partId?' '+v.partId:'')+')')
  const title=plan.nodes.find(v=>v.name==='Title')
  for(const v of plan.nodes)if(title&&v.type==='text'&&v.name!=='Title'&&/\d/.test(v.raw)&&v.fs>=title.fs)
    issues.push('数字字号应小于页标题 '+v.name)
  const boxes=plan.nodes.filter(v=>v.type!=='rule').map(v=>{
    if(!v.zoom)return v
    const {x,y,w,h}=v.marks[1]
    return {...v,x,y,w,h}
  })
  for(const r of plan.nodes.filter(n=>n.zoomGuide)){
    for(const b of boxes)if(b.partIndex!==r.partIndex&&b.partId!==r.zoomGuide&&crosses(r,b))
      issues.push('局部放大引线经过其他内容 '+describe(b)+'，请换位或关闭 guide')
  }
  for(const [i,v] of boxes.entries()){
    if(![v.x,v.y,v.w,v.h].every(Number.isFinite)||v.w<=0||v.h<=0||v.x<-.1||v.x+v.w>W+.1||v.y<-.1||v.y+v.h>H+.1)issues.push('有元素超出画布 '+describe(v))
    for(const z of boxes.slice(0,i)){
      const dx=Math.min(v.x+v.w,z.x+z.w)-Math.max(v.x,z.x),dy=Math.min(v.y+v.h,z.y+z.h)-Math.max(v.y,z.y)
      if(dx>1&&dy>1)issues.push('元素相交 '+describe(v)+' / '+describe(z))
    }
  }
  return issues
}
