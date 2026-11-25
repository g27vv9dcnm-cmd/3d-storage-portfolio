// Doors and windows for しまいどころ (design 2026-11-12). A room's optional `openings` lists them:
// { id, kind, wall, offset, width, height, sill, swing?, hinge?, open? } — `wall` is the id of the wall (of the corner
// the wall starts at; back, right, front, left in a room without an outline), `offset` the cm from that corner (the
// left end of the wall seen from inside the room) to the near edge, `sill` the cm from the floor to the bottom (0 for a
// door). The kinds that have them keep `swing` ('in' | 'out') and `hinge` ('left' | 'right', seen from inside)
// (design 2026-11-15 §2: SWING_KINDS, SIDE_KINDS); a window may keep `open` ('slide' | 'casement' | 'fixed', §3).
// Pure data helpers: no DOM, no THREE (js/model.js re-exports all of it). No function changes what it is given.
import { roomOutline, wallsOf, SHAPE_LIMITS } from './roomshape.js';
// (model.js passes this module on; the two only call each other's functions, never at load)
import { ceilingAt, shapedCeiling, roomDrops, polyMeetsBox, slopesAfterReshape, dropsAfterReshape } from './model.js';

const freeze = (o) => Object.freeze(o);
const has = (obj, key) => obj != null && Object.prototype.hasOwnProperty.call(obj, key);
const finite = (v) => typeof v === 'number' && Number.isFinite(v);
const round6 = (v) => Math.round(v * 1e6) / 1e6 + 0;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const EPS = 1e-6;

// The kinds in the order the editor offers them, with the size a new one starts at (cm).
// (design 2026-11-15 §2: `door` is the 片開き戸 and `slide` the 引き違い戸 they always were; a window's `open` is the
// way it opens when it has none stored.)
export const OPENING_KINDS = freeze({
  door: freeze({ label: '片開き戸', group: 'door', width: 80, height: 200, sill: 0 }),
  doubleDoor: freeze({ label: '両開き戸', group: 'door', width: 160, height: 200, sill: 0 }),
  pairDoor: freeze({ label: '親子ドア', group: 'door', width: 120, height: 200, sill: 0 }),
  foldDoor: freeze({ label: '折れ戸', group: 'door', width: 80, height: 200, sill: 0 }),
  singleSlide: freeze({ label: '片引き戸', group: 'door', width: 90, height: 200, sill: 0 }),
  slide: freeze({ label: '引き違い戸', group: 'door', width: 90, height: 200, sill: 0 }),
  pocketSlide: freeze({ label: '引き込み戸', group: 'door', width: 90, height: 200, sill: 0 }),
  window: freeze({ label: '腰窓', group: 'window', width: 165, height: 110, sill: 90, open: 'slide' }),
  tallWindow: freeze({ label: '掃き出し窓', group: 'window', width: 165, height: 180, sill: 0, open: 'slide' }),
  smallWindow: freeze({ label: '小窓', group: 'window', width: 60, height: 60, sill: 150, open: 'fixed' }),
});

// The kinds with a `swing` (which side of the wall: a leaf that opens into the room or out of it, a 片引き戸's leaf on
// the room's side or the other) and with a `hinge` (the side: 吊元, 親子ドア's big leaf, where a 片引き戸 goes, where an
// 引き込み戸 goes into the wall).
export const SWING_KINDS = freeze(['door', 'doubleDoor', 'pairDoor', 'foldDoor', 'singleSlide']);
export const SIDE_KINDS = freeze(['door', 'pairDoor', 'foldDoor', 'singleSlide', 'pocketSlide']);

// How a window opens (design 2026-11-15 §3), in the order the editor offers them.
export const WINDOW_OPENS = freeze({ slide: '引き違い', casement: 'すべり出し', fixed: 'FIX' });

// The share of a 親子ドア's width its big leaf takes.
export const PAIR_SHARE = 2 / 3;

// widths and heights (cm); `edge`: kept free at each end of the wall; `gap`: between two on one wall; `max`: per room.
export const OPENING_LIMITS = freeze({ widthMin: 30, widthMax: 400, heightMin: 30, heightMax: 300, edge: 5, gap: 5, max: 20 });

