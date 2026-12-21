import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {spawnSync} from 'node:child_process'
import {createRequire} from 'node:module'
import {existsSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,realpathSync,rmSync,symlinkSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {dirname,join} from 'node:path'
import {fileURLToPath} from 'node:url'

const script=fileURLToPath(new URL('../scripts/panels.mjs',import.meta.url))
const available=cmd=>spawnSync(cmd,['-version'],{windowsHide:true}).status===0
const jpegtran=available('jpegtran'),djpeg=available('djpeg')
let sharp
try{sharp=createRequire(import.meta.url)('sharp')}catch{}
const digest=bytes=>createHash('sha256').update(bytes).digest('hex')
// Four 16×16 constant quadrants, encoded 4:2:0 with cjpeg. No paper assets required.
const jpg=Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAAgACADASIAAhEBAxEB/8QAFgABAQEAAAAAAAAAAAAAAAAAAAYH/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/EABcBAAMBAAAAAAAAAAAAAAAAAAYHCAX/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIRAxEAPwCKADR3rwBgJHYyArAbt3ASYaD/2Q==','base64')
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAgAAAAECAIAAAA8r+mnAAAAIElEQVR4nGP4r8IAQgdASGBnnMDOOPaMr+wZXxmoJwEAfTQraZ+v37MAAAAASUVORK5CYII=','base64')
const piece=(name='upper',rect=[0,0,16,16])=>({name,rect})
const source=(pieces=[piece()])=>({file:'图/拼 图.JPEG',size:[32,32],pieces})
const plan=(...sources)=>({version:1,sources:sources.length?sources:[source()]})

function fixture(t){
  const parent=realpathSync(tmpdir())
  const root=mkdtempSync(join(parent,'panel-crop-'))
  assert.equal(dirname(root),parent)
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  const input=join(root,'src'),out=join(root,'out'),file=join(input,'manifest.json')
  mkdirSync(join(input,'图'),{recursive:true})
  const save=(name,bytes)=>writeFileSync(join(input,name),bytes)
  save(source().file,jpg)
  save('bands.png',png)
  function run(raw,env=process.env){
    writeFileSync(file,'\uFEFF'+JSON.stringify(raw))
    return spawnSync(process.execPath,[script,file,out],{cwd:root,env,encoding:'utf8',windowsHide:true})
  }
  function failure(raw,re){
    const result=run(raw)
    assert.equal(result.status,1,result.stdout)
    assert.match(result.stderr,re)
    assert.equal(existsSync(out),false,'无效输入不应生成目标目录')
  }
  const read=name=>readFileSync(join(out,name))
  return {root,input,out,run,save,failure,read,index:()=>JSON.parse(read('index.json'))}
}

function mark(payload){
  const tag=Buffer.from([255,225,0,0])
  tag.writeUInt16BE(2+payload.length,2)
  return Buffer.concat([jpg.subarray(0,2),tag,payload,jpg.subarray(2)])
}
function exif(value,big=false){
  const t=Buffer.from(big?'4d4d002a00000008000101120003000000010001000000000000':'49492a0008000000010012010300010000000100000000000000','hex')
  if(big)t.writeUInt16BE(value,18)
  else t.writeUInt16LE(value,18)
  return mark(Buffer.concat([Buffer.from('Exif\0\0'),t]))
}
function runJpeg(cmd,args,input){
  const p=spawnSync(cmd,args,{input,windowsHide:true})
  assert.equal(p.status,0,p.stderr.toString())
  return p.stdout
}
function rgb(input,w,h){
  const pixels=runJpeg('djpeg',['-nosmooth','-rgb'],input)
  const header=Buffer.from('P6\n'+w+' '+h+'\n255\n')
  assert.ok(pixels.subarray(0,header.length).equals(header))
  return pixels.subarray(header.length)
}
function checkPixels(before,after,width,[x,y,w,h]){
  assert.equal(after.length,w*h*3)
  for(let j=0;j<h;j++){
    const at=((y+j)*width+x)*3
    assert.deepEqual(after.subarray(j*w*3,(j+1)*w*3),before.subarray(at,at+w*3))
  }
}

test('物理导出独立 JPEG，索引和独立解码结果逐行对应原图',{skip:!jpegtran},t=>{
  const f=fixture(t),original=exif(1)
  f.save(source().file,original)
  const pieces=[piece('upper-right',[16,0,16,16]),piece('左下',[0,16,16,16])]
  const p=f.run(plan(source(pieces)))
  assert.equal(p.status,0,p.stderr)
  const index=f.index(),s=index.sources[0]
  assert.equal(index.version,1)
  assert.equal(s.file,source().file)
  assert.deepEqual(s.size,[32,32])
  assert.equal(s.sha256,digest(original))
  assert.equal(s.bytes,original.length)
  assert.deepEqual(readFileSync(join(f.input,s.file)),original)
  assert.deepEqual(readdirSync(f.out).sort(),['index.json','upper-right.jpg','左下.jpg'])
  assert.equal(s.pieces.length,2)
  for(const [i,entry] of s.pieces.entries()){
    const bytes=f.read(entry.file)
    assert.deepEqual(entry,{...pieces[i],file:pieces[i].name+'.jpg',size:[16,16],bytes:bytes.length,sha256:digest(bytes),method:'jpegtran'})
    assert.equal(bytes.includes(Buffer.from('Exif')),false)
    if(djpeg)checkPixels(rgb(original,32,32),rgb(bytes,16,16),32,entry.rect)
  }
})

test('4:4:4 用自身的 8 像素采样边界，外缘可止于原图实际尺寸',{skip:!jpegtran||!djpeg||!available('cjpeg')},t=>{
  const f=fixture(t),pixels=Buffer.alloc(23*21*3,120)
  const original=runJpeg('cjpeg',['-sample','1x1,1x1,1x1'],Buffer.concat([Buffer.from('P6\n23 21\n255\n'),pixels]))
  f.save('small.jpg',original)
  const rect=[8,8,15,13]
  const p=f.run(plan({file:'small.jpg',size:[23,21],pieces:[piece('edge',rect)]}))
  assert.equal(p.status,0,p.stderr)
  checkPixels(rgb(original,23,21),rgb(f.read('edge.jpg'),15,13),23,rect)
})

test('左上未对齐或右下截断编码块时，只允许精确 PNG 或明确失败',async t=>{
  const f=fixture(t),pieces=[piece('odd',[1,1,16,16]),piece('partial',[0,0,13,14])]
  const raw=plan(source(pieces))
  if(!sharp)return f.failure(raw,/16×16.*sharp/)
  const p=f.run(raw)
  assert.equal(p.status,0,p.stderr)
  const original=await sharp(jpg).raw().toBuffer()
  for(const {name,rect,file,method} of f.index().sources[0].pieces){
    assert.equal(method,'sharp')
    assert.equal(file,name+'.png')
    checkPixels(original,await sharp(f.read(file)).raw().toBuffer(),32,rect)
  }
})

test('静态 PNG 按原像素无缩放切取，缺少 sharp 时不创建目录',async t=>{
  const f=fixture(t),rect=[3,1,4,2]
  const raw=plan({file:'bands.png',size:[8,4],pieces:[piece('bands',rect)]})
  if(!sharp)return f.failure(raw,/PNG.*sharp/)
  const p=f.run(raw)
  assert.equal(p.status,0,p.stderr)
  const bytes=f.read('bands.png')
  assert.deepEqual(f.index().sources[0].pieces[0],{name:'bands',rect,file:'bands.png',size:[4,2],method:'sharp',bytes:bytes.length,sha256:digest(bytes)})
  checkPixels(await sharp(png).raw().toBuffer(),await sharp(bytes).raw().toBuffer(),8,rect)
})

test('找不到 jpegtran 时输出 PNG 或说明所需依赖',t=>{
  const f=fixture(t)
  const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>k.toLowerCase()!=='path'))
  const p=f.run(plan(),{...env,PATH:f.root})
  if(sharp){
    assert.equal(p.status,0,p.stderr)
    assert.equal(f.index().sources[0].pieces[0].file,'upper.png')
  }else{
    assert.equal(p.status,1)
    assert.match(p.stderr,/jpegtran.*sharp/)
    assert.equal(existsSync(f.out),false)
  }
})

