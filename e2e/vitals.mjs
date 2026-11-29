// Core Web Vitals under Lighthouse's mobile profile (Slow 4G + 4x CPU), cold
// cache, measured with the browser's own PerformanceObserver APIs.
// Used because Lighthouse 13.6 could not record traces with Chrome 158 here.
//   BASE=http://localhost:4000 node vitals.mjs / /products /product/12
import { chromium } from 'playwright-core';

const BASE = process.env.BASE || 'http://localhost:4000';
const paths = (process.argv.slice(2).length ? process.argv.slice(2) : ['home']).map((p) => (p === 'home' ? '/' : '/' + p.replace(/^\/+/, '')));
const RUNS = Number(process.env.RUNS || 3);
const browser = await chromium.launch({ channel: process.env.CHANNEL || 'chrome', headless: true });

async function measure(path) {
  const ctx = await browser.newContext({ viewport: { width: 412, height: 823 }, deviceScaleFactor: 1.75, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 150, downloadThroughput: (1.6 * 1024 * 1024) / 8, uploadThroughput: (750 * 1024) / 8 });
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  let bytes = 0;
  cdp.on('Network.loadingFinished', (e) => (bytes += e.encodedDataLength));
  await page.addInitScript(() => {
    const v = (window.__v = { lcp: 0, cls: 0, longTasks: [], fcp: 0 });
    new PerformanceObserver((l) => l.getEntries().forEach((e) => (v.lcp = e.startTime))).observe({ type: 'largest-contentful-paint', buffered: true });
    new PerformanceObserver((l) => l.getEntries().forEach((e) => { if (!e.hadRecentInput) v.cls += e.value; })).observe({ type: 'layout-shift', buffered: true });
    new PerformanceObserver((l) => l.getEntries().forEach((e) => v.longTasks.push([e.startTime, e.duration]))).observe({ type: 'longtask', buffered: true });
    new PerformanceObserver((l) => l.getEntries().forEach((e) => { if (e.name === 'first-contentful-paint') v.fcp = e.startTime; })).observe({ type: 'paint', buffered: true });
  });
  await page.goto(BASE + path, { waitUntil: 'load' });
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(1500);
  const v = await page.evaluate(() => window.__v);
  // TBT as Lighthouse defines it: blocking part (>50ms) of long tasks after FCP.
  const tbt = v.longTasks.filter(([s]) => s >= v.fcp).reduce((a, [, d]) => a + Math.max(0, d - 50), 0);
  await ctx.close();
  return { fcp: v.fcp, lcp: v.lcp, cls: v.cls, tbt, kb: bytes / 1024 };
}

const median = (xs) => xs.sort((a, b) => a - b)[Math.floor(xs.length / 2)];
for (const p of paths) {
  const runs = [];
  for (let i = 0; i < RUNS; i++) runs.push(await measure(p));
  const m = (k) => median(runs.map((r) => r[k]));
  console.log(`${p.padEnd(14)} FCP ${(m('fcp') / 1000).toFixed(2)}s  LCP ${(m('lcp') / 1000).toFixed(2)}s  CLS ${m('cls').toFixed(3)}  TBT ${Math.round(m('tbt'))}ms  transfer ${Math.round(m('kb'))} KB  (median of ${RUNS})`);
}
await browser.close();
