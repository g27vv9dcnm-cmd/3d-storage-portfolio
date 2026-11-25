// Sloped ceilings (design 2026-11-11 §2–§3): which walls can slope, the stored data repaired, the checks and their
// words, the ceiling's height anywhere and over a piece, pieces hitting it, reshapes and the attic templates.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as m from '../../js/model.js';

const corner = (id, x, z) => ({ id, x, z });
const near = (a, b, msg = '') => assert.ok(Math.abs(a - b) <= 1e-6, `${msg} ${a} ≉ ${b}`);
// 360 × 270 × 240 like the sample room; its back wall slopes from 120 cm to the flat 240 cm over 150 cm.
const ROOM = Object.freeze({ id: 'r', name: '屋根裏', width: 360, depth: 270, height: 240, floor: 'oak', wall: '#e6e3dc' });
const BACK = Object.freeze({ wall: 'back', low: 120, run: 150 });
const sloped = (slopes, extra = {}) => ({ ...ROOM, slopes, ...extra });
const L = [corner('back', -180, -135), corner('right', 180, -135), corner('cl0001', 180, 25), corner('cl0002', 40, 25),
  corner('front', 40, 135), corner('left', -180, 135)];
const box = (extra) => ({ id: 'f', roomId: 'r', type: 'custom', x: 0, z: -100, rotation: 0, width: 60, depth: 40, height: 100, ...extra });

test('slopeWallOk: a wall slopes only when the whole room is on its inner side', () => {
  const rect = m.rectOutline(360, 270);
  for (const id of ['back', 'right', 'front', 'left']) assert.equal(m.slopeWallOk(rect, id), true, id);
  assert.equal(m.slopeWallOk(L, 'back'), true);
  assert.equal(m.slopeWallOk(L, 'right'), true);
  assert.equal(m.slopeWallOk(L, 'cl0001'), false, 'the notch wall z = 25 runs through the room');
  assert.equal(m.slopeWallOk(L, 'cl0002'), false, 'the notch wall x = 40 runs through the room');
  assert.equal(m.slopeWallOk(L, 'front'), true);
  assert.equal(m.slopeWallOk(L, 'nope'), false);
  assert.equal(m.slopeWallOk(null, 'back'), false);
});

test('ceilingAt: the flat height, the slope from its wall, the lower of two', () => {
  const r = sloped([BACK]);
  near(m.ceilingAt(r, 0, -135), 120, 'at the wall');
  near(m.ceilingAt(r, 0, -60), 180, 'half way (d = 75)');
  near(m.ceilingAt(r, 170, -60), 180, 'the same along the wall');
  near(m.ceilingAt(r, 0, 15), 240, 'at the fold (d = 150)');
  near(m.ceilingAt(r, 0, 100), 240, 'flat beyond it');
  near(m.ceilingAt(r, 0, -140), 120, 'outside the wall: never lower than low');
  near(m.ceilingAt(ROOM, 0, -135), 240, 'no slopes');
  // back (low 120, run 150) and left (low 100, run 100: rise 1.4 per cm) at a point 20 in from both walls.
  const two = sloped([BACK, { wall: 'left', low: 100, run: 100 }]);
  near(m.ceilingAt(two, -160, -115), Math.min(120 + 20 * 0.8, 100 + 20 * 1.4), 'the lower of two');
  near(m.ceilingAt(two, -160, 100), 128, 'only the left one there');
  // a slope with low at or above the height does nothing
  near(m.ceilingAt(sloped([{ wall: 'back', low: 240, run: 150 }]), 0, -135), 240);
  // an L: a slope on its right wall (x = 180, inward −x)
  const l = { ...ROOM, width: 360, depth: 270, outline: L, slopes: [{ wall: 'right', low: 140, run: 100 }] };
  near(m.ceilingAt(l, 150, -100), 140 + 30 * 1.0, 'L right wall');
});

