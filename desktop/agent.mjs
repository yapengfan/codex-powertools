import { randomUUID } from 'node:crypto';
import { bootStore, writeJson } from './launcher.mjs';
import { digest, pack, stage, versionParts } from './release-format.mjs';
import { execFile } from 'node:child_process';
import { access, copyFile, mkdir, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { parseArgs, promisify } from 'node:util';
import { resolveCodexEndpoint, runOnCodexPages } from './cdp.mjs';
import { DEFAULT_APP_PATH, DEFAULT_CDP_PORT, decideDaemonAction, listCodexProcesses, relaunchCodexProcess } from './daemon.mjs';
import { installSidebar } from './renderer.mjs';
import {
  WIN32_AUTOSTART_NAME,
  WIN32_RUN_REG_KEY,
  defaultWindowsLogPath,
  defaultWindowsRuntimeRoot,
  describeWindowsTarget,
  discoverWindowsCodexTarget,
  queryWindowsAutostart,
  readWindowsAutostartSnapshot,
  isWindowsDaemonReady,
  readWindowsSupervisorState,
  registerWindowsAutostart,
  removeLegacyWindowsAutostartTask,
  restoreWindowsAutostart,
  startWindowsAutostartScript,
  startWindowsSupervisor,
  stopWindowsSupervisor,
  unregisterWindowsAutostart
} from './win32.mjs';

const execFileAsync = promisify(execFile);

export const AGENT_LABEL = 'com.codex-powertools.agent';

export function defaultPlistPath(homeDir = homedir()) {
  return path.join(homeDir, 'Library/LaunchAgents', AGENT_LABEL + '.plist');
}

export function defaultRuntimeRoot(homeDir = homedir(), platform = process.platform, env = process.env) {
  if (platform === 'win32') return defaultWindowsRuntimeRoot(homeDir, env);
  return path.join(homeDir, 'Library/Application Support/Codex Powertools');
}

export function defaultLogPath(homeDir = homedir(), platform = process.platform, env = process.env) {
  if (platform === 'win32') return defaultWindowsLogPath(homeDir, env);
  return path.join(homeDir, 'Library/Logs/codex-powertools/agent.log');
}

function escapeXml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

export function buildLaunchAgentPlist({
  label = AGENT_LABEL,
  nodePath,
  daemonPath,
  daemonArgs = [],
  logPath
}) {
  const args = [nodePath, daemonPath, ...daemonArgs]
    .map(arg => `    <string>${escapeXml(arg)}</string>`)
    .join('\n');
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
    '<plist version="1.0">',
    '<dict>',
    '  <key>Label</key>',
    `  <string>${escapeXml(label)}</string>`,
    '  <key>ProgramArguments</key>',
    '  <array>',
    args,
    '  </array>',
    '  <key>RunAtLoad</key>',
    '  <true/>',
    '  <key>KeepAlive</key>',
    '  <true/>',
    '  <key>ProcessType</key>',
    '  <string>Background</string>',
    '  <key>EnvironmentVariables</key>',
    '  <dict>',
    '    <key>PATH</key>',
    '    <string>/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin</string>',
    '  </dict>',
    '  <key>StandardOutPath</key>',
    `  <string>${escapeXml(logPath)}</string>`,
    '  <key>StandardErrorPath</key>',
    `  <string>${escapeXml(logPath)}</string>`,
    '</dict>',
    '</plist>',
    ''
  ].join('\n');
}

function guiDomain() {
  if (typeof process.getuid !== 'function') throw Error('当前环境不支持 macOS LaunchAgent。');
  return `gui/${process.getuid()}`;
}

async function launchctl(...args) {
  return execFileAsync('/bin/launchctl', args);
}

async function fileExists(filePath) {
  try {
    await access(filePath);
    return true;
  } catch {
    return false;
  }
}

function isEphemeralNodePath(filePath) {
  return /(?:^|[\\/])fnm_multishells(?:[\\/]|$)/i.test(filePath)
    || /^\/(?:private\/)?(?:var\/folders|tmp)\//.test(filePath)
    || /(?:^|[\\/])AppData[\\/]Local[\\/]Temp(?:[\\/]|$)/i.test(filePath);
}

