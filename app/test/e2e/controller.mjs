// Controller test: drives js/main.js through window.__shimai in the situations SPEC §12 cares about —
// edit flows (desktop), two pages sharing one database (phone + PC), read-only and "unknown" permissions,
// local mode, no photo uploads, injected failures, theme/layout changes, the scene callbacks, furniture
// resting on other furniture or standing in its compartments, and 使用中/貸し出し中 marks (with the store's backup
// helpers in a real page). It does not depend on the real UI or 3D scene. Exit code 1 on any failure.
//   node test/e2e/controller.mjs            all scenarios
//   node test/e2e/controller.mjs edit sync  only the named ones
import { launchApp, waitForReady, sleep, loadSample, sampleWithCase, sampleInCloset, sampleShaped, sampleSloped, TESTCASE } from '../browser.mjs';

let failures = 0;
function check(label, ok, detail) {
  if (ok) console.log(`  ✓ ${label}`);
  else {
    failures += 1;
    console.log(`  ✗ ${label}${detail === undefined ? '' : `  → ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`}`);
  }
}

// Page-side helpers (re-installed after every navigation by an init script).
function pageHelpers() {
  window.__t = {
    async png(w = 320, h = 240, color = '#2c4f86') {
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const g = c.getContext('2d');
      g.fillStyle = color;
      g.fillRect(0, 0, w, h);
      g.fillStyle = '#e8c35a';
      g.fillRect(w / 4, h / 4, w / 2, h / 2);
      const blob = await new Promise((resolve) => c.toBlob(resolve, 'image/png'));
      return new File([blob], 'photo.png', { type: 'image/png' });
    },
    async act(name, ...args) {
      try {
        const value = await window.__shimai.actions[name](...args);
        return { ok: true, value: value ?? null };
      } catch (e) {
        return { ok: false, code: e?.code ?? null, message: e?.message ?? String(e) };
      }
    },
    async save(fields, withPhoto = false) {
      return this.act('saveItem', withPhoto ? { ...fields, photoFile: await this.png() } : fields);
    },
    firstCell(furnitureId) {
      const f = window.__shimai.getState().furniture.find((x) => x.id === furnitureId);
      return f ? window.__shimai.model.storageCells(f)[0]?.id ?? null : null;
    },
    get state() { return window.__shimai.getState(); },
  };
}

async function open(options) {
  const app = await launchApp(options);
  await app.context.addInitScript(pageHelpers);
  await app.page.evaluate(pageHelpers);
  return app;
}

const act = (page, name, ...args) => page.evaluate(({ name, args }) => window.__t.act(name, ...args), { name, args });
const save = (page, fields, withPhoto) => page.evaluate(({ fields, withPhoto }) => window.__t.save(fields, withPhoto), { fields, withPhoto });
const sel = (page) => page.evaluate(() => window.__shimai.getState().selection);

async function until(page, fn, arg, timeout = 5000) {
  try {
    await page.waitForFunction(fn, arg, { timeout });
    return true;
  } catch {
    return false;
  }
}

async function finish(app, label = 'no console errors') {
  await sleep(100);
  check(label, app.consoleErrors.length === 0, app.consoleErrors);
  check('no requests to other hosts', app.blockedRequests.length === 0, app.blockedRequests);
  const concurrent = await app.page.evaluate(() => {
    const max = window.__mockClaude?.stats.maxConcurrent ?? {};
    return Object.entries(max).filter(([, n]) => n > 1);
  }).catch(() => []);
  check('never two writes at once to one document', concurrent.length === 0, concurrent);
}

// ------------------------------------------------------------------------------------- scenarios

async function navigation() {
  const app = await open({});
  const { page } = app;
  try {
    const dom = await page.evaluate(() => ({ ...document.getElementById('app').dataset, lang: document.documentElement.lang }));
    check('#app carries data-ready / data-mode / data-layout, <html lang="ja">',
      dom.ready === 'true' && dom.mode === 'view' && dom.layout === 'desktop' && dom.lang === 'ja', dom);

    await page.evaluate(() => window.__shimai.sceneCallbacks.onTap({ furnitureId: 'f-chest', cellId: 'ch2' }));
    let s = await sel(page);
    check('3D tap on タンス 2段目 selects the cell', s.furnitureId === 'f-chest' && s.cellId === 'ch2' && !s.itemId, s);
    await page.evaluate(() => window.__shimai.actions.back());
    s = await sel(page);
    check('back() → furniture', s.furnitureId === 'f-chest' && s.cellId === null, s);
    await page.evaluate(() => window.__shimai.actions.back());
    s = await sel(page);
    check('back() → overview', s.furnitureId === null, s);
    await page.evaluate(() => window.__shimai.sceneCallbacks.onTap({ furnitureId: 'f-desk', cellId: 'dkv1' }));
    s = await sel(page);
    check('a tap on the desk knee space (void) selects only the desk', s.furnitureId === 'f-desk' && s.cellId === null, s);
    await page.evaluate(() => window.__shimai.sceneCallbacks.onTapEmpty());
    s = await sel(page);
    check('tap on empty space → overview', s.furnitureId === null && s.cellId === null, s);

    await page.evaluate(() => window.__shimai.actions.selectItem('i-020'));
    s = await sel(page);
    check('selectItem opens its furniture and cell', s.furnitureId === 'f-desk' && s.cellId === 'dk2' && s.itemId === 'i-020', s);
    await page.evaluate(() => { window.__shimai.actions.back(); });
    s = await sel(page);
    check('back() from an item → its cell', s.cellId === 'dk2' && s.itemId === null, s);
    await page.evaluate(() => { window.__shimai.actions.selectFurniture(null); });
    check('selectFurniture(null) → overview', (await sel(page)).furnitureId === null);

    const search = await page.evaluate(() => {
      const a = window.__shimai.actions;
      const names = (q) => { a.setQuery(q); return window.__shimai.getState().searchResults.map((r) => r.item.name); };
      const out = {
        tan3: names('単3'),
        oshiire: names('押し入れ'),
        hankaku: names('ｼｬﾂ'),
        hits: (a.setQuery('はさみ'), window.__shimai.getState().searchHits),
      };
      a.clearQuery();
      out.cleared = window.__shimai.getState().searchResults.length;
      return out;
    });
    check('"単3" finds 乾電池（単3）', search.tan3[0] === '乾電池（単3）', search.tan3);
    check('"押し入れ" finds the 5 things inside it', search.oshiire.length === 5, search.oshiire);
    check('half-width "ｼｬﾂ" finds Tシャツ', search.hankaku.includes('Tシャツ'), search.hankaku);
    check('search hits point at デスク › センター引き出し', JSON.stringify(search.hits) === JSON.stringify([{ furnitureId: 'f-desk', cellId: 'dk1' }]), search.hits);
    check('clearQuery() empties the results', search.cleared === 0, search.cleared);

    await page.evaluate(() => { window.__shimai.actions.selectCell('f-chest', 'ch3'); window.__shimai.actions.setQuery('靴下'); });
    await page.evaluate(() => window.__shimai.actions.clearQuery());
    s = await sel(page);
    check('clearing a search returns to the screen before it', s.furnitureId === 'f-chest' && s.cellId === 'ch3', s);

    await page.evaluate(() => window.__shimai.actions.setMode('edit'));
    await page.evaluate(() => window.__shimai.sceneCallbacks.onTap({ furnitureId: 'f-bed', cellId: 'bd1' }));
    s = await sel(page);
    check('edit mode keeps the furniture, drops the cell, ignores view taps', s.furnitureId === 'f-chest' && s.cellId === null, s);
    await page.evaluate(() => window.__shimai.sceneCallbacks.onEditSelect('f-desk'));
    check('onEditSelect selects in edit mode', (await sel(page)).furnitureId === 'f-desk');
    await page.evaluate(() => window.__shimai.sceneCallbacks.onTapEmpty());
    check('tap on empty floor deselects in edit mode', (await sel(page)).furnitureId === null);
    await finish(app);
  } finally {
    await app.close();
  }
}

async function editing() {
  const app = await open({});
  const { page } = app;
  try {
    await page.evaluate(() => {
      const a = window.__shimai.actions;
      a.setQuery('はさみ');
      a.selectCell('f-chest', 'ch2');
      a.setMode('edit');
      a.setCameraPreset('top');
    });
    let st = await page.evaluate(() => { const s = window.__shimai.getState(); return { mode: s.mode, query: s.query, sel: s.selection, preset: s.cameraPreset }; });
    check('edit mode clears search and the cell, keeps the furniture', st.mode === 'edit' && st.query === '' && st.sel.furnitureId === 'f-chest' && st.sel.cellId === null, st);
    check('setCameraPreset("top")', st.preset === 'top', st.preset);

    const added = await act(page, 'addFurniture', 'bookshelf');
    const id = added.value;
    const info = await page.evaluate((fid) => {
      const s = window.__shimai.getState();
      const m = window.__shimai.model;
      const f = s.furniture.find((x) => x.id === fid);
      const fp = f && m.footprint(f);
      const others = s.roomFurniture.filter((x) => x.id !== fid);
      return {
        name: f?.name, roomId: f?.roomId, selected: s.selection.furnitureId === fid, count: s.roomFurniture.length,
        inside: !!fp && fp.x0 >= -s.room.width / 2 && fp.x1 <= s.room.width / 2 && fp.z0 >= -s.room.depth / 2 && fp.z1 <= s.room.depth / 2,
        overlapping: others.filter((o) => m.overlaps(o, f)).map((o) => o.name),
      };
    }, id);
    check('addFurniture("bookshelf") → "本棚 2", selected, in this room', added.ok && info.name === '本棚 2' && info.selected && info.roomId === 'sample-room' && info.count === 7, { added, info });
    check('…placed inside the room without overlapping', info.inside && info.overlapping.length === 0, info);

    const optimistic = await page.evaluate((fid) => {
      window.__pending = window.__shimai.actions.moveFurniture(fid, { x: 0.04, z: 0 });
      const f = window.__shimai.getState().furniture.find((x) => x.id === fid);
      return { x: f.x, z: f.z };
    }, id);
    check('moveFurniture shows the new position at once', optimistic.x === 0 && optimistic.z === 0, optimistic);
    const stored = await page.evaluate(async (fid) => {
      await window.__pending;
      const f = window.__shimai.store.getSnapshot().furniture.find((x) => x.id === fid);
      return { x: f?.x, z: f?.z };
    }, id);
    check('…and stores it', stored.x === 0 && stored.z === 0, stored);

    const burst = await page.evaluate(async (fid) => {
      const before = window.__mockClaude.stats.writes;
      const ps = [];
      for (let i = 1; i <= 10; i += 1) ps.push(window.__shimai.actions.moveFurniture(fid, { x: i * 3, z: 0 }));
      await Promise.all(ps);
      const s = window.__shimai.getState().furniture.find((x) => x.id === fid);
      const db = window.__shimai.store.getSnapshot().furniture.find((x) => x.id === fid);
      return { writes: window.__mockClaude.stats.writes - before, x: s.x, dbX: db.x };
    }, id);
    check('10 quick moves are coalesced into ≤ 2 writes and end at the last position', burst.writes <= 2 && burst.x === 30 && burst.dbX === 30, burst);

    await page.evaluate((fid) => window.__shimai.sceneCallbacks.onFurnitureDragEnd(fid, { x: -20, z: 15 }), id);
    check('a drag end from the scene moves it', await until(page, (fid) => {
      const f = window.__shimai.store.getSnapshot().furniture.find((x) => x.id === fid);
      return f && f.x === -20 && f.z === 15;
    }, id));

    let r = await act(page, 'updateFurniture', id, { width: '100' });
    const width = await page.evaluate((fid) => window.__shimai.getState().furniture.find((x) => x.id === fid).width, id);
    check('updateFurniture({width: "100"}) → 100 cm', r.ok && width === 100, { r, width });

    const before = await page.evaluate((fid) => window.__shimai.model.layoutCellIds(window.__shimai.getState().furniture.find((x) => x.id === fid).layout), id);
    r = await page.evaluate(async (fid) => {
      const s = window.__shimai.getState();
      const f = s.furniture.find((x) => x.id === fid);
      return window.__t.act('updateFurniture', fid, { layout: window.__shimai.model.setRowCount(f.layout, 6) });
    }, id);
    const rows = await page.evaluate((fid) => {
      const f = window.__shimai.getState().furniture.find((x) => x.id === fid);
      return { n: f.layout.rows.length, ids: window.__shimai.model.layoutCellIds(f.layout) };
    }, id);
    check('6 shelves, existing cell ids kept', r.ok && rows.n === 6 && before.every((c) => rows.ids.includes(c)) && rows.ids.length === 6, { r, rows, before });

    r = await act(page, 'rotateFurniture', id, 90);
    const rot = await page.evaluate((fid) => {
      const s = window.__shimai.getState();
      const f = s.furniture.find((x) => x.id === fid);
      const fp = window.__shimai.model.footprint(f);
      return { rotation: f.rotation, inside: fp.x0 >= -s.room.width / 2 && fp.x1 <= s.room.width / 2 && fp.z0 >= -s.room.depth / 2 && fp.z1 <= s.room.depth / 2 };
    }, id);
    check('rotateFurniture(+90) → 90°, still inside the room', r.ok && rot.rotation === 90 && rot.inside, { r, rot });
    r = await act(page, 'rotateFurniture', id, -180);
    check('rotateFurniture(−180) → 270°', r.ok && (await page.evaluate((fid) => window.__shimai.getState().furniture.find((x) => x.id === fid).rotation, id)) === 270, r);

    r = await act(page, 'updateFurniture', id, { width: 2 });
    check('width 2 cm is refused in Japanese', !r.ok && r.code === 'invalid' && r.message === '幅は5〜600cmの範囲で入力してください', r);
    r = await act(page, 'updateFurniture', id, { width: '' });
    check('an empty width is refused', !r.ok && r.message === '幅を数字で入力してください', r);
    r = await act(page, 'updateFurniture', id, { name: '   ' });
    check('a blank name is refused', !r.ok && r.message === '名前を入力してください', r);

    await page.reload();
    await waitForReady(page);
    const persisted = await page.evaluate((fid) => {
      const f = window.__shimai.getState().furniture.find((x) => x.id === fid);
      return f && { x: f.x, z: f.z, width: f.width, rows: f.layout.rows.length, rotation: f.rotation, mode: window.__shimai.getState().mode };
    }, id);
    check('after a reload: position, width, rows and rotation persisted', !!persisted && persisted.width === 100 && persisted.rows === 6 && persisted.rotation === 270 && Number.isFinite(persisted.x), persisted);
    check('…and the app opens in view mode', persisted?.mode === 'view', persisted?.mode);
    await page.evaluate(() => window.__shimai.actions.setMode('edit'));

    const dup = await act(page, 'duplicateFurniture', id);
    const dupInfo = await page.evaluate(({ src, copy }) => {
      const s = window.__shimai.getState();
      const m = window.__shimai.model;
      const a = s.furniture.find((x) => x.id === src);
      const b = s.furniture.find((x) => x.id === copy);
      const shared = m.layoutCellIds(b.layout).filter((c) => m.layoutCellIds(a.layout).includes(c));
      return { name: b.name, shared, sameSize: a.width === b.width && a.layout.rows.length === b.layout.rows.length, selected: s.selection.furnitureId === copy };
    }, { src: id, copy: dup.value });
    check('duplicateFurniture → "本棚 3" with fresh cell ids, selected', dup.ok && dupInfo.name === '本棚 3' && dupInfo.shared.length === 0 && dupInfo.sameSize && dupInfo.selected, dupInfo);
    const id2 = dup.value;

    const cellA = await page.evaluate((fid) => window.__t.firstCell(fid), id);
    const cellB = await page.evaluate((fid) => window.__t.firstCell(fid), id2);
    const itemA = await save(page, { name: 'テスト本', furnitureId: id, cellId: cellA });
    const itemB = await save(page, { name: 'テストの箱', furnitureId: id2, cellId: cellB });
    check('items saved into the new shelves', itemA.ok && itemB.ok, { itemA, itemB });

    r = await act(page, 'deleteFurniture', id, { withItems: true });
    const afterA = await page.evaluate(({ fid, iid }) => {
      const s = window.__shimai.getState();
      return { furniture: s.furniture.some((x) => x.id === fid), item: s.items.some((x) => x.id === iid) };
    }, { fid: id, iid: itemA.value });
    check('deleteFurniture(withItems) removes the furniture and its things', r.ok && !afterA.furniture && !afterA.item, { r, afterA });

    r = await act(page, 'deleteFurniture', id2, { withItems: false });
    const afterB = await page.evaluate(({ iid }) => {
      const s = window.__shimai.getState();
      const it = s.items.find((x) => x.id === iid);
      const byId = new Map(s.furniture.map((f) => [f.id, f]));
      return {
        exists: !!it, orphan: !!it && window.__shimai.model.isOrphan(it, byId), listedHere: s.roomItems.some((x) => x.id === iid),
        selection: s.selection,
      };
    }, { iid: itemB.value });
    check('deleteFurniture(withItems: false) keeps its things as 場所が未設定', r.ok && afterB.exists && afterB.orphan && afterB.listedHere, afterB);
    check('…and clears the selection of the deleted furniture', afterB.selection.furnitureId === null, afterB.selection);

    r = await act(page, 'moveItem', itemB.value, 'f-chest', 'ch2');
    const moved = await page.evaluate((iid) => window.__shimai.getState().items.find((x) => x.id === iid), itemB.value);
    check('moveItem rescues an orphan into タンス › 2段目', r.ok && moved.furnitureId === 'f-chest' && moved.cellId === 'ch2' && moved.roomId === 'sample-room', moved);
    r = await act(page, 'moveItem', itemB.value, 'f-desk', 'dkv1');
    check('moveItem into a void cell is refused', !r.ok && r.code === 'invalid', r);
    r = await act(page, 'deleteItem', itemB.value);
    check('deleteItem', r.ok && !(await page.evaluate((iid) => window.__shimai.getState().items.some((x) => x.id === iid), itemB.value)), r);

    r = await act(page, 'updateRoom', 'sample-room', { width: 10 });
    check('a 10 cm room width is refused', !r.ok && r.message === '横幅は50〜2000cmの範囲で入力してください', r);
    r = await act(page, 'updateRoom', 'sample-room', { width: '200', name: ' 六畳の部屋 ' });
    const shrunk = await page.evaluate(() => {
      const s = window.__shimai.getState();
      const m = window.__shimai.model;
      const out = s.roomFurniture.filter((f) => { const fp = m.footprint(f); return fp.x0 < -100.001 || fp.x1 > 100.001; }).map((f) => f.name);
      return { width: s.room.width, name: s.room.name, out };
    });
    check('a narrower room pulls every piece inside it', r.ok && shrunk.width === 200 && shrunk.out.length === 0, { r, shrunk });
    check('room names are trimmed', shrunk.name === '六畳の部屋', shrunk.name);
    check('…and the clamped positions are stored', await until(page, () => {
      const s = window.__shimai.getState();
      const db = window.__shimai.store.getSnapshot().furniture;
      return s.roomFurniture.every((f) => { const d = db.find((x) => x.id === f.id); return d && d.x === f.x && d.z === f.z; });
    }));

    const r1 = await act(page, 'addRoom');
    let rooms = await page.evaluate(() => { const s = window.__shimai.getState(); return { roomId: s.roomId, name: s.room?.name, n: s.rooms.length, furniture: s.roomFurniture.length, sel: s.selection }; });
    check('addRoom() → "わたしの部屋", switched to it, empty', r1.ok && rooms.roomId === r1.value && rooms.name === 'わたしの部屋' && rooms.furniture === 0 && rooms.n === 2, { r1, rooms });
    const r2 = await act(page, 'addRoom');
    const r3 = await act(page, 'addRoom', { name: '寝室', width: '400' });
    rooms = await page.evaluate(() => window.__shimai.getState().rooms.map((x) => [x.name, x.width, x.order]));
    check('room names stay unique; given names and sizes are used', r2.ok && r3.ok && JSON.stringify(rooms) === JSON.stringify([['六畳の部屋', 200, 0], ['わたしの部屋', 360, 1], ['わたしの部屋 2', 360, 2], ['寝室', 400, 3]]), rooms);

    // r3 (寝室) is current: furnish it, then find its thing from the sample room.
    const fz = await act(page, 'addFurniture', 'chest');
    const cz = await page.evaluate((fid) => window.__t.firstCell(fid), fz.value);
    const iz = await save(page, { name: '寝室の毛布', furnitureId: fz.value, cellId: cz });
    await page.evaluate(() => window.__shimai.actions.switchRoom('sample-room'));
    const cross = await page.evaluate((iid) => {
      const a = window.__shimai.actions;
      a.setQuery('毛布');
      const s1 = window.__shimai.getState();
      const out = { results: s1.searchResults.map((x) => x.item.id), hits: s1.searchHits.length, mode: s1.mode };
      a.revealItem(iid);
      const s2 = window.__shimai.getState();
      return { ...out, roomId: s2.roomId, mode2: s2.mode, sel: s2.selection };
    }, iz.value);
    check('search covers every room (no 3D hits in this one)', fz.ok && iz.ok && cross.results.includes(iz.value) && cross.hits === 0, cross);
    check('revealItem switches to its room and view mode', cross.roomId === r3.value && cross.mode2 === 'view'
      && cross.sel.furnitureId === fz.value && cross.sel.cellId === cz && cross.sel.itemId === iz.value, cross);
    await page.evaluate(() => { window.__shimai.actions.clearQuery(); window.__shimai.actions.setMode('edit'); });

    await page.evaluate(() => window.__shimai.actions.switchRoom('sample-room'));
    r = await act(page, 'deleteRoom', r1.value);
    check('deleteRoom of another room', r.ok && (await page.evaluate(() => window.__shimai.getState().roomId)) === 'sample-room', r);
    await page.evaluate((rid) => window.__shimai.actions.switchRoom(rid), r2.value);
    r = await act(page, 'deleteRoom', r2.value);
    check('deleting the current room switches to the first room', r.ok && (await page.evaluate(() => window.__shimai.getState().roomId)) === 'sample-room', r);
    r = await act(page, 'deleteRoom', r3.value);
    const r3Left = await page.evaluate(({ fid, iid }) => {
      const s = window.__shimai.getState();
      return { furniture: s.furniture.some((f) => f.id === fid), item: s.items.some((i) => i.id === iid), rooms: s.rooms.length };
    }, { fid: fz.value, iid: iz.value });
    check('deleteRoom removes its furniture and things too', r.ok && !r3Left.furniture && !r3Left.item && r3Left.rooms === 1, { r, r3Left });
    r = await act(page, 'deleteRoom', 'sample-room');
    check('the last room cannot be deleted', !r.ok && r.message === '部屋が1つしかないため、削除できません。', r);

    r = await act(page, 'removeSampleItems');
    const left = await page.evaluate(() => window.__shimai.getState().items.filter((i) => i.sample).length);
    check('removeSampleItems() removes all 27 sample things', r.ok && r.value === 27 && left === 0, { r, left });

    await page.evaluate(() => window.__shimai.actions.setMode('view'));
    st = await page.evaluate(() => ({ mode: window.__shimai.getState().mode, preset: window.__shimai.getState().cameraPreset }));
    check('leaving edit mode resets the camera preset', st.mode === 'view' && st.preset === 'perspective', st);
    await finish(app);
  } finally {
    await app.close();
  }
}

