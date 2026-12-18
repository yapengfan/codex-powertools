import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { runSupervisor } from '../desktop/win32-supervisor.mjs';

async function fixture(t) {
  const root = await mkdtemp(path.join(tmpdir(), 'powertools-reused-pid-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const pidFile = path.join(root, 'supervisor.pid');
  const lockFile = path.join(root, 'supervisor.lock');
  const record = JSON.stringify({ supervisorPid: process.ppid, startedAt: 1000 });
  // Stop after lock acquisition, before launching any worker.
  await writeFile(path.join(root, 'stop.signal'), '');
  await writeFile(pidFile, record);
  await writeFile(lockFile, record);
  return { root, pidFile, lockFile, record };
}

test('an unrelated process created after both supervisor records does not block startup', async t => {
  const { root, pidFile, lockFile } = await fixture(t);
  await runSupervisor({ root, processStart: () => 2000 });
  for (const file of [pidFile, lockFile]) await assert.rejects(readFile(file), { code: 'ENOENT' });
});

test('a current or unverifiable owner keeps the supervisor lock', async t => {
  const { root, pidFile, lockFile, record } = await fixture(t);
  await rm(pidFile);
  for (const processStart of [() => 900, () => 1000, () => null, () => { throw Error('denied'); }]) {
    await runSupervisor({ root, processStart });
    assert.equal(await readFile(lockFile, 'utf8'), record);
  }
});

test('Windows checks the actual creation time of a reused PID', { skip: process.platform !== 'win32' }, async t => {
  const { root, pidFile, lockFile } = await fixture(t);
  await runSupervisor({ root });
  for (const file of [pidFile, lockFile]) await assert.rejects(readFile(file), { code: 'ENOENT' });
});
