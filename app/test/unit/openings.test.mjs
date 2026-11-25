// Doors and windows (design 2026-11-12): the kinds, what a room's list is read as, where each one stands on its wall,
// a free place for a new one, the check of an edit, what a new shape does to them and the swing of a door.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as model from '../../js/model.js';

const M = model.OPENING_MSG;
const L = model.OPENING_LIMITS;
const room = (over = {}) => ({ id: 'r1', name: '部屋', width: 360, depth: 270, height: 240, floor: 'oak', wall: '#e6e3dc', ...over });
const door = (over = {}) => ({ id: 'o00001', kind: 'door', wall: 'back', offset: 100, width: 80, height: 200, sill: 0, swing: 'in', hinge: 'left', ...over });
const win = (over = {}) => ({ id: 'o00002', kind: 'window', wall: 'right', offset: 50, width: 165, height: 110, sill: 90, ...over });
const corner = (id, x, z) => ({ id, x, z });
const LSHAPE = [corner('back', -180, -135), corner('right', 180, -135), corner('cl0001', 180, 25), corner('cl0002', 40, 25),
  corner('front', 40, 135), corner('left', -180, 135)];
const seq = (seed = 7) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const near = (a, b, msg) => assert.ok(Math.abs(a - b) <= 1e-6, `${msg ?? ''} ${a} ≉ ${b}`);
const piece = (over = {}) => ({ id: 'f1', roomId: 'r1', type: 'custom', x: 0, y: 0, z: 0, rotation: 0, width: 60, depth: 40, height: 100, ...over });

test('the kinds and their first sizes', () => {
  assert.deepEqual(Object.keys(model.OPENING_KINDS),
    ['door', 'doubleDoor', 'pairDoor', 'foldDoor', 'singleSlide', 'slide', 'pocketSlide', 'window', 'tallWindow', 'smallWindow']);
  const size = (k) => { const { width, height, sill } = model.OPENING_KINDS[k]; return [width, height, sill]; };
  assert.deepEqual(size('door'), [80, 200, 0]);
  assert.deepEqual(size('slide'), [90, 200, 0]);
  assert.deepEqual(size('window'), [165, 110, 90]);
  assert.deepEqual(size('tallWindow'), [165, 180, 0]);
  assert.deepEqual(size('smallWindow'), [60, 60, 150]);
  assert.deepEqual(size('doubleDoor'), [160, 200, 0]);
  assert.deepEqual(size('pairDoor'), [120, 200, 0]);
  assert.deepEqual(Object.values(model.OPENING_KINDS).map((k) => k.label),
    ['片開き戸', '両開き戸', '親子ドア', '折れ戸', '片引き戸', '引き違い戸', '引き込み戸', '腰窓', '掃き出し窓', '小窓']);
  assert.ok(Object.isFrozen(model.OPENING_KINDS) && Object.isFrozen(model.OPENING_KINDS.door));
});

test('normalizeOpenings keeps what has the form and tidies it', () => {
  assert.deepEqual(model.normalizeOpenings(undefined), []);
  assert.deepEqual(model.normalizeOpenings('x'), []);
  const out = model.normalizeOpenings([
    door({ extra: 1 }),
    win(),
    { id: 'o00003', kind: 'gate', wall: 'back', offset: 0, width: 80, height: 200 },   // no such kind
    { id: 'o00001', kind: 'slide', wall: 'left', offset: 10, width: 90, height: 200 }, // an id already taken
    { id: 'o00004', kind: 'slide', wall: 'left', offset: 'a', width: 90, height: 200 }, // no number
    { id: 'o00005', kind: 'slide', wall: 'left', offset: -20, width: 5000, height: 1, sill: 40, swing: 'out', hinge: 'right' },
    null,
  ]);
  assert.deepEqual(out, [
    door(),
    win(),
    { id: 'o00005', kind: 'slide', wall: 'left', offset: 0, width: L.widthMax, height: L.heightMin, sill: 0 },
  ]);
  // a door's swing and hinge fall back to in and left; a window has neither
  assert.deepEqual(model.normalizeOpenings([door({ swing: 'x', hinge: 3 }), win({ swing: 'in', hinge: 'left' })]), [door(), win()]);
  // every entry with the form is read; how many a room shows is counted where they are placed
  const many = Array.from({ length: L.max + 5 }, (_, i) => win({ id: `w${i}` }));
  assert.equal(model.normalizeOpenings(many).length, L.max + 5);
});

