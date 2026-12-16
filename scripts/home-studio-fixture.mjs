import { activityReport, dailyActivity } from '../desktop/periods.mjs';

// Reproducible in-memory data for the mock page. Never read a Codex home.
export function mockReport(now = new Date()) {
  let seed = 71;
  const random = () => (seed = seed * 48271 % 2147483647) / 2147483647;
  const generatedAt = now.toISOString();
  const seconds = Math.floor(+now / 1000);
  const quota = { at:generatedAt, limitId:'codex',
    primary:{ minutes:300, used:24, resetsAt:seconds + 8100 },
    secondary:{ minutes:10080, used:52, resetsAt:seconds + 291600 } };
  const daily = dailyActivity();
  const activity = activityReport(now, quota.secondary.resetsAt * 1000);
  const activityEvents = [], requests = [], threads = {};
  const samples = [
    ['Studio Kit', 'GPT-5.4', 'Review component styles'],
    ['Atlas', 'GPT-5.3-Codex', 'Update map controls'],
    ['Paper', 'GPT-5.4 mini', 'Improve the editor']
  ];
  for (let age = 219; age >= 0; age--) {
    const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() - age);
    const weekend = [0, 6].includes(day.getDay());
    if (age && random() < (weekend ? 0.75 : 0.12)) continue;
    const end = age ? day.setHours(19) : +now;
    const start = age ? day.setHours(9) : Math.max(+day, end - 4 * 3600000);
    const sessions = age ? 1 + Math.floor(random() * (weekend ? 2 : 4)) : samples.length;
    for (let i = 0; i < sessions; i++) {
      const [project, model, title] = samples[age ? (random() < 0.5 ? 0 : 1 + Math.floor(random() * 2)) : i];
      const thread = 'demo-' + age + '-' + i;
      if (age <= 30) threads[thread] = { id:thread, title, project };
      const count = 2 + Math.floor(random() * 17);
      for (let j = 0; j < count; j++) {
        const time = start + Math.floor((end - start) * (i + j / count) / sessions);
        const input = 2000 + Math.floor(random() * 28000);
        const cached = Math.floor(input * (0.58 + random() * 0.4));
        const output = 150 + Math.floor(random() * 2200);
        const total = input + output;
        const record = { time, model, u:{ input_tokens:input, cached_input_tokens:cached, output_tokens:output, total_tokens:total } };
        daily.addRecord(record, project, thread);
        activity.addRecord(record, project);
        activityEvents.push([time, total]);
        if (age <= 30) requests.push({ time, id:thread + '-' + j, thread, model, input, cached, output, total });
      }
    }
  }
  return { generatedAt, quota, limits:[quota], periods:activity.serialize(), days:daily.serialize(),
    activityEvents, requests:requests.reverse(), threads, partial:false };
}
