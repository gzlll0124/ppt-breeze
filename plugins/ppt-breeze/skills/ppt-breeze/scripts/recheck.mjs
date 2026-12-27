// Match on a unique, unchanged slide title, never on the old page number alone.
// File digests can differ after re-encoding even when all pixels are identical.
import {createHash} from 'node:crypto'
const sha=s=>createHash('sha256').update(s,'utf8').digest('hex')
const hash=s=>typeof s==='string'&&/^[\da-f]{64}$/.test(s)
export const headingRefs=doc=>doc.slides.map(s=>sha(s.title.replace(/\s+/g,' ').trim()))
const unique=(list,key)=>list.indexOf(key)===list.lastIndexOf(key)&&list.includes(key)

function proofSize(r){
  if(!r.package||typeof r.package!=='object'||Array.isArray(r.package)||
    r.package.slides!==undefined&&r.package.slides!==r.pages||r.renderCheck?.status!=='matched'||
    r.renderCheck.pptxSha256!==undefined&&!hash(r.renderCheck.pptxSha256)||
    !Array.isArray(r.renders)||r.renders.length!==r.pages)return
  const {width:w,height:h}=r.renders[0]||{}
  if(!Number.isInteger(w)||!Number.isInteger(h)||w<320||w>8192||Math.abs(w*9-h*16)>16)return
  if(r.renders.every((m,i)=>m?.page===i+1&&m.width===w&&m.height===h&&hash(m.sha256)))return w+' × '+h
}
// Transition cues may be anchored on the first, middle or last slide.
// Only accept the exact two- or three-slide notation produced by compareInk.
function span(f,count){
  if(f.page==='整稿')return
  if(f.code!=='page-transition'||f.end!==undefined)return [f.page,f.end??f.page]
  const m=/^翻页 ([1-9]\d{0,2}) → ([1-9]\d{0,2})(?: → ([1-9]\d{0,2}))?$/.exec(f.where)
  if(!m)return
  const a=+m[1],b=+m[2],c=+(m[3]||m[2])
  if(b===a+1&&(!m[3]||c===b+1)&&a<=f.page&&f.page<=c&&c<=count)return [a,c]
}
export function revisit(prev,next){
  if(prev?.version!==1||!Array.isArray(prev.findings)||prev.findings.length>5000||
    !Number.isInteger(prev.pages)||prev.pages<1||prev.pages>120||!Array.isArray(prev.headings)||
    prev.headings.length!==prev.pages||!prev.headings.every(hash)||
    !prev.findings.every(f=>f&&typeof f.code==='string'&&typeof f.where==='string'&&
    (f.page==='整稿'?f.end===undefined:Number.isInteger(f.page)&&f.page>0&&f.page<=prev.pages&&
    (f.end===undefined||Number.isInteger(f.end)&&f.end>=f.page&&f.end<=prev.pages))))
    throw Error('请传入包含逐页标题标识的上一轮 critique.json。旧版记录请先用原稿复核。')
  const a=proofSize(prev),b=proofSize(next),paired=!!a&&a===b
  const match=prev.headings.map(ref=>unique(prev.headings,ref)&&unique(next.headings,ref)?next.headings.indexOf(ref)+1:null)
  const visit=new Set(),current=new Set()
  for(const f of next.findings){
    const range=span(f,next.pages)
    if(range)current.add(f.code+'/'+range.join('/'))
  }
  const rows=prev.findings.map((f,i)=>{
    // A human location can itself be quoted prose. Refer back by finding ID.
    const where=f.code==='human'?'人工意见 '+(typeof f.id==='string'&&/^F\d{1,5}$/.test(f.id)?f.id:i+1):
      f.code==='page-transition'?'翻页':f.where
    const base={old:f.page,page:null,code:f.code,where}
    const range=span(f,prev.pages)
    if(!range)return {...base,status:'manual'}
    const [first,last]=range,pages=match.slice(first-1,last),start=pages[0],end=pages.at(-1)
    if(first!==last)Object.assign(base,{oldStart:first,oldEnd:last})
    for(const p of pages)if(p)for(const n of [p-1,p,p+1])if(n>=1&&n<=next.pages)visit.add(n)
    // A moved block must still be contiguous and in its original order.
    if(!start||!pages.every((p,j)=>p===start+j))return {...base,status:'manual'}
    base.page=match[f.page-1]
    if(start!==end)Object.assign(base,{start,end})
    const repeat=current.has(f.code+'/'+start+'/'+end)
    if(!paired)return {...base,status:repeat?'repeat':'unverified'}
    const same=pages.every((p,j)=>prev.renders[first-1+j].sha256===next.renders[p-1].sha256)
    return repeat?{...base,status:'repeat',same}:{...base,status:same?'unchanged':'compare'}
  })
  return {paired,neighbors:[...visit].sort((x,y)=>x-y),rows,...(a&&b&&!paired?{sizes:[a,b]}:{})}
}
export function revisitText(state){
  const status={manual:'无法按唯一页题和原顺序配对，请手动核对',repeat:'同类提醒仍在，检查是否同一处',
    unverified:'尚未比对放映图文件',unchanged:'放映图文件指纹相同，请核对保留理由',
    compare:'放映图文件指纹不同，请对照原意见复看'}
  const proof=state.paired?'两版放映图已分别与 PPTX 核对，尺寸相同。重新编码也可能改变文件指纹。':
    state.sizes?'两版放映图尺寸不同（'+state.sizes.join(' 与 ')+'），请按相同尺寸重新导出。':
    '缺少与各自 PPTX 核对过的同尺寸放映图，未比对文件指纹。'
  const label=(p,end)=>'第 '+p+(end?'–'+end:'')+' 页'
  const location=s=>s.replace(/\s+/g,' ').replace(/([\\|*_<>$`[\]])/g,'\\$1')
  return ['','## 上轮意见复查','',
    '按唯一同名页配对。提示消失不等于问题解决。'+proof,
    '复看本页及相邻页　'+(state.neighbors.join('、')||'按页题另行对应'),'',
    ...state.rows.map(r=>r.old==='整稿'?'- 整稿　'+location(r.where)+'　请对照两版手动核对':
      '- 原'+label(r.oldStart??r.old,r.oldEnd)+(r.page?' → '+label(r.start??r.page,r.end):'')+
      '　'+location(r.where)+'　'+status[r.status]+(r.same===undefined?'':'。'+status[r.same?'unchanged':'compare'])),''].join('\n')
}
