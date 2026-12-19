const Library = (() => {
  let stopSearch
  const spaces = () => [
    data.planner.profile.calendar,
    data.planner.profile.materials,
    data.composer,
    data.labComposer,
    ...data.spaces,
  ]
  const list = (q = '') => {
    const term = q.trim().toLowerCase()
    const docs = data.docs.filter((d) =>
      [d.title, d.file, d.tags, d.text, d.kind].join(' ').toLowerCase().includes(term),
    )
    return (
      docs
        .map((d) => {
          const tag = (d.meta?.kind || d.file?.split('.').at(-1) || '笔记').toUpperCase().slice(0, 7)
          const usage = [
            data.planner.profile.calendar.selection.some((x) => x.id === d.id) ? '课表' : '',
            data.planner.profile.materials.selection.some((x) => x.id === d.id) ? '课程资料' : '',
          ].filter(Boolean)
          return `<article class="card library-card" data-doc="${esc(d.id)}">
       <div class="doc-head"><button class="doc-link" data-document="open" type="button">
       <span class="doc-stamp">${esc(tag)}</span><span><b>${esc(d.title)}</b><small>${d.meta?.count ? Number(d.meta.count) + ' 页或片段 · ' : ''}${d.meta?.kind === 'image' ? '查看照片' : '预览原文'}${usage.length ? '　·　' + usage.join('、') : ''}</small></span></button>
       <button class="btn plain" data-document="options" aria-label="管理 ${esc(d.title)}">•••</button></div>
        <div class="actions">${d.meta?.kind === 'calendar' ? '<button class="btn" data-document="schedule">用于课表</button>' : '<button class="btn" data-document="course">用于课程</button><button class="btn plain" data-document="schedule">用于课表</button><button class="btn plain" data-document="study">研习</button><button class="btn plain" data-document="experiment">做实验</button>'} </div>
     </article>`
        })
        .join('') ||
      `<div class="card library-empty">${ico('folder')}<h2>${term ? '文件名、格式和笔记没有匹配项' : '还没有个人资料'}</h2><p class="sub">${term ? '按回车或点“搜索资料正文”，继续查找讲义、表格和代码。' : '从课表、教材、课堂笔记或实验数据开始。以后可以直接选用。'}</p></div>`
    )
  }
  const view = () =>
    title(
      '个人知识库',
      '上传后只保存在本机，选入计划或研习后才会进入发送预览。',
      button('存储与备份', 'settings'),
    ) +
    `<section class="library-drop card" id="archive-drop">
   <div><h2>上传或拖入资料</h2><p class="sub">ICS 日历、PDF、DOCX、PPTX、XLSX、照片、文本和代码，每份不超过 25 MB。</p></div>
   <div class="actions"><input type="file" id="doc-file" hidden multiple><button type="button" class="btn primary" id="library-upload">${ico('plus')}上传资料</button>
   <input type="file" accept="image/*,.heic,.heif" multiple id="doc-album" hidden><button class="btn" type="button" id="library-album">${navigator.maxTouchPoints ? '从相册选' : '选择图片'}</button>
   ${navigator.maxTouchPoints ? '<input type="file" accept="image/*" id="doc-photo" capture="environment" hidden><button class="btn" type="button" id="library-photo">拍照</button>' : ''}
   <button class="btn plain" id="library-paste">粘贴文字</button></div>
   <p role="status" class="sub" id="library-status"></p></section>
   <div class="row library-filter"><h2 id="doc-count">全部资料 · ${data.docs.length}</h2>
     <form id="knowledge-search" role="search" aria-label="搜索本机知识库">
       <input type="search" id="library-find" placeholder="文件名、格式、笔记或原文" aria-label="在知识库中搜索"
         maxlength="160" autocomplete="off" spellcheck="false" aria-describedby="knowledge-help">
       <button type="submit" id="knowledge-run" class="btn">${ico('search')}搜索资料正文</button>
     </form>
   </div>
   <p class="sub" id="knowledge-help"></p>
   <section id="knowledge-panel" aria-label="资料正文搜索结果" hidden>
     <div class="knowledge-bar"><div><p id="knowledge-status" role="status"></p>
       <progress id="knowledge-progress" aria-label="本机搜索进度" hidden></progress></div>
       <button type="button" class="btn" id="knowledge-stop">取消搜索</button>
     </div>
     <p id="knowledge-notes" class="sub"></p>
     <div id="knowledge-hits"></div>
     <button type="button" id="knowledge-more" class="btn" hidden>显示更多</button>
   </section>
   <div id="doc-list" class="grid tiles">${list()}</div>`
  function hitCard(hit, index) {
    const page = hit.kind === 'pdf' ? '第 ' + hit.page + ' 页' : '片段 ' + hit.page
    const detail = hit.label && !hit.label.endsWith(page) ? ' · ' + hit.label : ''
    return `<article class="card knowledge-hit" data-hit="${index}">
     <div class="knowledge-location"><h3>${esc(hit.title)}</h3><span>${esc(page + detail)}</span></div>
     <p class="knowledge-quote">${hit.left ? '…' : ''}${esc(hit.before)}<mark>${esc(hit.match)}</mark>${esc(hit.after)}${hit.right ? '…' : ''}</p>
     <div class="actions"><button type="button" class="btn plain" data-hit-action="open">查看原文</button>
       <button type="button" class="btn primary" data-hit-action="study">带入研习</button>
       <button type="button" class="btn" data-hit-action="experiment">带入实验</button></div>
   </article>`
  }
  function bindSearch(query, cards) {
    const form = $('#knowledge-search'),
      submit = $('#knowledge-run'),
      help = $('#knowledge-help'),
      count = $('#doc-count')
    const panel = $('#knowledge-panel'),
      progress = $('#knowledge-progress'),
      status = $('#knowledge-status')
    const stop = $('#knowledge-stop'),
      notes = $('#knowledge-notes'),
      hits = $('#knowledge-hits'),
      more = $('#knowledge-more')
    const tip = '输入时筛选文件名、格式和笔记。按回车在本机查找全部资料的连续原文，字母不区分大小写。'
    let current = null
    const active = (run) => current === run && panel.isConnected && run.path === location.hash
    const cancel = () => {
      current?.controller.abort()
      current = null
    }
    stopSearch = cancel
    function reset() {
      cancel()
      panel.hidden = true
      cards.hidden = false
      submit.disabled = !data.docs.length
      hits.replaceChildren()
      count.textContent = '全部资料 · ' + data.docs.length
      help.textContent = data.docs.length ? tip : ''
    }
    function refresh() {
      reset()
      cards.innerHTML = list(query.value)
    }
    function showMore() {
      const run = current
      if (!run?.results) return
      const visible = run.results.hits.slice(run.shown, run.shown + 12)
      hits.insertAdjacentHTML('beforeend', visible.map((h, i) => hitCard(h, i + run.shown)).join(''))
      run.shown += visible.length
      more.hidden = run.shown >= run.results.hits.length
      more.textContent = '显示更多 · 还剩 ' + (run.results.hits.length - run.shown) + ' 条'
    }
    function finish(run, results) {
      run.results = results
      run.shown = 0
      const { matchingDocs, matchingPages, checked, images, calendar, blank, failed, unreadable } = results
      count.textContent = '正文匹配 · ' + matchingDocs + ' 份'
      status.textContent = matchingPages
        ? '在 ' + matchingDocs + ' 份资料的 ' + matchingPages + ' 个页面或片段中找到原文。'
        : checked
          ? '没有找到连续匹配的原文。试试更短的词，或核对空格和符号。'
          : '没有可检索的正文。请上传包含文字的资料。'
      const summary = ['已查 ' + checked + ' 个文字页或片段']
      if (calendar) summary.push('跳过 ' + calendar + ' 份日历')
      if (images + blank) summary.push('跳过 ' + (images + blank) + ' 份图片或无文字资料')
      if (failed)
        summary.push(
          failed + ' 份读取失败（' + unreadable.join('、') + (failed > unreadable.length ? '等' : '') + '）',
        )
      if (matchingPages > results.hits.length)
        summary.push('仅列 ' + results.hits.length + ' 条，优先列出各份资料的首处。可添加关键词缩小范围')
      notes.textContent = summary.join(' · ')
      help.textContent = matchingPages
        ? '每页展示第一处匹配。带入研习或实验只选这一页或片段，发送前仍可检查。'
        : tip
      showMore()
      if (innerWidth <= 740 && form.getBoundingClientRect().top > innerHeight * 0.35)
        form.parentElement.scrollIntoView({ block: 'start' })
    }
    form.onsubmit = async (e) => {
      e.preventDefault()
      const term = query.value.trim()
      if (!term) {
        query.focus()
        help.textContent = '请输入想找的原文，公式和代码也可以。'
        return
      }
      if (current?.pending && current.term === term) return
      cancel()
      const run = (current = { term, path: location.hash, pending: true, controller: new AbortController() })
      cards.hidden = true
      panel.hidden = false
      progress.hidden = false
      progress.removeAttribute('value')
      more.hidden = true
      hits.replaceChildren()
      notes.textContent = ''
      count.textContent = '检索正文'
      help.textContent = '只在本机逐份读取，跳过日历、照片和纯扫描件。'
      status.textContent = '准备检索 ' + data.docs.length + ' 份资料…'
      submit.disabled = true
      stop.textContent = '取消搜索'
      try {
        const results = await KnowledgeSearch.scan(data.docs, term, {
          read: (id) => Sources.read(id),
          active: () => active(run),
          signal: run.controller.signal,
          progress: ({ done, total, title, page, pages }) => {
            if (!active(run)) return
            if (page) {
              progress.max = total
              progress.value = done - 1 + page / pages
            } else progress.removeAttribute('value')
            const detail = pages ? ' · ' + (page ? '已查 ' + page + ' / ' : '共 ') + pages + ' 页或片段' : ''
            status.textContent = '正在读取 ' + done + ' / ' + total + ' · ' + title + detail
          },
        })
        if (active(run) && !results.cancelled) finish(run, results)
      } catch (err) {
        if (active(run)) status.textContent = err.message || '搜索中断，请重新查找。'
      } finally {
        run.pending = false
        if (active(run)) {
          submit.disabled = false
          stop.textContent = '返回全部资料'
          progress.hidden = true
        }
      }
    }
    stop.onclick = () => {
      const pending = current?.pending
      if (!pending) query.value = ''
      refresh()
      if (pending) help.textContent = '已取消正文搜索。可以修改关键词后重新查找。'
      query.focus()
      query.select()
    }
    query.onkeydown = (e) => {
      if (e.key === 'Escape' && current && !e.isComposing) {
        e.preventDefault()
        stop.click()
      }
    }
    more.onclick = showMore
    hits.onclick = async (e) => {
      const action = e.target.closest('[data-hit-action]'),
        run = current
      if (!action || !run?.results || run.busy || !active(run)) return
      const hit = run.results.hits[+action.closest('[data-hit]').dataset.hit]
      if (!hit || !data.docs.some((d) => d.id === hit.sourceId)) {
        refresh()
        return toast('资料已变更，请重新查找。')
      }
      const mode = action.dataset.hitAction
      run.busy = true
      action.disabled = true
      try {
        if (mode === 'open') {
          // The temporary read-only picker can never modify a study draft.
          const s = { id: hit.sourceId, range: String(hit.page), pictures: '' }
          await Sources.preview(
            s,
            {
              get selection() {
                return active(run) ? [s] : []
              },
            },
            true,
          )
          if (!active(run)) return
          const picker = $('#page-select'),
            find = $('#source-find')
          if (!picker || !find) return
          picker.value = String(hit.page)
          if (!picker.value) return
          picker.dispatchEvent(new Event('change'))
          find.value = run.term
          find.dispatchEvent(new Event('input'))
        } else if (mode === 'study' || mode === 'experiment') {
          await Planner.learn({
            mode,
            question: '',
            refs: ['S1'],
            catalog: {
              sources: [{ id: 'S1', sourceId: hit.sourceId, page: hit.page }],
              courses: [],
            },
          })
        }
      } catch (err) {
        if (active(run)) toast(err.message)
      } finally {
        action.disabled = false
        run.busy = false
      }
    }
    query.oninput = refresh
    reset()
    return refresh
  }
  function options(d) {
    modal(
      '管理资料',
      `<p class="note">${esc(d.title)}</p><div class="actions"><button class="btn" id="doc-rename">重命名</button>${d.file ? button('下载原件', 'file/' + d.id) : ''}<button class="btn danger" id="doc-remove">移除资料</button></div>`,
    )
    $('#doc-rename').onclick = () =>
      modal(
        '修改显示名称',
        `<label>资料名称<input name="name" value="${esc(d.title)}" required maxlength="180"></label>`,
        (o) => {
          const n = o.get('name').trim()
          if (!n) throw Error('名称不能为空。')
          d.title = n
          Sources.forget(d.id)
        },
      )
    $('#doc-remove').onclick = () =>
      modal(
        '移除本机资料',
        `<p>将从知识库和待发送的附件中移除「${esc(d.title)}」。已有计划和研习会保留当时发送的文字。移除后原图和附件将不可用。</p><label>输入“移除”后保存<input name="verify" autocomplete="off" required></label>`,
        async (o) => {
          if (o.get('verify') !== '移除') throw Error('未移除。请核对确认文字。')
          if (Planner.busy() || Studio.busy()) throw Error('请先完成当前生成。')
          for (const s of [
            ...spaces(),
            ...(data.planner.drafts || []).flatMap((d) => [d.profile.calendar, d.profile.materials]),
          ]) {
            for (const entry of [s, ...(s.drafts || [])])
              entry.selection = entry.selection.filter((v) => v.id !== d.id)
          }
          Sources.forget(d.id)
          await fileOp('delete', d.id)
          data.docs = data.docs.filter((x) => x.id !== d.id)
        },
      )
  }
  function mount() {
    stopSearch?.()
    stopSearch = null
    const zone = $('#archive-drop')
    if (!zone) return
    const status = $('#library-status'),
      query = $('#library-find'),
      cards = $('#doc-list')
    const refresh = bindSearch(query, cards)
    const receive = async (files) => {
      if (!files.length || zone.dataset.busy) return
      zone.dataset.busy = 'true'
      const issues = []
      try {
        for (const file of files)
          issues.push(...(await Sources.attach([file], { selection: [] }, (s) => (status.textContent = s))))
        status.textContent = issues.join('\n') || '已存入本机知识库。'
        status.classList.toggle('danger', !!issues.length)
        if (zone.isConnected) refresh()
      } finally {
        zone.dataset.busy = ''
      }
    }
    for (const [name, picker] of [
      ['upload', 'file'],
      ['album', 'album'],
      ['photo', 'photo'],
    ]) {
      const f = $('#doc-' + picker)
      if (!f) continue
      $('#library-' + name).onclick = () => f.click()
      f.onchange = () => {
        receive([...f.files])
        f.value = ''
      }
    }
    $('#library-paste').onclick = () => Sources.paste({ selection: [] })
    zone.ondragover = (e) => {
      e.preventDefault()
      zone.classList.add('is-dragging')
    }
    zone.ondragleave = (e) => {
      if (!zone.contains(e.relatedTarget)) zone.classList.remove('is-dragging')
    }
    zone.ondrop = (e) => {
      e.preventDefault()
      zone.classList.remove('is-dragging')
      receive([...e.dataTransfer.files])
    }
    cards.onclick = async (e) => {
      const b = e.target.closest('[data-document]')
      if (!b) return
      const d = data.docs.find((x) => x.id === b.closest('[data-doc]').dataset.doc)
      if (!d) return
      const action = b.dataset.document
      try {
        if (action === 'options') return options(d)
        if (action === 'open') {
          const temp = { selection: [] }
          Sources.add(temp, d)
          return await Sources.preview(temp.selection[0], temp, true)
        }
        const p = data.planner.profile
        const [s, route] =
          action === 'schedule'
            ? [p.calendar, 'custom/time']
            : action === 'course'
              ? [p.materials, 'custom/courses']
              : action === 'experiment'
                ? [data.labComposer, 'sim']
                : [data.composer, 'study']
        if (Studio.busy(s)) throw Error('生成期间不能修改本轮资料。')
        Sources.add(s, d)
        await save()
        navigate(route)
        toast('已选入「' + d.title + '」，可以继续补充说明。')
      } catch (err) {
        toast(err.message)
      }
    }
  }
  return { view, mount }
})()
