// The database stays on v2. A single transaction commits both the book and its
// attachments. Backup version numbers are independent of the IndexedDB schema.
let labDB,
  revision = 0,
  queue = Promise.resolve(),
  scheduled = null,
  locked = false,
  ready = false,
  dirty = 0,
  mutation = 0
let pendingFiles = new Map(),
  writingFiles = null
// A lightweight Blob handle is an immutable snapshot, not an ArrayBuffer. It
// lets a stale tab export the exact file it read even after another tab edits it.
const storedFiles = new Map()
const emptyStudy = () => ({
  study: {},
  labs: {},
  events: [],
  exams: [],
  drafts: {},
  recent: {},
  cursor: null,
  spaces: [],
  composer: Studio.empty(),
  labComposer: { ...Studio.empty(), mode: 'experiment' },
  model: 'deepseek-flash',
  inlineExperiments: true,
  planner: Strategy.initial(),
})
const asRequest = (r) =>
  new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result)
    r.onerror = () => reject(r.error)
  })
const finished = (t) =>
  new Promise((resolve, reject) => {
    t.oncomplete = resolve
    t.onabort = () => reject(t.error || Error('写入已中止。'))
  })
const idOK = (x) =>
  typeof x === 'string' && /^[a-zA-Z0-9-]{1,100}$/.test(x) && !Object.hasOwn(Object.prototype, x)
