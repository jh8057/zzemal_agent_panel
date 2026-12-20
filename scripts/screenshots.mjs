// Takes the README screenshots of each tab from a running demo server (iPad landscape, JPEG to keep the repo small).
// Usage: npm run demo   (terminal 1), then: node scripts/screenshots.mjs [http://localhost:8787]
// Needs Playwright with Chromium (npx playwright install chromium); it is not a dependency of the panel.
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';

const base = process.argv[2] ?? 'http://localhost:8787';
let chromium;
try {
  // require() also finds a global install through NODE_PATH.
  ({ chromium } = createRequire(import.meta.url)('playwright'));
} catch {
  console.error('Playwright is not installed: npm i -D playwright && npx playwright install chromium');
  process.exit(1);
}

const out = new URL('../docs/screenshots/', import.meta.url);
mkdirSync(out, { recursive: true });

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1180, height: 820 }, deviceScaleFactor: 1 });
// Start the 순공 timer so the Panel tab and the Dashboard show it running.
await fetch(`${base}/api/study/start`, { method: 'POST' });
await page.goto(base);
await page.waitForTimeout(4000);

for (const [label, file] of [
  ['패널', 'panel.jpg'],
  ['활동', 'activity.jpg'],
  ['트랙패드', 'trackpad.jpg'],
  ['대시보드', 'dashboard.jpg'],
  ['기록', 'history.jpg'],
]) {
  await page.getByText(label, { exact: true }).click();
  await page.waitForTimeout(1500);
  if (file === 'history.jpg') {
    // Open yesterday, which the demo fills with a declared AI session (title and summary).
    const y = new Date(Date.now() - 86_400_000);
    if (y.getMonth() === new Date().getMonth()) {
      await page.getByRole('gridcell', { name: new RegExp(`^${y.getDate()}일`) }).click();
      await page.waitForTimeout(800);
    }
  }
  await page.screenshot({ path: new URL(file, out).pathname, type: 'jpeg', quality: 82 });
  console.log(`docs/screenshots/${file}`);
}
await browser.close();
