import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { prepareInstall, runWindowsInstallTransaction } from '../desktop/agent.mjs';
import { startWindowsAutostartScript } from '../desktop/win32.mjs';

const makeRoot = () => mkdtemp(path.join(tmpdir(), 'codex-install-rollback-'));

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
        },
        registerAutostart:async()=>{
          autostart = { registered:true, command:'powershell.exe -File new-start-agent.ps1 --port 9444' };
          if (failureStage === 'register') throw Error('autostart registration failure');
        },
        startSupervisor:async()=>{
          if (failureStage === 'start') return { running:false };
          running = true;
          return { running:true };
        },
        stopSupervisor:async()=>{ running = false; return true; },
        readSupervisorState:async()=>({ running:true }),
        readAutostart:async()=>({...autostart}),
        restoreAutostart:async(_name, previous)=>{ autostart = {...previous}; },
        launchPrevious:async()=> {
          oldLaunches++;
          assert.equal(await readFile(startScriptPath, 'utf8'), 'old-start-script-with-original-node-and-args');
          running = true;
          return { running:true };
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
    readStateImpl:async()=>({running:++reads>=2}),
    delayImpl:async()=>{}
  });
  assert.equal(command,'powershell.exe');
  assert.deepEqual(args.slice(-2),['-File','C:\\old start-agent.ps1']);
  assert.equal(state.running,true);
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
    activate:async()=>{ await writeFile(launcherPath, 'new-launcher'); },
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
