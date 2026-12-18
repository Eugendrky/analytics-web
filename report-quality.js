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
  function reportQuality(data, from, to) {
    const rows = data.rows || []
    const last = rows.reduce((d, r) => end(r) > d ? end(r) : d, '')
    const until = to < last ? to : last
    const stamp = Date.parse(data.asOf)
    const today = Number.isFinite(stamp) ? new Date(stamp + 7 * 3600000).toISOString().slice(0, 10) : ''
    const selected = [], trailing = [], cut = [], weeks = new Map()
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
      if (q.total != null && (parts.value > q.total || (!parts.partial && parts.value !== q.total))) mismatch = true
    }
    // Never count overlapping aggregates twice. Check each week, not just the grand total.
    let cursor = Date.parse(from), i = 0
    for (const week of [...weeks.values()].sort((a,b) => a.date.localeCompare(b.date))) {
      if (Date.parse(week.date) < cursor) overlap = true
      if (Date.parse(week.date) > cursor) gap = true
      cursor = Date.parse(week.end) + day
      while (i < rows.length && end(rows[i]) < week.date) i++
      let next = Date.parse(week.date), leads = 0
      while (i < rows.length && rows[i].date <= week.end) {
        const r = rows[i++]
        if (Date.parse(r.date) !== next) gap = true
        next = Date.parse(end(r)) + day
        leads += r.leads
      }
      if (next !== cursor) gap = true
      else if (leads !== summarize(week.items, q => q.total).value) mismatch = true
    }
    if (cursor <= Date.parse(until)) gap = true
    const items = overlap ? [] : selected
    const target = summarize(items, q => q.target), total = summarize(items, q => q.total)
    const incomplete = gap || overlap || target.partial || total.partial || target.value == null || total.value == null
    const reliable = !incomplete && !mismatch && !trailing.length
    const notes = []
    if (overlap) notes.push('Недели пересекаются, итог по качеству не рассчитан.')
    else if (selected.length && incomplete) notes.push('Качество заявок: данные неполные, показаны только известные значения.')
    if (mismatch) notes.push('Итоги качества не сходятся с CRM или разбивкой по категориям. Доля и сравнение не рассчитаны.')
    return { items, target, total, trailing, cut, reliable, notes, mismatch, incomplete }
  }
  const api = { reportQuality, summarize }
  if (typeof module !== 'undefined') module.exports = api
  else root.ReportQuality = api
})(typeof window !== 'undefined' ? window : globalThis)
