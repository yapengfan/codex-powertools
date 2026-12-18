import assert from 'node:assert/strict';
import test from 'node:test';
import { runOnCodexPages } from '../desktop/cdp.mjs';

function mockPages(t, urls, send) {
  t.mock.method(globalThis, 'fetch', async () => ({
    ok: true,
    json: async () => urls.map(webSocketDebuggerUrl => ({
      type: 'page', url: 'app://-/index.html', webSocketDebuggerUrl
    }))
  }));
  t.mock.method(globalThis, 'WebSocket', function (url) {
    const socket = {
      url,
      send(command) { send(this, command); },
      close() {},
      reply(result) { this.onmessage({ data: JSON.stringify({ id: 1, result }) }); }
    };
    queueMicrotask(() => socket.onopen());
    return socket;
  });
}

const page = name => 'ws://127.0.0.1:9333/devtools/page/' + name;

test('CDP isolates closed and failed windows and preserves successful probe order', async t => {
  const events = [];
  let serialized = 0;
  mockPages(t, ['gone', 'mounted', 'failed', 'empty', 'new'].map(page), socket => {
    const name = socket.url.split('/').at(-1);
    events.push(name);
    if (name === 'gone') return socket.onclose();
    if (name === 'failed') return socket.reply({ exceptionDetails: { text: 'Renderer changed' } });
    if (name === 'empty') return socket.reply({ result: { type: 'undefined' } });
    if (name === 'mounted') return setImmediate(() => {
      events.push('mounted replied');
      socket.reply({ result: { value: { upToDate: true } } });
    });
    socket.reply({ result: { value: { upToDate: false } } });
  });
  const results = await runOnCodexPages(9333, () => {}, { toJSON() { serialized++; return {}; } });
  assert.equal(serialized, 1);
  assert.deepEqual(events, ['gone', 'mounted', 'failed', 'empty', 'new', 'mounted replied']);
  assert.deepEqual(results, [{ upToDate: true }, { upToDate: false }]);
});

test('CDP reports the original error if every window fails', async t => {
  mockPages(t, [page('closed'), page('error')], socket => {
    if (socket.url === page('closed')) socket.onclose();
    else socket.onerror();
  });
  await assert.rejects(runOnCodexPages(9333, () => {}), /页面已关闭/);
});

test('CDP never sends the payload to mismatched endpoints alongside a valid window', async t => {
  const opened = [];
  mockPages(t, [
    'ws://127.0.0.1:9334/devtools/page/other',
    'wss://127.0.0.1:9333/devtools/page/wrong-scheme',
    'ws://127.0.0.1:9333/devtools/browser/other',
    page('valid')
  ], socket => {
    opened.push(socket.url);
    socket.reply({ result: { value: { visible: true } } });
  });
  assert.deepEqual(await runOnCodexPages(9333, () => {}), [{ visible: true }]);
  assert.deepEqual(opened, [page('valid')]);
});
