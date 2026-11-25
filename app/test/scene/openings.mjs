// Doors and windows in the 3D scene (design 2026-11-12): a wall has a hole for each of its openings (and is whole
// beside, under and over them), the baseboard stops at a door, frames, leaves and panes stand in the holes and hide
// with a wall that is cut away, the floor an inward door sweeps shows in edit mode only, a piece standing in it is
// tinted as one overlapping another, and the scene follows the room's list (another page adds or removes one). In a
// room with an outline the same on a wall of the notch and on a slanted wall.
// Screenshots for review: test/out/scene-*-openings-*.png
//   node test/scene/openings.mjs [phone|desktop]      exit code 1 on any failure
import { loadSample, sampleShaped, screenshot } from '../browser.mjs';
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

const act = (page, src, ...params) => page.evaluate(([s, p]) => new Function('s', 'p', s)(window.__shimai, p), [src, params]);
const ray = (page, from, to, only = null) => act(page, 'return s.scene.debugRoomRay(p[0], p[1], p[2]);', from, to, only);
const openings = (page) => act(page, 'return s.scene.debugOpenings();');
const info = (page) => act(page, 'return s.scene.debugInfo();');
const settle = async (page) => { await waitIdle(page); };

// The sample room is 360 × 270 (x −180…180, z −135…135). The openings stand where its furniture leaves the walls free:
// a door at the right end of the back wall (x 90…170), a small window over the chest (x 15…75, 150…210 above the
// floor), a window on the right wall over the desk (z −85…80, 90…200) and a tall window on the front wall (x 170…5).
const DOOR = { id: 'odoor1', kind: 'door', wall: 'back', offset: 270, width: 80, height: 200, sill: 0, swing: 'in', hinge: 'left' };
const SMALL = { id: 'osmall', kind: 'smallWindow', wall: 'back', offset: 195, width: 60, height: 60, sill: 150 };
const WIN = { id: 'owin01', kind: 'window', wall: 'right', offset: 50, width: 165, height: 110, sill: 90 };
const TALL = { id: 'otall1', kind: 'tallWindow', wall: 'front', offset: 10, width: 165, height: 180, sill: 0 };
const ALL = [DOOR, SMALL, WIN, TALL];

async function seeded() {
  const seed = structuredClone(await loadSample());
  seed.rooms['sample-room'].openings = structuredClone(ALL);
  return seed;
}

