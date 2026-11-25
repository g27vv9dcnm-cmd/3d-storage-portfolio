// Room outlines for しまいどころ (design 2026-11-05 §6–§7). A room's optional `outline` lists its corners { id, x, z }
// (cm, room coordinates: x to the right, z toward the front) clockwise seen from above; wall k runs from corner k to
// corner k + 1 (the last one back to the first) and is named by corner k's id. A room without one is the rectangle
// ±width/2, ±depth/2 with the corners back, right, front and left. Pure geometry: no DOM, no THREE, no imports
// (js/model.js re-exports all of it). No function changes what it is given; the edits return { outline } or
// { error } with the sentence to show.

export const SHAPE_LIMITS = Object.freeze({ cornersMin: 3, cornersMax: 12, wallMin: 30, coordMax: 4000 });

export const SHAPE_MSG = Object.freeze({
  corners: '角は3〜12個にしてください',
  data: '部屋の形のデータが正しくありません',
  wallShort: '壁の長さは30cm以上にしてください',
  size: '部屋の横幅と奥行きは50〜2000cmにしてください',
  cross: '壁どうしが交差しない形にしてください',
  lengthBad: 'この長さにすると、ほかの壁が短くなりすぎるか交差するため、できません。',
  angleBad: 'この角度にすると、ほかの壁が短くなりすぎるか交差するため、できません。',
  angleRange: '角度は1〜359°で入力してください',
  numberOnly: '数字で入力してください',
  cornersMax: '角は12個までです。',
  cantInsert: 'この壁は短いため、角を足せません。',
  cornersMin: '角は3つより少なくできません',
  templateSmall: 'この大きさの部屋では、この形にできません。',
  drawMax: '角は12個までです。最初の角を押して形を閉じてください。',
  pushBad: 'この長さにすると、壁が短くなりすぎるか交差するため、できません。',
  cutBad: 'この長さで切ると、壁が短くなりすぎるか交差するため、できません。',
});

const EPS = 1e-6;
const BOUNDS_SLACK = 1e-4;                       // rectInOutline: a rectangle that fits reaches at most √2·EPS past the bounds
const ROOM_MIN = 50, ROOM_MAX = 2000;            // a room's width and depth, as js/model.js LIMITS.roomMin / roomMax
const ID_CHARS = 'abcdefghijklmnopqrstuvwxyz0123456789';
const round6 = (v) => Math.round(v * 1e6) / 1e6 + 0;  // + 0 turns -0 into 0
const roundCm = (v) => Math.round(v) + 0;
const sizeOf = (v) => (Number.isFinite(+v) && +v > 0 ? +v : 1);  // as model.js dimOf
// A number as a typed field gives it: a string is trimmed and read, '' is no number.
const numberOf = (v) => (typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN);
const copy = (p) => ({ ...p });
const indexOf = (outline, id) => (Array.isArray(outline) ? outline.findIndex((p) => p?.id === id) : -1);

// ------------------------------------------------------------------------------------------- reading

// The implicit rectangle of a room without an outline.
export function rectOutline(width, depth) {
  const w = width / 2, d = depth / 2;
  return [{ id: 'back', x: -w, z: -d }, { id: 'right', x: w, z: -d }, { id: 'front', x: w, z: d }, { id: 'left', x: -w, z: d }];
}

export function isShaped(room) {
  return Array.isArray(room?.outline);
}

export function roomOutline(room) {
  return isShaped(room) ? room.outline : rectOutline(sizeOf(room?.width), sizeOf(room?.depth));
}

// Four corners and every wall along x or z: a rectangle (四角い部屋), placed anywhere.
export function isRectOutline(outline) {
  return Array.isArray(outline) && outline.length === 4
    && wallsOf(outline).every((w) => Math.abs(w.ux) < 1e-9 || Math.abs(w.uz) < 1e-9);
}

export function isRectRoom(room) {
  return !isShaped(room) || isRectOutline(room.outline);
}

export function outlineBounds(outline) {
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const p of outline) {
    x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x);
    z0 = Math.min(z0, p.z); z1 = Math.max(z1, p.z);
  }
  return { x0, x1, z0, z1 };
}

export function roomBounds(room) {
  return outlineBounds(roomOutline(room));
}

// Shoelace on (x, z): positive for corners clockwise seen from above (z grows toward the front, down the plan).
export function signedArea(outline) {
  let s = 0;
  for (let k = 0; k < outline.length; k++) {
    const a = outline[k], b = outline[(k + 1) % outline.length];
    s += a.x * b.z - b.x * a.z;
  }
  return s / 2;
}

// The walls in order: from corner a to corner b, its unit direction u and n = (−uz, ux), which points into the room.
export function wallsOf(outline) {
  return outline.map((a, index) => {
    const b = outline[(index + 1) % outline.length];
    const length = Math.hypot(b.x - a.x, b.z - a.z);
    const ux = (b.x - a.x) / length, uz = (b.z - a.z) / length;
    return { id: a.id, index, a, b, length, ux, uz, nx: 0 - uz, nz: ux };
  });
}

