const Sources = (() => {
  const cache = new Map(),
    pending = new Map()
  let cachedChars = 0
  const cachedLimit = 6000000
  const calendarSpace = (space) =>
    typeof data !== 'undefined' && !!space && space === data.planner?.profile?.calendar
  const catalogSpace = (space) =>
    typeof data !== 'undefined' && !!space && space === data.planner?.profile?.materials
  const lessonSpace = (space) => space?.mode === 'study' || (!!space?.course && space.mode !== 'experiment')
  const fileLimit = (space) => (catalogSpace(space) || space?.course ? 50 : calendarSpace(space) ? 24 : 10)
  const photoLimit = (space) =>
    catalogSpace(space) || lessonSpace(space) ? 9999 : calendarSpace(space) ? 24 : 8
  const fileLimitMessage = (space) => '一次最多选择 ' + fileLimit(space) + ' 份资料。'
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
        if (space.selection.length >= fileLimit(space)) throw Error(fileLimitMessage(space))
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
            ...(src.kind === 'pdf'
              ? {
                  scanPages: compactRange(
                    src.pages.filter((p) => p.image && !p.text.trim()).map((p) => p.number),
                  ),
                }
              : {}),
            ...(src.pages.some((p) => p.figures?.length)
              ? {
                  figurePages: compactRange(src.pages.filter((p) => p.figures?.length).map((p) => p.number)),
                }
              : {}),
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
    if (space.selection.length >= fileLimit(space)) throw Error(fileLimitMessage(space))
    const count = doc.meta?.count,
      autoScan =
        count > 0 &&
        ((doc.meta?.kind === 'pdf' && (catalogSpace(space) || calendarSpace(space))) ||
          (doc.meta?.scan === true && (count <= 8 || lessonSpace(space))))
    space.selection.push({
      id: doc.id,
      ...(calendarSpace(space) && !isCalendar(doc) && typeof localDay === 'function'
        ? { pickedOn: localDay() }
        : {}),
      range: '',
      pictures:
        doc.meta?.kind === 'image' || (autoScan && count === 1)
          ? '1'
          : autoScan
            ? '1-' + count
            : catalogSpace(space) || calendarSpace(space) || lessonSpace(space)
              ? doc.meta?.figurePages || doc.meta?.scanPages || ''
              : '',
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
    <small>${count ? count + ' 页 / 段 · ' : ''}${range ? '选取 ' + esc(range) : '查看原文'}${pictures ? ' · 附图 ' + esc(clip(pictures, 48)) : d?.meta?.scan ? ' · 未附扫描图' : ''}</small></span></button>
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
    box.textContent = text || '此页可用原图识别。'
    box.setAttribute('aria-label', label)
    return box
  }
  async function picture(id, page, figure = 1) {
    const d = byId(id),
      blob = await fileOp('get', id)
    if (!d?.file || !blob) throw Error('找不到图片原件。')
    return Materials.pageImage(new File([blob], d.file, { type: blob.type }), page, figure)
  }
  async function images(sources, signal) {
    const pictures = sources.filter((s) => s.image)
    if (pictures.length > 24) throw Error('请把附图分成更小的批次。')
    const result = []
    for (let i = 0; i < pictures.length;) {
      signal?.throwIfAborted()
      const id = pictures[i].sourceId,
        doc = byId(id)
      const blob = await fileOp('get', id)
      if (!doc?.file || !blob) throw Error('课程原图已不在本机，请从知识库重新选入。')
      const pages = [],
        indices = []
      while (i < pictures.length && pictures[i].sourceId === id) {
        indices.push(pictures[i].figure || 1)
        pages.push(pictures[i++].page)
      }
      const file = new File([blob], doc.file, { type: blob.type })
      const pixels = await Materials.pageImages(file, pages, signal, indices)
      for (const url of pixels) {
        const band = pictures[result.length].band
        result.push(band ? await Materials.imageBand(url, band, signal) : url)
      }
    }
    signal?.throwIfAborted()
    return result
  }
  function compactRange(pages) {
    const numbers = [...pages].sort((a, b) => a - b),
      result = []
    for (let i = 0; i < numbers.length; i++) {
      const first = numbers[i]
      while (numbers[i + 1] === numbers[i] + 1) i++
      result.push(first === numbers[i] ? String(first) : first + '-' + numbers[i])
    }
    return result.join(',')
  }
  function searchPages(m, s, space) {
    const dialog = $('#dialog'),
      root = $('#source-preview'),
      picker = $('#page-select'),
      original = $('#original')
    const query = $('#source-find'),
      count = $('#source-count'),
      prev = $('#source-prev'),
      next = $('#source-next')
    const pictureToggle = $('#show-image'),
      figures = $('#page-figure'),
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
        else if (pages.size < photoLimit(space)) pages.add(n)
        else {
          error.textContent = '本轮最多可附 ' + photoLimit(space) + ' 张图。'
          return
        }
        inputPages.value = compactRange(pages)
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
        pictureToggle.hidden = !p.image
        if (addPicture) addPicture.hidden = !p.image
        if (figures) {
          figures.hidden = !(p.figures?.length > 1)
          figures.innerHTML = (p.figures || [])
            .map((_, i) => `<option value="${i + 1}">嵌图 ${i + 1} / ${p.figures.length}</option>`)
            .join('')
        }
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
    if (figures)
      figures.onchange = () => {
        if ($('img', original)) original.replaceChildren()
        pictureToggle.click()
      }
    if (pictureToggle)
      pictureToggle.onclick = async () => {
        if ($('img', original)) return show()
        const page = +picker.value,
          stamp = ++version
        pictureToggle.disabled = true
        if (figures) figures.disabled = true
        pictureToggle.textContent = '本机渲染中…'
        error.textContent = ''
        try {
          const url = await picture(s.id, page, +figures?.value || 1)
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
          if (figures) figures.disabled = false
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
  function saveRange(s, total, space) {
    return (o) => {
      try {
        const a = o.get('range').trim(),
          b = o.get('pictures')?.trim() || ''
        const allowed = range(a, total)
        const selected = range(b, total)
        if (allowed && selected && (catalogSpace(space) || calendarSpace(space) || lessonSpace(space)))
          for (const n of selected) if (!allowed.has(n)) selected.delete(n)
        if (selected?.size > photoLimit(space))
          throw Error('本轮最多可附 ' + photoLimit(space) + ' 张图，请减少勾选页码。')
        s.range = a
        s.pictures = selected ? compactRange(selected) : ''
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
   <label>${calendarSpace(space) || catalogSpace(space) ? '仅允许使用这些页（留空用全篇）' : m.kind === 'pdf' && m.pages.every((p) => !p.text.trim()) ? '扫描件页码范围' : '限定文字范围'}<input maxlength="2000" name="range" value="${esc(s.range)}" placeholder="如 1,3-5"></label>
   ${hasPicture ? `<label>作为图片发给模型的页码<input maxlength="2000" name="pictures" placeholder="留空不发原图，如 2,4" value="${esc(s.pictures)}"></label>` : ''}
   </div>
   <div class="source-finder" ${m.kind === 'image' ? 'hidden' : ''}>
     <label>查找原文<input type="search" id="source-find" autocomplete="off" maxlength="160" placeholder="输入关键词，按 Enter 跳至下一处"></label>
     <button type="button" class="btn" title="Shift + Enter" id="source-prev">上一处</button>
     <button type="button" class="btn" title="Enter" id="source-next">下一处</button>
   </div>
   <small id="source-count" role="status"></small>
   <div class="source-pages"><label>原文预览<select id="page-select">${m.pages.map((p) => `<option value="${p.number}">${p.number} · ${esc(p.label)}</option>`).join('')}</select></label>
   ${hasPicture ? '<select hidden id="page-figure" aria-label="选择本页内嵌图"></select><button type="button" class="btn" id="show-image">查看本页原图</button>' : ''}${hasPicture && !readOnly ? '<button type="button" class="btn" id="send-page">附上本页原图</button>' : ''}</div>
   <div id="original"></div><p class="danger" id="page-error" role="alert"></p></section>`,
      readOnly ? null : saveRange(s, m.pages.length, space),
    )
    searchPages(m, s, space)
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
        if (ids.length > fileLimit(space)) {
          $('#choose-error').textContent = fileLimitMessage(space)
          throw Error(fileLimitMessage(space))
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
          (space.selection.some((t) => t.pictures)
            ? '原图已选入，点文件名可预览。'
            : space.selection.some((t) => byId(t.id)?.meta?.scan)
              ? '请点文件名选入需要识别的扫描页。'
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
  // Keep schedule and textbook deictics separate. A restriction in a later
  // field can only reduce what an earlier step allowed, never add a page.
  const scheduleWords = /课表|课程表|作息|日程|日历|时间表|时间安排|timetable|schedule|calendar/i
  const materialWords =
    /教材|课件|讲义|课本|教辅|试卷|笔记|课程(?:资料|材料|原文|附件|文件|第)|学习(?:资料|材料)|幻灯片|slides?/i
  const globalWords =
    /(?:全部|所有|任何|每一?[个份])的?(?:资料|附件|文档|材料|文件|原图|照片|图片)|\ball\s+(?:files|materials|images)\b/i
  const locator = /第.{1,15}(?:页|张|份|本|工作表)|\d+\s*页|首页|末页|尾页|最后一页|(?:\bpage\s*|\bp\.?)\d+/i
  const confidential =
    /隐私|机密|保密|私密|敏感|个人信息|学号|身份证|住址|密钥|口令|密码|confidential|private/i
  const denySend =
    /(?:不(?:可|可以|要|能|会|许|允许|想|希望|方便|打算|愿意|需要|用|必|得)?|请勿|禁止|严禁|别|勿|禁止将)(?:再|给模型|向云端|向模型|把|将)?(?:上传|发送|上交|交给|分享|外传|泄露|附上|发|传)|(?:不|禁止)出(?:本机|设备)|仅限本地|do not send|don't send/i
  const denyOther =
    /跳过|略过|排除|去除|忽略|剔除|去掉|除外|屏蔽|删去|免传|不要|别用|不读|不看|不允许|不用|不要用|禁止|除去|\b(?:except|ignore|skip|exclude|omit)\b/i
  const onlyPages =
    /(?:只|仅)(?:允许|想|能|需|要)?(?:看|读|选|发送|使用|用|学|分析|上传|发|传|参考|处理|把|将)|\bonly\b/i
  function clauses(raw, origin) {
    const result = []
    for (const sentence of String(raw || '').split(/[。；;！!？?\n]+/u)) {
      let group = null
      for (const part of sentence.split(/[，,](?!\s*[0-9零〇一二三四五六七八九十百两])/u)) {
        if (!part.trim()) continue
        const compact = part.replace(/\s+/g, '')
        const calendar = scheduleWords.test(compact),
          material = materialWords.test(compact)
        const kind =
          globalWords.test(compact) || (calendar && material)
            ? 'all'
            : calendar
              ? 'schedule'
              : material
                ? 'materials'
                : ''
        if (!group || (kind && kind !== group.kind)) {
          group = { kind: kind || origin || 'all', text: '', mixed: false }
          result.push(group)
        }
        group.mixed ||= calendar && material
        group.text += (group.text ? '，' : '') + part
      }
    }
    return result
  }
  function ruleInfo(group) {
    const text = group.text,
      compact = text.replace(/\s+/g, '')
    const imageBan = !SourceScope.picturesAllowed(text)
    const page = locator.test(text)
    const privatePage = confidential.test(compact)
    const unrelated =
      /不(?:要|用)?(?:直接)?发(?:送)?(?:给我|我)?(?:答案|解析|提示|结果|解答|废话)|别发(?:送)?答案/.test(
        compact,
      )
    const transmit =
      page ||
      privatePage ||
      imageBan ||
      /资料|文件|附件|教材|原文|课件|作息|课表|课程表|课程材料|上传|云端|模型|仅限本地|外传|(?:不|禁止)出(?:本机|设备)|发(?:送)?$/.test(
        compact,
      )
    const reject = (denySend.test(compact) || denySend.test(text)) && transmit && !unrelated
    const hard =
      imageBan ||
      reject ||
      (page && (privatePage || denyOther.test(compact) || onlyPages.test(compact))) ||
      (privatePage && /(?:含|有|是|属于|涉及|严禁|禁止)/.test(compact))
    return { ...group, imageBan, reject, page, privatePage, hard }
  }
  function restrictions(profile, target, extra = '') {
    const groups = [
      ...clauses(profile?.schedule, 'schedule'),
      ...clauses(profile?.courses, 'materials'),
      ...clauses(profile?.preferences),
      ...clauses(extra),
    ]
      .filter((g) => g.kind === 'all' || g.kind === target)
      .map(ruleInfo)
      .filter((r) => r.hard)
    return [...new Map(groups.map((rule) => [rule.text, rule])).values()]
  }
  function privacyKey(profile) {
    return JSON.stringify(restrictions(profile, 'materials').map((r) => r.text))
  }
  function scopeWithPrivacy(selected, question, options) {
    const target = options.purpose === 'schedule' ? 'schedule' : 'materials'
    const personal =
      options.profile ||
      (options.purpose === 'lesson' && typeof data !== 'undefined' ? data.planner?.profile : null)
    const query = clauses(question, target)
      .filter((g) => g.kind === 'all' || g.kind === target || !ruleInfo(g).hard)
      .map((g) => g.text)
      .join('，')
    const bounds = SourceScope.resolve(selected, query)
    if (!selected.length) return bounds
    const rules = restrictions(
      personal,
      target,
      [options.preferences, options.purpose === 'lesson' ? question : ''].filter(Boolean).join('\n'),
    )
    const uncertain = () => {
      throw Error(
        '无法安全确定哪些资料可以发送。请把课表和教材的隐私要求分开写，或在原文预览中指定允许的页码。',
      )
    }
    const complete = selected.map((d) => ({
      ...d,
      pages: Array.from({ length: d.totalPages }, (_, i) => ({ number: i + 1 })),
    }))
    for (const rule of rules) {
      const { text, page, imageBan, reject, privatePage } = rule
      if ((rule.mixed && page) || (reject && !page && !imageBan && globalWords.test(text))) uncertain()
      if (imageBan) bounds.imagesAllowed = false
      const policy = SourceScope.resolve(complete, text)
      const excluded = policy.hasExclusions
      if (policy.missing.length || policy.refs.has(0)) uncertain()
      if ((privatePage || (reject && !imageBan)) && !excluded) uncertain()
      // An image-only prohibition should not narrow the text search.
      if (!excluded && (!page || !onlyPages.test(text))) continue
      const allowed = new Set(policy.files.flatMap((d) => d.pages.map((p) => d.id + ':' + p.number)))
      bounds.files = bounds.files
        .map((d) => ({ ...d, pages: d.pages.filter((p) => allowed.has(d.id + ':' + p.number)) }))
        .filter((d) => d.pages.length)
      if (!bounds.files.length && policy.refs.size)
        throw Error(
          '选定资料或文字范围中没有第 ' + [...policy.refs].slice(0, 8).join('、') + ' 页或片段，请核对页码。',
        )
      if (!bounds.files.length)
        throw Error('按隐私设置排除后没有可用资料，尚未发出请求。请核对允许发送的文件和页码。')
      for (const warning of policy.warnings)
        if (!bounds.warnings.includes(warning)) bounds.warnings.push(warning)
    }
    return bounds
  }

  // For a long lesson read adjacent pages from the cited chapter first. Use a
  // local text match only to place the window, never to widen the allowed set.
  function lessonWindow(list, options, query, count, chars = Infinity) {
    if (list.length <= count && list.reduce((n, p) => n + p.text.length, 0) <= chars) return list
    const keys = new Set((options.refs || []).map((p) => p.sourceId + ':' + p.page))
    const chapter = String(options.chapter || '').trim()
    let center = list.findIndex((p) => keys.has(p.sourceId + ':' + p.page))
    if (center < 0 && chapter) center = list.findIndex((p) => p.text.includes(chapter))
    if (center < 0 && query && chars !== Infinity) {
      const hints = String(query).match(/[\u4e00-\u9fff]{2,8}|[a-z0-9]{3,20}/gi) || []
      let top = 0
      list.forEach((p, i) => {
        const score = hints.slice(0, 12).reduce((n, h) => n + Number(p.text.includes(h)), 0)
        if (score > top) {
          center = i
          top = score
        }
      })
    }
    const start = center < 0 ? 0 : Math.max(0, Math.min(center, list.length - count))
    const result = []
    for (let n = 0; n < list.length && result.length < count; n++) {
      const index = (start + n) % list.length
      if (list[index].text.length > chars) continue
      result.push(index)
      chars -= list[index].text.length
    }
    return result.sort((a, b) => a - b).map((i) => list[i])
  }
  async function collect(space, question, options = {}) {
    const isCatalog = options.purpose === 'catalog'
    const isSchedule = options.purpose === 'schedule'
    // A standalone data query needs the matched rows and header, while a
    // course lesson should use its complete chapter whenever it fits.
    const standaloneTable =
      space.scope !== 'full' &&
      !options.chapter &&
      !options.refs?.length &&
      !space.course &&
      space.selection.length > 0 &&
      space.selection.every((s) => {
        const doc = byId(s.id)
        return /\.(?:csv|tsv)$/i.test(doc?.file || doc?.title || '')
      })
    const isLesson = options.purpose === 'lesson' && !standaloneTable
    const selected = [],
      pictures = [],
      warnings = new Set(),
      busy = []
    let pageCount = 0,
      size = 0
    const rules = space.selection.map((v) => ({ ...v }))
    for (const rule of rules) {
      options.signal?.throwIfAborted()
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
      options.signal?.throwIfAborted()
      if (original.pages.some((p) => /^\s*BEGIN:VCALENDAR\s*$/im.test(p.text)))
        throw Error('检测到日历原文。请用 ICS 文件上传到时间安排，避免泄露事件详情。')
      const guarded = Outbound.pages(original.pages)
      const title = byId(rule.id)?.title || original.name
      const doc = { ...original, name: Outbound.redact(original.name), pages: guarded.pages }
      if (guarded.masked || title !== Outbound.redact(title))
        warnings.add('检测到疑似密钥或口令，相关文字已遮挡，含凭据的原图不会发送。')
      if (doc.kind === 'calendar') throw Error('请将日历另存为 .ics 后，在时间安排中选入。')
      const name = clip(Outbound.redact(title), 70)
      const pages = range(rule.range || '', doc.pages.length)
      const images = range(rule.pictures || '', doc.pages.length) || new Set()
      if (rule.pictures == null && (isCatalog || isSchedule || isLesson))
        for (const page of doc.pages) if (page.image && !page.text.trim()) images.add(page.number)
      const restrict =
        pages &&
        (isCatalog ||
          isSchedule ||
          isLesson ||
          (images.size === doc.pages.length && byId(rule.id)?.meta?.scan))
      for (const n of images)
        if ((restrict && !pages.has(n)) || doc.pages[n - 1].text !== original.pages[n - 1].text)
          images.delete(n)
      const subset = doc.pages.filter((p) => !pages || pages.has(p.number))
      const allowed = doc.pages.flatMap((p) => {
        if (!pages || pages.has(p.number)) return [p]
        return images.has(p.number) ? [{ ...p, text: '' }] : []
      })
      selected.push({ ...doc, pages: allowed, totalPages: doc.pages.length })
      pageCount += subset.length
      size += subset.reduce((s, p) => s + (p.text.trim() ? p.text.length : 0), 0)
      if (isCatalog && pageCount > 9999)
        throw Error('所选课程资料超过 9999 页或片段。请按课程分开整理，尚未发送资料。')
      for (const w of doc.warnings || []) {
        if (
          w.includes('图片不含可检索文字') ||
          (images.size &&
            w.includes('页未读到文字') &&
            subset.every((p) => p.text.trim() || images.has(p.number))) ||
          (images.size && w.startsWith('PDF 文字层') && subset.every((p) => images.has(p.number)))
        )
          continue
        warnings.add(name + ' · ' + w)
      }
      if (pages && pages.size < doc.pages.length)
        warnings.add(name + ' · 只选了 ' + pages.size + ' / ' + doc.pages.length + ' 页或片段的文字。')
      for (const number of images) {
        const p = doc.pages[number - 1]
        if (!p.image) throw Error('这页材料不能作为图片发送。')
        for (let i = 1; i <= (p.figures?.length || 1); i++) {
          pictures.push({
            sourceId: doc.id,
            page: number,
            label: clip(name + ' · ' + p.label, 450) + (p.figures?.length ? ' · 图 ' + i : ''),
            image: true,
            text: '',
            ...(p.figures?.length ? { figure: i } : {}),
          })
          if (isCatalog && pictures.length > 9999) throw Error('课程图片总数超过 9999 张，请按学科分开整理。')
        }
      }
      if (!subset.some((p) => p.text.trim()) && !images.size)
        throw Error(doc.name + ' 没有可用文字，请点资料名，填入想要分析的图片页码。')
    }
    const limit = space.scope === 'full' || isSchedule || isLesson ? 250000 : 40000
    // A request for a specific page is a constraint even when the entire file
    // would fit. Validate it against the manually allowed pages before rendering.
    if (
      busy.length &&
      restrictions(options.profile, 'schedule').some(
        (r) =>
          r.reject &&
          !r.imageBan &&
          !r.page &&
          (globalWords.test(r.text) || /日历|占用时段|忙碌时间|课表|作息/.test(r.text)),
      )
    )
      throw Error('作息设置限制发送日历或课表，请确认允许使用的时间信息。没有发送日历时段。')
    const bounds = scopeWithPrivacy(selected, question, options)
    const { refs, files: targets, missing, query, imagesAllowed } = bounds
    for (const note of bounds.warnings) warnings.add(note)
    const permitted = new Set(targets.flatMap((doc) => doc.pages.map((t) => doc.id + ':' + t.number)))
    if (!imagesAllowed && pictures.length && !targets.some((d) => d.pages.some((p) => p.text.trim())))
      throw Error('当前资料只有原图，隐私设置只允许发送文字。未上传图片，请先提供文字版。')
    let pics = imagesAllowed ? pictures.filter((img) => permitted.has(img.sourceId + ':' + img.page)) : []
    if (isLesson && pics.length > 8) {
      const total = pics.length
      pics = lessonWindow(pics, options, query, 8)
      warnings.add('本课附上与章节相关的 8 / ' + total + ' 张原图，其余图片未发送。')
    }
    if (isSchedule && pics.length > 24)
      throw Error('本次共有 ' + pics.length + ' 张作息图，最多可发送 24 张。请在资料预览中仅选有效的课表页。')
    if (!isSchedule && !isCatalog && pics.length > 8)
      throw Error('一次最多附八张图。请限定页码或减少选中的图片。')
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
    if (isCatalog) {
      const picturesByPage = new Set(pics.map((p) => p.sourceId + ':' + p.page))
      const sources = []
      for (const doc of targets) {
        const name = clip(Outbound.redact(byId(doc.id)?.title || doc.name), 140)
        const skipped = []
        for (const page of doc.pages) {
          const image = picturesByPage.has(doc.id + ':' + page.number)
          if (!page.text.trim() && !image) {
            skipped.push(page.number)
            continue
          }
          const figures = image ? page.figures?.length || 0 : 0
          for (let i = 1; i <= (figures || 1); i++) {
            if (sources.length >= 9999) throw Error('课程页和内嵌图片超过 9999 项，请按课程分开整理。')
            sources.push({
              id: 'S' + (sources.length + 1),
              role: 'course',
              sourceId: doc.id,
              page: page.number,
              label: clip(name + ' · ' + page.label, 460) + (figures ? ' · 图 ' + i : ''),
              text: i === 1 ? page.text : '',
              ...(image ? { image: true } : {}),
              ...(figures ? { figure: i } : {}),
            })
          }
        }
        if (skipped.length)
          warnings.add(
            name +
              ' · 第 ' +
              clip(compactRange(skipped), 120) +
              ' 页或片段无可读文字，且未附原图，未参与整理。',
          )
      }
      if (!sources.length && selected.length) throw Error('选定页内没有文字或允许发送的原图。')
      return {
        sources,
        warnings: [...warnings],
        pageCount: sources.length,
        size: sources.reduce((n, s) => n + s.text.length, 0),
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
    if (!fits && isSchedule) throw Error('课表超过 25 万字或 150 个片段，请在资料预览中仅选有效的课表页。')
    if (!fits && space.scope === 'full' && !isLesson)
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
      : isLesson
        ? lessonWindow(all, options, query, 150 - pics.length, limit)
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
      if (!fits && targets.some((d) => d.kind === 'xlsx' || /\.(csv|tsv)$/i.test(d.name)))
        warnings.add('长表按完整行节选并尽量附上表头。统计与拟合只代表所引数据行。')
      const skipped = [...refs].filter((page) => !sources.some((s) => s.page === page))
      if (skipped.length)
        warnings.add(
          '受篇幅限制，第 ' + skipped.slice(0, 12).join('、') + ' 页或片段未入选。可缩小范围重试。',
        )
    }
    const pixels = options.timeOnly ? [] : await images(pics, options.signal)
    return { sources, images: pixels, pageCount, full, size, warnings: [...warnings], busy }
  }
  function catalogPages(profile, options = {}) {
    return collect(profile.materials, profile.courses, { ...options, profile, purpose: 'catalog' })
  }
  async function restrictCatalog(profile, previous, options = {}) {
    const { sources } = await catalogPages(profile, options)
    const byPage = new Map(sources.map((s) => [s.sourceId + ':' + s.page + ':' + (s.figure || 1), s]))
    const result = []
    for (const s of previous) {
      const allowed = byPage.get(s.sourceId + ':' + s.page + ':' + (s.figure || 1))
      if (!allowed) continue
      if (s.text && !allowed.text.includes(s.text))
        throw Error('本章原文已变化，未发送旧内容。请重新整理当前资料。')
      const row = { ...s }
      if (!allowed.image) {
        delete row.image
        delete row.figure
      }
      if (row.image || row.text.trim()) result.push(row)
    }
    if (!result.length) throw Error('本章没有符合当前资料选择和隐私设置的出处，未发送旧资料。')
    return result
  }
  async function fingerprint(id, signal) {
    signal?.throwIfAborted()
    const blob = await fileOp('get', id)
    if (!blob || !byId(id)) throw Error('课程原图已不在本机，请从知识库重新选入。')
    const digest = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer())
    signal?.throwIfAborted()
    return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')
  }
  // The weekly preview uses exactly the same selected text as the cloud request.
  // Do not render image pixels or expose calendar text during local preview.
  function schedule(profile, date, timeOnly = false) {
    const selection = timeOnly
      ? profile.calendar.selection.filter((rule) => !isCalendar(byId(rule.id)))
      : profile.calendar.selection
    return collect({ ...profile.calendar, selection }, profile.schedule || '', {
      purpose: 'schedule',
      date,
      timeOnly,
      profile,
    })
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
      const media = document.createElement('div')
      media.textContent = '正在读取本机原图…'
      target.append(media)
      picture(source.sourceId, source.page, source.figure || 1)
        .then((url) => {
          const img = new Image()
          img.alt = source.label
          img.src = url
          media.replaceChildren(img)
        })
        .catch(() => (media.textContent = '原图已不可用。'))
    }
    if (source.text) target.append(showText(source.text, source.label))
  }
  return {
    bind,
    panel,
    collect,
    catalogPages,
    privacyKey,
    restrictCatalog,
    images,
    fingerprint,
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
