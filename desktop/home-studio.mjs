// Serialized by the CDP mounter. All native-page access stays in anchor().
export function installHomeStudio({ template, i18n, summarize, glyph, openDashboard, getQuota, previous }) {
  const host = document.createElement('div');
  host.id = 'codex-powertools-home-studio';
  const root = host.attachShadow({ mode:'open' });
  root.innerHTML = template;
  const $ = selector => root.querySelector(selector);
  const t = i18n.t;
  const filters = { days:0, project:'', view:'overview', metric:'tokens', ...previous };
  const project = $('#project');
  const chart = $('.chart');
  const summary = $('#summary');
  let report, quota, data, locale;
  let count, compact, date, clock;

  function anchor(workspace) {
    if (!workspace) return;
    const pageSelector = ':is([data-app-shell-active-page],[data-app-shell-shared-local-frame])';
    const excluded = '[hidden],[inert],[aria-hidden="true"],[role="dialog"],[data-composer-placement="thread"]';
    const visible = node => !node.closest(excluded) && node.checkVisibility({ visibilityProperty:true });
    // Reject ambiguous transitions. ChatGPT's home form shares its editor
    // with threads, so also require the native feed and explicit home placement.
    const feedSelector = '[data-home-feed-composer="true"]';
    const scope = ':scope > ' + pageSelector + ' ';
    const candidates = workspace.querySelectorAll(
      scope + '[data-codex-composer-root][data-composer-placement="home"] [data-codex-composer], ' +
      scope + feedSelector + ' form[data-chatgpt-composer][data-composer-placement="home"] [data-composer-markdown][contenteditable="true"]');
    const editors = [...candidates].filter(visible);
    if (editors.length !== 1) return;
    const composer = editors[0].closest('[data-codex-composer-root],[data-chatgpt-composer]');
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
    // ChatGPT positions the composer in an explicit grid row. Keep the
    // panel within that row but outside the form and native suggestions.
    if (composer.hasAttribute('data-chatgpt-composer')) {
      if (feed && page.contains(feed) && !feed.closest('form')) return feed;
      return;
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
  const metrics = ['sessions','activeDays','responses','tokens','cacheHit','topModel'];
  for (const key of metrics) {
    const tile = document.createElement('div');
    tile.className = 'stat';
    const label = document.createElement('span');
    label.dataset.i18n = 'home.' + key;
    const value = document.createElement('strong');
    value.dataset.stat = key;
    tile.append(label, value);
    $('.stats').append(tile);
  }

  function showHistoryStatus(state) {
    const loading = Boolean(state);
    $('.panel').setAttribute('aria-busy', String(state === 'loading'));
    project.disabled = loading;
    for (const control of root.querySelectorAll('[data-view],[data-days]')) control.disabled = loading;
    if (!loading) return;
    if (!project.options.length) project.add(new Option(t('home.projects'), ''));
    for (const value of root.querySelectorAll('[data-stat]')) value.textContent = value.title = '—';
    summary.textContent = t('home.' + state);
    chart.replaceChildren();
    chart.className = 'chart pending';
    $('.legend').hidden = $('.axis').hidden = $('#metric').hidden = true;
    $('#snapshot').textContent = $('#snapshot').title = '';
  }

  function drawStats() {
    showHistoryStatus(report.historyState);
    if (report.historyState) return;
    data = summarize(report, filters);
    if (filters.project && !data.projects.includes(filters.project)) {
      filters.project = '';
      data = summarize(report, filters);
    }
    const labels = [t('home.projects'), ...data.projects.map(p => p === '未知项目' ? t('common.unknownProject') : p)];
    const values = ['', ...data.projects];
    if (project.length !== values.length || values.some((v,i) =>
      project.options[i].value !== v || project.options[i].text !== labels[i])) {
      project.replaceChildren(...values.map((v,i) => new Option(labels[i],v)));
    }
    project.value = filters.project;
    project.title = project.selectedOptions[0].text;
    for (const button of root.querySelectorAll('[data-days]')) {
      button.setAttribute('aria-pressed', String(+button.dataset.days === filters.days));
    }
    for (const key of metrics) {
      const el = $('[data-stat="' + key + '"]');
      const n = data[key];
      el.textContent = n == null ? '—' : key === 'topModel' ? n : key === 'cacheHit' ? n.toFixed(1) + '%'
        : key === 'tokens' ? compact.format(n) : count.format(n);
      el.title = key === 'tokens' ? count.format(n) : el.textContent;
    }
    const stamp = t('home.snapshot', { time:clock.format(Date.parse(report.generatedAt)) });
    $('#snapshot').textContent = (data.activeDays ? stamp : t('home.empty')) + (report.partial ? ' · ' + t('footer.partial') : '');
    drawChart();
  }

  function drawChart() {
    const trend = filters.view === 'trend';
    const metric = trend ? filters.metric : 'tokens';
    const series = trend ? data.trend : data.heatmap;
    const max = Math.max(0, ...series.map(cell => cell[metric]));
    for (const button of root.querySelectorAll('[data-view]')) {
      button.setAttribute('aria-pressed', String(button.dataset.view === filters.view));
    }
    $('.legend').hidden = trend;
    $('#metric').hidden = !trend;
    $('#metric span').textContent = t('home.' + metric);
    $('.axis').hidden = !trend;
    $('.axis span').textContent = date.format(series[0].start);
    $('.axis span:last-child').textContent = date.format(series.at(-1).end ?? series.at(-1).start);
    const caption = trend ? t('home.peak', { value:compact.format(max) }) : t('home.activity');
    summary.textContent = caption;
    chart.className = 'chart ' + (trend ? 'trend' : 'heatmap');
    chart.setAttribute('aria-label', trend ? t('home.' + metric) : t('overview.heatmapTitle'));
    const focus = [...chart.children].indexOf(root.activeElement);
    const selected = focus >= 0 && focus < series.length ? focus : series.length - 1;
    const cells = series.map((cell,index) => {
      const el = document.createElement('span');
      el.className = trend ? 'bar' : 'cell';
      const level = max ? cell[metric] / max : 0;
      if (trend) {
        el.style.height = level * 100 + '%';
        el.toggleAttribute('data-empty', !level);
      } else el.dataset.level = Math.ceil(level * 4);
      const interval = date.format(cell.start) + (cell.end && cell.end !== cell.start ? ' – ' + date.format(cell.end) : '');
      const text = t('home.detail', { date:interval, tokens:count.format(cell.tokens), responses:count.format(cell.responses) });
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
  $('#dashboard').onclick = openDashboard;
  return {
    sync(workspace, next) {
      const before = anchor(workspace);
      if (!before) {
        host.remove();
        // Do not retain a stale history snapshot while the user is in a thread.
        report = data = quota = null;
        return;
      }
      if (host.nextSibling !== before) before.before(host);
      const translate = locale !== i18n.locale;
      if (translate) {
        host.lang = locale = i18n.locale;
        i18n.applyDom(root);
        count = new Intl.NumberFormat(i18n.intlLocale);
        compact = new Intl.NumberFormat(i18n.intlLocale, { notation:'compact', maximumFractionDigits:1 });
        date = new Intl.DateTimeFormat(i18n.intlLocale, { month:'short', day:'numeric' });
        clock = new Intl.DateTimeFormat(i18n.intlLocale, { hour:'2-digit', minute:'2-digit', hourCycle:'h23' });
      }
      const refresh = translate || next !== report;
      report = next;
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
