// End-to-end check of the real workflows in a real browser (Microsoft Edge),
// at phone width. Usage: BASE=http://localhost:4000 node run.mjs
// Needs a chief admin: ADMIN_USER / ADMIN_PASS.
import fs from 'node:fs';
import { chromium } from 'playwright-core';

const BASE = process.env.BASE || 'http://localhost:4000';
const ADMIN_USER = process.env.ADMIN_USER || 'e2echief';
const ADMIN_PASS = process.env.ADMIN_PASS || 'E2e-Chief-2026';
const WIDTH = Number(process.env.WIDTH || 400);
fs.mkdirSync('shots', { recursive: true });

const browser = await chromium.launch({ channel: 'msedge', headless: true });
const ctx = await browser.newContext({ viewport: { width: WIDTH, height: 860 }, deviceScaleFactor: 2, isMobile: WIDTH < 768, hasTouch: WIDTH < 768, acceptDownloads: true });
const page = await ctx.newPage();
const problems = [];
const passed = [];
page.on('console', (m) => m.type() === 'error' && !page.url().includes('no-such-page') && problems.push(`console: ${m.text()} @ ${page.url()}`));
page.on('pageerror', (e) => problems.push(`pageerror: ${e.message} @ ${page.url()}`));
page.on('response', (r) => {
  const s = r.status();
  if (s >= 500 || (s >= 400 && !r.url().includes('/api/auth/me') && !r.url().match(/\/product\/99|\/api\/products\/99/))) problems.push(`HTTP ${s} ${r.request().method()} ${r.url()}`);
});

async function step(name, fn) {
  try {
    await fn();
    passed.push(name);
    console.log(`PASS ${name}`);
  } catch (e) {
    problems.push(`FAIL ${name}: ${e.message.split('\n')[0]}`);
    console.log(`FAIL ${name}: ${e.message.split('\n')[0]}`);
    await page.screenshot({ path: `shots/FAIL-${name.replace(/\W+/g, '_')}.png`, fullPage: true }).catch(() => {});
  }
}
async function shot(name) {
  await page.waitForLoadState('networkidle').catch(() => {});
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  if (overflow > 1) problems.push(`horizontal overflow ${overflow}px on ${page.url()}`);
  await page.screenshot({ path: `shots/${WIDTH}-${name}.png`, fullPage: true });
}
const toast = async (re) => page.getByRole('status').filter({ hasText: re }).first().waitFor({ timeout: 15000 });
const stamp = Date.now().toString(36);

await step('home renders products', async () => {
  await page.goto(BASE + '/');
  await page.getByRole('heading', { name: /Premium Fruits/ }).waitFor();
  await page.locator('article').first().waitFor();
  await shot('home');
});

await step('mobile menu opens and navigates', async () => {
  if (WIDTH >= 768) return;
  await page.getByRole('button', { name: 'Open navigation' }).click();
  await page.locator('#mobile-menu').getByRole('link', { name: 'Products', exact: true }).click();
  await page.getByRole('heading', { name: 'Our Products' }).waitFor();
});

await step('products search + category filter', async () => {
  await page.goto(BASE + '/products');
  await page.getByRole('heading', { name: 'Our Products' }).waitFor();
  await page.getByLabel('Search products').last().fill('dragon');
  await page.getByLabel('Search products').last().press('Enter');
  await page.getByText(/Showing results for/).waitFor();
  await shot('products');
});

const user = `buyer_${stamp}`;
await step('register', async () => {
  await page.goto(BASE + '/register');
  await page.getByLabel('Username').fill(user);
  await page.getByLabel('Email').fill(`${user}@example.org`);
  await page.getByLabel('Phone number').fill('0712345678');
  await page.getByLabel('Password', { exact: true }).fill('buyerpass123');
  await page.getByLabel('Confirm Password').fill('buyerpass123');
  await shot('register');
  await page.getByRole('button', { name: 'Create Account' }).click();
  await toast(/Registration successful/);
});

