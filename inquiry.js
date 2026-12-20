// Each inquiry is authored from the student’s request and explicitly selected sources.
const Studio = (() => {
  const empty = () => ({ question: '', profile: '', selection: [], scope: 'auto', context: true })

  const modelName = (m) => ModelClient.options.find(([k]) => k === m)?.[1] || '未设置'
  const cmd = (act, t, cls = '', icon = '') =>
    `<button type="button" class="btn ${cls}" data-room="${esc(act)}">${icon ? ico(icon) : ''}${esc(t)}</button>`
  const cut = (t, n) => (String(t || '').length > n ? String(t).slice(0, n) + '…' : String(t || ''))
  const spaceBy = (id) => data.spaces.find((s) => s.id === id)
  const active = (space) => space?.runs?.find((r) => r.id === space.active) || space?.runs?.at(-1)
  const cardDate = (s) =>
    new Date(s.updated).toLocaleString('zh-CN', {
      month: 'long',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    })
  let running = null,
    preparing = null,
    cleanups = [],
    autosave,
    link = null
  function persist(reason) {
    clearTimeout(autosave)
    if (['draft', 'sliding'].includes(reason)) {
      autosave = setTimeout(
        () => {
          autosave = null
          save()
        },
        reason === 'draft' ? 200 : 340,
      )
      return
    }
    autosave = null
    save()
  }
  function flush() {
    if (autosave) persist()
  }
  window.addEventListener('pagehide', flush)
  // Begin the transaction before the storage layer checks for pending
  // writes. A pagehide-only write can be cancelled by a fast reload.
  window.addEventListener('beforeunload', flush)
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) flush()
  })
  function unmount() {
    flush()
    if (running) delete running.view
    for (const f of cleanups) f()
    cleanups = []
  }
  function remember(s) {
    s.updated = new Date().toISOString()
    data.lastSpace = s.id
  }
  function activity() {
    return data.spaces
      .filter((s) => !s.archived)
      .flatMap((s) =>
        s.runs.flatMap((r) =>
          r.lesson.blocks.flatMap((b, i) => {
            const ui = r.ui[i]
            if (!ui) return []
            return [{ s, r, b, i, ui, answer: ui.attempts?.at(-1) }]
          }),
        ),
      )
  }
  const to = (s, r) => '#studio/' + s.id + '/' + r.id
  const gradeCount = (s) =>
    s.runs.reduce((a, r) => a + Object.values(r.ui).reduce((n, u) => n + (u.attempts?.length || 0), 0), 0)
  function sorted(archived = false) {
    return data.spaces
      .filter((s) => !!s.archived === archived)
      .sort((a, b) => Date.parse(b.updated) - Date.parse(a.updated))
  }
  function roomCard(s) {
    const r = active(s),
      source = s.selection.map((x) => data.docs.find((d) => d.id === x.id)?.title).filter(Boolean)
    return `<a class="card course personal" href="${to(s, r)}"><div class="row"><span class="iconBox">${ico('book')}</span><div><h3>${esc(s.title)}</h3><small>${esc(cardDate(s))} · ${s.runs.length} 次研习</small></div></div><p class="sub">${esc(cut(r.lesson.summary || r.question, 95))}</p><div class="row"><span class="badge">${source.length} 份资料　${gradeCount(s)} 次作答</span><span class="forward">继续学习 →</span></div></a>`
  }
  function listRooms(n = Infinity, archived = false) {
    const list = sorted(archived).slice(0, n)
    return list.length
      ? `<div class="grid tiles">${list.map(roomCard).join('')}</div>`
      : `<div class="card empty-room"><span class="iconBox">${ico('folder')}</span><div><h3>从手头的一页资料开始</h3><p class="sub">按计划上课或直接上传讲义。讲解、推导、互动实验和作答会保存在这里。</p></div></div>`
  }
  function focus(space) {
    const run = active(space)
    if (!run || space.focus == null) return ''
    const b = run.lesson.blocks[space.focus]
    return b
      ? `<div class="row focus-tag">${chip('围绕 · ' + Classroom.blockLabel(b))}${cmd('unfocus', '取消引用', 'plain')}</div>`
      : ''
  }
  function lessonPreferences(space) {
    const inherited = !space.id && space.mode !== 'experiment' ? data.planner?.profile?.preferences : ''
    return String(space.preferences ?? inherited ?? '')
      .trim()
      .slice(0, 30000)
  }
  function nextSlot() {
    if (typeof Planner.learnSlot !== 'function') return
    const today = localDay()
    const now = new Date()
    const time = [now.getHours(), now.getMinutes()].map((v) => String(v).padStart(2, '0')).join(':')
    const days = [...(data.planner?.days || [])]
      .filter((d) => d.date >= today)
      .sort((a, b) => a.date.localeCompare(b.date))
    let delayed
    for (const { date, slots } of days) {
      for (const slot of slots) {
        if (Cadence.completion(slot.feedback).closed) continue
        if (date === today && slot.end <= time) {
          delayed = { date, slot }
          continue
        }
        if (date > today && delayed) return delayed
        return { date, slot }
      }
    }
    return delayed
  }
  function lessonForSlot(date, slotId) {
    if (!date || !slotId) return
    return sorted().find(
      (s) => s.mode !== 'experiment' && s.slotId === slotId && s.planDate === date && active(s),
    )
  }
  function slotCard(space) {
    if (space.question || space.course || space.chapter || space.selection.length) return ''
    const next = nextSlot()
    if (!next) return ''
    const { date, slot } = next
    const resume = lessonForSlot(date, slot.id)
    return `<section class="card upcoming-lesson"><div>
      <div class="upcoming-time">${ico('calendar')}${esc(date === localDay() ? '今天' : date)}　${esc(slot.start + '–' + slot.end)}</div>
      <h2>${esc(slot.title)}</h2>
      <p class="sub">${esc([slot.course, slot.chapter].filter(Boolean).join(' · '))}</p></div>
      <button type="button" class="btn primary" data-room="planned" data-date="${esc(date)}" data-slot="${esc(slot.id)}">${resume ? '继续上课' : '按计划上课'}　→</button>
    </section>`
  }
  function launchText(space) {
    return (space.id ? '发送追问' : space.mode === 'experiment' ? '生成交互实验' : '开始上课') + '　→'
  }
  function composer(space) {
    const follow = !!space.id,
      experiment = space.mode === 'experiment',
      planned = !follow && !!(space.course || space.chapter || space.slotId),
      pref = lessonPreferences(space)
    const earlier = sorted().filter((prev) => prev.id !== space.id)
    const label = follow ? '追问或补充资料' : experiment ? '实验要求' : planned ? '本节学习目标' : '学习内容'
    const hint = follow
      ? '写下卡住的地方，或根据这次作答继续学习。'
      : experiment
        ? '描述想验证的现象，或上传实验任务书。'
        : '直接上传讲义就能上课。也可以写课程、章节或想解决的问题。'
    return `<section class="card composer" id="composer">
   <form id="design" autocomplete="off">
    ${focus(space)}
    <label class="ask-label">${label}
    <textarea rows="${planned ? 2 : 3}" maxlength="2400" id="demand" name="question" placeholder="${hint}">${esc(space.question)}</textarea></label>
    ${Sources.panel(space)}<small class="source-help">可以拖入讲义、课件、表格或照片，也可以粘贴截图。</small>
    ${
      experiment
        ? ''
        : `<label class="inline-choice">
      <input type="checkbox" role="switch" name="inlineExperiments" id="inline-experiments" ${data.inlineExperiments !== false ? 'checked' : ''}>
      <span>课中互动实验<small>适合演示时，直接在讲解里调参数、看变化。</small></span>
    </label>`
    }
    <details class="preferences"><summary>${pref ? '已沿用学习偏好 · 查看或修改' : '学习基础与偏好'}</summary>
    <label>基础和目标<textarea name="profile" maxlength="500" rows="2" placeholder="说说你已有的基础，或希望怎样讲解。">${esc(space.profile)}</textarea></label>
    ${pref || space.preferences != null ? `<label>授课偏好（只修改这次研习）<textarea name="preferences" maxlength="30000" rows="3">${esc(pref)}</textarea></label>` : ''}
    ${!follow && !planned ? `<label class="tick"><input name="keep-profile" type="checkbox" ${data.rememberProfile ? 'checked' : ''}>记住基础和目标，用于以后新建的研习</label>` : ''}
    ${earlier.length ? `<label>参考其他研习的摘要与作答<select name="prior"><option value="">仅使用当前研习</option>${earlier.map((p) => `<option value="${p.id}" ${space.prior === p.id ? 'selected' : ''}>${esc(cut(p.title, 58))} · ${esc(cardDate(p))}</option>`).join('')}</select></label>` : ''}
    ${follow ? `<label class="tick"><input type="checkbox" name="context" ${space.context !== false ? 'checked' : ''}>参考这次研习的实验、追问与作答</label>` : ''}
    </details>
    <div class="model-row"><div class="actions"><select aria-label="教学模型" name="model">${ModelClient.options.map(([key, label]) => `<option value="${key}" ${data.model === key ? 'selected' : ''}>${label}</option>`).join('')}</select>
    ${cmd('connect', 'API 设置', 'plain', 'settings')}</div>
    <div class="actions">${cmd('preview', '查看发送内容', 'plain')}<button class="btn primary launch" type="submit">${launchText(space)}</button></div></div>
    <div id="model-status" class="sub"></div><div id="studio-error" role="alert"></div>
   </form>
  </section>`
  }
  function ask(mode) {
    const lab = mode === 'experiment',
      space = lab ? data.labComposer : data.composer
    const origin = space.planDate ? '#today/' + space.planDate : '#studio'
    const previous = lab ? sorted().filter((s) => s.mode === 'experiment') : []
    return `<div class="inquiry">
   ${title(lab ? '交互仿真' : '开始研习', lab ? '描述问题或上传任务书。DeepSeek 设计实验，浏览器实时计算参数变化。' : space.course ? '根据课时目标和学习偏好，完整讲完这一节。' : '按计划上课，也可以直接用自己的资料开始。', space.planDate ? '<a class="btn" href="' + esc(origin) + '">返回当日计划</a>' : '')}
   ${space.course ? '<p class="inquiry-origin">' + ico('book') + esc([space.course, space.chapter].filter(Boolean).join(' · ')) + '</p>' : ''}
   ${lab ? '' : slotCard(space)}
   ${composer(space)}<div id="live"></div>
   ${space.drafts?.length ? '<div class="actions draft-actions"><button class="btn plain" type="button" data-room="draft">找回之前的输入（' + space.drafts.length + '）</button></div>' : ''}
   ${previous.length ? '<div class="row sectionHead"><h2>我的实验</h2></div><div class="grid tiles">' + previous.map(roomCard).join('') + '</div>' : ''}
  </div>`
  }
  function library(archived = false) {
    const tools = `<div class="room-filters"><a class="btn ${archived ? '' : 'selected'}" href="#studio">研习中 ${sorted().length}</a><a class="btn ${archived ? 'selected' : ''}" href="#studio/archived">已归档 ${sorted(true).length}</a><input type="search" id="room-filter" placeholder="查找研习、笔记或原问题" aria-label="查找研习"></div>`
    return (
      title(
        '我的研习',
        '每次学习都可以继续追问、改图、添加资料。',
        `<a class="btn primary" href="#study">${ico('plus')}新建研习</a>`,
      ) +
      tools +
      (!archived &&
      (data.labComposer?.question || data.labComposer?.selection?.length || data.labComposer?.drafts?.length)
        ? '<p><a href="#sim">继续旧版实验草稿</a></p>'
        : '') +
      (archived && !sorted(true).length
        ? '<p class="sub">没有归档内容。归档的研习保留作答和资料，移出当前复习队列。</p>'
        : listRooms(Infinity, archived)) +
      '<p id="no-rooms" class="sub" hidden>没有找到对应的研习。</p>'
    )
  }
  function view(id, rid) {
    const s = spaceBy(id)
    if (!s) return library(id === 'archived')
    const r = s.runs.find((t) => t.id === rid) || active(s)
    if (!r) return library()
    if (s.active !== r.id) {
      s.active = r.id
      delete s.focus
      persist()
    }
    const slot = Reflection.find(data.planner, s)
    const sheetCount = globalThis.AtlasView?.roomSheet?.(s, slot)?.items.length || 0
    const original =
      Number.isInteger(r.focus) &&
      s.runs.find((v) => v.id === r.parent && v.lesson.blocks[r.focus]?.kind === 'check')
    const writeBack = slot ? cmd('reflect', '记到当天计划', 'plain', 'calendar') : ''
    const steps = r.lesson.blocks.map(
      (b, i) =>
        `<button class="outline-item" data-room="jump/${i}"><span>${String(i + 1).padStart(2, '0')}</span>${esc(Classroom.blockLabel(b))}${r.ui[i]?.marked ? '　★' : ''}</button>`,
    )
    return `<div id="room" data-space="${s.id}" data-run="${r.id}">
    <div class="row room-header"><div class="actions"><a class="btn plain" href="#studio">我的研习</a>${s.title === r.lesson.title && r.wholeLesson ? '' : `<span class="sub"> / </span><strong>${esc(cut(s.title, 46))}</strong>`}</div><div class="actions">${cmd('rename', '改名', 'plain')}${cmd('archive', s.archived ? '恢复研习' : '归档', 'plain')}${s.archived ? cmd('discard', '删除', 'danger') : ''}${cmd('export', '导出讲义')}${cmd('follow', '课后追问', 'primary')}</div></div>
    ${s.planDate ? `<div class="actions return-slot"><a class="btn plain return-day" href="#today/${esc(s.planDate)}${slot ? '/' + slot.id : ''}">← 返回 ${esc(s.planDate)} ${slot ? slot.start + '–' + slot.end : ''} 的计划</a>${writeBack}</div>` : ''}<div class="room-grid"><div class="room-body">
    ${r.wholeLesson ? `<details class="lesson-target"><summary>本节目标 · ${esc(stamp(r.at))}</summary><div class="note">${esc(r.question)}</div></details>` : `<div class="question-record"><span class="sub">我的问题 · ${esc(stamp(r.at))}</span><div class="note">${esc(r.question)}</div></div>`}
    ${Classroom.render(r, true, sheetCount)}
    ${original ? `<section class="card return-exercise"><h2>回到这道题</h2><p>${esc(cut(original.lesson.blocks[r.focus].task, 240))}</p><div class="actions"><a class="btn primary" href="${to(s, original)}" data-unit="${r.focus}">回原题修改作答</a><a class="btn" href="#review">复习与订正</a></div></section>` : ''}
    ${r.lesson.missing?.length ? cmd('complete', '继续补充' + r.lesson.missing.join('、'), 'primary') : ''}
    <section class="card run-meta"><h2>课后小结</h2>
    <details><summary>查看本次引用的资料${r.sources.length ? '（' + r.sources.length + '）' : ''}</summary>
    <div class="ref-list">${r.sources.map((x) => `<button type="button" class="btn" data-room="source/${esc(x.id)}">${esc(x.id + ' · ' + x.label)}${x.image ? ' · 图' : ''}</button>`).join('') || '<p class="sub">本次依据你的学习目标和已选记录。</p>'}</div>
    <p class="sub">${esc(modelName(r.metadata.model))} · ${r.metadata.cny ? (r.metadata.requests === 2 ? '含一次修正，合计约 ¥' : '估计费用 ¥') + Number(r.metadata.cny).toFixed(5) : '历史记录'}。请对照原文核查推导、公式和假设。</p></details>
    <details><summary>本轮参考的学习记录</summary><p class="note">${esc(r.memory || '未引用之前的记录')}</p></details>
    <label>我的总结<textarea id="room-note" rows="2" maxlength="4000" placeholder="试着不看推导，写下自己理解的关键点。">${esc(r.note || '')}</textarea></label>${writeBack}${r.noteCopies?.length ? `<details class="note-copies"><summary>其他设备的笔记（${r.noteCopies.length}）</summary>${r.noteCopies.map((v) => '<p class="note">' + esc(v) + '</p>').join('')}</details>` : ''}</section>
    ${r.lesson.next?.length ? `<section class="card paths"><h2>根据本轮内容继续探索</h2>${r.lesson.next.map((t, i) => `<button class="course line" data-room="next/${i}"><strong>${esc(t.title)}</strong><span class="sub">${esc(t.prompt)}</span></button>`).join('')}</section>` : ''}
    ${composer(s)}<div id="live"></div></div>
    <div class="stack room-aside"><section class="card outline"><h2>本轮内容</h2>${steps.join('')}${cmd('follow', '补充材料与追问', 'plain', 'plus')}</section>
    ${Learning.evidenceCard(s)}
    <section class="card"><h2>研习历程</h2><div class="past">${[...s.runs]
      .reverse()
      .map(
        (x) =>
          `<a class="course line ${x.id === r.id ? 'here' : ''}" href="${to(s, x)}"><small>${esc(stamp(x.at))}</small><br>${esc(x.lesson.title)}</a>`,
      )
      .join('')}</div></section></div></div></div>`
  }
  function reviewCard() {
    const all = activity().filter((a) => a.answer && a.ui.next <= localDay())
    if (!all.length) return ''
    return `<section class="card"><div class="row"><h2>今日复习</h2><a class="btn plain" href="#review">全部 ${all.length} 项</a></div>${all
      .slice(0, 2)
      .map(
        (a) =>
          `<a class="course line" href="${to(a.s, a.r)}" data-unit="${a.i}">${esc(Classroom.blockLabel(a.b))}</a>`,
      )
      .join('')}</section>`
  }
  function labSummary(ui) {
    const result = Prediction.summary(ui.shots)
    const count = '<p class="sub">' + ui.shots.length + ' 组实验读数</p>'
    if (!result) return count
    return (
      count +
      '<p class="note">' +
      esc(result.measure + '　预测' + result.forecast + '，计算结果' + result.observed) +
      '。' +
      (result.matches ? '可以换一组条件再试。' : '可以回到实验，核对变化的方向。') +
      '</p>'
    )
  }
  function review(filter = 'all') {
    const rows = activity()
      .filter((a) => a.answer || a.ui.marked || a.ui.shots?.length)
      .sort((a, b) => (a.ui.next || 'zz').localeCompare(b.ui.next || 'zz'))
    const pending = (a) => a.answer?.ok === null && !a.answer.self
    const pendingCount = rows.filter(pending).length
    const related = (s, r, i) => {
      const follow = s.runs.findLast((t) => t.parent === r.id && t.focus === i)
      return follow ? `<a class="btn" href="${to(s, follow)}" data-review-follow>查看这题的追问</a>` : ''
    }
    const subset = rows.filter((a) =>
      filter === 'errors'
        ? Learning.need(a.answer)
        : filter === 'pending'
          ? pending(a)
          : filter === 'star'
            ? a.ui.marked
            : filter === 'experiment'
              ? a.ui.shots?.length
              : filter === 'due'
                ? a.ui.next <= localDay()
                : true,
    )
    return (
      title('复习与订正', '回到原来的问题、资料和实验参数，独立检验理解。') +
      `<div class="tabs">${[['all', '全部记录'], ['due', '到期复习'], ['errors', '待订正'], ...(pendingCount || filter === 'pending' ? [['pending', '待自评 ' + pendingCount]] : []), ...(rows.some((x) => x.ui.shots?.length) ? [['experiment', '实验复盘']] : []), ['star', '收藏']].map(([k, v]) => `<a class="btn ${filter === k ? 'selected' : ''}" href="#review/${k}">${v}</a>`).join('')}</div>
  <div class="grid tiles">${
    subset
      .map(
        ({
          s,
          r,
          b,
          i,
          ui,
          answer,
        }) => `<div class="card"><div class="row">${chip(s.title)}<small>${ui.marked ? '★ ' : ''}${esc(ui.next || '')}</small></div><h2>${esc(Classroom.blockLabel(b))}</h2>
   ${Classroom.prose(b.task || cut(b.text, 180))}${ui.shots?.length ? labSummary(ui) : ''}${answer ? `<p class="sub">${pending({ answer }) ? '开放题待自评' : esc(Learning.status(answer))} · 作答 ${ui.attempts.length} 次</p>` : ''}
   <div class="actions"><a class="btn" href="${to(s, r)}" data-unit="${i}">${ui.shots?.length ? '回到实验' : pending({ answer }) ? '回到作答' : '回到原文'}</a>${related(s, r, i)}${answer ? `<a class="btn primary" href="${to(s, r)}" data-unit="${i}" data-again>重练</a>` : ''}</div></div>`,
      )
      .join('') || '<div class="card"><p>这里还没有对应记录。</p><a href="#study">带着问题开始研习</a></div>'
  }</div>`
    )
  }

  function progress(container) {
    const status = $('#model-status', container)
    if (!status) return
    status.textContent = '发送内容可随时查看。'
    ModelClient.session()
      .then((s) => {
        status.textContent = s.connected
          ? '已连接 DeepSeek · 按实际用量计费' +
            (!current()?.id && current()?.mode !== 'experiment'
              ? '。整节课未通过核验时，最多再调用一次修正。'
              : '')
          : '资料先保存在本机，首次上课时连接自己的 DeepSeek 账户。'
      })
      .catch(() => {
        status.textContent = ModelClient.web
          ? '请用新版系统浏览器重新打开。'
          : '请用理工研习室启动器重新打开。'
      })
  }
  async function connect(resume) {
    const hash = location.hash
    const s = await ModelClient.session()
    if (hash !== location.hash) return
    const after = resume ? '保存并生成' : s.connected ? '替换临时密钥' : '暂存密钥'
    modal(
      '连接 DeepSeek',
      `<form id="provider" autocomplete="off">
    <p>生成时会把本次输入、选中的资料（含图片）、偏好和相关学习记录发送给 DeepSeek，费用由你的 API 账户承担。请先检查资料中的隐私信息，图片不会自动遮挡。</p>
    <p class="sub">${ModelClient.web ? '密钥只暂存在本页内存，刷新或关闭页面会清除。浏览器直连 api.deepseek.com，不把密钥上传到 GitHub。' : '密钥只暂存在本机服务内存，不写入文件、学习记录或备份。'}最长保留两小时。</p>
    ${s.connected ? `<div class="result">已连接 · ${esc(new Date(s.expires).toLocaleTimeString('zh-CN'))} 到期。已调用 ${s.requests} 次 · 估计费用 ¥${s.spent.toFixed(5)}</div>` : ''}
    <label>模型<select name="model">${ModelClient.options.map(([m, label]) => `<option value="${m}" ${data.model === m ? 'selected' : ''}>${label}</option>`).join('')}</select></label>
    <label>DeepSeek API Key<input id="provider-secret" type="password" autocapitalize="off" autocorrect="off" autocomplete="off" required spellcheck="false" placeholder="sk-…"></label>
    <p class="sub">${resume ? '点击“保存并生成”将立即继续这次请求。' : '本次只保存设置。'}以后点击上课、追问或生成即同意发送并计费。整节课未通过核验时，最多再调用一次修正，两次都按实际用量计费。费用以 <a href="https://api-docs.deepseek.com/zh-cn/quick_start/pricing/" target="_blank" rel="noopener noreferrer">DeepSeek 账单</a> 为准。</p>
    <div class="actions"><button class="btn primary">${after}</button>${s.connected ? '<button type="button" class="btn" id="disconnect">清除临时密钥</button>' : ''}</div>
    <p class="danger" id="provider-error" role="alert"></p></form>`,
    )
    const secret = $('#provider-secret')
    const form = $('#provider')
    const here = () => hash === location.hash && $('#dialog').open && form.isConnected
    $('#dialog').addEventListener(
      'close',
      () => {
        secret.value = ''
      },
      { once: true },
    )
    form.onsubmit = async (e) => {
      e.preventDefault()
      e.stopPropagation()
      if (!here() || form.inert) return
      const key = secret.value.trim()
      secret.value = ''
      form.inert = true
      try {
        await ModelClient.session('connect', key, 'usage')
        if (!here()) return
        data.model = form.elements.model.value
        close()
        persist()
        render()
        if (typeof resume === 'function') await resume()
        else if (resume) await beginLesson()
        else toast('已暂存。尚未发起付费请求。')
      } catch (err) {
        if (here()) {
          form.inert = false
          $('#provider-error').textContent = err.message
          secret.focus()
        } else toast(err.message)
      }
    }
    if ($('#disconnect'))
      $('#disconnect').onclick = async () => {
        try {
          await ModelClient.session('disconnect')
          if (!here()) return
          close()
          render()
          toast('已清除本次会话密钥。')
        } catch (err) {
          if (here()) $('#provider-error').textContent = err.message
        }
      }
  }
  function buildMemory(s) {
    const r = active(s)
    const prior = s.prior && s.prior !== s.id && spaceBy(s.prior)
    const extra = prior && !prior.archived ? Learning.summary(prior, 4300) : ''
    const additional = extra ? '\n【主动选入的其他研习摘要】\n' + extra : ''
    if (!r || s.context === false) return additional.trim()
    const focus = s.focus
    const max = 26000 - additional.length
    const list = []
    const safeCut = (v, n) => cut(Outbound.redact(v), n)
    const add = (label, value) => {
      if (value) list.push(Outbound.redact(label + ' · ' + value))
    }
    function describe(b, i) {
      const ui = r.ui[i] || {}
      add('内容', b.title)
      if (b.kind === 'plot') {
        const spec = ui.custom || b.scene
        if (b.columns?.length) add('已绑定的原始数据列', JSON.stringify(b.columns))
        add(
          '图形',
          JSON.stringify({
            ...spec,
            series: spec.series?.map((v) => ({ label: v.label, rows: v.points?.length })),
          }),
        )
        add('当前参数与探针', ui.lab && JSON.stringify(ui.lab))
        if (ui.shots?.length)
          add(
            '最近实验记录',
            JSON.stringify(
              ui.shots
                .filter((v) => ExperimentLog.same(v, ui))
                .slice(0, 2)
                .map((v) => ({ 读数: v.lab, 观察: safeCut(v.note, 420) })),
            ),
          )
        const result = Prediction.summary(ui.shots?.filter((v) => ExperimentLog.same(v, ui)))
        if (result) add('最近一次改变参数的预测', safeCut(JSON.stringify(result), 620))
        add('绘图校验错误', ui.issue)
      }
      if (b.kind === 'table') add('表格', safeCut(JSON.stringify([b.headers, ...b.rows]), 1400))
      if (b.kind === 'flow') add('关系图', JSON.stringify({ nodes: b.nodes, edges: b.edges, 选中: ui.node }))
      if (b.kind === 'check') {
        const a = ui.attempts?.at(-1)
        add('题目', (b.text || '') + ' ' + b.task)
        if (a) {
          add('学生答案', a.answer)
          add('学生思路', a.work)
          add('判定', Learning.status(a))
          add('上次反馈', a.feedback)
          add('尝试', ui.attempts.length + '次；' + (a.help ? '有反馈或提示' : '独立'))
          const errors = ui.attempts.filter((v) => v.ok === false).slice(-2)
          if (errors.length)
            add(
              '最近错误及订正状态',
              JSON.stringify(
                errors.map((v) => ({
                  答案: safeCut(v.answer, 160),
                  过程: safeCut(v.work, 160),
                  反馈: safeCut(v.feedback, 160),
                  已改正: a.ok === true,
                })),
              ),
            )
          add('本地据以计算的式子，请复核', b.expr)
        } else add('未提交的思路', ui.draft)
      }
      if (i === focus) {
        add('本段内容', b.text)
        add('推导', b.steps?.join('\n'))
        add('读到第几步', ui.step)
        add('代码', b.code)
      }
    }
    if (r.lesson.blocks[focus]) describe(r.lesson.blocks[focus], focus)
    add('上次问题', r.question)
    add('上次总结', r.lesson.summary)
    add('我的笔记', r.note)
    r.lesson.blocks.forEach((b, i) => {
      if (focus !== i && ['plot', 'check', 'flow'].includes(b.kind)) describe(b, i)
    })
    r.lesson.blocks.forEach((b, i) => {
      if (focus !== i && ['derive', 'explain', 'code'].includes(b.kind))
        add(b.title, [b.text, b.steps?.join('\n'), b.formula, b.code].filter(Boolean).join(' '))
    })
    // Traverse the selected branch only, so an older version can be explored without leaking later answers.
    const seen = new Set([r.id])
    let parent = r.parent
    while (parent && !seen.has(parent)) {
      seen.add(parent)
      const p = s.runs.find((v) => v.id === parent)
      if (!p) break
      add('此前研习', p.question + ' ' + p.lesson.summary)
      add('此前笔记', p.note)
      for (const item of Object.values(p.ui))
        if (item.attempts?.length) add('此前作答', JSON.stringify(item.attempts.at(-1)))
      parent = p.parent
    }
    return cut(list.join('\n'), max - 1) + additional
  }
  function current() {
    const page = route()[0]
    if (page === 'studio') return spaceBy($('#room')?.dataset.space)
    if (page === 'sim') return data.labComposer
    if (page === 'study') return data.composer
  }
  function complain(message) {
    const box = $('#studio-error')
    if (!box) return toast(message)
    box.textContent = message
    box.className = message ? 'result retry' : ''
    if (message) box.scrollIntoView({ block: 'nearest' })
  }
  function lessonQuestion(space) {
    const own = space.question.trim()
    if (own) return own
    if (space.id && space.context !== false)
      return '请依据刚才的作答、推导、实验和笔记，讲清尚未掌握的关键点，针对当前困难带我巩固。'
    if (space.mode === 'experiment' && space.selection.length)
      return '请从我选中的资料识别实验目标、已知条件和需要操作的量，创建可以调节参数、计算并验证结果的交互实验。材料不足时指出缺口。'
    const subject = [space.course, space.chapter].filter(Boolean).join(' · ')
    if (subject || space.selection.length)
      return (
        '请结合学习基础和目标，根据' +
        (space.selection.length ? '我选中的资料' : '课程主题') +
        '完整讲授' +
        (subject ? '《' + subject + '》' : '这一课') +
        '，先解释这节课要解决的问题。'
      )
    return ''
  }
  function lessonSources(space) {
    const planner = data.planner
    const day = space.planDate && planner.days.find((d) => d.date === space.planDate)
    const slot = day && day.slots.find((v) => v.id === space.slotId)
    const catalog = (slot && planner.catalogs.find((c) => c.id === slot.catalog)) || planner
    const course = catalog.courses.find((c) => c.name === space.course)
    const chapter = course?.chapters.find((v) => v.title === space.chapter)
    const ids = new Set(slot?.refs?.length ? slot.refs : chapter?.refs || [])
    const refs = catalog.sources.filter((s) => s.role !== 'schedule' && ids.has(s.id))
    return { purpose: 'lesson', chapter: space.chapter, refs }
  }
  async function beginLesson() {
    const space = current()
    if (!space || space.id) return
    return prepare(false)
  }
  function reconnect(space, single = false) {
    const parent = active(space)?.id
    return connect(() => current() === space && active(space)?.id === parent && prepare(false, single))
  }
  async function prepare(preview = false, single = false) {
    if (locked) return complain('页面已停止写入，请先保存副本并刷新。')
    if (Planner.busy()) return complain('计划正在生成，请等待完成。')
    if (preparing) return
    if (running) {
      if (running.space === current()) $('#live')?.scrollIntoView({ block: 'start' })
      else toast('上一份研习仍在生成，完成后会自动保存。')
      return
    }
    flush()
    const form = $('#design'),
      space = current()
    if (!space || !form || !form.reportValidity()) return
    if (!space.id && space.mode !== 'experiment') {
      const saved = lessonForSlot(space.planDate, space.slotId)
      if (saved) return navigate('studio/' + saved.id + '/' + active(saved).id)
    }
    if (form.dataset.parsing) return complain('正在读取资料，请稍候。')
    const question = lessonQuestion(space)
    if (!question)
      return complain(
        space.mode === 'experiment'
          ? '请先写下实验要求，或上传实验任务书。'
          : '上传资料、选择课程或写下学习内容即可开始。',
      )
    const model = data.model
    const stillHere = () => form.isConnected && current() === space && model === data.model
    complain('')
    const go = $('.launch', form)
    go.disabled = true
    go.textContent = '整理资料中…'
    form.inert = true
    preparing = space
    try {
      const connected = (await ModelClient.session()).connected
      if (!stillHere()) return
      if (!connected && !preview) return await reconnect(space, single)
      const pref = lessonPreferences(space)
      const profile = [space.profile, pref && !space.profile.includes(pref) ? pref : '']
        .filter(Boolean)
        .join('\n')
      const m = await Sources.collect(space, question, { ...lessonSources(space), preferences: profile })
      if (!stillHere()) return
      if (m.images.length && model === 'deepseek-v4-pro')
        throw Error('本课有图片，Pro 只能阅读文字。请在模型选择里切换到 Flash 后再开始。')
      const isExperiment = space.mode === 'experiment'
      const wholeLesson = !space.id && !isExperiment
      let request = {
        kind: isExperiment ? 'experiment' : 'lesson',
        wholeLesson,
        inlineExperiments: isExperiment || data.inlineExperiments !== false,
        model,
        question,
        profile,
        memory: buildMemory(space),
        sources: m.sources.map(({ id, label, text, image }) => ({
          id,
          label,
          text,
          ...(image ? { image: true } : {}),
        })),
        images: m.images,
        maxTokens: wholeLesson || isExperiment ? 32768 : 16000,
      }
      const filtered = Outbound.filter(request)
      if (filtered.count) {
        request = filtered.request
        m.sources = m.sources.map((s, i) => ({ ...s, ...request.sources[i] }))
        ;(m.warnings ??= []).push(
          '部分文字含疑似密钥或口令。本次发送已隐藏这些文字，请检查后再发送。原始资料仍在本机。',
        )
      }
      const masked = filtered.count || m.warnings?.some((w) => /疑似密钥|凭据|口令/.test(w))
      const job = { space, request, m, parent: active(space)?.id || null, focus: space.focus, pref, single }
      const q = connected ? await ModelClient.quote(request) : null
      if (!stillHere()) return
      if (preview || masked || !q || !enoughForRequest(q)) return confirmPreview(job, q)
      return start({ ...job, ticket: q.ticket })
    } catch (err) {
      if (form.isConnected && current() === space) complain(err.message)
      else toast(err.message)
    } finally {
      preparing = null
      go.disabled = false
      go.textContent = launchText(space)
      form.inert = running?.space === space
    }
  }
  function enoughForRequest(q) {
    return (
      (q.available === null && q.session?.limit === null) ||
      (Number.isFinite(q.available) && q.available >= q.quote.cnyUpper)
    )
  }
  function confirmPreview(job, quote) {
    const { m, request, space } = job
    const enough = !quote || enoughForRequest(quote)
    const chars = m.sources.reduce((n, p) => n + p.text.length, 0)
    const picked = new Set(m.sources.map((x) => x.sourceId))
    const omitted = space.selection.filter((x) => !picked.has(x.id))
    modal(
      '本轮发送预览',
      `<section class="send-preview">
    <h3>${esc(modelName(request.model))}　· api.deepseek.com</h3>
    <p>确认后会将下方内容与教学指令一起发送给 DeepSeek。文件保存在本机，只附上列出的文字和图片。</p>
    <div class="result">${m.full ? '所选资料' : '本次采用的片段'} · ${chars} 字 · ${m.images.length} 张图片
    ${quote ? `<br>本次费用最多按 ¥${quote.quote.cnyUpper.toFixed(5)} 预留，按实际用量结算。` : '<p class="sub">尚未连接。查看内容不会产生费用。</p>'}</div>
    ${!enough ? '<p class="danger">本次会话可用金额不足。请检查用量或减少本次使用的资料。</p>' : ''}
    ${m.warnings?.map((t) => `<p class="src-warning">${esc(t)}</p>`).join('') || ''}
    ${omitted.length ? `<p class="danger">未检索到以下资料的匹配片段：${esc(omitted.map((x) => data.docs.find((d) => d.id === x.id)?.title).join('、'))}</p>` : ''}
    <details open><summary>我的问题与学习基础</summary><p class="note">${esc(request.question + '\n' + request.profile)}</p></details>
    ${quote?.evidence ? `<details><summary>本机表格识别与数值依据</summary><pre class="source-text">${esc(quote.evidence)}</pre></details>` : ''}
    ${request.memory ? `<details><summary>历史与当前实验 · ${request.memory.length} 字</summary><pre class="source-text">${esc(request.memory)}</pre></details>` : ''}
    ${m.sources.map((p, i) => `<details ${i === 0 || p.image ? 'open' : ''}><summary>${esc(p.id + ' · ' + p.label)} ${p.image ? '附图' : p.text.length + ' 字'}</summary>${p.image ? `<img src="${m.images[m.sources.slice(0, i).filter((x) => x.image).length]}" alt="${esc(p.label)}">` : `<pre class="source-text">${esc(p.text)}</pre>`}</details>`).join('')}
    <div class="actions"><button class="btn primary" id="confirm-gen">${!quote ? '连接并生成' : enough ? '确认付费并发送一次' : '查看 API 用量'}</button>${button('返回修改', 'close')}</div></section>`,
    )
    $('#confirm-gen').onclick = async (event) => {
      if (event.currentTarget.disabled) return
      event.currentTarget.disabled = true
      close()
      try {
        if (!quote) await reconnect(space, true)
        else if (!enough) await connect(false)
        else await start({ ...job, ticket: quote.ticket, single: true })
      } catch (e) {
        complain(e.message)
      }
    }
  }

  function addPreview(job, block, i) {
    const box = $('#live .lessons')
    if (!box || current() !== job.space || (active(job.space)?.id || null) !== job.parent) return
    box.insertAdjacentHTML('beforeend', Classroom.renderBlock(block, i, job.preview, true))
    const el = box.lastElementChild
    cleanups.push(
      Classroom.mount(el, block, i, job.preview, {
        preview: true,
        source: (id) => Sources.reference(job.preview, id),
      }),
    )
  }
  function showLive(job) {
    const panel = $('#live'),
      form = $('#design')
    if (!panel || !form || current() !== job.space) return
    const origin = (active(job.space)?.id || null) === job.parent
    job.view = { panel, form, origin, hash: location.hash }
    if (!origin) {
      panel.innerHTML =
        '<div class="result">另一个版本正在生成，完成后会添加到历程。' + cmd('abort', '停止') + '</div>'
      return
    }
    const coverage = job.m?.sources?.length
      ? '已选用 ' +
        job.m.sources.length +
        ' 段资料' +
        (job.m.images?.length ? '，含 ' + job.m.images.length + ' 张图' : '') +
        '。'
      : ''
    const status = job.request.wholeLesson
      ? '正在准备整节课'
      : job.request.kind === 'experiment'
        ? '正在设计实验'
        : '正在整理讲解'
    panel.innerHTML = `<section class="card generation"><div class="row"><div><h2>${status}</h2><div class="sub" id="stream-count" role="status">${coverage}请保持页面打开…</div></div>${cmd('abort', '停止')}</div><div class="meter"><b></b></div><p class="sub">${esc(modelName(job.request.model))} · 可以先阅读已完成的部分，结束后自动保存。</p></section><div class="stack lessons"></div>`
    form.inert = true
    if (job.request.wholeLesson && $('#composer')) $('#composer').hidden = true
    if (job.repairing) repairStatus(job)
    job.partial.forEach((b, i) => addPreview(job, b, i))
  }
  // A first run replaces the draft object before the storage transaction
  // finishes. Track the actual form, including a leave-and-return at the same URL.
  function visible(view) {
    return !!(
      view &&
      location.hash === view.hash &&
      view.form.isConnected &&
      view.panel.isConnected &&
      $('#design') === view.form &&
      $('#live') === view.panel
    )
  }
  function release(job) {
    if (running !== job) return
    running = null
    const view = job.view
    delete job.view
    if (!visible(view)) return
    if (view.origin) return view
    // The student browsed another version of this lesson. Retire only our notice.
    view.panel.replaceChildren()
  }
  async function saveRun(job, runId) {
    const view = release(job)
    let stored = false
    try {
      stored = await save()
    } catch {
      // Keep the in-memory lesson accessible even if a storage operation fails.
    }
    if (!running && visible(view) && spaceBy(job.space.id) === job.space && job.space.active === runId) {
      if (job.keepDraft) {
        render()
        const panel = $('#live')
        if (panel) {
          panel.innerHTML =
            '<div class="result">已停止修正。<a href="#studio/' +
            esc(job.space.id) +
            '/' +
            esc(runId) +
            '">查看保留的讲义</a></div>'
          panel.scrollIntoView({ block: 'nearest' })
        }
      } else navigate('studio/' + job.space.id + '/' + runId)
    } else if (stored) toast('已将新内容保存在“我的研习”。')
    if (!stored) toast('新研习还未保存。请在刷新或关闭前导出当前副本。')
  }
  function generationFailed(job, error) {
    const message = job.controller.signal.aborted
      ? '已停止。原资料和上次的内容已保留，中止前的用量可能已计费。'
      : error?.message || '研习生成失败。请核对输入后再试。'
    if (!release(job)) return toast(message)
    render()
    complain(message)
  }
  function repairStatus(job) {
    if (!visible(job.view) || !job.view.origin) return
    const heading = $('#live .generation h2')
    if (heading) heading.textContent = '正在修正本节讲义'
    const status = $('#stream-count')
    if (status) status.textContent = job.repairing
  }
  function repairAccepted(first, next) {
    if (next.assessmentIssues?.length || next.missing?.length) return false
    const had = (l, k) => l.blocks.some((b) => b.kind === k)
    if (had(first, 'plot') && !had(next, 'plot')) return false
    if (first.blocks.some((b) => b.refs?.length) && !next.blocks.some((b) => b.refs?.length)) return false
    return next.blocks.some((b) => b.kind !== 'check')
  }
  function combinedUsage(first, second) {
    if (!second?.usage) return first
    return {
      ...first,
      cny: Math.round(((first.cny || 0) + (second.cny || 0)) * 1e6) / 1e6,
      usage: {
        input: first.usage.input + second.usage.input,
        output: first.usage.output + second.usage.output,
      },
      requests: 2,
    }
  }
  // A deliberate one-call preview, a follow-up, or a classroom the student
  // has left never authorizes another request. Only validated local issues
  // can trigger a correction, with its own price check and single-use ticket.
  function canRepair(job) {
    return (
      !locked &&
      !job.controller.signal.aborted &&
      visible(job.view) &&
      job.view.origin &&
      current() === job.space &&
      running === job &&
      data.model === job.request.model
    )
  }
  // A corrupt document has no usable first draft. Keep strict JSON parsing
  // and never resubmit network, authentication, billing or cancellation errors.
  async function retryDocument(job, error) {
    const { request, controller } = job
    if (
      error.code !== 'lesson_format' ||
      !error.metadata ||
      !error.session?.expires ||
      !request.wholeLesson ||
      job.single ||
      request.repairNotes ||
      !canRepair(job)
    )
      throw error
    const retry = {
      ...request,
      repairNotes: [
        '上次没有完整可读的讲义。精简重复文字，保持必要推导和练习，使用严格 JSON。公式优先用 Unicode，检查所有反斜杠与引号的转义。',
      ],
    }
    const q = await ModelClient.quote(retry)
    if (!canRepair(job) || error.session.expires !== q.session?.expires || !enoughForRequest(q)) throw error
    job.repairing = '讲义格式不完整，正在请 DeepSeek 重写一次。两次均按用量计费。'
    job.partial = []
    job.preview.ui = {}
    job.view.panel.querySelector?.('.lessons')?.replaceChildren()
    repairStatus(job)
    const next = await ModelClient.generate(retry, q.ticket, controller.signal, () => {})
    if (controller.signal.aborted) throw Error('已停止重写讲义。')
    return { ...next, metadata: combinedUsage(error.metadata, next.metadata) }
  }
  async function repairLesson(job, first) {
    const { request, controller } = job
    const issues = first.lesson.assessmentIssues
    if (!request.wholeLesson || job.single || request.repairNotes || !Array.isArray(issues) || !issues.length)
      return first
    const notes = [
      ...new Set(
        issues
          .filter((s) => typeof s === 'string')
          .map((s) =>
            Outbound.redact(s)
              .replace(/[\u0000-\u001f]+/g, ' ')
              .trim()
              .slice(0, 360),
          )
          .filter(Boolean),
      ),
    ].slice(0, 10)
    if (!notes.length) return first
    const eligible = () => canRepair(job)
    const keep = (reason, metadata) => {
      if (controller.signal.aborted) job.keepDraft = true
      first.lesson.warnings.push(reason)
      return { ...first, metadata: combinedUsage(first.metadata, metadata) }
    }
    if (!eligible()) return keep('已保留本次讲义，未额外调用模型。')
    let submitted = false
    try {
      const retry = { ...request, repairNotes: notes }
      job.repairing = '部分内容未通过核验。正在核对修正费用，可以停止并保留首稿。'
      repairStatus(job)
      const q = await ModelClient.quote(retry)
      if (!eligible() || (first.session?.expires && first.session.expires !== q.session?.expires))
        return keep('已保留本次讲义，未额外调用模型。')
      if (!enoughForRequest(q)) return keep('本次会话可用金额不足，已保留首稿，未额外调用模型。')
      job.repairing = '正在额外调用一次 DeepSeek 修正内容，按实际用量计费。停止后保留首稿。'
      repairStatus(job)
      submitted = true
      const revised = await ModelClient.generate(retry, q.ticket, controller.signal, () => {})
      if (controller.signal.aborted) return keep('已停止修正，保留首稿，两次用量已合计。', revised.metadata)
      if (!repairAccepted(first.lesson, revised.lesson))
        return keep('修正稿仍未通过核验，保留首稿，两次用量已合计。', revised.metadata)
      return { ...revised, metadata: combinedUsage(first.metadata, revised.metadata) }
    } catch (error) {
      const charge = error.metadata
        ? '两次用量已合计。'
        : submitted
          ? '修正请求用量未确认，请核对 DeepSeek 账单。'
          : '未额外调用模型。'
      return keep(
        (controller.signal.aborted ? '已停止修正。' : '修正未完成。') + '已保留首稿。' + charge,
        error.metadata,
      )
    }
  }
  async function start(job) {
    if (
      locked ||
      Planner.busy() ||
      running ||
      !$('#live') ||
      current() !== job.space ||
      (active(job.space)?.id || null) !== job.parent ||
      job.request.model !== data.model
    )
      return complain('当前任务已变化，请重新开始。')
    const { space, m, request, ticket } = job
    const sources = m.sources.map(({ id, sourceId, page, label, text, image }) => ({
      id,
      sourceId,
      page,
      label,
      text,
      ...(image ? { image: true } : {}),
    }))
    const parent = job.parent
    const controller = new AbortController()
    running = Object.assign(job, {
      controller,
      preview: { ui: {}, sources, wholeLesson: request.wholeLesson },
      partial: [],
    })
    try {
      showLive(job)
      $('#live').scrollIntoView({ block: 'start' })
      const pending = ModelClient.generate(request, ticket, controller.signal, (part) => {
        if (request.wholeLesson && part.type === 'preview' && part.block.kind === 'check') return
        if (
          part.type === 'preview' &&
          (request.inlineExperiments || !['plot', 'flow'].includes(part.block.kind))
        ) {
          job.partial.push(part.block)
          addPreview(job, part.block, job.partial.length - 1)
        }
        if (!$('#stream-count') || current() !== space) return
        if (part.type === 'progress')
          $('#stream-count').textContent = job.partial.length
            ? '已完成 ' + job.partial.length + ' 段，正在继续讲解…'
            : '正在阅读和分析，请保持页面打开…'
        if (part.type === 'repair') $('#stream-count').textContent = part.message
      })
      const ev = await pending.then(
        (first) => repairLesson(job, first),
        (error) => retryDocument(job, error),
      )
      const tracked = StudyBook.fromPreview(job.partial, job.preview.ui, ev.lesson.blocks)
      const coverage = (m.warnings || []).filter((w) =>
        /未发送|未参与|节选|未纳入|超出|截取|覆盖范围/.test(w),
      )
      if (coverage.length)
        ev.lesson.warnings.push(
          '本次使用了部分资料。' + cut(coverage[0].replace('下方预览', '课后资料'), 250),
        )
      const run = {
        id: uid(),
        at: new Date().toISOString(),
        parent: parent || null,
        focus: job.focus ?? null,
        question: request.question,
        profile: request.profile.slice(0, 500),
        wholeLesson: request.wholeLesson,
        inlineExperiments: request.inlineExperiments,
        memory: request.memory,
        sources,
        lesson: ev.lesson,
        metadata: ev.metadata,
        ui: tracked,
      }
      const firstRun = !space.id,
        viewing = visible(job.view) && job.view.origin && (active(space)?.id || null) === parent
      if (firstRun) {
        Object.assign(space, {
          id: uid(),
          created: run.at,
          title: run.lesson.title,
          runs: [],
          preferences: job.pref,
        })
        data.spaces.unshift(space)
        const kind = space.mode === 'experiment' ? 'labComposer' : 'composer'
        data[kind] = { ...empty(), mode: space.mode || 'study', drafts: space.drafts || [] }
        delete space.drafts
        if (data.rememberProfile && !space.course && !space.slotId) data[kind].profile = space.profile
      }
      space.runs.push(run)
      if (firstRun || viewing || space.active === parent) {
        space.active = run.id
        space.question = ''
        delete space.focus
        delete space.prior
      }
      remember(space)
      await saveRun(job, run.id)
    } catch (e) {
      generationFailed(job, e)
    }
  }
  function follow(space, i, text) {
    if (i != null) space.focus = i
    if (text) space.question = text
    persist()
    const form = $('#design')
    const wrap = $('.focus-tag', form)
    wrap?.remove()
    form.insertAdjacentHTML('afterbegin', focus(space))
    const area = $('#demand')
    area.value = space.question || ''
    area.focus({ preventScroll: true })
    $('#composer').scrollIntoView({ block: 'center' })
  }
  function noteAttempt(s, reason) {
    remember(s)
    persist(reason)
    if (reason === 'attempt' || !reason) {
      const target = $('.room-aside .evidence')
      if (target) target.outerHTML = Learning.evidenceCard(s)
      else $('.room-aside .outline')?.insertAdjacentHTML('afterend', Learning.evidenceCard(s))
    }
  }
  function mount() {
    const filter = $('#room-filter')
    if (filter)
      filter.oninput = () => {
        const query = filter.value.trim().toLowerCase()
        const cards = [...document.querySelectorAll('.personal')]
        for (const card of cards) {
          const s = spaceBy(card.hash.split('/')[1])
          const haystack = [
            s.title,
            ...s.runs.flatMap((r) => [
              r.lesson.title,
              r.lesson.summary,
              r.question,
              r.note,
              ...r.sources.map((src) => src.label),
            ]),
          ]
            .join(' ')
            .toLowerCase()
          card.hidden = !haystack.includes(query)
        }
        $('#no-rooms').hidden = !cards.length || cards.some((v) => !v.hidden)
      }
    const form = $('#design')
    if (form) {
      const s = current()
      form.onsubmit = (e) => {
        e.stopPropagation()
        e.preventDefault()
        prepare()
      }
      form.oninput = (e) => {
        const { name, value, checked } = e.target
        if (name === 'model') {
          data.model = value
          progress(form)
        } else if (name === 'context') s.context = checked
        else if (name === 'inlineExperiments') data.inlineExperiments = checked
        else if (name === 'prior') s.prior = value
        else if (name === 'keep-profile') data.rememberProfile = checked
        else if (['profile', 'preferences', 'question'].includes(name)) s[name] = value
        else return
        persist(
          ['inlineExperiments', 'context', 'model', 'prior', 'keep-profile'].includes(name)
            ? undefined
            : 'draft',
        )
      }
      form.addEventListener('change', flush)
      Sources.bind(form, s)
      progress(form)
      if (running?.space === s) showLive(running)
      if ($('#room')) {
        const r = active(s)
        const room = $('#room')
        const finishMotion = (e) => {
          if (e.target.closest('.interactive')) flush()
        }
        room.addEventListener('change', flush)
        room.addEventListener('focusout', flush)
        room.addEventListener('pointerup', finishMotion)
        room.addEventListener('keyup', finishMotion)
        cleanups.push(() => {
          room.removeEventListener('change', flush)
          room.removeEventListener('focusout', flush)
          room.removeEventListener('pointerup', finishMotion)
          room.removeEventListener('keyup', finishMotion)
        })
        $('#room-note').oninput = (e) => {
          r.note = e.target.value
          r.notedAt = new Date().toISOString()
          noteAttempt(s, 'draft')
        }
        for (const node of document.querySelectorAll('#room .room-body > .lessons > .lesson-block')) {
          const i = +node.dataset.b
          cleanups.push(
            Classroom.mount(node, r.lesson.blocks[i], i, r, {
              ask: (n, text) => follow(s, n, text),
              source: (ref) => Sources.reference(r, ref),
              saveState: (why) => noteAttempt(s, why),
              refresh: render,
            }),
          )
        }
        if (link != null) {
          const index = link
          requestAnimationFrame(() => $('#unit-' + index)?.scrollIntoView({ block: 'start' }))
          link = null
        }
      }
    }
  }
  function metricsPanel() {
    const items = activity(),
      attempts = items.flatMap((x) => x.ui.attempts || []),
      graded = attempts.filter((t) => typeof t.ok === 'boolean')
    const graphs = items.filter((x) => x.ui.lab).length
    return `<article class="card dynamic-overview"><div class="row"><h2>定制研习</h2><a class="btn" href="#review">复习记录</a></div>
  <p class="sub">共 ${data.spaces.length} 个主题 · ${graphs} 幅交互图 · ${attempts.length} 次作答 · ${graded.length} 次数值判定，答对 ${graded.filter((x) => x.ok).length} 次</p>
  ${items
    .filter((x) => x.answer?.ok === false)
    .slice(-5)
    .map(
      (x) =>
        `<a class="course line" href="${to(x.s, x.r)}" data-unit="${x.i}">${esc(x.b.title)} · ${esc(x.answer.feedback)}</a>`,
    )
    .join('')}</article>`
  }
  function integrate(page) {
    if (
      page === 'analysis' ||
      page === 'journal' ||
      page === 'wrong' ||
      page === 'plan' ||
      page === 'train'
    ) {
      const t = $('.lead')
      if (t && (data.spaces.length || page === 'journal')) {
        t.insertAdjacentHTML('afterend', page === 'plan' ? reviewCard() : metricsPanel())
      }
    }
  }
  function searchItems() {
    return data.spaces.flatMap((s) =>
      s.runs.map((r) => [
        s.title + ' · ' + r.lesson.title,
        to(s, r),
        [
          r.note,
          r.question,
          r.lesson.summary,
          ...r.lesson.blocks.map((b) => [b.title, b.text, b.task].join(' ')),
        ].join(' '),
      ]),
    )
  }
  document.addEventListener('click', async (e) => {
    try {
      const anchor = e.target.closest('[data-unit]')
      if (anchor) {
        link = Number(anchor.dataset.unit)
        if (anchor.hash === location.hash && !anchor.hasAttribute('data-again')) {
          const target = $('#unit-' + link)
          link = null
          target?.scrollIntoView({ block: 'start' })
        }
        if (anchor.hasAttribute('data-again')) {
          const [, id, rid] = anchor.hash.slice(1).split('/'),
            s = spaceBy(id),
            r = s.runs.find((r) => r.id === rid),
            ui = r.ui[link]
          Object.assign(ui, { help: false, hint: false, reveal: false, draft: '', work: '', repeat: true })
          persist()
        }
      }
      if (!e.target.closest('#side') && !e.target.closest('[data-act="menu"]'))
        $('#side').classList.remove('open')
      const control = e.target.closest('[data-room]')
      if (!control) return
      const [a, b] = control.dataset.room.split('/'),
        s = current(),
        r = active(s)
      if (a === 'connect') return await connect(false)
      if (a === 'preview') return prepare(true)
      if (a === 'planned') {
        if (running || preparing || control.disabled) return
        const { date, slot } = control.dataset
        control.disabled = true
        try {
          return await Planner.learnSlot(date, slot)
        } finally {
          control.disabled = false
        }
      }
      if (a === 'abort') return running?.controller.abort()
      if (a === 'unfocus') {
        delete s.focus
        control.closest('.focus-tag').remove()
        persist()
        return
      }
      if (a === 'source') return Sources.reference(r, b)
      if (a === 'sheet')
        return AtlasView.showRoomSheet(AtlasView.roomSheet(s, Reflection.find(data.planner, s)))
      if (a === 'next') {
        delete s.focus
        return follow(s, null, r.lesson.next[b].prompt)
      }
      if (a === 'complete') {
        delete s.focus
        return follow(
          s,
          null,
          '上次的要求是“' +
            cut(Outbound.redact(r.question), 1700) +
            '”。请只补上遗漏的' +
            r.lesson.missing.join('、') +
            '。',
        )
      }
      if (a === 'follow') return follow(s)
      if (a === 'jump') return $('#unit-' + Number(b))?.scrollIntoView({ block: 'start' })
      if (a === 'archive') {
        if (running?.space === s) return toast('请等本次生成完成或停止后再归档。')
        s.archived = !s.archived
        await save()
        navigate(s.archived ? 'studio' : 'studio/' + s.id + '/' + r.id)
        return toast(s.archived ? '已归档。可在“我的研习”恢复。' : '已恢复到研习列表。')
      }
      if (a === 'discard' && s.archived) {
        if (running?.space === s) return toast('请等本次生成完成或停止后再删除。')
        return modal(
          '删除这份已归档的研习',
          '<p>会永久移除此研习的 ' +
            s.runs.length +
            ' 版讲义、作答和实验快照。知识库原始附件不受影响。已生成的其他讲义与导出的文件不会被修改。</p><p>建议先在平台设置中导出备份。</p><label>输入“确认删除”后保存<input name="consent" autocomplete="off" required></label>',
          (o) => {
            if (o.get('consent') !== '确认删除') throw Error('没有匹配确认文字，未删除任何记录。')
            data.spaces = data.spaces.filter((x) => x !== s)
            if (data.lastSpace === s.id) delete data.lastSpace
            for (const entry of [data.composer, data.labComposer, ...data.spaces])
              if (entry.prior === s.id) delete entry.prior
            return 'studio/archived'
          },
        )
      }
      if (a === 'rename')
        return modal('重命名研习', field('名称', 'title', s.title, 'text', true), (o) => {
          s.title = o.get('title').trim().slice(0, 160) || s.title
        })
      if (a === 'reflect' && r) return Reflection.capture(s, r)
      if (a === 'export') return exportLesson(s, r)
      if (a === 'draft') return Planner.restoreDraft(s)
      if (a === 'use-doc') {
        Sources.add(
          data.composer,
          data.docs.find((d) => d.id === b),
        )
        persist()
        navigate('study')
      }
    } catch (err) {
      toast(err.message)
    }
  })
  return {
    ask,
    view,
    review,
    library,
    beginLesson,
    connect,
    mount,
    unmount,
    integrate,
    searchItems,
    empty,
    activity,
    buildMemory,
    busy: (s) => !!(running || preparing) && (!s || running?.space === s || preparing === s),
  }
})()