// The inside angle at a corner in degrees (90 at a rectangle's corner, 270 at the notch of an L, 180 on a straight wall).
export function cornerAngle(outline, index) {
  const n = outline.length, k = ((index % n) + n) % n;
  const [p, c, q] = [outline[(k - 1 + n) % n], outline[k], outline[(k + 1) % n]];
  const ix = c.x - p.x, iz = c.z - p.z, ox = q.x - c.x, oz = q.z - c.z;
  return 180 - (Math.atan2(ix * oz - iz * ox, ix * ox + iz * oz) * 180) / Math.PI;
}

// ------------------------------------------------------------------------------------------- checks

const coordOk = (v) => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= SHAPE_LIMITS.coordMax;

// Every corner an object with an id of its own (a string, not empty) and x, z within the limits.
function cornersOk(outline) {
  const ids = new Set();
  for (const p of outline) {
    if (!p || typeof p !== 'object' || typeof p.id !== 'string' || !p.id || ids.has(p.id)) return false;
    if (!coordOk(p.x) || !coordOk(p.z)) return false;
    ids.add(p.id);
  }
  return true;
}

// The first problem of an outline (design §7.1, checked in this order), or null.
export function outlineProblem(outline) {
  const { cornersMin, cornersMax, wallMin } = SHAPE_LIMITS;
  if (!Array.isArray(outline) || outline.length < cornersMin || outline.length > cornersMax) return SHAPE_MSG.corners;
  if (!cornersOk(outline) || !(signedArea(outline) > 0)) return SHAPE_MSG.data;
  const walls = wallsOf(outline);
  if (walls.some((w) => w.length < wallMin - EPS)) return SHAPE_MSG.wallShort;
  const b = outlineBounds(outline);
  const W = round6(b.x1 - b.x0), D = round6(b.z1 - b.z0);      // as js/model.js stores them (normalizeRecord)
  if (W < ROOM_MIN || W > ROOM_MAX || D < ROOM_MIN || D > ROOM_MAX) return SHAPE_MSG.size;
  return crossing(walls) ? SHAPE_MSG.cross : null;
}

// The first problem of an outline an edit made (a corner moved or taken away, a drawing closed), or null: as
// outlineProblem, but when its corners run the other way round (a corner moved through a wall turns the room inside
// out, or flat), the checks after that one are made on it turned back, and when they pass it is walls that cross.
export function editProblem(outline) {
  const problem = outlineProblem(outline);
  if (problem !== SHAPE_MSG.data || !cornersOk(outline)) return problem;
  const turned = outlineProblem([...outline].reverse());
  return turned && turned !== SHAPE_MSG.data ? turned : SHAPE_MSG.cross;
}

// Walls that are not neighbours meet (closed segments, within EPS), or neighbours fold back onto each other.
function crossing(walls) {
  const n = walls.length;
  for (let i = 0; i < n; i++) {
    const w = walls[i], v = walls[(i + 1) % n];
    if (Math.abs(w.ux * v.uz - w.uz * v.ux) < 1e-9 && w.ux * v.ux + w.uz * v.uz < 0) return true;
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;    // neighbours through the first corner
      if (segmentGap(w, walls[j]) <= EPS) return true;
    }
  }
  return false;
}

const orient = (a, b, c) => (b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x);

// Distance between two walls as closed segments (0 when they cross).
function segmentGap(w, v) {
  const d1 = orient(w.a, w.b, v.a), d2 = orient(w.a, w.b, v.b), d3 = orient(v.a, v.b, w.a), d4 = orient(v.a, v.b, w.b);
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) return 0;
  return Math.min(wallDistance(v, w.a.x, w.a.z), wallDistance(v, w.b.x, w.b.z), wallDistance(w, v.a.x, v.a.z), wallDistance(w, v.b.x, v.b.z));
}

// Distance from (x, z) to the wall as a segment.
function wallDistance(w, x, z) {
  const t = Math.max(0, Math.min(w.length, (x - w.a.x) * w.ux + (z - w.a.z) * w.uz));
  return Math.hypot(x - w.a.x - t * w.ux, z - w.a.z - t * w.uz);
}

// The outline as { id, x, z } copies when it passes the check (anything else on a corner is left out), else null.
export function normalizeOutline(raw) {
  if (outlineProblem(raw)) return null;
  return raw.map((p) => ({ id: p.id, x: p.x, z: p.z }));
}

