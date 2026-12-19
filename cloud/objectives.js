
const noExercise =
  /(?:不用|不必|不要|别|无需|禁止|不想|不再|不)(?:再|另|另外|额外)?(?:给|加|附|新|出|布置)?(?:一道|新的|任何|额外的)?(?:练习|习题|题目|题|自测)|只(?:给|要)(?:提示|图像|图形|图和|曲线|作图|画图)/
const noPlot =
  /(?:不用|不要|不必|无需|别|禁止|先不|不再)(?:给|用|加|做|做出|制作|提供|绘制|画|再画)?(?:交互|函数|曲线|任何)?(?:图形|图表|图像|图|可视化)/
const noSteps = /(?:不必|不用|不要|别|无需|跳过|略去)(?:写|给|给出)?(?:任何|详细|分步)?推导/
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
      /(?:可拖动|交互曲线|交互图|可调参数|实时作图|三维曲面|热力图|参数轨迹|作图|画出.{0,15}(?:图|曲线)|(?:画|做).{0,10}(?:曲线|散点图|函数图))/.test(
        q,
      ),
  }
}
export function requirements(g) {
  const text = []
  if (g.check)
    text.push(
      g.numeric
        ? '指定数值练习单独放在 kind=check，给完整 task 和仅含具体数字与函数的 expr，不要只给结果，不可把练习放在 explain 或提前公布解。'
        : '必须有满足要求的独立 check 块。',
    )
  if (g.derive) text.push('分步推导用 kind=derive，steps 每步一句。')
  if (g.plot) text.push('使用 kind=plot 给出本题的实时可计算图形。')
  if (g.noExercise) text.push('本轮不另出题。')
  if (g.noPlot) text.push('本轮不生成图形。')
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
          (g.noPlot && b.kind === 'plot') ||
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
export function complete(lesson, request) {
  const g = goals(request.question)
  if (request.kind === 'experiment' && !g.noPlot) g.plot = true
  cleanSequence(lesson, g)
  restateExercise(lesson, request.question)
  const needs = missing(lesson, g)
  if (needs.length) {
    lesson.missing = needs.map((k) => (k === 'check' && g.numeric ? '可计算的数值练习' : names[k]))
    lesson.warnings.push('本轮缺少' + lesson.missing.join('、') + '，可在下一次提问时明确补充。')
  }
  return lesson
}
