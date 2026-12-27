import {seriesLabelColor} from './series-plan.mjs'
import {safeLattice,safeKey,resolveKeys,planLattice} from './lattice.mjs'
import {safeRelations,planRelations} from './relations.mjs'
import {safeLabels,safeLegend,planLegend} from './figure-labels.mjs'
// Content-specific, authored page plans. All coordinates in 1280 x 720 design
// units. Only whitelisted primitives and local media can become drawing nodes.
import {safeSketch,planSketch} from './sketch.mjs'
import {safeEquation,planEquation} from './equations.mjs'
import {difference} from './comparisons.mjs'
import {safeZoom,resolveZooms,drawZoom} from './zoom.mjs'
const fail=msg=>{throw Error(msg)}
const palette=['ink','muted','accent','line','paper','faint','neutral']
function number(v,min,max,label){
  if(!Number.isFinite(v)||v<min||v>max)fail('检查'+label+'的范围 '+min+' 至 '+max)
  return v
}
function safeCrop(crop,media){
  if(!Array.isArray(crop)||crop.length!==4||![...crop].every(Number.isInteger))fail('裁切区域应为原图中的四个整数像素值 [左, 上, 宽, 高]')
  const [x,y,w,h]=crop
  if(x<0||y<0||w<1||h<1||x+w>media.w||y+h>media.h)fail('裁切区域为空或超出原图范围')
  return crop.slice()
}
// A reviewer can locate a detail without marking the projected image.
function safeLocate(loc,media,crop){
  if(!loc||typeof loc!=='object'||Array.isArray(loc)||Object.keys(loc).some(k=>!['rect','cue'].includes(k))||
     typeof loc.cue!=='string'||!loc.cue.trim()||loc.cue.length>180||/[\x00-\x1f]/u.test(loc.cue))
    fail('locate 需要原图中的 rect 和一句读图提示 cue')
  const rect=safeCrop(loc.rect,media),[x,y,w,h]=rect
  const [l,t,cw,ch]=crop||[0,0,media.w,media.h]
  if(x<l||y<t||x+w>l+cw||y+h>t+ch)fail('locate 的观察区域被裁掉了，请调整裁切或核对原图坐标')
  return {rect,cue:loc.cue.trim()}
}
function safeMarks(marks,media,crop){
  const [left,top,width,height]=crop||[0,0,media.w,media.h]
  return Array.from(marks,m=>{
    const {x,y,r,tone='accent'}=m||{}
    if(![x,y,r].every(v=>Number.isFinite(v)&&v>0))fail('圈点的圆心和半径须为正的原图像素值')
    if(x-r<left||y-r<top||x+r>left+width||y+r>top+height)fail('圈点须完整落在图片的可见区域内')
    if(!palette.includes(tone))fail('圈点描边颜色不存在')
    return {x,y,r,tone}
  })
}
export function safeParts(raw,slide,str,safeImage){
  if(!Array.isArray(raw)||raw.length<1||raw.length>120)fail('请为自由排版页提供 1 至 120 个内容元素')
  let panels=0,elements=raw.length,sketches=0
  const parts=raw.map((p,i)=>{
    const k=p?.type
    if(!['title','text','body','image','zoom','line','table','chart','deltas','sketch','equation','lattice','key','relations','legend'].includes(k))fail('未知排版元素 '+(i+1))
    if(p.seriesKey!==undefined){
      if(k!=='text'||!slide.chart?.series?.some(s=>s.name===p.seriesKey))fail('seriesKey 应为本页多系列图上的完整系列名，限 text')
      if(p.tone!=null||p.fill!=null||p.text!=null&&p.text!==p.seriesKey)fail('seriesKey 自动取图中的名称和颜色，不要另设文字、字色或底色')
    }
    if(p.rowPair!==undefined)fail('rowPair 和 rows 应并列放在页上')
    if(p.emphasisColumn!==undefined)fail('emphasisColumn 和 rows 应并列放在页上。表格元素内请用 emphasis')
    if(k!=='image'&&p.labels!=null)fail('labels 只能用于图片元素')
    if(Object.hasOwn(p,'imageSlot'))fail('请用 compose 和 --image 提供 imageSlot 对应的本地图片')
    if(k!=='image'&&(p.media!=null||p.crop!=null||p.marks!=null||p.locate!=null))fail('仅图片元素可指定图源、裁切区域、观察位置和圈点')
    if(!Array.isArray(p.rect)||p.rect.length!==4)fail('位置需要四个坐标值')
    const [x,y,w,h]=p.rect.map(q=>number(q,0,1280,'页面坐标'))
    if(p.advance!==undefined&&k!=='text'&&k!=='body')fail('advance 只用于已实测的英文正文')
    if(p.wrap!==undefined){
      if(!['text','body'].includes(k)||!['auto','fixed'].includes(p.wrap))fail('wrap 只适用于正文，取 auto 或 fixed')
    }
    if(k==='line'?w>1280||y>720||h>720:x+w>1280||y+h>720||w<1||h<1)fail('元素超出版心 '+(i+1))
    const el={type:k,rect:[x,y,w,h]}
    if(p.wrap!==undefined)el.wrap=p.wrap
    if(p.id!=null){
      if(typeof p.id!=='string'||!/^[\p{L}][\p{L}\p{N}_.-]{0,47}$/u.test(p.id))fail('元素 id 应以字母或汉字开头，长度不超过 48')
      el.id=p.id
    }
    if(p.subject!=null){
      if(!['image','sketch','lattice','relations'].includes(k)||typeof p.subject!=='string'||!p.subject.trim()||p.subject.length>64||/[\u0000-\u001f]/.test(p.subject))fail('同一案例的 subject 仅用于图片、手绘、关系图或点阵图，需 1 至 64 个字符')
      el.subject=p.subject.trim()
    }
    if(p.tone&&!palette.includes(p.tone))fail('此强调色不存在')
    if(p.tone)el.tone=p.tone
    if(p.seriesKey!==undefined)el.seriesKey=p.seriesKey
    if(k==='zoom'){
      if(++panels>5)fail('每页最多放置 5 张独立图片和局部图')
      const zoom=safeZoom(p,el,str)
      elements+=2+({line:1,pair:2,none:0})[zoom.guide]
      if(elements>120)fail('自由排版页含标注最多放置 120 个元素')
      return zoom
    }
    if(k==='relations')return {...el,...safeRelations(p)}
    if(k==='legend')return {...el,...safeLegend(p)}
    if(k==='lattice')return {...el,...safeLattice(p)}
    if(k==='key')return {...el,...safeKey(p)}
    if(k==='equation'){
      try{return {...el,...safeEquation(p)}}
      catch(error){fail('part.'+i+(el.id?' '+el.id:'')+'，'+error.message)}
    }
    if(k==='sketch'){
      if(++sketches>3)fail('每页最多放置三张手绘示意')
      return {...el,...safeSketch(p,str)}
    }
    if(k==='line'){
      el.arrow=!!p.arrow
      el.size=number(p.size??1.4,.6,7,'线宽')
      return el
    }
    if(k==='chart'){
      if(!slide.chart)fail('图表缺少数据，请提供 chart')
      if(w<330||h<212)fail('图表过小，请为轴和数字留出空间')
      return el
    }
    if(k==='table'){
      if(!slide.rows)fail('表格没有数据')
      if(p.fit!=null){
        if(!['compact','fill'].includes(p.fit))fail('表格宽度请选择 compact 或 fill')
        el.fit=p.fit
      }
      if(p.align!=null){
        if(!['left','center','right'].includes(p.align))fail('表格对齐方式须为 left、center 或 right')
        el.align=p.align
      }
      if(p.size!=null)el.size=number(p.size,16,36,'表格正文字号')
      if(p.headSize!=null)el.headSize=number(p.headSize,16,38,'表头字号')
      if(p.rowHeight!=null)el.rowHeight=number(p.rowHeight,32,120,'表格行高')
      if(p.emphasis!=null){if(!Number.isInteger(p.emphasis))fail('重点列需要整数');el.emphasis=number(p.emphasis,0,slide.rows[0].length-1,'重点列')}
      if(slide.emphasisColumn!=null&&p.emphasis!=null&&p.emphasis!==slide.emphasisColumn)
        fail('页面和表格指定了不同的重点列，请统一或只保留一处')
      if(p.row!=null&&slide.rowPair)fail('rowPair 和单行强调只能选一种')
      if(p.row!=null){if(!Number.isInteger(p.row))fail('重点行需要整数');el.row=number(p.row,1,slide.rows.length-1,'重点行')}
      return el
    }
    if(k==='deltas'){
      if(!slide.rows||slide.rows[0].length<3)fail('差值条需要同一表格里两列可比数字')
      el.from=number(p.from??1,0,slide.rows[0].length-1,'对照列')
      el.to=number(p.to??2,0,slide.rows[0].length-1,'结果列')
      if(el.from===el.to)fail('结果和对照不能选同一列')
      el.caption=str(p.caption||'差值',44)
      if(p.lowerBetter)el.lowerBetter=true
      el.digits=number(p.digits??1,0,4,'差值小数位')
      if(![el.from,el.to,el.digits].every(Number.isInteger))fail('列号和小数位须为整数')
      return el
    }
    if(k==='image'){
      if(Object.hasOwn(p,'media')){
        if(++panels>5)fail('每页最多放置 5 张独立图片')
        el.media=safeImage(p.media)
      }else if(!slide.image)fail('图片元素未指定图源，且本页没有主图')
      if(el.media||p.alt!=null){
        if(typeof p.alt!=='string'||!(el.alt=str(p.alt,3200)))fail('请为每张独立图片提供非空替代文字 alt')
      }
      if(p.crop!=null)el.crop=safeCrop(p.crop,el.media||slide.image)
      if(p.labels!=null){
        el.labels=safeLabels(p.labels,el.media||slide.image,el.crop)
        elements+=2*el.labels.length
        if(elements>120)fail('自由排版页含引线和标签最多放置 120 个元素')
      }
      if(p.locate!==undefined)el.locate=safeLocate(p.locate,el.media||slide.image,el.crop)
      if(p.marks!=null){
        if(!Array.isArray(p.marks))fail('请用 marks 数组指定图片圈点')
        elements+=p.marks.length
        if(elements>120)fail('自由排版页含圈点最多放置 120 个元素')
        if(p.marks.length)el.marks=safeMarks(p.marks,el.media||slide.image,el.crop)
      }
      return el
    }
    if(k==='text'){el.text=str(p.seriesKey??p.text,1400);if(!el.text)fail('请填写文字或删除空元素')}
    el.size=number(p.size??(k==='title'?48:25),14,128,'字号')
    el.min=number(p.min??Math.max(14,el.size-4),13,el.size,'最小字号')
    el.lh=number(p.lh??1.26,1.05,1.85,'行间距')
    el.role=p.role||(k==='title'?'title':'text')
    if(!['title','text','number','math','display','mono','book','classic','humanist','subhead','xingkai','kai'].includes(el.role))fail('文字角色错误')
    if(['xingkai','kai'].includes(el.role)&&k!=='title')fail('书写体仅用于短标题')
    el.strong=p.strong??(k==='title'&&!['xingkai','kai'].includes(el.role))
    if(typeof el.strong!=='boolean')fail('请用布尔值指定字重')
    el.align=p.align||'left'
    if(!['left','center','right'].includes(el.align))fail('未知对齐方式')
    if(p.advance!==undefined){
      const copy=k==='text'?el.text:slide.body
      if(!copy||!/[a-zA-Z]{3}/.test(copy)||/[\u3000-\u9fff\uff00-\uffef]/u.test(copy)||p.fill||el.role!=='text')fail('advance 仅用于实测过的无底色西文正文')
      el.advance=number(p.advance,.84,1.12,'实测字宽比')
    }
    if(p.maxLines!=null){
      if(!Number.isInteger(p.maxLines)||p.maxLines<1||p.maxLines>18)fail('文字需要 1 至 18 行的上限')
      el.maxLines=p.maxLines
    }
    if(p.valign!=null){
      if(!['top','middle','bottom'].includes(p.valign))fail('请选择上、中或下对齐')
      if(p.fill&&p.valign!=='middle')fail('有底色的文字请保持垂直居中')
      el.valign=p.valign
    }
    if(p.fill){
      if(!palette.includes(p.fill))fail('未知底色')
      el.fill=p.fill
    }
    return el
  })
  for(const [k,present] of [['title',true],['body',!!slide.body],['table',!!slide.rows],['chart',!!slide.chart],['image',!!slide.image]]){
    if(k==='body'&&!present&&parts.filter(v=>v.type==='body').length===1)continue
    if(parts.filter(v=>v.type===k&&!v.media).length!==(present?1:0))fail('请核对排版元素的对应关系 '+k)
  }
  const names=parts.filter(p=>p.id).map(p=>p.id)
  if(new Set(names).size!==names.length)fail('同页元素 id 不可重复')
  resolveZooms(parts,slide,safeCrop)
  const bars=parts.find(v=>v.type==='deltas')
  if(bars){
    if(parts.filter(p=>p.type==='deltas').length>1)fail('每张表只能绑定一组差值条')
    const tab=parts.find(v=>v.type==='table')
    if(!tab||tab.rect[1]!==bars.rect[1]||tab.rect[3]!==bars.rect[3])fail('差值条的起点和高度必须与数据表相同')
  }
  resolveKeys(parts)
  for(const p of parts.filter(p=>p.type==='legend')){
    if(!parts.some(v=>v.id===p.of&&v.type==='image'))fail('图例的 of 应指向同页原图 id')
  }
  if(parts.filter(p=>p.type==='relations').length>4)fail('同页最多 4 幅关系图')
  return parts
}
export function arrange(s,t,{txt,picture,table,plot,rule,nodes}){
  for(const [index,p] of s.parts.entries()){
    const first=nodes.length
    try{
    const [x,y,w,h]=p.rect,k=p.type
    const color=p.seriesKey?seriesLabelColor(s.chart,t,p.seriesKey):t[p.tone]||t.ink
    if(k==='relations'){nodes.push(planRelations(p,t,index));continue}
    if(k==='legend'){nodes.push(planLegend(p,t,index));continue}
    if(k==='lattice'||k==='key'){nodes.push(planLattice(p,t,s.parts,index));continue}
    if(k==='equation'){nodes.push(planEquation(p,color,index));continue}
    if(k==='sketch'){nodes.push(planSketch(p,t,nodes.filter(v=>v.type==='sketch').length+1));continue}
    if(k==='image'){picture(x,y,w,h,p);continue}
    if(k==='zoom'){drawZoom(p,s,t,{picture,nodes,rule});continue}
    if(k==='line'){rule(x,y,w,h,t[p.tone]||t.line,p.size,p.arrow);continue}
    if(k==='chart'){plot(x,y,w,h,true);continue}
    if(k==='table'){
      table(x,y,w,h,p)
      Object.assign(nodes.at(-1),{emphasis:p.emphasis??s.emphasisColumn,emphasisRow:p.row??s.emphasisRow})
      continue
    }
    if(k==='deltas'){
      const tab=nodes.find(n=>n.type==='table')
      if(!tab||w<220)fail('请先放置数据表并为差值条留足宽度')
      const parse=v=>{
        const a=String(v).trim().replace(/−/g,'-').match(/^([+-]?\s*(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?)\s*(%|％)?$/u)
        if(!a)fail('差值条只适合可比较的数值')
        return [a[1].replace(/[,\s]/g,''),!!a[2]]
      }
      let percent
      const readings=s.rows.slice(1).map(row=>{
        const [l,u]=parse(row[p.from]),[r,v]=parse(row[p.to])
        if(u!==v||percent!=null&&u!==percent)fail('同一组差值条里的单位不一致')
        percent=u
        if(u&&!p.caption.includes('百分点')&&!/\b(?:pp|percentage points?)\b/i.test(p.caption))fail('百分数的差值请在表头注明百分点')
        if(![l,r].every(a=>Math.abs(Number(a))<=1e12))fail('数值超出可绘范围')
        return difference(l,r,p.digits)
      })
      const values=readings.map(v=>v.value)
      const max=Math.max(.001,...values),min=Math.min(-.001,...values),valueW=Math.min(122,w*.32)
      const pad=Math.max(16,Math.min(56,64-(x-tab.x-tab.w)))
      const width=w-valueW-pad-20,factor=width/(max-min),zero=x+pad-min*factor
      const pitch=tab.rowH
      txt('Difference heading',p.caption,x,tab.y,w,pitch,23.3,{min:17,bold:true,fill:t.faint,align:'center',maxRow:1})
      rule(zero,tab.y+pitch+12,zero,tab.y+pitch*s.rows.length-12,t.muted,1.25)
      values.forEach((delta,i)=>{
        const start=tab.y+(i+1)*pitch,reach=Math.abs(delta)*factor,shade=(p.lowerBetter?delta<0:delta>0)?t.accent:t.muted
        if(reach>.01)nodes.push({type:'bar',name:'Difference '+(i+1),x:zero+(delta<0?-reach:0),y:start+pitch*.5-9,w:reach,h:18,color:shade})
        const word=(delta>0?'+':delta<0?'−':'')+readings[i].text
        txt('Difference',word,x+w-valueW,start,valueW-15,pitch,29.3,{min:19,role:'mono',align:'right',color:shade,bold:true,maxRow:1})
        rule(x,start+pitch,x+w,start+pitch,t.line,1.05)
      })
      continue
    }
    const raw=k==='title'?s.title:k==='body'?s.body:p.text
    if(!raw)continue
    txt(k==='title'?'Title':k==='body'?'Subtitle':'Annotation',raw,x,y,w,h,p.size,{role:p.role,min:p.min,align:p.align,
      color,bold:p.strong,lh:p.lh,fill:t[p.fill],measure:p.fill ? .91 : 1/(p.advance??1),valign:p.valign,maxRow:p.maxLines??Math.max(1,raw.split('\n').length)})
    }catch(error){
      throw Error('part.'+index+(p.id?' '+p.id:'')+'，'+error.message)
    }finally{
      for(const v of nodes.slice(first)){
        v.partIndex=index
        if(p.id)v.partId=p.id
      }
    }
  }
}