// A new corner id: `c` and five of [a-z0-9], one the outline does not use. A `rand` that keeps giving taken ids ends
// in the first free one counted up from c00000.
export function newCornerId(outline, rand = Math.random) {
  const taken = new Set(Array.isArray(outline) ? outline.map((p) => p?.id) : []);
  const pick = () => {
    const r = Number(rand());
    return ID_CHARS[Number.isFinite(r) ? Math.min(35, Math.max(0, Math.floor(r * 36))) : 0];
  };
  for (let tries = 0; tries < 100; tries++) {
    let id = 'c';
    for (let i = 0; i < 5; i++) id += pick();
    if (!taken.has(id)) return id;
  }
  for (let k = 0; ; k++) {
    const id = `c${k.toString(36).padStart(5, '0')}`;
    if (!taken.has(id)) return id;
  }
}

// ------------------------------------------------------------------------------------------- edits (design §7.3)

// Wall k gets the length L: corner k + 1 moves along it. The walls after it keep their directions: wall j takes the
// part of the move along it by changing its length and corner j + 1 moves by the rest, until nothing is left (or the
// wall that ends at corner k, which takes whatever is left: corner k never moves). A rectangle stays a rectangle.
export function setWallLength(outline, wallId, length) {
  const L = numberOf(length);
  if (!Number.isFinite(L)) return { error: SHAPE_MSG.numberOnly };
  if (L < SHAPE_LIMITS.wallMin - EPS) return { error: SHAPE_MSG.wallShort };
  const k = indexOf(outline, wallId);
  if (k < 0) return { error: SHAPE_MSG.data };
  const w = wallsOf(outline)[k];
  const d = L - w.length;
  return passOn(outline, k, { x: d * w.ux, z: d * w.uz }, SHAPE_MSG.lengthBad);
}

// How far into the room a wall's middle sees, straight in along its inward normal, to the nearest wall in front (cm);
// 0 for an unknown wall. The 3D handle of a slope's 斜めの幅 stops there.
export function wallReach(outline, wallId) {
  const w = Array.isArray(outline) && outline.length >= 3 ? wallsOf(outline).find((x) => x.id === wallId) : null;
  if (!w || !(w.length > 0)) return 0;
  const p = { x: (w.a.x + w.b.x) / 2, z: (w.a.z + w.b.z) / 2 };
  let best = Infinity;
  for (const e of wallsOf(outline)) {
    const ex = e.b.x - e.a.x, ez = e.b.z - e.a.z;
    const den = w.nx * ez - w.nz * ex;
    if (Math.abs(den) < 1e-9) continue;
    const t = ((e.a.x - p.x) * ez - (e.a.z - p.z) * ex) / den;
    const u = ((e.a.x - p.x) * w.nz - (e.a.z - p.z) * w.nx) / den;
    if (t > 0.5 && u >= -1e-9 && u <= 1 + 1e-9) best = Math.min(best, t);
  }
  return Number.isFinite(best) ? best : 0;
}

// Wall k moved straight in by `offset` cm (out when it is negative), as a handle in 3D drags it (design 2026-11-11
// §1B): each of its corners slides along the wall next to it, so those keep their directions; a neighbour on the
// wall's own line (no slide would do) lets that corner move straight in. Nothing is checked here (editProblem is).
export function moveWall(outline, wallId, offset) {
  const k = indexOf(outline, wallId);
  const d = Number(offset);
  if (k < 0 || !Number.isFinite(d)) return outline;
  const n = outline.length;
  const ws = wallsOf(outline);
  const w = ws[k], before = ws[(k - 1 + n) % n], after = ws[(k + 1) % n];
  const slide = (u) => {
    const along = u.ux * w.nx + u.uz * w.nz;
    return Math.abs(along) < 0.05 ? { x: w.nx * d, z: w.nz * d } : { x: (u.ux * d) / along, z: (u.uz * d) / along };
  };
  const a = slide(before), b = slide(after);
  return outline.map((p, i) => {
    if (i === k) return { ...p, x: p.x + a.x, z: p.z + a.z };
    if (i === (k + 1) % n) return { ...p, x: p.x + b.x, z: p.z + b.z };
    return p;
  });
}

// Corner k gets the inside angle θ: wall k turns about corner k (its length kept), so its direction is the direction
// of the wall before it turned by 180° − θ (positive from +x toward +z), and the move of corner k + 1 is passed on as
// for a length. Wall k may turn any way (a 270° notch made straight turns it by 90°): only the walls that stretch
// must not turn round (design §7.3).
export function setCornerAngle(outline, cornerId, deg) {
  const a = numberOf(deg);
  if (!Number.isFinite(a)) return { error: SHAPE_MSG.numberOnly };
  if (a < 1 || a > 359) return { error: SHAPE_MSG.angleRange };
  const k = indexOf(outline, cornerId);
  if (k < 0) return { error: SHAPE_MSG.data };
  const n = outline.length, walls = wallsOf(outline);
  const before = walls[(k - 1 + n) % n], w = walls[k];
  const t = ((180 - a) * Math.PI) / 180, c = Math.cos(t), s = Math.sin(t);
  const ux = before.ux * c - before.uz * s, uz = before.ux * s + before.uz * c;
  const p = outline[k], q = outline[(k + 1) % n];
  return passOn(outline, k, { x: p.x + w.length * ux - q.x, z: p.z + w.length * uz - q.z }, SHAPE_MSG.angleBad, k);
}

