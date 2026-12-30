import {tableCellStyle} from './colors.mjs'
import {verifyLattices} from './lattice.mjs'
import {verifyRelations} from './relations.mjs'
import {verifyGuides} from './figure-labels.mjs'
import {checkBackground} from './surface.mjs'
/* Verify the XML actually serialized by ppt-breeze. The supported subset is the
   generated package, not arbitrary third-party PowerPoint documents. */
import {interfaceText} from './voices.mjs'
import {verifySketches} from './sketch-office.mjs'
import {equationShape} from './equation-office.mjs'
import * as intervals from './interval.mjs'
import {verifyBarColors} from './groups.mjs'
import {verifySeries,verifySeriesSheet} from './series-check.mjs'
import {valueAxis,valueFormat} from './series.mjs'
import {plans,inspectPage,sourceRect} from './layout.mjs'
import {safeLink,numericColumn} from './model.mjs'
import {tableFont,figureParts} from './type.mjs'
function check(test,msg){if(!test)throw Error(msg)}

// Node 18 and browsers share this small reader. Accept only the simple XML
// emitted by the writer, with no DTD, dynamic entities, or external resources.
function parsePart(xml,path){
  const err='包内 XML 格式不正确 '+path
  const entities={amp:'&',lt:'<',gt:'>',quot:'"',apos:"'"}
  const decode=s=>s.replace(/&(amp|lt|gt|quot|apos|#[0-9]{1,8}|#x[\da-fA-F]{1,8});|&/g,(_,key)=>{
    check(key,err)
    if(key[0]!=='#')return entities[key]
    const n=key[1]==='x'?parseInt(key.slice(2),16):Number(key.slice(1))
    check(n>0&&n<=0x10ffff&&!(n>=0xd800&&n<=0xdfff),err)
    return String.fromCodePoint(n)
  })
  const root={children:[]},stack=[root]
  const token=/<\?xml\s[^?]*\?>|<\/([\w:.-]+)\s*>|<([\w:.-]+)|([^<]+)/y
  const attr=/\s+([\w:.-]+)\s*=\s*(?:"([^"<]*)"|'([^'<]*)')/y
  const close=/\s*(\/?)>/y
  let count=0
  while(token.lastIndex<xml.length){
    const m=token.exec(xml),parent=stack.at(-1)
    check(m,err)
    if(m[1]){
      check(stack.length>1&&stack.pop().tag===m[1],err)
    }else if(m[2]){
      check(++count<=120000&&stack.length<=96,err)
      const node={tag:m[2],a:Object.create(null),text:'',children:[]}
      parent.children.push(node)
      attr.lastIndex=token.lastIndex
      let match
      while((match=attr.exec(xml))){
        check(node.a[match[1]]===undefined,err)
        node.a[match[1]]=decode(match[2]??match[3])
        token.lastIndex=attr.lastIndex
      }
      close.lastIndex=token.lastIndex
      const end=close.exec(xml)
      check(end,err)
      token.lastIndex=close.lastIndex
      if(!end[1])stack.push(node)
    }else if(m[3]){
      if(parent===root)check(!m[3].trim(),err)
      else parent.text+=decode(m[3])
    }else check(parent===root&&!root.children.length,err)
  }
  check(stack.length===1&&root.children.length===1,err)
  return root.children[0]
}
const children=(node,tag)=>node?.children.filter(c=>c.tag===tag)||[]
const child=(node,tag)=>node?.children.find(c=>c.tag===tag)
function descendants(node,tag){
  const result=[]
  function walk(n){
    if(!n)return
    if(n.tag===tag)result.push(n)
    else for(const c of n.children)walk(c)
  }
  walk(node)
  return result
}
const textOf=(node,tag='a:t')=>descendants(node,tag).map(n=>n.text).join('')
const compact=s=>s.replace(/\s/g,'')
const numberIs=(value,expected)=>!!value?.trim()&&Number(value)===expected
async function readPart(zip,path){
  const part=zip.file(path)
  check(part,'包内文件缺失 '+path)
  return parsePart(await part.async('string'),path)
}

