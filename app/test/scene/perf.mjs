// Render-on-demand and frame-time checks in headless Chromium (SwiftShader, so absolute numbers are pessimistic and
// swing with machine load; the idle render counts are the real assertion).
//   node test/scene/perf.mjs [phone|desktop|reduced]
import { launchScene, waitIdle, cover, INSETS } from './lib.mjs';
import { touchDrag, mouseDrag } from './drag.mjs';

const args = process.argv.slice(2);
const devices = ['phone', 'desktop'].filter((d) => !args.length || args.includes(d));
let failures = 0;

const info = (page) => page.evaluate(() => window.__shimai.scene.debugInfo());
const act = (page, src, ...params) => page.evaluate(([s, p]) => new Function('s', 'p', s)(window.__shimai, p), [src, params]);

async function idleRenders(page, ms = 2000) {
  const a = (await info(page)).renderCount;
  await page.waitForTimeout(ms);
  return (await info(page)).renderCount - a;
}

async function run(device) {
  const mobile = device === 'phone';
  const app = await launchScene({ mobile });
  const { page } = app;
  const out = { device };
  try {
    await cover(page, INSETS[device].peek);
    await waitIdle(page);
    out.idleOverview = await idleRenders(page);

    await cover(page, INSETS[device].half);
    const t0 = Date.now();
    const r0 = (await info(page)).renderCount;
    await act(page, 's.actions.selectFurniture("f-chest");');
    await waitIdle(page, { timeout: 30000 });
    const dt = Date.now() - t0;
    const frames = (await info(page)).renderCount - r0;
    out.flyFps = +(frames / (dt / 1000)).toFixed(1);
    out.flyMsPerFrame = Math.round(dt / Math.max(1, frames));
    out.idleFocused = await idleRenders(page);

    await act(page, 's.actions.selectCell("f-chest", "ch2");');
    await waitIdle(page, { timeout: 30000 });
    out.idleOpen = await idleRenders(page);

    // orbit drag, then the damped glide after release (pure rAF frames, so its pace is the real frame cost here;
    // frames during the drag itself are paced by the CDP input round trips and say little)
    const vp = page.viewportSize();
    const from = { x: vp.width * 0.5, y: mobile ? 250 : vp.height * 0.5 };
    const to = { x: from.x + (mobile ? 120 : 300), y: from.y + 20 };
    await (mobile ? touchDrag : mouseDrag)(page, from, to, { steps: 30, stepMs: 25 });
    const r2 = (await info(page)).renderCount;
    const t2 = Date.now();
    await waitIdle(page, { timeout: 90000 });
    out.glideFrames = (await info(page)).renderCount - r2;
    out.glideMsPerFrame = Math.round((Date.now() - t2) / Math.max(1, out.glideFrames));
    out.idleAfterDrag = await idleRenders(page);

    await act(page, 's.actions.back(); s.actions.back(); s.actions.back(); s.actions.setQuery("布団");');
    await waitIdle(page, { timeout: 30000 });
    out.idleAfterSearch = await idleRenders(page);
    out.drawCalls = (await info(page)).drawCalls;
    out.triangles = (await info(page)).triangles;
    out.consoleErrors = app.consoleErrors.length;
  } catch (error) {
    out.error = String(error.message ?? error).split('\n')[0];
    failures += 1;
  } finally {
    await app.close();
  }
  console.log(JSON.stringify(out));
  for (const k of ['idleOverview', 'idleFocused', 'idleOpen', 'idleAfterDrag', 'idleAfterSearch']) {
    if (out[k] !== 0) {
      failures += 1;
      console.log(`  ✗ ${k}: ${out[k]} renders while idle`);
    }
  }
  if (out.consoleErrors) failures += 1;
}

// prefers-reduced-motion: selections jump straight to their end state, nothing keeps animating
async function reduced() {
  const app = await launchScene({ mobile: true, reducedMotion: 'reduce' });
  const { page } = app;
  const out = { device: 'phone (reduced motion)' };
  try {
    await cover(page, INSETS.phone.half);
    await act(page, 's.actions.selectCell("f-chest", "ch2");');
    await page.waitForTimeout(250);
    const i = await info(page);
    out.openAfter250ms = i.openCellId;
    out.animatingAfter250ms = i.animating;
    await act(page, 's.actions.setQuery("布団");');
    await page.waitForTimeout(250);
    out.idleWithSearch = await idleRenders(page, 1500);
    out.consoleErrors = app.consoleErrors.length;
  } finally {
    await app.close();
  }
  console.log(JSON.stringify(out));
  if (out.openAfter250ms !== 'ch2' || out.animatingAfter250ms || out.idleWithSearch !== 0 || out.consoleErrors) {
    failures += 1;
    console.log('  ✗ reduced motion still animates');
  }
}

for (const d of devices) await run(d);
if (!args.length || args.includes('reduced')) await reduced();
process.exit(failures ? 1 : 0);