// Corner k + 1 moves by r and the move goes on round the outline (setWallLength). The corners that move are rounded
// to 1e-6. Every wall but the last one that took the rest (and the wall an angle turned, `turned`) must still point
// the way it did, and the result must pass the check; else `fail`.
function passOn(outline, k, r, fail, turned = -1) {
  const n = outline.length, walls = wallsOf(outline);
  const next = outline.map(copy);
  const move = (i, m) => { next[i] = { ...next[i], x: round6(outline[i].x + m.x), z: round6(outline[i].z + m.z) }; };
  let j = (k + 1) % n;
  let absorbing = -1;
  move(j, r);
  for (;;) {
    if ((j + 1) % n === k) { absorbing = j; break; }
    const w = walls[j];
    const along = r.x * w.ux + r.z * w.uz;
    const rest = { x: r.x - along * w.ux, z: r.z - along * w.uz };
    if (Math.hypot(rest.x, rest.z) < 1e-9) break;
    j = (j + 1) % n;
    move(j, rest);
    r = rest;
  }
  for (const w of walls) {
    if (w.index === absorbing || w.index === turned) continue;
    const a = next[w.index], b = next[(w.index + 1) % n];
    if (!((b.x - a.x) * w.ux + (b.z - a.z) * w.uz > 0)) return { error: fail };
  }
  return outlineProblem(next) ? { error: fail } : { outline: next };
}

// A corner in the middle of the wall, or `at` cm from the wall's start where both parts stay wallMin long (its new id
// names the second part, the first part keeps the wall's id).
export function insertCorner(outline, wallId, { id, at } = {}) {
  const k = indexOf(outline, wallId);
  if (k < 0) return { error: SHAPE_MSG.data };
  if (outline.length >= SHAPE_LIMITS.cornersMax) return { error: SHAPE_MSG.cornersMax };
  const w = wallsOf(outline)[k];
  if (w.length < 2 * SHAPE_LIMITS.wallMin - EPS) return { error: SHAPE_MSG.cantInsert };
  const cid = typeof id === 'string' && id && indexOf(outline, id) < 0 ? id : newCornerId(outline);
  const min = SHAPE_LIMITS.wallMin;
  const corner = typeof at === 'number' && at >= min - EPS && at <= w.length - min + EPS
    ? { id: cid, x: round6(w.a.x + at * w.ux), z: round6(w.a.z + at * w.uz) }
    : { id: cid, x: round6((w.a.x + w.b.x) / 2), z: round6((w.a.z + w.b.z) / 2) };
  const next = [...outline.slice(0, k + 1).map(copy), corner, ...outline.slice(k + 1).map(copy)];
  const problem = outlineProblem(next);
  return problem ? { error: problem } : { outline: next, id: cid };
}

// Without the corner: the wall before it runs on to the next corner and keeps its id.
export function removeCorner(outline, cornerId) {
  const k = indexOf(outline, cornerId);
  if (k < 0) return { error: SHAPE_MSG.data };
  if (outline.length <= SHAPE_LIMITS.cornersMin) return { error: SHAPE_MSG.cornersMin };
  const next = outline.filter((_, i) => i !== k).map(copy);
  const problem = editProblem(next);
  return problem ? { error: problem } : { outline: next };
}

// ------------------------------------------------------------------- push and cut (design 2026-11-15)