async function rectRoom(device) {
  const app = await launchScene({ mobile: device === 'phone', seed: await seeded() });
  const { page } = app;
  try {
    await cover(page, INSETS[device].peek);
    await settle(page);
    let o = await openings(page);
    check(`${device}: the openings are drawn, each on its wall`, JSON.stringify(o.list.map((x) => [x.id, x.kind, x.wall]).sort())
      === JSON.stringify(ALL.map((x) => [x.id, x.kind, x.wall]).sort()), o.list);
    const cut = (await info(page)).cutWalls;
    check(`${device}: the parts of a wall that is cut away are hidden with it, the others show`,
      cut.length > 0 && o.list.every((x) => x.shown === !cut.includes(x.wall)), { cut, list: o.list });
    check(`${device}: a door's wall has a frame, a leaf and a handle; a window's a sash and glass`,
      ['frame', 'leaf', 'metal'].every((k) => o.list.find((x) => x.id === 'odoor1').parts.includes(k))
      && ['sash', 'glass'].every((k) => o.list.find((x) => x.id === 'owin01').parts.includes(k)), o.list);
    check(`${device}: one inward door: one floor fan, hidden in view mode`, o.swings === 1 && o.swingsShown === false, o);

    // the back wall (z = −135)
    const body = (x, y) => ray(page, [x, y, 0], [x, y, -160], 'wall');
    const first = (x, y) => ray(page, [x, y, 0], [x, y, -160]);
    check(`${device}: the wall has a hole where the door is`, await body(130, 100) === null, await body(130, 100));
    check(`${device}: …and is whole beside it, over it and at the corner`,
      (await body(-40, 100))?.wall === 'back' && (await body(130, 220))?.wall === 'back' && (await body(176, 100))?.wall === 'back',
      [await body(-40, 100), await body(130, 220), await body(176, 100)]);
    check(`${device}: the inside face of the wall is where it was (135 from the middle)`, Math.abs((await body(-40, 100))?.at - 135) < 0.01, await body(-40, 100));
    check(`${device}: the leaf stands in the hole`, (await first(130, 100))?.part === 'leaf', await first(130, 100));
    check(`${device}: a hole for the small window, the wall under it`, await body(45, 180) === null && (await body(45, 120))?.wall === 'back');
    check(`${device}: glass in the small window`, (await first(45, 180))?.part === 'glass', await first(45, 180));
    // inside the wall (its middle is 4.5 cm behind its face, z = −139.5): the pieces it is built from have no faces
    // where they meet (those showed as hairlines on the wall), only the hole's two sides
    const inside = (x0, x1, y) => ray(page, [x0, y, -139.5], [x1, y, -139.5], 'wall');
    check(`${device}: no face inside the wall between the piece over the door and the wall beside it, or under the small window`,
      await inside(130, 80, 220) === null && await inside(45, -20, 120) === null && await inside(45, 100, 120) === null,
      [await inside(130, 80, 220), await inside(45, -20, 120), await inside(45, 100, 120)]);
    check(`${device}: …the door's hole has its two sides (at x 90 and 170)`,
      Math.abs((await inside(130, 80, 100))?.at - 40) < 0.01 && Math.abs((await inside(130, 176, 100))?.at - 40) < 0.01,
      [await inside(130, 80, 100), await inside(130, 176, 100)]);
    // the right wall (x = 180): the window at z −85…80, from 90 to 200 above the floor
    const side = (z, y, only = 'wall') => ray(page, [0, y, z], [210, y, z], only);
    check(`${device}: the window's hole on the right wall, the wall under and over it`,
      await side(0, 145) === null && (await side(0, 50))?.wall === 'right' && (await side(0, 225))?.wall === 'right',
      [await side(0, 145), await side(0, 50), await side(0, 225)]);
    check(`${device}: glass in it`, (await side(-40, 145, null))?.part === 'glass', await side(-40, 145, null));
    // the baseboard (6 cm high): none across the door or the tall window, one beside them and under the window
    const low = (from, to) => ray(page, from, to, 'trim');
    check(`${device}: no baseboard across the door or the tall window`,
      await low([130, 3, 0], [130, 3, -160]) === null && await low([90, 3, 0], [90, 3, 160]) === null,
      [await low([130, 3, 0], [130, 3, -160]), await low([90, 3, 0], [90, 3, 160])]);
    check(`${device}: the baseboard runs on beside the door and under the window`,
      (await low([-40, 3, 0], [-40, 3, -160]))?.wall === 'back' && (await low([0, 3, 0], [210, 3, 0]))?.wall === 'right'
      && (await low([-100, 3, 0], [-100, 3, 160]))?.wall === 'front');
    files.push(await screenshot(page, `scene-${device}-openings-view-light`));

    // edit mode: the floor fan shows; a piece in the door's swing is tinted like one overlapping another
    await act(page, 's.actions.setMode("edit");');
    await settle(page);
    o = await openings(page);
    check(`${device}: the floor fan shows in edit mode`, o.swingsShown === true, o);
    await act(page, 's.actions.selectFurniture("f-colorbox");');
    await settle(page);
    check(`${device}: a piece beside the door's swing is not tinted`, (await info(page)).selectedOverlap === false, await info(page));
    files.push(await screenshot(page, `scene-${device}-openings-edit-light`));
    // the hinge on the other side: the leaf now sweeps over the piece by the right wall
    await act(page, 'return s.actions.updateOpening("sample-room", "odoor1", { hinge: "right" });');
    await page.waitForFunction(() => window.__shimai.getState().room.openings.find((x) => x.id === 'odoor1')?.hinge === 'right', null, { timeout: 10000 });
    await settle(page);
    check(`${device}: a piece in the door's swing is tinted`, (await info(page)).selectedOverlap === true, await info(page));
    files.push(await screenshot(page, `scene-${device}-openings-swing-light`));
    // the door turned outward: clear again
    await act(page, 'return s.actions.updateOpening("sample-room", "odoor1", { swing: "out" });');
    await page.waitForFunction(() => window.__shimai.getState().room.openings.find((x) => x.id === 'odoor1')?.swing === 'out', null, { timeout: 10000 });
    await settle(page);
    o = await openings(page);
    check(`${device}: a door turned outward: no fan, the piece is clear`, o.swings === 0 && (await info(page)).selectedOverlap === false, o);

    // the scene follows the list
    await act(page, 'return s.actions.removeOpening("sample-room", "osmall");');
    await page.waitForFunction(() => window.__shimai.getState().room.openings.length === 3, null, { timeout: 10000 });
    await settle(page);
    check(`${device}: an opening taken away: the wall is whole there again`,
      (await openings(page)).list.length === 3 && (await body(45, 180))?.wall === 'back');
    const added = await act(page, 'return s.actions.addOpening("sample-room", "back", "slide");');
    await page.waitForFunction(() => window.__shimai.getState().room.openings.length === 4, null, { timeout: 10000 });
    await settle(page);
    o = await openings(page);
    check(`${device}: an opening added: it is drawn`, typeof added === 'string' && o.list.some((x) => x.id === added && x.kind === 'slide' && x.parts.includes('leaf')), o.list);
    // the 引き戸 stands in the middle of the back wall (x −45…45): two leaves, the right one nearer the room
    const leafL = await first(-25, 100), leafR = await first(25, 100);
    check(`${device}: a 引き戸 has two leaves that slide past each other (the right one 3.4 cm nearer the room)`,
      leafL?.part === 'leaf' && leafR?.part === 'leaf' && Math.abs(leafL.at - leafR.at - 3.4) < 0.05, [leafL, leafR]);
    await act(page, 's.actions.setMode("view");');
    await settle(page);
    check(`${device}: no console errors`, app.consoleErrors.length === 0, app.consoleErrors);
  } finally {
    await app.close();
  }
}

