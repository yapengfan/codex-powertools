import assert from 'node:assert/strict';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { installAppearance } from '../desktop/appearance.mjs';

const key = 'codex-powertools.home-studio.v1';

// Run the same serialized factory as the renderer, without mutating Node globals.
function setup(store) {
  const elements = new Map();
  function element() {
    return {
      style: {}, dataset: {}, append() {}, remove() {}, setAttribute() {},
      querySelectorAll: () => [],
      querySelector(selector) {
        if (selector === '#power-slider-sample') return null;
        if (!elements.has(selector)) elements.set(selector, element());
        return elements.get(selector);
      }
    };
  }
  const view = Object.assign(element(), { host: { isConnected: false } });
  const window = new EventTarget();
  const install = runInNewContext('(' + installAppearance + ')', {
    window, document: { head: element(), body: element(), createElement: element, querySelectorAll: () => [] },
    CSSStyleSheet: class { replaceSync() {} },
    localStorage: {
      getItem: k => store.get(k) ?? null,
      setItem: (k, v) => store.set(k, v)
    }
  });
  const events = [];
  const app = install(view, '', null, null, null, null, '', null, {}, () => events.push(app.homeStudioEnabled));
  app.attach();
  const toggle = view.querySelector('#home-studio-enabled');
  const storage = key => window.dispatchEvent(Object.assign(new Event('storage'), { key }));
  return { app, toggle, storage, events, status: view.querySelector('#settings-status') };
}

test('Home Studio is opt-in, persists independently and follows storage events until disposed', () => {
  const appearance = ['codex-powertools.appearance.v1', '{"powerSlider":false,"customField":42}'];
  const store = new Map([appearance]);
  const first = setup(store);
  assert.equal(first.app.homeStudioEnabled, false);
  assert.equal(first.toggle.checked, false);
  assert.deepEqual([...store], [appearance]);
  first.toggle.checked = true;
  first.toggle.onchange();
  assert.deepEqual(first.events, [true]);
  assert.deepEqual([...store], [appearance, [key, 'true']]);
  first.app.dispose();
  assert.equal(first.toggle.onchange, null);

  const second = setup(store);
  assert.equal(second.app.homeStudioEnabled, true);
  second.toggle.checked = false;
  second.toggle.onchange();
  assert.equal(store.get(key), 'false');
  store.set(key, 'true');
  second.storage(key);
  assert.equal(second.toggle.checked, true);
  store.clear();
  second.storage(null);
  assert.equal(second.app.homeStudioEnabled, false);
  second.app.dispose();
  second.storage(key);
  assert.deepEqual(second.events, [false, true, false]);
});

test('Home Studio ignores invalid values and works temporarily if storage is blocked', () => {
  const { app, toggle, events, status } = setup({
    get: () => '1',
    set() { throw new Error('storage blocked'); }
  });
  assert.equal(app.homeStudioEnabled, false);
  toggle.checked = true;
  toggle.onchange();
  app.repaint();
  assert.equal(app.homeStudioEnabled, true);
  assert.match(status.textContent, /已临时应用/);
  assert.deepEqual(events, [true]);
  app.dispose();
});