export async function resolveStableNodePath(execPath = process.execPath, {
  realpathImpl = realpath,
  stableCandidates = process.platform === 'darwin' ? ['/opt/homebrew/bin/node', '/usr/local/bin/node'] : []
} = {}) {
  const realExec = await realpathImpl(execPath).catch(() => execPath);
  for (const candidate of stableCandidates) {
    const realCandidate = await realpathImpl(candidate).catch(() => null);
    if (realCandidate && realCandidate === realExec) return candidate;
  }
  if (isEphemeralNodePath(execPath)) return realExec;
  return execPath;
}

async function isAgentLoaded(serviceTarget) {
  try {
    await launchctl('print', serviceTarget);
    return true;
  } catch {
    return false;
  }
}

async function bootoutAndWait(serviceTarget, timeoutMs = 5000) {
  await launchctl('bootout', serviceTarget).catch(() => {});
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (!(await isAgentLoaded(serviceTarget))) return true;
    await delay(150);
  }
  return !(await isAgentLoaded(serviceTarget));
}

export async function prepareInstall(root, source, { preservePrevious = false } = {}) {
  const bytes = await pack(source);
  const { version } = JSON.parse(await readFile(path.join(source, 'package.json')));
  versionParts(version);
  const active = await stage(root, bytes, { version, bytes: bytes.length, sha256: digest(bytes) });
  const launcher = path.join(root, 'launcher.mjs');
  const temporary = launcher + '.' + randomUUID();
  await copyFile(path.join(root, 'versions', active, 'desktop/launcher.mjs'), temporary);
  const supervisorSource = path.join(root, 'versions', active, 'desktop/win32-supervisor.mjs');
  const supervisor = path.join(root, 'supervisor.mjs');
  const temporarySupervisor = (await fileExists(supervisorSource)) ? supervisor + '.' + randomUUID() : null;
  if (temporarySupervisor) await copyFile(supervisorSource, temporarySupervisor);
  const publicKey = path.join(source, 'release.pub');
  return async () => {
    try {
      if (await fileExists(publicKey)) await copyFile(publicKey, path.join(root, 'release.pub'));
      await rename(temporary, launcher);
      if (temporarySupervisor) await rename(temporarySupervisor, supervisor);
      const boot = path.join(root, 'boot.json');
      const previousState = preservePrevious && await fileExists(boot) ? bootStore(root).read() : null;
      const state = {
        active,
        previous: previousState?.active ?? null,
        started: false,
        restartPid: null,
        deferred: false,
        staged: null,
        available: null,
        lastCheck: 0,
        notice: ''
      };
      if (await fileExists(boot)) bootStore(root).save(state);
      else writeJson(boot, state);
      return active;
    } finally {
      await rm(temporary, { force:true }).catch(() => {});
      if (temporarySupervisor) await rm(temporarySupervisor, { force:true }).catch(() => {});
    }
  };
}

export async function handleRunningPlainInstance(target, port, relaunch, {
  platform = process.platform,
  listProcesses = listCodexProcesses,
  relaunchProcess = relaunchCodexProcess,
  log = console.log
} = {}) {
  try {
    const processes = await listProcesses(target);
    let plain;
    if (platform === 'win32') {
      // Explicit setup may restart an older window, but must use the same
      // visibility and port-conflict rules as the automatic daemon.
      const decision = decideDaemonAction(processes, {
        ignoredPids: new Set(), handledPids: new Set(), lastRelaunchAt: 0
      }, {
        requireVisible: true,
        fixedPort: String(port) !== '0' ? String(port) : undefined,
        maxFreshSeconds: Infinity
      });
      if (decision.action === 'relaunch') plain = processes.find(p => p.pid === decision.pid);
      else if (processes.length && decision.action !== 'attach') {
        log('未找到唯一可安全重启的可见 Codex 窗口，已跳过本次重启。');
        return true;
      }
    } else {
      plain = processes.find(proc => !proc.hasCdp);
    }
    if (plain) {
      if (relaunch) {
        const ok = await relaunchProcess(plain.pid, target, port);
        log(ok
          ? '已优雅重启当前 Codex 并自动启用调试端口，面板将自动挂载。'
          : '等待当前 Codex 退出超时，请手动退出并重新打开 Codex。');
      } else {
        log('提示：当前已打开的 Codex 尚未启用调试端口。退出并重新打开 Codex 即会自动生效，或运行 npm run setup -- --relaunch 立即重启生效。');
      }
      return true;
    }
  } catch {}
  return false;
}

