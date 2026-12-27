// Compare pages as a sequence. The findings are prompts for inspection.
// They do not grade the author, apply a palette or demand decorative bookends.
import {colorAt} from './surface.mjs'
import {contrast} from './colors.mjs'
import {reviewColumns} from './balance.mjs'
import {reviewReadingDistance} from './reading-distance.mjs'
import {units} from './model.mjs'
const isLabel=n=>n.type==='text'&&!['Source','Page number','Title'].includes(n.name)
const head=p=>p?.nodes.find(n=>n.name==='Title')
const pressure=n=>n.type==='table'||n.type==='interval'||n.type==='chart'
// Check explicit emphasis, not the font runs added for lining figures.
// A uniform heading can span several runs, including unmarked punctuation.
function partialTitle(slide,title){
  if(slide.titleFocus||!slide.emphasis?.some(m=>m.target==='title'))return false
  const words=title?.runs?.flat().filter(r=>/[\p{L}\p{N}]/u.test(r.text))||[]
  return new Set(words.map(r=>r.role)).size>1
}
// A larger heading can still introduce the same reading task as a body page.
// Look for a lead over independent, individually captioned panels, using the
// actual fitted pictures. A single figure and its magnification count as one.
function panelReading(plan,title,previous,labels){
  if(!previous||title.y>105||title.w<880||Math.abs(previous.y-title.y)>50||Math.abs(previous.x-title.x)>72)return false
  const mid=n=>n.x+n.w/2
  const captions=labels.filter(n=>n.lines?.length===1&&/\p{L}/u.test(n.raw))
  const panels=plan.nodes.filter(p=>p.type==='picture'&&!p.zoom&&p.w>=208&&p.h>=90&&
    captions.some(c=>c.w<=p.w*1.35&&Math.abs(mid(c)-mid(p))<p.w*.26&&
      (Math.abs(c.y+c.h-p.y)<=96||Math.abs(c.y-p.y-p.h)<=80)))
  return panels.some(a=>panels.some(b=>a.x+a.w<=b.x&&Math.max(a.w,b.w)<=1.35*Math.min(a.w,b.w)&&
    Math.min(a.y+a.h,b.y+b.h)-Math.max(a.y,b.y)>=.6*Math.min(a.h,b.h)&&
    labels.some(n=>n.y>=title.y+title.h-5&&n.y+n.h<=Math.min(a.y,b.y)+5&&n.w>760&&
      n.x<=mid(a)&&n.x+n.w>=mid(b)&&/\p{L}/u.test(n.raw))))
}
function contrastOnPage(item,surface){
  if(item.fill||item.type!=='text')return false
  const colors=new Set([item.color,...(item.runs?.flat().map(r=>r.color)||[])].filter(s=>/^[a-f\d]{6}$/i.test(s)))
  const limit=item.fs>=24||item.fs>=19&&item.bold?3:4.5
  const horizontal=['left','right'].includes(surface.edge),start=horizontal?item.x/1280:item.y/720,end=start+(horizontal?item.w/1280:item.h/720)
  for(const t of [start,(start+end)/2,end]){
    const paper=colorAt(surface,t,t)
    for(const ink of colors)if(contrast(ink,paper)<limit)return true
  }
  return false
}
export function reviewTurns(d,pages,closing){
  const items=[],seen=new Map()
  const end=(closing?.page??d.slides.length)-1
  for(const [i,plan] of pages.entries()){
    if(!plan)continue
    const report=(code,where,evidence,impact,fix,priority='P3')=>items.push({page:i+1,priority,code,where,evidence,impact,fix,track:'art',source:'翻页复读'})
    const title=head(plan),labels=plan.nodes.filter(isLabel)
    const slide=d.slides[i]
    const finish=i>0&&i===end&&(!closing||closing.kind==='return')
    if(i>0&&i<end&&!['cover','closing'].includes(slide.kind)&&partialTitle(slide,title)){
      report('body-title-emphasis','内页标题','标题中特别标出了一部分文字或数字。','读者可能先看局部，漏掉比较条件或结论。','试读一次统一字色和字重的标题。重点读数可以在图中标出。若强调用于追踪同一对象，可保留。')
    }
    if(plan.surface&&plan.nodes.some(n=>contrastOnPage(n,plan.surface))){
      report('surface-contrast','深浅交界','有文字框靠近低对比的底色。','文字换行或字号变化时可能变得难读。','查看实机图，移动深浅分界、留出纸色或调整前景色。','P2')
    }
    if(title&&labels.some(n=>n.fs>=title.fs*.86&&n.fs<title.fs&&n.fs>=30&&/^[\s±−+≈×<=>~$€¥£百分之约]*\d/u.test(n.raw)&&!/\b\d+-[A-Za-z]/u.test(n.raw)&&units(n.raw)<16)){
      report('numeric-weight','读数与标题','独立读数接近标题字号。','读者可能先看到孤立的数字，错过比较对象。','缩到四分之一大小看。先试用字重或局部颜色说明主次。')
    }
    const tab=plan.nodes.find(v=>v.type==='table')
    if(tab&&tab.w>715){
      const widths=tab.widths.map((w,j)=>w-Math.max(...tab.rows.map((r,k)=>
        Math.max(...r[j].split('\n').map(units))*(k?tab.fs:tab.headSize??tab.fs))))
      if(tab.rows.length<6&&widths.filter(v=>v>Math.max(165,tab.fs*6.5)).length>1)
        report('table-span','表格列距','短表的多列留有约 '+Math.round(Math.max(...widths))+' 个设计像素的剩余列宽。','对照时视线可能跳得太远。','并排试 compact 和原宽表格。把单位提到表头，观察能否放大表字或贴近证据。')
      if((tab.headSize??tab.fs)<18&&tab.h>180)
        report('table-small','表头字号','大面积表格的表头不足 13.5 磅。','远处听众可能认不出量纲。','缩短列名，按内容调字号和列宽，避免一味缩字。')
    }
    const parts=d.slides[i].parts||[]
    reviewColumns(d.slides[i],plan.nodes,report)
    reviewReadingDistance(plan.nodes,report)
    for(const map of parts.filter(p=>p.type==='lattice')){
      const changed=[],scopes=['grid:'+JSON.stringify(map.grid)]
      if(map.subject)scopes.push('subject:'+map.subject)
      for(const style of Object.values(map.keys)){
        const mark=style.color+' '+style.shape
        for(const scope of scopes){
          const k=scope+'\u0000'+style.label.trim().toLowerCase(),a=seen.get(k)
          if(a&&a.mark!==mark&&!changed.some(e=>e.label===style.label))changed.push({page:a.page,label:style.label})
          seen.set(k,{page:i+1,mark})
        }
      }
      if(changed.length)report('legend-shift','同一对象的图例','“'+changed[0].label+'”相对第 '+changed[0].page+' 页更换了颜色或形状。','听众可能把类别变化误读成实验或状态变化。','核对主图和图例，尽量沿用对象的颜色与形状。有意改变含义时，在图旁交代。','P2')
    }
    const busy=parts.some(p=>{
      if(p.type!=='sketch')return false
      const links=p.items.filter(v=>v.kind==='link'||v.kind==='arrow')
      return links.length>=4&&!p.items.some(v=>v.focus||v.tone==='accent')
    })
    if(busy)report('route-focus','手绘流程','多个箭头或分支使用同样的标记。','听众可能沿错分支。','试给关键判断一道复笔框，或只在结果上加浅底。平行且等权的路线可以保留。')
    if(finish){
      const blocks=labels.filter(n=>n.lines?.length>1&&n.w>230&&!n.fill&&
        !['number','math','mono'].includes(n.role)&&units(n.raw)>=12)
      const lines=blocks.reduce((sum,n)=>sum+n.lines.length,0)
      if(i>=2&&title&&panelReading(plan,title,head(pages[i-1]),labels))
        report('closing-panels','收尾的读图顺序','收尾沿用前页的顶部题头，通栏说明下有多幅各带标签的并排图。','听众可能还在逐图比较，没听出整场的回答。','连看前一页与收尾。试让一句回答和最能说明它的证据成为主体。若需要观众现场对读，保留并排图。')
      else if(lines>=9&&blocks.length>=3||lines>=12&&blocks.length)
        report('closing-weight','收尾还在展开','收尾页有 '+blocks.length+' 段较长说明，共 '+lines+' 行。','听众可能需要一边读操作步骤，一边判断最后的结论。','先留开场问题的答案和一项能证实它的结果。把复现细节放入讲稿或附录。操作清单本身就是任务时可保留。')
    }
    if(end>=3&&(i===0||finish)&&title){
      const opening=i===0,other=pages[opening?1:i-1],b=head(other)
      const same=b&&Math.abs(b.fs-title.fs)<=3&&Math.abs(b.x-title.x)<40&&Math.abs(b.y-title.y)<32
      const heavy=plan.nodes.some(pressure)||labels.reduce((a,n)=>a+units(n.raw),0)>102
      if(same&&heavy){
        if(opening)report('opening-weight','开场','首张和下一张的标题位置、字号相近，首张已有较密的正文或表格。','第一眼可能找不到这场演讲的题目。','先试用题目、问题与关键对象开场。若第一屏数据能直接提出问题，可以保留。')
        else if(!items.some(x=>x.page===i+1&&['closing-weight','closing-panels'].includes(x.code)))report('closing-weight','结尾','收尾和前页的标题位置和字号相近，收尾仍有较多并列信息。','听众可能还在等待结论。','试留一句回答和一项证据，或明确当前图表支持的决策。用间距、主次和重复出现的对象来收束。')
      }
    }
  }
  return items
}
