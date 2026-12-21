// Run from any folder: node --test tests/intake.test.mjs
// All fixtures are generated in memory. No user data or network.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readOffice } from '../scripts/intake.mjs'
import vendor from '../vendor/office.cjs'

const { JSZip, PptxGenJS } = vendor
const types = (kind = 'word', macro = false) =>
  '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
  '<Override PartName="' + (kind === 'word' ? '/word/document.xml' : '/ppt/presentation.xml') +
  '" ContentType="application/' + (macro ? 'vnd.ms-word.document.macroEnabled.12' :
    'vnd.openxmlformats-officedocument.' + (kind === 'word' ? 'wordprocessingml.document' :
      'presentationml.presentation') + '.main+xml') + '"/></Types>'
const read = (data, kind = 'docx') => readOffice(data, kind, JSZip)
const zip = async (files, compressed = true) => {
  const arc = new JSZip()
  for (const [key, value] of Object.entries(files)) arc.file(key, value)
  return arc.generateAsync({ type: 'uint8array', compression: compressed ? 'DEFLATE' : 'STORE' })
}
const wp = (text, style) => '<w:p>' + (style ? '<w:pPr><w:pStyle w:val="' + style + '"/></w:pPr>' : '') +
  '<w:r><w:t>' + text + '</w:t></w:r></w:p>'
const document = str => '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
  str + '</w:body></w:document>'
const docx = (content, extra = {}) => zip({
  '[Content_Types].xml': types(),
  'word/document.xml': document(content),
  ...extra
})
const rel = (id, name, type = 'slide', ext = false) => '<Relationship Id="' + id +
  '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/' + type +
  '" Target="' + name + '"' + (ext ? ' TargetMode="External"' : '') + '/>'
const relationships = text => '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
  text + '</Relationships>'
const ap = text => '<a:p><a:r><a:t>' + text + '</a:t></a:r></a:p>'
const shape = (text, type = '') => '<p:sp><p:nvSpPr><p:nvPr>' +
  (type ? '<p:ph type="' + type + '" />' : '') + '</p:nvPr></p:nvSpPr><p:txBody>' +
  text.split('\n').map(ap).join('') + '</p:txBody></p:sp>'
const slide = (s, tag = 'sld') => '<p:' + tag + '><p:cSld><p:spTree>' + s + '</p:spTree></p:cSld></p:' + tag + '>'
const presentation = ids => '<p:presentation><p:sldIdLst>' +
  ids.map((id, i) => '<p:sldId id="' + (i + 256) + '" r:id="' + id + '"/>').join('') +
  '</p:sldIdLst></p:presentation>'
const data = (extra = {}) => ({
  '[Content_Types].xml': types('ppt'),
  'ppt/presentation.xml': presentation(['rId9', 'rId2']),
  'ppt/_rels/presentation.xml.rels': relationships(
    rel('rId2', 'slides/slide1.xml') + rel('rId9', '/ppt/slides/slide4.xml')
  ),
  'ppt/slides/slide1.xml': slide(shape('实际第二页') + shape('后半段')),
  'ppt/slides/slide4.xml': slide(shape('第一段') + shape('实际第一页', 'ctrTitle') +
    '<p:grpSp>' + shape('第二段') + '</p:grpSp>' + shape('页脚广告', 'ftr')),
  'ppt/slides/_rels/slide4.xml.rels': relationships(
    rel('r8', '../notesSlides/notesSlide19.xml', 'notesSlide') +
    rel('r9', 'https://example.invalid/not-followed', 'hyperlink', true)
  ),
  'ppt/notesSlides/notesSlide19.xml': slide(shape('请大家看\n右侧数字', 'body') + shape('123', 'sldNum'), 'notes'),
  'ppt/notesSlides/notesSlide4.xml': slide(shape('不可猜编号', 'body'), 'notes'),
  'ppt/slides/slide5.xml': slide(shape('不属于演示顺序')),
  ...extra
})
const pptx = async extra => read(await zip(data(extra)), 'pptx')

