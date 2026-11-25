// Quick boot probe: one screenshot of the overview plus debugInfo and console errors.
import { screenshot } from '../browser.mjs';
import { launchScene, waitIdle, cover, INSETS } from './lib.mjs';

const mobile = process.argv.includes('phone');
const colorScheme = process.argv.includes('dark') ? 'dark' : 'light';
const app = await launchScene({ mobile, colorScheme });
const { page } = app;
try {
  const dev = mobile ? 'phone' : 'desktop';
  await cover(page, INSETS[dev].peek);
  await page.evaluate(() => window.__shimai.actions.back());
  await waitIdle(page);
  console.log(JSON.stringify(await page.evaluate(() => window.__shimai.scene.debugInfo()), null, 1));
  console.log(await screenshot(page, `probe-${dev}-${colorScheme}`));
} finally {
  console.log('errors', app.consoleErrors);
  await app.close();
}
