(function (root) {
  'use strict'
  const statuses = {
    applied: 'Заявка получена', contact: 'Первичный контакт', questionnaire: 'Анкета заполнена',
    scheduled: 'Назначено интервью', interviewed: 'Проведено интервью', season: 'Вернуться в сезон',
    resident: 'Резидент', investor: 'Инвестор', closed: 'Закрыто', transferred: 'Передано в коммерцию',
  }
  const sources = { instagram: 'Instagram (ig)', facebook: 'Facebook (fb)', ads: 'Facebook Ads', sendpulse: 'SendPulse', unknown: 'Источник не указан' }
  const stages = ['questionnaire', 'scheduled', 'interviewed', 'transferred']
  const marketing = [
    ['clubCpl','Цена заявки на клуб','usd'], ['eventCpl','Цена заявки на мероприятие','usd'],
    ['investmentAgents','Оказались агентами'],
    ['spend', 'Расходы всего', 'usd'], ['clubSpend', 'Реклама клуба', 'usd'], ['eventSpend', 'Реклама мероприятий', 'usd'],
    ['clubLeads', 'Заявки на клуб'], ['eventLeads', 'Заявки на мероприятия'],
    ['offlineRegistrations', 'Очные: регистрации'], ['offlineAttendees', 'Очные: участники'], ['offlineRate', 'Доходимость', 'pct'],
    ['onlineRegistrations', 'Онлайн: регистрации'], ['onlineViewers', 'Онлайн: зрители'],
    ['smmSpend', 'Расход на соцсети', 'usd'], ['profileVisits', 'Посещения профиля'],
    ['evergreenSearch', 'Переходы из поиска Evergreen'], ['instagramLinks', 'Переходы по ссылке Instagram'],
    ['investmentContacted', 'Инвестиционный интерес: в работе'], ['investmentConfirmed', 'Подтвердили интерес'],
  ]
  const nf = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 })
  const fmt = value => value == null ? '—' : nf.format(value)
  const day = date => date.slice(8) + '.' + date.slice(5, 7)
  const addDays = (date, n) => new Date(Date.parse(date) + n * 86400000).toISOString().slice(0, 10)
  function summarize(rows, getter) {
    const values = rows.map(getter)
    const known = values.filter(v => typeof v === 'number' && Number.isFinite(v))
    return { value: known.length ? known.reduce((sum, v) => sum + v, 0) : null, partial: known.length !== values.length }
  }
  const show = item => fmt(item.value)
  function groups(rows, granularity) {
    const grouping = new Map()
    for (const row of rows) {
      const key = granularity === 'month' ? row.date.slice(0, 7) : granularity === 'week'
        ? addDays(row.date, -((new Date(row.date).getUTCDay() + 6) % 7)) : row.date
      if (!grouping.has(key)) grouping.set(key, [])
      grouping.get(key).push(row)
    }
    return [...grouping.values()].map(items => ({
      label: items.length === 1 ? day(items[0].date) : day(items[0].date) + '–' + day(items.at(-1).date),
      leads: summarize(items, r => r.leads),
      statuses: Object.fromEntries(stages.map(key => [key, summarize(items, r => r.statuses[key])])),
    }))
  }
  function el(tag, className, text) {
    const node = document.createElement(tag)
    if (className) node.className = className
    if (text != null) node.textContent = text
    return node
  }
  function field(label, node) {
    const wrap = el('label', 'vcg-control')
    wrap.append(el('span', null, label), node)
    return wrap
  }
  function card(label, value, accent) {
    const item = el('article', 'vcg-card' + (accent ? ' vcg-accent' : ''))
    item.append(el('h3', null, label), el('strong', 'vcg-number', value))
    return item
  }
  function section(title) {
    const panel = el('article', 'vcg-box')
    panel.append(el('h3', null, title))
    return panel
  }
  function barPanel(title, rows, fields, selector, total) {
    const panel = section(title)
    const items = Object.entries(fields).map(([key, label]) => ({ label, ...summarize(rows, r => selector(r, key)) }))
    const max = Math.max(total || 0, ...items.map(i => i.value || 0), 1)
    for (const item of items) {
      const line = el('div', 'vcg-bar-row')
      const track = el('span', 'vcg-bar-track')
      const fill = el('span', 'vcg-bar-fill')
      fill.style.width = (100 * (item.value || 0) / max) + '%'
      track.append(fill)
      line.append(el('span', 'vcg-bar-label', item.label), track, el('strong', null, show(item)))
      panel.append(line)
    }
    return panel
  }
  function chart(items) {
    const panel = section('Динамика заявок')
    const scroll = el('div', 'vcg-chart-scroll')
    const plot = el('div', 'vcg-chart')
    plot.setAttribute('role', 'list')
    const max = Math.max(1, ...items.map(g => g.leads.value || 0))
    for (const g of items) {
      const item = el('div', 'vcg-chart-col')
      item.setAttribute('role', 'listitem')
      item.setAttribute('aria-label', g.label + ': ' + show(g.leads))
      const space = el('div', 'vcg-chart-space')
      const fill = el('div', 'vcg-chart-fill')
      fill.style.height = (100 * (g.leads.value || 0) / max) + '%'
      fill.append(el('span', null, show(g.leads)))
      space.append(fill)
      item.append(space, el('span', 'vcg-chart-label', g.label))
      plot.append(item)
    }
    scroll.append(plot)
    panel.append(scroll)
    return panel
  }
  function detail(items, granularity) {
    const panel = section('Детализация по ' + ({ day: 'дням', week: 'неделям', month: 'месяцу' })[granularity])
    const wrapper = el('div', 'table-scroll')
    wrapper.tabIndex = 0
    const table = el('table', 'vcg-table')
    const thead = el('thead')
    const head = el('tr')
    for (const title of ['Период', 'Заявки', 'Анкеты', 'Назначено интервью', 'Проведено интервью', 'Передано в коммерцию']) {
      const cell = el('th', null, title)
      cell.scope = 'col'
      head.append(cell)
    }
    thead.append(head)
    const body = el('tbody')
    for (const item of items) {
      const row = el('tr')
      const label = el('th', null, item.label)
      label.scope = 'row'
      row.append(label, el('td', null, show(item.leads)))
      for (const key of stages) row.append(el('td', null, show(item.statuses[key])))
      body.append(row)
    }
    table.append(thead, body)
    wrapper.append(table)
    panel.append(wrapper)
    return panel
  }
  function marketingPanel(data) {
    const filled = marketing.filter(([key]) => data[key] != null)
    for (const [key,base,label] of [['adClubLeads','clubLeads','Заявки из рекламы клуба'],['adEventLeads','eventLeads','Заявки из рекламы мероприятий']]) {
      if (data[key]!=null && data[key]!==data[base]) filled.push([key,label])
    }
    const panel = section('Маркетинг и мероприятия')
    if (!filled.length) {
      panel.append(el('div', 'vcg-empty', 'Декабрьская колонка маркетинговой таблицы пока не заполнена. Показатели появятся после поступления данных.'))
    }
    const grid = el('div', 'vcg-marketing-grid')
    for (const [key, label, unit] of filled) {
      const value = data[key]
      const text = value == null ? '—' : unit === 'usd' ? '$' + fmt(value) : unit === 'pct' ? fmt(value * 100) + '%' : fmt(value)
      grid.append(card(label, text, false))
    }
    panel.append(grid)
    return panel
  }
  function render(container, data) {
    if (!container) return
    const previous = {
      from: container.querySelector('[data-vcg-from]')?.value,
      to: container.querySelector('[data-vcg-to]')?.value,
      group: container.querySelector('[data-vcg-group]')?.value,
    }
    container.replaceChildren()
    if (!data?.rows?.length) return
    const first = data.rows[0].date
    const last = data.rows.at(-1).date
    const header = el('header', 'vcg-heading')
    const titles = el('div')
    titles.append(el('span', 'vcg-eyebrow', 'VCG CLUB / АНАЛИТИКА'), el('h2', null, 'Лиды и результаты клуба'),
      el('p', null, 'CRM, маркетинг и мероприятия · декабрь 2026'))
    const stamp = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Bangkok' }).format(new Date(data.asOf))
    const badge = el('span', 'vcg-badge', (data.mode === 'telegram' ? 'Обновлено через Telegram · ' : data.mode === 'live' ? 'Из Google Таблиц · ' : data.mode === 'stale' ? 'Последний сохранённый срез · ' : 'Срез таблиц · ') + stamp)
    header.append(titles, badge)
    const controls = el('div', 'vcg-box vcg-controls')
    const from = el('input')
    from.type = 'date'; from.min = first; from.max = last; from.value = previous.from >= first && previous.from <= last ? previous.from : first; from.dataset.vcgFrom = ''
    const to = el('input')
    to.type = 'date'; to.min = first; to.max = last; to.value = previous.to >= first && previous.to <= last ? previous.to : last; to.dataset.vcgTo = ''
    const group = el('select')
    group.dataset.vcgGroup = ''
    for (const [value, name] of [['day', 'День'], ['week', 'Неделя'], ['month', 'Месяц']]) {
      const option = el('option', null, name); option.value = value; group.append(option)
    }
    group.value = previous.group || 'day'
    controls.append(field('С', from), field('По', to), field('Группировка', group))
    const body = el('div', 'vcg-body')
    container.append(header, controls, body)
    function refresh() {
      body.replaceChildren()
      if (!from.value || !to.value || from.value > to.value) {
        body.append(el('p', 'vcg-empty', 'Укажите корректный период.'))
        return
      }
      const rows = data.rows.filter(row => row.date >= from.value && row.date <= to.value)
      if (!rows.length) {
        body.append(el('p', 'vcg-empty', 'Нет данных за выбранный период.'))
        return
      }
      const total = summarize(rows, r => r.leads)
      const stats = Object.fromEntries(Object.keys(statuses).map(key => [key, summarize(rows, r => r.statuses[key])]))
      const kpis = el('div', 'vcg-kpis')
      kpis.append(card('Всего заявок', show(total), false),
        card('Анкета заполнена', show(stats.questionnaire), false),
        card('Назначено интервью', show(stats.scheduled), false),
        card('Проведено интервью', show(stats.interviewed), false),
        card('Передано в коммерцию', show(stats.transferred), true))
      const warnings = []
      const diff = rows.filter(r => Object.values(r.statuses).reduce((a,v) => a+(v ?? 0), 0) !== r.leads)
      if (diff.length) warnings.push('Сумма по этапам отличается от числа заявок: ' + diff.map(r => day(r.date)).join(', ') + '.')
      if (Object.values(stats).some(v => v.partial)) warnings.push('Часть ячеек статусов не заполнена: сумма только по известным значениям.')
      if (rows.some(r => Object.values(r.sources).some(v => v == null) || Object.values(r.sources).reduce((a,v) => a+(v ?? 0), 0) !== r.leads)) warnings.push('Разбивка по источникам неполная или не совпадает с итогом.')
      const coverage = Math.round((Date.parse(to.value)-Date.parse(from.value))/86400000)+1
      if (rows.length !== coverage) warnings.push('Есть дни без данных; отсутствующие дни не считаются нулями.')
      const items = groups(rows, group.value)
      const grid = el('div', 'vcg-charts')
      grid.append(chart(items), barPanel('Текущие этапы заявок', rows, statuses, (r,k) => r.statuses[k], total.value))
      body.append(kpis)
      function fold(title, content) {
        const node = el('details','vcg-panel')
        const summary = el('summary',null,title)
        summary.style.cursor = 'pointer'
        node.append(summary,content)
        return node
      }
      body.append(grid, fold('Источники',barPanel('Источники заявок', rows, sources, (r,k) => r.sources[k], total.value)),
        fold('Таблица по периодам',detail(items, group.value)))
      if (Object.values(data.marketing || {}).some(v=>v!=null)) body.append(fold('Маркетинг и мероприятия за месяц',marketingPanel(data.marketing)))
      const events = el('div','vcg-marketing-grid')
      for (const [key,label] of [['registered','Регистрации'],['attended','Посетили']]) {
        const metric = summarize(rows,r=>r.events?.[key])
        if (metric.value!=null) events.append(card(label,show(metric),false))
        if (metric.value!=null && metric.partial) warnings.push(label+' (CRM): учтены только заполненные дни.')
      }
      if (events.childElementCount) body.append(fold('Мероприятия по данным CRM',events))
      const notes = el('div', 'vcg-box')
      for (const line of [...warnings,
        'Заявки считаются по строке «Итого заявок» и датам CRM. Часовой пояс: Пхукет (UTC+7).',
        'Этапы показывают текущий статус заявок, а не историю переходов. Источники определяются по меткам CRM.',
        'Маркетинг показан за весь декабрь независимо от выбранных дат CRM.'
      ]) notes.append(el('p', 'vcg-small', line))
      body.append(fold('Примечания', notes))
    }
    for (const node of [from, to, group]) node.addEventListener('change', refresh)
    refresh()
  }
  const exported = { render, summarize, groups }
  if (typeof module !== 'undefined') module.exports = exported
  else root.VcgDecemberDashboard = exported
})(typeof window !== 'undefined' ? window : globalThis)