test('normalizeRecord keeps a room\'s openings and leaves an empty list out', () => {
  const r = model.normalizeRecord('rooms', room({ openings: [door(), { kind: 'gate' }] }));
  assert.deepEqual(r.openings, [door()]);
  assert.ok(!('openings' in model.normalizeRecord('rooms', room({ openings: [{ kind: 'gate' }] }))));
  assert.ok(!('openings' in model.normalizeRecord('rooms', room())));
});

test('placedOpenings: where each one stands on its wall', () => {
  const [d, w] = model.placedOpenings(room({ openings: [door(), win()] }));
  assert.equal(d.id, 'o00001');
  assert.equal(d.index, 0);
  near(d.s0, 100); near(d.s1, 180); near(d.y0, 0); near(d.y1, 200);
  near(d.a.x, -80); near(d.a.z, -135); near(d.b.x, 0); near(d.b.z, -135);
  // the right wall runs from the back to the front
  assert.equal(w.index, 1);
  near(w.a.x, 180); near(w.a.z, -85); near(w.b.z, 80); near(w.y0, 90); near(w.y1, 200);
  assert.equal(d.clipped, false);
});

test('placedOpenings draws only what can stand', () => {
  const ids = (openings, over = {}) => model.placedOpenings(room({ openings, ...over })).map((p) => p.id);
  // no such wall
  assert.deepEqual(ids([door({ wall: 'c12345' })]), []);
  // slid to where it fits, 5 cm from the wall's ends
  near(model.placedOpenings(room({ openings: [door({ offset: 0 })] }))[0].s0, L.edge);
  near(model.placedOpenings(room({ openings: [door({ offset: 900 })] }))[0].s1, 360 - L.edge);
  // a wall too short for it
  assert.deepEqual(ids([door({ width: 356 })]), []);
  assert.deepEqual(ids([door({ width: 350 })]), ['o00001']);
  // cut by the ceiling; left out when less than the least height is left
  const cut = model.placedOpenings(room({ height: 180, openings: [door()] }))[0];
  near(cut.y1, 180);
  assert.equal(cut.clipped, true);
  assert.deepEqual(ids([win({ sill: 160 })], { height: 180 }), []);
  // the earlier of two that overlap (or stand closer than the gap) stays
  assert.deepEqual(ids([door(), door({ id: 'o2', offset: 150 })]), ['o00001']);
  assert.deepEqual(ids([door(), door({ id: 'o2', offset: 183 })]), ['o00001']);
  assert.deepEqual(ids([door(), door({ id: 'o2', offset: 185 })]), ['o00001', 'o2']);
  // a room with an outline: the wall of the notch
  const p = model.placedOpenings(room({ outline: LSHAPE, openings: [door({ wall: 'cl0001', offset: 20, width: 60 })] }))[0];
  near(p.a.x, 160); near(p.a.z, 25); near(p.b.x, 100);
});

test('placedOpenings shows the first 20 that can stand', () => {
  // five that have no wall come first: they do not count
  const spot = (i) => ({ wall: ['back', 'right', 'front', 'left'][i % 4], offset: 5 + Math.floor(i / 4) * 40, width: 30 });
  const lost = Array.from({ length: 5 }, (_, i) => win({ id: `x${i}`, wall: 'nowall' }));
  const good = Array.from({ length: L.max + 2 }, (_, i) => win({ id: `w${i}`, ...spot(i) }));
  const r = room({ openings: [...lost, ...good] });
  assert.deepEqual(model.placedOpenings(r).map((p) => p.id), good.slice(0, L.max).map((o) => o.id));
  assert.deepEqual(model.storedOpenings(r).map((o) => o.id), good.slice(0, L.max).map((o) => o.id));
});

test('storedOpenings: the placed ones as data, their offsets as placed', () => {
  const r = room({ openings: [door({ offset: 0 }), door({ id: 'gone', wall: 'nowall' }), win()] });
  assert.deepEqual(model.storedOpenings(r), [door({ offset: L.edge }), win()]);
  // one that an earlier one is in the way of is dropped
  assert.deepEqual(model.storedOpenings(room({ openings: [door(), door({ id: 'o2', offset: 150 })] })), [door()]);
});

