// Editor test (SPEC §9): drives the edit-mode panel with real clicks, typing and keys on a 1440×900 desktop, plus
// a phone smoke check, and verifies each change in the store: in state right after the write, and after a reload.
// Every scenario starts from a fresh sample database. Exit code 1 on any failure. Screenshots: test/out/editor-*.png
// (more46: test/out/editor46/*.png).
//   node test/e2e/editor.mjs               all scenarios
//   node test/e2e/editor.mjs layout keys   only the named ones
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { launchApp, waitForReady, screenshot, sleep, loadSample, sampleWithCase, sampleInCloset, sampleShaped, sampleSloped, TESTCASE, OUT_DIR } from '../browser.mjs';
import { addPreset, openCatalog, closeCatalog, CATALOG } from './catalog-lib.mjs';
import { touchDrag, mouseDrag } from '../scene/drag.mjs';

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

// ------------------------------------------------------------------------------------------ helpers

const getF = (page, id) => page.evaluate((fid) => {
  const f = window.__shimai.getState().furniture.find((x) => x.id === fid);
  return f ? JSON.parse(JSON.stringify(f)) : null;
}, id);

const fieldOf = (page, id, key) => page.evaluate(([fid, k]) =>
  window.__shimai.getState().furniture.find((x) => x.id === fid)?.[k], [id, key]);

const waitF = (page, id, fn, timeout) => until(page, ([fid, src]) => {
  const f = window.__shimai.getState().furniture.find((x) => x.id === fid);
  // eslint-disable-next-line no-new-func
  return !!f && new Function('f', `return (${src})(f);`)(f);
}, [id, fn.toString()], timeout);

const layoutIds = (page, id) => page.evaluate((fid) => {
  const f = window.__shimai.getState().furniture.find((x) => x.id === fid);
  return f ? window.__shimai.model.normalizeLayout(f.layout).rows.map((r) => r.cells.map((c) => c.id)) : null;
}, id);

const rowSizesOf = (page, id) => page.evaluate((fid) => {
  const f = window.__shimai.getState().furniture.find((x) => x.id === fid);
  const out = [];
  for (const c of window.__shimai.model.computeCells(f)) if (c.col === 0) out[c.row] = c.y1 - c.y0;
  return out;
}, id);

const gapsOf = (page, id) => page.evaluate((fid) => {
  const s = window.__shimai.getState();
  const f = s.furniture.find((x) => x.id === fid);
  const room = s.rooms.find((r) => r.id === f.roomId);
  const fp = window.__shimai.model.footprint(f);
  return { left: fp.x0 + room.width / 2, back: fp.z0 + room.depth / 2, right: room.width / 2 - fp.x1, front: room.depth / 2 - fp.z1 };
}, id);

async function poll(fn, timeout = 3000) {
  const t0 = Date.now();
  for (;;) {
    if (await fn()) return true;
    if (Date.now() - t0 > timeout) return false;
    await sleep(50);
  }
}

const info = (page) => page.evaluate(() => window.__shimai.editor?.debugInfo?.() ?? null);
const modalOpen = (page) => page.evaluate(() => document.getElementById('app').hasAttribute('data-modal'));
const near = (a, b, eps = 0.15) => Math.abs(a - b) <= eps;

async function editMode(page, { tap = false } = {}) {
  if (await page.evaluate(() => window.__shimai.getState().mode !== 'edit')) {
    const b = page.locator('.mode-btn[data-mode="edit"]');
    if (tap) await b.tap();
    else await b.click();
  }
  return until(page, () => window.__shimai.getState().mode === 'edit' && window.__shimai.editor?.debugInfo().editing);
}

async function pick(page, id, { tap = false } = {}) {
  const row = page.locator(`.ed-frow[data-fid="${id}"]`);
  // the list of pieces is in 家具 (design 2026-11-19)
  if (await page.evaluate(() => window.__shimai.editor.debugInfo().part) === 'room') await editPart(page, 'furniture', { tap });
  if (tap) await row.tap();
  else await row.click();
  return until(page, (fid) => window.__shimai.editor.debugInfo().furnitureId === fid
    && !document.querySelector('.ed-furnview').closest('[hidden]'), id);
}

async function reload(page) {
  await page.reload();
  await waitForReady(page);
  // A second after a page commits, Chromium deletes the old page's compositor, which waits until the GPU has drawn
  // every queued frame. On SwiftShader that blocks the page for seconds, so it is waited out here, not in a check.
  await page.evaluate(() => new Promise((resolve) => {
    const nav = performance.getEntriesByType('navigation')[0];
    setTimeout(() => scheduler.postTask(resolve, { priority: 'background' }),
      Math.max(0, (nav ? nav.domInteractive : 0) + 1200 - performance.now()));
  }));
}

const basic = (page, name) => page.locator((/^(幅|奥行き|高さ)（cm）$/.test(name) ? '.ed-furnview .ed-size' : '.ed-furnview .ed-basics')).getByLabel(name, { exact: true });
const roomField = (page, name) => page.locator('.ed-roomview').getByLabel(name, { exact: true });
const card = (page, i) => page.locator('.ed-rows > li').nth(i);

async function type(locator, value) {
  await locator.fill(value);
  await locator.press('Enter');
}

// The inline message of a field when it is marked invalid, '' otherwise.
const errorOf = (locator) => locator.evaluate((el) => (el.getAttribute('aria-invalid') === 'true'
  ? document.getElementById(el.getAttribute('aria-describedby') || '')?.textContent || '?' : ''));

async function dialog(page) {
  if (!await until(page, () => document.getElementById('app').hasAttribute('data-modal'), null, 3000)) return null;
  return page.evaluate(() => {
    const cards = document.querySelectorAll('.modal-layer .dialog-card');
    const d = cards[cards.length - 1];
    return {
      title: d?.querySelector('.dialog-title')?.textContent ?? '',
      text: d?.querySelector('.dialog-text')?.textContent ?? '',
      buttons: [...(d?.querySelectorAll('button') ?? [])].map((b) => b.textContent.trim()),
    };
  });
}

async function answer(page, label) {
  await page.locator('.modal-layer .dialog-card').last().getByRole('button', { name: label, exact: true }).click();
  return until(page, () => !document.getElementById('app').hasAttribute('data-modal'), null, 3000);
}

const toastShown = (page, text) => until(page, (t) =>
  [...document.querySelectorAll('.toast .toast-text')].some((n) => n.textContent.includes(t)), text, 3000);

async function noFocus(page) {
  await page.evaluate(() => document.activeElement?.blur?.());
}

async function settleScene(page) {
  await until(page, () => window.__shimai.getState().sceneStatus !== 'loading', null, 20000);
  await until(page, () => !window.__shimai.scene?.debugInfo?.().animating, null, 5000);
}

async function finish(app) {
  await sleep(150);
  check('no console errors', app.consoleErrors.length === 0, app.consoleErrors);
  check('no requests to other hosts', app.blockedRequests.length === 0, app.blockedRequests);
}

// ---------------------------------------------------------------------------------------- scenarios

