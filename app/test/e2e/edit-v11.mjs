// Quick size steps, seven door kinds and window open styles (design 2026-11-15). Exit code 1 on any failure.
// Screenshots: test/out/v11-*.png
//   node test/e2e/edit-v11.mjs              all scenarios
//   node test/e2e/edit-v11.mjs size doors   only the named ones
import { launchApp, screenshot, sleep, loadSample } from '../browser.mjs';

let failures = 0;
function check(label, ok, detail) {
  if (ok) console.log(`  ✓ ${label}`);
  else {
    failures += 1;
    console.log(`  ✗ ${label}${detail === undefined ? '' : `  → ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`}`);
  }
}

async function until(page, fn, arg, timeout = 5000) {
  try {
    await page.waitForFunction(fn, arg, { timeout });
    return true;
  } catch {
    return false;
  }
}

const settle = async (page) => {
  await until(page, () => window.__shimai.getState().sceneStatus !== 'loading', null, 20000);
  await until(page, () => !window.__shimai.scene?.debugInfo?.().animating, null, 5000);
};
const editMode = async (page, tap = false) => {
  const b = page.locator('.mode-btn[data-mode="edit"]');
  if (tap) await b.tap();
  else await b.click();
  return until(page, () => window.__shimai.getState().mode === 'edit' && window.__shimai.editor?.debugInfo().editing);
};
const pickF = (page, id) => page.evaluate((fid) => window.__shimai.actions.selectFurniture(fid), id);
const shownF = (page, id) => page.evaluate((fid) => {
  const f = window.__shimai.getState().furniture.find((x) => x.id === fid);
  return f ? { width: f.width, depth: f.depth, height: f.height } : null;
}, id);
const storedF = (page, id) => page.evaluate((fid) => {
  const d = window.__mockClaude.dump();
  const f = Object.entries(d).find(([p]) => p.endsWith(`/${fid}`))?.[1];
  return f ? { width: f.width, depth: f.depth, height: f.height } : null;
}, id);
const writes = (page) => page.evaluate(() => window.__mockClaude.stats.writes);
const sizeField = (page, label) => page.locator(`.ed-furnview .ed-size-row:has(.ed-label:text-is("${label}")) input`);
const stepBtn = (page, key, d) => page.locator(`.ed-furnview [data-size-step="${key}:${d}"]`);
const errorOf = async (page, label) => {
  const msg = page.locator(`.ed-furnview .ed-size-row:has(.ed-label:text-is("${label}")) .ed-msg`);
  return (await msg.isVisible()) ? msg.textContent() : '';
};
// the contact shadow's extent along x (cm): follows the piece's width in the 3D view
const shadowW = (page, id) => page.evaluate((fid) => {
  const g = window.__shimai.scene.debugContact(fid);
  return g && g.length ? Math.max(...g.map((q) => q.x1)) - Math.min(...g.map((q) => q.x0)) : null;
}, id);

async function finish(app) {
  await sleep(150);
  check('no console errors', app.consoleErrors.length === 0, app.consoleErrors);
}

// ---------------------------------------------------------------------------------- 1. quick size (PC)

