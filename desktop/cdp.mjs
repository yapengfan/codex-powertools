import { readdir, readFile, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';

function formatEvalError(reply) {
  const detail = reply.error?.message
    || reply.result?.exceptionDetails?.exception?.description
    || reply.result?.exceptionDetails?.text;
  return detail ? '页面脚本执行失败：' + detail : '页面脚本执行失败';
}

async function updatePage(url, command) {
  const socket = new WebSocket(url);
  let timer;
  try {
    return await new Promise((resolve, reject) => {
      timer = setTimeout(() => reject(Error('页面调试连接超时')), 5000);
      socket.onclose = () => reject(Error('页面已关闭'));
      socket.onerror = () => reject(Error('无法连接页面调试端点'));
      socket.onopen = () => {
        try { socket.send(command); }
        catch (err) { reject(err); }
      };
      socket.onmessage = ({ data }) => {
        let reply;
        try { reply = JSON.parse(data); }
        catch { reject(Error('无法解析页面调试响应')); return; }
        if (reply?.id !== 1) return;
        if (reply.error || reply.result?.exceptionDetails) reject(Error(formatEvalError(reply)));
        else if (reply.result?.result?.value == null) reject(Error('页面未返回结果'));
        else resolve(reply.result.result.value);
      };
    });
  } finally {
    clearTimeout(timer);
    socket.close();
  }
}

async function windowsActivePortCandidates(homeDir, env) {
  const appData = env.APPDATA || path.join(homeDir, 'AppData', 'Roaming');
  const localAppData = env.LOCALAPPDATA || path.join(homeDir, 'AppData', 'Local');
  const candidates = [
    path.join(appData, 'Codex', 'web', 'Codex', 'DevToolsActivePort'),
    path.join(appData, 'Codex', 'web', 'chatgpt-desktop', 'DevToolsActivePort'),
    path.join(appData, 'Codex', 'DevToolsActivePort'),
    path.join(appData, 'ChatGPT', 'web', 'chatgpt-desktop', 'DevToolsActivePort'),
    path.join(appData, 'ChatGPT', 'DevToolsActivePort'),
    path.join(appData, 'OpenAI', 'Codex', 'DevToolsActivePort'),
    path.join(localAppData, 'Codex', 'web', 'Codex', 'DevToolsActivePort'),
    path.join(localAppData, 'Codex', 'web', 'chatgpt-desktop', 'DevToolsActivePort'),
    path.join(localAppData, 'Codex', 'DevToolsActivePort'),
    path.join(localAppData, 'ChatGPT', 'web', 'chatgpt-desktop', 'DevToolsActivePort'),
    path.join(localAppData, 'ChatGPT', 'DevToolsActivePort'),
    path.join(localAppData, 'OpenAI', 'Codex', 'DevToolsActivePort'),
    path.join(localAppData, 'OpenAI', 'ChatGPT', 'DevToolsActivePort')
  ];

  // MSIX / Store packaged apps redirect Roaming/Local AppData under LocalCache inside Packages.
  const packagesRoot = path.join(localAppData, 'Packages');
  try {
    const entries = await readdir(packagesRoot, { withFileTypes: true });
    const packageDirs = entries
      .filter(entry => entry.isDirectory() && /^OpenAI\.(?:Codex|ChatGPT)/i.test(entry.name))
      .map(entry => entry.name)
      .sort((a, b) => {
        const aCodex = /^OpenAI\.Codex/i.test(a) ? 0 : 1;
        const bCodex = /^OpenAI\.Codex/i.test(b) ? 0 : 1;
        return aCodex - bCodex || a.localeCompare(b);
      });
    for (const dirName of packageDirs) {
      const pkgDir = path.join(packagesRoot, dirName);
      candidates.push(
        path.join(pkgDir, 'LocalCache', 'Roaming', 'Codex', 'web', 'Codex', 'DevToolsActivePort'),
        path.join(pkgDir, 'LocalCache', 'Roaming', 'Codex', 'web', 'chatgpt-desktop', 'DevToolsActivePort'),
        path.join(pkgDir, 'LocalCache', 'Roaming', 'Codex', 'DevToolsActivePort'),
        path.join(pkgDir, 'LocalCache', 'Roaming', 'ChatGPT', 'web', 'chatgpt-desktop', 'DevToolsActivePort'),
        path.join(pkgDir, 'LocalCache', 'Roaming', 'ChatGPT', 'DevToolsActivePort'),
        path.join(pkgDir, 'LocalCache', 'Roaming', 'OpenAI', 'Codex', 'DevToolsActivePort'),
        path.join(pkgDir, 'LocalCache', 'Local', 'Codex', 'web', 'Codex', 'DevToolsActivePort'),
        path.join(pkgDir, 'LocalCache', 'Local', 'Codex', 'web', 'chatgpt-desktop', 'DevToolsActivePort'),
        path.join(pkgDir, 'LocalCache', 'Local', 'Codex', 'DevToolsActivePort'),
        path.join(pkgDir, 'LocalCache', 'Local', 'ChatGPT', 'web', 'chatgpt-desktop', 'DevToolsActivePort'),
        path.join(pkgDir, 'LocalCache', 'Local', 'ChatGPT', 'DevToolsActivePort'),
        path.join(pkgDir, 'LocalCache', 'Local', 'OpenAI', 'Codex', 'DevToolsActivePort'),
        path.join(pkgDir, 'LocalState', 'Codex', 'web', 'Codex', 'DevToolsActivePort'),
        path.join(pkgDir, 'LocalState', 'Codex', 'web', 'chatgpt-desktop', 'DevToolsActivePort'),
        path.join(pkgDir, 'LocalState', 'Codex', 'DevToolsActivePort'),
        path.join(pkgDir, 'LocalState', 'DevToolsActivePort')
      );
    }
  } catch {}

  return candidates;
}

export async function activePortCandidates(homeDir = homedir(), {
  platform = process.platform,
  env = process.env
} = {}) {
  if (platform === 'win32') {
    return windowsActivePortCandidates(homeDir, env);
  }
  if (platform === 'darwin') {
    return [
      path.join(homeDir, 'Library/Application Support/Codex/DevToolsActivePort'),
      path.join(homeDir, 'Library/Application Support/ChatGPT/DevToolsActivePort')
    ];
  }
  const configHome = env.XDG_CONFIG_HOME || path.join(homeDir, '.config');
  return [
    path.join(configHome, 'Codex', 'DevToolsActivePort'),
    path.join(configHome, 'ChatGPT', 'DevToolsActivePort')
  ];
}

export async function readActivePorts(homeDir = homedir(), options = {}) {
  const candidates = await activePortCandidates(homeDir, options);
  const found = [];
  for (const [priority, file] of candidates.entries()) {
    try {
      const [content, info] = await Promise.all([readFile(file, 'utf8'), stat(file)]);
      const port = content.split(/\r?\n/)[0]?.trim();
      if (port && /^\d+$/.test(port) && Number(port) >= 1 && Number(port) <= 65535) {
        found.push({ port, mtimeMs: info.mtimeMs, priority });
      }
    } catch {}
  }
  found.sort((a, b) => b.mtimeMs - a.mtimeMs || a.priority - b.priority);
  return [...new Set(found.map(item => item.port))];
}

export async function readActivePort(homeDir = homedir(), options = {}) {
  return (await readActivePorts(homeDir, options))[0];
}

export async function listCodexTargets(port, fetchImpl = fetch) {
  if (!/^\d+$/.test(String(port)) || Number(port) < 1 || Number(port) > 65535) throw Error('无效的端口');
  const host = '127.0.0.1:' + Number(port);
  const response = await fetchImpl('http://' + host + '/json/list', { redirect: 'error', signal: AbortSignal.timeout(4000) });
  if (!response.ok) throw Error('无法枚举桌面页面');
  const pages = await response.json();
  if (!Array.isArray(pages)) throw Error('无法枚举桌面页面');
  const targets = pages.filter(t => t && t.type === 'page'
    && typeof t.url === 'string' && t.url.startsWith('app://-/')
    && typeof t.webSocketDebuggerUrl === 'string');
  return { host, targets };
}

export async function resolveCodexEndpoint(port, {
  homeDir = homedir(),
  fetchImpl = fetch,
  platform = process.platform,
  env = process.env
} = {}) {
  const ports = port === undefined ? await readActivePorts(homeDir, { platform, env }) : [port];
  if (!ports.length) throw Error('没有找到默认配置的 CDP 端口。启动调试实例或用 --port 指定其端口。');
  let lastError;
  for (const candidate of ports) {
    try {
      const { host, targets } = await listCodexTargets(candidate, fetchImpl);
      if (targets.length) return { port: String(Number(candidate)), host, targets };
      lastError = Error('没有找到 Codex 桌面页面');
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError;
}

export async function runOnCodexPages(port, pageFunction, argument, rendererHelpers = []) {
  const { host, targets } = await resolveCodexEndpoint(port);
  const args = [JSON.stringify(argument), ...rendererHelpers.map(fn => fn.toString())];
  const expression = '(' + pageFunction.toString() + ')(' + args.join(',') + ')';
  const command = JSON.stringify({
    id: 1, method: 'Runtime.evaluate', params: { expression, returnByValue: true }
  });
  // A window may disappear between /json/list and evaluation. Dispatch to
  // every validated page now and retry unavailable pages on the next poll.
  const results = await Promise.allSettled(targets.map(async target => {
    const url = new URL(target.webSocketDebuggerUrl);
    if (url.protocol !== 'ws:' || url.host !== host || !url.pathname.startsWith('/devtools/page/')) throw Error('页面端点不匹配');
    return updatePage(url.href, command);
  }));
  const successful = results.filter(result => result.status === 'fulfilled');
  if (!successful.length) throw results[0].reason;
  return successful.map(result => result.value);
}
