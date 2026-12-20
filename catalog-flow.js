// Versioned, local checkpoints hold validated findings only. The source snapshot
// remains page-addressable and no raster survives past its request.
;((root) => {
  'use strict'
  const list = (value) => (Array.isArray(value) ? value : [])
  const distinct = (a) => [...new Set(a)]
  const stamp = (value) =>
    String(value || '')
      .normalize('NFKC')
      .trim()
      .replace(/[\s:：、，,·]/g, '')
      .toLowerCase()
  const conditionStamp = (value) =>
    String(value || '')
      .trim()
      .replace(/[\s。；;,，]/g, '')
  const conditionHead = (value) =>
    String(value || '')
      .split(/[。；;，,]/, 1)[0]
      .trim()
      .replace(/^(?:本式|本公式|该式|公式)?(?:适用于|仅适用于|当|要求|在|对于)/, '')
      .replace(/(?:条件|情形|情况|成立|下|时|中)+$/, '')
      .replace(/\s/g, '')
  const unspecified = (value) =>
    /(?:未|没有|未曾|无)(?:再|给出|另列|另行|另外|注明|说明|明确|列出|标明|指明|提及|其他|更多|额外|具体|适用|附加|的){0,8}条件/.test(
      value,
    )
  const unknown = (s) => !s || unspecified(s.split(/[。；;，,]/, 1)[0])
  // For a single occurrence per reading, the same chapter, source page and
  // exact formula are already established. Use a related name as one more
  // check, preserving numeric domains and explicit differences in assumptions.
  function repeatedReading(a, b, left, right) {
    if (!left || !right) return false
    if (left !== right) {
      const brief = left.length <= right.length ? left : right,
        long = brief === left ? right : left
      if (brief.length < 3) return false
      const pairs = new Set(Array.from(brief.slice(1), (_, i) => brief.slice(i, i + 2)))
      const overlap = [...pairs].filter((pair) => long.includes(pair))
      if (overlap.length < Math.max(2, Math.ceil(pairs.size * 0.6))) return false
    }
    const compact = (s) => s.replace(/[\s$_{}]/g, '')
    const rest = (f) => compact(f.conditions).replaceAll(compact(f.latex), '')
    const x = rest(a),
      y = rest(b)
    if (
      /[<>≤≥≠∈]|\\(?:le|ge|ne|in)\b|非均匀|非线性|非稳态|不适用|除外|相反|反向|负向|反相|小于|大于|等于|低于|高于|无限大|不等于|不成立/.test(
        x + y,
      )
    )
      return false
    const terms = (s) => s.match(/[a-zA-Zα-ωΑ-Ω0-9()[\]]{1,30}=[^\u3400-\u9fff，,；;。]{1,80}/g) || []
    const A = terms(x),
      B = terms(y)
    // Extra information may extend, but not contradict, known assignments.
    if (A.length || B.length) {
      if (!A.length || !B.length) return false
      if (!A.every((term) => B.includes(term)) && !B.every((term) => A.includes(term))) return false
    }
    return true
  }
  function sameFormula(a, b, repeated = false) {
    const samePage = b.refs.some((id) => a.refs.includes(id))
    const name = (s) => stamp(s).replace(/(?:关系式|表达式|公式|关系|定义式|定律)$/, '')
    const left = name(a.name),
      right = name(b.name)
    const sameName = !left || !right || left === right || (a.meaning && a.meaning === b.meaning)
    if (!sameName && !samePage) return false
    if (!a.conditions || !b.conditions || conditionStamp(a.conditions) === conditionStamp(b.conditions))
      return !!(sameName || (a.conditions && b.conditions))
    if (!samePage) return false
    if (repeated && repeatedReading(a, b, left, right)) return true
    const x = conditionHead(a.conditions),
      y = conditionHead(b.conditions)
    if (!x || !y) return false
    // Equivalent restatements of one source often expand a short condition
    // into a definition. Distinct constraints, signs or units remain separate.
    const relation = /[<>=≤≥≠]|\\(?:le|ge|ne)/
    if (relation.test(a.conditions) && relation.test(b.conditions)) return false
    // Where the first reading said no condition was given, a second reading
    // can legitimately spell it out. Both still point at the same printed line.
    if (unknown(a.conditions) || unknown(b.conditions)) return true
    if (x === y) return true
    if (!sameName || Math.min(x.length, y.length) < 3) return false
    return x.startsWith(y) || y.startsWith(x)
  }
  const formulaStamp = (value) =>
    String(value || '')
      .trim()
      .replace(/\\(?:left|right|displaystyle|textstyle)\b/g, '')
      .replace(/\\[,;!]/g, '')
      .replace(/([_^])\{\s*([a-zA-Z0-9])\s*\}/g, '$1$2')
      .replace(/\\[a-zA-Z]+(?=\s+[a-zA-Z])/g, '$&\u0001')
      .replace(/\s+/g, '')
  const richer = (a, b) => ((a || '').length >= (b || '').length ? a : b)
  const combine = (a, b, max) => {
    if (!a || b.includes(a)) return b
    if (!b || a.includes(b)) return a
    if (a.length + b.length + 1 > max) return a
    return a + '\n' + b
  }
  const capacity = () => {
    throw Error(
      '课程资料超过当前上限（50 门课、每课 1000 章或 6000 条公式），请按学科分批整理。已保留原目录。',
    )
  }
  function number(value) {
    if (/^\d+$/.test(value)) return +value
    const chars = '零一二三四五六七八九'
    let sum = 0,
      digit = 0
    for (const c of value) {
      if (c === '十' || c === '百') {
        sum += (digit || 1) * (c === '十' ? 10 : 100)
        digit = 0
      } else {
        digit = chars.indexOf(c)
        if (digit < 0) return value
      }
    }
    return sum + digit
  }
  const chapterStamp = (value) =>
    stamp(value).replace(/^第([0-9零一二三四五六七八九十百]+)(章|讲|节)/, (_, n, s) => '第' + number(n) + s)

  // Index by discipline before chapter or expression. A page may legitimately
  // support more than one chapter, but a formula cannot cross courses.
  function builder() {
    const rows = [],
      index = new Map()
    const warnings = new Set()
    function insert(courses, revisiting = false) {
      for (const course of courses) {
        const key = stamp(course.name)
        if (!key) continue
        let item = index.get(key)
        if (!item) {
          if (rows.length >= 50) capacity()
          const row = { ...course, chapters: [], formulas: [] }
          item = { row, chapters: new Map(), formulas: new Map() }
          rows.push(row)
          index.set(key, item)
        }
        const c = item.row
        c.aim = richer(c.aim, course.aim)
        c.description = combine(c.description, course.description, 5000)
        for (const ch of course.chapters) {
          const id = chapterStamp(ch.title)
          const chapter = item.chapters.get(id)
          if (!chapter) {
            if (c.chapters.length >= 1000) capacity()
            const fresh = { ...ch, refs: [...ch.refs], topics: [...ch.topics] }
            item.chapters.set(id, fresh)
            c.chapters.push(fresh)
          } else {
            chapter.refs = distinct([...chapter.refs, ...ch.refs])
            chapter.summary = combine(chapter.summary, ch.summary, 5000)
            chapter.goal = combine(chapter.goal, ch.goal, 2000)
            const topics = distinct([...chapter.topics, ...ch.topics])
            if (topics.length > 64)
              warnings.add(c.name + ' · ' + chapter.title + ' 的知识点超过 64 项，其余仍可在原文查看。')
            chapter.topics = topics.slice(0, 64)
          }
        }
        const frequencies = new Map()
        if (revisiting)
          for (const f of course.formulas) {
            const key = chapterStamp(f.chapter) + '\0' + formulaStamp(f.latex)
            frequencies.set(key, (frequencies.get(key) || 0) + 1)
          }
        for (const f of course.formulas) {
          if (!f.latex) continue
          const ch = item.chapters.get(chapterStamp(f.chapter))
          const chapter = ch?.title || ''
          const id = chapter + '\u0000' + formulaStamp(f.latex)
          const candidates = item.formulas.get(id) || []
          // Keep physically distinct cases separate when their conditions differ.
          const once =
            revisiting &&
            candidates.length === 1 &&
            frequencies.get(chapterStamp(f.chapter) + '\0' + formulaStamp(f.latex)) === 1
          const old = candidates.find((entry) => sameFormula(entry, f, once))
          if (old) {
            old.name = old.name || f.name
            old.meaning = richer(old.meaning, f.meaning)
            old.conditions =
              unknown(old.conditions) !== unknown(f.conditions)
                ? unknown(old.conditions)
                  ? f.conditions
                  : old.conditions
                : richer(old.conditions, f.conditions)
            old.refs = distinct([...old.refs, ...f.refs])
          } else {
            if (c.formulas.length >= 6000) capacity()
            const fresh = { ...f, chapter, refs: [...f.refs] }
            candidates.push(fresh)
            item.formulas.set(id, candidates)
            c.formulas.push(fresh)
          }
        }
      }
    }
    // Uploaded chapters need not have been selected in numerical order.
    function finish() {
      for (const c of rows) {
        const chapterOrder = c.chapters.map((ch) => /^第(\d+)章/.exec(chapterStamp(ch.title)))
        if (chapterOrder.length > 1 && chapterOrder.every(Boolean)) {
          const order = new Map(c.chapters.map((ch, i) => [ch, +chapterOrder[i][1]]))
          c.chapters.sort((a, b) => order.get(a) - order.get(b))
        }
        const order = new Map(c.chapters.map((ch, i) => [ch.title, i]))
        c.formulas.sort((a, b) => (order.get(a.chapter) ?? Infinity) - (order.get(b.chapter) ?? Infinity))
      }
      return rows
    }
    return { rows, insert, finish, warnings }
  }
  function merge(courses, sources) {
    const book = builder()
    for (const course of list(courses)) {
      if (list(course?.chapters).length > 1000 || list(course?.formulas).length > 6000) capacity()
      book.insert(root.Atlas.normalize([course], sources))
    }
    return book.finish()
  }

  // Count distinct relation-bearing lines, not every '=' in an aligned chain.
  // These are hints for sizing and review only, never formulas in the handbook.
  function clues(text) {
    const lines = new Set()
    for (const l of text.split('\n')) {
      if (/[=≡≈≃∝∇∬∮∑∏]|\\(?:frac|int|sum|prod|nabla|equiv|approx)\b/.test(l) && /[a-zA-Z0-9α-ωΑ-Ω]/.test(l))
        lines.add(l.replace(/\s/g, '').slice(0, 300))
      if (lines.size >= 96) break
    }
    return lines.size
  }
  function cut(text, limit) {
    if (text.length <= limit) return text.length
    const breakAt = Math.max(text.lastIndexOf('\n', limit - 1), text.lastIndexOf('。', limit - 1))
    if (breakAt >= limit * 0.55) return breakAt + 1
    return /[\ud800-\udbff]/.test(text[limit - 1]) ? limit - 1 : limit
  }
  function fragments(source, max) {
    const result = []
    let offset = 0
    do {
      const remaining = source.text.slice(offset)
      let length = cut(remaining, max)
      let part = remaining.slice(0, length)
      while (length > 1900 && clues(part) > 55) {
        length = cut(part, Math.floor(length / 2))
        part = remaining.slice(0, length)
      }
      // A split must not produce an empty text-only request.
      if (length < remaining.length && !remaining.slice(length).trim() && remaining.length <= 70000) {
        length = remaining.length
        part = remaining
      }
      const label =
        offset || length < source.text.length
          ? source.label.slice(0, 435) + ' · 第 ' + (offset + 1) + '–' + (offset + length) + ' 字'
          : source.label
      if (part.trim() || (source.image && !offset)) {
        const row = { ...source, label, text: part }
        if (offset) delete row.image
        result.push(row)
      }
      offset += length
    } while (offset < source.text.length)
    return result
  }
  function split(sources, mode = 'index') {
    const normal = mode === 'index'
    const limit = normal ? 28500 : 14000,
      maxImages = normal ? 8 : 4,
      maxPages = normal ? 32 : 16
    const result = []
    const documents = new Map()
    for (const s of sources) documents.set(s.sourceId, (documents.get(s.sourceId) || 0) + 1)
    let batch = [],
      size = 0,
      photos = 0,
      score = 0
    function flush() {
      if (batch.length) result.push(batch)
      batch = []
      size = photos = score = 0
    }
    for (const s of sources) {
      for (const p of fragments(s, limit)) {
        const density = clues(p.text)
        const previous = batch.at(-1)
        // Keep chapters from different books in separate requests. A sequence
        // of individual page photos is treated like a scan of one document.
        const nextDocument =
          previous &&
          previous.sourceId !== p.sourceId &&
          (documents.get(previous.sourceId) > 1 ||
            documents.get(p.sourceId) > 1 ||
            previous.text.trim() ||
            p.text.trim())
        const boundary = /^\s*(?:第\s*[零一二三四五六七八九十百\d\s]{1,8}章|chapter\s+\d+)\s*/im.test(
          p.text.slice(0, 380),
        )
        if (
          nextDocument ||
          batch.length >= maxPages ||
          (p.image && photos >= maxImages) ||
          size + p.text.length > limit ||
          score + density > (normal ? 62 : 36) ||
          (boundary && (size > 7500 || photos >= 4)) ||
          (batch.length && batch.at(-1).id === p.id)
        )
          flush()
        batch.push(p)
        size += p.text.length
        photos += Number(!!p.image)
        score += density
      }
    }
    flush()
    return result
  }
  function tokens(pages) {
    const weight = pages.reduce(
      (n, p) => n + p.text.length * 0.35 + Number(!!p.image) * 2200 + clues(p.text) * 285,
      0,
    )
    return Math.min(32768, Math.max(16384, Math.ceil((9500 + weight) / 1024) * 1024))
  }
  function estimate(sources) {
    const batches = split(sources)
    return {
      batches: batches.length,
      images: sources.filter((s) => s.image).length,
      chars: sources.reduce((n, p) => n + p.text.length, 0),
      maxTokens: batches.reduce((n, p) => n + tokens(p), 0),
    }
  }
  function prior(rows, tail, pages) {
    const adjacent =
      tail &&
      pages[0]?.sourceId === tail.sourceId &&
      pages[0].page >= tail.page &&
      pages[0].page <= tail.page + 1
    const names = rows.map((c) => c.name)
    return [
      names.length ? '已识别课程名（其他学科另列）\n' + names.join('、') : '',
      adjacent && tail.titles.length
        ? '上批相邻资料中的章节，仅在本页内容相符时沿用\n' + tail.titles.slice(-4).join('\n')
        : '',
    ]
      .filter(Boolean)
      .join('\n')
      .slice(0, 12000)
  }
  // A paragraph can define several independent relations on one line.
  // Track their left sides rather than accepting a raw equation count.
  // These are review clues only, never a source for generated formulas.
  function formulaGaps(text, equations) {
    const candidates = new Map()
    const lhs =
      /(?<![a-zA-Z0-9_\\])((?:[A-Za-zα-ωΑ-Ω][a-z]?|\\[a-zA-Z]{2,15})(?:_?(?:\{[a-zA-Z0-9]{1,5}\}|[0-9₀-₉]{1,3})|_[a-zA-Z])?(?:\s*(?:\[[a-zA-Z0-9,+-]{1,14}\]|\([a-zA-Z0-9,+-]{1,14}\)))?)\s*=(?!=)(?=\s*([^，,。；;\n]{1,100}))/g
    for (const match of text.matchAll(lhs)) {
      const right = match[2].trim()
      if (!right || !/[A-Za-zα-ωΑ-Ω∑∫∇]/.test(right)) continue
      if (
        /^[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][-+]?\d+)?(?:\s*[A-Za-zΩμ°%]{1,8})?(?:\s|$|[\u3400-\u9fff])/.test(
          right,
        )
      )
        continue
      const key = root.Atlas.searchKey(match[1])
      if (key && !['if', 'eq', 'id'].includes(key)) candidates.set(key, match[1])
      if (candidates.size >= 64) break
    }
    if (candidates.size < 3) return []
    for (const equation of equations) {
      const key = root.Atlas.searchKey(equation)
      for (const [symbol] of candidates) if (key.startsWith(symbol + '=')) candidates.delete(symbol)
    }
    return [...candidates.values()]
  }
  function reasonToCheck(s, linked, equations, result, id, gaps, focus) {
    if (list(result.review).includes(id)) return true
    const dataOrCode = /\.(?:xlsx|csv|tsv|py|js|ts|jsonl?|m|v|vhdl|java|cpp|c|h|sh|log)(?:\s|$)/i.test(
      s.label,
    )
    const markers = dataOrCode ? 0 : clues(s.text)
    const formulaCount = equations.size
    if (!linked) return !list(result.empty).includes(id) || markers > 0 || s.text.trim().length > 280
    if (!focus && markers && !dataOrCode) {
      const missing = formulaGaps(safe(s.text), equations)
      if (missing.length) {
        gaps.set(s, missing)
        return true
      }
    }
    if (!formulaCount && (markers || (s.image && !list(result.noFormula).includes(id)))) return true
    return markers >= 8 && formulaCount < Math.floor(markers / 5)
  }
  // Convert local ids to the preserved source snapshot only after validating
  // both source membership and the course/chapter requested for a supplement.
  function remap(result, pages, focus, known, gaps) {
    const local = pages.map((p, i) => ({ id: 'S' + (i + 1), page: p }))
    const replace = new Map(local.map((p) => [p.id, p.page.id]))
    const refs = (v) => v.map((id) => replace.get(id)).filter(Boolean)
    const linked = new Set(),
      courses = []
    for (const page of pages) if (!known.has(page)) known.set(page, new Set())
    const equations = new Map(local.map(({ page, id }) => [id, known.get(page)]))
    if (!Array.isArray(result?.courses)) throw Error('没有收到可校验的课程整理结果。')
    const rows = root.Atlas.normalize(result.courses, local)
    for (const row of rows) {
      if (focus && stamp(row.name) !== stamp(focus.course)) continue
      const chapters = row.chapters.filter(
        (ch) => ch.refs.length && (!focus || chapterStamp(ch.title) === chapterStamp(focus.chapter)),
      )
      if (!chapters.length) continue
      const titles = new Set(chapters.map((ch) => ch.title))
      const formulas = row.formulas.filter((f) => f.refs.length && titles.has(f.chapter))
      for (const ch of chapters) for (const id of ch.refs) linked.add(id)
      for (const f of formulas) for (const id of f.refs) equations.get(id).add(f.latex)
      courses.push({
        ...row,
        ...(focus ? { name: focus.course } : {}),
        chapters: chapters.map((ch) => ({ ...ch, title: focus?.chapter || ch.title, refs: refs(ch.refs) })),
        formulas: formulas.map((f) => ({ ...f, chapter: focus?.chapter || f.chapter, refs: refs(f.refs) })),
      })
    }
    const statuses = local.map(({ page, id }) => {
      const check = reasonToCheck(page, linked.has(id), equations.get(id), result, id, gaps, focus)
      return { page, status: check ? 'review' : linked.has(id) ? 'indexed' : 'no-content' }
    })
    return { courses, statuses }
  }
  async function digest(value) {
    if (!root.crypto?.subtle) return null
    const bytes = new TextEncoder().encode(JSON.stringify(value))
    const buffer = await root.crypto.subtle.digest('SHA-256', bytes)
    return Array.from(new Uint8Array(buffer), (b) => b.toString(16).padStart(2, '0')).join('')
  }
  const safe = (value) =>
    typeof Outbound !== 'undefined' ? Outbound.redact(String(value || '')) : String(value || '')
  function divide(pages) {
    if (pages.length > 1) {
      const half = Math.ceil(pages.length / 2)
      return [pages.slice(0, half), pages.slice(half)]
    }
    const [s] = pages
    if (s.image) {
      const [top, bottom] = s.band || [0, 1000]
      if (bottom - top < 240) return []
      const m = Math.floor((top + bottom) / 2),
        overlap = Math.ceil((bottom - top) * 0.05)
      const half = cut(s.text, Math.ceil(s.text.length / 2))
      return [
        [top, m + overlap],
        [m - overlap, bottom],
      ].map(([a, b], i) => [
        {
          ...s,
          band: [a, b],
          label: s.label.slice(0, 420) + ' · 原图从上至下 ' + a / 10 + '%–' + b / 10 + '%',
          text: i ? s.text.slice(half) : s.text.slice(0, half),
        },
      ])
    }
    if (s.text.length < 450) return []
    const a = fragments(s, Math.ceil(s.text.length / 2))
    return a.length > 1 ? a.map((p) => [p]) : []
  }

  async function execute(options, input, focus = null) {
    const { model, signal, invoke, onProgress, onCheckpoint, profile = {} } = options
    const api = options.sourceAPI || Sources
    const sources = list(input.sources).map((s) => ({ ...s }))
    const sourceIds = new Set(sources.map((s) => s.id))
    if (
      sources.length > 9999 ||
      sourceIds.size !== sources.length ||
      sources.some((s) => !/^S[1-9]\d{0,3}$/.test(s.id) || s.role === 'schedule')
    )
      throw Error('课程原文编号重复、缺失或超过 9999 项。请重新整理资料。')
    if (!sources.length) throw Error('请先选入课程资料。')
    if (model === 'deepseek-v4-pro' && sources.some((s) => s.image))
      throw Error(
        '已选资料包含原图。请使用 DeepSeek Flash 读取图文，或在原文预览中取消附图后用 Pro 阅读文字。',
      )
    const warnings = new Set(list(input.warnings))
    const book = builder(),
      known = new WeakMap(),
      gaps = new WeakMap(),
      status = new Map(),
      history = new Map()
    const cache = { version: 1, parts: {} }
    const saved =
      options.cache?.version === 1 && options.cache.parts && typeof options.cache.parts === 'object'
        ? options.cache.parts
        : {}
    const metadata = { model, usage: { input: 0, output: 0 }, cny: 0 }
    let sent = 0,
      cached = 0,
      processed = 0,
      tail = null,
      total = 0
    const parts = split(sources, focus ? 'enrich' : 'index')
    total = parts.length
    const report = (message) => onProgress?.(message)
    const checkpoint = async (key, value) => {
      if (!key) return
      cache.parts[key] = value
      if (onCheckpoint) {
        // Retain successful later packets from an interrupted second pass
        // until this run is complete. Old checkpoints never enter a request.
        const written = await onCheckpoint({ version: 1, parts: { ...saved, ...cache.parts } })
        if (written === true && Array.isArray(value.courses)) options.onRetained?.()
      }
    }
    const fileHashes = new Map()
    async function packet(pages, mode, depth = 0, fixedPrior) {
      signal?.throwIfAborted()
      const purpose = focus ? '补提公式' : mode === 'check' ? '复核原页' : '整理课程'
      const sourceList = pages.map((p, i) => ({
        id: 'S' + (i + 1),
        label: safe(p.label),
        text: safe(p.text),
        ...(p.image ? { image: true } : {}),
      }))
      const request = {
        kind: 'catalog',
        mode,
        model,
        courses: safe(profile.courses),
        preferences: safe(profile.preferences),
        prior: fixedPrior ?? (focus ? '' : safe(prior(book.rows, tail, pages))),
        ...(focus ? { focus } : {}),
        sources: sourceList,
        maxTokens: tokens(pages),
      }
      if (mode === 'check') {
        const hints = pages.flatMap((page, i) =>
          gaps.has(page) ? ['S' + (i + 1) + ' ' + gaps.get(page).slice(0, 20).join('、')] : [],
        )
        if (hints.length)
          request.prior = safe(
            '本批页内可能漏读的等式左端，仅作复核线索，务必核对正文，不可凭此补写公式。\n' +
              hints.join('\n') +
              '\n' +
              request.prior,
          ).slice(0, 12000)
      }
      report(
        purpose +
          ' · 第 ' +
          (processed + 1) +
          ' / ' +
          total +
          ' 批 · ' +
          pages[0].label +
          (pages.length > 1 ? ' 等 ' + pages.length + ' 页或片段' : ''),
      )
      const fingerprints = []
      let cacheable = !!root.crypto?.subtle
      for (const p of pages)
        if (p.image && cacheable) {
          if (!api.fingerprint) {
            cacheable = false
            break
          }
          if (!fileHashes.has(p.sourceId))
            fileHashes.set(p.sourceId, await api.fingerprint(p.sourceId, signal))
          fingerprints.push([fileHashes.get(p.sourceId), p.page, p.figure || 1, p.band || null])
        }
      const key = cacheable ? await digest(['atlas-v1', request, fingerprints]) : null
      const previous = key && (cache.parts[key] || saved[key])
      let catalog
      if (previous && Array.isArray(previous.courses)) {
        catalog = previous
        cache.parts[key] = previous
        cached++
        if (saved[key] === previous) options.onRetained?.()
      } else {
        const recurse = async () => {
          const smaller = divide(pages)
          if (smaller.length < 2 || depth >= 6)
            throw Error(
              '该页内容过密，已无法继续拆分。请将 ' + pages[0].label + ' 拆成更小的图片或片段后继续。',
            )
          total += smaller.length - 1
          await checkpoint(key, { split: true })
          if (pages.length === 1) history.get(pages[0].id)?.delete(pages[0])
          for (const part of smaller) await packet(part, mode, depth + 1, request.prior)
        }
        if (previous?.split === true) return recurse()
        if (sourceList.some((s) => s.image)) request.images = await api.images(pages, signal)
        else request.images = []
        signal?.throwIfAborted()
        let event
        try {
          sent++
          event = await invoke(request)
        } catch (e) {
          if (e?.code === 'catalog_length' && !signal?.aborted) return recurse()
          throw e
        } finally {
          delete request.images
        }
        catalog = event?.catalog
        if (!Array.isArray(catalog?.courses)) throw Error('这批资料没有返回可用的课程目录。')
        for (const k of ['input', 'output']) metadata.usage[k] += Number(event.metadata?.usage?.[k]) || 0
        metadata.cny += Number(event.metadata?.cny) || 0
        // Persist only the schema returned by finalCatalog, never request pixels,
        // input material, event metadata, endpoint credentials or provider traces.
        catalog = {
          courses: catalog.courses,
          warnings: list(catalog.warnings),
          review: list(catalog.review),
          empty: list(catalog.empty),
          noFormula: list(catalog.noFormula),
        }
        await checkpoint(key, catalog)
      }
      signal?.throwIfAborted()
      const mapped = remap(catalog, pages, focus, known, gaps)
      book.insert(mapped.courses, mode === 'check')
      for (const note of list(catalog.warnings))
        if (typeof note === 'string' && note.trim()) warnings.add(note.slice(0, 700))
      for (const item of mapped.statuses) {
        status.set(item.page, item.status)
        if (!history.has(item.page.id)) history.set(item.page.id, new Set())
        history.get(item.page.id).add(item.page)
      }
      const last = pages.at(-1)
      tail = {
        sourceId: last.sourceId,
        page: last.page,
        titles: mapped.courses.flatMap((c) =>
          c.chapters.filter((ch) => ch.refs.includes(last.id)).map((ch) => c.name + ' / ' + ch.title),
        ),
      }
      processed++
      report(
        purpose +
          ' · 已完成 ' +
          processed +
          ' / ' +
          total +
          ' 批' +
          (cached ? '，复用 ' + cached + ' 批' : ''),
      )
    }
    for (const pages of parts) await packet(pages, focus ? 'enrich' : 'index')
    // A single targeted second pass can repair missed pages. Never resend
    // everything because one page is illegible, or loop indefinitely.
    if (!focus) {
      const pending = [...status].filter(([, v]) => v === 'review').map(([page]) => page)
      const retry = []
      for (let i = 0; i < pending.length; i += 4) {
        const group = pending.slice(i, i + 4)
        let batch = []
        for (const page of group) {
          if (
            batch.some((s) => s.id === page.id || s.sourceId !== page.sourceId) ||
            batch.reduce((n, s) => n + s.text.length, 0) + page.text.length > 14500
          ) {
            if (batch.length) retry.push(batch)
            batch = []
          }
          batch.push(page)
        }
        if (batch.length) retry.push(batch)
      }
      total += retry.length
      for (const pages of retry) await packet(pages, 'check')
    }
    for (const s of sources) {
      const states = [...(history.get(s.id) || [])].map((p) => status.get(p))
      s.catalogStatus =
        !states.length || states.includes('review')
          ? 'review'
          : states.includes('indexed')
            ? 'indexed'
            : 'no-content'
    }
    const courses = book.finish()
    for (const note of book.warnings) warnings.add(note)
    const review = sources.filter((s) => s.catalogStatus === 'review')
    if (review.length)
      warnings.add(
        '仍有 ' +
          review.length +
          ' 页或片段待核对，包括 ' +
          review
            .slice(0, 3)
            .map((s) => s.label)
            .join('、') +
          '。可在公式手册中按章补提。',
      )
    if (!courses.length && !focus)
      warnings.add('没有识别出有原文依据的课程章节，未补造目录。请检查原件是否清晰完整。')
    const coverage = {
      pages: sources.length,
      files: new Set(sources.map((s) => s.sourceId)).size,
      indexed: sources.filter((s) => s.catalogStatus === 'indexed').length,
      review: review.length,
      formulas: courses.reduce((n, c) => n + c.formulas.length, 0),
      batches: processed,
      cached,
      sent,
    }
    return { courses, sources, warnings: [...warnings], metadata, coverage, cache }
  }
  async function run(options) {
    const { profile, signal, onProgress } = options
    const api = options.sourceAPI || Sources
    signal?.throwIfAborted()
    onProgress?.('正在本机核对课程原文、页码和附图')
    const input = options.prepared || (await api.catalogPages(profile, { signal }))
    return execute(options, input)
  }
  async function enrich(options) {
    const { catalog, courseIndex, chapterIndex } = options
    const target = catalog?.courses?.[courseIndex],
      chapter = target?.chapters?.[chapterIndex]
    if (!target || !chapter) throw Error('未找到要补提的章节。')
    const ids = new Set(chapter.refs)
    let sources = catalog.sources.filter((s) => ids.has(s.id) && s.role !== 'schedule')
    if (options.profile?.materials) {
      const api = options.sourceAPI || Sources
      sources = await api.restrictCatalog(options.profile, sources, { signal: options.signal })
    }
    if (sources.some((s) => s.image && safe(s.text) !== s.text))
      throw Error('原页疑似含有口令或密钥，请先去除相关内容后重新整理。')
    if (!sources.length) throw Error('此章没有可核对的资料页，请重新整理课程。')
    const result = await execute(
      { ...options, profile: {} },
      { sources },
      { course: target.name, chapter: chapter.title },
    )
    const supplements = result.courses.flatMap((c) => c.formulas)
    // Only this chapter's formulas are replaceable. Retain other course data
    // and chapter ordering byte-for-byte, including entries from older versions.
    const formulas = target.formulas.filter((f) => f.chapter === chapter.title)
    const book = builder()
    const section = { name: target.name, aim: '', description: '', chapters: [chapter] }
    book.insert([{ ...section, formulas }])
    book.insert([{ ...section, formulas: supplements }], true)
    const combined = book.finish()[0]?.formulas || formulas
    const others = target.formulas.filter((f) => f.chapter !== chapter.title)
    if (combined.length + others.length > 6000) capacity()
    const order = new Map(target.chapters.map((ch, i) => [ch.title, i]))
    const position = others.findIndex((f) => (order.get(f.chapter) ?? Infinity) > chapterIndex)
    others.splice(position < 0 ? others.length : position, 0, ...combined)
    const courses = catalog.courses.map((c, i) => (i === courseIndex ? { ...target, formulas: others } : c))
    const shared = new Set()
    for (const c of catalog.courses)
      for (const ch of c.chapters)
        if (ch !== chapter) for (const id of ch.refs) if (ids.has(id)) shared.add(id)
    const updates = new Map(result.sources.map((s) => [s.id, s.catalogStatus]))
    const updated = catalog.sources.map((s) =>
      updates.has(s.id) && !(s.catalogStatus === 'review' && shared.has(s.id))
        ? { ...s, catalogStatus: updates.get(s.id) }
        : s,
    )
    const added = Math.max(0, combined.length - formulas.length)
    if (sources.length < ids.size)
      result.warnings.push(
        '按当前隐私设置仅核对了 ' + sources.length + ' / ' + ids.size + ' 条引用，其他原文没有发送。',
      )
    if (!supplements.length) result.warnings.push('本次没有发现可核实的公式，原有内容已保留。')
    return { ...result, courses, sources: updated, added }
  }
  const api = Object.freeze({ run, enrich, estimate, split, merge })
  if (typeof module !== 'undefined' && module.exports) module.exports = api
  root.CatalogFlow = api
})(globalThis)
