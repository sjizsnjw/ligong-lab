import { createStudio } from './studio-core.js'
import { infer } from './transport.js'

// One tab, one isolated session. The UI never receives the key or session ID.
export function createClient() {
  const studio = createStudio(infer)
  let id = ''
  async function session(action = 'status', key, limit) {
    const data = await studio.handle(id, 'session', { action, key, limit })
    id = data.session || (data.connected ? id : '')
    delete data.session
    return data
  }
  const quote = (request) => studio.handle(id, 'quote', { request: structuredClone(request) })
  async function generate(request, ticket, signal, progress) {
    let result
    const emit = (event) => {
      if (event.type === 'done' || event.type === 'error') result = event
      else progress?.(event)
    }
    const input = { request: structuredClone(request), ticket, confirm: !!ticket }
    await studio.handle(id, 'generate', input, emit, signal)
    if (signal?.aborted) throw Error('已停止生成。')
    if (result?.type === 'error') {
      const held = result.held ? ' 本次用量未确认，会话暂保留 ¥' + result.held.toFixed(4) + ' 预算。' : ''
      throw Error(result.message + held)
    }
    if (result?.type !== 'done') throw Error('连接中断，未得到完整内容。旧版本已保留。')
    return result
  }
  return { session, quote, generate, stop: studio.stop }
}
