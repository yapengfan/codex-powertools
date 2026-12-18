import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { discoverWindowsCodexTarget, launchWindowsCodexWithCdp, launchWindowsIfIdle, listWindowsCodexProcesses } from './win32.mjs';

// Run only from the opt-in login script. Never restart an existing conversation.
export async function launchAtLogin({ port, app }, {
  discover = discoverWindowsCodexTarget,
  list = listWindowsCodexProcesses,
  launch = launchWindowsCodexWithCdp
} = {}) {
  if (!/^[1-9]\d{0,4}$/.test(port) || Number(port) > 65535) return 'no-fixed-port';
  const target = await discover(app);
  if (!target) return 'no-target';
  if ((await list(target)).length) return 'already-running';
  return launchWindowsIfIdle(target, port, { list, launch });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { values } = parseArgs({ options: { port:{ type:'string' }, app:{ type:'string' }, home:{ type:'string' } } });
  console.log(new Date().toISOString(), await launchAtLogin(values));
}
