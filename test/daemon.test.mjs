import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { buildLaunchAgentPlist, handleRunningPlainInstance, resolveStableNodePath } from '../desktop/agent.mjs';
import { readActivePort, readActivePorts, resolveCodexEndpoint } from '../desktop/cdp.mjs';
import { decideDaemonAction, findCodexProcesses, parseEtimeSeconds, pruneTrackedPids } from '../desktop/daemon.mjs';

test('parseEtimeSeconds handles mm:ss, hh:mm:ss and dd-hh:mm:ss formats', () => {
  assert.equal(parseEtimeSeconds('00:05'), 5);
  assert.equal(parseEtimeSeconds('01:30'), 90);
  assert.equal(parseEtimeSeconds('02:03:04'), 7384);
  assert.equal(parseEtimeSeconds('1-02:03:04'), 93784);
  assert.equal(parseEtimeSeconds('invalid'), Number.POSITIVE_INFINITY);
});

test('findCodexProcesses matches main app only and ignores helpers and preview profiles', () => {
  const psOutput = [
    '  101 00:03 /Applications/ChatGPT.app/Contents/MacOS/ChatGPT',
    '  102 00:03 /Applications/ChatGPT.app/Contents/Frameworks/ChatGPT Helper (Renderer).app/Contents/MacOS/ChatGPT Helper (Renderer)',
    '  103 00:02 /Applications/ChatGPT.app/Contents/MacOS/ChatGPT --user-data-dir=/tmp/preview --remote-debugging-port=9222',
    '  104 00:10 /Applications/ChatGPT.app/Contents/MacOS/ChatGPT --remote-debugging-address=127.0.0.1 --remote-debugging-port=0',
    '  105 00:12 /Applications/ChatGPT.app/Contents/MacOS/ChatGPT --remote-debugging-port=9222'
  ].join('\n');

  const procs = findCodexProcesses(psOutput);
  assert.deepEqual(
    procs.map(p => ({ pid: p.pid, hasCdp: p.hasCdp, cdpPort: p.cdpPort, elapsed: p.elapsedSeconds })),
    [
      { pid: 101, hasCdp: false, cdpPort: undefined, elapsed: 3 },
      { pid: 104, hasCdp: true, cdpPort: '0', elapsed: 10 },
      { pid: 105, hasCdp: true, cdpPort: '9222', elapsed: 12 }
    ]
  );
});

test('decideDaemonAction protects existing sessions and relaunches fresh plain launches with cooldown', () => {
  const state = { ignoredPids: new Set([200]), handledPids: new Set(), lastRelaunchAt: 0 };

  assert.deepEqual(decideDaemonAction([], state, { now: 1000 }), { action: 'idle' });

  // Existing session snapshotted at startup must never be killed.
  assert.deepEqual(
    decideDaemonAction([{ pid: 200, hasCdp: false, elapsedSeconds: 2 }], state, { now: 1000 }),
    { action: 'wait_restart', pid: 200, reason: 'existing' }
  );

  // Stale session running longer than threshold must not be killed.
  assert.deepEqual(
    decideDaemonAction([{ pid: 201, hasCdp: false, elapsedSeconds: 45 }], state, { now: 1000 }),
    { action: 'wait_restart', pid: 201, reason: 'stale' }
  );

  // Fresh launch triggers seamless relaunch.
  assert.deepEqual(
    decideDaemonAction([{ pid: 202, hasCdp: false, elapsedSeconds: 2 }], state, { now: 50000 }),
    { action: 'relaunch', pid: 202 }
  );

  // Cooldown prevents rapid relaunch loops.
  state.lastRelaunchAt = 50000;
  assert.deepEqual(
    decideDaemonAction([{ pid: 203, hasCdp: false, elapsedSeconds: 1 }], state, { now: 52000 }),
    { action: 'wait_restart', pid: 203, reason: 'cooldown' }
  );

  // Random port 0 resolves via DevToolsActivePort (undefined), explicit port passes through.
  assert.deepEqual(
    decideDaemonAction([{ pid: 204, hasCdp: true, cdpPort: '0', elapsedSeconds: 4 }], state, { now: 55000 }),
    { action: 'attach', pid: 204, port: undefined }
  );
  assert.deepEqual(
    decideDaemonAction([{ pid: 205, hasCdp: true, cdpPort: '9222', elapsedSeconds: 4 }], state, { now: 55000 }),
    { action: 'attach', pid: 205, port: '9222' }
  );
});

