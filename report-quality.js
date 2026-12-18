// One calculation for the static page and both server reports. ISO days are Phuket dates.
(function (root) {
  'use strict'
  const day = 86400000
  const end = r => r.end || r.date
  function summarize(rows, get) {
    let count = 0, sum = 0
    for (const row of rows) {
      const n = get(row)
      if (Number.isFinite(n)) { count++; sum += n }
    }
    return { value: count ? sum : null, partial: count !== rows.length }
  }
  // Validated CRM rows are ordered and disjoint. Never split interval totals.
  function windowRows(input, from, to) {
    const rows = input.filter(r => r.date >= from && end(r) <= to)
    const expected = (Date.parse(to) - Date.parse(from)) / day + 1
    let covered = 0, cursor = Date.parse(from), contiguous = true
    for (const r of rows) {
      if (Date.parse(r.date) !== cursor) contiguous = false
      cursor = Date.parse(end(r)) + day
      covered += (cursor - Date.parse(r.date)) / day
    }
    const full = contiguous && covered === expected && expected > 0
    return { rows, covered, expected, full, leads:summarize(rows,r=>r.leads),
      status:key=>summarize(rows,r=>r.statuses?.[key]),
      source:key=>summarize(rows,r=>r.sources?.[key]) }
  }
  function reportQuality(data, from, to) {
    const rows = data.rows || []
    const last = rows.reduce((d, r) => end(r) > d ? end(r) : d, '')
    const until = to < last ? to : last
    const stamp = Date.parse(data.asOf)
    const today = Number.isFinite(stamp) ? new Date(stamp + 7 * 3600000).toISOString().slice(0, 10) : ''
    const selected = [], trailing = [], cut = [], weeks = new Map()
    let categoriesMissing = false, sourcesMissing = false
    const sourceIssues = new Set()
    let mismatch = false, overlap = false, gap = false
    for (const q of data.quality || []) {
      if (q.date > until || end(q) < from) continue
      const current = until === last && last < end(q) && today >= q.date && today <= end(q)
      if (q.date < from || (end(q) > until && !current)) { cut.push(q); continue }
      if (current) trailing.push(q)
      selected.push(q)
      const id = q.date + '/' + end(q)
      if (!weeks.has(id)) weeks.set(id, { date:q.date, end:current ? last : end(q), items:[] })
      weeks.get(id).items.push(q)
      const parts = summarize([q.target, q.other, q.work], n => n)
      if (parts.partial) categoriesMissing = true
      if (q.total != null && (parts.value > q.total || (!parts.partial && parts.value !== q.total))) mismatch = true
    }
    // Never count overlapping aggregates twice. Check each week, not just the grand total.
    let cursor = Date.parse(from), i = 0
    for (const week of [...weeks.values()].sort((a,b) => a.date.localeCompare(b.date))) {
      if (Date.parse(week.date) < cursor) overlap = true
      if (Date.parse(week.date) > cursor) gap = true
      cursor = Date.parse(week.end) + day
      while (i < rows.length && end(rows[i]) < week.date) i++
      const channels = new Map()
      let next = Date.parse(week.date), leads = 0
      while (i < rows.length && rows[i].date <= week.end) {
        const r = rows[i++]
        if (Date.parse(r.date) !== next) gap = true
        next = Date.parse(end(r)) + day
        leads += r.leads
        let assigned = 0
        for (const [key,n] of Object.entries(r.sources || {})) if (Number.isFinite(n)) {
          assigned += n
          channels.set(key,(channels.get(key) || 0) + n)
        }
        if (assigned !== r.leads) sourcesMissing = true
      }
      if (next !== cursor) { gap = true; continue }
      if (leads !== summarize(week.items, q => q.total).value) mismatch = true
      const seen = new Set()
      for (const q of week.items) {
        if (seen.has(q.source)) overlap = true
        seen.add(q.source)
        if (q.total != null && (channels.get(q.source) ?? 0) !== q.total) sourceIssues.add(week.date)
      }
      for (const [key,n] of channels) if (n && !seen.has(key)) sourceIssues.add(week.date)
    }
    if (cursor <= Date.parse(until)) gap = true
    const items = overlap ? [] : selected
    const target = summarize(items, q => q.target), total = summarize(items, q => q.total)
    if (sourceIssues.size) mismatch = true
    const incomplete = categoriesMissing || sourcesMissing || gap || overlap || target.partial || total.partial || target.value == null || total.value == null
    const reliable = !incomplete && !mismatch && !trailing.length
    const notes = []
    if (overlap) notes.push('Недели пересекаются, итог по качеству не рассчитан.')
    else if (selected.length && incomplete) notes.push('Качество заявок: данные неполные, показаны только известные значения.')
    if (sourceIssues.size) notes.push('Не совпадает разбивка по источникам с начала периода: ' + [...sourceIssues].slice(0,5).join(', ') + '.')
    if (mismatch) notes.push('Итоги качества не сходятся с CRM или разбивкой по категориям. Доля и сравнение не рассчитаны.')
    return { items, target, total, trailing, cut, reliable, notes, mismatch, incomplete }
  }
  const api = { reportQuality, summarize, windowRows }
  if (typeof module !== 'undefined') module.exports = api
  else root.ReportQuality = api
})(typeof window !== 'undefined' ? window : globalThis)
