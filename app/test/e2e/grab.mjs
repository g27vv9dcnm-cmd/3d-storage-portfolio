// Handles on the selected piece, and doors and windows tapped and moved in the 3D view (design 2026-11-18).
// Exit code 1 on any failure. Screenshots: test/out/grab-*.png
//   node test/e2e/grab.mjs                  all scenarios
//   node test/e2e/grab.mjs handles doors    only the named ones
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
  return f ? { x: f.x, z: f.z, width: f.width, depth: f.depth, height: f.height } : null;
}, id);
const storedF = (page, id) => page.evaluate((fid) => {
  const d = window.__mockClaude.dump();
  const f = Object.entries(d).find(([p]) => p.endsWith(`/${fid}`))?.[1];
  return f ? { x: f.x, z: f.z, width: f.width, depth: f.depth, height: f.height } : null;
}, id);
const storedRoom = (page) => page.evaluate(() => {
  const d = window.__mockClaude.dump();
  return Object.entries(d).find(([p]) => p.endsWith('/sample-room'))?.[1] ?? null;
});
const writes = (page) => page.evaluate(() => window.__mockClaude.stats.writes);
const handlesOf = (page) => page.evaluate(() => window.__shimai.scene.debugPieceHandles());

// A mouse drag from a to b in `steps` moves.
async function mouseDrag(page, a, b, steps = 12) {
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  for (let i = 1; i <= steps; i++) {
    await page.mouse.move(a.x + ((b.x - a.x) * i) / steps, a.y + ((b.y - a.y) * i) / steps);
    await sleep(16);
  }
}
// The point `px` px from handle `key` away from the piece (along the line from the opposite handle).
const outward = (hs, key, px) => {
  const other = { '+x': '-x', '-x': '+x', '+z': '-z', '-z': '+z' }[key];
  const h = hs[key];
  const o = other ? hs[other] : { x: h.x, y: h.y + 100 };
  const dx = h.x - o.x, dy = h.y - o.y, n = Math.hypot(dx, dy) || 1;
  return { x: h.x + (dx / n) * px, y: h.y + (dy / n) * px };
};

async function finish(app) {
  await sleep(150);
  check('no console errors', app.consoleErrors.length === 0, app.consoleErrors);
  await app.close();
}

