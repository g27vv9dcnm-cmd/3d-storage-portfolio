// The beds of 2026-11-05 in the scene (design §4.6–§4.9), with reduced motion (end states at once):
//  - 跳ね上げ式ベッド in a small room, its back against the back wall (and one turned, against the right wall): both lid
//    cells have the one deck (debugMoverBox), which opens to 50° and stays inside the room, nothing of it behind the
//    bed's back line; a tap into the opened compartment keeps it, a tap on the other lid cell selects that one and
//    leaves the deck as it is; back() closes it; zoomed in toward its front with the wheel (on the desktop in a
//    1920×1080 window), a lid cell opened keeps the opened deck's top in view (debugMoverScreenRect).
//  - 二段ベッド: both bunks drawn (a duvet shows on each level), the ベッド下 cell tappable.
//  - 宮棚付きベッド: the 宮棚 cell tappable from the room side (its +z end) and from the bed side (over the mattress, off
//    its front target); a ふた付きの箱 put in it stands on its shelf inside the cell, and a tap on that box from the bed
//    side selects the box.
//  - パイプベッド: contact patches under the legs (debugContact), not one footprint, the middle pair where
//    model.bedLegs has them; a ふた付きの箱 put in its ベッド下 stands on the floor inside the cell, beside the front
//    middle leg.
//   node test/scene/beds46.mjs                 desktop and phone
//   node test/scene/beds46.mjs pass=desktop    one pass (desktop | phone)
//   node test/scene/beds46.mjs scene=<file>    serve another js/scene.js (to check that this test sees what is missing)
// Screenshots: test/out/scene-v2/beds46/<pass>-<name>.png. Exit code 1 on any failure.
import { mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as model from '../../js/model.js';
import { launchScene, waitIdle, cover, tapAt, INSETS } from './lib.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(HERE, '..', 'out', 'scene-v2', 'beds46');
const T = 1793368800000;
const DEG = Math.PI / 180;
const args = process.argv.slice(2);
const passArg = args.find((a) => a.startsWith('pass='))?.slice(5).split(',') ?? null;
const sceneFile = args.find((a) => a.startsWith('scene='))?.slice(6) ?? null;
let failures = 0;
let checks = 0;

function check(label, ok, detail) {
  checks += 1;
  if (ok) return;
  failures += 1;
  console.log(`  ✗ ${label}${detail === undefined ? '' : `  → ${JSON.stringify(detail)}`}`);
}

// ------------------------------------------------------------------------------------------- the rooms
const ROOMS = {
  'bd-lift': { width: 300, depth: 200 },   // the 跳ね上げ式ベッド, its back against the back wall
  'bd-lift2': { width: 240, depth: 320 },  // turned, its back against the right wall
  'bd-bunk': { width: 320, depth: 260 },
  'bd-miya': { width: 420, depth: 260 },   // right of the middle: the camera looks a little from the bed's foot end
  'bd-pipe': { width: 320, depth: 260 },
};
const HEIGHT = 240;
const lift = model.createFurniture('liftbed');
const lift2 = model.createFurniture('liftbed');
const bunk = model.createFurniture('bunkbed');
const miya = model.createFurniture('miyabed');
const pipe = model.createFurniture('pipebed');
const FURNITURE = {
  'bd-lift': [lift, 'bd-lift', { x: 0, z: -100 + lift.depth / 2, rotation: 0 }],
  'bd-lift2': [lift2, 'bd-lift2', { x: 120 - lift2.depth / 2, z: 0, rotation: 270 }],
  'bd-bunk': [bunk, 'bd-bunk', { x: 0, z: -130 + bunk.depth / 2, rotation: 0 }],
  'bd-miya': [miya, 'bd-miya', { x: 80, z: -130 + miya.depth / 2, rotation: 0 }],
  // a small ふた付きの箱 for the 宮棚 (18.7 cm high, 27.3 cm along the bed) and a standard one for the ベッド下
  'bd-mbox': [{ ...model.createFurniture('lidbox'), width: 20, depth: 24, height: 12 }, 'bd-miya', { x: -170, z: 90, rotation: 0 }],
  'bd-pipe': [pipe, 'bd-pipe', { x: 0, z: -130 + pipe.depth / 2, rotation: 0 }],
  'bd-pbox': [model.createFurniture('lidbox'), 'bd-pipe', { x: -120, z: 90, rotation: 0 }],
};

function seed() {
  const rooms = {};
  Object.entries(ROOMS).forEach(([id, r], i) => {
    rooms[id] = { name: id, width: r.width, depth: r.depth, height: HEIGHT, floor: 'oak', wall: '#e6e3dc', order: i, createdAt: T, updatedAt: T };
  });
  const furniture = {};
  Object.entries(FURNITURE).forEach(([id, [f, roomId, at]], i) => {
    furniture[id] = { ...f, roomId, ...at, createdAt: T + i, updatedAt: T + i };
    const errors = model.validateFurniture(furniture[id]);
    if (errors.length) throw new Error(`${id}: ${errors[0]}`);
  });
  return { rooms, furniture, items: {} };
}

// ------------------------------------------------------------------------------------------- helpers
const act = (page, src, ...params) => page.evaluate(([s, p]) => new Function('s', 'p', s)(window.__shimai, p), [src, params]);
const settle = async (page) => {
  await page.waitForTimeout(60);
  await waitIdle(page, { timeout: 15000 });
};
const record = (page, id) => act(page, 'return s.getState().furniture.find((x) => x.id === p[0]) ?? null;', id);
const selection = (page) => act(page, 'return s.getState().selection;');
const openCell = (page) => act(page, 'return s.scene.debugInfo().openCellId;');
const moverBox = (page, fid, cid) => act(page, 'return s.scene.debugMoverBox(p[0], p[1]);', fid, cid);
const screenPoint = (page, fid, cid) => act(page, 'return s.scene.debugScreenPoint(p[0], p[1]);', fid, cid);
const project = (page, pt) => act(page, 'return s.scene.debugProject(p[0]);', pt);
const same = (a, b) => !!a && !!b && JSON.stringify(a) === JSON.stringify(b);
const lerp = (a, b, t) => a + (b - a) * t;
const pct = (v) => (v == null ? '-' : `${(v * 100).toFixed(1)} %`);
// a point of piece f's frame (cm) in room cm
const roomPoint = (f, lx, y, lz) => ({ ...model.localToRoom(f, lx, lz), y });

async function show(page, roomId, fid) {
  await act(page, 's.actions.switchRoom(p[0]);', roomId);
  await settle(page);
  await act(page, 's.actions.selectFurniture(p[0]);', fid);
  await settle(page);
}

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

// A room-cm box (an axis-aligned debugMoverBox) in the frame of piece f, which is turned by a multiple of 90°.
function localBox(f, b) {
  const xs = [];
  const zs = [];
  for (const x of [b.x0, b.x1]) {
    for (const z of [b.z0, b.z1]) {
      const l = model.toLocal(f, x, z);
      xs.push(l.lx);
      zs.push(l.lz);
    }
  }
  return { x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs), y0: b.y0, y1: b.y1 };
}

