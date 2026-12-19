// App shell. Information in other projects and the former built-in catalogue isn't loaded.
const initial = () => ({
  theme: 'light',
  marks: {},
  custom: [],
  edits: {},
  attempts: [],
  docs: [],
  links: [],
  projects: [],
  tasks: [],
  examDate: '',
  last: null,
})
let data = initial()
const session = {}
const dayFormatter = new Intl.DateTimeFormat('sv-SE')
const stampFormatter = new Intl.DateTimeFormat('zh-CN', {
  month: 'numeric',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
})
const localDay = (d = new Date()) => dayFormatter.format(d instanceof Date ? d : new Date(d))
const stamp = (t) => {
  const d = new Date(t)
  return isNaN(d.getTime()) ? '时间未知' : stampFormatter.format(d)
}
// Go to today's actual schedule first. If the student planned ahead, resume the nearest scheduled day.
function openPlan() {
  const today = localDay(),
    dates = data.planner.days
      .map((d) => d.date)
      .filter((d) => d >= today)
      .sort()
  return dates.length && dates[0] !== today ? 'today/' + dates[0] : 'today'
}
const chip = (s) => `<span class="badge">${esc(s)}</span>`
const uid = () => crypto.randomUUID()
const pages = [
  ['today', 'calendar', '每日计划'],
  ['custom', 'settings', '私人定制'],
  ['courses', 'book', '我的课程'],
  ['library', 'folder', '个人知识库'],
  ['formulas', 'sigma', '公式手册'],
  ['sim', 'pulse', '交互仿真'],
  ['studio', 'wave', '我的研习'],
  ['review', 'check', '复习与订正'],
  ['journal', 'bars', '学习记录'],
]
function route() {
  const [name, a, b, c] = location.hash.slice(1).split('/')
  const alias = {
    dash: 'today',
    plan: 'today',
    analysis: 'journal',
    wrong: 'review',
    train: 'study',
    course: 'courses',
  }
  return [Object.hasOwn(alias, name) ? alias[name] : name || 'intro', a, b, c]
}
function navigate(to) {
  if (location.hash === '#' + to) {
    render()
    return
  }
  // Change the step and its controls in the same event turn. A deferred hashchange
  // used to allow the first keystroke in a new step to hit the old text area.
  try {
    history.pushState(null, '', '#' + to)
  } catch {
    location.hash = to
    return
  }
  routeChange()
}
function toast(x) {
  const t = $('#toast')
  t.textContent = x
  t.classList.add('on')
  clearTimeout(session.toast)
  session.toast = setTimeout(() => t.classList.remove('on'), 4200)
}
const brand = () =>
    `<a href="#intro" class="brand" aria-label="理工研习室简介"><span class="logo">${ico('orbit')}</span><span><strong>理工研习室</strong><small>V1.0 · 个人学习与实验空间</small></span></a>`
const themeButton = () =>
  `<button class="btn plain" data-act="theme" aria-label="切换主题" title="切换主题">${ico(data.theme === 'dark' ? 'sun' : 'moon')}</button>`
