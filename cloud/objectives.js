import { samplingProof } from './sampling-proof.js?v=598d049df80c7538'
import { numericProof } from './numeric-proof.js?v=598d049df80c7538'

const noExercise =
  /(?:不需要|不用|不必|不要|别|无需|禁止|不想|不再|不)(?:再|另|另外|额外)?(?:给|加|附|新|出|做|布置)?(?:一道|新的|任何|额外的)?(?:练习|习题|题目|题|自测)|(?:只给|只要|仅需|仅给|只需|仅|只)(?:一点|个)?(?:提示|图像|图形|图和|曲线|作图|画图|讲解|听讲|答案|结论)/
const noPlot =
  /(?:不需要|不用|不要|不必|无需|别|禁止|先不|不再|关掉|关闭)(?:给|用|加|做|做出|制作|提供|绘制|画|再画)?(?:交互式?|函数|曲线|任何)?(?:图形|图表|图像|图|可视化|实验|仿真|交互)|(?:只要|只用|仅用)文字/
const noSteps = /(?:不必|不用|不要|别|无需|跳过|略去)(?:写|给|给出)?(?:任何|详细|分步)?推导/
const visualRelation =
  /波形|轨迹|动态图|交互演示|采样(?:率|频率|周期|定理|与混叠)|随.{1,14}(?:变化|增大|减小)|(?:曲线|采样点|参数).{0,14}(?:关系|对照|观察)/
