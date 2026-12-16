import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { copyFile, mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { prepareInstall, runWindowsInstallTransaction } from '../desktop/agent.mjs';
import { startWindowsAutostartScript, readWindowsSupervisorState, waitForWindowsDaemonReady, startWindowsSupervisor, stopWindowsSupervisor, readWindowsAutostartSnapshot, restoreWindowsAutostart, registerWindowsAutostart } from '../desktop/win32.mjs';

const makeRoot = () => mkdtemp(path.join(tmpdir(), 'codex-install-rollback-'));
const ready = release => ({running:true, ready:true, readyRelease:release, supervisorAlive:true, childAlive:true, startedAt:100});

test('prepareInstall retains the active release as the previous Windows version', async t => {
  const runtimeRoot = await makeRoot();
  const sourceRoot = await makeRoot();
  t.after(() => Promise.all([
    rm(runtimeRoot, { recursive:true, force:true }),
    rm(sourceRoot, { recursive:true, force:true })
  ]));
  await mkdir(path.join(runtimeRoot, 'versions', 'old-version'), { recursive:true });
  await writeFile(path.join(runtimeRoot, 'boot.json'), JSON.stringify({
    active:'old-version', previous:null, started:false, restartPid:null,
    deferred:false, staged:null, available:null, lastCheck:0, notice:''
  }));
  await mkdir(path.join(sourceRoot, 'desktop'), { recursive:true });
  await writeFile(path.join(sourceRoot, 'package.json'), JSON.stringify({ name:'codex-powertools', version:'0.4.1' }));
  await writeFile(path.join(sourceRoot, 'desktop', 'managed.mjs'), 'export async function start() {}');
  await writeFile(path.join(sourceRoot, 'desktop', 'launcher.mjs'), 'export const launcher = true;');
  await writeFile(path.join(sourceRoot, 'desktop', 'win32-supervisor.mjs'), 'export const supervisor = true;');

  const activate = await prepareInstall(runtimeRoot, sourceRoot, { preservePrevious:true });
  await activate();
  const state = JSON.parse(await readFile(path.join(runtimeRoot, 'boot.json'), 'utf8'));
  assert.equal(state.previous, 'old-version');
  assert.notEqual(state.active, 'old-version');
  assert.equal(state.started, false);
});

test('Windows install transaction restores files, exact startup command and running old service at every failure stage', async t => {
  for (const failureStage of ['activate', 'register', 'start']) {
    const runtimeRoot = await makeRoot();
    try {
      const startScriptPath = path.join(runtimeRoot, 'start-agent.ps1');
      const oldFiles = new Map([
        [path.join(runtimeRoot, 'launcher.mjs'), 'old-launcher'],
        [path.join(runtimeRoot, 'supervisor.mjs'), 'old-supervisor'],
        [startScriptPath, 'old-start-script-with-original-node-and-args'],
        [path.join(runtimeRoot, 'boot.json'), JSON.stringify({active:'old-version',previous:null,started:false})],
        [path.join(runtimeRoot, 'release.pub'), 'old-release-key']
      ]);
      for (const [file, content] of oldFiles) await writeFile(file, content);
      let autostart = { registered:true, command:'powershell.exe -File old-start-agent.ps1 -port 9333' };
      let running = true;
      let oldLaunches = 0;
      let legacyTaskRemoved = false;

      await assert.rejects(runWindowsInstallTransaction({
        runtimeRoot,
        startScriptPath,
        activate:async()=>{
          for (const file of oldFiles.keys()) await writeFile(file, 'new-version-content');
          if (failureStage === 'activate') throw Error('activation failure');
          return 'new-version';
        },
        registerAutostart:async()=>{
          autostart = { registered:true, command:'powershell.exe -File new-start-agent.ps1 --port 9444' };
          if (failureStage === 'register') throw Error('autostart registration failure');
        },
        startSupervisor:async expected=>{
          assert.equal(expected,'new-version');
          if (failureStage === 'start') return { running:true, supervisorAlive:true, childAlive:false };
          running = true;
          return ready(expected);
        },
        stopSupervisor:async()=>{ running = false; return true; },
        readSupervisorState:async()=>({ running:true }),
        readAutostart:async()=>({...autostart}),
        restoreAutostart:async(_name, previous)=>{ autostart = {...previous}; },
        launchPrevious:async(_script,_root,expected)=> {
          assert.equal(expected,'old-version');
          oldLaunches++;
          assert.equal(await readFile(startScriptPath, 'utf8'), 'old-start-script-with-original-node-and-args');
          running = true;
          return ready(expected);
        },
        removeLegacyTask:async()=>{ legacyTaskRemoved = true; }
      }), /安装失败，已恢复上一版本/);

      for (const [file, content] of oldFiles) {
        assert.equal(await readFile(file, 'utf8'), content, failureStage + ': ' + path.basename(file));
      }
      assert.deepEqual(autostart, { registered:true, command:'powershell.exe -File old-start-agent.ps1 -port 9333' });
      assert.equal(running, true);
      assert.equal(oldLaunches, 1);
      assert.equal(legacyTaskRemoved, false);
    } finally {
      await rm(runtimeRoot, { recursive:true, force:true });
    }
  }
});

test('Windows install transaction removes partial first-install files when startup fails', async t => {
  const runtimeRoot = await makeRoot();
  t.after(() => rm(runtimeRoot, { recursive:true, force:true }));
  const startScriptPath = path.join(runtimeRoot, 'start-agent.ps1');
  let autostart = { registered:false, command:'' };
  let launches = 0;

  await assert.rejects(runWindowsInstallTransaction({
    runtimeRoot,
    startScriptPath,
    activate:async()=>{
      await writeFile(path.join(runtimeRoot, 'launcher.mjs'), 'new-launcher');
      await writeFile(startScriptPath, 'new-start-script');
      return 'new-version';
    },
    registerAutostart:async()=>{ autostart = { registered:true, command:'new-command' }; },
    startSupervisor:async()=>({ running:false }),
    stopSupervisor:async()=>true,
    readSupervisorState:async()=>({ running:false }),
    readAutostart:async()=>({ ...autostart }),
    restoreAutostart:async(_name, previous)=>{ autostart = { ...previous }; },
    launchPrevious:async()=>{ launches++; return { running:true }; }
  }), /安装失败，已恢复上一版本/);

  await assert.rejects(readFile(path.join(runtimeRoot, 'launcher.mjs'), 'utf8'));
  await assert.rejects(readFile(startScriptPath, 'utf8'));
  assert.deepEqual(autostart, { registered:false, command:'' });
  assert.equal(launches, 0);
});

test('Windows install transaction does not touch files when the old service cannot stop', async t => {
  const runtimeRoot = await makeRoot();
  t.after(() => rm(runtimeRoot, { recursive:true, force:true }));
  const launcherPath = path.join(runtimeRoot, 'launcher.mjs');
  await writeFile(launcherPath, 'old-launcher');
  let activated = false;

  await assert.rejects(runWindowsInstallTransaction({
    runtimeRoot,
    startScriptPath:path.join(runtimeRoot, 'start-agent.ps1'),
    activate:async()=>{ activated = true; },
    registerAutostart:async()=>{},
    startSupervisor:async()=>({ running:true }),
    stopSupervisor:async()=>false,
    readSupervisorState:async()=>({ running:true }),
    readAutostart:async()=>({ registered:false, command:'' }),
    restoreAutostart:async()=>{},
    launchPrevious:async()=>({ running:true })
  }), /旧版守护尚未退出/);

  assert.equal(activated, false);
  assert.equal(await readFile(launcherPath, 'utf8'), 'old-launcher');
});

test('rollback launch executes the restored startup script and verifies the supervisor', async () => {
  let command, args, reads=0;
  const state = await startWindowsAutostartScript({
    startScriptPath:'C:\\old start-agent.ps1',
    runtimeRoot:'C:\\Codex Powertools',
    execFileImpl:async(file, argv, options)=>{
      command=file; args=argv;
      assert.equal(options.windowsHide,true);
    },
    expectedRelease:'old-version',
    clearReadyImpl:async()=>{},
    now:()=>100,
    readStateImpl:async()=>++reads>=2 ? ready('old-version') : {running:true,supervisorAlive:true,childAlive:false},
    delayImpl:async()=>{}
  });
  assert.equal(command,'powershell.exe');
  assert.deepEqual(args.slice(-2),['-File','C:\\old start-agent.ps1']);
  assert.equal(state.ready,true);
  assert.equal(reads,2);
});

test('rollback reports incomplete and does not replace runtime files if the new supervisor cannot stop', async t => {
  const runtimeRoot = await makeRoot();
  t.after(() => rm(runtimeRoot, { recursive:true, force:true }));
  const launcherPath = path.join(runtimeRoot, 'launcher.mjs');
  await writeFile(launcherPath, 'old-launcher');
  let stopCalls=0, launchedPrevious=false;
  let autostart={registered:true,command:'old-command'};

  await assert.rejects(runWindowsInstallTransaction({
    runtimeRoot,
    startScriptPath:path.join(runtimeRoot, 'start-agent.ps1'),
    activate:async()=>{ await writeFile(launcherPath, 'new-launcher'); return 'new-version'; },
    registerAutostart:async()=>{ autostart={registered:true,command:'new-command'}; },
    startSupervisor:async()=>({running:false}),
    stopSupervisor:async()=>++stopCalls===1,
    readSupervisorState:async()=>({running:true}),
    readAutostart:async()=>({registered:true,command:'old-command'}),
    restoreAutostart:async(_name,previous)=>{autostart={...previous};},
    launchPrevious:async()=>{launchedPrevious=true;return {running:true};}
  }), /自动回滚不完整/);

  assert.equal(await readFile(launcherPath,'utf8'),'new-launcher');
  assert.deepEqual(autostart,{registered:true,command:'old-command'});
  assert.equal(launchedPrevious,false);
});


test('readiness requires a live child, matching PID, release and launch epoch', async t => {
  const root=await makeRoot();
  t.after(()=>rm(root,{recursive:true,force:true}));
  const put=(name,value)=>writeFile(path.join(root,name),JSON.stringify(value));
  const read=()=>readWindowsSupervisorState(root,{isAlive:pid=>[10,20].includes(pid)});
  await put('boot.json',{active:'new-version'});
  await put('supervisor.pid',{supervisorPid:10,childPid:null,startedAt:100});
  assert.equal((await read()).running,true);
  assert.equal((await read()).ready,false);
  await put('supervisor.pid',{supervisorPid:10,childPid:20,startedAt:100});
  for (const marker of [
    {pid:21,release:'new-version',readyAt:101,phase:'waiting'},
    {pid:20,release:'old-version',readyAt:101,phase:'waiting'},
    {pid:20,release:'new-version',readyAt:99,phase:'waiting'},
    {pid:20,release:'new-version',readyAt:101,phase:'invalid'}
  ]) {
    await put('daemon-ready.json',marker);
    assert.equal((await read()).ready,false);
  }
  await put('daemon-ready.json',{pid:20,release:'new-version',readyAt:101,phase:'waiting'});
  assert.equal((await read()).ready,true);
  const deadChild=await readWindowsSupervisorState(root,{isAlive:pid=>pid===10});
  assert.equal(deadChild.running,true);
  assert.equal(deadChild.ready,false);
  await put('boot.json',{active:'old-version'});
  assert.equal((await read()).ready,false);
});

test('wait for readiness rejects supervisor-only, wrong release and stale launch', async () => {
  const statuses=[
    {running:true,supervisorAlive:true,childAlive:false},
    {...ready('old-version'),supervisorPid:10},
    {...ready('new-version'),supervisorPid:10,startedAt:99},
    {...ready('new-version'),supervisorPid:11},
    {...ready('new-version'),supervisorPid:10}
  ];
  let reads=0;
  const state=await waitForWindowsDaemonReady('unused',{
    expectedRelease:'new-version',startedAfter:100,supervisorPid:10,
    readStateImpl:async()=>statuses[reads++],delayImpl:async()=>{},attempts:5
  });
  assert.equal(reads,5);
  assert.equal(state.ready,true);
  const wrong=await waitForWindowsDaemonReady('unused',{
    expectedRelease:'new-version',readStateImpl:async()=>ready('old-version'),
    delayImpl:async()=>{},attempts:1
  });
  assert.equal(wrong.ready,false);
});

test('rollback never claims success for a restored legacy supervisor without a ready worker', async t => {
  const root=await makeRoot();
  t.after(()=>rm(root,{recursive:true,force:true}));
  const boot=path.join(root,'boot.json');
  await writeFile(boot,JSON.stringify({active:'old-version'}));
  let restored=false;
  await assert.rejects(runWindowsInstallTransaction({
    runtimeRoot:root,startScriptPath:path.join(root,'start-agent.ps1'),
    activate:async()=>{await writeFile(boot,JSON.stringify({active:'new-version'})); return 'new-version';},
    registerAutostart:async()=>{},
    startSupervisor:async()=>ready('old-version'),
    stopSupervisor:async()=>true,
    readSupervisorState:async()=>({running:true}),
    readAutostart:async()=>({registered:false,command:''}),
    restoreAutostart:async()=>{},
    launchPrevious:async(_script,_root,expected)=>{
      assert.equal(expected,'old-version');
      restored=true;
      return {running:true,supervisorAlive:true,childAlive:true,ready:false};
    }
  }),/旧版文件已恢复，但旧版守护未报告可验证的版本就绪状态/);
  assert.equal(restored,true);
  assert.equal(JSON.parse(await readFile(boot,'utf8')).active,'old-version');
});


test('Windows isolated real supervisor waits for the launcher worker health handshake', {
  skip:process.platform !== 'win32' ? 'Windows process integration' : false,
  timeout:90000
}, async t => {
  const root=await makeRoot();
  t.after(async()=>{
    try { assert.equal(await stopWindowsSupervisor(root),true); }
    finally { await rm(root,{recursive:true,force:true}); }
  });
  const release='0.4.0-integration';
  const workerDir=path.join(root,'versions',release,'desktop');
  await mkdir(workerDir,{recursive:true});
  await copyFile(new URL('../desktop/launcher.mjs',import.meta.url),path.join(root,'launcher.mjs'));
  const supervisorPath=path.join(root,'supervisor.mjs');
  await copyFile(new URL('../desktop/win32-supervisor.mjs',import.meta.url),supervisorPath);
  await writeFile(path.join(root,'boot.json'),JSON.stringify({active:release,previous:null,started:false}));
  await writeFile(path.join(workerDir,'managed.mjs'),[
    'import {setTimeout as delay} from "node:timers/promises";',
    'export async function start({health}) {',
    '  await delay(600);',
    '  health("waiting");',
    '  await delay(30000);',
    '}'
  ].join('\n'));
  const state=await startWindowsSupervisor({
    nodePath:process.execPath,supervisorPath,runtimeRoot:root,expectedRelease:release
  });
  assert.equal(state.ready,true);
  assert.equal(state.readyRelease,release);
  const marker=JSON.parse(await readFile(path.join(root,'daemon-ready.json'),'utf8'));
  assert.equal(marker.pid,state.childPid);
  assert.equal(marker.phase,'waiting');
  assert.equal(marker.release,release);
  assert.ok(marker.readyAt>=state.startedAt);
});


test('Windows real registry supports missing entries, idempotent deletion and exact command restoration', {
  skip:process.platform !== 'win32' ? 'Windows registry integration' : false
}, async t => {
  const root=await makeRoot();
  const name='CodexPowertoolsAgent_Test_'+randomUUID();
  const absent={registered:false,command:''};
  t.after(async()=>{
    try { await restoreWindowsAutostart(name,absent); }
    finally { await rm(root,{recursive:true,force:true}); }
  });
  assert.deepEqual(await readWindowsAutostartSnapshot(name),absent);
  assert.deepEqual(await restoreWindowsAutostart(name,absent),absent);
  const registered=await registerWindowsAutostart({
    name,startScriptPath:path.join(root,"start agent.ps1"),nodePath:process.execPath,
    supervisorPath:path.join(root,'supervisor.mjs'),daemonArgs:['--port','19333'],
    removeLegacyTask:false
  });
  const original={registered:true,command:registered.command};
  assert.deepEqual(await readWindowsAutostartSnapshot(name),original);
  assert.deepEqual(await restoreWindowsAutostart(name,absent),absent);
  assert.deepEqual(await readWindowsAutostartSnapshot(name),absent);
  assert.deepEqual(await restoreWindowsAutostart(name,absent),absent);
  assert.deepEqual(await restoreWindowsAutostart(name,original),original);
  assert.deepEqual(await readWindowsAutostartSnapshot(name),original);
});

test('Windows first-install transaction handles an absent real autostart value and removes it on failure', {
  skip:process.platform !== 'win32' ? 'Windows registry integration' : false,
  timeout:90000
}, async t => {
  for (const failure of [null,'activate','start']) {
    const root=await makeRoot();
    const name='CodexPowertoolsAgent_Test_'+randomUUID();
    const absent={registered:false,command:''};
    const startScriptPath=path.join(root,'start-agent.ps1');
    const boot=path.join(root,'boot.json');
    const release='new-version';
    try {
      assert.deepEqual(await readWindowsAutostartSnapshot(name),absent);
      const transaction=runWindowsInstallTransaction({
        runtimeRoot:root,startScriptPath,autostartName:name,
        activate:async()=>{
          await writeFile(boot,JSON.stringify({active:release}));
          if(failure==='activate') throw Error('injected activation failure');
          return release;
        },
        registerAutostart:()=>registerWindowsAutostart({
          name,startScriptPath,nodePath:process.execPath,
          supervisorPath:path.join(root,'supervisor.mjs'),removeLegacyTask:false
        }),
        startSupervisor:async expected=>{
          assert.equal(expected,release);
          assert.equal((await readWindowsAutostartSnapshot(name)).registered,true);
          return failure==='start' ? {running:false} : ready(release);
        },
        stopSupervisor:async()=>true,
        readSupervisorState:async()=>({running:false}),
        readAutostart:readWindowsAutostartSnapshot,
        restoreAutostart:restoreWindowsAutostart,
        launchPrevious:async()=>assert.fail('No previous service on first install')
      });
      if(failure) {
        await assert.rejects(transaction,/安装失败，已恢复上一版本/);
        assert.deepEqual(await readWindowsAutostartSnapshot(name),absent);
        await assert.rejects(readFile(boot),{code:'ENOENT'});
        await assert.rejects(readFile(startScriptPath),{code:'ENOENT'});
      } else {
        assert.equal((await transaction).ready,true);
        assert.equal((await readWindowsAutostartSnapshot(name)).registered,true);
        assert.equal(JSON.parse(await readFile(boot,'utf8')).active,release);
      }
    } finally {
      try { await restoreWindowsAutostart(name,absent); }
      finally { await rm(root,{recursive:true,force:true}); }
    }
  }
});
