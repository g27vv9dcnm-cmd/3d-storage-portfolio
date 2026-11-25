// Sloped ceilings in 3D (design 2026-11-11 §1–§2): the walls' tops and their 廻り縁 follow the ceiling (a sloped wall
// stands at its low height, the walls across it rise with the slope), the sloped parts of the ceiling are drawn facing
// down into the room (the flat part stays open), two slopes meet where they are equal, an L's wall slopes as a
// rectangle's, a selected piece whose top is above the ceiling is red, and a change of the slopes (another page, or
// this one) redraws the room. A room without slopes draws no ceiling.
// Screenshots for review: test/out/scene-*-slope-*.png
//   node test/scene/slope.mjs [phone|desktop]      exit code 1 on any failure
import { sampleSloped, loadSample, screenshot } from '../browser.mjs';
import { launchScene, waitIdle, cover, INSETS } from './lib.mjs';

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
const near = (a, b, tol = 0.05) => typeof a === 'number' && Math.abs(a - b) <= tol;
const act = (page, src, ...params) => page.evaluate(([s, p]) => new Function('s', 'p', s)(window.__shimai, p), [src, params]);
const ceilingAt = (page, x, z) => act(page, 'return s.scene.debugCeilingAt(p[0], p[1]);', x, z);
const wallTop = (page, id, t) => act(page, 'return s.scene.debugWallTop(p[0], p[1]);', id, t);
const info = (page) => act(page, 'return s.scene.debugInfo();');
const settle = async (page) => {
  await page.waitForTimeout(40);
  await waitIdle(page);
};
async function shot(page, name) {
  files.push(await screenshot(page, name));
}

// back wall: 120 cm at the wall, the flat 240 cm from 140 cm in (k = 120 / 140)
const K = 120 / 140;
async function attic(device) {
  const mobile = device === 'phone';
  const app = await launchScene({ mobile, seed: await sampleSloped() });
  const { page } = app;
  try {
    const i0 = await info(page);
    check(`${device}: the rectangle with a slope is drawn by its four walls`, JSON.stringify(i0.walls) === JSON.stringify(['back', 'right', 'front', 'left']), i0.walls);
    // the ceiling as drawn
    for (const [x, z, want] of [[0, -134, 120 + K], [0, -100, 120 + 35 * K], [-150, -60, 120 + 75 * K], [170, 0, 120 + 135 * K]]) {
      check(`${device}: the ceiling over (${x}, ${z}) is ${want.toFixed(2)} cm`, near(await ceilingAt(page, x, z), want, 0.1), await ceilingAt(page, x, z));
    }
    for (const [x, z] of [[0, 10], [0, 100], [-170, 130]]) {
      check(`${device}: no ceiling drawn over the flat part (${x}, ${z})`, await ceilingAt(page, x, z) === null, await ceilingAt(page, x, z));
    }
    // the walls' tops
    check(`${device}: the back wall stands 120 cm`, near(await wallTop(page, 'back', 180), 120) && near(await wallTop(page, 'back', 20), 120),
      [await wallTop(page, 'back', 180), await wallTop(page, 'back', 20)]);
    check(`${device}: the right wall rises with the slope (70 cm in: ${(120 + 70 * K).toFixed(1)})`, near(await wallTop(page, 'right', 70), 120 + 70 * K, 0.1),
      await wallTop(page, 'right', 70));
    check(`${device}: …and is flat beyond it`, near(await wallTop(page, 'right', 200), 240), await wallTop(page, 'right', 200));
    check(`${device}: the left wall rises the other way along it (200 cm from the front: 70 cm in)`, near(await wallTop(page, 'left', 200), 120 + 70 * K, 0.1),
      await wallTop(page, 'left', 200));
    check(`${device}: the front wall stands 240 cm`, near(await wallTop(page, 'front', 180), 240), await wallTop(page, 'front', 180));

    const ins = INSETS[device];
    await cover(page, ins.peek);
    await act(page, 's.actions.back(); s.actions.back(); s.actions.back();');
    await settle(page);
    await shot(page, `scene-${device}-slope-overview`);
    check(`${device}: the overview (above the flat ceiling) leaves the room open`, (await info(page)).ceilingShown === false);
    await cover(page, ins.half);
    for (const id of ['f-chest', 'f-colorbox', 'f-bookshelf']) {
      await act(page, 's.actions.selectFurniture(p[0]);', id);
      await settle(page);
      const i = await info(page);
      check(`${device}: focused on ${id} (camera ${(i.camera.y * 100).toFixed(0)} cm high, under 240): the ceiling shows`, i.ceilingShown === (i.camera.y < 2.4), i.camera);
      await shot(page, `scene-${device}-slope-focus-${id}`);
    }
    await cover(page, ins.peek);
    await act(page, 's.actions.back(); s.actions.back(); s.actions.back();');
    await settle(page);
    await act(page, 's.actions.setCameraPreset("top");');
    await settle(page);
    await shot(page, `scene-${device}-slope-top`);
    await act(page, 's.actions.setCameraPreset("perspective");');
    await settle(page);

    // red when its top is above the ceiling over it (the 本棚: 180 cm at the wall, under 120), not the タンス (110)
    await cover(page, ins.half);
    await act(page, 's.actions.setMode("edit");');
    await settle(page);
    await act(page, 's.sceneCallbacks.onEditSelect(p[0]);', 'f-bookshelf');
    await settle(page);
    check(`${device}: the 本棚 is red (above the ceiling)`, (await info(page)).selectedOverlap === true);
    await shot(page, `scene-${device}-slope-edit-bookshelf`);
    await act(page, 's.sceneCallbacks.onEditSelect(p[0]);', 'f-chest');
    await settle(page);
    check(`${device}: the タンス is not`, (await info(page)).selectedOverlap === false);
    await act(page, 's.actions.setMode("view");');
    await settle(page);

    // the slopes changed: the room is drawn again
    const r = await act(page, `return s.actions.setRoomSlopes('sample-room', [{ wall: 'back', low: 120, run: 140 }, { wall: 'front', low: 160, run: 60 }]).then(() => 'ok', (e) => e.message);`);
    check(`${device}: setRoomSlopes`, r === 'ok', r);
    await page.waitForFunction(() => window.__shimai.scene.debugCeilingAt(0, 130) !== null, null, { timeout: 8000 }).catch(() => {});
    await settle(page);
    check(`${device}: …the front one is drawn (160 at the wall)`, near(await ceilingAt(page, 0, 134), 160 + 80 / 60, 0.1), await ceilingAt(page, 0, 134));
    check(`${device}: …the front wall stands 160 cm`, near(await wallTop(page, 'front', 180), 160), await wallTop(page, 'front', 180));
    check(`${device}: …the right wall is flat between them`, near(await wallTop(page, 'right', 150), 240), await wallTop(page, 'right', 150));
    check(`${device}: …and falls toward the front (10 cm in: ${(160 + 10 * 80 / 60).toFixed(1)})`, near(await wallTop(page, 'right', 260), 160 + 10 * 80 / 60, 0.1),
      await wallTop(page, 'right', 260));
    await cover(page, ins.peek);
    await act(page, 's.actions.back(); s.actions.back(); s.actions.back();');
    await settle(page);
    await shot(page, `scene-${device}-slope-two`);

    // flat again: no ceiling, the walls 240
    await act(page, `return s.actions.setRoomSlopes('sample-room', []);`);
    await page.waitForFunction(() => window.__shimai.scene.debugCeilingAt(0, -100) === null, null, { timeout: 8000 }).catch(() => {});
    check(`${device}: flat again: no ceiling drawn`, await ceilingAt(page, 0, -100) === null);
    if (app.consoleErrors.length) check(`${device}: console errors`, false, app.consoleErrors);
  } finally {
    await app.close();
  }
}

