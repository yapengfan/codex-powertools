// Account usage via the Codex CLI's own authenticated App Server session.
// Based on the JSON-RPC approach in Nivea Ink (MIT, Copyright 2026 Yapeng Fan).
// No authentication tokens, thread data, or raw RPC responses are persisted.
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import path from 'node:path';

const isCount = n => Number.isSafeInteger(n) && n >= 0;
const metrics = ['peakDailyTokens', 'longestRunningTurnSec', 'currentStreakDays', 'longestStreakDays'];
const day = s => {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const n = Date.parse(s + 'T00:00:00Z');
  return Number.isFinite(n) && new Date(n).toISOString().slice(0, 10) === s;
};

export function normalizeAccountUsage(result, observed = new Date()) {
  const at = new Date(observed).toISOString();
  const today = at.slice(0, 10);
  const total = result?.summary?.lifetimeTokens;
  if (!isCount(total) || !Array.isArray(result?.dailyUsageBuckets)) {
    throw Error('Invalid account usage summary');
  }
  const summary = { lifetimeTokens: total };
  for (const key of metrics) {
    const n = result.summary[key];
    if (n != null && !isCount(n)) throw Error('Invalid account usage metric');
    summary[key] = n ?? null;
  }
  const seen = new Set();
  let sum = 0;
  const daily = [];
  for (const row of result.dailyUsageBuckets) {
    const date = row?.startDate, tokens = row?.tokens;
    if (!day(date) || date > today || seen.has(date) || !isCount(tokens)) {
      throw Error('Invalid or duplicate account usage day');
    }
    seen.add(date);
    sum += tokens;
    if (!Number.isSafeInteger(sum) || sum > total) throw Error('Daily usage exceeds account total');
    daily.push({ date, tokens });
  }
  daily.sort((a,b) => a.date.localeCompare(b.date));
  return {
    source: 'account/usage/read', timezone: 'UTC', observedAt: at,
    summary, daily, dailyTokenSum: sum,
    dailySumMatchesLifetime: sum === total,
    earliestDate: daily[0]?.date ?? null,
    latestDate: daily.at(-1)?.date ?? null,
    todayTokens: daily.find(row => row.date === today)?.tokens ?? null
  };
}

/** Return a stable, non-secret key for the authenticated account snapshot. */
export function getAccountIdentity(result) {
  const account = result?.account;
  if (!account || typeof account !== 'object') return null;
  const userId = typeof result.userId === 'string' ? result.userId.trim() : '';
  if (userId) return 'user:' + userId;
  // Older app-servers may omit userId; an account email is a conservative fallback.
  const email = typeof account.email === 'string' ? account.email.trim().toLowerCase() : '';
  if (email) return String(account.type ?? 'account').toLowerCase() + ':' + email;
  // Fail closed when the server cannot provide a stable account identifier.
  return null;
}

function launchSpec() {
  if (process.platform === 'win32') {
    const cmd = process.env.SystemRoot
      ? path.join(process.env.SystemRoot, 'System32', 'cmd.exe')
      : 'cmd.exe';
    // Fixed command, no interpolated user inputs; allows official codex.cmd.
    return { command: cmd, args: ['/d','/s','/c','codex app-server --listen stdio://'] };
  }
  return { command: 'codex', args: ['app-server','--listen','stdio://'] };
}

function waitExit(child, ms) {
  if (!child.pid || child.exitCode !== null || child.signalCode !== null) return Promise.resolve(true);
  return new Promise(resolve => {
    const finish = value => {
      clearTimeout(timer);
      child.removeListener('exit', onExit);
      resolve(value);
    };
    const onExit = () => finish(true);
    const timer = setTimeout(() => finish(false), ms);
    child.once('exit', onExit);
  });
}

async function stop(child) {
  child.stdin?.end();
  if (await waitExit(child, 750)) return;
  if (process.platform === 'win32' && child.pid) {
    // Only terminate the process tree created by this particular request.
    const taskkill = process.env.SystemRoot
      ? path.join(process.env.SystemRoot,'System32','taskkill.exe') : 'taskkill.exe';
    const killer = spawn(taskkill, ['/PID', String(child.pid), '/T','/F'],
      { windowsHide:true, stdio:'ignore' });
    killer.on('error', () => {});
    if (!await waitExit(killer, 1000)) killer.kill();
  }
  if (child.exitCode === null && child.signalCode === null) child.kill();
  await waitExit(child, 1000);
}

