import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const browser = await chromium.launch({ executablePath: process.env.PW_CHROMIUM });
try {
  for (const width of [360, 390, 768, 1024, 1440, 1920]) {
    for (const mode of ['normal', 'transient', 'permanent']) {
      const page = await browser.newPage({ serviceWorkers: 'block', viewport: { width, height: 900 } });
      let requests = 0;
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.route('**/*', async route => {
        const url = new URL(route.request().url());
        if (url.origin !== 'https://install.doctor') return route.abort();
        if (url.pathname === '/build/p-7461d8bf.entry.js') {
          requests++;
          if (mode === 'permanent' || (mode === 'transient' && requests === 1)) return route.abort();
        }
        if (process.env.TEST_LOCAL && url.pathname === '/build/p-10467f0c.js') {
          const { rewrite } = await import('./worker.mjs');
          const response = await route.fetch();
          return route.fulfill({ response, body: await rewrite(await response.text()) });
        }
        return route.continue();
      });
      await page.goto('https://install.doctor/', { waitUntil: 'domcontentloaded' });
      if (mode !== 'permanent') {
        await page.evaluate(() => Promise.race([
          document.querySelector("site-root").componentOnReady().then(() => true),
          new Promise((_, reject) => setTimeout(() => reject(new Error("Hydration timeout")), 6000))
        ]))
          .catch(error => errors.push(error.message));
      }
      await page.waitForTimeout(700);
      console.log(width, mode, requests, [...new Set(errors)].slice(0, 2));
      assert(!errors.some(error => error.includes('isProxied')));
      assert.equal(requests, mode === 'normal' ? 1 : 2);
      if (mode === 'permanent') assert(errors.some(error => /import|module/i.test(error)));
      else assert.deepEqual(errors, []);
      await page.close();
    }
  }
} finally {
  await browser.close();
}
