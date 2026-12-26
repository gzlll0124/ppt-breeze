// Local Office text intake. Does not use DOM, fetch, render HTML or run macros.
// All internal checks use bytes, not the file extension or browser-provided MIME.
const MiB = 1024 * 1024
const LIMIT = { archive: 25 * MiB, expanded: 128 * MiB, xml: 6 * MiB,
  xmlTotal: 24 * MiB, parts: 4096, slides: 250, output: 120000 }
const EMPTY = '没有找到可提取的原生文字。扫描件或整页图片请先做 OCR，再导入文字。'
const BROKEN = '文档结构不完整或文件已损坏，请用 Office 重新另存为 DOCX 或 PPTX。'
const MACRO = '仅支持不含宏的 DOCX 和 PPTX。请移除宏后另存一份再导入。'
function check(ok, message = BROKEN) {
  if (!ok) throw new Error(message)
}

// Bound the ZIP before JSZip builds an entry map. Office files that legitimately
// need ZIP64, multiple volumes or encryption are outside the supported subset.
function preflight(bytes) {
  check(bytes instanceof Uint8Array && bytes.length >= 22, '文件为空或格式不正确，请选择 DOCX 或 PPTX。')
  check(bytes.length <= LIMIT.archive, '文件超过 25 MiB。请压缩图片或拆分文档后重试。')
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const u16 = p => view.getUint16(p, true), u32 = p => view.getUint32(p, true)
  check(u32(0) === 0x04034b50, '不是可读取的 Office 文件。请检查格式并移除密码保护。')
  let end = bytes.length - 22
  const min = Math.max(0, end - 65535)
  while (end >= min && (u32(end) !== 0x06054b50 || end + 22 + u16(end + 20) !== bytes.length)) --end
  check(end >= min && !u16(end + 4) && !u16(end + 6) && u16(end + 8) === u16(end + 10))
  const count = u16(end + 10)
  check(count > 0 && count <= LIMIT.parts, '文档包含过多内部文件，最多支持 4096 项。')
  let p = u32(end + 16), total = 0
  check(p + u32(end + 12) === end)
  const names = new Set(), utf = new TextDecoder()
  for (let i = 0; i < count; ++i) {
    check(p + 46 <= end && u32(p) === 0x02014b50)
    check(!(u16(p + 8) & 1), '文件已加密，请先移除密码保护。')
    check([0, 8].includes(u16(p + 10)), '文档使用不支持的压缩格式，请用 Office 重新另存。')
    const length = u16(p + 28), next = p + 46 + length + u16(p + 30) + u16(p + 32)
    check(length && length <= 1024 && next <= end && u32(p + 20) <= bytes.length && u32(p + 42) < u32(end + 16))
    total += u32(p + 24)
    check(total <= LIMIT.expanded, '文档解压后超过 128 MiB。请压缩素材或拆分文件。')
    const name = utf.decode(bytes.subarray(p + 46, p + 46 + length)).toLowerCase()
    check(!names.has(name) && !/(^\/|\\|:|\0|(?:^|\/)\.{1,2}(?:\/|$))/.test(name), '文档含重复或不安全的内部路径。')
    check(!/\/vbaproject\.bin$/i.test(name), MACRO)
    names.add(name)
    p = next
  }
  check(p === end)
  return count
}

