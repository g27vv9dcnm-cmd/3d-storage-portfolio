// 横向きのスマホ (A) and 編集欄をたたむ (B), design 2026-11-25 (SPEC §27). Exit code 1 on any failure.
//   node test/e2e/landscape.mjs
import { launchApp, screenshot, sleep } from '../browser.mjs';

let failures = 0;
function check(label, ok, detail) {
  if (ok) console.log(`  ✓ ${label}`);
  else {
    failures += 1;
    console.log(`  ✗ ${label}${detail === undefined ? '' : `  → ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`}`);
  }
}
const until = (page, fn, arg, timeout = 8000) => page.waitForFunction(fn, arg, { timeout }).then(() => true, () => false);
const ready = (page) => until(page, () => window.__shimai?.getState().sceneStatus === 'ready', null, 20000);
const look = (page) => page.evaluate(() => {
  const app = document.getElementById('app');
  const p = document.getElementById('panel');
  const r = p.getBoundingClientRect();
  const t = document.querySelector('.sheet-tuck');
  return {
    layout: app.dataset.layout, short: 'short' in app.dataset, snap: p.dataset.snap ?? null,
    panel: { left: Math.round(r.left), top: Math.round(r.top), width: Math.round(r.width), bottom: Math.round(r.bottom) },
    tuck: !!t && !t.hidden && getComputedStyle(t).display !== 'none',
    mode: window.__shimai.getState().mode,
  };
});

async function landscape() {
  console.log('landscape');
  const app = await launchApp({ mobile: true, viewport: { width: 844, height: 390 } });
  const { page } = app;
  try {
    check('the app is ready', await ready(page));
    await page.locator('.mode-btn[data-mode="edit"]').tap();
    await sleep(800);
    let s = await look(page);
    check('a phone on its side: short, the phone\'s ways kept (layout mobile)', s.layout === 'mobile' && s.short, s);
    check('the panel stands on the right, the full height, narrower than on a PC', s.panel.left > 400 && s.panel.top <= 10 && s.panel.bottom >= 380 && s.panel.width <= 390, s.panel);
    check('no たたむ on the right-hand panel', !s.tuck, s);
    const ins = await page.evaluate(() => window.__shimai.ui?.debugInfo?.().insets ?? null);
    check('the 3D view keeps clear of the panel on the right', ins && ins.right >= 380 && ins.bottom === 0, ins);
    const hit = await page.evaluate(() => getComputedStyle(document.querySelector('.ed-btn, .btn')).minHeight);
    check('touch sizes as on the phone', parseFloat(hit) >= 44 || hit === 'auto', hit);
    await screenshot(page, 'landscape-edit');
    await page.setViewportSize({ width: 390, height: 844 });
    s = await look(page);
    check('turned upright: the bottom sheet again', await until(page, () => !('short' in document.getElementById('app').dataset)) && (await look(page)).panel.left === 0, await look(page));
    await page.setViewportSize({ width: 844, height: 390 });
    check('on its side again: the panel on the right', await until(page, () => 'short' in document.getElementById('app').dataset) && (await look(page)).panel.left > 400, await look(page));
  } finally { await app.close(); }
  // a PC window that is wide and short is not a phone on its side
  const pc = await launchApp({ viewport: { width: 1280, height: 520 } });
  try {
    await ready(pc.page);
    const s = await look(pc.page);
    check('a short PC window: PC layout, not short', s.layout === 'desktop' && !s.short, s);
  } finally { await pc.close(); }
}

async function tuck() {
  console.log('tuck');
  const app = await launchApp({ mobile: true });
  const { page } = app;
  try {
    check('the app is ready', await ready(page));
    check('no たたむ in the view mode', !(await look(page)).tuck);
    await page.locator('.mode-btn[data-mode="edit"]').tap();
    await sleep(800);
    let s = await look(page);
    check('たたむ in the edit mode', s.tuck && s.snap !== 'tuck', s);
    const before = s.snap;
    await page.locator('.sheet-tuck').tap();
    await until(page, () => document.getElementById('panel').dataset.snap === 'tuck');
    await sleep(500);
    s = await look(page);
    check('tucked: a strip at the bottom', s.snap === 'tuck' && s.panel.top >= 844 - 60 - 2, s);
    check('the label shows on the strip', await page.locator('.sheet-tuck-label').isVisible());
    const ins = await page.evaluate(() => window.__shimai.ui?.debugInfo?.().insets?.bottom ?? null);
    check('the 3D view takes the room above the strip', ins !== null && ins <= 60, ins);
    // a 3D pick keeps it tucked
    await page.evaluate(() => window.__shimai.actions.selectFurniture(window.__shimai.getState().roomFurniture[0].id));
    await sleep(400);
    check('a piece picked keeps the strip', (await look(page)).snap === 'tuck');
    await page.locator('.sheet-handle').tap();
    await until(page, () => document.getElementById('panel').dataset.snap !== 'tuck');
    s = await look(page);
    check('the strip tapped: back where it was', s.snap === before, { before, now: s.snap });
    await page.locator('.sheet-tuck').tap();
    await until(page, () => document.getElementById('panel').dataset.snap === 'tuck');
    await page.keyboard.press('Escape').catch(() => {});
    await page.locator('.mode-btn[data-mode="view"]').tap();
    await sleep(800);
    s = await look(page);
    check('leaving the edit mode: no strip, no たたむ', s.mode === 'view' && s.snap !== 'tuck' && !s.tuck, s);
    await page.locator('.mode-btn[data-mode="edit"]').tap();
    await sleep(800);
    s = await look(page);
    check('back in the edit mode: the panel open, not tucked', s.snap !== 'tuck' && s.tuck, s);
    // pulled down past the bottom snap
    const h = await page.locator('.sheet-handle').boundingBox();
    const x = h.x + h.width / 2;
    const cdp = await page.context().newCDPSession(page);
    const pt = (y) => [{ x, y }];
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt(h.y + 10) });
    for (let i = 1; i <= 12; i++) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pt(h.y + 10 + i * 60) });
      await sleep(16);
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    check('pulled all the way down in the edit mode: tucked', await until(page, () => document.getElementById('panel').dataset.snap === 'tuck'), await look(page));
    await screenshot(page, 'landscape-tuck');
  } finally { await app.close(); }
}

const all = { landscape, tuck };
const pick = process.argv.slice(2);
for (const [name, fn] of Object.entries(all)) {
  if (pick.length && !pick.includes(name)) continue;
  try { await fn(); } catch (err) { failures += 1; console.log(`  ✗ ${name} crashed: ${err?.message ?? err}`); }
}
console.log(failures ? `FAILED (${failures})` : 'PASSED');
process.exit(failures ? 1 : 0);
