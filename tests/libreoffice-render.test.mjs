import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import {tmpdir} from 'node:os'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {spawnSync} from 'node:child_process'
import lib from '../vendor/office.cjs'
import {makePptx} from '../scripts/office.mjs'
import {readWall} from '../scripts/visual-review.mjs'
import {renderLibreOffice} from '../scripts/render_libreoffice.mjs'
import {critique,critiqueText} from '../scripts/quality.mjs'

// One 640 × 360 indexed PNG. The process stub stands in for both optional
// tools, while real Office bytes, image decoding and receipt checks run.
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAoAAAAFoCAMAAADw7LpjAAAABlBMVEX///8+eMAHtSqqAAABO0lEQVR42u3SQREAAAgDoNm/tCl2+oAMJAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAfw0dagkooIACIqCAAgqIgAIKKCACCiiggAgooIACCoiAAgooIAIKKKCACCiggAIioIACCoiAAgooIAIKKKCACCiggAIioIACCoiAAgooIAIKKKCACAgAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACHFjBhKyEzCfAZAAAAAElFTkSuQmCC','base64')
const doc={language:'en',theme:'study',slides:[
  {kind:'cover',title:'A local test',body:'Review the images.',notes:'Source notes stay private.'},
  {kind:'chart',title:'Timing',chart:{type:'line',title:'Time',categories:['A','B'],values:[5,6]}}
]}
async function setup(t){
  const base=await fs.mkdtemp(path.join(tmpdir(),'breeze-图 文-'))
  t.after(()=>{
    assert.equal(path.dirname(base),path.resolve(tmpdir()))
    assert(path.basename(base).startsWith('breeze-图 文-'))
    return fs.rm(base,{recursive:true,force:true})
  })
  const src=path.join(base,'数据 1.pptx'),dest=path.join(base,'输出 2')
  const bytes=await makePptx(doc,lib.PptxGenJS,lib.JSZip)
  await fs.writeFile(src,bytes)
  const flags=[src,dest,'--soffice',path.join(base,'soffice'),'--pdftoppm',path.join(base,'pdftoppm'),'--width','640','--timeout','9']
  const calls=[]
  async function mock(program,args,cwd,timeout){
    calls.push(args)
    assert.equal(timeout,9000)
    assert.equal(path.dirname(cwd),base)
    if(program===flags[3]){
      const profile=args[0].replace(/^-env:UserInstallation=/,'')
      assert.equal(fileURLToPath(profile),path.join(cwd,'profile'))
      assert(args.includes('--headless'))
      if(args.includes('--version'))return 'LibreOffice 26.2.1.2 local-build'
      assert(args.includes('pdf:impress_pdf_Export'))
      assert.deepEqual(await fs.readFile(path.join(cwd,'deck.pptx')),Buffer.from(bytes))
      await fs.writeFile(path.join(cwd,'deck.pdf'),'%PDF-1.7\n')
    }else{
      assert.equal(program,flags[5])
      assert.deepEqual(args,['-png','-scale-to','640','deck.pdf','frame'])
      await fs.writeFile(path.join(cwd,'frame-2.png'),png)
      await fs.writeFile(path.join(cwd,'frame-1.png'),png)
    }
  }
  return {src,dest,base,flags,mock,calls}
}
test('LibreOffice emits matched, pixel-readable frames without claiming COM text bounds',async t=>{
  const {src,dest,base,flags,mock,calls}=await setup(t)
  const result=await renderLibreOffice(flags,mock)
  assert.equal(calls.length,3)
  assert.deepEqual((await fs.readdir(base)).sort(),[path.basename(src),path.basename(dest)].sort())
  assert.deepEqual((await fs.readdir(dest)).sort(),['page-01.png','page-02.png','render.json'])
  const raw=await fs.readFile(path.join(dest,'render.json'),'utf8')
  assert.deepEqual(JSON.parse(raw),result)
  assert.doesNotMatch(raw,/数据|Source notes|profile/)
  assert.equal(result.textAlertsAvailable,false)
  assert(result.frames.every(x=>!('textAlerts' in x)))
  const {renderCheck,ink,renders}=await readWall(dest,2,src)
  assert.deepEqual([renderCheck.renderer,renderCheck.engineVersion,renderCheck.status],['LibreOffice','26.2.1.2','matched'])
  assert.equal(ink.frames.filter(Boolean).length,2)
  assert.equal(renderCheck.textAlertsAvailable,false)
  assert.match(critiqueText({...critique(doc),renderCheck,renders}),/未测量 PowerPoint 文字边界/)
  await fs.appendFile(src,'changed')
  await assert.rejects(readWall(dest,2,src),/另一版/)
})
test('Invalid inputs and existing destinations never reach the renderer',async t=>{
  const {src,dest,flags,mock,calls}=await setup(t)
  for(const invalid of [['--width','800'],['--unknown','1'],['--timeout'],['--width','-1']])
    await assert.rejects(renderLibreOffice([...flags,...invalid],mock),/render_libreoffice/)
  await assert.rejects(renderLibreOffice([...flags.slice(0,6),'--width','639'],mock),/图宽/)
  await assert.rejects(renderLibreOffice([...flags.slice(0,6),'--timeout','0'],mock),/超时/)
  await fs.mkdir(dest)
  const original=path.join(dest,'page-01.png')
  await fs.writeFile(original,'original')
  await assert.rejects(renderLibreOffice(flags,mock),/已存在/)
  assert.equal(await fs.readFile(original,'utf8'),'original')
  await fs.writeFile(src,'not a zip')
  await assert.rejects(renderLibreOffice([src,dest+'2',...flags.slice(2)],mock),/有效 PPTX/)
  assert.equal(calls.length,0)
})
test('Interrupted, partial or stale exports leave no mixed or published frames',async t=>{
  const {src,base,flags,mock}=await setup(t)
  const attempt=async(fn,expect)=>{
    await assert.rejects(renderLibreOffice(flags,fn),expect)
    assert.deepEqual(await fs.readdir(base),[path.basename(src)])
  }
  await attempt(async()=>{throw Error('interrupted')},/interrupted/)
  await attempt(async()=>'',/未产生 PDF/)
  const after=fn=>async(...args)=>{
    const result=await mock(...args)
    if(args[1].includes('-png'))await fn(args[2])
    return result
  }
  await attempt(after(cwd=>fs.unlink(path.join(cwd,'frame-1.png'))),/页数不符/)
  await attempt(after(cwd=>fs.writeFile(path.join(cwd,'frame-01.png'),png)),/页码重复/)
  await attempt(after(cwd=>fs.writeFile(path.join(cwd,'frame-2.png'),png.subarray(0,-24))),/像素核验/)
  await attempt(after(()=>fs.appendFile(src,'changed')),/已变化/)
})
test('CLI help and a missing executable work even without local Office',async t=>{
  const {base,flags,src}=await setup(t)
  const script=fileURLToPath(new URL('../scripts/render_libreoffice.mjs',import.meta.url))
  const cli=(...args)=>spawnSync(process.execPath,[script,...args],{windowsHide:true,encoding:'utf8'})
  const help=cli('--help')
  assert.equal(help.status,0)
  assert.match(help.stdout,/--pdftoppm/)
  const run=cli(...flags)
  assert.equal(run.status,1)
  assert.match(run.stderr,/soffice.*不存在/)
  assert.deepEqual(await fs.readdir(base),[path.basename(src)])
})
test('An output folder created during conversion remains unchanged',async t=>{
  const {dest,flags,mock}=await setup(t)
  const original=path.join(dest,'page-01.png')
  await assert.rejects(renderLibreOffice(flags,async(...args)=>{
    const result=await mock(...args)
    if(args[1].includes('-png')){
      await fs.mkdir(dest)
      await fs.writeFile(original,'still here')
    }
    return result
  }),/已存在/)
  assert.deepEqual(await fs.readdir(dest),['page-01.png'])
  assert.equal(await fs.readFile(original,'utf8'),'still here')
})
