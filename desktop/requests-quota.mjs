export function installRecords(view, report, i18n) {
  const tr = (k, fallback, params) => (i18n ? i18n.t(k, params) : fallback);
  const intlLocale = () => i18n?.intlLocale || 'zh-CN';
  const $ = sel => view.querySelector(sel);
  const el = (tag, text, cls) => {
    const node = document.createElement(tag);
    if (text != null) node.textContent = text;
    if (cls) node.className = cls;
    return node;
  };
  let fmtLocale = '';
  let number, datetime;
  function ensureFormatters() {
    const loc = intlLocale();
    if (loc === fmtLocale) return;
    fmtLocale = loc;
    number = i18n?.formatCount ?? new Intl.NumberFormat(loc).format;
    datetime = i18n?.locale === 'en' ? i18n.formatNumericDate : new Intl.DateTimeFormat(loc, { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).format;
  }
  const fullDate = ms => i18n?.locale === 'en' ? i18n.formatNumericDate(ms)
    : new Date(ms).toLocaleString(intlLocale(), { hour12: false });
  const displayModel = name => (!name || name === '未知模型') ? tr('common.unknownModel', '未知模型') : name;
  let page = 0;
  const pageSize = 50;
  function options(select, all, entries) {
    const old = select.value;
    select.replaceChildren(new Option(all,''));
    for (const [value,title] of entries) select.add(new Option(title,value));
    select.value = [...select.options].some(o => o.value === old) ? old : '';
  }
  function filters() {
    options($('#request-model'), tr('requests.allModels', '全部模型'),
      [...new Set(report.requests.map(r => r.model))].sort().map(n => [n, displayModel(n)]));
    options($('#request-thread'), tr('requests.allThreads', '全部会话'),
      Object.values(report.threads).map(t => [t.id, t.title]));
  }
  function requests() {
    ensureFormatters();
    const query = $('#query').value.trim().toLocaleLowerCase();
    const model = $('#request-model').value, thread = $('#request-thread').value, drop = $('#request-result').value;
    const rows = report.requests.filter(r => (!model || r.model === model) && (!thread || r.thread === thread) &&
      (!drop || r.cacheDrop) && (!query || [r.id, r.thread, r.model, displayModel(r.model), report.threads[r.thread].title, report.threads[r.thread].project]
        .some(value => value.toLocaleLowerCase().includes(query))));
    page = Math.min(page, Math.max(0, Math.ceil(rows.length/pageSize)-1));
    const list = $('#requests tbody');
    list.replaceChildren();
    for (const r of rows.slice(page*pageSize,(page+1)*pageSize)) {
      const row = el('tr');
      const date = el('td',datetime(r.time));
      date.title = fullDate(r.time) + ' · ' + r.id;
      const modelCell = el('td', displayModel(r.model));
      const thread = report.threads[r.thread];
      modelCell.append(el('small',thread.title,'sub'));
      modelCell.title = thread.title + ' · ' + thread.id;
      row.append(date,modelCell);
      const hit = r.input ? (r.cached/r.input*100).toFixed(1)+'%' : '—';
      for (const v of [number(r.input),number(r.cached),hit,number(r.output),number(r.total)]) row.append(el('td',v,'numeric'));
      if (r.cacheDrop) {
        row.className = 'drop';
        row.children[4].classList.add('ratio');
        row.children[4].append(el('small', tr('requests.cacheDrop', '缓存骤降'), 'sub'));
      }
      list.append(row);
    }
    $('#requests .empty').hidden = rows.length > 0;
    $('#requests .empty').textContent = report.requests.length
      ? tr('requests.emptyFiltered', '没有符合筛选条件的请求。')
      : tr('requests.emptyAll', '近 31 天尚无带响应 ID 的请求记录。');
    $('#prev').disabled = !page;
    $('#next').disabled = (page+1)*pageSize >= rows.length;
    $('.pager output').textContent = rows.length
      ? tr('requests.pagerRange', '近 31 天 · ' + (page*pageSize+1) + '–' + Math.min((page+1)*pageSize,rows.length) + ' / ' + number(rows.length) + ' 条', {
        start: page * pageSize + 1,
        end: Math.min((page + 1) * pageSize, rows.length),
        total: number(rows.length)
      })
      : tr('requests.pagerEmpty', '近 31 天 · ' + number(rows.length) + ' 条', { total: number(rows.length) });
  }
  function appendQuotaWindows(windows, sample) {
    for (const w of [sample.primary,sample.secondary].filter(Boolean)) {
      const box = el('div',null,'quota');
      const title = w.minutes === 300 ? tr('quota.window5h', '5 小时额度')
        : w.minutes === 10080 ? tr('quota.windowWeekly', '每周额度')
        : w.minutes ? tr('quota.windowMinutes', w.minutes + ' 分钟额度', { minutes: w.minutes })
        : tr('quota.windowGeneric', '额度窗口');
      const remaining = Math.max(0,Math.min(100,100-w.used));
      const expired = w.resetsAt && w.resetsAt * 1000 <= Date.now();
      const percent = Number(remaining.toFixed(1));
      const label = el('div',null,'row');
      label.append(
        el('b',title),
        el('strong', expired
          ? tr('quota.remainingAtSample', '采样时剩余 ' + percent + '%', { percent })
          : tr('quota.remaining', '剩余 ' + percent + '%', { percent }),
        expired ? 'expired' : '')
      );
      const bar = el('progress');
      bar.max = 100;
      bar.value = remaining;
      bar.setAttribute('aria-label', tr('quota.remainingAria', title + '剩余比例', { title }));
      const resetText = w.resetsAt
        ? (expired
          ? tr('quota.expiredAt', '已过重置时间 · ' + fullDate(w.resetsAt*1000), { time: fullDate(w.resetsAt*1000) })
          : tr('quota.resetsAt', '重置于 ' + fullDate(w.resetsAt*1000), { time: fullDate(w.resetsAt*1000) }))
        : tr('quota.noResetTime', '未提供重置时间');
      box.append(label,bar,el('time',resetText));
      windows.append(box);
    }
  }
  let currentLimits = report.limits || [];
  function sampleTimeText(sample) {
    const time = fullDate(sample.at);
    return sample.live
      ? tr('quota.syncedAt', '同步于 ' + time, { time })
      : tr('quota.sampledAt', '采样于 ' + time, { time });
  }
  function quotaSnapshot(sample) {
    const list = $('#quota-snapshot .items');
    $('#quota-snapshot .sample-time').textContent = sample ? sampleTimeText(sample) : '';
    list.replaceChildren();
    if (sample) appendQuotaWindows(list, sample);
    else list.append(el('small', tr('quota.empty', '本机日志尚无额度采样。')));
  }
  function quotas() {
    const list = $('#quota .items');
    const limits = currentLimits;
    list.replaceChildren();
    for (const sample of limits) {
      const card = el('article',null,'quota-group');
      const head = el('header');
      head.append(el('b',sample.limitId || 'Codex'),el('small', sampleTimeText(sample)));
      const windows = el('div',null,'quota-windows');
      appendQuotaWindows(windows, sample);
      card.append(head,windows);
      list.append(card);
    }
    if (!limits.length) list.append(el('article', tr('quota.empty', '本机日志尚无额度采样。'), 'empty'));
  }
  function reset() { page = 0; requests(); }
  $('#query').oninput = reset;
  for (const sel of ['#request-model','#request-thread','#request-result']) $(sel).onchange = reset;
  $('#prev').onclick = () => { page--; requests(); };
  $('#next').onclick = () => { page++; requests(); };
  filters();
  return {
    requests, quotas, quotaSnapshot, refresh: filters,
    updateLimits(nextLimits) { currentLimits = nextLimits || []; },
    update(next) { report = next; currentLimits = next.limits || []; filters(); }
  };
}
