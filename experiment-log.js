// Comparisons only consume live numeric readings emitted by Scene. They do not interpret generated prose.
;((root) => {
  'use strict'
  const fmt = (n) => (Number.isFinite(n) ? String(Number(n.toPrecision(9))) : '—')
  const delta = (a, b) => (Number.isFinite(a) && Number.isFinite(b) && Number.isFinite(b - a) ? b - a : null)
  const sign = (x) => (x > 0 ? '+' : '') + fmt(x)
  function rows(scene, v) {
    const results = []
    const put = (key, role, label, value, unit = '') => {
      results.push({ key, role, label, unit, value: Number.isFinite(value) ? value : null })
    }
    const p = v.probe || {}
    for (const a of scene.params || []) put('p-' + a.key, '参数', a.label || a.key, v.values?.[a.key], a.unit)
    const curve = scene.paths?.length > 0
    const plane = !!(scene.surface || scene.fields?.length)
    if (curve) put('t', '位置', '轨迹参数 t', p.t)
    put('x', curve ? '读数' : '位置', scene.xLabel || 'x', p.x)
    if (plane || curve) put('y', curve ? '读数' : '位置', scene.yLabel || 'y', p.y)
    if (scene.surface) put('z', '读数', scene.surface.zLabel || 'z', p.z)
    if (scene.ode)
      for (const state of scene.ode.states || [])
        put('ode-' + state.key, '状态', state.label || state.key, v.ode?.states?.[state.key])
    for (const [i, sample] of (v.samples || []).entries()) {
      if (scene.ode) continue
      const tag = sample.label || '测量 ' + (i + 1)
      if (!curve && Number.isFinite(sample.x) && sample.x !== p.x)
        put('sx-' + i, '取样', tag + ' · 实际 x', sample.x)
      put('sy-' + i, '读数', tag, sample.y)
    }
    for (const [i, vector] of (v.vectors || []).entries()) {
      const tag = vector.label || '向量 ' + (i + 1)
      for (const [key, name] of [
        ['u', '横向分量'],
        ['v', '纵向分量'],
        ['magnitude', '模长'],
      ])
        put('vector-' + i + '-' + key, '读数', tag + ' · ' + name, vector[key])
    }
    if (!v.samples?.length && !plane && !curve && !scene.ode && scene.curves?.length && Number.isFinite(p.y))
      put('y', '读数', scene.curves[0].label || scene.yLabel || 'y', p.y)
    for (const [i, m] of (scene.metrics || []).entries())
      put('m-' + i, '指标', m.label || m.expr, v.metrics?.[m.label], m.unit)
    return results
  }
  function compare(scene, before, after) {
    const a = rows(scene, before),
      b = rows(scene, after)
    const left = new Map(a.map((v) => [v.key, v])),
      right = new Map(b.map((v) => [v.key, v]))
    const result = []
    for (const key of new Set([...left.keys(), ...right.keys()])) {
      const l = left.get(key),
        r = right.get(key),
        { role, label, unit } = l || r
      const reading = (t, v) =>
        t ? t.value : role === '取样' && Number.isFinite(v.probe?.x) ? v.probe.x : null
      const start = reading(l, before),
        end = reading(r, after)
      if (start === null && end === null) continue
      result.push({ key, role, label, unit, start, end, diff: delta(start, end) })
    }
    const changes = result.filter((v) => v.role === '参数' && v.start !== v.end)
    const position = result.some((v) => ['位置', '取样'].includes(v.role) && v.start !== v.end)
    const missing = result.some((v) => v.diff === null)
    const hints = []
    if (changes.length && position)
      hints.push('参数和取样位置都变了。固定同一个位置再比较，才方便判断参数的影响。')
    else if (changes.length > 1)
      hints.push('有 ' + changes.length + ' 个参数同时变化。要单独研究某一项，先固定其他参数。')
    else if (changes.length === 1) hints.push('取样位置相同，这次只调整了「' + changes[0].label + '」。')
    else if (position) hints.push('设置的参数没有变化。两列来自不同的取样位置。')
    else if (result.some((v) => v.start !== v.end))
      hints.push('参数和取样位置看起来相同，但有读数不同。请核对采样精度、求解状态或缺失数据。')
    else hints.push('当前可对照的数值相同。')
    if (missing) hints.push('“—”表示没有可比较的读数，不按零计算。')
    return { rows: result, hints }
  }
  const same = (shot, state) =>
    !!shot && JSON.stringify(shot.custom || null) === JSON.stringify(state.custom || null)
  function capture(state, lab, note) {
    return {
      at: new Date().toISOString(),
      version: 1,
      lab: structuredClone(lab),
      ...(state.custom ? { custom: structuredClone(state.custom) } : {}),
      ...(note?.trim() ? { note: note.trim().slice(0, 1200) } : {}),
    }
  }
  function csv(pair) {
    // Only emit recorded numeric values and the labels that identify them.
    // Quotes alone won't stop a spreadsheet from evaluating an untrusted label.
    const cell = (value) => {
      if (typeof value === 'number') return Number.isFinite(value) ? String(value) : ''
      if (value == null) return ''
      const raw = String(value).replace(/[\u0000-\u001f\u007f\u0085\u2028\u2029]+/gu, ' ')
      const prefix = /^[\s\u200b-\u200f\u202a-\u202e\u2060-\u206f]*[=+@＝＋＠－-]/u.test(raw) ? "'" : ''
      return '"' + prefix + raw.replace(/"/g, '""') + '"'
    }
    const matrix = [
      ['类型', '观察量', '单位', 'A', 'B', 'B − A'],
      ...pair.rows.map((v) => [v.role, v.label, v.unit, v.start, v.end, v.diff]),
    ]
    return '\uFEFF' + matrix.map((row) => row.map(cell).join(',')).join('\r\n') + '\r\n'
  }
  function prompt(pair, first, last) {
    const note = (x) => (x?.note ? '　我的记录「' + Outbound.redact(x.note).slice(0, 300) + '」' : '')
    const line = (v) =>
      v.role +
      ' ' +
      Outbound.redact(v.label).slice(0, 65) +
      ' ' +
      fmt(v.start) +
      ' → ' +
      fmt(v.end) +
      (v.unit ? ' ' + Outbound.redact(v.unit).slice(0, 30) : '')
    const rows = pair.rows.slice().sort((a, b) => Number(b.start !== b.end) - Number(a.start !== a.end))
    const summary = [
      '请结合当前计算关系解释这组实测操作。核对控制变量和单位，区分观察与推断，指出还需怎样验证。',
      'A' + note(first) + ' → B' + note(last),
      '以下是这次操作的对照读数，— 表示缺少数值。',
    ]
    for (const item of rows) {
      if (summary.join('\n').length + line(item).length > 2250) {
        summary.push('其余读数已省略。')
        break
      }
      summary.push(line(item))
    }
    return summary.join('\n')
  }
  function mount(el, state, scene, callbacks) {
    const box = $('.snapshots', el)
    if (!box) return null
    const label = (shot, index) => '记录 ' + (state.shots.length - index) + ' · ' + stamp(shot.at)
    const describe = (shot) => {
      const v = shot.lab
      return [
        ...Object.entries(v.values || {}),
        ...Object.entries(v.probe || {}),
        ...Object.entries(v.metrics || {}),
      ]
        .filter(([, n]) => Number.isFinite(n))
        .map(([k, n]) => k + ' = ' + fmt(n))
        .join('　')
    }
    let pair, selectA, selectB, body, ask, exportPair, frame, first, last
    function display() {
      frame = 0
      if (!body?.isConnected) return
      first = state.shots[Number(selectA.value)]
      last =
        selectB.value === 'live'
          ? { lab: state.lab, note: state.experimentNote, custom: state.custom }
          : state.shots[Number(selectB.value)]
      if (!same(first, state) || !same(last, state)) {
        body.innerHTML =
          '<p class="sub">两次记录使用了不同的计算式。先恢复相应版本，再比较同一算式下的变化。</p>'
        pair = null
        ask.disabled = exportPair.disabled = true
        return
      }
      pair = compare(scene, first.lab, last.lab)
      ask.disabled = exportPair.disabled = !pair.rows.length
      const isLive = selectB.value === 'live'
      const hints =
        pair.hints.join(' ') +
        (isLive && pair.rows.every((v) => v.start === v.end)
          ? ' 拖动图上的参数或探针，这里的对照会同步变化。'
          : '')
      body.innerHTML = `<div class="measurement-wrap" tabindex="0" aria-label="两次读数的数值比较">
       <table><thead><tr><th scope="col">观察量</th><th scope="col">A</th><th scope="col">B</th><th scope="col">B − A</th></tr></thead>
       <tbody>${pair.rows.map((v) => `<tr class="${v.diff ? 'observation-changed' : ''}"><th scope="row"><small>${esc(v.role)}</small>${esc(v.label)}${v.unit ? ' · ' + esc(v.unit) : ''}</th><td>${fmt(v.start)}</td><td>${fmt(v.end)}</td><td>${sign(v.diff)}</td></tr>`).join('')}</tbody></table>
     </div><p class="compare-hint">${esc(hints)}</p>`
    }
    const supportsPrediction = globalThis.Prediction && callbacks.widget?.activeParameters?.().length > 0
    function paint(showResult = false) {
      if (frame) cancelAnimationFrame(frame)
      frame = 0
      const shots = state.shots || []
      const options = shots
        .map(
          (shot, j) =>
            `<option value="${j}" ${same(shot, state) ? '' : 'disabled'}>${esc(label(shot, j))}${same(shot, state) ? '' : ' · 其他算式'}</option>`,
        )
        .join('')
      const eligible = shots.findIndex((t) => same(t, state))
      const editing = $('.experiment-note', box)?.open || state.experimentNote
      const older = $('.observation-history', box)?.open
      box.innerHTML = `${supportsPrediction ? '<button type="button" class="btn predict-now" data-launch-predict>先预测，再验证　→</button>' : ''}<details class="experiment-note" ${editing ? 'open' : ''}><summary>写实验笔记</summary>
       <label>${esc(scene.title || '本次实验')}<textarea class="observation-input" rows="2" maxlength="1200" placeholder="写下预测或发现。点「记录此刻」时会和当前读数一起保存。">${esc(state.experimentNote || '')}</textarea></label>
       <button class="btn" type="button" data-reader="snap">连同读数一起记录</button></details>
       ${eligible >= 0 && shots[eligible].prediction ? Prediction.show(shots[eligible].prediction, eligible, showResult === true) : ''}
       ${
         eligible >= 0
           ? `<div class="live-compare"><div class="row"><h3>实验对照</h3><div class="actions"><button type="button" class="btn plain" data-export-pair title="只导出表中各项原始读数与差值，不含观察笔记">导出对照 CSV</button><button type="button" class="btn plain" data-explain-pair>追问这组变化 →</button></div></div>
       <div class="compare-choices"><label>A<select aria-label="基准读数" class="observe-a">${options}</select></label>
       <label>B<select aria-label="对照读数" class="observe-b"><option value="live">当前读数 · 实时</option>${options}</select></label></div>
       <div class="observation-result"></div></div>`
           : ''
       }
       ${
         shots.length
           ? `<details class="observation-history" ${older || shots.length <= 3 ? 'open' : ''}><summary>记录与恢复 · ${shots.length}</summary>
       ${shots
         .map(
           (shot, j) => `<div class="row line observation-row"><div><small>${esc(label(shot, j))}</small>
          <p class="sub">${esc(describe(shot))}</p>${shot.note ? `<p class="note">${esc(shot.note)}</p>` : ''}${shot.prediction && j !== eligible && same(shot, state) ? Prediction.show(shot.prediction, j) : ''}</div>
          <button type="button" class="btn" data-reader="restore-${j}">${same(shot, state) ? '恢复' : '回到当时算式'}</button></div>`,
         )
         .join('')}</details>`
           : ''
       }`
      const editor = $('.observation-input', box)
      if (supportsPrediction)
        $('[data-launch-predict]', box).onclick = () =>
          Prediction.open(scene, state, callbacks.widget, box, () => {
            paint(true)
            callbacks.save()
            $('.prediction-result', box)?.scrollIntoView({ block: 'center' })
          })
      for (const b of box.querySelectorAll('[data-predict-again]'))
        b.onclick = () => {
          const p = shots[Number(b.dataset.predictAgain)]
          if (p?.prediction && same(p, state)) callbacks.ask(Prediction.question(p.prediction))
        }
      editor.oninput = () => {
        state.experimentNote = editor.value
        callbacks.save('draft')
      }
      body = $('.observation-result', box)
      if (!body) return
      selectA = $('.observe-a', box)
      selectB = $('.observe-b', box)
      ask = $('[data-explain-pair]', box)
      exportPair = $('[data-export-pair]', box)
      exportPair.onclick = () => {
        display()
        if (pair?.rows.length)
          download(new Blob([csv(pair)], { type: 'text/csv;charset=utf-8' }), '理工研习室-实验对照.csv')
      }
      selectA.value = String(showResult === true && eligible === 0 && shots.length > 1 ? 1 : eligible)
      if (showResult === true) selectB.value = '0'
      selectA.onchange = selectB.onchange = display
      ask.onclick = () => {
        display()
        if (pair) callbacks.ask(prompt(pair, first, last))
      }
      display()
    }
    paint()
    return {
      paint,
      update() {
        if (!frame && selectB?.value === 'live' && body?.isConnected) frame = requestAnimationFrame(display)
      },
      destroy() {
        if (frame) cancelAnimationFrame(frame)
      },
    }
  }
  const api = Object.freeze({ rows, compare, same, capture, csv, mount })
  if (typeof module !== 'undefined' && module.exports) module.exports = api
  root.ExperimentLog = api
})(globalThis)