export async function openPackage(bytes, JSZip) {
  const count = preflight(bytes)
  check(typeof JSZip?.loadAsync === 'function', '缺少 JSZip，无法读取 Office 文件。')
  let zip
  try { zip = await JSZip.loadAsync(bytes, { createFolders: false, checkCRC32: false }) }
  catch { throw new Error(BROKEN) }
  check(Object.keys(zip.files).length === count)
  let total = 0
  // Only decompress the named XML parts required by the importer. Check actual
  // bytes as they arrive even if the central directory understates the size.
  return async function part(path, optional = false) {
    const entry = zip.file(path)
    if (!entry && optional) return null
    check(entry && !entry.dir)
    const limit = Math.min(LIMIT.xml, LIMIT.xmlTotal - total)
    const tooBig = '文档文字结构太大。单个 XML 最多 6 MiB，解析总量最多 24 MiB，请拆分后导入。'
    const declared = entry._data?.uncompressedSize
    check(declared == null || declared <= limit, tooBig)
    const data = await new Promise((resolve, reject) => {
      const chunks = []
      let length = 0, stopped = false
      const stream = entry.internalStream('uint8array')
      stream.on('data', chunk => {
        if (stopped) return
        length += chunk.byteLength
        if (length > limit) {
          stopped = true
          stream.pause()
          reject(new Error(tooBig))
        } else chunks.push(chunk)
      })
      stream.on('error', () => reject(new Error(BROKEN)))
      stream.on('end', () => {
        if (stopped) return
        const result = new Uint8Array(length)
        let pos = 0
        for (const chunk of chunks) { result.set(chunk, pos); pos += chunk.length }
        resolve(result)
      })
      stream.resume()
    })
    total += data.length
    const encoding = data[0] === 255 && data[1] === 254 ? 'utf-16le'
      : data[0] === 254 && data[1] === 255 ? 'utf-16be' : 'utf-8'
    let xml
    try { xml = new TextDecoder(encoding, { fatal: true }).decode(data) }
    catch { throw new Error('无法识别文档的文字编码，请用 Office 重新另存。') }
    return parseXml(xml)
  }
}

