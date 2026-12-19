// Explicit, tab-local stopwatch. Only minutes confirmed by the student become part of a plan.
;((root) => {
  'use strict'
  const key = 'study-time-v1' + (typeof ModelClient !== 'undefined' ? ModelClient.scope || '' : '')
  const max = 86400000
  const pad = (n) => String(n).padStart(2, '0')
  function endOfDay(ymd) {
    const [y, m, d] = ymd.split('-').map(Number)
    return new Date(y, m - 1, d + 1).getTime()
  }
  function elapsed(timer, now = Date.now()) {
    const end = endOfDay(timer.date)
    const running = timer.since == null ? 0 : Math.max(0, Math.min(now, end) - timer.since)
    return Math.min(max, timer.ms + running)
  }
  function format(ms) {
    const n = Math.floor(ms / 1000)
    return [Math.floor(n / 3600), Math.floor(n / 60) % 60, n % 60].map(pad).join(':')
  }
  function valid(t) {
    return (
      !!t &&
      typeof t.date === 'string' &&
      /^[1-9]\d{3}-\d\d-\d\d$/.test(t.date) &&
      Number.isFinite(endOfDay(t.date)) &&
      Number.isFinite(Date.parse(t.date + 'T00:00:00Z')) &&
      new Date(t.date + 'T00:00:00Z').toISOString().slice(0, 10) === t.date &&
      typeof t.id === 'string' &&
      /^[A-Za-z0-9-]{1,100}$/.test(t.id) &&
      Number.isSafeInteger(t.ms) &&
      t.ms >= 0 &&
      t.ms <= max &&
      (t.since === null ||
        (Number.isSafeInteger(t.since) &&
          t.since >= new Date(t.date + 'T00:00:00').getTime() &&
          t.since < endOfDay(t.date)))
    )
  }
  function pause(timer, now = Date.now()) {
    return { ...timer, ms: elapsed(timer, now), since: null }
  }
  function resume(timer, now = Date.now()) {
    if (
      timer.since !== null ||
      now >= endOfDay(timer.date) ||
      now < new Date(timer.date + 'T00:00:00').getTime()
    )
      return timer
    return { ...timer, since: now }
  }
  const minutes = (t, now) => Math.round(elapsed(t, now) / 60000)
  let active,
    interval,
    inMemory = false
  const match = (date, id) => active?.date === date && active.id === id
  function owner() {
    if (!active) return
    return data.planner.days.find((d) => d.date === active.date)?.slots.find((s) => s.id === active.id)
  }
  function persist(timer) {
    active = timer
    try {
      if (active) sessionStorage.setItem(key, JSON.stringify(active))
      else sessionStorage.removeItem(key)
    } catch {
      if (!inMemory) toast('浏览器未允许临时存储，刷新后计时会丢失。')
      inMemory = true
    }
  }
  function tick() {
    if (!active) return
    if (active.since !== null && (active.date !== localDay() || Date.now() < active.since)) {
      persist(pause(active))
      paint()
      return
    }
    for (const node of document.querySelectorAll('[data-elapsed]')) node.textContent = format(elapsed(active))
  }
  function paint() {
    const bar = $('#study-clock')
    if (!bar) return
    clearInterval(interval)
    bar.hidden = !active
    bar.replaceChildren()
    if (active) {
      const s = owner(),
        today = active.date === localDay()
      const url = '#today/' + active.date + '/' + active.id
      const text = s ? s.start + '　' + s.course : '原时段已变更'
      bar.innerHTML = `<div class="clock-host"><a class="clock-destination" href="${url}">
        <span class="clock-lamp ${active.since === null ? 'paused' : ''}"></span>
        <span>${today ? '' : esc(active.date) + ' · '}${esc(text)}</span></a>
       <div class="clock-commands"><time role="timer" data-elapsed>${format(elapsed(active))}</time>
       ${active.since !== null ? '<button type="button" data-clock="pause">暂停</button>' : today ? '<button type="button" data-clock="resume">继续</button>' : '<span>已跨日暂停</span>'}
       <button type="button" data-clock="finish">${s ? '核对用时' : '结束计时'}</button></div></div>`
      if (active.since !== null) interval = setInterval(tick, 1000)
    }
    for (const btn of document.querySelectorAll('[data-clock="start"]')) {
      const selected = match(btn.dataset.date, btn.dataset.clockId)
      btn.textContent = selected ? '查看计时' : active ? '正在计时其他时段' : '开始计时'
      btn.disabled = !!active && !selected
      if (btn.dataset.date !== localDay()) btn.hidden = true
    }
  }
  function mount() {
    if (active === undefined) {
      active = null
      try {
        const timer = JSON.parse(sessionStorage.getItem(key))
        if (valid(timer)) active = timer
      } catch {}
    }
    tick()
    paint()
  }
  function finish() {
    if (!active) return
    persist(pause(active))
    paint()
    const timer = active,
      s = owner(),
      original = s?.feedback
    const m = minutes(timer),
      old = original?.minutes
    const message =
      timer.date === localDay()
        ? '已扣除暂停时间。离开页面时计时会继续，请按实际学习时间修正。'
        : '上一个学习日已结束，计时最多到当日午夜。请核对实际用时。'
    modal(
      '核对本次用时',
      `<form id="timer-review">
     <div class="clock-face"><span>${esc(timer.date)}${s ? '　' + esc(s.start) + '–' + esc(s.end) + ' · ' + esc(s.course) : ''}</span><strong>${format(timer.ms)}</strong></div>
     <p class="sub">${message}只在确认后写入用时，不改变完成比例和文字记录。</p>
     ${
       s
         ? `${
             old != null
               ? `<p>这段已经记录了 ${old} 分钟。请选择怎样记入，或直接修改。</p>
       <div class="actions"><button type="button" class="btn" data-amount="${m}">只记这次 · ${m} 分</button>
       <button type="button" class="btn" data-amount="${old + m}" ${old + m > 1440 ? 'disabled' : ''}>相加 · ${+(old + m).toFixed(3)} 分</button></div>`
               : ''
           }
       <label>这个时段的实际总用时（分钟）<input name="minutes" type="number" required min="0" max="1440" step="1" inputmode="numeric" value="${old == null && m > 0 ? m : ''}" placeholder="${m === 0 ? '不足半分钟，按实际情况填写' : '填写总分钟数'}"></label>`
         : '<p class="danger">原时段已变更，本次计时无法自动写入。</p>'
     }
     <p class="clock-error danger" role="alert"></p>
     <div class="actions">${s ? '<button type="submit" class="btn primary">保存并查看时段</button>' : ''}
       <button type="button" class="btn plain" data-discard-time>放弃本次计时</button></div>
     <small>未保存的计时只在这个标签页保留。关闭此窗口会保持暂停。</small>
    </form>`,
    )
    const form = $('#timer-review'),
      messageBox = $('.clock-error', form)
    const input = $('input', form)
    for (const b of form.querySelectorAll('[data-amount]'))
      b.onclick = () => {
        input.value = String(Math.round(+b.dataset.amount))
        input.focus()
      }
    const discard = $('[data-discard-time]', form)
    discard.onclick = () => {
      if (discard.dataset.confirm !== 'yes') {
        discard.textContent = '确认放弃计时'
        discard.dataset.confirm = 'yes'
        return
      }
      if (active !== timer) return
      persist(null)
      paint()
      close()
    }
    form.onsubmit = async (e) => {
      e.preventDefault()
      if (!s || !input || !input.validity.valid || form.dataset.saving) return
      if (locked || timer !== active || owner() !== s || s.feedback !== original) {
        messageBox.textContent = '时段已发生变化，请关闭并重新核对。'
        return
      }
      form.dataset.saving = 'yes'
      const result = input.valueAsNumber
      if (old !== result)
        s.feedback = {
          done: '',
          remaining: '',
          percent: null,
          ...original,
          minutes: result,
          at: new Date().toISOString(),
        }
      if (!(await save())) {
        messageBox.textContent = '用时尚未保存，请先导出当前记录。'
        return
      }
      if (active === timer) persist(null)
      paint()
      if (!form.isConnected || !$('#dialog').open) return
      close()
      navigate('today/' + timer.date + '/' + timer.id)
      toast('时段用时已保存为 ' + result + ' 分钟。')
    }
  }
  function handle(e) {
    const button = e.target.closest('[data-clock]')
    if (!button) return
    const action = button.dataset.clock
    if (action === 'start') {
      const { date, clockId: id } = button.dataset
      if (active) {
        if (match(date, id)) $('#study-clock').scrollIntoView({ block: 'center' })
        return
      }
      if (locked || date !== localDay()) return toast('只能为今天的时段计时，请核对日期。')
      if (Planner.busy()) return toast('正在更新计划，请等生成完成。')
      const t = { date, id, since: Date.now(), ms: 0 }
      if (!valid(t) || !data.planner.days.find((d) => d.date === date)?.slots.some((s) => s.id === id)) return
      persist(t)
      paint()
      $('#study-clock').scrollIntoView({ block: 'center' })
      toast('已开始计时。离开页面时继续，休息时可暂停。')
    } else if (active) {
      if (action === 'finish') return finish()
      if (action === 'pause') persist(pause(active))
      if (action === 'resume') persist(resume(active))
      paint()
    }
  }
  if (typeof document !== 'undefined') {
    document.addEventListener('click', handle)
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) tick()
    })
  }
  const api = Object.freeze({
    valid,
    format,
    endOfDay,
    elapsed,
    pause,
    resume,
    minutes,
    mount,
    slot: (date) => (active && date === active.date ? active.id : null),
  })
  if (typeof module !== 'undefined' && module.exports) module.exports = api
  root.StudyClock = api
})(globalThis)
