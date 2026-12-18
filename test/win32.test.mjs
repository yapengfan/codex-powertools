import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdir, mkdtemp, readFile, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { createServer } from 'node:net';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { prepareInstall, resolveStableNodePath } from '../desktop/agent.mjs';
import { readActivePort, readActivePorts, resolveCodexEndpoint } from '../desktop/cdp.mjs';
import {
  buildWindowsAutostartCommand,
  buildWindowsStartScript,
  encodeUtf8WithBom,
  findWindowsCodexProcesses,
  launchWindowsCodexWithCdp,
  parseMsixDiscoveryOutput,
  quoteWindowsArg,
  relaunchWindowsCodexProcess,
  stopWindowsSupervisor
} from '../desktop/win32.mjs';
import { runSupervisor } from '../desktop/win32-supervisor.mjs';

const repo = fileURLToPath(new URL('../', import.meta.url));

test('findWindowsCodexProcesses filters Electron helpers, preview profiles, and Codex CLI binaries', () => {
  const nowMs = Date.parse('2026-12-03T10:00:10.000Z');
  const raw = JSON.stringify([
    {
      pid: 1001,
      name: 'Codex.exe',
      executablePath: 'C:\\Program Files\\WindowsApps\\OpenAI.Codex_1.2.3.0_x64__2p2nqsd0c76g0\\app\\Codex.exe',
      commandLine: '"C:\\Program Files\\WindowsApps\\OpenAI.Codex_1.2.3.0_x64__2p2nqsd0c76g0\\app\\Codex.exe"',
      creationMs: nowMs - 4000
    },
    {
      pid: 1002,
      name: 'Codex.exe',
      executablePath: 'C:\\Program Files\\WindowsApps\\OpenAI.Codex_1.2.3.0_x64__2p2nqsd0c76g0\\app\\Codex.exe',
      commandLine: '"C:\\Program Files\\WindowsApps\\OpenAI.Codex_1.2.3.0_x64__2p2nqsd0c76g0\\app\\Codex.exe" --type=renderer --field-trial-handle=1',
      creationMs: nowMs - 4000
    },
    {
      pid: 1003,
      name: 'Codex.exe',
      executablePath: 'C:\\Program Files\\WindowsApps\\OpenAI.Codex_1.2.3.0_x64__2p2nqsd0c76g0\\app\\Codex.exe',
      commandLine: '"C:\\Program Files\\WindowsApps\\OpenAI.Codex_1.2.3.0_x64__2p2nqsd0c76g0\\app\\Codex.exe" --type=gpu-process',
      creationMs: nowMs - 4000
    },
    {
      pid: 1004,
      name: 'codex.exe',
      executablePath: 'C:\\Program Files\\WindowsApps\\OpenAI.Codex_1.2.3.0_x64__2p2nqsd0c76g0\\app\\resources\\codex.exe',
      commandLine: '"C:\\Program Files\\WindowsApps\\OpenAI.Codex_1.2.3.0_x64__2p2nqsd0c76g0\\app\\resources\\codex.exe" app-server',
      creationMs: nowMs - 3000
    },
    {
      pid: 1005,
      name: 'codex.exe',
      executablePath: 'C:\\Users\\Alice\\.cargo\\bin\\codex.exe',
      commandLine: 'codex.exe exec "fix tests"',
      creationMs: nowMs - 2000
    },
    {
      pid: 1006,
      name: 'Codex.exe',
      executablePath: 'C:\\Program Files\\WindowsApps\\OpenAI.Codex_1.2.3.0_x64__2p2nqsd0c76g0\\app\\Codex.exe',
      commandLine: '"C:\\Program Files\\WindowsApps\\OpenAI.Codex_1.2.3.0_x64__2p2nqsd0c76g0\\app\\Codex.exe" --user-data-dir=C:\\Temp\\preview --remote-debugging-port=9222',
      creationMs: nowMs - 2000
    },
    {
      pid: 1007,
      name: 'Codex.exe',
      executablePath: 'C:\\Program Files\\WindowsApps\\OpenAI.Codex_1.2.3.0_x64__2p2nqsd0c76g0\\app\\Codex.exe',
      commandLine: '"C:\\Program Files\\WindowsApps\\OpenAI.Codex_1.2.3.0_x64__2p2nqsd0c76g0\\app\\Codex.exe" --remote-debugging-address=127.0.0.1 --remote-debugging-port=0',
      creationMs: nowMs - 8000
    }
  ]);

  const procs = findWindowsCodexProcesses(raw, null, nowMs);
  const [plain] = JSON.parse(raw);
  for (const flag of ['"--type=renderer"', '"--user-data-dir=C:\\My Preview"']) {
    assert.deepEqual(findWindowsCodexProcesses([{ ...plain, commandLine:plain.commandLine+' '+flag }]), []);
  }
  assert.deepEqual(
    procs.map(p => ({ pid: p.pid, hasCdp: p.hasCdp, cdpPort: p.cdpPort, elapsed: p.elapsedSeconds })),
    [
      { pid: 1001, hasCdp: false, cdpPort: undefined, elapsed: 4 },
      { pid: 1007, hasCdp: true, cdpPort: '0', elapsed: 8 }
    ]
  );
});