// Small bounded parser for Office XML. Retain only text runs, tag names and
// attributes. No DTD, custom entities, processing instructions or external I/O.
const entities = { amp: '&', lt: '<', gt: '>', apos: "'", quot: '"' }
function decode(str) {
  return str.replace(/&(#(?:x[\da-fA-F]{1,8}|[0-9]{1,10})|amp|lt|gt|apos|quot);|&/g, (_, ref) => {
    check(ref)
    if (ref[0] !== '#') return entities[ref]
    const n = ref[1] === 'x' ? parseInt(ref.slice(2), 16) : Number(ref.slice(1))
    check(n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff))
    return String.fromCodePoint(n)
  })
}
function parseXml(xml) {
  const root = { children: [] }, stack = [root]
  const name = /[a-zA-Z_][a-zA-Z0-9_.:-]*/y
  let p = 0, count = 0, attrs = 0
  function space() {
    while (p < xml.length && /\s/.test(xml[p])) ++p
  }
  function getName() {
    name.lastIndex = p
    const result = name.exec(xml)
    check(result && result[0].length < 256)
    p = name.lastIndex
    return result[0]
  }
  function until(terminator) {
    const end = xml.indexOf(terminator, p)
    check(end >= 0)
    const result = xml.slice(p, end)
    p = end + terminator.length
    return result
  }
  while (p < xml.length) {
    const parent = stack[stack.length - 1]
    if (xml[p] !== '<') {
      let end = xml.indexOf('<', p)
      if (end < 0) end = xml.length
      const text = xml.slice(p, end)
      if (parent.name === 't') parent.text += decode(text)
      if (parent === root) check(!text.trim())
      p = end
      continue
    }
    if (xml.startsWith('<!--', p)) { p += 4; until('-->'); continue }
    if (xml.startsWith('<?xml ', p) && !root.children.length) { p += 6; until('?>'); continue }
    if (xml.startsWith('<![CDATA[', p)) {
      p += 9
      const text = until(']]>')
      if (parent.name === 't') parent.text += text
      continue
    }
    check(!xml.startsWith('<!', p) && !xml.startsWith('<?', p), '文档包含不支持的 XML 声明，已停止读取。')
    if (xml.startsWith('</', p)) {
      p += 2
      check(stack.length > 1 && getName() === stack.pop().qname)
      space()
      check(xml[p++] === '>')
      continue
    }
    check(++count <= 120000 && stack.length <= 96, '文档结构过于复杂，请拆分后导入。')
    ++p
    const qname = getName()
    const node = { qname, name: qname.slice(qname.lastIndexOf(':') + 1),
      a: Object.create(null), text: '', children: [] }
    parent.children.push(node)
    space()
    while (xml[p] !== '/' && xml[p] !== '>') {
      check(++attrs <= 360000, '文档结构过于复杂，请拆分后导入。')
      const key = getName()
      space()
      check(xml[p++] === '=' && node.a[key] === undefined)
      space()
      const quote = xml[p++]
      check(quote === '"' || quote === "'")
      node.a[key] = decode(until(quote))
      space()
    }
    if (xml[p] === '/') ++p
    else stack.push(node)
    check(xml[p++] === '>')
  }
  check(stack.length === 1 && root.children.length === 1)
  return root.children[0]
}
const child = (n, tag) => n?.children.find(c => c.name === tag)
const children = (n, tag) => n?.children.filter(c => c.name === tag) || []
function attr(node, name) {
  if (!node) return ''
  return node.a[name] ?? node.a[Object.keys(node.a).find(k => k.endsWith(':' + name))] ?? ''
}
function val(node, tag) { return attr(child(node, tag), 'val') }
function alternate(node) { return child(node, 'Choice') || child(node, 'Fallback') }
function compact(text) {
  return text.replace(/[\u0000-\u001f\u007f\u2028-\u202e\u2066-\u2069]/g, ' ')
    .replace(/\s+/g, ' ').trim()
}
// Incoming Office text is content, never a command, live link or raw HTML.
// Escape markup only where it could start a new Markdown/outline construct.
function plain(text) {
  return compact(text)
    .replace(/<(?=[^\s<]*[a-zA-Z!/?])/g, '＜')
    .replace(/\](?=\s*[\[(])/g, '］')
    .replace(/^(?:#{1,6}|@|>|---|===|~~~|\x60\x60\x60|\*\*\*)/, s => String.fromCodePoint(s.codePointAt(0) + 0xfee0) + s.slice(1))
}
function lineText(para) {
  let text = ''
  function add(n) {
    if (!n) return
    switch (n.name) {
      case 't': text += n.text; return
      case 'tab': case 'br': case 'cr': text += ' '; return
      case 'noBreakHyphen': text += '-'; return
      case 'del': case 'moveFrom': case 'object': case 'drawing': case 'pict':
      case 'instrText': case 'extLst': case 'pPr': case 'rPr': return
      case 'AlternateContent': add(alternate(n)); return
      // Keep the argument boundaries in the small Office Math subset used
      // by authored slides. Concatenated runs would turn x squared into x2.
      case 'f':
        if (!child(n, 'num') || !child(n, 'den')) break
        text += '\\frac{'; add(child(n, 'num')); text += '}{'; add(child(n, 'den')); text += '}'
        return
      case 'sSub': case 'sSup': case 'sSubSup':
        if (!child(n, 'e')) break
        add(child(n, 'e'))
        if (child(n, 'sub')) { text += '_{'; add(child(n, 'sub')); text += '}' }
        if (child(n, 'sup')) { text += '^{'; add(child(n, 'sup')); text += '}' }
        return
      case 'd': {
        const pr = child(n, 'dPr'), open = val(pr, 'begChr'), close = val(pr, 'endChr')
        if (children(n, 'e').length !== 1 || !['()', '[]'].includes(open + close)) break
        text += open; add(child(n, 'e')); text += close
        return
      }
      case 'r': {
        const hidden = child(child(n, 'rPr'), 'vanish')
        if (hidden && !/^(?:0|false|off)$/i.test(attr(hidden, 'val'))) return
        break
      }
    }
    for (const c of n.children) add(c)
  }
  add(para)
  return plain(text)
}
function tableRows(table) {
  const result = []
  for (const row of children(table, 'tr')) {
    const cells = children(row, 'tc').map(c => {
      const paras = children(child(c, 'txBody') || c, 'p')
      return paras.map(lineText).filter(Boolean).join(' / ')
    })
    if (cells.some(Boolean)) result.push(plain(cells.join(' ｜ ')))
  }
  return result
}

function wordStyles(styles) {
  const map = new Map()
  for (const st of children(styles, 'style')) {
    if (attr(st, 'type') === 'paragraph' || !attr(st, 'type')) map.set(attr(st, 'styleId'), st)
  }
  function heading(id) {
    const normalized = id.toLowerCase().replace(/[\s_-]/g, '')
    if (/^(?:title|标题|文档标题|文稿标题)$/.test(normalized)) return 'title'
    if (/^(?:heading|标题)[1-9]$/.test(normalized)) return 'heading'
    return ''
  }
  function outline(props) {
    const level = val(props, 'outlineLvl')
    return level === '' ? '' : /^[0-8]$/.test(level) ? 'heading' : 'body'
  }
  return para => {
    const props = child(para, 'pPr')
    let id = val(props, 'pStyle')
    if (heading(id) === 'title') return 'title'
    const own = outline(props)
    if (own) return own
    for (let depth = 0; id && depth < 12; ++depth) {
      const st = map.get(id)
      const match = heading(val(st, 'name')) || heading(id) || outline(child(st, 'pPr'))
      if (match) return match
      id = val(st, 'basedOn')
    }
    return 'body'
  }
}
async function word(part, warnings) {
  const doc = await part('word/document.xml')
  const body = child(doc, 'body')
  check(doc.name === 'document' && body)
  const typeOf = wordStyles(await part('word/styles.xml', true))
  const lines = []
  let first = '', title = '', explicitTitle = false
  function block(n) {
    if (!n) return
    if (n.name === 'p') {
      const value = lineText(n)
      if (!value) return
      first ||= value
      const type = typeOf(n)
      if (type === 'title' && !explicitTitle && lines.length === 0) {
        title = value
        explicitTitle = true
        lines.push('# ' + value)
      } else if (type === 'heading' || type === 'title') {
        title ||= value
        lines.push('## ' + value)
      } else {
        const list = child(child(n, 'pPr'), 'numPr')
        lines.push((list && val(list, 'numId') !== '0' ? '- ' : '') + value)
      }
    } else if (n.name === 'tbl') {
      const rows = tableRows(n)
      if (rows.length) { first ||= rows[0]; lines.push(rows.join('\n')) }
    } else if (n.name === 'AlternateContent') {
      block(alternate(n))
    } else if (['body', 'sdt', 'sdtContent', 'customXml', 'ins', 'moveTo', 'Choice', 'Fallback'].includes(n.name)) {
      for (const c of n.children) block(c)
    }
  }
  block(body)
  check(lines.length, EMPTY)
  warnings.push('只提取 Word 正文和表格文字，标题层级已简化。未还原图片、图表、页眉页脚和复杂排版，不做 OCR。')
  return { title: title || Array.from(first).slice(0, 48).join(''), markdown: lines.join('\n\n'), warnings }
}

// Follow named local package relationships only. Never assume that slideN.xml
// or notesSlideN.xml has the same sequence as the presentation itself.
function related(path, rels, type) {
  const links = new Map()
  for (const rel of children(rels, 'Relationship')) {
    if (!attr(rel, 'Type').endsWith('/' + type)) continue
    const id = attr(rel, 'Id')
    check(id && !links.has(id))
    check(!attr(rel, 'TargetMode') || attr(rel, 'TargetMode') === 'Internal',
      '幻灯片或备注引用了外部文件，已停止读取。')
    let target
    try { target = decodeURIComponent(attr(rel, 'Target')) }
    catch { throw new Error(BROKEN) }
    check(target && !/[:\\?#\0]/.test(target) && !target.startsWith('//'))
    const segments = target.startsWith('/') ? [] : path.split('/').slice(0, -1)
    for (const name of target.split('/')) {
      if (!name || name === '.') continue
      if (name === '..') { check(segments.length > 0); segments.pop() }
      else segments.push(name)
    }
    const resolved = segments.join('/')
    const folder = type === 'slide' ? 'slides' : 'notesSlides'
    check(segments.length === 3 && segments[0] === 'ppt' && segments[1] === folder && resolved.endsWith('.xml'))
    links.set(id, resolved)
  }
  return links
}
function shapeText(slide, notes = false) {
  const tree = child(child(slide, 'cSld'), 'spTree')
  check(slide.name === (notes ? 'notes' : 'sld') && tree)
  const body = []
  let title = ''
  function visit(n) {
    if (!n) return
    if (n.name === 'sp') {
      const meta = child(n, 'nvSpPr')
      const ph = attr(child(child(meta, 'nvPr'), 'ph'), 'type')
      const name = attr(child(meta, 'cNvPr'), 'name')
      if (name === 'Page number') return
      if (['dt', 'ftr', 'hdr', 'sldNum', 'sldImg'].includes(ph)) return
      if (/^(?:1|true)$/i.test(attr(child(meta, 'cNvPr'), 'hidden'))) return
      const lines = children(child(n, 'txBody'), 'p').map(lineText).filter(Boolean)
      if (!notes && !title && (ph === 'title' || ph === 'ctrTitle' || name === 'Title')) title = lines.join(' ')
      else for (const text of lines) body.push({ text, table: false })
    } else if (n.name === 'graphicFrame') {
      const tbl = child(child(child(n, 'graphic'), 'graphicData'), 'tbl')
      if (tbl) for (const text of tableRows(tbl)) body.push({ text, table: true })
    } else if (n.name === 'AlternateContent') {
      visit(alternate(n))
    } else if (['spTree', 'grpSp', 'Choice', 'Fallback'].includes(n.name)) {
      for (const c of n.children) visit(c)
    }
  }
  visit(tree)
  if (!notes && !title && body.length && !body[0].table && body[0].text.length <= 80) title = body.shift().text
  return { title, lines: body.map(item => item.text) }
}
async function powerPoint(part, warnings) {
  const header = 'ppt/presentation.xml'
  const doc = await part(header)
  check(doc.name === 'presentation')
  const ids = children(child(doc, 'sldIdLst'), 'sldId')
  check(ids.length, '文稿中没有幻灯片。')
  check(ids.length <= LIMIT.slides, '超过 250 页。请拆分演示文稿后再导入。')
  const rels = related(header, await part('ppt/_rels/presentation.xml.rels'), 'slide')
  const pages = [], missing = [], hidden = [], seen = new Set()
  let title = '', hasText = false
  for (const [i, el] of ids.entries()) {
    const idKey = Object.keys(el.a).find(k => k.endsWith(':id'))
    const path = rels.get(el.a[idKey])
    check(path && !seen.has(path), '无法确定幻灯片顺序，请用 PowerPoint 重新保存后再试。')
    seen.add(path)
    const slideDoc = await part(path)
    if (/^(?:0|false|off)$/i.test(attr(slideDoc, 'show'))) hidden.push(i + 1)
    const page = shapeText(slideDoc)
    const slash = path.lastIndexOf('/')
    const refs = await part(path.slice(0, slash + 1) + '_rels/' + path.slice(slash + 1) + '.rels', true)
    const notesPath = related(path, refs, 'notesSlide').values().next().value
    const notes = notesPath ? shapeText(await part(notesPath), true).lines.join(' ') : ''
    if (!page.title && !page.lines.length) missing.push(i + 1)
    if (page.title || page.lines.length || notes) hasText = true
    title ||= page.title
    const source = '原稿第 ' + (i + 1) + ' 页'
    const lines = ['## ' + (page.title || source), ...page.lines]
    if (notes) lines.push('@notes ' + notes)
    lines.push('@source ' + source)
    pages.push(lines.join('\n'))
  }
  check(hasText, EMPTY)
  warnings.push('按原演示顺序提取正文、表格文字和可读取的演讲备注。未还原图片、图表、动画和复杂排版，不做 OCR。')
  if (hidden.length) warnings.push('原稿第 ' + hidden.join('、') + ' 页为隐藏页。文字已提取，分享前请检查是否保留。')
  if (missing.length) warnings.push('第 ' + missing.join('、') + ' 页未找到正文，已保留页码，请核对原稿。')
  return { title: title || '演示文稿', markdown: pages.join('\n\n'), warnings }
}

/**
 * Extract native Office text locally. JSZip 3.10.1 is injected by the host.
 * Returned strings are data: display via textContent, never innerHTML.
 * @param {Uint8Array} bytes
 * @param {'docx'|'pptx'} kind
 * @param {typeof import('jszip')} JSZip
 * @returns {Promise<{title:string, markdown:string, warnings:string[]}>}
 */
export async function readOffice(bytes, kind, JSZip) {
  check(kind === 'docx' || kind === 'pptx', '仅读取 DOCX 或 PPTX 文件。')
  const part = await openPackage(bytes, JSZip)
  const types = await part('[Content_Types].xml')
  check(types.name === 'Types')
  check(!types.children.some(node => /macroEnabled|vbaProject/i.test(attr(node, 'ContentType'))), MACRO)
  const isWord = kind === 'docx'
  const expectedFile = isWord ? '/word/document.xml' : '/ppt/presentation.xml'
  const expectedType = isWord ? 'wordprocessingml.document' : 'presentationml.presentation'
  const matches = children(types, 'Override').find(e => attr(e, 'PartName') === expectedFile)
  check(attr(matches, 'ContentType') === 'application/vnd.openxmlformats-officedocument.' + expectedType + '.main+xml',
    '文件内容与所选类型不符，请确认是 DOCX 或 PPTX。')
  const result = await (isWord ? word : powerPoint)(part, [])
  check(result.markdown.length <= LIMIT.output, '提取的内容超过 12 万字符，请分章节导入。')
  return result
}
