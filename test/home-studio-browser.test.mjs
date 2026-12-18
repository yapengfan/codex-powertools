import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
import { mockReport } from '../scripts/home-studio-fixture.mjs';
import { previewHtml } from '../scripts/home-studio-preview.mjs';

async function previewWindows(t, viewport = { width:1280, height:900 }) {
  let chromium;
  try { ({ chromium } = createRequire(import.meta.url)('playwright')); }
  catch (err) {
    if (err.code !== 'MODULE_NOT_FOUND' || process.env.POWERTOOLS_REQUIRE_BROWSER === '1') throw err;
    return t.skip('Optional browser test needs Playwright');
  }
  const executablePath = process.env.CHROME_BIN || ['/usr/bin/chromium', chromium.executablePath()].find(existsSync);
  if (!executablePath) {
    if (process.env.POWERTOOLS_REQUIRE_BROWSER === '1') throw Error('Chromium is required in CI');
    return t.skip('Install Chromium or set CHROME_BIN to run the mock browser test');
  }

  const html = await previewHtml();
  const browser = await chromium.launch({ executablePath });
  t.after(() => browser.close());
  const context = await browser.newContext({ viewport });
  context.setDefaultTimeout(5000);
  const errors = [];
  t.after(() => assert.deepEqual(errors, []));
  const url = 'http://localhost/home-studio.html';
  await context.route('**/*', route => {
    if (route.request().url() === url) return route.fulfill({ contentType:'text/html', body:html });
    errors.push('Unexpected request to ' + route.request().url());
    return route.abort();
  });
  return async () => {
    const page = await context.newPage();
    page.on('pageerror', err => errors.push(err.message));
    await page.goto(url);
    return page;
  };
}

