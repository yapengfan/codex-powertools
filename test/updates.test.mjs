import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { generateKeyPairSync, sign } from 'node:crypto';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import test from 'node:test';
import { prepareInstall } from '../desktop/agent.mjs';
import { bootStore } from '../desktop/launcher.mjs';
import { digest, pack, readBuildInfo, stage, verifyRelease } from '../desktop/release-format.mjs';
import { createUpdates } from '../desktop/updates.mjs';

const exec = promisify(execFile);
const repo = fileURLToPath(new URL('../', import.meta.url));
const keys = generateKeyPairSync('ed25519');
const publicKey = keys.publicKey.export({ format: 'pem', type: 'spki' });

async function fixture(t, { onNotes, activation = 'reload', worker = "export async function start({health}) { health('attached'); }" } = {}) {
  const root = await mkdtemp(path.join(tmpdir(), 'powertools-update-test-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await (await prepareInstall(root, repo))();
  const store = bootStore(root);
  await rm(path.join(root, 'release.pub'), { force: true });
  const original = store.read().active;
  const version = JSON.parse(await readFile(path.join(repo, 'package.json'))).version;
  const target = version.split('.').map((n, i) => i === 2 ? Number(n) + 1 : n).join('.');
  const pkg = Buffer.from(JSON.stringify({ 'package.json': JSON.stringify({ version: target }), 'desktop/managed.mjs': worker }));
  const metadata = { format: 1, version: target, activation, notes: '测试更新', sha256: digest(pkg), bytes: pkg.length, minNode: '22.0.0' };
  const manifest = JSON.stringify(metadata);
  const envelope = { manifest, signature: sign(null, Buffer.from(manifest), keys.privateKey).toString('base64') };
  let restarts = 0;
  let payload = pkg;
  let now = 100000000;
  const addresses = [];
  const download = async url => {
    addresses.push(url);
    if (url.includes('/releases/tags/')) await onNotes?.();
    if (url.endsWith('/release.pub')) return publicKey;
    if (url.endsWith('/release.json')) return Buffer.from(JSON.stringify(envelope));
    if (url.endsWith('/releases/tags/v' + version)) return Buffer.from(JSON.stringify({
      tag_name: 'v' + version, body: '当前版本说明'
    }));
    if (url.endsWith('/releases/tags/v' + target)) return Buffer.from(JSON.stringify({
      tag_name: 'v' + target, body: '## 中文更新说明\n更新内容\n---\n## English Release Notes\nChanges'
    }));
    assert.ok(url.endsWith('/v' + target + '/powertools.json'));
    return payload;
  };
  const make = () => createUpdates({ root, store, version, download, now: () => now, restart: () => { restarts++; } });
  return { root, store, original, target, metadata, envelope, pkg, addresses, make, updates: make(),
    get restarts() { return restarts; }, corrupt() { payload = Buffer.from('bad'); }, advance(ms = 31000) { now += ms; },
    launch: () => exec(process.execPath, [path.join(root, 'launcher.mjs')]) };
}

test('current notes load independently, survive relaunch and switch to the target on update', async t => {
  const f = await fixture(t);
  const attach = { action: 'attach', pid: 42 };
  f.store.save({ lastCheck: 100000000, lastCheckPid: attach.pid });
  f.updates = f.make();
  const loading = f.updates.tick(attach);
  assert.equal(f.updates.snapshot().loadingNotes, true);
  assert.equal(f.updates.snapshot().busy, false);
  await loading;
  const resumed = f.make();
  await resumed.tick(attach);
  assert.equal(f.addresses.length, 1);
  assert.equal(resumed.snapshot().localizedNotes.default, '当前版本说明');
  await resumed.action('check');
  assert.equal(resumed.snapshot().localizedNotes['zh-CN'], '更新内容');
  await resumed.action('apply', f.target);
  const updated = createUpdates({ store: f.store, version: f.target });
  assert.equal(updated.snapshot().target, undefined);
  assert.equal(updated.snapshot().localizedNotes.en, 'Changes');
  assert.equal(f.make().snapshot().localizedNotes, undefined);
});

test('attached checks survive daemon reloads and refresh after 15 minutes', async t => {
  const f = await fixture(t);
  const attach = { action: 'attach', pid: 42 };
  await f.updates.action('ask');
  const initial = f.updates.tick(attach);
  assert.equal(f.updates.snapshot().busy, true);
  await initial;
  assert.equal(f.updates.snapshot().target, f.target);
  const resumed = f.make();
  f.advance(15 * 60_000 - 1);
  resumed.tick(attach);
  assert.equal(resumed.snapshot().busy, false);
  f.advance(1);
  const refresh = resumed.tick(attach);
  assert.equal(resumed.snapshot().busy, true);
  await refresh;
});

test('each new Codex launch checks once even during the normal refresh interval', async t => {
  const f = await fixture(t);
  const attach = { action: 'attach', pid: 42 };
  const checks = () => f.addresses.filter(url => url.endsWith('/release.json')).length;
  await f.updates.action('ask');
  await f.updates.action('check');
  const first = f.updates.tick(attach);
  f.updates.tick(attach);
  await first;
  await f.updates.tick(attach);
  assert.equal(checks(), 2);
  await f.updates.tick({ ...attach, pid: 43 });
  assert.equal(checks(), 3);
  await f.updates.tick({ action: 'idle' });
  await f.updates.tick({ ...attach, pid: 43 });
  assert.equal(checks(), 4);
});

test('verified target is visible before notes arrive and survives a failed signature check', async t => {
  let pending;
  const f = await fixture(t, { onNotes: () => { pending = f.updates.snapshot(); } });
  await f.updates.action('ask');
  const attach = { action: 'attach', pid: 42 };
  await f.updates.tick(attach);
  assert.equal(pending.target, f.target);
  assert.equal(pending.notes, f.metadata.notes);
  f.envelope.manifest += ' ';
  await f.updates.action('check');
  assert.equal(f.updates.snapshot().target, f.target);
  f.advance(5 * 60_000 - 1);
  f.updates.tick(attach);
  assert.equal(f.updates.snapshot().busy, false);
  f.advance(1);
  const retry = f.updates.tick(attach);
  assert.equal(f.updates.snapshot().busy, true);
  await retry;
});

test('signed release downloads in background, waits for apply and commits after a healthy boot', async t => {
  const f = await fixture(t);
  f.advance();
  await f.updates.tick({ action: 'idle' });
  assert.equal(f.updates.snapshot().ready, true);
  assert.equal(f.store.read().active, f.original);
  assert.equal(f.restarts, 0);
  const resumed = f.make();
  await resumed.action('apply', 'unrelated');
  assert.equal(f.restarts, 0);
  await resumed.action('apply', f.target);
  assert.equal(f.store.read().previous, f.original);
  await f.launch();
  assert.equal(f.store.read().previous, null);
  assert.equal(f.store.read().notice, '更新已应用');
});

test('ask first persists and deferred restart waits until Codex exits', async t => {
  const f = await fixture(t, { activation: 'restart' });
  await f.updates.action('ask');
  const updates = f.make();
  await updates.action('check');
  assert.equal(updates.snapshot().ready, false);
  assert.equal(f.addresses.length, 3);
  assert.deepEqual(updates.snapshot().localizedNotes, { 'zh-CN': '更新内容', en: 'Changes' });
  await updates.action('download', f.target);
  await updates.action('apply', f.target);
  assert.equal(f.restarts, 0);
  await updates.action('defer', f.target);
  const resumed = f.make();
  await resumed.tick({ action: 'attach', pid: 99 });
  assert.equal(f.restarts, 0);
  resumed.tick({ action: 'idle' });
  assert.equal(f.restarts, 1);
  assert.equal(f.store.read().restartPid, null);
});

test('damaged download, tampered metadata, traversal and incompatible runtime are rejected', async t => {
  const f = await fixture(t);
  f.corrupt();
  await f.updates.action('check');
  assert.match(f.updates.snapshot().message, /校验失败/);
  assert.equal(f.store.read().active, f.original);
  assert.equal(f.updates.snapshot().ready, false);
  assert.throws(() => verifyRelease({ ...f.envelope, manifest: f.envelope.manifest + ' ' }, publicKey), /签名/);
  assert.throws(() => verifyRelease(f.envelope, publicKey, '20.0.0'), /Node/);
  const files = Buffer.from(JSON.stringify({ ...JSON.parse(f.pkg), 'desktop/../../escape': 'invalid' }));
  await assert.rejects(stage(f.root, files, { ...f.metadata, bytes: files.length, sha256: digest(files) }), /路径/);
});

test('failed trial boot rolls back through the installed launcher', async t => {
  const f = await fixture(t, { worker: "throw Error('startup failed')" });
  await f.updates.action('check');
  await f.updates.action('apply', f.target);
  await assert.rejects(f.launch(), /startup failed/);
  assert.equal(f.store.read().active, f.original);
  assert.match(f.store.read().notice, /已恢复/);
});

test('unexpected process termination rolls back on the next launch', async t => {
  const f = await fixture(t, { worker: 'export function start() { process.exit(23); }' });
  await f.updates.action('check');
  await f.updates.action('apply', f.target);
  await assert.rejects(f.launch(), { code: 23 });
  assert.equal(f.store.read().started, true);
  assert.equal(f.store.begin().active, f.original);
});

test('confirmed restart records only the currently attached PID', async t => {
  const f = await fixture(t, { activation: 'restart' });
  await f.updates.action('check');
  await f.updates.action('restart', f.target);
  assert.equal(f.restarts, 0);
  await f.updates.tick({ action: 'attach', pid: 100 });
  await f.updates.action('restart', f.target);
  assert.equal(f.store.read().restartPid, 100);
  assert.equal(f.restarts, 1);
});

test('release command builds verifiable assets', async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'powertools-pack-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const key = path.join(root, 'test-key');
  await writeFile(key, keys.privateKey.export({ format: 'pem', type: 'pkcs8' }), { mode: 0o600 });
  const out = path.join(root, 'dist');
  const source = path.join(root, 'source');
  await mkdir(source);
  for (const name of ['desktop', 'scripts', 'package.json']) {
    await cp(path.join(repo, name), path.join(source, name), { recursive: true });
  }
  await writeFile(path.join(source, 'release.pub'), publicKey);
  await exec(process.execPath, [path.join(source, 'scripts/release.mjs'), '--key', key, '--out', out]);
  const release = verifyRelease(JSON.parse(await readFile(path.join(out, 'release.json'))), publicKey);
  assert.equal(release.sha256, digest(await readFile(path.join(out, 'powertools.json'))));
});

test('pack embeds git commit build info and staged installs read it without .git', async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'powertools-build-info-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const packed = await pack(repo);
  const files = JSON.parse(packed);
  const embedded = JSON.parse(files['desktop/build-info.json']);
  assert.match(embedded.commit, /^[a-f0-9]{4,40}(?:-dirty)?$/i);
  const version = JSON.parse(files['package.json']).version;
  const dirName = await stage(root, packed, { version, bytes: packed.length, sha256: digest(packed) });
  const stagedInfo = await readBuildInfo(path.join(root, 'versions', dirName));
  assert.deepEqual(stagedInfo, { version, commit: embedded.commit });
});

