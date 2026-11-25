// Rooms with an outline (部屋の形): the floor, the slab and the walls drawn from the outline (one wall per side, named
// by its id, a sharp corner cut off instead of a long spike), the walls cut away by their own lines and, in a room
// that turns in on itself (T, C, +, 12 corners, a mirrored L), also where they would hide part of the room from the
// camera, the cameras on the outline's bounding box (an outline away from the origin framed as the same room around
// it), a box in a compartment framed from inside the slanted wall in front of it, drags kept inside the outline (a box
// held on a top stays on it while the pointer is over the notch of an L), lids in a C and an L and a box in a
// compartment facing across a C as in a rectangle with the same wall behind them (the line of a wall across the room is
// not behind them), a piece focused while another page reshapes the room around it framed where it lands, a room of
// 12 corners with 25 pieces framed whole in the overview, and a すき間ワゴン slid out 1 cm short of the wall or the
// inner corner ahead of it as in a rectangle with the same wall in front (also after another page reshapes the room
// or moves it). A stored outline whose walls cross counts as none.
// Screenshots for review: test/out/scene-*-shape-*.png
//   node test/scene/shape.mjs [phone|desktop]      exit code 1 on any failure
//   node test/scene/shape.mjs only=wagons          these sections only (lRoom, boxInCloset, trapezoidAndCut, emptyRooms,
//                                                  concaveRooms, innerWalls, reshapedElsewhere, manyPieces, wagons)
import * as model from '../../js/model.js';
import { sampleShaped, sampleWithCase, sampleInCloset, screenshot } from '../browser.mjs';
import { launchScene, waitIdle, cover, selection, INSETS } from './lib.mjs';
import { touchDrag, mouseDrag } from './drag.mjs';

const args = process.argv.slice(2);
const devices = ['desktop', 'phone'].filter((d) => !args.some((a) => a === 'phone' || a === 'desktop') || args.includes(d));
const only = args.find((a) => a.startsWith('only='))?.slice(5).split(',') ?? null;
const files = [];
let failures = 0;
let checks = 0;
const T = 1793368800000;
const WALL_T = 9; // cm, js/scene.js
const corner = (id, x, z) => ({ id, x, z });
// the crossing outline of test/e2e/controller.mjs
const CROSSING = [corner('a', 0, 0), corner('b', 300, 0), corner('c', 300, 300), corner('d', 0, 300), corner('e', 400, 150)];

function check(label, ok, detail) {
  checks += 1;
  if (ok) return;
  failures += 1;
  console.log(`  ✗ ${label}${detail === undefined ? '' : `  → ${JSON.stringify(detail)}`}`);
}

const act = (page, src, ...params) => page.evaluate(([s, p]) => new Function('s', 'p', s)(window.__shimai, p), [src, params]);
const pose = (page, id) => act(page, 'return s.scene.debugPiecePose(p[0]);', id);
const rec = (page, id) => act(page, `const f = s.getState().furniture.find((x) => x.id === p[0]);
  return f ? { x: f.x, z: f.z, y: f.y ?? null, rotation: f.rotation, height: f.height, restsOn: f.restsOn ?? null,
    restsIn: f.restsIn ?? null } : null;`, id);
const info = (page) => act(page, 'return s.scene.debugInfo();');
// whether the stored record of `id` fits the current room (model.fitsAt)
const fits = (page, id) => act(page, `const st = s.getState();
  return s.model.fitsAt(st.furniture.find((x) => x.id === p[0]), st.room);`, id);
// a ray straight down at each (x, z) cm hits the floor
const floorAt = (page, pts) => act(page, `return p[0].map(([x, z]) =>
  (typeof s.scene.debugFloorAt === 'function' ? s.scene.debugFloorAt(x, z) : '(no debugFloorAt)'));`, pts);
// the walls the camera is cut by: its signed distance from the wall's line (positive inside, m) below 0.25 m
const cutByRule = (page) => act(page, `const c = s.scene.debugInfo().camera;
  return s.model.wallsOf(s.model.roomOutline(s.getState().room))
    .filter((w) => ((c.x * 100 - w.a.x) * w.nx + (c.z * 100 - w.a.z) * w.nz) / 100 < 0.25).map((w) => w.id);`);
// The walls the rule leaves standing that would hide part of the room from the camera, each with what it would hide:
// the segment from the camera to a sample point the camera has in view (inside the canvas) crosses the wall's line
// between its ends, from the floor to the full height. The sample points (room cm): the outline's corners (along their
// bisectors) and the middles of its walls, each pulled 5 cm inside, the floor points of a grid over the bounds at most
// 25 cm apart (the middles of its cells) inside the outline, and the top corners of the footprint of each piece that
// rests on nothing.
const hiding = (page) => act(page, `const st = s.getState();
  const outline = s.model.roomOutline(st.room);
  const walls = s.model.wallsOf(outline);
  const c = s.scene.debugInfo().camera;
  const cx = c.x * 100, cy = c.y * 100, cz = c.z * 100;
  const pts = [];
  const add = (x, z, what) => { if (s.model.pointInOutline(outline, x, z)) pts.push({ x, y: 0, z, what }); };
  walls.forEach((w, k) => {
    const v = walls[(k + walls.length - 1) % walls.length];
    const bx = v.nx + w.nx, bz = v.nz + w.nz, l = Math.hypot(bx, bz);
    add(w.a.x + (5 * bx) / l, w.a.z + (5 * bz) / l, 'corner ' + w.id);
    add((w.a.x + w.b.x) / 2 + 5 * w.nx, (w.a.z + w.b.z) / 2 + 5 * w.nz, 'wall ' + w.id);
  });
  const b = s.model.outlineBounds(outline);
  const nx = Math.ceil((b.x1 - b.x0) / 25), nz = Math.ceil((b.z1 - b.z0) / 25);
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
    add(b.x0 + ((i + 0.5) * (b.x1 - b.x0)) / nx, b.z0 + ((j + 0.5) * (b.z1 - b.z0)) / nz, 'floor');
  }
  const byId = new Map(st.roomFurniture.map((f) => [f.id, f]));
  for (const f of st.roomFurniture) {
    if (s.model.supportOf(f, byId)) continue;
    const y = s.model.effectiveY(f, byId) + f.height;
    for (const q of s.model.footprintCorners(f)) pts.push({ x: q.x, y, z: q.z, what: f.name });
  }
  const r = document.querySelector('canvas').getBoundingClientRect();
  const seen = (p) => {
    const q = s.scene.debugProject(p);
    return !!q && q.x >= r.left && q.x <= r.right && q.y >= r.top && q.y <= r.bottom;
  };
  const out = {};
  for (const w of walls) {
    const sc = (cx - w.a.x) * w.nx + (cz - w.a.z) * w.nz;
    if (sc / 100 < 0.25) continue;
    const ac = (cx - w.a.x) * w.ux + (cz - w.a.z) * w.uz;
    for (const p of pts) {
      const sp = (p.x - w.a.x) * w.nx + (p.z - w.a.z) * w.nz;
      if (sp >= -0.01) continue;
      const t = sc / (sc - sp);
      const along = ac + t * ((p.x - w.a.x) * w.ux + (p.z - w.a.z) * w.uz - ac);
      const y = cy + t * (p.y - cy);
      if (along < 0 || along > w.length || y < 0 || y > st.room.height || !seen(p)) continue;
      (out[w.id] ??= []).push(p.what + ' (' + Math.round(p.x) + ', ' + Math.round(p.y) + ', ' + Math.round(p.z) + ')');
    }
  }
  return out;`);
