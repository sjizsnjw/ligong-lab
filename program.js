// A program is committed atomically after all requested dates have passed the
// same calendar reconciliation used by the daily view. No local lesson templates.
;((root) => {
  'use strict'
  const node = typeof module !== 'undefined' && module.exports
  const strategy = () => (node ? require('./strategy.js') : root.Strategy)
  const clean = (v) => (node ? require('./privacy.js') : root.Outbound).redact(String(v || ''))
  const span = (from, to) => Math.round((Date.parse(to) - Date.parse(from)) / 86400000) + 1
  const minute = (s) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3))
  const length = (v) => minute(v.end) - minute(v.start)
  const add = (start, n) => strategy().shift(start, n)
  function count(text) {
    if (/^\d+$/.test(text)) return Number(text)
    const chars = '零一二三四五六七八九'
    const digits = text.replaceAll('两', '二').split('十')
    const n = (s) => (s && s.length === 1 ? chars.indexOf(s) : 0)
    return digits.length === 1
      ? n(digits[0])
      : digits.length === 2
        ? (digits[0] ? n(digits[0]) : 1) * 10 + n(digits[1])
        : 0
  }
  function relativeWeekday(text, origin) {
    const m = text.match(/(本|这|下下|下)(?:周|星期|礼拜)([一二三四五六日天])/)
    if (!m) return null
    const relative = (new Date(origin + 'T00:00:00Z').getUTCDay() + 6) % 7
    const offset = m[1] === '下下' ? 14 : m[1] === '下' ? 7 : 0
    return add(origin, offset + '一二三四五六日'.indexOf(m[2].replace('天', '日')) - relative)
  }
  // Date hints refer to the day the student wrote them. A busy interval is
  // allowed to constrain a plan but never to become its requested duration.
  const dateToken = String.raw`(?:今天|明天|后天|大后天|(?:本|这|下下|下)?(?:周|星期|礼拜)[一二三四五六日天]|(?:\d{4}[-年/.])?\d{1,2}[-月/.]\d{1,2}(?:日|号)?)`
  const singleDay = new RegExp(
    '(?:只|仅)(?:需要|想|要|给我)?(?:规划|安排|排课|排|学|复习|做)?(?:在)?(' +
      dateToken +
      ')(?!开始|起|之后|以后|之前|前|到|至|及|和|跟|、|与|或|[0-9])',
  )
  const dateRange = new RegExp(
    '(' +
      dateToken +
      ')(?:起|开始)?(?:学习|复习|排课)?[,]?(?:直到|到|至|[~—–-])(' +
      dateToken +
      '|\\d{1,2}[日号])',
    'g',
  )
  const starts = new RegExp(
    '(' + dateToken + ')(?:开始|起)(?:学习|复习|备考|排课|上课|安排|学|新课|做题|备战|规划|[,。]|$)',
  )
  const notPeriod =
    /(?:没空|有课|出差|占用|没时间|不学|不排|不上|不复习|休息|请假|放假|考试周|只在|只能|只允许|有空|可以学|不方便|不安排|不想学)/
  function parseDay(token, anchor, base = anchor) {
    const relative = ['今天', '明天', '后天', '大后天'].indexOf(token)
    if (relative >= 0) return add(anchor, relative)
    if (/^(?:周|星期|礼拜)/.test(token)) {
      const date = relativeWeekday('本' + token, base)
      return date < base ? add(date, 7) : date
    }
    if (/周|星期|礼拜/.test(token)) return relativeWeekday(token, anchor)
    const d = token.match(/^(?:(\d{4})[-年/.])?(?:(\d{1,2})[-月/.])?(\d{1,2})(?:日|号)?$/)
    if (!d) return
    let y = +(d[1] || base.slice(0, 4)),
      m = +(d[2] || base.slice(5, 7))
    if (!d[1] && m < Number(base.slice(5, 7))) y++
    const date = y + '-' + String(m).padStart(2, '0') + '-' + d[3].padStart(2, '0')
    return strategy().dayOK(date) ? date : undefined
  }
  function dateIntent(p, today) {
    for (const [field, anchor] of [
      ['courses', 'courseOn'],
      ['preferences', 'preferredOn'],
      ['schedule', 'anchor'],
    ]) {
      const text = (p[field] || '').normalize('NFKC').replace(/\s/g, '')
      const origin = strategy().dayOK(p[anchor]) ? p[anchor] : today
      for (const m of text.matchAll(dateRange)) {
        const prefix = text
          .slice(0, m.index)
          .split(/[。;,!？]/)
          .at(-1)
        const tail = text.slice(m.index + m[0].length).split(/[。;,!？]/)[0]
        if (notPeriod.test(prefix + tail) || /^\d{1,2}[:点时]/.test(tail)) continue
        const recurring = /^(?:周|星期|礼拜)/.test(m[1])
        if (recurring && !/从$/.test(prefix) && !/为止|结束|截止|学完|计划|排课/.test(tail)) continue
        if (
          !/从$|排在$|安排在$|课程表$|时间$/.test(prefix) &&
          !/结束|复习|排课|安排|学习|规划|备考|冲刺|学完|为止|计划/.test(tail) &&
          field !== 'courses'
        )
          continue
        const start = parseDay(m[1], origin)
        if (!start) continue
        const last = parseDay(m[2], origin, start)
        if (!last || last < start || last < today) continue
        const end = /^(?:前|之前|考试|期末考)/.test(tail) && !/含当天/.test(tail) ? add(last, -1) : last
        if (end >= today) return { start: start < today ? today : start, end }
      }
      for (const clause of text.split(/[。;,!？]/)) {
        if (notPeriod.test(clause)) continue
        const one = clause.match(singleDay)
        const when = one || clause.match(starts)
        if (!when) continue
        const start = parseDay(when[1], origin)
        if (start >= today) return { start, ...(one ? { end: start } : {}) }
      }
    }
    return {}
  }
  function startDate(p, today) {
    return dateIntent(p, today).start || today
  }
  function horizon(p, start, override, today = start) {
    const text = [p.courses, p.preferences, p.schedule].filter(Boolean).join('\n').normalize('NFKC')
    let size = 7,
      reason = '默认一周',
      found = false
    const choose = (n, s) => {
      if (Number.isSafeInteger(n) && n >= 1) {
        size = n
        reason = s
        found = true
      }
    }
    const intent = dateIntent(p, today)
    if (intent.end && intent.end >= start) choose(span(start, intent.end), '按指定日期')
    for (const part of text.split(/[。；;，,\n！？]/)) {
      if (found) break
      const clause = part.replace(/\s/g, '')
      if (
        /(?:只|仅)(?:规划|安排|排|要|学|复习|做)?(?:今天|当天|这一天|一天)(?![后内])/.test(clause) ||
        /^(?:帮我|请)?(?:规划|安排|排)(?:一下)?今天(?:的)?(?:课表|计划|学习|课程)?$/.test(clause)
      ) {
        choose(1, '只排一天')
        break
      }
      const re = /(\d{1,3}|[一二两三四五六七八九十]{1,3})(天|日|个?星期|周|个?月)/g
      for (const m of clause.matchAll(re)) {
        const left = clause.slice(0, m.index),
          right = clause.slice(m.index + m[0].length)
        if (
          /(?:每周|每星期|每个月|每月|一周学|每周学|休息|隔|第|请假|上课|周|星期|周末|倒数|已经学了|还有课|过去)$/.test(
            left,
          ) ||
          /^(?:休息|有课|不学|没有空|有空|无课|一次|一练|一休|的课表|上课|不上课|前学过)/.test(right)
        )
          continue
        if (m[2] === '日' && /(?:月|[-/.])$/.test(left)) continue
        if (!(
          /(?:接下来|未来|一共|计划|规划|安排|用|排|定制|为期|共|还有|限时|连续|需要|剩下|剩|只要|给我|总共|排课|学习|冲刺|复习|倒计时|再过)$/.test(
            left,
          ) ||
          /^(?:之?内|完成|学完|搞定|备考|复习|学会|掌握|的?计划|的?课程|的?学习|冲刺|时间|后(?:就要|要)?考试)/.test(
            right,
          ) ||
          (!left && !right)
        ))
          continue
        const mult = /周|星期/.test(m[2]) ? 7 : /月/.test(m[2]) ? 30 : 1
        choose(count(m[1]) * mult, '按你的目标')
      }
      if (found) break
      if (notPeriod.test(clause)) continue
      const origin = (p.courses || '').normalize('NFKC').replace(/\s/g, '').includes(clause)
        ? p.courseOn
        : p.preferredOn
      const weekday = relativeWeekday(clause, strategy().dayOK(origin) ? origin : start)
      if (weekday && /考试|期末考|之前|前完成|考完|学完|截止|考研|测验|安排到|排到|考核/.test(clause)) {
        const exclude = /考试|考核|考研|测验|期末考|之前|前完成/.test(clause) && !/含当天|考后/.test(clause)
        choose(
          Math.max(1, span(start, weekday) - (exclude ? 1 : 0)),
          exclude ? '排到截止日前一天' : '按截止日期',
        )
        break
      }
      const d = clause.match(/(?<![\d:])(?:(\d{4})[-年/.])?(\d{1,2})[-月/.](\d{1,2})(?:日|号)?(?![\d:])/)
      if (d && /截止|考|结束|学完|之前|为止|前完成|排到|安排到/.test(clause)) {
        const build = (y) => y + '-' + d[2].padStart(2, '0') + '-' + d[3].padStart(2, '0')
        let end = build(d[1] || start.slice(0, 4))
        if (!d[1] && end < start && Number(d[2]) < Number(start.slice(5, 7)))
          end = build(Number(start.slice(0, 4)) + 1)
        if (strategy().dayOK(end)) {
          const exclude =
            /^(?:之前|前|就?考试|期末考)/.test(clause.slice(d.index + d[0].length)) && !/含当天/.test(clause)
          const n = span(start, end) - (exclude ? 1 : 0)
          if (n > 0 && n <= 90) choose(n, exclude ? '排到截止日前一天' : '按截止日期')
        }
      }
      if (found) break
    }
    if (Number.isInteger(override) && override > 0) choose(override, '已调整天数')
    const days = Math.min(size, 90)
    if (size > days) reason = '先排前 90 天'
    return { start, end: add(start, days - 1), days, reason }
  }
  function dates(period) {
    if (
      !strategy().dayOK(period.start) ||
      !strategy().dayOK(period.end) ||
      span(period.start, period.end) < 1 ||
      span(period.start, period.end) > 90
    )
      throw Error('请选择 1 到 90 天的连续日期。')
    return Array.from({ length: span(period.start, period.end) }, (_, i) => add(period.start, i))
  }
  function candidate(source) {
    return {
      ...source,
      days: [...source.days],
      history: [...source.history],
      catalogs: [...source.catalogs],
      adjustments: { ...source.adjustments },
      adjustmentDates: { ...source.adjustmentDates },
    }
  }
  function context(days) {
    return days.map((d) => ({
      date: d.date,
      slots: d.slots.map((s) => ({
        course: clean(s.course),
        chapter: clean(s.chapter),
        title: clean(s.title).slice(0, 180),
        ...(s.feedback?.percent != null ? { percent: s.feedback.percent } : {}),
        ...(s.feedback?.remaining ? { remaining: clean(s.feedback.remaining).slice(0, 250) } : {}),
      })),
    }))
  }
  function build(jobs, period, catalog, earlier = [], old = []) {
    const f = jobs[0].payload
    const { anchor, preferredOn, courseOn } = jobs[0].profile
    const origin = JSON.stringify({
      作息: anchor || f.today,
      偏好: preferredOn || f.today,
      课程: courseOn || f.today,
    })
    const catalogInfo = catalog.courses.map((c) => ({
      name: clean(c.name),
      aim: clean(c.aim).slice(0, 1200),
      chapters: c.chapters.map((ch) => ({
        title: clean(ch.title),
        goal: clean([ch.goal, ch.summary, (ch.topics || []).join('、')].filter(Boolean).join(' · ')).slice(
          0,
          360,
        ),
      })),
    }))
    const body = {
      kind: 'program',
      model: f.model,
      period: { start: period.start, end: period.end, lastStudyDate: period.lastStudyDate || period.end },
      today: f.today,
      courses: f.courses,
      schedule: f.schedule,
      preferences: f.preferences,
      origin,
      images: f.images,
      sources: f.sources,
      catalog: catalogInfo,
      feedback: jobs[0].context || '',
      continuity: JSON.stringify({ 此前安排: context(earlier.slice(-12)), 本轮待调整: context(old) }).slice(
        0,
        59000,
      ),
      dates: jobs.map(({ payload, limits, fixed, capacity, pending, adjustedOn }) => ({
        date: payload.date,
        after: payload.after,
        adjust: payload.adjust ? adjustedOn + ' 填写：' + payload.adjust : '',
        pending: JSON.stringify(
          pending.map((p, i) => ({
            id: 'U' + (i + 1),
            date: p.date,
            course: clean(p.course),
            chapter: clean(p.chapter),
            remaining: clean(p.remaining || p.title).slice(0, 300),
            percent: p.percent,
          })),
        ),
        fixed,
        reason: capacity.reason,
        available: capacity.available,
        blocked: limits.blocked,
        minSession: limits.minSession,
        maxSession: limits.maxSession,
        minBreak: limits.minBreak,
        maxDaily: limits.maxDaily,
        maxSessions: limits.maxSessions ?? null,
      })),
    }
    return body
  }
  function courseList(catalog, proposed) {
    const names = new Set(catalog.courses.map((c) => c.name))
    return [...catalog.courses, ...proposed.filter((c) => !names.has(c.name))]
  }
  function stage(source, jobs, program, catalog, period, metadata) {
    const S = strategy(),
      book = candidate(source)
    const courses = courseList(catalog, program.courses),
      archiveId = crypto.randomUUID()
    const updates = [],
      linked = new Set()
    for (const job of jobs) {
      const date = job.payload.date
      const plan = program.days.find((d) => d.date === date)
      if (!plan) throw Error('云端没有完整返回指定日期，原课表保持不变。')
      const update = S.resolve(
        book,
        { ...job, program: true, archiveId, reuse: { courses, sources: catalog.sources } },
        { plan, metadata: updates.length ? undefined : metadata },
        job.payload.after,
      )
      update.edition = 2
      update.coverage = catalog.coverage
      update.periodEnd = jobs.at(-1).payload.date
      const d = update.day
      for (const t of d.slots) {
        if (t.catalog !== archiveId || !t.carryFrom) continue
        if (linked.has(t.carryFrom)) delete t.carryFrom
        else linked.add(t.carryFrom)
      }
      d.period = { start: period.start, end: period.end }
      if (!updates.length) d.warnings.push(...(catalog.warnings || []).slice(0, 24))
      updates.push(d)
      S.commit(book, update)
    }
    book.last = period.start
    return { book, days: updates }
  }
  function assessment(result, jobs, catalog, period, earlier = []) {
    const days = result.days,
      issues = [],
      observed = new Set(),
      all = [...earlier, ...days],
      subjects = new Set()
    let loss = 0
    const note = (points, issue) => {
      loss += points
      issues.push(issue)
    }
    let sessions = 0,
      unused = 0
    for (const d of all) {
      for (const slot of d.slots) {
        subjects.add(slot.course)
        for (const title of [slot.chapter, ...(slot.related || [])]) observed.add(slot.course + '\0' + title)
      }
    }
    for (const [i, d] of days.entries()) {
      const job = jobs[i],
        tasks = d.slots.filter((s) => s.catalog === d.catalog)
      const minimum = job.limits.minSession || Math.min(30, job.limits.maxSession || 30)
      const offered = strategy()
        .continuous(d.available)
        .filter((x) => length(x) >= minimum)
      const room = offered.reduce((n, x) => n + length(x), 0)
      const budget = Math.min(
        job.capacity.left ?? 1440,
        room,
        (job.capacity.leftSessions ?? 1440) * (job.limits.maxSession ?? 1440),
      )
      sessions += tasks.length
      if (d.unscheduled.length)
        note(
          4 * d.unscheduled.length,
          d.date +
            ' 有课时不符合时间要求，请改排。' +
            d.unscheduled
              .map((t) => t.issue)
              .join('、')
              .slice(0, 500),
        )
      if (!tasks.length && !job.capacity.reason && budget >= minimum) {
        note(10, d.date + ' 存在可用时段却没有新课，请核对休息与学习意愿。')
      }
      const daytime = offered.filter(
        (r) => r.start < '18:00' && minute(r.start) + minimum <= Math.min(1080, minute(r.end)),
      )
      if (
        daytime.length &&
        budget >= 120 &&
        tasks.length > 0 &&
        !tasks.some((t) => t.start < '18:00') &&
        !/(?:只|仅|偏好|更想|优先)(?:在)?(?:晚上|晚间|夜间)/.test(
          job.payload.preferences + job.payload.adjust,
        )
      ) {
        note(6, d.date + ' 白天有充足可用时间，却只有晚课。请结合所有可用时段重新分配。')
      }
      const use = tasks.reduce((v, s) => v + length(s), 0)
      const goal = job.payload.courses + ' ' + job.payload.preferences
      if (
        use &&
        tasks.length < (job.capacity.leftSessions ?? 1440) &&
        budget >= 240 &&
        use < Math.min(100, budget * 0.2) &&
        /学完|备考|期末|冲刺|充分利用|多排|尽量安排/.test(goal) &&
        !/轻松|少排|只学|只排|别排太多|适应|放松|疲惫|不舒服|休息日/.test(
          goal + job.payload.adjust + d.explanation,
        )
      )
        note(
          5,
          d.date +
            ' 有 ' +
            budget +
            ' 分钟空档却只安排了 ' +
            use +
            ' 分钟。请按目标分配足够的教学和练习，有意少排请给出依据。',
        )
      unused += Math.max(0, budget - use)
    }
    const missing = []
    for (const c of catalog.courses) {
      if (!subjects.has(c.name)) missing.push(c.name)
      else
        for (const ch of c.chapters)
          if (!observed.has(c.name + '\0' + ch.title)) missing.push(c.name + ' · ' + ch.title)
    }
    const goal = jobs[0].payload.courses + ' ' + jobs[0].payload.preferences
    const due = days.at(-1).date >= (period.lastStudyDate || period.end)
    const needsAll =
      due &&
      missing.length > 0 &&
      /学完|全部|全科|学期|整[个门本]|所有|完整|全书|全章|全覆盖|都复习/.test(goal) &&
      !/(?:只|仅)(?:想|要)?(?:学|复习|看|做)/.test(goal)
    if (needsAll) {
      if (sessions || unused >= 20)
        note(
          Math.min(12, missing.length * 2),
          '需学完的资料仍有 ' +
            missing.length +
            ' 项未安排。请核实并补入相应课程编号，允许同科跨章综合。' +
            missing.slice(0, 40).join('、'),
        )
    }
    return { loss, issues, missing, sessions, needsAll }
  }
  async function arrange({ book, period, catalog, jobFor, invoke, signal, onProgress, refresh }) {
    let source = candidate(book)
    const all = dates(period),
      earlier = [],
      reports = [],
      batches = []
    // If the final batch is entirely occupied, don't wait for an impossible
    // last day to ask the planner to cover the remaining chapters.
    if (all.length > 7) {
      for (let i = all.length - 1; i >= 0; i--) {
        signal?.throwIfAborted()
        const job = await jobFor(all[i], source)
        if (!job.capacity.reason) {
          period = { ...period, lastStudyDate: all[i] }
          break
        }
      }
    }
    const run = async (keys, split = true) => {
      signal?.throwIfAborted()
      let jobs = []
      for (const date of keys) jobs.push(await jobFor(date, source))
      const old = source.days.filter((d) => keys.includes(d.date))
      const request = build(jobs, period, catalog, earlier, old)
      const title = keys[0] + (keys.length > 1 ? ' 至 ' + keys.at(-1) : '')
      const propose = async (body, repair = false) => {
        signal?.throwIfAborted()
        onProgress?.((repair ? '核对未覆盖的课时 · ' : '编排课程 · ') + title)
        const basis = jobs.map((job) => ({
          pending: structuredClone(job.pending),
          feedbackBasis: structuredClone(job.feedbackBasis),
          adjust: job.payload.adjust,
        }))
        const ev = await invoke(body)
        signal?.throwIfAborted()
        if (refresh) {
          for (let i = 0; i < jobs.length; i++) {
            const job = jobs[i]
            if (refresh(job)) jobs[i] = await jobFor(job.payload.date, source)
          }
        }
        const actual = jobs.map((job, i) => ({
          ...job,
          pending: basis[i].pending,
          feedbackBasis: basis[i].feedbackBasis,
        }))
        const result = stage(source, actual, ev.program, catalog, period, ev.metadata)
        const review = assessment(result, jobs, catalog, period, earlier)
        return {
          result,
          review,
          program: ev.program,
          metadata: ev.metadata,
          inputs: jobs.map((job, i) => ({ ...basis[i], after: job.payload.after })),
        }
      }
      let attempt
      try {
        attempt = await propose(request)
      } catch (e) {
        if (e.code !== 'program_incomplete' || !split || signal?.aborted) throw e
        if (keys.length === 1)
          attempt = await propose({ ...request, correction: e.message + '。按协议完整返回本日课表。' }, true)
        else {
          const mid = Math.ceil(keys.length / 2)
          await run(keys.slice(0, mid), false)
          await run(keys.slice(mid), false)
          return
        }
      }
      if (attempt.review.loss > 0) {
        const correction = JSON.stringify({
          问题: attempt.review.issues,
          已排: context(attempt.result.days),
        }).slice(0, 78000)
        try {
          const revised = await propose({ ...build(jobs, period, catalog, earlier, old), correction }, true)
          if (
            revised.review.loss < attempt.review.loss ||
            (revised.review.loss === attempt.review.loss && revised.review.sessions > attempt.review.sessions)
          )
            attempt = revised
        } catch (e) {
          if (signal?.aborted || e.code !== 'program_incomplete') throw e
          attempt.result.days[0].warnings.push('补排结果不完整，已保留核对过的安排。')
        }
      }
      const { result, review } = attempt
      batches.push({
        keys,
        program: attempt.program,
        metadata: attempt.metadata,
        inputs: attempt.inputs,
        review,
      })
      source = result.book
      earlier.push(...result.days)
      reports.push(review)
    }
    for (let i = 0; i < all.length; i += 7) await run(all.slice(i, i + 7))
    function coverageWarnings(days) {
      const report = reports.at(-1)
      if (!report?.needsAll || !days.length) return
      const message =
        '还有 ' +
        report.missing.length +
        ' 个目录项目没有单独对应课时。' +
        report.missing.slice(0, 5).join('、')
      days[0].warnings.push(message)
    }
    coverageWarnings(earlier)
    signal?.throwIfAborted()
    // Long cloud calls may span the start of a class. Re-check the entire
    // course against the live record before committing, without another call.
    async function synchronize(latest) {
      let current = candidate(latest)
      const applied = []
      for (const batch of batches) {
        const jobs = []
        for (const [i, key] of batch.keys.entries()) {
          const job = await jobFor(key, current),
            old = batch.inputs[i]
          if (old.adjust !== job.payload.adjust) throw Error('这一天的调整说明已更新，未覆盖旧安排。')
          // U1... refer to the exact input sent to the model. New feedback can
          // change this order, so never resolve a code against a different list.
          job.pending = old.pending
          job.feedbackBasis = old.feedbackBasis
          jobs.push(job)
        }
        const staged = stage(current, jobs, batch.program, catalog, period, batch.metadata)
        current = staged.book
        applied.push(...staged.days)
      }
      if (applied.length)
        applied[0].warnings.push('保存前已按最新时间和本机记录复核，保留新增的学习记录和固定课时。')
      coverageWarnings(applied)
      return { book: current, days: applied, reports }
    }
    return { book: source, days: earlier, reports, synchronize, asOf: batches[0]?.inputs[0]?.after }
  }
  const api = Object.freeze({ horizon, startDate, dates, span, candidate, build, stage, assessment, arrange })
  if (node) module.exports = api
  root.Program = api
})(globalThis)
