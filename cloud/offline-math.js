// Exact polynomials in Q[x], ascending powers, with a shared positive
// denominator. Input is parsed directly, never run as JS or Python.
function verifyPolynomial(left, right, atPoint) {
  const abs = (n) => (n < 0n ? -n : n)
  function gcd(a, b) {
    while (b !== 0n) [a, b] = [b, a % b]
    return abs(a)
  }
  function poly(c, d = 1n) {
    if (!d) throw Error('除数不能为零。')
    while (c.length > 1 && c.at(-1) === 0n) c.pop()
    if (c.length > 25) throw Error('多项式最高次数为 24。')
    const factor = c.reduce(gcd, abs(d)) * (d < 0n ? -1n : 1n)
    const coeff = c.map((v) => v / factor)
    const den = d / factor
    if ([den, ...coeff].some((v) => abs(v) >= 1n << 512n)) throw Error('系数过大，请拆分这一步。')
    return { c: coeff, d: den }
  }
  function sum(a, b, sign = 1n) {
    const c = Array.from(
      { length: Math.max(a.c.length, b.c.length) },
      (_, i) => (a.c[i] ?? 0n) * b.d + sign * (b.c[i] ?? 0n) * a.d,
    )
    return poly(c, a.d * b.d)
  }
  function product(a, b) {
    const c = Array(a.c.length + b.c.length - 1).fill(0n)
    a.c.forEach((u, i) =>
      b.c.forEach((v, j) => {
        c[i + j] += u * v
      }),
    )
    return poly(c, a.d * b.d)
  }
  function parse(source) {
    if (typeof source !== 'string' || !source.trim() || source.length > 160)
      throw Error('每行请输入 1 至 160 个字符。')
    const s = source
      .replace(/−/g, '-')
      .replace(/×/g, '*')
      .replace(/÷/g, '/')
      .replace(/\*\*/g, '^')
      .replace(/²/g, '^2')
      .replace(/³/g, '^3')
      .replace(/（/g, '(')
      .replace(/）/g, ')')
    const tokens = s.match(/(?:\d+(?:\.\d*)?|\.\d+)|\S/gu) || []
    let i = 0
    function atom() {
      const t = tokens[i++]
      if (t === '(') {
        const value = expression()
        if (tokens[i++] !== ')') throw Error('缺少右括号。')
        return value
      }
      if (t === 'x') return poly([0n, 1n])
      if (!t || !/^[\d.]*\d[\d.]*$/.test(t)) throw Error('请使用 x、数字和四则运算，乘法请写 *。')
      return poly([BigInt(t.replace('.', ''))], 10n ** BigInt(t.split('.')[1]?.length || 0))
    }
    function signed() {
      let sign = 1n
      while (['+', '-'].includes(tokens[i])) if (tokens[i++] === '-') sign = -sign
      let value = atom()
      if (tokens[i] === '^') {
        const n = tokens[++i]
        if (!/^\d+$/.test(n) || +n > 24) throw Error('指数请直接填写 0 至 24 的整数。')
        i++
        if (+n === 0 && value.c.every((v) => v === 0n)) throw Error('不能将 0 的 0 次方用于本次校验。')
        let power = poly([1n])
        for (let k = 0; k < +n; k++) power = product(power, value)
        value = power
      }
      return sign === 1n
        ? value
        : poly(
            value.c.map((v) => -v),
            value.d,
          )
    }
    function term() {
      let value = signed()
      while (['*', '/'].includes(tokens[i])) {
        const operator = tokens[i++],
          other = signed()
        if (operator === '*') value = product(value, other)
        else {
          if (other.c.length !== 1) throw Error('这里只能除以非零常数，除以含变量的式子可能改变定义域。')
          value = product(value, poly([other.d], other.c[0]))
        }
      }
      return value
    }
    function expression() {
      let value = term()
      while (['+', '-'].includes(tokens[i])) {
        const sign = tokens[i++] === '-' ? -1n : 1n
        value = sum(value, term(), sign)
      }
      return value
    }
    const result = expression()
    if (i !== tokens.length) throw Error('请检查多余的字符和括号，乘法请写 *。')
    return result
  }
  function format(p) {
    const parts = []
    for (let n = p.c.length - 1; n >= 0; n--) {
      const coeff = p.c[n]
      if (!coeff) continue
      const common = gcd(coeff, p.d)
      const a = abs(coeff) / common,
        b = p.d / common
      const sign = coeff < 0n ? (parts.length ? ' − ' : '−') : parts.length ? ' + ' : ''
      const ratio = a + (b === 1n ? '' : '/' + b)
      const variable = n > 1 ? 'x^' + n : n ? 'x' : ''
      parts.push(sign + (n && a === b ? '' : ratio + (n ? '*' : '')) + variable)
    }
    return parts.join('') || '0'
  }
  const evalAt = (p, x) => poly([p.c.reduceRight((value, v) => value * x + v, 0n)], p.d)
  const a = parse(left)
  // The loopback server reuses the same exact parser to provide a
  // deterministic calculation alongside a tutor's derivative explanation.
  if (atPoint !== undefined) {
    const x = parse(atPoint)
    if (x.c.length !== 1) throw Error('求导点必须是常数。')
    const derivative = poly(a.c.length === 1 ? [0n] : a.c.slice(1).map((v, i) => v * BigInt(i + 1)), a.d)
    const value = derivative.c.reduceRight(
      (acc, v) => sum(product(acc, x), poly([v], derivative.d)),
      poly([0n]),
    )
    return { f: format(a), derivative: format(derivative), point: format(x), value: format(value) }
  }
  const b = parse(right)
  const diff = sum(a, b, -1n)
  const result = {
    equivalent: diff.c.every((v) => !v),
    difference: format(diff),
    normalized: [format(a), format(b)],
  }
  if (!result.equivalent) {
    // A nonzero degree-d polynomial cannot vanish at d+1 distinct integers.
    for (let i = 0; i < diff.c.length; i++) {
      const x = BigInt(i % 2 ? Math.ceil(i / 2) : -i / 2)
      if (evalAt(diff, x).c[0] !== 0n) {
        result.example = { x: String(x), left: format(evalAt(a, x)), right: format(evalAt(b, x)) }
        break
      }
    }
  }
  return result
}

