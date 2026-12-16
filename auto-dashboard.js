// «Дашборд бота»: draws the dashboard the bot assembled from the metric catalog (/dashboard).
// Numbers come ready from the API; this file only lays them out with the site's own styles.
(function () {
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n }
  const day = v => /^\d{4}-\d{2}-\d{2}$/.test(v) ? v.slice(8) + '.' + v.slice(5, 7) + '.' + v.slice(2, 4) : /^\d{4}-\d{2}$/.test(v) ? v.slice(5) + '.' + v.slice(0, 4) : v
  function bars(items) {
    const box = el('div')
    const max = Math.max(...items.map(i => Math.abs(i.value)), 1)
    for (const item of items) {
      const row = el('div', 'bar')
      const label = el('span', 'bar-label', item.label); label.title = item.label
      const track = el('span', 'bar-track'), fill = el('span', 'bar-fill')
      fill.style.width = Math.max(2, Math.abs(item.value) / max * 100) + '%'
      track.append(fill)
      row.append(label, track, el('span', 'bar-value', item.display))
      box.append(row)
    }
    return box
  }
  function trend(items) {
    const box = el('div', 'trend')
    box.style.setProperty('--points', items.length)
    const max = Math.max(...items.map(i => i.value), 1)
    for (const item of items) {
      const col = el('div', 'trend-col'); col.title = day(item.label) + ': ' + item.display
      const fill = el('span', 'trend-fill'); fill.style.height = Math.max(3, item.value / max * 100) + '%'
      col.append(el('span', 'trend-value', item.display), fill, el('span', 'trend-label', day(item.label)))
      box.append(col)
    }
    return box
  }
  function render(container, data) {
    container.replaceChildren()
    if (!data?.widgets?.length) return
    const head = el('div', 'panel')
    head.append(el('h2', null, data.title), el('p', 'muted', (data.saved ? 'План собран командой /dashboard в боте' : 'План по умолчанию: изменить можно командой /dashboard в боте') +
      ' · ' + day(data.from) + ' – ' + day(data.to) + ' · цифры считаются по каталогу показателей проекта'))
    if (data.movedFrom) head.append(el('p', 'muted', 'За выбранный период данных нет — показаны месяцы, за которые есть данные в таблицах.'))
    container.append(head)
    const kpis = data.widgets.filter(w => w.type === 'kpi')
    if (kpis.length) {
      const row = el('div', 'kpis')
      for (const k of kpis) {
        const card = el('div', 'kpi')
        card.append(el('div', 'kpi-label', k.title), el('div', 'kpi-value', k.display))
        if (k.previousDisplay) {
          const up = k.value > k.previous, down = k.value < k.previous
          card.append(el('div', 'kpi-delta' + (up ? ' up' : down ? ' down' : ''), 'Прошлый период: ' + k.previousDisplay))
        }
        row.append(card)
      }
      container.append(row)
    }
    for (const w of data.widgets.filter(w => w.type !== 'kpi')) {
      const panel = el('article', 'panel')
      panel.append(el('h2', null, w.title), w.type === 'trend' ? trend(w.items) : bars(w.items))
      container.append(panel)
    }
  }
  window.AutoDashboard = { render }
  if (typeof module !== 'undefined') module.exports = { render }
})()
