// Local directed graph renderer. Labels are always text nodes. Model data
// cannot choose DOM attributes, CSS, links, path commands or event handlers.
;(function (root) {
  'use strict'
  let serial = 0
  const instances = new WeakMap()
  const txt = (x, n) => (typeof x === 'string' ? x.trim().slice(0, n) : '')
  const number = (i) => String(i + 1).padStart(2, '0')
  const html = (tag, cls, parent, text) => {
    const element = document.createElement(tag)
    if (cls) element.className = cls
    if (text != null) element.textContent = text
    if (parent) parent.append(element)
    return element
  }
  function button(parent, label, cls, fn) {
    const b = html('button', cls, parent, label)
    b.type = 'button'
    b.addEventListener('click', fn)
    return b
  }
  function svg(tag, parent, attrs) {
    const e = document.createElementNS('http://www.w3.org/2000/svg', tag)
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v)
    parent.append(e)
    return e
  }
  function graph(input) {
    const nodes = (Array.isArray(input?.nodes) ? input.nodes : []).slice(0, 18).map((node, i) => ({
      i,
      label: txt(node?.label, 70) || '节点 ' + number(i),
      detail: txt(node?.detail, 900),
      into: [],
      out: [],
      rank: 0,
      visiting: false,
      seen: false,
    }))
    const edges = []
    const valid = (i) => Number.isInteger(i) && i >= 0 && i < nodes.length
    for (const item of (Array.isArray(input?.edges) ? input.edges : []).slice(0, 48)) {
      if (!Array.isArray(item) || !valid(item[0]) || !valid(item[1])) continue
      const e = { from: nodes[item[0]], to: nodes[item[1]], label: txt(item[2], 64) }
      edges.push(e)
      e.from.out.push(e)
      e.to.into.push(e)
    }
    // Removing only DFS back edges for ranking preserves cycles for display
    // and navigation. Longest-path ranks avoid reversing dependency arrows.
    const order = []
    function visit(n) {
      if (n.seen) return
      n.seen = true
      n.visiting = true
      for (const e of n.out) {
        if (e.to.visiting) e.back = true
        else visit(e.to)
      }
      n.visiting = false
      order.push(n)
    }
    nodes.filter((n) => !n.into.length).forEach(visit)
    nodes.forEach(visit)
    for (const n of order.reverse())
      for (const e of n.out) {
        if (!e.back) e.to.rank = Math.max(e.to.rank, n.rank + 1)
      }
    const rows = []
    nodes.forEach((n) => (rows[n.rank] ??= []).push(n))
    return { nodes, edges, rows, valid }
  }
  function shortest(start, target) {
    const queue = [[start, []]],
      seen = new Set([start])
    for (const [node, path] of queue) {
      if (node === target) return path
      for (const e of node.out) {
        if (seen.has(e.to)) continue
        seen.add(e.to)
        queue.push([e.to, [...path, e]])
      }
    }
    return null
  }
  // Allocate independent channels for overlapping horizontal spans. A wire
  // skipping a layer or returning to an earlier node travels beside the graph.
  function channel(lanes, a, b) {
    const lo = Math.min(a, b) - 6,
      hi = Math.max(a, b) + 6
    let i = lanes.findIndex((l) => l.every(([x, y]) => lo > y || hi < x))
    if (i < 0) {
      i = lanes.length
      lanes.push([])
    }
    lanes[i].push([lo, hi])
    return i
  }
  function path(points) {
    const pts = points.filter(([x, y], i) => i === 0 || x !== points[i - 1][0] || y !== points[i - 1][1])
    const rounded = (p, q) =>
      p.map((v, k) => v + Math.sign(q[k] - v) * Math.min(8, Math.abs(q[k] - v) / 2)).join(' ')
    let d = 'M ' + pts[0].join(' ')
    for (let i = 1; i < pts.length - 1; i++) {
      const p = pts[i]
      d += ' L ' + rounded(p, pts[i - 1]) + ' Q ' + p.join(' ') + ' ' + rounded(p, pts[i + 1])
    }
    return d + ' L ' + pts.at(-1).join(' ')
  }
  function mount(container, input, initialIndex = 0, onChange) {
    instances.get(container)?.destroy()
    const { nodes, edges, rows, valid } = graph(input)
    const shell = html('section', 'lg-flow')
    shell.setAttribute('aria-label', '可交互有向图')
    container.replaceChildren(shell)
    if (!nodes.length) {
      html('p', 'sub', shell, '这张图缺少有效节点。请补充节点名称和方向。')
      return { read: () => -1, destroy: () => shell.remove() }
    }
    const uid = 'lg-flow-' + ++serial,
      first = nodes.find((n) => !n.into.length) || nodes[0]
    let current = nodes[valid(initialIndex) ? initialIndex : 0],
      trail = [{ node: current }],
      playing = false,
      timer,
      disposed = false,
      frame = 0,
      width = 0
    const heading = html('div', 'fg-head', shell)
    const status = html('span', 'fg-status', heading)
    const tools = html('div', 'fg-tools', heading)
    const prev = button(tools, '上一步', 'fg-prev', () => goBack(trail.length - 2))
    const next = button(tools, '下一步', 'fg-next', () => advance(false))
    const play = button(tools, '自动演示', 'fg-play', () => {
      if (playing) {
        pause()
        return
      }
      playing = true
      play.textContent = '暂停演示'
      play.setAttribute('aria-pressed', 'true')
      advance(true)
    })
    play.setAttribute('aria-pressed', 'false')
    button(tools, '回起点', 'fg-home', () => {
      pause()
      trail = [{ node: first }]
      refresh(true)
    })
    const viewport = html('div', 'fg-window', shell)
    viewport.setAttribute('role', 'group')
    viewport.setAttribute('aria-label', '流程图，方向键切换节点，回车查看')
    const board = html('div', 'fg-board', viewport)
    const canvas = svg('svg', board, { 'aria-hidden': 'true', class: 'fg-connectors' })
    const defs = svg('defs', canvas, {})
    for (const state of ['idle', 'option', 'visited']) {
      const marker = svg('marker', defs, {
        id: uid + '-' + state,
        markerWidth: 8,
        markerHeight: 9,
        refX: 8,
        refY: 4.5,
        markerUnits: 'userSpaceOnUse',
        orient: 'auto',
      })
      svg('path', marker, { d: 'M0,0 L8,4.5 L0,9 Z', class: 'fg-tip fg-' + state })
    }
    for (const e of edges) {
      e.line = svg('path', canvas, { class: 'fg-wire', fill: 'none' })
      if (e.label) {
        e.badge = button(board, e.label, 'fg-label', () => select(e.from, e))
        e.badge.title = e.label
        e.badge.setAttribute('aria-label', e.from.label + ' → ' + e.to.label + '，' + e.label)
        e.badge.tabIndex = -1 // Every action also has a full-size keyboard button below.
      }
    }
    const cards = nodes.map((n) => {
      const card = button(board, '', 'fg-node', () => select(n))
      card.title = n.label
      card.dataset.index = String(n.i)
      html('span', 'fg-num', card, number(n.i))
      html('span', 'fg-name', card, n.label)
      card.addEventListener('keydown', (event) => {
        const to = {
          ArrowUp: n.i - 1,
          ArrowLeft: n.i - 1,
          ArrowDown: n.i + 1,
          ArrowRight: n.i + 1,
          Home: 0,
          End: nodes.length - 1,
        }
        if (!Object.hasOwn(to, event.key)) return
        event.preventDefault()
        const index = (to[event.key] + nodes.length) % nodes.length
        cards[index].focus({ preventScroll: true })
        reveal(nodes[index])
      })
      return card
    })
    const pathBar = html('div', 'fg-trail', shell)
    const details = html('section', 'fg-info', shell)
    const explanation = html('div', 'fg-copy', details)
    explanation.setAttribute('aria-live', 'polite')
    explanation.setAttribute('aria-atomic', 'true')
    const choices = html('div', 'fg-choices', details)
    function reveal(n) {
      const card = cards[n.i],
        pad = 20
      if (!width) return
      const x = card.offsetLeft,
        y = card.offsetTop
      if (x < viewport.scrollLeft + pad || x + card.offsetWidth > viewport.scrollLeft + width - pad)
        viewport.scrollLeft = x + (card.offsetWidth - width) / 2
      if (
        y < viewport.scrollTop + pad ||
        y + card.offsetHeight > viewport.scrollTop + viewport.clientHeight - pad
      )
        viewport.scrollTop = y + (card.offsetHeight - viewport.clientHeight) / 2
    }
    function layout() {
      if (disposed || !viewport.clientWidth) return
      width = viewport.clientWidth
      const gap = 19
      const layers = edges.length ? rows : []
      if (!edges.length) {
        const cols = Math.max(1, Math.floor(width / 165))
        for (let i = 0; i < nodes.length; i += cols) layers.push(nodes.slice(i, i + cols))
      }
      const columns = Math.max(...layers.map((r) => r.length))
      const gutters = []
      for (const e of edges) {
        const a = e.from.rank,
          b = e.to.rank
        if (a + 1 !== b) e.lane = channel(gutters, a * 20 + 10, b * 20 - 10)
      }
      const right = gutters.length ? 25 + (gutters.length - 1) * 15 : 0
      const cardW = Math.max(
        118,
        Math.min(columns > 1 ? 194 : 255, Math.floor((width - 36 - right - (columns - 1) * gap) / columns)),
      )
      const w = Math.max(width, columns * cardW + (columns - 1) * gap + 36 + right)
      const lanes = Array.from({ length: layers.length + 1 }, () => [])
      layers.forEach((row, r) => {
        row.forEach((n, i) => {
          n.x = (w - right) / 2 + (i - (row.length - 1) / 2) * (cardW + gap)
          n.rank = r
          const style = cards[n.i].style
          style.left = n.x - cardW / 2 + 'px'
          style.width = cardW + 'px'
        })
      })
      const port = (n, list, e) =>
        n.x + (list.indexOf(e) - (list.length - 1) / 2) * Math.min(27, (cardW - 24) / list.length)
      for (const e of edges) {
        const a = e.from.rank,
          b = e.to.rank
        e.x = port(e.from, e.from.out, e)
        e.end = port(e.to, e.to.into, e)
        const x = e.lane == null ? e.end : w - right + 9 + e.lane * 15
        e.side = x
        e.cx = Math.max(76, Math.min(w - 76, (e.x + x) / 2))
        const radius = e.label ? Math.min(70, 10 + 7 * e.label.length) : 0
        e.track = channel(lanes[a + 1], Math.min(e.x, x, e.cx - radius), Math.max(e.x, x, e.cx + radius))
        if (e.lane != null) e.inTrack = channel(lanes[b], x, e.end)
      }
      // Batch all card measurements after setting widths.
      const heights = cards.map((card) => card.offsetHeight)
      const trackY = []
      let y = 3
      for (let r = 0; r <= layers.length; r++) {
        trackY.push(y + 29)
        y += lanes[r].length ? 28 + lanes[r].length * 29 : 16
        if (r === layers.length) break
        const height = Math.max(...layers[r].map((n) => heights[n.i]))
        for (const n of layers[r]) {
          const h = heights[n.i]
          n.top = Math.round(y + (height - h) / 2)
          n.bottom = n.top + h
          cards[n.i].style.top = n.top + 'px'
        }
        y += height
      }
      board.style.width = w + 'px'
      board.style.height = y + 4 + 'px'
      canvas.setAttribute('viewBox', '0 0 ' + w + ' ' + (y + 4))
      for (const e of edges) {
        const sy = trackY[e.from.rank + 1] + e.track * 29
        const ty = e.lane == null ? sy : trackY[e.to.rank] + e.inTrack * 29
        const pts = [
          [e.x, e.from.bottom],
          [e.x, sy],
          [e.side, sy],
          [e.side, ty],
          [e.end, ty],
          [e.end, e.to.top - 1],
        ]
        e.line.setAttribute('d', path(pts))
        if (e.badge) {
          e.badge.style.left = e.cx + 'px'
          e.badge.style.top = sy + 'px'
        }
      }
      status.textContent =
        nodes.length +
        ' 个节点 · ' +
        edges.length +
        ' 条连接' +
        (viewport.scrollWidth > width + 2
          ? ' · 可左右滑动'
          : viewport.scrollHeight > viewport.clientHeight + 2
            ? ' · 可上下滚动'
            : '')
      reveal(current)
    }
    function pause() {
      playing = false
      clearTimeout(timer)
      play.textContent = '自动演示'
      play.setAttribute('aria-pressed', 'false')
    }
    function goBack(index) {
      pause()
      if (index < 0) return
      trail = trail.slice(0, index + 1)
      refresh(true)
    }
    function select(target, arrow) {
      pause()
      const route = shortest(current, target)
      if (!route) trail = [{ node: target }]
      else for (const e of route) trail.push({ node: e.to, edge: e })
      if (arrow) trail.push({ node: arrow.to, edge: arrow })
      refresh(true)
    }
    function advance(auto) {
      if (!auto) pause()
      if (current.out.length !== 1) {
        pause()
        if (!edges.length && current.i < nodes.length - 1) select(nodes[current.i + 1])
        else if (current.out.length > 1) choices.querySelector('button')?.focus()
        return
      }
      const e = current.out[0]
      const repeated = trail.some((t) => t.node === e.to)
      trail.push({ node: e.to, edge: e })
      refresh(true)
      if (!auto || disposed || repeated || current.out.length !== 1) {
        pause()
        return
      }
      timer = setTimeout(() => {
        if (shell.isConnected) advance(true)
        else destroy()
      }, 1750)
    }
    function refresh(notify) {
      if (disposed) return
      if (trail.length > 120) {
        trail = trail.slice(-120)
        trail[0] = { node: trail[0].node }
      }
      current = trail.at(-1).node
      const visited = new Set(trail.map((t) => t.node)),
        taken = new Set(trail.map((t) => t.edge))
      prev.disabled = trail.length === 1
      next.textContent = !edges.length ? '下个节点' : current.out.length > 1 ? '选择分支' : '下一步'
      next.disabled = edges.length ? !current.out.length : current.i === nodes.length - 1
      play.hidden = !edges.length
      play.disabled = current.out.length !== 1
      for (const n of nodes) {
        const card = cards[n.i]
        card.tabIndex = n === current ? 0 : -1
        card.setAttribute('aria-current', n === current ? 'step' : 'false')
        card.classList.toggle('fg-seen', visited.has(n))
        card.classList.toggle(
          'fg-option',
          current.out.some((e) => e.to === n),
        )
      }
      for (const e of edges) {
        const state = taken.has(e) ? 'visited' : e.from === current ? 'option' : 'idle'
        e.line.setAttribute('class', 'fg-wire fg-' + state)
        e.line.setAttribute('marker-end', 'url(#' + uid + '-' + state + ')')
        if (e.badge) e.badge.className = 'fg-label fg-' + state
        if (state !== 'idle') canvas.append(e.line)
      }
      pathBar.replaceChildren()
      if (trail.length > 1) {
        html('span', '', pathBar, trail.length > 7 ? '已走路径 …' : '已走路径')
        const start = Math.max(0, trail.length - 7)
        trail.slice(start).forEach(({ node }, i) => {
          if (i) html('span', '', pathBar, '→')
          const b = button(pathBar, number(node.i), 'fg-crumb', () => goBack(start + i))
          b.title = node.label
          b.setAttribute('aria-label', '回到 ' + node.label)
        })
      }
      pathBar.hidden = trail.length < 2
      explanation.replaceChildren()
      choices.replaceChildren()
      const arriving = trail.at(-1).edge
      if (arriving?.label)
        html(
          'div',
          'fg-incoming',
          explanation,
          number(arriving.from.i) + ' → ' + number(current.i) + ' · ' + arriving.label,
        )
      html('h3', '', explanation, number(current.i) + '　' + current.label)
      if (current.detail) html('p', '', explanation, current.detail)
      if (current.out.length) {
        html('span', 'fg-caption', choices, current.out.length > 1 ? '下一步 · 选择分支' : '下一步')
        for (const e of current.out) {
          const b = button(choices, '', 'fg-choice', () => select(e.from, e))
          if (e.label) html('span', '', b, e.label)
          html('strong', '', b, (visited.has(e.to) ? '↩ ' : '→ ') + number(e.to.i) + ' ' + e.to.label)
        }
      } else if (edges.length) html('span', 'fg-caption', choices, '到达终点，可以回退或点选其他节点。')
      reveal(current)
      if (notify && typeof onChange === 'function') onChange(current.i)
    }
    const observer = new ResizeObserver(() => {
      if (width !== viewport.clientWidth) {
        cancelAnimationFrame(frame)
        frame = requestAnimationFrame(layout)
      }
    })
    function destroy() {
      if (disposed) return
      disposed = true
      pause()
      observer.disconnect()
      cancelAnimationFrame(frame)
      shell.remove()
      instances.delete(container)
    }
    observer.observe(viewport)
    const instance = { read: () => current.i, destroy }
    instances.set(container, instance)
    refresh(false)
    layout()
    return instance
  }
  root.Flow = { mount }
})(window)