test('a lower ceiling: one it hides stays in the data until a shown one takes its place', () => {
  // 小窓 150…210 under a ceiling of 170: 20 cm left, not shown; kept
  const small = win({ id: 'o3', kind: 'smallWindow', wall: 'left', offset: 100, width: 60, height: 60, sill: 150 });
  const low = room({ height: 170, openings: [door(), small, win()] });
  assert.deepEqual(model.placedOpenings(low).map((p) => p.id), ['o00001', 'o00002']);
  assert.deepEqual(model.storedOpenings(low), [door(), small, win()]);
  assert.deepEqual(model.openingsUnder(room({ openings: [door(), small, win()] }), 170), { cut: 2, hidden: 1 });
  assert.deepEqual(model.openingsUnder(room({ openings: [door(), small, win()] }), 240), { cut: 0, hidden: 0 });
  // the ceiling raised again shows it
  assert.deepEqual(model.placedOpenings({ ...low, height: 240 }).map((p) => p.id), ['o00001', 'o3', 'o00002']);
  // a new one may stand where the hidden one is; the hidden one is dropped then
  const fit = model.fitOpening({ ...low, openings: [small] }, 'left', 'slide', { rand: seq() });
  assert.ok(fit.opening && fit.opening.offset < 160 && fit.opening.offset + fit.opening.width > 100, JSON.stringify(fit));
  assert.deepEqual(model.storedOpenings({ ...low, openings: [small, fit.opening] }).map((o) => o.id), [fit.opening.id]);
  // …and an edit of a shown one is not refused for it
  const side = door({ id: 'o4', wall: 'left', offset: 5, width: 60, height: 150 });
  const both = { ...low, openings: [small, side] };
  assert.equal(model.openingProblem(both, { ...side, offset: 90 }), null);
  // a new shape carries the hidden one along and does not count it as lost
  const res = model.reshapeOpenings(low, model.rectOutline(360, 400));
  assert.deepEqual(res.openings.map((o) => o.id), ['o00001', 'o3', 'o00002']);
  const tri = [corner('back', -180, -135), corner('right', 180, -135), corner('front', 180, 135)];
  const gone = model.reshapeOpenings(low, tri);
  assert.deepEqual([gone.openings.map((o) => o.id), gone.removed.map((o) => o.id)], [['o00001', 'o00002'], []]);
});

test('a lower ceiling: one it cuts can still be edited', () => {
  // a door 200 high under 180; a 腰窓 90…200 under 180
  const r = room({ height: 180, openings: [door(), win()] });
  assert.equal(model.openingProblem(r, door({ offset: 20 })), null);
  assert.equal(model.openingProblem(r, door({ hinge: 'right', swing: 'out' })), null);
  assert.equal(model.openingProblem(r, door({ height: 190 })), null);
  assert.equal(model.openingProblem(r, door({ height: 201 })), M.ceilingDoor);
  assert.equal(model.openingProblem(r, win({ width: 100 })), null);
  assert.equal(model.openingProblem(r, win({ sill: 80 })), null);
  assert.equal(model.openingProblem(r, win({ sill: 91 })), M.ceiling);
  // a new one (no earlier top) has to fit under the ceiling
  assert.equal(model.openingProblem(r, door({ id: 'onew01', offset: 200 })), M.ceilingDoor);
  assert.ok(!M.ceilingDoor.includes('床から'));
});

test('fitOpening finds a place for a new one', () => {
  const rand = seq();
  const a = model.fitOpening(room(), 'back', 'door', { rand });
  assert.match(a.opening.id, /^o[a-z0-9]{5}$/);
  assert.deepEqual({ ...a.opening, id: '' }, { id: '', kind: 'door', wall: 'back', offset: 140, width: 80, height: 200, sill: 0, swing: 'in', hinge: 'left' });
  // the middle is taken: the first free stretch from the left
  const r2 = room({ openings: [a.opening] });
  const b = model.fitOpening(r2, 'back', 'window', { rand });
  assert.equal(b.error, undefined);
  const placed = model.placedOpenings({ ...r2, openings: [a.opening, b.opening] });
  assert.equal(placed.length, 2);
  near(b.opening.offset, L.edge);
  assert.ok(b.opening.width < 165, 'made narrower to fit');
  near(b.opening.width, 140 - L.gap - L.edge);
  // a window lower than the ceiling asks for: it comes down, then gets shorter
  const low = model.fitOpening(room({ height: 190 }), 'left', 'smallWindow', { rand }).opening;
  near(low.sill, 130); near(low.height, 60);
  const lower = model.fitOpening(room({ height: 150 }), 'left', 'door', { rand }).opening;
  near(lower.height, 150);
  // nothing fits
  assert.equal(model.fitOpening(room({ outline: [corner('a', 0, 0), corner('b', 35, 0), corner('c', 35, 300), corner('d', 0, 300)] }), 'a', 'door').error, M.noSpace);
  assert.equal(model.fitOpening(room(), 'nowall', 'door').error, M.data);
  assert.equal(model.fitOpening(room(), 'back', 'gate').error, M.data);
  const full = room({ openings: Array.from({ length: L.max }, (_, i) => win({ id: `w${i}`, wall: ['back', 'right', 'front', 'left'][i % 4], offset: 5 + Math.floor(i / 4) * 40, width: 30 })) });
  assert.equal(model.placedOpenings(full).length, L.max);
  assert.equal(model.fitOpening(full, 'back', 'smallWindow').error, M.max);
});

