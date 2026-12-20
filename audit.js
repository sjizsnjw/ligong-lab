// Check explicit arithmetic equalities and stated point readings against executable math.
// No attempt is made to verify a physical assumption or a natural-language proof.
const NumericReview = (() => {
  const decimals = (n) => Math.min(10, n.includes('.') ? n.split('.')[1].length : 0)
  const num = (n) => +n.toPrecision(9)
  function arithmetic(text) {
    const notices = []
    const re =
      /(?:^|[=:：≈，、；。]|约为)\s*((?:[\d\s+\-−*/×÷^().]|exp|sqrt|sin|cos|tan|log|pi){3,150})\s*(?:≈|=|约为)\s*([+\-−]?\d+(?:\.\d+)?)(?![\d.eE×÷+\-*\/^()])/gm
    for (const m of text.matchAll(re)) {
      if (/^\s*[*×÷/⁄^+-]/.test(text.slice(m.index + m[0].length))) continue
      const expr = m[1].trim(),
        value = m[2].replace('−', '-')
      if (!/[+\-×÷*\/^()]/.test(expr) || expr.startsWith(')')) continue
      let calculated
      try {
        calculated = Scene.evaluate(expr)
      } catch {
        continue
      }
      if (!Number.isFinite(calculated)) continue
      const eps = 0.5001 * 10 ** -decimals(value)
      if (Math.abs(Number(value) - calculated) > eps + 1e-10 * Math.abs(calculated)) {
        notices.push('按 ' + expr + ' 计算得 ' + num(calculated) + '，与文字中的 ' + value + ' 不一致。')
      }
    }
    return notices.slice(0, 5)
  }
  function readings(text, blocks) {
    const plots = blocks.filter((b) => b.kind === 'plot' && b.scene?.curves?.length)
    if (plots.length !== 1 || !text) return []
    const out = []
    let s
    try {
      s = ChartCheck.prepare(plots[0]).scene
    } catch {
      return []
    }
    for (const phrase of text.split(/[。；\n]/)) {
      const loc = phrase.match(/\bx\s*=\s*(-?\d+(?:\.\d+)?)(?![.eE\d])/)
      if (!loc || s.xMin > Number(loc[1]) || s.xMax < Number(loc[1])) continue
      const x = Number(loc[1]),
        numbers = [
          ...phrase
            .slice(loc.index + loc[0].length)
            .matchAll(/(?:约为|约等于|≈|约是)\s*([-+]?\d+(?:\.\d+)?)(?![\d.eE+\-*\/^×÷])/g),
        ].map((m) => m[1])
      if (!numbers.length) continue
      const values = {}
      for (const p of s.params) {
        const m = phrase.match(
          new RegExp(
            '\\b' + p.key + '\\s*(?:=|拖到|调到|取|设置为|设为|改为|调整为|为)\\s*(-?\\d+(?:\\.\\d+)?)',
          ),
        )
        values[p.key] = m ? +m[1] : p.value
      }
      const claimed = numbers.map(Number)
      const series = s.curves.map((c) => {
        try {
          return Scene.evaluate(c.expr, { ...values, x })
        } catch {
          return null
        }
      })
      if (
        !series.every(Number.isFinite) ||
        !claimed.some((v, i) =>
          series.every((n) => Math.abs(v - n) > 0.5001 * 10 ** -decimals(numbers[i]) + 1e-10 * Math.abs(n)),
        )
      )
        continue
      const basis = Object.entries(values)
        .map(([k, v]) => k + '=' + v)
        .join('，')
      out.push(
        '在 x=' +
          x +
          (basis ? '、' + basis : '') +
          ' 时，按图中曲线顺序重算为 ' +
          series.map(num).join('、') +
          '。请用这些值核对文字中的 ' +
          numbers.join('、') +
          '。',
      )
    }
    return out.slice(0, 4)
  }
  function warnings(text, run) {
    if (!text || typeof text !== 'string') return []
    return [
      ...arithmetic(text),
      ...readings(text, run.lesson?.blocks || []),
      ...AxisCheck.notices(text, run.lesson?.blocks || []),
    ]
  }
  function places(b, re) {
    const m = ((b.task || '') + ' ' + (b.text || '')).match(re)
    if (!m) return null
    const d = m[1] === '两' ? 2 : '零一二三四五六七八九'.indexOf(m[1])
    return d < 0 ? Number(m[1]) : d
  }
  function accuracy(b) {
    return places(
      b,
      /(?:保留|精确到|四舍五入到)\s*(?:小数点后)?\s*([0-9零一二两三四五六七八九])\s*位(?!\s*有效)/,
    )
  }
  function significant(b) {
    return places(b, /(?:保留|精确到|四舍五入到)\s*([1-9一二两三四五六七八九])\s*位\s*有效(?:数字|数)/)
  }
  function solution(b, target) {
    if (!target || !b.solution) return []
    const precision = accuracy(b),
      issues = arithmetic(b.solution)
    if (precision !== null) {
      const correct = target.rounded?.text ?? Scene.roundDecimal(target.number, precision).toFixed(precision)
      const matches = [
        ...b.solution.matchAll(
          /(?:约为|约等于|≈|约是|约|=|得到|结果为|答案为)\s*([-+]?\d+(?:\.\d+)?)(?![\d.eE+\-*\/^×÷])/g,
        ),
      ].map((m) => m[1])
      if (
        matches.length &&
        !matches.some((m) => Number(m) === Number(correct)) &&
        decimals(matches.at(-1)) === precision
      ) {
        issues.push('用完整精度计算，最后一步再保留 ' + precision + ' 位小数，结果应为 ' + correct + '。')
      }
    }
    return issues
  }
  // The generated exercise has two independent channels: a grading expression
  // and a written derivation. Do not silently mark one against the other if
  // they disagree. This checks arithmetic only, never a proof or a premise.
  function consistent(b, target) {
    if (!target || !b.solution?.trim() || solution(b, target).length) return false
    const clean = (s) =>
      s
        .replace(/\\(?:mathrm|text)\s*\{([^{}]{1,48})\}/g, '$1')
        .replace(/\\boxed\s*\{([^{}]{1,48})\}/g, '$1')
        .replace(/\\(?:times|cdot)\b/g, '*')
        .replace(/\\approx\b/g, '≈')
        .replace(/\\[;,!]/g, '')
        .replace(/[\s$]/g, '')
        .replaceAll('−', '-')
        .replaceAll('×', '*')
        .replaceAll('÷', '/')
        .replaceAll('π', 'pi')
    const text = clean(b.solution).replace(/[。；;！]+$/, '')
    const marked = text.match(/核算式[=：:]([^。；;]+)$/)
    if (marked) {
      try {
        const actual = Scene.evaluate(marked[1])
        if (
          !Number.isFinite(actual) ||
          Math.abs(actual - target.number) >
            Number.EPSILON * 16 * Math.max(Math.abs(actual), Math.abs(target.number))
        )
          return false
      } catch {
        return false
      }
    }
    const prose = text.replace(/核算式[=：:][^。；;]+$/, '').replace(/[。；;！]+$/, '')
    const literal = prose.match(
      /(?:答案(?:为|是|约为)?|结果(?:为|是|约为)?|得到|约为|=|≈)[：:]?([-+]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][-+]?\d+)?)([a-zA-Z°℃Ω%μ]+(?:\/[a-zA-Z]+)?)?$/,
    )
    if (literal) {
      const unit = clean(b.unit || '').normalize('NFKC')
      if (literal[2] && /^[a-zA-Z°Ω%μ/]+$/.test(unit) && literal[2].normalize('NFKC') !== unit) return false
      return ChartCheck.matches(target, Number(literal[1]))
    }
    if (marked) return true
    const expr = clean(b.expr)
    const i = text.indexOf(expr)
    return i >= 0 && !/[\w.]/.test(text[i - 1] || '') && !/[\w.]/.test(text[i + expr.length] || '')
  }
  return Object.freeze({ arithmetic, readings, warnings, solution, consistent, accuracy, significant })
})()
globalThis.NumericReview = NumericReview