export const OPENING_MSG = freeze({
  data: 'ドア・窓のデータが正しくありません',
  width: `幅は${OPENING_LIMITS.widthMin}〜${OPENING_LIMITS.widthMax}cmの範囲で入力してください`,
  height: `高さは${OPENING_LIMITS.heightMin}〜${OPENING_LIMITS.heightMax}cmの範囲で入力してください`,
  sill: '床からの高さは0cm以上で入力してください',
  ceiling: '天井より高くなります。高さか床からの高さを小さくしてください',
  ceilingDoor: '天井より高くなります。高さを小さくしてください',
  outside: `壁からはみ出します。壁の端から${OPENING_LIMITS.edge}cm以上あけてください`,
  overlap: 'ほかのドア・窓と重なります',
  noSpace: 'この壁には、もう入る場所がありません',
  max: `ドア・窓は1つの部屋に${OPENING_LIMITS.max}個までです`,
});

const isDoor = (kind) => has(OPENING_KINDS, kind) && OPENING_KINDS[kind].group === 'door';
const swings = (kind) => SWING_KINDS.includes(kind);
const sided = (kind) => SIDE_KINDS.includes(kind);
const isWindow = (kind) => has(OPENING_KINDS, kind) && OPENING_KINDS[kind].group === 'window';

// How window o opens: its own `open`, else its kind's (null for a door).
export function windowOpen(o) {
  if (!isWindow(o?.kind)) return null;
  return has(WINDOW_OPENS, o.open) ? o.open : OPENING_KINDS[o.kind].open;
}

// One entry in its stored form, or null when it has none: an id, a kind, a wall and numbers. Sizes are brought into
// the limits; a door stands on the floor; the kinds that have them keep a swing and a hinge (in, left unless it says
// so); a window keeps an `open` it has that is one of WINDOW_OPENS (none: its kind's).
function tidy(o) {
  if (!o || typeof o !== 'object') return null;
  const { id, kind, wall } = o;
  if (typeof id !== 'string' || !id || !has(OPENING_KINDS, kind) || typeof wall !== 'string' || !wall) return null;
  if (![o.offset, o.width, o.height].every(finite)) return null;
  const L = OPENING_LIMITS;
  const out = {
    id, kind, wall,
    offset: round6(Math.max(0, o.offset)),
    width: round6(clamp(o.width, L.widthMin, L.widthMax)),
    height: round6(clamp(o.height, L.heightMin, L.heightMax)),
    sill: isDoor(kind) || !finite(o.sill) ? (isDoor(kind) ? 0 : OPENING_KINDS[kind].sill) : round6(Math.max(0, o.sill)),
  };
  if (swings(kind)) out.swing = o.swing === 'out' ? 'out' : 'in';
  if (sided(kind)) out.hinge = o.hinge === 'right' ? 'right' : 'left';
  if (isWindow(kind) && has(WINDOW_OPENS, o.open)) out.open = o.open;
  return out;
}

// A room's list as read: the entries that have the form (tidy), the first of each id. (How many of them a room
// shows and keeps is OPENING_LIMITS.max: placedOpenings, storedOpenings.)
export function normalizeOpenings(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  const seen = new Set();
  for (const o of raw) {
    const t = tidy(o);
    if (!t || seen.has(t.id)) continue;
    seen.add(t.id);
    out.push(t);
  }
  return out;
}

const heightOf = (room) => (finite(room?.height) ? room.height : 240);

// The ceiling over the openings of a room: its height, or under sloped ceilings (design 2026-11-11, joined
// 2026-11-18) the least height over a stretch s0…s1 of wall w's line (the ceiling there is the least of planes that
// rise into the room, so along a straight stretch it is lowest at one of its ends).
// A 下がり天井 box (design 2026-11-18) that reaches the wall over the stretch lowers it to the box's underside.
function ceilOf(room) {
  const H = heightOf(room);
  if (!shapedCeiling(room)) return H;
  const drops = roomDrops(room);
  return (w, s0, s1) => {
    let c = Math.min(H, ceilingAt(room, w.a.x + s0 * w.ux, w.a.z + s0 * w.uz), ceilingAt(room, w.a.x + s1 * w.ux, w.a.z + s1 * w.uz));
    if (drops.length) {
      const at = (s, d) => ({ x: w.a.x + s * w.ux + d * w.nx, z: w.a.z + s * w.uz + d * w.nz });
      const strip = [at(s0, -1), at(s1, -1), at(s1, 1), at(s0, 1)];
      for (const d of drops) if (polyMeetsBox(strip, d, 0)) c = Math.min(c, d.low);
    }
    return c;
  };
}

