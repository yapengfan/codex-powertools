import { execFile, spawn } from 'node:child_process';
import { access, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { homedir } from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export const WIN32_AUTOSTART_NAME = 'CodexPowertoolsAgent';
export const WIN32_RUN_REG_KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run';
export const DEFAULT_WIN32_EXE_NAMES = ['Codex.exe', 'ChatGPT.exe'];

const CLI_DIR_PATTERN = /(?:^|\\)(?:resources|bin|node_modules|\.cargo|\.codex|npm|pnpm|volta|yarn|scoop\\shims)(?:\\|$)/i;
const CLI_SUBCOMMAND_PATTERN = /^(?:"[^"]*"|\S+)\s+(?:app-server|exec|mcp-server|mcp|login|logout|resume|sandbox|apply|completion|help|--help|-h|--version|-v)(?:\s|$)/i;

function isProcessAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err.code === 'EPERM';
  }
}

async function fileExists(filePath) {
  if (!filePath) return false;
  try {
    await access(filePath);
    return true;
  } catch {
    return false;
  }
}

export function normalizeWindowsPath(value) {
  return String(value ?? '').replaceAll('/', '\\').replace(/\\+$/, '').toLowerCase();
}

export function escapePowerShellSingleQuoted(value) {
  return String(value).replaceAll("'", "''");
}

export function quoteWindowsArg(arg) {
  const str = String(arg);
  if (!str.length) return '""';
  if (!/[\s"&|<>^()]/.test(str)) return str;
  return '"' + str.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\+)$/, '$1$1') + '"';
}

export function encodeUtf8WithBom(text) {
  return Buffer.from('\uFEFF' + String(text), 'utf8');
}

export function defaultWindowsRuntimeRoot(homeDir = homedir(), env = process.env) {
  const localAppData = env.LOCALAPPDATA || path.join(homeDir, 'AppData', 'Local');
  return path.join(localAppData, 'Codex Powertools');
}

export function defaultWindowsLogPath(homeDir = homedir(), env = process.env) {
  return path.join(defaultWindowsRuntimeRoot(homeDir, env), 'logs', 'agent.log');
}

export function buildWindowsStartScript({ nodePath, supervisorPath, daemonArgs = [] }) {
  const argLine = [supervisorPath, ...daemonArgs].map(quoteWindowsArg).join(' ');
  return [
    "$ErrorActionPreference = 'Stop'",
    `$nodePath = '${escapePowerShellSingleQuoted(nodePath)}'`,
    `$argLine = '${escapePowerShellSingleQuoted(argLine)}'`,
    'Start-Process -FilePath $nodePath -ArgumentList $argLine -WindowStyle Hidden',
    'if (Test-Path -LiteralPath (Join-Path $PSScriptRoot "launch-client-at-login")) {',
    '  $release = (Get-Content -Encoding UTF8 -Raw -LiteralPath (Join-Path $PSScriptRoot "boot.json") | ConvertFrom-Json).active',
    '  $login = Join-Path $PSScriptRoot "versions/$release/desktop/windows-login.mjs"',
    '  if (Test-Path -LiteralPath $login) {',
    `    & $nodePath $login ${daemonArgs.map(arg => "'" + escapePowerShellSingleQuoted(arg) + "'").join(' ')} *>> (Join-Path $PSScriptRoot "logs/login.log")`,
    '  }',
    '}',
    ''
  ].join('\r\n');
}

export function buildWindowsAutostartCommand(startScriptPath) {
  return `powershell.exe -NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File "${startScriptPath}"`;
}

export function isLikelyWindowsCliProcess(executablePath, commandLine) {
  const normExe = normalizeWindowsPath(executablePath);
  if (normExe && CLI_DIR_PATTERN.test(normExe)) return true;
  if (CLI_SUBCOMMAND_PATTERN.test(String(commandLine ?? '').trim())) return true;
  return false;
}

function parseCreationMs(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  const text = String(value ?? '').trim();
  if (!text) return Number.NaN;
  const numeric = Number(text);
  if (Number.isFinite(numeric) && numeric > 1e11) return numeric;
  // WMI DMTF timestamp: YYYYMMDDHHMMSS.mmmmmm+ZZZ
  const dmtf = text.match(/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})\.\d+([+-])(\d{3})$/);
  if (dmtf) {
    const [, y, mo, d, h, mi, s, sign, offsetMin] = dmtf;
    const utcMs = Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi), Number(s));
    const offsetMs = Number(offsetMin) * 60 * 1000 * (sign === '+' ? 1 : -1);
    return utcMs - offsetMs;
  }
  const parsed = Date.parse(text);
  return Number.isFinite(parsed) ? parsed : Number.NaN;
}