test('openingProblem checks an edit', () => {
  const r = room({ openings: [door(), door({ id: 'o2', offset: 200 })] });
  const check = (patch) => model.openingProblem(r, { ...door(), ...patch });
  assert.equal(check({}), null);
  assert.equal(check({ width: 20 }), M.width);
  assert.equal(check({ width: 401 }), M.width);
  assert.equal(check({ height: 20 }), M.height);
  assert.equal(check({ offset: 2 }), M.outside);
  assert.equal(check({ offset: 300 }), M.outside);
  assert.equal(check({ offset: 130 }), M.overlap);
  assert.equal(check({ height: 241 }), M.ceilingDoor);
  assert.equal(model.openingProblem(r, win({ sill: 140 })), M.ceiling);
  assert.equal(model.openingProblem(r, win({ sill: -1 })), M.sill);
  assert.equal(model.openingProblem(r, win({ wall: 'nowall' })), M.data);
  assert.equal(model.openingProblem(r, door({ swing: 'up' })), M.data);
});

test('reshapeOpenings: a new shape keeps, moves or drops them', () => {
  const r = room({ openings: [door(), win()] });
  const rect = model.rectOutline(360, 270);
  // the same shape: nothing changes
  const same = model.reshapeOpenings(r, rect);
  assert.deepEqual(same, { openings: [door(), win()], removed: [], changed: false });
  // a corner put in the middle of the back wall: the door on the first half stays on it, the one past the middle goes
  // to the new wall (the second half), each where it was in the room
  const split = [rect[0], corner('cnew01', 0, -135), ...rect.slice(1)];
  const r2 = room({ openings: [door({ offset: 20 }), door({ id: 'o2', offset: 250 })] });
  const res = model.reshapeOpenings(r2, split);
  assert.deepEqual(res.openings.map((o) => [o.id, o.wall, o.offset]), [['o00001', 'back', 20], ['o2', 'cnew01', 70]]);
  assert.equal(res.changed, true);
  assert.deepEqual(res.removed, []);
  // the room made wider on both sides: the door keeps its place in the room
  const wide = model.reshapeOpenings(r, model.rectOutline(460, 270));
  near(wide.openings[0].offset, 150);
  near(wide.openings[1].offset, 50);
  // the back wall moved (deeper room): same wall id, same distance
  const deep = model.reshapeOpenings(r, model.rectOutline(360, 400));
  near(deep.openings[0].offset, 100);
  // a wall made too short: slid in while it fits (the door at −80…0 on a wall from −60), dropped when it cannot
  const narrow = model.reshapeOpenings(r, model.rectOutline(120, 270));
  near(narrow.openings[0].offset, L.edge);
  // one that reaches over a new corner goes to the wall its middle is on and is slid in there
  const over = model.reshapeOpenings(room({ openings: [door({ offset: 130 })] }), split);
  assert.deepEqual(over.openings.map((o) => [o.wall, o.offset]), [['back', 180 - L.edge - 80]]);
  const tiny = model.reshapeOpenings(r, model.rectOutline(80, 270));
  assert.deepEqual(tiny.openings.map((o) => o.id), ['o00002']);
  assert.deepEqual(tiny.removed.map((o) => o.id), ['o00001']);
  // a wall that is gone
  const tri = [corner('back', -180, -135), corner('front', 180, 135), corner('left', -180, 135)];
  const gone = model.reshapeOpenings(r, tri);
  assert.deepEqual(gone.removed.map((o) => o.id), ['o00002']);
  // nothing to do for a room without any
  assert.deepEqual(model.reshapeOpenings(room(), rect), { openings: [], removed: [], changed: false });
  // one the room does not show (no such wall, or an earlier one in its way) is dropped without counting as lost
  const stray = room({ openings: [door(), door({ id: 'lost', wall: 'c99999' }), door({ id: 'under', offset: 120 })] });
  const tidy = model.reshapeOpenings(stray, model.rectOutline(360, 400));
  assert.deepEqual([tidy.openings.map((o) => o.id), tidy.removed, tidy.changed], [['o00001'], [], true]);
  const sameStray = model.reshapeOpenings(stray, rect);
  assert.deepEqual([sameStray.openings, sameStray.removed, sameStray.changed], [[door()], [], true]);
});