async function installMacAgent(values, port, homePath) {
  const runtimeRoot = defaultRuntimeRoot();
  const appPath = values.app ? path.resolve(values.app) : DEFAULT_APP_PATH;
  if (!(await fileExists(appPath))) {
    throw Error(`未找到目标应用：${appPath}。可用 --app 指定应用路径。`);
  }

  const activate = await prepareInstall(runtimeRoot, fileURLToPath(new URL('../', import.meta.url)));
  const daemonPath = path.join(runtimeRoot, 'launcher.mjs');
  const plistPath = defaultPlistPath();
  const logPath = defaultLogPath();
  const nodePath = await resolveStableNodePath();
  const daemonArgs = [];
  if (values.app) daemonArgs.push('--app', appPath);
  if (values.port !== undefined) daemonArgs.push('--port', String(values.port));
  if (homePath) daemonArgs.push('--home', homePath);

  await Promise.all([
    mkdir(path.dirname(plistPath), { recursive: true }),
    mkdir(path.dirname(logPath), { recursive: true })
  ]);
  const plist = buildLaunchAgentPlist({
    label: AGENT_LABEL,
    nodePath,
    daemonPath,
    daemonArgs,
    logPath
  });
  await writeFile(plistPath, plist, 'utf8');

  const domain = guiDomain();
  const serviceTarget = `${domain}/${AGENT_LABEL}`;
  await launchctl('enable', serviceTarget).catch(() => {});
  if (await isAgentLoaded(serviceTarget)) {
    if (!await bootoutAndWait(serviceTarget)) throw Error('旧版守护尚未退出');
  }
  await activate();
  await launchctl('bootstrap', domain, plistPath);

  let loaded = false;
  for (let i = 0; i < 15; i++) {
    if (await isAgentLoaded(serviceTarget)) { loaded = true; break; }
    await delay(150);
  }
  if (!loaded) {
    throw Error(`LaunchAgent 加载未生效，请检查日志：${logPath}`);
  }

  console.log('已安装并启动 Codex Powertools 后台守护');
  console.log('配置文件：' + plistPath);
  console.log('日志文件：' + logPath);

  if (await handleRunningPlainInstance(appPath, port, values.relaunch)) return;
  console.log('以后直接照常打开 Codex 即可，Powertools 会自动无感接入。');
}

async function readOptionalFile(filePath) {
  try {
    return await readFile(filePath);
  } catch (error) {
    if (error?.code === 'ENOENT') return null;
    throw error;
  }
}

async function restoreSnapshotFile(filePath, contents) {
  if (contents === null) {
    await rm(filePath, { force:true });
    return;
  }
  await mkdir(path.dirname(filePath), { recursive:true });
  const temporary = filePath + '.rollback.' + randomUUID();
  try {
    await writeFile(temporary, contents);
    await rename(temporary, filePath);
  } catch (error) {
    await rm(temporary, { force:true }).catch(() => {});
    throw error;
  }
}

/**
 * Upgrade the Windows runtime as a transaction. The previous runtime files,
 * boot state, startup script and exact Run registry command are restored if
 * activation, autostart registration or startup verification fails.
 */