// Follow the relationship that the slide or chart actually uses. Sorting
// filenames would silently validate the wrong data if links were swapped.
function related(rels,id,type,folder,msg){
  const refs=children(rels,'Relationship').filter(r=>r.a.Id===id)
  const a=refs[0]?.a
  check(id&&refs.length===1&&a.Type?.endsWith('/'+type)&&a.Target&&!a.TargetMode,msg+'关联文件缺失或不正确')
  const target=a.Target.replace(/^\/ppt\/|^\.\.\//,'')
  check(target.startsWith(folder+'/')&&!/[\\:?#]/.test(target)&&target.split('/').length===2,msg+'关联文件路径不正确')
  return 'ppt/'+target
}
function verifyRules(tree,plan,msg){
  const rules=children(tree,'p:sp').filter(s=>child(child(s,'p:spPr'),'a:prstGeom')?.a.prst==='line')
  const expected=plan.nodes.filter(n=>n.type==='rule')
  check(rules.length===expected.length,msg+'连线数量不一致')
  for(const [i,shape] of rules.entries()){
    const p=child(shape,'p:spPr')
    const n=expected[i],label=msg+'连线 '+(n.partId||i+1)
    const tr=child(p,'a:xfrm'),o=child(tr,'a:off')?.a,b=child(tr,'a:ext')?.a
    check(o&&b&&Number(tr.a.rot||0)===0,label+' 缺失或旋转')
    const [x,y,w,h]=[o.x,o.y,b.cx,b.cy].map(Number)
    const fx=['1','true'].includes(tr.a.flipH),fy=['1','true'].includes(tr.a.flipV)
    const start=[x+(fx?w:0),y+(fy?h:0)],end=[x+(fx?0:w),y+(fy?0:h)]
    const at=(point,m,k)=>Math.abs(point[0]-m*9525)<=2&&Math.abs(point[1]-k*9525)<=2
    const forward=at(start,n.x,n.y)&&at(end,n.x2,n.y2)
    const reverse=at(start,n.x2,n.y2)&&at(end,n.x,n.y)
    check(forward||reverse,label+' 两端坐标与原稿不符')
    const ln=child(p,'a:ln'),first=child(ln,'a:headEnd')?.a.type,last=child(ln,'a:tailEnd')?.a.type
    const none=k=>!k||k==='none'
    check(n.arrow?((forward&&none(first)&&last==='triangle')||(reverse&&first==='triangle'&&none(last))):none(first)&&none(last),label+' 箭头方向不符')
    check(child(child(ln,'a:solidFill'),'a:srgbClr')?.a.val?.toUpperCase()===n.color.toUpperCase(),label+' 着色不符')
    if(n.zoomGuide){
      const nv=child(child(shape,'p:nvSpPr'),'p:cNvPr'),ink=child(child(ln,'a:solidFill'),'a:srgbClr')
      check(nv&&!nv.a.hidden&&ln.a.w===String(Math.round(n.thickness*.75*12700))&&
        !child(ln,'a:noFill')&&!ink.children.length&&child(ln,'a:prstDash')?.a.val==='solid',label+' 放大引线隐藏、透明或线型不符')
    }
  }
}
function shapeBounds(obj,width,height,msg){
  const name=descendants(obj,'p:cNvPr')[0]?.a.name||obj.tag
  const group=obj.tag==='p:grpSp'
  const pr=child(obj,group?'p:grpSpPr':'p:spPr')
  const tr=child(obj,'p:xfrm')||child(pr,'a:xfrm')
  const off=child(tr,'a:off')?.a,ext=child(tr,'a:ext')?.a
  const coords=[off?.x,off?.y,ext?.cx,ext?.cy]
  check(coords.every(v=>/^\d+$/.test(v)&&Number.isSafeInteger(+v)),msg+'元素位置或尺寸不正确 '+name)
  const [x,y,w,h]=coords.map(Number)
  const rule=child(pr,'a:prstGeom')?.a.prst==='line'
  check((rule?w+h>0:w>0&&h>0)&&x+w<=width&&y+h<=height,msg+'元素越界 '+name)
  if(group){
    const co=child(tr,'a:chOff')?.a,ce=child(tr,'a:chExt')?.a
    check(co&&ce&&off.x===co.x&&off.y===co.y&&ext.cx===ce.cx&&ext.cy===ce.cy,msg+'分组坐标不一致')
  }
  return {name,group,rule,x,y,w,h}
}
// A reference band, grid, markers and text intentionally share plot area.
// Check geometry separately from collisions and from exact XML comparison.
function verifyFallbackBounds(tree,width,height,msg,parent){
  for(const obj of tree.children){
    if(['p:nvGrpSpPr','p:grpSpPr'].includes(obj.tag))continue
    if(obj.tag==='mc:AlternateContent'){
      for(const branch of obj.children)verifyFallbackBounds(branch,width,height,msg,parent)
      continue
    }
    // Roundoff may carry the last child one EMU beyond a flush group.
    // The group and the native frame still have to fit the slide exactly.
    const tolerance=parent?1:0
    const b=shapeBounds(obj,width+tolerance,height+tolerance,msg)
    if(parent)check(b.x>=parent.x&&b.y>=parent.y&&b.x+b.w<=parent.x+parent.w+1&&
      b.y+b.h<=parent.y+parent.h+1,msg+'分组内元素超出范围 '+b.name)
    if(b.group)verifyFallbackBounds(obj,width,height,msg,b)
  }
}
function verifyBounds(tree,width,height,msg,marks=new Set(),sketches=new Set(),plan){
  const boxes=[]
  const pictures=plan?.nodes.filter(n=>n.type==='picture')||[]
  let picIndex=0
  for(const obj of tree.children){
    if(['p:nvGrpSpPr','p:grpSpPr'].includes(obj.tag))continue
    const {name,group,rule,x,y,w,h}=shapeBounds(obj,width,height,msg)
    if(group){
      // Overlapping pen strokes are intentional only for an exact, verified group.
      if(!sketches.has(name))verifyBounds(obj,width,height,msg)
      for(const n of children(obj,'p:sp')){
        const p=child(child(n,'p:spPr'),'a:xfrm'),a=child(p,'a:off')?.a,b=child(p,'a:ext')?.a
        check(a&&b&&+a.x>=x&&+a.y>=y&&+a.x+(+b.cx)<=x+w&&+a.y+(+b.cy)<=y+h,msg+'分组内元素超出范围')
      }
    }
    // Only marks already matched to their owning image in verifyPictures()
    // are exempt. A shape name alone cannot bypass collision checks.
    if(!rule&&!marks.has(obj)){
      const pic=obj.tag==='p:pic'?pictures[picIndex++]:null
      boxes.push({name,x:x/9525,y:y/9525,w:w/9525,h:h/9525,...(pic?{partId:pic.partId,partIndex:pic.partIndex,zoom:pic.zoom,marks:pic.marks}:{})})
    }
  }
  if(plan)boxes.push(...plan.nodes.filter(n=>n.zoomGuide))
  const issues=inspectPage({nodes:boxes})
  check(!issues.length,msg+'导出后'+issues[0])
}
async function verifyNotes(z,rels,s,i,msg,t){
  const locale=interfaceText(t)
  const refs=children(rels,'Relationship').filter(r=>r.a.Type?.endsWith('/notesSlide'))
  check(refs.length===1,msg+'讲稿关系丢失或重复')
  const path=related(rels,refs[0].a.Id,'notesSlide','notesSlides',msg)
  check(path==='ppt/notesSlides/notesSlide'+(i+1)+'.xml',msg+'讲稿页顺序不一致')
  const nt=await readPart(z,path)
  const body=descendants(nt,'p:sp').filter(v=>descendants(v,'p:ph').some(n=>n.a.type==='body'))
  check(body.length===1,msg+'备注页缺少唯一的讲稿文本框')
  const paragraphs=children(child(body[0],'p:txBody'),'a:p').map(p=>textOf(p))
  const lines=(s.notes||'').split('\n').filter(Boolean)
  const src=[s.cite,safeLink(s.link)].filter(Boolean)
  const expected=[...(lines.length?[locale.notes,...lines]:[]),...(lines.length&&src.length?['','']:[]),...(src.length?[locale.source,...src]:[])]
  if(!expected.length)expected.push('')
  check(paragraphs.length===expected.length&&expected.every((v,n)=>paragraphs[n]===v),msg+'讲稿或来源与当前稿件不一致')
}
function verifyFrame(obj,v,label){
  const pr=child(obj,'p:spPr'),tr=child(pr,'a:xfrm')
  const off=child(tr,'a:off')?.a,ext=child(tr,'a:ext')?.a
  const coords=[off?.x,off?.y,ext?.cx,ext?.cy]
  check(children(obj,'p:spPr').length===1&&children(pr,'a:xfrm').length===1&&
    !Object.keys(tr.a).length&&children(tr,'a:off').length===1&&children(tr,'a:ext').length===1&&
    [v.x,v.y,v.w,v.h].every((n,j)=>coords[j]===String(Math.round(n/96*914400))),label+'位置或尺寸不一致')
  return pr
}
function verifyMark(shape,mark,label){
  const nv=child(child(shape,'p:nvSpPr'),'p:cNvPr')
  check(shape?.tag==='p:sp'&&nv?.a.name===mark.name&&!nv.a.hidden,label+'缺失、隐藏或层级不正确')
  const pr=verifyFrame(shape,mark,label)
  const frame=mark.shape==='rect'
  check(child(pr,'a:prstGeom')?.a.prst===(frame?'rect':'ellipse')&&child(pr,'a:noFill')&&
    !pr.children.some(c=>['a:solidFill','a:gradFill','a:blipFill','a:pattFill','a:grpFill'].includes(c.tag)),label+(frame?'须为空心矩形':'须为空心圆'))
  const line=child(pr,'a:ln'),ink=child(child(line,'a:solidFill'),'a:srgbClr')
  check(line?.a.w===String(Math.round(mark.stroke*.75*12700))&&ink?.a.val===mark.color&&!ink.children.length&&
    !child(line,'a:noFill')&&child(line,'a:prstDash')?.a.val==='solid',label+'描边不一致')
  if(frame)return
  const glow=child(child(pr,'a:effectLst'),'a:glow'),halo=child(glow,'a:srgbClr')
  check(glow?.a.rad===String(Math.round(mark.glow*9525))&&halo?.a.val===mark.halo&&
    child(halo,'a:alpha')?.a.val==='100000',label+'边缘对比色不一致')
}
async function verifyPictures(z,rels,tree,plan,msg){
  const pics=children(tree,'p:pic')
  const intended=plan.nodes.filter(v=>v.type==='picture')
  const marks=new Set(),overlays=[]
  check(pics.length===intended.length&&descendants(tree,'p:pic').length===pics.length,msg+'图片数量不一致')
  for(const [i,v] of intended.entries()){
    const pic=pics[i],label=msg+'第 '+(i+1)+' 幅插图'
    const picturePr=verifyFrame(pic,v,label)
    const meta=child(child(pic,'p:nvPicPr'),'p:cNvPr')
    check(meta&&!meta.a.hidden&&children(picturePr,'a:prstGeom').length===1&&
      child(picturePr,'a:prstGeom').a.prst==='rect'&&!child(picturePr,'a:custGeom'),label+'隐藏或轮廓不正确')
    const index=tree.children.indexOf(pic)
    for(const [j,mark] of (v.marks||[]).entries()){
      const shape=tree.children[index+1+j]
      verifyMark(shape,mark,label+'第 '+(j+1)+(mark.shape==='rect'?' 个放大框':' 个圈点'))
      marks.add(shape)
    }
    if(v.guideGroup){
      const g=tree.children[index+1+(v.marks?.length||0)]
      check(g?.tag==='p:grpSp'&&descendants(g,'p:cNvPr')[0]?.a.name===v.guideGroup.name,label+'引线标注没有跟随对应图片')
      overlays.push(g)
    }
    check(child(child(pic,'p:nvPicPr'),'p:cNvPr')?.a.descr===v.alt,label+'替代文字不一致')
    const fill=child(pic,'p:blipFill'),blip=child(fill,'a:blip')
    check(children(pic,'p:blipFill').length===1&&children(fill,'a:blip').length===1&&
      !blip.a['r:link']&&!blip.children.length,label+'图源不正确')
    const rects=children(fill,'a:srcRect')
    check(rects.length===(v.crop?1:0)&&descendants(pic,'a:srcRect').length===rects.length,label+'裁切区域缺失或多余')
    if(v.crop){
      const a=rects[0].a
      check(Object.keys(a).length===4&&Object.entries(sourceRect(v)).every(([k,n])=>a[k]===String(n)),label+'裁切范围不一致')
    }
    const stretch=child(fill,'a:stretch'),frame=child(stretch,'a:fillRect')
    check(children(fill,'a:stretch').length===1&&!child(fill,'a:tile')&&frame&&!Object.keys(frame.a).length,label+'填充方式不一致')
    const path=related(rels,blip.a['r:embed'],'image','media',label)
    const part=z.file(path)
    check(part&&await part.async('base64')===v.image.split(',')[1],label+'与当前稿件不一致')
  }
  const rings=descendants(tree,'p:sp').filter(sp=>child(child(sp,'p:spPr'),'a:prstGeom')?.a.prst==='ellipse')
  const dots=plan.nodes.filter(n=>n.type==='lattice').reduce((m,n)=>m+n.dots.filter(v=>v.shape==='dot').length,0)
  const circles=plan.nodes.filter(n=>n.type==='relations').flatMap(n=>n.vertices)
    .reduce((a,v)=>a+(v.shape==='circle'?(v.marker?2:1):0),0)
  const frames=intended.reduce((sum,v)=>sum+(v.zoom?2:0),0)
  const keys=plan.nodes.filter(v=>v.type==='legend'&&v.labels[0].circle).length
  check(rings.length===marks.size-frames+dots+circles+keys,msg+'圈点数量不一致')
  return {count:pics.length,marks,exempt:new Set([...marks,...overlays])}
}
function fontCheck(r,face,italic,msg){
  const props=child(r,'a:rPr')
  const symbol=/^[⟦-⟯⟵-⟿⨀-⨉]+$/u.test(textOf(r))
  const expected=symbol?'Cambria Math':face
  check(['a:latin','a:ea'].every(k=>child(props,k)?.a.typeface===expected),msg+'字体不符')
  check(['1','true'].includes(props.a.i)===!!italic,msg+'斜体设置不符')
}
// Compare by text extent, not run count. Office may divide a run for a
// mathematical symbol, or coalesce adjacent pieces with identical styles.
function checkRunFonts(runs,expected,face,italic,msg){
  let i=0,used=0
  for(const r of runs){
    let remaining=textOf(r).length
    while(remaining>0){
      const part=expected[i]
      check(part,msg+'文字片段越界')
      fontCheck(r,part.font||face,part.italic??italic,msg)
      if(part.fs!==undefined)check(Number(child(r,'a:rPr').a.sz)===Math.round(part.fs*1.5)*50,msg+'标题字号不一致')
      const n=Math.min(part.text.length-used,remaining)
      used+=n
      remaining-=n
      if(used===part.text.length){i++;used=0}
    }
  }
}
function readRun(r,fail){
  const p=child(r,'a:rPr')
  check(children(r,'a:rPr').length===1&&children(p,'a:solidFill').length===1&&children(p,'a:highlight').length<=1,fail)
  function color(tag){
    const slot=child(p,tag)
    if(!slot&&tag==='a:highlight')return
    const c=child(slot,'a:srgbClr')
    check(c&&slot.children.length===1&&!c.children.length&&/^[A-Fa-f0-9]{6}$/.test(c.a.val),fail)
    return c.a.val.toUpperCase()
  }
  return {text:textOf(r),color:color('a:solidFill'),highlight:color('a:highlight'),bold:['1','true'].includes(p.a.b)}
}
// A cleared selection must also clear its formatting in the exported file.
// Compare all text, merging adjacent runs split only for font fallback.
import {asParagraph} from './prose.mjs'
function verifyTextStyle(shape,v,msg){
  const body=child(shape,'p:txBody'),pr=child(body,'a:bodyPr')
  const paragraphs=children(body,'a:p'),mode=pr?.a.wrap
  verifyFrame(shape,v,msg+v.name)
  const reason=msg+'正文的自动换行被更改'
  check(children(shape,'p:txBody').length===1&&children(body,'a:bodyPr').length===1&&
    !descendants(body,'a:br').length,reason)
  // A legacy fixed build must retain its exact authored or calculated row
  // boundaries. A current single paragraph must really wrap in PowerPoint.
  if(v.nativeWrap&&mode==='square'){
    check(pr.a.anchor===({top:'t',bottom:'b'}[v.valign]||'ctr'),msg+'正文的垂直对齐不符')
    v=asParagraph(v)
  }else check(mode==='none'&&(!v.nativeWrap||paragraphs.length===v.lines.length),reason)
  if(v.nativeWrap){
    const pts=n=>String(Math.round(n*1.5)*50)
    for(const par of paragraphs){
      const ln=descendants(par,'a:lnSpc')
      check(ln.length===1&&ln[0].children.length===1&&child(ln[0],'a:spcPts')?.a.val===pts(v.lead),
        msg+'正文行距与原稿不一致')
      check(children(par,'a:r').every(r=>child(r,'a:rPr')?.a.sz===pts(v.fs)),msg+'正文字号与原稿不一致')
    }
  }
  const fail=msg+'局部强调与原稿不一致 '+v.name
  if(!v.runs)check(!descendants(body,'a:highlight').length,msg+'出现了未指定的局部底色')
  const expected=v.runs||v.lines.map(text=>[{text,color:v.color,bold:v.bold}])
  check(paragraphs.length===expected.length,fail)
  function merge(input){
    const out=[]
    for(const item of input){
      const style=[item.color?.toUpperCase(),!!item.bold,item.highlight?.toUpperCase()||''].join('/')
      if(out.at(-1)?.style===style)out.at(-1).text+=item.text
      else out.push({text:item.text,style})
    }
    return JSON.stringify(out)
  }
  for(const [i,par] of paragraphs.entries()){
    const fields=children(par,'a:fld'),runs=children(par,'a:r')
    if(fields.length)check(v.name==='Page number'&&fields.length===1&&fields[0].a.type==='slidenum'&&!runs.length,fail)
    const printed=fields.length?fields:runs
    const found=printed.map(r=>readRun(r,fail))
    checkRunFonts(printed,expected[i],v.font,v.italic,msg+v.name)
    check(merge(found)===merge(expected[i]),fail)
  }
}
// Compare the complete formula and its frame. Concatenating m:t alone would
// miss a missing fraction bar, a swapped sub/sup or an invisible duplicate.
function usesNewMath(n){
  return n.kind==='radical'||n.kind==='sum'||n.open==='‖'||n.value==='∂'||n.value==='∇'||
    n.roman||n.value==='⋆'||n.items?.some(usesNewMath)||
    ['base','sub','sup','num','den','body'].some(k=>n[k]&&usesNewMath(n[k]))
}
function verifyEquations(tree,page,msg,frames,spacing){
  const expected=page.nodes.filter(v=>v.type==='equation')
  const actual=children(tree,'p:sp').filter(sp=>descendants(sp,'a14:m').length)
  check(actual.length===expected.length&&descendants(tree,'a14:m').length===actual.length&&
    descendants(tree,'m:oMath').length===actual.length,msg+'原生公式数量或层级不一致')
  if(expected.length){
    const ids=descendants(tree,'p:cNvPr').map(c=>c.a.id)
    check(new Set(ids).size===ids.length,msg+'原生公式所在页有重复的绘图对象 ID')
  }
  for(const [i,v] of expected.entries()){
    const id=child(child(actual[i],'p:nvSpPr'),'p:cNvPr')?.a.id
    const fail=msg+'原生公式 '+(v.partId||v.name)+' 的结构、内容、样式或位置不一致'
    // Require exactly one complete writer convention across the deck.
    // Changing just the box to the old reservation must not verify.
    const legacy=child(child(actual[i],'p:txBody'),'a:bodyPr')?.a.vert===undefined
    frames.add(legacy?'legacy':'natural')
    check(/^[1-9]\d*$/.test(id)&&frames.size===1&&!(legacy&&usesNewMath(v.tree)),fail)
    const ref=equationShape(legacy?{...v,legacyEquationFrame:true}:v,id)
    const matches=s=>JSON.stringify(actual[i])===JSON.stringify(parsePart(s,v.name))
    const current=matches(ref)
    if(!legacy){
      // Accept an exact previous output only. Keep one spacing convention
      // across the whole file, including automatic chart captions.
      const previous=equationShape({...v,legacySpacing:true},id)
      if(ref!==previous){
        spacing.add(current?'current':'old')
        check(spacing.size===1&&(current||matches(previous)),fail)
        continue
      }
    }
    check(current,fail)
  }
  return new Set(actual)
}
function verifyTable(tree,rows,msg,node,t){
  const tables=descendants(tree,'a:tbl')
  check(tables.length===1,msg+'缺少原生表格或表格重复')
  const tr=children(tables[0],'a:tr')
  check(tr.length===rows.length,msg+'表格行数不一致')
  for(const [i,row] of rows.entries()){
    const cells=children(tr[i],'a:tc')
    check(cells.length===row.length,msg+'表格第 '+(i+1)+' 行列数不一致')
    for(const [j,value] of row.entries()){
      const paragraphs=children(child(cells[j],'a:txBody'),'a:p')
      const actual=paragraphs.map(p=>textOf(p)).join('\n')
      check(actual===value,msg+'表格第 '+(i+1)+' 行第 '+(j+1)+' 列内容不一致')
      const {color:expected,bold,fill}=tableCellStyle(node,t,i,j)
      if(node.rowPair){
        const pr=child(cells[j],'a:tcPr'),shade=child(pr,'a:solidFill'),ink=child(shade,'a:srgbClr')
        check(ink?.a.val?.toUpperCase()===fill.toUpperCase()&&!ink.children.length&&shade.children.length===1&&
          children(pr,'a:solidFill').length===1&&!child(pr,'a:noFill'),msg+'表格对照行底色不一致，第 '+(i+1)+' 行第 '+(j+1)+' 列')
      }
      const fail=msg+'表格重点颜色或字重不一致，第 '+(i+1)+' 行第 '+(j+1)+' 列'
      for(const p of paragraphs){
        check(!children(p,'a:fld').length,fail)
        const face=tableFont(t,value,numericColumn(rows,j),i===0)
        const runs=children(p,'a:r')
        checkRunFonts(runs,figureParts(textOf(p),face,t),face,false,msg+'表格')
        for(const run of runs){
          const style=readRun(run,fail)
          if(node.headSize)check(Number(child(run,'a:rPr').a.sz)===Math.round((i===0?node.headSize:node.fs)*1.5)*50,msg+'表格字号不一致')
          check(!style.highlight&&style.color===expected.toUpperCase()&&style.bold===bold,fail)
        }
      }
    }
  }
}
function verifyCache(ref,values,numeric,msg){
  const cache=ref?.children.find(n=>['c:multiLvlStrCache','c:strCache','c:numCache'].includes(n.tag))
  const points=descendants(cache,'c:pt')
  check(child(cache,'c:ptCount')?.a.val===String(values.length)&&points.length===values.length,msg)
  const byIndex=new Map(points.map(p=>[p.a.idx,child(p,'c:v')?.text]))
  for(const [j,expected] of values.entries()){
    const actual=byIndex.get(String(j))
    check(numeric?numberIs(actual,expected):actual===expected,msg+'，第 '+(j+1)+' 项')
  }
}
async function verifySheet(book,s,msg,t){
  const sheet=await readPart(book,'xl/worksheets/sheet1.xml')
  const ss=await readPart(book,'xl/sharedStrings.xml')
  const xy=s.chart.type==='xy'
  if(xy){
    const workbook=await readPart(book,'xl/workbook.xml')
    const links=await readPart(book,'xl/_rels/workbook.xml.rels')
    const tabs=children(child(workbook,'sheets'),'sheet')
    const ref=children(links,'Relationship').filter(v=>v.a.Id===tabs[0]?.a['r:id'])
    check(tabs.length===1&&tabs[0].a.name==='Sheet1'&&!tabs[0].a.state&&ref.length===1&&
      ref[0].a.Type?.endsWith('/worksheet')&&!ref[0].a.TargetMode&&ref[0].a.Target==='worksheets/sheet1.xml',
      msg+'数值折线图工作簿数据表关联不一致')
    check(children(sheet,'sheetData').length===1&&!descendants(sheet,'f').length,msg+'数值折线图工作簿只能包含原始读数')
  }
  const strings=children(ss,'si').map(si=>textOf(si,'t'))
  const cells=new Map()
  for(const row of children(child(sheet,'sheetData'),'row')){
    for(const cell of children(row,'c')){
      const address=cell.a.r
      check(/^[AB]\d+$/.test(address)&&address.slice(1)===row.a.r&&!cells.has(address),msg+'工作簿单元格地址不正确')
      cells.set(address,cell)
    }
  }
  function getString(address){
    const cell=cells.get(address)
    if(cell?.a.t==='inlineStr')return textOf(child(cell,'is'),'t')
    const v=child(cell,'v')?.text
    if(cell?.a.t==='s')return /^\d+$/.test(v)?strings[Number(v)]:undefined
    if(cell?.a.t==='str')return v
  }
  check(getString('B1')===s.chart.title,msg+'图表工作簿标题不一致')
  if(xy)check(getString('A1')===s.chart.xTitle,msg+'工作簿横轴标题不一致')
  for(const [j,expected] of s.chart.values.entries()){
    const r=j+2,c=cells.get('B'+r)
    if(xy){
      for(const [column,n] of [['A',Number(s.chart.categories[j])],['B',expected]]){
        const cell=cells.get(column+r)
        check(cell&&(!cell.a.t||cell.a.t==='n')&&cell.children.length===1&&child(cell,'v')?.text===String(n),
          msg+'数值折线图工作簿数字不一致 '+column+r)
      }
      continue
    }
    check(getString('A'+r)===s.chart.categories[j],msg+'图表工作簿类目不一致 A'+r)
    check((!c?.a.t||c.a.t==='n')&&numberIs(child(c,'v')?.text,expected),msg+'图表工作簿数字不一致 B'+r)
  }
  const source=[s.cite,safeLink(s.link)].filter(Boolean).join('   ')
  if(source)check(getString('A'+(s.chart.values.length+3))===interfaceText(t).source+'  '+source,msg+'工作簿缺少来源')
  if(xy)check(cells.size===2*(s.chart.values.length+1)+Number(!!source),msg+'数值折线图工作簿出现多余数据')
}
function verifyXY(tree,chart,node,t,msg){
  const {chart:c,plot:g}=node
  const frame=children(tree,'p:graphicFrame').find(f=>descendants(f,'c:chart').length)
  const xf=child(frame,'p:xfrm'),off=child(xf,'a:off')?.a,ext=child(xf,'a:ext')?.a
  const coords=[off?.x,off?.y,ext?.cx,ext?.cy]
  check(frame&&!child(child(frame,'p:nvGraphicFramePr'),'p:cNvPr')?.a.hidden&&[node.x,node.y,node.w,node.h].every(
    (n,i)=>coords[i]===String(Math.round(n/96*914400))),msg+'数值折线图位置或尺寸不一致')
  const body=child(chart,'c:chart'),plot=child(body,'c:plotArea'),scatter=child(plot,'c:scatterChart')
  const layout=child(child(plot,'c:layout'),'c:manualLayout')
  const is=(parent,key,value)=>children(parent,'c:'+key).length===1&&child(parent,'c:'+key)?.a.val===String(value)
  check(is(layout,'layoutTarget','inner')&&[['x',g.left/node.w],['y',g.top/node.h],['w',g.bw/node.w],['h',g.bh/node.h]]
    .every(([k,n])=>is(layout,k,+n.toFixed(6))),msg+'绘图区位置不一致')
  const series=child(scatter,'c:ser')
  check(is(scatter,'scatterStyle','lineMarker')&&descendants(chart,'c:scatterChart').length===1&&
    descendants(chart,'c:ser').length===1&&is(series,'smooth',0)&&is(child(series,'c:marker'),'symbol','circle')&&
    !child(body,'c:legend')&&!child(plot,'c:catAx')&&!child(series,'c:trendline'),msg+'应为带圆点的直线散点图，不可平滑或拟合')
  const stroke=child(child(series,'c:spPr'),'a:ln')
  check(stroke?.a.w===String(Math.round(g.stroke*12700))&&child(child(stroke,'a:solidFill'),'a:srgbClr')?.a.val===t.accent&&
    !child(stroke,'a:noFill')&&is(child(series,'c:marker'),'size',g.marker),msg+'连线或标记与原稿不一致')
  const name=child(child(series,'c:tx'),'c:strRef')
  check(child(name,'c:f')?.text==='Sheet1!$B$1'&&textOf(child(body,'c:title'))===c.title,msg+'图题或系列名不一致')
  verifyCache(name,[c.title],false,msg+'系列名称缓存不一致')
  const axes=children(plot,'c:valAx'),ids=children(scatter,'c:axId')
  check(axes.length===2&&ids.length===2&&ids[0].a.val!==ids[1].a.val,msg+'需要两条数值轴')
  for(const [j,[key,col,data,scale]] of [['xVal','A',c.categories.map(Number),g.xAxis],['yVal','B',c.values,g.yAxis]].entries()){
    const label=msg+(j?'纵轴':'横轴'),values=child(series,'c:'+key),ref=child(values,'c:numRef')
    check(children(series,'c:'+key).length===1&&values.children.length===1&&child(ref,'c:f')?.text==='Sheet1!$'+col+'$2:$'+col+'$'+(data.length+1)&&
      children(ref,'c:f').length===1&&children(ref,'c:numCache').length===1,label+'数据区域不一致')
    verifyCache(ref,data,true,label+'数字缓存与原稿不一致')
    const axis=axes[j],range=child(axis,'c:scaling')
    check(is(axis,'axId',ids[j].a.val)&&is(axis,'crossAx',ids[1-j].a.val)&&is(axis,'axPos',j?'l':'b')&&
      is(axis,'delete',0)&&is(axis,'tickLblPos','low')&&is(axis,'crosses','min')&&is(range,'orientation','minMax')&&
      !child(range,'c:logBase')&&is(range,'min',scale.min)&&is(range,'max',scale.max)&&is(axis,'majorUnit',scale.step)&&
      child(axis,'c:numFmt')?.a.formatCode===scale.format&&child(axis,'c:numFmt')?.a.sourceLinked==='0',label+'范围、方向或刻度不一致')
    if(j===0)check(textOf(child(axis,'c:title'))===c.xTitle,label+'标题不一致')
    check(descendants(child(axis,'c:txPr'),'a:latin')[0]?.a.typeface===g.font,label+'刻度字体不一致')
  }
  const entries=children(child(series,'c:dLbls'),'c:dLbl')
  check(descendants(chart,'c:dLbls').length===Number(!!c.labelsAt.length)&&entries.length===(c.labelsAt.length?g.points.length:0),
    msg+'关键点标签数量不一致')
  for(const [i,entry] of entries.entries()){
    const fail=msg+'第 '+(i+1)+' 点标签与原稿不一致'
    check(is(entry,'idx',i)&&!child(entry,'c:tx'),fail)
    if(!c.labelsAt.includes(i)){check(is(entry,'delete',1)&&entry.children.length===2,fail);continue}
    const fmt=child(entry,'c:numFmt')?.a
    const {pos,dx,dy}=g.points[i].position,at=child(child(entry,'c:layout'),'c:manualLayout')
    check(dx||dy?is(at,'xMode','factor')&&is(at,'yMode','factor')&&is(at,'x',dx)&&is(at,'y',dy):!at,fail)
    check(!child(entry,'c:delete')&&is(entry,'showVal',1)&&is(entry,'showCatName',0)&&is(entry,'showSerName',0)&&
      is(entry,'dLblPos',pos)&&fmt?.formatCode===g.labelFormat&&fmt.sourceLinked==='0'&&
      descendants(entry,'a:latin')[0]?.a.typeface===g.font,fail)
  }
}
function verifyCategoryScale(chart,c,msg){
  const expected=valueAxis(c)
  const [axis,...extra]=descendants(chart,'c:valAx')
  const scale=child(axis,'c:scaling'),format=child(axis,'c:numFmt')?.a
  const matches=(node,tag,v)=>children(node,'c:'+tag).length===1&&child(node,'c:'+tag).a.val===String(v)
  // Releases through 0.1.3 used General for the value axis in plain charts.
  check(axis&&!extra.length&&matches(axis,'delete',0)&&matches(axis,'tickLblPos','low')&&
    !child(scale,'c:logBase')&&matches(scale,'orientation','minMax')&&matches(scale,'min',c.min)&&
    matches(scale,'max',c.max)&&matches(axis,'majorUnit',expected.step)&&format?.sourceLinked==='0'&&
    [expected.format,'General'].includes(format.formatCode),msg+'纵轴范围、方向或刻度与原稿不一致')
  const labels=descendants(chart,'c:dLbls')
  check(labels.length>0&&labels.every(n=>{
    const fmt=child(n,'c:numFmt')?.a
    return matches(n,'showVal',1)&&fmt?.formatCode===valueFormat(c.digits,c.unit)&&fmt.sourceLinked==='0'
  }),msg+'读数小数位或单位与原稿不一致')
}
async function verifyChart(z,tree,rels,s,JSZip,msg,seen,node,t){
  const refs=descendants(tree,'c:chart')
  check(refs.length===1,msg+'图表丢失或图表重复')
  const path=related(rels,refs[0].a['r:id'],'chart','charts',msg)
  const chart=await readPart(z,path)
  const reader={readPart,child,children,descendants,textOf}
  const barColors=node?.groupColors
  if(barColors)verifyBarColors(await z.file(path).async('string'),barColors)
  else if(s.chart.type==='bar'){
    const vary=descendants(chart,'c:varyColors')
    check(!descendants(chart,'c:dPt').length&&vary.length===1&&vary[0].a.val==='0',msg+'未启用分类配色的柱形图仍有分类颜色')
  }
  if(s.chart.series)verifySeries(tree,chart,node,t,msg,reader)
  else if(s.chart.type==='xy')verifyXY(tree,chart,node,t,msg)
  else{
    const series=descendants(chart,'c:ser')
    check(series.length===1&&descendants(chart,'c:'+s.chart.type+'Chart').length===1,msg+'图表类型或系列数量不一致')
    verifyCategoryScale(chart,s.chart,msg)
    const cat=child(series[0],'c:cat')?.children[0],val=child(child(series[0],'c:val'),'c:numRef')
    const end=s.chart.values.length+1
    check(child(cat,'c:f')?.text==='Sheet1!$A$2:$A$'+end&&child(val,'c:f')?.text==='Sheet1!$B$2:$B$'+end,msg+'图表数据区域不一致')
    verifyCache(cat,s.chart.categories,false,msg+'图表类目缓存与原稿不一致')
    verifyCache(val,s.chart.values,true,msg+'图表缓存与原稿不一致')
  }
  const links=await readPart(z,path.replace('/charts/','/charts/_rels/')+'.rels')
  const name=related(links,child(chart,'c:externalData')?.a['r:id'],'package','embeddings',msg)
  check(z.file(name)&&!seen.has(name),msg+'工作簿缺失或重复引用')
  seen.add(name)
  const book=await JSZip.loadAsync(await z.file(name).async('uint8array'),{checkCRC32:true})
  if(s.chart.series)await verifySeriesSheet(book,s,t,msg,reader)
  else await verifySheet(book,s,msg,t)
}
export async function verify(input,doc,JSZip){
  const z=await JSZip.loadAsync(input,{checkCRC32:true})
  const {d,t,pages}=plans(doc)
  const pres=await readPart(z,'ppt/presentation.xml')
  const size=child(pres,'p:sldSz')?.a,width=Number(size?.cx),height=Number(size?.cy)
  check(width>0&&height>0&&Number.isSafeInteger(width)&&Number.isSafeInteger(height),'画布尺寸不正确')
  const ids=children(child(pres,'p:sldIdLst'),'p:sldId')
  const links=await readPart(z,'ppt/_rels/presentation.xml.rels')
  const n=Object.keys(z.files).filter(v=>/^ppt\/slides\/slide\d+\.xml$/.test(v)).length
  check(n===pages.length&&ids.length===n,'导出页数发生变化')
  let charts=0,tables=0,notes=0,drawings=0,texts=0,pictures=0,equations=0
  const books=new Set(),equationFrames=new Set(),intervalFrames=new Set(),spacing=new Set()
  for(const [i,s] of d.slides.entries()){
    const msg='第 '+(i+1)+' 页'
    const path=related(links,ids[i].a['r:id'],'slide','slides',msg)
    check(path==='ppt/slides/slide'+(i+1)+'.xml',msg+'顺序不一致')
    const xml=await readPart(z,path)
    const tree=child(child(xml,'p:cSld'),'p:spTree')
    check(tree,msg+'缺少幻灯片内容')
    check(!inspectPage(pages[i]).length,msg+'有相交元素或越界')
    const markup=await z.file(path).async('string')
    checkBackground(markup,pages[i],msg)
    // One node remains one editable shape even when its caption spans
    // two paragraphs. Compare the planned runs, spacing and anchors as a group.
    const sketches=verifySketches(markup,pages[i],msg)
    for(const verifyGroups of [verifyLattices,verifyRelations,verifyGuides])
      for(const name of verifyGroups(markup,pages[i],msg))sketches.add(name)
    if(s.chart?.type==='interval'){
      // Do this before selecting the native branch. Transition fallbacks
      // outside the drawing tree do not contain slide objects.
      for(const branch of descendants(tree,'mc:Fallback'))
        verifyFallbackBounds(branch,width,height,msg+'点图兼容图形')
      const file=await intervals.verifyInterval(z,i+1,{...pages[i].nodes.find(n=>n.type==='interval'),cite:s.cite,link:safeLink(s.link)},JSZip,t,intervalFrames,spacing)
      check(file&&!books.has(file),msg+'点图缺少独立数据源')
      books.add(file)
      // Both branches have already been verified. Inspect the native frame
      // once. Fallback markers are not additional circles on the slide.
      if(s.chart.intervalMode!=='native'&&intervalFrames.has('portable')){
        const groups=children(tree,'mc:AlternateContent').filter(n=>descendants(n,'c:chart').length)
        const frame=descendants(groups[0],'p:graphicFrame')
        check(groups.length===1&&frame.length===1,msg+'兼容点图没有唯一的图表')
        tree.children[tree.children.indexOf(groups[0])]=frame[0]
      }
    }
    const expectedCells=pages[i].nodes.filter(v=>v.type==='cell')
    if(expectedCells.length){
      const cells=descendants(tree,'p:grpSp').filter(g=>!sketches.has(descendants(g,'p:cNvPr')[0]?.a.name)).flatMap(g=>children(g,'p:sp'))
      check(cells.length===expectedCells.length,msg+'比例图或矩阵缺少原生格子')
      for(const [j,cell] of cells.entries()){
        const c=child(child(child(cell,'p:spPr'),'a:solidFill'),'a:srgbClr')
        check(c?.a.val.toUpperCase()===expectedCells[j].color.toUpperCase(),msg+'比例图或矩阵的填色与数据不一致')
      }
    }
    const rels=await readPart(z,'ppt/slides/_rels/slide'+(i+1)+'.xml.rels')
    await verifyNotes(z,rels,s,i,msg,t)
    if(s.notes)notes++
    const result=await verifyPictures(z,rels,tree,pages[i],msg)
    pictures+=result.count
    drawings+=result.marks.size
    verifyRules(tree,pages[i],msg)
    verifyBounds(tree,width,height,msg,result.exempt,sketches,pages[i])
    const math=verifyEquations(tree,pages[i],msg,equationFrames,spacing)
    equations+=math.size
    const shapes=children(tree,'p:sp').filter(node=>!math.has(node)&&child(node,'p:txBody'))
    const visible=shapes.map(n=>compact(textOf(child(n,'p:txBody'))))
    const intended=pages[i].nodes.filter(v=>v.type==='text')
    check(visible.length===intended.length,msg+'文字框数量不一致')
    for(const [j,v] of intended.entries()){
      check(visible[j]===compact(v.raw),msg+'文字改变 '+v.name)
      verifyTextStyle(shapes[j],v,msg)
      if(v.name!=='Page number')texts++
    }
    for(const v of pages[i].nodes){
      if(v.type==='sketch'){
        const labels=v.layers.filter(k=>k.text).length
        texts+=labels;drawings+=v.layers.length-labels
      }
      if(v.type==='lattice')drawings+=v.dots.length+v.edges.length
      if(v.type==='legend'||v.guideGroup){texts+=v.labels.length;drawings+=v.labels.length}
      if(v.type==='relations'){
        texts+=v.vertices.length
        drawings+=v.vertices.length+v.vertices.filter(n=>n.marker).length+v.edges.length
      }
      if(['cell','rule','bar'].includes(v.type))drawings++
    }
    if(s.rows){verifyTable(tree,s.rows,msg,pages[i].nodes.find(n=>n.type==='table'),t);tables++}
    if(s.chart){
      if(s.chart.type!=='interval')await verifyChart(z,tree,rels,s,JSZip,msg,books,pages[i].nodes.find(n=>n.type==='chart'),t)
      charts++
    }
  }
  const count=Object.keys(z.files).filter(v=>/^ppt\/embeddings\/.*\.xlsx$/.test(v)).length
  check(count===books.size,'内嵌工作簿数量不一致')
  return {slides:n,editableText:texts,nativeTables:tables,nativeCharts:charts,...(equations?{nativeEquations:equations}:{}),
    ...(spacing.has('old')?{legacySpacing:true}:{}),
    ...(intervalFrames.has('legacy')?{legacyIntervalFrames:true}:{}),
    ...(equationFrames.has('legacy')?{legacyEquationFrames:true}:{}),notes,pictures,drawings,workbooks:count}
}
