// Shared planning logic. Local time constraints and measured history go into one explicit cloud request.
;((root) => {
  'use strict'
  const isNode = typeof module !== 'undefined' && module.exports
  const cadence = () => (isNode ? require('./cadence.js') : root.Cadence)
  const prediction = () => (isNode ? require('./prediction.js') : root.Prediction)
  const atlas = () => (isNode ? require('./atlas.js') : root.Atlas)
  const scrub = (t) => (isNode ? require('./privacy.js') : root.Outbound).redact(t)
  const dayOK = (s) =>
    typeof s === 'string' &&
    /^[1-9]\d\d\d-\d\d-\d\d$/.test(s) &&
    Number.isFinite(Date.parse(s + 'T00:00:00Z')) &&
    new Date(s + 'T00:00:00Z').toISOString().slice(0, 10) === s
  const shift = (s, n) => new Date(Date.parse(s + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10)
  const time = (n) => String(Math.floor(n / 60)).padStart(2, '0') + ':' + String(n % 60).padStart(2, '0')
  const earliest = (date, today, now = new Date()) =>
    date === today
      ? time(
          Math.min(1440, Math.ceil((now.getHours() * 60 + now.getMinutes() + now.getSeconds() / 60) / 5) * 5),
        )
      : '00:00'
  const uuid = () => crypto.randomUUID()
  const material = () => ({ selection: [], scope: 'auto' })
  const blank = () => ({
    schedule: '',
    courses: '',
    preferences: '',
    calendar: material(),
    materials: material(),
    windows: [],
    maxMinutes: null,
    anchor: '',
    preferredOn: '',
    includeLearning: true,
    maxTokens: 7000,
  })
  const initial = () => ({
    profile: blank(),
    days: [],
    courses: [],
    sources: [],
    history: [],
    catalogs: [],
    adjustments: {},
    step: 'time',
  })
  const short = (s, n = 500) => {
    const t = scrub(s || '')
    return t.length > n ? t.slice(0, n - 1) + '…' : t
  }
  const hasInput = (p) =>
    !!(
      p.schedule.trim() ||
      p.courses.trim() ||
      p.preferences.trim() ||
      p.calendar.selection.length ||
      p.materials.selection.length ||
      p.windows.length
    )
  function recorded(s) {
    const f = s?.feedback
    return !!f && (!!f.done?.trim() || !!f.remaining?.trim() || f.percent != null || f.minutes != null)
  }
  function frozen(slot, after, day) {
    return (
      slot.fixed === true || day?.pins?.includes(slot.id) === true || slot.start < after || recorded(slot)
    )
  }
  // Durable preferences apply until the learner explicitly changes them for
  // one date. An optional numeric daily ceiling is always kept as a hard cap.
  function rhythm(profile, date, today, adjust = '', adjustedOn = today) {
    const detect = cadence().pacing
    // A statement about one subject must not cap every course. Only adopt
    // standalone daily limits or a clearly marked combined limit here.
    const courseLimits = String(profile.courses || '')
      .normalize('NFKC')
      .split(/[。;\n]+/)
      .flatMap((sentence) => {
        const t = sentence.replace(/\s/g, '')
        if (/比如|例如|举例|假如|如果|示例|希望|尽量|建议|喜欢|例外|除外|[?？]/.test(t)) return []
        const all =
          /(?:^|,)(?:所有|全部|各)(?:课程|学科|科目|门课)(?:加起来|合计|总计|一共|共用)?[:，,]?((?:每天|每日|一天|单日).*)$/.exec(
            t,
          )
        if (all) return [all[1]]
        if (/^(?:每天|每日|一天|单日)/.test(t)) return [t]
        const total = /,((?:每日|每天|一天|单日)(?:合计|一共|总共|累计|总计).*)$/.exec(t)
        return total ? [total[1]] : []
      })
      .join('。')
    const parts = detect
      ? [
          detect(profile.schedule, date, profile.anchor || today, { includeMinimum: true }),
          detect(courseLimits, date, profile.courseOn || today, { includeMinimum: true }),
          detect(profile.preferences, date, profile.preferredOn || today, { includeMinimum: true }),
          detect(adjust, date, adjustedOn, { includeMinimum: true }),
        ]
      : []
    const values = { maxSession: null, minBreak: null, maxDaily: null }
    const notes = new Set()
    for (const entry of parts) {
      for (const msg of entry.warnings || []) notes.add(msg)
      if (entry.minSession != null) values.minSession = entry.minSession
      if (entry.maxSessions != null) values.maxSessions = entry.maxSessions
      for (const k of Object.keys(values)) if (entry[k] != null) values[k] = entry[k]
    }
    if (profile.maxMinutes != null) {
      if (values.maxDaily > profile.maxMinutes) notes.add('文字中的总时长高于已设上限，保留较短的每日上限。')
      values.maxDaily = Math.min(values.maxDaily ?? 1440, profile.maxMinutes)
    }
    if (values.minSession != null && values.maxSession != null && values.minSession > values.maxSession)
      notes.add('不同描述给出的单次时长要求相互冲突，请核对作息和学习偏好。')
    return { ...values, warnings: [...notes] }
  }
  function startedSlots(rooms, date) {
    return [
      ...new Set(
        rooms
          .filter(
            (r) =>
              !r.archived && r.mode !== 'experiment' && r.slotId && r.planDate === date && r.runs?.length,
          )
          .map((r) => r.slotId),
      ),
    ]
  }
  function pinnedDays(days, date, clockSlot, started = []) {
    return days.map((d) =>
      d.date !== date || (!d.pins?.length && !clockSlot && !started.length)
        ? d
        : {
            ...d,
            slots: d.slots.map((s) =>
              d.pins?.includes(s.id) || clockSlot === s.id || started.includes(s.id)
                ? { ...s, fixed: true }
                : s,
            ),
          },
    )
  }

  function fileWindows(profile, date, today, files) {
    const blocked = [],
      available = [],
      warnings = new Set(),
      anchors = new Map()
    const selected = profile.calendar?.selection || []
    const enabled = profile.calendar?.readTimes !== false
    const grouped = new Map()
    for (const f of files) {
      const when = selected.find((v) => v.id === f.sourceId)?.pickedOn || profile.anchor || today
      if (!grouped.has(when)) grouped.set(when, [])
      if (f.id) anchors.set(f.id, when)
      if (f.text?.trim()) grouped.get(when).push(f)
      if (f.image) warnings.add('时间图未识别附图。确认发送后，DeepSeek 会一并读取课表图片。')
    }
    const reader = files.length && enabled ? (isNode ? require('./timetable.js') : root.Timetable) : null
    for (const [anchor, notes] of grouped) {
      if (!notes.length) continue
      if (!reader) {
        warnings.add('课表文字仅供云端参考，本机不采用其中的时段。')
        continue
      }
      const result = reader.read(notes, date, anchor)
      for (const t of result.blocked) blocked.push({ start: t.start, end: t.end, label: '课表附件中的占用' })
      for (const t of result.available)
        available.push({ start: t.start, end: t.end, label: '作息附件中的可用时段' })
      for (const issue of result.warnings) warnings.add(issue)
    }
    return { blocked, available, warnings: [...warnings], anchors: Object.fromEntries(anchors) }
  }
  function windows(profile, date, today, adjust = '', adjustedOn = today, fromFiles = null) {
    const a = cadence().rules(profile.schedule, date, profile.anchor || today)
    if (fromFiles) {
      // Explicit time ranges typed by the student take priority over file suggestions.
      // An occupied period stays protected even if the user names a larger free window.
      if (!a.available.length) a.available = fromFiles.available
      a.blocked.push(...fromFiles.blocked)
      a.warnings.push(...fromFiles.warnings)
    }
    const b = cadence().rules(profile.preferences, date, profile.preferredOn || today)
    const c = cadence().rules(adjust, date, adjustedOn)
    const weekday = new Date(date + 'T00:00:00Z').getUTCDay()
    const explicit = profile.windows.filter(
      (x) => x.repeat === 'all' || x.repeat === date || x.repeat === String(weekday),
    )
    const list = (type) =>
      explicit
        .filter((x) => x.type === type)
        .map(({ start, end }) => ({
          start,
          end,
          label: type === 'blocked' ? '本人划定的休息或占用' : '本人划定的可学习时间',
        }))
    const hand = list('available')
    const blocked = [...list('blocked'), ...a.blocked, ...b.blocked, ...c.blocked]
    const warnings = new Set([...a.warnings, ...b.warnings, ...c.warnings])
    const extra =
      !c.exclusive &&
      !/(?:只|仅)(?:有|在|能|想|限|安排|放在|于|可以|允许|排)/.test(adjust) &&
      adjust
        .split(/[，,。；;！\n]/)
        .some(
          (part) =>
            /(?:也(?:有空|可|能|方便|行)|额外|新增|另外|增加|再加|还有空|多出|补充|加上|还可以|还可|同样有空)/.test(
              part,
            ) && /(?:点|[：:]|早晨|清晨|下午|晚上|中午|上午|空闲)/.test(part),
        )
    const only = b.exclusive || /(?:只|仅)(?:放在|于)|除此以外|其余时间/.test(profile.preferences)
    let available = hand.length ? hand : a.exclusive ? a.available : [...a.available, ...b.available]
    if (only && b.available.length) {
      const original = hand.length ? hand : a.available
      available = original.length
        ? original.flatMap((x) =>
            b.available
              .map((y) => ({
                start: x.start > y.start ? x.start : y.start,
                end: x.end < y.end ? x.end : y.end,
                label: '作息与指定学习偏好的交集',
              }))
              .filter((v) => v.start < v.end),
          )
        : b.available
      if (!available.length && !c.available.length) {
        blocked.push({ start: '00:00', end: '24:00', label: '作息与限定学习偏好没有交集' })
        warnings.add('这一天的空闲时间与限定学习偏好不重叠，请核对。')
      }
    }
    if (c.available.length) available = extra ? [...available, ...c.available] : c.available
    return { available, blocked, warnings: [...warnings] }
  }
  function bundle(calendar = {}, materials = {}) {
    const sources = [],
      images = [],
      warnings = []
    for (const [piece, role, prefix] of [
      [calendar, 'schedule', '课表作息'],
      [materials, 'course', '课程资料'],
    ]) {
      for (const s of piece.sources || [])
        sources.push({
          id: 'S' + (sources.length + 1),
          sourceId: s.sourceId,
          page: s.page,
          role,
          label: '【' + prefix + '】' + short(s.label, 375),
          text: s.text,
          ...(s.image ? { image: true } : {}),
        })
      images.push(...(piece.images || []))
      warnings.push(...(piece.warnings || []))
    }
    if (images.length > 24 || (materials.images?.length && images.length > 8))
      throw Error('作息附图最多 24 张，合并课程资料时最多八张图。')
    if (sources.length > 180 || sources.reduce((n, s) => n + s.text.length + s.label.length, 0) > 300000)
      throw Error('本次资料超过 180 个片段或 30 万字。请在课表或课程资料中缩小页码范围。')
    return { sources, images, warnings }
  }
  function learning(spaces, date) {
    // A long set of new bookmarks must never crowd out a due correction.
    const items = []
    for (const s of spaces) {
      if (s.archived) continue
      for (const r of s.runs) {
        for (const [i, u] of Object.entries(r.ui)) {
          const b = r.lesson.blocks[i],
            t = u.attempts?.at(-1)
          if (!b || (!t && !u.marked && !u.shots?.length)) continue
          const due = !!(t && u.next && u.next <= date)
          const unresolved = t?.ok === false || (t?.ok === null && t.self === 'again')
          const helped = t?.ok === true && t.help
          const pending = t?.ok === null && !t.self
          const outcome = u.shots?.length ? prediction()?.summary(u.shots) : null
          const rank = unresolved
            ? due
              ? 0
              : 1
            : due
              ? 2
              : pending || helped || (outcome && !outcome.matches)
                ? 3
                : t
                  ? 4
                  : u.shots?.length
                    ? 5
                    : 6
          const status = !t
            ? undefined
            : t.ok === true
              ? helped
                ? '借助反馈答对'
                : '独立答对'
              : t.ok === false
                ? '未解决'
                : t.self === 'again'
                  ? '自评仍有疑问'
                  : t.self === 'clear'
                    ? '自评已理解'
                    : '思路待评阅'
          items.push({
            rank,
            at: Date.parse(t?.at || outcome?.at || u.shots?.[0]?.at || r.at || s.updated) || 0,
            due,
            s,
            b,
            t,
            u,
            status,
            outcome,
          })
        }
      }
    }
    const seen = new Set()
    // Give each subject a turn at the same priority before filling spare places.
    items.sort((a, b) => a.rank - b.rank || b.at - a.at)
    for (const v of items) {
      const id = v.rank + '|' + (v.s.course || v.s.title)
      v.repeat = Number(seen.has(id))
      seen.add(id)
    }
    items.sort((a, b) => a.rank - b.rank || a.repeat - b.repeat || b.at - a.at)
    return items.slice(0, 16).map(({ s, b, t, u, due, status, outcome }) => ({
      主题: short(s.title, 120),
      课程: short(s.course, 140),
      内容: short(b.task || b.title, 230),
      作答时间: t?.at,
      尝试次数: u.attempts?.length,
      最近结果: status,
      用过提示: t?.help,
      最近反馈: short(t?.feedback, 160),
      复习日期: u.next,
      已到期: due,
      收藏: !!u.marked,
      实验记录数: u.shots?.length,
      ...(outcome
        ? {
            最近一次实验预测: {
              改变: short(outcome.control, 90),
              观察: short(outcome.measure, 110),
              预测方向: outcome.forecast,
              计算方向: outcome.observed,
              说明: outcome.matches ? '仅方向吻合，不能据此判断已掌握' : '需结合原式检查原因',
            },
          }
        : {}),
    }))
  }
  function studySummary(records) {
    const lines = []
    let budget = 4200
    for (const entry of records) {
      const line = scrub(JSON.stringify(entry))
      if (line.length + 1 > budget) continue
      lines.push(line)
      budget -= line.length + 1
    }
    return lines.join('\n')
  }
  // A direct hand-off is based on an actual slot identity, never on a similar subject name.
  function previous(state, date, slot, spaces = []) {
    if (!slot?.carryFrom || !state.profile.includeLearning || slot.carryFrom === slot.id) return null
    for (const day of state.days) {
      if (day.date >= date) continue
      const earlier = day.slots.find((s) => s.id === slot.carryFrom)
      if (
        !earlier ||
        earlier.course !== slot.course ||
        (earlier.chapter && slot.chapter && earlier.chapter !== slot.chapter)
      )
        continue
      const room = spaces
        .filter(
          (s) =>
            !s.archived &&
            s.slotId === earlier.id &&
            s.planDate === day.date &&
            s.course === earlier.course &&
            (!s.chapter || !earlier.chapter || s.chapter === earlier.chapter),
        )
        .sort((a, b) => Date.parse(b.updated) - Date.parse(a.updated))[0]
      return { date: day.date, slot: earlier, room: room?.id }
    }
    return null
  }
  function lessonPrompt(s, task, mode, prior) {
    const previous = prior?.slot?.feedback,
      current = s.feedback
    const limit = (v, n) => short((v || '').trim(), n)
    const parts = [
      limit(task.title, 260),
      mode === 'experiment'
        ? '结合学习目标和资料设计可调参数、可比较结果的交互实验。'
        : '围绕学习目标推导和讲解，让我独立完成练习。',
      prior
        ? '接续 ' +
          prior.date +
          ' 的「' +
          limit(prior.slot.title, 110) +
          '」' +
          (previous?.percent != null ? '，上次进度 ' + previous.percent + '%' : '') +
          '。'
        : '',
      previous?.remaining ? '上次卡在　' + limit(previous.remaining, 300) : '',
      previous?.done ? '上次已完成　' + limit(previous.done, 185) : '',
      current?.remaining ? '本次还需解决　' + limit(current.remaining, 300) : '',
      current?.done ? '本次已完成　' + limit(current.done, 185) : '',
      task.goal ? '完成目标　' + limit(task.goal, 390) : '',
    ]
      .filter(Boolean)
      .join('\n')
    return [parts, limit(task.method, Math.max(15, 2398 - parts.length))].filter(Boolean).join('\n')
  }

  function reusable(state) {
    const selected = state.catalogs.find((c) => c.id === state.current)
    if (!selected?.courses?.length) return null
    const p = state.profile,
      q = selected.profile
    const eq = (m, n) =>
      m.scope === n.scope &&
      m.selection.length === n.selection.length &&
      m.selection.every((f, i) => {
        const other = n.selection[i]
        return (
          f.id === other.id &&
          (f.range || '') === (other.range || '') &&
          (f.pictures || '') === (other.pictures || '')
        )
      })
    if (q.courses !== p.courses || !eq(p.materials, q.materials) || !eq(p.calendar, q.calendar)) return null
    return selected
  }
  function clarify(days, date) {
    const last = days
      .filter((d) => d.date <= date && d.date >= shift(date, -21))
      .sort((a, b) => b.date.localeCompare(a.date))[0]
    return last?.questions?.length ? last : null
  }
  function responseContext(days, date, adjust) {
    const plan = clarify(days, date)
    if (!plan || !adjust) return ''
    const matches = new Set([...adjust.matchAll(/(?:^|\n)回应第([1-9]\d?)问[ 　]/g)].map((m) => Number(m[1])))
    const refs = []
    for (const i of matches) {
      const q = plan.questions[i - 1]
      if (q) refs.push('第' + i + '问 ' + short(q, 800))
    }
    if (!refs.length) return ''
    return (
      '学生在本轮调整中回应了 ' +
      plan.date +
      ' 当时的提问。以下只为理解答复，问题中的假设不代表可用时间或真实习惯。\n' +
      refs.join('\n')
    )
  }
  // A continuous opening may have several sources and labels. Treat touching
  // boundaries as continuous when measuring a session's minimum length.
  function continuous(raw) {
    const result = []
    for (const r of [...raw].sort((a, b) => a.start.localeCompare(b.start))) {
      const item = result.at(-1)
      if (!item || item.end < r.start) {
        result.push({ ...r })
        continue
      }
      if (r.end > item.end) item.end = r.end
      if (r.label && item.label !== r.label)
        item.label = [item.label, r.label].filter(Boolean).join('、').slice(0, 300)
    }
    return result
  }
  // A feasibility check before a paid request. Do not assume that all gaps in
  // a calendar are study hours if no hours have been offered.
  function feasibility({ date, after, days, limits, fixed }) {
    const minutes = (s) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5))
    const duration = (r) => minutes(r.end) - minutes(r.start)
    const named = !!limits.available.length
    const report = cadence().reconcile(
      { date, slots: [] },
      {
        date,
        after,
        days,
        blocked: limits.blocked,
        available: named ? limits.available : [{ start: '00:00', end: '24:00' }],
        minBreak: limits.minBreak,
        minSession: limits.minSession,
        maxSession: limits.maxSession,
        maxSessions: limits.maxSessions,
        maxMinutes: limits.maxDaily,
      },
    )
    const reserved = fixed.reduce((sum, s) => sum + duration(s), 0)
    const left = limits.maxDaily == null ? null : Math.max(0, Math.floor(limits.maxDaily) - reserved)
    const leftSessions = limits.maxSessions == null ? null : Math.max(0, limits.maxSessions - fixed.length)
    const intervals = continuous(report.available)
    const reason =
      limits.minSession != null && limits.maxSession != null && limits.minSession > limits.maxSession
        ? '单次学习的最短时长高于最长时长，需要先核对。'
        : leftSessions === 0
          ? '当天的学习次数上限已用完。'
          : left === 0 || limits.maxSession === 0
            ? '当天的学习时长上限已用完。'
            : limits.minSession &&
                ((left != null && left < limits.minSession) ||
                  (intervals.length && !intervals.some((r) => duration(r) >= limits.minSession)))
              ? '没有足够时间连续学习 ' + limits.minSession + ' 分钟。'
              : !intervals.length
                ? after === '24:00'
                  ? '今天已经没有新的排程时间。'
                  : named
                    ? '按当前作息和占用，这一天没有可以新增的学习空档。'
                    : '按已知约束，这一天没有可排的空档。'
                : ''
    return { available: reason || !named ? [] : intervals, reason, left, reserved, leftSessions }
  }
  function feedbackBasis(days, date) {
    const since = shift(date, -21)
    return days
      .filter((d) => d.date >= since && d.date < date)
      .flatMap((d) =>
        d.slots
          .filter((s) => recorded(s) && Number.isFinite(Date.parse(s.feedback.at)))
          .map((s) => ({ date: d.date, start: s.start, at: s.feedback.at })),
      )
  }
  function subsequentFeedback(days, plan) {
    const before = Date.parse(plan.at),
      since = shift(plan.date, -21)
    if (!Number.isFinite(before)) return []
    // The preview snapshot remains reliable if another device's clock differs
    // or the student amends an earlier day while a generation is in flight.
    const basis =
      plan.feedbackBasis && new Set(plan.feedbackBasis.map((v) => [v.date, v.start, v.at].join('|')))
    return days
      .filter((d) => d.date >= since && d.date < plan.date)
      .flatMap((d) =>
        d.slots
          .filter(
            (s) =>
              recorded(s) &&
              Number.isFinite(Date.parse(s.feedback.at)) &&
              (basis
                ? !basis.has([d.date, s.start, s.feedback.at].join('|'))
                : Date.parse(s.feedback.at) > before),
          )
          .map((s) => ({ date: d.date, id: s.id, course: s.course })),
      )
  }
  function setAdjustment(state, date, value, today) {
    if (!dayOK(date) || !dayOK(today)) throw Error('日期有误，调整未保存。')
    if (!value) {
      delete state.adjustments[date]
      if (state.adjustmentDates) delete state.adjustmentDates[date]
      return
    }
    state.adjustments[date] = value
    ;(state.adjustmentDates ??= {})[date] ??= today
  }
  function request({
    profile,
    date,
    today,
    clockSlot = null,
    started = [],
    adjustedOn = today,
    after = earliest(date, today),
    days = [],
    priorCourses = [],
    model = 'deepseek-flash',
    sources = [],
    images = [],
    adjust = '',
    studyHistory = [],
    calendarBusy = [],
    reuse = null,
  }) {
    if (!dayOK(date) || !dayOK(today) || date < today) throw Error('请选择今天或未来的日期。')
    if (!profile.schedule.trim() && !profile.calendar.selection.length && !profile.windows.length)
      throw Error('请先描述作息，或上传课表。')
    if (!profile.courses.trim() && !profile.materials.selection.length)
      throw Error('请写下想学的内容，或上传课程资料。')
    if (model === 'deepseek-v4-pro' && images.length) throw Error('本次含图片，请选择 DeepSeek Flash。')
    const safeDays = pinnedDays(days, date, clockSlot, started)
      .filter((d) => d.date <= date && d.date >= shift(date, -21))
      .map((d) => ({
        date: d.date,
        slots: d.slots.map((s) => ({
          ...s,
          course: scrub(s.course),
          chapter: scrub(s.chapter),
          title: scrub(s.title),
          feedback: s.feedback
            ? { ...s.feedback, done: scrub(s.feedback.done), remaining: scrub(s.feedback.remaining) }
            : undefined,
        })),
      }))
    const analysis = cadence().analyze(safeDays, date)
    if (!dayOK(adjustedOn)) throw Error('临时调整的填写日期有误，请重新核对文字。')
    const fromFiles = fileWindows(
      profile,
      date,
      today,
      sources.filter((v) => v.role === 'schedule'),
    )
    const limits = windows(profile, date, today, adjust, adjustedOn, fromFiles)
    if (fromFiles.blocked.length || fromFiles.available.length) limits.timetable = fromFiles
    const pace = rhythm(profile, date, today, adjust, adjustedOn)
    Object.assign(limits, { maxSession: pace.maxSession, minBreak: pace.minBreak, maxDaily: pace.maxDaily })
    if (pace.maxSessions != null) limits.maxSessions = pace.maxSessions
    if (pace.minSession != null) limits.minSession = pace.minSession
    limits.warnings.push(...pace.warnings)
    // Merge local calendar constraints without retaining event metadata.
    for (const item of [...calendarBusy].sort((a, b) => a.start.localeCompare(b.start))) {
      if (
        !/^(?:[01][0-9]|2[0-3]):[0-5][0-9]$/.test(item.start) ||
        !/^(?:(?:[01][0-9]|2[0-3]):[0-5][0-9]|24:00)$/.test(item.end) ||
        item.start >= item.end
      )
        throw Error('日历时间无法识别，请核对日历。')
      const last = limits.blocked.at(-1)
      if (last?.label === '日历占用' && last.end >= item.start) {
        if (last.end < item.end) last.end = item.end
      } else limits.blocked.push({ start: item.start, end: item.end, label: '日历占用' })
    }
    const past = [...safeDays].sort((a, b) => b.date.localeCompare(a.date))
    const records = []
    for (const d of past.filter((x) => x.date >= shift(date, -21)))
      for (const s of d.slots) {
        if (!recorded(s) && d.date !== date) continue
        const f = s.feedback || {}
        records.push({
          日期: d.date,
          时间: s.start + '–' + s.end,
          课程: s.course,
          任务: short(s.title, 180),
          章节: short(s.chapter, 140),
          已完成: short(f.done, 750),
          未完成及原因: short(f.remaining, 750),
          自报进度百分比: f.percent ?? null,
          ...(cadence().completion(f).conflict
            ? { 核对: '仍有明确的待办，按原话继续关注，不推断已全部掌握。' }
            : {}),
          实际分钟: f.minutes ?? null,
          本日保留: d.date === date && frozen(s, after),
        })
      }
    const fixed =
      past
        .find((x) => x.date === date)
        ?.slots.filter((s) => frozen(s, after))
        .map((s) => ({ start: s.start, end: s.end, course: s.course, title: s.title })) || []
    for (const s of fixed) {
      if (limits.blocked.some((v) => s.start < v.end && s.end > v.start))
        limits.warnings.push(
          s.start + '–' + s.end + ' 的保留时段与当前占用重叠。请核对记录，未开始的固定安排可先解除固定。',
        )
    }
    const capacity = feasibility({
      date,
      after,
      days: pinnedDays(days, date, clockSlot, started),
      limits,
      fixed,
    })
    const courseSources = sources
      .filter((s) => s.role !== 'schedule')
      .map((s) => ({ ...s, label: scrub(s.label), text: scrub(s.text) }))
    const pending = analysis.unfinished.filter((t) => t.id).slice(0, 15)
    const carry = pending.map((t, i) => ({
      编号: 'U' + (i + 1),
      日期: t.date,
      课程: short(t.course, 80),
      章节: short(t.chapter, 100),
      任务: short(t.title, 135),
      上次完成比例: t.percent,
      未完成: short(t.remaining, 175),
    }))
    const evidence = [
      responseContext(days, date, adjust),
      reuse
        ? '沿用个人目录。请严格按已有课程、章节原题安排，不重建教材目录或公式，courses 返回空数组。只发送已有目录和时间资料，未重传教材正文。请勿用课表作为任务引用。'
        : '',
      '日期解释：作息写于 ' +
        (profile.anchor || today) +
        '，课程目标写于 ' +
        (profile.courseOn || today) +
        '，偏好写于 ' +
        (profile.preferredOn || today) +
        '。其中今天、明天分别以填写日为基准。临时变更写于 ' +
        adjustedOn +
        '。未带日期的长期规则延续生效。',
      Object.keys(fromFiles.anchors).length
        ? '课表中相对日期按下列选入日期解释，明确写出的实际日期优先。' + JSON.stringify(fromFiles.anchors)
        : '',
      '本机识别到的明确时间约束（可能不完整，请结合自然语言与课表补全）。必须避开禁学时段。' +
        JSON.stringify({
          可用: limits.available,
          禁学: limits.blocked,
          学习总分钟上限: limits.maxDaily,
          每日最多学习次数: limits.maxSessions,
          单段至少分钟: limits.minSession,
          单段分钟上限: limits.maxSession,
          段间最少休息分钟: limits.minBreak,
        }),
      '以下已有时段仍保留，请勿改写或重复安排，限额包含这些时段。' + JSON.stringify(fixed),
      capacity.reason
        ? '本机时间核对提示。' + capacity.reason + '请不要勉强填入任务，可继续分析课程与材料。'
        : capacity.available.length
          ? '按已过时间、固定安排及跨日休息初步扣除后的可用区间。' +
            short(JSON.stringify(capacity.available.map((v) => [v.start, v.end])), 1300)
          : '',
      '按近期反馈估计，未记录不算失败，pace 为每个实际分钟可消化的原计划分钟。' +
        short(JSON.stringify({ 说明: analysis.summary, 统计: analysis.stats }), 4800),
      '实际反馈，按日期从近到远。请根据原话理解完成程度，避免把一次性中断当作固定习惯。\n' +
        short(records.map((r) => JSON.stringify(r)).join('\n'), 12500),
      '仍需关注的任务。只有直接继续原任务时才回传对应编号。' + JSON.stringify(carry),
      profile.includeLearning
        ? '按需复习。优先处理到期和未解决的难点，自评不等于独立答对。\n' + studySummary(studyHistory)
        : '',
      '已有课程与目录，仅用于保持学习连续性。' +
        short(
          JSON.stringify(
            priorCourses.map((c) => ({
              名称: c.name,
              目标: short(c.aim, 260),
              目录: c.chapters.map((ch) => ch.title),
            })),
          ),
          reuse ? 6500 : 3500,
        ),
      '课程材料的原文标题线索，需核对全文。课表作息只能用于判断时间。\n' +
        atlas().outline(courseSources, 5500),
    ]
      .filter(Boolean)
      .join('\n\n')
    let redacted = Number(evidence.includes('[已隐藏凭据]'))
    const clean = (v) => {
      const result = scrub(v)
      if (v !== result) redacted++
      return result
    }
    const picked = sources.map((s) => ({ ...s, label: clean(s.label), text: clean(s.text) }))
    const payload = {
      kind: 'plan',
      model,
      date,
      today,
      after,
      schedule: clean(profile.schedule),
      courses: clean(profile.courses),
      preferences: clean(profile.preferences),
      adjust: clean(adjust),
      evidence: clean(short(evidence, 49500)),
      sources: picked.map(({ id, label, text, image }) => ({
        id,
        label,
        text,
        ...(image ? { image: true } : {}),
      })),
      images,
      maxTokens: profile.maxTokens,
    }
    return {
      payload,
      context: clean(
        short(
          [
            responseContext(days, date, adjust),
            analysis.summary,
            '实际进度（未填不算失败）',
            records
              .slice(0, 100)
              .map((r) => JSON.stringify(r))
              .join('\n')
              .slice(0, 32000),
            profile.includeLearning ? studySummary(studyHistory) : '',
          ]
            .filter(Boolean)
            .join('\n'),
          58000,
        ),
      ),
      analysis,
      limits,
      capacity,
      pending,
      redacted,
      reuse,
      fixed,
      adjustedOn,
      clockSlot,
      started,
      feedbackBasis: feedbackBasis(safeDays, date),
      sources: picked,
      profile: structuredClone(profile),
    }
  }
  // Some responses explicitly quote the earlier difficulty in prose but omit
  // its ID. Resolve only a unique verbatim clause within the same chapter.
  function quotedContinuation(task, pending = []) {
    const reason = task.reason || ''
    if (
      !task.chapter ||
      !/(?:昨天|昨日|上次|上回|前一天|前次|上一次)/.test(reason) ||
      /(?:跳过|暂缓|先不|不再|不接|无关|已解决|暂不|搁置|已掌握该)/.test(reason)
    )
      return null
    const match = pending.filter((t) => {
      if (!t.id || t.course !== task.course || t.chapter !== task.chapter) return false
      return (t.remaining || '').split(/[，,。；;！？!\n]/u).some((s) => {
        const quote = s.trim()
        if (quote.includes('[已隐藏凭据]') || (quote.match(/[\p{L}\p{N}]/gu) || []).length < 9) return false
        return reason.includes(quote)
      })
    })
    return match.length === 1 ? match[0] : null
  }

  function resolve(state, job, ev, after = job.payload.after) {
    const { date, adjust } = job.payload
    const previous = state.days.find((d) => d.date === date)
    const catalog = job.archiveId || uuid(),
      now = new Date().toISOString()
    const snapshots = job.reuse?.sources || job.sources
    const allowed = snapshots.filter((s) => s.role !== 'schedule')
    const validRefs = new Set(allowed.map((s) => s.id))
    const courses = atlas().normalize(job.reuse?.courses || ev.plan.courses, allowed)
    let ignored = 0,
      unverified = 0
    for (const c of courses) {
      const formulas = c.formulas.filter((f) => f.refs.length)
      ignored += c.formulas.length - formulas.length
      c.formulas = formulas
      unverified += c.chapters.filter((h) => !h.refs.length).length
      c.chapters = c.chapters.filter((h) => h.refs.length)
      for (const f of formulas)
        if (f.chapter && !c.chapters.some((ch) => ch.title === f.chapter)) f.chapter = ''
    }
    const used = new Set()
    // Keep both identities. A classroom points at the slot ID and its
    // references point at the catalog used when the lesson was first opened.
    const reserved =
      previous?.slots.filter(
        (s) => frozen(s, after, previous) || job.clockSlot === s.id || job.started?.includes(s.id),
      ) || []
    const duplicate = (item) =>
      job.program &&
      reserved.some(
        (s) =>
          s.start === item.start &&
          s.end === item.end &&
          s.course === item.course &&
          (s.chapter || '') === (item.chapter || '') &&
          s.title === item.title,
      )
    const raw = {
      ...ev.plan,
      date,
      slots: ev.plan.slots
        .filter((item) => !duplicate(item))
        .map(({ carryFrom, ...s }) => {
          const prior =
            typeof carryFrom === 'string' && /^U(?:[1-9]|1[0-5])$/.test(carryFrom)
              ? job.pending?.[Number(carryFrom.slice(1)) - 1]
              : carryFrom
                ? null
                : quotedContinuation(s, job.pending)
          const match =
            prior &&
            prior.id &&
            !used.has(prior.id) &&
            prior.course === s.course &&
            (!s.chapter || !prior.chapter || s.chapter === prior.chapter)
          if (match) used.add(prior.id)
          const chapters = courses.find((c) => c.name === s.course)?.chapters || []
          const titles = [s.chapter, ...(s.related || [])]
          const refs = job.reuse
            ? [...new Set(titles.flatMap((title) => chapters.find((ch) => ch.title === title)?.refs || []))]
            : (s.refs || []).filter((v) => validRefs.has(v))
          return { ...s, ...(match ? { carryFrom: prior.id } : {}), refs: [...refs] }
        }),
    }
    const options = {
      date,
      after,
      available: job.limits.available,
      blocked: job.limits.blocked,
      maxMinutes: job.limits.maxDaily ?? job.profile.maxMinutes,
      minSession: job.limits.minSession,
      preferLocalWindows: job.program === true,
      maxSession: job.limits.maxSession,
      maxSessions: job.limits.maxSessions,
      minBreak: job.limits.minBreak,
      days: pinnedDays(state.days, date, job.clockSlot, job.started),
    }
    if (courses.length) options.courses = courses.map((c) => c.name)
    const clean = cadence().reconcile(raw, options)
    const locked = structuredClone(reserved)
    const slots = [...locked, ...clean.slots.map((s) => ({ ...s, id: uuid(), catalog }))].sort((a, b) =>
      a.start.localeCompare(b.start),
    )
    const day = {
      id: uuid(),
      date,
      at: now,
      catalog,
      adjust,
      feedbackBasis: job.feedbackBasis,
      ...(adjust ? { adjustedOn: job.adjustedOn || job.payload.today } : {}),
      after,
      slots,
      summary: raw.summary,
      explanation: raw.explanation,
      observations: raw.observations || [],
      questions: raw.questions || [],
      warnings: [
        ...new Set([
          ...(raw.warnings || []),
          ...job.limits.warnings,
          ...(clean.warnings || []),
          ...(job.warnings || []),
        ]),
      ],
      unscheduled: clean.unscheduled || [],
      blocked: clean.blocked || raw.blocked,
      available: clean.available || raw.available,
      metadata: ev.metadata,
      analysis: job.analysis.summary,
    }
    if (previous?.pins?.length) day.pins = previous.pins.filter((id) => locked.some((s) => s.id === id))
    if (ignored) day.warnings.push('已忽略 ' + ignored + ' 条无法定位到课程原文的公式。')
    if (unverified) day.warnings.push(unverified + ' 个章节缺少课程资料依据，未加入目录。')
    if (!courses.length && state.courses.length)
      day.warnings.push('本次没有返回新的课程目录，继续保留原课程。')
    return { day, courses, sources: snapshots, catalog, profile: job.profile }
  }
  function commit(state, update) {
    const { day, courses, sources, catalog, profile } = update
    const previous = state.days.find((d) => d.date === day.date)
    if (previous) state.history.push(previous)
    state.days = [...state.days.filter((d) => d.date !== day.date), day].sort((a, b) =>
      a.date.localeCompare(b.date),
    )
    // Keep the original evidence per version, even after tomorrow's file order changes.
    let record = state.catalogs.find((c) => c.id === catalog)
    if (!record) {
      record = { id: catalog, date: day.date, courses, sources, profile }
      if (update.periodEnd) record.end = update.periodEnd
      if (update.coverage) record.coverage = update.coverage
      if (update.edition) record.edition = update.edition
      state.catalogs.push(record)
    }
    if (courses.length || !state.courses.length)
      Object.assign(state, { courses: record.courses, sources: record.sources, current: catalog })
    if (
      scrub(state.adjustments[day.date]) === day.adjust &&
      (!day.adjustedOn ||
        !state.adjustmentDates?.[day.date] ||
        state.adjustmentDates[day.date] === day.adjustedOn)
    ) {
      delete state.adjustments[day.date]
      if (state.adjustmentDates) delete state.adjustmentDates[day.date]
    }
    state.last = day.date
    return state
  }
  const api = Object.freeze({
    dayOK,
    shift,
    time,
    earliest,
    blank,
    initial,
    hasInput,
    recorded,
    frozen,
    startedSlots,
    setAdjustment,
    feasibility,
    continuous,
    feedbackBasis,
    subsequentFeedback,
    rhythm,
    fileWindows,
    windows,
    bundle,
    learning,
    previous,
    lessonPrompt,
    clarify,
    reusable,
    request,
    resolve,
    commit,
  })
  if (isNode) module.exports = api
  root.Strategy = api
})(globalThis)