test('cornerSpot: a new corner keeps clear of the doors and windows', () => {
  const wall = (r, id) => model.wallsOf(model.roomOutline(r)).find((w) => w.id === id);
  const spot = (r, id = 'back') => model.cornerSpot(model.placedOpenings(r), wall(r, id));
  // nothing on the wall, or nothing at its middle: the middle
  assert.equal(spot(room()), 180);
  assert.equal(spot(room({ openings: [door({ offset: 20 })] })), 180);
  assert.equal(spot(room({ openings: [door({ offset: 185 })] })), 180);   // 5 cm beside the door
  // a door over the middle (140…220): the middle of the wider side; of two as wide, the first
  assert.equal(spot(room({ openings: [door({ offset: 140 })] })), (30 + 135) / 2);
  assert.equal(spot(room({ openings: [door({ offset: 150 })] })), (30 + 145) / 2);
  assert.equal(spot(room({ openings: [door({ offset: 110 })] })), (195 + 330) / 2);
  // between two
  const two = room({ openings: [door({ offset: 5, width: 150 }), door({ id: 'o2', offset: 175, width: 180 })] });
  assert.equal(spot(two), 165);
  // no place that leaves both walls 30 cm: null
  assert.equal(spot(room({ openings: [door({ offset: 5, width: 350 })] })), null);
  assert.equal(spot(room({ openings: [door({ offset: 30, width: 300 })] })), null);
  // the corner put there leaves every one where it is
  const r = room({ openings: [door({ offset: 140 }), win()] });
  const at = spot(r);
  const ins = model.insertCorner(model.roomOutline(r), 'back', { id: 'cnew01', at });
  near(ins.outline[1].x, -180 + at);
  const res = model.reshapeOpenings(r, ins.outline);
  assert.deepEqual([res.removed, res.openings.map((o) => [o.id, o.wall])], [[], [['o00001', 'cnew01'], ['o00002', 'right']]]);
  near(model.placedOpenings({ ...r, outline: ins.outline, openings: res.openings })[0].a.x, -180 + 140);
  // insertCorner: a distance that would leave a part under 30 cm falls back to the middle
  near(model.insertCorner(model.roomOutline(r), 'back', { id: 'cnew01', at: 10 }).outline[1].x, 0);
});

test('swingArea: the quarter circle an inward door sweeps', () => {
  const [p] = model.placedOpenings(room({ openings: [door()] }));
  const area = model.swingArea(p);
  // hinge on the left (seen from inside): at the start of the opening; the leaf's tip from the far jamb round into the room
  near(area[0].x, -80); near(area[0].z, -135);
  near(area[1].x, 0); near(area[1].z, -135);
  const last = area[area.length - 1];
  near(last.x, -80); near(last.z, -55);
  for (const q of area.slice(1)) near(Math.hypot(q.x + 80, q.z + 135), 80);
  const [right] = model.placedOpenings(room({ openings: [door({ hinge: 'right' })] }));
  const ar = model.swingArea(right);
  near(ar[0].x, 0); near(ar[1].x, -80); near(ar[ar.length - 1].z, -55);
  // none for a door opening outward, a sliding door or a window
  assert.equal(model.swingArea(model.placedOpenings(room({ openings: [door({ swing: 'out' })] }))[0]), null);
  assert.equal(model.swingArea(model.placedOpenings(room({ openings: [door({ kind: 'slide' })] }))[0]), null);
  assert.equal(model.swingArea(model.placedOpenings(room({ openings: [win()] }))[0]), null);
});

