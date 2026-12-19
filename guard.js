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
