// Resolve *local family names*, never font data, paths, CSS declarations or downloads.
// An override has a specific job and script. Unspecified jobs inherit the original set.
const safeFace=/^(?=.{1,63}$)[\p{L}\p{N}][\p{L}\p{M}\p{N} ._+\-]*$/u
const reserved=/^(inherit|default|unset|initial|revert|revert-layer|serif|sans-serif|monospace|system-ui|fixed|fantasy|cursive)$/i
const object=v=>v!=null&&typeof v==='object'&&!Array.isArray(v)
export function familyName(v){
  if(typeof v!=='string'||v!==v.trim()||!safeFace.test(v)||reserved.test(v))throw Error('请填本机字体的实际系列名，不允许 URL、路径或样式')
  return v
}
export function pickVoices(raw){
  if(raw==null)return
  if(!object(raw))throw Error('faces 需要一个对象')
  const faces={}
  for(const [code,t] of Object.entries(raw)){
    if(code==='data'){faces.data=familyName(t);continue}
    if(!['latin','cjk'].includes(code)||!object(t))throw Error('faces 只接受 latin、cjk 与 data')
    const spec={}
    for(const [part,name] of Object.entries(t)){
      if(code==='latin'&&part==='italicCover'&&typeof name==='boolean'){spec[part]=name;continue}
      if(!['cover','title','subhead','body'].includes(part))throw Error('字体用途限于 cover、title、subhead 与 body')
      spec[part]=familyName(name)
    }
    if(Object.keys(spec).length)faces[code]=spec
  }
  return Object.keys(faces).length?faces:undefined
}
export function languageTag(v){
  if(v==null)return
  if(!['en','zh'].includes(v))throw Error('language 请选择 en 或 zh')
  return v
}
export function interfaceText(t){
  return t?.language==='en'?{lang:'en-US',notes:'Speaker notes',source:'Source',caption:n=>'Slide '+n+' · Notes and sources'}:
    {lang:'zh-CN',notes:'讲稿',source:'来源',caption:n=>'第 '+n+' 页　讲稿与来源'}
}
export function cssFont(face){
  if(face==='STXingkai')return 'STXingkai,华文行楷,STKaiti,KaiTi,Kaiti SC,serif'
  if(face==='STKaiti')return 'STKaiti,KaiTi,Kaiti SC,serif'
  if(face.startsWith('Noto Serif SC'))return face+',Noto Serif SC,STZhongsong,Songti SC,SimSun,serif'
  if(face==='Segoe UI Semibold')return 'Segoe UI Semibold,Segoe UI,Aptos,Helvetica,Arial,sans-serif'
  if(face==='Baskerville Old Face')return 'Baskerville Old Face,Baskerville,Garamond,Georgia,serif'
  if(face==='Garamond')return 'Garamond,EB Garamond,Baskerville,Georgia,serif'
  if(face==='STZhongsong')return 'STZhongsong,STSong,Songti SC,Noto Serif SC,SimSun,serif'
  if(face==='Georgia')return 'Georgia,Times New Roman,serif'
  if(face==='Cambria Math')return 'Cambria Math,Georgia,serif'
  return face+',Aptos,Microsoft YaHei,PingFang SC,Noto Sans SC,Cambria Math,STIX Two Math,Noto Sans Math,Arial,sans-serif'
}

export function resolveFaces(t,sets){
  const k=t.typography, f=t.faces
  const base=sets[k]||(f&&sets.folio)
  if(!base||!f)return base
  const {latin:l={},cjk:c={}}=f
  return {...base,cover:l.cover||base.cover,cjkCover:c.cover,
    italic:l.italicCover??(l.cover?false:base.italic),
    title:[c.title||base.title[0],l.title||base.title[1]],
    sub:[c.subhead||base.sub[0],l.subhead||base.sub[1]],
    body:[c.body||base.body[0],l.body||base.body[1]],data:f.data||base.data}
}