// The walls that should be cut: by the rule, and where they would hide part of the room.
const cutWanted = async (page) => [...new Set([...await cutByRule(page), ...Object.keys(await hiding(page))])];
// Which way the camera looks at its target, seen from above (degrees).
const azimuth = async (page) => {
  const c = (await info(page)).camera;
  return Math.atan2(c.x - c.tx, c.z - c.tz) / (Math.PI / 180);
};
const near = (a, b, eps = 1e-6) => !!a && Object.keys(b).every((k) => Math.abs(a[k] - b[k]) < eps);
const sameSet = (a, b) => Array.isArray(a) && a.length === b.length && [...a].sort().join() === [...b].sort().join();

async function settle(page) {
  await page.waitForTimeout(60);
  await waitIdle(page);
}

// Switches the page theme the way the app watches it (data-theme), and waits for the scene to redraw.
async function theme(page, value) {
  await page.evaluate((v) => document.documentElement.setAttribute('data-theme', v), value);
  await page.waitForFunction((v) => window.__shimai.getState().theme === v, value, { timeout: 5000 });
  await settle(page);
}

// One picture in the light theme and one in the dark theme.
async function shots(page, device, name) {
  for (const t of ['light', 'dark']) {
    if (t === 'dark') await theme(page, 'dark');
    await settle(page);
    files.push(await screenshot(page, `scene-${device}-shape-${name}-${t}`));
  }
  await theme(page, 'light');
}

