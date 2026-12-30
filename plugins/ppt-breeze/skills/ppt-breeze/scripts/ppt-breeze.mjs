#!/usr/bin/env node
import fs from 'node:fs/promises'
import path from 'node:path'
import lib from '../vendor/office.cjs'
import {compileStory} from './editor.mjs'
import {normalize,imageSize} from './model.mjs'
import {previewDocument,review} from './preview.mjs'
import {makePptx} from './office.mjs'
import {readOffice} from './intake.mjs'
import {fromText,pastedJSON} from './draft.mjs'
import {readingMap} from './sequence.mjs'
import {layerPass} from './layers.mjs'
import {verify} from './verify.mjs'
import {readAssessment,preparePolish,readBrief} from './review-files.mjs'
const [cmd,src,...tail]=process.argv.slice(2)
const out=cmd==='demo'||(cmd==='check'&&tail[0]?.startsWith('--'))?undefined:tail[0]
const flags=out===undefined?tail:tail.slice(1)
const {PptxGenJS,JSZip}=lib
const help='node scripts/ppt-breeze.mjs demo <new-folder> | compose <story.json> <new-folder> [--image <file.jpg|png>]... | extract <file.docx|file.pptx> <out.md> | build <deck.json|notes.md|notes.txt> <new-folder> | layers <story.json|deck.json> | check <deck.json> [file.pptx] [--brief <brief.json>] | embed <file.jpg|png> <image.json> | present <deck.json> <beats.json> <new-folder> | check-present <deck.json> <beats.json> <folder> | critique <deck.json> <new-folder> [--pptx <slides.pptx>] [--observations <notes.json>] [--brief <brief.json>] [--renders <dir>] [--beats <beats.json>] [--previous <critique.json>] | polish <deck.json> <new-folder> [--review <critique.json>] [--pages 1,4-6] [--brief <brief.json>]\n  compose / build: [--brief <brief.json>]\n  demo / compose / build: [--theme study|journal|index|print|mono] [--color 72B5FF] [--paper white|warm|gray] [--typography folio|journal|lecture]'
async function save(file,data){
  await fs.mkdir(path.dirname(file),{recursive:true})
  await fs.writeFile(file,data,{flag:'wx'})
}
async function limit(filename,max){
  const stat=await fs.stat(filename)
  if(!stat.isFile()||stat.size>max*1024*1024)throw Error('只接受 '+max+' MiB 以内的普通文件')
  return fs.readFile(filename)
}
async function load(file){
  const ext=path.extname(file).slice(1).toLowerCase()
  let bytes=await limit(file,40)
  if(ext==='json')return pastedJSON(bytes.toString('utf8'))
  if(!['md','txt'].includes(ext))throw Error('请先用 extract 提取 Word 或演示文本，审阅后再构建。')
  const {doc,warnings}=fromText(bytes.toString('utf8'),{structured:ext==='md'})
  if(warnings.length)console.warn(warnings.join('\n'))
  return doc
}
function picture(b){
  const {w,h,type}=imageSize(b.toString('latin1'))
  return {w,h,src:'data:image/'+type+';base64,'+b.toString('base64')}
}
async function run(){
  if(['-h','--help','help'].includes(cmd)){console.log(help+'\n  study-layout <reference.pptx ...> <new-folder> [--intent "one chart with side notes"]\n  compare-layouts <a-folder> <b-folder> <new-folder> [--pages 1,4-6] [--renders-a first --renders-b second] [--question "…"]');return}
  if(cmd==='compare-layouts'){
    const {runCompareLayouts}=await import('./compare-layouts.mjs')
    console.log(JSON.stringify(await runCompareLayouts(process.argv.slice(3)),null,2))
    return
  }
  if(cmd==='study-layout'){
    const {runStudy}=await import('./study-layout.mjs')
    await runStudy(process.argv.slice(3))
    return
  }
  if(!src)throw Error(help)
  if(cmd==='extract'&&out){
    const type=path.extname(src).slice(1).toLowerCase()
    const result=await readOffice(await limit(src,25),type,JSZip)
    await save(out,result.markdown+'\n')
    console.log('已提取 '+result.markdown.length+' 个字符。',...result.warnings)
    return
  }
  if(cmd==='embed'&&out){
    const image=picture(await limit(src,8))
    normalize({slides:[{kind:'figure',title:'Image',image}]})
    await save(out,JSON.stringify(image))
    console.log(image.w+' × '+image.h)
    return
  }
  if(cmd==='layers'){
    const raw=JSON.parse((await limit(src,40)).toString('utf8').replace(/^\uFEFF/,''))
    const pass=layerPass(raw)
    console.log(JSON.stringify(pass,null,2))
    if(pass.findings.some(f=>f.block))process.exitCode=1
    return
  }
  if(cmd==='present'||cmd==='check-present'){
    if(tail.length!==2)throw Error(help)
    const d=normalize(await load(src)),audit=review(d)
    if(audit.issues.length)throw Error(audit.issues.join('\n'))
    const score=JSON.parse((await limit(out,1)).toString('utf8').replace(/^\uFEFF/,''))
    const {makePresentation,checkPresentation}=await import('./present.mjs')
    if(cmd==='check-present'){
      const get=(k,n=120)=>limit(path.join(tail[1],k),n)
      const files={pptx:await get('present.pptx'),steps:await get('steps.pptx'),html:(await get('rehearsal.html',250)).toString('utf8')}
      console.log(JSON.stringify(await checkPresentation(d,score,files,PptxGenJS,JSZip)))
      return
    }
    const {pptx,steps,report,html}=await makePresentation(d,score,PptxGenJS,JSZip)
    const dest=path.resolve(tail[1])
    await fs.mkdir(path.dirname(dest),{recursive:true})
    await fs.mkdir(dest)
    for(const [name,data] of [['present.pptx',pptx],['steps.pptx',steps],['rehearsal.html',html],['beats.json',JSON.stringify(score,null,2)],['report.json',JSON.stringify(report,null,2)]]){
      await save(path.join(dest,name),data)
    }
    console.log(JSON.stringify({pages:report.logical,animated:report.animated,clicks:report.clicks,expanded:report.physical,warnings:report.warnings},null,2))
    return
  }
  if(!['demo','check'].includes(cmd)){
    if(!['build','compose','critique','polish'].includes(cmd)||!out||out.startsWith('--'))throw Error(help)
  }
  const demo=cmd==='demo'
  const selected={},pictures=[],inputs={}
  for(let j=0;j<flags.length;j+=2){
    const k=flags[j],v=flags[j+1]
    if(!v||v.startsWith('--'))throw Error(help)
    if(k==='--brief'&&!demo&&!inputs.brief){
      inputs.brief=v
      continue
    }
    if(cmd==='check')throw Error(help)
    if(['critique','polish'].includes(cmd)){
      const options=cmd==='critique'?['--pptx','--observations','--renders','--beats','--previous']:['--review','--pages']
      if(!options.includes(k))throw Error(help)
      inputs[k.slice(2)]=v
      continue
    }
    if(k==='--image'&&cmd==='compose')pictures.push(v)
    else if(k==='--theme'||k==='--color'||k==='--paper'||k==='--typography')selected[k.slice(2)]=v
    else throw Error(help)
  }
  if(cmd==='check'){
    const doc=await load(src),audit=review(doc,await readBrief(inputs.brief))
    if(out)audit.package=await verify(await limit(out,70),doc,JSZip)
    console.log(JSON.stringify(audit,null,2))
    if(audit.issues.length)process.exitCode=1
    return
  }
  let d,brief,extras={}
  if(cmd==='critique'){
    const {report,files}=await readAssessment(await load(src),inputs,async(file,doc)=>verify(await limit(file,70),doc,JSZip))
    const dest=path.resolve(out)
    await fs.mkdir(path.dirname(dest),{recursive:true})
    await fs.mkdir(dest)
    for(const [name,data] of Object.entries(files))await save(path.join(dest,name),data)
    console.log(JSON.stringify({slides:report.pages,observations:report.observations,findings:report.findings.length,verified:!!report.package},null,2))
    if(report.findings.some(f=>f.priority==='P0'))process.exitCode=1
    return
  }
  if(cmd==='polish'){
    const result=await preparePolish(await load(src),inputs)
    d=result.doc;extras=result.files;brief=result.brief
  }else if(demo){
    // Keep the offline smoke check independent of source-only test fixtures.
    d=normalize({version:1,title:'PPT Breeze',theme:'study',...selected,slides:[
      {kind:'cover',title:'PPT Breeze',body:'导出检查 · Export Check',notes:'检查标题、中文和 English 是否正常显示，并确认这段文字出现在演讲者备注中。'}
    ]})
  }else if(cmd==='compose'){
    const obj=JSON.parse((await limit(src,40)).toString('utf8').replace(/^\uFEFF/,''))
    const files=pictures
    Object.assign(obj,selected)
    const cache=new Map()
    async function attach(target,key){
      if(!target||!Object.hasOwn(target,'imageSlot'))return
      if(key==='media'&&target.type!=='image')throw Error('仅图片元素可使用 imageSlot')
      if(Object.hasOwn(target,key))throw Error('请勿同时指定 '+key+' 和 imageSlot')
      const slot=target.imageSlot
      if(!Number.isInteger(slot)||slot<1)throw Error('imageSlot 应为从 1 开始的图片编号')
      if(!files[slot-1])throw Error('请用 --image 按顺序指定第 '+slot+' 张图片')
      if(!cache.has(slot))cache.set(slot,picture(await limit(files[slot-1],8)))
      target[key]=cache.get(slot)
      delete target.imageSlot
    }
    for(const {evidence} of obj.pages||[]){
      await attach(evidence,'image')
      if(Array.isArray(evidence?.parts))for(const part of evidence.parts)await attach(part,'media')
    }
    d=compileStory(obj)
  } else d=normalize({...await load(src),...selected})
  const dest=path.resolve(demo?src:out)
  await fs.mkdir(path.dirname(dest),{recursive:true})
  if(cmd==='build'||cmd==='compose')brief=await readBrief(inputs.brief)
  const audit=review(d,brief)
  if(audit.issues.length)throw Error(audit.issues.join('\n'))
  const html=previewDocument(d)
  const bytes=await makePptx(d,PptxGenJS,JSZip)
  audit.package=await verify(bytes,d,JSZip)
  // Reserve a new directory only after a complete, valid export. Never reuse an earlier output.
  await fs.mkdir(dest)
  for(const [name,data] of [['deck.json',JSON.stringify(d,null,2)],['preview.html',html],['slides.pptx',bytes],['review.json',JSON.stringify(audit,null,2)]]){
    await save(path.join(dest,name),data)
  }
  await save(path.join(dest,'sequence.md'),readingMap(audit.sequence))
  for(const [name,data] of Object.entries(extras))await save(path.join(dest,name),data)
  console.log(JSON.stringify(audit,null,2))
}
run().catch(e=>{console.error('ppt-breeze  '+(e.code==='EEXIST'?'目标已存在，请换一个输出路径。':e.message));process.exitCode=1})
