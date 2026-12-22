// Checks that the Activity tab fits the screen on iPad sizes (R33): the page itself does not scroll, the 세션 and 대화
// columns scroll on their own, and nothing sits under the approval cards. Light and dark, portrait and landscape.
// Usage: npm run demo   (terminal 1), then: node scripts/check-activity-layout.mjs [http://localhost:8787]
// Needs Playwright with Chromium, like scripts/screenshots.mjs. Exits 1 when a check fails.
import { createRequire } from 'node:module';

const base = process.argv[2] ?? 'http://localhost:8787';
const { chromium } = createRequire(import.meta.url)('playwright');

const sizes = [
  ['iPad landscape', 1180, 820],
  ['iPad portrait', 820, 1180],
  ['iPad Pro 13 landscape', 1366, 1024],
  ['iPad Pro 13 portrait', 1024, 1366],
];
const browser = await chromium.launch();
let failed = 0;
for (const [name, width, height] of sizes) {
  for (const colorScheme of ['light', 'dark']) {
    const page = await browser.newPage({ viewport: { width, height }, colorScheme });
    await page.goto(base);
    await page.getByRole('tab', { name: '활동' }).click();
    await page.waitForSelector('.feed');
    const m = await page.evaluate(() => {
      const box = (sel) => document.querySelector(sel)?.getBoundingClientRect() ?? null;
      const el = (sel) => document.querySelector(sel);
      const content = el('.content');
      return {
        pageScrolls: content.scrollHeight > content.clientHeight + 1,
        content: box('.content'),
        approvals: box('.approvals'),
        titles: [...document.querySelectorAll('.activity .section-title')].map((t) => t.getBoundingClientRect()),
        columns: ['.sessions', '.feed'].map((sel) => ({ sel, overflow: getComputedStyle(el(sel)).overflowY, box: box(sel) })),
      };
    });
    const problems = [];
    if (m.pageScrolls) problems.push('the page scrolls instead of the columns');
    for (const c of m.columns) {
      if (c.overflow !== 'auto') problems.push(`${c.sel} does not scroll on its own`);
      if (c.box.bottom > m.content.bottom + 1) problems.push(`${c.sel} runs past the screen`);
      if (c.box.height < 120) problems.push(`${c.sel} is only ${Math.round(c.box.height)}px tall`);
    }
    for (const t of m.titles) if (m.approvals && t.top < m.approvals.bottom) problems.push('a section title sits under the approval cards');
    console.log(`${problems.length ? 'FAIL' : 'ok  '} ${name} ${colorScheme}${problems.length ? `: ${problems.join('; ')}` : ''}`);
    failed += problems.length ? 1 : 0;
    await page.close();
  }
}
await browser.close();
process.exit(failed ? 1 : 0);