test('DOCX title, locally named heading style, inline runs and table order', async () => {
  const blob = await docx(
    wp('今天 &amp; 明天', 'Title') +
    '<w:p><w:r><w:t>中文</w:t></w:r><w:r><w:t>&#x1F4D6;</w:t><w:tab/><w:t>读者</w:t></w:r></w:p>' +
    '<w:sdt><w:sdtContent>' + wp('小节', 'z1') + '</w:sdtContent></w:sdt>' +
    '<w:tbl><w:tr><w:tc>' + wp('上周') + '</w:tc><w:tc>' + wp('36') + '</w:tc></w:tr></w:tbl>' +
    wp('结尾'), {
      'word/styles.xml': '<w:styles><w:style w:type="paragraph" w:styleId="z1"><w:name w:val="标题 1"/></w:style></w:styles>'
    })
  const out = await read(blob)
  assert.equal(out.title, '今天 & 明天')
  assert.equal(out.markdown, '# 今天 & 明天\n\n中文📖 读者\n\n## 小节\n\n上周 ｜ 36\n\n结尾')
  assert.match(out.warnings[0], /OCR/)
})

test('DOCX duplicate revision, hidden text and drawing omitted, visible hyperlinks preserved as text', async () => {
  const out = await read(await docx(
    '<w:del>' + wp('删去') + '</w:del>' +
    '<w:p><w:r><w:rPr><w:vanish/></w:rPr><w:t>隐藏</w:t></w:r>' +
    '<w:hyperlink r:id="id001"><w:r><w:t>可见</w:t></w:r></w:hyperlink>' +
    '<w:r><w:drawing><a:t>图表</a:t></w:drawing></w:r></w:p>' +
    '<mc:AlternateContent><mc:Choice>' + wp('首选') + '</mc:Choice><mc:Fallback>' +
    wp('重复') + '</mc:Fallback></mc:AlternateContent>'
  ))
  assert.equal(out.markdown, '可见\n\n首选')
})