export function matchesWindowsTarget(proc, target) {
  const normExe = normalizeWindowsPath(proc.executablePath);
  const procName = String(proc.name || (normExe ? normExe.split('\\').pop() : '')).toLowerCase();

  if (target?.kind === 'exe' && target.executablePath) {
    const targetNorm = normalizeWindowsPath(target.executablePath);
    if (normExe) return normExe === targetNorm;
    const targetName = targetNorm.split('\\').pop();
    return Boolean(targetName && procName === targetName);
  }

  if (target?.kind === 'msix') {
    if (target.executablePath && normExe === normalizeWindowsPath(target.executablePath)) return true;
    const relExe = normalizeWindowsPath(target.relativeExecutable || target.exeName || '');
    const pkgName = String(target.packageName || '').toLowerCase();
    if (normExe && pkgName && relExe) {
      const marker = `\\windowsapps\\${pkgName}_`;
      if (normExe.includes(marker) && normExe.endsWith('\\' + relExe)) return true;
    }
    const pfn = String(target.packageFamilyName || '').toLowerCase();
    if (normExe && pfn.includes('_') && relExe) {
      const [prefix, publisherId] = pfn.split('_');
      if (normExe.includes(`\\windowsapps\\${prefix}_`)
        && normExe.includes(`__${publisherId}\\`)
        && normExe.endsWith('\\' + relExe)) {
        return true;
      }
    }
    return false;
  }

  if (!DEFAULT_WIN32_EXE_NAMES.some(name => name.toLowerCase() === procName)) return false;
  if (isLikelyWindowsCliProcess(proc.executablePath, proc.commandLine)) return false;
  if (normExe && normExe.includes('\\windowsapps\\')) {
    return normExe.includes('\\windowsapps\\openai.');
  }
  return true;
}

