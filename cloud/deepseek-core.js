// Both transports use exactly the same request format, accounting and incremental validation.
const encoder = new TextEncoder()
export const byteLength = (value) => encoder.encode(value).length
export { caps, GatewayError, invalid, tooBig, protocol, cancelled, rejection }
const flash = 'deepseek-flash'
const pro = 'deepseek-v4-pro'
const MiB = 1024 * 1024
const caps = { request: 48 * MiB, image: 32 * MiB, wire: 24 * MiB, frame: 256 * 1024, text: MiB }
const endings = new Set([
  'stop',
  'length',
  'content_filter',
  'tool_calls',
  'insufficient_system_resource',
  'aborted',
])

// CNY per million tokens. Peak hours, uncached input, checked 2026-12-19:
// https://api-docs.deepseek.com/zh-cn/quick_start/pricing/
// https://api-docs.deepseek.com/zh-cn/guides/vision/
const prices = new Map([
  [flash, [2, 8]],
  [pro, [9, 27]],
])
class GatewayError extends Error {
  constructor(status, code, message) {
    super(message)
    this.name = code === 'cancelled' ? 'AbortError' : 'GatewayError'
    this.status = status
    this.code = code
  }
}
const invalid = (message) => new GatewayError(400, 'invalid', message)
const tooBig = () => new GatewayError(413, 'size', '请求过大，请减少本次资料、图片或输出长度。')
const protocol = () =>
  new GatewayError(502, 'protocol', '模型响应不完整或缺少用量信息。本次请求没有自动重试。')
const overflow = () => new GatewayError(502, 'overflow', '模型响应超过本机处理上限，已停止接收。')
const cancelled = () => new GatewayError(499, 'cancelled', '已停止本次生成。')
const tokenCount = (n) => Number.isSafeInteger(n) && n >= 0 && n <= 100_000_000
function validateModel(provider, model) {
  if (provider !== 'deepseek' || (model !== flash && model !== pro))
    throw invalid('请选择可用的服务商和模型。')
}
export function cost(model, { input, output } = {}) {
  if (!prices.has(model) || !tokenCount(input) || !tokenCount(output))
    throw invalid('模型或用量无效，无法核算费用。')
  const [rateIn, rateOut] = prices.get(model)
  return (input * rateIn + output * rateOut) / 1e6
}

function dataURL(image) {
  if (typeof image !== 'string' || image.length > caps.request)
    throw invalid('请提供内联的 PNG 或 JPEG 图片。')
  const prefix = /^data:image\/(png|jpeg);base64,/.exec(image)
  if (!prefix) throw invalid('图片只支持 PNG 和 JPEG 本地数据，不接受图片地址。')
  const b64 = image.slice(prefix[0].length)
  if (
    b64.length % 4 ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(b64) ||
    !(prefix[1] === 'png' ? b64.startsWith('iVBORw0KGgo') : b64.startsWith('/9j/'))
  )
    throw invalid('图片编码或格式无效。')
  if (Math.floor((b64.replace(/=+$/, '').length * 3) / 4) > caps.image) throw tooBig()
  return b64
}

export function estimate({ provider, model, messages, images = [], maxTokens } = {}) {
  validateModel(provider, model)
  if (!Number.isInteger(maxTokens) || maxTokens < 1 || maxTokens > 32768)
    throw invalid('输出长度超出可用范围。')
  if (
    !Array.isArray(messages) ||
    !messages.length ||
    messages.length > 512 ||
    messages.at(-1)?.role !== 'user'
  )
    throw invalid('请提供以用户问题结尾的对话。')
  if (!Array.isArray(images) || images.length > 600) throw invalid('图片列表无效或过长。')
  if (images.length && model === pro)
    throw invalid('Pro 不支持传入图片，请选用 Flash，或移除图片后仅发送文字。')
  let bytes = 0
  for (const message of messages) {
    if (!['system', 'user', 'assistant'].includes(message?.role) || typeof message.content !== 'string')
      throw invalid('对话角色或文本格式无效。')
    bytes += byteLength(message.content)
    if (bytes > 4 * MiB) throw tooBig()
  }
  let inline = 0
  for (const image of images) {
    dataURL(image)
    inline += image.length
    if (inline + bytes > caps.request) throw tooBig()
  }
  // Budget reservation, not a tokenizer. Count at least one token per UTF-8
  // byte plus room for special tokens and wrappers. A Flash image is capped
  // at 1024 tokens, independent of its encoded file size. A successful request
  // cannot use more input than the full model context window.
  const inputUpper = Math.min(
    1_048_576,
    Math.ceil(bytes * 1.25) + 2048 + 96 * messages.length + images.length * 1152,
  )
  const outputUpper = maxTokens
  return { inputUpper, outputUpper, cnyUpper: cost(model, { input: inputUpper, output: outputUpper }) }
}

