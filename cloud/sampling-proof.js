// Uniform sampling of a single real sinusoid. Fold modulo the *full*
// sampling frequency, not the Nyquist frequency. A negative signed result
// matters for the phase of a sine, even though frequency is reported >= 0.
const fmt = (x) => String(Number(x.toPrecision(10)))
export function aliasFrequency(f, fs) {
  if (!(Number.isFinite(f) && Number.isFinite(fs) && f >= 0 && fs > 0) || f / fs > 1e9) return null
  const k = Math.floor(f / fs + 0.5)
  const signed = f - k * fs
  return { k, signed, frequency: Math.abs(signed) }
}
function normalized(value) {
  return String(value || '')
    .normalize('NFKC')
    .replace(/\\(?:mathrm|text|operatorname)\{(Hz|kHz|MHz|GHz)\}/g, '$1')
    .replace(/\\(?:,|;|!|quad|left|right)|[ \t$]/g, '')
    .replace(/f_?\{?s\}?/gi, 'fs')
    .replace(/\\pi/g, 'π')
    .replace(/[−–]/g, '-')
}
const units = { hz: 1, khz: 1e3, mhz: 1e6, ghz: 1e9 }
const quantity = String.raw`(\d+(?:\.\d+)?)([kMG]?Hz)`
const value = (m) => Number(m[1]) * units[m[2].toLowerCase()]
const excluded =
  /误(?:答|写|算|区)|反例|错(?:误|解|算)|并非|不(?:是|等于|会|成立)|绝非|是否|[?？]|别名候选|多音|多频|多分量|两个信号|混频|欠采样带通|非均匀|抽取后|降采样后/
function explicitRates(prefix) {
  const context = prefix
    .split(/[。!！?\n；;]/)
    .at(-1)
    .slice(-200)
  let f, fs
  // Require both operands within the very same clause. Never borrow a
  // parameter from an earlier exercise, chart or example in the lesson.
  const re = new RegExp(quantity, 'gi')
  for (const m of context.matchAll(re)) {
    const before = context.slice(0, m.index),
      after = context.slice(m.index + m[0].length)
    if (/(?:^|[^\d.a-z])[-+eE]$/.test(before) || /[\d.+*/×÷^%-]$/.test(before)) continue
    const isRate = /(?:\bfs|采样率|采样频率|取样频率|抽样频率)(?:为|取|等于|是|=|设为|:)?$/i.test(before)
    const isSignal =
      /(?:\bf(?:0|_0)?|信号频率|信号的频率|信号频率为|输入频率|原频率|正弦频率)(?:取|为|是|等于|=|设为|:)?$/i.test(
        before,
      )
    if (isRate) fs = value(m)
    else if (isSignal) f = value(m)
    else if (/^(?:的)?(?:均匀)?(?:采样|取样|抽样)/.test(after)) fs = value(m)
    else if (/^(?:的)?(?:原始|模拟|连续)?(?:信号|正弦|余弦|单音|纯音|正弦波)/.test(after)) f = value(m)
  }
  return { f, fs }
}
function claimError(sentence) {
  if (excluded.test(sentence) || !/(?:采样|混叠|折叠|fs)/i.test(sentence)) return
  const claim = new RegExp(
    String.raw`(?:混叠(?:后的?|到|为|成)?(?:频率|频点)?|折叠(?:后的?|到|为|成)?(?:频率|频点)?|别名频率|等效(?:为|于|频率)|看起来像|看似|表现为|相当于|等价于)(?:是|为|等于|约为|约等于|≈|=|:|变为|变成)?(?:一个|频率为|负频率|负的?)?[-+]?` +
      quantity,
    'gi',
  )
  for (const m of sentence.matchAll(claim)) {
    const { f, fs } = explicitRates(sentence.slice(0, m.index))
    const calc = aliasFrequency(f, fs)
    if (!calc || !f || !Number.isFinite(value(m))) continue
    if (/^(?:或|还是|[*/÷×^])/.test(sentence.slice(m.index + m[0].length))) continue
    const upper = units[m[2].toLowerCase()] * 0.5001 * 10 ** -(m[1].split('.')[1]?.length || 0)
    if (Math.abs(calc.frequency - value(m)) <= upper + 1e-10 * Math.max(f, fs)) continue
    const fsText = fmt(fs),
      fText = fmt(f),
      result = fmt(calc.frequency)
    return (
      '按均匀采样独立核算，原频率 ' +
      fText +
      ' Hz，采样率 ' +
      fsText +
      ' Hz。折回第一奈奎斯特区后，频率为 |' +
      fText +
      ' − ' +
      calc.k +
      ' × ' +
      fsText +
      '| = ' +
      result +
      ' Hz。' +
      (calc.signed < 0 && Math.abs(calc.signed) !== fs / 2
        ? '有符号频率为 −' + result + ' Hz，零初相正弦要保留反号。'
        : '') +
      '请用采样率的整数倍折叠，逐项核对相位和相应结论。'
    )
  }
}
// Check equalities between elementary harmonics only. A single integer
// counterexample disproves a proposed identity; finite testing cannot prove one.
function harmonicError(sentence) {
  if (
    !sentence.includes('π') ||
    !sentence.includes('=') ||
    excluded.test(sentence) ||
    /n(?:=|为|取|是|≥|≤|>|<|属于)|偶数|奇数/.test(sentence)
  )
    return
  for (const group of sentence.replace(/\\(sin|cos)/g, '$1').split(/[，,、。\n;；:：]/)) {
    const parts = group.split('=')
    if (parts.length < 2) continue
    const terms = []
    for (const part of parts) {
      const m = part.match(
        /^([\u4e00-\u9fa5]*)(-?)(sin|cos)\((-?)(\d+(?:\.\d+)?)?[·*×]?π[·*×]?n\)(?:[\u4e00-\u9fa5]*)$/,
      )
      if (!m) continue
      const coeff = Number(m[5] || 1) * (m[4] ? -1 : 1)
      if (!Number.isFinite(coeff) || Math.abs(coeff) > 1e4) continue
      terms.push({
        text: part.slice(m[1].length),
        at: (n) => (m[2] ? -1 : 1) * Math[m[3]](coeff * Math.PI * n),
      })
    }
    if (terms.length > 1) {
      for (const n of [0, 1, 2, 3]) {
        const a = terms[0],
          b = terms.find((t) => Math.abs(t.at(n) - a.at(n)) > 1e-7)
        if (b)
          return (
            '将整数 n=' +
            n +
            ' 代入，' +
            a.text +
            ' 与 ' +
            b.text +
            ' 分别约为 ' +
            fmt(a.at(n)) +
            ' 和 ' +
            fmt(b.at(n)) +
            '，等式不成立。请重新核对离散相位，整数序号下可相差 2π 的整数倍。'
          )
      }
    }
  }
}
export function samplingProof(lesson) {
  const found = []
  for (const [index, b] of lesson.blocks.entries()) {
    const parts = [b.text, b.solution, b.observe, ...(b.steps || [])]
    const messages = new Set()
    for (const part of parts) {
      if (!part || typeof part !== 'string') continue
      for (const s of normalized(part).split(/[。!！\n;；]/)) {
        const issue = claimError(s)
        const trig = harmonicError(s)
        if (issue) messages.add(issue)
        if (trig) messages.add(trig)
      }
    }
    for (const message of [...messages].slice(0, 2)) found.push({ index, message })
  }
  return found
}