// The angle (°) a rigid L × T rectangle (the closed deck's depth and height) must be turned about a line along the
// bed for its bounds to come out Lo × To (the opened deck's): least squares over 0…90°. The deck with its bedding is
// close to such a rectangle; what it lacks (the pillow is narrower than the deck) costs a few degrees at most.
function deckAngle(L, Tk, Lo, To) {
  let best = 0;
  let err = Infinity;
  for (let a = 0; a <= 90.001; a += 0.1) {
    const r = a * DEG;
    const e = (L * Math.cos(r) + Tk * Math.sin(r) - Lo) ** 2 + (L * Math.sin(r) + Tk * Math.cos(r) - To) ** 2;
    if (e < err) {
      err = e;
      best = a;
    }
  }
  return best;
}

// Whether a CSS-px point lies inside the uncovered area / inside a convex quad (four projected corners in order).
const inArea = (q, v) => q.x > v.left + 2 && q.x < v.right - 2 && q.y > v.top + 2 && q.y < v.bottom - 2;
function inQuad(q, quad) {
  let sign = 0;
  for (let i = 0; i < quad.length; i++) {
    const a = quad[i];
    const b = quad[(i + 1) % quad.length];
    const c = Math.sign((b.x - a.x) * (q.y - a.y) - (b.y - a.y) * (q.x - a.x));
    if (!c) continue;
    if (sign && c !== sign) return false;
    sign = c;
  }
  return true;
}