// Where opening o (tidied) stands on wall w of a room H high among the ones placed before it, or null when it cannot:
// slid along the wall to where it fits (edge), cut by the ceiling (clipped; less than heightMin left: none), and clear
// of the earlier ones (gap).
function place(o, w, H, before) {
  const L = OPENING_LIMITS;
  if (w.length + EPS < o.width + 2 * L.edge) return null;
  const s0 = clamp(o.offset, L.edge, Math.max(L.edge, w.length - L.edge - o.width));
  const s1 = s0 + o.width;
  const y0 = o.sill;
  const y1 = Math.min(o.sill + o.height, typeof H === 'function' ? H(w, s0, s1) : H);
  if (y1 - y0 + EPS < L.heightMin) return null;
  if (before.some((p) => p.index === w.index && s0 < p.s1 + L.gap - EPS && p.s0 < s1 + L.gap - EPS)) return null;
  const at = (s) => ({ x: round6(w.a.x + s * w.ux), z: round6(w.a.z + s * w.uz) });
  return { ...o, index: w.index, line: w, s0: round6(s0), s1: round6(s1), y0, y1, a: at(s0), b: at(s1), clipped: y1 < o.sill + o.height - EPS };
}

// The ones of `list` (tidied entries) that stand on `walls` in a room H high, as placed, in list order: the first
// OPENING_LIMITS.max of them.
function standing(list, walls, H) {
  const out = [];
  for (const o of list) {
    if (out.length >= OPENING_LIMITS.max) break;
    const w = walls.find((x) => x.id === o.wall);
    const p = w ? place(o, w, H, out) : null;
    if (p) out.push(p);
  }
  return out;
}

// What the data keeps of `list`: the ones that stand and, where those leave them room, the ones only the ceiling
// hides (less than heightMin of them is under it: they show again under a higher ceiling), as placed, in list order.
function kept(list, walls, H) {
  const shown = standing(list, walls, H);
  const at = new Map(shown.map((p) => [p.id, p]));
  const all = [...shown];
  for (const o of list) {
    if (at.size >= OPENING_LIMITS.max) break;
    if (at.has(o.id)) continue;
    const w = walls.find((x) => x.id === o.wall);
    const p = w ? place(o, w, Infinity, all) : null;
    if (!p) continue;
    all.push(p);
    at.set(o.id, p);
  }
  return list.filter((o) => at.has(o.id)).map((o) => at.get(o.id));
}

// The doors and windows of a room that can stand, in list order: each entry of normalizeOpenings with its wall's
// index and line, s0…s1 along the wall from its start, y0…y1 above the floor, its ends a and b on the wall's line and
// whether the ceiling cuts it (clipped). One whose wall is gone, that fits nowhere on its wall, that an earlier one
// is in the way of or that the ceiling leaves less than heightMin of is left out; so is what comes after the first
// OPENING_LIMITS.max.
export function placedOpenings(room, outline = roomOutline(room)) {
  const list = normalizeOpenings(room?.openings);
  if (!list.length) return [];
  return standing(list, wallsOf(outline), ceilOf(room));
}

const dataOf = (p) => {
  const o = { id: p.id, kind: p.kind, wall: p.wall, offset: p.s0, width: p.width, height: p.height, sill: p.sill };
  if (swings(p.kind)) o.swing = p.swing;
  if (sided(p.kind)) o.hinge = p.hinge;
  if (p.open) o.open = p.open;
  return o;
};

// What an edit writes: the placed ones as data, each at the offset it stands at (heights as stored), and with them
// the ones only the ceiling hides while no placed one takes their place. The rest of the list is dropped.
export function storedOpenings(room) {
  const list = normalizeOpenings(room?.openings);
  if (!list.length) return [];
  return kept(list, wallsOf(roomOutline(room)), ceilOf(room)).map(dataOf);
}

// What a ceiling `height` cm high does to the room's doors and windows: how many it cuts (shown up to it) and how
// many it hides (less than heightMin of them would be under it).
export function openingsUnder(room, height) {
  const r = { ...room, height };
  const shown = placedOpenings(r);
  return { cut: shown.filter((p) => p.clipped).length, hidden: storedOpenings(r).length - shown.length };
}