// ------------------------------------------------------------------------------------- 1. handles
async function handles() {
  console.log('\n[handles] PC: pull a side, the other side stays');
  const app = await launchApp({});
  const { page } = app;
  await settle(page);
  check('edit mode', await editMode(page));
  check('no piece picked: no handles', (await handlesOf(page)) === null);
  await pickF(page, 'f-chest');
  await settle(page);
  let hs = await handlesOf(page);
  check('the picked piece shows five handles', !!hs && ['+x', '-x', '+z', '-z', '+y'].every((k) => hs[k]), hs);
  const f0 = await storedF(page, 'f-chest');
  const w0 = await writes(page);

  // a tap on a handle keeps the piece picked and writes nothing
  await page.mouse.click(hs['+x'].x, hs['+x'].y);
  await sleep(300);
  check('a tap on a handle keeps the piece', await page.evaluate(() => window.__shimai.getState().selection.furnitureId === 'f-chest'));

  // right side pulled out: wider, the left side stays (x − w/2)
  await mouseDrag(page, hs['+x'], outward(hs, '+x', 60));
  const mid = await shownF(page, 'f-chest');
  check('pulled: shown wider at once, nothing written yet', mid.width > f0.width && (await writes(page)) === w0, { mid, f0 });
  await page.mouse.up();
  check('let go: one write', await until(page, (n) => window.__mockClaude.stats.writes === n + 1, w0, 3000), (await writes(page)) - w0);
  let f1 = await storedF(page, 'f-chest');
  check('…a whole-cm width, the left side where it was', Number.isInteger(f1.width) && f1.width > f0.width
    && Math.abs((f1.x - f1.width / 2) - (f0.x - f0.width / 2)) < 0.11 && f1.z === f0.z, { f0, f1 });
  await screenshot(page, 'grab-handles');

  // the back pulled into the wall: it stays (the back touches the wall)
  hs = await handlesOf(page);
  const w1 = await writes(page);
  await mouseDrag(page, hs['-z'], outward(hs, '-z', 80));
  await page.mouse.up();
  await sleep(600);
  const f2 = await storedF(page, 'f-chest');
  check('the back pulled into the wall stops at the wall', f2.depth === f1.depth && f2.z === f1.z, { f1, f2 });
  check('…the piece stays inside the room', f2.z - f2.depth / 2 >= -135 - 0.01, f2);

  // the top pulled up: taller; Escape while pulling drops it
  hs = await handlesOf(page);
  await mouseDrag(page, hs['+y'], { x: hs['+y'].x, y: hs['+y'].y - 50 });
  await page.mouse.up();
  check('the top pulled up: taller', await until(page, (h) => {
    const d = window.__mockClaude.dump();
    return (Object.entries(d).find(([p]) => p.endsWith('/f-chest'))?.[1]?.height ?? 0) > h;
  }, f2.height, 3000));
  const f3 = await storedF(page, 'f-chest');
  hs = await handlesOf(page);
  const w3 = await writes(page);
  await mouseDrag(page, hs['+x'], outward(hs, '+x', 40));
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await sleep(500);
  check('Escape while pulling: nothing written, the size as it was', (await writes(page)) === w3
    && (await shownF(page, 'f-chest')).width === f3.width, await shownF(page, 'f-chest'));
  check('…the piece is still picked', await page.evaluate(() => window.__shimai.getState().selection.furnitureId === 'f-chest'));

  // the view mode shows none
  await page.locator('.mode-btn[data-mode="view"]').click();
  await sleep(400);
  check('the view mode shows no handles', (await handlesOf(page)) === null);
  await finish(app);
}

async function phone() {
  console.log('\n[phone] the handles on a phone');
  const app = await launchApp({ mobile: true });
  const { page } = app;
  await settle(page);
  check('edit mode', await editMode(page, true));
  await pickF(page, 'f-chest');
  await settle(page);
  await sleep(600);
  const hs = await handlesOf(page);
  check('five handles', !!hs && Object.keys(hs).length === 5, hs);
  await screenshot(page, 'grab-handles-phone');
  await finish(app);
}

// ------------------------------------------------------------------------------- 1b. top view, on a top
async function topview() {
  console.log('\n[topview] seen from above: no top handle, the piece drags from its middle');
  const app = await launchApp({});
  const { page } = app;
  await settle(page);
  check('edit mode', await editMode(page));
  await pickF(page, 'f-desk');
  await page.evaluate(() => window.__shimai.actions.setCameraPreset('top'));
  await settle(page);
  await sleep(800);
  const hs = await handlesOf(page);
  check('from above: four handles, no top one', !!hs && !hs['+y'] && Object.keys(hs).length === 4, hs);
  const f0 = await storedF(page, 'f-desk');
  const c = await page.evaluate(() => window.__shimai.scene.debugFurniturePoint?.('f-desk') ?? null);
  const mid = c ?? { x: (hs['+x'].x + hs['-x'].x) / 2, y: (hs['+z'].y + hs['-z'].y) / 2 };
  await mouseDrag(page, mid, { x: mid.x - 40, y: mid.y }, 10);
  await page.mouse.up();
  await sleep(800);
  const f1 = await storedF(page, 'f-desk');
  check('dragged from its middle: moved, the same size', (f1.x !== f0.x || f1.z !== f0.z) && f1.width === f0.width
    && f1.depth === f0.depth && f1.height === f0.height, { f0, f1 });
  await finish(app);
}

