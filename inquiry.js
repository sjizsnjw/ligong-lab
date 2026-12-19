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
      : `<div class="card empty-room"><span class="iconBox">${ico('folder')}</span><div><h3>从手头的一页资料开始</h3><p class="sub">上传讲义、实验数据或一道题，写下你想弄懂的地方。推导、交互图和作答会保存在这里。</p></div></div>`
  }
  function focus(space) {
    const run = active(space)
    if (!run || space.focus == null) return ''
    const b = run.lesson.blocks[space.focus]
    return b
      ? `<div class="row focus-tag">${chip('围绕 · ' + (b.title || '第 ' + (space.focus + 1) + ' 段'))}${cmd('unfocus', '取消引用', 'plain')}</div>`
      : ''
  }
  function composer(space) {
    const follow = !!space.id,
      experiment = space.mode === 'experiment'
    const earlier = sorted().filter((prev) => prev.id !== space.id)
    return `<section class="card composer" id="composer">
   ${follow ? '<h2>继续研习</h2>' : ''}
   <form id="design" autocomplete="off">
    ${focus(space)}
    <label class="ask-label">${follow ? '接下来想怎么学？' : experiment ? '想做什么实验？' : '你想弄懂什么？'}
    <textarea rows="${follow ? 3 : 5}" maxlength="2400" id="demand" name="question" placeholder="${follow ? '可以调整图形、指定新的参数、要求另一种推导，或让老师根据刚才的作答出题。' : experiment ? '用自己的话描述想验证的现象、需要调节的量，或直接上传实验要求。' : '告诉我你想解决的问题，或直接上传一页讲义、题目或笔记。'}">${esc(space.question)}</textarea></label>
    ${Sources.panel(space)}<small class="source-help">可拖入 PDF、课件、表格、照片或粘贴截图。点资料名可以选择原文和附图范围。</small>
    <details class="preferences" ${space.profile || space.prior ? 'open' : ''}><summary>学习基础与资料范围</summary>
    <label>目前的基础、目标与偏好<textarea name="profile" maxlength="500" rows="2" placeholder="说说你已有的基础，或希望怎样讲解。">${esc(space.profile)}</textarea></label>
    ${!follow ? `<label class="tick"><input name="keep-profile" type="checkbox" ${data.rememberProfile ? 'checked' : ''}>作为以后新研习的学习基础，仅保存在此浏览器</label>` : ''}
    ${earlier.length ? `<label>额外参考哪次研习的学习记录？<select name="prior"><option value="">仅使用当前研习</option>${earlier.map((p) => `<option value="${p.id}" ${space.prior === p.id ? 'selected' : ''}>${esc(cut(p.title, 58))} · ${esc(cardDate(p))}</option>`).join('')}</select></label><small>可带入所选主题的学习摘要、总结、最近作答、错因和实验预测方向。发送前可预览，不会读取该主题的其他原始附件。</small>` : ''}
    <div class="settings-row"><label>材料处理<select name="scope"><option value="auto">按问题检索相关片段</option><option value="full" ${space.scope === 'full' ? 'selected' : ''}>全部选中页的文字</option></select></label>
     ${follow ? `<label class="tick"><input type="checkbox" name="context" ${space.context !== false ? 'checked' : ''}>参考本次研习的实验、追问与作答记录</label>` : ''}
     <label>云端输出上限<select name="limit">${[3000, 6000, 10000, 16000].map((n) => `<option value="${n}" ${n === (space.limit || 6000) ? 'selected' : ''}>${n} tokens</option>`).join('')}</select></label>
    </div></details>
    <div class="model-row"><div class="actions"><select aria-label="教学模型" name="model">${ModelClient.options.map(([key, label]) => `<option value="${key}" ${data.model === key ? 'selected' : ''}>${label}</option>`).join('')}</select>
    ${cmd('connect', 'API 设置', 'plain', 'settings')}</div>
    <div class="actions">${cmd('preview', '发送预览', 'plain')}<button class="btn primary launch" type="submit">${follow ? '生成下一步' : experiment ? '生成交互实验' : '开始研习'}　→</button></div></div>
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
   ${title(lab ? '交互仿真' : '开始研习', lab ? '描述问题或上传任务书。DeepSeek 设计实验，浏览器实时计算参数变化。' : '围绕自己的问题和资料学习，随时可以追问。', space.planDate ? '<a class="btn" href="' + esc(origin) + '">返回当日计划</a>' : '')}
   ${space.course ? '<p class="inquiry-origin">' + ico('book') + esc([space.course, space.chapter].filter(Boolean).join(' · ')) + '</p>' : ''}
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
    const writeBack = slot ? cmd('reflect', '记到当天计划', 'plain', 'calendar') : ''
    const steps = r.lesson.blocks.map(
      (b, i) =>
        `<button class="outline-item" data-room="jump/${i}"><span>${String(i + 1).padStart(2, '0')}</span>${esc(b.title || cut(b.text || b.task, 28) || '研习内容')}${r.ui[i]?.marked ? '　★' : ''}</button>`,
    )
    return `<div id="room" data-space="${s.id}" data-run="${r.id}">
    <div class="row room-header"><div class="actions"><a class="btn plain" href="#studio">我的研习</a><span class="sub"> / </span><strong>${esc(cut(s.title, 46))}</strong></div><div class="actions">${cmd('rename', '改名', 'plain')}${cmd('archive', s.archived ? '恢复研习' : '归档', 'plain')}${s.archived ? cmd('discard', '删除', 'danger') : ''}${cmd('export', '导出讲义')}${cmd('follow', '继续提问', 'primary')}</div></div>
    ${s.planDate ? `<div class="actions return-slot"><a class="btn plain return-day" href="#today/${esc(s.planDate)}${slot ? '/' + slot.id : ''}">← 返回 ${esc(s.planDate)} ${slot ? slot.start + '–' + slot.end : ''} 的计划</a>${writeBack}</div>` : ''}<div class="room-grid"><div class="room-body">
    <div class="question-record"><span class="sub">我的问题 · ${esc(stamp(r.at))}</span><div class="note">${esc(r.question)}</div></div>
    ${Classroom.render(r)}
    ${r.lesson.missing?.length ? cmd('complete', '继续补充' + r.lesson.missing.join('、'), 'primary') : ''}
    <section class="card run-meta"><h2>本轮资料与依据</h2>
    <div class="ref-list">${r.sources.map((x) => `<button type="button" class="btn" data-room="source/${esc(x.id)}">${esc(x.id + ' · ' + x.label)}${x.image ? ' · 图' : ''}</button>`).join('') || '<p class="sub">本轮仅依据你的提问和已选的学习上下文。</p>'}</div>
    <p class="sub">${esc(modelName(r.metadata.model))} · 输入 ${esc(r.metadata.usage.input)}，输出 ${esc(r.metadata.usage.output)} tokens · ${r.metadata.cny ? '估计费用 ¥' + Number(r.metadata.cny).toFixed(5) : '历史记录'}。请对照原文核查模型的推导、公式和假设。</p>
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
          `<a class="course line" href="${to(a.s, a.r)}" data-unit="${a.i}">${esc(a.b.title || a.b.task)}</a>`,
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
    const subset = rows.filter((a) =>
      filter === 'errors'
        ? Learning.need(a.answer)
        : filter === 'star'
          ? a.ui.marked
          : filter === 'experiment'
            ? a.ui.shots?.length
            : filter === 'due'
              ? a.ui.next <= localDay()
              : true,
    )
    return (
      title('研习复习', '回到原来的问题、资料和实验参数，独立检验理解。') +
      `<div class="tabs">${[['all', '全部记录'], ['due', '到期复习'], ['errors', '待订正'], ...(rows.some((x) => x.ui.shots?.length) ? [['experiment', '实验复盘']] : []), ['star', '收藏']].map(([k, v]) => `<a class="btn ${filter === k ? 'selected' : ''}" href="#review/${k}">${v}</a>`).join('')}</div>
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
        }) => `<div class="card"><div class="row">${chip(s.title)}<small>${ui.marked ? '★ ' : ''}${esc(ui.next || '')}</small></div><h2>${esc(b.title)}</h2>
   ${Classroom.prose(b.task || cut(b.text, 180))}${ui.shots?.length ? labSummary(ui) : ''}${answer ? `<p class="sub">${esc(Learning.status(answer))} · 作答 ${ui.attempts.length} 次</p>` : ''}
   <div class="actions"><a class="btn" href="${to(s, r)}" data-unit="${i}">${ui.shots?.length ? '回到实验' : '回到原文'}</a>${answer ? `<a class="btn primary" href="${to(s, r)}" data-unit="${i}" data-again>重练</a>` : ''}</div></div>`,
      )
      .join('') || '<div class="card"><p>这里还没有对应记录。</p><a href="#study">带着问题开始研习</a></div>'
  }</div>`
    )
  }

  function progress(container) {
    const status = $('#model-status', container)
    if (!status) return
    status.textContent = '发送前可以核对材料、学习记录和费用。'
    ModelClient.session()
      .then((s) => {
        status.textContent = s.connected
          ? '本次会话可用 ¥' + Math.max(0, s.limit - s.spent - s.reserved).toFixed(4) + ' · 每次发送前确认'
          : '尚未设置 DeepSeek 密钥。资料先保存在本机，发送前可预览。'
      })
      .catch(() => {
        status.textContent = ModelClient.web ? '请用新版系统浏览器重新打开。' : '请用理工研习室启动器重新打开。'
      })
  }
  async function connect(resume) {
    const s = await ModelClient.session()
    modal(
      'DeepSeek 设置',
      `<form id="provider" autocomplete="off">
    <p class="sub">DeepSeek 使用你自己的 API 账户计费。${ModelClient.web ? '密钥只暂存在当前页面内存里，最多两小时，刷新或关闭页面会清除。确认发送时，浏览器直接连接 api.deepseek.com，密钥不会上传到 GitHub。请在自己信任的设备上使用。' : '密钥只在本机服务内存中保留两小时，不写入文件、学习记录或备份。'}</p>
    ${s.connected ? `<div class="result">本机已保存临时密钥，${esc(new Date(s.expires).toLocaleTimeString('zh-CN'))} 到期。<br>本次预算 ¥${s.limit} · 已调用 ${s.requests} 次 · 按用量估计 ¥${s.spent.toFixed(5)} · 预留 ¥${s.reserved.toFixed(5)}</div>` : ''}
    <label>模型<select name="model">${ModelClient.options.map(([m, label]) => `<option value="${m}" ${data.model === m ? 'selected' : ''}>${label}</option>`).join('')}</select></label>
    <label>DeepSeek API Key<input id="provider-secret" type="password" autocapitalize="off" autocorrect="off" autocomplete="off" required spellcheck="false" placeholder="sk-…"></label>
    <label>本次会话预算上限（元）<input type="number" inputmode="decimal" min=".01" step=".01" max="100" name="cap" value="1.00" required></label>
    <p class="sub">保存不会调用 API。每次发送给 DeepSeek 都要先查看预览并确认。估算以高峰时段未命中缓存价格为依据，实际金额以 <a href="https://api-docs.deepseek.com/zh-cn/quick_start/pricing/" target="_blank" rel="noopener noreferrer">官方计价</a> 及服务商实际账单为准。</p>
    <div class="actions"><button class="btn primary">${s.connected ? '替换临时密钥' : ModelClient.web ? '仅在本页暂存' : '仅本机暂存'}</button>${s.connected ? '<button type="button" class="btn" id="disconnect">清除临时密钥</button>' : ''}</div>
    <p class="danger" id="provider-error" role="alert"></p></form>`,
    )
    const secret = $('#provider-secret')
    $('#dialog').addEventListener(
      'close',
      () => {
        secret.value = ''
      },
      { once: true },
    )
    $('#provider').onsubmit = async (e) => {
      e.preventDefault()
      e.stopPropagation()
      const f = e.target,
        key = secret.value.trim()
      secret.value = ''
      try {
        await ModelClient.session('connect', key, +f.elements.cap.value)
        data.model = f.elements.model.value
        close()
        persist()
        render()
        if (typeof resume === 'function') await resume()
        else if (resume) await prepare(true)
        else toast('已暂存。尚未发起付费请求。')
      } catch (err) {
        if ($('#provider-error')) $('#provider-error').textContent = err.message
      }
    }
    if ($('#disconnect'))
      $('#disconnect').onclick = async () => {
        await ModelClient.session('disconnect')
        close()
        render()
        toast('已清除本次会话密钥。')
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
  async function prepare(force = false) {
    if (locked) return complain('页面已停止写入，请先保存副本并刷新。')
    if (Planner.busy()) return complain('计划正在生成，请等待完成。')
    if (running) {
      if (running.space === current()) $('#live')?.scrollIntoView({ block: 'start' })
      else toast('上一份研习仍在生成，完成后会自动保存。')
      return
    }
    flush()
    const form = $('#design'),
      space = current()
    if (!form || !form.reportValidity()) return
    if (form.dataset.parsing) return complain('正在解析资料。请等待本机读取完成。')
    const question =
      space.question.trim() ||
      (space.selection.length
        ? space.mode === 'experiment'
          ? '请从我选中的资料识别实验目标、已知条件和需要操作的量，创建可以调节参数、计算并验证结果的交互实验。材料不足时指出缺口。'
          : '请根据我选中的资料，结合我的学习基础，找出关键问题并带我理解和独立练习。'
        : '')
    if (!question) return complain('请先写下希望解决的具体问题。')
    const model = data.model
    complain('')
    const go = $('.launch', form)
    go.disabled = true
    go.textContent = '整理资料中…'
    try {
      const connected = (await ModelClient.session()).connected
      const m = await Sources.collect(space, question)
      if (m.images.length && model === 'deepseek-v4-pro')
        throw Error('Pro 不支持图片。请切换到 Flash 或取消附图。')
      if (!form.isConnected || current() !== space || model !== data.model) return
      let request = {
        kind: space.mode === 'experiment' ? 'experiment' : 'lesson',
        model,
        question,
        profile: space.profile,
        memory: buildMemory(space),
        sources: m.sources.map(({ id, label, text, image }) => ({
          id,
          label,
          text,
          ...(image ? { image: true } : {}),
        })),
        images: m.images,
        maxTokens: space.limit || 6000,
      }
      {
        const filtered = Outbound.filter(request)
        if (filtered.count) {
          request = filtered.request
          m.sources = m.sources.map((s, i) => ({ ...s, ...request.sources[i] }))
          ;(m.warnings ??= []).push(
            '部分文字含疑似密钥或口令。已在本次发送内容中隐藏，请检查下方预览。原始资料仍在本机，导出备份时请妥善保管。',
          )
        }
        if (m.images.length) (m.warnings ??= []).push('请检查每张附图中的个人信息和凭据，图片不会自动遮挡。')
      }
      const job = { space, request, m, parent: active(space)?.id || null, focus: space.focus }

      const q = connected ? await ModelClient.quote(request) : null
      if (!form.isConnected || current() !== space) return
      confirmPreview(job, q)
      return
    } catch (err) {
      if (form.isConnected && current() === space) complain(err.message)
      else toast(err.message)
    } finally {
      go.disabled = false
      go.textContent = space.id
        ? '生成下一步　→'
        : space.mode === 'experiment'
          ? '生成交互实验　→'
          : '开始研习　→'
    }
  }
  function confirmPreview(job, quote) {
    const { m, request, space } = job
    const enough = !quote || quote.available >= quote.quote.cnyUpper
    const chars = m.sources.reduce((n, p) => n + p.text.length, 0)
    const picked = new Set(m.sources.map((x) => x.sourceId))
    const omitted = space.selection.filter((x) => !picked.has(x.id))
    modal(
      '本轮发送预览',
      `<section class="send-preview">
    <h3>${esc(modelName(request.model))}　· api.deepseek.com</h3>
    <p>确认后会将下方内容与教学指令一起发送给 DeepSeek。文件保存在本机，只附上列出的文字和图片。</p>
    <div class="result">${m.full ? '选中页全文' : '按问题检索的片段'} · ${chars} 字 / 材料共 ${m.size} 字 · ${m.images.length} 张图片
    ${quote ? `<br>本次预留 ¥${quote.quote.cnyUpper.toFixed(5)} · 可用 ¥${quote.available.toFixed(5)}<p class="sub">保守估算按未缓存输入与最大 ${request.maxTokens} 输出 tokens 计算。仅一次请求，不自动重试。</p>` : '<p class="sub">设置自己的 DeepSeek 密钥后可查看本次预估费用。</p>'}</div>
    ${!enough ? '<p class="danger">剩余预算不足。请缩小资料范围或降低本轮输出上限。</p>' : ''}
    ${m.warnings?.map((t) => `<p class="src-warning">${esc(t)}</p>`).join('') || ''}
    ${omitted.length ? `<p class="danger">未检索到以下资料的匹配片段：${esc(omitted.map((x) => data.docs.find((d) => d.id === x.id)?.title).join('、'))}</p>` : ''}
    <details open><summary>我的问题与学习基础</summary><p class="note">${esc(request.question + '\n' + request.profile)}</p></details>
    ${quote?.evidence ? `<details><summary>本机表格识别与数值依据</summary><pre class="source-text">${esc(quote.evidence)}</pre></details>` : ''}
    ${request.memory ? `<details><summary>历史与当前实验 · ${request.memory.length} 字</summary><pre class="source-text">${esc(request.memory)}</pre></details>` : ''}
    ${m.sources.map((p, i) => `<details ${i === 0 || p.image ? 'open' : ''}><summary>${esc(p.id + ' · ' + p.label)} ${p.image ? '附图' : p.text.length + ' 字'}</summary>${p.image ? `<img src="${m.images[m.sources.slice(0, i).filter((x) => x.image).length]}" alt="${esc(p.label)}">` : `<pre class="source-text">${esc(p.text)}</pre>`}</details>`).join('')}
    <div class="actions"> <button class="btn primary" id="confirm-gen">${!quote ? '设置 DeepSeek 并查看费用' : enough ? '确认付费并发送一次' : '管理会话预算'}</button>${button('返回修改', 'close')}</div></section>`,
    )
    $('#confirm-gen').onclick = async () => {
      close()
      try {
        if (!quote || !enough) await connect(true)
        else await start({ ...job, ticket: quote.ticket })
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
    panel.innerHTML = `<section class="card generation"><div class="row"><div><h2>${esc(modelName(job.request.model))} 正在生成</h2><div class="sub" id="stream-count" role="status">正在读取资料，请保持标签页打开…</div></div>${cmd('abort', '停止')}</div><div class="meter"><b></b></div><p class="sub">下面是已接收的段落，完成校验后保存为新版本。</p></section><div class="stack lessons"></div>`
    form.inert = true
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
    if (!running && visible(view) && spaceBy(job.space.id) === job.space && job.space.active === runId)
      navigate('studio/' + job.space.id + '/' + runId)
    else if (stored) toast('已将新内容保存在“我的研习”。')
    if (!stored) toast('新研习还未保存。请在刷新或关闭前导出当前副本。')
  }
  function generationFailed(job, error) {
    const message = job.controller.signal.aborted
      ? '已停止。原材料与上一版内容均已保留。' + '中止前的生成可能已计费，用量未确认时仍将预留本轮预算。'
      : error?.message || '研习生成失败。请核对输入后再试。'
    if (!release(job)) return toast(message)
    render()
    complain(message)
  }
  async function start(job) {
    if (locked || Planner.busy() || running || !$('#live') || current() !== job.space)
      return complain('当前任务状态已变化，请稍后重新预览。')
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
    running = Object.assign(job, { controller, preview: { ui: {}, sources }, partial: [] })
    try {
      showLive(job)
      $('#live').scrollIntoView({ block: 'start' })
      const ev = await ModelClient.generate(request, ticket, controller.signal, (part) => {
        if (part.type === 'preview') {
          job.partial.push(part.block)
          addPreview(job, part.block, job.partial.length - 1)
        }
        if (!$('#stream-count') || current() !== space) return
        if (part.type === 'progress')
          $('#stream-count').textContent =
            '已接收 ' + part.chars + ' 个字符 · 完成 ' + job.partial.length + ' 个部分'
        if (part.type === 'repair') $('#stream-count').textContent = part.message
      })
      const tracked = StudyBook.fromPreview(job.partial, job.preview.ui, ev.lesson.blocks)
      const run = {
        id: uid(),
        at: new Date().toISOString(),
        parent: parent || null,
        focus: job.focus ?? null,
        question: request.question,
        profile: request.profile,
        memory: request.memory,
        sources,
        lesson: ev.lesson,
        metadata: ev.metadata,
        ui: tracked,
      }
      const firstRun = !space.id,
        viewing = visible(job.view) && job.view.origin && (active(space)?.id || null) === parent
      if (firstRun) {
        Object.assign(space, { id: uid(), created: run.at, title: run.lesson.title, runs: [] })
        data.spaces.unshift(space)
        const kind = space.mode === 'experiment' ? 'labComposer' : 'composer'
        data[kind] = { ...empty(), mode: space.mode || 'study', drafts: space.drafts || [] }
        delete space.drafts
        if (data.rememberProfile) data[kind].profile = space.profile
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
        else if (name === 'limit') s.limit = Number(value)
        else if (name === 'prior') s.prior = value
        else if (name === 'keep-profile') data.rememberProfile = checked
        else if (['scope', 'profile', 'question'].includes(name)) s[name] = value
        else return
        persist(
          ['scope', 'context', 'limit', 'model', 'prior', 'keep-profile'].includes(name)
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
      if (a === 'abort') return running?.controller.abort()
      if (a === 'unfocus') {
        delete s.focus
        control.closest('.focus-tag').remove()
        persist()
        return
      }
      if (a === 'source') return Sources.reference(r, b)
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
    connect,
    mount,
    unmount,
    integrate,
    searchItems,
    empty,
    activity,
    buildMemory,
    busy: (s) => !!running && (!s || running.space === s),
  }
})()