// A new id: `o` and five of [a-z0-9], one the list does not use.
export function newOpeningId(list, rand = Math.random) {
  const taken = new Set((Array.isArray(list) ? list : []).map((o) => o?.id));
  const abc = 'abcdefghijklmnopqrstuvwxyz0123456789';
  for (let n = 0; n < 1000; n++) {
    let id = 'o';
    for (let i = 0; i < 5; i++) id += abc[Math.min(abc.length - 1, Math.floor(rand() * abc.length))];
    if (!taken.has(id)) return id;
  }
  let k = taken.size;
  while (taken.has(`o${k}`)) k += 1;
  return `o${k}`;
}

// The free stretches [from, to] of wall index among the placed openings (edge kept at the wall's ends, gap beside each).
function freeStretches(placed, w) {
  const L = OPENING_LIMITS;
  const on = placed.filter((p) => p.index === w.index).sort((p, q) => p.s0 - q.s0);
  const out = [];
  let from = L.edge;
  for (const p of on) {
    out.push([from, p.s0 - L.gap]);
    from = p.s1 + L.gap;
  }
  out.push([from, w.length - L.edge]);
  return out.filter(([a, b]) => b - a > EPS);
}

// A new opening of that kind for the wall: { opening } at its first size in the middle of the wall when that is free,
// else in the first free stretch from the left that takes it, else narrower in the widest stretch; lower, then
// shorter, under a low ceiling. { error } when the wall has no room for one or the room has OPENING_LIMITS.max.
export function fitOpening(room, wallId, kind, { rand } = {}) {
  const M = OPENING_MSG, L = OPENING_LIMITS;
  const w = wallsOf(roomOutline(room)).find((x) => x.id === wallId);
  if (!w || !has(OPENING_KINDS, kind)) return { error: M.data };
  const placed = placedOpenings(room);
  if (storedOpenings(room).length >= L.max) return { error: M.max };
  const def = OPENING_KINDS[kind];
  const H = heightOf(room);
  const height = Math.min(def.height, H);
  const sill = isDoor(kind) ? 0 : Math.max(0, Math.min(def.sill, H - height));
  if (height + EPS < L.heightMin) return { error: M.ceiling };
  const free = freeStretches(placed, w);
  const mid = (w.length - def.width) / 2;
  let spot = null;
  if (free.some(([a, b]) => mid >= a - EPS && mid + def.width <= b + EPS)) spot = { offset: mid, width: def.width };
  if (!spot) {
    const first = free.find(([a, b]) => b - a + EPS >= def.width);
    if (first) spot = { offset: first[0], width: def.width };
  }
  if (!spot) {
    const widest = free.reduce((best, s) => (!best || s[1] - s[0] > best[1] - best[0] + EPS ? s : best), null);
    if (widest && widest[1] - widest[0] + EPS >= L.widthMin) spot = { offset: widest[0], width: widest[1] - widest[0] };
  }
  if (!spot) return { error: M.noSpace };
  // under a sloped ceiling: lower, then shorter, to stay under the ceiling over its spot
  const ceil = ceilOf(room);
  const over = typeof ceil === 'function' ? ceil(w, spot.offset, spot.offset + spot.width) : H;
  const h2 = Math.min(height, over), s2 = isDoor(kind) ? 0 : Math.max(0, Math.min(sill, over - h2));
  if (h2 + EPS < L.heightMin) return { error: M.ceiling };
  const opening = tidy({ id: newOpeningId(normalizeOpenings(room?.openings), rand), kind, wall: wallId,
    offset: spot.offset, width: spot.width, height: h2, sill: s2, swing: 'in', hinge: 'left' });
  return { opening };
}

