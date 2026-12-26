// Describe a specific reason for trying a variant. Neither the heading
// hierarchy nor deliberate whitespace can be decided from geometry alone.
const bold=n=>{
  const heavy=v=>v.bold||/(?:semi|demi)?bold|black|heavy/i.test(v.font||'')
  const words=n.runs?.flat().filter(r=>/[\p{L}\p{N}]/u.test(r.text))
  return heavy(n)||!!(words?.length&&words.every(heavy))
}
const close=(a,b,range)=>Math.abs(a-b)<=range
const aligned=(a,b)=>a.align===b.align&&close(
  a.x+a.w*({center:.5,right:1}[a.align]||0),
  b.x+b.w*({center:.5,right:1}[b.align]||0),16)
function subhead(nodes,report){
  const headings=nodes.filter(n=>n.type==='text'&&n.role==='subhead'&&n.name!=='Title'&&!n.fill)
  for(const h of headings){
    if(bold(h))continue
    const b=nodes.filter(n=>n.type==='text'&&n!==h&&!['Source','Page number'].includes(n.name)&&n.y>=h.y+h.h-1&&n.y-h.y-h.h<=h.fs*1.9&&aligned(h,n))
      .sort((a,b)=>a.y-b.y)[0]
    if(!b||b.role!=='text'||b.fill||h.color!==b.color||h.fs>b.fs*(h.font===b.font?1.16:1.11))continue
    if(h.runs?.flat().some(r=>r.color&&r.color!==h.color))continue
    report('subhead-contrast','小标题与说明','“'+h.raw.slice(0,48)+'”和下方说明同色、字号相近，标题也较轻。','快速浏览时，分组名称容易被当成正文的一部分。','先用字重或段间距分清两层，再看是否需要调大。已有稳定的分组线索时可以保留。')
    break
  }
}
function spacing(nodes,report){
  const rows=nodes.filter(n=>n.type==='picture').sort((a,b)=>a.x-b.x)
  const first=rows[0],last=rows.at(-1)
  if(rows.length<3||rows.length>5||first.h<145||rows.some(n=>n.zoom||!close(n.y,first.y,5)||!close(n.h,first.h,5)||!close(n.w,first.w,first.w*.10)))return
  const gaps=rows.slice(1).map((n,i)=>n.x-rows[i].x-rows[i].w)
  const gap=gaps.reduce((s,n)=>s+n,0)/gaps.length
  const l=first.x,r=1280-last.x-last.w
  if(gap<0||Math.max(...gaps)-Math.min(...gaps)>Math.max(gap*.22,5)||
    Math.min(l,r)<192||Math.min(l,r)<gap*3.2||Math.abs(l-r)>52)return
  // No asymmetric copy, adjacent labels, flow arrows or an intentional
  // contact sheet. Count the fitted image, not an unfilled placement slot.
  if(gap<5||nodes.some(n=>n.type!=='picture'&&(n.type==='rule'?
    Math.min(n.y,n.y2)<first.y+first.h&&Math.max(n.y,n.y2)>first.y:
    n.y<first.y+first.h&&n.y+n.h>first.y)))return
  report('picture-spacing','并排图片的外侧留白','按实际图片边界，左右各留约 '+Math.round(l)+'、'+Math.round(r)+' 像素，图间平均 '+Math.round(gap)+' 像素。','等高的比较图可能聚在中央，画布两侧未参与阅读。','锁定比例、顺序和整组中心，另试稍宽的间距。若视线难以追踪同一位置，保留较紧的原排法。')
}
export function reviewReadingDistance(nodes,report){
  subhead(nodes,report)
  spacing(nodes,report)
}