test('swingBlocked: a piece in the way of a door', () => {
  const r = room({ openings: [door()] });
  const hit = (over) => model.swingBlocked(piece(over), r, [])?.id ?? null;
  assert.equal(hit({ x: -40, z: -100 }), 'o00001');          // right in front of the door
  assert.equal(hit({ x: 100, z: -100 }), null);              // beside it
  assert.equal(hit({ x: -40, z: 0 }), null);                 // farther into the room than the leaf reaches
  // the corner of the square the arc does not reach is free: hinge (−80, −135), radius 80
  assert.equal(hit({ x: 0, z: -58, width: 20, depth: 20 }), null);
  assert.equal(hit({ x: -20, z: -80, width: 20, depth: 20 }), 'o00001');
  // a piece above the door, and one of another room
  assert.equal(hit({ x: -40, z: -115, y: 205, depth: 30 }), null);
  assert.equal(hit({ x: -40, z: -115, y: 150, depth: 30 }), 'o00001');
  assert.equal(hit({ x: -40, z: -100, roomId: 'r2' }), null);
  // a turned piece
  assert.equal(hit({ x: -30, z: -100, width: 80, depth: 10, rotation: 45 }), 'o00001');
  // outward: never
  assert.equal(model.swingBlocked(piece({ x: -40, z: -100 }), room({ openings: [door({ swing: 'out' })] }), []), null);
  // a box on a piece counts at its height
  const chest = piece({ id: 's', x: -40, z: -100, width: 60, depth: 40, height: 210 });
  const box = piece({ id: 'b', x: -40, z: -100, width: 30, depth: 30, height: 20, restsOn: 's' });
  assert.equal(model.swingBlocked(box, r, [chest, box]), null);
});

test('openingWords and openingSummary', () => {
  assert.equal(model.openingWords(door()), '片開き戸（内開き・左吊元）');
  assert.equal(model.openingWords(door({ swing: 'out', hinge: 'right' })), '片開き戸（外開き・右吊元）');
  assert.equal(model.openingWords(win()), '腰窓（引き違い）');
  assert.equal(model.openingWords(win({ kind: 'smallWindow' })), '小窓（FIX）');
  assert.equal(model.openingWords(win({ open: 'casement' })), '腰窓（すべり出し）');
  assert.equal(model.openingWords(door({ kind: 'doubleDoor' })), '両開き戸（内開き）');
  assert.equal(model.openingWords(door({ kind: 'pairDoor', hinge: 'right' })), '親子ドア（内開き・右が大きい扉）');
  assert.equal(model.openingWords(door({ kind: 'foldDoor', swing: 'out' })), '折れ戸（外開き・左吊元）');
  assert.equal(model.openingWords(door({ kind: 'singleSlide' })), '片引き戸（部屋の内側・左へ開く）');
  assert.equal(model.openingWords(door({ kind: 'slide' })), '引き違い戸');
  assert.equal(model.openingWords(door({ kind: 'pocketSlide', hinge: 'right' })), '引き込み戸（右へ引き込む）');
  assert.equal(model.openingSummary(room()), '');
  assert.equal(model.openingSummary(room({ openings: [door(), win(), win({ id: 'o3', wall: 'front' })] })), 'ドア1・窓2');
  assert.equal(model.openingSummary(room({ openings: [win()] })), '窓1');
});

// ------------------------------------------------------------------ design 2026-11-15: seven doors, window open styles

test('the new kinds keep the fields they have', () => {
  const read = (o) => model.normalizeOpenings([o])[0];
  const base = { id: 'o1', wall: 'back', offset: 100, width: 120, height: 200, sill: 30, swing: 'out', hinge: 'right', open: 'casement' };
  assert.deepEqual(read({ ...base, kind: 'doubleDoor' }), { id: 'o1', kind: 'doubleDoor', wall: 'back', offset: 100, width: 120, height: 200, sill: 0, swing: 'out' });
  assert.deepEqual(read({ ...base, kind: 'pairDoor' }), { id: 'o1', kind: 'pairDoor', wall: 'back', offset: 100, width: 120, height: 200, sill: 0, swing: 'out', hinge: 'right' });
  assert.deepEqual(read({ ...base, kind: 'singleSlide' }), { id: 'o1', kind: 'singleSlide', wall: 'back', offset: 100, width: 120, height: 200, sill: 0, swing: 'out', hinge: 'right' });
  assert.deepEqual(read({ ...base, kind: 'pocketSlide' }), { id: 'o1', kind: 'pocketSlide', wall: 'back', offset: 100, width: 120, height: 200, sill: 0, hinge: 'right' });
  assert.deepEqual(read({ ...base, kind: 'slide' }), { id: 'o1', kind: 'slide', wall: 'back', offset: 100, width: 120, height: 200, sill: 0 });
  // a window keeps a known `open`, and none when it has none (old data reads as it was)
  assert.deepEqual(read({ ...base, kind: 'window' }), { id: 'o1', kind: 'window', wall: 'back', offset: 100, width: 120, height: 200, sill: 30, open: 'casement' });
  assert.ok(!('open' in read({ ...base, kind: 'window', open: 'tilt' })));
  assert.equal(model.windowOpen(read({ ...base, kind: 'window', open: undefined })), 'slide');
  assert.equal(model.windowOpen({ kind: 'smallWindow' }), 'fixed');
  assert.equal(model.windowOpen(door()), null);
  // storedOpenings writes them back the same
  const r = room({ openings: [{ ...base, kind: 'pairDoor', sill: 0 }, win({ open: 'fixed' })] });
  assert.deepEqual(model.storedOpenings(r), model.normalizeOpenings(r.openings));
});

