#!/usr/bin/env node
// Native, same-content alternatives. No remote requests and no font files copied.
import fs from 'node:fs/promises'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {execFileSync} from 'node:child_process'
import lib from '../vendor/office.cjs'
import {pickVoices} from './voices.mjs'
import {normalize} from './model.mjs'
import {makePptx} from './office.mjs'
import {verify} from './verify.mjs'
const {PptxGenJS,JSZip}=lib
export function families(){
  const options={encoding:'utf8',timeout:13000,maxBuffer:4*1024*1024,windowsHide:true,stdio:['ignore','pipe','pipe']}
  const script="[Console]::OutputEncoding=[System.Text.Encoding]::UTF8; Add-Type -AssemblyName System.Drawing; ([System.Drawing.Text.InstalledFontCollection]::new()).Families | ForEach-Object {$_.Name; $_.GetName(1033)}"
  let names
  try{
    if(process.platform==='win32')names=execFileSync('powershell.exe',['-NoLogo','-NoProfile','-NonInteractive','-Command',script],options).split(/\r?\n/)
    else names=execFileSync('fc-list',['--format','%{family}\n'],options).split(/[\r\n,]+/)
  }catch{
    if(process.platform==='darwin'){
      try{names=JSON.parse(execFileSync('system_profiler',['SPFontsDataType','-json'],options)).SPFontsDataType.flatMap(v=>(v.typefaces||[]).map(n=>n.family))}catch{}
    }
  }
  if(!names?.length)throw Error('未能读取本机字体列表。可在 PowerPoint 字体菜单核对本地系列名，然后直接在工作稿设置 faces。')
  return new Set(names.filter(Boolean).map(v=>v.trim()).filter(Boolean))
}
const defaults={
 latin:[
  ['Georgia','Constantia','Segoe UI','Corbel',false],['Baskerville Old Face','Georgia','Candara','Calibri',false],
  ['Constantia','Gill Sans MT','Constantia','Corbel',true],['Cambria','Calibri','Cambria','Calibri',false],
  ['Liberation Serif','Liberation Serif','Liberation Sans','Liberation Sans',false],
  ['DejaVu Serif','DejaVu Sans','DejaVu Serif','DejaVu Sans',false],
  ['Palatino','Helvetica Neue','Palatino','Helvetica Neue',false]
 ],
 cjk:[
  ['Noto Serif SC SemiBold','Noto Serif SC Black','Noto Serif SC SemiBold','Noto Sans SC'],
  ['STKaiti','Noto Serif SC SemiBold','Microsoft YaHei','Microsoft YaHei'],
  ['STZhongsong','Microsoft YaHei','STZhongsong','Microsoft YaHei'],
  ['楷体','华文中宋','楷体','微软雅黑'],
  ['Noto Serif CJK SC','Noto Sans CJK SC','Noto Serif CJK SC','Noto Sans CJK SC'],
  ['Songti SC','PingFang SC','Songti SC','PingFang SC'],
  ['Kaiti SC','Songti SC','Kaiti SC','PingFang SC']
 ]
}
export function propose(deck,names,choices){
  const lookup=new Map([...names].map(n=>[n.toLowerCase(),n]))
  const present=s=>lookup.get(s.toLowerCase())
  const data=['Segoe UI','Arial','Calibri','Liberation Sans','DejaVu Sans','Helvetica Neue'].map(present).find(Boolean)
  const chinese=deck.slides.some(s=>/[\u3400-\u9fff]/u.test([s.title,s.body,...(s.parts||[]).map(p=>p.text)].join('')))
  if(choices===undefined){
    const list=k=>defaults[k].filter(a=>a.slice(0,4).every(present)).map(([cover,title,subhead,body,italicCover])=>({cover,title,subhead,body,...(k==='latin'?{italicCover}:{})}))
    const latin=list('latin'),cjk=chinese?list('cjk'):[]
    if(!data||!latin.length||chinese&&!cjk.length)throw Error('本机没有可配套的候选字体，请提供本机可用的 faces 数组')
    choices=Array.from({length:Math.min(3,Math.max(latin.length,cjk.length))},(_,i)=>({latin:latin[i%latin.length],...(chinese?{cjk:cjk[i%cjk.length]}:{}),data}))
  }
  if(!Array.isArray(choices)||choices.length<1||choices.length>6)throw Error('候选文件应为含 1–6 项的 faces 数组')
  const available=[],skipped=[]
  for(let i=0;i<choices.length;i++){
    const f=pickVoices(choices[i])
    if(!f)throw Error('候选需要至少一个明确的字体')
    const raw=[...Object.values(f.latin||{}),...Object.values(f.cjk||{}),f.data].filter(n=>typeof n==='string')
    const absent=[...new Set(raw.filter(n=>!present(n)))]
    if(absent.length){skipped.push({index:i+1,absent});continue}
    const faces={...deck.faces,...f}
    for(const k of ['cjk','latin'])if(f[k])faces[k]={...deck.faces?.[k],...f[k]}
    if(!available.some(c=>JSON.stringify(c.faces)===JSON.stringify(faces)))available.push({index:i+1,faces})
  }
  return {available,skipped}
}
async function read(file,mb){
  const st=await fs.lstat(file)
  if(!st.isFile()||st.isSymbolicLink()||st.size>mb*1024*1024)throw Error('请选择普通本地 JSON 文件')
  return JSON.parse((await fs.readFile(file,'utf8')).replace(/^\ufeff/,''))
}
async function main(){
  const [src,out,personal,...rest]=process.argv.slice(2)
  if(!src||!out||rest.length)throw Error('node scripts/try-type.mjs deck.json new-folder [choices.json]')
  const deck=normalize(await read(src,70))
  const report=propose(deck,families(),personal?await read(personal,1):undefined)
  await fs.mkdir(out)
  let made=0
  for(const sample of report.available){
    const variant=normalize({...deck,faces:sample.faces}),id=String(sample.index).padStart(2,'0')
    try{
      const bytes=await makePptx(variant,PptxGenJS,JSZip)
      await verify(bytes,variant,JSZip)
      sample.file='choice-'+id+'.pptx'
      await fs.writeFile(path.join(out,sample.file),bytes,{flag:'wx'})
      made++
    }catch(e){delete sample.file;sample.problem=e.message}
  }
  await fs.writeFile(path.join(out,'choices.json'),JSON.stringify(report,null,2),{flag:'wx'})
  if(!made)throw Error('没有可用的试排。请查 choices.json 中的字体或版面问题。')
  console.log(made+' 份同内容试排。并排看封面、最长标题、数字和正文。选定后将对应 faces 写回源稿。')
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))main().catch(err=>{console.error(err.message);process.exitCode=1})