// Share of pixels in a CSS-px rect of a PNG screenshot that are the duvet's blue-grey (#8c9cbb, lit or in shade).
function duvetShare(page, png, rect) {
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
    const x0 = Math.max(0, Math.round(r.left * k));
    const y0 = Math.max(0, Math.round(r.top * k));
    const x1 = Math.min(c.width, Math.round(r.right * k));
    const y1 = Math.min(c.height, Math.round(r.bottom * k));
    if (x1 - x0 < 2 || y1 - y0 < 2) return null;
    const d = g.getImageData(x0, y0, x1 - x0, y1 - y0).data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i + 2] > 90 && d[i + 2] - d[i] >= 20 && d[i + 2] - d[i + 1] >= 8) n += 1;
    return n / (d.length / 4);
  }, [`data:image/png;base64,${png.toString('base64')}`, rect]);
}

// The screen rect (CSS px) of room points, null when one does not project.
async function screenRect(page, pts) {
  const xs = [];
  const ys = [];
  for (const pt of pts) {
    const q = await project(page, pt);
    if (!q) return null;
    xs.push(q.x);
    ys.push(q.y);
  }
  return { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) };
}

// Whether a box stands through one of the legs of the bed it is in (model.bedLegs, in the bed's frame).
function throughLeg(b, bed) {
  const { lx, lz } = model.toLocal(bed, b.x, b.z);
  const fp = model.footprint({ width: b.width, depth: b.depth, rotation: (+b.rotation || 0) - (+bed.rotation || 0), x: lx, z: lz });
  return model.bedLegs(bed).some((l) => fp.x0 < l.x1 - 1e-6 && fp.x1 > l.x0 + 1e-6 && fp.z0 < l.z1 - 1e-6 && fp.z1 > l.z0 + 1e-6);
}

// Whether box `b` (a record standing in `cell` of `support`) lies inside model.cellSpace of that cell.
function inSpace(b, support, cell) {
  const sp = model.cellSpace(support, cell);
  const turn = (+b.rotation || 0) - (+support.rotation || 0);
  const fp = model.footprint({ width: b.width, depth: b.depth, rotation: turn, x: 0, z: 0 });
  const { lx, lz } = model.toLocal(support, b.x, b.z);
  const e = 1e-6;
  return lx + fp.x0 >= sp.x0 - e && lx + fp.x1 <= sp.x1 + e && lz + fp.z0 >= sp.z0 - e && lz + fp.z1 <= sp.z1 + e;
}

