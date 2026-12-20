// Read only excerpts selected by Sources.collect. Return local clock intervals,
// never cell contents, file labels, source identifiers or sheet addresses.
;((root) => {
  'use strict'
  const node = typeof module !== 'undefined' && module.exports
  if (node) {
    require('./cadence.js')
    require('./data-columns.js')
  }
  const notes = {
    limit: '课表选段较多，本机只核对了部分完整片段，其余请在生成时交由云端核对。',
    columns: '部分课表缺少明确的星期、时间或完整表头，未自动套用，请在生成时交由云端核对。',
    weeks: '部分课程涉及周次、单双周或调课，本机未推算，请在生成时交由云端核对。',
    hours: '部分节次或时段缺少明确起止钟点，本机未推算，请在生成时交由云端核对。',
    uncertain: '部分作息的日期、时间或用途不明确，未自动套用，请在生成时交由云端核对。',
    overlap: '课表中的可学习时间与占用重合，本机先避开占用，请核对。',
  }
  const clean = (s) => s.normalize('NFKC').replace(/\s+/g, '')
  const validDay = (s) => {
    if (typeof s !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(s)) return false
    const t = Date.parse(s + 'T00:00:00Z')
    return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === s
  }
  const week = '日一二三四五六'
  function dayName(s) {
    const d = clean(s)
      .replace(/星期|礼拜/g, '周')
      .replace(/^每周/, '周')
      .replace(/周天/g, '周日')
    if (/^周[一二三四五六日](?:[至到~-]周?[一二三四五六日])?$/.test(d)) return d
    if (/^周[1-7]$/.test(d)) return '周' + week[Number(d[1]) % 7]
    if (/^(每天|工作日|周末|今天|明天|后天)$/.test(d) || validDay(d)) return d
    const en = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
    const i = en.findIndex((name) =>
      [name, name.slice(0, 3)].some((v) => v.toLowerCase() === d.toLowerCase()),
    )
    return i < 0 ? '' : '周' + week[i]
  }

  const ordinal = '[零〇一二两三四五六七八九十0-9]{1,3}'
  const clock =
    '(?:凌晨|清晨|早上|上午|中午|午后|下午|傍晚|晚上|晚间|夜间|白天)?(?:\\d{1,2}:\\d{2}|' +
    ordinal +
    '[点时](?:半|整|一刻|三刻|钟|' +
    ordinal +
    '分?)?)'
  const range = new RegExp('^' + clock + '(?:一直)?[-~至到—–→](?:次日|第二天|翌日)?' + clock + '$')
  const period = new RegExp('^第?' + ordinal + '(?:[-~至到、,]' + ordinal + ')?节(?:课)?')
  const weekRule =
    /(?:单双|单|双|奇|偶|奇数|偶数|隔)周|[(\[]([单双奇偶])[)\]]|周次|第?[零〇一二两三四五六七八九十\d]{1,3}(?:[-~到至—–、,][零〇一二两三四五六七八九十\d]{1,3})?周(?![一二三四五六日天])|调课|补课通知|停课/
  const uncertain =
    /暂定|待定|不定期|可能|待确认|待通知|另行|届时|机动|取消|见备注|见原表|仅供|示例|例如|举例|假设|同上|同下|[?？]|^\s*[=+@]/
  function interval(value) {
    let text = clean(value)
    if (period.test(text))
      text = text
        .replace(period, '')
        .replace(/^[:/(]/, '')
        .replace(/\)$/, '')
    return range.test(text) || /^(?:全天|全日|一?整天)$/.test(text) ? text : ''
  }
  const singleDay = /^(?:星期|周几|日期|上课日期|上课星期|礼拜|day|date|weekday)$/i
  const time =
    /^(?:时间|时段|时间段|上课时间|起止时间|上课时段|作息时间|时间[\/\\]星期|星期[\/\\]时间|节次[\/\\]时间|time|period)$/i
  const start = /^(?:开始|开始时间|起始时间|起始|上课|start)$/i
  const end = /^(?:结束|结束时间|终止时间|下课时间|下课|end)$/i
  const activity =
    /^(?:课程|课程名|课程名称|课名|活动|内容|事项|安排|作息|用途|状态|任务|事件|course|activity|subject)$/i
  const skip =
    /^(?:[-—–~_/\\·.]+|无|空|(?:课表)?空白|无课|没课|没有课|无安排|未安排|空课|空堂|空教室|没有安排|无课程|无数据|null|none|n\/a)$/i
  const study =
    /^(?:可(?:以)?|能|可安排)?(?:自主学习|自由学习|独立学习|学习|早自习|晚自习|自习|自修|自学|复习|预习|可用|有空|空闲|自由时间|自由支配|free|freetime|available|self-?study)(?:时间段|时段|时间)?(?:\((?:图书馆|自习室|宿舍)\))?$/i
  const dayMarker = /(?:星期|周|礼拜)[一二三四五六日天末]|(?:今|明|后|每)天|工作日|\d{4}[-年/]\d{1,2}[-月/]/
  const hourMarker = /(?:\d{1,2}:\d{2}|[\d一二两三四五六七八九十]点)/

  // Preserve delimiters and missing XLSX cells. A spreadsheet may have a
  // title above the column headings; never stitch rows across selected pages.
  function tableStart(lines) {
    for (let i = 0; i < Math.min(lines.length, 8); i++) {
      if (lines[i].length > 4096) continue
      const cells = lines[i]
        .split(/[\t,，]/, 65)
        .map((v) => clean(v.replace(/^[A-Z]{1,3}\d{1,7} +/, '')).replace(/^"|"$/g, ''))
      if (cells.length < 2) continue
      if (
        cells.some((v) => dayName(v) || singleDay.test(v)) &&
        cells.some((v) => time.test(v) || start.test(v) || interval(v) || /^(节次|节数|节)$/.test(v))
      )
        return i
    }
    return -1
  }
  const minutes = (s) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3))
  const hm = (n) => String(Math.floor(n / 60)).padStart(2, '0') + ':' + String(n % 60).padStart(2, '0')

  function read(files, date, baseDate = date) {
    if (!validDay(date) || !validDay(baseDate)) throw Error('日期必须是有效的 YYYY-MM-DD。')
    const blocked = [],
      available = [],
      warnings = new Set()
    const busy = new Uint8Array(1440),
      free = new Uint8Array(1440)
    const warn = (key) => warnings.add(notes[key])
    const paint = (dest, rows) => {
      for (const r of rows) dest.fill(1, minutes(r.start), minutes(r.end))
    }
    const weekday = new Date(date + 'T00:00:00Z').getUTCDay()
    const relevant = new Set(['周' + week[weekday], '周' + week[(weekday + 6) % 7]])
    // Local to this invocation, so changing the attachment selection cannot
    // accidentally reuse stale history. Identical course periods parse once.
    const cache = new Map()
    function place(day, span, value) {
      if (!day) return warn('columns')
      if (/^周[一二三四五六日]$/.test(day) && !relevant.has(day)) return
      const cell = clean(value)
      if (!cell || skip.test(cell)) return
      if (weekRule.test(cell)) return warn('weeks')
      if (!span || hourMarker.test(cell)) return warn('hours')
      if (uncertain.test(cell) || cell.length > 240 || !/[\u3400-\u9fffA-Za-z]/.test(cell))
        return warn('uncertain')
      if (
        /偏爱|偏好|喜欢|习惯|希望|优先|尽量|适合学习/.test(cell) &&
        !/禁止|不能|不可|别排|不安排|不学习|有课/.test(cell)
      )
        return warn('uncertain')
      const self = study.test(cell)
      if (
        !self &&
        /自习|自学|有空|空闲|可用|可以学习|自由支配/.test(cell) &&
        !/禁止|不能|不可|没空|没法|无空|不安排|不学习|有课/.test(cell)
      )
        return warn('uncertain')
      // No untrusted cell text enters the clock parser. Use the same date,
      // midnight and period rules as manual input, including overnight carry.
      const key = day + ':' + span
      if (!cache.has(key)) {
        if (cache.size >= 512) return warn('limit')
        const parsed = root.Cadence.rules(key + '占用', date, baseDate)
        if (parsed.warnings.length) warn('hours')
        cache.set(key, parsed.blocked)
      }
      paint(self ? free : busy, cache.get(key))
    }

    function table(lines, first) {
      if (first < 0 || !root.DataColumns) return warn(weekRule.test(clean(lines[0])) ? 'weeks' : 'columns')
      if (lines.slice(0, first).some((s) => weekRule.test(clean(s)))) return warn('weeks')
      if (lines.slice(0, first).some((s) => uncertain.test(clean(s)))) return warn('uncertain')
      let text = lines.slice(first).join('\n')
      if (!/[\t,]/.test(lines[first])) text = text.replace(/，/g, ',')
      const [grid] = root.DataColumns.tables([{ id: 'S1', text }])
      if (!grid) return warn('columns')
      const h = grid.headers.map(clean)
      const unique = (pattern) => {
        const i = h.findIndex((v) => pattern.test(v))
        return i >= 0 && !h.slice(i + 1).some((v) => pattern.test(v)) ? i : -1
      }
      const days = h.map(dayName),
        spans = h.map(interval)
      const day = unique(singleDay),
        action = unique(activity),
        a = unique(start),
        b = unique(end)
      const col = h.some((v) => time.test(v)) ? unique(time) : unique(/^(节次|节数|节)$/)
      const matrix = days.some(Boolean),
        across = spans.some(Boolean) && day >= 0
      if (days.some((v, i) => v && days.indexOf(v) !== i)) return warn('columns')
      if (!matrix && !across && (day < 0 || action < 0)) return warn('columns')
      if (!across && col < 0 && (a < 0 || b < 0)) return warn('hours')
      if (h.some((v) => /(?:单|双|奇|偶)周/.test(v))) warn('weeks')
      const scopes = h.flatMap((v, i) =>
        /周次|周数|上课周|教学周|单双周|起始周|起止周|结束周|周别/.test(v) ? [i] : [],
      )
      const remarks = unique(/^(?:备注|说明)$/)
      for (const row of grid.rows) {
        if (
          scopes.some((i) => !/^(?:每周|全部|全周)$/.test(clean(row[i]))) ||
          (remarks >= 0 && weekRule.test(clean(row[remarks])))
        ) {
          warn('weeks')
          continue
        }
        if (remarks >= 0 && uncertain.test(clean(row[remarks]))) {
          warn('uncertain')
          continue
        }
        if (across) {
          const name = dayName(row[day])
          spans.forEach((v, i) => {
            if (v) place(name, v, row[i])
          })
        } else {
          const span = interval(col >= 0 ? row[col] : row[a] + '-' + row[b])
          if (matrix)
            days.forEach((d, i) => {
              if (d) place(d, span, row[i])
            })
          else place(dayName(row[day]), span, row[action])
        }
      }
    }

    function prose(text) {
      if (text.length > 30000) return warn('limit')
      const chunks = []
      let detached = false
      for (const phrase of text.split(/[\n。；;]+/)) {
        const t = clean(phrase)
        if (!t) continue
        if (weekRule.test(t) || uncertain.test(t)) {
          warn(weekRule.test(t) ? 'weeks' : 'uncertain')
          // A scope heading may govern every following line of this excerpt.
          if (!hourMarker.test(t) && !dayMarker.test(t)) break
          detached = true
          continue
        }
        if (/第?[\d一二两三四五六七八九十]+节/.test(t) && !/\d:\d|[点时]/.test(t)) {
          warn('hours')
          detached = true
          continue
        }
        // Never attach a line following a skipped day to the preceding day.
        if (detached && !dayMarker.test(t)) continue
        detached = false
        chunks.push(phrase)
      }
      if (!chunks.length) return
      const body = chunks.join('\n')
      const result = root.Cadence.rules(body, date, baseDate)
      if (result.warnings.length || !/[:：点時时]|全天|整天|一天|休息|不学/.test(body)) warn('uncertain')
      paint(free, result.available)
      paint(busy, result.blocked)
    }

    // Seven-day previews call this synchronously. Stop at complete excerpts,
    // never a partial CSV record, and bound both source count and text size.
    let chars = 64000,
      rows = 768
    const filesInScope = Array.isArray(files) ? files : []
    if (filesInScope.length > 64) warn('limit')
    for (const file of filesInScope.slice(0, 64)) {
      if (!file || file.image || typeof file.text !== 'string') continue
      if (file.text.length > chars) {
        warn('limit')
        continue
      }
      chars -= file.text.length
      const text = file.text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
      if (!text.trim() || /^\s*BEGIN:VCALENDAR\b/i.test(text)) continue
      const lines = text.split('\n')
      if (lines.length > rows) {
        warn('limit')
        continue
      }
      rows -= lines.length
      const first = tableStart(lines)
      // PDF and DOCX extraction can collapse missing cells into spaces. A
      // weekday heading alone does not identify which course belongs to whom.
      if (
        first < 0 &&
        lines.some((line) =>
          /^(?:课表|时间|时段|节次)?(?:周[一二三四五六日天]){2,7}$/.test(
            clean(line).replace(/星期|礼拜/g, '周'),
          ),
        )
      ) {
        warn('columns')
        continue
      }
      const tabular =
        first >= 0 ||
        /\t|^\s*\|/m.test(text) ||
        /\.(?:xlsx|csv|tsv)\b/i.test(String(file.label || '').slice(0, 220)) ||
        /^(?:时间|时段|节次|星期|周次|课程|日期)[,，]/m.test(text)
      if (tabular) table(lines, first)
      else prose(text)
    }
    let previous = 0,
      from = 0
    for (let t = 0; t <= 1440; t++) {
      if (busy[t] && free[t]) warn('overlap')
      const kind = busy[t] ? 2 : free[t] ? 1 : 0
      if (kind === previous) continue
      if (previous) (previous === 2 ? blocked : available).push({ start: hm(from), end: hm(t) })
      previous = kind
      from = t
    }
    return { blocked, available, warnings: [...warnings] }
  }

  const api = Object.freeze({ read })
  if (node) module.exports = api
  root.Timetable = api
})(globalThis)
