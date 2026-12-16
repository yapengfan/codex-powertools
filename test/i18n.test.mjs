import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { installAppearance } from '../desktop/appearance.mjs';
import { MESSAGES, extractCodexLocale, installI18n, normalizeLocale, readCodexLocale } from '../desktop/i18n.mjs';
import { createSidebarMounter, probeSidebar } from '../desktop/mount-sidebar.mjs';

function withGlobals(overrides, fn) {
  const keys = Object.keys(overrides);
  const prev = Object.fromEntries(keys.map(k => [k, Object.getOwnPropertyDescriptor(globalThis, k)]));
  for (const [k, v] of Object.entries(overrides)) {
    Object.defineProperty(globalThis, k, { value: v, configurable: true, writable: true });
  }
  try {
    return fn();
  } finally {
    for (const [k, desc] of Object.entries(prev)) {
      if (desc === undefined) delete globalThis[k];
      else Object.defineProperty(globalThis, k, desc);
    }
  }
}

test('zh-CN and en dictionaries have identical keys, matching placeholders, and cover both dashboards', async () => {
  const zhKeys = Object.keys(MESSAGES['zh-CN']).sort();
  const enKeys = Object.keys(MESSAGES.en).sort();
  assert.deepEqual(enKeys, zhKeys);

  const placeholders = text => [...text.matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort();
  for (const key of zhKeys) {
    assert.deepEqual(
      placeholders(MESSAGES.en[key]),
      placeholders(MESSAGES['zh-CN'][key]),
      `placeholder mismatch for ${key}`
    );
  }

  const templates = await Promise.all(['overview', 'home-studio'].map(name =>
    readFile(new URL(`../desktop/${name}.html`, import.meta.url), 'utf8')));
  const html = templates.join('\n');
  const htmlKeys = [...html.matchAll(/data-i18n(?:-[a-z]+)?="([^"]+)"/g)].map(m => m[1]);
  assert.ok(htmlKeys.length > 80);
  for (const key of htmlKeys) {
    assert.ok(Object.hasOwn(MESSAGES['zh-CN'], key), `missing zh-CN key: ${key}`);
    assert.ok(Object.hasOwn(MESSAGES.en, key), `missing en key: ${key}`);
  }
  assert.match(html, /id="language-preference"/);
});

test('normalizeLocale, extractCodexLocale, and readCodexLocale parse Codex global state safely', async t => {
  assert.equal(normalizeLocale('zh-CN'), 'zh-CN');
  assert.equal(normalizeLocale('zh_Hans_SG'), 'zh-CN');
  assert.equal(normalizeLocale('zh-TW'), 'zh-CN');
  assert.equal(normalizeLocale('en-US'), 'en');
  assert.equal(normalizeLocale('ja-JP'), 'en');
  assert.equal(normalizeLocale('auto'), null);
  assert.equal(normalizeLocale('system'), null);
  assert.equal(normalizeLocale(''), null);

  assert.equal(extractCodexLocale({ localeOverride: 'zh-CN' }), 'zh-CN');
  assert.equal(extractCodexLocale({ 'electron-persisted-atom-state': { localeOverride: 'en-US' } }), 'en');
  assert.equal(extractCodexLocale({ localeOverride: 'auto', locale: 'zh-Hans' }), 'zh-CN');
  assert.equal(extractCodexLocale({}), null);

  const dir = await mkdtemp(path.join(tmpdir(), 'codex-locale-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  assert.equal(await readCodexLocale(dir), null);

  await writeFile(path.join(dir, '.codex-global-state.json'), JSON.stringify({
    'electron-persisted-atom-state': { localeOverride: 'zh-CN' }
  }));
  assert.equal(await readCodexLocale(dir), 'zh-CN');

  await writeFile(path.join(dir, '.codex-global-state.json'), '{not-json');
  assert.equal(await readCodexLocale(dir), null);
});

test('installI18n is self-contained for CDP injection, follows Codex UI/config/runtime, and supports manual override', () => {
  const serializedFactory = new Function('return (' + installI18n.toString() + ')')();
  const store = new Map();
  const windowListeners = new Map();
  let railButtons = [];
  const doc = {
    documentElement: { lang: 'en-US' },
    querySelector(sel) {
      if (sel !== '[data-app-navigation-rail]') return null;
      return railButtons.length ? { querySelectorAll: () => railButtons } : null;
    }
  };
  const win = {
    addEventListener(type, fn) { windowListeners.set(type, fn); },
    removeEventListener(type) { windowListeners.delete(type); }
  };

  withGlobals({
    document: doc,
    window: win,
    navigator: { language: 'zh-CN', languages: ['zh-CN'] },
    localStorage: {
      getItem: k => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => { store.set(k, String(v)); }
    }
  }, () => {
    const events = [];
    // Starts with hostLocale = 'en', no rail buttons yet -> resolves to 'en'.
    const i18n = serializedFactory(MESSAGES, 'en-US');
    i18n.subscribe((loc, pref) => events.push([loc, pref]));
    assert.equal(i18n.locale, 'en');
    assert.equal(i18n.intlLocale, 'en-US');
    assert.equal(i18n.t('nav.overview'), 'Overview');
    assert.equal(i18n.formatHeatmapTokens(123456789), '123,456,789');

    // Host config switches to zh-CN -> updates live.
    assert.equal(i18n.setHostLocale('zh-CN'), true);
    assert.equal(i18n.locale, 'zh-CN');
    assert.equal(i18n.t('nav.overview'), '概览');
    for (const [n, expected] of [[null,'—'],[0,'0'],[9999,'9999'],[10000,'1万'],
      [1234567,'123.46万'],[100000000,'1亿'],[123456789,'1.23亿']]) {
      assert.equal(i18n.formatHeatmapTokens(n), expected);
    }

    // Codex sidebar UI shows English labels (e.g. offline fallback) -> UI signal wins in auto mode.
    railButtons = [
      { id: 'codex-powertools-entry', getAttribute: () => 'Codex Powertools · 软件更新可用', textContent: '' },
      { id: '', getAttribute: attr => (attr === 'aria-label' ? 'Customize' : null), textContent: 'Customize' },
      { id: '', getAttribute: attr => (attr === 'aria-label' ? 'Settings' : null), textContent: 'Settings' }
    ];
    assert.equal(i18n.sync(), true);
    assert.equal(i18n.locale, 'en');

    // Codex switches sidebar to Chinese while <html lang="en-US"> remains unchanged -> follows Chinese.
    railButtons = [
      { id: '', getAttribute: attr => (attr === 'aria-label' ? 'Skills' : null), textContent: 'Skills' },
      { id: '', getAttribute: attr => (attr === 'aria-label' ? '自定义' : null), textContent: '自定义' }
    ];
    assert.equal(i18n.sync(), true);
    assert.equal(i18n.locale, 'zh-CN');

    // Manual override pins English regardless of Codex UI.
    const res = i18n.setPreference('en');
    assert.deepEqual(res, { saved: true, changed: true });
    assert.equal(i18n.preference, 'en');
    assert.equal(i18n.locale, 'en');
    assert.equal(store.get('codex-powertools.language.v1'), 'en');
    assert.equal(i18n.sync(), false);

    // Cross-window storage event switches back to auto -> follows Codex Chinese sidebar again.
    store.set('codex-powertools.language.v1', 'auto');
    windowListeners.get('storage')({ key: 'codex-powertools.language.v1' });
    assert.equal(i18n.preference, 'auto');
    assert.equal(i18n.locale, 'zh-CN');

    // Without rail or hostLocale, falls back to <html lang> then navigator.language.
    railButtons = [];
    i18n.setHostLocale(null);
    assert.equal(i18n.locale, 'en');
    doc.documentElement.lang = '';
    assert.equal(i18n.sync(), true);
    assert.equal(i18n.locale, 'zh-CN');

    // applyDom updates text, aria-label, placeholder, title.
    i18n.setPreference('en');
    const mk = (dataset) => {
      const attrs = new Map();
      return {
        dataset,
        textContent: '',
        setAttribute(k, v) { attrs.set(k, v); },
        getAttribute(k) { return attrs.get(k); }
      };
    };
    const nText = mk({ i18n: 'nav.settings' });
    const nAria = mk({ i18nAria: 'nav.aria' });
    const nPh = mk({ i18nPlaceholder: 'requests.searchPlaceholder' });
    const nTitle = mk({ i18nTitle: 'settings.update.title' });
    i18n.applyDom({
      querySelectorAll(sel) {
        if (sel === '[data-i18n]') return [nText];
        if (sel === '[data-i18n-aria]') return [nAria];
        if (sel === '[data-i18n-placeholder]') return [nPh];
        if (sel === '[data-i18n-title]') return [nTitle];
        return [];
      }
    });
    assert.equal(nText.textContent, 'Settings');
    assert.equal(nAria.getAttribute('aria-label'), 'Dashboard views');
    assert.equal(nPh.getAttribute('placeholder'), 'Search requests, threads, or models');
    assert.equal(nTitle.getAttribute('title'), 'Software update');

    // Update messages translate both structured messageKey and legacy Chinese strings.
    assert.equal(i18n.translateUpdateMessage({ messageKey: 'checking', message: '正在检查更新…' }), 'Checking for updates…');
    assert.equal(i18n.translateUpdateMessage({ message: '更新已应用' }), 'Update applied');
    assert.equal(i18n.translateUpdateMessage({ message: '更新服务返回 HTTP 502' }), 'Update service returned HTTP 502');
    assert.equal(i18n.translateUpdateMessage({ message: '需要 Node.js 22.0.0 或更高版本' }), 'Requires Node.js 22.0.0 or later');
    assert.equal(
      i18n.translateUpdateMessage({ message: '更新失败，已恢复上一版本：新版启动或挂载超时' }),
      'Update failed; restored previous version: New version startup or mount timed out'
    );

    assert.ok(events.length >= 4);
    i18n.dispose();
    assert.equal(windowListeners.size, 0);
  });
});

test('createSidebarMounter forwards codexLocale on initial mount and lightweight probes', async t => {
  const home = await mkdtemp(path.join(tmpdir(), 'codex-mounter-locale-'));
  t.after(() => rm(home, { recursive: true, force: true }));
  await writeFile(path.join(home, '.codex-global-state.json'), JSON.stringify({ localeOverride: 'en-US' }));

  const seen = [];
  let syncedLocale = null;
  const mountOnce = await createSidebarMounter({
    home,
    localHomes: async h => [h],
    buildReport: async ({ now }) => ({ generatedAt: now.toISOString() }),
    runOnPages: async (_port, fn, arg) => {
      seen.push([fn.name, arg.codexLocale, Boolean(arg.messages)]);
      if (fn === probeSidebar) {
        syncedLocale = arg.codexLocale;
        return [{ mounted: true, visible: true, upToDate: true }];
      }
      return [{ mounted: true, visible: true }];
    }
  });

  await mountOnce('9222');
  await writeFile(path.join(home, '.codex-global-state.json'), JSON.stringify({ localeOverride: 'zh-CN' }));
  await mountOnce('9222');

  assert.deepEqual(seen, [
    ['installSidebar', 'en', true],
    ['probeSidebar', 'zh-CN', false]
  ]);
  assert.equal(syncedLocale, 'zh-CN');
});

test('appearance repaint updates palette labels, color stop aria-labels, and preview buttons when locale switches', () => {
  class MiniEl {
    constructor(tag) {
      this.tagName = tag.toUpperCase();
      this.children = [];
      this.parentNode = null;
      this.dataset = {};
      this.className = '';
      this.textContent = '';
      this.hidden = false;
      this.style = { setProperty() {}, removeProperty() {} };
      this._attrs = new Map();
    }
    setAttribute(k, v) { this._attrs.set(k, String(v)); }
    getAttribute(k) { return this._attrs.get(k) ?? null; }
    hasAttribute(k) { return this._attrs.has(k); }
    removeAttribute(k) { this._attrs.delete(k); }
    append(...nodes) { for (const n of nodes) { n.parentNode = this; this.children.push(n); } }
    remove() {}
    matches(sel) {
      if (sel.startsWith('#')) return this.getAttribute('id') === sel.slice(1);
      if (sel.startsWith('.')) return this.className.split(/\s+/).includes(sel.slice(1));
      if (sel === 'input[type=checkbox]') return this.tagName === 'INPUT' && this.getAttribute('type') === 'checkbox';
      if (sel === 'input[type=range]') return this.tagName === 'INPUT' && this.getAttribute('type') === 'range';
      if (sel === '[data-palette]') return Object.hasOwn(this.dataset, 'palette');
      return this.tagName === sel.toUpperCase();
    }
    querySelectorAll(sel) {
      const out = [];
      const walk = n => { for (const c of n.children) { if (c.matches(sel)) out.push(c); walk(c); } };
      walk(this);
      return out;
    }
    querySelector(sel) { return this.querySelectorAll(sel)[0] ?? null; }
  }

  const doc = {
    documentElement: { lang: 'en', classList: { contains: () => false } },
    head: new MiniEl('head'),
    body: new MiniEl('body'),
    createElement: tag => new MiniEl(tag),
    querySelectorAll: () => [],
    querySelector: () => null
  };
  const view = new MiniEl('div');
  view.host = { isConnected: false };
  const settings = new MiniEl('div'); settings.setAttribute('id', 'settings'); settings.hidden = true;
  view.append(settings);
  for (const kind of ['composer', 'sidebar']) {
    const group = new MiniEl('div'); group.setAttribute('id', kind + '-options');
    const cb = new MiniEl('input'); cb.setAttribute('type', 'checkbox');
    const fs = new MiniEl('fieldset');
    const rng = new MiniEl('input'); rng.setAttribute('type', 'range');
    const out = new MiniEl('output');
    const tryBtn = new MiniEl('button'); tryBtn.className = 'try';
    const custom = new MiniEl('div'); custom.className = 'custom-colors';
    const pals = new MiniEl('div'); pals.className = 'palettes';
    group.append(cb, fs, rng, out, tryBtn, custom, pals);
    view.append(group);
  }
  const styleSelect = new MiniEl('select'); styleSelect.setAttribute('id', 'sidebar-style');
  const statusEl = new MiniEl('div'); statusEl.setAttribute('id', 'settings-status');
  view.append(styleSelect, statusEl);

  const store = new Map();
  withGlobals({
    document: doc,
    window: { addEventListener() {}, removeEventListener() {} },
    navigator: { language: 'en-US', languages: ['en-US'] },
    localStorage: {
      getItem: k => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => { store.set(k, String(v)); }
    },
    CSSStyleSheet: class { replaceSync() {} },
    MutationObserver: class { observe() {} disconnect() {} },
    getComputedStyle: () => ({ color: '#367ff5', colorScheme: 'dark' }),
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} })
  }, () => {
    const i18n = installI18n(MESSAGES, 'en-US');
    const app = installAppearance(view, '', {}, () => {}, () => {}, null, '', i18n);
    app.attach();

    const sidebarGroup = view.querySelector('#sidebar-options');
    const syncBtn = sidebarGroup.querySelectorAll('[data-palette]').find(b => b.dataset.palette === 'sync');
    const auroraBtn = sidebarGroup.querySelectorAll('[data-palette]').find(b => b.dataset.palette === 'aurora');
    const previewBtn = sidebarGroup.querySelector('.try');
    const firstColor = sidebarGroup.querySelector('.custom-colors').querySelectorAll('input')[0];

    assert.equal(syncBtn.textContent, 'Match composer');
    assert.equal(auroraBtn.textContent, 'Aurora');
    assert.equal(previewBtn.textContent, 'Preview in workspace');
    assert.equal(firstColor.getAttribute('aria-label'), 'Color stop 1');

    i18n.setPreference('zh-CN');
    app.repaint();
    assert.equal(syncBtn.textContent, '跟随输入框');
    assert.equal(auroraBtn.textContent, '极光');
    assert.equal(previewBtn.textContent, '在工作区预览');
    assert.equal(firstColor.getAttribute('aria-label'), '色标 1');

    app.dispose();
    i18n.dispose();
  });
});