// -------------------------------------------------------------------------------------- 跳ね上げ式ベッド
async function liftBed(page, ctx, name, fid) {
  const { pass, mobile } = ctx;
  const roomId = FURNITURE[fid][1];
  const room = ROOMS[roomId];
  await show(page, roomId, fid);
  const f = await record(page, fid);
  const lids = model.computeCells(f).filter((c) => c.kind === 'lid');
  check(`${pass} ${name}: two lid cells`, lids.length === 2, lids.map((c) => c.label));
  if (lids.length < 2) return;
  const [a, b] = lids;
  const closed = await moverBox(page, fid, a.id);
  check(`${pass} ${name}: ${a.label} and ${b.label} have the one deck`, same(closed, await moverBox(page, fid, b.id)), closed);
  const lc = localBox(f, closed);
  const top = model.bedTop(f);
  check(`${pass} ${name}: the closed deck lies on the bed, its bedding over the mattress top`,
    lc.x0 >= -f.width / 2 && lc.x1 <= f.width / 2 && lc.z0 >= -f.depth / 2 && lc.z1 <= f.depth / 2 && lc.y1 > top && lc.y1 <= top + 10, { lc, top });
  await page.screenshot({ path: path.join(OUT, `${pass}-${name}-closed.png`) });

  // opened through selectCell (a tap, a search reveal)
  await act(page, 's.actions.selectCell(p[0], p[1]);', fid, a.id);
  await settle(page);
  check(`${pass} ${name}: ${a.label} opens`, (await openCell(page)) === a.id);
  const open = await moverBox(page, fid, a.id);
  check(`${pass} ${name}: the deck opened, and it is ${b.label}'s deck too`, !same(open, closed) && same(open, await moverBox(page, fid, b.id)), { open, closed });
  const inRoom = open.x0 >= -room.width / 2 && open.x1 <= room.width / 2 && open.z0 >= -room.depth / 2 && open.z1 <= room.depth / 2 && open.y1 <= HEIGHT;
  check(`${pass} ${name}: the opened deck stays inside the room`, inRoom, { open, room });
  const lo = localBox(f, open);
  check(`${pass} ${name}: nothing of the opened deck behind the bed's back line or past its ends`,
    lo.z0 >= -f.depth / 2 && lo.x0 >= lc.x0 - 0.01 && lo.x1 <= lc.x1 + 0.01, { lo, lc });
  const angle = deckAngle(lc.z1 - lc.z0, lc.y1 - lc.y0, lo.z1 - lo.z0, lo.y1 - lo.y0);
  check(`${pass} ${name}: the deck opens to 50° (fit ${angle.toFixed(1)}°)`, Math.abs(angle - 50) <= 4, { angle, lc, lo });
  check(`${pass} ${name}: its front edge lifted`, lo.y1 - lc.y1 > 0.55 * (lc.z1 - lc.z0) * Math.sin(50 * DEG), { lo, lc });
  await page.screenshot({ path: path.join(OUT, `${pass}-${name}-open-foot.png`) });

  // a tap into the opened compartment (its floor plan, under where the deck was) keeps it selected
  const ca = model.computeCells(f).find((c) => c.id === a.id);
  const inside = await project(page, roomPoint(f, (ca.x0 + ca.x1) / 2, ca.y1 - 0.3, 0));
  if (inside) {
    await tapAt(page, mobile, inside);
    await settle(page);
    const sel = await selection(page);
    check(`${pass} ${name}: a tap into the opened ${a.label} keeps it`, sel.furnitureId === fid && sel.cellId === a.id && (await openCell(page)) === a.id, { inside, sel });
  } else {
    check(`${pass} ${name}: the opened ${a.label} shows`, false);
  }

  // a tap on the other lid cell's front selects that one; the deck stays as it is
  const pt = await screenPoint(page, fid, b.id);
  await tapAt(page, mobile, pt);
  await settle(page);
  const sel = await selection(page);
  check(`${pass} ${name}: a tap on ${b.label} selects it`, sel.furnitureId === fid && sel.cellId === b.id && (await openCell(page)) === b.id, { pt, sel });
  check(`${pass} ${name}: …and the deck stays open as it was`, same(await moverBox(page, fid, b.id), open), { open, now: await moverBox(page, fid, b.id) });
  await page.screenshot({ path: path.join(OUT, `${pass}-${name}-open-head.png`) });
  await act(page, 's.actions.back();');
  await settle(page);
  check(`${pass} ${name}: back() closes the deck`, (await openCell(page)) === null && same(await moverBox(page, fid, a.id), closed), await moverBox(page, fid, a.id));

  // the viewer zooms in toward the bed's front (the wheel: the camera is theirs from then on), then opens a lid cell:
  // the camera stays only while the opened deck stays in the uncovered area (its top too), else it frames the bed
  // again. On a desktop in a wide window (1920×1080): in a narrower one the sides leave the view before the top would.
  if (!mobile) {
    await page.setViewportSize({ width: 1920, height: 1080 });
    await settle(page);
  }
  const cut = [];
  for (const steps of [4, 6, 8, 10]) {
    await act(page, 's.actions.selectFurniture(null);');
    await settle(page);
    await act(page, 's.actions.selectFurniture(p[0]);', fid);
    await settle(page);
    const at = await project(page, roomPoint(f, 0, 0, f.depth / 2));
    await page.mouse.move(at.x, at.y);
    for (let i = 0; i < steps; i++) {
      await page.mouse.wheel(0, -100);
      await page.waitForTimeout(30);
    }
    await settle(page);
    const zoomed = await act(page, 'return s.scene.debugInfo();');
    await act(page, 's.actions.selectCell(p[0], p[1]);', fid, a.id);
    await settle(page);
    const r = await act(page, 'return s.scene.debugMoverScreenRect(p[0], p[1]);', fid, a.id);
    if (!r || r.behind || r.mover.top < r.visible.top - 1) {
      const kept = same(zoomed.camera, (await act(page, 'return s.scene.debugInfo();')).camera);
      cut.push({ steps, framed: zoomed.framed, kept, top: r?.mover.top, visibleTop: r?.visible.top });
    }
    await act(page, 's.actions.back();');
    await settle(page);
  }
  check(`${pass} ${name}: zoomed in toward its front (4–10 steps), the deck opened for ${a.label} keeps its top in view`, cut.length === 0, cut);
  if (!mobile) {
    await page.setViewportSize({ width: 1440, height: 900 });
    await settle(page);
  }
}