// Two slopes over one spot: the lower counts (back 120/140 and left 100/100) and they meet on the line where they are
// equal; an L with a slope on its right wall.
async function meetAndL(device) {
  const mobile = device === 'phone';
  let app = await launchScene({ mobile, seed: await sampleSloped([{ wall: 'back', low: 120, run: 140 }, { wall: 'left', low: 100, run: 100 }]) });
  try {
    const { page } = app;
    // 20 cm in from both: back 120 + 20·K, left 100 + 20·1.4
    const want = Math.min(120 + 20 * K, 100 + 20 * 1.4);
    check(`${device}: two slopes: the lower one counts (${want.toFixed(2)})`, near(await ceilingAt(page, -160, -115), want, 0.1), await ceilingAt(page, -160, -115));
    check(`${device}: …the back wall falls toward the left corner (10 cm from it: ${(100 + 10 * 1.4).toFixed(1)})`,
      near(await wallTop(page, 'back', 10), Math.min(120, 100 + 10 * 1.4), 0.1), await wallTop(page, 'back', 10));
    check(`${device}: …the left wall stands 100 cm`, near(await wallTop(page, 'left', 135), 100), await wallTop(page, 'left', 135));
    await act(page, 's.actions.back(); s.actions.back(); s.actions.back();');
    await cover(page, INSETS[device].peek);
    await settle(page);
    await shot(page, `scene-${device}-slope-meet`);
    if (app.consoleErrors.length) check(`${device}: console errors (meet)`, false, app.consoleErrors);
  } finally {
    await app.close();
  }
  app = await launchScene({ mobile, seed: await sampleSloped([{ wall: 'right', low: 140, run: 100 }], 'l') });
  try {
    const { page } = app;
    const i = await info(page);
    check(`${device}: an L with a slope keeps its six walls`, i.walls.length === 6, i.walls);
    check(`${device}: …its right wall stands 140 cm`, near(await wallTop(page, 'right', 80), 140), await wallTop(page, 'right', 80));
    check(`${device}: …the ceiling 30 cm in from it: 170`, near(await ceilingAt(page, 150, -100), 170, 0.1), await ceilingAt(page, 150, -100));
    check(`${device}: …the notch wall cl0001 rises along it`, near(await wallTop(page, 'cl0001', 50), 190, 0.1), await wallTop(page, 'cl0001', 50));
    await act(page, 's.actions.back(); s.actions.back(); s.actions.back();');
    await cover(page, INSETS[device].peek);
    await settle(page);
    await shot(page, `scene-${device}-slope-l`);
    if (app.consoleErrors.length) check(`${device}: console errors (L)`, false, app.consoleErrors);
  } finally {
    await app.close();
  }
}

// A room without slopes: nothing of this drawn.
async function flat(device) {
  const app = await launchScene({ mobile: device === 'phone', seed: structuredClone(await loadSample()) });
  try {
    check(`${device}: no slopes: no ceiling`, await ceilingAt(app.page, 0, -100) === null);
    check(`${device}: no slopes: walls 240`, near(await wallTop(app.page, 'back', 100), 240) || await wallTop(app.page, 'back', 100) === null);
  } finally {
    await app.close();
  }
}

for (const device of devices) {
  console.log(`[${device}]`);
  await attic(device);
  await meetAndL(device);
  if (device === 'desktop') await flat(device);
}
console.log(`\n${checks - failures} of ${checks} checks passed${failures ? `, ${failures} failed` : ''}`);
console.log(files.map((f) => `  ${f}`).join('\n'));
process.exitCode = failures ? 1 : 0;
