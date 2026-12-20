// Runtime for an exported HTML file. No network connections or persistent state.
const $ = (q, root = document) => root.querySelector(q)
const esc = (v) =>
  String(v ?? '').replace(
    /[&<>"']/g,
    (t) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[t],
  )
const highlight = esc
const localDay = (d = new Date()) =>
  new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai' }).format(new Date(d))
const stamp = (d) => new Date(d).toLocaleString('zh-CN')
const uid = () => crypto.randomUUID?.() || Math.random().toString(36).slice(2)
const book = JSON.parse($('#lesson-data').textContent)
book.standalone = true
$('#lecture').innerHTML = Classroom.render(book, true)
$('#refnames').innerHTML = book.sources.map((s) => '<p>' + esc(s.id + ' · ' + s.label) + '</p>').join('')
for (const el of document.querySelectorAll('[data-b]')) {
  const i = +el.dataset.b
  Classroom.mount(el, book.lesson.blocks[i], i, book, {
    source: (id) => {
      const ref = book.sources.find((s) => s.id === id)
      if (ref) {
        const row = $('#refnames').parentElement
        row.open = true
        row.scrollIntoView({ block: 'nearest' })
      }
    },
  })
}
