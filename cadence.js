// Calendar arithmetic is independent of the machine's timezone. Times are local
// wall-clock minutes and all intervals are half-open [start,end).
;(function (root) {
  'use strict'
  const dayMs = 86400000
  const str = (s, len = 160) => (typeof s === 'string' ? s.trim().slice(0, len) : '')
  const num = (n, lo, hi) => (Number.isFinite(n) && n >= lo && n <= hi ? n : null)
  const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n))
  const list = (a) => (Array.isArray(a) ? a : [])
  const object = (a) => a !== null && typeof a === 'object' && !Array.isArray(a)
  const dateAt = (d) => new Date(d * dayMs).toISOString().slice(0, 10)
  function ordinal(s, required = false) {
    if (typeof s === 'string' && /^\d{4}-\d\d-\d\d$/.test(s)) {
      const t = Date.parse(s + 'T00:00:00Z') / dayMs
      if (Number.isInteger(t) && dateAt(t) === s) return t
    }
    if (required) throw new Error('日期必须是有效的 YYYY-MM-DD。')
    return null
  }
  function minutes(s, end = false) {
    const match = /^([01]?\d|2[0-4]):([0-5]\d)$/.exec(str(s, 20).replace('：', ':'))
    if (!match) return null
    const v = +match[1] * 60 + +match[2]
    return v < 1440 || (end && v === 1440) ? v : null
  }
  const hhmm = (m) => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0')
  const windowOf = (a, b, label = '') => ({ start: hhmm(a), end: hhmm(b), label })
  const fmt = (v, d = 1) => (v === null ? null : +v.toFixed(d))
  const clean = (s) =>
    str(s, 240)
      .normalize('NFKC')
      .toLowerCase()
      .replace(/[\s，,。；;：:、·]+/g, '')
  const periodAt = (n) =>
    n === null
      ? '未记时段'
      : n < 360
        ? '凌晨'
        : n < 720
          ? '上午'
          : n < 1080
            ? '下午'
            : n < 1320
              ? '晚上'
              : '深夜'
  const feedback = (f) => {
    if (!object(f)) return null
    const done = str(f.done, 150),
      remaining = str(f.remaining, 180)
    const percent = num(f.percent, 0, 100),
      actual = num(f.minutes, 0, 1440)
    return done || remaining || percent !== null || actual !== null
      ? { done, remaining, percent, minutes: actual, at: str(f.at, 45) }
      : null
  }
  function bucket() {
    return { records: 0, scored: 0, weights: 0, total: 0, paceSamples: 0, speedWeight: 0, logSpeed: 0 }
  }
  function observe(b, f, duration, w) {
    b.records++
    if (f.percent === null) return
    b.scored++
    b.weights += w
    b.total += f.percent * w
    if (f.minutes > 0 && duration > 0 && f.percent > 0) {
      // Compare completed workload with elapsed time. Limit the influence of a
      // single implausibly short or long self-report on the geometric mean.
      b.logSpeed += w * Math.log(clamp((duration * f.percent) / (100 * f.minutes), 0.2, 5))
      b.speedWeight += w
      b.paceSamples++
    }
  }
  function aggregate(b, prior = null) {
    const shrink = prior === null ? 0 : 3
    const accuracy = b.scored
      ? (b.total + shrink * (prior ? prior.total / prior.weights : 0)) / (b.weights + shrink)
      : null
    const log = b.paceSamples
      ? (b.logSpeed + shrink * (prior ? prior.logSpeed / prior.speedWeight : 0)) / (b.speedWeight + shrink)
      : null
    return {
      records: b.records,
      scored: b.scored,
      completion: fmt(accuracy),
      paceSamples: b.paceSamples,
      pace: log === null ? null : fmt(Math.exp(log), 2),
    }
  }
  function getGroup(groups, key) {
    if (!groups.has(key)) groups.set(key, bucket())
    return groups.get(key)
  }
  const taskTitle = (title) =>
    clean(title)
      .replace(
        /^(?:(?:继续完成|接着完成|继续|续做|补做|接着|补完|补上|遗留|未完成|昨天的|昨日的|上次的|剩余的?|补学)[\-—·]*)+/,
        '',
      )
      .replace(/(?:\((?:继续|续|未完成|补做)\)|未完部分|剩余部分)$/, '') || clean(title)
  const taskKey = (s) => JSON.stringify([clean(s.course), clean(s.chapter), taskTitle(s.title)])
  // "没有剩余任务" closes a chain, while "没有做第三题" is substantive.
  // Keep the pattern anchored. Free text is never converted into a score.
  const statement = (t) => clean(t).replace(/[.!?…]+$/, '')
  const allDone = (t) =>
    /^(?:我)?(?:都|全|全部|均|全都|已|已经|完全|顺利|按时|按计划|如期|任务){0,5}(?:完成|做完|学完|写完|解决)(?:了|啦|完毕)?$/.test(
      statement(t),
    )
  const isNone = (t) =>
    allDone(t) ||
    /^(?:0|[-—]+|(?:已经|已|暂时|暂|目前|现在)?(?:无|没有|没)(?:任何|其他|别的|了)?(?:剩余|剩下|遗留|未完成|需补|待办|待补|没完成)?(?:的)?(?:任务|项目|内容|部分|问题|项|事项|题目|题|东西)?(?:了|啦)?)$/.test(
      statement(t),
    )
  const explicitDone = (f) =>
    f.remaining && !isNone(f.remaining)
      ? false
      : f.percent === 100 || (f.percent === null && (allDone(f.done) || !!f.remaining))

  // Use one definition for both the visible status and the next plan's backlog.
  function completion(value) {
    const f = feedback(value)
    if (!f) return { closed: false, conflict: false }
    const closed = explicitDone(f)
    return { closed, conflict: !closed && f.percent === 100 }
  }
  function finishNote(value) {
    if (!completion(value).conflict) return null
    const before = String(value.done || '')
    const next = before + (before ? '\n' : '') + '已补完（原待办）「' + value.remaining + '」'
    return next.length <= 12000 ? next : null
  }
  function analyze(days, targetDate) {
    const today = ordinal(targetDate, true),
      begin = today - 21
    const events = new Map()
    for (const d of list(days)) {
      const day = ordinal(d?.date)
      if (day === null || day >= today || day < begin) continue
      for (const s of list(d.slots)) {
        const f = feedback(s?.feedback)
        if (!f) continue // Missing or timestamp-only feedback is not a zero.
        const id = str(s.id, 120),
          key = taskKey(s)
        const eventKey = JSON.stringify([day, id || key, id ? '' : s.start, id ? '' : s.end])
        const old = events.get(eventKey)
        if (old && (Date.parse(old.f.at) || 0) > (Date.parse(f.at) || 0)) continue
        events.set(eventKey, { day, s, f, id, key, start: minutes(s.start), end: minutes(s.end, true) })
      }
    }
    const all = bucket(),
      courseStats = new Map(),
      periodStats = new Map(),
      chains = new Map()
    const aliases = new Map(),
      seenReports = new Set()
    let invalidLinks = 0
    for (const { s, f, id, key, day, start, end } of [...events.values()].sort(
      (a, b) =>
        a.day - b.day ||
        (a.start ?? 1440) - (b.start ?? 1440) ||
        (Date.parse(a.f.at) || 0) - (Date.parse(b.f.at) || 0),
    )) {
      if (f.at) {
        const stamp = JSON.stringify([day, start, end, key, f])
        if (seenReports.has(stamp)) continue
        seenReports.add(stamp)
      }
      const course = str(s.course, 80) || '未标注课程'
      const planned = start !== null && end !== null && end > start ? end - start : null
      const weight = 2 ** (-(today - day - 1) / 7)
      for (const b of [all, getGroup(courseStats, course), getGroup(periodStats, periodAt(start))])
        observe(b, f, planned, weight)
      if (!str(s.title)) continue
      // A reference may rename a continuing task, but not close an unrelated
      // chapter or reuse the ID of an already-completed occurrence. Symbols
      // separate distinct cycles even if their user-visible titles are equal.
      const byId = (k) => JSON.stringify([clean(s.course), k])
      const active = (lookup) => {
        const token = aliases.get(lookup)
        return chains.has(token) ? token : null
      }
      const from = [s.carryFrom, s.previousId, s.parentId, s.originId].map((v) => str(v, 120)).find(Boolean)
      const legacy = str(s.sourceId, 120)
      const linked = from
        ? active(byId(from))
        : legacy && !/^S\d+$/.test(legacy)
          ? active(byId(legacy))
          : null
      const named = active('task:' + key)
      const chapter = str(s.chapter, 100)
      const priorChapter = chains.get(linked)?.chapter
      const validLink =
        linked &&
        (!chapter || !priorChapter || clean(chapter) === clean(priorChapter)) &&
        (!named || named === linked)
      const conflict = from && !validLink
      if (conflict) invalidLinks++
      const base = validLink ? linked : named || Symbol()
      if (explicitDone(f)) {
        if (!conflict) chains.delete(base)
        continue
      }
      const pending = f.remaining && !isNone(f.remaining) ? f.remaining : ''
      if (!pending && f.percent === null) continue
      aliases.set('task:' + key, base)
      if (id) aliases.set(byId(id), base)
      const previous = chains.get(base)
      chains.set(base, {
        id,
        date: dateAt(day),
        firstDate: previous?.firstDate || dateAt(day),
        attempts: (previous?.attempts || 0) + 1,
        course,
        chapter: chapter || previous?.chapter || '',
        title: str(s.title, 160),
        done: f.done,
        remaining: pending || previous?.remaining || '',
        percent: f.percent,
        plannedMinutes: planned,
        actualMinutes: f.minutes,
      })
    }
    const byCourse = [...courseStats]
      .map(([course, b]) => ({ course, ...aggregate(b, all) }))
      .sort((a, b) => b.records - a.records)
    const byTime = [...periodStats].map(([period, b]) => ({ period, ...aggregate(b, all) }))
    const rank = byTime
      .filter((r) => r.period !== '未记时段' && r.scored >= 2)
      .sort((a, b) => b.completion - a.completion)
    const preferredPeriod =
      rank.length > 1 && rank[0].completion - rank[1].completion >= 5 ? rank[0].period : null
    const overall = aggregate(all)
    const stats = { windowDays: 21, halfLifeDays: 7, overall, byCourse, byTime, preferredPeriod }
    const unfinished = [...chains.values()].sort((a, b) => b.date.localeCompare(a.date))
    const parts = [
      all.records
        ? '过去 21 天有 ' + all.records + ' 条学习反馈，未填写的时段不计入。'
        : '过去 21 天还没有有效反馈，暂不推断学习速度或偏好。',
    ]
    if (all.scored)
      parts.push(all.scored + ' 条记录填写了完成比例，近期加权完成度为 ' + overall.completion + '%。')
    else if (all.records) parts.push('尚无明确的完成比例，文字反馈单独保留。')
    if (overall.pace !== null)
      parts.push(
        '按 ' +
          overall.paceSamples +
          ' 条进度和耗时都大于零的记录估计，实际速度约为计划的 ' +
          overall.pace +
          ' 倍。',
      )
    const scored = byCourse.filter((c) => c.scored).slice(0, 3)
    if (scored.length)
      parts.push(
        '分课程估计为' +
          scored.map((c) => c.course + ' ' + c.completion + '%（' + c.scored + ' 条）').join('、') +
          '。',
      )
    if (preferredPeriod) parts.push('已有记录中，' + preferredPeriod + '完成度相对较高，适合优先尝试。')
    else if (all.records) parts.push('现有记录不足以区分更合适的时段。')
    if (all.scored) parts.push('越近的反馈权重越高，分组样本少时更参考整体表现。')
    if (unfinished.length) parts.push('合并重复记录后，有 ' + unfinished.length + ' 项明确未完成的任务。')
    if (invalidLinks)
      parts.push('有 ' + invalidLinks + ' 条续学引用和最近 21 天的待补任务不一致，未据此标记其他任务为完成。')
    return { summary: parts.join(''), stats, unfinished }
  }

  // Interval operations keep start inclusive and end exclusive. Only effective
  // availability is returned, never a broad union of conflicting constraints.
  const joinLabel = (...items) => [...new Set(items.filter(Boolean))].join('、').slice(0, 120)
  function merge(intervals) {
    const out = []
    for (const [a, b, label] of [...intervals].sort((p, q) => p[0] - q[0] || p[1] - q[1])) {
      if (a >= b) continue
      const prev = out.at(-1)
      if (prev && a <= prev[1]) {
        prev[1] = Math.max(prev[1], b)
        prev[2] = joinLabel(prev[2], label)
      } else out.push([a, b, label || ''])
    }
    return out
  }
  // Preserve reasons on exactly the minutes they cover. Coincident local and
  // remote labels may both matter; neighbouring periods need not have the same cause.
  function labelled(intervals) {
    const points = new Map(),
      active = new Map(),
      out = []
    intervals.forEach(([a, b, tag], i) => {
      if (a >= b) return
      for (const [m, enter] of [
        [a, true],
        [b, false],
      ]) {
        if (!points.has(m)) points.set(m, [])
        points.get(m).push([i, enter, tag])
      }
    })
    let last = 0
    for (const t of [...points.keys()].sort((a, b) => a - b)) {
      if (active.size && t > last) {
        const label = joinLabel(...active.values())
        const prev = out.at(-1)
        if (prev && prev[1] === last && prev[2] === label) prev[1] = t
        else out.push([last, t, label])
      }
      for (const [i, enter, tag] of points.get(t))
        if (enter) active.set(i, tag)
        else active.delete(i)
      last = t
    }
    return out
  }
  function intersect(A, B) {
    const out = []
    let i = 0,
      j = 0
    while (i < A.length && j < B.length) {
      const [a, b, c] = A[i],
        [l, r, d] = B[j]
      if (a < r && b > l) out.push([Math.max(a, l), Math.min(b, r), joinLabel(c, d)])
      if (b <= r) i++
      else j++
    }
    return out
  }
  function subtract(A, B) {
    const out = []
    for (const [lo, hi, label] of A) {
      let p = lo
      for (const [a, b] of B) {
        if (b <= p) continue
        if (a >= hi) break
        if (a > p) out.push([p, a, label])
        p = Math.max(p, b)
        if (p >= hi) break
      }
      if (p < hi) out.push([p, hi, label])
    }
    return out
  }
  const windows = (iv) => iv.map((t) => windowOf(...t))

  // Only explicit times with an identifiable purpose become hard constraints.
  const digitsCN = '零一二三四五六七八九'
  function chinese(s) {
    if (/^\d+$/.test(s)) return Number(s)
    s = s.replace(/两/g, '二').replace(/〇/g, '零')
    const digit = (c) => digitsCN.indexOf(c)
    if (s.includes('十')) {
      const p = s.split('十')
      if (p.length !== 2 || p[0].length > 1 || p[1].length > 1) return NaN
      return (p[0] ? digit(p[0]) : 1) * 10 + (p[1] ? digit(p[1]) : 0)
    }
    return [...s].reduce((a, c) => a * 10 + digit(c), 0)
  }
  const numberText = '(?:[0-9]{1,2}|[零〇一二两三四五六七八九十]{1,3})'
  const parts = '凌晨|半夜|午夜|清晨|早上|早晨|上午|中午|午后|下午|傍晚|晚上|晚间|夜里|夜间|白天|日间'
  const periodWord = new RegExp(parts)
  const periodChange = new RegExp('(?:但是?|不过|然而|可是)(?=我?(?:' + parts + '))', 'g')
  // In “九点一起学习”, 一 belongs to the verb phrase, not the minute.
  const clockText =
    '(?:' +
    parts +
    ')?' +
    numberText +
    '(?::[0-9]{1,2}|[点时](?:整|半|一刻|三刻|' +
    numberText +
    '(?:分|(?!起|共|直|定|般|边|个|门|节|轮|次|会)))?)?'
  const clockPattern = new RegExp(
    '^(' + parts + ')?(' + numberText + ')(?::([0-9]{1,2})|[点时](整|半|一刻|三刻|' + numberText + '分?)?)?$',
  )
  // A period may be separated from its clock by “我只有”, “可以从”, etc.
  // A new period overrides the shorthand inherited from the previous range.
  const meridian = new RegExp(
    '(' +
      parts +
      ')(?:我们?|本人|我这边|这边|只有|只能|只|都|也|就|会|能|可以|想|要|得|打算|准备|安排|有空|在|从|:){0,6}$',
  )
  // Use a meal to disambiguate a clock written directly beside it. A meal
  // without clocks has no implicit start, duration or daily recurrence.
  function mealPeriod(before, after) {
    const meal =
      /([早午晚])(?:饭|餐|(?<=午)[休睡])(?:时间|时段)?(?:是|为|:|从|在)?$/.exec(before) ||
      /^(?:我|要|去|吃|留给|留作|安排|是|为|的){0,3}([早午晚])(?:饭|餐|(?<=午)[休睡])(?![前后]|[之以][前后])/.exec(
        after,
      )
    return meal && { 早: '早上', 午: '中午', 晚: '晚上' }[meal[1]]
  }
  function parseClock(
    raw,
    { inherit = '', spoken = '', anchor = null, next = false, qualified = false, spanStart = false } = {},
  ) {
    const m = clockPattern.exec(raw)
    if (!m) return null
    const explicit = m[1] || spoken
    let part = explicit || inherit
    const h = chinese(m[2]),
      suffix = m[4]?.replace(/分$/, '')
    const extra = m[3]
      ? Number(m[3])
      : !suffix || suffix === '整'
        ? 0
        : suffix === '半'
          ? 30
          : suffix === '一刻'
            ? 15
            : suffix === '三刻'
              ? 45
              : chinese(suffix)
    if (!Number.isInteger(h) || !Number.isInteger(extra) || extra > 59 || h > 24 || (h === 24 && extra !== 0))
      return null
    const full = !!m[3] && m[2].length === 2 && m[2][0] === '0'
    if (!explicit && (next || (full && !qualified) || h > 12)) part = ''
    let hour = h
    if (h <= 12) {
      if (/^(下午|午后|傍晚|晚上|晚间|夜里|夜间)$/.test(part)) {
        if (h > 0 && h < 12) {
          const late = /^(晚上|晚间|夜里|夜间)$/.test(part)
          if (!(
            late &&
            ((h <= 5 && (anchor >= 18 * 60 || /夜里|夜间/.test(part))) ||
              (!explicit && anchor >= 21 * 60 && h <= 9))
          ))
            hour += 12
        } else if (h === 12 && /晚|夜/.test(part)) hour = anchor !== null && extra > 0 ? 0 : 24
      } else if (part === '中午' && h >= 1 && h <= 6) hour += 12
      else if (/^(白天|日间)$/.test(part) && h >= 1 && h <= 5) hour += 12
      else if (/^(凌晨|半夜|午夜)$/.test(part) && h === 12) hour = 0
      if (
        !explicit &&
        !next &&
        !full &&
        anchor !== null &&
        anchor >= 11 * 60 &&
        anchor < 18 * 60 &&
        hour > 0 &&
        hour <= 9 &&
        hour * 60 + extra < anchor
      )
        hour += 12
    }
    // In "周一晚上十二点半到七点", both endpoints are on Tuesday.
    // Keep a literal 24:00 invalid as a start, as required by the wire format.
    const rollover = spanStart && h === 12 && hour === 24
    if (rollover) {
      hour = 0
      part = '凌晨'
    }
    if (hour === 24 && extra !== 0) return null
    const minute = hour * 60 + extra
    return {
      minute,
      part: part || (h >= 13 && h <= 17 ? '下午' : h >= 18 && h <= 23 ? '晚上' : ''),
      explicit,
      qualified: !!explicit && h <= 12,
      rollover,
      clock: /[时点:]/.test(raw),
    }
  }
  // An unqualified “2 点” could mean 02:00 or 14:00. Keep the actual
  // sentence for the cloud request and ask for precision, never force a night.
  const unclearEarly = (clock, raw, context) =>
    !clock.part &&
    clock.minute >= 60 &&
    clock.minute < 360 &&
    !/^(?:0[1-5]|[1-5]:)/.test(raw) &&
    !/凌晨|清晨|半夜|夜班|睡觉|睡眠|熬夜/.test(context)
  const WD = '一二三四五六日'
  const weekday = (day) => (((day + 3) % 7) + 7) % 7
  const wd = (s) => WD.indexOf(s.replace(/天/, '日'))
  const weekdayToken =
    '(?:本|这|下下|下|上)?周(?:[一二三四五六日天](?:至|到|~|-)(?:周)?[一二三四五六日天]|[一二三四五六日天末])'
  const calendarDay =
    '(?:\\d{4}[-/]\\d{1,2}[-/]\\d{1,2}|(?:\\d{4}年)?' + numberText + '月' + numberText + '[日号])'
  const relativeDay = '(?:今天|明天|次日|大后天|后天|昨天|前天)'
  const namedDay = '(?:本|这|下下|下|上)?周[一二三四五六日天末]'
  const connector = '(?:(?:开始|起)?(?:一直)?(?:到|至|~|—|–|-|→))'
  const abbreviatedRange = new RegExp(
    '(' +
      numberText +
      '月' +
      numberText +
      ')(?=' +
      connector +
      '(?:' +
      numberText +
      '月)?' +
      numberText +
      '[日号])',
    'g',
  )
  const calendarRange = calendarDay + connector + '(?:' + calendarDay + '|' + numberText + '[日号])'
  const relativeRange = relativeDay + connector + relativeDay
  const weekdayRange = namedDay + connector + namedDay
  // Match an inclusive date range before either endpoint. Without this,
  // “12月22日至12月24日全天休息” applies only to its last date.
  const dateText =
    '(?:' +
    [
      calendarRange,
      relativeRange,
      weekdayRange,
      calendarDay,
      relativeDay,
      '每天',
      '工作日',
      weekdayToken,
    ].join('|') +
    ')'
  const datePair = new RegExp(
    '^(' + calendarDay + ')' + connector + '(' + calendarDay + '|' + numberText + '[日号])$',
  )
  const relativePair = new RegExp('^(' + relativeDay + ')' + connector + '(' + relativeDay + ')$')
  const weekdayPair = new RegExp('^(' + namedDay + ')' + connector + '(' + namedDay + ')$')
  const offsets = { 今天: 0, 明天: 1, 次日: 1, 后天: 2, 大后天: 3, 昨天: -1, 前天: -2 }
  const weekOffsets = { 上: -1, 本: 0, 这: 0, 下: 1, 下下: 2 }
  function calendarBounds(left, right, target) {
    const parts = (s) =>
      s
        .replace(/[日号]$/, '')
        .split(/[年月/-]/)
        .map(chinese)
    const a = parts(left),
      b = parts(right)
    const first = a.at(-2),
      last = b.at(-2) ?? first
    const rolls = first > last ? 1 : 0
    const [year, month] = dateAt(target).split('-').map(Number)
    const y0 = a.length === 3 ? a[0] : b.length === 3 ? b[0] - rolls : year - (rolls && month <= last ? 1 : 0)
    const y1 = b.length === 3 ? b[0] : y0 + rolls
    const day = (y, m, n) => ordinal(y + '-' + String(m).padStart(2, '0') + '-' + String(n).padStart(2, '0'))
    return [day(y0, first, a.at(-1)), day(y1, last, b.at(-1))]
  }
  function matchesDate(token, d, base) {
    if (token === '每天') return true
    if (token === '工作日') return weekday(d) < 5
    if (Object.hasOwn(offsets, token)) return d === base + offsets[token]
    const pair = datePair.exec(token)
    if (pair) {
      const [a, b] = calendarBounds(pair[1], pair[2], d)
      return a !== null && b !== null && d >= a && d <= b
    }
    const relative = relativePair.exec(token)
    if (relative) return d >= base + offsets[relative[1]] && d <= base + offsets[relative[2]]
    const week = weekdayPair.exec(token)
    if (week) {
      const first = week[1].endsWith('末') ? 5 : wd(week[1].at(-1))
      const last = week[2].endsWith('末') ? 6 : wd(week[2].at(-1))
      const distance = (last - first + 7) % 7
      if (week[1].length === 2 && week[2].length === 2) return (weekday(d) - first + 7) % 7 <= distance
      const monday = (value) => base - weekday(base) + 7 * weekOffsets[value.slice(0, -2)]
      const start = week[1].length > 2 ? monday(week[1]) + first : monday(week[2]) + last - distance
      const end = week[2].length > 2 ? monday(week[2]) + last : start + distance
      return d >= start && d <= end
    }
    if (token.includes('周')) {
      const [prefix, days] = token.split(/周(.+)/)
      if (prefix) {
        const start = base - weekday(base) + 7 * weekOffsets[prefix]
        if (d < start || d >= start + 7) return false
      }
      const w = weekday(d)
      if (days === '末') return w >= 5
      const first = wd(days[0]),
        last = wd(days.at(-1))
      return first <= last ? w >= first && w <= last : w >= first || w <= last
    }
    const parts = token.replace(/[日号]$/, '').split(/[年月/-]/)
    const [year, month, date] = dateAt(d).split('-').map(Number)
    return (
      (parts.length < 3 || Number(parts[0]) === year) &&
      chinese(parts.at(-2)) === month &&
      chinese(parts.at(-1)) === date
    )
  }
  const rangeText =
    '(?<span>(?<from>' +
    clockText +
    ')(?:起|开始)?(?:一直)?(?:-|~|至|到|—|–|一一|→)(?<next>次日|第二天|翌日|明天|隔天)?(?<until>' +
    clockText +
    '))'
  const edgeText = '(?<bound>(?<edge>' + clockText + ')(?<side>之前|以前|之后|以后|(?<!一)起|前|后))'
  const allText = '(?<all>一整天|整天|全天|全日|一整日|一天都)'
  const lex = new RegExp('(?<date>' + dateText + ')|' + rangeText + '|' + edgeText + '|' + allText, 'g')
  const ambiguous =
    /也许|可能|大概|大致|约莫|大约|差不多|左右|尽量|最好|优先|倾向|不一定|不确定|视情况|看情况|如果|或许|希望|估计|争取|有时(?!间)|暂定|预计/
  const subday = new RegExp(parts + '|时段|钟点|这段|小时|分钟|点钟|一会|半天|饭前|饭后|之前|之后|期间|一阵')
  const fullRest =
    /^(?:我|我们|请|每|和|及|就|先|都|打算|只|也|直接|安排|要|想|决定|准备|暂时|还是|这天|那天|:){0,6}(?:休息(?:日|一天)?|放假一天|不(?:要|能|用|想|许|需要|可以|打算)?(?:再|去|安排|排)?(?:任何)?学(?:习)?(?:任务|时间)?|(?:无法|暂停|停止|免于|没(?:有)?(?:时间|办法|法|精力)|请勿|别再|别)(?:再|安排|排)?学(?:习)?|没(?:有)?空|不安排任何学习|不(?:要)?(?:安排|排)任何学习任务)(?:了|吧|啦|哦|哈|呢)?$/
  const calendarTerms = new RegExp(dateText, 'g')
  // A day named before "only" is a local exception (周日只在晚上学习).
  // A clear restriction before the first day selects the weekdays themselves.
  const onlyPrefix =
    /(?:只(?:有|在|能|可以|安排|想|允许|限|可|排)|仅(?:有|限|在|能|可|允许|安排|排))(?:在|从|安排|学习|于|每|排课){0,3}$/
  const onlyDays =
    /^(?:我|本人|请|给我|帮我|学习时间|我的学习时间|:){0,4}(?:只(?:有|在|能|可以|安排|允许|限|可|排)|仅(?:有|限|在|能|可|允许|安排|排)?)(?:在|从|安排|学习|于|每|排课){0,3}$/
  const dayLimit = (clause, tokens) => {
    const first = tokens.find((t) => t.groups.date)
    if (!first || first.groups.date === '每天' || !onlyDays.test(clause.slice(0, first.index))) return false
    if (ambiguous.test(clause) || /(?:举例|假设|比如|偏好|喜欢|除外|例外|最好)/.test(clause)) return false
    // "只在周一学习物理" is about one subject, not a ban on all the others.
    const what = clause
      .slice(first.index)
      .replace(calendarTerms, '')
      .replace(/^(?:和|及|与|或|的)+/, '')
    return !/(?:学习|复习|安排|自习|学|排)(?!习|课(?:程)?$|时间|任务|计划|了|的|吧|学习)[一-鿿A-Za-z]{2,}/.test(
      what,
    )
  }
  const wholeRest = (text) => {
    const core = text
      .replace(calendarTerms, '')
      .replace(/(?<!不)希望/g, '')
      .replace(
        /^(?:从|在|我|本人|每|请|都|也|就|绝对|一律|坚决|严格|完全|一概|任何时候|务必|均|和|与|及|这几天|这天|那天){0,8}/,
        '',
      )
    return (
      fullRest.test(core) ||
      /^(?:严禁|禁止|请勿|勿|别|不(?:要|能|可|许|允许|希望|打算|想|用|得)?)(?:再|给我|帮我|安排|排|做|进行|任何|新的){0,6}(?:学习(?:任务|计划|课程|活动)?|排课|排|课|课程|任务|安排|自习|复习|上自习)(?:了|吧|啦)?$/.test(
        core,
      )
    )
  }
  const studyActions = '学习|上自习|自习|复习|预习|温习|做题|刷题|看书|读书|写作业|背单词'
  const noStudy = new RegExp(
    '(?:不(?:要|想|能|许|必|打算|愿意|愿|希望|(?:太|怎么|大)?(?:方便|适合)|可以|需要|得|用)?|别|禁止|请勿|勿|无法|没(?:有)?(?:办法|法|精力|打算))(?:让我|给我|帮我|再|从|在|去|被|继续|进行|任何|把|这个时段|这段时间){0,5}(?:' +
      studyActions +
      '|学(?!校)|安排|排|用来学习)|(?:严禁|不允许)(?:再|给我|帮我|任何|进行){0,4}(?:学习|排|安排)',
  )
  const otherPerson = new RegExp(
    '^(?:但(?:是)?|不过|而|可是|至于|是|属于)?(?:' +
      parts +
      ')?(?:我(?:的)?)?(?:室友|舍友|同学|同事|朋友|队友|老师|他|她)(?!聚会|聚餐|们?(?:和|与|跟|约|找|陪|接|送|帮|叫)我)',
  )
  const errands =
    '接送|接人|(?:接|送)(?:孩子|小孩|家人|妹妹|弟弟|妈妈|爸爸|同学|朋友|室友)|(?:带|照顾)(?:孩子|小孩|家人)|跑步'
  const commitment = new RegExp(
    errands +
      '|(?:学(?:习)?|复习|自习|排|安排)不了|学不进去|留空|临时加班|加班|就诊|看医生|看牙医|复诊|出门|出差|午睡|晚自习有课|家教课|暂停学习|停止学习',
  )
  const cancelled = new RegExp(
    '(?:不用|不必|不需要|无需|不再|不去)(?:再|去)?(?:' + errands + '|开会|上课|上班|加班|通勤|值班|健身)',
    'g',
  )
  const studyTime = new RegExp(
    '(?:空闲|有空|可用|可支配|自由支配|自由时间|空余时间|空档|空挡|只(?:能)?安排|只有|仅限|^我?都?(?:可以|行)$|^我都?(?:是空的|空着)$|可(?:以)?排|能(?:够)?安排|可以安排|可安排|' +
      studyActions +
      '|能学(?:习)?|可以学(?:习)?|可学(?:习)?|只能学(?:习)?|学(?:习)?时间|有时间)',
  )
  const preference = /偏爱|偏好|喜欢|习惯|更适合|更想/
  const softTime = (v, p) =>
    ambiguous.test(p?.kind === 'blocked' ? v.replace(/希望/g, '') : v) ||
    (p?.kind !== 'blocked' &&
      (preference.test(v) || (/通常|平时|一般/.test(v) && !/有空|空闲|可用|有时间|可以学|能学/.test(v))))
  const freeHeading =
    /^(?:我|本人|都|的){0,3}(?:有空|有时间|空闲|可用|可以安排|能学(?:习)?|可以(?:学习)?|可学习)(?:的?时间|的?时段)?$/
  const remainingTime = /^(?:其余|其他|其它|剩下|余下|别的)的?(?:时间|时段)/
  function purpose(v) {
    const text = v
      .replace(cancelled, '')
      .replace(
        /没(?:有)?课|不(?:用|需要|去|打算)?上[课班]|没(?:有)?会|不忙|没(?:有)?安排|(?:上完课|下课|吃完饭|[早午晚](?:饭|餐)|午休|会议结束|健身)(?:之|以)?后/g,
        '',
      )
      .replace(/复习考试|准备考试|考试复习|备考/g, '复习')
    if (!text) return null
    const personal = noStudy.exec(text) || commitment.exec(text)
    if (personal) return { kind: 'blocked', label: personal[0] }
    const blocked =
      /(?:没(?:有)?空|没(?:有)?时间|不方便|不空闲|不能|无法|不可(?:用|以)?|不(?:要|能|许|可|打算|想)?(?:再|给我|帮我)?(?:安排|学|复习|排|用|占)|别(?:再)?(?:排|学|用|安排|占)|禁止|禁排|禁学|请勿|勿排|不行|避开|不能用|固定课程|有(?:一节|两节)?课|上课|[\u4e00-\u9fff]{1,8}课表|课时占用|必修课|选修课|开会|会议|考试|睡觉|睡眠|午休|休息|吃饭|[早午晚](?:饭|餐)|通勤|值班|上班|兼职|打工|约会|聚会|运动|健身|洗澡|看病|有事|占用|要忙|忙碌)/.exec(
        text,
      )
    if (blocked) return { kind: 'blocked', label: blocked[0] }
    if (
      /^(?:我|本人|请|帮我|给我){0,3}(?:只允许|仅允许|只排在|只安排在|仅安排在|仅限|只能)(?:在|安排|从)?$/.test(
        text,
      )
    )
      return { kind: 'available', label: '限定学习时间' }
    const free = studyTime.exec(text)
    if (free) return { kind: 'available', label: free[0] }
    if (
      /^(?:我|要|想|准备|打算|继续|用来|先|再){0,3}(?:做练习|学(?!校|期|院|生|费|分|历|位|年|者|业|科|术|号|堂|会|部|区|不))/.test(
        text,
      )
    )
      return { kind: 'available', label: '学习' }
    if (/(?:课|实验课|课程)$/.test(text) && !/没|无|不/.test(text))
      return { kind: 'blocked', label: str(text, 28) }
    return null
  }
  function normalizeText(s) {
    return (
      s
        .normalize('NFKC')
        .replace(/\r/g, '')
        .replace(/[ \t]+/g, '')
        .replace(/礼拜|星期/g, '周')
        .replace(abbreviatedRange, '$1日')
        .replace(/这周/g, '本周')
        .replace(/今日|本日/g, '今天')
        .replace(/明日/g, '明天')
        .replace(/每日|(?<![今明昨后前])天天/g, '每天')
        .replace(/(^|[,、。;!\n])第二天/g, '$1次日')
        .replace(/点钟/g, '点')
        .replace(/(有空|空闲|自由支配|可以学|学习|能学|可用|有时间)(?=除了?|除去|避开|扣除)/g, '$1,')
        .replace(/(点半?|:[0-5]\d)(?:和|以及|与|还有)(?=[早午晚](?:饭|餐|休))/g, '$1,')
        .replace(periodChange, ',$&')
        .replace(/([今明昨])(早|晚|晨)(?:上)?/g, (_, d, t) => d + '天' + (t === '晚' ? '晚上' : '早上'))
        .replace(/(?<!最)(早|晚)(?=[0-9一二三四五六七八九十两])/g, '$1上')
        .replace(
          /((?:本|下下|下|上)?周)([一二三四五六日天])((?:[、和及,](?:周)?[一二三四五六日天](?!次|点|时|刻|个|整|天|小时|分钟))+)/g,
          (_, week, a, t) =>
            week + a + t.replace(/[、和及,](?:周)?([一二三四五六日天])/g, '和' + week + '$1'),
        )
        // Keep a duration instruction next to a clock range from turning
        // “有空每学半小时休息十分钟” into a whole afternoon of blocked time.
        .replace(
          /(:[0-5]\d|点半?|有空|空闲|可以学习|可以学|能学习|能学|学习)(?=每(?:学|次|段|轮)|一次(?:至少|最少|最多)|(?:两|2)个任务之间|学习时段之间|学[^,。]{1,18}后休息)/g,
          '$1,',
        )
        .replace(/([今明昨后]天)[、,]([今明昨后]天)/g, '$1和$2')
    )
  }
  function rules(text, date, baseDate = date) {
    const target = ordinal(date, true),
      base = ordinal(baseDate, true)
    const found = { available: [], blocked: [] },
      wholeDays = [],
      specified = new Set(),
      exclusive = [],
      warnings = new Set()
    if (typeof text !== 'string' || !text.trim()) return { available: [], blocked: [], warnings: [] }
    if (text.length > 30000) warnings.add('文字超过 30000 字，末尾部分未自动解析。')
    let hasDayLimit = false,
      selectedDay = false,
      exclusivePriority = 0,
      dates = [],
      previousPart = '',
      heading = null,
      lastStudy = []
    const applies = (day) => (dates.length ? dates.some((t) => matchesDate(t, day, base)) : day === target)
    const warn = (w) => {
      if (applies(target) && warnings.size < 12) warnings.add(w)
    }
    for (const sentence of normalizeText(text.slice(0, 30000)).split(/[。;!?\n]+/)) {
      if (!sentence) continue
      // Only the immediately preceding sentence can clarify a spoken break.
      // An explicit date starts a new context, even when the dates overlap.
      let context = merge(lastStudy)
      lastStudy = []
      const candidates = []
      let prior = null,
        dayList = false,
        narrow = false
      for (const clause of sentence.split(/[,、]+/)) {
        if (!clause) continue
        if (/举例|例如|比如|示例|例子|假设/.test(clause)) {
          warn('举例或假设中的时段未作为硬性限制。')
          break
        }
        const tokens = [...clause.matchAll(lex)]
        const intervals = tokens.filter((t) => !t.groups.date)
        const selectsDays =
          dayLimit(clause, tokens) ||
          (dayList && tokens[0]?.index === 0 && tokens[0].groups.date && intervals.length > 0)
        dayList = Boolean(selectsDays)
        if (!intervals.length) {
          const datesHere = tokens.filter((t) => t.groups.date).map((t) => t.groups.date)
          if (datesHere.length) {
            context = []
            dates =
              datesHere.length > 1 && datesHere.some((t) => t !== '每天')
                ? datesHere.filter((t) => t !== '每天')
                : datesHere
            previousPart = ''
            heading = null
            prior = null
            narrow = false
          }
          if (paceHint(clause)) {
            prior = null
            continue
          }
          if (otherPerson.test(clause.replace(calendarTerms, ''))) {
            prior = null
            previousPart = ''
            continue
          }
          // A trailing "不学习" may describe the preceding range, not the
          // entire day. Only adopt whole-day exclusions with no narrower scope.
          narrow = narrow || subday.test(clause)
          const p = purpose(clause)
          if (
            selectsDays &&
            (p?.kind === 'available' || /排课$/.test(clause)) &&
            /(?:有空|有时间|可用|空闲|学习|自习|排课|安排课程|复习|可以学|能学|允许学)$/.test(clause)
          ) {
            hasDayLimit = true
            selectedDay ||= applies(target)
          }
          // “周日除了…，其余时间都可以” defines a whole day only
          // when the exclusion itself directly follows that date. Never
          // widen “周日上午除了…” to an entire Sunday.
          if (
            candidates[0]?.dayException &&
            !datesHere.length &&
            !found.available.length &&
            remainingTime.test(clause) &&
            freeHeading.test(clause.replace(remainingTime, '')) &&
            candidates.every((c) => c.scope === dates && c.purpose?.kind === 'blocked')
          ) {
            if (applies(target)) found.available.push([0, 1440, '其余时间可用'])
            continue
          }
          // “有空，但这段时间不想学习” is a correction to this particular
          // window. Do not attach “其他时间不要排” or a different subject.
          const tail = clause.replace(
            /^(?:但是?|不过|可是|然而|我|这段时间|这个时段|这段|此时|就|请){0,5}/,
            '',
          )
          const correction =
            p?.kind === 'blocked' &&
            prior?.purpose?.kind === 'available' &&
            (fullRest.test(tail) || /^(?:别排|不排|不要排|不方便|没时间|留空)$/.test(tail))
          if (p && prior && (!prior.purpose || correction) && !softTime(clause, p) && !datesHere.length)
            prior.purpose = p
          else if (!narrow && !softTime(clause, p) && wholeRest(clause)) {
            if (applies(target)) found.blocked.push([0, 1440, p?.kind === 'blocked' ? p.label : '休息'])
          } else if (
            p &&
            !softTime(clause, p) &&
            (/[:为是]$/.test(clause) ||
              (!narrow &&
                p.kind === 'available' &&
                freeHeading.test(clause.replace(calendarTerms, '').replace(/^[每和及与或]+/, ''))))
          )
            heading = p
          else if (p?.kind === 'blocked' && /吃饭|[早午晚](?:饭|餐)|午休/.test(clause))
            warn('用餐或午休没有写明起止时间，未自动划定时段。')
          else if (
            p &&
            (periodWord.test(clause) || /早晚|点|时|忙|有课/.test(clause)) &&
            !(
              (prior?.purpose?.kind === 'available' ||
                candidates.some((c) => c.all && c.purpose?.kind === 'available')) &&
              remainingTime.test(clause)
            )
          )
            warn('有日程未写明具体起止时间，未自动划定时段。')
          previousPart = clause.match(periodWord)?.[0] || previousPart
          continue
        }
        narrow = true
        let previousToken = null,
          prefix = ''
        for (let i = 0; i < tokens.length; i++) {
          const token = tokens[i],
            g = token.groups
          const before = clause.slice(
            previousToken ? previousToken.index + previousToken[0].length : 0,
            token.index,
          )
          const after = clause.slice(token.index + token[0].length, tokens[i + 1]?.index ?? clause.length)
          const previousDate = previousToken?.groups.date
          previousToken = token
          if (g.date) {
            context = []
            prefix += before
            if (previousDate && (/^[和及与或、]*$/.test(before) || (g.date === '每天' && before === '的'))) {
              // "周一到周五每天" means each weekday in that range.
              if (g.date !== '每天') dates.push(g.date)
            } else {
              dates = [g.date]
              previousPart = ''
              heading = null
            }
            continue
          }
          const leading = prefix + before,
            combined = leading + after
          prefix = ''
          // “全天最多学习两小时” is a quantity, not permission to use
          // each hour of that date. Leave it for the pacing parser.
          if (g.all && /小时|分钟|刻钟|\d分|min(?:ute)?s?|hours?|[\d.]h\b/i.test(combined)) continue
          if (otherPerson.test(leading) || otherPerson.test(after)) {
            previousPart = ''
            prior = null
            heading = null
            warn('有时段描述的是他人的安排，未自动用于本人日程。')
            continue
          }
          const head = purpose(leading),
            tail = purpose(after)
          let p = (tail && !(tokens[i + 1] && /[:为是]$/.test(after)) ? tail : head) || heading
          if (selectsDays && !p && !after) p = { kind: 'available', label: '限定学习时间' }
          const specifyDay =
            g.span &&
            prior?.all &&
            prior.purpose?.kind === 'available' &&
            !previousDate &&
            /^(?:从|计划从|具体是|即|也就是|具体时间为|具体时间是)$/.test(leading) &&
            (!p || p.kind === 'available')
          if (specifyDay) p = prior.purpose
          if (head?.kind === 'blocked' && tail?.kind === 'available' && (i === 0 || previousDate)) p = head
          const negative = noStudy.exec(combined)
          if (negative)
            p = {
              kind: 'blocked',
              label:
                leading.includes(negative[0]) || after.includes(negative[0]) ? negative[0] : '本人要求不学习',
            }
          if (
            p?.kind === 'available' &&
            /(?:不想|不需要|不方便|不适合|没(?:有)?(?:办法|法|精力))(?:在|陪|去|帮).{1,12}(?:学习|自习|复习|做题)/.test(
              combined.replace(cancelled, ''),
            )
          ) {
            warn('有学习限制涉及特定地点或对象，未自动当作可用时段。')
            continue
          }
          if (/(?:除了?|除去|排除)$/.test(leading)) {
            if (!tail || (/^(?:除外|[以之]外)/.test(after) && tail.kind === 'available'))
              p = { kind: 'blocked', label: '明确排除' }
            else if (/^[以之]外/.test(after) && tail.kind === 'blocked')
              p = { kind: 'available', label: '仅此时段' }
          }
          if (head && !tail && /[:为是]$/.test(before)) heading = head
          if (
            softTime(combined, p) ||
            /(?:不是|并非)(?:不|没|无)|(?:不(?:要|想|是|能|应)?|请勿|别)(?:只|仅)/.test(combined)
          ) {
            warn('含不确定或偏好措辞的时间未作为硬性限制。')
            continue
          }
          const exclusion = negative && !after.includes(negative[0]) ? '不' + after : after
          if (
            /(?:请勿|不想|不要|别|不)(?:再)?(?:安排|排|学(?!习)|学习|复习)(?!(?:学习|任务|任何|课程|时间|自习|复习|其他|别的|新的|学生|了|啦|东西|什么|内容|以[外前后]))[一-鿿A-Za-z]{2,}/.test(
              exclusion,
            )
          ) {
            warn('针对个别课程的限制未扩展为整段禁用。')
            continue
          }
          let a = 0,
            b = 1440,
            spokenContext = null,
            early = false
          if (g.span) {
            const start = parseClock(g.from, {
              spoken: before.match(meridian)?.[1] || mealPeriod(before, after) || '',
              inherit: previousPart,
              spanStart: true,
            })
            const end =
              start &&
              parseClock(g.until, {
                inherit: start.part,
                anchor: start.minute,
                next: !!g.next,
                qualified: start.qualified,
              })
            if (!start || !end || start.minute >= 1440) {
              warn('未识别有效的起止时刻，请核对小时与分钟。')
              continue
            }
            if (/^(?:个?小时|分钟|章|题|页|节|讲|天|周|套|次|学分)/.test(after) || /第$/.test(before))
              continue
            if (!start.clock && !end.clock && !start.explicit && !end.explicit && !p) continue
            if (
              context.length &&
              !previousPart &&
              !start.explicit &&
              !end.explicit &&
              !g.next &&
              !periodWord.test(combined) &&
              !/:|^0/.test(g.from) &&
              !/:|^0/.test(g.until) &&
              (start.clock || end.clock) &&
              start.minute >= 60 &&
              start.minute < 720 &&
              end.minute <= 720
            )
              spokenContext = context
            early = unclearEarly(start, g.from, combined)
            if (early && !spokenContext) {
              warn('时间未区分凌晨和下午，未作为硬性限制。可写“下午两点”或“02:00”。')
              continue
            }
            a = start.minute
            b = end.minute
            if (b === 0 && a > 0 && /^(?:午夜|半夜)$/.test(end.explicit)) b = 1440
            if (start.rollover) {
              a += 1440
              b += 1440
            } else if (g.next && b < 1440) b += 1440
            else if (b < a && a >= 18 * 60 && b <= 9 * 60) b += 1440
            if (b <= a || b - a > 1440) {
              warn('结束时刻未晚于开始时刻或区间超过一天，未自动采用。')
              continue
            }
            previousPart = end.part || start.part
          } else if (g.bound) {
            const edge = parseClock(g.edge, { spoken: before.match(meridian)?.[1], inherit: previousPart })
            if (!edge || (!edge.clock && !edge.explicit)) continue
            if (unclearEarly(edge, g.edge, combined)) {
              warn('时间未区分凌晨和下午，未作为硬性限制。可写“下午两点”或“02:00”。')
              continue
            }
            previousPart = edge.part
            if (/前/.test(g.side)) b = edge.minute
            else a = edge.minute
          }
          // Keep the context on each candidate. A later “明天…” in the
          // same sentence must not invalidate the earlier break.
          if (!spokenContext) context = []
          const segments = []
          if (applies(target) && a < Math.min(b, 1440)) segments.push([a, Math.min(b, 1440)])
          if (b > 1440 && (!dates.length || applies(target - 1)))
            segments.push([Math.max(0, a - 1440), b - 1440])
          if (selectsDays && p?.kind === 'available' && !early) {
            hasDayLimit = true
            selectedDay ||= segments.length > 0
          }
          if (!segments.length) continue
          if (specifyDay) candidates.pop()
          const only =
            selectsDays || (applies(target) && onlyPrefix.test(leading.replace(/[和及与或]+$/, '')))
          prior = {
            all: !!g.all,
            span: !!g.span,
            exclusive: only,
            dayException:
              (!!previousDate || (dates.length && heading?.kind === 'available')) &&
              /^我?(?:除了?|除去|扣除)(?:[早午晚](?:饭|餐)|午休)?$/.test(leading),
            scope: dates,
            segments,
            purpose: p,
            spokenContext,
            early,
            negative: !!negative,
            resume: /继续|接着|恢复/.test(combined),
            allowList:
              (only || /^(?:和|及|与|还有|以及|或|从|在|\/)?$/.test(before)) &&
              /^(?:和|及|与|还有|以及|或|\/)?$/.test(after),
          }
          candidates.push(prior)
        }
      }
      // A student may say “全天有空” and then spell out the actual
      // morning/afternoon/evening windows. Keep gaps between listed spans.
      // A list of activities or exclusions does not narrow the day this way.
      const broad = candidates[0]
      if (
        broad?.all &&
        broad.purpose?.kind === 'available' &&
        candidates.length >= 3 &&
        candidates.slice(1).every((c) => c.scope === broad.scope && c.span && !c.purpose && c.allowList)
      ) {
        candidates.shift()
        for (const c of candidates) c.purpose = broad.purpose
      }
      let connected = true,
        onlyScope = null
      for (let j = 0; j < candidates.length; j++) {
        const c = candidates[j]
        let p = c.purpose
        if (!p && c.allowList && !c.all) {
          const nearby = []
          for (const step of [-1, 1])
            for (let k = j + step; k >= 0 && k < candidates.length; k += step) {
              if (candidates[k].all) break
              if (candidates[k].purpose) {
                nearby.push(candidates[k].purpose)
                break
              }
              if (!candidates[k].allowList) break
            }
          if (nearby.length && nearby.every((t) => t.kind === nearby[0].kind)) p = nearby[0]
        }
        // Apply this after resolving a trailing “留给自己休息” clause. Never
        // move independent classes, appointments, or explicitly written clocks.
        connected =
          connected &&
          c.spokenContext &&
          ((p?.kind === 'blocked' &&
            (c.negative || /休息|留空|不学|不安排|别排|不要排|禁学|禁排|明确排除/.test(p.label))) ||
            (c.resume && p?.kind === 'available'))
        if (connected) {
          const [a, b] = c.segments[0]
          const fits = (offset) => c.spokenContext.some(([lo, hi]) => lo <= a + offset && b + offset <= hi)
          const morning = fits(0),
            evening = fits(720)
          if (morning === evening) {
            if (warnings.size < 12)
              warnings.add('无法从上一句判断这个时段在上午还是下午，请写明早上、下午或晚上。')
            continue
          }
          if (evening) c.segments = [[a + 720, b + 720]]
        } else if (c.early) {
          if (warnings.size < 12)
            warnings.add('时间未区分凌晨和下午，未作为硬性限制。可写“下午两点”或“02:00”。')
          continue
        }
        if (p?.kind === 'available') {
          lastStudy.push(...c.segments)
          // A subsequent sentence can qualify “全天” too. Only explicit
          // availability for the same dates narrows it, never a class or a
          // single activity such as reading at a particular hour.
          if (c.all) wholeDays.push([c.scope.join('|'), p.label])
          else if (c.span && freeHeading.test(p.label)) specified.add(c.scope.join('|'))
          // “每天可学…，周日只在…学习” is an exception. Apply it to
          // this date's list only, regardless of sentence order, keeping
          // every declared block from both the general and specific rules.
          if (c.exclusive) onlyScope = c.scope
          if (onlyScope === c.scope) {
            const priority = c.scope.some((d) => d !== '每天') ? 2 : 1
            if (priority > exclusivePriority) exclusive.length = 0
            if (priority >= exclusivePriority) {
              exclusivePriority = priority
              for (const [a, b] of c.segments) exclusive.push([a, b, p.label])
            }
          }
        }
        if (!p) {
          if (warnings.size < 12) warnings.add('有时间段未说明用于学习还是另有安排，暂未采用。')
        } else if (!c.all || p.kind === 'blocked') {
          for (const [a, b] of c.segments) found[p.kind].push([a, b, p.label])
        }
      }
      heading = null
      previousPart = ''
    }
    for (const [scope, label] of wholeDays) if (!specified.has(scope)) found.available.push([0, 1440, label])
    if (hasDayLimit && !selectedDay) found.blocked.push([0, 1440, '不在指定学习日期内'])
    return {
      available: windows(labelled(exclusive.length ? exclusive : found.available)),
      ...(exclusive.length ? { exclusive: true } : {}),
      blocked: windows(labelled(found.blocked)),
      warnings: [...warnings],
    }
  }

  function reconcile(draftDay, options = {}) {
    const draft = object(draftDay) ? draftDay : {},
      date = options.date ?? draft.date
    const target = ordinal(date, true)
    const warnings = new Set(
      list(draft.warnings)
        .map((v) => str(v, 240))
        .filter(Boolean),
    )
    const warn = (s) => {
      if (warnings.size < 80) warnings.add(s)
    }
    const after = options.after == null || options.after === '' ? 0 : minutes(options.after, true)
    if (after === null) warn('可安排起点无效，本次不自动排入。')
    const limit = options.maxMinutes == null ? 1440 : num(options.maxMinutes, 0, Number.MAX_SAFE_INTEGER)
    if (limit === null) warn('总学习时长无效，本次不自动排入。')
    let reservedMinutes = 0
    const existingIds = new Set(),
      reserved = [],
      seen = new Set(),
      reservations = new Set()
    let unsafe = false
    function pacingLimit(value, name, fallback) {
      if (value == null) return fallback
      if (Number.isInteger(value) && value >= 0 && value <= 1440) return value
      warn(name + '无效，暂停自动安排。')
      unsafe = true
      return fallback
    }
    const minSession = pacingLimit(options.minSession, '单次学习下限', 0)
    const maxSession = pacingLimit(options.maxSession, '单次学习上限', 1440)
    const maxSessions = pacingLimit(options.maxSessions, '每日学习次数上限', 1440)
    const gap = pacingLimit(options.minBreak, '最短休息间隔', 0)
    const paced = minSession > 0 || options.maxSession != null || options.maxSessions != null || gap > 0
    if (minSession > maxSession) {
      warn('单次学习下限 ' + minSession + ' 分钟超过上限 ' + maxSession + ' 分钟，暂停自动安排。')
      unsafe = true
    }
    function readIntervals(rows, name, block) {
      const result = []
      if (rows != null && !Array.isArray(rows)) {
        unsafe = true
        warn(name + '格式无效，暂停自动安排。')
      }
      for (const item of list(rows)) {
        const a = minutes(item?.start),
          b = minutes(item?.end, true)
        if (a === null || b === null || a === b) {
          warn(name + '含无效区间。' + (block ? '无法核对占用时间，暂停自动安排。' : '已忽略该区间。'))
          if (block) unsafe = true
          continue
        }
        const tag = str(item.label, 100)
        if (a > b) {
          if (a >= 1080 && b <= 540) {
            result.push([a, 1440, tag])
            warn(name + '含跨日时段，本日只采用午夜前的部分。')
          } else {
            warn(name + '的结束时刻早于开始时刻。')
            if (block) unsafe = true
          }
        } else result.push([a, b, tag])
      }
      return labelled(result)
    }
    const local = readIntervals(options.available, '明确可用时间', false)
    const remote = readIntervals(draft.available, '草稿可用时间', false)
    const busy = [
      ...readIntervals(options.blocked, '明确占用时间', true),
      ...readIntervals(draft.blocked, '草稿占用时间', true),
    ]
    const beforeDay = gap ? dateAt(target - 1) : '',
      afterDay = gap ? dateAt(target + 1) : ''
    let firstStart = 0,
      lastEnd = 1440
    // Earlier or reported same-day commitments are not overwritten on a replan.
    for (const day of list(options.days)) {
      // At midnight only the unsatisfied part of a neighbouring break
      // enters this date. Study minutes remain charged to the original day.
      if (gap && (day?.date === beforeDay || day?.date === afterDay)) {
        for (const s of list(day.slots)) {
          const a = minutes(s?.start),
            b = minutes(s?.end, true)
          if (a === null || b === null || a >= b) continue
          if (day.date === beforeDay) firstStart = Math.max(firstStart, b + gap - 1440)
          else lastEnd = Math.min(lastEnd, 1440 + a - gap)
        }
      }
      if (day?.date !== date) continue
      for (const s of list(day.slots)) {
        const a = minutes(s?.start),
          b = minutes(s?.end, true)
        if (
          a === null ||
          b === null ||
          a >= b ||
          (s.fixed !== true && !feedback(s.feedback) && a >= (after ?? 0))
        )
          continue
        const signature = JSON.stringify([str(s.id, 120) || taskKey(s), a, b])
        if (reservations.has(signature)) continue
        reservations.add(signature)
        reservedMinutes += b - a
        reserved.push([a, b, str(s.title, 90) || '已有记录'])
        if (str(s.id, 120)) existingIds.add(str(s.id, 120))
        seen.add(JSON.stringify([taskKey(s), a, b]))
      }
    }
    const budget = clamp(Math.floor(limit ?? 0) - reservedMinutes, 0, 1440)
    const sessionBudget = Math.max(0, maxSessions - reservations.size)
    if (reservations.size > maxSessions) warn('已有课时超过每日学习次数上限，保留原记录。')
    if (options.maxMinutes != null && reservedMinutes > 0)
      warn('当天已保留 ' + reservedMinutes + ' 分钟，本次最多可再安排 ' + budget + ' 分钟。')
    // The original commitment consumes the study budget once. Its break
    // constrains adjacent time only, including at the edge of another window.
    const rests = []
    if (firstStart > 0) rests.push([0, firstStart, '前一天学习后休息'])
    if (lastEnd < 1440) rests.push([lastEnd, 1440, '次日学习前休息'])
    if (reserved.some(([a, b]) => b - a < minSession)) warn('已有时段不足单次学习下限，保留原记录。')
    if (reserved.some(([a, b]) => b - a > maxSession)) warn('已有时段超过单次学习上限，保留原记录。')
    if (gap) {
      let last = null
      for (const [a, b] of reserved.sort((x, y) => x[0] - y[0])) {
        if (last !== null && a - last < gap) warn('已有时段相隔不足 ' + gap + ' 分钟，保留原记录。')
        last = b
        rests.push([Math.max(0, a - gap), a, '学习前休息'], [b, Math.min(1440, b + gap), '学习后休息'])
      }
    }
    const blocked = labelled([...busy, ...reserved, ...rests])
    const hasLocal = list(options.available).length > 0,
      hasRemote = list(draft.available).length > 0
    const noWindows = !hasLocal && !hasRemote
    // A weekly draft may echo only the hours it used. Explicit student
    // windows take precedence on request, never over either set of blocks.
    const intersectBoth = hasLocal && hasRemote && options.preferLocalWindows !== true
    const allowed = intersectBoth ? intersect(local, remote) : hasLocal ? local : remote
    if (intersectBoth && !allowed.length) warn('明确的学习窗口与草稿没有交集，不另造可用时间。')
    if (noWindows && list(draft.slots).length) warn('没有明确可用的学习窗口，未将任务本身视作空闲时间。')
    const display =
      unsafe || after === null ? [] : subtract(allowed, merge([...blocked, [0, after, '已过时间']]))
    const free = merge(display)
    const allowedNames = new Set(
      list(options.courses)
        .filter((v) => typeof v === 'string')
        .map(clean)
        .filter(Boolean),
    )
    const unscheduled = list(draft.unscheduled)
      .filter(object)
      .map((s) => ({ ...s }))
    const reject = (s, issue) => {
      unscheduled.push({ ...s, issue })
      warn((str(s.title, 48) || '未命名任务') + '未排入。' + issue)
    }
    const tasks = [],
      suppliedIds = new Set(
        list(draft.slots)
          .map((s) => str(s?.id, 120))
          .filter(Boolean),
      )
    let seq = 0
    for (const item of list(draft.slots)) {
      seq++
      if (!object(item)) {
        warn('忽略了一条无法读取的任务。')
        continue
      }
      const s = { ...item }
      let id = str(s.id, 120)
      if (id && existingIds.has(id)) {
        reject(s, '该编号已有记录或重复。')
        continue
      }
      if (!id) {
        id = 'slot-' + date + '-' + seq
        while (suppliedIds.has(id) || existingIds.has(id)) id += 'x'
      }
      existingIds.add(id)
      s.id = id
      const a = minutes(s.start),
        b = minutes(s.end, true)
      if (a === null || b === null || b <= a) {
        reject(s, '缺少有效的同日开始和结束时间。')
        continue
      }
      if (!str(s.title)) {
        reject(s, '缺少原始活动名称。')
        continue
      }
      if ((s.date && s.date !== date) || (draft.date && draft.date !== date)) {
        reject(s, '任务日期与目标日期不同。')
        continue
      }
      if (allowedNames.size && !allowedNames.has(clean(s.course))) {
        reject(s, '课程不在明确选择的范围内。')
        continue
      }
      const token = JSON.stringify([taskKey(s), a, b])
      if (seen.has(token)) {
        reject(s, '同一活动已存在，未重复安排。')
        continue
      }
      seen.add(token)
      if (tasks.length >= 120) {
        reject(s, '单日候选超过 120 项。')
        continue
      }
      if (b - a < minSession) {
        reject(s, '原任务只有 ' + (b - a) + ' 分钟，不足单次学习下限 ' + minSession + ' 分钟。')
        continue
      }
      if (b - a > maxSession) {
        reject(s, '完整任务需 ' + (b - a) + ' 分钟，超过单次学习上限 ' + maxSession + ' 分钟。')
        continue
      }
      if (b - a > budget) {
        reject(
          s,
          paced
            ? '完整任务需 ' + (b - a) + ' 分钟，本次总时长仅剩 ' + budget + ' 分钟。'
            : '原任务时长超过本次总时长限制。',
        )
        continue
      }
      const priority = feedback(s.feedback) ? 2 : s.fixed === true ? 1 : 0
      tasks.push({ s, a, b, len: b - a, priority, locked: priority > 0 })
    }

    // Bounded interval packing. Consider retaining the requested start, or packing
    // against either edge. Backtracking across several slots avoids stranding two
    // usable half-windows around a movable appointment. Never shorten an activity.
    const history = analyze(options.days, date)
    const pref = history.stats.preferredPeriod
    // An exercise can depend on the preceding derivation. When the same
    // workload fits, preserve the cloud plan's chronology before its timestamps.
    // Place non-movable commitments before flexible tasks so a rest period
    // cannot displace an otherwise feasible fixed appointment.
    tasks.sort((a, b) => (paced ? b.priority - a.priority : 0) || a.a - b.a)
    const compare = (a, b) =>
      b.count - a.count ||
      b.used - a.used ||
      a.inversions - b.inversions ||
      b.exact - a.exact ||
      a.night - b.night ||
      a.shift - b.shift ||
      b.preference - a.preference
    let beam = [
      {
        left: free,
        positions: [],
        count: 0,
        used: 0,
        inversions: 0,
        exact: 0,
        night: 0,
        shift: 0,
        preference: 0,
      },
    ]
    for (const t of tasks) {
      const next = new Map()
      const add = (c) => {
        const key =
          (options.maxSessions == null ? '' : c.count + '|') +
          c.used +
          '|' +
          c.left.map((w) => w[0] + '-' + w[1]).join(',')
        const old = next.get(key)
        if (!old || compare(c, old) < 0) next.set(key, c)
      }
      for (const path of beam) {
        if (path.count >= sessionBudget) {
          add({ ...path, positions: [...path.positions, null] })
          continue
        }
        if (
          !paced ||
          !t.locked ||
          path.used + t.len > budget ||
          !path.left.some(([lo, hi]) => t.a >= lo && t.b <= hi)
        ) {
          add({ ...path, positions: [...path.positions, null] })
        }
        if (path.used + t.len > budget) continue
        const positions = []
        for (const [lo, hi] of path.left) {
          if (hi - lo < t.len) continue
          if (t.locked) {
            if (t.a >= lo && t.b <= hi) positions.push(t.a)
          } else {
            const last = hi - t.len
            positions.push(clamp(t.a, lo, last), lo, last)
            if (lo < 420 && last >= 420) positions.push(420)
            if (lo <= 1320 - t.len && last > 1320 - t.len) positions.push(1320 - t.len)
          }
        }
        const candidates = [...new Set(positions)]
          .sort((a, b) => Math.abs(a - t.a) - Math.abs(b - t.a))
          .slice(0, 18)
        for (const pos of candidates) {
          const night =
            pos === t.a
              ? 0
              : Math.max(0, Math.min(pos + t.len, 420) - pos) + Math.max(0, pos + t.len - Math.max(pos, 1320))
          let inversions = path.inversions
          for (let i = 0; i < path.positions.length; i++) {
            const placed = path.positions[i]
            if (placed !== null && (tasks[i].a <= t.a ? placed > pos : placed < pos)) inversions++
          }
          add({
            left: subtract(path.left, [[pos - gap, pos + t.len + gap]]),
            positions: [...path.positions, pos],
            count: path.count + 1,
            used: path.used + t.len,
            inversions,
            exact: path.exact + +(pos === t.a),
            night: path.night + night,
            shift: path.shift + Math.abs(pos - t.a),
            preference: path.preference + +(periodAt(pos) === pref),
          })
        }
      }
      beam = [...next.values()].sort(compare).slice(0, 26)
    }
    const best = beam[0],
      slots = []
    if (best.inversions) warn('为容纳完整任务调整了学习顺序，请核对先修内容。')
    tasks.forEach(({ s, a, len, locked }, i) => {
      const pos = best.positions[i]
      if (pos === null) {
        let why = '剩余窗口不足，或与其他任务冲突。'
        if (unsafe || after === null) why = '时间限制信息不完整。'
        else if (best.count >= sessionBudget) why = '当天最多学习 ' + maxSessions + ' 次，已计入保留的课时。'
        else if (gap && (best.count || rests.length) && best.used + len <= budget) {
          why =
            (locked ? '原定时段不可移动。' : '') +
            '完整任务需 ' +
            len +
            ' 分钟，无法同时满足可用时段和至少 ' +
            gap +
            ' 分钟的休息间隔。'
        } else if (!free.length) why = '没有满足全部限制的可用时段。'
        else if (best.used + len > budget)
          why = paced
            ? '完整任务需 ' + len + ' 分钟，学习总量仅剩 ' + (budget - best.used) + ' 分钟。'
            : '会超过总学习时长。'
        else if (locked) why = '原定时间已过或冲突，缺少可调整的其他窗口。'
        else if (free.every(([x, y]) => y - x < len)) why = '没有能容纳整个任务的连续空档。'
        reject(s, why)
        return
      }
      const item = { ...s, start: hhmm(pos), end: hhmm(pos + len) }
      if (pos !== a) warn(str(s.title, 48) + '从 ' + s.start + ' 调整到 ' + item.start + '，保留原时长。')
      slots.push(item)
    })
    slots.sort((a, b) => a.start.localeCompare(b.start))
    return {
      ...draft,
      date,
      summary: str(draft.summary, 1600),
      available: windows(display),
      blocked: windows(blocked),
      slots,
      unscheduled,
      warnings: [...warnings],
    }
  }

  // Opt-in transcription only. Never call this from analyze() or reconcile():
  // a suggestion does not become evidence until the student accepts it.
  const amount = '(?:\\d{1,4}(?:\\.\\d{1,3})?|[零〇一二两三四五六七八九十百]{1,6})'
  const portion =
    '(?:一半|' + amount + '(?:%|成)|百分之' + amount + '|' + amount + '(?:/|分之)' + amount + ')'
  const completed = new RegExp(
    '^(?:完成(?:进度|量|比例|率|度)?|做完|学完|写完|看完|读完|学习了|复习了|预习了|练了|学了|做了|看了|写了|读了|进度)(?:是|为|到|达到|了|:)?(' +
      portion +
      ')(?:的?(?:任务|进度|内容|作业|课程|练习|题目))?(?:了|啦)?$',
  )
  const left = new RegExp(
    '^(剩余|剩下|剩|还剩下|还剩|还差|还有|余下)?(?::|为|是)?(' +
      portion +
      ')(?:的?(?:任务|内容|作业|课程|练习|题目))?((?:还)?(?:未|没|没有)(?:完成|做|学|写|读|看|练)(?:完)?)?$',
  )
  const timeAction =
    /^(?:学习时长|学习用时|学习时间|总用时|总耗时|时间用了|用时|用了|用掉了?|用去了?|花了|花费了?|花掉了|花时|耗时|耗费了?|耗了|学习了|学了|看了|读了|做了|复习了|练了|预习了|自习了|投入了|时长)(?:为|是|:)?/
  const minuteAmount = new RegExp('^(' + amount + ')(?:分钟?|min(?:ute)?s?)$', 'i')
  const hourAmount = new RegExp('^(' + amount + ')(?:个)?(半)?(?:小时|h(?:ours?)?)(.*)$', 'i')
  function countText(value) {
    if (/^\d/.test(value)) return Number(value)
    const v = value.replace(/两/g, '二').replace(/〇/g, '零')
    if (!/^(?:[一二三四五六七八九]百零?)?(?:[一二三四五六七八九]?十)?[零一二三四五六七八九]?$/.test(v))
      return NaN
    const hundred = v.indexOf('百')
    if (hundred !== -1) {
      const tail = v.slice(hundred + 1)
      if (tail && !/^(?:零[一二三四五六七八九]|[一二三四五六七八九]十[一二三四五六七八九]?)$/.test(tail))
        return NaN
      return chinese(v[0]) * 100 + chinese(tail)
    }
    return chinese(v)
  }
  function fraction(token) {
    if (token === '一半') return 50
    if (token.startsWith('百分之')) return countText(token.slice(3))
    if (token.endsWith('%')) return countText(token.slice(0, -1))
    if (token.endsWith('成')) return 10 * countText(token.slice(0, -1))
    const pair = token.split(/\/|分之/).map(countText)
    const [a, b] = token.includes('分之') ? pair.reverse() : pair
    return Number.isInteger(a) && Number.isInteger(b) && b > 0 ? (100 * a) / b : NaN
  }
  function durationText(t) {
    if (/^半个?小时$/.test(t)) return 30
    const min = minuteAmount.exec(t)
    if (min) return countText(min[1])
    const hour = hourAmount.exec(t)
    if (!hour) return NaN
    const h = countText(hour[1]),
      tail = hour[3]
    if (!tail && !hour[2]) return h * 60
    if (!Number.isInteger(h)) return NaN
    if (hour[2]) return tail ? NaN : h * 60 + 30
    if (tail === '半') return h * 60 + 30
    const extra = minuteAmount.exec(tail.replace(/^零(?=[一二三四五六七八九])/, ''))
    const m = extra ? countText(extra[1]) : NaN
    return m < 60 ? h * 60 + m : NaN
  }
  // Duration rules are separate from availability. A worked example, a
  // preference or a single step in a method is not a standing constraint.
  const paceDate = new RegExp('^' + dateText.replace('|每天|', '|'))
  const paceStudy = /^(?:连续)?(?:学习?|自习|专注(?:学习)?)(?:的)?(?:总)?(?:时间段|时长|时间|时段|段)?/
  const paceUpper =
    /^(?:(?:不(?:能|得|要|可|许)?|别)超(?:过|出)?|不长于|不多于|最多|至多|最长|上限|只能|限制在|控制在)(?:是|为|:|只)?/
  const paceLower = /^(?:至少|最少|不少于|不得少于|不能少于|不低于|不短于|最短)(?:为|要|需|有|:)?/
  const paceCycle =
    /^(?:每(?:次|轮|段)?|(?=学[^,、]{1,24}后))(?:连续)?(?:学习?|自习|专注(?:学习)?)(?:满|够)?([^,、]{1,24}?)(?:之后|以后|后)?[,、]?((?:就|都|应|再|要|需|必须|然后|至少|最少){0,4}(?:休息|歇一歇|歇|停歇)[^,、]{1,30})$/
  const between =
    /^(?:(?:(?:相邻的?|每)?(?:两|2|各)?(?:次|段|个)?(?:学习|自习)(?:时间段|时段|任务|单元|段)?|(?:相邻的?|每)?(?:两|2)(?:个任务|段)|相邻的?(?:任务|时段)|段)(?:之间|中间|间(?!隔)|(?=间隔))|每(?:次|段|轮)学习(?:完|结束)?(?:之后|以后|后)|课间(?=.{0,6}(?:休息|间隔)))/
  const paceSoft =
    /[?「」“”"『』]|比如|例如|举例|例子|示例|假设|假如|如果|倘若|或者|二选一|随意|弹性|不固定|不强制|不要求|不希望|不想|不再|不用|不需要|不必|无需|不要按|不要套|不是|并非|取消|作废|仅供|参考|可选|建议|偏好|偏爱|喜欢|习惯|往常|平时|通常|一般|以前|过去|原来|原先|曾经|之前|上学期|阶段|番茄|试试|试着|能否|可否|可以吗|能不能|行吗|是否|看状态/
  const paceHint = (t) =>
    /(?:分钟|小时|刻钟|[\d一二两三四五六七八九十百]分|min|hour|h\b)/i.test(t) &&
    /(?:每学|每次|单次|每段|单段|每轮|连续学|间隔|课间.{0,6}休息|(?:任务|段)之?间|学.{0,30}(?:休息|分钟后|小时后)|最多|至多|最长|不.{0,2}超|上限|只能|控制在|限制在|以内|以下)/.test(
      t,
    )
  function durationLimit(s) {
    const n = /^[一二两三]刻钟$/.test(s) ? chinese(s[0]) * 15 : durationText(s)
    return Number.isInteger(n) && n > 0 && n <= 1440 ? n : null
  }
  // A course count is distinct from a minute budget. Keep both constraints
  // when stated. Never infer counts from exercise repetitions or activities.
  const countHint =
    /(?:每天|一天|单日|当天|全天|最多|只允许|只排|只上|只安排).{0,22}(?:次|节|堂|个学习时段|只学|仅学|只允许学)/
  const countRule =
    /^(?:每天|一天|单日|当天|全天)(?:的)?(?:学习次数|学习|排课|自习)?(最多|至多|只允许|只能|只|仅限|仅|不超过|不能超过|不得超过|上限为|限)?(安排学习|安排|排|上|学习|学|自习|复习)?([0-9零〇一二两三四五六七八九十]{1,3})(?:次(?:课|学习|自习)?|节(?:课)?|堂(?:课)?|个学习时段)$/
  function sessionCount(t) {
    const body = t.replace(/^((?:每天|一天|单日|当天|全天))(?:共|合计|累计|总计|一共|总共)/, '$1')
    const exact = /^(.*(?:次|节|堂))(.{1,18}?)(?:的)?课$/.exec(body)
    const length = exact && durationLimit(exact[2])
    const m = countRule.exec(length ? exact[1] : body)
    if (!m || (!m[1] && m[2] === '上')) return null
    const n = countText(m[3])
    if (!Number.isInteger(n) || n < 0 || n > 64) return null
    return length ? { maxSessions: n, minSession: length, maxSession: length } : { maxSessions: n }
  }
  // Require both a *session* and an explicit bound. A daily target, a
  // suggested length, or the duration of a break cannot set a study floor.
  const sessionActivity = /^(?:连续|连贯地?)?(?:学习?|自习|专注(?:学习)?|做题|刷题|练习|复习|预习|看书)/
  const sessionLower = /^(?:至少|最少|最短|下限|不(?:能|得|可|要)?(?:少于|低于|短于))(?:为|是|要|需|有|:)?/
  function sessionBound(text) {
    let body = text.replace(/^每天(?=每|单|一次)/, '')
    const action = sessionActivity.exec(body)?.[0]
    if (action) body = body.slice(action.length)
    const unit = /^(?:(?:每|单)(?:次|段|轮)|一次|每个学习(?:时段|单元))(?:的)?/.exec(body)
    if (!unit && !/^(?:连续|连贯)/.test(action || '')) return null
    body = body
      .slice(unit?.[0].length || 0)
      .replace(/^(?:都|要|必须|需){0,2}/, '')
      .replace(sessionActivity, '')
      .replace(/^(?:的)?(?:学习)?(?:时长|时间|时段)/, '')
    const floor = sessionLower.test(body) || /(?:起步?|以上)$/.test(body)
    const ceiling = paceUpper.test(body) || /(?:以内|以下)$/.test(body)
    if (floor === ceiling) return null
    const n = durationLimit(
      body
        .replace(floor ? sessionLower : paceUpper, '')
        .replace(/^持续/, '')
        .replace(sessionActivity, '')
        .replace(/(?:起步?|以上|以内|以下)$/, ''),
    )
    return n ? { [floor ? 'minSession' : 'maxSession']: n } : null
  }
  function restLimit(text) {
    const t = text
      .replace(/^(?:就|都|应|再|要|需|必须|然后){0,4}/, '')
      .replace(paceLower, '')
      .replace(/^(?:休息|间隔|停歇|歇一歇|歇|留出|预留|留)(?:时间)?(?:为|:)?/, '')
      .replace(paceLower, '')
      .replace(/(?:的)?(?:休息时间|休息|间隔)$/, '')
    return durationLimit(t)
  }
  function paceClause(t, dated, allowDailyShorthand = false) {
    t = t.replace(/^每天(?=每|单次|单段|连续学)/, '')
    const cycle = paceCycle.exec(t)
    if (cycle) {
      const maxSession = durationLimit(cycle[1]),
        minBreak = restLimit(cycle[2])
      return maxSession && minBreak ? { maxSession, minBreak } : null
    }
    const split = between.exec(t)
    if (split) {
      const minBreak = restLimit(t.slice(split[0].length))
      return minBreak ? { minBreak } : null
    }
    const session = /^(?:(?:每|单)(?:次|段|个|轮|节)(?:的)?|(?=连续学|学习时段|学习段))/.exec(t)
    const daily = /^(?:每天|一天|单日|当天|全天)(?:的)?/.exec(t)
    if (!session && !daily && !dated) return null
    let body = t
      .slice((session || daily)?.[0].length || 0)
      .replace(/^(?:我|都|一共|总共|累计|总计|合计|共|可以|可|安排){0,4}/, '')
      .replace(/^总(?=学习)/, '')
    if (session) body = body.replace(/^(?:时长|时间)/, '')
    const first = paceStudy.test(body)
    body = body.replace(paceStudy, '').replace(/^(?:总共|累计|总计|合计|一共)/, '')
    if (!paceUpper.test(body) && !/(?:以内|以下)$/.test(body)) return null
    body = body
      .replace(paceUpper, '')
      .replace(paceUpper, '')
      .replace(/^(?:安排|持续|允许)/, '')
    // In the study profile, isolated “每段不超过…” is a common shorthand.
    // An explicit activity before the unit would fail the anchored match.
    if (!first && !paceStudy.test(body) && !/^(?:每|单)(?:段|次)/.test(t) && !(allowDailyShorthand && daily))
      return null
    const n = durationLimit(body.replace(paceStudy, '').replace(/(?:以内|以下)$/, ''))
    return n ? { [session ? 'maxSession' : 'maxDaily']: n } : null
  }
  function* paceSentences(text) {
    // A date or an example heading may precede several lines of preferences.
    let heading = ''
    for (const line of text.split('\n')) {
      if (!line) {
        heading = ''
        continue
      }
      if ((line.length <= 80 && line.endsWith(':') && !paceHint(line)) || paceDate.exec(line)?.[0] === line) {
        heading = line + ','
        continue
      }
      for (const sentence of line.split(/[。;!]+/)) if (sentence) yield heading + sentence
    }
  }
  function pacing(text, date, anchor = date, { includeMinimum = false } = {}) {
    const target = ordinal(date, true),
      base = ordinal(anchor, true)
    const out = { maxSession: null, minBreak: null, maxDaily: null, warnings: [] }
    if (includeMinimum) out.minSession = null
    if (typeof text !== 'string' || !text.trim()) return out
    const values = {},
      warnings = new Set()
    if (text.length > 30000) warnings.add('文字超过 30000 字，末尾部分未核对学习节奏。')
    const original = normalizeText(text.slice(0, 30000)).replace(
      /(?:而且|并且|同时|且|并)(?=每|单|两次|两段|学习时段|相邻|连续)/g,
      ',',
    )
    const hinted = (t) =>
      paceHint(t) ||
      (includeMinimum && countHint.test(t)) ||
      (includeMinimum &&
        /一次|连贯|连续|每个学习(?:时段|单元)/.test(t) &&
        /至少|最少|最短|下限|少于|低于|短于|起步?|以上/.test(t))
    for (const line of paceSentences(original)) {
      if (!hinted(line)) continue
      // “做题喜欢连贯性的，一次至少半小时” has a distinct explicit
      // instruction. Keep examples, hypothetical statements and negations soft.
      const sentence = includeMinimum
        ? line.replace(
            /(^|[,、])我?(?:做题|学习|刷题)?喜欢(?:做题|学习|刷题)?(?:连贯|连续)(?:性|一点)?的?(?=[,、])/,
            '$1',
          )
        : line
      const soft =
        ambiguous.test(sentence) ||
        paceSoft.test(sentence) ||
        /都行|也行|也可以|灵活|不强求|不限|除外|除非|除了|排除|例外|另算|不适用|不(?:能)?执行|不限制|没(?:有)?限制|不按|别按/.test(
          sentence,
        ) ||
        /每(?:隔)?[\d一二两三四五六七八九十]+(?:轮|组)|,(?:再|然后|最后|接着|接下来)(?:学|做|练|看|复习|刷|写|预习)/.test(
          sentence,
        )
      const unrelated = /跑步|慢跑|运动|健身|游泳|骑行|散步|通勤|午睡|视频|音频|剪辑|广告|演讲|段落/.test(
        sentence,
      )
      const clauses = sentence.split(/[,、]+/)
      let dates = [],
        afterCount = -1,
        adjacent = -1
      for (let i = 0; i < clauses.length; i++) {
        let t = clauses[i]
          .replace(/^(?:我|本人|请|帮我|给我|要求|必须|规定|学习节奏|学习要求|现在|:){0,6}/, '')
          .replace(/^每(?=周)/, '')
        const here = []
        for (let m; here.length < 10 && (m = paceDate.exec(t));) {
          here.push(m[0])
          t = t.slice(m[0].length).replace(/^(?:和|与|及|的|:)/, '')
        }
        if (here.length) dates = here
        if (dates.length && !dates.some((d) => matchesDate(d, target, base))) continue
        t = t.replace(/^(?:我|请|都|要求|必须|:){0,4}/, '')
        // “每次至少半小时，最多一小时” shares the same unit. Never
        // carry it into another date, another sentence or a daily amount.
        if (adjacent === i && !here.length && (sessionLower.test(t) || paceUpper.test(t))) t = '每次' + t
        const dated = dates.length === 1 && !/工作日|周末|(?:至|-|到|~|—|–|→)/.test(dates[0])
        const count =
          includeMinimum &&
          (sessionCount(t) ||
            (dated && /^(?:最多|只允许|只排|只上|只安排)/.test(t) && sessionCount('当天' + t)))
        const exact = afterCount === i && !here.length && /^(?:每次|每节课?|每堂课?)(?:学习)?(.+)$/.exec(t)
        const exactMinutes = exact && durationLimit(exact[1])
        if (includeMinimum)
          t = t.replace(/^((?:每天|一天|单日|当天|全天))(?:只允许|仅|只)(?=学习?)/, '$1最多')
        if (!hinted(t) && !exactMinutes) continue
        if (!count && !exactMinutes && !paceHint(t) && countHint.test(t)) continue
        if (soft || (unrelated && !/学|自习|专注/.test(t))) {
          warnings.add('有学习节奏带有条件、示例或偏好，保留原话，未自动设为时长限制。')
          continue
        }
        const pair = t + ',' + (clauses[i + 1] || '')
        const combined = paceCycle.exec(pair)
        if (combined && durationLimit(combined[1])) {
          t = pair
          i++
        }
        if (count) afterCount = i + 1
        const choice =
          count ||
          (exactMinutes && { minSession: exactMinutes, maxSession: exactMinutes }) ||
          (includeMinimum && sessionBound(t)) ||
          paceClause(t, dates.length > 0, includeMinimum)
        if (includeMinimum && (choice?.minSession || (choice?.maxSession && !choice.minBreak)))
          adjacent = i + 1
        const groupTotal =
          choice?.maxDaily &&
          !/^(?:每天|一天|单日|当天|全天)/.test(t) &&
          (dates.length > 1 || dates.some((d) => /工作日|周末|周.+(?:至|-|到|~)/.test(d)))
        if (!choice || groupTotal) {
          warnings.add(
            includeMinimum
              ? '有学习节奏未明确单次时长限制、休息间隔或每天总量，暂未自动限制。'
              : '有学习节奏未明确单次上限、休息间隔或每天总量，暂未自动限制。',
          )
          continue
        }
        for (const [key, n] of Object.entries(choice)) {
          const priority = dates.length ? 1 : 0
          if (!values[key] || priority > values[key].priority) values[key] = { priority, limits: new Set() }
          if (priority === values[key].priority) values[key].limits.add(n)
        }
      }
    }
    const names = {
      maxSessions: '每天学习次数上限',
      minSession: '单次学习下限',
      maxSession: '单次学习上限',
      minBreak: '休息间隔',
      maxDaily: '每天学习上限',
    }
    for (const [key, { limits }] of Object.entries(values)) {
      if (limits.size === 1) out[key] = [...limits][0]
      else warnings.add(names[key] + '出现多个不同数值，暂未自动限制。')
    }
    if (out.minSession && out.maxSession != null && out.minSession > out.maxSession) {
      warnings.add(
        '单次学习下限 ' + out.minSession + ' 分钟超过上限 ' + out.maxSession + ' 分钟，暂只采用上限。',
      )
      out.minSession = null
    }
    out.warnings = [...warnings]
    return out
  }
  function selfReport(clause) {
    let t = clause
    for (let i = 0; i < 10; i++) {
      const next = t.replace(
        /^(?:不过|但(?:是)?|而且|其实|结果|我|本人|这次|本次|本节课|这节课|今天|本时段|这个时段|这段时间|目前|现在|任务|整体|实际(?:上)?|最后|最终|总共|一共|总计|共|只|仅|才|刚刚|已经|已|就)/,
        '',
      )
      if (next === t) break
      t = next
    }
    if (!t) return null
    const done = completed.exec(t)
    if (done) return ['percent', fraction(done[1])]
    const pending = left.exec(t)
    if (pending && (pending[1] || pending[3])) return ['percent', 100 - fraction(pending[2])]
    if (
      /^(?:全(?:部|都)?|都|均|完全|所有任务都)?(?:已|已经)?(?:完成|做完|学完|写完|看完|读完)(?:了|啦|完毕)?$/.test(
        t,
      ) &&
      clause !== '完成'
    )
      return ['percent', 100]
    if (/^(?:完全|根本|一点都|一点也|还|尚)?(?:没|未|没有)(?:开始|动手|学|做|写|看|读)(?:习)?$/.test(t))
      return ['percent', 0]
    if (/实际|已/.test(clause)) t = t.replace(/^学习(?=[\d零一二两三四五六七八九十半])/, '学习了')
    const clock = timeAction.exec(t)
    if (!clock) return null
    const value = t.slice(clock[0].length)
    if (!/(?:分(?:钟)?|小时|小时半|min(?:ute)?s?|h(?:ours?)?)$/i.test(value)) return null
    return ['minutes', durationText(value)]
  }
  // Match the complete clause, or two explicit reports in the same clause.
  // Substrings such as the “50%” in a question or formula are not evidence.
  function reports(clause) {
    const one = selfReport(clause)
    if (one) return [one]
    for (const split of clause.matchAll(/并且|并|且|实际|用了|耗时|用时|花了|只|完成|做完|剩下|还剩/g)) {
      if (!split.index) continue
      const a = selfReport(clause.slice(0, split.index))
      if (!a) continue
      const b = selfReport(clause.slice(split.index).replace(/^(?:并且|并|且)/, ''))
      if (b && a[0] !== b[0]) return [a, b]
    }
    return []
  }
  function suggest(f) {
    const out = { percent: null, minutes: null }
    if (!object(f) || (f.percent != null && f.minutes != null)) return out
    const candidates = { percent: new Set(), minutes: new Set() }
    let unfinished = false,
      none = false
    for (const field of ['done', 'remaining']) {
      if (typeof f[field] !== 'string' || !f[field].trim()) continue
      if (f[field].length > 12000) return out
      // Drop complete quotations before splitting, including any interior
      // punctuation. "Actual" in a quoted example cannot reset its scope.
      const value = f[field]
        .normalize('NFKC')
        .replace(/[⁄∕]/g, '/')
        .replace(/[ \t]+/g, '')
        .replace(/“[^“”]*”|‘[^‘’]*’|「[^「」]*」|"[^"]*"|'[^']*'/g, '[引文]')
      if (field === 'remaining' && isNone(value)) none = true
      let speculative = false
      for (const sentence of value.split(/[。!;\r\n]+/)) {
        if (!sentence) continue
        if (
          /[?"“”‘’「」]|如果|假如|假设|要是|例如|比如|题设|题干|题面|题中|题目要求|题目中|题目里|举例|示例|原文|课件中/.test(
            sentence,
          )
        ) {
          speculative = true
          continue
        }
        for (const raw of sentence.split(/[,、]+/)) {
          const clause = raw.replace(/\.$/, '')
          if (!clause || clause.length > 120) continue
          if (
            /^(?:我|本人|本次|今天)?(?:实际|最终|最后)|^(?:今天我|我今天|我已|我用了|我完成了|我做完了)/.test(
              clause,
            )
          )
            speculative = false
          if (
            /计划|目标|准备|希望|想要|打算|应该|预计|预期|下次|明天|昨天|估计|大概|大约|也许|可能|或许|差不多|好像|猜|左右|老师|同学|要求|正确率|错误率|算错率|得分率|公式|规定|至少|至多|争取/.test(
              clause,
            )
          )
            speculative = true
          if (speculative) continue
          const entries = reports(clause)
          if (entries.length) {
            for (const [k, n] of entries) candidates[k].add(n)
          } else {
            if (
              /^(?:(?:又|另外|再|还|先|分别|每次|每题).*(?:用了|花了|学了|耗时|用时|花费)|不是).*(?:分钟|小时)/.test(
                clause,
              )
            )
              candidates.minutes.add(NaN)
            if (
              /^(?:又|另外|再|还|先|分别|不是|未完成).*(?:%|分之|\/|一半|[\d一二三四五六七八九十]成)/.test(
                clause,
              )
            )
              candidates.percent.add(NaN)
            // An unrecognised subject can refer to another person or an
            // exercise statement. Do not silently inherit it in the next clause.
            if (/(?:完成|做完|学完|用了|花了|耗时|用时).*(?:%|分之|\/|一半|成|分钟|小时)/.test(clause))
              speculative = true
            if (!isNone(clause) && (field === 'remaining' || /(?:还|没|未|剩|卡在|不懂|没做完)/.test(clause)))
              unfinished = true
          }
        }
      }
    }
    const { percent, minutes } = candidates
    if (f.percent == null && percent.size === 1) {
      const [p] = percent,
        rounded = Math.round(p)
      if (
        p >= 0 &&
        p <= 100 &&
        (!none || p === 100) &&
        (!unfinished || p < 100) &&
        (rounded === p || (rounded > 0 && rounded < 100))
      )
        out.percent = rounded
    }
    if (f.minutes == null && minutes.size === 1) {
      const [m] = minutes
      if (Number.isInteger(m) && m >= 0 && m <= 1440) out.minutes = m
    }
    return out
  }

  const api = Object.freeze({ analyze, reconcile, rules, pacing, suggest, completion, finishNote })
  if (typeof module !== 'undefined' && module.exports) module.exports = api
  root.Cadence = api
})(globalThis)