test('findWindowsCodexProcesses matches MSIX package across version updates and handles single JSON object', () => {
  const target = {
    kind: 'msix',
    packageName: 'OpenAI.Codex',
    packageFamilyName: 'OpenAI.Codex_2p2nqsd0c76g0',
    relativeExecutable: 'app\\Codex.exe',
    executablePath: 'C:\\Program Files\\WindowsApps\\OpenAI.Codex_1.2.3.0_x64__2p2nqsd0c76g0\\app\\Codex.exe',
    exeName: 'Codex.exe'
  };
  const nowMs = Date.parse('2026-12-03T10:00:20.000Z');
  // PowerShell 5.1 can emit a single JSON object when only one process matches.
  const singleJson = JSON.stringify({
    pid: 2048,
    name: 'Codex.exe',
    executablePath: 'C:\\Program Files\\WindowsApps\\OpenAI.Codex_1.2.4.0_x64__2p2nqsd0c76g0\\app\\Codex.exe',
    commandLine: '"C:\\Program Files\\WindowsApps\\OpenAI.Codex_1.2.4.0_x64__2p2nqsd0c76g0\\app\\Codex.exe" --remote-debugging-port=9222',
    CreationDate: '20261203100015.000000+000'
  });

  const procs = findWindowsCodexProcesses(singleJson, target, nowMs);
  assert.equal(procs.length, 1);
  assert.equal(procs[0].pid, 2048);
  assert.equal(procs[0].hasCdp, true);
  assert.equal(procs[0].cdpPort, '9222');
  assert.equal(procs[0].elapsedSeconds, 5);
});

test('parseMsixDiscoveryOutput prefers OpenAI.Codex and resolves execution alias paths', () => {
  const raw = JSON.stringify([
    {
      packageName: 'OpenAI.ChatGPT-Desktop',
      packageFamilyName: 'OpenAI.ChatGPT-Desktop_2p2nqsd0c76g0',
      installLocation: 'C:\\Program Files\\WindowsApps\\OpenAI.ChatGPT-Desktop_1.0.0_x64__2p2nqsd0c76g0',
      appId: 'ChatGPT',
      relativeExecutable: 'app\\ChatGPT.exe',
      executionAlias: ''
    },
    {
      packageName: 'OpenAI.Codex',
      packageFamilyName: 'OpenAI.Codex_2p2nqsd0c76g0',
      installLocation: 'C:\\Program Files\\WindowsApps\\OpenAI.Codex_1.2.3_x64__2p2nqsd0c76g0',
      appId: 'App',
      relativeExecutable: 'app\\Codex.exe',
      executionAlias: 'CodexDesktop.exe'
    }
  ]);

  const targets = parseMsixDiscoveryOutput(raw, { localAppData: 'C:\\Users\\Alice\\AppData\\Local' });
  assert.equal(targets.length, 2);
  assert.equal(targets[0].packageName, 'OpenAI.Codex');
  assert.equal(targets[0].executablePath, 'C:\\Program Files\\WindowsApps\\OpenAI.Codex_1.2.3_x64__2p2nqsd0c76g0\\app\\Codex.exe');
  assert.equal(targets[0].exeName, 'Codex.exe');
  assert.equal(targets[0].executionAliasPath, path.join('C:\\Users\\Alice\\AppData\\Local', 'Microsoft', 'WindowsApps', 'CodexDesktop.exe'));
  assert.equal(targets[1].packageName, 'OpenAI.ChatGPT-Desktop');
  assert.equal(targets[1].executionAliasPath, undefined);
});

