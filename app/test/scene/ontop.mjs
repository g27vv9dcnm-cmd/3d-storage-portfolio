// Furniture resting on another piece (家具の上に箱を置く): drawn on its support's top, dragged between the floor and
// the tops (mouse and touch), carried along by its support, tinted red where it cannot go, tappable in view mode,
// faded along with a support in front of the focused piece, and back on the floor once its support is gone.
// Screenshots for review: test/out/scene-*-ontop-*.png
//   node test/scene/ontop.mjs [phone|desktop]      exit code 1 on any failure
import { sampleWithCase, screenshot } from '../browser.mjs';
import { launchScene, waitIdle, cover, selection, tapAt, INSETS } from './lib.mjs';
import { touchDrag, mouseDrag } from './drag.mjs';

const args = process.argv.slice(2);
const devices = ['desktop', 'phone'].filter((d) => !args.some((a) => a === 'phone' || a === 'desktop') || args.includes(d));
const files = [];
let failures = 0;
let checks = 0;

function check(label, ok, detail) {
  checks += 1;
  if (ok) return;
  failures += 1;
  console.log(`  ✗ ${label}${detail === undefined ? '' : `  → ${JSON.stringify(detail)}`}`);
}

const act = (page, src, ...params) => page.evaluate(([s, p]) => new Function('s', 'p', s)(window.__shimai, p), [src, params]);
const pose = (page, id) => act(page, 'return s.scene.debugPiecePose(p[0]);', id);
const rec = (page, id) => act(page, `const f = s.getState().furniture.find((x) => x.id === p[0]);
  return f ? { x: f.x, z: f.z, rotation: f.rotation, height: f.height, restsOn: f.restsOn ?? null } : null;`, id);
const onTopOf = (page, sid, x, z) => act(page, 'return s.model.pointOnTop(s.getState().furniture.find((f) => f.id === p[0]), p[1], p[2]);', sid, x, z);

async function settle(page) {
  await page.waitForTimeout(60);
  await waitIdle(page);
}

async function shot(page, name) {
  await settle(page);
  files.push(await screenshot(page, name));
}

// Switches the page theme the way the app watches it (data-theme), and waits for the scene to redraw.
async function theme(page, value) {
  await page.evaluate((v) => document.documentElement.setAttribute('data-theme', v), value);
  await page.waitForFunction((v) => window.__shimai.getState().theme === v, value, { timeout: 5000 });
  await settle(page);
}

// True once the stored record of `id` passes `test` (an expression over f), false after the timeout.
async function until(page, id, test, timeout = 5000) {
  try {
    await page.waitForFunction(([fid, src]) => {
      const f = window.__shimai.getState().furniture.find((x) => x.id === fid);
      return !!f && new Function('f', `return (${src});`)(f);
    }, [id, test], { timeout, polling: 50 });
    return true;
  } catch {
    return false;
  }
}

// Drags piece `id` by the middle of its top face, so that this point lands on (x, z) of a surface h cm high.
async function dragTo(page, drag, id, { x, z, h }, { hold = false } = {}) {
  const c = { ...await pose(page, id), height: (await rec(page, id)).height };
  const from = await act(page, 'return s.scene.debugProject(p[0]);', { x: c.x, y: c.y + c.height, z: c.z });
  const to = await act(page, 'return s.scene.debugProject(p[0]);', { x, y: h + c.height, z });
  await drag(page, from, to, { steps: 12, hold });
  return to;
}

const overview = async (page) => {
  await act(page, 's.actions.back(); s.actions.back(); s.actions.back();');
  await settle(page);
};

// The タンス focused: the 小物ケース on its top is framed with it, inside the area the UI leaves uncovered.
async function chestFocusShowsCase(page) {
  await act(page, 's.actions.selectFurniture("f-chest");');
  await settle(page);
  const r = await act(page, 'return s.scene.debugScreenRect("f-case");');
  await overview(page);
  const ok = !!r && r.piece.left >= r.visible.left && r.piece.right <= r.visible.right
    && r.piece.top >= r.visible.top && r.piece.bottom <= r.visible.bottom;
  return { ok, r };
}

