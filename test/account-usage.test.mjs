import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeAccountUsage, readAccountIdentity, readAccountUsage, createAccountUsageCache } from '../desktop/account-usage.mjs';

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
test('RPC initializes, reads account identity, then reads and verifies account usage', async () => {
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
      else if (m.method==='account/read' && (state===2 || state===4)) {
        state++;
        reply(m.id,{userId:'user-1',account:{type:'chatgpt',email:'sample@example.com'}});
      } else if (m.method==='account/usage/read' && state===3) {
        state=4;
        reply(m.id,{"summary":{"lifetimeTokens":300,"peakDailyTokens":200,"longestRunningTurnSec":100,"currentStreakDays":1,"longestStreakDays":2},"dailyUsageBuckets":[{"startDate":"2026-06-19","tokens":200},{"startDate":"2026-06-17","tokens":100}],"threadUsage":[{"private":"must not appear"}]});
      } else {
        console.log(JSON.stringify({id:m.id,error:{message:'unexpected'}}));
      }
    }
  `;
  const result=await readAccountUsage({launch:launch(code),timeoutMs:5000});
  assert.equal(result.summary.lifetimeTokens,300);
  assert.equal(result.daily.length,2);
  assert.equal(result.accountIdentity,'user:user-1');
  assert.ok(!Object.hasOwn(result,'threadUsage'));
  assert.ok(!JSON.stringify(result).includes('sample@example.com'));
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


test('account identity is read from account/read without exposing account metadata', async () => {
  const code = `
    import {createInterface} from 'node:readline';
    for await (const line of createInterface({input:process.stdin})) {
      const m=JSON.parse(line);
      if (m.method==='initialize') console.log(JSON.stringify({id:m.id,result:{}}));
      else if (m.method==='account/read') console.log(JSON.stringify({id:m.id,result:{
        userId:'user-42',account:{type:'chatgpt',email:'private@example.com',planType:'plus'}
      }}));
    }
  `;
  assert.equal(await readAccountIdentity({launch:launch(code),timeoutMs:5000}), 'user:user-42');
});

test('account usage is rejected when the account changes during the request', async () => {
  const code = `
    import {createInterface} from 'node:readline';
    let reads=0;
    for await (const line of createInterface({input:process.stdin})) {
      const m=JSON.parse(line);
      if (m.method==='initialize') console.log(JSON.stringify({id:m.id,result:{}}));
      else if (m.method==='account/read') {
        reads++;
        console.log(JSON.stringify({id:m.id,result:{
          userId:reads===1?'user-a':'user-b',account:{type:'chatgpt'}
        }}));
      } else if (m.method==='account/usage/read') {
        console.log(JSON.stringify({id:m.id,result:{"summary":{"lifetimeTokens":300,"peakDailyTokens":200,"longestRunningTurnSec":100,"currentStreakDays":1,"longestStreakDays":2},"dailyUsageBuckets":[]}}));
      }
    }
  `;
  const identities=[];
  await assert.rejects(
    readAccountUsage({launch:launch(code),timeoutMs:5000,onIdentity:id=>identities.push(id)}),
    /Account changed during usage read/
  );
  assert.deepEqual(identities,['user:user-a','user:user-b']);
});

test('account/updated notifications invalidate an in-flight usage response', async () => {
  const code = `
    import {createInterface} from 'node:readline';
    for await (const line of createInterface({input:process.stdin})) {
      const m=JSON.parse(line);
      if (m.method==='initialize') console.log(JSON.stringify({id:m.id,result:{}}));
      else if (m.method==='account/read') {
        console.log(JSON.stringify({id:m.id,result:{userId:'user-a',account:{type:'chatgpt'}}}));
      } else if (m.method==='account/usage/read') {
        console.log(JSON.stringify({method:'account/updated',params:{authMode:'chatgpt'}}));
        console.log(JSON.stringify({id:m.id,result:{"summary":{"lifetimeTokens":300,"peakDailyTokens":200,"longestRunningTurnSec":100,"currentStreakDays":1,"longestStreakDays":2},"dailyUsageBuckets":[]}}));
      }
    }
  `;
  const identities=[];
  await assert.rejects(
    readAccountUsage({launch:launch(code),timeoutMs:5000,onIdentity:id=>identities.push(id)}),
    /Account changed during usage read/
  );
  assert.ok(identities.includes(null));
});

test('account cache clears on identity changes, sign-out and invalidated in-flight results', async () => {
  let now=1000, identity='user-a', holdIdentity=false, releaseIdentity;
  const cache=createAccountUsageCache({
    now:()=>now, intervalMs:5000, retryMs:20, maxAgeMs:250, identityIntervalMs:50,
    readIdentity:async()=>{
      if (holdIdentity) await new Promise(resolve=>{ releaseIdentity=resolve; });
      return identity;
    },
    read:async()=>({accountIdentity:identity,owner:identity})
  });
  await cache.refresh();
  assert.equal(cache.snapshot().value.owner,'user-a');

  identity='user-b';
  holdIdentity=true;
  now+=50;
  const checking=cache.checkIdentity();
  assert.deepEqual(cache.snapshot(),{state:'loading',value:null});
  releaseIdentity();
  await checking;
  await cache.refresh();
  holdIdentity=false;
  assert.equal(cache.snapshot().value.owner,'user-b');

  identity=null;
  now+=50;
  await cache.checkIdentity();
  assert.deepEqual(cache.snapshot(),{state:'unavailable',value:null});

  let finishRead, started;
  const startedPromise=new Promise(resolve=>{started=resolve;});
  const pendingCache=createAccountUsageCache({
    readIdentity:async()=>'user-a',
    read:async({onIdentity})=>{
      onIdentity('user-a');
      started();
      await new Promise(resolve=>{finishRead=resolve;});
      return {accountIdentity:'user-a',owner:'stale'};
    }
  });
  const pending=pendingCache.refresh();
  await startedPromise;
  pendingCache.invalidate();
  finishRead();
  await pending;
  assert.deepEqual(pendingCache.snapshot(),{state:'unavailable',value:null});
});


test('usage retry backoff applies even without a snapshot and resets only for a different identity', async () => {
  let now=1000, calls=0, identity='a', fail=true;
  const cache=createAccountUsageCache({
    now:()=>now, retryMs:60000, identityIntervalMs:10000,
    readIdentity:async()=>identity,
    read:async()=>{ calls++; if(fail) throw Error('offline'); return {accountIdentity:identity}; }
  });
  await cache.refresh();
  assert.equal(calls,1);
  assert.deepEqual(cache.snapshot(),{state:'unavailable',value:null});
  now+=5000; await cache.refresh(); assert.equal(calls,1);
  now+=54999; await cache.refresh(); assert.equal(calls,1);
  now++; await cache.refresh(); assert.equal(calls,2);
  identity='b'; fail=false; now+=10000;
  await cache.refresh(); assert.equal(calls,3);
  assert.equal(cache.snapshot().state,'live');
});
