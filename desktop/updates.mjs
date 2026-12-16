import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { maxBytes, newer, stage, verifyRelease } from './release-format.mjs';

const repository = 'yapengfan/codex-powertools';
const releases = 'https://github.com/' + repository + '/releases';
const minute = 60_000;
const activeInterval = 15 * minute;
const idleInterval = 24 * 60 * minute;

async function get(url, limit, optional = false) {
  const response = await fetch(url, { signal: AbortSignal.timeout(60000) });
  if (optional && response.status === 404) return null;
  if (!response.ok) throw Error('更新服务返回 HTTP ' + response.status);
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > limit) throw Error('更新文件超过大小限制');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

function parseNotes(body) {
  if (typeof body !== 'string' || !body.trim()) return;
  const sections = {};
  let locale;
  let fence;
  for (const line of body.split(/\r?\n/)) {
    const marker = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1];
    const heading = !fence && /^##\s+(中文更新说明|English Release Notes)\s*$/i.exec(line);
    if (heading) {
      locale = heading[1] === '中文更新说明' ? 'zh-CN' : 'en';
      sections[locale] ??= [];
      continue;
    }
    if (locale) sections[locale].push(line);
    if (marker && !fence) fence = marker;
    else if (marker && marker.startsWith(fence) && line.trim() === marker) fence = undefined;
  }
  if (!Object.keys(sections).length) return { default: body.trim() };
  return Object.fromEntries(Object.entries(sections).map(([key, lines]) =>
    [key, lines.join('\n').trim().replace(/(?:^|\n)(?:---|\* \* \*)$/, '').trim()]));
}

