// Local hypothesis test. The value is only recalculated after the learner submits a prediction.
;((root) => {
  'use strict'
  const Log =
    typeof module !== 'undefined' && module.exports ? require('./experiment-log.js') : root.ExperimentLog
  const finite = Number.isFinite
  const displayed = (n) => Number(n.toPrecision(9))
  const fmt = (n) => (finite(n) ? String(displayed(n)) : '—')
  const direction = (a, b) => Math.sign(displayed(b) - displayed(a))
  const words = (n) => (n === 1 ? '增大' : n === -1 ? '减小' : '不变')
  function choices(scene, lab, keys) {
    const inputs = (scene.params || []).filter(
      (p) =>
        keys.includes(p.key) &&
        finite(lab.values?.[p.key]) &&
        finite(p.min) &&
        finite(p.max) &&
        p.max > p.min,
    )
    const outputs = Log.rows(scene, lab).filter(
      (r) => ['指标', '状态', '读数'].includes(r.role) && finite(r.value),
    )
    outputs.sort((a, b) => Number(b.role === '指标') - Number(a.role === '指标'))
    return { inputs, outputs }
  }
  function check(config, before, input, output, value, trend, estimate) {
    if (!input || !output || !finite(output.value)) throw Error('请选择有实际读数的测量项。')
    if (!finite(value) || value < input.min || value > input.max) throw Error('请输入范围内的新参数值。')
    const from = before.values[input.key]
    if (!finite(from) || displayed(value) === displayed(from))
      throw Error('新值和当前值相同，换一个能区分的值试试。')
    if (estimate !== null && !finite(estimate)) throw Error('请输入有效的预测数值，或只选择变化方向。')
    const implied = estimate == null ? null : direction(output.value, estimate)
    if (trend != null && implied != null && trend !== implied)
      throw Error('预测数值和所选方向不一致，请检查数值和单位。')
    const guess = implied ?? trend
    if (![-1, 0, 1].includes(guess)) throw Error('先预测变化方向，或写下你算出的数值。')
    if (!(config.params || []).some((p) => p.key === input.key)) throw Error('当前参数已改变，请重新选择。')
    return guess
  }
  function evaluate(scene, before, after, input, output, value, guess, estimate, why = '') {
    // A changed independent coordinate would confound a single-parameter test.
    const pair = Log.compare(scene, before, after)
    if (
      after.values?.[input.key] !== value ||
      pair.rows.some(
        (r) =>
          r.start !== r.end &&
          ((r.role === '参数' && r.key !== 'p-' + input.key) || r.role === '位置' || r.role === '取样'),
      )
    )
      throw Error('改变参数后，求解位置或其他条件也变化了。请固定同一取样点再验证。')
    const row = pair.rows.find((v) => v.key === output.key)
    if (!row || !finite(row.start) || !finite(row.end) || row.start !== output.value)
      throw Error('在新条件下无法取得可比读数。请检查定义域或改小变化幅度。')
    return {
      control: (input.label || input.key) + (input.unit ? ' · ' + input.unit : ''),
      measure: output.label,
      unit: output.unit || '',
      from: before.values[input.key],
      to: value,
      start: row.start,
      end: row.end,
      guess,
      estimate,
      ...(why.trim() ? { why: why.trim().slice(0, 800) } : {}),
    }
  }
  function sentences(p) {
    const observed = direction(p.start, p.end)
    const matches = observed === p.guess,
      unit = p.unit ? ' ' + p.unit : ''
    const numbers = p.measure + '　' + fmt(p.start) + ' → ' + fmt(p.end) + unit
    const reason =
      p.estimate == null
        ? ''
        : '我的估计 ' +
          fmt(p.estimate) +
          unit +
          '，计算读数减去估计为 ' +
          fmt(p.end - p.estimate) +
          unit +
          '。'
    const heading = matches ? '预测方向与计算一致' : '预测方向与计算不同'
    const description = p.control + '　' + fmt(p.from) + ' → ' + fmt(p.to)
    const outcome = '我预测' + words(p.guess) + '，按当前计算式读数' + words(observed) + '。'
    return { matches, heading, description, numbers, outcome, reason }
  }
  // A concise, optional planning signal. Keep personal hypotheses, numeric
  // guesses and the experimental readings out of this cross-topic summary.
  function summary(shots) {
    const shot = shots?.find((t) => t.prediction)
    if (!shot) return
    const p = shot.prediction
    const actual = direction(p.start, p.end)
    return {
      at: shot.at,
      control: p.control,
      measure: p.measure,
      forecast: words(p.guess),
      observed: words(actual),
      matches: p.guess === actual,
    }
  }
  function show(p, index, expanded = false) {
    if (!p) return ''
    const t = sentences(p)
    return `<details class="prediction-result ${t.matches ? '' : 'rethink'}" ${expanded ? 'open' : ''}>
    <summary>${esc(t.heading)} · ${esc(t.outcome)}</summary>
    <p>${esc(t.description)}</p><p><strong>${esc(t.numbers)}</strong></p>
    ${t.reason ? '<p>' + esc(t.reason) + '</p>' : ''}
    ${p.why ? '<p class="note">我的依据　' + esc(p.why) + '</p>' : ''}
    <small>按表中九位有效数字比较方向。${t.matches ? '这一次符合预测，还可以试试其他取值。' : '回到原式，核对这个量在式中的位置和单位。'}方向一致不代表数值完全一致。</small>
    <button type="button" class="btn plain" data-predict-again="${index}">结合这次预测追问 →</button></details>`
  }
  function question(p) {
    const t = sentences(p)
    const history = [t.description, t.numbers, t.outcome, t.reason, p.why && '我的依据是 ' + p.why]
      .filter(Boolean)
      .join('\n')
    const instruction = t.matches
      ? '为什么在这两个取值之间有这个变化？请引导我判断它在整个范围内是否成立，别把一次观察当作普遍规律。'
      : '先帮我找出推理里可能漏掉的条件。只提示第一步，再让我选一组数来验证。'
    return Outbound.redact(history + '\n' + instruction).slice(0, 2350)
  }
  function open(scene, state, widget, box, onSave) {
    if (!widget || !box.isConnected) return
    widget.pause()
    const before = structuredClone(state.lab)
    const { inputs, outputs } = choices(scene, before, widget.activeParameters())
    if (!inputs.length || !outputs.length)
      return toast('需要至少一个可调参数和有效读数，请先把探针移到可计算的位置。')
    const option = (v, i) =>
      `<option value="${i}">${esc(v.label || v.key)}${v.unit ? ' · ' + esc(v.unit) : ''}</option>`
    modal(
      '先预测，再验证',
      `<form id="prediction-form" class="predict-body">
    <p>只改变一个参数，其他参数和取样位置保持不变。提交后才会重算，并在当前实验里保留前后两组读数。</p>
    <label>要改变的参数<select name="input">${inputs.map(option).join('')}</select></label>
    <div class="predict-input"><div><small>当前值</small><strong id="predict-from"></strong></div><span aria-hidden="true">→</span><label>新值<input name="to" required step="any" type="number" autocomplete="off"></label></div>
    <small id="predict-range"></small>
    <label>想观察什么<select name="output">${outputs.map(option).join('')}</select></label>
    <div class="predict-start"></div>
    <fieldset><legend>你预计读数会怎样变化？</legend>
    ${[
      [1, '增大'],
      [0, '不变'],
      [-1, '减小'],
    ]
      .map(([n, v]) => `<label><input type="radio" name="direction" value="${n}">${v}</label>`)
      .join('')}</fieldset>
    <label>或直接写预测值<input name="estimate" type="number" step="any" placeholder="选了方向可以留空"></label>
    <label>你的判断依据（选填）<textarea name="why" rows="2" maxlength="800"></textarea></label>
    <p class="danger" role="alert"></p>
    <div class="actions"><button type="submit" class="btn primary">用当前算式验证</button><small>本机计算，不会调用模型</small></div>
   </form>`,
    )
    const form = $('#prediction-form')
    const f = (key) => form.elements.namedItem(key)
    const error = $('.danger', form)
    const param = () => inputs[+f('input').value]
    const observation = () => outputs[+f('output').value]
    const reset = () => {
      form.querySelectorAll('input[name="direction"]').forEach((n) => (n.checked = false))
      f('estimate').value = ''
      error.textContent = ''
    }
    f('input').onchange = () => {
      const p = param()
      f('to').min = String(p.min)
      f('to').max = String(p.max)
      f('to').value = ''
      $('#predict-from').textContent = fmt(before.values[p.key]) + (p.unit ? ' ' + p.unit : '')
      $('#predict-range').textContent =
        '允许范围　' + fmt(p.min) + ' 至 ' + fmt(p.max) + (p.unit ? ' ' + p.unit : '')
      reset()
    }
    f('output').onchange = () => {
      const r = observation()
      const positions = Log.rows(scene, before)
        .filter((t) => t.role === '位置')
        .map((t) => t.label + ' = ' + fmt(t.value))
      $('.predict-start', form).textContent =
        '当前读数　' +
        fmt(r.value) +
        (r.unit ? ' ' + r.unit : '') +
        (r.role !== '指标' && positions.length ? '　·　' + positions.join('，') : '')
      reset()
    }
    f('input').onchange()
    f('output').onchange()
    form.onsubmit = (e) => {
      e.preventDefault()
      e.stopPropagation()
      let applied = false
      try {
        if (locked || !box.isConnected) throw Error('实验已切换或本页已停止写入，请重新打开。')
        const input = param(),
          output = observation(),
          to = f('to').valueAsNumber
        const trend = f('direction').value === '' ? null : +f('direction').value
        const estimate = f('estimate').value === '' ? null : f('estimate').valueAsNumber
        const guess = check(scene, before, input, output, to, trend, estimate)
        applied = true
        widget.set({ ...before, values: { ...before.values, [input.key]: to } })
        const after = state.lab
        const result = evaluate(scene, before, after, input, output, to, guess, estimate, f('why').value)
        const a = Log.capture(state, before),
          b = Log.capture(state, after)
        // Preserve chronological order even when both snapshots fit in one clock tick.
        a.at = new Date(Date.parse(b.at) - 1).toISOString()
        b.prediction = result
        ;(state.shots ??= []).unshift(b, a)
        applied = false
        close()
        onSave()
      } catch (e) {
        if (applied) widget.set(before)
        error.textContent = e.message
        error.scrollIntoView({ block: 'nearest' })
      }
    }
  }
  const api = Object.freeze({ choices, check, evaluate, sentences, summary, show, question, open })
  if (typeof module !== 'undefined' && module.exports) module.exports = api
  root.Prediction = api
})(globalThis)
