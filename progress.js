// Evidence from the student's own work. Self-assessments never count as verified numerical answers.
const Learning = (() => {
  const days = [1, 3, 7, 14, 30, 60]
  function dayPlus(offset) {
    const at = new Date()
    at.setDate(at.getDate() + offset)
    return localDay(at)
  }
  // A new draft can hide an old solution. It cannot undo a hint or a
  // correction seen today, including after leaving and reopening the room.
  function supported(ui, prior = ui.attempts?.at(-1), at = new Date()) {
    const day = localDay(at)
    return !!(
      (Number.isFinite(Date.parse(ui.helpAt)) && localDay(ui.helpAt) === day) ||
      (prior && (prior.ok === false || prior.help) && localDay(prior.at) === day)
    )
  }
  function record(ui, a) {
    const prior = ui.attempts?.at(-2)
    const practicedToday = prior && localDay(new Date(prior.at)) === localDay(new Date(a.at))
    if (supported(ui, prior || null, a.at)) a.help = true
    const independent = a.ok === true && !a.help
    if (!independent) {
      ui.streak = 0
      ui.next = dayPlus(a.ok === true ? 1 : 0)
      return
    }
    if (!(practicedToday && prior.ok && !prior.help)) ui.streak = (ui.streak || 0) + 1
    ui.streak = Math.max(1, ui.streak || 1)
    ui.next = dayPlus(days[Math.min(ui.streak - 1, days.length - 1)])
  }
  function self(ui, level) {
    const a = ui.attempts?.at(-1)
    if (!a || a.ok !== null || !['again', 'clear'].includes(level)) return
    a.self = level
    a.checkedAt = new Date().toISOString()
    ui.next = dayPlus(level === 'clear' ? 1 : 0)
  }
  function status(a) {
    if (!a) return '还未作答'
    if (a.ok === false) return '需订正'
    if (a.ok === null)
      return a.self === 'again' ? '自评仍有疑问' : a.self === 'clear' ? '自评已理解' : '思路待评阅'
    return a.help ? '借助反馈答对' : '独立答对'
  }
  function need(a) {
    return a?.ok === false || (a?.ok === null && a.self === 'again')
  }
  function action(a) {
    if (a.ok === null) return a.self === 'clear' ? '换情境自测' : '请模型评阅'
    return a.ok === false ? '分析这次误算' : a.help ? '独立复测' : '练迁移题'
  }
  function prompt(b, u) {
    const a = u.attempts?.at(-1)
    const lead = '围绕「' + (b.skill || b.title || b.task.slice(0, 45)) + '」'
    if (!a) return lead + '给我一个不泄露结果的起步提示。'
    if (a.ok === null && a.self !== 'clear')
      return (
        lead +
        '对照问题和资料评阅我最后一次写下的思路。先指出已成立的部分，再指出第一个需要补证或改正的地方，让我自己完成。'
      )
    if (a.ok === false)
      return (
        lead +
        '结合我的列式和最近 ' +
        u.attempts.filter((v) => v.ok === false).length +
        ' 次错误，从最早偏离题意的一步开始检查。证据不足就先提一个能区分错因的问题，不要直接揭晓答案。'
      )
    if (a.help)
      return (
        lead +
        '我借助提示或反馈才改对。请换一组数据或边界条件，出一道能检验同一难点的题让我独立做，不要在题干和讲解里泄题。'
      )
    return (
      lead +
      '请把关键关系迁移到不同的实际情境中，改变一项关键假设。让我先预测结果或独立列式，再通过练习验证。'
    )
  }
  function facts(s) {
    return s.runs
      .flatMap((r) =>
        r.lesson.blocks.map((b, i) => ({ s, r, b, i, ui: r.ui[i], answer: r.ui[i]?.attempts?.at(-1) })),
      )
      .filter((t) => t.answer)
  }
  const cut = (s, n) => (String(s || '').length > n ? String(s).slice(0, n) + '…' : String(s || ''))
  function summary(space, limit = 1400) {
    if (!space) return ''
    const r = space.runs.find((x) => x.id === space.active) || space.runs.at(-1)
    if (!r) return ''
    // Mask complete fields before clipping. A partial token can no longer be
    // recognized by the final request filter. The stored text stays intact.
    const quote = (s, n) => cut(Outbound.redact(s), n)
    const parts = [
      '研习主题 ' + space.title,
      '上次目标 ' + quote(r.question, 210),
      '已学习 ' + quote(r.lesson.summary, 320),
    ]
    if (r.note) parts.push('我的总结 ' + quote(r.note, 300))
    // Follow the selected version back to its root, just like a follow-up in
    // the classroom. Answers from sibling or later versions stay local.
    const versions = new Map(space.runs.map((v) => [v.id, v])),
      runs = []
    for (let v = r; v && versions.delete(v.id); v = versions.get(v.parent)) runs.push(v)
    const prediction = runs
      .flatMap((run) => Object.values(run.ui).map((ui) => globalThis.Prediction?.summary(ui.shots)))
      .filter(Boolean)
      .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))[0]
    if (prediction)
      parts.push(
        '上次实验改变 ' +
          quote(prediction.control, 72) +
          '，观察 ' +
          quote(prediction.measure, 72) +
          '，预测' +
          prediction.forecast +
          '，按当时条件计算' +
          prediction.observed +
          '。',
      )
    const evidence = facts({ runs }).sort(
      (a, b) =>
        Number(need(b.answer)) - Number(need(a.answer)) || Date.parse(b.answer.at) - Date.parse(a.answer.at),
    )
    for (const { b, ui, answer: a } of evidence.slice(0, 6)) {
      parts.push(
        [
          b.skill || b.title,
          quote(b.task, 120),
          status(a),
          ui.attempts.length + ' 次尝试',
          quote(a.answer, 120),
          a.work && quote(a.work, 100),
          a.ok === false && quote(a.feedback, 130),
        ]
          .filter(Boolean)
          .join(' · '),
      )
    }
    return quote(parts.join('\n'), limit - 1)
  }
  function evidenceCard(s) {
    const tests = facts(s),
      due = tests.filter((v) => v.ui.next <= localDay()),
      wrong = tests.filter((v) => need(v.answer))
    const plotCount = s.runs.reduce(
      (n, r) =>
        n +
        Object.values(r.ui)
          .filter((u) => u.shots?.length)
          .reduce((m, u) => m + u.shots.length, 0),
      0,
    )
    if (!tests.length && !plotCount) return ''
    const priority = wrong[0] || due[0] || tests.find((x) => x.answer.ok && x.answer.help)
    return `<section class="card evidence"><div class="row"><h2>学习进展</h2><a href="#review">复习</a></div>
   <div class="evidence-strip" aria-label="作答记录">${tests
     .slice(-30)
     .map(
       ({ b, r, i, answer }) =>
         `<a href="#studio/${s.id}/${r.id}" data-unit="${i}" class="piece ${need(answer) ? 'error' : answer.ok === true && !answer.help ? 'solved' : 'assisted'}" aria-label="${esc(b.title + ' · ' + status(answer))}" title="${esc(b.title + ' · ' + status(answer))}"></a>`,
     )
     .join('')}</div>
   <p class="sub">${tests.filter((x) => x.answer.ok === true && !x.answer.help).length} 题独立答对 · ${due.length} 项到期 · ${plotCount} 次实验快照</p>
   ${priority ? `<a class="course line" href="#studio/${s.id}/${priority.r.id}" data-unit="${priority.i}"><small>${need(priority.answer) ? '先订正' : due.length ? '到期再练' : '建议独立重做'}</small><strong>${esc(priority.b.skill || priority.b.title || cut(priority.b.task, 55))}</strong></a>` : ''}</section>`
  }
  return { record, supported, self, status, need, action, prompt, summary, evidenceCard, facts }
})()
