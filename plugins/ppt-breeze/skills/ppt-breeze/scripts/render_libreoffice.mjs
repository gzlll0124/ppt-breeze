#!/usr/bin/env node
// Optional local review of trusted, generated PPTX files. LibreOffice renders
// the slides. Poppler rasterizes them without stretching to a second dimension.
import fs from 'node:fs/promises'
import {constants} from 'node:fs'
import path from 'node:path'
import {createHash} from 'node:crypto'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {pathToFileURL} from 'node:url'
import lib from '../vendor/office.cjs'
import {inspectInk} from './ink.mjs'

const usage='node scripts/render_libreoffice.mjs <slides.pptx> <new-folder> [--width 1600] [--soffice <path>] [--pdftoppm <path>] [--timeout 120]'
const win=process.platform==='win32',mib=1024*1024
const check=(ok,msg)=>{if(!ok)throw Error(msg)}
const digest=b=>createHash('sha256').update(b).digest('hex')
const local=p=>!/^[/\\]{2}/.test(p)
function options([input,output,...flags]){
  const valid=v=>typeof v==='string'&&v.trim()&&!v.startsWith('--')
  check(valid(input)&&valid(output)&&flags.length%2===0,usage)
  const o={}
  for(let i=0;i<flags.length;i+=2){
    const key=flags[i],v=flags[i+1]
    check(['--width','--soffice','--pdftoppm','--timeout'].includes(key)&&!Object.hasOwn(o,key)&&valid(v),usage)
    o[key]=v
  }
  const width=o['--width']??'1600',timeout=o['--timeout']??'120'
  check(/^\d+$/.test(width)&&width>=640&&width<=3840,'图宽需为 640 至 3840 的整数')
  check(/^\d+$/.test(timeout)&&timeout>=1&&timeout<=1800,'单步超时应为 1 至 1800 秒')
  check(local(input)&&local(output)&&/\.pptx$/i.test(input),'仅接受可信的本地 PPTX 和新目录')
  return {src:path.resolve(input),dest:path.resolve(output),width:+width,timeout:timeout*1000,office:o['--soffice'],poppler:o['--pdftoppm']}
}
async function tool(override,name){
  if(override){
    check(local(override),'请使用本地可执行文件')
    return path.resolve(override)
  }
  const bin=name==='soffice'?(win?['soffice.com','soffice.exe']:['soffice','libreoffice']):[win?'pdftoppm.exe':'pdftoppm']
  const folders=(process.env.PATH||'').split(path.delimiter)
  if(win)for(const dir of [process.env.ProgramFiles,process.env['ProgramFiles(x86)']]){
    if(dir)folders.push(path.join(dir,'LibreOffice','program'))
  }
  if(process.platform==='darwin')folders.push('/Applications/LibreOffice.app/Contents/MacOS','/opt/homebrew/bin','/usr/local/bin')
  for(const dir of folders.filter(d=>path.isAbsolute(d)&&local(d)))for(const file of bin){
    const p=path.join(dir,file)
    try{await fs.access(p,constants.X_OK);if((await fs.stat(p)).isFile())return p}catch{}
  }
  throw Error('未找到 '+name+'，请安装本地工具或用 --'+name+' 指定可执行文件路径')
}
const execute=promisify(execFile)
async function run(program,args,cwd,timeout){
  try{
    const {stdout}=await execute(program,args,{cwd,timeout,maxBuffer:mib,windowsHide:true,killSignal:'SIGKILL'})
    return stdout
  }catch(e){
    const why=e.killed?'运行超时':e.code==='ENOENT'?'不存在，请核对程序路径':'运行失败（'+(e.code??e.signal??'unknown')+'）'
    throw Error(path.basename(program)+' '+why)
  }
}
async function fresh(dest){
  try{await fs.lstat(dest)}catch(e){if(e.code==='ENOENT')return;throw e}
  throw Error('输出目录已存在，请指定新目录')
}
async function read(file,max,msg){
  const st=await fs.lstat(file).catch(e=>{if(e.code!=='ENOENT')throw e})
  check(st?.isFile()&&st.size>0&&st.size<=max,msg)
  return fs.readFile(file)
}
async function countSlides(data){
  let z
  try{z=await lib.JSZip.loadAsync(data)}catch{throw Error('请使用未加密的有效 PPTX')}
  const count=z.file(/^ppt\/slides\/slide\d+\.xml$/).length
  check(count>0&&count<=120&&z.file('ppt/presentation.xml')&&!z.file(/\/vbaProject\.bin$/i).length,
    '仅接受 1 至 120 页、不含宏的 PPTX')
  return count
}
async function collect(tmp,count,width){
  const frames=[],files=new Map()
  let height=0,total=0
  for(const f of await fs.readdir(tmp)){
    const m=/^frame-(\d+)\.png$/i.exec(f)
    if(!m)continue
    const i=Number(m[1])
    check(i>=1&&i<=count&&!files.has(i),'渲染页码重复或超出范围')
    files.set(i,f)
  }
  check(files.size===count,'放映图与 PPTX 页数不符，请检查隐藏页与 PDF 导出设置')
  const ready=path.join(tmp,'ready')
  await fs.mkdir(ready)
  for(let page=1;page<=count;page++){
    const file='page-'+String(page).padStart(2,'0')+'.png'
    const bytes=await read(path.join(tmp,files.get(page)),20*mib,'单页 PNG 为空或超过 20 MiB')
    total+=bytes.length
    check(total<=140*mib,'整套 PNG 超过 140 MiB，请调低 --width')
    check(bytes.subarray(-8).toString('hex')==='49454e44ae426082'&&inspectInk(bytes),'第 '+page+' 页 PNG 无法进行像素核验')
    const w=bytes.readUInt32BE(16),h=bytes.readUInt32BE(20)
    check(w===width&&Math.abs(w*9-h*16)<=16&&(!height||height===h),'需要统一尺寸的 16:9 放映图，请核对页面比例')
    height=h
    await fs.writeFile(path.join(ready,file),bytes,{flag:'wx'})
    frames.push({page,file,sha256:digest(bytes)})
  }
  return {ready,height,frames}
}
export async function renderLibreOffice(argv,invoke=run){
  const {src,dest,width,timeout,office,poppler}=options(argv)
  await fresh(dest)
  const parent=path.dirname(dest)
  check((await fs.lstat(parent)).isDirectory()&&local(await fs.realpath(parent)),'请使用已存在的本地父目录')
  check(local(await fs.realpath(src)),'请使用可信的本地 PPTX')
  const input=await read(src,256*mib-1,'请使用小于 256 MiB 的本地普通 PPTX 文件')
  const count=await countSlides(input),pptxSha256=digest(input)
  const lo=await tool(office,'soffice'),ppm=await tool(poppler,'pdftoppm')
  const tmp=await fs.mkdtemp(path.join(parent,'.breeze-lo-'))
  try{
    // A stable basename and private profile avoid shell escaping, cached output
    // and accidental reuse of an interactive LibreOffice process.
    const profile='-env:UserInstallation='+pathToFileURL(path.join(tmp,'profile')).href
    const flags=[profile,'--headless','--norestore','--nodefault','--nofirststartwizard']
    await fs.writeFile(path.join(tmp,'deck.pptx'),input,{flag:'wx'})
    const version=await invoke(lo,[...flags,'--version'],tmp,Math.min(15000,timeout))
    const engineVersion=/LibreOffice\s+(\d+(?:\.\d+){1,4})/i.exec(version)?.[1]??'unknown'
    await invoke(lo,[...flags,'--convert-to','pdf:impress_pdf_Export','--outdir','.','deck.pptx'],tmp,timeout)
    const pdf=await fs.lstat(path.join(tmp,'deck.pdf')).catch(e=>{if(e.code!=='ENOENT')throw e})
    check(pdf?.isFile()&&pdf.size>0,'LibreOffice 未产生 PDF，请检查 Impress 组件和输入文件')
    await invoke(ppm,['-png','-scale-to',String(width),'deck.pdf','frame'],tmp,timeout)
    const {ready,height,frames}=await collect(tmp,count,width)
    check(pptxSha256===digest(await read(src,256*mib-1,'无法重新核对原文件')),'渲染期间 PPTX 已变化，请重试')
    // TextRange.Bound* requires PowerPoint. No empty textAlerts arrays implying a successful check.
    const receipt={version:1,renderer:'LibreOffice',engineVersion,textAlertsAvailable:false,
      pptxSha256,width,height,frames}
    await fs.writeFile(path.join(ready,'render.json'),JSON.stringify(receipt,null,2)+'\n',{flag:'wx'})
    await fresh(dest)
    await fs.rename(ready,dest)
    return receipt
  }finally{
    if(path.isAbsolute(tmp)&&path.dirname(tmp)===parent&&path.basename(tmp).startsWith('.breeze-lo-'))
      await fs.rm(tmp,{recursive:true,force:true,maxRetries:3})
  }
}
// A skill directory may itself be a symlink.
const entry=process.argv[1]&&await fs.realpath(process.argv[1]).catch(()=>process.argv[1])
if(entry&&import.meta.url===pathToFileURL(entry).href){
  const args=process.argv.slice(2)
  if(['-h','--help'].includes(args[0]))console.log(usage+'\n仅用于可信的本地 16:9 静态稿。需要 LibreOffice 和 Poppler。--timeout 按秒限制单步运行时间。')
  else try{
    const r=await renderLibreOffice(args)
    console.log('LibreOffice '+r.engineVersion+' 已导出 '+r.frames.length+' 页。未测量 PowerPoint 专有文字框边界。')
  }catch(e){console.error(e.message);process.exitCode=1}
}
