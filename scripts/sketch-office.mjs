// One group per diagram. Free labels stay independent. Node captions and
// their pen outlines share a shape, with real connector sites on its sides.
const em=n=>Math.round(n*9525)
const esc=s=>s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;')
const fill=c=>c?'<a:solidFill><a:srgbClr val="'+c+'"/></a:solidFill>':'<a:noFill/>'
function transform(x,y,w,h,group=false,flip=''){
  const position=' x="'+x+'" y="'+y+'"/>',size=' cx="'+w+'" cy="'+h+'"/>'
  return '<a:xfrm'+flip+'><a:off'+position+'<a:ext'+size+(group?'<a:chOff'+position+'<a:chExt'+size:'')+'</a:xfrm>'
}
function caption(k,scale){
  if(k.rows){
    const pt=x=>Math.round(x*scale*75)
    const spacing=k.rows.length===1?'':'<a:lnSpc><a:spcPts val="'+pt(k.lead)+'"/></a:lnSpc>'
    const run=r=>'<a:r><a:rPr lang="'+r.lang+'" sz="'+pt(k.size)+'" b="'+Number(r.bold)+'"'+(r.italic?' i="1"':'')+'>'+fill(k.color)+
      '<a:latin typeface="'+esc(r.font)+'"/><a:ea typeface="'+esc(r.ea)+'"/></a:rPr><a:t>'+esc(r.text)+'</a:t></a:r>'
    const rows=k.rows.map(row=>'<a:p><a:pPr algn="ctr">'+spacing+
      '<a:spcBef><a:spcPts val="0"/></a:spcBef><a:spcAft><a:spcPts val="0"/></a:spcAft></a:pPr>'+
      row.map(run).join('')+'</a:p>').join('')
    return '<p:txBody><a:bodyPr wrap="none" lIns="0" tIns="0" rIns="0" bIns="0" anchor="ctr"><a:noAutofit/></a:bodyPr><a:lstStyle/>'+rows+'</p:txBody>'
  }
  return '<p:txBody><a:bodyPr wrap="none" lIns="0" tIns="0" rIns="0" bIns="0" anchor="ctr"><a:noAutofit/></a:bodyPr><a:lstStyle/><a:p><a:pPr algn="ctr"><a:spcBef><a:spcPts val="0"/></a:spcBef><a:spcAft><a:spcPts val="0"/></a:spcAft></a:pPr>'+
    '<a:r><a:rPr lang="zh-CN" sz="'+Math.round(k.size*scale*75)+'" b="1">'+fill(k.color)+'<a:latin typeface="'+k.font+'"/><a:ea typeface="KaiTi"/></a:rPr><a:t>'+esc(k.text)+'</a:t></a:r></a:p></p:txBody>'
}
const sites='<a:cxnLst>'+[
  [16200000,'hc','t'],[10800000,'l','vc'],[5400000,'hc','b'],[0,'r','vc']
].map(([angle,x,y])=>'<a:cxn ang="'+angle+'"><a:pos x="'+x+'" y="'+y+'"/></a:cxn>').join('')+'</a:cxnLst>'
function nodeGeometry(k,scale){
  if(!k.paths.length)return '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/><a:ln><a:noFill/></a:ln>'
  const size=' w="'+em(k.width*scale)+'" h="'+em(k.height*scale)+'"'
  let xml='<a:custGeom><a:avLst/><a:gdLst/><a:ahLst/>'+sites+'<a:rect l="l" t="t" r="r" b="b"/><a:pathLst>'
  for(const [i,pts] of k.paths.entries()){
    xml+='<a:path'+size+' fill="'+(i?'none':'norm')+'" stroke="1">'
    pts.forEach(([x,y],j)=>{
      const tag=j?'lnTo':'moveTo'
      xml+='<a:'+tag+'><a:pt x="'+em(x*scale)+'" y="'+em(y*scale)+'"/></a:'+tag+'>'
    })
    xml+=(i?'':'<a:close/>')+'</a:path>'
  }
  return xml+'</a:pathLst></a:custGeom>'+fill(k.fill)+'<a:ln w="'+em(k.pen*scale)+'" cap="rnd">'+fill(k.stroke)+'<a:round/></a:ln>'
}
function connector(k,id,name,targets,fx,fy,scale){
  const start=k.points[0],end=k.points.at(-1)
  const x=fx(start[0]),y=fy(start[1]),u=fx(end[0]),v=fy(end[1])
  const flip=(u<x?' flipH="1"':'')+(v<y?' flipV="1"':'')
  const box=transform(Math.min(x,u),Math.min(y,v),Math.abs(x-u),Math.abs(y-v),false,flip)
  const shape=k.route==='elbow'?'bentConnector3':'straightConnector1'
  const arrow=k.arrow?'<a:tailEnd type="arrow" w="lg" len="lg"/>':''
  return '<p:cxnSp><p:nvCxnSpPr><p:cNvPr id="'+id+'" name="'+name+' link '+k.from+' to '+k.to+'"/>'+
    '<p:cNvCxnSpPr><a:stCxn id="'+targets.get(k.from)+'" idx="'+k.start+'"/><a:endCxn id="'+targets.get(k.to)+'" idx="'+k.end+'"/></p:cNvCxnSpPr>'+
    '<p:nvPr/></p:nvCxnSpPr><p:spPr>'+box+'<a:prstGeom prst="'+shape+'"><a:avLst/></a:prstGeom>'+
    '<a:ln w="'+em(k.pen*scale)+'" cap="rnd">'+fill(k.color)+'<a:round/>'+arrow+'</a:ln></p:spPr></p:cxnSp>'
}
export function sketchDrawing(v,first=1){
  const scale=v.scale
  const fx=x=>em(v.x+x*scale),fy=y=>em(v.y+y*scale)
  const targets=new Map(v.layers.flatMap((k,i)=>k.kind==='node'?[[k.id,first+i+1]]:[]))
  let xml='<p:grpSp><p:nvGrpSpPr><p:cNvPr id="'+first+'" name="'+v.name+'" descr="'+esc(v.alt)+'"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr>'+transform(em(v.x),em(v.y),em(v.w),em(v.h),true)+'</p:grpSpPr>'
  for(const [i,k] of v.layers.entries()){
    const id=first+i+1
    if(k.kind==='link'){
      xml+=connector(k,id,v.name,targets,fx,fy,scale)
      continue
    }
    const node=k.kind==='node'
    const label=node?' node '+k.id:(k.text?' label ':' pen ')+(i+1)
    xml+='<p:sp><p:nvSpPr><p:cNvPr id="'+id+'" name="'+v.name+label+'"/><p:cNvSpPr'+(k.text&&!node?' txBox="1"':'')+'/><p:nvPr/></p:nvSpPr><p:spPr>'
    if(k.text){
      const h=node?k.height:k.size*1.62
      xml+=transform(fx(k.at[0]-k.width/2),fy(k.at[1]-h/2),em(k.width*scale),em(h*scale))
      xml+=node?nodeGeometry(k,scale):'<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/><a:ln><a:noFill/></a:ln>'
      xml+='</p:spPr>'+caption(k,scale)+'</p:sp>'
      continue
    }
    const pts=k.geom.flat(),xs=pts.map(p=>fx(p[0])),ys=pts.map(p=>fy(p[1]))
    const x=Math.min(...xs),y=Math.min(...ys),w=Math.max(1,Math.max(...xs)-x),h=Math.max(1,Math.max(...ys)-y)
    xml+=transform(x,y,w,h)+'<a:custGeom><a:avLst/><a:gdLst/><a:ahLst/><a:cxnLst/><a:rect l="l" t="t" r="r" b="b"/><a:pathLst>'
    xml+='<a:path w="'+w+'" h="'+h+'" fill="'+(k.fill?'norm':'none')+'" stroke="'+(k.weight?'1':'0')+'">'
    for(const path of k.geom){
      path.forEach(([a,b],j)=>{
        const tag=j?'lnTo':'moveTo'
        xml+='<a:'+tag+'><a:pt x="'+(fx(a)-x)+'" y="'+(fy(b)-y)+'"/></a:'+tag+'>'
      })
      if(k.fill)xml+='<a:close/>'
    }
    xml+='</a:path></a:pathLst></a:custGeom>'+fill(k.fill)+'<a:ln w="'+em(k.weight*scale)+'" cap="rnd">'+fill(k.weight?k.color:null)+'<a:round/></a:ln></p:spPr></p:sp>'
  }
  return xml+'</p:grpSp>'
}
export function installSketches(xml,page){
  const lookup=new Map(page.nodes.filter(v=>v.type==='sketch').map(v=>[v.name,v]))
  if(!lookup.size)return xml
  // office.mjs numbers every cNvPr in document order after expanding the
  // groups. Account for earlier groups and forward references on this slide.
  let count=0,last=0
  return xml.replace(/<p:sp>[\s\S]*?<\/p:sp>/g,(sp,at)=>{
    const key=sp.match(/<p:cNvPr\b[^>]*\bname="(Sketch \d+)"/)?.[1]
    const v=lookup.get(key)
    if(!v)return sp
    count+=(xml.slice(last,at).match(/<p:cNvPr\b/g)||[]).length
    const group=sketchDrawing(v,count+1)
    count+=1+v.layers.length
    last=at+sp.length
    return group
  })
}
export function verifySketches(xml,page,msg){
  const expected=page.nodes.filter(v=>v.type==='sketch')
  const actual=(xml.match(/<p:grpSp>[\s\S]*?<\/p:grpSp>/g)||[]).filter(x=>/^<p:grpSp><p:nvGrpSpPr><p:cNvPr\b[^>]* name="Sketch \d+"/.test(x))
  if(actual.length!==expected.length)throw Error(msg+'手绘分组数量不符')
  if(expected.some(v=>v.layers.some(k=>k.kind==='link'))){
    const ids=new Set()
    for(const [tag] of xml.matchAll(/<p:cNvPr\b[^>]*>/g)){
      const id=Number(tag.match(/\bid="(\d+)"/)?.[1])
      if(!Number.isSafeInteger(id)||id<=0||ids.has(id))throw Error(msg+'手绘连接线所在页的对象 id 无效或重复')
      ids.add(id)
    }
  }
  expected.forEach((v,i)=>{
    const first=Number(actual[i].match(/<p:cNvPr\b[^>]*\bid="(\d+)"/)?.[1])
    if(actual[i]!==sketchDrawing(v,first))throw Error(msg+'手绘的连接点、路径、标签、颜色或位置与工作稿不符')
  })
  return new Set(expected.map(v=>v.name))
}
