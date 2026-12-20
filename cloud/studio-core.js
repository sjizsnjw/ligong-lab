const Outbound = globalThis.Outbound
import { complete } from './objectives.js?v=598d049df80c7538'
import { graphConstraints, reconcileLesson } from './constraints.js?v=598d049df80c7538'
import { groundLesson, groundBlock } from './observations.js?v=598d049df80c7538'
import { checkPlots } from './checks.js?v=598d049df80c7538'
import { cost } from './deepseek-core.js?v=598d049df80c7538'
import { prepare, finalLesson, progressReader } from './lesson.js?v=598d049df80c7538'
import { preparePlan, finalPlan } from './plan-model.js?v=598d049df80c7538'
import { prepareCatalog, finalCatalog } from './catalog-model.js?v=598d049df80c7538'
import { prepareProgram, finalProgram } from './program-model.js?v=598d049df80c7538'

const token = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(32)), (n) => n.toString(16).padStart(2, '0')).join('')
const digest = async (value) => {
  const bytes = new TextEncoder().encode(JSON.stringify(value))
  const hash = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(hash)).join('-')
}
const invalid = (m, s = 400) => {
  throw Object.assign(Error(m), { status: s, code: 'studio' })
}
const hour = 3600000
const round = (n) => Math.round(n * 1e6) / 1e6
// Plans never stream unvalidated partial dates, profile claims or chapter data.
export function planProgressReader(emit) {
  let chars = 0,
    last = 0
  return (delta) => {
    chars += delta.length
    if (!last || Date.now() - last >= 300) {
      last = Date.now()
      emit({ type: 'progress', chars })
    }
  }
}
export function finalizeStudio(request, prepared, result, reconcile) {
  const { content, finish } = result
  const { refs, plan } = prepared
  if (request.kind === 'plan') return { plan: finalPlan(content, refs, finish) }
  if (request.kind === 'catalog') return { catalog: finalCatalog(content, refs, finish) }
  if (request.kind === 'program') return { program: finalProgram(content, refs, finish) }
  const lesson = groundLesson(finalLesson(content, refs, finish), plan)
  reconcileLesson(lesson, reconcile ?? graphConstraints(request))
  complete(lesson, request)
  const plots = checkPlots(lesson, request)
  if (request.wholeLesson && request.inlineExperiments !== false && plots?.length) {
    lesson.assessmentIssues = [
      ...(lesson.assessmentIssues || []),
      ...plots.map(({ i, why }) => '第 ' + (i + 1) + ' 段图形需要修正。' + why.slice(0, 180)),
    ].slice(0, 10)
  }
  return { lesson }
}
export function createStudio(infer) {
  const users = new Map()
  // Only an expiring handle can leave this closure. No credentials in arguments to the UI.
  const drop = (u) => {
    if (u) {
      u.key = ''
      u.tickets.clear()
      u.run?.abort()
      users.delete(u.id)
    }
  }
  const expire = () => {
    for (const u of users.values()) if (Date.now() >= u.expires) drop(u)
  }
  const timer = setInterval(expire, 30000)
  timer.unref?.()
  const info = (u) =>
    u && users.has(u.id)
      ? {
          connected: true,
          limit: u.limit,
          spent: u.spent,
          reserved: u.reserved,
          expires: u.expires,
          requests: u.requests,
        }
      : { connected: false }
  const handle = async (id, path, input, emit, signal) => {
    expire()
    const u = users.get(id)
    if (path === 'session') {
      if (input.action === 'status') return info(u)
      if (input.action === 'disconnect') {
        drop(u)
        return info()
      }
      if (
        input.action !== 'connect' ||
        typeof input.key !== 'string' ||
        !/^sk-[A-Za-z0-9_-]{12,240}$/.test(input.key)
      )
        invalid('请检查 DeepSeek 密钥格式，密钥应以 sk- 开头。')
      const metered = input.limit === 'usage'
      if (!metered && (!Number.isFinite(input.limit) || input.limit < 0.01 || input.limit > 100))
        invalid('请设置 0.01 至 100 元之间的本次会话预算。')
      if (users.size >= 16 && !u) invalid('本机已有过多密钥会话。', 429)
      if (u?.run) invalid('生成中，请先停止当前任务。', 409)
      drop(u)
      const session = {
        id: token(),
        key: input.key,
        expires: Date.now() + hour * 2,
        limit: metered ? null : round(input.limit),
        tickets: new Map(),
        requests: 0,
        reserved: 0,
        spent: 0,
      }
      users.set(session.id, session)
      return { ...info(session), session: session.id }
    }
    if (!['quote', 'generate'].includes(path)) invalid('未知操作。', 404)
    if (!u) invalid('请先设置 DeepSeek 临时密钥。密钥会话仅保留两小时。', 401)
    const request = input.request
    if (request?.provider !== undefined && request.provider !== 'deepseek') invalid('本应用只支持 DeepSeek。')
    const planning = ['catalog', 'program', 'plan'].includes(request?.kind)
    const prepareRequest =
      request?.kind === 'catalog'
        ? prepareCatalog
        : request?.kind === 'program'
          ? prepareProgram
          : planning
            ? preparePlan
            : prepare
    const prepared = prepareRequest(request)
    const { args, quote, refs, plan } = prepared
    const evidence = prepared.evidence || plan?.info || ''
    const message = args.messages.at(-1).content
    // Course history can contain JSON text nested inside another JSON message.
    // Also scan its quoted fields without escapes. Do not alter what was quoted.
    const visible = message.replace(/\\{1,8}(?=["'])/g, '')
    if (
      message.includes(u.key) ||
      message.includes(u.id) ||
      Outbound.redact(message) !== message ||
      (visible !== message && Outbound.redact(visible) !== visible)
    )
      invalid('发送的文本里发现可能的密钥或口令。请先移除，未发送任何信息。')
    const ticketData = path === 'generate' ? u.tickets.get(input.ticket) : null
    if (path === 'generate') {
      u.tickets.delete(input.ticket)
      if (!ticketData || input.confirm !== true) invalid('材料或请求已变更，请重新预览并确认发送。', 409)
    }
    const fingerprint = await digest(args)
    expire()
    if (users.get(id) !== u) invalid('密钥会话已结束，请重新设置。', 401)
    if (signal?.aborted) invalid('已停止生成。', 499)
    const balance = () => (u.limit === null ? null : round(u.limit - u.spent - u.reserved))
    if (path === 'quote') {
      const ticket = token()
      if (u.tickets.size >= 8) u.tickets.delete(u.tickets.keys().next().value)
      u.tickets.set(ticket, { digest: fingerprint, expires: Date.now() + 300000 })
      return { quote, evidence, ticket, available: balance(), session: info(u) }
    }
    if (ticketData.expires <= Date.now() || ticketData.digest !== fingerprint)
      invalid('材料或请求已变更，请重新预览并确认发送。', 409)
    if (u.run) invalid('本会话已有生成任务。', 429)
    if (u.limit !== null && quote.cnyUpper > balance())
      invalid('本次预估已超出当前会话设置的额度。请检查用量。', 402)
    const reconcile = planning ? null : graphConstraints(request)
    const run = new AbortController()
    u.run = run
    u.requests++
    u.reserved = round(u.reserved + quote.cnyUpper)
    const abort = () => run.abort()
    signal?.addEventListener('abort', abort, { once: true })
    let metadata
    try {
      emit({ type: 'begin', model: args.model })
      const onProgress = planning
        ? planProgressReader(emit)
        : progressReader(refs, (event) =>
            emit(event.block ? { ...event, block: reconcile(groundBlock(event.block, plan)) } : event),
          )
      // One confirmed ticket permits precisely one request. Settle actual usage
      // before validation, even for truncated or unusable provider responses.
      const result = await infer({ ...args, key: u.key, signal: run.signal, onProgress })
      const cny = cost(result.model, result.usage)
      u.reserved = round(u.reserved - quote.cnyUpper)
      u.spent = round(u.spent + cny)
      metadata = { usage: result.usage, cny, model: result.model }
      const output = finalizeStudio(request, prepared, result, reconcile)
      emit({ type: 'done', ...output, metadata, session: info(u) })
    } catch (err) {
      emit({
        type: 'error',
        ...(['catalog_length', 'program_incomplete', 'lesson_format'].includes(err.code)
          ? { code: err.code }
          : {}),
        message: err.status ? err.message : '生成失败，原始资料与已完成内容仍然保留。',
        metadata,
        session: info(u),
        held: metadata ? 0 : quote.cnyUpper,
      })
    } finally {
      u.run = null
      signal?.removeEventListener('abort', abort)
    }
  }
  return {
    handle,
    stop() {
      clearInterval(timer)
      for (const u of users.values()) drop(u)
    },
  }
}