test('roomSlopes: only the slopes that shape the ceiling, recomputed when the room changes', () => {
  const r = sloped([BACK, { wall: 'front', low: 260, run: 100 }]);
  const list = m.roomSlopes(r);
  assert.deepEqual(list.map((s) => s.wall), ['back']);
  near(list[0].k, 0.8);
  assert.equal(m.roomSlopes(r), list, 'the same list while nothing changes');
  const higher = { ...r, height: 280 };
  assert.deepEqual(m.roomSlopes(higher).map((s) => s.wall), ['back', 'front']);
  assert.deepEqual(m.roomSlopes(ROOM), []);
  const l = { ...ROOM, outline: L, slopes: [{ wall: 'cl0001', low: 120, run: 100 }] };
  assert.deepEqual(m.roomSlopes(l), [], 'a notch wall never slopes');
});

test('ceilingOver and hitsCeiling: the least over the turned footprint, the top 0.05 above it', () => {
  const r = sloped([BACK]);
  // 60 × 40 at z −100: its back edge at z −120 is 15 in → 132
  near(m.ceilingOver(r, box()), 132);
  // turned 90°: 40 along x, 60 along z: its back edge at z −130 → 124
  near(m.ceilingOver(r, box({ rotation: 90 })), 124);
  near(m.ceilingOver(r, box(), 0, 50, 0), 240, 'somewhere else: flat');
  near(m.ceilingOver(ROOM, box()), 240);
  const byId = new Map();
  assert.equal(m.hitsCeiling(box({ height: 132 }), r, byId), false, 'touching');
  assert.equal(m.hitsCeiling(box({ height: 132.04 }), r, byId), false, 'within 0.05');
  assert.equal(m.hitsCeiling(box({ height: 132.1 }), r, byId), true);
  assert.equal(m.hitsCeiling(box({ height: 100, y: 40 }), r, byId), true, 'lifted by y');
  assert.equal(m.hitsCeiling(box({ height: 200 }), r, byId, { x: 0, z: 50, rotation: 0 }), false, 'a pose elsewhere');
  assert.equal(m.hitsCeiling(box({ height: 200 }), ROOM, byId), false, 'no slopes: the flat rules as before');
  // a box on top of a 60 cm chest at the wall
  const chest = { id: 'c', roomId: 'r', type: 'custom', x: 0, z: -110, rotation: 0, width: 80, depth: 50, height: 60 };
  const top = { id: 't', roomId: 'r', type: 'box', restsOn: 'c', x: 0, z: -110, rotation: 0, width: 30, depth: 30, height: 70 };
  const pieces = [chest, top];
  const hits = m.ceilingHits(r, pieces);
  assert.deepEqual(hits.map((f) => f.id), ['t'], 'its bottom is the chest top: 60 + 70 > 120 + 0.8 × 10');
  assert.deepEqual(m.ceilingHits(r, [{ ...chest, roomId: 'other' }]), []);
});

test('slopeAngle', () => {
  assert.equal(m.slopeAngle(ROOM, BACK), 38.7);
  assert.equal(m.slopeAngle(ROOM, { wall: 'back', low: 140, run: 100 }), 45);
});

test('normalizeSlopes: walls of the outline, one each, in its order, limits; null when none', () => {
  const rect = m.rectOutline(360, 270);
  assert.deepEqual(m.normalizeSlopes([{ wall: 'front', low: '100', run: 90 }, BACK], rect),
    [{ wall: 'back', low: 120, run: 150 }, { wall: 'front', low: 100, run: 90 }]);
  assert.deepEqual(m.normalizeSlopes([BACK, { wall: 'back', low: 50, run: 50 }], rect), [BACK], 'the first for a wall');
  assert.equal(m.normalizeSlopes([{ wall: 'nope', low: 100, run: 100 }], rect), null);
  assert.equal(m.normalizeSlopes([{ wall: 'back', low: 29, run: 100 }], rect), null, 'low under 30');
  assert.equal(m.normalizeSlopes([{ wall: 'back', low: 100, run: 9 }], rect), null, 'run under 10');
  assert.equal(m.normalizeSlopes([{ wall: 'back', low: 100, run: 2001 }], rect), null, 'run over 2000');
  assert.equal(m.normalizeSlopes([{ wall: 'back', low: NaN, run: 100 }, null, 'x'], rect), null);
  assert.equal(m.normalizeSlopes('x', rect), null);
  assert.deepEqual(m.normalizeSlopes([{ wall: 'back', low: 300, run: 100 }], rect), [{ wall: 'back', low: 300, run: 100 }],
    'a low over the height is kept (it does nothing)');
});