async function twoPages() {
  const app = await open({ mobile: true });
  const phone = app.page;
  const pc = await app.newPage();
  await pc.evaluate(pageHelpers);
  try {
    const added = await save(pc, { name: '水筒', note: '', furnitureId: 'f-chest', cellId: 'ch2' });
    check('an item added on the PC appears on the phone', added.ok && await until(phone, (iid) => window.__shimai.getState().items.some((i) => i.id === iid), added.value), added);

    await phone.evaluate(() => window.__shimai.actions.selectItem('i-009'));
    const moved = await act(pc, 'moveItem', 'i-009', 'f-chest', 'ch3');
    check('the phone\'s item screen follows a move made on the PC', moved.ok && await until(phone, () => {
      const s = window.__shimai.getState().selection;
      return s.itemId === 'i-009' && s.furnitureId === 'f-chest' && s.cellId === 'ch3';
    }), moved);

    await phone.evaluate(() => window.__shimai.actions.selectCell('f-chest', 'ch4'));
    const removed = await pc.evaluate(async () => {
      const f = window.__shimai.getState().furniture.find((x) => x.id === 'f-chest');
      return window.__t.act('updateFurniture', 'f-chest', { layout: window.__shimai.model.removeRow(f.layout, 3) });
    });
    check('a removed drawer on the PC drops it from the phone\'s selection', removed.ok && await until(phone, () => {
      const s = window.__shimai.getState().selection;
      return s.furnitureId === 'f-chest' && s.cellId === null;
    }), removed);
    const orphan = await phone.evaluate(() => {
      const s = window.__shimai.getState();
      const it = s.items.find((i) => i.id === 'i-011');
      return window.__shimai.model.locationLabel(s.furniture.find((f) => f.id === it.furnitureId), it.cellId);
    });
    check('its thing shows as "タンス › 場所が未設定"', orphan === 'タンス › 場所が未設定', orphan);

    await phone.evaluate(() => window.__shimai.actions.selectFurniture('f-colorbox'));
    const del = await act(pc, 'deleteFurniture', 'f-colorbox', { withItems: false });
    check('furniture deleted on the PC is deselected on the phone', del.ok && await until(phone, () => window.__shimai.getState().selection.furnitureId === null), del);

    const mv = await act(pc, 'moveFurniture', 'f-bed', { x: -80, z: 80 });
    check('a furniture move on the PC reaches the phone', mv.ok && await until(phone, () => {
      const f = window.__shimai.getState().furniture.find((x) => x.id === 'f-bed');
      return f.x === -80 && f.z === 80;
    }), mv);
    await finish(app);
  } finally {
    await app.close();
  }
}

async function readOnly() {
  const app = await open({ mobile: true, mock: { canWrite: false } });
  const { page } = app;
  try {
    const s = await page.evaluate(() => { const st = window.__shimai.getState(); return { canWrite: st.canWrite, canUpload: st.canUpload, kind: st.storeKind, items: st.items.length }; });
    check('canWrite:false → read-only, no uploads, data still shown', !s.canWrite && !s.canUpload && s.kind === 'db' && s.items === 27, s);
    await page.evaluate(() => window.__shimai.actions.setMode('edit'));
    check('edit mode is refused', (await page.evaluate(() => window.__shimai.getState().mode)) === 'view');
    check('…with a message', await until(page, () => document.body.innerText.includes('閲覧のみのため、編集モードは使えません。'), null, 2000));
    let r = await save(page, { name: 'テスト', furnitureId: 'f-chest', cellId: 'ch2' });
    check('saveItem is refused as read-only', !r.ok && r.code === 'read_only' && r.message === '閲覧のみのため、変更できません。', r);
    r = await act(page, 'addFurniture', 'chest');
    check('addFurniture is refused as read-only', !r.ok && r.code === 'read_only', r);
    await page.evaluate(() => window.__shimai.actions.selectCell('f-chest', 'ch2'));
    check('browsing still works', (await sel(page)).cellId === 'ch2');
    await finish(app);
  } finally {
    await app.close();
  }
}

async function unknownPermission() {
  const app = await open({ mock: { canWrite: null, writable: false } });
  const { page } = app;
  try {
    const s0 = await page.evaluate(() => ({ canWrite: window.__shimai.getState().canWrite, canUpload: window.__shimai.getState().canUpload }));
    check('canWrite unknown → controls stay available', s0.canWrite === true && s0.canUpload === true, s0);
    await page.evaluate(() => window.__shimai.actions.setMode('edit'));
    const r = await act(page, 'addFurniture', 'chest');
    check('a refused write explains itself', !r.ok && r.code === 'read_only' && r.message === 'このページを編集する権限がないため、保存できませんでした。', r);
    const s1 = await page.evaluate(() => { const st = window.__shimai.getState(); return { canWrite: st.canWrite, canUpload: st.canUpload, mode: st.mode }; });
    check('…and switches the app to read-only view mode', !s1.canWrite && !s1.canUpload && s1.mode === 'view', s1);
    await finish(app);
  } finally {
    await app.close();
  }
}

async function localMode() {
  const app = await open({ mobile: true, mock: { db: false }, seed: null });
  const { page } = app;
  try {
    const s = await page.evaluate(() => { const st = window.__shimai.getState(); return { kind: st.storeKind, persistent: st.storePersistent, rooms: st.rooms.length, roomId: st.roomId, ready: st.ready, canUpload: st.canUpload }; });
    check('db null → local mode, starts empty', s.kind === 'local' && s.persistent && s.rooms === 0 && s.roomId === null && s.ready && s.canUpload, s);
    let r = await act(page, 'addFurniture', 'chest');
    check('addFurniture without a room asks for a room first', !r.ok && r.message === '先に部屋を作ってください。', r);
    const room = await act(page, 'addRoom');
    check('addRoom() in local mode', room.ok && (await page.evaluate(() => window.__shimai.getState().room?.name)) === 'わたしの部屋', room);
    const f = await act(page, 'addFurniture', 'chest');
    const cell = await page.evaluate((fid) => window.__t.firstCell(fid), f.value);
    const item = await save(page, { name: 'ペン', note: '黒', furnitureId: f.value, cellId: cell }, true);
    const photo = await page.evaluate((iid) => {
      const it = window.__shimai.getState().items.find((x) => x.id === iid);
      return { id: it?.photo, url: window.__shimai.actions.photoUrl(it?.photo).slice(0, 15) };
    }, item.value);
    check('a photo is kept on the device as a data URL', item.ok && /^local_/.test(photo.id) && photo.url.startsWith('data:image/'), { item, photo });
    await page.reload();
    await waitForReady(page);
    const back = await page.evaluate((iid) => {
      const st = window.__shimai.getState();
      const it = st.items.find((x) => x.id === iid);
      return { name: it?.name, url: window.__shimai.actions.photoUrl(it?.photo).slice(0, 15), kind: st.storeKind, room: st.room?.name };
    }, item.value);
    check('…and survives a reload', back.name === 'ペン' && back.url.startsWith('data:image/') && back.kind === 'local' && back.room === 'わたしの部屋', back);
    r = await act(page, 'deleteItem', item.value);
    const gone = await page.evaluate((pid) => localStorage.getItem(`shimai.photo.${pid}`), photo.id);
    check('deleteItem also removes the stored photo', r.ok && gone === null, { r, gone });
    await finish(app);
  } finally {
    await app.close();
  }

  const bare = await open({ mock: null, seed: null });
  try {
    const kind = await bare.page.evaluate(() => window.__shimai.getState().storeKind);
    check('no window.claude at all → local mode', kind === 'local', kind);
    await finish(bare);
  } finally {
    await bare.close();
  }
}

async function noAssets() {
  const app = await open({ mock: { assets: false } });
  const { page } = app;
  try {
    const s = await page.evaluate(() => ({ canWrite: window.__shimai.getState().canWrite, canUpload: window.__shimai.getState().canUpload }));
    check('assets null → canUpload false, still writable', s.canWrite && !s.canUpload, s);
    let r = await save(page, { name: '写真つき', furnitureId: 'f-chest', cellId: 'ch2' }, true);
    const n = await page.evaluate(() => window.__shimai.getState().items.length);
    check('saving with a photo is refused before anything is written', !r.ok && r.code === 'not_granted' && r.message === '写真の追加は編集できる人だけが使えます。' && n === 27, { r, n });
    r = await save(page, { name: '写真なし', furnitureId: 'f-chest', cellId: 'ch2' });
    check('saving without a photo works', r.ok, r);
    await finish(app);
  } finally {
    await app.close();
  }
}

async function failuresAndPhotos() {
  const app = await open({});
  const { page } = app;
  const blobStatus = async (id) => (await fetch(new URL(`/_blob/${id}`, app.url))).status;
  const puts = [];
  page.on('request', (req) => { if (req.method() === 'PUT' && req.url().includes('/_blob/')) puts.push(req.url()); });
  try {
    await page.evaluate(() => window.__mockClaude.failNext('set', 'unavailable'));
    let t0 = Date.now();
    let r = await save(page, { name: 'リトライ', furnitureId: 'f-chest', cellId: 'ch2' });
    check('an "unavailable" write is retried once and succeeds', r.ok && Date.now() - t0 >= 250, { r, ms: Date.now() - t0 });

    await page.evaluate(() => window.__mockClaude.failNext('update', 'unavailable', { times: 2 }));
    r = await save(page, { id: r.value, name: 'リトライ2', furnitureId: 'f-chest', cellId: 'ch2' });
    check('two "unavailable" in a row → a Japanese retry message', !r.ok && r.message === '通信が不安定なため、保存できませんでした。もう一度お試しください。', r);

    await page.evaluate(() => window.__mockClaude.failNext('set', 'quota_exceeded'));
    r = await save(page, { name: '満杯', furnitureId: 'f-chest', cellId: 'ch2' });
    check('quota_exceeded → the spec\'s message', !r.ok && r.message === '保存容量がいっぱいです。不要な物や写真を削除してください。', r);

    const blobsBefore = app.server.blobs.size;
    const putsBefore = puts.length;
    await page.evaluate(() => window.__mockClaude.failNext('set', 'quota_exceeded'));
    r = await save(page, { name: '写真だけ残る？', furnitureId: 'f-chest', cellId: 'ch2' }, true);
    await sleep(200);
    check('a failed item write removes the photo it had just uploaded',
      !r.ok && r.code === 'quota_exceeded' && puts.length === putsBefore + 1 && app.server.blobs.size === blobsBefore,
      { r, uploads: puts.length - putsBefore, before: blobsBefore, after: app.server.blobs.size });

    await page.evaluate(() => window.__mockClaude.failNext('upload', 'quota_or_state'));
    const n0 = await page.evaluate(() => window.__shimai.getState().items.length);
    r = await save(page, { name: 'アップロード失敗', furnitureId: 'f-chest', cellId: 'ch2' }, true);
    const n1 = await page.evaluate(() => window.__shimai.getState().items.length);
    check('a failed upload saves nothing', !r.ok && r.message === '写真の保存容量がいっぱいです。不要な写真を削除してください。' && n0 === n1, { r, n0, n1 });

    const first = await save(page, { name: 'カメラ', furnitureId: 'f-chest', cellId: 'ch2' }, true);
    const p1 = await page.evaluate((iid) => window.__shimai.getState().items.find((x) => x.id === iid)?.photo, first.value);
    r = await save(page, { id: first.value, name: 'カメラ', furnitureId: 'f-chest', cellId: 'ch2' }, true);
    const p2 = await page.evaluate((iid) => window.__shimai.getState().items.find((x) => x.id === iid)?.photo, first.value);
    check('replacing a photo stores the new one and deletes the old one', r.ok && p1 && p2 && p1 !== p2 && await blobStatus(p1) === 404 && await blobStatus(p2) === 200, { p1, p2 });
    r = await save(page, { id: first.value, name: 'カメラ', furnitureId: 'f-chest', cellId: 'ch2', removePhoto: true });
    const p3 = await page.evaluate((iid) => window.__shimai.getState().items.find((x) => x.id === iid)?.photo, first.value);
    check('removePhoto clears it and deletes the asset', r.ok && p3 === null && await blobStatus(p2) === 404, { p3 });

    const sample = await save(page, { id: 'i-009', name: 'Tシャツ（白）', note: '', furnitureId: 'f-chest', cellId: 'ch2' });
    const flag = await page.evaluate(() => window.__shimai.getState().items.find((x) => x.id === 'i-009').sample);
    check('an edited sample thing becomes the owner\'s own (sample: false)', sample.ok && flag === false, flag);

    const dropped = await page.evaluate(() => { window.__mockClaude.breakSubscriptions('unavailable'); return window.__mockClaude.subscriptionCount(); });
    check('dropped subscriptions come back after ~2 s', dropped === 0 && await until(page, () => window.__mockClaude.subscriptionCount() === 4, null, 6000), dropped);
    r = await save(page, { name: '再接続後', furnitureId: 'f-chest', cellId: 'ch2' });
    check('…and keep delivering', r.ok && await until(page, (iid) => window.__shimai.store.getSnapshot().items.some((i) => i.id === iid), r.value), r);

    await page.evaluate(() => window.__shimai.actions.setMode('edit'));
    await page.evaluate(() => window.__mockClaude.revoke());
    check('revoked access → read-only view mode', await until(page, () => {
      const s = window.__shimai.getState();
      return s.revoked && !s.canWrite && !s.canUpload && s.mode === 'view';
    }));
    r = await save(page, { name: '取り消し後', furnitureId: 'f-chest', cellId: 'ch2' });
    check('…and writes are refused', !r.ok && r.code === 'revoked', r);
    await finish(app);
  } finally {
    await app.close();
  }
}

async function environment() {
  const app = await open({ colorScheme: 'dark' });
  const { page } = app;
  try {
    const theme = () => page.evaluate(() => window.__shimai.getState().theme);
    check('prefers-color-scheme: dark → theme dark', (await theme()) === 'dark');
    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));
    check('data-theme="light" wins over the system', await until(page, () => window.__shimai.getState().theme === 'light'));
    await page.evaluate(() => document.documentElement.removeAttribute('data-theme'));
    check('removing data-theme follows the system again', await until(page, () => window.__shimai.getState().theme === 'dark'));
    await page.emulateMedia({ colorScheme: 'light' });
    check('a system theme change is followed', await until(page, () => window.__shimai.getState().theme === 'light'));
    await page.setViewportSize({ width: 800, height: 900 });
    check('narrow window → mobile layout', await until(page, () => window.__shimai.getState().layout === 'mobile' && document.getElementById('app').dataset.layout === 'mobile'));
    await page.setViewportSize({ width: 1280, height: 800 });
    check('wide window → desktop layout', await until(page, () => window.__shimai.getState().layout === 'desktop'));
    await finish(app);
  } finally {
    await app.close();
  }
}

// A module that fails must not take the app down (SPEC §6: log and degrade).
async function degraded() {
  const uncaught = (app) => app.consoleErrors.filter((e) => e.startsWith('[pageerror]'));

  let app = await open({ mobile: true });
  try {
    await app.context.route('https://cdn.jsdelivr.net/**', (route) => route.fulfill({ status: 404, body: 'offline' }));
    await app.page.reload();
    await waitForReady(app.page);
    check('without three.js the 3D view fails…', await until(app.page, () => window.__shimai.getState().sceneStatus === 'failed'));
    check('…with a message', await until(app.page, () => document.body.innerText.includes('3D表示を読み込めませんでした'), null, 2000));
    const found = await app.page.evaluate(() => { window.__shimai.actions.setQuery('はさみ'); return window.__shimai.getState().searchResults.length; });
    check('…and the lists and search still work', found === 1, found);
    check('…without uncaught errors', uncaught(app).length === 0, uncaught(app));
  } finally {
    await app.close();
  }

  app = await open({ wait: false });
  try {
    await app.context.route('**/js/ui.js', (route) => route.fulfill({ status: 200, contentType: 'text/javascript', body: 'throw new Error("ui boom");' }));
    await app.page.reload();
    await waitForReady(app.page);
    await until(app.page, () => document.getElementById('panel')?.textContent.includes('画面の読み込みに失敗しました'), null, 10000);
    const s = await app.page.evaluate(() => ({ ready: window.__shimai.getState().ready, panel: document.getElementById('panel').textContent }));
    check('a broken ui.js shows a fatal notice but the data still loads', s.ready && s.panel.includes('画面の読み込みに失敗しました'), s);
    check('…and the scene still starts', await until(app.page, () => window.__shimai.getState().sceneStatus === 'ready', null, 15000));
    check('…without uncaught errors', uncaught(app).length === 0, uncaught(app));
  } finally {
    await app.close();
  }

  app = await open({ wait: false });
  try {
    await app.context.route('**/js/editor.js', (route) => route.fulfill({ status: 200, contentType: 'text/javascript', body: 'export function createEditor() { throw new Error("editor boom"); }' }));
    await app.page.reload();
    await waitForReady(app.page);
    await app.page.evaluate(() => window.__shimai.actions.setMode('edit'));
    const s = await app.page.evaluate(() => ({ mode: window.__shimai.getState().mode, editor: window.__shimai.editor, ui: !!window.__shimai.ui }));
    check('a throwing createEditor leaves the rest working', s.mode === 'edit' && s.editor === null && s.ui, s);
    check('…without uncaught errors', uncaught(app).length === 0, uncaught(app));
  } finally {
    await app.close();
  }
}

