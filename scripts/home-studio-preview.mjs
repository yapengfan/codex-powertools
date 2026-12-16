import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createSidebarMounter } from '../desktop/mount-sidebar.mjs';
import { mockReport } from './home-studio-fixture.mjs';

// Build a standalone demo of the production renderer. No CDP, local logs or account.
export async function previewHtml() {
  const shell = await readFile(new URL('./home-studio-preview.html', import.meta.url), 'utf8');
  const periods = await readFile(new URL('../desktop/periods.mjs', import.meta.url), 'utf8');
  let script;
  const mount = await createSidebarMounter({
    home:'demo', offline:true, build:{ version:'0.4.0' }, localHomes:async () => ['demo'],
    readCodexLocale:async () => null, buildReport:async () => ({ generatedAt:new Date().toISOString() }),
    runOnPages:async (_, install, payload, helpers) => {
      // Compute sample dates in the viewer's time zone, even if the file is opened later.
      script = [
        periods, mockReport.toString(),
        'const payload = ' + JSON.stringify(payload) + ';',
        'payload.report = mockReport();',
        '(' + install + ')(payload,' + helpers.join(',') + ');'
      ].join('\n');
      return [];
    }
  });
  await mount();
  return shell.replace('/* renderer */', () => script.replace(/<\/script/gi, '<\\/script'));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const out = new URL('../dist/home-studio.html', import.meta.url);
  await mkdir(new URL('.', out), { recursive:true });
  await writeFile(out, await previewHtml());
  console.log(fileURLToPath(out));
}