// -------------------------------------------------------------------------------------- 二段ベッド
async function bunkBed(page, ctx) {
  const { pass, mobile } = ctx;
  const fid = 'bd-bunk';
  await show(page, 'bd-bunk', fid);
  const f = await record(page, fid);
  const [cell] = model.computeCells(f);
  const png = await page.screenshot({ path: path.join(OUT, `${pass}-bunkbed.png`) });
  // the duvets' front faces: 18–24 cm above each deck's rails (its slats 3.5 cm under the rails' top, the mattress
  // 13 cm), left of the middle, clear of the ladder at the −x end
  const u = cell.y1;
  const yu = u + 0.55 * (f.height - u);
  for (const [label, y] of [['lower', u], ['upper', yu]]) {
    const z = f.depth / 2 - 1.8;
    const rect = await screenRect(page, [roomPoint(f, -40, y + 19.5, z), roomPoint(f, 10, y + 19.5, z), roomPoint(f, -40, y + 22.5, z), roomPoint(f, 10, y + 22.5, z)]);
    const share = rect ? await duvetShare(page, png, rect) : null;
    check(`${pass} bunkbed: the ${label} bunk is drawn (duvet ${pct(share)} of the probe)`, share != null && share > 0.3, { rect, share });
  }
  const pt = await screenPoint(page, fid, cell.id);
  await tapAt(page, mobile, pt);
  await settle(page);
  const sel = await selection(page);
  check(`${pass} bunkbed: a tap on ${cell.label} selects it`, sel.furnitureId === fid && sel.cellId === cell.id && (await openCell(page)) === cell.id, { pt, sel });
  await page.screenshot({ path: path.join(OUT, `${pass}-bunkbed-open.png`) });
  await act(page, 's.actions.back();');
  await settle(page);
}