// 家具の上に箱を置く: the actions keep furniture resting on another piece's top consistent. Every check runs on a
// fresh page seeded with the sample plus a 小物ケース (f-case) on the タンス, unless it uses the plain sample.
async function onTop() {
  const seen = { errors: [], blocked: [], concurrent: [] };
  async function fresh(label, options, run) {
    const app = await open({ seed: await sampleWithCase(), ...options });
    try {
      await run(app.page);
    } catch (error) {
      check(`${label}: crashed`, false, error.stack || String(error));
    } finally {
      await sleep(100);
      seen.errors.push(...app.consoleErrors.map((e) => `${label}: ${e}`));
      seen.blocked.push(...app.blockedRequests);
      seen.concurrent.push(...await app.page.evaluate(() =>
        Object.entries(window.__mockClaude?.stats.maxConcurrent ?? {}).filter(([, n]) => n > 1)).catch(() => []));
      await app.close();
    }
  }
  const rec = (page, id) => page.evaluate((fid) => window.__t.state.furniture.find((f) => f.id === fid) ?? null, id);
  const pose = (f) => f && { x: f.x, z: f.z, rotation: f.rotation, restsOn: f.restsOn };
  const toast = (page, text) => until(page, (t) =>
    [...document.querySelectorAll('#toast-root .toast-text')].some((n) => n.textContent === t), text, 8000);
  // Names of the pieces this one conflicts with (overlapping on the same surface).
  const clashes = (page, id) => page.evaluate((fid) => {
    const s = window.__t.state;
    const f = s.furniture.find((x) => x.id === fid);
    return s.roomFurniture.filter((o) => window.__shimai.model.conflicts(f, o, s.furniture)).map((o) => o.name);
  }, id);

  await fresh('1', { seed: 'sample' }, async (page) => {
    const r = await act(page, 'addFurniture', 'custom', { onto: 'f-chest' });
    const f = await page.evaluate((id) => {
      const s = window.__t.state;
      const x = s.furniture.find((o) => o.id === id);
      return x && { ...x, y: window.__shimai.model.effectiveY(x, s.furniture) };
    }, r.value);
    check('1. addFurniture(type, { onto: タンス }) rests on its top, centred and turned like it, 110 cm up',
      r.ok && f?.restsOn === 'f-chest' && f.rotation === 0 && f.x === 45 && f.z === -112.5 && f.y === 110, { r, f: f && { ...pose(f), y: f.y } });
  });

  await fresh('2', {}, async (page) => {
    let r = await act(page, 'addFurniture', 'custom', { onto: 'f-bed' });
    check('2. nothing goes onto the ベッド', !r.ok && r.message === '「ベッド」の上には置けません。', r);
    r = await act(page, 'addFurniture', 'custom', { onto: 'f-closet' });
    check('…nor onto the 押し入れ, which reaches the ceiling', !r.ok && r.message === '「押し入れ」の上に置くと天井（高さ240cm）にぶつかるため、載せられません。', r);
    r = await act(page, 'addFurniture', 'custom', { onto: 'f-chest' });
    check('…nor a 60 cm piece onto the タンス beside the 小物ケース', !r.ok && r.message === '「タンス」の上に空いている場所がないため、載せられません。', r);
    const n = await page.evaluate(() => window.__t.state.furniture.length);
    check('…and nothing was added', n === 7, n);
  });

  await fresh('3', { extraPresets: TESTCASE }, async (page) => {
    await page.evaluate(() => window.__shimai.actions.selectFurniture('f-chest'));
    let r = await act(page, 'addFurniture', 'testcase');
    let f = await rec(page, r.value);
    check('3. a placeOnTop preset added while the タンス is selected rests on it', r.ok && f?.restsOn === 'f-chest', { r, f: pose(f) });
    await page.evaluate(() => window.__shimai.actions.selectFurniture(null));
    r = await act(page, 'addFurniture', 'testcase');
    f = await rec(page, r.value);
    check('…with nothing selected it stands on the floor', r.ok && f?.restsOn === null, { r, f: pose(f) });
    await page.evaluate(() => window.__shimai.actions.selectFurniture('f-bed'));
    r = await act(page, 'addFurniture', 'testcase');
    f = await rec(page, r.value);
    check('…with the ベッド selected it stands on the floor, without an error', r.ok && f?.restsOn === null, { r, f: pose(f) });
  });

  await fresh('4', {}, async (page) => {
    const r = await act(page, 'moveFurniture', 'f-chest', { x: 0, z: -112.5 });
    const c = await rec(page, 'f-case');
    check('4. moving the タンス takes the 小物ケース along', r.ok && c.x === 15 && c.z === -105 && c.restsOn === 'f-chest', { r, c: pose(c) });
  });

  await fresh('5', {}, async (page) => {
    const before = await page.evaluate(() => ({ chest: window.__t.state.furniture.find((f) => f.id === 'f-chest'), box: window.__t.state.furniture.find((f) => f.id === 'f-case') }));
    const r = await act(page, 'rotateFurniture', 'f-chest', 90);
    const out = await page.evaluate((b) => {
      const s = window.__t.state;
      const m = window.__shimai.model;
      const chest = s.furniture.find((f) => f.id === 'f-chest');
      const box = s.furniture.find((f) => f.id === 'f-case');
      return {
        want: m.carryChildren(b.chest, chest, [b.box])[0], got: { id: box.id, x: box.x, z: box.z, rotation: box.rotation },
        restsOn: box.restsOn, onTop: m.pointOnTop(chest, box.x, box.z), turned: chest.rotation,
      };
    }, before);
    check('5. turning the タンス turns the 小物ケース with it, on its top',
      r.ok && out.turned === 90 && JSON.stringify(out.got) === JSON.stringify(out.want) && out.restsOn === 'f-chest' && out.onTop, { r, out });
  });

  await fresh('6', {}, async (page) => {
    let r = await act(page, 'updateFurniture', 'f-chest', { width: 40 });
    let c = await rec(page, 'f-case');
    check('6. a narrower タンス pulls the 小物ケース onto what is left of its top', r.ok && c.x === 50 && c.z === -105 && c.restsOn === 'f-chest', { r, c: pose(c) });
    r = await act(page, 'updateFurniture', 'f-chest', { width: 25 });
    c = await rec(page, 'f-case');
    const clash = await clashes(page, 'f-case');
    check('…one narrower than the 小物ケース puts it on the floor, clear of the others', r.ok && c.restsOn === null && clash.length === 0, { r, c: pose(c), clash });
    check('…and says so', await toast(page, '「小物ケース」は「タンス」の上に載らなくなったため、床に下ろしました。'));
  });
  await fresh('6', {}, async (page) => {
    const d = await act(page, 'duplicateFurniture', 'f-case'); // a second box at (30, -105), beside the first
    const r = await act(page, 'updateFurniture', 'f-chest', { width: 40 });
    const out = await page.evaluate((ids) => {
      const s = window.__t.state;
      const m = window.__shimai.model;
      const chest = s.furniture.find((f) => f.id === 'f-chest');
      return ids.map((id) => {
        const f = s.furniture.find((x) => x.id === id);
        const kept = m.clampOnTop(f, chest, f.x, f.z);
        return { name: f.name, x: f.x, z: f.z, restsOn: f.restsOn, whole: kept.x === f.x && kept.z === f.z,
          clash: s.roomFurniture.filter((o) => m.conflicts(f, o, s.furniture)).map((o) => o.name) };
      });
    }, ['f-case', d.value]);
    const up = out.filter((b) => b.restsOn === 'f-chest');
    const down = out.filter((b) => b.restsOn === null);
    check('…a top left too narrow for both boxes keeps one on it and puts the other on the floor, none overlapping',
      d.ok && r.ok && up.length === 1 && up[0].whole && down.length === 1 && out.every((b) => b.clash.length === 0), { d, r, out });
    check('…and says so', !!down[0] && await toast(page, `「${down[0].name}」は「タンス」の上に載らなくなったため、床に下ろしました。`), out);
  });

  await fresh('7', {}, async (page) => {
    const r = await act(page, 'updateFurniture', 'f-chest', { height: 225 });
    const c = await rec(page, 'f-case');
    const clash = await clashes(page, 'f-case');
    check('7. a タンス so tall the 小物ケース would hit the ceiling puts it on the floor', r.ok && c.restsOn === null && clash.length === 0, { r, c: pose(c), clash });
    check('…and says so', await toast(page, '「小物ケース」は「タンス」の上に載らなくなったため、床に下ろしました。'));
  });
  await fresh('7', {}, async (page) => {
    const r = await act(page, 'updateRoom', 'sample-room', { height: 125 });
    const c = await rec(page, 'f-case');
    const clash = await clashes(page, 'f-case');
    check('…so does a ceiling lowered to 125 cm', r.ok && c.restsOn === null && clash.length === 0, { r, c: pose(c), clash });
    check('…with its own notice', await toast(page, '天井が低くなったため、「小物ケース」を床に下ろしました。'));
  });

  // The 小物ケース's own write fails (twice: the store tries once more): no notice that did not happen, and the same
  // value entered again does the rest.
  const failCase = (page) => page.evaluate(() => window.__mockClaude.failNext('update', 'unavailable', { path: 'furniture/f-case', times: 2 }));
  const toastsNow = (page) => page.evaluate(() => [...document.querySelectorAll('#toast-root .toast-text')].map((n) => n.textContent));
  const CEILING = '天井が低くなったため、「小物ケース」を床に下ろしました。';
  const LOWERED = '「小物ケース」は「タンス」の上に載らなくなったため、床に下ろしました。';
  await fresh('7', {}, async (page) => {
    await failCase(page);
    let r = await act(page, 'updateRoom', 'sample-room', { height: 125 });
    let out = { height: await page.evaluate(() => window.__t.state.room.height), c: pose(await rec(page, 'f-case')), toasts: await toastsNow(page) };
    check('…a lower ceiling while the 小物ケース cannot be saved: an error, no notice, and the room keeps its ceiling',
      !r.ok && r.code === 'unavailable' && out.height === 240 && out.c.restsOn === 'f-chest' && !out.toasts.includes(CEILING), { r, out });
    r = await act(page, 'updateRoom', 'sample-room', { height: 125 });
    out = { height: await page.evaluate(() => window.__t.state.room.height), c: pose(await rec(page, 'f-case')) };
    check('…trying again lowers both', r.ok && out.height === 125 && out.c.restsOn === null, { r, out });
    check('…and says so', await toast(page, CEILING));
  });
  await fresh('7', {}, async (page) => {
    await failCase(page);
    let r = await act(page, 'updateFurniture', 'f-chest', { height: 225 });
    let c = await rec(page, 'f-case');
    const shown = await toastsNow(page);
    check('…a taller タンス while the 小物ケース cannot be saved: an error and no notice',
      !r.ok && r.code === 'unavailable' && c.restsOn === 'f-chest' && !shown.includes(LOWERED), { r, c: pose(c), shown });
    r = await act(page, 'updateFurniture', 'f-chest', { height: 225 });
    c = await rec(page, 'f-case');
    check('…entering the height again puts it on the floor', r.ok && c.restsOn === null, { r, c: pose(c) });
    check('…and says so', await toast(page, LOWERED));
  });
  await fresh('7', {}, async (page) => {
    await failCase(page);
    let r = await act(page, 'updateFurniture', 'f-chest', { width: 40 });
    let c = await rec(page, 'f-case');
    check('…a narrower タンス while the 小物ケース cannot be saved: an error, the box still sticking out', !r.ok && c.x === 60 && c.restsOn === 'f-chest', { r, c: pose(c) });
    r = await act(page, 'updateFurniture', 'f-chest', { width: 40 });
    c = await rec(page, 'f-case');
    check('…entering the width again pulls it onto the top', r.ok && c.x === 50 && c.restsOn === 'f-chest', { r, c: pose(c) });
  });
  await fresh('7', {}, async (page) => {
    // A page on the previous version lowered the ceiling: the 小物ケース pokes through it.
    await page.evaluate(() => window.__shimai.store.updateRoom('sample-room', { height: 125 }));
    await until(page, () => window.__t.state.room.height === 125);
    const renamed = await act(page, 'updateFurniture', 'f-case', { name: '電池ケース' });
    const recoloured = await act(page, 'updateFurniture', 'f-case', { color: '#3a3f44' });
    let c = await rec(page, 'f-case');
    check('…a box left above a ceiling lowered elsewhere can still be renamed and recoloured',
      renamed.ok && recoloured.ok && c.name === '電池ケース' && c.color === '#3a3f44', { renamed, recoloured });
    const resized = await act(page, 'updateFurniture', 'f-case', { width: 28 });
    check('…but a new size on that top is refused with the reason',
      !resized.ok && resized.message === '「タンス」の上に置くと天井（高さ125cm）にぶつかるため、載せられません。', resized);
    const support = await act(page, 'updateFurniture', 'f-chest', { name: '整理タンス' });
    c = await rec(page, 'f-case');
    const shown = await toastsNow(page);
    check('…a new name for the タンス leaves the box where it is', support.ok && c.restsOn === 'f-chest' && c.x === 60
      && !shown.some((t) => t.includes('床に下ろしました')), { support, c: pose(c), shown });
    const r = await act(page, 'updateRoom', 'sample-room', { height: 125 });
    c = await rec(page, 'f-case');
    check('…entering that ceiling height again puts it on the floor', r.ok && c.restsOn === null, { r, c: pose(c) });
    check('…and says so', await toast(page, '天井が低くなったため、「電池ケース」を床に下ろしました。'));
  });

  await fresh('8', {}, async (page) => {
    const r = await act(page, 'deleteFurniture', 'f-chest', {});
    const out = await page.evaluate(() => {
      const s = window.__t.state;
      const c = s.furniture.find((f) => f.id === 'f-case');
      return {
        chest: s.furniture.some((f) => f.id === 'f-chest'), box: c && { x: c.x, z: c.z, restsOn: c.restsOn },
        items: s.items.filter((i) => i.furnitureId === 'f-case').map((i) => `${i.id}:${i.cellId}`).sort(),
      };
    });
    check('8. deleting the タンス puts the 小物ケース on the floor with its things still inside',
      r.ok && !out.chest && out.box?.restsOn === null && JSON.stringify(out.items) === JSON.stringify(['i-case-1:cs1', 'i-case-2:cs2']), { r, out });
  });
  await fresh('8', {}, async (page) => {
    const r = await act(page, 'deleteFurniture', 'f-chest', { withChildren: true, withItems: true });
    const out = await page.evaluate(() => {
      const s = window.__t.state;
      const gone = ['f-chest', 'f-case'];
      return { pieces: s.furniture.filter((f) => gone.includes(f.id)).length, inside: s.items.filter((i) => gone.includes(i.furnitureId)).length, items: s.items.length };
    });
    check('…withChildren + withItems deletes both and every thing in them', r.ok && out.pieces === 0 && out.inside === 0 && out.items === 22, { r, out });
  });
  await fresh('8', {}, async (page) => {
    const r = await act(page, 'deleteFurniture', 'f-chest', { withChildren: true });
    const out = await page.evaluate(() => {
      const s = window.__t.state;
      const byId = new Map(s.furniture.map((f) => [f.id, f]));
      const mine = s.items.filter((i) => i.id === 'i-case-1' || i.id === 'i-case-2');
      return { box: s.furniture.some((f) => f.id === 'f-case'), kept: mine.length, orphans: mine.every((i) => window.__shimai.model.isOrphan(i, byId)) };
    });
    check('…withChildren alone deletes the 小物ケース too and keeps its things as 場所が未設定', r.ok && !out.box && out.kept === 2 && out.orphans, { r, out });
  });

  await fresh('9', {}, async (page) => {
    let r = await act(page, 'duplicateFurniture', 'f-chest');
    const copy = await page.evaluate((id) => {
      const s = window.__t.state;
      const f = s.furniture.find((x) => x.id === id);
      return f && { restsOn: f.restsOn, carrying: window.__shimai.model.childrenOf(f, s.furniture).length };
    }, r.value);
    check('9. a copy of the タンス stands on the floor with nothing on it', r.ok && copy?.restsOn === null && copy.carrying === 0, { r, copy });
    r = await act(page, 'duplicateFurniture', 'f-case');
    let c = await rec(page, r.value);
    check('…a copy of the 小物ケース goes onto the same top, next to it', r.ok && c?.restsOn === 'f-chest' && c.x === 30 && c.z === -105, { r, c: pose(c) });
    r = await act(page, 'duplicateFurniture', 'f-case');
    c = await rec(page, r.value);
    check('…one more finds no room there and stands on the floor', r.ok && c?.restsOn === null, { r, c: pose(c) });
  });

  await fresh('10', {}, async (page) => {
    let r = await act(page, 'moveFurniture', 'f-case', { x: 200, z: 0, restsOn: null });
    let c = await rec(page, 'f-case');
    check('10. moveFurniture(…, { restsOn: null }) puts it on the floor, inside the room', r.ok && c.x === 165 && c.z === 0 && c.restsOn === null, { r, c: pose(c) });
    r = await act(page, 'moveFurniture', 'f-case', { x: 45, z: -112.5, restsOn: 'f-chest' });
    c = await rec(page, 'f-case');
    check('…restsOn: "f-chest" puts it back onto the タンス', r.ok && c.x === 45 && c.z === -112.5 && c.restsOn === 'f-chest', { r, c: pose(c) });
    r = await act(page, 'moveFurniture', 'f-case', { x: -82.5, z: 87.5, restsOn: 'f-bed' });
    c = await rec(page, 'f-case');
    check('…restsOn: "f-bed" is refused and nothing moves', !r.ok && r.message === '「ベッド」の上には置けません。'
      && c.x === 45 && c.z === -112.5 && c.restsOn === 'f-chest', { r, c: pose(c) });
  });

  await fresh('11', {}, async (page) => {
    const d = await act(page, 'duplicateFurniture', 'f-case');
    const r = await act(page, 'moveFurniture', d.value, { x: 40, z: -105 });
    const c = await rec(page, d.value);
    check('11. a box moved onto another box on the same top stays at the nearest free spot',
      d.ok && r.ok && c?.x === 30 && c.z === -105 && c.restsOn === 'f-chest', { d, r, c: pose(c) });
  });
  await fresh('11', {}, async (page) => {
    const d = await act(page, 'duplicateFurniture', 'f-case'); // at (30, -105), x 15…45; the 小物ケース is at x 45…75
    let r = await act(page, 'updateFurniture', d.value, { width: 40 });
    let c = await rec(page, d.value);
    const clash = await clashes(page, d.value);
    check('…a box made wider moves to the nearest free spot instead of into its neighbour',
      d.ok && r.ok && c?.width === 40 && c.x === 25 && c.z === -105 && c.restsOn === 'f-chest' && clash.length === 0, { d, r, c: pose(c), clash });
    r = await act(page, 'updateFurniture', d.value, { width: 50 });
    c = await rec(page, d.value);
    check('…and is refused when the top has no room left for it', !r.ok && r.message === '「タンス」の上に空いている場所がないため、載せられません。'
      && c?.width === 40 && c.x === 25, { r, c: pose(c) });
  });

  await fresh('12', {}, async (page) => {
    const r = await act(page, 'rotateFurniture', 'f-case', 90);
    const out = await page.evaluate(() => {
      const s = window.__t.state;
      const m = window.__shimai.model;
      const c = s.furniture.find((f) => f.id === 'f-case');
      const chest = s.furniture.find((f) => f.id === 'f-chest');
      const kept = m.clampOnTop(c, chest, c.x, c.z);
      return { rotation: c.rotation, restsOn: c.restsOn, onTop: m.pointOnTop(chest, c.x, c.z), whole: kept.x === c.x && kept.z === c.z };
    });
    check('12. a box turns on its top and stays on it', r.ok && out.rotation === 90 && out.restsOn === 'f-chest' && out.onTop && out.whole, { r, out });
  });
  await fresh('12', { seed: 'sample' }, async (page) => {
    const a = await act(page, 'addFurniture', 'custom', { onto: 'f-chest' });
    const r = await act(page, 'rotateFurniture', a.value, 90);
    const f = await rec(page, a.value);
    check('…but not when it would stick out over the edge', a.ok && !r.ok && r.message === 'この向きにすると「タンス」の天板からはみ出します。'
      && f?.rotation === 0, { a, r, f: pose(f) });
  });

  await fresh('13', {}, async (page) => {
    let r = await act(page, 'placeFurniture', 'f-case', 'f-desk');
    let c = await rec(page, 'f-case');
    check('13. placeFurniture onto the turned デスク: centred and turned like it',
      r.ok && c.restsOn === 'f-desk' && c.rotation === 270 && c.x === 150 && c.z === 40, { r, c: pose(c) });
    r = await act(page, 'placeFurniture', 'f-case', null);
    c = await rec(page, 'f-case');
    const clash = await clashes(page, 'f-case');
    check('…placeFurniture(…, null) puts it on the floor, clear of the others', r.ok && c.restsOn === null && clash.length === 0, { r, c: pose(c), clash });
    r = await act(page, 'placeFurniture', 'f-case', 'f-bed');
    check('…and the ベッド is refused', !r.ok && r.message === '「ベッド」の上には置けません。', r);
  });

  await fresh('14', {}, async (page) => {
    await page.evaluate(() => window.__shimai.store.deleteFurniture('f-chest'));
    const out = await page.evaluate(() => {
      const s = window.__t.state;
      const m = window.__shimai.model;
      const c = s.furniture.find((f) => f.id === 'f-case');
      return { restsOn: c.restsOn, support: m.supportOf(c, s.furniture), y: m.effectiveY(c, s.furniture), title: m.furnitureTitle(c, s.furniture) };
    });
    check('14. a box whose support was deleted elsewhere counts as standing on the floor',
      out.restsOn === 'f-chest' && out.support === null && out.y === 0 && out.title === '小物ケース', out);
    const r = await act(page, 'moveFurniture', 'f-case', { x: 0, z: 0 });
    const stored = await page.evaluate(() => window.__shimai.store.getSnapshot().furniture.find((f) => f.id === 'f-case'));
    check('…moving it works and stores it as floor-standing', r.ok && stored?.restsOn === null && stored.x === 0 && stored.z === 0, { r, stored: pose(stored) });
  });

  await fresh('15', {}, async (page) => {
    const out = await page.evaluate(async () => {
      const A = window.__shimai.actions;
      const m = window.__shimai.model;
      const get = (id) => window.__t.state.furniture.find((f) => f.id === id);
      const pick = (f) => f && { x: f.x, z: f.z, rotation: f.rotation, restsOn: f.restsOn };
      const box = get('f-case');
      const chests = [get('f-chest')];
      const runs = [A.moveFurniture('f-chest', { x: 0, z: -112.5 })];
      chests.push(get('f-chest'));
      runs.push(A.rotateFurniture('f-chest', 90));
      chests.push(get('f-chest'));
      const { z } = get('f-chest');
      runs.push(A.moveFurniture('f-chest', { x: 10, z }));
      chests.push(get('f-chest'));
      const settled = await Promise.allSettled(runs);
      let want = box;
      for (let i = 1; i < chests.length; i += 1) want = { ...want, ...m.carryChildren(chests[i - 1], chests[i], [want])[0] };
      return {
        refused: settled.filter((s) => s.status === 'rejected').map((s) => s.reason?.message ?? String(s.reason)),
        chest: pick(get('f-chest')), want: pick(want), got: pick(get('f-case')),
        stored: pick(window.__shimai.store.getSnapshot().furniture.find((f) => f.id === 'f-case')),
      };
    });
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    check('15. move, turn and move the タンス without waiting: the 小物ケース keeps its spot on the top',
      out.refused.length === 0 && same(out.chest, { x: 10, z: -90, rotation: 90, restsOn: null })
        && same(out.got, out.want) && same(out.stored, out.want), out);
    await page.reload();
    await waitForReady(page);
    const after = pose(await rec(page, 'f-case'));
    check('…the same after a reload', same(after, out.want), { after, want: out.want });
  });

  await fresh('16', {}, async (page) => {
    const placed = await act(page, 'placeFurniture', 'f-case', 'f-desk');
    const before = await rec(page, 'f-case');
    const r = await act(page, 'updateRoom', 'sample-room', { width: 300 });
    const out = await page.evaluate(() => {
      const s = window.__t.state;
      const desk = s.furniture.find((f) => f.id === 'f-desk');
      const c = s.furniture.find((f) => f.id === 'f-case');
      return { deskX: desk.x, box: { x: c.x, z: c.z, restsOn: c.restsOn }, onTop: window.__shimai.model.pointOnTop(desk, c.x, c.z) };
    });
    check('16. a narrower room pushes the デスク in and the box on it goes along',
      placed.ok && r.ok && out.deskX === 120 && out.box.x === before.x - 30 && out.box.z === before.z && out.box.restsOn === 'f-desk' && out.onTop,
      { placed, r, before: pose(before), out });
  });

  // How the 小物ケース counts: its stored pose, the surface it is on, how high it stands and what the lists call it.
  const relation = (page) => page.evaluate(() => {
    const s = window.__t.state;
    const m = window.__shimai.model;
    const c = s.furniture.find((f) => f.id === 'f-case');
    return c && { x: c.x, z: c.z, restsOn: c.restsOn, surface: m.surfaceOf(c, s.furniture), y: m.effectiveY(c, s.furniture), title: m.furnitureTitle(c, s.furniture) };
  });
  await fresh('17', {}, async (page) => {
    // A page on the previous version moves the タンス without the 小物ケース on it.
    await page.evaluate(() => window.__shimai.store.updateFurniture('f-chest', { x: -100 }));
    await until(page, () => window.__t.state.furniture.find((f) => f.id === 'f-chest').x === -100);
    let out = await relation(page);
    check('17. a box the タンス was moved away from (elsewhere) stands on the floor where it is, not in the air',
      out.restsOn === 'f-chest' && out.surface === null && out.y === 0 && out.title === '小物ケース', out);
    const moved = await act(page, 'moveFurniture', 'f-chest', { x: -90, z: -112.5 });
    const turned = await act(page, 'rotateFurniture', 'f-chest', 90);
    out = await relation(page);
    check('…moving and turning the タンス leave it where it stands', moved.ok && turned.ok && out.x === 60 && out.z === -105 && out.surface === null, { moved, turned, out });
    const r = await act(page, 'moveFurniture', 'f-case', { x: 60, z: -60 });
    const stored = await page.evaluate(() => window.__shimai.store.getSnapshot().furniture.find((f) => f.id === 'f-case'));
    check('…and moving it stores it as floor-standing', r.ok && stored?.restsOn === null && stored.z === -60, { r, stored: pose(stored) });
  });
  await fresh('17', {}, async (page) => {
    // The 小物ケース's own write fails (twice: the store tries once more) while the タンス's goes through.
    await page.evaluate(() => window.__mockClaude.failNext('update', 'unavailable', { path: 'furniture/f-case', times: 2 }));
    const r = await act(page, 'moveFurniture', 'f-chest', { x: -100, z: -112.5 });
    const out = await relation(page);
    check('…so does one left behind because its own write failed', !r.ok && r.code === 'unavailable' && out.x === 60 && out.surface === null && out.y === 0, { r, out });
  });

  // Two pages at once: one put the 小物ケース onto the カラーボックス while the other put the カラーボックス onto the デスク.
  async function raced(page) {
    await page.evaluate(async () => {
      await window.__shimai.store.updateFurniture('f-case', { restsOn: 'f-colorbox', x: 165.5, z: -49, rotation: 270 });
      await window.__shimai.store.updateFurniture('f-colorbox', { restsOn: 'f-desk', x: 150, z: 40 });
    });
    // Both writes go through the store and back into the page's state; a busy machine can take more than 5 s.
    return until(page, () => {
      const s = window.__t.state;
      return s.furniture.find((f) => f.id === 'f-case').restsOn === 'f-colorbox' && s.furniture.find((f) => f.id === 'f-colorbox').restsOn === 'f-desk';
    }, null, 10000);
  }
  await fresh('18', {}, async (page) => {
    const ready = await raced(page);
    const held = await page.evaluate(() => {
      const s = window.__t.state;
      return window.__shimai.model.childrenOf(s.furniture.find((f) => f.id === 'f-colorbox'), s.furniture).map((f) => f.name);
    });
    let r = await act(page, 'moveFurniture', 'f-colorbox', { x: 151, z: 40 });
    let out = await relation(page);
    check('18. a stack made by two pages at once: the カラーボックス on the デスク holds nothing and moves on it',
      ready && held.length === 0 && r.ok && out.surface === null && out.y === 0 && out.title === '小物ケース', { ready, held, r, out });
    r = await act(page, 'placeFurniture', 'f-colorbox', null);
    out = await relation(page);
    check('…put back on the floor, it does not lift the 小物ケース standing elsewhere',
      r.ok && out.surface === null && out.y === 0 && out.title === '小物ケース', { r, out });
  });
  await fresh('18', {}, async (page) => {
    const ready = await raced(page);
    const r = await act(page, 'deleteFurniture', 'f-colorbox', { withChildren: true });
    const left = await page.evaluate(() => window.__t.state.furniture.filter((f) => f.id === 'f-case' || f.id === 'f-colorbox').map((f) => f.id));
    check('…deleted with what rests on it, it leaves the 小物ケース alone', ready && r.ok && left.join() === 'f-case', { ready, r, left });
  });

  check('no console errors', seen.errors.length === 0, seen.errors);
  check('no requests to other hosts', seen.blocked.length === 0, seen.blocked);
  check('never two writes at once to one document', seen.concurrent.length === 0, seen.concurrent);
}