const plainRecord = (x) => x !== null && typeof x === 'object' && !Array.isArray(x)
const fileLimit = 25 * 1024 * 1024
// Some browser profiles implement IndexedDB but reject native Blob records.
// Read either representation without migrating or rewriting old attachments.
let byteAttachments = false
function readAttachment(record) {
  if (record instanceof Blob && record.size <= fileLimit) return record
  if (
    record?.format !== 'attachment-bytes-v1' ||
    !(record.bytes instanceof ArrayBuffer) ||
    record.bytes.byteLength !== record.size ||
    record.size > fileLimit
  )
    throw Error('档案附件缺失或不完整。')
  checkType(record.type)
  byteAttachments = true
  return new Blob([record.bytes], { type: record.type })
}
function validateBook(y) {
  const exam = (e) =>
    plainRecord(e) &&
    Array.isArray(e.questions) &&
    e.answers &&
    typeof e.answers === 'object' &&
    e.questions.every((q) => q && idOK(q.c) && idOK(q.id))
  const doc = (d) =>
    typeof d.title === 'string' &&
    (d.file == null || typeof d.file === 'string') &&
    (d.text == null || typeof d.text === 'string') &&
    ['kind', 'tags', 'course'].every((k) => d[k] == null || typeof d[k] === 'string') &&
    (d.meta == null ||
      (plainRecord(d.meta) &&
        (d.meta.kind == null || typeof d.meta.kind === 'string') &&
        (d.meta.count == null || (Number.isSafeInteger(d.meta.count) && d.meta.count >= 0)) &&
        (d.meta.warnings == null ||
          (Array.isArray(d.meta.warnings) && d.meta.warnings.every((s) => typeof s === 'string')))))
  const valid =
    plainRecord(y) &&
    StudyBook.unique(y.spaces) &&
    y.spaces.every(StudyBook.valid) &&
    StudyBook.composer(y.composer, 'study') &&
    (y.inlineExperiments == null || typeof y.inlineExperiments === 'boolean') &&
    StudyBook.composer(y.labComposer, 'experiment') &&
    ['custom', 'attempts', 'docs', 'links', 'projects', 'tasks', 'exams', 'events'].every((k) =>
      Array.isArray(y[k]),
    ) &&
    ['study', 'labs', 'drafts', 'recent', 'edits', 'marks'].every((k) => plainRecord(y[k])) &&
    ['custom', 'docs', 'projects', 'tasks'].every((k) => y[k].every((o) => o && idOK(o.id))) &&
    StudyBook.unique(y.docs) &&
    y.docs.every(doc) &&
    y.links.every((l) => Array.isArray(l) && idOK(l[0]) && idOK(l[1])) &&
    y.attempts.every(
      (a) =>
        a &&
        idOK(a.id) &&
        idOK(a.course) &&
        Number.isSafeInteger(a.seconds) &&
        typeof a.ok === 'boolean' &&
        (!a.item || (a.item.id === a.id && a.item.c === a.course && Number.isFinite(a.item.a))),
    ) &&
    y.projects.every((p) => Array.isArray(p.sections) && Array.isArray(p.logs)) &&
    y.events.every(
      (e) =>
        e &&
        idOK(e.id) &&
        typeof e.at === 'string' &&
        idOK(e.c) &&
        Number.isInteger(e.i) &&
        (!e.steps || Array.isArray(e.steps)),
    ) &&
    y.custom.every((c) => Array.isArray(c.topics) && c.topics.every((t) => t && Array.isArray(t.sections))) &&
    Object.entries(y.edits).every(
      ([k, v]) =>
        idOK(k) && Array.isArray(v) && v.every((t) => t && (!t.sections || Array.isArray(t.sections))),
    ) &&
    Object.entries(y.study).every(
      ([k, s]) => /^[a-z0-9-]+:\d+$/i.test(k) && s && (!s.code || idOK(s.code)),
    ) &&
    Object.entries(y.marks).every(
      ([k, v]) =>
        /^[a-z0-9-]+:\d+$/i.test(k) &&
        v &&
        typeof v.status === 'string' &&
        (!v.due || /^\d{4}-\d\d-\d\d$/.test(v.due)),
    ) &&
    Object.keys(y.drafts).every(idOK) &&
    Object.keys(y.labs).every(idOK) &&
    y.exams.every((e) => exam(e) && e.done) &&
    (!y.activeExam || exam(y.activeExam)) &&
    (!y.last || (idOK(y.last.c) && Number.isInteger(y.last.n)))
  if (!valid) throw Error('有不完整的学习记录，原始数据已保留。')
  PlanStore.validate(y.planner)
  return y
}
function readBook(prior, version) {
  // Require the core legacy arrays even during migration. A damaged record must
  // never be treated as a fresh install and silently replaced by defaults.
  if (version != null && ![1, 2, 3, 4].includes(version)) throw Error('此档案使用较新的版本，已停止载入。')
  if (
    !plainRecord(prior) ||
    (version === 4 && ['composer', 'labComposer', 'planner', 'spaces'].some((k) => !Object.hasOwn(prior, k)))
  )
    throw Error('缺少完整的学习档案。')
  const next = { ...emptyStudy(), ...prior }
  if (!['deepseek-v4-pro', 'deepseek-flash'].includes(next.model)) next.model = 'deepseek-flash'
  validateBook(next)
  for (const item of [next.labComposer, ...(next.labComposer.drafts || [])]) item.mode ??= 'experiment'
  return next
}
function parseBook(raw) {
  return JSON.parse(raw, (k, v) => {
    if (['__proto__', 'constructor', 'prototype'].includes(k)) throw Error('档案含有不受支持的字段。')
    return v
  })
}
const courseCheckpointKey = 'v2-course-checkpoint'
async function bootStudy() {
  try {
    const scope = typeof ModelClient === 'undefined' ? '' : ModelClient.scope || ''
    const r = indexedDB.open('ligong-files' + scope, 2)
    r.onupgradeneeded = () => {
      for (const name of ['files', 'study'])
        if (!r.result.objectStoreNames.contains(name)) r.result.createObjectStore(name)
    }
    r.onblocked = () => toast('请关闭同地址的旧版标签页后刷新。')
    labDB = await asRequest(r)
    labDB.onversionchange = () => {
      labDB.close()
      freezePage('存储版本已更新，请刷新。')
    }
    const tx = labDB.transaction(['study', 'files'])
    const request = tx.objectStore('study').get('current')
    let next, problem
    request.onsuccess = () => {
      try {
        const book = request.result
        if (book !== undefined) {
          if (!Number.isSafeInteger(book?.revision) || book.revision < 1) throw Error('档案版本损坏。')
          revision = book.revision
          next = readBook(PlanStore.unpack(book), book.format)
        } else {
          const raw = scope ? null : localStorage.getItem('ligong-lab-v1')
          next = raw === null ? validateBook({ ...initial(), ...emptyStudy() }) : readBook(parseBook(raw))
        }
        for (const d of next.docs)
          if (d.file) {
            const read = tx.objectStore('files').get(d.id)
            read.onsuccess = () => {
              try {
                storedFiles.set(d.id, readAttachment(read.result))
              } catch (error) {
                problem = error
              }
            }
          }
      } catch (e) {
        problem = e
        tx.abort()
      }
    }
    await finished(tx)
    if (problem || !next || locked) throw problem || Error('未能完成载入。')
    data = next
    session.exam = data.activeExam || null
    ready = true
    window.addEventListener('hashchange', routeChange)
    window.addEventListener('beforeunload', (e) => {
      if (dirty || pendingFiles.size) {
        e.preventDefault()
        e.returnValue = ''
      }
    })
  } catch {
    freezePage('无法读入学习记录，已保护原始数据。请检查浏览器存储权限、档案和附件是否完整。')
    return
  }
  // Rendering should not turn an unrelated UI error into a storage lock.
  routeChange()
}
function freezePage(message) {
  if (locked) return
  locked = true
  const bar = document.createElement('div')
  bar.className = 'storageWarning'
  bar.setAttribute('role', 'alert')
  bar.textContent = message + ' '
  const refresh = document.createElement('button')
  refresh.className = 'btn'
  refresh.textContent = '重新载入'
  refresh.onclick = () => location.reload()
  bar.append(refresh)
  if (ready) {
    const backup = document.createElement('button')
    backup.className = 'btn'
    backup.textContent = '导出当前副本'
    backup.onclick = () => exportData().catch((e) => toast(e.message))
    bar.append(backup)
  }
  document.body.prepend(bar)
}
function currentFile(key) {
  if (pendingFiles.has(key)) return pendingFiles.get(key)
  if (writingFiles?.has(key)) return writingFiles.get(key)
  return storedFiles.get(key)
}
async function fileBytes(blob) {
  let bytes
  try {
    bytes = await blob.arrayBuffer()
  } catch {
    throw Error('原附件已移动或无法读取。请检查原文件，现有记录仍然保留。')
  }
  if (bytes.byteLength !== blob.size) throw Error('附件读取不完整，现有记录仍然保留。')
  return bytes
}
async function fileOp(method, key, blob) {
  if (!idOK(key)) throw Error('资料编号不正确。')
  if (method === 'get') return currentFile(key)
  if (!ready || locked) throw Error('当前页面已停止写入，请先重新载入。')
  if (method !== 'delete' && (method !== 'put' || !(blob instanceof Blob) || blob.size > fileLimit))
    throw Error('附件格式有误或超过 25 MB。')
  if (method === 'put') checkType(blob.type)
  if (method === 'put' && typeof File !== 'undefined' && blob instanceof File) {
    // A native file picker can return a handle to a removable external path.
    const prior = currentFile(key)
    blob = new Blob([await fileBytes(blob)], { type: blob.type })
    if (locked || prior !== currentFile(key))
      throw Error('读取时附件已变更，已保留当前记录。请重新选择文件。')
  }
  pendingFiles.set(key, method === 'delete' ? null : blob)
  mutation++
}
async function writeStudy() {
  scheduled = null
  if (locked) return false
  let conflict = false,
    rejectedBlob = false
  const inspectFileError = (err) => {
    if (['UnknownError', 'DataCloneError', 'NotSupportedError'].includes(err?.name)) rejectedBlob = true
  }
  // Prepare bytes outside the transaction. Both attempts recheck the same
  // revision inside a write lock, including after another tab has committed.
  async function commit(snapshot, asBytes) {
    let records = writingFiles
    if (asBytes && writingFiles.size) {
      records = new Map()
      for (const [id, blob] of writingFiles) {
        records.set(
          id,
          blob
            ? {
                format: 'attachment-bytes-v1',
                type: blob.type,
                size: blob.size,
                bytes: await fileBytes(blob),
              }
            : null,
        )
      }
    }
    const tx = labDB.transaction(['study', 'files'], 'readwrite')
    const done = finished(tx)
    const store = tx.objectStore('study'),
      files = tx.objectStore('files')
    const check = store.get('current')
    check.onsuccess = () => {
      try {
        if (check.result !== undefined ? check.result?.revision !== revision : revision !== 0) {
          conflict = true
          tx.abort()
          return
        }
        for (const [id, value] of records) {
          if (!value) {
            files.delete(id)
            // A partial index may mention the deleted file. Invalidate it
            // atomically with the original, keeping the completed study log.
            store.delete(courseCheckpointKey)
            continue
          }
          try {
            const put = files.put(value, id)
            if (!asBytes) put.onerror = () => inspectFileError(put.error)
          } catch (error) {
            if (!asBytes) inspectFileError(error)
            throw error
          }
        }
        store.put(snapshot, 'current')
      } catch {
        tx.abort()
      }
    }
    await done
  }
  try {
    validateBook(data)
    for (const d of data.docs) if (d.file && !currentFile(d.id)) throw Error('缺失附件。')
    writingFiles = pendingFiles
    pendingFiles = new Map()
    const record = { revision: revision + 1, format: 4, ...PlanStore.pack(data) }
    const snapshot = structuredClone(record)
    try {
      await commit(snapshot, byteAttachments)
    } catch (error) {
      if (conflict || byteAttachments || !rejectedBlob) throw error
      await commit(snapshot, true)
      byteAttachments = true
    }
    revision++
    for (const [id, blob] of writingFiles) blob ? storedFiles.set(id, blob) : storedFiles.delete(id)
    return true
  } catch {
    if (writingFiles) pendingFiles = new Map([...writingFiles, ...pendingFiles])
    throw Error(
      conflict
        ? '另一个标签页已保存更新，本页已停止写入。可先导出当前副本。'
        : '未能保存，原始数据已保留。请检查记录或可用空间并导出副本。',
    )
  } finally {
    writingFiles = null
  }
}
function save() {
  if (locked || !ready) return Promise.resolve(false)
  mutation++
  // Every caller in a burst receives the actual transaction outcome. Mutations
  // during an in-flight transaction enqueue one more write, never a false ACK.
  if (scheduled) return scheduled
  dirty++
  scheduled = queue = queue
    .then(writeStudy)
    .catch((e) => {
      freezePage(e.message)
      return false
    })
    .finally(() => {
      dirty--
    })
  return scheduled
}
async function fingerprint(bytes) {
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(digest), (n) => n.toString(16).padStart(2, '0')).join('')
}
const digestText = (value) => fingerprint(new TextEncoder().encode(JSON.stringify(value)))
// The manifest covers the entire book and the file names, lengths, media types
// and digests. Bytes are checked separately, avoiding a second huge base64 copy.
function manifestDigest(archive) {
  const { version, data, files } = archive
  const entries = Object.keys(files)
    .sort()
    .map((key) => [key, files[key]?.type, files[key]?.size, files[key]?.sha256])
  // The legacy v4 digest stays byte-for-byte identical for unpooled backups.
  const manifest = { version, data, entries }
  if (Object.hasOwn(archive, 'textPool')) manifest.textPool = archive.textPool
  return digestText(manifest)
}
// .ligong v1 is deliberately simple to recover outside this app:
// 8 ASCII bytes "LIGONG01", a big-endian u32 manifest byte length, the 32 raw
// SHA-256 bytes of the exact UTF-8 manifest, then its JSON and the raw files.
// Files follow lexically sorted IDs, using the declared sizes without offsets.
// The manifest is the v4 book with per-file {type,size,sha256} only.
const binaryMagic = 'LIGONG01',
  headerBytes = 44,
  binaryThreshold = 24 * 1024 * 1024
