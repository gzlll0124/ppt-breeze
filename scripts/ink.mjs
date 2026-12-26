// Slide neighbours matter more than swatch names. Measure real PNG frames only.
// The observations below are for a human, never an instruction to desaturate or move.
import {inflateSync} from 'node:zlib'
import {units} from './model.mjs'
const luma=([r,g,b])=>(54*r+183*g+19*b)/256
const sat=c=>Math.max(...c)-Math.min(...c)
const rnd=n=>Math.round(n*1000)/1000
function paeth(a,b,c){
  const p=a+b-c,x=Math.abs(p-a),y=Math.abs(p-b),z=Math.abs(p-c)
  return x<=y&&x<=z?a:y<=z?b:c
}
function raster(buf){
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
  if(b===1&&!palette)return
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
    return [0,1,2].map(k=>255-(255-p[i+k])*a)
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
export function readingBox({x,y,w,h,lines,raw,partIndex,fs}){
  const area={x,y,w,h,lines:lines.length,manual:raw.includes('\n'),part:partIndex}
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
// A single intentionally short line or a caption is not a column-wide issue.
function lineEnds(px,areas,paper){
  const samples=[]
  for(const a of areas){
    if(a.x<0||a.y<0||a.x+a.w>1280.1||a.y+a.h>720.1||a.lines<2||a.lines>10||a.h<40||a.w<300)continue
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
    if(ends.length===a.lines)samples.push({x:Math.round(a.x),width:Math.round(a.w),part:a.part,manual:a.manual,ends,...(a.quantityBreak?{quantityBreak:a.quantityBreak}:{})})
  }
  return samples
}
export function inspectInk(buf,areas=[]){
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
  const lines=center>215&&light/n>.62?lineEnds(px,areas,center):[]
  return {...(lines.length?{lines}:{}),rgb:avg.map(Math.round),brightness:Math.round(lum),dark:rnd(dark/n),saturated:rnd(strong/n),light:rnd(light/n),...(halves?{columns:halves}:{})}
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
    const short=m?.lines?.filter(a=>a!==cut&&Math.max(...a.ends)<.79)||[]
    const group=short.map(a=>short.filter(b=>Math.abs(a.x-b.x)<24&&Math.abs(a.width-b.width)<48)).find(g=>g.length>=2)
    if(!group)continue
    const rates=group.map(a=>Math.round(Math.max(...a.ends)*100)+'%')
    candidates.push({page:i+1,where:'实机正文行长',code:'short-column',
      evidence:'同一栏里有 '+group.length+' 段英文，最长行约占文字框的 '+rates.join('、')+'。'+(group.some(a=>a.manual)?'其中有手动换行。':''),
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
  return '<nav style="display:flex;gap:4px;flex-wrap:wrap;margin-bottom:8px">'+bars.join('')+'</nav><p>色带取自放映图的大色面均值。'+(list?'连看这几处，再判断转场是否有意。'+list:'请连看首尾和相邻页，核对明暗变化。')+(review.frames.every(Boolean)?'':'空缺色条表示该页未采样。')+'</p>'
}
