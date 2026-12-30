// Slide neighbours matter more than swatch names. Measure real PNG frames only.
// The observations below are for a human, never an instruction to desaturate or move.
import {inflateSync} from 'node:zlib'
import {units,imageSize} from './model.mjs'
import {intervalInk,intervalNote} from './interval-ink.mjs'
const luma=([r,g,b])=>(54*r+183*g+19*b)/256
const sat=c=>Math.max(...c)-Math.min(...c)
const rnd=n=>Math.round(n*1000)/1000
function paeth(a,b,c){
  const p=a+b-c,x=Math.abs(p-a),y=Math.abs(p-b),z=Math.abs(p-c)
  return x<=y&&x<=z?a:y<=z?b:c
}
function raster(buf,opaqueOnly=false){
  if(!Buffer.isBuffer(buf)||buf.length<45||buf.subarray(0,8).toString('hex')!=='89504e470d0a1a0a'||buf.readUInt32BE(8)!==13||buf.toString('ascii',12,16)!=='IHDR')return
  const w=buf.readUInt32BE(16),h=buf.readUInt32BE(20),b=({2:3,3:1,6:4})[buf[25]]
  if(!b||w<32||h<18||w>8192||h>4608||w*h>10000000||buf[24]!==8||buf[26]||buf[27]||buf[28])return
  const chunks=[]
  let palette=null,alpha=null
  for(let i=33,n=0;i+12<=buf.length;){
    const len=buf.readUInt32BE(i),k=buf.toString('ascii',i+4,i+8)
    if(++n>16384||i+12+len>buf.length)return
    if(k==='IDAT')chunks.push(buf.subarray(i+8,i+8+len))
    else if(k==='IEND')break
    else if(k==='PLTE'&&len>0&&len<=768&&len%3===0)palette=buf.subarray(i+8,i+8+len)
    else if(k==='tRNS'&&len<=256&&b===1)alpha=buf.subarray(i+8,i+8+len)
    else if(k==='tRNS'||k==='acTL')return
    i+=12+len
  }
  if(b===1&&(!palette||opaqueOnly&&alpha))return
  const stride=w*b+1,size=stride*h,p=inflateSync(Buffer.concat(chunks),{maxOutputLength:size})
  if(p.length!==size)return
  for(let j=0;j<size;j+=stride){
    const f=p[j]
    if(f>4)return
    if(!f)continue
    for(let i=j+1;i<j+stride;i++){
      const a=i-j>b?p[i-b]:0,u=j?p[i-stride]:0,c=j&&i-j>b?p[i-stride-b]:0
      p[i]=(p[i]+(f===1?a:f===2?u:f===3?(a+u)>>1:paeth(a,u,c)))&255
    }
  }
  if(b===1){
    const cache=Array.from({length:palette.length/3},(_,n)=>{
      const a=(alpha?.[n]??255)/255
      return [0,1,2].map(k=>255-(255-palette[n*3+k])*a)
    })
    if(cache.length<256)for(let i=0;i<size;i+=stride)for(let j=i+1;j<i+stride;j++)if(!cache[p[j]])return
    return (x,y)=>cache[p[Math.floor(y*h)*stride+1+Math.floor(x*w)]]
  }
  return (x,y)=>{
    const i=Math.min(h-1,Math.floor(y*h))*stride+1+b*Math.min(w-1,Math.floor(x*w)),a=b===4?p[i+3]/255:1
    if(opaqueOnly&&a<1)return
    return [0,1,2].map(k=>255-(255-p[i+k])*a)
  }
}
// Inspect the *visible crop*. Transparent whitespace belongs to the paper,
// not to the image. Limit decompression across a deck and never save pixels.
export function whitePaperReview(paper){
  let pixelsLeft=32_000_000
  const seen=new Map()
  const prefix='data:image/png;base64,'
  if(!paper||paper==='FFFFFF')return ()=>false
  return v=>{
    if(v?.type!=='picture'||v.zoom||v.w*v.h<1280*720*.052||!v.image?.startsWith(prefix))return false
    const key=(v.crop||[]).join(',')
    if(seen.get(v.image)?.has(key))return seen.get(v.image).get(key)
    let match=false
    try{
      const {w,h}=imageSize(atob(v.image.slice(prefix.length,prefix.length+48)))
      if(!w||!h||w*h>pixelsLeft||w*h>10000000||w<48||h<32)return false
      if(v.crop&&(v.imageWidth!==w||v.imageHeight!==h))return false
      const [x,y,cw,ch]=v.crop||[0,0,w,h]
      if(cw<48||ch<32||x<0||y<0||x+cw>w||y+ch>h)return false
      pixelsLeft-=w*h
      const sample=raster(Buffer.from(v.image.slice(prefix.length),'base64'),true)
      if(!sample)return false
      const at=(i,j)=>sample((x+i*cw)/w,(y+j*ch)/h)
      // Uniform bright margins + a non-blank field. A single white
      // foreground patch in a photo is not evidence of a white frame.
      const nearWhite=c=>c&&Math.min(...c)>=252
      let dark=0,white=0
      const edges=[0,0,0,0]
      for(let n=0;n<40;n++){
        const t=(n+.5)/40
        for(const [j,c] of [at(t,.013),at(.987,t),at(t,.987),at(.013,t)].entries())if(nearWhite(c))edges[j]++
        for(let m=0;m<24;m++){
          const c=at(t,(m+.5)/24)
          if(nearWhite(c))white++
          else if(c&&luma(c)<205)dark++
        }
      }
      match=Math.min(...edges)>=34&&white>480&&dark>=9
    }catch{return false}
    if(!seen.has(v.image))seen.set(v.image,new Map())
    seen.get(v.image).set(key,match)
    return match
  }
}

