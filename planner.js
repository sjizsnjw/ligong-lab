// Gateway controller. Preparing the preview reads local files and never calls DeepSeek.
const Planner = (() => {
  let running = null,
    preparing = false,
    refreshTimer
  function fail(message) {
    const box = $('#plan-error')
    if (!box) return message && toast(message)
    box.textContent = message
    if (message) box.scrollIntoView({ block: 'nearest' })
  }
  const line = (name, t, open = false) =>
    t
      ? `<details ${open ? 'open' : ''}><summary>${esc(name)}</summary><div class="note">${esc(t)}</div></details>`
      : ''
  const selectedDate = () => $('#day-plan')?.dataset.date || $('#target-date')?.value || localDay()
  function preview(job, quote) {
    const { payload: q, sources, limits, capacity } = job
    const next = Strategy.shift(q.date, 1)
    const existing = DayView.get(next)
    const tomorrow = q.date === q.today ? '明天' : next
    const datePicker = $('#target-date')
    const enough = !quote || quote.available >= quote.quote.cnyUpper
    let index = 0
    const display = (x) => x.map((t) => t.start + '–' + t.end).join('、')
    const model = ModelClient.options.find(([m]) => m === q.model)[1]
    modal(
      '确认本次规划',
      `<section class="send-preview plan-preview">
   <h3>${esc(DayView.dateText(q.date, true))}　·　${esc(model)}</h3>
   <p>${job.reuse ? '本次沿用已整理的课程。发送目录摘要、个人安排和所列记录，不重发课程原件。' : '三步定制和下面列出的记录会一起交给 DeepSeek。原文件保存在浏览器，只发选中的内容。'}</p>
   ${capacity.reason ? `<div class="plan-no-window"><strong>${esc(capacity.reason)}</strong><p>继续生成可能只整理课程和资料，仍会产生 API 费用。可以先修改时间，或换一天核对。</p>${next <= '9999-12-20' ? `<button type="button" id="try-next-date" class="btn">${existing ? '查看' + tomorrow + '的已有计划' : datePicker ? '改为预览' + tomorrow : '看看' + tomorrow} →</button>` : ''}</div>` : ''}
   ${
     quote
       ? `<div class="result"><b>单次预留 ¥${quote.quote.cnyUpper.toFixed(5)}</b>　可用 ¥${quote.available.toFixed(5)}
    <p class="sub">按最大发送量与 ${q.maxTokens} 个输出 tokens 保守估算。实际账单以服务商为准。只调用一次，出错不会自动重试。</p></div>`
       : '<div class="result">资料已在本机整理。设置自己的 DeepSeek API 密钥后可查看本次预估费用。</div>'
   }
   ${!enough ? '<p class="danger">剩余预算不足，请缩小资料范围、降低输出上限或更换会话。</p>' : ''}
   ${job.warnings.map((w) => `<p class="src-warning">${esc(w)}</p>`).join('')}
   ${job.redacted ? '<p class="src-warning">已遮住文本中的疑似凭据。发送前请核对原图与节选。</p>' : ''}
   ${q.images.length ? '<p class="src-warning">附图不会自动遮挡个人信息，请检查后再发送。</p>' : ''}
   <div class="review-times"><b>本机初步识别</b>　最早从 ${esc(q.after)} 安排
     ${limits.available.length ? '<p>可以学习　' + esc(display(limits.available)) + '</p>' : ''}
     ${limits.blocked.length ? '<p>不排学习　' + esc(display(limits.blocked)) + '</p>' : ''}
     ${limits.timetable?.blocked.length ? '<p>其中课表附件占用　' + esc(display(limits.timetable.blocked)) + '</p>' : ''}
     ${limits.maxDaily != null ? '<p>每天最多 ' + limits.maxDaily + ' 分钟</p>' : ''}
     ${limits.maxSession != null ? '<p>每段最多 ' + limits.maxSession + ' 分钟</p>' : ''}
     ${limits.minBreak != null ? '<p>两段之间至少休息 ' + limits.minBreak + ' 分钟</p>' : ''}
     ${job.fixed?.length ? '<p>这次重排保留　' + esc(display(job.fixed)) + '</p>' : ''}
     <small>这里只列出已识别的明确时间。云端还会分析你的描述和下方选段。</small>
   </div>
   ${capacity.available.length && display(capacity.available) !== display(limits.available) ? '<p class="sub">扣除已过时间、已保留的安排和相关休息后，可用 ' + esc(display(capacity.available)) + '。</p>' : ''}
   ${limits.warnings.map((w) => `<p class="src-warning">${esc(w)}</p>`).join('')}
   ${line('作息与时间', q.schedule, true)}${line('课程与目标', q.courses, true)}${line('个人偏好', q.preferences, true)}${line('本轮调整 · 写于 ' + job.adjustedOn, q.adjust, true)}
   ${line('复盘、时间约束与材料目录 · ' + q.evidence.length + ' 字', q.evidence)}
   ${sources.length ? `<h3>资料 · ${sources.length} 个片段，${q.images.length} 张图</h3>` : ''}
   ${sources.map((s) => `<details ${s.image ? 'open' : ''}><summary>${esc(s.id + ' · ' + s.label)} ${s.image ? '附图' : s.text.length + ' 字'}</summary>${s.image ? `<img src="${q.images[index++]}" alt="${esc(s.label)}">` : `<pre class="source-text">${esc(s.text)}</pre>`}</details>`).join('')}
   <div class="actions confirm-plan-actions"><button class="btn primary" type="button" id="confirm-plan">${!quote ? '设置 DeepSeek 并查看费用' : !enough ? '管理会话预算' : '确认付费并生成一次'}</button>${button('返回修改', 'close')}</div></section>`,
    )
    const later = $('#try-next-date')
    if (later)
      later.onclick = async () => {
        close()
        if (existing || !datePicker || !datePicker.isConnected) return navigate('today/' + next)
        datePicker.value = next
        datePicker.dispatchEvent(new Event('input', { bubbles: true }))
        await start(next, false)
      }
    $('#confirm-plan').onclick = async (e) => {
      e.currentTarget.disabled = true
      close()
      if (!quote || !enough) {
        try {
          await Studio.connect(() => start(q.date, !!job.reuse))
        } catch (err) {
          fail(err.message)
        }
        return
      }
      await generate(job, quote.ticket)
    }
  }
  async function start(date, reuse = $('#reuse-catalog')?.checked) {
    if (locked) return fail('当前页面已停止写入，请先导出副本并刷新。')
    if (running || preparing || Studio.busy()) return fail('还有一次生成或资料处理正在进行，请稍后再试。')
    if (!Strategy.dayOK(date) || date < localDay()) return fail('日期已过，请切回今天。')
    const source = data.planner,
      profile = structuredClone(source.profile)
    const existing = Strategy.reusable(source),
      catalogue = reuse ? existing : null
    const current = location.hash
    const button = $('#step-next') || $('.plan-cta')
    if (!button) return
    const label = button.textContent
    preparing = true
    button.disabled = true
    button.textContent = '整理资料中…'
    fail('')
    try {
      const calendar = await Sources.schedule(profile, date)
      const materials = catalogue
        ? {}
        : await Sources.collect(profile.materials, '目录 章节 公式 内容提要 学习目标 ' + profile.courses, {
            purpose: 'course',
          })
      const pick = Strategy.bundle(calendar, materials)
      const job = Strategy.request({
        profile,
        date,
        clockSlot: StudyClock.slot(date),
        calendarBusy: calendar.busy,
        today: localDay(),
        days: source.days,
        priorCourses: existing?.courses || [],
        reuse: catalogue,
        studyHistory: profile.includeLearning ? Strategy.learning(data.spaces, date) : [],
        model: data.model,
        adjust: source.adjustments[date] || '',
        adjustedOn: source.adjustmentDates?.[date] || localDay(),
        ...pick,
      })
      job.warnings = pick.warnings
      job.path = current
      job.book = source
      let quote
      if ((await ModelClient.session()).connected) quote = await ModelClient.quote(job.payload)
      if (button.isConnected && location.hash === current && selectedDate() === date) preview(job, quote)
    } catch (e) {
      fail(e.message)
    } finally {
      preparing = false
      button.disabled = false
      button.textContent = label
    }
  }
  function showLive() {
    if (!running) return
    const panel = $('#plan-live')
    if (!panel) return
    panel.innerHTML = `<section class="card generation" tabindex="-1"><div class="row"><div><h2>正在安排 ${esc(running.payload.date)}</h2><p id="plan-progress" class="sub" role="status">${esc(running.message)}</p></div>
      <button class="btn" id="plan-stop" type="button">停止</button></div><div class="meter"><b></b></div></section>`
    $('#plan-stop').onclick = () => running?.controller.abort()
    for (const f of document.querySelectorAll('#adjust-plan, #custom-form')) f.inert = true
  }
  function status() {
    if (!running) return
    const v = $('#plan-progress')
    if (v) v.textContent = running.message
  }
  // Switch only the page which started the request. Students can continue
  // entering progress on a different day while a plan is being generated.
  function showResult(date, origin, path) {
    const panel = $('#plan-live')
    if (!panel) return
    const sameDate = $('#day-plan')?.dataset.date === date
    const here = origin === panel && location.hash === path && !$('#dialog')?.open
    if (!sameDate) {
      if (here) return navigate('today/' + date)
      panel.innerHTML = `<a class="btn" href="#today/${esc(date)}">查看刚生成的 ${esc(date)} 计划 →</a>`
      return
    }
    // Server validation has completed. Replace the active day before the
    // next async storage operation so new edits do not hit its history copy.
    const el = document.activeElement
    const field = el?.dataset.feedback
    const id = field && el.closest('[data-slot]')?.dataset.slot
    if (!id) return here ? navigate('today/' + date) : render()
    const selected =
      el.tagName === 'TEXTAREA' ? [el.selectionStart, el.selectionEnd, el.selectionDirection] : null
    const top = el.getBoundingClientRect().top,
      inside = el.scrollTop
    render()
    const target = [...document.querySelectorAll('[data-slot]')].find((r) => r.dataset.slot === id)
    const input =
      target && [...target.querySelectorAll('[data-feedback]')].find((t) => t.dataset.feedback === field)
    if (!input) return
    input.focus({ preventScroll: true })
    if (selected) input.setSelectionRange(...selected)
    input.scrollTop = inside
    window.scrollBy(0, input.getBoundingClientRect().top - top)
  }

  async function generate(job, ticket) {
    if (running || locked || job.book !== data.planner) return fail('学习空间发生了变化，请重新预览。')
    const { date, today } = job.payload
    if (today !== localDay()) return fail('本地日期已改变。请按最新日期重新预览。')
    const controller = new AbortController()
    running = { ...job, controller, message: 'DeepSeek 正在读取作息、课程和记录。请保持此标签页打开。' }
    showLive()
    const origin = $('#plan-live')
    origin?.scrollIntoView({ block: 'center' })
    let success = false
    try {
      const ev = await ModelClient.generate(job.payload, ticket, controller.signal, (part) => {
        if (part.type === 'progress' && running) {
          running.message = '已收到 ' + part.chars + ' 个字符，计划完成后将检查时间冲突和资料出处。'
          status()
        }
      })
      if (job.book !== data.planner || locked)
        throw Error('当前学习空间在生成期间发生变化。计划未写入，请先导出本页副本。')
      const after = localDay() === today ? Strategy.earliest(date, today) : job.payload.after
      const update = Strategy.resolve(
        data.planner,
        job,
        ev,
        after > job.payload.after ? after : job.payload.after,
      )
      const candidate = {
        ...data.planner,
        history: [...data.planner.history],
        catalogs: [...data.planner.catalogs],
        adjustments: { ...data.planner.adjustments },
        adjustmentDates: { ...data.planner.adjustmentDates },
      }
      Strategy.commit(candidate, update)
      PlanStore.validate(candidate)
      Object.assign(data.planner, candidate)
      if (data.planner.targetDate === date) delete data.planner.targetDate
      running = null
      success = true
      const pending = save()
      showResult(date, origin, job.path)
      const stored = await pending
      if (stored) toast('已保存 ' + date + ' 的计划和资料出处。')
    } catch (e) {
      const message = controller.signal.aborted
        ? '已停止。保留原计划和输入。中断前用量可能已计费。'
        : e.message
      if (!success && $('#plan-live')) $('#plan-live').replaceChildren()
      if (origin === $('#plan-live') && location.hash === job.path) fail(message)
      else toast(message)
    } finally {
      if (running?.controller === controller) running = null
      if (!running) for (const f of document.querySelectorAll('#adjust-plan, #custom-form')) f.inert = false
    }
  }
  function attachLinks(s, catalog, refs) {
    const docs = new Map()
    for (const id of refs) {
      const item = catalog.sources.find((s) => s.role !== 'schedule' && s.id === id)
      if (!item) continue
      const doc = data.docs.find((d) => d.id === item.sourceId)
      if (!doc) continue
      if (!docs.has(doc.id)) docs.set(doc.id, { id: doc.id, pages: new Set(), images: new Set() })
      const set = docs.get(doc.id)
      set.pages.add(item.page)
      if (item.image) set.images.add(item.page)
    }
    for (const v of docs.values())
      s.selection.push({ id: v.id, range: [...v.pages].join(','), pictures: [...v.images].join(',') })
    return docs.size
  }
  async function learn({
    course = '',
    chapter = '',
    question = '',
    refs = [],
    mode = 'study',
    prior,
    slotId,
    planDate,
    catalog = data.planner,
  }) {
    const property = mode === 'experiment' ? 'labComposer' : 'composer',
      prev = data[property]
    if (Studio.busy(prev)) throw Error('这次研习还在生成，请稍后再切换。')
    const s = {
      ...Studio.empty(),
      course,
      chapter,
      mode,
      question: Outbound.redact(question).slice(0, 2400),
      profile: [course, chapter].filter(Boolean).join(' · ').slice(0, 500),
    }
    if (prior && data.spaces.some((v) => !v.archived && v.id === prior)) s.prior = prior
    if (slotId) s.slotId = slotId
    if (planDate) s.planDate = planDate
    const entry = catalog.courses.find((c) => c.name === course)
    let chosen = refs
    if (!chosen.length && chapter) chosen = entry?.chapters.find((c) => c.title === chapter)?.refs || []
    const n = attachLinks(s, catalog, chosen)
    const pref = (catalog.profile || data.planner.profile).preferences.trim()
    // Never append the timetable, daily feedback from other tasks or unrelated courses here.
    if (pref)
      s.profile = Outbound.redact(s.profile + '\n' + pref)
        .trim()
        .slice(0, 500)
    data[property] = StudyBook.mergeDrafts(s, prev)
    await save()
    navigate(mode === 'experiment' ? 'sim' : 'study')
    if (chosen.length && !n) toast('原附件已不在知识库。请核对材料后再发送。')
    else if (question.length > 2400) toast('问题较长，已带入前 2400 字，可在发送前修改。')
  }
  async function restoreDraft(s) {
    const drafts = s.drafts || []
    if (!drafts.length) return
    modal(
      '找回之前的输入',
      `<div class="draft-picks">${drafts.map((d, i) => `<button type="button" class="course line" data-draft="${i}"><b>${esc((d.question || d.course || d.profile || '仅有附件').slice(0, 100))}</b><small>${d.selection.length} 份资料</small></button>`).join('')}</div>`,
    )
    $('.draft-picks').onclick = async (e) => {
      const t = e.target.closest('[data-draft]')
      if (!t) return
      const index = +t.dataset.draft
      const k = s === data.labComposer ? 'labComposer' : 'composer'
      data[k] = StudyBook.mergeDrafts(
        { ...drafts[index], drafts: drafts.filter((d, i) => i !== index) },
        { ...s, drafts: [] },
      )
      await save()
      close()
      render()
    }
  }
  function mount(page) {
    clearInterval(refreshTimer)
    if (page === 'today') refreshTimer = setInterval(DayView.tick, 15000)
    if (page === 'intro')
      refreshTimer = setInterval(() => {
        const t = $('.dial-wrap')
        if (t) t.innerHTML = Welcome.dial(new Date())
      }, 15000)
    Welcome.mount(start, fail)
    DayView.mount(start, learn, fail)
    if (running) showLive()
  }
  return {
    intro: Welcome.intro,
    custom: Welcome.custom,
    today: DayView.today,
    journal: DayView.journal,
    mount,
    learn,
    restoreDraft,
    busy: () => !!running,
  }
})()