export async function runWindowsInstallTransaction({
  runtimeRoot,
  startScriptPath,
  autostartName = WIN32_AUTOSTART_NAME,
  activate,
  registerAutostart,
  startSupervisor,
  stopSupervisor,
  readSupervisorState,
  readAutostart,
  restoreAutostart,
  launchPrevious,
  removeLegacyTask = async () => {}
}) {
  const files = [
    path.join(runtimeRoot, 'launcher.mjs'),
    path.join(runtimeRoot, 'supervisor.mjs'),
    startScriptPath,
    path.join(runtimeRoot, 'boot.json'),
    path.join(runtimeRoot, 'release.pub')
  ];
  const snapshot = new Map();
  for (const file of files) snapshot.set(file, await readOptionalFile(file));
  const previousState = await readSupervisorState(runtimeRoot);
  const previousAutostart = await readAutostart(autostartName);

  if (!await stopSupervisor(runtimeRoot)) {
    throw Error('旧版守护尚未退出；未修改安装文件');
  }

  try {
    const expectedRelease = await activate();
    if (typeof expectedRelease !== 'string' || !expectedRelease) throw Error('缺少新版本标识');
    await registerAutostart();
    const state = await startSupervisor(expectedRelease);
    if (!isWindowsDaemonReady(state, expectedRelease)) throw Error('Windows 目标版本后台守护未报告就绪');
    await removeLegacyTask(autostartName);
    return state;
  } catch (installError) {
    const rollbackErrors = [];
    let newStopped = false;
    try {
      newStopped = await stopSupervisor(runtimeRoot);
      if (!newStopped) rollbackErrors.push('新版守护未能停止');
    } catch (error) {
      rollbackErrors.push('停止新版守护失败：' + error.message);
    }

    let runtimeRestored = newStopped;
    if (newStopped) {
      for (const [file, contents] of snapshot) {
        try {
          await restoreSnapshotFile(file, contents);
        } catch (error) {
          runtimeRestored = false;
          rollbackErrors.push('恢复文件失败（' + path.basename(file) + '）：' + error.message);
        }
      }
    }

    try {
      await restoreAutostart(autostartName, previousAutostart);
    } catch (error) {
      rollbackErrors.push('恢复开机自启失败：' + error.message);
    }

    if (previousState?.running) {
      if (!runtimeRestored) {
        rollbackErrors.push('旧版运行文件未完整恢复，未尝试启动旧守护');
      } else {
        try {
          const oldBoot = snapshot.get(path.join(runtimeRoot, 'boot.json'));
          const expectedRelease = oldBoot ? JSON.parse(oldBoot.toString('utf8')).active : null;
          // Always attempt to restart the restored service. Legacy launchers
          // without the readiness protocol cannot be reported as verified.
          const restored = await launchPrevious(startScriptPath, runtimeRoot, expectedRelease);
          if (!isWindowsDaemonReady(restored, expectedRelease)) {
            throw Error('旧版文件已恢复，但旧版守护未报告可验证的版本就绪状态');
          }
        } catch (error) {
          rollbackErrors.push('重新启动旧版失败：' + error.message);
        }
      }
    }

    if (rollbackErrors.length) {
      throw Error('安装失败：' + installError.message + '；自动回滚不完整：' + rollbackErrors.join('；'), { cause:installError });
    }
    throw Error('安装失败，已恢复上一版本：' + installError.message, { cause:installError });
  }
}

