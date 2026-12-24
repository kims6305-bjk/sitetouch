// README용 화면을 데모에서 찍는다: node docs/make_shots.mjs  → docs/images/{edit,phone,overview}.{en,ko}.png
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..'), out = join(root, 'docs/images');
const port = 28960, home = `http://127.0.0.1:${port}/`, path = process.env.SCREEN_EDITOR_CHROME;
const words = {
  en: { locale: 'en-US', edit: 'Edit', size: 'Font size' },
  ko: { locale: 'ko-KR', edit: '화면 수정', size: '글자 크기' },
};
const browser = await chromium.launch(path ? { executablePath: path } : { channel: 'chrome' });
try {
  for (const [lang, w] of Object.entries(words)) {
    const data = mkdtempSync(join(tmpdir(), 'sitetouch-'));
    const server = spawn('python3', ['server.py', 'demo'], { cwd: root, stdio: 'inherit', env: { ...process.env, SCREEN_EDITOR_DATA: data, SCREEN_EDITOR_PORT: String(port), SCREEN_EDITOR_LANG: lang } });
    const gone = new Promise((r) => { server.on('exit', r); });
    try {
      for (let i = 0; i < 100 && !(await fetch(home).then((r) => r.ok, () => false)); i += 1) await new Promise((r) => { setTimeout(r, 200); });
      const pc = await browser.newContext({ viewport: { width: 1440, height: 860 }, deviceScaleFactor: 2, locale: w.locale });
      const list = await pc.newPage();
      await list.goto(home);
      const [page] = await Promise.all([list.waitForEvent('popup'), list.getByRole('button', { name: w.edit, exact: true }).first().click()]);
      await page.locator('.opener').waitFor({ state: 'attached' });
      await page.waitForTimeout(1000);
      const start = async (p) => { if (await p.locator('.opener').isVisible()) await p.locator('.opener').click(); };
      await start(page);
      await page.locator('h1').click();
      const size = page.locator(`.panel input[aria-label^="${w.size}"]`).first();
      await size.fill('50'); await size.press('Enter');
      await page.waitForTimeout(400);
      await page.screenshot({ path: join(out, `edit.${lang}.png`) });
      const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: w.locale });
      const small = await phone.newPage();
      await small.goto(page.url());
      await small.waitForTimeout(1000);
      await start(small);
      await small.locator('h1').tap();
      await small.waitForTimeout(400);
      await small.screenshot({ path: join(out, `phone.${lang}.png`) });
      await phone.close(); await pc.close();
    } finally {
      server.kill('SIGTERM'); await gone; rmSync(data, { recursive: true, force: true });
    }
    const card = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 });
    await card.goto(`${pathToFileURL(join(root, 'docs/overview.html'))}?lang=${lang}`);
    await card.screenshot({ path: join(out, `overview.${lang}.png`) });
    await card.close();
  }
} finally { await browser.close(); }
