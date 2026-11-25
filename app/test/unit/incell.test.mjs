// Furniture standing in a compartment of another piece (restsIn): the cells that hold boxes, the space in a cell, fit,
// spots, the rest check, children, place keys, refusals, labels, search and normalising.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as m from '../../js/model.js';

const sample = JSON.parse(readFileSync(new URL('../fixtures/sample.json', import.meta.url), 'utf8'));
const withIds = (obj) => Object.entries(obj).map(([id, v]) => ({ ...v, id }));
const R = 'sample-room';
const ROOM = { ...sample.rooms[R], id: R };
const BASE = withIds(sample.furniture);
const ITEMS = withIds(sample.items);
const piece = (id) => BASE.find((f) => f.id === id);
const closet = piece('f-closet');      // (−140, −50) at 90°, 170×80×240, slide cells cl1 天袋 / cl2 上段 / cl3 下段
const shelf = piece('f-bookshelf');    // (−55, −120) at 0°, shelves bs1–bs5
const cbox = piece('f-colorbox');      // (165.5, −49) at 270°, shelves cb1–cb3
const chest = piece('f-chest');
const desk = piece('f-desk');
const bed = piece('f-bed');
const drawers = (...ids) => ({ rows: ids.map((id) => ({ h: 1, cells: [{ id, kind: 'drawer', w: 1 }] })) });
const dcase = {
  id: 'f-dcase', roomId: R, type: 'drawercase', name: '引き出しケース', x: -122.5, z: -9.5, rotation: 90,
  width: 26, depth: 35, height: 30, restsOn: 'f-closet', restsIn: 'cl3', layout: drawers('dc1', 'dc2', 'dc3'),
};
const DC = { roomId: R, type: 'drawercase', width: 26, depth: 35, height: 30, rotation: 90 }; // another one, not placed yet
const basket = {
  id: 'f-basket', roomId: R, type: 'basket', name: 'ふた付きのかご', width: 38, depth: 27, height: 24,
  layout: { rows: [{ h: 1, cells: [{ id: 'bk1', kind: 'lid', w: 1, label: 'かごの中' }] }] },
};
// The 小物ケース of test/browser.mjs sampleWithCase, on the タンス.
const caseBox = {
  id: 'f-case', roomId: R, type: 'custom', name: '小物ケース', x: 60, z: -105, rotation: 0, width: 30, depth: 25, height: 20,
  restsOn: 'f-chest', layout: drawers('cs1', 'cs2'),
};
const all = [...BASE, dcase];
const cellOf = (f, id) => m.findCell(f, id);

// Numbers to 1e-6, at any depth.
function near(actual, expected, msg = '') {
  if (typeof expected === 'number') {
    assert.ok(typeof actual === 'number' && Math.abs(actual - expected) <= 1e-6, `${msg} ${actual} ≉ ${expected}`);
  } else if (expected && typeof expected === 'object') {
    assert.ok(actual && typeof actual === 'object', `${msg}: ${JSON.stringify(actual)}`);
    assert.deepEqual(Object.keys(actual).sort(), Object.keys(expected).sort(), `${msg}: keys`);
    for (const k of Object.keys(expected)) near(actual[k], expected[k], `${msg}.${k}`);
  } else {
    assert.equal(actual, expected, msg);
  }
}