// Corners `touched` (by id) that sit on the corner before them or on the line through their neighbours go, one at a time,
// until none does. Corners the edit did not touch stay, and so do corners that were already straight before it
// (角を足す makes those on purpose). Of two corners on one spot the new one goes first, then the one the edit moved,
// then the later one. An old corner that goes for being straight hands its id to a new neighbour, so its wall keeps
// its name (doors and windows are kept by wall id).
function tidy(outline, input, touched, fresh, moved = new Set()) {
  const straight = new Set();
  input.forEach((c, i) => {
    const m = input.length, p = input[(i - 1 + m) % m], q = input[(i + 1) % m];
    const ax = c.x - p.x, az = c.z - p.z, bx = q.x - c.x, bz = q.z - c.z;
    const la = Math.hypot(ax, az), lb = Math.hypot(bx, bz);
    if (la > 1e-6 && lb > 1e-6 && Math.abs(ax * bz - az * bx) <= 1e-9 * la * lb + 1e-9 && ax * bx + az * bz > 0) straight.add(c.id);
  });
  let next = outline.map(copy);
  const rank = (id) => (fresh.has(id) ? 0 : moved.has(id) ? 1 : 2);
  for (let changed = true; changed && next.length > SHAPE_LIMITS.cornersMin - 1;) {
    changed = false;
    const n = next.length;
    for (let i = 0; i < n; i++) {
      const pi = (i - 1 + n) % n, p = next[pi], c = next[i], q = next[(i + 1) % n];
      if (Math.hypot(c.x - p.x, c.z - p.z) < 1e-6) {
        const tc = touched.has(c.id), tp = touched.has(p.id);
        if (!tc && !tp) continue;
        const drop = tc && tp ? (rank(p.id) < rank(c.id) ? pi : i) : tc ? i : pi;
        next = next.filter((_, j) => j !== drop);
        changed = true;
        break;
      }
      if (!touched.has(c.id) || straight.has(c.id)) continue;
      const ax = c.x - p.x, az = c.z - p.z, bx = q.x - c.x, bz = q.z - c.z;
      const la = Math.hypot(ax, az), lb = Math.hypot(bx, bz);
      if (lb < 1e-6) continue;   // on top of the next one: dealt with when that one is reached
      // On the line through its neighbours: straight through, or the tip of a spur folding back (a whole wall moved in).
      if (Math.abs(ax * bz - az * bx) <= 1e-9 * la * lb + 1e-9) {
        if (!fresh.has(c.id)) {
          const heir = fresh.has(p.id) ? pi : fresh.has(q.id) ? (i + 1) % n : -1;
          if (heir >= 0) next[heir] = { ...next[heir], id: c.id };
        }
        next = next.filter((_, j) => j !== i);
        changed = true;
        break;
      }
    }
  }
  return next;
}

// The outline an edit made, tidied, or why it cannot be: more corners than allowed, or any other problem (`fail`).
function finishEdit(outline, before, next, touched, fresh, fail, moved) {
  const out = tidy(next, before, touched, fresh, moved).map((p) => ({ id: p.id, x: round6(p.x), z: round6(p.z) }));
  if (sameShape(out, before)) return { outline: before.map(copy), same: true };
  if (out.length > SHAPE_LIMITS.cornersMax) return { error: SHAPE_MSG.cornersMax };
  return outlineProblem(out) ? { error: fail } : { outline: out };
}

// Where the line through a (direction u) meets the line through b (direction v); null when they are parallel.
function meet(a, u, b, v) {
  const det = u.x * v.z - u.z * v.x;
  if (Math.abs(det) < 1e-9) return null;
  const t = ((b.x - a.x) * v.z - (b.z - a.z) * v.x) / det;
  return { x: a.x + u.x * t, z: a.z + u.z * t };
}

// 壁を押し出す: on wall k (corner k → corner k + 1), the part from `from` to `from + width` cm (from corner k) moves
// out of the room by d1 at its start (①) and d2 at its end (②); negative moves in. Equal moves keep the part parallel to
// the wall, different ones slant it (design 2026-11-15). The whole wall moves its two corners along the walls beside it
// (so those stretch or shrink, slanted or not), unless a wall beside it runs the same way as it.
export function pushWall(outline, wallId, { from, width, d1, d2 } = {}, { rand = Math.random } = {}) {
  const a0 = numberOf(from), w0 = numberOf(width), m1 = numberOf(d1), m2 = numberOf(d2 ?? d1);
  if (![a0, w0, m1, m2].every(Number.isFinite)) return { error: SHAPE_MSG.numberOnly };
  const k = indexOf(outline, wallId);
  if (k < 0) return { error: SHAPE_MSG.data };
  const n = outline.length, walls = wallsOf(outline), w = walls[k];
  const a = Math.max(0, Math.min(w.length, a0)), b = Math.max(a, Math.min(w.length, a0 + w0));
  if (b - a < SHAPE_LIMITS.wallMin - EPS && b - a < w.length - EPS) return { error: SHAPE_MSG.wallShort };
  const ox = 0 - w.nx, oz = 0 - w.nz;   // out of the room
  const pt = (t, d) => ({ x: w.a.x + w.ux * t + ox * d, z: w.a.z + w.uz * t + oz * d });
  const k1 = (k + 1) % n;
  if (a < EPS && b > w.length - EPS) {
    if (Math.abs(m1) < EPS && Math.abs(m2) < EPS) return { outline: outline.map(copy), same: true };
    const s = pt(0, m1), e = pt(w.length, m2), dir = { x: e.x - s.x, z: e.z - s.z };
    const pw = walls[(k - 1 + n) % n], nw = walls[k1];
    const P = meet(s, dir, pw.a, { x: pw.ux, z: pw.uz }), Q = meet(s, dir, nw.a, { x: nw.ux, z: nw.uz });
    if (P && Q) {
      // The walls beside it must still run the way they did, and the moved wall too.
      const okP = (P.x - pw.a.x) * pw.ux + (P.z - pw.a.z) * pw.uz > EPS;
      const okQ = (nw.b.x - Q.x) * nw.ux + (nw.b.z - Q.z) * nw.uz > EPS;
      const okW = (Q.x - P.x) * w.ux + (Q.z - P.z) * w.uz > EPS;
      if (!okP || !okQ || !okW) return { error: SHAPE_MSG.pushBad };
      const next = outline.map((c, i) => (i === k ? { id: c.id, ...P } : i === k1 ? { id: c.id, ...Q } : copy(c)));
      const ids = new Set([outline[k].id, outline[k1].id]);
      return finishEdit(outline, outline, next, ids, new Set(), SHAPE_MSG.pushBad, ids);
    }
  }
  const ids = [];
  const fresh = () => {
    const id = newCornerId([...outline, ...ids.map((x) => ({ id: x }))], rand);
    ids.push(id);
    return id;
  };
  const added = [pt(a, 0), pt(a, m1), pt(b, m2), pt(b, 0)].map((p) => ({ id: fresh(), ...p }));
  const next = [...outline.slice(0, k + 1).map(copy), ...added, ...outline.slice(k + 1).map(copy)];
  const touched = new Set([outline[k].id, outline[k1].id, ...ids]);
  return finishEdit(outline, outline, next, touched, new Set(ids), SHAPE_MSG.pushBad);
}

