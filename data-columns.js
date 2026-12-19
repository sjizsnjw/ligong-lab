// Numeric plots may bind only to the named columns of the attributed excerpt.
// CSV/TSV use the first nonblank row as headers; Excel uses explicit addresses.
// Never evaluate formulas, infer units, sort rows, or skip a malformed point.
;(() => {
  'use strict'
  const fail = (s) => {
    throw new Error(s)
  }
  const maxRows = 1500,
    maxColumns = 64,
    maxChars = 96000
  const digits = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i
  const cell = /^([A-Z]{1,3})([1-9]\d{0,6})[ ]+(.*)$/
  function delimited(text, sep) {
    const rows = []
    let row = [],
      value = '',
      quoted = false,
      after = false
    function push() {
      if (row.length >= maxColumns) fail('单表最多 64 列。')
      row.push(value.trim())
      value = ''
      after = false
    }
    for (let i = 0; i <= text.length; i++) {
      const c = i === text.length ? '\n' : text[i]
      if (quoted) {
        if (c !== '"') value += c
        else if (text[i + 1] === '"') {
          value += '"'
          i++
        } else {
          quoted = false
          after = true
        }
      } else if (c === sep) push()
      else if (c === '\n') {
        if (row.length || value.trim() || after) {
          push()
          rows.push(row)
          if (rows.length > maxRows + 1) fail('单表最多 1500 行数据，请先选择需要的范围。')
        }
        row = []
        value = ''
      } else if (after) {
        if (!/\s/.test(c)) fail('引号后有额外内容，请检查表格分隔符。')
      } else if (c === '"') {
        if (value.trim()) fail('单元格中的双引号需要按 CSV 规则转义。')
        value = ''
        quoted = true
      } else value += c
    }
    if (quoted) fail('CSV 引号未闭合，请选取完整的表格。')
    return rows
  }
  function spreadsheet(lines) {
    let labels = [],
      previous = 0
    return lines.map((line, i) => {
      const map = new Map()
      let row = 0
      for (const field of line.split('\t')) {
        const match = field.match(cell)
        if (!match) fail('XLSX 单元格缺少行列地址，请核对引用片段。')
        const [, column, n, value] = match
        if (map.has(column) || (row && row !== Number(n)) || Number(n) <= previous)
          fail('XLSX 存在重复、混排或乱序地址。')
        row = Number(n)
        map.set(column, value.trim())
        if (map.size > maxColumns) fail('单表最多 64 列。')
      }
      previous = row
      if (!i) labels = [...map.keys()]
      else if ([...map.keys()].some((k) => !labels.includes(k))) fail('XLSX 存在无表头的数据列。')
      return labels.map((key) => map.get(key) ?? '')
    })
  }
  function table(source) {
    const ref = source?.id
    if (typeof ref !== 'string' || !/^[A-Za-z0-9_-]{1,18}$/.test(ref)) fail('引用编号无效。')
    if (typeof source.text !== 'string' || !source.text.trim()) fail(ref + ' 未提供表格文字。')
    if (source.text.length > maxChars) fail(ref + ' 片段过长，请缩小到 96000 字以内。')
    const text = source.text
      .replace(/^\uFEFF/, '')
      .replace(/\r\n?/g, '\n')
      .replace(/^\n+|\n+$/g, '')
    const lines = text.split('\n').filter((line) => line.trim())
    if (lines.length < 2) fail(ref + ' 需要包含表头和至少一行数据。')
    const first = lines[0],
      isSheet = first.includes('\t') && first.split('\t').every((v) => cell.test(v))
    if (isSheet && lines.length > maxRows + 1) fail('单表最多 1500 行数据，请先选择需要的范围。')
    const [headers, ...rows] = isSheet
      ? spreadsheet(lines)
      : delimited(text, first.includes('\t') ? '\t' : ',')
    if (!headers || headers.length < 2 || !rows.length || headers.every((h) => digits.test(h)))
      fail(ref + ' 缺少可识别表头。请使用带列名的 CSV、TSV 或 XLSX。')
    if (
      headers.some((h) => !h || h.length > 80 || h.includes('\n')) ||
      new Set(headers).size !== headers.length
    )
      fail(ref + ' 表头须非空、唯一且不超过 80 字。')
    const wrong = rows.findIndex((row) => row.length !== headers.length)
    if (wrong !== -1) fail(`${ref} 第 ${wrong + 1} 条数据列数不符，请选择完整表格。`)
    return { ref, headers, rows }
  }
  function tables(sources) {
    if (!Array.isArray(sources)) return []
    if (sources.length > 180) fail('最多同时检查 180 份引用。')
    const result = []
    for (const source of sources) {
      try {
        result.push(table(source))
      } catch {
        /* Ordinary prose is not a data table. Binding below reports exact errors. */
      }
    }
    return result
  }
  function asNumber(s, ref, i, column) {
    const context = `${ref} 第 ${i + 1} 条数据的「${column}」`
    if (!s) fail(context + '为空。请补全选中列，不能自动补零。')
    if (s.startsWith('=')) fail(context + '含公式。请先在原表核实计算结果，再粘贴为值。')
    const v = s.replace(/^−/, '-')
    if (!digits.test(v)) fail(context + '必须为纯数值。请先处理单位、百分号、日期或千分位。')
    const n = Number(v)
    if (
      !Number.isFinite(n) ||
      Math.abs(n) > 1e100 ||
      (n === 0 && /[1-9]/.test(v.split(/e/i)[0])) ||
      (/^[+-]?\d+$/.test(v) && !Number.isSafeInteger(n))
    )
      fail(context + '超出可安全绘图的数值范围。')
    return n
  }
  function series(sources, columns) {
    if (!Array.isArray(columns) || !columns.length || columns.length > 5) fail('请选择 1 至 5 组原始列。')
    if (!Array.isArray(sources) || sources.length > 180) fail('引用列表无效或过长。')
    const cache = new Map()
    return columns.map((spec) => {
      const { ref, x, y, style = 'scatter' } = spec || {}
      if (typeof ref !== 'string' || typeof x !== 'string' || typeof y !== 'string' || !x || !y)
        fail('数据列需要来源编号与横、纵坐标列名。')
      if (!['scatter', 'line', 'bars'].includes(style)) fail('不支持该数据图样式。')
      if (!cache.has(ref)) {
        const hits = sources.filter((s) => s?.id === ref)
        if (hits.length !== 1) fail('没有唯一对应的引用，请核对来源编号。')
        cache.set(ref, table(hits[0]))
      }
      const { headers, rows } = cache.get(ref)
      const a = headers.indexOf(x),
        b = headers.indexOf(y)
      if (a < 0 || b < 0)
        fail(ref + ' 列名不匹配。可用原始列为「' + headers.slice(0, 10).join('」「') + '」。')
      if (style === 'line' && rows.length < 2) fail('折线图至少需要两行数据。')
      const points = rows.map((row, i) => [asNumber(row[a], ref, i, x), asNumber(row[b], ref, i, y)])
      const label = (ref + ' · ' + y + ' 对 ' + x).slice(0, 80)
      return { label, style, points }
    })
  }

  function sum(values) {
    let s = 0,
      c = 0
    for (const v of values) {
      const y = v - c,
        t = s + y
      c = t - s - y
      s = t
    }
    return s
  }

  // Solve the scaled Vandermonde problem by Householder QR. Forming VᵀV
  // instead would square its condition number. There are only 2–4 columns.
  function polynomial(xs, ys, degree, ref) {
    const p = degree + 1,
      n = xs.length
    const unstable = () => fail(ref + ' 拟合矩阵病态或秩不足。请降低次数或补充间距更均匀的横坐标。')
    const columns = Array.from({ length: p }, (_, k) => xs.map((t) => t ** k))
    const rhs = ys.slice()
    for (let k = 0; k < p; k++) {
      const v = columns[k].slice(k)
      const magnitude = Math.hypot(...v)
      if (magnitude <= Number.EPSILON * n * Math.sqrt(n)) unstable()
      const diagonal = v[0] < 0 ? magnitude : -magnitude
      v[0] -= diagonal
      const norm = Math.hypot(...v)
      for (let i = 0; i < v.length; i++) v[i] /= norm
      const reflect = (a) => {
        const factor = 2 * sum(v.map((b, i) => b * a[k + i]))
        for (let i = 0; i < v.length; i++) a[k + i] -= factor * v[i]
      }
      columns[k][k] = diagonal
      for (let j = k + 1; j < p; j++) reflect(columns[j])
      reflect(rhs)
    }
    const solve = (b) => {
      const c = b.slice(0, p)
      for (let i = p - 1; i >= 0; i--) {
        for (let j = i + 1; j < p; j++) c[i] -= columns[j][i] * c[j]
        c[i] /= columns[i][i]
      }
      return c
    }
    // Explicit infinity-norm condition check on the small triangular factor.
    // Fail rather than showing an apparently precise fit to nearly coincident x.
    const inverse = Array.from({ length: p }, (_, j) =>
      solve(Array.from({ length: p }, (_, i) => +(j === i))),
    )
    const normInf = (cols) => Math.max(...cols.map((_, i) => sum(cols.slice(i).map((c) => Math.abs(c[i])))))
    const condition = normInf(columns) * normInf(inverse)
    if (!Number.isFinite(condition) || condition > 1e8) unstable()
    return solve(rhs)
  }

  function fitOne({ ref, x, y, fit }, points) {
    const degree = fit?.degree,
      n = points.length
    if (!Number.isInteger(degree) || degree < 1 || degree > 3) fail('多项式拟合次数须为整数 1、2 或 3。')
    const xs = points.map((p) => p[0]),
      ys = points.map((p) => p[1])
    if (new Set(xs).size < degree + 1)
      fail(`${ref} 的 ${degree} 次拟合至少需要 ${degree + 1} 个不同的横坐标。`)
    const xMin = Math.min(...xs),
      xMax = Math.max(...xs),
      yMin = Math.min(...ys),
      yMax = Math.max(...ys)
    const x0 = xMin + (xMax - xMin) / 2,
      y0 = yMin + (yMax - yMin) / 2
    const sx = Math.max(x0 - xMin, xMax - x0),
      sy = Math.max(y0 - yMin, yMax - y0)
    if (sx < 2 ** -1022 || sx <= Number.EPSILON * Math.abs(x0) || (sy > 0 && sy < 2 ** -1022))
      fail(ref + ' 数据间距已接近数值精度极限，请先平移或换算计量单位。')
    const tx = xs.map((value) => (value - x0) / sx),
      ty = ys.map((value) => (value - y0) / (sy || 1))
    const coeff = polynomial(tx, ty, degree, ref)

    // Keep both the displayed curve and diagnostics in the same coordinates.
    // Repeated x values remain independent observations with equal weights.
    const mean = sum(ty) / n
    const residuals = tx.map((t, i) => ty[i] - coeff.reduceRight((s, a) => s * t + a))
    const residualNorm = Math.hypot(...residuals)
    const totalNorm = Math.hypot(...ty.map((v) => v - mean))
    const rmse = sy * (residualNorm / Math.sqrt(n))
    let r2 = totalNorm === 0 ? null : 1 - (residualNorm / totalNorm) ** 2
    if (!Number.isFinite(rmse) || (r2 !== null && (!Number.isFinite(r2) || r2 < -1e-9)))
      fail(ref + ' 拟合误差无法可靠计算，请检查数值范围。')
    if (r2 !== null && r2 < 0) r2 = 0 // Roundoff in an intercept-only prediction.

    // Only numeric literals enter the expression. Scene treats 0/0 as undefined,
    // so panning the view or fitting several files cannot cause extrapolation.
    const t = `((x-(${x0}))/${sx})`
    let h = String(coeff[degree])
    for (let j = degree - 1; j >= 0; j--) h = `(${coeff[j]}+${t}*(${h}))`
    const model = sy === 0 ? String(y0) : `${y0}+${sy}*${h}`
    const expr = `if(x<${xMin},0/0,if(x>${xMax},0/0,${model}))`
    if (expr.length > 500) fail('拟合式过长，请先调整原数据的计量单位。')
    const label = (ref + ' · ' + degree + ' 次拟合 · ' + y + ' 对 ' + x).slice(0, 80)
    const basis = { center: x0, scale: sx, a: coeff.map((v, i) => v * sy + (i === 0 ? y0 : 0)) }
    const linear =
      degree === 1 ? { slope: basis.a[1] / sx, intercept: basis.a[0] - x0 * (basis.a[1] / sx) } : null
    return {
      ref,
      x,
      y,
      degree,
      expr,
      label,
      rmse,
      r2,
      n,
      xMin,
      xMax,
      basis,
      ...(linear && Number.isFinite(linear.slope) && Number.isFinite(linear.intercept) ? linear : {}),
    }
  }
  function fits(sources, columns) {
    if (!Array.isArray(columns) || columns.length > 5) fail('拟合最多支持 5 组原始列。')
    const chosen = columns.filter((item) => item?.fit != null)
    if (!chosen.length) return []
    return series(sources, chosen).map((item, i) => fitOne(chosen[i], item.points))
  }
  globalThis.DataColumns = Object.freeze({ tables, series, fits })
})()