function wantsHint(question) {
  return (
    /提示|不(?:要|给).*答案|别.*答案|独立作答|考考我|自行求解|自[己主]作答|不给结果|不要直接.*算|别.*结果|不要.*结果|hint|no answer/i.test(
      question,
    ) &&
    !/(?:无须|无需|不用|不需要|不要|不想要|别)(?:再给我|给我|再)?提示|(?:do not|no) hints?/i.test(question)
  )
}

function derivativeEvidence(q) {
  // Only claim a result when both a polynomial and a numeric evaluation
  // point can be read unambiguously. Never parse a prefix of a longer formula.
  if (
    !/导数|求导|切线|斜率|微分|f['′’]|derivative/i.test(q) ||
    /二阶|高阶|二次导|反函数|偏导|f['′’]{2}/i.test(q)
  )
    return ''
  const s = q
    .replace(/²/g, '^2')
    .replace(/³/g, '^3')
    .normalize('NFKC')
    .replace(/−/g, '-')
    .replace(/×/g, '*')
    .replace(/÷/g, '/')
    .replace(/[′’]/g, "'")
  const assignments = Array.from(
    s.matchAll(
      /\bf\s*\(\s*x\s*\)\s*=\s*([0-9x()*+.\s^/-]{1,140})(?=$|[,;。!?，、]|时|在|求|的|为何|为什么|请|若|那么)/gi,
    ),
  )
  if (assignments.length !== 1) return ''
  const f = assignments[0][1].trim().toLowerCase()
  if (/\d\s*x/.test(f) && f.includes('/')) return ''
  const points = [...s.matchAll(/\bf\s*'\s*\(\s*([+-]?(?:\d+(?:\.\d+)?|\.\d+))\s*\)/gi)].map((m) => m[1])
  points.push(
    ...[
      ...s.matchAll(
        /\bx\s*=\s*([+-]?(?:\d+(?:\.\d+)?|\.\d+))(?=\s*(?:$|[,;。!?，、]|时|处|求|的|为何|为什么|请|若|那么|点))/gi,
      ),
    ].map((m) => m[1]),
  )
  if (new Set(points).size !== 1) return ''
  try {
    const formula = f.replace(/(\d)\s*x/g, '$1*x')
    const r = verifyPolynomial(formula, undefined, points[0])
    const evidence =
      '按多项式幂法则和有理数运算核对。f(x) = ' +
      r.f +
      '，f′(x) = ' +
      r.derivative +
      '，f′(' +
      r.point +
      ') = ' +
      r.value
    return evidence.length <= 480 ? evidence : ''
  } catch {
    return ''
  }
}

// Ground finite, zero-origin discrete convolutions separately from the LLM.
// Only accept explicit integer lists, with all products and sums exact.
// Do not infer input data from a previous generated answer.
function computation(p) {
  const q = p.question
  if (wantsHint(q)) return ''
  const derivative = derivativeEvidence(q)
  if (derivative) return derivative
  const follow = /(?:接着|上(?:面|题|一|次)|刚才|那么|同(?:样|一)|再算|继续|呢|那.*[yY]\[)/.test(q)
  const previous = follow
    ? (p.history || [])
        .slice(-8)
        .filter((t) => t.role === 'user')
        .slice(-1)[0]?.content || ''
    : ''
  const source = (previous + '\n' + q)
    .normalize('NFKC')
    .replace(/−/g, '-')
    .replace(/【/g, '[')
    .replace(/】/g, ']')
  if (
    !/(?:卷积|convol)/i.test(source + ' ' + (p.topic || '')) ||
    /循环|圆周|周期|相关|循环移位|圆卷积|从\s*[+-]?[1-9]|负下标|首项下标|起始下标|非零起点|下标为负|不从|不是从|原点在|移位后|correlation|circular/i.test(
      source,
    )
  )
    return ''
  const assignments = Array.from(
    source.matchAll(/\b([xh])(?:\s*[\[(]\s*[nk]\s*[\])])?\s*(?:=|为|是)\s*[\[{]([^\]}]{1,180})[\]}]/gi),
  )
  const lists = {}
  for (const item of assignments) {
    const parts = item[2].trim().split(/(?:\s*,\s*|\s+)/)
    if (parts.length > 16 || !parts.every((x) => /^[+-]?\d{1,5}$/.test(x))) return ''
    lists[item[1].toLowerCase()] = parts.map(Number)
  }
  if (!lists.x || !lists.h) return ''
  const { x, h } = lists
  const query = q.normalize('NFKC').replace(/−/g, '-')
  const requested = Array.from(query.matchAll(/\by\s*\[\s*([+-]?\d{1,3})\s*\]/gi), (m) => Number(m[1]))
  const target = requested.length ? [...new Set(requested)].slice(0, 3) : []
  const results = Array.from({ length: x.length + h.length - 1 }, (_, n) =>
    x.reduce((y, v, k) => y + v * (h[n - k] || 0), 0),
  )
  const atom = (v) => (v < 0 ? '(' + v + ')' : String(v))
  const expansion = target
    .map((n) => {
      const terms = [],
        indices = []
      for (let k = 0; k < x.length; k++) {
        if (n - k < 0 || n - k >= h.length) continue
        indices.push('x[' + k + ']×h[' + (n - k) + ']')
        terms.push(atom(x[k]) + '×' + atom(h[n - k]))
      }
      return (
        'y[' +
        n +
        '] = ' +
        (terms.length ? indices.join(' + ') + ' = ' + terms.join(' + ') + ' = ' : '') +
        (results[n] || 0)
      )
    })
    .join('；')
  const fact =
    '按两序列均从下标 0 开始、区间外补零的线性卷积计算。x = [' +
    x.join(', ') +
    ']，h = [' +
    h.join(', ') +
    ']。'
  return fact + (expansion && expansion.length < 600 ? expansion : 'y = [' + results.join(', ') + ']')
}

if (typeof module !== 'undefined') module.exports = { verifyPolynomial, computation }

export {computation}