test('holdingCells: shelves, doors, slides and hanger cells of a piece standing on the floor', () => {
  const ids = (f) => m.holdingCells(f).map((c) => c.id);
  const labels = (type) => m.holdingCells(m.createFurniture(type)).map((c) => c.label);
  assert.deepEqual(ids(closet), ['cl1', 'cl2', 'cl3']);
  assert.deepEqual(ids(shelf), ['bs1', 'bs2', 'bs3', 'bs4', 'bs5']);
  assert.deepEqual(ids(cbox), ['cb1', 'cb2', 'cb3']);
  for (const f of [chest, desk, bed]) assert.deepEqual(ids(f), [], f.name);
  assert.deepEqual(labels('hangerrack'), ['下の棚'], 'not the ハンガー cell: it has no floor');
  assert.deepEqual(labels('steelrack'), ['1段目', '2段目', '3段目', '4段目', '5段目']);
  assert.deepEqual(labels('slatbed'), ['ベッド下']);
  assert.deepEqual(labels('loftbed'), ['ベッド下']);
  assert.deepEqual(labels('studydesk'), ['上棚・左', '上棚・右']);
  assert.deepEqual(labels('rackdesk'), ['右ラック・1段目', '右ラック・2段目', '右ラック・3段目', '右ラック・4段目']);
  assert.deepEqual(labels('ldesk'), ['左袖・1段目', '左袖・2段目', 'L字側・1段目', 'L字側・2段目']);
  assert.deepEqual(labels('cabinet'), ['1段目・左', '1段目・右', '3段目']);
  for (const type of ['lidbox', 'basket', 'drawercase', 'clothcase', 'longcase', 'lettercase', 'openbox', 'filebox']) {
    assert.deepEqual(labels(type), [], type);
  }
  const openCase = m.createFurniture('drawercase', { layout: { rows: [{ h: 1, cells: [{ id: 'o1', kind: 'shelf', w: 1 }] }] } });
  assert.deepEqual(m.holdingCells(openCase), [], 'nothing goes into a box, even an open one');
  assert.deepEqual(ids({ ...closet, restsOn: 'f-bed' }), [], 'a piece resting on another holds nothing');
  assert.deepEqual(ids({ ...closet, y: 30 }), [], 'nor one above the floor');
  assert.equal(m.holdsInCell(closet, cellOf(closet, 'cl3')), true);
  assert.equal(m.holdsInCell(chest, cellOf(chest, 'ch2')), false, 'a drawer');
  assert.equal(m.holdsInCell(closet, null), false);
});

test('cellSpace: the room a box has in a cell, in the support\'s frame', () => {
  near(m.cellSpace(closet, cellOf(closet, 'cl3')), { x0: -81, x1: 81, z0: -39, z1: 35, y0: 4, height: 85.12 }, '下段, 5 cm kept for the slide');
  const cl1 = m.cellSpace(closet, cellOf(closet, 'cl1'));
  near([cl1.y0, cl1.height], [191.2, 44.8], '天袋');
  near(m.cellSpace(closet, cellOf(closet, 'cl2')).height, 94.08, '上段');
  near(m.cellSpace(shelf, cellOf(shelf, 'bs5')), { x0: -38.2, x1: 38.2, z0: -14.4, z1: 15, y0: 6, height: 33 }, '本棚 5段目');
  const cb1 = m.cellSpace(cbox, cellOf(cbox, 'cb1'));
  near([cb1.z0, cb1.z1, cb1.y0, cb1.height], [-14.2, 14.5, 59.666667, 26.833333], 'カラーボックス 1段目');
  const cabinet = m.createFurniture('cabinet');
  const door = m.computeCells(cabinet).find((c) => c.label === '1段目・左');
  const ds = m.cellSpace(cabinet, door);
  near([ds.z1, ds.height], [18, 37.125], 'キャビネット 1段目・左, 2 cm kept for the door');
  const robe = m.createFurniture('custom', {
    width: 80, depth: 50, height: 180,
    layout: { rows: [{ h: 2, cells: [{ id: 'hg', kind: 'hang', w: 1 }] }, { h: 1, cells: [{ id: 'sh', kind: 'shelf', w: 1 }] }] },
  });
  assert.deepEqual(m.holdingCells(robe).map((c) => c.id), ['hg', 'sh']);
  const hang = m.cellSpace(robe, cellOf(robe, 'hg'));
  near([hang.y0, hang.height], [62.6, 92.6], 'a hanger cell keeps 23 cm for the rail and the hangers');
  const rack = m.createFurniture('hangerrack');
  near(m.cellSpace(rack, m.holdingCells(rack)[0]), { x0: -52.5, x1: 52.5, z0: -24.7, z1: 25, y0: 9, height: 25.5 }, 'ハンガーラック 下の棚');
  const slat = m.createFurniture('slatbed');
  near(m.cellSpace(slat, m.holdingCells(slat)[0]), { x0: -94, x1: 94, z0: -48, z1: 49, y0: 0, height: 33 }, 'すのこベッド ベッド下');
});

