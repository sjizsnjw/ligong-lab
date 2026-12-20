// Normalization and non-destructive reconciliation of material-driven study histories.
const StudyBook = (() => {
  const object = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)
  const string = (v, n) => typeof v === 'string' && v.length <= n
  const text = (v, n) => v == null || string(v, n)
  const validDate = (v) => typeof v === 'string' && Number.isFinite(Date.parse(v))
  const date = (v) => v == null || /^\d{4}-\d{2}-\d{2}$/.test(v)
  const integer = (n) => Number.isSafeInteger(n) && n >= 0
  const unique = (items) =>
    Array.isArray(items) &&
    items.every((t) => object(t) && idOK(t.id)) &&
    items.length === new Set(items.map((t) => t.id)).size
  // Preview controls are temporary. The only values that may make it to
  // the final lesson are the selected node and the actual graph readings.
  function fromPreview(initial, ui, final) {
    const choices = new Map(),
      output = {}
    function identity(b) {
      if (b.kind === 'plot') return JSON.stringify(['plot', b.title, b.scene, b.columns])
      if (b.kind === 'flow') return JSON.stringify(['flow', b.title, b.nodes, b.edges])
      return null
    }
    for (const [i, block] of initial.entries()) {
      const key = identity(block)
      if (key === null) continue
      if (!choices.has(key)) choices.set(key, [])
      choices.get(key).push(ui[i])
    }
    for (const [i, b] of final.entries()) {
      const old = choices.get(identity(b))?.shift()
      if (!old) continue
      if (b.kind === 'plot' && old.lab) output[i] = { lab: structuredClone(old.lab) }
      if (b.kind === 'flow' && integer(old.node) && old.node < b.nodes.length) output[i] = { node: old.node }
    }
    return output
  }
  function demand(c, nested = false) {
    return (
      object(c) &&
      (!c.prior || idOK(c.prior)) &&
      string(c.question, 2400) &&
      string(c.profile, 500) &&
      text(c.preferences, 30000) &&
      ['auto', 'full'].includes(c.scope) &&
      (c.context == null || typeof c.context === 'boolean') &&
      (c.limit == null || [3000, 6000, 10000, 16000].includes(c.limit)) &&
      (c.mode == null || ['study', 'experiment'].includes(c.mode)) &&
      text(c.course, 200) &&
      text(c.chapter, 400) &&
      (!c.slotId || idOK(c.slotId)) &&
      (!c.planDate || Strategy.dayOK(c.planDate)) &&
      (c.drafts == null ||
        (!nested && Array.isArray(c.drafts) && c.drafts.every((v) => demand(v, true) && !v.id && !v.runs))) &&
      unique(c.selection) &&
      c.selection.length <= (c.course?50:10) &&
      c.selection.every((v) => text(v.range, 2000) && text(v.pictures, 2000))
    )
  }
  const composer = (c, mode) =>
    demand(c) &&
    !c.id &&
    !c.runs &&
    (!mode || [c, ...(c.drafts || [])].every((d) => d.mode == null || d.mode === mode))
  const hasInput = (c) =>
    !!(
      c.question ||
      c.profile ||
      c.selection.length ||
      c.prior ||
      c.slotId ||
      c.course ||
      c.chapter ||
      c.planDate
    )
  // A draft has no generated runs of its own. Never duplicate entire lessons
  // or recursively nest previous drafts when reconciling different devices.
  function input(c) {
    const keys = [
      'question',
      'profile',
      'preferences',
      'selection',
      'scope',
      'context',
      'prior',
      'limit',
      'mode',
      'course',
      'chapter',
      'slotId',
      'planDate',
      'focus',
    ]
    return Object.fromEntries(keys.filter((k) => c[k] != null).map((k) => [k, c[k]]))
  }
  function mergeDrafts(here, there) {
    // For an existing room the caller takes only this merged draft list.
    // Cloning the room, including its potentially large history, is wasteful.
    const result = structuredClone(here.id ? input(here) : here)
    const drafts = [...(here.drafts || []), ...(there.drafts || [])]
    if (
      !here.id &&
      !hasInput(here) &&
      !hasInput(there) &&
      !here.limit &&
      here.scope === 'auto' &&
      here.context !== false
    ) {
      Object.assign(result, input(there))
    } else if (hasInput(there) && !PlanStore.same(input(here), input(there))) {
      if (!here.id && !hasInput(here)) Object.assign(result, input(there))
      else drafts.push(input(there))
    }
    if (drafts.length) {
      result.drafts = []
      const current = input(result)
      for (const d of drafts)
        if (!PlanStore.same(current, d) && !result.drafts.some((x) => PlanStore.same(x, d)))
          result.drafts.push(d)
    }
    return result
  }
  function remap(y, docs, slots, spaces) {
    const seen = new Set()
    for (const s of [y.composer, y.labComposer, ...y.spaces]) {
      for (const d of [s, ...(s.drafts || [])]) {
        if (slots?.has(d.slotId)) d.slotId = slots.get(d.slotId)
        if (spaces?.has(d.prior)) d.prior = spaces.get(d.prior)
        for (const x of d.selection) {
          if (!seen.has(x) && docs.has(x.id)) x.id = docs.get(x.id)
          seen.add(x)
        }
      }
      for (const r of s.runs || [])
        for (const src of r.sources) {
          if (!seen.has(src) && docs.has(src.sourceId)) src.sourceId = docs.get(src.sourceId)
          seen.add(src)
        }
    }
    for (const key of ['lastSpace', 'lastExperiment', 'lastLab'])
      if (spaces?.has(y[key])) y[key] = spaces.get(y[key])
  }
  function values(v) {
    return (
      v == null ||
      (object(v) &&
        Object.entries(v).every(([key, n]) => key.length <= 200 && (n === null || Number.isFinite(n))))
    )
  }
  function sample(v) {
    return (
      object(v) &&
      values(v.values) &&
      values(v.probe) &&
      values(v.metrics) &&
      (!v.samples ||
        (Array.isArray(v.samples) &&
          v.samples.length <= 128 &&
          v.samples.every(
            (s) =>
              object(s) && string(s.label, 500) && [s.x, s.y].every((n) => n === null || Number.isFinite(n)),
          ))) &&
      (!v.vectors ||
        (Array.isArray(v.vectors) &&
          v.vectors.length <= 128 &&
          v.vectors.every(
            (s) =>
              object(s) &&
              string(s.label, 500) &&
              [s.u, s.v, s.magnitude].every((n) => n === null || Number.isFinite(n)),
          ))) &&
      (!v.view ||
        (object(v.view) &&
          ['heatmap', 'surface'].includes(v.view.mode) &&
          Object.entries(v.view).every(([key, n]) => key === 'mode' || Number.isFinite(n))))
    )
  }
  function validPrediction(p) {
    return (
      object(p) &&
      ['control', 'measure'].every((k) => string(p[k], 700)) &&
      text(p.unit, 160) &&
      text(p.why, 800) &&
      ['from', 'to', 'start', 'end'].every((k) => Number.isFinite(p[k])) &&
      [-1, 0, 1].includes(p.guess) &&
      (p.estimate == null || Number.isFinite(p.estimate))
    )
  }
  function state(u) {
    return (
      object(u) &&
      text(u.draft, 3000) &&
      text(u.work, 1500) &&
      date(u.next) &&
      (u.helpAt == null || validDate(u.helpAt)) &&
      (u.step == null || integer(u.step)) &&
      (u.node == null || integer(u.node)) &&
      (u.streak == null || integer(u.streak)) &&
      text(u.experimentNote, 1200) &&
      (!u.lab || sample(u.lab)) &&
      (!u.shots ||
        (Array.isArray(u.shots) &&
          u.shots.every(
            (p) =>
              validDate(p?.at) &&
              sample(p.lab) &&
              text(p.note, 1200) &&
              (!p.prediction || validPrediction(p.prediction)) &&
              (!p.custom ||
                (object(p.custom) && Array.isArray(p.custom.curves) && Array.isArray(p.custom.params))),
          ))) &&
      (!u.attempts ||
        (unique(u.attempts) &&
          u.attempts.every(
            (a) =>
              string(a.answer, 3000) &&
              text(a.work, 1500) &&
              validDate(a.at) &&
              text(a.feedback, 3000) &&
              [true, false, null].includes(a.ok) &&
              (a.self == null || ['clear', 'again'].includes(a.self)),
          ))) &&
      (!u.custom || (object(u.custom) && Array.isArray(u.custom.curves) && Array.isArray(u.custom.params)))
    )
  }
  function validRun(r) {
    if (
      (r.noteCopies && (!Array.isArray(r.noteCopies) || !r.noteCopies.every((n) => string(n, 4000)))) ||
      !validDate(r.at) ||
      !text(r.note, 4000) ||
      !string(r.question, 2400) ||
      !text(r.profile, 500) ||
      !text(r.memory, 35000) ||
      !object(r.metadata) ||
      !string(r.metadata.model, 100) ||
      !integer(r.metadata.usage?.input) ||
      !integer(r.metadata.usage?.output) ||
      !object(r.ui) ||
      !unique(r.sources) ||
      r.sources.length > 180 ||
      r.sources.some(
        (s) =>
          !/^S\d{1,4}$/.test(s.id) ||
          !idOK(s.sourceId) ||
          !string(s.label, 500) ||
          !string(s.text, 300000) ||
          Object.hasOwn(s, 'textRef') ||
          !integer(s.page) ||
          (s.image != null && typeof s.image !== 'boolean'),
      ) ||
      !Array.isArray(r.lesson?.blocks) ||
      !r.lesson.blocks.length ||
      r.lesson.blocks.length > 24 ||
      !string(r.lesson.title, 160) ||
      !text(r.lesson.summary, 1200) ||
      !Array.isArray(r.lesson.next) ||
      !Array.isArray(r.lesson.warnings)
    )
      return false
    if (
      r.lesson.blocks.some(
        (b) =>
          !object(b) ||
          !['derive', 'plot', 'flow', 'explain', 'check', 'table', 'code'].includes(b.kind) ||
          !Array.isArray(b.refs) ||
          (b.kind === 'derive' && !Array.isArray(b.steps)) ||
          (b.kind === 'plot' && !object(b.scene)) ||
          (b.kind === 'flow' && (!Array.isArray(b.nodes) || !Array.isArray(b.edges))) ||
          (b.kind === 'table' && (!Array.isArray(b.rows) || !Array.isArray(b.headers))),
      )
    )
      return false
    return Object.entries(r.ui).every(
      ([i, u]) => /^(?:0|[1-9]\d?)$/.test(i) && Number(i) < r.lesson.blocks.length && state(u),
    )
  }
  function valid(s) {
    if (
      !demand(s) ||
      !idOK(s.id) ||
      !unique(s.runs) ||
      !s.runs.length ||
      !string(s.title, 160) ||
      !validDate(s.created) ||
      !validDate(s.updated)
    )
      return false
    const present = new Set()
    for (const r of s.runs) {
      if ((r.parent != null && !present.has(r.parent)) || !validRun(r)) return false
      present.add(r.id)
    }
    return present.has(s.active)
  }
  function ensure(ok, message = '研习记录存在缺失或格式错误。') {
    if (!ok) throw Error(message + ' 已取消导入，原有内容保持不变。')
  }
  // Rebuild all generated block types through the same non-executable protocol used by the server.
  function clean(y) {
    ensure(composer(y.composer) && composer(y.labComposer) && unique(y.spaces) && y.spaces.every(valid))
    for (const s of y.spaces) {
      for (const r of s.runs) {
        const l = LessonProtocol.lesson(
          r.lesson,
          r.sources.map((x) => x.id),
        )
        ensure(l.blocks.length === r.lesson.blocks.length, '发现空白或缺失的讲义段落。')
        l.warnings = [...new Set([...r.lesson.warnings.filter((w) => string(w, 1800)), ...l.warnings])].slice(
          0,
          60,
        )
        r.lesson = l
        for (const u of Object.values(r.ui)) {
          if (u.custom) u.custom = LessonProtocol.scene(u.custom)
          for (const p of u.shots || []) if (p.custom) p.custom = LessonProtocol.scene(p.custom)
        }
      }
    }
    return y
  }
  const ordered = (a, b, identify) =>
    [...new Map([...b, ...a].map((o) => [identify(o), o])).values()].sort(
      (a, b) => Date.parse(a.at) - Date.parse(b.at),
    )
  const time = (t) => (validDate(t) ? Date.parse(t) : -Infinity)
  const ratedAt = (t) => (t?.ok === null && t.self ? time(t.checkedAt ?? t.at) : -Infinity)
  const editing = (u, last) =>
    !!u.repeat ||
    (u.draft != null && u.draft !== (last?.answer || '')) ||
    (u.work != null && u.work !== (last?.work || ''))
  function mergeState(here, there) {
    if (!here) return there
    const a = here.attempts || [],
      b = there.attempts || []
    const localLast = a.at(-1),
      remoteLast = b.at(-1)
    const result = { ...there, ...here }
    if (time(there.helpAt) > time(here.helpAt)) result.helpAt = there.helpAt
    // Treat the input, scratch work and visible hints as one editor. Never
    // pair a newer answer with a draft from the other device.
    const newer = time(remoteLast?.at) > time(localLast?.at)
    const shared = localLast?.id === remoteLast?.id
    const editor =
      !editing(here, localLast) && (newer || (shared && editing(there, remoteLast))) ? there : here
    for (const k of ['draft', 'work', 'help', 'hint', 'reveal', 'repeat']) {
      if (Object.hasOwn(editor, k)) result[k] = editor[k]
      else delete result[k]
    }
    if (a.length || b.length) {
      result.attempts = ordered(a, b, (t) => t.id)
      // A self-assessment edits an existing submission. Keep the original
      // answer and any new local draft, and merge only the later rating.
      const remote = new Map(b.map((t) => [t.id, t]))
      for (const t of result.attempts) {
        const incoming = remote.get(t.id)
        if (
          !incoming ||
          t.ok !== null ||
          ratedAt(incoming) <= ratedAt(t) ||
          incoming.at !== t.at ||
          incoming.answer !== t.answer ||
          (incoming.work || '') !== (t.work || '')
        )
          continue
        t.self = incoming.self
        if (validDate(incoming.checkedAt)) t.checkedAt = incoming.checkedAt
        if (t === result.attempts.at(-1) && incoming === remoteLast && there.next) result.next = there.next
      }
      if (newer) for (const k of ['next', 'streak']) if (there[k] != null) result[k] = there[k]
      if (newer && editor === there && there.draft == null) result.draft = remoteLast.answer
    }
    if (here.shots || there.shots)
      result.shots = ordered(
        here.shots || [],
        there.shots || [],
        (t) => t.at + JSON.stringify([t.lab, t.note || null, t.custom || null, t.prediction || null]),
      ).reverse()
    if (here.marked || there.marked) result.marked = true
    return result
  }
  // When a document had to be forked, a shared run ID no longer guarantees
  // that screenshots refer to the same original. Keep both study histories.
  function disambiguate(local, incoming, slots) {
    const index = new Map(
      local.map((s) => [s.id, { slot: s.slotId, runs: new Map(s.runs.map((r) => [r.id, r])) }]),
    )
    const reserved = new Set(incoming.map((s) => s.id)),
      forks = new Map()
    for (const s of incoming) {
      const old = s.id
      const slot = slots?.get(s.slotId) || s.slotId
      for (let n = 0; ; n++) {
        const key = n ? ('copy-' + n + '-' + old).slice(0, 100) : old
        if (n && reserved.has(key)) continue
        const existing = index.get(key)
        if (
          existing &&
          ((existing.slot || '') !== (slot || '') ||
            s.runs.some((r) => {
              const prior = existing.runs.get(r.id)
              return (
                prior &&
                !PlanStore.same(
                  prior.sources.map((x) => x.sourceId),
                  r.sources.map((x) => x.sourceId),
                )
              )
            }))
        )
          continue
        if (n) {
          s.id = key
          forks.set(old, key)
          reserved.add(key)
        }
        break
      }
    }
    return forks
  }
  function merge(local, imported) {
    const spaces = PlanStore.cloneBook({ planner: Strategy.initial(), spaces: local }).spaces
    const index = new Map(spaces.map((s) => [s.id, s]))
    for (const incoming of imported) {
      const s = index.get(incoming.id)
      if (!s) {
        spaces.push(incoming)
        continue
      }
      const { drafts } = mergeDrafts(s, incoming)
      if (drafts) s.drafts = drafts
      const map = new Map(s.runs.map((r) => [r.id, r]))
      for (const ir of incoming.runs) {
        const r = map.get(ir.id)
        if (!r) {
          s.runs.push(ir)
          map.set(ir.id, ir)
          continue
        }
        ensure(
          r.question === ir.question &&
            r.parent === ir.parent &&
            r.at === ir.at &&
            r.lesson.title === ir.lesson.title &&
            JSON.stringify(
              LessonProtocol.lesson(
                r.lesson,
                r.sources.map((x) => x.id),
              ).blocks,
            ) === JSON.stringify(ir.lesson.blocks) &&
            r.sources.length === ir.sources.length &&
            r.sources.every(
              (v, i) =>
                v.id === ir.sources[i].id && v.text === ir.sources[i].text && v.image === ir.sources[i].image,
            ),
          '同一版本的资料或题目已不一致。为避免串题，未合并此次备份。',
        )
        if (ir.note && !r.note) {
          r.note = ir.note
          if (validDate(ir.notedAt)) r.notedAt = ir.notedAt
        } else if (ir.note && ir.note === r.note && time(ir.notedAt) > time(r.notedAt)) r.notedAt = ir.notedAt
        const edits = [
          ...new Set(
            [...(r.noteCopies || []), ...(ir.noteCopies || []), ir.note].filter((n) => n && n !== r.note),
          ),
        ]
        if (edits.length) r.noteCopies = edits
        for (const [k, u] of Object.entries(ir.ui)) r.ui[k] = mergeState(r.ui[k], u)
      }
      if (Date.parse(incoming.updated) > Date.parse(s.updated)) s.updated = incoming.updated
    }
    return spaces
  }
  return {
    fromPreview,
    demand,
    composer,
    hasInput,
    mergeDrafts,
    remap,
    disambiguate,
    unique,
    valid,
    clean,
    merge,
  }
})()
