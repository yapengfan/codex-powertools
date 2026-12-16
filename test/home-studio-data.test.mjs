import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { homeStudioData } from '../desktop/home-studio-data.mjs';
import { buildReport } from '../desktop/report.mjs';

const now = new Date(2026, 2, 11, 12);
const midnight = age => +new Date(2026, 2, 11 - age);

async function fixture(t) {
  const home = await mkdtemp(path.join(tmpdir(), 'powertools-home-'));
  t.after(() => rm(home, { recursive:true, force:true }));
  async function session(index, cwd, records, folder = 'sessions') {
    const id = '00000000-0000-4000-8000-' + String(index).padStart(12, '0');
    await mkdir(path.join(home, folder), { recursive:true });
    const rows = [{ type:'session_meta', payload:{ id, cwd } }];
    for (const [age, model, total, input, cached, response] of records) {
      const timestamp = new Date(midnight(age));
      const usage = { total_tokens:total, input_tokens:input, cached_input_tokens:cached };
      if (response) {
        rows.push({ type:'token_usage_record', timestamp, payload:{ thread_id:id, response_id:response, model, usage } });
      } else {
        rows.push({ type:'turn_context', timestamp, payload:{ model } },
          { type:'event_msg', timestamp, payload:{ type:'token_count', info:{ total_token_usage:usage } } });
      }
    }
    await writeFile(path.join(home, folder, 'rollout-' + id + '.jsonl'), rows.map(row => JSON.stringify(row)).join('\n'));
  }
  return { session, report:() => buildReport({ home, now }) };
}

test('trailing local dates count distinct sessions, weight cache hits and rank by responses', async t => {
  const { session, report } = await fixture(t);
  await session(1, '/work/A/common', [
    [6, 'small', 10, 8, 6, 'a'], [0, 'large', 200, 100, 40, 'b'], [6, 'small', 15, 12, 4, 'c'],
    [29, 'small', 20, 20, 10, 'd'], [181, 'small', 8, 8, 4, 'e'], [182, 'small', 7, 7, 1, 'f'],
    [0, 'large', 200, 100, 40, 'b'], [-1, 'future', 1000, 1000, 500, 'future']
  ]);
  await session(2, '/work/A/common', [[7, 'medium', 40, 35, 25, 'g']], 'archived_sessions');
  await session(3, '/work/B/common', [[0, 'large', 100, 80, 70, 'h'], [30, 'large', 400, 390, 50, 'i']]);
  const data = JSON.parse(JSON.stringify(await report()));
  const project = 'A/common';
  const week = homeStudioData(data, { days:7, project });
  assert.deepEqual(week.projects, ['A/common', 'B/common']);
  assert.equal(week.cacheHit, 100 * 50 / 120);
  assert.equal(week.topModel, 'small');
  assert.equal(week.trend.length, 7);
  assert.deepEqual(week.trend.map(c => c.tokens), [25, 0, 0, 0, 0, 0, 200]);
  assert.deepEqual(week.trend.map(c => c.start), Array.from({ length:7 }, (_, i) => midnight(6 - i)));
  const counts = v => [v.sessions, v.activeDays, v.responses, v.tokens];
  assert.deepEqual(counts(week), [1, 2, 3, 225]);
  assert.deepEqual(counts(homeStudioData(data, { days:30, project })), [2, 4, 5, 285]);
  const both = homeStudioData(data, { days:7 });
  assert.deepEqual(counts(both), [2, 2, 4, 325]);
  assert.equal(both.topModel, 'large');
  assert.deepEqual(counts(homeStudioData(data, { days:30 })), [3, 4, 6, 385]);
  assert.deepEqual(counts(homeStudioData(data)), [3, 7, 9, 800]);

  const all = homeStudioData(data, { project });
  assert.deepEqual(counts(all), [2, 6, 7, 300]);
  assert.deepEqual(all.heatmap, week.heatmap);
  assert.equal(all.heatmap.length, 26 * 7);
  assert.deepEqual(all.heatmap[0], { start:midnight(181), tokens:8, responses:1 });
  assert.deepEqual(all.heatmap.at(-1), { start:midnight(0), tokens:200, responses:1 });
  assert.equal(all.heatmap.reduce((sum, c) => sum + c.tokens, 0), 293);
  assert.ok(all.trend.length <= 30);
  assert.equal(all.trend[0].start, midnight(182));
  assert.equal(all.trend.at(-1).end, midnight(0));
  assert.equal(all.trend.reduce((sum, c) => sum + c.tokens, 0), all.tokens);
  assert.equal(all.trend.reduce((sum, c) => sum + c.responses, 0), all.responses);
});