test('buildWindowsStartScript and buildWindowsAutostartCommand safely escape Unicode paths and quotes', () => {
  assert.equal(quoteWindowsArg('simple'), 'simple');
  assert.equal(quoteWindowsArg('C:\\Users\\高阳\\Codex Powertools\\supervisor.mjs'), '"C:\\Users\\高阳\\Codex Powertools\\supervisor.mjs"');
  assert.equal(quoteWindowsArg('a&b'), '"a&b"');

  const script = buildWindowsStartScript({
    nodePath: "C:\\Program Files\\nodejs\\node.exe",
    supervisorPath: "C:\\Users\\O'Brien\\AppData\\Local\\Codex Powertools\\supervisor.mjs",
    daemonArgs: ['--port', '0', '--home', 'C:\\Users\\高阳\\.codex']
  });
  assert.match(script, /Get-Content -Encoding UTF8 .*boot\.json/);
  assert.match(script, /Start-Process -FilePath \$nodePath -ArgumentList \$argLine -WindowStyle Hidden/);
  assert.match(script, /O''Brien/);
  assert.match(script, /--port 0 --home C:\\Users\\高阳\\\.codex/);

  const utf8Bom = encodeUtf8WithBom(script);
  assert.deepEqual([...utf8Bom.subarray(0, 3)], [0xEF, 0xBB, 0xBF]);

  const cmd = buildWindowsAutostartCommand('C:\\Users\\高阳\\AppData\\Local\\Codex Powertools\\start-agent.ps1');
  assert.equal(
    cmd,
    'powershell.exe -NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File "C:\\Users\\高阳\\AppData\\Local\\Codex Powertools\\start-agent.ps1"'
  );
});

test('readActivePorts discovers Windows AppData and MSIX virtualized DevToolsActivePort files', async t => {
  const home = await mkdtemp(path.join(tmpdir(), 'codex-win32-cdp-'));
  t.after(() => rm(home, { recursive: true, force: true }));

  const env = {
    APPDATA: path.join(home, 'AppData', 'Roaming'),
    LOCALAPPDATA: path.join(home, 'AppData', 'Local')
  };

  assert.equal(await readActivePort(home, { platform: 'win32', env }), undefined);

  const msixDir = path.join(env.LOCALAPPDATA, 'Packages', 'OpenAI.Codex_2p2nqsd0c76g0', 'LocalCache', 'Roaming', 'Codex', 'web', 'chatgpt-desktop');
  await mkdir(msixDir, { recursive: true });
  await writeFile(path.join(msixDir, 'DevToolsActivePort'), '64242\n/devtools/browser/msix\n');
  assert.equal(await readActivePort(home, { platform: 'win32', env }), '64242');

  const roamingDir = path.join(env.APPDATA, 'Codex');
  await mkdir(roamingDir, { recursive: true });
  await writeFile(path.join(roamingDir, 'DevToolsActivePort'), '52345\n/devtools/browser/roaming\n');

  const older = new Date('2026-11-01T00:00:00Z');
  const newer = new Date('2026-12-01T00:00:00Z');
  await utimes(path.join(roamingDir, 'DevToolsActivePort'), older, older);
  await utimes(path.join(msixDir, 'DevToolsActivePort'), newer, newer);

  assert.deepEqual(await readActivePorts(home, { platform: 'win32', env }), ['64242', '52345']);

  const resolved = await resolveCodexEndpoint(undefined, {
    homeDir: home,
    platform: 'win32',
    env,
    fetchImpl: async url => {
      if (url.includes(':64242/')) throw Error('ECONNREFUSED');
      return {
        ok: true,
        json: async () => [
          { type: 'page', url: 'app://-/codex', webSocketDebuggerUrl: 'ws://127.0.0.1:52345/devtools/page/1' }
        ]
      };
    }
  });
  assert.equal(resolved.port, '52345');
  assert.equal(resolved.targets.length, 1);
});