let productUrl = '';
await step('product page + place order (double tap safe)', async () => {
  await page.goto(BASE + '/products');
  await page.locator('article a[href^="/product/"]').first().click();
  await page.getByRole('heading', { name: 'Order Now' }).waitFor();
  productUrl = page.url();
  await page.getByLabel(/Delivery Address/).fill('Plot 12, Kangemi Road, Nairobi');
  await shot('product');
  const btn = page.getByRole('button', { name: 'Place Order' });
  await btn.dblclick();
  await page.waitForURL(/\/my-orders/, { timeout: 30000 });
  await page.getByText(/Order #/).first().waitFor();
  const count = await page.getByText(/^Order #/).count();
  if (count !== 1) throw new Error(`expected 1 order, saw ${count}`);
  await shot('my-orders');
});

await step('receipt page + PDF download', async () => {
  await page.getByRole('link', { name: 'View Receipt' }).first().click();
  await page.getByText('Receipt No.').waitFor();
  await page.getByAltText('Receipt QR code').waitFor();
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download PDF' }).click()]);
  const path = await dl.path();
  if (fs.readFileSync(path).subarray(0, 4).toString() !== '%PDF') throw new Error('not a PDF');
  await shot('receipt');
});

await step('write a review', async () => {
  await page.goto(productUrl);
  await page.getByLabel('Your review').fill('Sweet and fresh, delivered quickly.');
  await page.getByRole('button', { name: 'Submit Review' }).click();
  await toast(/Review (added|updated)/);
});

await step('recommendations: personalised on home + my orders', async () => {
  await page.goto(BASE + '/');
  await page.getByRole('heading', { name: 'Recommended for You' }).waitFor({ timeout: 20000 });
  await page.goto(BASE + '/my-orders');
  await page.getByRole('heading', { name: 'You Might Also Like' }).waitFor({ timeout: 20000 });
  await shot('recommendations');
});

await step('contact form', async () => {
  await page.goto(BASE + '/contact');
  await page.getByLabel('Message *').fill('Do you deliver to Nakuru?');
  await page.getByRole('button', { name: 'Send Message' }).click();
  await toast(/message has been sent/);
  await shot('contact');
});

await step('training booking', async () => {
  await page.goto(BASE + '/training');
  await page.getByRole('button', { name: 'Book Training Session' }).click();
  await toast(/Training session booked/);
});

await step('crop disease detection', async () => {
  await page.goto(BASE + '/disease-detection');
  await page.getByLabel('Crop Type').selectOption('tomato');
  await page.getByLabel('Describe Symptoms *').fill('dark concentric rings on lower leaves and yellowing');
  await page.getByRole('button', { name: 'Diagnose Disease' }).click();
  await page.getByRole('heading', { name: 'Diagnosis Results' }).waitFor();
  await shot('diagnosis');
});

await step('climate checker (live Open-Meteo)', async () => {
  await page.goto(BASE + '/climate');
  await page.getByLabel('Town or city').fill('Thika');
  await page.getByRole('button', { name: 'Get Forecast' }).click();
  await page.getByRole('heading', { name: '7-day outlook' }).waitFor({ timeout: 30000 });
  await shot('climate');
});

await step('notifications + dashboard + profile', async () => {
  await page.goto(BASE + '/dashboard');
  await page.getByRole('heading', { name: 'Dashboard' }).waitFor();
  await shot('dashboard');
  await page.goto(BASE + '/profile');
  await page.getByLabel('Location').fill('Nairobi, Kenya');
  await page.getByRole('button', { name: 'Update Profile' }).click();
  await toast(/Profile updated/);
});

await step('customer blocked from admin', async () => {
  await page.goto(BASE + '/admin');
  await page.getByText(/Admin access required/).waitFor();
});

await step('logout', async () => {
  if (WIDTH < 768) {
    await page.getByRole('button', { name: 'Open navigation' }).click();
    await page.locator('#mobile-menu').getByRole('button', { name: 'Logout' }).click();
  } else await page.getByRole('button', { name: 'Logout' }).click();
  await toast(/logged out/);
});

await step('admin login', async () => {
  await page.goto(BASE + '/login?next=/admin');
  await page.getByLabel('Username or Email').fill(ADMIN_USER);
  await page.getByLabel('Password', { exact: true }).fill(ADMIN_PASS);
  await page.getByRole('button', { name: 'Log In' }).click();
  await page.getByRole('heading', { name: 'Admin Dashboard' }).waitFor();
  await shot('admin-dashboard');
});

await step('admin confirms the order', async () => {
  await page.goto(BASE + '/admin/orders?status=pending');
  await page.getByRole('button', { name: 'Confirm order' }).first().click();
  await toast(/Order marked "confirmed"/);
  await shot('admin-orders');
});

await step('admin creates product with photo upload', async () => {
  await page.goto(BASE + '/admin/products/new');
  await page.getByLabel('Product Name').fill(`E2E Mango ${stamp}`);
  await page.getByLabel('Price (KES)').fill('150');
  await page.getByLabel('Stock').fill('20');
  // 1x1 PNG
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  await page.getByLabel('Image upload').setInputFiles({ name: 'mango.png', mimeType: 'image/png', buffer: png });
  await page.getByRole('button', { name: 'Create Product' }).click();
  await toast(/created/);
  await page.getByRole('heading', { name: `E2E Mango ${stamp}` }).waitFor();
  const src = await page.locator('article', { hasText: `E2E Mango ${stamp}` }).locator('img').getAttribute('src');
  const r = await page.request.get(new URL(src, BASE).toString());
  if (r.status() !== 200) throw new Error(`uploaded image ${src} -> ${r.status()}`);
  await shot('admin-products');
});

await step('admin replies to contact message', async () => {
  await page.goto(BASE + '/admin/messages');
  await page.getByRole('link', { name: /^Reply/ }).first().click();
  await page.getByLabel('Your Reply').fill('Yes, we deliver to Nakuru on Fridays.');
  await page.getByRole('button', { name: 'Send Reply' }).click();
  await toast(/Reply (sent|saved)/);
});

await step('admin edits site content', async () => {
  await page.goto(BASE + '/admin/cms');
  await page.getByLabel('Hero tagline').fill('Welcome to BioFarm Fruits');
  await page.getByRole('button', { name: 'Save Content' }).click();
  await toast(/Site content updated/);
});

await step('admin blog post create + public view', async () => {
  await page.goto(BASE + '/admin/blog/new');
  await page.getByLabel('Title').fill(`Growing dragon fruit ${stamp}`);
  await page.getByLabel('Body').fill('Plant cuttings in well-drained soil.\nWater twice a week.');
  await page.getByRole('button', { name: 'Create Post' }).click();
  await toast(/Post created/);
  await page.goto(BASE + '/blog');
  await page.getByRole('link', { name: `Growing dragon fruit ${stamp}` }).click();
  await page.getByText('Water twice a week.').first().waitFor();
});

await step('users page + verify toggle', async () => {
  await page.goto(BASE + '/admin/users');
  await page.getByLabel('Filter users').fill(user);
  const card = page.locator('.card', { hasText: user }).first();
  await card.getByRole('button', { name: 'Verify' }).click();
  await toast(/is now verified/);
  await shot('admin-users');
});

await step('POS cash sale + receipt + summary', async () => {
  await page.goto(BASE + '/pos');
  await page.getByRole('heading', { name: 'Point of Sale' }).waitFor();
  await page.getByRole('button', { name: /^Add / }).first().click();
  await page.getByRole('button', { name: /^Add / }).first().click();
  if (WIDTH < 1024) await page.getByRole('button', { name: /Current sale/ }).click();
  await shot('pos');
  await page.getByRole('button', { name: 'Complete sale' }).click();
  await page.getByText('Sales receipt').waitFor();
  await page.goto(BASE + '/pos/summary');
  await page.getByRole('heading', { name: 'Daily summary' }).waitFor();
  await shot('pos-summary');
});

await step('chief admin dashboard', async () => {
  await page.goto(BASE + '/chief-admin');
  await page.getByRole('heading', { name: 'Control Center' }).waitFor();
  await shot('chief');
});

await step('404 page', async () => {
  await page.goto(BASE + '/no-such-page');
  await page.getByText(/doesn't exist/).waitFor();
});

await browser.close();
const unique = [...new Set(problems)];
console.log(`\n${passed.length} steps passed, ${unique.length} problem(s)`);
for (const p of unique) console.log(' - ' + p);
process.exit(unique.length ? 1 : 0);