// True once the stored record of `id` passes `test` (an expression over f), false after the timeout.
async function until(page, id, test, timeout = 10000) {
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

const overview = async (page) => {
  await act(page, 's.actions.back(); s.actions.back(); s.actions.back(); s.actions.back();');
  await settle(page);
};

// The top view of edit mode, and back to the overview of view mode.
async function topView(page) {
  await act(page, 's.actions.setMode("edit"); s.actions.setCameraPreset("top");');
  await settle(page);
}
async function viewMode(page) {
  await act(page, 's.actions.setCameraPreset("perspective"); s.actions.setMode("view");');
  await settle(page);
  await overview(page);
}

// Drags piece `id` by the middle of its top face, so that this point lands on (x, z) of a surface h cm high.
async function dragTo(page, drag, id, { x, z, h }, { hold = false, steps = 12 } = {}) {
  const c = { ...await pose(page, id), height: (await rec(page, id)).height };
  const from = await act(page, 'return s.scene.debugProject(p[0]);', { x: c.x, y: c.y + c.height, z: c.z });
  const to = await act(page, 'return s.scene.debugProject(p[0]);', { x, y: h + c.height, z });
  await drag(page, from, to, { steps, hold });
  return to;
}

// The L of sampleShaped('l'), with the 小物ケース of sampleWithCase on the デスク and a 壁の棚 on the back wall.
async function lSeed() {
  const seed = await sampleShaped('l');
  const withCase = await sampleWithCase();
  seed.furniture['f-case'] = { ...withCase.furniture['f-case'], x: 150, z: 0, restsOn: 'f-desk' };
  for (const id of ['i-case-1', 'i-case-2']) seed.items[id] = withCase.items[id];
  seed.furniture['f-wshelf'] = {
    ...model.createFurniture('wallshelf'), roomId: 'sample-room', x: 60, z: -127.25, rotation: 0, y: 120,
    sample: true, createdAt: T + 10, updatedAt: T + 10,
  };
  return seed;
}

// The 押し入れ alone in a room whose wall `right` slants in front of it, a 収納ボックス in its 下段.
async function closetSeed() {
  const seed = await sampleInCloset();
  for (const id of Object.keys(seed.furniture)) if (id !== 'f-closet') delete seed.furniture[id];
  for (const [id, it] of Object.entries(seed.items)) if (it.furnitureId !== 'f-closet') delete seed.items[id];
  seed.furniture['f-obox'] = {
    ...model.createFurniture('openbox'), roomId: 'sample-room', x: -122.5, z: -9.5, rotation: 90,
    restsOn: 'f-closet', restsIn: 'cl3', sample: true, createdAt: T + 10, updatedAt: T + 10,
  };
  Object.assign(seed.rooms['sample-room'], {
    outline: [corner('back', -180, -135), corner('right', 35, -135), corner('front', -45, 135), corner('left', -180, 135)],
    width: 215, depth: 270,
  });
  return seed;
}

// Three empty rooms: an outline 0…600 × −135…135 (off the origin), a 600 × 270 room without an outline, and an
// outline with a 9.9° corner.
function emptySeed() {
  const room = (name, order, extra) => ({ name, height: 240, floor: 'oak', wall: '#e6e3dc', order, createdAt: T, updatedAt: T, ...extra });
  return {
    rooms: {
      'of-room': room('ずれた部屋', 0, { width: 600, depth: 270,
        outline: [corner('back', 0, -135), corner('right', 600, -135), corner('front', 600, 135), corner('left', 0, 135)] }),
      'pl-room': room('長い部屋', 1, { width: 600, depth: 270 }),
      'sh-room': room('とがった部屋', 2, { width: 360, depth: 63,
        outline: [corner('back', -180, -135), corner('right', 180, -135), corner('left', -180, -72)] }),
    },
    furniture: {},
    items: {},
  };
}

async function lRoom(device) {
  const mobile = device === 'phone';
  const D = device;
  const app = await launchScene({ mobile, seed: await lSeed() });
  const { page } = app;
  const drag = mobile ? touchDrag : mouseDrag;
  try {
    await cover(page, INSETS[device].peek);
    await overview(page);

    // 1. the L: its six walls by id, its bounds, a floor only inside it, the デスク where reshapeRoom put it
    let i = await info(page);
    check(`1. ${D} L: the walls back, right, cl0001, cl0002, front, left`,
      JSON.stringify(i.walls) === JSON.stringify(['back', 'right', 'cl0001', 'cl0002', 'front', 'left']), i.walls);
    check('…roomBox (−180, 180, −135, 135)', near(i.roomBox, { x0: -180, x1: 180, z0: -135, z1: 135 }), i.roomBox);
    const floor = await floorAt(page, [[0, 0], [-100, 100], [150, -100], [100, 80], [170, 130], [200, 0]]);
    check('…a floor at (0, 0), (−100, 100), (150, −100); none at (100, 80), (170, 130), (200, 0)',
      JSON.stringify(floor) === JSON.stringify([true, true, true, false, false, false]), floor);
    const desk = await pose(page, 'f-desk');
    check('…the デスク at (150, 0, −35)', near(desk, { x: 150, y: 0, z: -35 }), desk);

    // 2. the overview cuts exactly the walls whose lines the camera is beyond or near, and those that would hide part
    // of the room
    i = await info(page);
    const want = await cutWanted(page);
    check(`2. ${D} L overview: cut walls ${JSON.stringify(i.cutWalls)} are those the camera is cut by`,
      want.length > 0 && sameSet(i.cutWalls, want), { cut: i.cutWalls, want, camera: i.camera });
    await shots(page, D, 'l-overview');

    // 3. edit mode, top view: all six cut
    await topView(page);
    i = await info(page);
    check(`3. ${D} L top view (edit): all six walls cut`,
      sameSet(i.cutWalls, ['back', 'right', 'cl0001', 'cl0002', 'front', 'left']), i.cutWalls);
    await shots(page, D, 'l-top');
    await act(page, 's.actions.setCameraPreset("perspective");');
    await settle(page);

    // 4. drags kept in the L: the タンス towards the notch
    await act(page, 's.sceneCallbacks.onEditSelect("f-chest");');
    await settle(page);
    await dragTo(page, drag, 'f-chest', { x: 100, z: 80, h: 0 });
    let ok = await until(page, 'f-chest', 'f.x !== 45 || f.z !== -112.5');
    await settle(page);
    let r = await rec(page, 'f-chest');
    check(`4. ${D} L edit: the タンス dragged towards (100, 80) (${mobile ? 'touch' : 'mouse'}) is stored where it fits the L`,
      ok && await fits(page, 'f-chest'), { ok, r });

    // 5. the 壁の棚 keeps its height through the drag and lands where it fits the L
    await act(page, 's.sceneCallbacks.onEditSelect("f-wshelf");');
    await settle(page);
    const from = await act(page, 'return s.scene.debugProject(p[0]);', { x: 60, y: 139, z: -127.25 });
    const to = await act(page, 'return s.scene.debugProject(p[0]);', { x: 100, y: 139, z: 80 });
    await drag(page, from, to, { steps: 12, hold: true });
    await settle(page);
    const held = await pose(page, 'f-wshelf');
    check(`5. ${D} L edit: the 壁の棚 held over (100, 80) stays at y 120`, held?.y === 120, held);
    await drag.release(page);
    ok = await until(page, 'f-wshelf', 'f.x !== 60 || f.z !== -127.25');
    await settle(page);
    r = await rec(page, 'f-wshelf');
    check('…dropped, it is stored at y 120, on nothing, where it fits the L',
      ok && r?.y === 120 && r.restsOn === null && r.restsIn === null && await fits(page, 'f-wshelf'), { ok, r });

    // 6. a box held on a top stays on it while the pointer is over the notch (no floor there). The pointer gets there
    // in one move: in steps it first passes over the floor under the デスク, which is inside the L, and the box goes
    // down there and stays on the floor, as at any wall.
    await act(page, 's.sceneCallbacks.onEditSelect("f-case");');
    await settle(page);
    await dragTo(page, drag, 'f-case', { x: 150, z: 80, h: 0 }, { steps: 1 });
    ok = await until(page, 'f-case', 'f.z !== 0 || f.restsOn !== "f-desk"');
    await settle(page);
    r = await rec(page, 'f-case');
    check(`6. ${D} L edit: the 小物ケース moved until the pointer is over (150, 20, 80), beyond cl0001, stays on the デスク (z 12.5)`,
      ok && r?.restsOn === 'f-desk' && r.z === 12.5, { ok, r });

    // 7. a stored outline whose walls cross counts as none: today's four walls
    const before = await act(page, 'return s.getState().room.updatedAt;');
    await act(page, 'return s.store.updateRoom("sample-room", { outline: p[0] });', CROSSING);
    await page.waitForFunction((t) => window.__shimai.getState().room?.updatedAt !== t, before, { timeout: 10000 });
    await settle(page);
    i = await info(page);
    check(`7. ${D}: a crossing outline written to the store draws the walls back, front, left, right`,
      JSON.stringify(i.walls) === JSON.stringify(['back', 'front', 'left', 'right']), i.walls);

    check(`8. ${D} L: no console errors`, app.consoleErrors.length === 0, app.consoleErrors);
  } finally {
    await app.close();
  }
}

async function boxInCloset(device) {
  const mobile = device === 'phone';
  const D = device;
  const ins = INSETS[device];
  const app = await launchScene({ mobile, seed: await closetSeed() });
  const { page } = app;
  // the camera (room cm): inside the outline, its signed distance from the wall `right`, its local z before the 押し入れ
  const camera = () => act(page, `const c = s.scene.debugInfo().camera;
    const x = c.x * 100, z = c.z * 100;
    const st = s.getState();
    const outline = s.model.roomOutline(st.room);
    const w = s.model.wallsOf(outline).find((v) => v.id === 'right');
    const closet = st.furniture.find((f) => f.id === 'f-closet');
    return { x, z, inside: s.model.pointInOutline(outline, x, z), right: (x - w.a.x) * w.nx + (z - w.a.z) * w.nz,
      lz: s.model.toLocal(closet, x, z).lz };`);
  try {
    await cover(page, mobile ? ins.peek : ins.half);
    await overview(page);
    await act(page, 's.actions.selectFurniture("f-obox");');
    await settle(page);
    const sel = await selection(page);
    let cam = await camera();
    check(`9. ${D}: the 収納ボックス in the 下段 selected${mobile ? ' (sheet at peek)' : ''}: the camera inside the room, ≥ 9.5 cm off the slanted wall, in front of the 押し入れ`,
      sel.furnitureId === 'f-obox' && cam.inside && cam.right >= 9.5 && cam.lz > 40, { sel, cam });
    files.push(await screenshot(page, `scene-${D}-shape-box-light`));
    if (mobile) {
      await cover(page, ins.half);
      await settle(page);
      cam = await camera();
      check('…the sheet at half: still inside, ≥ 9.5 cm off the slanted wall, in front of the 押し入れ',
        cam.inside && cam.right >= 9.5 && cam.lz > 40, cam);
      files.push(await screenshot(page, `scene-${D}-shape-box-half-light`));
    }
    check(`…${D}: no console errors`, app.consoleErrors.length === 0, app.consoleErrors);
  } finally {
    await app.close();
  }
}

async function trapezoidAndCut(device) {
  const mobile = device === 'phone';
  const D = device;
  for (const kind of ['trapezoid', 'cut']) {
    const app = await launchScene({ mobile, seed: await sampleShaped(kind) });
    const { page } = app;
    try {
      await cover(page, INSETS[device].peek);
      await overview(page);
      const i = await info(page);
      if (kind === 'trapezoid') {
        check(`10. ${D} 台形: four walls back, right, front, left`,
          JSON.stringify(i.walls) === JSON.stringify(['back', 'right', 'front', 'left']), i.walls);
        const floor = await floorAt(page, [[100, -100], [170, -100]]);
        check('…a floor at (100, −100), none at (170, −100)', JSON.stringify(floor) === JSON.stringify([true, false]), floor);
        const cb = await pose(page, 'f-colorbox');
        check('…the カラーボックス at (104, 0, −28.5)', near(cb, { x: 104, y: 0, z: -28.5 }), cb);
      } else {
        check(`11. ${D} 角を切った形: five walls`, Array.isArray(i.walls) && i.walls.length === 5, i.walls);
        const floor = await floorAt(page, [[90, 120], [175, 130]]);
        check('…a floor at (90, 120), none at (175, 130)', JSON.stringify(floor) === JSON.stringify([true, false]), floor);
      }
      const want = await cutWanted(page);
      check('…the overview cuts the walls the camera is cut by', want.length > 0 && sameSet(i.cutWalls, want), { cut: i.cutWalls, want });
      await shots(page, D, `${kind}-overview`);
      await topView(page);
      await shots(page, D, `${kind}-top`);
      check(`…${D} ${kind}: no console errors`, app.consoleErrors.length === 0, app.consoleErrors);
    } finally {
      await app.close();
    }
  }
}

async function emptyRooms(device) {
  const mobile = device === 'phone';
  const D = device;
  const app = await launchScene({ mobile, seed: emptySeed() });
  const { page } = app;
  const switchTo = async (id) => {
    await act(page, 's.actions.switchRoom(p[0]);', id);
    await page.waitForFunction((rid) => window.__shimai.getState().room?.id === rid, id, { timeout: 5000 });
    await settle(page);
    await overview(page);
  };
  try {
    await cover(page, INSETS[device].peek);
    await overview(page);

    // 12. an outline off the origin is framed like the same room around it, moved along
    let i = await info(page);
    check(`12. ${D} offset: roomBox (0, 600, −135, 135)`, near(i.roomBox, { x0: 0, x1: 600, z0: -135, z1: 135 }), i.roomBox);
    const floor = await floorAt(page, [[550, 0], [-10, 0]]);
    check('…a floor at (550, 0), none at (−10, 0)', JSON.stringify(floor) === JSON.stringify([true, false]), floor);
    const shifted = i.camera;
    await shots(page, D, 'offset-overview');
    await topView(page);
    await shots(page, D, 'offset-top');
    await viewMode(page);
    await switchTo('pl-room');
    i = await info(page);
    const plain = i.camera;
    const moved = plain && { ...plain, x: plain.x + 3, tx: plain.tx + 3 };
    check('…its overview is the one of a 600 × 270 room without an outline, moved 3 m along x (within 1e-4 m)',
      near(shifted, moved, 1e-4), { shifted, moved });

    // 13. a 9.9° corner: cut off, not a long spike
    await switchTo('sh-room');
    i = await info(page);
    check(`13. ${D} sharp: the walls back, right, left`, JSON.stringify(i.walls) === JSON.stringify(['back', 'right', 'left']), i.walls);
    check('…a finite triangle count', Number.isFinite(i.triangles) && i.triangles > 0, i.triangles);
    const b = i.roomBox;
    const e = i.roomExtent;
    const g = 3 * WALL_T;
    check('…everything the room draws within its bounds grown by 3 × WALL_T',
      !!b && !!e && [e.x0, e.x1, e.z0, e.z1].every(Number.isFinite)
        && e.x0 >= b.x0 - g && e.x1 <= b.x1 + g && e.z0 >= b.z0 - g && e.z1 <= b.z1 + g, { box: b, extent: e });
    await shots(page, D, 'sharp-overview');
    await topView(page);
    await shots(page, D, 'sharp-top');
    check(`14. ${D} empty rooms: no console errors`, app.consoleErrors.length === 0, app.consoleErrors);
  } finally {
    await app.close();
  }
}

// Rooms that turn in on themselves (the shapes of the Task 4 review), each with pieces spread over its arms: a T, a C,
// a +, a room of 12 corners and an L with its notch on the left. [id, name, outline, pieces as [type, x, z, rotation]]
const CONCAVE = [
  ['cv-t', 'T', [corner('a', -180, -135), corner('b', 180, -135), corner('c', 180, -35), corner('d', 60, -35), corner('e', 60, 135),
    corner('f', -60, 135), corner('g', -60, -35), corner('h', -180, -35)],
  [['colorbox', -140, -120.5, 0], ['chest', 120, -112.5, 0], ['bookshelf', 0, -120, 0], ['lowchest', 0, 115, 180]]],
  ['cv-c', 'C', [corner('a', -180, -135), corner('b', 180, -135), corner('c', 180, -60), corner('d', -60, -60), corner('e', -60, 60),
    corner('f', 180, 60), corner('g', 180, 135), corner('h', -180, 135)],
  [['chest', 120, -112.5, 0], ['bookshelf', -165, 0, 90], ['colorbox', 120, 120.5, 180], ['desk', -100, 105, 180]]],
  ['cv-plus', 'plus', [corner('c1', -60, -135), corner('c2', 60, -135), corner('c3', 60, -60), corner('c4', 180, -60),
    corner('c5', 180, 60), corner('c6', 60, 60), corner('c7', 60, 135), corner('c8', -60, 135), corner('c9', -60, 60),
    corner('c10', -180, 60), corner('c11', -180, -60), corner('c12', -60, -60)],
  [['colorbox', 0, -120.5, 0], ['chest', 157.5, 0, 270], ['bookshelf', -165, 0, 90], ['lowchest', 0, 115, 180]]],
  ['cv-twelve', 'twelve', [corner('c1', -200, -150), corner('c2', -60, -150), corner('c3', -60, -100), corner('c4', 60, -100),
    corner('c5', 60, -150), corner('c6', 200, -150), corner('c7', 200, 50), corner('c8', 120, 150), corner('c9', 20, 150),
    corner('c10', 20, 80), corner('c11', -100, 80), corner('c12', -200, 150)],
  [['chest', -130, -127.5, 0], ['bookshelf', 130, -135, 0], ['colorbox', 70, 135.5, 180], ['lowchest', -180, 30, 90]]],
  ['cv-lmirror', 'lmirror', [corner('back', -180, -135), corner('right', 180, -135), corner('front', 180, 135),
    corner('n1', -40, 135), corner('n2', -40, 25), corner('left', -180, 25)],
  [['chest', -130, -112.5, 0], ['bookshelf', 165, 0, 270], ['colorbox', 60, 120.5, 180], ['desk', -120, -5, 180]]],
];

function concaveSeed() {
  const rooms = {};
  const furniture = {};
  CONCAVE.forEach(([id, name, outline, list], order) => {
    const b = model.outlineBounds(outline);
    rooms[id] = { name, width: b.x1 - b.x0, depth: b.z1 - b.z0, height: 240, floor: 'oak', wall: '#e6e3dc', order, outline,
      createdAt: T, updatedAt: T };
    list.forEach(([type, x, z, rotation], k) => {
      furniture[`${id}-${k}`] = { ...model.createFurniture(type), roomId: id, x, z, rotation, createdAt: T + k, updatedAt: T + k };
    });
  });
  return { rooms, furniture, items: {} };
}

// Orbits the view about its target by about `deg` degrees (positive: the camera moves round towards the room's right,
// +x): a sideways drag over the room (mouse on desktop, a finger on the phone; the controls turn 2π × 0.75 per canvas
// height dragged), then the glide to its end. Returns the turn made (degrees).
async function orbit(page, mobile, deg) {
  const a0 = await azimuth(page);
  const { w, h } = await page.evaluate(() => {
    const c = document.querySelector('canvas');
    return { w: c.clientWidth, h: c.clientHeight };
  });
  const dx = ((deg / 360) * h) / 0.75;
  const mid = mobile ? { x: w / 2, y: 400 } : { x: 520, y: 520 };
  await (mobile ? touchDrag : mouseDrag)(page, { x: mid.x + dx / 2, y: mid.y }, { x: mid.x - dx / 2, y: mid.y }, { steps: 12 });
  await settle(page);
  return ((await azimuth(page) - a0 + 540) % 360) - 180;
}

// No sample point of the room lies behind a standing wall, every wall the rule cuts is cut, and no other wall.
async function noneHidden(page, label) {
  const i = await info(page);
  const rule = await cutByRule(page);
  const hide = await hiding(page);
  const behind = Object.keys(hide).filter((id) => !i.cutWalls.includes(id));
  check(`${label}: no floor sample point and no piece's top corner behind a standing wall`, behind.length === 0,
    Object.fromEntries(behind.map((id) => [id, hide[id].slice(0, 3).concat(hide[id].length > 3 ? [`… ${hide[id].length} in all`] : [])])));
  check('…every wall the rule cuts is cut', rule.every((id) => i.cutWalls.includes(id)), { cut: i.cutWalls, rule });
  const want = [...new Set([...rule, ...Object.keys(hide)])];
  check('…and no other wall', sameSet(i.cutWalls, want), { cut: i.cutWalls, want });
  return hide;
}

async function concaveRooms(device) {
  const mobile = device === 'phone';
  const D = device;
  const app = await launchScene({ mobile, seed: concaveSeed() });
  const { page } = app;
  try {
    await cover(page, INSETS[device].peek);
    for (const [id, name] of CONCAVE) {
      if ((await act(page, 'return s.getState().room?.id;')) !== id) {
        await act(page, 's.actions.switchRoom(p[0]);', id);
        await page.waitForFunction((rid) => window.__shimai.getState().room?.id === rid, id, { timeout: 5000 });
      }
      await settle(page);
      await overview(page);
      // 15. the overview of view mode: a wall that stands in front of part of the room (the rule keeps it) is cut too
      const hide = await noneHidden(page, `15. ${D} ${name} overview`);
      check(`…${name}: some wall would hide part of the room from there`, Object.keys(hide).length > 0, hide);
      await shots(page, D, `${name}-overview`);
      // 16. orbited about 40° to each side
      for (const [deg, side] of [[40, 'right'], [-80, 'left']]) {
        const turn = await orbit(page, mobile, deg);
        check(`16. ${D} ${name}: orbited ${Math.round(turn)}° (about ${deg}°)`, Math.abs(turn - deg) <= Math.abs(deg) / 4, turn);
        await noneHidden(page, `…${D} ${name} orbited to the ${side}`);
        files.push(await screenshot(page, `scene-${D}-shape-${name}-orbit-${side}-light`));
      }
    }
    check(`17. ${D} rooms that turn in: no console errors`, app.consoleErrors.length === 0, app.consoleErrors);
  } finally {
    await app.close();
  }
}

// A wall of a room that turns in whose line runs through the room in front of a piece is not behind it. A C (360 × 270)
// and an L (sampleShaped's), with ふた付きの箱 facing across the C or standing in the L's lower arm, against a 360 × 270
// room without an outline holding the same boxes at the same spots, which has the same wall behind each; and a C whose
// upper arm is 175 cm deep, with a 本棚 against its inner wall facing the back wall and a 収納ボックス in its 5段目,
// against a 360 × 470 room holding the same. [room, x, z, rotation, what]
const C_ROOM = [corner('a', -180, -135), corner('b', 180, -135), corner('c', 180, -60), corner('d', -60, -60), corner('e', -60, 60),
  corner('f', 180, 60), corner('g', 180, 135), corner('h', -180, 135)];
const C_DEEP = [corner('a', -180, -235), corner('b', 180, -235), corner('c', 180, -60), corner('d', -60, -60), corner('e', -60, 60),
  corner('f', 180, 60), corner('g', 180, 235), corner('h', -180, 235)];
const L_ROOM = [corner('back', -180, -135), corner('right', 180, -135), corner('cl0001', 180, 25), corner('cl0002', 40, 25),
  corner('front', 40, 135), corner('left', -180, 135)];
const LIDS = [
  ['iw-c', 100, -100, 0, 'in the C, 20 cm off the back wall'],
  ['iw-c', 150, -120, 0, 'in the C, flush with the back wall'],
  ['iw-l', 20, 120, 180, 'in the L, flush with the front wall, one end at the notch'],
  ['iw-l', 10, 60, 143, 'in the L\'s lower arm, 63 cm off the front wall'],
];

function innerWallSeed() {
  const room = (name, order, width, depth, outline) => ({ name, width, depth, height: 240, floor: 'oak', wall: '#e6e3dc', order,
    ...(outline ? { outline } : {}), createdAt: T, updatedAt: T });
  const rooms = {
    'iw-c': room('C', 0, 360, 270, C_ROOM), 'iw-l': room('L', 1, 360, 270, L_ROOM), 'iw-r': room('四角', 2, 360, 270),
    'iw-c2': room('深いC', 3, 360, 470, C_DEEP), 'iw-r2': room('深い四角', 4, 360, 470),
  };
  const furniture = {};
  LIDS.forEach(([rid, x, z, rotation], k) => {
    for (const [id, roomId] of [[`iw-lid${k}`, rid], [`iw-twin${k}`, 'iw-r']]) {
      furniture[id] = { ...model.createFurniture('lidbox'), roomId, x, z, rotation, createdAt: T + k, updatedAt: T + k };
      if (!model.fitsAt(furniture[id], rooms[roomId])) throw new Error(`${id} does not fit ${roomId}`);
    }
  });
  for (const rid of ['iw-c2', 'iw-r2']) {
    const shelf = { ...model.createFurniture('bookshelf'), roomId: rid, x: 60, z: -75, rotation: 180, createdAt: T, updatedAt: T };
    const cell = model.holdingCells(shelf).at(-1);
    const box = { ...model.createFurniture('openbox'), roomId: rid };
    const spot = model.findSpotInCell([], shelf, cell, box);
    furniture[`${rid}-shelf`] = shelf;
    furniture[`${rid}-box`] = { ...box, x: spot.x, z: spot.z, rotation: spot.rotation ?? 180, restsOn: `${rid}-shelf`,
      restsIn: cell.id, createdAt: T + 10, updatedAt: T + 10 };
  }
  return { rooms, furniture, items: {} };
}

async function innerWalls(device) {
  const mobile = device === 'phone';
  const D = device;
  const app = await launchScene({ mobile, reducedMotion: 'reduce', seed: innerWallSeed() });
  const { page } = app;
  const switchTo = async (id) => {
    if ((await act(page, 'return s.getState().room?.id;')) === id) return;
    await act(page, 's.actions.switchRoom(p[0]);', id);
    await page.waitForFunction((rid) => window.__shimai.getState().room?.id === rid, id, { timeout: 5000 });
    await settle(page);
  };
  // The lid of `id` opened: its mover's bounds as drawn (cm).
  const opened = async (id, roomId) => {
    await switchTo(roomId);
    const cid = await act(page, `const f = s.getState().roomFurniture.find((x) => x.id === p[0]);
      return s.model.storageCells(f).find((c) => c.kind === 'lid').id;`, id);
    await act(page, 's.actions.selectFurniture(p[0]); s.actions.selectCell(p[0], p[1]);', id, cid);
    await settle(page);
    const box = (await info(page)).openCellId === cid ? await act(page, 'return s.scene.debugMoverBox(p[0], p[1]);', id, cid) : null;
    await act(page, 's.actions.back(); s.actions.back();');
    await settle(page);
    return box;
  };
  try {
    await cover(page, INSETS[device].peek);
    // 19. a lid opens only as far as the wall behind it: the same as in the room without an outline
    for (const [k, [rid, , , , what]] of LIDS.entries()) {
      const lid = await opened(`iw-lid${k}`, rid);
      const twin = await opened(`iw-twin${k}`, 'iw-r');
      check(`19. ${D} a ふた付きの箱 ${what}: its lid opens as in the room without an outline`,
        !!lid && !!twin && near(lid, twin, 0.015), { lid, twin });
    }
    // 20. a box in a compartment facing across a C: the camera 10 cm inside the back wall, as in the rectangle
    const cameras = {};
    for (const rid of ['iw-c2', 'iw-r2']) {
      await switchTo(rid);
      await overview(page);
      await act(page, 's.actions.selectFurniture(p[0]);', `${rid}-box`);
      await settle(page);
      cameras[rid] = (await info(page)).camera;
      if (rid === 'iw-c2') files.push(await screenshot(page, `scene-${D}-shape-c-box-light`));
      await act(page, 's.actions.back(); s.actions.back();');
      await settle(page);
    }
    const dist = (c) => c && Math.hypot(c.x - c.tx, c.y - c.ty, c.z - c.tz);
    check(`20. ${D} a 収納ボックス in a 本棚 facing across a C: framed as in the rectangle (${(dist(cameras['iw-c2']) * 100).toFixed(1)} cm away)`,
      near(cameras['iw-c2'], cameras['iw-r2'], 1e-3), cameras);
    check(`…${D} inner walls: no console errors`, app.consoleErrors.length === 0, app.consoleErrors);
  } finally {
    await app.close();
  }
}

// The sample's デスク, a 小物ケース on its top, focused on one page while another makes the room an L: the room is
// written first, then the moves, which take both to (150, −35).
async function reshapedElsewhere(device) {
  const mobile = device === 'phone';
  const D = device;
  const seed = await sampleWithCase();
  seed.furniture['f-case'] = { ...seed.furniture['f-case'], x: 150, z: 40, restsOn: 'f-desk' };
  const app = await launchScene({ mobile, seed });
  const { page } = app;
  try {
    await cover(page, INSETS[device].peek);
    await overview(page);
    await act(page, 's.actions.selectFurniture("f-desk");');
    await settle(page);
    // 21. the camera frames the デスク where it now stands, as a new focus on it there does
    const other = await app.newPage();
    await act(other, 'return s.actions.setRoomShape("sample-room", p[0]);', L_ROOM);
    const moved = await until(page, 'f-desk', 'f.z === -35') && await until(page, 'f-case', 'f.z === -35');
    await settle(page);
    const after = (await info(page)).camera;
    await overview(page);
    await act(page, 's.actions.selectFurniture("f-desk");');
    await settle(page);
    const fresh = (await info(page)).camera;
    check(`21. ${D} the デスク focused while another page makes the room an L, which moves it and its 小物ケース: framed where it now stands`,
      moved && near(after, fresh, 1e-3), { moved, after, fresh });
    check(`…${D} reshaped elsewhere: no console errors`, app.consoleErrors.length === 0, app.consoleErrors);
  } finally {
    await app.close();
  }
}

// A room of 12 corners (the review's, 2.5 times as large: 1000 × 750) with 25 pieces spread to its far corners: low
// ones over the middle first, then tall ones at its corners and ends, the last two at the far left and at the far right
// (that one with a long name). [type, x, z, rotation, name]
const MANY_OUTLINE = [[-200, -150], [-60, -150], [-60, -100], [60, -100], [60, -150], [200, -150], [200, 50], [120, 150],
  [20, 150], [20, 80], [-100, 80], [-200, 150]].map(([x, z], i) => corner(`c${i + 1}`, x * 2.5, z * 2.5));
const MANY = [
  ['lowchest', -300, -150, 0], ['lowchest', -150, -150, 0], ['lowchest', 0, -150, 0], ['lowchest', 150, -150, 0],
  ['lowchest', 300, -150, 0], ['colorbox', -300, 0, 0], ['colorbox', -150, 0, 0], ['colorbox', 0, 0, 0],
  ['colorbox', 150, 0, 0], ['colorbox', 300, 0, 0], ['lowchest', -350, 100, 0], ['lowchest', 200, 100, 0],
  ['lowchest', 350, 50, 0],
  ['bookshelf', -455, -360, 0], ['bookshelf', 455, -360, 0], ['wallunit', -480, 120, 90], ['closet', 460, -150, 270],
  ['colorbox', 120, 360.5, 180], ['colorbox', 260, 360.5, 180], ['bookshelf', 0, -235, 0], ['wallunit', -280, -355, 0],
  ['wallunit', 290, -355, 0], ['bookshelf', 65, 290, 90],
  ['bookshelf', -485, 280, 90], ['colorbox', 485.5, -320, 270, '玄関に近いほうのカラーボックス'],
];

function manySeed() {
  const b = model.outlineBounds(MANY_OUTLINE);
  const room = { name: '12の角', width: b.x1 - b.x0, depth: b.z1 - b.z0, height: 240, floor: 'oak', wall: '#e6e3dc', order: 0,
    outline: MANY_OUTLINE, createdAt: T, updatedAt: T };
  const furniture = {};
  MANY.forEach(([type, x, z, rotation, name], k) => {
    const f = model.createFurniture(type);
    furniture[`m-${String(k).padStart(2, '0')}`] = { ...f, name: name ?? f.name, roomId: 'r-many', x, z, rotation,
      createdAt: T + k, updatedAt: T + k };
  });
  return { rooms: { 'r-many': room }, furniture, items: {} };
}

async function manyPieces(device) {
  const mobile = device === 'phone';
  const D = device;
  const app = await launchScene({ mobile, seed: manySeed() });
  const { page } = app;
  try {
    await cover(page, INSETS[device].peek);
    await overview(page);
    // 18. the overview frames every piece: its footprint on the floor, its body and its label (each piece's own, as
    // the framing reckons it) in the visible 3D area
    const r = await act(page, `const st = s.getState();
      const shown = s.scene.debugInfo().shownLabels;
      const inside = (a, v) => !!a && a.left >= v.left - 0.5 && a.right <= v.right + 0.5 && a.top >= v.top - 0.5
        && a.bottom <= v.bottom + 0.5;
      const out = { foot: [], body: [], label: [] };
      for (const f of st.roomFurniture) {
        const { piece, label, visible: v } = s.scene.debugScreenRect(f.id);
        const pts = s.model.footprintCorners(f).map((c) => s.scene.debugProject({ x: c.x, y: 0, z: c.z }));
        if (!pts.every((q) => !!q && inside({ left: q.x, right: q.x, top: q.y, bottom: q.y }, v))) out.foot.push(f.name);
        if (!inside(piece, v)) out.body.push(f.name);
        if (!inside(label, v)) out.label.push(f.name);
      }
      return { pieces: st.roomFurniture.length, labels: shown.length, ...out };`);
    check(`18. ${D} 12 corners, 25 pieces: in the overview every piece's footprint lies in the visible 3D area`,
      r.pieces === 25 && r.foot.length === 0, r);
    check('…and its body, and its label (all 25 showing)', r.labels === 25 && r.body.length === 0 && r.label.length === 0, r);
    await shots(page, D, 'many-overview');
    check(`…${D} 25 pieces: no console errors`, app.consoleErrors.length === 0, app.consoleErrors);
  } finally {
    await app.close();
  }
}

// すき間ワゴン (design 2026-11-06 §4.7) in rooms with an outline: a shelf selected, the whole wagon slides out along its
// front, as far as 1 cm short of the nearest wall ahead of it (the line of a wall beside its path does not count) or of
// a corner of the outline that stands ahead of it between its sides, and at most its full travel. Its handle stands
// 2.6 cm out of its front (js/scene.js sideWagon: group.z1), and a gap is measured from the handle's leading point along
// the wagon's front. Each wagon is compared with one in a 360 × 270 room without an outline at the same gap and turn
// from a wall, where such a room exists (not for an inner corner).
const WAGON = model.createFurniture('gapwagon');
const HANDLE = WAGON.depth / 2 + 2.6;
const WAGON_FULL = 39.77;
const RECT = [corner('back', -180, -135), corner('right', 180, -135), corner('front', 180, 135), corner('left', -180, 135)];
const CUT_ROOM = [corner('back', -180, -135), corner('right', 180, -135), corner('cc0001', 180, 55), corner('front', 100, 135),
  corner('left', -180, 135)];
// a C whose arms reach 45 cm past the line of its inner wall d → e
const C_SHORT = [corner('a', -180, -135), corner('b', 0, -135), corner('c', 0, -60), corner('d', -45, -60), corner('e', -45, 60),
  corner('f', 0, 60), corner('g', 0, 135), corner('h', -180, 135)];
const OFF_ROOM = [corner('back', 0, -135), corner('right', 600, -135), corner('front', 600, 135), corner('left', 0, 135)];
// the L with its inner corners 10 cm further back (another page's new shape)
const L_NEAR = L_ROOM.map((q) => (q.z === 25 ? { ...q, z: 15 } : q));

// A wagon `gap` cm from the wall `id` of `outline` (its handle's leading point, along its front), `at` cm along the
// wall, turned `turn` degrees off facing it squarely: { x, z, rotation }. Corners run clockwise seen from above, so a
// wall's inward normal is its direction turned a quarter to the right.
function facing(outline, id, at, gap, turn = 0) {
  const k = outline.findIndex((q) => q.id === id);
  const a = outline[k];
  const b = outline[(k + 1) % outline.length];
  const len = Math.hypot(b.x - a.x, b.z - a.z);
  const [ux, uz] = [(b.x - a.x) / len, (b.z - a.z) / len];
  const [nx, nz] = [-uz, ux];
  const t = (turn * Math.PI) / 180;
  const s = (gap + HANDLE) * Math.cos(t) + (WAGON.width / 2) * Math.abs(Math.sin(t)); // the centre's distance from the wall
  const rotation = model.normalizeDeg((Math.atan2(-nx, -nz) * 180) / Math.PI + turn);
  return { x: a.x + ux * at + nx * s, z: a.z + uz * at + nz * s, rotation };
}
// A wagon turned to `rotation` whose handle's middle is `gap` cm short of the point q (straight ahead of it).
function toward(q, rotation, gap) {
  const r = (rotation * Math.PI) / 180;
  return { x: q.x - Math.sin(r) * (HANDLE + gap), z: q.z - Math.cos(r) * (HANDLE + gap), rotation };
}
const CORNER_L = L_ROOM.find((q) => q.id === 'cl0002');
// [id, room, spot, travel, twin, what]
const WAGONS = [
  ['wg-l-wall', 'wg-l', facing(L_ROOM, 'cl0001', 70, 20), 19, 'wg-r-20', 'facing the L\'s inner wall 20 cm away'],
  ['wg-l-flush', 'wg-l', facing(L_ROOM, 'cl0001', 30, -2.6), 0, 'wg-r-flush', 'flush against the L\'s inner wall'],
  ['wg-l-corner', 'wg-l', toward(CORNER_L, 45, 20), 19, null, 'with the L\'s inner corner 20 cm ahead between its sides'],
  ['wg-l-along', 'wg-l', { x: 31, z: 78.3, rotation: 180 }, WAGON_FULL, null, 'flush along the L\'s inner wall, sliding past its corner'],
  ['wg-l-far', 'wg-l', { x: 32, z: -4, rotation: 178 }, WAGON_FULL, null, 'far from any wall, 2° off the line of the arm\'s wall'],
  ['wg-cut-square', 'wg-cut', facing(CUT_ROOM, 'cc0001', 30, 20), 19, 'wg-r-20', 'facing the slanted wall squarely, 20 cm away'],
  ['wg-cut-30', 'wg-cut', facing(CUT_ROOM, 'cc0001', 80, 20, 30), 19, 'wg-r-30', 'turned 30° to the slanted wall, 20 cm away'],
  ['wg-c-notch', 'wg-c', facing(C_SHORT, 'b', 37.5, 60), WAGON_FULL, 'wg-r-60',
    'across the line of the C\'s inner wall, the far wall 60 cm away'],
  ['wg-off-wall', 'wg-off', facing(OFF_ROOM, 'right', 165, 20), 19, 'wg-r-20x', 'in an outline off the origin, 20 cm from its right wall'],
];
const TWINS = [
  ['wg-r-20', facing(RECT, 'front', 70, 20), 19],
  ['wg-r-30', facing(RECT, 'front', 290, 20, 30), 19],
  ['wg-r-flush', facing(RECT, 'front', 30, -2.6), 0],
  ['wg-r-60', facing(RECT, 'right', 75, 60), WAGON_FULL],
  ['wg-r-20x', facing(RECT, 'right', 165, 20), 19],
];

function wagonSeed() {
  const room = (name, order, outline) => {
    const b = model.outlineBounds(outline);
    return { name, width: b.x1 - b.x0, depth: b.z1 - b.z0, height: 240, floor: 'oak', wall: '#e6e3dc', order,
      ...(outline === RECT ? {} : { outline }), createdAt: T, updatedAt: T };
  };
  const rooms = {
    'wg-l': room('L', 0, L_ROOM), 'wg-cut': room('角が斜め', 1, CUT_ROOM), 'wg-c': room('C', 2, C_SHORT),
    'wg-off': room('ずれた部屋', 3, OFF_ROOM), 'wg-r': room('四角', 4, RECT), 'wg-lr': room('Lの別', 5, L_ROOM),
  };
  const furniture = {};
  const add = (id, roomId, spot, k) => {
    furniture[id] = { ...WAGON, roomId, ...spot, createdAt: T + k, updatedAt: T + k };
    if (!model.fitsAt(furniture[id], rooms[roomId])) throw new Error(`${id} does not fit ${roomId}`);
  };
  WAGONS.forEach(([id, roomId, spot], k) => add(id, roomId, spot, k));
  TWINS.forEach(([id, spot], k) => add(id, 'wg-r', spot, 10 + k));
  add('wg-lr-wagon', 'wg-lr', facing(L_ROOM, 'cl0001', 70, 20), 20);
  return { rooms, furniture, items: {} };
}

async function wagons(device) {
  const mobile = device === 'phone';
  const D = device;
  const app = await launchScene({ mobile, reducedMotion: 'reduce', seed: wagonSeed() });
  const { page } = app;
  const shelf = model.storageCells(WAGON)[2].id; // 3段目
  const switchTo = async (pg, id) => {
    if ((await act(pg, 'return s.getState().room?.id;')) === id) return;
    await act(pg, 's.actions.switchRoom(p[0]);', id);
    await pg.waitForFunction((rid) => window.__shimai.getState().room?.id === rid, id, { timeout: 5000 });
    await settle(pg);
  };
  const moverBox = (id) => act(page, 'return s.scene.debugMoverBox(p[0], p[1]);', id, shelf);
  const amount = (id) => act(page, 'return s.scene.debugMotion(p[0], p[1])?.amount ?? null;', id, shelf);
  const shown = async (id) => {
    const sel = await selection(page);
    return sel.furnitureId === id && sel.cellId === shelf && (await info(page)).openCellId === shelf;
  };
  // The wagon `id` slid out (its 3rd shelf selected): its travel and its box as drawn, shut and open (cm).
  const slid = async (id, roomId, name = null) => {
    await switchTo(page, roomId);
    await overview(page);
    await act(page, 's.actions.selectFurniture(p[0]);', id);
    await settle(page);
    const closed = await moverBox(id);
    await act(page, 's.actions.selectCell(p[0], p[1]);', id, shelf);
    await settle(page);
    const open = (await shown(id)) ? await moverBox(id) : null;
    const out = { closed, open, amount: await amount(id) };
    if (name) await shots(page, D, name);
    await act(page, 's.actions.back(); s.actions.back();');
    await settle(page);
    return out;
  };
  // the open box is the shut one moved `d` cm along the wagon's front (sin r, cos r), its height kept (± 0.05)
  const movedBy = (closed, open, d, rotation) => {
    const r = (rotation * Math.PI) / 180;
    const want = { x: d * Math.sin(r), y: 0, z: d * Math.cos(r) };
    return !!closed && !!open && ['x', 'y', 'z'].every((a) => Math.abs(open[`${a}0`] - closed[`${a}0`] - want[a]) <= 0.05
      && Math.abs(open[`${a}1`] - closed[`${a}1`] - want[a]) <= 0.05);
  };
  try {
    await cover(page, INSETS[device].peek);
    const twins = {};
    for (const [id, spot, want] of TWINS) {
      const r = await slid(id, 'wg-r');
      twins[id] = r.amount;
      check(`22. ${D} without an outline, ${id}: it slides ${want} (${r.amount})`,
        Math.abs(r.amount - want) <= 0.05 && movedBy(r.closed, r.open, r.amount, spot.rotation), r);
    }
    // 23. in rooms with an outline: as far as the wall or corner ahead allows, as in the rectangle
    for (const [id, roomId, spot, want, twin, what] of WAGONS) {
      const name = id === 'wg-l-wall' ? 'wagon-l' : id === 'wg-l-corner' ? 'wagon-corner' : id === 'wg-cut-30' ? 'wagon-slant' : null;
      const r = await slid(id, roomId, name);
      check(`23. ${D} a すき間ワゴン ${what}: it slides ${want} (${r.amount}), the box moved along its front`,
        Math.abs(r.amount - want) <= 0.05 && movedBy(r.closed, r.open, r.amount, spot.rotation), r);
      if (twin) {
        check(`…as in the room without an outline (${twins[twin]})`, Math.abs(r.amount - twins[twin]) <= 0.02, { amount: r.amount, twin: twins[twin] });
      }
    }
    // the L's inner wall: the open box ends 1 cm short of it (z 25), as the twin's 1 cm short of its front wall (z 135)
    const l = await slid('wg-l-wall', 'wg-l');
    const r20 = await slid('wg-r-20', 'wg-r');
    check(`…${D} the box facing the L's inner wall ends 1 cm short of it (${l.open && (25 - l.open.z1).toFixed(2)}), as the twin's (${r20.open && (135 - r20.open.z1).toFixed(2)})`,
      !!l.open && !!r20.open && Math.abs(25 - l.open.z1 - 1) <= 0.05 && Math.abs(135 - r20.open.z1 - 1) <= 0.05, { l, r20 });

    // 24. open while another page makes the L's inner wall come 10 cm nearer: fitted again, 1 cm short of it; then
    // moved by the other page, 30 cm short of the front wall: fitted where it stands
    const id = 'wg-lr-wagon';
    await switchTo(page, 'wg-lr');
    await overview(page);
    await act(page, 's.actions.selectFurniture(p[0]); s.actions.selectCell(p[0], p[1]);', id, shelf);
    await settle(page);
    let st = { amount: await amount(id), box: await moverBox(id), shown: await shown(id) };
    check(`24. ${D} the wagon in the other L slides 19, 1 cm short of the inner wall (${st.amount})`,
      st.shown && Math.abs(st.amount - 19) <= 0.05 && Math.abs(25 - st.box?.z1 - 1) <= 0.05, st);
    const other = await app.newPage();
    await act(other, 'return s.actions.setRoomShape("wg-lr", p[0]);', L_NEAR);
    let ok = await page.waitForFunction(() => window.__shimai.getState().room?.outline?.some((q) => q.id === 'cl0001' && q.z === 15),
      null, { timeout: 10000, polling: 50 }).then(() => true, () => false);
    await settle(page);
    st = { amount: await amount(id), box: await moverBox(id), shown: await shown(id), rec: await rec(page, id) };
    check(`…another page brings the inner wall 10 cm nearer: still open, it slides 9, 1 cm short of the wall (${st.amount}, ${st.box && (15 - st.box.z1).toFixed(2)})`,
      ok && st.shown && Math.abs(st.amount - 9) <= 0.05 && Math.abs(15 - st.box?.z1 - 1) <= 0.05 && st.rec?.z === -21.85, { ok, st });
    if (D === 'desktop') files.push(await screenshot(page, `scene-${D}-shape-wagon-reshaped-light`));
    await act(other, 'return s.actions.moveFurniture(p[0], { x: -100, z: 78.2 });', id);
    ok = await until(page, id, 'f.x === -100 && f.z === 78.2');
    await settle(page);
    const want = 135 - (78.2 + HANDLE) - 1;
    st = { amount: await amount(id), box: await moverBox(id), shown: await shown(id) };
    check(`…then moved by it, 30 cm from the front wall: still open, it slides ${want.toFixed(2)}, 1 cm short of that wall (${st.amount}, ${st.box && (135 - st.box.z1).toFixed(2)})`,
      ok && st.shown && Math.abs(st.amount - want) <= 0.05 && Math.abs(135 - st.box?.z1 - 1) <= 0.05, { ok, st });
    await other.close();
    check(`…${D} すき間ワゴン: no console errors`, app.consoleErrors.length === 0, app.consoleErrors);
  } finally {
    await app.close();
  }
}

for (const d of devices) {
  console.log(`\n[${d}]`);
  for (const run of [lRoom, boxInCloset, trapezoidAndCut, emptyRooms, concaveRooms, innerWalls, reshapedElsewhere, manyPieces, wagons]) {
    if (only && !only.includes(run.name)) continue;
    try {
      await run(d);
    } catch (error) {
      check(`${d} ${run.name}: crashed`, false, String(error.stack || error).split('\n').slice(0, 4).join(' | '));
    }
  }
}
console.log(files.join('\n'));
console.log(`\n${failures ? `FAILED ${failures}/${checks}` : `PASSED ${checks} checks`}`);
process.exit(failures ? 1 : 0);
