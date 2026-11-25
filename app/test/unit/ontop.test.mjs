// Furniture resting on another piece's top board: the support relation, top geometry, placement rules, labels.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as m from '../../js/model.js';

const R = 'sample-room';
const ROOM = { id: R, width: 360, depth: 270, height: 240 };
const chest = { id: 'f-chest', roomId: R, type: 'chest', name: 'タンス', x: 45, z: -112.5, rotation: 0, width: 90, depth: 45, height: 110 };
const desk = { id: 'f-desk', roomId: R, type: 'desk', name: 'デスク', x: 150, z: 40, rotation: 270, width: 120, depth: 60, height: 72 };
const bed = { id: 'f-bed', roomId: R, type: 'bed', name: 'ベッド', x: -82.5, z: 87.5, rotation: 180, width: 195, depth: 95, height: 45 };
const closet = { id: 'f-closet', roomId: R, type: 'closet', name: '押し入れ', x: -140, z: -50, rotation: 90, width: 170, depth: 80, height: 240 };
const shelf = { id: 'f-bookshelf', roomId: R, type: 'bookshelf', name: '本棚', x: -55, z: -120, rotation: 0, width: 80, depth: 30, height: 180 };
const caseRows = { rows: [{ h: 1, cells: [{ id: 'cs1', kind: 'drawer', w: 1 }] }, { h: 1, cells: [{ id: 'cs2', kind: 'drawer', w: 1 }] }] };
const box = { id: 'f-case', roomId: R, type: 'custom', name: '小物ケース', x: 60, z: -105, rotation: 0, width: 30, depth: 25, height: 20, restsOn: 'f-chest', layout: caseRows };
const all = [chest, desk, bed, closet, shelf, box];
const byId = new Map(all.map((f) => [f.id, f]));

test('preset flags', () => {
  assert.equal(m.holdsOnTop('bed'), false);
  assert.equal(m.holdsOnTop('chest'), true);
  assert.equal(m.holdsOnTop('nope'), true);
  assert.equal(m.placesOnTop('chest'), false);
  assert.equal(m.holdsOnTop('t', { t: { holdsOnTop: false } }), false);
  assert.equal(m.placesOnTop('t', { t: { placeOnTop: true } }), true);
});

test('supportOf / surfaceOf / effectiveY', () => {
  assert.equal(m.supportOf(box, byId), chest);
  assert.equal(m.effectiveY(box, byId), 110);
  assert.equal(m.surfaceOf(box, byId), 'f-chest');
  assert.equal(m.supportOf(box, all), chest, 'byId may be an array');
  assert.equal(m.supportOf(box, Object.fromEntries(byId)), chest, '…or an id-keyed object');
  const keyed = Object.fromEntries(all.map(({ id, ...f }) => [id, f])); // as stored: the key is the id
  assert.equal(m.supportOf(box, keyed), keyed['f-chest'], '…whose records need not repeat their id');
  assert.equal(m.effectiveY(box, keyed), 110);
  assert.equal(m.supportOf(chest, byId), null);
  assert.equal(m.effectiveY(chest, byId), 0);
  assert.equal(m.surfaceOf(chest, byId), null);
  const dangling = { ...box, restsOn: 'gone' };
  assert.equal(m.supportOf(dangling, byId), null, 'a deleted support');
  assert.equal(m.effectiveY(dangling, byId), 0);
  assert.equal(m.supportOf({ ...box, roomId: 'other' }, byId), null, 'a support in another room');
  const stacked = new Map(byId).set('f-bookshelf', { ...shelf, restsOn: 'f-chest' });
  assert.equal(m.supportOf({ ...box, restsOn: 'f-bookshelf' }, stacked), null, 'no stacks');
  const hung = new Map(byId).set('f-chest', { ...chest, y: 50 });
  assert.equal(m.supportOf(box, hung), null, 'a support off the floor holds nothing');
  const self = { ...box, id: 'x', restsOn: 'x' };
  assert.equal(m.supportOf(self, new Map(byId).set('x', self)), null, 'nothing rests on itself');
  assert.equal(m.effectiveY({ id: 'w', y: 180 }, byId), 180);
  assert.equal(m.effectiveY({ id: 'w', y: -5 }, byId), 0);
  // The タンス moved away without it (another device, a write that failed): the box is not over the top any more.
  const away = new Map(byId).set('f-chest', { ...chest, x: -100 });
  assert.equal(m.supportOf(box, away), null, 'a support moved away from under it');
  assert.equal(m.effectiveY(box, away), 0);
  const edge = { ...box, x: 85 }; // x 70…100 on a top that ends at 90: it overhangs, its centre is on the top
  assert.equal(m.supportOf(edge, byId), chest, 'overhanging, with its centre over the top');
});

