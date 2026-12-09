import { createRequire } from 'node:module';
const puppeteer = createRequire('/home/flylord/projects/ponude/app/api/package.json')('puppeteer-core');
const b = await puppeteer.connect({ browserWSEndpoint: 'ws://127.0.0.1:9333' });
const ctx = await b.createBrowserContext();
const p = await ctx.newPage();
await p.goto('http://127.0.0.1:8765/?l=lightpanda', { waitUntil: 'load' });
await new Promise((r) => setTimeout(r, 5000));
console.log(await p.evaluate('document.getElementById("s").textContent'));
await p.close(); await ctx.close(); await b.disconnect();