test('Home Studio in the mock Codex shell: filters, appearance, navigation and disposal', async t => {
  const openWindow = await previewWindows(t);
  if (!openWindow) return;
  const page = await openWindow();
  const home = page.locator('#codex-powertools-home-studio');
  const composer = page.locator('[data-codex-composer-root][data-composer-placement="home"]');
  const entry = page.locator('#codex-powertools-entry');
  const report = page.locator('#codex-powertools-report');
  const settled = () => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const detached = () => home.waitFor({ state: 'detached' });
  await home.waitFor();
  assert.ok(await home.evaluate(el => el.shadowRoot?.querySelector('.panel') && !el.querySelector('.panel')));
  const apiKey = 'codex-powertools.sidebar';
  const original = await home.elementHandle();
  const loading = { historyState:'loading', generatedAt:new Date().toISOString(),
    requests:[], threads:{}, limits:[], days:[], activityEvents:[] };
  await page.evaluate(([key, value]) => window[Symbol.for(key)].update(value, value), [apiKey, loading]);
  await home.locator('[aria-busy="true"]').waitFor();
  assert.equal(await home.locator('[data-stat="tokens"]').innerText(), '—');
  await entry.click();
  await report.locator('footer').waitFor();
  assert.match(await report.locator('footer').innerText(), /后台|Loading/);
  await entry.click();
  await page.evaluate(([key, value]) => window[Symbol.for(key)].update(value, value), [apiKey, mockReport()]);
  await home.locator('[aria-busy="false"]').waitFor();
  assert.ok(await original.evaluate(el => el.isConnected));
  const box = await home.boundingBox();
  assert.ok(box.width <= 552);
  const welcome = await page.locator('#welcome').boundingBox();
  assert.ok(welcome.y + welcome.height <= box.y && box.y + box.height <= (await composer.boundingBox()).y);
  assert.equal(await home.locator('.heatmap .cell').count(), 182);
  for (const minutes of [300, 10080]) {
    const quota = home.locator('[data-window="' + minutes + '"]');
    assert.match(await quota.locator('b').innerText(), /\d+%/);
    assert.match(await quota.locator('time').innerText(), /\d/);
  }
  const overview = home.locator('button[data-view="overview"]');
  assert.match(await overview.innerText(), /概览/);
  const largeCell = home.locator('.heatmap .cell[title*="万"], .heatmap .cell[title*="亿"]').first();
  const tokens = home.locator('[data-stat="tokens"]');
  assert.match(await tokens.innerText(), /[万亿]/);
  assert.equal(await tokens.getAttribute('title'), await tokens.innerText());
  await largeCell.hover();
  assert.equal(await home.locator('#summary').innerText(), await largeCell.getAttribute('title'));
  const color = () => home.locator('.panel').evaluate(el => getComputedStyle(el).backgroundColor);
  const dark = await color();
  await page.click('#theme');
  await page.click('#language');
  await settled();
  assert.notEqual(await color(), dark);
  assert.match(await overview.innerText(), /Overview/);

  const stat = name => home.locator('[data-stat="' + name + '"]').innerText();
  await home.locator('button[data-days="0"]').click();
  const sessions = await stat('sessions');
  await home.locator('#project').selectOption('Atlas');
  assert.notEqual(await stat('sessions'), sessions);
  assert.match(await stat('topModel'), /GPT-5\.3-Codex/);
  const responses = await stat('responses');
  await home.locator('button[data-days="7"]').click();
  assert.notEqual(await stat('responses'), responses);
  assert.match(await stat('tokens'), /\d/);
  assert.equal(await home.locator('.heatmap .cell').count(), 182);
  await home.locator('button[data-view="trend"]').click();
  assert.equal(await home.locator('.trend .bar').count(), 7);
  await home.locator('button[data-days="30"]').click();
  assert.equal(await home.locator('.trend .bar').count(), 30);
  await home.locator('#metric').click();
  assert.match(await home.locator('#metric').innerText(), /Responses/);
  // The same sidebar receives a fresh report every 30s. Keep the dashboard
  // selection and distinguish the active profile from the all-homes report.
  const refreshed = mockReport(new Date(Date.now() + 60000));
  const atlas = refreshed.days.at(-1).projects.find(([name]) => name === 'Atlas');
  atlas[1].responses += 10000;
  refreshed.quota.primary = null;
  refreshed.quota.secondary = { minutes:300, used:88, resetsAt:1700000000 };
  await page.evaluate(([all, current]) => {
    window[Symbol.for('codex-powertools.sidebar')].update(all, current);
  }, [mockReport(), refreshed]);
  await settled();
  assert.equal(await home.locator('#project').inputValue(), 'Atlas');
  assert.equal(await home.locator('.trend .bar').count(), 30);
  assert.match(await stat('responses'), /^10,/);
  assert.match(await home.locator('[data-window="300"] b').innerText(), /12% left at sample/);
  assert.match(await home.locator('[data-window="10080"] time').innerText(), /No snapshot/);
  await home.locator('#source').selectOption('total');
  assert.doesNotMatch(await stat('responses'), /^10,/);
  // Simulate an account response without ever calling the real service.
  const observed = new Date(Date.now() + 120000).toISOString();
  const yesterday = new Date(Date.parse(observed)-86400000).toISOString().slice(0,10);
  const accountReport = mockReport(new Date(observed));
  accountReport.accountUsage = {state:'live',value:{
    observedAt:observed, latestDate:yesterday, dailySumMatchesLifetime:true,
    summary:{lifetimeTokens:300,peakDailyTokens:300,longestRunningTurnSec:100,currentStreakDays:1,longestStreakDays:2},
    daily:[{date:yesterday,tokens:300}]
  }};
  await page.evaluate(current => {
    const old = window[Symbol.for('codex-powertools.sidebar')];
    old.update(current,current);
  }, accountReport);
  await settled();
  await home.locator('#source').selectOption('account');
  await home.locator('button[data-days="0"]').click();
  assert.equal(await stat('tokens'),'300');
  assert.equal(await stat('longestRunningTurnSec'),'00:01:40');
  assert.equal(await home.locator('#project').isVisible(),false);
  assert.equal(await home.locator('#metric').isVisible(),false);
  await overview.click();
  assert.equal(await home.locator('.cell[data-unknown]').count(),181);
  assert.match(await home.locator('.cell').last().getAttribute('aria-label'),/Not reported/);
  assert.ok(await home.locator('.month-labels span').count() >= 5);
  assert.match(await home.locator('#snapshot').innerText(),/Account · UTC/);
  await home.locator('#dashboard').click();
  await report.locator('#account-report').waitFor({ state:'visible' });
  await detached();
  assert.match(await report.locator('#account-stats').innerText(),/300/);
  assert.equal(await report.locator('#account-calendar .account-cell').count(),2);
  assert.equal(await report.locator('#account-daily tr').count(),1);
  assert.equal(await report.locator('[data-tab="requests"]').isVisible(),false);
  await report.locator('[data-account-days="7"]').click();
  assert.equal(await report.locator('#account-calendar .account-cell').count(),7);
  await report.locator('[data-usage="total"]').click();
  await report.locator('#usage-report').waitFor({ state:'visible' });
  await entry.click();
  await home.waitFor();
  await home.locator('#source').selectOption('current');
  assert.equal(await home.locator('#project').inputValue(),'Atlas');
  await home.locator('button[data-days="30"]').click();
  await overview.click();
  await home.locator('.cell').last().focus();
  await page.keyboard.press('ArrowLeft');
  assert.ok(await home.locator('.cell').nth(174).evaluate(el => el.matches(':focus')));
  await page.setViewportSize({ width:390, height:760 });
  assert.ok(await home.locator('.panel').evaluate(el => el.scrollWidth === el.clientWidth));
  await page.setViewportSize({ width:1280, height:900 });

  await home.locator('#dashboard').click();
  await report.locator('#overview').waitFor();
  await detached();
  const settings = report.locator('[data-tab="settings"]');
  const toggle = report.locator('#home-studio-enabled');
  await settings.click();
  await toggle.uncheck();
  await entry.click();
  await settled();
  assert.equal(await home.count(), 0);
  await entry.click();
  await settings.click();
  await toggle.check();
  await entry.click();
  await home.waitFor();

  for (const destination of ['thread', 'chatgpt']) {
    await page.selectOption('#page', destination);
    await settled();
    assert.equal(await home.count(), 0, destination);
    await page.selectOption('#page', 'home');
    await home.waitFor();
  }
  await page.locator('#welcome').evaluate(el => { el.hidden = true; });
  await detached();
  await page.locator('#welcome').evaluate(el => { el.hidden = false; });
  await home.waitFor();
  await composer.evaluate(el => el.after(el.cloneNode(true)));
  await detached();
  await composer.last().evaluate(el => el.remove());
  await home.waitFor();
  await composer.evaluate(el => { el.inert = true; });
  await detached();
  await composer.evaluate(el => { el.inert = false; el.replaceWith(el.cloneNode(true)); });
  await home.waitFor();
  // Real Windows homes use a div greeting and a feed around the editor.
  await page.locator('#welcome').evaluate(el => {
    const title = document.createElement('div');
    title.id = 'welcome';
    title.className = 'heading-xl';
    title.textContent = el.textContent;
    el.replaceWith(title);
  });
  await detached();
  await composer.evaluate(el => {
    const feed = document.createElement('div');
    feed.dataset.homeFeedComposer = 'true';
    el.before(feed);
    feed.append(el);
  });
  await home.waitFor();
  await composer.evaluate(el => {
    const form = document.createElement('form');
    form.dataset.chatgptComposer = '';
    form.dataset.composerPlacement = 'home';
    form.innerHTML = '<div contenteditable="true" data-composer-markdown>draft</div>';
    el.hidden = true;
    el.after(form);
  });
  const form = page.locator('form[data-chatgpt-composer]');
  await page.waitForFunction(() => !!document.querySelector('#codex-powertools-home-studio + [data-home-feed-composer]'));
  assert.equal(await form.innerText(), 'draft');
  // The desktop ChatGPT grid must reserve space for a growing composer.
  await form.evaluate(el => {
    const grid = document.createElement('div');
    grid.className = 'sm:home-composer-centered';
    grid.style.cssText = 'position:fixed;inset:0;display:grid;grid-template-columns:1fr';
    grid.innerHTML = '<div></div><div class="sm:contents" style="display:contents">' +
      '<div class="sm:row-start-2"></div><div class="sm:row-start-3" style="grid-row:3">Suggestions</div></div>';
    const feed = el.closest('[data-home-feed-composer]');
    feed.before(grid);
    grid.firstElementChild.append(document.querySelector('#welcome'));
    grid.lastElementChild.firstElementChild.append(feed);
  });
  await page.waitForFunction(() => document.querySelector('#codex-powertools-home-studio')?.parentElement.className === 'sm:home-composer-centered');
  for (const height of [1020, 640]) {
    await page.setViewportSize({ width:1280, height });
    await form.evaluate(el => { el.style.minHeight = '145px'; });
    await settled();
    const panel = await home.boundingBox();
    const input = await form.boundingBox();
    assert.ok(panel.y + panel.height <= input.y);
    assert.ok(Math.abs(input.y + input.height - (height - 20)) < 2);
  }
  await form.evaluate(el => { el.dataset.composerPlacement = 'thread'; });
  await detached();
  await form.evaluate(el => { el.dataset.composerPlacement = 'home'; });
  await home.waitFor();
  await form.evaluate(el => {
    const grid = el.closest('[class~="sm:home-composer-centered"]');
    grid.replaceWith(grid.querySelector('#welcome'), el.closest('[data-home-feed-composer]'));
    el.style.minHeight = '';
  });
  await page.setViewportSize({ width:1280, height:900 });
  // The thread list may be restored hundreds of pixels below More.
  await page.locator('#app-shell-sidebar').evaluate(sidebar => {
    const header = document.createElement('div');
    header.dataset.sidebarPrimaryNavigation = 'true';
    header.innerHTML = '<div data-sidebar-nav-list><button>New</button></div>';
    sidebar.prepend(header);
  });
  const pinned = page.locator('[data-sidebar-primary-navigation] #codex-powertools-entry');
  await pinned.waitFor();
  const entryState = () => page.evaluate(() => window[Symbol.for('codex-powertools.sidebar')].entryState());
  const sidebar = page.locator('#app-shell-sidebar');
  // Collapsing the responsive sidebar moves it out of the workspace.
  await sidebar.evaluate(el => {
    const workspace = el.closest('[data-app-shell-workspace]');
    const frame = workspace.parentElement;
    frame.dataset.appShellFrame = '';
    frame.dataset.appShellSidebarOpen = 'false';
    workspace.before(el);
    el.style.display = 'none';
  });
  await settled();
  assert.deepEqual(await entryState(), { mounted:true, visible:false, collapsed:true });
  await home.waitFor();
  await sidebar.evaluate(el => {
    const other = document.createElement('div');
    other.dataset.appShellWorkspace = '';
    el.after(other);
  });
  await detached();
  await sidebar.evaluate(el => {
    el.nextElementSibling.remove();
    el.parentElement.dataset.appShellSidebarOpen = 'true';
    el.parentElement.querySelector('[data-app-shell-workspace]').prepend(el);
  });
  await home.waitFor();
  assert.deepEqual(await entryState(), { mounted:true, visible:false, collapsed:false });
  await sidebar.evaluate(el => { el.style.display = ''; });
  assert.deepEqual(await entryState(), { mounted:true, visible:true, collapsed:false });
  await pinned.evaluate(el => el.remove());
  await pinned.waitFor();
  assert.equal(await entry.count(), 1);
  // React may replace the navigation subtree independently of the current page.
  const restoreNav = await entry.evaluateHandle(el => {
    const nav = el.closest('#app-shell-sidebar, [data-app-navigation-rail]');
    const replacement = nav.cloneNode(true);
    replacement.querySelector('#codex-powertools-entry').remove();
    const slot = document.createComment('navigation');
    nav.replaceWith(slot);
    return () => slot.replaceWith(replacement);
  });
  await detached();
  assert.equal((await entryState()).mounted, false);
  await restoreNav.evaluate(restore => restore());
  await home.waitFor();
  assert.equal(await entry.count(), 1);
  await page.evaluate(() => window[Symbol.for('codex-powertools.sidebar')].dispose());
  await page.click('#theme');
  await settled();
  assert.equal(await home.count(), 0);
  assert.equal(await entry.count(), 0);
});