async function ontop() {
  console.log('\n[ontop] a box on the chest stops at the top\'s edge');
  const seed = structuredClone(await loadSample());
  seed.furniture['f-box'] = {
    ...structuredClone(seed.furniture['f-colorbox']), name: '箱', x: 70, z: -112.5, rotation: 0, width: 30, depth: 30,
    height: 30, restsOn: 'f-chest', layout: structuredClone(seed.furniture['f-colorbox'].layout),
  };
  const app = await launchApp({ seed });
  const { page } = app;
  await settle(page);
  check('edit mode', await editMode(page));
  check('the box is on the chest', await page.evaluate(() => window.__shimai.getState().furniture.find((f) => f.id === 'f-box')?.restsOn === 'f-chest'));
  await pickF(page, 'f-box');
  await settle(page);
  const hs = await handlesOf(page);
  const b0 = await storedF(page, 'f-box');
  await mouseDrag(page, hs['+x'], outward(hs, '+x', 120), 16);
  await page.mouse.up();
  await sleep(800);
  const b1 = await storedF(page, 'f-box');
  check('pulled past the edge: it stops there, the left side stays', b1.x + b1.width / 2 <= 90 + 0.11
    && b1.width > b0.width && Math.abs((b1.x - b1.width / 2) - (b0.x - b0.width / 2)) < 0.11, { b0, b1 });
  await finish(app);
}

