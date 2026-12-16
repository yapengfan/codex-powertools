import { Worker, parentPort, workerData } from 'node:worker_threads';
import path from 'node:path';
import { buildReport } from './report.mjs';

// Keep both caches in the worker. Only the finished, serializable reports
// cross the thread boundary, never the raw history or the file caches.
function scanner(build, cache) {
  const all = cache ? new Map() : undefined;
  const current = cache ? new Map() : undefined;
  return async ({ homes, currentHome, now }) => {
    const unique = [...new Set(homes.map(dir => path.resolve(dir)))];
    const total = build({ homes:unique, cache:all, now });
    if (unique.length === 1 && unique[0] === path.resolve(currentHome)) {
      current?.clear();
      const report = await total;
      return [report, report];
    }
    return Promise.all([total, build({ home:currentHome, cache:current, now })]);
  };
}

if (workerData?.task === 'powertools-history') {
  const scan = scanner(buildReport, workerData.cache);
  parentPort.on('message', async job => {
    try { parentPort.postMessage({ reports:await scan(job) }); }
    catch (error) { parentPort.postMessage({ error:String(error.message) }); }
  });
}

// The mounter coalesces all callers into a single in-flight scan.
export function createReportScanner(values) {
  const cache = values.cache !== false;
  if (values.buildReport || (!values.watch && !values.progressive)) return scanner(values.buildReport ?? buildReport, cache);
  let worker;
  function scan(job) {
    return new Promise((resolve, reject) => {
      const thread = worker ??= new Worker(new URL(import.meta.url),
        { execArgv:[], workerData:{ task:'powertools-history', cache } });
      thread.ref();
      function cleanup() {
        thread.off('message', received);
        thread.off('error', failed);
        thread.off('exit', exited);
        thread.unref();
      }
      function failed(error) {
        cleanup();
        worker = undefined;
        reject(error);
      }
      function exited(code) { failed(Error('History worker exited: ' + code)); }
      function received(result) {
        cleanup();
        if (result.error != null) reject(Error(result.error));
        else resolve(result.reports);
      }
      thread.once('message', received);
      thread.once('error', failed);
      thread.once('exit', exited);
      thread.postMessage(job);
    });
  }
  scan.close = () => worker?.terminate();
  return scan;
}