function columns(px,paper){
  // Use an interior gutter only when it exists. Omit the title band and sources.
  // Four quantiles dampen the effect of isolated punctuation and bullet tails.
  const w=320,h=180,hits=new Uint16Array(w),bins=[new Uint32Array(h),new Uint32Array(h)]
  for(let y=43;y<159;y++)for(let x=12;x<w-12;x++){
    const c=px((x+.5)/w,(y+.5)/h)
    if(Math.abs(luma(c)-paper)>57){
      hits[x]++
      bins[x<160?0:1][y]++
    }
  }
  let left=159,right=160
  while(left>=12&&!hits[left])left--
  while(right<w-12&&!hits[right])right++
  if(right-left<8||right-left>125)return
  const mid=bins.map(data=>{
    const mass=data.reduce((a,b)=>a+b,0)
    if(mass<135)return
    function q(t){let s=0;for(let i=0;i<data.length;i++){s+=data[i];if(s>=mass*t)return i}}
    if(q(.95)-q(.05)<16)return
    return {mass,mid:Math.round((q(.05)+q(.25)+q(.75)+q(.95)+2)*720/(4*h))}
  })
  const [a,b]=mid
  if(!a||!b||Math.max(a.mass,b.mass)>5*Math.min(a.mass,b.mass))return
  return {leftY:a.mid,rightY:b.mid,difference:b.mid-a.mid,gutter:(right-left-1)*4}
}
// Only check a forced break in ordinary English prose when a linking
// word and its quantity straddle it. Keep words out of the image metrics.
export function readingBox({x,y,w,h,lines,raw,partIndex,fs,nativeWrap}){
  const area={x,y,w,h,lines:lines.length,manual:raw.includes('\n'),part:partIndex}
  if(Number.isFinite(fs))area.fs=fs
  if(nativeWrap)area.nativeWrap=true
  if(!area.manual||raw.split('\n').length!==lines.length)return area
  for(let i=0;i<lines.length-1;i++){
    if(!/\b(?:by|of|to|from|at|was|were|is|are|than|reached|exceeded|below|above|over|under)$/iu.test(lines[i].trim()))continue
    const m=/^([+−~-]?\d+(?:,\d{3})*(?:\.\d+)?[%×]?)(?=\s|$|[.,;!?](?:\s|$))/u.exec(lines[i+1].trim())
    if(m){
      // Space for the numeral alone is a reason to try another phrasing.
      // It does not prove that its whole unit or interval will fit.
      area.quantityBreak={line:i,need:(units(' '+m[1])*1.1*fs+4)/w}
      break
    }
  }
  return area
}
// Look at ink inside the actual body boxes, not estimated character counts.
// For natural wrapping the number of visible lines can change. Find ink bands
// in the actual frame. Never import words or assume a fixed line baseline.
function inkBands(px,a,paper){
  const groups=[],lead=a.lines?a.h/a.lines:12
  let current
  for(let y=1;y<a.h-1;y++){
    let first=a.w,last=0,count=0
    for(let x=1;x<a.w-.5;x+=2){
      const c=px((a.x+x)/1280,(a.y+y)/720)
      if(c&&paper-luma(c)>76){first=Math.min(first,x);last=x;count++}
    }
    if(count<2)continue
    if(!current||y-current.bottom>Math.max(3,lead*.15)){
      current={top:y,left:first,right:last};groups.push(current)
    }
    current.bottom=y
    current.left=Math.min(first,current.left)
    current.right=Math.max(last,current.right)
  }
  return groups.filter(g=>g.bottom-g.top>=lead*.21)
}
function renderedEnds(px,a,paper){
  const rows=inkBands(px,a,paper),lead=a.h/a.lines
  if(!rows.length||rows.length>a.lines+1||rows.some(g=>g.left>a.w*.09||g.bottom-g.top>lead*1.15))return []
  return rows.map(g=>rnd(g.right/a.w))
}
// A free-standing left-aligned column beside evidence. Keep the words out
// of the report. A second picture, swatches or a stepped layout need an eye.
export function rightColumn(nodes,parts=[]){
  const title=nodes.find(n=>n.name==='Title'&&n.role!=='display'&&!n.fill)
  const side=nodes.find(n=>['picture','lattice','chart','interval','table','sketch','relations'].includes(n.type)&&
    n.x+n.w/2<640&&n.w>=320&&n.h>=180)
  if(!title||!side)return
  const body=nodes.filter(n=>!['Title','Source','Page number'].includes(n.name))
  const items=body.filter(n=>n.x>=side.x+side.w).sort((a,b)=>a.y-b.y)
  if(!items.length||items.length>12||items.some((n,i)=>n.align!=='left'||n.fill||parts[n.partIndex]?.seriesKey||
    n.type!=='equation'&&!(n.type==='text'&&['subhead','text'].includes(n.role))||
    Math.abs(n.x-items[0].x)>18||i&&n.y<items[i-1].y+items[i-1].h-1))return
  if(!items.some(n=>n.type==='text')||!items.some(n=>n.type==='equation'||n.role==='text'&&!n.bold))return
  // A full-width conclusion or a crossing illustration uses the apparent gap.
  if(body.some(n=>!items.includes(n)&&(n.x2??n.x+n.w)>items[0].x&&Math.max(n.y,n.y2??n.y+n.h)>items[0].y))return
  const box=({x,y,w,h,type,lines})=>({x,y,w,h,...(type==='text'?{lines:lines.length}:{})})
  return {title:box(title),side:box(side),items:items.map(box)}
}
function columnInk(px,column,paper){
  const {title,side,items}=column||{}
  if(!Array.isArray(items)||!items.length||items.length>12||[title,side,...items].some(a=>!a||
    ![a.x,a.y,a.w,a.h].every(Number.isFinite)||a.x<0||a.y<0||a.w<=0||a.h<=0||a.x+a.w>1280.1||a.y+a.h>720.1))return
  const rows=[]
  for(const a of items){
    const bands=inkBands(px,a,paper)
    if(!bands.length||Math.min(...bands.map(b=>b.left))>a.w*.09||a.lines&&bands.length>a.lines+1)return
    for(const b of bands)rows.push({left:a.x+b.left,right:a.x+b.right,top:a.y+b.top,bottom:a.y+b.bottom})
  }
  const equations=items.filter(a=>!a.lines).length
  // A single fraction may leave several ink bands. It is still one expression.
  if(equations?items.length<3:rows.length<3)return
  const end=Math.max(...rows.map(b=>b.right)),width=end-Math.min(...rows.map(b=>b.left))
  const top=rows[0].top,base=rows.at(-1).bottom,height=base-top,right=1280-end,bottom=720-base
  if(right<width/2)return
  // Compare free space at the two edges. For a compact aside, check the
  // largest visible line against the title on this very same projection.
  const tall=height>width&&right>2*bottom
  let small
  if(!tall){
    if(equations||rows.length>6)return
    const largest=a=>Math.max(...a.map(b=>b.bottom-b.top+1))
    const glyph=largest(rows),heading=largest(inkBands(px,title,paper))
    if(glyph>heading/2)return
    small={lines:rows.length,glyph:Math.round(glyph),heading:Math.round(heading)}
  }
  const left=inkBands(px,side,paper)
  if(!left.length||right<2*(side.x+Math.min(...left.map(b=>b.left))))return
  const y=side.y+left[0].top,last=side.y+left.at(-1).bottom
  if(last-y<side.h*.5||Math.min(base,last)-Math.max(top,y)<.6*Math.min(last-y,height)||
     (tall?height<.7*(last-y):height>.6*(last-y)))return
  return {width:Math.round(width),height:Math.round(height),right:Math.round(right),bottom:Math.round(bottom),
    equations,...small}
}
function lineEnds(px,areas,paper,cover){
  const samples=[]
  for(const a of areas){
    if(a.x<0||a.y<0||a.x+a.w>1280.1||a.y+a.h>720.1||a.lines<2||a.lines>10||a.h<40||a.w<300)continue
    const caption=cover&&[cover.note,cover.byline].some(b=>b&&a.x===b.x&&a.y===b.y&&a.w===b.w&&a.h===b.h)
    const sample={x:Math.round(a.x),width:Math.round(a.w),part:a.part,fs:a.fs,...(caption?{coverText:true}:{})}
    if(a.nativeWrap){
      const ends=renderedEnds(px,a,paper)
      if(ends.length)samples.push({...sample,manual:false,ends,nativeWrap:true,estimated:a.lines})
      continue
    }
    const ends=[]
    for(let j=0;j<a.lines;j++){
      let first=a.w,end=0,weight=0
      for(let col=1;col<a.w-.5;col+=2){
        let filled=0
        for(let row=1;row<a.h/a.lines-1;row+=1.5){
          const c=px((a.x+col)/1280,(a.y+j*a.h/a.lines+row)/720)
          if(c&&paper-luma(c)>76)filled++
        }
        if(filled>=2){first=Math.min(first,col);end=col;weight++}
      }
      if(first>a.w*.09||weight<14)break
      ends.push(rnd(end/a.w))
    }
    if(ends.length===a.lines)samples.push({...sample,manual:a.manual,ends,...(a.quantityBreak?{quantityBreak:a.quantityBreak}:{})})
  }
  return samples
}
// A cover sentence has to share a column with the title. Omit the words
// and ignore adjacent labels, credits, overlaid art and detached captions.
export function coverPair(nodes){
  const title=nodes.find(v=>v.name==='Title'&&v.role==='display'&&v.type==='text'&&!v.fill)
  if(!title)return
  const aligned=v=>Math.abs((v.x+v.w/2)-(title.x+title.w/2))<.15*Math.min(v.w,title.w)||
    Math.abs(v.x-title.x)<32||Math.abs(v.x+v.w-title.x-title.w)<32
  const note=nodes.filter(v=>v.type==='text'&&v.role==='text'&&!v.fill&&['Subtitle','Annotation'].includes(v.name)&&
    v.y>=title.y+title.h-1&&v.y-title.y-title.h<=140&&aligned(v)&&v.fs>=18&&v.w>=220)
    .sort((a,b)=>a.y-b.y)[0]
  if(!note||!note.raw||units(note.raw)<5)return
  const bounds=({x,y,w,h})=>({x,y,w,h})
  const near=n=>n.x<note.x+note.w&&n.x+n.w>note.x
  const rest=nodes.filter(v=>v!==title&&v!==note&&Number.isFinite(v.h)&&Number.isFinite(v.w)&&near(v))
  if(rest.some(v=>v.y<note.y+note.h&&v.y+v.h>title.y+title.h))return
  const stop=rest.reduce((a,v)=>v.y>=note.y+note.h?Math.min(a,v.y):a,682)
  // On an authored cover accept an unlabelled team credit only alongside a
  // dated citation. An aligned paragraph or a manual break alone is not one.
  const byline=rest.find(v=>v.type==='text'&&v.y>=note.y+note.h&&aligned(v)&&
    (v.name==='Byline'||v.name==='Annotation'&&v.fs<note.fs&&v.lines?.length===2&&
      /(?:\b(?:Team|Collaboration|Consortium)|研究团队|课题组)$/u.test(v.raw)&&
      rest.some(s=>s.type==='text'&&s.lines?.length===1&&Math.abs(s.x-v.x)<12&&
        s.y>=v.y+v.h&&s.y-v.y-v.h<=v.lead&&/[,，]\s*(?:19|20)\d{2}年?$/u.test(s.raw))))
  return {title:bounds(title),note:bounds(note),...(byline?{byline:bounds(byline)}:{}),
    lead:note.lead,room:Math.max(0,stop-note.y-note.h)}
}
// Text boxes include ascender and descender space. Use the last visible
// title row and the first visible caption row in the exported frame.
function coverInk(px,pair,paper){
  if(!pair||!Number.isFinite(pair.lead)||pair.lead<16||pair.lead>96||!Number.isFinite(pair.room))return
  const rows=box=>{
    if(!box)return []
    const {x,y,w,h}=box
    if(![x,y,w,h].every(Number.isFinite)||x<0||y<0||w<32||h<12||x+w>1280.1||y+h>720.1)return []
    const groups=[]
    for(let r=Math.ceil(y);r<Math.floor(y+h);r++){
      let ink=0
      for(let c=Math.ceil(x);c<Math.floor(x+w);c+=2)if(paper-luma(px((c+.5)/1280,(r+.5)/720))>80)ink++
      if(ink>w*.37)return [] // large photo, fill or rule
      if(ink<2)continue
      const g=groups.at(-1)
      if(g&&r-g.last<=3)g.last=r
      else groups.push({first:r,last:r})
    }
    return groups.filter(g=>g.last-g.first>=6)
  }
  const last=rows(pair.title).at(-1),lines=rows(pair.note)
  if(!last||!lines.length||lines.length>4)return
  const gap=lines[0].first-last.last-1
  if(gap<0||gap>240)return
  return {gap,lines:lines.length,lead:rnd(pair.lead),spaceBelow:rnd(pair.room)}
}
// Retain the fitted picture bounds, not the larger slot the author gave it.
// Keep only geometry. A detail view or a mark could change the silhouette.
export function figureBox(slide,nodes){
  const pics=nodes.filter(n=>n.type==='picture')
  if(pics.length!==1)return
  const v=pics[0],{x,y,w,h}=v,part=slide.parts?.[v.partIndex]
  const prefix='data:image/png;base64,'
  if(v.zoom||v.marks?.length||v.labels?.length||typeof v.image!=='string'||!v.image.startsWith(prefix))return
  if(nodes.some(n=>n!==v&&n.x<x+w&&n.x+n.w>x&&n.y<y+h&&n.y+n.h>y))return
  // Legacy authoring files may use scaled dimensions of the same aspect.
  let native
  try{native=imageSize(atob(v.image.slice(prefix.length,prefix.length+48)))}catch{return}
  return {x,y,w,h,source:[native.w,native.h],...(v.crop?{crop:[...v.crop]}:{}),
    ...(part?.rect?{slot:[...part.rect]}:{})}
}
// Sample actual projected pixels. A light, uniform rim and repeatable ink
// colours help rule out photos. A lone label and a few stray pixels should
// not describe the bounds of a scientific drawing.
function figureInk(px,box,scale){
  if(!box)return
  const {x,y,w,h,source,crop}=box
  if(![x,y,w,h].every(Number.isFinite)||x<0||y<0||x+w>1280.1||y+h>720.1||w<245||h<135||
    !Array.isArray(source)||source.length!==2||!source.every(n=>Number.isInteger(n)&&n>0))return
  if(crop!==undefined&&(!Array.isArray(crop)||crop.length!==4||!crop.every(Number.isInteger)||
    crop[0]<0||crop[1]<0||crop[0]+crop[2]>source[0]||crop[1]+crop[3]>source[1]))return
  const [sw,sh]=crop?crop.slice(2):source
  if(!(sw>0&&sh>0&&Math.abs(w*sh/(h*sw)-1)<.005))return
  const rate=Math.min(scale,1.5,700/w,440/h),W=Math.floor(w*rate),H=Math.floor(h*rate)
  if(W<204||H<110)return
  const at=(i,j)=>px((x+(i+.5)*w/W)/1280,(y+(j+.5)*h/H)/720)
  const rim=[0,0,0],depth=Math.ceil(.04*H),total=depth*W*2
  let dark=0
  for(let j=0;j<depth;j++)for(let i=0;i<W;i++)for(const c of [at(i,j),at(i,H-1-j)]){
    if(luma(c)<229||sat(c)>26)dark++
    for(let k=0;k<3;k++)rim[k]+=c[k]/total
  }
  if(dark/total>.025)return
  const rows=new Uint16Array(H),cols=new Uint16Array(W)
  let mass=0,flat=0,previous=-1
  for(let j=0;j<H;j++)for(let i=0;i<W;i++){
    const [r,g,b]=at(i,j)
    if(Math.max(rim[0]-r,rim[1]-g,rim[2]-b)<48){previous=-1;continue}
    rows[j]++;cols[i]++;mass++
    const key=(r<<16)|(g<<8)|b
    if(i&&key===previous)flat++
    previous=key
  }
  if(mass<.024*W*H||mass>.54*W*H||flat<.14*mass)return
  const extent=axis=>{
    let start=-1,end=-1,count=0
    for(let j=0;j<axis.length;j++)if(axis[j]>=2&&(axis[j-1]>=2||axis[j+1]>=2)){
      if(start<0)start=j
      end=j+1;count++
    }
    if(start>=0&&count>=.84*(end-start))return [start,end-start]
  }
  const a=extent(cols),b=extent(rows)
  if(!a||!b||b[1]*h/H<52||mass>.73*a[1]*b[1])return
  const bounds=[x+a[0]*w/W,y+b[0]*h/H,a[1]*w/W,b[1]*h/H]
  return {source,...(crop?{crop}:{}),frame:[x,y,w,h].map(rnd),bounds:bounds.map(rnd),coverage:[rnd(a[1]/W),rnd(b[1]/H)]}
}
export function inspectInk(buf,areas=[],cover,figure,column,rows){
  let px
  try{px=raster(buf)}catch{return null}
  if(!px)return null
  let dark=0,strong=0,light=0,lum=0
  const avg=[0,0,0],paper=[]
  // Median per tile ignores most type and thin rules. Big pictures still count.
  const w=32,h=18,n=w*h
  for(let j=0;j<h;j++)for(let i=0;i<w;i++){
    const pts=[]
    for(let y=0;y<3;y++)for(let x=0;x<3;x++)pts.push(px((i+(x+.5)/3)/w,(j+(y+.5)/3)/h))
    const c=pts.sort((a,b)=>luma(a)-luma(b))[4],v=luma(c),s=sat(c)
    for(let k=0;k<3;k++)avg[k]+=c[k]/n
    if(!i||i===w-1||!j||j===h-1)paper.push(v)
    dark+=v<125?1:0
    strong+=s>92&&v<220?1:0
    light+=v>221&&s<50?1:0
    lum+=v/n
  }
  const center=paper.sort((a,b)=>a-b)[Math.floor(paper.length/2)]
  const halves=light/n>.76&&center>220?columns(px,center):undefined
  const opening=center>215&&light/n>.62?coverInk(px,cover,center):undefined
  const lines=center>215&&light/n>.62?lineEnds(px,areas,center,opening?cover:undefined):[]
  const profile=figure&&center>220&&light/n>.70?figureInk(px,figure,buf.readUInt32BE(16)/1280):undefined
  const right=column&&center>220&&light/n>.70&&buf.readUInt32BE(16)>=640?columnInk(px,column,center):undefined
  const interval=rows&&center>215&&light/n>.62&&Math.abs(buf.readUInt32BE(16)*9-buf.readUInt32BE(20)*16)<=16?
    intervalInk((x,y)=>x>=0&&x<1280&&y>=0&&y<720&&center-luma(px(x/1280,y/720))>65,rows,buf.readUInt32BE(16)/1280):undefined
  return {...(interval?{interval}:{}),...(right?{rightColumn:right}:{}),...(profile?{figure:profile}:{}),...(opening?{opening}:{}),...(lines.length?{lines}:{}),rgb:avg.map(Math.round),brightness:Math.round(lum),dark:rnd(dark/n),saturated:rnd(strong/n),light:rnd(light/n),...(halves?{columns:halves}:{})}
}
function figureNote(f,page){
  if(!f||![f.coverage,f.frame,f.bounds,f.source].every(Array.isArray))return
  const [wide,tall]=f.coverage,[,y,w,h]=f.frame,[,top,iw,ih]=f.bounds
  const above=top-y,below=y+h-top-ih
  if(wide<.92||tall>.79||iw<1.95*ih||h-ih<48||Math.min(above,below)<.08*h)return
  const dims=(a,b)=>Math.round(a)+' × '+Math.round(b)
  const origin='原图 '+dims(...f.source)+(f.crop?'，裁片 '+dims(...f.crop.slice(2)):'')
  return {page,priority:'P3',code:'figure-profile',source:'放映图取样',where:'图内留白与主体比例',
    evidence:origin+' 像素。按 1280 × 720 折算，工作稿等比放置约 '+dims(w,h)+'，放映图可见笔迹约 '+dims(iw,ih)+'，占图宽 '+Math.round(wide*100)+'%、图高 '+Math.round(tall*100)+'%。图内上方约留 '+Math.round(above)+' 像素，下方约留 '+Math.round(below)+' 像素。',
    impact:'横向轮廓接近图边，上下仍有浅色余量。主体可能本就较宽，单凭轮廓无法判断原始坐标比例。',
    fix:'对照原图、'+(f.crop?'裁切范围、':'')+'坐标轴和标尺。横向形态有意义时保留，必要时调整图文占比或换等价视图，勿单向拉伸。'}
}
export function compareInk(frames){
  const boundaries=[],candidates=[]
  for(let i=1;i<frames.length;i++){
    const a=frames[i-1],b=frames[i]
    if(!a||!b){boundaries.push(null);continue}
    const d=Math.abs(a.dark-b.dark),s=Math.abs(a.saturated-b.saturated),y=Math.abs(a.brightness-b.brightness)
    const rgb=Math.max(...b.rgb.map((v,k)=>Math.abs(v-a.rgb[k])))
    const cue=(d>=.22&&y>=29)||(s>=.23&&rgb>=32)||y>=55||rgb>=91
    boundaries.push({from:i,to:i+1,brightnessDelta:b.brightness-a.brightness,darkDelta:rnd(b.dark-a.dark),saturatedDelta:rnd(b.saturated-a.saturated),channelDelta:rgb,cue})
  }
  for(let i=0;i<boundaries.length;i++){
    const x=boundaries[i],z=boundaries[i+1]
    if(!x?.cue)continue
    const peak=z?.cue&&Math.abs(z.brightnessDelta+x.brightnessDelta)<30&&Math.max(...frames[i].rgb.map((v,k)=>Math.abs(v-frames[i+2].rgb[k])))<=50
    const p=peak?x.to:(i===0&&frames.length>2?1:x.to)
    const range=peak?x.from+' → '+x.to+' → '+z.to:x.from+' → '+x.to
    const details=frames.slice(i,i+(peak?3:2))
    const values=k=>details.map(a=>Math.round(a[k]*100)+'%').join(' → ')
    const info=details.map(a=>a.brightness).join(' → ')
    candidates.push({page:p,where:'翻页 '+range,code:'page-transition',
      evidence:'大色面亮度估计（0–255）为 '+info+'，深色面积约 '+values('dark')+'，高饱和面积约 '+values('saturated')+'。',
      impact:'照片、章节切换和开场构图都可能产生这种跨度。连看前后页，判断变化是否帮助讲述。',
      fix:'若变化缺少铺垫，先缩小色面或提亮同色，再试延续到邻页的低强度渐变。保留有意的反差。'})
    if(peak)i++
  }
  for(const [i,m] of frames.entries()){
    const interval=intervalNote(m?.interval,i+1)
    if(interval)candidates.push(interval)
    const note=figureNote(m?.figure,i+1)
    if(note)candidates.push(note)
    const h=i===0&&m?.opening
    if(h&&h.lines>1&&h.lead>0&&h.spaceBelow>.5*h.lead&&
       (h.gap<h.lead||(h.gap<1.85*h.lead&&h.spaceBelow>4*h.lead))){
      candidates.push({page:1,code:'cover-spacing',where:'封面题名和说明',
        evidence:'按 1280 × 720 折算，题名与下方 '+h.lines+' 行说明之间约有 '+h.gap+' 像素的可见间距。',
        impact:'长说明可能被读成标题的延续。实际字形、画面重心和刻意紧排都会影响判断。',
        fix:'先看缩略图。可把整句下移约三分之一行，再核对图、署名与页边。已能看出层级时，保留原位。'})
    }
    const cut=m?.lines?.find(a=>{
      const b=a.quantityBreak
      return a.manual&&b&&a.ends[b.line]<.79&&a.ends[b.line]+b.need<.94
    })
    if(cut){
      const line=cut.quantityBreak.line
      candidates.push({page:i+1,where:'英文读数断行',code:'quantity-break',
        evidence:'一段英文在第 '+(line+1)+' 行手动断开。该行用到文字框约 '+Math.round(cut.ends[line]*100)+'% 的宽度，读数落在下一行。',
        impact:'比较关系可能被切断，右侧也可能留出无意的空白。',
        fix:'试排更短的句子，或放开手动换行。数值、区间和单位尽量一起读，必要时保留原断行。按相同字体复看实际行宽。'})
    }
    const pos=a=>a.part==null?'正文':'正文 part.'+a.part
    const spill=m?.lines?.find(a=>a.nativeWrap&&a.ends.length>a.estimated)
    if(spill)candidates.push({page:i+1,code:'wrap-height',priority:'P1',where:pos(spill),
      evidence:'实机图有 '+spill.ends.length+' 行笔迹，原先预留 '+spill.estimated+' 行。',
      impact:'字体替换或新断点可能让正文进入邻图区域。',
      fix:'优先检查上下边缘。核对字体，放宽文字区或缩短句子。需要控制断点时选择固定换行，再看实机图。'})
    const tail=m?.lines?.find(a=>a.nativeWrap&&a.ends.length>=2&&a.ends.at(-1)*a.width<3.65*a.fs&&a.ends.at(-1)<.24)
    if(tail)candidates.push({page:i+1,code:'short-tail',where:pos(tail),
      evidence:'末行可见文字约占框宽 '+Math.round(tail.ends.at(-1)*100)+'%。',
      impact:'可能只剩一个短词。短而完整的句尾、读数或单位组合也会出现这种形状。',
      fix:'读一次句尾，尝试删一个冗词或略放宽文字区。不要为追求两行等长而提前折回。'})
    const c=m?.rightColumn
    if(c){
      if(cut||spill||tail)continue
      const kind=c.equations?'文字和公式':'文字'
      candidates.push({page:i+1,code:'short-column',where:'右栏'+kind,priority:'P3',
        evidence:'按 1280 × 720 折算，右栏'+kind+'的可见范围约 '+c.width+' × '+c.height+' 像素，距右边约 '+c.right+'，距下边约 '+c.bottom+'。'+
          (c.lines?'共 '+c.lines+' 行，最高一行字形约 '+c.glyph+' 像素，标题约 '+c.heading+' 像素。':''),
        impact:c.lines?'远看时，这几行说明可能读不清。':'右栏向下延伸，右侧仍有较宽的空白。核对说明与左图能否一起读。',
        fix:c.lines?'试放大说明或移近对应证据。简短图注已清楚时保留。':c.equations?
          '试把条件与结果放在一起，调整分组或间距。保留有意的错落，别拉伸公式或补字填空。':
          '先看自然换行，再试调栏宽和间距。保留有意的错落和短句。'})
      continue
    }
    const short=m?.lines?.filter(a=>!(h&&a.coverText)&&a!==cut&&a.ends.length>=2&&Math.max(...a.ends)<.79)||[]
    const group=short.map(a=>short.filter(b=>Math.abs(a.x-b.x)<24&&Math.abs(a.width-b.width)<48)).find(g=>g.length>=2)
    if(!group){
      const a=short.find(a=>a.fs&&a!==tail&&(1-Math.max(...a.ends))*a.width>=Math.max(90,a.fs*3.2))
      if(a)candidates.push({page:i+1,where:pos(a),code:'short-paragraph',
        evidence:'这一段的 '+a.ends.length+' 行都停在框宽的 '+Math.round(Math.max(...a.ends)*100)+'% 以内。'+(a.manual?'有显式分行。':''),
        impact:'单段正文与右侧图像或页边之间可能出现连续空档。',
        fix:'先看相邻图文。试让下一组词自然接上，或把说明放回对应图表旁。保留有用途的留白。'})
      continue
    }
    const rates=group.map(a=>Math.round(Math.max(...a.ends)*100)+'%')
    candidates.push({page:i+1,where:'实机正文行长',code:'short-column',
      evidence:'同一栏里有 '+group.length+' 段正文，最长行约占文字框的 '+rates.join('、')+'。'+(group.some(a=>a.manual)?'其中有手动换行。':''),
      impact:'按字符估算的行宽可能比实际字体宽，导致提前断行。',
      fix:'先看主图。密集证据旁的短注可以留。若图很简单、文字却零散，试放大正文、合并短句或放开过早的断行，再看实机图。保留刻意停顿。'})
  }
  return {frames,boundaries,candidates}
}
export function strip(review){
  const bars=review.frames.map((m,i)=>{
    const color=m?'rgb('+m.rgb.join(',')+')':'transparent'
    return '<a href="#p'+(i+1)+'" style="text-decoration:none;color:#27313b;width:46px;text-align:center"><span style="display:block;height:20px;border:1px solid #0001;background:'+color+'"></span>'+(i+1)+'</a>'
  })
  if(!review.frames.some(Boolean))return ''
  const list=review.candidates.map(o=>'<a style="color:#314b65;margin-right:1em" href="#p'+o.page+'">'+o.where+'</a>').join('')
  return '<nav style="display:flex;gap:4px;flex-wrap:wrap;margin-bottom:8px">'+bars.join('')+'</nav><p>色带取自放映图的大色面均值。'+(list?'点击提示查看原页，结合前后页判断是否需要调整。'+list:'请连看首尾和相邻页，核对明暗变化。')+(review.frames.every(Boolean)?'':'空缺色条表示该页未采样。')+'</p>'
}
