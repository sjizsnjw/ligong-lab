// iCalendar schedule import and private plan export, RFC 5545 §§ 3.1, 3.3,
// 3.6.1, 3.8.4, 3.8.5. https://www.rfc-editor.org/rfc/rfc5545.html
// Only wall-clock occupancy leaves the reader. UID and recurrence identifiers
// are temporary local keys. No attachment, link or alarm is followed.
;((root) => {
  'use strict'
  const minute = 60000,
    day = 86400000,
    days = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA']
  const pad = (n) => String(n).padStart(2, '0')
  const hm = (m) => pad(Math.floor(m / 60)) + ':' + pad(m % 60)
  const mod = (n, d) => ((n % d) + d) % d
  const weekday = (d) => mod(d + 4, 7)
  const parts = (d) => [
    d.getUTCFullYear(),
    d.getUTCMonth(),
    d.getUTCDate(),
    d.getUTCHours(),
    d.getUTCMinutes(),
    d.getUTCSeconds(),
  ]
  const localAt = (wall) => new Date(...parts(new Date(wall))).getTime()
  const invalid = Symbol('invalid'),
    limit = Symbol('limit')
  function ensure(ok) {
    if (!ok) throw invalid
  }
  const skip = (message) => {
    throw new Notice(message)
  }
  class Notice extends Error {}
  const malformed = '有日历事件的日期、结束时间或格式不完整，未计入。请核对原课表。'
  const tooLarge = '日历过大或重复规则过于复杂，未导入。请只导出本学期的课表。'
  const recurrenceError = '有不支持或不确定的重复规则，相关事件未计入。请核对原课表。'
  function calendarDay(s) {
    if (typeof s !== 'string' || !/^([1-9]\d{3})-(\d\d)-(\d\d)$/.test(s)) return null
    const stamp = Date.parse(s + 'T00:00:00Z')
    if (!Number.isFinite(stamp) || new Date(stamp).toISOString().slice(0, 10) !== s) return null
    return stamp / day
  }
  const used = new Set([
    'UID',
    'DTSTART',
    'DTEND',
    'DURATION',
    'EXDATE',
    'RDATE',
    'RRULE',
    'EXRULE',
    'STATUS',
    'TRANSP',
    'RECURRENCE-ID',
    'SEQUENCE',
    'DTSTAMP',
    'LAST-MODIFIED',
    'X-MICROSOFT-CDO-BUSYSTATUS',
  ])
  // Frequently encountered Outlook identifiers. Canonical territory 001
  // mappings checked against the Unicode CLDR windowsZones.xml table:
  // https://github.com/unicode-org/cldr/blob/main/common/supplemental/windowsZones.xml
  const outlook = new Map([
    ['china standard time', 'Asia/Shanghai'],
    ['taipei standard time', 'Asia/Taipei'],
    ['singapore standard time', 'Asia/Singapore'],
    ['tokyo standard time', 'Asia/Tokyo'],
    ['korea standard time', 'Asia/Seoul'],
    ['gmt standard time', 'Europe/London'],
    ['w. europe standard time', 'Europe/Berlin'],
    ['eastern standard time', 'America/New_York'],
    ['central standard time', 'America/Chicago'],
    ['mountain standard time', 'America/Denver'],
    ['pacific standard time', 'America/Los_Angeles'],
  ])
  function splitOutside(s, char, first = false) {
    const values = []
    let quoted = false,
      start = 0
    for (let i = 0; i < s.length; i++) {
      if (s[i] === '"') quoted = !quoted
      if (!quoted && s[i] === char) {
        values.push(s.slice(start, i))
        start = i + 1
        if (first) return [...values, s.slice(start)]
      }
    }
    ensure(!quoted)
    return [...values, s.slice(start)]
  }
  function property(line) {
    ensure(line.length <= 16384)
    const [head, value] = splitOutside(line, ':', true)
    ensure(head && head.length <= 512 && value != null && value.trim())
    const [key, ...items] = splitOutside(head, ';')
    const params = Object.create(null)
    for (const item of items) {
      const equal = item.indexOf('=')
      ensure(equal > 0)
      const name = item.slice(0, equal).toUpperCase()
      const v = item.slice(equal + 1).trim()
      ensure(v && !(name in params))
      params[name] = v[0] === '"' && v.endsWith('"') ? v.slice(1, -1) : v
    }
    return { key: key.toUpperCase(), params, value: value.trim() }
  }
  function parse(text, warn) {
    ensure(typeof text === 'string')
    if (text.length > 3000000) throw limit
    ensure(text.trim())
    const lines = text
      .replace(/^\uFEFF/, '')
      .replace(/\r\n?/g, '\n')
      .replace(/\n[ \t]/g, '')
      .split('\n', 80001)
    if (lines.length > 80000) throw limit
    const stack = [],
      events = []
    let calendar = null,
      current = null,
      seen = false
    for (const line of lines) {
      if (!line) continue
      const header = /^(BEGIN|END):([A-Za-z0-9-]{1,32})\s*$/i.exec(line)
      if (header) {
        const type = header[2].toUpperCase()
        if (header[1].toUpperCase() === 'BEGIN') {
          if (stack.length >= 10) throw limit
          if (type === 'VCALENDAR') {
            ensure(!stack.length)
            calendar = {}
            seen = true
          }
          if (type === 'VEVENT') {
            ensure(stack.length === 1 && stack[0] === 'VCALENDAR')
            if (events.length >= 5000) throw limit
            current = { calendar, fields: new Map(), bad: false }
          }
          stack.push(type)
        } else {
          ensure(stack.pop() === type)
          if (type === 'VEVENT') {
            events.push(current)
            current = null
          }
          if (type === 'VCALENDAR') calendar = null
        }
        continue
      }
      if (stack.length === 1 && stack[0] === 'VCALENDAR') {
        if (/^METHOD:/i.test(line)) calendar.cancel = /^METHOD:CANCEL\s*$/i.test(line)
        if (/^X-WR-TIMEZONE:/i.test(line)) calendar.zoneHint = true
        continue
      }
      if (!current || stack.at(-1) !== 'VEVENT') continue
      const key = /^([A-Za-z0-9-]{1,40})(?=[:;])/.exec(line)?.[1].toUpperCase()
      if (!used.has(key)) continue
      try {
        const item = property(line),
          all = current.fields.get(key) || []
        if (all.length && key !== 'EXDATE' && key !== 'RDATE') throw invalid
        if (all.length >= 512) throw limit
        all.push(item)
        current.fields.set(key, all)
      } catch (e) {
        if (e === limit) throw e
        current.bad = true
      }
    }
    ensure(!stack.length && seen)
    if (!events.length) warn('日历内没有可读取的 VEVENT 事件。')
    return events
  }
  const one = (e, key) => e.fields.get(key)?.[0]
  const value = (e, key) => one(e, key)?.value || ''
  const upper = (e, key) => value(e, key).toUpperCase()
  const cancelled = (e) => e.calendar.cancel || /^(?:CANCELLED|CANCELED)$/.test(upper(e, 'STATUS'))
  const transparent = (e) =>
    upper(e, 'TRANSP') === 'TRANSPARENT' || upper(e, 'X-MICROSOFT-CDO-BUSYSTATUS') === 'FREE'
  function clocks(warn) {
    const formats = new Map()
    let remaining = 90000
    const tick = () => {
      if (--remaining < 0) throw limit
    }
    function offset(epoch, zone) {
      if (zone === 'UTC') return 0
      if (!zone) return -new Date(epoch).getTimezoneOffset() * minute
      tick()
      if (!formats.has(zone)) {
        if (formats.size >= 32) throw limit
        let format
        try {
          if (/^[A-Za-z_][A-Za-z0-9_+./-]{0,95}$/.test(zone))
            format = new Intl.DateTimeFormat('en-US', {
              calendar: 'gregory',
              numberingSystem: 'latn',
              timeZone: zone,
              hourCycle: 'h23',
              year: 'numeric',
              month: '2-digit',
              day: '2-digit',
              hour: '2-digit',
              minute: '2-digit',
              second: '2-digit',
            })
        } catch {}
        formats.set(zone, format)
      }
      const format = formats.get(zone)
      if (!format) skip('有未知或自定义时区，无法换算的事件未计入。请将原课表导出为标准时区或 UTC。')
      const fields = Object.create(null)
      for (const p of format.formatToParts(epoch)) if (p.type !== 'literal') fields[p.type] = Number(p.value)
      return (
        Date.UTC(fields.year, fields.month - 1, fields.day, fields.hour, fields.minute, fields.second) - epoch
      )
    }
    function instant(wall, zone, generated = false) {
      if (zone === 'UTC') return wall
      if (!zone) {
        const local = localAt(wall)
        if (local + offset(local, '') === wall) return local
        if (generated) return null
        warn('存在夏令时跳过的本地时刻，按跳时前的偏移量换算了明确日期。')
        return local
      }
      const before = offset(wall - 36 * 3600000, zone),
        after = offset(wall + 36 * 3600000, zone)
      if (before === after) return wall - before
      // In a repeated hour RFC 5545 selects the first occurrence.
      for (const delta of [Math.max(before, after), Math.min(before, after)]) {
        if (offset(wall - delta, zone) === delta) return wall - delta
      }
      if (generated) return null
      warn('存在夏令时跳过的本地时刻，按跳时前的偏移量换算了明确日期。')
      return wall - before
    }
    function date(field, fallback = '') {
      ensure(field)
      const m = /^([1-9]\d{3})(\d\d)(\d\d)(?:T(\d\d)(\d\d)(\d\d)?(Z)?)?$/i.exec(field.value)
      ensure(m)
      const all = !m[4],
        type = field.params.VALUE?.toUpperCase()
      ensure(!type || type === (all ? 'DATE' : 'DATE-TIME'))
      const ms = Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0))
      ensure(
        new Date(ms).toISOString().slice(0, 10) === m[1] + '-' + m[2] + '-' + m[3] &&
          (all || (+m[4] < 24 && +m[5] < 60 && +(m[6] || 0) < 60)),
      )
      if (!all && !m[6]) warn('有事件只提供小时和分钟，按整分钟处理。')
      const tz = field.params.TZID?.replace(/^\//, '')
      ensure(!(m[7] && tz))
      if (all && tz) warn('全天事件按日历上的日期处理，不做时差平移。')
      const mapped = tz && outlook.get(tz.toLowerCase())
      if (!all && mapped) warn('检测到 Windows 时区名称，已按对应标准时区换算。')
      const zone = all ? '' : m[7] ? 'UTC' : mapped || tz || fallback
      const epoch = all ? ms : instant(ms, zone)
      return { all, wall: ms, zone, epoch }
    }
    return { date, instant, offset, tick, warn }
  }
  function duration(e, start, clock, parent) {
    const end = one(e, 'DTEND'),
      delta = value(e, 'DURATION')
    ensure(!(end && delta))
    if (end) {
      if (start.zone && !end.params.TZID && !/Z$/i.test(end.value))
        clock.warn('有定时事件只在开始时指定了时区，结束时间按同一时区处理。请核对原课表。')
      const to = clock.date(end, start.zone)
      ensure(start.all === to.all && to.epoch > start.epoch)
      if (start.all) return { dates: (to.wall - start.wall) / day, ms: 0 }
      return { dates: 0, ms: to.epoch - start.epoch }
    }
    if (delta) {
      const m =
        /^\+?P(?:(\d{1,5})W|(?:(\d{1,5})D)?(?:T(?:(\d{1,6})H)?(?:(\d{1,6})M)?(?:(\d{1,7})S)?)?)$/i.exec(delta)
      ensure(m && !/T$/i.test(delta))
      const dates = Number(m[1] || 0) * 7 + Number(m[2] || 0)
      const ms = 1000 * (Number(m[3] || 0) * 3600 + Number(m[4] || 0) * 60 + Number(m[5] || 0))
      ensure((dates > 0 || ms > 0) && (!start.all || !ms))
      return { dates, ms }
    }
    if (parent) return parent
    if (start.all) return { dates: 1, ms: 0 }
    skip('有定时事件未写结束时间或持续时长，无法确定占用范围。')
  }

  function targetDay(d, clock, warn) {
    const wall = d * day,
      start = localAt(wall),
      end = localAt(wall + day)
    ensure(end > start)
    const intervals = []
    const device = (t) => clock.offset(t, '')
    let fold = 0
    if (device(start) > device(end - 1000)) {
      let lo = start,
        hi = end
      while (hi - lo > minute) {
        const mid = lo + Math.floor((hi - lo) / minute / 2) * minute
        if (mid === lo) break
        if (device(mid) === device(start)) lo = mid
        else hi = mid
      }
      fold = hi
    }
    function add(a, b) {
      if (a >= b) return
      const from = Math.max(0, Math.floor(a / minute))
      const to = Math.min(1440, Math.ceil(b / minute))
      if (from < to) intervals.push([from, to])
    }
    function push(stamp, span) {
      const { epoch, zone } = stamp
      if (stamp.all) {
        if (stamp.wall <= wall && stamp.wall + span.dates * day > wall) add(0, day)
        return
      }
      if (epoch >= end) return
      const finish = (span.dates ? clock.instant(stamp.wall + span.dates * day, zone) : epoch) + span.ms
      if (finish <= start) return
      ensure(finish > epoch)
      const a = Math.max(start, epoch),
        b = Math.min(end, finish)
      // A repeated local hour has no separate representation in an HH:mm
      // timetable. Project each side of the fold, then union the occupied times.
      if (fold && a < fold && b >= fold) {
        add(a + device(a) - wall, fold + device(fold - 1000) - wall)
        if (b > fold) add(fold + device(fold) - wall, b === end ? day : b + device(b) - wall)
        if (b > fold) warn('夏令时回拨的重复小时按本地钟面时间合并，请核对当天时段。')
      } else add(a === start ? 0 : a + device(a) - wall, b === end ? day : b + device(b) - wall)
    }
    function busy() {
      const result = []
      intervals.sort((a, b) => a[0] - b[0] || a[1] - b[1])
      for (const [a, b] of intervals) {
        const prev = result.at(-1)
        if (prev && a <= prev[1]) prev[1] = Math.max(prev[1], b)
        else result.push([a, b])
      }
      return result.map(([a, b]) => ({ start: hm(a), end: hm(b), label: '日历占用' }))
    }
    return { start, end, d, push, busy }
  }
  const stampKey = (t) => (t.all ? 'D' : 'T') + t.epoch
  function repeats(raw, start, span, clock, target, warn, emit) {
    const rule = Object.create(null)
    if (raw.length > 512) skip(recurrenceError)
    for (const part of raw.toUpperCase().split(';')) {
      const pair = /^(FREQ|INTERVAL|COUNT|UNTIL|BYDAY|WKST)=([A-Z0-9,]+)$/.exec(part)
      if (!pair || pair[1] in rule) skip(recurrenceError)
      rule[pair[1]] = pair[2]
    }
    const weekly = rule.FREQ === 'WEEKLY'
    if ((!weekly && rule.FREQ !== 'DAILY') || (rule.COUNT && rule.UNTIL)) skip(recurrenceError)
    const positive = (v) => {
      if (!/^[1-9]\d{0,7}$/.test(v)) skip(recurrenceError)
      return +v
    }
    const step = positive(rule.INTERVAL || '1')
    const count = rule.COUNT ? positive(rule.COUNT) : Infinity
    const week = days.indexOf(rule.WKST || 'MO')
    const byDay = rule.BYDAY ? new Set(rule.BYDAY.split(',').map((k) => days.indexOf(k))) : null
    if (week === -1 || byDay?.has(-1)) skip(recurrenceError)
    let until = Infinity,
      byDate = false
    if (rule.UNTIL) {
      const u = clock.date({ value: rule.UNTIL, params: {} }, start.zone)
      byDate = u.all
      if (!byDate && start.all) skip(recurrenceError)
      if (byDate && !start.all) warn('有定时重复事件仅标注截止日期，按课程所在时区包含截止日整天处理。')
      if (!byDate && start.zone && !rule.UNTIL.endsWith('Z'))
        warn('有定时重复事件未写 UTC 截止时刻，按课程所在时区处理。')
      until = u.epoch
      if (byDate ? Math.floor(start.wall / day) * day > until : start.epoch > until)
        skip('有事件的重复截止时间早于首次开始，未计入。')
    }
    const first = Math.floor(start.wall / day)
    const time = start.wall - first * day
    if (byDay && !byDay.has(weekday(first))) skip('有事件起始星期与重复规则不一致，未计入。请核对原课表。')
    // Jump directly to the active period around the requested local date.
    // For DAILY, weekdays realign every seven jumps, even if step > 1.
    const base = weekly ? first - mod(weekday(first) - week, 7) : first
    const offsets = weekly
      ? [...(byDay || [weekday(first)])].map((w) => mod(w - week, 7)).sort((a, b) => a - b)
      : Array.from({ length: 7 }, (_, i) => i * step).filter((i) => !byDay || byDay.has(weekday(first + i)))
    const earlier = offsets.filter((i) => base + i < first).length
    const every = 7 * step
    const duration = span.dates + Math.ceil(span.ms / day)
    if (duration > 366) skip('持续超过一年的重复事件未计入，请核对原课表。')
    const minimum = Math.max(first, target.d - duration - (start.all ? 0 : 3))
    const maximum = target.d + (start.all ? 0 : 2)
    // Only COUNT near a cutoff can require looking back. A generated local
    // time inside a DST gap does not count. EXDATE, by contrast, still consumes
    // its original occurrence. Never enumerate an unbounded series.
    let finalDay = null
    function lastCountDay() {
      if (finalDay !== null) return finalDay
      let used = 0,
        visits = 0
      for (let period = base; period <= maximum; period += every) {
        for (const n of offsets) {
          const d = period + n
          if (d < first || d > maximum) continue
          if (++visits > 4096) skip('有重复事件的时间范围过长，未能核实夏令时下的次数上限。')
          clock.tick()
          if (d !== first && clock.instant(d * day + time, start.zone, true) === null) continue
          if (++used === count) return (finalDay = d)
        }
      }
      return (finalDay = maximum)
    }
    for (let d = minimum; d <= maximum; d++) {
      clock.tick()
      const period = Math.floor((d - base) / every),
        position = offsets.indexOf(mod(d - base, every))
      if (position < 0) continue
      const number = period * offsets.length + position + 1 - earlier
      const wall = d * day + time
      if (byDate && d * day > until) break
      const epoch = start.all ? wall : d === first ? start.epoch : clock.instant(wall, start.zone, true)
      if (epoch === null) continue
      if (!byDate && epoch > until) break
      if (number > count && (start.all || start.zone === 'UTC' || lastCountDay() < d)) break
      emit({ ...start, epoch, wall })
    }
  }
  function extraDates(event, name, start, clock, receive) {
    let count = 0
    for (const prop of event.fields.get(name) || []) {
      for (const raw of prop.value.split(',')) {
        if (++count > 512) skip(recurrenceError)
        if (raw.includes('/')) skip('日历中含独立时长的重复日期，相关事件未计入。')
        clock.tick()
        receive(clock.date({ ...prop, value: raw.trim() }, start.zone))
      }
    }
  }
  function schedule(e, start, span, overrides, clock, target, warn) {
    if (one(e, 'EXRULE')) skip(recurrenceError)
    const banned = new Set(overrides),
      dates = new Set(),
      instances = new Map()
    extraDates(e, 'EXDATE', start, clock, (t) => {
      if (t.all && !start.all) {
        warn('定时课程的全天排除日期按课程所在时区整天排除。')
        dates.add(t.wall / day)
      } else {
        ensure(t.all === start.all)
        banned.add(stampKey(t))
      }
    })
    function include(t) {
      if (banned.has(stampKey(t))) return
      if (dates.size) {
        const local = t.epoch + clock.offset(t.epoch, start.zone)
        if (dates.has(Math.floor(local / day))) return
      }
      instances.set(stampKey(t), t)
    }
    const rule = value(e, 'RRULE')
    if (rule) repeats(rule, start, span, clock, target, warn, include)
    else include(start)
    extraDates(e, 'RDATE', start, clock, (t) => {
      ensure(t.all === start.all)
      include(t)
    })
    for (const t of instances.values()) target.push(t, span)
  }
  function latest(prev, next) {
    if (!prev) return next
    if (prev.seq !== next.seq) return prev.seq > next.seq ? prev : next
    if (prev.stamp !== next.stamp) return prev.stamp > next.stamp ? prev : next
    if (cancelled(prev)) return prev
    return next
  }
  function groups(events, warn) {
    const result = new Map()
    for (const e of events) {
      const id = value(e, 'UID')
      const seq = value(e, 'SEQUENCE') || '0'
      const stamp = value(e, 'LAST-MODIFIED') || value(e, 'DTSTAMP')
      if (e.bad || id.length > 1024 || !/^\d{1,10}$/.test(seq)) {
        warn(malformed)
        continue
      }
      e.seq = Number(seq)
      e.stamp = /^\d{8}T\d{6}Z$/.test(stamp) ? stamp : ''
      const key = id || Symbol()
      let group = result.get(key)
      if (!group) result.set(key, (group = { master: null, exceptions: [] }))
      if (one(e, 'RECURRENCE-ID')) group.exceptions.push(e)
      else group.master = latest(group.master, e)
    }
    return result.values()
  }
  function renderGroup(group, clock, target, warn) {
    const master = group.master
    if (master && cancelled(master)) return
    let source, span
    if (master) {
      if (transparent(master) && !group.exceptions.length) return
      source = clock.date(one(master, 'DTSTART'))
      if (master.calendar.zoneHint && !source.all && !source.zone)
        warn('未标注具体时区的事件按设备本地时间读取。')
      span = duration(master, source, clock)
    }
    const overrides = new Map()
    for (const e of group.exceptions) {
      const field = one(e, 'RECURRENCE-ID')
      if (field.params.RANGE) skip('有会改变后续所有日期的改期记录，相关事件未计入。')
      const rec = clock.date(field, source?.zone)
      if (source) ensure(source.all === rec.all)
      const key = stampKey(rec)
      overrides.set(key, latest(overrides.get(key), e))
    }
    if (master && !transparent(master)) schedule(master, source, span, overrides.keys(), clock, target, warn)
    for (const e of overrides.values()) {
      if (cancelled(e) || transparent(e) || (master && transparent(master) && !one(e, 'TRANSP'))) continue
      try {
        ensure(!one(e, 'RRULE') && !one(e, 'RDATE'))
        const start = clock.date(one(e, 'DTSTART'))
        const length = duration(e, start, clock, source?.all === start.all ? span : null)
        target.push(start, length)
      } catch (err) {
        if (err === limit) throw err
        warn(err instanceof Notice ? err.message : malformed)
      }
    }
  }
  function read(text, date) {
    const warnings = new Set()
    const warn = (m) => {
      if (warnings.size < 14) warnings.add(m)
    }
    let busy = []
    try {
      const d = calendarDay(date)
      if (d === null) skip('请选择有效的本地日期。')
      const clock = clocks(warn),
        target = targetDay(d, clock, warn)
      const events = parse(text, warn)
      for (const group of groups(events, warn)) {
        try {
          renderGroup(group, clock, target, warn)
        } catch (err) {
          if (err === limit) throw err
          warn(err instanceof Notice ? err.message : malformed)
        }
      }
      busy = target.busy()
    } catch (err) {
      warn(
        err === limit
          ? tooLarge
          : err instanceof Notice
            ? err.message
            : '未能识别完整的 iCalendar 文件，请重新导出 .ics 课表。',
      )
    }
    return { busy, warnings: [...warnings] }
  }

  const timeString = (t) => typeof t === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(t)
  function field(v) {
    if (typeof v !== 'string' || v.length > 8000)
      throw Error('课程、任务或说明过长或缺失，请检查这一日的计划。')
    return v
      .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, '')
      .replace(/\\/g, '\\\\')
      .replace(/\r\n|[\r\n\u0085\u2028\u2029]/g, '\\n')
      .replace(/[;,]/g, '\\$&')
  }
  // Count UTF-8 octets including the leading continuation space. Iterating by
  // code point avoids splitting an emoji or a Chinese character across lines.
  function fold(line) {
    let bytes = 0,
      out = ''
    for (const c of line) {
      const p = c.codePointAt(0)
      const n = p < 128 ? 1 : p < 2048 ? 2 : p < 65536 ? 3 : 4
      if (bytes + n > 75) {
        out += '\r\n '
        bytes = 1
      }
      bytes += n
      out += p >= 0xd800 && p <= 0xdfff ? '\uFFFD' : c
    }
    return out
  }
  // Stable opaque event key, without exporting any local catalogue or
  // attachment identities. Not used for authentication or lookup on a server.
  function eventKey(date, s) {
    const identity =
      typeof s.id === 'string' && s.id && s.id.length <= 120
        ? s.id
        : [s.start, s.end, s.title, s.course].join('\n')
    let left = 2166136261,
      right = 5381
    for (const c of date + '|' + identity) {
      const n = c.codePointAt(0)
      left = Math.imul(left ^ n, 16777619)
      right = Math.imul(right, 33) ^ n
    }
    return (
      (left >>> 0).toString(16).padStart(8, '0') +
      (right >>> 0).toString(16).padStart(8, '0') +
      '@ligong-lab.local'
    )
  }
  function addEvents(plan, lines, keys, bounds) {
    const ordinal = calendarDay(plan?.date)
    if (ordinal === null) throw Error('无法导出无效的计划日期。')
    if (!Array.isArray(plan.slots) || !plan.slots.length) throw Error('这一天没有可导出的学习时段。')
    if (plan.slots.length > 1440) throw Error('一天的学习时段数量超出限制。')
    const date = plan.date.replaceAll('-', '')
    const parsed = typeof plan.at === 'string' && plan.at.length < 64 ? Date.parse(plan.at) : NaN
    const created = new Date(Number.isFinite(parsed) ? parsed : Date.now())
      .toISOString()
      .replace(/[-:]/g, '')
      .replace(/\.\d+Z$/, 'Z')
    if (!/^\d{8}T\d{6}Z$/.test(created)) throw Error('计划的生成时间无效。')
    for (const s of plan.slots) {
      if (!timeString(s?.start) || (!timeString(s.end) && s.end !== '24:00') || s.start >= s.end)
        throw Error('有学习时段缺少有效的开始或结束时间。')
      const title = field(s.title),
        course = field(s.course),
        method = field(s.method || ''),
        goal = field(s.goal || '')
      if (!title.trim() || !course.trim()) throw Error('计划中的课程或任务缺少名称。')
      if ((bounds.remaining -= title.length + course.length + method.length + goal.length) < 0)
        throw Error('日历内容过长，请按天分别导出。')
      const key = eventKey(date, s)
      if (keys.has(key)) throw Error('日历中有重复的任务编号，请先核对计划。')
      keys.add(key)
      const start = date + 'T' + s.start.replace(':', '') + '00'
      const finish =
        s.end === '24:00'
          ? new Date((ordinal + 1) * day).toISOString().slice(0, 10).replaceAll('-', '') + 'T000000'
          : date + 'T' + s.end.replace(':', '') + '00'
      if (!/^\d{8}T\d{6}$/.test(finish)) throw Error('跨日结束日期超出日历范围。')
      lines.push(
        'BEGIN:VEVENT',
        'UID:' + key,
        'DTSTAMP:' + created,
        'DTSTART:' + start,
        'DTEND:' + finish,
        'SUMMARY:' + course + ' · ' + title,
        'DESCRIPTION:学习方法　' + method + '\\n完成目标　' + goal,
        'CLASS:PRIVATE',
        'TRANSP:OPAQUE',
        'END:VEVENT',
      )
    }
  }
  function writeMany(plans) {
    if (!Array.isArray(plans) || !plans.length || plans.length > 90) throw Error('请选择 1 到 90 天的课表。')
    const lines = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//Ligong Lab//Personal Study Plan//ZH',
      'CALSCALE:GREGORIAN',
    ]
    const keys = new Set(),
      dates = new Set(),
      bounds = { remaining: 2000000 }
    for (const plan of plans) {
      if (calendarDay(plan?.date) === null) throw Error('无法导出无效的计划日期。')
      if (dates.has(plan.date)) throw Error('计划日期重复，请只选择这一天的一个版本。')
      dates.add(plan.date)
      if (Array.isArray(plan.slots) && !plan.slots.length) continue
      addEvents(plan, lines, keys, bounds)
    }
    if (!keys.size) throw Error('所选日期没有可导出的学习时段。')
    lines.push('END:VCALENDAR')
    return lines.map(fold).join('\r\n') + '\r\n'
  }
  const write = (plan) => writeMany([plan])
  const api = Object.freeze({ read, write, writeMany })
  if (typeof module !== 'undefined' && module.exports) module.exports = api
  root.CalendarFile = api
})(globalThis)
