// Cells are chronological here; the renderer places them on the appropriate axes.
const minute = 60_000;
const counts = () => ({ tokens: 0, responses: 0, input: 0, output: 0, cached: 0 });
const rangeCounts = () => ({ totals:counts(), models:new Map(), projects:new Map() });
const ranked = map => [...map].sort((a,b) => b[1].tokens - a[1].tokens);
const rankedProjects = map => ranked(map).map(([name, { modelTokens, home, ...stats }]) => {
  const row = [name, { ...stats, modelTokens:[...modelTokens] }];
  // Keep the numeric fields consumed by customPeriod separate from daily metadata.
  if (home) row.push({ latestSessions:home.latestSessions, modelResponses:[...home.modelResponses] });
  return row;
});

function recordUsage({ totals, models, projects }, { u, model, legacy }, project, cell) {
  const name = model || '未知模型';
  if (!models.has(name)) models.set(name, counts());
  if (!projects.has(project)) projects.set(project, { ...counts(), modelTokens:new Map() });
  const projectStats = projects.get(project);
  const tokens = projectStats.modelTokens;
  tokens.set(name, (tokens.get(name) ?? 0) + u.total_tokens);
  for (const target of [totals, models.get(name), projectStats, ...(cell ? [cell] : [])]) {
    target.tokens += u.total_tokens;
    target.responses += legacy ? 0 : 1;
    target.input += u.input_tokens;
    target.output += u.output_tokens;
    target.cached += u.cached_input_tokens;
  }
  return projectStats;
}

export function dailyActivity() {
  const days = new Map();
  const latest = new Map();
  return {
    addRecord(record, project, sessionId) {
      const day = new Date(record.time).setHours(0, 0, 0, 0);
      if (!days.has(day)) days.set(day, rangeCounts());
      const stats = recordUsage(days.get(day), record, project);
      if (!sessionId) return;
      const home = stats.home ??= { latestSessions:0, modelResponses:new Map() };
      if (!record.legacy && record.model) {
        const models = home.modelResponses;
        models.set(record.model, (models.get(record.model) ?? 0) + 1);
      }
      // All Home Studio ranges end today. Count each session only on its latest
      // usage day so trailing ranges stay exact without sending session IDs.
      const previous = latest.get(sessionId);
      if (!previous || day > previous.day) {
        if (previous) previous.home.latestSessions--;
        home.latestSessions++;
        latest.set(sessionId, { day, home });
      }
    },
    serialize() {
      return [...days].map(([start, day]) => ({
        start, totals:day.totals, modelStats:ranked(day.models), projects:rankedProjects(day.projects)
      }));
    }
  };
}

export function activityReport(now, weeklyResetMs) {
  const snapshot = now.getTime();
  const midnight = new Date(now);
  midnight.setHours(0, 0, 0, 0);
  const boundary = (day, hour = 0) => new Date(now.getFullYear(), now.getMonth(), day, hour).getTime();
  const date = now.getDate();
  const monday = date - (now.getDay() + 6) % 7;
  const monthDays = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  function period(edges) {
    return { cells: edges.slice(1).map((end, i) => ({ start: edges[i], end, ...counts() })),
      ...rangeCounts() };
  }
  function tenMinutes(start, end) {
    const edges = [];
    for (let time = start; time < end; time += 10 * minute) edges.push(time);
    return period([...edges, end]);
  }
  const periods = {
    today: tenMinutes(+midnight, boundary(date + 1)),
    rolling: tenMinutes(snapshot - 1440 * minute, snapshot),
    week: period(Array.from({ length: 169 }, (_, i) => boundary(monday + Math.floor(i / 24), i % 24))),
    month: period(Array.from({ length: monthDays + 1 }, (_, i) => boundary(1 + i)))
  };
  const weekMs = 7 * 1440 * minute;
  if (weeklyResetMs > snapshot && weeklyResetMs - weekMs <= snapshot) {
    periods.quotaWeek = period(Array.from({ length:169 }, (_,i) => weeklyResetMs - weekMs + i * 60 * minute));
  }
  function addRecord(record, project = '') {
    const { time } = record;
    if (time > snapshot) return;
    for (const [id, range] of Object.entries(periods)) {
      const { cells } = range;
      if (time < cells[0].start || time > cells.at(-1).end) continue;
      // Half-open bins, with the exact snapshot included in the last rolling bin.
      let lo = 0, hi = cells.length - 1;
      while (lo < hi) {
        const mid = Math.floor((lo + hi) / 2);
        if (time < cells[mid].end) hi = mid;
        else lo = mid + 1;
      }
      const cell = cells[lo];
      if (time >= cell.end && id !== 'rolling') continue;
      recordUsage(range, record, project, cell);
    }
  }
  function serialize() {
    return Object.fromEntries(Object.entries(periods).map(([id, range]) => {
      const modelStats = ranked(range.models);
      return [id, { ...(id === 'month' ? { stepDays:1 } : {}), cells:range.cells, totals:range.totals, models:modelStats.map(([name,s]) => [name,s.tokens]),
        modelStats, projects:rankedProjects(range.projects) }];
    }));
  }
  return { addRecord, serialize };
}