test('拒绝格式、尺寸、边界与命名错误，也拒绝跨原图重名',t=>{
  const f=fixture(t)
  f.failure({version:2,sources:[source()]},/版本/)
  f.failure({version:1,sources:[]},/sources/)
  f.failure(plan({...source(),size:[31,32]}),/实际为 32×32/)
  f.failure(plan(source([])),/pieces/)
  f.failure(plan(source(),source([piece('different')])),/原图路径重复/)
  f.failure(plan(source([piece('a'),piece('b')])),/裁框重复/)
  f.failure(plan(source(),{file:'bands.png',size:[8,4],pieces:[piece('UPPER',[0,0,4,4])]}),/裁片名重复/)
  for(const rect of [[-1,0,1,1],[0,0,1,0],[17,0,16,16],[0,31,1,2],[0,0,2.5,2],[0,0,1]]){
    f.failure(plan(source([piece('invalid',rect)])),/裁框/)
  }
  for(const name of ['x.jpg','../x','a\\b','NUL','COM¹','']){
    f.failure(plan(source([piece(name)])),/裁片名/)
  }
})

test('原图必须是清单目录内的 JPEG 或 PNG，内容和扩展名都要匹配',t=>{
  const f=fixture(t)
  for(const file of ['/a.jpg','../a.jpg','C:\\a.jpg','https://example.invalid/a.jpg','\\\\host\\src\\a.jpg']){
    f.failure(plan({...source(),file}),/相对路径/)
  }
  f.failure(plan({...source(),file:'a.gif'}),/扩展名/)
  f.save('fake.jpg',png)
  f.failure(plan({...source(),file:'fake.jpg'}),/内容不符/)
  f.save('fake.png',jpg)
  f.failure(plan({...source(),file:'fake.png'}),/内容不符/)
})