test('normalizeRecord: rooms keep repaired slopes, lose broken ones', () => {
  const r = m.normalizeRecord('rooms', { ...ROOM, slopes: [{ wall: 'left', low: 100, run: 80, extra: 1 }, { wall: 'zz', low: 1 }] });
  assert.deepEqual(r.slopes, [{ wall: 'left', low: 100, run: 80 }]);
  assert.equal('slopes' in m.normalizeRecord('rooms', { ...ROOM, slopes: [{ wall: 'zz', low: 100, run: 80 }] }), false);
  assert.equal('slopes' in m.normalizeRecord('rooms', { ...ROOM, slopes: 'x' }), false);
  assert.equal('slopes' in m.normalizeRecord('rooms', { ...ROOM }), false, 'a room without slopes stays without');
  const l = m.normalizeRecord('rooms', { ...ROOM, outline: L, slopes: [{ wall: 'cl0002', low: 100, run: 80 }] });
  assert.deepEqual(l.slopes, [{ wall: 'cl0002', low: 100, run: 80 }], 'kept (roomSlopes skips it; saving refuses it)');
});

test('slopeProblem and validateRoom: the words of §3', () => {
  const r = sloped([BACK]);
  assert.equal(m.slopeProblem(r, BACK), null);
  assert.equal(m.slopeProblem(r, { wall: 'back', low: 29, run: 100 }), '壁ぎわの高さは30〜239cmで入力してください');
  assert.equal(m.slopeProblem(r, { wall: 'back', low: 240, run: 100 }), '壁ぎわの高さは30〜239cmで入力してください');
  assert.equal(m.slopeProblem({ ...r, height: 200.5 }, { wall: 'back', low: 200, run: 100 }), '壁ぎわの高さは30〜199cmで入力してください');
  assert.equal(m.slopeProblem(r, { wall: 'back', low: 100, run: 5 }), '斜めの幅は10〜2000cmで入力してください');
  assert.equal(m.slopeProblem(r, { wall: 'back', low: 100, run: 2500 }), '斜めの幅は10〜2000cmで入力してください');
  assert.equal(m.slopeProblem(r, { wall: 'back', low: 'a', run: 100 }), '数字で入力してください');
  assert.equal(m.slopeProblem(r, { wall: 'nope', low: 100, run: 100 }), '壁が見つかりませんでした。');
  const l = { ...ROOM, outline: L };
  assert.equal(m.slopeProblem(l, { wall: 'cl0001', low: 100, run: 100 }), 'この壁の線が部屋の中を通るため、天井を斜めにできません。');

  assert.deepEqual(m.validateRoom(r), []);
  assert.deepEqual(m.validateRoom({ ...r, height: 120 }), ['斜めの天井の壁ぎわの高さが120cmなので、天井の高さは121cm以上にしてください']);
  assert.deepEqual(m.validateRoom({ ...r, height: 110, slopes: [BACK, { wall: 'front', low: 100, run: 50 }] }),
    ['斜めの天井の壁ぎわの高さが120cmなので、天井の高さは121cm以上にしてください'], 'names the highest');
  // one bound for both (review 2026-11-11): a low must stay at or below floor(height − 1), so a height under
  // ceil(low) + 1 is the height's fault, said as the height's message
  assert.deepEqual(m.validateRoom({ ...r, height: 239.5, slopes: [{ wall: 'back', low: 239, run: 100 }] }),
    ['斜めの天井の壁ぎわの高さが239cmなので、天井の高さは240cm以上にしてください']);
  assert.deepEqual(m.validateRoom({ ...r, height: 121.5, slopes: [{ wall: 'back', low: 120.5, run: 100 }] }),
    ['斜めの天井の壁ぎわの高さが120.5cmなので、天井の高さは122cm以上にしてください']);
  assert.deepEqual(m.validateRoom({ ...r, height: 122, slopes: [{ wall: 'back', low: 120.5, run: 100 }] }), []);
  assert.equal(m.slopeHeightMin([{ low: 120.5 }, { low: 100 }]), 122);
  assert.equal(m.slopeHeightMin([]), 0);
  assert.deepEqual(m.validateRoom({ ...l, slopes: [{ wall: 'cl0002', low: 100, run: 100 }] }),
    ['この壁の線が部屋の中を通るため、天井を斜めにできません。']);
  assert.deepEqual(m.validateRoom(sloped([BACK, BACK])), ['1つの壁に斜めの天井は1つまでです']);
  assert.deepEqual(m.validateRoom(sloped('x')), ['斜めの天井のデータが正しくありません']);
  assert.deepEqual(m.validateRoom(sloped(null)), [], 'null: no slopes');
});