// 9b. view mode, the 小物ケース on the 本棚 and the 押し入れ focused: the 本棚 in front fades, and the box on it fades
// with it instead of hanging solid in the air, so a tap where the box shows reaches the 押し入れ behind. The box then
// goes back to where it was on the タンス.
async function ghostedSupport(page, mobile) {
  const device = mobile ? 'phone' : 'desktop';
  await act(page, 'return s.actions.placeFurniture("f-case", "f-bookshelf");');
  const placed = await until(page, 'f-case', 'f.restsOn === "f-bookshelf"');
  await act(page, 's.actions.selectFurniture("f-closet");');
  await settle(page);
  const ghosts = await act(page, 'return s.scene.debugInfo().ghosts;');
  check(`9b. ${device}: the 押し入れ focused, the 本棚 in front fades and the 小物ケース on it fades with it`,
    placed && ghosts.includes('f-bookshelf') && ghosts.includes('f-case'), { placed, ghosts });
  await shot(page, `scene-${device}-light-ontop-ghost`);
  const pt = await act(page, 'return s.scene.debugScreenPoint("f-case");');
  await tapAt(page, mobile, pt);
  await settle(page);
  const sel = await selection(page);
  check('…a tap where the box shows reaches the 押し入れ behind it', sel.furnitureId === 'f-closet', { pt, sel });
  await overview(page);
  await act(page, 'return s.actions.moveFurniture("f-case", { restsOn: "f-chest", x: 60, z: -105 });');
  const back = await until(page, 'f-case', 'f.restsOn === "f-chest" && f.x === 60 && f.z === -105');
  await settle(page);
  check('…(back on the タンス where it was)', back, await rec(page, 'f-case'));
}