test('fitsInCell: width and depth turned with the support, and height', () => {
  assert.equal(m.fitsInCell(dcase, closet, cellOf(closet, 'cl3')), true);
  assert.equal(m.fitsInCell(dcase, closet, cellOf(closet, 'cl1')), true);
  assert.equal(m.fitsInCell({ ...dcase, height: 85 }, closet, cellOf(closet, 'cl3')), true);
  assert.equal(m.fitsInCell({ ...dcase, height: 86 }, closet, cellOf(closet, 'cl3')), false, 'taller than 85.12');
  assert.equal(m.fitsInCell({ ...dcase, rotation: 0 }, shelf, cellOf(shelf, 'bs5')), false, '35 cm deep in 29.4');
  assert.equal(m.fitsInCell({ ...basket, rotation: 270 }, cbox, cellOf(cbox, 'cb2')), true, 'turned like the カラーボックス');
  assert.equal(m.fitsInCell({ ...basket, rotation: 90 }, shelf, cellOf(shelf, 'bs5')), false, 'turned across the shelf');
});

test('findSpotInCell: the front of the cell (of the half a slide opens), else the nearest free spot', () => {
  const cl3 = cellOf(closet, 'cl3');
  assert.ok(m.toLocal(closet, 0, 0).lx < 0, 'the left half of the 押し入れ faces the room');
  for (const id of ['cl3', 'cl2', 'cl1']) near(m.findSpotInCell(BASE, closet, cellOf(closet, id), DC), { x: -122.5, z: -9.5 }, id);
  near(m.findSpotInCell(all, closet, cl3, DC), { x: -122.5, z: 17 }, 'a second one beside the first');
  near(m.findSpotInCell(all, closet, cl3, dcase, { x: dcase.x, z: dcase.z }), { x: -122.5, z: -9.5 }, 'not its own obstacle');
  near(m.findSpotInCell(BASE, cbox, cellOf(cbox, 'cb2'), { ...basket, rotation: 270 }), { x: 164.5, z: -49 }, 'カラーボックス 2段目');
  near(m.findSpotInCell(BASE, shelf, cellOf(shelf, 'bs5'), { ...basket, rotation: 0 }), { x: -55, z: -118.5 }, '本棚 5段目');
  assert.equal(m.findSpotInCell(BASE, shelf, cellOf(shelf, 'bs5'), { ...dcase, rotation: 0 }), null, 'too deep for the shelf');
  // Added one by one, each finds a spot until none is left: all of them in the cell, none overlapping.
  const list = [...all];
  let full = false;
  for (let k = 0; k < 40 && !full; k += 1) {
    const box = { ...DC, id: `d${k}`, restsOn: 'f-closet', restsIn: 'cl3' };
    const spot = m.findSpotInCell(list, closet, cl3, box);
    if (spot) list.push({ ...box, ...spot });
    else full = true;
  }
  const inside = m.cellChildrenOf(closet, 'cl3', list);
  assert.ok(full, 'the cell fills up');
  assert.equal(inside.length, list.length - BASE.length, 'every box stands in the cell');
  assert.ok(inside.length >= 6 && inside.length <= 12, `${inside.length} in the cell`);
  for (let i = 0; i < inside.length; i += 1) {
    near(m.clampInCell(inside[i], closet, cl3, inside[i].x, inside[i].z), { x: inside[i].x, z: inside[i].z }, `${inside[i].id} wholly inside`);
    for (let j = i + 1; j < inside.length; j += 1) assert.equal(m.overlaps(inside[i], inside[j]), false, `${inside[i].id} / ${inside[j].id}`);
  }
});