// 角を斜めに切る: corner k becomes two corners, c1 cm back along the wall before it (①) and c2 cm on along the wall
// after it (②), clamped to those walls. The second keeps the corner's id, so the wall after it keeps its name. A notch
// (an inside angle over 180°) cut this way is filled on a slant.
export function cutCorner(outline, cornerId, c1, c2, { rand = Math.random } = {}) {
  const v1 = numberOf(c1), v2 = numberOf(c2 ?? c1);
  if (!Number.isFinite(v1) || !Number.isFinite(v2)) return { error: SHAPE_MSG.numberOnly };
  const k = indexOf(outline, cornerId);
  if (k < 0) return { error: SHAPE_MSG.data };
  const n = outline.length, walls = wallsOf(outline);
  const before = walls[(k - 1 + n) % n], after = walls[k], c = outline[k];
  const s1 = Math.max(0, Math.min(before.length, v1)), s2 = Math.max(0, Math.min(after.length, v2));
  if (!(s1 > 0 && s2 > 0)) return { outline: outline.map(copy), same: true };
  const id = newCornerId(outline, rand);
  const p1 = { id, x: c.x - before.ux * s1, z: c.z - before.uz * s1 };
  const p2 = { id: c.id, x: c.x + after.ux * s2, z: c.z + after.uz * s2 };
  const next = [...outline.slice(0, k).map(copy), p1, p2, ...outline.slice(k + 1).map(copy)];
  const touched = new Set([id, c.id, outline[(k - 1 + n) % n].id, outline[(k + 1) % n].id]);
  return finishEdit(outline, outline, next, touched, new Set([id]), SHAPE_MSG.cutBad, new Set([c.id]));
}

// ------------------------------------------------------------------------------------------- templates (design §7.2)

export const TEMPLATES = Object.freeze([
  Object.freeze({ kind: 'rect', label: '長方形' }),
  Object.freeze({ kind: 'l', label: 'L字' }),
  Object.freeze({ kind: 'trapezoid', label: '台形' }),
  Object.freeze({ kind: 'cut', label: '角が斜め' }),
]);

// The template's outline over the bounds { x0, x1, z0, z1 }, in whole cm; the corners it adds get new ids.
export function templateOutline(kind, bounds, { rand } = {}) {
  const { x0, x1, z0, z1 } = bounds || {};
  if (![x0, x1, z0, z1].every(Number.isFinite)) return { error: SHAPE_MSG.data };
  const W = x1 - x0, D = z1 - z0;
  const r10 = (v) => Math.round(v / 10) * 10;
  const within = (v, lo, hi) => (lo > hi ? null : Math.min(hi, Math.max(lo, v)));
  const min = SHAPE_LIMITS.wallMin;
  const out = [];
  const add = (id, x, z) => { out.push({ id: id ?? newCornerId(out, rand), x: roundCm(x), z: roundCm(z) }); };
  if (kind === 'rect') {
    add('back', x0, z0); add('right', x1, z0); add('front', x1, z1); add('left', x0, z1);
  } else if (kind === 'l') {
    const cw = within(r10(0.4 * W), min, W - min), cd = within(r10(0.4 * D), min, D - min);
    if (cw == null || cd == null) return { error: SHAPE_MSG.templateSmall };
    add('back', x0, z0); add('right', x1, z0); add(null, x1, z1 - cd); add(null, x1 - cw, z1 - cd);
    add('front', x1 - cw, z1); add('left', x0, z1);
  } else if (kind === 'trapezoid') {
    const s = within(r10(0.25 * W), 10, W - min);
    if (s == null) return { error: SHAPE_MSG.templateSmall };
    add('back', x0, z0); add('right', x1 - s, z0); add('front', x1, z1); add('left', x0, z1);
  } else if (kind === 'cut') {
    const m = Math.min(W, D), c = within(r10(0.3 * m), min, m - min);
    if (c == null) return { error: SHAPE_MSG.templateSmall };
    add('back', x0, z0); add('right', x1, z0); add(null, x1, z1 - c); add('front', x1 - c, z1); add('left', x0, z1);
  } else {
    return { error: SHAPE_MSG.data };
  }
  const problem = outlineProblem(out);
  return problem ? { error: problem } : { outline: out };
}

