// Build a portable lesson with the same numerical runtime. No credentials, raw files, private notes or answer history.
async function exportLesson(space, run, returnOnly = false) {
  const read = async (path) => {
    const r = await fetch(path, { mode: 'same-origin', redirect: 'error' })
    if (!r.ok) throw Error('未能载入本地讲义组件。')
    return r.text()
  }
  const snap = structuredClone(run.lesson)
  const ui = {}
  for (const [i, b] of snap.blocks.entries()) {
    const live = run.ui[i] || {}
    if (b.kind === 'plot') {
      if (live.custom) b.scene = structuredClone(live.custom)
      if (b.columns?.length) {
        const measured = ChartCheck.prepare(b, run.sources)
        b.scene = measured.scene
        b.boundNotes = measured.notes
        delete b.columns
      }
      if (live.lab) ui[i] = { lab: live.lab }
    }
    if (b.kind === 'flow' && live.node) ui[i] = { node: live.node }
  }
  const slim = {
    lesson: snap,
    ui,
    sources: run.sources.map(({ id, label }) => ({ id, label })),
    model: run.metadata.model,
  }
  const [styles, scripts, fontCss] = await Promise.all([
    Promise.all(
      ['style.css', 'study.css', 'studio.css', 'scene.css', 'flow.css', 'lesson-flow.css'].map(read),
    ),
    Promise.all(
      [
        'vendor/katex/katex.min.js',
        'scene.js',
        'flow.js',
        'chart-check.js',
        'axis.js',
        'audit.js',
        'progress.js',
        'classroom.js',
        'standalone.js',
      ].map(read),
    ),
    read('vendor/katex/katex.min.css'),
  ])
  const names = [...new Set([...fontCss.matchAll(/fonts\/[A-Za-z0-9_-]+\.woff2/g)].map((m) => m[0]))]
  let css = fontCss.replace(/,url\(fonts\/[^)]+\.(?:woff|ttf)\) format\("[^"]+"\)/g, '')
  await Promise.all(
    names.map(async (name) => {
      const r = await fetch('vendor/katex/' + name, { mode: 'same-origin' })
      if (!r.ok) throw Error('字体载入失败。')
      const bytes = new Uint8Array(await r.arrayBuffer())
      let binary = ''
      for (let i = 0; i < bytes.length; i += 10000)
        binary += String.fromCharCode(...bytes.subarray(i, i + 10000))
      css = css.replaceAll(name, 'data:font/woff2;base64,' + btoa(binary))
    }),
  )
  const nonce = uid().replace(/-/g, '')
  const json = JSON.stringify(slim).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026')
  const html = `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; font-src data:; img-src data: blob:; form-action 'none'; base-uri 'none'">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(snap.title)} · 理工研习室</title>
<style>${css}${styles.join('\n')}
main{max-width:1010px}.unit-tools,[data-reader=critique],[data-reader=fix],.snapshots{display:none!important}.hero{min-height:0;background:linear-gradient(120deg,#0e3538,#08766b)}.hero p{margin:0;color:white}.hero small{color:#e5faf5}.ref{cursor:help}footer{margin:26px 0;color:var(--muted)}
@media print{.lesson-block{break-inside:avoid}.sc-tools,.btn,#toggle{display:none}body{background:white}}</style></head><body>
<main><section class="hero"><div><p>理工研习室　/　离线互动讲义</p><small>${esc(run.metadata.model)} · 可拖动参数和独立练习，关闭文件后不保存作答。</small></div></section>
<section id="lecture"></section><footer><details><summary>引用与组件许可</summary><div id="refnames"></div><p>KaTeX · MIT</p><pre>${esc(await read('vendor/katex/license.txt'))}</pre></details></footer></main>
<script type="application/json" id="lesson-data">${json}</script>
${scripts.map((js) => '<script nonce="' + nonce + '">' + js.replace(/<\/script/gi, '<\\/script') + '\n</script>').join('\n')}
</body></html>`
  if (returnOnly) return html
  download(
    new Blob([html], { type: 'text/html;charset=utf-8' }),
    '理工研习室-' + snap.title.replace(/[\\/:?*"<>|]/g, '_').slice(0, 55) + '.html',
  )
  toast('已导出离线互动讲义，包含模型讲解、数据图与来源名称。')
}
