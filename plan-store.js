// A plan owns its evidence. "S1" is only meaningful inside one catalogue,
// and a frozen slot can still cite yesterday's version of the same day's plan.
;((root) => {
  'use strict'
  const strategy = () =>
    typeof module !== 'undefined' && module.exports ? require('./strategy.js') : root.Strategy
  const obj = (x) => x !== null && typeof x === 'object' && !Array.isArray(x)
  const id = (x) =>
    typeof x === 'string' && /^[a-zA-Z0-9-]{1,100}$/.test(x) && !Object.hasOwn(Object.prototype, x)
  const str = (x, n) => typeof x === 'string' && x.length <= n
  const text = (x, n) => x == null || str(x, n)
  const array = (a, max, test) => Array.isArray(a) && a.length <= max && a.every(test)
  const range = (v, min, max) => Number.isFinite(v) && v >= min && v <= max
  const day = (x) => strategy().dayOK(x)
  const optDay = (x) => x == null || x === '' || day(x)
  const stamp = (x) => str(x, 64) && day(x.slice(0, 10)) && x[10] === 'T' && Number.isFinite(Date.parse(x))
  const clock = (t, end = false) =>
    str(t, 5) && (/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(t) || (end && t === '24:00'))
  const interval = (x) =>
    obj(x) && clock(x.start) && clock(x.end, true) && x.start < x.end && text(x.label, 800)
  const unique = (rows) => new Set(rows.map((x) => x.id)).size === rows.length
  const lines = (a, n = 8000) => array(a, 5000, (t) => str(t, n))
  function expect(value, reason) {
    if (!value) throw Error('学习计划的' + reason + '有误。原始记录未被覆盖。')
  }
  // Ignore property order and optional undefined fields when comparing JSON
  // with an in-memory object produced by Strategy.resolve.
  function same(a, b) {
    if (a === b) return true
    if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((v, i) => same(v, b[i]))
    if (!obj(a) || !obj(b)) return false
    const keys = (v) => Object.keys(v).filter((k) => v[k] !== undefined)
    const ka = keys(a)
    return ka.length === keys(b).length && ka.every((k) => Object.hasOwn(b, k) && same(a[k], b[k]))
  }
  function selection(m, count) {
    return (
      obj(m) &&
      ['auto', 'full'].includes(m.scope) &&
      array(
        m.selection,
        count,
        (v) => obj(v) && id(v.id) && text(v.pictures, 2000) && text(v.range, 2000) && optDay(v.pickedOn),
      ) &&
      unique(m.selection)
    )
  }
  function profile(p) {
    expect(
      obj(p) &&
        str(p.schedule, 30000) &&
        str(p.courses, 30000) &&
        str(p.preferences, 30000) &&
        selection(p.calendar, 24) &&
        (p.calendar.readTimes == null || typeof p.calendar.readTimes === 'boolean') &&
        selection(p.materials, 50) &&
        optDay(p.anchor) &&
        optDay(p.preferredOn) &&
        optDay(p.courseOn) &&
        (p.planDays == null || (Number.isInteger(p.planDays) && range(p.planDays, 1, 90))) &&
        (p.maxMinutes == null || range(p.maxMinutes, 0, 1440)) &&
        Number.isInteger(p.maxTokens) &&
        range(p.maxTokens, 3000, 16000) &&
        typeof p.includeLearning === 'boolean',
      '作息、课程或偏好',
    )
    expect(
      array(
        p.windows,
        2000,
        (w) =>
          interval(w) &&
          ['blocked', 'available'].includes(w.type) &&
          (w.repeat === 'all' || (typeof w.repeat === 'string' && /^[0-6]$/.test(w.repeat)) || day(w.repeat)),
      ),
      '作息时间段',
    )
  }
  function draft(d) {
    expect(
      obj(d) &&
        ['time', 'courses', 'preferences'].includes(d.step) &&
        optDay(d.targetDate) &&
        obj(d.adjustments) &&
        Object.entries(d.adjustments).every(([k, v]) => day(k) && str(v, 12000)),
      '草稿或临时调整',
    )
    expect(
      d.adjustmentDates == null ||
        (obj(d.adjustmentDates) &&
          Object.entries(d.adjustmentDates).every(([k, v]) => Object.hasOwn(d.adjustments, k) && day(v))),
      '临时调整的填写日期',
    )
    profile(d.profile)
  }
  function refs(a, allowed) {
    return array(a, 9999, (s) => allowed.has(s)) && new Set(a).size === a.length
  }
  function catalogue(c) {
    expect(
      obj(c) &&
        id(c.id) &&
        day(c.date) &&
        (c.end == null ||
          (day(c.end) && c.end >= c.date && Date.parse(c.end) - Date.parse(c.date) <= 365 * 86400000)),
      '目录版本',
    )
    profile(c.profile)
    expect(
      array(
        c.sources,
        9999,
        (s) =>
          obj(s) &&
          str(s.id, 5) &&
          /^S\d{1,4}$/.test(s.id) &&
          id(s.sourceId) &&
          Number.isSafeInteger(s.page) &&
          s.page > 0 &&
          str(s.label, 500) &&
          str(s.text, 300000) &&
          !Object.hasOwn(s, 'textRef') &&
          (s.image == null || typeof s.image === 'boolean') &&
          (s.role == null || ['schedule', 'course'].includes(s.role)),
      ) && unique(c.sources),
      '资料索引',
    )
    const allowed = new Set(c.sources.filter((s) => s.role !== 'schedule').map((s) => s.id))
    expect(
      array(c.courses, 50, (k) => {
        if (
          !obj(k) ||
          !str(k.name, 200) ||
          !k.name.trim() ||
          !text(k.aim, 2400) ||
          !text(k.description, 5000)
        )
          return false
        if (
          !array(
            k.chapters,
            1000,
            (t) =>
              obj(t) &&
              str(t.title, 400) &&
              t.title.trim() &&
              text(t.summary, 5000) &&
              text(t.goal, 2000) &&
              array(t.topics, 64, (v) => str(v, 300)) &&
              refs(t.refs, allowed),
          )
        )
          return false
        const titles = new Set(k.chapters.map((t) => t.title))
        return array(
          k.formulas,
          6000,
          (f) =>
            obj(f) &&
            str(f.latex, 6000) &&
            f.latex.trim() &&
            text(f.name, 300) &&
            text(f.meaning, 3000) &&
            text(f.conditions, 2200) &&
            (!f.chapter || titles.has(f.chapter)) &&
            refs(f.refs, allowed),
        )
      }),
      '课程、公式或出处',
    )
    return { date: c.date, end: c.end || c.date, allowed }
  }
  function feedback(f) {
    return (
      f == null ||
      (obj(f) &&
        text(f.done, 12000) &&
        text(f.remaining, 12000) &&
        (f.percent == null || range(f.percent, 0, 100)) &&
        (f.minutes == null || range(f.minutes, 0, 1440)) &&
        (f.at == null || stamp(f.at)))
    )
  }
  function task(s, allowed) {
    return (
      interval(s) &&
      str(s.course, 200) &&
      s.course.trim() &&
      str(s.title, 400) &&
      s.title.trim() &&
      text(s.chapter, 400) &&
      (s.related == null || array(s.related, 1000, (v) => str(v, 400))) &&
      text(s.method, 2000) &&
      text(s.reason, 2000) &&
      text(s.goal, 2000) &&
      (!s.carryFrom || id(s.carryFrom)) &&
      text(s.issue, 1000) &&
      refs(s.refs, allowed) &&
      feedback(s.feedback)
    )
  }
  function metadata(m) {
    return (
      m == null ||
      (obj(m) &&
        str(m.model, 160) &&
        (m.cny == null || Number.isFinite(m.cny)) &&
        (m.usage == null ||
          (obj(m.usage) &&
            ['input', 'output'].every((k) => Number.isSafeInteger(m.usage[k]) && m.usage[k] >= 0))))
    )
  }
  function validate(p) {
    draft(p)
    expect(p.drafts == null || Array.isArray(p.drafts), '其他草稿')
    for (const extra of p.drafts || []) draft(extra)
    expect(
      Array.isArray(p.catalogs) && Array.isArray(p.days) && Array.isArray(p.history) && optDay(p.last),
      '版本列表',
    )
    const catalogs = new Map()
    const covers = (row, date) => !!row && row.date <= date && date <= row.end
    for (const c of p.catalogs) {
      const evidence = catalogue(c)
      expect(!catalogs.has(c.id), '目录编号')
      catalogs.set(c.id, evidence)
    }
    const current = p.catalogs.find((c) => c.id === p.current)
    expect(
      current
        ? same(current.courses, p.courses) && same(current.sources, p.sources)
        : !p.current && !p.catalogs.length && same(p.courses, []) && same(p.sources, []),
      '当前课程目录与资料对应关系',
    )
    const dates = new Set(),
      ids = new Set(),
      slotKeys = new Map()
    for (const active of [true, false])
      for (const d of active ? p.days : p.history) {
        expect(
          obj(d) &&
            id(d.id) &&
            !ids.has(d.id) &&
            day(d.date) &&
            (d.period == null ||
              (day(d.period.start) &&
                day(d.period.end) &&
                d.period.start <= d.date &&
                d.period.end >= d.date &&
                Date.parse(d.period.end) - Date.parse(d.period.start) < 90 * 86400000)) &&
            (!active || !dates.has(d.date)) &&
            stamp(d.at) &&
            covers(catalogs.get(d.catalog), d.date) &&
            clock(d.after, true) &&
            text(d.adjust, 12000) &&
            optDay(d.adjustedOn) &&
            text(d.summary, 5000) &&
            text(d.explanation, 8000) &&
            text(d.analysis, 8000) &&
            metadata(d.metadata),
          '日期、时间或版本',
        )
        expect(
          d.feedbackBasis == null ||
            array(
              d.feedbackBasis,
              30240,
              (f) => obj(f) && day(f.date) && f.date < d.date && clock(f.start) && stamp(f.at),
            ),
          '复盘依据时间',
        )
        ids.add(d.id)
        if (active) dates.add(d.date)
        expect(
          lines(d.warnings) &&
            lines(d.questions) &&
            lines(d.observations) &&
            array(d.available, 2000, interval) &&
            array(d.blocked, 2000, interval) &&
            array(d.unscheduled, 500, (s) => task(s, catalogs.get(d.catalog).allowed)),
          '时间窗口或未排入的任务',
        )
        let end = '00:00'
        expect(Array.isArray(d.slots) && d.slots.length <= 1440, '任务数量')
        const seen = new Set()
        for (const s of d.slots) {
          const c = catalogs.get(s?.catalog)
          expect(
            obj(s) &&
              id(s.id) &&
              !seen.has(s.id) &&
              covers(c, d.date) &&
              task(s, c.allowed) &&
              s.start >= end,
            '时段、资料引用或学习反馈',
          )
          seen.add(s.id)
          end = s.end
          const { feedback: ignored, ...identity } = s
          expect(!slotKeys.has(s.id) || same(slotKeys.get(s.id), identity), '跨版本保留的任务')
          slotKeys.set(s.id, identity)
        }
        if (d.pins != null) {
          expect(
            array(d.pins, 1440, (x) => id(x) && seen.has(x)) && new Set(d.pins).size === d.pins.length,
            '固定的学习时段',
          )
        }
      }
    expect(!p.last || dates.has(p.last), '最近一天')
    return p
  }
  // Change document identities, never the original citation numbers or text.
  function remap(p, docs) {
    const seen = new Set()
    for (const v of [p, ...p.catalogs, ...(p.drafts || [])]) {
      for (const m of [v.profile.calendar, v.profile.materials])
        for (const item of m.selection) {
          if (!seen.has(item) && docs.has(item.id)) item.id = docs.get(item.id)
          seen.add(item)
        }
      for (const s of v.sources || []) {
        if (!seen.has(s) && docs.has(s.sourceId)) s.sourceId = docs.get(s.sourceId)
        seen.add(s)
      }
    }
    return p
  }

  // A student's course may cite exactly the same page for hundreds of days.
  // Only immutable source text is shared. Keep page, file, role, image flag and
  // S-number on each occurrence so attribution never crosses plan versions.
  const poolFormat = 'source-text-v1',
    minimum = 256
  const volumeLimit = 512 * 1024 * 1024,
    referenceLimit = 1000000
  function* sourceGroups(book) {
    yield book.planner.sources
    for (const c of book.planner.catalogs) yield c.sources
    for (const s of book.spaces) for (const r of s.runs) yield r.sources
  }
  function mapSources(book, transform) {
    const p = book?.planner
    expect(obj(p) && Array.isArray(p.catalogs) && Array.isArray(book.spaces), '共享原文结构')
    const row = (r) => {
      expect(obj(r) && Array.isArray(r.sources) && r.sources.length <= 9999, '共享原文列表')
      return { ...r, sources: r.sources.map(transform) }
    }
    const spaces = book.spaces.map((s) => {
      expect(obj(s) && Array.isArray(s.runs), '研习版本列表')
      return { ...s, runs: s.runs.map(row) }
    })
    return { ...book, spaces, planner: { ...row(p), catalogs: p.catalogs.map(row) } }
  }
  function pack(data) {
    const counts = new Map()
    for (const group of sourceGroups(data))
      for (const { text } of group) {
        if (text.length >= minimum) counts.set(text, (counts.get(text) || 0) + 1)
      }
    const texts = [],
      index = new Map()
    let volume = 0,
      references = 0
    for (const [text, count] of counts) {
      if (count < 2) continue
      // Always emit a readable archive even for unusually large local books.
      if (count + references > referenceLimit || volume + text.length * count > volumeLimit) continue
      volume += text.length * count
      references += count
      index.set(text, texts.length)
      texts.push(text)
    }
    if (!texts.length) return { data }
    const compact = mapSources(data, (source) => {
      const textRef = index.get(source.text)
      if (textRef === undefined) return source
      const { text, ...rest } = source
      return { ...rest, textRef }
    })
    return { data: compact, textPool: { format: poolFormat, texts } }
  }
  function unpack(envelope) {
    if (!Object.hasOwn(envelope, 'textPool')) return envelope.data
    const pool = envelope.textPool
    expect(
      obj(pool) &&
        pool.format === poolFormat &&
        Object.keys(pool).length === 2 &&
        array(pool.texts, referenceLimit / 2, (t) => str(t, 300000) && t.length >= minimum) &&
        pool.texts.length &&
        new Set(pool.texts).size === pool.texts.length,
      '共享原文表',
    )
    const uses = new Uint32Array(pool.texts.length)
    let volume = 0,
      references = 0
    const data = mapSources(envelope.data, (source) => {
      expect(obj(source), '资料片段')
      if (!Object.hasOwn(source, 'textRef')) return source
      const { textRef, ...rest } = source
      expect(
        !Object.hasOwn(source, 'text') &&
          Number.isSafeInteger(textRef) &&
          textRef >= 0 &&
          textRef < pool.texts.length,
        '共享原文编号',
      )
      const text = pool.texts[textRef]
      volume += text.length
      references++
      expect(volume <= volumeLimit && references <= referenceLimit, '共享原文引用总量')
      uses[textRef]++
      return { ...rest, text }
    })
    expect(
      uses.every((n) => n >= 2),
      '共享原文使用次数',
    )
    return data
  }
  // Cloning a year's full text before packing can multiply the book size
  // during restore. Keep strings referenced in the pool until after cloning.
  function cloneBook(book) {
    return unpack(structuredClone(pack(book)))
  }
  // Reusing the same backup must recover the same copy identifiers, even if
  // the user has edited the local plan since that backup was created.
  function assign(record, index, reserved) {
    const old = record.id
    for (let n = 0; ; n++) {
      const key = n ? ('copy-' + n + '-' + old).slice(0, 100) : old
      const current = index.get(key)
      if (current && same({ ...record, id: key }, current)) return { key, add: false }
      if (!current && (!n || !reserved.has(key))) {
        record.id = key
        index.set(key, record)
        return { key, add: true }
      }
    }
  }
  function merge(local, imported, slotMap = new Map()) {
    validate(local)
    validate(imported)
    const result = cloneBook({ planner: local, spaces: [] }).planner
    const incoming = cloneBook({ planner: imported, spaces: [] }).planner
    const catalogs = new Map(result.catalogs.map((c) => [c.id, c]))
    const reserved = new Set(incoming.catalogs.map((c) => c.id)),
      renamed = new Map()
    for (const c of incoming.catalogs) {
      const old = c.id,
        { key, add } = assign(c, catalogs, reserved)
      renamed.set(old, key)
      if (add) result.catalogs.push(c)
    }
    const localDays = [...result.days, ...result.history],
      remoteDays = [...incoming.days, ...incoming.history]
    const days = new Map(localDays.map((d) => [d.id, d])),
      dayIds = new Set(remoteDays.map((d) => d.id))
    const dates = new Set(result.days.map((d) => d.date))
    const identity = ({ feedback, ...s }) => s
    const slots = new Map(localDays.flatMap((d) => d.slots.map((s) => [s.id, identity(s)])))
    const slotIds = new Set(remoteDays.flatMap((d) => d.slots.map((s) => s.id)))
    const wasActive = new Set(incoming.days)
    for (const d of remoteDays.sort((a, b) => a.date.localeCompare(b.date))) {
      d.catalog = renamed.get(d.catalog)
      // IndexedDB preserves shared references while JSON does not. A frozen
      // slot can occur by reference in both a day and its older revisions.
      d.slots = d.slots.map((s) => ({ ...s }))
      for (const s of d.slots) {
        s.catalog = renamed.get(s.catalog)
        if (s.carryFrom && slotMap.has(s.carryFrom)) s.carryFrom = slotMap.get(s.carryFrom)
        const { key } = assign(identity(s), slots, slotIds)
        if (key !== s.id) slotMap.set(s.id, key)
        s.id = key
      }
      if (d.pins) d.pins = d.pins.map((id) => slotMap.get(id) || id)
      if (!assign(d, days, dayIds).add) continue
      if (wasActive.has(d) && !dates.has(d.date)) {
        result.days.push(d)
        dates.add(d.date)
      } else result.history.push(d)
    }
    result.days.sort((a, b) => a.date.localeCompare(b.date))
    if ((!result.current || !result.courses.length) && incoming.current) {
      result.current = renamed.get(incoming.current)
      const { courses, sources } = catalogs.get(result.current)
      Object.assign(result, { courses, sources })
    }
    if (!result.last && incoming.last) result.last = incoming.last
    const snapshot = ({ profile, step, targetDate, adjustments, adjustmentDates }) => ({
      profile,
      step,
      targetDate,
      adjustments,
      adjustmentDates,
    })
    const blank = strategy().initial()
    // Navigating the setup steps, or opening today's date picker, does not
    // constitute a competing profile on an otherwise empty device.
    const unused = (p) =>
      same(p.profile, blank.profile) && !Object.keys(p.adjustments).length && !p.days.length
    const drafts = [...(result.drafts || []), ...(incoming.drafts || [])]
    if (unused(local)) Object.assign(result, snapshot(incoming))
    else if (!unused(incoming) && !same(snapshot(result), snapshot(incoming))) drafts.push(snapshot(incoming))
    // Keep each adjustment bound to the date of its own wording. A local
    // legacy draft with no anchor must never acquire an imported draft's anchor.
    for (const [key, date] of Object.entries(incoming.adjustmentDates || {})) {
      if (!Object.hasOwn(result.adjustments, key)) (result.adjustmentDates ??= {})[key] = date
    }
    result.adjustments = { ...incoming.adjustments, ...result.adjustments }
    if (drafts.length) {
      result.drafts = []
      for (const d of drafts)
        if (!same(d, snapshot(result)) && !result.drafts.some((v) => same(v, d))) result.drafts.push(d)
    }
    return validate(result)
  }
  const api = Object.freeze({ validate, remap, merge, same, pack, unpack, cloneBook })
  if (typeof module !== 'undefined' && module.exports) module.exports = api
  root.PlanStore = api
})(globalThis)