// ------------------------------------------------------------------------------------------- comparing, drawing

// The same corner positions (within 1e-6) in the same order round the outline, from any start; ids do not count.
export function sameShape(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
  const n = a.length;
  const at = (p, q) => Math.abs(p.x - q.x) <= EPS && Math.abs(p.z - q.z) <= EPS;
  for (let s = 0; s < n; s++) {
    let same = true;
    for (let i = 0; i < n && same; i++) same = at(a[i], b[(i + s) % n]);
    if (same) return true;
  }
  return false;
}

// Points drawn either way round, clockwise (copies).
export function orientClockwise(points) {
  const list = (points || []).map(copy);
  return signedArea(list) < 0 ? list.reverse() : list;
}

// A dragged or drawn corner (design §7.5): whole cm; when the direction from an anchor (the neighbouring corners)
// is within 5° of a multiple of 45°, onto that line; onto two lines at their crossing when that is within 10 cm.
export function snapCorner(p, anchors) {
  const q = { x: roundCm(p.x), z: roundCm(p.z) };
  const lines = [];
  for (const a of anchors || []) {
    if (!a || (q.x === a.x && q.z === a.z)) continue;
    const deg = (Math.atan2(q.z - a.z, q.x - a.x) * 180) / Math.PI;
    const m = Math.round(deg / 45) * 45;
    if (Math.abs(deg - m) > 5) continue;
    const dir = ((m % 180) + 180) % 180;
    const dx = dir === 90 ? 0 : 1, dz = dir === 0 ? 0 : dir === 90 ? 1 : dir === 45 ? 1 : -1;
    let at;
    if (dir === 0) at = { x: q.x, z: a.z };
    else if (dir === 90) at = { x: a.x, z: q.z };
    else {
      const k = Math.round(((q.x - a.x) * dx + (q.z - a.z) * dz) / 2);
      at = { x: a.x + k * dx, z: a.z + k * dz };
    }
    lines.push({ a, dx, dz, at });
  }
  if (!lines.length) return q;
  const dist = (r) => Math.hypot(r.x - q.x, r.z - q.z);
  const nearest = () => lines.reduce((best, l) => (dist(l.at) < dist(best.at) ? l : best)).at;
  if (lines.length === 1) return { ...lines[0].at };
  if (lines.length > 2) return { ...nearest() };
  const [l1, l2] = lines;
  const den = l1.dx * l2.dz - l1.dz * l2.dx;
  if (den) {
    const t = ((l2.a.x - l1.a.x) * l2.dz - (l2.a.z - l1.a.z) * l2.dx) / den;
    const cross = { x: roundCm(l1.a.x + t * l1.dx), z: roundCm(l1.a.z + t * l1.dz) };
    if (dist(cross) <= 10) return cross;
  }
  return { ...nearest() };
}

// ------------------------------------------------------------------------------------------- containment

// Even–odd test and not on a wall (1e-9).
function inside(outline, walls, x, z) {
  return evenOdd(outline, x, z) && walls.every((w) => wallDistance(w, x, z) > 1e-9);
}

function evenOdd(outline, x, z) {
  let odd = false;
  for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) {
    const a = outline[i], b = outline[j];
    if ((a.z > z) !== (b.z > z) && x < ((b.x - a.x) * (z - a.z)) / (b.z - a.z) + a.x) odd = !odd;
  }
  return odd;
}

// Not within 1e-9 of a wall, as wallDistance measures it (without building the walls).
function offWalls(outline, x, z) {
  for (let i = 0, n = outline.length; i < n; i++) {
    const a = outline[i], b = outline[(i + 1) % n];
    const length = Math.hypot(b.x - a.x, b.z - a.z);
    const ux = (b.x - a.x) / length, uz = (b.z - a.z) / length;
    const t = Math.max(0, Math.min(length, (x - a.x) * ux + (z - a.z) * uz));
    if (!(Math.hypot(x - a.x - t * ux, z - a.z - t * uz) > 1e-9)) return false;
  }
  return true;
}

export function pointInOutline(outline, x, z) {
  return inside(outline, wallsOf(outline), x, z);
}

