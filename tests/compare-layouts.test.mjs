import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,mkdir,readFile,writeFile,readdir,rm} from 'node:fs/promises'
import path from 'node:path'
import {tmpdir} from 'node:os'
import {createHash} from 'node:crypto'
import {deflateSync} from 'node:zlib'
import lib from '../vendor/office.cjs'
import {makePptx} from '../scripts/office.mjs'
import {runCompareLayouts as compare} from '../scripts/compare-layouts.mjs'

const hash=v=>createHash('sha256').update(v).digest('hex')
const plain={title:'A first look',kind:'cover',body:'Three records.',notes:'PRIVATE_NOTES'}
const write=(folder,file,v)=>writeFile(path.join(folder,file),v)
const deck=(folder,slides)=>write(folder,'deck.json',JSON.stringify({language:'en',slides}))
async function setup(t,a=[plain],b=a){
  const root=await mkdtemp(path.join(tmpdir(),'pb-compare-'))
  t.after(()=>rm(root,{recursive:true,force:true}))
  const dirs=['a','b','out','ra','rb'].map(name=>path.join(root,name))
  for(const i of [0,1,3,4])await mkdir(dirs[i])
  await deck(dirs[0],a);await deck(dirs[1],b)
  return dirs
}
test('生成独立对照，只带所选页、前后页和首尾，不执行输入目录中的 HTML',async t=>{
  const unsafe='</template><script>alert("x")</script>'
  const a=Array.from({length:9},(_,i)=>({...plain,title:'Content-'+(i+1)}))
  a[3]={kind:'spread',title:unsafe,parts:[{type:'title',rect:[50,10,1180,150],size:32},{type:'text',rect:[120,180,500,120],text:'Another line'}]}
  const b=structuredClone(a)
  b[3].parts[1].rect[0]+=80
  b[3].notes='Different notes only'
  const [left,right,out]=await setup(t,a,b)
  await write(left,'preview.html','<script>BAD_SCRIPT()</script>')
  const run=await compare([left,right,out,'--pages','4-5,4','--question',unsafe])
  assert.deepEqual(run.pages,[4,5])
  assert.deepEqual(run.differences,[])
  assert.equal(run.total,9)
  assert.equal(run.renderA,'preview')
  assert.deepEqual(await readdir(out),['index.html'])
  const html=await readFile(run.file,'utf8')
  assert.deepEqual([...html.matchAll(/<template id="A(\d+)"/g)].map(m=>Number(m[1])),[1,3,4,5,6,9])
  assert.doesNotMatch(html,/Content-[278]|PRIVATE_NOTES|BAD_SCRIPT|Different notes|<script>alert|localStorage|<iframe|fetch\(/)
  assert.match(html,/&lt;\/template&gt;&lt;script&gt;/)
  assert.match(html,/本地排版预览/)
  assert.match(html,/id="grid"/)
  for(const mode of ['A','B','pair','near','ends'])assert.ok(html.includes('data-mode="'+mode+'"'))
  const [script]=[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)]
  const sig=createHash('sha256').update(script[1]).digest('base64')
  assert.ok(html.includes("script-src 'sha256-"+sig+"'"))
  assert.deepEqual(await readdir(left).then(a=>a.sort()),['deck.json','preview.html'])
})
test('把标题、正文与数据变化列为核对项，保持同页码，不输出胜负',async t=>{
  const table={kind:'table',title:'A table',rows:[['Group','Data'],['One','12']]}
  const [a,b,out]=await setup(t,[plain,table],[{...plain,title:'Two views',body:'Two records.'},{...table,rows:[['Group','Data'],['One','15']]}])
  const result=await compare([a,b,out])
  assert.deepEqual(result.pages,[1,2])
  assert.deepEqual(result.differences,[{page:1,changes:['标题','正文或标注']},{page:2,changes:['数据或图表设置']}])
  assert.match(await readFile(result.file,'utf8'),/data-diff="数据或图表设置"/)
})
test('复用同源图片，裁切范围和图表读数改变需要核对，坐标与字号改变无需核对',async t=>{
  const source={src:'data:image/png;base64,'+frame().toString('base64')}
  const image={kind:'spread',title:'A close look',image:source,parts:[
    {type:'title',rect:[40,32,1180,92],size:48},
    {type:'image',rect:[100,160,550,350],crop:[0,0,160,90]}]}
  const chart={kind:'chart',title:'Measurements',chart:{type:'bar',title:'Counts',categories:['t1','t2'],values:[10,20]}}
  const a=[image,image,chart],b=a.map(s=>structuredClone(s))
  b[0].parts[0].size=44
  b[0].parts[1].rect[0]=200
  b[1].parts[1].crop[0]=120
  b[2].chart.values[1]=22
  const dirs=await setup(t,a,b)
  const result=await compare(dirs.slice(0,3))
  assert.deepEqual(result.differences,[{page:2,changes:['图源或裁切']},{page:3,changes:['数据或图表设置']}])
  const html=await readFile(result.file,'utf8')
  assert.equal(html.split(source.src).length-1,1)
  assert.equal((html.match(/<use href="#zoom-src-1"/g)||[]).length,4)
})
test('拒绝覆盖、源目录内输出、不成对的放映图、无效参数和页数不等',async t=>{
  const [a,b,out,ra]=await setup(t)
  await assert.rejects(compare([a,b,a]),/已存在/)
  await assert.rejects(compare([a,b,path.join(a,'new','out')]),/输入目录/)
  assert.deepEqual(await readdir(a),['deck.json'])
  for(const flags of [['--renders-a',ra],['--pages','1,'],['--pages','2'],['--pages','1-0'],['--pages','1','--pages','1'],['--extra','x'],['--question','a\nb'],['--question','x'.repeat(201)]]){
    await assert.rejects(compare([a,b,out,...flags]))
  }
  await deck(b,[plain,plain])
  await assert.rejects(compare([a,b,out]),/总页数/)
  await assert.rejects(readdir(out),{code:'ENOENT'})
})

