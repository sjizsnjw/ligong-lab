// A single student action starts the catalog, scheduling and time checks.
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

  async function checkpoint(value, purpose = 'plan') {
    if (!labDB) return
    try {
      const tx = labDB.transaction('study', 'readwrite')
      const shelf = tx.objectStore('study')
      if (value === undefined) {
        const saved = await asRequest(shelf.get(courseCheckpointKey))
        if (!saved) return
        if (!(saved.expires > Date.now())) {
          shelf.delete(courseCheckpointKey)
          await finished(tx)
          return
        }
        return (saved.purpose || 'plan') === purpose ? saved.cache : undefined
      }
      if (value === null) shelf.delete(courseCheckpointKey)
      else shelf.put({ purpose, cache: value, expires: Date.now() + 7 * 86400000 }, courseCheckpointKey)
      await finished(tx)
      return true
    } catch {
      if (value) toast('本机断点空间不足，继续整理当前资料。')
      return false
    }
  }
  async function resumeOptions(purpose) {
    const job = running
    return {
      cache: await checkpoint(undefined, purpose),
      onCheckpoint: (value) => checkpoint(value, purpose),
      onRetained: () => {
        job.retained = (job.retained || 0) + 1
      },
    }
  }
  function info(text, detail = '') {
    if (!running) return
    running.message = text
    running.detail = detail
    const t = $('#plan-progress'),
      status = $('#plan-live-detail')
    if (t) t.textContent = text
    if (status) status.textContent = detail
  }
  function showLive() {
    const panel = $('#plan-live')
    if (!running || !panel) return
    panel.innerHTML = `<section class="card generation course-live" tabindex="-1">
      <div class="row"><div><h2>${esc(running.title)}</h2><p id="plan-progress" class="sub" role="status">${esc(running.message)}</p></div>
      <button class="btn" id="plan-stop" type="button">停止</button></div>
      <div class="meter"><b></b></div><small id="plan-live-detail">${esc(running.detail || '')}</small></section>`
    $('#plan-stop').onclick = () => {
      running?.controller.abort()
      info('正在停止，已完成的原页整理会保留。')
    }
    for (const f of document.querySelectorAll('#adjust-plan,#custom-form')) f.inert = true
  }
  async function execute(title, work, resume) {
    if (locked) return fail('当前页面已停止写入，请先导出副本并刷新。')
    if (running || preparing || Studio.busy()) return fail('还有一次生成或资料处理正在进行，请稍后再试。')
    const path = location.hash,
      origin = $('#plan-live')
    preparing = true
    fail('')
    try {
      const status = await ModelClient.session()
      if (path !== location.hash) return
      if (!status.connected) {
        preparing = false
        return await Studio.connect(resume)
      }
      const controller = new AbortController(),
        signal = controller.signal
      const source = data.planner,
        model = data.model,
        today = localDay()
      const signature = JSON.stringify(source.profile)
      const check = () => {
        signal.throwIfAborted()
        if (
          locked ||
          source !== data.planner ||
          JSON.stringify(source.profile) !== signature ||
          data.model !== model
        )
          throw Error('资料或设置发生变化，已停止本次生成。旧记录保持不变。')
        if (today !== localDay()) throw Error('本机已跨日，已保留原计划。请按今天的时间重新安排。')
      }
      running = { title, controller, message: '正在整理资料…' }
      preparing = false
      showLive()
      origin?.scrollIntoView({ block: 'center' })
      const usage = { model, usage: { input: 0, output: 0 }, cny: 0, requests: 0 }
      function account(metadata) {
        if (!metadata) return
        usage.requests++
        usage.cny += metadata.cny || 0
        for (const k of ['input', 'output']) usage.usage[k] += metadata.usage?.[k] || 0
      }
      async function invoke(payload) {
        check()
        const quote = await ModelClient.quote(payload)
        check()
        const stage = running.message
        info(stage, '正在等候 DeepSeek…')
        try {
          const result = await ModelClient.generate(payload, quote.ticket, signal, (ev) => {
            if (ev.type === 'progress' && running?.controller === controller && !signal.aborted)
              info(stage, 'DeepSeek 已返回 ' + ev.chars + ' 字符，完成后会自动核对。')
          })
          account(result.metadata)
          check()
          return result
        } catch (error) {
          // A provider may charge for an incomplete result before the client
          // retries a shorter date range or splits a set of source pages.
          account(error.metadata)
          throw error
        }
      }
      const profile = structuredClone(source.profile)
      const catalogOptions = { profile, model, signal, invoke, onProgress: info }
      const result = await work({
        source,
        profile,
        model,
        signal,
        invoke,
        today,
        catalogOptions,
        check,
        usage,
      })
      check()
      PlanStore.validate(result.next)
      Object.assign(source, result.next)
      running = null
      $('#plan-live')?.replaceChildren()
      const stored = save()
      if (result.date) showResult(result.date, origin, path, result.dates)
      else if (path === location.hash) {
        if (result.route) navigate(result.route)
        else render()
      }
      if (await stored) {
        await checkpoint(null)
        toast(result.message)
      }
    } catch (error) {
      let message = running?.controller.signal.aborted
        ? '已停止，原有课表和输入都已保留，停止前的调用可能已计费。'
        : error.message
      if (running?.retained)
        message +=
          ' 本机已保存 ' +
          running.retained +
          ' 批资料的整理结果。保持资料和设置不变，再次生成会自动跳过已完成的批次。'
      $('#plan-live')?.replaceChildren()
      if (path === location.hash) fail(message)
      else toast(message)
    } finally {
      running = null
      preparing = false
      for (const f of document.querySelectorAll('#adjust-plan,#custom-form')) f.inert = false
    }
  }
  async function organize(params, force = false) {
    const { source, profile, catalogOptions } = params
    if (!profile.materials.selection.length) return { courses: [], sources: [], warnings: [] }
    const existing = Strategy.reusable(source)
    if (
      existing?.edition === 2 &&
      !force &&
      existing.profile.preferences === profile.preferences &&
      Sources.privacyKey?.(profile) === Sources.privacyKey?.(existing.profile)
    ) {
      info('已找到这些资料的课程目录，正在核对作息。')
      return {
        ...existing,
        warnings: existing.coverage?.review
          ? ['还有 ' + existing.coverage.review + ' 页资料待核对，可在公式手册补提。']
          : [],
      }
    }
    const result = await CatalogFlow.run({
      ...catalogOptions,
      ...(await resumeOptions(force ? 'refresh' : 'plan')),
    })
    if (!result.courses.length)
      throw Error(result.warnings?.[0] || '没有读到可用的课程章节，请核对原始资料。')
    return result
  }
  async function start(date, options = {}) {
    if (!Strategy.dayOK(date) || date < localDay()) return fail('日期已过，请切回今天。')
    const period = options.period || { start: date, end: date }
    const dates = Program.dates(period)
    if (!dates.length || dates[0] !== date) return fail('请选择有效的开始日期。')
    return execute(
      '正在安排 ' + dates.length + ' 天课程',
      async (params) => {
        const { profile, source, signal, today, model, invoke, check, usage } = params
        const stamp = () =>
          JSON.stringify(
            dates.map((date) => {
              const d = source.days.find((v) => v.date === date)
              return [
                date,
                d?.id,
                d?.pins,
                d?.slots.map((t) => [t.id, t.feedback]),
                source.adjustments[date],
                StudyClock.slot(date),
                Strategy.startedSlots(data.spaces, date),
              ]
            }),
          )
        const initial = stamp()
        const calendar = await Sources.schedule(profile, date)
        const pick = Strategy.bundle(calendar)
        const calendars = profile.calendar.selection.filter((s) =>
          data.docs.some(
            (d) => s.id === d.id && (d.meta?.kind === 'calendar' || /\.ics$/i.test(d.file || '')),
          ),
        )
        if (pick.images.length && model === 'deepseek-v4-pro')
          throw Error('课表含图片，请选择支持看图的 DeepSeek Flash。')
        const busyByDay = new Map([[date, calendar.busy || []]])
        const catalog = await organize(params)
        const refresh = (job) => {
          check()
          const now = Strategy.earliest(job.payload.date, today)
          return now > job.payload.after
        }
        async function jobFor(day, state) {
          check()
          if (!busyByDay.has(day)) {
            const events = []
            for (const s of calendars) {
              const item = await Sources.calendarFor(s.id, day)
              events.push(...item.busy.map((t) => ({ start: t.start, end: t.end, label: '日历占用' })))
            }
            busyByDay.set(day, events)
          }
          const job = Strategy.request({
            profile,
            date: day,
            today,
            clockSlot: StudyClock.slot(day),
            calendarBusy: busyByDay.get(day),
            days: state.days,
            priorCourses: catalog.courses,
            reuse: catalog,
            model,
            ...pick,
            started: Strategy.startedSlots(data.spaces, day),
            studyHistory: profile.includeLearning ? Strategy.learning(data.spaces, day) : [],
            adjust: state.adjustments[day] || '',
            adjustedOn: state.adjustmentDates?.[day] || today,
          })
          job.program = true
          job.warnings = pick.warnings.filter((w) => !w.startsWith('本机读取日历'))
          return job
        }
        let prepared = await Program.arrange({
          book: source,
          period,
          catalog,
          signal,
          jobFor,
          invoke,
          onProgress: info,
          refresh,
        })
        check()
        if (initial !== stamp() || Strategy.earliest(date, today) > prepared.asOf)
          prepared = await prepared.synchronize(source)
        const next = prepared.book
        // Keep unrelated drafts and preferences that changed on other pages.
        next.step = source.step
        if (next.targetDate === date) next.targetDate = ''
        next.adjustments = { ...source.adjustments }
        next.adjustmentDates = { ...source.adjustmentDates }
        for (const d of prepared.days) {
          delete next.adjustments[d.date]
          delete next.adjustmentDates[d.date]
          if (options.parent) d.period = options.parent
          delete d.metadata
        }
        prepared.days[0].metadata = usage
        next.last = date
        return {
          next,
          date,
          dates,
          message:
            '已保存 ' +
            dates.length +
            ' 天课表 · ' +
            prepared.days.reduce((n, d) => n + d.slots.length, 0) +
            ' 节课',
        }
      },
      () => start(date, options),
    )
  }
  function installCatalog(source, result, profile, date) {
    const next = Program.candidate(source)
    const { courses, sources, coverage } = result
    const id = uid()
    const record = { id, date, profile: structuredClone(profile), courses, sources, coverage, edition: 2 }
    next.catalogs.push(record)
    Object.assign(next, { courses, sources, current: id })
    return next
  }
  async function reindex() {
    if (!data.planner.profile.materials.selection.length) return navigate('custom/courses')
    return execute(
      '重新整理课程资料',
      async (params) => {
        const result = await organize(params, true)
        const next = installCatalog(params.source, result, params.profile, params.today)
        return {
          next,
          route: 'courses',
          message: '已核对 ' + result.coverage.pages + ' 页或片段 · ' + result.coverage.formulas + ' 条公式',
        }
      },
      reindex,
    )
  }
  async function enrich(options) {
    return execute(
      '正在核对本章公式',
      async ({ source, catalogOptions }) => {
        if (!source.catalogs.includes(options.catalog)) throw Error('目录已变化，请重新打开这个章节。')
        const result = await CatalogFlow.enrich({
          ...catalogOptions,
          ...options,
          ...(await resumeOptions('chapter')),
        })
        const current = options.catalog
        result.coverage = {
          ...(current.coverage || {}),
          formulas: result.courses.reduce((n, c) => n + c.formulas.length, 0),
          indexed: result.sources.filter((s) => s.catalogStatus === 'indexed').length,
          review: result.sources.filter((s) => s.catalogStatus === 'review').length,
        }
        const next = installCatalog(source, result, current.profile, current.date)
        const isArchive = current.id !== source.current
        if (isArchive)
          Object.assign(next, { courses: source.courses, sources: source.sources, current: source.current })
        const route = isArchive
          ? 'courses/' + options.courseIndex + '/' + options.chapterIndex + '/' + next.catalogs.at(-1).id
          : undefined
        return {
          next,
          route,
          message: result.added ? '已补入 ' + result.added + ' 条公式。' : '核对完成，暂无新的可核实公式。',
        }
      },
      () => enrich(options),
    )
  }
  // Switch only the page which started the request. Students can continue
  // entering progress on a different day while a plan is being generated.
  function showResult(date, origin, path, dates = [date]) {
    const panel = $('#plan-live')
    if (!panel) return
    const visibleDate = $('#day-plan')?.dataset.date
    const sameDate = dates.includes(visibleDate)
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
    if (!id) return here ? navigate('today/' + visibleDate) : render()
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

  function attachLinks(s, catalog, refs) {
    const docs = new Map()
    const byRef = new Map(catalog.sources.filter((s) => s.role !== 'schedule').map((s) => [s.id, s]))
    for (const id of refs) {
      const item = byRef.get(id)
      if (!item) continue
      const doc = data.docs.find((d) => d.id === item.sourceId)
      if (!doc) continue
      if (!docs.has(doc.id)) docs.set(doc.id, { id: doc.id, pages: new Set(), images: new Set() })
      const set = docs.get(doc.id)
      set.pages.add(item.page)
      if (item.image) set.images.add(item.page)
    }
    function spans(set) {
      const a = [...set].sort((x, y) => x - y)
      const ranges = []
      for (let i = 0; i < a.length; i++) {
        const start = a[i]
        while (a[i + 1] === a[i] + 1) i++
        ranges.push(start === a[i] ? String(start) : start + '-' + a[i])
      }
      const text = ranges.join(',')
      if (text.length > 2000) throw Error('该课的来源页码过于分散，请先在课程中选择更具体的章节。')
      return text
    }
    if (docs.size > 50) throw Error('所选章节涉及超过 50 份附件，请分章学习。')
    for (const v of docs.values())
      s.selection.push({ id: v.id, range: spans(v.pages), pictures: spans(v.images) })
    return docs.size
  }
  async function learn({
    course = '',
    chapter = '',
    question = '',
    refs = [],
    mode = 'study',
    auto = false,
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
    if (pref) s.preferences = Outbound.redact(pref).slice(0, 30000)
    data[property] = StudyBook.mergeDrafts(s, prev)
    const draft = data[property],
      here = location.hash
    if (!(await save()) || here !== location.hash || data[property] !== draft) return
    navigate(mode === 'experiment' ? 'sim' : 'study')
    if (chosen.length && !n) toast('原附件已不在知识库。请核对材料后再发送。')
    else if (auto) await Studio.beginLesson()
    else if (question.length > 2400) toast('问题较长，已带入前 2400 字，可在发送前修改。')
  }
  async function learnSlot(date, id) {
    const d = DayView.get(date),
      s = d?.slots.find((v) => v.id === id)
    if (!s) return fail('这节课已更新，请重新打开课表。')
    const room = data.spaces
      .filter((v) => !v.archived && v.slotId === id && v.planDate === date && v.mode !== 'experiment')
      .sort((a, b) => Date.parse(b.updated) - Date.parse(a.updated))[0]
    if (room) return navigate('studio/' + room.id + '/' + room.active)
    try {
      await learn(DayView.lesson(d, s))
    } catch (e) {
      fail(e.message)
    }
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
    learnSlot,
    enrich,
    reindex,
    busy: () => !!running || preparing,
  }
})()
