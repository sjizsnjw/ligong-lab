// Build the history, review links and course handoff from saved records only.
const Personal = (() => {
  const cut = (x, n = 65) => (String(x || '').length > n ? String(x).slice(0, n) + '…' : String(x || ''))
  const link = (s, r, i) => `href="#studio/${s.id}/${r.id}" ${i != null ? 'data-unit="' + i + '"' : ''}`
  // Visit each actual piece of work once. Avoid formatting a multi-year
  // history of answers and experiment parameters just to count recent days.
  function visit(includeArchived, add) {
    for (const s of data.spaces) {
      if (s.archived && !includeArchived) continue
      for (const r of s.runs) {
        add(r.parent ? '追问' : '新研习', r.at, s, r, r.focus == null ? undefined : 0)
        for (const [i, v] of Object.entries(r.ui)) {
          for (const a of v.attempts || []) add('作答', a.at, s, r, i, a)
          for (const item of v.shots || []) add('实验', item.at, s, r, i, item)
        }
        if (r.note && r.notedAt) add('笔记', r.notedAt, s, r)
      }
    }
  }
  function index(includeArchived = false) {
    const items = []
    visit(includeArchived, (kind, at, s, r, i, entry) =>
      items.push({ kind, at, s, r, i, entry, time: Date.parse(at) }),
    )
    return items.sort((a, b) => b.time - a.time)
  }
  function describe({ kind, at, s, r, i, entry }) {
    const b = r.lesson.blocks[i]
    let title = r.lesson.title,
      desc = r.question
    if (kind === '作答') {
      title = b.skill || b.title || cut(b.task)
      desc = Learning.status(entry) + ' · ' + cut(entry.answer, 100)
    } else if (kind === '实验') {
      title = b.title || title
      const prediction = entry.prediction && globalThis.Prediction?.sentences(entry.prediction)
      desc = prediction
        ? [prediction.heading, prediction.numbers].join(' · ')
        : [
            Object.entries(entry.lab.values || {})
              .map(([k, v]) => k + ' = ' + v)
              .join('，'),
            entry.note && cut(entry.note, 130),
          ]
            .filter(Boolean)
            .join(' · ')
    } else if (kind === '笔记') desc = r.note
    return { kind, at, title, desc, i, s, r }
  }
  const events = (includeArchived = false) => index(includeArchived).map(describe)
  function row(item) {
    const v = describe(item)
    const context = cut(
      [...new Set([v.s.course, v.s.title].filter((x) => x && x !== v.title))].join(' · '),
      65,
    )
    const detail = [context, cut(v.desc, 150)].filter(Boolean).join(' · ')
    return `<a class="personal-event" ${link(v.s, v.r, v.i)}><time>${esc(stamp(v.at))}</time>${chip(v.kind)}<span><strong>${esc(cut(v.title, 92))}</strong>${detail ? `<small>${esc(detail)}</small>` : ''}</span></a>`
  }
  function log(items = index()) {
    if (!items.length) return ''
    return `<article class="card records-panel"><div class="row"><h2>研习足迹</h2><select id="record-filter" aria-label="筛选研习记录"><option value="">全部研习</option>${[...new Set(items.map((i) => i.kind))].map((kind) => `<option>${esc(kind)}</option>`).join('')}</select></div>
   <div class="room-filters"><small id="record-count" class="sub" role="status">共 ${items.length} 条</small><input type="search" id="record-search" aria-label="按课程、章节或研习主题筛选" placeholder="课程、章节或研习主题"></div>
   <div id="personal-events">${items.slice(0, 12).map(row).join('')}</div>
   <button type="button" class="btn plain" id="more-events" ${items.length <= 12 ? 'hidden' : ''}>显示更多</button></article>`
  }
  // Each midnight is resolved separately in the local timezone. The elapsed
  // time between two local midnights can be shorter or longer than 24 hours.
  const midnight = (day) => Date.parse(day + 'T00:00:00')
  function activity() {
    const today = localDay()
    const days = Array.from({ length: 14 }, (_, i) => Strategy.shift(today, i - 13))
    const starts = days.map(midnight),
      end = midnight(Strategy.shift(today, 1))
    const counts = days.map(() => 0)
    let any = false,
      independent = 0,
      assisted = 0,
      wrong = 0,
      attempts = 0,
      cost = 0
    visit(false, (kind, at, s, r, i, entry) => {
      any = true
      const time = Date.parse(at)
      if (time >= starts[0] && time < end) {
        let j = 13
        while (j > 0 && time < starts[j]) j--
        counts[j]++
      }
      if (kind === '作答') {
        attempts++
        if (entry === r.ui[i].attempts.at(-1)) {
          if (entry.ok === true) {
            if (entry.help) assisted++
            else independent++
          } else if (Learning.need(entry)) wrong++
        }
      } else if (kind === '新研习' || kind === '追问') cost += Math.max(0, Number(r.metadata?.cny) || 0)
    })
    if (!any) return ''
    const peak = Math.max(1, ...counts)
    return `<section class="card records-panel">
   <div class="row"><h2>最近两周的研习</h2><button type="button" class="btn plain" data-journal-log>查看足迹</button></div>
   <div class="activity-bars">${counts
     .map((count, i) => {
       const tip = days[i] + '　' + count + ' 条记录'
       return `<button type="button" class="activity-cell" aria-label="${tip}" aria-pressed="false" data-history-day="${days[i]}" title="${tip}"><span class="activity-number">${count || ''}</span><i style="height:${count ? Math.max(3, (90 * count) / peak) : 0}px"></i><span>${Number(days[i].slice(-2))}</span></button>`
     })
     .join(
       '',
     )}</div><p class="sub">${counts.filter(Boolean).length} 天有学习记录。点击一天可查看具体内容。计数包含新研习、追问、作答、实验快照和笔记更新。</p>
   <div id="history-selected"></div>
   <div class="actions personal-totals"><small>累计</small>${chip('独立答对 ' + independent + ' 题')}${chip('提示后答对 ' + assisted + ' 题')}${chip('待订正 ' + wrong + ' 题')}${chip('作答 ' + attempts + ' 次')}</div>
   ${cost ? `<small>未归档研习的 API 用量估算合计 ¥${cost.toFixed(5)}。不含未保存的请求，不作为实际账单。</small>` : ''}</section>`
  }
  const fold = (value) => value.normalize('NFKC').toLowerCase().trim()
  function integrate(page) {
    const lead = $('#journal-log')
    if (page !== 'journal' || !lead) return
    const items = index()
    lead.innerHTML = log(items)
    if (!items.length) return
    const type = $('#record-filter'),
      search = $('#record-search'),
      more = $('#more-events'),
      list = $('#personal-events')
    // Keep the index scoped to the mounted page. Navigation, restore and edits
    // create a new page, so no stale private material persists in a global cache.
    const titles = new Map()
    for (const { s, r } of items)
      if (!titles.has(r)) titles.set(r, fold([s.course, s.chapter, s.title, r.lesson.title].join(' ')))
    let visible = items,
      n = 12
    const display = () => {
      const q = fold(search.value)
      visible = items.filter(
        (v) => (!type.value || v.kind === type.value) && (!q || titles.get(v.r).includes(q)),
      )
      n = 12
      $('#record-count').textContent = '共 ' + visible.length + ' 条'
      list.innerHTML =
        visible.slice(0, n).map(row).join('') ||
        '<p class="sub">没有匹配的记录，可以改用其他关键词或类型。</p>'
      more.hidden = n >= visible.length
    }
    type.onchange = display
    search.oninput = display
    more.onclick = () => {
      list.insertAdjacentHTML(
        'beforeend',
        visible
          .slice(n, n + 24)
          .map(row)
          .join(''),
      )
      n += 24
      more.hidden = n >= visible.length
    }
    const jump = $('[data-journal-log]')
    if (jump)
      jump.onclick = () => {
        lead.scrollIntoView({ block: 'start' })
        search.focus({ preventScroll: true })
      }
    const buttons = document.querySelectorAll('[data-history-day]')
    for (const button of buttons)
      button.onclick = () => {
        const date = button.dataset.historyDay,
          start = midnight(date),
          end = midnight(Strategy.shift(date, 1)),
          rows = []
        for (const item of items) {
          if (item.time < start) break
          if (item.time < end) rows.push(item)
        }
        for (const el of buttons) el.setAttribute('aria-pressed', String(el === button))
        $('#history-selected').innerHTML =
          `<h3>${esc(date)} · ${rows.length} 条</h3>` + rows.map(row).join('')
      }
  }
  return { events, integrate, activity, log }
})()
