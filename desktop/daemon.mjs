import { execFile } from 'node:child_process';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { parseArgs, promisify } from 'node:util';
import { createSidebarMounter } from './mount-sidebar.mjs';
import {
  createWindowsProcessQueryClient,
  describeWindowsTarget,
  discoverWindowsCodexTarget,
  launchWindowsCodexWithCdp,
  listWindowsCodexProcesses,
  normalizeWindowsPath,
  relaunchWindowsCodexProcess
} from './win32.mjs';

const execFileAsync = promisify(execFile);

export const DEFAULT_APP_PATH = '/Applications/ChatGPT.app';
export const DEFAULT_CDP_PORT = '0';

export function parseEtimeSeconds(etime) {
  const value = String(etime ?? '').trim();
  const match = value.match(/^(?:(\d+)-)?(?:(\d+):)?(\d+):(\d+)$/);
  if (!match) return Number.POSITIVE_INFINITY;
  const days = Number(match[1] ?? 0);
  const hours = Number(match[2] ?? 0);
  const minutes = Number(match[3]);
  const seconds = Number(match[4]);
  return (((days * 24) + hours) * 60 + minutes) * 60 + seconds;
}

export function findCodexProcesses(psOutput, appPath = DEFAULT_APP_PATH) {
  const macosPrefix = path.posix.join(appPath, 'Contents/MacOS/');
  const processes = [];
  for (const line of String(psOutput ?? '').split(/\r?\n/)) {
    const match = line.match(/^\s*(\d+)\s+(\S+)\s+(.+)$/);
    if (!match) continue;
    const pid = Number(match[1]);
    const etime = match[2];
    const command = match[3].trim();
    if (!command.startsWith(macosPrefix)) continue;
    if (/(?:^|\s)--user-data-dir(?:=|\s|$)/.test(command)) continue;
    const portMatch = command.match(/(?:^|\s)--remote-debugging-port(?:=|\s)(\d+)(?:\s|$)/);
    processes.push({
      pid,
      etime,
      elapsedSeconds: parseEtimeSeconds(etime),
      command,
      hasCdp: Boolean(portMatch),
      cdpPort: portMatch ? portMatch[1] : undefined
    });
  }
  return processes;
}

export function decideDaemonAction(processes, state, options = {}) {
  if (!processes.length) return { action: 'idle' };

  const visible = processes.filter(proc => proc.hasWindow === true);
  // Windows must fail closed: an unknown or hidden window is not a safe CDP
  // target. macOS callers retain the original process-selection behavior.
  const candidates = options.requireVisible
    ? visible
    : (visible.length ? visible : processes);
  if (options.requireVisible && !candidates.length) {
    return { action: 'wait_visible' };
  }

  const cdpCandidates = candidates.filter(proc => proc.hasCdp &&
    (!options.fixedPort || proc.cdpPort === options.fixedPort));
  if (options.requireVisible && cdpCandidates.length > 1) {
    return { action: 'wait_visible', reason: 'ambiguous' };
  }
  const cdpProc = cdpCandidates[0];
  if (cdpProc && options.fixedPort && processes.some(proc =>
    proc.pid !== cdpProc.pid && proc.hasCdp && proc.cdpPort === options.fixedPort)) {
    return { action: 'wait_restart', pid: cdpProc.pid, reason: 'conflict' };
  }
  if (cdpProc) {
    return {
      action: 'attach',
      pid: cdpProc.pid,
      port: cdpProc.cdpPort && cdpProc.cdpPort !== '0' ? cdpProc.cdpPort : undefined
    };
  }

  const plain = candidates[0];
  if (!plain) return { action: 'wait_visible' };
  if (plain.hasCdp || (options.fixedPort && processes.some(proc =>
    proc.pid !== plain.pid && proc.hasCdp && proc.cdpPort === options.fixedPort))) {
    return { action: 'wait_restart', pid: plain.pid, reason: 'conflict' };
  }
  if (options.requireVisible && candidates.length > 1) {
    return { action: 'wait_visible', reason: 'ambiguous' };
  }
  if (options.requireVisible && processes.length > 1) {
    return { action: 'wait_restart', pid: plain.pid, reason: 'conflict' };
  }

  const now = options.now ?? Date.now();
  const maxFreshSeconds = options.maxFreshSeconds ?? 15;
  const cooldownMs = options.cooldownMs ?? 10000;
  if (state.ignoredPids.has(plain.pid) || state.handledPids.has(plain.pid)) {
    return { action: 'wait_restart', pid: plain.pid, reason: 'existing' };
  }
  if (plain.elapsedSeconds > maxFreshSeconds) {
    return { action: 'wait_restart', pid: plain.pid, reason: 'stale' };
  }
  if (state.lastRelaunchAt && now - state.lastRelaunchAt < cooldownMs) {
    return { action: 'wait_restart', pid: plain.pid, reason: 'cooldown' };
  }
  return { action: 'relaunch', pid: plain.pid };
}
export async function listCodexProcesses(appPath = process.platform === 'darwin' ? DEFAULT_APP_PATH : undefined, options = {}) {
  if (process.platform === 'win32') {
    const target = (appPath && typeof appPath === 'object' && appPath.kind)
      ? appPath
      : (appPath ? await discoverWindowsCodexTarget(appPath) : null);
    return listWindowsCodexProcesses(target, options);
  }
  const { stdout } = await execFileAsync('/bin/ps', ['-axo', 'pid=,etime=,command='], { maxBuffer: 4 * 1024 * 1024 });
  return findCodexProcesses(stdout, appPath ?? DEFAULT_APP_PATH);
}

function isProcessAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err.code === 'EPERM';
  }
}

export async function launchCodexWithCdp(appPath = process.platform === 'darwin' ? DEFAULT_APP_PATH : undefined, port = DEFAULT_CDP_PORT) {
  if (process.platform === 'win32') {
    await launchWindowsCodexWithCdp(appPath, port);
    return;
  }
  await execFileAsync('/usr/bin/open', [
    '-a', appPath ?? DEFAULT_APP_PATH,
    '--args',
    '--remote-debugging-address=127.0.0.1',
    '--remote-debugging-port=' + String(port)
  ]);
}

export function pruneTrackedPids(state, processes) {
  const active = new Set(processes.map(proc => proc.pid));
  for (const pid of state.ignoredPids) if (!active.has(pid)) state.ignoredPids.delete(pid);
  for (const pid of state.handledPids) if (!active.has(pid)) state.handledPids.delete(pid);
}

export async function relaunchCodexProcess(pid, appPath = process.platform === 'darwin' ? DEFAULT_APP_PATH : undefined, port = DEFAULT_CDP_PORT) {
  if (process.platform === 'win32') {
    return relaunchWindowsCodexProcess(pid, appPath, port);
  }
  try {
    process.kill(pid, 'SIGTERM');
  } catch (err) {
    if (err.code !== 'ESRCH') throw err;
  }
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    if (!isProcessAlive(pid)) break;
    await delay(150);
  }
  if (isProcessAlive(pid)) return false;
  await delay(200);
  await launchCodexWithCdp(appPath ?? DEFAULT_APP_PATH, port);
  return true;
}

function log(message) {
  console.log(`[${new Date().toISOString()}] ${message}`);
}