test('openingProblem checks the fields each kind has', () => {
  const r = room();
  assert.equal(model.openingProblem(r, door({ kind: 'doubleDoor', width: 160, hinge: undefined })), null);
  assert.equal(model.openingProblem(r, door({ kind: 'doubleDoor', swing: 'up' })), M.data);
  assert.equal(model.openingProblem(r, door({ kind: 'pocketSlide', swing: undefined, hinge: 'x' })), M.data);
  assert.equal(model.openingProblem(r, door({ kind: 'pocketSlide', swing: undefined })), null);
  assert.equal(model.openingProblem(r, win({ open: 'casement' })), null);
  assert.equal(model.openingProblem(r, win({ open: 'tilt' })), M.data);
  assert.equal(model.openingProblem(r, door({ open: 'fixed' })), M.data);
});

test('openingAreas: the floor each door takes', () => {
  const placed = (over) => model.placedOpenings(room({ openings: [door(over)] }))[0];
  const radius = (poly, h) => poly.slice(1).map((q) => Math.hypot(q.x - h.x, q.z - h.z));
  // 片開き戸: as swingArea
  assert.deepEqual(model.openingAreas(placed()).map((a) => a.poly), [model.swingArea(placed())]);
  // 両開き戸: half the width from each jamb (offset 100 on the back wall: −80 … +80)
  const dbl = model.openingAreas(placed({ kind: 'doubleDoor', width: 160 }));
  assert.deepEqual(dbl.map((a) => a.kind), ['swing', 'swing']);
  near(dbl[0].poly[0].x, -80); near(dbl[1].poly[0].x, 80);
  for (const r of [...radius(dbl[0].poly, dbl[0].poly[0]), ...radius(dbl[1].poly, dbl[1].poly[0])]) near(r, 80);
  // 親子ドア: 2/3 from the hinge side, 1/3 from the other jamb
  const pair = model.openingAreas(placed({ kind: 'pairDoor', width: 120, hinge: 'right' }));
  near(pair[0].poly[0].x, 40); near(radius(pair[0].poly, pair[0].poly[0])[0], 80);
  near(pair[1].poly[0].x, -80); near(radius(pair[1].poly, pair[1].poly[0])[0], 40);
  // 折れ戸: from the hinge to the far jamb, half the width deep
  const fold = model.openingAreas(placed({ kind: 'foldDoor' }))[0].poly;
  near(fold[0].x, -80); near(fold[1].x, 0);
  near(Math.max(...fold.map((q) => q.z + 135)), 40);
  assert.ok(model.convexOverlap(fold, fold));
  // 片引き戸: a strip on the side it opens to, cut at the wall's end
  const strip = model.openingAreas(placed({ kind: 'singleSlide' }));
  assert.equal(strip[0].kind, 'slide');
  near(Math.min(...strip[0].poly.map((q) => q.x)), -160); near(Math.max(...strip[0].poly.map((q) => q.x)), 0);
  near(Math.max(...strip[0].poly.map((q) => q.z + 135)), model.SLIDE_STRIP);
  const cut = model.openingAreas(placed({ kind: 'singleSlide', offset: 20, hinge: 'left' }))[0].poly;
  near(Math.min(...cut.map((q) => q.x)), -180);
  // none: 引き違い, 引き込み, anything opening out, windows
  for (const over of [{ kind: 'slide' }, { kind: 'pocketSlide' }, { swing: 'out' }, { kind: 'doubleDoor', swing: 'out' }, { kind: 'singleSlide', swing: 'out' }]) {
    assert.deepEqual(model.openingAreas(placed(over)), [], JSON.stringify(over));
  }
  assert.deepEqual(model.openingAreas(model.placedOpenings(room({ openings: [win()] }))[0]), []);
});