// cos and sin of a turn in degrees, as model.js rotCS: the turn to 1e-6 (normalizeDeg), exact at the right angles.
function cosSin(deg) {
  const v = Number.isFinite(+deg) ? +deg : 0;
  const d = (Math.round((((v % 360) + 360) % 360) * 1e6) / 1e6) % 360;
  if (d === 0) return { c: 1, s: 0 };
  if (d === 90) return { c: 0, s: 1 };
  if (d === 180) return { c: -1, s: 0 };
  if (d === 270) return { c: 0, s: -1 };
  const r = (d * Math.PI) / 180;
  return { c: Math.cos(r), s: Math.sin(r) };
}

// The rectangle ±halfW, ±halfD of a piece at (x, z) turned `deg` (local +z → (sin, cos), as model.js) lies inside the
// outline, touching a wall allowed (1e-6): its centre is inside and no wall reaches into it shrunk by 1e-6
// (Liang–Barsky in the rectangle's frame). A rectangle whose corners are all inside can still cross a notch corner.
// The placement helpers ask this of thousands of spots, so it builds nothing and the cheap tests go first: a
// rectangle (each half more than 1e-3) reaching past the outline's bounds by more than BOUNDS_SLACK has a wall
// reaching into it.
export function rectInOutline(outline, x, z, halfW, halfD, deg) {
  const n = outline.length;
  const { c, s } = cosSin(deg);
  if (halfW > 1e-3 && halfD > 1e-3) {
    const hx = Math.abs(c) * halfW + Math.abs(s) * halfD, hz = Math.abs(s) * halfW + Math.abs(c) * halfD;
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (let i = 0; i < n; i++) {
      const p = outline[i];
      x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x);
      z0 = Math.min(z0, p.z); z1 = Math.max(z1, p.z);
    }
    if (!(x - hx >= x0 - BOUNDS_SLACK && x + hx <= x1 + BOUNDS_SLACK && z - hz >= z0 - BOUNDS_SLACK && z + hz <= z1 + BOUNDS_SLACK)) {
      return false;
    }
  }
  if (!evenOdd(outline, x, z)) return false;
  const hw = halfW - EPS, hd = halfD - EPS;
  for (let i = 0; i < n; i++) {
    const a = outline[i], b = outline[(i + 1) % n];
    const ax = (a.x - x) * c - (a.z - z) * s, az = (a.x - x) * s + (a.z - z) * c;
    const bx = (b.x - x) * c - (b.z - z) * s, bz = (b.x - x) * s + (b.z - z) * c;
    if (reachesIn(ax, az, bx, bz, hw, hd)) return false;
  }
  return offWalls(outline, x, z);
}

// Liang–Barsky: some stretch of the segment (ax, az)–(bx, bz) longer than a point lies in the box ±hw, ±hd.
function reachesIn(ax, az, bx, bz, hw, hd) {
  const dx = bx - ax, dz = bz - az;
  let t0 = 0, t1 = 1;
  for (let side = 0; side < 4; side++) {         // p · t ≤ q for the sides -x, +x, -z, +z
    const p = side === 0 ? -dx : side === 1 ? dx : side === 2 ? -dz : dz;
    const q = side === 0 ? ax + hw : side === 1 ? hw - ax : side === 2 ? az + hd : hd - az;
    if (p === 0) {
      if (q <= 0) return false;                  // along this side, on it or outside
      continue;
    }
    const t = q / p;
    if (p < 0) {
      if (t > t1) return false;
      if (t > t0) t0 = t;
    } else {
      if (t < t0) return false;
      if (t < t1) t1 = t;
    }
  }
  return t1 - t0 > 1e-12;
}

// The parts of the segment (x0, z0)–(x1, z1) inside the outline, as [ax, az, bx, bz] in order along it.
export function clipToOutline(outline, x0, z0, x1, z1) {
  const dx = x1 - x0, dz = z1 - z0;
  if (!dx && !dz) return [];
  const walls = wallsOf(outline);
  const ts = [0, 1];
  for (const w of walls) {
    const ex = w.b.x - w.a.x, ez = w.b.z - w.a.z;
    const den = dx * ez - dz * ex;
    if (!den) continue;                          // along the segment: its ends come from the walls next to it
    const fx = w.a.x - x0, fz = w.a.z - z0;
    const t = (fx * ez - fz * ex) / den, u = (fx * dz - fz * dx) / den;
    if (t > 0 && t < 1 && u >= -1e-9 && u <= 1 + 1e-9) ts.push(t);
  }
  ts.sort((a, b) => a - b);
  const parts = [];
  for (let i = 0; i + 1 < ts.length; i++) {
    const ta = ts[i], tb = ts[i + 1];
    if (tb - ta < 1e-12) continue;
    const tm = (ta + tb) / 2;
    if (!inside(outline, walls, x0 + tm * dx, z0 + tm * dz)) continue;
    const last = parts[parts.length - 1];
    if (last && ta - last[1] < 1e-12) last[1] = tb;
    else parts.push([ta, tb]);
  }
  return parts.map(([ta, tb]) => [x0 + ta * dx, z0 + ta * dz, x0 + tb * dx, z0 + tb * dz]);
}
