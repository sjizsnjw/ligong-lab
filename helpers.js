const $ = (s, root = document) => root.querySelector(s)
const esc = (x) =>
  String(x ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  )
const icons = {
  home: 'M3 10l9-7 9 7v10H3z M9 20v-7h6v7',
  book: 'M3 4h7l2 2 2-2h7v15h-7l-2 2-2-2H3z M12 6v15',
  folder: 'M3 6h7l2 2h9v12H3z',
  sigma: 'M19 4H5l8 8-8 8h14',
  pulse: 'M3 12h4l3-8 4 16 3-8h4',
  wave: 'M3 12c3-12 6-12 9 0s6 12 9 0',
  grid: 'M4 4h16v16H4z M4 12h16 M12 4v16',
  nodes: 'M6 6l12 4-6 9-6-13 M4 4h4v4H4z M16 8h4v4h-4z M10 17h4v4h-4z',
  layers: 'M3 8l9-5 9 5-9 5z M3 12l9 5 9-5 M3 16l9 5 9-5',
  orbit: 'M12 2v20 M2 12h20 M5 5l14 14 M5 19L19 5',
  bars: 'M4 20V10h3v10 M10 20V4h3v16 M16 20v-8h3v8',
  radio: 'M12 12v9 M8 21h8 M8 7a6 6 0 000 8 M16 7a6 6 0 010 8 M5 4a10 10 0 000 14 M19 4a10 10 0 010 14',
  code: 'M8 6l-5 6 5 6 M16 6l5 6-5 6 M14 4l-4 16',
  check: 'M4 12l5 5L20 6',
  wrong: 'M5 5l14 14 M19 5L5 19',
  clock: 'M12 3a9 9 0 100 18 9 9 0 000-18z M12 7v5l3 3',
  exam: 'M5 3h14v18H5z M8 8h8 M8 12h8 M8 16h4',
  flask: 'M9 3h6 M10 3v7L5 19q0 2 2 2h10q2 0 2-2l-5-9V3 M8 15h8',
  calendar: 'M3 6h18v15H3z M3 10h18 M7 3v5 M17 3v5',
  search: 'M10 3a7 7 0 100 14 7 7 0 000-14z M15 15l5 5',
  sun: 'M12 8a4 4 0 100 8 4 4 0 000-8z M12 2v3m0 14v3M2 12h3m14 0h3M5 5l2 2m10 10l2 2M5 19l2-2M17 7l2-2',
  moon: 'M20 15A9 9 0 019 4a9 9 0 1011 11z',
  plus: 'M4 12h16M12 4v16',
  menu: 'M4 6h16M4 12h16M4 18h16',
  settings: 'M4 6h16M4 12h16M4 18h16 M8 4v4M16 10v4M9 16v4',
  user: 'M12 4a4 4 0 100 8 4 4 0 000-8z M4 21c0-8 16-8 16 0',
}
function ico(id) {
  return (
    '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="' +
    (icons[id] || icons.book) +
    '"/></svg>'
  )
}
const button = (label, action, cls = '', icon = '') =>
  '<button type="button" class="btn ' +
  cls +
  '" data-act="' +
  esc(action) +
  '">' +
  (icon ? ico(icon) : '') +
  esc(label) +
  '</button>'
const options = (arr, val = '') =>
  arr.map((s) => '<option ' + (s === val ? 'selected' : '') + '>' + esc(s) + '</option>').join('')
const title = (name, caption = '', actions = '') =>
  '<div class="row lead"><div><h1>' +
  esc(name) +
  '</h1>' +
  (caption ? '<p class="sub">' + esc(caption) + '</p>' : '') +
  '</div><div class="actions">' +
  actions +
  '</div></div>'

const field = (label, name, value = '', type = 'text', req = false) =>
  '<label>' +
  label +
  '<input name="' +
  name +
  '" type="' +
  type +
  '" ' +
  (req ? 'required' : '') +
  ' value="' +
  esc(value) +
  '"></label>'
const area = (label, name, value = '') =>
  '<label>' + label + '<textarea name="' + name + '">' + esc(value) + '</textarea></label>'
const select = (label, name, arr, v) =>
  '<label>' + label + '<select name="' + name + '">' + options(arr, v) + '</select></label>'

function modal(label, body, submit, extra = '') {
  const d = $('#dialog')
  d.innerHTML =
    '<div class="row"><h2>' +
    esc(label) +
    '</h2>' +
    button('关闭', 'close') +
    '</div>' +
    (submit
      ? '<form id="modalform">' +
        body +
        '<div class="actions"><button class="btn primary">保存</button>' +
        extra +
        '</div></form>'
      : body)
  session.submit = submit
  if (!d.open) d.showModal()
  d.scrollTop = 0
  d.querySelector('input:not([type=hidden]),textarea')?.focus({ preventScroll: true })
}
const close = () => $('#dialog').close()

function download(blob, name) {
  const url = URL.createObjectURL(blob),
    a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}

function highlight(s) {
  return esc(s).replace(
    /\b(def|return|class|if|else|for|while|import|from|function|end|int|float|void|double|include|const|True|False)\b/g,
    '<span class="codekw">$1</span>',
  )
}
function heroArt() {
  const pts = []
  for (let j = 0; j < 14; j++) {
    const line = []
    for (let i = 0; i <= 75; i++) {
      const x = i * 9.4,
        amp = 32 + 13 * Math.cos(i * 0.065)
      line.push([x, 95 + j * 6 + amp * Math.sin(i * 0.134 + j * 0.18) * (0.38 + i / 110)])
    }
    pts.push(
      '<polyline fill="none" stroke="#65c8b4" opacity="' +
        (0.17 + j * 0.021) +
        '" stroke-width=".8" points="' +
        line.map((p) => p.join(',')).join(' ') +
        '"/>',
    )
  }
  return (
    '<svg class="art" aria-hidden="true" viewBox="0 0 710 200" preserveAspectRatio="xMidYMid slice"><defs><pattern id="grid" width="25" height="25" patternUnits="userSpaceOnUse"><path d="M25 0H0V25" fill="none" stroke="#3f7777" stroke-opacity=".4"/></pattern><radialGradient id="glow"><stop stop-color="#267c70"/><stop offset="1" stop-color="#0e3538"/></radialGradient></defs><rect width="710" height="200" fill="url(#glow)"/><rect width="710" height="200" fill="url(#grid)"/>' +
    pts.join('') +
    '<g stroke="#9be5d8" stroke-width="1" opacity=".65"><path d="M518 29v16m-8-8h16M642 134v14m-7-7h14M381 58v10m-5-5h10"/><circle cx="482" cy="119" r="5" fill="none"/><circle cx="582" cy="72" r="3" fill="none"/></g></svg>'
  )
}
