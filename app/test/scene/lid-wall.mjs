// Lidded boxes against a wall (QA: an opened lid was drawn inside the wall, so it looked like an empty frame with
// the wall showing through). A room with a strongly coloured wall and lid boxes / baskets flush against each wall,
// at every rotation, one just short of the wall, one 5 cm away and one free-standing. Each is focused, its lid opened
// (selectCell, like a tap or a search reveal) and the area above the box, where the opened lid stands, must show
// the lid, not the wall. Runs with reduced motion (end state at once) and animated (end state after the tween, a few
// of the boxes), and in rooms with an outline: against the slanted wall of a 台形, and facing a corner of a + shape
// that stands into the room.
//   node test/scene/lid-wall.mjs                  desktop light, reduced + animated; phone light; slanted; inner
//   node test/scene/lid-wall.mjs pass=desktop      one pass (desktop | desktop-anim | phone | slanted | inner)
//   node test/scene/lid-wall.mjs scene=<file>     serve another js/scene.js (to check that this test sees the bug)
// Screenshots: test/out/scene-v2/lid-wall/<pass>-<id>-{closed,open}.png. Exit code 1 on any failure.
import { mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as model from '../../js/model.js';
import { launchScene, waitIdle, cover, INSETS } from './lib.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(HERE, '..', 'out', 'scene-v2', 'lid-wall');
const T = 1793368800000;
const WALL = '#2f5fb8';
const args = process.argv.slice(2);
const sceneFile = args.find((a) => a.startsWith('scene='))?.slice(6) ?? null;
const passArg = args.find((a) => a.startsWith('pass='))?.slice(5).split(',') ?? null;
let failures = 0;
let checks = 0;

function check(label, ok, detail) {
  checks += 1;
  if (ok) return;
  failures += 1;
  console.log(`  ✗ ${label}${detail === undefined ? '' : `  → ${JSON.stringify(detail)}`}`);
}

// room 300 × 260: x ∈ [-150, 150], z ∈ [-130, 130]; a box's back is D/2 behind its centre
const two = { ...model.createFurniture('lidbox'), width: 60,
  layout: { rows: [{ h: 1, cells: [{ id: 'lw2a', kind: 'lid', w: 1 }, { id: 'lw2b', kind: 'lid', w: 1 }] }] } };
const PIECES = [
  ['back', model.createFurniture('lidbox'), { x: -80, z: -115, rotation: 0 }],          // flush with the back wall
  ['basket', model.createFurniture('basket'), { x: 0, z: -116.5, rotation: 0 }],       // flush with the back wall
  ['near', model.createFurniture('lidbox'), { x: 80, z: -114.5, rotation: 0 }],         // 0.5 cm short of it
  ['right', model.createFurniture('lidbox'), { x: 135, z: -20, rotation: 270 }],        // flush with the right wall
  ['two', two, { x: 135, z: 60, rotation: 270 }],                                        // two lids, right wall
  ['left', model.createFurniture('lidbox'), { x: -135, z: 40, rotation: 90 }],          // flush with the left wall
  ['front', model.createFurniture('lidbox'), { x: 40, z: 115, rotation: 180 }],         // flush with the front wall
  ['gap5', model.createFurniture('lidbox'), { x: -60, z: 110, rotation: 180 }],         // 5 cm from the front wall
  ['free', model.createFurniture('lidbox'), { x: 0, z: 0, rotation: 0 }],               // free-standing
];

function seed() {
  const furniture = {};
  PIECES.forEach(([name, f, at], i) => {
    furniture[`lw-${name}`] = { ...f, name: `箱 ${name}`, roomId: 'lw-room', ...at, createdAt: T + i, updatedAt: T + i };
    const errors = model.validateFurniture(furniture[`lw-${name}`]);
    if (errors.length) throw new Error(`${name}: ${errors[0]}`);
  });
  return {
    rooms: { 'lw-room': { name: 'ふたの部屋', width: 300, depth: 260, height: 240, floor: 'oak', wall: WALL, order: 0, createdAt: T, updatedAt: T } },
    furniture,
    items: {},
  };
}

// The room as an outline T (360 × 270, its wall `right` slanting from (90, −135) to (180, 135)): a ふた付きの箱, a
// ふた付きのかご, a 収納ベンチ and a ドレッサー, each 5 cm off that wall at 40, 100, 170 and 240 cm along it, then put
// against it by 壁に沿わせる (model.alignToWall: turned 288.434949°, its back on the wall's line).
const OUTLINE_T = [{ id: 'back', x: -180, z: -135 }, { id: 'right', x: 90, z: -135 }, { id: 'front', x: 180, z: 135 },
  { id: 'left', x: -180, z: 135 }];
const SLANTED = [['lidbox', 40], ['basket', 100], ['storagebench', 170], ['dresser', 240]];

function slantedSeed() {
  const room = { name: 'ふたの部屋', width: 360, depth: 270, height: 240, floor: 'oak', wall: WALL, outline: OUTLINE_T, order: 0, createdAt: T, updatedAt: T };
  const w = model.wallsOf(OUTLINE_T).find((v) => v.id === 'right');
  const furniture = {};
  SLANTED.forEach(([type, s], i) => {
    const f = model.createFurniture(type);
    const off = f.depth / 2 + 5;
    const at = model.alignToWall({ ...f, x: w.a.x + s * w.ux + off * w.nx, z: w.a.z + s * w.uz + off * w.nz, rotation: 288.434949 }, room);
    furniture[`lw-${type}`] = { ...f, roomId: 'lw-room', ...at, createdAt: T + i, updatedAt: T + i };
    const errors = model.validateFurniture(furniture[`lw-${type}`]);
    if (errors.length) throw new Error(`${type}: ${errors[0]}`);
  });
  return { rooms: { 'lw-room': room }, furniture, items: {} };
}

// The room as an outline + (360 × 270 around a 120 cm square): its four inner corners stand into the room. A ふた付きの
// 箱, a ふた付きのかご, a 収納ベンチ and a ドレッサー each face one of them from the square, turned 45° off its walls, the
// middle of the back 2 cm short of the corner: the walls behind the two ends of the lid lie well back, the corner
// between them does not.
const OUTLINE_PLUS = [{ id: 'c1', x: -60, z: -135 }, { id: 'c2', x: 60, z: -135 }, { id: 'c3', x: 60, z: -60 },
  { id: 'c4', x: 180, z: -60 }, { id: 'c5', x: 180, z: 60 }, { id: 'c6', x: 60, z: 60 }, { id: 'c7', x: 60, z: 135 },
  { id: 'c8', x: -60, z: 135 }, { id: 'c9', x: -60, z: 60 }, { id: 'c10', x: -180, z: 60 }, { id: 'c11', x: -180, z: -60 },
  { id: 'c12', x: -60, z: -60 }];
const INNER = [['lidbox', 'c3', 315], ['basket', 'c6', 225], ['storagebench', 'c9', 135], ['dresser', 'c12', 45]];

function innerSeed() {
  const room = { name: 'ふたの部屋', width: 360, depth: 270, height: 240, floor: 'oak', wall: WALL, outline: OUTLINE_PLUS, order: 0, createdAt: T, updatedAt: T };
  const furniture = {};
  const r6 = (v) => Math.round(v * 1e6) / 1e6;
  INNER.forEach(([type, id, rotation], i) => {
    const f = model.createFurniture(type);
    const q = OUTLINE_PLUS.find((c) => c.id === id);
    const r = (rotation * Math.PI) / 180;
    const k = f.depth / 2 + 2; // its back faces (−sin r, −cos r)
    furniture[`lw-${type}`] = { ...f, roomId: 'lw-room', x: r6(q.x + k * Math.sin(r)), z: r6(q.z + k * Math.cos(r)), rotation, createdAt: T + i, updatedAt: T + i };
    const errors = model.validateFurniture(furniture[`lw-${type}`]);
    if (errors.length) throw new Error(`${type}: ${errors[0]}`);
    if (!model.fitsAt(furniture[`lw-${type}`], room)) throw new Error(`${type}: does not fit the room`);
  });
  return { rooms: { 'lw-room': room }, furniture, items: {} };
}

const act = (page, src, ...params) => page.evaluate(([s, p]) => new Function('s', 'p', s)(window.__shimai, p), [src, params]);

// Share of wall-blue pixels in a rect (CSS px) of a PNG screenshot.
function wallShare(page, png, rect) {
  return page.evaluate(async ([url, r]) => {
    const img = new Image();
    img.src = url;
    await img.decode();
    const k = img.naturalWidth / window.innerWidth;
    const c = document.createElement('canvas');
    c.width = img.naturalWidth;
    c.height = img.naturalHeight;
    const g = c.getContext('2d');
    g.drawImage(img, 0, 0);
    const x0 = Math.max(0, Math.round(r.x0 * k));
    const y0 = Math.max(0, Math.round(r.y0 * k));
    const x1 = Math.min(c.width, Math.round(r.x1 * k));
    const y1 = Math.min(c.height, Math.round(r.y1 * k));
    if (x1 - x0 < 2 || y1 - y0 < 2) return null;
    const d = g.getImageData(x0, y0, x1 - x0, y1 - y0).data;
    let blue = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i + 2] > 90 && d[i + 2] - d[i] > 55 && d[i + 2] - d[i + 1] > 30) blue += 1;
    return blue / (d.length / 4);
  }, [`data:image/png;base64,${png.toString('base64')}`, rect]);
}