test('拒绝经链接跳出清单目录的原图',t=>{
  const f=fixture(t),other=join(f.root,'other')
  mkdirSync(other)
  writeFileSync(join(other,'a.jpg'),jpg)
  try{symlinkSync(other,join(f.input,'link'),process.platform==='win32'?'junction':'dir')}
  catch(e){if(e.code==='EPERM')return t.skip('此系统不允许创建测试链接');throw e}
  f.failure(plan({...source(),file:'link/a.jpg'}),/超出清单目录/)
})

test('拒绝旋转、镜像、损坏的方向数据，包括长宽不变的正方形',t=>{
  const f=fixture(t)
  for(const bytes of [exif(2),exif(6,true),exif(9),mark(Buffer.from('Exif\0\0short')),mark(Buffer.from('<tiff:Orientation>5</tiff:Orientation>'))]){
    f.save(source().file,bytes)
    f.failure(plan(),/方向元数据/)
    assert.deepEqual(readFileSync(join(f.input,source().file)),bytes)
  }
})

test('PNG 的 eXIf 方向也必须转正',{skip:!sharp},async t=>{
  const f=fixture(t)
  f.save('rotated.png',await sharp(png).withMetadata({orientation:6}).png().toBuffer())
  f.failure(plan({file:'rotated.png',size:[8,4],pieces:[piece('crop',[0,0,2,2])]}),/方向元数据/)
})

test('后一个来源校验失败时，不留下前一张的裁片',{skip:!jpegtran&&!sharp},t=>{
  const f=fixture(t)
  f.failure(plan(source(),{file:'bands.png',size:[4,8],pieces:[piece('bad',[0,0,4,4])]}),/实际为 8×4/)
})

test('即使已有目标为空也不写入，已有文件不变',t=>{
  const f=fixture(t)
  mkdirSync(f.out)
  assert.match(f.run(plan()).stderr,/目标已存在/)
  assert.deepEqual(readdirSync(f.out),[])
  writeFileSync(join(f.out,'index.json'),'keep')
  assert.match(f.run(plan()).stderr,/目标已存在/)
  assert.equal(f.read('index.json').toString(),'keep')
})