async function withAppServer({ timeoutMs = 25000, launch = launchSpec(), home } = {}, run) {
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) throw Error('Invalid timeout');
  const child = spawn(launch.command, launch.args, {
    windowsHide:true, stdio:['pipe','pipe','ignore'],
    env: home ? { ...process.env, CODEX_HOME:home } : process.env
  });
  const reader = createInterface({ input:child.stdout, crlfDelay:Infinity });
  const pending = new Map();
  const deadline = Date.now() + timeoutMs;
  let failure;
  let notificationHandler = () => {};
  function fail(message) {
    failure ??= Error(message);
    for (const request of pending.values()) request.reject(failure);
  }
  child.on('error', () => fail('Codex App Server launch failed'));
  child.on('exit', () => fail('Codex App Server exited'));
  child.stdin.on('error', () => fail('Codex App Server input closed'));
  reader.on('error', () => fail('Codex App Server output closed'));
  reader.on('line', line => {
    let message;
    try { message = JSON.parse(line); } catch { return; }
    if (typeof message?.method === 'string' && !Object.hasOwn(message, 'id')) {
      notificationHandler(message);
      return;
    }
    const request = pending.get(message?.id);
    if (!request) return;
    if (message.error || !Object.hasOwn(message,'result')) request.reject(Error(request.method + ': RPC failed'));
    else request.resolve(message.result);
  });
  function request(id, method, params = {}) {
    if (failure) return Promise.reject(failure);
    const remaining = deadline - Date.now();
    if (remaining <= 0) return Promise.reject(Error(method + ': timeout'));
    return new Promise((resolve,reject) => {
      const finish = (fn, value) => { clearTimeout(timer); pending.delete(id); fn(value); };
      const timer = setTimeout(() => finish(reject, Error(method + ': timeout')), remaining);
      pending.set(id, { method, resolve:v=>finish(resolve,v), reject:e=>finish(reject,e) });
      try { child.stdin.write(JSON.stringify({ id, method, params }) + '\n'); }
      catch { finish(reject, Error('Codex App Server input closed')); }
    });
  }
  try {
    await request(1,'initialize',{
      clientInfo:{name:'codex_powertools',version:'0.4.0'},
      capabilities:{experimentalApi:true}
    });
    if (failure) throw failure;
    child.stdin.write(JSON.stringify({method:'initialized'})+'\n');
    return await run({
      request,
      setNotificationHandler(handler) {
        notificationHandler = typeof handler === 'function' ? handler : () => {};
      }
    });
  } finally {
    reader.close();
    await stop(child);
  }
}

/** Read only the current authenticated account identity; no usage data is fetched. */
export async function readAccountIdentity(options = {}) {
  return withAppServer({ timeoutMs:10000, ...options }, async ({ request }) => {
    const account = await request(2, 'account/read', { refreshToken:false });
    return getAccountIdentity(account);
  });
}

export async function readAccountUsage({ timeoutMs = 25000, launch = launchSpec(), home, onIdentity } = {}) {
  return withAppServer({ timeoutMs, launch, home }, async ({ request, setNotificationHandler }) => {
    let accountRead = false;
    let accountChanged = false;
    setNotificationHandler(message => {
      if (message.method === 'account/updated' && accountRead) {
        accountChanged = true;
        onIdentity?.(null);
      }
    });

    const account = await request(2, 'account/read', { refreshToken:false });
    const identity = getAccountIdentity(account);
    accountRead = true;
    onIdentity?.(identity);
    if (!identity) throw Error('Account identity unavailable');

    const result = await request(3, 'account/usage/read');
    const confirmedAccount = await request(4, 'account/read', { refreshToken:false });
    const confirmedIdentity = getAccountIdentity(confirmedAccount);
    if (accountChanged || identity !== confirmedIdentity) {
      onIdentity?.(confirmedIdentity);
      throw Error('Account changed during usage read');
    }
    return { ...normalizeAccountUsage(result), accountIdentity:identity };
  });
}

