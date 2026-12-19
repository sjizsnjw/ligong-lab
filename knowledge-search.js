// On-demand local scan. No search index, file contents or query are persisted.
// The reader is injected so the app's normal parser and cache stay authoritative.
;((root) => {
  'use strict'
  const maxHits = 60
  function literal(query) {
    const text = typeof query === 'string' ? query.trim() : ''
    if (!text) throw Error('请输入要查找的原文。')
    if (text.length > 160) throw Error('请把查找内容缩短到 160 字以内。')
    // Same literal, case-insensitive Unicode matching as Sources.preview.
    return new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'iu')
  }
  function excerpt(text, match) {
    const i = match.index,
      end = i + match[0].length
    // Copy short substrings so a search result cannot retain a whole parsed
    // document after it has left the Sources cache. Avoid cutting UTF-16 pairs.
    const copy = (s) => Array.from(s).join('')
    const before = text
      .slice(Math.max(0, i - 68), i)
      .split('\n')
      .slice(-2)
      .join('\n')
      .replace(/^[\udc00-\udfff]/, '')
    const after = text
      .slice(end, end + 106)
      .split('\n', 2)
      .join('\n')
      .replace(/[\ud800-\udbff]$/, '')
    return {
      before: copy(before),
      match: copy(match[0]),
      after: copy(after),
      left: i > before.length,
      right: end + after.length < text.length,
    }
  }
  function excluded(doc) {
    const kind = doc.meta?.kind || doc.kind
    if (kind === 'calendar' || /\.ics$/i.test(doc.file || doc.title || '')) return 'calendar'
    if (
      kind === 'image' ||
      doc.meta?.scan === true ||
      /\.(?:png|jpe?g|webp|gif|bmp|tiff?|heic)$/i.test(doc.file || '')
    )
      return 'images'
    return ''
  }
  const tick = () => new Promise((resolve) => setTimeout(resolve, 0))
  // Sources.read shares an in-flight parser with other views. Cancelling a
  // search detaches its waiter immediately without tearing down their parser.
  async function readOne(read, id, signal) {
    if (!signal) return read(id)
    let cancel
    const cancelled = new Promise((resolve) => {
      cancel = () => resolve(null)
    })
    signal.addEventListener('abort', cancel, { once: true })
    try {
      return await Promise.race([read(id), cancelled])
    } finally {
      signal.removeEventListener('abort', cancel)
    }
  }
  async function scan(
    docs,
    query,
    { read, active = () => true, signal, progress = () => {}, pause = tick } = {},
  ) {
    const pattern = literal(query)
    const entries = docs.slice(),
      first = [],
      more = []
    const stats = {
      total: entries.length,
      done: 0,
      checked: 0,
      matchingDocs: 0,
      matchingPages: 0,
      calendar: 0,
      images: 0,
      blank: 0,
      failed: 0,
      unreadable: [],
    }
    const stopped = () => ({ ...stats, cancelled: true, hits: [] })
    const live = () => !signal?.aborted && active()
    const now = () => globalThis.performance?.now?.() ?? Date.now()
    let last = now()
    for (const doc of entries) {
      if (!live()) return stopped()
      if (stats.done % 8 === 0 || now() - last >= 12) {
        await pause()
        if (!live()) return stopped()
        last = now()
      }
      const title = String(doc.title || doc.file || '未命名资料').slice(0, 200)
      const report = (page = 0, pages = 0) =>
        progress({ done: stats.done, total: stats.total, title, page, pages, found: stats.matchingPages })
      stats.done++
      const skip = excluded(doc)
      if (skip) {
        stats[skip]++
        continue
      }
      report(0, doc.meta?.count || 0)
      if (!live()) return stopped()
      let source
      try {
        source = await readOne(read, doc.id, signal)
      } catch {}
      if (!live()) return stopped()
      if (!Array.isArray(source?.pages) || (source.id != null && source.id !== doc.id)) {
        stats.failed++
        if (stats.unreadable.length < 3) stats.unreadable.push(title)
        continue
      }
      const excludedKind = excluded({ kind: source.kind, file: source.name })
      if (excludedKind) {
        stats[excludedKind]++
        continue
      }
      let found = 0,
        chars = 0,
        checked = 0,
        calendar = false
      const hits = []
      for (const [index, page] of source.pages.entries()) {
        if (index && (index % 24 === 0 || chars >= 240000 || now() - last >= 12)) {
          report(index, source.pages.length)
          await pause()
          if (!live()) return stopped()
          last = now()
          chars = 0
        }
        const text = page?.text
        if (typeof text !== 'string') continue
        chars += text.length
        // A renamed or pasted calendar must never be offered as lesson input.
        // Hold this document's hits until *all* its pages have been checked.
        if (/^[^\S\r\n]*BEGIN:VCALENDAR[^\S\r\n]*$/im.test(text)) {
          calendar = true
          break
        }
        if (!Number.isSafeInteger(page.number) || page.number < 1 || !text.trim()) continue
        checked++
        const match = pattern.exec(text)
        if (!match) continue
        found++
        if (first.length >= maxHits || (found > 1 && more.length + hits.length >= maxHits)) continue
        hits.push({
          sourceId: doc.id,
          title,
          kind: source.kind,
          page: page.number,
          label: String(page.label || '').slice(0, 230),
          ...excerpt(text, match),
        })
      }
      if (calendar) {
        stats.calendar++
        continue
      }
      if (!checked) {
        stats.blank++
        continue
      }
      stats.checked += checked
      if (found) {
        stats.matchingDocs++
        stats.matchingPages += found
        // Cover as many different documents as possible before filling the
        // remaining slots with additional matching pages from the same file.
        if (hits.length) {
          first.push(hits[0])
          more.push(...hits.slice(1))
        }
      }
    }
    return live()
      ? { ...stats, cancelled: false, hits: first.concat(more.slice(0, maxHits - first.length)) }
      : stopped()
  }
  const api = Object.freeze({ scan, maxHits })
  if (typeof module !== 'undefined' && module.exports) module.exports = api
  root.KnowledgeSearch = api
})(globalThis)
