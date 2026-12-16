import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeAccountUsage, readAccountUsage, createAccountUsageCache } from '../desktop/account-usage.mjs';

const observed = new Date('2026-06-20T01:00:00Z');
const sample = () => ({
  summary:{lifetimeTokens:300,peakDailyTokens:200,longestRunningTurnSec:100,
    currentStreakDays:1,longestStreakDays:2},
  dailyUsageBuckets:[
    {startDate:'2026-06-19',tokens:200},
    {startDate:'2026-06-17',tokens:100}
  ],
  threadUsage:[{private:'must not appear'}]
});

test('normalize account totals independently from local statistics', () => {
  const result = normalizeAccountUsage(sample(), observed);
  assert.equal(result.summary.lifetimeTokens,300);
  assert.equal(result.dailyTokenSum,300);
  assert.equal(result.dailySumMatchesLifetime,true);
  assert.equal(result.timezone,'UTC');
  assert.deepEqual(result.daily,[{date:'2026-06-17',tokens:100},{date:'2026-06-19',tokens:200}]);
  assert.equal(result.todayTokens,null);
  assert.ok(!Object.hasOwn(result,'threadUsage'));
  assert.ok(!JSON.stringify(result).includes('must not appear'));
});

test('explicit zero differs from missing current day; partial coverage is not fabricated', () => {
  const input = sample();
  input.summary.lifetimeTokens = 500;
  input.dailyUsageBuckets.push({startDate:'2026-06-20',tokens:0});
  const result = normalizeAccountUsage(input, observed);
  assert.equal(result.todayTokens,0);
  assert.equal(result.dailySumMatchesLifetime,false);
  assert.equal(result.daily.length,3);
});

test('reject duplicate, impossible, future and invalid count rows', () => {
  for (const bad of [
    {startDate:'2026-06-17',tokens:1},
    {startDate:'2026-02-30',tokens:0},
    {startDate:'2026-06-21',tokens:0},
    {startDate:'2026-06-18',tokens:-1},
    {startDate:'2026-06-18',tokens:1.5},
    {startDate:'2026-06-18',tokens:1},
  ]) {
    const input = sample();
    input.dailyUsageBuckets.push(bad);
    assert.throws(() => normalizeAccountUsage(input, observed));
  }
  assert.throws(() => normalizeAccountUsage({summary:{lifetimeTokens:-1},dailyUsageBuckets:[]}, observed));
});

const launch = code => ({command:process.execPath,args:['--input-type=module','-e',code]});
test('RPC initializes before account read and strips unneeded payload', async () => {
  const code = `
    import {createInterface} from 'node:readline';
    const input = createInterface({input:process.stdin});
    let state = 0;
    const reply = (id,result) => console.log(JSON.stringify({id,result}));
    for await (const line of input) {
      const m=JSON.parse(line);
      if (m.method==='initialize' && state===0 && m.params.capabilities.experimentalApi) {
        state=1; reply(m.id,{});
      } else if (m.method==='initialized' && state===1) state=2;
      else if (m.method==='account/usage/read' && state===2) {
        state=3;
        reply(m.id,${JSON.stringify(sample())});
      } else {
        console.log(JSON.stringify({id:m.id,error:{message:'unexpected'}}));
      }
    }
  `;
  const result=await readAccountUsage({launch:launch(code),timeoutMs:5000});
  assert.equal(result.summary.lifetimeTokens,300);
  assert.equal(result.daily.length,2);
  assert.ok(!Object.hasOwn(result,'threadUsage'));
});

test('RPC error is sanitized', async () => {
  const code = `
    import {createInterface} from 'node:readline';
    for await (const line of createInterface({input:process.stdin})) {
      const m=JSON.parse(line);
      if (m.id) console.log(JSON.stringify({id:m.id,error:{message:'private server detail'}}));
    }
  `;
  await assert.rejects(readAccountUsage({launch:launch(code),timeoutMs:5000}), /^Error: initialize: RPC failed$/);
});

test('unresponsive process times out and is cleaned up', async () => {
  const code = "process.stdin.resume();";
  await assert.rejects(readAccountUsage({launch:launch(code),timeoutMs:300}), /timeout/);
});

test('account polling coalesces requests, expires failed snapshots and retries', async () => {
  let now = 1000, calls=0, fail=false;
  const cache = createAccountUsageCache({
    now:()=>now, intervalMs:100, retryMs:20, maxAgeMs:250,
    read:async()=>{ calls++; if(fail) throw Error('private'); return normalizeAccountUsage(sample(),observed); }
  });
  assert.deepEqual(cache.snapshot(), {state:'loading',value:null});
  await Promise.all([cache.refresh(),cache.refresh()]);
  assert.equal(calls,1);
  assert.equal(cache.snapshot().state,'live');
  now+=99; await cache.refresh(); assert.equal(calls,1);
  fail=true; now++; await cache.refresh();
  assert.equal(cache.snapshot().state,'stale');
  assert.equal(cache.snapshot().value.summary.lifetimeTokens,300);
  now+=150; assert.deepEqual(cache.snapshot(),{state:'unavailable',value:null});
  fail=false; await cache.refresh(); assert.equal(cache.snapshot().state,'live');
});