test('resolveStableNodePath unwraps Windows ephemeral fnm_multishells and Temp node paths', async () => {
  const map = new Map([
    ['C:\\Users\\Alice\\AppData\\Local\\Temp\\fnm_multishells\\1234_5678\\node.exe', 'C:\\Users\\Alice\\AppData\\Roaming\\fnm\\node-versions\\v22.15.0\\installation\\node.exe'],
    ['C:\\Program Files\\nodejs\\node.exe', 'C:\\Program Files\\nodejs\\node.exe']
  ]);
  const realpathImpl = async p => {
    if (!map.has(p)) throw Object.assign(Error('ENOENT'), { code: 'ENOENT' });
    return map.get(p);
  };

  assert.equal(
    await resolveStableNodePath('C:\\Users\\Alice\\AppData\\Local\\Temp\\fnm_multishells\\1234_5678\\node.exe', {
      realpathImpl,
      stableCandidates: []
    }),
    'C:\\Users\\Alice\\AppData\\Roaming\\fnm\\node-versions\\v22.15.0\\installation\\node.exe'
  );
  assert.equal(
    await resolveStableNodePath('C:\\Program Files\\nodejs\\node.exe', {
      realpathImpl,
      stableCandidates: []
    }),
    'C:\\Program Files\\nodejs\\node.exe'
  );
});

test('prepareInstall stages supervisor.mjs alongside launcher.mjs and runSupervisor respawns on clean exit', async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'codex-supervisor-test-'));
  t.after(() => rm(root, { recursive: true, force: true }));

  const activate = await prepareInstall(root, repo);
  await activate();

  const stagedSupervisor = await readFile(path.join(root, 'supervisor.mjs'), 'utf8');
  assert.match(stagedSupervisor, /runSupervisor/);

  // Exercise supervisor respawn loop with a lightweight fake launcher.
  const counterFile = path.join(root, 'runs.txt');
  const stopFile = path.join(root, 'stop.signal');
  const fakeLauncher = path.join(root, 'fake-launcher.mjs');
  await writeFile(fakeLauncher, [
    "import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';",
    `appendFileSync(${JSON.stringify(counterFile)}, 'run\\n');`,
    `const count = readFileSync(${JSON.stringify(counterFile)}, 'utf8').trim().split('\\n').length;`,
    "console.log('boot #' + count);",
    `if (count >= 2) writeFileSync(${JSON.stringify(stopFile)}, 'done');`,
    'process.exit(0);'
  ].join('\n'));

  await runSupervisor({
    root,
    launcherPath: fakeLauncher,
    logPath: path.join(root, 'logs', 'agent.log'),
    pidFile: path.join(root, 'supervisor.pid'),
    stopFile,
    daemonArgs: []
  });

  // Give filesystem handles a beat to flush if needed.
  await delay(20);
  const runs = (await readFile(counterFile, 'utf8')).trim().split('\n');
  assert.equal(runs.length, 2);
  const logText = await readFile(path.join(root, 'logs', 'agent.log'), 'utf8');
  assert.match(logText, /boot #1/);
  assert.match(logText, /boot #2/);
});

