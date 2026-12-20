// Time blocks and their feedback. Every activity and every piece of evidence comes from this personal book.
const DayView = (() => {
  const planner = () => data.planner
  const get = (date) => planner().days.find((d) => d.date === date)
  const dateText = (day, year = false) =>
    new Date(day + 'T12:00:00').toLocaleDateString('zh-CN', {
      month: 'long',
      day: 'numeric',
      weekday: 'long',
      ...(year ? { year: 'numeric' } : {}),
    })
  const minute = (s) => +s.slice(0, 2) * 60 + +s.slice(3)
  const length = (s) => minute(s.end) - minute(s.start)
  const trim = (s, n = 100) => (String(s || '').length > n ? String(s).slice(0, n) + '…' : String(s || ''))
  const current = () => new Date().getHours() * 60 + new Date().getMinutes()
  const active = (s, date) => date === localDay() && current() >= minute(s.start) && current() < minute(s.end)
  function report(s) {
    if (!Strategy.recorded(s)) return '未填写'
    const f = s.feedback,
      { closed, conflict } = Cadence.completion(f)
    if (conflict) return '100% · 有待办'
    if (closed) return '已完成'
    return f.percent == null ? '已记录' : f.percent === 0 ? '未完成' : '完成 ' + f.percent + '%'
  }
  const count = (d) => d.slots.filter(Strategy.recorded).length
  const jump = (date) => '#today/' + date
  function calendar(date) {
    const start = Strategy.shift(date, -((new Date(date + 'T12:00:00Z').getUTCDay() + 6) % 7))
    return `<section class="calendar-strip">
    <div class="calendar-head"><div><small>${date.slice(0, 4)} 年　·　${date === localDay() ? '今天' : date === Strategy.shift(localDay(), 1) ? '明天' : date < localDay() ? '学习回顾' : '计划日'}</small><h1>${dateText(date)}</h1></div>
    <div class="actions">${date !== localDay() ? '<a class="btn" href="#today">回到今天</a>' : ''}<input type="date" value="${date}" id="jump-date" min="1900-01-10" max="9999-12-20" aria-label="查看其他日期"><a href="#custom/time" class="btn plain">${ico('settings')}修改定制</a></div></div>
    <nav class="week-bar" ${get(date)?.period?.end > get(date)?.period?.start ? 'hidden' : ''} aria-label="按日期查看计划">
     <a class="week-move" href="${jump(Strategy.shift(date, -7))}" aria-label="上一周">‹</a>
     ${Array.from({ length: 7 }, (_, i) => {
       const d = Strategy.shift(start, i),
         plan = get(d)
       return `<a href="${jump(d)}" ${d === date ? 'aria-current="date"' : ''} aria-label="${esc(dateText(d))}${plan ? '，已有计划' : ''}" class="weekday ${d === localDay() ? 'now' : ''}"><small>${d === localDay() ? '今天' : '周' + '一二三四五六日'[i]}</small><b>${Number(d.slice(-2))}</b><i class="${plan ? 'has-plan' : ''}"></i></a>`
     }).join('')}
     <a class="week-move" href="${jump(Strategy.shift(date, 7))}" aria-label="下一周">›</a>
    </nav></section>`
  }
  function evidence(d) {
    const blocks = (arr, label) =>
      !arr?.length
        ? ''
        : `<h3>${label}</h3>${arr.map((s) => `<p class="timing-line"><time>${esc(s.start)}–${esc(s.end)}</time>${esc(s.label || '')}</p>`).join('')}`
    return `<details class="timing"><summary>时间依据与安排理由</summary><p class="note">${esc(d.explanation)}</p>
    ${blocks(d.available, '排程可用时段')}${blocks(d.blocked, '已占用或保留的时间')}
    ${d.adjust ? `<h3>本轮调整${d.adjustedOn ? ' · 写于 ' + d.adjustedOn : ''}</h3><p class="note">${esc(d.adjust)}</p>` : ''}
    <small>${esc(stamp(d.at))} 生成 ${d.metadata ? esc(d.metadata.model) + ' · 用量估计 ¥' + Number(d.metadata.cny || 0).toFixed(5) : ''}</small></details>`
  }
  function totals(d) {
    const total = {
      planned: 0,
      reported: 0,
      finished: 0,
      actual: null,
      timed: 0,
      coverage: 0,
      count: 0,
      weighted: null,
    }
    let credit = 0
    for (const s of d?.slots || []) {
      const n = length(s),
        f = s.feedback
      total.planned += n
      if (!Strategy.recorded(s)) continue
      total.reported++
      if (Cadence.completion(f).closed) total.finished++
      if (f.minutes != null) {
        total.timed++
        total.actual = (total.actual ?? 0) + f.minutes
      }
      if (f.percent != null) {
        total.count++
        total.coverage += n
        credit += n * f.percent
      }
    }
    if (total.coverage) total.weighted = Math.round(credit / total.coverage)
    return total
  }
  function figures(d) {
    const v = totals(d)
    const stats = [
      v.weighted != null ? [v.weighted + '%', '已填进度 · ' + v.count + ' 段'] : null,
      v.actual != null ? [v.actual + ' 分', '自报用时 · ' + v.timed + ' 段'] : null,
    ].filter(Boolean)
    return stats.length
      ? `<div class="study-counts">${stats.map(([value, name]) => `<div><b>${esc(value)}</b><small>${name}</small></div>`).join('')}</div>
     ${v.weighted != null ? '<small class="counts-note">按已填进度的各段计划时长加权，未填不计入。</small>' : ''}`
      : ''
  }
  function progress(d) {
    const v = totals(d)
    return `<div class="row"><b>时段记录</b><strong>${v.reported} / ${d.slots.length}</strong></div>
    <div class="meter"><b style="width:${(100 * v.reported) / Math.max(1, d.slots.length)}%"></b></div>
    <p class="sub">共安排 ${v.planned} 分钟，${v.finished} 个时段标为完成。</p>${figures(d)}`
  }
  function pastReview(past) {
    if (!past) return ''
    if (!past.slots.length)
      return `<a class="past-chip" href="${jump(past.date)}">${esc(dateText(past.date))} · 当天没有排入时段 ↗</a>`
    const open = past.slots.length < 5
    const rows = past.slots
      .map((s) => {
        const note = s.feedback?.remaining || s.feedback?.done
        return `<a class="past-item" href="${jump(past.date)}/${esc(s.id)}">
        <time>${esc(s.start)}</time><span><b>${esc(s.course)}</b>
        <small>${esc(trim(note || checkedSlot(s).exercise.title, 110))}</small></span>
        <span class="past-state">${Strategy.recorded(s) ? report(s) : '补记录'} ↗</span></a>`
      })
      .join('')
    return `<details class="past-review" ${open ? 'open' : ''}>
      <summary>${esc(dateText(past.date))}　已记录 ${count(past)} / ${past.slots.length} 段</summary>
      ${figures(past)}${rows}
      ${count(past) < past.slots.length ? '<small>可以回去补写。没有填的时段不会被算成没完成。</small>' : ''}
   </details>`
  }
  function questions(date) {
    const origin = Strategy.clarify(planner().days, date)
    if (!origin) return ''
    const items = origin.questions.map(
      (q, n) =>
        `<div><p>${n + 1}. ${esc(q)}</p><button type="button" class="btn plain" data-answer-plan="${n + 1}">回应这条</button></div>`,
    )
    return `<details class="pending-questions" ${origin.date === date ? 'open' : ''}>
    <summary>${origin.date === date ? '这份计划' : '上份计划'}想确认的 ${items.length} 个问题</summary>
    ${items.join('')}<small>只需回答影响这次安排的问题。在下方写回复，发送前可以修改。</small>
    </details>`
  }

  function reviewRemaining(f) {
    if (!Cadence.completion(f).conflict) return ''
    return `<div class="report-check"><small>进度已填 100%，还有未完成的记录。保留这条待办，下一次规划就会继续考虑它。</small>
    <div class="actions">${Cadence.finishNote(f) ? '<button type="button" class="btn" data-finish-note>已补完，移入完成记录</button>' : ''}
    <button type="button" class="btn plain" data-edit-note>修改待办</button></div></div>`
  }
  function suggestion(s) {
    const f = s.feedback
    if (!f) return ''
    const candidate = Cadence.suggest(f)
    const found = [
      candidate.percent != null ? '进度 ' + candidate.percent + '%' : '',
      candidate.minutes != null ? '用时 ' + candidate.minutes + ' 分钟' : '',
    ].filter(Boolean)
    if (!found.length) return reviewRemaining(f)
    return (
      reviewRemaining(f) +
      ('<button type="button" class="btn plain" data-progress-suggestion>' +
        ico('check') +
        '按原话填入' +
        esc(found.join('、')) +
        '</button>')
    )
  }
  function record(s) {
    const f = s.feedback || {}
    return `<div class="report-box"><div class="row"><b>实际进度</b><small class="save-status" role="status">${Strategy.recorded(s) ? '已保存' : '填写后自动保存'}</small></div>
    <div class="report-fields">
    <label>完成了什么<textarea data-feedback="done" rows="2" maxlength="12000" placeholder="写下已经做完或弄懂的部分">${esc(f.done)}</textarea></label>
    <label>还有什么没完成<textarea data-feedback="remaining" rows="2" maxlength="12000" placeholder="哪里卡住了？时间不够也可以直接说">${esc(f.remaining)}</textarea></label>
    </div><div class="report-suggestion">${suggestion(s)}</div><div class="report-numbers"><div class="quick-complete">
    ${[0, 50, 100].map((n, i) => `<button type="button" data-percent="${n}" aria-pressed="${n === f.percent}">${['没开始', '完成一半', '已完成'][i]}</button>`).join('')}</div>
    <label>进度 <input type="number" data-feedback="percent" min="0" max="100" step="any" inputmode="decimal" placeholder="—" value="${f.percent ?? ''}"> %</label>
    <label>用时 <input type="number" data-feedback="minutes" min="0" max="1440" step="any" inputmode="decimal" placeholder="—" value="${f.minutes ?? ''}"> 分</label>
    </div></div>`
  }
  // Store the original cloud response in the archive. Correct only independently checked expressions for display and handoff.
  const seenCalculations = new WeakMap()
  function checkedSlot(s) {
    const cached = seenCalculations.get(s)
    if (cached) return cached
    const catalogue = planner().catalogs.find((c) => c.id === s.catalog)
    const findings = PlanAudit.review(s, catalogue)
    const checked = { title: s.title, method: s.method, goal: s.goal, reason: s.reason }
    const exercise = { ...checked }
    const names = { goal: '目标', title: '任务', method: '步骤', reason: '依据' }
    for (const f of findings) {
      if (!Object.hasOwn(checked, f.field) || !f.text) continue
      checked[f.field] = checked[f.field].replace(f.text, () => f.substitution)
      const expression = f.text
        .split(/(?:\\(?:approx|simeq)|≈|≃|=|约等于|大约为|近似为|约为|约是|等于|约)/)[0]
        .trim()
      exercise[f.field] = exercise[f.field].replace(f.text, () => expression + ' 的值')
    }
    const note = !findings.length
      ? ''
      : `<details class="audit-card"><summary>已发现 ${findings.length} 处数值出入，展开核对计算</summary>
     <p>这里按本次材料能确认的条件重新计算。请先独立完成，再对照原式和单位。</p>
     ${findings.map((r) => `<div><b>${esc(names[r.field])} · ${esc(r.substitution)}</b><p>${esc(r.message)}</p><small>模型原文（有误）　${esc(r.text)}</small></div>`).join('')}</details>`
    const result = { checked, exercise, note }
    seenCalculations.set(s, result)
    return result
  }

  function lesson(d, s) {
    const task = checkedSlot(s).exercise
    const prior = Strategy.previous(planner(), d.date, s, data.spaces)
    const catalog = planner().catalogs.find((v) => v.id === s.catalog)
    const meta = [s.chapter, ...(s.related || [])].filter(Boolean).join('、')
    const question = [
      '这节课约 ' + length(s) + ' 分钟。' + (meta ? '围绕 ' + trim(meta, 500) + ' 讲授。' : ''),
      Strategy.lessonPrompt(s, task, 'study', prior),
    ].join('\n')
    return {
      auto: true,
      course: s.course,
      chapter: s.chapter,
      question,
      mode: 'study',
      prior: prior?.room,
      refs: s.refs,
      slotId: s.id,
      planDate: d.date,
      catalog,
    }
  }
  const roomFor = (s) =>
    data.spaces
      .filter((x) => x.slotId === s.id && !x.archived && x.mode !== 'experiment')
      .sort((a, b) => Date.parse(b.updated) - Date.parse(a.updated))[0]
  function slot(d, s) {
    const { exercise: shown, note } = checkedSlot(s)
    const isPinned = d.pins?.includes(s.id) || false
    const prior = Strategy.previous(planner(), d.date, s, data.spaces)
    const currentRoom = roomFor(s)
    const canPin =
      !currentRoom?.runs?.length &&
      (d.date > localDay() || (d.date === localDay() && minute(s.start) > current()))
    const rooms = data.spaces.filter((x) => x.slotId === s.id && !x.archived && x !== currentRoom)
    const archive = planner().catalogs.find((c) => c.id === s.catalog)
    const courseIndex = (archive || planner()).courses.findIndex((c) => c.name === s.course)
    const chapterIndex = (archive || planner()).courses[courseIndex]?.chapters.findIndex(
      (c) => c.title === s.chapter,
    )
    const older = archive && archive.id !== planner().current
    const link =
      courseIndex < 0
        ? ''
        : '#courses/' +
          courseIndex +
          (chapterIndex >= 0 ? '/' + chapterIndex : older ? '/' : '') +
          (older ? '/' + archive.id : '')
    return `<article class="day-slot ${active(s, d.date) ? 'is-current' : ''}" data-slot="${esc(s.id)}">
    <div class="time-pin"><i></i><time>${esc(s.start)}</time><span>${esc(s.end)}</span><small>${length(s)} 分钟</small></div>
    <div class="slot-card"><div class="slot-strip"><div>${link ? `<a class="slot-course" href="${link}">${esc(s.course)} ↗</a>` : chip(s.course)}${s.chapter ? '<small>' + esc([s.chapter, ...(s.related || [])].join(' · ')) + '</small>' : ''}${canPin ? `<button type="button" data-pin-slot class="pin-slot" aria-pressed="${isPinned}" title="固定后调整日程时会保留此段">${isPinned ? '已固定 ✓' : '固定时段'}</button>` : ''}</div><span class="slot-progress">${report(s)}</span></div>
     <h2>${Classroom.rich(shown.title)}</h2>
     ${prior ? `<a class="carried-from" href="${jump(prior.date)}"><strong>接续 ${esc(dateText(prior.date))} →</strong> ${esc(trim(prior.slot.feedback?.remaining || prior.slot.title, 155))}</a>` : ''}
     <p class="slot-method">${Classroom.rich(shown.method)}</p>
     <div class="slot-goal">${ico('check')}<span>${Classroom.rich(shown.goal)}</span></div>${note}
     <details class="rationale"><summary>为什么这样安排</summary><p>${Classroom.rich(shown.reason)}</p>
       <div class="actions">${s.refs.map((id) => `<button class="btn plain" type="button" data-plan-source="${esc(id)}">查看资料 ${esc(id)}</button>`).join('')}</div></details>
     <div class="actions slot-actions">${rooms.map((x) => `<a class="btn" href="#studio/${esc(x.id)}/${esc(x.active)}">继续${x.mode === 'experiment' ? '实验' : '研习'} · ${esc(trim(x.title, 18))}</a>`).join('')}<button type="button" data-plan-study="study" title="使用当前 DeepSeek 模型生成整节课，按 API 用量计费" class="btn primary">${ico('book')}${currentRoom ? '继续上课' : '开始上课'}</button>${d.date === localDay() ? `<button type="button" class="btn plain start-clock" data-clock="start" data-date="${d.date}" data-clock-id="${s.id}">开始计时</button>` : ''}</div>
     ${record(s)}
    </div></article>`
  }
  function learnings(analysis) {
    const a = analysis.stats
    const dataRows = (rows, key) =>
      rows
        .filter((r) => r.records > 0)
        .map(
          (r) =>
            `<div class="pattern-row"><span>${esc(r[key])}</span><small>${r.records} 次记录</small><b>${r.scored ? r.completion + '%' : '仅文字'}</b></div>`,
        )
        .join('')
    return `<div class="pattern-body"><p class="sub">${a.overall.records ? `过去 21 天共 ${a.overall.records} 条反馈${a.overall.scored ? '，近期加权完成度 ' + a.overall.completion + '%' : ''}。未填写的时段不计入。` : '还没有实际反馈。今天写下的进度，将在下一次排程时一并考虑。'}</p>
    ${a.overall.records ? `<details><summary>查看最近的学习节奏</summary><p>${esc(analysis.summary)}</p>${dataRows(a.byCourse, 'course')}${dataRows(a.byTime, 'period')}<p class="sub">统计近 21 天。每早 7 天，记录权重减半。样本少时，分时段和课程的估计会向整体水平靠近。没填进度的时段不按零分计算。</p></details>` : ''}
    ${analysis.unfinished.length ? `<details><summary>尚需关注的内容 · ${analysis.unfinished.length}</summary>${analysis.unfinished.map((t) => `<a class="follow-item" href="${jump(t.date)}"><small>${esc(t.date + ' · ' + t.course)}</small><b>${esc(t.title)}</b><span>${esc(t.remaining || '上次完成 ' + t.percent + '%')}</span></a>`).join('')}</details>` : ''}
   </div>`
  }
  function timetable(d) {
    if (!d.slots.length) return ''
    const rows = d.slots
      .map(
        (
          s,
        ) => `<div class="timetable-row"><button type="button" class="jump-slot" data-slot-jump="${esc(s.id)}"><time>${esc(s.start)}–${esc(s.end)}</time>
      <b>${esc(s.course)}</b><span>${esc(checkedSlot(s).exercise.title)}</span><small data-jump-record="${esc(s.id)}">${Strategy.recorded(s) ? report(s) : active(s, d.date) ? '进行中' : '查看时段'}　↘</small></button><button type="button" class="quick-lesson" data-open-lesson="${esc(s.id)}">${roomFor(s) ? '继续' : '上课'} →</button></div>`,
      )
      .join('')
    return `<section class="overview-table" aria-label="学习时间表"><div class="row"><h2>学习时间表</h2><span>${d.slots.length} 段　·　${d.slots.reduce((t, s) => t + length(s), 0)} 分钟</span></div>${rows}<small class="lesson-fee">打开新课时，由 DeepSeek 结合本节资料讲授，按 API 用量计费。继续已保存的课可直接阅读。</small></section>`
  }
  function summary(d, archive = false) {
    const has = d.slots.length > 0,
      canEdit = d.date >= localDay() && !archive
    const newer = canEdit ? Strategy.subsequentFeedback(planner().days, d) : []
    const issues = d.unscheduled.map((t) => t.title + '　' + t.issue)
    return `${archive ? '' : timetable(d)}<section class="day-overview ${has ? 'with-tasks' : ''}">
     ${newer.length ? `<div class="open-items new-feedback"><strong>排好这一天后，你又更新了 ${newer.length} 段学习记录</strong><p>当前安排保持原样。可以带上最新反馈，重新安排还没开始的时段。</p><button class="btn" type="button" data-edit-day>按最新进度调整</button></div>` : ''}
     ${!has || archive ? `<p class="day-summary">${esc(d.summary)}</p>` : ''}
     ${issues.length ? `<div class="open-items"><strong>未排入 · ${issues.length} 段</strong>${issues.map((t) => '<p>' + esc(t) + '</p>').join('')}</div>` : ''}
     ${!has ? `<p class="note">${esc(d.explanation)}</p>` : ''}
     <details class="daily-basis" ${!has || archive ? 'open' : ''}><summary>${has ? '查看安排依据' + (d.observations.length ? '和本次调整' : '') : '查看时间与资料'}${d.questions.length ? '　·　' + d.questions.length + ' 项待补充' : ''}</summary>
       ${has && !archive ? `<p class="day-summary">${esc(d.summary)}</p>` : ''}
       ${d.questions.length ? `<div class="open-items"><strong>还想了解</strong>${d.questions.map((t) => '<p>' + esc(t) + '</p>').join('')}${canEdit ? '<button class="btn" type="button" data-edit-day>补充说明</button>' : ''}</div>` : ''}
       ${d.observations.length ? `<h3>参考了哪些学习记录</h3>${d.observations.map((t) => '<p>' + esc(t) + '</p>').join('')}` : ''}
       ${evidence(d)}
       ${d.warnings.length ? `<details><summary>核对提示 · ${d.warnings.length}</summary>${d.warnings.map((t) => '<p class="sub">' + esc(t) + '</p>').join('')}</details>` : ''}
     </details>
   </section>`
  }

  function previewDay(d) {
    return `<div class="archive-preview">${summary(d, true)}${d.slots
      .map(
        (
          s,
        ) => `<div class="line"><small>${esc(s.start + ' – ' + s.end + '　' + s.course)}</small><h3>${esc(checkedSlot(s).exercise.title)}</h3><p class="sub">${esc(checkedSlot(s).exercise.method)}</p><p>${esc(checkedSlot(s).exercise.goal)}</p>${checkedSlot(s).note}
   ${Strategy.recorded(s) ? `<p class="note">${report(s)}　${s.feedback.minutes != null ? Number(s.feedback.minutes) + ' 分钟' : ''}\n${esc(s.feedback.done)}\n${esc(s.feedback.remaining)}</p>` : ''}</div>`,
      )
      .join('')}</div>`
  }
  function previousVersions(d) {
    const hist = planner()
      .history.filter((x) => x.date === d.date)
      .reverse()
    return hist.length
      ? `<details><summary>这一天的其他版本 · ${hist.length}</summary>${hist.map((x) => `<button type="button" class="btn plain" data-archive="${esc(x.id)}">${esc(stamp(x.at))} · ${x.slots.length} 个时段</button>`).join('')}</details>`
      : ''
  }
  function assemble(date, previous) {
    const p = planner()
    return `<section class="plan-compose card">
    <h2>${previous ? '根据上次进度继续安排' : date === localDay() ? '安排今天' : '安排这一天'}</h2>
    ${pastReview(previous)}
    <div class="compact-profile"><div><small>我的作息</small><p>${esc(trim(p.profile.schedule) || '参照所选时段与课表')} ${p.profile.calendar.selection.length ? ' · ' + p.profile.calendar.selection.length + ' 份附件' : ''}</p></div>
    <div><small>我的课程</small><p>${esc(trim(p.profile.courses) || '参照课程资料')} ${p.profile.materials.selection.length ? ' · ' + p.profile.materials.selection.length + ' 份附件' : ''}</p></div></div>
    ${adjustForm(date, false)}</section>`
  }

  function programOverview(d) {
    if (!d?.period || d.period.start === d.period.end) return ''
    const seq = planner().days.filter((v) => v.date >= d.period.start && v.date <= d.period.end)
    const todayIndex = seq.indexOf(d),
      all = seq.flatMap((v) => v.slots)
    const courses = [...new Set(all.map((s) => s.course))]
    const duration = all.reduce((n, s) => n + length(s), 0)
    const tag =
      duration % 60
        ? Math.floor(duration / 60) + ' 小时 ' + (duration % 60) + ' 分钟'
        : duration / 60 + ' 小时'
    const scale = Math.max(1, ...seq.map((v) => v.slots.reduce((n, t) => n + length(t), 0)))
    return `<section class="program-road" aria-label="整个学习周期">
    <div class="road-head"><div><small>第 ${todayIndex + 1} / ${seq.length} 天</small>
      <strong>${d.period.start.slice(5).replace('-', '/')} — ${d.period.end.slice(5).replace('-', '/')}</strong></div>
      <span>${courses.length} 门课程 · ${all.length} 节 · ${tag}</span></div>
    <nav class="road-days" aria-label="逐日课程分布">${seq
      .map((v, i) => {
        const totals = courses.map((c) =>
          v.slots.filter((t) => t.course === c).reduce((n, s) => n + length(s), 0),
        )
        const mins = totals.reduce((a, b) => a + b, 0)
        return `<a href="${jump(v.date)}" class="road-day" ${d === v ? 'aria-current="date"' : ''} title="${esc(v.summary)}"><span>${v.date === localDay() ? '今天' : v.date.slice(5).replace('-', '/')}</span>
        <div class="road-bars">${totals.map((m, j) => (m ? `<i class="unit-${j % 6}" style="width:${(100 * m) / scale}%"></i>` : '')).join('')}</div>
        <small>${mins ? mins + ' 分钟' : '未排课'}</small></a>`
      })
      .join('')}</nav>
    <div class="road-legend">${courses.map((c, i) => `<span><i class="unit-${i % 6}"></i>${esc(c)}</span>`).join('')}</div>
    <details class="road-outline"><summary>查看全部课时</summary>
    ${all.length && globalThis.CalendarFile?.writeMany ? '<button class="btn" type="button" data-period-ics>整期课表导出到日历</button>' : ''}
    ${seq
      .map(
        (
          v,
        ) => `<div class="road-lesson"><a href="${jump(v.date)}"><b>${esc(dateText(v.date))}</b><span>${esc(v.summary)}</span></a>
     ${v.slots.map((t) => `<a href="${jump(v.date)}/${esc(t.id)}"><time>${t.start}–${t.end}</time><span>${esc(t.course)} · ${esc(checkedSlot(t).exercise.title)}</span></a>`).join('')}</div>`,
      )
      .join('')}
    </details></section>`
  }
  function adjustForm(date, redo) {
    const p = planner()
    return `<form id="adjust-plan">${questions(date)}<label>${redo ? '想调整哪里？' : '这一天有什么变化？'}<textarea id="adjust" rows="3" maxlength="4000" placeholder="可以补充临时安排、想优先解决的难点，或希望怎样调整节奏。">${esc(p.adjustments[date] || '')}</textarea></label>
   <div class="relative-date" hidden></div>
   ${redo ? '<p class="sub">已开过课、已固定、已经开始或写过记录的时段会保留。其余时段按新要求重排，原版本仍可查看。</p>' : ''}
   ${redo && get(date)?.period?.end > date ? `<label class="tick"><input type="checkbox" name="remaining-course">同步调整后续课程，直到 ${esc(get(date).period.end.slice(5).replace('-', '/'))}</label>` : ''}
   ${Welcome.cloudOptions(p.profile)}
   <button type="submit" class="btn primary plan-cta">${redo ? '按新要求重排' : '生成这一天的安排'}　→</button></form>`
  }
  function today(input) {
    const p = planner(),
      date = Strategy.dayOK(input) && input > '1900-01-09' && input < '9999-12-21' ? input : localDay()
    const d = get(date),
      previous = [...p.days].filter((d) => d.date < date).sort((a, b) => b.date.localeCompare(a.date))[0]
    const ahead = date < localDay() ? localDay() : Strategy.shift(date, 1)
    const next = get(ahead)
    const label = next
      ? '查看下一份计划'
      : date === localDay()
        ? '复盘并规划明天'
        : date < localDay()
          ? '回到今天'
          : '规划下一天'
    const nextButton = `<a class="btn primary next-day" href="${jump(ahead)}">${label}　→</a>`
    const adapt =
      d && d.period?.end >= ahead
        ? `<button type="button" class="btn adapt-plan" data-adapt>按学习进度调整后续 ${Program.span(ahead, d.period.end)} 天</button>`
        : ''
    const ready =
      (p.profile.schedule.trim() || p.profile.calendar.selection.length || p.profile.windows.length) &&
      (p.profile.courses.trim() || p.profile.materials.selection.length)
    const empty = `<section class="card day-empty"><div class="iconBox">${ico('calendar')}</div><h2>${date < localDay() ? '这一天没有计划' : '先告诉我你的时间和目标'}</h2><p class="sub">${date < localDay() ? '此日期没有保存的学习安排。' : '直接描述作息和课程，或上传课表与教材。'}</p>${date < localDay() ? nextButton : '<a class="btn primary" href="#custom/time">开始私人定制　→</a>'}</section>`
    return `<div id="day-plan" data-date="${date}">${calendar(date)}${programOverview(d)}<div id="plan-live"></div><p class="danger" role="alert" id="plan-error"></p>
    ${
      !d && (!ready || date < localDay())
        ? empty
        : `<div class="day-layout">
     <div class="day-primary">${d ? `${summary(d)}<div class="timeline">${d.slots.map((s) => slot(d, s)).join('') || '<p class="empty">没有排入学习时段。可以补充时间说明，或接着安排下一天。</p>'}</div><div class="end-day">${date >= localDay() ? '<button class="btn plain" type="button" data-edit-day>调整这一天</button>' : ''}${nextButton}</div>` : assemble(date, previous)}</div>
     <div class="day-rail">
      ${
        d
          ? `<section class="card daily-total"><div id="day-progress">${progress(d)}</div>${nextButton}${adapt}
       ${date >= localDay() ? `<details class="rearrange" ${p.adjustments[date] ? 'open' : ''}><summary>调整这一天</summary>${adjustForm(date, true)}</details>` : ''}${previousVersions(d)}</section>`
          : ''
      }
      <section class="card"><h2>${d ? '带入下一天' : '本次复盘'}</h2><div id="habit-info">${learnings(Cadence.analyze(p.days, d ? ahead : date))}</div></section>
      ${d ? `<div class="actions"><a class="btn plain" href="#courses">${ico('book')}我的课程</a><a class="btn plain" href="#journal">${ico('bars')}查看记录</a>${d.slots.length && globalThis.CalendarFile ? '<button class="btn plain" type="button" data-ics>导出当天日历</button>' : ''}</div>` : ''}
     </div></div>`
    }</div>`
  }
  function journal() {
    const p = planner()
    const total = [...p.days, ...p.history].reduce((s, x) => s + Number(x.metadata?.cny || 0), 0)
    return (
      title('学习记录', '每天的安排、实际进度、研习和作答都保存在本机。', button('存储与备份', 'settings')) +
      `<div class="journal-grid"><div class="stack">
    <section class="card"><div class="row"><h2>每日计划</h2><a class="btn plain" href="#today">回到今天 →</a></div>
    ${
      [...p.days]
        .sort((a, b) => b.date.localeCompare(a.date))
        .map(
          (d) =>
            `<a class="journal-day" href="${jump(d.date)}"><time>${esc(dateText(d.date, true))}</time><span>${esc(trim(d.summary, 110))}</span><b>已记录 ${count(d)} / ${d.slots.length}</b></a>`,
        )
        .join('') || '<p class="empty">还没有计划记录。</p>'
    }
    ${total ? '<small>已保存计划的 API 估算合计 ¥' + total.toFixed(5) + '，实际费用以服务商账单为准。</small>' : ''}</section>
    <div id="journal-log"></div></div>
    <div class="stack"><section class="card"><h2>近期学习节奏</h2>${learnings(Cadence.analyze(p.days, Strategy.shift(localDay(), 1)))}</section>${Personal.activity()}</div></div>`
    )
  }
  function mount(start, learn, fail) {
    const root = $('#day-plan')
    if (!root) return
    const date = root.dataset.date,
      d = get(date),
      f = $('#adjust-plan')
    $('#jump-date').onchange = (e) => {
      if (Strategy.dayOK(e.target.value)) navigate('today/' + e.target.value)
    }
    if (f) {
      Welcome.bindOptions(f, planner().profile)
      const adjustment = $('#adjust')
      const updateOrigin = () =>
        Welcome.relativeDate(
          $('.relative-date', f),
          adjustment.value,
          planner().adjustmentDates?.[date],
          () => {
            ;(planner().adjustmentDates ??= {})[date] = localDay()
            updateOrigin()
            save()
          },
        )
      updateOrigin()
      adjustment.oninput = () => {
        Strategy.setAdjustment(planner(), date, adjustment.value, localDay())
        updateOrigin()
        save()
      }
      f.onsubmit = (e) => {
        e.preventDefault()
        if (f.elements['remaining-course']?.checked && d?.period)
          start(date, { period: { start: date, end: d.period.end }, parent: d.period })
        else start(date, { parent: d?.period })
      }
    }
    if (f)
      f.addEventListener('click', (e) => {
        const link = e.target.closest('[data-answer-plan]')
        if (!link) return
        const box = $('#adjust'),
          label = '回应第' + link.dataset.answerPlan + '问　'
        let start = box.value.indexOf(label)
        if (start < 0) {
          const append = (box.value ? '\n' : '') + label
          if (box.value.length + append.length >= box.maxLength)
            return fail('补充说明已达长度上限，请精简后再回答。')
          box.value += append
          box.dispatchEvent(new Event('input', { bubbles: true }))
          start = box.value.length - label.length
        }
        const end = box.value.indexOf('\n', start)
        box.focus()
        box.setSelectionRange(start + label.length, end < 0 ? box.value.length : end)
        box.scrollIntoView({ block: 'center' })
      })
    if (!d) return
    const read = (node) => d.slots.find((s) => s.id === node.dataset.slot)
    const shown = $('.road-day[aria-current]', root)
    if (shown) shown.parentNode.scrollLeft = Math.max(0, shown.offsetLeft - shown.parentNode.offsetLeft - 70)
    const target = route()[2]
    if (target)
      requestAnimationFrame(() => {
        const row = [...root.querySelectorAll('[data-slot]')].find((r) => r.dataset.slot === target)
        if (!row?.isConnected) return
        row.scrollIntoView({ block: 'start' })
        row.classList.add('just-located')
        setTimeout(() => row.classList.remove('just-located'), 1100)
      })
    function feedback(el, also = {}) {
      const row = el.closest('[data-slot]'),
        s = read(row),
        k = el.dataset.feedback
      const n = k === 'minutes' || k === 'percent'
      if (n && !el.validity.valid) {
        $('.save-status', row).textContent = '请检查范围'
        return
      }
      const v = n ? (el.value === '' ? null : +el.value) : el.value
      const t = $('.save-status', row)
      s.feedback = {
        done: '',
        remaining: '',
        minutes: null,
        percent: null,
        ...s.feedback,
        ...also,
        [k]: v,
        at: new Date().toISOString(),
      }
      if (!Strategy.recorded(s)) delete s.feedback
      t.textContent = '正在保存…'
      $('.report-suggestion', row).innerHTML = suggestion(s)
      $('.slot-progress', row).textContent = report(s)
      const indicator = $('[data-jump-record="' + s.id + '"]', root)
      if (indicator)
        indicator.textContent =
          (Strategy.recorded(s) ? report(s) : active(s, d.date) ? '进行中' : '查看时段') + '　↘'
      row
        .querySelectorAll('[data-percent]')
        .forEach((b) => b.setAttribute('aria-pressed', String(+b.dataset.percent === s.feedback?.percent)))
      $('#day-progress').innerHTML = progress(d)
      save().then((ok) => {
        if (ok && row.isConnected) t.textContent = Strategy.recorded(s) ? '已自动保存' : '记录已清空'
      })
    }
    root.addEventListener('input', (e) => {
      if (e.target.dataset.feedback) feedback(e.target)
    })
    root.addEventListener('change', (e) => {
      if (e.target.dataset.feedback)
        $('#habit-info').innerHTML = learnings(
          Cadence.analyze(planner().days, date < localDay() ? localDay() : Strategy.shift(date, 1)),
        )
    })
    root.addEventListener('click', async (e) => {
      const control = e.target.closest('button')
      if (!control) return
      if (control.hasAttribute('data-adapt')) {
        const next = date < localDay() ? localDay() : Strategy.shift(date, 1)
        if (d.period?.end >= next)
          await start(next, { period: { start: next, end: d.period.end }, parent: d.period })
        return
      }
      if (control.hasAttribute('data-ics') || control.hasAttribute('data-period-ics')) {
        try {
          const period = control.hasAttribute('data-period-ics') && d.period
          const days = period
            ? planner().days.filter((v) => v.date >= period.start && v.date <= period.end)
            : [d]
          const text = CalendarFile.writeMany(
            days.map(({ date, at, slots }) => ({
              date,
              at,
              slots: slots.map((s) => ({ ...s, ...checkedSlot(s).exercise })),
            })),
          )
          const label = period ? period.start + '至' + period.end : d.date
          download(new Blob([text], { type: 'text/calendar;charset=utf-8' }), '理工研习室-' + label + '.ics')
          toast('已导出学习安排，不含完成记录。')
        } catch (error) {
          fail(error.message)
        }
        return
      }
      if (control.dataset.openLesson) {
        control.disabled = true
        try {
          await Planner.learnSlot(d.date, control.dataset.openLesson)
        } finally {
          control.disabled = false
        }
        return
      }
      if (control.dataset.slotJump) {
        const item = root.querySelector('[data-slot="' + control.dataset.slotJump + '"]')
        item?.scrollIntoView({ block: 'start' })
        if (item) {
          item.classList.add('just-located')
          setTimeout(() => item.classList.remove('just-located'), 1100)
        }
        return
      }
      if (control.hasAttribute('data-edit-day') && $('#adjust')) {
        $('.rearrange').open = true
        $('#adjust').focus()
        $('#adjust').scrollIntoView({ block: 'center' })
        return
      }
      if (control.dataset.archive) {
        const old = planner().history.find((x) => x.id === control.dataset.archive)
        if (old) modal('计划历史 · ' + old.date, previewDay(old))
        return
      }
      const row = control.closest('[data-slot]')
      if (!row) return
      const s = read(row),
        course = planner().catalogs.find((x) => x.id === s.catalog)
      if (control.hasAttribute('data-pin-slot')) {
        const before = d.pins || [],
          on = !before.includes(s.id)
        d.pins = on ? [...before, s.id] : before.filter((id) => id !== s.id)
        if (!d.pins.length) delete d.pins
        control.setAttribute('aria-pressed', String(on))
        control.textContent = on ? '已固定 ✓' : '固定时段'
        if (await save())
          toast(
            on
              ? '重排时会保留这一段。'
              : Strategy.recorded(s)
                ? '已取消固定。写过反馈的时段仍会保留。'
                : '已取消固定。',
          )
        return
      }
      if (control.hasAttribute('data-edit-note')) {
        $('[data-feedback="remaining"]', row).focus()
        return
      }
      if (control.hasAttribute('data-finish-note')) {
        const merged = Cadence.finishNote(s.feedback)
        if (!merged) return
        const done = $('[data-feedback="done"]', row),
          remaining = $('[data-feedback="remaining"]', row)
        done.value = merged
        remaining.value = ''
        feedback(done, { remaining: '' })
        done.dispatchEvent(new Event('change', { bubbles: true }))
        done.focus()
        done.scrollTop = done.scrollHeight
        return
      }
      if (control.hasAttribute('data-progress-suggestion')) {
        const guessed = Cadence.suggest(s.feedback)
        for (const k of ['percent', 'minutes'])
          if (guessed[k] != null) {
            const input = $('[data-feedback="' + k + '"]', row)
            input.value = String(guessed[k])
            feedback(input)
            input.dispatchEvent(new Event('change', { bubbles: true }))
          }
        return
      }
      if (control.dataset.percent != null) {
        const el = $('[data-feedback="percent"]', row)
        el.value = el.value === control.dataset.percent ? '' : control.dataset.percent
        feedback(el)
        el.dispatchEvent(new Event('change', { bubbles: true }))
        return
      }
      if (control.dataset.planSource) Sources.reference(course, control.dataset.planSource)
      if (control.dataset.planStudy) {
        control.disabled = true
        try {
          await Planner.learnSlot(d.date, s.id)
        } catch (e) {
          fail(e.message)
        } finally {
          control.disabled = false
        }
      }
    })
  }
  function tick() {
    const root = $('#day-plan')
    if (!root || document.hidden) return
    const d = get(root.dataset.date)
    if (!d) return
    const rows = new Map(d.slots.map((s) => [s.id, s]))
    for (const row of root.querySelectorAll('[data-slot]')) {
      const s = rows.get(row.dataset.slot)
      if (!s) continue
      const now = active(s, d.date)
      row.classList.toggle('is-current', now)
      const indicator = root.querySelector('[data-jump-record="' + s.id + '"]')
      if (indicator && !Strategy.recorded(s)) indicator.textContent = (now ? '进行中' : '查看时段') + '　↘'
    }
  }
  return { today, journal, mount, get, lesson, dateText, previewDay, tick }
})()
