const Sources = (() => {
  const cache = new Map(),
    pending = new Map()
  let cachedChars = 0
  const cachedLimit = 6000000
  const calendarSpace = (space) =>
    typeof data !== 'undefined' && !!space && space === data.planner?.profile?.calendar
  const isCalendar = (d) => d?.meta?.kind === 'calendar' || /\.ics$/i.test(d?.file || '')
  const byId = (id) => data.docs.find((d) => d.id === id)
  const cleanName = (s) => s.replace(/[\x00-\x1f]/g, '').slice(0, 180)
  const clip = (s, n) => (s.length > n ? s.slice(0, n) + '…' : s)
  function evict(id) {
    const hit = cache.get(id)
    if (hit) {
      cachedChars -= hit.chars
      cache.delete(id)
    }
  }
  function forget(id) {
    pending.delete(id)
    evict(id)
  }
  function keep(id, v) {
    evict(id)
    const chars = v.pages.reduce((a, p) => a + p.text.length, 0)
    while (cache.size && (cache.size >= 10 || cachedChars + chars > cachedLimit))
      evict(cache.keys().next().value)
    if (chars <= cachedLimit) {
      cache.set(id, { source: v, chars })
      cachedChars += chars
    }
    return v
  }
  function range(str, total) {
    if (!str.trim()) return null
    const selected = new Set()
    for (const token of str
      .normalize('NFKC')
      .replace(/[，、]/g, ',')
      .split(',')) {
      const m = /^\s*(\d+)\s*(?:[-–—至]\s*(\d+))?\s*$/.exec(token)
      if (!m || +m[1] < 1 || +(m[2] || m[1]) > total || +(m[2] || m[1]) < +m[1])
        throw Error('页码范围无效。可填 1,3-5，当前共 ' + total + ' 页或片段。')
      for (let i = +m[1]; i <= +(m[2] || m[1]); i++) selected.add(i)
    }
    return selected
  }
  async function read(id) {
    const d = byId(id)
    if (!d) {
      forget(id)
      throw Error('资料已不在知识库，请移除后重新选择。')
    }
    const hit = cache.get(id)
    if (hit) {
      cache.delete(id)
      cache.set(id, hit)
      return hit.source
    }
    if (pending.has(id)) return pending.get(id)
    const job = load(id, d)
      .then((result) => {
        if (pending.get(id) !== job || !byId(id)) throw Error('资料已变更，请重新打开。')
        return keep(id, result)
      })
      .finally(() => {
        if (pending.get(id) === job) pending.delete(id)
      })
    pending.set(id, job)
    return job
  }
  async function load(id, d) {
    if (!d.file) {
      if (!d.text?.trim()) throw Error('资料中没有可读取的文字。')
      const isTable = /\.(?:csv|tsv)$/i.test(d.title)
      const result = await Materials.read(
        new File([d.text], d.title + (isTable ? '' : '.txt'), { type: 'text/plain' }),
      )
      return { ...result, id, name: d.title }
    }
    const file = await fileOp('get', id)
    if (!file) throw Error('找不到原附件，请重新导入。')
    const result = await Materials.read(new File([file], d.file, { type: file.type }))
    return { ...result, id }
  }
  async function attach(files, space, report) {
    const problems = []
    for (const f of files) {
      try {
        if (space.selection.length >= 10) throw Error('单次最多选择十份资料。')
        report('本机解析中 · ' + f.name)
        if (
          (/\.ics$/i.test(f.name) || /^text\/calendar\b/i.test(f.type)) &&
          !calendarSpace(space) &&
          typeof data !== 'undefined' &&
          (space === data.composer ||
            space === data.labComposer ||
            space === data.planner?.profile?.materials ||
            data.spaces?.includes(space))
        )
          throw Error('请在私人定制的时间安排中选入日历。')
        const src = await Materials.read(f, (i, n, label) =>
          report('本机解析中 · ' + label + '　' + i + '/' + n),
        )
        const id = uid()
        await fileOp('put', id, f)
        const entry = {
          id,
          title: cleanName(f.name),
          file: cleanName(f.name),
          text: '',
          course: '',
          kind: '研习资料',
          tags: src.kind.toUpperCase(),
          meta: {
            count: src.pages.length,
            kind: src.kind,
            scan: src.kind === 'pdf' && src.pages.every((p) => p.image && !p.text.trim()),
            chars: src.pages.reduce((a, p) => a + p.text.length, 0),
            warnings: src.warnings,
          },
        }
        data.docs.unshift(entry)
        keep(id, { id, ...src })
        add(space, entry)
        await save()
      } catch (err) {
        problems.push(f.name + ' · ' + err.message)
      }
    }
    return problems
  }
  function add(space, doc) {
    if (space.selection.some((v) => v.id === doc.id)) return
    if (space.selection.length >= 10) throw Error('单次最多选择十份资料。')
    const count = doc.meta?.count,
      autoScan = doc.meta?.scan === true && count > 0 && count <= 8
    space.selection.push({
      id: doc.id,
      ...(calendarSpace(space) && !isCalendar(doc) && typeof localDay === 'function'
        ? { pickedOn: localDay() }
        : {}),
      range: '',
      pictures: doc.meta?.kind === 'image' || (autoScan && count === 1) ? '1' : autoScan ? '1-' + count : '',
    })
  }
  function itemList(space) {
    return space.selection
      .map(({ id, range, pictures }) => {
        const d = byId(id),
          count = d?.meta?.count
        return `<div class="src-chip" data-source="${esc(id)}">
   <button type="button" class="src-pick" data-sources="preview">
    <span class="doc-stamp">${esc((d?.meta?.kind || d?.file?.split('.').at(-1) || '笔记').toUpperCase().slice(0, 5))}</span>
    <span><b>${esc(clip(d?.title || '原资料不可用', 40))}</b>
    <small>${count ? count + ' 页 / 段 · ' : ''}${range ? '选取 ' + esc(range) : '查看原文'}${pictures ? ' · 附图 ' + esc(pictures) : d?.meta?.scan ? ' · 请选择图片页' : ''}</small></span></button>
    <button class="btn plain" type="button" data-sources="remove" title="本次不使用这份资料，知识库仍保留" aria-label="移除 ${esc(d?.title)}">×</button></div>`
      })
      .join('')
  }
  const tools = () =>
    `<button type="button" class="btn" data-sources="choose">${ico('folder')}从知识库选</button><button type="button" class="btn plain" data-sources="paste">粘贴资料</button>`
  function panel(space) {
    const touch = typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0
    return `<div class="source-panel">
   <div class="source-items">${itemList(space)}</div>
   <input type="file" id="incoming" multiple hidden accept="${calendarSpace(space) ? '.ics,' : ''}.pdf,.docx,.pptx,.xlsx,.txt,.md,.tex,.csv,.tsv,.json,.png,.jpg,.jpeg,.webp,.heic,.heif,.m,.cpp,.py,.js,.c,.h,.log,.html,.rst,.jsonl,.md,.yml,.ipynb,.java,.v,.r,.jl,.vhdl,.rs,.ts,.yaml,.ini,.xml,.sh,.sql,image/*,text/*">
   ${touch ? '<input type="file" id="incoming-album" multiple hidden accept="image/*,.heic,.heif"><input type="file" id="incoming-photo" hidden accept="image/*" capture="environment">' : ''}
   <div class="actions source-buttons"><button class="btn add-file" type="button" data-sources="upload">${ico('plus')}上传资料</button>
   ${touch ? '<button class="btn" type="button" data-sources="album">从相册选</button><button class="btn" type="button" data-sources="photo">拍照</button>' : ''}${tools()}</div>
   <div id="file-status" class="sub" role="status"></div></div>`
  }
  function showText(text, label) {
    const box = document.createElement('pre')
    box.className = 'source-text'
    box.textContent = text || '当前页没有可提取的文字。可以附上原图。'
    box.setAttribute('aria-label', label)
    return box
  }
  async function picture(id, page) {
    const d = byId(id),
      blob = await fileOp('get', id)
    if (!d?.file || !blob) throw Error('找不到图片原件。')
    return Materials.pageImage(new File([blob], d.file, { type: blob.type }), page)
  }
  function searchPages(m, s) {
    const dialog = $('#dialog'),
      root = $('#source-preview'),
      picker = $('#page-select'),
      original = $('#original')
    const query = $('#source-find'),
      count = $('#source-count'),
      prev = $('#source-prev'),
      next = $('#source-next')
    const pictureToggle = $('#show-image'),
      error = $('#page-error'),
      addPicture = $('#send-page'),
      inputPages = $('[name=pictures]', root)
    const pictureState = () => {
      if (!addPicture) return
      try {
        const pages = range(inputPages.value, m.pages.length)
        const included = !!pages?.has(+picker.value)
        addPicture.disabled = false
        addPicture.textContent = included ? '取消附上本页' : '附上本页原图'
        addPicture.setAttribute('aria-pressed', String(included))
        error.textContent = ''
      } catch (e) {
        error.textContent = e.message
        addPicture.disabled = true
        addPicture.textContent = '检查图片页码'
      }
    }
    if (addPicture) {
      inputPages.addEventListener('input', pictureState)
      addPicture.onclick = () => {
        const pages = range(inputPages.value, m.pages.length) || new Set(),
          n = +picker.value
        if (pages.has(n)) pages.delete(n)
        else if (pages.size < 8) pages.add(n)
        else {
          error.textContent = '这一轮所有资料合计最多八张图。'
          return
        }
        inputPages.value = [...pages].sort((a, b) => a - b).join(',')
        pictureState()
      }
    }
    let hits = [],
      total = 0,
      active = -1,
      timer = 0,
      version = 0,
      term = '',
      pattern = null
    function centerHit() {
      const pre = $('pre', original),
        target = $('mark[aria-current]', original)
      if (!pre || !target) return
      const box = pre.getBoundingClientRect(),
        spot = target.getBoundingClientRect()
      if (spot.top < box.top || spot.bottom > box.bottom) pre.scrollTop += spot.top - box.top - box.height / 3
      if (spot.left < box.left || spot.right > box.right)
        pre.scrollLeft += spot.left - box.left - box.width / 4
    }
    const observer = new ResizeObserver(centerHit)
    observer.observe(original)
    // Keep counts for all pages. Resolve positions for the active page only.
    // A common character in a multi-megabyte text must not create millions of marks.
    const matches = (text, handler) => {
      if (!pattern) return 0
      pattern.lastIndex = 0
      let found,
        n = 0
      while ((found = pattern.exec(text)) !== null) {
        if (handler) handler(found.index, found[0].length, n)
        n++
      }
      return n
    }
    function show() {
      version++
      const idx = Number(picker.value) - 1,
        p = m.pages[idx]
      const local = active < 0 ? -1 : active - hits[idx].before
      const pre = showText(p.text, p.label),
        fragments = document.createDocumentFragment()
      let offset = 0,
        target = null
      if (pictureToggle) {
        pictureToggle.disabled = false
        pictureToggle.textContent = '查看本页原图'
        pictureState()
      }
      if (pattern && hits[idx].n) {
        const first = Math.max(0, local - 48)
        matches(p.text, (at, len, n) => {
          if (n < first || n >= first + 96) return
          const mark = document.createElement('mark')
          mark.textContent = p.text.slice(at, at + len)
          if (n === local) {
            target = mark
            mark.setAttribute('aria-current', 'true')
          }
          fragments.append(p.text.slice(offset, at), mark)
          offset = at + len
        })
        fragments.append(p.text.slice(offset))
        pre.replaceChildren(fragments)
      }
      original.replaceChildren(pre)
      count.textContent = !term
        ? '查找全部文字页，不改变发送范围。'
        : !total
          ? '全文没有匹配项。'
          : (active < 0 ? '本页没有匹配项' : active + 1 + ' / ' + total) +
            ' · 本页 ' +
            hits[idx].n +
            ' 处' +
            (active < 0 ? ' · 全文 ' + total + ' 处' : '')
      prev.disabled = next.disabled = !total
      if (target) centerHit()
    }
    function jump(to) {
      if (!total) return
      active = (to + total) % total
      picker.value = String(hits.findIndex((h) => active < h.before + h.n) + 1)
      show()
    }
    function find() {
      clearTimeout(timer)
      if (!root.isConnected) return
      term = query.value.trim()
      pattern = term ? new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'giu') : null
      total = 0
      active = -1
      hits = m.pages.map((p) => {
        const before = total,
          n = matches(p.text)
        total += n
        return { before, n }
      })
      const current = hits[Number(picker.value) - 1]
      if (total) jump(current.before)
      else show()
    }
    function move(dir) {
      if (query.value.trim() !== term) {
        find()
        return
      }
      const idx = Number(picker.value) - 1
      jump(active < 0 ? hits[idx].before + (dir < 0 ? -1 : 0) : active + dir)
    }
    function keys(e) {
      if (e.isComposing || m.kind === 'image') return
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault()
        query.focus()
        query.select()
      } else if (e.key === 'F3' || (e.target === query && e.key === 'Enter')) {
        e.preventDefault()
        move(e.shiftKey ? -1 : 1)
      }
    }
    picker.onchange = () => {
      const hit = hits[Number(picker.value) - 1]
      active = hit.n ? hit.before : -1
      show()
    }
    query.oninput = () => {
      clearTimeout(timer)
      timer = setTimeout(find, 110)
    }
    prev.onclick = () => move(-1)
    next.onclick = () => move(1)
    root.addEventListener('keydown', keys)
    if (pictureToggle)
      pictureToggle.onclick = async () => {
        if ($('img', original)) return show()
        const page = +picker.value,
          stamp = ++version
        pictureToggle.disabled = true
        pictureToggle.textContent = '本机渲染中…'
        error.textContent = ''
        try {
          const url = await picture(s.id, page)
          if (!root.isConnected || version !== stamp) return
          const img = new Image()
          img.alt = '本机渲染 · 第 ' + page + ' 页'
          img.src = url
          original.replaceChildren(img)
          if (m.kind === 'image') pictureToggle.hidden = true
          else pictureToggle.textContent = '返回文字预览'
        } catch (e) {
          if (version === stamp) {
            error.textContent = e.message
            pictureToggle.textContent = '查看本页原图'
          }
        } finally {
          if (version === stamp) pictureToggle.disabled = false
        }
      }
    dialog.addEventListener(
      'close',
      () => {
        clearTimeout(timer)
        version++
        observer.disconnect()
        root.removeEventListener('keydown', keys)
        if (!dialog.open && root.isConnected) root.remove()
      },
      { once: true },
    )
    find()
    if (m.kind === 'image' && pictureToggle) {
      // A photograph has no text layer. Open its local preview immediately.
      count.hidden = true
      picker.disabled = true
      pictureToggle.click()
    }
  }
  function saveRange(s, total) {
    return (o) => {
      try {
        const a = o.get('range').trim(),
          b = o.get('pictures')?.trim() || ''
        range(a, total)
        const selected = range(b, total)
        if (selected?.size > 8) throw Error('一次最多发送八张图片，请减少勾选页码。')
        s.range = a
        s.pictures = b
      } catch (err) {
        $('#page-error').textContent = err.message
        throw err
      }
    }
  }
  async function calendarFor(id, date) {
    const file = await fileOp('get', id)
    if (!file) throw Error('日历原件不可用，请重新上传。')
    return Materials.calendar(file, date)
  }
  function previewCalendar(id) {
    const date = data.planner?.targetDate >= localDay() ? data.planner.targetDate : localDay()
    modal(
      '核对日历占用',
      `<p class="sub">按本机时区显示。只把计划日的占用时段交给 DeepSeek。原件、文件名、地点和事件内容均留在本机。</p><label>选择要查看的日期<input id="calendar-check" type="date" value="${esc(date)}"></label><div class="note" id="calendar-result" role="status"></div>`,
    )
    const check = $('#calendar-check'),
      out = $('#calendar-result')
    let readNo = 0
    async function update() {
      const seq = ++readNo
      out.textContent = '本机读取中…'
      try {
        const { busy, warnings } = await calendarFor(id, check.value)
        if (seq !== readNo) return
        out.textContent = [
          busy.length
            ? '这一天保留 ' + busy.map((t) => t.start + '–' + t.end).join('、')
            : '这一天未读到占用时段。',
          ...warnings,
        ].join('\n')
      } catch (err) {
        if (seq === readNo) out.textContent = err.message
      }
    }
    check.onchange = update
    update()
  }
  async function preview(s, space, readOnly = false) {
    const m = await read(s.id)
    if (!space.selection.includes(s)) return
    if (m.kind === 'calendar') return previewCalendar(s.id)
    const hasPicture = m.pages.some((p) => p.image)
    modal(
      m.name,
      `<section id="source-preview"><p class="sub">${m.kind === 'image' ? '原件保存在本机。这里显示供预览和附图使用的 JPEG 副本。' : '共 ' + m.pages.length + ' 页或片段。' + (readOnly ? '原件保存在本机。' : '有明确页码要求时，附图也会跟随本次问题的范围筛选。')}</p>
   ${m.warnings.length ? `<details class="parse-warning"><summary>解析提示 · ${m.warnings.length}</summary>${m.warnings.map((w) => `<p class="sub src-warning">${esc(w)}</p>`).join('')}</details>` : ''}
   <div class="source-ranges" ${readOnly || m.kind === 'image' ? 'hidden' : ''}>
   <label>${m.kind === 'pdf' && m.pages.every((p) => !p.text.trim()) ? '扫描件页码范围' : '限定文字范围'}<input maxlength="2000" name="range" value="${esc(s.range)}" placeholder="如 1,3-5。默认检索全篇"></label>
   ${hasPicture ? `<label>作为图片发给模型的页码<input maxlength="2000" name="pictures" placeholder="留空不发原图，如 2,4" value="${esc(s.pictures)}"></label>` : ''}
   </div>
   <div class="source-finder" ${m.kind === 'image' ? 'hidden' : ''}>
     <label>查找原文<input type="search" id="source-find" autocomplete="off" maxlength="160" placeholder="输入关键词，按 Enter 跳至下一处"></label>
     <button type="button" class="btn" title="Shift + Enter" id="source-prev">上一处</button>
     <button type="button" class="btn" title="Enter" id="source-next">下一处</button>
   </div>
   <small id="source-count" role="status"></small>
   <div class="source-pages"><label>原文预览<select id="page-select">${m.pages.map((p) => `<option value="${p.number}">${p.number} · ${esc(p.label)}</option>`).join('')}</select></label>
   ${hasPicture ? '<button type="button" class="btn" id="show-image">查看本页原图</button>' : ''}${hasPicture && !readOnly ? '<button type="button" class="btn" id="send-page">附上本页原图</button>' : ''}</div>
   <div id="original"></div><p class="danger" id="page-error" role="alert"></p></section>`,
      readOnly ? null : saveRange(s, m.pages.length),
    )
    searchPages(m, s)
  }
  function chooser(space) {
    modal(
      '从知识库取用',
      `<div class="choices">${
        data.docs
          .filter((d) => !isCalendar(d) || calendarSpace(space) || space.selection.some((s) => s.id === d.id))
          .map(
            (d) =>
              `<label class="tick"><input type="checkbox" name="selected" value="${d.id}" ${space.selection.some((x) => x.id === d.id) ? 'checked' : ''}><span>${esc(d.title)}<small>${esc(d.file || d.kind)}</small></span></label>`,
          )
          .join('') || '<p>知识库暂时为空。上传资料后会存入本机知识库。</p>'
      }</div><p class="danger" id="choose-error"></p>`,
      (o) => {
        const ids = o.getAll('selected')
        if (ids.length > 10) {
          $('#choose-error').textContent = '一次最多选择十份资料。'
          throw Error('一次最多选择十份资料。')
        }
        space.selection = space.selection.filter((x) => ids.includes(x.id))
        for (const id of ids) add(space, byId(id))
      },
    )
  }
  function paste(space) {
    modal(
      '粘贴资料',
      `<label>名称<input name="title" value="课堂摘录" maxlength="140" required></label><label>资料正文<textarea name="text" rows="9" required maxlength="150000"></textarea></label>`,
      (o) => {
        const id = uid(),
          text = o.get('text').trim()
        const d = {
          id,
          title: o.get('title').trim() || '课堂摘录',
          text,
          course: '',
          kind: '笔记',
          tags: '研习资料',
        }
        if (!text) throw Error('请粘贴资料正文。')
        add(space, d)
        data.docs.unshift(d)
      },
    )
  }
  function bind(root, space) {
    const update = () => {
      $('.source-items', root).innerHTML = itemList(space)
    }
    const status = $('#file-status', root),
      picker = $('#incoming', root)
    let busy = false
    const receive = async (files) => {
      if (busy || !files.length) return
      busy = true
      root.dataset.parsing = 'true'
      try {
        const issues = await attach(files, space, (s) => (status.textContent = s))
        update()
        status.textContent =
          issues.join('\n') ||
          (space.selection.some((t) => byId(t.id)?.meta?.scan)
            ? '检测到扫描件。八页以内已选为附图，长文件请点文件名选择图片页。发送前会展示附图。'
            : '已在本机读取。点文件名可预览和选择页码。')
        status.classList.toggle('danger', !!issues.length)
      } finally {
        busy = false
        root.dataset.parsing = ''
        picker.value = ''
        root.dispatchEvent(new CustomEvent('sourcesupdated'))
      }
    }
    for (const input of root.querySelectorAll('#incoming, #incoming-album, #incoming-photo')) {
      input.onchange = () => {
        const files = Array.from(input.files)
        input.value = ''
        if (files.length) receive(files)
      }
    }
    root.ondragover = (e) => {
      e.preventDefault()
      root.classList.add('is-dragging')
    }
    root.ondragleave = (e) => {
      if (!root.contains(e.relatedTarget)) root.classList.remove('is-dragging')
    }
    root.ondrop = (e) => {
      e.preventDefault()
      root.classList.remove('is-dragging')
      receive(Array.from(e.dataTransfer.files))
    }
    root.addEventListener('paste', (e) => {
      if (e.clipboardData?.files.length) {
        e.preventDefault()
        receive(Array.from(e.clipboardData.files))
      }
    })
    $('.source-panel', root).onclick = async (e) => {
      const tool = e.target.closest('[data-sources]')?.dataset.sources
      if (!tool || busy) return
      const id = e.target.closest('[data-source]')?.dataset.source
      const item = space.selection.find((x) => x.id === id)
      try {
        if (tool === 'upload') picker.click()
        else if (tool === 'album' || tool === 'photo') $('#incoming-' + tool, root).click()
        else if (tool === 'choose') chooser(space)
        else if (tool === 'paste') paste(space)
        else if (tool === 'preview') await preview(item, space)
        else if (tool === 'remove') {
          space.selection = space.selection.filter((x) => x !== item)
          update()
          save()
          root.dispatchEvent(new CustomEvent('sourcesupdated'))
        }
      } catch (err) {
        status.textContent = err.message
      }
    }
  }
  async function collect(space, question, options = {}) {
    const selected = [],
      pictures = [],
      warnings = new Set(),
      busy = []
    let pageCount = 0,
      size = 0
    const rules = space.selection.map((v) => ({ ...v }))
    for (const rule of rules) {
      if (isCalendar(byId(rule.id))) {
        if (options.purpose !== 'schedule' || !options.date)
          throw Error('日历只能用于时间安排，请移除后在私人定制的第一步选入。')
        const parsed = await calendarFor(rule.id, options.date)
        for (const t of parsed.busy) busy.push({ start: t.start, end: t.end, label: '日历占用' })
        for (const w of parsed.warnings) warnings.add('日历 · ' + w)
        warnings.add('本机读取日历，只提供 ' + options.date + ' 的占用时段。日历空白不能说明你愿意学习。')
        continue
      }
      const original = await read(rule.id)
      if (original.pages.some((p) => /^\s*BEGIN:VCALENDAR\s*$/im.test(p.text)))
        throw Error('检测到日历原文。请用 ICS 文件上传到时间安排，避免泄露事件详情。')
      const guarded = Outbound.pages(original.pages)
      const title = byId(rule.id)?.title || original.name
      const doc = { ...original, name: Outbound.redact(original.name), pages: guarded.pages }
      if (guarded.masked || title !== Outbound.redact(title))
        warnings.add('检测到疑似密钥或口令，发送文字已遮挡。请核对节选与原图。')
      if (doc.kind === 'calendar') throw Error('请将日历另存为 .ics 后，在时间安排中选入。')
      const name = clip(Outbound.redact(title), 70)
      const pages = range(rule.range || '', doc.pages.length)
      let images = range(rule.pictures || '', doc.pages.length) || new Set()
      // A scanned document under the image limit has all pages preselected.
      // Narrow that automatic set together with the student's manual range.
      if (pages && images.size === doc.pages.length && byId(rule.id)?.meta?.scan) {
        images = new Set([...images].filter((n) => pages.has(n)))
      }
      const subset = doc.pages.filter((p) => !pages || pages.has(p.number))
      const allowed = doc.pages.flatMap((p) => {
        if (!pages || pages.has(p.number)) return [p]
        return images.has(p.number) ? [{ ...p, text: '' }] : []
      })
      selected.push({ ...doc, pages: allowed, totalPages: doc.pages.length })
      pageCount += subset.length
      size += subset.reduce((s, p) => s + (p.text.trim() ? p.text.length : 0), 0)
      for (const w of doc.warnings || []) warnings.add(name + ' · ' + w)
      if (pages && pages.size < doc.pages.length)
        warnings.add(name + ' · 只选了 ' + pages.size + ' / ' + doc.pages.length + ' 页或片段的文字。')
      for (const number of images) {
        const p = doc.pages[number - 1]
        if (!p.image) throw Error('这页材料不能作为图片发送。')
        pictures.push({
          sourceId: doc.id,
          page: number,
          label: name + ' · ' + p.label,
          image: true,
          text: '',
        })
      }
      if (!subset.some((p) => p.text.trim()) && !images.size)
        throw Error(doc.name + ' 没有可用文字，请点资料名，填入想要分析的图片页码。')
    }
    const limit = space.scope === 'full' ? 250000 : 40000
    // A request for a specific page is a constraint even when the entire file
    // would fit. Validate it against the manually allowed pages before rendering.
    const bounds = SourceScope.resolve(selected, question)
    const { refs, files: targets, missing, query, imagesAllowed } = bounds
    for (const note of bounds.warnings) warnings.add(note)
    const permitted = new Set(targets.flatMap((doc) => doc.pages.map((t) => doc.id + ':' + t.number)))
    const pics = imagesAllowed ? pictures.filter((img) => permitted.has(img.sourceId + ':' + img.page)) : []
    if (pics.length > 8) throw Error('一次最多附八张图。请限定页码或减少选中的图片。')
    if (pics.length < pictures.length)
      warnings.add(
        '按本次资料范围已排除 ' + (pictures.length - pics.length) + ' 张附图。请核对实际选中的页码和图片。',
      )
    if (selected.length && refs.size) {
      if (refs.has(0)) throw Error('问题中的页码或范围无效，请检查页码和先后顺序。')
      if (missing.length)
        throw Error(
          '选定资料或文字范围中没有第 ' +
            missing.slice(0, 8).join('、') +
            ' 页或片段。请检查文件和限定范围。',
        )
      for (const page of refs) {
        if (
          !targets.some((d) =>
            d.pages.some(
              (p) =>
                p.number === page &&
                (p.text.trim() || pics.some((img) => img.page === page && img.sourceId === d.id)),
            ),
          )
        )
          throw Error('第 ' + page + ' 页没有可读文字。请先在资料预览中选择对应原图。')
      }
    }
    const all = targets.flatMap((d) =>
      d.pages
        .filter((p) => p.text.trim())
        .map((p) => ({ sourceId: d.id, page: p.number, text: p.text, label: p.label })),
    )
    const selectedSize = all.reduce((n, p) => n + p.text.length, 0)
    const fits = selectedSize <= limit && all.length + pics.length <= 150
    const full =
      fits && size === selectedSize && targets.length === selected.length && pics.length === pictures.length
    if (!fits && space.scope === 'full')
      throw Error('超出所选模型的本轮全文范围。请限定页码，或改为按问题选段。')
    const headingDocs = refs.size
      ? targets.map((t) => ({ ...t, pages: t.pages.filter((p) => refs.has(p.number)) }))
      : targets
    const extra =
      !fits && options.purpose === 'course' && globalThis.ChapterEvidence
        ? ChapterEvidence.select(headingDocs, 14000, 80)
        : []
    const pieces = fits
      ? all
      : Materials.select(targets, query, limit - extra.reduce((n, p) => n + p.text.length, 0))
    let added = 0
    for (const p of extra)
      if (!pieces.some((f) => f.page === p.page && f.sourceId === p.sourceId && f.text.includes(p.text))) {
        pieces.push(p)
        added++
      }
    if (added) warnings.add('长教材另选入 ' + added + ' 段原文目录、章节或公式线索，覆盖范围请查看下方预览。')
    const sources = [
      ...pieces.map((p) => ({
        ...p,
        label: clip(Outbound.redact(byId(p.sourceId)?.title || '资料'), 140) + ' · ' + p.label,
      })),
      ...pics,
    ].map((p, i) => ({ ...p, id: 'S' + (i + 1) }))
    if (selected.length && !sources.length)
      throw Error('未找到指定页或完整的表格行，请检查范围或缩小表格宽度。')
    if (!full) {
      const chars = pieces.reduce((n, p) => n + p.text.length, 0)
      const actual = new Set(pieces.map((p) => p.sourceId + ':' + p.page))
      if (size)
        warnings.add(
          '模型只会收到所列选段，覆盖 ' +
            actual.size +
            ' / ' +
            pageCount +
            ' 页或片段的文字（' +
            chars +
            ' / ' +
            size +
            ' 字）。未附上的原文无法参与本轮分析。',
        )
      if (!size && pics.length)
        warnings.add('选取的扫描资料中没有可提取的文字。本次只附上所列的 ' + pics.length + ' 张图片。')
      if (!fits && targets.some((d) => d.kind === 'xlsx' || /\.(csv|tsv)$/i.test(d.name)))
        warnings.add('长表按完整行节选并尽量附上表头。统计与拟合只代表所引数据行。')
      const skipped = [...refs].filter((page) => !sources.some((s) => s.page === page))
      if (skipped.length)
        warnings.add(
          '受篇幅限制，第 ' + skipped.slice(0, 12).join('、') + ' 页或片段未入选。可缩小范围重试。',
        )
    }
    const images = []
    if (!options.timeOnly) for (const p of pics) images.push(await picture(p.sourceId, p.page))
    return { sources, images, pageCount, full, size, warnings: [...warnings], busy }
  }
  // The weekly preview uses exactly the same selected text as the cloud request.
  // Do not render image pixels or expose calendar text during local preview.
  function schedule(profile, date, timeOnly = false) {
    const selection = timeOnly
      ? profile.calendar.selection.filter((rule) => !isCalendar(byId(rule.id)))
      : profile.calendar.selection
    return collect(
      { ...profile.calendar, selection },
      '课表 作息 时间 星期 日期 第几节 休息 上课 下课 ' + profile.schedule,
      { purpose: 'schedule', date, timeOnly },
    )
  }
  function reference(run, id) {
    const source = run.sources.find((s) => s.id === id)
    if (!source) return
    modal(
      source.id + ' · ' + source.label,
      `<p class="sub">当时发给模型的原文。引用标记用于定位，不能证明模型的判断正确。</p><div id="cited"></div>`,
    )
    const target = $('#cited')
    if (source.image) {
      target.textContent = '正在读取本机原图…'
      picture(source.sourceId, source.page)
        .then((url) => {
          const img = new Image()
          img.alt = source.label
          img.src = url
          target.replaceChildren(img)
        })
        .catch(() => (target.textContent = '原图已不可用。'))
    } else target.append(showText(source.text, source.label))
  }
  return {
    bind,
    panel,
    collect,
    schedule,
    reference,
    read,
    add,
    range,
    forget,
    preview,
    attach,
    paste,
    calendarFor,
  }
})()
