// The URL chooses a read-only catalogue. Neither browsing history nor starting
// a lesson from it changes the active plan or the student's draft.
;(() => {
  'use strict'
  const plan = () => data.planner || {}
  const records = () => (Array.isArray(plan().catalogs) ? plan().catalogs : [])
  function catalog(id = '') {
    const p = plan(),
      record = records().find((c) => c.id === (id || p.current)) || (!id ? p : null)
    if (!record || (id && id !== p.current && !record.courses?.length)) return null
    const sources = Array.isArray(record.sources) ? record.sources : []
    return {
      id: record.id === p.current ? '' : id,
      record,
      sources,
      items: Atlas.normalize(record.courses, sources),
    }
  }
  const coursesURL = (id, i = '', j = '') =>
    id
      ? `#courses/${i}/${j}/${encodeURIComponent(id)}`
      : '#courses' + (i === '' ? '' : '/' + i) + (j === '' || j == null ? '' : '/' + j)
  const formulasURL = (id) => (id ? '#formulas/' + encodeURIComponent(id) : '#formulas')
  // Committed snapshots are immutable. Keep only the small grouping index
  // between visits, not a second copy of each day's course and source text.
  const grouped = new WeakMap()
  function catalogGroups(list, current) {
    const cached = grouped.get(list)
    if (cached && cached.current === current && cached.length === list.length) return cached.rows
    // A reused catalogue can have a different date, timetable and S-numbers.
    // Compare the actual cited pages, without copying long excerpts into keys.
    const texts = new Map(),
      groups = new Map()
    function key(record, items) {
      const byId = new Map((record.sources || []).map((s) => [s.id, s]))
      const refs = (list) =>
        list.map((id) => {
          const s = byId.get(id)
          if (!texts.has(s.text)) texts.set(s.text, texts.size)
          return [s.sourceId, s.page, !!s.image, texts.get(s.text)]
        })
      return JSON.stringify(
        items.map((c) => [
          c.name,
          c.aim,
          c.description,
          c.chapters.map((t) => [t.title, t.summary, t.goal, t.topics, refs(t.refs)]),
          c.formulas.map((f) => [f.name, f.latex, f.chapter, f.meaning, f.conditions, refs(f.refs)]),
        ]),
      )
    }
    const latest = list.find((c) => c.id === current)
    if (!latest) return []
    const previous = list
      .filter((c) => c !== latest && c.courses?.length)
      .reverse()
      .sort((a, b) => b.date.localeCompare(a.date))
    for (const record of [latest, ...previous]) {
      const items = Atlas.normalize(record.courses, record.sources)
      if (!items.length && record !== latest) continue
      const k = key(record, items)
      if (!groups.has(k)) {
        const name = items[0]?.name || '暂无课程'
        groups.set(k, {
          record,
          name: name + (items.length > 1 ? ' 等 ' + items.length + ' 门' : ''),
          ids: new Set(),
        })
      }
      groups.get(k).ids.add(record.id)
    }
    const rows = [...groups.values()]
    grouped.set(list, { current, length: list.length, rows })
    return rows
  }
  function picker(view) {
    const list = records(),
      current = plan().current
    if (list.length < 2) return ''
    const groups = catalogGroups(list, current)
    if (groups.length < 2) return ''
    const labels = new Map()
    const options = groups
      .map(({ record, name, ids }) => {
        // Deep links retain their exact date and preferences even if an
        // equivalent edition is the default representative of the group.
        const selected = ids.has(view.record.id)
        const shown = selected ? view.record : record
        const id = shown.id === current ? '' : shown.id
        const label = `${id ? '历史' : '当前目录'} · ${shown.date} · ${name}`
        const count = (labels.get(label) || 0) + 1
        labels.set(label, count)
        return `<option value="${esc(id)}" ${selected ? 'selected' : ''}>${esc(label)}${count > 1 ? '（' + count + '）' : ''}</option>`
      })
      .join('')
    return `<select id="atlas-catalog" aria-label="切换课程目录" title="查看其他日期的课程和公式，不会改变当前定制">${options}</select>`
  }
  // An old lesson can point to a clone of the current directory. Its profile
  // and citation numbers still belong to that date. Avoid a duplicate option.
  function equivalentEdition(view, formula = false) {
    if (!view.id || !catalogGroups(records(), plan().current)[0]?.ids.has(view.id)) return ''
    return `<a class="atlas-edition" href="${formula ? '#formulas' : '#courses'}">复看 ${esc(view.record.date)} · 回到当前目录</a>`
  }
  const rich = (s) => Classroom.rich(s)
  const pad = (n) => String(n + 1).padStart(2, '0')
  const norm = (s) =>
    String(s || '')
      .normalize('NFKC')
      .toLowerCase()
      .replace(/[\s\\{}$]/g, '')
  const matches = (q, ...fields) => !q || fields.some((s) => norm(s).includes(q))
  const number = (v, items, field) => {
    if (v == null || v === '') return -1
    if (/^(0|[1-9]\d*)$/.test(String(v))) return Number(v)
    return items.findIndex((item) => item[field] === v)
  }
  const link = (href, label, cls = '', icon = '') =>
    `<a class="btn ${cls}" href="${href}">${icon ? ico(icon) : ''}${esc(label)}</a>`
  const customize = () => link('#custom/courses', '定制课程', '', 'settings')
  const wrapper = (kind, html, id = '') =>
    `<div id="atlas" data-view="${kind}" data-catalog="${esc(id)}">${html}</div>`
  const icon = (name) => `<span class="atlas-icon">${ico(name)}</span>`
  const title = (
    heading,
    subtitle,
    buttons = '',
    edition = '',
  ) => `<div class="atlas-title"><div><h1>${heading}</h1>
    <p class="sub">${esc(subtitle)}${edition}</p></div><div class="actions">${buttons}</div></div>`
  const formulaLink = (view, i, text) =>
    `<a href="${formulasURL(view.id)}" data-atlas-course="${i}" class="btn">${ico('sigma')}${esc(text)}</a>`
  const courseLink = (view, i, j) => coursesURL(view.id, i, j ?? '')
  const stat = (c) => `${c.chapters.length} 章　·　${c.formulas.length} 条公式`
  const summary = (s, cls = '') => (s ? `<div class="atlas-prose ${cls}">${rich(s)}</div>` : '')
  const empty = (isFormula = false) => `<article class="card atlas-empty">
    ${icon(isFormula ? 'sigma' : 'book')}
    <h2>${isFormula ? '还没有个人公式' : '准备你的第一门课'}</h2>
    <p>${isFormula ? '先在课程定制中选择资料，说明要整理哪些公式、符号和适用条件。' : '选择自己的讲义、教材或笔记，再写下学习目标。整理好的课程和章节会出现在这里。'}</p>
    ${link('#custom/courses', '去定制课程', 'primary', 'book')}
  </article>`
  function stale(label, id = '', formula = false) {
    return wrapper(
      'stale',
      `<div class="card atlas-empty">${icon('book')}<h2>找不到这${label}</h2>
      <p>课程结构可能已经调整，请重新选择目录。</p>${formula ? link('#formulas', '回到公式手册', 'primary') : link(coursesURL(id), '回到我的课程', 'primary')}</div>`,
    )
  }
  function search(label, placeholder) {
    return `<label class="atlas-search">${ico('search')}<input id="atlas-search" aria-label="${label}" type="search" maxlength="160" autocomplete="off" placeholder="${placeholder}"></label>`
  }
  const noMatch = () => `<div class="card atlas-empty"><h2>没有找到匹配项</h2>
    <p>试试更短的关键词，或切回全部内容。</p><button type="button" class="btn" data-atlas-clear>清除筛选</button></div>`
  function cards(view, query = '') {
    const q = norm(query)
    const html = view.items
      .map((c, i) => {
        const chapters = c.chapters
          .map((v, j) => ({ ...v, j }))
          .filter((v) => matches(q, v.title, v.goal, v.summary, ...v.topics))
        if (!chapters.length && !matches(q, c.name, c.aim, c.description)) return ''
        const shown = chapters.length ? chapters : c.chapters.map((v, j) => ({ ...v, j }))
        return `<article class="card atlas-course">
        <div class="atlas-strip"><span>${ico('book')}课程 ${pad(i)}</span><span>${stat(c)}</span></div>
        <h2><a href="${courseLink(view, i)}">${esc(c.name)}</a></h2>
        ${summary(c.aim || c.description, 'atlas-clamped')}
        ${
          shown.length
            ? `<div class="atlas-teasers">${shown
                .slice(0, 3)
                .map(
                  (v) => `<a href="${courseLink(view, i, v.j)}"><span>${pad(v.j)}</span>${esc(v.title)}</a>`,
                )
                .join('')}</div>`
            : ''
        }
        <div class="actions">${link(courseLink(view, i), '查看课程', 'primary')}
          ${c.formulas.length ? formulaLink(view, i, '本课公式') : ''}
        </div>
      </article>`
      })
      .join('')
    return html ? `<div class="atlas-grid">${html}</div>` : noMatch()
  }
  function referenceList(view, refs) {
    if (!refs.length) return '<p class="atlas-missing">这是学习建议，尚未在本轮材料中定位到原文。</p>'
    const names = new Map(view.sources.map((s) => [s.id, s.label]))
    return `<div class="atlas-sources" aria-label="资料来源">${refs
      .map(
        (ref) => `<button type="button" class="atlas-ref"
      data-atlas-ref="${esc(ref)}" title="${esc(names.get(ref) || ref)}"><b>${esc(ref)}</b><span>${esc(names.get(ref) || '查看原文')}</span></button>`,
      )
      .join('')}</div>`
  }
  function formulaCard(view, c, i, f, k, inChapter = false) {
    const j = f.chapter ? c.chapters.findIndex((ch) => ch.title === f.chapter) : -1
    const href = courseLink(view, i, j < 0 ? null : j)
    const latex = f.latex.length <= 900 ? rich('$$' + f.latex + '$$') : `<code>${esc(f.latex)}</code>`
    return `<article class="card atlas-formula" data-atlas-formula="${i}:${k}">
      ${inChapter ? '' : `<a class="atlas-link" href="${href}">${esc(c.name)}${f.chapter ? ' · ' + esc(f.chapter) : ''}</a>`}
      ${f.name ? `<h3>${esc(f.name)}</h3>` : ''}
      <div class="atlas-math" tabindex="0" aria-label="公式">${latex}</div>
      ${f.meaning ? `<div class="atlas-note"><b>含义</b>${summary(f.meaning)}</div>` : ''}
      ${f.conditions ? `<div class="atlas-note"><b>适用条件</b>${summary(f.conditions)}</div>` : ''}
      ${referenceList(view, f.refs)}
      <div class="actions"><button type="button" class="btn" data-atlas-derive="${i}:${k}">研习推导</button>
        ${inChapter ? '' : link(href, j < 0 ? '查看课程' : '查看章节', 'plain')}
      </div>
    </article>`
  }
  const more = () => '<button type="button" class="btn atlas-more" data-atlas-more>显示更多公式</button>'
  function formulaResults(view, filter = '', query = '', limit = 18) {
    const q = norm(query)
    const found = []
    view.items.forEach((c, i) => {
      if (filter !== '' && String(i) !== filter) return
      c.formulas.forEach((f, k) => {
        if (matches(q, c.name, f.chapter, f.name, f.latex, f.meaning, f.conditions)) found.push([c, i, f, k])
      })
    })
    if (!found.length) return noMatch()
    const rows = found
      .slice(0, limit)
      .map((v) => formulaCard(view, ...v))
      .join('')
    return `<p class="sub atlas-count" role="status">共 ${found.length} 条公式</p>
      <div class="atlas-grid">${rows}</div>${found.length > limit ? more() : ''}`
  }
  let pendingCourse = null
  function formulas(id) {
    const view = catalog(id),
      pending = pendingCourse
    pendingCourse = null
    if (!view) return stale('份课程目录', '', true)
    const { items } = view
    const filter = pending && pending.id === view.id && items[pending.i] ? pending.i : ''
    const any = items.some((c) => c.formulas.length)
    const top = title(
      '公式手册',
      any ? '按课程、公式名称、符号或适用条件查找。' : '整理个人课程中的公式和原文依据。',
      picker(view) + customize(),
      equivalentEdition(view, true),
    )
    if (!any)
      return wrapper(
        'formulas',
        top +
          (view.id
            ? `<article class="card atlas-empty">${icon('sigma')}
      <h2>这份目录没有收录公式</h2>${link(courseLink(view), '查看这份目录的课程', 'primary', 'book')}</article>`
            : empty(true)),
        view.id,
      )
    return wrapper(
      'formulas',
      top +
        `<div class="atlas-filter">
      <select id="atlas-course" aria-label="按课程筛选"><option value="">全部课程</option>
        ${items.map((c, i) => `<option value="${i}" ${String(i) === filter ? 'selected' : ''}>${esc(c.name)}（${c.formulas.length}）</option>`).join('')}
      </select>
      ${search('查找个人公式', '搜索公式、符号、章节或条件')}
    </div><div id="atlas-results">${formulaResults(view, filter)}</div>`,
      view.id,
    )
  }
  function contents(view, c, i, j) {
    return `<nav class="card atlas-contents" aria-label="章节目录">
      <h3>章节目录</h3>
      ${[{ title: '课程概览' }, ...c.chapters]
        .map((v, index) => {
          const n = index - 1
          return `<a href="${courseLink(view, i, n < 0 ? null : n)}" ${j === n ? 'aria-current="page"' : ''}>
          <span>${n < 0 ? ico('book') : pad(n)}</span>${esc(v.title)}</a>`
        })
        .join('')}
    </nav>`
  }
  function overview(view, c, i) {
    return `<article class="card atlas-reading">
      <div class="atlas-strip"><span>${ico('book')}课程概览</span><span>${stat(c)}</span></div>
      <h1>${esc(c.name)}</h1>
      ${summary(c.description)}
      ${c.aim ? `<section class="atlas-goal"><h3>课程目标</h3>${summary(c.aim)}</section>` : ''}
      <div class="actions">${c.chapters.length ? link(courseLink(view, i, 0), '开始第一章', 'primary', 'book') : `<button class="btn primary" data-direct="${i}">${ico('book')}按课程目标研习</button> ${customize()}`}${c.formulas.length ? formulaLink(view, i, '查看本课公式') : ''}</div>
    </article>
    ${
      c.chapters.length
        ? `<section class="card atlas-list"><h2>章节安排</h2>${c.chapters
            .map(
              (chapter, j) => `<a class="atlas-line" href="${courseLink(view, i, j)}">
      <span>${pad(j)}</span><div><h3>${esc(chapter.title)}</h3>${summary(chapter.goal || chapter.summary, 'atlas-clamped')}</div><b aria-hidden="true">→</b></a>`,
            )
            .join('')}</section>`
        : '<p class="sub">你可以直接按目标学习。上传本课讲义或目录后，系统会从原文识别章节。</p>'
    }`
  }
  function chapter(view, c, i, j) {
    const ch = c.chapters[j]
    const formulas = c.formulas.map((f, k) => [f, k]).filter(([f]) => f.chapter === ch.title)
    return `<article class="card atlas-reading" data-atlas-location="${i}:${j}">
      <div class="atlas-strip"><span>第 ${pad(j)} 章</span><span>${ch.topics.length} 个知识点</span></div>
      <h1>${esc(ch.title)}</h1>${summary(ch.summary)}
      ${ch.goal ? `<section class="atlas-goal"><h3>学习目标</h3>${summary(ch.goal)}</section>` : ''}
      ${ch.topics.length ? `<h3>选择你想细学的知识点</h3><div class="atlas-topics">${ch.topics.map((t, n) => `<button type="button" class="btn" data-atlas-topic="${n}" aria-pressed="false">${esc(t)}</button>`).join('')}</div>` : ''}
      ${referenceList(view, ch.refs)}
      <form id="atlas-ask">
        <label>本章想解决什么问题？<textarea name="question" rows="2" maxlength="1600" placeholder="选填，留空时按本章目标研习"></textarea></label>
        <div class="actions"><button type="submit" class="btn primary" value="study">${ico('book')}进入研习</button>
          <button type="submit" class="btn" value="experiment">${ico('flask')}交互实验</button></div>
      </form>
    </article>
    ${
      formulas.length
        ? `<section class="atlas-chapter-formulas"><h2>本章公式</h2>${formulas
            .slice(0, 8)
            .map(([f, k]) => formulaCard(view, c, i, f, k, true))
            .join('')}
      ${formulas.length > 8 ? formulaLink(view, i, '浏览全部公式') : ''}</section>`
        : ''
    }
    <div class="atlas-turn">${link(courseLink(view, i, j > 0 ? j - 1 : null), j > 0 ? '← 上一章' : '← 课程概览')}
      ${j + 1 < c.chapters.length ? link(courseLink(view, i, j + 1), '下一章 →') : link(courseLink(view), '返回我的课程')}</div>`
  }
  function courses(name, chapterName, id) {
    pendingCourse = null
    const view = catalog(id)
    if (!view) return stale('份课程目录')
    const { items } = view
    if (name == null || name === '') {
      const total = items.reduce((sum, c) => sum + c.chapters.length, 0)
      const header = title(
        '我的课程',
        items.length ? `我的 ${items.length} 门课程 · ${total} 个章节` : '用自己的资料建立课程，按章节研习。',
        picker(view) + (items.length ? customize() : ''),
        equivalentEdition(view),
      )
      return wrapper(
        'courses',
        header +
          (items.length
            ? `<div class="atlas-filter">${search('查找我的课程', '搜索课程、章节、知识点')}</div><div id="atlas-results">${cards(view)}</div>`
            : empty()),
        view.id,
      )
    }
    const i = number(name, items, 'name'),
      c = items[i]
    if (!c) return stale('门课程', view.id)
    const hasChapter = chapterName != null && chapterName !== ''
    const j = hasChapter ? number(chapterName, c.chapters, 'title') : -1
    if (hasChapter && !c.chapters[j]) return stale('一章', view.id)
    return wrapper(
      'course',
      `<div class="atlas-path"><nav aria-label="当前位置">
      <a href="${courseLink(view)}">我的课程</a><span aria-hidden="true"> / </span><a href="${courseLink(view, i)}">${esc(c.name)}</a>
      ${j >= 0 ? `<span aria-hidden="true"> / </span>第 ${j + 1} 章` : ''}${equivalentEdition(view)}</nav><div class="actions">${picker(view)}${customize()}</div></div>
      <div class="atlas-split">${contents(view, c, i, j)}<div class="atlas-main">${hasChapter ? chapter(view, c, i, j) : overview(view, c, i)}</div></div>`,
      view.id,
    )
  }
  function mount() {
    const root = document.getElementById('atlas')
    if (!root || root.dataset.view === 'stale') return
    const view = catalog(root.dataset.catalog)
    if (!view) return
    const { items, record } = view
    const select = $('#atlas-catalog', root)
    if (select)
      select.onchange = () => {
        location.hash =
          root.dataset.view === 'formulas' ? formulasURL(select.value) : coursesURL(select.value)
      }
    const input = $('#atlas-search', root),
      filter = $('#atlas-course', root),
      results = $('#atlas-results', root)
    let limit = 18,
      selected = -1,
      busy = false
    const refresh = () => {
      if (results)
        results.innerHTML = filter
          ? formulaResults(view, filter.value, input.value, limit)
          : cards(view, input.value)
    }
    if (input)
      input.oninput = () => {
        limit = 18
        refresh()
      }
    if (filter)
      filter.onchange = () => {
        limit = 18
        refresh()
      }
    async function learn(trigger, payload) {
      if (busy) return
      busy = true
      if (trigger) trigger.disabled = true
      try {
        await Planner.learn(record === plan() ? payload : { ...payload, catalog: record })
      } catch (error) {
        toast(error?.message || '无法进入研习，请重新打开课程。')
      } finally {
        busy = false
        if (trigger) trigger.disabled = false
      }
    }
    const ask = $('#atlas-ask', root)
    if (ask)
      ask.onsubmit = (e) => {
        e.preventDefault()
        const [i, j] = $('[data-atlas-location]', root).dataset.atlasLocation.split(':').map(Number)
        const course = items[i],
          ch = course.chapters[j]
        const topic = ch.topics[selected],
          typed = ask.elements.question.value.trim()
        const question = topic ? (typed ? topic + '\n' + typed : topic) : typed || ch.goal || ch.title
        learn(e.submitter, {
          course: course.name,
          chapter: ch.title,
          question,
          refs: [...ch.refs],
          mode: e.submitter?.value === 'experiment' ? 'experiment' : 'study',
        })
      }
    root.onclick = (e) => {
      const action = e.target.closest('button,a')
      if (!action || !root.contains(action)) return
      const d = action.dataset
      if (d.direct != null) {
        const course = items[+d.direct]
        if (course)
          learn(action, {
            course: course.name,
            chapter: '',
            question: course.aim || course.name,
            refs: [],
            mode: 'study',
          })
      }
      if (d.atlasCourse != null && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey)
        pendingCourse = { id: view.id, i: d.atlasCourse }
      if (d.atlasRef) Sources.reference({ sources: view.sources }, d.atlasRef)
      if (d.atlasClear != null) {
        input.value = ''
        if (filter) filter.value = ''
        limit = 18
        refresh()
        input.focus()
      }
      if (d.atlasMore != null) {
        limit += 18
        refresh()
      }
      if (d.atlasTopic != null) {
        const n = Number(d.atlasTopic)
        selected = n === selected ? -1 : n
        root
          .querySelectorAll('[data-atlas-topic]')
          .forEach((el) => el.setAttribute('aria-pressed', String(+el.dataset.atlasTopic === selected)))
      }
      if (d.atlasDerive) {
        const [i, k] = d.atlasDerive.split(':').map(Number),
          course = items[i],
          f = course.formulas[k]
        learn(action, {
          course: course.name,
          chapter: f.chapter,
          question: `请说明${f.name || '这个公式'}的成立条件并逐步推导 $${f.latex}$。`,
          refs: [...f.refs],
          mode: 'study',
        })
      }
    }
  }
  globalThis.AtlasView = Object.freeze({ courses, formulas, mount })
})()