test('one-click update only applies a verified reload package for the requested version', async t => {
  const f = await fixture(t);
  await f.updates.action('ask');
  await f.updates.action('check');
  await f.updates.action('update', 'unrelated');
  assert.equal(f.restarts, 0);
  await f.updates.action('update', f.target);
  assert.equal(f.restarts, 1);
  assert.equal(f.store.read().previous, f.original);
  const bad = await fixture(t);
  await bad.updates.action('ask');
  await bad.updates.action('check');
  bad.corrupt();
  await bad.updates.action('update', bad.target);
  assert.equal(bad.restarts, 0);
  assert.equal(bad.store.read().active, bad.original);
  const restart = await fixture(t, { activation: 'restart' });
  await restart.updates.action('ask');
  await restart.updates.action('check');
  await restart.updates.action('update', restart.target);
  assert.equal(restart.restarts, 0);
  assert.equal(restart.store.read().active, restart.original);
});

test('publisher switch clears old updates and fetches all assets from the fork', async t => {
  const f = await fixture(t);
  f.store.save({ updateRepository:'old/repo', currentNotes:{version:'0.5.1',notes:'old'},
    staged:{version:'99.0.0', active:'old'}, available:{version:'99.0.0'}, deferred:true });
  const updates = f.make();
  assert.equal(updates.snapshot().ready, false);
  assert.equal(updates.snapshot().target, undefined);
  assert.equal(f.store.read().currentNotes, null);
  assert.equal(f.store.read().deferred, false);
  await updates.action('check');
  assert.deepEqual(f.addresses, [
    'https://github.com/yapengfan/codex-powertools/releases/latest/download/release.json',
    'https://raw.githubusercontent.com/yapengfan/codex-powertools/HEAD/release.pub',
    'https://api.github.com/repos/yapengfan/codex-powertools/releases/tags/v' + f.target,
    'https://github.com/yapengfan/codex-powertools/releases/download/v' + f.target + '/powertools.json'
  ]);
  assert.equal(updates.snapshot().ready, true);
});
