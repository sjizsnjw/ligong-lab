// For real bivariate functions, compare equal coordinate increments along the two positive axes.
const AxisCheck = (() => {
  const finite = Number.isFinite
  const show = (n) => (finite(n) ? String(Number(n.toPrecision(7))) : '未定义')
  const span = (s) => (s?.surface && s.xMin <= 0 && s.yMin <= 0 ? Math.min(s.xMax, s.yMax) : 0)
  const defaults = (s) => Object.fromEntries(s.params.map((p) => [p.key, p.value]))
  function compare(scene, values, d) {
    const at = (x, y) => {
      try {
        return Scene.evaluate(scene.surface.expr, { ...values, x, y })
      } catch {
        return null
      }
    }
    const origin = at(0, 0),
      x = at(d, 0),
      y = at(0, d)
    const dx = finite(x) && finite(origin) ? x - origin : null,
      dy = finite(y) && finite(origin) ? y - origin : null
    const ratio =
      finite(dx) &&
      finite(dy) &&
      Math.abs(dx) > 1e-12 * Math.max(Number.MIN_VALUE, Math.abs(origin), Math.abs(x))
        ? dy / dx
        : null
    return { d, origin, x, y, dx, dy, ratio: finite(ratio) ? ratio : null }
  }
  function notices(text, blocks) {
    const surfaces = blocks.filter((b) => span(b.scene) > 0)
    if (surfaces.length !== 1 || !text) return []
    const s = surfaces[0].scene,
      out = []
    for (const phrase of text.replace(/\$/g, '').split(/[。!！\n]/)) {
      if (
        /接近|不是|并非|不一定|是否|不能|不等于|并不|不代表|近似|趋近|极限|小量|局部|很小|导数|梯度|系数是/.test(
          phrase,
        )
      )
        continue
      const claim = phrase.match(
        /([xy])\s*轴?\s*方向.{0,25}(?:下降幅度|上升幅度|温降|变化量|变化幅度).{0,12}(?:是|等于|为)\s*([xy])\s*轴?\s*方向\s*的?\s*([一二两三四五六七八九十]|\d+(?:\.\d+)?)\s*倍/i,
      )
      if (!claim || claim[1].toLowerCase() === claim[2].toLowerCase()) continue
      const k = claim[3] === '两' ? 2 : Number(claim[3]) || '零一二三四五六七八九十'.indexOf(claim[3])
      if (!(k > 0)) continue
      const r = compare(s, defaults(s), span(s) / 2)
      const factor = claim[1].toLowerCase() === 'y' ? r.ratio : r.ratio ? 1 / r.ratio : null
      if (finite(factor) && Math.abs(Math.abs(factor) - k) > Math.max(0.00001, k * 0.001)) {
        out.push(
          '按图中初值，从原点沿两轴各走 ' +
            show(r.d) +
            ' 个坐标单位。x 方向变化量为 ' +
            show(r.dx) +
            '，y 方向为 ' +
            show(r.dy) +
            '。两者的幅度比（' +
            claim[1] +
            ' / ' +
            claim[2] +
            '）约为 ' +
            show(Math.abs(factor)) +
            '，不能据此说始终是 ' +
            k +
            ' 倍。可在图下拖动距离复核。',
        )
      }
    }
    return out
  }
  function mount(container, s, initial, opened, onChange) {
    const max = span(s)
    if (!(max > 0) || !finite(max)) return
    let values = initial?.values || defaults(s),
      d = finite(initial?.section?.d) ? Math.min(max, Math.max(0, initial.section.d)) : max / 2
    const box = document.createElement('details')
    box.className = 'axis-check'
    box.innerHTML = `<summary>比较两条轴向截线</summary>
   <p class="sub">固定当前参数，从原点沿 x 和 y 正方向分别取相同的坐标增量。两轴单位一致时，可解释为等距离。</p>
   <div class="slice-values"></div>
   <label>离原点的坐标增量 d　<output></output>
   <input type="range" min="0" max="1000" aria-label="轴向比较距离"></label>
   <p class="sub slice-note"></p>`
    container.append(box)
    const slider = $('input', box),
      output = $('output', box),
      rows = $('.slice-values', box),
      note = $('.slice-note', box)
    box.open = initial?.section?.open ?? opened
    let result
    function draw() {
      slider.value = String(Math.round((d / max) * 1000))
      output.textContent = show(d)
      if (!box.open) return
      const r = compare(s, values, d)
      result = r
      const magnitude = Math.max(Math.abs(r.dx || 0), Math.abs(r.dy || 0)) || 1
      const bar = (label, v, delta) =>
        `<div><b>${label}</b><span>${show(v)}</span><span>Δz = ${show(delta)}</span></div><div class="slice-scale"><i style="width:${(100 * Math.abs(delta || 0)) / magnitude}%"></i></div>`
      rows.innerHTML = bar('z(d, 0)', r.x, r.dx) + bar('z(0, d)', r.y, r.dy)
      note.textContent =
        '原点值 ' + show(r.origin) + '　·　Δzᵧ / Δzₓ = ' + show(r.ratio) + '。条长按变化量的绝对值比较。'
    }
    slider.oninput = () => {
      d = (max * Number(slider.value)) / 1000
      draw()
      onChange?.()
    }
    box.ontoggle = () => {
      draw()
      if (box.isConnected) onChange?.()
    }
    draw()
    return {
      update(lab, recover = false) {
        values = lab.values || values
        if (recover && finite(lab.section?.d)) {
          d = Math.min(max, Math.max(0, lab.section.d))
          box.open = lab.section.open === true
        }
        draw()
      },
      read: () => (box.open ? { ...result, open: true } : { d, open: false }),
    }
  }
  return { mount, notices, compare }
})()