// ------------------------------------------------------------------------------- 2. doors and windows
async function doors() {
  console.log('\n[doors] tap a door or a window in 3D, move it there and with the arrows');
  const seed = structuredClone(await loadSample());
  // the back wall (the one the first view shows whole) cleared: the shelf and the chest moved to the middle
  Object.assign(seed.furniture['f-bookshelf'], { z: -30 });
  Object.assign(seed.furniture['f-chest'], { z: -30 });
  seed.rooms['sample-room'].openings = [
    { id: 'od0001', kind: 'door', wall: 'back', offset: 120, width: 80, height: 200, sill: 0, swing: 'out', hinge: 'left' },
    { id: 'ow0001', kind: 'window', wall: 'back', offset: 250, width: 70, height: 90, sill: 100 },
  ];
  const app = await launchApp({ seed });
  const { page } = app;
  await settle(page);
  check('edit mode', await editMode(page));
  const atDoor = await page.evaluate(() => window.__shimai.scene.debugWallPoint('od0001', 160, 100));
  check('the door is on screen', !!atDoor, atDoor);
  await page.mouse.click(atDoor.x, atDoor.y);
  check('a tap on the door: the shape view with its fields', await until(page, () => window.__shimai.editor.debugInfo().view === 'shape'
    && !!document.querySelector('.ed-open-edit:not([hidden])'), null, 3000), await page.evaluate(() => window.__shimai.editor.debugInfo()));
  check('…marked in 3D', await until(page, () => window.__shimai.scene.debugOpeningMark() === 'od0001', null, 3000));
  const visibleSteps = await page.evaluate(() => [...document.querySelectorAll('.ed-open-edit [data-open-step]')]
    .filter((b) => !b.closest('[hidden]') && !b.hidden).map((b) => b.dataset.openStep));
  check('a door: ← → only', JSON.stringify(visibleSteps) === JSON.stringify(['offset:-1', 'offset:1']), visibleSteps);

  // → once: 1 cm, saved once after the pause
  let w0 = await writes(page);
  await page.locator('.ed-open-edit [data-open-step="offset:1"]').click();
  await sleep(1000);
  let r = await storedRoom(page);
  check('→ once: 1 cm along the wall, one write', r.openings.find((o) => o.id === 'od0001').offset === 121 && (await writes(page)) === w0 + 1,
    r.openings);

  // dragged in 3D 40 cm along the wall
  w0 = await writes(page);
  const a = await page.evaluate(() => window.__shimai.scene.debugWallPoint('od0001', 161, 100));
  const b = await page.evaluate(() => window.__shimai.scene.debugWallPoint('od0001', 201, 100));
  await mouseDrag(page, a, b, 16);
  await sleep(100);
  check('dragged: shown there at once, nothing written yet', (await writes(page)) === w0
    && Math.abs(await page.evaluate(() => window.__shimai.getState().room.openings.find((o) => o.id === 'od0001').offset) - 161) <= 1);
  await page.mouse.up();
  check('let go: one write', await until(page, (n) => window.__mockClaude.stats.writes === n + 1, w0, 3000));
  r = await storedRoom(page);
  let od = r.openings.find((o) => o.id === 'od0001');
  check('…40 cm further along', Math.abs(od.offset - 161) <= 1 && od.sill === 0, od);
  await screenshot(page, 'grab-door');

  // dragged into the window: stops 5 cm before it
  const c = await page.evaluate(() => window.__shimai.scene.debugWallPoint('od0001', 200, 100));
  const d = await page.evaluate(() => window.__shimai.scene.debugWallPoint('od0001', 330, 100));
  await mouseDrag(page, c, d, 20);
  await page.mouse.up();
  await sleep(800);
  r = await storedRoom(page);
  od = r.openings.find((o) => o.id === 'od0001');
  check('dragged at the window: it stops before it', od.offset === 250 - 5 - 80, od);

  // the window: ↑ ↓ too; dragged up it stops at the ceiling
  const atWin = await page.evaluate(() => window.__shimai.scene.debugWallPoint('ow0001', 285, 140));
  await page.mouse.click(atWin.x, atWin.y);
  check('a tap on the window picks it', await until(page, () => window.__shimai.scene.debugOpeningMark() === 'ow0001', null, 3000));
  const winSteps = await page.evaluate(() => [...document.querySelectorAll('.ed-open-edit [data-open-step]')]
    .filter((x) => !x.closest('[hidden]') && !x.hidden).map((x) => x.dataset.openStep));
  check('a window: ← → ↑ ↓', winSteps.length === 4, winSteps);
  const e1 = await page.evaluate(() => window.__shimai.scene.debugWallPoint('ow0001', 285, 140));
  const e2 = await page.evaluate(() => window.__shimai.scene.debugWallPoint('ow0001', 285, 260));
  await mouseDrag(page, e1, e2, 16);
  await page.mouse.up();
  await sleep(800);
  r = await storedRoom(page);
  const ow = r.openings.find((o) => o.id === 'ow0001');
  check('dragged up: it stops at the ceiling', ow.sill === 240 - 90 && ow.offset === 250, ow);
  await page.locator('.ed-open-edit [data-open-step="sill:-1"]').click();
  await sleep(1000);
  r = await storedRoom(page);
  check('↓ once: 1 cm lower', r.openings.find((o) => o.id === 'ow0001').sill === 149, r.openings);

  // a tap on a piece goes back to the piece
  await page.locator('.mode-btn[data-mode="view"]').click();
  await sleep(300);
  check('the view mode drops the mark', await page.evaluate(() => window.__shimai.scene.debugOpeningMark() === null));
  await page.reload();
  await settle(page);
  r = await page.evaluate(() => window.__shimai.getState().room.openings);
  check('after a reload the moves are there', r.find((o) => o.id === 'od0001').offset === 165 && r.find((o) => o.id === 'ow0001').sill === 149, r);
  await finish(app);
}

