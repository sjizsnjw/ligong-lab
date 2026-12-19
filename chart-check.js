// The same numerical grammar is used for authored curves, live model output and user edits.
;(() => {
  function normalize(text, scene, notes, curve = false) {
    let expr = text || ''
    // Resolve typographic subscript differences only when an unambiguous parameter exists.
    const params = new Set([
      ...scene.params.map((p) => p.key),
      ...(scene.ode?.states || []).map((v) => v.key),
    ])
    expr = expr.replace(/\b[A-Za-z]\w*\b/g, (token) => {
      if (params.has(token) || !/\d|_/.test(token)) return token
      const candidates = [...params].filter((k) => k.replaceAll('_', '') === token.replaceAll('_', ''))
      if (candidates.length !== 1) return token
      notes.add('按参数表将 ' + token + ' 记为 ' + candidates[0] + '。')
      return candidates[0]
    })
    if (curve && /^y\s*=(?!=)/i.test(expr)) {
      expr = expr.replace(/^y\s*=\s*/i, '')
      notes.add('按等号右边的表达式绘图。')
    }
    if (
      !scene.surface &&
      !scene.paths?.length &&
      !scene.fields?.length &&
      !params.has('t') &&
      /\bt\b/.test(expr) &&
      !/(\b(?:integral|diff|sum)\s*\(|\bx\b)/.test(expr) &&
      /(时间|\bt\b|秒|分钟|小时)/i.test(scene.xLabel)
    ) {
      notes.add('将时间轴变量 t 记为绘图横轴 x。')
      expr = expr.replace(/\bt\b/g, 'x')
    }
    expr = expr.replace(/\b([xy])_?(min|max)\b/gi, (name, k, end) => {
      if (params.has(name)) return name
      const value = scene[k.toLowerCase() + (end.toLowerCase() === 'min' ? 'Min' : 'Max')]
      if (!Number.isFinite(value)) return name
      notes.add('坐标边界按图中的数值范围代入。')
      return '(' + value + ')'
    })
    return expr
  }
  function prepare(block, sources = []) {
    const scene = structuredClone(block.scene),
      notes = new Set()
    if (!scene) throw Error('缺少图形描述。')
    if (block.columns?.length) {
      const measured = DataColumns.series(sources, block.columns)
      scene.series = measured
      const fitted = DataColumns.fits(sources, block.columns)
      for (const f of fitted) {
        scene.curves.push({ label: f.label, expr: f.expr, style: 'line' })
        const format = (n) => Number(n.toPrecision(7))
        if (Number.isFinite(f.slope))
          notes.add(
            f.y +
              ' = ' +
              format(f.slope) +
              ' × ' +
              f.x +
              (f.intercept < 0 ? ' − ' : ' + ') +
              format(Math.abs(f.intercept)) +
              (f.xMin > 0 || f.xMax < 0 ? '（截距对应的 0 在本次观测范围之外）' : ''),
          )
        else
          notes.add(
            '令 u = (' +
              f.x +
              ' − ' +
              format(f.basis.center) +
              ') / ' +
              format(f.basis.scale) +
              '，' +
              f.y +
              ' = ' +
              f.basis.a
                .map((a, i) =>
                  i === 0
                    ? format(a)
                    : (a >= 0 ? ' + ' : ' − ') + format(Math.abs(a)) + 'u' + (i > 1 ? '^' + i : ''),
                )
                .join(''),
          )
        notes.add(
          f.label +
            ' · ' +
            f.n +
            ' 组观测 · RMSE ' +
            format(f.rmse) +
            ' · ' +
            (f.r2 === null ? '因变量恒定，R² 无定义' : 'R² ' + format(f.r2)),
        )
      }
      if (fitted.length) notes.add('最小二乘拟合和误差使用同一批观测。仅在实测区间画线，不外推。')
      notes.add('数据点从选中材料的原始列读取。')
    }
    if (!Number.isFinite(scene.xMin) || !Number.isFinite(scene.xMax)) {
      const points = scene.series.flatMap((s) => s.points.map(([x]) => x))
      if (points.length > 1 && Math.min(...points) < Math.max(...points)) {
        scene.xMin = Math.min(...points)
        scene.xMax = Math.max(...points)
        notes.add('横轴覆盖所选数据的实际范围。')
      }
    }
    for (const c of scene.curves) c.expr = normalize(c.expr, scene, notes, true)
    for (const m of scene.metrics) m.expr = normalize(m.expr, scene, notes)
    for (const shape of scene.shapes)
      for (const field of ['x', 'y', 'x2', 'y2', 'r'])
        if (shape[field] != null) shape[field] = normalize(shape[field], scene, notes)
    if (scene.shapes.length && !scene.curves.length && !scene.series.length) scene.equal = true
    if (scene.surface) scene.surface.expr = normalize(scene.surface.expr, scene, notes)
    for (const path of scene.paths || [])
      for (const k of ['x', 'y']) path[k] = normalize(path[k], scene, notes)
    for (const field of scene.fields || [])
      for (const k of ['u', 'v']) field[k] = normalize(field[k], scene, notes)
    for (const v of scene.ode?.states || [])
      for (const k of ['initial', 'rate']) v[k] = normalize(v[k], scene, notes)
    try {
      Scene.validate(scene)
    } catch (e) {
      if (!scene.metrics?.length || !/^metrics /.test(e.message)) throw e
      // A malformed optional readout must not prevent a correct curve being displayed.
      const original = scene.metrics
      scene.metrics = []
      Scene.validate(scene)
      for (const m of original) {
        scene.metrics.push(m)
        try {
          Scene.validate(scene)
        } catch (err) {
          scene.metrics.pop()
          notes.add('指标“' + (m.label || m.expr) + '”未绘制。' + err.message)
        }
      }
    }
    return { scene, notes: [...notes] }
  }
  function checkAnswer(b) {
    if (!b.expr) return null
    if (/^[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?$/i.test(b.expr.trim())) return null
    try {
      const n = Scene.evaluate(b.expr)
      if (!Number.isFinite(n)) return null
      const places = typeof NumericReview === 'undefined' ? null : NumericReview.accuracy(b)
      const significant = typeof NumericReview === 'undefined' ? null : NumericReview.significant?.(b)
      // The tolerance is expressed in the requested unit. A fixed nonzero
      // floor can exceed a small answer by orders of magnitude.
      const k =
        places ?? (significant && n !== 0 ? significant - 1 - Number(n.toExponential().split('e')[1]) : null)
      if (k !== null) {
        const value = Scene.roundDecimal(n, k)
        if (!Number.isFinite(value)) return null
        const text = places != null ? value.toFixed(places) : value.toPrecision(significant)
        return { number: n, tol: 0.5 * 10 ** -k, rounded: { value, text, places: k } }
      }
      const tol = Number.isFinite(b.tolerance) && b.tolerance >= 0 ? b.tolerance : Math.abs(n) * 1e-5
      return { number: n, tol }
    } catch {
      return null
    }
  }
  function matches(target, value) {
    if (!target || !Number.isFinite(value)) return false
    if (value === target.number) return true
    if (target.rounded) {
      // Both neighbours are half a unit away at a tie. Only the one
      // obtained by rounding the exact value should be accepted.
      if (value === target.rounded.value) return true
      if (Scene.roundDecimal(value, target.rounded.places) !== target.rounded.value) return false
    }
    return (
      target.tol > 0 &&
      Math.abs(value - target.number) <= target.tol + Number.EPSILON * Math.abs(target.number)
    )
  }
  globalThis.ChartCheck = Object.freeze({ prepare, checkAnswer, matches })
})()