test('clampInCell keeps the box inside the cell of a turned support', () => {
  const cl3 = cellOf(closet, 'cl3');
  near(m.clampInCell(dcase, closet, cl3, 500, 500), { x: -122.5, z: 18 });
  near(m.clampInCell(dcase, closet, cl3, -500, -500), { x: -161.5, z: -118 });
  assert.deepEqual(m.clampInCell(dcase, closet, cl3, -122.5, -9.5), { x: -122.5, z: -9.5 }, 'already inside: as it was');
  near(m.clampInCell({ ...basket, rotation: 270 }, cbox, cellOf(cbox, 'cb2'), 0, 0), { x: 164.5, z: -48.5 });
  // Its corners stay inside the space (the slide's 5 cm included), turned or not.
  const space = m.cellSpace(closet, cl3);
  for (const turn of [90, 180]) {
    const f = { ...dcase, rotation: turn };
    for (const [x, z] of [[500, 500], [-500, -500], [500, -500], [-500, 500]]) {
      const fp = m.footprint({ ...f, ...m.clampInCell(f, closet, cl3, x, z) });
      for (const [cx, cz] of [[fp.x0, fp.z0], [fp.x0, fp.z1], [fp.x1, fp.z0], [fp.x1, fp.z1]]) {
        const { lx, lz } = m.toLocal(closet, cx, cz);
        assert.ok(lx >= space.x0 - 1e-6 && lx <= space.x1 + 1e-6 && lz >= space.z0 - 1e-6 && lz <= space.z1 + 1e-6,
          `${turn}° from (${x}, ${z}): corner ${lx}, ${lz}`);
      }
    }
  }
});

test('the rest check: in its cell, or on the floor when anything about it is off', () => {
  const byId = new Map(all.map((f) => [f.id, f]));
  assert.equal(m.supportOf(dcase, byId), closet);
  assert.equal(m.surfaceOf(dcase, byId), 'f-closet');
  assert.equal(m.cellOf(dcase, byId)?.id, 'cl3');
  near(m.effectiveY(dcase, byId), 4, 'on the floor of 下段');
  near(m.effectiveY({ ...dcase, restsIn: 'cl1' }, byId), 191.2, 'on the floor of 天袋');
  assert.equal(m.supportOf(dcase, all), closet, 'byId may be an array');
  assert.equal(m.cellOf(dcase, Object.fromEntries(byId))?.id, 'cl3', '…or an id-keyed object');
  assert.equal(m.cellOf(caseBox, new Map(byId).set('f-case', caseBox)), null, 'on a top: no cell');
  assert.equal(m.cellOf(closet, byId), null, 'on the floor: no cell');
  const rack = { ...m.createFurniture('hangerrack'), id: 'f-rack', roomId: R, x: 100, z: 60 };
  const withRack = new Map(byId).set('f-rack', rack);
  const [hang, low] = m.computeCells(rack);
  assert.equal(m.supportOf({ ...dcase, restsOn: 'f-rack', restsIn: low.id, x: 100, z: 60 }, withRack), rack, 'its 下の棚 holds it');
  const dangling = [
    ['a cell that is gone', { ...dcase, restsIn: 'zz' }, byId],
    ['a drawer', { ...dcase, restsOn: 'f-chest', restsIn: 'ch2', x: 45, z: -112.5 }, byId],
    ['a support resting on something', dcase, new Map(byId).set('f-closet', { ...closet, restsOn: 'f-bed' })],
    ['a support in another room', dcase, new Map(byId).set('f-closet', { ...closet, roomId: 'other' })],
    ['its centre outside the cell', { ...dcase, x: 0, z: 0 }, byId],
    ['a hanger rack\'s ハンガー cell', { ...dcase, restsOn: 'f-rack', restsIn: hang.id, x: 100, z: 60 }, withRack],
    ['restsIn without restsOn', { ...dcase, restsOn: null }, byId],
  ];
  for (const [label, f, lookup] of dangling) {
    assert.equal(m.supportOf(f, lookup), null, label);
    assert.equal(m.cellOf(f, lookup), null, label);
    assert.equal(m.effectiveY(f, lookup), 0, label);
  }
  assert.equal(m.supportOf({ ...dcase, restsIn: 'zz', x: -140, z: -50 }, byId), null, 'a dangling cell is not taken for the top');
});

