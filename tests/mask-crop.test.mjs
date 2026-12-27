import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {existsSync,mkdtempSync,readFileSync,realpathSync,rmSync,writeFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import {tmpdir} from 'node:os'
import {dirname,join} from 'node:path'
import {fileURLToPath} from 'node:url'

const script=fileURLToPath(new URL('../scripts/panels.mjs',import.meta.url))
let sharp
try{sharp=createRequire(import.meta.url)('sharp')}catch{}
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAgAAAAECAIAAAA8r+mnAAAAIElEQVR4nGP4r8IAQgdASGBnnMDOOPaMr+wZXxmoJwEAfTQraZ+v37MAAAAASUVORK5CYII=','base64')
function fixture(t,bytes=png,size=[8,4],file='src.png'){
  const parent=realpathSync(tmpdir()),root=mkdtempSync(join(parent,'mask-crop-'))
  assert.equal(dirname(root),parent)
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  const manifest=join(root,'manifest.json'),out=join(root,'out')
  writeFileSync(join(root,file),bytes)
  const read=name=>readFileSync(join(out,name))
  function run(pieces,expected){
    writeFileSync(manifest,JSON.stringify({version:1,sources:[{file,size,pieces}]}))
    const p=spawnSync(process.execPath,[script,manifest,out],{encoding:'utf8',windowsHide:true})
    assert.deepEqual(readFileSync(join(root,file)),bytes)
    if(expected){
      assert.equal(p.status,1,p.stdout)
      assert.match(p.stderr,expected)
      assert.equal(existsSync(out),false)
      return
    }
    assert.equal(p.status,0,p.stderr)
    return JSON.parse(read('index.json')).sources[0].pieces
  }
  return {run,read}
}

test('只接受预设遮罩和有界的数值弧深，拒绝空值、外部路径、附加字段与重复裁框',t=>{
  const {run}=fixture(t),first={name:'plain',rect:[0,0,4,4]},last={name:'cover',rect:[4,0,4,4]}
  for(const mask of [null,'ellipse',[],{}, {shape:'../x.svg'},{shape:'<svg/>'},
    {shape:'ellipse',depth:0.25},{shape:'ellipse',curve:'circle'},{shape:'arc-left',file:'x.svg'},
    {shape:'arc-right',path:'M0 0Z'},{shape:'arc-left',curve:'circle',radius:3}]){
    run([first,{...last,mask}],/mask/)
  }
  for(const curve of [null,true,'ellipse','circle.svg',[]]){
    run([{...last,mask:{shape:'arc-left',curve}}],/mask\.curve/)
  }
  for(const depth of [null,false,'0.2',-1,0,0.009,0.801,1e20]){
    run([{...last,mask:{shape:'arc-left',depth}}],/mask.depth/)
  }
  run([first,{...last,rect:first.rect,mask:{shape:'ellipse'}}],/裁框重复/)
  run([{...last,mask:{shape:'ellipse'},src:'other.png'}],/裁片/)
})

test('正圆弧按裁框宽高限制弧深，越界时整份清单均不输出',t=>{
  const {run}=fixture(t),first={name:'plain',rect:[0,0,4,4]}
  const side=(rect,depth)=>({name:'side',rect,mask:{shape:'arc-right',curve:'circle',depth}})
  run([first,side([4,0,4,4],0.25000001)],/两角.*0\.25/)
  run([side([0,0,8,4])],/两角.*0\.0625/)
  run([side([0,0,6,1],0.01)],/两角.*5 倍/)
})

test('透明遮罩需要 sharp，缺少依赖时不输出无裁切的替代图',{skip:!!sharp},t=>{
  fixture(t).run([{name:'cover',rect:[0,0,8,4],mask:{shape:'ellipse'}}],/透明裁片.*sharp/)
})

test('先按原像素取框，再生成抗锯齿椭圆和左右弧边，保留原图透明度及普通矩形',{skip:!sharp},async t=>{
  const w=101,h=61,width=4*w+2,height=h+2
  const pixels=Buffer.alloc(width*height*4)
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const i=(y*width+x)*4,u=(x-1)%w
    pixels[i]=u
    pixels[i+1]=y
    pixels[i+2]=185
    pixels[i+3]=u===50?0:u===51?112:255
  }
  const bytes=await sharp(pixels,{raw:{width,height,channels:4}}).png().toBuffer()
  const {run,read}=fixture(t,bytes,[width,height])
  const masks=[{shape:'ellipse'},{shape:'arc-left'},{shape:'arc-right',depth:0.8},undefined]
  const pieces=masks.map((mask,i)=>({name:'p'+i,rect:[1+i*w,1,w,h],mask}))
  const entries=run(pieces)
  assert.equal(entries.length,4)
  for(const [i,entry] of entries.entries()){
    assert.deepEqual(entry.mask,i===1?{shape:'arc-left',depth:0.25}:masks[i])
    assert.equal(entry.file,entry.name+'.png')
    assert.deepEqual(entry.size,[w,h])
    const {data,info}=await sharp(read(entry.file)).raw().toBuffer({resolveWithObject:true})
    assert.deepEqual([info.width,info.height,info.channels],[w,h,4])
    const alpha=(x,y)=>data[(y*w+x)*4+3]
    assert.equal(alpha(50,30),0)
    assert.equal(alpha(51,30),112)
    assert.deepEqual([...data.subarray((30*w+42)*4,(30*w+43)*4)],[42,31,185,255])
    assert.equal(alpha(1,30),255)
    assert.equal(alpha(99,30),255)
    const corners=[alpha(0,0),alpha(100,0),alpha(0,60),alpha(100,60)]
    assert.deepEqual(corners,[[0,0,0,0],[0,255,0,255],[255,0,255,0],[255,255,255,255]][i])
    const partial=data.filter((v,j)=>j%4===3&&v>0&&v<255&&v!==112)
    if(i===3){
      assert(!Object.hasOwn(entry,'mask'))
      assert.equal(partial.length,0)
    }else assert(partial.length>30)
    if(i===0)assert(alpha(49,0)>220)
    if(i===1)assert(alpha(21,0)===0&&alpha(28,0)===255)
    if(i===2)assert(alpha(16,0)===255&&alpha(28,0)===0)
  }
})