test('openingHit and swingBlocked for the new doors', () => {
  const hit = (over, at) => {
    const r = room({ openings: [door(over)] });
    const f = piece(at);
    const corners = model.footprintCorners(f);
    return model.openingHit(r, corners, 0, f.height)?.kind ?? null;
  };
  // a piece flush with the back wall beside a 片引き戸 that opens to its side
  assert.equal(hit({ kind: 'singleSlide' }, { x: -120, z: -115 }), 'slide');
  assert.equal(hit({ kind: 'singleSlide', hinge: 'right' }, { x: -120, z: -115 }), null);
  assert.equal(hit({ kind: 'singleSlide' }, { x: -120, z: -100 }), null);       // 15 cm off the wall
  // in the middle of a 両開き戸
  assert.equal(hit({ kind: 'doubleDoor', width: 160 }, { x: 0, z: -100 }), 'swing');
  assert.equal(hit({ kind: 'doubleDoor', width: 160 }, { x: 0, z: -30 }), null);
  // 引き違い never
  assert.equal(hit({ kind: 'slide' }, { x: -40, z: -100 }), null);
  const r = room({ openings: [door({ kind: 'foldDoor' })] });
  assert.equal(model.swingBlocked(piece({ x: -60, z: -110, width: 20, depth: 20 }), r, [])?.id, 'o00001');
});

test('retypedOpening: another kind of the same group', () => {
  assert.deepEqual(model.retypedOpening(door({ swing: 'out' }), 'doubleDoor'),
    { id: 'o00001', kind: 'doubleDoor', wall: 'back', offset: 100, width: 80, height: 200, sill: 0, swing: 'out' });
  assert.deepEqual(model.retypedOpening(door({ kind: 'slide', swing: undefined, hinge: undefined }), 'pocketSlide'),
    { id: 'o00001', kind: 'pocketSlide', wall: 'back', offset: 100, width: 80, height: 200, sill: 0, hinge: 'left' });
  assert.deepEqual(model.retypedOpening(win({ open: 'fixed' }), 'tallWindow'), win({ kind: 'tallWindow', open: 'fixed' }));
  assert.equal(model.retypedOpening(door(), 'window'), null);
  assert.equal(model.retypedOpening(door(), 'gate'), null);
});

test('resizedOpening: one edge pulled, the other stays, stopped at the limits (2026-11-19 §3)', () => {
  // back wall 360 long, H 240; the door at 100..180, a window at 250..320 on the same wall
  const r = room({ openings: [door(), win({ wall: 'back', offset: 250, width: 70, height: 90, sill: 100 })] });
  const get = (edge, at, id = 'o00001') => model.resizedOpening(r, id, edge, at);
  let res = get('right', 200);
  assert.deepEqual([res.opening.offset, res.opening.width, res.stopped], [100, 100, false]);
  res = get('left', 60);
  assert.deepEqual([res.opening.offset, res.opening.width], [60, 120]);
  // into the window: 5 cm before it; past the wall's start: 5 cm from it
  res = get('right', 300);
  assert.deepEqual([res.opening.width, res.stopped], [145, true]);
  res = get('left', -50);
  assert.deepEqual([res.opening.offset, res.opening.width, res.stopped], [5, 175, true]);
  // the top: to the ceiling at most; down: the smallest height
  assert.deepEqual([get('top', 400).opening.height, get('top', 400).stopped], [240, true]);
  assert.equal(get('top', 0).opening.height, L.heightMin);
  // narrower than the smallest: stops there
  assert.equal(get('right', 0).opening.width, L.widthMin);
  // a door has no bottom edge; a window's bottom keeps its top
  assert.equal(get('bottom', 50), null);
  res = get('bottom', 40, 'o00002');
  assert.deepEqual([res.opening.sill, res.opening.height], [40, 150]);
  res = get('bottom', -20, 'o00002');
  assert.deepEqual([res.opening.sill, res.opening.height, res.stopped], [0, 190, true]);
  assert.equal(get('left', 0, 'nope'), null);
  // what it gives passes the check of an edit
  assert.equal(model.openingProblem(r, get('left', -50).opening), null);
});
