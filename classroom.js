// A lesson consists solely of validated data. The renderer never installs generated HTML or scripts.
const Classroom = (() => {
  const fmt = (n) => (Number.isFinite(n) ? String(+n.toPrecision(10)) : '未定义')
  const st = (run, i) => (run.ui[i] ??= {})
  const controls = (name, text, cls = '') =>
    `<button type="button" class="btn ${cls}" data-reader="${name}">${esc(text)}</button>`
  function math(expr, display = false) {
    const raw = String(expr || '')
      .replace(/\u000c(?=rac|loor|box)/g, '\\f')
      .replace(/\t(?=imes|heta|ext|au|an|o\b|frac|ilde)/g, '\\t')
      .replace(/\u0008(?=eta|egin|oxed|ar|ig|inom)/g, '\\b')
      .replace(/\r(?=ight|ho|angle|oot)/g, '\\r')
      .replace(/\n(?=abla|eq|u\b)/g, '\\n')
      .trim()
      .replace(/^\${1,2}|\${1,2}$/g, '')
    if (!raw) return ''
    if (raw.length > 1000 || !window.katex) return esc(raw)
    try {
      return katex.renderToString(raw, {
        trust: false,
        displayMode: display,
        strict: 'ignore',
        throwOnError: true,
        maxSize: 8,
        maxExpand: 280,
        output: 'htmlAndMathml',
      })
    } catch {
      return `<code class="literal">${esc(raw)}</code>`
    }
  }
  function rich(text) {
    const s = String(text || '').replace(/\\n(?=\\n|\s|\d|[\u3400-\u9fff]|\*)/g, '\n')
    const inline = (t) =>
      esc(t)
        .replace(/\*\*([^*\n]{1,200})\*\*/g, '<strong>$1</strong>')
        .replace(/\x60([^\x60\n]{1,300})\x60/g, '<code>$1</code>')
    const regex = /\$\$([^$]{1,900})\$\$|\$([^$\n]{1,700})\$|\\\(([^]*?)\\\)|\\\[([^]*?)\\\]/g
    function fragment(chunk) {
      let html = '',
        last = 0
      for (const m of chunk.matchAll(regex)) {
        html += inline(chunk.slice(last, m.index)) + math(m[1] || m[2] || m[3] || m[4], !!(m[1] || m[4]))
        last = m.index + m[0].length
      }
      return html + inline(chunk.slice(last))
    }
    let html = '',
      last = 0
    for (const m of s.matchAll(/\*\*(.{1,900}?)\*\*/g)) {
      html += fragment(s.slice(last, m.index)) + '<strong>' + fragment(m[1]) + '</strong>'
      last = m.index + m[0].length
    }
    return html + fragment(s.slice(last))
  }
  const prose = (t) => (t ? `<div class="prose">${rich(t)}</div>` : '')
  const titles = {
    derive: '推导',
    plot: '交互实验',
    flow: '关系图',
    explain: '讲解',
    check: '独立练习',
    table: '数据表',
    code: '代码',
  }
  function blockLabel(b) {
    for (const raw of [b.title, b.skill, b.scene?.title]) {
      if (typeof raw !== 'string') continue
      const label = raw
        .split('\n')[0]
        .replace(/\$\$[^$]*\$\$|\$[^$]*\$|\\\([^]*?\\\)|\\\[[^]*?\\\]/g, ' ')
        .replace(/\s+/g, ' ')
        .replace(/^[ ·，。；：、:]+|[ ·，。；：、:]+$/g, '')
      if (label.length < 2 || /[$\\{}]/.test(label)) continue
      return label.length > 32 ? label.slice(0, 31) + '…' : label
    }
    if (b.kind === 'check') return b.expr ? '数值练习' : '开放练习'
    return titles[b.kind] || '研习内容'
  }
  function stepCount(b, state, run) {
    const length = b.steps?.length || 1
    const initial = run?.wholeLesson ? length : 1
    return Math.max(1, Math.min(length, Number(state.step) || initial))
  }
  function stepHTML(b, state, run) {
    const steps = b.steps || [],
      n = stepCount(b, state, run)
    return `<div class="steps">${steps
      .slice(0, n)
      .map((s, j) => `<div><b>${j + 1}</b><span>${rich(s)}</span></div>`)
      .join('')}</div>
   ${steps.length > 1 ? `<div class="actions">${n > 1 ? controls('prev', '上一步') : ''}${n < steps.length ? controls('next', '下一步 · ' + (n + 1) + ' / ' + steps.length, 'primary') + controls('all', '展开全部', 'plain') : controls('first', '从头推导', 'plain')}</div>` : ''}`
  }
  function reviewed(text, issues, body = prose(text)) {
    if (!issues.length) return body
    return (
      '<div class="audit result retry"><strong>数值复核 · 注意近似值</strong>' +
      issues.map((x) => '<p>' + esc(x) + '</p>').join('') +
      '<details><summary>查看模型原文</summary>' +
      body +
      '</details></div>'
    )
  }
  function quizHTML(b, state, standalone = false) {
    const status = (a) => (standalone && a.ok === null && !a.self ? '已记录思路' : Learning.status(a))
    const target = ChartCheck.checkAnswer(b),
      last = state.attempts?.at(-1)
    const open = !state.repeat && last?.answer === state.draft
    const passed = open && last?.ok === true
    const showKey = state.reveal || passed
    const explanation = target
      ? b.solution?.replace(/(?:^|\n)\s*核算式\s*[=：:][^\n]*$/, '').trim()
      : b.solution
    const openGuide = standalone
      ? explanation
        ? '先写出思路，再对照讲义中的要点自评。'
        : '先写下自己的思路。这道题没有可核实的标准答案。'
      : explanation
        ? '这道题需要解释思路。提交后可以对照要点，也可以请模型评阅。'
        : '这道题没有可核实的标准答案，可以记录思路或请模型复核。'
    const rounded = target?.rounded ? '，按题意为 ' + target.rounded.text : ''
    const rule = target?.rounded
      ? '可写完整算式，或按题意四舍五入。'
      : target?.tol
        ? '数值或算式，允许误差 ±' + fmt(target.tol) + '。'
        : '请填写准确的数值或算式。'
    return `<div class="quiz-section">${prose(b.task)}
   ${!standalone && target && state.repeat && Learning.supported(state) ? '<p class="sub">今天已经看过提示或订正反馈。本次按辅助练习记录，明天可再独立检验。</p>' : ''}
   ${target ? `<p class="sub">${b.unit ? '单位 ' + esc(b.unit) + ' · ' : ''}${rule}</p>` : `<p class="sub">${openGuide}${b.expr ? '原计算式未通过本机校验，已关闭自动判分。' : ''}</p>`}
   <form class="active-test">
    <label>${target ? '我的答案' : '我的思路'}${target ? `<input name="response" maxlength="200" placeholder="如 2*pi 或 1/3" required autocomplete="off" value="${esc(state.draft || '')}" ${passed ? 'readonly' : ''}>` : `<textarea name="response" maxlength="3000" placeholder="写下你是怎么想的…" required>${esc(state.draft || '')}</textarea>`}</label>
    ${target ? `<label class="scratch">解题思路（选填）<textarea name="work" rows="2" maxlength="1500" placeholder="记录列式、单位或困惑">${esc(state.work || '')}</textarea></label>` : ''}
    <div class="actions">${passed ? controls('redo', '再做一次') : `<button class="btn primary">${target ? (open ? '重新检验' : '检验答案') : '记录作答'}</button>`}
     ${b.hint && !showKey ? controls('hint', state.hint ? '收起提示' : '给我提示') : ''}
     ${last && (target || explanation) && !showKey && !state.repeat ? controls('solution', '对照解析', 'plain') : ''}
     ${!standalone && last && !state.repeat ? controls('critique', Learning.action(last), 'plain') : ''}</div>
   </form>
   ${state.hint && !showKey ? `<div class="result">${rich(b.hint)}</div>` : ''}
   <div role="status" class="test-status">${open && last ? `<div class="result ${last.ok === false ? 'retry' : ''}"><strong>${passed ? '计算正确' : last.ok === false ? '还差一步' : '已记录思路'}</strong>　${rich(last.feedback)}</div>` : ''}</div>
   ${showKey ? `<section class="solution">${target ? `<p><strong>本机重算</strong>　<code>${esc(b.expr)}</code> = ${fmt(target.number)}${rounded} ${esc(b.unit)}</p>` : ''}${explanation ? '<small class="sub">模型解析 · 请核对列式和物理条件</small>' + reviewed(explanation, NumericReview.solution({ ...b, solution: explanation }, target)) : ''}</section>` : ''}
   ${last && last.ok === null && open ? `<div class="open-rating"><p>${showKey ? '对照要点后，你能独立解释吗？' : '你能独立解释这道题吗？'}</p><div class="actions">${controls('self-again', '还需要练习', last.self === 'again' ? 'selected' : '')}${controls('self-clear', '能独立解释', last.self === 'clear' ? 'selected' : '')}</div><small>这是自评，不计入数值题正确率。</small></div>` : ''}
   ${!standalone && last && open ? `<p class="sub">${esc(status(last))} · ${state.next <= localDay() ? '今天复习' : '下次复习 ' + esc(state.next)}</p>` : ''}
   ${
     last && !state.repeat
       ? `<details><summary>历次作答 · ${state.attempts.length}</summary>${[...state.attempts]
           .reverse()
           .map(
             (a) =>
               `<div class="line"><b>${esc(status(a))}</b>　${esc(a.answer)}<p class="sub">${esc(stamp(a.at))} ${a.help ? '· 此前有提示或反馈' : ''}</p>${prose(a.work)}</div>`,
           )
           .join('')}</details>`
       : ''
   }</div>`
  }
  function grade(b, state, standalone = false) {
    const answer = String(state.draft || '').trim()
    if (!answer) throw Error('请先写下你的思路。')
    const target = ChartCheck.checkAnswer(b)
    let ok = null,
      feedback = standalone
        ? b.solution
          ? '点击「对照解析」，检查列式和理由，完成自评。'
          : '可在下方自评。关闭讲义后不保存作答。'
        : '可对照参考要点，或把这次思路作为下一轮评阅的依据。'
    if (target) {
      const normalized = answer
        .replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹⁻⁺]+/g, (e) => '^(' + e.normalize('NFKC') + ')')
        .normalize('NFKC')
      let value
      try {
        value = Scene.evaluate(normalized)
      } catch {}
      if (!Number.isFinite(value)) throw Error('没有读到有效数值。请检查定义域、括号与单位，乘法用 * 表示。')
      ok = ChartCheck.matches(target, value)
      if (ok) feedback = '你的数值与计算式相符。试着解释为什么，或换一组条件。'
      else {
        const matched = b.mistakes?.find((item) => {
          try {
            const n = Scene.evaluate(item.expr)
            return Number.isFinite(n) && !ChartCheck.matches(target, n) && Math.abs(n - value) <= target.tol
          } catch {
            return false
          }
        })
        if (matched) feedback = '这个结果与一种常见误算相符。' + matched.feedback
        else if (ChartCheck.matches(target, -value)) feedback = '绝对值相符。回到正方向、符号或减法顺序。'
        else if (
          target.rounded &&
          Math.abs(value - target.number) <= target.tol + Number.EPSILON * Math.abs(target.number)
        )
          feedback = '请先保留中间计算的完整精度，最后一步再按题意四舍五入。'
        else if (
          value * target.number > 0 &&
          Math.abs(Math.log10(value / target.number) - Math.round(Math.log10(value / target.number))) <
            0.000001 &&
          Math.abs(Math.log10(value / target.number)) > 0.5
        )
          feedback = '相差约 10 的整数次幂，请核对量纲和单位换算。'
        else
          feedback =
            (value > target.number ? '当前结果偏大。' : '当前结果偏小。') +
            (b.hint || '先重新核对已知量和公式。')
      }
    }
    const at = new Date().toISOString()
    const help = !!(state.help || state.reveal || state.hint)
    const a = { id: uid(), answer, at, work: state.work || '', help, ok, feedback }
    ;(state.attempts ??= []).push(a)
    state.repeat = false
    Learning.record(state, a)
    state.help = ok === false || a.help
    return a
  }
  function hasSymbols(b) {
    return (
      b.kind === 'table' &&
      /符号|记号/.test(b.headers[0]) &&
      b.headers.some((v) => /含义|意义|解释|释义/.test(v)) &&
      b.rows.length > 0 &&
      b.rows.every((r) => r[0] && r.length === b.headers.length)
    )
  }
  function tableHTML(b) {
    if (hasSymbols(b))
      return `<dl class="symbol-guide">${b.rows
        .map(
          ([symbol, ...values]) =>
            `<div><dt>${rich(symbol)}</dt><dd>${values
              .map((v, j) => (v ? `<div><span>${rich(b.headers[j + 1])}</span>${rich(v)}</div>` : ''))
              .join('')}</dd></div>`,
        )
        .join('')}</dl>`
    return `<div class="sheet-view"><table><thead><tr>${b.headers.map((t) => '<th scope="col">' + rich(t) + '</th>').join('')}</tr></thead><tbody>${b.rows.map((r) => '<tr>' + r.map((v) => '<td>' + rich(v) + '</td>').join('') + '</tr>').join('')}</tbody></table></div>`
  }
  function renderBlock(b, i, run, preview = false) {
    const state = st(run, i)
    const anchor = `<span class="block-kind">${String(i + 1).padStart(2, '0')} · ${esc(hasSymbols(b) ? '符号说明' : titles[b.kind])}</span>`
    const html = `<div class="block-tag">${anchor}${b.refs.map((id) => `<button type="button" class="ref" data-ref="${esc(id)}" title="${run.standalone ? '查看来源名称' : '查看资料原文'}">${esc(id)}</button>`).join('')}</div>${b.title ? `<h2>${rich(b.title)}</h2>` : ''}${reviewed(b.text, NumericReview.warnings(b.text, run))}
  ${b.formula ? `<div class="formula">${math(b.formula, true)}</div>` : ''}`
    const body =
      b.kind === 'plot'
        ? `<div class="interactive"></div>${b.observe ? reviewed(b.observe, NumericReview.warnings(b.observe, run), '<div class="observe">' + rich(b.observe) + '</div>') : ''}`
        : b.kind === 'derive'
          ? `<div class="deduction">${stepHTML(b, state, run)}</div>`
          : b.kind === 'flow'
            ? '<div class="interactive"></div>'
            : b.kind === 'check'
              ? preview
                ? prose(b.task)
                : quizHTML(b, state, run.standalone)
              : b.kind === 'table'
                ? tableHTML(b)
                : b.kind === 'code'
                  ? `<pre><code>${highlight(b.code)}</code></pre>`
                  : ''
    return `<article class="card lesson-block block-${b.kind}" data-b="${i}" id="${preview ? 'preview' : 'unit'}-${i}">${html}${body}
   ${preview || run.standalone ? '' : `<div class="actions unit-tools">${controls('explain', '追问这一步', 'plain')}${b.kind === 'plot' ? controls('edit', '修改表达式', 'plain') + controls('snap', '记录此刻', 'plain') : ''}${controls('mark', state.marked ? '已收藏' : '收藏', 'plain')}</div><div class="snapshots"></div>`}</article>`
  }
  function shortcuts(run, sheetCount) {
    const blocks = run.lesson.blocks
    if (!sheetCount && ((!run.wholeLesson && !run.standalone) || blocks.length < 3)) return ''
    const find = (kinds) => blocks.findIndex((b) => kinds.includes(b.kind))
    const links = [
      [blocks.findIndex(hasSymbols), '查符号'],
      [find(['plot', 'flow']), '动手试试'],
      [find(['check']), '做练习'],
    ]
      .filter(([i]) => i >= 0)
      .sort((a, b) => a[0] - b[0])
    const sheet =
      sheetCount && !run.standalone
        ? `<button type="button" class="btn plain" data-room="sheet">本章公式 · ${sheetCount}</button>`
        : ''
    return links.length || sheet
      ? `<div class="lesson-shortcuts actions">${links
          .map(([i, name]) =>
            run.standalone
              ? `<a class="btn plain" href="#unit-${i}">${name}</a>`
              : `<button type="button" class="btn plain" data-room="jump/${i}">${name}</button>`,
          )
          .join('')}${sheet}</div>`
      : ''
  }
  function render(run, navigate = false, sheetCount = 0) {
    const l = run.lesson
    return `<section class="run-intro"><h1>${rich(l.title)}</h1>${prose(l.summary)}
    ${navigate ? shortcuts(run, sheetCount) : ''}
    ${l.warnings?.map((w) => `<p class="sub">${esc(w)}</p>`).join('') || ''}</section>
    <div class="stack lessons">${l.blocks.map((b, i) => renderBlock(b, i, run)).join('')}</div>`
  }

  function editor(b, state, run, changed) {
    const spec = state.custom || b.scene
    const field = (v, label, name, type = 'text') =>
      `<label>${esc(label)}<input type="${type}" step="any" name="${name}" value="${esc(v)}" required></label>`
    let curves = spec.curves.map((c, j) => field(c.expr, c.label || '曲线 ' + (j + 1), 'line' + j)).join('')
    modal(
      '修改本图的计算关系',
      `<p class="sub">横坐标为 x。可用 + − * / ^、sin、exp、sqrt、log、pi。参数 ${esc(spec.params.map((p) => p.key).join('、') || '无')}。每次修改仅作用于此版本，可恢复原图。</p>
   <div class="axis-fields">${field(spec.xMin, '横轴起点', 'start', 'number')}${field(spec.xMax, '横轴终点', 'end', 'number')}</div>${curves}
   <label>叠加一条曲线（可选）<input name="extra" placeholder="输入表达式，例如 sin(x)"></label>
   <details><summary>完整图形定义</summary><p class="sub">直接修改下方 JSON 可以调整参数、单位、图元和计算指标。修改 JSON 后将以它为准。</p><textarea spellcheck="false" rows="12" name="raw">${esc(JSON.stringify(spec, null, 2))}</textarea></details>
   <label class="tick"><input type="checkbox" name="reset">恢复模型原图</label><p id="chart-error" role="alert" class="danger"></p>`,
      (o) => {
        try {
          if (o.has('reset')) {
            delete state.custom
            delete state.lab
          } else {
            let updated
            if (o.get('raw') !== JSON.stringify(spec, null, 2))
              updated = LessonProtocol.scene(JSON.parse(o.get('raw')))
            else {
              updated = structuredClone(spec)
              updated.xMin = Number(o.get('start'))
              updated.xMax = Number(o.get('end'))
              updated.curves.forEach((c, j) => (c.expr = o.get('line' + j)))
              if (o.get('extra').trim())
                updated.curves.push({ label: '对照曲线', expr: o.get('extra').trim(), style: 'line' })
            }
            ChartCheck.prepare({ ...b, scene: updated }, run.sources)
            state.custom = updated
          }
          changed()
        } catch (e) {
          $('#chart-error').textContent = e.message
          throw e
        }
      },
    )
  }
  function mount(
    el,
    b,
    i,
    run,
    { saveState = () => {}, ask = () => {}, source = () => {}, refresh = () => {}, preview = false } = {},
  ) {
    let widget, section, log
    const state = st(run, i)
    const updateQuiz = () => {
      const quiz = $('.quiz-section', el)
      if (quiz) quiz.outerHTML = quizHTML(b, state, run.standalone)
    }
    function snapshots() {
      const sub = $('.snapshots', el)
      if (!sub) return
      sub.innerHTML = (state.shots || [])
        .map(
          (s, j) =>
            `<div class="row line"><div><small>${esc(stamp(s.at))}</small><p class="sub">${esc(
              Object.entries(s.lab.values || {})
                .map(([k, v]) => k + '=' + fmt(v))
                .join('　'),
            )} ${esc(
              Object.entries({ ...s.lab.probe, ...s.lab.metrics })
                .filter(([, v]) => Number.isFinite(v))
                .map(([k, v]) => k + '=' + fmt(v))
                .join('　'),
            )}</p></div>${controls('restore-' + j, '恢复')}</div>`,
        )
        .join('')
    }
    try {
      if (b.kind === 'plot') {
        const { scene, notes } = ChartCheck.prepare({ ...b, scene: state.custom || b.scene }, run.sources)
        const target = $('.interactive', el)
        const updateLab = (v) => {
          section?.update(v)
          state.lab = section ? { ...v, section: section.read() } : v
          log?.update()
        }
        widget = Scene.mount(target, scene, state.lab || {}, (v) => {
          updateLab(v)
          saveState('sliding')
        })
        if (scene.surface)
          section = AxisCheck.mount(
            target,
            scene,
            state.lab,
            /方向|坐标轴|轴向|等距|截线|横纵轴|x\s*轴|y\s*轴/i.test(
              (run.question || '') + (run.lesson?.blocks || []).map((x) => x.text).join(' '),
            ),
            () => {
              if (state.lab) state.lab.section = section.read()
              saveState('sliding')
            },
          )
        if (scene.title === b.title) {
          const heading = $('.sc-top>h3', el)
          if (heading) {
            heading.textContent = '实验控制'
            heading.classList.add('sub')
          }
        }
        updateLab(widget.read())
        delete state.issue
        if (b.boundNotes) notes.push(...b.boundNotes)
        if (b.scene.series.length && !b.boundNotes && !b.columns?.length)
          notes.push('离散点由模型提供，未与原始表格逐行绑定。')
        if (state.custom) notes.push('当前显示你修改后的计算式。')
        for (const n of notes) {
          const p = document.createElement('p')
          p.className = 'sub'
          p.textContent = n
          target.append(p)
        }
        if (!preview && globalThis.ExperimentLog)
          log = ExperimentLog.mount(el, state, scene, {
            widget,
            save: saveState,
            ask: (text) => ask(i, text),
          })
        else snapshots()
      }
      if (b.kind === 'flow') {
        widget = Flow.mount($('.interactive', el), b, state.node || 0, (n) => {
          state.node = n
          saveState()
        })
      }
    } catch (e) {
      const target = $('.interactive', el)
      if (target)
        target.innerHTML = `<div class="result retry">这幅图没有通过本机校验。${esc(e.message)}${preview || run.standalone ? '' : controls('fix', '请模型修正', 'plain')}</div>`
      if (!preview) state.issue = e.message
    }
    el.oninput = (e) => {
      const form = e.target.closest('.active-test')
      if (form) {
        state[e.target.name === 'work' ? 'work' : 'draft'] = e.target.value
        $('.test-status', el).textContent = ''
        saveState('draft')
      }
    }
    el.onsubmit = (e) => {
      if (!e.target.matches('.active-test')) return
      e.preventDefault()
      e.stopPropagation()
      state.draft = e.target.elements.response.value.trim()
      try {
        grade(b, state, run.standalone)
        updateQuiz()
        saveState('attempt')
        $('.test-status', el).scrollIntoView({ block: 'nearest' })
      } catch (err) {
        $('.test-status', el).textContent = err.message
      }
    }
    el.onclick = (e) => {
      const by = e.target.closest('[data-reader]'),
        ref = e.target.closest('[data-ref]')?.dataset.ref
      if (ref) return source(ref)
      if (!by) return
      const a = by.dataset.reader
      if (['prev', 'next', 'all', 'first'].includes(a)) {
        const n = stepCount(b, state, run)
        state.step = {
          next: Math.min(n + 1, b.steps.length),
          prev: Math.max(n - 1, 1),
          first: 1,
          all: b.steps.length,
        }[a]
        $('.deduction', el).innerHTML = stepHTML(b, state, run)
      } else if (a === 'edit') return editor(b, state, run, saveState)
      else if (a === 'mark') {
        state.marked = !state.marked
        by.textContent = state.marked ? '已收藏' : '收藏'
      } else if (a === 'snap') {
        if (!widget) return toast('当前图形未完成，无法保存。')
        const lab = state.lab || widget.read()
        ;(state.shots ??= []).unshift(
          log
            ? ExperimentLog.capture(state, lab, state.experimentNote)
            : { at: new Date().toISOString(), lab: structuredClone(lab) },
        )
        delete state.experimentNote
        if (log) log.paint()
        else snapshots()
      } else if (a.startsWith('restore-')) {
        const entry = state.shots?.[+a.slice(8)]
        if (!entry || !widget) return
        if (log && !ExperimentLog.same(entry, state)) {
          try {
            const custom = entry.custom ? LessonProtocol.scene(structuredClone(entry.custom)) : null
            ChartCheck.prepare({ ...b, scene: custom || b.scene }, run.sources)
            const parked = ExperimentLog.capture(state, state.lab || widget.read(), state.experimentNote)
            const latest = state.shots[0]
            if (
              parked.note ||
              !ExperimentLog.same(latest, state) ||
              JSON.stringify(parked.lab) !== JSON.stringify(latest.lab)
            )
              state.shots.unshift(parked)
            delete state.experimentNote
            if (custom) state.custom = custom
            else delete state.custom
            state.lab = structuredClone(entry.lab)
            saveState()
            refresh()
            toast('已保留刚才的读数，恢复记录中的计算式与参数。')
            const target = document.getElementById('unit-' + i)
            target?.scrollIntoView({ block: 'start' })
          } catch (error) {
            toast(error.message)
          }
          return
        }
        section?.update(entry.lab, true)
        widget.set(entry.lab)
      } else if (a === 'hint') {
        state.hint = !state.hint
        state.help = true
        if (state.hint) state.helpAt = new Date().toISOString()
        updateQuiz()
      } else if (a === 'solution') {
        state.reveal = true
        state.help = true
        state.helpAt = new Date().toISOString()
        updateQuiz()
      } else if (a === 'redo') {
        Object.assign(state, { draft: '', work: '', repeat: true, reveal: false, help: false, hint: false })
        updateQuiz()
        $('.active-test [name=response]', el).focus()
      } else if (a.startsWith('self-')) {
        Learning.self(state, a.slice(5))
        updateQuiz()
      } else if (a === 'critique') return ask(i, Learning.prompt(b, state))
      else if (a === 'fix')
        return ask(i, '请根据图形校验信息修正这一幅图，保留原问题和物理关系，给出可直接运行的完整图形。')
      else if (a === 'explain')
        return ask(
          i,
          b.kind === 'plot'
            ? '根据我现在的参数和探针位置，解释观察到的变化。'
            : '请换一种方式讲这一步，把我需要先懂的概念也说清楚。',
        )
      saveState()
    }
    return () => {
      log?.destroy()
      widget?.destroy()
      el.onclick = el.onsubmit = el.oninput = null
    }
  }
  return Object.freeze({ rich, prose, render, renderBlock, mount, grade, blockLabel })
})()