test('childrenOf', () => {
  assert.deepEqual(m.childrenOf(chest, all), [box]);
  assert.deepEqual(m.childrenOf(desk, all), []);
  const elsewhere = { ...box, id: 'f-far', roomId: 'other' };
  assert.deepEqual(m.childrenOf(chest, [...all, elsewhere]), [box], 'a record of another room is not listed');
  assert.deepEqual(m.childrenOf({ ...chest, x: -100 }, all), [], 'a box the タンス was moved away from');
  const onShelf = { ...box, id: 'f-b2', restsOn: 'f-bookshelf', x: -55, z: -120 };
  assert.deepEqual(m.childrenOf(shelf, [...all, onShelf]), [onShelf]);
  assert.deepEqual(m.childrenOf({ ...shelf, restsOn: 'f-chest' }, [...all, onShelf]), [], 'a support resting on something holds nothing');
});

test('canHold', () => {
  assert.equal(m.canHold(chest, ROOM), true);
  assert.equal(m.canHold(bed, ROOM), false);
  assert.equal(m.canHold(closet, ROOM), false, 'no headroom');
  assert.equal(m.canHold(closet), true, 'without a room there is no ceiling to check');
  assert.equal(m.canHold(shelf, ROOM), true);
  assert.equal(m.canHold(box, ROOM), false, 'a resting piece holds nothing');
  assert.equal(m.canHold({ ...chest, y: 50 }, ROOM), false);
  assert.equal(m.canHold(chest, { ...ROOM, height: 114 }), false);
  assert.equal(m.canHold(chest, { ...ROOM, height: 115 }), true);
});

test('top geometry on a straight top', () => {
  assert.equal(m.fitsOnTop(box, chest), true);
  assert.equal(m.fitsOnTop({ ...box, width: 95 }, chest), false);
  const long = { ...box, width: 50, depth: 20, rotation: 90 };
  assert.equal(m.fitsOnTop(long, chest), false, 'turned across the top');
  assert.equal(m.fitsOnTop(long, { ...chest, rotation: 90 }), true, 'turned with the top');
  assert.deepEqual(m.clampOnTop(box, chest, 200, 0), { x: 75, z: -102.5 });
  assert.deepEqual(m.clampOnTop(box, chest, 60, -105), { x: 60, z: -105 });
  assert.equal(m.pointOnTop(chest, 45, -112.5), true);
  assert.equal(m.pointOnTop(chest, 45, -80), false);
});

test('top geometry on a turned top (desk at 270°)', () => {
  const b2 = { ...box, width: 30, depth: 20, rotation: 270 };
  assert.equal(m.fitsOnTop(b2, desk), true);
  const p = m.clampOnTop(b2, desk, 500, 500);
  assert.deepEqual(p, { x: 170, z: 85 });
  assert.equal(m.pointOnTop(desk, 170, 85), true);
  assert.deepEqual(m.toLocal(desk, 170, 85), { lx: 45, lz: -20 });
  const fp = m.footprint({ ...b2, ...p });
  for (const [x, z] of [[fp.x0, fp.z0], [fp.x0, fp.z1], [fp.x1, fp.z0], [fp.x1, fp.z1]]) {
    assert.equal(m.pointOnTop(desk, x, z), true, `corner ${x}, ${z} stays on the top`);
  }
});

test('findSpotOnTop', () => {
  const probe = { width: 30, depth: 25, height: 10, rotation: 0 };
  assert.deepEqual(m.findSpotOnTop(all, chest, probe, { x: 60, z: -105 }), { x: 30, z: -105 });
  const cover = { id: 'w', roomId: R, restsOn: 'f-chest', x: 45, z: -112.5, rotation: 0, width: 90, depth: 45, height: 5 };
  assert.equal(m.findSpotOnTop([...all, cover], chest, probe, { x: 60, z: -105 }), null, 'the top is full');
  assert.equal(m.findSpotOnTop(all, chest, { width: 95, depth: 10, height: 5, rotation: 0 }), null, 'too big for the top');
  assert.deepEqual(m.findSpotOnTop(all, chest, box, { x: 60, z: -105 }), { x: 60, z: -105 }, 'the piece is not its own obstacle');
});