async function darkAndTop(device) {
  const app = await launchScene({ mobile: device === 'phone', seed: await seeded(), colorScheme: 'dark' });
  const { page } = app;
  try {
    await cover(page, INSETS[device].peek);
    await settle(page);
    files.push(await screenshot(page, `scene-${device}-openings-view-dark`));
    await act(page, 's.actions.setMode("edit"); s.actions.setCameraPreset("top");');
    await settle(page);
    files.push(await screenshot(page, `scene-${device}-openings-top-dark`));
    check(`${device} dark: drawn without console errors`, app.consoleErrors.length === 0, app.consoleErrors);
  } finally {
    await app.close();
  }
}

// An L-shaped room (the notch's walls cl0001: (180, 25) → (40, 25) and cl0002: (40, 25) → (40, 135)) and a trapezoid
// (its right wall slanted from (90, −135) to (180, 135)).
async function shapedRooms(device) {
  const seedL = await sampleShaped('l');
  seedL.rooms['sample-room'].openings = [
    { id: 'onotch', kind: 'slide', wall: 'cl0002', offset: 10, width: 90, height: 200, sill: 0 },
    { id: 'osmal2', kind: 'smallWindow', wall: 'cl0001', offset: 40, width: 60, height: 60, sill: 150 },
    { id: 'owin02', kind: 'window', wall: 'back', offset: 185, width: 165, height: 110, sill: 90 },
  ];
  let app = await launchScene({ mobile: device === 'phone', seed: seedL });
  try {
    const { page } = app;
    await cover(page, INSETS[device].peek);
    await settle(page);
    const o = await openings(page);
    check(`${device} L: the three openings are drawn, no fan for a sliding door`, o.list.length === 3 && o.swings === 0, o);
    // cl0002 stands at x = 40 with the room on its −x side: the sliding door at z 35…125
    const hole = await ray(page, [-20, 100, 80], [80, 100, 80], 'wall');
    const beside = await ray(page, [-20, 100, 29], [80, 100, 29], 'wall');
    const over = await ray(page, [-20, 220, 80], [80, 220, 80], 'wall');
    check(`${device} L: a hole in the notch's wall where its door is, the wall beside and over it`,
      hole === null && beside?.wall === 'cl0002' && over?.wall === 'cl0002' && Math.abs(over.at - 60) < 0.01, { hole, beside, over });
    check(`${device} L: the door's leaf in it`, (await ray(page, [-20, 100, 80], [80, 100, 80]))?.part === 'leaf');
    // cl0001 stands at z = 25 with the room on its −z side: the small window at x 140…80
    check(`${device} L: glass in the other notch wall's small window, the wall under it`,
      (await ray(page, [110, 180, -40], [110, 180, 60]))?.part === 'glass' && (await ray(page, [110, 120, -40], [110, 120, 60], 'wall'))?.wall === 'cl0001');
    await act(page, 's.actions.setMode("edit");');
    await settle(page);
    files.push(await screenshot(page, `scene-${device}-openings-l-light`));
    check(`${device} L: no console errors`, app.consoleErrors.length === 0, app.consoleErrors);
  } finally {
    await app.close();
  }
  const seedT = await sampleShaped('trapezoid');
  seedT.rooms['sample-room'].openings = [{ id: 'oslant', kind: 'window', wall: 'right', offset: 60, width: 120, height: 110, sill: 90 }];
  app = await launchScene({ mobile: device === 'phone', seed: seedT });
  try {
    const { page } = app;
    await cover(page, INSETS[device].peek);
    await settle(page);
    // the middle of the window on the slanted wall, and a ray through it along the wall's normal
    const hit = await act(page, `const m = s.model, r = s.getState().room;
      const o = m.placedOpenings(r)[0], w = o.line;
      const cx = (o.a.x + o.b.x) / 2, cz = (o.a.z + o.b.z) / 2;
      const at = (d, y) => [cx + d * w.nx, y, cz + d * w.nz];
      return { hole: s.scene.debugRoomRay(at(60, 145), at(-40, 145), 'wall'), under: s.scene.debugRoomRay(at(60, 50), at(-40, 50), 'wall'),
        glass: s.scene.debugRoomRay([o.a.x + 30 * w.ux + 60 * w.nx, 145, o.a.z + 30 * w.uz + 60 * w.nz], [o.a.x + 30 * w.ux - 40 * w.nx, 145, o.a.z + 30 * w.uz - 40 * w.nz]), beside: s.scene.debugRoomRay([o.a.x - 20 * w.ux + 60 * w.nx, 145, o.a.z - 20 * w.uz + 60 * w.nz],
          [o.a.x - 20 * w.ux - 40 * w.nx, 145, o.a.z - 20 * w.uz - 40 * w.nz], 'wall') };`);
    check(`${device} trapezoid: a hole in the slanted wall, the wall under and beside it, glass in it`,
      hit.hole === null && hit.under?.wall === 'right' && hit.beside?.wall === 'right' && hit.glass?.part === 'glass', hit);
    files.push(await screenshot(page, `scene-${device}-openings-trapezoid-light`));
    check(`${device} trapezoid: no console errors`, app.consoleErrors.length === 0, app.consoleErrors);
  } finally {
    await app.close();
  }
}

for (const device of devices) {
  console.log(`[${device}]`);
  for (const [name, run] of Object.entries({ rectRoom, darkAndTop, shapedRooms })) {
    try {
      await run(device);
    } catch (error) {
      check(`${device} ${name}: crashed`, false, String(error.stack || error).split('\n').slice(0, 4).join(' | '));
    }
  }
}

console.log(failures ? `\n${checks - failures} of ${checks} checks passed, ${failures} failed` : `\nPASSED ${checks} checks`);
for (const f of files) console.log(`  ${f}`);
process.exit(failures ? 1 : 0);
