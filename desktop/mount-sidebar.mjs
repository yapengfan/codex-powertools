import { lstat, readdir, readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { defaultHome } from './history.mjs';
import { createReportScanner } from './report-scanner.mjs';
import { readAccountIdentity, readAccountUsage, createAccountUsageCache } from './account-usage.mjs';
import { readBuildInfo } from './release-format.mjs';
import { runOnCodexPages } from './cdp.mjs';
import { installSidebar, installUpdateControls, installUpdateToast, mountEntry } from './renderer.mjs';
import { installHomeStudio } from './home-studio.mjs';
import { homeStudioData } from './home-studio-data.mjs';
import { installRecords } from './requests-quota.mjs';
import { customPeriod } from './custom-period.mjs';
import { installAppearance } from './appearance.mjs';
import { MESSAGES, installI18n, readCodexLocale } from './i18n.mjs';
import { createCycleRunner } from './quota-cycle.mjs';
import { installLiveQuota } from './live-quota.mjs';
import { mountComposerBeam } from './composer-beam.mjs';
import { mountComposerBuddy } from './composer-buddy.mjs';
import { mountComposerParticles } from './composer-particles.mjs';
import { createBeamProgram } from './vendor/agy/composer-gl.mjs';

async function localHomes(current, home) {
  const root = tmpdir();
  const entries = await readdir(root, { withFileTypes: true });
  const others = await Promise.all(entries
    .filter(entry => entry.isDirectory() && /^codex-powertools-[a-z0-9]{6}$/i.test(entry.name))
    .map(async entry => {
      const dir = path.join(root, entry.name);
      const codex = path.join(dir, 'codex');
      const [data, profile] = await Promise.all([codex, path.join(dir, 'profile')]
        .map(file => lstat(file).catch(() => null)));
      return data?.isDirectory() && profile?.isDirectory() ? codex : null;
    }));
  return [home, current, ...others.filter(Boolean)];
}

export function probeSidebar(expected) {
  const existing = window[Symbol.for('codex-powertools.sidebar')];
  if (!existing || existing.instance !== expected.instance) {
    return { mounted: false, visible: false, upToDate: false };
  }
  const upToDate = existing.revision === expected.revision && existing.generatedAt === expected.generatedAt
    && existing.currentGeneratedAt === expected.currentGeneratedAt;
  existing.syncLocale?.(expected.codexLocale);
  const action = existing.syncUpdates?.(expected.updates);
  return { mounted: true, visible: existing.visible(), upToDate, action, cycle: existing.syncCycle?.(expected.cycleResult) };
}

export async function createSidebarMounter(values = {}) {
  const [template, homeTemplate, beamCss, powerSliderCss, buildInfo] = await Promise.all([
    readFile(new URL('./overview.html', import.meta.url), 'utf8'),
    readFile(new URL('./home-studio.html', import.meta.url), 'utf8'),
    readFile(new URL('./vendor/agy/sidebar-beam.css', import.meta.url), 'utf8'),
    readFile(new URL('./power-slider.css', import.meta.url), 'utf8'),
    values.build ? Promise.resolve(values.build) : readBuildInfo(fileURLToPath(new URL('../', import.meta.url)))
  ]);
  const instance = randomUUID();
  const helpers = [installRecords, installAppearance, mountComposerBeam, createBeamProgram, customPeriod,
    installI18n, installLiveQuota, mountComposerParticles, mountComposerBuddy,
    installUpdateControls, installUpdateToast, installHomeStudio, homeStudioData, mountEntry];
  const runPages = values.runOnPages ?? runOnCodexPages;
  const scan = createReportScanner(values);
  const resolveHomes = values.localHomes ?? localHomes;
  const detectLocale = values.readCodexLocale ?? readCodexLocale;
  const nowFn = values.now ?? (() => new Date());
  const home = values.home ?? defaultHome();
  const currentHome = values['preview-home'] ?? home;
  const accountRead = values.readAccountUsage ?? readAccountUsage;
  const identityRead = values.readAccountIdentity
    ? () => values.readAccountIdentity({ home:currentHome })
    : values.readAccountUsage ? undefined : () => readAccountIdentity({ home:currentHome });
  const account = !values.offline && !values['preview-home'] && (values.readAccountUsage || (values.watch && !values.buildReport))
    ? createAccountUsageCache({
        read:({ onIdentity } = {}) => accountRead({ home:currentHome, onIdentity }),
        readIdentity:identityRead,
        now:() => nowFn().getTime()
      }) : null;
  const cycles = values.watch && !values.offline ? createCycleRunner(currentHome, values.app) : null;
  const tickCycles = results => cycles?.tick(results.map(r => r.cycle));
  let report = { historyState:'loading', generatedAt:nowFn().toISOString(),
    requests:[], threads:{}, days:[], limits:[], activityEvents:[] };
  let currentReport = report;
  let refreshPromise, nextScan = 0;
  let lastMountedKey = '';
  function ensureReports() {
    if (refreshPromise) return refreshPromise;
    if (nowFn().getTime() < nextScan) return Promise.resolve();
    refreshPromise = (async () => {
      const homes = await resolveHomes(currentHome, home);
      [report, currentReport] = await scan({ homes, currentHome, now:nowFn() });
      // A cold scan may take longer than the TTL. Start it at completion.
      nextScan = nowFn().getTime() + 30000;
    })().catch(error => {
      nextScan = nowFn().getTime() + 10000;
      if (report.historyState) currentReport = report = { ...report, historyState:'retry' };
      throw error;
    }).finally(() => { refreshPromise = undefined; });
    return refreshPromise;
  }
  function warmup() {
    void account?.refresh();
    void ensureReports().catch(() => {}); // keep the last good report and retry
  }
  async function mountOnce(port = values.port) {
    // Never make the first paint wait for account RPCs. On later polls
    // validate ownership before reusing an existing account snapshot.
    if (account?.snapshot().value) await account.checkIdentity();
    if (values.watch || values.progressive) warmup();
    else { void account?.refresh(); await ensureReports(); }
    const codexLocale = (await detectLocale(currentHome))
      ?? (path.resolve(currentHome) !== path.resolve(home) ? await detectLocale(home) : null);
    const accountSnapshot = account?.snapshot();
    const displayReport = account ? { ...report, accountUsage:accountSnapshot } : report;
    const displayCurrentReport = account
      ? (currentReport === report ? displayReport : { ...currentReport, accountUsage:accountSnapshot })
      : currentReport;
    const accountKey = accountSnapshot
      ? `${accountSnapshot.state}:${accountSnapshot.value?.observedAt ?? ''}:${accountSnapshot.value?.summary?.lifetimeTokens ?? ''}`
      : '';
    const key = `${report.historyState ?? "ready"}|${report.generatedAt}|${currentReport.generatedAt}|${accountKey}`;
    if (lastMountedKey === key) {
      const probe = await runPages(port, probeSidebar, {
        instance, revision:key,
        generatedAt: report.generatedAt,
        currentGeneratedAt: currentReport.generatedAt,
        cycleResult: cycles?.result,
        updates: values.updates?.snapshot(),
        codexLocale
      });
      for (const result of probe) {
        if (result.action) void values.updates?.action(result.action.command, result.action.target);
      }
      if (probe.length && probe.every(r => r.upToDate)) { tickCycles(probe); return probe; }
    }
    const payload = {
      instance, revision:key,
      template,
      homeTemplate,
      beamCss,
      powerSliderCss,
      messages: MESSAGES,
      codexLocale,
      report:displayReport,
      ...(displayCurrentReport !== displayReport ? { currentReport:displayCurrentReport } : {}),
      updates: values.updates?.snapshot(),
      build: buildInfo,
      cycleAvailable: Boolean(cycles),
      cycleResult: cycles?.result,
      offline: values.offline
    };
    const results = await runPages(port, installSidebar, payload, helpers);
    for (const result of results) {
      if (result.action) void values.updates?.action(result.action.command, result.action.target);
    }
    tickCycles(results);
    lastMountedKey = key;
    return results;
  }
  mountOnce.warmup = warmup;
  mountOnce.ready = ensureReports;
  mountOnce.close = () => scan.close?.();
  return mountOnce;
}

export async function mountSidebar(values) {
  if (values.remove) {
    for (const r of await runOnCodexPages(values.port,installSidebar,null)) console.log(r.removed ? '已移除 Powertools' : '此页面未挂载 Powertools');
    return;
  }
  const mountOnce = await createSidebarMounter({ ...values, progressive:true, cache: Boolean(values.watch) });
  let status = '';
  do {
    let interval = 5000;
    try {
      const results = await mountOnce(values.port);
      const message = results.some(r => r.visible) ? 'Codex Powertools 入口已显示' : '等待 Codex 侧栏出现';
      if (message !== status) console.log(message);
      status = message;
      if (!values.watch) {
        try {
          await mountOnce.ready();
          await mountOnce(values.port);
        } finally { await mountOnce.close(); }
      }
    } catch (err) {
      if (!values.watch) throw err;
      interval = 2000;
      if (status !== err.message) console.error(err.message + ' · 等待重新连接');
      status = err.message;
    }
    if (values.watch) await delay(interval);
  } while (values.watch);
}