test('Codex and merged ChatGPT homes mount independently in two windows', async t => {
  const openWindow = await previewWindows(t, { width:854, height:1019 });
  if (!openWindow) return;
  const [left, right] = await Promise.all([openWindow(), openWindow()]);
  const home = '#codex-powertools-home-studio';
  const entry = '#codex-powertools-entry';
  const checkWindow = async page => {
    await page.locator(home).waitFor();
    assert.equal(await page.locator(home).count(), 1);
    assert.equal(await page.locator(home + ' .heatmap .cell').count(), 182);
    assert.equal(await page.locator(entry).count(), 1);
    assert.ok(await page.locator(entry).isVisible());
  };
  await checkWindow(left);
  await checkWindow(right);
  // The merged Windows form has no data-chatgpt-composer attribute.
  await right.locator('.center').evaluate(el => {
    el.dataset.mergedComposerMode = 'work';
    el.innerHTML = `
      <div class="sm:home-composer-centered" style="display:grid;height:800px">
        <div class="heading-xl">Welcome</div>
        <div class="sm:contents" style="display:contents">
          <div class="sm:row-start-2">
            <div data-home-feed-composer="true">
              <form data-thread-find-composer="true" data-composer-placement="home">
                <div contenteditable="true" data-composer-markdown>draft</div>
              </form>
            </div>
          </div>
          <div class="sm:row-start-3" style="grid-row:3"><button>Suggestion</button></div>
        </div>
      </div>`;
  });
  const form = right.locator('form');
  const editor = await form.locator('[contenteditable]').elementHandle();
  const suggestion = await right.getByRole('button', { name:'Suggestion' }).elementHandle();
  await checkWindow(right);
  assert.ok(await right.locator(home).evaluate(el => el.parentElement.classList.contains('sm:home-composer-centered')));
  const panel = await right.locator(home).boundingBox();
  assert.ok(panel.y + panel.height <= (await form.boundingBox()).y);

  await left.selectOption('#page', 'thread');
  await left.locator(home).waitFor({ state:'detached' });
  assert.ok(await left.locator(entry).isVisible());
  await checkWindow(right);
  await left.selectOption('#page', 'home');
  await checkWindow(left);

  // A markdown form alone, including in a feed, must not be treated as a home.
  for (const [node, property, invalid, valid] of [
    [form, 'composerPlacement', 'thread', 'home'],
    [right.locator('[data-home-feed-composer]'), 'homeFeedComposer', 'false', 'true'],
    [right.locator('.center'), 'mergedComposerMode', null, 'work']
  ]) {
    await node.evaluate((el, [key, value]) => {
      if (value === null) delete el.dataset[key];
      else el.dataset[key] = value;
    }, [property, invalid]);
    await right.locator(home).waitFor({ state:'detached' });
    assert.ok(await right.locator(entry).isVisible());
    await checkWindow(left);
    await node.evaluate((el, [key, value]) => { el.dataset[key] = value; }, [property, valid]);
    await checkWindow(right);
  }
  assert.ok(await editor.evaluate(el => el.isConnected && el.innerText === 'draft' && !!el.closest('form')));
  assert.ok(await suggestion.evaluate(el => el.isConnected && !!el.closest('[class~="sm:row-start-3"]')));
});