async function installWindowsAgent(values, port, homePath) {
  const runtimeRoot = defaultRuntimeRoot();
  const target = await discoverWindowsCodexTarget(values.app);
  if (!target) {
    throw Error(values.app
      ? `未找到目标应用：${values.app}。可用 --app 指定 .exe 路径或 MSIX 包名（如 OpenAI.Codex）。`
      : '未自动找到 Codex / ChatGPT Windows 桌面应用。请先安装客户端，或通过 --app 指定 .exe 路径或 MSIX 包名。');
  }

  const activate = await prepareInstall(runtimeRoot, fileURLToPath(new URL('../', import.meta.url)), { preservePrevious:true });
  const supervisorPath = path.join(runtimeRoot, 'supervisor.mjs');
  const startScriptPath = path.join(runtimeRoot, 'start-agent.ps1');
  const logPath = defaultLogPath();
  const nodePath = await resolveStableNodePath();
  const daemonArgs = [];
  if (values.app) {
    daemonArgs.push('--app', target.kind === 'msix' ? `msix:${target.packageFamilyName}` : target.executablePath);
  }
  if (values.port !== undefined) daemonArgs.push('--port', String(values.port));
  if (homePath) daemonArgs.push('--home', homePath);

  await mkdir(path.dirname(logPath), { recursive: true });
  try {
    await runWindowsInstallTransaction({
      runtimeRoot,
      startScriptPath,
      autostartName: WIN32_AUTOSTART_NAME,
      activate,
      stopSupervisor: stopWindowsSupervisor,
      readSupervisorState: readWindowsSupervisorState,
      readAutostart: readWindowsAutostartSnapshot,
      restoreAutostart: restoreWindowsAutostart,
      registerAutostart: () => registerWindowsAutostart({
        name: WIN32_AUTOSTART_NAME,
        startScriptPath,
        nodePath,
        supervisorPath,
        daemonArgs,
        removeLegacyTask: false
      }),
      startSupervisor: expectedRelease => startWindowsSupervisor({
        nodePath,
        supervisorPath,
        daemonArgs,
        runtimeRoot,
        expectedRelease
      }),
      launchPrevious: (_script, _root, expectedRelease) => startWindowsAutostartScript({
        startScriptPath, runtimeRoot, expectedRelease
      }),
      removeLegacyTask: removeLegacyWindowsAutostartTask
    });
  } catch (error) {
    throw Error(error.message + '；日志文件：' + logPath, { cause:error });
  }

  console.log('已安装并启动 Codex Powertools 后台守护');
  console.log('目标应用：' + describeWindowsTarget(target));
  console.log('开机自启：' + `${WIN32_RUN_REG_KEY}\\${WIN32_AUTOSTART_NAME}`);
  console.log('启动脚本：' + startScriptPath);
  console.log('日志文件：' + logPath);

  if (await handleRunningPlainInstance(target, port, values.relaunch)) return;
  console.log('以后直接照常从开始菜单或任务栏打开 Codex 即可，Powertools 会自动无感接入。');
}

async function installAgent(values) {
  if (process.platform !== 'darwin' && process.platform !== 'win32') {
    throw Error('一键无感安装目前支持 macOS 与 Windows。');
  }
  const homePath = values.home
    ? path.resolve(values.home)
    : (process.env.CODEX_HOME ? path.resolve(process.env.CODEX_HOME) : undefined);
  const port = values.port ?? DEFAULT_CDP_PORT;
  if (!/^\d+$/.test(String(port)) || Number(port) < 0 || Number(port) > 65535) {
    throw Error('--port 必须是 0 到 65535 之间的整数（0 表示自动分配随机空闲端口）。');
  }
  if (process.platform === 'win32') await installWindowsAgent(values, port, homePath);
  else await installMacAgent(values, port, homePath);
}

async function uninstallAgent(values) {
  if (process.platform !== 'darwin' && process.platform !== 'win32') {
    throw Error('卸载命令目前支持 macOS 与 Windows。');
  }
  const runtimeRoot = defaultRuntimeRoot();
  if (process.platform === 'win32') {
    await unregisterWindowsAutostart(WIN32_AUTOSTART_NAME);
    if (!await stopWindowsSupervisor(runtimeRoot)) {
      throw Error('后台守护尚未退出');
    }
    await rm(runtimeRoot, { recursive: true, force: true });
    await runOnCodexPages(values.port, installSidebar, null).catch(() => {});
    console.log('已停止并移除 Codex Powertools 后台守护。');
    return;
  }
  const plistPath = defaultPlistPath();
  const domain = guiDomain();
  const serviceTarget = `${domain}/${AGENT_LABEL}`;
  if (!await bootoutAndWait(serviceTarget)) throw Error('后台守护尚未退出');
  await rm(runtimeRoot, { recursive: true, force: true });
  await rm(plistPath, { force: true });
  await runOnCodexPages(values.port, installSidebar, null).catch(() => {});
  console.log('已停止并移除 Codex Powertools 后台守护。');
}