// The first problem of opening o as an edit of the room would leave it (its id names the one it replaces), or null.
// One the ceiling cuts already (the room was made lower) may stay as high as it is: only a higher top is refused.
// It is checked against the ones the room shows; one it does not show (storedOpenings) is no obstacle.
export function openingProblem(room, o) {
  const M = OPENING_MSG, L = OPENING_LIMITS;
  if (!o || typeof o !== 'object' || !has(OPENING_KINDS, o.kind) || typeof o.id !== 'string' || !o.id) return M.data;
  const w = wallsOf(roomOutline(room)).find((x) => x.id === o.wall);
  if (!w) return M.data;
  if (swings(o.kind) && !['in', 'out'].includes(o.swing)) return M.data;
  if (sided(o.kind) && !['left', 'right'].includes(o.hinge)) return M.data;
  if (o.open != null && !(isWindow(o.kind) && has(WINDOW_OPENS, o.open))) return M.data;
  if (!finite(o.width) || o.width < L.widthMin || o.width > L.widthMax) return M.width;
  if (!finite(o.height) || o.height < L.heightMin || o.height > L.heightMax) return M.height;
  const sill = isDoor(o.kind) ? 0 : o.sill;
  if (!finite(sill) || sill < 0) return M.sill;
  const prev = normalizeOpenings(room?.openings).find((x) => x.id === o.id);
  const top = sill + o.height;
  const ceil = ceilOf(room);
  const over = typeof ceil === 'function' && finite(o.offset) ? ceil(w, o.offset, o.offset + o.width) : heightOf(room);
  if (top > over + EPS && !(prev && top <= prev.sill + prev.height + EPS)) return isDoor(o.kind) ? M.ceilingDoor : M.ceiling;
  if (!finite(o.offset) || o.offset < L.edge - EPS || o.offset + o.width > w.length - L.edge + EPS) return M.outside;
  const others = placedOpenings(room).filter((p) => p.id !== o.id);
  if (others.some((p) => p.index === w.index && o.offset < p.s1 + L.gap - EPS && p.s0 < o.offset + o.width + L.gap - EPS)) return M.overlap;
  return null;
}

// The room's openings under a new outline (design §3): one whose middle lies on a wall of the new outline that runs
// along its old wall's line, the same way, goes to that wall where it was in the room; else one whose wall id is still
// there keeps its distance on it; each is slid in where its wall got shorter. It carries what the data keeps
// (storedOpenings). { openings } to store, { removed } the ones the room shows now that nothing could keep (as
// stored), { changed } whether `openings` differs from what the room has.
export function reshapeOpenings(room, outline) {
  const raw = normalizeOpenings(room?.openings);
  if (!raw.length) return { openings: [], removed: [], changed: false };
  const before = wallsOf(roomOutline(room));
  const after = wallsOf(outline);
  const H = heightOf(room);
  const C = ceilOf(room);
  const now = kept(raw, before, C);
  const shownNow = new Set(standing(raw, before, C).map((p) => p.id));
  const stored = now.map(dataOf);
  const moved = stored.map((o) => {
    const old = before.find((w) => w.id === o.wall);
    if (old) {
      const s0 = o.offset;
      const mid = { x: old.a.x + (s0 + o.width / 2) * old.ux, z: old.a.z + (s0 + o.width / 2) * old.uz };
      const on = after.find((w) => {
        if (w.ux * old.ux + w.uz * old.uz < 1 - 1e-6) return false;
        const off = (mid.x - w.a.x) * w.nx + (mid.z - w.a.z) * w.nz;
        const along = (mid.x - w.a.x) * w.ux + (mid.z - w.a.z) * w.uz;
        return Math.abs(off) <= 1e-3 && along >= -1e-3 && along <= w.length + 1e-3;
      });
      if (on) {
        const start = { x: old.a.x + s0 * old.ux, z: old.a.z + s0 * old.uz };
        return { ...o, wall: on.id, offset: round6(Math.max(0, (start.x - on.a.x) * on.ux + (start.z - on.a.z) * on.uz)) };
      }
    }
    return o;
  });
  // checked under the ceiling the new shape will have (its slopes and boxes as they follow the shape)
  const ceilAfter = ceilOf({ ...room, outline, slopes: slopesAfterReshape(room, outline), drops: dropsAfterReshape(room, outline) });
  const out = kept(moved, after, ceilAfter).map(dataOf);
  const there = new Set(out.map((o) => o.id));
  const removed = stored.filter((o) => shownNow.has(o.id) && !there.has(o.id));
  return { openings: out, removed, changed: JSON.stringify(out) !== JSON.stringify(raw) };
}

