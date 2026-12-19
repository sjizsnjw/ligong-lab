// The first visit starts with the student's own description. Only the final step can start a cloud request.
const Welcome = (() => {
  const steps = ['time', 'courses', 'preferences']
  const headings = ['时间安排', '课程与资料', '学习偏好']
  const weekday = '日一二三四五六'
  const target = () => (data.planner.targetDate >= localDay() ? data.planner.targetDate : localDay())
  function dial(now) {
    const angle = (now.getHours() * 60 + now.getMinutes()) / 4
    const marks = Array.from({ length: 96 }, (_, i) => {
      const a = i * 3.75,
        h = i % 4 === 0 ? 14 : 5
      return `<path transform="rotate(${a} 210 210)" d="M210 27v${h}" opacity="${i % 4 === 0 ? 0.78 : 0.36}"/>`
    }).join('')
    const scale = Array.from({ length: 8 }, (_, i) => {
      const a = (Math.PI * i) / 4
      return `<text x="${210 + 151 * Math.sin(a)}" y="${215 - 151 * Math.cos(a)}">${String(3 * i).padStart(2, '0')}</text>`
    }).join('')
    const wave = Array.from({ length: 20 }, (_, j) => {
      const pts = Array.from({ length: 138 }, (_, i) => {
        const x = i * 5 - 126
        const y = 218 + (j - 10) * 3 + Math.sin(x / 45 + j / 12) * Math.sin(x / 112 - 0.2) * (90 - j * 1.3)
        return x + ',' + y.toFixed(2)
      })
      return `<polyline fill="none" stroke="${j === 0 ? '#cef5d3' : '#81d9c2'}" stroke-width="${j === 0 ? 1.8 : 0.85}" opacity="${0.76 - j * 0.022}" points="${pts.join(' ')}"/>`
    }).join('')
    return `<svg class="day-dial" aria-hidden="true" viewBox="0 0 420 420">
   <defs><radialGradient id="dial-glow"><stop stop-color="#3b907b" stop-opacity=".75"/><stop offset="1" stop-color="#11534e" stop-opacity=".02"/></radialGradient></defs>
   <circle cx="210" cy="210" r="210" fill="url(#dial-glow)"/>
   <g stroke="#b5efdf" fill="none"><circle cx="210" cy="210" r="188" opacity=".4"/>${marks}
    <circle cx="210" cy="210" r="125" stroke-dasharray="3 4" opacity=".48"/><circle cx="210" cy="210" r="105" opacity=".26"/>
    <path d="M210 5v410M0 210h420" opacity=".28" stroke-dasharray="3 6"/>
   </g><g fill="#bce6db" text-anchor="middle" font-size="13" font-family="Consolas,monospace">${scale}</g>
   <g>${wave}</g>
   <g transform="rotate(${angle} 210 210)"><path d="M210 22V210" stroke="#e4ffac" stroke-width="1.5"/><circle cx="210" cy="22" r="6.5" fill="#e6ffa7"/><circle cx="210" cy="22" r="13" stroke="#deffac" fill="none" opacity=".5"/></g><circle cx="210" cy="210" r="5" fill="#f9fff5"/>
   <g text-anchor="middle" fill="#e7f6e9"><text x="210" y="153" font-family="Consolas,monospace" font-size="24">${Strategy.time(now.getHours() * 60 + now.getMinutes())}</text>
   <text x="210" y="298" font-size="11" letter-spacing="2">本地时间</text></g></svg>`
  }
  function intro() {
    const p = data.planner,
      has = !!p.days.length,
      started = Strategy.hasInput(p.profile)
    const now = new Date()
    const date = now.toLocaleDateString('zh-CN', { month: 'long', day: 'numeric', weekday: 'long' })
    const cta = has ? '打开每日计划' : started ? '继续私人定制' : '开始私人定制'
    return `<div class="welcome-page"><section class="start-hero">
    <div class="start-copy"><div class="start-kicker"><i></i>${esc(date)}　·　理工研习室 V1.0</div>
    <h1>让学习计划<br>跟上<span>你的节奏</span></h1>
    <p>告诉我你什么时候有空、想学什么。我会把课程和资料排进今天的空档，再根据你实际完成的内容，调整明天的安排。</p>
    <div class="start-buttons"><a id="begin" class="btn start-link" href="${has ? '#' + openPlan() : '#custom/' + (started ? p.step : 'time')}">${cta} <span>→</span></a>
    ${has ? '<a class="start-alt" href="#custom/time">修改私人定制</a>' : data.spaces.length ? '<a class="start-alt" href="#studio">回到已有研习</a>' : ''}</div>
    </div><div class="dial-wrap">${dial(now)}</div>
    </section>
    <div class="welcome-flow">${[
      ['clock', '说说你的日常', '上传课表、作息表，或直接写下什么时候可以学习、什么时候要留给自己。'],
      ['book', '让资料变成课程', '用自己的话描述目标。上传讲义后，DeepSeek 会从中整理章节、知识点和公式。'],
      ['wave', '每天按进度调整', '从计划表进入研习和实验。哪怕只完成一半，也可以直接写下卡在哪里。'],
    ]
      .map(
        ([icon, h, p], i) =>
          `<article><span class="step-icon">${ico(icon)}</span><div><small>0${i + 1}</small><h2>${h}</h2><p>${p}</p></div></article>`,
      )
      .join('')}</div>
    <div class="intro-footer"><span>原始资料与学习记录保存在当前浏览器。使用自己的 DeepSeek API，发送前可查看内容和费用。</span><div class="actions">${ModelClient.web ? '<button type="button" class="btn plain" data-act="phone-help">手机使用</button>' : ''}<button type="button" class="btn plain" data-act="import">导入备份</button><a class="btn plain" href="#today">进入个人空间 →</a></div></div>
   </div>`
  }
  const short = (s, n) => (s.length > n ? s.slice(0, n) + '…' : s)
  const duration = () =>
    `<div class="choice-line"><label>每天最多学习 <span>选填</span><div class="num-input"><input aria-label="每天最多学习多少分钟" id="max-minutes" type="number" min="0" max="1440" step="1" placeholder="不限" value="${data.planner.profile.maxMinutes ?? ''}"><span>分钟</span></div></label></div>`
  function timeSourceOption(m) {
    if (m !== data.planner.profile.calendar) return ''
    const files = m.selection.filter(
      (t) => !data.docs.some((d) => d.id === t.id && d.meta?.kind === 'calendar'),
    )
    if (!files.length) return ''
    const dated = files.some((v) => v.pickedOn && v.pickedOn !== localDay())
    return `<label class="tick"><input name="calendar-read" type="checkbox" ${m.readTimes !== false ? 'checked' : ''}>在本机核对附件里的文字时段</label>
      <small>课表中明确的占用会从可学时间中扣除。若分列有误，可以关闭核对。已选附件仍会出现在发送预览中。</small>
      ${dated ? '<button type="button" class="btn plain" id="reanchor-calendar">按今天重新理解附件中的相对日期</button>' : ''}`
  }
  const scope = (m) =>
    `<details class="source-scope"><summary>资料范围</summary><label class="tick"><input type="checkbox" name="whole" ${m.scope === 'full' ? 'checked' : ''}>发送所有选中页的文字</label><small>默认按篇幅和需求选段。点文件名可限制页码、附上原图。扫描版 PDF 可选择需要识别的图片页。</small>${timeSourceOption(m)}</details>`
  function exactWindows(p) {
    return p.windows
      .map(
        (w, i) =>
          `<button class="exact-pill ${w.type === 'blocked' ? 'block-time' : ''}" data-remove-window="${i}" type="button" title="移除此时段">${w.repeat === 'all' ? '每天' : w.repeat.length === 1 ? '周' + weekday[Number(w.repeat)] : esc(w.repeat)}　${esc(w.start)}–${esc(w.end)}　${w.type === 'blocked' ? '不学习' : '可学习'}　×</button>`,
      )
      .join('')
  }
  const fileDescription = (step) =>
    step === 'time'
      ? '支持课表截图、PDF、Excel 和 ICS 日历。时间图会标出能识别的时段，附图由 DeepSeek 分析。'
      : '支持照片、PDF、Word、课件、电子表格、笔记和代码。'
  function stage(number, p) {
    const k = steps[number]
    const name = number === 0 ? 'schedule' : k
    const title = ['一天里，哪些时间留给学习？', '最近想学什么？', '怎样学更适合你？'][number]
    const hint = [
      '写下你的作息和空档，或直接上传课表。两种方式可以一起用。',
      '课程不限专业。可以说说目标、目前的进度，或直接上传教材让我整理。',
      '告诉我不想被打扰的时间、喜欢的学习方法，以及最近的状态。',
    ][number]
    const ph = [
      '比如，周一到周五上午有课，下午两点到五点有空。周三要去实验室，晚上十点后不学习。',
      '比如，我想从零开始学机械设计，先弄懂齿轮传动。另外还要准备下周的大学物理考试。',
      '比如，午饭后想休息到两点。先让我动手试，再讲推导。学半小时后休息十分钟，不要把空档排满。',
    ][number]
    const m = number === 0 ? p.calendar : p.materials
    const optional = ['高等数学', '大学物理', '机械设计', '信号与系统']
    return `<div class="stage-main">
   <div class="stage-overline">${ico(['clock', 'book', 'settings'][number])} ${headings[number]}</div>
   <h1>${title}</h1><p class="stage-lede">${hint}</p>
   <label class="plain-request"><span>${['我的作息', '学习目标', '我的偏好（选填）'][number]}</span>
    <textarea name="${name}" id="profile-text" rows="4" maxlength="12000" placeholder="${ph}">${esc(p[name])}</textarea></label>
   <div class="relative-date" hidden></div>
   ${number !== 1 ? `<div id="time-readings">${timingHint()}</div>` : ''}${number === 1 ? `<div class="subject-shortcuts"><small>也可以点选</small>${optional.map((s) => `<button type="button" data-subject="${s}">＋ ${s}</button>`).join('')}</div>` : ''}
   ${number !== 2 ? `<div class="intake ${k}">${Sources.panel(m).replace('上传资料', number === 0 ? '上传课表或作息表' : '上传课程资料')}<p class="source-help">${fileDescription(k)}</p>${m.selection.length ? scope(m) : ''}</div>` : ''}
   ${
     number === 0
       ? `<details id="week-mobile" hidden><summary>查看近期时间图</summary><div class="mobile-week-content"></div></details><details class="exact-hours" ${p.windows.length ? 'open' : ''}><summary>指定确切时段 <small>选填</small></summary><p class="sub">需要严格遵守的时间可以单独标出。跨午夜的安排可以写在上方。</p>
    <div class="exact-controls">
    <select id="window-mode" aria-label="时段用途"><option value="blocked">不学习</option><option value="available">可学习</option></select>
    <select id="window-repeat" aria-label="适用日期"><option value="all">每天</option><option value="${localDay()}">仅今天</option><option value="${Strategy.shift(localDay(), 1)}">仅明天</option>${[1, 2, 3, 4, 5, 6, 0].map((i) => `<option value="${i}">周${weekday[i]}</option>`).join('')}</select>
    <input type="time" id="window-from" aria-label="开始时间"><span>到</span><input type="time" id="window-until" aria-label="结束时间"><button class="btn" type="button" id="add-window">添加时段</button></div>
    <div id="exact-list">${exactWindows(p)}</div></details>`
       : ''
   }
   ${
     number === 2
       ? `<div class="final-options">${duration()}<label>计划日期<input type="date" id="target-date" max="9999-12-20" value="${target()}" min="${localDay()}"></label></div>
   <details class="cloud-options"><summary>复盘范围与生成设置</summary>${cloudOptions(p)}</details>`
       : ''
   }
  </div>`
  }
  function cloudOptions(p) {
    return `<label class="tick"><input name="include-learning" type="checkbox" ${p.includeLearning ? 'checked' : ''}>参考个人研习、错题、实验预测方向与复习日期</label>
   <div class="actions"><label>云端模型<select name="model">${ModelClient.options.map(([m, name]) => `<option value="${m}" ${m === data.model ? 'selected' : ''}>${name}</option>`).join('')}</select></label><label>输出上限<select name="maxTokens">${[4000, 7000, 10000, 16000].map((t) => `<option value="${t}" ${p.maxTokens === t ? 'selected' : ''}>${t} tokens</option>`).join('')}</select></label></div>
   <p class="sub">只发送预览中列出的材料和近期学习记录。每轮单独确认。</p>`
  }
  function timingHint() {
    const p = data.planner.profile
    if (!p.schedule.trim() && !p.preferences.trim() && !p.windows.length) return ''
    const date = target(),
      days = [],
      notes = new Set()
    if (date > '9999-12-20') return ''
    for (let i = 0; i < 7; i++) {
      const key = Strategy.shift(date, i)
      const parsed = Strategy.windows(p, key, localDay())
      for (const note of parsed.warnings) notes.add(note)
      const tags = (list, cls, label) =>
        list.map((r) => `<span class="${cls}">${label} ${esc(r.start)}–${esc(r.end)}</span>`).join('')
      const times =
        tags(parsed.available, 'available-time', '可学') + tags(parsed.blocked, 'blocked-time', '保留')
      if (times)
        days.push(
          `<div class="hint-hours"><time>${key.slice(5).replace('-', '/')} 周${weekday[new Date(key + 'T12:00:00Z').getUTCDay()]}</time><div>${times}</div></div>`,
        )
    }
    if (!days.length && !notes.size) return ''
    return `<details class="time-readings"><summary>核对文字中的时间 ${notes.size ? '· 有待确认的描述' : '· 已找到 ' + days.length + ' 天'}</summary>
    <p class="sub">按本机能识别的文字和指定时段展示。ICS 日历在本机按计划日读取，其他所选资料在最后一步交给 DeepSeek。若有出入，请补充日期和上下午。</p>
    ${days.join('')}${[...notes].map((t) => `<small>${esc(t)}</small>`).join('')}</details>`
  }
  function recoverSetup() {
    const p = data.planner
    if (!p.drafts?.length) return
    modal(
      '其他定制草稿',
      `<p class="sub">来自合并备份的输入。切换后，当前草稿仍保存在这里，不影响已经生成的日程。</p><div class="draft-picks">
    ${p.drafts
      .map(
        (
          v,
          i,
        ) => `<button class="course line" type="button" data-setup="${i}"><b>${esc(short(v.profile.courses || v.profile.schedule || '已选资料', 80))}</b>
    <small>${v.profile.calendar.selection.length + v.profile.materials.selection.length} 份附件　${esc(short(v.profile.preferences, 70))}</small></button>`,
      )
      .join('')}</div>`,
    )
    $('.draft-picks').onclick = async (e) => {
      const el = e.target.closest('[data-setup]')
      if (!el) return
      const i = +el.dataset.setup
      const old = {
        profile: p.profile,
        step: p.step,
        targetDate: p.targetDate,
        adjustments: p.adjustments,
        adjustmentDates: p.adjustmentDates,
      }
      const item = p.drafts[i]
      Object.assign(p, {
        profile: item.profile,
        step: item.step,
        targetDate: item.targetDate,
        adjustments: item.adjustments,
        adjustmentDates: item.adjustmentDates,
      })
      p.drafts[i] = old
      await save()
      close()
      navigate('custom/' + p.step)
    }
  }

  function custom(current) {
    const number = Math.max(0, steps.indexOf(current || data.planner.step))
    const p = data.planner.profile
    const brief = (s, m) =>
      short(s.trim(), 78) + (m.selection.length ? '　' + m.selection.length + ' 份附件' : '')
    return `<div class="customizer"><nav class="wizard-nav" aria-label="私人定制步骤">${steps.map((s, i) => `<a href="#custom/${s}" ${i === number ? 'aria-current="step"' : ''} class="${i < number ? 'passed' : ''}"><span>${i < number ? ico('check') : '0' + (i + 1)}</span>${headings[i]}</a>`).join('')}</nav>
   <section class="wizard-frame"><form id="custom-form" data-step="${number}" autocomplete="off">${stage(number, p)}
   <p role="alert" id="plan-error" class="danger"></p>
   <div class="wizard-footer"><a href="${number ? '#custom/' + steps[number - 1] : '#intro'}" class="btn plain">← ${number ? '上一步' : '返回简介'}</a>
   <button type="submit" class="btn primary" id="step-next">${number === 2 ? '预览并生成计划' : '下一步 · ' + headings[number + 1]}　→</button></div></form>
   <div class="wizard-note">${heroArt()}<div class="wizard-counter">0${number + 1} <span>/ 03</span></div>
    ${number === 0 ? '<h2>从自己的时间出发</h2><p>一份课程表，一段文字，或两者一起。先把能用的时间和想保留的时间说清楚。</p>' : `<h2>已经写下的安排</h2><a class="brief" href="#custom/time"><b>时间安排　↗</b><span>${esc(brief(p.schedule, p.calendar) + (p.windows.length ? '　' + p.windows.length + ' 个指定时段' : '')) || '还未填写'}</span></a>${number === 2 ? `<a class="brief" href="#custom/courses"><b>课程与资料　↗</b><span>${esc(brief(p.courses, p.materials)) || '还未填写'}</span></a>` : ''}`}
    ${number === 0 ? '<section id="week-desktop" hidden></section>' : ''}<div class="wizard-info">${ico('check')}<span id="draft-state" role="status">输入会在当前浏览器保存</span></div></div></section>
   <div class="wizard-caption">${data.planner.drafts?.length ? '<button class="btn plain" type="button" id="extra-setups">其他定制草稿（' + data.planner.drafts.length + '）</button>' : ''}前两步只在本机整理，最后把三步内容一起交给 DeepSeek。</div><div id="plan-live"></div>
  </div>`
  }
  function validate(p, n) {
    if (n === 0 && !p.schedule.trim() && !p.calendar.selection.length && !p.windows.length)
      return '请先描述作息，或上传一张课表。'
    if (n === 1 && !p.courses.trim() && !p.materials.selection.length)
      return '请说说想学的内容，或上传一份课程资料。'
    return ''
  }
  function bindOptions(f, p) {
    f.addEventListener('change', (e) => {
      const t = e.target
      if (t.name === 'model') data.model = t.value
      else if (t.name === 'include-learning') p.includeLearning = t.checked
      else if (t.name === 'maxTokens') p.maxTokens = +t.value
      else return
      save()
    })
  }
  function mount(start, fail) {
    const f = $('#custom-form')
    if (!f) return
    const p = data.planner.profile,
      n = Number(f.dataset.step),
      area = $('#profile-text'),
      m = n === 0 ? p.calendar : p.materials
    let hintTimer
    const updateWeek = WeekPreview.mount(f)
    f.addEventListener('week-selected', changed)
    if ($('#extra-setups')) $('#extra-setups').onclick = recoverSetup
    if (data.planner.step !== steps[n]) {
      data.planner.step = steps[n]
      save()
    }
    if (n !== 2) {
      Sources.bind(f, m)
      f.addEventListener('sourcesupdated', () => {
        const existing = $('.source-scope', f)
        if (!existing && m.selection.length) $('.intake', f).insertAdjacentHTML('beforeend', scope(m))
        if (existing && !m.selection.length) existing.remove()
        else if (existing && n === 0) {
          const open = existing.open
          existing.outerHTML = scope(m)
          if (open) $('.source-scope', f).open = true
        }
        changed()
      })
    }
    bindOptions(f, p)
    function changed() {
      fail('')
      clearTimeout(hintTimer)
      if (n !== 1)
        hintTimer = setTimeout(() => {
          const panel = $('#time-readings', f)
          if (!f.isConnected || !panel) return
          updateWeek?.()
          const open = $('details', panel)?.open
          panel.innerHTML = timingHint()
          if (open && $('details', panel)) $('details', panel).open = true
        }, 280)
      const t = $('#draft-state')
      if (t) t.textContent = '正在保存…'
      save().then((ok) => {
        if (ok && t) t.textContent = '已保存到当前浏览器'
      })
    }
    const dateKey = ['anchor', 'courseOn', 'preferredOn'][n]
    const updateOrigin = () =>
      relativeDate($('.relative-date', f), area.value, p[dateKey], () => {
        p[dateKey] = localDay()
        updateOrigin()
        changed()
      })
    updateOrigin()
    area.oninput = () => {
      p[area.name] = area.value
      if (!area.value.trim()) p[dateKey] = ''
      else if (!p[dateKey]) p[dateKey] = localDay()
      updateOrigin()
      changed()
    }
    f.addEventListener('input', (e) => {
      const t = e.target
      if (t.name === 'whole') m.scope = t.checked ? 'full' : 'auto'
      else if (t.name === 'calendar-read' && n === 0) m.readTimes = t.checked
      else if (t.id === 'max-minutes') {
        if (!t.validity.valid) return
        p.maxMinutes = t.value === '' ? null : +t.value
      } else if (t.id === 'target-date' && t.validity.valid && Strategy.dayOK(t.value))
        data.planner.targetDate = t.value
      else return
      changed()
    })
    f.onclick = (e) => {
      const btn = e.target.closest('button')
      if (!btn) return
      if (btn.dataset.subject) {
        const subject = btn.dataset.subject
        if (!area.value.includes(subject)) area.value += (area.value.trim() ? '、' : '') + subject
        area.oninput()
        area.focus()
      }
      if (btn.id === 'reanchor-calendar' && n === 0) {
        for (const t of m.selection) if (t.pickedOn) t.pickedOn = localDay()
        btn.remove()
        toast('已按今天重新理解附件中的“今天”和“明天”。')
        changed()
      }
      if (btn.id === 'add-window') {
        const start = $('#window-from').value,
          end = $('#window-until').value,
          type = $('#window-mode').value,
          repeat = $('#window-repeat').value
        if (!start || !end || end <= start) return fail('请选择同一天内有效的起止时间。')
        if (p.windows.length >= 128) return fail('指定时段数量过多，请合并相邻时段。')
        if (
          !p.windows.some((x) => x.type === type && x.repeat === repeat && x.start === start && x.end === end)
        )
          p.windows.push({ type, repeat, start, end })
        $('#exact-list').innerHTML = exactWindows(p)
        changed()
      }
      if (btn.dataset.removeWindow != null) {
        p.windows.splice(+btn.dataset.removeWindow, 1)
        $('#exact-list').innerHTML = exactWindows(p)
        changed()
      }
    }
    f.onsubmit = async (e) => {
      e.preventDefault()
      if (f.dataset.parsing) return fail('课表或资料正在解析，请稍候。')
      const feedback = validate(p, n)
      if (feedback) return fail(feedback)
      if (n < 2) {
        data.planner.step = steps[n + 1]
        save()
        return navigate('custom/' + steps[n + 1])
      }
      for (const i of [0, 1])
        if (validate(p, i)) {
          navigate('custom/' + steps[i])
          toast(validate(p, i))
          return
        }
      await start(target())
    }
  }
  function relativeDate(el, value, origin, reset) {
    if (!el) return
    const on = origin || localDay()
    const relative =
      /(?:今[天早晚夜日晨上午下]|明[天早晚夜日晨上午下]|昨[天早晚日夜]|后天|前天|本周|这周|下周|上周|这星期|下星期|本月|下个月|本星期|下个星期|下礼拜|tomorrow|today|yesterday)/i
    el.hidden = !relative.test(value)
    if (el.hidden) {
      el.replaceChildren()
      return
    }
    el.innerHTML =
      '<span>这段话中的相对日期按 ' +
      esc(on) +
      ' 理解。</span>' +
      (on !== localDay() ? '<button type="button" class="btn plain">改为按今天理解</button>' : '')
    const b = $('button', el)
    if (b) b.onclick = reset
  }
  return { intro, custom, mount, dial, bindOptions, cloudOptions, relativeDate }
})()