// -------------------------------------------------------------------------------------- 宮棚付きベッド
async function miyaBed(page, ctx) {
  const { pass, mobile } = ctx;
  const fid = 'bd-miya';
  await show(page, 'bd-miya', fid);
  const f = await record(page, fid);
  const part = model.furnitureParts(f).find((q) => q.role === 'miya');
  const cell = model.computeCells(f).find((c) => c.part === part?.key);
  check(`${pass} miyabed: a 宮棚 part with its cell`, !!part && !!cell && cell.label === '宮棚', { part: part?.name, cell: cell?.label });
  if (!cell) return;
  await page.screenshot({ path: path.join(OUT, `${pass}-miyabed.png`) });
  const contact = await act(page, 'return s.scene.debugContact(p[0]);', fid);
  check(`${pass} miyabed: contact patches under the six legs and the 宮棚`, contact?.length === 7, contact);

  // from the room side: its front, the +z end
  const front = await screenPoint(page, fid, cell.id);
  await tapAt(page, mobile, front);
  await settle(page);
  let sel = await selection(page);
  check(`${pass} miyabed: a tap on the 宮棚's end (room side) selects it`, sel.furnitureId === fid && sel.cellId === cell.id && (await openCell(page)) === cell.id, { front, sel });
  await page.screenshot({ path: path.join(OUT, `${pass}-miyabed-room-side.png`) });
  await act(page, 's.actions.selectFurniture(p[0]);', fid);
  await settle(page);

  // from the bed side: points on its side toward the mattress, off the screen area of its front target (the +z end)
  const zf = f.depth / 2 + 0.32;
  const target = [];
  for (const [x, y] of [[part.x0, cell.y0 - 3], [part.x1, cell.y0 - 3], [part.x1, cell.y1 + 1.8], [part.x0, cell.y1 + 1.8]]) target.push(await project(page, roomPoint(f, x, y, zf)));
  const visible = (await act(page, 'return s.scene.debugScreenRect(p[0]);', fid)).visible;
  let hit = null;
  const tried = [];
  for (const lz of [0, 15, -15, 30, -30]) {
    for (const fy of [0.6, 0.45, 0.8]) {
      const q = await project(page, roomPoint(f, part.x0 - 0.12, lerp(cell.y0, cell.y1, fy), lz));
      if (!q || !inArea(q, visible) || (target.every(Boolean) && inQuad(q, target))) continue;
      await tapAt(page, mobile, q);
      await settle(page);
      sel = await selection(page);
      tried.push({ lz, fy, q, sel });
      if (sel.furnitureId === fid && sel.cellId === cell.id) {
        hit = q;
        break;
      }
      await act(page, 's.actions.selectFurniture(p[0]);', fid);
      await settle(page);
    }
    if (hit) break;
  }
  check(`${pass} miyabed: a tap on the 宮棚 from the bed side selects it`, !!hit, tried.slice(0, 4));
  if (hit) await page.screenshot({ path: path.join(OUT, `${pass}-miyabed-bed-side.png`) });
  await act(page, 's.actions.selectFurniture(p[0]);', fid);
  await settle(page);

  // a small ふた付きの箱 in it stands on its shelf, inside the cell
  await act(page, 'return s.actions.placeFurniture(p[0], p[1], p[2]);', 'bd-mbox', fid, cell.id);
  const placed = await until(page, 'bd-mbox', `f.restsIn === ${JSON.stringify(cell.id)}`);
  await settle(page);
  const box = await record(page, 'bd-mbox');
  const pose = await act(page, 'return s.scene.debugPiecePose(p[0]);', 'bd-mbox');
  const sp = model.cellSpace(f, cell);
  check(`${pass} miyabed: a ふた付きの箱 goes into the 宮棚`, placed, box);
  check(`${pass} miyabed: …stands on its shelf (y ${pose?.y})`, !!pose && Math.abs(pose.y - sp.y0) < 1e-6, { pose, y0: sp.y0 });
  check(`${pass} miyabed: …inside the cell`, placed && inSpace(box, f, cell) && pose.y + box.height <= sp.y0 + sp.height + 1e-6, { box, sp });
  await act(page, 's.actions.selectFurniture(p[0]);', 'bd-mbox');
  await settle(page);
  await page.screenshot({ path: path.join(OUT, `${pass}-miyabed-box.png`) });

  // and from the bed side a tap on that box selects the box (the target over the mattress side lets it answer)
  await act(page, 's.actions.selectFurniture(p[0]);', fid);
  await settle(page);
  const bl = model.toLocal(f, box.x, box.z);
  let got = null;
  const seen = [];
  for (const dz of [0, 5, -5]) {
    for (const fy of [0.75, 0.6, 0.9]) {
      const q = await project(page, roomPoint(f, bl.lx - box.width / 2 - 0.05, sp.y0 + box.height * fy, bl.lz + dz));
      if (!q || !inArea(q, visible)) continue;
      await tapAt(page, mobile, q);
      await settle(page);
      const s2 = await selection(page);
      seen.push({ dz, fy, q, s2 });
      if (s2.furnitureId === 'bd-mbox') {
        got = q;
        break;
      }
      await act(page, 's.actions.selectFurniture(p[0]);', fid);
      await settle(page);
    }
    if (got) break;
  }
  check(`${pass} miyabed: a tap from the bed side on the box in the 宮棚 selects the box`, !!got, seen.slice(0, 4));
  await act(page, 's.actions.selectFurniture(null);');
  await settle(page);
}

