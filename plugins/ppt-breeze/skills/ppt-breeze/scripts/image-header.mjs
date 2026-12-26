// Shared PNG/JPEG orientation and size checks for lossless panel extraction
// and linked research details. The input is a local Node.js Buffer.
// Check container boundaries and orientation without decoding the pixels.
import {inflateSync} from 'node:zlib'
const check=(ok,msg)=>{if(!ok)throw Error(msg)}
const pngMagic=Buffer.from('89504e470d0a1a0a','hex')
export const orientationError='图像含旋转、镜像或无效的方向元数据。请先将副本转正并清除方向标记，再按副本量取裁框。'

// JPEG APP1 Exif and PNG eXIf both carry a TIFF IFD0. Do not use display-oriented
// coordinates as raw coordinates, even when a mirror leaves the size unchanged.
function checkExif(t){
  const order=t.toString('latin1',0,2)
  check(t.length>=8&&['II','MM'].includes(order),orientationError)
  const u16=i=>order==='II'?t.readUInt16LE(i):t.readUInt16BE(i)
  const u32=i=>order==='II'?t.readUInt32LE(i):t.readUInt32BE(i)
  const offset=u32(4)
  check(u16(2)===42&&offset>=8&&offset+2<=t.length,orientationError)
  const count=u16(offset)
  check(offset+2+12*count+4<=t.length,orientationError)
  for(let k=0;k<count;k++){
    const i=offset+2+12*k
    if(u16(i)===0x112)check(u16(i+2)===3&&u32(i+4)===1&&u16(i+8)===1,orientationError)
  }
}
export function checkXmp(data){
  // A second orientation hint in an XMP packet would be ambiguous after stripping.
  const xml=data.toString('utf8')
  check(!/\bOrientation\s*(?:=|>)/i.test(xml),orientationError)
}
// PNG XMP normally uses plain iTXt. Inspect compressed copies of this key
// too, without inflating arbitrary comments or any of the image data.
function checkPngText(type,data,budget){
  const keyEnd=data.indexOf(0)
  let i=keyEnd+1
  const xmp=keyEnd>=0&&data.toString('latin1',0,keyEnd)==='XML:com.adobe.xmp'
  if(type==='tEXt'||(type==='iTXt'&&data[i]===0)){
    // A free-text caption such as "Orientation=horizontal" is not a TIFF tag.
    if(xmp||data.includes('tiff:Orientation'))checkXmp(data)
    return 0
  }
  if(!xmp)return 0
  if(type==='iTXt')check(data[i++]===1,orientationError)
  check(data[i++]===0,orientationError)
  if(type==='iTXt'){
    // The language tag and translated keyword are NUL-terminated.
    for(let j=0;j<2;j++){
      i=data.indexOf(0,i)+1
      check(i>0,orientationError)
    }
  }
  let xml
  try{xml=inflateSync(data.subarray(i),{maxOutputLength:budget})}
  catch{throw Error('PNG 的 XMP 数据损坏或解压后超过 8 MiB，无法核对图像方向。')}
  checkXmp(xml)
  return xml.length
}
export function inspectPng(b){
  check(b.length>=33&&b.subarray(0,8).equals(pngMagic)&&b.readUInt32BE(8)===13&&
    b.toString('ascii',12,16)==='IHDR','扩展名与内容不符或 PNG 头损坏')
  let idatBytes=0,xmpBudget=8*1024*1024
  for(let i=8;i+12<=b.length;){
    const n=b.readUInt32BE(i),type=b.toString('ascii',i+4,i+8)
    check(i+12+n<=b.length,'PNG 数据不完整')
    const data=b.subarray(i+8,i+8+n)
    if(type==='eXIf')checkExif(data)
    if(type==='iTXt'||type==='tEXt'||type==='zTXt')xmpBudget-=checkPngText(type,data,xmpBudget)
    check(type!=='acTL','仅支持静态 PNG')
    if(type==='IDAT')idatBytes+=n
    if(type==='IEND'){
      check(idatBytes>0&&n===0,'PNG 缺少图像数据或 IEND 标记损坏')
      return {size:[b.readUInt32BE(16),b.readUInt32BE(20)]}
    }
    i+=n+12
  }
  throw Error('PNG 缺少 IEND')
}

// A progressive JPEG can contain more scans and APP1 markers after the
// first SOS. FF 00 encodes a literal FF and RST0–RST7 stay inside a scan.
function scanEnd(b,start){
  let hasData=false
  for(let i=start;i<b.length;){
    const at=b.indexOf(255,i)
    if(at<0)break
    if(at>i)hasData=true
    i=at+1
    while(b[i]===255)i++
    const marker=b[i++]
    if(marker===0){hasData=true;continue}
    if(marker>=0xd0&&marker<=0xd7)continue
    check(hasData,'JPEG 扫描数据为空')
    return at
  }
  throw Error('JPEG 扫描数据不完整，缺少 EOI')
}
export function inspectJpeg(b){
  check(b.length>=4&&b.readUInt16BE(0)===0xffd8,'扩展名与内容不符或 JPEG 头损坏')
  let frame,scanned=false
  for(let i=2;i<b.length;){
    check(b[i]===255,'JPEG 标记损坏')
    while(b[i]===255)i++
    const marker=b[i++]
    if(marker===0xd9){
      check(frame&&scanned,'缺少支持的 JPEG 帧或扫描数据')
      return frame
    }
    check(i+2<=b.length,'JPEG 头不完整')
    const n=b.readUInt16BE(i)
    check(n>=2&&i+n<=b.length,'JPEG 标记长度错误')
    const data=b.subarray(i+2,i+n)
    i+=n
    if(marker===0xda){
      check(frame&&data[0]>0&&data[0]<=4&&data.length===4+2*data[0],'JPEG 扫描头损坏')
      i=scanEnd(b,i)
      scanned=true
      continue
    }
    if(marker===0xe1){
      if(data.toString('latin1',0,4)==='Exif'){
        check(data.length>=6&&data.readUInt16BE(4)===0,orientationError)
        checkExif(data.subarray(6))
      }else checkXmp(data)
    }
    if(marker<0xc0||marker>0xc2)continue
    const count=data[5]
    check(!frame&&data[0]===8&&count>0&&data.length===6+3*count,'JPEG 帧头或位深不支持')
    const size=[data.readUInt16BE(3),data.readUInt16BE(1)]
    const mcu=[8,8]
    for(let k=0;k<count;k++){
      const hv=data[7+3*k],h=hv>>4,v=hv&15
      check(h>=1&&h<=4&&v>=1&&v<=4,'JPEG 采样因子错误')
      if(count>1){
        mcu[0]=Math.max(mcu[0],8*h)
        mcu[1]=Math.max(mcu[1],8*v)
      }
    }
    frame={size,mcu}
  }
  throw Error('缺少支持的 JPEG 帧或扫描数据')
}