const manifestLimit = 128 * 1024 * 1024 // Only metadata, independent of the attachment volume.
function checkType(type) {
  if (typeof type !== 'string' || type.length > 512 || /[^\x20-\x7e]/.test(type))
    throw Error('附件类型异常。')
}
async function fileEntry(f, binary) {
  const bytes = new Uint8Array(await fileBytes(f))
  const entry = { type: f.type, size: f.size, sha256: await fingerprint(bytes) }
  if (!binary) {
    let str = ''
    for (let i = 0; i < bytes.length; i += 16384) str += String.fromCharCode(...bytes.subarray(i, i + 16384))
    entry.base64 = btoa(str)
  }
  return entry
}
async function binaryBackup(archive, handles) {
  const manifest = new TextEncoder().encode(JSON.stringify(archive))
  if (manifest.length > manifestLimit) throw Error('学习记录清单超过 128 MiB，已取消导出。原始记录仍在本机。')
  const header = new Uint8Array(headerBytes)
  header.set(new TextEncoder().encode(binaryMagic))
  new DataView(header.buffer).setUint32(8, manifest.length)
  header.set(new Uint8Array(await crypto.subtle.digest('SHA-256', manifest)), 12)
  const parts = Object.keys(archive.files)
    .sort()
    .map((id) => handles.get(id))
  return new Blob([header, manifest, ...parts], { type: 'application/octet-stream' })
}
async function exportData(options = {}) {
  if (!ready) throw Error('无法载入原始记录，已取消导出。')
  // Snapshot document and Blob handles together before any asynchronous read.
  const snapshot = structuredClone(PlanStore.pack(validateBook(data))),
    files = {},
    handles = new Map()
  let total = 0
  for (const d of snapshot.data.docs)
    if (d.file) {
      const f = currentFile(d.id)
      if (!(f instanceof Blob) || f.size > fileLimit)
        throw Error('缺失附件或附件超过 25 MiB，无法生成完整备份。')
      checkType(f.type)
      handles.set(d.id, f)
      total += f.size
    }
  const binary = options?.binary === true || total > binaryThreshold
  for (const [id, f] of handles) files[id] = await fileEntry(f, binary)
  const backup = { version: 4, ...snapshot, files }
  let blob
  if (binary) blob = await binaryBackup(backup, handles)
  else {
    backup.sha256 = await manifestDigest(backup)
    blob = new Blob([JSON.stringify(backup)], { type: 'application/json' })
  }
  const name = '理工研习室备份-' + localDay() + (binary ? '.ligong' : '.json')
  download(blob, name)
  return { binary, name, size: blob.size, count: handles.size }
}
async function readBackup(file) {
  // Legacy JSON readers may provide only size and text(). Browser File/Blob
  // inputs always support slicing, including when the name has been changed.
  const prefix =
    typeof file.slice === 'function'
      ? new Uint8Array(await file.slice(0, headerBytes).arrayBuffer())
      : new Uint8Array()
  const start = String.fromCharCode(...prefix)
  if (!start.startsWith(binaryMagic)) {
    if (start.startsWith('LIGONG')) throw Error('不支持此 .ligong 备份版本，或文件头已损坏。')
    // Do not read a corrupt multi-gigabyte container as one giant JSON string.
    if (!/^(?:\xef\xbb\xbf)?[ \t\n\r]*(?:\{|$)/.test(start) || start.includes('\0'))
      throw Error('无法识别备份。请选择完整的 .ligong 或 JSON 文件。')
    try {
      return { archive: parseBook(await file.text()) }
    } catch {
      throw Error('备份文件内容有误，请选择有效的 JSON 备份。')
    }
  }
  if (prefix.length !== headerBytes) throw Error('备份文件头不完整。')
  const length = new DataView(prefix.buffer).getUint32(8)
  if (!length || length > manifestLimit || length > file.size - headerBytes)
    throw Error('备份清单长度异常或不完整。')
  let offset = headerBytes + length
  const bytes = await file.slice(headerBytes, offset).arrayBuffer()
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
  if (bytes.byteLength !== length || digest.some((b, i) => prefix[i + 12] !== b))
    throw Error('备份清单完整性检查失败。')
  let archive
  try {
    archive = parseBook(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
  } catch {
    throw Error('备份清单内容有误。')
  }
  if (
    archive?.version !== 4 ||
    !plainRecord(archive.files) ||
    Object.keys(archive).some((k) => !['version', 'data', 'files', 'textPool'].includes(k))
  )
    throw Error('不支持此 .ligong 备份清单。')
  const parts = new Map()
  for (const id of Object.keys(archive.files).sort()) {
    const h = archive.files[id]
    if (
      !idOK(id) ||
      !plainRecord(h) ||
      Object.keys(h).length !== 3 ||
      typeof h.sha256 !== 'string' ||
      !/^[0-9a-f]{64}$/.test(h.sha256)
    )
      throw Error('备份附件清单不完整。')
    checkType(h.type)
    if (!Number.isSafeInteger(h.size) || h.size < 0 || h.size > fileLimit || h.size > file.size - offset)
      throw Error('备份附件长度异常或不完整。')
    parts.set(id, file.slice(offset, offset + h.size, h.type))
    offset += h.size
  }
  if (offset !== file.size) throw Error('备份含有清单之外的内容，请选择未经拼接的文件。')
  return { archive, parts }
}
async function unpack(h, version, part) {
  if (!plainRecord(h)) throw Error('缺少附件，已取消导入。')
  if (h.type != null) checkType(h.type)
  let bytes
  if (part) {
    bytes = new Uint8Array(await fileBytes(part))
  } else if (version === 1) {
    if (
      !Array.isArray(h.bytes) ||
      h.bytes.length > fileLimit ||
      h.bytes.some((n) => !Number.isInteger(n) || n < 0 || n > 255)
    )
      throw Error('旧版备份附件编码异常或超过 25 MB。')
    bytes = Uint8Array.from(h.bytes)
  } else {
    if (typeof h.base64 !== 'string' || h.base64.length > 4 * Math.ceil(fileLimit / 3) || h.base64.length % 4)
      throw Error('备份附件编码异常或超过 25 MB。')
    let binary
    try {
      binary = atob(h.base64)
    } catch {
      throw Error('附件编码损坏。')
    }
    if (binary.length > fileLimit || btoa(binary) !== h.base64) throw Error('附件编码损坏或超过 25 MB。')
    bytes = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  }
  const sha = await fingerprint(bytes)
  if (version >= 3 && (h.size !== bytes.length || h.sha256 !== sha))
    throw Error('附件完整性检查失败。请换用未损坏的备份。')
  // A File.slice() can still point into the portable backup on disk. Persist
  // the verified bytes as their own immutable Blob so moving the backup later
  // cannot break the book. Only this entry's byte array is held in JS.
  return { sha, blob: new Blob([bytes], { type: h.type ?? 'application/octet-stream' }) }
}
function linkedDocs(book) {
  const ids = new Set()
  const select = (m) => {
    for (const v of m.selection) ids.add(v.id)
  }
  const cited = (r) => {
    for (const v of r.sources) ids.add(v.sourceId)
  }
  const p = book.planner
  for (const d of [p, ...p.catalogs, ...(p.drafts || [])]) {
    select(d.profile.calendar)
    select(d.profile.materials)
  }
  for (const c of p.catalogs) cited(c)
  for (const s of [book.composer, book.labComposer, ...book.spaces]) {
    select(s)
    for (const d of s.drafts || []) select(d)
    for (const r of s.runs || []) cited(r)
  }
  return ids
}
async function reconcileDocs(y, archive, parts) {
  const files = new Map(),
    remap = new Map()
  const docs = new Map(data.docs.map((d) => [d.id, d])),
    originals = new Set(y.docs.map((d) => d.id))
  const localRefs = linkedDocs(data),
    remoteRefs = linkedDocs(y)
  const reserved = new Set([...originals, ...remoteRefs, ...[...localRefs].filter((k) => !docs.has(k))])
  const equals = async (d, other, sha) => {
    if (!PlanStore.same(d, other)) return false
    if (!d.file) return true
    const existing = currentFile(d.id)
    return !!existing && (await fingerprint(await fileBytes(existing))) === sha
  }
  for (const d of y.docs) {
    const old = d.id
    const { sha, blob } = d.file ? await unpack(archive.files?.[old], archive.version, parts?.get(old)) : {}
    if (docs.has(old) || localRefs.has(old)) {
      if (docs.has(old) && (await equals(d, docs.get(old), sha))) continue
      // Preserve text-only notes and edits to titles/tags as well as file bytes.
      const suffix = await digestText([old, d.title, d.file, d.text, d.tags, d.kind, d.course, sha])
      d.title += ' · 另一版本'
      for (let n = 0; ; n++) {
        const key = 'copy-' + (n ? n + '-' : '') + suffix
        if (reserved.has(key)) continue
        d.id = key
        if (!docs.has(key) || (await equals(d, docs.get(key), sha))) break
      }
      reserved.add(d.id)
      remap.set(old, d.id)
    }
    if (!docs.has(d.id) && blob) files.set(d.id, blob)
  }
  // A local file with the same ID cannot replace a deleted original in a
  // citation, a current selection or a saved draft from another computer.
  for (const sourceId of remoteRefs) {
    if (!originals.has(sourceId) && docs.has(sourceId) && !remap.has(sourceId)) {
      let key = 'missing-' + (await digestText(sourceId))
      while (docs.has(key) || originals.has(key)) key = 'missing-' + (await digestText(key))
      remap.set(sourceId, key)
    }
  }
  PlanStore.remap(y.planner, remap)
  StudyBook.remap(y, remap)
  return files
}
function mergeBooks(y) {
  const fresh =
    !data.spaces.length &&
    !StudyBook.hasInput(data.composer) &&
    !StudyBook.hasInput(data.labComposer) &&
    !data.planner.days.length &&
    !Strategy.hasInput(data.planner.profile) &&
    !data.events.length &&
    !data.attempts.length &&
    !data.last &&
    !data.docs.length &&
    !data.tasks.length &&
    !data.custom.length &&
    !data.projects.length
  const next = { ...y, ...data }
  const slotIds = new Map()
  next.planner = PlanStore.merge(data.planner, y.planner, slotIds)
  const spaceIds = StudyBook.disambiguate(data.spaces, y.spaces, slotIds)
  StudyBook.remap(y, new Map(), slotIds, spaceIds)
  for (const k of ['custom', 'docs', 'projects', 'tasks']) {
    const keep = new Set(data[k].map((r) => r.id))
    next[k] = [...data[k], ...y[k].filter((b) => !keep.has(b.id))]
  }
  for (const k of ['links', 'attempts', 'events', 'exams']) {
    const identity = (v) =>
      k === 'events' ? v.id : k === 'attempts' ? v.uid || v.id + '/' + v.at : JSON.stringify(v)
    next[k] = [...new Map([...y[k], ...data[k]].map((v) => [identity(v), v])).values()]
    if (['attempts', 'events'].includes(k)) next[k].sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
  }
  for (const k of ['marks', 'edits', 'study', 'labs', 'drafts', 'recent']) next[k] = { ...y[k], ...data[k] }
  next.spaces = StudyBook.merge(data.spaces, y.spaces)
  for (const k of ['composer', 'labComposer']) next[k] = StudyBook.mergeDrafts(data[k], y[k])
  if (fresh) {
    next.rememberProfile = y.rememberProfile === true
    next.model = y.model
    next.inlineExperiments = y.inlineExperiments !== false
    next.theme = y.theme === 'dark' ? 'dark' : 'light'
    next.last = y.last || null
    next.examDate = /^\d{4}-\d\d-\d\d$/.test(y.examDate) ? y.examDate : ''
    next.cursor = y.cursor || null
  }
  if (!data.activeExam && y.activeExam) next.activeExam = y.activeExam
  return validateBook(next)
}
async function restore(o) {
  if (!ready || locked) throw Error('当前页面已停止写入，请重新载入。')
  const f = o.get('file')
  if (!Number.isSafeInteger(f?.size) || f.size < 1 || typeof f.text !== 'function')
    throw Error('请选择备份文件。')
  const before = mutation
  const { archive, parts } = await readBackup(f)
  const version = archive?.version
  if (![1, 2, 3, 4].includes(version) || !archive.data) throw Error('不支持此备份版本。')
  if (version === 4) {
    if (!plainRecord(archive.files) || (!parts && archive.sha256 !== (await manifestDigest(archive))))
      throw Error('备份完整性检查失败。学习记录、计划或附件清单已改变。')
  } else if (archive.sha256 != null || Object.hasOwn(archive, 'textPool'))
    throw Error('备份版本与完整性校验不一致。')
  const y = StudyBook.clean(readBook(PlanStore.unpack(archive), version))
  if (version === 4 && Object.keys(archive.files).length !== y.docs.filter((d) => d.file).length)
    throw Error('备份附件清单与学习记录不一致。')
  // All validation, decoding and remapping happen on the incoming copy. The
  // caller persists the final snapshot with one await save() after success.
  const files = await reconcileDocs(y, archive, parts)
  if (before !== mutation || locked) throw Error('导入时本页有新修改，已保留本页内容。请稍后再导入。')
  const next = mergeBooks(y)
  for (const [id, file] of files) pendingFiles.set(id, file)
  mutation++
  data = next
  session.exam = data.activeExam || null
  const date = next.planner.last || next.planner.days.at(-1)?.date
  return date ? 'today/' + date : next.spaces.length ? 'studio' : 'library'
}
