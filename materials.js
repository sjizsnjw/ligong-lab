// User files stay in memory. Only local PDF.js assets are loaded on demand.
// Returned strings are untrusted content. Render with textContent or escape.
;(() => {
  'use strict'
  const MB = 1048576,
    maxText = 3000000,
    maxPage = 240000,
    maxPages = 800
  const fail = (message) => {
    throw new Error(message)
  }
  const assetBase = new URL(
    './vendor/pdfjs/',
    globalThis.document?.currentScript?.src || globalThis.document?.baseURI || 'http://127.0.0.1/',
  )
  const clean = (s) =>
    String(s)
      .replace(/\r\n?/g, '\n')
      .replace(/[\x00-\x08\x0b\x0e-\x1f\x7f]/g, '')
  const tick = () => new Promise((resolve) => setTimeout(resolve, 0))

  function kindOf(file) {
    if (!file || !Number.isFinite(file.size) || !file.size) fail('文件为空或无法读取。')
    if (file.size > 25 * MB) fail('单个文件不能超过 25 MB，请先拆分。')
    const ext = (file.name || '').split('.').at(-1).toLowerCase()
    if (ext === 'ics' || /^text\/calendar\b/i.test(file.type)) return 'calendar'
    if (ext === 'pdf' || file.type === 'application/pdf') return 'pdf'
    if (
      /^(?:png|jpe?g|webp|heic|heif)$/.test(ext) ||
      /^image\/(?:jpeg|png|webp|hei[cf](?:-sequence)?)\b/i.test(file.type)
    )
      return 'image'
    if (['docx', 'pptx', 'xlsx'].includes(ext)) return ext
    if (/^(?:doc|ppt|xls|docm|pptm|xlsm)$/.test(ext))
      fail('请将旧版或含宏的 Office 文件另存为无宏的 DOCX、PPTX、XLSX 或 PDF。')
    if (
      /^text\//.test(file.type) ||
      /^(?:txt|text|md|markdown|csv|tsv|jsonl?|ndjson|log|rst|ipynb|tex|m|py|r|jl|java|c|cc|cpp|cxx|h|hpp|hxx|cs|html?|css|js|jsx|mjs|cjs|ts|tsx|sql|xml|ya?ml|go|rs|kt|swift|sh|ps1|php|rb|v|sv|vhd|vhdl|asm|s|lua|toml|ini|conf|scala|dart|vue|gradle)$/.test(
        ext,
      )
    )
      return 'text'
    fail(
      '暂不支持该格式。可使用 ICS、PDF、DOCX、PPTX、XLSX、文本、代码、JPEG、PNG、WebP 或本机支持的 HEIC 和 HEIF。',
    )
  }

  // Only busy ranges may leave this reader. Do not cache calendar contents as source text.
  async function calendar(file, date) {
    if (!file || !file.size || file.size > 12 * MB) fail('日历文件太大或为空，请导出 300 万字以内的日历。')
    const bytes = await file.arrayBuffer()
    let text
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    } catch {
      fail('请将日历另存为 UTF-8 编码的 ICS 文件。')
    }
    if (text.length > 3000000) fail('日历超过 300 万字，请缩短导出的时间范围。')
    if (!globalThis.CalendarFile) fail('日历读取模块未加载，请刷新页面后重试。')
    return CalendarFile.read(text, date)
  }

  async function read(file, onProgress = () => {}) {
    const kind = kindOf(file),
      name = clean(file.name || '资料'),
      pages = [],
      warnings = []
    const warn = (message) => {
      if (!warnings.includes(message)) warnings.push(message)
    }
    let total = 0
    const add = (label, s, image = false, figures = []) => {
      const text = clean(s)
      if (pages.length >= maxPages) fail('资料超过 800 页，请分段导入。')
      if (text.length > maxPage) fail(label + ' 的文本超过 24 万字，请分成较小的页面或数据表。')
      if ((total += text.length) > maxText) fail('资料总文本超过 300 万字，请分段导入。')
      pages.push({
        number: pages.length + 1,
        label,
        text,
        ...(image || figures.length ? { image: true } : {}),
        ...(figures.length ? { figures } : {}),
      })
    }
    const progress = (i, n, label) => onProgress(i, n, label)
    if (kind === 'calendar') {
      const now = new Date()
      const date = [
        now.getFullYear(),
        String(now.getMonth() + 1).padStart(2, '0'),
        String(now.getDate()).padStart(2, '0'),
      ].join('-')
      await calendar(file, date)
      add('本机日历', '日历仅在本机读取。安排每一天时只取当天占用时段，日历空白处不自动视为可学习。')
    } else if (kind === 'image') {
      const bmp = await bitmap(file)
      try {
        // Keep the original file intact. Verify HEIF can also be painted to
        // the canvas before telling the student the attachment is usable.
        if (bmp.heif) {
          await photoPreview(bmp)
          warn('本机保留照片原件。预览和附图使用本机转换的 JPEG。')
        }
        add(`图片 · ${bmp.originalWidth} × ${bmp.originalHeight}`, '', true)
      } finally {
        bmp.close()
      }
    } else if (kind === 'pdf') {
      await readPDF(file, { add, warn, progress })
    } else if (kind === 'text') {
      const raw = new Uint8Array(await file.arrayBuffer())
      const text = decodeText(raw, warn)
      if (!text.trim()) fail('没有读到文字，请确认文件内容和编码。')
      textSections(text, name, add)
    } else {
      await readOffice(file, kind, { add, warn, progress })
    }
    if (!pages.length) fail('未找到可读取的页面。请确认格式或另存为 PDF。')
    progress(pages.length, pages.length, pages.at(-1).label)
    return { name, kind, pages, warnings }
  }

  function decodeText(raw, warn) {
    const utf16 =
      raw[0] === 255 && raw[1] === 254 ? 'utf-16le' : raw[0] === 254 && raw[1] === 255 ? 'utf-16be' : null
    if (!utf16 && raw.includes(0)) fail('检测到二进制内容。请使用纯文本或支持的文档格式。')
    try {
      return clean(new TextDecoder(utf16 || 'utf-8', { fatal: true }).decode(raw))
    } catch {
      try {
        const s = new TextDecoder('gb18030', { fatal: true }).decode(raw)
        warn('文件按 GB18030 解码。若有乱码，请另存为 UTF-8。')
        return clean(s)
      } catch {
        fail('无法识别文字编码，请另存为 UTF-8。')
      }
    }
  }
  // Keep exact line references and avoid wrapping a row unless it alone is too long.
  function textSections(text, name, add) {
    const tabular = /\.(csv|tsv)$/i.test(name)
    const head = tabular ? text.split('\n', 1)[0] : ''
    const repeat = head && head.length <= 4000 && !(head.match(/"/g)?.length % 2)
    let at = 0,
      start = 1
    while (at < text.length) {
      let end = Math.min(at + 10500, text.length)
      if (end < text.length) {
        const nl = text.lastIndexOf('\n', end - 1)
        if (tabular) {
          let safe = 0,
            quoted = false
          for (let i = at; i < Math.min(text.length, at + maxPage); i++) {
            if (text[i] === '"') quoted = !quoted
            if (text[i] === '\n' && !quoted) {
              if (i >= end && safe) break
              safe = i + 1
              if (i >= end) break
            }
          }
          if (!safe) {
            if (quoted || text.length - at > maxPage) fail('数据行过长或双引号未闭合，请检查文本表格。')
            safe = text.length
          }
          end = safe
        } else if (nl >= at + 6000) end = nl + 1
        if (/[\uD800-\uDBFF]/.test(text[end - 1])) end--
      }
      const part = text.slice(at, end),
        count = part.match(/\n/g)?.length || 0
      const last = start + count - (part.endsWith('\n') ? 1 : 0)
      const lines = last === start ? start : start + '–' + last
      const withHeader = at && repeat
      const suffix = withHeader
        ? ' · 附首行表头'
        : (at > 0 && text[at - 1] !== '\n') || (end < text.length && text[end - 1] !== '\n')
          ? ' · 原文字符 ' + (at + 1) + '–' + end
          : ''
      add(`第 ${lines} 行` + suffix, (withHeader ? head + '\n' : '') + part)
      at = end
      start += count
    }
  }

  async function pageImage(file, pageNumber = 1, figure = 1) {
    const kind = kindOf(file),
      num = Number(pageNumber)
    if (!Number.isInteger(num) || num < 1) fail('请指定有效页码。')
    if (kind === 'image' && num === 1) {
      const src = await bitmap(file)
      try {
        return await photoPreview(src)
      } finally {
        src.close()
      }
    }
    if (kind === 'docx' || kind === 'pptx') return (await pageImages(file, [num], undefined, [figure]))[0]
    if (kind !== 'pdf') fail('这份资料没有可附上的图片。')
    return (await pageImages(file, [num]))[0]
  }
  // A batch owns a single PDF worker. Render one page at a time, releasing
  // the operator list and canvas before decoding the next scan.
  async function pageImages(file, numbers, signal, indices = []) {
    if (!Array.isArray(numbers) || numbers.length > 24 || numbers.some((n) => !Number.isInteger(n) || n < 1))
      fail('请指定有效的附图页码。')
    signal?.throwIfAborted()
    if (!numbers.length) return []
    const kind = kindOf(file)
    if (kind === 'docx' || kind === 'pptx') {
      const zip = await officePackage(file)
      const pictures = []
      // Resolve local relationships afresh. Never treat a client-supplied
      // media filename or external hyperlink as a readable image.
      await readOffice(
        file,
        kind,
        {
          add: (_label, _text, _image, items = []) => pictures.push(items),
          progress: () => signal?.throwIfAborted(),
          warn: () => {},
        },
        zip,
      )
      const encoded = new Map(),
        result = []
      for (const [i, page] of numbers.entries()) {
        signal?.throwIfAborted()
        const index = indices[i] ?? 1
        if (!Number.isInteger(index) || index < 1) fail('请选择有效的内嵌图编号。')
        const name = pictures[page - 1]?.[index - 1]
        if (!name) fail('这页没有选中的内嵌图，请重新查看原文。')
        if (!encoded.has(name)) {
          const input = new File([await zip.binary(name)], name.split('/').at(-1))
          const photo = await bitmap(input)
          try {
            encoded.set(name, await photoPreview(photo))
          } finally {
            photo.close()
          }
        }
        result.push(encoded.get(name))
      }
      return result
    }
    if (kind !== 'pdf') {
      if (numbers.length !== 1 || numbers[0] !== 1) fail('请指定有效的图片页码。')
      return [await pageImage(file)]
    }
    return withPDF(file, async (doc, api) => {
      const result = []
      for (const num of numbers) {
        signal?.throwIfAborted()
        if (num > doc.numPages) fail('页码超过这份 PDF 的范围。')
        const page = await doc.getPage(num)
        try {
          const base = page.getViewport({ scale: 1 })
          result.push(
            await toJpeg(
              base.width,
              base.height,
              async (ctx, w, h) => {
                const viewport = page.getViewport({ scale: Math.min(w / base.width, h / base.height) })
                const task = page.render({
                  canvasContext: ctx,
                  viewport,
                  annotationMode: api.AnnotationMode.DISABLE,
                })
                const cancel = () => task.cancel()
                signal?.addEventListener('abort', cancel, { once: true })
                try {
                  await task.promise
                } finally {
                  signal?.removeEventListener('abort', cancel)
                }
              },
              true,
            ),
          )
        } finally {
          page.cleanup()
        }
      }
      signal?.throwIfAborted()
      return result
    })
  }
  // An unusually dense scan can overrun a model reply even as a one-page
  // request. Use overlapping horizontal bands of the already authorized
  // raster. No neighbouring pages or original image metadata are added.
  async function imageBand(url, range, signal) {
    const [top, bottom] = range || []
    if (
      ![top, bottom].every(Number.isInteger) ||
      top < 0 ||
      bottom > 1000 ||
      top >= bottom ||
      !/^data:image\/jpeg;base64,/.test(url)
    )
      fail('局部原图范围无效。')
    signal?.throwIfAborted()
    const img = new Image()
    img.src = url
    await img.decode()
    try {
      signal?.throwIfAborted()
      const width = img.naturalWidth
      const y = Math.floor((img.naturalHeight * top) / 1000)
      const h = Math.ceil((img.naturalHeight * bottom) / 1000) - y
      return await toJpeg(width, h, (ctx, w, height) => ctx.drawImage(img, 0, y, width, h, 0, 0, w, height))
    } finally {
      img.removeAttribute('src')
    }
  }
  async function toJpeg(w, h, paint, vector = false) {
    if (!Number.isFinite(w + h) || w <= 0 || h <= 0) fail('图片页尺寸无效。')
    const scale = Math.min(1650 / Math.max(w, h), vector ? 3 : 1)
    const canvas = document.createElement('canvas')
    canvas.width = Math.ceil(w * scale)
    canvas.height = Math.ceil(h * scale)
    try {
      const ctx = canvas.getContext('2d', { alpha: false })
      if (!ctx) fail('浏览器没有足够空间绘制图片。请关闭其他页面或缩小图片后重试。')
      ctx.fillStyle = '#fff'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      await paint(ctx, canvas.width, canvas.height)
      for (const quality of [0.87, 0.72, 0.54, 0.38]) {
        const encoded = canvas.toDataURL('image/jpeg', quality)
        if (encoded.startsWith('data:image/jpeg;base64,') && encoded.length <= 1150000) return encoded
      }
      fail('该页压缩后仍过大，请裁剪到需要学习的区域。')
    } finally {
      canvas.width = canvas.height = 0
    }
  }
  const heifHint = '这张 HEIC 或 HEIF 照片无法在当前浏览器解码。请在相册中导出为 JPEG，或将照片截图后上传。'
  const tooLarge = '图片尺寸过大。请先裁剪、缩小照片，或上传截图。'
  const fullPixels = 48000000
  function checkPhotoSize(w, h) {
    // A 48 MP phone sensor can output 8064×6048. Permit the small margin
    // only for native downsampling. Never paint a full-size camera canvas.
    if (!w || !h || w * h > 48 * MB || Math.max(w, h) > 20000) fail(tooLarge)
  }
  function heifSize(raw, v, ascii) {
    // Walk only ftyp and meta/iprp/ipco/ispe. Never interpret compressed
    // image bytes as metadata. Check every declared tile and display size.
    let budget = 4096,
      type = '',
      w = 0,
      h = 0
    function boxes(at, end, level) {
      while (at < end) {
        if (--budget < 0 || end - at < 8) fail(heifHint)
        const tag = ascii(at + 4, 4)
        let size = v.getUint32(at),
          body = at + 8
        if (size === 1) {
          if (end - at < 16 || v.getUint32(at + 8)) fail(heifHint)
          size = v.getUint32(at + 12)
          body += 8
        } else if (!size) size = end - at
        const next = at + size
        if (next < body || next > end) fail(heifHint)
        if (level === 0 && tag === 'ftyp') {
          if (next - body < 8) fail(heifHint)
          for (let pos = body; pos + 4 <= Math.min(next, body + 256); pos += 4) {
            if (pos === body + 4) continue
            const brand = ascii(pos, 4)
            if (/^he(?:ic|ix|vc|vx|im|is|vm|vs)$/.test(brand)) type = 'image/heic'
            else if (brand === 'mif1' || brand === 'msf1') type ||= 'image/heif'
          }
        } else if (level === 0 && tag === 'meta') {
          if (next - body < 4) fail(heifHint)
          boxes(body + 4, next, 1)
        } else if ((level === 1 && tag === 'iprp') || (level === 2 && tag === 'ipco')) {
          boxes(body, next, level + 1)
        } else if (level === 3 && tag === 'ispe') {
          if (next - body < 12) fail(heifHint)
          const width = v.getUint32(body + 4),
            height = v.getUint32(body + 8)
          checkPhotoSize(width, height)
          if (width * height > w * h) {
            w = width
            h = height
          }
        }
        at = next
      }
    }
    boxes(0, raw.length, 0)
    if (!type || !w || !h) fail(heifHint)
    return { w, h, type }
  }
  async function photoHeader(file) {
    const raw = new Uint8Array(await file.arrayBuffer()),
      v = new DataView(raw.buffer)
    const ascii = (at, n) => String.fromCharCode(...raw.subarray(at, at + n))
    let w = 0,
      h = 0,
      type = ''
    if (raw.length >= 24 && v.getUint32(0) === 0x89504e47 && v.getUint32(4) === 0x0d0a1a0a) {
      type = 'image/png'
      w = v.getUint32(16)
      h = v.getUint32(20)
    } else if (raw[0] === 255 && raw[1] === 216) {
      type = 'image/jpeg'
      for (let p = 2; p + 9 < raw.length && raw[p] === 255;) {
        const marker = raw[p + 1]
        if (marker === 255) {
          p++
          continue
        }
        if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
          h = v.getUint16(p + 5)
          w = v.getUint16(p + 7)
          break
        }
        const size = v.getUint16(p + 2)
        if (size < 2 || marker === 0xda) break
        p += size + 2
      }
    } else if (raw.length >= 30 && ascii(0, 4) === 'RIFF' && ascii(8, 4) === 'WEBP') {
      type = 'image/webp'
      switch (ascii(12, 4)) {
        case 'VP8 ':
          w = v.getUint16(26, true) & 16383
          h = v.getUint16(28, true) & 16383
          break
        case 'VP8L':
          w = 1 + (v.getUint32(21, true) & 16383)
          h = 1 + ((v.getUint32(21, true) >>> 14) & 16383)
          break
        case 'VP8X':
          w = 1 + (v.getUint32(24, true) & 16777215)
          h = 1 + (v.getUint32(26, true) >>> 8)
          break
      }
    } else if (raw.length >= 12 && ascii(4, 4) === 'ftyp') return heifSize(raw, v, ascii)
    if (!w || !h) {
      if (/\.hei[cf]$/i.test(file.name) || /^image\/hei[cf]/i.test(file.type)) fail(heifHint)
      fail('未识别有效的 JPEG、PNG 或 WebP 图片。')
    }
    checkPhotoSize(w, h)
    return { w, h, type }
  }
  async function bitmap(file) {
    const { w, h, type } = await photoHeader(file)
    const heif = type.startsWith('image/hei')
    const input = file.type === type ? file : file.slice(0, file.size, type)
    const scale = Math.min(1, 1650 / Math.max(w, h))
    let source, url
    const close = () => {
      source?.close?.()
      if (url) {
        source?.removeAttribute('src')
        URL.revokeObjectURL(url)
      }
    }
    // Request only one dimension to preserve the browser's EXIF orientation.
    if (typeof createImageBitmap === 'function') {
      try {
        source =
          scale < 1
            ? await createImageBitmap(input, {
                resizeWidth: Math.min(h, Math.max(1, Math.round(w * scale))),
                resizeQuality: 'high',
              })
            : await createImageBitmap(input)
      } catch {}
    }
    if (!source) {
      if (w * h > fullPixels) fail(tooLarge)
      // Some mobile engines support a photo codec only in <img>.
      try {
        url = URL.createObjectURL(input)
        source = new Image()
        await new Promise((resolve, reject) => {
          source.onload = resolve
          source.onerror = reject
          source.src = url
        })
        source.onload = source.onerror = null
      } catch {
        close()
        fail(heif ? heifHint : '图片解码失败，请将原图另存为 JPEG 或 PNG。')
      }
    }
    const width = source.naturalWidth || source.width
    const height = source.naturalHeight || source.height
    if (!width || !height || width * height > fullPixels || Math.max(width, height) > 20000) {
      close()
      fail(tooLarge)
    }
    const rotated = w > h !== width > height
    return {
      source,
      width,
      height,
      originalWidth: rotated ? h : w,
      originalHeight: rotated ? w : h,
      close,
      heif,
    }
  }
  async function photoPreview(photo) {
    try {
      return await toJpeg(photo.width, photo.height, (ctx, w, h) => ctx.drawImage(photo.source, 0, 0, w, h))
    } catch (error) {
      if (photo.heif) fail(heifHint)
      throw error
    }
  }

  const normalized = (s) =>
    String(s)
      .normalize('NFKC')
      .toLowerCase()
      .replace(/[−–—]/g, '-')
      .replace(/[×·]/g, '*')
      .replace(/÷/g, '/')
      .replace(/[ \t]+/g, ' ')
  function pageRefs(query, sourceNames) {
    const refs = new Set(),
      digits = '零一二三四五六七八九'
    function value(s) {
      if (/^\d+$/.test(s)) return Number(s)
      s = s.replaceAll('两', '二').replaceAll('〇', '零')
      if (!/[十百千]/.test(s)) return Number([...s].map((ch) => digits.indexOf(ch)).join(''))
      let n = 0,
        d = 0
      for (const ch of s) {
        const unit = { 十: 10, 百: 100, 千: 1000 }[ch]
        if (unit) {
          n += unit * (d || 1)
          d = 0
        } else d = digits.indexOf(ch)
      }
      return n + d
    }
    function range(a, b) {
      const lo = value(a),
        hi = b ? value(b) : lo
      if (lo < 1 || hi > maxPages || lo > hi || !Number.isInteger(lo) || !Number.isInteger(hi)) {
        refs.add(0)
        return
      }
      for (let i = lo; i <= hi; i++) refs.add(i)
    }
    const q = query
      .replace(/[ \t]/g, '')
      .replace(/页([-~到至])第?(?=[0-9零〇一二三四五六七八九十百千两]+页)/g, '$1')
    for (const m of q.matchAll(/(?<!目)前([0-9零〇一二三四五六七八九十百千两]+)页/g)) range('1', m[1])
    // Only page locators may narrow the selected files. A count of requested
    // plots, a figure number or an exercise number is not a page number.
    const output =
      /(?:前|每|共|有|成|写|用|做|画|出|生成|整理|编制|制作|提供|排版|准备|设计|总结|压缩|扩展|限定|控制在|不超过|一共|总计|大约|约|至少|最多|需要|给我|为|分成|共计|包含)$/
    const units =
      /^(?:以内|左右|以上|以下|之内|篇幅|的?(?:讲稿|摘要|海报|报告|总结|笔记|论文|讲义|教材|ppt|幻灯片|课件|提纲|文档|文章))/
    // Course descriptions also reach the reader. “每天看 10 页” is a
    // desired pace, and “已读完 10 页” reports progress, not a citation.
    const pace =
      /(?:每[零〇一二两三四五六七八九十百\d]{0,3}(?:天|日|周|晚|次|月|小时|分钟|节课|堂课|阶段)|一(?:天|周|次|晚)|至少|最多|总共|计划|目标是)(?:只|再|要|想|需|能|各|先|多|大约|计划|希望|平均|完成|读|看|阅读|学|学习|复习|精读|泛读|研读|刷|消化|推进|掌握|理解){0,5}$/
    const progress =
      /(?:已(?:经)?(?:读|学|看|阅读|学习|完成)|(?:看|读|学|学习|阅读|复习)(?:过|了|完|完了|过了)|剩下|还剩|余下|尚有|还有|本书(?:有|长|厚)?|有(?:一|几)?本|总长|总计|(?:周|天|月)内把)$/
    const number = '(?:[0-9]{1,12}|[零〇一二三四五六七八九十百千两]{1,12})'
    const cn = new RegExp(
      '(?:第|(?<![0-9])(?=[0-9]))(' +
        number +
        '(?:[,、和及]第?' +
        number +
        '){0,79})(?:[-~到至]第?(' +
        number +
        '))?(页|张幻灯片|个工作表|张课件|个?片段)',
      'g',
    )
    for (const m of q.matchAll(cn)) {
      if (!m[0].startsWith('第')) {
        const left = q.slice(Math.max(0, m.index - 16), m.index),
          right = q.slice(m.index + m[0].length, m.index + m[0].length + 15)
        const locate = /(?:看|读|参考|翻到|讲解|解释|参照|[只仅](?:使)?用)$/.test(left)
        if (
          m[3] !== '页' ||
          (!locate && (output.test(left) || units.test(right))) ||
          (!/[,、和及]/.test(m[1]) && (pace.test(left) || progress.test(left)))
        )
          continue
      }
      const parts = m[1].split(/[,、和及]第?/)
      for (const p of parts.slice(0, -1)) range(p)
      range(parts.at(-1), m[2])
    }
    for (const m of q.matchAll(/(?:幻灯片|工作表|页码|片段)[:#]?第?(\d+)(?:[-~到至](\d+))?/g))
      range(m[1], m[2])
    // P2 is a legitimate short page reference but also a common variable,
    // point or problem ID. Require a reading cue or a standalone locator for
    // bare P, while preserving unambiguous page/slide/sheet syntax.
    function shortPage(m) {
      const left = query.slice(Math.max(0, m.index - 70), m.index).trimEnd()
      const right = query.slice(m.index + m[0].length, m.index + m[0].length + 60).trimStart()
      const exclusion =
        /(?:不要|不想|不希望|别|请勿|不得|勿|禁止|不许|不可|不能|不必|不)(?:再|给模型|向云端)?(?:看|读|取|选|发|传|用|读取|阅读|使用|选取|参考|分析|上传|发送|包含|分享|提供|附带|给模型)?$/
      if (
        /^(?:\(.*?隐私.*?\))?(?:页)?(?:保密|除外|不发|别发|不要发|不要传|不要用|禁止|跳过|排除|(?:是|有|含有|包含)?(?:个人|私人)?(?:隐私|私密|敏感信息|个人信息))/.test(
          right,
        )
      )
        return true
      if (/除(?:了|去)?$/.test(left) && /^(?:以|之)?外/.test(right)) return true
      if (
        /^(?:[=<>≤≥≈≠+*^%∈_]|\.(?:\d|pdf|pptx?|xlsx?|docx?|md|txt|csv)|-\s*[a-z]|\([^)]*\)|[题问]|小题)/.test(
          right,
        ) ||
        /(?:[=<>≤≥≈≠+*^%_]|题号|例题|题目|习题|问题|小题|题|problem|exercise|question|[a-z]\()$/.test(left)
      )
        return false
      const leading = left.replace(/(?:p\.?\s*\d+\s*(?:和|与|及|、|,|and|&|\/)\s*)+$/, '').trimEnd()
      const trailing = right.replace(/^(?:(?:和|与|及|、|,|and|&|\/)\s*p\.?\s*\d+\s*)+/, '')
      const source =
        /(?:讲义|教材|图书|书本|课本|手册|文档|课件|资料|文件|试卷|页码|原文|书|pdf|pptx?|[.](?:txt|md|docx)|[只仅](?:发|选|使用|用|取|读|看)|发送|选中|翻到|翻|查阅|阅读|读取)(?:里|的|中|上|到|第)?[:#]?$/.test(
          leading,
        ) || sourceNames.some((name) => leading.endsWith(name))
      if (source || exclusion.test(leading)) return true
      if (
        /(?:[\/]|点|功率|压强|压力|参数|变量|符号|假设|令|设|调节|改变|求|计算|模拟|仿真|推导|测量|坐标|端口|柱|输入|输出|节点|概率|系数|状态|滑块|量|求解|方程|原理|实验)$/.test(
          leading,
        ) ||
        /^(?:的|之间的?)?(?:[两三二\d]个?)?(?:值|数值|取值|大小|单位|变化|关系|作用|物理意义|变量|参数|范围|坐标|位置|功率|曲线|调|为|等于|设为|从|之差|之比|之和|差值|比值|滑块|[=+*^/])/.test(
          trailing,
        )
      )
        return false
      const reading =
        /(?:读|查看|看|参考|参照|定位|参见|根据|按照|结合|使用|上传|引用|见|摘自|摘录|取自|解读|讲解|解释|总结|讲|复习|学习|阅读|选择|选取|排除|跳过|略过|忽略|去掉|删去|屏蔽|剔除|\b(?:read|explain|see|from|on|at|only|summarize|exclude|skip|omit|ignore|except))(?:的|中|到)?[:#]?$/.test(
          leading,
        )
      if (reading || /^(?:页|中|上|里|第\d+题)/.test(right)) return true
      if (m[4] && (/\s-|\-\s/.test(m[0]) || Number(m[4]) < Number(m[3]))) return false
      if (/\/$/.test(left) || /^\//.test(right)) return false
      return !leading && (!trailing || /^(?:的|[,。!?！？])/.test(trailing))
    }
    const en =
      /(?<![a-z0-9_])(pages?\.?|pp?\.?|slides?|sheets?)\s*(#?)\s*(\d+)(?:\s*(?:[-~到至]|to)\s*(?:p(?:ages?)?\.?\s*)?(\d+))?(?![a-z0-9_]|\.\d)/g
    for (const m of query.matchAll(en)) {
      if (m[1] === 'p' && !m[2] && !shortPage(m)) continue
      range(m[3], m[4])
      if (/^(?:pages|pp|slides|sheets)/.test(m[1])) {
        const more =
          /\s*(?:,\s*(?:and\s*)?|、|and\s+|和|及)(\d+)(?:\s*(?:[-~到至]|to)\s*(\d+))?(?![a-z0-9_]|\.\d)/y
        more.lastIndex = m.index + m[0].length
        let next
        while ((next = more.exec(query))) range(next[1], next[2])
      }
    }
    return refs
  }
  function mentions(files, q) {
    const hits = []
    const names = files.map((file) => {
      const name = normalized(file.name || '').trim()
      return { file, name, stem: name.replace(/\.[^.]+$/, '').trim() }
    })
    const single = new Set(names.map((n) => n.stem).filter((s) => /^[a-z\p{Script=Han}]$/u.test(s)))
    function shortFile(stem, at, end) {
      if (!single.has(stem)) return false
      // A bare A can be an algebra symbol. Require a file action and a
      // complete list of known names, e.g. “不要发A” or “只读A和B”.
      let left = q.slice(Math.max(0, at - 80), at).trimEnd(),
        right = q.slice(end, end + 80).trimStart()
      for (let j = 0; j < 10; j++) {
        const prev = left.match(/(.)\s*(?:和|与|及|以及|、|,|&|and)$/u)
        if (!prev || !single.has(prev[1])) break
        left = left.slice(0, prev.index).trimEnd()
      }
      for (let j = 0; j < 10; j++) {
        const next = right.match(/^(?:和|与|及|以及|、|,|&|and)\s*(.)/u)
        if (!next || !single.has(next[1])) break
        right = right.slice(next[0].length).trimStart()
      }
      if (
        /^(?:都|请)?(?:不(?:要|想|愿意|许|能)?|别|请勿|禁止)(?:上传|发送|提供|传|发|附|用|读|选|看|参考|分享)/.test(
          right,
        )
      )
        return true
      const action =
        /(?:只|仅|不|别|请勿|禁止|忽略|排除|省略|跳过|去掉|上传|发送|阅读|对比|比较|选择|读取|\b(?:only|read|send|skip|omit|exclude))(?:要|想|需要|愿意|许|能)?(?:用|发|传|看|读|附|选|取|附上|使用|保留|参考|提供|处理|分享|给模型)?$/.test(
          left,
        )
      return (
        action &&
        /^(?:$|[、,。!?;]|[二两三四五六七八九十\d]份|的?(?:内容|原文|材料|附件|数据|重点|文本|文件|文档|资料))/.test(
          right,
        )
      )
    }
    for (const { file, name, stem } of names) {
      if (!stem) continue
      let at = 0
      for (let i = 0; i < 128; i++) {
        at = q.indexOf(stem, at)
        if (at < 0) break
        const full = name !== stem && q.startsWith(name, at)
        const end = at + (full ? name.length : stem.length)
        const before = q[at - 1] || '',
          after = q.slice(end, end + 25).trimStart()
        const named =
          full ||
          stem.length >= 2 ||
          /^[》」】"'”]|^(?:文件|文档|资料|的?(?:第.{1,10}页|首页|尾页|末页|最后一页|p\.?\s*\d))/.test(
            after,
          ) ||
          shortFile(stem, at, end)
        const partOfWord =
          (/[a-z0-9_]/.test(before) && /^[a-z0-9_]/.test(stem)) ||
          (/[a-z0-9_]$/.test(stem) && /^[a-z0-9_]/.test(q[end] || '') && !/^p\.?\d/.test(after))
        if (named && !partOfWord) hits.push({ file, at, end, stem })
        at = end
      }
    }
    // Prefer an exact full name to an overlapping shorter stem.
    const found = []
    for (const hit of hits.sort((a, b) => a.at - b.at || b.end - a.end)) {
      const last = found.at(-1)
      if (!last || hit.at >= last.end || (hit.at === last.at && hit.end === last.end)) found.push(hit)
    }
    return found
  }
  function scope(sources, query = '') {
    // NFKC otherwise turns an explicit subscript or exponent (P₂ or p²)
    // into the same spelling as the printed page locator P2.
    const q = normalized(String(query).replace(/([pPＰｐ])(?=[₀-₉⁰¹²³⁴⁵⁶⁷⁸⁹])/g, '$1_')).slice(0, 32000)
    const files = sources.filter((x) => x && Array.isArray(x.pages))
    const hits = mentions(files, q),
      names = [...new Set(hits.map((h) => h.stem))]
    const named = files.filter((f) => hits.some((h) => h.file === f)),
      namedIds = named.map((f) => f.id)
    const refs = pageRefs(q, names),
      bySource = new Map()
    const lastPage = (text, file) =>
      /最后一页|末页|尾页/.test(text) ? file.totalPages || file.pages.at(-1)?.number || 0 : null
    if (/首页/.test(q)) refs.add(1)
    // Bind a separate locator to each named file. Students can also put
    // locators first (“第1页选甲，第2页选乙”). Shared page lists remain shared.
    if (
      named.length >= 2 &&
      new Set(namedIds).size === named.length &&
      !hits.some((h, i) => i && h.at === hits[i - 1].at)
    ) {
      const before = q.slice(0, hits[0].at)
      const pageFirst = pageRefs(before, []).size > 0 || /首页|最后一页|末页|尾页/.test(before)
      for (const [i, h] of hits.entries()) {
        const raw = pageFirst ? q.slice(hits[i - 1]?.end || 0, h.at) : q.slice(h.end, hits[i + 1]?.at)
        const part = '资料' + raw.replace(/^[》」】"'”]/, '')
        const local = pageRefs(part, [])
        if (/首页/.test(part)) local.add(1)
        const end = lastPage(part, h.file)
        if (end !== null) local.add(end)
        if (!local.size) continue
        if (!bySource.has(h.file.id)) bySource.set(h.file.id, new Set())
        for (const n of local) bySource.get(h.file.id).add(n)
      }
      const combined = new Set([...bySource.values()].flatMap((v) => [...v]))
      if (bySource.size !== named.length || [...refs].some((n) => !combined.has(n))) bySource.clear()
      else for (const n of combined) refs.add(n)
    }
    const specific =
      bySource.size ||
      (named.length &&
        !/其他|其余|另外几份/.test(q) &&
        (refs.size || named.length > 1 || !/对比|比较|联系|一起/.test(q)))
    const relevant = specific ? named : files
    if (relevant.length === 1) {
      const end = lastPage(q, relevant[0])
      if (end !== null) refs.add(end)
    } else if (!bySource.size && relevant.length && lastPage(q, relevant[0]) !== null) {
      const shared = [...refs]
      for (const file of relevant) {
        const end = lastPage(q, file)
        bySource.set(file.id, new Set([...shared, end]))
        refs.add(end)
      }
    }
    const seen = new Set(),
      missing = new Set()
    const matches = refs.size
      ? relevant
          .map((s) => ({
            ...s,
            pages: s.pages.filter((p) => {
              if (!(bySource.get(s.id) || refs).has(p.number)) return false
              seen.add(p.number)
              return true
            }),
          }))
          .filter((s) => s.pages.length)
      : relevant
    for (const [id, numbers] of bySource) {
      const available = new Set(matches.find((f) => f.id === id)?.pages.map((p) => p.number))
      for (const n of numbers) if (!available.has(n)) missing.add(n)
    }
    for (const n of refs) if (!seen.has(n)) missing.add(n)
    return { refs, files: matches, missing: [...missing], namedIds, bySource }
  }
  function keywords(q) {
    const stop =
      /请问|请你|给我|帮我|能否|根据|结合|这份|这些|材料|资料|文档|文章|课件|内容|详细|说明|解释|分析|讲解|概括|总结|归纳|关于|如何|怎么|为什么|什么|重点|每页|全书|全文|学习|理解|第?\s*\d+\s*页/g
    const tokens = new Map()
    for (const word of q.replace(stop, ' ').match(/[\p{Script=Han}]+|[a-zα-ω][a-zα-ω\d_]*|\d+(?:\.\d+)?/gu) ||
      []) {
      if (tokens.size >= 90) break
      if (/[\p{Script=Han}]/u.test(word)) {
        if (word.length === 1 && !/[和与了呢吗的请为该从是在中对把及跟]/.test(word)) tokens.set(word, 0.55)
        if (word.length >= 3 && word.length <= 16) tokens.set(word, 3.5)
        for (let k = 0; k < Math.min(word.length - 1, 36); k++) tokens.set(word.slice(k, k + 2), 1.5)
      } else if (!/^(a|i|explain|of|an|the|to|and|in|is|this|what|how|why|page|slide|please)$/.test(word)) {
        tokens.set(word, /^\d+$/.test(word) ? 0.45 : word.length === 1 ? 0.7 : 2)
      }
    }
    for (const formula of q.match(/[a-zα-ω\d_]+(?:\s*[=+\-*/^<>≤≥≈]\s*[\wα-ω.]+)+/g) || []) {
      tokens.set(formula.replace(/\s|\^/g, ''), 5)
    }
    return [...tokens]
  }
  const leftSafe = (s, i) => (i > 0 && /[\uDC00-\uDFFF]/.test(s[i]) ? i - 1 : i)
  function excerpt(s, at, length) {
    if (s.length <= length) return { start: 0, end: s.length, text: s.trim() }
    let start = Math.max(0, Math.min(s.length - length, at - Math.floor(length / 3)))
    if (start > 0) {
      const before = s.slice(start, start + Math.min(80, Math.floor(length / 4)))
      const boundary = before.search(/[\n。！？]/)
      if (boundary >= 0 && start + boundary < at) start += boundary + 1
    }
    start = leftSafe(s, start)
    let end = leftSafe(s, start + length)
    if (end < s.length) {
      const stop = Math.max(...['\n', '。', '！', '？'].map((ch) => s.lastIndexOf(ch, end - 1)))
      if (stop - start >= length * 0.77 && stop >= at) end = stop + 1
    }
    return { start, end, text: s.slice(start, end).trim() }
  }

  // Excerpts of a table need the original header and whole rows. Otherwise a
  // clipped 12.5 could become 2.5, or a numeric row could masquerade as labels.
  function tableExcerpt(body, at, lo, hi, budget, quoted) {
    if (lo === 0 && hi === body.length && body.length <= budget)
      return { start: 0, end: body.length, text: body }
    const rows = []
    let begin = 0,
      inQuote = false
    for (let i = 0; i < body.length; i++) {
      if (quoted && body[i] === '"') inQuote = !inQuote
      if (!inQuote && (body[i] === '\n' || i === body.length - 1)) {
        rows.push([begin, i + (body[i] === '\n' ? 0 : 1)])
        begin = i + 1
      }
    }
    const empty = { start: at, end: at + 1, text: '' }
    if (inQuote || rows.length < 2) return empty
    const header = body.slice(0, rows[0][1]) + '\n'
    const valid = rows.slice(1).filter(([a, b]) => a >= lo && b <= hi)
    if (!valid.length) return empty
    let current = valid.findIndex(([, b]) => at <= b)
    if (current < 0) current = valid.length - 1
    let [a, b] = valid[current]
    const room = budget - header.length
    if (b - a > room) return empty
    let k = current
    while (k > 0 && b - valid[k - 1][0] <= room / 3) a = valid[--k][0]
    for (let j = current + 1; j < valid.length && valid[j][1] - a <= room; j++) b = valid[j][1]
    while (k > 0 && b - valid[k - 1][0] <= room) a = valid[--k][0]
    return { text: header + body.slice(a, b), start: a, end: b }
  }

  function locatedLabel(choice, start, end, text) {
    const { label, body, isTable, quoted, page } = choice
    if (!body.slice(0, start).trim() && !body.slice(end).trim()) return label
    if (isTable && !quoted) {
      const rows = text.split('\n').slice(1)
      const row = (line) => line?.match(/^[A-Z]{1,3}([1-9]\d{0,6}) /)?.[1]
      const first = row(rows[0]),
        last = row(rows.at(-1))
      if (first && last)
        return label + ' · 第 ' + first + (first === last ? '' : '–' + last) + ' 行 · 附表头节选'
    }
    const base = label.match(/^第 (\d+)(?:–\d+)? 行/)
    const count = (s) => s.match(/\n/g)?.length || 0
    const line = 1 + count(body.slice(0, start))
    const n = line + (base ? Number(base[1]) - 1 : 0) - (label.includes('附首行表头') ? 1 : 0)
    const last = n + count(body.slice(start, end).trimEnd())
    const location = '第 ' + n + (last === n ? '' : '–' + last) + ' 行'
    const lineStart = body.lastIndexOf('\n', Math.max(0, start - 1)) + 1
    const shift = Number(label.match(/原文字符 (\d+)/)?.[1] || 1) - 1
    const detail = isTable
      ? ' · 附表头节选'
      : n === last &&
          end - start < body.length &&
          (lineStart < start || (body[end] && body[end] !== '\n') || shift)
        ? ' · ' + (shift ? '原文' : '页内') + '字符 ' + (start + shift + 1) + '–' + (end + shift) + ' · 节选'
        : ' · 节选'
    return (base ? '片段 ' + page + ' · ' : label + ' · ') + location + detail
  }

  // Only text is retrieved. Page images require a separate explicit call.
  function select(sources, query = '', budget = 2400) {
    const limit = Math.max(0, Math.min(60000, Math.floor(Number(budget)) || 0))
    if (!limit || !Array.isArray(sources)) return []
    const q = normalized(query).slice(0, 3200)
    const { refs, files, missing } = scope(sources, query)
    if (missing.length) return []
    const terms = keywords(q),
      candidates = []
    const width = Math.min(900, Math.max(220, Math.floor(limit / 3)))
    const step = width - Math.min(90, Math.floor(width / 5))
    for (const src of files) {
      for (const p of src.pages) {
        if (refs.size && !refs.has(p.number)) continue
        const isTable = src.kind === 'xlsx' || /\.(xlsx|csv|tsv)$/i.test(src.name)
        const body = isTable ? String(p.text || '').replace(/^\n+|\n+$/g, '') : String(p.text || '')
        if (!body.trim()) continue
        const label = String(p.label || '第 ' + p.number + ' 页')
        const nameMatch = normalized(label + ' ' + src.name)
        const extra = terms.reduce((acc, [word, w]) => acc + (nameMatch.includes(word) ? 0.15 * w : 0), 0)
        for (let pos = 0; pos < body.length; pos += step) {
          const chunk = body.slice(pos, pos + width),
            low = normalized(chunk),
            flat = low.replace(/[\s^]/g, '')
          let score = extra,
            best = 0,
            at = 0
          for (const [word, w] of terms) {
            const inFormula = w === 5
            const where = (inFormula ? flat : low).indexOf(word)
            if (where < 0) continue
            score += w
            if (w > best) {
              best = w
              at = where
              if (inFormula) {
                for (let i = 0; i < at && at < low.length; i++) if (/[\s^]/.test(low[i])) at++
              }
            }
          }
          candidates.push({
            sourceId: src.id,
            page: p.number,
            label,
            pos,
            body,
            score,
            at: pos + at,
            idx: candidates.length,
            isTable,
            quoted: !(/\.xlsx$/i.test(src.name) || src.kind === 'xlsx'),
          })
          if (pos + width >= body.length) break
        }
      }
    }
    if (!candidates.length) return []
    const result = [],
      usedPages = new Set(),
      usedSource = new Set(),
      ranges = new Map()
    const tie = (a, b) => b.score - a.score || a.idx - b.idx
    const sorted = candidates.slice().sort(tie)
    const broad =
      !refs.size &&
      (/全书|整[份篇本]|全部|概括|通读|大纲|总体|总览|各章|所有|每章|全篇|总结全文/.test(q) ||
        !sorted[0].score)
    const oneTable =
      candidates[0].isTable &&
      candidates.every((x) => x.sourceId === candidates[0].sourceId && x.page === candidates[0].page)
    const count = oneTable
      ? 1
      : Math.min(
          candidates.length,
          Math.max(
            1,
            Math.min(
              16,
              Math.max(
                Math.ceil(limit / 600),
                Math.min(Math.floor(limit / 90), refs.size || files.length),
                broad && limit >= 300 ? 3 : 1,
              ),
            ),
          ),
        )
    const disjoint = (x, key) => !(ranges.get(key) || []).some(([a, b]) => x.at >= a && x.at < b)
    let left = limit
    for (let i = 0; i < count && left > 0; i++) {
      let choice = null,
        rank = -Infinity
      const anchor = Math.round(((candidates.length - 1) * i) / Math.max(1, count - 1))
      for (const x of sorted) {
        const key = x.sourceId + ':' + x.page
        if (!disjoint(x, key)) continue
        const spread = broad ? (10 * Math.abs(x.idx - anchor)) / Math.max(1, candidates.length / count) : 0
        const r =
          (broad ? Math.min(x.score, 1) : x.score) -
          spread +
          (!usedSource.has(x.sourceId) ? (broad ? 2 : 0.8) : 0) +
          (!usedPages.has(key) ? (refs.size ? 200 : 0.6) : 0)
        if (r > rank) {
          choice = x
          rank = r
        }
      }
      if (!choice) break
      const { sourceId, page, body } = choice,
        key = sourceId + ':' + page
      const at =
        broad && i === count - 1 && count > 1 && choice.idx === candidates.length - 1
          ? body.length - 1
          : Math.min(body.length - 1, choice.at)
      const available = ranges.get(key) || []
      let lo = 0,
        hi = body.length
      for (const [a, b] of available) {
        if (b <= at) lo = Math.max(lo, b)
        if (a > at) hi = Math.min(hi, a)
      }
      const take = Math.max(1, Math.floor(left / (count - i)))
      const { text, start, end } = choice.isTable
        ? tableExcerpt(body, at, lo, hi, take, choice.quoted)
        : excerpt(body.slice(lo, hi), at - lo, take)
      const offset = choice.isTable ? 0 : lo
      available.push([offset + start, offset + end], [choice.at, choice.at + 1])
      ranges.set(key, available)
      if (!text) continue
      usedPages.add(key)
      usedSource.add(sourceId)
      left -= text.length
      const raw = body.slice(offset + start, offset + end)
      const leading = choice.isTable ? 0 : raw.length - raw.trimStart().length
      const a = offset + start + leading
      const label = locatedLabel(choice, a, choice.isTable ? offset + end : a + text.length, text)
      result.push({ id: 'S' + (result.length + 1), sourceId, page, label, text })
    }
    return result
  }

  async function withPDF(file, fn) {
    let api
    try {
      api = await import(new URL('pdf.min.mjs', assetBase).href)
      api.GlobalWorkerOptions.workerSrc = new URL('pdf.worker.min.mjs', assetBase).href
    } catch {
      fail('PDF 解析组件载入失败。请检查连接后刷新页面，再打开文件。')
    }
    const job = api.getDocument({
      data: new Uint8Array(await file.arrayBuffer()),
      cMapUrl: new URL('cmaps/', assetBase).href,
      cMapPacked: true,
      standardFontDataUrl: new URL('standard_fonts/', assetBase).href,
      wasmUrl: new URL('wasm/', assetBase).href,
      useWasm: false,
      isEvalSupported: false,
      enableXfa: false,
      stopAtErrors: true,
      maxImageSize: 48000000,
      verbosity: api.VerbosityLevel.ERRORS,
    })
    try {
      const doc = await job.promise
      if (doc.numPages > maxPages) fail('PDF 超过 800 页，请拆分资料后再导入。')
      return await fn(doc, api)
    } catch (e) {
      if (e?.name === 'PasswordException') fail('PDF 有密码保护。请使用已获授权的无密码版本。')
      if (/[\u4e00-\u9fff]/.test(e?.message || '')) throw e
      fail('PDF 解析失败。请检查文件是否损坏或使用不支持的编码。')
    } finally {
      await job.destroy().catch(() => {})
    }
  }
  async function pdfText(page) {
    const stream = page.streamTextContent({ includeMarkedContent: false })
    const reader = stream.getReader()
    let out = '',
      last = null,
      n = 0
    try {
      while (true) {
        const { done, value } = await reader.read()
        if (done) return out.trim()
        for (const item of value.items) {
          if (typeof item.str !== 'string') continue
          if (++n > 250000 || out.length + item.str.length > maxPage)
            fail('第 ' + page.pageNumber + ' 页内容过多，请分段另存后导入。')
          const x = item.transform[4],
            y = item.transform[5],
            h = Math.max(1, item.height)
          if (last && !out.endsWith('\n')) {
            const gap = x - last.end
            if (Math.abs(y - last.y) > 0.75 * Math.max(last.h, h)) out += '\n'
            else if (gap > 1.6 * h) out += '\t'
            else if (gap > 0.2 * h && !/\s$/.test(out) && !/^\s/.test(item.str)) out += ' '
          }
          out += item.str
          if (item.hasEOL && !out.endsWith('\n')) out += '\n'
          last = { end: x + item.width, y, h }
        }
      }
    } finally {
      await reader.cancel().catch(() => {})
    }
  }
  async function readPDF(file, { add, warn, progress }) {
    return withPDF(file, async (doc) => {
      const empty = [],
        damaged = []
      for (let i = 1; i <= doc.numPages; i++) {
        const label = '第 ' + i + ' 页'
        let text = '',
          page
        try {
          page = await doc.getPage(i)
          text = await pdfText(page)
        } catch (e) {
          if (e.message?.includes('内容过多')) throw e
          damaged.push(i)
        } finally {
          page?.cleanup()
        }
        if (!text) empty.push(i)
        add(label, text, true)
        progress(i, doc.numPages, label)
        if (i % 8 === 0) await tick()
      }
      if (damaged.length) warn('部分页面文字提取失败，页码为 ' + damaged.slice(0, 12).join('、') + '。')
      if (empty.length) warn(`${empty.length} 页未读到文字，可能是扫描件或空白页。可选中相应页面查看原图。`)
      warn('PDF 文字层的分栏、表格、上下标和公式可能错位。关键计算请选中原页核对。')
    })
  }

  // OOXML uses ZIP. Only requested XML and eligible images are inflated. No archive
  // entries are written to disk. Check actual decompressed bytes as they arrive.
  const crcTable = Uint32Array.from({ length: 256 }, (_, n) => {
    for (let i = 0; i < 8; i++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1
    return n
  })
  function crc32(bytes) {
    let c = -1
    for (const b of bytes) c = crcTable[(b ^ c) & 255] ^ (c >>> 8)
    return (c ^ -1) >>> 0
  }
  async function officePackage(file) {
    const data = new Uint8Array(await file.arrayBuffer()),
      dv = new DataView(data.buffer)
    const u16 = (i) => dv.getUint16(i, true),
      u32 = (i) => dv.getUint32(i, true)
    const decoder = new TextDecoder('utf-8', { fatal: true })
    const bad = () => fail('Office 压缩结构无效或损坏，请另存为标准 OOXML 文档。')
    const unsafe = () => fail('Office 文件超过安全解压限制，请拆分后导入。')
    let eocd = data.length - 22
    while (eocd >= Math.max(0, data.length - 65557)) {
      if (u32(eocd) === 0x06054b50 && eocd + 22 + u16(eocd + 20) === data.length) break
      eocd--
    }
    if (eocd < Math.max(0, data.length - 65557) || u16(eocd + 4) || u16(eocd + 6)) bad()
    let index = u32(eocd + 16),
      entries = u16(eocd + 10),
      total = 0,
      extracted = 0
    const stop = index + u32(eocd + 12),
      files = new Map()
    if (entries > 5000) unsafe()
    if (stop > eocd || u16(eocd + 8) !== entries) bad()
    const dataEnd = index
    for (let j = 0; j < entries; j++) {
      if (index + 46 > stop || u32(index) !== 0x02014b50) bad()
      const flags = u16(index + 8),
        method = u16(index + 10),
        crc = u32(index + 16)
      const packed = u32(index + 20),
        size = u32(index + 24),
        length = u16(index + 28),
        offset = u32(index + 42)
      const next = index + 46 + length + u16(index + 30) + u16(index + 32)
      if (next > stop || !length || length > 1024 || offset + 30 > dataEnd) bad()
      if (flags & 1) fail('不支持加密的 Office 文件。')
      let name
      try {
        name = decoder.decode(data.subarray(index + 46, index + 46 + length))
      } catch {
        bad()
      }
      if (
        name.startsWith('/') ||
        /[\\:\0]/.test(name) ||
        name.split('/').some((t) => t === '..' || t === '.') ||
        files.has(name)
      )
        bad()
      if (/(?:^|\/)vbaProject\.bin$/i.test(name)) fail('该文件包含宏。请另存为无宏版本。')
      if ((total += size) > 160 * MB || size > 64 * MB || size > Math.max(MB, packed * 350)) unsafe()
      files.set(name, { offset, crc, method, size, packed })
      index = next
    }
    if (index !== stop) bad()
    async function binary(name) {
      const entry = files.get(name)
      if (!entry) fail('缺失 Office 文档组件，请检查文件格式。')
      const { offset, crc, method, size, packed } = entry
      const start = offset + 30 + u16(offset + 26) + u16(offset + 28)
      if (size > 10 * MB || (extracted += size) > 36 * MB) unsafe()
      if (
        u32(offset) !== 0x04034b50 ||
        start + packed > dataEnd ||
        u16(offset + 8) !== method ||
        u16(offset + 6) & 1
      )
        bad()
      if (decoder.decode(data.subarray(offset + 30, offset + 30 + u16(offset + 26))) !== name) bad()
      let bytes = data.subarray(start, start + packed)
      if (method === 8) {
        const output = new Uint8Array(size)
        let writer = 0
        try {
          const input = new Blob([bytes])
            .stream()
            .pipeThrough(new DecompressionStream('deflate-raw'))
            .getReader()
          try {
            while (true) {
              const { done, value } = await input.read()
              if (done) break
              if (writer + value.length > size) unsafe()
              output.set(value, writer)
              writer += value.length
            }
          } finally {
            await input.cancel().catch(() => {})
          }
        } catch (e) {
          if (e.message?.includes('安全解压')) throw e
          fail('Office 解压失败。请检查文件，或使用新版浏览器打开。')
        }
        bytes = output.subarray(0, writer)
      } else if (method !== 0) fail('文档使用了不支持的压缩方法。')
      if (bytes.length !== size || crc32(bytes) !== crc) bad()
      return bytes
    }
    async function xml(name) {
      const bytes = await binary(name)
      let text
      try {
        text =
          bytes[0] === 255 && bytes[1] === 254
            ? new TextDecoder('utf-16le', { fatal: true }).decode(bytes)
            : bytes[0] === 254 && bytes[1] === 255
              ? new TextDecoder('utf-16be', { fatal: true }).decode(bytes)
              : decoder.decode(bytes)
      } catch {
        fail('文档内部 XML 编码不可读。')
      }
      if (/<!DOCTYPE|<!ENTITY|<\?xml-stylesheet|[\x00]/i.test(text))
        fail('已拒绝含外部声明或无效字符的 XML。')
      let nodes = 0
      for (let at = text.indexOf('<'); at >= 0; at = text.indexOf('<', at + 1)) if (++nodes > 420000) unsafe()
      const tree = new DOMParser().parseFromString(text, 'application/xml')
      if (tree.getElementsByTagNameNS('*', 'parsererror').length) fail('Office 文件中的 XML 无效。')
      return tree
    }
    return { names: [...files.keys()], has: (name) => files.has(name), xml, binary }
  }
  const nodes = (root, tag) => (root ? Array.from(root.getElementsByTagNameNS('*', tag)) : [])
  const first = (root, tag) => root?.getElementsByTagNameNS('*', tag)[0]
  const child = (root, tag) => root && Array.from(root.children).find((el) => el.localName === tag)
  const attr = (el, key) => el && Array.from(el.attributes).find((a) => a.localName === key)?.value
  function relTarget(from, target) {
    if (!target || /[\\:#?]/.test(target)) return null
    const parts = target.startsWith('/') ? [] : from.split('/').slice(0, -1)
    for (const item of target.split('/')) {
      if (!item || item === '.') continue
      if (item === '..') {
        if (!parts.length) return null
        parts.pop()
      } else parts.push(item)
    }
    return parts.join('/')
  }
  async function relationships(zip, path) {
    const file = path.replace(/([^/]+)$/, '_rels/$1.rels')
    if (!zip.has(file)) return new Map()
    const rels = new Map()
    for (const el of nodes(await zip.xml(file), 'Relationship')) {
      if (attr(el, 'TargetMode') === 'External') continue
      const target = relTarget(path, attr(el, 'Target'))
      if (target && zip.has(target)) rels.set(attr(el, 'Id'), target)
    }
    return rels
  }

  // Never walk the media folder as a gallery. It can contain deleted or
  // cropped originals, slide masters, notes and other non-visible material.
  function visiblePictures(shapes, rels, warn, bounds) {
    const map = new Map()
    const skip = () => warn('部分嵌图经过裁剪、隐藏、特殊排版或格式不支持，未附原图。可用导出的 PDF 核对。')
    for (const pic of nodes(shapes, 'pic')) {
      const fill = child(pic, 'blipFill')
      const blip = child(fill, 'blip')
      const media = rels.get(attr(blip, 'embed'))
      if (!media || !/^(?:word|ppt)\/media\/[^/]+\.(?:png|jpe?g|webp)$/i.test(media)) {
        skip()
        continue
      }
      const prop = child(pic, 'spPr')
      const transform = child(prop, 'xfrm')
      const rect = child(fill, 'srcRect')
      const hidden = attr(first(pic, 'cNvPr'), 'hidden')
      const geom = attr(child(prop, 'prstGeom'), 'prst')
      const more = Array.from(blip.children).some((node) => node.localName !== 'extLst')
      let safe =
        !more &&
        !['true', '1'].includes(hidden) &&
        (!geom || geom === 'rect') &&
        !child(prop, 'custGeom') &&
        !child(fill, 'tile') &&
        !(rect && ['l', 't', 'r', 'b'].some((side) => Number(attr(rect, side) || 0) !== 0)) &&
        !['rot', 'flipH', 'flipV'].some((k) => !['', '0', 'false'].includes(attr(transform, k) || ''))
      for (
        let parent = pic.parentElement;
        safe && parent && parent !== shapes;
        parent = parent.parentElement
      ) {
        if (
          ['del', 'moveFrom', 'Fallback', 'grpSp', 'object', 'AlternateContent'].includes(parent.localName) ||
          (parent.localName === 'r' && (first(parent, 'vanish') || first(parent, 'webHidden'))) ||
          ['true', '1'].includes(attr(child(parent, 'docPr'), 'hidden'))
        )
          safe = false
      }
      if (bounds) {
        const off = child(transform, 'off'),
          ext = child(transform, 'ext')
        const x = Number(attr(off, 'x')),
          y = Number(attr(off, 'y'))
        const w = Number(attr(ext, 'cx')),
          h = Number(attr(ext, 'cy'))
        safe =
          safe &&
          pic.parentElement === shapes &&
          x >= 0 &&
          y >= 0 &&
          w > 0 &&
          h > 0 &&
          x + w <= bounds.width &&
          y + h <= bounds.height
      }
      if (safe) map.set(pic, media)
      else skip()
    }
    return map
  }

  // Convert Office Math into explicit grouping rather than flattening 1/2 to 12.
  function officeText(el, depth = 0, picture) {
    if (!el) return ''
    if (depth > 80) fail('Office 文档嵌套过深。')
    const key = el.localName
    const text = (x) => officeText(x, depth + 1, picture)
    const field = (name) => text(child(el, name))
    const inside = (sep = '') => Array.from(el.children, text).join(sep)
    switch (key) {
      case 't':
        return el.textContent
      case 'tab':
        return '\t'
      case 'br':
        return attr(el, 'type') === 'page' ? '\f' : '\n'
      case 'lastRenderedPageBreak':
        return '\f'
      case 'cr':
        return '\n'
      case 'del':
      case 'instrText':
      case 'delText':
      case 'moveFrom':
      case 'fallback':
      case 'Fallback':
        return ''
      case 'pic':
        return picture?.(el) || ''
      case 'acc': {
        const mark = attr(first(el, 'chr'), 'val') || '\u0302'
        const accent = {
          '\u20d7': 'vec',
          '\u0302': 'hat',
          '\u0307': 'dot',
          '\u0308': 'ddot',
          '\u0303': 'tilde',
        }[mark]
        return (accent || 'accent[' + mark + ']') + '(' + field('e') + ')'
      }
      case 'bar':
        return (attr(first(el, 'pos'), 'val') === 'bot' ? 'underline(' : 'overline(') + field('e') + ')'
      case 'func':
        return field('fName') + '(' + field('e') + ')'
      case 'sPre':
        return '_(' + field('sub') + ')^(' + field('sup') + ')' + field('e')
      case 'eqArr':
        return Array.from(el.children)
          .filter((t) => t.localName === 'e')
          .map(text)
          .join('\n')
      case 'f':
        return '(' + field('num') + ')/(' + field('den') + ')'
      case 'sSup':
        return field('e') + '^(' + field('sup') + ')'
      case 'sSub':
        return field('e') + '_(' + field('sub') + ')'
      case 'sSubSup':
        return field('e') + '_(' + field('sub') + ')^(' + field('sup') + ')'
      case 'rad': {
        const degree = field('deg')
        return (degree ? 'root(' + degree + ', ' : 'sqrt(') + field('e') + ')'
      }
      case 'limLow':
        return field('e') + '_(' + field('lim') + ')'
      case 'limUpp':
        return field('e') + '^(' + field('lim') + ')'
      case 'nary':
        return (
          (attr(first(el, 'chr'), 'val') || '∫') +
          '_(' +
          field('sub') +
          ')^(' +
          field('sup') +
          ') ' +
          field('e')
        )
      case 'd': {
        const group = Array.from(el.children)
          .filter((e) => e.localName === 'e')
          .map(text)
        return (
          (attr(first(el, 'begChr'), 'val') ?? '(') +
          group.join(attr(first(el, 'sepChr'), 'val') ?? '|') +
          (attr(first(el, 'endChr'), 'val') ?? ')')
        )
      }
      case 'm':
        return (
          '[' +
          Array.from(el.children)
            .filter((e) => e.localName === 'mr')
            .map(text)
            .join(' ; ') +
          ']'
        )
      case 'mr':
        return inside(', ')
      case 'r': {
        const val = inside()
        const vertical = attr(first(el, 'vertAlign'), 'val')
        return vertical === 'superscript'
          ? '^(' + val + ')'
          : vertical === 'subscript'
            ? '_(' + val + ')'
            : val
      }
      case 'tbl':
        return (
          '\n' +
          Array.from(el.children)
            .filter((e) => e.localName === 'tr')
            .map(text)
            .join('\n') +
          '\n'
        )
      case 'tr':
        return Array.from(el.children)
          .filter((e) => e.localName === 'tc')
          .map((e) => text(e).trim().replace(/\n+/g, ' / '))
          .join('\t')
      case 'p':
        return inside() + '\n'
      default:
        return /Pr$/.test(key) ? '' : inside()
    }
  }

  async function readOffice(file, kind, { add, warn, progress }, opened) {
    const zip = opened || (await officePackage(file))
    const paths = zip.names
    if (kind === 'xlsx' && paths.some((path) => /\/media\/[^/]+$/.test(path)))
      warn('内嵌图片未转写。若图形或扫描文字影响理解，请另存为 PDF 或选择原图。')
    if (kind === 'docx') {
      const doc = await zip.xml('word/document.xml')
      const body = first(doc, 'body')
      if (!body) fail('DOCX 未找到正文。')
      const rels = await relationships(zip, 'word/document.xml')
      const media = visiblePictures(body, rels, warn)
      const names = []
      // Internal markers are impossible in source XML. Remove them before
      // splitting, so existing Word citations keep their text offsets.
      const raw = officeText(body, 0, (el) => {
        if (!media.has(el)) return ''
        names.push(media.get(el))
        return '\x01' + (names.length - 1) + '\x02'
      })
      if (!raw.trim()) fail('DOCX 中没有可提取的正文或可用嵌图，请另存为 PDF。')
      let sectionNumber = 1
      const breaks = raw.split(/\f+/)
      for (const original of breaks) {
        const positions = []
        let removed = 0
        const section = original.replace(/\x01(\d+)\x02/g, (match, id, offset) => {
          positions.push({ at: offset - removed, name: names[Number(id)] })
          removed += match.length
          return ''
        })
        let at = 0,
          index = 0
        while (at < section.length || index < positions.length) {
          let end = Math.min(section.length, at + 20000)
          if (end < section.length) {
            const boundary = section.lastIndexOf('\n', end)
            if (boundary > at + 12000) end = boundary + 1
            end = leftSafe(section, end)
          }
          const part = section.slice(at, end).trim()
          const figures = []
          while (index < positions.length && (positions[index].at < end || end === section.length))
            figures.push(positions[index++].name)
          if (part || figures.length) {
            const label = '正文片段 ' + sectionNumber++
            add(label, part, false, figures)
          }
          at = end
        }
      }
      warn('DOCX 按正文顺序分段，片段号不等于排版页码。表格按行读取，复杂公式请对照原文。')
      return
    }
    const slide = kind === 'pptx'
    const main = slide ? 'ppt/presentation.xml' : 'xl/workbook.xml'
    const list = await zip.xml(main),
      rel = await relationships(zip, main)
    const size = slide && first(list, 'sldSz')
    const bounds = slide && { width: Number(attr(size, 'cx')), height: Number(attr(size, 'cy')) }
    const ordered = nodes(list, slide ? 'sldId' : 'sheet').map((el) => {
      const id = Array.from(el.attributes).find((a) => a.localName === 'id' && a.namespaceURI)?.value
      return {
        name: attr(el, 'name'),
        path: rel.get(id),
        hidden: ['hidden', 'veryHidden'].includes(attr(el, 'state')),
      }
    })
    const expected = slide ? /^ppt\/slides\/slide\d+\.xml$/ : /^xl\/worksheets\/sheet\d+\.xml$/
    if (!ordered.length || ordered.some((item) => !item.path)) {
      warn('未能还原原始顺序，按文档内编号读取。')
      ordered.splice(
        0,
        ordered.length,
        ...paths
          .filter((k) => expected.test(k))
          .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
          .map((path) => ({ path })),
      )
    }
    if (ordered.length > maxPages) fail('文档页数过多，请拆分导入。')
    let shared = []
    if (!slide && zip.has('xl/sharedStrings.xml')) {
      shared = nodes(await zip.xml('xl/sharedStrings.xml'), 'si').map((el) => officeText(el))
    }
    if (slide) warn('PPTX 按幻灯片内部对象顺序读取，复杂布局和图形请对照原页。')
    else
      warn(
        'XLSX 显示原始单元格值与文件中已有公式。日期、百分比等可能以数字存储。公式不会运行，缓存结果可能过期。',
      )
    for (let index = 0; index < ordered.length; index++) {
      const { path, name, hidden } = ordered[index]
      const tree = await zip.xml(path)
      let text = '',
        figures = [],
        label
      if (slide) {
        label = `第 ${index + 1} 张幻灯片`
        if (['0', 'false'].includes(attr(tree.documentElement, 'show'))) {
          label += '（隐藏）'
          warn('文档中有隐藏幻灯片，已标注。请在提问前核对引用。')
        }
        const shapes = first(tree, 'spTree')
        text = officeText(shapes).trim()
        const rels = await relationships(zip, path)
        if (!['0', 'false'].includes(attr(tree.documentElement, 'show')))
          figures = [...visiblePictures(shapes, rels, warn, bounds).values()]
        const notesPath = [...rels.values()].find((path) =>
          /^ppt\/notesSlides\/notesSlide\d+\.xml$/.test(path),
        )
        if (notesPath) {
          const notes = await zip.xml(notesPath)
          const transcribed = nodes(notes, 'sp')
            .filter((sp) => {
              const type = attr(first(sp, 'ph'), 'type')
              return !type || type === 'body'
            })
            .map((sp) => officeText(sp).trim())
            .filter(Boolean)
          if (transcribed.length) {
            text += '\n演讲者备注\n' + transcribed.join('\n')
            warn('已提取演讲者备注，提问前请核对引用片段。')
          }
        }
        if (!text && !figures.length) warn('部分幻灯片未读到文字或可用嵌图，请对照 PDF 原页。')
      } else {
        label = '工作表 ' + (name || index + 1) + (hidden ? '（隐藏）' : '')
        if (hidden) warn('文档中有隐藏工作表，已标注。请在提问前核对引用。')
        const sheetData = first(tree, 'sheetData')
        if (!sheetData) warn('部分工作表没有可读取的单元格。')
        for (const row of nodes(sheetData, 'row')) {
          const rowId = attr(row, 'r')
          let line = ''
          for (const cell of row.children) {
            if (cell.localName !== 'c') continue
            const addr = attr(cell, 'r') || '行' + (rowId || '?')
            const type = attr(cell, 't'),
              f = child(cell, 'f')
            const raw = child(cell, 'v')?.textContent ?? ''
            let value = raw
            if (type === 's') {
              if (!/^\d+$/.test(raw) || shared[+raw] === undefined) fail('XLSX 的共享文本索引不正确。')
              value = shared[+raw]
            } else if (type === 'inlineStr') value = officeText(child(cell, 'is'))
            else if (type === 'b') value = raw === '1' ? 'TRUE' : 'FALSE'
            if (f) {
              let expr = f.textContent
              if (!expr && attr(f, 't') === 'shared') expr = '共享公式 #' + attr(f, 'si')
              value = '=' + expr + (value ? ' [缓存 ' + value + ']' : '')
            }
            if (value) {
              if (value.length + line.length + text.length > maxPage)
                fail(label + ' 超过 24 万字，请先筛选相关行列。')
              line += (line ? '\t' : '') + addr + ' ' + value.replace(/\n+/g, ' / ').replace(/\t/g, ' ')
            }
          }
          if (line) text += line + '\n'
        }
      }
      add(label, text.trim(), false, figures)
      progress(index + 1, ordered.length, label)
      if (index % 6 === 5) await tick()
    }
  }

  globalThis.Materials = Object.freeze({ read, pageImage, pageImages, imageBand, select, scope, calendar })
})()