test('relaunchWindowsCodexProcess stops gracefully or escalates to tree force-kill before relaunching', async () => {
  const target = { kind: 'exe', executablePath: 'C:\\Codex\\Codex.exe', exeName: 'Codex.exe' };
  const processList = (pid, alive) => async () => alive() ? [{ pid }] : [];

  // 1. Graceful WM_CLOSE succeeds and process exits within grace window: no /T /F needed.
  {
    const calls = [];
    let alive = true;
    const launched = [];
    const ok = await relaunchWindowsCodexProcess(1001, target, '0', {
      listImpl: processList(1001, () => alive),
      execFileImpl: async (cmd, args) => {
        calls.push([cmd, args]);
        alive = false;
      },
      isAliveImpl: () => alive,
      delayImpl: async () => {},
      launchImpl: async (t, p) => { launched.push([t, p]); }
    });
    assert.equal(ok, true);
    assert.deepEqual(calls, [['taskkill.exe', ['/PID', '1001']]]);
    assert.equal(launched.length, 1);
  }

  // 2. Startup with no top-level window: graceful taskkill throws immediately -> escalate to /T /F.
  {
    const calls = [];
    let alive = true;
    const launched = [];
    const ok = await relaunchWindowsCodexProcess(13304, target, '0', {
      listImpl: processList(13304, () => alive),
      execFileImpl: async (cmd, args) => {
        calls.push([cmd, args]);
        if (!args.includes('/F')) throw Error('This process can only be terminated forcefully (with /F option).');
        alive = false;
      },
      isAliveImpl: () => alive,
      delayImpl: async () => {},
      launchImpl: async (t, p) => { launched.push([t, p]); }
    });
    assert.equal(ok, true);
    assert.deepEqual(calls, [
      ['taskkill.exe', ['/PID', '13304']],
      ['taskkill.exe', ['/PID', '13304', '/T', '/F']]
    ]);
    assert.equal(launched.length, 1);
  }

  // 3. Window hides to tray on WM_CLOSE (stays alive past grace window) -> escalate to /T /F.
  {
    const calls = [];
    let alive = true;
    const launched = [];
    const ok = await relaunchWindowsCodexProcess(63408, target, '0', {
      listImpl: processList(63408, () => alive),
      execFileImpl: async (cmd, args) => {
        calls.push([cmd, args]);
        if (args.includes('/F')) alive = false;
      },
      isAliveImpl: () => alive,
      delayImpl: async () => delay(5),
      graceTimeoutMs: 20,
      forceTimeoutMs: 100,
      launchImpl: async (t, p) => { launched.push([t, p]); }
    });
    assert.equal(ok, true);
    assert.deepEqual(calls, [
      ['taskkill.exe', ['/PID', '63408']],
      ['taskkill.exe', ['/PID', '63408', '/T', '/F']]
    ]);
    assert.deepEqual(launched, [[target, '0']]);
  }

  // 4. Both taskkill attempts fail -> fallback to SIGKILL; if still alive, return false without relaunch.
  {
    const killed = [];
    let launched = false;
    const ok = await relaunchWindowsCodexProcess(7777, target, '0', {
      listImpl: processList(7777, () => true),
      execFileImpl: async () => { throw Error('Access is denied'); },
      isAliveImpl: () => true,
      killImpl: (pid, sig) => { killed.push([pid, sig]); },
      delayImpl: async () => delay(5),
      graceTimeoutMs: 10,
      forceTimeoutMs: 20,
      launchImpl: async () => { launched = true; }
    });
    assert.equal(ok, false);
    assert.deepEqual(killed, [[7777, 'SIGKILL']]);
    assert.equal(launched, false);
  }

  // 5. Target PID already exited before termination -> abort without spawning a duplicate instance.
  {
    const calls = [];
    let launched = false;
    const ok = await relaunchWindowsCodexProcess(8888, target, '0', {
      execFileImpl: async (cmd, args) => { calls.push([cmd, args]); },
      isAliveImpl: () => false,
      delayImpl: async () => {},
      launchImpl: async () => { launched = true; }
    });
    assert.equal(ok, false);
    assert.deepEqual(calls, []);
    assert.equal(launched, false);
  }
});

