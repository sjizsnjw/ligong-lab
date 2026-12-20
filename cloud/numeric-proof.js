// Check only self-contained numerical statements. Never substitute letters,
// infer units or evaluate source code. Fractions keep cancellation exact.
const limit = 10n ** 96n
const invalid = () => {
  throw new RangeError('outside arithmetic subset')
}
function fraction(n, d = 1n) {
  if (!d || d > limit || d < -limit || n > limit || n < -limit) invalid()
  return d < 0n ? { n: -n, d: -d } : { n, d }
}
function decimal(raw, extra = 0) {
  const parts = /^([+-]?)(\d{1,16}|\d{0,15}\.\d{1,16})(?:[eE]([+-]?\d{1,2}))?$/.exec(raw)
  if (!parts) invalid()
  const scale = Number(parts[3] || 0) + extra - (parts[2].split('.')[1]?.length || 0)
  if (Math.abs(scale) > 48) invalid()
  const n = BigInt(parts[1] + parts[2].replace('.', ''))
  const r = scale < 0 ? fraction(n, 10n ** BigInt(-scale)) : fraction(n * 10n ** BigInt(scale))
  return { ...r, scale }
}
function arithmetic(source) {
  const parts = source.match(/(?:\d*\.)?\d+(?:[eE][+-]?\d+)?|./g)
  if (!parts || parts.length > 64) invalid()
  let pos = 0,
    operations = 0
  function eat(token) {
    if (parts[pos] !== token) return false
    pos++
    return true
  }
  function atom(depth) {
    if (depth > 8) invalid()
    const negative = eat('-')
    if (!negative) eat('+')
    let v
    if (eat('(')) {
      v = sum(depth + 1)
      if (!eat(')')) invalid()
    } else v = decimal(parts[pos++])
    if (eat('^')) {
      const parens = eat('(')
      const inverse = eat('-')
      if (!inverse) eat('+')
      const raw = parts[pos++]
      if (!/^\d{1,2}$/.test(raw) || Number(raw) > 24 || (parens && !eat(')'))) invalid()
      const exponent = BigInt(raw)
      if (v.n === 0n && exponent === 0n) invalid()
      v = inverse ? fraction(v.d ** exponent, v.n ** exponent) : fraction(v.n ** exponent, v.d ** exponent)
      operations++
    }
    return negative ? fraction(-v.n, v.d) : v
  }
  function product(depth) {
    let a = atom(depth)
    while (parts[pos] === '*' || parts[pos] === '/') {
      const divide = parts[pos++] === '/'
      const b = atom(depth)
      a = divide ? fraction(a.n * b.d, a.d * b.n) : fraction(a.n * b.n, a.d * b.d)
      operations++
    }
    return a
  }
  function sum(depth) {
    let a = product(depth)
    while (parts[pos] === '+' || parts[pos] === '-') {
      const subtract = parts[pos++] === '-'
      const b = product(depth)
      a = fraction(a.n * b.d + (subtract ? -b.n : b.n) * a.d, a.d * b.d)
      operations++
    }
    return a
  }
  const value = sum(0)
  if (!operations || pos !== parts.length) invalid()
  return value
}
function scalar(s) {
  const sci = /^([+-]?(?:\d*\.)?\d+)\*10\^(?:\(([+-]?\d{1,2})\)|([+-]?\d{1,2}))$/.exec(s)
  return sci ? decimal(sci[1], Number(sci[2] || sci[3])) : decimal(s)
}
function normalize(text) {
  return text
    .replace(/[\u0060][^\u0060]*[\u0060]/g, '∅')
    .replace(/\\(?:left|right)\b|\\[()[\]]|\$/g, '')
    .replace(/\\[,;!]|[\u00a0\u2009\u202f]/g, ' ')
    .replace(/\\(?:times|cdot)(?![A-Za-z])|[·∙⋅×＊]/g, '*')
    .replace(/\\div(?![A-Za-z])|[÷／]/g, '/')
    .replace(/\\(?:approx|simeq)(?![A-Za-z])/g, '≈')
    .replace(/[−－]/g, '-')
    .replace(/＋/g, '+')
    .replace(/＝/g, '=')
    .replace(/\\(?:d|t)?frac\s*\{([0-9.+*/^ -]{1,48})\}\s*\{([0-9.+*/^ -]{1,48})\}/g, '(($1)/($2))')
    .replace(/\^\{([+-]?\d{1,2})\}/g, '^($1)')
}
function compare(left, right, approximate) {
  if (left.length > 128 || right.length > 50 || /\d\s+[\d.eE]|[.eE]\s+\d/.test(left + '=' + right)) return
  const lhs = left.replace(/[ \t]/g, '')
  const rhs = right.replace(/[ \t]/g, '')
  if (!lhs || !rhs || /^\d{4}[-/]\d{1,2}[-/]\d{1,2}$/.test(lhs)) return
  // A denominator written as 1/2×10^3 may mean 1/(2×10^3).
  if (/\/[+-]?[\d.]+\*10\^/.test(lhs)) return
  try {
    const a = arithmetic(lhs),
      b = scalar(rhs)
    const diff = a.n * b.d - b.n * a.d
    if (!diff) return
    const gap = Math.abs(Number(diff) / Number(a.d * b.d))
    const exact = Number(a.n) / Number(a.d)
    const quantum = 10 ** b.scale
    // Allow the last displayed digit to have been rounded or truncated.
    // Explicit estimates receive an additional margin for coarse estimates.
    if (gap < quantum * (1 - 1e-12) || (approximate && gap <= Math.max(2 * quantum, Math.abs(exact) * 0.05)))
      return
    const shown = Number(exact.toPrecision(13))
    if (shown === Number(b.n) / Number(b.d)) return
    const readable = (s) =>
      s.replaceAll('*', '×').replace(/^\(\(([+-]?[\d.]+)\)\/\(([+-]?[\d.]+)\)\)$/, '$1/$2')
    return (
      readable(lhs) +
      (shown === exact ? ' 应为 ' : ' 约为 ') +
      shown +
      '，请核对原文的 ' +
      readable(rhs) +
      '。'
    )
  } catch {
    // Unsupported syntax or a singular expression supplies no proof.
  }
}
function statements(value, add) {
  if (typeof value !== 'string' || value.length > 8000 || !/[=＝≈]|\\(?:approx|simeq)/.test(value)) return
  const text = normalize(value)
  for (const match of text.matchAll(/[0-9eE.+*/^()=≈ \t-]+/g)) {
    if (!/[=≈]/.test(match[0]) || match[0].length > 300) continue
    const offset = match.index,
      end = offset + match[0].length
    const before = text.slice(Math.max(0, offset - 45), offset)
    const after = text.slice(end, end + 35)
    const context = before.split(/[。；\n]/).at(-1) + after.split(/[。；\n]/)[0]
    if (
      /误算|错误|错写|错解|错算|错成|错的|误将|误区|误认为|易错|反例|不应|并非|不是|不对|不正确|不成立|不能写|不要写|是否正确|是否成立|[？?]/.test(
        context,
      )
    )
      continue
    // Treat an entire lexical run as a unit. In particular, never truncate
    // pi, variables, units, inequalities, percentages or intervals to digits.
    if (
      /\d,$/.test(before) ||
      /^,\s*\d/.test(after) ||
      (after && !/^[\n\r，。；、：,;:！\u3400-\u9fff]/.test(after)) ||
      /^(?:千|毫|厘|微|纳|皮)?(?:秒|米|牛顿|安培|伏特|欧姆|赫兹|帕斯卡|瓦特|焦耳|克|度|弧度)/.test(after)
    )
      continue
    const items = match[0]
      .trim()
      .replace(/(\d)\.$/, '$1')
      .split(/([=≈])/)
    for (let i = 1; i < items.length; i += 2) {
      if (i === 1 && before && !/[\n\r，。；、：,;:（“\u3400-\u9fff]$/.test(before)) continue
      const message = compare(
        items[i - 1],
        items[i + 1],
        items[i] === '≈' || /约|估计|大致|近似/.test(context),
      )
      if (message) add(message)
    }
  }
}
export function numericProof(lesson) {
  const issues = []
  if (!Array.isArray(lesson?.blocks)) return issues
  for (const [index, block] of lesson.blocks.entries()) {
    if (
      !block ||
      block.kind === 'code' ||
      /常见错误|误算演示|错误示范|错误示例|典型错解/.test(block.title || '')
    )
      continue
    const seen = new Set()
    const steps = Array.isArray(block.steps)
      ? block.steps.flatMap((step) => (typeof step === 'string' ? [step] : [step?.text, step?.formula]))
      : []
    for (const text of [block.text, block.formula, ...steps, block.solution])
      statements(text, (message) => seen.add(message))
    for (const message of seen) issues.push({ index, message })
  }
  return issues
}
