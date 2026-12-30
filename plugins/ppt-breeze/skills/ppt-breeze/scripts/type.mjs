import {resolveFaces} from './voices.mjs'
// Resolve local family names per role. Existing documents keep their selected set.
// Cover, section heading, prose and data may have different voices. Never
// force italic on CJK. Formulae and legacy hand-lettered labels keep their own fonts.
export const typeSets=Object.freeze({
  folio:{name:'书页',title:['Noto Serif SC Black','Georgia'],cover:'Georgia',italic:true,sub:['Noto Serif SC SemiBold','Georgia'],body:['Noto Sans SC','Corbel'],data:'Segoe UI'},
  journal:{name:'研究刊',title:['Noto Sans SC','Gill Sans MT'],cover:'Gill Sans MT',sub:['Noto Serif SC','Constantia'],body:['Noto Sans SC','Corbel'],data:'Bahnschrift'},
  lecture:{name:'讲义',title:['STZhongsong','Garamond'],cover:'Garamond',sub:['STKaiti','Garamond'],body:['DengXian','Candara'],data:'Calibri'}
})
export function selectType(k){
  if(k==null||k==='')return undefined
  if(typeof k!=='string'||!Object.hasOwn(typeSets,k))throw Error('字体搭配请选择 folio、journal 或 lecture')
  return k
}
const cjk=v=>/[\u3040-\u9fff\uf900-\ufaff]/.test(v)
// Use lining figures for readings, including ordinary prose pasted from a
// document. Keep signs, decimal points and attached units with the digits.
// Superscripts are literal Unicode. Do not flatten their vertical placement.
const reading=s=>/[0-9]/.test(s)&&/^[\d\s.,，:+−±×÷*/≈≃≅<>=≤≥%％‰°⁰¹²³⁴⁵⁶⁷⁸⁹⁻⁺()[\]–—~-]+$/u.test(s)
const token=/([+−±-]?(?:\d+(?:[.,]\d+)*|\.\d+)(?:[eE][+−-]?\d+)?[⁰¹²³⁴⁵⁶⁷⁸⁹⁻⁺]*[%％‰°]?)/u
export function figureParts(text,font,t){
  const data=resolveFaces(t,typeSets)?.data
  if(!data||font===data||!/\d/.test(text))return [{text,font}]
  if(reading(text))return [{text,font:data}]
  return text.split(token).map((part,i)=>({text:part,font:i%2?data:font})).filter(p=>p.text)
}
// Split *after* emphasis is located. This keeps a surrounding highlight,
// a highlighted decimal result and the slide's original line breaks intact.
export function alignFigures(nodes,t){
  const set=resolveFaces(t,typeSets)
  if(!set)return
  for(const v of nodes){
    if(v.type!=='text'||!/\d/.test(v.raw)||['math','book','classic','humanist','mono'].includes(v.role))continue
    const heavy=v.font==='Noto Serif SC Black'
    if(reading(v.raw)){
      v.font=set.data
      v.italic=false
      // Explicit fonts on marked title lines override the shape's font in both outputs.
      for(const r of v.runs?.flat()||[])if(r.font){r.font=set.data;r.italic=false}
      if(heavy){
        v.bold=true
        for(const r of v.runs?.flat()||[])r.bold=true
      }
      continue
    }
    if(v.font===set.data)continue
    const rows=v.runs||v.lines.map(text=>[{text,bold:v.bold,color:v.color}])
    v.runs=rows.map(line=>{
      // Tokenize a complete line first. A highlight can end before the %
      // or begin just after a minus sign. Both still belong to the number.
      const segments=figureParts(line.map(r=>r.text).join(''),v.font,t)
      const out=[]
      let i=0,used=0
      for(const run of line){
        let offset=0
        while(offset<run.text.length){
          const part=segments[i]
          const n=Math.min(part.text.length-used,run.text.length-offset)
          const text=run.text.slice(offset,offset+n)
          out.push(part.font===v.font?{...run,text}:{...run,text,font:part.font,italic:false,bold:heavy||run.bold})
          offset+=n;used+=n
          if(used===part.text.length){i++;used=0}
        }
      }
      return out
    })
  }
}
export function tableFont(t,value,isNumeric,header=false){
  const set=resolveFaces(t,typeSets)
  const cn=cjk(value)
  if(set)return reading(value)||(!header&&isNumeric&&!cn)?set.data:set.body[cn?0:1]
  return !header&&isNumeric&&!cn?'Segoe UI':'Microsoft YaHei'
}
export function subheadItalic(t,text){
  return t.typography==='lecture'&&!t.faces?.latin?.subhead&&!cjk(text)&&!/[0-9]/.test(text)
}
export function applyType(s,nodes,t,i){
  const family=resolveFaces(t,typeSets)
  if(!family)return
  const isCover=s.kind==='cover'||(s.kind==='closing'&&nodes.some(v=>v.name==='Title'&&v.role==='display'))||
    (s.kind==='spread'&&i===0&&s.parts?.some(p=>p.type==='title'&&p.size>=54))
  for(const v of nodes){
    if(v.type!=='text'||['math','book','classic','humanist'].includes(v.role))continue
    if(['xingkai','kai'].includes(v.role)&&cjk(v.raw))continue
    const cn=cjk(v.raw),k=cn?0:1
    const title=v.name==='Title'||v.role==='title'
    const subhead=['Panel heading','Reading label','Figure label','Item','Kicker'].includes(v.name)||v.role==='subhead'
    if(title){
      v.font=isCover?(cn?family.cjkCover||family.title[k]:family.cover):family.title[k]
      v.italic=!!(isCover&&family.italic&&!cn)
      // Black is a standalone face. Do not double-embolden it.
      if(cn&&((isCover&&family.cjkCover)||t.typography==='folio'&&!t.faces?.cjk?.title))v.bold=false
      else if(t.typography==='lecture'&&!cn&&!t.faces?.latin?.title&&!(isCover&&t.faces?.latin?.cover))v.bold=true
    }else if(subhead){
      v.font=family.sub[k]
      v.italic=subheadItalic(t,v.raw)
      if(cn&&t.typography==='folio'&&!t.faces?.cjk?.subhead)v.bold=false
    }else if(['number','mono'].includes(v.role)&&!cn){
      v.font=family.data
    }else v.font=family.body[k]
  }
}
