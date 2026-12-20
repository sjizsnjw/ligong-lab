// This preview uses only local timetable constraints. A blank region says nothing about availability.
const WeekPreview = (() => {
  const tick = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3))
  const weekday = '日一二三四五六'
  function intervals(list) {
    const spans = []
    for (const t of [...list].sort((a, b) => a.start.localeCompare(b.start))) {
      const tail = spans.at(-1)
      if (tail && tail.end >= t.start) {
        if (t.end > tail.end) tail.end = t.end
      } else spans.push({ start: t.start, end: t.end })
    }
    return spans.map((t) => t.start + '–' + t.end).join('、')
  }
  function row(profile, date, today, busy, fromFiles) {
    const rules = Strategy.windows(profile, date, today, '', today, fromFiles)
    const { blocked, available } = Cadence.reconcile(
      { slots: [] },
      { date, after: '00:00', blocked: [...rules.blocked, ...busy], available: rules.available },
    )
    const pace = Strategy.rhythm(profile, date, today)
    const fileBusy = intervals(fromFiles.blocked),
      occupied = intervals(blocked)
    const extras = [
      fileBusy && fileBusy !== occupied ? '其中课表占用 ' + fileBusy : '',
      pace.maxSession != null ? '每段最多 ' + pace.maxSession + ' 分钟' : '',
      pace.minBreak ? '段间休息至少 ' + pace.minBreak + ' 分钟' : '',
      pace.maxDaily != null ? '单日上限 ' + pace.maxDaily + ' 分钟' : '',
      pace.minSession != null ? '每次至少 ' + pace.minSession + ' 分钟' : '',
    ].filter(Boolean)
    const notes = [...rules.warnings, ...pace.warnings]
    const name = date === today ? '今天' : '周' + weekday[new Date(date + 'T12:00:00Z').getUTCDay()]
    const spans = [
      available.length ? '可学 ' + intervals(available) : '',
      occupied ? (fileBusy === occupied ? '课表占用 ' : '保留 ') + occupied : '',
    ].filter(Boolean)
    return { date, name, available, blocked, extras, notes, spans }
  }
  function strip(data, chosen) {
    const paint = (rows, type) =>
      rows
        .map((s) => {
          const start = tick(s.start),
            end = tick(s.end)
          return `<i class="${type}" style="left:${start / 14.4}%;width:${(end - start) / 14.4}%"></i>`
        })
        .join('')
    const hint = data.date + ' ' + data.name + ' ' + (data.spans.join('，') || '未指定')
    return `<button type="button" class="week-strip" data-peek="${data.date}" title="${esc(hint)}" aria-label="${esc(hint)}" aria-pressed="${data.date === chosen}">
    <span>${data.name}</span><span class="week-track">${paint(data.available, 'study-allowed')}${paint(data.blocked, 'study-blocked')}</span></button>`
  }
  function mount(form) {
    const desktop = $('#week-desktop'),
      mobile = $('#week-mobile')
    if (!desktop || !mobile) return null
    const profile = data.planner.profile
    const cache = new Map()
    let filePreview = null
    let version = 0,
      peek = '',
      rows = [],
      notices = []
    const selected = () => (data.planner.targetDate >= localDay() ? data.planner.targetDate : localDay())
    const clockText = (s) => esc(s).replace(/\d{2}:\d{2}–\d{2}:\d{2}/g, (t) => '<bdi>' + t + '</bdi>')
    function detail() {
      const item = rows.find((r) => r.date === peek) || rows[0]
      if (!item) return
      const isSelected = selected() === item.date
      const body = `<div class="week-selection">
      <div class="row"><b>${item.date.slice(5).replace('-', ' / ')}　${item.name}</b>
      <button type="button" data-select-study="${item.date}" ${isSelected ? 'disabled' : ''}>${isSelected ? '计划日 ✓' : '选为计划日 →'}</button></div>
      ${item.spans.map((s) => `<span>${clockText(s)}</span>`).join('') || '<span>这天没有识别到明确时间。</span>'}
      ${item.extras.length ? '<span>' + clockText(item.extras.join('，')) + '</span>' : ''}
      ${[...new Set([...notices, ...item.notes])]
        .slice(0, 2)
        .map((t) => `<small>${esc(t)}</small>`)
        .join('')}
      </div>`
      for (const node of [desktop, mobile]) {
        for (const b of node.querySelectorAll('[data-peek]'))
          b.setAttribute('aria-pressed', String(b.dataset.peek === item.date))
        const area = $('.week-detail', node)
        if (area) area.innerHTML = body
      }
    }
    function draw() {
      const allowed = rows.some((d) => d.spans.length || d.extras.length || d.notes.length)
      if (!allowed && !notices.length) {
        mobile.hidden = true
        desktop.hidden = true
        return
      }
      desktop.hidden = false
      mobile.hidden = false
      const html = `<div class="week-figure"><div class="week-key"><span><i class="study-allowed"></i>可学</span><span><i class="study-blocked"></i>保留</span><small>空白未指定</small></div>
      <div class="week-marks"><small>0</small><small>6</small><small>12</small><small>18</small><small>24 时</small></div>
      ${rows.map((r) => strip(r, peek)).join('')}
      <div class="week-detail" aria-live="polite"></div></div>`
      desktop.innerHTML = '<strong>本机识别 · 点选日期核对</strong>' + html
      $('.mobile-week-content', mobile).innerHTML = html
      detail()
    }
    for (const node of [desktop, mobile]) {
      node.onclick = (e) => {
        const choice = e.target.closest('[data-peek],[data-select-study]')
        if (!choice) return
        if (choice.dataset.peek) {
          peek = choice.dataset.peek
          detail()
          return
        }
        const target = choice.dataset.selectStudy
        if (!Strategy.dayOK(target) || target < localDay()) return
        data.planner.targetDate = target
        peek = target
        detail()
        form.dispatchEvent(new Event('week-selected'))
        toast('计划日期已设为 ' + target + '，最后一步仍可修改。')
      }
    }
    async function update() {
      const current = ++version,
        today = localDay()
      const initial = selected() > Strategy.shift(today, 6) ? selected() : today
      if (initial > '9999-12-20') return
      const dates = Array.from({ length: 7 }, (_, i) => Strategy.shift(initial, i)).filter(
        (d) => d <= '9999-12-20',
      )
      if (!dates.includes(peek)) peek = selected()
      const calendars = profile.calendar.selection.filter((s) =>
        data.docs.some((d) => d.id === s.id && d.meta?.kind === 'calendar'),
      )
      const seen = new Set()
      const days = []
      let files = []
      if (calendars.length < profile.calendar.selection.length) {
        const key = JSON.stringify([profile.calendar, profile.schedule])
        try {
          if (filePreview?.key !== key)
            filePreview = { key, result: Sources.schedule(profile, initial, true) }
          files = (await filePreview.result).sources
          if (current !== version || !form.isConnected) return
        } catch {
          if (current !== version || !form.isConnected) return
          filePreview = null
          seen.add('部分课表资料未能读取。请核对资料范围或在文字中补充。')
        }
      } else filePreview = null
      for (const date of dates) {
        const busy = []
        for (const file of calendars) {
          const key = date + '/' + file.id
          if (!cache.has(key)) cache.set(key, Sources.calendarFor(file.id, date))
          try {
            const parsed = await cache.get(key)
            if (current !== version || !form.isConnected) return
            busy.push(...parsed.busy)
            for (const warning of parsed.warnings) seen.add(warning)
          } catch {
            cache.delete(key)
            seen.add('日历未能完整读取，请打开原文件核对。')
          }
        }
        const fromFiles = Strategy.fileWindows(profile, date, today, files)
        days.push(row(profile, date, today, busy, fromFiles))
        if (calendars.length || files.length) await new Promise((ok) => setTimeout(ok, 0))
        if (current !== version || !form.isConnected) return
      }
      rows = days
      notices = [...seen]
      draw()
    }
    update().catch(() => {
      desktop.hidden = true
      mobile.hidden = true
    })
    return () =>
      update().catch(() => {
        desktop.hidden = true
        mobile.hidden = true
      })
  }
  return { mount }
})()