export async function runDaemon(options = {}) {
  const isMac = process.platform === 'darwin';
  const isWin = process.platform === 'win32';
  if (!isMac && !isWin) {
    throw Error('无感后台守护模式目前支持 macOS 与 Windows。');
  }
  const cdpPort = options.port ?? DEFAULT_CDP_PORT;
  if (!/^\d+$/.test(String(cdpPort)) || Number(cdpPort) < 0 || Number(cdpPort) > 65535) {
    throw Error('--port 必须是 0 到 65535 之间的整数（0 表示自动分配随机空闲端口）。');
  }

  const macAppPath = isMac ? (options.app ? path.resolve(options.app) : DEFAULT_APP_PATH) : undefined;
  let winTarget = isWin ? await discoverWindowsCodexTarget(options.app) : null;
  const winQueryClient = isWin ? createWindowsProcessQueryClient() : null;

  const listProcesses = () => isWin
    ? listWindowsCodexProcesses(winTarget, { queryClient: winQueryClient })
    : listCodexProcesses(macAppPath);

  const mountOnce = await createSidebarMounter({ home: options.home, app: macAppPath ?? options.app, watch: true, cache: true, updates: options.updates });
  mountOnce.warmup();
  const state = {
    ignoredPids: new Set(),
    handledPids: new Set(),
    lastRelaunchAt: 0
  };

  // Snapshot already-running plain Codex instances at startup so we never interrupt active chats.
  for (const proc of await listProcesses()) {
    if (!proc.hasCdp) state.ignoredPids.add(proc.pid);
  }

  let running = true;
  const stop = () => { running = false; };
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);

  let status = '';
  const setStatus = next => {
    if (next !== status) {
      log(next);
      status = next;
    }
  };

  const targetLabel = isWin ? describeWindowsTarget(winTarget) : macAppPath;
  setStatus(`Codex Powertools 守护已启动（目标应用：${targetLabel}，端口模式：${cdpPort === '0' ? '自动随机' : cdpPort}）`);

  try {
    while (running) {
      let interval = isWin ? 1500 : 1000;
      try {
        const processes = await listProcesses();
        pruneTrackedPids(state, processes);
        const decision = decideDaemonAction(processes, state, {
          now: Date.now(),
          fixedPort: isWin && cdpPort !== '0' ? cdpPort : undefined,
          requireVisible: isWin
        });

        options.updates?.tick(decision);
        options.health?.(decision.action === 'attach' ? 'attaching' : 'waiting');
        if (decision.action === 'idle') {
          setStatus('等待 Codex 启动');
        } else if (decision.action === 'wait_visible') {
          setStatus('检测到 Codex 进程但尚无唯一可见窗口，等待目标窗口出现');
          interval = 1500;
        } else if (decision.action === 'wait_restart') {
          if (decision.reason === 'conflict') {
            setStatus(`检测到多个客户端或端口不匹配（PID ${decision.pid}），等待目标窗口启用调试端口`);
          } else {
            state.ignoredPids.add(decision.pid);
            setStatus(`检测到已打开的 Codex（PID ${decision.pid}）未启用调试端口，退出并重新打开 Codex 后将自动接管`);
          }
          interval = 3000;
        } else if (decision.action === 'relaunch') {
          state.handledPids.add(decision.pid);
          state.lastRelaunchAt = Date.now();
          setStatus(`检测到新启动的 Codex（PID ${decision.pid}），正在无感启用调试端口`);
          let ok;
          if (isWin) {
            const matched = processes.find(proc => proc.pid === decision.pid);
            if (!winTarget || (matched?.executablePath && winTarget.executablePath
              && normalizeWindowsPath(matched.executablePath) !== normalizeWindowsPath(winTarget.executablePath))) {
              const refreshed = await discoverWindowsCodexTarget(options.app);
              if (refreshed) winTarget = refreshed;
            }
            const relaunchTarget = winTarget ?? (matched?.executablePath
              ? { kind: 'exe', executablePath: matched.executablePath, exeName: path.basename(matched.executablePath) }
              : options.app);
            ok = await relaunchWindowsCodexProcess(decision.pid, relaunchTarget, cdpPort, {
              expectedProcess: matched, listImpl: listProcesses
            });
          } else {
            ok = await relaunchCodexProcess(decision.pid, macAppPath, cdpPort);
          }
          if (!ok) {
            // The activation PID may disappear before taskkill runs. Do not
            // blacklist its fresh successor for the entire cooldown.
            if (isWin && !isProcessAlive(decision.pid)) state.lastRelaunchAt = 0;
            state.ignoredPids.add(decision.pid);
            setStatus(`Codex（PID ${decision.pid}）已退出、状态变化或端口不可用，已取消本次接管`);
          }
          interval = 1500;
        } else if (decision.action === 'attach') {
          // A completed takeover must not blacklist a fast user reopen.
          if (isWin) state.lastRelaunchAt = 0;
          try {
            const results = await mountOnce(decision.port);
            // A user-collapsed sidebar has zero width. A connected entry in
            // that sidebar must not cause a healthy update to roll back.
            const attached = results.length > 0 && results.every(r => r.visible || (r.mounted && r.collapsed));
            const visible = results.some(r => r.visible);
            if (attached) options.health?.('attached');
            if (visible || attached) {
              setStatus(visible ? 'Codex Powertools 入口已显示' : 'Codex Powertools 入口已挂载，侧栏已折叠');
              interval = 5000;
            } else {
              setStatus('等待 Codex 侧栏出现');
              interval = 1500;
            }
          } catch (err) {
            setStatus(`等待 Codex 调试端点就绪（${err.message}）`);
            interval = 1500;
          }
        }
      } catch (err) {
        setStatus(`守护轮询异常：${err.message}`);
        interval = 3000;
      }
      if (running) await delay(interval);
    }
  } finally {
    await mountOnce.close();
    winQueryClient?.close();
    process.removeListener('SIGINT', stop);
    process.removeListener('SIGTERM', stop);
  }
}

async function main() {
  const { values } = parseArgs({
    options: {
      app: { type: 'string' },
      port: { type: 'string' },
      home: { type: 'string' }
    }
  });
  await runDaemon(values);
}

function isEntryPoint() {
  if (!process.argv[1]) return false;
  const left = path.resolve(process.argv[1]);
  const right = fileURLToPath(import.meta.url);
  return process.platform === 'win32' ? left.toLowerCase() === right.toLowerCase() : left === right;
}

if (isEntryPoint()) {
  main().catch(err => {
    console.error(err.message);
    process.exitCode = 1;
  });
}