test('automatic takeover cancels on user quit, PID reuse, port conflict or concurrent activation', async t => {
  const target = { kind:'exe', executablePath:'C:\\Codex\\Codex.exe' };
  const expectedProcess = { pid:42, hasWindow:true, hasCdp:false, creationMs:10, elapsedSeconds:2 };
  const blocked = createServer();
  t.after(() => blocked.close());
  await new Promise(resolve => blocked.listen(0, '127.0.0.1', resolve));
  for (const scenario of ['quit','lost','hidden','reused','late-reuse','lost-at-kill','occupied','concurrent','normal']) {
    const calls = [];
    let alive = true;
    const ok = await relaunchWindowsCodexProcess(42, target, scenario === 'occupied' ? String(blocked.address().port) : '0', {
      expectedProcess, isAliveImpl: () => alive, graceTimeoutMs:0,
      listImpl: async () => alive ? [{ ...expectedProcess, hasWindow:scenario !== 'hidden',
        creationMs:scenario === 'reused' || (scenario === 'late-reuse' && calls.length) ? 11 : 10 }] : scenario === 'concurrent' ? [{pid:99}] : [],
      execFileImpl: async (_, args) => {
        assert.deepEqual(args, ['/PID','42'], 'no tree kill on automatic takeover');
        calls.push('close');
        if (scenario === 'quit' || scenario === 'lost') alive = false;
        if (scenario === 'lost') throw Error('PID already gone');
      },
      killImpl: (pid, signal) => {
        assert.equal(pid, 42);
        assert.equal(signal, 'SIGKILL');
        calls.push('force');
        alive = false;
        if (scenario === 'lost-at-kill') throw Object.assign(Error('user quit'), {code:'ESRCH'});
        return true;
      },
      delayImpl: async () => {},
      launchImpl: async () => calls.push('launch')
    });
    assert.equal(ok, scenario === 'normal', scenario);
    const expected = { quit:['close'], lost:['close'], 'late-reuse':['close'], 'lost-at-kill':['close','force'],
      concurrent:['close','force'], normal:['close','force','launch'] };
    assert.deepEqual(calls, expected[scenario] ?? [], scenario);
  }
});

test('stopWindowsSupervisor never terminates an unrelated process that reused a stale PID', async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'codex-stop-stale-'));
  t.after(() => rm(root, {recursive:true,force:true}));
  await writeFile(path.join(root,'supervisor.pid'), JSON.stringify({supervisorPid:25756,childPid:25636}));
  const calls = [];
  assert.equal(await stopWindowsSupervisor(root,10,{
    findRuntimePidsImpl: async () => [],
    isAliveImpl: pid => pid === 25756,
    execFileImpl: async (...args) => calls.push(args)
  }), true);
  assert.deepEqual(calls, []);
});

test('stopWindowsSupervisor sweeps orphaned runtime PIDs and cleans lock/pid files', async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'codex-stop-supervisor-'));
  t.after(() => rm(root, { recursive: true, force: true }));

  await writeFile(path.join(root, 'supervisor.lock'), JSON.stringify({ supervisorPid: 999999 }));
  const alive = new Set([41001, 41002]);
  const killed = [];
  const ok = await stopWindowsSupervisor(root, 50, {
    findRuntimePidsImpl: async () => [41001, 41002],
    isAliveImpl: pid => alive.has(pid),
    delayImpl: async () => delay(5),
    execFileImpl: async (cmd, args) => {
      killed.push([cmd, args]);
      const pid = Number(args[1]);
      alive.delete(pid);
    }
  });
  assert.equal(ok, true);
  assert.deepEqual(killed, [
    ['taskkill.exe', ['/PID', '41001', '/T', '/F']],
    ['taskkill.exe', ['/PID', '41002', '/T', '/F']]
  ]);
  await assert.rejects(() => readFile(path.join(root, 'supervisor.lock'), 'utf8'));
});

test('runSupervisor exits immediately when another live supervisor holds supervisor.lock', async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'codex-supervisor-lock-'));
  t.after(() => rm(root, { recursive: true, force: true }));

  const marker = path.join(root, 'ran.txt');
  const fakeLauncher = path.join(root, 'fake-launcher.mjs');
  await writeFile(fakeLauncher, `import { writeFileSync } from 'node:fs'; writeFileSync(${JSON.stringify(marker)}, 'ran');`);
  // Use parent PID (guaranteed alive and distinct from process.pid) as another live supervisor.
  await writeFile(path.join(root, 'supervisor.lock'), JSON.stringify({ supervisorPid: process.ppid, startedAt: Date.now() }));

  await runSupervisor({
    root,
    launcherPath: fakeLauncher,
    logPath: path.join(root, 'logs', 'agent.log'),
    pidFile: path.join(root, 'supervisor.pid'),
    lockFile: path.join(root, 'supervisor.lock'),
    stopFile: path.join(root, 'stop.signal'),
    daemonArgs: []
  });

  await assert.rejects(() => readFile(marker, 'utf8'));
});

