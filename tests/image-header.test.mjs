import test from 'node:test'
import assert from 'node:assert/strict'
import {inspectJpeg,inspectPng} from '../scripts/image-header.mjs'

const b64=s=>Buffer.from(s,'base64')
const hex=s=>Buffer.from(s,'hex')
const insert=(b,at,data)=>Buffer.concat([b.subarray(0,at),data,b.subarray(at)])
// Actual 16 × 8 grayscale ramps encoded with cjpeg. The first contains FF 00,
// the second has six progressive scans with restart markers.
const jpeg=b64('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAAIABABAREA/8QAFQABAQAAAAAAAAAAAAAAAAAAAgP/xAAgEAABBAMAAgMAAAAAAAAAAAABAgMEBREhMQATFSJR/9oACAEBAAA/AA1QQIkNT7NPVTXE4wwxUSgteSBorWlOu7I5+68p8JMnSEOx6GyrkBASWotTHUknJ+x9jizneO40Ndz/AP/Z')
const progressive=b64('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wgALCAAIABABAREA/8QAFAABAAAAAAAAAAAAAAAAAAAAA//dAAQAAf/aAAgBAQAAAAEf/9A//8QAGRAAAgMBAAAAAAAAAAAAAAAAAQIABBIT/9oACAEBAAEFAs1XX//QI5T/xAAcEAEBAAICAwAAAAAAAAAAAAABAgADEWFykcH/2gAIAQEABj8CCTXr7kn7Wf/QalioPHn0Dn//xAAYEAADAQEAAAAAAAAAAAAAAAAAAREhcf/aAAgBAQABPyFMgrar5of/0H4jo7cL/9oACAEBAAAAEH//0H//xAAYEAEBAQEBAAAAAAAAAAAAAAABESExQf/aAAgBAQABPxAgjKbCOoZt5cN7f//Q9YgPSDudfFwrNn//2Q==')
const mirror=hex('ffe1002245786966000049492a0008000000010012010300010000000200000000000000')
const png=b64('iVBORw0KGgoAAAANSUhEUgAAAAgAAAAECAIAAAA8r+mnAAAAIElEQVR4nGP4r8IAQgdASGBnnMDOOPaMr+wZXxmoJwEAfTQraZ+v37MAAAAASUVORK5CYII=')
const emptyIdat=hex('000000004944415435af061e')

test('基线与渐进 JPEG 可含转义字节、重启标记和 EOI 后的附加数据',()=>{
  for(const image of [jpeg,progressive,Buffer.concat([progressive,mirror])]){
    assert.deepEqual(inspectJpeg(image),{size:[16,8],mcu:[8,8]})
  }
})
test('JPEG 缺少扫描头、实际扫描数据或 EOI 时不能作为放大图源',()=>{
  const sos=jpeg.indexOf(hex('ffda'))
  const entropy=sos+2+jpeg.readUInt16BE(sos+2)
  const malformed=Buffer.from(jpeg)
  malformed[sos+4]=0
  for(const bad of [
    jpeg.subarray(0,sos+2),malformed,
    Buffer.concat([jpeg.subarray(0,entropy),hex('ffd9')]),
    Buffer.concat([jpeg.subarray(0,entropy),hex('ffd0ffd9')]),
    jpeg.subarray(0,-2),progressive.subarray(0,-2),
    // FF D9 in a comment cannot finish a truncated image.
    insert(jpeg.subarray(0,-2),2,hex('fffe0004ffd9'))
  ])assert.throws(()=>inspectJpeg(bad),/JPEG/)
})
test('渐进 JPEG 两次扫描之间的 APP1 镜像方向仍须核对',()=>{
  const next=progressive.indexOf(hex('ffda'),progressive.indexOf(hex('ffda'))+2)
  assert.ok(next>0)
  assert.throws(()=>inspectJpeg(insert(progressive,next,mirror)),/方向元数据/)
})
test('PNG 须含非空图像数据和 IEND，允许空分块与尾部附加字节',()=>{
  const empty=Buffer.concat([png.subarray(0,33),png.subarray(-12)])
  for(const image of [png,insert(png,33,emptyIdat),Buffer.concat([png,empty])]){
    assert.deepEqual(inspectPng(image).size,[8,4])
  }
  for(const bad of [empty,insert(empty,33,emptyIdat),png.subarray(0,-1)])
    assert.throws(()=>inspectPng(bad),/PNG/)
})
test('PNG 检查 eXIf、iTXt、zTXt 的方向，允许普通 XMP 和不表示方向标记的注释',()=>{
  // Real PNG chunks including CRC. iTXt includes a language and translated keyword.
  const mirror=b64('AAAAGmVYSWZJSSoACAAAAAEAEgEDAAEAAAACAAAAAAAAADMCH9M=')
  const plain=b64('AAAAPGlUWHRYTUw6Y29tLmFkb2JlLnhtcAAAAAAAPHRpZmY6T3JpZW50YXRpb24+MjwvdGlmZjpPcmllbnRhdGlvbj7gghve')
  const rotated=b64('AAAATWlUWHRYTUw6Y29tLmFkb2JlLnhtcAABAHpoAE1ldGFkYXRhAHicsylKSbNySS1OLsosKMnMz1MoyUxLs/IvykzNK0kECdgqmSnp2wEAI+0N6qqK4z8=')
  const flipped=b64('AAAAQHpUWHRYTUw6Y29tLmFkb2JlLnhtcAAAeJyzKUpJs3JJLU4uyiwoyczPUyjJTEuz8i/KTM0rSQQJ2CoZKenbAQAj3Q3mfwv8bw==')
  const title=b64('AAAAQGlUWHRYTUw6Y29tLmFkb2JlLnhtcAABAAAAeJyzKUpJs3JJLU4uyiwoyczPU0hJtirJLMlJtVUKyMkvUdK3AwDa7QwHVbyutQ==')
  const caption=b64('AAAAInRFWHREZXNjcmlwdGlvbgBPcmllbnRhdGlvbj1ob3Jpem9udGFsalgIqQ==')
  for(const chunk of [mirror,plain,rotated,flipped])
    assert.throws(()=>inspectPng(insert(png,33,chunk)),/方向元数据/)
  for(const chunk of [title,caption])
    assert.deepEqual(inspectPng(insert(png,33,chunk)).size,[8,4])
})
