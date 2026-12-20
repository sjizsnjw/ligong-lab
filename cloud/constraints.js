// Reconcile unambiguous explicit parameter ranges without guessing from unrelated numbers.
const decimal = String.raw`[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[Ee][+-]?\d+)?`
const limits = new RegExp(
  String.raw`(?:^|[^A-Za-z0-9_])([A-Za-z][A-Za-z_0-9]{0,23})\s*(?:(?:=|为)\s*(${decimal})\s*(?:[a-zA-Z°℃/]+)?\s*[,，;；、]\s*)?(?:(?:的)?\s*(?:(?:调节|取值|可调|变化|取|调参)?范围|区间|range)\s*(?:为|是|从|在|[=:])?|∈|在|从)\s*(\[)?\s*(${decimal})\s*(到|至|~|～|…|—|–|-|,|，)\s*(${decimal})\s*(\])?`,
  'gi',
)
export function explicitRanges(text) {
  const found = new Map()
  const normalized = String(text).normalize('NFKC').replace(/−/g, '-')
  for (const m of normalized.matchAll(limits)) {
    const [, key, value, left, min, delimiter, max, right] = m
    if (Boolean(left) !== Boolean(right) || (!left && /[,，]/.test(delimiter))) continue
    if (!Number.isFinite(+min) || !Number.isFinite(+max) || +max <= +min || +max - +min > 1e100) continue
    if (value != null && !(+value >= +min && +value <= +max)) continue
    const definition = { min: +min, max: +max, ...(value != null ? { value: +value } : {}) }
    if (found.has(key) && JSON.stringify(found.get(key)) !== JSON.stringify(definition)) found.set(key, null)
    else found.set(key, definition)
  }
  return found
}
export function graphConstraints(input) {
  const personal = explicitRanges(input.question)
  const docs = (input.sources || []).map((s) => ({ id: s.id, ranges: explicitRanges(s.text) }))
  return function reconcile(b, log = new Set()) {
    if (b.kind !== 'plot' || !b.scene) return b
    const s = b.scene,
      c = s.curves[0]
    const wantsSurface = /(?:热图|热力图|三维曲面|曲面|3d|surface|heatmap)/i.test(
      [b.title, s.title, b.observe, input.question].join(' '),
    )
    const plane =
      Number.isFinite(s.yMin) &&
      Number.isFinite(s.yMax) &&
      !s.params.some((p) => p.key === 'y') &&
      !s.series.length &&
      !s.paths?.length &&
      !s.fields?.length &&
      !s.shapes.length
    if (
      plane &&
      wantsSurface &&
      s.curves.length === 1 &&
      /\by\b/.test(c.expr) &&
      (!s.surface || s.surface.expr.replace(/\s/g, '') === c.expr.replace(/\s/g, ''))
    ) {
      s.surface ??= { expr: c.expr.replace(/^\s*z\s*=\s*/i, ''), zLabel: c.label || 'z' }
      s.curves = []
      log.add('按横纵坐标与二元表达式生成曲面，可切换为热图。')
    }
    if (!s.params.length) return b
    const requested = input.question.match(
      /(?:只让|仅让|只允许|仅允许|只把|只将|只保留)\s*([A-Za-z][A-Za-z_0-9]{0,20})\s*(?:(?:是|为|作为)?(?:一个)?(?:可调|可拖动|能拖动|滑块|一个滑块|可改变|能调节|变化))/,
    )
    if (requested && s.params.length > 1) {
      const simplify = (k) => k.toLowerCase().replaceAll('_', '')
      const free = s.params.filter((p) => simplify(p.key) === simplify(requested[1]))
      if (free.length === 1) {
        const constants = s.params.filter(
          (p) =>
            p !== free[0] &&
            /^[A-Za-z][A-Za-z_0-9]{0,23}$/.test(p.key) &&
            Number.isFinite(p.value) &&
            !['x', 'y', 't', 'z', 'e', 'pi'].includes(p.key),
        )
        for (const p of constants) {
          const re = new RegExp('\\b' + p.key + '\\b', 'g')
          for (const item of [
            ...s.curves,
            ...s.metrics,
            ...s.shapes,
            ...(s.paths || []),
            ...(s.fields || []),
            ...(s.surface ? [s.surface] : []),
            ...(s.ode?.states || []),
          ]) {
            for (const k of ['expr', 'spacing', 'x', 'y', 'x2', 'y2', 'r', 'u', 'v', 'initial', 'rate'])
              if (typeof item[k] === 'string') item[k] = item[k].replace(re, '(' + p.value + ')')
          }
          log.add('按要求固定 ' + p.key + ' = ' + p.value + ' ' + (p.unit || '') + '。')
        }
        s.params = s.params.filter((p) => !constants.includes(p))
      }
    }
    const refs = docs.filter((d) => !b.refs?.length || b.refs.includes(d.id))
    const extend = /放宽|放大.*范围|扩展|扩大|扩充|修改.*范围|重新设定|改变.*范围|忽略.*范围/.test(
      input.question,
    )
    for (const p of b.scene.params) {
      const valid = refs.filter((d) => d.ranges.has(p.key))
      const matches = valid.map((d) => d.ranges.get(p.key))
      const source = personal.has(p.key) ? '本轮要求' : valid.map((d) => d.id).join('、')
      const rule = personal.has(p.key)
        ? personal.get(p.key)
        : extend
          ? null
          : matches.length && matches.every((r) => JSON.stringify(matches[0]) === JSON.stringify(r))
            ? matches[0]
            : null
      if (!rule) continue
      const value = rule.value != null && (!input.memory || personal.has(p.key)) ? rule.value : p.value
      if (p.min === rule.min && p.max === rule.max && p.value === value) continue
      const width = rule.max - rule.min
      if (!Number.isFinite(width) || width <= 0) continue
      const current = value >= rule.min && value <= rule.max ? value : (rule.value ?? rule.min + width / 2)
      Object.assign(p, { min: rule.min, max: rule.max, value: current })
      if (!(p.step > 0 && p.step <= width / 2)) p.step = width / 100
      log.add(
        '已按' + source + '校正 ' + p.key + '，范围 [' + p.min + ', ' + p.max + ']，载入值 ' + current + '。',
      )
    }
    return b
  }
}
function surfaceKey(b) {
  const s = b.scene
  if (!s?.surface || b.text || b.observe || b.formula) return ''
  return JSON.stringify([
    s.surface.expr.replace(/\s/g, ''),
    s.surface.zLabel,
    s.xLabel,
    s.yLabel,
    s.xMin,
    s.xMax,
    s.yMin,
    s.yMax,
    s.params,
    b.refs,
  ])
}
export function reconcileLesson(lesson, apply) {
  const seen = new Map(),
    notes = new Set()
  lesson.blocks = lesson.blocks.filter((b) => {
    apply(b, notes)
    const key = surfaceKey(b)
    if (!key) return true
    if (!seen.has(key)) {
      seen.set(key, b)
      return true
    }
    const before = seen.get(key)
    for (const metric of b.scene.metrics) {
      if (
        before.scene.metrics.length >= 10 ||
        before.scene.metrics.some((c) => c.label === metric.label && c.expr === metric.expr)
      )
        continue
      before.scene.metrics.push(metric)
    }
    notes.add('同一函数的三维曲面与热图已合并，可在图内切换。')
    return false
  })
  lesson.warnings.push(...notes)
  return lesson
}
