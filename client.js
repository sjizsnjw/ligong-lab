// Loaded only on the static site. No API credentials in browser storage, URL or page markup.
const ModelClient = (() => {
  const scope = new URL('.', document.currentScript.src).pathname
  const options = [
    ['deepseek-flash', 'DeepSeek Flash'],
    ['deepseek-v4-pro', 'DeepSeek V4 Pro'],
  ]
  let client,
    generation = 0

  async function session(action = 'status', key, limit) {
    if (action === 'disconnect') {
      disconnect()
      return { connected: false }
    }
    if (action !== 'connect' && !client) return { connected: false }
    if (action === 'connect') {
      if (globalThis.studyBlocked || !window.isSecureContext || window.top !== window.self)
        throw Error('请在系统浏览器中直接打开研习室的 HTTPS 页面。')
      const check = generation
      let factory
      try {
        factory = await import('./cloud/runtime.js?v=598d049df80c7538')
      } catch {
        throw Error('云端连接组件加载失败，请检查网络并刷新，或使用新版浏览器。')
      }
      if (check !== generation) throw Error('临时密钥会话已取消。')
      client ||= factory.createClient()
    }
    return current().session(action, key, limit)
  }
  function current() {
    if (!client) throw Error('本页还没有临时密钥。请先打开 DeepSeek 设置。')
    return client
  }
  function disconnect() {
    generation++
    client?.stop()
    client = undefined
    const field = document.getElementById('provider-secret')
    if (field) field.value = ''
  }
  window.addEventListener('pagehide', disconnect)
  window.addEventListener('pageshow', (event) => {
    if (event.persisted && document.querySelector('#provider, #confirm-plan, #confirm-gen')) {
      document.getElementById('dialog')?.close()
    }
  })
  const quote = async (request) => current().quote(request)
  const generate = async (...args) => current().generate(...args)
  return Object.freeze({ web: true, scope, session, quote, generate, options })
})()