async function showStatus(values) {
  if (process.platform !== 'darwin' && process.platform !== 'win32') {
    throw Error('状态检查目前支持 macOS 与 Windows。');
  }
  const runtimeRoot = defaultRuntimeRoot();
  const logPath = defaultLogPath();
  if (await fileExists(path.join(runtimeRoot, 'boot.json'))) {
    const state = bootStore(runtimeRoot).read();
    const pkg = JSON.parse(await readFile(path.join(runtimeRoot, 'versions', state.active, 'package.json')));
    console.log('Powertools v' + pkg.version + (state.previous ? ' · 等待首次挂载验证' : ''));
    if (state.notice) console.log(state.notice);
  }

  let target;
  if (process.platform === 'win32') {
    const autostart = await queryWindowsAutostart(WIN32_AUTOSTART_NAME);
    const supervisor = await readWindowsSupervisorState(runtimeRoot);
    console.log('后台守护配置：' + (autostart.registered ? '已安装' : '未安装') + ` (${WIN32_RUN_REG_KEY}\\${WIN32_AUTOSTART_NAME})`);
    if (supervisor.running) {
      const pidParts = [];
      if (supervisor.supervisorAlive) pidParts.push(`Supervisor PID ${supervisor.supervisorPid}`);
      if (supervisor.childAlive) pidParts.push(`Daemon PID ${supervisor.childPid}`);
      console.log('守护运行状态：运行中' + (pidParts.length ? ` (${pidParts.join(', ')})` : ''));
    } else {
      console.log('守护运行状态：未运行');
    }
    target = await discoverWindowsCodexTarget(values.app).catch(() => null);
    console.log('目标应用识别：' + describeWindowsTarget(target));
  } else {
    const appPath = values.app ? path.resolve(values.app) : DEFAULT_APP_PATH;
    const plistPath = defaultPlistPath();
    const installed = await fileExists(plistPath);
    console.log('后台守护配置：' + (installed ? '已安装' : '未安装') + ` (${plistPath})`);
    try {
      const { stdout } = await launchctl('print', `${guiDomain()}/${AGENT_LABEL}`);
      const pidMatch = stdout.match(/\bpid = (\d+)/);
      const stateMatch = stdout.match(/\bstate = ([^\n]+)/);
      console.log('守护运行状态：' + (stateMatch ? stateMatch[1].trim() : '已加载') + (pidMatch ? ` (PID ${pidMatch[1]})` : ''));
    } catch {
      console.log('守护运行状态：未运行');
    }
    target = appPath;
  }

  let processes = [];
  try {
    processes = await listCodexProcesses(target);
    if (!processes.length) {
      console.log('Codex 进程状态：未运行');
    } else {
      for (const proc of processes) {
        console.log(`Codex 进程状态：PID ${proc.pid} · ${proc.hasCdp ? '已启用 CDP' : '未启用 CDP'}`);
      }
    }
  } catch (err) {
    console.log('Codex 进程状态：无法检测（' + err.message + '）');
  }

  const cdpProc = processes.find(proc => proc.hasCdp);
  const probePort = values.port ?? (cdpProc?.cdpPort && cdpProc.cdpPort !== '0' ? cdpProc.cdpPort : undefined);
  if (values.port !== undefined || cdpProc) {
    try {
      const endpoint = await resolveCodexEndpoint(probePort);
      console.log(`当前调试端口：127.0.0.1:${endpoint.port}（可用，${endpoint.targets.length} 个 Codex 页面）`);
    } catch (err) {
      console.log(`当前调试端口：暂不可用（${err.message}）`);
    }
  }
  console.log('日志文件：' + logPath);
}

async function main() {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      app: { type: 'string' },
      port: { type: 'string' },
      home: { type: 'string' },
      relaunch: { type: 'boolean' }
    }
  });
  const command = positionals[0] ?? 'status';
  if (command === 'install') await installAgent(values);
  else if (command === 'uninstall') await uninstallAgent(values);
  else if (command === 'status') await showStatus(values);
  else throw Error('未知命令：' + command + '。可用命令：install、uninstall、status。');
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
