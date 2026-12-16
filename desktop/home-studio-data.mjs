// Injected as a standalone function. The full history is in days, while
// report.requests only covers recent, individually identified responses.
export function homeStudioData(report, { days = 0, project = '', source = 'current' } = {}) {
  if (source === 'account') {
    const snapshot = report.accountUsage;
    const value = snapshot?.value;
    const now = Date.parse(report.generatedAt);
    const unit = 86_400_000;
    const today = Math.floor(now / unit);
    const rows = new Map();
    for (const row of value?.daily ?? []) {
      const age = today - Math.floor(Date.parse(row.date + 'T00:00:00Z') / unit);
      if (Number.isInteger(age) && age >= 0) rows.set(age, row.tokens);
    }
    const oldest = Math.max(0, ...rows.keys());
    const span = days || oldest + 1;
    const at = age => (today - age) * unit;
    const selected = [...rows].filter(([age]) => age < span);
    const heatmap = Array.from({length:182}, (_,i) => {
      const age = 181 - i;
      return { start:at(age), tokens:rows.get(age) ?? null, responses:null, unknown:!rows.has(age) };
    });
    const step = Math.ceil(span / 30);
    const trend = Array.from({length:Math.ceil(span / step)}, (_,i) => ({
      start:at(span-i*step-1), end:at(Math.max(0,span-(i+1)*step)),
      tokens:null, responses:null, count:0, unknown:true
    }));
    for (const [age,tokens] of selected) {
      const bin = trend[Math.floor((span-1-age)/step)];
      bin.tokens = (bin.tokens ?? 0) + tokens;
      bin.count++;
    }
    for (const bin of trend) {
      bin.unknown = bin.count !== Math.round((bin.end-bin.start)/unit)+1;
    }
    // Keep reported buckets distinct from calendar dates with no returned row.
    // The latter remain unknown rather than being silently converted to zero.
    const timelineSpan = Math.min(span, 365);
    const accountTimeline = Array.from({length:timelineSpan}, (_,i) => {
      const age = timelineSpan - 1 - i;
      return {
        date:new Date(at(age)).toISOString().slice(0,10),
        tokens:rows.has(age) ? rows.get(age) : null,
        unknown:!rows.has(age)
      };
    });
    const accountDaily = selected.map(([age,tokens]) => ({
      date:new Date(at(age)).toISOString().slice(0,10), tokens
    })).sort((a,b) => a.date.localeCompare(b.date));
    const allAges = [...rows.keys()];
    const accountCoverageStart = allAges.length
      ? new Date(at(Math.max(...allAges))).toISOString().slice(0,10) : null;
    const accountCoverageEnd = allAges.length
      ? new Date(at(Math.min(...allAges))).toISOString().slice(0,10) : null;
    const accountDailySum = selected.length
      ? selected.reduce((sum,[,tokens]) => sum + tokens,0) : null;
    const summary = value?.summary;
    // Lifetime values are authoritative for their own scope. Filtered totals
    // are sums of explicitly reported buckets, not invented zeros.
    return {
      projects:[], tokens:days ? (selected.length ? selected.reduce((s,[,n])=>s+n,0) : null) : summary?.lifetimeTokens ?? null,
      activeDays:value ? selected.filter(([,n])=>n>0).length : null,
      peakDailyTokens:summary?.peakDailyTokens ?? null,
      longestRunningTurnSec:summary?.longestRunningTurnSec ?? null,
      currentStreakDays:summary?.currentStreakDays ?? null,
      longestStreakDays:summary?.longestStreakDays ?? null,
      heatmap, trend, accountState:snapshot?.state ?? 'unavailable',
      accountObservedAt:value?.observedAt ?? null, accountLatestDate:value?.latestDate ?? null,
      accountReconciled:value?.dailySumMatchesLifetime ?? false,
      accountDaily, accountTimeline, accountDailySum,
      accountReportedDays:selected.length, accountCoverageStart, accountCoverageEnd,
      accountLifetimeReportedDays:rows.size
    };
  }
  const now = new Date(report.generatedAt);
  // Compare local calendar dates, including across 23- and 25-hour days.
  const ordinal = date => Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86_400_000;
  const today = ordinal(now);
  const midnight = age => +new Date(now.getFullYear(), now.getMonth(), now.getDate() - age);
  const projects = new Set();
  const models = new Map();
  const activity = new Map();
  let sessions = 0, activeDays = 0, responses = 0, tokens = 0, input = 0, cached = 0, oldest = 0;
  for (const day of report.days ?? []) {
    const age = today - ordinal(new Date(day.start));
    if (age < 0) continue;
    for (const [name, stats, detail] of day.projects) {
      projects.add(name);
      if (project && project !== name) continue;

      // The heatmap always shows 26 weeks for the selected project.
      const cell = activity.get(age) ?? { tokens:0, responses:0 };
      cell.tokens += stats.tokens;
      cell.responses += stats.responses;
      activity.set(age, cell);
      if (days && age >= days) continue;

      oldest = Math.max(oldest, age);
      sessions += detail?.latestSessions ?? 0;
      responses += stats.responses;
      tokens += stats.tokens;
      input += stats.input;
      cached += stats.cached;
      const counts = new Map(detail?.modelResponses);
      for (const [model, total] of stats.modelTokens) {
        if (!model || model === '未知模型') continue;
        const usage = models.get(model) ?? { tokens:0, responses:0 };
        usage.tokens += total;
        usage.responses += counts.get(model) ?? 0;
        models.set(model, usage);
      }
    }
  }
  const heatmap = Array.from({ length:182 }, (_, index) => {
    const age = 181 - index;
    return { start:midnight(age), tokens:0, responses:0, ...activity.get(age) };
  });
  const span = days || oldest + 1;
  const step = Math.ceil(span / 30);
  const trend = Array.from({ length:Math.ceil(span / step) }, (_, index) => ({
    start:midnight(span - index * step - 1), end:midnight(Math.max(0, span - (index + 1) * step)),
    tokens:0, responses:0
  }));
  for (const [age, cell] of activity) {
    if (age >= span) continue;
    activeDays++;
    const bin = trend[Math.floor((span - 1 - age) / step)];
    bin.tokens += cell.tokens;
    bin.responses += cell.responses;
  }
  // Legacy totals have no response IDs. Token volume breaks ties and gives
  // those sessions a fallback without treating snapshots as responses.
  const ranked = [...models].sort(([a,x], [b,y]) =>
    y.responses - x.responses || y.tokens - x.tokens || a.localeCompare(b));
  return { projects:[...projects].sort((a,b) => a.localeCompare(b)), sessions, activeDays, responses, tokens,
    input, cached, cacheHit:input ? 100 * cached / input : null, topModel:ranked[0]?.[0] ?? null, heatmap, trend };
}