// Where on wall w a new corner goes, cm from the wall's start: its middle while no door or window stands there
// (`placed`: the room's placed ones), else the middle of the widest stretch clear of them (edge kept beside each,
// the one nearer the wall's middle of two as wide) that leaves both new walls SHAPE_LIMITS.wallMin long; null when
// there is no such stretch (the middle it is then, and what stands there moves).
export function cornerSpot(placed, w) {
  const L = OPENING_LIMITS;
  const mid = w.length / 2;
  const on = (Array.isArray(placed) ? placed : []).filter((p) => p.index === w.index).sort((p, q) => p.s0 - q.s0);
  if (on.every((p) => mid <= p.s0 - L.edge + EPS || mid >= p.s1 + L.edge - EPS)) return round6(mid);
  const lo = SHAPE_LIMITS.wallMin, hi = w.length - SHAPE_LIMITS.wallMin;
  const free = [];
  let from = lo;
  for (const p of on) {
    free.push([from, Math.min(hi, p.s0 - L.edge)]);
    from = Math.max(from, p.s1 + L.edge);
  }
  free.push([from, hi]);
  let best = null;
  for (const [a, b] of free) {
    if (b < a - EPS) continue;
    const c = (a + b) / 2;
    const wider = !best || b - a > best.b - best.a + EPS;
    const nearer = best && Math.abs(b - a - (best.b - best.a)) <= EPS && Math.abs(c - mid) < Math.abs(best.c - mid) - EPS;
    if (wider || nearer) best = { a, b, c };
  }
  return best ? round6(best.c) : null;
}

const ARC_STEPS = 8;

// How deep (cm) the strip is that a 片引き戸's leaf runs along in front of the wall.
export const SLIDE_STRIP = 5;

// The quarter circle of radius r from point h on wall w, from the wall's line (toward `dir` along it: 1 its run, −1
// back) round into the room, as a convex polygon: h, then the arc in ARC_STEPS chords.
function quarter(w, h, r, dir) {
  const out = [{ x: h.x, z: h.z }];
  for (let i = 0; i <= ARC_STEPS; i++) {
    const t = (i / ARC_STEPS) * (Math.PI / 2);
    const c = Math.cos(t) * r * dir, s = Math.sin(t) * r;
    out.push({ x: round6(h.x + c * w.ux + s * w.nx), z: round6(h.z + c * w.uz + s * w.nz) });
  }
  return out;
}

// The floor of the room that placed opening p takes when it is used (design 2026-11-15 §2), as convex polygons:
// [{ poly, kind }] with kind 'swing' (a leaf that opens into the room) or 'slide' (a 片引き戸's leaf running along the
// wall on the room's side). [] for one that takes none (a window, an 引き違い戸 or 引き込み戸, anything opening out).
export function openingAreas(p) {
  if (!p || !p.line || !p.a || !p.b || p.swing !== 'in' || !swings(p.kind)) return [];
  const w = p.line;
  const width = p.s1 - p.s0;
  const left = p.hinge !== 'right';
  const at = (s) => ({ x: round6(w.a.x + s * w.ux), z: round6(w.a.z + s * w.uz) });
  switch (p.kind) {
    case 'door':
      return [{ poly: quarter(w, left ? p.a : p.b, width, left ? 1 : -1), kind: 'swing' }];
    case 'doubleDoor':
      return [{ poly: quarter(w, p.a, width / 2, 1), kind: 'swing' }, { poly: quarter(w, p.b, width / 2, -1), kind: 'swing' }];
    case 'pairDoor': {
      const big = width * PAIR_SHARE;
      return [
        { poly: quarter(w, left ? p.a : p.b, big, left ? 1 : -1), kind: 'swing' },
        { poly: quarter(w, left ? p.b : p.a, width - big, left ? -1 : 1), kind: 'swing' },
      ];
    }
    case 'foldDoor': {
      // the hull of the panels' quarter circle (half the width, at the hinge) and the far jamb: the hinge, the far
      // jamb, then the arc from where the line from the far jamb touches it (60°) round to the wall's normal
      const h = left ? p.a : p.b, far = left ? p.b : p.a, dir = left ? 1 : -1, r = width / 2;
      const out = [{ x: h.x, z: h.z }, { x: far.x, z: far.z }];
      for (let i = 0; i <= ARC_STEPS; i++) {
        const t = Math.PI / 3 + (i / ARC_STEPS) * (Math.PI / 6);
        const c = Math.cos(t) * r * dir, s = Math.sin(t) * r;
        out.push({ x: round6(h.x + c * w.ux + s * w.nx), z: round6(h.z + c * w.uz + s * w.nz) });
      }
      return [{ poly: out, kind: 'swing' }];
    }
    case 'singleSlide': {
      // the opening and as far again on the side it opens to, cut at the wall's ends, SLIDE_STRIP deep
      const s0 = Math.max(0, left ? p.s0 - width : p.s0);
      const s1 = Math.min(w.length, left ? p.s1 : p.s1 + width);
      const a = at(s0), b = at(s1), d = SLIDE_STRIP;
      return [{ poly: [a, b, { x: round6(b.x + d * w.nx), z: round6(b.z + d * w.nz) }, { x: round6(a.x + d * w.nx), z: round6(a.z + d * w.nz) }], kind: 'slide' }];
    }
    default:
      return [];
  }
}