export function findWindowsCodexProcesses(rawInput, target = null, nowMs = Date.now()) {
  let rows;
  if (typeof rawInput === 'string') {
    const trimmed = rawInput.trim();
    if (!trimmed) return [];
    const parsed = JSON.parse(trimmed);
    rows = Array.isArray(parsed) ? parsed : (parsed ? [parsed] : []);
  } else if (Array.isArray(rawInput)) {
    rows = rawInput;
  } else if (rawInput && typeof rawInput === 'object') {
    rows = [rawInput];
  } else {
    return [];
  }

  const processes = [];
  for (const row of rows) {
    if (!row || typeof row !== 'object') continue;
    const pid = Number(row.pid ?? row.ProcessId);
    const command = String(row.commandLine ?? row.CommandLine ?? '').trim();
    const executablePath = String(row.executablePath ?? row.ExecutablePath ?? '').trim();
    const name = String(row.name ?? row.Name ?? '').trim();
    if (!Number.isInteger(pid) || pid <= 0 || !command) continue;

    // Exclude Chromium / Electron helper subprocesses (renderer, gpu-process, utility, crashpad).
    if (/(?:^|[\s"])--type(?:=|\s)/i.test(command)) continue;
    // Exclude isolated preview windows.
    if (/(?:^|[\s"])--user-data-dir(?:=|\s|$)/i.test(command)) continue;
    if (isLikelyWindowsCliProcess(executablePath, command)) continue;
    if (!matchesWindowsTarget({ name, executablePath, commandLine: command }, target)) continue;

    const portMatch = command.match(/(?:^|[\s"])--remote-debugging-port(?:=|\s)(\d+)(?:[\s"]|$)/i);
    const creationMs = parseCreationMs(row.creationMs ?? row.CreationDate);
    const elapsedSeconds = Number.isFinite(creationMs)
      ? Math.max(0, Math.floor((nowMs - creationMs) / 1000))
      : Number.POSITIVE_INFINITY;

    processes.push({
      pid,
      creationMs,
      name,
      executablePath,
      elapsedSeconds,
      hasWindow: row.hasWindow,
      command,
      hasCdp: Boolean(portMatch),
      cdpPort: portMatch ? portMatch[1] : undefined
    });
  }
  return processes;
}

export function getTargetProcessNames(target) {
  const names = new Set();
  if (target?.exeName) names.add(target.exeName);
  if (target?.executablePath) {
    const base = target.executablePath.replaceAll('/', '\\').split('\\').pop();
    if (base) names.add(base);
  }
  if (!names.size) {
    for (const name of DEFAULT_WIN32_EXE_NAMES) names.add(name);
  }
  return [...names].filter(name => /^[\w .-]+\.exe$/i.test(name));
}

export function describeWindowsTarget(target) {
  if (!target) return '自动检测（Codex / ChatGPT）';
  if (target.kind === 'msix') {
    return `${target.packageFamilyName}!${target.appId || 'App'} (MSIX)`;
  }
  return target.executablePath || target.displayName || '自动检测';
}

const POWERSHELL_EXE = 'powershell.exe';

async function runPowerShell(script, envPatch = {}, timeout = 15000) {
  const { stdout } = await execFileAsync(
    POWERSHELL_EXE,
    ['-NoProfile', '-NonInteractive', '-NoLogo', '-Command', script],
    {
      env: { ...process.env, ...envPatch },
      timeout,
      maxBuffer: 4 * 1024 * 1024,
      windowsHide: true
    }
  );
  return stdout;
}

const MSIX_DISCOVERY_SCRIPT = `
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$ErrorActionPreference = 'SilentlyContinue'
$filter = $env:PT_MSIX_FILTER
$pkgs = @(Get-AppxPackage | Where-Object {
  if ($filter) {
    $_.PackageFamilyName -ieq $filter -or $_.Name -ieq $filter -or $_.Name -ilike "$filter*"
  } else {
    $_.Name -ilike 'OpenAI.Codex*' -or $_.Name -ilike 'OpenAI.ChatGPT*'
  }
})
$results = @()
foreach ($pkg in $pkgs) {
  $manifest = Get-AppxPackageManifest -Package $pkg.PackageFullName
  $apps = @($manifest.Package.Applications.Application)
  $app = $apps | Select-Object -First 1
  $appId = if ($app -and $app.Id) { [string]$app.Id } else { 'App' }
  $relExe = if ($app -and $app.Executable) { [string]$app.Executable } else { '' }
  $alias = ''
  if ($app -and $app.Extensions -and $app.Extensions.Extension) {
    foreach ($ext in @($app.Extensions.Extension)) {
      if ($ext.Category -eq 'windows.appExecutionAlias' -and $ext.AppExecutionAlias -and $ext.AppExecutionAlias.ExecutionAlias) {
        $extExe = if ($ext.Executable) { [string]$ext.Executable } else { '' }
        if ($extExe -and $relExe -and ($extExe.Replace('/', '\').TrimStart('\') -ine $relExe.Replace('/', '\').TrimStart('\'))) {
          continue
        }
        $aliasNode = @($ext.AppExecutionAlias.ExecutionAlias) | Select-Object -First 1
        if ($aliasNode -and $aliasNode.Alias) { $alias = [string]$aliasNode.Alias; break }
      }
    }
  }
  $results += [PSCustomObject]@{
    packageName = [string]$pkg.Name
    packageFamilyName = [string]$pkg.PackageFamilyName
    installLocation = [string]$pkg.InstallLocation
    appId = $appId
    relativeExecutable = $relExe
    executionAlias = $alias
  }
}
ConvertTo-Json -InputObject @($results) -Compress
`;

export function parseMsixDiscoveryOutput(rawJson, { localAppData } = {}) {
  const trimmed = String(rawJson ?? '').trim();
  if (!trimmed) return [];
  const parsed = JSON.parse(trimmed);
  const items = Array.isArray(parsed) ? parsed : (parsed ? [parsed] : []);
  const targets = [];
  for (const item of items) {
    if (!item?.packageFamilyName) continue;
    const relativeExecutable = String(item.relativeExecutable ?? '').replaceAll('/', '\\').replace(/^\\+/, '');
    const installLocation = String(item.installLocation ?? '').replaceAll('/', '\\').replace(/\\+$/, '');
    const executablePath = installLocation && relativeExecutable
      ? `${installLocation}\\${relativeExecutable}`
      : '';
    const exeName = relativeExecutable ? relativeExecutable.split('\\').pop() : '';
    const aliasName = String(item.executionAlias ?? '').trim();
    const executionAliasPath = aliasName && localAppData
      ? path.join(localAppData, 'Microsoft', 'WindowsApps', aliasName)
      : '';
    targets.push({
      kind: 'msix',
      packageName: String(item.packageName ?? ''),
      packageFamilyName: String(item.packageFamilyName),
      installLocation,
      appId: String(item.appId || 'App'),
      relativeExecutable,
      executablePath,
      exeName,
      executionAlias: aliasName || undefined,
      executionAliasPath: executionAliasPath || undefined
    });
  }
  // Prefer OpenAI.Codex over OpenAI.ChatGPT.
  targets.sort((a, b) => {
    const aCodex = /^openai\.codex/i.test(a.packageName) ? 0 : 1;
    const bCodex = /^openai\.codex/i.test(b.packageName) ? 0 : 1;
    return aCodex - bCodex;
  });
  return targets;
}

export function defaultWindowsExeCandidates(homeDir = homedir(), env = process.env) {
  const localAppData = env.LOCALAPPDATA || path.join(homeDir, 'AppData', 'Local');
  const programFiles = env.ProgramFiles || 'C:\\Program Files';
  return [
    path.join(localAppData, 'Programs', 'Codex', 'Codex.exe'),
    path.join(localAppData, 'OpenAI', 'Codex', 'Codex.exe'),
    path.join(localAppData, 'Codex', 'Codex.exe'),
    path.join(programFiles, 'Codex', 'Codex.exe'),
    path.join(localAppData, 'Programs', 'ChatGPT', 'ChatGPT.exe'),
    path.join(programFiles, 'ChatGPT', 'ChatGPT.exe')
  ];
}

export async function discoverWindowsCodexTarget(appSpec, { homeDir = homedir(), env = process.env } = {}) {
  const localAppData = env.LOCALAPPDATA || path.join(homeDir, 'AppData', 'Local');

  if (appSpec && typeof appSpec === 'object' && appSpec.kind) {
    return appSpec;
  }

  const spec = typeof appSpec === 'string' ? appSpec.trim() : '';
  if (spec) {
    const isMsixSpec = /^msix:/i.test(spec) || (!/[\\/]/.test(spec) && !/\.exe$/i.test(spec) && /^OpenAI\./i.test(spec));
    if (isMsixSpec) {
      const filter = spec.replace(/^msix:/i, '');
      const stdout = await runPowerShell(MSIX_DISCOVERY_SCRIPT, { PT_MSIX_FILTER: filter }).catch(() => '');
      const matches = parseMsixDiscoveryOutput(stdout, { localAppData });
      for (const target of matches) {
        if (target.executionAliasPath && !(await fileExists(target.executionAliasPath))) {
          target.executionAliasPath = undefined;
        }
        return target;
      }
      return null;
    }
    const resolved = path.resolve(spec);
    if (!(await fileExists(resolved))) return null;
    return {
      kind: 'exe',
      executablePath: resolved,
      exeName: path.basename(resolved),
      displayName: resolved
    };
  }

  // Auto-discover MSIX first, then standard .exe installations.
  try {
    const stdout = await runPowerShell(MSIX_DISCOVERY_SCRIPT);
    const msixTargets = parseMsixDiscoveryOutput(stdout, { localAppData });
    if (msixTargets.length) {
      const chosen = msixTargets[0];
      if (chosen.executionAliasPath && !(await fileExists(chosen.executionAliasPath))) {
        chosen.executionAliasPath = undefined;
      }
      return chosen;
    }
  } catch {}

  for (const candidate of defaultWindowsExeCandidates(homeDir, env)) {
    if (await fileExists(candidate)) {
      return {
        kind: 'exe',
        executablePath: candidate,
        exeName: path.basename(candidate),
        displayName: candidate
      };
    }
  }

  return null;
}

const SINGLE_QUERY_SCRIPT = `
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$ErrorActionPreference = 'SilentlyContinue'
$names = @($env:PT_PROC_NAMES -split ';' | Where-Object { $_ })
if ($names.Count -eq 0) { '[]'; exit 0 }
$filter = ($names | ForEach-Object { "Name='" + $_.Replace("'", "''") + "'" }) -join ' OR '
$procs = @(Get-CimInstance Win32_Process -Filter $filter | ForEach-Object {
  [PSCustomObject]@{
    pid = [int]$_.ProcessId
    name = [string]$_.Name
    executablePath = [string]$_.ExecutablePath
    commandLine = [string]$_.CommandLine
    hasWindow = ($_.CommandLine -notmatch "--type=" -and (Get-Process -Id $_.ProcessId -ErrorAction SilentlyContinue).MainWindowHandle -ne [IntPtr]::Zero)
    creationMs = if ($_.CreationDate) { [DateTimeOffset]::new($_.CreationDate).ToUnixTimeMilliseconds() } else { $null }
  }
})
ConvertTo-Json -InputObject @($procs) -Compress
`;

const PERSISTENT_QUERY_SCRIPT = `
[Console]::InputEncoding = [System.Text.Encoding]::UTF8
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$ErrorActionPreference = 'SilentlyContinue'
while ($true) {
  $line = [Console]::In.ReadLine()
  if ($null -eq $line) { break }
  $names = @($line -split ';' | Where-Object { $_ })
  if ($names.Count -eq 0) { [Console]::Out.WriteLine('[]'); continue }
  $filter = ($names | ForEach-Object { "Name='" + $_.Replace("'", "''") + "'" }) -join ' OR '
  $procs = @(Get-CimInstance Win32_Process -Filter $filter | ForEach-Object {
    [PSCustomObject]@{
      pid = [int]$_.ProcessId
      name = [string]$_.Name
      executablePath = [string]$_.ExecutablePath
      commandLine = [string]$_.CommandLine
      hasWindow = ($_.CommandLine -notmatch "--type=" -and (Get-Process -Id $_.ProcessId -ErrorAction SilentlyContinue).MainWindowHandle -ne [IntPtr]::Zero)
      creationMs = if ($_.CreationDate) { [DateTimeOffset]::new($_.CreationDate).ToUnixTimeMilliseconds() } else { $null }
    }
  })
  $json = ConvertTo-Json -InputObject @($procs) -Compress
  if (-not $json) { $json = '[]' }
  [Console]::Out.WriteLine($json)
}
`;

export function createWindowsProcessQueryClient() {
  let child = null;
  let reader = null;
  let closed = false;
  let queue = Promise.resolve();
  let pending = null;

  function teardown(err) {
    if (pending) {
      const current = pending;
      pending = null;
      current.reject(err ?? Error('PowerShell 进程查询会话已关闭'));
    }
    try { reader?.close(); } catch {}
    reader = null;
    if (child && child.exitCode === null) {
      try { child.kill(); } catch {}
    }
    child = null;
  }

  function ensureWorker() {
    if (closed) throw Error('进程查询会话已停止');
    if (child && child.exitCode === null) return;
    child = spawn(
      POWERSHELL_EXE,
      ['-NoProfile', '-NonInteractive', '-NoLogo', '-Command', PERSISTENT_QUERY_SCRIPT],
      { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true }
    );
    reader = createInterface({ input: child.stdout, crlfDelay: Infinity });
    reader.on('line', line => {
      if (!pending) return;
      const current = pending;
      pending = null;
      current.resolve(line);
    });
    child.once('exit', () => teardown(Error('PowerShell 进程查询会话已退出')));
    child.once('error', err => teardown(err));
  }

  function queryRaw(names, timeoutMs = 6000) {
    const run = async () => {
      ensureWorker();
      const payload = names.join(';');
      return await new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          teardown(Error('查询 Windows 进程超时'));
        }, timeoutMs);
        pending = {
          resolve(value) {
            clearTimeout(timer);
            resolve(value);
          },
          reject(err) {
            clearTimeout(timer);
            reject(err);
          }
        };
        child.stdin.write(payload + '\n', err => {
          if (err && pending) {
            clearTimeout(timer);
            const current = pending;
            pending = null;
            current.reject(err);
          }
        });
      });
    };
    const next = queue.then(run, run);
    queue = next.catch(() => {});
    return next;
  }

  return {
    async listProcesses(target = null) {
      const names = getTargetProcessNames(target);
      const raw = await queryRaw(names);
      return findWindowsCodexProcesses(raw, target, Date.now());
    },
    close() {
      closed = true;
      teardown();
    }
  };
}

export async function listWindowsCodexProcesses(target = null, { queryClient } = {}) {
  if (queryClient) return queryClient.listProcesses(target);
  const names = getTargetProcessNames(target);
  const stdout = await runPowerShell(SINGLE_QUERY_SCRIPT, { PT_PROC_NAMES: names.join(';') });
  return findWindowsCodexProcesses(stdout, target, Date.now());
}

async function spawnDetached(command, args, spawnImpl = spawn) {
  await new Promise((resolve, reject) => {
    let settled = false;
    let child;
    try {
      child = spawnImpl(command, args, {
        detached: true,
        stdio: 'ignore'
      });
    } catch (err) {
      reject(err);
      return;
    }
    const onSpawn = () => {
      if (settled) return;
      settled = true;
      child.removeListener('error', onError);
      child.unref?.();
      resolve(child);
    };
    const onError = err => {
      if (settled) return;
      settled = true;
      child.removeListener('spawn', onSpawn);
      reject(err);
    };
    child.once('spawn', onSpawn);
    child.once('error', onError);
  });
}

async function startProcessViaPowerShell(filePath, args, runPowerShellImpl = runPowerShell) {
  await runPowerShellImpl(
    "$ErrorActionPreference = 'Stop'; Start-Process -FilePath $env:PT_EXE -ArgumentList $env:PT_ARGS",
    {
      PT_EXE: filePath,
      PT_ARGS: args.map(quoteWindowsArg).join(' ')
    },
    10000
  );
}

const ACTIVATE_APP_SCRIPT = `
$ErrorActionPreference='Stop'
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class PowertoolsActivation {
  [ComImport, Guid("45BA127D-10A8-46EA-8AB7-56EA9078943C")]
  class Manager {}
  [ComImport, Guid("2E941141-7F97-4756-BA1D-9DECDE894A3D"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IApplicationActivationManager {
    void ActivateApplication([MarshalAs(UnmanagedType.LPWStr)] string appId,
                             [MarshalAs(UnmanagedType.LPWStr)] string args, uint options, out uint pid);
  }
  public static uint Launch(string appId, string args) {
    uint pid;
    ((IApplicationActivationManager)new Manager()).ActivateApplication(appId, args, 0, out pid);
    return pid;
  }
}
'@
[PowertoolsActivation]::Launch($env:PT_AUMID, $env:PT_ARGS)
`;

export async function launchWindowsCodexWithCdp(targetOrSpec, port = '0', options = {}) {
  const {
    spawnImpl = spawn,
    runPowerShellImpl = runPowerShell
  } = options;
  const target = (targetOrSpec && typeof targetOrSpec === 'object' && targetOrSpec.kind)
    ? targetOrSpec
    : await discoverWindowsCodexTarget(targetOrSpec, options);
  if (!target) {
    throw Error('未找到 Codex / ChatGPT Windows 桌面应用，请通过 --app 指定 .exe 路径或 MSIX 包名。');
  }
  const cdpArgs = [
    '--remote-debugging-address=127.0.0.1',
    '--remote-debugging-port=' + String(port)
  ];

  // The execution alias selects web/chatgpt-desktop instead of web/Codex.
  // A raw exe launch can also lose MSIX identity. Match Start's activation.
  if (target.kind === 'msix' && target.packageFamilyName) {
    const env = {
      PT_AUMID: target.packageFamilyName + '!' + (target.appId || 'App'),
      PT_ARGS: cdpArgs.join(' ')
    };
    await runPowerShellImpl(ACTIVATE_APP_SCRIPT, env, 15000);
    // Never issue a second activation on a timeout or an uncertain result.
    return { method: 'app-id', target };
  }
  if (target.executablePath) {
    try {
      await spawnDetached(target.executablePath, cdpArgs, spawnImpl);
      return { method: 'exe', target };
    } catch {
      await startProcessViaPowerShell(target.executablePath, cdpArgs, runPowerShellImpl);
      return { method: 'exe-shell', target };
    }
  }

  throw Error('无法确定 Codex 桌面端可执行文件路径。');
}

// Reserve a fixed port while rechecking for a concurrent launch. Electron
// needs the socket back before spawning, then owns the profile singleton.
async function withFreePort(port, check) {
  const probe = createServer();
  try {
    if (Number(port)) {
      try {
        await new Promise((resolve, reject) => {
          probe.once('error', reject);
          probe.listen(Number(port), '127.0.0.1', resolve);
        });
      } catch (error) {
        if (error.code === 'EADDRINUSE' || error.code === 'EACCES') return 'port-unavailable';
        throw error;
      }
    }
    return await check();
  } finally {
    if (probe.listening) await new Promise(resolve => probe.close(resolve));
  }
}

export async function launchWindowsIfIdle(target, port, { list = listWindowsCodexProcesses, launch = launchWindowsCodexWithCdp } = {}) {
  const blocked = await withFreePort(port, async () => (await list(target)).length ? 'already-running' : null);
  if (blocked) return blocked;
  await launch(target, port);
  return 'launched';
}

export async function relaunchWindowsCodexProcess(pid, targetOrSpec, port = '0', options = {}) {
  const {
    execFileImpl = execFileAsync,
    isAliveImpl = isProcessAlive,
    killImpl = (targetPid, signal) => process.kill(targetPid, signal),
    delayImpl = delay,
    launchImpl = launchWindowsCodexWithCdp,
    listImpl = listWindowsCodexProcesses,
    expectedProcess,
    graceTimeoutMs = 1500,
    forceTimeoutMs = 3500
  } = options;

  // Abort if the target process has already exited (e.g. closed by user or another takeover)
  // so we never spawn a duplicate Codex instance.
  if (!isAliveImpl(pid)) return false;
  const target = targetOrSpec?.kind ? targetOrSpec : await discoverWindowsCodexTarget(targetOrSpec);
  if (!target) return false;
  const current = expectedProcess ? await withFreePort(port, () => listImpl(target)) : await listImpl(target);
  if (current === 'port-unavailable') return false;
  if (current.length !== 1 || current[0].pid !== pid || !isAliveImpl(pid)) return false;
  if (expectedProcess && (!current[0].hasWindow || current[0].hasCdp ||
      current[0].creationMs !== expectedProcess.creationMs || current[0].elapsedSeconds > 15)) return false;

  // 1. Try graceful WM_CLOSE via taskkill without /F first.
  //    During early startup (before a top-level window exists) taskkill without /F fails immediately,
  //    and apps that hide to system tray on close will ignore WM_CLOSE.
  let gracefulSent = false;
  try {
    await execFileImpl('taskkill.exe', ['/PID', String(pid)], { windowsHide: true });
    gracefulSent = true;
  } catch {
    // An already exiting client is not a successful takeover.
    if (!isAliveImpl(pid)) return false;
  }

  if (gracefulSent && isAliveImpl(pid)) {
    const graceDeadline = Date.now() + graceTimeoutMs;
    while (Date.now() < graceDeadline) {
      if (!isAliveImpl(pid)) break;
      await delayImpl(150);
    }
  }

  // WM_CLOSE normally hides the fresh window. A natural exit during the
  // grace period must never count as permission to launch a replacement.
  if (expectedProcess) {
    if (!isAliveImpl(pid)) return false;
    const remaining = await listImpl(target);
    if (remaining.length !== 1 || remaining[0].pid !== pid ||
        remaining[0].creationMs !== expectedProcess.creationMs || remaining[0].hasCdp) return false;
    // taskkill /T can report 128 after killing the parent if any transient
    // Chromium helper vanishes. Require success on the exact main PID only.
    try {
      if (!killImpl(pid, 'SIGKILL')) return false;
    } catch (err) {
      if (err.code === 'ESRCH') return false;
      throw err;
    }
  } else if (isAliveImpl(pid)) {
    try {
      await execFileImpl('taskkill.exe', ['/PID', String(pid), '/T', '/F'], { windowsHide: true });
    } catch {
      if (!isAliveImpl(pid)) return false;
      try { killImpl(pid, 'SIGKILL'); } catch {}
    }
  }
  if (isAliveImpl(pid)) {
    const forceDeadline = Date.now() + forceTimeoutMs;
    while (Date.now() < forceDeadline) {
      if (!isAliveImpl(pid)) break;
      await delayImpl(150);
    }
  }

  if (isAliveImpl(pid)) return false;
  await delayImpl(500);
  return await launchWindowsIfIdle(target, port, { list:listImpl, launch:launchImpl }) === 'launched';
}

const FIND_RUNTIME_PIDS_SCRIPT = `
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$ErrorActionPreference = 'SilentlyContinue'
$root = $env:PT_RUNTIME_ROOT.Replace('/', '\\').TrimEnd('\\').ToLowerInvariant()
$self = [int]$env:PT_SELF_PID
$ids = @(Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object {
  $_.ProcessId -ne $self -and $_.CommandLine
} | Where-Object {
  $cmd = $_.CommandLine.Replace('/', '\\').ToLowerInvariant()
  $cmd.Contains($root + '\\supervisor.mjs') -or $cmd.Contains($root + '\\launcher.mjs')
} | ForEach-Object { [int]$_.ProcessId })
ConvertTo-Json -InputObject @($ids) -Compress
`;

export async function findWindowsRuntimePids(runtimeRoot, { runPowerShellImpl = runPowerShell } = {}) {
  if (!runtimeRoot) return [];
  try {
    const raw = await runPowerShellImpl(FIND_RUNTIME_PIDS_SCRIPT, {
      PT_RUNTIME_ROOT: runtimeRoot,
      PT_SELF_PID: String(process.pid)
    }, 8000);
    const trimmed = String(raw ?? '').trim();
    if (!trimmed) return [];
    const parsed = JSON.parse(trimmed);
    const list = Array.isArray(parsed) ? parsed : (parsed ? [parsed] : []);
    return [...new Set(list.map(Number).filter(pid => Number.isInteger(pid) && pid > 0 && pid !== process.pid))];
  } catch {
    return [];
  }
}

export async function readWindowsSupervisorState(runtimeRoot, { isAlive = isProcessAlive } = {}) {
  const pidFile = path.join(runtimeRoot, 'supervisor.pid');
  try {
    const state = JSON.parse(await readFile(pidFile, 'utf8'));
    let ready = false, readyRelease = null;
    try {
      const marker = JSON.parse(await readFile(path.join(runtimeRoot, 'daemon-ready.json'), 'utf8'));
      const boot = JSON.parse(await readFile(path.join(runtimeRoot, 'boot.json'), 'utf8'));
      const current = JSON.parse(await readFile(pidFile, 'utf8'));
      ready = Number.isInteger(state.childPid) && state.childPid > 0 &&
        marker.pid === state.childPid &&
        current.childPid === state.childPid && current.supervisorPid === state.supervisorPid &&
        current.startedAt === state.startedAt &&
        Number.isFinite(state.startedAt) && Number.isFinite(marker.readyAt) &&
        marker.readyAt >= state.startedAt &&
        typeof marker.release === 'string' && marker.release.length > 0 &&
        marker.release === boot.active &&
        ['waiting', 'attaching', 'attached'].includes(marker.phase);
      if (ready) readyRelease = marker.release;
    } catch { /* Missing, malformed, or legacy readiness marker: not ready. */ }
    const supervisorAlive = isAlive(state.supervisorPid);
    const childAlive = isAlive(state.childPid);
    ready = ready && supervisorAlive && childAlive;
    return { ...state, supervisorAlive, childAlive, running: supervisorAlive || childAlive,
      ready, readyRelease:ready ? readyRelease : null };
  } catch {
    return { supervisorPid: null, childPid: null, supervisorAlive: false, childAlive: false,
      running: false, ready: false, readyRelease: null };
  }
}

export function isWindowsDaemonReady(state, expectedRelease) {
  return typeof expectedRelease === 'string' && expectedRelease.length > 0 &&
    state?.ready === true && state.supervisorAlive === true && state.childAlive === true &&
    state.readyRelease === expectedRelease;
}

export async function waitForWindowsDaemonReady(runtimeRoot, {
  expectedRelease,
  startedAfter = 0,
  supervisorPid,
  readStateImpl = readWindowsSupervisorState,
  delayImpl = delay,
  checkSpawn = () => {},
  attempts = 300
} = {}) {
  const matches = state => isWindowsDaemonReady(state, expectedRelease) &&
    Number.isFinite(state.startedAt) && state.startedAt >= startedAfter &&
    (supervisorPid == null || state.supervisorPid === supervisorPid);
  let state;
  for (let i = 0; i < attempts; i++) {
    checkSpawn();
    state = await readStateImpl(runtimeRoot);
    if (matches(state)) return state;
    await delayImpl(150);
  }
  checkSpawn();
  state = await readStateImpl(runtimeRoot);
  // Preserve liveness diagnostics but do not let a different or stale worker
  // satisfy the transaction's readiness check.
  return matches(state) ? state : { ...state, ready:false, readyRelease:null };
}

export async function stopWindowsSupervisor(runtimeRoot, timeoutMs = 6000, options = {}) {
  const {
    execFileImpl = execFileAsync,
    isAliveImpl = isProcessAlive,
    delayImpl = delay,
    findRuntimePidsImpl = process.platform === 'win32' ? findWindowsRuntimePids : async () => []
  } = options;
  const stopFile = path.join(runtimeRoot, 'stop.signal');
  await mkdir(runtimeRoot, { recursive: true }).catch(() => {});
  await writeFile(stopFile, String(Date.now()), 'utf8').catch(() => {});

  // A previous login's supervisor.pid can now refer to an unrelated
  // Windows process. Only matching Node runtime commands may be stopped.
  const discovered = await findRuntimePidsImpl(runtimeRoot);
  const pidSet = new Set(discovered
    .filter(pid => Number.isInteger(pid) && pid > 0 && pid !== process.pid));
  const pids = [...pidSet];

  const graceDeadline = Date.now() + Math.min(2000, timeoutMs);
  while (Date.now() < graceDeadline) {
    if (pids.every(pid => !isAliveImpl(pid))) break;
    await delayImpl(150);
  }

  for (const pid of pids) {
    if (isAliveImpl(pid) && (await findRuntimePidsImpl(runtimeRoot)).includes(pid)) {
      await execFileImpl('taskkill.exe', ['/PID', String(pid), '/T', '/F'], { windowsHide: true }).catch(() => {});
    }
  }

  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (pids.every(pid => !isAliveImpl(pid))) break;
    await delayImpl(150);
  }

  const stillAlive = pids.some(pid => isAliveImpl(pid));
  if (!stillAlive) {
    await rm(path.join(runtimeRoot, 'supervisor.pid'), { force: true }).catch(() => {});
    await rm(path.join(runtimeRoot, 'supervisor.lock'), { force: true }).catch(() => {});
    await rm(path.join(runtimeRoot, 'daemon-ready.json'), { force: true }).catch(() => {});
    await rm(stopFile, { force: true }).catch(() => {});
  }
  return !stillAlive;
}

const SET_RUN_ENTRY_SCRIPT = `
$ErrorActionPreference = 'Stop'
$key = 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run'
if (-not (Test-Path $key)) { New-Item -Path $key -Force | Out-Null }
Set-ItemProperty -Path $key -Name $env:PT_RUN_NAME -Value $env:PT_RUN_CMD -Type String
`;

const REMOVE_RUN_ENTRY_SCRIPT = `
$ErrorActionPreference = 'Stop'
$key = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('Software\\Microsoft\\Windows\\CurrentVersion\\Run', $true)
if ($null -eq $key) { exit 0 }
try {
  # DeleteValue(..., false) treats a missing value as success, not an access error.
  $key.DeleteValue($env:PT_RUN_NAME, $false)
} finally {
  $key.Dispose()
}
exit 0
`;

const QUERY_RUN_ENTRY_SCRIPT = `
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$ErrorActionPreference = 'Stop'
$key = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('Software\\Microsoft\\Windows\\CurrentVersion\\Run', $false)
if ($null -eq $key) { exit 0 }
try {
  $command = $key.GetValue($env:PT_RUN_NAME, $null, [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames)
  if ($null -ne $command) {
    # The installer writes REG_SZ; do not silently coerce unsupported values.
    if ($key.GetValueKind($env:PT_RUN_NAME) -ne [Microsoft.Win32.RegistryValueKind]::String -or $command -isnot [string] -or $command.Length -eq 0) {
      throw 'Unexpected or empty autostart registry value; refusing to overwrite it'
    }
    [Console]::Out.Write($command)
  }
} finally {
  $key.Dispose()
}
exit 0
`;

export async function registerWindowsAutostart({
  name = WIN32_AUTOSTART_NAME,
  startScriptPath,
  nodePath,
  supervisorPath,
  daemonArgs = [],
  removeLegacyTask = true
}) {
  await mkdir(path.dirname(startScriptPath), { recursive: true });
  const scriptContent = buildWindowsStartScript({ nodePath, supervisorPath, daemonArgs });
  await writeFile(startScriptPath, encodeUtf8WithBom(scriptContent));
  const command = buildWindowsAutostartCommand(startScriptPath);
  await setWindowsAutostartCommand(name, command);
  const registered = await readWindowsAutostartSnapshot(name);
  if (registered.command !== command) throw Error('开机自启注册表值验证失败');
  if (removeLegacyTask) await removeLegacyWindowsAutostartTask(name);
  return { key: WIN32_RUN_REG_KEY, name, command };
}

export async function unregisterWindowsAutostart(name = WIN32_AUTOSTART_NAME) {
  await runPowerShell(REMOVE_RUN_ENTRY_SCRIPT, { PT_RUN_NAME: name }).catch(() => {});
  await execFileAsync('schtasks.exe', ['/Delete', '/TN', name, '/F'], { windowsHide: true }).catch(() => {});
}

export async function readWindowsAutostartSnapshot(name = WIN32_AUTOSTART_NAME) {
  const stdout = await runPowerShell(QUERY_RUN_ENTRY_SCRIPT, { PT_RUN_NAME: name });
  const command = String(stdout ?? '');
  return { registered: command.length > 0, command };
}

export async function queryWindowsAutostart(name = WIN32_AUTOSTART_NAME) {
  try {
    return await readWindowsAutostartSnapshot(name);
  } catch {
    return { registered: false, command: '' };
  }
}

async function setWindowsAutostartCommand(name, command) {
  await runPowerShell(SET_RUN_ENTRY_SCRIPT, {
    PT_RUN_NAME: name,
    PT_RUN_CMD: command
  });
}

export async function restoreWindowsAutostart(name = WIN32_AUTOSTART_NAME, previous = {}) {
  const command = previous?.registered ? String(previous.command ?? '') : '';
  if (previous?.registered && !command) throw Error('缺少原开机自启命令，无法安全恢复');
  if (command) await setWindowsAutostartCommand(name, command);
  else await runPowerShell(REMOVE_RUN_ENTRY_SCRIPT, { PT_RUN_NAME: name });
  const restored = await readWindowsAutostartSnapshot(name);
  if (restored.command !== command) throw Error('开机自启注册表值恢复校验失败');
  return restored;
}

export async function removeLegacyWindowsAutostartTask(name = WIN32_AUTOSTART_NAME) {
  await execFileAsync('schtasks.exe', ['/Delete', '/TN', name, '/F'], { windowsHide:true }).catch(() => {});
}

export async function startWindowsAutostartScript(options = {}) {
  const {
    startScriptPath,
    runtimeRoot,
    expectedRelease,
    execFileImpl = execFileAsync,
    readStateImpl = readWindowsSupervisorState,
    delayImpl = delay,
    clearReadyImpl = root => rm(path.join(root, 'daemon-ready.json'), { force:true }),
    now = Date.now,
    attempts = 300
  } = options;
  if (!startScriptPath || !runtimeRoot) throw Error('缺少旧版启动脚本或运行目录');
  await clearReadyImpl(runtimeRoot);
  const startedAfter = now();
  await execFileImpl('powershell.exe', [
    '-NoProfile','-NonInteractive','-NoLogo','-ExecutionPolicy','Bypass','-File',startScriptPath
  ], { timeout:15000, maxBuffer:4 * 1024 * 1024, windowsHide:true });
  return waitForWindowsDaemonReady(runtimeRoot, {
    expectedRelease, startedAfter, readStateImpl, delayImpl, attempts
  });
}

export async function startWindowsSupervisor({
  nodePath,
  supervisorPath,
  daemonArgs = [],
  runtimeRoot,
  expectedRelease
}) {
  await rm(path.join(runtimeRoot, 'stop.signal'), { force: true }).catch(() => {});
  await rm(path.join(runtimeRoot, 'daemon-ready.json'), { force: true });
  const startedAfter = Date.now();
  const child = spawn(nodePath, [supervisorPath, ...daemonArgs], {
    cwd: runtimeRoot,
    detached: true,
    stdio: 'ignore',
    windowsHide: true
  });
  let spawnError;
  child.once('error', error => { spawnError = error; });
  child.unref();

  return waitForWindowsDaemonReady(runtimeRoot, {
    expectedRelease, startedAfter, supervisorPid:child.pid,
    checkSpawn:() => {
      if (spawnError) throw Error('Windows 后台守护启动失败：' + spawnError.message);
    }
  });
}