// Boxes standing in a compartment of another piece (restsIn), on test/browser.mjs sampleInCloset: put in or refused,
// carried, put out by a changed support (not by the ceiling), deleted with or without it, copied, moved, turned,
// resized, placed through 置き場所, left dangling by another page, and the way back from one.
async function inCell() {
  const seen = { errors: [], blocked: [], concurrent: [] };
  async function fresh(label, options, run) {
    const { withBasket = false, ...rest } = options;
    const app = await open({ seed: await sampleInCloset({ withBasket }), ...rest });
    try {
      await run(app.page);
    } catch (error) {
      check(`${label}: crashed`, false, error.stack || String(error));
    } finally {
      await sleep(100);
      seen.errors.push(...app.consoleErrors.map((e) => `${label}: ${e}`));
      seen.blocked.push(...app.blockedRequests);
      seen.concurrent.push(...await app.page.evaluate(() =>
        Object.entries(window.__mockClaude?.stats.maxConcurrent ?? {}).filter(([, n]) => n > 1)).catch(() => []));
      await app.close();
    }
  }
  // An action's outcome, with the errors of a refusal: { code: 'invalid', errors: [text] }.
  const attempt = (page, name, ...args) => page.evaluate(async ({ name, args }) => {
    try {
      const value = await window.__shimai.actions[name](...args);
      return { ok: true, value: value ?? null };
    } catch (e) {
      return { ok: false, code: e?.code ?? null, message: e?.message ?? String(e), errors: e?.errors ?? null };
    }
  }, { name, args });
  const refused = (r, text) => !!r && !r.ok && r.code === 'invalid' && JSON.stringify(r.errors) === JSON.stringify([text]);
  // Where a piece is: its pose, the support and cell it counts as resting in, how high it stands and its title.
  const where = (page, id) => page.evaluate((fid) => {
    const s = window.__t.state;
    const m = window.__shimai.model;
    const f = s.furniture.find((x) => x.id === fid);
    return f && {
      name: f.name, x: f.x, z: f.z, rotation: f.rotation, height: f.height, restsOn: f.restsOn, restsIn: f.restsIn,
      support: m.surfaceOf(f, s.furniture), cell: m.cellOf(f, s.furniture)?.id ?? null,
      y: m.effectiveY(f, s.furniture), title: m.furnitureTitle(f, s.furniture),
    };
  }, id);
  const stored = (page, id) => page.evaluate((fid) => {
    const f = window.__shimai.store.getSnapshot().furniture.find((x) => x.id === fid);
    return f && { x: f.x, z: f.z, rotation: f.rotation, restsOn: f.restsOn, restsIn: f.restsIn };
  }, id);
  const toast = (page, text) => until(page, (t) =>
    [...document.querySelectorAll('#toast-root .toast-text')].some((n) => n.textContent === t), text, 8000);
  const toastsNow = async (page) => {
    await sleep(150);
    return page.evaluate(() => [...document.querySelectorAll('#toast-root .toast-text')].map((n) => n.textContent));
  };
  // Names of the pieces this one conflicts with (overlapping in the same place).
  const clashes = (page, id) => page.evaluate((fid) => {
    const s = window.__t.state;
    const f = s.furniture.find((x) => x.id === fid);
    return s.roomFurniture.filter((o) => window.__shimai.model.conflicts(f, o, s.furniture)).map((o) => o.name);
  }, id);
  const writes = (page) => page.evaluate(() => window.__mockClaude.stats.writes);
  const near = (a, b) => typeof a === 'number' && Math.abs(a - b) <= 1e-6;
  // 引き出しケース added into the 押し入れ's 下段 one after another until one is refused: their ids and the refusal.
  const fillCloset = (page) => page.evaluate(async () => {
    const added = [];
    for (let i = 0; i < 20; i += 1) {
      try {
        added.push(await window.__shimai.actions.addFurniture('drawercase', { onto: 'f-closet', cell: 'cl3' }));
      } catch (e) {
        return { added, refusal: { ok: false, code: e?.code ?? null, message: e?.message ?? String(e), errors: e?.errors ?? null } };
      }
    }
    return { added, refusal: null };
  });
  const OUT = '「引き出しケース」は「押し入れ」の中に入らなくなったため、床に出しました。';
  const FULL = '「押し入れ」の「下段」に空いている場所がないため、置けません。';

  await fresh('1', {}, async (page) => {
    let r = await attempt(page, 'addFurniture', 'drawercase', { onto: 'f-closet', cell: 'cl3' });
    let f = await where(page, r.value);
    const selected = (await sel(page)).furnitureId;
    check('1. addFurniture(type, { onto: 押し入れ, cell: 下段 }) puts it in, turned like it, beside the 引き出しケース there',
      r.ok && f?.name === '引き出しケース 2' && f.x === -122.5 && f.z === 17 && f.rotation === 90 && f.restsOn === 'f-closet'
        && f.restsIn === 'cl3' && f.cell === 'cl3' && selected === r.value, { r, f, selected });
    r = await attempt(page, 'addFurniture', 'drawercase', { onto: 'f-closet', cell: 'cl2' });
    f = await where(page, r.value);
    check('…into the empty 上段: at the front of the half facing the room, 93.12 cm up',
      r.ok && f?.x === -122.5 && f.z === -9.5 && f.rotation === 90 && f.cell === 'cl2' && near(f.y, 93.12), { r, f });
    r = await attempt(page, 'addFurniture', 'basket', { onto: 'f-colorbox', cell: 'cb2' });
    f = await where(page, r.value);
    check('…a ふた付きのかご into the 2段目 of the カラーボックス at 270°, turned like it',
      r.ok && f?.x === 164.5 && f.z === -49 && f.rotation === 270 && f.restsOn === 'f-colorbox' && f.cell === 'cb2', { r, f });
  });

  // The plain sample, so that the 引き出しケース being added keeps its name in the reason.
  await fresh('2', { seed: 'sample' }, async (page) => {
    const count = () => page.evaluate(() => window.__t.state.furniture.length);
    const before = { n: await count(), w: await writes(page) };
    let r = await attempt(page, 'addFurniture', 'drawercase', { onto: 'f-bookshelf', cell: 'bs5' });
    check('2. a 引き出しケース turned like the 本棚 is too deep for its 5段目: refused, with the room there',
      refused(r, '「引き出しケース」は「本棚」の「5段目」（幅76.4cm・奥行き29.4cm・高さ33cm）に入らないため、置けません。'), r);
    r = await attempt(page, 'addFurniture', 'drawercase', { onto: 'f-chest', cell: 'ch2' });
    check('…nothing goes into a drawer of the タンス', refused(r, '「タンス」の「2段目」には置けません。'), r);
    r = await attempt(page, 'addFurniture', 'lidbox', { onto: 'f-colorbox', cell: 'cb1' });
    check('…a ふた付きの箱 is too wide for the 1段目 of the カラーボックス',
      refused(r, '「ふた付きの箱」は「カラーボックス」の「1段目」（幅39cm・奥行き28.7cm・高さ26.8cm）に入らないため、置けません。'), r);
    const after = { n: await count(), w: await writes(page) };
    check('…and nothing was added or written', after.n === before.n && after.w === before.w, { before, after });
  });
  await fresh('2', {}, async (page) => {
    const out = await fillCloset(page);
    const inside = await page.evaluate(() => {
      const s = window.__t.state;
      const m = window.__shimai.model;
      const boxes = m.cellChildrenOf(s.furniture.find((f) => f.id === 'f-closet'), 'cl3', s.furniture);
      return { n: boxes.length, overlapping: boxes.some((a) => boxes.some((b) => a !== b && m.overlaps(a, b))) };
    });
    const before = await writes(page);
    const again = await attempt(page, 'addFurniture', 'drawercase', { onto: 'f-closet', cell: 'cl3' });
    const after = await writes(page);
    check('…the 押し入れ\'s 下段 takes 6 to 12 引き出しケース in all, none overlapping, then refuses the next one',
      inside.n >= 6 && inside.n <= 12 && inside.n === out.added.length + 1 && !inside.overlapping && refused(out.refusal, FULL),
      { added: out.added.length, refusal: out.refusal, inside });
    check('…every time, writing nothing', refused(again, FULL) && after === before, { again, before, after });
  });

  await fresh('3', {}, async (page) => {
    const r = await attempt(page, 'moveFurniture', 'f-closet', { x: -130, z: -50 });
    const d = await where(page, 'f-dcase');
    check('3. moving the 押し入れ takes the 引き出しケース along, in its 下段',
      r.ok && d.x === -112.5 && d.z === -9.5 && d.rotation === 90 && d.cell === 'cl3', { r, d });
  });
  await fresh('3', {}, async (page) => {
    const r = await attempt(page, 'rotateFurniture', 'f-closet', 90);
    const c = await where(page, 'f-closet');
    const d = await where(page, 'f-dcase');
    check('…turning it turns the 引き出しケース with it, at the same spot of the 下段',
      r.ok && c.x === -95 && c.z === -95 && c.rotation === 180
        && d.x === -54.5 && d.z === -112.5 && d.rotation === 180 && d.cell === 'cl3', { r, c, d });
  });
  await fresh('3', {}, async (page) => {
    const r = await attempt(page, 'updateRoom', 'sample-room', { width: 300 });
    const c = await where(page, 'f-closet');
    const d = await where(page, 'f-dcase');
    check('…a narrower room pushes the 押し入れ in and the 引き出しケース goes along',
      r.ok && c.x === -110 && d.x === -92.5 && d.z === -9.5 && d.cell === 'cl3', { r, c, d });
  });
  await fresh('3', {}, async (page) => {
    const refusals = await page.evaluate(async () => {
      const A = window.__shimai.actions;
      const runs = [[-135, -50], [-130, -45], [-125, -40]].map(([x, z]) => A.moveFurniture('f-closet', { x, z }));
      const settled = await Promise.allSettled(runs);
      return settled.filter((s) => s.status === 'rejected').map((s) => s.reason?.message ?? String(s.reason));
    });
    const want = { x: -107.5, z: 0.5, rotation: 90, restsOn: 'f-closet', restsIn: 'cl3' };
    const d = await where(page, 'f-dcase');
    const kept = await stored(page, 'f-dcase');
    check('…three moves of the 押し入れ without waiting: the 引き出しケース ends where the last one puts it, in its 下段',
      refusals.length === 0 && d.x === want.x && d.z === want.z && d.cell === 'cl3' && JSON.stringify(kept) === JSON.stringify(want),
      { refusals, d, kept });
  });

  await fresh('4', {}, async (page) => {
    let r = await attempt(page, 'updateFurniture', 'f-closet', { height: 100 });
    let d = await where(page, 'f-dcase');
    check('4. a lower 押し入れ (100 cm) keeps the 引き出しケース in its 下段', r.ok && d.cell === 'cl3' && d.restsIn === 'cl3', { r, d });
    r = await attempt(page, 'updateFurniture', 'f-closet', { height: 90 });
    d = await where(page, 'f-dcase');
    const clash = await clashes(page, 'f-dcase');
    check('…at 90 cm the 下段 is too low for it: it stands on the floor, clear of the others',
      r.ok && d.restsOn === null && d.restsIn === null && d.support === null && clash.length === 0, { r, d, clash });
    check('…and says so', await toast(page, OUT));
  });
  const rows = (await loadSample()).furniture['f-closet'].layout.rows;
  const relayouts = [
    ['…so does a 下段 made 22.4 cm high (rows .4 / .5 / .1)', rows.map((row, i) => ({ ...row, h: [0.4, 0.5, 0.1][i] }))],
    ['…a 下段 made a drawer', rows.map((row) => ({ ...row, cells: row.cells.map((c) => (c.id === 'cl3' ? { ...c, kind: 'drawer' } : c)) }))],
    ['…and the 下段 row removed', rows.filter((row) => !row.cells.some((c) => c.id === 'cl3'))],
  ];
  for (const [label, next] of relayouts) {
    await fresh('4', {}, async (page) => {
      const r = await attempt(page, 'updateFurniture', 'f-closet', { layout: { rows: next } });
      const d = await where(page, 'f-dcase');
      const clash = await clashes(page, 'f-dcase');
      check(label, r.ok && d.restsOn === null && d.restsIn === null && d.support === null && clash.length === 0, { r, d, clash });
      check('…with the same notice', await toast(page, OUT));
    });
  }
  await fresh('4', {}, async (page) => {
    const moved = await attempt(page, 'moveFurniture', 'f-dcase', { x: -122.5, z: 18 });
    const r = await attempt(page, 'updateFurniture', 'f-closet', { width: 120 });
    const d = await where(page, 'f-dcase');
    const shown = await toastsNow(page);
    check('…a narrower 押し入れ (120 cm) pulls the 引き出しケース in, still in its 下段, without a notice',
      moved.ok && r.ok && d.x === -122.5 && d.z === -7 && d.cell === 'cl3' && !shown.some((t) => t.includes('床に')),
      { moved, r, d, shown });
  });
  await fresh('4', { withBasket: true }, async (page) => {
    const a = await attempt(page, 'addFurniture', 'lidbox', { onto: 'f-bookshelf' });
    const up = await where(page, a.value);
    const r = await attempt(page, 'updateFurniture', 'f-bookshelf', { depth: 20 });
    const lid = await where(page, a.value);
    const basket = await where(page, 'f-basket');
    const clash = [...await clashes(page, a.value), ...await clashes(page, 'f-basket')];
    check('…a shallower 本棚 (20 cm) puts the ふた付きの箱 on its top and the ふた付きのかご in its 5段目 on the floor',
      a.ok && up?.support === 'f-bookshelf' && up.restsIn === null && r.ok && lid.restsOn === null && lid.support === null
        && basket.restsOn === null && basket.restsIn === null && basket.support === null && clash.length === 0,
      { a, up, r, lid, basket, clash });
    check('…with one notice for both', await toast(page,
      '「ふた付きの箱」は「本棚」の上に載らなくなったため、床に下ろしました。「ふた付きのかご」は「本棚」の中に入らなくなったため、床に出しました。'));
  });

  await fresh('5', {}, async (page) => {
    const same = await attempt(page, 'updateRoom', 'sample-room', { height: 240 });
    const lower = await attempt(page, 'updateRoom', 'sample-room', { height: 230 });
    const d = await where(page, 'f-dcase');
    const shown = await toastsNow(page);
    check('5. the ceiling entered again, then lowered to 230 cm, leaves the 引き出しケース in the 押し入れ, without a notice',
      same.ok && lower.ok && d.cell === 'cl3' && d.restsIn === 'cl3' && !shown.some((t) => t.includes('床に')), { same, lower, d, shown });
  });

  await fresh('6', {}, async (page) => {
    const r = await attempt(page, 'deleteFurniture', 'f-closet', {});
    const out = await page.evaluate(() => {
      const s = window.__t.state;
      const d = s.furniture.find((f) => f.id === 'f-dcase');
      return {
        closet: s.furniture.some((f) => f.id === 'f-closet'), box: d && { x: d.x, z: d.z, restsOn: d.restsOn, restsIn: d.restsIn },
        items: s.items.filter((i) => i.furnitureId === 'f-dcase').map((i) => `${i.id}:${i.cellId}`).sort(),
      };
    });
    const close = !!out.box && Math.hypot(out.box.x + 122.5, out.box.z + 9.5) <= 20;
    check('6. deleting the 押し入れ puts the 引き出しケース on the floor near where it was, its things still in it',
      r.ok && !out.closet && out.box?.restsOn === null && out.box.restsIn === null && close
        && JSON.stringify(out.items) === JSON.stringify(['i-dc-1:dc1', 'i-dc-2:dc2']), { r, out });
  });
  await fresh('6', {}, async (page) => {
    const r = await attempt(page, 'deleteFurniture', 'f-closet', { withChildren: true });
    const out = await page.evaluate(() => {
      const s = window.__t.state;
      const byId = new Map(s.furniture.map((f) => [f.id, f]));
      const mine = s.items.filter((i) => i.id === 'i-dc-1' || i.id === 'i-dc-2');
      return { box: s.furniture.some((f) => f.id === 'f-dcase'), kept: mine.length, orphans: mine.every((i) => window.__shimai.model.isOrphan(i, byId)) };
    });
    check('…withChildren deletes the 引き出しケース too and keeps マスク and 使い捨てカイロ as 場所が未設定',
      r.ok && !out.box && out.kept === 2 && out.orphans, { r, out });
  });
  await fresh('6', {}, async (page) => {
    const r = await attempt(page, 'deleteFurniture', 'f-closet', { withChildren: true, withItems: true });
    const out = await page.evaluate(() => {
      const s = window.__t.state;
      const gone = ['f-closet', 'f-dcase'];
      return { pieces: s.furniture.filter((f) => gone.includes(f.id)).length, inside: s.items.filter((i) => gone.includes(i.furnitureId)).length, items: s.items.length };
    });
    check('…withChildren + withItems deletes both and all seven things in them', r.ok && out.pieces === 0 && out.inside === 0 && out.items === 22, { r, out });
  });

  await fresh('7', {}, async (page) => {
    let r = await attempt(page, 'duplicateFurniture', 'f-dcase');
    let c = await where(page, r.value);
    check('7. a copy of the 引き出しケース goes into the same 下段, next to it',
      r.ok && c?.name === '引き出しケース 2' && c.x === -122.5 && c.z === 17 && c.rotation === 90 && c.cell === 'cl3', { r, c });
    r = await attempt(page, 'duplicateFurniture', 'f-closet');
    c = await where(page, r.value);
    const holding = await page.evaluate((id) => {
      const s = window.__t.state;
      return window.__shimai.model.childrenOf(s.furniture.find((f) => f.id === id), s.furniture).length;
    }, r.value);
    check('…a copy of the 押し入れ stands on the floor, holding nothing', r.ok && c?.restsOn === null && c.restsIn === null && holding === 0, { r, c, holding });
  });
  await fresh('7', {}, async (page) => {
    const full = await fillCloset(page);
    const r = await attempt(page, 'duplicateFurniture', 'f-dcase');
    const c = await where(page, r.value);
    check('…with the 下段 full, the copy stands on the floor',
      refused(full.refusal, FULL) && r.ok && c?.restsOn === null && c.restsIn === null && c.support === null, { full: full.added.length, r, c });
  });

  await fresh('8', {}, async (page) => {
    let r = await attempt(page, 'moveFurniture', 'f-dcase', { x: 500, z: 500 });
    let d = await where(page, 'f-dcase');
    check('8. moved to (500, 500), the 引き出しケース stays in its 下段, in the corner nearest that',
      r.ok && d.x === -122.5 && d.z === 18 && d.cell === 'cl3', { r, d });
    r = await attempt(page, 'moveFurniture', 'f-dcase', { restsOn: null });
    d = await where(page, 'f-dcase');
    check('…{ restsOn: null } puts it on the floor', r.ok && d.restsOn === null && d.restsIn === null && d.support === null, { r, d });
    r = await attempt(page, 'moveFurniture', 'f-dcase', { x: -122.5, z: -9.5, restsOn: 'f-closet', restsIn: 'cl3' });
    d = await where(page, 'f-dcase');
    check('…{ restsOn: 押し入れ, restsIn: 下段 } puts it back in', r.ok && d.x === -122.5 && d.z === -9.5 && d.cell === 'cl3', { r, d });
  });
  await fresh('8', {}, async (page) => {
    const a = await attempt(page, 'addFurniture', 'drawercase', { onto: 'f-closet', cell: 'cl3' });
    const r = await attempt(page, 'moveFurniture', a.value, { x: -122.5, z: -5 });
    const c = await where(page, a.value);
    const clash = await clashes(page, a.value);
    check('…one moved onto the other in the 下段 stays at the nearest free spot there',
      a.ok && r.ok && c?.x === -122.5 && c.z === 17 && c.cell === 'cl3' && clash.length === 0, { a, r, c, clash });
  });

  await fresh('9', { withBasket: true }, async (page) => {
    let r = await attempt(page, 'rotateFurniture', 'f-dcase', 90);
    let d = await where(page, 'f-dcase');
    check('9. the 引き出しケース turns in its 下段 and stays where it is',
      r.ok && d.rotation === 180 && d.x === -122.5 && d.z === -9.5 && d.cell === 'cl3', { r, d });
    r = await attempt(page, 'rotateFurniture', 'f-basket', 90);
    const b = await where(page, 'f-basket');
    check('…the ふた付きのかご does not turn where it would not fit the 5段目 of the 本棚',
      refused(r, 'この向きにすると「本棚」の「5段目」に入りません。') && b.rotation === 0 && b.cell === 'bs5', { r, b });
    r = await attempt(page, 'updateFurniture', 'f-dcase', { height: 86 });
    d = await where(page, 'f-dcase');
    check('…a 引き出しケース made taller than the 下段 is refused with the reason',
      refused(r, '「引き出しケース」は「押し入れ」の「下段」（幅162cm・奥行き74cm・高さ85.1cm）に入らないため、置けません。') && d.height === 30, { r, d });
    r = await attempt(page, 'updateFurniture', 'f-dcase', { name: '衣装ケース' });
    d = await where(page, 'f-dcase');
    check('…a new name alone goes through', r.ok && d.name === '衣装ケース' && d.cell === 'cl3', { r, d });
  });

  await fresh('10', {}, async (page) => {
    let r = await attempt(page, 'placeFurniture', 'f-dcase', 'f-closet', 'cl2');
    let d = await where(page, 'f-dcase');
    check('10. placeFurniture(…, 押し入れ, 上段) moves the 引き出しケース to the front of the 上段, 93.12 cm up',
      r.ok && d.x === -122.5 && d.z === -9.5 && d.rotation === 90 && d.cell === 'cl2' && near(d.y, 93.12), { r, d });
    r = await attempt(page, 'placeFurniture', 'f-dcase', 'f-bookshelf', 'bs4');
    d = await where(page, 'f-dcase');
    check('…the 4段目 of the 本棚 is refused with the reason, and it stays',
      refused(r, '「引き出しケース」は「本棚」の「4段目」（幅76.4cm・奥行き29.4cm・高さ33cm）に入らないため、置けません。') && d.cell === 'cl2', { r, d });
    r = await attempt(page, 'placeFurniture', 'f-dcase', 'f-chest');
    d = await where(page, 'f-dcase');
    check('…onto the タンス: on its top, turned like it', r.ok && d.support === 'f-chest' && d.restsIn === null && d.rotation === 0, { r, d });
    r = await attempt(page, 'placeFurniture', 'f-dcase', null);
    d = await where(page, 'f-dcase');
    check('…null: on the floor', r.ok && d.restsOn === null && d.restsIn === null && d.support === null, { r, d });
    r = await attempt(page, 'placeFurniture', 'f-dcase', 'f-closet', 'cl3');
    const before = await writes(page);
    const again = await attempt(page, 'placeFurniture', 'f-dcase', 'f-closet', 'cl3');
    const after = await writes(page);
    d = await where(page, 'f-dcase');
    check('…into the 下段, and the same place again writes nothing', r.ok && again.ok && after === before && d.cell === 'cl3', { r, again, before, after, d });
  });
  await fresh('10', {}, async (page) => {
    // The タンス (0°, 80 cm high) with a ふた付きの箱 25 cm right of its centre, put through 置き場所 onto the デスク (270°) and
    // into the 押し入れ (90°): turned like them for the check, it still holds the box, so both are refused.
    const lid = await attempt(page, 'addFurniture', 'lidbox', { onto: 'f-chest' });
    const moved = await attempt(page, 'moveFurniture', lid.value, { x: 70, z: -112.5 });
    const low = await attempt(page, 'updateFurniture', 'f-chest', { height: 80 });
    const before = await writes(page);
    const top = await attempt(page, 'placeFurniture', 'f-chest', 'f-desk');
    const cell = await attempt(page, 'placeFurniture', 'f-chest', 'f-closet', 'cl3');
    const after = await writes(page);
    const chest = await where(page, 'f-chest');
    const box = await where(page, lid.value);
    check('…a タンス holding a box is refused onto the デスク and into the 押し入れ, whatever their turn',
      lid.ok && moved.ok && low.ok && refused(top, '「タンス」の上に箱などが載っているため、ほかの家具の上には置けません。')
        && refused(cell, '「タンス」の上や中に箱などがあるため、ほかの家具の中には置けません。') && after === before
        && chest.restsOn === null && chest.rotation === 0 && box.support === 'f-chest' && box.x === 70,
      { lid, moved, low, top, cell, before, after, chest, box });
  });

  await fresh('11', {}, async (page) => {
    await page.evaluate(() => window.__shimai.store.updateFurniture('f-dcase', { restsIn: 'zz' }));
    await until(page, () => window.__t.state.furniture.find((f) => f.id === 'f-dcase').restsIn === 'zz');
    const d = await where(page, 'f-dcase');
    check('11. a 引き出しケース whose cell is gone (elsewhere) counts as standing on the floor',
      d.restsOn === 'f-closet' && d.restsIn === 'zz' && d.support === null && d.cell === null && d.y === 0 && d.title === '引き出しケース', d);
    const r = await attempt(page, 'moveFurniture', 'f-dcase', { x: -122.5, z: -9.5 });
    const kept = await stored(page, 'f-dcase');
    check('…moving it stores it as floor-standing', r.ok && kept?.restsOn === null && kept.restsIn === null, { r, kept });
  });

  await fresh('12', {}, async (page) => {
    const steps = await page.evaluate(() => {
      const A = window.__shimai.actions;
      const now = () => ({ ...window.__t.state.selection });
      const out = [];
      A.selectFurniture('f-dcase');
      out.push(now());
      for (let i = 0; i < 3; i += 1) {
        A.back();
        out.push(now());
      }
      A.selectCell('f-dcase', 'dc2');
      out.push(now());
      A.back();
      out.push(now());
      return out;
    });
    const want = [
      { furnitureId: 'f-dcase', cellId: null, itemId: null },
      { furnitureId: 'f-closet', cellId: 'cl3', itemId: null },
      { furnitureId: 'f-closet', cellId: null, itemId: null },
      { furnitureId: null, cellId: null, itemId: null },
      { furnitureId: 'f-dcase', cellId: 'dc2', itemId: null },
      { furnitureId: 'f-dcase', cellId: null, itemId: null },
    ];
    check('12. back from the 引き出しケース goes to the 押し入れ\'s 下段, then the 押し入れ, then the overview; from its 2段目, to itself',
      JSON.stringify(steps) === JSON.stringify(want), steps);
    // Edit mode selects no 段 (setMode('edit') clears it): there back goes to the piece the box rests on or in.
    const edit = await page.evaluate(() => {
      const A = window.__shimai.actions;
      A.setMode('edit');
      A.selectFurniture('f-dcase');
      const picked = { ...window.__t.state.selection };
      A.back();
      return { mode: window.__t.state.mode, picked, after: { ...window.__t.state.selection } };
    });
    check('…in edit mode, back from the 引き出しケース goes to the 押し入れ', edit.mode === 'edit' && edit.picked.furnitureId === 'f-dcase'
      && JSON.stringify(edit.after) === JSON.stringify({ furnitureId: 'f-closet', cellId: null, itemId: null }), edit);
  });
  await fresh('12', { seed: await sampleWithCase() }, async (page) => {
    const steps = await page.evaluate(() => {
      const A = window.__shimai.actions;
      A.selectFurniture('f-case');
      A.back();
      return { ...window.__t.state.selection };
    });
    check('…back from the 小物ケース on the タンス still goes to the overview',
      steps.furnitureId === null && steps.cellId === null && steps.itemId === null, steps);
  });

  check('no console errors', seen.errors.length === 0, seen.errors);
  check('no requests to other hosts', seen.blocked.length === 0, seen.blocked);
  check('never two writes at once to one document', seen.concurrent.length === 0, seen.concurrent);
}