function shell(page) {
  const active = page === 'study' ? 'studio' : page
  const simple = page === 'intro' || page === 'custom'
  $('.shell').classList.toggle('simple', simple)
  $('.shell').dataset.page = page
  const nav = ([id, i, n]) =>
    `<a class="nav ${active === id ? 'active' : ''}" ${active === id ? 'aria-current="page"' : ''} href="#${id}${id === 'custom' ? '/time' : ''}">${ico(i)}${n}</a>`
  $('#side').innerHTML = simple
    ? ''
    : brand() +
      `<nav aria-label="主要导航">${[
        ['日程', 0, 2],
        ['课程与资料', 2, 5],
        ['学习与实验', 5, 9],
      ]
        .map(([g, a, b]) => '<div class="group">' + g + '</div>' + pages.slice(a, b).map(nav).join(''))
        .join(
          '',
        )}</nav><div class="sidefoot"><button class="nav" data-room="connect">${ico('nodes')}DeepSeek 设置</button><button class="nav" data-act="settings">${ico('settings')}存储与备份</button><div class="profile"><span class="avatar">${ico('user')}</span><div>个人空间<small>保存在当前浏览器</small></div></div></div>`
  const label = pages.find((p) => p[0] === active)?.[2] || '理工研习室'
  const tools = `<div class="headtools">${page === 'custom' ? '<a class="btn plain" href="#' + (data.planner.days.length ? openPlan() : 'intro') + '">保存并退出</a>' : data.planner.days.length ? '<a class="btn plain" href="#' + openPlan() + '">打开计划</a>' : ''}<button class="btn plain connect" aria-label="DeepSeek 设置" data-room="connect">${ico('nodes')}<span>DeepSeek 设置</span></button>${themeButton()}</div>`
  $('#top').innerHTML = simple
    ? `<div class="intro-bar">${brand()}${tools}</div>`
    : `<div class="headtools"><button class="btn menu" data-act="menu" aria-label="打开导航">${ico('menu')}</button><span class="headtitle">${esc(label)}</span></div><div class="headtools"><a class="btn plain" href="#study">${ico('plus')}开始研习</a><button class="btn searchBtn" data-act="search" aria-label="全局搜索">${ico('search')}<span>搜索个人空间</span><kbd class="key">Ctrl K</kbd></button>${themeButton()}</div>`
  document.title = '理工研习室 V1.0' + (simple ? (page === 'custom' ? ' · 私人定制' : '') : ' · ' + label)
}
function render() {
  Studio.unmount()
  const [p, a, b, c] = route()
  document.documentElement.dataset.theme = data.theme
  const views = {
    intro: Planner.intro,
    custom: () => Planner.custom(a),
    today: () => Planner.today(a),
    journal: Planner.journal,
    study: () => Studio.ask('study'),
    studio: () => Studio.view(a, b),
    review: () => Studio.review(a),
    courses: () => AtlasView.courses(a, b, c),
    formulas: () => AtlasView.formulas(a),
    sim: () => Studio.ask('experiment'),
    library: Library.view,
  }
  const page = Object.hasOwn(views, p) ? p : 'intro'
  shell(page)
  $('#page').innerHTML = views[page]()
  Planner.mount(page, a)
  Studio.mount()
  AtlasView.mount()
  Library.mount()
  StudyClock.mount()
  if (page === 'journal') Personal.integrate(page)
}
function routeChange() {
  $('#side').classList.remove('open')
  if ($('#dialog').open) close()
  render()
  window.scrollTo(0, 0)
}
function searchHtml(q) {
  if (!q.trim()) return '<p class="empty">可以查找计划、课程、公式、资料和研习记录。</p>'
  const r = Studio.searchItems()
  data.docs.forEach((d) => r.push([d.title, '#library', [d.tags, d.text, d.file].join(' ')]))
  data.planner.courses.forEach((c, i) => {
    r.push([c.name, '#courses/' + i, c.aim + ' ' + c.description])
    c.chapters.forEach((t, j) =>
      r.push([
        c.name + ' · ' + t.title,
        '#courses/' + i + '/' + j,
        [t.summary, t.goal, ...t.topics].join(' '),
      ]),
    )
    c.formulas.forEach((f) =>
      r.push([f.name || f.latex, '#formulas', [c.name, f.meaning, f.latex, f.conditions].join(' ')]),
    )
  })
  for (const d of data.planner.days)
    for (const s of d.slots)
      r.push([
        d.date + ' · ' + s.title,
        '#today/' + d.date + '/' + s.id,
        [s.method, s.course, s.feedback?.done, s.feedback?.remaining].join(' '),
      ])
  return (
    r
      .filter((x) => (x[0] + ' ' + x[2]).toLowerCase().includes(q.trim().toLowerCase()))
      .slice(0, 40)
      .map(
        ([label, url]) =>
          '<a class="course line" data-searchlink href="' + esc(url) + '">' + esc(label) + '</a>',
      )
      .join('') || '<p class="empty">没有找到匹配内容。</p>'
  )
}
function search() {
  modal(
    '搜索个人空间',
    '<input type="search" id="searchbox" aria-label="搜索个人空间" placeholder="输入日期、知识点、材料名或问题"><div id="searchresults">' +
      searchHtml('') +
      '</div>',
  )
}
function settings() {
  modal(
    '存储与备份',
    `<div class="settings-box"><p>当前浏览器中有 ${data.planner.days.length} 天计划、${data.spaces.length} 个研习和 ${data.docs.length} 份个人资料。</p>
  <p class="sub">计划、反馈和原件只保存在当前浏览器，不会自动同步。换手机、切换浏览器或清理网站数据前，请先导出完整备份。备份含原文和个人资料，请自行妥善保管。DeepSeek 临时密钥不在备份中。</p>
  <div class="actions">${button('导出完整备份', 'export', 'primary')}${button('合并备份', 'import')}</div><p class="sub">附件合计超过 24 MB 时会保存成 .ligong 文件，较小的档案保存为 JSON。两种文件都可直接合并。</p>
  <p id="usage" class="sub"></p><div class="actions">${button('请求浏览器保留数据', 'persist', 'plain')}<button class="btn plain" data-room="connect">DeepSeek 设置</button></div></div>`,
  )
  navigator.storage
    ?.estimate?.()
    .then((x) => {
      if ($('#usage')) $('#usage').textContent = '当前站点已用约 ' + (x.usage / 1048576).toFixed(1) + ' MB。'
    })
    .catch(() => {})
}
async function act(v) {
  const [a, b] = v.split('/')
  if (a === 'go') return navigate(b)
  if (a === 'menu') return $('#side').classList.toggle('open')
  if (a === 'theme') {
    data.theme = data.theme === 'dark' ? 'light' : 'dark'
    save()
    document.documentElement.dataset.theme = data.theme
    document
      .querySelectorAll('[data-act="theme"]')
      .forEach((t) => (t.innerHTML = ico(data.theme === 'dark' ? 'sun' : 'moon')))
    return
  }
  if (a === 'close') return close()
  if (a === 'search') return search()
  if (a === 'settings') return settings()
  if (a === 'phone-help' && ModelClient.web)
    return modal(
      '在手机上使用',
      `<div class="settings-box">
       <h3>添加到主屏幕</h3>
       <p>用 Safari 打开，点分享菜单里的「添加到主屏幕」。使用安卓手机时，可在 Chrome 菜单里选择「添加到主屏幕」或「安装应用」。打开页面和生成内容都需要联网。</p>
       <h3>从电脑接着学</h3>
       <p>在原设备的「存储与备份」中导出完整备份，通过自己的安全渠道传到手机。点下方「导入备份」，选择 JSON 或 .ligong 文件合并记录。</p>
       <p class="sub">记录只在当前浏览器中保存，不会自动同步。有些手机的主屏幕入口使用独立存储，建议先添加入口，再导入资料。临时密钥需在当前页面自行填写。</p>
       <div class="actions">${button('导入备份','import','primary')}${button('存储与备份','settings')}</div></div>`,
    )
  if (a === 'import' && (Planner.busy() || Studio.busy())) return toast('请先等当前生成结束，再合并备份。')
  if (a === 'import')
    return modal(
      '合并学习备份',
      '<p class="sub">导入前检查备份和附件完整性，保留当前记录。选择自己信任的备份。</p>' +
        field('选择 JSON 或 .ligong 备份', 'file', '', 'file', true),
      restore,
    )
  if (a === 'export') {
    const file = await exportData()
    return toast(file?.binary ? '已生成 .ligong 完整备份。' : '已生成完整备份。')
  }
  if (a === 'persist') {
    const ok = await navigator.storage?.persist?.()
    return toast(ok ? '浏览器已同意保留本站数据。请继续定期备份。' : '浏览器未授权长期保留，建议导出备份。')
  }
  if (a === 'file') {
    const d = data.docs.find((x) => x.id === b),
      f = await fileOp('get', b)
    if (!f) throw Error('当前浏览器中找不到原附件。')
    return download(f, d.file)
  }
}
document.addEventListener('click', (e) => {
  const t = e.target.closest('[data-act]')
  if (t) act(t.dataset.act).catch((err) => toast(err.message))
  if (e.target.closest('[data-searchlink]')) close()
})
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') $('#side').classList.remove('open')
  if (!$('#dialog').open && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault()
    search()
  }
})
document.addEventListener('input', (e) => {
  if (e.target.id === 'searchbox') $('#searchresults').innerHTML = searchHtml(e.target.value)
})
document.addEventListener('submit', async (e) => {
  const f = e.target
  if (f.id !== 'modalform') return
  e.preventDefault()
  const o = new FormData(f),
    submit = f.querySelector('button:not([type=button])')
  if (submit?.disabled) return
  if (submit) submit.disabled = true
  try {
    const dest = await session.submit(o)
    const stored = await save()
    if (!f.isConnected) return
    close()
    if (dest) navigate(dest)
    else render()
    if (stored) toast('已保存。')
  } catch (err) {
    let area = $('.modal-error', f)
    if (!area) {
      area = document.createElement('p')
      area.setAttribute('role', 'alert')
      area.className = 'modal-error danger'
      f.append(area)
    }
    area.textContent = err.message
  } finally {
    if (submit) submit.disabled = false
  }
})
if (!globalThis.studyBlocked) bootStudy()
