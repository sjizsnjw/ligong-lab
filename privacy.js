// Conservative text-only redaction before a cloud quote. Original files stay on the user's device.
;(function (root) {
  const rules = [
    /-----BEGIN (?:[A-Z0-9 ]{1,30} )?PRIVATE KEY-----[\s\S]*?-----END (?:[A-Z0-9 ]{1,30} )?PRIVATE KEY-----/g,
    /\b(?:sk-(?:proj-|ant-)?[A-Za-z0-9_-]{12,}|gh[pousr]_[A-Za-z0-9]{25,}|github_pat_[A-Za-z0-9_]{40,}|AKIA[A-Z0-9]{16})\b/g,
    /(?:\b(?:api[_-]?key|access[_-]?token|client[_-]?secret|secret[_-]?key|password|passwd)\b|密钥|访问令牌)["']?\s{0,10}[:=]\s{0,10}["']?([a-zA-Z0-9_+=@.!%-]{10,})/gi,
    /\bbearer\s+[A-Za-z0-9._~+/-]{18,}={0,2}/gi,
  ]
  function redact(s) {
    let value = String(s ?? '')
    for (const rule of rules) value = value.replace(rule, '[已隐藏凭据]')
    return value
  }
  // Match before selecting pages or shortening excerpts. When a token straddles two
  // slices of a text file, both slices must be protected, even if only one is sent.
  function pages(list) {
    const doc = list.map((p) => p.text).join('')
    const spans = []
    for (const pattern of rules) {
      pattern.lastIndex = 0
      let hit
      while ((hit = pattern.exec(doc)) !== null) spans.push([hit.index, hit.index + hit[0].length])
    }
    spans.sort((a, b) => a[0] - b[0])
    let k = 0,
      offset = 0
    const out = list.map((p) => {
      const end = offset + p.text.length
      let text = '',
        pos = offset
      while (k < spans.length && spans[k][0] < end) {
        const [a, b] = spans[k]
        if (b > pos) {
          text += doc.slice(pos, Math.max(pos, a)) + '[已隐藏凭据]'
          pos = b
        }
        if (b > end) break
        k++
      }
      text += doc.slice(pos, end)
      const label = redact(p.label)
      offset = end
      // Joining two continuous alphanumeric lines can hide a word boundary.
      // Keep a second, page-local check for these cases.
      const safe = redact(text)
      return safe === p.text && p.label === label ? p : { ...p, label, text: safe }
    })
    return { pages: out, masked: out.some((p, i) => p !== list[i]) }
  }

  function filter(raw) {
    let count = 0
    function scrub(t) {
      const value = redact(t)
      if (value !== t) count++
      return value
    }
    const sources = raw.sources.map((s) => ({ ...s, label: scrub(s.label), text: scrub(s.text) }))
    const request = {
      ...raw,
      sources,
      question: scrub(raw.question),
      profile: scrub(raw.profile),
      memory: scrub(raw.memory),
    }
    return { request, count }
  }
  const api = Object.freeze({ filter, redact, pages })
  if (typeof module !== 'undefined') module.exports = api
  else root.Outbound = api
})(globalThis)
