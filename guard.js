// This tiny classic script also works when an older webview cannot parse the main application.
;(function () {
  var issue = ''
  if (window.top !== window.self || !window.isSecureContext) {
    issue = '请复制网站的 HTTPS 地址，在系统浏览器中直接打开。'
  } else {
    try {
      new RegExp('(?<!a)b')
      if (
        !window.crypto.subtle ||
        !window.crypto.randomUUID ||
        !window.structuredClone ||
        !window.HTMLDialogElement ||
        !HTMLDialogElement.prototype.showModal ||
        !Array.prototype.at ||
        !window.indexedDB ||
        !window.ReadableStream
      )
        throw Error()
    } catch (err) {
      issue = '此浏览器缺少必要功能，请更新系统，使用新版 Safari、Chrome 或 Edge 打开。'
    }
  }
  window.studyBlocked = !!issue
  // Keep a slow or interrupted connection from leaving a completely blank screen.
  if (!issue) {
    var timer = setTimeout(function () {
      var message = document.getElementById('web-opening-text')
      if (!message) return
      message.textContent = '载入较慢，请检查网络。'
      var retry = document.getElementById('web-retry')
      retry.hidden = false
      retry.onclick = function () {
        window.location.reload()
      }
    }, 12000)
    document.addEventListener('DOMContentLoaded', function () {
      var start = document.getElementById('web-opening')
      if (!start) return
      function finish() {
        if (document.querySelector('#page > *, .storageWarning')) {
          clearTimeout(timer)
          observer.disconnect()
          start.remove()
        }
      }
      var observer = new MutationObserver(finish)
      observer.observe(document.body, { childList: true, subtree: true })
      finish()
    })
  }
  if (issue) {
    document.addEventListener('DOMContentLoaded', function () {
      var view = document.createElement('main')
      view.style.cssText = 'max-width:32em;margin:15vh auto;padding:24px;line-height:1.8'
      var title = document.createElement('h2')
      title.textContent = '理工研习室 V1.0'
      view.appendChild(title)
      view.appendChild(document.createTextNode(issue))
      document.body.textContent = ''
      document.body.appendChild(view)
    })
  }
})()