test('reshapeRoom and slopesAfterReshape: kept, split walls inherit, dropped when gone or through the room', () => {
  const r = sloped([BACK, { wall: 'left', low: 100, run: 80 }]);
  // 角を足す on the back wall: the new corner's wall is on the same line, same direction
  const ins = m.insertCorner(m.rectOutline(360, 270), 'back', { id: 'cn0001' });
  assert.ok(!ins.error);
  const split = m.reshapeRoom(r, ins.outline, []);
  assert.deepEqual(split.room.slopes, [BACK, { wall: 'cn0001', low: 120, run: 150 }, { wall: 'left', low: 100, run: 80 }]);
  // the left wall gone (a triangle-ish shape: remove the corner 'left')
  const rem = m.removeCorner(m.rectOutline(360, 270), 'left');
  assert.ok(!rem.error);
  assert.deepEqual(m.slopesAfterReshape(r, rem.outline), [BACK]);
  // into an L: the slopes kept on walls that can still slope
  const toL = m.reshapeRoom(sloped([{ wall: 'front', low: 100, run: 80 }, { wall: 'right', low: 120, run: 50 }]), L, []);
  assert.deepEqual(toL.room.slopes, [{ wall: 'right', low: 120, run: 50 }, { wall: 'front', low: 100, run: 80 }]);
  // a room without slopes gets none
  assert.equal('slopes' in m.reshapeRoom(ROOM, L, []).room, false);
});

test('atticSlopes: one side, two sides, refused shapes', () => {
  assert.deepEqual(m.atticSlopes(ROOM, 'one'), { slopes: [{ wall: 'back', low: 120, run: 140 }] });
  assert.deepEqual(m.atticSlopes(ROOM, 'two'), { slopes: [{ wall: 'back', low: 120, run: 120 }, { wall: 'front', low: 120, run: 120 }] });
  // shallow room: run capped at 0.8 × depth (one side), 0.45 × depth (two), down to 10 cm
  assert.deepEqual(m.atticSlopes({ ...ROOM, depth: 100 }, 'one'), { slopes: [{ wall: 'back', low: 120, run: 80 }] });
  assert.deepEqual(m.atticSlopes({ ...ROOM, depth: 100 }, 'two').slopes.map((s) => s.run), [40, 40]);
  // a tall room: low = round(H / 2)
  assert.deepEqual(m.atticSlopes({ ...ROOM, height: 301 }, 'one'), { slopes: [{ wall: 'back', low: 151, run: 180 }] });
  // the L: back is farthest back; front-facing ... the front wall is the farthest front facing back
  assert.deepEqual(m.atticSlopes({ ...ROOM, outline: L }, 'two').slopes.map((s) => s.wall), ['back', 'front']);
  const diamond = [corner('a', 0, -100), corner('b', 100, 0), corner('c', 0, 100), corner('d', -100, 0)];
  assert.deepEqual(m.atticSlopes({ ...ROOM, width: 200, depth: 200, outline: diamond }, 'one'), { error: 'この形では屋根裏のひな形を使えません。' });
  // every template result passes the room's own check
  for (const kind of ['one', 'two']) assert.deepEqual(m.validateRoom({ ...ROOM, slopes: m.atticSlopes(ROOM, kind).slopes }), []);
});

