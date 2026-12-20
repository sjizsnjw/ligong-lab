// Apply the student's explicit limits to both the OCR/text layer and the attached pages.
// This code can only remove pages from the set allowed by the file picker.
;((root) => {
  'use strict'
  const hidePictures =
    /(?:不(?:要|用|必|需|需要|允许|可以|想|希望|愿意|想要|方便|打算)?|别|禁止|取消)(?:发送|上传|附加|附上|附带|发|传|附|带|包含|加入|选用|用|使用)(?:任何|所有|全部)?(?:原图|图像|照片|扫描图|图片|插图|附图|图页|图\b)|(?:仅|只)(?:使用|选用|用|发|发送|看|读|读取)(?:纯)?(?:文字|文本)(?:层|内容)?|text\s*only|no\s+images?\b/i
  const imageOnlyControl =
    /(?:原图|图片|图像|照片|相片|插图|附图|截图|扫描件|扫描图|扫描页)(?:一律|都|全部|均)?(?:请勿|禁止|严禁|不(?:要|许|能|可|可以|必|用|允许)?|别|勿)(?:再|往云端|向模型|给模型)?(?:上传|发送|传|发|附|提供|分享|外传)|(?:只|仅)(?:可以|能|可|允许)?(?:传|发|上传|发送|提交|提供|使用|读取|看|读|允许发送|解析)(?:提取的|纯)?(?:文本|文字)|(?:请勿|严禁|禁止|不要|不许|不允许|不需要|关闭|取消|别|不)(?:再|向云端|给模型)?(?:发送|上传|发|传|附上|附加|附|使用|提供|带上)?(?:任何|全部|所有)?(?:原图|图像|照片|扫描图|照片|插图|图片|附图|截图|相片|扫描件|扫描页|原图片)/
  function picturesAllowed(value) {
    const source = String(value || '')
    const compact = source.replace(/\s+/g, '')
    return (
      !hidePictures.test(compact) &&
      !imageOnlyControl.test(compact) &&
      !/(?:text\s+only|no\s+images?)\b/i.test(source)
    )
  }
  const section =
    /(?:第\s*(?:[0-9零〇一二两三四五六七八九十百千]{1,7})|[pP]\.?\s*\d|(?:[零一二两三四五六七八九十百千〇\d]+)(?:页|张幻灯片)|尾页|末页|首页|最后一页|前.{1,5}页|pages?\s*\d)/i
  const omission =
    /(?:跳过|略过|去掉|排除|忽略|删去|屏蔽|剔除|除去|除掉|免传|(?:不要|不必|请勿|不能|不可|不许|不需要|不想|不愿意|不希望|不想要|不打算|不方便|不允许|别|不得|勿|禁止|不)(?:再|向云端|给模型|向模型|可以|允许|把|将)?(?:提供|查看|附带|附加|上传|发送|发|传|看|读|选|用|处理|参考|包含|包括|取|交给|分析|阅读|读取|分享|公开|泄露|给模型|作为|让模型|导入|放进|添加|选取)|(?:不要|别|不需|除了?|不想)[把将]?(?=第|p\.?\s*\d|page\s*\d|首页|末页|尾页|最后一页|前.{1,4}页)|(?:把|将)(?=.{1,30}(?:去掉|排除|删除|删掉|剔除|跳过|隐藏|屏蔽))|\b(?:exclude|skip|except|omit|excluding|ignore|do not send|don't send)\b)/i
  function phrases(source) {
    return source
      .replace(
        /([零一二两三四五六七八九十百千〇\d])\s*[,，]\s*(?=[零一二两三四五六七八九十百千〇\d])/gu,
        '$1、',
      )
      .replace(
        /(页|幻灯片|工作表)\s*[,，]\s*(?=第[零一二两三四五六七八九十百千〇\d]+(?:页|张幻灯片|个工作表))/gu,
        '$1、',
      )
      .split(/[，,。；;！!？?\n]+/u)
  }
  function exclusion(clause) {
    const text = clause
      .normalize('NFKC')
      .replace(/[ \t　]+/g, ' ')
      .trim()
    const compact = text.replace(/ /g, '').replace(hidePictures, '').replace(imageOnlyControl, '')
    const at = compact.search(section)
    const omit = omission.exec(compact) || (picturesAllowed(text) && omission.exec(text))
    const confidential =
      /(?:有|包含|是|涉及|属于|放着|写了|带有|含有|含|保护|泄露)(?:我|我们|本人的?|我的|学生的?)?(?:个人|私密|敏感|真实|私人)?(?:隐私|学号|姓名|电话号码|住址|证件|联系方式|身份证|密钥|口令|密码)|(?:个人隐私|个人信息|隐私页|保密页|敏感信息|请保密|严禁外传|不对外|隐私内容|隐私数据)/.test(
        compact,
      )
    if (at < 0) return !!omit || confidential
    if (confidential) return true
    const suffix = compact.slice(at)
    if (
      /(?:页|幻灯片|工作表)(?:的内容|这页|有隐私|包含隐私|是隐私|请|就|都|有个人信息|资料)?(?:保密|除外|以外|之外|不要上传|除去|别发|不传|请排除|跳过|忽略|移除|去掉|剔除|除掉|删掉|不要$|不允许上传)/.test(
        suffix,
      )
    )
      return true
    if (
      /(?:[pP]\.?(?:\d+)|pages?\d+|第.{1,6}页)(?:是)?(?:隐私|涉密|保密|除外|不能传|不要$|别传|不分享|避免上传)/i.test(
        suffix,
      )
    )
      return true
    if (!omit) return false
    if (
      omit.index > at &&
      /(?:不要|别|不)(?:直接)?(?:发|看|给|用)(?:答案|解析|解答|公式|结果|提示|计算器|软件|手机|参考答案|例子|图片|代码)/.test(
        compact.slice(omit.index),
      )
    )
      return false
    return true
  }
  // Use picker order for explicit references like “第 2 份资料”. Local
  // aliases disambiguate identical filenames but never reach the request.
  function ordered(selected, raw) {
    const tags = new Map()
    const number = (t) =>
      t === '两' ? 2 : /^[0-9]+$/.test(t) ? Number(t) : '〇一二三四五六七八九十'.indexOf(t)
    const substitute = (whole, digit) => {
      const index = number(digit) - 1
      if (index < 0 || !selected[index])
        throw Error('指定的第 ' + digit + ' 份资料不在当前选择中，请核对文件顺序。')
      const tag = '所选附件序号' + (index + 1) + '号'
      tags.set(index, tag)
      return '《' + tag + '》'
    }
    const query = raw
      .replace(/[０-９]/g, (d) => String.fromCharCode(d.charCodeAt(0) - 65248))
      .replace(
        /第\s*([0-9]{1,3}|[一二两三四五六七八九十])\s*(?:份(?:资料|材料|文件|文档|附件|讲义|课件|笔记|作业|试卷)?|个(?:资料|文件|文档|附件|表格|课件)|本(?:书|教材|讲义))/gu,
        substitute,
      )
    const docs = selected.map((d, i) =>
      tags.has(i)
        ? { ...d, name: tags.get(i) + (String(d.name || '').match(/\.[a-zA-Z0-9]{1,10}$/)?.[0] || '') }
        : d,
    )
    return { query, docs, tagged: tags.size > 0 }
  }
  function resolve(selected, question) {
    const warnings = []
    const raw = String(question || '')
    const {
      query: source,
      docs,
      tagged,
    } = selected.length ? ordered(selected, raw) : { query: raw, docs: selected, tagged: false }
    selected = docs
    if (tagged) warnings.push('按本次所选文件的显示顺序定位资料，请核对文件名及页码。')
    const imagesAllowed = picturesAllowed(source)
    let query = source,
      permitted = selected
    if (!selected.length)
      return { refs: new Set(), files: [], missing: [], query, warnings, imagesAllowed, hasExclusions: false }
    const clauses = phrases(source)
    const excluded = new Map(),
      include = []
    for (const clause of clauses) {
      if (!exclusion(clause)) {
        include.push(clause)
        continue
      }
      let limit = Materials.scope(selected, clause)
      if (!limit.refs.size && /(?:隐私|个人|学号|敏感|保密|身份证|手机号)/.test(clause)) {
        const p = clause
          .normalize('NFKC')
          .match(/(?:^|[^\w])[pP]\.?\s*(\d{1,6})(?=\s*(?:含|有|是|为|属|涉及))/)
        if (p) limit = Materials.scope(selected, '第' + p[1] + '页')
      }
      if (!limit.refs.size) {
        if (limit.namedIds?.length) {
          for (const id of limit.namedIds)
            excluded.set(id, new Set(selected.find((f) => f.id === id).pages.map((p) => p.number)))
          continue
        }
        if (/第.{1,20}页|尾页|末页|首页|最后一页|(?:p\.?|page)\s*\d/i.test(clause))
          throw Error('未能确认哪些页需要排除。请在资料预览中限定实际可用的页码。')
        include.push(clause)
        continue
      }
      if (limit.refs.has(0) || limit.missing.length)
        throw Error('要排除的页码超出已选范围。请在资料预览中核对允许使用的页码。')
      if (limit.refs.size > 1 && /(?:只|仅)(?:读|看|要|发|参考|使用|选)|改为|但(?:请|要)|其余/.test(clause))
        throw Error('这句话同时指定了要使用和要排除的页面，请用逗号隔开两个要求，或在资料中限定页码。')
      for (const file of limit.files) {
        if (!excluded.has(file.id)) excluded.set(file.id, new Set())
        for (const page of file.pages) excluded.get(file.id).add(page.number)
      }
    }

    if (excluded.size) {
      query = include.join('，')
      permitted = selected
        .map((f) => ({ ...f, pages: f.pages.filter((p) => !excluded.get(f.id)?.has(p.number)) }))
        .filter((f) => f.pages.length)
      if (!permitted.length) throw Error('排除指定页后没有可用材料，请在资料预览中核对页码。')
      warnings.push('已排除指定资料或页码的文字与附图。请检查下方实际发送的资料。')
    }
    const bound = Materials.scope(permitted, query)
    const namedOnly =
      tagged ||
      /(?:仅|只|就|单独)(?:要|需|想|看|读|对比|比较|参考|处理|分析|用|上传|发送|发|附|选择|使用|阅读|读取|讲|保留|扫描|检查|研究|解析|练习|学习)|\bonly\b/i.test(
        query,
      )
    if (namedOnly && !bound.refs.size && bound.namedIds?.length) {
      const names = new Set(bound.namedIds)
      bound.files = permitted.filter((d) => names.has(d.id))
    } else if (!bound.refs.size) bound.files = permitted
    if (bound.files.length < permitted.length)
      warnings.push('已按本次问题限定资料，其他文件的原文及附图不发送。')
    return { ...bound, query, warnings, imagesAllowed, hasExclusions: excluded.size > 0 }
  }
  const api = Object.freeze({ resolve, picturesAllowed })
  if (typeof module !== 'undefined' && module.exports) module.exports = api
  root.SourceScope = api
})(globalThis)