// ------------------------------------------------------------------- 3. door and window edges (2026-11-19 §3)
async function edges() {
  console.log('\n[edges] pull an edge of a door or a window: that edge moves, the other one stays');
  const seed = structuredClone(await loadSample());
  Object.assign(seed.furniture['f-bookshelf'], { z: -30 });
  Object.assign(seed.furniture['f-chest'], { z: -30 });
  seed.rooms['sample-room'].openings = [
    { id: 'od0001', kind: 'door', wall: 'back', offset: 120, width: 80, height: 200, sill: 0, swing: 'out', hinge: 'left' },
    { id: 'ow0001', kind: 'window', wall: 'back', offset: 250, width: 70, height: 90, sill: 100 },
  ];
  const app = await launchApp({ seed });
  const { page } = app;
  await settle(page);
  check('edit mode', await editMode(page));
  const hs = () => page.evaluate(() => window.__shimai.scene.debugOpenHandles());
  const wp = (id, s, y) => page.evaluate(([i, a, b]) => window.__shimai.scene.debugWallPoint(i, a, b), [id, s, y]);
  const opening = async (id) => (await storedRoom(page)).openings.find((o) => o.id === id);
  check('nothing picked: no edge handles', (await hs()) === null);
  const atDoor = await wp('od0001', 160, 100);
  await page.mouse.click(atDoor.x, atDoor.y);
  check('a door picked', await until(page, () => window.__shimai.scene.debugOpeningMark() === 'od0001', null, 3000));
  let h = await hs();
  check('a door: left, right and top handles, none at its foot', !!h && JSON.stringify(Object.keys(h).sort()) === '["left","right","top"]', h);
  const l0 = await wp('od0001', 120, 100), r0 = await wp('od0001', 200, 100), t0 = await wp('od0001', 160, 200);
  check('…just outside its edges', h.left.x < l0.x && h.right.x > r0.x && h.top.y < t0.y && Math.abs(h.left.y - l0.y) < 12, { h, l0, r0, t0 });

  // the right edge 30 cm to the right: wider, the left edge stays
  let w0 = await writes(page);
  let a = h.right, b = await wp('od0001', 230, 100);
  await mouseDrag(page, a, { x: a.x + (b.x - r0.x), y: a.y }, 14);
  await page.mouse.up();
  check('let go: one write', await until(page, (n) => window.__mockClaude.stats.writes === n + 1, w0, 3000));
  let od = await opening('od0001');
  check('right edge pulled: 110 wide, still 120 from the left', Math.abs(od.width - 110) <= 1 && od.offset === 120 && od.height === 200, od);

  // the left edge 20 cm to the left: the right edge stays
  const right1 = od.offset + od.width;
  h = await hs();
  const lNow = await wp('od0001', 120, 100), lTo = await wp('od0001', 100, 100);
  w0 = await writes(page);
  await mouseDrag(page, h.left, { x: h.left.x + (lTo.x - lNow.x), y: h.left.y }, 14);
  await page.mouse.up();
  check('let go: one write', await until(page, (n) => window.__mockClaude.stats.writes === n + 1, w0, 3000));
  od = await opening('od0001');
  check('left edge pulled: 20 cm further left, the right edge where it was', Math.abs(od.offset - 100) <= 1 && Math.abs(od.offset + od.width - right1) <= 0.01, od);
  await screenshot(page, 'grab-door-edges');

  // the top pulled far up: stops at the ceiling
  h = await hs();
  const tNow = await wp('od0001', 165, 200), tTo = await wp('od0001', 165, 330);
  await mouseDrag(page, h.top, { x: h.top.x, y: h.top.y + (tTo.y - tNow.y) }, 16);
  await page.mouse.up();
  await sleep(800);
  od = await opening('od0001');
  check('top pulled past the ceiling: it stops there', od.height === 240 && od.sill === 0, od);

  // the window: four handles; its left edge pulled into the door stops 5 cm before it, the right edge stays
  const atWin = await wp('ow0001', 285, 140);
  await page.mouse.click(atWin.x, atWin.y);
  check('the window picked', await until(page, () => window.__shimai.scene.debugOpeningMark() === 'ow0001', null, 3000));
  h = await hs();
  check('a window: four handles', !!h && Object.keys(h).length === 4, h);
  const doorRight = od.offset + od.width;
  const wl = await wp('ow0001', 250, 145), wlTo = await wp('ow0001', 180, 145);
  await mouseDrag(page, h.left, { x: h.left.x + (wlTo.x - wl.x), y: h.left.y }, 18);
  await page.mouse.up();
  await sleep(800);
  let ow = await opening('ow0001');
  check('left edge into the door: stops 5 cm before it, right edge kept', ow.offset === doorRight + 5 && ow.offset + ow.width === 320, { ow, doorRight });

  // its bottom 30 cm down: the top stays
  h = await hs();
  const bNow = await wp('ow0001', 280, 100), bTo = await wp('ow0001', 280, 70);
  await mouseDrag(page, h.bottom, { x: h.bottom.x, y: h.bottom.y + (bTo.y - bNow.y) }, 14);
  await page.mouse.up();
  await sleep(800);
  ow = await opening('ow0001');
  check('bottom pulled down: lower sill, the top where it was', Math.abs(ow.sill - 70) <= 1 && Math.abs(ow.sill + ow.height - 190) <= 0.01, ow);

  // the middle still moves the whole window
  const m0 = await wp('ow0001', 280, 140), m1 = await wp('ow0001', 300, 140);
  await mouseDrag(page, m0, m1, 12);
  await page.mouse.up();
  await sleep(800);
  const ow2 = await opening('ow0001');
  check('the middle still moves it (size kept)', ow2.offset > ow.offset && ow2.width === ow.width && ow2.height === ow.height, ow2);

  await page.reload();
  await settle(page);
  const after = await page.evaluate(() => window.__shimai.getState().room.openings);
  check('after a reload the sizes are there', after.find((o) => o.id === 'od0001').height === 240 && after.find((o) => o.id === 'ow0001').width === ow2.width, after);
  await finish(app);
}