export function goals(q) {
  const wantNumber =
    /(数值|计算|填空)(练习|题|自测)|(?:出|给).{0,12}(?:题|练习).{0,60}(?:数值|计算|算出)|可(?:自动|独立)?判分/.test(
      q,
    )
  return {
    noExercise: noExercise.test(q),
    noPlot: noPlot.test(q),
    noSteps: noSteps.test(q),
    check:
      !noExercise.test(q) &&
      (wantNumber ||
        /(?:留|给|出|做|附|加).{0,11}(?:练习|自测题|验证题|一道.{0,5}题|变式)|让我(?:先|独立)?(?:算一算|练习|自测)/.test(
          q,
        )),
    numeric: wantNumber,
    derive:
      !noSteps.test(q) &&
      /(?:分步|逐步|一步步|一步一步|详细|完整|每一步).{0,8}推导|推导.{0,6}(?:分步|每一步)/.test(q),
    plot:
      !noPlot.test(q) &&
      /(?:拖动|滑块|交互式?(?:曲线|图|实验|仿真)|可调(?:节)?参数|(?:调节|改变).{0,15}(?:观察|实时|看看)|实时作图|三维曲面|热力图|参数轨迹|作图|画出.{0,15}(?:图|曲线)|(?:画|做).{0,10}(?:曲线|散点图|函数图))/.test(
        q,
      ),
  }
}
// Use the same interpretation when drafting the model request and checking the
// finished lesson. Preferences never override an explicit request in this turn.
export function lessonGoals(input) {
  const q = input.question || ''
  const g = goals(q)
  if (input.kind === 'experiment') {
    g.plot = !g.noPlot
    return g
  }
  const prefs = goals(input.profile || '')
  const whole = input.wholeLesson === true
  const hint = /(?:只给|只要|仅需|仅给|只需|仅|只)(?:一点|个)?提示/.test(q)
  const openOnly =
    /(?:只|仅)(?:留|出|要|给)?(?:简答|证明|开放|论述)题|(?:不要|不用|不需|不需要)(?:出|做)?(?:计算|数值)题/
  g.noExercise ||= !g.check && prefs.noExercise
  g.noSteps ||= hint || (!g.derive && prefs.noSteps)
  g.noPlot ||= input.inlineExperiments === false || (!g.plot && (hint || prefs.noPlot))
  if (!g.check && !g.noExercise && whole) {
    g.check = true
  }
  if (whole && g.check) g.numeric = !openOnly.test(q) && (g.numeric || !openOnly.test(input.profile || ''))
  g.derive = !g.noSteps && (g.derive || (whole && prefs.derive))
  g.plot = !g.noPlot && (g.plot || (whole && prefs.plot))
  if (whole && !g.noPlot && visualRelation.test(q)) g.plot = true
  return g
}
export function requirements(g) {
  const text = []
  if (g.check)
    text.push(
      g.numeric
        ? '至少一道独立数值练习单独放在 kind=check。task 只求一个数，expr 全部代入具体数值，无自由变量；solution 的核算式必须与 expr 相同。不提前公布解。符号表达式、判断和证明另设开放题。'
        : '必须有满足要求的独立 check 块。',
    )
  if (g.derive) text.push('分步推导用 kind=derive，steps 每步一句。')
  if (g.plot) text.push('使用 kind=plot 给出本题的实时可计算图形。')
  if (g.noExercise) text.push('本轮不另出题。')
  if (g.noPlot) text.push('本轮关闭互动图形与实验，不输出 plot 或 flow。')
  if (g.noSteps) text.push('本轮省略推导。')
  return text.join('')
}
function unpack(b, g) {
  if (!g.derive || !['explain', 'derive'].includes(b.kind) || b.steps?.length || !b.text) return b
  const matches = [
    ...b.text.matchAll(
      /(?:^|\n)[ \t]*(?:\*{2})?(?:(?:步骤|第)\s*)?([1-9]|1[0-4])\s*(?:步[：:]?|[.)、:：])(?:\*{2})?[ \t]*/g,
    ),
  ]
  if (matches.length < 2 || !matches.every((m, i) => Number(m[1]) === i + 1)) return b
  const steps = matches.map((m, i) => b.text.slice(m.index + m[0].length, matches[i + 1]?.index).trim())
  if (steps.some((s) => !s || s.length > 1200)) return b
  return { ...b, kind: 'derive', text: b.text.slice(0, matches[0].index).trim(), steps }
}
export function cleanSequence(lesson, g) {
  const wanted = lesson.blocks
    .map((b) => unpack(b, g))
    .filter(
      (b) =>
        !(
          (g.noExercise && b.kind === 'check') ||
          (g.noPlot && (b.kind === 'plot' || b.kind === 'flow')) ||
          (g.noSteps && b.kind === 'derive')
        ),
    )
  if (wanted.length) lesson.blocks = wanted
  else throw Object.assign(Error('模型只给出了本轮明确不需要的内容。请补充本轮具体目标。'), { status: 502 })
  return lesson
}
export function missing(lesson, g) {
  const tests = lesson.blocks.filter((b) => b.kind === 'check')
  const needs = []
  if (g.check && (!tests.length || (g.numeric && !tests.some((b) => ChartCheck.checkAnswer(b)))))
    needs.push('check')
  if (g.plot && !lesson.blocks.some((b) => b.kind === 'plot')) needs.push('plot')
  if (g.derive && !lesson.blocks.some((b) => b.kind === 'derive' && b.steps?.length > 1)) needs.push('derive')
  return needs
}
const names = { check: '独立练习', plot: '交互图形', derive: '分步推导' }
export function restateExercise(lesson, q) {
  const checks = lesson.blocks.filter((b) => b.kind === 'check')
  if (checks.length !== 1) return
  const b = checks[0]
  const part = q.match(
    /(?:题目指定|练习(?:题)?条件(?:为|是|[:：])|题设(?:为|是|[:：])|题目(?:要求|为|是|[:：]))\s*([^。！？\n]{4,500})/,
  )
  if (!part) return
  const given = part[1].trim()
  const numbers = given.match(/\d+(?:\.\d+)?/g) || []
  if (
    numbers.length &&
    numbers.some(
      (v) =>
        !new RegExp('(?:^|[^\\d.])' + v.replace('.', '\\.') + '(?:$|[^\\d.])').test(b.text + ' ' + b.task),
    )
  ) {
    b.task = '原题指定条件　' + given + '。\n' + b.task
  }
}
// An exercise is a single graded quantity or a self-assessment. Never guess a
// value for a free variable, coerce a proof to a number, or manufacture an
// exercise from the demo graph. The author can repair the actual task instead.
function reviewExercises(lesson) {
  const issues = []
  const chart =
    /(?:在|根据|利用|参照|借助|通过|回到|对照|使用|从|观察|结合)(?:上方|下方|上面|下面|上述|前面|下列|之前|先前|本节|所给|此|该|本|这张|这幅|刚才|上|下)?的?(?:图形|图表|图像|图中|图上|图示|交互式?(?:图|实验))|(?:上图|下图|图中|滑块|拖动|调节.{1,15}验证)/
  const symbolic =
    /(?:写出|给出|列出|求出?|推导).{0,25}(?:表达式|通项|通式|解析式|关系式|公式|函数式)|(?:证明|判断|解释|说明理由|说明.{0,12}含义|画出|作图|是否|分别(?:求|计算)|哪些|为什么)/
  for (const [index, b] of lesson.blocks.entries()) {
    if (b.kind !== 'check') continue
    const at = '第 ' + (index + 1) + ' 段练习'
    let linked = false
    for (const field of ['task', 'text', 'hint', 'solution']) {
      const value = b[field]
      if (!value || !chart.test(value)) continue
      linked = true
      b[field] = value
        .split(/(?<=[。！？\n])/)
        .filter((s) => !chart.test(s))
        .join('')
        .trim()
    }
    if (linked) {
      issues.push(at + '要求用图验证，练习应可独立完成。调参和图示验证只放在同条件实验中。')
      if (!b.task || !/(?:求|多少|计算|推导|写出|解释|判断|确定|说明|证明|[？?])/.test(b.task)) {
        lesson.blocks[index] = {
          kind: 'explain',
          title: '练习条件待核对',
          refs: b.refs || [],
          text: '这道题依赖未核对的图示条件，暂不用于作答和评分。',
        }
        continue
      }
    }
    if (!b.expr) continue
    let target = ChartCheck.checkAnswer(b)
    // An unrequested tolerance wider than a nonzero result would mark zero
    // correct, particularly for SI values with negative powers of ten.
    if (
      target &&
      !target.rounded &&
      target.number !== 0 &&
      b.tolerance >= Math.abs(target.number) &&
      !/(?:误差|容差|允许偏差).{0,12}\d/.test(b.task)
    ) {
      delete b.tolerance
      target = ChartCheck.checkAnswer(b)
    }
    const problem =
      !target || /\bx\b/.test(b.expr)
        ? '的算式不能独立求值。明确题目求值位置，代入全部数值，不能保留自由变量或只填答案。'
        : symbolic.test(b.task)
          ? '要求表达式、判断或多项作答。分拆为开放题和一道只求单个具体数值的独立题。'
          : !NumericReview.consistent(b, target)
            ? '的解析和评分算式未能互相核对。请核对数值、单位及舍入要求，解析末行写核算式并与 expr 一致。'
            : ''
    if (problem) {
      issues.push(at + problem)
      b.expr = ''
      b.mistakes = []
      delete b.tolerance
      if (problem.includes('解析')) b.solution = ''
      continue
    }
    if (b.mistakes?.length)
      b.mistakes = b.mistakes.filter((m) => {
        try {
          const n = Scene.evaluate(m.expr)
          return Number.isFinite(n) && !ChartCheck.matches(target, n)
        } catch {
          return false
        }
      })
  }
  return issues
}
// Compare only explicit motion claims about a uniquely named, constant
// point with the coordinates of that very diagram. Do not infer motion
// from the student's topic, animation, changing radii or relative position.
export function geometryProof(lesson) {
  const issues = []
  const compact = (s) =>
    String(s || '')
      .normalize('NFKC')
      .replace(/[\s$\x60*{}]/g, '')
  const motion =
    /^(?:(?:和|与|及|、)(?:点)?[A-Z]\d{0,2}点?)?(?:的)?(?:位置|坐标|横坐标|纵坐标)?(?:也|均|都|一起|就|会|将|跟着|同时|随之|发生|向[左右上下]|[左右上下]){0,4}(?:随(?:之|[A-Za-z0-9_]{1,16}|参数|滑杆|滑块)(?:的?(?:增大|增多|增加|减小|变化|改变))?而?)?(?:移动|改变|变化|增大|减小|变大|变小|平移|偏移)(?!速度|距离|量|范围|率|方向|幅度|路径)/
  for (const [index, b] of lesson.blocks.entries()) {
    if (b.kind !== 'plot' || !b.scene?.params?.length || !b.scene.shapes?.length) continue
    const points = b.scene.shapes
      .filter((s) => s.kind === 'point')
      .map((s) => ({
        ...s,
        name: compact(Scene.pointSymbol(s.label)).replace('_', ''),
      }))
    for (const { x, y, name } of points) {
      if (!name || points.filter((p) => p.name === name).length !== 1) continue
      if (![x, y].every((v) => typeof v === 'string' && /^[0-9.eE+\-*/()^ ]{1,100}$/.test(v))) continue
      let a, c
      try {
        a = Scene.evaluate(x)
        c = Scene.evaluate(y)
      } catch {
        continue
      }
      if (![a, c].every(Number.isFinite)) continue
      const subject = new RegExp('(?<![A-Za-z0-9_])' + name + '(?![A-Za-z0-9_])点?', 'g')
      const sentences = compact((b.text || '') + '。' + (b.observe || ''))
        .replace(/([A-Z])_(?=\d)/g, '$1')
        .split(/[。!;\n]/)
      if (
        sentences.some((sentence) => {
          if (
            /[?吗]|是否|怎么|怎样|如何|猜测|预测|假设|误以为|如果|若|相对|视角|屏幕|缩放|滚动|认为|并非/.test(
              sentence,
            )
          )
            return false
          for (const match of sentence.matchAll(subject)) {
            if (/(?:不|没|无|未|禁止|错误|避免|防止)[^,，:]{0,6}$/.test(sentence.slice(0, match.index)))
              continue
            const rest = sentence.slice(match.index + match[0].length).split(/[,，:]/, 1)[0]
            if (!/不|无|未|没|错误|错的|假如/.test(rest) && motion.test(rest)) return true
          }
          return false
        })
      )
        issues.push({
          index,
          message:
            '图中点 ' +
            name +
            ' 的坐标固定为 (' +
            a +
            ', ' +
            c +
            ')，改变滑杆时该点不移动。可对照图例中的实时坐标检查。',
        })
    }
  }
  return issues
}
// A clear numerical contradiction must not become a worked answer when
// the optional second call fails or the student requested a single call.
function verifyClaims(lesson) {
  const issues = [],
    byBlock = new Map()
  for (const { index, message } of [
    ...samplingProof(lesson),
    ...numericProof(lesson),
    ...geometryProof(lesson),
  ]) {
    if (!byBlock.has(index)) byBlock.set(index, new Set())
    byBlock.get(index).add(message)
  }
  for (const [index, messages] of byBlock) {
    const original = lesson.blocks[index]
    const text = [...messages].join('\n')
    issues.push('第 ' + (index + 1) + ' 段有数值矛盾。' + text)
    const correction = '原讲解中的数值未通过复算，暂不使用这一段。\n' + text
    if (original.kind === 'plot') {
      original.text = correction
      original.observe = ''
    } else {
      lesson.blocks[index] = {
        kind: 'explain',
        title: '数值核对',
        text: correction,
        refs: original.refs || [],
      }
    }
  }
  if (issues.length)
    lesson.warnings.push('有 ' + byBlock.size + ' 段数值存在矛盾，已标出复算结果。相关段落不用于评分。')
  return issues
}
export function complete(lesson, request) {
  const g = lessonGoals(request)
  cleanSequence(lesson, g)
  restateExercise(lesson, request.question || '')
  const whole = request.wholeLesson === true && request.kind !== 'experiment'
  // For an upload without a question, the actual topic first becomes known
  // when the lesson returns. Use the same test on the generated title.
  if (whole && !g.noPlot && visualRelation.test(lesson.title || '')) g.plot = true
  const issues = verifyClaims(lesson)
  const exerciseIssues = request.kind !== 'experiment' ? reviewExercises(lesson) : []
  issues.push(...exerciseIssues)
  if (exerciseIssues.length)
    lesson.warnings.push('部分练习条件或评分依据未通过核对。已移除不可靠的看图要求，无法核实的作答仅供自评。')
  if (
    whole &&
    !g.noExercise &&
    !lesson.blocks.some(
      (b) => b.kind !== 'check' && (b.text || b.steps?.length || b.rows?.length || b.nodes?.length),
    )
  )
    issues.push('缺少本节课的实质讲解。应讲清题意、方法与推导过程。')
  const needs = missing(lesson, g)
  if (needs.length) {
    lesson.missing = needs.map((k) => (k === 'check' && g.numeric ? '可计算的数值练习' : names[k]))
    lesson.warnings.push('本次讲解缺少' + lesson.missing.join('、') + '。可以在课后补充。')
    if (whole) issues.push('请结合本节内容补齐' + lesson.missing.join('、') + '。')
  }
  if (whole && issues.length) lesson.assessmentIssues = [...new Set(issues)].slice(0, 8)
  return lesson
}
