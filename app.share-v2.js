(function () {
  const API = String((window.APP_CONFIG && window.APP_CONFIG.apiBase) || '').replace(/\/+$/, '')
  const TOKEN_KEY = 'analytics_web_token'
  const PROJECT_KEY = 'analytics_web_project'
  const $ = (id) => document.getElementById(id)
  const number = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 })

  const storage = {
    get(key) { try { return window.localStorage.getItem(key) } catch (_) { return null } },
    set(key, value) { try { window.localStorage.setItem(key, value) } catch (_) { /* private mode */ } },
    remove(key) { try { window.localStorage.removeItem(key) } catch (_) { /* private mode */ } },
  }

  let token = storage.get(TOKEN_KEY)
  let requestSeq = 0
  let activeView = 'overview'
  let activeReport = null
  const fullShareProjects = new Set()
  let shareGenerationPending = false
  const views = Array.from(document.querySelectorAll('[data-view]'))
  const panels = Array.from(document.querySelectorAll('[data-report-views]'))
  const marketingMetrics = new Set(['leads', 'target', 'adSpend', 'cpl'])
  const salesMetrics = new Set(['leads', 'target', 'sales', 'revenue', 'payments', 'leadToSale'])
  // Set when the page was opened by a share link: read-only view of one project, no login.
  let shareToken = null
  const dateFormat = new Intl.DateTimeFormat('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric' })

  function el(tag, className, text) {
    const node = document.createElement(tag)
    if (className) node.className = className
    if (text !== undefined && text !== null) node.textContent = text
    return node
  }

  function formatValue(value, unit) {
    if (value === null || value === undefined) return '—'
    const text = number.format(Number(value))
    if (unit === '₽') return `${text} ₽`
    if (unit === '%') return `${text}%`
    return unit ? `${text} ${unit}` : text
  }

  function sourceLabel(raw) {
    const names = {
      osnovateli_media_instagram: 'Инстаграм · Основатели',
      kuhnya_osnovateley_tg: 'TG «Кухня Основателей»',
      denis_kutergin: 'Денис Кутергин',
      eduard_gurinovich: 'Эдуард Гуринович',
      osnovateli_media_vkgroup: 'ВК · Основатели',
      osnovateli_tg: 'TG «Основатели»',
      osnovateli_tg_stories: 'TG «Основатели», истории',
      kuhnya_osnovateley_tg_stories: 'TG «Кухня Основателей», истории',
      osnovateley_onlinebot_tg: 'TG · бот «Основатели онлайн»',
    }
    return names[raw] || String(raw || '').replaceAll('_', ' ')
  }

  async function api(path, options = {}) {
    const headers = { 'Content-Type': 'application/json' }
    if (token && !shareToken) headers.Authorization = `Bearer ${token}`
    const response = await fetch(`${API}/api${path}`, { ...options, headers })
    const body = await response.json().catch(() => ({}))
    if (response.status === 401 && !path.startsWith('/auth/') && !shareToken) {
      logout()
      throw new Error('session_expired')
    }
    if (!response.ok) {
      const error = new Error(body.error || `http_${response.status}`)
      error.status = response.status
      throw error
    }
    return body
  }

  // ---------- login ----------

  async function showLogin(message) {
    $('controls').hidden = true
    $('dashboard').hidden = true
    $('login').hidden = false
    const errorBox = $('login-error')
    errorBox.hidden = !message
    errorBox.textContent = message || ''

    const holder = $('login-widget')
    if (holder.childElementCount) return
    try {
      const { botUsername } = await api('/config')
      if (!botUsername) throw new Error('no_bot')
      const script = document.createElement('script')
      script.async = true
      script.src = 'https://telegram.org/js/telegram-widget.js?22'
      script.setAttribute('data-telegram-login', botUsername)
      script.setAttribute('data-size', 'large')
      script.setAttribute('data-radius', '8')
      script.setAttribute('data-onauth', 'onTelegramAuth(user)')
      holder.appendChild(script)
    } catch (_) {
      errorBox.hidden = false
      errorBox.textContent = 'Сервер недоступен. Если он спал, подождите несколько секунд и обновите страницу.'
    }
  }

  window.onTelegramAuth = async function (user) {
    try {
      const result = await api('/auth/telegram', { method: 'POST', body: JSON.stringify(user) })
      token = result.token
      storage.set(TOKEN_KEY, token)
      start()
    } catch (error) {
      const messages = {
        bot_not_started: 'Этот аккаунт ещё не пользовался ботом. Откройте бота в Telegram, нажмите «Старт» и войдите снова.',
        invalid_login: 'Telegram не подтвердил вход. Попробуйте ещё раз.',
      }
      showLogin(messages[error.message] || 'Не удалось войти. Попробуйте ещё раз.')
    }
  }

  function logout() {
    token = null
    storage.remove(TOKEN_KEY)
    showLogin()
  }

  // ---------- periods ----------

  function day(date) {
    return date.toISOString().slice(0, 10)
  }

  function presetRange(preset) {
    const now = new Date()
    const today = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()))
    if (preset === 'this_year') return { from: day(new Date(Date.UTC(today.getUTCFullYear(), 0, 1))), to: day(new Date(Date.UTC(today.getUTCFullYear(), 11, 31))) }
    if (preset === 'this_month') return { from: day(new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1))), to: day(today) }
    if (preset === 'last_month') {
      const first = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 1, 1))
      const last = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 0))
      return { from: day(first), to: day(last) }
    }
    const days = Number(preset) || 30
    return { from: day(new Date(today.getTime() - (days - 1) * 86400000)), to: day(today) }
  }

  function currentRange() {
    const preset = $('preset').value
    if (preset === 'custom' && $('from').value && $('to').value) return { from: $('from').value, to: $('to').value }
    return presetRange(preset)
  }

  // ---------- rendering ----------

  function renderBars(container, items, unit) {
    container.replaceChildren()
    const max = Math.max(...items.map((item) => Number(item.value) || 0), 1)
    for (const item of items) {
      const row = el('div', 'bar')
      const label = el('span', 'bar-label', sourceLabel(item.label))
      label.title = item.label
      row.appendChild(label)
      const track = el('span', 'bar-track')
      const fill = el('span', 'bar-fill')
      fill.style.width = `${Math.max(2, (Number(item.value) / max) * 100)}%`
      track.appendChild(fill)
      row.appendChild(track)
      row.appendChild(el('span', 'bar-value', formatValue(item.value, unit)))
      container.appendChild(row)
      if (item.details?.length) {
        const details = el('details', 'bar-details')
        details.appendChild(el('summary', null, `Показать остальные (${item.details.length})`))
        for (const detail of item.details) {
          const line = el('div', 'bar-detail')
          const name = el('span', null, sourceLabel(detail.label))
          name.title = detail.label
          line.append(name, el('span', null, formatValue(detail.value, unit)))
          details.appendChild(line)
        }
        container.appendChild(details)
      }
    }
  }

  function renderList(panelId, listId, items) {
    $(panelId).hidden = !items || !items.length
    $(listId).replaceChildren(...(items || []).map((text) => el('li', null, text)))
  }

  function numeric(value) {
    return value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value))
  }

  function shortDate(value) {
    return String(value || '').split('-').reverse().join('.')
  }

  function comparisonDelta(card) {
    if (!numeric(card.value) || !numeric(card.previous)) return null
    if (card.unit === '%') {
      const value = Math.round((Number(card.value) - Number(card.previous)) * 10) / 10
      return { value, unit: ' п. п.' }
    }
    if (!numeric(card.deltaPct) || Number(card.previous) <= 0) return null
    if (Number(card.previous) < 10 && !card.unit) return null
    return { value: Number(card.deltaPct), unit: '%' }
  }

  // The detail request uses the displayed report's scope, not the current
  // form inputs: users may have changed a filter without rebuilding yet.
  function calculationButton(node, report, key, label, value, month) {
    if (!key || shareToken || report?.shared || !report?.project?.id || !report.period) return
    const button = el('button', 'calc-open')
    button.type = 'button'
    button.setAttribute('aria-label', 'Показать расчёт: ' + label + (month ? ', ' + month : ''))
    button.title = 'Показать расчёт'
    if (month) {
      button.textContent = node.textContent
      node.replaceChildren(button)
    } else {
      node.classList.add('calc-card')
      button.textContent = 'Расчёт'
      node.append(button)
    }
    button.onclick = () => {
      const dialog = el('dialog','calc-dialog')
      dialog.setAttribute('aria-label','Расчёт: ' + label)
      const close = el('button',null,'Закрыть')
      close.onclick = () => dialog.close()
      const body = el('div')
      body.setAttribute('aria-live','polite')
      dialog.append(close,body)
      document.body.append(dialog)
      dialog.onclose = () => dialog.remove()
      dialog.showModal()
      async function load(page) {
        body.replaceChildren(el('p',null,'Загружаю расчёт…'))
        const query = new URLSearchParams({from:report.period.from,to:report.period.to,calculation:key,page})
        if (month) query.set('month',month)
        if (report.direction?.id) query.set('directionId',report.direction.id)
        try {
          const info = await api('/projects/' + encodeURIComponent(report.project.id) + '/report?' + query)
          if (!dialog.open || activeReport !== report) return dialog.remove()
          if (Math.abs(info.value - value) > 0.000001) {
            body.textContent = 'Значение изменилось. Обновите отчёт и откройте расчёт снова.'
            return
          }
          body.replaceChildren(el('h2',null,info.heading))
          if (info.formula) body.append(el('strong',null,info.formula))
          for (const group of info.groups) body.append(el('p',null,group))
          const list = el('ul')
          for (const line of info.lines) list.append(el('li',null,line))
          body.append(list)
          if (info.pages > 1) {
            const nav = el('div','calc-nav')
            for (const [title,n] of [['Назад',page-1],['Далее',page+1]]) {
              const b = el('button',null,title)
              b.disabled = n<0 || n>=info.pages
              b.onclick = () => load(n)
              nav.append(b)
            }
            nav.append(el('span',null,(page+1)+' / '+info.pages))
            body.append(nav)
          }
          dialog.scrollTop = 0
        } catch (_) {
          body.textContent = 'Расчёт недоступен. Проверьте период и обновите отчёт.'
        }
      }
      load(0)
    }
  }

  function renderKpis(report) {
    const container = $('kpis')
    container.replaceChildren()
    // The API currently uses zero as a fallback for several missing aggregate metrics.
    const comparison = (report.comparison || []).filter(card =>
      numeric(card.value) && (card.key === 'leads' || Number(card.value) !== 0))
    const cards = comparison.filter(card =>
      activeView === 'overview' || (activeView === 'marketing' ? marketingMetrics : salesMetrics).has(card.key))
    const seen = new Set(comparison.map(card => card.label.toLowerCase() + (card.unit || '')))
    for (const card of report.visual?.cards || []) {
      if (!numeric(card.value) || seen.has(String(card.label).toLowerCase() + (card.unit || ''))) continue
      seen.add(String(card.label).toLowerCase() + (card.unit || ''))
      if (activeView === 'overview' || (activeView === 'sales' && /резидент|оплат|продаж|выручк|конверси/iu.test(card.label))) {
        cards.push(card)
      }
    }
    const visible = cards.slice(0, 8)
    const previous = report.previousPeriod
    const caption = $('comparison-period')
    caption.hidden = !previous?.from || !previous?.to || !visible.some(card => numeric(card.previous) && Number(card.previous) > 0)
    caption.textContent = caption.hidden ? '' : `База сравнения: ${shortDate(previous.from)} – ${shortDate(previous.to)}`

    for (const card of visible) {
      const box = el('article', 'kpi')
      const label = card.key === 'payments' && card.unit === '₽' ? 'Сумма оплат' : card.label
      box.append(el('h2', 'kpi-label', label), el('div', 'kpi-value', formatValue(card.value, card.unit)))
      if (numeric(card.previous) && Number(card.previous) > 0) {
        const delta = comparisonDelta(card)
        const note = el('div', 'kpi-delta')
        if (delta) {
          const meaningful = card.key !== 'adSpend' && delta.value !== 0
          const good = (delta.value > 0) !== Boolean(card.lowerIsBetter)
          note.appendChild(el('strong', meaningful ? good ? 'up' : 'down' : '',
            `${delta.value > 0 ? '+' : ''}${number.format(delta.value)}${delta.unit}`))
        }
        note.appendChild(el('span', null, `Было: ${formatValue(card.previous, card.unit)}`))
        box.appendChild(note)
      }
      const extra = { 'Клики':'clicks', 'Показы':'impressions', 'Регистрации':'registrations',
        'Охват':'reach','Заказы':'orders','Целевые':'target','Платежи':'payments','Бюджет сделок':'deal_budget' }
      calculationButton(box,report,card.key || extra[card.label],label,card.value)
      container.appendChild(box)
    }
  }

  function conversion(item) {
    return numeric(item.outcomes) && Number(item.leads) > 0 ? item.outcomes / item.leads * 100 : null
  }

  function renderSourceResults(visual) {
    const items = visual.sourcePerformance || []
    $('source-results-panel').hidden = !items.length
    if (!items.length) return
    const order = $('source-order')
    const residents = visual.cards?.some(card => card.label === 'Резиденты')
    const showOutcomes = items.some(item => numeric(item.outcomes))
    const showAmount = items.some(item => numeric(item.amount))
    const showConversion = items.some(item => numeric(conversion(item)))
    $('outcome-heading').textContent = residents ? 'Резиденты' : 'Оплаты'
    $('outcome-heading').hidden = !showOutcomes
    $('conversion-heading').hidden = !showConversion
    $('amount-heading').hidden = !showAmount
    order.options[1].textContent = residents ? 'По резидентам' : 'По оплатам'
    order.options[1].disabled = !showOutcomes
    order.options[2].disabled = !showAmount
    order.options[3].disabled = !showConversion
    if (order.selectedOptions[0]?.disabled) order.value = showOutcomes ? 'outcomes' : 'leads'
    const headings = { leads: 'leads-heading', outcomes: 'outcome-heading', amount: 'amount-heading', conversion: 'conversion-heading' }
    for (const [key, id] of Object.entries(headings)) {
      if (key === order.value) $(id).setAttribute('aria-sort', 'descending')
      else $(id).removeAttribute('aria-sort')
    }
    const value = item => order.value === 'conversion' ? conversion(item) : item[order.value]
    const score = item => numeric(value(item)) ? Number(value(item)) : -Infinity
    const sorted = items.slice().sort((a, b) => score(b) - score(a) || sourceLabel(a.label).localeCompare(sourceLabel(b.label), 'ru'))
    const body = $('source-results')
    body.replaceChildren()
    for (const item of sorted) {
      const row = el('tr')
      const name = el('th', null, sourceLabel(item.label))
      name.scope = 'row'
      name.title = item.label
      row.append(name, el('td', null, formatValue(item.leads)))
      for (const [entry, unit, shown] of [[item.outcomes, '', showOutcomes], [conversion(item), '%', showConversion], [item.amount, '₽', showAmount]]) {
        const cell = el('td', null, formatValue(entry, unit))
        cell.hidden = !shown
        row.appendChild(cell)
      }
      body.appendChild(row)
    }
  }

  // A project with its own dashboard (VCG Club) shows only it: the other tabs are built from old uploads.
  const IMPORT_VIEWS = ['overview', 'marketing', 'sales']
  function setView(view) {
    if (IMPORT_VIEWS.includes(view) && activeReport?.vcgDecember) view = 'vcg-december'
    if (view === 'monthly' && $('monthly-sheet-tab').hidden) view = 'overview'
    if (view === 'vcg-december' && $('vcg-december-tab').hidden) view = 'overview'
    if (view === 'auto-dashboard' && $('auto-dashboard-tab').hidden) view = 'overview'
    activeView = view
    if (!activeReport) return
    for (const button of views) button.setAttribute('aria-pressed', String(button.dataset.view === view))
    for (const panel of panels) panel.classList.toggle('outside-view', !panel.dataset.reportViews.split(' ').includes(view))
    const separate = view === 'monthly' || view === 'vcg-december' || view === 'auto-dashboard'
    $('kpi-section').hidden = separate
    $('note').hidden = separate
    document.body.classList.toggle('vcg-december-active', view === 'vcg-december')
    renderKpis(activeReport)
    const empty = !$('kpis').childElementCount && !panels.some(panel =>
      !panel.hidden && panel.id && !panel.classList.contains('outside-view'))
    $('view-empty').hidden = !empty
  }

  function renderPeriod(report) {
    $('report-title').textContent = report.project.name
    $('report-title').hidden = false
    $('period').textContent = [report.direction?.name, report.period.label].filter(Boolean).join(' · ')
  }

  function renderPlanFact(items) {
    const panel = $('planfact-panel')
    panel.hidden = !items || !items.length
    const container = $('planfact')
    container.replaceChildren()
    for (const item of items || []) {
      const row = el('div', `pf pf-${item.status}`)
      const head = el('div', 'pf-head')
      head.appendChild(el('span', 'pf-label', item.label))
      head.appendChild(el('span', 'pf-pct', `${number.format(item.completionPct)}%`))
      row.appendChild(head)
      const track = el('div', 'pf-track')
      const fill = el('span', 'pf-fill')
      fill.style.width = `${Math.min(100, Math.max(2, item.completionPct))}%`
      track.appendChild(fill)
      row.appendChild(track)
      row.appendChild(el('div', 'pf-text', item.text))
      container.appendChild(row)
    }
  }

  const monthLabel = new Intl.DateTimeFormat('ru-RU', { month: 'long', year: 'numeric', timeZone: 'UTC' })
  const dollars = new Intl.NumberFormat('ru-RU', { style: 'currency', currency: 'USD', currencyDisplay: 'symbol', minimumFractionDigits: 2 })
  const monthlySections = [
    ['Реклама', [
      ['total', 'Общий расход', 'usd'],
      ['clubSpend', 'Реклама клуба: расход', 'usd'], ['clubLeads', 'Заявки на клуб'],
      ['clubCpl', 'Цена заявки на клуб', 'usd'], ['eventSpend', 'Реклама мероприятий: расход', 'usd'],
      ['eventLeads', 'Заявки с рекламы мероприятий'], ['eventCpl', 'Цена заявки на мероприятие', 'usd'],
    ]],
    ['Мероприятия', [
      ['offlineRegistrations', 'Очные: регистрации'], ['offlineAttendees', 'Очные: участники'],
      ['offlineRate', 'Доходимость очных', 'pct'], ['onlineRegistrations', 'Онлайн: регистрации'],
      ['onlineViewers', 'Онлайн: зрители'],
    ]],
    ['Соцсети и Evergreen', [
      ['smmSpend', 'Расход на соцсети', 'usd'], ['profileVisits', 'Посещения профиля'],
      ['reach', 'Охват'], ['evergreenSearch', 'Переходы из поиска Evergreen'],
      ['instagramLinks', 'Переходы по ссылке Instagram'],
    ]],
    ['Инвестиционный интерес', [
      ['investmentContacted', 'В работе'], ['investmentConfirmed', 'Подтвердили интерес'],
      ['investmentAgents', 'Оказались агентами'],
    ]],
  ]

  function renderMonthlySheet(dataset, imported) {
    const curated = Boolean(dataset)
    dataset ||= imported
    $('monthly-sheet-tab').hidden = !dataset
    $('monthly-sheet-panel').hidden = !dataset
    const tables = $('monthly-sheet-tables')
    tables.replaceChildren()
    if (!dataset) return
    const caption = $('monthly-sheet-caption')
    $('monthly-sheet-panel').querySelector('h2').textContent = curated ? 'VCG Club по месяцам' : 'Загруженные данные по месяцам'
    const description = !curated ? 'По сохранённым импортам. Прочерк означает отсутствие данных.' : `Срез на ${shortDate(dataset.asOf)}. Отдельно от CRM; прочерк означает «нет данных».`
    caption.replaceChildren()
    if (dataset.sourceUrl) {
      const source = el('a', null, 'Исходная таблица')
      source.href = dataset.sourceUrl
      source.target = '_blank'
      source.rel = 'noopener noreferrer'
      caption.append(source, document.createTextNode(` · ${description}`))
    } else {
      caption.textContent = description
    }
    const { rows, coverageFrom, coverageTo } = dataset
    const hint = `В таблице: ${shortDate(coverageFrom)}–${shortDate(coverageTo)}.`
    $('monthly-sheet-coverage').textContent = [hint,
      dataset.hasPartial ? 'Месячные суммы не делятся по дням. Показаны только целиком попавшие в выборку периоды.' : '',
      !rows.length ? 'В выбранном диапазоне нет полного периода из таблицы.' : '',
    ].filter(Boolean).join(' ')
    if (!rows.length && !imported) return
    const sections = curated ? monthlySections : []
    const blocks = sections.map(([title, fields]) => [title, fields, dataset.rows])
    if (imported) blocks.push(['Загруженные данные · отдельно от сводной таблицы', imported.fields, imported.rows])
    for (const [title, fields, rows] of blocks) {
      if (!fields.some(([key]) => rows.some(row => row[key] != null))) continue
      const box = el('div', 'table-scroll')
      box.tabIndex = 0
      box.setAttribute('role', 'region')
      box.setAttribute('aria-label', title)
      const table = el('table', 'results-table')
      const head = el('thead')
      const header = el('tr')
      const metric = el('th', null, 'Показатель')
      metric.scope = 'col'
      header.append(metric)
      for (const row of rows) {
        const name = el('th', null, monthLabel.format(new Date(row.to)))
        name.scope = 'col'
        name.title = `${shortDate(row.from)}–${shortDate(row.to)}`
        header.append(name)
      }
      head.append(header)
      const body = el('tbody')
      for (const [key, label, unit] of fields) {
        const item = el('tr')
        const heading = el('th', null, label)
        heading.scope = 'row'
        item.append(heading)
        for (const row of rows) {
          const value = row[key]
          const shown = value == null ? '—' : unit === 'usd' ? dollars.format(value)
            : unit === 'pct' ? `${number.format(value)}%` : number.format(value)
          const cell = el('td', null, shown)
          if (rows === imported?.rows && numeric(value)) {
            calculationButton(cell,activeReport,key,label,value,row.from.slice(0,7))
          }
          item.append(cell)
        }
        body.append(item)
      }
      table.append(el('caption', null, title), head, body)
      box.append(table)
      tables.append(box)
    }
  }

  // «Обновить из таблиц»: owner only, re-reads the tables bound to the project and redraws the report.
  let refreshNote = null // { projectId, text } — shown after the redraw
  function refreshText(result) {
    if (result.status === 'updated') {
      const c = result.counts || {}
      const parts = [c.periods && 'новых периодов: ' + c.periods, c.changed && 'изменено значений: ' + c.changed, c.filled && 'заполнено пустых: ' + c.filled,
        result.added?.length && 'новые показатели: ' + result.added.join(', ')].filter(Boolean)
      return 'Обновлено' + (parts.length ? ' — ' + parts.join(', ') : '') + '.'
    }
    if (result.status === 'unchanged') return 'Изменений в таблицах нет.'
    if (result.status === 'refused') return 'Не сохранено: в таблицах пропали данные, которые уже есть в отчёте (' + (result.lost || []).join(', ') + '). Если так задумано, подтвердите через /vcg или /sheets в боте.'
    if (result.status === 'unreadable') return 'Не удалось прочитать таблицы. Проверьте, что они открыты по ссылке на просмотр.'
    if (result.status === 'no_tables') return 'К проекту не привязаны таблицы: привяжите их командой /sheets в боте.'
    return 'Таблицы уже обновляются. Попробуйте через минуту.'
  }
  function addRefreshControl(anchor, projectId) {
    if (!anchor || !projectId) return
    const box = document.createElement('div')
    box.className = 'table-refresh'
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'btn small'
    button.textContent = 'Обновить из таблиц'
    const note = document.createElement('span')
    note.className = 'table-refresh-note'
    if (refreshNote?.projectId === projectId) note.textContent = refreshNote.text
    button.addEventListener('click', async () => {
      button.disabled = true
      button.textContent = 'Читаю таблицы…'
      note.textContent = ''
      let text
      try {
        text = refreshText(await api(`/projects/${encodeURIComponent(projectId)}/tables/refresh`, { method: 'POST' }))
      } catch (error) {
        text = error.status === 429 ? 'Обновлять можно не чаще раза в минуту.' : 'Не удалось обновить. Попробуйте позже.'
      }
      refreshNote = { projectId, text }
      button.disabled = false
      button.textContent = 'Обновить из таблиц'
      note.textContent = text
      loadReport()
    })
    box.append(button, note)
    anchor.append(box)
  }

  function renderReport(report) {
    const visual = report.visual || {}
    activeReport = report
    renderPeriod(report)
    renderMonthlySheet(report.monthlySheet, report.importedMonths)
    $('vcg-december-tab').hidden = !report.vcgDecember
    $('vcg-december-panel').hidden = !report.vcgDecember
    for (const view of IMPORT_VIEWS) document.querySelector('[data-view="' + view + '"]').hidden = Boolean(report.vcgDecember)
    window.VcgDecemberDashboard?.render($('vcg-december-panel'), report.vcgDecember)
    $('auto-dashboard-tab').hidden = !report.autoDashboard
    $('auto-dashboard-panel').hidden = !report.autoDashboard
    window.AutoDashboard?.render($('auto-dashboard-panel'), report.autoDashboard)
    if (!shareToken && !report.shared) {
      if (report.vcgDecember) addRefreshControl($('vcg-december-panel').querySelector('.vcg-heading'), report.project?.id)
      if (report.autoDashboard?.tables) addRefreshControl($('auto-dashboard-panel').querySelector('.panel'), report.project?.id)
    }
    $('verdict').textContent = visual.verdict || ''
    $('verdict-panel').hidden = !$('verdict').textContent
    $('source-order').value = visual.sourcePerformance?.some(item => numeric(item.amount)) ? 'amount'
      : visual.sourcePerformance?.some(item => numeric(item.outcomes)) ? 'outcomes' : 'leads'
    renderSourceResults(visual)
    renderPlanFact(report.planFact)

    $('sources-title').textContent = visual.sourceTitle || 'Источники'
    $('sources-panel').hidden = !(visual.sources && visual.sources.length)
    renderBars($('sources'), visual.sources || [])

    $('secondary-panel').hidden = !visual.secondary
    if (visual.secondary) {
      $('secondary-title').textContent = visual.secondary.title
      renderBars($('secondary'), visual.secondary.items, visual.secondary.unit || '₽')
    }

    $('stages-panel').hidden = !(visual.stages && visual.stages.length)
    renderBars($('stages'), visual.stages || [])

    $('trend-panel').hidden = !(visual.weeks && visual.weeks.length)
    if (visual.weeks && visual.weeks.length) {
      $('trend-title').textContent = (visual.trendTitle || 'Динамика') + (visual.weeks.some(w => w.perDay != null) ? ' · высота: заявок в день' : '')
      const trend = $('trend')
      trend.replaceChildren()
      trend.style.setProperty('--points', visual.weeks.length)
      const max = Math.max(...visual.weeks.map((w) => w.perDay ?? w.value), 1)
      for (const week of visual.weeks) {
        const col = el('div', 'trend-col')
        const start = week.start || week.label
        const span = week.end ? `${start} — ${week.end}` : String(week.label)
        col.title = `${span}: ${week.value}${week.days ? ` · ${number.format(week.perDay)} в день` : ''}`
        const fill = el('span', 'trend-fill')
        fill.style.height = `${Math.max(3, ((week.perDay ?? week.value) / max) * 100)}%`
        col.appendChild(el('span', 'trend-value', number.format(week.value)))
        col.appendChild(fill)
        const label = week.end ? `${start.slice(5)}–${week.end.slice(5)}` : String(week.label).slice(5)
        col.appendChild(el('span', 'trend-label', label))
        if (week.partial) col.appendChild(el('span', 'trend-partial', 'неполная'))
        trend.appendChild(col)
      }
    }

    renderList('problems-panel', 'problems', visual.problems)
    renderList('recs-panel', 'recs', visual.recommendations)
    $('text').textContent = (report.text || '').replace(/^(\s+)не указано: /gmu, '$1Статус ЦА не указан: ')
    $('note').textContent = visual.note || ''
    setView(activeView)
  }

  function setState(message) {
    $('state').hidden = !message
    $('state').textContent = message || ''
    $('report').hidden = Boolean(message)
    if (message) {
      $('report-title').hidden = true
      $('period').textContent = ''
    }
  }

  async function loadReport() {
    const projectId = $('project').value
    if (!projectId && !shareToken) return
    if (!shareToken) storage.set(PROJECT_KEY, projectId)
    const range = currentRange()
    const seq = ++requestSeq
    setState('Загружаю отчёт…')
    try {
      const base = shareToken ? `/share/${encodeURIComponent(shareToken)}` : `/projects/${encodeURIComponent(projectId)}`
      const directionId = $('direction').value
      const report = await api(`${base}/report?from=${range.from}&to=${range.to}${directionId ? `&directionId=${encodeURIComponent(directionId)}` : ''}`)
      if (seq !== requestSeq) return
      if (!report.entriesCount && !report.monthlySheet && !report.vcgDecember && !report.autoDashboard) {
        setState('За этот период данных нет. Выберите другой период или загрузите данные через бота.')
        renderPeriod(report)
        if (report.lastAvailable) {
          const button = el('button', 'btn', `Показать последние данные: ${report.lastAvailable.from} — ${report.lastAvailable.to}`)
          button.type = 'button'
          button.addEventListener('click', () => {
            $('preset').value = 'custom'
            $('custom').hidden = false
            $('from').value = report.lastAvailable.from
            $('to').value = report.lastAvailable.to
            loadReport()
          })
          $('state').appendChild(button)
        }
        return
      }
      setState(null)
      renderReport(report)
      // A project fed only by tables (/sheets) has nothing on the other tabs: open its dashboard.
      if (!report.entriesCount && report.autoDashboard && !report.vcgDecember && !report.monthlySheet) setView('auto-dashboard')
      if (report.vcgDecember) setView('vcg-december')
    } catch (error) {
      if (seq !== requestSeq || error.message === 'session_expired') return
      if (error.message === 'link_not_found') return setState('Ссылка больше не действует: срок истёк или её отозвали. Попросите новую у того, кто ею поделился.')
      setState(error.message === 'invalid_period' ? 'Проверьте даты периода.' : 'Не удалось загрузить отчёт. Попробуйте обновить страницу.')
    }
  }

  async function loadDirections() {
    const projectId = $('project').value
    const select = $('direction')
    const previous = select.value
    const base = shareToken ? `/share/${encodeURIComponent(shareToken)}` : `/projects/${encodeURIComponent(projectId)}`
    try {
      const { directions } = await api(`${base}/directions`)
      if (!shareToken && $('project').value !== projectId) return
      const all = el('option', null, 'Все направления')
      all.value = ''
      select.replaceChildren(all, ...directions.map(item => {
        const option = el('option', null, item.name)
        option.value = item.id
        return option
      }))
      // One direction (usually «Общее») shows the same as «Все направления»: no choice to offer.
      if (directions.length > 1 && directions.some(item => item.id === previous)) select.value = previous
      else if (directions.length < 2) select.value = ''
      select.hidden = directions.length < 2
    } catch (_) {
      select.hidden = true
      select.value = ''
    }
  }

  // ---------- links ----------

  function shareError(message) {
    $('share-error').hidden = !message
    $('share-error').textContent = message || ''
  }

  async function copyField(id, button) {
    const input = $(id)
    input.select()
    try {
      await navigator.clipboard.writeText(input.value)
    } catch (_) {
      document.execCommand('copy')
    }
    const label = button.textContent
    button.textContent = 'Скопировано'
    setTimeout(() => { button.textContent = label }, 1500)
  }

  async function refreshShareList() {
    const list = $('share-list')
    const projectId = $('project').value
    const { links } = await api(`/projects/${encodeURIComponent(projectId)}/shares`)
    if (!links.length) {
      list.replaceChildren(el('li', 'empty', 'Нет активных ссылок.'))
      return
    }
    list.replaceChildren(...links.map((link) => {
      const item = el('li')
      const used = link.lastUsedAt ? ` · открывали ${dateFormat.format(new Date(link.lastUsedAt))}` : ''
      item.appendChild(el('span', null, `${link.periodsOnly ? 'VCG Club · периоды · ' : link.fullReport ? 'С помесячными данными · ' : ''}до ${dateFormat.format(new Date(link.expiresAt))}${used}`))
      const revoke = el('button', 'btn small', 'Отозвать')
      revoke.type = 'button'
      revoke.addEventListener('click', async () => {
        revoke.disabled = true
        try {
          await api(`/shares/${encodeURIComponent(link.id)}`, { method: 'DELETE' })
          await refreshShareList()
        } catch (_) {
          shareError('Не удалось отозвать ссылку. Попробуйте ещё раз.')
          revoke.disabled = false
        }
      })
      item.appendChild(revoke)
      return item
    }))
  }

  async function openShareDialog() {
    const select = $('project')
    if (!select.value) return
    $('share-title').textContent = `Поделиться отчётом «${select.options[select.selectedIndex].text}»`
    $('share-result').hidden = true
    $('share-result-scope').hidden = true
    $('personal-result').hidden = true
    const canShareFull = fullShareProjects.has(select.value) ||
      (activeReport?.project?.id === select.value && Boolean(activeReport.monthlySheet))
    $('share-scope-option').hidden = !canShareFull
    $('share-scope').value = canShareFull ? (activeView === 'vcg-december' ? 'periods' : '') : 'standard'
    refreshShareButtons()
    shareError(null)
    $('share-modal').hidden = false
    try {
      await refreshShareList()
    } catch (_) {
      shareError('Не удалось загрузить список ссылок.')
    }
  }

  function refreshShareButtons() {
    $('share-scope').disabled = shareGenerationPending
    const disabled = shareGenerationPending || !$('share-scope').value
    for (const button of document.querySelectorAll('[data-days]')) button.disabled = disabled
  }

  async function createShareLink(days) {
    const scope = $('share-scope').value
    if (!scope || shareGenerationPending) return
    const projectId = $('project').value
    const periodsOnly = scope === 'periods'
    const fullReport = scope === 'full'
    shareGenerationPending = true
    refreshShareButtons()
    $('share-result').hidden = true
    $('share-result-scope').hidden = true
    shareError(null)
    try {
      const result = await api(`/projects/${encodeURIComponent(projectId)}/shares`, { method: 'POST', body: JSON.stringify({ days, fullReport, ...(periodsOnly ? { periodsOnly } : {}) }) })
      if (Boolean(result.periodsOnly) !== periodsOnly || Boolean(result.fullReport) !== fullReport) throw new Error('share_scope_unconfirmed')
      if ($('project').value !== projectId) return
      $('share-url').value = result.url
      $('share-result-scope').textContent = periodsOnly ? 'Открыт только отчёт «VCG Club · периоды» за все доступные периоды.' : fullReport ? 'Открыт обычный отчёт с вкладкой «По месяцам».' : 'Создана ссылка на обычный отчёт, без вкладки «По месяцам».'
      $('share-result-scope').hidden = false
      $('share-result').hidden = false
      try { await refreshShareList() } catch (_) { /* The new link is already available. */ }
    } catch (_) {
      shareError('Не удалось создать ссылку выбранного типа. Попробуйте ещё раз.')
    } finally {
      shareGenerationPending = false
      refreshShareButtons()
    }
  }

  async function issuePersonalLink() {
    shareError(null)
    try {
      const { url } = await api('/me/personal-link', { method: 'POST' })
      $('personal-url').value = url
      $('personal-result').hidden = false
    } catch (_) {
      shareError('Не удалось выпустить ссылку. Попробуйте ещё раз.')
    }
  }

  async function loginWithLink(linkToken) {
    try {
      const result = await api('/auth/link', { method: 'POST', body: JSON.stringify({ token: linkToken }) })
      token = result.token
      storage.set(TOKEN_KEY, token)
      // Keep the address clean so the permanent link is not left in the tab or shared by accident.
      window.history.replaceState(null, '', window.location.pathname + window.location.search)
      start()
    } catch (_) {
      showLogin('Эта постоянная ссылка больше не действует. Выпустите новую в боте командой /web или войдите через Telegram.')
    }
  }

  async function startShared(linkToken) {
    shareToken = linkToken
    $('login').hidden = true
    $('dashboard').hidden = false
    $('controls').hidden = false
    for (const id of ['project', 'share-open', 'user', 'logout']) $(id).hidden = true
    setState('Открываю отчёт…')
    try {
      const meta = await api(`/share/${encodeURIComponent(shareToken)}`)
      document.title = `${meta.project.name} — отчёт`
      $('shared-banner').hidden = false
      $('shared-banner').textContent = `Отчёт «${meta.project.name}» открыт по ссылке, только для просмотра. Ссылка действует до ${dateFormat.format(new Date(meta.expiresAt))}.`
      if (meta.vcgDecember) {
        $('controls').hidden = true
        $('state').hidden = true
        document.body.classList.add('vcg-december-active')
        const panel = $('vcg-december-panel')
        $('report').replaceChildren(panel)
        panel.hidden = false
        $('report').hidden = false
        window.VcgDecemberDashboard.render(panel, meta.vcgDecember)
        return
      }
      if (meta.defaultRange) {
        $('preset').value = 'custom'
        $('custom').hidden = false
        $('from').value = meta.defaultRange.from
        $('to').value = meta.defaultRange.to
      }
      await loadDirections()
      loadReport()
    } catch (error) {
      setState(error.message === 'link_not_found'
        ? 'Ссылка больше не действует: срок истёк или её отозвали. Попросите новую у того, кто ею поделился.'
        : 'Сервер недоступен. Если он спал, подождите несколько секунд и обновите страницу.')
    }
  }

  async function start() {
    $('login').hidden = true
    $('controls').hidden = false
    $('dashboard').hidden = false
    setState('Загружаю проекты… Если сервер спал, это займёт несколько секунд.')
    try {
      const [{ user }, { projects }] = await Promise.all([api('/me'), api('/projects')])
      $('user').textContent = user.username ? `@${user.username}` : user.firstName || ''
      fullShareProjects.clear()
      projects.filter(p => p.canShareFullReport === true).forEach(p => fullShareProjects.add(p.id))
      const select = $('project')
      select.replaceChildren(...projects.map((p) => {
        const option = el('option', null, p.name)
        option.value = p.id
        return option
      }))
      if (!projects.length) {
        setState('У вас пока нет проектов. Создайте проект и загрузите данные в боте — они появятся здесь.')
        return
      }
      const saved = storage.get(PROJECT_KEY)
      if (saved && projects.some((p) => p.id === saved)) select.value = saved
      await loadDirections()
      loadReport()
    } catch (error) {
      if (error.message !== 'session_expired') setState('Сервер недоступен. Попробуйте обновить страницу через несколько секунд.')
    }
  }

  $('project').addEventListener('change', async () => { $('direction').value = ''; await loadDirections(); loadReport() })
  $('direction').addEventListener('change', loadReport)
  for (const button of views) button.addEventListener('click', () => setView(button.dataset.view))
  $('source-order').addEventListener('change', () => {
    if (activeReport) renderSourceResults(activeReport.visual || {})
  })
  $('preset').addEventListener('change', () => {
    const custom = $('preset').value === 'custom'
    $('custom').hidden = !custom
    if (custom) {
      const range = presetRange('30')
      $('from').value = $('from').value || range.from
      $('to').value = $('to').value || range.to
    }
    loadReport()
  })
  $('from').addEventListener('change', loadReport)
  $('to').addEventListener('change', loadReport)
  $('logout').addEventListener('click', logout)

  $('share-scope').addEventListener('change', () => {
    $('share-result').hidden = true
    $('share-result-scope').hidden = true
    refreshShareButtons()
  })
  $('share-open').addEventListener('click', openShareDialog)
  $('share-close').addEventListener('click', () => { $('share-modal').hidden = true })
  $('share-modal').addEventListener('click', (event) => { if (event.target === $('share-modal')) $('share-modal').hidden = true })
  document.addEventListener('keydown', (event) => { if (event.key === 'Escape') $('share-modal').hidden = true })
  for (const button of document.querySelectorAll('[data-days]')) {
    button.addEventListener('click', () => createShareLink(Number(button.dataset.days)))
  }
  for (const button of document.querySelectorAll('[data-copy]')) {
    button.addEventListener('click', () => copyField(button.dataset.copy, button))
  }
  $('personal-issue').addEventListener('click', issuePersonalLink)

  // Tokens come in the URL fragment: #s=… share link, #k=… personal link.
  window.addEventListener('hashchange', () => {
    const next = new URLSearchParams(window.location.hash.slice(1))
    if (shareToken || next.has('s') || next.has('k')) window.location.reload()
  })
  const params = new URLSearchParams(window.location.hash.slice(1))
  if (params.get('s')) startShared(params.get('s'))
  else if (params.get('k')) loginWithLink(params.get('k'))
  else if (token) start()
  else showLogin()
})()