test('buildLaunchAgentPlist emits valid escaped LaunchAgent XML', () => {
  const plist = buildLaunchAgentPlist({
    label: 'com.codex-powertools.agent',
    nodePath: '/opt/homebrew/bin/node',
    daemonPath: '/Users/a&b/codex-powertools/desktop/daemon.mjs',
    daemonArgs: ['--port', '0'],
    logPath: "/Users/a&b/Library/Logs/codex-powertools/agent's.log"
  });
  assert.match(plist, /<string>com\.codex-powertools\.agent<\/string>/);
  assert.match(plist, /<string>\/Users\/a&amp;b\/codex-powertools\/desktop\/daemon\.mjs<\/string>/);
  assert.match(plist, /<string>--port<\/string>\n    <string>0<\/string>/);
  assert.match(plist, /<string>\/Users\/a&amp;b\/Library\/Logs\/codex-powertools\/agent&apos;s\.log<\/string>/);
  assert.match(plist, /<key>RunAtLoad<\/key>\n  <true\/>/);
  assert.match(plist, /<key>ProcessType<\/key>\n  <string>Background<\/string>/);
});

test('readActivePort prefers Codex DevToolsActivePort and falls back to ChatGPT', async t => {
  const macOS = { platform: 'darwin' };
  const home = await mkdtemp(path.join(tmpdir(), 'codex-cdp-port-'));
  t.after(() => rm(home, { recursive: true, force: true }));

  assert.equal(await readActivePort(home, macOS), undefined);

  const chatgptDir = path.join(home, 'Library/Application Support/ChatGPT');
  await mkdir(chatgptDir, { recursive: true });
  await writeFile(path.join(chatgptDir, 'DevToolsActivePort'), '54321\n/devtools/browser/abc\n');
  assert.equal(await readActivePort(home, macOS), '54321');

  const codexDir = path.join(home, 'Library/Application Support/Codex');
  await mkdir(codexDir, { recursive: true });
  await writeFile(path.join(codexDir, 'DevToolsActivePort'), '61234\n/devtools/browser/def\n');
  assert.equal(await readActivePort(home, macOS), '61234');
  assert.deepEqual(await readActivePorts(home, macOS), ['61234', '54321']);

  // Newer ChatGPT port file takes precedence over an older stale Codex port file.
  const older = new Date('2026-11-01T00:00:00Z');
  const newer = new Date('2026-12-01T00:00:00Z');
  await utimes(path.join(codexDir, 'DevToolsActivePort'), older, older);
  await utimes(path.join(chatgptDir, 'DevToolsActivePort'), newer, newer);
  assert.deepEqual(await readActivePorts(home, macOS), ['54321', '61234']);
});

test('resolveCodexEndpoint falls back past stale ports and ignores incomplete targets', async t => {
  const home = await mkdtemp(path.join(tmpdir(), 'codex-cdp-fallback-'));
  t.after(() => rm(home, { recursive: true, force: true }));

  const codexDir = path.join(home, 'Library/Application Support/Codex');
  const chatgptDir = path.join(home, 'Library/Application Support/ChatGPT');
  await Promise.all([mkdir(codexDir, { recursive: true }), mkdir(chatgptDir, { recursive: true })]);
  await writeFile(path.join(codexDir, 'DevToolsActivePort'), '61111\n');
  await writeFile(path.join(chatgptDir, 'DevToolsActivePort'), '62222\n');
  const newer = new Date('2026-12-02T00:00:00Z');
  const older = new Date('2026-12-01T00:00:00Z');
  await utimes(path.join(codexDir, 'DevToolsActivePort'), newer, newer);
  await utimes(path.join(chatgptDir, 'DevToolsActivePort'), older, older);

  const tried = [];
  const resolved = await resolveCodexEndpoint(undefined, {
    homeDir: home,
    platform: 'darwin',
    fetchImpl: async url => {
      tried.push(url);
      if (url.includes(':61111/')) throw Error('ECONNREFUSED');
      return {
        ok: true,
        json: async () => [
          { type: 'page', url: 'app://-/missing-ws' },
          { type: 'page', webSocketDebuggerUrl: 'ws://127.0.0.1:62222/devtools/page/no-url' },
          { type: 'page', url: 'app://-/codex', webSocketDebuggerUrl: 'ws://127.0.0.1:62222/devtools/page/1' }
        ]
      };
    }
  });

  assert.deepEqual(tried, [
    'http://127.0.0.1:61111/json/list',
    'http://127.0.0.1:62222/json/list'
  ]);
  assert.equal(resolved.port, '62222');
  assert.equal(resolved.targets.length, 1);
  assert.equal(resolved.targets[0].url, 'app://-/codex');
});

