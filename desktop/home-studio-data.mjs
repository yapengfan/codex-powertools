// Injected as a standalone function. The full history is in days, while
// report.requests only covers recent, individually identified responses.
export function homeStudioData(report, { days = 0, project = '' } = {}) {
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