test('placementProblem', () => {
  assert.equal(m.placementProblem(box, bed, ROOM, all), '「ベッド」の上には置けません。');
  assert.equal(m.placementProblem({ ...box, width: 95 }, chest, ROOM, all),
    '「小物ケース」は「タンス」の天板（幅90cm・奥行き45cm）からはみ出すため、載せられません。');
  assert.equal(m.placementProblem({ ...box, height: 140 }, chest, ROOM, all),
    '「タンス」の上に置くと天井（高さ240cm）にぶつかるため、載せられません。');
  assert.equal(m.placementProblem(box, closet, ROOM, all), '「押し入れ」の上に置くと天井（高さ240cm）にぶつかるため、載せられません。');
  assert.equal(m.placementProblem(chest, desk, ROOM, all), '「タンス」の上に箱などが載っているため、ほかの家具の上には置けません。');
  assert.equal(m.placementProblem(box, null, ROOM, all), '置き場所の家具が見つかりませんでした。');
  assert.equal(m.placementProblem(box, box, ROOM, all), '置き場所の家具が見つかりませんでした。');
  assert.equal(m.placementProblem(box, chest, ROOM, all), null);
  // Two pages at once: one put the 小物ケース onto the カラーボックス while the other put the カラーボックス onto the デスク.
  const cbox = { id: 'f-colorbox', roomId: R, type: 'colorbox', name: 'カラーボックス', x: 150, z: 40, rotation: 270, width: 42, depth: 29, height: 88, restsOn: 'f-desk' };
  const left = { ...box, restsOn: 'f-colorbox', x: 165.5, z: -49, rotation: 270 };
  const raced = [chest, desk, bed, closet, shelf, cbox, left];
  assert.equal(m.placementProblem(cbox, desk, ROOM, raced), null, 'a box that only names it does not keep it off the デスク');
  const down = { ...cbox, restsOn: null, x: 105 };
  assert.equal(m.supportOf(left, [...raced.filter((f) => f !== cbox), down]), null, 'back on the floor elsewhere, it does not lift that box');
});

test('carryChildren', () => {
  assert.deepEqual(m.carryChildren(chest, { x: -5, z: -112.5 }, [box]), [{ id: 'f-case', x: 10, z: -105, rotation: 0 }]);
  assert.deepEqual(m.carryChildren(chest, { x: -150, z: 0, rotation: 90 }, [box]), [{ id: 'f-case', x: -142.5, z: -15, rotation: 90 }]);
});

test('conflicts', () => {
  assert.equal(m.overlaps(box, chest), true);
  assert.equal(m.conflicts(box, chest, byId), false, 'footprints overlap, different surfaces');
  const box2 = { ...box, id: 'f-case2', x: 50 };
  assert.equal(m.conflicts(box, box2, byId), true, 'two boxes overlapping on one top');
  const floor = { id: 'f-floor', roomId: R, type: 'custom', x: 45, z: -100, rotation: 0, width: 40, depth: 40, height: 50 };
  assert.equal(m.conflicts(floor, chest, byId), true);
  assert.equal(m.overlaps(floor, box), true);
  assert.equal(m.conflicts(floor, box, byId), false);
});

test('findFreeSpot ignores pieces resting on others', () => {
  const probe = { width: 40, depth: 40, rotation: 0 };
  assert.deepEqual(m.findFreeSpot(all, ROOM, probe), m.findFreeSpot(all.filter((f) => f !== box), ROOM, probe));
  assert.deepEqual(m.findFreeSpot(all, ROOM, chest, { x: 45, z: -112.5 }), { x: 45, z: -112.5 },
    'a support is not pushed off its own spot by the box on it');
});

test('labels and order', () => {
  assert.equal(m.furnitureTitle(box, byId), '小物ケース（タンスの上）');
  assert.equal(m.furnitureTitle(chest, byId), 'タンス');
  assert.equal(m.locationLabel(box, 'cs2', byId), 'タンスの上 › 小物ケース › 2段目');
  assert.equal(m.locationLabel(box, 'cs2'), '小物ケース › 2段目');
  assert.equal(m.locationLabel(null, 'cs2', byId), '場所が未設定');
  assert.deepEqual(m.orderBySupport([box, desk, chest], byId).map((f) => f.id), ['f-desk', 'f-chest', 'f-case']);
  const dangling = { ...box, restsOn: 'gone' };
  assert.deepEqual(m.orderBySupport([dangling, desk, chest], byId).map((f) => f.id), ['f-case', 'f-desk', 'f-chest']);
  assert.equal(m.furnitureTitle(dangling, byId), '小物ケース');
  assert.equal(m.locationLabel(dangling, 'cs2', byId), '小物ケース › 2段目');
  const away = new Map(byId).set('f-chest', { ...chest, x: -100 });
  assert.equal(m.furnitureTitle(box, away), '小物ケース', 'left behind by its support');
  assert.equal(m.locationLabel(box, 'cs2', away), '小物ケース › 2段目');
  assert.deepEqual(m.orderBySupport([box, desk, away.get('f-chest')], away).map((f) => f.id), ['f-case', 'f-desk', 'f-chest']);
});

test('normalizeRecord keeps restsOn and y clean', () => {
  const norm = (data) => {
    const f = m.normalizeRecord('furniture', data);
    return [f.restsOn, f.y];
  };
  assert.deepEqual(norm({ restsOn: 'f-chest', y: '12' }), ['f-chest', 12]);
  assert.deepEqual(norm({ restsOn: '', y: -3 }), [null, 0]);
  assert.deepEqual(norm({}), [null, 0]);
  assert.equal(m.normalizeRecord('furniture', { y: 9999 }).y, 500);
});