test('MSIX launches share the Start menu profile and never use the alternate alias', async () => {
  const target = {
    kind: 'msix',
    packageName: 'OpenAI.Codex',
    packageFamilyName: 'OpenAI.Codex_2p2nqsd0c76g0',
    appId: 'App',
    relativeExecutable: 'app\\Codex.exe',
    executablePath: 'C:\\Program Files\\WindowsApps\\OpenAI.Codex_1.0.0_x64__2p2nqsd0c76g0\\app\\Codex.exe',
    exeName: 'Codex.exe',
    executionAliasPath: 'C:\\Users\\Alice\\AppData\\Local\\Microsoft\\WindowsApps\\chatgpt-desktop.exe'
  };

  const calls = [];
  const result = await launchWindowsCodexWithCdp(target, '9333', {
    spawnImpl: () => assert.fail('MSIX should preserve its app identity'),
    runPowerShellImpl: async (script, env) => { calls.push({ script, env }); return '123'; }
  });
  assert.equal(result.method, 'app-id');
  assert.equal(calls.length, 1);
  assert.match(calls[0].script, /ActivateApplication/);
  assert.deepEqual(calls[0].env, {
    PT_AUMID:'OpenAI.Codex_2p2nqsd0c76g0!App',
    PT_ARGS:'--remote-debugging-address=127.0.0.1 --remote-debugging-port=9333'
  });
  await assert.rejects(launchWindowsCodexWithCdp(target, '9333', {
    spawnImpl: () => assert.fail('no second launch'),
    runPowerShellImpl: async () => { throw Error('activation timeout'); }
  }), /activation timeout/);
});

test('standalone Windows executables keep their shell fallback', async () => {
  const target = { kind:'exe', executablePath:'C:\\Program Files\\Codex.exe' };
  const calls = [];
  const result = await launchWindowsCodexWithCdp(target, '0', {
    spawnImpl: () => {
      const child = new EventEmitter();
      queueMicrotask(() => child.emit('error', Error('EACCES')));
      return child;
    },
    runPowerShellImpl: async (script, env) => { calls.push({ script, env }); }
  });
  assert.equal(result.method, 'exe-shell');
  assert.equal(calls[0].env.PT_EXE, target.executablePath);
});

test('findWindowsCodexProcesses recognizes quoted --remote-debugging-port arguments', () => {
  const nowMs = Date.parse('2026-12-03T10:00:10.000Z');
  const procs = findWindowsCodexProcesses([
    {
      pid: 3001,
      name: 'Codex.exe',
      executablePath: 'C:\\Program Files\\WindowsApps\\OpenAI.Codex_1.2.3.0_x64__2p2nqsd0c76g0\\app\\Codex.exe',
      commandLine: '"C:\\Program Files\\WindowsApps\\OpenAI.Codex_1.2.3.0_x64__2p2nqsd0c76g0\\app\\Codex.exe" "--remote-debugging-address=127.0.0.1" "--remote-debugging-port=0"',
      creationMs: nowMs - 2000
    }
  ], null, nowMs);
  assert.equal(procs.length, 1);
  assert.equal(procs[0].hasCdp, true);
  assert.equal(procs[0].cdpPort, '0');
});


test('stopWindowsSupervisor retains pid, lock and stop markers when a runtime process will not exit', async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'codex-stop-supervisor-stuck-'));
  t.after(() => rm(root, { recursive:true, force:true }));
  await writeFile(path.join(root, 'supervisor.pid'), JSON.stringify({ supervisorPid:41001, childPid:null }));
  await writeFile(path.join(root, 'supervisor.lock'), JSON.stringify({ supervisorPid:41001 }));
  const alive = new Set([41001]);

  const ok = await stopWindowsSupervisor(root, 20, {
    findRuntimePidsImpl:async()=>[41001],
    isAliveImpl:pid=>alive.has(pid),
    delayImpl:async()=>new Promise(resolve=>setTimeout(resolve,2)),
    execFileImpl:async()=>{}
  });

  assert.equal(ok,false);
  assert.equal(JSON.parse(await readFile(path.join(root, 'supervisor.pid'),'utf8')).supervisorPid,41001);
  assert.equal(JSON.parse(await readFile(path.join(root, 'supervisor.lock'),'utf8')).supervisorPid,41001);
  assert.ok((await readFile(path.join(root, 'stop.signal'),'utf8')).length>0);
});
