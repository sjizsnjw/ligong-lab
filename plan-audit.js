// Check only directly evaluable assertions. Sources, not generated summaries
// or extracted formula cards, supply all function definitions and parameters.
;((root) => {
  'use strict'
  const node = typeof module !== 'undefined' && module.exports
  if (node && !root.Scene) require('./scene.js')
  const list = (value) => (Array.isArray(value) ? value : [])
  const fields = ['goal', 'method', 'reason', 'title']
  const variable = String.raw`[A-Za-zΑ-Ωα-ω][A-Za-z0-9_]{0,15}`
  const numeral = String.raw`[+\-−]?(?:[0-9]{1,12}(?:\.[0-9]{1,10})?|\.[0-9]{1,10})(?:[eE][+\-]?\d{1,2})?`
  const exactNumber = new RegExp('^' + numeral + '$')
  const singleVariable = new RegExp('^' + variable + '$')
  const names = {
    alpha: 'α',
    beta: 'β',
    gamma: 'γ',
    delta: 'δ',
    epsilon: 'ε',
    theta: 'θ',
    kappa: 'κ',
    lambda: 'λ',
    mu: 'μ',
    nu: 'ν',
    rho: 'ρ',
    sigma: 'σ',
    tau: 'τ',
    phi: 'φ',
    omega: 'ω',
    pi: 'π',
  }
  const unary = new Set([
    'exp',
    'sqrt',
    'abs',
    'sin',
    'cos',
    'tan',
    'ln',
    'log10',
    'log2',
    'sinh',
    'cosh',
    'tanh',
  ])
  const bad = () => {
    throw Error('unverifiable')
  }
  const numeric = (x) => typeof x === 'number' && Number.isFinite(x) && Math.abs(x) < 1e12
  const num = (x) => Number(x.replace('−', '-'))
  const quantity =
    '°C|°F|K|km|cm|mm|kg|ms|μs|ns|min|rad|mV|kV|mA|μA|kΩ|Hz|kHz|MHz|kPa|Pa|mW|kW|kJ|mol|[smhVANJWFΩg]|秒钟|毫秒|微秒|分钟|小时|千米|厘米|毫米|千克|克|米|秒|摄氏度|华氏度|伏特|伏|安培|牛顿|弧度'
  const unitRx = new RegExp('^(?:' + quantity + ')(?![A-Za-z0-9_Α-Ωα-ω/·×*^²³%])')
  const unitAlias = {
    秒钟: 's',
    秒: 's',
    毫秒: 'ms',
    微秒: 'μs',
    分钟: 'min',
    小时: 'h',
    米: 'm',
    厘米: 'cm',
    毫米: 'mm',
    千米: 'km',
    千克: 'kg',
    克: 'g',
    摄氏度: '°C',
    华氏度: '°F',
    伏特: 'V',
    伏: 'V',
    安培: 'A',
    牛顿: 'N',
    弧度: 'rad',
  }
  const unitOf = (u) => unitAlias[u] || u || ''
  const clean = (s) =>
    s
      .replace(/²/g, '^2')
      .replace(/³/g, '^3')
      .normalize('NFKC')
      .replace(/[−﹣]/g, '-')
      .replace(/[×⋅·]/g, '*')
      .replace(/÷/g, '/')
      .replace(/∗/g, '*')
      .replace(/\\(?:,|!|;|:|quad\b|qquad\b|[()[\]])/g, ' ')
      .replace(/\$/g, '')
      .replace(/\\(?:left|right)(?=[\s()])/g, '')
      .replace(/\\(?:text|mathrm|operatorname)\s*\{([A-Za-zΩ°μ]{1,14})\}/g, '$1')
      .replace(/\^?(?:\{\\circ\}|\\circ)/g, '°')
      .replace(/°\s+([CF])/g, '°$1')
      .replace(/\\(?:times|cdot)\b/g, '*')
      .replace(/\\div\b/g, '/')
      .replace(/\\([A-Za-z]{1,18})/g, (v, k) => (Object.hasOwn(names, k) ? names[k] : unary.has(k) ? k : v))
      .replace(/\\(?:approx|simeq)/g, '≈')
      .replace(/\*\*/g, '^')

  // Collapse only a small subset of unambiguous TeX. A slash followed by
  // implicit multiplication (e.g. 1/2x) will be rejected by the tokenizer.
  function simplify(raw) {
    if (!raw || raw.length > 360) bad()
    let s = clean(raw)
    for (let n = 0; n < 7; n++) {
      const next = s
        .replace(/\\(?:dfrac|tfrac|frac)\s*\{([^{}]{1,180})\}\s*\{([^{}]{1,180})\}/g, '(($1)/($2))')
        .replace(/sqrt\s*\{([^{}]{1,180})\}/g, 'sqrt($1)')
        .replace(/\^\s*\{([^{}]{1,180})\}/g, '^($1)')
      if (next === s) break
      if (next.length > 420) bad()
      s = next
    }
    return s.trim()
  }
  const exprToken =
    /\s+|(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?|[A-Za-z][A-Za-z0-9_]{0,15}|[Α-Ωα-ω]|[+\-*/^()]/y
  function tokenize(raw) {
    const s = simplify(raw),
      tokens = []
    for (let i = 0, depth = 0; i < s.length;) {
      exprToken.lastIndex = i
      const match = exprToken.exec(s)
      if (!match || tokens.length > 112) bad()
      const word = match[0]
      i += word.length
      if (!word.trim()) continue
      if ((word === '(' && ++depth > 14) || (word === ')' && --depth < 0)) bad()
      tokens.push(word)
    }
    if (!tokens.length) bad()
    return tokens
  }
  // Scientific prefixes which merely start with a number are not answers.
  const unsafeTail =
    /^(?:[A-Za-zΑ-Ωα-ω0-9_.+\-−*/^=×÷±%°~～至到(（!…]|\\(?:times|cdot|div|pm|frac|dfrac|left)|[、,]\s*[+\-−]?\d)/
  const ambiguous =
    /错误|错把|错了|写错|误区|错解|误(?:写|算|以|认为|判|读|填|得)|不等于|不应|并非|不要|是否|对吗|[?？]|不正确|可能是|接近于|有人说|小于|大于|至少为|不超过|应该吗|判断|反驳|辨析|排除|不成立|误差范围/
  const changed = /(?:翻倍|加倍|减半|变为|改变|改为|调整到|改成|翻番|取不同|换成|不同参数|另取|取值范围)/
  const restricted =
    /分段|定义域|仅当|仅适用|角度制|度数制|只适用|当\s*[a-zA-Z]\s*(?:大于|小于|不等于)|[<>≥≤≠∈]|\\(?:le|ge|ne|lt|gt|in)\b/
  function insert(map, k, v) {
    if (map.has(k) && map.get(k) !== v) map.set(k, null)
    else map.set(k, v)
  }
  function assignments(text) {
    const found = []
    const re = new RegExp(
      '(?<![A-Za-z0-9_Α-Ωα-ω])(' +
        variable +
        ')\\s*(?:=(?!=)|设为|取值为|取|为)\\s*(' +
        numeral +
        ')(?![.\\d])',
      'g',
    )
    for (const m of text.matchAll(re)) {
      if (found.length >= 96) bad()
      const tail = text.slice(m.index + m[0].length, m.index + m[0].length + 64).trimStart()
      const unit = unitRx.exec(tail)?.[0] || ''
      const rest = tail.slice(unit.length).trimStart()
      const uncertain =
        unsafeTail.test(rest) ||
        /^(?:或|及|和)\s*[-+\d]|^(?:左右|上下|范围|以上|以下|度|倍|至|分之|约|磅|千瓦)/.test(rest)
      found.push({ key: m[1], value: num(m[2]), unit: unitOf(unit), uncertain, index: m.index })
    }
    return found
  }

  function eligible(slot, catalog) {
    if (!slot.course || !Array.isArray(slot.refs) || slot.refs.length > 180) return []
    if (slot.catalog && catalog?.id && slot.catalog !== catalog.id) return []
    const courses = list(catalog?.courses)
    if (courses.length > 64) return []
    const matches = courses.filter((c) => c?.name === slot.course)
    if (matches.length !== 1) return []
    const course = matches[0]
    if (list(course.chapters).length > 250 || list(course.formulas).length > 400) return []
    const refs = new Set()
    for (const item of [...list(course.chapters), ...list(course.formulas)]) {
      if (list(item?.refs).length > 180) return []
      for (const id of list(item?.refs)) refs.add(id)
    }
    const sources = list(catalog?.sources),
      seen = new Set(),
      chosen = []
    if (sources.length > 180) return []
    let budget = 180000
    for (const s of sources) {
      if (!s || !slot.refs.includes(s.id) || typeof s.id !== 'string' || !/^S\d{1,4}$/.test(s.id)) continue
      if (seen.has(s.id)) return []
      seen.add(s.id)
      if (!refs.has(s.id) || (s.role != null && s.role !== 'course') || s.image || typeof s.text !== 'string')
        continue
      if ((budget -= s.text.length) < 0 || chosen.length >= 12) return []
      if (s.text.trim()) chosen.push(s)
    }
    return chosen
  }

  function context(sources, slot) {
    const defs = new Map(),
      params = new Map(),
      units = new Map(),
      outputs = new Map(),
      changes = new Map()
    const equivalence = [],
      origins = new Map()
    let count = 0
    for (const source of sources) {
      const text = clean(source.text)
      origins.set(source.id, source.sourceId || source.id)
      const symbols = assignments(text)
      for (const a of symbols) {
        if (a.unit && !a.uncertain) insert(units, a.key, a.unit)
        const prior = params.get(a.key)
        if (
          a.uncertain ||
          !numeric(a.value) ||
          prior === null ||
          (prior && (a.value !== prior.value || a.unit !== prior.unit))
        )
          params.set(a.key, null)
        else params.set(a.key, { value: a.value, unit: a.unit, source: source.id })
      }
      const unitDecl = new RegExp(
        '(?<![A-Za-z0-9_])(' +
          variable +
          ')(\\s*\\(\\s*' +
          variable +
          '\\s*\\))?\\s*(?:的)?单位(?:为|是|用|[:=])?\\s*(' +
          quantity +
          ')(?![A-Za-z0-9/·^])',
        'g',
      )
      for (const m of text.matchAll(unitDecl)) {
        if (outputs.size + units.size > 120) bad()
        insert(m[2] ? outputs : units, m[1], unitOf(m[3]))
      }
      const definition = new RegExp(
        '(?<![A-Za-z0-9_Α-Ωα-ω])(' + variable + ')\\s*\\(\\s*(' + variable + ')\\s*\\)\\s*=(?!=)\\s*',
        'g',
      )
      for (const m of text.matchAll(definition)) {
        const [, name, x] = m
        if (unary.has(name) || name === x) continue
        if (defs.size > 32 || outputs.size > 64 || ++count > 80) bad()
        const at = m.index + m[0].length
        const line = text.slice(at, at + 420)
        const raw = line.split(/[,;。\n、!?:]/, 1)[0].trim()
        const tail = line.trimStart().slice(raw.length)
        const unit = tail.match(/^\s*[,;。]?\s*单位(?:为|是|用|[:=])?\s*([^\s,;。]+)/)?.[1]
        const tagged = unit && unitRx.exec(unit)?.[0]
        if (tagged) insert(outputs, name, unitOf(tagged))
        let body = raw.replace(/\.$/, '')
        const suffix = new RegExp('\\s+(' + quantity + ')$').exec(body)
        if (
          suffix &&
          !params.has(suffix[1]) &&
          suffix[1] !== x &&
          !/[+\-*/^]\s*$/.test(body.slice(0, suffix.index))
        ) {
          insert(outputs, name, unitOf(suffix[1]))
          body = body.slice(0, suffix.index)
        }
        try {
          const statement =
            text
              .slice(Math.max(0, m.index - 90), m.index)
              .split(/[。\n;]/)
              .at(-1) + line.split(/[。\n;]/, 1)[0]
          if (!body || ambiguous.test(statement) || restricted.test(statement)) bad()
          const tokens = tokenize(body)
          const prior = defs.get(name)
          if (prior === null || (prior && (prior.x !== x || prior.tokens.join(' ') !== tokens.join(' '))))
            bad()
          defs.set(name, { x, tokens, source: source.id, body })
          // Subtraction from a constant preserves the units of the inner
          // function. This does not hold for arbitrary products or powers.
          const form = tokens.join('')
          const simple = new RegExp(
            '^(?:[+\\-]?(?:\\d+(?:\\.\\d+)?[+\\-])?)(' +
              variable +
              ')\\(' +
              x +
              '\\)(?:[+\\-]\\d+(?:\\.\\d+)?)?$',
          ).exec(form)
          if (simple) equivalence.push([name, simple[1]])
        } catch {
          defs.set(name, null)
        }
      }
    }
    for (let n = 0; n < 4; n++)
      for (const [a, b] of equivalence) {
        if (outputs.has(a)) insert(outputs, b, outputs.get(a))
        if (outputs.has(b)) insert(outputs, a, outputs.get(b))
      }
    for (const [name, d] of defs) {
      if (!d) continue
      const { tokens, x } = d
      // A simple dimensionless exponential ratio uses like units. Arbitrary
      // ratios elsewhere do not identify the units of either operand.
      const flat = tokens.join('').replace(/[()]/g, '')
      for (const [key, p] of params) {
        if (!p?.unit || key === x) continue
        if (new RegExp('(?:exp|e\\^)[+\\-]?' + x + '/' + key + '(?![A-Za-z0-9_*/])').test(flat))
          insert(units, x, p.unit)
      }
      if (outputs.get(name) === null) defs.set(name, null)
    }
    for (const field of fields) {
      for (const m of assignments(clean(slot[field] || ''))) {
        const p = params.get(m.key)
        if (p && (m.uncertain || p.value !== m.value || (m.unit && p.unit !== m.unit)))
          changes.set(m.key, true)
      }
    }
    return {
      defs,
      params,
      units,
      outputs,
      changes,
      origins,
      alternate: fields.some((k) => changed.test(slot[k] || '') || /角度制|度数制/.test(slot[k] || '')),
    }
  }
  function solve(tokens, ctx, x, arg) {
    const data = { sources: new Set(), details: new Map(), definitions: new Map(), symbols: new Map() }
    const active = new Set(),
      memo = new Map()
    let budget = 300
    function run(words, independent) {
      const vars = {},
        pieces = []
      let seq = 0
      const bind = (n) => {
        if (!numeric(n)) bad()
        const key = 'v' + seq++
        vars[key] = n
        return key
      }
      // "kt" is readable as k*t only when k is declared separately and t
      // is the independent variable. Unknown multi-letter names are skipped.
      const tokens = words.flatMap((word) =>
        independent &&
        word.length === 2 &&
        word[1] === independent &&
        ctx.params.has(word[0]) &&
        !ctx.params.has(word) &&
        word !== 'pi'
          ? [...word]
          : [word],
      )
      let product = false,
        denominator = false
      for (let i = 0; i < tokens.length; i++) {
        if (--budget < 0) bad()
        const t = tokens[i],
          next = tokens[i + 1]
        let literal = t,
          ends = true,
          starts = true
        if ('+-*/^'.includes(t)) {
          pieces.push(t)
          product = false
          denominator = t === '/'
          continue
        }
        if (t === '(') ends = false
        else if (t === ')') starts = false
        else if (exactNumber.test(t)) {
          if (!numeric(+t) || (product && exactNumber.test(tokens[i - 1]))) bad()
        } else if (t === independent) {
          literal = bind(arg)
          data.symbols.set(t, arg)
        } else if (ctx?.defs.has(t) && next === '(') {
          if (!independent || tokens[i + 2] !== independent || tokens[i + 3] !== ')') bad()
          literal = bind(evaluate(t))
          i += 3
        } else if (unary.has(t) && next === '(') {
          ends = false
          if (
            ['sin', 'cos', 'tan'].includes(t) &&
            ctx &&
            ctx.units.get(independent) !== 'rad' &&
            !tokens.includes('π') &&
            !tokens.includes('pi')
          )
            bad()
        } else if (ctx?.params.has(t)) {
          const p = ctx.params.get(t)
          if (!p || ctx.changes.has(t) || t === 'pi' || t === 'π') bad()
          literal = bind(p.value)
          data.symbols.set(t, p.value)
          data.details.set(t, p)
          data.sources.add(p.source)
        } else if (t === 'π' || t === 'pi' || t === 'e') literal = t === 'π' ? 'pi' : t
        else bad()
        if (starts && product) {
          if (denominator || /^(\d|\.)/.test(t)) bad()
          pieces.push('*')
        }
        pieces.push(literal)
        product = ends
      }
      const value = root.Scene.evaluate(pieces.join(''), vars)
      if (!numeric(value)) bad()
      return value
    }
    function evaluate(name) {
      if (memo.has(name)) return memo.get(name)
      const def = ctx.defs.get(name)
      if (!def || active.size > 3 || active.has(name) || def.x !== x) bad()
      active.add(name)
      data.definitions.set(name, def)
      data.sources.add(def.source)
      const value = run(def.tokens, def.x)
      active.delete(name)
      memo.set(name, value)
      return value
    }
    const value = ctx ? evaluate(tokens) : run(tokens, '')
    if (
      ctx &&
      (!data.symbols.has(x) || new Set([...data.sources].map((id) => ctx.origins.get(id))).size !== 1)
    )
      bad()
    return { value, ...data }
  }

  const marker = new RegExp(
    '(约等于|大约为|约为|约是|近似为|≈|≃|=|等于|约|\\\\approx|\\\\simeq)(\\s*)(' + numeral + ')(?![.\\d])',
    'g',
  )
  const call = new RegExp(
    '(?<![A-Za-z0-9_Α-Ωα-ω])(' +
      variable +
      '|\\\\[A-Za-z]{1,16})\\s*(?:\\\\left\\s*)?[（(]\\s*([^()（）]{1,36}?)\\s*(?:\\\\right\\s*)?[）)]\\s*$',
  )
  const bareUnit = new RegExp('^(?:' + quantity + '|℃|℉)(?![A-Za-zΑ-Ωα-ω0-9_/·*^²³%])')
  function readSuffix(raw) {
    const gap = /^(?:(?:\s|\\[,!]|~){0,16})/.exec(raw)[0]
    const suffix = raw.slice(gap.length)
    const tex =
      /^(?:\^?(?:\{\\circ\}|\\circ)\s*(?:\\(?:mathrm|text)\{[CF]\}|[CF])|\\(?:mathrm|text)\{[a-zA-ZμΩ℃℉°]{1,6}\})/.exec(
        suffix,
      )
    const plain = bareUnit.exec(suffix)
    const unit = (tex || plain)?.[0] || ''
    const length = unit ? unit.length + gap.length : 0
    const rest = raw.slice(length).replace(/^[\s$]*(?:\\[)\]])?\s*/, '')
    if (
      unsafeTail.test(rest) ||
      /^[℃℉\\~]/.test(rest) ||
      (/^[\u3400-\u9fff]/.test(rest) &&
        !/^(?:并|且|的|后|再|时|与|和|来|即可|作为|进行|是|以便|说明|用于|对应)/.test(rest))
    )
      bad()
    const canonical = unitOf(clean(unit))
    if (unit && unitRx.exec(canonical)?.[0] !== canonical) bad()
    return { length, unit: canonical }
  }
  function direct(m, prefix, unit, ctx) {
    const name = clean(m[1]),
      raw = m[2]
    const def = ctx.defs.get(name)
    if (!def || def.x === name || ctx.units.get(def.x) === null) bad()
    if (unit && unit !== ctx.outputs.get(name)) bad()
    const before = prefix.slice(0, m.index)
    if (/[+\-−*/×÷·^0-9)）A-Za-zΑ-Ωα-ω]\s*$/.test(before)) bad()
    const arg = clean(raw).trim()
    let value,
      measure = ''
    if (singleVariable.test(arg) && arg === def.x) {
      const bindings = assignments(clean(before)).filter((a) => a.key === arg)
      if (
        !bindings.length ||
        bindings.some((a) => a.uncertain || a.value !== bindings[0].value || a.unit !== bindings[0].unit)
      )
        bad()
      value = bindings[0].value
      measure = bindings[0].unit
    } else {
      const parsed = new RegExp('^(' + numeral + ')\\s*(' + quantity + ')?$').exec(arg)
      if (!parsed) bad()
      value = num(parsed[1])
      measure = unitOf(parsed[2])
    }
    if (!numeric(value) || (measure && measure !== ctx.units.get(def.x))) bad()
    const result = solve(name, ctx, def.x, value)
    const equations = [...result.definitions].map(([key, v]) => key + '(' + v.x + ')=' + v.body)
    const params = [...result.details].map(([key, p]) => key + '=' + p.value + (p.unit ? ' ' + p.unit : ''))
    const independent = def.x + '=' + value + (measure ? ' ' + measure : '')
    return {
      value: result.value,
      basis:
        '按 ' +
        [...result.sources].join('、') +
        ' 的 ' +
        equations.join('，') +
        '，代入 ' +
        [...params, independent].join('、'),
    }
  }
  function arithmetic(prefix) {
    const token = /[^=≈，。；：、,:;\n\u3400-\u9fff]+$/.exec(prefix)
    if (!token || token[0].length > 220) bad()
    const expr = token[0].trim().replace(/^(?:\$+|\\[[(])\s*/, '')
    const words = tokenize(expr)
    if (!words.some((w) => '+-*/^'.includes(w) || unary.has(w)) || words.length < 3) bad()
    if (words.some((w) => ['tan', 'sin', 'cos'].includes(w)) && !words.includes('π') && !words.includes('pi'))
      bad()
    return {
      start: prefix.lastIndexOf(expr),
      basis: '按算式 ' + expr,
      value: solve(words, null, '', null).value,
    }
  }
  // Shift the shortest decimal form, then round the magnitude. Native
  // toFixed alone displays 1.005 as 1.00 and Math.round treats negative
  // half ties differently. Decline resolutions beyond reliable precision.
  function rounded(value, places) {
    const [base, exp = '0'] = String(Math.abs(value)).split('e')
    const scaled = Number(base + 'e' + (Number(exp) + places))
    if (!Number.isFinite(scaled) || scaled > 1e13) bad()
    const near = Math.round(scaled + 2 * Number.EPSILON * scaled)
    return ((Math.sign(value) * near) / 10 ** places).toFixed(places)
  }
  function reviewField(field, value, ctx, findings) {
    const re = new RegExp(marker)
    let count = 0,
      last = 0
    for (const m of value.matchAll(re)) {
      if (++count > 30 || findings.length >= 12) break
      const [full, relationship, gap, reported] = m,
        at = m.index,
        end = at + full.length
      const before = value
        .slice(0, at)
        .split(/[。；;!?！？\n]/)
        .at(-1)
      const sentence = before + value.slice(at).split(/[。；;!！\n]/, 1)[0]
      if (!before || before.length > 600 || ambiguous.test(sentence)) continue
      try {
        const suffix = readSuffix(value.slice(end, end + 90))
        const f = call.exec(before)
        const directCheck = f && ctx.defs.has(clean(f[1]))
        if (directCheck && ctx.alternate) continue
        const result = directCheck ? direct(f, before, suffix.unit, ctx) : arithmetic(before)
        const start = at - before.length + (directCheck ? f.index : result.start)
        if (start < last || start < 0) continue
        const expected = result.value
        const [base, exponent] = reported.toLowerCase().split('e')
        const digits = base.split('.')[1]?.length || 0
        const step = 10 ** ((Number(exponent) || 0) - digits)
        const eps = 0.50001 * step + 1e-11 * Math.max(1, Math.abs(expected))
        if (!numeric(num(reported)) || Math.abs(num(reported) - expected) <= eps) continue
        const precision = exponent ? Math.max(0, Math.min(9, digits - Number(exponent))) : digits
        const shown = rounded(expected, precision),
          label = Number(expected.toPrecision(Math.max(10, precision + 2)))
        const relation =
          (relationship === '=' || relationship === '等于') && +shown !== expected ? '≈' : relationship
        const text = value.slice(start, end + suffix.length)
        if (value.indexOf(text) !== value.lastIndexOf(text)) continue
        const substitution =
          value.slice(start, at) + relation + gap + shown + value.slice(end, end + suffix.length)
        const message =
          result.basis +
          '，重算为 ' +
          label +
          (suffix.unit ? ' ' + suffix.unit : '') +
          '。' +
          (precision ? '保留 ' + precision + ' 位小数' : '四舍五入到个位') +
          '为 ' +
          shown +
          '。'
        findings.push({ field, text, message, substitution })
        last = end + suffix.length
      } catch {
        // Partial equations, conflicting values, missing units, cycle,
        // unknown syntax or non-finite results are not verifiable.
      }
    }
  }

  function review(slot, catalog) {
    if (!slot || typeof slot !== 'object' || !root.Scene?.evaluate) return []
    if (fields.some((k) => slot[k] != null && (typeof slot[k] !== 'string' || slot[k].length > 4096)))
      return []
    const findings = []
    let ctx
    try {
      ctx = context(eligible(slot, catalog), slot)
    } catch {
      ctx = context([], {})
    }
    for (const field of fields) if (slot[field]) reviewField(field, slot[field], ctx, findings)
    return findings
  }
  const api = Object.freeze({ review })
  root.PlanAudit = api
  if (node) module.exports = api
})(globalThis)
