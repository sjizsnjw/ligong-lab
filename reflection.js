// The learner decides what to write to a time slot. No new API request or mastery inference.
;((root) => {
  'use strict'
  const trim = (v, n = 90) => {
    const text = String(v || '')
      .replace(/\s+/g, ' ')
      .trim()
    return text.length > n ? text.slice(0, n - 1) + '…' : text
  }
  function find(planner, space) {
    if (!space?.planDate || !space.slotId) return
    const day = planner.days.find((d) => d.date === space.planDate)
    if (!day) return
    return day.slots.find((s) => s.id === space.slotId && (!space.course || s.course === space.course))
  }
  function collect(run) {
    const counts = { shots: 0, tries: 0, independent: 0, assisted: 0, wrong: 0, open: 0 }
    const revisit = [],
      plots = []
    for (const [i, b] of run.lesson.blocks.entries()) {
      const ui = run.ui[i] || {}
      if (b.kind === 'plot' && ui.shots?.length) {
        counts.shots += ui.shots.length
        plots.push(trim(b.title || b.scene?.title, 48))
      }
      if (b.kind !== 'check' || !ui.attempts?.length) continue
      counts.tries += ui.attempts.length
      const last = ui.attempts.at(-1)
      if (last.ok === true) counts[last.help ? 'assisted' : 'independent']++
      else {
        if (last.ok === false) counts.wrong++
        else counts.open++
        if (last.ok === false || last.self === 'again') revisit.push(trim(b.skill || b.title || b.task, 52))
      }
    }
    const lines = []
    if (counts.shots)
      lines.push(
        (plots.length === 1 && plots[0] ? '「' + plots[0] + '」' : '实验') +
          '记录了 ' +
          counts.shots +
          ' 组读数。',
      )
    if (counts.tries) {
      const details = []
      for (const [key, name] of [
        ['independent', '独立答对'],
        ['assisted', '借助反馈答对'],
        ['wrong', '待订正'],
        ['open', '无数值判定'],
      ]) {
        if (counts[key]) details.push(counts[key] + ' 题' + name)
      }
      lines.push('练习共作答 ' + counts.tries + ' 次，按各题最后一次作答统计，' + details.join('、') + '。')
    }
    const topics = [...new Set(revisit.filter(Boolean))]
    return {
      done: lines.join('\n'),
      remaining: topics.length
        ? '还想弄清楚' +
          topics
            .slice(0, 4)
            .map((v) => '「' + v + '」')
            .join('、') +
          '。'
        : '',
      counts,
    }
  }
  function append(current, part) {
    const lines = part
      .trim()
      .split('\n')
      .filter((v) => v.trim() && !current.includes(v.trim()))
    return lines.length ? [current, ...lines].filter(Boolean).join('\n') : current
  }
  function capture(space, run) {
    const slot = find(data.planner, space)
    if (!slot) return toast('原时段不在当前计划中，未修改历史记录。')
    if (locked) return toast('当前标签页已停止写入，请先导出副本。')
    const facts = collect(run),
      before = slot.feedback
    const existing = before || {}
    const oldDone = existing.done || '',
      oldRemaining = existing.remaining || ''
    const done = oldDone || facts.done,
      remaining = oldRemaining || facts.remaining
    const parts = [
      ['done', facts.done, '加入本轮实绩'],
      ['remaining', facts.remaining, '加入待订正内容'],
      ['done', String(run.note || '').trim(), '加入我的总结'],
    ]
    const action = (i) =>
      parts[i][1]
        ? '<button class="btn plain" type="button" data-append="' + i + '">' + parts[i][2] + '</button>'
        : ''
    modal(
      '记到当天计划',
      `<section class="slot-entry">
     <div class="slot-entry-header"><strong>${esc(space.planDate)}　${esc(slot.start)}–${esc(slot.end)}</strong>
     <p>${esc(slot.course)} · ${esc(trim(slot.title, 150))}</p></div>
     <p class="sub">这里只写回这个时段。${facts.done ? '按本轮实际操作整理，原有文字已保留。' : ''}你可以改写，进度和用时按实际情况填写，保存时不会调用模型。</p>
     ${oldDone && facts.done ? `<details><summary>本轮操作记录</summary><p class="note">${esc(facts.done)}</p></details>` : ''}
     <label>完成了什么<textarea name="done" rows="4" maxlength="12000">${esc(done)}</textarea></label>
     <div class="actions">${action(0)}${action(2)}</div>
     <label>还有什么没完成<textarea name="remaining" rows="3" maxlength="12000">${esc(remaining)}</textarea></label>
     <div class="actions">${action(1)}</div>
     <div class="entry-numbers"><label>进度（%）<input name="percent" type="number" min="0" max="100" step="any" inputmode="decimal" value="${existing.percent ?? ''}"></label>
     <label>用时（分钟）<input name="minutes" type="number" min="0" max="1440" step="any" inputmode="decimal" value="${existing.minutes ?? ''}"></label></div>
     <button type="button" class="btn plain" data-fill-facts hidden></button>
     <div class="report-check" data-entry-check hidden><small>进度已填 100%，下次规划仍会考虑写在未完成栏的内容。</small>
     <button type="button" class="btn" data-finish-entry>已补完，移入完成记录</button></div>
     <small class="entry-warning" role="status"></small>
   </section>`,
      (form) => {
        if (locked || find(data.planner, space) !== slot || slot.feedback !== before)
          throw Error('时段记录已变动，请返回计划核对后再保存。')
        const number = (key, max) => {
          const text = form.get(key)
          if (text === '') return null
          const n = Number(text)
          if (!Number.isFinite(n) || n < 0 || n > max) throw Error('进度或用时超出范围。')
          return n
        }
        const fields = {
          done: form.get('done'),
          remaining: form.get('remaining'),
          percent: number('percent', 100),
          minutes: number('minutes', 1440),
        }
        if (!Strategy.recorded({ feedback: fields }))
          throw Error('至少写下一项实际进度。如需清空，请回到原计划操作。')
        if (fields.done.length > 12000 || fields.remaining.length > 12000)
          throw Error('内容过长，请精简后保存。')
        if (
          fields.done !== oldDone ||
          fields.remaining !== oldRemaining ||
          fields.percent !== (existing.percent ?? null) ||
          fields.minutes !== (existing.minutes ?? null)
        )
          slot.feedback = { ...fields, at: new Date().toISOString() }
        return 'today/' + space.planDate + '/' + slot.id
      },
    )
    const f = $('#modalform'),
      field = (k) => f.elements.namedItem(k)
    const fill = $('[data-fill-facts]', f)
    const submit = $('button.primary', f)
    submit.textContent = '保存并回到时段'
    const entry = () => ({
      done: field('done').value,
      remaining: field('remaining').value,
      percent: field('percent').valueAsNumber,
    })
    const check = $('[data-entry-check]', f),
      finish = $('[data-finish-entry]', f)
    let suggested = {}
    const update = () => {
      for (const button of f.querySelectorAll('[data-append]')) {
        const [key, part] = parts[button.dataset.append],
          value = field(key).value
        button.hidden = append(value, part) === value
      }
      const current = entry()
      check.hidden = !Cadence.completion(current).conflict
      finish.hidden = !Cadence.finishNote(current)
      suggested = Cadence.suggest({
        done: field('done').value,
        remaining: field('remaining').value,
        percent: field('percent').value || null,
        minutes: field('minutes').value || null,
      })
      const options = [
        suggested.percent != null ? suggested.percent + '%' : '',
        suggested.minutes != null ? suggested.minutes + ' 分钟' : '',
      ].filter(Boolean)
      fill.hidden = !options.length
      fill.textContent = '按原话填入' + options.join('、')
    }
    finish.onclick = () => {
      const merged = Cadence.finishNote(entry())
      if (!merged) return
      field('done').value = merged
      field('remaining').value = ''
      update()
      field('done').focus()
    }
    f.oninput = update
    f.onclick = (e) => {
      const b = e.target.closest('[data-append]')
      if (!b) return
      const [key, part] = parts[b.dataset.append],
        target = field(key)
      const message = $('.entry-warning', f)
      const merged = append(target.value, part)
      if (merged.length > target.maxLength) {
        message.textContent = '文字太长，尚未追加。请精简后再试。'
        return
      }
      message.textContent = ''
      target.value = merged
      update()
      target.focus()
    }
    fill.onclick = () => {
      for (const k of ['minutes', 'percent'])
        if (suggested[k] != null && !field(k).value) field(k).value = suggested[k]
      update()
    }
    update()
  }
  const api = Object.freeze({ collect, find, append, capture })
  if (typeof module !== 'undefined' && module.exports) module.exports = api
  root.Reflection = api
})(globalThis)
