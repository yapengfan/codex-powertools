import assert from 'node:assert/strict';
import { createServer } from 'node:net';
import test from 'node:test';
import { launchAtLogin } from '../desktop/windows-login.mjs';

test('opt-in login starts only a missing client on a free fixed loopback port', async t => {
  const calls = [];
  const target = { kind:'msix' };
  const deps = { discover:async () => target, list:async () => [],
    launch:async (...args) => calls.push(args) };
  const socket = createServer();
  t.after(() => { if (socket.listening) socket.close(); });
  await new Promise(resolve => socket.listen(0, '127.0.0.1', resolve));
  const port = String(socket.address().port);
  assert.equal(await launchAtLogin({ port:'0' }, deps), 'no-fixed-port');
  assert.equal(await launchAtLogin({ port }, deps), 'port-unavailable');
  await new Promise(resolve => socket.close(resolve));
  assert.equal(await launchAtLogin({ port }, { ...deps, list:async () => [{ hasWindow:false }] }), 'already-running');
  // A concurrent Start menu activation can appear during the loopback probe.
  let checks = 0;
  assert.equal(await launchAtLogin({ port }, {
    ...deps, list:async () => ++checks === 1 ? [] : [{ pid:42, hasWindow:false }]
  }), 'already-running');
  assert.equal(checks, 2);
  assert.deepEqual(calls, []);
  assert.equal(await launchAtLogin({ port }, deps), 'launched');
  assert.deepEqual(calls, [[target, port]]);
});