test('childrenOf is topChildrenOf and cellChildrenOf together', () => {
  assert.deepEqual(m.childrenOf(closet, all), [dcase]);
  assert.deepEqual(m.topChildrenOf(closet, all), []);
  assert.deepEqual(m.cellChildrenOf(closet, 'cl3', all), [dcase]);
  assert.deepEqual(m.cellChildrenOf(closet, 'cl1', all), []);
  const withCase = [...all, caseBox];
  assert.deepEqual(m.topChildrenOf(chest, withCase), [caseBox]);
  assert.deepEqual(m.childrenOf(chest, withCase), [caseBox]);
  assert.deepEqual(m.cellChildrenOf(chest, 'ch2', withCase), []);
  assert.deepEqual(m.childrenOf(closet, [...BASE, { ...dcase, restsIn: 'zz' }]), [], 'a box whose cell is gone is not held');
});

test('placeKey and conflicts: the floor, a top and each cell are places of their own', () => {
  const list = [...all, caseBox];
  assert.equal(m.placeKey(chest, list), '');
  assert.equal(m.placeKey(caseBox, list), 'f-chest');
  assert.equal(m.placeKey(dcase, list), 'f-closet|cl3');
  assert.equal(m.placeKey({ ...dcase, restsIn: 'zz' }, list), '', 'dangling: the floor');
  const twin = { ...dcase, id: 'f-dcase2', z: dcase.z + 10 };
  assert.equal(m.conflicts(dcase, twin, [...list, twin]), true, 'two boxes overlapping in 下段');
  const above = { ...dcase, id: 'f-dcase3', restsIn: 'cl1' };
  assert.equal(m.conflicts(dcase, above, [...list, above]), false, 'the same x / z, one in 天袋');
  assert.equal(m.conflicts(dcase, closet, list), false, 'a box and the piece it is in');
  const floor = { id: 'f-floor', roomId: R, type: 'custom', x: dcase.x, z: dcase.z, rotation: 0, width: 40, depth: 40, height: 50 };
  assert.equal(m.conflicts(dcase, floor, [...list, floor]), false, 'a box in a cell and a piece on the floor');
  const inShelf = { ...basket, x: -55, z: -118.5, rotation: 0, restsOn: 'f-bookshelf', restsIn: 'bs5' };
  near(m.findSpotOnTop([...BASE, inShelf], shelf, { width: 38, depth: 27, height: 24, rotation: 0 }), { x: -55, z: -120 },
    'a top is free of what stands in the cells below it');
});

test('cellPlacementProblem: the first rule that fails', () => {
  const cl3 = cellOf(closet, 'cl3');
  const NO_PIECE = '置き場所の家具が見つかりませんでした。';
  assert.equal(m.cellPlacementProblem(dcase, null, cl3, all), NO_PIECE, 'no support');
  assert.equal(m.cellPlacementProblem(closet, closet, cl3, all), NO_PIECE, 'itself');
  assert.equal(m.cellPlacementProblem({ ...dcase, roomId: 'other' }, closet, cl3, all), NO_PIECE, 'another room');
  assert.equal(m.cellPlacementProblem(dcase, closet, null, all), '置き場所の段が見つかりませんでした。');
  assert.equal(m.cellPlacementProblem(dcase, chest, cellOf(chest, 'ch2'), all), '「タンス」の「2段目」には置けません。');
  assert.equal(m.cellPlacementProblem(dcase, { ...shelf, restsOn: 'f-chest' }, cellOf(shelf, 'bs5'), all),
    '「本棚」の「5段目」には置けません。', 'a support resting on another piece');
  assert.equal(m.cellPlacementProblem(closet, shelf, cellOf(shelf, 'bs1'), all),
    '「押し入れ」の上や中に箱などがあるため、ほかの家具の中には置けません。');
  assert.equal(m.cellPlacementProblem({ ...dcase, rotation: 0 }, shelf, cellOf(shelf, 'bs5'), all),
    '「引き出しケース」は「本棚」の「5段目」（幅76.4cm・奥行き29.4cm・高さ33cm）に入らないため、置けません。');
  assert.equal(m.cellPlacementProblem({ ...dcase, height: 86 }, closet, cl3, all),
    '「引き出しケース」は「押し入れ」の「下段」（幅162cm・奥行き74cm・高さ85.1cm）に入らないため、置けません。');
  assert.equal(m.cellPlacementProblem(dcase, closet, cl3, all), null);
});