async function desktop() {
  console.log('\n[desktop]');
  const app = await launchScene({ seed: await sampleWithCase() });
  const { page } = app;
  try {
    await cover(page, INSETS.desktop.peek);
    await overview(page);

    // 1. heights: the box on the タンス top, the タンス on the floor
    let c = await pose(page, 'f-case');
    const chest = await pose(page, 'f-chest');
    check('1. the 小物ケース is drawn on the タンス top (y 110)', c?.y === 110, c);
    check('…and the タンス on the floor (y 0)', chest?.y === 0, chest);
    await shot(page, 'scene-desktop-light-ontop-overview');
    await theme(page, 'dark');
    await shot(page, 'scene-desktop-dark-ontop-overview');
    await theme(page, 'light');
    await act(page, 's.actions.selectFurniture("f-case");');
    await shot(page, 'scene-desktop-light-ontop-focus');
    await overview(page);
    const framing = await chestFocusShowsCase(page);
    check('1b. the タンス focused: the 小物ケース on its top stays in view, clear of the top bar', framing.ok, framing.r);
    await ghostedSupport(page, false);

    await act(page, 's.actions.setMode("edit");');
    await settle(page);
    await act(page, 's.sceneCallbacks.onEditSelect("f-case");');
    await shot(page, 'scene-desktop-light-ontop-edit');

    // 2. off the top onto the floor in front of the タンス
    await dragTo(page, mouseDrag, 'f-case', { x: 45, z: -40, h: 0 });
    let ok = await until(page, 'f-case', 'f.restsOn === null');
    await settle(page);
    c = await pose(page, 'f-case');
    check('2. dragged to the floor at (45, −40) it stands on the floor', ok && c?.y === 0, { rec: await rec(page, 'f-case'), c });

    // 3. back onto the タンス (screenshot while it is held over the top)
    await dragTo(page, mouseDrag, 'f-case', { x: 45, z: -112.5, h: 110 }, { hold: true });
    await shot(page, 'scene-desktop-light-ontop-drag');
    const held = await pose(page, 'f-case');
    check('3. held over the タンス it is drawn on its top', held?.y === 110, held);
    await mouseDrag.release(page);
    ok = await until(page, 'f-case', 'f.restsOn === "f-chest"');
    await settle(page);
    c = await pose(page, 'f-case');
    let r = await rec(page, 'f-case');
    check('…dropped there it rests on the タンス (y 110, on its top)', ok && c?.y === 110 && await onTopOf(page, 'f-chest', r.x, r.z), { r, c });

    // 3b. pushed past the back of the タンス top (the pointer over the wall behind it): it stays on the top at the
    // back edge instead of going down behind it, into the タンス
    await dragTo(page, mouseDrag, 'f-case', { x: 45, z: -160, h: 110 }, { hold: true });
    await settle(page);
    c = await pose(page, 'f-case');
    check('3b. pushed past the back of the タンス top it stays on the top, at the back edge', c?.y === 110 && c?.z === -122.5, c);
    await mouseDrag.release(page);
    ok = await until(page, 'f-case', 'f.restsOn === "f-chest" && f.z === -122.5');
    check('…and is dropped there', ok, await rec(page, 'f-case'));

    // 3c. moved sideways off the top where the pointer shows only the wall behind (no floor to put it on): it stays
    // on the top at that edge
    await dragTo(page, mouseDrag, 'f-case', { x: 110, z: -122.5, h: 110 }, { hold: true });
    await settle(page);
    c = await pose(page, 'f-case');
    check('3c. moved past the right edge of the タンス top, with the wall behind, it stays on the top at that edge', c?.y === 110 && c?.x === 75, c);
    await mouseDrag.release(page);
    ok = await until(page, 'f-case', 'f.restsOn === "f-chest" && f.x === 75');
    check('…and is dropped there', ok, await rec(page, 'f-case'));

    // 4. onto the デスク, which stands turned at 270°
    await dragTo(page, mouseDrag, 'f-case', { x: 150, z: 40, h: 72 });
    ok = await until(page, 'f-case', 'f.restsOn === "f-desk"');
    await settle(page);
    c = await pose(page, 'f-case');
    r = await rec(page, 'f-case');
    check('4. dragged onto the turned デスク it rests there (y 72, on its top)', ok && c?.y === 72 && await onTopOf(page, 'f-desk', r.x, r.z), { r, c });

    // 5. the タンス dragged by its front carries the 小物ケース along
    await act(page, 'return s.actions.placeFurniture("f-case", "f-chest");');
    ok = await until(page, 'f-case', 'f.restsOn === "f-chest"');
    await settle(page);
    const caseBefore = await rec(page, 'f-case');
    const chestBefore = await rec(page, 'f-chest');
    await act(page, 's.sceneCallbacks.onEditSelect("f-chest");');
    await settle(page);
    const from = await act(page, 'return s.scene.debugProject(p[0]);', { x: 45, y: 55, z: -90 });
    const to = await act(page, 'return s.scene.debugProject(p[0]);', { x: 5, y: 55, z: -90 });
    await mouseDrag(page, from, to, { steps: 12 });
    ok = ok && await until(page, 'f-chest', `f.x === ${chestBefore.x - 40}`);
    ok = ok && await until(page, 'f-case', `f.x === ${caseBefore.x - 40}`);
    await settle(page);
    const chestAfter = await rec(page, 'f-chest');
    const caseAfter = await rec(page, 'f-case');
    c = await pose(page, 'f-case');
    // (a drag snaps to whole cm, so z may move by half a cm: the box keeps its spot on the top all the same)
    check('5. dragging the タンス 40 cm left moves the 小物ケース with it, still on its top',
      ok && caseAfter.z - chestAfter.z === caseBefore.z - chestBefore.z && caseAfter.restsOn === 'f-chest'
      && c?.x === caseAfter.x && c?.z === caseAfter.z && c?.y === 110, { chestBefore, chestAfter, caseBefore, caseAfter, c });

    // 6. over the ベッド (which holds nothing) it goes onto the floor
    await act(page, 's.sceneCallbacks.onEditSelect("f-case");');
    await settle(page);
    await dragTo(page, mouseDrag, 'f-case', { x: -82.5, z: 87.5, h: 0 });
    ok = await until(page, 'f-case', 'f.restsOn === null');
    await settle(page);
    c = await pose(page, 'f-case');
    check('6. dropped over the ベッド it stands on the floor', ok && c?.y === 0, { rec: await rec(page, 'f-case'), c });

    // 7. a piece wider than the タンス top turns red over it and is refused with the reason
    const id = await act(page, 'return s.actions.addFurniture("custom");');
    await act(page, 'return s.actions.updateFurniture(p[0], { width: 100 });', id);
    await until(page, id, 'f.width === 100');
    await act(page, 's.sceneCallbacks.onEditSelect(p[0]);', id);
    await settle(page);
    const wideBefore = await rec(page, id);
    await act(page, `const ui = s.ui; const toast = ui.toast; window.__toasts = [];
      ui.toast = (m, o) => { window.__toasts.push(String(m)); return toast.call(ui, m, o); };`);
    const top = await rec(page, 'f-chest');
    await dragTo(page, mouseDrag, id, { x: top.x, z: top.z, h: 110 }, { hold: true });
    await settle(page);
    const info = await act(page, 'return s.scene.debugInfo();');
    check('7. held over the タンス top, the 100 cm piece is tinted red', info.selectedOverlap === true, info.selectedOverlap);
    await shot(page, 'scene-desktop-light-ontop-red');
    await mouseDrag.release(page);
    let toasts = [];
    try {
      await page.waitForFunction(() => window.__toasts.some((m) => m.includes('からはみ出すため、載せられません。')), null, { timeout: 5000 });
    } catch { /* reported below */ }
    toasts = await page.evaluate(() => window.__toasts);
    await page.waitForTimeout(500); // the scene puts a refused piece back after 400 ms
    await settle(page);
    const wideAfter = await rec(page, id);
    c = await pose(page, id);
    check('…released there it stays on the floor where it was, with the reason',
      toasts.some((m) => m.includes('からはみ出すため、載せられません。')) && wideAfter.restsOn === null
      && wideAfter.x === wideBefore.x && wideAfter.z === wideBefore.z && c?.y === 0 && c?.x === wideBefore.x, { toasts, wideBefore, wideAfter, c });
    const red = await act(page, 'return s.scene.debugInfo().selectedOverlap;');
    check('…and is no longer red', red === false, red);

    // 7b. held over the タンス top again, then pushed on past its back (the pointer over the wall): too wide to stay
    // on that top, the piece is not left hanging in the air
    await dragTo(page, mouseDrag, id, { x: top.x, z: top.z, h: 110 }, { hold: true });
    const wall = await act(page, 'return s.scene.debugProject(p[0]);', { x: top.x, y: 110 + wideBefore.height, z: -170 });
    await page.mouse.move(wall.x, wall.y, { steps: 6 });
    await settle(page);
    c = await pose(page, id);
    check('7b. …pushed on past the back of the top, over the wall, it is not left in the air',
      c?.y === 0 || (c?.y === 110 && await onTopOf(page, 'f-chest', c.x, c.z)), c);
    await page.keyboard.press('Escape');
    await mouseDrag.release(page);
    await settle(page);

    // 7c. a small スチールラック (a contact shadow under each post) in the back-left corner of the タンス top: none of
    // its shadows hangs past the edges of the top, while on the floor they reach past its feet
    const rack = await act(page, 'return s.actions.addFurniture("steelrack");');
    await act(page, 'return s.actions.updateFurniture(p[0], { width: 40, depth: 30, height: 60 });', rack);
    await until(page, rack, 'f.width === 40 && f.depth === 30 && f.height === 60');
    await settle(page);
    const rf = await rec(page, rack);
    const [hx, hz] = rf.rotation % 180 === 0 ? [20, 15] : [15, 20];
    const floorGrids = await act(page, 'return s.scene.debugContact(p[0]);', rack);
    check('7c. a small スチールラック on the floor: a contact shadow under each post, reaching past its feet',
      floorGrids?.length >= 4 && floorGrids.some((g) => g.x0 < rf.x - hx - 1 || g.x1 > rf.x + hx + 1 || g.z0 < rf.z - hz - 1 || g.z1 > rf.z + hz + 1),
      { rf, floorGrids });
    const t = await act(page, 'const f = s.getState().furniture.find((x) => x.id === "f-chest"); return { x: f.x, z: f.z, w: f.width, d: f.depth, rotation: f.rotation };');
    const [tx, tz] = t.rotation % 180 === 0 ? [t.w / 2, t.d / 2] : [t.d / 2, t.w / 2];
    const edge = { x0: t.x - tx, x1: t.x + tx, z0: t.z - tz, z1: t.z + tz };
    await act(page, 'return s.actions.moveFurniture(p[0], { restsOn: "f-chest", x: p[1], z: p[2] });', rack, edge.x0 + hx, edge.z0 + hz);
    ok = await until(page, rack, 'f.restsOn === "f-chest"');
    await settle(page);
    const topGrids = await act(page, 'return s.scene.debugContact(p[0]);', rack);
    check('…in the back-left corner of the タンス top, none of its shadows hangs past the edges of the top',
      ok && topGrids?.length === floorGrids?.length && topGrids.every((g) => g.x0 >= edge.x0 - 0.05 && g.x1 <= edge.x1 + 0.05
        && g.z0 >= edge.z0 - 0.05 && g.z1 <= edge.z1 + 0.05), { rec: await rec(page, rack), edge, topGrids });
    await act(page, 'return s.store.deleteFurniture(p[0]);', rack);
    await page.waitForFunction((fid) => !window.__shimai.getState().furniture.some((f) => f.id === fid), rack, { timeout: 5000 });
    await settle(page);

    // 10. a support that disappears (another device deleted it): the box is drawn and dragged as floor-standing
    await act(page, 'return s.actions.placeFurniture("f-case", "f-chest");');
    await until(page, 'f-case', 'f.restsOn === "f-chest"');
    await settle(page);
    c = await pose(page, 'f-case');
    check('10. (back on the タンス, y 110)', c?.y === 110, c);
    await act(page, 'return s.store.deleteFurniture("f-chest");');
    await page.waitForFunction(() => !window.__shimai.getState().furniture.some((f) => f.id === 'f-chest'), null, { timeout: 5000 });
    await settle(page);
    c = await pose(page, 'f-case');
    check('…the タンス deleted through the store: the 小物ケース is drawn on the floor', c?.y === 0, c);
    await act(page, 's.sceneCallbacks.onEditSelect("f-case");');
    await settle(page);
    await dragTo(page, mouseDrag, 'f-case', { x: 60, z: -60, h: 0 });
    ok = await until(page, 'f-case', 'f.restsOn === null');
    check('…and dragging it on the floor stores it as floor-standing', ok, await rec(page, 'f-case'));

    // 11.
    check('11. desktop: no console errors', app.consoleErrors.length === 0, app.consoleErrors);
  } finally {
    await app.close();
  }
}