async function size() {
  const app = await launchApp();
  const { page } = app;
  await settle(page);
  check('edit mode', await editMode(page));
  await pickF(page, 'f-chest');
  check('the furniture view', await until(page, () => window.__shimai.editor.debugInfo().view === 'furniture'));
  const order = await page.evaluate(() => [...document.querySelector('.ed-furnview').children].filter((n) => !n.hidden).map((n) => n.className.split(' ').find((c) => /^ed-(head|size|hint|basics)$/.test(c)) ?? '').filter(Boolean));
  check('サイズ comes right under the head', order.join(',').startsWith('ed-head,ed-size,ed-hint,ed-basics'), order);
  const w0 = await writes(page);
  const shadow0 = await shadowW(page, 'f-chest');
  for (let i = 0; i < 3; i++) await stepBtn(page, 'width', 1).click();
  check('three presses of + : the piece is 93 wide at once', (await shownF(page, 'f-chest')).width === 93);
  check('…the field says 93', await sizeField(page, '幅').inputValue() === '93');
  check('…the 3D view follows', await until(page, (s0) => {
    const g = window.__shimai.scene.debugContact('f-chest');
    return g && g.length && Math.max(...g.map((q) => q.x1)) - Math.min(...g.map((q) => q.x0)) > s0 + 2.5;
  }, shadow0));
  check('…nothing written yet', await writes(page) === w0);
  await sleep(1000);
  check('…saved once after the hands stop', await writes(page) === w0 + 1, { writes: (await writes(page)) - w0 });
  check('…stored 93', (await storedF(page, 'f-chest'))?.width === 93, await storedF(page, 'f-chest'));

  // held down: it keeps stepping, then one write
  const w1 = await writes(page);
  const box = await stepBtn(page, 'depth', -1).boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await sleep(1300);
  await page.mouse.up();
  const d = (await shownF(page, 'f-chest')).depth;
  check('held −: 奥行き goes down by several cm', d <= 45 - 6 && d >= 45 - 30, d);
  check('…no write while held', await writes(page) === w1);
  await sleep(1000);
  check('…one write after', await writes(page) === w1 + 1 && (await storedF(page, 'f-chest'))?.depth === d);

  // the keyboard: Enter steps once
  await stepBtn(page, 'height', 1).focus();
  await page.keyboard.press('Enter');
  check('Enter on + : 高さ 111', (await shownF(page, 'f-chest')).height === 111);

  // a refused step: the room is 360 wide
  await sizeField(page, '幅').fill('359');
  await page.keyboard.press('Enter');
  check('typed 359 saved', await until(page, () => window.__shimai.getState().furniture.find((x) => x.id === 'f-chest').width === 359, null, 3000));
  await stepBtn(page, 'width', 1).click();
  await stepBtn(page, 'width', 1).click();
  check('+ stops at the room: 360, and the field says why', (await shownF(page, 'f-chest')).width === 360
    && /収まらない/.test(await errorOf(page, '幅')), { w: (await shownF(page, 'f-chest')).width, msg: await errorOf(page, '幅') });
  await sleep(900);
  check('…360 stored', (await storedF(page, 'f-chest'))?.width === 360);
  // another write to a stepped size before the save: the steps do not undo it (review 1)
  await stepBtn(page, 'height', 1).click();
  await page.evaluate(() => window.__shimai.actions.updateFurniture('f-chest', { height: 150 }));
  await sleep(1000);
  check('a size written meanwhile stays (150), the steps do not write over it', (await storedF(page, 'f-chest'))?.height === 150
    && (await shownF(page, 'f-chest')).height === 150, await storedF(page, 'f-chest'));
  // switching pieces saves at once
  await stepBtn(page, 'width', -1).click();
  await pickF(page, 'f-bookshelf');
  check('another piece picked: the steps of the first are saved', await until(page, () => window.__shimai.getState().furniture.find((x) => x.id === 'f-chest').width === 359, null, 2000)
    && (await storedF(page, 'f-chest'))?.width === 359);
  await screenshot(page, 'v11-size-pc');
  await finish(app);
  await app.close();
}

// ---------------------------------------------------------------------------------- 2. quick size (phone)

async function phone() {
  const app = await launchApp({ mobile: true });
  const { page } = app;
  await settle(page);
  check('edit mode (tap)', await editMode(page, true));
  await pickF(page, 'f-chest');
  await until(page, () => window.__shimai.editor.debugInfo().view === 'furniture');
  await sleep(600);
  check('the sheet is at half', (await page.evaluate(() => window.__shimai.ui.debugInfo().sheet)) === 'half');
  const vh = page.viewportSize().height;
  const boxes = await Promise.all(['width', 'depth', 'height'].map((k) => stepBtn(page, k, 1).boundingBox()));
  check('the three rows show at half', boxes.every((b) => b && b.y + b.height <= vh), boxes);
  const w0 = await writes(page);
  await stepBtn(page, 'height', 1).tap();
  await stepBtn(page, 'height', 1).tap();
  check('two taps of + : 高さ 112 at once', (await shownF(page, 'f-chest')).height === 112);
  await sleep(1000);
  check('…one write', await writes(page) === w0 + 1);
  await screenshot(page, 'v11-size-phone');
  // up full, another piece: down to half
  await page.evaluate(() => window.__shimai.ui.setSheet('full'));
  await sleep(500);
  await pickF(page, 'f-bookshelf');
  check('another piece picked with the sheet up full: down to half', await until(page, () => window.__shimai.ui.debugInfo().sheet === 'half', null, 3000));
  await finish(app);
  await app.close();
}

// ---------------------------------------------------------------------------------- 3. doors and windows

