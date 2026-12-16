// This file also runs stand-alone from Application Support. Keep its boot protocol stable.
import { randomUUID } from 'node:crypto';
import { readFileSync, realpathSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

export function writeJson(file, value) {
  const tmp = file + '.' + randomUUID();
  writeFileSync(tmp, JSON.stringify(value), { mode: 0o600 });
  renameSync(tmp, file);
}

export function bootStore(root) {
  const file = path.join(root, 'boot.json');
  const read = () => JSON.parse(readFileSync(file, 'utf8'));
  const save = patch => writeJson(file, { ...read(), ...patch });
  function recover(reason) {
    const state = read();
    if (!state.previous) return;
    save({ active: state.previous, previous: null, started: false, restartPid: null,
      notice: '更新失败，已恢复上一版本：' + reason });
  }
  function begin() {
    if (read().previous && read().started) recover('新版在验证完成前退出');
    if (read().previous) save({ started: true });
    return read();
  }
  return { read, save, begin, recover };
}

async function main() {
  const root = path.dirname(fileURLToPath(import.meta.url));
  const store = bootStore(root);
  const state = store.begin();
  let watchdog;
  let validating = Boolean(state.previous);
  let stopping = false;
  process.once('SIGTERM', () => { stopping = true; });
  process.once('SIGINT', () => { stopping = true; });
  function failed(reason) {
    store.recover(reason);
    console.error(reason);
    process.exit(1);
  }
  function deadline(ms) {
    clearTimeout(watchdog);
    watchdog = setTimeout(() => failed('新版启动或挂载超时'), ms);
  }
  if (state.previous) deadline(60000);
  let readinessPublished = false;
  const health = phase => {
    // The worker has initialized and reached its actual polling loop. Waiting
    // for a desktop window is a valid daemon state, not a UI attachment claim.
    if (process.platform === 'win32' && !readinessPublished &&
        ['waiting', 'attaching', 'attached'].includes(phase)) {
      writeJson(path.join(root, 'daemon-ready.json'), {
        pid: process.pid, release: state.active, readyAt: Date.now(), phase
      });
      readinessPublished = true;
    }
    if (!validating) return;
    if (phase === 'attached') {
      clearTimeout(watchdog);
      validating = false;
      store.save({ previous: null, started: false, restartPid: null, notice: '更新已应用' });
    } else if (phase === 'waiting') {
      clearTimeout(watchdog);
      watchdog = undefined;
    } else if (phase === 'attaching' && !watchdog) deadline(60000);
  };
  try {
    const worker = pathToFileURL(path.join(root, 'versions', state.active, 'desktop/managed.mjs'));
    const { start } = await import(worker.href);
    await start({ root, store, health });
    // A graceful service shutdown while waiting for a window can resume its trial.
    clearTimeout(watchdog);
    if (validating) {
      if (!stopping) throw Error('新版在验证完成前停止');
      store.save({ started: false });
    }
  } catch (error) {
    failed(error.message);
  }
}

function sameFile(a, b) {
  try {
    const left = realpathSync(a);
    const right = realpathSync(b);
    return process.platform === 'win32' ? left.toLowerCase() === right.toLowerCase() : left === right;
  } catch {
    return false;
  }
}

if (process.argv[1] && sameFile(process.argv[1], fileURLToPath(import.meta.url))) await main();