async function phone() {
  console.log('\n[phone]');
  const app = await launchScene({ mobile: true, seed: await sampleWithCase() });
  const { page } = app;
  try {
    await cover(page, INSETS.phone.peek);
    await overview(page);
    await shot(page, 'scene-phone-light-ontop-overview');
    await theme(page, 'dark');
    await shot(page, 'scene-phone-dark-ontop-overview');
    await theme(page, 'light');
    await cover(page, INSETS.phone.half);
    const framing = await chestFocusShowsCase(page);
    check('1b. phone, sheet half open, the タンス focused: the 小物ケース on its top stays in view', framing.ok, framing.r);
    await cover(page, INSETS.phone.peek);
    await settle(page);

    // 9. view mode: tap the 小物ケース on the タンス, then its 2段目
    let pt = await act(page, 'return s.scene.debugScreenPoint("f-case");');
    await tapAt(page, true, pt);
    await settle(page);
    let sel = await selection(page);
    check('9. a tap on the 小物ケース on the タンス selects it', sel.furnitureId === 'f-case' && !sel.cellId, { pt, sel });
    await cover(page, INSETS.phone.half);
    await settle(page);
    pt = await act(page, 'return s.scene.debugScreenPoint("f-case", "cs2");');
    await tapAt(page, true, pt);
    await settle(page);
    sel = await selection(page);
    const open = await act(page, 'return s.scene.debugInfo().openCellId;');
    check('…a tap on its 2段目 selects and opens that drawer', sel.furnitureId === 'f-case' && sel.cellId === 'cs2' && open === 'cs2', { pt, sel, open });
    await shot(page, 'scene-phone-light-ontop-open');
    await cover(page, INSETS.phone.peek);
    await overview(page);
    await ghostedSupport(page, true);

    // 8. edit mode: touch-drag it off the タンス onto the floor
    await cover(page, INSETS.phone.peek);
    await overview(page);
    await act(page, 's.actions.setMode("edit");');
    await settle(page);
    await act(page, 's.sceneCallbacks.onEditSelect("f-case");');
    await settle(page);
    await dragTo(page, touchDrag, 'f-case', { x: 45, z: -40, h: 0 });
    const ok = await until(page, 'f-case', 'f.restsOn === null');
    await settle(page);
    const c = await pose(page, 'f-case');
    check('8. touch-dragged off the タンス it stands on the floor', ok && c?.y === 0, { rec: await rec(page, 'f-case'), c });

    check('11. phone: no console errors', app.consoleErrors.length === 0, app.consoleErrors);
  } finally {
    await app.close();
  }
}

for (const d of devices) {
  try {
    await (d === 'phone' ? phone : desktop)();
  } catch (error) {
    check(`${d}: crashed`, false, String(error.stack || error).split('\n').slice(0, 4).join(' | '));
  }
}
console.log(files.join('\n'));
console.log(`\n${failures ? `FAILED ${failures}/${checks}` : `PASSED ${checks} checks`}`);
process.exit(failures ? 1 : 0);