/** Memory-only cache. Identity is checked independently from the slower usage refresh. */
export function createAccountUsageCache({
  read = readAccountUsage,
  readIdentity = read === readAccountUsage ? readAccountIdentity : undefined,
  now = Date.now,
  intervalMs = 300000,
  retryMs = 60000,
  maxAgeMs = 600000,
  identityIntervalMs = 10000
} = {}) {
  let value = null, state = 'loading', lastSuccess = 0;
  let nextReadAt = -Infinity, nextIdentityCheck = -Infinity;
  let identity = null, generation = 0, pending, identityPending;

  function setIdentity(nextIdentity) {
    const normalized = typeof nextIdentity === 'string' && nextIdentity.trim()
      ? nextIdentity : null;
    if (normalized !== identity) {
      identity = normalized;
      value = null;
      state = normalized ? 'loading' : 'unavailable';
      lastSuccess = 0;
      nextReadAt = -Infinity;
      nextIdentityCheck = -Infinity;
      generation++;
    }
    return generation;
  }

  function invalidate() {
    identity = null;
    value = null;
    state = 'unavailable';
    lastSuccess = 0;
    nextReadAt = -Infinity;
    nextIdentityCheck = -Infinity;
    generation++;
  }

  function checkIdentity() {
    if (!readIdentity || now() < nextIdentityCheck) return Promise.resolve();
    if (identityPending) return identityPending;
    identityPending = (async () => {
      const previous = { value, state, lastSuccess };
      const checkGeneration = generation;
      // Keep the old snapshot out of new UI payloads until ownership is verified.
      value = null;
      state = 'loading';
      try {
        const nextIdentity = await readIdentity();
        if (generation !== checkGeneration) return;
        if (typeof nextIdentity !== 'string' || !nextIdentity.trim()) {
          setIdentity(null);
          state = 'unavailable';
          nextIdentityCheck = now() + identityIntervalMs;
          nextReadAt = now() + retryMs;
          return;
        }
        if (nextIdentity !== identity) setIdentity(nextIdentity);
        else {
          value = previous.value;
          state = previous.state;
          lastSuccess = previous.lastSuccess;
        }
        nextIdentityCheck = now() + identityIntervalMs;
      } catch {
        if (generation === checkGeneration) {
          identity = null;
          value = null;
          state = 'unavailable';
          lastSuccess = 0;
          nextReadAt = now() + retryMs;
          generation++;
          nextIdentityCheck = now() + retryMs;
        }
      }
    })().finally(() => { identityPending = undefined; });
    return identityPending;
  }

  function refresh() {
    if (pending) return pending;
    pending = (async () => {
      await checkIdentity();
      if (readIdentity && !identity) return;
      if (value && now() < nextReadAt) return;

      const requestGeneration = generation;
      const expectedIdentity = identity;
      try {
        const result = await read({ expectedIdentity, onIdentity:setIdentity });
        if (requestGeneration !== generation) return;
        if (!result || typeof result !== 'object') throw Error('Invalid account usage result');
        const resultIdentity = Object.hasOwn(result, 'accountIdentity')
          ? result.accountIdentity : expectedIdentity;
        if (readIdentity && resultIdentity !== expectedIdentity) {
          setIdentity(resultIdentity);
          return;
        }
        const { accountIdentity: _accountIdentity, ...safeValue } = result;
        value = safeValue;
        state = 'live';
        lastSuccess = now();
        nextReadAt = lastSuccess + intervalMs;
      } catch {
        if (requestGeneration !== generation) return;
        state = value ? 'stale' : 'unavailable';
        if (now() - lastSuccess >= maxAgeMs) {
          value = null;
          state = 'unavailable';
        }
        nextReadAt = now() + retryMs;
      }
    })().finally(() => { pending = undefined; });
    return pending;
  }

  function snapshot() {
    if (value && now() - lastSuccess >= maxAgeMs) {
      value = null;
      state = 'unavailable';
    }
    return { state, value };
  }

  return { refresh, snapshot, invalidate, checkIdentity };
}