// -------------------------------------------------------------------------------------- パイプベッド
async function pipeBed(page, ctx) {
  const { pass } = ctx;
  const fid = 'bd-pipe';
  await show(page, 'bd-pipe', fid);
  const f = await record(page, fid);
  const [cell] = model.computeCells(f);
  await page.screenshot({ path: path.join(OUT, `${pass}-pipebed.png`) });
  // under the legs: four corners and the middle pair of a bed longer than 150 cm, each a small patch
  const grids = (await act(page, 'return s.scene.debugContact(p[0]);', fid)) ?? [];
  const legs = [];
  for (const lx of [-f.width / 2 + 2, 0, f.width / 2 - 2]) for (const lz of [-f.depth / 2 + 2, f.depth / 2 - 2]) legs.push(model.localToRoom(f, lx, lz));
  const centres = grids.map((g) => ({ x: (g.x0 + g.x1) / 2, z: (g.z0 + g.z1) / 2, w: g.x1 - g.x0, d: g.z1 - g.z0 }));
  const matched = legs.every((l) => centres.some((c) => Math.hypot(c.x - l.x, c.z - l.z) < 2.5));
  check(`${pass} pipebed: a contact patch under each of the ${legs.length} legs, nothing else`, grids.length === legs.length && matched, { grids, legs });
  check(`${pass} pipebed: …each a small one`, centres.every((c) => c.w < 16 && c.d < 16), centres);
  // the middle pair that boxes put in keep clear of (model.bedLegs) stands where the scene draws it
  const mid = model.bedLegs(f).map((l) => model.localToRoom(f, (l.x0 + l.x1) / 2, (l.z0 + l.z1) / 2));
  check(`${pass} pipebed: model.bedLegs has the middle pair where the scene draws it`, mid.length === 2
    && mid.every((l) => centres.some((c) => Math.hypot(c.x - l.x, c.z - l.z) < 0.02)), { mid, centres });

  // a ふた付きの箱 in its ベッド下 stands on the floor, inside the cell
  await act(page, 'return s.actions.placeFurniture(p[0], p[1], p[2]);', 'bd-pbox', fid, cell.id);
  const placed = await until(page, 'bd-pbox', `f.restsIn === ${JSON.stringify(cell.id)}`);
  await settle(page);
  const box = await record(page, 'bd-pbox');
  const pose = await act(page, 'return s.scene.debugPiecePose(p[0]);', 'bd-pbox');
  const sp = model.cellSpace(f, cell);
  check(`${pass} pipebed: a ふた付きの箱 goes into ${cell.label}`, placed, box);
  check(`${pass} pipebed: …stands on the floor (y ${pose?.y})`, !!pose && Math.abs(pose.y - sp.y0) < 1e-6, { pose, sp });
  check(`${pass} pipebed: …inside the cell, under the rails`, placed && inSpace(box, f, cell) && pose.y + box.height <= sp.y0 + sp.height + 1e-6, { box, sp });
  check(`${pass} pipebed: …beside the front middle leg, not through it, its front at the front of the cell`, placed && !throughLeg(box, f)
    && Math.abs(model.toLocal(f, box.x, box.z).lz + box.depth / 2 - sp.z1) < 1e-6, { box, legs: model.bedLegs(f), sp });
  await act(page, 's.actions.selectFurniture(p[0]);', 'bd-pbox');
  await settle(page);
  await page.screenshot({ path: path.join(OUT, `${pass}-pipebed-box.png`) });
  await act(page, 's.actions.selectFurniture(null);');
  await settle(page);
}

// --------------------------------------------------------------------------------------------- run
async function run({ name, mobile }) {
  console.log(`\n[${name}]`);
  const app = await launchScene({ mobile, reducedMotion: 'reduce', seed: seed() });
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
    const ctx = { pass: name, mobile };
    await liftBed(page, ctx, 'liftbed', 'bd-lift');
    await liftBed(page, ctx, 'liftbed-turned', 'bd-lift2');
    await bunkBed(page, ctx);
    await miyaBed(page, ctx);
    await pipeBed(page, ctx);
    check(`[${name}] no console errors`, app.consoleErrors.length === 0, app.consoleErrors.slice(0, 5));
  } finally {
    await app.close();
  }
}

await mkdir(OUT, { recursive: true });
for (const p of [{ name: 'desktop', mobile: false }, { name: 'phone', mobile: true }]) {
  if (passArg && !passArg.includes(p.name)) continue;
  const t0 = Date.now();
  await run(p);
  console.log(`  (${p.name}: ${((Date.now() - t0) / 1000).toFixed(1)} s)`);
}
console.log(`\n${checks - failures} of ${checks} checks passed`);
process.exitCode = failures ? 1 : 0;