test('Windows projects with matching parent and leaf names remain distinct', async t => {
  const { session, report } = await fixture(t);
  await session(1, 'C:\\one\\apps\\web', [[1, 'a', 21, 20, 10, 'a']]);
  await session(2, 'C:\\two\\apps\\web', [[0, 'b', 42, 40, 20, 'b']]);
  const data = await report();
  assert.deepEqual(homeStudioData(data).projects, ['one/apps/web', 'two/apps/web']);
  assert.equal(homeStudioData(data, { project:'two/apps/web' }).tokens, 42);
});

test('legacy snapshots, missing project/model labels and empty reports', async t => {
  const { session, report } = await fixture(t);
  const empty = homeStudioData(await report(), { days:30 });
  assert.deepEqual(empty.projects, []);
  assert.equal(empty.sessions, 0);
  assert.equal(empty.activeDays, 0);
  assert.equal(empty.topModel, null);
  assert.equal(empty.cacheHit, null);
  assert.equal(empty.trend.length, 30);
  assert.ok(empty.heatmap.every(c => !c.tokens && !c.responses));
  await session(1, '/work/legacy', [[1, 'old', 80, 70, 60], [0, 'old', 100, 85, 65]]);
  await session(2, '', [[0, '', 800, 0, 0, 'unknown']]);
  const data = await report();
  const old = homeStudioData(data, { project:'legacy' });
  assert.equal(old.sessions, 1);
  assert.equal(old.activeDays, 2);
  assert.equal(old.tokens, 100);
  assert.equal(old.responses, 0);
  assert.equal(old.topModel, 'old');
  assert.equal(homeStudioData(data, { project:'未知项目' }).topModel, null);
  assert.equal(homeStudioData(data).topModel, 'old');
});

test('account data uses UTC and preserves absent buckets separately from explicit zero', () => {
  const generatedAt = '2026-06-20T01:00:00Z';
  const report = { generatedAt, accountUsage:{state:'live',value:{
    observedAt:generatedAt, latestDate:'2026-06-19', dailySumMatchesLifetime:true,
    summary:{lifetimeTokens:300,peakDailyTokens:200,longestRunningTurnSec:100,currentStreakDays:1,longestStreakDays:2},
    daily:[{date:'2026-06-17',tokens:100},{date:'2026-06-18',tokens:0},{date:'2026-06-19',tokens:200}]
  }}};
  const all=homeStudioData(report,{source:'account'});
  assert.equal(all.tokens,300);
  assert.equal(all.activeDays,2);
  assert.equal(all.longestRunningTurnSec,100);
  assert.equal(all.heatmap.length,182);
  assert.deepEqual(all.heatmap.slice(-4).map(c=>[c.tokens,c.unknown]),[[100,false],[0,false],[200,false],[null,true]]);
  assert.equal(all.heatmap.at(-1).start,Date.parse('2026-06-20T00:00:00Z'));
  assert.deepEqual(all.accountDaily,[
    {date:'2026-06-17',tokens:100},{date:'2026-06-18',tokens:0},{date:'2026-06-19',tokens:200}
  ]);
  assert.deepEqual(all.accountTimeline.map(day=>[day.date,day.tokens,day.unknown]),[
    ['2026-06-17',100,false],['2026-06-18',0,false],['2026-06-19',200,false],['2026-06-20',null,true]
  ]);
  assert.equal(all.accountReportedDays,3);
  assert.equal(all.accountDailySum,300);
  assert.equal(all.accountCoverageStart,'2026-06-17');
  assert.equal(all.accountCoverageEnd,'2026-06-19');
  const week=homeStudioData(report,{source:'account',days:7,project:'not-applicable'});
  assert.equal(week.tokens,300);
  assert.equal(week.trend.length,7);
  assert.equal(week.trend.at(-1).tokens,null);
  assert.equal(week.trend.at(-1).unknown,true);
  assert.equal(week.trend.at(-2).unknown,false);
  assert.equal(week.accountTimeline.length,7);
  assert.equal(week.accountReportedDays,3);
  const none=homeStudioData({generatedAt},{source:'account'});
  assert.equal(none.tokens,null);
  assert.equal(none.activeDays,null);
  assert.equal(none.accountState,'unavailable');
  assert.equal(none.accountDaily.length,0);
  assert.equal(none.accountTimeline.length,1);
  assert.ok(none.accountTimeline[0].unknown);
  assert.ok(none.heatmap.every(c=>c.unknown && c.tokens===null));
});