test('DOCX existing outline markers remain ordinary prose; no raw tags or remote image markup', async () => {
  const out = await read(await docx(wp('## 假标题') + wp('@notes 内容') + wp('@image 远端地址') +
    wp('&lt;b&gt;说明&lt;/b&gt; ![图](https://example.invalid/image)')))
  assert.doesNotMatch(out.markdown, /(^## |^@|<b>|\]\()/m)
  assert.match(out.markdown, /说明/)
})

test('PPTX follows sldIdLst, resolves nonmatching notes filenames, skips footers and unused relationships', async () => {
  const doc = await pptx()
  assert.equal(doc.title, '实际第一页')
  assert.equal(doc.markdown, '## 实际第一页\n第一段\n第二段\n@notes 请大家看 右侧数字\n@source 原稿第 1 页\n\n' +
    '## 实际第二页\n后半段\n@source 原稿第 2 页')
  assert.match(doc.warnings[0], /图表.*OCR/)
})

test('PPTX from bundled PptxGenJS. Text, table, speaker notes, Uint8Array subview', async () => {
  const ppt = new PptxGenJS()
  const s = ppt.addSlide()
  s.addText('雨林')
  s.addTable([['区域', '株数'], ['A', '26'], ['B', '30']])
  s.addNotes('记录样方变化')
  const bytes = await ppt.write({ outputType: 'nodebuffer', compression: true })
  const padded = new Uint8Array(bytes.length + 24)
  padded.set(bytes, 11)
  const result = await read(padded.subarray(11, 11 + bytes.length), 'pptx')
  assert.equal(result.markdown, '## 雨林\n区域 ｜ 株数\nA ｜ 26\nB ｜ 30\n@notes 记录样方变化\n@source 原稿第 1 页')
})

test('partly empty PPTX keeps original numbering and flags omitted visuals', async () => {
  const doc = await pptx({ 'ppt/slides/slide1.xml': slide('<p:pic/>') })
  assert.match(doc.markdown, /## 原稿第 2 页\n@source 原稿第 2 页/)
  assert.match(doc.warnings[1], /第 2 页/)
})

test('hidden slides retain original order and carry a visibility warning', async () => {
  const doc = await pptx({ 'ppt/slides/slide1.xml': slide(shape('备选页')).replace('<p:sld>', '<p:sld show="0">') })
  assert.match(doc.markdown, /## 备选页\n@source 原稿第 2 页/)
  assert.match(doc.warnings[1], /第 2 页为隐藏页/)
})

test('empty Word, presentation with image only, empty slide list report a clear error', async () => {
  await assert.rejects(read(await docx('<w:p/>')), /没有找到.*OCR/)
  await assert.rejects(pptx({ 'ppt/presentation.xml': presentation(['rId2']), 'ppt/slides/slide1.xml': slide('<p:pic/>') }), /没有找到.*OCR/)
  await assert.rejects(pptx({ 'ppt/presentation.xml': presentation([]) }), /没有幻灯片/)
})

test('strictly rejects mismatched extensions, non-ZIP, missing module and macro-enabled content', async () => {
  const valid = await docx(wp('演示'))
  await assert.rejects(read(valid, 'xlsx'), /仅读取/)
  await assert.rejects(read(valid, 'pptx'), /类型不符/)
  await assert.rejects(read(new Uint8Array(0)), /为空/)
  await assert.rejects(read(new Uint8Array(32)), /Office/)
  await assert.rejects(read(valid.slice(0, -5)), /损坏/)
  await assert.rejects(readOffice(valid, 'docx', undefined), /JSZip/)
  await assert.rejects(read(await docx(wp('演示'), { '[Content_Types].xml': types('word', true) })), /不含宏/)
  await assert.rejects(read(await docx(wp('演示'), { 'word/vbaProject.bin': 'unread' })), /不含宏/)
})

test('rejects malformed, unsupported declarations, and excessively nested XML', async () => {
  await assert.rejects(read(await docx('<w:p></w:r>')), /损坏/)
  await assert.rejects(read(await docx('<!DOCTYPE document>' + wp('日程'))), /XML 声明/)
  await assert.rejects(read(await docx('<w:sdt>'.repeat(100) + '</w:sdt>'.repeat(100))), /过于复杂/)
})

test('rejects missing slide links, unavailable source and non-local slide targets', async () => {
  await assert.rejects(pptx({ 'ppt/presentation.xml': presentation(['unmapped']) }), /幻灯片顺序/)
  await assert.rejects(pptx({ 'ppt/_rels/presentation.xml.rels': relationships(rel('rId9', 'slides/slide2.xml')) }), /损坏/)
  await assert.rejects(pptx({ 'ppt/_rels/presentation.xml.rels': relationships(rel('rId9',
    'https://example.invalid/external', 'slide', true)) }), /外部文件/)
})

test('limits apply before output, with messages that suggest splitting content', async () => {
  await assert.rejects(read(new Uint8Array(25 * 1024 * 1024 + 1)), /25 MiB/)
  await assert.rejects(read(await docx(wp('x'.repeat(120001)))), /12 万/)
  await assert.rejects(read(await docx(wp('x'.repeat(6 * 1024 * 1024)))), /6 MiB/)
  await assert.rejects(pptx({ 'ppt/presentation.xml': presentation(Array(251).fill('rId9')) }), /250 页/)
})

test('XML budget is cumulative over the presentation, including notes', async () => {
  const ids = ['r1', 'r2', 'r3', 'r4', 'r5']
  const bigSlide = slide(shape('文本')).replace('<p:cSld>', '<p:cSld><!--' + 'a'.repeat(5 * 1024 * 1024) + '-->')
  const sample = {
    'ppt/presentation.xml': presentation(ids),
    'ppt/_rels/presentation.xml.rels': relationships(ids.map(id => rel(id, 'slides/' + id + '.xml')).join(''))
  }
  for (const id of ids) sample['ppt/slides/' + id + '.xml'] = bigSlide
  await assert.rejects(pptx(sample), /24 MiB/)
})