test('JPEG 即使对齐编码块，指定遮罩时也只导出透明 PNG',{skip:!sharp},async t=>{
  const bytes=await sharp({create:{width:64,height:32,channels:3,background:'#836843'}}).jpeg().toBuffer()
  const {run,read}=fixture(t,bytes,[64,32],'src.jpg')
  const [entry]=run([{name:'side',rect:[16,0,32,32],mask:{shape:'arc-right',depth:0.01}}])
  assert.equal(entry.method,'sharp')
  assert.equal(entry.file,'side.png')
  assert.deepEqual(entry.mask,{shape:'arc-right',depth:0.01})
  const meta=await sharp(read(entry.file)).metadata()
  assert.deepEqual([meta.format,meta.width,meta.height,meta.hasAlpha],['png',32,32,true])
})

test('820 × 1000 左右正圆弧逐行符合圆方程，保留对侧两角和源图透明度',{skip:!sharp},async t=>{
  const w=820,h=1000,width=w*2+2,height=h+2
  const pixels=Buffer.alloc(width*height*4,Buffer.from([31,107,193,255]))
  const pieces=['arc-left','arc-right'].map((shape,i)=>{
    const x=1+i*w
    const offset=((1+498)*width+x+400)*4
    pixels[offset+3]=112
    pixels[offset+7]=0
    return {name:shape,rect:[x,1,w,h],mask:{shape,curve:'circle',depth:0.32}}
  })
  const bytes=await sharp(pixels,{raw:{width,height,channels:4}}).png().toBuffer()
  const {run,read}=fixture(t,bytes,[width,height])
  for(const p of pieces)run([{...p,mask:{...p.mask,depth:0.45}}],/两角.*0\.37180/)
  const entries=run(pieces)
  assert.equal(entries.length,2)
  for(const [i,entry] of entries.entries()){
    assert.deepEqual(entry.mask,pieces[i].mask)
    assert.equal(entry.file,entry.name+'.png')
    const {data,info}=await sharp(read(entry.file)).raw().toBuffer({resolveWithObject:true})
    assert.deepEqual([info.width,info.height,info.channels],[w,h,4])
    const alpha=(x,y)=>data[(y*w+(i?w-1-x:x))*4+3]
    assert.deepEqual([alpha(0,0),alpha(0,h-1),alpha(w-1,0),alpha(w-1,h-1)],[0,0,255,255])
    const at=(498*w+400)*4
    assert.deepEqual([data[at+3],data[at+7]],[112,0])
    // Radius through (0, 500), (262.4, 0) and (262.4, 1000), measured from the curved side.
    const radius=607.5719512195122
    for(let y=0;y<h;y++){
      let inset=0
      for(let x=0;x<264;x++)inset+=1-alpha(x,y)/255
      const expected=radius-Math.sqrt(radius**2-(y+0.5-500)**2)
      assert(Math.abs(inset-expected)<0.75,entry.name+' 第 '+y+' 行偏离圆弧')
    }
  }
})

test('正圆弧允许恰好经过对侧角，保留默认弧深及上下限',{skip:!sharp},async t=>{
  const bytes=await sharp({create:{width:100,height:200,channels:3,background:'#836843'}}).png().toBuffer()
  const {run,read}=fixture(t,bytes,[100,200])
  const pieces=[[100,undefined],[20,0.01],[200,0.8]].map(([height,depth],i)=>({
    name:'side'+i,rect:[0,0,100,height],mask:{shape:'arc-left',curve:'circle',depth}
  }))
  for(const [i,entry] of run(pieces).entries()){
    assert.equal(entry.mask.depth,pieces[i].mask.depth??0.25)
    assert.equal(entry.mask.curve,'circle')
    const data=await sharp(read(entry.file)).raw().toBuffer()
    assert.deepEqual([data[399],data.at(-1)],[255,255])
  }
})
