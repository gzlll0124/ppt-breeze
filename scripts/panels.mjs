#!/usr/bin/env node
// Physical panel crops for trusted local figures. No slide or source image is modified.
import {spawnSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {lstat,mkdir,readFile,realpath,stat,writeFile} from 'node:fs/promises'
import {createRequire} from 'node:module'
import path from 'node:path'
import {checkXmp,orientationError,inspectPng,inspectJpeg} from './image-header.mjs'

const require=createRequire(import.meta.url)
const usage='node scripts/panels.mjs manifest.json <新目录>'
const check=(ok,msg)=>{if(!ok)throw Error(msg)}
const hash=data=>createHash('sha256').update(data).digest('hex')
const list=a=>Array.isArray(a)&&a.length>0
const vector=(a,n)=>Array.isArray(a)&&a.length===n&&a.every(Number.isSafeInteger)
function fields(obj,keys,where){
  check(obj&&typeof obj==='object'&&!Array.isArray(obj)&&
    Object.keys(obj).length===keys.length&&keys.every(k=>Object.hasOwn(obj,k)),
    where+' 需要且仅接受 '+keys.join('、'))
}

function normalizeMask(mask,width,height){
  const shape=mask?.shape
  check(['ellipse','arc-left','arc-right'].includes(shape),'mask.shape 只接受 ellipse、arc-left 或 arc-right')
  if(shape==='ellipse'){
    fields(mask,['shape'],'mask')
    return {shape}
  }
  const keys=['shape',...['depth','curve'].filter(k=>Object.hasOwn(mask,k))]
  fields(mask,keys,'mask')
  const {depth=0.25}=mask
  check(Number.isFinite(depth)&&depth>=0.01&&depth<=0.8,'mask.depth 须为 0.01 至 0.8 的数值')
  if(!Object.hasOwn(mask,'curve'))return {shape,depth}
  check(mask.curve==='circle','mask.curve 只接受 circle')
  // At the top and bottom the circle intersects at d and (height/2)²/d,
  // measured from the curved side. The second point must reach the far edge.
  const limit=height*height/(4*width*width)
  check(limit>=0.01,'正圆弧会裁掉对侧两角。请将裁框宽度减至高度的 5 倍以内。')
  check(depth<=limit,'正圆弧会裁掉对侧两角。此裁框的 mask.depth 不能超过 '+limit)
  return {shape,depth,curve:mask.curve}
}

// Only numeric geometry goes into this in-memory stencil. dest-in multiplies
// the original alpha by the antialiased coverage, including at the curved edge.
function stencil(width,height,{shape,depth,curve}){
  const x=width/2,y=height/2
  let body=`<ellipse cx="${x}" cy="${y}" rx="${x}" ry="${y}"/>`
  if(shape!=='ellipse'){
    const left=shape==='arc-left',d=width*depth
    const end=left?d:width-d,tip=left?0:width
    let edge
    if(curve==='circle'){
      // Draw only the visible arcs so large radii never expand the canvas.
      const r=(d*d+y*y)/(2*d),arc=`A${r} ${r} 0 0 ${left?0:1}`
      edge=`${arc} ${tip} ${y} ${arc} ${end} ${height}`
    }else{
      // The original cubic shoulders meet at a vertical tangent.
      const k=left?d*.4:width-d*.4,a=height*.105,b=height*.293
      edge=`C${k} ${a} ${tip} ${b} ${tip} ${y} C${tip} ${height-b} ${k} ${height-a} ${end} ${height}`
    }
    body=`<path d="M${end} 0 ${edge} H${left?width:0} V0 Z"/>`
  }
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${body}</svg>`)
}

async function crop(bytes,{size:[w,h],mcu},[left,top,width,height],mask){
  let need=mask?'透明裁片':'PNG 输入'
  if(mcu&&!mask){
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
  image.extract({left,top,width,height})
  if(mask)image.composite([{input:stencil(width,height,mask),blend:'dest-in'}])
  const data=await image.png().toBuffer()
  const [ow,oh]=inspectPng(data).size
  check(ow===width&&oh===height,'sharp 输出尺寸错误')
  // IHDR colour types 4 and 6 carry explicit alpha, for grayscale and RGB.
  if(mask)check([4,6].includes(data[25]),'透明裁片输出缺少透明通道')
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
      const masked=Object.hasOwn(p??{},'mask')
      fields(p,masked?['name','rect','mask']:['name','rect'],'裁片')
      const {name,rect}=p
      check(typeof name==='string'&&/^[\p{L}\p{N}_-]{1,80}$/u.test(name)&&
        !/^(con|prn|aux|nul|com\d|lpt\d)$/i.test(name.normalize('NFKC')),'裁片名只接受文字、数字、下划线和短横线，不能含路径、扩展名或保留名')
      const id=name.normalize('NFKC').toLowerCase()
      check(!names.has(id),'裁片名重复 '+name)
      names.add(id)
      check(vector(rect,4),'裁框须为四个整数 '+name)
      const [x,y,w,h]=rect
      check(x>=0&&y>=0&&w>0&&h>0&&x<=s.size[0]-w&&y<=s.size[1]-h,'裁框为空或越界 '+name)
      if(masked)p.mask=normalizeMask(p.mask,w,h)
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
    for(const {name,rect,mask} of s.pieces){
      const {data,ext,method}=await crop(bytes,frame,rect,mask).catch(e=>{throw Error(name+' 裁切失败。'+e.message)})
      const file=name+ext
      total+=data.length
      check(total<=256*1024*1024,'本次裁片超过 256 MiB，请拆成多份清单')
      files.push({file,data})
      pieces.push({name,rect,mask,file,size:rect.slice(2),sha256:hash(data),bytes:data.length,method})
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
