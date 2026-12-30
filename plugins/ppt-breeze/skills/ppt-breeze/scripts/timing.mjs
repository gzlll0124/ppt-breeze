// Author timing only on a freshly generated, fully checked static slide.
// Objects, coordinates, chart relations and picture crops stay untouched.
const held='</p:childTnLst></p:cTn></p:par>'
const start=delay=>'<p:stCondLst><p:cond delay="'+delay+'"/></p:stCondLst>'
const attr=name=>'<p:attrNameLst><p:attrName>'+name+'</p:attrName></p:attrNameLst>'
const frame=(n,trigger,info='')=>'<p:par><p:cTn id="'+n+'"'+info+' fill="hold">'+start(trigger)+'<p:childTnLst>'
const event=dir=>'<p:'+dir+'CondLst><p:cond evt="on'+dir[0].toUpperCase()+dir.slice(1)+'" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:'+dir+'CondLst>'
function wipe(n){
  if(n.x===n.x2)return n.y2>n.y?[4,'wipe(down)']:[1,'wipe(up)']
  return n.x2>n.x?[2,'wipe(right)']:[8,'wipe(left)']
}
function shapeMap(xml,plan){
  // The internal writer emits a single top-level group per complete sketch.
  // Both interval branches use the same target id. Count it only once.
  const primary=xml.replace(/<mc:Fallback>[\s\S]*?<\/mc:Fallback>/g,'')
  const shapes=[...primary.matchAll(/<p:(sp|cxnSp|pic|grpSp|graphicFrame)\b[^>]*>[\s\S]*?<\/p:\1>/g)]
  const m=new Map()
  let j=0
  for(const n of plan.nodes){
    const items=[]
    const marks=n.marks?.length||0
    for(let k=0;k<1+marks+(n.guideGroup?1:0);k++){
      const obj=shapes[j++],id=obj?.[0].match(/<p:cNvPr\b[^>]*\bid="(\d+)"/)?.[1]
      const kind=k?(k>marks?'grpSp':'sp'):n.type==='picture'?'pic':['sketch','lattice','relations','legend'].includes(n.type)?'grpSp':['table','interval','chart'].includes(n.type)?'graphicFrame':'sp'
      if(!id||(obj[1]!==kind&&!(n.type==='rule'&&obj[1]==='cxnSp')))throw Error('无法将节拍绑定到已有对象 '+(n.partId||n.name||n.type))
      items.push({id,paragraph:n.type==='text'})
    }
    m.set(n,items)
  }
  if(j!==shapes.length)throw Error('绘制对象数不匹配，已停止写入动画')
  return m
}
export function timedSlide(xml,plan,sequence){
  const map=shapeMap(xml,plan),build=[],groupIds=new Map(),log=[]
  let next=3
  const ms=sequence.duration_ms
  let s='<p:timing><p:tnLst><p:par><p:cTn id="1" dur="indefinite" restart="never" nodeType="tmRoot"><p:childTnLst><p:seq concurrent="1" nextAc="seek"><p:cTn id="2" dur="indefinite" nodeType="mainSeq"><p:childTnLst>'
  for(const [k,changes] of sequence.changes.entries()){
    s+=frame(next++,'indefinite')+frame(next++,0)
    let lead=true
    for(const a of changes){
      const items=map.get(a.node)
      if(!items?.length)throw Error('动画目标不存在 '+a.id)
      for(const {id,paragraph} of items){
        const group=groupIds.get(id)||0
        if(paragraph){build.push({id,group});groupIds.set(id,group+1)}
        const target='<p:tgtEl><p:spTgt spid="'+id+'"/></p:tgtEl>'
        const [sub,filter]=a.action==='wipe'?wipe(a.node):[0,'fade']
        const pid=a.color?(paragraph?3:7):a.action==='wipe'?22:10
        const desc=' presetID="'+pid+'" presetClass="'+(a.color?'emph':'entr')+'" presetSubtype="'+(a.color?2:sub)+'" decel="30000"'+(paragraph?' grpId="'+group+'"':'')+' nodeType="'+(lead?'clickEffect':'withEffect')+'"'
        log.push({step:k+1,part:a.id,spid:Number(id),first:lead,action:a.action,...(a.color?{color:a.color}:{filter})})
        lead=false
        s+=frame(next++,0,desc)
        if(a.color){
          s+='<p:animClr clrSpc="rgb" dir="cw"><p:cBhvr'+(paragraph?' override="childStyle"':'')+'><p:cTn id="'+next+++'" dur="'+ms+'" fill="hold"/>'+target+attr(paragraph?'style.color':'stroke.color')+'</p:cBhvr><p:to><a:srgbClr val="'+a.color+'"/></p:to></p:animClr>'
          if(!paragraph)s+='<p:set><p:cBhvr><p:cTn id="'+next+++'" dur="'+ms+'" fill="hold"/>'+target+attr('stroke.on')+'</p:cBhvr><p:to><p:strVal val="true"/></p:to></p:set>'
        }else{
          s+='<p:set><p:cBhvr><p:cTn id="'+next+++'" dur="1" fill="hold">'+start(0)+'</p:cTn>'+target+attr('style.visibility')+'</p:cBhvr><p:to><p:strVal val="visible"/></p:to></p:set><p:animEffect transition="in" filter="'+filter+'"><p:cBhvr><p:cTn id="'+next+++'" dur="'+ms+'"/>'+target+'</p:cBhvr></p:animEffect>'
        }
        s+=held
      }
    }
    s+=held+held
  }
  s+='</p:childTnLst></p:cTn>'+event('prev')+event('next')+'</p:seq>'+held+'</p:tnLst>'
  if(build.length)s+='<p:bldLst>'+build.map(({id,group})=>'<p:bldP spid="'+id+'" grpId="'+group+'"/>').join('')+'</p:bldLst>'
  s+='</p:timing>'
  if(xml.includes('<p:timing')||!xml.endsWith('</p:sld>'))throw Error('动画只能用于 ppt-breeze 新生成的静态页')
  return {xml:xml.replace('</p:sld>',s+'</p:sld>'),log}
}
export function progressiveSlide(xml,ms){
  // The visible page number refers to its logical page, not the build index.
  let s=xml.replace(/<a:fld\b[^>]*\btype="slidenum"[^>]*>([\s\S]*?)<\/a:fld>/g,'<a:r>$1</a:r>')
  if(!ms)return s
  const fade='<mc:AlternateContent xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"><mc:Choice xmlns:p14="http://schemas.microsoft.com/office/powerpoint/2010/main" Requires="p14"><p:transition p14:dur="'+ms+'"><p:fade/></p:transition></mc:Choice><mc:Fallback><p:transition spd="fast"><p:fade/></p:transition></mc:Fallback></mc:AlternateContent>'
  return s.replace('</p:sld>',fade+'</p:sld>')
}
