
// Share the renderer's lexical scopes and sampling grid. A short list of
// floating-point probes can miss narrow domains and valid integer sequences.
export function plotProblems(lesson, sources) {
  const problems = []
  for (const [i, b] of lesson.blocks.entries()) {
    if (b.kind !== 'plot' || (b.columns?.length && !sources)) continue
    try {
      const { scene } = ChartCheck.prepare(b, sources)
      const { curves, unused, limited, issue } = Scene.inspect(scene)
      if (unused.length) throw Error('未接入图形、方程或指标表达式的参数 ' + unused.join('、'))
      if (issue) throw Error(issue)
      for (const c of curves) {
        if (c.integers && !c.points.length) throw Error('横轴范围内没有可安全表示的整数采样点。')
        if (!c.points.some(([, y]) => Number.isFinite(y)))
          throw Error(
            limited
              ? '曲线计算量超出上限，请缩小求和或积分范围。'
              : '当前采样点无法计算曲线值，请检查定义域或缩小横轴范围。',
          )
      }
    } catch (e) {
      problems.push({ i, why: e.message })
    }
  }
  return problems
}
// A bad chart cannot silently pass as a working experiment. The lesson
// renderer still lets the student inspect or edit the original expression.
export function checkPlots(lesson, request = {}) {
  const problems = plotProblems(lesson, request.sources || [])
  for (const { i, why } of problems)
    lesson.warnings.push('第 ' + (i + 1) + ' 块图形未通过计算校验。' + why.slice(0, 220))
  if (
    request.kind === 'experiment' &&
    problems.length &&
    problems.length === lesson.blocks.filter((b) => b.kind === 'plot').length
  ) {
    lesson.missing = [...new Set([...(lesson.missing || []), '可运行的交互实验'])]
  }
  return problems
}