// 壁に付ける家具 and `y` (design §5): a piece resting on nothing hangs y cm above the floor. Added at its preset's height
// on the back wall, moved up and down between the floor and the ceiling (a new height too), let down by a lower
// ceiling, copied and added from マイ家具 at its height; on or in another piece it stands where that holds it, and a
// piece holding boxes stays down. Also a bed's 宮棚 grows the bed on the head side, the mattress staying where it is.
// Every check runs on a fresh page seeded with the sample plus a 小物ケース (f-case) on the タンス.
async function wallPieces() {
  const seen = { errors: [], blocked: [], concurrent: [] };
  async function fresh(label, options, run) {
    const app = await open({ seed: await sampleWithCase(), ...options });
    try {
      await run(app.page);
    } catch (error) {
      check(`${label}: crashed`, false, error.stack || String(error));
    } finally {
      await sleep(100);
      seen.errors.push(...app.consoleErrors.map((e) => `${label}: ${e}`));
      seen.blocked.push(...app.blockedRequests);
      seen.concurrent.push(...await app.page.evaluate(() =>
        Object.entries(window.__mockClaude?.stats.maxConcurrent ?? {}).filter(([, n]) => n > 1)).catch(() => []));
      await app.close();
    }
  }
  const attempt = (page, name, ...args) => page.evaluate(async ({ name, args }) => {
    try {
      const value = await window.__shimai.actions[name](...args);
      return { ok: true, value: value ?? null };
    } catch (e) {
      return { ok: false, code: e?.code ?? null, message: e?.message ?? String(e), errors: e?.errors ?? null };
    }
  }, { name, args });
  const refused = (r, text) => !!r && !r.ok && r.code === 'invalid' && JSON.stringify(r.errors) === JSON.stringify([text]);
  // The piece as shown and as stored: its pose, height above the floor (y as written, and where it stands) and size.
  const where = (page, id) => page.evaluate((fid) => {
    const s = window.__t.state;
    const m = window.__shimai.model;
    const f = s.furniture.find((x) => x.id === fid);
    const db = window.__shimai.store.getSnapshot().furniture.find((x) => x.id === fid);
    return f && {
      name: f.name, x: f.x, z: f.z, rotation: f.rotation, width: f.width, depth: f.depth, height: f.height,
      y: f.y ?? null, stands: m.effectiveY(f, s.furniture), restsOn: f.restsOn ?? null, restsIn: f.restsIn ?? null,
      storedY: db?.y ?? null,
    };
  }, id);
  const toast = (page, text) => until(page, (t) =>
    [...document.querySelectorAll('#toast-root .toast-text')].some((n) => n.textContent === t), text, 8000);
  const clashes = (page, id) => page.evaluate((fid) => {
    const s = window.__t.state;
    const f = s.furniture.find((x) => x.id === fid);
    return s.roomFurniture.filter((o) => window.__shimai.model.conflicts(f, o, s.furniture)).map((o) => o.name);
  }, id);
  const storedY = (page, id, y) => until(page, ({ fid, want }) =>
    window.__shimai.store.getSnapshot().furniture.find((x) => x.id === fid)?.y === want, { fid: id, want: y }, 10000);
  // The room x/z of a bed's main part (the mattress) centre.
  const mattress = (page, id) => page.evaluate((fid) => {
    const m = window.__shimai.model;
    const f = window.__t.state.furniture.find((x) => x.id === fid);
    const p = m.furnitureParts(f).find((x) => x.role === 'main');
    const c = m.localToRoom(f, (p.x0 + p.x1) / 2, (p.z0 + p.z1) / 2);
    return { x: Math.round(c.x * 10) / 10, z: Math.round(c.z * 10) / 10 };
  }, id);
  const WALL_Z = -135 + 15.5 / 2; // its back against the back wall of the 270 cm deep sample room

  await fresh('1', {}, async (page) => {
    const r = await attempt(page, 'addFurniture', 'wallshelf');
    const f = r.ok ? await where(page, r.value) : null;
    const clash = r.ok ? await clashes(page, r.value) : null;
    check('1. a 壁に付ける棚 is added at its preset\'s height (120 cm), on the back wall, resting on nothing',
      r.ok && f.y === 120 && f.stands === 120 && f.storedY === 120 && f.z === WALL_Z && f.rotation === 0 && f.restsOn === null, { r, f });
    check('…beside the 本棚 it would hit, above the タンス: clear of every piece', r.ok && clash.length === 0 && Math.abs(f.x) < 40, { f, clash });
    const sel = await page.evaluate(() => window.__t.state.selection.furnitureId);
    check('…and selected', sel === r.value, sel);
  });

  await fresh('2', {}, async (page) => {
    const id = (await attempt(page, 'addFurniture', 'wallshelf')).value;
    const ys = [];
    for (const y of [150, '160', 12.34, 300, -20]) {
      const r = await attempt(page, 'updateFurniture', id, { y });
      ys.push(r.ok ? (await where(page, id)).y : r);
    }
    check('2. updateFurniture({ y }) moves it up and down: 150, "160", 12.34 → 12.3, past the ceiling → 221 (240 − 19), below the floor → 0',
      JSON.stringify(ys) === JSON.stringify([150, 160, 12.3, 221, 0]), ys);
    await attempt(page, 'updateFurniture', id, { y: 100 });
    const bad = await attempt(page, 'updateFurniture', id, { y: 'abc' });
    const blank = await attempt(page, 'updateFurniture', id, { y: '' });
    const f = await where(page, id);
    check('…a y that is not a number is refused, and it stays', refused(bad, '床からの高さを数字で入力してください。')
      && refused(blank, '床からの高さを数字で入力してください。') && f.y === 100, { bad, blank, f });
    check('…the height it was given is the one stored', await storedY(page, id, 100), await where(page, id));
  });

  await fresh('3', {}, async (page) => {
    const id = (await attempt(page, 'addFurniture', 'wallshelf')).value;
    await attempt(page, 'updateFurniture', id, { y: 221 });
    let r = await attempt(page, 'updateFurniture', id, { height: 40 });
    let f = await where(page, id);
    check('3. a taller wall piece under the ceiling comes down to fit (y 221 → 200 at 40 cm)', r.ok && f.height === 40 && f.y === 200, { r, f });
    r = await attempt(page, 'updateFurniture', id, { height: 30, y: 230 });
    f = await where(page, id);
    check('…a new height and y together: the y fits under the new height (210)', r.ok && f.height === 30 && f.y === 210, { r, f });
    r = await attempt(page, 'updateFurniture', id, { height: 20 });
    f = await where(page, id);
    check('…a lower one leaves it where it hangs', r.ok && f.height === 20 && f.y === 210, { r, f });
  });

  await fresh('4', {}, async (page) => {
    const r = await attempt(page, 'updateFurniture', 'f-case', { y: 50, name: '小物ケースA' });
    const f = await where(page, 'f-case');
    check('4. on the タンス the 小物ケース ignores a y (the rest of the change goes)',
      r.ok && f.y === 0 && f.storedY === 0 && f.stands === 110 && f.restsOn === 'f-chest' && f.name === '小物ケースA', { r, f });
  });

  await fresh('5', {}, async (page) => {
    const id = (await attempt(page, 'addFurniture', 'basket')).value;
    await attempt(page, 'updateFurniture', id, { y: 40 });
    let f = await where(page, id);
    check('5. a ふた付きのかご on the floor can be raised (40 cm)', f.y === 40 && f.restsOn === null, f);
    let r = await attempt(page, 'placeFurniture', id, 'f-colorbox');
    f = await where(page, id);
    check('…put onto the カラーボックス through 置き場所 it stands on its top (y 0 written)',
      r.ok && f.restsOn === 'f-colorbox' && f.y === 0 && f.stands === 88, { r, f });
    r = await attempt(page, 'placeFurniture', id, null);
    f = await where(page, id);
    check('…back on the floor it stands on the floor', r.ok && f.restsOn === null && f.y === 0 && f.stands === 0, { r, f });
    await attempt(page, 'updateFurniture', id, { y: 30 });
    r = await attempt(page, 'moveFurniture', id, { x: -122.5, z: -9.5, restsOn: 'f-closet', restsIn: 'cl3' });
    f = await where(page, id);
    check('…raised again and dragged into the 押し入れ\'s 下段, it stands in it', r.ok && f.restsIn === 'cl3' && f.y === 0, { r, f });
    await attempt(page, 'placeFurniture', id, null);
    await attempt(page, 'updateFurniture', id, { y: 30 });
    r = await attempt(page, 'moveFurniture', id, { x: 165.5, z: -49, restsOn: 'f-colorbox' });
    f = await where(page, id);
    check('…and dragged onto the カラーボックス, on its top', r.ok && f.restsOn === 'f-colorbox' && f.y === 0 && f.stands === 88, { r, f });
    await attempt(page, 'placeFurniture', id, null);
    await attempt(page, 'updateFurniture', id, { y: 30 });
    r = await attempt(page, 'moveFurniture', id, { x: 0, z: 0 });
    f = await where(page, id);
    check('…dragged over the floor it keeps its height', r.ok && f.restsOn === null && f.x === 0 && f.z === 0 && f.y === 30, { r, f });
    const wallId = (await attempt(page, 'addFurniture', 'wallshelf')).value;
    r = await attempt(page, 'placeFurniture', wallId, 'f-colorbox');
    const w = await where(page, wallId);
    check('…a 壁に付ける棚 goes onto nothing', refused(r, '「壁の棚」は壁に付ける家具のため、ほかの家具の上や中には置けません。')
      && w.restsOn === null && w.y === 120, { r, w });
  });

  await fresh('6', {}, async (page) => {
    let r = await attempt(page, 'updateFurniture', 'f-chest', { y: 20 });
    let f = await where(page, 'f-chest');
    check('6. the タンス, with the 小物ケース on it, is not raised', refused(r, '「タンス」の上や中に箱などがあるため、床から浮かせられません。')
      && f.y === 0, { r, f });
    r = await attempt(page, 'updateFurniture', 'f-chest', { y: 0, width: 95 });
    f = await where(page, 'f-chest');
    check('…a y of 0 still goes with the rest of the change', r.ok && f.width === 95 && f.stands === 0, { r, f });
  });

  await fresh('7', {}, async (page) => {
    const id = (await attempt(page, 'addFurniture', 'wallshelf')).value;
    const r = await attempt(page, 'updateRoom', 'sample-room', { height: 130 });
    const f = await where(page, id);
    const room = await page.evaluate(() => window.__t.state.room.height);
    check('7. a lower ceiling (130 cm) lets the 壁の棚 down to fit (y 111)', r.ok && room === 130 && f.y === 111, { r, room, f });
    check('…and says so', await toast(page, '天井が低くなったため、「壁の棚」を下げました。'));
    const c = await where(page, 'f-case');
    check('…the 小物ケース on the タンス (top at 130) stays', c.restsOn === 'f-chest', c);
    const again = await attempt(page, 'updateRoom', 'sample-room', { height: 200 });
    const g = await where(page, id);
    check('…a higher one leaves it where it hangs', again.ok && g.y === 111, { again, g });
  });

  await fresh('8', {}, async (page) => {
    const a = (await attempt(page, 'addFurniture', 'wallshelf')).value;
    const b = (await attempt(page, 'addFurniture', 'wallshelf')).value;
    await attempt(page, 'updateFurniture', b, { y: 60 });
    const nameA = (await where(page, a)).name;
    const first = await page.evaluate((ids) => window.__t.state.furniture.find((f) => ids.includes(f.id)).name, [a, b]);
    const r = await attempt(page, 'updateRoom', 'sample-room', { height: 125 });
    const fa = await where(page, a);
    const fb = await where(page, b);
    check('8. two wall pieces past a lower ceiling (125 cm) come down; the one below it stays',
      r.ok && fa.y === 106 && fb.y === 60, { r, fa, fb });
    const c = await where(page, 'f-case');
    check('…the 小物ケース (top at 130) goes down to the floor', c.restsOn === null && c.stands === 0, c);
    check('…one notice for both, in one sentence', await toast(page, `天井が低くなったため、「小物ケース」を床に下ろし、「${nameA}」を下げました。`), nameA);
    await attempt(page, 'updateFurniture', b, { y: 120 });
    await attempt(page, 'updateFurniture', a, { y: 120 });
    const r2 = await attempt(page, 'updateRoom', 'sample-room', { height: 110 });
    const both = [(await where(page, a)).y, (await where(page, b)).y];
    check('…two of them: 「…」など2個', r2.ok && both.join() === '91,91', { r2, both });
    check('…in one notice', await toast(page, `天井が低くなったため、「${first}」など2個を下げました。`), first);
  });

  await fresh('9', {}, async (page) => {
    const id = (await attempt(page, 'addFurniture', 'wallshelf')).value;
    await attempt(page, 'updateFurniture', id, { y: 150 });
    const r = await attempt(page, 'duplicateFurniture', id);
    const f = await where(page, id);
    const c = r.ok ? await where(page, r.value) : null;
    const clash = r.ok ? await clashes(page, r.value) : null;
    check('9. a copy of the 壁の棚 hangs at its height (150), on the same wall, beside it',
      r.ok && c.y === 150 && c.storedY === 150 && c.z === WALL_Z && c.x !== f.x && clash.length === 0, { r, f, c, clash });
  });

  await fresh('10', {}, async (page) => {
    const id = (await attempt(page, 'addFurniture', 'wallshelf')).value;
    await attempt(page, 'updateFurniture', id, { y: 150, name: '飾り棚' });
    const t = await attempt(page, 'saveTemplate', id);
    const tpl = await page.evaluate((tid) => window.__t.state.templates.find((x) => x.id === tid) ?? null, t.value?.id);
    check('10. マイ家具に保存 keeps no height of its own (templates drop y)', t.ok && tpl && !('y' in tpl), { t, tpl });
    const r = await attempt(page, 'addFurniture', { template: t.value?.id });
    const f = r.ok ? await where(page, r.value) : null;
    check('…added from マイ家具 it hangs at the preset\'s height, on the back wall', r.ok && f.y === 120 && f.z === WALL_Z && f.restsOn === null, { r, f });
  });

  await fresh('11', {}, async (page) => {
    await page.evaluate(async () => {
      await window.__shimai.actions.updateRoom('sample-room', { height: 130 });
    });
    const r = await attempt(page, 'addFurniture', 'wallshelf');
    const f = r.ok ? await where(page, r.value) : null;
    check('11. in a 130 cm room a 壁に付ける棚 hangs under the ceiling (111 = 130 − 19)', r.ok && f.y === 111, { r, f });
  });

  await fresh('12', {}, async (page) => {
    const id = (await attempt(page, 'addFurniture', 'chestbed')).value;
    await attempt(page, 'moveFurniture', id, { x: 20, z: 0 });
    for (const rotation of [0, 90]) {
      if (rotation) await attempt(page, 'rotateFurniture', id, 90);
      const before = await mattress(page, id);
      const on = await page.evaluate((fid) => {
        const f = window.__t.state.furniture.find((x) => x.id === fid);
        return window.__shimai.model.applyBedPart(f, { part: 'miya', on: true });
      }, id);
      let r = await attempt(page, 'updateFurniture', id, on.patch);
      let f = await where(page, id);
      let after = await mattress(page, id);
      check(`12. a 宮棚 put on (turned ${rotation}°) grows the チェストベッド on the head side, the mattress staying`,
        r.ok && f.width === 224 && f.height === 110 && JSON.stringify(after) === JSON.stringify(before), { r, f, before, after });
      const off = await page.evaluate((fid) => {
        const g = window.__t.state.furniture.find((x) => x.id === fid);
        return window.__shimai.model.applyBedPart(g, { part: 'miya', on: false });
      }, id);
      r = await attempt(page, 'updateFurniture', id, off.patch);
      f = await where(page, id);
      after = await mattress(page, id);
      const summary = await page.evaluate((fid) => window.__shimai.model.bedSummary(window.__t.state.furniture.find((x) => x.id === fid)), id);
      check('…taken off again it is the bed it was, in the same place', r.ok && f.width === 200 && f.height === 88
        && summary.miya === null && JSON.stringify(after) === JSON.stringify(before), { r, f, summary, before, after });
    }
  });

  // Where each box under a bed stands from the mattress centre (room cm), and the cell it is in.
  const underMattress = (page, bed, ids) => page.evaluate(({ bid, list }) => {
    const m = window.__shimai.model;
    const s = window.__t.state;
    const b = s.furniture.find((x) => x.id === bid);
    const p = m.furnitureParts(b).find((x) => x.role === 'main');
    const c = m.localToRoom(b, (p.x0 + p.x1) / 2, (p.z0 + p.z1) / 2);
    const r2 = (v) => Math.round(v * 100) / 100;
    return list.map((id) => {
      const f = s.furniture.find((x) => x.id === id);
      return { dx: r2(f.x - c.x), dz: r2(f.z - c.z), restsIn: f.restsIn ?? null };
    });
  }, { bid: bed, list: ids });
  await fresh('13', {}, async (page) => {
    // A full ベッド下: as many 収納ボックス as go in. The 宮棚 put on, made deeper and taken off grows and shrinks the
    // bed on the head side; the boxes stay where they are under the mattress (with it when the room pushes it back).
    for (const [label, x, turn] of [['in the middle', 0, 0], ['turned 90°', 0, 90], ['its head against the right wall', 180 - 101, 0]]) {
      const bed = (await attempt(page, 'addFurniture', 'pipebed')).value;
      await attempt(page, 'moveFurniture', bed, { x: 0, z: 0 });
      if (turn) await attempt(page, 'rotateFurniture', bed, turn);
      await attempt(page, 'moveFurniture', bed, { x, z: 0 });
      const cell = await page.evaluate((bid) => window.__shimai.model.computeCells(window.__t.state.furniture
        .find((f) => f.id === bid)).find((c) => c.label === 'ベッド下').id, bed);
      const boxes = [];
      for (let i = 0; i < 24; i++) {
        const r = await attempt(page, 'addFurniture', 'openbox', { onto: bed, cell });
        if (!r.ok) break;
        boxes.push(r.value);
      }
      const before = await underMattress(page, bed, boxes);
      const steps = [];
      for (const change of [{ part: 'miya', on: true }, { part: 'miya', d: 30 }, { part: 'miya', on: false }]) {
        const res = await page.evaluate(({ bid, c }) => window.__shimai.model.applyBedPart(window.__t.state.furniture
          .find((f) => f.id === bid), c), { bid: bed, c: change });
        const r = await attempt(page, 'updateFurniture', bed, res.patch);
        const f = await where(page, bed);
        steps.push({ change, ok: r.ok, x: f.x, z: f.z, width: f.width, boxes: await underMattress(page, bed, boxes) });
      }
      const kept = steps.every((s) => s.ok && JSON.stringify(s.boxes) === JSON.stringify(before));
      check(`13. ${boxes.length} 収納ボックス in a パイプベッド's ベッド下 (${label}) stay where they are under the mattress as a 宮棚 goes on, gets deeper and comes off`,
        boxes.length >= 10 && before.every((b) => b.restsIn === cell) && kept, { boxes: boxes.length, before, steps });
      if (x) {
        check('…the room pushed the bed back from the wall (and the boxes with it)', steps[0].x < x, steps.map((s) => s.x));
      }
      const outs = await page.evaluate(() => [...document.querySelectorAll('#toast-root .toast-text')]
        .map((n) => n.textContent).filter((t) => t.includes('床に出しました')));
      check('…and none is put out on the floor', outs.length === 0, outs);
      for (const id of [...boxes, bed]) await attempt(page, 'deleteFurniture', id);
    }
  });

  await fresh('14', {}, async (page) => {
    // A ファイルボックス at each end of the ベッド下 of a すのこベッド whose head is against the right wall: the room pushes
    // the bed back as a 宮棚 goes on and gets deeper, and both boxes go with the mattress.
    const bed = (await attempt(page, 'addFurniture', 'slatbed')).value;
    await attempt(page, 'moveFurniture', bed, { x: 180 - 98, z: 0 });
    const cell = await page.evaluate((bid) => window.__shimai.model.computeCells(window.__t.state.furniture
      .find((f) => f.id === bid)).find((c) => c.label === 'ベッド下').id, bed);
    const ends = [];
    for (const side of [-1, 1]) {
      const id = (await attempt(page, 'addFurniture', 'filebox', { onto: bed, cell })).value;
      const p = await page.evaluate(({ bid, fid, cid, s }) => {
        const m = window.__shimai.model;
        const list = window.__t.state.furniture;
        const b = list.find((x) => x.id === bid);
        const f = list.find((x) => x.id === fid);
        const c = m.findCell(b, cid);
        return m.localToRoom(b, s < 0 ? c.x0 + 6 : c.x1 - 6, m.toLocal(b, f.x, f.z).lz);
      }, { bid: bed, fid: id, cid: cell, s: side });
      await attempt(page, 'moveFurniture', id, { x: p.x, z: p.z, restsOn: bed, restsIn: cell });
      ends.push(id);
    }
    const before = await underMattress(page, bed, ends);
    const steps = [];
    for (const change of [{ part: 'miya', on: true }, { part: 'miya', d: 40 }, { part: 'miya', on: false }]) {
      const res = await page.evaluate(({ bid, c }) => window.__shimai.model.applyBedPart(window.__t.state.furniture
        .find((f) => f.id === bid), c), { bid: bed, c: change });
      const r = await attempt(page, 'updateFurniture', bed, res.patch);
      steps.push({ change, ok: r.ok, x: (await where(page, bed)).x, boxes: await underMattress(page, bed, ends) });
    }
    check('14. a ファイルボックス at each end of a すのこベッド\'s ベッド下 (head against the right wall) stays where it is under the mattress',
      Math.abs(before[0].dx) > 80 && Math.abs(before[1].dx) > 80 && before.every((b) => b.restsIn === cell)
        && steps[0].x < 180 - 98 && steps.every((s) => s.ok && JSON.stringify(s.boxes) === JSON.stringify(before)), { before, steps });
  });

  check('no console errors', seen.errors.length === 0, seen.errors);
  check('no requests to other hosts', seen.blocked.length === 0, seen.blocked);
  check('never two writes at once to one document', seen.concurrent.length === 0, seen.concurrent);
}