test('resolveStableNodePath prefers Homebrew symlink and unwraps ephemeral multishell symlinks', async () => {
  const map = new Map([
    ['/opt/homebrew/Cellar/node/22.15.0/bin/node', '/opt/homebrew/Cellar/node/22.15.0/bin/node'],
    ['/opt/homebrew/bin/node', '/opt/homebrew/Cellar/node/22.15.0/bin/node'],
    ['/var/folders/ab/cd/T/fnm_multishells/12345/bin/node', '/Users/demo/.local/share/fnm/node-versions/v22.15.0/installation/bin/node'],
    ['/Users/demo/.nvm/versions/node/v22.15.0/bin/node', '/Users/demo/.nvm/versions/node/v22.15.0/bin/node']
  ]);
  const realpathImpl = async p => {
    if (!map.has(p)) throw Object.assign(Error('ENOENT'), { code: 'ENOENT' });
    return map.get(p);
  };

  assert.equal(
    await resolveStableNodePath('/opt/homebrew/Cellar/node/22.15.0/bin/node', {
      realpathImpl, stableCandidates: ['/opt/homebrew/bin/node', '/usr/local/bin/node']
    }),
    '/opt/homebrew/bin/node'
  );
  assert.equal(
    await resolveStableNodePath('/var/folders/ab/cd/T/fnm_multishells/12345/bin/node', { realpathImpl }),
    '/Users/demo/.local/share/fnm/node-versions/v22.15.0/installation/bin/node'
  );
  assert.equal(
    await resolveStableNodePath('/Users/demo/.nvm/versions/node/v22.15.0/bin/node', { realpathImpl }),
    '/Users/demo/.nvm/versions/node/v22.15.0/bin/node'
  );
});

test('pruneTrackedPids drops exited PIDs while keeping active ones', () => {
  const state = {
    ignoredPids: new Set([101, 202]),
    handledPids: new Set([202, 303])
  };
  pruneTrackedPids(state, [{ pid: 202 }]);
  assert.deepEqual([...state.ignoredPids], [202]);
  assert.deepEqual([...state.handledPids], [202]);
});

test('Windows prefers a visible fixed-port client and never restarts a conflicting window', () => {
  const state = { ignoredPids: new Set(), handledPids: new Set() };
  const opts = { fixedPort: '9333' };
  const hidden = { pid: 1, hasWindow: false, hasCdp: true, cdpPort: '9333' };
  const visible = { pid: 2, hasWindow: true, hasCdp: false, elapsedSeconds: 2 };
  assert.deepEqual(decideDaemonAction([hidden, visible], state, opts),
    { action: 'wait_restart', pid: 2, reason: 'conflict' });
  assert.equal(decideDaemonAction([{ ...visible, hasCdp:true, cdpPort:'9222' }], state, opts).reason, 'conflict');
  const current = { ...visible, hasCdp:true, cdpPort:'9333' };
  assert.equal(decideDaemonAction([hidden, current], state, opts).reason, 'conflict');
  assert.deepEqual(decideDaemonAction([{ ...hidden, cdpPort:'9222' }, current], state, opts),
    { action: 'attach', pid: 2, port: '9333' });
});


test('Windows waits when every matching process is hidden or has unknown window state', () => {
  const state = { ignoredPids: new Set(), handledPids: new Set(), lastRelaunchAt: 0 };
  const options = { requireVisible: true, fixedPort: '9333', now: 50000 };
  const hidden9333 = { pid: 9333, hasWindow: false, hasCdp: true, cdpPort: '9333', elapsedSeconds: 2 };
  const hiddenOther = { pid: 9444, hasWindow: false, hasCdp: false, elapsedSeconds: 2 };
  const unknown9333 = { ...hidden9333, pid: 9555, hasWindow: undefined };

  assert.deepEqual(decideDaemonAction([hidden9333, hiddenOther], state, options),
    { action: 'wait_visible' });
  assert.deepEqual(decideDaemonAction([unknown9333, hiddenOther], state, options),
    { action: 'wait_visible' });
  assert.deepEqual(decideDaemonAction([hidden9333], state, options),
    { action: 'wait_visible' });
});