test('defaultSlope: half the height, 40°, at most 80% of the room in from the wall', () => {
  assert.deepEqual(m.defaultSlope(ROOM, 'back'), { low: 120, run: 140 });
  assert.deepEqual(m.defaultSlope(ROOM, 'left'), { low: 120, run: 140 });
  assert.deepEqual(m.defaultSlope({ ...ROOM, depth: 100 }, 'back'), { low: 120, run: 80 });
  assert.deepEqual(m.defaultSlope({ ...ROOM, height: 100 }, 'back'), { low: 50, run: 60 });
  assert.deepEqual(m.defaultSlope({ ...ROOM, outline: L }, 'right'), { low: 120, run: 140 }, 'the L reaches 360 in from its right wall');
  assert.equal(m.slopeProblem(ROOM, { wall: 'back', ...m.defaultSlope(ROOM, 'back') }), null);
});

test('slopeArea: the floor under the slanted part', () => {
  const rect = m.rectOutline(360, 270);
  assert.deepEqual(m.slopeArea(rect, { wall: 'back', run: 140 }),
    [{ x: -180, z: -135 }, { x: 180, z: -135 }, { x: 180, z: 5 }, { x: -180, z: 5 }]);
  assert.deepEqual(m.slopeArea(rect, { wall: 'back', run: 400 }), rect.map(({ x, z }) => ({ x, z })), 'deeper than the room: all of it');
  assert.deepEqual(m.slopeArea(rect, { wall: 'nope', run: 100 }), []);
  // the L's right wall (x = 180) with 50 cm: the strip from x = 130 to 180, z −135 … 25
  assert.deepEqual(m.slopeArea(L, { wall: 'right', run: 50 }),
    [{ x: 130, z: -135 }, { x: 180, z: -135 }, { x: 180, z: 25 }, { x: 130, z: 25 }]);
});

test('wallReach: from a wall\'s middle straight in to the nearest wall', () => {
  const rect = m.rectOutline(360, 270);
  assert.equal(m.wallReach(rect, 'back'), 270);
  assert.equal(m.wallReach(rect, 'right'), 360);
  const L = m.templateOutline('l', { x0: -180, x1: 180, z0: -135, z1: 135 }).outline;
  // the L's back wall middle (x = 0) runs into the notch's wall at z = 25 (cw = 140: x 40…180 cut, so x = 0 is not cut)
  assert.equal(m.wallReach(L, 'back'), 270);
  assert.equal(m.wallReach(L, 'right'), 360 - 0, 'the right wall (x 180, z −135…25) sees across to the left wall');
  assert.equal(m.wallReach(rect, 'nope'), 0);
  assert.equal(m.wallReach([], 'back'), 0);
});

test('moveWall: a wall moves straight in or out, its neighbours keep their directions', () => {
  const rect = m.rectOutline(360, 270);
  // the back wall 20 cm in: its corners slide along the side walls
  const r = m.moveWall(rect, 'back', 20);
  assert.deepEqual(r.map((p) => [p.id, p.x, p.z]), [['back', -180, -115], ['right', 180, -115], ['front', 180, 135], ['left', -180, 135]]);
  // out by 30
  assert.deepEqual(m.moveWall(rect, 'right', -30).map((p) => [p.x, p.z]), [[-180, -135], [210, -135], [210, 135], [-180, 135]]);
  // a slanted neighbour keeps its direction: the corner slides along it
  const trap = [{ id: 'a', x: -180, z: -135 }, { id: 'b', x: 180, z: -135 }, { id: 'c', x: 100, z: 135 }, { id: 'd', x: -180, z: 135 }];
  const t = m.moveWall(trap, 'a', 27); // corner a slides along d→a, corner b along b→c
  assert.equal(t[0].z, -108);
  assert.equal(t[1].z, -108);
  assert.ok(Math.abs(t[1].x - (180 - 80 * 27 / 270)) < 1e-9, String(t[1].x));
  assert.equal(t[0].x, -180);
  // an unknown wall or a bad offset: the same outline
  assert.equal(m.moveWall(rect, 'nope', 10), rect);
  assert.equal(m.moveWall(rect, 'back', NaN), rect);
  // an L's notch wall moved: only its two corners move
  const L = m.templateOutline('l', { x0: -180, x1: 180, z0: -135, z1: 135 }).outline;
  const k = 2;
  const moved = m.moveWall(L, L[k].id, 10);
  assert.deepEqual(moved.map((p, i) => (i === k || i === k + 1 ? null : [p.x, p.z])), L.map((p, i) => (i === k || i === k + 1 ? null : [p.x, p.z])));
});