// Rooms of other shapes (rooms.outline, design 2026-11-05 §2 and §7, D1–D4). setRoomShape saves an outline and moves
// every piece resting on nothing that it leaves outside (a wall piece at its height) to the nearest spot inside, with
// what rests on or in it; an outline that is no shape, or that a piece would not fit, is refused. updateRoom and addRoom
// never save an outline, and a shaped room changes its size only through it. rotateFurnitureTo turns a piece to whole
// degrees and alignFurniture puts it against the nearest wall at its height; a turned support keeps its boxes; a new
// wall piece starts from the middle of the back wall; in edit mode back goes from a box to the piece it rests on or in.
// Every check runs on a fresh page.
async function roomShapes() {
  const seen = { errors: [], blocked: [], concurrent: [] };
  const concurrent = (page) => page.evaluate(() =>
    Object.entries(window.__mockClaude?.stats.maxConcurrent ?? {}).filter(([, n]) => n > 1)).catch(() => []);
  async function fresh(label, seed, run, options = {}) {
    const app = await open({ seed, ...options });
    try {
      await run(app.page, app);
    } catch (error) {
      check(`${label}: crashed`, false, error.stack || String(error));
    } finally {
      await sleep(100);
      seen.errors.push(...app.consoleErrors.map((e) => `${label}: ${e}`));
      seen.blocked.push(...app.blockedRequests);
      seen.concurrent.push(...await concurrent(app.page));
      await app.close();
    }
  }
  // An action's outcome, with the errors of a refusal: { code: 'invalid', errors: [text] }.
  const attempt = (page, name, ...args) => page.evaluate(async ({ name, args }) => {
    try {
      const value = await window.__shimai.actions[name](...args);
      return { ok: true, value: value ?? null };
    } catch (e) {
      return { ok: false, code: e?.code ?? null, message: e?.message ?? String(e), errors: e?.errors ?? null };
    }
  }, { name, args });
  const refused = (r, text) => !!r && !r.ok && r.code === 'invalid' && JSON.stringify(r.errors) === JSON.stringify([text]);
  const writes = (page) => page.evaluate(() => window.__mockClaude.stats.writes);
  const near = (a, b) => typeof a === 'number' && Math.abs(a - b) <= 1e-6;
  const at = (p, x, z) => !!p && near(p.x, x) && near(p.z, z);
  // The sample room as shown (outline null when it has none) and as stored.
  const room = (page) => page.evaluate(() => {
    const r = window.__t.state.room;
    const doc = window.__mockClaude.dump()['rooms/sample-room'];
    return {
      outline: r?.outline ?? null, width: r?.width, depth: r?.depth, height: r?.height, name: r?.name, updatedAt: r?.updatedAt,
      stored: { outline: doc?.outline ?? null, width: doc?.width, depth: doc?.depth },
    };
  });
  const sameOutline = (a, b) => Array.isArray(a) && a.length === b.length
    && a.every((p, i) => p.id === b[i].id && near(p.x, b[i].x) && near(p.z, b[i].z));
  // Until the room shows an outline (up to 10 s, as for any write reaching the store).
  const shaped = (page) => until(page, () => Array.isArray(window.__t.state.room?.outline), null, 10000);
  // A piece as shown: its pose, its height above the floor (as shown and as stored), what it rests on or in, whether it
  // is inside the room's outline, and the pieces it is in the way of (conflicts) or overlaps on the floor plan.
  const where = (page, id) => page.evaluate((fid) => {
    const s = window.__t.state;
    const m = window.__shimai.model;
    const f = s.furniture.find((x) => x.id === fid);
    const db = window.__shimai.store.getSnapshot().furniture.find((x) => x.id === fid);
    const others = s.roomFurniture.filter((o) => o.id !== fid);
    return f && {
      name: f.name, x: f.x, z: f.z, rotation: f.rotation, y: f.y ?? null, storedY: db?.y ?? null, restsOn: f.restsOn ?? null,
      support: m.surfaceOf(f, s.furniture), cell: m.cellOf(f, s.furniture)?.id ?? null, inside: m.fitsAt(f, s.room),
      clash: others.filter((o) => m.conflicts(f, o, s.furniture)).map((o) => o.name),
      overlapping: others.filter((o) => m.overlaps(f, o)).map((o) => o.name),
    };
  }, id);
  // Every piece of the room as shown, or of the room in a seed: { id: { x, z, rotation } }.
  const poses = (page) => page.evaluate(() => Object.fromEntries(window.__t.state.roomFurniture
    .map((f) => [f.id, { x: f.x, z: f.z, rotation: f.rotation }])));
  const seeded = (seed) => Object.fromEntries(Object.entries(seed.furniture)
    .map(([id, f]) => [id, { x: f.x, z: f.z, rotation: f.rotation ?? 0 }]));
  const samePoses = (a, b) => Object.keys(a).length === Object.keys(b).length
    && Object.entries(b).every(([id, p]) => at(a[id], p.x, p.z) && near(a[id].rotation, p.rotation));
  const toast = (page, text) => until(page, (t) =>
    [...document.querySelectorAll('#toast-root .toast-text')].some((n) => n.textContent === t), text, 8000);
  const toastsNow = async (page) => {
    await sleep(150);
    return page.evaluate(() => [...document.querySelectorAll('#toast-root .toast-text')].map((n) => n.textContent));
  };
  const corner = (id, x, z) => ({ id, x, z });
  const R = [corner('back', -180, -135), corner('right', 180, -135), corner('front', 180, 135), corner('left', -180, 135)];
  const L = [corner('back', -180, -135), corner('right', 180, -135), corner('cl0001', 180, 25), corner('cl0002', 40, 25),
    corner('front', 40, 135), corner('left', -180, 135)];
  const T = [corner('back', -180, -135), corner('right', 90, -135), corner('front', 180, 135), corner('left', -180, 135)];
  const N = [corner('back', -180, -135), corner('right', 180, -135), corner('front', 180, -35), corner('left', -180, -35)];
  const F = [corner('back', -180, -100), corner('right', 180, -100), corner('front', 180, 135), corner('left', -180, 135)];
  const CROSSING = [corner('a', 0, 0), corner('b', 300, 0), corner('c', 300, 300), corner('d', 0, 300), corner('e', 400, 150)];
  const SIZE_IN_SHAPE = 'この部屋の大きさは「形を直す」で変えてください。';

  await fresh('1', 'sample', async (page) => {
    const want = seeded(await sampleShaped('l'));
    let w = await writes(page);
    let r = await attempt(page, 'setRoomShape', 'sample-room', L);
    if (r.ok) await shaped(page);
    const rm = await room(page);
    let dw = (await writes(page)) - w;
    check('1. setRoomShape(L) on the sample writes the room once, with the outline L and 360 × 270 cm, and the デスク (+2)',
      r.ok && sameOutline(rm.outline, L) && sameOutline(rm.stored.outline, L) && rm.width === 360 && rm.depth === 270
        && rm.stored.width === 360 && rm.stored.depth === 270 && dw === 2, { r, rm, dw });
    const got = await poses(page);
    check('…every piece is where sampleShaped(\'l\') has it: the デスク moved inside, to (150, −35)', samePoses(got, want), { got, want });
    w = await writes(page);
    r = await attempt(page, 'setRoomShape', 'sample-room', L);
    dw = (await writes(page)) - w;
    check('…the same outline again writes nothing', r.ok && dw === 0, { r, dw });
  });

  await fresh('2', 'sample', async (page) => {
    const w = await writes(page);
    const small = await attempt(page, 'setRoomShape', 'sample-room', N);
    const crossing = await attempt(page, 'setRoomShape', 'sample-room', CROSSING);
    const rm = await room(page);
    const dw = (await writes(page)) - w;
    check('2. an outline 100 cm deep is refused: the 押し入れ would not fit it',
      refused(small, '「押し入れ」が入らなくなるため、部屋をこの形にはできません。'), small);
    check('…and one whose walls cross', refused(crossing, '壁どうしが交差しない形にしてください'), crossing);
    check('…writing nothing: the room still has no outline', dw === 0 && rm.outline === null && rm.stored.outline === null
      && rm.width === 360 && rm.depth === 270, { dw, rm });
    const want = seeded(await sampleShaped('trapezoid'));
    const r = await attempt(page, 'setRoomShape', 'sample-room', T);
    if (r.ok) await shaped(page);
    const got = await poses(page);
    const now = await room(page);
    check('…the 台形 T puts every piece where sampleShaped(\'trapezoid\') has it: the カラーボックス at (104, −28.5), the デスク at (103.5, 55.5)',
      r.ok && sameOutline(now.outline, T) && samePoses(got, want), { r, now, got, want });
  });

  await fresh('3', await sampleShaped('l'), async (page) => {
    // What a page of the previous version, knowing no outline, would write: the デスク where the rectangle allows it.
    await page.evaluate(() => window.__shimai.store.updateFurniture('f-desk', { x: 150, z: 40 }));
    await until(page, () => window.__t.state.furniture.find((f) => f.id === 'f-desk')?.z === 40, null, 10000);
    const out = await where(page, 'f-desk');
    const w = await writes(page);
    const r = await attempt(page, 'setRoomShape', 'sample-room', L);
    const desk = await where(page, 'f-desk');
    const dw = (await writes(page)) - w;
    check('3. the outline the room has, with the デスク left outside it at (150, 40): no room write, the デスク back inside at (150, −35) (+1)',
      at(out, 150, 40) && !out.inside && r.ok && at(desk, 150, -35) && desk.inside && dw === 1, { out, r, desk, dw });
  });

  await fresh('4', await sampleWithCase(), async (page) => {
    const w = await writes(page);
    const r = await attempt(page, 'setRoomShape', 'sample-room', F);
    const dw = (await writes(page)) - w;
    const p = await poses(page);
    const box = await where(page, 'f-case');
    check('4. setRoomShape(F) moves the 本棚, the タンス and the 押し入れ in, the 小物ケース with the タンス, still on it (+5)',
      r.ok && at(p['f-bookshelf'], -55, -85) && at(p['f-chest'], 45, -77.5) && at(p['f-closet'], -140, -15)
        && at(box, 60, -70) && box.support === 'f-chest' && dw === 5, { r, p, box, dw });
  });
  await fresh('4', await sampleInCloset({ withBasket: true }), async (page) => {
    const w = await writes(page);
    const r = await attempt(page, 'setRoomShape', 'sample-room', F);
    const dw = (await writes(page)) - w;
    const closet = await where(page, 'f-closet');
    const dcase = await where(page, 'f-dcase');
    const basket = await where(page, 'f-basket');
    check('…the 引き出しケース goes with the 押し入れ, still in its 下段, and the かご with the 本棚, still in its 5段目 (+6)',
      r.ok && at(closet, -140, -15) && at(dcase, -122.5, 25.5) && dcase.support === 'f-closet' && dcase.cell === 'cl3'
        && at(basket, -55, -83.5) && basket.support === 'f-bookshelf' && basket.cell === 'bs5' && dw === 6,
      { r, closet, dcase, basket, dw });
  });

  await fresh('5', await sampleShaped('l'), async (page) => {
    let w = await writes(page);
    const wider = await attempt(page, 'updateRoom', 'sample-room', { width: 400 });
    const deeper = await attempt(page, 'updateRoom', 'sample-room', { depth: '300', height: 230 });
    const same = await attempt(page, 'updateRoom', 'sample-room', { width: 360 });
    const outline = await attempt(page, 'updateRoom', 'sample-room', { outline: T });
    const big = await attempt(page, 'updateFurniture', 'f-desk', { width: 400 });
    let rm = await room(page);
    let dw = (await writes(page)) - w;
    check('5. a shaped room refuses a new width, and a new depth with a height', refused(wider, SIZE_IN_SHAPE)
      && refused(deeper, SIZE_IN_SHAPE), { wider, deeper });
    check('…the width it has goes through, and an outline given to updateRoom is left out', same.ok && outline.ok, { same, outline });
    check('…a デスク 400 cm wide does not fit the shape', refused(big, 'この部屋の形に収まらない大きさです。'), big);
    check('…writing nothing: still L, 360 × 270 × 240 cm', dw === 0 && sameOutline(rm.outline, L) && sameOutline(rm.stored.outline, L)
      && rm.width === 360 && rm.depth === 270 && rm.height === 240, { dw, rm });
    w = await writes(page);
    const r = await attempt(page, 'updateRoom', 'sample-room', { height: 250, name: 'L字の部屋' });
    if (r.ok) await until(page, () => window.__t.state.room?.height === 250, null, 10000);
    rm = await room(page);
    dw = (await writes(page)) - w;
    check('…a new height and name are written, the outline kept (+1)', r.ok && rm.height === 250 && rm.name === 'L字の部屋'
      && sameOutline(rm.outline, L) && sameOutline(rm.stored.outline, L) && dw === 1, { r, rm, dw });
  });
  await fresh('5', 'sample', async (page) => {
    const w = await writes(page);
    const patched = await attempt(page, 'updateRoom', 'sample-room', { outline: T });
    const rect = await attempt(page, 'setRoomShape', 'sample-room', R);
    const rm = await room(page);
    const dw = (await writes(page)) - w;
    check('…a room without an outline: updateRoom({ outline }) and setRoomShape with its own rectangle write nothing, and it has no outline still',
      patched.ok && rect.ok && dw === 0 && rm.outline === null && rm.stored.outline === null, { patched, rect, dw, rm });
    const added = await attempt(page, 'addRoom', { name: '新しい部屋', outline: L });
    const made = added.ok ? await page.evaluate((id) => {
      const r = window.__t.state.rooms.find((x) => x.id === id);
      const doc = window.__mockClaude.dump()[`rooms/${id}`];
      return { shown: r ? r.outline ?? null : 'missing', stored: doc ? doc.outline ?? null : 'missing' };
    }, added.value) : null;
    check('…and addRoom leaves an outline out', added.ok && made.shown === null && made.stored === null, { added, made });
  });
  await fresh('5', 'sample', async (page) => {
    const w = await writes(page);
    const shape = await attempt(page, 'setRoomShape', 'sample-room', L);
    const turn = await attempt(page, 'rotateFurnitureTo', 'f-chest', 30);
    const align = await attempt(page, 'alignFurniture', 'f-chest');
    const dw = (await writes(page)) - w;
    check('…read-only: setRoomShape, rotateFurnitureTo and alignFurniture are refused, writing nothing',
      [shape, turn, align].every((r) => !r.ok && r.code === 'read_only') && dw === 0, { shape, turn, align, dw });
  }, { mock: { canWrite: false } });

  await fresh('6', 'sample', async (page) => {
    let r = await attempt(page, 'rotateFurnitureTo', 'f-chest', 30);
    let chest = await where(page, 'f-chest');
    check('6. rotateFurnitureTo(タンス, 30) turns it to 30°, kept in the room at (45, −93.014428)',
      r.ok && chest.rotation === 30 && at(chest, 45, -93.01442841485013), { r, chest });
    let w = await writes(page);
    r = await attempt(page, 'rotateFurnitureTo', 'f-chest', 390);
    let dw = (await writes(page)) - w;
    check('…390 is the 30° it has: nothing written', r.ok && dw === 0, { r, dw });
    r = await attempt(page, 'alignFurniture', 'f-chest');
    chest = await where(page, 'f-chest');
    check('…alignFurniture puts it back against the back wall: 0° at (45, −112.5)', r.ok && chest.rotation === 0
      && at(chest, 45, -112.5), { r, chest });
    r = await attempt(page, 'rotateFurnitureTo', 'f-chest', 12.34);
    chest = await where(page, 'f-chest');
    check('…12.34 turns it to whole degrees: 12', r.ok && chest.rotation === 12, { r, chest });
    r = await attempt(page, 'rotateFurnitureTo', 'f-chest', ' 45 ');
    chest = await where(page, 'f-chest');
    check('…a string is read as a number: " 45 " → 45', r.ok && chest.rotation === 45, { r, chest });
    w = await writes(page);
    const bad = await page.evaluate(async () => {
      const out = [];
      for (const deg of ['x', '', null, undefined, true]) {
        try {
          await window.__shimai.actions.rotateFurnitureTo('f-chest', deg);
          out.push({ ok: true });
        } catch (e) {
          out.push({ ok: false, code: e?.code ?? null, errors: e?.errors ?? null });
        }
      }
      return out;
    });
    chest = await where(page, 'f-chest');
    dw = (await writes(page)) - w;
    check('…"x", "", null, undefined and true are refused, writing nothing', bad.length === 5
      && bad.every((b) => refused(b, '数字で入力してください。')) && chest.rotation === 45 && dw === 0, { bad, chest, dw });
  });
  await fresh('6', await sampleShaped('l'), async (page) => {
    let r = await attempt(page, 'rotateFurnitureTo', 'f-desk', 30);
    let desk = await where(page, 'f-desk');
    check('…in the L字, the デスク turned to 30° stays inside, at (113.038476, −35)', r.ok && desk.rotation === 30
      && at(desk, 113.038476, -35) && desk.inside, { r, desk });
    r = await attempt(page, 'alignFurniture', 'f-desk');
    desk = await where(page, 'f-desk');
    check('…alignFurniture puts its back on the nearest wall, the notch\'s: 180° at (113.038476, −5)', r.ok
      && desk.rotation === 180 && at(desk, 113.038476, -5) && desk.inside, { r, desk });
    r = await attempt(page, 'rotateFurniture', 'f-desk', 90);
    desk = await where(page, 'f-desk');
    check('…rotateFurniture(+90) turns it to 270°, inside the L', r.ok && desk.rotation === 270 && desk.inside, { r, desk });
  });
  await fresh('6', await sampleWithCase(), async (page) => {
    const w = await writes(page);
    const still = await attempt(page, 'alignFurniture', 'f-case');
    const dw = (await writes(page)) - w;
    check('…alignFurniture on the 小物ケース, on the タンス, writes nothing', still.ok && dw === 0, { still, dw });
    const lid = await attempt(page, 'addFurniture', 'lidbox', { onto: 'f-chest' });
    let box = lid.ok ? await where(page, lid.value) : null;
    check('…a ふた付きの箱 put on the タンス goes to (25, −113)', lid.ok && at(box, 25, -113) && box.support === 'f-chest', { lid, box });
    let r = await attempt(page, 'rotateFurnitureTo', 'f-chest', 30);
    let kase = await where(page, 'f-case');
    box = lid.ok ? await where(page, lid.value) : null;
    check('…the タンス turned to 30° carries both, turned with it: the 小物ケース to (61.740381, −94.019238), the ふた付きの箱 to (27.429492, −83.447441)',
      r.ok && at(kase, 61.740381, -94.019238) && kase.rotation === 30 && at(box, 27.429492, -83.447441) && box.rotation === 30,
      { r, kase, box });
    r = await attempt(page, 'updateFurniture', 'f-chest', { height: 100 });
    const shown = await toastsNow(page);
    kase = await where(page, 'f-case');
    box = lid.ok ? await where(page, lid.value) : null;
    check('…lowered to 100 cm, it keeps both where they were, on it and clear of each other, without a notice',
      r.ok && kase.restsOn === 'f-chest' && kase.support === 'f-chest' && box?.restsOn === 'f-chest' && box.support === 'f-chest'
        && at(kase, 61.740381, -94.019238) && at(box, 27.429492, -83.447441) && kase.clash.length === 0 && box.clash.length === 0
        && !shown.some((t) => t.includes('床に')), { r, kase, box, shown });
  });

  await fresh('7', await sampleShaped('trapezoid'), async (page) => {
    const r = await attempt(page, 'alignFurniture', 'f-colorbox');
    const box = await where(page, 'f-colorbox');
    check('7. in the 台形, alignFurniture puts the カラーボックス against the slanted wall: 288.434949° at (109.594092, −30.364697)',
      r.ok && near(box.rotation, 288.434949) && at(box, 109.594092, -30.364697) && box.inside, { r, box });
  });

  await fresh('8', 'sample', async (page) => {
    const added = await attempt(page, 'addFurniture', 'wallshelf');
    let shelf = added.ok ? await where(page, added.value) : null;
    check('8. a 壁に付ける棚 in the sample hangs at (10, −127.25), 120 cm up', added.ok && at(shelf, 10, -127.25) && shelf.y === 120,
      { added, shelf });
    const w = await writes(page);
    const r = await attempt(page, 'setRoomShape', 'sample-room', F);
    const dw = (await writes(page)) - w;
    const p = await poses(page);
    shelf = added.ok ? await where(page, added.value) : null;
    check('…setRoomShape(F) moves the 本棚, the タンス, the 押し入れ and the 壁の棚 in (+5)',
      r.ok && at(p['f-bookshelf'], -55, -85) && at(p['f-chest'], 45, -77.5) && at(p['f-closet'], -140, -15)
        && at(shelf, 10, -92.25) && dw === 5, { r, p, shelf, dw });
    check('…the 壁の棚 still 120 cm up, inside F and clear of every piece', shelf?.y === 120 && shelf.storedY === 120 && shelf.inside
      && shelf.clash.length === 0, shelf);
  });
  await fresh('8', await sampleShaped('l'), async (page) => {
    const added = await attempt(page, 'addFurniture', 'wallshelf');
    const id = added.value;
    const up = await attempt(page, 'updateFurniture', id, { y: 150 });
    let r = await attempt(page, 'rotateFurnitureTo', id, 30);
    let shelf = added.ok ? await where(page, id) : null;
    check('…in the L字, a 壁の棚 150 cm up turned to 30° comes off the back wall, to (10, −117.288303), still 150 cm up',
      added.ok && up.ok && r.ok && shelf.rotation === 30 && at(shelf, 10, -117.288303) && shelf.y === 150 && shelf.storedY === 150,
      { added, up, r, shelf });
    let w = await writes(page);
    r = await attempt(page, 'alignFurniture', id);
    let dw = (await writes(page)) - w;
    shelf = added.ok ? await where(page, id) : null;
    check('…alignFurniture hangs it on the back wall again: 0° at (10, −127.25), still 150 cm up (+1)', r.ok
      && shelf.rotation === 0 && at(shelf, 10, -127.25) && shelf.y === 150 && shelf.storedY === 150 && dw === 1, { r, shelf, dw });
    w = await writes(page);
    const both = await attempt(page, 'updateRoom', 'sample-room', { width: 300, height: 130 });
    dw = (await writes(page)) - w;
    shelf = added.ok ? await where(page, id) : null;
    check('…a new width with a lower ceiling is refused before the 壁の棚 is let down', refused(both, SIZE_IN_SHAPE)
      && shelf?.y === 150 && dw === 0, { both, shelf, dw });
    w = await writes(page);
    r = await attempt(page, 'updateRoom', 'sample-room', { height: 130 });
    if (r.ok) await until(page, () => window.__t.state.room?.height === 130, null, 10000);
    dw = (await writes(page)) - w;
    shelf = added.ok ? await where(page, id) : null;
    const rm = await room(page);
    check('…a ceiling at 130 cm lets it down to 111 cm, the outline kept (+2: the 壁の棚 and the room)', r.ok && shelf?.y === 111
      && shelf.storedY === 111 && rm.height === 130 && sameOutline(rm.outline, L) && dw === 2, { r, shelf, rm, dw });
    check('…with a notice', await toast(page, '天井が低くなったため、「壁の棚」を下げました。'));
  });
  await fresh('8', await sampleShaped('trapezoid'), async (page) => {
    const added = await attempt(page, 'addFurniture', 'wallshelf');
    const id = added.value;
    let shelf = added.ok ? await where(page, id) : null;
    check('…in the 台形, a new 壁の棚 hangs at (10, −127.25) too, 0°, 120 cm up, inside and clear of every piece', added.ok
      && at(shelf, 10, -127.25) && shelf.rotation === 0 && shelf.y === 120 && shelf.inside && shelf.clash.length === 0, { added, shelf });
    const up = await attempt(page, 'updateFurniture', id, { y: 150 });
    const moved = await attempt(page, 'moveFurniture', id, { x: 100, z: 0 });
    const r = await attempt(page, 'alignFurniture', id);
    shelf = added.ok ? await where(page, id) : null;
    check('…150 cm up and moved to (100, 0), alignFurniture hangs it on the slanted wall: 288.434949° at (124.147704, −8.049235), still 150 cm up, inside and clear of every piece',
      up.ok && moved.ok && r.ok && near(shelf.rotation, 288.434949) && at(shelf, 124.147704, -8.049235) && shelf.y === 150
        && shelf.storedY === 150 && shelf.inside && shelf.clash.length === 0, { up, moved, r, shelf });
  });

  await fresh('9', await sampleShaped('l'), async (page) => {
    const chest = await attempt(page, 'addFurniture', 'chest');
    const c = chest.ok ? await where(page, chest.value) : null;
    check('9. a タンス added in the L字 goes to (0, 0), inside the L and overlapping nothing', chest.ok && at(c, 0, 0) && c.inside
      && c.overlapping.length === 0, { chest, c });
    const added = await attempt(page, 'addFurniture', 'wallshelf');
    const shelf = added.ok ? await where(page, added.value) : null;
    check('…a 壁に付ける棚 starts from the middle of the back wall: beside the 本棚 at (10, −127.25), 0°, 120 cm up, inside and clear of every piece',
      added.ok && at(shelf, 10, -127.25) && shelf.rotation === 0 && shelf.y === 120 && shelf.storedY === 120 && shelf.inside
        && shelf.clash.length === 0, { added, shelf });
  });
  await fresh('9', await sampleShaped('cut'), async (page) => {
    const added = await attempt(page, 'addFurniture', 'wallshelf');
    const shelf = added.ok ? await where(page, added.value) : null;
    check('…so it does with a corner cut off', added.ok && at(shelf, 10, -127.25) && shelf.rotation === 0 && shelf.y === 120
      && shelf.inside && shelf.clash.length === 0, { added, shelf });
  });
  await fresh('9', 'sample', async (page) => {
    const r = await attempt(page, 'setRoomShape', 'sample-room', F);
    if (r.ok) await shaped(page);
    const added = await attempt(page, 'addFurniture', 'wallshelf');
    const shelf = added.ok ? await where(page, added.value) : null;
    check('…and in F, on its back wall at z −100: (10, −92.25), 120 cm up', r.ok && added.ok && at(shelf, 10, -92.25)
      && shelf.y === 120 && shelf.inside && shelf.clash.length === 0, { r, added, shelf });
  });

  await fresh('10', await sampleWithCase(), async (page) => {
    const steps = await page.evaluate(() => {
      const A = window.__shimai.actions;
      A.setMode('edit');
      A.selectFurniture('f-case');
      const out = [{ mode: window.__t.state.mode, ...window.__t.state.selection }];
      A.back();
      out.push({ ...window.__t.state.selection });
      A.back();
      out.push({ ...window.__t.state.selection });
      return out;
    });
    const want = [
      { mode: 'edit', furnitureId: 'f-case', cellId: null, itemId: null },
      { furnitureId: 'f-chest', cellId: null, itemId: null },
      { furnitureId: null, cellId: null, itemId: null },
    ];
    check('10. in edit mode, back from the 小物ケース on the タンス goes to the タンス, then to the room',
      JSON.stringify(steps) === JSON.stringify(want), steps);
  });
  await fresh('10', await sampleInCloset(), async (page) => {
    const steps = await page.evaluate(() => {
      const A = window.__shimai.actions;
      A.setMode('edit');
      A.selectFurniture('f-dcase');
      A.back();
      return { mode: window.__t.state.mode, ...window.__t.state.selection };
    });
    check('…and from the 引き出しケース in the 押し入れ, to the 押し入れ',
      JSON.stringify(steps) === JSON.stringify({ mode: 'edit', furnitureId: 'f-closet', cellId: null, itemId: null }), steps);
  });

  await fresh('11', 'sample', async (page) => {
    const before = await room(page);
    const w = await writes(page);
    await page.evaluate((outline) => window.__shimai.store.updateRoom('sample-room', { outline }), CROSSING);
    await until(page, (t) => window.__t.state.room?.updatedAt !== t, before.updatedAt, 10000);
    await sleep(300);
    const rm = await room(page);
    const dw = (await writes(page)) - w;
    check('11. a stored outline whose walls cross counts as none: no outline shown, 360 × 270 cm, nothing else written',
      Array.isArray(rm.stored.outline) && rm.stored.outline.length === 5 && rm.updatedAt !== before.updatedAt && rm.outline === null
        && rm.width === 360 && rm.depth === 270 && dw === 1, { rm, dw });
    const chest = await attempt(page, 'addFurniture', 'chest');
    const c = chest.ok ? await where(page, chest.value) : null;
    check('…a タンス added goes where it goes in the rectangle: (0, 0)', chest.ok && at(c, 0, 0) && c.inside
      && c.overlapping.length === 0, { chest, c });
    const before2 = await writes(page);
    const r = await attempt(page, 'setRoomShape', 'sample-room', L);
    if (r.ok) await shaped(page);
    const now = await room(page);
    const desk = await where(page, 'f-desk');
    const dw2 = (await writes(page)) - before2;
    check('…and the next shape starts from that rectangle: L written over it, the デスク moved inside (+2)', r.ok
      && sameOutline(now.outline, L) && sameOutline(now.stored.outline, L) && at(desk, 150, -35) && dw2 === 2, { r, now, desk, dw2 });
  });

  await fresh('12', 'sample', async (page, app) => {
    const other = await app.newPage();
    const w = await writes(other);
    const r = await attempt(page, 'setRoomShape', 'sample-room', L);
    const shown = r.ok && await until(other, (want) => {
      const s = window.__shimai.getState();
      const desk = s.furniture.find((f) => f.id === 'f-desk');
      return JSON.stringify(s.room?.outline) === JSON.stringify(want) && desk?.x === 150 && desk?.z === -35;
    }, L, 10000);
    await sleep(300);
    const dw = (await writes(other)) - w;
    seen.concurrent.push(...await concurrent(other));
    check('12. another page shows the L and the デスク at (150, −35) without writing anything itself', r.ok && shown && dw === 0,
      { r, shown, dw });
  });

  // 壁に沿わせる turns a piece to the angle of the wall nearest to it. One that fits the room as it is turned now but
  // would fit nowhere at that angle is refused, as a turn to it is, instead of being put through two walls: a shelf
  // 275 cm long at 60° beside the left wall would need 275 cm of the room's 270 cm depth at 90°.
  const longShelf = async () => {
    const seed = structuredClone(await loadSample());
    seed.furniture['f-long'] = {
      roomId: 'sample-room', type: 'custom', name: '長い棚', x: -98.25, z: 0, rotation: 60, width: 275, depth: 30, height: 40,
      color: '#f2f1ec', createdAt: 1793368809000, updatedAt: 1793368809000,
    };
    return seed;
  };
  await fresh('13', await longShelf(), async (page) => {
    let w = await writes(page);
    const r = await attempt(page, 'alignFurniture', 'f-long');
    let shelf = await where(page, 'f-long');
    let dw = (await writes(page)) - w;
    check('13. a shelf 275 cm long at 60° beside the left wall is not put against it: at 90° it fits nowhere in the room',
      refused(r, 'この向きにすると部屋に収まりません。') && shelf.rotation === 60 && at(shelf, -98.25, 0) && shelf.inside && dw === 0,
      { r, shelf, dw });
    const shape = await attempt(page, 'setRoomShape', 'sample-room', L);
    if (shape.ok) await shaped(page);
    w = await writes(page);
    const again = await attempt(page, 'alignFurniture', 'f-long');
    shelf = await where(page, 'f-long');
    dw = (await writes(page)) - w;
    check('…nor in the L字, where it stays as it is', shape.ok && refused(again, 'この向きにすると部屋に収まりません。')
      && shelf.rotation === 60 && at(shelf, -98.25, 0) && shelf.inside && dw === 0, { shape, again, shelf, dw });
  });

  // A piece moved while the room is being written keeps its new place (moved here on this page; a move from another
  // page arrives the same way): setRoomShape moves the pieces as they are once the room is written. The タンス moved
  // to (100, 0) fits F there; the 本棚 and the 押し入れ still go in.
  await fresh('14', 'sample', async (page) => {
    const w = await writes(page);
    const r = await page.evaluate(async (outline) => {
      const A = window.__shimai.actions;
      const done = await Promise.allSettled([A.setRoomShape('sample-room', outline), A.moveFurniture('f-chest', { x: 100, z: 0 })]);
      return done.map((d) => d.status);
    }, F);
    const p = await poses(page);
    const stored = await page.evaluate(() => (({ x, z }) => ({ x, z }))(window.__mockClaude.dump()['furniture/f-chest']));
    const dw = (await writes(page)) - w;
    check('14. the タンス moved to (100, 0) while F is being written stays there; the 本棚 and the 押し入れ go in (+4)',
      JSON.stringify(r) === JSON.stringify(['fulfilled', 'fulfilled']) && at(p['f-chest'], 100, 0) && at(stored, 100, 0)
        && at(p['f-bookshelf'], -55, -85) && at(p['f-closet'], -140, -15) && dw === 4, { r, p, stored, dw });
  });

  check('no console errors', seen.errors.length === 0, seen.errors);
  check('no requests to other hosts', seen.blocked.length === 0, seen.blocked);
  check('never two writes at once to one document', seen.concurrent.length === 0, seen.concurrent);
}

