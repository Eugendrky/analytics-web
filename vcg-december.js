(function (root) {
  'use strict'
  const statusNames = {
    applied: 'Заявка получена', contact: 'Первичный контакт', questionnaire: 'Анкета заполнена',
    scheduled: 'Назначено интервью', interviewed: 'Проведено интервью', season: 'Вернуться в сезон',
    resident: 'Резидент', investor: 'Инвестор', closed: 'Закрыто', transferred: 'Передано в коммерцию',
  }
  const sourceNames = { instagram: 'Instagram (ig)', facebook: 'Facebook (fb)', ads: 'Facebook Ads', sendpulse: 'SendPulse', unknown: 'Источник не указан' }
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
  const share = (part, whole) => whole ? new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 }).format(100 * part / whole) + '%' : '—'
  const day = date => date.slice(8) + '.' + date.slice(5, 7)
  const addDays = (date, n) => new Date(Date.parse(date) + n * 86400000).toISOString().slice(0, 10)
  function summarize(rows, getter) {
    const values = rows.map(getter)
    const known = values.filter(v => typeof v === 'number' && Number.isFinite(v))
    return { value: known.length ? known.reduce((sum, v) => sum + v, 0) : null, partial: known.length !== values.length }
  }
  const show = item => fmt(item?.value)
  const eventNames = { registered: 'Зарегистрировались', attended: 'Посетили' }
  // Known keys keep the site's wording; a row the bot found in the tables keeps its own name.
  function labelMap(data, group, nice) {
    const found = data.labels?.[group] || {}
    const keys = [...new Set([...Object.keys(found), ...(data.labels ? [] : Object.keys(nice))])]
    const fresh = new Set((data.newLabels || []).filter(n => n.group === group).map(n => n.key))
    return Object.fromEntries(keys.map(key => {
      const raw = found[key]
      const name = nice[key] || (typeof raw === 'string' ? raw : raw?.label) || key
      return [key, fresh.has(key) ? name + ' · новое' : name]
    }))
  }
  function groups(rows, granularity) {
    const grouping = new Map()
    for (const row of rows) {
      const key = row.end && granularity !== 'month' ? row.date : granularity === 'month' ? row.date.slice(0, 7) : granularity === 'week'
        ? addDays(row.date, -((new Date(row.date).getUTCDay() + 6) % 7)) : row.date
      if (!grouping.has(key)) grouping.set(key, [])
      grouping.get(key).push(row)
    }
    return [...grouping.values()].map(items => ({
      label: items.length === 1 && !items[0].end ? day(items[0].date) : day(items[0].date) + '–' + day(items.at(-1).end || items.at(-1).date),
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
  function chart(items, key, title) {
    const value = g => key ? g.statuses[key] : g.leads
    const panel = section(title || 'Динамика заявок')
    const scroll = el('div', 'vcg-chart-scroll')
    const plot = el('div', 'vcg-chart')
    plot.setAttribute('role', 'list')
    const max = Math.max(1, ...items.map(g => value(g).value || 0))
    for (const g of items) {
      const item = el('div', 'vcg-chart-col')
      item.setAttribute('role', 'listitem')
      item.setAttribute('aria-label', g.label + ': ' + show(value(g)))
      const space = el('div', 'vcg-chart-space')
      const fill = el('div', 'vcg-chart-fill')
      fill.style.height = (100 * (value(g).value || 0) / max) + '%'
      fill.append(el('span', null, show(value(g))))
      space.append(fill)
      item.append(space, el('span', 'vcg-chart-label', g.label))
      plot.append(item)
    }
    scroll.append(plot)
    panel.append(scroll)
    return panel
  }
  function detail(items, granularity) {
    const panel = el('div','period-list')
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
    const foot=el('tfoot'), totals=el('tr')
    totals.append(el('th',null,'Итого'))
    for(const field of ['leads',...stages]) {
      const values=items.map(i=>field==='leads'?i.leads:i.statuses[field])
      totals.append(el('td',null,show(summarize(values,x=>x.value))))
    }
    foot.append(totals)
    table.append(thead, body, foot)
    wrapper.append(table)
    panel.append(wrapper)
    return panel
  }
  function change(now, before, unit) {
    if (now == null || before == null) return '—'
    if (now === before) return unit === 'pct' ? '0 п. п.' : '0%'
    if (before === 0 && unit !== 'pct') return 'с нуля'
    const n = (now-before)*100/(unit==='pct'?1:before)
    return (n>0?'+':'−')+fmt(Math.abs(n))+(unit==='pct'?' п. п.':'%')
  }
  function meter(text,value,max,style,month) {
    const box=el('div','value-meter '+style)
    if(month) box.setAttribute('aria-label',month+': '+text)
    if(value>0 && max>0) {
      const fill=el('span','value-fill')
      fill.style.width=Math.min(100,100*value/max)+'%'
      box.append(fill)
    }
    box.append(el('strong',null,text))
    return box
  }
  // quality: weeks of «Качество заявок» inside the period, or null when the project has no such sheet.
  // Data the bot read from new sheets but has no place for yet: metric × period, as in the table.
  const UNPLACED='Новые данные из таблиц — ещё не распределены'
  function unplacedPanel(unplaced, from, to) {
    const panel=el('div','unplaced-list')
    const all=Object.keys(unplaced.periods).sort()
    const inside=all.filter(id=>id.slice(0,10)>=from&&id.slice(11)<=to)
    const ids=(inside.length?inside:all).slice(-12)
    const span=id=>{const [a,b]=id.split('/');return a===b?day(a):day(a)+'–'+day(b)}
    panel.append(el('p','vcg-small','Бот прочитал эти данные'+(unplaced.sheets?.length?' из листов '+unplaced.sheets.map(t=>'«'+t+'»').join(', '):'')+
      ', но пока не знает, куда их поставить в отчёте. Напишите, куда добавить, — появится постоянное правило.'+
      (inside.length?'':' За выбранные даты данных нет — показаны последние периоды.')+(((inside.length?inside:all).length>12)?' Показаны последние 12 периодов.':'')))
    const wrapper=el('div','table-scroll'); wrapper.tabIndex=0
    const table=el('table','vcg-table'), thead=el('thead'), head=el('tr')
    for (const title of ['Показатель',...ids.map(span)]) { const cell=el('th',null,title); cell.scope='col'; head.append(cell) }
    thead.append(head)
    const body=el('tbody')
    const value=(v,unit)=>v==null?'—':unit==='pct'?fmt(v*100)+'%':unit==='usd'?'$'+fmt(v):fmt(v)
    for (const [key,{label,unit}] of Object.entries(unplaced.labels)) {
      if (!ids.some(id=>unplaced.periods[id]?.[key]!=null)) continue
      const row=el('tr'), name=el('th',null,label); name.scope='row'
      row.append(name,...ids.map(id=>el('td',null,value(unplaced.periods[id]?.[key],unit))))
      body.append(row)
    }
    table.append(thead,body); wrapper.append(table); panel.append(wrapper)
    return panel
  }
  function sourceList(rows,total,sources,quality) {
    const list=el('div','source-list'+(quality?' with-quality':''))
    const head=el('div','source-line source-heading')
    head.append(el('span',null,'Источник'),el('span',null,'Заявки'))
    if (quality) head.append(el('span',null,'Целевые'),el('span',null,'Нецелевые'),el('span',null,'В работе'))
    head.append(el('span',null,'Доля заявок'))
    list.append(head)
    const entries=Object.entries(sources).map(([k,label])=>[k,label,summarize(rows,r=>r.sources[k])])
    for(const [key,label,item] of entries.sort((a,b)=>(b[2].value??-1)-(a[2].value??-1))) {
      const row=el('div','source-line')
      const pct=total && item.value!=null ? fmt(100*item.value/total)+'%' : '—'
      row.append(el('span',null,label),el('strong',null,show(item)))
      if (quality) {
        const own=quality.filter(q=>q.source===key)
        row.append(el('strong','target-value',own.length?show(summarize(own,q=>q.target)):'—'),
          el('strong','other-value',own.length?show(summarize(own,q=>q.other)):'—'),
          el('strong','work-value',own.length?show(summarize(own,q=>q.work)):'—'))
      }
      row.append(meter(pct,item.value,total,'current'))
      list.append(row)
    }
    return list
  }
  function marketingPanel(months, key, compare, extra = {}, only = null) {
    const data=months[key]
    const prev=new Date(Date.UTC(+key.slice(0,4),+key.slice(5)-2,1)).toISOString().slice(0,7)
    const previous=compare?months[prev]:null
    const name=k=>new Intl.DateTimeFormat('ru-RU',{month:'long',timeZone:'UTC'}).format(new Date(k+'-01'))
    const panel=el('div','compare-list'+(previous?' paired':''))
    const fields=new Map(marketing.map(([k,label,unit])=>[k,{label,unit}]))
    fields.set('adClubLeads',{label:'Заявки из рекламы клуба'})
    fields.set('adEventLeads',{label:'Заявки из рекламы мероприятий'})
    for (const [k, item] of Object.entries(extra)) if (!fields.has(k)) fields.set(k, item)
    const grouped = ['spend','clubSpend','eventSpend','smmSpend','clubLeads','adClubLeads','clubCpl','eventLeads','adEventLeads','eventCpl',
      'offlineRegistrations','offlineAttendees','offlineRate','onlineRegistrations','onlineViewers','profileVisits','evergreenSearch','instagramLinks',
      'investmentContacted','investmentConfirmed','investmentAgents']
    const other = [...fields.keys()].filter(k => !grouped.includes(k))
    for(const [title,keys] of [
      ['Расходы',['spend','clubSpend','eventSpend','smmSpend']],
      ['Заявки и стоимость',['clubLeads','adClubLeads','clubCpl','eventLeads','adEventLeads','eventCpl']],
      ['Мероприятия',['offlineRegistrations','offlineAttendees','offlineRate','onlineRegistrations','onlineViewers']],
      ['Переходы и посещения',['profileVisits','evergreenSearch','instagramLinks']],
      ['Инвестиционный интерес',['investmentContacted','investmentConfirmed','investmentAgents']],
      ['Другие показатели',other]
    ]) {
      if (only && !only.includes(title)) continue
      let started=false
      for(const k of keys) {
        const a=data[k], b=previous?.[k]
        if(a==null && b==null) continue
        const base={adClubLeads:'clubLeads',adEventLeads:'eventLeads'}[k]
        if(base && a===data[base] && (!previous || b===previous[base])) continue
        if(!started) {
          const head=el('div','metric-line metric-heading')
          head.append(el('h4',null,title),el('span','current-name',name(key)))
          if(previous) head.append(el('span','prior-name',name(prev)),el('span','delta-title','Изменение'))
          panel.append(head)
        }
        started=true
        const {label,unit}=fields.get(k) || {label:k}
        const format=n=>n==null?'—':unit==='usd'?'$'+fmt(n):unit==='pct'?fmt(n*100)+'%':fmt(n)
        const max=unit==='pct'?1:previous?Math.max(a||0,b||0,1e-8):Math.max(...Object.values(months).map(m=>m?.[k]||0),1e-8)
        const row=el('div','metric-line metric-data')
        row.append(el('span','metric-title',label),meter(format(a),a,max,'current',name(key)))
        if(previous) {
          const delta=change(a,b,unit)
          row.append(meter(format(b),b,max,'prior',name(prev)),el('span','delta-value',delta))
        }
        panel.append(row)
      }
    }
    return panel
  }
  // «Выводы» of the Marketing and Sales tabs: numbers counted on the server, wording by the model or by rules.
  function insightsPanel(item) {
    const panel = el('article', 'vcg-box vcg-insights')
    panel.append(el('h3', null, item?.source === 'ai' ? 'Выводы ИИ' : 'Выводы'))
    if (!item || item.empty) {
      panel.append(el('p', 'vcg-small', 'Пока не с чем сравнить: нужны полные данные CRM за две недели или за два одинаковых отрезка месяцев.'))
      return panel
    }
    const list = (title, lines, cls) => {
      if (!lines?.length) return
      const box = el('div', 'insight-group ' + cls)
      box.append(el('h4', null, title))
      const ul = el('ul')
      for (const line of lines) ul.append(el('li', null, line))
      box.append(ul)
      panel.append(box)
    }
    for (const period of item.periods || []) {
      const box = el('div', 'insight-period')
      box.append(el('p', 'insight-title', period.title))
      panel.append(box)
      list('Выросло', period.up, 'up')
      list('Просело', period.down, 'down')
      list('Без изменений', period.same, 'same')
    }
    list('Узкое место', item.problems, 'problems')
    list('Что сделать', item.recommendations, 'actions')
    if (item.source !== 'ai') panel.append(el('p', 'vcg-small', 'Сформулировано по правилам; ИИ перепишет выводы после следующего обновления таблиц.'))
    return panel
  }
  // Leads that reached a stage or went further (current statuses: a resident or investor has passed every stage).
  const reach = { questionnaire: ['questionnaire','scheduled','interviewed','transferred','resident','investor'], scheduled: ['scheduled','interviewed','transferred','resident','investor'],
    interviewed: ['interviewed','transferred','resident','investor'], transferred: ['transferred','resident','investor'] }
  function funnelPanel(rows, total) {
    const panel = section('Воронка: дошли до этапа')
    let prev = total
    const line = (label, value, base) => {
      const row = el('div', 'vcg-bar-row funnel-row')
      const track = el('span', 'vcg-bar-track')
      const fill = el('span', 'vcg-bar-fill')
      fill.style.width = (total ? 100 * (value || 0) / total : 0) + '%'
      track.append(fill)
      const conv = base ? share(value, base) + ' от предыдущего' : ''
      row.append(el('span', 'vcg-bar-label', label), track, el('strong', null, fmt(value)), el('span', 'funnel-conv', conv))
      panel.append(row)
    }
    line('Заявки', total, null)
    for (const key of stages) {
      const value = summarize(rows, r => reach[key].reduce((s, k) => s + (r.statuses[k] ?? 0), 0)).value
      line(statusNames[key], value, prev)
      prev = value
    }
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
    const all=[...(data.periods || []),...data.rows].sort((a,b)=>a.date.localeCompare(b.date))
    const months=data.marketing && data.month ? {...data.months,[data.month]:data.marketing} : {...data.months}
    const statuses=labelMap(data,'statuses',statusNames), sources=labelMap(data,'sources',sourceNames), events=labelMap(data,'events',eventNames)
    const extraMarketing=Object.fromEntries(Object.entries(data.labels?.marketing || {}).map(([k,v])=>[k,{label:v.label+((data.newLabels||[]).some(n=>n.group==='marketing'&&n.key===k)?' · новое':''),unit:v.unit==='number'?undefined:v.unit}]))
    const monthName=m=>new Intl.DateTimeFormat('ru-RU',{month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(m+'-01'))
    const first = [all[0].date,...Object.keys(months).map(m=>m+'-01')].sort()[0]
    const last = all.reduce((max,r)=>(r.end||r.date)>max?(r.end||r.date):max,all[0].date)
    const years=[...new Set([first,last].map(d=>d.slice(0,4)))].join('–')
    const header = el('header', 'vcg-heading')
    const titles = el('div')
    titles.append(el('span', 'vcg-eyebrow', 'VCG CLUB / АНАЛИТИКА'), el('h2', null, 'Лиды и результаты клуба'),
      el('p', null, 'CRM и маркетинг · '+years))
    const stamp = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Bangkok' }).format(new Date(data.asOf))
    const badge = el('span', 'vcg-badge', (data.mode === 'telegram' ? 'Обновлено через Telegram · ' : data.mode === 'live' ? 'Из Google Таблиц · ' : data.mode === 'stale' ? 'Последний сохранённый срез · ' : 'Срез таблиц · ') + stamp)
    header.append(titles, badge)
    const tabs = el('nav', 'vcg-tabs')
    tabs.setAttribute('aria-label', 'Разделы отчёта')
    const modes = [['all', 'Общий'], ['marketing', 'Маркетинг'], ['sales', 'Продажи']]
    let mode = modes.some(m => m[0] === container.dataset.vcgMode) ? container.dataset.vcgMode : 'all'
    for (const [value, name] of modes) {
      const button = el('button', 'vcg-tab', name)
      button.type = 'button'; button.dataset.vcgMode = value
      button.setAttribute('aria-pressed', String(value === mode))
      button.addEventListener('click', () => {
        mode = container.dataset.vcgMode = value
        for (const b of tabs.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.vcgMode === mode))
        refresh()
      })
      tabs.append(button)
    }
    const controls = el('div', 'vcg-box vcg-controls')
    const from = el('input')
    from.type = 'date'; from.min = first; from.max = last; from.value = previous.from >= first && previous.from <= last ? previous.from : all[0].date; from.dataset.vcgFrom = ''
    const to = el('input')
    to.type = 'date'; to.min = first; to.max = last; to.value = previous.to >= first && previous.to <= last ? previous.to : last; to.dataset.vcgTo = ''
    const group = el('select')
    group.dataset.vcgGroup = ''
    for (const [value, name] of [['day', 'День'], ['week', 'Неделя'], ['month', 'Месяц']]) {
      const option = el('option', null, name); option.value = value; group.append(option)
    }
    group.value = previous.group || 'month'
    const preset=el('select')
    const ranges=new Map()
    function add(label,a,b,unit) {
      const opt=el('option',null,label)
      opt.value=String(ranges.size)
      ranges.set(opt.value,[a,b,unit]); preset.append(opt)
    }
    add('Свой период')
    add('Вся CRM',all[0].date,last,'month')
    for (const m of [...new Set([...Object.keys(months),...all.map(r=>r.date.slice(0,7))])].sort().reverse()) {
      const end=new Date(Date.UTC(+m.slice(0,4),Number(m.slice(5)),0)).toISOString().slice(0,10)
      add(monthName(m),m+'-01',end>last?last:end,'week')
    }
    const weeks=new Map()
    for (const r of all) {
      const key=r.end?r.date:addDays(r.date,-((new Date(r.date).getUTCDay()+6)%7))
      weeks.set(key,[weeks.get(key)?.[0]||r.date,r.end||r.date])
    }
    for (const [a,b] of [...weeks.values()].reverse()) add(day(a)+'–'+day(b),a,b,'week')
    preset.value=previous.from?'0':'1'
    preset.addEventListener('change',()=>{
      const [a,b,u]=ranges.get(preset.value)
      if (a) {from.value=a;to.value=b;group.value=u;refresh()}
    })
    controls.append(field('Период',preset),field('С', from), field('По', to), field('Группировка', group))
    const body = el('div', 'vcg-body')
    container.append(header, tabs, controls, body)
    const sectionStates=new Map()
    function refresh() {
      for (const section of body.querySelectorAll('details')) sectionStates.set(section.firstChild.textContent,section.open)
      body.replaceChildren()
      if (!from.value || !to.value || from.value > to.value) {
        body.append(el('p', 'vcg-empty', 'Укажите корректный период.'))
        return
      }
      if(data.historyError) body.append(el('p','vcg-alert','Не удалось обновить историю. Проверьте доступ к таблицам.'))
      if(data.syncIssue) body.append(el('p','vcg-alert',data.syncIssue))
      if(data.newLabels?.length) body.append(el('p','vcg-small','Новые строки в таблицах, добавлены в отчёт: '+data.newLabels.map(n=>n.label).join(', ')+'.'))
      const visibleMonths=Object.keys(months).sort().filter(m=>m>=from.value.slice(0,7)&&m<=to.value.slice(0,7)&&Object.values(months[m]).some(v=>v!=null))
      if (mode !== 'all') body.append(insightsPanel(data.insights?.[mode]))
      function showMarketing() {
        const compare=group.value!=='day' && from.value!==to.value
        for(const m of visibleMonths) {
          if (mode==='sales') {
            const panel=marketingPanel(months,m,compare,extraMarketing,['Инвестиционный интерес'])
            if (panel.childNodes.length) body.append(fold('Инвестиционный интерес · '+monthName(m),panel))
          } else body.append(fold('Маркетинг · '+monthName(m)+' · данные за месяц',marketingPanel(months,m,compare,extraMarketing,
            mode==='marketing'?['Расходы','Заявки и стоимость','Мероприятия','Переходы и посещения','Другие показатели']:null)))
        }
      }
      const rows=all.filter(r=>r.date>=from.value && (r.end||r.date)<=to.value)
      const cuts=all.filter(r=>r.end && r.date<=to.value && r.end>=from.value && !rows.includes(r))
      if (cuts.length) body.append(el('p','vcg-small','Не включены неполные интервалы CRM: '+cuts.map(r=>day(r.date)+'–'+day(r.end)).join(', ')+'.'))
      if (!rows.length) {
        body.append(el('p','vcg-empty','За выбранные даты нет полных периодов CRM.'))
        showMarketing()
        return
      }
      if (rows.some(r=>r.end) && group.value==='day') body.append(el('p','vcg-small','Для части периодов в таблице есть только интервалы, без разбивки по дням.'))
      if(from.value<all[0].date) body.append(el('p','vcg-small','Данные CRM с '+day(all[0].date)+'.'))
      const total = summarize(rows, r => r.leads)
      const stats = Object.fromEntries(Object.keys(statuses).map(key => [key, summarize(rows, r => r.statuses[key])]))
      const kpis = el('div', 'vcg-kpis')
      if (mode==='all') kpis.append(card('Всего заявок', show(total), false),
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
      if (rows.reduce((n,r)=>n+1+(r.end?(Date.parse(r.end)-Date.parse(r.date))/86400000:0),0) !== coverage) warnings.push('Есть дни без данных; отсутствующие дни не считаются нулями.')
      const items = groups(rows, group.value)
      const grid = el('div', 'vcg-charts')
      if (mode==='sales') grid.append(funnelPanel(rows, total.value), barPanel('Сейчас на этапе', rows, statuses, (r,k) => r.statuses[k], total.value))
      else if (mode==='marketing') { const wide=chart(items); wide.style.gridColumn='1 / -1'; grid.append(wide) }
      else grid.append(chart(items), barPanel('Текущие этапы заявок', rows, statuses, (r,k) => r.statuses[k], total.value))
      body.append(kpis)
      function fold(title, content) {
        const node = el('details','vcg-panel')
        const summary = el('summary',null,title)
        summary.style.cursor = 'pointer'
        node.open=sectionStates.get(title) ?? (title==='Источники заявок' || title==='Заявки по периодам' || title===UNPLACED || title.startsWith('Маркетинг · ') || title.startsWith('Инвестиционный интерес · '))
        node.append(summary)
        if(content) node.append(content)
        return node
      }
      body.append(grid)
      const block = el('section','vcg-events')
      const tiles = el('div','event-tiles')
      for (const [key,label] of Object.entries(events)) {
        const metric = summarize(rows,r=>r.events?.[key])
        tiles.append(card(label,show(metric),key==='attended'))
        if (metric.partial) warnings.push(label+' (CRM): '+(metric.value==null?'нет данных за период.':'учтены только заполненные дни.'))
      }
      block.append(el('h3',null,'Мероприятия по данным CRM'),tiles)
      // Целевые: weeks of «Качество заявок» that lie inside the period, like CRM intervals.
      const allQuality=data.quality||null
      // Only include a trailing partial week at the CRM frontier, never in a historical slice.
      const asOfDay=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Bangkok'}).format(new Date(data.asOf))
      const trailing=q=>to.value===last && q.date<=last && last<q.end && q.date<=asOfDay && asOfDay<=q.end
      const quality=allQuality&&allQuality.filter(q=>q.date>=from.value&&((q.end||q.date)<=to.value||trailing(q)))
      const partialWeeks=[...new Set((quality||[]).filter(trailing).map(q=>day(q.date)+'–'+day(q.end)))]
      if (allQuality) {
        const cut=[...new Set(allQuality.filter(q=>q.end&&q.date<=to.value&&q.end>=from.value&&!quality.includes(q)).map(q=>day(q.date)+'–'+day(q.end)))]
        if (cut.length) warnings.push('Целевые (лист «Качество заявок»): не включены недели, выходящие за период: '+cut.join(', ')+'.')
      }
      const sourcePanel=fold('Источники заявок',null)
      if(partialWeeks.length) sourcePanel.append(el('p','vcg-small quality-note','Качество заявок: '+partialWeeks.join(', ')+' · неполная неделя. Учтены доступные значения за неделю, CRM по '+day(last)+'.'))
      sourcePanel.append(sourceList(rows,total.value,sources,quality))
      if (mode==='marketing') {
        const target=quality&&quality.length?summarize(quality,q=>q.target):null
        const qualityTotal=quality&&quality.length?summarize(quality,q=>q.total).value:null
        const spend=summarize(visibleMonths.filter(m=>months[m].spend!=null),m=>months[m].spend)
        const attended=summarize(rows,r=>r.events?.attended)
        kpis.append(card('Всего заявок', show(total), false),
          card('Целевые', target?show(target):'—', false),
          card('Доля целевых', target?.value!=null&&qualityTotal?share(target.value,qualityTotal):'—', false),
          card('Расходы'+(spend.value!=null?' · '+visibleMonths.filter(m=>months[m].spend!=null).length+' мес.':''), spend.value!=null?'$'+fmt(spend.value):'—', false),
          card('Посетили мероприятия', show(attended), true))
        body.append(sourcePanel, block)
        showMarketing()
        if (data.unplaced) body.append(fold(UNPLACED,unplacedPanel(data.unplaced,from.value,to.value)))
      } else if (mode==='sales') {
        const reached=summarize(rows,r=>reach.transferred.reduce((s,k)=>s+(r.statuses[k]??0),0))
        kpis.append(card('Всего заявок', show(total), false),
          card('Проведено интервью', show(stats.interviewed), false),
          card('Передано в коммерцию', show(stats.transferred), true),
          card('Резиденты', show(stats.resident), false),
          card('Инвесторы', show(stats.investor), false),
          card('Дошли до коммерции', share(reached.value||0,total.value), false))
        const dynamics=el('div','vcg-charts')
        dynamics.append(chart(items,'transferred','Передано в коммерцию по периодам'), chart(items,'interviewed','Проведено интервью по периодам'))
        body.append(dynamics, fold('Заявки по периодам',detail(items, group.value)))
        showMarketing()
      } else {
        body.append(block,sourcePanel,
          fold('Заявки по периодам',detail(items, group.value)))
        if (data.unplaced) body.append(fold(UNPLACED,unplacedPanel(data.unplaced,from.value,to.value)))
        showMarketing()
      }
      const notes = el('div', 'report-notes')
      for (const line of [...(data.ownerNotes || []), ...warnings,
        'Заявки считаются по строке «Итого заявок» и датам CRM. Часовой пояс: Пхукет (UTC+7).',
        'Этапы показывают текущий статус заявок, а не историю переходов. Источники определяются по меткам CRM.',
        ...(mode==='sales' ? ['Воронка «дошли до этапа»: заявки на этом этапе и дальше; резиденты и инвесторы считаются прошедшими все этапы, «Закрыто» и «Вернуться в сезон» — нет.'] : []),
        ...(mode!=='all' ? ['Выводы сравнивают последние полные данные CRM (неделя или 7 дней, месяц с начала против тех же дней прошлого месяца), а не выбранный период. Числа считает код; ИИ только формулирует, и ответ с числом, которого нет в расчёте, отбрасывается.'] : []),
        ...(data.legacyMonths ? ['Из прежнего среза «По месяцам» (этих данных нет в таблицах): ' + Object.entries(data.legacyMonths).sort().map(([m,keys])=>monthName(m)+' — '+keys.map(k=>(marketing.find(x=>x[0]===k)||[k,data.labels?.marketing?.[k]?.label||k])[1]).join(', ')).join('; ')+'.'] : []),
        ...(allQuality ? ['Целевые, нецелевые и «В работе»: полные недели из листа «Качество заявок» и текущая неполная неделя, если выбран период с её начала по последнюю дату CRM. «Источник не указан» = «Без источника».'] : []),
        'В каждой строке маркетинга длина полосы показывает отношение к большему значению пары. В режиме без сравнения используется максимум за доступные месяцы. Для доходимости шкала до 100%.',
        'Маркетинг доступен только по месяцам. Интервалы CRM без дневной разбивки учитываются целиком.'
      ]) notes.append(el('p', 'vcg-small', line))
      body.append(fold('Примечания', notes))
    }
    for (const node of [from, to, group]) node.addEventListener('change', ()=>{preset.value='0';refresh()})
    refresh()
  }
  const exported = { render, summarize, groups, change }
  if (typeof module !== 'undefined') module.exports = exported
  else root.VcgDecemberDashboard = exported
})(typeof window !== 'undefined' ? window : globalThis)