test('placementProblem: a piece holding boxes in its cells goes onto no top', () => {
  const inShelf = { ...basket, x: -55, z: -118.5, rotation: 0, restsOn: 'f-bookshelf', restsIn: 'bs5' };
  const list = [...BASE, inShelf];
  assert.equal(m.placementProblem(shelf, chest, ROOM, list), '「本棚」の中に箱などが入っているため、ほかの家具の上には置けません。');
  const lidbox = { id: 'f-lid', roomId: R, type: 'lidbox', name: 'ふた付きの箱', x: -55, z: -120, rotation: 0, width: 40, depth: 30, height: 25, restsOn: 'f-bookshelf' };
  assert.equal(m.placementProblem(shelf, chest, ROOM, [...list, lidbox]), '「本棚」の上に箱などが載っているため、ほかの家具の上には置けません。');
});

test('a piece holding boxes is refused when the check turns it like the new support (as 置き場所 does)', () => {
  // The タンス (0°, made 80 cm high) with a ふた付きの箱 25 cm right of its centre: turned like the 押し入れ (90°) or the
  // デスク (270°), the box is off the turned copy's top, yet the タンス holds it.
  const low = { ...chest, height: 80 };
  const lid = { id: 'f-lid', roomId: R, type: 'lidbox', name: 'ふた付きの箱', x: 70, z: -112.5, rotation: 0, width: 40, depth: 30, height: 25, restsOn: 'f-chest' };
  const list = [...BASE.map((f) => (f.id === 'f-chest' ? low : f)), lid];
  assert.deepEqual(m.childrenOf(low, list), [lid]);
  assert.equal(m.cellPlacementProblem({ ...low, rotation: closet.rotation }, closet, cellOf(closet, 'cl3'), list),
    '「タンス」の上や中に箱などがあるため、ほかの家具の中には置けません。');
  assert.equal(m.placementProblem({ ...low, rotation: desk.rotation }, desk, ROOM, list),
    '「タンス」の上に箱などが載っているため、ほかの家具の上には置けません。');
  // A small rack (0°) with a box in its shelf 20 cm right of its centre, turned like the 押し入れ or the デスク.
  const rack = { id: 'f-rack', roomId: R, type: 'custom', name: '小さい棚', x: 100, z: 80, rotation: 0, width: 60, depth: 30, height: 40,
    layout: { rows: [{ h: 1, cells: [{ id: 'rk1', kind: 'shelf', w: 1 }] }] } };
  const inRack = { id: 'f-in', roomId: R, type: 'custom', name: '小箱', x: 120, z: 80, rotation: 0, width: 15, depth: 10, height: 10, restsOn: 'f-rack', restsIn: 'rk1' };
  const withRack = [...BASE, rack, inRack];
  assert.deepEqual(m.childrenOf(rack, withRack), [inRack]);
  assert.equal(m.cellPlacementProblem({ ...rack, rotation: closet.rotation }, closet, cellOf(closet, 'cl3'), withRack),
    '「小さい棚」の上や中に箱などがあるため、ほかの家具の中には置けません。');
  assert.equal(m.placementProblem({ ...rack, rotation: desk.rotation }, desk, ROOM, withRack),
    '「小さい棚」の中に箱などが入っているため、ほかの家具の上には置けません。');
});

