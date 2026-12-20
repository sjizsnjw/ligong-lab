// Canonical non-executable lesson format shared by the server, renderer and backup import.
;(function (root) {
  const str = (x, n = 1600) =>
    typeof x === 'string'
      ? x.trim().slice(0, n)
      : typeof x === 'number' && Number.isFinite(x)
        ? String(x)
        : ''
  const arr = (x, n = 16) => (Array.isArray(x) ? x.slice(0, n) : [])
  const obj = (x) => (x !== null && typeof x === 'object' && !Array.isArray(x) ? x : {})
  const strs = (x, n = 12, m = 500) =>
    arr(x, n)
      .map((v) => str(v, m))
      .filter(Boolean)
  // Keep legacy decimal strings, including scientific notation. Coercing
  // false, an empty array or a blank string to zero changes the experiment.
  const num = (x) => {
    if (typeof x === 'number') return Number.isFinite(x) ? x : undefined
    if (typeof x !== 'string') return undefined
    const s = x.trim()
    if (s.length > 128 || !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(s)) return undefined
    const n = Number(s)
    return Number.isFinite(n) && !(n === 0 && /[1-9]/.test(s.split(/[eE]/)[0])) ? n : undefined
  }
  // Keep invalid blocks editable, without making the rest of a notebook
  // unreadable. Never run an accidentally valid prefix of a longer formula.
  const expression = (x) => {
    const full = str(x, 501)
    return full.length > 500 ? full.slice(0, 478) + '…（算式过长，请拆分后再计算）' : full
  }
  const choice = (x, options, backup) => (options.includes(x) ? x : backup)
  function scene(input) {
    const s = obj(input)
    const params = arr(s.params, 10)
      .map(obj)
      .map((p) => ({
        key: str(p.key, 24),
        label: str(p.label, 80) || str(p.key, 24),
        unit: str(p.unit, 32),
        min: num(p.min),
        max: num(p.max),
        step: num(p.step),
        value: num(p.value ?? p.default),
      }))
    const curves = arr(s.curves, 8)
      .map(obj)
      .map((l) => ({
        label: (str(l.label, 80) || str(l.expr ?? l.expression, 80)).trimEnd(),
        expr: expression(l.expr ?? l.expression),
        style: choice(l.style, ['line', 'area', 'stem', 'bars'], 'line'),
        ...(l.spacing != null && ['stem', 'bars'].includes(l.style)
          ? { spacing: expression(l.spacing) }
          : {}),
      }))
    const metrics = arr(s.metrics, 10)
      .map(obj)
      .map((v) => ({ label: str(v.label, 80), expr: expression(v.expr), unit: str(v.unit, 32) }))
    const shapes = arr(s.shapes, 48)
      .map(obj)
      .map((v) => {
        const r = { kind: str(v.kind, 16), label: str(v.label, 64), x: expression(v.x), y: expression(v.y) }
        for (const k of ['x2', 'y2', 'r']) if (v[k] != null) r[k] = expression(v[k])
        return r
      })
    const series = arr(s.series, 5)
      .map(obj)
      .map((v) => ({
        label: str(v.label, 80),
        style: choice(v.style, ['line', 'scatter', 'bars'], 'line'),
        points: arr(v.points, 1500).filter(
          (p) => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite),
        ),
      }))
    const out = {
      equal: s.equal === true || shapes.some((v) => v.kind === 'circle'),
      title: str(s.title, 100),
      xLabel: str(s.xLabel, 80) || 'x',
      yLabel: str(s.yLabel, 80) || 'y',
      xMin: num(s.xMin),
      xMax: num(s.xMax),
      params,
      curves,
      metrics,
      shapes,
      series,
    }
    if (s.surface)
      out.surface = {
        expr: expression(
          typeof s.surface === 'string' ? s.surface : (s.surface.expr ?? s.surface.expression ?? s.surface.z),
        ),
        zLabel: str(s.surface.zLabel ?? s.zLabel, 80) || 'z',
      }
    if (s.ode)
      out.ode = {
        states: arr(s.ode.states, 5)
          .map(obj)
          .map((p) => ({
            key: str(p.key, 24),
            label: str(p.label, 80) || str(p.key, 24),
            initial: expression(p.initial),
            rate: expression(p.rate),
          })),
      }
    if (s.paths?.length) {
      out.paths = arr(s.paths, 6)
        .map(obj)
        .map((p) => ({
          label: str(p.label, 80),
          x: expression(p.x),
          y: expression(p.y),
          min: num(p.min),
          max: num(p.max),
        }))
      out.equal = s.equal !== false
    }
    if (s.fields?.length) {
      out.fields = arr(s.fields, 3)
        .map(obj)
        .map((p) => ({ label: str(p.label, 80), u: expression(p.u), v: expression(p.v) }))
      out.equal = s.equal !== false
    }
    if (num(s.yMin) !== undefined && num(s.yMax) !== undefined) {
      out.yMin = num(s.yMin)
      out.yMax = num(s.yMax)
    }
    return out
  }
  function block(input, validRefs) {
    const raw = obj(input)
    const nested = ['plot', 'derive', 'flow', 'check', 'code', 'table'].includes(raw.kind)
      ? obj(raw[raw.kind])
      : {}
    const b = { ...nested, ...raw }
    if (raw.kind === 'plot' && !b.scene && Object.keys(nested).length) b.scene = nested
    if (raw.kind === 'code' && typeof raw.code === 'object') b.code = nested.code
    const refs = [
      ...new Set(
        strs(typeof b.refs === 'string' ? [b.refs] : b.refs, 12, 30).filter((r) => validRefs.has(r)),
      ),
    ]
    const requested =
      Array.isArray(b.steps) && ['derive', 'explain', 'derivation'].includes(b.kind)
        ? 'derive'
        : ['exercise', 'practice', 'quiz'].includes(b.kind) ||
            b.task ||
            (b.kind !== 'explain' && b.question && b.expr)
          ? 'check'
          : b.kind
    const kind = choice(
      requested,
      ['explain', 'derive', 'plot', 'flow', 'check', 'table', 'code'],
      b.scene ? 'plot' : b.task ? 'check' : 'explain',
    )
    const out = { kind, title: str(b.title, 160), text: str(b.text, 4000), refs }
    if (b.skill) out.skill = str(b.skill, 100)
    if (b.formula) out.formula = str(b.formula, 750)
    if (kind === 'plot') {
      out.scene = scene({ ...b, ...obj(b.scene) })
      if (!out.scene.title) out.scene.title = out.title
      out.observe = str(b.observe, 500)
      const pairs = arr(b.columns ?? b.scene?.columns, 5).map(obj)
      if (pairs.length)
        out.columns = pairs.map((v) => ({
          ref: str(v.ref, 18),
          x: str(v.x, 80),
          y: str(v.y, 80),
          style: choice(v.style, ['line', 'scatter', 'bars'], 'scatter'),
          ...(v.fit ? { fit: { degree: num(v.fit.degree) } } : {}),
        }))
      if (out.columns)
        for (const c of out.columns)
          if (validRefs.has(c.ref) && !out.refs.includes(c.ref)) out.refs.push(c.ref)
    }
    if (kind === 'derive')
      out.steps = arr(b.steps, 14)
        .map((t) => str(t, 1200) || [str(t?.formula), str(t?.text)].filter(Boolean).join('　'))
        .filter(Boolean)
    if (kind === 'flow') {
      out.nodes = arr(b.nodes, 18)
        .map(obj)
        .map((n) => ({ label: str(n.label, 70), detail: str(n.detail, 900) }))
        .filter((n) => n.label)
      out.edges = arr(b.edges, 48)
        .filter(
          (e) =>
            Array.isArray(e) &&
            [e[0], e[1]].every((i) => Number.isInteger(i) && i >= 0 && i < out.nodes.length),
        )
        .map((e) => [e[0], e[1], str(e[2], 64)])
    }
    if (kind === 'table') {
      out.headers = strs(b.headers, 12, 120)
      out.rows = arr(b.rows, 50)
        .filter(Array.isArray)
        .map((r) => arr(r, 12).map((c) => str(c, 500)))
    }
    if (kind === 'code') out.code = str(b.code, 6000)
    if (kind === 'check') {
      out.task = str(b.task ?? b.question ?? b.problem, 1800) || out.text
      if (out.text === out.task) out.text = ''
      if (
        out.text &&
        /^(?:题目|已知|给定|设|现有|假设|在.*?电路|若|考虑|问题|原题)/.test(out.text) &&
        out.text.length + out.task.length < 1800
      ) {
        out.task =
          out.text +
          (out.text.includes(out.task) || /(?:请|试|求|计算|给出|写出).{0,120}[?？。]$/.test(out.text)
            ? ''
            : '\n' + out.task)
        out.text = ''
      }
      out.hint = str(b.hint, 800)
      out.solution = str(b.solution, 1800)
      out.expr = expression(b.expr ?? b.answerExpr ?? b.expression)
      out.unit = str(b.unit, 32)
      out.tolerance = num(b.tolerance)
      if (out.tolerance < 0 || out.tolerance > 1) delete out.tolerance
      out.mistakes = arr(b.mistakes, 4)
        .map(obj)
        .map((m) => ({ expr: expression(m.expr), feedback: str(m.feedback, 400) }))
        .filter((m) => m.expr && m.feedback)
    }
    return out
  }
  function lesson(v, refs = []) {
    const input = obj(v),
      valid = new Set(refs)
    const raw = arr(input.blocks, 24)
    const blocks = raw
      .map((b) => block(b, valid))
      .filter(
        (b) =>
          b.text ||
          b.formula ||
          b.steps?.length ||
          b.task ||
          b.scene ||
          b.nodes?.length ||
          b.rows?.length ||
          b.code,
      )
    if (!blocks.length) throw Error('模型没有返回可用的教学内容。请缩小本次学习目标。')
    const missing = raw.flatMap((b) => strs(b?.refs, 12, 30)).filter((r) => !valid.has(r))
    const warnings = []
    if (missing.length) warnings.push('已移除模型给出的无效来源编号。')
    if (valid.size && !blocks.some((b) => b.refs.length))
      warnings.push('本次回答没有标注可核对的来源，请对照下方材料。')
    const path = arr(input.next, 10)
      .map((t) =>
        typeof t === 'string'
          ? { title: str(t, 140), prompt: str(t, 500) }
          : { title: str(t?.title, 120), prompt: str(t?.prompt, 700) || str(t?.title, 120) },
      )
      .filter((t) => t.title && t.prompt)
    return {
      title: str(input.title, 160) || blocks[0].title || '本次研习',
      summary: str(input.summary, 1200),
      blocks,
      next: path,
      warnings,
      ...(Array.isArray(input.missing) ? { missing: strs(input.missing, 3, 36) } : {}),
    }
  }
  const api = Object.freeze({ scene, block, lesson })
  if (typeof module !== 'undefined') module.exports = api
  else root.LessonProtocol = api
})(globalThis)