// A valid blank PNG is enough to exercise image integrity, never a visual approval.
function frame(){
  const chunk=(name,data)=>{
    const b=Buffer.alloc(data.length+12)
    b.writeUInt32BE(data.length);b.write(name,4);data.copy(b,8)
    let crc=0xffffffff
    for(const byte of b.subarray(4,-4)){
      crc^=byte
      for(let j=0;j<8;j++)crc=crc&1?0xedb88320^(crc>>>1):crc>>>1
    }
    b.writeUInt32BE((crc^0xffffffff)>>>0,b.length-4)
    return b
  }
  const header=Buffer.alloc(13);header.writeUInt32BE(320);header.writeUInt32BE(180,4);header[8]=8;header[9]=2
  return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',header),
    chunk('IDAT',deflateSync(Buffer.alloc(180*961))),chunk('IEND',Buffer.alloc(0))])
}
test('放映图按 PPTX 和每张图片绑定，区分缺少记录与记录失配，复用相同帧',async t=>{
  const [a,b,out,ra,rb]=await setup(t)
  const pptx=await makePptx({language:'en',slides:[plain]},lib.PptxGenJS,lib.JSZip)
  const img=frame(),file='page-01.png'
  const receipt={version:1,renderer:'Test',engineVersion:'1',width:320,height:180,
    pptxSha256:hash(pptx),frames:[{page:1,file,sha256:hash(img)}]}
  for(const dir of [a,b])await write(dir,'slides.pptx',pptx)
  for(const dir of [ra,rb])await write(dir,file,img)
  const args=[a,b,out,'--renders-a',ra,'--renders-b',rb]
  await write(ra,'render.json',JSON.stringify({...receipt,pptxSha256:hash('other')}))
  await assert.rejects(compare(args),/另一版 PPTX/)
  await write(ra,'render.json',JSON.stringify({...receipt,frames:[{page:1,file,sha256:hash('wrong')}]}))
  await assert.rejects(compare(args),/导出记录不符/)
  await write(ra,'render.json',JSON.stringify(receipt))
  await deck(b,[{...plain,title:'Stale slides'}])
  await assert.rejects(compare(args))
  await deck(b,[plain])
  const result=await compare(args)
  assert.equal(result.renderA,'matched')
  assert.equal(result.renderB,'unbound')
  const html=await readFile(result.file,'utf8')
  assert.equal((html.match(/data:image\/png;base64,/g)||[]).length,1)
  assert.match(html,/已核验 PPTX 与放映图/)
  assert.match(html,/放映图未绑定 PPTX/)
  assert.match(html,/data-ref="A1"/)
  assert.doesNotMatch(html,/PRIVATE_NOTES|Three records|<svg/)
  await assert.rejects(compare(args),/已存在/)
})
