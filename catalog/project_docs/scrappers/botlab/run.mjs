import { createRequire } from 'node:module';
const req = createRequire('/home/flylord/projects/ponude/app/api/package.json');
const puppeteer = req('puppeteer-core');
const { chromium } = createRequire('/home/flylord/projects/ponude/app/node_modules/.pnpm/playwright-core@1.65.0/node_modules/playwright-core/package.json')('playwright-core');
const U = (l) => `http://127.0.0.1:8765/?l=${l}`;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const which = process.argv[2];
if (which === 'cdp-puppeteer') {
  const v = await (await fetch('http://127.0.0.1:9222/json/version')).json();
  const b = await puppeteer.connect({ browserWSEndpoint: v.webSocketDebuggerUrl, defaultViewport: null });
  const p = await b.newPage(); await p.goto(U(which)); await wait(5000); await p.close(); await b.disconnect();
}
if (which === 'cdp-raw') {
  const t = await (await fetch(`http://127.0.0.1:9222/json/new?${U(which)}`, { method: 'PUT' })).json();
  await wait(6000); await fetch(`http://127.0.0.1:9222/json/close/${t.id}`);
}
if (which.startsWith('pptr-launch')) {
  const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: which.endsWith('headless'), userDataDir: '/tmp/claude-1000/-home-flylord-projects-ponude/7ef484f0-9319-47ae-80f3-a111ff3050d7/scratchpad/botlab/prof-pptr' });
  const p = await b.newPage(); await p.goto(U(which)); await wait(5000); await b.close();
}
if (which.startsWith('pw-')) {
  const b = await chromium.launch({ headless: which.endsWith('headless'), channel: which.includes('chrome') ? 'chrome' : undefined });
  const p = await b.newPage(); await p.goto(U(which)); await wait(5000); await b.close();
}