export function createUpdates({ root, store, version, restart, download = get, now = Date.now }) {
  // Never reuse a previous publisher's staged package or cached notes.
  if (store.read().updateRepository !== repository) {
    store.save({ updateRepository:repository, staged:null, available:null, deferred:false,
      currentNotes:null, lastCheck:0, lastCheckPid:null });
  }
  const initial = store.read();
  let candidate = initial.available && newer(initial.available.version, version) ? initial.available : undefined;
  let busy = false;
  let message = initial.notice || (initial.staged ? '更新已就绪' : candidate ? '有新版本可用' : '');
  let messageKey = initial.notice ? undefined : (initial.staged ? 'ready' : candidate ? 'available' : undefined);
  let pid;
  // A daemon reload can reattach to the same Codex process.
  let checkedPid = initial.lastCheckPid;
  const idleStart = now() + 30_000;
  let failedAt;
  let notesRetryAt = 0;
  let loadingNotes = false;

  async function releaseNotes(target) {
    const tag = 'v' + target;
    const metadata = JSON.parse(await download('https://api.github.com/repos/' + repository + '/releases/tags/' + tag, 512 * 1024));
    if (metadata.tag_name === tag) return parseNotes(metadata.body);
  }

  async function loadCurrentNotes() {
    loadingNotes = true;
    try {
      const localizedNotes = await releaseNotes(version);
      if (localizedNotes) store.save({ currentNotes: { version, localizedNotes } });
    } catch { /* Notes are optional and must not block update actions. */ }
    finally {
      loadingNotes = false;
      notesRetryAt = now() + activeInterval;
    }
  }

  function setStatus(text, key) {
    message = text;
    messageKey = key;
  }

  async function check() {
    // Capture before awaiting I/O so a launch during a check still gets its own check.
    const launchPid = pid;
    if (launchPid) checkedPid = launchPid;
    setStatus('正在检查更新…', 'checking');
    const bytes = await download(releases + '/latest/download/release.json', 65536, true);
    let nextCandidate;
    if (bytes) {
      const keyPath = path.join(root, 'release.pub');
      let key;
      try { key = await readFile(keyPath); }
      catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }
      // Pre-release source installs bootstrap the key from the maintainer's repository.
      const trustedKey = key ?? await download('https://raw.githubusercontent.com/' + repository + '/HEAD/release.pub', 4096);
      const release = verifyRelease(JSON.parse(bytes), trustedKey);
      if (!key) await writeFile(keyPath, trustedKey, { flag: 'wx' });
      if (newer(release.version, version)) {
        const localizedNotes = candidate?.version === release.version ? candidate.localizedNotes : undefined;
        nextCandidate = { ...release, localizedNotes };
      } else if (release.version === version && release.notes && store.read().currentNotes?.version !== version) {
        store.save({ currentNotes: { version, notes: release.notes } });
      }
    }
    // Show the verified release even while optional release notes are pending.
    candidate = nextCandidate;
    if (candidate) {
      setStatus('有新版本可用', 'available');
      try {
        candidate.localizedNotes = await releaseNotes(candidate.version) ?? candidate.localizedNotes;
      } catch { /* Keep the signed summary available when GitHub is unreachable. */ }
    } else if (bytes) setStatus('已是最新版本', 'upToDate');
    else setStatus('暂无公开更新', 'noReleases');
    store.save({ lastCheck: now(), lastCheckPid: launchPid ?? null, available: candidate ?? null });
    failedAt = undefined;
    if (candidate && !store.read().deferred && store.read().auto !== false && store.read().staged?.version !== candidate.version) await fetchPackage();
  }
  async function fetchPackage() {
    const release = candidate;
    setStatus('正在下载并校验…', 'downloading');
    const bytes = await download(releases + '/download/v' + release.version + '/powertools.json', Math.min(maxBytes, release.bytes));
    const active = await stage(root, bytes, release);
    store.save({ staged: { ...release, active }, deferred: false });
    setStatus('更新已就绪', 'ready');
  }
  function apply(restartPid = null) {
    const { staged, active } = store.read();
    store.save({ active: staged.active, previous: active, started: false, staged: null, available: null,
      currentNotes: { version: staged.version, notes: staged.notes, localizedNotes: staged.localizedNotes },
      deferred: false, restartPid, notice: '正在验证新版挂载' });
    restart();
  }
  function snapshot() {
    const s = store.read();
    const release = !s.deferred && candidate && (!s.staged || newer(candidate.version, s.staged.version)) ? candidate : s.staged;
    const notesSource = release ?? (s.currentNotes?.version === version ? s.currentNotes : undefined);
    const ready = release && release === s.staged;
    const activeKey = s.previous ? 'validating' : messageKey;
    return { version, auto: s.auto !== false, busy, message: s.previous ? '等待新版挂载验证' : message,
      ...(activeKey ? { messageKey: activeKey } : {}),
      target: release?.version, size: release?.bytes, activation: release?.activation,
      notes: notesSource?.notes, loadingNotes: !release && loadingNotes,
      localizedNotes: candidate && candidate.version === release?.version
        ? candidate.localizedNotes ?? release.localizedNotes : notesSource?.localizedNotes,
      ready: Boolean(ready), deferred: Boolean(s.deferred), trial: Boolean(s.previous) };
  }
  async function action(command, target) {
    if (busy || store.read().previous) return;
    busy = true;
    try {
      const s = snapshot();
      if (command === 'check') await check();
      else if (command === 'auto' || command === 'ask') {
        store.save({ auto: command === 'auto' });
        if (command === 'auto' && candidate && !s.ready) await fetchPackage();
      } else if (target && target === s.target) {
        if (command === 'update' && candidate && !s.ready && s.activation === 'reload') {
          await fetchPackage();
          apply();
        }
        if (command === 'download' && candidate && !s.ready) await fetchPackage();
        if (command === 'apply' && s.ready && s.activation === 'reload') apply();
        if (command === 'defer' && s.ready && s.activation === 'restart') {
          store.save({ deferred: true });
          setStatus('退出 Codex 后将应用更新', 'deferred');
        }
        if (command === 'restart' && s.ready && s.activation === 'restart' && pid) apply(pid);
      }
    } catch (error) {
      setStatus(error.message, undefined);
      console.error('软件更新：' + message);
      failedAt = now();
    } finally { busy = false; }
  }
  function tick(decision) {
    pid = decision.action === 'attach' ? decision.pid : null;
    if (decision.action === 'idle') checkedPid = undefined;
    const state = store.read();
    if (busy || state.previous) return;
    if (decision.action === 'idle' && state.deferred && state.staged) return apply();
    const attached = decision.action === 'attach';
    const time = now();
    if (!attached && time < idleStart) return;
    const last = failedAt ?? (state.lastCheck || undefined);
    const interval = failedAt === undefined
      ? (attached ? activeInterval : idleInterval)
      : (attached ? 5 * minute : 60 * minute);
    if ((attached && pid !== checkedPid) || last === undefined || last > time || time - last >= interval) return action('check');
    if (attached && !candidate && !state.staged && !loadingNotes && time >= notesRetryAt &&
        (state.currentNotes?.version !== version || !state.currentNotes.localizedNotes)) return loadCurrentNotes();
  }
  return { snapshot, action, tick, applied() { setStatus('更新已应用', 'applied'); } };
}
