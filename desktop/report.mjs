import { basename } from 'node:path';
import { scan } from './history.mjs';
import { activityReport, dailyActivity } from './periods.mjs';

export async function buildReport({ home, homes, now = new Date(), cache } = {}) {
  const usage = [];
  const daily = dailyActivity();
  const pathsSeen = new Set();
  const requests = [];
  const activityEvents = [];
  const threads = new Map();
  const limits = new Map();
  const recent = new Date(now);
  recent.setHours(0, 0, 0, 0);
  recent.setDate(recent.getDate() - 30);
  const result = await scan({
    home, homes, now, cache,
    onUsage(record, session) {
      if (record.time > +now) return;
      daily.addRecord(record, session.project, session.id);
      activityEvents.push([record.time, record.u.total_tokens]);
      if (session.project) pathsSeen.add(session.project);
      if (record.time < +recent) return;
      usage.push([record, session.project]);
      if (record.legacy) return;
      threads.set(session.id, { id: session.id, title: session.title, project: basename(session.project) });
      const { time, responseId, model, u } = record;
      requests.push({ time, id: responseId, thread: session.id, model: model || '未知模型',
        input: u.input_tokens, cached: u.cached_input_tokens, output: u.output_tokens, total: u.total_tokens });
    },
    onQuota(sample) {
      const key = sample.limitId || 'codex';
      if (!limits.has(key) || Date.parse(sample.at) > Date.parse(limits.get(key).at)) limits.set(key, sample);
    }
  });
  const quota = limits.get('codex') || result.quota;
  const weekly = [quota?.primary, quota?.secondary].find(w => w?.minutes === 10080);
  const activity = activityReport(now, weekly?.resetsAt * 1000);
  for (const [record,project] of usage) activity.addRecord(record, project);
  requests.sort((a, b) => a.time - b.time || a.id.localeCompare(b.id));
  // Compare consecutive samples from the same chat and model, using cache-inclusive Codex input.
  const previous = new Map();
  for (const row of requests) {
    const key = JSON.stringify([row.thread, row.model]);
    const last = previous.get(key);
    if (last && row.time - last.time <= 180000 && row.input >= Math.max(4000, last.input * 0.6)
      && last.cached >= 4000 && last.cached / last.input >= 0.5 && row.cached / row.input < 0.2
      && last.cached / last.input - row.cached / row.input >= 0.4 && row.cached < last.cached / 2) {
      row.cacheDrop = true;
    }
    if (row.input >= 2000) previous.set(key, row);
  }
  const periods = activity.serialize();
  const paths = [...pathsSeen];
  // Compare suffixes with the same separator even for multi-level Windows paths.
  const normalized = paths.map(path => path.split(/[\\/]/).filter(Boolean).join('/'));
  const names = new Map(paths.map((path, index) => {
    const parts = normalized[index].split('/');
    let label = parts.pop() || path;
    while (parts.length && normalized.some((other,i) => i !== index && (other === label || other.endsWith('/'+label)))) {
      label = parts.pop() + '/' + label;
    }
    return [path,label];
  }));
  const days = daily.serialize();
  for (const range of [...Object.values(periods), ...days]) {
    for (const row of range.projects) row[0] = names.get(row[0]) || '未知项目';
  }
  return { quota, limits: [...limits.values()].sort((a,b) => Date.parse(b.at) - Date.parse(a.at)),
    generatedAt: result.generatedAt, periods, days, activityEvents:activityEvents.sort((a,b) => a[0] - b[0]), requests: requests.reverse(),
    threads: Object.fromEntries(threads), issues: result.issues, partial: Object.values(result.issues).some(Boolean) };
}
