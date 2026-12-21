#!/usr/bin/env node
// Physical panel crops for trusted local figures. No slide or source image is modified.
import {spawnSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {lstat,mkdir,readFile,realpath,stat,writeFile} from 'node:fs/promises'
import {createRequire} from 'node:module'
import path from 'node:path'

const require=createRequire(import.meta.url)
const usage='node scripts/panels.mjs manifest.json <新目录>'
const check=(ok,msg)=>{if(!ok)throw Error(msg)}
const hash=data=>createHash('sha256').update(data).digest('hex')
const list=a=>Array.isArray(a)&&a.length>0
const vector=(a,n)=>Array.isArray(a)&&a.length===n&&a.every(Number.isSafeInteger)
const pngMagic=Buffer.from('89504e470d0a1a0a','hex')
const orientationError='图像含旋转、镜像或无效的方向元数据。请先将副本转正并清除方向标记，再按副本量取裁框。'

function fields(obj,keys,where){
  check(obj&&typeof obj==='object'&&!Array.isArray(obj)&&
    Object.keys(obj).length===keys.length&&keys.every(k=>Object.hasOwn(obj,k)),
    where+' 需要且仅接受 '+keys.join('、'))
}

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
function checkXmp(data){
  // A second orientation hint in an XMP packet would be ambiguous after stripping.
  const xml=data.toString('utf8')
  check(!/\bOrientation\s*(?:=|>)/i.test(xml),orientationError)
}
function inspectPng(b){
  check(b.length>=33&&b.subarray(0,8).equals(pngMagic)&&b.readUInt32BE(8)===13&&
    b.toString('ascii',12,16)==='IHDR','扩展名与内容不符或 PNG 头损坏')
  for(let i=8;i+12<=b.length;){
    const n=b.readUInt32BE(i),type=b.toString('ascii',i+4,i+8)
    check(i+12+n<=b.length,'PNG 数据不完整')
    const data=b.subarray(i+8,i+8+n)
    if(type==='eXIf')checkExif(data)
    if(type==='iTXt'||type==='tEXt')checkXmp(data)
    check(type!=='acTL','仅支持静态 PNG')
    if(type==='IEND')return {size:[b.readUInt32BE(16),b.readUInt32BE(20)]}
    i+=n+12
  }
  throw Error('PNG 缺少 IEND')
}

function inspectJpeg(b){
  check(b.length>=4&&b.readUInt16BE(0)===0xffd8,'扩展名与内容不符或 JPEG 头损坏')
  let frame
  for(let i=2;i<b.length;){
    check(b[i]===255,'JPEG 标记损坏')
    while(b[i]===255)i++
    const marker=b[i++]
    if(marker===0xda&&frame)return frame
    check(i+2<=b.length,'JPEG 头不完整')
    const n=b.readUInt16BE(i)
    check(n>=2&&i+n<=b.length,'JPEG 标记长度错误')
    const data=b.subarray(i+2,i+n)
    i+=n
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

async function crop(bytes,{size:[w,h],mcu},[left,top,width,height]){
  let need='PNG 输入'
  if(mcu){
    const [dx,dy]=mcu
    // jpegtran may round the origin *down* without an error. Require all internal
    // edges on the actual iMCU lattice, including right/bottom to exclude hidden tails.
    if(left%dx===0&&top%dy===0&&((left+width)%dx===0||left+width===w)&&
       ((top+height)%dy===0||top+height===h)){
      const proc=spawnSync('jpegtran',['-copy','none','-strict','-crop',width+'x'+height+'+'+left+'+'+top],
        {input:bytes,windowsHide:true,maxBuffer:128*1024*1024})
      if(!proc.error&&proc.status===0){
        const [ow,oh]=inspectJpeg(proc.stdout).size
        check(ow===width&&oh===height,'jpegtran 输出尺寸错误，拒绝可能错位的结果')
        return {data:proc.stdout,ext:'.jpg',method:'jpegtran'}
      }
      if(proc.error?.code!=='ENOENT')throw Error('jpegtran 裁切失败。'+
        (proc.error?.message||proc.stderr.toString().trim()||'请检查 JPEG 文件和本机版本。'))
      need='PATH 中找不到 jpegtran'
    }else need='裁框未对齐 JPEG 的 '+dx+'×'+dy+' 编码块，为避免移位已停用 jpegtran'
  }
  let sharp
  try{sharp=require('sharp')}catch{
    throw Error(need+'。需要本机可加载的 sharp 才能精确导出 PNG。请检查 Node 模块路径和版本。')
  }
  const image=sharp(bytes,{failOn:'warning'})
  const meta=await image.metadata()
  if(meta.xmp)checkXmp(meta.xmp)
  check(!meta.orientation||meta.orientation===1,orientationError)
  check(meta.width===w&&meta.height===h&&(!meta.pages||meta.pages===1),'解码尺寸或图像页数异常')
  const data=await image.extract({left,top,width,height}).png().toBuffer()
  const [ow,oh]=inspectPng(data).size
  check(ow===width&&oh===height,'sharp 输出尺寸错误')
  return {data,ext:'.png',method:'sharp'}
}

async function localImage(base,file){
  check(typeof file==='string'&&file&&!/[:\u0000-\u001f]/.test(file)&&
    !/^[\\/]/.test(file)&&!file.split(/[\\/]/).includes('..'),'原图必须使用清单目录内的相对路径')
  const ext=path.extname(file).toLowerCase()
  check(['.jpg','.jpeg','.png'].includes(ext),'原图扩展名仅支持 .jpg、.jpeg 或 .png')
  const source=await realpath(path.resolve(base,file.replaceAll('\\','/')))
  const relative=path.relative(base,source)
  check(!path.isAbsolute(relative)&&relative!=='..'&&!relative.startsWith('..'+path.sep),'原图实际路径超出清单目录')
  return {source,ext}
}
async function limited(file,max){
  const s=await stat(file)
  check(s.isFile()&&s.size<=max*1024*1024,'需要 '+max+' MiB 以内的普通文件')
  return readFile(file)
}

async function run(manifest,out){
  check(manifest&&out,usage)
  check([manifest,out].every(f=>!/^([\\/]{2}|[a-z][\w+.-]*:\/\/)/i.test(f)),'请使用本地清单和本地输出目录')
  check(path.extname(manifest).toLowerCase()==='.json','清单须为 .json 文件')
  const dest=path.resolve(out)
  const existing=await lstat(dest).catch(e=>{if(e.code!=='ENOENT')throw e})
  check(!existing,'目标已存在，请使用新目录')
  const base=await realpath(path.dirname(manifest))
  const raw=JSON.parse((await limited(manifest,1)).toString('utf8').replace(/^\uFEFF/,''))
  fields(raw,['version','sources'],'清单')
  check(raw.version===1&&list(raw.sources),'清单版本须为 1，sources 不能为空')
  const seen=new Set(),names=new Set(),jobs=[]
  for(const s of raw.sources){
    fields(s,['file','size','pieces'],'原图')
    const {source,ext}=await localImage(base,s.file)
    const key=process.platform==='win32'?source.toLowerCase():source
    check(!seen.has(key),'原图路径重复，请合并 pieces')
    seen.add(key)
    check(vector(s.size,2)&&s.size.every(v=>v>0)&&list(s.pieces),'size 必须是正整数宽高，pieces 不能为空')
    const rects=new Set()
    for(const p of s.pieces){
      fields(p,['name','rect'],'裁片')
      const {name,rect}=p
      check(typeof name==='string'&&/^[\p{L}\p{N}_-]{1,80}$/u.test(name)&&
        !/^(con|prn|aux|nul|com\d|lpt\d)$/i.test(name.normalize('NFKC')),'裁片名只接受文字、数字、下划线和短横线，不能含路径、扩展名或保留名')
      const id=name.normalize('NFKC').toLowerCase()
      check(!names.has(id),'裁片名重复 '+name)
      names.add(id)
      check(vector(rect,4),'裁框须为四个整数 '+name)
      const [x,y,w,h]=rect
      check(x>=0&&y>=0&&w>0&&h>0&&x<=s.size[0]-w&&y<=s.size[1]-h,'裁框为空或越界 '+name)
      check(!rects.has(rect.join(',')),'同一原图中的裁框重复 '+name)
      rects.add(rect.join(','))
    }
    jobs.push({s,source,ext})
  }
  const index={version:1,sources:[]},files=[]
  let total=0
  for(const {s,source,ext} of jobs){
    const bytes=await limited(source,64)
    const frame=ext==='.png'?inspectPng(bytes):inspectJpeg(bytes)
    check(frame.size.every((v,i)=>v===s.size[i]),s.file+' 尺寸不符，实际为 '+frame.size.join('×'))
    const pieces=[]
    for(const {name,rect} of s.pieces){
      const {data,ext,method}=await crop(bytes,frame,rect).catch(e=>{throw Error(name+' 裁切失败。'+e.message)})
      const file=name+ext
      total+=data.length
      check(total<=256*1024*1024,'本次裁片超过 256 MiB，请拆成多份清单')
      files.push({file,data})
      pieces.push({name,rect,file,size:rect.slice(2),sha256:hash(data),bytes:data.length,method})
    }
    index.sources.push({file:s.file.replaceAll('\\','/'),size:s.size,sha256:hash(bytes),bytes:bytes.length,pieces})
  }
  // All validation, conversion and output-size checks precede directory creation.
  // Exclusive mkdir protects against concurrent runs. Write the completion index last.
  await mkdir(path.dirname(dest),{recursive:true})
  await mkdir(dest)
  for(const {file,data} of files)await writeFile(path.join(dest,file),data,{flag:'wx'})
  await writeFile(path.join(dest,'index.json'),JSON.stringify(index,null,2)+'\n',{flag:'wx'})
  console.log('已生成 '+files.length+' 张裁片。索引见 '+path.join(out,'index.json'))
}

const args=process.argv.slice(2)
try{
  if(args.length===1&&['--help','-h'].includes(args[0]))console.log(usage)
  else{
    check(args.length===2,usage)
    await run(...args)
  }
}catch(e){
  console.error('panels 失败。'+e.message)
  process.exitCode=1
}