test('Windows selects only a unique visible target and keeps hidden instances out of CDP selection', () => {
  const state = { ignoredPids: new Set(), handledPids: new Set(), lastRelaunchAt: 0 };
  const options = { requireVisible: true, fixedPort: '9333', now: 50000 };
  const hidden = { pid: 1, hasWindow: false, hasCdp: true, cdpPort: '9222', elapsedSeconds: 2 };
  const visible = { pid: 2, hasWindow: true, hasCdp: true, cdpPort: '9333', elapsedSeconds: 2 };
  const plainVisible = { pid: 3, hasWindow: true, hasCdp: false, elapsedSeconds: 2 };

  assert.deepEqual(decideDaemonAction([], state, options), { action: 'idle' });
  assert.deepEqual(decideDaemonAction([plainVisible], state, options),
    { action: 'relaunch', pid: 3 });
  assert.deepEqual(decideDaemonAction([hidden, visible], state, options),
    { action: 'attach', pid: 2, port: '9333' });
  for (const background of [hidden, { ...hidden, cdpPort: '9333' }, { ...hidden, hasCdp: false, cdpPort: undefined }]) {
    assert.deepEqual(decideDaemonAction([background, plainVisible], state, options),
      { action: 'wait_restart', pid: 3, reason: 'conflict' });
  }
  assert.deepEqual(decideDaemonAction([plainVisible, { ...plainVisible, pid: 4 }], state, options),
    { action: 'wait_visible', reason: 'ambiguous' });
});

test('Windows ignores repeated short-lived activations while the active client remains on 9333', () => {
  const state = { ignoredPids: new Set(), handledPids: new Set(), lastRelaunchAt: 0 };
  const options = { requireVisible: true, fixedPort: '9333' };
  const active = { pid: 10, hasWindow: true, hasCdp: true, cdpPort: '9333', elapsedSeconds: 3600 };
  const attach = { action: 'attach', pid: 10, port: '9333' };
  for (const pid of [11, 12]) {
    const activation = { pid, hasWindow: true, hasCdp: false, elapsedSeconds: 1 };
    assert.deepEqual(decideDaemonAction([activation, active], state, options), attach);
    assert.deepEqual(decideDaemonAction([active], state, options), attach);
  }
  assert.deepEqual(decideDaemonAction([], state, options), { action: 'idle' });
});

test('setup --relaunch uses Windows visibility and port conflict rules', async () => {
  const hidden = { pid:1, hasWindow:false, hasCdp:false, elapsedSeconds:600 };
  const visible = { pid:2, hasWindow:true, hasCdp:false, elapsedSeconds:600 };
  const unknown = { ...hidden, pid:3, hasWindow:undefined };
  const hiddenCdp = { ...hidden, pid:4, hasCdp:true, cdpPort:'9333' };
  const visibleCdp = { ...visible, pid:5, hasCdp:true, cdpPort:'9333' };
  for (const [processes, expected] of [
    [[hidden, unknown], []],
    [[visible], [2]],
    [[hidden, visible], []],
    [[{ ...hiddenCdp, cdpPort:'9222' }, visible], []],
    [[visible, { ...visible, pid:6 }], []],
    [[hiddenCdp, visible], []],
    [[visibleCdp, visible], []],
    [[hidden, visibleCdp], []]
  ]) {
    const restarted = [];
    await handleRunningPlainInstance({}, '9333', true, {
      platform:'win32', listProcesses:async()=>processes,
      relaunchProcess:async pid=>{ restarted.push(pid); return true; },
      log:()=>{}
    });
    assert.deepEqual(restarted, expected);
  }
});

test('setup preserves macOS selection and does not restart without explicit request', async () => {
  const restarted = [];
  const options = {
    platform:'darwin', listProcesses:async()=>[{pid:1,hasCdp:false}],
    relaunchProcess:async pid=>{ restarted.push(pid); return true; }, log:()=>{}
  };
  await handleRunningPlainInstance('/Applications/ChatGPT.app','0',false,options);
  assert.deepEqual(restarted,[]);
  await handleRunningPlainInstance('/Applications/ChatGPT.app','0',true,options);
  assert.deepEqual(restarted,[1]);
});
