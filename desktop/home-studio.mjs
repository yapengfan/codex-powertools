// Serialized by the CDP mounter. All native-page access stays in anchor().
export function installHomeStudio({ template, i18n, summarize, glyph, openDashboard, getQuota, previous }) {
  const host = document.createElement('div');
  host.id = 'codex-powertools-home-studio';
  const root = host.attachShadow({ mode:'open' });
  root.innerHTML = template;
  const $ = selector => root.querySelector(selector);
  const t = i18n.t;
  let savedSource;
  try { savedSource = localStorage.getItem('codex-powertools.home-studio.source.v1'); } catch {}
  const filters = { days:0, project:'', view:'overview', metric:'tokens', source:savedSource ?? 'current', ...previous };
  if (!['current','total','account'].includes(filters.source)) filters.source = 'current';
  const source = $('#source');
  source.value = filters.source;
  const project = $('#project');
  const chart = $('.chart');
  const summary = $('#summary');
  let report, totalReport, quota, data, locale;
  let compact, date, utcDate, month, utcMonth, clock;
  const accountMode = () => filters.source === 'account';

  function anchor(workspace) {
    if (!workspace) return;
    const pageSelector = ':is([data-app-shell-active-page],[data-app-shell-shared-local-frame])';
    const excluded = '[hidden],[inert],[aria-hidden="true"],[role="dialog"],[data-composer-placement="thread"]';
    const visible = node => !node.closest(excluded) && node.checkVisibility({ visibilityProperty:true });
    // Both ChatGPT forms share the markdown editor with threads. Require a
    // native feed, an explicit home placement and only one visible editor.
    const feedSelector = '[data-home-feed-composer="true"]';
    const codexRoot = '[data-codex-composer-root]';
    const homeForm = 'form[data-composer-placement="home"]';
    const scope = ':scope > ' + pageSelector + ' ';
    const candidates = workspace.querySelectorAll(
      scope + codexRoot + '[data-composer-placement="home"] [data-codex-composer], ' +
      scope + feedSelector + ' ' + homeForm + ' [data-composer-markdown][contenteditable="true"]');
    const editors = [...candidates].filter(visible);
    if (editors.length !== 1) return;
    const composer = editors[0].closest(codexRoot + ',' + homeForm);
    const page = composer.closest(pageSelector);
    if (!page || composer.dataset.composerPlacement !== 'home') return;
    // Windows home feed renders its greeting as a styled div. Scope this
    // fallback to the page containing the verified home feed.
    const headings = 'h1,h2,[role="heading"]';
    const feed = composer.closest(feedSelector);
    const selector = feed && page.contains(feed) ? headings + ',div.heading-xl' : headings;
    const greeting = [...page.querySelectorAll(selector)].findLast(node =>
      node.closest(pageSelector) === page && visible(node) &&
      (node.compareDocumentPosition(composer) & Node.DOCUMENT_POSITION_FOLLOWING));
    if (!greeting) return;
    if (!composer.matches(codexRoot)) {
      if (!feed || !page.contains(feed) || feed.closest('form')) return;
      // The merged Windows composer drops data-chatgpt-composer. Only accept
      // its replacement when the feed belongs to this page's merged layout.
      if (!composer.hasAttribute('data-chatgpt-composer')) {
        const merged = feed.closest('[data-merged-composer-mode]');
        if (!merged || !page.contains(merged)) return;
      }
      // Use a separate grid row only on the known ChatGPT home layout.
      // Keep the native form and suggestions in their original DOM.
      const region = feed.closest('[class~="sm:home-composer-centered"] > [class~="sm:contents"]');
      if (region?.querySelector(':scope > [class~="sm:row-start-2"]')?.contains(feed) &&
          region.querySelector(':scope > [class~="sm:row-start-3"]')) return region;
      return feed;
    }
    // Insert beside the composer branch, never inside its form or editor.
    let branch = composer;
    while (!branch.parentElement.contains(greeting)) branch = branch.parentElement;
    if (!greeting.contains(branch)) return branch;
  }

  $('[data-view="overview"]').prepend(glyph('M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z'));
  $('[data-view="trend"]').prepend(glyph('M3 17l6-7 4 4 8-9m-6 0h6v6'));
  $('.project').prepend(glyph('M3 6a2 2 0 0 1 2-2h5l2 3h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z'));
  $('#dashboard').append(glyph('M6 18 18 6M7 6h11v11'));
  $('#metric').append(glyph('M3 8h17l-4-4m5 12H4l4 4'));
  const localMetrics = ['sessions','activeDays','responses','tokens','cacheHit','topModel'];
  const accountMetrics = ['tokens','activeDays','peakDailyTokens','longestRunningTurnSec','currentStreakDays','longestStreakDays'];
  const tiles = [];
  for (const key of localMetrics) {
    const tile = document.createElement('div');
    tile.className = 'stat';
    const label = document.createElement('span');
    label.dataset.i18n = 'home.' + key;
    const value = document.createElement('strong');
    value.dataset.stat = key;
    tile.append(label, value);
    $('.stats').append(tile);
    tiles.push({ label, value });
  }

  function showHistoryStatus(state) {
    const loading = Boolean(state);
    $('.panel').setAttribute('aria-busy', String(state === 'loading'));
    project.disabled = loading || accountMode();
    for (const control of root.querySelectorAll('[data-view],[data-days]')) control.disabled = loading;
    if (!loading) return;
    if (!project.options.length) project.add(new Option(t('home.projects'), ''));
    for (const value of root.querySelectorAll('[data-stat]')) value.textContent = value.title = '—';
    summary.textContent = t('home.' + state);
    $('.month-labels').hidden = true;
    chart.replaceChildren();
    chart.className = 'chart pending';
    $('.legend').hidden = $('.axis').hidden = $('#metric').hidden = true;
    $('#snapshot').textContent = $('#snapshot').title = '';
  }

  function drawStats() {
    const selectedReport = filters.source === 'total' ? totalReport ?? report : report;
    const account = accountMode();
    data = summarize(selectedReport, filters);
    project.closest('.project').hidden = account;
    project.disabled = account;
    if (!account && !selectedReport.historyState) {
      if (filters.project && !data.projects.includes(filters.project)) {
        filters.project = '';
        data = summarize(selectedReport, filters);
      }
      const labels = [t('home.projects'), ...data.projects.map(p => p === '未知项目' ? t('common.unknownProject') : p)];
      const values = ['', ...data.projects];
      if (project.length !== values.length || values.some((v,i) =>
        project.options[i].value !== v || project.options[i].text !== labels[i])) {
        project.replaceChildren(...values.map((v,i) => new Option(labels[i],v)));
      }
      project.value = filters.project;
      project.title = project.selectedOptions[0].text;
    }
    for (const button of root.querySelectorAll('[data-days]')) {
      button.setAttribute('aria-pressed', String(+button.dataset.days === filters.days));
    }
    const metrics = account ? accountMetrics : localMetrics;
    for (let i = 0; i < metrics.length; i++) {
      const key = metrics[i], { label, value:el } = tiles[i], n = data[key];
      const labelKey = account && key === 'activeDays' ? 'accountActiveDays'
        : account && key === 'tokens' && filters.days ? 'accountTokensReported' : key;
      label.dataset.i18n = 'home.' + labelKey;
      label.textContent = t('home.' + labelKey);
      el.dataset.stat = key;
      const tokenMetric = key === 'tokens' || key === 'peakDailyTokens';
      el.textContent = n == null ? '—' : key === 'topModel' ? n : key === 'cacheHit' ? n.toFixed(1) + '%'
        : tokenMetric ? i18n.formatCount(n, compact.format)
        : key === 'longestRunningTurnSec' ? [Math.floor(n/3600),Math.floor(n/60)%60,n%60].map(v=>String(v).padStart(2,'0')).join(':')
        : i18n.formatCount(n);
      el.title = n != null && tokenMetric ? i18n.formatCount(n) : el.textContent;
    }
    $('#dashboard span').textContent = t(account ? 'home.localDashboard' : 'home.dashboard');
    showHistoryStatus(account ? null : selectedReport.historyState);
    if (!account && selectedReport.historyState) return;
    if (account) {
      const has = data.accountObservedAt;
      const stamp = t(data.accountState === 'stale' ? 'home.accountStale' : 'home.accountSnapshot', { date:data.accountLatestDate ?? '—' });
      $('#snapshot').textContent = has ? stamp + (data.accountReconciled ? '' : ' · ' + t('home.accountIncomplete'))
        : t(data.accountState === 'loading' ? 'home.accountLoading' : 'home.accountUnavailable');
      $('#snapshot').title = has ? new Date(data.accountObservedAt).toLocaleString(i18n.intlLocale) : '';
    } else {
      const stamp = t(filters.source === 'total' ? 'home.totalSnapshot' : 'home.snapshot', { time:clock.format(Date.parse(selectedReport.generatedAt)) });
      $('#snapshot').textContent = (data.activeDays ? stamp : t('home.empty')) + (selectedReport.partial ? ' · ' + t('footer.partial') : '');
      $('#snapshot').title = selectedReport.issues ? t('home.issueCounts', selectedReport.issues) : '';
    }
    drawChart();
  }

  function drawChart() {
    const trend = filters.view === 'trend';
    const account = accountMode();
    const chartDate = account ? utcDate : date;
    const chartMonth = account ? utcMonth : month;
    const metric = trend && !account ? filters.metric : 'tokens';
    const series = trend ? data.trend : data.heatmap;
    const max = Math.max(0, ...series.map(cell => cell[metric] ?? 0));
    for (const button of root.querySelectorAll('[data-view]')) {
      button.setAttribute('aria-pressed', String(button.dataset.view === filters.view));
    }
    $('.legend').hidden = trend;
    $('#metric').hidden = !trend || account;
    $('#metric span').textContent = t('home.' + metric);
    $('.axis').hidden = !trend;
    $('.axis span').textContent = chartDate.format(series[0].start);
    $('.axis span:last-child').textContent = chartDate.format(series.at(-1).end ?? series.at(-1).start);
    const months = $('.month-labels');
    months.hidden = trend;
    if (!trend) {
      let last;
      const marks = [];
      for (let i=0; i<26; i++) {
        const name = chartMonth.format(series[i*7].start);
        if (name !== last) marks.push({ i, name });
        last = name;
      }
      const labels = marks.map(({ i, name }, index) => {
        const el = document.createElement('span');
        el.textContent = name;
        el.style.gridColumn = (i+1) + ' / span ' + Math.min(3,(marks[index+1]?.i ?? 26)-i);
        return el;
      });
      months.replaceChildren(...labels);
    }
    const caption = trend ? (account && series.every(c=>c.tokens == null) ? t('home.accountNoBuckets') : t('home.peak', { value:i18n.formatCount(max, compact.format) })) : t('home.activity');
    summary.textContent = caption;
    chart.className = 'chart ' + (trend ? 'trend' : 'heatmap');
    chart.setAttribute('aria-label', trend ? t('home.' + metric) : t('overview.heatmapTitle'));
    const focus = [...chart.children].indexOf(root.activeElement);
    const selected = focus >= 0 && focus < series.length ? focus : series.length - 1;
    const cells = series.map((cell,index) => {
      const el = document.createElement('span');
      el.className = trend ? 'bar' : 'cell';
      const level = max ? (cell[metric] ?? 0) / max : 0;
      el.toggleAttribute('data-unknown', Boolean(account && cell.unknown));
      if (trend) {
        el.style.height = level * 100 + '%';
        el.toggleAttribute('data-empty', !level);
      } else el.dataset.level = Math.ceil(level * 4);
      const interval = chartDate.format(cell.start) + (cell.end && cell.end !== cell.start ? ' – ' + chartDate.format(cell.end) : '');
      const tokens = i18n.formatCount(cell.tokens);
      const text = account
        ? t(cell.tokens == null ? 'home.accountUnknown' : cell.unknown ? 'home.accountPartialDetail' : 'home.accountDetail',
          { date:interval, tokens })
        : t('home.detail', { date:interval, tokens, responses:i18n.formatCount(cell.responses) });
      el.title = text;
      el.setAttribute('role','img');
      el.setAttribute('aria-label',text);
      el.tabIndex = index === selected ? 0 : -1;
      return el;
    });
    chart.replaceChildren(...cells);
    // One tab stop for the whole chart. Move by a day or a week in the heatmap.
    chart.onkeydown = event => {
      const step = { ArrowLeft:trend ? -1 : -7, ArrowRight:trend ? 1 : 7, ArrowUp:-1, ArrowDown:1 }[event.key];
      if (!step) return;
      event.preventDefault();
      event.stopPropagation();
      const next = cells[cells.indexOf(event.target) + step];
      if (!next) return;
      event.target.tabIndex = -1;
      next.tabIndex = 0;
      next.focus();
    };
    chart.onpointerover = chart.onfocusin = e => {
      if (e.target !== chart) summary.textContent = e.target.getAttribute('aria-label');
    };
    chart.onpointerleave = chart.onfocusout = () => { summary.textContent = caption; };
    if (focus >= 0) cells[selected].focus({ preventScroll:true });
  }

  function drawQuota() {
    const windows = !quota?.limitId || quota.limitId === 'codex' ? [quota?.primary,quota?.secondary] : [];
    for (const box of root.querySelectorAll('[data-window]')) {
      const sample = windows.find(w => w?.minutes === +box.dataset.window && Number.isFinite(w.used));
      const percent = sample ? +Math.max(0, Math.min(100, 100 - sample.used)).toFixed(1) : 0;
      const reset = +new Date(sample?.resetsAt * 1000);
      const expired = Boolean(reset && reset <= Date.now());
      box.toggleAttribute('data-expired',expired);
      box.querySelector('b').textContent = sample ? t(expired ? 'quota.remainingAtSample' : 'quota.remaining', { percent }) : '—';
      box.querySelector('i').style.width = percent + '%';
      box.querySelector('time').textContent = !sample ? t('home.noQuota') : !reset ? t('quota.noResetTime')
        : t(expired ? 'quota.expiredAt' : 'quota.resetsAt', { time:date.format(reset) + ' ' + clock.format(reset) });
    }
  }

  source.onchange = () => {
    if (!['current','total','account'].includes(source.value)) return;
    filters.source = source.value;
    try { localStorage.setItem('codex-powertools.home-studio.source.v1', filters.source); } catch {}
    if (report) drawStats();
  };
  project.onchange = () => { filters.project = project.value; drawStats(); };
  $('.filters').onclick = event => {
    const button = event.target.closest('button');
    if (!button) return;
    if (button.dataset.view) { filters.view = button.dataset.view; drawChart(); }
    else { filters.days = +button.dataset.days; drawStats(); }
  };
  $('#metric').onclick = () => {
    filters.metric = filters.metric === 'tokens' ? 'responses' : 'tokens';
    drawChart();
  };
  $('#dashboard').onclick = () => openDashboard(filters.source);
  return {
    sync(workspace, next, nextTotal = next) {
      const before = anchor(workspace);
      if (!before) {
        host.remove();
        // Do not retain a stale history snapshot while the user is in a thread.
        report = totalReport = data = quota = null;
        return;
      }
      if (host.nextSibling !== before) before.before(host);
      const translate = locale !== i18n.locale;
      if (translate) {
        host.lang = locale = i18n.locale;
        i18n.applyDom(root);
        compact = new Intl.NumberFormat(i18n.intlLocale, { notation:'compact', maximumFractionDigits:1 });
        date = new Intl.DateTimeFormat(i18n.intlLocale, { month:'short', day:'numeric' });
        utcDate = new Intl.DateTimeFormat(i18n.intlLocale, { month:'short', day:'numeric', timeZone:'UTC' });
        month = new Intl.DateTimeFormat(i18n.intlLocale, { month:'short' });
        utcMonth = new Intl.DateTimeFormat(i18n.intlLocale, { month:'short', timeZone:'UTC' });
        clock = new Intl.DateTimeFormat(i18n.intlLocale, { hour:'2-digit', minute:'2-digit', hourCycle:'h23' });
      }
      const refresh = translate || next !== report || nextTotal !== totalReport;
      report = next;
      totalReport = nextTotal;
      if (refresh) drawStats();
      const nextQuota = getQuota();
      if (refresh || quota !== nextQuota) {
        quota = nextQuota;
        drawQuota();
      }
    },
    state: () => ({ ...filters }),
    dispose() { host.remove(); }
  };
}