// 使用中 / 貸し出し中 (setItemStatus), then in a real page the store's backup helpers (photos read back from /_blob/
// by fetch and by <img>, which photos are stored, uploads as they are, putRecord) and the mock's downloads.
async function marks() {
  const app = await open({});
  const { page } = app;
  const item = (id) => page.evaluate((iid) => {
    const it = window.__t.state.items.find((x) => x.id === iid);
    return it ? { name: it.name, status: it.status, lentTo: it.lentTo, statusSince: it.statusSince, sample: it.sample, furnitureId: it.furnitureId } : null;
  }, id);
  const MISSING = '0'.repeat(32);
  try {
    // Days at 12:00 in the page's own time zone (Asia/Tokyo here), which decides what "today" is.
    const days = await page.evaluate(() => [-2, -1, 0, 1].map((offset) => {
      const d = new Date();
      d.setDate(d.getDate() + offset);
      d.setHours(12, 0, 0, 0);
      return d.getTime();
    }));
    const day = (offset) => days[offset + 2];
    const t0 = Date.now();
    let r = await act(page, 'setItemStatus', 'i-017', { status: 'inUse' });
    let it = await item('i-017');
    check('使用中にする: inUse since now, no lender, no longer a sample',
      r.ok && it.status === 'inUse' && it.statusSince >= t0 && it.statusSince <= Date.now() && it.lentTo === '' && it.sample === false, { r, it });
    r = await act(page, 'setItemStatus', 'i-010', { status: 'lent', lentTo: '  田中さん  ', since: day(-2) });
    it = await item('i-010');
    const doc = await page.evaluate(() => window.__mockClaude.dump()['items/i-010']);
    check('貸し出し中にする: the name trimmed, the chosen day kept',
      r.ok && it.status === 'lent' && it.lentTo === '田中さん' && it.statusSince === day(-2) && it.sample === false, { r, it });
    check('…stored as status, lentTo, statusSince (and sample: false)',
      doc.status === 'lent' && doc.lentTo === '田中さん' && doc.statusSince === day(-2) && doc.sample === false, doc);

    for (const [arg, message] of [
      [{ status: 'lent', lentTo: '鈴木さん', since: null }, '貸した日を入力してください'],
      [{ status: 'lent', lentTo: 'あ'.repeat(31), since: day(-1) }, '相手の名前は30文字以内にしてください'],
      [{ status: 'lent', since: day(1) }, '貸した日は今日までの日付にしてください'],
      [{ status: 'gone' }, '状態が正しくありません'],
    ]) {
      r = await act(page, 'setItemStatus', 'i-010', arg);
      check(`refused: ${message}`, !r.ok && r.code === 'invalid' && r.message === message, r);
    }
    it = await item('i-010');
    check('…and nothing changed', it.status === 'lent' && it.lentTo === '田中さん' && it.statusSince === day(-2), it);
    r = await act(page, 'setItemStatus', 'i-010', { status: 'lent', lentTo: '   ', since: day(0) });
    it = await item('i-010');
    check('貸し出し中 without a name, lent today', r.ok && it.status === 'lent' && it.lentTo === '' && it.statusSince === day(0), { r, it });

    r = await save(page, { id: 'i-017', name: 'ハサミ（大）', note: '', furnitureId: 'f-desk', cellId: 'dk1' });
    it = await item('i-017');
    check('an edit keeps the mark', r.ok && it.name === 'ハサミ（大）' && it.status === 'inUse', { r, it });
    r = await act(page, 'moveItem', 'i-017', 'f-chest', 'ch2');
    it = await item('i-017');
    check('a move keeps the mark', r.ok && it.furnitureId === 'f-chest' && it.status === 'inUse', { r, it });

    r = await act(page, 'setItemStatus', 'i-010', { status: null });
    it = await item('i-010');
    check('しまった: back to しまってある (no lender, no date)', r.ok && it.status === null && it.lentTo === '' && it.statusSince === 0, { r, it });
    r = await act(page, 'setItemStatus', 'i-017');
    check('…also with no options', r.ok && (await item('i-017')).status === null, r);
    r = await act(page, 'setItemStatus', 'i-001', { status: null });
    check('clearing a sample that has no mark leaves it a sample', r.ok && (await item('i-001')).sample === true, r);
    r = await act(page, 'setItemStatus', 'i-nope', { status: 'inUse' });
    check('an item that is gone', !r.ok && r.code === 'not_found' && r.message === 'この物は見つかりませんでした。ほかの画面で削除された可能性があります。', r);

    // The store's backup helpers where the page really fetches, draws and uploads.
    const photo = await page.evaluate(async (missing) => {
      const st = window.__shimai.store;
      const bytes = async (blob) => (blob ? [...new Uint8Array(await blob.arrayBuffer())] : null);
      const same = (a, b) => !!a && !!b && a.length === b.length && a.every((x, i) => x === b[i]);
      const up = await st.uploadPhoto(await window.__t.png(64, 48));
      const served = await bytes(await (await fetch(`/_blob/${up.id}`)).blob());
      const back = await st.readPhoto(up.id);
      const gone = await st.readPhoto(missing);
      const realFetch = window.fetch;
      window.fetch = () => Promise.reject(new TypeError('Failed to fetch'));
      let drawn;
      try {
        drawn = await st.readPhoto(up.id);
      } finally {
        window.fetch = realFetch;
      }
      const listed = [...await st.existingPhotoIds([up.id, missing])];
      window.__mockClaude.failNext('listAssets', 'unavailable');
      const probed = await st.existingPhotoIds([up.id, missing]);
      const restored = await st.restorePhoto(back);
      const again = await bytes(await (await fetch(`/_blob/${restored.id}`)).blob());
      return {
        id: up.id, readBack: same(await bytes(back), served), type: back?.type, gone,
        drawnType: drawn?.type ?? null, drawnSize: drawn?.size ?? 0, listed, probed: probed && [...probed],
        restoredSame: restored.id !== up.id && same(again, served),
      };
    }, MISSING);
    check('readPhoto: the very bytes the page serves at /_blob/<id>', photo.readBack && photo.type === 'image/jpeg', photo);
    check('…null for a photo that is gone', photo.gone === null, photo);
    check('…drawn through <img> as a JPEG when the page may not fetch', photo.drawnType === 'image/jpeg' && photo.drawnSize > 0, photo);
    check('existingPhotoIds from the asset list', photo.listed.length === 1 && photo.listed[0] === photo.id, photo);
    check('…and from GETs of /_blob/<id> when the list fails', photo.probed?.length === 1 && photo.probed[0] === photo.id, photo);
    check('restorePhoto uploads the bytes as they are', photo.restoredSame, photo);
    // The two 404s asked for above (readPhoto and the GET of the photo that is gone) are the browser's own log lines.
    const notFound = app.consoleErrors.filter((e) => e.includes('404'));
    check('…which logs only the two expected 404s', notFound.length === 2, app.consoleErrors);
    app.consoleErrors.splice(0, app.consoleErrors.length, ...app.consoleErrors.filter((e) => !e.includes('404')));

    const put = await page.evaluate(async () => {
      await window.__shimai.store.putRecord('items', 'i-put', { roomId: 'sample-room', furnitureId: 'f-chest', cellId: 'ch2', name: '戻した物', createdAt: 1, updatedAt: 2 });
      const it = window.__t.state.items.find((x) => x.id === 'i-put');
      return { name: it?.name, createdAt: it?.createdAt, updatedAt: it?.updatedAt, doc: window.__mockClaude.dump()['items/i-put'] };
    });
    check('putRecord: the document under its id, its times kept, shown at once',
      put.name === '戻した物' && put.createdAt === 1 && put.updatedAt === 2 && put.doc?.createdAt === 1, put);

    const dl = await page.evaluate(async () => {
      const downloads = await window.claude.use('downloads');
      const res = await downloads.save({ filename: 'しまいどころ_物の一覧_2026-11-01.csv', data: '﻿名前\r\n' });
      return { res, saved: window.__mockClaude.saved(), text: await window.__mockClaude.savedText(0) };
    });
    check('downloads.save in the page is recorded with its type and bytes',
      dl.res.status === 'saved' && dl.saved.length === 1 && dl.saved[0].type === 'text/csv' && dl.text === '﻿名前\r\n', dl);
    await finish(app);
  } finally {
    await app.close();
  }

  const ro = await open({ mobile: true, mock: { canWrite: false, downloads: false } });
  try {
    const r = await act(ro.page, 'setItemStatus', 'i-010', { status: 'inUse' });
    check('a read-only viewer cannot mark', !r.ok && r.code === 'read_only' && r.message === '閲覧のみのため、変更できません。', r);
    const none = await ro.page.evaluate(async () => (await window.claude.use('downloads')) === null);
    check('downloads: false → use("downloads") resolves null in the page', none);
    await finish(ro);
  } finally {
    await ro.close();
  }
}

