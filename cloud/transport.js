// The browser uses the same decoder, model restrictions and cost bounds as the desktop app.
// Only this fixed endpoint may receive the student's temporary key.
import {
  byteLength,
  caps,
  GatewayError,
  invalid,
  tooBig,
  protocol,
  cancelled,
  rejection,
  requestBody,
  readInferenceStream,
} from './deepseek-core.js?v=598d049df80c7538'

async function* bytes(stream) {
  const reader = stream.getReader()
  try {
    while (true) {
      const part = await reader.read()
      if (part.done) return
      yield part.value
    }
  } finally {
    await reader.cancel().catch(() => {})
    reader.releaseLock()
  }
}

export async function infer({ key, signal, onProgress, ...input }) {
  if (signal?.aborted) throw cancelled()
  if (typeof key !== 'string' || !/^sk-[A-Za-z0-9_-]{12,240}$/.test(key))
    throw invalid('请先设置有效的 API Key。')
  const body = JSON.stringify(requestBody(input))
  if (byteLength(body) > caps.request) throw tooBig()
  const controller = new AbortController()
  const stop = () => controller.abort()
  signal?.addEventListener('abort', stop, { once: true })
  const timeout = setTimeout(stop, 240000)
  try {
    const res = await fetch('https://api.deepseek.com/chat/completions', {
      method: 'POST',
      headers: {
        Accept: 'text/event-stream',
        'Content-Type': 'application/json',
        Authorization: 'Bearer ' + key,
      },
      body,
      signal: controller.signal,
      redirect: 'error',
      mode: 'cors',
      cache: 'no-store',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
    })
    if (res.status !== 200) throw rejection(res.status)
    const type = (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase()
    if (type !== 'text/event-stream' || !res.body) throw protocol()
    return await readInferenceStream(bytes(res.body), {
      model: input.model,
      provider: input.provider,
      signal: controller.signal,
      onProgress,
    })
  } catch (err) {
    if (signal?.aborted) throw cancelled()
    if (controller.signal.aborted)
      throw new GatewayError(504, 'timeout', '模型响应超时，本次请求未自动重试。')
    if (err instanceof GatewayError) throw err
    throw new GatewayError(
      503,
      'connection',
      '浏览器无法连接 DeepSeek。请检查网络或换用系统浏览器，本次请求未自动重试。',
    )
  } finally {
    clearTimeout(timeout)
    signal?.removeEventListener('abort', stop)
    controller.abort()
  }
}