async function pass({ name, mobile, reducedMotion, ids = null, seed: data = seed() }) {
  console.log(`\n[${name}]`);
  const app = await launchScene({ mobile, reducedMotion, seed: data });
  const { page } = app;
  try {
    if (sceneFile) {
      // only for checking this test against another build of the scene
      const body = await readFile(path.resolve(sceneFile));
      await app.context.route('**/js/scene.js', (route) => route.fulfill({ status: 200, body, headers: { 'content-type': 'text/javascript; charset=utf-8' } }));
      await page.reload();
      await page.waitForFunction(() => window.__shimai?.scene?.debugInfo?.().warmed, null, { timeout: 60000, polling: 100 });
      app.consoleErrors.length = 0;
    }
    await cover(page, INSETS[mobile ? 'phone' : 'desktop'].half);
    const settle = async () => {
      await page.waitForTimeout(60);
      await waitIdle(page, { timeout: 15000 });
    };
    for (const fid of Object.keys(data.furniture)) {
      const id = fid.slice(3);
      if (ids && !ids.includes(id)) continue;
      await act(page, 's.actions.selectFurniture(p[0]);', fid);
      await settle();
      await page.screenshot({ path: path.join(OUT, `${name}-${id}-closed.png`) });
      const lids = await act(page, `
        const f = s.getState().roomFurniture.find((x) => x.id === p[0]);
        return s.model.storageCells(f).filter((c) => c.kind === 'lid').map((c) => c.id);`, fid);
      check(`${name} ${id}: has lid cells`, lids.length > 0, lids);
      for (const cid of lids) {
        await act(page, 's.actions.selectCell(p[0], p[1]);', fid, cid);
        await settle();
        const info = await act(page, 'return s.scene.debugInfo();');
        check(`${name} ${id}/${cid}: opened`, info.openCellId === cid, { open: info.openCellId });
        const png = await page.screenshot({ path: path.join(OUT, `${name}-${id}-open${lids.length > 1 ? `-${cid}` : ''}.png`) });
        // the opened lid stands over the back edge: the area just above the box, over this lid's column, must be
        // the lid
        const { piece: b } = await act(page, 'return s.scene.debugScreenRect(p[0]);', fid);
        const front = await act(page, 'return s.scene.debugScreenPoint(p[0], p[1]);', fid, cid);
        const w = b.right - b.left;
        const h = b.bottom - b.top;
        const half = (0.2 * w) / lids.length;
        const share = front ? await wallShare(page, png, { x0: front.x - half, x1: front.x + half, y0: b.top - 0.45 * h, y1: b.top - 0.12 * h }) : null;
        check(`${name} ${id}/${cid}: the opened lid hides the wall (${share == null ? '-' : (share * 100).toFixed(1)} % wall)`, share != null && share < 0.03, { share });
        await act(page, 's.actions.back();');
        await settle();
        check(`${name} ${id}/${cid}: closes on back()`, (await act(page, 'return s.scene.debugInfo().openCellId;')) === null);
        await act(page, 's.actions.selectFurniture(p[0]);', fid);
        await settle();
      }
      await act(page, 's.actions.back();');
      await settle();
    }
    check(`[${name}] no console errors`, app.consoleErrors.length === 0, app.consoleErrors.slice(0, 5));
  } finally {
    await app.close();
  }
}

await mkdir(OUT, { recursive: true });
for (const p of [
  { name: 'desktop', mobile: false, reducedMotion: 'reduce' },
  { name: 'desktop-anim', mobile: false, reducedMotion: 'no-preference', ids: ['back', 'right', 'two', 'free'] },
  { name: 'phone', mobile: true, reducedMotion: 'reduce' },
  { name: 'slanted', mobile: false, reducedMotion: 'reduce', seed: slantedSeed() },
  { name: 'inner', mobile: false, reducedMotion: 'reduce', seed: innerSeed() },
]) {
  if (passArg && !passArg.includes(p.name)) continue;
  const t0 = Date.now();
  await pass(p);
  console.log(`  (${p.name}: ${((Date.now() - t0) / 1000).toFixed(1)} s)`);
}
console.log(`\n${checks - failures} of ${checks} checks passed`);
process.exitCode = failures ? 1 : 0;