// Doors and windows (design 2026-11-12): added to a wall, edited, taken away; kept, moved or refused when the room
// changes its size or its shape; never written by reading.
async function openings() {
  const app = await open({});
  const { page } = app;
  const attempt = (name, ...args) => page.evaluate(async ({ name, args }) => {
    try {
      const value = await window.__shimai.actions[name](...args);
      return { ok: true, value: value ?? null };
    } catch (e) {
      return { ok: false, code: e?.code ?? null, message: e?.message ?? String(e), errors: e?.errors ?? null };
    }
  }, { name, args });
  const refused = (r, text) => !!r && !r.ok && r.code === 'invalid' && JSON.stringify(r.errors) === JSON.stringify([text]);
  const writes = () => page.evaluate(() => window.__mockClaude.stats.writes);
  const shown = () => page.evaluate(() => window.__t.state.room?.openings ?? null);
  const stored = () => page.evaluate(() => window.__mockClaude.dump()['rooms/sample-room']?.openings ?? null);
  const count = (n) => until(page, (k) => (window.__t.state.room?.openings?.length ?? 0) === k, n, 10000);
  const field = (id, key, value) => until(page, ({ id, key, value }) =>
    window.__t.state.room?.openings?.find((o) => o.id === id)?.[key] === value, { id, key, value }, 10000);
  const M = await page.evaluate(() => window.__shimai.model.OPENING_MSG);
  const TOO_SMALL = 'ドアや窓が入らなくなるため、部屋をこの大きさにはできません。';
  try {
    check('the sample room has no doors or windows, and none are stored', await shown() === null && await stored() === null);
    const w0 = await writes();
    await page.evaluate(() => window.__shimai.actions.setMode('edit'));

    // adding
    let r = await attempt('addOpening', 'sample-room', 'back', 'door');
    check('addOpening gives the new door\'s id', r.ok && /^o[a-z0-9]{5}$/.test(r.value), r);
    const door = r.value;
    await count(1);
    let list = await shown();
    check('a 開き戸 80 × 200 in the middle of the back wall, opening inward, hinge on the left',
      JSON.stringify({ ...list[0], id: '' }) === JSON.stringify({ id: '', kind: 'door', wall: 'back', offset: 140, width: 80, height: 200, sill: 0, swing: 'in', hinge: 'left' }), list);
    check('…stored on the room in one write', JSON.stringify(await stored()) === JSON.stringify(list) && await writes() === w0 + 1, await writes() - w0);
    r = await attempt('addOpening', 'sample-room', 'right', 'window');
    const win = r.value;
    await count(2);
    list = await shown();
    check('a 腰窓 165 × 110, 90 above the floor, in the middle of the right wall',
      list[1]?.kind === 'window' && list[1].wall === 'right' && list[1].offset === 52.5 && list[1].width === 165 && list[1].height === 110 && list[1].sill === 90 && !('swing' in list[1]), list[1]);
    check('no such wall, no such kind, no such room: refused',
      refused(await attempt('addOpening', 'sample-room', 'nowall', 'door'), M.data)
      && refused(await attempt('addOpening', 'sample-room', 'back', 'gate'), M.data)
      && (await attempt('addOpening', 'nowhere', 'back', 'door')).code === 'not_found');

    // editing
    r = await attempt('updateOpening', 'sample-room', door, { offset: 20, hinge: 'right', swing: 'out' });
    await field(door, 'offset', 20);
    list = await shown();
    check('updateOpening moves the door and turns its swing', r.ok && list[0].offset === 20 && list[0].hinge === 'right' && list[0].swing === 'out' && list[0].width === 80, list[0]);
    const w1 = await writes();
    check('the same values again write nothing', (await attempt('updateOpening', 'sample-room', door, { offset: 20 })).ok && await writes() === w1);
    check('past the wall\'s end: refused', refused(await attempt('updateOpening', 'sample-room', door, { offset: 300 }), M.outside));
    check('too narrow: refused', refused(await attempt('updateOpening', 'sample-room', door, { width: 10 }), M.width));
    check('higher than the ceiling: refused', refused(await attempt('updateOpening', 'sample-room', win, { sill: 200 }), M.ceiling));
    check('a door stays on the floor and a window gets no swing',
      (await attempt('updateOpening', 'sample-room', door, { sill: 30 })).ok && (await attempt('updateOpening', 'sample-room', win, { swing: 'in' })).ok
      && (await shown())[0].sill === 0 && !('swing' in (await shown())[1]) && await writes() === w1, await shown());
    check('one that is not there: refused', (await attempt('updateOpening', 'sample-room', 'onone1', { offset: 30 })).code === 'not_found');
    check('nothing was written by the refusals', await writes() === w1, await writes() - w1);
    r = await attempt('addOpening', 'sample-room', 'back', 'slide');
    const slide = r.value;
    await count(3);
    check('a second one on the back wall goes beside the door', r.ok && (await shown())[2].offset === 135 && (await shown())[2].width === 90, (await shown())[2]);
    check('onto the door: refused', refused(await attempt('updateOpening', 'sample-room', slide, { offset: 60 }), M.overlap));

    // the room's size: kept where it fits, refused where one would have to go
    r = await attempt('updateRoom', 'sample-room', { width: 460 });
    await field(door, 'offset', 70);
    list = await shown();
    check('a wider room: the doors on the back wall keep their places in the room (50 farther from the corner)',
      r.ok && list[0].offset === 70 && list[2].offset === 185 && list[1].offset === 52.5, list.map((o) => o.offset));
    check('…and a room too narrow for them is refused', refused(await attempt('updateRoom', 'sample-room', { width: 100 }), TOO_SMALL));
    r = await attempt('updateRoom', 'sample-room', { width: 360 });
    await field(door, 'offset', 20);
    check('back to 360: back where they were', r.ok && (await shown())[2].offset === 135, await shown());
    r = await attempt('updateRoom', 'sample-room', { height: 190 });
    await until(page, () => window.__t.state.room?.height === 190, null, 10000);
    check('a lower ceiling leaves the list as it is', r.ok && (await shown())[0].height === 200, await shown());
    check('…the door is shown cut at the ceiling', await page.evaluate(() => {
      const p = window.__shimai.model.placedOpenings(window.__t.state.room)[0];
      return p.y1 === 190 && p.clipped === true;
    }));
    await attempt('updateRoom', 'sample-room', { height: 240 });
    await until(page, () => window.__t.state.room?.height === 240, null, 10000);

    // the room's shape
    const corner = (id, x, z) => ({ id, x, z });
    const SPLIT = [corner('back', -180, -135), corner('cmid01', -40, -135), corner('right', 180, -135), corner('front', 180, 135), corner('left', -180, 135)];
    r = await attempt('setRoomShape', 'sample-room', SPLIT);
    await field(slide, 'wall', 'cmid01');
    list = await shown();
    check('a corner put into the back wall: the door stays on the first part, the sliding door goes to the new wall',
      r.ok && list[0].wall === 'back' && list[0].offset === 20 && list[2].wall === 'cmid01' && list[2].offset === 5, list);
    const BIG = [corner('back', -200, -150), corner('cbig01', 200, -150), corner('cbig02', 200, 150), corner('cbig03', -200, 150)];
    r = await attempt('setRoomShape', 'sample-room', BIG);
    await count(1);
    list = await shown();
    check('walls that are gone take their doors and windows along; the back wall, moved, keeps its door at its distance',
      r.ok && list.length === 1 && list[0].id === door && list[0].wall === 'back' && list[0].offset === 20, list);

    // taking away
    r = await attempt('removeOpening', 'sample-room', door);
    await until(page, () => !window.__t.state.room?.openings, null, 10000);
    check('removeOpening takes the last one away: the room shows none and stores none', r.ok && await shown() === null && (await stored() ?? []).length === 0, await stored());
    check('one that is not there: refused', (await attempt('removeOpening', 'sample-room', door)).code === 'not_found');

    // read-only pages write nothing
    await page.evaluate(() => window.__shimai.actions.setMode('view'));
  } finally {
    await finish(app);
    await app.close();
  }
  const ro = await open({ mock: { canWrite: false } });
  try {
    const r = await ro.page.evaluate(() => window.__t.act('addOpening', 'sample-room', 'back', 'door'));
    check('a read-only page cannot add one', !r.ok && r.code === 'read_only', r);
  } finally {
    await finish(ro);
    await ro.close();
  }
  // Edits one right after another on a slow connection, where the page hears of its own write only after the write
  // is done: the list is one field written whole, so each edit has to start from what the one before wrote.
  const slow = await open({ mock: { writeLatency: 300, lateSnapshots: true } });
  try {
    const { page } = slow;
    const stored = () => page.evaluate(() => window.__mockClaude.dump()['rooms/sample-room']?.openings ?? []);
    await page.evaluate(() => window.__shimai.actions.setMode('edit'));
    const door = await page.evaluate(() => window.__shimai.actions.addOpening('sample-room', 'back', 'door'));
    let res = await page.evaluate(async (door) => {
      const a = window.__shimai.actions;
      const out = await Promise.allSettled([
        a.addOpening('sample-room', 'right', 'window'),
        a.updateOpening('sample-room', door, { swing: 'out' }),
        a.updateOpening('sample-room', door, { hinge: 'right' }),
        a.updateOpening('sample-room', door, { offset: 20 }),
      ]);
      return out.map((r) => r.status);
    }, door);
    let list = await stored();
    check('four edits sent together on a slow connection are all kept (a window added; the door\'s swing, hinge and place)',
      res.every((x) => x === 'fulfilled') && list.length === 2 && list[0].id === door && list[0].swing === 'out' && list[0].hinge === 'right'
      && list[0].offset === 20 && list[1].kind === 'window', { res, list });
    // one edit right after another has resolved (its snapshot has not come yet)
    await page.evaluate((door) => window.__shimai.actions.updateOpening('sample-room', door, { width: 70 }), door);
    await page.evaluate((door) => window.__shimai.actions.updateOpening('sample-room', door, { height: 190 }), door);
    list = await stored();
    check('…and so is an edit made as soon as the one before is saved', list[0].width === 70 && list[0].height === 190 && list.length === 2, list);
    // a new shape and an edit right behind it: the edit sees the new walls
    const corner = (id, x, z) => ({ id, x, z });
    const SPLIT = [corner('back', -180, -135), corner('cmid01', -40, -135), corner('right', 180, -135), corner('front', 180, 135), corner('left', -180, 135)];
    res = await page.evaluate(async ({ door, SPLIT }) => {
      const a = window.__shimai.actions;
      const out = await Promise.allSettled([
        a.setRoomShape('sample-room', SPLIT),
        a.addOpening('sample-room', 'cmid01', 'slide'),
        a.updateOpening('sample-room', door, { swing: 'in' }),
      ]);
      return out.map((r) => r.status + (r.reason ? `: ${r.reason.message}` : ''));
    }, { door, SPLIT });
    list = await stored();
    check('a new shape with two edits right behind it: the door on the first part, a sliding door on the new wall, the window',
      res.every((x) => x === 'fulfilled') && list.length === 3 && list[0].wall === 'back' && list[0].swing === 'in' && list[0].width === 70
      && list[1].kind === 'window' && list[2].kind === 'slide' && list[2].wall === 'cmid01', { res, list });
    await until(page, () => (window.__t.state.room?.openings?.length ?? 0) === 3, null, 10000);
    check('…and the page shows what is stored', JSON.stringify(await page.evaluate(() => window.__t.state.room.openings)) === JSON.stringify(list));
    // a room size and an edit together (a room without an outline again)
    await page.evaluate(() => window.__shimai.actions.setRoomShape('sample-room', window.__shimai.model.rectOutline(360, 270)));
    res = await page.evaluate(async (door) => {
      const a = window.__shimai.actions;
      const out = await Promise.allSettled([
        a.updateOpening('sample-room', door, { hinge: 'left' }),
        a.removeOpening('sample-room', door),
      ]);
      return out.map((r) => r.status);
    }, door);
    list = await stored();
    check('an edit and a removal together: the door is gone, the others stay', res.every((x) => x === 'fulfilled') && !list.some((o) => o.id === door) && list.length >= 1, { res, list });
  } finally {
    await finish(slow);
    await slow.close();
  }
}

// Sloped ceilings (design 2026-11-11 §2–§3): setRoomSlopes / setRoomSlope, their refusals, the notice, updateRoom and
// setRoomShape with slopes.
async function slopedCeilings() {
  const seen = { errors: [], blocked: [] };
  async function fresh(label, seed, run) {
    const app = await open({ seed });
    try {
      await run(app.page);
    } catch (error) {
      check(`${label}: crashed`, false, error.stack || String(error));
    } finally {
      await sleep(100);
      seen.errors.push(...app.consoleErrors.map((e) => `${label}: ${e}`));
      seen.blocked.push(...app.blockedRequests);
      await app.close();
    }
  }
  const attempt = (page, name, ...args) => page.evaluate(async ({ name, args }) => {
    try {
      return { ok: true, value: (await window.__shimai.actions[name](...args)) ?? null };
    } catch (e) {
      return { ok: false, code: e?.code ?? null, errors: e?.errors ?? null, message: e?.message ?? String(e) };
    }
  }, { name, args });
  const refused = (r, text) => !!r && !r.ok && r.code === 'invalid' && JSON.stringify(r.errors) === JSON.stringify([text]);
  const writes = (page) => page.evaluate(() => window.__mockClaude.stats.writes);
  // The sample room's slopes as shown (null: none) and as stored.
  const slopes = (page) => page.evaluate(() => ({
    shown: window.__t.state.room?.slopes ?? null,
    stored: window.__mockClaude.dump()['rooms/sample-room']?.slopes ?? null,
    height: window.__t.state.room?.height,
    outline: window.__t.state.room?.outline ?? null,
  }));
  const settled = (page, want) => until(page, (w) => JSON.stringify(window.__t.state.room?.slopes ?? null) === w, JSON.stringify(want), 8000);
  const toasts = async (page) => {
    await sleep(200);
    return page.evaluate(() => [...document.querySelectorAll('#toast-root .toast-text')].map((n) => n.textContent));
  };
  const BACK = { wall: 'back', low: 120, run: 140 };
  const FRONT = { wall: 'front', low: 100, run: 90 };

  await fresh('1', 'sample', async (page) => {
    const r = await attempt(page, 'setRoomSlopes', 'sample-room', [BACK]);
    check('1 setRoomSlopes saves a slope over the back wall', r.ok && await settled(page, [BACK]), { r, now: await slopes(page) });
    check('…stored as given', JSON.stringify((await slopes(page)).stored) === JSON.stringify([BACK]), await slopes(page));
    const t = await toasts(page);
    check('…tells which pieces reach above it (the 押し入れ and the 本棚: 2)',
      t.some((x) => /^「(押し入れ|本棚)」など2個が斜めの天井にぶつかっています。$/.test(x)), t);
    const pieces = await page.evaluate(() => window.__t.state.roomFurniture.map((f) => [f.id, f.x, f.z, f.y ?? 0]));
    const n = await writes(page);
    const again = await attempt(page, 'setRoomSlopes', 'sample-room', [{ wall: 'back', low: '120', run: 140 }]);
    await sleep(300);
    check('…the same slopes again write nothing', again.ok && await writes(page) === n, { again, before: n, after: await writes(page) });
    check('…no piece moved', JSON.stringify(await page.evaluate(() => window.__t.state.roomFurniture.map((f) => [f.id, f.x, f.z, f.y ?? 0]))) === JSON.stringify(pieces));

    check('2 a low under 30 is refused', refused(await attempt(page, 'setRoomSlopes', 'sample-room', [{ ...BACK, low: 20 }]), '壁ぎわの高さは30〜239cmで入力してください'));
    check('…a low at the height is refused', refused(await attempt(page, 'setRoomSlope', 'sample-room', 'back', { low: 240, run: 100 }), '壁ぎわの高さは30〜239cmで入力してください'));
    check('…a run under 10 is refused', refused(await attempt(page, 'setRoomSlope', 'sample-room', 'back', { low: 100, run: 5 }), '斜めの幅は10〜2000cmで入力してください'));
    check('…two on one wall are refused', refused(await attempt(page, 'setRoomSlopes', 'sample-room', [BACK, BACK]), '1つの壁に斜めの天井は1つまでです'));
    check('…a wall that is not there is refused', refused(await attempt(page, 'setRoomSlope', 'sample-room', 'nope', { low: 100, run: 50 }), '壁が見つかりませんでした。'));
    check('…an unknown room is not found', (await attempt(page, 'setRoomSlopes', 'nope', [BACK])).code === 'not_found');

    const f = await attempt(page, 'setRoomSlope', 'sample-room', 'front', FRONT);
    check('3 setRoomSlope adds the front wall\'s, in the outline\'s order', f.ok && await settled(page, [BACK, FRONT]), await slopes(page));
    const b = await attempt(page, 'setRoomSlope', 'sample-room', 'back', null);
    check('…null takes the back wall\'s away, the front stays', b.ok && await settled(page, [FRONT]), await slopes(page));

    check('4 a height at a slope\'s low is refused', refused(await attempt(page, 'updateRoom', 'sample-room', { height: 100 }),
      '斜めの天井の壁ぎわの高さが100cmなので、天井の高さは101cm以上にしてください'));
    const h = await attempt(page, 'updateRoom', 'sample-room', { height: 250, slopes: [] });
    await until(page, () => window.__t.state.room?.height === 250, null, 8000);
    const now = await slopes(page);
    check('…updateRoom changes the height and leaves the slopes alone', h.ok && now.height === 250 && JSON.stringify(now.shown) === JSON.stringify([FRONT]), { h, now });

    const flat = await attempt(page, 'setRoomSlopes', 'sample-room', []);
    check('5 [] makes the ceiling flat again', flat.ok && await until(page, () => !(window.__t.state.room?.slopes?.length), null, 8000), await slopes(page));
  });

  await fresh('6', await sampleSloped([{ wall: 'back', low: 120, run: 140 }, { wall: 'left', low: 150, run: 60 }]), async (page) => {
    // 角を足す on the back wall: the new wall (cn0001) is on its line and takes its slope; the left wall stays.
    const outline = [{ id: 'back', x: -180, z: -135 }, { id: 'cn0001', x: 0, z: -135 }, { id: 'right', x: 180, z: -135 },
      { id: 'front', x: 180, z: 135 }, { id: 'left', x: -180, z: 135 }];
    const r = await attempt(page, 'setRoomShape', 'sample-room', outline);
    const want = [{ wall: 'back', low: 120, run: 140 }, { wall: 'cn0001', low: 120, run: 140 }, { wall: 'left', low: 150, run: 60 }];
    check('6 a corner added on a sloped wall: both halves slope', r.ok && await settled(page, want), { r, now: await slopes(page) });
    // into an L: its notch walls cannot slope; the right wall can
    const L = [{ id: 'back', x: -180, z: -135 }, { id: 'right', x: 180, z: -135 }, { id: 'cl0001', x: 180, z: 25 }, { id: 'cl0002', x: 40, z: 25 },
      { id: 'front', x: 40, z: 135 }, { id: 'left', x: -180, z: 135 }];
    const l = await attempt(page, 'setRoomShape', 'sample-room', L);
    check('…into an L: the back and left keep theirs (cn0001 is gone)', l.ok
      && await settled(page, [{ wall: 'back', low: 120, run: 140 }, { wall: 'left', low: 150, run: 60 }]), { l, now: await slopes(page) });
    check('…a notch wall cannot slope', refused(await attempt(page, 'setRoomSlope', 'sample-room', 'cl0001', { low: 120, run: 60 }),
      'この壁の線が部屋の中を通るため、天井を斜めにできません。'));
    const ok = await attempt(page, 'setRoomSlope', 'sample-room', 'right', { low: 140, run: 80 });
    check('…the right wall can', ok.ok && await settled(page, [{ wall: 'back', low: 120, run: 140 }, { wall: 'right', low: 140, run: 80 },
      { wall: 'left', low: 150, run: 60 }]), await slopes(page));
  });

  await fresh('7', await sampleSloped(), async (page) => {
    const m = await page.evaluate(() => {
      const s = window.__t.state;
      const model = window.__shimai.model;
      return s.roomFurniture.filter((f) => model.hitsCeiling(f, s.room, new Map(s.furniture.map((o) => [o.id, o])))).map((f) => f.id).sort();
    });
    check('7 a seed with slopes: the 押し入れ and the 本棚 hit the ceiling', JSON.stringify(m) === JSON.stringify(['f-bookshelf', 'f-closet']), m);
  });

  check('no console errors', seen.errors.length === 0, seen.errors);
  check('no requests to other hosts', seen.blocked.length === 0, seen.blocked);
}

const SCENARIOS = { navigation, editing, sync: twoPages, readonly: readOnly, unknown: unknownPermission, local: localMode, noassets: noAssets, failures: failuresAndPhotos, environment, degraded, ontop: onTop, incell: inCell, wall: wallPieces, shape: roomShapes, slope: slopedCeilings, marks, openings };

const only = process.argv.slice(2);
const started = Date.now();
for (const [name, run] of Object.entries(SCENARIOS)) {
  if (only.length && !only.includes(name)) continue;
  console.log(`\n[${name}]`);
  try {
    await run();
  } catch (error) {
    failures += 1;
    console.log(`  ✗ crashed: ${error.stack || error}`);
  }
}
console.log(`\n${failures ? `FAILED (${failures})` : 'PASSED'} in ${((Date.now() - started) / 1000).toFixed(1)} s`);
process.exit(failures ? 1 : 0);