// Room view, then every property of one piece: typed values, bad values, the live preview, a refused write,
// position by wall distance, rotation and colour, and a reload.
async function basics() {
  const app = await launchApp();
  const { page } = app;
  check('edit mode opens the editor', await editMode(page));
  const view = await info(page);
  check('room view first', view?.view === 'room', view);
  check('the room\'s 6 pieces are listed', await page.locator('.ed-frow').count() === 6);
  const presets = await page.evaluate(() => window.__shimai.model.PRESET_KEYS.length);
  await openCatalog(page, 'all');
  check(`the catalog lists all ${presets}`, await page.locator(`${CATALOG} .ed-preset[data-preset]`).count() === presets);
  await closeCatalog(page);
  check('sample note shows 27 things', (await page.locator('.ed-note-text').textContent()).includes('27個'));

  check('a list row opens that piece', await pick(page, 'f-chest'));
  check('title is the piece\'s name', (await page.locator('.ed-furnview .ed-title').textContent()) === 'タンス');
  check('row is marked current', await page.evaluate(() => window.__shimai.getState().selection.furnitureId === 'f-chest'));
  check('keyboard hint as in SPEC §9', await page.locator('.ed-furnview .ed-hint-kbd').textContent()
    === '床の上でドラッグして移動 · 矢印キーで1cm（Shiftで10cm）· Rで回転');

  await type(basic(page, '名前'), 'わたしのタンス');
  check('name is written', await waitF(page, 'f-chest', (f) => f.name === 'わたしのタンス'));
  check('title follows the name', await until(page, () => document.querySelector('.ed-furnview .ed-title').textContent === 'わたしのタンス'));
  await type(basic(page, '名前'), '   ');
  check('a blank name is refused inline', (await errorOf(basic(page, '名前'))).includes('名前'));
  check('…and not written', await fieldOf(page, 'f-chest', 'name') === 'わたしのタンス');
  await basic(page, '名前').press('Escape');
  check('Escape puts the stored name back', await basic(page, '名前').inputValue() === 'わたしのタンス'
    && !(await errorOf(basic(page, '名前'))));

  const W = basic(page, '幅（cm）');
  await type(W, '100');
  check('W 100 is written', await waitF(page, 'f-chest', (f) => f.width === 100));
  await type(basic(page, '奥行き（cm）'), '４０');
  check('full-width digits are read (D 40)', await waitF(page, 'f-chest', (f) => f.depth === 40));
  await type(basic(page, '高さ（cm）'), '120cm');
  check('"120cm" is read (H 120)', await waitF(page, 'f-chest', (f) => f.height === 120));

  await type(W, 'abc');
  check('non-numbers get an inline error', !!(await errorOf(W)), await errorOf(W));
  check('…and are not written', await fieldOf(page, 'f-chest', 'width') === 100);
  await W.press('Escape');
  check('Escape restores the value and clears the error', await W.inputValue() === '100' && !(await errorOf(W)));
  await type(W, '2');
  check('out of range gets the range in the message', (await errorOf(W)).includes('5'), await errorOf(W));
  check('…and is not written', await fieldOf(page, 'f-chest', 'width') === 100);
  await W.press('Escape');

  await W.fill('150');
  const fw = () => page.evaluate(() => getComputedStyle(document.querySelector('.ed-furnview .ed-front')).getPropertyValue('--fw').trim());
  check('typing previews in the front view before it is written', await fw() === '150' && await fieldOf(page, 'f-chest', 'width') === 100);
  await W.press('Escape');
  check('Escape drops the preview', await fw() === '100');

  // Twice: the store retries a transient failure once.
  await page.evaluate(() => window.__mockClaude.failNext('update', 'unavailable', { times: 2 }));
  await type(basic(page, '高さ（cm）'), '130');
  check('a refused write shows an error toast', await until(page, () => !!document.querySelector('.toast[data-kind="error"]'), null, 3000));
  check('…and the stored height comes back', await waitF(page, 'f-chest', (f) => f.height === 120)
    && await until(page, () => document.querySelector('.ed-furnview .ed-size').querySelectorAll('input')[2].value === '120'));

  await type(basic(page, '左の壁から（cm）'), '20');
  check('left wall distance 20', await poll(async () => near((await gapsOf(page, 'f-chest')).left, 20)), await gapsOf(page, 'f-chest'));
  await type(basic(page, '奥の壁から（cm）'), '30');
  check('back wall distance 30', await poll(async () => near((await gapsOf(page, 'f-chest')).back, 30)), await gapsOf(page, 'f-chest'));
  check('readout shows the other two walls', (await page.locator('.ed-readout').textContent()).includes('右の壁まで'));
  await type(basic(page, '左の壁から（cm）'), '9999');
  check('too far is kept inside the room', await poll(async () => near((await gapsOf(page, 'f-chest')).right, 0, 0.6)), await gapsOf(page, 'f-chest'));
  check('…with a note saying so', await until(page, () => [...document.querySelectorAll('.ed-furnview .ed-msg.is-note')]
    .some((n) => !n.hidden && n.textContent.includes('部屋に収まるように'))));

  await page.click('[data-act="rot-plus"]');
  check('+90° rotates to 90', await waitF(page, 'f-chest', (f) => f.rotation === 90));
  check('rotation readout', (await page.locator('.ed-rot-val').textContent()).includes('正面が右向き'));
  await page.click('[data-act="rot-minus"]');
  await page.click('[data-act="rot-minus"]');
  check('−90° twice rotates to 270', await waitF(page, 'f-chest', (f) => f.rotation === 270));

  await page.click('.ed-swatch[data-color="#5b4033"]');
  check('a swatch sets the colour', await waitF(page, 'f-chest', (f) => f.color === '#5b4033'));
  check('…and is shown pressed', await page.getAttribute('.ed-swatch[data-color="#5b4033"]', 'aria-pressed') === 'true');
  await page.evaluate(() => {
    const input = document.querySelector('.ed-color-input');
    input.value = '#3366aa';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
  check('the colour picker sets any colour', await waitF(page, 'f-chest', (f) => f.color === '#3366aa'));
  check('…and marks the custom swatch', await page.evaluate(() => document.querySelector('.ed-swatch-custom').classList.contains('is-on')));

  const before = await getF(page, 'f-chest');
  await screenshot(page, 'editor-desktop-piece');
  await reload(page);
  const after = await getF(page, 'f-chest');
  const keys = ['name', 'width', 'depth', 'height', 'x', 'z', 'rotation', 'color'];
  const diff = keys.filter((k) => before[k] !== after[k]);
  check('everything survives a reload', diff.length === 0, diff.map((k) => [k, before[k], after[k]]));
  check('the editor shows the stored values after a reload', await editMode(page) && await pick(page, 'f-chest')
    && await basic(page, '幅（cm）').inputValue() === '100' && await basic(page, '名前').inputValue() === 'わたしのタンス');
  await finish(app);
  return app;
}

// 段と仕切り on the chest (one thing in each drawer): every control, the warnings before things lose their place,
// cell ids that never change, and a reload.
async function layout() {
  const app = await launchApp();
  const { page } = app;
  await editMode(page);
  await pick(page, 'f-chest');
  const start = await layoutIds(page, 'f-chest');
  check('chest starts with 4 rows', JSON.stringify(start) === JSON.stringify([['ch1l', 'ch1r'], ['ch2'], ['ch3'], ['ch4']]), start);
  check('summary shows rows and cells', (await page.locator('.ed-layout .ed-sec-count').first().textContent()) === '4段・5区画');
  check('a card per row', await page.locator('.ed-rows > li').count() === 4);
  check('the preview has a cell per compartment', await page.locator('.ed-front-cell').count() === 5);

  await card(page, 1).locator('.ed-card-grid select').selectOption('shelf');
  check('row kind → 棚', await waitF(page, 'f-chest', (f) => f.layout.rows[1].cells[0].kind === 'shelf' && f.layout.rows[1].cells[0].id === 'ch2'));
  check('no warning when nothing loses its place', !await modalOpen(page));

  await card(page, 1).getByRole('button', { name: '区画を増やす' }).click();
  check('区画 + adds a cell and keeps the first id', await waitF(page, 'f-chest', (f) => f.layout.rows[1].cells.length === 2 && f.layout.rows[1].cells[0].id === 'ch2'));
  const added = (await layoutIds(page, 'f-chest'))[1][1];
  check('the new cell has a fresh id', !start.flat().includes(added), added);
  await card(page, 1).getByRole('button', { name: '区画を減らす' }).click();
  check('区画 − removes the empty cell without asking', await waitF(page, 'f-chest', (f) => f.layout.rows[1].cells.length === 1) && !await modalOpen(page));

  await card(page, 0).getByRole('button', { name: '区画を減らす' }).click();
  const warn = await dialog(page);
  check('removing a cell with things in it warns first', !!warn && warn.text.includes('1個') && warn.title.includes('減らし'), warn);
  await answer(page, 'やめる');
  check('cancel keeps the cell', JSON.stringify((await layoutIds(page, 'f-chest'))[0]) === '["ch1l","ch1r"]');
  await card(page, 0).getByRole('button', { name: '区画を減らす' }).click();
  await dialog(page);
  await answer(page, '減らす');
  check('confirm removes it', await waitF(page, 'f-chest', (f) => f.layout.rows[0].cells.length === 1 && f.layout.rows[0].cells[0].id === 'ch1l'));
  check('…and its thing is reported without a place', await until(page, () => {
    const n = document.querySelector('.ed-layout .ed-hint-quiet');
    return n && !n.hidden && n.textContent.includes('1個');
  }));
  check('…and the thing itself is kept', await page.evaluate(() => window.__shimai.getState().items.length === 27));

  const height = card(page, 1).locator('.ed-card-grid input');
  await type(height, '30');
  check('row height in cm', await poll(async () => near((await rowSizesOf(page, 'f-chest'))[1], 30, 0.2)), await rowSizesOf(page, 'f-chest'));
  await type(height, '999');
  check('an impossible height names the range', (await errorOf(height)).includes('範囲'), await errorOf(height));
  check('…and changes nothing', near((await rowSizesOf(page, 'f-chest'))[1], 30, 0.2));
  await height.press('Escape');

  const idsBefore = (await layoutIds(page, 'f-chest')).map((r) => r[0]);
  await page.click('[data-act="add-row"]');
  check('段を追加 adds a row at the bottom', await waitF(page, 'f-chest', (f) => f.layout.rows.length === 5));
  const withNew = (await layoutIds(page, 'f-chest')).map((r) => r[0]);
  check('existing rows keep their ids and order', JSON.stringify(withNew.slice(0, 4)) === JSON.stringify(idsBefore), withNew);
  const newRow = withNew[4];

  await page.getByRole('button', { name: '1段目を下へ移動' }).click();
  check('moving a row down swaps it', await waitF(page, 'f-chest', (f) => f.layout.rows[0].cells[0].id === 'ch2' && f.layout.rows[1].cells[0].id === 'ch1l'));
  check('focus stays on the row tools', await page.evaluate(() => !!document.activeElement?.closest('.ed-card-tools')));
  await page.getByRole('button', { name: '2段目を上へ移動' }).click();
  check('…and back up', await waitF(page, 'f-chest', (f) => f.layout.rows[0].cells[0].id === 'ch1l'));

  await page.getByRole('button', { name: '3段目を削除' }).click();
  const rowWarn = await dialog(page);
  check('deleting a row with things warns first', !!rowWarn && rowWarn.title.includes('3段目'), rowWarn);
  await answer(page, 'やめる');
  check('cancel keeps the row', (await layoutIds(page, 'f-chest')).length === 5);
  await page.getByRole('button', { name: '3段目を削除' }).click();
  await dialog(page);
  await answer(page, '削除する');
  check('confirm deletes it', await waitF(page, 'f-chest', (f) => f.layout.rows.length === 4 && !f.layout.rows.some((r) => r.cells[0].id === 'ch3')));
  await page.getByRole('button', { name: '4段目を削除' }).click();
  check('an empty row goes without asking', await waitF(page, 'f-chest', (f) => f.layout.rows.length === 3) && !await modalOpen(page));
  check('…it was the added one', !(await layoutIds(page, 'f-chest')).flat().includes(newRow));

  await page.click('[data-act="even-rows"]');
  check('高さをそろえる evens the rows', await waitF(page, 'f-chest', (f) => new Set(f.layout.rows.map((r) => r.h)).size === 1));

  const c0 = card(page, 0);
  await c0.locator('.ed-disclosure').click();
  check('区画ごとの設定 opens the cells', await c0.locator('.ed-cellsbox').isVisible());
  const cellLabel = c0.locator('.ed-cellrow').first().locator('input').nth(1);
  await type(cellLabel, 'くつした');
  check('a cell can be named', await waitF(page, 'f-chest', (f) => f.layout.rows[0].cells[0].label === 'くつした'));
  check('the preview shows the name', await until(page, () => document.querySelector('.ed-front-cell[data-c="ch1l"] .ed-front-label')?.textContent === 'くつした'));
  await c0.locator('.ed-cellrow').first().locator('select').selectOption('door');
  check('a cell can change kind', await waitF(page, 'f-chest', (f) => f.layout.rows[0].cells[0].kind === 'door'));

  await c0.getByRole('button', { name: '区画を増やす' }).click();
  await waitF(page, 'f-chest', (f) => f.layout.rows[0].cells.length === 2);
  const widthInput = c0.locator('.ed-cellrow').first().locator('input').first();
  await type(widthInput, '30');
  check('cell width in cm', await until(page, () => {
    const f = window.__shimai.getState().furniture.find((x) => x.id === 'f-chest');
    const c = window.__shimai.model.computeCells(f).find((x) => x.id === 'ch1l');
    return Math.abs(c.x1 - c.x0 - 30) < 0.25;
  }));
  await c0.getByRole('button', { name: '幅をそろえる' }).click();
  check('幅をそろえる evens the cells', await waitF(page, 'f-chest', (f) => f.layout.rows[0].cells.every((c) => c.w === 1)));
  await c0.locator('.ed-cellrow').nth(1).getByRole('button', { name: '右の区画を削除' }).click();
  check('an empty cell is deleted without asking', await waitF(page, 'f-chest', (f) => f.layout.rows[0].cells.length === 1) && !await modalOpen(page));

  await card(page, 0).locator('.ed-card-grid select').selectOption('void');
  const voidWarn = await dialog(page);
  check('なし on a row with things warns first', !!voidWarn && voidWarn.title.includes('なし'), voidWarn);
  await answer(page, '「なし」にする');
  check('…then the row becomes なし', await waitF(page, 'f-chest', (f) => f.layout.rows[0].cells[0].kind === 'void'));

  await page.locator('.ed-front-cell[data-c="ch4"]').click();
  check('clicking the preview opens that cell\'s settings', await until(page, () => {
    const a = document.activeElement;
    return a?.tagName === 'INPUT' && !!a.closest('.ed-cellrow[data-key="ch4"]');
  }));

  const kept = await page.evaluate(() => window.__shimai.getState().items.filter((i) => ['ch2', 'ch4'].includes(i.cellId)).map((i) => i.cellId));
  check('things in untouched cells keep their place', kept.length === 2, kept);
  const beforeReload = await getF(page, 'f-chest');
  await screenshot(page, 'editor-desktop-layout');
  await reload(page);
  const afterReload = await getF(page, 'f-chest');
  check('the layout survives a reload', JSON.stringify(beforeReload.layout) === JSON.stringify(afterReload.layout),
    { before: beforeReload.layout, after: afterReload.layout });

  // One row of cells only for the 跳ね上げ式ベッド (its deck lifts over them) and the ファイルボックス (its slanted
  // sides): 段を追加 is off, and pressed anyway it adds nothing. The 収納ボックス keeps it.
  check('edit mode again', await editMode(page));
  const addRowBtn = page.locator('.ed-furnview [data-act="add-row"]');
  const mainRows = (id) => page.evaluate((fid) => {
    const { getState, model } = window.__shimai;
    const f = getState().furniture.find((x) => x.id === fid);
    return model.normalizeLayout((model.isPartsBed(f) ? model.partFurniture(f, 'main') : f).layout).rows.length;
  }, id);
  for (const [key, off] of [['liftbed', true], ['filebox', true], ['openbox', false]]) {
    const id = await page.evaluate((k) => window.__shimai.actions.addFurniture(k), key);
    await until(page, (fid) => window.__shimai.editor.debugInfo().furnitureId === fid
      && !document.querySelector('.ed-furnview').closest('[hidden]'), id);
    const n = await mainRows(id);
    const shownOff = await addRowBtn.getAttribute('aria-disabled') === 'true';
    await addRowBtn.click({ force: true });
    if (off) await sleep(400);
    else await until(page, ([fid, k]) => window.__shimai.getState().furniture.find((f) => f.id === fid).layout.rows.length > k, [id, n]);
    const m = await mainRows(id);
    check(`${key}: 段を追加 ${off ? 'is off, and pressing it adds no row' : 'adds a row'}`,
      shownOff === off && m === (off ? n : n + 1), { shownOff, n, m });
  }
  await finish(app);
  return app;
}

// Presets, duplicate and the two delete choices.
async function pieces() {
  const app = await launchApp();
  const { page } = app;
  await editMode(page);
  await addPreset(page, 'bookshelf');
  check('a preset adds a piece', await until(page, () => window.__shimai.getState().furniture.length === 7));
  const s1 = await page.evaluate(() => window.__shimai.getState().selection.furnitureId);
  check('…selects it and opens it', !!s1 && (await info(page)).furnitureId === s1);
  check('…with a toast', await toastShown(page, '追加しました'));

  await page.click('[data-act="duplicate"]');
  check('複製 adds a copy', await until(page, () => window.__shimai.getState().furniture.length === 8));
  const s2 = await page.evaluate(() => window.__shimai.getState().selection.furnitureId);
  const [a, b] = [await getF(page, s1), await getF(page, s2)];
  const ids = (f) => f.layout.rows.flatMap((r) => r.cells.map((c) => c.id));
  check('the copy is selected', s2 && s2 !== s1);
  check('the copy has fresh cell ids', ids(b).every((id) => !ids(a).includes(id)) && ids(b).length === ids(a).length);
  check('the copy has its own name', a.name !== b.name, [a.name, b.name]);

  await page.click('[data-act="delete"]');
  const empty = await dialog(page);
  check('an empty piece asks once', !!empty && empty.buttons.includes('削除する'), empty);
  await answer(page, 'やめる');
  check('cancel keeps it', !!await getF(page, s2));
  await page.click('[data-act="delete"]');
  await dialog(page);
  await answer(page, '削除する');
  check('delete removes it', await until(page, (id) => !window.__shimai.getState().furniture.some((f) => f.id === id), s2));
  check('…back to the room view', (await info(page)).view === 'room');
  check('…with a toast', await toastShown(page, '削除しました'));

  await pick(page, 'f-desk');
  await page.click('[data-act="delete"]');
  const choice = await dialog(page);
  check('a piece with things offers both choices', !!choice && choice.text.includes('6個')
    && choice.buttons.includes('中の物も削除') && choice.buttons.includes('物は残す（場所が未設定に）'), choice);
  await answer(page, 'やめる');
  check('cancel keeps the desk', !!await getF(page, 'f-desk'));
  await page.click('[data-act="delete"]');
  await dialog(page);
  await answer(page, '物は残す（場所が未設定に）');
  check('keep: the desk goes', await until(page, () => !window.__shimai.getState().furniture.some((f) => f.id === 'f-desk')));
  check('…its 6 things stay', await page.evaluate(() => {
    const s = window.__shimai.getState();
    return s.items.length === 27 && s.items.filter((i) => i.furnitureId === 'f-desk').length === 6;
  }));

  await pick(page, 'f-closet');
  await page.click('[data-act="delete"]');
  await dialog(page);
  await answer(page, '中の物も削除');
  check('all: the closet goes', await until(page, () => !window.__shimai.getState().furniture.some((f) => f.id === 'f-closet')));
  check('…with its 5 things', await until(page, () => window.__shimai.getState().items.length === 22));
  await finish(app);
  return app;
}

// Keyboard shortcuts, and when they must stay quiet.
async function keys() {
  const app = await launchApp();
  const { page } = app;
  await editMode(page);
  await pick(page, 'f-chest');
  await noFocus(page);
  const x0 = await fieldOf(page, 'f-chest', 'x');
  await page.keyboard.press('ArrowRight');
  check('→ moves 1 cm', await waitF(page, 'f-chest', new Function('f', `return Math.abs(f.x - ${x0 + 1}) < 0.01`)));
  await page.keyboard.press('Shift+ArrowRight');
  check('Shift+→ moves 10 cm', await waitF(page, 'f-chest', new Function('f', `return Math.abs(f.x - ${x0 + 11}) < 0.01`)));
  await page.keyboard.press('ArrowLeft');
  check('← moves back', await waitF(page, 'f-chest', new Function('f', `return Math.abs(f.x - ${x0 + 10}) < 0.01`)));
  const z0 = await fieldOf(page, 'f-chest', 'z');
  await page.keyboard.press('ArrowDown');
  check('↓ moves toward the front', await waitF(page, 'f-chest', new Function('f', `return Math.abs(f.z - ${z0 + 1}) < 0.01`)));
  await page.keyboard.press('Shift+ArrowUp');
  check('Shift+↑ stops at the back wall', await poll(async () => near((await gapsOf(page, 'f-chest')).back, 0, 0.01)), await gapsOf(page, 'f-chest'));

  await page.keyboard.press('r');
  check('R rotates +90°', await waitF(page, 'f-chest', (f) => f.rotation === 90));
  await page.keyboard.press('Shift+R');
  check('Shift+R rotates back', await waitF(page, 'f-chest', (f) => f.rotation === 0));

  const before = await getF(page, 'f-chest');
  await basic(page, '名前').focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('r');
  await sleep(100);
  const typed = await getF(page, 'f-chest');
  check('no moves or turns while typing', typed.x === before.x && typed.rotation === before.rotation);
  await basic(page, '名前').press('Escape');
  await noFocus(page);

  const ctrl = await page.evaluate(() => {
    const e = new KeyboardEvent('keydown', { key: 'r', code: 'KeyR', ctrlKey: true, bubbles: true, cancelable: true });
    document.body.dispatchEvent(e);
    return e.defaultPrevented;
  });
  await sleep(50);
  check('Ctrl+R is left to the browser', !ctrl && await fieldOf(page, 'f-chest', 'rotation') === 0);

  await page.keyboard.press('Delete');
  const d = await dialog(page);
  check('Delete opens the delete choice', !!d && d.buttons.includes('中の物も削除'), d);
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('r');
  await sleep(100);
  const during = await getF(page, 'f-chest');
  check('no moves or turns while a dialog is open', during.x === before.x && during.rotation === 0);
  await page.keyboard.press('Escape');
  check('Escape closes the dialog', await until(page, () => !document.getElementById('app').hasAttribute('data-modal')));
  check('…and keeps the piece selected', !!await getF(page, 'f-chest') && (await info(page)).furnitureId === 'f-chest');

  await noFocus(page);
  await page.keyboard.press('Escape');
  check('Escape deselects', await until(page, () => window.__shimai.getState().selection.furnitureId === null));
  check('…back to the room view', (await info(page)).view === 'room');
  await page.keyboard.press('ArrowRight');
  await sleep(50);
  check('arrows do nothing without a selection', (await fieldOf(page, 'f-chest', 'x')) === before.x);

  // Panel controls used by keyboard until they stop keep the focus, and the arrows then stay with the panel (a
  // disabled button used to drop the focus to <body>, where the arrows moved the piece).
  await pick(page, 'f-chest');
  const cellsOf1 = () => page.evaluate(() => window.__shimai.getState().furniture.find((f) => f.id === 'f-chest').layout.rows[1].cells.length);
  const focused = () => page.evaluate(() => {
    const a = document.activeElement;
    return a === document.body ? 'body' : `${a.getAttribute('aria-label') || a.textContent.trim()}${a.getAttribute('aria-disabled') === 'true' ? ' (off)' : ''}`;
  });
  const stays = async (keys) => {
    await sleep(300); // a focus that is lost moves to <body> at the browser's next frame
    const at = await getF(page, 'f-chest');
    for (const k of keys) await page.keyboard.press(k);
    await sleep(150);
    const now = await getF(page, 'f-chest');
    return now.x === at.x && now.z === at.z;
  };
  await card(page, 1).getByRole('button', { name: '区画を増やす' }).focus();
  await page.keyboard.press('Enter');
  await poll(async () => (await cellsOf1()) === 2);
  await card(page, 1).getByRole('button', { name: '区画を減らす' }).focus();
  await page.keyboard.press('Enter');
  await poll(async () => (await cellsOf1()) === 1);
  check('…the arrows then do not move the piece', await stays(['ArrowRight', 'ArrowUp']));
  check('区画 − pressed to 1 keeps the focus', (await focused()) === '区画を減らす (off)', await focused());
  await page.keyboard.press('Enter');
  await sleep(150);
  check('…and Enter on it does nothing', (await cellsOf1()) === 1);
  await page.locator('.ed-furnview [data-act="save-template"]').focus();
  await page.keyboard.press('Enter');
  check('マイ家具に保存 by Enter saves', await until(page, () => window.__shimai.getState().templates.length === 1));
  check('…and the arrows then do not move the piece', await stays(['ArrowLeft']));
  check('…it keeps the focus', (await focused()) === 'マイ家具に保存', await focused());
  // A 区画 deleted by keyboard takes its button away: the focus falls to <body>, the arrows still stay with the panel.
  await card(page, 1).getByRole('button', { name: '区画を増やす' }).focus();
  await page.keyboard.press('Enter');
  await poll(async () => (await cellsOf1()) === 2);
  await card(page, 1).locator('.ed-disclosure').click();
  await card(page, 1).getByRole('button', { name: '右の区画を削除' }).focus();
  await page.keyboard.press('Enter');
  await poll(async () => (await cellsOf1()) === 1);
  check('a 区画 deleted by keyboard: the arrows do not move the piece', await stays(['ArrowLeft', 'ArrowDown']), await focused());

  await addPreset(page, 'colorbox');
  await until(page, () => window.__shimai.getState().furniture.length === 7);
  const fresh = await page.evaluate(() => window.__shimai.getState().selection.furnitureId);
  await noFocus(page);
  await page.keyboard.press('Backspace');
  const d2 = await dialog(page);
  check('Backspace asks before deleting an empty piece', !!d2 && d2.buttons.includes('削除する'), d2);
  await answer(page, '削除する');
  check('…and deletes it', await until(page, (id) => !window.__shimai.getState().furniture.some((f) => f.id === id), fresh));

  await page.click('.mode-btn[data-mode="view"]');
  await until(page, () => window.__shimai.getState().mode === 'view');
  await page.evaluate(() => window.__shimai.actions.selectFurniture('f-chest'));
  await noFocus(page);
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('r');
  await sleep(100);
  const viewed = await getF(page, 'f-chest');
  check('shortcuts are off in view mode', viewed.x === before.x && viewed.rotation === 0);
  await finish(app);
  return app;
}

// Rooms: add, rename, resize (pieces are pulled inside), floor, switch, delete.
async function rooms() {
  const app = await launchApp();
  const { page } = app;
  await editMode(page);
  await editPart(page, 'room');
  await page.click('[data-act="add-room"]');
  check('部屋を追加 adds a room and opens it', await until(page, () => {
    const s = window.__shimai.getState();
    return s.rooms.length === 2 && s.room?.id !== 'sample-room';
  }));
  const roomId = await page.evaluate(() => window.__shimai.getState().room.id);
  check('the new room\'s name is ready to type', await until(page, () => document.activeElement?.closest('.ed-roomview .ed-field')?.textContent.includes('部屋の名前')));
  await type(roomField(page, '部屋の名前'), 'テスト部屋');
  check('rename', await until(page, (id) => window.__shimai.getState().rooms.find((r) => r.id === id)?.name === 'テスト部屋', roomId));
  check('the title shows it', await until(page, () => document.querySelector('.ed-roomview .ed-title').textContent === 'テスト部屋'));
  await type(roomField(page, '横幅（cm）'), '400');
  await type(roomField(page, '奥行き（cm）'), '300');
  await type(roomField(page, '天井の高さ（cm）'), '250');
  check('room W/D/H', await until(page, (id) => {
    const r = window.__shimai.getState().rooms.find((x) => x.id === id);
    return r.width === 400 && r.depth === 300 && r.height === 250;
  }, roomId));
  const wInput = roomField(page, '横幅（cm）');
  await type(wInput, '10');
  check('a too-small room is refused inline', (await errorOf(wInput)).includes('50'), await errorOf(wInput));
  await wInput.press('Escape');
  await page.locator('.ed-roomview').getByLabel('床', { exact: true }).selectOption('tatami');
  check('floor', await until(page, (id) => window.__shimai.getState().rooms.find((r) => r.id === id)?.floor === 'tatami', roomId));

  await addPreset(page, 'chest');
  await until(page, () => window.__shimai.getState().furniture.length === 7);
  const fid = await page.evaluate(() => window.__shimai.getState().selection.furnitureId);
  await type(basic(page, '左の壁から（cm）'), '9999');
  check('the chest sits at the right wall', await poll(async () => near((await gapsOf(page, fid)).right, 0, 0.6)), await gapsOf(page, fid));
  await page.click('.ed-back');
  check('the back button returns to the room', await until(page, () => window.__shimai.editor.debugInfo().view === 'room'));
  await editPart(page, 'room');
  await type(roomField(page, '横幅（cm）'), '300');
  const asked = await dialog(page);
  check('a narrower room asks before it moves the chest', asked?.title === '部屋の横幅を300cmにしますか？' && asked.buttons.includes('300cmにする'), asked);
  await answer(page, '300cmにする');
  check('a narrower room pulls the chest inside', await until(page, (id) => {
    const s = window.__shimai.getState();
    const f = s.furniture.find((x) => x.id === id);
    const fp = window.__shimai.model.footprint(f);
    return s.room.width === 300 && fp.x1 <= 150.01;
  }, fid));

  await reload(page);
  const kept = await page.evaluate((id) => window.__shimai.getState().rooms.find((r) => r.id === id), roomId);
  check('room changes survive a reload', kept?.name === 'テスト部屋' && kept.width === 300 && kept.depth === 300 && kept.floor === 'tatami', kept);
  await editMode(page);
  await page.locator('.ed-roomview .ed-title-overlay').selectOption('sample-room');
  check('the title switches rooms', await until(page, () => window.__shimai.getState().room.id === 'sample-room'));
  await page.locator('.ed-roomview .ed-title-overlay').selectOption(roomId);
  await until(page, (id) => window.__shimai.getState().room.id === id, roomId);

  await page.click('[data-act="delete-room"]');
  const d = await dialog(page);
  check('deleting a room says what goes with it', !!d && d.text.includes('家具1個'), d);
  await answer(page, '削除する');
  check('the room is deleted', await until(page, () => window.__shimai.getState().rooms.length === 1));
  check('…with its furniture', await until(page, (id) => !window.__shimai.getState().furniture.some((f) => f.id === id), fid));
  check('…back in the sample room', await page.evaluate(() => window.__shimai.getState().room.id === 'sample-room'));
  check('no delete button for the last room', !await page.locator('[data-act="delete-room"]').isVisible());
  await finish(app);
  return app;
}

// An empty database: the first room is made from the editor.
async function empty() {
  const app = await launchApp({ seed: null });
  const { page } = app;
  await editMode(page);
  check('no room: a message with 部屋を作る', (await info(page))?.view === 'message'
    && await page.getByRole('button', { name: '部屋を作る' }).isVisible());
  await page.getByRole('button', { name: '部屋を作る' }).click();
  check('…which makes one and opens it', await until(page, () => window.__shimai.getState().rooms.length === 1
    && window.__shimai.editor.debugInfo().view === 'room'));
  check('…ready for furniture', await page.locator('.ed-roomview .ed-catbtn').first().isVisible()
    && await page.locator('.ed-flist').isHidden());
  await finish(app);
  return app;
}

// Sample removal, the camera button, SPEC §12 scenario 5 with a real drag on the floor, and losing access.
async function flow() {
  const app = await launchApp();
  const { page } = app;
  await settleScene(page);
  await editMode(page);

  await page.click('[data-act="camera"]');
  check('真上から見る switches to the top view', await until(page, () => window.__shimai.getState().cameraPreset === 'top'));
  check('…and offers the angled view', (await page.locator('[data-act="camera"]').textContent()).includes('斜めから見る'));
  await page.click('[data-act="camera"]');
  check('…and back', await until(page, () => window.__shimai.getState().cameraPreset === 'perspective'));

  await page.click('[data-act="remove-samples"]');
  const d = await dialog(page);
  check('sample removal asks first', !!d && d.text.includes('27個'), d);
  await answer(page, '削除する');
  check('all 27 sample things go', await until(page, () => window.__shimai.getState().items.length === 0));
  check('…with a toast', await toastShown(page, 'サンプルの物を27個削除しました'));
  check('…and the note goes away', await until(page, () => document.querySelector('.ed-note').hidden));
  check('furniture stays', await page.evaluate(() => window.__shimai.getState().furniture.length === 6));

  await addPreset(page, 'bookshelf');
  await until(page, () => window.__shimai.getState().furniture.length === 7);
  const id = await page.evaluate(() => window.__shimai.getState().selection.furnitureId);
  await settleScene(page);
  const p = await page.evaluate((fid) => window.__shimai.scene?.debugScreenPoint?.(fid) ?? null, id);
  const start = await getF(page, id);
  if (p) {
    await page.mouse.move(p.x, p.y);
    await page.mouse.down();
    for (let i = 1; i <= 12; i += 1) await page.mouse.move(p.x - 5 * i, p.y + 2 * i);
    await page.mouse.up();
  }
  check('dragging the new 本棚 on the floor moves it', !!p && await waitF(page, id,
    new Function('f', `return Math.hypot(f.x - ${start.x}, f.z - ${start.z}) > 5`)), p);
  const dropped = await getF(page, id);
  await reload(page);
  const reloaded = await getF(page, id);
  check('…and the position survives a reload', reloaded && reloaded.x === dropped.x && reloaded.z === dropped.z, [dropped, reloaded]);

  await editMode(page);
  await pick(page, id);
  await type(basic(page, '幅（cm）'), '100');
  check('W 100', await waitF(page, id, (f) => f.width === 100));
  while ((await layoutIds(page, id)).length < 6) {
    const n = (await layoutIds(page, id)).length;
    await page.click('[data-act="add-row"]');
    await until(page, ([fid, k]) => window.__shimai.getState().furniture.find((f) => f.id === fid).layout.rows.length > k, [id, n]);
  }
  check('6 rows', (await layoutIds(page, id)).length === 6);
  await page.click('[data-act="rot-plus"]');
  check('rotated', await waitF(page, id, (f) => f.rotation === 90));
  const cellId = (await layoutIds(page, id))[0][0];
  await page.evaluate(([fid, cid]) => window.__shimai.actions.saveItem({ name: 'テスト本', furnitureId: fid, cellId: cid }), [id, cellId]);
  check('a thing is stored in it', await until(page, () => window.__shimai.getState().items.length === 1));
  await page.click('[data-act="delete"]');
  await dialog(page);
  await answer(page, '中の物も削除');
  check('delete with 中の物も削除', await until(page, (fid) => !window.__shimai.getState().furniture.some((f) => f.id === fid), id));
  check('…removes the thing too', await until(page, () => window.__shimai.getState().items.length === 0));

  await pick(page, 'f-chest');
  await page.evaluate(() => window.__mockClaude.revoke());
  check('losing access leaves edit mode', await until(page, () => window.__shimai.getState().mode === 'view'));
  const x = await fieldOf(page, 'f-chest', 'x');
  await noFocus(page);
  await page.keyboard.press('ArrowRight');
  await sleep(100);
  check('…and the shortcuts stop', await fieldOf(page, 'f-chest', 'x') === x);
  // The revoked subscriptions report an error on purpose; only unexpected errors count here.
  app.consoleErrors.splice(0, app.consoleErrors.length, ...app.consoleErrors.filter((e) => !/revoked|withdrawn/i.test(e)));
  await finish(app);
  return app;
}

// Light and dark screenshots of the panel for review.
async function look() {
  for (const colorScheme of ['light', 'dark']) {
    const app = await launchApp({ colorScheme });
    const { page } = app;
    await settleScene(page);
    await editMode(page);
    await sleep(300);
    await screenshot(page, `editor-desktop-${colorScheme}-room`);
    await pick(page, 'f-desk');
    await sleep(400);
    await screenshot(page, `editor-desktop-${colorScheme}-piece`);
    await page.locator('.ed-rows > li').first().hover();
    await page.evaluate(() => {
      const r = document.querySelector('.editor-root');
      r.scrollTop = r.querySelector('.ed-layout').offsetTop - 8;
    });
    await page.locator('.ed-rows > li').first().locator('.ed-disclosure').click();
    await sleep(300);
    await screenshot(page, `editor-desktop-${colorScheme}-layout`);
    check(`${colorScheme}: rendered`, true);
    await finish(app);
    await app.close();
  }
  return null;
}

// Phone: the editor in the sheet, no sideways scrolling, 44 px targets, 16 px inputs, one edit by touch.
async function phone() {
  const app = await launchApp({ mobile: true });
  const { page } = app;
  await settleScene(page);
  check('edit mode by tap', await editMode(page, { tap: true }));
  await page.evaluate(() => window.__shimai.ui.setSheet?.('full'));
  await sleep(500);
  const overflow = () => page.evaluate(() => {
    const r = document.querySelector('.editor-root');
    return { root: r.scrollWidth - r.clientWidth, doc: document.documentElement.scrollWidth - innerWidth };
  });
  const o1 = await overflow();
  check('room view: no sideways scroll', o1.root <= 0 && o1.doc <= 0, o1);
  await screenshot(page, 'editor-phone-room');
  check('a row opens the piece by tap', await pick(page, 'f-desk', { tap: true }));
  await sleep(300);
  const o2 = await overflow();
  check('piece view: no sideways scroll', o2.root <= 0 && o2.doc <= 0, o2);
  const W = basic(page, '幅（cm）');
  await W.tap();
  await W.fill('110');
  await W.press('Enter');
  check('W 110 by touch', await waitF(page, 'f-desk', (f) => f.width === 110));
  await page.locator('.ed-rows > li').first().locator('.ed-disclosure').tap();
  await sleep(200);
  const small = await page.evaluate(() => {
    const out = [];
    for (const el of document.querySelectorAll('.ed button, .ed input:not([type="color"]), .ed select, .ed label.ed-swatch')) {
      if (el.closest('[hidden]') || !el.getClientRects().length || el.disabled) continue;
      const r = el.getBoundingClientRect();
      if (r.height < 43.5 || r.width < 43.5) out.push(`${el.tagName.toLowerCase()}.${[...el.classList].join('.')} ${Math.round(r.width)}×${Math.round(r.height)}`);
    }
    return out;
  });
  check('every control is at least 44 px', small.length === 0, small);
  const fonts = await page.evaluate(() => [...document.querySelectorAll('.ed .ed-input, .ed .ed-select')]
    .filter((el) => el.getClientRects().length).map((el) => parseFloat(getComputedStyle(el).fontSize)).filter((s) => s < 16));
  check('inputs are 16 px (no zoom on focus)', fonts.length === 0, fonts);
  const o3 = await overflow();
  check('cells open: no sideways scroll', o3.root <= 0 && o3.doc <= 0, o3);
  await screenshot(page, 'editor-phone-layout');
  await finish(app);
  return app;
}

// The dialog on top (not one that is closing), or null.
const topDialog = (page) => page.evaluate(() => {
  const layers = [...document.querySelectorAll('.modal-layer:not(.is-closing)')];
  const d = layers[layers.length - 1]?.querySelector('.dialog-card');
  return d ? {
    title: d.querySelector('.dialog-title')?.textContent ?? '',
    text: d.querySelector('.dialog-text')?.textContent ?? '',
    buttons: [...d.querySelectorAll('button')].map((b) => b.textContent.trim()),
  } : null;
});

// Answers the top dialog and waits for the next one, whose text starts with `text`.
async function answerThen(page, label, text) {
  await page.locator('.modal-layer:not(.is-closing) .dialog-card').last().getByRole('button', { name: label, exact: true }).click();
  return until(page, (t) => {
    const layers = [...document.querySelectorAll('.modal-layer:not(.is-closing)')];
    return !!layers[layers.length - 1]?.querySelector('.dialog-text')?.textContent.startsWith(t);
  }, text, 3000);
}

const KBD_FLOOR = '床の上でドラッグして移動 · 矢印キーで1cm（Shiftで10cm）· Rで回転';
const KBD_TOP = '天板の上でドラッグして移動 · 矢印キーで1cm（Shiftで10cm）· Rで回転';
const KBD_CELL = '段の中でドラッグして移動 · 矢印キーで1cm（Shiftで10cm）· Rで回転';
const ROOM_ORDER = 'ベッド|本棚|タンス|小物ケース（タンスの上）|テストケース（タンスの上）|押し入れ|カラーボックス|デスク';
// 置き場所 of a box in the sample: the floor, then each piece's top and compartments that can take it, in list order.
const PLACES = ['床', '本棚の上', ...[1, 2, 3, 4, 5].map((n) => `本棚 › ${n}段目`), 'タンスの上', '押し入れ › 天袋', '押し入れ › 上段',
  '押し入れ › 下段', 'カラーボックスの上', ...[1, 2, 3].map((n) => `カラーボックス › ${n}段目`), 'デスクの上'].join('|');

// Furniture on top (the sample with a 小物ケース on the タンス, plus a テストケース preset that goes on top):
// この上に置く, the 置き場所 select and its refusals, a size or a position the top cannot take, the boxes listed
// under their support, the two questions before deleting a piece that carries boxes, reloads, and the phone.
async function ontop() {
  const seed = await sampleWithCase();
  const app = await launchApp({ seed, extraPresets: TESTCASE });
  const { page } = app;
  await settleScene(page);
  await editMode(page);
  const onTopSec = (p) => p.locator('.ed-furnview .ed-sec', { has: p.locator('.ed-sec-title', { hasText: 'この上に置く' }) });
  const titleMenu = page.locator('.ed-furnview .ed-title-overlay');
  const open = async (id) => {
    await titleMenu.selectOption(id);
    return until(page, (fid) => window.__shimai.editor.debugInfo().furnitureId === fid, id);
  };
  const place = basic(page, '置き場所');
  const placeNow = () => place.evaluate((s) => ({
    value: s.value, shown: s.selectedOptions[0]?.textContent ?? '', options: [...s.options].map((o) => o.textContent),
    help: document.getElementById(s.getAttribute('aria-describedby') || '')?.textContent ?? '',
  }));
  const hintNow = () => page.evaluate(() => ({
    kbd: document.querySelector('.ed-furnview .ed-hint-kbd')?.textContent,
    touch: document.querySelector('.ed-furnview .ed-hint-touch')?.textContent,
  }));

  // 1. この上に置く on the タンス.
  check('タンス opens', await pick(page, 'f-chest'));
  const overlapWarn = page.locator('.ed-furnview .ed-warn:not([data-note])');
  check('…no overlap warning: the 小物ケース rests on it', await overlapWarn.isHidden());
  const onTopLabels = (await onTopSec(page).locator('.ed-preset-label').allTextContents()).join('|');
  check('この上に置く lists the presets that go on top', await onTopSec(page).isVisible()
    && onTopLabels === 'テストケース|ふた付きの箱|ふた付きのかご|引き出しケース|衣装ケース|押入れ用ケース|書類ケース|収納ボックス|ファイルボックス|押入れチェスト', onTopLabels);
  const put = onTopSec(page).locator('.ed-preset[data-preset="testcase"]');
  check('…each named for the piece', await put.getAttribute('aria-label') === 'テストケースを「タンス」の上に置く',
    await put.getAttribute('aria-label'));
  await put.click();
  check('…adds it onto タンス and opens it', await until(page, () => {
    const s = window.__shimai.getState();
    const f = s.furniture.find((x) => x.id === s.selection.furnitureId);
    return f?.type === 'testcase' && f.restsOn === 'f-chest' && window.__shimai.editor.debugInfo().furnitureId === f.id;
  }));
  check('…with a toast', await toastShown(page, '「テストケース」を「タンス」の上に追加しました'));
  const tc = await page.evaluate(() => window.__shimai.getState().selection.furnitureId);
  check('nothing goes on top of a box', await onTopSec(page).isHidden());
  check('…nor on the bed', await open('f-bed') && await onTopSec(page).isHidden());

  // 2. 置き場所 of the 小物ケース.
  const titles = await page.locator('.ed-furnview .ed-title-overlay option').allTextContents();
  check('the title menu lists the boxes under タンス', titles.join('|') === ROOM_ORDER, titles);
  check('小物ケース opens', await open('f-case'));
  check('…no overlap warning: it rests on the タンス', await overlapWarn.isHidden());
  const p1 = await placeNow();
  check('置き場所 shows タンスの上', p1.value === 'f-chest' && p1.shown === 'タンスの上', p1);
  check('…offers 床, then every other piece with a top or compartments to use, in list order', p1.options.join('|') === PLACES, p1.options);
  check('…with the drag tip under it', p1.help === 'ドラッグで、ほかの家具の上に載せたり床に戻したりもできます', p1.help);
  const h1 = await hintNow();
  check('the hint speaks of the top board', h1.kbd === KBD_TOP && h1.touch === '天板の上でドラッグして動かせます', h1);

  // 3. Floor, desk, chest again.
  await place.selectOption({ label: '床' });
  check('床 puts it on the floor', await waitF(page, 'f-case', (f) => f.restsOn === null));
  check('…with a toast', await toastShown(page, '「小物ケース」を床に置きました'));
  check('…the select follows', await poll(async () => (await place.inputValue()) === ''));
  const h2 = await hintNow();
  check('…and the hint speaks of the floor again', h2.kbd === KBD_FLOOR && h2.touch === '床の上でドラッグして動かせます', h2);
  await place.selectOption({ label: 'デスクの上' });
  check('デスクの上 puts it on the desk, turned like the desk', await waitF(page, 'f-case', (f) => f.restsOn === 'f-desk' && f.rotation === 270));
  check('…with a toast', await toastShown(page, '「小物ケース」を「デスク」の上に置きました'));
  await place.selectOption({ label: 'タンスの上' });
  check('タンスの上 puts it back', await waitF(page, 'f-case', (f) => f.restsOn === 'f-chest' && f.rotation === 0));
  check('…with a toast', await toastShown(page, '「小物ケース」を「タンス」の上に置きました'));
  await sleep(300);
  await screenshot(page, 'editor-desktop-ontop-piece');

  // A piece that carries boxes cannot go onto another one: the reason in a toast, the select as it was.
  check('タンス opens', await open('f-chest'));
  await place.selectOption({ label: 'デスクの上' });
  check('a piece carrying boxes is refused with the reason', await until(page, () => [...document.querySelectorAll('.toast[data-kind="error"] .toast-text')]
    .some((n) => n.textContent === '「タンス」の上に箱などが載っているため、ほかの家具の上には置けません。')));
  check('…stays on the floor, and the select shows 床 again', await poll(async () => (await place.inputValue()) === '')
    && await fieldOf(page, 'f-chest', 'restsOn') === null);

  // 4. A size or a position the top cannot take.
  check('小物ケース opens', await open('f-case'));
  const W = basic(page, '幅（cm）');
  await type(W, '95');
  check('a width over the top is refused inline', await errorOf(W)
    === '「小物ケース」は「タンス」の天板（幅90cm・奥行き45cm）からはみ出すため、載せられません。', await errorOf(W));
  check('…and not written', await fieldOf(page, 'f-case', 'width') === 30);
  await W.press('Escape');
  // 左の壁から of the テストケース beside it puts the 小物ケース onto it: it goes to the nearest free spot on the top
  // instead, and the note says where.
  const leftF = basic(page, '左の壁から（cm）');
  const onTc = await page.evaluate((id) => {
    const s = window.__shimai.getState();
    const m = window.__shimai.model;
    const [c, t] = ['f-case', id].map((x) => s.furniture.find((f) => f.id === x));
    const left = Math.round((m.footprint(t).x0 + s.room.width / 2) * 10) / 10;
    const dx = left - (m.footprint(c).x0 + s.room.width / 2);
    return { left, clash: m.conflicts({ ...c, x: c.x + dx }, t, s.furniture) };
  }, tc);
  await type(leftF, String(onTc.left));
  const notesNow = () => page.evaluate(() => [...document.querySelectorAll('.ed-furnview .ed-msg.is-note')]
    .filter((n) => !n.hidden).map((n) => n.textContent));
  check('a wall distance onto another box on the top says where it went instead', onTc.clash && await poll(async () => {
    const shown = await leftF.inputValue();
    return shown !== String(onTc.left) && (await notesNow()).includes(`「タンス」の天板に収まるように、左の壁から${shown}cmにしました`);
  }), { onTc, shown: await leftF.inputValue(), notes: await notesNow() });
  check('…the nearest free spot on the top, clear of the テストケース', await poll(() => page.evaluate(() => {
    const s = window.__shimai.getState();
    const c = s.furniture.find((f) => f.id === 'f-case');
    return c.restsOn === 'f-chest' && !s.roomFurniture.some((o) => window.__shimai.model.conflicts(c, o, s.furniture));
  })));
  await type(basic(page, '左の壁から（cm）'), '9999');
  check('a wall distance past the top says it was kept on the top', await until(page, () => [...document.querySelectorAll('.ed-furnview .ed-msg.is-note')]
    .some((n) => !n.hidden && n.textContent === '「タンス」の天板に収まるように、左の壁から240cmにしました')));
  check('…and it sits at the right edge of the top', await poll(() => page.evaluate(() => {
    const s = window.__shimai.getState();
    const m = window.__shimai.model;
    const [c, chest] = ['f-case', 'f-chest'].map((id) => s.furniture.find((f) => f.id === id));
    return c.restsOn === 'f-chest' && Math.abs(m.footprint(c).x1 - m.footprint(chest).x1) < 0.01;
  })));

  // 5. The room list: ← goes to the タンス first (the 小物ケース rests on it), with the focus on its row there, then to the room.
  await page.click('.ed-back');
  check('← from the 小物ケース opens the タンス, the focus on the 小物ケース row', await until(page, () =>
    window.__shimai.editor.debugInfo().furnitureId === 'f-chest' && !!document.activeElement?.matches('[data-box="f-case"]')),
  await page.evaluate(() => [window.__shimai.editor.debugInfo(), document.activeElement?.outerHTML.slice(0, 80)]));
  await page.click('.ed-back');
  await until(page, () => window.__shimai.editor.debugInfo().view === 'room');
  const rows = await page.locator('.ed-flist .ed-frow-name').allTextContents();
  check('the room list shows the boxes right after タンス', rows.join('|') === ROOM_ORDER, rows);
  check('…named so for screen readers too', (await page.locator('.ed-frow[data-fid="f-case"]').getAttribute('aria-label'))
    ?.startsWith('小物ケース（タンスの上）、'));
  await reload(page);
  check('the placements survive a reload', await page.evaluate((id) => {
    const s = window.__shimai.getState();
    return ['f-case', id].every((x) => s.furniture.find((f) => f.id === x)?.restsOn === 'f-chest');
  }, tc));

  // 6. Deleting the タンス: what happens to the boxes first, then to the things.
  await editMode(page);
  await pick(page, 'f-chest');
  await page.click('[data-act="delete"]');
  const d1 = await dialog(page);
  check('deleting タンス first asks about the boxes on it', d1?.title === '「タンス」を削除しますか？'
    && d1.text === '上に「小物ケース」など2個が載っています。' && d1.buttons.join('|') === '箱を床に下ろす|箱も一緒に削除|やめる', d1);
  check('…箱も一緒に削除 is the dangerous one', (await page.locator('.modal-layer:not(.is-closing) .choice-danger').allTextContents()).join('|') === '箱も一緒に削除');
  await answer(page, 'やめる');
  check('やめる keeps everything', !!await getF(page, 'f-chest') && await fieldOf(page, 'f-case', 'restsOn') === 'f-chest');
  await page.click('[data-act="delete"]');
  await dialog(page);
  await sleep(300);
  await screenshot(page, 'editor-desktop-ontop-delete');
  check('箱を床に下ろす → then today\'s question about the things', await answerThen(page, '箱を床に下ろす', '中に'));
  const d2 = await topDialog(page);
  check('…for the things in タンス only', d2?.title === '「タンス」を削除しますか？'
    && d2.text === '中に5個の物が登録されています。物を残すと「場所が未設定」になり、あとで別の場所に移せます。'
    && d2.buttons.join('|') === '中の物も削除|物は残す（場所が未設定に）|やめる', d2);
  await answer(page, '物は残す（場所が未設定に）');
  const lowered = (id) => {
    const s = window.__shimai.getState();
    return !s.furniture.some((f) => f.id === 'f-chest') && ['f-case', id].every((x) => s.furniture.find((f) => f.id === x)?.restsOn === null)
      && s.items.filter((i) => i.furnitureId === 'f-chest').length === 5 && s.items.filter((i) => i.furnitureId === 'f-case').length === 2;
  };
  check('タンス goes; both boxes stand on the floor with their things; タンス\'s things stay', await until(page, lowered, tc));
  check('…with a toast', await toastShown(page, '削除しました'));
  await reload(page);
  check('…and so after a reload', await page.evaluate(lowered, tc));
  await finish(app);
  await app.close();

  // 箱も一緒に削除 on a fresh page, with a テストケース on the タンス again.
  const app2 = await launchApp({ seed, extraPresets: TESTCASE });
  const page2 = app2.page;
  await editMode(page2);
  await pick(page2, 'f-chest');
  // this time from the keyboard
  await onTopSec(page2).locator('.ed-preset[data-preset="testcase"]').focus();
  await page2.keyboard.press('Shift+Tab');
  await page2.keyboard.press('Tab');
  await page2.keyboard.press('Enter');
  check('a テストケース on タンス again', await until(page2, () => window.__shimai.getState().furniture.some((f) => f.type === 'testcase' && f.restsOn === 'f-chest')));
  check('…put there from the keyboard, the focus goes on with the new box', await until(page2, () => {
    const s = window.__shimai.getState();
    const f = s.furniture.find((x) => x.id === s.selection.furnitureId);
    return f?.type === 'testcase' && !!document.activeElement?.matches('.ed-title-overlay');
  }), await page2.evaluate(() => document.activeElement?.className ?? null));
  await page2.locator('.ed-furnview .ed-title-overlay').selectOption('f-chest');
  await until(page2, () => window.__shimai.editor.debugInfo().furnitureId === 'f-chest');
  await page2.click('[data-act="delete"]');
  check('the first question again', (await dialog(page2))?.text === '上に「小物ケース」など2個が載っています。');
  check('箱も一緒に削除 → then the things in タンス and its boxes', await answerThen(page2, '箱も一緒に削除', '「タンス」と上の箱に'));
  const d3 = await topDialog(page2);
  check('…counted together', d3?.text === '「タンス」と上の箱に7個の物が登録されています。物を残すと「場所が未設定」になり、あとで別の場所に移せます。'
    && d3.buttons.join('|') === '中の物も削除|物は残す（場所が未設定に）|やめる', d3);
  await answer(page2, '中の物も削除');
  const gone = () => {
    const s = window.__shimai.getState();
    return !s.furniture.some((f) => ['f-chest', 'f-case'].includes(f.id) || f.type === 'testcase')
      && !s.items.some((i) => ['f-chest', 'f-case'].includes(i.furnitureId)) && s.items.length === 22;
  };
  check('タンス, its boxes and all their things are gone', await until(page2, gone));
  await reload(page2);
  check('…and stay gone after a reload', await page2.evaluate(gone));
  await finish(app2);
  await app2.close();

  // A page on the previous version lowered the ceiling and left the 小物ケース poking through it: its name still
  // changes as usual, and entering that ceiling height again puts it down on the floor.
  const app4 = await launchApp({ seed });
  const page4 = app4.page;
  await page4.evaluate(() => window.__shimai.store.updateRoom('sample-room', { height: 125 }));
  await until(page4, () => window.__shimai.getState().room?.height === 125);
  await editMode(page4);
  check('小物ケース opens', await pick(page4, 'f-case'));
  await type(basic(page4, '名前'), '電池ケース');
  check('a box left above a lower ceiling can still be renamed', await waitF(page4, 'f-case', (f) => f.name === '電池ケース')
    && await errorOf(basic(page4, '名前')) === '', await errorOf(basic(page4, '名前')));
  await page4.click('.ed-back');
  await until(page4, () => window.__shimai.editor.debugInfo().furnitureId === 'f-chest');
  await page4.click('.ed-back');
  await until(page4, () => window.__shimai.editor.debugInfo().view === 'room');
  await editPart(page4, 'room');
  await type(roomField(page4, '天井の高さ（cm）'), '125');
  check('…entering that ceiling height again puts it on the floor', await waitF(page4, 'f-case', (f) => f.restsOn === null));
  check('…and says so', await toastShown(page4, '天井が低くなったため、「電池ケース」を床に下ろしました。'));
  await finish(app4);
  await app4.close();

  // Phone: 置き場所 by touch.
  const app3 = await launchApp({ mobile: true, seed, extraPresets: TESTCASE });
  const page3 = app3.page;
  await settleScene(page3);
  check('phone: edit mode by tap', await editMode(page3, { tap: true }));
  await page3.evaluate(() => window.__shimai.ui.setSheet?.('full'));
  await sleep(500);
  check('phone: 小物ケース by tap', await pick(page3, 'f-case', { tap: true }));
  const place3 = basic(page3, '置き場所');
  await place3.scrollIntoViewIfNeeded();
  await place3.tap();
  await place3.selectOption({ label: '床' });
  check('phone: 床 by touch', await waitF(page3, 'f-case', (f) => f.restsOn === null));
  await place3.selectOption({ label: 'タンスの上' });
  check('phone: …and back onto タンス', await waitF(page3, 'f-case', (f) => f.restsOn === 'f-chest'));
  check('phone: the touch hint speaks of the top board', await until(page3, () => {
    const n = document.querySelector('.ed-furnview .ed-hint-touch');
    return !!n?.getClientRects().length && n.textContent === '天板の上でドラッグして動かせます';
  }));
  const targets = () => page3.evaluate(() => {
    const out = [];
    for (const el of document.querySelectorAll('.ed button, .ed input:not([type="color"]), .ed select, .ed label.ed-swatch')) {
      if (el.closest('[hidden]') || !el.getClientRects().length || el.disabled) continue;
      const r = el.getBoundingClientRect();
      if (r.height < 43.5 || r.width < 43.5) out.push(`${el.tagName.toLowerCase()}.${[...el.classList].join('.')} ${Math.round(r.width)}×${Math.round(r.height)}`);
    }
    const r = document.querySelector('.editor-root');
    return { small: out, sideways: Math.max(r.scrollWidth - r.clientWidth, document.documentElement.scrollWidth - innerWidth),
      font: parseFloat(getComputedStyle(document.querySelector('.ed-furnview .ed-basics select')).fontSize) };
  });
  const t1 = await targets();
  check('phone: 44 px targets, 16 px select, no sideways scroll', t1.small.length === 0 && t1.font >= 16 && t1.sideways <= 0, t1);
  await place3.evaluate((s) => s.blur());
  // The two placement toasts would cover the sheet's head in the shot.
  check('phone: the toasts go by themselves', await until(page3, () => !document.querySelector('.toast'), null, 8000));
  await sleep(400);
  await screenshot(page3, 'editor-phone-ontop');
  await page3.locator('.ed-furnview .ed-title-overlay').selectOption('f-chest');
  await until(page3, () => window.__shimai.editor.debugInfo().furnitureId === 'f-chest');
  await onTopSec(page3).scrollIntoViewIfNeeded();
  const t2 = await targets();
  check('phone: この上に置く on タンス, 44 px targets, no sideways scroll', await onTopSec(page3).isVisible() && t2.small.length === 0 && t2.sideways <= 0, t2);
  await finish(app3);
  return app3;
}

// Boxes in a compartment (sampleInCloset with the ふた付きのかご in the 本棚's 5段目): この中に置く and its 段, the
// compartments in 置き場所 and their refusals, the hints, a position or a size the compartment cannot take, the keys,
// the title menu, the phone, the two questions before deleting a piece that holds boxes, and a desk whose rack holds a
// box taking a 上棚.
async function incell() {
  const seed = await sampleInCloset({ withBasket: true });
  const sec = (p, text) => p.locator('.ed-furnview .ed-sec', { has: p.locator('.ed-sec-title', { hasText: text }) });
  const openIn = (p) => async (id) => {
    await p.locator('.ed-furnview .ed-title-overlay').selectOption(id);
    return until(p, (fid) => window.__shimai.editor.debugInfo().furnitureId === fid, id);
  };
  const cellsOf = (sel) => sel.evaluate((s) => ({ value: s.value, options: [...s.options].map((o) => o.textContent) }));
  const placeOf = (sel) => sel.evaluate((s) => ({
    value: s.value, shown: s.selectedOptions[0]?.textContent ?? '', options: [...s.options].map((o) => o.textContent),
    help: document.getElementById(s.getAttribute('aria-describedby') || '')?.textContent ?? '',
  }));
  const errorToast = (p, text) => until(p, (t) => [...document.querySelectorAll('.toast[data-kind="error"] .toast-text')]
    .some((n) => n.textContent === t), text, 3000);
  // Where a piece counts as standing: its support and compartment (model.cellOf), with its pose.
  const whereOf = (p, id) => p.evaluate((fid) => {
    const s = window.__shimai.getState();
    const m = window.__shimai.model;
    const f = s.furniture.find((x) => x.id === fid);
    return f && { x: f.x, z: f.z, rotation: f.rotation, height: f.height, support: m.surfaceOf(f, s.furniture), cell: m.cellOf(f, s.furniture)?.id ?? null };
  }, id);

  const app = await launchApp({ seed });
  const { page } = app;
  await settleScene(page);
  await editMode(page);
  const inside = sec(page, 'この中に置く');
  const onTopSec = sec(page, 'この上に置く');
  const cellSel = inside.getByLabel('段', { exact: true });
  const open = openIn(page);
  const place = basic(page, '置き場所');
  const hintNow = () => page.evaluate(() => ({
    kbd: document.querySelector('.ed-furnview .ed-hint-kbd')?.textContent,
    touch: document.querySelector('.ed-furnview .ed-hint-touch')?.textContent,
  }));

  // 1. この中に置く on the 押し入れ, the タンス and the 本棚.
  check('押し入れ opens', await pick(page, 'f-closet'));
  check('この中に置く is shown, この上に置く is not (the 押し入れ reaches the ceiling)', await inside.isVisible() && await onTopSec.isHidden());
  const c1 = await cellsOf(cellSel);
  check('…its 段 lists the compartments that take boxes, 天袋 first', c1.options.join('|') === '天袋|上段|下段' && c1.value === 'cl1', c1);
  const insideLabels = (await inside.locator('.ed-preset-label').allTextContents()).join('|');
  check('…with the presets that go into things', insideLabels === 'ふた付きの箱|ふた付きのかご|引き出しケース|衣装ケース|押入れ用ケース|書類ケース|収納ボックス|ファイルボックス|押入れチェスト', insideLabels);
  await cellSel.selectOption({ label: '下段' });
  const putIn = inside.locator('.ed-preset[data-preset="drawercase"]');
  check('…each named for the piece and the 段', await poll(async () => (await putIn.getAttribute('aria-label')) === '引き出しケースを「押し入れ」の「下段」に置く'),
    await putIn.getAttribute('aria-label'));
  await putIn.click();
  check('下段 + 引き出しケース adds one into 下段 and opens it', await until(page, () => {
    const s = window.__shimai.getState();
    const f = s.furniture.find((x) => x.id === s.selection.furnitureId);
    return f?.type === 'drawercase' && f.id !== 'f-dcase' && f.restsOn === 'f-closet' && f.restsIn === 'cl3'
      && window.__shimai.editor.debugInfo().furnitureId === f.id;
  }));
  check('…with a toast', await toastShown(page, '「引き出しケース 2」を「押し入れ」の「下段」に追加しました'));
  const p0 = await placeOf(place);
  check('…its 置き場所 shows 押し入れ › 下段', p0.value === 'f-closet|cl3' && p0.shown === '押し入れ › 下段', p0);
  check('…and nothing goes into a box: no この中に置く on it', await inside.isHidden() && await onTopSec.isHidden());
  check('タンス (drawers only) has no この中に置く', await open('f-chest') && await inside.isHidden() && await onTopSec.isVisible());
  check('本棚 has both', await open('f-bookshelf') && await inside.isVisible() && await onTopSec.isVisible());
  const c2 = await cellsOf(cellSel);
  check('…its 段 lists 1段目 to 5段目, 1段目 first', c2.options.join('|') === '1段目|2段目|3段目|4段目|5段目' && c2.value === 'bs1', c2);
  await cellSel.selectOption({ label: '4段目' });
  await page.locator('.ed-furnview .ed-swatch[aria-pressed="false"]').first().click();
  await poll(async () => (await fieldOf(page, 'f-bookshelf', 'color')) !== seed.furniture['f-bookshelf'].color);
  await sleep(200);
  check('…the 段 picked stays while the 本棚 stays open', (await cellsOf(cellSel)).options[0] === '1段目'
    && await cellSel.evaluate((s) => s.selectedOptions[0]?.textContent) === '4段目');
  await open('f-colorbox');
  check('…and starts again at the first one for another piece', await cellSel.evaluate((s) => s.selectedOptions[0]?.textContent) === '1段目');
  await inside.locator('.ed-preset[data-preset="lidbox"]').click();
  check('a box that does not fit the 段 is refused with the reason', await errorToast(page,
    '「ふた付きの箱」は「カラーボックス」の「1段目」（幅39cm・奥行き28.7cm・高さ26.8cm）に入らないため、置けません。'));
  check('…and nothing is added', await page.evaluate(() => !window.__shimai.getState().furniture.some((f) => f.type === 'lidbox')));

  // 2. 置き場所 of the 引き出しケース in the 押し入れ's 下段.
  check('引き出しケース opens', await open('f-dcase'));
  const p1 = await placeOf(place);
  check('置き場所 shows 押し入れ › 下段', p1.value === 'f-closet|cl3' && p1.shown === '押し入れ › 下段', p1);
  check('…offers the tops and compartments of the room, as for any box', p1.options.join('|') === PLACES, p1.options);
  check('…with the tip for a box in a compartment under it', p1.help === '段の中の箱は、ここでほかの段や床に移せます', p1.help);
  const h1 = await hintNow();
  check('the hints speak of the compartment', h1.kbd === KBD_CELL && h1.touch === '段の中でドラッグして動かせます', h1);
  const titles = await page.locator('.ed-furnview .ed-title-overlay option').allTextContents();
  check('the title menu lists 引き出しケース（押し入れの下段） right after 押し入れ', titles[titles.indexOf('押し入れ') + 1] === '引き出しケース（押し入れの下段）'
    && titles[titles.indexOf('本棚') + 1] === 'ふた付きのかご（本棚の5段目）', titles);
  await place.selectOption({ label: '本棚 › 5段目' });
  check('本棚 › 5段目 is refused with the reason', await errorToast(page,
    '「引き出しケース」は「本棚」の「5段目」（幅76.4cm・奥行き29.4cm・高さ33cm）に入らないため、置けません。'));
  check('…it stays in 下段, and the select shows 押し入れ › 下段 again', await poll(async () => (await place.inputValue()) === 'f-closet|cl3')
    && await place.evaluate((s) => s.selectedOptions[0]?.textContent) === '押し入れ › 下段' && (await whereOf(page, 'f-dcase')).cell === 'cl3');
  await place.selectOption({ label: '押し入れ › 上段' });
  check('押し入れ › 上段 moves it there', await waitF(page, 'f-dcase', (f) => f.restsOn === 'f-closet' && f.restsIn === 'cl2'));
  check('…with a toast', await toastShown(page, '「引き出しケース」を「押し入れ」の「上段」に置きました'));
  await place.selectOption({ label: '押し入れ › 下段' });
  check('…and back to 下段, at its front', await waitF(page, 'f-dcase', (f) => f.restsIn === 'cl3' && f.x === -122.5 && f.z === -9.5));
  check('…with a toast', await toastShown(page, '「引き出しケース」を「押し入れ」の「下段」に置きました'));
  // From the keyboard (Windows and Linux step a closed select at each arrow): the arrows only step through 置き場所,
  // Enter or leaving it puts the box there, Escape takes the steps back.
  check('…(the toasts go by themselves)', await until(page, () => !document.querySelector('.toast'), null, 8000));
  await place.focus();
  for (let n = 0; n < 4; n += 1) await page.keyboard.press('ArrowUp');
  await sleep(500);
  const k1 = await placeOf(place);
  const w1 = await whereOf(page, 'f-dcase');
  const quiet = await page.evaluate(() => !document.querySelector('.toast'));
  check('↑ four times on 置き場所 only steps to 本棚 › 5段目: the box stays at the front of 下段, nothing is said',
    k1.shown === '本棚 › 5段目' && w1.cell === 'cl3' && w1.x === -122.5 && w1.z === -9.5 && quiet, { k1, w1, quiet });
  await page.keyboard.press('Enter');
  check('…Enter there is refused with the reason', await errorToast(page,
    '「引き出しケース」は「本棚」の「5段目」（幅76.4cm・奥行き29.4cm・高さ33cm）に入らないため、置けません。'));
  check('…and 押し入れ › 下段 shows again', await poll(async () => (await placeOf(place)).shown === '押し入れ › 下段'), await placeOf(place));
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Escape');
  await sleep(300);
  const k2 = await placeOf(place);
  check('…a step taken back with Escape: 押し入れ › 下段 again, the box still there',
    k2.shown === '押し入れ › 下段' && (await whereOf(page, 'f-dcase')).cell === 'cl3', k2);
  // A change elsewhere meanwhile (引き出しケース 2's colour) leaves a step waiting; the box itself put somewhere meanwhile
  // (as from another page) drops it.
  await page.keyboard.press('ArrowUp');
  await page.evaluate(() => {
    const s = window.__shimai.getState();
    const other = s.furniture.find((f) => f.name === '引き出しケース 2');
    return window.__shimai.actions.updateFurniture(other.id, { color: '#d9c7a6' });
  });
  await sleep(300);
  const k3 = await placeOf(place);
  check('…a change elsewhere meanwhile keeps a step waiting: 押し入れ › 上段 shown, the box still in 下段',
    k3.shown === '押し入れ › 上段' && (await whereOf(page, 'f-dcase')).cell === 'cl3', k3);
  await page.keyboard.press('Tab');
  check('…a step to 押し入れ › 上段 goes through when the focus leaves', await waitF(page, 'f-dcase', (f) => f.restsIn === 'cl2'));
  check('…with a toast', await toastShown(page, '「引き出しケース」を「押し入れ」の「上段」に置きました'));
  check('…(the toasts go by themselves)', await until(page, () => !document.querySelector('.toast'), null, 8000));
  await place.focus();
  await page.keyboard.press('ArrowDown');
  await page.evaluate(() => window.__shimai.actions.placeFurniture('f-dcase', 'f-closet', 'cl3'));
  check('…the box put into 下段 meanwhile, as from another page', await waitF(page, 'f-dcase', (f) => f.restsIn === 'cl3'));
  await page.keyboard.press('Tab');
  await sleep(800);
  const k4 = await placeOf(place);
  const quiet2 = await page.evaluate(() => !document.querySelector('.toast'));
  check('…drops the step: nothing goes through when the focus leaves, 押し入れ › 下段 shown, nothing said',
    k4.shown === '押し入れ › 下段' && quiet2 && (await whereOf(page, 'f-dcase')).cell === 'cl3', { k4, quiet2 });
  await place.selectOption({ label: '押し入れ › 上段' });
  check('…a pick from the list goes through at once', await waitF(page, 'f-dcase', (f) => f.restsIn === 'cl2'));
  await place.selectOption({ label: '押し入れ › 下段' });
  check('…back in 下段, at its front', await waitF(page, 'f-dcase', (f) => f.restsIn === 'cl3' && f.x === -122.5 && f.z === -9.5));
  await sleep(300);
  await screenshot(page, 'editor-desktop-incell-box-light');

  // 3. A position, a size and the keys, all kept in 下段.
  // 奥の壁から of 引き出しケース 2 (139 cm, beside it in 下段) puts the 引き出しケース onto it: it goes to the nearest free
  // spot in 下段 instead, and the note says where.
  const back = basic(page, '奥の壁から（cm）');
  const notesNow = () => page.evaluate(() => [...document.querySelectorAll('.ed-furnview .ed-msg.is-note')]
    .filter((n) => !n.hidden).map((n) => n.textContent));
  await type(back, '139');
  check('a wall distance onto another box in the 段 says where it went instead', await poll(async () => {
    const shown = await back.inputValue();
    return shown !== '139' && (await notesNow()).includes(`「押し入れ」の「下段」に収まるように、奥の壁から${shown}cmにしました`);
  }), { shown: await back.inputValue(), notes: await notesNow() });
  const clash = await page.evaluate(() => {
    const s = window.__shimai.getState();
    const f = s.furniture.find((x) => x.id === 'f-dcase');
    return s.roomFurniture.filter((o) => window.__shimai.model.conflicts(f, o, s.furniture)).map((o) => o.name);
  });
  check('…the nearest free spot in 下段, clear of 引き出しケース 2', (await whereOf(page, 'f-dcase')).cell === 'cl3' && clash.length === 0,
    { at: await whereOf(page, 'f-dcase'), clash });
  await type(back, '112.5');
  check('…its own distance typed again puts it back, without a word', await poll(async () => {
    const w = await whereOf(page, 'f-dcase');
    return w.z === -9.5 && w.cell === 'cl3' && !(await notesNow()).some((t) => t.includes('収まるように'));
  }), { at: await whereOf(page, 'f-dcase'), notes: await notesNow() });
  await type(basic(page, '左の壁から（cm）'), '100');
  check('a wall distance past the 段 says it was kept in it', await until(page, () => [...document.querySelectorAll('.ed-furnview .ed-msg.is-note')]
    .some((n) => !n.hidden && n.textContent === '「押し入れ」の「下段」に収まるように、左の壁から40cmにしました')));
  check('…and it stays at the front of 下段', await poll(async () => {
    const w = await whereOf(page, 'f-dcase');
    return w.cell === 'cl3' && w.x === -122.5;
  }), await whereOf(page, 'f-dcase'));
  // The note is about the 引き出しケース: another piece opened right after does not show it.
  check('押し入れ opened right after shows no note about the 引き出しケース', await open('f-closet') && await page.evaluate(() =>
    ![...document.querySelectorAll('.ed-furnview .ed-msg.is-note')].some((n) => !n.hidden && n.textContent.includes('収まるように'))));
  check('…and the 引き出しケース opens again', await open('f-dcase'));
  const H = basic(page, '高さ（cm）');
  await type(H, '86');
  check('a height the 段 cannot take is refused inline', await errorOf(H)
    === '「引き出しケース」は「押し入れ」の「下段」（幅162cm・奥行き74cm・高さ85.1cm）に入らないため、置けません。', await errorOf(H));
  check('…and not written', await fieldOf(page, 'f-dcase', 'height') === 30);
  await H.press('Escape');
  await noFocus(page);
  // (The arrows come before R: turned to 180° the box is 26 cm deep instead of 35, and its front stops at x −118.)
  await page.keyboard.press('Shift+ArrowLeft');
  check('Shift+← moves it 10 cm toward the back, still in 下段', await poll(async () => {
    const w = await whereOf(page, 'f-dcase');
    return w.x === -132.5 && w.cell === 'cl3';
  }), await whereOf(page, 'f-dcase'));
  await page.keyboard.press('Shift+ArrowRight');
  await poll(async () => (await fieldOf(page, 'f-dcase', 'x')) === -122.5);
  await page.keyboard.press('Shift+ArrowRight');
  await sleep(400);
  const w2 = await whereOf(page, 'f-dcase');
  check('Shift+→ twice stops at the front of 下段', w2.x === -122.5 && w2.cell === 'cl3', w2);
  await page.keyboard.press('r');
  check('R turns it to 180°, still in 下段', await poll(async () => {
    const w = await whereOf(page, 'f-dcase');
    return w.rotation === 180 && w.cell === 'cl3';
  }), await whereOf(page, 'f-dcase'));

  // 4. The 押し入れ's この中に置く: an 押入れ用ケース goes into 下段; then light and dark.
  check('押し入れ opens again', await open('f-closet'));
  await cellSel.selectOption({ label: '下段' });
  await inside.locator('.ed-preset[data-preset="longcase"]').click();
  check('下段 + 押入れ用ケース adds one (a 衣装ケース) into 下段 and opens it', await until(page, () => {
    const s = window.__shimai.getState();
    const f = s.furniture.find((x) => x.id === s.selection.furnitureId);
    return f?.type === 'longcase' && f.restsOn === 'f-closet' && f.restsIn === 'cl3'
      && window.__shimai.editor.debugInfo().furnitureId === f.id;
  }));
  check('…with a toast', await toastShown(page, '「衣装ケース」を「押し入れ」の「下段」に追加しました'));
  check('押し入れ opens again', await open('f-closet'));
  await cellSel.selectOption({ label: '下段' });
  await inside.scrollIntoViewIfNeeded();
  await sleep(300);
  await screenshot(page, 'editor-desktop-incell-closet-light');
  await page.emulateMedia({ colorScheme: 'dark' });
  await sleep(400);
  await screenshot(page, 'editor-desktop-incell-closet-dark');
  await open('f-dcase');
  await sleep(300);
  await screenshot(page, 'editor-desktop-incell-box-dark');
  await finish(app);
  await app.close();

  // 5. Deleting the 押し入れ with its 引き出しケース in it.
  const app2 = await launchApp({ seed });
  const page2 = app2.page;
  await editMode(page2);
  await pick(page2, 'f-closet');
  await page2.click('[data-act="delete"]');
  const d1 = await dialog(page2);
  check('deleting 押し入れ first asks about the box in it', d1?.title === '「押し入れ」を削除しますか？'
    && d1.text === '中に「引き出しケース」が入っています。' && d1.buttons.join('|') === '箱を床に出す|箱も一緒に削除|やめる', d1);
  check('箱も一緒に削除 → then the things in the 押し入れ and its box', await answerThen(page2, '箱も一緒に削除', '「押し入れ」と中の箱に'));
  const d2 = await topDialog(page2);
  check('…counted together', d2?.text === '「押し入れ」と中の箱に7個の物が登録されています。物を残すと「場所が未設定」になり、あとで別の場所に移せます。'
    && d2.buttons.join('|') === '中の物も削除|物は残す（場所が未設定に）|やめる', d2);
  await answer(page2, '物は残す（場所が未設定に）');
  check('押し入れ and the 引き出しケース go; their seven things are 場所が未設定', await until(page2, () => {
    const s = window.__shimai.getState();
    const byId = new Map(s.furniture.map((f) => [f.id, f]));
    const kept = s.items.filter((i) => ['f-closet', 'f-dcase'].includes(i.furnitureId));
    return !s.furniture.some((f) => ['f-closet', 'f-dcase'].includes(f.id)) && kept.length === 7
      && kept.every((i) => window.__shimai.model.isOrphan(i, byId));
  }));
  await finish(app2);
  await app2.close();

  // 6. Two boxes in 下段, then the 本棚 with a box on its top and one in its 5段目; a desk whose rack holds a box.
  const app3 = await launchApp({ seed, extraPresets: TESTCASE });
  const page3 = app3.page;
  const inside3 = sec(page3, 'この中に置く');
  const open3 = openIn(page3);
  await editMode(page3);
  await pick(page3, 'f-closet');
  await inside3.getByLabel('段', { exact: true }).selectOption({ label: '下段' });
  // this time from the keyboard
  await inside3.locator('.ed-preset[data-preset="drawercase"]').focus();
  await page3.keyboard.press('Shift+Tab');
  await page3.keyboard.press('Tab');
  await page3.keyboard.press('Enter');
  check('a second 引き出しケース in 下段', await until(page3, () => window.__shimai.getState().furniture
    .filter((f) => f.type === 'drawercase' && f.restsOn === 'f-closet' && f.restsIn === 'cl3').length === 2));
  check('…put there from the keyboard, the focus goes on with the new box', await until(page3, () => {
    const s = window.__shimai.getState();
    const f = s.furniture.find((x) => x.id === s.selection.furnitureId);
    return f?.type === 'drawercase' && f.id !== 'f-dcase' && !!document.activeElement?.matches('.ed-title-overlay');
  }), await page3.evaluate(() => document.activeElement?.className ?? null));
  await open3('f-closet');
  check('…back on the 押し入れ, its 段 is still 下段', await inside3.getByLabel('段', { exact: true })
    .evaluate((s) => s.selectedOptions[0]?.textContent) === '下段');
  await page3.click('[data-act="delete"]');
  const d3 = await dialog(page3);
  check('two boxes in 下段: the question counts them', d3?.text === '中に「引き出しケース」など2個が入っています。'
    && d3.buttons.join('|') === '箱を床に出す|箱も一緒に削除|やめる', d3);
  await answer(page3, 'やめる');
  await open3('f-bookshelf');
  await sec(page3, 'この上に置く').locator('.ed-preset[data-preset="lidbox"]').click();
  check('a ふた付きの箱 on the 本棚', await until(page3, () => window.__shimai.getState().furniture
    .some((f) => f.type === 'lidbox' && f.restsOn === 'f-bookshelf' && !f.restsIn)));
  await open3('f-bookshelf');
  await page3.click('[data-act="delete"]');
  const d4 = await dialog(page3);
  check('a box on the 本棚 and one in it: the question names both places', d4?.text === '上と中に「ふた付きのかご」など2個の箱があります。'
    && d4.buttons.join('|') === '箱を床に出す|箱も一緒に削除|やめる', d4);
  check('箱も一緒に削除 → then the things in the 本棚 and its boxes', await answerThen(page3, '箱も一緒に削除', '「本棚」と上や中の箱に'));
  const d5 = await topDialog(page3);
  check('…counted together', d5?.text === '「本棚」と上や中の箱に7個の物が登録されています。物を残すと「場所が未設定」になり、あとで別の場所に移せます。', d5);
  await answer(page3, '中の物も削除');
  check('the 本棚, its two boxes and their things are gone', await until(page3, () => {
    const s = window.__shimai.getState();
    return !s.furniture.some((f) => f.id === 'f-bookshelf' || f.id === 'f-basket' || f.type === 'lidbox')
      && !s.items.some((i) => ['f-bookshelf', 'f-basket'].includes(i.furnitureId));
  }));
  // A テストケース in the rack of a ラック付きデスク: the desk's top stays free, so 上棚 あり goes through.
  const desk = await page3.evaluate(() => window.__shimai.actions.addFurniture('rackdesk'));
  check('a ラック付きデスク opens', await until(page3, (id) => window.__shimai.editor.debugInfo().furnitureId === id, desk));
  const rackCell = await inside3.getByLabel('段', { exact: true }).evaluate((s) => ({ id: s.value, label: s.selectedOptions[0]?.textContent }));
  check('…its この中に置く starts at 右ラック・1段目', rackCell.label === '右ラック・1段目', rackCell);
  await inside3.locator('.ed-preset[data-preset="testcase"]').click();
  check('…a テストケース goes into it', await until(page3, ([id, c]) => window.__shimai.getState().furniture
    .some((f) => f.type === 'testcase' && f.restsOn === id && f.restsIn === c), [desk, rackCell.id]));
  await open3(desk);
  await page3.locator(`.ed-furnview .ed-parts .ed-prow[data-part="hutch"] .ed-seg-btn[data-value="on"]`).click();
  check('…then 上棚 あり is taken', await until(page3, (id) => {
    const f = window.__shimai.getState().furniture.find((x) => x.id === id);
    return !!window.__shimai.model.deskSummary(f)?.hutch;
  }, desk), await page3.evaluate(() => [...document.querySelectorAll('.toast .toast-text')].map((n) => n.textContent)));
  check('…and the テストケース stays in 右ラック・1段目', await until(page3, ([id, c]) => {
    const s = window.__shimai.getState();
    const t = s.furniture.find((f) => f.type === 'testcase');
    return !!t && window.__shimai.model.surfaceOf(t, s.furniture) === id && window.__shimai.model.cellOf(t, s.furniture)?.id === c;
  }, [desk, rackCell.id]));
  await finish(app3);
  await app3.close();

  // 7. Phone 360×740: 置き場所 and この中に置く inside the sheet, light and dark.
  const app4 = await launchApp({ mobile: true, seed, viewport: { width: 360, height: 740 } });
  const page4 = app4.page;
  await settleScene(page4);
  check('small phone: edit mode by tap', await editMode(page4, { tap: true }));
  await page4.evaluate(() => window.__shimai.ui.setSheet?.('full'));
  await sleep(500);
  check('small phone: 引き出しケース by tap', await pick(page4, 'f-dcase', { tap: true }));
  const place4 = basic(page4, '置き場所');
  await place4.scrollIntoViewIfNeeded();
  await sleep(300);
  const fit = () => page4.evaluate(() => {
    const out = [];
    for (const el of document.querySelectorAll('.ed button, .ed input:not([type="color"]), .ed select, .ed label.ed-swatch')) {
      if (el.closest('[hidden]') || !el.getClientRects().length || el.disabled) continue;
      const r = el.getBoundingClientRect();
      if (r.height < 43.5 || r.width < 43.5) out.push(`${el.tagName.toLowerCase()}.${[...el.classList].join('.')} ${Math.round(r.width)}×${Math.round(r.height)}`);
    }
    const root = document.querySelector('.editor-root');
    const panel = document.getElementById('panel').getBoundingClientRect();
    const inPanel = (n) => {
      if (!n || !n.getClientRects().length) return null;
      const r = n.getBoundingClientRect();
      return r.left >= panel.left - 0.5 && r.right <= panel.right + 0.5;
    };
    const inside = [...document.querySelectorAll('.ed-furnview .ed-sec')]
      .find((n) => n.querySelector('.ed-sec-title')?.textContent === 'この中に置く')?.querySelector('select');
    return {
      small: out, sideways: Math.max(root.scrollWidth - root.clientWidth, document.documentElement.scrollWidth - innerWidth),
      place: inPanel(document.querySelector('.ed-furnview .ed-place select')), inside: inPanel(inside),
      fonts: [...document.querySelectorAll('.ed-furnview select')].filter((s) => s.getClientRects().length).map((s) => parseFloat(getComputedStyle(s).fontSize)),
    };
  });
  const f1 = await fit();
  check('small phone: the 置き場所 select fits inside the panel, no sideways scroll, 44 px targets, 16 px selects',
    f1.place === true && f1.sideways <= 0 && f1.small.length === 0 && f1.fonts.every((s) => s >= 16), f1);
  await place4.evaluate((s) => s.blur());
  await screenshot(page4, 'editor-small-incell-box-light');
  check('small phone: 押し入れ by the title menu', await openIn(page4)('f-closet'));
  const inside4 = sec(page4, 'この中に置く');
  await inside4.scrollIntoViewIfNeeded();
  await sleep(300);
  const f2 = await fit();
  check('small phone: この中に置く and its 段 fit inside the panel, no sideways scroll, 44 px targets',
    f2.inside === true && f2.sideways <= 0 && f2.small.length === 0 && f2.fonts.every((s) => s >= 16), f2);
  await screenshot(page4, 'editor-small-incell-closet-light');
  await page4.emulateMedia({ colorScheme: 'dark' });
  await sleep(400);
  await screenshot(page4, 'editor-small-incell-closet-dark');
  await finish(app4);
  return app4;
}

// The sections the 46-piece catalog adds or changes (床からの高さ of a 壁に付ける棚, a bed's 宮棚 in 部品, a wagon's sizes,
// the 9 boxes of この上に置く / この中に置く) on a 1440×900 desktop and on 390 and 360 px phones, light and dark: no
// sideways scroll, and on the phones touch targets of 44 px and box names that are not cut (two lines at most, three
// columns). Screenshots: test/out/editor46/<section>-<device>-<scheme>.png.
async function more46() {
  const dir = path.join(OUT_DIR, 'editor46');
  await mkdir(dir, { recursive: true });
  const devices = [
    ['desktop', {}],
    ['phone390', { mobile: true }],
    ['phone360', { mobile: true, viewport: { width: 360, height: 780 } }],
  ];
  for (const [device, opts] of devices) {
    for (const scheme of ['light', 'dark']) {
      const app = await launchApp({ ...opts, colorScheme: scheme });
      const { page } = app;
      const mobile = !!opts.mobile;
      const tag = `${device} ${scheme}`;
      try {
        await settleScene(page);
        check(`${tag}: edit mode`, await editMode(page, { tap: mobile }));
        if (mobile) await page.evaluate(() => window.__shimai.ui.setSheet?.('full'));
        const ids = await page.evaluate(async () => {
          const { actions: a, model: m, getState } = window.__shimai;
          const wall = await a.addFurniture('wallshelf');
          const bed = await a.addFurniture('chestbed');
          await a.updateFurniture(bed, m.applyBedPart(getState().furniture.find((x) => x.id === bed), { part: 'miya', on: true }).patch);
          const desk = await a.addFurniture('wagondesk');
          return { wall, bed, desk };
        });
        const open = async (id) => {
          await page.locator('.ed-furnview .ed-title-overlay').selectOption(id);
          return until(page, (fid) => window.__shimai.editor.debugInfo().furnitureId === fid
            && !document.querySelector('.ed-furnview').closest('[hidden]'), id);
        };
        const boxSec = (title) => page.locator('.ed-furnview .ed-sec', { has: page.locator('.ed-sec-title', { hasText: title }) });
        // Sideways scroll, small targets and cut box names in the section (`sel`, or the section titled `title`).
        const layoutOf = (where) => page.evaluate(({ sel, title }) => {
          const root = sel ? document.querySelector(sel) : [...document.querySelectorAll('.ed-furnview .ed-sec')]
            .find((n) => n.querySelector('.ed-sec-title')?.textContent === title);
          const doc = document.scrollingElement;
          const panel = document.querySelector('.editor-root');
          const small = [];
          for (const el of root.querySelectorAll('button, input:not([type="color"]), select, label.ed-swatch')) {
            if (el.closest('[hidden]') || !el.getClientRects().length || el.disabled) continue;
            const r = el.getBoundingClientRect();
            if (r.height < 43.5 || r.width < 43.5) small.push(`${el.getAttribute('aria-label') || el.textContent.trim()} ${Math.round(r.width)}×${Math.round(r.height)}`);
          }
          const labels = [...root.querySelectorAll('.ed-preset-label')].filter((n) => n.getClientRects().length);
          const cut = labels.filter((n) => {
            const line = parseFloat(getComputedStyle(n).lineHeight) || 16;
            return n.scrollHeight > n.clientHeight + 1 || n.getBoundingClientRect().height > line * 2 + 1;
          }).map((n) => n.textContent);
          const cols = new Set([...root.querySelectorAll('.ed-preset')].map((n) => Math.round(n.getBoundingClientRect().left))).size;
          return {
            // The page and the panel (what would scroll; a focus ring or the sticky front view may reach past a section).
            sideways: Math.max(doc.scrollWidth - doc.clientWidth, panel ? panel.scrollWidth - panel.clientWidth : 0),
            outside: [...root.querySelectorAll('button, input, select')].filter((n) => n.getClientRects().length
              && n.getBoundingClientRect().right > innerWidth + 0.5).length,
            small, labels: labels.length, twoLines: labels.filter((n) => n.getBoundingClientRect().height > parseFloat(getComputedStyle(n).lineHeight) * 1.5).length,
            cut, cols,
          };
        }, where);
        const shoot = async (locator, name) => {
          await until(page, () => !document.querySelector('.toast'), null, 8000);
          await locator.scrollIntoViewIfNeeded();
          await sleep(250);
          await locator.screenshot({ path: path.join(dir, `${name}-${device}-${scheme}.png`) });
        };
        const sections = [
          [ids.wall, '.ed-furnview .ed-basics', null, 'wall-position'],
          [ids.bed, '.ed-furnview .ed-bedparts', null, 'bed-parts'],
          [ids.desk, '.ed-furnview .ed-parts', null, 'desk-parts'],
          ['f-chest', null, 'この上に置く', 'ontop-grid'],
          ['f-closet', null, 'この中に置く', 'incell-grid'],
        ];
        for (const [id, sel, title, name] of sections) {
          check(`${tag}: ${name} opens`, await open(id));
          const loc = sel ? page.locator(sel) : boxSec(title);
          check(`${tag}: ${name} shown`, await loc.isVisible());
          const l = await layoutOf({ sel, title });
          check(`${tag}: ${name}: no sideways scroll, every control on screen`, l.sideways <= 0 && l.outside === 0, l);
          if (mobile) check(`${tag}: ${name}: touch targets ≥ 44 px`, l.small.length === 0, l.small);
          if (title) {
            check(`${tag}: ${name}: 9 boxes in 3 columns, no name cut`, l.labels === 9 && l.cols === 3 && l.cut.length === 0, l);
          }
          // The desk's 部品 is taller than a phone's screen: its ワゴン line there.
          await shoot(mobile && name === 'desk-parts' ? loc.locator('.ed-prow[data-part="wagon"]') : loc, name);
        }
        await finish(app);
      } catch (error) {
        check(`${tag}: ran to the end`, false, String(error.stack || error));
      } finally {
        await app.close();
      }
    }
  }
  return null;
}

// ------------------------------------------------------------------------------------------- room shapes

const writes = (page) => page.evaluate(() => window.__mockClaude.stats.writes);
// The outline of the room on screen as stored ({ id, x, z } corners), null for a room without one.
const outlineOf = (page) => page.evaluate(() => {
  const o = window.__shimai.getState().room?.outline;
  return Array.isArray(o) ? o.map((c) => ({ id: c.id, x: c.x, z: c.z })) : null;
});
const pts = (list) => list.map(([x, z]) => ({ x, z }));
// The same corners in the same order from any first one (ids aside), each within eps cm.
function sameCorners(a, b, eps = 0.001) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
  const n = a.length;
  for (let s = 0; s < n; s += 1) {
    if (b.every((p, i) => Math.abs(a[(s + i) % n].x - p.x) <= eps && Math.abs(a[(s + i) % n].z - p.z) <= eps)) return true;
  }
  return false;
}
const waitOutline = (page, expected, eps = 0.001) => poll(async () => sameCorners(await outlineOf(page), expected, eps), 10000);
// Where a room point is on the screen in the open figure (client px).
const planPoint = (page, x, z) => page.evaluate(([px, pz]) => window.__shimai.editor.debugPlanPoint(px, pz), [x, z]);
const toastSeen = (page, text) => until(page, (t) =>
  [...document.querySelectorAll('.toast .toast-text')].some((n) => n.textContent.includes(t)), text, 8000);
const errorToastSeen = (page, text) => until(page, (t) => [...document.querySelectorAll('.toast[data-kind="error"] .toast-text')]
  .some((n) => n.textContent === t), text, 8000);
const anyErrorToast = (page) => page.evaluate(() => !!document.querySelector('.toast[data-kind="error"]'));
const noToasts = (page) => until(page, () => !document.querySelector('.toast'), null, 8000);
const shapeField = (page, name) => page.locator('.ed-shapeview').getByLabel(name, { exact: true });
const LENGTH = '長さ（cm）';
const ANGLE = '角度（内側）（°）';
// The k-th wall or corner of the figure, numbered from the first corner.
const wallAt = (page, k) => page.locator('.ed-shapeview .ed-plan button[data-wall]').nth(k - 1);
const cornerAt = (page, k) => page.locator('.ed-shapeview .ed-plan button[data-corner]').nth(k - 1);
// The shape view as it reads.
const shapeNow = (page) => page.evaluate(() => {
  const v = document.querySelector('.ed-shapeview');
  const shown = (n) => !!n && !n.closest('[hidden]') && n.getClientRects().length > 0;
  const text = (sel) => v?.querySelector(sel)?.textContent ?? null;
  const plan = v?.querySelector('.ed-plan');
  const panel = [...(v?.querySelectorAll('.ed-shape-wall, .ed-shape-corner') ?? [])].find(shown) ?? null;
  const msg = panel?.querySelector('.ed-shape-msg');
  const drawMsg = v?.querySelector('.ed-shape-drawmsg');
  const back = document.querySelector('.ed-back');
  return {
    view: window.__shimai.editor.debugInfo().view,
    title: text('.ed-title'), sub: text('.ed-sub'), lead: text('.ed-shape-lead'),
    figure: plan?.getAttribute('aria-label') ?? null, role: plan?.getAttribute('role') ?? null,
    front: shown(v?.querySelector('.ed-plan-front')) ? text('.ed-plan-front') : null,
    corners: [...(plan?.querySelectorAll('button[data-corner]') ?? [])].filter(shown).map((b) => b.getAttribute('aria-label')),
    walls: [...(plan?.querySelectorAll('button[data-wall]') ?? [])].filter(shown).map((b) => b.getAttribute('aria-label')),
    selected: [...(plan?.querySelectorAll('[aria-pressed="true"]') ?? [])].map((b) => b.getAttribute('aria-label')),
    panel: panel ? (panel.matches('.ed-shape-wall') ? 'wall' : 'corner') : null,
    panelTitle: panel?.querySelector('.ed-sec-title')?.textContent ?? null,
    panelMsg: shown(msg) ? msg.textContent : '',
    drawing: shown(v?.querySelector('.ed-shape-drawing')),
    drawCount: shown(v?.querySelector('.ed-shape-count')) ? text('.ed-shape-count') : null,
    drawMsg: shown(drawMsg) ? drawMsg.textContent : '',
    templates: shown(v?.querySelector('.ed-shape-tpls')),
    back: shown(back) ? back.textContent.trim() : null,
    backLabel: shown(back) ? back.getAttribute('aria-label') : null,
  };
});
const subIs = (page, text) => until(page, (t) => document.querySelector('.ed-shapeview .ed-sub')?.textContent === t, text, 10000);
// What the figure's wall lengths cover: another length, a corner's dot (12 px and its ring), or the edge of the figure
// (where they would be cut off). Empty when they all read clearly.
const lengthsCover = (page) => page.evaluate(() => {
  const plan = document.querySelector('.ed-shapeview .ed-plan');
  const stage = plan.querySelector('.ed-plan-stage').getBoundingClientRect();
  const pills = [...plan.querySelectorAll('.ed-plan-len')].map((n) => ({ text: n.textContent, r: n.getBoundingClientRect() }));
  const dots = [...plan.querySelectorAll('button[data-corner]')].map((b) => {
    const r = b.getBoundingClientRect();
    return { name: b.getAttribute('aria-label'), x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  const out = [];
  pills.forEach((a, i) => {
    for (const b of pills.slice(i + 1)) {
      if (a.r.left < b.r.right - 0.5 && b.r.left < a.r.right - 0.5 && a.r.top < b.r.bottom - 0.5 && b.r.top < a.r.bottom - 0.5) {
        out.push(`${a.text} × ${b.text}`);
      }
    }
    for (const d of dots) {
      const nx = Math.max(a.r.left, Math.min(d.x, a.r.right)), ny = Math.max(a.r.top, Math.min(d.y, a.r.bottom));
      if (Math.hypot(nx - d.x, ny - d.y) < 8.5) out.push(`${a.text} on ${d.name}`);
    }
    if (a.r.left < stage.left || a.r.right > stage.right || a.r.top < stage.top || a.r.bottom > stage.bottom) out.push(`${a.text} cut off`);
  });
  return out;
});
// 家具 / 部屋 (design 2026-11-19): the room view's switch; 形を直す and the room's settings are in 部屋.
async function editPart(page, which, { tap = false } = {}) {
  const b = page.locator(`.ed-roomview [data-act="edit-part"] [data-value="${which}"]`);
  if (await b.getAttribute('aria-pressed') !== 'true') {
    if (tap) await b.tap();
    else await b.click();
  }
  return until(page, (w) => window.__shimai.editor.debugInfo().part === w
    && document.querySelector('.ed-roomview').dataset.part === w, which);
}

async function openShape(page, { tap = false } = {}) {
  await editPart(page, 'room', { tap });
  const b = page.locator('.ed-roomview [data-act="edit-shape"]');
  if (tap) await b.tap();
  else await b.click();
  return until(page, () => window.__shimai.editor.debugInfo().view === 'shape'
    && !document.querySelector('.ed-shapeview')?.closest('[hidden]'));
}
const viewIs = (page, view) => until(page, (v) => window.__shimai.editor.debugInfo().view === v, view);
const deviceBack = (page) => page.goBack({ timeout: 3000 }).catch(() => null);
// The L of sampleShaped('l') (templateOutline('l') of the sample's 360 × 270).
const L_SHAPE = [[-180, -135], [180, -135], [180, 25], [40, 25], [40, 135], [-180, 135]];
const withCorner = (list, at, p) => pts(list.map((q, i) => (i === at ? p : q)));
// Everyday notches whose walls' lengths lie close together: an L cut at the front left or at the back right, a closet
// of 90 × 60 cm cut at the front left or at the back right.
const NOTCHES = {
  'an L cut at the front left': [[-180, -135], [180, -135], [180, 135], [-40, 135], [-40, 25], [-180, 25]],
  'an L cut at the back right': [[-180, -135], [40, -135], [40, -25], [180, -25], [180, 135], [-180, 135]],
  'a 90 × 60 closet at the front left': [[-180, -135], [180, -135], [180, 135], [-90, 135], [-90, 75], [-180, 75]],
  'a 90 × 60 closet at the back right': [[-180, -135], [90, -135], [90, -75], [180, -75], [180, 135], [-180, 135]],
};
// Short walls close together, for a room with no furniture in the way: a + of 120 cm arms, a bay window 80 cm wide.
const SHORT_WALLS = {
  'a + of 120 cm arms': [[-60, -180], [60, -180], [60, -60], [180, -60], [180, 60], [60, 60], [60, 180], [-60, 180], [-60, 60],
    [-180, 60], [-180, -60], [-60, -60]],
  'a bay window 80 cm wide': [[-180, -135], [180, -135], [180, 135], [60, 135], [40, 165], [-40, 165], [-60, 135], [-180, 135]],
};

// 形を直す (spec §1, §7): the room's 部屋の形 section; the shape view with its figure, the wall and corner panels and the
// refusals where they are made (on the field, on the panel); the room form of a shaped room; templates; drawing; a
// corner dragged and moved by keys; Esc and device back; a shape saved on another page.
async function shape() {
  const R400 = pts([[-180, -135], [220, -135], [220, 135], [-180, 135]]);
  const A100 = pts([[-180, -135], [220, -135], [266.885008, 130.898093], [-180, 130.898093]]);
  const app = await launchApp();
  const { page } = app;
  await settleScene(page);
  check('edit mode', await editMode(page));

  // 1. The room view.
  const r1 = await page.evaluate(() => {
    const sec = document.querySelector('.ed-roomview .ed-shape-sec');
    return {
      titles: [...document.querySelectorAll('.ed-roomview > .ed-sec > .ed-sec-title')].map((n) => n.firstChild?.textContent ?? ''),
      line: sec?.querySelector('.ed-shape-line')?.textContent ?? null,
      mini: !!sec?.querySelector('svg[aria-hidden="true"]'),
      button: sec?.querySelector('[data-act="edit-shape"]')?.textContent.trim() ?? null,
    };
  });
  const at = r1.titles.indexOf('部屋の形');
  check('部屋の形 sits between この部屋の家具 and 部屋の設定', at > 0 && r1.titles[at - 1] === 'この部屋の家具' && r1.titles[at + 1] === '部屋の設定', r1.titles);
  check('…its picture, 長方形 · 横幅360cm・奥行き270cm and 形を直す', r1.mini && r1.line === '長方形 · 横幅360cm・奥行き270cm' && r1.button === '形を直す', r1);
  check('部屋 shows the room\'s settings', await editPart(page, 'room'));
  check('a room without a shape keeps its 横幅 and 奥行き fields', await roomField(page, '横幅（cm）').isVisible()
    && await roomField(page, '奥行き（cm）').isVisible() && await page.locator('.ed-roomview .ed-roomsize').isHidden());

  // 2. The shape view.
  check('形を直す opens the shape view', await openShape(page));
  const s1 = await shapeNow(page);
  check('…部屋の形, 角 4 · 全体 横幅360cm・奥行き270cm and how it works', s1.title === '部屋の形'
    && s1.sub === '角 4 · 全体 横幅360cm・奥行き270cm' && s1.lead === '角をドラッグして動かせます。壁を押すと押し出し、角を押すと斜めに切れます。長さや角度は数字でも直せます。', s1);
  check('…the figure seen from above, 手前 below it', s1.role === 'group' && s1.figure === '上から見た部屋の形' && s1.front === '手前', s1);
  check('…corners and walls are buttons numbered from the first corner',
    s1.corners.join('|') === '角1、角度90°|角2、角度90°|角3、角度90°|角4、角度90°'
    && s1.walls.join('|') === '壁1、長さ360cm|壁2、長さ270cm|壁3、長さ360cm|壁4、長さ270cm', s1);
  check('…← サンプルの部屋', s1.back === 'サンプルの部屋' && s1.backLabel === 'サンプルの部屋に戻る', s1);
  const helps = await page.locator('.ed-shapeview').textContent();
  check('…ひな形から作る (4 shapes with pictures) and 自由に描く with their help', s1.templates
    && helps.includes('今の全体の大きさで、その形にします。') && helps.includes('上から見た図で、部屋の角を順に押して形を描きます。')
    && await page.locator('.ed-shapeview [data-act="draw"]').textContent().then((t) => t.trim() === '描き直す')
    && await page.evaluate(() => [...document.querySelectorAll('.ed-shapeview [data-template]')]
      .map((b) => `${b.dataset.template}:${b.textContent.trim()}:${!!b.querySelector('svg')}`).join('|'))
      === 'rect:長方形:true|l:L字:true|trapezoid:台形:true|cut:角が斜め:true');

  await wallAt(page, 1).click();
  const s2 = await shapeNow(page);
  const lenF = shapeField(page, LENGTH);
  check('壁1 opens its panel: 壁1, 長さ 360, the help and 角を足す', s2.panel === 'wall' && s2.panelTitle === '壁1'
    && await lenF.inputValue() === '360'
    && (await page.locator('.ed-shape-wall').textContent()).includes('長さを変えると、この壁の終わりの角が動きます。ほかの壁は向きを変えずに伸び縮みします。')
    && await page.locator('.ed-shapeview [data-act="add-corner"]').isVisible(), s2);
  check('…the wall is shown picked', s2.selected.join('|') === '壁1、長さ360cm', s2.selected);
  await type(lenF, '400');
  check('長さ 400 → the room is R back 400', await waitOutline(page, R400)
    && (await outlineOf(page)).map((c) => c.id).join('|') === 'back|right|front|left', await outlineOf(page));
  check('…the sub reads 横幅400cm', await subIs(page, '角 4 · 全体 横幅400cm・奥行き270cm'), await shapeNow(page));
  const inBox = await page.evaluate(() => {
    const plan = document.querySelector('.ed-shapeview .ed-plan');
    const box = plan.getBoundingClientRect();
    return [...plan.querySelectorAll('button[data-corner]')].map((b) => {
      const r = b.getBoundingClientRect();
      const x = r.left + r.width / 2, y = r.top + r.height / 2;
      return x >= box.left && x <= box.right && y >= box.top && y <= box.bottom;
    });
  });
  check('…the figure shows all four corners inside its box', inBox.length === 4 && inBox.every(Boolean), inBox);
  check('…and 壁1、長さ400cm', (await shapeNow(page)).walls[0] === '壁1、長さ400cm');

  // 3. Back in the room view, and its form for a room with a shape.
  await page.click('.ed-back');
  check('← goes back to the room view, the focus on 形を直す', await viewIs(page, 'room')
    && await until(page, () => !!document.activeElement?.matches('[data-act="edit-shape"]')));
  const r2 = await page.evaluate(() => {
    const size = document.querySelector('.ed-roomview .ed-roomsize');
    const ceiling = [...document.querySelectorAll('.ed-roomview .ed-field')].find((n) => n.textContent.includes('天井の高さ'));
    return {
      line: document.querySelector('.ed-roomview .ed-shape-line')?.textContent,
      size: size && !size.closest('[hidden]') ? size.textContent : null,
      before: !!size && !!ceiling && !!(size.compareDocumentPosition(ceiling) & Node.DOCUMENT_POSITION_FOLLOWING),
    };
  });
  check('…長方形 · 横幅400cm・奥行き270cm', r2.line === '長方形 · 横幅400cm・奥行き270cm', r2);
  check('部屋の設定 shows 全体 横幅400cm・奥行き270cm, then 天井の高さ', r2.size === '全体 横幅400cm・奥行き270cm' && r2.before, r2);
  check('…and no 横幅 or 奥行き field', await roomField(page, '横幅（cm）').isHidden() && await roomField(page, '奥行き（cm）').isHidden());
  await page.evaluate(() => {
    const A = window.__shimai.actions;
    window.__roomPatches = [];
    window.__updateRoom = A.updateRoom;
    A.updateRoom = (id, patch) => {
      window.__roomPatches.push(Object.keys(patch ?? {}).sort().join(','));
      return window.__updateRoom.call(A, id, patch);
    };
  });
  const ceilF = roomField(page, '天井の高さ（cm）');
  await type(ceilF, '250');
  check('天井の高さ 250 of a room with a shape is written', await until(page, () => window.__shimai.getState().room.height === 250, null, 10000));
  await sleep(300);
  const patches = await page.evaluate(() => {
    window.__shimai.actions.updateRoom = window.__updateRoom;
    return window.__roomPatches;
  });
  check('…only the height goes to updateRoom (never 横幅 or 奥行き)', patches.join('|') === 'height', patches);
  check('…the shape stays, no field error, no red toast', sameCorners(await outlineOf(page), R400) && await errorOf(ceilF) === ''
    && !await anyErrorToast(page), { outline: await outlineOf(page), error: await errorOf(ceilF) });

  // 4. Refusals on the field, an angle that moves the ベッド, a corner added and taken away.
  check('形を直す again', await openShape(page));
  await wallAt(page, 1).click();
  let w0 = await writes(page);
  await type(lenF, '20');
  check('長さ 20 is refused on the field', await errorOf(lenF) === '壁の長さは30cm以上にしてください', await errorOf(lenF));
  await lenF.press('Escape');
  await type(lenF, 'abc');
  check('…abc too', await errorOf(lenF) === '数字で入力してください', await errorOf(lenF));
  await lenF.press('Escape');
  await sleep(300);
  check('…and nothing is written', await writes(page) === w0 && sameCorners(await outlineOf(page), R400));

  await cornerAt(page, 2).click();
  const s3 = await shapeNow(page);
  const angF = shapeField(page, ANGLE);
  check('角2 opens its panel: 角2, 角度（内側） 90, the help and この角を消す', s3.panel === 'corner' && s3.panelTitle === '角2'
    && await angF.inputValue() === '90'
    && (await page.locator('.ed-shape-corner').textContent()).includes('角度を変えると、次の壁の向きが変わります。')
    && await page.locator('.ed-shapeview [data-act="remove-corner"]').isVisible(), s3);
  await type(angF, '100');
  const q1 = await dialog(page);
  check('角度 100 asks first: the ベッド would stick out', q1?.title === '部屋の形を変えますか？'
    && q1.text === '「ベッド」が新しい壁からはみ出すため、部屋の内側へ動かします。' && q1.buttons.join('|') === 'やめる|形を変える', q1);
  await answer(page, '形を変える');
  check('形を変える → 角3 at (266.885008, 130.898093)', await waitOutline(page, A100, 0.0005), await outlineOf(page));
  check('…and the ベッド at (−82.5, 83.398093)', await waitF(page, 'f-bed', (f) => Math.abs(f.x + 82.5) < 1e-4
    && Math.abs(f.z - 83.398093) < 1e-4, 10000), await getF(page, 'f-bed'));
  check('…角2 stays picked, reading 100', (await shapeNow(page)).panelTitle === '角2'
    && await until(page, () => document.querySelector('.ed-shape-corner input')?.value === '100'));
  w0 = await writes(page);
  await type(angF, '300');
  check('角度 300 is refused on the field', await errorOf(angF) === 'この角度にすると、ほかの壁が短くなりすぎるか交差するため、できません。', await errorOf(angF));
  await angF.press('Escape');
  await type(angF, '0');
  check('…0 too', await errorOf(angF) === '角度は1〜359°で入力してください', await errorOf(angF));
  await angF.press('Escape');
  await sleep(300);
  check('…and nothing is written', await writes(page) === w0 && sameCorners(await outlineOf(page), A100, 0.0005));

  await wallAt(page, 1).click();
  await page.click('.ed-shapeview [data-act="add-corner"]');
  check('壁1 → 角を足す → 角 5, the new 角2 picked', await subIs(page, '角 5 · 全体 横幅446.9cm・奥行き265.9cm')
    && await until(page, () => window.__shimai.getState().room.outline?.length === 5, null, 10000)
    && (await shapeNow(page)).panelTitle === '角2', await shapeNow(page));
  await page.click('.ed-shapeview [data-act="remove-corner"]');
  check('…この角を消す → 角 4 again, the same shape', await subIs(page, '角 4 · 全体 横幅446.9cm・奥行き265.9cm')
    && await until(page, () => window.__shimai.getState().room.outline?.length === 4, null, 10000)
    && sameCorners(await outlineOf(page), A100, 0.0005), await outlineOf(page));
  await finish(app);
  await app.close();

  // 5. Templates, a length refused, a corner dragged and moved by keys, a corner added and deleted, Esc, device back.
  const app2 = await launchApp();
  const p2 = app2.page;
  await settleScene(p2);
  await editMode(p2);
  check('page 2: the shape view', await openShape(p2));
  let w = await writes(p2);
  // 角3 dragged past 角1 would turn the room inside out (its corners the other way round): walls that cross.
  await mouseDrag(p2, await planPoint(p2, 180, 135), await planPoint(p2, -230, -180), { steps: 16 });
  check('角3 dragged past 角1 is refused on its panel: 壁どうしが交差しない形にしてください', await poll(async () => {
    const s = await shapeNow(p2);
    return s.panelTitle === '角3' && s.panelMsg === '壁どうしが交差しない形にしてください';
  }), await shapeNow(p2));
  await sleep(300);
  check('…nothing is saved', await writes(p2) === w && await outlineOf(p2) === null, await outlineOf(p2));
  await p2.keyboard.press('Escape');
  await p2.click('.ed-shapeview [data-template="l"]');
  const q2 = await dialog(p2);
  check('L字 asks first: the デスク would stick out', q2?.title === '部屋の形を変えますか？'
    && q2.text === '「デスク」が新しい壁からはみ出すため、部屋の内側へ動かします。' && q2.buttons.join('|') === 'やめる|形を変える', q2);
  await answer(p2, 'やめる');
  await sleep(400);
  check('…やめる saves nothing', await writes(p2) === w && await outlineOf(p2) === null);
  await p2.click('.ed-shapeview [data-template="l"]');
  await dialog(p2);
  await answer(p2, '形を変える');
  check('…形を変える → L字にしました', await toastSeen(p2, 'L字にしました'));
  check('…the room is the L', await waitOutline(p2, pts(L_SHAPE)), await outlineOf(p2));
  check('…the デスク moved inside, to (150, −35)', await waitF(p2, 'f-desk', (f) => f.x === 150 && f.z === -35, 10000));
  await sleep(300);
  const cover = await lengthsCover(p2);
  check('…the L\'s lengths cover no other length and no corner, and none is cut off', cover.length === 0, cover);
  w = await writes(p2);
  await p2.click('.ed-shapeview [data-template="l"]');
  await sleep(500);
  check('L字 again does nothing', !await modalOpen(p2) && await writes(p2) === w);
  await p2.click('.ed-shapeview [data-template="rect"]');
  const q3 = await dialog(p2);
  check('長方形 on a room with a shape asks first', q3?.title === '今の形を「長方形」に置き換えますか？'
    && q3.text === '今の部屋の形は使わなくなります。' && q3.buttons.join('|') === 'やめる|置き換える', q3);
  await answer(p2, 'やめる');
  await sleep(400);
  check('…やめる keeps the L', await writes(p2) === w && sameCorners(await outlineOf(p2), pts(L_SHAPE)));
  await wallAt(p2, 3).click();
  const lenF2 = shapeField(p2, LENGTH);
  await type(lenF2, '400');
  check('壁3 → 長さ 400 is refused on the field', await errorOf(lenF2) === 'この長さにすると、ほかの壁が短くなりすぎるか交差するため、できません。', await errorOf(lenF2));
  await lenF2.press('Escape');

  // While a corner is dragged the figure holds still: the other corners stay where they are and the dragged one under
  // the pointer, though its walls turn and their lengths change. Esc puts it back.
  const handlesAt = () => p2.evaluate(() => [...document.querySelectorAll('.ed-shapeview .ed-plan button[data-corner]')].map((b) => {
    const r = b.getBoundingClientRect();
    return [r.left + r.width / 2, r.top + r.height / 2];
  }));
  const still = await handlesAt();
  const grab = await planPoint(p2, 180, 25);
  const held = await planPoint(p2, 250, 70);
  await mouseDrag(p2, grab, held, { steps: 12, hold: true });
  await sleep(300);
  const moved = await handlesAt();
  const drift = Math.max(...moved.map(([x, y], i) => Math.hypot(x - (i === 2 ? held.x : still[i][0]), y - (i === 2 ? held.y : still[i][1]))));
  check('角3 held at (250, 70): the figure holds still, the corner under the pointer', drift <= 1, { drift, still, moved, held });
  await p2.keyboard.press('Escape');
  await p2.mouse.up();
  check('…Esc puts it back, nothing saved', await waitOutline(p2, pts(L_SHAPE)) && await writes(p2) === w, await outlineOf(p2));

  const from = await planPoint(p2, 40, 135);
  const to = await planPoint(p2, 70, 137);
  await mouseDrag(p2, from, to, { steps: 12 });
  check('角5 dragged to (70, 137) is saved at (70, 135)', await waitOutline(p2, withCorner(L_SHAPE, 4, [70, 135])), await outlineOf(p2));
  check('…角5 picked', (await shapeNow(p2)).panelTitle === '角5');
  for (let i = 0; i < 3; i += 1) await p2.keyboard.press('ArrowLeft');
  check('← ×3 → (67, 135), each press saved', await waitOutline(p2, withCorner(L_SHAPE, 4, [67, 135])), await outlineOf(p2));
  await p2.keyboard.press('Shift+ArrowDown');
  check('Shift+↓ → (67, 145)', await waitOutline(p2, withCorner(L_SHAPE, 4, [67, 145])), await outlineOf(p2));
  check('…the sub reads 奥行き280cm', await subIs(p2, '角 6 · 全体 横幅360cm・奥行き280cm'), await shapeNow(p2));
  const six = await outlineOf(p2);
  await wallAt(p2, 1).click();
  await p2.click('.ed-shapeview [data-act="add-corner"]');
  check('壁1 → 角を足す → 角 7', await subIs(p2, '角 7 · 全体 横幅360cm・奥行き280cm')
    && await until(p2, () => window.__shimai.getState().room.outline?.length === 7, null, 10000));
  check('…the new corner has the focus', await until(p2, () => !!document.activeElement?.matches('.ed-plan [data-corner][aria-pressed="true"]')),
    await p2.evaluate(() => document.activeElement?.outerHTML.slice(0, 120)));
  await p2.keyboard.press('Delete');
  check('…Delete takes it away: 角 6, the same shape', await subIs(p2, '角 6 · 全体 横幅360cm・奥行き280cm')
    && await until(p2, () => window.__shimai.getState().room.outline?.length === 6, null, 10000)
    && sameCorners(await outlineOf(p2), six), await outlineOf(p2));

  await p2.click('.ed-shapeview [data-act="draw"]');
  check('描き直す starts drawing', (await shapeNow(p2)).drawing);
  await p2.keyboard.press('Escape');
  const e1 = await shapeNow(p2);
  check('Esc stops drawing first', e1.view === 'shape' && !e1.drawing && e1.templates, e1);
  await wallAt(p2, 1).click();
  await p2.keyboard.press('Escape');
  const e2 = await shapeNow(p2);
  check('…then lets go of the picked wall', e2.view === 'shape' && e2.panel === null && e2.selected.length === 0, e2);
  await p2.keyboard.press('Escape');
  check('…then goes back to the room view', await viewIs(p2, 'room'));
  await openShape(p2);
  await p2.click('.ed-shapeview [data-act="draw"]');
  await deviceBack(p2);
  const e3 = await shapeNow(p2);
  check('device back stops drawing too', e3.view === 'shape' && !e3.drawing, e3);
  await cornerAt(p2, 1).click();
  await deviceBack(p2);
  const e4 = await shapeNow(p2);
  check('…then lets go of the picked corner', e4.view === 'shape' && e4.panel === null, e4);
  await deviceBack(p2);
  check('…then goes back to the room view, still on the page', await viewIs(p2, 'room') && p2.url().startsWith(app2.url));
  check('the shape is as it was', sameCorners(await outlineOf(p2), six));
  await finish(app2);
  await app2.close();

  // 6. Drawing.
  const F2 = [[-180, -100], [140, -100], [140, 135], [-180, 135]];
  const app3 = await launchApp();
  const p3 = app3.page;
  await settleScene(p3);
  await editMode(p3);
  await openShape(p3);
  const click = async (x, z) => {
    const pt = await planPoint(p3, x, z);
    await p3.mouse.click(pt.x, pt.y);
  };
  await p3.click('.ed-shapeview [data-act="draw"]');
  const d0 = await shapeNow(p3);
  check('描き直す: how to draw, 角 0個, ひとつ戻す and やめる', d0.drawing && d0.drawCount === '角 0個'
    && (await p3.locator('.ed-shape-drawing').textContent()).includes('部屋の角を順に押してください。最初の角を押すと形が閉じます。')
    && await p3.locator('.ed-shapeview [data-act="draw-undo"]').isVisible() && await p3.locator('.ed-shapeview [data-act="draw-stop"]').isVisible(), d0);
  for (const [x, z] of F2) await click(x, z);
  check('4 corners drawn', (await shapeNow(p3)).drawCount === '角 4つ', await shapeNow(p3));
  await click(...F2[0]);
  const q4 = await dialog(p3);
  check('the first corner closes the shape and asks: 5 pieces would stick out', q4?.title === '部屋の形を変えますか？'
    && q4.text === '「本棚」「タンス」「押し入れ」など5個の家具が新しい壁からはみ出すため、部屋の内側へ動かします。', q4);
  await answer(p3, '形を変える');
  check('…部屋の形を描き直しました', await toastSeen(p3, '部屋の形を描き直しました'));
  check('…the room is the drawn shape (within 1 cm)', await waitOutline(p3, pts(F2), 1), await outlineOf(p3));
  check('…back in the shape view', await until(p3, () => !document.querySelector('.ed-shape-drawing') || !!document.querySelector('.ed-shape-drawing').closest('[hidden]'))
    && (await shapeNow(p3)).view === 'shape');
  const drawn = await outlineOf(p3);
  await p3.click('.ed-shapeview [data-act="draw"]');
  await click(-100, -50);
  await click(-80.3, -49.6);
  const d1 = await shapeNow(p3);
  check('a corner 20 cm from the last is refused', d1.drawMsg === '壁の長さは30cm以上にしてください' && d1.drawCount === '角 1つ', d1);
  await click(100, -50);
  const hover = await planPoint(p3, 100.4, 99.6);
  await p3.mouse.move(hover.x, hover.y);
  check('with a mouse, the line to the pointer shows its length', await until(p3, () => {
    const tip = document.querySelector('.ed-plan-tip');
    return !!tip && !tip.closest('[hidden]') && tip.textContent === '150cm';
  }), await p3.evaluate(() => document.querySelector('.ed-plan-tip')?.textContent));
  await p3.mouse.click(hover.x, hover.y);
  check('3 corners', (await shapeNow(p3)).drawCount === '角 3つ');
  await click(0, -100);
  const d2 = await shapeNow(p3);
  check('a corner whose wall would cross another is refused', d2.drawMsg === '壁どうしが交差しない形にしてください' && d2.drawCount === '角 3つ', d2);
  await p3.click('.ed-shapeview [data-act="draw-undo"]');
  check('ひとつ戻す takes the last corner away', (await shapeNow(p3)).drawCount === '角 2つ');
  await p3.keyboard.press('Escape');
  const d3 = await shapeNow(p3);
  check('Esc stops drawing; the room keeps its shape', d3.view === 'shape' && !d3.drawing && sameCorners(await outlineOf(p3), drawn), d3);
  await finish(app3);
  await app3.close();

  // 7. Two pages: page B has 壁3 picked when page A saves 台形.
  const app4 = await launchApp();
  const pA = app4.page;
  const pB = await app4.newPage();
  for (const p of [pA, pB]) {
    await settleScene(p);
    await editMode(p);
    await openShape(p);
  }
  await wallAt(pB, 3).click();
  check('page B: 壁3 picked', (await shapeNow(pB)).panelTitle === '壁3');
  await pA.click('.ed-shapeview [data-template="trapezoid"]');
  const q5 = await dialog(pA);
  check('page A: 台形 asks about the カラーボックス and the デスク', q5?.text === '「カラーボックス」「デスク」が新しい壁からはみ出すため、部屋の内側へ動かします。', q5);
  await answer(pA, '形を変える');
  check('page A: 台形にしました', await toastSeen(pA, '台形にしました'));
  check('page B shows the new shape and no panel', await poll(async () => {
    const s = await shapeNow(pB);
    return s.corners.join('|') === '角1、角度90°|角2、角度108.4°|角3、角度71.6°|角4、角度90°'
      && s.walls.join('|') === '壁1、長さ270cm|壁2、長さ284.6cm|壁3、長さ360cm|壁4、長さ270cm' && s.panel === null && s.selected.length === 0;
  }, 10000), await shapeNow(pB));
  // Page B is drawing when page A saves 長方形: B's drawing (the draft) is dropped and B writes nothing.
  await pB.click('.ed-shapeview [data-act="draw"]');
  for (const [x, z] of [[-150, -100], [150, -100]]) {
    const pt = await planPoint(pB, x, z);
    await pB.mouse.click(pt.x, pt.y);
    await sleep(150);
  }
  check('page B: drawing, 角 2つ', (await shapeNow(pB)).drawCount === '角 2つ', await shapeNow(pB));
  const wB = await writes(pB);
  await pA.click('.ed-shapeview [data-template="rect"]');
  check('page A: 長方形 asks first', (await dialog(pA))?.title === '今の形を「長方形」に置き換えますか？');
  await answer(pA, '置き換える');
  check('page A: 長方形にしました', await toastSeen(pA, '長方形にしました'));
  check('page B: the new shape drops the drawing', await poll(async () => {
    const s = await shapeNow(pB);
    return s.view === 'shape' && !s.drawing && s.templates && s.corners.join('|') === '角1、角度90°|角2、角度90°|角3、角度90°|角4、角度90°';
  }, 10000), await shapeNow(pB));
  await sleep(400);
  check('…and page B wrote nothing', await writes(pB) === wB);
  await finish(app4);
  await app4.close();

  // 8. Refusals on the panel: a thin hook of 5 corners (no furniture), then 12 corners.
  const hook = structuredClone(await loadSample());
  hook.furniture = {};
  hook.items = {};
  Object.assign(hook.rooms['sample-room'], {
    width: 400, depth: 400,
    outline: [['ha', 0, 0], ['hb', 400, 0], ['hc', 400, 400], ['hd', 360, 400], ['he', 360, 40]].map(([id, x, z]) => ({ id, x, z })),
  });
  const app5 = await launchApp({ seed: hook });
  const p5 = app5.page;
  await settleScene(p5);
  await editMode(p5);
  check('a room of 5 corners reads 角が5つの形 · 全体 横幅400cm・奥行き400cm',
    await p5.locator('.ed-roomview .ed-shape-line').textContent() === '角が5つの形 · 全体 横幅400cm・奥行き400cm');
  // A room as deep as it is wide (or deeper) is drawn fitted to the picture's box, not past its bottom.
  const pic = await p5.evaluate(() => {
    const r = (n) => { const q = n.getBoundingClientRect(); return [q.left, q.top, q.right, q.bottom]; };
    const box = document.querySelector('.ed-roomview .ed-shape-pic');
    return { box: r(box), svg: r(box.querySelector('svg')) };
  });
  check('…its picture stays inside its box', pic.svg[0] >= pic.box[0] - 0.5 && pic.svg[1] >= pic.box[1] - 0.5
    && pic.svg[2] <= pic.box[2] + 0.5 && pic.svg[3] <= pic.box[3] + 0.5, pic);
  await openShape(p5);
  // Picked from the keyboard: on a thin hook the handles lie close together.
  const pickBy = async (loc) => {
    await loc.focus();
    await p5.keyboard.press('Enter');
  };
  const panelSays = (text) => until(p5, (t) => {
    const panel = [...document.querySelectorAll('.ed-shapeview .ed-shape-wall, .ed-shapeview .ed-shape-corner')].find((n) => !n.closest('[hidden]'));
    const m = panel?.querySelector('.ed-shape-msg');
    return !!m && !m.closest('[hidden]') && m.textContent === t;
  }, text, 5000);
  w = await writes(p5);
  await pickBy(wallAt(p5, 3));
  check('壁3 (40 cm) picked from the keyboard', (await shapeNow(p5)).panelTitle === '壁3');
  await p5.click('.ed-shapeview [data-act="add-corner"]');
  check('角を足す on it is refused on the panel', await panelSays('この壁は短いため、角を足せません。'), await shapeNow(p5));
  await pickBy(cornerAt(p5, 2));
  await p5.click('.ed-shapeview [data-act="remove-corner"]');
  check('この角を消す of 角2 is refused: the walls would cross', await panelSays('壁どうしが交差しない形にしてください'), await shapeNow(p5));
  await sleep(300);
  check('…nothing written', await writes(p5) === w);
  await pickBy(cornerAt(p5, 4));
  await p5.click('.ed-shapeview [data-act="remove-corner"]');
  check('この角を消す of 角4 → 角 4', await subIs(p5, '角 4 · 全体 横幅400cm・奥行き400cm')
    && await until(p5, () => window.__shimai.getState().room.outline?.length === 4, null, 10000), await shapeNow(p5));
  await pickBy(cornerAt(p5, 3));
  await p5.click('.ed-shapeview [data-act="remove-corner"]');
  check('この角を消す of 角3 is refused: the room would be 40 cm deep', await panelSays('部屋の横幅と奥行きは50〜2000cmにしてください'), await shapeNow(p5));
  await pickBy(cornerAt(p5, 4));
  await p5.click('.ed-shapeview [data-act="remove-corner"]');
  check('この角を消す of 角4 → 角 3', await subIs(p5, '角 3 · 全体 横幅400cm・奥行き400cm')
    && await until(p5, () => window.__shimai.getState().room.outline?.length === 3, null, 10000), await shapeNow(p5));
  await pickBy(cornerAt(p5, 1));
  await p5.click('.ed-shapeview [data-act="remove-corner"]');
  check('…a third one is refused: 角は3つより少なくできません', await panelSays('角は3つより少なくできません'), await shapeNow(p5));
  const twelve = [[0, 0], [100, 0], [200, 0], [300, 0], [400, 0], [400, 100], [400, 200], [400, 300], [400, 400], [200, 400], [0, 400], [0, 200]]
    .map(([x, z], i) => ({ id: `c${i + 1}`, x, z }));
  await p5.evaluate((o) => window.__shimai.actions.setRoomShape('sample-room', o), twelve);
  check('12 corners from elsewhere', await subIs(p5, '角 12 · 全体 横幅400cm・奥行き400cm'));
  await pickBy(wallAt(p5, 1));
  await p5.click('.ed-shapeview [data-act="add-corner"]');
  check('角を足す on 12 corners is refused: 角は12個までです。', await panelSays('角は12個までです。'), await shapeNow(p5));

  // 9. Counts of 10 corners or more read 個 (角が12個の形, 角 10個), those up to 9 つ.
  const lineIs = (text) => until(p5, (t) => document.querySelector('.ed-roomview .ed-shape-line')?.textContent === t, text, 10000);
  const lineNow = () => p5.evaluate(() => document.querySelector('.ed-roomview .ed-shape-line')?.textContent);
  await p5.click('.ed-back');
  check('← the room view reads 角が12個の形 · 全体 横幅400cm・奥行き400cm', await viewIs(p5, 'room')
    && await lineIs('角が12個の形 · 全体 横幅400cm・奥行き400cm'), await lineNow());
  const ten = twelve.filter((c) => c.id !== 'c2' && c.id !== 'c4');
  await p5.evaluate((o) => window.__shimai.actions.setRoomShape('sample-room', o), ten);
  check('10 corners from elsewhere: 角が10個の形 · 全体 横幅400cm・奥行き400cm', await lineIs('角が10個の形 · 全体 横幅400cm・奥行き400cm'),
    await lineNow());
  await openShape(p5);
  await p5.click('.ed-shapeview [data-act="draw"]');
  const counts = [];
  for (let k = 0; k < 10; k += 1) {
    const pt = await planPoint(p5, 200 + 150 * Math.cos((k * Math.PI) / 5), 200 + 150 * Math.sin((k * Math.PI) / 5));
    await p5.mouse.click(pt.x, pt.y);
    counts.push((await shapeNow(p5)).drawCount);
  }
  check('a drawing of 10 corners on a circle: 角 9つ, then 角 10個', counts[8] === '角 9つ' && counts[9] === '角 10個', counts);
  await p5.keyboard.press('Escape');
  check('…Esc stops drawing; the room keeps its 10 corners', !(await shapeNow(p5)).drawing
    && await until(p5, () => window.__shimai.getState().room.outline?.length === 10), await shapeNow(p5));

  // 10. The lengths round everyday notches and short walls leave room for one another.
  for (const [name, list] of Object.entries({ ...NOTCHES, ...SHORT_WALLS })) {
    await p5.evaluate((o) => window.__shimai.actions.setRoomShape('sample-room', o), list.map(([x, z], i) => ({ id: `n${i + 1}`, x, z })));
    await waitOutline(p5, pts(list));
    await sleep(300);
    const c = await lengthsCover(p5);
    check(`${name}: its lengths cover no other length and no corner, and none is cut off`, c.length === 0, c);
  }
  await finish(app5);
  return app5;
}

// 形を直す on 390 × 844 and 360 × 740 phones, light and dark: the figure fits the panel with 44 px handles, a corner
// dragged by touch leaves the sheet and the page where they were, no sideways scroll with a panel open or while
// drawing. Screenshots: test/out/editor-{phone,small}-shape-{figure,wall,draw}-{light,dark}.png.
async function shapephone() {
  const screens = [['phone', { mobile: true }], ['small', { mobile: true, viewport: { width: 360, height: 740 } }]];
  const layoutOf = (page) => page.evaluate(() => {
    const v = document.querySelector('.ed-shapeview');
    const plan = v.querySelector('.ed-plan');
    const panel = document.querySelector('.editor-root');
    const pr = panel.getBoundingClientRect();
    const fr = plan.getBoundingClientRect();
    const visible = (el) => !el.closest('[hidden]') && el.getClientRects().length > 0 && !el.disabled;
    const name = (el) => `${el.getAttribute('aria-label') || el.textContent.trim()}`;
    const small = [];
    for (const el of document.querySelectorAll('.ed button, .ed input:not([type="color"]), .ed select')) {
      if (!visible(el)) continue;
      const r = el.getBoundingClientRect();
      if (r.height < 43.5 || r.width < 43.5) small.push(`${name(el)} ${Math.round(r.width)}×${Math.round(r.height)}`);
    }
    const handles = [...plan.querySelectorAll('button[data-corner], button[data-wall]')].filter(visible);
    const doc = document.scrollingElement;
    return {
      fits: fr.left >= pr.left - 0.5 && fr.right <= pr.right + 0.5 && fr.width >= 240 && fr.height >= 160 && fr.height <= innerHeight,
      figure: [Math.round(fr.width), Math.round(fr.height)],
      sideways: Math.max(doc.scrollWidth - doc.clientWidth, panel.scrollWidth - panel.clientWidth),
      small, handles: handles.length,
      fonts: [...document.querySelectorAll('.ed .ed-input, .ed .ed-select')].filter(visible).map((el) => parseFloat(getComputedStyle(el).fontSize)),
    };
  });
  const sheetOf = (page) => page.evaluate(() => {
    const panel = document.getElementById('panel');
    return {
      top: document.querySelector('.editor-root').scrollTop, x: scrollX, y: scrollY,
      transform: panel?.style.transform ?? '', snap: panel?.dataset.snap ?? '',
    };
  });
  // A message of the shape view as shown, and whether it can be read: inside the panel and above the bottom of the
  // screen (a sheet that is not fully open reaches below it). Null while it is hidden.
  const inSight = (page, sel) => page.evaluate((s) => {
    const n = document.querySelector(s);
    if (!n || n.closest('[hidden]') || !n.getClientRects().length) return null;
    const r = n.getBoundingClientRect(), box = document.querySelector('.editor-root').getBoundingClientRect();
    return { text: n.textContent, top: Math.round(r.top), bottom: Math.round(r.bottom), seen: r.top >= box.top && r.bottom <= Math.min(box.bottom, innerHeight) };
  }, sel);
  for (const [device, opts] of screens) {
    for (const scheme of ['light', 'dark']) {
      const app = await launchApp({ ...opts, colorScheme: scheme });
      const { page } = app;
      const tag = `${device} ${scheme}`;
      try {
        await settleScene(page);
        check(`${tag}: edit mode by tap`, await editMode(page, { tap: true }));
        await page.evaluate(() => window.__shimai.ui.setSheet?.('full'));
        await sleep(500);
        await editPart(page, 'room', { tap: true });
        const edit = page.locator('.ed-roomview [data-act="edit-shape"]');
        await edit.scrollIntoViewIfNeeded();
        const eb = await edit.boundingBox();
        check(`${tag}: 形を直す is 44 px high`, !!eb && eb.height >= 43.5 && eb.width >= 43.5, eb);
        check(`${tag}: 形を直す by tap`, await openShape(page, { tap: true }));
        await sleep(400);
        const l1 = await layoutOf(page);
        check(`${tag}: the figure fits the panel, no sideways scroll`, l1.fits && l1.sideways <= 0, l1);
        check(`${tag}: 8 handles and every control ≥ 44 px, inputs 16 px`, l1.handles === 8 && l1.small.length === 0
          && l1.fonts.every((s) => s >= 16), l1);
        const cover = await lengthsCover(page);
        check(`${tag}: the lengths cover no other length and no corner, and none is cut off`, cover.length === 0, cover);
        await screenshot(page, `editor-${device}-shape-figure-${scheme}`);
        const before = await sheetOf(page);
        const from = await planPoint(page, 180, 135);
        const to = await planPoint(page, 210, 135);
        await touchDrag(page, from, to, { steps: 12, stepMs: 24 });
        check(`${tag}: 角3 dragged by touch moves to (210, 135)`, await poll(async () => {
          const c = (await outlineOf(page))?.[2];
          return !!c && Math.abs(c.x - 210) <= 2 && c.z === 135;
        }, 10000), await outlineOf(page));
        const after = await sheetOf(page);
        check(`${tag}: …the sheet and the page stay where they were`, JSON.stringify(before) === JSON.stringify(after), { before, after });
        await sleep(300);
        const cover2 = await lengthsCover(page);
        check(`${tag}: …its lengths still cover nothing`, cover2.length === 0, cover2);
        // A corner dropped where the shape is refused says why where it can be read: its panel comes into sight.
        const w1 = await writes(page);
        await touchDrag(page, await planPoint(page, 210, 135), await planPoint(page, -50, -50), { steps: 12, stepMs: 24 });
        const stuck = '「ベッド」が入らなくなるため、部屋をこの形にはできません。';
        check(`${tag}: 角3 dropped where the ベッド cannot stay is refused on its panel, on the screen`, await poll(async () => {
          const m = await inSight(page, '.ed-shape-corner .ed-shape-msg');
          return m?.text === stuck && m.seen;
        }, 5000), await inSight(page, '.ed-shape-corner .ed-shape-msg'));
        const c3 = (await outlineOf(page))?.[2];
        check(`${tag}: …nothing is saved`, await writes(page) === w1 && !!c3 && Math.abs(c3.x - 210) <= 2 && c3.z === 135, c3);
        await wallAt(page, 1).tap();
        await sleep(400);
        const l2 = await layoutOf(page);
        check(`${tag}: 壁1 by tap opens its panel`, (await shapeNow(page)).panelTitle === '壁1');
        check(`${tag}: …no sideways scroll, 44 px controls, 16 px inputs`, l2.sideways <= 0 && l2.small.length === 0
          && l2.fonts.length > 0 && l2.fonts.every((s) => s >= 16), l2);
        await screenshot(page, `editor-${device}-shape-wall-${scheme}`);
        await page.locator('.ed-shapeview [data-act="draw"]').tap();
        for (const [x, z] of [[-180, -135], [150, -135], [150, 100]]) {
          const pt = await planPoint(page, x, z);
          await page.touchscreen.tap(pt.x, pt.y);
          await sleep(150);
        }
        check(`${tag}: three corners drawn by tap`, (await shapeNow(page)).drawCount === '角 3つ', await shapeNow(page));
        const l3 = await layoutOf(page);
        check(`${tag}: drawing: the figure fits, no sideways scroll, 44 px controls`, l3.fits && l3.sideways <= 0 && l3.small.length === 0, l3);
        await screenshot(page, `editor-${device}-shape-draw-${scheme}`);
        // A press that slides before it lifts adds the corner where the finger lifts (design §7.4).
        const slideFrom = await planPoint(page, -140, 60);
        const slideTo = await planPoint(page, -180, 100);
        await touchDrag(page, slideFrom, slideTo, { steps: 8, stepMs: 24 });
        await sleep(300);
        const lifted = await page.evaluate(() => {
          const dots = [...document.querySelectorAll('.ed-shapeview .ed-plan-point')];
          const r = dots[dots.length - 1]?.getBoundingClientRect();
          return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null;
        });
        const d4 = await shapeNow(page);
        check(`${tag}: a press that slides adds the corner where the finger lifts`, d4.drawCount === '角 4つ'
          && !!lifted && Math.hypot(lifted.x - slideTo.x, lifted.y - slideTo.y) <= 1.5, { d4, lifted, slideTo });
        // …but one let go off the figure (a swipe out of it) adds none.
        const stage = await page.locator('.ed-shapeview .ed-plan-stage').boundingBox();
        const out = { x: stage.x + stage.width / 2, y: stage.y + stage.height + 40 };
        await touchDrag(page, { x: out.x, y: stage.y + stage.height - 30 }, out, { steps: 8, stepMs: 24 });
        await sleep(300);
        const d5 = await shapeNow(page);
        check(`${tag}: …one let go off the figure adds none`, d5.drawCount === '角 4つ' && !d5.drawMsg, d5);
        // With the sheet half open, a corner refused while drawing (its wall would cross the first) says why on the screen.
        await page.evaluate(() => window.__shimai.ui.setSheet?.('half'));
        await sleep(500);
        const across = await planPoint(page, 0, -200);
        await page.touchscreen.tap(across.x, across.y);
        check(`${tag}: half open, a corner refused while drawing says why on the screen`, await poll(async () => {
          const m = await inSight(page, '.ed-shape-drawmsg');
          return m?.text === '壁どうしが交差しない形にしてください' && m.seen;
        }, 5000), { message: await inSight(page, '.ed-shape-drawmsg'), count: (await shapeNow(page)).drawCount });
        // The lengths round everyday notches leave room for one another (a shape from elsewhere drops the drawing).
        for (const [name, list] of Object.entries(NOTCHES)) {
          await page.evaluate((o) => window.__shimai.actions.setRoomShape('sample-room', o), list.map(([x, z], i) => ({ id: `n${i + 1}`, x, z })));
          await waitOutline(page, pts(list));
          await sleep(300);
          const c = await lengthsCover(page);
          check(`${tag}: ${name}: its lengths cover no other length and no corner, and none is cut off`, c.length === 0, c);
        }
        await finish(app);
      } catch (error) {
        check(`${tag}: ran to the end`, false, String(error.stack || error));
      } finally {
        await app.close();
      }
    }
  }
  return null;
}

// 向き as a number, 壁に沿わせる, and 位置 in a room with a shape (spec §7.7–§7.9, D2, D5).
async function angle() {
  const facing = (page) => page.locator('.ed-furnview .ed-rot-val').textContent();
  const angleField = (page) => basic(page, '向き（度）');
  const alignBtn = (page) => page.locator('.ed-furnview [data-act="align"]');
  const openIn = (page) => async (id) => {
    await page.locator('.ed-furnview .ed-title-overlay').selectOption(id);
    return until(page, (fid) => window.__shimai.editor.debugInfo().furnitureId === fid
      && !document.querySelector('.ed-furnview').closest('[hidden]'), id);
  };
  const posOf = (page) => page.evaluate(() => {
    const group = [...document.querySelectorAll('.ed-furnview .ed-basics .ed-group')].find((g) => g.querySelector('.ed-grid2'));
    const warn = document.querySelector('.ed-furnview .ed-warn');
    return {
      title: group?.querySelector('.ed-sec-title')?.textContent ?? null,
      labels: [...(group?.querySelectorAll('.ed-grid2 > .ed-field') ?? [])].filter((n) => !n.hidden).map((n) => n.querySelector('.ed-label')?.textContent),
      readout: document.querySelector('.ed-furnview .ed-readout')?.textContent ?? null,
      warn: warn && !warn.hidden ? warn.textContent.trim() : null,
    };
  });
  const noteSays = (page, text) => until(page, (t) => [...document.querySelectorAll('.ed-furnview .ed-msg.is-note')]
    .some((n) => !n.hidden && n.textContent === t), text, 5000);
  const near6 = (f, x, z) => Math.abs(f.x - x) < 1e-4 && Math.abs(f.z - z) < 1e-4;

  // 1. The sample: the タンス, a 壁に付ける棚, the タンス over the 本棚 and lifted.
  const app = await launchApp();
  const { page } = app;
  await settleScene(page);
  await editMode(page);
  const open = openIn(page);
  check('タンス opens', await pick(page, 'f-chest'));
  const angF = angleField(page);
  check('向き shows 0 and 正面が手前向き', await angF.inputValue() === '0' && (await facing(page)).trim() === '正面が手前向き',
    { value: await angF.inputValue(), facing: await facing(page) });
  check('…the field sits between −90° and +90°', await page.evaluate(() => {
    const row = document.querySelector('.ed-furnview .ed-rot');
    const kids = [...row.children];
    const box = row.querySelector('input.ed-input')?.closest('.ed-inputbox');
    return !!box && kids.indexOf(row.querySelector('[data-act="rot-minus"]')) < kids.indexOf(box)
      && kids.indexOf(box) < kids.indexOf(row.querySelector('[data-act="rot-plus"]'));
  }));
  await type(angF, '30');
  check('向き 30 → turned to 30 at (45, −93.014428)', await waitF(page, 'f-chest', (f) => f.rotation === 30
    && Math.abs(f.x - 45) < 1e-4 && Math.abs(f.z + 93.014428) < 1e-4, 10000), await getF(page, 'f-chest'));
  check('…斜め向き', await until(page, () => document.querySelector('.ed-furnview .ed-rot-val')?.textContent.trim() === '斜め向き'));
  check('壁に沿わせる is there for a piece on the floor', await alignBtn(page).isVisible()
    && (await alignBtn(page).textContent()).trim() === '壁に沿わせる');
  await alignBtn(page).click();
  check('壁に沿わせる → 壁に沿わせました', await toastSeen(page, '壁に沿わせました'));
  check('…0 at (45, −112.5)', await waitF(page, 'f-chest', (f) => f.rotation === 0 && f.x === 45 && f.z === -112.5, 10000), await getF(page, 'f-chest'));
  check('…the field reads 0', await until(page, () => document.querySelector('.ed-furnview .ed-rot input')?.value === '0'));
  await page.click('[data-act="rot-minus"]');
  check('−90° → 270, 正面が左向き, the field reads 270', await waitF(page, 'f-chest', (f) => f.rotation === 270)
    && await until(page, () => document.querySelector('.ed-furnview .ed-rot-val')?.textContent.trim() === '正面が左向き'
      && document.querySelector('.ed-furnview .ed-rot input')?.value === '270'));
  let w = await writes(page);
  await type(angF, 'x');
  check('x is refused on the field', await errorOf(angF) === '数字で入力してください', await errorOf(angF));
  await sleep(300);
  check('…and not written', await writes(page) === w && await fieldOf(page, 'f-chest', 'rotation') === 270);
  await angF.press('Escape');
  await noFocus(page);
  await page.keyboard.press('r');
  check('R → 0', await waitF(page, 'f-chest', (f) => f.rotation === 0) && await until(page, () => document.querySelector('.ed-furnview .ed-rot input')?.value === '0'));

  const wallId = await page.evaluate(() => window.__shimai.actions.addFurniture('wallshelf'));
  check('a 壁に付ける棚: 壁の棚 at (10, −127.25), 120 cm up', await waitF(page, wallId, (f) => f.name === '壁の棚' && f.x === 10 && f.z === -127.25 && f.y === 120));
  check('…its view opens', await until(page, (id) => window.__shimai.editor.debugInfo().furnitureId === id, wallId));
  const p1 = await posOf(page);
  check('…位置 holds 左の壁から, 奥の壁から and 床からの高さ 120', p1.labels.join('|') === '左の壁から（cm）|奥の壁から（cm）|床からの高さ（cm）'
    && await basic(page, '床からの高さ（cm）').inputValue() === '120', p1);
  check('…with 壁に沿わせる', await alignBtn(page).isVisible());
  await type(angF, '30');
  check('向き 30 → (10, −117.288303), still 120 up', await waitF(page, wallId, (f) => f.rotation === 30 && Math.abs(f.x - 10) < 1e-4
    && Math.abs(f.z + 117.288303) < 1e-4 && f.y === 120, 10000), await getF(page, wallId));
  await noToasts(page);
  await alignBtn(page).click();
  check('壁に沿わせる → 壁に沿わせました', await toastSeen(page, '壁に沿わせました'));
  check('…0 at (10, −127.25), still 120 up', await waitF(page, wallId, (f) => f.rotation === 0 && f.x === 10 && f.z === -127.25 && f.y === 120, 10000),
    await getF(page, wallId));

  check('タンス again', await open('f-chest'));
  const p2 = await posOf(page);
  check('the sample keeps 位置（壁からの距離）, 左の壁から, 奥の壁から and its readout', p2.title === '位置（壁からの距離）'
    && p2.labels.join('|') === '左の壁から（cm）|奥の壁から（cm）' && /^右の壁まで [\d.]+ cm · 手前の壁まで [\d.]+ cm$/.test(p2.readout), p2);
  await type(basic(page, '奥の壁から（cm）'), '0');
  await type(basic(page, '左の壁から（cm）'), '80');
  check('…over the 本棚, today\'s warning', await until(page, () => {
    const n = document.querySelector('.ed-furnview .ed-warn');
    return !!n && !n.hidden && n.textContent.trim() === 'ほかの家具と重なっています。床の上でドラッグするか、壁からの距離を変えて動かしてください。';
  }), await posOf(page));
  await page.evaluate(() => window.__shimai.actions.updateFurniture('f-chest', { y: 50 }));
  check('the タンス lifted 50 cm: 壁に沿わせる', await waitF(page, 'f-chest', (f) => f.y === 50) && await until(page, () => {
    const b = document.querySelector('.ed-furnview [data-act="align"]');
    return !!b && !b.closest('[hidden]');
  }));
  await type(angF, '30');
  check('…向き 30', await waitF(page, 'f-chest', (f) => f.rotation === 30, 10000));
  await noToasts(page);
  await alignBtn(page).click();
  check('…壁に沿わせる turns it back to 0, still 50 up', await waitF(page, 'f-chest', (f) => f.rotation === 0 && f.y === 50, 10000)
    && await toastSeen(page, '壁に沿わせました'), await getF(page, 'f-chest'));
  await finish(app);
  await app.close();

  // 2. A box on the タンス has no 壁に沿わせる; a shelf 275 cm long at 60° cannot be put against the wall: a red toast.
  const seed2 = await sampleWithCase();
  seed2.furniture['f-long'] = {
    roomId: 'sample-room', type: 'custom', name: '長い棚', x: -98.25, z: 0, rotation: 60, width: 275, depth: 30, height: 40,
    color: '#f2f1ec', createdAt: 1793368809000, updatedAt: 1793368809000,
  };
  const app2 = await launchApp({ seed: seed2 });
  const pg2 = app2.page;
  await settleScene(pg2);
  await editMode(pg2);
  check('小物ケース opens', await pick(pg2, 'f-case'));
  check('…no 壁に沿わせる for a box on the タンス', await alignBtn(pg2).isHidden() && await angleField(pg2).isVisible());
  check('長い棚 opens', await openIn(pg2)('f-long'));
  w = await writes(pg2);
  await alignBtn(pg2).click();
  check('壁に沿わせる is refused with a red toast', await errorToastSeen(pg2, 'この向きにすると部屋に収まりません。'));
  await sleep(300);
  check('…nothing written, still 60° at (−98.25, 0)', await writes(pg2) === w && await waitF(pg2, 'f-long', (f) => f.rotation === 60
    && f.x === -98.25 && f.z === 0), await getF(pg2, 'f-long'));
  await finish(app2);
  await app2.close();

  // 3. The L: position from the room's edges, the size and a turn kept inside the shape, the overlap warning.
  const app3 = await launchApp({ seed: await sampleShaped('l') });
  const pg3 = app3.page;
  await settleScene(pg3);
  await editMode(pg3);
  check('L: デスク opens', await pick(pg3, 'f-desk'));
  const l1 = await posOf(pg3);
  check('位置（部屋の端からの距離）: 部屋の左端から, 奥の端から', l1.title === '位置（部屋の端からの距離）'
    && l1.labels.join('|') === '部屋の左端から（cm）|奥の端から（cm）', l1);
  const leftF = basic(pg3, '部屋の左端から（cm）');
  check('…300 and 40, 右端まで 0 cm · 手前の端まで 110 cm', await leftF.inputValue() === '300'
    && await basic(pg3, '奥の端から（cm）').inputValue() === '40' && l1.readout === '右端まで 0 cm · 手前の端まで 110 cm', l1);
  await type(leftF, '330');
  check('部屋の左端から 330 → kept inside, and the note says so', await noteSays(pg3, '部屋に収まるように、部屋の左端から300cmにしました'));
  const wF = basic(pg3, '幅（cm）');
  await type(wF, '400');
  check('幅 400 is refused: この部屋の形に収まらない大きさです', await errorOf(wF) === 'この部屋の形に収まらない大きさです', await errorOf(wF));
  await wF.press('Escape');
  await type(angleField(pg3), '30');
  check('向き 30', await waitF(pg3, 'f-desk', (f) => f.rotation === 30, 10000), await getF(pg3, 'f-desk'));
  await noFocus(pg3);
  for (let i = 0; i < 3; i += 1) {
    await pg3.keyboard.press('Shift+ArrowRight');
    await sleep(250);
  }
  await sleep(600);
  check('…then Shift+→ ×3: still inside the L', await pg3.evaluate(() => {
    const s = window.__shimai.getState();
    const f = s.furniture.find((x) => x.id === 'f-desk');
    return f.rotation === 30 && window.__shimai.model.fitsAt(f, s.room);
  }), await getF(pg3, 'f-desk'));
  check('タンス opens', await openIn(pg3)('f-chest'));
  await type(basic(pg3, '部屋の左端から（cm）'), '80');
  check('部屋の左端から 80 → over the 本棚: the warning names the fields on the screen', await until(pg3, () => {
    const n = document.querySelector('.ed-furnview .ed-warn');
    return !!n && !n.hidden && n.textContent.trim() === 'ほかの家具と重なっています。床の上でドラッグするか、部屋の端からの距離を変えて動かしてください。';
  }), await posOf(pg3));
  await finish(app3);
  await app3.close();

  // 4. The 台形: an angle 壁に沿わせる set is not rounded by entering the number shown.
  const app4 = await launchApp({ seed: await sampleShaped('trapezoid') });
  const pg4 = app4.page;
  await settleScene(pg4);
  await editMode(pg4);
  check('台形: カラーボックス opens', await pick(pg4, 'f-colorbox'));
  await alignBtn(pg4).click();
  check('壁に沿わせる → 288.434949, the field reads 288.4', await waitF(pg4, 'f-colorbox', (f) => Math.abs(f.rotation - 288.434949) < 1e-6, 10000)
    && await until(pg4, () => document.querySelector('.ed-furnview .ed-rot input')?.value === '288.4'), await getF(pg4, 'f-colorbox'));
  w = await writes(pg4);
  await type(angleField(pg4), '288.4');
  await sleep(800);
  check('288.4 entered over it writes nothing', await writes(pg4) === w
    && Math.abs(await fieldOf(pg4, 'f-colorbox', 'rotation') - 288.434949) < 1e-6, { dw: (await writes(pg4)) - w, f: await getF(pg4, 'f-colorbox') });
  await finish(app4);
  return app4;
}

// この中の箱 (spec §7.9, D5): what rests on or in a piece, listed in its view; a row opens that box, and ←, Esc and device
// back come back to the piece with the focus on that row.
async function boxes() {
  const boxesNow = (page) => page.evaluate(() => {
    const sec = document.querySelector('.ed-furnview .ed-boxes');
    const shown = !!sec && !sec.closest('[hidden]') && sec.getClientRects().length > 0;
    const basics = document.querySelector('.ed-furnview .ed-basics');
    const onTop = [...document.querySelectorAll('.ed-furnview .ed-sec')].find((n) => n.querySelector('.ed-sec-title')?.textContent === 'この上に置く');
    return {
      shown,
      title: shown ? sec.querySelector('.ed-sec-title')?.firstChild?.textContent ?? '' : null,
      count: shown ? sec.querySelector('.ed-sec-count')?.textContent ?? '' : null,
      order: shown && !!basics && !!onTop && !!(basics.compareDocumentPosition(sec) & Node.DOCUMENT_POSITION_FOLLOWING)
        && !!(sec.compareDocumentPosition(onTop) & Node.DOCUMENT_POSITION_FOLLOWING),
      rows: shown ? [...sec.querySelectorAll('[data-box]')].map((b) => ({
        id: b.dataset.box, name: b.querySelector('.ed-frow-name')?.textContent, place: b.querySelector('.ed-frow-dims')?.textContent,
        count: b.querySelector('.ed-frow-count')?.textContent, aria: b.getAttribute('aria-label'), mini: !!b.querySelector('.ed-frow-mini .ed-mini'),
        kind: b.matches('button.ed-frow.ed-brow') && !b.hasAttribute('data-fid') && !!b.closest('ul.ed-blist') && !b.closest('.ed-flist'),
      })) : [],
    };
  });
  const openIn = (page) => async (id) => {
    await page.locator('.ed-furnview .ed-title-overlay').selectOption(id);
    return until(page, (fid) => window.__shimai.editor.debugInfo().furnitureId === fid
      && !document.querySelector('.ed-furnview').closest('[hidden]'), id);
  };
  const backNow = (page) => page.evaluate(() => {
    const b = document.querySelector('.ed-back');
    return b && !b.hidden ? { text: b.textContent.trim(), label: b.getAttribute('aria-label') } : null;
  });
  const onRow = (page, fid, box) => until(page, ([f, b]) => window.__shimai.editor.debugInfo().furnitureId === f
    && !!document.activeElement?.matches(`[data-box="${b}"]`), [fid, box]);

  // 1. On the タンス; none on the ベッド; a parts bed with a box in ベッド下 and one in its 宮棚.
  const app = await launchApp({ seed: await sampleWithCase() });
  const { page } = app;
  await settleScene(page);
  await editMode(page);
  const open = openIn(page);
  check('タンス opens', await pick(page, 'f-chest'));
  const b1 = await boxesNow(page);
  check('この上の箱 1, between the basics and この上に置く', b1.shown && b1.title === 'この上の箱' && b1.count === '1' && b1.order, b1);
  check('…the row: 小物ケース, 天板の上 · W30 × D25 × H20 cm, 2個', b1.rows.length === 1 && b1.rows[0].name === '小物ケース'
    && b1.rows[0].place === '天板の上 · W30 × D25 × H20 cm' && b1.rows[0].count === '2個' && b1.rows[0].mini && b1.rows[0].kind, b1.rows);
  check('…named 小物ケース、天板の上、W30 × D25 × H20 cm、物2個', b1.rows[0]?.aria === '小物ケース、天板の上、W30 × D25 × H20 cm、物2個', b1.rows);
  check('ベッド opens', await open('f-bed'));
  check('…no この中の箱 on a bed with nothing on it', !(await boxesNow(page)).shown);
  const bed = await page.evaluate(async () => {
    const { actions: a, model: m, getState } = window.__shimai;
    const find = (id) => getState().furniture.find((x) => x.id === id);
    const id = await a.addFurniture('miyabed');
    const under = m.holdingCells(find(id)).find((c) => c.label === 'ベッド下');
    await a.addFurniture('openbox', { onto: id, cell: under.id });
    await a.updateFurniture(id, m.applyBedPart(find(id), { part: 'miya', h: 40 }).patch);
    const miya = m.holdingCells(find(id)).find((c) => c.label === '宮棚');
    const dc = await a.addFurniture('drawercase', { onto: id, cell: miya.id });
    return { id, dc };
  });
  check('ベッド 2 opens', await open(bed.id));
  const b2 = await boxesNow(page);
  check('この中の箱 2: 収納ボックス in ベッド下, then 引き出しケース in 宮棚', b2.shown && b2.title === 'この中の箱' && b2.count === '2'
    && b2.rows.map((r) => `${r.name}|${r.place}|${r.count}`).join('/')
      === '収納ボックス|ベッド下 · W38.5 × D26.4 × H23.6 cm|0個/引き出しケース|宮棚 · W26 × D35 × H30 cm|0個', b2);
  check('…named 収納ボックス、ベッド下、W38.5 × D26.4 × H23.6 cm、物0個', b2.rows[0]?.aria === '収納ボックス、ベッド下、W38.5 × D26.4 × H23.6 cm、物0個', b2.rows);
  await page.click(`.ed-furnview [data-box="${bed.dc}"]`);
  check('the 引き出しケース row opens it', await until(page, (id) => window.__shimai.editor.debugInfo().furnitureId === id, bed.dc));
  const k1 = await backNow(page);
  check('…← reads ベッド 2', k1?.text === 'ベッド 2' && k1.label === 'ベッド 2に戻る', k1);
  await page.click('.ed-back');
  check('…← opens ベッド 2 with the focus on that row', await onRow(page, bed.id, bed.dc));
  await finish(app);
  await app.close();

  // 2. The 押し入れ with its 引き出しケース; the 本棚 with a box on top and one in 5段目.
  const app2 = await launchApp({ seed: await sampleInCloset({ withBasket: true }) });
  const p2 = app2.page;
  await settleScene(p2);
  await editMode(p2);
  check('押し入れ opens', await pick(p2, 'f-closet'));
  const c1 = await boxesNow(p2);
  check('この中の箱 1: 引き出しケース, 下段 · W26 × D35 × H30 cm, 2個', c1.shown && c1.title === 'この中の箱' && c1.count === '1'
    && c1.rows.map((r) => `${r.name}|${r.place}|${r.count}`).join('/') === '引き出しケース|下段 · W26 × D35 × H30 cm|2個', c1);
  await p2.click('.ed-furnview [data-box="f-dcase"]');
  check('the row opens the 引き出しケース', await until(p2, () => window.__shimai.editor.debugInfo().furnitureId === 'f-dcase'));
  const k2 = await backNow(p2);
  check('…← reads 押し入れ', k2?.text === '押し入れ' && k2.label === '押し入れに戻る', k2);
  await p2.click('.ed-back');
  check('…← opens the 押し入れ with the focus on that row', await onRow(p2, 'f-closet', 'f-dcase'));
  await p2.keyboard.press('Enter');
  check('Enter on the row opens the 引き出しケース again', await until(p2, () => window.__shimai.editor.debugInfo().furnitureId === 'f-dcase'));
  await p2.keyboard.press('Escape');
  check('…Esc opens the 押し入れ with the focus on that row', await onRow(p2, 'f-closet', 'f-dcase'));
  await p2.click('.ed-furnview [data-box="f-dcase"]');
  await until(p2, () => window.__shimai.editor.debugInfo().furnitureId === 'f-dcase');
  await deviceBack(p2);
  check('…device back too', await onRow(p2, 'f-closet', 'f-dcase'));
  const k3 = await backNow(p2);
  check('…the 押し入れ\'s ← reads サンプルの部屋', k3?.text === 'サンプルの部屋' && k3.label === 'サンプルの部屋に戻る', k3);
  await p2.click('.ed-back');
  check('…← from the 押し入れ goes to the room view', await viewIs(p2, 'room'));
  check('…where no box row is left in the page', await p2.locator('.ed-brow').count() === 0 && await p2.locator('.ed-frow').count() === 8);
  const lid = await p2.evaluate(() => window.__shimai.actions.addFurniture('lidbox', { onto: 'f-bookshelf' }));
  check('a ふた付きの箱 on the 本棚', await waitF(p2, lid, (f) => f.restsOn === 'f-bookshelf'));
  check('本棚 opens', await openIn(p2)('f-bookshelf'));
  const c2 = await boxesNow(p2);
  check('この上と中の箱 2: ふた付きの箱 on the top first, then ふた付きのかご in 5段目', c2.shown && c2.title === 'この上と中の箱' && c2.count === '2'
    && c2.rows.map((r) => `${r.name}|${r.place}|${r.count}`).join('/')
      === 'ふた付きの箱|天板の上 · W40 × D30 × H25 cm|0個/ふた付きのかご|5段目 · W38 × D27 × H24 cm|1個', c2);
  await finish(app2);
  await app2.close();

  // 3. Version 8's holders in an L (SPEC §18, with Version 8): a 下駄箱's cells, the 洗面化粧台's 洗面台の下 and a パントリー収納's
  // shelves list their boxes; ← from such a box comes back to its holder with the focus on its row; the 洗面化粧台's 部品
  // stands below この中の箱. PC, then a 390 px phone (dark).
  const HOLDERS = [['shoebox', '1段目・左'], ['vanity', '洗面台の下・左'], ['pantry', '1段目・左']];
  const fill = (page) => page.evaluate(async (holders) => {
    const { actions: a, model: m, getState } = window.__shimai;
    const find = (id) => getState().furniture.find((x) => x.id === id);
    const out = [];
    for (const [type, label] of holders) {
      const id = await a.addFurniture(type);
      const cell = m.holdingCells(find(id)).find((c) => c.label === label);
      let box = null;
      for (const b of ['drawercase', 'openbox', 'basket', 'lidbox', 'testcase']) {
        box = await a.addFurniture(b, { onto: id, cell: cell.id }).catch(() => null);
        if (box) break;
      }
      const f = find(id), g = box && find(box);
      out.push({ type, id, name: f.name, box, boxName: g?.name, label, inRoom: m.fitsAt(f, getState().room),
        boxIn: !!g && g.restsOn === id && g.restsIn === cell.id });
    }
    return out;
  }, HOLDERS);
  for (const [screen, opts] of [['PC', { extraPresets: TESTCASE }], ['phone', { extraPresets: TESTCASE, mobile: true, colorScheme: 'dark' }]]) {
    const tap = screen === 'phone';
    const app3 = await launchApp({ seed: await sampleShaped('l'), ...opts });
    const p3 = app3.page;
    await settleScene(p3);
    await editMode(p3, { tap });
    const made = await fill(p3);
    check(`${screen}, L: a 下駄箱, a 洗面化粧台 and a パントリー収納 stand inside the shape, a box in a cell of each`,
      made.every((x) => x.inRoom && x.boxIn), made);
    for (const x of made) {
      check(`${screen}: ${x.name} opens`, await openIn(p3)(x.id));
      const b = await boxesNow(p3);
      check(`…この中の箱 1: ${x.boxName} in ${x.label}`, b.shown && b.title === 'この中の箱' && b.count === '1' && b.rows.length === 1
        && b.rows[0].id === x.box && b.rows[0].name === x.boxName && b.rows[0].place.startsWith(`${x.label} · `) && b.rows[0].kind, b);
      if (x.type === 'vanity') {
        check('…the 洗面化粧台\'s 部品 stands below この中の箱', await p3.evaluate(() => {
          const boxes = document.querySelector('.ed-furnview .ed-boxes');
          const parts = document.querySelector('.ed-furnview .ed-vanityparts');
          return !!parts && !parts.hidden && !!(boxes.compareDocumentPosition(parts) & Node.DOCUMENT_POSITION_FOLLOWING);
        }));
      }
      const row = p3.locator(`.ed-furnview [data-box="${x.box}"]`);
      if (tap) await row.tap();
      else await row.click();
      check('…its row opens the box', await until(p3, (id) => window.__shimai.editor.debugInfo().furnitureId === id, x.box));
      const k = await backNow(p3);
      check(`…← reads ${x.name}`, k?.text === x.name && k.label === `${x.name}に戻る`, k);
      if (tap) await p3.locator('.ed-back').tap();
      else await p3.click('.ed-back');
      check('…and comes back to it with the focus on that row', await onRow(p3, x.id, x.box));
    }
    await screenshot(p3, `editor-boxes-v8-${screen.toLowerCase()}`);
    await finish(app3);
    if (screen === 'phone') return app3;
    await app3.close();
  }
  return null;
}

// The too-big note in a room with a shape (SPEC §18, with Version 8's §17 note): a new piece or a 複製 that fits nowhere
// in the outline as it is turned says so by the room's shape, not by a width and depth the shape does not have; one
// quarter turn that fits it is named; the toast goes once the shape holds the piece. A room whose outline is a plain
// rectangle keeps Version 8's text. The room: an L of 240 × 300, its arms 100 cm wide (left) and 100 cm deep (back).
async function toobig() {
  const T0 = 1793368800000;
  const L = [['back', -120, -150], ['right', 120, -150], ['cl0001', 120, -50], ['cl0002', -20, -50], ['front', -20, 150], ['left', -120, 150]];
  const RECT = [['back', -120, -150], ['right', 120, -150], ['front', 120, 150], ['left', -120, 150]];
  const seedOf = (outline) => ({ rooms: { 'r-l': { name: 'L字の部屋', width: 240, depth: 300, height: 240, floor: 'oak', wall: '#e6e3dc', order: 0,
    outline: outline.map(([id, x, z]) => ({ id, x, z })), createdAt: T0, updatedAt: T0 } }, furniture: {}, items: {} });
  const SIZE = '。この部屋の形に収まらない大きさのため、壁からはみ出しています';
  const TURN = '。この向きではこの部屋の形に収まらないため、壁からはみ出しています。90°回すと収まります';
  const watch = (page) => page.evaluate(() => {
    window.__toastLog = [];
    new MutationObserver(() => {
      for (const n of document.querySelectorAll('#toast-root .toast-text')) {
        if (!window.__toastLog.includes(n.textContent)) window.__toastLog.push(n.textContent);
      }
    }).observe(document.getElementById('toast-root'), { childList: true, subtree: true, characterData: true });
  });
  // A piece that found no free floor adds its own note after this one.
  const CROWDED = '。空いている場所がないため、ほかの家具と重ねて置いています';
  const said = (page, text) => until(page, ([t, c]) => window.__toastLog.includes(t) || window.__toastLog.includes(t + c), [text, CROWDED], 5000);
  const log = (page) => page.evaluate(() => [...window.__toastLog]);
  const live = (page, text) => page.evaluate((t) => [...document.querySelectorAll('#toast-root .toast:not(.is-leaving) .toast-text')]
    .some((n) => n.textContent.startsWith(t)), text);
  const gone = (page, text) => until(page, (t) => ![...document.querySelectorAll('#toast-root .toast:not(.is-leaving) .toast-text')]
    .some((n) => n.textContent.startsWith(t)), text, 3000);
  const standing = (page, id) => page.evaluate((fid) => {
    const { getState, model } = window.__shimai;
    const s = getState();
    const f = s.furniture.find((x) => x.id === fid);
    const r = f && s.rooms.find((x) => x.id === f.roomId);
    return f && { type: f.type, name: f.name, rot: f.rotation, fits: model.fitsRoom(f, r),
      fitsTurned: model.fitsRoom({ ...f, rotation: (f.rotation + 90) % 360 }, r) };
  }, id);
  const dup = async (page) => {
    const n = await page.evaluate(() => window.__shimai.getState().furniture.length);
    await page.locator('.ed-furnview [data-act="duplicate"]').click();
    await until(page, (k) => window.__shimai.getState().furniture.length === k + 1, n);
    return page.evaluate(() => window.__shimai.getState().selection.furnitureId);
  };

  // PC, light.
  const app = await launchApp({ seed: seedOf(L) });
  const { page } = app;
  await settleScene(page);
  await editMode(page);
  await watch(page);
  const k = await addPreset(page, 'systemkitchen');
  const kf = await standing(page, k);
  check('L: a システムキッチン (255 × 65) does not fit as it is turned; a quarter turn fits it', kf && !kf.fits && kf.fitsTurned, kf);
  check('…its toast names the shape and the turn', await said(page, `「${kf?.name}」を追加しました${TURN}`), await log(page));
  const b = await addPreset(page, 'liftbed');
  const bf = await standing(page, b);
  check('a 跳ね上げ式ベッド (212 × 120) fits neither way round', bf && !bf.fits && !bf.fitsTurned, bf);
  const bText = `「${bf?.name}」を追加しました${SIZE}`;
  check('…its toast blames the size for this shape', await said(page, bText), await log(page));
  const b2 = await dup(page);
  const b2f = await standing(page, b2);
  check('複製 of it does not fit either', b2f?.type === 'liftbed' && !b2f.fits && !b2f.fitsTurned, b2f);
  const dText = `複製しました${SIZE}`;
  check('…and its toast says the same', await said(page, dText), await log(page));
  check('…a long toast, still up', await live(page, dText));
  check('no toast names a width and depth', !(await log(page)).some((x) => x.includes('部屋（横幅')), await log(page));
  const reshaped = await page.evaluate((o) => window.__shimai.actions.setRoomShape('r-l', o.map(([id, x, z]) => ({ id, x, z }))).then(() => true, (e) => String(e?.message || e)), RECT);
  check('the shape made a 240 × 300 rectangle: the toast goes', reshaped === true && await gone(page, dText), reshaped);
  const c = await addPreset(page, 'colorbox');
  check('a カラーボックス fits: today\'s toast', await said(page, `「${(await standing(page, c))?.name}」を追加しました`), await log(page));
  await screenshot(page, 'editor-toobig-desktop');
  await finish(app);
  await app.close();

  // A rectangle outline keeps Version 8's words (width and depth).
  const app2 = await launchApp({ seed: seedOf(RECT) });
  const p2 = app2.page;
  await settleScene(p2);
  await editMode(p2);
  await watch(p2);
  const k2 = await addPreset(p2, 'systemkitchen');
  const k2f = await standing(p2, k2);
  check('rectangle outline 240 × 300: Version 8\'s note with the size', await said(p2,
    `「${k2f?.name}」を追加しました。この向きでは部屋（横幅240cm・奥行き300cm）に収まらないため、壁からはみ出しています。90°回すと収まります`), await log(p2));
  // A piece that stands inside the shape gets no note, whatever the search for a spot of its own finds: a すのこベッド in
  // a triangle (the review of 2026-11-10).
  const TRI = [['a', -139, 170], ['b', 0, -170], ['c', 139, 170]];
  const tri = await p2.evaluate(async (o) => {
    const { actions: a, model: m, getState } = window.__shimai;
    for (const f of getState().furniture) await a.deleteFurniture(f.id);
    await a.setRoomShape('r-l', o.map(([id, x, z]) => ({ id, x, z })));
    const id = await a.addFurniture('slatbed');
    const f = getState().furniture.find((x) => x.id === id);
    await a.deleteFurniture(id);
    return { inside: m.fitsAt(f, getState().room), name: f.name };
  }, TRI).catch((e) => String(e?.message || e));
  check('triangle: a すのこベッド finds a spot inside it', tri?.inside === true, tri);
  const sb = await addPreset(p2, 'slatbed');
  const sbf = await standing(p2, sb);
  check('…added from the catalog it stands inside and its toast carries no note', await p2.evaluate((id) => {
    const s = window.__shimai.getState();
    return window.__shimai.model.fitsAt(s.furniture.find((x) => x.id === id), s.room);
  }, sb) && await said(p2, `「${sbf?.name}」を追加しました`) && !(await log(p2)).some((x) => x.includes(sbf?.name) && x.includes('はみ出し')), await log(p2));
  await finish(app2);
  await app2.close();

  // A 390 px phone, dark.
  const app3 = await launchApp({ seed: seedOf(L), mobile: true, colorScheme: 'dark' });
  const p3 = app3.page;
  await settleScene(p3);
  await editMode(p3, { tap: true });
  await watch(p3);
  const b3 = await addPreset(p3, 'liftbed', { tap: true });
  const b3f = await standing(p3, b3);
  const t3 = `「${b3f?.name}」を追加しました${SIZE}`;
  check('phone: the 跳ね上げ式ベッド\'s toast blames the size for this shape', await said(p3, t3), await log(p3));
  const box = await p3.evaluate((t) => {
    const n = [...document.querySelectorAll('#toast-root .toast')].find((x) => x.querySelector('.toast-text')?.textContent.startsWith(t));
    const r = n?.getBoundingClientRect();
    return r ? { left: r.left, right: r.right, vw: innerWidth } : null;
  }, t3);
  check('…inside the screen', !!box && box.left >= 0 && box.right <= box.vw, box);
  await screenshot(p3, 'editor-toobig-phone');
  await finish(app3);
  return app3;
}

// ------------------------------------------------------------------------------------------- doors and windows

const openingsOf = (page) => page.evaluate(() => JSON.parse(JSON.stringify(window.__shimai.getState().room?.openings ?? [])));
const waitOpenings = (page, fn, timeout = 10000) => until(page, (src) => {
  // eslint-disable-next-line no-new-func
  return !!new Function('o', `return (${src})(o);`)(window.__shimai.getState().room?.openings ?? []);
}, fn.toString(), timeout);
// The ドア・窓 part of the picked wall's panel as it reads.
const openPanel = (page) => page.evaluate(() => {
  const sec = document.querySelector('.ed-shapeview .ed-shape-wall .ed-open');
  const shown = (n) => !!n && !n.closest('[hidden]') && n.getClientRects().length > 0;
  if (!shown(sec)) return null;
  const edit = sec.querySelector('.ed-open-edit');
  const pressed = (name) => [...sec.querySelectorAll(`.ed-seg[aria-label="${name}"] [aria-pressed="true"]`)].filter(shown).map((b) => b.textContent).join('|');
  return {
    title: sec.querySelector('.ed-open-title')?.textContent ?? '',
    none: shown(sec.querySelector('.ed-open-none')) ? sec.querySelector('.ed-open-none').textContent : '',
    rows: [...sec.querySelectorAll('.ed-open-row')].filter(shown).map((b) => `${b.children[0].textContent} / ${b.children[1].textContent}${b.getAttribute('aria-expanded') === 'true' ? ' *' : ''}`),
    edit: shown(edit) ? edit.querySelector('.ed-open-name').textContent : null,
    fields: shown(edit) ? [...edit.querySelectorAll('.ed-field')].filter(shown).map((f) => f.querySelector('.ed-label').firstChild.textContent) : [],
    swing: pressed('開く向き'), hinge: pressed('吊元（ちょうつがいの側）'),
    remove: shown(edit) ? edit.querySelector('[data-act="remove-opening"]').textContent.trim() : null,
    adds: [...sec.querySelectorAll('[data-add-opening]')].filter(shown).map((b) => b.textContent.trim()),
    msg: shown(sec.querySelector('.ed-open-msg')) ? sec.querySelector('.ed-open-msg').textContent : '',
  };
});
// The doors and windows drawn in the figure: kind, picked or not, and the parts of each.
const planOpenings = (page) => page.evaluate(() => [...document.querySelectorAll('.ed-shapeview .ed-plan-opening')].map((g) => ({
  id: g.dataset.opening, kind: g.dataset.kind, picked: g.classList.contains('is-picked'),
  parts: [...new Set([...g.children].map((n) => n.getAttribute('class').replace('ed-plan-', '')))].sort().join(','),
})));
const OFFSET = '左からの距離（cm）', WIDTH = '幅（cm）', HEIGHT = '高さ（cm）', SILL = '床からの高さ（cm）';

// ドア・窓 (design 2026-11-12): the picked wall's panel lists its doors and windows and adds one of five kinds; the
// picked one's distance, size, 開く向き and 吊元, with refusals on the field; the figure's symbols and the 3D view follow;
// a piece in a door's swing is told in the furniture view; the room view counts them; a shape that has no place for one
// asks first; Esc one step at a time; a reload; and the panel on a phone.
async function openings() {
  const app = await launchApp();
  const { page } = app;
  await settleScene(page);
  check('edit mode', await editMode(page));
  check('a room without doors or windows: no count in the room view', await page.locator('.ed-roomview .ed-shape-openings').isHidden());
  check('形を直す', await openShape(page));
  await wallAt(page, 1).click();
  let p = await openPanel(page);
  check('壁1: ドア・窓, none yet, and the ten kinds to add', p?.title === 'ドア・窓' && p.none === 'この壁にドアや窓はありません。'
    && p.rows.length === 0 && p.edit === null && p.adds.join('|') === '片開き戸|両開き戸|親子ドア|折れ戸|片引き戸|引き違い戸|引き込み戸|腰窓|掃き出し窓|小窓', p);

  // a door in the middle of the wall
  await page.locator('.ed-shapeview [data-add-opening="door"]').click();
  check('開き戸 → saved in the middle of the wall: 80 × 200, 内開き, 左吊元', await waitOpenings(page, (o) => o.length === 1));
  let list = await openingsOf(page);
  const door = list[0];
  check('…as { kind door, wall back, offset 140, width 80, height 200, sill 0, swing in, hinge left }', door.kind === 'door' && door.wall === 'back'
    && door.offset === 140 && door.width === 80 && door.height === 200 && door.sill === 0 && door.swing === 'in' && door.hinge === 'left'
    && /^o[a-z0-9]{5}$/.test(door.id), door);
  await until(page, () => document.querySelectorAll('.ed-shapeview .ed-open-row').length === 1);
  p = await openPanel(page);
  check('…listed and picked: 開き戸（内開き・左吊元） / 左から140cm · 幅80cm', p.rows.join('|') === '片開き戸（内開き・左吊元） / 左から140cm · 幅80cm *' && p.none === '', p);
  check('…its fields: 左からの距離, 幅, 高さ (no 床からの高さ), 開く向き 内開き, 吊元 左, このドアを消す', p.edit === '片開き戸'
    && p.fields.join('|') === 'ドアの種類|動かす|左からの距離|幅|高さ|開く向き|吊元（ちょうつがいの側）' && p.swing === '内開き' && p.hinge === '左' && p.remove === 'このドアを消す', p);
  check('…the focus is on its row', await page.evaluate(() => document.activeElement?.classList.contains('ed-open-row')));
  check('…values 140, 80, 200', await shapeField(page, OFFSET).inputValue() === '140' && await shapeField(page, WIDTH).inputValue() === '80'
    && await shapeField(page, HEIGHT).inputValue() === '200');
  let plan = await planOpenings(page);
  check('…the figure draws it picked: a gap, jambs, the leaf and its arc', plan.length === 1 && plan[0].kind === 'door' && plan[0].picked
    && plan[0].parts === 'arc,gap,jamb,leaf', plan);
  check('…and the 3D view has it', await until(page, () => window.__shimai.scene.debugOpenings().list.length === 1));
  await screenshot(page, 'editor-openings-door');

  // its fields
  await type(shapeField(page, OFFSET), '270');
  check('左からの距離 270 → saved', await waitOpenings(page, (o) => o[0]?.offset === 270));
  check('…the row reads 左から270cm', await until(page, () => document.querySelector('.ed-open-rowsub')?.textContent === '左から270cm · 幅80cm'));
  await type(shapeField(page, OFFSET), '300');
  check('左からの距離 300 (past the end of the wall) → said on the field, nothing saved',
    await errorOf(shapeField(page, OFFSET)) === '壁からはみ出します。壁の端から5cm以上あけてください' && (await openingsOf(page))[0].offset === 270,
    await errorOf(shapeField(page, OFFSET)));
  await shapeField(page, OFFSET).press('Escape');
  check('…Esc puts 270 back', await shapeField(page, OFFSET).inputValue() === '270' && await errorOf(shapeField(page, OFFSET)) === '');
  await type(shapeField(page, WIDTH), '20');
  check('幅 20 → 幅は30〜400cmの範囲で入力してください', await errorOf(shapeField(page, WIDTH)) === '幅は30〜400cmの範囲で入力してください');
  await shapeField(page, WIDTH).press('Escape');
  await type(shapeField(page, HEIGHT), '250');
  check('高さ 250 (the ceiling is 240) → 天井より高くなります。高さを小さくしてください (a door has no 床からの高さ)',
    await errorOf(shapeField(page, HEIGHT)) === '天井より高くなります。高さを小さくしてください', await errorOf(shapeField(page, HEIGHT)));
  await shapeField(page, HEIGHT).press('Escape');
  await type(shapeField(page, OFFSET), 'あ');
  check('a word → 数字で入力してください', await errorOf(shapeField(page, OFFSET)) === '数字で入力してください');
  await shapeField(page, OFFSET).press('Escape');
  await page.locator('.ed-shapeview .ed-seg[aria-label="開く向き"] [data-value="out"]').click();
  check('外開き → saved, the row reads 外開き', await waitOpenings(page, (o) => o[0]?.swing === 'out')
    && await until(page, () => document.querySelector('.ed-open-rowname')?.textContent === '片開き戸（外開き・左吊元）'));
  check('…the figure draws the door opening out small (12 px), inside the figure', await page.evaluate(() => {
    const stage = document.querySelector('.ed-shapeview .ed-plan-stage').getBoundingClientRect();
    const g = document.querySelector('.ed-shapeview .ed-plan-opening.is-door');
    const boxes = [g.querySelector('.ed-plan-arc'), g.querySelector('.ed-plan-leaf')].map((n) => n.getBoundingClientRect());
    const inside = boxes.every((b) => b.top >= stage.top - 0.5 && b.bottom <= stage.bottom + 0.5 && b.left >= stage.left - 0.5 && b.right <= stage.right + 0.5);
    return inside && boxes[1].height >= 6 && boxes[1].height <= 14.5 ? true : JSON.stringify({ inside, leaf: boxes[1].height, arc: [boxes[0].width, boxes[0].height] });
  }) === true);
  check('…the 3D view shows no floor fan for it', await until(page, () => window.__shimai.scene.debugOpenings().swings === 0));
  await page.locator('.ed-shapeview .ed-seg[aria-label="開く向き"] [data-value="in"]').click();
  await page.locator('.ed-shapeview .ed-seg[aria-label="吊元（ちょうつがいの側）"] [data-value="right"]').click();
  check('内開き and 吊元 右 → saved', await waitOpenings(page, (o) => o[0]?.swing === 'in' && o[0]?.hinge === 'right')
    && await until(page, () => document.querySelector('.ed-open-rowname')?.textContent === '片開き戸（内開き・右吊元）'));
  check('…a floor fan in the 3D view, shown in edit mode', await until(page, () => {
    const o = window.__shimai.scene.debugOpenings();
    return o.swings === 1 && o.swingsShown;
  }));

  // a window beside it
  await page.locator('.ed-shapeview [data-add-opening="window"]').click();
  check('腰窓 → saved where the wall has room: 165 × 110, 90 above the floor', await waitOpenings(page, (o) => o.length === 2));
  list = await openingsOf(page);
  const win = list[1];
  check('…as { kind window, offset 97.5, width 165, height 110, sill 90 } with no swing or hinge', win.kind === 'window' && win.offset === 97.5
    && win.width === 165 && win.height === 110 && win.sill === 90 && !('swing' in win) && !('hinge' in win), win);
  await until(page, () => document.querySelectorAll('.ed-shapeview .ed-open-row').length === 2);
  p = await openPanel(page);
  check('…listed from the left, the window picked: 腰窓 / 左から97.5cm · 幅165cm, then the door',
    p.rows.join('|') === '腰窓（引き違い） / 左から97.5cm · 幅165cm *|片開き戸（内開き・右吊元） / 左から270cm · 幅80cm', p.rows);
  check('…its fields: 左からの距離, 幅, 高さ, 床からの高さ, この窓を消す', p.edit === '腰窓' && p.fields.join('|') === '窓の種類|動かす|左からの距離|幅|高さ|床からの高さ|開け方'
    && p.remove === 'この窓を消す' && await shapeField(page, SILL).inputValue() === '90', p);
  plan = await planOpenings(page);
  check('…the figure draws both, the window picked with its pane', plan.length === 2
    && plan.find((x) => x.kind === 'window')?.picked && plan.find((x) => x.kind === 'window')?.parts === 'gap,jamb,pane'
    && !plan.find((x) => x.kind === 'door')?.picked, plan);
  await type(shapeField(page, OFFSET), '150');
  check('左からの距離 150 (onto the door) → ほかのドア・窓と重なります', await errorOf(shapeField(page, OFFSET)) === 'ほかのドア・窓と重なります');
  await shapeField(page, OFFSET).press('Escape');
  await type(shapeField(page, SILL), '140');
  check('床からの高さ 140 (110 high under a 240 ceiling) → 天井より高くなります…',
    await errorOf(shapeField(page, SILL)) === '天井より高くなります。高さか床からの高さを小さくしてください');
  await shapeField(page, SILL).press('Escape');
  await type(shapeField(page, SILL), '100');
  check('床からの高さ 100 → saved', await waitOpenings(page, (o) => o[1]?.sill === 100));
  await screenshot(page, 'editor-openings-window');

  // another wall has its own list
  await wallAt(page, 2).click();
  p = await openPanel(page);
  check('壁2 has none of them', p.rows.length === 0 && p.none !== '' && p.edit === null, p);
  await wallAt(page, 1).click();
  p = await openPanel(page);
  check('壁1 again: both listed, none picked', p.rows.length === 2 && !p.rows.some((r) => r.endsWith('*')) && p.edit === null, p);

  // Esc: the picked one, the wall, then the room view
  await page.locator('.ed-shapeview .ed-open-row').nth(1).click();
  check('the door\'s row opens its fields', (await openPanel(page)).edit === '片開き戸');
  await shapeField(page, WIDTH).focus();
  await page.keyboard.press('Escape'); // (a clean field lets go of the focus)
  await page.keyboard.press('Escape');
  p = await openPanel(page);
  check('Esc closes its fields, the wall stays picked', p?.edit === null && (await shapeNow(page)).panel === 'wall', p);
  await page.keyboard.press('Escape');
  check('Esc again lets the wall go', (await shapeNow(page)).panel === null);
  await page.keyboard.press('Escape');
  check('…and once more: the room view, which reads ドア1・窓1', await viewIs(page, 'room')
    && await page.locator('.ed-roomview .ed-shape-openings').textContent() === 'ドア1・窓1');

  // the piece in the door's swing
  check('the カラーボックス stands where the door opens', await pick(page, 'f-colorbox'));
  const swing = page.locator('.ed-furnview .ed-warn[data-note="swing"]');
  check('…the furniture view says ドアの開く範囲に入っています。ドアが家具に当たります。', await swing.isVisible()
    && (await swing.textContent()) === 'ドアの開く範囲に入っています。ドアが家具に当たります。', await swing.textContent());
  check('…and no overlap note', await page.locator('.ed-furnview .ed-warn:not([data-note])').isHidden());
  check('…the 3D view tints it', await until(page, () => window.__shimai.scene.debugInfo().selectedOverlap === true));
  await page.evaluate((id) => window.__shimai.actions.updateOpening('sample-room', id, { hinge: 'left' }), door.id);
  check('the door hung on the other side: the note goes, the tint too', await until(page, () =>
    document.querySelector('.ed-furnview .ed-warn[data-note="swing"]').hidden && window.__shimai.scene.debugInfo().selectedOverlap === false));

  // a reload keeps them; one is taken away
  await reload(page);
  await settleScene(page);
  check('after a reload: both stored', (await openingsOf(page)).length === 2);
  check('edit mode, 形を直す, 壁1', await editMode(page) && await openShape(page));
  await wallAt(page, 1).click();
  await page.locator('.ed-shapeview .ed-open-row').nth(0).click();
  await page.locator('.ed-shapeview [data-act="remove-opening"]').click();
  check('この窓を消す → 腰窓を消しました, one left', await toastShown(page, '腰窓を消しました') && await waitOpenings(page, (o) => o.length === 1 && o[0].kind === 'door'));
  p = await openPanel(page);
  check('…the list has the door only, nothing picked, the focus on the wall\'s button', p.rows.join('|') === '片開き戸（内開き・左吊元） / 左から270cm · 幅80cm'
    && p.edit === null && await page.evaluate(() => document.activeElement?.matches('.ed-plan button[data-wall]')), p);

  // a wall made shorter: the pieces by the right wall are asked about as before, the door is not (it moves in with the wall)
  await type(shapeField(page, LENGTH), '300');
  const dl = await dialog(page);
  check('壁1 300 long asks about the pieces only', dl?.title === '部屋の形を変えますか？' && dl.text.endsWith('が新しい壁からはみ出すため、部屋の内側へ動かします。')
    && !dl.text.includes('なくなります'), dl);
  check('…形を変える: the door (270…350) moves in to 215', await answer(page, '形を変える') && await waitOpenings(page, (o) => o[0]?.offset === 215),
    await openingsOf(page));
  check('…the row reads 左から215cm', await until(page, () => document.querySelector('.ed-open-rowsub')?.textContent === '左から215cm · 幅80cm'));
  await finish(app);
  await app.close();

  // A shape with no place for one asks first (an L whose notch wall has a sliding door; the notch's corner taken away).
  const seed = await sampleShaped('l');
  seed.rooms['sample-room'].openings = [{ id: 'oslide', kind: 'slide', wall: 'cl0002', offset: 10, width: 90, height: 200, sill: 0 }];
  const app2 = await launchApp({ seed });
  const page2 = app2.page;
  await settleScene(page2);
  check('L: edit mode, 形を直す', await editMode(page2) && await openShape(page2));
  check('L: the figure draws the sliding door: a gap, jambs and two leaves', await planOpenings(page2).then((l) => l.length === 1 && l[0].kind === 'slide'
    && l[0].parts === 'gap,jamb,leaf' && !l[0].picked), await planOpenings(page2));
  await cornerAt(page2, 4).click();
  await page2.locator('.ed-shapeview [data-act="remove-corner"]').click();
  let d = await dialog(page2);
  check('L: 角4 taken away asks: 「引き戸」が新しい壁に入らないため、なくなります。', d?.title === '部屋の形を変えますか？'
    && d.text === '「引き違い戸」が新しい壁に入らないため、なくなります。' && d.buttons.join('|') === 'やめる|形を変える', d);
  check('L: やめる keeps the shape and the door', await answer(page2, 'やめる') && (await outlineOf(page2)).length === 6 && (await openingsOf(page2)).length === 1);
  await cornerAt(page2, 4).click();
  await page2.locator('.ed-shapeview [data-act="remove-corner"]').click();
  d = await dialog(page2);
  check('L: asked again; 形を変える saves the shape without the door', !!d && await answer(page2, '形を変える')
    && await until(page2, () => window.__shimai.getState().room.outline.length === 5 && !(window.__shimai.getState().room.openings?.length)),
  { outline: await outlineOf(page2), openings: await openingsOf(page2) });
  check('L: the figure draws none', (await planOpenings(page2)).length === 0);
  await finish(app2);
  await app2.close();

  // On a phone: the panel's buttons are 44 px, nothing scrolls sideways.
  const seed3 = structuredClone(await loadSample());
  seed3.rooms['sample-room'].openings = [
    { id: 'odoor1', kind: 'door', wall: 'back', offset: 270, width: 80, height: 200, sill: 0, swing: 'in', hinge: 'left' },
    { id: 'owin01', kind: 'window', wall: 'back', offset: 97.5, width: 165, height: 110, sill: 90 },
  ];
  for (const scheme of ['light', 'dark']) {
    const app3 = await launchApp({ mobile: true, colorScheme: scheme, seed: seed3 });
    const page3 = app3.page;
    try {
      await settleScene(page3);
      check(`phone ${scheme}: edit mode by tap`, await editMode(page3, { tap: true }));
      await page3.evaluate(() => window.__shimai.ui.setSheet?.('full'));
      await sleep(500);
      check(`phone ${scheme}: 形を直す by tap`, await openShape(page3, { tap: true }));
      await sleep(400);
      await wallAt(page3, 1).tap();
      const row = page3.locator('.ed-shapeview .ed-open-row').nth(1);
      await row.scrollIntoViewIfNeeded();
      await row.tap();
      check(`phone ${scheme}: the door's fields open`, await until(page3, () => !document.querySelector('.ed-open-edit').hidden));
      const lay = await page3.evaluate(() => {
        const visible = (el) => !el.closest('[hidden]') && el.getClientRects().length > 0;
        const small = [];
        for (const el of document.querySelectorAll('.ed-shape-wall button, .ed-shape-wall input')) {
          if (!visible(el)) continue;
          const r = el.getBoundingClientRect();
          if (r.height < 43.5 || r.width < 43.5) small.push(`${el.getAttribute('aria-label') || el.textContent.trim()} ${Math.round(r.width)}×${Math.round(r.height)}`);
        }
        const panel = document.querySelector('.editor-root'), doc = document.scrollingElement;
        return { small, sideways: Math.max(doc.scrollWidth - doc.clientWidth, panel.scrollWidth - panel.clientWidth),
          fonts: [...document.querySelectorAll('.ed-shape-wall .ed-input')].filter(visible).map((el) => parseFloat(getComputedStyle(el).fontSize)) };
      });
      check(`phone ${scheme}: every button and field of the panel is 44 px, 16 px text in the fields, nothing sideways`,
        lay.small.length === 0 && lay.sideways === 0 && lay.fonts.length >= 5 && // (4 of the door, 天井の高さ, and more below)
        lay.fonts.every((f) => f >= 16), lay);
      await page3.locator('.ed-shapeview .ed-open').scrollIntoViewIfNeeded();
      await screenshot(page3, `editor-openings-phone-${scheme}`);
      await page3.locator('.ed-shapeview .ed-plan').scrollIntoViewIfNeeded();
      await screenshot(page3, `editor-openings-phone-plan-${scheme}`);
      await finish(app3);
    } finally {
      await app3.close();
    }
  }

  // A ceiling made lower than a door and a window, a corner put into the wall the door stands in the middle of, and
  // the picked door taken away on another page (the findings of the review, 2026-11-12).
  const seed4 = structuredClone(await loadSample());
  seed4.rooms['sample-room'].openings = [
    { id: 'odoor1', kind: 'door', wall: 'back', offset: 140, width: 80, height: 200, sill: 0, swing: 'in', hinge: 'left' },
    { id: 'osmall', kind: 'smallWindow', wall: 'left', offset: 100, width: 60, height: 60, sill: 150 },
  ];
  const app4 = await launchApp({ seed: seed4 });
  const page4 = app4.page;
  try {
    await settleScene(page4);
    check('low: edit mode, the room view counts ドア1・窓1', await editMode(page4)
      && await until(page4, () => document.querySelector('.ed-roomview .ed-shape-openings')?.textContent.includes('ドア1・窓1')));
    await editPart(page4, 'room');
    const ceil = roomField(page4, '天井の高さ（cm）');
    await type(ceil, '170');
    check('low: 天井の高さ 170 is saved, the list of doors and windows is not touched',
      await until(page4, () => window.__shimai.getState().room.height === 170, null, 10000) && (await openingsOf(page4)).length === 2, await openingsOf(page4));
    const note = await ceil.evaluate((el) => document.getElementById(`${el.id}-msg`)?.textContent ?? '');
    check('low: the field says the door is shown up to the ceiling and one window is not shown',
      note.includes('天井より高いドア・窓は、天井までを表示します。') && note.includes('ドア・窓1個は天井より上になるため、表示されません（天井を高くすると戻ります）。'), note);
    check('low: the room view counts ドア1 now, the 3D view shows one', await until(page4, () => document.querySelector('.ed-roomview .ed-shape-openings')?.textContent.includes('ドア1')
      && !document.querySelector('.ed-roomview .ed-shape-openings').textContent.includes('窓')) && await until(page4, () => window.__shimai.scene.debugOpenings().list.length === 1));
    check('low: 形を直す, 壁1', await openShape(page4));
    await wallAt(page4, 1).click();
    await page4.locator('.ed-shapeview .ed-open-row').first().click();
    let q = await openPanel(page4);
    check('low: the door cut by the ceiling is listed and opens', q.rows.join('|') === '片開き戸（内開き・左吊元） / 左から140cm · 幅80cm *' && q.edit === '片開き戸', q);
    check('low: the row says it is open (aria-expanded)', await page4.locator('.ed-shapeview .ed-open-row').first().getAttribute('aria-expanded') === 'true'
      && await page4.locator('.ed-shapeview .ed-open-row').first().getAttribute('aria-pressed') === null);
    await page4.locator('.ed-shapeview .ed-seg[aria-label="吊元（ちょうつがいの側）"] button[data-value="right"]').click();
    check('low: 吊元 右 is saved though the door is higher than the ceiling', await waitOpenings(page4, (o) => o[0]?.hinge === 'right' && o.length === 2), await openingsOf(page4));
    q = await openPanel(page4);
    check('low: …with no refusal', q.msg === '' && q.hinge === '右', q);
    await type(shapeField(page4, OFFSET), '150');
    check('low: 左からの距離 150 is saved, the window the ceiling hides stays in the data', await waitOpenings(page4, (o) => o[0]?.offset === 150 && o[1]?.id === 'osmall'), await openingsOf(page4));
    const hei = shapeField(page4, HEIGHT);
    await type(hei, '210');
    check('low: a higher door is refused in words that fit a door', await errorOf(hei) === '天井より高くなります。高さを小さくしてください', await errorOf(hei));
    await hei.press('Escape');
    check('low: the refusal of a segment shows right under the fields, above この壁に足す', await page4.evaluate(() => {
      const sec = document.querySelector('.ed-shapeview .ed-open');
      const kids = [...sec.children];
      return kids.indexOf(sec.querySelector('.ed-open-msg')) === kids.indexOf(sec.querySelector('.ed-open-edit')) + 1;
    }));
    await type(shapeField(page4, OFFSET), '140');
    await waitOpenings(page4, (o) => o[0]?.offset === 140);

    // 角を足す: the door stands over the wall's middle (140…220 of 360), so the corner goes beside it, into 30…135
    await page4.locator('.ed-shapeview [data-act="add-corner"]').click();
    check('low: 角を足す asks nothing', await dialog(page4) === null);
    check('low: …the corner is at 82.5 cm, the door stays where it is (on the new wall, 57.5 from its corner)',
      await until(page4, () => {
        const r = window.__shimai.getState().room;
        const o = r.openings?.[0];
        return r.outline?.length === 5 && Math.abs(r.outline[1].x - (-97.5)) < 1e-6 && o?.wall === r.outline[1].id && Math.abs(o.offset - 57.5) < 1e-6 && r.openings.length === 2;
      }, null, 10000), { outline: await outlineOf(page4), openings: await openingsOf(page4) });

    // the picked door taken away elsewhere: the focus goes to the wall's button
    await wallAt(page4, 2).click();
    await page4.locator('.ed-shapeview .ed-open-row').first().click();
    await shapeField(page4, WIDTH).focus();
    check('low: the door\'s 幅 has the focus', await page4.evaluate(() => !!document.activeElement?.closest('.ed-open-edit')));
    await page4.evaluate(() => window.__shimai.actions.removeOpening('sample-room', 'odoor1'));
    check('low: the door taken away elsewhere: its fields close and the focus is on the wall\'s button', await until(page4, () =>
      document.querySelector('.ed-open-edit').hidden && document.activeElement?.matches('.ed-plan button[data-wall]')),
    await page4.evaluate(() => document.activeElement?.outerHTML.slice(0, 120)));
    q = await openPanel(page4);
    check('low: …the wall has none now', q.none === 'この壁にドアや窓はありません。' && q.rows.length === 0, q);
    await finish(app4);
  } finally {
    await app4.close();
  }
  return null;
}

// ------------------------------------------------------------------ 壁を押し出す・角を斜めに切る (design 2026-11-15)

const knobAt = async (page, key) => {
  const r = await page.locator(`.ed-shapeview .ed-plan [data-knob="${key}"]`).boundingBox();
  return r ? { x: r.x + r.width / 2, y: r.y + r.height / 2 } : null;
};
const editNow = (page) => page.evaluate(() => {
  const v = document.querySelector('.ed-shapeview');
  const shown = (n) => !!n && !n.closest('[hidden]') && n.getClientRects().length > 0;
  return {
    push: shown(v.querySelector('.ed-shape-push')), cut: shown(v.querySelector('.ed-shape-cut')),
    knobs: [...v.querySelectorAll('.ed-plan [data-knob]')].map((b) => b.dataset.knob).join(','),
    ghost: !!v.querySelector('.ed-plan-ghost')?.getAttribute('points'),
    applyOff: [...v.querySelectorAll('[data-act$="-apply"]')].filter(shown).map((b) => b.getAttribute('aria-disabled') === 'true')[0] ?? null,
    msg: [...v.querySelectorAll('.ed-shape-msg')].filter(shown).map((n) => n.textContent).join(''),
  };
});
const areaOf = (o) => { let s = 0; o.forEach((a, i) => { const b = o[(i + 1) % o.length]; s += a.x * b.z - b.x * a.z; }); return s / 2; };

async function pushcut() {
  const app = await launchApp();
  const { page } = app;
  await settleScene(page);
  check('edit mode', await editMode(page));
  check('形を直す opens the shape view', await openShape(page));
  const w0 = await writes(page);

  // 1. A wall picked: 壁を押し出す with its middle third, five knobs, nothing to save yet.
  await wallAt(page, 1).click();
  const e1 = await editNow(page);
  check('壁1: 壁を押し出す, knobs w1 w2 p e1 e2, この形にする off', e1.push && !e1.cut && e1.knobs === 'w1,w2,p,e1,e2' && e1.applyOff === true && !e1.ghost, e1);
  check('…壁の始まりから 120, 幅 120, ① 0, ② 0', await shapeField(page, '壁の始まりから（cm）').inputValue() === '120'
    && await shapeField(page, '押し出す幅（cm）').inputValue() === '120' && await shapeField(page, '①側の出す長さ（cm）').inputValue() === '0'
    && await shapeField(page, '②側の出す長さ（cm）').inputValue() === '0');

  // 2. ② dragged out (up the figure for the back wall): a slanted part, shown over the room as it is, not saved.
  const k2 = await knobAt(page, 'e2');
  await page.mouse.move(k2.x, k2.y);
  await page.mouse.down();
  await page.mouse.move(k2.x, k2.y - 25, { steps: 6 });
  await page.mouse.move(k2.x, k2.y - 50, { steps: 6 });
  await page.mouse.up();
  const d2 = Number(await shapeField(page, '②側の出す長さ（cm）').inputValue());
  const e2 = await editNow(page);
  check('…② only: ② > 0, ① 0, a multiple of 5', d2 > 0 && d2 % 5 === 0 && await shapeField(page, '①側の出す長さ（cm）').inputValue() === '0', d2);
  check('…the room as it is stays as a dashed line, この形にする on, nothing saved', e2.ghost && e2.applyOff === false
    && await writes(page) === w0 && (await outlineOf(page)) === null, e2);
  await screenshot(page, 'editor-pushcut-slant');

  // 3. Another wall tapped while it waits: the change stays and says what to do.
  await wallAt(page, 3).click({ force: true });
  const e3 = await editNow(page);
  check('another wall while it waits: 「この形にする」か「やめる」', e3.msg === '形を変えている途中です。「この形にする」か「やめる」を押してください。'
    && (await shapeNow(page)).panelTitle === '壁1', e3);
  await page.locator('.ed-shapeview [data-act="add-corner"]').click();
  check('…角を足す waits too: nothing saved, the same message', (await editNow(page)).msg === e3.msg
    && await writes(page) === w0 && (await outlineOf(page)) === null);

  // 4. この形にする: saved; the back wall gets a slanted bump.
  await page.locator('.ed-shapeview [data-act="push-apply"]').click();
  const slant = pts([[-180, -135], [-60, -135], [60, -135 - d2], [60, -135], [180, -135], [180, 135], [-180, 135]]);
  check('この形にする saves the slanted bump (7 corners)', await waitOutline(page, slant), await outlineOf(page));
  check('…the pick is let go', (await shapeNow(page)).panel === null);

  // 5. A corner cut by typing ① only: both sides alike.
  await page.locator('.ed-shapeview .ed-plan button[data-corner="right"]').click();
  const c1 = await editNow(page);
  check('角 right: 角を斜めに切る, one knob', c1.cut && !c1.push && c1.knobs === 'c' && c1.applyOff === true, c1);
  await type(shapeField(page, '①側の長さ（cm）'), '60');
  check('…① 60 makes ② 60 too', await shapeField(page, '②側の長さ（cm）').inputValue() === '60');
  await page.locator('.ed-shapeview [data-act="cut-apply"]').click();
  const cut = pts([[-180, -135], [-60, -135], [60, -135 - d2], [60, -135], [120, -135], [180, -75], [180, 135], [-180, 135]]);
  check('…この形にする cuts the corner on a slant', await waitOutline(page, cut), await outlineOf(page));
  check('…the wall after it keeps its id', (await outlineOf(page)).find((c) => c.x === 180 && c.z === -75)?.id === 'right');

  // 6. The cut knob dragged in, then やめる: nothing changes.
  await page.locator('.ed-shapeview .ed-plan button[data-corner="left"]').click();
  const kc = await knobAt(page, 'c');
  await page.mouse.move(kc.x, kc.y);
  await page.mouse.down();
  await page.mouse.move(kc.x + 30, kc.y - 30, { steps: 8 });
  await page.mouse.up();
  const c6 = await editNow(page);
  check('the cut knob dragged inward: both sides alike, shown', c6.ghost
    && await shapeField(page, '①側の長さ（cm）').inputValue() === await shapeField(page, '②側の長さ（cm）').inputValue()
    && Number(await shapeField(page, '①側の長さ（cm）').inputValue()) > 0, c6);
  await page.locator('.ed-shapeview [data-act="cut-cancel"]').click();
  const c7 = await editNow(page);
  check('…やめる: the change goes, the corner stays picked', !c7.ghost && c7.cut && await shapeField(page, '①側の長さ（cm）').inputValue() === '0', c7);
  check('…and nothing was saved', await waitOutline(page, cut));

  // 7. A push that cannot be: the reason, この形にする off. Esc lets it go.
  await page.locator('.ed-shapeview .ed-plan button[data-wall="front"]').click();
  await type(shapeField(page, '壁の始まりから（cm）'), '0');
  await type(shapeField(page, '押し出す幅（cm）'), '360');
  await type(shapeField(page, '①側の出す長さ（cm）'), '-400');
  await type(shapeField(page, '②側の出す長さ（cm）'), '-400');
  const e7 = await editNow(page);
  check('pushed in past the back wall: the reason, この形にする off', e7.msg === 'この長さにすると、壁が短くなりすぎるか交差するため、できません。' && e7.applyOff === true, e7);
  await page.locator('.ed-shapeview .ed-plan').focus();
  await page.keyboard.press('Escape');
  check('…Esc: the change goes, 壁 stays picked', await poll(async () => {
    const e = await editNow(page);
    return e.msg === '' && e.push && await shapeField(page, '①側の出す長さ（cm）').inputValue() === '0';
  }), await editNow(page));

  // 8. The whole front wall in by 30: a smaller room, no extra corners; the furniture in the way is asked about first.
  check('…Esc set the part back to the middle third', await shapeField(page, '壁の始まりから（cm）').inputValue() === '120');
  await type(shapeField(page, '壁の始まりから（cm）'), '0');
  await type(shapeField(page, '押し出す幅（cm）'), '360');
  await type(shapeField(page, '①側の出す長さ（cm）'), '-30');
  await type(shapeField(page, '②側の出す長さ（cm）'), '-30');
  await page.locator('.ed-shapeview [data-act="push-apply"]').click();
  const ask = await dialog(page);
  check('…furniture that would stick out is asked about as for every shape edit', ask?.title === '部屋の形を変えますか？', ask);
  if (ask) await answer(page, '形を変える');
  const smaller = pts([[-180, -135], [-60, -135], [60, -135 - d2], [60, -135], [120, -135], [180, -75], [180, 105], [-180, 105]]);
  check('the whole wall in by 30 keeps 8 corners', await waitOutline(page, smaller), await outlineOf(page));

  // 9. After a reload the room keeps it.
  await reload(page);
  check('after a reload the shape is kept', sameCorners(await outlineOf(page), smaller), await outlineOf(page));
  check('…and its area is the sum of the edits', Math.abs(areaOf(await outlineOf(page)) - (360 * 240 + (120 * d2) / 2 - 1800)) < 0.01);
  await finish(app);
  return app;
}

async function pushcutphone() {
  const app = await launchApp({ mobile: true, colorScheme: 'dark' });
  const { page } = app;
  await settleScene(page);
  check('edit mode', await editMode(page, { tap: true }));
  check('形を直す opens the shape view', await openShape(page, { tap: true }));
  await wallAt(page, 1).tap();
  const p1 = await editNow(page);
  check('phone: 壁1 shows 壁を押し出す and its knobs', p1.push && p1.knobs === 'w1,w2,p,e1,e2', p1);
  const kp = await knobAt(page, 'p');
  await touchDrag(page, kp, { x: kp.x, y: kp.y - 40 }, { steps: 10 });
  const d = Number(await shapeField(page, '①側の出す長さ（cm）').inputValue());
  check('phone: the middle knob pushes both ends alike', d > 0 && await shapeField(page, '②側の出す長さ（cm）').inputValue() === String(d), d);
  await screenshot(page, 'editor-pushcut-phone');
  const apply = page.locator('.ed-shapeview [data-act="push-apply"]');
  await apply.scrollIntoViewIfNeeded();
  await apply.tap();
  const bump = pts([[-180, -135], [-60, -135], [-60, -135 - d], [60, -135 - d], [60, -135], [180, -135], [180, 135], [-180, 135]]);
  check('phone: この形にする saves the bump', await waitOutline(page, bump), await outlineOf(page));
  const wide = await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
  check('phone: nothing wider than the screen', wide);
  await finish(app);
  return app;
}

// ------------------------------------------------------------------ 下がり天井 (design 2026-11-18)
const dropsNow = (page) => page.evaluate(() => (window.__shimai.getState().room?.drops ?? []).map((d) => ({ ...d })));
const dropField = (page, name) => page.locator('.ed-shapeview .ed-drop-edit').getByLabel(name, { exact: true });

// 家具 / 部屋 (design 2026-11-19): 編集モード opens on 家具 (pieces, 家具を追加; no shape, settings or handles); 部屋 shows
// the shape and settings, the room's handles, the pieces faint and not picked by a tap; the choice is kept on reload;
// a piece picked from 家具 goes back to 家具.
async function parts() {
  const app = await launchApp();
  const { page } = app;
  await settleScene(page);
  check('edit mode', await editMode(page));
  const vis = () => page.evaluate(() => {
    const v = (sel) => { const n = document.querySelector(sel); return !!n && !n.closest('[hidden]'); };
    return { adder: v('.ed-roomview .ed-cats'), list: v('.ed-roomview .ed-flist'), shape: v('.ed-roomview .ed-shape-sec'),
      settings: v('.ed-roomview .ed-grid3'), part: window.__shimai.editor.debugInfo().part,
      handles: window.__shimai.editor.debugInfo().handles };
  });
  const v1 = await vis();
  check('opens on 家具: adder and list, no shape, settings or handles', v1.part === 'furniture' && v1.adder && v1.list
    && !v1.shape && !v1.settings && !v1.handles, v1);
  check('…家具 is pressed', await page.locator('[data-act="edit-part"] [data-value="furniture"]').getAttribute('aria-pressed') === 'true');
  check('部屋', await editPart(page, 'room'));
  const v2 = await vis();
  check('…shape and settings, the room\'s handles, no adder or list', v2.shape && v2.settings && v2.handles && !v2.adder && !v2.list, v2);
  await settleScene(page);
  const fid = await page.evaluate(() => window.__shimai.getState().roomFurniture[0].id);
  const p = await page.evaluate((id) => window.__shimai.scene?.debugScreenPoint?.(id) ?? null, fid);
  if (p) await page.mouse.click(p.x, p.y);
  await page.waitForTimeout(400);
  check('…a click on a piece in 3D picks nothing', !!p && await page.evaluate(() => !window.__shimai.getState().selection.furnitureId), p);
  check('…still 部屋', (await vis()).part === 'room');
  await page.reload();
  await settleScene(page);
  check('after a reload, edit mode', await editMode(page));
  check('…部屋 is kept', await until(page, () => window.__shimai.editor.debugInfo().part === 'room'
    && document.querySelector('.ed-roomview')?.dataset.part === 'room'));
  check('家具', await editPart(page, 'furniture'));
  check('…handles off', await until(page, () => !window.__shimai.editor.debugInfo().handles));
  await settleScene(page);
  const p2 = await page.evaluate((id) => window.__shimai.scene?.debugScreenPoint?.(id) ?? null, fid);
  if (p2) await page.mouse.click(p2.x, p2.y);
  check('…a click on a piece in 3D picks it', !!p2 && await until(page, () => !!window.__shimai.getState().selection.furnitureId));
  return app;
}

async function drops() {
  const app = await launchApp();
  const { page } = app;
  await settleScene(page);
  check('edit mode', await editMode(page));
  check('形を直す opens the shape view', await openShape(page));
  const sec = page.locator('.ed-shapeview .ed-shape-dropsec');
  check('下がり天井: none yet, 足す on', await sec.isVisible() && await sec.locator('.ed-drop-none').isVisible()
    && !(await sec.locator('[data-act="add-drop"]').isDisabled()));

  // 1. 足す: one box in the middle, saved, picked, shown in the figure and in 3D.
  await sec.locator('[data-act="add-drop"]').click();
  check('…足す saves one box', await until(page, () => (window.__shimai.getState().room?.drops ?? []).length === 1));
  const [d1] = await dropsNow(page);
  check('…90×90 in the middle, 30 cm down', d1.width === 90 && d1.depth === 90 && d1.low === 210 && Math.abs(d1.x) < 1 && Math.abs(d1.z) < 1, d1);
  check('…its row and fields show', await sec.locator('[data-drop-row]').count() === 1 && await dropField(page, '下の高さ（床から）（cm）').inputValue() === '210');
  check('…the figure draws it', await until(page, () => document.querySelectorAll('.ed-shapeview .ed-plan-drop').length === 1));
  check('…the 3D view has its underside at 210', await until(page, () => window.__shimai.scene.debugCeilingAt(0, 0) === 210));

  // 2. Fields: 下の高さ 180, 横幅 200 (grows from its left side), 左の壁から 20.
  const low = dropField(page, '下の高さ（床から）（cm）');
  await low.fill('180');
  await low.press('Enter');
  check('…下の高さ 180 saved', await until(page, () => window.__shimai.getState().room.drops[0].low === 180));
  const w = dropField(page, '横幅（cm）');
  await w.fill('200');
  await w.press('Enter');
  check('…横幅 200 grows it from its left side', await until(page, () => window.__shimai.getState().room.drops[0].width === 200));
  const left = dropField(page, '左の壁から（cm）');
  await left.fill('20');
  await left.press('Enter');
  check('…左の壁から 20 moves it', await until(page, () => Math.abs(window.__shimai.getState().room.drops[0].x - (-180 + 20 + 100)) < 1e-6));
  check('…3D: low under it, the room height beside it', await until(page, () => window.__shimai.scene.debugCeilingAt(-60, 0) === 180
    && window.__shimai.scene.debugCeilingAt(150, 0) === null));
  await screenshot(page, 'editor-drops-panel');

  // 3. A bad value is refused with why, and nothing changes.
  const before = JSON.stringify(await dropsNow(page));
  await low.fill('240');
  await low.press('Enter');
  check('…下の高さ 240 refused with why', await until(page, () => /30〜239cm/.test(document.querySelector('.ed-shapeview .ed-drop-edit')?.textContent ?? ''))
    && JSON.stringify(await dropsNow(page)) === before);
  await low.fill('180');
  await low.press('Enter');

  // 4. A look at it in 3D, then 消す.
  await page.locator('.ed-shapeview [data-act="shape-back"], .ed-shapeview .ed-view-back').first().click().catch(() => {});
  await page.waitForTimeout(400);
  await screenshot(page, 'editor-drops-3d');
  if (!(await sec.isVisible())) await openShape(page);
  if (!(await page.locator('.ed-shapeview .ed-drop-edit').isVisible())) await sec.locator('[data-drop-row]').first().click();
  await page.locator('.ed-shapeview [data-act="remove-drop"]').click();
  check('…消す removes it', await until(page, () => (window.__shimai.getState().room?.drops ?? []).length === 0));
  check('…and the 3D box goes', await until(page, () => window.__shimai.scene.debugCeilingAt(-60, 0) === null));
  await app.close();
}

// ---------------------------------------------------------------------------------------------- run

// 斜めの天井 (design 2026-11-11 §1, §3): the wall panel's 天井 (水平 / 斜め, 壁ぎわの高さ, 斜めの幅, the angle, the
// refusals on the fields), the figure's hatch and low height, 天井の形 (屋根裏 one side, two sides, level), a notch wall
// of an L that cannot slope and says why, and the furniture view's note for a piece above the ceiling.
async function slope() {
  const app = await launchApp();
  const { page } = app;
  await settleScene(page);
  check('edit mode', await editMode(page));
  check('形を直す opens the shape view', await openShape(page));
  const slopesNow = () => page.evaluate(() => JSON.stringify(window.__shimai.getState().room?.slopes ?? []));
  const slopesAre = (want) => until(page, (w) => JSON.stringify(window.__shimai.getState().room?.slopes ?? []) === w, JSON.stringify(want), 8000);
  const ceil = () => page.evaluate(() => {
    const part = document.querySelector('.ed-shapeview .ed-shape-ceil');
    const shown = (n) => !!n && !n.closest('[hidden]');
    const field = (label) => [...part.querySelectorAll('.ed-field')].find((f) => f.querySelector('label')?.textContent.startsWith(label));
    return {
      shown: shown(part),
      pressed: [...part.querySelectorAll('[data-ceiling]')].filter((b) => b.getAttribute('aria-pressed') === 'true').map((b) => b.dataset.ceiling),
      off: [...part.querySelectorAll('[data-ceiling]')].filter((b) => b.getAttribute('aria-disabled') === 'true').map((b) => b.dataset.ceiling),
      fields: shown(part.querySelector('.ed-shape-slopefields')),
      low: field('壁ぎわの高さ')?.querySelector('input').value ?? null,
      run: field('斜めの幅')?.querySelector('input').value ?? null,
      lowMsg: shown(field('壁ぎわの高さ')?.querySelector('.ed-msg')) ? field('壁ぎわの高さ').querySelector('.ed-msg').textContent : '',
      runMsg: shown(field('斜めの幅')?.querySelector('.ed-msg')) ? field('斜めの幅').querySelector('.ed-msg').textContent : '',
      info: shown(part.querySelector('.ed-shape-slopeinfo')) ? part.querySelector('.ed-shape-slopeinfo').textContent : '',
      why: shown(part.querySelector('.ed-shape-ceilwhy')) ? part.querySelector('.ed-shape-ceilwhy').textContent : '',
      hatch: [...document.querySelectorAll('.ed-shapeview .ed-plan .ed-plan-slope')].length,
      lows: [...document.querySelectorAll('.ed-shapeview .ed-plan .ed-plan-slopelow')].map((n) => n.textContent),
    };
  });
  const toasts = () => page.evaluate(() => [...document.querySelectorAll('#toast-root .toast-text')].map((n) => n.textContent));

  // 1. 天井の形 and the wall panel's 天井.
  const tpl = await page.evaluate(() => [...document.querySelectorAll('.ed-shapeview [data-ceiling-template]')]
    .map((b) => `${b.dataset.ceilingTemplate}:${b.textContent.trim()}:${!!b.querySelector('svg')}`).join('|'));
  check('天井の形: 屋根裏（片側が斜め）, 屋根裏（両側が斜め）, 天井を水平に with pictures',
    tpl === 'one:屋根裏（片側が斜め）:true|two:屋根裏（両側が斜め）:true|flat:天井を水平に:true', tpl);
  await wallAt(page, 1).click();
  let c = await ceil();
  check('壁1: 天井 水平, no fields', c.shown && c.pressed.join() === 'flat' && !c.fields && c.off.length === 0 && c.hatch === 0, c);

  // 2. 斜め: the default slope, the angle, the hatch, the notice.
  await page.locator('.ed-shapeview [data-ceiling="slope"]').click();
  check('斜め saves 120 cm at the wall, 140 cm in', await slopesAre([{ wall: 'back', low: 120, run: 140 }]), await slopesNow());
  await until(page, () => !document.querySelector('.ed-shape-slopefields')?.closest('[hidden]'));
  c = await ceil();
  check('…斜め pressed, 壁ぎわの高さ 120, 斜めの幅 140', c.pressed.join() === 'slope' && c.fields && c.low === '120' && c.run === '140', c);
  check('…the angle and the flat height', c.info.startsWith('角度 約40.6° · 水平な天井は240cm。'), c.info);
  check('…the figure hatches it and writes 120cm', c.hatch === 1 && c.lows.join() === '120cm', c);
  check('…壁ぎわの高さ has the focus', await page.evaluate(() => document.activeElement?.closest('.ed-field')?.querySelector('label')?.textContent.startsWith('壁ぎわの高さ')));
  const t = await toasts();
  check('…tells which pieces reach above it', t.some((x) => /^「(押し入れ|本棚)」など2個が斜めの天井にぶつかっています。$/.test(x)), t);
  await screenshot(page, 'editor-slope-wall');

  // 3. The fields.
  await type(shapeField(page, '壁ぎわの高さ（cm）'), '100');
  check('壁ぎわの高さ 100', await slopesAre([{ wall: 'back', low: 100, run: 140 }]), await slopesNow());
  await type(shapeField(page, '壁ぎわの高さ（cm）'), '20');
  c = await ceil();
  check('…20 is refused on the field', c.lowMsg === '壁ぎわの高さは30〜239cmで入力してください' && await slopesNow() === JSON.stringify([{ wall: 'back', low: 100, run: 140 }]), c);

  // 3b. 天井の高さ on the wall's 天井 (owner 2026-11-15): the room's height, shown with the slope's info.
  const roomH = () => page.evaluate(() => window.__shimai.getState().room?.height);
  check('天井の高さ shows the room height', await shapeField(page, '天井の高さ（cm）').inputValue() === '240');
  await type(shapeField(page, '天井の高さ（cm）'), '260');
  check('…260 saves the room height', await until(page, () => window.__shimai.getState().room?.height === 260, null, 8000), await roomH());
  await until(page, () => document.querySelector('.ed-shape-slopeinfo')?.textContent.includes('水平な天井は260cm'));
  c = await ceil();
  check('…the slope info follows', c.info.includes('水平な天井は260cm'), c.info);
  await type(shapeField(page, '天井の高さ（cm）'), '240');
  check('…back to 240', await until(page, () => window.__shimai.getState().room?.height === 240, null, 8000), await roomH());
  await shapeField(page, '壁ぎわの高さ（cm）').press('Escape');
  await type(shapeField(page, '斜めの幅（cm）'), '5');
  c = await ceil();
  check('斜めの幅 5 is refused on the field', c.runMsg === '斜めの幅は10〜2000cmで入力してください', c);
  await shapeField(page, '斜めの幅（cm）').press('Escape');
  await type(shapeField(page, '斜めの幅（cm）'), '200');
  check('斜めの幅 200', await slopesAre([{ wall: 'back', low: 100, run: 200 }]), await slopesNow());
  await until(page, () => document.querySelector('.ed-shape-slopeinfo')?.textContent.startsWith('角度 約35°'));
  check('…the angle follows (35°)', (await ceil()).info.startsWith('角度 約35° · '), (await ceil()).info);
  // review 2026-11-11: a refusal on one wall's field does not stay on another wall's
  await type(shapeField(page, '壁ぎわの高さ（cm）'), '500');
  check('壁ぎわの高さ 500 is refused on the field', (await ceil()).lowMsg === '壁ぎわの高さは30〜239cmで入力してください', await ceil());
  await wallAt(page, 2).click();
  await sleep(200);
  check('…壁2 picked: no refusal left from 壁1', (await ceil()).lowMsg === '', await ceil());
  await page.locator('.ed-shapeview [data-ceiling="slope"]').click();
  check('壁2 斜め: saved beside the back wall\'s', await slopesAre([{ wall: 'back', low: 100, run: 200 }, { wall: 'right', low: 120, run: 140 }]), await slopesNow());
  await until(page, () => !document.querySelector('.ed-shape-slopefields')?.closest('[hidden]'));
  await sleep(200);
  c = await ceil();
  check('…its fields read 120 and 140, with no refusal left from 壁1', c.low === '120' && c.run === '140' && c.lowMsg === '' && c.runMsg === '', c);
  await page.locator('.ed-shapeview [data-ceiling="flat"]').click();
  check('…水平 again on 壁2', await slopesAre([{ wall: 'back', low: 100, run: 200 }]), await slopesNow());
  await wallAt(page, 1).click();

  // 4. 水平 again.
  await page.locator('.ed-shapeview [data-ceiling="flat"]').click();
  check('水平 takes it away', await slopesAre([]), await slopesNow());
  await until(page, () => document.querySelector('.ed-shape-slopefields')?.closest('[hidden]'));
  c = await ceil();
  check('…no fields, no hatch', !c.fields && c.hatch === 0, c);

  // 5. 天井の形.
  await page.locator('.ed-shapeview [data-ceiling-template="two"]').click();
  check('屋根裏（両側が斜め）: back and front, 120 cm, 120 cm in', await slopesAre([{ wall: 'back', low: 120, run: 120 }, { wall: 'front', low: 120, run: 120 }]), await slopesNow());
  await until(page, () => document.querySelectorAll('.ed-shapeview .ed-plan-slope').length === 2);
  check('…two hatches', (await ceil()).hatch === 2);
  await screenshot(page, 'editor-slope-two');
  // review 2026-11-11: slopes the room has are asked about before a template replaces them
  await page.locator('.ed-shapeview [data-ceiling-template="flat"]').click();
  const q1 = await dialog(page);
  check('天井を水平に over two slopes asks first', q1?.title === '斜めの天井をなくして、天井を水平にしますか？'
    && q1.text === '今の斜めの天井（壁ぎわの高さ・斜めの幅）は使わなくなります。' && q1.buttons.join('|') === 'やめる|水平にする', q1);
  await answer(page, 'やめる');
  await sleep(300);
  check('…やめる keeps them', (await slopesNow()) === JSON.stringify([{ wall: 'back', low: 120, run: 120 }, { wall: 'front', low: 120, run: 120 }]), await slopesNow());
  await page.locator('.ed-shapeview [data-ceiling-template="flat"]').click();
  await dialog(page);
  await answer(page, '水平にする');
  check('天井を水平に: none', await slopesAre([]), await slopesNow());
  check('…天井の形を変えました', await toastShown(page, '天井の形を変えました'));
  await page.locator('.ed-shapeview [data-ceiling-template="flat"]').click();
  await sleep(200);
  check('…again: it says so, nothing asked', await page.evaluate(() => !document.getElementById('app').hasAttribute('data-modal')
    && document.querySelector('.ed-shapeview .ed-shape-tplmsg:not([hidden])')?.textContent === 'もうこの天井の形になっています。'));
  await page.locator('.ed-shapeview [data-ceiling-template="one"]').click();
  check('屋根裏（片側が斜め）: the back wall, nothing asked over a flat ceiling', await slopesAre([{ wall: 'back', low: 120, run: 140 }]), await slopesNow());
  await page.locator('.ed-shapeview [data-ceiling-template="two"]').click();
  const q2 = await dialog(page);
  check('屋根裏（両側が斜め） over it asks: 今の天井を「屋根裏（両側が斜め）」に置き換えますか？',
    q2?.title === '今の天井を「屋根裏（両側が斜め）」に置き換えますか？' && q2.buttons.join('|') === 'やめる|置き換える', q2);
  await answer(page, 'やめる');

  // review 2026-11-11: a shape that takes a slope away asks first (角を足す on the sloped wall, then its corner turned in)
  await wallAt(page, 1).click();
  await page.locator('.ed-shapeview [data-act="add-corner"]').click();
  check('角を足す: both halves keep the slope', await until(page, () => (window.__shimai.getState().room?.slopes ?? []).length === 2, null, 8000), await slopesNow());
  await until(page, () => document.querySelector('.ed-shape-corner input')?.value === '180');
  await type(shapeField(page, ANGLE), '200');
  const q3 = await dialog(page);
  check('…turning the new corner in asks first: the slopes go', q3?.title === '部屋の形を変えますか？'
    && q3.text.endsWith('斜めの天井が2つなくなります（その壁がなくなるか、壁の線が部屋の中を通るようになるため）。'), q3);
  await answer(page, 'やめる');
  await sleep(300);
  check('…やめる: the slopes stay', JSON.parse(await slopesNow()).length === 2, await slopesNow());

  // 6. The furniture view's note.
  await page.click('.ed-back');
  await viewIs(page, 'room');
  check('本棚 picked', await pick(page, 'f-bookshelf'));
  const note = () => page.evaluate(() => {
    const n = document.querySelector('.ed-furnview [data-note="slope"]');
    return n && !n.closest('[hidden]') ? n.textContent : '';
  });
  check('…斜めの天井にぶつかっています（ここの天井の高さは120cm）。', await note() === '斜めの天井にぶつかっています（ここの天井の高さは120cm）。', await note());
  await screenshot(page, 'editor-slope-note');
  await page.click('.ed-back');
  await viewIs(page, 'room');
  check('タンス picked', await pick(page, 'f-chest'));
  check('…no note', await note() === '', await note());
  await finish(app);
  await app.close();

  // 7. An L: a notch wall cannot slope and says why.
  const app2 = await launchApp({ seed: await sampleShaped('l') });
  const p2 = app2.page;
  await settleScene(p2);
  await editMode(p2);
  await openShape(p2);
  await wallAt(p2, 3).click();
  const c3 = await p2.evaluate(() => {
    const part = document.querySelector('.ed-shapeview .ed-shape-ceil');
    return {
      off: [...part.querySelectorAll('[data-ceiling]')].filter((b) => b.getAttribute('aria-disabled') === 'true').map((b) => b.dataset.ceiling),
      why: part.querySelector('.ed-shape-ceilwhy')?.closest('[hidden]') ? '' : part.querySelector('.ed-shape-ceilwhy').textContent,
      described: part.querySelector('[data-ceiling="slope"]').getAttribute('aria-describedby') === part.querySelector('.ed-shape-ceilwhy').id,
    };
  });
  check('L 壁3 (the notch): 斜め off, and why', c3.off.join() === 'slope' && c3.why === 'この壁の線が部屋の中を通るため、天井を斜めにできません。', c3);
  check('…the off button points to why (review 2026-11-11)', c3.described, c3);
  await p2.locator('.ed-shapeview [data-ceiling="slope"]').click({ force: true });
  await sleep(300);
  check('…pressing it saves nothing', await p2.evaluate(() => !(window.__shimai.getState().room?.slopes?.length)));
  await wallAt(p2, 2).click();
  await p2.locator('.ed-shapeview [data-ceiling="slope"]').click();
  check('L 壁2 (the right wall) can', await until(p2, () => window.__shimai.getState().room?.slopes?.[0]?.wall === 'right', null, 8000));
  await screenshot(p2, 'editor-slope-l');
  await finish(app2);
  return app2;
}

// The room's handles in 3D through the real app (design 2026-11-11 §1B): shown in the room view and 部屋の形 with no
// piece picked, hidden while drawing; a wall dragged out is saved as a shape, one dragged in asks first (やめる: as it
// was), a corner dragged across the room is refused (red readout, the reason as a notice), 天井の高さ, 壁ぎわの高さ and
// 斜めの幅 dragged are saved, the camera stays put, the figure follows a drag while 部屋の形 is open.
async function handles() {
  const app = await launchApp({ seed: await sampleSloped() });
  const { page } = app;
  await settleScene(page);
  check('edit mode', await editMode(page));
  const info = () => page.evaluate(() => window.__shimai.scene.debugHandles());
  const hOf = async (key) => (await info()).handles.find((x) => x.key === key);
  const room = () => page.evaluate(() => JSON.parse(JSON.stringify(window.__shimai.getState().room)));
  const shown = (want) => until(page, (w) => window.__shimai.scene.debugHandles().shown === w, want, 5000);
  const camera = () => page.evaluate(() => window.__shimai.scene.debugInfo().camera);
  async function drag(from, to, { hold = false } = {}) {
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + (to.x - from.x) * 0.1, from.y + (to.y - from.y) * 0.1, { steps: 2 });
    await page.mouse.move(to.x, to.y, { steps: 8 });
    await sleep(80);
    if (!hold) await page.mouse.up();
  }
  const toward = (a, b, k) => ({ x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k });

  await editPart(page, 'room');
  check('the room view: handles shown', await shown(true) && (await page.evaluate(() => window.__shimai.editor.debugInfo().handles)));
  check('a piece picked: hidden', await pick(page, 'f-chest') && await shown(false));
  await page.click('.ed-back');
  await viewIs(page, 'room');
  check('…back in the room view (a pick turned to 家具): hidden', await shown(false));
  await editPart(page, 'room');
  check('…部屋 again: shown', await shown(true));
  await settleScene(page);

  // the front wall dragged out: saved as a shape (nothing to move, so no question)
  const cam0 = await camera();
  const wf = await hOf('w:front');
  const wb = await hOf('w:back');
  await drag(wf, toward(wf, wb, -0.3), { hold: true });
  const cam1 = await camera();
  check('…the camera stays put while a handle is dragged', Math.abs(cam0.x - cam1.x) < 1e-6 && Math.abs(cam0.z - cam1.z) < 1e-6, [cam0, cam1]);
  await page.mouse.up();
  check('front wall out: saved (front corners further out, the back ones as they were)', await until(page, () => {
    const o = window.__shimai.getState().room.outline;
    return Array.isArray(o) && o.length === 4 && o[2].z > 145 && o[3].z > 145 && o[0].z === -135 && o[1].z === -135;
  }, null, 8000), (await room()).outline);
  check('…the slope is kept', JSON.stringify((await room()).slopes) === JSON.stringify([{ wall: 'back', low: 120, run: 140 }]), (await room()).slopes);
  await settleScene(page);

  // the right wall dragged in: pieces would stick out, so it asks; やめる keeps the room
  const before = JSON.stringify((await room()).outline);
  const wr = await hOf('w:right');
  const wl = await hOf('w:left');
  await drag(wr, toward(wr, wl, 0.2));
  const dlg = await dialog(page);
  check('right wall in: asks first, naming what moves', dlg?.title === '部屋の形を変えますか？' && /はみ出すため/.test(dlg.text), dlg);
  if (dlg) await answer(page, 'やめる');
  await sleep(200);
  check('…やめる: the room as it was', JSON.stringify((await room()).outline) === before);
  await settleScene(page);

  // a corner dragged across the room: refused in red while dragging, the reason as a notice, nothing saved
  const cr = await hOf('c:right');
  const cb = await hOf('c:back');
  await drag(cr, toward(cr, cb, 1.35), { hold: true });
  const mid = await info();
  check('a corner across the room: the readout is red', mid.readout?.error === true && mid.readout.text.length > 0, mid.readout);
  await screenshot(page, 'editor-handles-refused');
  const reason = mid.readout?.text ?? '?';
  await page.mouse.up();
  check('…the reason as a notice', await toastShown(page, reason), reason);
  check('…nothing saved', JSON.stringify((await room()).outline) === before);
  await settleScene(page);

  // heights
  const hh = await hOf('h');
  await drag(hh, { x: hh.x, y: hh.y - 40 });
  check('天井の高さ dragged up: saved higher', await until(page, () => window.__shimai.getState().room.height > 245, null, 8000), (await room()).height);
  await settleScene(page);
  const lo = await hOf('l:back');
  await drag(lo, { x: lo.x, y: lo.y + 40 });
  check('壁ぎわの高さ dragged down: saved lower', await until(page, () => window.__shimai.getState().room.slopes?.[0]?.low < 115, null, 8000), (await room()).slopes);
  await settleScene(page);
  const ru = await hOf('r:back');
  const wf2 = await hOf('w:front');
  await drag(ru, toward(ru, wf2, 0.3), { hold: true });
  const runText = (await info()).readout?.text ?? '';
  check('斜めの幅 while dragging: the readout says the width and the angle', /^斜めの幅 \d+cm · 角度 約[\d.]+°$/.test(runText), runText);
  await page.mouse.up();
  check('斜めの幅 dragged toward the front: saved wider', await until(page, () => window.__shimai.getState().room.slopes?.[0]?.run > 150, null, 8000), (await room()).slopes);
  await settleScene(page);

  // 部屋の形 open: shown; the figure follows a corner dragged in 3D; drawing: hidden
  check('形を直す', await openShape(page));
  check('…handles shown', await shown(true));
  const figure = () => page.evaluate(() => document.querySelector('.ed-shapeview .ed-plan-floor')?.getAttribute('points') ?? '');
  const fig0 = await figure();
  const cf = await hOf('c:front');
  const cl = await hOf('c:left');
  await drag(cf, toward(cf, cl, -0.15), { hold: true });
  const fig1 = await figure();
  check('…the figure follows the corner while it is dragged', fig1 && fig1 !== fig0, [fig0, fig1]);
  await screenshot(page, 'editor-handles-shape');
  await page.mouse.up();
  check('…saved', await until(page, (b) => JSON.stringify(window.__shimai.getState().room.outline) !== b, before, 8000));
  await page.locator('.ed-shapeview [data-act="draw"]').click();
  check('drawing: hidden', await shown(false));
  await page.keyboard.press('Escape');
  await finish(app);
  return app;
}


// この壁の高さ (2026-11-19): a flat wall's height in its panel; lower than the room slopes the ceiling from it.
async function wallheight() {
  const app = await launchApp();
  const { page } = app;
  await settleScene(page);
  check('edit mode', await editMode(page));
  check('形を直す opens the shape view', await openShape(page));
  await wallAt(page, 1).click();
  const f = page.locator('.ed-shapeview').getByLabel('この壁の高さ（cm）', { exact: true });
  check('壁1 (flat): この壁の高さ 240', await until(page, () => !document.querySelector('.ed-shape-wallh')?.closest('[hidden]'))
    && await f.inputValue() === '240', await f.inputValue());
  await type(f, '300');
  check('300: refused, higher than the ceiling', (await errorOf(f)).includes('天井の高さ（240cm）より高くはできません'), await errorOf(f));
  await f.press('Escape');
  await type(f, '180');
  check('180: the ceiling slopes from 壁1 across the room', await until(page, () =>
    JSON.stringify(window.__shimai.getState().room?.slopes ?? []) === '[{"wall":"back","low":180,"run":270}]', null, 8000),
  await page.evaluate(() => window.__shimai.getState().room?.slopes));
  const low = page.locator('.ed-shapeview').getByLabel('壁ぎわの高さ（cm）', { exact: true });
  check('…この壁の高さ hidden, 壁ぎわの高さ 180 instead', await until(page, () => !!document.querySelector('.ed-shape-wallh')?.closest('[hidden]'))
    && await low.inputValue() === '180', await low.inputValue());
  // in 3D: the front wall's top (still flat; the back slope cuts the side walls) dragged down slopes the ceiling from it too
  await settleScene(page);
  const hr = (await page.evaluate(() => window.__shimai.scene.debugHandles())).handles.find((x) => x.key === 'l:front');
  check('3D: この壁の高さ on the front wall, at the ceiling; none on the cut side walls', hr?.pos.y === 240
    && !(await page.evaluate(() => window.__shimai.scene.debugHandles())).handles.some((x) => x.key === 'l:right'),
    await page.evaluate(() => window.__shimai.scene.debugHandles().handles.map((x) => x.key + '@' + x.pos.y)));
  if (hr) {
    await page.mouse.move(hr.x, hr.y);
    await page.mouse.down();
    await page.mouse.move(hr.x, hr.y + 6, { steps: 2 });
    await page.mouse.move(hr.x, hr.y + 60, { steps: 8 });
    await sleep(80);
    await page.mouse.up();
    check('…dragged down: the front wall lower, sloped across the room', await until(page, () => {
      const s = (window.__shimai.getState().room?.slopes ?? []).find((v) => v.wall === 'front');
      return !!s && s.low < 235 && s.run === 270;
    }, null, 8000), await page.evaluate(() => window.__shimai.getState().room?.slopes));
  }
  await finish(app);
}


// 角の高さ (2026-11-20): a corner's top lowered from its panel and in 3D; 天井を水平に puts it back.
async function cornerheight() {
  const app = await launchApp();
  const { page } = app;
  await settleScene(page);
  check('edit mode', await editMode(page));
  check('形を直す opens the shape view', await openShape(page));
  await cornerAt(page, 2).click();
  const f = page.locator('.ed-shapeview').getByLabel('角の高さ（cm）', { exact: true });
  check('角2: 角の高さ 240', await until(page, () => !document.querySelector('.ed-shape-cornerh')?.closest('[hidden]'))
    && await f.inputValue() === '240', await f.inputValue());
  await type(f, '20');
  check('20: refused (30〜239)', (await errorOf(f)).includes('30〜239'), await errorOf(f));
  await f.press('Escape');
  await type(f, '180');
  check('180: saved on the corner', await until(page, () =>
    JSON.stringify(window.__shimai.getState().room?.cornerHeights ?? []) === '[{"corner":"right","height":180}]', null, 8000),
  await page.evaluate(() => window.__shimai.getState().room?.cornerHeights));
  check('…the ceiling at the right wall\'s middle is 210', await until(page, () =>
    Math.abs(window.__shimai.model.ceilingAt(window.__shimai.getState().room, 180, 0) - 210) < 0.01, null, 8000));
  await settleScene(page);
  const h = (await page.evaluate(() => window.__shimai.scene.debugHandles())).handles;
  const top = h.find((x) => x.key === 't:right');
  check('3D: a handle at the right corner\'s top, 180 up', top?.pos.y === 180, top);
  const tl = h.find((x) => x.key === 't:left');
  check('…and one on each other corner, at 240', tl?.pos.y === 240, tl);
  if (tl) {
    await page.mouse.move(tl.x, tl.y);
    await page.mouse.down();
    await page.mouse.move(tl.x, tl.y + 6, { steps: 2 });
    await page.mouse.move(tl.x, tl.y + 60, { steps: 8 });
    await sleep(80);
    const mid = await page.evaluate(() => window.__shimai.scene.debugHandles().readout);
    check('…while dragged, the readout says 角の高さ', /^角の高さ \d+cm$/.test(mid?.text ?? ''), mid);
    await page.mouse.up();
    check('…the left corner dragged down: lowered too', await until(page, () =>
      (window.__shimai.getState().room?.cornerHeights ?? []).some((v) => v.corner === 'left' && v.height < 235), null, 8000),
    await page.evaluate(() => window.__shimai.getState().room?.cornerHeights));
  }
  await page.locator('.ed-shapeview [data-ceiling-template="flat"]').click();
  const asked = await dialog(page);
  check('天井を水平に asks first', !!asked, asked);
  if (asked) await answer(page, asked.buttons.at(-1));
  check('…every corner back at the ceiling', await until(page, () => !(window.__shimai.getState().room?.cornerHeights ?? []).length, null, 8000),
    await page.evaluate(() => window.__shimai.getState().room?.cornerHeights));
  await finish(app);
}

// 戻す・やり直す and the figure's tools (design 2026-11-20)
async function undo() {
  const app = await launchApp();
  const { page } = app;
  await settleScene(page);
  check('edit mode', await editMode(page));
  check('形を直す opens the shape view', await openShape(page));
  const bar = page.locator('.ed-shapeview .ed-undo');
  const off = (act) => bar.locator(`[data-act="${act}"]`).getAttribute('aria-disabled').then((v) => v === 'true');
  check('戻す and やり直す off at first', await off('undo') && await off('redo'));
  const width0 = await page.evaluate(() => window.__shimai.getState().room.width);
  await wallAt(page, 1).click();
  const len = page.locator('.ed-shapeview').getByLabel(LENGTH, { exact: true });
  await type(len, String(width0 + 40));
  check('壁1 longer: the room wider', await until(page, (w) => window.__shimai.getState().room.width === w, width0 + 40, 8000));
  const f = page.locator('.ed-shapeview').getByLabel('この壁の高さ（cm）', { exact: true });
  await type(f, '180');
  check('…then 壁1 lower: sloped', await until(page, () => (window.__shimai.getState().room.slopes ?? []).length === 1, null, 8000));
  check('戻す on, やり直す off', !await off('undo') && await off('redo'));
  await bar.locator('[data-act="undo"]').click();
  check('戻す: the slope gone, still wider', await until(page, (w) => !(window.__shimai.getState().room.slopes ?? []).length
    && window.__shimai.getState().room.width === w, width0 + 40, 8000));
  await bar.locator('[data-act="undo"]').click();
  check('戻す again: the width as it was', await until(page, (w) => window.__shimai.getState().room.width === w, width0, 8000),
    await page.evaluate(() => window.__shimai.getState().room.width));
  check('…戻す off, やり直す on', await until(page, () => document.querySelector('.ed-shapeview .ed-undo [data-act="undo"]').getAttribute('aria-disabled') === 'true')
    && !await off('redo'));
  await bar.locator('[data-act="redo"]').click();
  check('やり直す: wider again', await until(page, (w) => window.__shimai.getState().room.width === w, width0 + 40, 8000));
  await page.locator('.ed-plan').click({ position: { x: 5, y: 60 } }).catch(() => {});
  await page.keyboard.press('Control+z');
  check('Ctrl+Z: the width as it was', await until(page, (w) => window.__shimai.getState().room.width === w, width0, 8000));
  await page.keyboard.press('Control+Shift+z');
  check('Ctrl+Shift+Z: wider', await until(page, (w) => window.__shimai.getState().room.width === w, width0 + 40, 8000));
  await page.keyboard.press('Control+z');
  await until(page, (w) => window.__shimai.getState().room.width === w, width0, 8000);
  await wallAt(page, 1).click();
  await type(f, '200');
  check('a new edit after 戻す: やり直す off', await until(page, () => document.querySelector('.ed-shapeview .ed-undo [data-act="redo"]').getAttribute('aria-disabled') === 'true', null, 8000));
  // a smaller room moves the pieces by the wall in; 戻す puts them back where they were
  const spots = () => page.evaluate(() => JSON.stringify(window.__shimai.getState().roomFurniture.map((x) => [x.id, x.x, x.z]).sort()));
  const before = await spots();
  await wallAt(page, 1).click();
  await type(len, String(width0 - 100));
  const moving = await dialog(page);
  if (moving) await answer(page, moving.buttons.at(-1));
  check('壁1 shorter: some piece moved in', await until(page, (b) => JSON.stringify(window.__shimai.getState().roomFurniture.map((x) => [x.id, x.x, x.z]).sort()) !== b, before, 8000));
  await bar.locator('[data-act="undo"]').click();
  check('戻す: the room and every piece as they were', await until(page, ([b, w]) => window.__shimai.getState().room.width === w
    && JSON.stringify(window.__shimai.getState().roomFurniture.map((x) => [x.id, x.x, x.z]).sort()) === b, [before, width0], 8000),
  [await page.evaluate(() => [window.__shimai.getState().room.width, window.__shimai.getState().roomHistory, [...document.querySelectorAll('.toast .toast-text')].map((n) => n.textContent)]), width0]);
  // the figure: no pieces until 家具を表示, 図を大きく, a pinch (Ctrl + wheel) and 全体を表示
  const pieces = () => page.evaluate(() => document.querySelectorAll('.ed-shapeview .ed-plan-pieces polygon').length);
  check('no pieces in the figure', await pieces() === 0);
  await page.locator('[data-act="plan-pieces"]').click();
  check('家具を表示: the pieces shown', await until(page, () => document.querySelectorAll('.ed-shapeview .ed-plan-pieces polygon').length > 0));
  const h0 = await page.evaluate(() => document.querySelector('.ed-shapeview .ed-plan-stage').offsetHeight);
  await page.locator('[data-act="plan-big"]').click();
  check('図を大きく: the figure taller', await until(page, (h) => document.querySelector('.ed-shapeview .ed-plan-stage').offsetHeight > h + 40, h0),
    await page.evaluate(() => document.querySelector('.ed-shapeview .ed-plan-stage').offsetHeight));
  const box = await page.locator('.ed-shapeview .ed-plan-stage').boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, -300);
  await page.keyboard.up('Control');
  check('Ctrl + wheel: zoomed, 全体を表示 shown', await until(page, () => document.querySelector('.ed-shapeview .ed-plan').classList.contains('is-zoomed')
    && !document.querySelector('[data-act="plan-fit"]').hidden));
  await page.locator('[data-act="plan-fit"]').click();
  check('全体を表示: not zoomed', await until(page, () => !document.querySelector('.ed-shapeview .ed-plan').classList.contains('is-zoomed')));
  // a room's first shape taken back: no outline again, and the room can still be edited
  const shaped = await page.evaluate(async () => {
    const a = window.__shimai.actions;
    const r = window.__shimai.getState().room;
    const had = Array.isArray(r.outline);
    if (had) return 'shaped already';
    await a.setRoomShape(r.id, [{ id: 'a', x: -150, z: -100 }, { id: 'b', x: 150, z: -100 }, { id: 'c', x: 150, z: 100 }, { id: 'd', x: 0, z: 100 }, { id: 'e', x: 0, z: 140 }, { id: 'f', x: -150, z: 140 }]).catch((e) => e.message);
    await a.undoRoom(r.id);
    const back = !Array.isArray(window.__shimai.getState().room.outline);
    const res = await a.updateRoom(r.id, { height: 230 }).then(() => 'ok', (e) => e.message);
    return back ? res : 'outline kept';
  });
  check('a first shape taken back: no outline, and 天井の高さ still saves', shaped === 'ok' || shaped === 'shaped already', shaped);
  await page.locator('[data-act="plan-big"]').click();
  check('元の大きさ', await until(page, (h) => document.querySelector('.ed-shapeview .ed-plan-stage').offsetHeight <= h + 2, h0));
  await finish(app);
}

// 辺の長さ (design 2026-11-20): a wall's length tapped turns into a field in the figure
async function lentap() {
  const app = await launchApp({ mobile: true });
  const { page } = app;
  await settleScene(page);
  check('edit mode', await editMode(page, { tap: true }));
  check('形を直す opens the shape view', await openShape(page, { tap: true }));
  const width0 = await page.evaluate(() => window.__shimai.getState().room.width);
  await wallAt(page, 1).tap();
  check('a first tap picks 壁1, no field yet', await until(page, () => document.querySelector('.ed-shapeview .ed-plan-lenedit').hidden));
  await sleep(150);
  await wallAt(page, 1).tap();
  const box = page.locator('.ed-shapeview .ed-plan-lenedit');
  const input = box.locator('input');
  check('tap on 壁1\'s length: a field there, with its length, focused', await until(page, () => {
    const b = document.querySelector('.ed-shapeview .ed-plan-lenedit');
    return b && !b.hidden && document.activeElement === b.querySelector('input');
  }) && Number(await input.inputValue()) === width0, await input.inputValue());
  await input.fill('10');
  await input.press('Enter');
  check('10: refused, said by the field, which stays', await until(page, () => !document.querySelector('.ed-shapeview .ed-plan-lenerr').hidden)
    && await box.isVisible(), await page.locator('.ed-shapeview .ed-plan-lenerr').textContent());
  await input.fill(String(width0 + 50));
  await input.press('Enter');
  check('…a good length: saved, the field gone', await until(page, (w) => window.__shimai.getState().room.width === w
    && document.querySelector('.ed-shapeview .ed-plan-lenedit').hidden, width0 + 50, 8000),
  await page.evaluate(() => window.__shimai.getState().room.width));
  await wallAt(page, 1).tap();
  if (await page.evaluate(() => document.querySelector('.ed-shapeview .ed-plan-lenedit').hidden)) await wallAt(page, 1).tap();
  await until(page, () => !document.querySelector('.ed-shapeview .ed-plan-lenedit').hidden);
  await input.fill('999');
  await input.press('Escape');
  check('Esc: the field gone, nothing saved', await until(page, () => document.querySelector('.ed-shapeview .ed-plan-lenedit').hidden)
    && await page.evaluate(() => window.__shimai.getState().room.width) === width0 + 50);
  await finish(app);
}

// 辺の数字 (design 2026-11-20): an edge of the room tapped in 3D gets its number there
async function edge3d() {
  for (const mobile of [false, true]) {
    const app = await launchApp(mobile ? { mobile: true } : {});
    const { page } = app;
    const tag = mobile ? 'phone' : 'desktop';
    await settleScene(page);
    check(`${tag}: edit mode`, await editMode(page, mobile ? { tap: true } : {}));
    check(`${tag}: 部屋`, await editPart(page, 'room'));
    await settleScene(page);
    const room0 = await page.evaluate(() => window.__shimai.getState().room);
    const at = await page.evaluate(() => window.__shimai.scene.debugEdgePoint('wall', 'back'));
    check(`${tag}: the back wall's foot is where a tap finds it`, !!at && await page.evaluate((p) => window.__shimai.scene.debugEdgeAt(p.x, p.y)?.id, at) === 'back', at);
    if (mobile) await page.touchscreen.tap(at.x, at.y);
    else await page.mouse.click(at.x, at.y);
    const box = page.locator('.ed-edge-edit');
    const input = box.locator('input');
    check(`${tag}: a field there, 壁1's length in it, focused`, await until(page, () => !!document.querySelector('.ed-edge-edit')
      && document.activeElement === document.querySelector('.ed-edge-edit input'))
      && Number(await input.inputValue()) === room0.width, await page.evaluate(() => document.querySelector('.ed-edge-edit input')?.value));
    await input.fill('10');
    await input.press('Enter');
    check(`${tag}: 10 refused, said under the field`, await until(page, () => !document.querySelector('.ed-edge-edit .ed-plan-lenerr')?.hidden));
    await input.fill(String(room0.width + 30));
    await input.press('Enter');
    const moving = await dialog(page);
    if (moving) await answer(page, moving.buttons.at(-1));
    check(`${tag}: saved: the room ${room0.width + 30} wide, the field gone`, await until(page, (w) => window.__shimai.getState().room.width === w
      && !document.querySelector('.ed-edge-edit'), room0.width + 30, 8000), await page.evaluate(() => window.__shimai.getState().room.width));
    await settleScene(page);
    const cid = await page.evaluate(() => {
      const o = window.__shimai.getState().room.outline;
      return o ? o[1].id : 'right';
    });
    const cp = await page.evaluate((id) => window.__shimai.scene.debugEdgePoint('corner', id), cid);
    if (mobile) await page.touchscreen.tap(cp.x, cp.y);
    else await page.mouse.click(cp.x, cp.y);
    check(`${tag}: a corner's upright: its height`, await until(page, () => !!document.querySelector('.ed-edge-edit[data-edge^="corner:"]'))
      && Number(await input.inputValue()) === room0.height, await page.evaluate(() => document.querySelector('.ed-edge-edit')?.dataset.edge));
    await input.fill('200');
    await input.press('Enter');
    check(`${tag}: 200 saved for that corner`, await until(page, (id) => JSON.stringify(window.__shimai.getState().room.cornerHeights ?? []) === JSON.stringify([{ corner: id, height: 200 }]), cid, 8000),
      await page.evaluate(() => window.__shimai.getState().room.cornerHeights));
    await finish(app);
  }
}

const SCENARIOS = { basics, layout, pieces, keys, rooms, empty, flow, look, phone, ontop, incell, more46, shape, shapephone, angle, boxes, toobig, slope, handles, openings, pushcut, pushcutphone, drops, parts, wallheight, cornerheight, undo, lentap, edge3d };
const wanted = process.argv.slice(2);
const started = Date.now();
for (const [name, fn] of Object.entries(SCENARIOS)) {
  if (wanted.length && !wanted.includes(name)) continue;
  console.log(`\n[${name}]`);
  let app = null;
  try {
    app = await fn();
  } catch (error) {
    failures += 1;
    console.log(`  ✗ crashed: ${error.stack || error}`);
  } finally {
    await app?.close();
  }
}
console.log(`\n${failures ? `FAILED (${failures})` : 'PASSED'} in ${((Date.now() - started) / 1000).toFixed(1)} s`);
process.exit(failures ? 1 : 0);