test('titles, place labels and order', () => {
  const list = [...all, caseBox];
  const byId = new Map(list.map((f) => [f.id, f]));
  assert.equal(m.furnitureTitle(dcase, byId), '引き出しケース（押し入れの下段）');
  assert.equal(m.furnitureTitle(caseBox, byId), '小物ケース（タンスの上）');
  assert.equal(m.locationLabel(dcase, 'dc2', byId), '押し入れ › 下段 › 引き出しケース › 2段目');
  assert.equal(m.locationLabel(dcase, 'dc2'), '引き出しケース › 2段目');
  assert.equal(m.locationLabel(caseBox, 'cs2', byId), 'タンスの上 › 小物ケース › 2段目');
  const lost = { ...dcase, restsIn: 'zz' };
  assert.equal(m.furnitureTitle(lost, byId), '引き出しケース', 'dangling: its own name');
  assert.equal(m.locationLabel(lost, 'dc2', byId), '引き出しケース › 2段目');
  assert.deepEqual(m.orderBySupport(list, byId).map((f) => f.id),
    ['f-closet', 'f-dcase', 'f-bookshelf', 'f-chest', 'f-case', 'f-desk', 'f-colorbox', 'f-bed']);
});

test('searchItems finds what is in a box by the piece and the cell it stands in', () => {
  const thing = (id, furnitureId, cellId, name) => ({ id, roomId: R, furnitureId, cellId, name, note: '' });
  const items = [...ITEMS, thing('i-dc-1', 'f-dcase', 'dc1', 'マスク'), thing('i-dc-2', 'f-dcase', 'dc2', '使い捨てカイロ')];
  const byId = new Map(all.map((f) => [f.id, f]));
  const found = (q, list = items, lookup = byId) => m.searchItems(list, lookup, q).map((r) => [r.item.name, r.score]);
  const names = (hits) => hits.map(([n]) => n).sort();
  const oshiire = found('押し入れ');
  assert.deepEqual(names(oshiire), ['扇風機', 'ひな人形', '来客用の布団', '掃除機', '加湿器', 'マスク', '使い捨てカイロ'].sort());
  assert.deepEqual(oshiire.filter(([n]) => n === 'マスク' || n === '使い捨てカイロ').map(([, s]) => s), [40, 40]);
  const gedan = found('下段');
  assert.deepEqual(names(gedan), ['掃除機', '加湿器', 'マスク', '使い捨てカイロ'].sort());
  assert.ok(gedan.every(([, s]) => s === 25), JSON.stringify(gedan));
  assert.deepEqual(found('押し入れ カイロ').map(([n]) => n), ['使い捨てカイロ']);
  // A box on a top: the タンス's name finds what is in the 小物ケース too.
  const onTop = [...items, thing('i-case-1', 'f-case', 'cs1', 'ボタン電池'), thing('i-case-2', 'f-case', 'cs2', '予備の鍵')];
  const tansu = found('タンス', onTop, new Map(byId).set('f-case', caseBox));
  for (const name of ['ボタン電池', '予備の鍵']) assert.ok(tansu.some(([n, s]) => n === name && s === 40), `${name}: ${JSON.stringify(tansu)}`);
  // Dangling, the box is found by its own name only.
  const lost = new Map(byId).set('f-dcase', { ...dcase, restsIn: 'zz' });
  assert.deepEqual(names(found('押し入れ', items, lost)), ['扇風機', 'ひな人形', '来客用の布団', '掃除機', '加湿器'].sort());
});

test('normalizeRecord keeps restsIn only with a restsOn; templates leave it out', () => {
  const restsIn = (data) => m.normalizeRecord('furniture', data).restsIn;
  assert.equal(restsIn({ restsOn: 'f-closet', restsIn: 'cl3' }), 'cl3');
  assert.equal(restsIn({ restsIn: 'cl3' }), null, 'without restsOn');
  assert.equal(restsIn({ restsOn: '', restsIn: 'cl3' }), null, 'with an empty restsOn');
  assert.equal(restsIn({ restsOn: 'f-closet', restsIn: 5 }), null);
  assert.equal(restsIn({ restsOn: 'f-closet', restsIn: '' }), null);
  assert.equal(restsIn({ restsOn: 'f-closet' }), null, 'missing');
  assert.equal(restsIn({}), null);
  const t = m.templateFromFurniture(dcase);
  assert.equal('restsIn' in t, false);
  assert.equal('restsOn' in t, false);
});
