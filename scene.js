// A course-independent, declarative plotting surface. Input text is never executed.
;(() => {
  'use strict'
  const fail = (message) => {
    throw new Error(message)
  }
  const own = (o, key) => Object.prototype.hasOwnProperty.call(o, key)
  const finite = Number.isFinite,
    bounded = (n) => finite(n) && Math.abs(n) <= 1e100
  const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n))
  const html = (value) =>
    String(value ?? '').replace(
      /[&<>"']/g,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
    )
  const validKey = (key) =>
    typeof key === 'string' &&
    /^[A-Za-z][A-Za-z0-9_]{0,23}$/.test(key) &&
    !['constructor', 'prototype', 'toString', 'valueOf'].includes(key)
  const constants = { pi: Math.PI, e: Math.E }
  const unary = {
    sin: Math.sin,
    cos: Math.cos,
    tan: (v) => (Math.abs(Math.cos(v)) < 1e-14 ? NaN : Math.tan(v)),
    asin: Math.asin,
    acos: Math.acos,
    atan: Math.atan,
    exp: Math.exp,
    sqrt: Math.sqrt,
    cbrt: Math.cbrt,
    abs: Math.abs,
    log: Math.log,
    ln: Math.log,
    log10: Math.log10,
    log2: Math.log2,
    floor: Math.floor,
    ceil: Math.ceil,
    round: (n) => roundDecimal(n, 0),
    sign: Math.sign,
    sinh: Math.sinh,
    cosh: Math.cosh,
    tanh: Math.tanh,
  }
  const binary = {
    min: Math.min,
    max: Math.max,
    atan2: (a, b) => (a === 0 && b === 0 ? NaN : Math.atan2(a, b)),
    hypot: Math.hypot,
    pow: (a, b) => a ** b,
    '+': (a, b) => a + b,
    '-': (a, b) => a - b,
    '*': (a, b) => a * b,
    '/': (a, b) => a / b,
    '%': (a, b) => a % b,
    '^': (a, b) => a ** b,
    '<': (a, b) => +(a < b),
    '>': (a, b) => +(a > b),
    '==': (a, b) => +(a === b),
    '!=': (a, b) => +(a !== b),
    '<=': (a, b) => +(a <= b),
    '>=': (a, b) => +(a >= b),
  }
  const numeric = new Set(['sum', 'diff', 'integral'])
  const special = (key) =>
    own(constants, key) || own(unary, key) || own(binary, key) || numeric.has(key) || key === 'if'
  const numberOrNull = (v) => (finite(v) ? v : null)

  // Decimal half ties go away from zero. Shift the decimal point in the
  // written value, since 1.005 * 100 is already below 100.5 in binary.
  function roundDecimal(n, k) {
    if (!finite(n) || !Number.isInteger(k) || Math.abs(k) > 340) return NaN
    const shift = (x, d) => {
      const [m, e = '0'] = String(x).split('e')
      return Number(m + 'e' + (Number(e) + d))
    }
    const q = shift(Math.abs(n), k)
    if (!finite(q)) return n
    const result = shift(Math.round(q), -k)
    return !finite(result) ? NaN : result === 0 ? 0 : Math.sign(n) * result
  }

  // Carry exact rational multiples of 1 or pi through literal subexpressions.
  // This happens only while parsing, never per sample. A small magnitude alone
  // cannot establish zero, especially when the unit is farads or seconds.
  const maxInteger = 10n ** 300n
  function literal(value, n, d = 1n, pi = 0) {
    const fn = () => value
    if (!finite(value) || !d || pi < 0 || pi > 1) return fn
    if (d < 0n) {
      d = -d
      n = -n
    }
    if (!n) {
      d = 1n
      pi = 0
    }
    if (n && value === 0) {
      // Distinguish cancellation of a representable residue from underflow.
      const recovered = Number(n) / Number(d)
      value = finite(recovered) && recovered !== 0 ? recovered * (pi ? Math.PI : 1) : NaN
    }
    if (n > maxInteger || n < -maxInteger || d > maxInteger) return fn
    fn.exact = { n, d, pi }
    if (pi === 0 && BigInt(Number(n)) === n && BigInt(Number(d)) === d) value = Number(n) / Number(d)
    return fn
  }
  function decimalLiteral(key, value) {
    if (value === 0) return literal(0, 0n)
    const [m, e = '0'] = key.split(/[eE]/),
      k = Number(e) - (m.split('.')[1]?.length || 0)
    if (Math.abs(k) > 300) return () => value
    const n = BigInt(m.replace('.', ''))
    return literal(value, k > 0 ? n * 10n ** BigInt(k) : n, k < 0 ? 10n ** BigInt(-k) : 1n)
  }
  function constantPair(op, a, b) {
    const x = a.exact,
      y = b.exact,
      v = binary[op](a(), b())
    if (!finite(v)) return
    if (op === '*') return literal(v, x.n * y.n, x.d * y.d, x.pi + y.pi)
    if (op === '/') return literal(v, x.n * y.d, x.d * y.n, x.pi - y.pi)
    if ((op === '+' || op === '-') && (x.pi === y.pi || !x.n || !y.n))
      return literal(v, x.n * y.d + (op === '+' ? y.n : -y.n) * x.d, x.d * y.d, x.pi || y.pi)
    if ((op === '^' || op === 'pow') && x.n && v === 0) return () => NaN
    if ((op === '^' || op === 'pow') && !x.pi && !y.pi && y.d === 1n && y.n >= -16n && y.n <= 16n)
      return y.n < 0n ? literal(v, x.d ** -y.n, x.n ** -y.n) : literal(v, x.n ** y.n, x.d ** y.n)
  }
  // Store exact quarter turns separately from small measured phase offsets.
  // Evaluating pi + x first can erase both the magnitude and the sign of x.
  function quarterTurns(f) {
    const x = f.exact
    if (x?.pi && (2n * x.n) % x.d === 0n) return (2n * x.n) / x.d
  }
  function phaseTrig(key, q, sign, offset) {
    const phase = Number(((q % 4n) + 4n) % 4n)
    const parts = (x) => {
      const s = Math.sin(x),
        c = Math.cos(x)
      if (phase === 0) return [s, c]
      if (phase === 1) return [c, -s]
      if (phase === 2) return [-s, -c]
      return [-c, s]
    }
    const read = (s, c) => (key === 'sin' ? s : key === 'cos' ? c : Math.abs(c) < 1e-14 ? NaN : s / c)
    const fn = (v, t) => {
      const x = sign * offset(v, t)
      if (!finite(x)) return NaN
      const y = read(...parts(x))
      return y === 0 ? 0 : y
    }
    if (offset.dual)
      fn.dual = (v, t) => {
        const [x, d] = offset.dual(v, t),
          [s, c] = parts(sign * x)
        const y = read(s, c)
        return [y, (key === 'sin' ? c : key === 'cos' ? -s : 1 + y * y) * sign * d]
      }
    return fn
  }
  function exactTrig(key, x) {
    if (!x?.pi) return
    if (key === 'tan' && (4n * x.n) % x.d === 0n) {
      const phase = ((((4n * x.n) / x.d) % 4n) + 4n) % 4n
      if (phase === 2n) return () => NaN
      const n = phase > 2n ? phase - 4n : phase
      return literal(Number(n), n)
    }
    if ((key === 'sin' || key === 'cos') && (6n * x.n) % x.d === 0n) {
      // Reduce to sin(k*pi/6) in the first quadrant, retaining only
      // rational values. Reduce remaining angles before numerical evaluation.
      const k = ((((6n * x.n) / x.d + (key === 'cos' ? 3n : 0n)) % 12n) + 12n) % 12n
      const i = k % 6n,
        j = i > 3n ? 6n - i : i
      if (j !== 2n) {
        const n = (k >= 6n ? -1n : 1n) * (j === 3n ? 2n : j)
        return literal(Number(n) / 2, n, 2n)
      }
    }
    const q = (2n * x.n + (x.n < 0n ? -1n : 1n) * (x.d / 2n)) / x.d
    const remainder = (Number(2n * x.n - q * x.d) / Number(x.d)) * (Math.PI / 2)
    const value = phaseTrig(key, q, 1, () => remainder)()
    return () => value
  }

  function sum(f, a, b) {
    if (!Number.isSafeInteger(a) || !Number.isSafeInteger(b) || b - a >= 4096) return NaN
    let result = 0,
      correction = 0
    for (let n = a; n <= b; n++) {
      // Neumaier compensation also retains small terms when the next
      // summand is larger in magnitude than the current partial sum.
      const value = f(n),
        next = result + value
      correction += Math.abs(result) >= Math.abs(value) ? result - next + value : value - next + result
      result = next
    }
    return result + correction
  }

  // For smooth expressions propagate [value, d/dt] once through the same
  // parser. No second grammar or generated code. Subtracting large, nearly
  // equal function values can otherwise turn a genuine slope into zero.
  const unarySlope = {
    sin: Math.cos,
    cos: (x) => -Math.sin(x),
    tan: (x) => 1 / Math.cos(x) ** 2,
    asin: (x) => 1 / Math.sqrt(1 - x * x),
    acos: (x) => -1 / Math.sqrt(1 - x * x),
    atan: (x) => 1 / (1 + x * x),
    exp: Math.exp,
    sqrt: (x) => 0.5 / Math.sqrt(x),
    cbrt: (x) => 1 / (3 * Math.cbrt(x) ** 2),
    log: (x) => 1 / x,
    ln: (x) => 1 / x,
    log10: (x) => 1 / (x * Math.LN10),
    log2: (x) => 1 / (x * Math.LN2),
    sinh: Math.cosh,
    cosh: Math.sinh,
    tanh: (x) => 1 / Math.cosh(x) ** 2,
    abs: (x) => (x === 0 ? NaN : Math.sign(x)),
  }
  function dual(fn, v, t) {
    return fn.dual ? fn.dual(v, t) : [fn(v, t), 0]
  }
  function slopePair(op, a, b, v, t) {
    const [x, dx] = dual(a, v, t),
      [y, dy] = dual(b, v, t)
    if (![x, dx, y, dy].every(finite)) return [NaN, NaN]
    const z = binary[op](x, y)
    let d = NaN
    switch (op) {
      case '+':
        d = dx + dy
        break
      case '-':
        d = dx - dy
        break
      case '*':
        d = dx * y + x * dy
        break
      case '/':
        d = (dx - z * dy) / y
        break
      case 'pow':
      case '^':
        if (!b.dual) d = y === 0 ? 0 : y * x ** (y - 1) * dx
        else if (x > 0) d = z * (dy * Math.log(x) + (y * dx) / x)
        break
      case 'hypot':
        d = (x / z) * dx + (y / z) * dy
        break
      case 'atan2': {
        const r = Math.hypot(x, y)
        if (x !== 0 || y > 0) d = ((y / r) * dx - (x / r) * dy) / r
        break
      }
      case 'min':
      case 'max':
        if (x !== y) d = x === z ? dx : dy
        break
    }
    return [z, d]
  }
  // At branch points and for non-smooth operators use one-sided
  // estimates. Refuse unresolved cancellation rather than grade a guess.
  function diff(f, x) {
    const h = Math.cbrt(Number.EPSILON) * Math.max(1, Math.abs(x))
    const y = f(x),
      r1 = f(x + h),
      r2 = f(x + 2 * h),
      l1 = f(x - h),
      l2 = f(x - 2 * h)
    const right = (4 * (r1 - y) - (r2 - y)) / (2 * h),
      left = (4 * (y - l1) - (y - l2)) / (2 * h)
    const coarse = (r2 - l2) / (4 * h),
      fine = (r1 - l1) / (2 * h)
    if (Number.EPSILON * Math.abs(y) > 1e-6 * h * (1 + Math.abs(fine))) return NaN
    if (Math.abs(coarse - fine) > 1e-4 * (1 + Math.abs(fine))) return NaN
    if (Math.abs(right - left) > 2e-5 * (1 + Math.abs(left) + Math.abs(right))) return NaN
    return (right + left) / 2
  }

  // Composite, adaptive Simpson estimates with an independent non-midpoint check.
  // Return undefined outside the finite sampling budget rather than claiming convergence.
  function integral(f, a, b, pivots) {
    if (a === b) return finite(f(a)) ? 0 : NaN
    if (a > b) return -integral(f, b, a, pivots)
    let budget = 2800
    function segment(l, r, fl, fm, fr, s, tol, depth) {
      if (--budget < 0 || !finite(s)) return NaN
      const m = (l + r) / 2,
        u = f((l + m) / 2),
        v = f((m + r) / 2),
        h = (r - l) / 12
      const first = h * (fl + 4 * u + fm),
        last = h * (fm + 4 * v + fr)
      const delta = first + last - s
      if (!finite(delta)) return NaN
      if (Math.abs(delta) <= 15 * tol) {
        const check = f(l + (r - l) * 0.38196601125)
        if (!finite(check)) return NaN
        // Avoid accepting coincidentally constant samples of a fast oscillation.
        const lo = Math.min(fl, fm, fr, u, v),
          hi = Math.max(fl, fm, fr, u, v)
        if (check >= lo - 0.05 * (hi - lo) - tol && check <= hi + 0.05 * (hi - lo) + tol)
          return first + last + delta / 15
      }
      if (depth === 0) return NaN
      const next = Math.max(tol / 2, 1e-13)
      const left = segment(l, m, fl, u, fm, first, next, depth - 1)
      return finite(left) ? left + segment(m, r, fm, v, fr, last, next, depth - 1) : NaN
    }
    // Off-grid, narrow peaks may otherwise be mistaken for a zero
    // integrand. Also split at explicitly supplied offsets in the body.
    const marks = new Set([a, b])
    for (let i = 1; i < 12; i++) marks.add(a + ((b - a) * i) / 12)
    for (const p of pivots) {
      if (p > a && p < b) marks.add(p)
      if (-p > a && -p < b) marks.add(-p)
    }
    const edges = [...marks].sort((l, r) => l - r)
    let result = 0
    for (let i = 1; i < edges.length; i++) {
      const l = edges[i - 1],
        r = edges[i]
      const fl = f(l),
        fm = f((l + r) / 2),
        fr = f(r),
        s = ((r - l) * (fl + 4 * fm + fr)) / 6
      result += segment(l, r, fl, fm, fr, s, 2e-10 * (12 / (edges.length - 1) + Math.abs(s)), 28)
      if (!finite(result)) return NaN
    }
    return result
  }

  // Approximate scalar-operation budgets, shared across the curves of one frame.
  // The parser also folds repeated finite sums/integrals whose bodies do not use x.
  let work = null
  const limitReached = Symbol('work')
  const budget = (left) => ({ left, exhausted: false })
  function compile(source, variables, axes = ['x'], references) {
    if (
      typeof source !== 'string' ||
      !source.trim() ||
      source.length > 500 ||
      source.endsWith('…（算式过长，请拆分后再计算）')
    )
      fail('表达式须为 1 到 500 个字符的字符串，请检查或拆分算式。')
    const expr = source
      .replace(/π/g, 'pi')
      .replace(/−/g, '-')
      .replace(/[×·]/g, '*')
      .replace(/÷/g, '/')
      .replace(/²/g, '^2')
      .replace(/³/g, '^3')
      .replace(/\*\*/g, '^')
    const pattern =
      /\s+|(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?|[A-Za-z][A-Za-z0-9_]*|<=|>=|==|!=|[+\-*/^%<>() ,]/y
    const tokens = []
    for (let p = 0; p < expr.length;) {
      pattern.lastIndex = p
      const match = pattern.exec(expr)
      if (!match) fail('表达式第 ' + (p + 1) + ' 位含不支持的字符。')
      if (match[0].trim()) tokens.push(match[0])
      if (tokens.length > 180) fail('表达式过长，请拆成多条表达式。')
      p = pattern.lastIndex
    }
    let pos = 0,
      scope = 0,
      cost = 0
    const estimates = []
    const peek = () => tokens[pos]
    function requireToken(t) {
      if (tokens[pos++] !== t) fail('表达式缺少 ' + t + '。')
    }
    const check = (n) => (finite(n) ? n : NaN)
    const pair = (op, a, b) => {
      if (a.exact && b.exact) {
        const constant = constantPair(op, a, b)
        if (constant) return constant
      }
      const fn = (v, t) => {
        const l = a(v, t),
          r = b(v, t)
        return finite(l) && finite(r) ? check(binary[op](l, r)) : NaN
      }
      if (op === '+' || op === '-') {
        const left = quarterTurns(a),
          right = quarterTurns(b)
        if (left !== undefined) fn.rotation = [left, op === '-' ? -1 : 1, b]
        else if (right !== undefined) fn.rotation = [op === '-' ? -right : right, 1, a]
      }
      if (scope === 2 && (a.dual || b.dual)) fn.dual = (v, t) => slopePair(op, a, b, v, t)
      return fn
    }
    function branch(fn, ...inputs) {
      if (scope === 2 && inputs.some((a) => a.dual)) fn.dual = () => [NaN, NaN]
      return fn
    }
    function atom() {
      const key = tokens[pos++]
      if (!key) fail('表达式意外结束。')
      if (key === '(') {
        const n = comparison()
        requireToken(')')
        return n
      }
      if (!Number.isNaN(Number(key))) {
        const value = Number(key)
        if (!finite(value) || (value === 0 && /[1-9]/.test(key.split(/[eE]/)[0])))
          fail('常数超出可表示范围。')
        return decimalLiteral(key, value)
      }
      if (key === 'pi') return literal(Math.PI, 1n, 1n, 1)
      if (own(constants, key)) return () => constants[key]
      if (key === 't' && scope) {
        const local = (v, t) => t
        if (scope === 2) local.dual = (v, t) => [t, 1]
        return local
      }
      if (variables.has(key)) {
        references?.add(key)
        return (v) => check(v[key])
      }
      if (!special(key) || !validKey(key)) fail('未知变量或函数「' + key + '」。乘法请显式写 *。')
      requireToken('(')
      if (numeric.has(key)) {
        if (scope || ++cost > 3) fail('数值运算不支持嵌套，每个表达式最多三处。')
        const start = pos,
          calls = cost
        scope = key === 'diff' ? 2 : 1
        const body = comparison()
        scope = 0
        const dependencies = [
          ...new Set(tokens.slice(start, pos).filter((k) => k !== 't' && variables.has(k))),
        ]
        const offsets =
          key === 'integral'
            ? [
                0,
                ...new Set(
                  tokens
                    .slice(start, pos)
                    .map((k) => (own(constants, k) ? constants[k] : Number(k)))
                    .filter(finite),
                ),
              ]
            : []
        const changesWithX = axes.some((name) => dependencies.includes(name))
        const size = Math.max(1, pos - start)
        requireToken(',')
        const left = comparison()
        let right
        if (key !== 'diff') {
          requireToken(',')
          right = comparison()
        }
        requireToken(')')
        if (cost !== calls) fail('数值运算的边界不可嵌套另一数值运算。')
        let stamp, previous
        const dependent = changesWithX || axes.some((name) => tokens.slice(start, pos).includes(name))
        if (dependent)
          estimates.push(
            (v) =>
              size * (key === 'diff' ? 6 : key === 'integral' ? 220 : clamp(right(v) - left(v) + 1, 1, 4096)),
          )
        return (v, t) => {
          const lo = left(v, t),
            hi = right ? right(v, t) : 0
          if (!finite(lo) || !finite(hi)) return NaN
          const signature = changesWithX ? null : [lo, hi, ...dependencies.map((k) => v[k])].join('/')
          if (signature !== null && stamp === signature) return previous
          const f = (z) => {
            if (work && (work.left -= size) < 0) {
              work.exhausted = true
              throw limitReached
            }
            return body(v, z)
          }
          let result
          if (key === 'diff') {
            if (work && (work.left -= size) < 0) {
              work.exhausted = true
              throw limitReached
            }
            const [value, slope] = dual(body, v, lo)
            result = finite(value) && finite(slope) ? slope : diff(f, lo)
          } else
            result = check(
              key === 'sum'
                ? sum(f, lo, hi)
                : integral(f, lo, hi, [...offsets, ...dependencies.map((k) => v[k])]),
            )
          if (signature !== null) {
            stamp = signature
            previous = result
          }
          return result
        }
      }
      const a = comparison()
      if (key === 'round' && peek() === ',') {
        pos++
        const places = comparison()
        requireToken(')')
        return branch(
          (v, t) => {
            const n = a(v, t),
              k = places(v, t)
            return Math.abs(k) <= 15 ? roundDecimal(n, k) : NaN
          },
          a,
          places,
        )
      }
      if (own(unary, key)) {
        requireToken(')')
        if (key === 'sin' || key === 'cos' || key === 'tan') {
          const exact = exactTrig(key, a.exact)
          if (exact) return exact
          if (a.rotation) return phaseTrig(key, ...a.rotation)
        }
        if (key === 'exp' && a.exact && Math.exp(a()) === 0) return () => NaN
        const fn = (v, t) => {
          const x = a(v, t)
          return finite(x) ? check(unary[key](x)) : NaN
        }
        if (scope === 2 && a.dual)
          fn.dual = (v, t) => {
            const [x, d] = a.dual(v, t)
            if (!finite(x) || !finite(d) || !own(unarySlope, key)) return [NaN, NaN]
            return [unary[key](x), unarySlope[key](x) * d]
          }
        return fn
      }
      requireToken(',')
      const b = comparison()
      if (key === 'if') {
        requireToken(',')
        const c = comparison()
        requireToken(')')
        return branch(
          (v, t) => {
            const cond = a(v, t)
            return finite(cond) ? (cond ? b : c)(v, t) : NaN
          },
          a,
          b,
          c,
        )
      }
      requireToken(')')
      return pair(key, a, b)
    }
    function power() {
      const a = atom()
      if (peek() !== '^') return a
      pos++
      return pair('^', a, signed())
    }
    function signed() {
      if (peek() === '-' || peek() === '+') {
        const sign = tokens[pos++] === '-' ? -1 : 1,
          n = signed()
        return sign < 0 ? pair('*', literal(-1, -1n), n) : n
      }
      return power()
    }
    function product() {
      let n = signed()
      while (['*', '/', '%'].includes(peek())) n = pair(tokens[pos++], n, signed())
      return n
    }
    function add() {
      let n = product()
      while (['+', '-'].includes(peek())) n = pair(tokens[pos++], n, product())
      return n
    }
    function comparison() {
      let n = add()
      if (['<', '>', '<=', '>=', '==', '!='].includes(peek())) n = pair(tokens[pos++], n, add())
      return n
    }
    const result = comparison()
    if (pos !== tokens.length) fail('未识别的表达式片段「' + peek() + '」。乘法请显式写 *。')
    return {
      run(v) {
        try {
          return result(v)
        } catch (error) {
          if (error === limitReached) return NaN
          throw error
        }
      },
      size: tokens.length,
      cost: estimates.length,
      estimate: (v) => estimates.reduce((s, f) => s + (f(v) || 0), 0),
    }
  }

  function evaluate(expression, variables = {}) {
    if (!variables || typeof variables !== 'object' || Array.isArray(variables)) fail('变量须为键值对象。')
    const names = Object.keys(variables)
    if (names.some((k) => !validKey(k) || special(k))) fail('变量名重复、非法或使用了保留字。')
    return numberOrNull(compile(expression, new Set(names)).run(variables))
  }
  function prepare(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) fail('图形定义须为对象。')
    const string = (v, key, max = 80, empty = false) => {
      if (typeof v !== 'string' || (!empty && !v.trim()) || v.length > max)
        fail(key + '须为长度不超过 ' + max + ' 的文本。')
      return v.trim()
    }
    const array = (key, limit, callback) => {
      const a = raw[key] === undefined ? [] : raw[key]
      if (!Array.isArray(a) || a.length > limit) fail(key + ' 须为不超过 ' + limit + ' 项的数组。')
      return a.map((v, i) => {
        if (!v || typeof v !== 'object' || Array.isArray(v)) fail(key + ' 第 ' + (i + 1) + ' 项不是对象。')
        try {
          return callback(v, i)
        } catch (err) {
          fail(key + ' 第 ' + (i + 1) + ' 项，' + err.message)
        }
      })
    }
    const { xMin, xMax, yMin, yMax } = raw
    if (!bounded(xMin) || !bounded(xMax) || xMax <= xMin) fail('横轴范围需是递增的有限数。')
    if (
      (yMin !== undefined && !bounded(yMin)) ||
      (yMax !== undefined && !bounded(yMax)) ||
      (yMin !== undefined && yMax !== undefined && yMax <= yMin)
    )
      fail('纵轴范围无效。')
    const names = new Set(['x']),
      label = (v) => string(v.label, '名称'),
      unit = (v) => string(v.unit ?? '', '单位', 32, true)
    const formulas = new Map(),
      references = new Set()
    const imported = (expr, scope, axes) => compile(expr, scope, axes, references)
    const formula = (expr) => {
      if (!formulas.has(expr)) formulas.set(expr, imported(expr, names))
      return formulas.get(expr)
    }
    const params = array('params', 16, (v) => {
      const { key, min, max, step, value } = v
      if (!validKey(key) || special(key) || names.has(key))
        fail('参数名应为唯一的英文字母开头的标识符，不能与 x、常数或函数重名。')
      if (
        ![min, max, step, value].every(bounded) ||
        min >= max ||
        step <= 0 ||
        step > max - min ||
        value < min ||
        value > max ||
        (max - min) / step > 1e9
      )
        fail('参数范围、步长或初值无效。')
      names.add(key)
      return { key, min, max, step, value, label: label(v), unit: unit(v) }
    })
    const style = (v, choices) => {
      if (v.style !== undefined && !choices.includes(v.style))
        fail('样式应为 ' + choices.join('、') + ' 之一。')
      return v.style || 'line'
    }
    const gridNames = new Set(params.map((v) => v.key))
    const curves = array('curves', 12, (v) => {
      const discrete = v.style === 'stem' || v.style === 'bars'
      if (v.spacing != null && !discrete) fail('只有离散图形支持采样间隔。')
      const grid = v.spacing != null ? imported(v.spacing, gridNames) : null
      if (grid) {
        const value = grid.run(Object.fromEntries(params.map((p) => [p.key, p.value])))
        if (!bounded(value) || value <= 0) fail('采样间隔须为有限正数。')
      }
      return {
        label: label(v),
        style: style(v, ['line', 'area', 'bars', 'stem']),
        expr: v.expr,
        ...formula(v.expr),
        integers: discrete,
        ...(grid ? { grid, spacing: v.spacing } : {}),
      }
    })
    const pathNames = new Set([...params.map((p) => p.key), 't'])
    const fieldNames = new Set([...names, 'y'])
    const paths = array('paths', 6, (v) => {
      if (names.has('t') || names.has('y')) fail('轨迹自变量 t 和坐标 y 不能与同名参数共用。')
      if (!bounded(v.min) || !bounded(v.max) || v.min >= v.max) fail('轨迹 min、max 须为递增的有限数。')
      return {
        label: label(v),
        min: v.min,
        max: v.max,
        exprX: v.x,
        exprY: v.y,
        x: imported(v.x, pathNames, ['t']),
        y: imported(v.y, pathNames, ['t']),
      }
    })
    const fields = array('fields', 3, (v) => {
      if (names.has('y')) fail('矢量场坐标 y 不能与同名参数共用。')
      if (!bounded(yMin) || !bounded(yMax)) fail('矢量场须同时设置 yMin 和 yMax。')
      return {
        label: label(v),
        exprU: v.u,
        exprV: v.v,
        u: imported(v.u, fieldNames, ['x', 'y']),
        v: imported(v.v, fieldNames, ['x', 'y']),
      }
    })
    let surface = null
    if (raw.surface !== undefined) {
      const s = raw.surface
      if (!s || typeof s !== 'object' || Array.isArray(s)) fail('surface 需提供曲面表达式与 z 轴名称。')
      if (fields.length || paths.length || curves.length || raw.shapes?.length || raw.series?.length)
        fail('曲面使用独立坐标系，请将其他图形放在另外一个图中。')
      if (names.has('y') || names.has('z')) fail('曲面坐标 y、z 不能与同名参数共用。')
      if (!bounded(yMin) || !bounded(yMax)) fail('曲面须同时提供 yMin 与 yMax。')
      surface = {
        expr: s.expr,
        zLabel: string(s.zLabel, 'z 轴名称'),
        ...imported(s.expr, fieldNames, ['x', 'y']),
      }
      names.add('y')
      names.add('z')
    }
    let ode = null
    if (raw.ode !== undefined) {
      if (surface || paths.length || fields.length)
        fail('初值问题使用时间轴，请和曲面、参数轨迹、向量场分开绘制。')
      const list = raw.ode?.states
      if (!Array.isArray(list) || list.length < 1 || list.length > 4) fail('初值问题需要 1 至 4 个状态。')
      const par = new Set(params.map((p) => p.key))
      const states = list.map((s, i) => {
        if (!s || typeof s !== 'object' || !validKey(s.key) || special(s.key) || names.has(s.key))
          fail('第 ' + (i + 1) + ' 个状态名必须唯一，且不得与 x、参数、函数或常数重名。')
        names.add(s.key)
        return { key: s.key, label: label(s), initialExpr: s.initial, rateExpr: s.rate }
      })
      for (const s of states) {
        try {
          s.initial = imported(s.initialExpr, par, [])
          s.rate = imported(s.rateExpr, names, ['x', ...states.map((v) => v.key)])
        } catch (error) {
          fail('状态 ' + s.key + ' 的方程无效。' + error.message)
        }
      }
      ode = { states }
    }
    if (paths.length) names.add('t')
    if (fields.length || paths.length) names.add('y')
    const metricLabels = new Set()
    const metrics = array('metrics', 16, (v) => {
      const name = label(v)
      if (metricLabels.has(name) || ['__proto__', 'constructor', 'prototype'].includes(name))
        fail('指标名称重复或无效。')
      metricLabels.add(name)
      return { label: name, expr: v.expr, unit: unit(v), ...formula(v.expr) }
    })
    const shapes = array('shapes', 100, (v) => {
      if (!['point', 'arrow', 'line', 'circle', 'rect', 'label'].includes(v.kind)) fail('图元类型无效。')
      const fields = ['x', 'y']
      if (['arrow', 'line', 'rect'].includes(v.kind)) fields.push('x2', 'y2')
      if (v.kind === 'circle') fields.push('r')
      return {
        kind: v.kind,
        label: v.kind === 'label' ? label(v) : string(v.label ?? '', '图元名称', 80, true),
        fields: fields.map((key) => [key, formula(v[key]).run]),
      }
    })
    let pointCount = 0
    const series = array('series', 12, (v) => {
      if (!Array.isArray(v.points) || !v.points.length || (pointCount += v.points.length) > 15000)
        fail('序列不得为空，总计最多 15000 个点。')
      const points = v.points.map((p) => {
        if (!Array.isArray(p) || p.length !== 2 || !p.every(bounded))
          fail('序列点须为 [横坐标, 纵坐标] 数值对。')
        return [p[0], p[1]]
      })
      return { label: label(v), points, style: style(v, ['line', 'scatter', 'bars']) }
    })
    if (
      !ode &&
      !surface &&
      !curves.length &&
      !paths.length &&
      !fields.length &&
      !series.length &&
      !shapes.length &&
      !metrics.length
    )
      fail('请至少提供一条曲线、一组数据、一个图元或一个指标。')
    if (raw.equal !== undefined && typeof raw.equal !== 'boolean')
      fail('equal 等比例开关只能设为 true 或 false。')
    // Count only free references in parsed expressions. A summation index
    // named t must not make an unrelated parameter t appear operational.
    const unused = params.filter((p) => !references.has(p.key)).map((p) => p.key)
    return {
      unused,
      equal: raw.equal ?? Boolean(paths.length || fields.length || shapes.some((s) => s.kind === 'circle')),
      title: string(raw.title, '标题', 140),
      xLabel: string(raw.xLabel, '横轴名称', 80, true),
      yLabel: string(raw.yLabel, '纵轴名称', 80, true),
      xMin,
      xMax,
      yMin,
      yMax,
      params,
      curves,
      metrics,
      shapes,
      series,
      paths,
      fields,
      surface,
      ode,
    }
  }
  function validate(spec) {
    prepare(spec)
    return true
  }

  // Preserve the actual subscript in a point's short on-plot caption.
  // Keep longer descriptions in the key next to their live coordinates.
  function pointSymbol(label) {
    const t = String(label || '').trim()
    return (
      t.match(/^([A-Z](?:_?[0-9₀-₉]{1,2})?)(?=$|[\s(（:：]|[\u4e00-\u9fff])/)?.[1] ||
      t.match(/(?:点|圆心|中心|原点|顶点)\s*([A-Z](?:_?[0-9₀-₉]{1,2})?)(?=$|[\s(（:：])/)?.[1] ||
      ''
    )
  }

  // Fit the initial view once, using the compiled shape expressions. Later
  // zooms and pans stay under the student's control. A bounded sweep gives
  // stable scale while dragging, without treating a probe as a parameter.
  function geometryBounds(raw) {
    if (
      !raw.equal ||
      !raw.shapes?.length ||
      raw.curves?.length ||
      raw.series?.length ||
      raw.paths?.length ||
      raw.fields?.length ||
      raw.surface ||
      raw.ode ||
      raw.shapes.some((s) =>
        ['x', 'y', 'x2', 'y2', 'r'].some((k) => /\b(?:x|sum|diff|integral)\b/.test(s[k])),
      )
    )
      return null
    const spec = prepare(raw)
    const params = spec.params
    const base = Object.fromEntries(params.map((p) => [p.key, p.value]))
    const samples = [base]
    if (params.length && params.length <= 3) {
      // Include mixed corners, not just the all-low and all-high cases.
      const steps = [0, 64, 8, 4][params.length]
      let grid = [{}]
      for (const p of params) {
        const count = Math.min(steps, Math.ceil((p.max - p.min) / p.step))
        const axis = new Set([p.min, p.max])
        for (let i = 1; i < count; i++) {
          const n = Math.round(((p.max - p.min) / p.step) * (i / count))
          axis.add(clamp(p.min + n * p.step, p.min, p.max))
        }
        grid = grid.flatMap((v) => Array.from(axis, (x) => ({ ...v, [p.key]: x })))
      }
      samples.push(...grid)
    }
    for (const p of params) samples.push({ ...base, [p.key]: p.min }, { ...base, [p.key]: p.max })
    let left = Infinity,
      right = -Infinity,
      bottom = Infinity,
      top = -Infinity
    for (const state of samples) {
      for (const s of spec.shapes) {
        const v = Object.fromEntries(s.fields.map(([key, run]) => [key, run(state)]))
        if (!Object.values(v).every(bounded) || v.r < 0) continue
        const { x, y, r = 0, x2 = x, y2 = y } = v
        left = Math.min(left, x - r, x2)
        right = Math.max(right, x + r, x2)
        bottom = Math.min(bottom, y - r, y2)
        top = Math.max(top, y + r, y2)
      }
    }
    const pad = Math.max(right - left, top - bottom) * 0.05
    if (!bounded(pad) || pad <= 0) return null
    const bounds = {
      xMin: Math.min(spec.xMin, left - pad),
      xMax: Math.max(spec.xMax, right + pad),
      yMin: Math.min(spec.yMin ?? bottom - pad, bottom - pad),
      yMax: Math.max(spec.yMax ?? top + pad, top + pad),
    }
    // A pole near a sampled parameter must not shrink the intended drawing
    // to a point. Keep the author's window for such ill-conditioned scenes.
    if (
      !Object.values(bounds).every(bounded) ||
      bounds.xMax - bounds.xMin > (spec.xMax - spec.xMin) * 1000 ||
      bounds.yMax - bounds.yMin > (spec.yMax - spec.yMin) * 1000
    )
      return null
    return Object.entries(bounds).some(([k, v]) => spec[k] !== v) ? bounds : null
  }

  const digits = (n) =>
    !finite(n)
      ? '未定义'
      : n === 0
        ? '0'
        : Math.abs(n) >= 1e6 || Math.abs(n) < 0.0001
          ? n.toExponential(5)
          : String(+n.toPrecision(7))
  const tick = (n) =>
    Math.abs(n) >= 1e5 || (Math.abs(n) < 0.001 && n !== 0)
      ? n.toExponential(1).replace('.0e', 'e').replace('e+', 'e')
      : String(+n.toPrecision(5))
  const px = (n) => +clamp(n, -1e6, 1e6).toFixed(3)
  const sequence = (n, fn) => Array.from({ length: n }, (_, i) => fn(i))
  // The checker, renderer and CSV use exactly the same numerical grid.
  // Indices are integers even when the horizontal axis is physical time.
  // Thin long sequences on the original grid, never between its samples.
  function curveSamples(curves, values, start, end) {
    const state = { ...values, x: 0 },
      sampled = new Map()
    const heavy = Math.max(1, curves.filter((c) => c.cost).length)
    return curves.map((c) => {
      const key = c.expr + '|' + c.style + '|' + (c.spacing || '')
      if (sampled.has(key)) return { ...sampled.get(key), label: c.label }
      const integers = c.style === 'stem' || c.style === 'bars'
      const step = c.grid ? c.grid.run(values) : 1
      const invalidStep = !bounded(step) || step <= 0
      const complexity = Math.max(
        1,
        ...[start, (start + end) / 2, end].map((x) => c.estimate({ ...values, x })),
      )
      const cap = Math.max(7, Math.floor(1_200_000 / (heavy * complexity)))
      const sample = (x) => {
        state.x = x
        const y = c.run(state)
        return [x, bounded(y) ? y : null]
      }
      let points,
        sparse = false,
        unresolved = false
      if (integers) {
        const index = (x) => {
          const pos = x / step,
            nearest = Math.round(pos)
          return Math.abs(pos - nearest) <= Math.min(1e-6, Number.EPSILON * 4 * Math.max(1, Math.abs(pos)))
            ? nearest
            : pos
        }
        const lo = invalidStep ? NaN : Math.ceil(index(start)),
          hi = invalidStep ? NaN : Math.floor(index(end))
        const count = Number.isSafeInteger(lo) && Number.isSafeInteger(hi) && hi >= lo ? hi - lo + 1 : 0
        const n = Math.min(count, 1025, cap)
        sparse = n < count
        points = sequence(n, (i) => {
          const k = n === count ? lo + i : i === n - 1 ? hi : lo + Math.round((hi - lo) * (i / (n - 1)))
          return sample(clamp(k * step, start, end))
        })
      } else {
        const n = c.cost ? Math.min(129, cap - (cap % 2 === 0 ? 1 : 0)) : 513
        const limit = Math.min(
          4097,
          Math.floor(16384 / curves.length),
          c.cost ? Math.min(513, cap) : Infinity,
        )
        points = sequence(n, (i) => sample(i === n - 1 ? end : start + (end - start) * (i / (n - 1))))
        // A uniform grid can hit the same phase in every period. Probe at
        // several different non-midpoint fractions before joining samples.
        while (!work.exhausted) {
          let lo = Infinity,
            hi = -Infinity
          for (const [, y] of points)
            if (finite(y)) {
              lo = Math.min(lo, y)
              hi = Math.max(hi, y)
            }
          if (!finite(lo)) break
          let misses = 0
          const extra = [],
            checks = Math.min(19, points.length - 1)
          for (let j = 0; j < checks; j++) {
            const i = Math.floor(((j + 0.5) * (points.length - 1)) / checks)
            const [a, u] = points[i],
              [b, v] = points[i + 1]
            if (!finite(u) || !finite(v) || a >= b) continue
            const r = 0.15 + 0.7 * (((j + 1) * 0.6180339887498949) % 1)
            const actual = sample(a + (b - a) * r)
            extra.push(actual)
            const predicted = u + (v - u) * r
            const eps = 0.05 * (hi - lo) + 128 * Number.EPSILON * Math.max(Math.abs(lo), Math.abs(hi))
            if (!finite(actual[1]) || Math.abs(actual[1] - predicted) > eps) misses++
          }
          if (misses < Math.max(3, checks / 5)) break
          if (2 * points.length - 1 > limit || work.exhausted) {
            unresolved = true
            points = points.concat(extra).sort((a, b) => a[0] - b[0])
            break
          }
          points = sequence(2 * points.length - 1, (i) =>
            i % 2 === 0 ? points[i / 2] : sample((points[(i - 1) / 2][0] + points[(i + 1) / 2][0]) / 2),
          )
        }
      }
      const row = { ...c, points, integers, sparse, unresolved, step, invalidStep }
      sampled.set(key, row)
      return row
    })
  }
  function inspect(raw) {
    const spec = prepare(raw),
      previous = work
    const values = Object.fromEntries(spec.params.map((p) => [p.key, p.value]))
    work = budget(1_650_000)
    try {
      const rows = curveSamples(spec.curves, values, spec.xMin, spec.xMax)
      const curves = rows.map(({ label, points, integers, sparse, unresolved }) => ({
        label,
        points,
        integers,
        sparse,
        unresolved,
      }))
      let issue = ''
      if (spec.ode) {
        const solution = integrate(spec, values)
        // A partial trajectory is usable. A lone initial value is not a
        // simulated trajectory, even if its initial derivative exists.
        if (!solution.steps) issue = '初值问题没有可用的积分区间。' + solution.reason
      }
      if (spec.surface) {
        const domain = { x0: spec.xMin, x1: spec.xMax, y0: spec.yMin, y1: spec.yMax }
        const mesh = surfaceSamples(spec.surface, values, domain, false)
        if (
          !mesh.visible &&
          !mesh.corners.some((p) => finite(p.z)) &&
          !mesh.centers.some((p) => finite(p.z))
        ) {
          issue = mesh.exhausted
            ? '曲面计算量超出上限，请简化算式。'
            : '当前曲面采样点均未定义，请检查坐标范围和定义域。'
        }
      }
      if (
        (spec.paths.length || spec.fields.length) &&
        !curves.length &&
        !spec.series.length &&
        !spec.shapes.length
      ) {
        // Avoid rejecting a useful composite because a single path starts
        // at a pole or a field vanishes on one line.
        const scope = { ...values }
        let found = false
        for (const path of spec.paths) {
          for (let i = 0; i <= 512 && !found && !work.exhausted; i++) {
            scope.t = i === 512 ? path.max : path.min + (path.max - path.min) * (i / 512)
            found = bounded(path.x.run(scope)) && bounded(path.y.run(scope))
          }
        }
        for (const field of spec.fields) {
          for (let i = 0; i < 33 * 33 && !found && !work.exhausted; i++) {
            scope.x = spec.xMin + ((spec.xMax - spec.xMin) * (i % 33)) / 32
            scope.y = spec.yMin + ((spec.yMax - spec.yMin) * Math.floor(i / 33)) / 32
            found = bounded(field.u.run(scope)) && bounded(field.v.run(scope))
          }
        }
        if (!found && !work.exhausted) issue = '当前采样范围内没有可计算的轨迹点或向量，请检查定义域。'
      }
      return { unused: spec.unused, curves, limited: work.exhausted, issue }
    } finally {
      work = previous
    }
  }
  function ticks(lo, hi, count) {
    const target = (hi - lo) / count,
      mag = 10 ** Math.floor(Math.log10(target))
    const step = [1, 2, 2.5, 5, 10]
      .map((x) => x * mag)
      .reduce((a, b) => (Math.abs(a - target) < Math.abs(b - target) ? a : b))
    const first = Math.ceil(lo / step - 1e-10),
      last = Math.floor(hi / step + 1e-10)
    return sequence(Math.max(0, Math.min(15, last - first + 1)), (i) => (first + i) * step)
  }
  const colors = [
    '#08796c',
    '#be581c',
    '#395fc5',
    '#8854b9',
    '#a33b70',
    '#49762f',
    '#11769b',
    '#9b622c',
    '#754746',
    '#4260a1',
    '#297448',
    '#80466e',
  ]
  const darkColors = [
    '#64dec7',
    '#ffab62',
    '#92b5ff',
    '#d2a0fa',
    '#ff97c7',
    '#b4dc85',
    '#74d8ed',
    '#f3c586',
    '#feb5ad',
    '#bdd2ff',
    '#91e9ac',
    '#ecb1df',
  ]
  // Explicit initial-value solver. Each proposed interval is independently checked
  // with one RK4 step and two half steps. Only accepted half-step endpoints survive.
  function integrate(spec, values) {
    const { xMin, xMax, ode } = spec,
      { states } = ode
    const initialCount = 256,
      stepLimit = 4096,
      depthLimit = 26,
      relTol = 1e-7,
      absTol = 1e-9
    const previous = work
    work = budget(3_600_000)
    const samples = [],
      names = states.map((s) => s.key)
    const result = {
      method: 'RK4',
      relTol,
      absTol,
      complete: false,
      reason: '',
      steps: 0,
      reached: null,
      minStep: null,
      maxStep: null,
      maxErrorRatio: null,
      evaluations: 0,
      keys: names,
      samples,
    }
    const state = { ...values, x: xMin }
    const cost = states.reduce((s, v) => s + v.rate.size, 0)
    const stop = (message) => {
      result.reason = message
      throw result
    }
    const budgetCheck = () => {
      if (work.exhausted || work.left < 0) stop('运算量达到上限。请缩小积分区间或简化速率表达式。')
    }
    let problem = ''
    function rate(x, y) {
      result.evaluations++
      work.left -= cost
      budgetCheck()
      state.x = x
      for (let i = 0; i < states.length; i++) {
        if (!bounded(y[i])) {
          problem = '状态 ' + names[i] + ' 发散或超过数值范围'
          return null
        }
        state[names[i]] = y[i]
      }
      const out = []
      for (const s of states) {
        const v = s.rate.run(state)
        if (!bounded(v)) {
          budgetCheck()
          problem = '状态 ' + s.key + ' 的速率未定义或超过数值范围'
          return null
        }
        out.push(v)
      }
      return out
    }
    const plus = (y, h, k) => y.map((v, i) => v + h * k[i])
    function rk4(x, end, y, k1) {
      const h = end - x,
        half = h / 2,
        mid = x + half
      const k2 = rate(mid, plus(y, half, k1))
      if (!k2) return null
      const k3 = rate(mid, plus(y, half, k2))
      if (!k3) return null
      const k4 = rate(end, plus(y, h, k3))
      if (!k4) return null
      const out = y.map((v, i) => v + (h * (k1[i] + k4[i] + 2 * (k2[i] + k3[i]))) / 6)
      if (!out.every(bounded)) {
        problem = '积分结果发散或超过数值范围'
        return null
      }
      return out
    }
    function estimate(x, end, y, k1) {
      const mid = x + (end - x) / 2
      const full = rk4(x, end, y, k1)
      if (!full) return null
      const half = rk4(x, mid, y, k1)
      if (!half) return null
      const slope = rate(mid, half)
      if (!slope) return null
      const fine = rk4(mid, end, half, slope)
      if (!fine) return null
      const errors = fine.map((v, i) => Math.abs(v - full[i]) / 15)
      const ratio = Math.max(
        ...errors.map((e, i) => e / (absTol + relTol * Math.max(Math.abs(y[i]), Math.abs(fine[i])))),
      )
      if (!finite(ratio) || ratio > 1) {
        problem = '局部误差超过容差'
        return null
      }
      const next = rate(end, fine)
      if (!next) return null
      // An irrational interior check catches oscillations that alias at the
      // dyadic RK stages. Compare with a local cubic Hermite interpolant.
      const h = end - x,
        s = 0.3819660112501051,
        w = s * s * (3 - 2 * s)
      const point = y.map((v, i) => v + w * (fine[i] - v) + h * s * (1 - s) * ((1 - s) * k1[i] - s * next[i]))
      const slopeInside = rate(x + s * h, point)
      if (!slopeInside) return null
      for (let i = 0; i < states.length; i++) {
        const delta = fine[i] - y[i]
        const scaledSlope =
          6 * s * (1 - s) * delta + h * ((1 - s) * (1 - 3 * s) * k1[i] + s * (3 * s - 2) * next[i])
        const residual = Math.abs(h * slopeInside[i] - scaledSlope)
        const scale = Math.max(Math.abs(delta), Math.abs(h * k1[i]), Math.abs(h * next[i]))
        if (
          !finite(residual) ||
          residual > 0.15 * scale + 50 * (absTol + relTol * Math.max(Math.abs(y[i]), Math.abs(fine[i])))
        ) {
          problem = '内部采样与端点变化不一致'
          return null
        }
      }
      return { next, fine, errors, ratio }
    }
    // A local truncation estimate cannot identify an exact blow-up time. Stop
    // conservatively if a growing state's characteristic time collapses.
    const shrinking = states.map(() => 0)
    function advance(x, end, y, k1, depth) {
      if (result.steps >= stepLimit)
        stop('达到 ' + stepLimit + ' 个接受区间的上限，可能存在刚性、快速振荡或发散。')
      const h = end - x,
        mid = x + h / 2
      if (!(x < mid && mid < end && x + h / 4 > x && end - h / 4 < end))
        stop('时间间隔过小，已接近浮点分辨率。')
      const test = estimate(x, end, y, k1)
      if (!test) {
        if (depth >= depthLimit)
          stop(problem + '，在 x = ' + String(x) + ' 附近细分 ' + depthLimit + ' 次后仍无法可靠推进。')
        const next = advance(x, mid, y, k1, depth + 1)
        return advance(mid, end, next.fine, next.next, depth + 1)
      }
      for (let i = 0; i < states.length; i++) {
        const a = y[i],
          b = test.fine[i],
          v = k1[i],
          u = test.next[i]
        const oldScale = a / v,
          newScale = b / u
        const growing =
          finite(oldScale) &&
          finite(newScale) &&
          oldScale > 0 &&
          newScale > 0 &&
          Math.abs(b) > Math.abs(a) &&
          Math.sign(a) === Math.sign(b) &&
          newScale < oldScale - 0.1 * h
        shrinking[i] = growing ? shrinking[i] + 1 : 0
        if (shrinking[i] >= 4 && newScale < (xMax - xMin) * 1e-5 && Math.abs(b) > 10 * absTol) {
          stop('状态 ' + names[i] + ' 快速增长且特征时间持续缩短，疑似发散。为避免越过奇点，已保守终止。')
        }
      }
      result.steps++
      result.reached = end
      result.minStep = Math.min(result.minStep ?? Infinity, h / 2)
      result.maxStep = Math.max(result.maxStep ?? 0, h / 2)
      result.maxErrorRatio = Math.max(result.maxErrorRatio ?? 0, test.ratio)
      samples.push({ x: end, values: test.fine, step: h / 2, errors: test.errors, ratio: test.ratio })
      return test
    }
    try {
      const initial = states.map((s) => s.initial.run(values))
      budgetCheck()
      const bad = initial.findIndex((v) => !bounded(v))
      if (bad !== -1) stop('状态 ' + names[bad] + ' 的初值未定义或超出数值范围。')
      samples.push({ x: xMin, values: initial, step: null, errors: null, ratio: null })
      result.reached = xMin
      let next = { fine: initial, next: rate(xMin, initial) }
      if (!next.next) stop('初值处' + problem + '。')
      for (let i = 1; i <= initialCount; i++) {
        const target = i === initialCount ? xMax : xMin + (xMax - xMin) * (i / initialCount)
        next = advance(result.reached, target, next.fine, next.next, 0)
      }
      result.complete = true
      result.reason = '已到达指定终点。'
    } catch (error) {
      if (error !== result) throw error
    } finally {
      work = previous
    }
    return result
  }
  function solveODE(raw, overrides = {}) {
    const spec = prepare(raw)
    if (!overrides || typeof overrides !== 'object' || Array.isArray(overrides)) fail('参数须为键值对象。')
    if (!spec.ode) fail('未指定初值问题。')
    const values = Object.fromEntries(
      spec.params.map((p) => {
        const v = own(overrides, p.key) ? overrides[p.key] : p.value
        if (!finite(v) || v < p.min || v > p.max) fail('参数 ' + p.key + ' 超出范围。')
        return [p.key, v]
      }),
    )
    return integrate(spec, values)
  }
  function nearestSample(samples, x, a, b) {
    if (!samples.length || x > samples.at(-1).x || x < samples[0].x) return null
    let lo = 0,
      hi = samples.length - 1
    while (lo < hi) {
      const mid = Math.floor((lo + hi) / 2)
      if (samples[mid].x < x) lo = mid + 1
      else hi = mid
    }
    return (
      [samples[lo], samples[lo - 1]]
        .filter((s) => s && s.x >= a && s.x <= b)
        .sort((u, v) => Math.abs(u.x - x) - Math.abs(v.x - x))[0] ?? null
    )
  }

  // Orthographic height meshes and heat maps use an identical grid and z scale.
  function surfaceSamples(surface, values, domain, compact) {
    const previous = work
    const { x0, x1, y0, y1 } = domain
    const estimate = Math.max(
      1,
      ...[0, 0.5, 1].flatMap((s) =>
        [0, 0.5, 1].map((t) => surface.estimate({ ...values, x: x0 + s * (x1 - x0), y: y0 + t * (y1 - y0) })),
      ),
    )
    const target = compact ? 28 : 40
    const n = surface.cost
      ? Math.min(target, Math.max(4, 2 * Math.floor(Math.sqrt(670000 / estimate) / 2)))
      : target
    const scope = { ...values },
      corners = [],
      centers = [],
      faces = []
    let lo = Infinity,
      hi = -Infinity,
      missing = 0,
      broken = 0
    work = budget(1_650_000)
    const sample = (i, j) => {
      const x = (scope.x = x0 + (x1 - x0) * (i / n)),
        y = (scope.y = y0 + (y1 - y0) * (j / n))
      const z = surface.run(scope)
      if (bounded(z)) {
        lo = Math.min(lo, z)
        hi = Math.max(hi, z)
      } else missing++
      return { x, y, z: bounded(z) ? z : null, i, j }
    }
    for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) corners.push(sample(i, j))
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) {
        const index = (n + 1) * j + i,
          ids = [index, index + 1, index + n + 2, index + n + 1]
        const center = sample(i + 0.5, j + 0.5)
        centers.push(center)
        if (center.z === null || ids.some((k) => corners[k].z === null)) continue
        const z = ids.map((k) => corners[k].z)
        const min = Math.min(...z),
          max = Math.max(...z),
          mean = z.reduce((s, v) => s + v, 0) / 4
        // Large sign changes inconsistent with the center suggest a discontinuity.
        if (
          min < 0 &&
          max > 0 &&
          max - min > 0.22 * (hi - lo) &&
          Math.abs(center.z - mean) > 0.26 * (max - min)
        ) {
          broken++
          continue
        }
        faces.push({ ids, center })
      }
    // Even the corners and the centre can all coincide with the same
    // phase. Check unrelated interior points against bilinear interpolation.
    // If the mesh is misleading, keep independent samples until zoomed in.
    const cloud = []
    if (faces.length && !work.exhausted) {
      const eps = 0.09 * (hi - lo) + 128 * Number.EPSILON * Math.max(Math.abs(lo), Math.abs(hi))
      let misses = 0
      for (let k = 1; k <= 23 && !work.exhausted; k++) {
        const i = Math.floor(n * ((k * 0.6180339887498949) % 1)),
          j = Math.floor(n * ((k * 0.4142135623730951) % 1))
        const u = 0.13 + 0.74 * ((k * 0.7320508075688772) % 1),
          v = 0.13 + 0.74 * ((k * 0.2360679774997897) % 1)
        const base = (n + 1) * j + i
        const [a, b, c, d] = [base, base + 1, base + n + 1, base + n + 2].map((index) => corners[index].z)
        if (![a, b, c, d].every(finite)) continue
        scope.x = x0 + ((x1 - x0) * (i + u)) / n
        scope.y = y0 + ((y1 - y0) * (j + v)) / n
        const z = surface.run(scope),
          estimate = ((1 - u) * a + u * b) * (1 - v) + ((1 - u) * c + u * d) * v
        if (!bounded(z) || Math.abs(z - estimate) > eps) misses++
      }
      if (misses >= 6 && !work.exhausted) {
        for (let i = 1; i <= 641 && !work.exhausted; i++) {
          const p = sample(n * ((i * 0.7548776662466927) % 1), n * ((i * 0.5698402909980532) % 1))
          if (p.z !== null) cloud.push(p)
        }
        faces.length = 0
      }
    }
    const exhausted = work.exhausted
    work = previous
    if (!finite(lo)) {
      lo = -1
      hi = 1
    }
    return {
      lo,
      hi,
      n,
      corners,
      centers,
      faces,
      cloud,
      visible: !!(faces.length || cloud.length),
      missing,
      broken,
      exhausted,
    }
  }

  // Locate a position on the projected visible triangle and recompute z from the
  // actual expression. Projected interpolation is only used to recover (x,y).
  function pickFace({ vertices, cells }, mx, my) {
    for (let i = cells.length - 1; i >= 0; i--) {
      const [a, b, c, d] = cells[i].ids.map((k) => vertices[k])
      for (const [p, q, r] of [
        [a, b, c],
        [a, c, d],
      ]) {
        const dx = q.sx - p.sx,
          dy = q.sy - p.sy,
          ux = r.sx - p.sx,
          uy = r.sy - p.sy
        const det = dx * uy - dy * ux
        if (Math.abs(det) < 1e-10) continue
        const m = ((mx - p.sx) * uy - (my - p.sy) * ux) / det,
          n = ((my - p.sy) * dx - (mx - p.sx) * dy) / det
        if (m >= -1e-7 && n >= -1e-7 && m + n <= 1 + 1e-7)
          return {
            x: p.x + (q.x - p.x) * m + (r.x - p.x) * n,
            y: p.y + (q.y - p.y) * m + (r.y - p.y) * n,
          }
      }
    }
    return null
  }
  function surfacePanel(spec, { id, values, find, plot, btn, initial, getProbe, redraw }) {
    const { surface, xMin, xMax, yMin, yMax } = spec,
      spanX = xMax - xMin,
      spanY = yMax - yMin
    const cameraDefault = {
      mode: 'surface',
      azimuth: -53,
      elevation: 29,
      zoom: 1,
      centerX: xMin + spanX / 2,
      centerY: yMin + spanY / 2,
    }
    let camera,
      cacheKey = '',
      mesh,
      screen,
      pointer = null,
      viewKey = '',
      ticksInfo = ''
    const set = (source) => {
      camera = { ...cameraDefault }
      if (source?.mode === 'heatmap') camera.mode = 'heatmap'
      for (const key of ['azimuth', 'elevation', 'zoom', 'centerX', 'centerY'])
        if (finite(source?.[key])) camera[key] = source[key]
      camera.azimuth = ((((camera.azimuth + 180) % 360) + 360) % 360) - 180
      camera.elevation = clamp(camera.elevation, 12, 82)
      camera.zoom = clamp(camera.zoom, 1, 64)
    }
    set(initial)
    const range = () => {
      const w = spanX / (2 * camera.zoom),
        h = spanY / (2 * camera.zoom)
      camera.centerX = clamp(camera.centerX, xMin + w, xMax - w)
      camera.centerY = clamp(camera.centerY, yMin + h, yMax - h)
      const d = {
        x0: camera.centerX - w,
        x1: camera.centerX + w,
        y0: camera.centerY - h,
        y1: camera.centerY + h,
      }
      if (!(d.x1 > d.x0 && d.y1 > d.y0)) camera.zoom = 1
      return camera.zoom === 1 ? { x0: xMin, x1: xMax, y0: yMin, y1: yMax } : d
    }
    const short = (s, k) => (s.length <= k ? s : s.slice(0, k - 1) + '…')
    const stops = [
      [42, 43, 114],
      [45, 92, 153],
      [30, 139, 148],
      [73, 179, 126],
      [176, 210, 87],
      [255, 230, 111],
    ]
    const palette = sequence(181, (i) => {
      const v = (i * (stops.length - 1)) / 180,
        j = Math.min(stops.length - 2, Math.floor(v))
      const rgb = stops[j].map((a, k) => Math.round(a + (stops[j + 1][k] - a) * (v - j)))
      return 'rgb(' + rgb.join(',') + ')'
    })
    const tools = find('.sc-legend')
    tools.classList.add('sc-mode')
    tools.innerHTML =
      '<div class="sc-tools">' +
      btn('surface', '三维曲面') +
      btn('heatmap', '俯视热图') +
      '</div>' +
      '<div class="sc-tools sc-orbit">' +
      btn('rotate-left', '↶', '向左旋转') +
      btn('rotate-right', '↷', '向右旋转') +
      btn('camera', '恢复视角') +
      '</div>'
    const adjust = find('.sc-values')
    adjust.classList.add('sc-coordinates')
    adjust.innerHTML = ['x', 'y']
      .map(
        (k) => `<label>${k} · ${html(spec[k + 'Label'])}
      <input type="range" data-sc-axis="${k}" step="any" aria-label="探针 ${k}"></label>`,
      )
      .join('')
    for (const key of ['x', 'y']) {
      const axis = find('[data-sc-axis="' + key + '"]')
      axis.oninput = () => {
        getProbe()[key] = Number(axis.value)
        redraw()
      }
    }
    const setProbe = (x, y) => {
      const d = range(),
        p = getProbe()
      p.x = clamp(x, d.x0, d.x1)
      p.y = clamp(y, d.y0, d.y1)
    }
    const svgText = (x, y, str, color, align = 'middle', weight = 400) =>
      `<text x="${px(x)}" y="${px(y)}" text-anchor="${align}" fill="${color}" font-weight="${weight}">${html(str)}</text>`
    const poly = (pts, c, w = 1, extra = '') =>
      `<polyline points="${pts.map((p) => px(p.sx) + ',' + px(p.sy)).join(' ')}" fill="none" stroke="${c}" stroke-width="${w}" ${extra}/>`
    function layout(W, H, d, dark, heat) {
      const { x0, x1, y0, y1 } = d
      const ink = dark ? '#c4d6dc' : '#435b67',
        grid = dark ? '#4c646c' : '#cadbde'
      const compact = W < 480
      const { lo, hi, n } = mesh
      const color = (z) => palette[hi === lo ? 90 : clamp(Math.round(((z - lo) / (hi - lo)) * 180), 0, 180)]
      const bands =
        hi === lo
          ? '<stop offset="0%" stop-color="' + palette[90] + '"/>'
          : stops
              .map(
                (rgb, i) =>
                  '<stop offset="' +
                  (i / (stops.length - 1)) * 100 +
                  '%" stop-color="rgb(' +
                  rgb.join(',') +
                  ')"/>',
              )
              .join('')
      const left = compact ? 49 : 64,
        right = W - (compact ? 36 : 47),
        top = 38,
        bottom = H - 105
      const middle = (left + right) / 2,
        base = (top + bottom) / 2
      const xSpan = x1 - x0,
        ySpan = y1 - y0
      const zFrac = (z) => (lo === hi ? 0.5 : (z - lo) / (hi - lo))
      const xlabel = short('x · ' + spec.xLabel, Math.floor(W / 27))
      const ylabel = short('y · ' + spec.yLabel, Math.floor(W / 27))
      const header = svgText(13, 20, xlabel, ink, 'start', 600) + svgText(W - 13, 20, ylabel, ink, 'end', 600)
      const barLeft = 42,
        barRight = W - 42,
        barY = H - 39
      const barTicks = hi === lo ? [0.5] : compact ? [0, 0.5, 1] : [0, 0.25, 0.5, 0.75, 1]
      const scale =
        svgText(W / 2, H - 49, short('z · ' + surface.zLabel, Math.floor(W / 13)), ink, 'middle', 600) +
        `<defs><linearGradient id="${id}-scale">${bands}</linearGradient></defs><rect x="${barLeft}" y="${barY}" width="${barRight - barLeft}" height="9" rx="4" fill="url(#${id}-scale)"/>` +
        barTicks
          .map((f) => svgText(barLeft + (barRight - barLeft) * f, H - 12, tick(lo + (hi - lo) * f), ink))
          .join('')
      let cells = mesh.faces,
        vertices,
        project,
        axes = '',
        guides = '',
        hit
      if (heat) {
        const ratio = spec.equal ? Math.min((right - left) / xSpan, (bottom - top) / ySpan) : 0
        const w = ratio ? xSpan * ratio : right - left,
          h = ratio ? ySpan * ratio : bottom - top
        project = (u, v) => ({ sx: middle + w * (u - 0.5), sy: base - h * (v - 0.5) })
        vertices = mesh.corners.map((p) => ({ ...p, ...project(p.i / n, p.j / n) }))
        hit = (a, b) => ({
          x: x0 + (0.5 + (a - middle) / (w || 1)) * xSpan,
          y: y0 + (0.5 - (b - base) / (h || 1)) * ySpan,
        })
        for (const f of [0, 0.25, 0.5, 0.75, 1]) {
          const X = project(f, 0),
            Y = project(0, f)
          if (w > 235 || (f * 2) % 1 === 0) axes += svgText(X.sx, X.sy + 19, tick(x0 + f * xSpan), ink)
          axes += svgText(Y.sx - 6, Y.sy + 4, tick(y0 + f * ySpan), ink, 'end')
        }
        axes += poly([project(0, 0), project(0, 1), project(1, 1), project(1, 0), project(0, 0)], grid)
      } else {
        const a = (camera.azimuth * Math.PI) / 180,
          b = (camera.elevation * Math.PI) / 180
        const ca = Math.cos(a),
          sa = Math.sin(a),
          cb = Math.cos(b),
          sb = Math.sin(b)
        const dx = spec.equal ? xSpan / Math.max(xSpan, ySpan) : 1
        const dy = spec.equal ? ySpan / Math.max(xSpan, ySpan) : 1
        const dz = 0.74
        const spanWidth = Math.abs(sa) * dx + Math.abs(ca) * dy
        const spanHeight = sb * (Math.abs(ca) * dx + Math.abs(sa) * dy) + cb * dz
        const unit = Math.min((right - left) / (spanWidth || 1), (bottom - top) / spanHeight)
        project = (u, v, z = 0) => {
          const X = (u - 0.5) * dx,
            Y = (v - 0.5) * dy,
            Z = (z - 0.5) * dz
          return {
            sx: middle + unit * (-sa * X + ca * Y),
            sy: base + unit * (sb * (ca * X + sa * Y) - cb * Z),
          }
        }
        vertices = mesh.corners.map((p) => ({ ...p, ...project(p.i / n, p.j / n, zFrac(p.z ?? lo)) }))
        const depth = (p) => ca * dx * p.center.i + sa * dy * p.center.j
        cells = [...cells].sort((a, b) => depth(a) - depth(b))
        hit = (a, b) => pickFace({ vertices, cells }, a, b)
        const fx = ca >= 0 ? 1 : 0,
          fy = sa >= 0 ? 1 : 0,
          backX = 1 - fx,
          backY = 1 - fy
        const zx = sa > 0 ? 1 : 0,
          zy = ca < 0 ? 1 : 0
        for (const k of [0, 0.25, 0.5, 0.75, 1]) {
          guides +=
            poly([project(0, k), project(1, k)], grid) +
            poly([project(k, 0), project(k, 1)], grid) +
            poly([project(fx, backY, k), project(backX, backY, k), project(backX, fy, k)], grid)
          guides +=
            poly([project(k, backY), project(k, backY, 1)], grid) +
            poly([project(backX, k), project(backX, k, 1)], grid)
        }
        const leftCorner = project(zx, zy)
        axes += poly([project(zx, zy), project(zx, zy, 1)], ink, 1.2)
        if (mesh.visible)
          for (const f of lo === hi ? [0.5] : [0, 0.5, 1]) {
            const t = project(zx, zy, f)
            axes += svgText(t.sx - 6, t.sy + 3, tick(lo + f * (hi - lo)), ink, 'end')
          }
        const xColor = dark ? '#83e7d7' : '#075f5b',
          yColor = dark ? '#ffc187' : '#9a4518'
        for (const isX of [true, false]) {
          const get = (f) => (isX ? project(f, fy) : project(fx, f))
          const c = isX ? xColor : yColor,
            mid = get(0.5),
            front = get(isX ? fx : fy)
          const side = mid.sx < front.sx ? -1 : 1
          axes += poly([get(0), get(1)], c, 1.25)
          const axisWidth = Math.abs(get(0).sx - get(1).sx),
            axisHeight = Math.abs(get(0).sy - get(1).sy)
          const upright = axisWidth < axisHeight * 0.65
          for (const f of [0, 0.5, 1]) {
            const t = get(f),
              nearOrigin = Math.abs(t.sx - leftCorner.sx) < 12 && Math.abs(t.sy - leftCorner.sy) < 20
            const atFront = f === (isX ? fx : fy)
            const label = isX ? tick(x0 + f * xSpan) : tick(y0 + f * ySpan)
            const title = f === 0.5 ? (isX ? 'x' : 'y') + (axisWidth < 70 ? '' : ' · ' + label) : label
            const align = upright
              ? mid.sx < middle
                ? 'end'
                : 'start'
              : atFront
                ? side < 0
                  ? 'end'
                  : 'start'
                : 'middle'
            const width = title.length * (compact ? 6.2 : 7)
            const offset = align === 'end' ? -8 : align === 'start' ? 8 : 0
            const sx = clamp(
              t.sx + offset,
              align === 'end' ? width + 3 : width / 2 + 2,
              W - (align === 'start' ? width + 3 : width / 2 + 2),
            )
            const sy =
              t.sy + (upright ? (atFront ? 15 : nearOrigin ? -5 : 3) : nearOrigin ? 19 : atFront ? 15 : 16)
            if (f === 0.5 && Math.hypot(axisWidth, axisHeight) < 37) continue
            axes += svgText(sx, sy, title, c, align, f === 0.5 ? 600 : 400)
          }
        }
      }
      const samples = mesh.cloud.map((p) => ({ ...p, ...project(p.i / n, p.j / n, zFrac(p.z)) }))
      if (!heat && samples.length)
        hit = (mx, my) => {
          let best = null,
            distance = 18
          for (const p of samples) {
            const d = Math.hypot(p.sx - mx, p.sy - my)
            if (d < distance) {
              best = p
              distance = d
            }
          }
          return best
        }
      const paint = samples.length
        ? samples
            .map((p) => `<circle cx="${px(p.sx)}" cy="${px(p.sy)}" r="2.5" fill="${color(p.z)}"/>`)
            .join('')
        : cells
            .map((f) => {
              const pts = f.ids.map((k) => px(vertices[k].sx) + ',' + px(vertices[k].sy)).join(' ')
              const fill = color(f.center.z)
              const wire = !heat && n <= 36
              return `<polygon points="${pts}" fill="${fill}" stroke="${wire ? '#143948' : fill}" stroke-opacity="${wire ? '.38' : '1'}" stroke-width="${wire ? '.5' : '.55'}"/>`
            })
            .join('')
      const body =
        header +
        guides +
        '<g data-sc-mesh="' +
        (heat ? 'heatmap' : 'surface') +
        '">' +
        paint +
        '</g>' +
        axes +
        (mesh.visible ? scale : svgText(W / 2, H - 24, '当前区域没有可绘制的面片', ink))
      return { body, project, hit, barLeft, barRight, barY, zFrac }
    }
    function paint() {
      const d = range(),
        p = getProbe()
      setProbe(p.x, p.y)
      const W = clamp(Math.round(plot.clientWidth || 740), 300, 1500)
      const H = clamp(Math.round(W * 0.58), 355, 570)
      const compact = W < 535,
        heat = camera.mode === 'heatmap',
        dark = document.documentElement.dataset.theme === 'dark'
      const key = JSON.stringify([values, d, compact])
      if (key !== cacheKey) {
        cacheKey = key
        mesh = surfaceSamples(surface, values, d, compact)
      }
      const state = { ...values, x: p.x, y: p.y }
      work = budget(1_100_000)
      const z = surface.run(state)
      state.z = p.z = bounded(z) ? z : null
      const metrics = Object.fromEntries(spec.metrics.map((m) => [m.label, numberOrNull(m.run(state))]))
      const limited = work.exhausted || mesh.exhausted
      work = null
      const panel = dark ? '#18272f' : '#f5f9fa',
        ink = dark ? '#dae7ea' : '#324b54'
      const layoutKey = JSON.stringify([key, camera, W, H, dark])
      if (viewKey !== layoutKey) {
        viewKey = layoutKey
        screen = { ...layout(W, H, d, dark, heat), W, H }
        ticksInfo =
          `<p>z = ${html(surface.expr)}</p><p>x ∈ [${digits(d.x0)}, ${digits(d.x1)}]，y ∈ [${digits(d.y0)}, ${digits(d.y1)}]。每轴 ${mesh.n + 1} 个格点。</p>` +
          spec.params
            .map(
              (k) =>
                '<p>' +
                html(k.label) +
                '（' +
                html(k.key) +
                '）∈ [' +
                digits(k.min) +
                ', ' +
                digits(k.max) +
                '] ' +
                html(k.unit) +
                '，步长 ' +
                digits(k.step) +
                '</p>',
            )
            .join('') +
          spec.metrics.map((m) => '<p>' + html(m.label) + ' = ' + html(m.expr) + '</p>').join('') +
          '<p>曲面采用正交投影。' +
          (spec.equal ? '横纵轴等比例，z 轴单独缩放。' : '各轴按显示范围分别缩放，请用数值比较坡度。') +
          ' 连续旋转用于观察形状，网格与色标在改变参数或缩放区域时重算。</p>' +
          '<p>面片颜色取中心值，独立散点颜色取各自的实算值。色标覆盖有限采样值。缺值所在面片留空。有限采样可能漏掉尖峰或间断，探针用原式重新计算。</p>' +
          '<p>方向键移动探针，Shift + 方向键旋转曲面，加减键缩放。CSV 包含探针、格点与格心。</p>'
        plot.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${html(spec.title)}" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" font-family="Microsoft YaHei, sans-serif" font-size="${compact ? 11 : 12}"><title>${html(spec.title)}</title><rect width="100%" height="100%" rx="10" fill="${panel}"/>${screen.body}<g data-sc-crosshair=""></g></svg>`
        find('.sc-info').innerHTML = ticksInfo
      }
      const u = (p.x - d.x0) / (d.x1 - d.x0),
        v = (p.y - d.y0) / (d.y1 - d.y0)
      const ratio = finite(p.z) && mesh.visible ? screen.zFrac(p.z) : null
      const within = finite(ratio) && ratio >= 0 && ratio <= 1
      const point = screen.project(u, v, within ? ratio : 0),
        base = screen.project(u, v, 0)
      const dash = 'stroke-dasharray="4 3"'
      let cursor = heat
        ? poly([screen.project(0, v), screen.project(1, v)], ink, 1, dash) +
          poly([screen.project(u, 0), screen.project(u, 1)], ink, 1, dash)
        : poly([base, point], ink, 1.4, dash)
      if (within || heat) {
        cursor += `<circle cx="${px(point.sx)}" cy="${px(point.sy)}" r="5.5" fill="none" stroke="#fff" stroke-width="3"/><circle cx="${px(point.sx)}" cy="${px(point.sy)}" r="7" fill="none" stroke="#102733" stroke-width="1.5"/>`
      }
      if (within) {
        const mark = screen.barLeft + (screen.barRight - screen.barLeft) * ratio
        cursor += `<path d="M${mark} ${screen.barY - 3}v15" stroke="#fff" stroke-width="4"/><path d="M${mark} ${screen.barY - 3}v15" stroke="#172b35" stroke-width="2"/>`
      }
      find('[data-sc-crosshair]').innerHTML = cursor
      find('[data-sc-action=surface]').setAttribute('aria-pressed', String(!heat))
      find('[data-sc-action=heatmap]').setAttribute('aria-pressed', String(heat))
      find('.sc-orbit').hidden = heat
      for (const k of ['x', 'y']) {
        const control = find('[data-sc-axis="' + k + '"]')
        control.min = d[k + '0']
        control.max = d[k + '1']
        control.value = p[k]
      }
      plot.setAttribute('aria-valuemin', d.x0)
      plot.setAttribute('aria-valuemax', d.x1)
      plot.setAttribute('aria-valuenow', p.x)
      const text = 'x = ' + digits(p.x) + '，y = ' + digits(p.y) + '，z = ' + digits(p.z)
      plot.setAttribute('aria-valuetext', text)
      plot.setAttribute(
        'aria-label',
        heat ? '热图探针，方向键选点' : '曲面探针，方向键选点，Shift 加方向键旋转',
      )
      find('.sc-tip').textContent = text
      find('.sc-readings').innerHTML = spec.metrics
        .map(
          (m) =>
            `<div><span>${html(m.label)}</span><strong>${digits(metrics[m.label])}${m.unit ? ' ' + html(m.unit) : ''}</strong></div>`,
        )
        .join('')
      find('.sc-status').textContent = [
        heat ? '拖动探针查看原式计算值' : '拖动旋转，轻点曲面选点',
        '色标按当前样本范围更新',
        heat ? '' : '方位 ' + Math.round(camera.azimuth) + '° / 仰角 ' + Math.round(camera.elevation) + '°',
        camera.zoom > 1 ? '区域放大 ' + digits(camera.zoom) + ' 倍' : '',
        mesh.missing ? mesh.missing + ' 个采样值未定义或超出计算范围' : '',
        mesh.broken ? mesh.broken + ' 个面片疑似间断，已留空' : '',
        mesh.cloud.length ? '变化超出曲面网格的分辨率，已改为独立采样点。请放大局部观察' : '',
        mesh.visible && finite(p.z) && !within ? '探针值超出采样色标' : '',
        limited ? '已达数值运算上限，部分采样未计算，请减小求和或积分范围' : '',
      ]
        .filter(Boolean)
        .join(' · ')
      return { metrics, W }
    }
    function zoom(mult) {
      const p = getProbe(),
        zoom = clamp(camera.zoom * mult, 1, 64)
      set({ ...camera, zoom, centerX: p.x, centerY: p.y })
    }
    function handle(act) {
      if (act === 'surface' || act === 'heatmap') camera.mode = act
      else if (act === 'rotate-left' || act === 'rotate-right')
        set({ ...camera, azimuth: camera.azimuth + (act === 'rotate-left' ? -15 : 15) })
      else if (act === 'camera') set()
      else if (act === 'in' || act === 'out') zoom(act === 'in' ? 2 : 0.5)
      else return false
      redraw()
      return true
    }
    function pick(e) {
      const r = plot.getBoundingClientRect()
      const point = screen.hit(
        ((e.clientX - r.left) * screen.W) / r.width,
        ((e.clientY - r.top) * screen.H) / r.height,
      )
      if (point) {
        setProbe(point.x, point.y)
        redraw()
      }
    }
    function bind() {
      for (const [act, name] of [
        ['in', '放大曲面区域'],
        ['out', '缩小曲面区域'],
      ]) {
        const button = find('[data-sc-action=' + act + ']')
        button.setAttribute('aria-label', name)
        button.title = name
      }
      plot.onpointerdown = (e) => {
        if (!e.isPrimary || e.button !== 0) return
        plot.focus({ preventScroll: true })
        plot.setPointerCapture(e.pointerId)
        pointer = {
          id: e.pointerId,
          x: e.clientX,
          y: e.clientY,
          a: camera.azimuth,
          b: camera.elevation,
          moved: false,
        }
        if (camera.mode === 'heatmap') pick(e)
      }
      plot.onpointermove = (e) => {
        if (pointer?.id !== e.pointerId) return
        if (camera.mode === 'heatmap') {
          pick(e)
          return
        }
        const dx = e.clientX - pointer.x,
          dy = e.clientY - pointer.y
        if (!pointer.moved && Math.hypot(dx, dy) < 4) return
        pointer.moved = true
        set({ ...camera, azimuth: pointer.a - dx * 0.58, elevation: pointer.b + dy * 0.4 })
        redraw()
      }
      plot.onpointerup = (e) => {
        if (pointer?.id === e.pointerId && !pointer.moved && camera.mode === 'surface') pick(e)
        pointer = null
      }
      plot.onpointercancel = plot.onlostpointercapture = () => {
        pointer = null
      }
      plot.onkeydown = (e) => {
        if (
          !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', '+', '=', '-'].includes(e.key)
        )
          return
        e.preventDefault()
        const d = range(),
          p = getProbe()
        const h = +(e.key === 'ArrowRight') - (e.key === 'ArrowLeft'),
          v = +(e.key === 'ArrowUp') - (e.key === 'ArrowDown')
        if (e.key === '+' || e.key === '=' || e.key === '-') zoom(e.key === '-' ? 0.5 : 2)
        else if (e.key === 'Home' || e.key === 'End') setProbe(e.key === 'Home' ? d.x0 : d.x1, p.y)
        else if (e.shiftKey && camera.mode === 'surface')
          set({ ...camera, azimuth: camera.azimuth + h * 5, elevation: camera.elevation + v * 5 })
        else setProbe(p.x + ((d.x1 - d.x0) * h) / 100, p.y + ((d.y1 - d.y0) * v) / 100)
        redraw()
      }
    }
    function csv() {
      const p = getProbe()
      return [
        ['种类', spec.xLabel, spec.yLabel, surface.zLabel, '名称', '参数值', '单位'],
        ['探针', p.x, p.y, p.z, '', '', ''],
        ...spec.params.map((q) => ['参数', '', '', '', q.label, values[q.key], q.unit]),
        ...mesh.corners.map((v) => ['格点', v.x, v.y, v.z, '', '', '']),
        ...mesh.centers.map((v) => ['格心', v.x, v.y, v.z, '', '', '']),
        ...mesh.cloud.map((v) => ['独立采样', v.x, v.y, v.z, '', '', '']),
      ]
    }
    return { paint, bind, handle, csv, set, read: () => ({ ...camera }) }
  }

  // A slider can serve as the common probe only when its range is the
  // horizontal domain and the readout is the same function after variable
  // substitution. Matching one or two sampled values would not prove this.
  function readoutAxes(spec) {
    const curves = spec.curves
    if (
      spec.ode ||
      spec.surface ||
      spec.paths.length ||
      spec.fields.length ||
      spec.series.length ||
      spec.shapes.length ||
      !curves.length ||
      curves.some((c) => c.style !== 'line')
    )
      return { units: [] }
    const compact = (s) => s.replace(/\s+/g, '')
    const match = (key, metric) =>
      compact(metric.expr.replace(/\b[A-Za-z]\w*\b/g, (v) => (v === key ? 'x' : v)))
    const seen = (s, key) => s.match(/\b[A-Za-z]\w*\b/g)?.includes(key)
    const candidates = spec.params.filter(
      (p) =>
        p.min === spec.xMin &&
        p.max === spec.xMax &&
        !curves.some((c) => seen(c.expr, p.key)) &&
        spec.metrics.some(
          (m) =>
            seen(m.expr, p.key) &&
            /探针|读数位置|取值点|观测点|probe/i.test(p.label + ' ' + m.label) &&
            curves.some((c) => seen(c.expr, 'x') && compact(c.expr) === match(p.key, m)),
        ),
    )
    const probe = candidates.length === 1 ? candidates[0] : null
    const units = curves.map((c) => {
      const related = spec.metrics.filter(
        (m) =>
          m.unit &&
          seen(c.expr, 'x') &&
          (compact(c.expr) === compact(m.expr) || (probe && compact(c.expr) === match(probe.key, m))),
      )
      return related.length && related.every((m) => m.unit === related[0].unit) ? related[0].unit : ''
    })
    return {
      probe,
      units,
      separate: !spec.equal && units.length <= 4 && units.every(Boolean) && new Set(units).size > 1,
    }
  }
  let instance = 0
  function mount(container, raw, initialValues = {}, onChange) {
    const spec = prepare(raw)
    const { probe: linked, units, separate } = readoutAxes(spec)
    const id = 'mathscene-' + ++instance
    const values = Object.fromEntries(spec.params.map((p) => [p.key, p.value]))
    const primary = spec.paths[0],
      plane = !!spec.fields.length || !!spec.surface
    const time = primary
      ? {
          key: '@t',
          label: '轨迹 t',
          min: primary.min,
          max: primary.max,
          step: (primary.max - primary.min) / 500,
          value: primary.min,
        }
      : null
    const timeline = spec.ode
      ? { key: '@ode', label: '沿求解时间播放', min: spec.xMin, max: spec.xMax }
      : null
    const active = spec.params.filter((p) => !spec.unused.includes(p.key))
    const playable = primary ? [time, ...active] : timeline ? [timeline, ...active] : active
    const initialProbe = () => ({
      x: linked ? values[linked.key] : (spec.xMin + spec.xMax) / 2,
      y: plane ? (spec.yMin + spec.yMax) / 2 : null,
      ...(primary ? { t: primary.min } : {}),
    })
    const progress = () => clamp((probe.t - primary.min) / (primary.max - primary.min), 0, 1)
    const at = (path, fraction) => path.min + (path.max - path.min) * fraction
    const position = (path, t) => {
      const state = { ...values, t }
      const a = path.x.run(state),
        b = path.y.run(state)
      return bounded(a) && bounded(b) ? [a, b] : [null, null]
    }
    let drawnShapes = [],
      fieldRows = [],
      fieldMemo = '',
      fieldTruncated = false
    let solution = null,
      solutionKey = '',
      odeReading = null
    let yWindow = null
    let metrics = {},
      samples = [],
      vectors = [],
      probe = initialProbe(),
      start = spec.xMin,
      end = spec.xMax
    let destroyed = false,
      playing = false,
      frame = 0,
      timestamp = 0,
      direction = 1
    let mapping,
      rows = [],
      memo = '',
      activePointer = null,
      truncated = false,
      animationPosition = 0
    const root = document.createElement('section')
    root.className = 'sc-viz' + (primary || plane ? ' sc-2d' : '')
    root.setAttribute('aria-label', spec.title)
    const btn = (act, text, title = text) =>
      `<button type="button" data-sc-action="${act}" title="${html(title)}" aria-label="${html(title)}">${text}</button>`
    const slider = (p) => `<div class="sc-control">
      <label for="${id}-${p.key}">${html(p.label)}${p.unit ? ' · ' + html(p.unit) : ''}</label>
      <input type="number" data-sc-v="${p.key}" aria-label="${html(p.label)}精确值" min="${p.min}" max="${p.max}" step="any" value="${p.value}">
      <input type="range" data-sc-p="${p.key}" id="${id}-${p.key}" min="${p.min}" max="${p.max}" step="${p.step}" value="${p.value}">
    </div>`
    // Direct coordinates share the expression parser, numeric bounds and
    // ordinary drawing path used by pointer and keyboard interaction.
    const axes = primary ? ['t'] : plane ? ['x', 'y'] : ['x']
    const domain = (k) => (k === 't' ? [primary.min, primary.max] : [spec[k + 'Min'], spec[k + 'Max']])
    const probeControls = axes
      .map((k) => {
        const [min, max] = domain(k)
        return `<label for="${id}-at-${k}">${k} · ${html(k === 't' ? '轨迹参数' : spec[k + 'Label'] || '坐标')}<input type="text" data-sc-at="${k}" id="${id}-at-${k}" maxlength="140" spellcheck="false" autocomplete="off" aria-label="探针坐标 ${k}"><small>${html(digits(min))} 至 ${html(digits(max))}</small></label>`
      })
      .join('')
    const locator = `<div class="sc-locate" id="${id}-locate" hidden>
        <div class="sc-locate-fields">${probeControls}${btn('apply-at', '定位')}${btn('exit-at', '取消')}</div>
        <small>可输入数值或算式，角度使用弧度。${primary ? '同一轨迹参数可确定对应的横纵坐标。' : spec.ode ? '微分方程只读取最近的有效求解点。' : spec.series.length || spec.curves.some((c) => c.integers) ? '原始序列和离散曲线会标出实际采样位置。' : ''}</small>
        <div class="sc-locate-error" role="alert"></div>
      </div>`

    root.innerHTML = `<div class="sc-top"><h3>${html(spec.title)}</h3>
      <div class="sc-tools">${btn('out', '−', '缩小横轴')}${btn('in', '＋', '放大横轴')}${btn('reset', '复位', '恢复初值与坐标范围')}</div></div>
      ${active.length ? '<div class="sc-params">' + active.map(slider).join('') + '</div>' : ''}
      ${spec.unused.length ? '<p class="sc-status-unused">未接入表达式的参数已隐藏。' + html(spec.unused.join('、')) + '</p>' : ''}
      ${spec.ode ? '<div class="sc-ivp" role="status"></div>' : ''}
      <div class="sc-readings"></div>
      <div class="sc-legend"></div>
      <div class="sc-plot" role="slider" tabindex="0" aria-label="探针横坐标，左右方向键移动，按加减号缩放"></div>
      ${primary ? `<label class="sc-time">轨迹 t <input data-sc-time type="range" aria-label="轨迹参数 t" min="${time.min}" max="${time.max}" step="any"><output></output></label>` : ''}
      <div class="sc-line"><div class="sc-tools"><span class="sc-tip"></span><button type="button" data-sc-action="locate" aria-expanded="false" aria-controls="${id}-locate">精确定位</button></div>
      ${playable.length ? `<div class="sc-tools"><select aria-label="播放参数">${playable.map((p) => '<option value="' + p.key + '">' + html(p.label) + '</option>').join('')}</select>${btn('play', '播放')}</div>` : ''}</div>
      ${locator}<div class="sc-values"></div>
      <p class="sc-status"></p>
      <div class="sc-bottom"><details><summary>表达式与数值范围</summary><div class="sc-info"></div></details>
      <div class="sc-tools">${btn('svg', 'SVG', '导出当前 SVG 图')}${btn('csv', 'CSV', '导出当前数值 CSV')}</div></div>`
    container.replaceChildren(root)
    const find = (q) => root.querySelector(q)
    const plot = find('.sc-plot'),
      selector = find('select'),
      play = find('[data-sc-action=play]')
    const clock = find('[data-sc-time]')
    if (primary) plot.setAttribute('aria-label', '轨迹探针，左右方向键移动轨迹参数 t')
    else if (plane) plot.setAttribute('aria-label', '矢量场探针，使用方向键改变坐标')
    const controls = active.map((p) => ({
      p,
      range: find('[data-sc-p="' + p.key + '"]'),
      num: find('[data-sc-v="' + p.key + '"]'),
    }))
    const snapTo = (p, n) =>
      clamp(+(p.min + Math.round((n - p.min) / p.step) * p.step).toPrecision(14), p.min, p.max)
    const check = (candidate) => {
      if (!candidate || typeof candidate !== 'object') return
      for (const p of spec.params) {
        const n = candidate[p.key]
        if (!finite(n)) continue
        values[p.key] = clamp(n, p.min, p.max)
      }
    }
    const unwrap = (v) => (v?.values && typeof v.values === 'object' ? v.values : v)
    const initial = unwrap(initialValues)
    check(initial)
    if (finite(initialValues?.probe?.x)) probe.x = clamp(initialValues.probe.x, start, end)
    if (linked && !finite(initial?.[linked.key])) values[linked.key] = probe.x
    if (finite(initialValues?.probe?.y))
      probe.y = plane ? clamp(initialValues.probe.y, spec.yMin, spec.yMax) : initialValues.probe.y
    if (primary && finite(initialValues?.probe?.t))
      probe.t = clamp(initialValues.probe.t, primary.min, primary.max)
    const surfaceUI = spec.surface
      ? surfacePanel(spec, {
          id,
          values,
          find,
          plot,
          btn,
          initial: initialValues?.view,
          getProbe: () => probe,
          redraw: draw,
        })
      : null
    const read = () => ({
      values: { ...values },
      metrics: { ...metrics },
      probe: { ...probe },
      ...(samples.length ? { samples: samples.map((s) => ({ ...s })) } : {}),
      ...(vectors.length ? { vectors: vectors.map((v) => ({ ...v })) } : {}),
      ...(surfaceUI ? { view: surfaceUI.read() } : {}),
      ...(odeReading ? { ode: { ...odeReading, states: { ...odeReading.states } } } : {}),
    })
    function solve() {
      if (!spec.ode || solutionKey === JSON.stringify(values)) return
      solutionKey = JSON.stringify(values)
      solution = integrate(spec, values)
      const status = find('.sc-ivp')
      status.classList.toggle('sc-stop', !solution.complete)
      const last = solution.reached === null ? '没有有效初值' : '已算至 x = ' + String(solution.reached)
      const uniform = Math.abs(solution.maxStep - solution.minStep) < solution.maxStep * 1e-8
      const steps = solution.steps
        ? uniform
          ? digits((solution.reached - spec.xMin) / (2 * solution.steps))
          : digits(solution.minStep) + ' 至 ' + digits(solution.maxStep)
        : '无'
      status.innerHTML =
        '<b>RK4 · ' +
        (solution.complete ? '完成' : '提前终止') +
        '</b><span>' +
        html(last) +
        '。' +
        html(solution.reason) +
        '</span>' +
        '<span>接受 ' +
        solution.steps +
        ' 个区间 · 半步长度 ' +
        steps +
        ' · 最大局部误差比 ' +
        digits(solution.maxErrorRatio) +
        '</span>'
    }
    function odeDescription() {
      if (!solution) return ''
      return (
        spec.ode.states
          .map(
            (s) =>
              '<p>' +
              html(s.label) +
              '　' +
              html(s.key) +
              '(' +
              spec.xMin +
              ') = ' +
              html(s.initialExpr) +
              '，d' +
              html(s.key) +
              '/dx = ' +
              html(s.rateExpr) +
              '</p>',
          )
          .join('') +
        '<p>从 x = ' +
        spec.xMin +
        ' 积分至 ' +
        spec.xMax +
        '。初分 256 段，显式四阶 Runge–Kutta 对比一个整步与两个半步，通过后保留后者的端点。未通过的区间再对半划分，每段最多细分 26 层，合计接受不超过 4096 段。</p>' +
        '<p>每个状态的局部误差估计为两种结果之差的绝对值除以 15，容差为 10⁻⁹ + 10⁻⁷ × max(|旧值|, |新值|)。每项误差估计与容差之比不超过 1 才接受。这不能保证全局精度、稳定性或解的唯一性。快速振荡、间断或刚性问题可能需要专用方法复核。</p>' +
        '<p>额外检查非等距内点的速率。若状态快速增长且特征时间 |状态/速率| 连续缩短到全区间长度的十万分之一以下，保守停止，不能据此证明发生奇点。</p>' +
        '<p>探针吸附最近的已接受端点，连线只为阅读。时间播放仅演示已接受的解，速度不对应实际时间。此次共求值 ' +
        solution.evaluations +
        ' 次速率。CSV 含各状态的端点值、半步长度与误差估计。</p>'
      )
    }
    const recalc = () => {
      const key = JSON.stringify([linked ? { ...values, [linked.key]: null } : values, start, end])
      if (memo === key) return
      memo = key
      solve()
      work = budget(1_650_000)
      rows = curveSamples(spec.curves, values, start, end)
      rows.push(...spec.series)
      if (solution)
        rows.unshift(
          ...spec.ode.states.map((s, i) => ({
            label: s.label + ' (' + s.key + ')',
            odeKey: s.key,
            style: 'line',
            points: solution.samples.map((sample) => [sample.x, sample.values[i]]),
          })),
        )
      for (const path of spec.paths) {
        const heavy = path.x.cost + path.y.cost
        const complexity = Math.max(
          1,
          ...[path.min, path.max, at(path, 0.5)].map(
            (t) => path.x.estimate({ ...values, t }) + path.y.estimate({ ...values, t }),
          ),
        )
        const cap = clamp(Math.floor(1_200_000 / (spec.paths.length * complexity)), 9, 129)
        const n = heavy ? cap - (cap % 2 === 0 ? 1 : 0) : 513
        const points = sequence(n, (i) => position(path, at(path, i / (n - 1))))
        rows.push({ label: path.label, path, points, style: 'line' })
      }
      truncated = work.exhausted
      work = null
    }

    function synchronize() {
      controls.forEach(({ p, range, num }) => {
        // Native range inputs round an off-grid value on assignment, including at first render.
        const current = values[p.key]
        range.step = Math.abs(snapTo(p, current) - current) < p.step * 1e-8 ? String(p.step) : 'any'
        range.value = current
        if (document.activeElement !== num) num.value = values[p.key]
      })
    }
    function draw(emit = true) {
      if (destroyed) return
      if (linked) {
        probe.x = values[linked.key]
        if (probe.x < start || probe.x > end) {
          const span = end - start
          start = clamp(probe.x - span / 2, spec.xMin, spec.xMax - span)
          end = start + span
        }
      }
      synchronize()
      if (surfaceUI) {
        const display = surfaceUI.paint()
        mapping = { W: display.W }
        metrics = display.metrics
        if (emit && typeof onChange === 'function') onChange(read())
        return
      }
      recalc()
      if (solution) {
        toggleTimeline()
        const here = nearestSample(solution.samples, probe.x, start, end)
        if (here) probe.x = here.x
        const states = Object.fromEntries(solution.keys.map((key, i) => [key, here ? here.values[i] : null]))
        const { reached, steps, complete, reason, maxErrorRatio } = solution
        odeReading = { states, reached, steps, complete, reason, maxErrorRatio }
      }
      if (!primary && !plane && rows[0]?.integers && rows[0].points.length) {
        const row = rows[0]
        probe.x = row.points.reduce((a, b) =>
          Math.abs(b[0] - probe.x) <= Math.abs(a[0] - probe.x) ? b : a,
        )[0]
      }
      work = budget(1_100_000)
      const dark = document.documentElement.dataset.theme === 'dark'
      const palette = dark ? darkColors : colors,
        color = (i) => palette[i % palette.length]
      const ink = dark ? '#c9dce0' : '#49616a',
        panel = dark ? '#17282f' : '#f7fafb',
        grid = dark ? '#34484f' : '#d5e2e5'
      const W = clamp(Math.round(plot.clientWidth || 740), 300, 1500),
        H = separate
          ? Math.round(clamp(W * 0.28, 182, 255)) * rows.length + 46
          : clamp(Math.round(W * 0.48), 290, 500)
      let L = W < 430 ? 55 : 70,
        R = W - 23,
        T = 35,
        B = H - 52
      const pathMarkers = spec.paths.map((p) => position(p, at(p, progress())))
      if (primary) {
        ;[probe.x, probe.y] = pathMarkers[0]
        clock.value = probe.t
        find('.sc-time output').value = digits(probe.t)
      }
      const state = { ...values, x: probe.x, ...odeReading?.states }
      if (primary) state.t = probe.t
      if ((plane || primary) && !own(values, 'y')) state.y = probe.y
      metrics = Object.fromEntries(spec.metrics.map((m) => [m.label, numberOrNull(m.run(state))]))
      find('.sc-readings').innerHTML = spec.metrics
        .map(
          (m) =>
            `<div><span>${html(m.label)}</span><strong>${digits(metrics[m.label])}${m.unit ? ' ' + html(m.unit) : ''}</strong></div>`,
        )
        .join('')
      const missing = []
      const shapes = spec.shapes
        .map((s, i) => {
          const v = Object.fromEntries(s.fields.map(([key, run]) => [key, run(state)]))
          if (!Object.values(v).every(bounded) || v.r < 0) {
            missing.push(s.label || '图元 ' + (i + 1))
            return null
          }
          return { ...s, ...v }
        })
        .filter(Boolean)
      drawnShapes = shapes
      const ys = []
      let undefinedCount = 0,
        clipped = 0
      for (const row of rows) {
        for (const [x, y] of row.points)
          if (!finite(x) || (x >= start && x <= end)) {
            if (finite(y)) ys.push(y)
            else undefinedCount++
          }
        if (['bars', 'area', 'stem'].includes(row.style)) ys.push(0)
      }
      for (const s of shapes) {
        ys.push(s.y)
        if (s.y2 !== undefined) ys.push(s.y2)
        if (s.r !== undefined) ys.push(s.y - s.r, s.y + s.r)
      }
      if (!ys.length) ys.push(-1, 1)
      ys.sort((a, b) => a - b)
      let min = ys[0],
        max = ys.at(-1)
      if (ys.length > 100 && !solution && !spec.series.length && !shapes.length) {
        const a = ys[Math.floor(ys.length * 0.03)],
          b = ys[Math.floor(ys.length * 0.97)],
          d = b - a
        if (d > 0 && max - min > (undefinedCount ? 6 : 18) * d) {
          const pad = undefinedCount ? 0.5 : 1.3
          min = Math.max(min, a - pad * d)
          max = Math.min(max, b + pad * d)
        }
      }
      const padding = max > min ? (max - min) * 0.1 : Math.max(0.5, Math.abs(max) * 0.2)
      let yMin = spec.yMin ?? min - padding,
        yMax = spec.yMax ?? max + padding
      if (yMax <= yMin) {
        if (spec.yMax === undefined) yMax = yMin + Math.max(1, Math.abs(yMin) * 0.2)
        else yMin = yMax - Math.max(1, Math.abs(yMax) * 0.2)
      }
      if (yWindow) [yMin, yMax] = yWindow
      clipped = ys.filter((y) => y < yMin || y > yMax).length
      const span = end - start
      const bars = rows.filter((r) => r.style === 'bars')
      const gaps = bars.flatMap((r) =>
        r.points
          .slice(1)
          .map(([x], i) => Math.abs(x - r.points[i][0]))
          .filter((d) => d > 0),
      )
      const barWidth = clamp((Math.min(...gaps, span / 4) / span) * (R - L) * 0.67, 1, 54)
      const side = bars.length && !spec.equal ? barWidth / 2 : 0
      L += side
      R -= side
      if (spec.equal) {
        const common = Math.min((R - L) / span, (B - T) / (yMax - yMin))
        const dx = (R - L - span * common) / 2,
          dy = (B - T - (yMax - yMin) * common) / 2
        L += dx
        R -= dx
        T += dy
        B -= dy
      }
      const X = (x) => px(L + ((x - start) / span) * (R - L)),
        Y = (y) => px(B - ((y - yMin) / (yMax - yMin)) * (B - T))
      mapping = { W, H, L, R, T, B, start, end, yMin, yMax }
      const line = (x1, y1, x2, y2, c = ink, w = 1, extra = '') =>
        `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${c}" stroke-width="${w}" ${extra}/>`
      const dot = (x, y, c, r = 3) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${c}"/>`
      const label = (x, y, t, anchor = 'middle', fill = ink) =>
        `<text x="${x}" y="${y}" text-anchor="${anchor}" fill="${fill}">${html(t)}</text>`
      const short = (t) => (t.length > (W - 20) / 12 ? t.slice(0, Math.floor((W - 20) / 12) - 1) + '…' : t)
      let axes = label(10, 19, short(spec.yLabel), 'start') + label(W - 10, H - 9, short(spec.xLabel), 'end')
      for (const v of ticks(start, end, Math.max(2, Math.floor((R - L) / 74))))
        axes += line(X(v), T, X(v), B, v === 0 ? ink : grid) + label(X(v), B + 18, tick(v))
      for (const v of ticks(yMin, yMax, Math.max(2, Math.floor((B - T) / 48))))
        axes += line(L, Y(v), R, Y(v), v === 0 ? ink : grid) + label(L - 7, Y(v) + 4, tick(v), 'end')
      const region = { x: L - side, y: T, width: R - L + 2 * side, height: B - T }
      // Use separate vertical axes when exact formula matches expose
      // different units. All panels share one horizontal coordinate.
      const panels = []
      if (separate) {
        const h = (B - T + 36) / rows.length
        axes = label(W - 10, H - 9, short(spec.xLabel), 'end')
        clipped = 0
        for (const [i, row] of rows.entries()) {
          const top = T + i * h,
            bottom = top + h - 36
          let lo = Infinity,
            hi = -Infinity
          for (const [x, y] of row.points)
            if (x >= start && x <= end && finite(y)) {
              lo = Math.min(lo, y)
              hi = Math.max(hi, y)
            }
          if (!finite(lo)) {
            lo = -1
            hi = 1
          }
          const margin = (hi - lo) * 0.08 || Math.max(0.01, Math.abs(lo) * 0.1)
          lo -= margin
          hi += margin
          const map = (y) => px(bottom - ((y - lo) / (hi - lo)) * (bottom - top))
          panels.push({ map, lo, hi })
          axes +=
            `<g data-sc-scale="${i}">` +
            label(10, top - 13, short(row.label + ' (' + units[i] + ')'), 'start', color(i))
          for (const v of ticks(start, end, Math.max(2, Math.floor((R - L) / 74)))) {
            axes += line(X(v), top, X(v), bottom, v === 0 ? ink : grid)
            if (i === rows.length - 1) axes += label(X(v), B + 18, tick(v))
          }
          for (const v of ticks(lo, hi, Math.max(2, Math.floor((bottom - top) / 40))))
            axes +=
              line(L, map(v), R, map(v), v === 0 ? ink : grid) + label(L - 7, map(v) + 4, tick(v), 'end')
          axes += '</g>'
        }
      }
      let broken = 0
      const plotRow = (row, i) => {
        const axis = panels[i]
        const toY = axis?.map || Y
        const height = axis ? axis.hi - axis.lo : yMax - yMin
        const P = (x, y) => X(x) + ',' + toY(y)
        const c = color(i),
          pts = row.points,
          style = row.style
        if (style === 'scatter' || row.unresolved) {
          if (pts.length > 512) {
            const d = pts
              .map(([x, y]) => (finite(y) && x >= start && x <= end ? 'M' + P(x, y) + 'h.01' : ''))
              .join('')
            return `<path d="${d}" fill="none" stroke="${c}" stroke-linecap="round" stroke-width="5" opacity=".8"/>`
          }
          return pts
            .map(([x, y]) => (finite(y) && x >= start && x <= end ? dot(X(x), toY(y), c, 3.2) : ''))
            .join('')
        }
        if (style === 'stem' || style === 'bars') {
          const w = barWidth / Math.max(1, bars.length),
            offset = bars.indexOf(row) * w - barWidth / 2
          return pts
            .map(([x, y]) =>
              !finite(y) || x < start || x > end
                ? ''
                : style === 'stem'
                  ? line(X(x), Y(0), X(x), Y(y), c, 2) + dot(X(x), Y(y), c, 3.4)
                  : `<rect x="${X(x) + offset}" y="${Math.min(Y(y), Y(0))}" width="${w}" height="${Math.abs(Y(y) - Y(0))}" rx="1" fill="${c}" fill-opacity=".72"/>`,
            )
            .join('')
        }
        const segments = []
        let last = null,
          current = []
        for (const [index, [x, y]] of pts.entries()) {
          let split = !finite(y)
          if (
            !split &&
            row.path &&
            last &&
            (Math.abs(x - last[0]) > span * 0.48 || Math.abs(y - last[1]) > (yMax - yMin) * 0.48)
          ) {
            const mid = position(row.path, at(row.path, (index - 0.5) / (pts.length - 1)))
            if (
              mid[0] === null ||
              mid.some(
                (v, i) =>
                  Math.abs(v - (last[i] + pts[index][i]) / 2) >
                  0.18 * Math.abs(pts[index][i] - last[i]) + 1e-10,
              )
            ) {
              split = true
              broken++
            }
          }
          if (!split && row.run && last && Math.abs(y - last[1]) > height * 0.48) {
            const mid = row.run({ ...values, x: (last[0] + x) / 2 })
            if (!finite(mid) || Math.abs(mid - (last[1] + y) / 2) > 0.15 * Math.abs(y - last[1])) {
              split = true
              broken++
            }
          }
          if (split && current.length) {
            segments.push(current)
            current = []
          }
          last = finite(y) ? [x, y] : null
          if (last) current.push(last)
        }
        if (current.length) segments.push(current)
        return segments
          .map((s) => {
            if (s.length === 1) return dot(X(s[0][0]), toY(s[0][1]), c)
            const path = 'M' + s.map(([x, y]) => P(x, y)).join(' L')
            const area =
              style === 'area'
                ? `<path d="${path} L${P(s.at(-1)[0], 0)} L${P(s[0][0], 0)} Z" fill="${c}" fill-opacity=".17"/>`
                : ''
            return (
              area +
              `<path d="${path}" stroke="${c}" stroke-width="2.35" stroke-linejoin="round" fill="none"/>`
            )
          })
          .join('')
      }
      // Give named outlines their own key. Putting a circle's long caption
      // at its centre otherwise covers points and coincident line endpoints.
      const shapeLegend = []
      const captions = []
      const annotateSeparately = spec.equal && shapes.filter((s) => s.label).length > 1
      const plotShape = (s, i) => {
        const c = color(rows.length + spec.fields.length + i),
          a = X(s.x),
          b = Y(s.y)
        const u = s.x2 === undefined ? a : X(s.x2),
          v = s.y2 === undefined ? b : Y(s.y2)
        let inked = ''
        if (s.kind === 'point') inked = dot(a, b, c, 4.5)
        if (s.kind === 'line' || s.kind === 'arrow') {
          inked = line(a, b, u, v, c, 2.4)
          if (s.kind === 'arrow') {
            const h = Math.atan2(v - b, u - a),
              length = Math.min(12, Math.hypot(v - b, u - a) * 0.56)
            const tail = (f) => px(u - length * Math.cos(h + f)) + ',' + px(v - length * Math.sin(h + f))
            inked += `<polygon points="${tail(0.42)} ${u},${v} ${tail(-0.42)}" fill="${c}"/>`
          }
        }
        if (s.kind === 'circle')
          inked = `<ellipse cx="${a}" cy="${b}" rx="${px((s.r / span) * (R - L))}" ry="${px((s.r / (yMax - yMin)) * (B - T))}" stroke="${c}" stroke-width="2" fill="${c}" fill-opacity=".08"/>`
        if (s.kind === 'rect')
          inked = `<rect x="${Math.min(a, u)}" y="${Math.min(b, v)}" width="${Math.abs(a - u)}" height="${Math.abs(b - v)}" stroke="${c}" stroke-width="2" fill="${c}" fill-opacity=".12"/>`
        if (s.label) {
          const namedPoint = s.kind === 'point' && spec.equal
          const caption = namedPoint ? pointSymbol(s.label) || s.label : s.label
          const width = Array.from(caption).reduce((n, ch) => n + (/[\x00-\x7f]/.test(ch) ? 8 : 13), 2)
          const inView = u >= L && u <= R && v >= T && v <= B
          const inline = inView && (!annotateSeparately || s.kind === 'point' || s.kind === 'label')
          let drawn = false
          if (inline) {
            for (const [X0, Y0] of [
              [u + 7, v - 9],
              [u - width - 7, v - 9],
              [u + 7, v + 19],
              [u - width - 7, v + 19],
              [u - width / 2, v - 9],
              [u - width / 2, v + 19],
            ]) {
              const x0 = clamp(X0, L + 1, R - width - 1),
                x1 = x0 + width,
                y0 = Y0 - 12,
                y1 = Y0 + 4
              if (
                x0 < L ||
                x1 > R ||
                y0 < T ||
                y1 > B ||
                captions.some((d) => x0 < d.x1 + 3 && x1 > d.x0 - 3 && y0 < d.y1 + 2 && y1 > d.y0 - 2)
              )
                continue
              captions.push({ x0, x1, y0, y1, svg: label(x0, Y0, caption, 'start', c) })
              drawn = true
              break
            }
          }
          if (namedPoint)
            shapeLegend.push({ label: s.label + ' (' + digits(s.x) + ', ' + digits(s.y) + ')', c })
          else if (!drawn && (inView || s.kind !== 'label')) shapeLegend.push({ label: s.label, c })
        }
        return inked
      }
      // Sample a regular lattice in data coordinates. Arrow lengths are normalized
      // after the coordinate transform, preserving direction on unequal axes too.
      const columns = clamp(Math.floor((R - L) / 37) * 2 + 1, 5, 23),
        lines = clamp(Math.floor((B - T) / 37) * 2 + 1, 5, 17)
      const fieldKey = JSON.stringify([values, columns, lines, start, end, yMin, yMax])
      if (plane && fieldMemo !== fieldKey) {
        fieldMemo = fieldKey
        const outer = work
        work = budget(850_000)
        fieldRows = spec.fields.map((field) => {
          const vectors = sequence(columns * lines, (i) => {
            const x = start + (((i % columns) + 0.5) / columns) * span
            const y = yMin + ((Math.floor(i / columns) + 0.5) / lines) * (yMax - yMin)
            const sample = { ...values, x, y }
            return [x, y, numberOrNull(field.u.run(sample)), numberOrNull(field.v.run(sample))]
          })
          return { field, vectors }
        })
        fieldTruncated = work.exhausted
        work = outer
      }
      function vector(x, y, u, v, length, center) {
        const size = Math.max(Math.abs(u), Math.abs(v))
        if (!size) return ''
        const a = ((u / size) * (R - L)) / span,
          b = ((-v / size) * (B - T)) / (yMax - yMin)
        const norm = Math.hypot(a, b)
        if (!norm || !finite(norm)) return ''
        const dx = a / norm,
          dy = b / norm,
          stem = length * (center ? 0.5 : 0)
        const x0 = X(x) - dx * stem,
          y0 = Y(y) - dy * stem
        const x1 = x0 + dx * length,
          y1 = y0 + dy * length,
          head = Math.min(length * 0.4, 7)
        const p = (px1, py1) => px(px1) + ',' + px(py1)
        const tip = p(x1, y1),
          wing = (f) => p(x1 - head * dx + f * dy * head * 0.5, y1 - head * dy - f * dx * head * 0.5)
        return 'M' + p(x0, y0) + 'L' + tip + 'M' + wing(1) + 'L' + tip + 'L' + wing(-1)
      }
      const fieldSize = clamp(0.76 * Math.min((R - L) / columns, (B - T) / lines), 4, 30)
      let fieldMissing = 0
      const fieldSVG = fieldRows
        .map(({ vectors }, i) => {
          const c = color(rows.length + i)
          let paths = '',
            zero = ''
          for (const [x, y, u, v] of vectors) {
            if (!finite(u) || !finite(v)) {
              fieldMissing++
              continue
            }
            if (!u && !v) {
              zero += dot(X(x), Y(y), c, 1.8)
              continue
            }
            paths += vector(x, y, u, v, fieldSize, true)
          }
          return `<g data-sc-field="${i}" opacity="${spec.fields.length === 1 ? 0.75 : 0.56}"><path d="${paths}" fill="none" stroke="${c}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>${zero}</g>`
        })
        .join('')
      const probeX = X(probe.x)
      let unsolved = ''
      if (solution && !solution.complete && (solution.reached === null || solution.reached < end)) {
        const edge = solution.reached === null ? L : X(Math.max(start, solution.reached))
        const warning = dark ? '#ffb280' : '#af4f1b'
        unsolved =
          `<rect x="${edge}" y="${T}" width="${Math.max(0, R - edge)}" height="${B - T}" fill="${warning}" fill-opacity=".08"/>` +
          line(edge, T, edge, B, warning, 1.5, 'stroke-dasharray="5 3"') +
          (R - edge > 76 ? label((edge + R) / 2, T + 17, '状态未求解', 'middle', warning) : '')
      }
      let cursor = finite(probe.x) ? line(probeX, T, probeX, B, ink, 1.2, 'stroke-dasharray="4 4"') : ''
      if ((primary || plane) && finite(probe.y))
        cursor += line(L, Y(probe.y), R, Y(probe.y), ink, 1.2, 'stroke-dasharray="4 4"')
      const probeRows = rows.map((row, i) => {
        let x = probe.x,
          y
        if (row.path) {
          ;[x, y] = pathMarkers[spec.paths.indexOf(row.path)]
          if (finite(x) && finite(y))
            cursor += `<g data-sc-marker="${i}">${dot(X(x), Y(y), panel, 7.2)}${dot(X(x), Y(y), color(i), 5)}</g>`
        } else if (finite(x)) {
          if (row.odeKey) y = odeReading.states[row.odeKey]
          else if (row.run && !row.integers) y = row.run(state)
          else if (row.points.length)
            [x, y] = row.points.reduce((best, p) =>
              Math.abs(p[0] - probe.x) < Math.abs(best[0] - probe.x) ? p : best,
            )
          else x = null
          if (finite(y)) {
            const axis = panels[i]
            if (!axis || (y >= axis.lo && y <= axis.hi))
              cursor += dot(X(x), (axis?.map || Y)(y), color(i), 4.3)
            else clipped++
          }
        }
        return { x, y: numberOrNull(y), label: row.label, path: row.path }
      })
      // Snapshot the values actually shown, including the observed x of
      // the nearest measured sample. Do not evaluate formulas a second time.
      samples = probeRows
        .filter((_, i) => !rows[i].odeKey)
        .map((r) => ({ label: r.label, x: numberOrNull(r.x), y: r.y }))
      if (!primary && !plane && probeRows.length) probe.y = probeRows[0].y
      const arrows = spec.fields.map((f, i) => {
        const u = numberOrNull(f.u.run(state)),
          v = numberOrNull(f.v.run(state))
        const valid = [u, v, probe.x, probe.y].every(finite),
          c = color(rows.length + i)
        if (valid) {
          const d = vector(probe.x, probe.y, u, v, fieldSize * 1.7, false)
          cursor +=
            dot(X(probe.x), Y(probe.y), c, 3.6) +
            `<path d="${d}" data-sc-direction="${i}" stroke="${c}" stroke-width="2.8" fill="none" stroke-linejoin="round"/>`
        }
        return { u, v, magnitude: valid ? Math.hypot(u, v) : null, label: f.label }
      })
      vectors = arrows
      const layers = { bars: 0, area: 1, line: 2, stem: 3, scatter: 4 }
      const tracks =
        rows
          .map((r, i) => [r, i])
          .sort(([a], [b]) => layers[a.style] - layers[b.style])
          .map(([r, i]) => plotRow(r, i))
          .join('') +
        shapes
          .map((s, i) => [s, i])
          .sort(([a], [b]) => Number(a.kind === 'point') - Number(b.kind === 'point'))
          .map(([s, i]) => plotShape(s, i))
          .join('')
      plot.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${html(spec.title)}" font-family="Microsoft YaHei, sans-serif" font-size="12">
        <title>${html(spec.title)}</title><rect width="100%" height="100%" rx="10" fill="${panel}"/>
        <defs><clipPath id="${id}-clip"><rect x="${region.x - 2}" y="${region.y - 2}" width="${region.width + 4}" height="${region.height + 4}"/></clipPath></defs>
        ${axes}<g clip-path="url(#${id}-clip)">${unsolved}${fieldSVG}${tracks}${cursor}${captions.map((d) => d.svg).join('')}</g></svg>`
      plot.setAttribute('aria-valuemin', primary ? primary.min : start)
      plot.setAttribute('aria-valuemax', primary ? primary.max : end)
      plot.setAttribute('aria-valuenow', primary ? probe.t : probe.x)
      plot.setAttribute('aria-valuetext', 'x = ' + digits(probe.x) + '，y = ' + digits(probe.y))
      find('.sc-legend').innerHTML = [...rows, ...spec.fields]
        .map(
          (r, i) =>
            `<span style="color:${color(i)}">● ${html(r.label)}${units[i] ? ' · ' + html(units[i]) : ''}</span>`,
        )
        .concat(shapeLegend.map((s) => `<span style="color:${s.c}">● ${html(s.label)}</span>`))
        .join('')
      find('.sc-tip').textContent =
        '探针 x = ' +
        digits(probe.x) +
        (plane || primary
          ? ' · y = ' + digits(probe.y)
          : probeRows.length
            ? ''
            : probe.y === null
              ? ''
              : ' · y = ' + digits(probe.y))
      find('.sc-values').innerHTML =
        probeRows
          .map(
            (r, i) =>
              `<span style="color:${color(i)}">${html(r.label)}${r.path ? ' (' + digits(r.x) + ', ' + digits(r.y) + ')' : (r.x !== probe.x ? ' @ ' + digits(r.x) : '') + ' = ' + digits(r.y)}${units[i] ? ' ' + html(units[i]) : ''}</span>`,
          )
          .join('') +
        arrows
          .map(
            (r, i) =>
              `<span style="color:${color(rows.length + i)}">${html(r.label)} (${digits(r.u)}, ${digits(r.v)}) · 模长 ${digits(r.magnitude)}</span>`,
          )
          .join('')
      const over = work.exhausted || truncated || fieldTruncated
      work = null
      find('.sc-status').textContent = [
        separate ? '各图横轴相同，纵轴单位与刻度不同，请分别读数' : '',
        linked ? '滑杆与探针已联动' : '',
        over ? '已达到单帧运算上限，部分值未计算，请缩小求和或积分范围' : '',
        rows.some((r) => r.unresolved)
          ? '局部波动超出采样分辨率，相关曲线仅显示独立样本。请放大局部或缩小横轴范围'
          : '',
        rows.some((r) => r.sparse) ? '离散样本较多，当前仅显示部分采样点。放大局部可查看更多' : '',
        rows.some((r) => r.invalidStep)
          ? '采样间隔无效，请调节参数使间隔为有限正数'
          : rows.some((r) => r.integers && !r.points.length)
            ? '横轴范围内没有可安全表示的采样点'
            : '',
        undefinedCount ? undefinedCount + ' 个采样值未定义或超范围，已断开' : '',
        fieldMissing ? fieldMissing + ' 个向量未定义，已留空' : '',
        plane ? '等长箭头表示方向，圆点表示零向量' : '',
        broken ? broken + ' 处疑似跳变已断开' : '',
        missing.length ? '图元未定义或半径无效（' + missing.join('、') + '）' : '',
        clipped ? clipped + ' 个值在显示范围外' : '',
        solution
          ? '探针读取最近的已接受端点，方向键逐步移动'
          : primary
            ? '拖动图面沿首条轨迹取点，或用 ← → 调整 t'
            : plane
              ? '拖动图面或按方向键移动探针'
              : '拖动图面或用 ← → 移动探针',
      ]
        .filter(Boolean)
        .join(' · ')
      find('.sc-info').innerHTML =
        '<p>' +
        (spec.equal ? '横纵轴等比例。' : '') +
        html(spec.xLabel) +
        ' ∈ [' +
        digits(start) +
        ', ' +
        digits(end) +
        ']，' +
        (separate
          ? panels
              .map(
                (p, i) =>
                  html(rows[i].label) +
                  ' (' +
                  html(units[i]) +
                  ') ∈ [' +
                  digits(p.lo) +
                  ', ' +
                  digits(p.hi) +
                  ']',
              )
              .join('，')
          : html(spec.yLabel) + ' ∈ [' + digits(yMin) + ', ' + digits(yMax) + ']') +
        '。</p>' +
        spec.params
          .map(
            (p) =>
              '<p>' +
              html(p.label) +
              '（' +
              html(p.key) +
              '）∈ [' +
              digits(p.min) +
              ', ' +
              digits(p.max) +
              '] ' +
              html(p.unit) +
              '，步长 ' +
              digits(p.step) +
              '</p>',
          )
          .join('') +
        odeDescription() +
        rows
          .filter((r) => !r.path && !r.odeKey)
          .map(
            (r) =>
              '<p>' +
              html(r.label) +
              (r.run ? ' = ' + html(r.expr) : '') +
              ' · ' +
              r.points.length +
              (r.run
                ? r.integers
                  ? r.grid
                    ? ' 个离散采样点 · 间隔 ' + html(r.spacing) + ' = ' + digits(r.step)
                    : ' 个整数采样点'
                  : r.unresolved
                    ? ' 个独立采样点'
                    : ' 个等距采样点'
                : ' 个数据点') +
              '</p>',
          )
          .join('') +
        rows
          .filter((r) => r.path)
          .map(
            (r) =>
              '<p>' +
              html(r.label) +
              ' · (x, y) = (' +
              html(r.path.exprX) +
              ', ' +
              html(r.path.exprY) +
              ')，t ∈ [' +
              digits(r.path.min) +
              ', ' +
              digits(r.path.max) +
              ']，' +
              r.points.length +
              ' 个等距采样点。</p>',
          )
          .join('') +
        (primary
          ? '<p>轨迹按参数递增方向循环，播放速度仅供演示。' +
            (spec.paths.length > 1 ? '各条轨迹使用各自区间的相同进度，指标使用首条轨迹的 t。' : '') +
            '</p>'
          : '') +
        spec.fields
          .map(
            (f) =>
              '<p>' +
              html(f.label) +
              ' · (u, v) = (' +
              html(f.exprU) +
              ', ' +
              html(f.exprV) +
              ')，' +
              columns +
              ' × ' +
              lines +
              ' 个采样点。</p>',
          )
          .join('') +
        spec.metrics.map((m) => '<p>' + html(m.label) + ' = ' + html(m.expr) + '</p>').join('') +
        (spec.shapes.length ? '<p>图元坐标由当前参数计算。横轴 x 在图元及指标中读取探针位置。</p>' : '') +
        '<p>角度用弧度。数值采样可能漏掉奇点、尖峰与高频波动。积分采用自适应数值估计，光滑表达式按链式法则求导，分段处再比较两侧差分。无法可靠计算时显示未定义。原始序列的探针取最近样本。</p>'
      if (emit && typeof onChange === 'function') onChange(read())
    }

    function stop() {
      playing = false
      cancelAnimationFrame(frame)
      if (play) {
        play.textContent = '播放'
        play.setAttribute('aria-label', '播放')
      }
    }
    const timelineEnd = () => Math.min(end, solution?.reached ?? start)
    const animationValue = () =>
      selector?.value === '@t'
        ? probe.t
        : selector?.value === '@ode'
          ? probe.x >= timelineEnd()
            ? start
            : Math.max(start, probe.x)
          : values[selector?.value]
    function toggleTimeline() {
      if (!timeline) return
      play.disabled = selector.value === '@ode' && !(timelineEnd() > start)
      play.title = play.disabled ? '当前视窗没有可播放的有效积分区间' : ''
      if (play.disabled && playing) stop()
    }
    if (clock) {
      clock.oninput = () => {
        stop()
        probe.t = Number(clock.value)
        draw()
      }
      clock.onkeydown = (e) => {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
        e.preventDefault()
        stop()
        probe.t = clamp(probe.t + time.step * (e.key === 'ArrowLeft' ? -1 : 1), time.min, time.max)
        draw()
      }
    }
    function animate(now) {
      if (!playing || destroyed) return
      if (!root.isConnected) {
        stop()
        return
      }
      if (now - timestamp >= 40) {
        const p = playable.find((v) => v.key === selector.value)
        if (p === timeline) {
          const last = timelineEnd()
          animationPosition = Math.min(
            last,
            animationPosition + ((last - start) * Math.min(120, now - timestamp)) / 5600,
          )
          timestamp = now
          probe.x = animationPosition
          draw()
          if (animationPosition >= last) {
            stop()
            return
          }
          frame = requestAnimationFrame(animate)
          return
        }
        animationPosition += (direction * (p.max - p.min) * Math.min(120, now - timestamp)) / 5600
        if (p === time && animationPosition >= p.max) {
          animationPosition = p.min + ((animationPosition - p.min) % (p.max - p.min))
        } else if (animationPosition >= p.max || animationPosition <= p.min) {
          direction *= -1
          animationPosition = clamp(animationPosition, p.min, p.max)
        }
        const next = snapTo(p, animationPosition)
        timestamp = now
        if (p === time) {
          probe.t = animationPosition
          draw()
        } else if (values[p.key] !== next) {
          values[p.key] = next
          draw()
        }
      }
      frame = requestAnimationFrame(animate)
    }
    function zoom(factor) {
      const span = end - start,
        original = spec.xMax - spec.xMin
      const size = clamp(span * factor, solution ? original / 128 : original / 4096, original)
      const target = finite(probe.x) ? clamp(probe.x, start, end) : (start + end) / 2
      const newStart = clamp(target - ((target - start) / span) * size, spec.xMin, spec.xMax - size)
      if (spec.equal && finite(spec.yMin) && finite(spec.yMax)) {
        const lo = mapping.yMin,
          hi = mapping.yMax
        const y = finite(probe.y) ? clamp(probe.y, lo, hi) : (lo + hi) / 2
        const delta = ((spec.yMax - spec.yMin) * size) / original
        const a = clamp(y - ((y - lo) / (hi - lo)) * delta, spec.yMin, spec.yMax - delta)
        yWindow = [a, a + delta]
      }
      if (!(newStart + size > newStart)) return
      start = newStart
      end = newStart + size
      draw()
    }
    function drag(e) {
      if (activePointer !== e.pointerId) return
      const rect = plot.getBoundingClientRect(),
        m = mapping
      const mx = ((e.clientX - rect.left) * m.W) / rect.width,
        my = ((e.clientY - rect.top) * m.H) / rect.height
      if (primary) {
        const row = rows.find((r) => r.path === primary)
        let best = Infinity,
          index = -1
        for (const [i, [x, y]] of row.points.entries()) {
          if (!finite(x) || !finite(y) || x < start || x > end || y < m.yMin || y > m.yMax) continue
          const dx = m.L + ((x - start) / (end - start)) * (m.R - m.L) - mx
          const dy = m.B - ((y - m.yMin) / (m.yMax - m.yMin)) * (m.B - m.T) - my
          const d = dx * dx + dy * dy
          if (d < best) {
            index = i
            best = d
          }
        }
        if (index >= 0) {
          stop()
          probe.t = at(primary, index / (row.points.length - 1))
          draw()
        }
        return
      }
      const fraction = clamp((mx - m.L) / (m.R - m.L || 1), 0, 1)
      probe.x = start + fraction * (end - start)
      if (linked) values[linked.key] = clamp(snapTo(linked, probe.x), start, end)
      if (plane || !rows.length)
        probe.y = m.yMax - clamp((my - m.T) / (m.B - m.T || 1), 0, 1) * (m.yMax - m.yMin)
      draw()
    }
    plot.onpointerdown = (e) => {
      if (e.button !== 0 || !e.isPrimary) return
      if (timeline || linked) stop()
      plot.focus({ preventScroll: true })
      plot.setPointerCapture(e.pointerId)
      activePointer = e.pointerId
      drag(e)
    }
    plot.onpointermove = drag
    plot.onpointerup =
      plot.onpointercancel =
      plot.onlostpointercapture =
        () => {
          activePointer = null
        }
    plot.onkeydown = (e) => {
      if (
        !['ArrowLeft', 'ArrowRight', 'Home', 'End', '+', '=', '-'].includes(e.key) &&
        !(plane && !primary && ['ArrowUp', 'ArrowDown'].includes(e.key))
      )
        return
      e.preventDefault()
      if (['+', '=', '-'].includes(e.key)) return zoom(e.key === '-' ? 2 : 0.5)
      if (primary) {
        stop()
        const step = (primary.max - primary.min) / (e.shiftKey ? 20 : 200)
        probe.t =
          e.key === 'Home'
            ? primary.min
            : e.key === 'End'
              ? primary.max
              : clamp(probe.t + (e.key === 'ArrowLeft' ? -step : step), primary.min, primary.max)
        draw()
        return
      }
      if (plane && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
        const { yMin, yMax } = mapping
        probe.y = clamp(
          probe.y + ((e.key === 'ArrowUp' ? 1 : -1) * (yMax - yMin)) / (e.shiftKey ? 20 : 200),
          yMin,
          yMax,
        )
        draw()
        return
      }
      if (solution) stop()
      if (solution && !e.shiftKey && ['ArrowLeft', 'ArrowRight'].includes(e.key)) {
        const here = nearestSample(solution.samples, probe.x, start, end)
        const index = here ? solution.samples.indexOf(here) : -1
        const target = index < 0 ? null : solution.samples[index + (e.key === 'ArrowLeft' ? -1 : 1)]
        if (target && target.x >= start && target.x <= end) {
          probe.x = target.x
          draw()
          return
        }
      }
      if (!plane && rows[0]?.sparse && ['ArrowLeft', 'ArrowRight'].includes(e.key)) {
        const pts = rows[0].points,
          index = pts.findIndex((p) => p[0] === probe.x)
        const next = clamp(
          index + (e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 10 : 1),
          0,
          pts.length - 1,
        )
        probe.x = pts[next][0]
        draw()
        return
      }
      const step = linked
        ? linked.step * (e.shiftKey ? 10 : 1)
        : !plane && rows[0]?.integers && !rows[0].invalidStep
          ? rows[0].step
          : (end - start) / (e.shiftKey ? 20 : 200)
      probe.x =
        e.key === 'Home'
          ? start
          : e.key === 'End'
            ? end
            : clamp(probe.x + (e.key === 'ArrowLeft' ? -step : step), start, end)
      if (linked) values[linked.key] = clamp(+probe.x.toPrecision(14), linked.min, linked.max)
      draw()
    }
    controls.forEach(({ p, range, num }) => {
      range.oninput = () => {
        stop()
        values[p.key] = snapTo(p, Number(range.value))
        draw()
      }
      range.onkeydown = (e) => {
        if (range.step !== 'any' || !['ArrowLeft', 'ArrowRight', 'ArrowDown', 'ArrowUp'].includes(e.key))
          return
        e.preventDefault()
        stop()
        const index = (values[p.key] - p.min) / p.step
        const next = ['ArrowLeft', 'ArrowDown'].includes(e.key) ? Math.floor(index) : Math.ceil(index)
        values[p.key] = snapTo(p, p.min + next * p.step)
        draw()
      }
      num.oninput = () => {
        stop()
        if (num.validity.valid && finite(num.valueAsNumber)) {
          values[p.key] = num.valueAsNumber
          draw()
        }
      }
      num.onchange = num.onblur = () => {
        if (finite(num.valueAsNumber)) values[p.key] = clamp(num.valueAsNumber, p.min, p.max)
        num.value = values[p.key]
        draw()
      }
      num.onkeydown = (e) => {
        if (e.key === 'Enter') {
          e.preventDefault()
          num.blur()
        }
      }
    })
    const csvCell = (v) => {
      const s = String(v ?? '')
      return '"' + (typeof v === 'string' && /^\s*[=+@-]/.test(s) ? "'" : '') + s.replace(/"/g, '""') + '"'
    }
    function exportedSVG() {
      const svg = plot.firstElementChild.cloneNode(true)
      const legend = find('.sc-legend')
      if (!surfaceUI && legend.children.length) {
        const { width, height } = svg.viewBox.baseVal
        const ctx = document.createElement('canvas').getContext('2d')
        if (ctx) ctx.font = '12px "Microsoft YaHei", sans-serif'
        let top = height
        for (const entry of legend.children) {
          const write = (value) => {
            const label = document.createElementNS('http://www.w3.org/2000/svg', 'text')
            label.setAttribute('x', '12')
            label.setAttribute('y', String((top += 19)))
            label.setAttribute('fill', entry.style.color)
            label.textContent = value
            svg.append(label)
          }
          let line = '',
            used = 0
          for (const ch of entry.textContent) {
            const advance = ctx ? ctx.measureText(ch).width : 13
            if (used + advance > width - 28 && line) {
              write(line)
              line = ''
              used = 0
            }
            line += ch
            used += advance
          }
          if (line) write(line)
        }
        svg.setAttribute('height', String(top + 12))
        svg.setAttribute('viewBox', `0 0 ${width} ${top + 12}`)
      }
      return new XMLSerializer().serializeToString(svg)
    }
    function exportPlot(kind) {
      const csv = surfaceUI
        ? surfaceUI.csv()
        : solution
          ? [
              [
                spec.xLabel || 'x',
                ...spec.ode.states.map((s) => s.label + ' [' + s.key + ']'),
                '半步长度',
                ...solution.keys.map((k) => k + ' 局部误差估计'),
                '最大局部误差比',
                '状态',
              ],
              ...solution.samples.map((s, i) => [
                s.x,
                ...s.values,
                s.step,
                ...(s.errors || solution.keys.map(() => '')),
                s.ratio,
                i === solution.samples.length - 1 ? solution.reason : '',
              ]),
              ...(!solution.samples.length
                ? [[...Array(3 + 2 * solution.keys.length).fill(''), solution.reason]]
                : []),
            ]
          : [
              ['种类', '名称', 'x', 'y 或值', '单位', 't', 'u', 'v'],
              ...spec.params.map((p) => ['参数', p.label, '', values[p.key], p.unit, '', '', '']),
              ...spec.metrics.map((m) => [
                '指标',
                m.label,
                probe.x,
                metrics[m.label],
                m.unit,
                probe.t ?? '',
                '',
                '',
              ]),
              ...rows.flatMap((r) =>
                r.points.map(([x, y], i) => [
                  r.path ? '参数轨迹' : r.run ? '函数采样' : '序列',
                  r.label,
                  x,
                  y,
                  '',
                  r.path ? at(r.path, i / (r.points.length - 1)) : '',
                  '',
                  '',
                ]),
              ),
              ...fieldRows.flatMap((r) =>
                r.vectors.map(([x, y, u, v]) => ['矢量', r.field.label, x, y, '', '', u, v]),
              ),
            ]
      if (kind === 'csv' && !surfaceUI && !solution && drawnShapes.length) {
        csv[0].push('x2', 'y2', '半径')
        for (let i = 1; i < csv.length; i++) csv[i].push('', '', '')
        const kindName = {
          circle: '圆心',
          line: '线段',
          rect: '矩形',
          arrow: '箭头',
          point: '点',
          label: '标注',
        }
        for (const s of drawnShapes)
          csv.push([kindName[s.kind], s.label, s.x, s.y, '', '', '', '', s.x2, s.y2, s.r])
      }
      const data =
        kind === 'csv' ? '\ufeff' + csv.map((r) => r.map(csvCell).join(',')).join('\r\n') : exportedSVG()
      const url = URL.createObjectURL(
        new Blob([data], { type: kind === 'csv' ? 'text/csv;charset=utf-8' : 'image/svg+xml;charset=utf-8' }),
      )
      const a = document.createElement('a')
      a.href = url
      a.download = '研习室-实验.' + kind
      a.click()
      setTimeout(() => URL.revokeObjectURL(url), 3000)
    }
    if (selector)
      selector.onchange = () => {
        toggleTimeline()
        animationPosition = animationValue()
        direction = 1
      }
    const locate = find('.sc-locate')
    const editLocation = find('[data-sc-action=locate]')
    const atInput = (k) => find('[data-sc-at="' + k + '"]')
    const atMessage = find('.sc-locate-error')
    const openLocation = (show) => {
      stop()
      locate.hidden = !show
      editLocation.setAttribute('aria-expanded', String(show))
      atMessage.textContent = ''
      if (!show) {
        editLocation.focus({ preventScroll: true })
        return
      }
      for (const k of axes) atInput(k).value = finite(probe[k]) ? String(probe[k]) : ''
      const target = atInput(axes[0])
      target.focus()
      target.select()
    }
    const applyLocation = () => {
      const next = {}
      for (const k of axes) {
        const input = atInput(k),
          raw = input.value.trim()
        const [min, max] = domain(k)
        try {
          if (!raw) throw Error('请填写 ' + k + ' 坐标。')
          const num = evaluate(raw, values)
          if (!finite(num)) throw Error(k + ' 坐标无定义，请核对算式。')
          if (num < min || num > max)
            throw Error(k + ' 必须在 ' + digits(min) + ' 和 ' + digits(max) + ' 之间。')
          if (k === 'x' && solution && (!solution.samples.length || num > solution.reached))
            throw Error(
              solution.samples.length
                ? '求解只到 ' + digits(solution.reached) + '，请在已求解范围内定位。'
                : '当前条件下没有可读的求解点。',
            )
          next[k] = num
        } catch (e) {
          atMessage.textContent = e.message
          input.focus()
          return
        }
      }
      stop()
      if (surfaceUI) surfaceUI.set({ ...surfaceUI.read(), centerX: next.x, centerY: next.y })
      else if (
        !primary &&
        (next.x < start || next.x > end || (yWindow && plane && (next.y < yWindow[0] || next.y > yWindow[1])))
      ) {
        start = spec.xMin
        end = spec.xMax
        yWindow = null
      }
      Object.assign(probe, next)
      if (linked) values[linked.key] = probe.x
      draw()
      const moved = axes.some((k) => probe[k] !== next[k])
      if (moved) {
        for (const k of axes) atInput(k).value = String(probe[k])
        atMessage.textContent =
          '已定位到最近的可用采样点。' + axes.map((k) => k + ' = ' + digits(probe[k])).join('，')
        return
      }
      openLocation(false)
    }
    locate.onkeydown = (e) => {
      if (e.isComposing) return
      if (e.key === 'Escape' || (e.key === 'Enter' && e.target.tagName === 'INPUT')) {
        e.stopPropagation()
        e.preventDefault()
        if (e.key === 'Escape') openLocation(false)
        else applyLocation()
      }
    }

    root.onclick = (e) => {
      const act = e.target.closest('[data-sc-action]')?.dataset.scAction
      if (!act) return
      if (act === 'locate') return openLocation(locate.hidden)
      if (act === 'apply-at') return applyLocation()
      if (act === 'exit-at') return openLocation(false)
      if (!locate.hidden && (act === 'reset' || act === 'play')) openLocation(false)
      if (surfaceUI?.handle(act)) return
      if (act === 'in' || act === 'out') {
        if (timeline) stop()
        return zoom(act === 'in' ? 0.5 : 2)
      }
      if (act === 'play') {
        if (playing) return stop()
        playing = true
        timestamp = performance.now()
        direction = 1
        animationPosition = animationValue()
        play.textContent = '暂停'
        play.setAttribute('aria-label', '暂停')
        frame = requestAnimationFrame(animate)
        return
      }
      if (act === 'reset') {
        stop()
        spec.params.forEach((p) => (values[p.key] = p.value))
        start = spec.xMin
        end = spec.xMax
        yWindow = null
        probe = initialProbe()
        surfaceUI?.set()
        draw()
        return
      }
      exportPlot(act)
    }
    surfaceUI?.bind()
    let resizeFrame = null
    const observer = new ResizeObserver(() => {
      if (destroyed || resizeFrame !== null) return
      resizeFrame = requestAnimationFrame(() => {
        resizeFrame = null
        if (destroyed) return
        const next = clamp(Math.round(plot.clientWidth || 740), 300, 1500)
        if (mapping?.W !== next) draw(false)
      })
    })
    const theme = new MutationObserver(() => draw(false))
    draw(false)
    observer.observe(plot)
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    return {
      read,
      pause: stop,
      activeParameters: () => active.map((p) => p.key),
      set(next) {
        if (destroyed) return
        stop()
        check(unwrap(next))
        if (finite(next?.probe?.x)) probe.x = clamp(next.probe.x, start, end)
        if (linked && finite(next?.probe?.x) && !finite(unwrap(next)?.[linked.key]))
          values[linked.key] = clamp(next.probe.x, spec.xMin, spec.xMax)
        if (finite(next?.probe?.y)) probe.y = plane ? clamp(next.probe.y, spec.yMin, spec.yMax) : next.probe.y
        if (primary && finite(next?.probe?.t)) probe.t = clamp(next.probe.t, primary.min, primary.max)
        if (surfaceUI && next?.view) surfaceUI.set(next.view)
        draw()
      },
      destroy() {
        destroyed = true
        stop()
        if (resizeFrame !== null) cancelAnimationFrame(resizeFrame)
        observer.disconnect()
        theme.disconnect()
        root.remove()
      },
    }
  }

  globalThis.Scene = Object.freeze({
    evaluate,
    validate,
    inspect,
    mount,
    solveODE,
    roundDecimal,
    geometryBounds,
    pointSymbol,
  })
})()
