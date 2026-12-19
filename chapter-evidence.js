// Select evidence only from the pages the learner already chose. Detection may
// normalize typography, but every returned excerpt is one untouched page slice.
;((root) => {
  'use strict'
  const cap = (n, max) => (Number.isFinite(n) ? Math.max(0, Math.min(max, Math.floor(n))) : 0)
  const record = (x) => x !== null && typeof x === 'object' && !Array.isArray(x)
  const ignored =
    /\.(?:csv|tsv|xls[xm]?|ods|jsonl?|ndjson|log|xml|ipynb|py|c|cpp|h|m|r|jl|cs|[cm]?js|jsx|tsx?|java|sh|ps1|sql|ya?ml|ini|conf|toml|vhd|vhdl|rs|go|swift|rb|scala|php|dart)$/i
  const kinds = new Set(['pdf', 'text', 'docx', 'pptx', 'md', 'markdown', 'tex', 'html', 'txt', ''])
  const contents =
    /^(?:总?\s*目\s*[录錄次]|(?:章节|课程|教材|全书)\s*目录|教学大纲|课程大纲|table\s+of\s+contents|contents)(?:\s*[:：]?|\s*[(（]续[）)]|\s+\d{1,4})$/i
  // Some PDF text layers flatten a whole contents column onto a single
  // line. Treat repeated markers as evidence only in a list-like context.
  function flattened(s) {
    if (s.length < 10 || s.length > 4000 || /[。;？！]/.test(s)) return false
    const starts = /^(?:目\s*[录錄次]|table of contents|contents)\s*[:\s]/i.test(s)
    if (!starts && !(chapter.test(s) && /(?:[.·…_]{2}|\t|  )/.test(s))) return false
    return (
      (
        s.match(
          /(?:第[ 0-9零一二三四五六七八九十百千]{1,15}[章讲篇]|chapter +(?:\d{1,3}|[ivxlcdm]{1,6})\b)/gi,
        ) || []
      ).length > 1
    )
  }
  const chapter =
    /^(?:第\s*[0-9零〇一二三四五六七八九十百千万两IVXLCDM\s]{1,18}(?:章|单元|课时|篇|讲|课|模块|部分)|(?:专题|模块|单元|附录|实验|项目)\s*[A-Z0-9零〇一二三四五六七八九十百]{1,8}|(?:chapter|lecture|unit|module|lesson|part|appendix)\s*(?:\d{1,4}|[IVXLCDM]{1,8}|[A-Z]|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\b)/i
  const section =
    /^(?:第\s*[\d零〇一二三四五六七八九十百\s]{1,14}节|(?:section|§)\s*(?:\d{1,3}(?:\.\d{1,3}){0,5}|[IVXLCDM]{1,8})\b|\d{1,3}(?:\.\d{1,3}){1,5}(?:[.、:]?\s+|(?=[\u3400-\u9fff]{2,})))\s*/i
  const item = /^(?:[一二三四五六七八九十百]{1,5}[、.]|\d{1,3}[、.)]|\([0-9一二三四五六七八九十]{1,4}\))\s*/
  // Inspect the suffix from right to left. A long run of spaces followed by
  // ordinary text must not trigger repeated backtracking over every prefix.
  function leader(s) {
    if (s.length > 220) return false
    const page = /(?:\d{1,4}|[ivxlcdm]{1,7})$/i.exec(s)
    if (!page) return false
    const prefix = s.slice(0, page.index)
    return chars.test(prefix) && (/(?:\t| {3})$/.test(prefix) || /[.·…_。]{2}$/.test(prefix.trimEnd()))
  }
  const chars = /[\u3400-\u9fffA-Za-z\u0370-\u03ff]/
  const pageLabel =
    /^(?:[-—·\s]*\d+[-—·]*|第\s*\d+\s*[页張张]|(?:page|slide|p\.|幻灯片)\s*\d+)(?:\s*(?:[/共]|of)\s*\d+\s*页?)?$/i
  const prose =
    /^(?:中(?:的|介绍|提到)|介绍了|讨论了|所述|所示|提出|解释了|指出|讲述|提到|的|已完成|(?:discusses|describes|introduces|explains|covers|contains|shows|is)\b)/i
  const question =
    /^(?:请(?:计算|分析|说明|回答|求|问)|证明|求解|求证|计算下列|solve\b|prove\b|exercise\s+\d)/i
  const special =
    /^(?:待办(?:事项|清单)?|购物清单|会议纪要|作息表|时间表|日程表|课程表|课表|TODO|shopping list)\s*:?$/i
  const relation = /(?:[=≈≡≃∝≤≥⇔]|\\(?:approx|equiv|propto|sim|leq?|geq?)\b)/
  const math =
    /[∫∇√∂∑∏∞±×÷≤≥≈→α-ωΑ-Ω]|\\(?:frac|sqrt|partial|sum|int|lim|cdot|times|sin|cos|exp|log|left|alpha|beta|theta|pi|omega)\b|[\^_*+\/]/i
  const formulaLead =
    /(?:公式|方程|等式|关系式|表达式|定律|定理|定义式|计算式|正比|比例关系|formula|equation|identity)/i
  const where = /^(?:其中|式中|这里|当\s|若\s|适用|条件|单位|符号|where\b|with\s|units?\b)/i
  const code =
    /^(?:const|let|var|import|return|print|if|while|for|function|class|def|select|export|console|echo)\b|(?:https?:\/\/|===?|=>|!=|:=|[{}];?$|^>>>|\/\*|\/\/)|(?:token|secret|password|passwd|api[_-]?key|凭据|密钥|口令)\s*[:=]/i
  const directoryTitle = (s) =>
    s.length > 0 &&
    s.length <= 120 &&
    chars.test(s) &&
    !pageLabel.test(s) &&
    !special.test(s) &&
    !/[。！；?!;，,]|[=<>]|\.$/.test(s) &&
    !question.test(s)
  const bare = (s) =>
    s
      .replace(/^#{1,6}\s+/, '')
      .replace(/^<h[1-6](?:\s[^>]*)?>/i, '')
      .replace(/<\/h[1-6]>$/i, '')
      .trim()
  function heading(s, next) {
    if (
      !s ||
      s.length > 220 ||
      !chars.test(s) ||
      pageLabel.test(s) ||
      special.test(s) ||
      /[。；?!;]$/.test(s)
    )
      return
    if (
      /^(?:#{1,6}\s+\S|<h[1-6](?:\s|>)|\\(?:chapter|section|subsection|subsubsection|part)\*?\s*\{)/i.test(s)
    ) {
      const title = bare(s)
      if (chars.test(title) && !special.test(title) && !pageLabel.test(title) && !question.test(title))
        return { rank: 1 }
    }
    const match = chapter.exec(s) || section.exec(s)
    if (match) {
      const rest = s.slice(match[0].length).trim()
      if (/^\d/.test(s) && /^(?:[a-z]{1,3}(?:\/[a-z]{1,3})?\d?|[mμkMG]?(?:Hz|Ω|Pa|V|W|A|J|N))$/.test(rest))
        return
      if (!prose.test(rest) && !question.test(rest) && !/[。;=]|^[,，]|^[:：]?\s*\d{1,2}:\d/.test(rest))
        return { rank: chapter.test(s) ? 1 : 3, split: /^[:.\-—]?$/.test(rest) }
    }
    if (next && /^(?:={3,}|-{3,}|~{3,})$/.test(next) && directoryTitle(s)) return { rank: 1, underline: true }
  }
  function formula(s, nearHeading, lead) {
    if (!s || s.length > 660 || !chars.test(s)) return false
    const decorated = /^\$|^\\\(|^\\\[|^\\begin\{/.test(s)
    if (!decorated && code.test(s) && !/(?:\\(?:frac|sqrt|begin|end|sum|int)\b|[\^_]\{)/.test(s)) return false
    const op = relation.exec(s)
    if (!op) return (decorated || lead || formulaLead.test(s)) && math.test(s)
    if (!op.index || op.index + op[0].length >= s.length) return false
    const rhs = s.slice(op.index + op[0].length).trim()
    const lhs = s
      .slice(0, op.index)
      .split(/[:,，。]/)
      .pop()
      .trim()
    if (!lhs || !rhs || /^\d{1,2}:\d{2}\b/.test(rhs) || /^\d+(?:\.\d+)?$/.test(lhs)) return false
    if (!decorated && !lead && !nearHeading && /^[a-z]{3,}[\w]*$/.test(lhs)) return false
    if (decorated || lead || formulaLead.test(s) || math.test(s)) return true
    const symbol = /^(?:[A-Za-z]{1,3}(?:\(\w{1,6}\))?|[\u3400-\u9fff]{1,10})$/
    return (
      symbol.test(lhs) &&
      ((nearHeading && rhs.length <= 80) ||
        (/^[A-Z]$/.test(lhs) && /^[A-Za-z]{2,3}\d?$/.test(rhs.replace(/\s+/g, ''))))
    )
  }

  // Truncate neither lines nor equations to fit a quota. Offsets refer to the
  // original text including CRLF, indentation, blank lines and trailing spaces.
  function lines(page, isLast) {
    const body = page.text,
      rows = []
    const base = (typeof page.label === 'string' ? page.label.slice(0, 180) : '').match(/原文字符\s*(\d+)/)
    const breaks = /\r\n?|\n/g
    let start = 0,
      n = 1,
      fence = '',
      match,
      previous = '',
      copies = 0
    do {
      match = breaks.exec(body)
      const end = match ? match.index : body.length
      if (end > start && end - start <= 4000 && !(end === start + 1 && body.charCodeAt(start) < 128)) {
        const raw = body.slice(start, end)
        copies = previous === raw ? copies + 1 : 1
        previous = raw
        let s = copies <= 2 ? raw.trim().normalize('NFKC') : ''
        if (base && ((start === 0 && +base[1] > 1) || (!match && !isLast))) s = ''
        const marker = /^(?:```|~~~)/.exec(s)?.[0]
        if (marker) {
          if (!fence) fence = marker
          else if (fence === marker) fence = ''
        }
        if (fence || marker) s = ''
        if (s) rows.push({ start, end, n, s })
      }
      start = breaks.lastIndex
      n++
    } while (match)
    return rows
  }
  function tabular(rows) {
    const sample = rows.slice(0, 8)
    if (sample.length < 2) return false
    return [',', '\t', ';'].some((delimiter) => {
      const columns = sample[0].s.split(delimiter).length
      if (columns < 2 || (delimiter === '\t' && columns === 2)) return false
      if (
        delimiter === ',' &&
        sample.every((r) => chapter.test(r.s) && !/^,/.test(r.s.replace(chapter, '').trim()))
      )
        return false
      return sample.every((r) => r.s.split(delimiter).length === columns)
    })
  }
  function adjacent(text, a, b) {
    return !!a && !!b && b.n - a.n <= 2 && b.start - a.end <= 12 && !/\S/.test(text.slice(a.end, b.start))
  }
  function closing(s) {
    if (s === '$$') return '$$'
    if (s === '\\[') return '\\]'
    const m = /^\\begin\{(equation|align|gather|multline|displaymath)\*?\}$/.exec(s)
    return m ? s.replace('begin', 'end') : ''
  }

  function scan(page, state, groupSize, isLast) {
    const body = page.text,
      rows = lines(page, isLast),
      found = []
    if (!rows.length || tabular(rows) || special.test(bare(rows[0].s))) {
      state.inIndex = false
      return found
    }
    const nextAt = (i) => (adjacent(body, rows[i], rows[i + 1]) ? rows[i + 1].s : '')
    const headings = rows.map(({ s }, i) => heading(s, nextAt(i)))
    const localHeadings = headings.some(Boolean)
    const rankedLeader = rows.filter((r) => leader(r.s)).length >= 2
    const plainIndex =
      rows.filter(
        (r) =>
          r.s.length <= 120 && /^[一二三四五六七八九十百]/.test(r.s) && item.test(r.s) && directoryTitle(r.s),
      ).length >= 2
    let pending = null,
      chapterKey = '',
      inIndex = state.inIndex,
      skip = ''
    const emit = (rank, i, j = i, from = i, to = j) => {
      // The same equation can appear under different physical assumptions.
      const key =
        rank +
        '|' +
        (rank === 2
          ? chapterKey + '|' + body.slice(rows[from].start, rows[to].end)
          : body.slice(rows[i].start, rows[j].end).replace(/\s+/g, ''))
      if (state.seen.has(key)) return
      if (state.seen.size < 10000) state.seen.add(key)
      const last = found.at(-1)
      const a = rows[from],
        b = rows[to],
        x = rows[i],
        y = rows[j]
      if (last && (a.n <= last.b.n || adjacent(body, last.b, a)) && b.end - last.a.start <= groupSize) {
        if (rank < last.rank) Object.assign(last, { rank, x, y })
        if (b.end > last.b.end) last.b = b
        return
      }
      found.push({ rank, page, a, b, x, y })
    }
    for (let i = 0; i < rows.length; i++) {
      const { s } = rows[i],
        next = nextAt(i),
        prev = i > 0 && nextAt(i - 1) ? rows[i - 1].s : ''
      if (skip) {
        if (s === skip) skip = ''
        if (!headings[i]) continue
        skip = ''
      }
      if (flattened(s)) {
        emit(0, i)
        pending = null
        inIndex = false
        continue
      }
      if (s.length > 1100) {
        pending = null
        inIndex = false
        continue
      }
      if (pageLabel.test(s)) continue
      if (contents.test(bare(s))) {
        pending = i
        inIndex = true
        continue
      }
      const h = headings[i]
      if (inIndex && !(h || directoryTitle(s) || leader(s))) {
        inIndex = false
        pending = null
      }
      if (h || inIndex || (rankedLeader && leader(s) && directoryTitle(s))) {
        const j =
          h?.underline || (h?.split && next && !headings[i + 1] && directoryTitle(next) && !item.test(next))
            ? i + 1
            : i
        const rank = inIndex || leader(s) ? 0 : (h?.rank ?? 3)
        if (rank === 1) chapterKey = s
        const from = pending != null && pending === i - 1 && prev ? pending : i
        emit(rank, i, j, from)
        pending = null
        i = j
        continue
      }
      const lead = prev.length <= 100 && !headings[i - 1] && formulaLead.test(prev) && !relation.test(prev)
      const close = closing(s)
      if (close) {
        let j = i + 1
        while (j < rows.length && j - i < 22 && rows[j].end - rows[i].start <= 1800 && rows[j].s !== close)
          j++
        if (rows[j]?.s === close && rows[j].end - rows[i].start <= 1800) {
          const block = body.slice(rows[i].end, rows[j].start)
          const suffix = nextAt(j)
          const end =
            suffix && suffix.length <= 220 && where.test(suffix) && !relation.test(suffix) ? j + 1 : j
          if ((relation.test(block) || math.test(block)) && chars.test(block))
            emit(2, i, j, lead ? i - 1 : i, end)
          i = j
        } else skip = close
        continue
      }
      if (
        (plainIndex || localHeadings) &&
        item.test(s) &&
        directoryTitle(s) &&
        !question.test(s.replace(item, '')) &&
        !/^\d+\.\d/.test(s)
      ) {
        emit(3, i)
        continue
      }
      if (formula(s, localHeadings || inIndex, lead)) {
        const after = next && next.length <= 220 && where.test(next) && !relation.test(next) ? i + 1 : i
        emit(2, i, i, lead ? i - 1 : i, after)
        i = after
      }
    }
    state.inIndex = inIndex
    return found
  }
  // Keep both ends, then repeatedly fill the widest remaining gaps. Repeated
  // page headers cannot crowd out an isolated final chapter.
  function spread(items) {
    if (items.length < 3) return items
    const out = [items[0], items.at(-1)],
      ranges = [[1, items.length - 2]]
    for (let i = 0; i < ranges.length; i++) {
      const [a, b] = ranges[i],
        m = (a + b) >> 1
      out.push(items[m])
      if (a < m) ranges.push([a, m - 1])
      if (m < b) ranges.push([m + 1, b])
    }
    return out
  }
  function candidates(doc, groupSize) {
    const buckets = [[], [], [], []],
      state = { seen: new Set(), inIndex: false }
    let total = 0,
      prior = 0
    const visited = new Set()
    for (const page of doc.pages.slice(0, 1000)) {
      if (
        !record(page) ||
        !Number.isSafeInteger(page.number) ||
        page.number < 1 ||
        visited.has(page.number) ||
        typeof page.text !== 'string' ||
        !page.text.length ||
        page.text.length > 240000
      )
        continue
      if (total + page.text.length > 3000000) continue
      visited.add(page.number)
      total += page.text.length
      if (page.number !== prior + 1) state.inIndex = false
      prior = page.number
      for (const entry of scan(page, state, groupSize, page.number === doc.totalPages)) {
        const bucket = buckets[entry.rank]
        bucket.push(entry)
        if (bucket.length >= 4096) buckets[entry.rank] = bucket.filter((_, n) => n % 2 === 0)
      }
    }
    const queues = buckets.map(spread),
      order = [0, 0, 1, 2, 0, 1, 3, 1, 2],
      pos = [0, 0, 0, 0],
      queue = []
    const count = queues.reduce((n, q) => n + q.length, 0)
    for (let k = 0; queue.length < count; k++) {
      const rank = order[k % order.length],
        q = queues[rank]
      if (pos[rank] < q.length) queue.push(q[pos[rank]++])
    }
    return { doc, queue }
  }
  function label(page, a, b) {
    const raw =
      typeof page.label === 'string'
        ? page.label
            .slice(0, 160)
            .replace(/[\r\n\t]/g, ' ')
            .trim()
        : ''
    const base = raw.match(/^第\s*(\d{1,8})(?:\s*[–-]\s*\d+)?\s*行/)
    const offset = base ? +base[1] - 1 : 0
    const title = base ? '片段 ' + page.number : raw || '页或片段 ' + page.number
    return title + ' · 第 ' + (offset + a.n) + (a.n === b.n ? '' : '–' + (offset + b.n)) + ' 行'
  }
  function select(docs, budget = 14000, limit = 80) {
    const slots = cap(limit, 180)
    let left = cap(budget, 300000)
    if (!slots || !left || !Array.isArray(docs)) return []
    const valid = [],
      seen = new Set()
    for (const d of docs.slice(0, 16)) {
      if (
        !record(d) ||
        !Array.isArray(d.pages) ||
        typeof d.id !== 'string' ||
        !d.id ||
        d.id.length > 160 ||
        seen.has(d.id) ||
        (d.kind != null &&
          (typeof d.kind !== 'string' || d.kind.length > 32 || !kinds.has(d.kind.toLowerCase()))) ||
        (typeof d.name === 'string' && ignored.test(d.name.slice(-256).trim()))
      )
        continue
      valid.push(d)
      seen.add(d.id)
    }
    if (!valid.length) return []
    const groupSize = Math.min(
      1600,
      Math.max(56, Math.floor(left / slots) * 3),
      Math.ceil(left / Math.min(slots, valid.length)),
    )
    const groups = valid.map((d) => candidates(d, groupSize)).filter((g) => g.queue.length)
    const result = []
    for (let pass = 0; left > 0 && result.length < slots; pass++) {
      const before = result.length
      for (let g = 0; g < groups.length && left && result.length < slots; g++) {
        const { doc, queue } = groups[g]
        const share = pass ? left : Math.ceil(left / Math.min(slots - result.length, groups.length - g))
        const index = queue.findIndex((c) => c.y.end - c.x.start <= share)
        if (index < 0) continue
        const [{ page, a, b, x, y }] = queue.splice(index, 1)
        const [first, last] = b.end - a.start <= share ? [a, b] : [x, y]
        const text = page.text.slice(first.start, last.end)
        result.push({
          doc,
          sourceId: doc.id,
          page: page.number,
          label: label(page, first, last),
          text,
          start: first.start,
        })
        left -= text.length
      }
      if (pass && before === result.length) break
    }
    return result
      .sort((a, b) => valid.indexOf(a.doc) - valid.indexOf(b.doc) || a.page - b.page || a.start - b.start)
      .map(({ sourceId, page, label, text }) => ({ sourceId, page, label, text }))
  }
  const api = Object.freeze({ select })
  if (typeof module !== 'undefined' && module.exports) module.exports = api
  root.ChapterEvidence = api
})(globalThis)