// The floor a 片開き戸 opening inward sweeps (placed opening p): the hinge, then the leaf's tip from the closed door
// round into the room, as a convex polygon (the arc in ARC_STEPS chords). null for anything else.
export function swingArea(p) {
  if (!p || p.kind !== 'door') return null;
  return openingAreas(p)[0]?.poly ?? null;
}

// Whether two convex polygons (lists of { x, z }) overlap by more than `tol` cm (touching is not overlapping).
export function convexOverlap(P, Q, tol = 0.05) {
  for (const poly of [P, Q]) {
    const n = poly.length;
    for (let i = 0; i < n; i++) {
      const a = poly[i], b = poly[(i + 1) % n];
      const ex = b.x - a.x, ez = b.z - a.z;
      const len = Math.hypot(ex, ez);
      if (len < 1e-9) continue;
      const nx = -ez / len, nz = ex / len;
      let p0 = Infinity, p1 = -Infinity, q0 = Infinity, q1 = -Infinity;
      for (const v of P) { const d = v.x * nx + v.z * nz; p0 = Math.min(p0, d); p1 = Math.max(p1, d); }
      for (const v of Q) { const d = v.x * nx + v.z * nz; q0 = Math.min(q0, d); q1 = Math.max(q1, d); }
      if (p1 - q0 <= tol || q1 - p0 <= tol) return false;
    }
  }
  return true;
}

// The first door of the room whose area (openingAreas) the footprint `corners` (convex, { x, z }) from y0 to y1 above
// the floor is in the way of: { opening (placed), kind: 'swing' | 'slide' }, or null.
export function openingHit(room, corners, y0, y1) {
  for (const p of placedOpenings(room)) {
    if (y0 >= p.y1 - EPS || y1 <= p.y0 + EPS) continue;
    const hit = openingAreas(p).find((a) => convexOverlap(a.poly, corners));
    if (hit) return { opening: p, kind: hit.kind };
  }
  return null;
}

// The door of openingHit (the placed opening), or null.
export function swingHit(room, corners, y0, y1) {
  return openingHit(room, corners, y0, y1)?.opening ?? null;
}

// 片開き戸（内開き・左吊元）, 腰窓（引き違い）: an opening in words.
export function openingWords(o) {
  const k = has(OPENING_KINDS, o?.kind) ? OPENING_KINDS[o.kind] : null;
  if (!k) return '';
  if (isWindow(o.kind)) return `${k.label}（${WINDOW_OPENS[windowOpen(o)]}）`;
  const out = o.swing === 'out', side = o.hinge === 'right' ? '右' : '左';
  const bits = {
    door: [out ? '外開き' : '内開き', `${side}吊元`],
    doubleDoor: [out ? '外開き' : '内開き'],
    pairDoor: [out ? '外開き' : '内開き', `${side}が大きい扉`],
    foldDoor: [out ? '外開き' : '内開き', `${side}吊元`],
    singleSlide: [out ? '部屋の外側' : '部屋の内側', `${side}へ開く`],
    pocketSlide: [`${side}へ引き込む`],
  }[o.kind];
  return bits ? `${k.label}（${bits.join('・')}）` : k.label;
}