// ------------------------------------------------- 4. a copy pulled on a phone stays on the floor (2026-11-19)
async function copyphone() {
  console.log('\n[copyphone] a copy of the タンス pulled on a phone slides on the floor, not onto the desk');
  const { touchDrag } = await import('../review/phone/lib.mjs');
  const app = await launchApp({ mobile: true });
  const { page } = app;
  await settle(page);
  check('edit mode', await editMode(page, true));
  const ids0 = await page.evaluate(() => window.__shimai.getState().furniture.map((f) => f.id));
  await pickF(page, 'f-chest');
  await settle(page);
  await page.locator('.ed-furnview [data-act="duplicate"]').tap();
  check('a copy', await until(page, (n) => window.__shimai.getState().furniture.length === n + 1, ids0.length, 5000));
  const id = (await page.evaluate(() => window.__shimai.getState().furniture.map((f) => f.id))).find((x) => !ids0.includes(x));
  await settle(page);
  for (const [dx, dy, label] of [[-50, 0, 'left'], [50, 0, 'right']]) {
    const f0 = await shownF(page, id);
    const pt = await page.evaluate((fid) => window.__shimai.scene.debugScreenPoint(fid), id);
    await touchDrag(page, pt, { x: pt.x + dx, y: pt.y + dy }, { steps: 12, ms: 300 });
    await sleep(900);
    await settle(page);
    const f1 = await page.evaluate((fid) => window.__shimai.getState().furniture.find((x) => x.id === fid), id);
    check(`pulled ${label}: it moved, on the floor`, (f1.x !== f0.x || f1.z !== f0.z) && !f1.restsOn, { f0, f1 });
  }
  await finish(app);
}

const SCENARIOS = { handles, phone, topview, ontop, doors, edges, copyphone };
const wanted = process.argv.slice(2);
for (const [name, fn] of Object.entries(SCENARIOS)) {
  if (wanted.length && !wanted.includes(name)) continue;
  try {
    await fn();
  } catch (err) {
    check(`${name} ran to the end`, false, String(err?.stack || err));
  }
}
console.log(failures ? `\nFAILED (${failures})` : '\nall passed');
process.exit(failures ? 1 : 0);