const openingsOf = (page) => page.evaluate(() => JSON.parse(JSON.stringify(window.__shimai.getState().room?.openings ?? [])));
const planOf = (page) => page.evaluate(() => [...document.querySelectorAll('.ed-shapeview .ed-plan-opening')].map((g) => ({
  kind: g.dataset.kind, parts: [...g.children].map((n) => n.getAttribute('class').replace('ed-plan-', '')).sort().join(','),
})));
const note = (page) => page.evaluate(() => {
  const n = document.querySelector('.ed-furnview .ed-warn[data-note="swing"]');
  return n && !n.closest('[hidden]') && n.getClientRects().length ? n.textContent : '';
});

async function doors() {
  const seed = structuredClone(await loadSample());
  seed.rooms['sample-room'].openings = [
    { id: 'od0001', kind: 'singleSlide', wall: 'right', offset: 150, width: 80, height: 200, sill: 0, swing: 'in', hinge: 'left' },
    { id: 'ow0001', kind: 'window', wall: 'left', offset: 60, width: 165, height: 110, sill: 90 },
  ];
  seed.furniture['f-test'] = {
    roomId: 'sample-room', type: 'custom', name: '試しの箱', x: 150, z: -60, rotation: 0, width: 60, depth: 40, height: 100,
    color: '#cccccc', layout: { rows: [{ h: 1, cells: [{ id: 't1', kind: 'shelf', w: 1 }] }] }, createdAt: 1793368801000, updatedAt: 1793368801000,
  };
  const app = await launchApp({ seed });
  const { page } = app;
  await settle(page);
  check('edit mode', await editMode(page));
  await pickF(page, 'f-test');
  check('a piece flush with the wall beside a 片引き戸 that opens its way: told', await until(page, () => {
    const n = document.querySelector('.ed-furnview .ed-warn[data-note="swing"]');
    return n && !n.closest('[hidden]') && n.textContent.includes('引き戸の動く範囲');
  }), await note(page));
  check('…the edit mode shows its strip on the floor', (await page.evaluate(() => window.__shimai.scene.debugOpenings())).swings === 1);
  const set = (patch) => page.evaluate((p) => window.__shimai.actions.updateOpening('sample-room', 'od0001', p), patch);
  await set({ hinge: 'right' });
  check('opening the other way: not told', await until(page, () => {
    const n = document.querySelector('.ed-furnview .ed-warn[data-note="swing"]');
    return !n || !!n.closest('[hidden]') || n.hidden;
  }));
  await set({ kind: 'foldDoor', hinge: 'left' });
  await page.evaluate(() => window.__shimai.actions.moveFurniture('f-test', { x: 150, z: 40 }));
  check('折れ戸 in front of the piece moved before it: the swing note', await until(page, () => {
    const n = document.querySelector('.ed-furnview .ed-warn[data-note="swing"]');
    return n && !n.closest('[hidden]') && n.textContent.includes('ドアの開く範囲');
  }), await note(page));
  check('…stored as foldDoor, swing in, hinge left', JSON.stringify((await openingsOf(page))[0]) === JSON.stringify(
    { id: 'od0001', kind: 'foldDoor', wall: 'right', offset: 150, width: 80, height: 200, sill: 0, swing: 'in', hinge: 'left' }), await openingsOf(page));
  await set({ kind: 'pocketSlide' });
  check('引き込み戸: no area, not told; no swing kept', await until(page, () => window.__shimai.scene.debugOpenings().swings === 0)
    && !('swing' in (await openingsOf(page))[0]));

  // the editor: the kind select, the segs' words, the window's 開け方, the figure
  await pickF(page, null);
  await page.locator('.ed-roomview [data-act="edit-part"] [data-value="room"]').click();
  await page.locator('.ed-roomview [data-act="edit-shape"]').click();
  await until(page, () => window.__shimai.editor.debugInfo().view === 'shape');
  const walls = page.locator('.ed-shapeview .ed-plan button[data-wall]');
  // the right wall is the second
  await walls.nth(1).click();
  await page.locator('.ed-shapeview .ed-open-row').first().click();
  const kindSel = page.locator('.ed-shapeview .ed-open-kind select');
  check('ドアの種類 lists the seven', (await kindSel.locator('option').allTextContents()).join('|') === '片開き戸|両開き戸|親子ドア|折れ戸|片引き戸|引き違い戸|引き込み戸');
  check('…引き込み戸: 引き込む側, no 開く向き', await page.locator('.ed-shapeview .ed-seg[aria-label="引き込む側"]').isVisible()
    && !(await page.locator('.ed-shapeview .ed-seg[aria-label="開く向き"]').isVisible()));
  const plans = {};
  for (const kind of ['door', 'doubleDoor', 'pairDoor', 'foldDoor', 'singleSlide', 'slide', 'pocketSlide']) {
    await kindSel.selectOption(kind);
    await until(page, (k) => window.__shimai.getState().room.openings[0].kind === k, kind);
    await until(page, (k) => document.querySelector(`.ed-shapeview .ed-plan-opening[data-kind="${k}"]`), kind);
    plans[kind] = (await planOf(page)).find((p) => p.kind === kind)?.parts;
    const d3 = await page.evaluate(() => window.__shimai.scene.debugOpenings());
    check(`${kind}: drawn in 3D with its parts`, d3.list.some((o) => o.kind === kind && o.parts.includes('leaf')), d3.list);
    if (kind === 'doubleDoor') {
      check('両開き戸: two areas on the floor', d3.swings === 2, d3);
      await screenshot(page, 'v11-double');
    }
  }
  check('the figure draws each its way', plans.door === 'arc,gap,jamb,jamb,leaf' && plans.doubleDoor === 'arc,arc,gap,jamb,jamb,leaf,leaf'
    && plans.pairDoor === 'arc,arc,gap,jamb,jamb,leaf,leaf' && plans.foldDoor === 'gap,jamb,jamb,leaf,leaf'
    && plans.singleSlide === 'arc,gap,jamb,jamb,leaf' && plans.slide === 'gap,jamb,jamb,leaf,leaf' && plans.pocketSlide === 'gap,jamb,jamb,leaf,pocket', plans);
  check('片引き戸: 戸のある側 and 開ける側', await (async () => {
    await kindSel.selectOption('singleSlide');
    await until(page, () => window.__shimai.getState().room.openings[0].kind === 'singleSlide');
    return page.locator('.ed-shapeview .ed-seg[aria-label="戸のある側"]').isVisible()
      && page.locator('.ed-shapeview .ed-seg[aria-label="開ける側（戸が動く側）"]').isVisible();
  })());
  await screenshot(page, 'v11-doors');

  // the window on the left wall (the fourth): 開け方
  await walls.nth(3).click();
  await page.locator('.ed-shapeview .ed-open-row').first().click();
  check('窓: 開け方 shows 引き違い', await page.locator('.ed-shapeview .ed-seg[aria-label="開け方"] [aria-pressed="true"]').textContent() === '引き違い');
  check('…the figure: two panes', (await planOf(page)).find((p) => p.kind === 'window')?.parts === 'gap,jamb,jamb,pane,pane');
  await page.locator('.ed-shapeview .ed-seg[aria-label="開け方"] [data-value="casement"]').click();
  check('すべり出し: stored, a pane and the stroke out', await until(page, () => window.__shimai.getState().room.openings.find((o) => o.id === 'ow0001').open === 'casement')
    && await until(page, () => [...document.querySelectorAll('.ed-shapeview .ed-plan-opening[data-kind="window"] .ed-plan-sash')].length === 1));
  check('…the row reads 腰窓（すべり出し）', await until(page, () => [...document.querySelectorAll('.ed-shapeview .ed-open-row')].some((b) => b.textContent.includes('腰窓（すべり出し）'))));
  await page.locator('.ed-shapeview .ed-seg[aria-label="開け方"] [data-value="fixed"]').click();
  check('FIX: one pane', await until(page, () => {
    const g = document.querySelector('.ed-shapeview .ed-plan-opening[data-kind="window"]');
    return g && g.querySelectorAll('.ed-plan-pane').length === 1 && !g.querySelector('.ed-plan-sash');
  }));
  const kindW = page.locator('.ed-shapeview .ed-open-kind select');
  check('窓の種類 lists the three', (await kindW.locator('option').allTextContents()).join('|') === '腰窓|掃き出し窓|小窓');
  await screenshot(page, 'v11-window');
  // the add buttons: ten
  check('この壁に足す offers ten', await page.locator('.ed-shapeview [data-add-opening]').count() === 10);
  // a reload keeps them
  await page.reload();
  await settle(page);
  const after = await openingsOf(page);
  check('after a reload: 片引き戸 and the FIX window', after[0]?.kind === 'singleSlide' && after[1]?.open === 'fixed', after);
  await finish(app);
  await app.close();
}

const SCENARIOS = { size, phone, doors };
const wanted = process.argv.slice(2);
for (const name of wanted.length ? wanted : Object.keys(SCENARIOS)) {
  console.log(`\n${name}`);
  try {
    await SCENARIOS[name]();
  } catch (err) {
    failures += 1;
    console.log(`  ✗ ${name} threw: ${err.stack ?? err}`);
  }
}
console.log(failures ? `\n${failures} failure(s)` : '\nall passed');
process.exit(failures ? 1 : 0);