// This is a pure body builder. The authorization header is created only at
// dispatch, so the key cannot end up in prompts, images or returned payloads.
export function requestBody({ provider, model, messages, images = [], maxTokens, format = 'json' }) {
  estimate({ provider, model, messages, images, maxTokens })
  const chat = messages.map(({ role, content }) => ({ role, content }))
  const last = chat.at(-1)
  if (format !== 'json') throw invalid('仅支持 JSON 输出。')
  if (!chat.some((m) => m.role !== 'assistant' && /json/i.test(m.content)))
    last.content += '\n请只输出 JSON 对象。'
  if (images.length)
    last.content = [
      { type: 'text', text: last.content },
      ...images.map((url) => ({ type: 'image_url', image_url: { url, detail: 'original' } })),
    ]
  return {
    model,
    messages: chat,
    thinking: { type: 'disabled' },
    response_format: { type: 'json_object' },
    max_tokens: maxTokens,
    temperature: 0.2,
    stream: true,
    stream_options: { include_usage: true },
  }
}

async function* lines(chunks, signal) {
  const decoder = new TextDecoder('utf-8', { fatal: true })
  let total = 0,
    tail = ''
  for await (const bytes of chunks) {
    if (signal?.aborted) throw cancelled()
    total += bytes.byteLength
    if (total > caps.wire) throw overflow()
    tail += decoder.decode(bytes, { stream: true })
    let cursor = 0,
      end
    while ((end = tail.indexOf('\n', cursor)) !== -1) {
      if (end - cursor > caps.frame) throw overflow()
      yield tail.slice(cursor, end).replace(/\r$/, '')
      cursor = end + 1
    }
    tail = tail.slice(cursor)
    if (tail.length > caps.frame) throw overflow()
  }
  tail += decoder.decode()
  if (tail) yield tail.replace(/\r$/, '')
}
async function* frames(chunks, signal) {
  let parts = [],
    size = 0
  for await (const line of lines(chunks, signal)) {
    if (!line) {
      if (parts.length) yield parts.join('\n')
      parts = []
      size = 0
    } else if (line.startsWith('data:')) {
      size += line.length
      if (size > caps.frame) throw overflow()
      parts.push(line.slice(5).replace(/^ /, ''))
    } else if (line.startsWith('event:') && line.slice(6).trim() === 'error') throw protocol()
    // SSE comments, keep-alives, event IDs and retry fields carry no content.
  }
  if (parts.length) yield parts.join('\n')
}

// Exported independently for byte-fragmentation and protocol contract tests.
// The caller receives only generated text deltas. No reasoning, tool calls,
// headers, raw upstream errors or arbitrary provider-supplied metadata escape.
export async function readInferenceStream(chunks, { provider, model, signal, onProgress }) {
  validateModel(provider, model)
  let content = '',
    size = 0,
    usage,
    finish,
    done = false
  try {
    for await (const frame of frames(chunks, signal)) {
      if (signal?.aborted) throw cancelled()
      if (frame.trim() === '[DONE]') {
        done = true
        break
      }
      const data = JSON.parse(frame)
      if (!data || data.error || data.model !== model) throw protocol()
      let delta
      if (!Array.isArray(data.choices) || data.choices.length > 1) throw protocol()
      const choice = data.choices[0]
      if (choice) {
        if (finish || choice.index !== 0 || choice.delta?.tool_calls) throw protocol()
        delta = choice.delta?.content
        if (choice.finish_reason != null) finish = choice.finish_reason
      } else if (!finish || !data.usage) throw protocol()
      if (data.usage != null) {
        if (usage) throw protocol()
        usage = { input: data.usage.prompt_tokens, output: data.usage.completion_tokens }
      }
      if (delta != null && typeof delta !== 'string') throw protocol()
      if (delta) {
        size += byteLength(delta)
        if (size > caps.text) throw overflow()
        content += delta
        if (onProgress) await onProgress(delta)
      }
    }
    if (signal?.aborted) throw cancelled()
    if (!done || !endings.has(finish) || !tokenCount(usage?.input) || !tokenCount(usage?.output))
      throw protocol()
    // Preserve actual token counts even for length truncation, filtering and
    // whitespace-only JSON. The lesson layer settles first, then validates.
    return { content, model, usage, finish }
  } catch (err) {
    if (signal?.aborted) throw cancelled()
    throw err instanceof GatewayError ? err : protocol()
  }
}

function rejection(code) {
  if (code >= 300 && code < 400) return new GatewayError(502, 'redirect', '模型服务要求重定向，已拒绝。')
  const details = {
    400: '服务商未接受本次输入，请检查资料和参数。',
    401: '密钥校验失败，请重新设置。',
    402: '服务商账户余额不足，已停止请求。',
    403: '服务商拒绝本次请求，请检查账户权限。',
    413: '请求过大，请减少本次资料。',
    422: '服务商未接受本次参数。',
    429: '服务商限流，请稍后再试。',
  }
  return new GatewayError(
    Object.hasOwn(details, code) ? code : 502,
    'upstream',
    details[code] || '模型服务暂时不可用，未自动重试。',
  )
}