// What changing opening o to `kind` (of the same group) writes over it: the kind, and the swing and hinge the new
// kind has (o's own, else in and left); null when that kind is not one o can become.
export function retypedOpening(o, kind) {
  if (!o || !has(OPENING_KINDS, kind) || !has(OPENING_KINDS, o.kind)) return null;
  if (OPENING_KINDS[kind].group !== OPENING_KINDS[o.kind].group) return null;
  const { swing, hinge, open, ...rest } = o;
  const next = { ...rest, kind };
  if (swings(kind)) next.swing = swing === 'out' ? 'out' : 'in';
  if (sided(kind)) next.hinge = hinge === 'right' ? 'right' : 'left';
  if (isWindow(kind) && has(WINDOW_OPENS, open)) next.open = open;
  return next;
}

// ドア1・窓2: how many of each the room shows ('' for none).
export function openingSummary(room) {
  const placed = placedOpenings(room);
  const doors = placed.filter((p) => isDoor(p.kind)).length;
  const windows = placed.length - doors;
  return [doors ? `ドア${doors}` : '', windows ? `窓${windows}` : ''].filter(Boolean).join('・');
}

// Opening `id` of the room moved toward `to` ({ offset?, sill? }, cm; a door keeps its sill): along the wall first,
// then up or down, each as far as it goes without a problem (openingProblem), 1 cm at a time from where it stands
// (design 2026-11-18 §2: it stops at the wall's end, the next door or window, the floor and the ceiling). → the
// opening as data (as stored, at the new place) and whether it stopped short (`stopped`), or null when it is not
// there.
export function slidOpening(room, id, to = {}) {
  const cur = normalizeOpenings(room?.openings).find((o) => o.id === id);
  if (!cur) return null;
  const at = storedOpenings(room).find((o) => o.id === id) ?? cur;
  let o = { ...at };
  let stopped = false;
  const go = (key, target) => {
    if (!finite(target)) return;
    target = Math.round(target);
    if (target === o[key]) return;
    const step = target > o[key] ? 1 : -1;
    // where it stands may be off the whole cm (data from elsewhere): the first step lands on one
    let v = step > 0 ? Math.floor(o[key] + EPS) : Math.ceil(o[key] - EPS);
    for (let n = 0; n < 2000 && v !== target; n++) {
      const next = v + step;
      if (openingProblem(room, { ...o, [key]: next })) {
        stopped = true;
        break;
      }
      v = next;
    }
    if (v !== o[key] && !openingProblem(room, { ...o, [key]: v })) o = { ...o, [key]: v };
  };
  go('offset', to.offset);
  if (!isDoor(o.kind)) go('sill', to.sill);
  return { opening: o, stopped };
}

// Door or window `id` with one edge pulled toward `target` (cm; design 2026-11-19 §3): 'left' (its distance from the
// wall's start; the right edge stays), 'right' (its right edge's distance; the left stays), 'top' (its top's height
// above the floor; the bottom stays), 'bottom' (a window's sill; its top stays). It goes as far as it can without a
// problem (openingProblem), 1 cm at a time from where it stands, so it stops at the smallest and largest size, the
// wall's end, the next door or window, the floor and the ceiling. → { opening (as stored, the new size), stopped }, or
// null when it is not there (or a door's bottom is asked for).
export function resizedOpening(room, id, edge, target) {
  const cur = normalizeOpenings(room?.openings).find((o) => o.id === id);
  if (!cur || (edge === 'bottom' && isDoor(cur.kind))) return null;
  const at = storedOpenings(room).find((o) => o.id === id) ?? cur;
  const right = at.offset + at.width, top = at.sill + at.height;
  const shape = {
    left: [at.offset, (v) => ({ offset: v, width: round6(right - v) })],
    right: [right, (v) => ({ width: round6(v - at.offset) })],
    top: [top, (v) => ({ height: round6(v - at.sill) })],
    bottom: [at.sill, (v) => ({ sill: v, height: round6(top - v) })],
  }[edge];
  if (!shape) return null;
  let o = { ...at };
  let stopped = false;
  if (finite(target)) {
    const [from, make] = shape;
    target = Math.round(target);
    const step = target > from ? 1 : -1;
    let v = step > 0 ? Math.floor(from + EPS) : Math.ceil(from - EPS);
    let best = null;
    for (let n = 0; n < 2000 && v !== target; n++) {
      const next = v + step;
      if (openingProblem(room, { ...at, ...make(next) })) {
        stopped = true;
        break;
      }
      v = next;
      best = v;
    }
    if (best != null && Math.abs(best - from) > EPS) o = { ...at, ...make(best) };
  }
  return { opening: o, stopped };
}
