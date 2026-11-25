// What moves in round 2, in the front views and the editor (design 2026-11-06 §5.1, §6, §7.5): the スライド棚 kind
// (offered after 棚 where the preset has trays, its lip and pull, a box that has to leave its row), この中に置く, and
// the wagon looks — すき間ワゴン (side: a closed panel per shelf, a handle), ランドリーワゴン (laundry: baskets in
// bars), おもちゃ収納 (bins) — on, and off when the kinds break their rule, with the editor's notes. A room of all 68
// presets (the 3D view is a stand-in: these are the page's own drawings and the editor). The すき間ワゴン's handle is
// painted under the labels it runs across (pixels: knobsOverLabels). Desktop 1440 × 900; phone 390 × 844 in the dark
// for the two wagons. Then 段と仕切り's delete warning on a low すき間ワゴン, on both and in both themes: the red veil
// over the warned row's label, the handle as before (pixels: veilOverLabels). Screenshots: test/out/moving68/. Exit
// code 1 on any failure.
//   node test/e2e/moving68.mjs            all
//   node test/e2e/moving68.mjs phone      only the sections whose name contains "phone" ("veil": the warnings)
import {
  model, checker, until, settle, shot, act, launchRoom, cleanRun, fid, openPiece, editPiece, layoutNotes, rowKind, pieceOf,
  watchToasts, toastLog, knobsOverLabels, veilOverLabels, ELEV, PREVIEW,
} from './round2-lib.mjs';

const only = process.argv[2] || '';
const { check, failures } = checker();
const OLD = model.PRESET_KEYS.slice(0, 46);
const DIR = 'moving68';
const N = {
  side: '棚は左の側面に開いています。棚を選ぶと、ワゴンごと手前に引き出されます。',
  sideOff: 'すべての段を、仕切りのない棚にすると、左の側面から出し入れするワゴンになります。',
  laundry: '引き出しは、細い枠に入ったかごになります。いちばん上のかごは枠の上に出ます。',
  laundryOff: '扉の段があると、かごではなく箱型のワゴンになります。',
  bins: '引き出しは、前板のないボックスになります。',
};
const kindLabel = (k) => (k === 'void' ? 'なし（収納なし）' : model.CELL_KINDS[k]?.label ?? k);

// The enabled options of the row's kind menu and of its first cell's (the cells opened), against kindsFor.
async function kindMenus(page, key, row = 0) {
  const card = page.locator('.ed-furnview .ed-layout .ed-rows > .ed-card').nth(row);
  const toggle = card.locator('.ed-disclosure');
  if (await toggle.getAttribute('aria-expanded') !== 'true') await toggle.click();
  await until(page, (r) => !document.querySelectorAll('.ed-furnview .ed-layout .ed-rows > .ed-card')[r]?.querySelector('.ed-cellsbox')?.hidden, row);
  const got = await card.evaluate((n) => {
    const opts = (sel) => (sel ? [...sel.options].filter((o) => !o.disabled).map((o) => o.textContent) : null);
    return { row: opts(n.querySelector('.ed-card-grid select')), cell: opts(n.querySelector('.ed-cellrow select')) };
  });
  const want = await page.evaluate(([id, r]) => {
    const { getState, model: m } = window.__shimai;
    return m.kindsFor(getState().furniture.find((x) => x.id === id), 'main', r);
  }, [fid(key), row]);
  return { ...got, want: want.map(kindLabel), kinds: want };
}

// The look of a front view: its data-look, the handle and bars, the cells' backgrounds.
const lookInfo = (page) => page.evaluate((sel) => {
  const root = document.querySelector(sel);
  const cs = (n) => getComputedStyle(n);
  return {
    look: root.getAttribute('data-look'),
    handles: root.querySelectorAll('.elev-handle').length,
    bars: root.querySelectorAll('.elev-bar').length,
    part: [...root.querySelectorAll('.elev-part')].map((p) => [cs(p).backgroundColor, cs(p).backgroundImage, cs(p).boxShadow]),
    shelves: [...root.querySelectorAll('.elev-cell[data-kind="shelf"]')].map((c) => cs(c).backgroundImage),
    drawers: [...root.querySelectorAll('.elev-cell[data-kind="drawer"]')].map((c) => cs(c).backgroundImage),
  };
}, ELEV);

async function desktop() {
  console.log('\n[desktop] 1440×900, light: a room of the 68 presets');
  // the room's own 収納ボックス has another name, so the one put into the レンジ台 is 「収納ボックス」
  const app = await launchRoom({ keys: model.PRESET_KEYS, scene: false, names: { openbox: '棚の上の収納ボックス' } });
  const { page } = app;
  try {
    // ---------------------------------------------------------------- the kind picker
    for (const key of ['kitchencounter', 'kitchenboard', 'binrack']) {
      check(`${model.PRESETS[key].label}: the editor`, await editPiece(page, key));
      const rowIdx = (await pieceOf(page, key)).layout.rows.findIndex((r) => r.cells.some((c) => ['shelf', 'tray'].includes(c.kind)));
      const menus = await kindMenus(page, key, Math.max(0, rowIdx));
      const i = menus.kinds.indexOf('shelf');
      check(`${model.PRESETS[key].label}: スライド棚 right after 棚 in the row's and the cell's kinds, as kindsFor`,
        i >= 0 && menus.kinds[i + 1] === 'tray' && JSON.stringify(menus.cell) === JSON.stringify(menus.want)
        && JSON.stringify(menus.row) === JSON.stringify(menus.want), menus);
    }
    for (const key of ['bookshelf', 'deskwagon', 'custom']) {
      check(`${model.PRESETS[key].label}: the editor`, await editPiece(page, key));
      const menus = await kindMenus(page, key, 0);
      check(`${model.PRESETS[key].label}: no スライド棚`, !menus.cell.includes('スライド棚') && !menus.row.includes('スライド棚')
        && JSON.stringify(menus.cell) === JSON.stringify(menus.want), menus);
    }

    // ---------------------------------------------------------------- キッチンボード's レンジ台 becomes a スライド棚
    check('キッチンボード: the editor', await editPiece(page, 'kitchenboard'));
    const kb = await pieceOf(page, 'kitchenboard');
    const range = model.computeCells(kb).find((c) => c.label === 'レンジ台');
    await watchToasts(page);
    const boxId = await page.evaluate(([id, cell]) => window.__shimai.actions.addFurniture('openbox', { onto: id, cell }), [fid('kitchenboard'), range.id]);
    const inCell = await until(page, ([b, c]) => window.__shimai.getState().furniture.find((x) => x.id === b)?.restsIn === c, [boxId, range.id]);
    check('…a 収納ボックス stands in its レンジ台', inCell);
    await editPiece(page, 'kitchenboard');
    await rowKind(page, range.row).selectOption('tray');
    check('…レンジ台 → スライド棚: stored as tray', await until(page, ([id, c]) => {
      const f = window.__shimai.getState().furniture.find((x) => x.id === id);
      return window.__shimai.model.findCell(f, c)?.kind === 'tray';
    }, [fid('kitchenboard'), range.id]));
    const evicted = 'は「キッチンボード」の中に入らなくなったため、床に出しました。';
    check('…the box goes to the floor, with the notice', await until(page, ([b]) => {
      const f = window.__shimai.getState().furniture.find((x) => x.id === b);
      return !!f && !f.restsOn && !f.restsIn;
    }, [boxId]) && await until(page, (t) => window.__toastLog.some((x) => x.includes(t)), `「収納ボックス」${evicted}`),
    await toastLog(page));
    const pv = await page.evaluate(([sel, c]) => {
      const cell = document.querySelector(`${sel} .ed-front-cell[data-c="${c}"]`);
      const pull = cell?.querySelector('.ed-front-pull');
      return { kind: cell?.dataset.kind ?? null, pull: pull ? getComputedStyle(pull).display : null,
        bg: cell ? getComputedStyle(cell).backgroundImage : null };
    }, [PREVIEW, range.id]);
    check('…the preview cell is a tray with its pull shown', pv.kind === 'tray' && pv.pull === 'block' && pv.bg.includes('linear-gradient'), pv);
    await page.locator('.ed-furnview .ed-layout').evaluate((n) => n.scrollIntoView({ block: 'start' }));
    await shot(page, DIR, 'kitchenboard-tray-editor');
    check('…its front view', await openPiece(page, 'kitchenboard'));
    const aria = await page.evaluate(([sel, c]) => document.querySelector(`${sel} .elev-cell[data-c="${c}"]`)?.getAttribute('aria-label'), [ELEV, range.id]);
    check('…the cell is named レンジ台（スライド棚）、0個', aria === 'レンジ台（スライド棚）、0個', aria);
    await shot(page, DIR, 'kitchenboard-tray-elev');

    // ---------------------------------------------------------------- この中に置く on キッチンカウンター
    check('キッチンカウンター: the editor', await editPiece(page, 'kitchencounter'));
    const inside = await page.evaluate(() => {
      const sec = [...document.querySelectorAll('.ed-furnview .ed-sec')].find((s) => s.querySelector('.ed-sec-title')?.textContent === 'この中に置く');
      return sec && !sec.hidden ? [...sec.querySelectorAll('select option')].map((o) => o.value) : null;
    });
    const kc = await pieceOf(page, 'kitchencounter');
    const kcCells = model.computeCells(kc);
    const doors = kcCells.filter((c) => c.kind === 'door').map((c) => c.id);
    check('…この中に置く lists its two doors, not the スライド棚 or the drawer', JSON.stringify(inside) === JSON.stringify(doors) && doors.length === 2
      && kcCells.some((c) => c.kind === 'tray') && kcCells.some((c) => c.kind === 'drawer'), { inside, doors });

    // ---------------------------------------------------------------- すき間ワゴン
    check('すき間ワゴン: its front view', await openPiece(page, 'gapwagon'));
    let look = await lookInfo(page);
    check('すき間ワゴン: data-look="side" and one handle', look.look === 'side' && look.handles === 1, look);
    check('…5 shelves drawn as closed panels with their side opening', look.shelves.length === 5 && look.shelves.every((b) => b.includes('linear-gradient')), look.shelves);
    // the handle runs across 4段目 (D): its tape and count are painted over it (review fix 11-06, fronts V1)
    let over = await knobsOverLabels(page);
    check('…its handle meets 4段目\'s tape and count, and is painted under them', over.knobs === 1 && over.lap > 0 && over.onTop === 0, over);
    await shot(page, DIR, 'gapwagon-elev');
    // back from a cell (ringed: is-recent), the handle stays under D's labels
    await act(page, 'selectCell', fid('gapwagon'), 'gapwagon-c2');
    await until(page, () => window.__shimai.getState().selection.cellId === 'gapwagon-c2');
    check('…back from its 2段目', await openPiece(page, 'gapwagon'));
    const recent = await page.evaluate((sel) => document.querySelector(`${sel} .elev-cell.is-recent`)?.dataset.c ?? null, ELEV);
    over = await knobsOverLabels(page);
    check('…2段目 ringed, the handle still under 4段目\'s labels', recent === 'gapwagon-c2' && over.lap > 0 && over.onTop === 0, { recent, ...over });
    check('すき間ワゴン: the editor', await editPiece(page, 'gapwagon'));
    let notes = await layoutNotes(page);
    check('…says how it opens', notes.look === N.side && notes.front === null, notes);
    // a 仕切り in its top row (the 区画 stepper): a plain wagon, the right shelf would be shut in; one shelf again: the look
    const topCard = page.locator('.ed-furnview .ed-layout .ed-rows > .ed-card').first();
    await topCard.getByRole('button', { name: '区画を増やす' }).click();
    check('…a 仕切り in its top row makes it a plain wagon', await until(page, (id) => {
      const f = window.__shimai.getState().furniture.find((x) => x.id === id);
      return f.layout.rows[0].cells.length === 2 && window.__shimai.model.lookOf(f) === null;
    }, fid('gapwagon')));
    notes = await layoutNotes(page);
    check('…the note says why', notes.look === N.sideOff, notes);
    check('…its front view', await openPiece(page, 'gapwagon'));
    look = await lookInfo(page);
    check('…no data-look, no handle', look.look === null && look.handles === 0, look);
    check('すき間ワゴン: the editor again', await editPiece(page, 'gapwagon'));
    await page.locator('.ed-furnview .ed-layout .ed-rows > .ed-card').first().getByRole('button', { name: '区画を減らす' }).click();
    check('…one shelf in its top row again: the look', await until(page, (id) => {
      const f = window.__shimai.getState().furniture.find((x) => x.id === id);
      return f.layout.rows[0].cells.length === 1 && window.__shimai.model.lookOf(f) === 'side';
    }, fid('gapwagon')));
    notes = await layoutNotes(page);
    check('…and its note', notes.look === N.side, notes);
    const last = (await pieceOf(page, 'gapwagon')).layout.rows.length - 1;
    await rowKind(page, last).selectOption('drawer');
    check('…its bottom row becomes 引き出し', await until(page, (id) => {
      const f = window.__shimai.getState().furniture.find((x) => x.id === id);
      return window.__shimai.model.lookOf(f) === null;
    }, fid('gapwagon')));
    notes = await layoutNotes(page);
    check('…the note says why it is a plain wagon now', notes.look === N.sideOff, notes);
    check('…its front view', await openPiece(page, 'gapwagon'));
    look = await lookInfo(page);
    check('…no data-look, no handle', look.look === null && look.handles === 0, look);
    // one shelf row, 15 cm high: the handle runs across the shelf, under its labels in the front view and in 段と仕切り
    // (review fix 11-06, fronts V1); then the plain wagon again, for the minis below
    const plain = await pieceOf(page, 'gapwagon');
    await act(page, 'updateFurniture', fid('gapwagon'), { height: 15, layout: { rows: [{ h: 1, cells: [{ id: 'gapwagon-c1', kind: 'shelf', w: 1 }] }] } });
    check('すき間ワゴン, one shelf row 15 cm high: the side look again', await until(page, (id) => {
      const f = window.__shimai.getState().furniture.find((x) => x.id === id);
      return f.height === 15 && window.__shimai.model.lookOf(f) === 'side';
    }, fid('gapwagon')));
    check('…its front view', await openPiece(page, 'gapwagon'));
    over = await knobsOverLabels(page);
    check('…its handle meets the shelf\'s tape and count, and is painted under them', over.knobs === 1 && over.lap > 0 && over.onTop === 0, over);
    await shot(page, DIR, 'gapwagon-low-elev');
    check('…its editor', await editPiece(page, 'gapwagon'));
    over = await knobsOverLabels(page, PREVIEW, 'ed');
    check('…in 段と仕切り\'s preview, the handle under the shelf\'s label too', over.knobs === 1 && over.lap > 0 && over.onTop === 0, over);
    await page.locator('.ed-furnview .ed-layout').evaluate((n) => n.scrollIntoView({ block: 'start' }));
    await shot(page, DIR, 'gapwagon-low-editor');
    await act(page, 'updateFurniture', fid('gapwagon'), { height: plain.height, layout: plain.layout });
    check('…back to the plain wagon', await until(page, (id) => {
      const f = window.__shimai.getState().furniture.find((x) => x.id === id);
      return f.height !== 15 && window.__shimai.model.lookOf(f) === null;
    }, fid('gapwagon')));

    // ---------------------------------------------------------------- ランドリーワゴン
    check('ランドリーワゴン: its front view', await openPiece(page, 'laundrywagon'));
    look = await lookInfo(page);
    check('ランドリーワゴン: data-look="laundry", 6 bars', look.look === 'laundry' && look.bars === 6, look);
    check('…its body part is not painted', look.part.length === 1 && look.part[0][0] === 'rgba(0, 0, 0, 0)' && look.part[0][1] === 'none'
      && look.part[0][2] === 'none', look.part);
    check('…woven baskets', look.drawers.length === 2 && look.drawers.every((b) => b.includes('repeating-linear-gradient')), look.drawers);
    await shot(page, DIR, 'laundrywagon-elev');
    check('ランドリーワゴン: the editor', await editPiece(page, 'laundrywagon'));
    notes = await layoutNotes(page);
    check('…says what its baskets are', notes.look === N.laundry, notes);
    // its row in the furniture list (the room view) draws the bars too
    await act(page, 'selectFurniture', null);
    await until(page, () => { const v = document.querySelector('.ed-roomview'); return !!v && !v.hidden && !v.closest('[hidden]'); });
    const listBars = await page.evaluate(() => document.querySelectorAll('.ed-frow[data-fid="f-laundrywagon"] .ed-mini-bar').length);
    await editPiece(page, 'laundrywagon');
    const voidRow = (await pieceOf(page, 'laundrywagon')).layout.rows.findIndex((r) => r.cells.every((c) => c.kind === 'void'));
    await rowKind(page, voidRow).selectOption('door');
    check('…a row of doors', await until(page, (id) => {
      const f = window.__shimai.getState().furniture.find((x) => x.id === id);
      return window.__shimai.model.lookOf(f) === null;
    }, fid('laundrywagon')));
    notes = await layoutNotes(page);
    check('…the note says why it is a box wagon now', notes.look === N.laundryOff, notes);
    check('…its front view', await openPiece(page, 'laundrywagon'));
    look = await lookInfo(page);
    check('…no data-look, no bars', look.look === null && look.bars === 0, look);

    // ---------------------------------------------------------------- おもちゃ収納
    check('おもちゃ収納: its front view', await openPiece(page, 'toyrack'));
    look = await lookInfo(page);
    check('おもちゃ収納: data-look="bins", its drawers bins with a rim', look.look === 'bins' && look.drawers.length === 6
      && look.drawers.every((b) => (b.match(/linear-gradient/g) ?? []).length === 2), look);
    await shot(page, DIR, 'toyrack-elev');
    check('おもちゃ収納: the editor', await editPiece(page, 'toyrack'));
    notes = await layoutNotes(page);
    check('…says its drawers are boxes', notes.look === N.bins, notes);

    // ---------------------------------------------------------------- the 46 older presets
    const bad = [];
    for (const key of OLD) {
      if (!await openPiece(page, key)) {
        bad.push(`${key}: no front view`);
        continue;
      }
      const o = await page.evaluate((sel) => {
        const root = document.querySelector(sel);
        return { look: root.getAttribute('data-look'), shapes: root.querySelectorAll('.elev-bar, .elev-handle, [data-kind="tray"]').length };
      }, ELEV);
      if (o.shapes || o.look !== (model.PRESETS[key].look ?? null)) bad.push(`${key}: ${JSON.stringify(o)}`);
    }
    check('the 46 older presets: no bar, handle or tray, data-look the preset\'s look', bad.length === 0, bad);

    // ---------------------------------------------------------------- minis
    await act(page, 'selectFurniture', null);
    await until(page, () => !window.__shimai.getState().selection.furnitureId);
    await settle(page, 200);
    const minis = await page.evaluate(() => ({
      bars: document.querySelectorAll('.fcard[data-id="f-laundrywagon"] .mini-bar').length,
      handle: document.querySelectorAll('.fcard[data-id="f-gapwagon"] .mini-handle').length,
      toy: document.querySelector('.fcard[data-id="f-toyrack"] .mini')?.getAttribute('data-look') ?? null,
    }));
    // the two wagons were broken above: their cards are plain wagons now; the furniture list showed the bars before
    check('the minis: the ランドリーワゴン\'s bars (furniture list, before its door row), おもちゃ収納 as bins',
      listBars === 6 && minis.bars === 0 && minis.handle === 0 && minis.toy === 'bins', { listBars, ...minis });
  } catch (err) {
    check('desktop ran to the end', false, String(err.stack || err));
    await shot(page, DIR, 'desktop-stopped');
  }
  cleanRun(check, app, 'desktop');
  await app.close();
}

async function phone() {
  console.log('\n[phone] 390×844, dark: the two wagons and the bins');
  const app = await launchRoom({ keys: ['gapwagon', 'laundrywagon', 'toyrack', 'kitchenboard'], scene: false, mobile: true, colorScheme: 'dark' });
  const { page } = app;
  try {
    const cards = await page.evaluate(() => ({
      bars: document.querySelectorAll('.fcard[data-id="f-laundrywagon"] .mini-bar').length,
      handle: document.querySelectorAll('.fcard[data-id="f-gapwagon"] .mini-handle').length,
    }));
    check('phone: the overview cards\' minis have the bars and the handle', cards.bars === 6 && cards.handle === 1, cards);
    for (const key of ['gapwagon', 'laundrywagon', 'toyrack', 'kitchenboard']) {
      check(`phone: the ${model.PRESETS[key].label}'s front view`, await openPiece(page, key, { mobile: true }));
      const look = await lookInfo(page);
      check(`phone: …data-look ${look.look}`, look.look === (model.lookOf(model.createFurniture(key)) ?? null), look);
      if (key === 'gapwagon') {
        // the handle runs across 4段目's badge, which is painted over it (review fix 11-06, fronts V1)
        const over = await knobsOverLabels(page);
        check('phone: …its handle meets 4段目\'s badge, and is painted under it', over.knobs === 1 && over.lap > 0 && over.onTop === 0, over);
      }
      await shot(page, DIR, `phone-${key}-dark`);
    }
  } catch (err) {
    check('phone ran to the end', false, String(err.stack || err));
    await shot(page, DIR, 'phone-stopped');
  }
  cleanRun(check, app, 'phone');
  await app.close();
}

// 段と仕切り's delete warning on a すき間ワゴン low enough for the preview to show its labels (the default wagon's
// cells are too narrow for them): two shelf rows 30 cm high, three rows 45 cm high. The warned row's red veil tints
// its label, as on every other piece, and the handle is painted as before: under the warned row while it is ringed,
// over its veil while it is not ringed (its delete button keeps the focus while the mouse rings another row or is on
// no card; review fix 11-06, fronts G1). Desktop: the mouse on each row's delete button, then the button focused and
// the mouse on another row's card; phone: the button focused (as the keyboard; a finger on it rings and warns the row
// the same way).
async function veil({ mobile, colorScheme }) {
  const tag = `${mobile ? 'phone' : 'desktop'} ${colorScheme}`;
  console.log(`\n[${tag}] ${mobile ? '390×844' : '1440×900'}: 段と仕切り's delete warning on a low すき間ワゴン`);
  const app = await launchRoom({ keys: ['gapwagon'], scene: false, mobile, colorScheme });
  const { page } = app;
  const cards = page.locator('.ed-furnview .ed-layout .ed-rows > .ed-card');
  try {
    for (const [height, n] of [[30, 2], [45, 3]]) {
      const rows = Array.from({ length: n }, (_, i) => ({ h: 1, cells: [{ id: `gapwagon-c${i + 1}`, kind: 'shelf', w: 1 }] }));
      await act(page, 'updateFurniture', fid('gapwagon'), { height, layout: { rows } });
      check(`${tag}: すき間ワゴン, ${n} shelf rows ${height} cm high, in the side look`, await until(page, ([id, h]) => {
        const f = window.__shimai.getState().furniture.find((x) => x.id === id);
        return f.height === h && window.__shimai.model.lookOf(f) === 'side';
      }, [fid('gapwagon'), height]));
      check('…its editor, a card per row', await editPiece(page, 'gapwagon', { mobile }) && await cards.count() === n, await cards.count());
      const got = [];
      for (let i = 0; i < n; i += 1) {
        const cell = `gapwagon-c${i + 1}`;
        const del = cards.nth(i).locator('.ed-card-head .ed-ibtn-danger');
        await page.mouse.move(0, 0);
        if (!mobile) {
          await cards.nth(i).locator('.ed-card-head').scrollIntoViewIfNeeded();
          const b = await del.boundingBox();
          await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
          await settle(page, 120);
          got.push({ row: i + 1, by: 'mouse', ...await veilOverLabels(page, cell) });
          await page.mouse.move(0, 0);
        }
        await del.focus();
        await settle(page, 120);
        got.push({ row: i + 1, by: 'focus', ...await veilOverLabels(page, cell) });
        if (!mobile) {
          const other = await cards.nth(i ? 0 : 1).locator('.ed-card-head').boundingBox();
          await page.mouse.move(other.x + 4, other.y + other.height / 2);
          await settle(page, 120);
          got.push({ row: i + 1, by: 'focus, the mouse on another row', ...await veilOverLabels(page, cell) });
        }
        if (i === 1 && height === 45) await shot(page, DIR, `${mobile ? 'phone' : 'desktop'}-${colorScheme}-gapwagon-veil`);
        await del.blur();
        await page.mouse.move(0, 0);
        await settle(page, 80);
      }
      const bad = (fn) => got.filter((s) => !fn(s));
      check('…each warned row\'s veil tints all of its label', got.length && !bad((s) => s.warned && s.inView && s.label > 0 && s.tinted === s.label).length,
        bad((s) => s.warned && s.inView && s.label > 0 && s.tinted === s.label));
      check('…and covers no part of the handle', !bad((s) => s.veiled === 0).length, bad((s) => s.veiled === 0));
      // a ringed cell is one layer over the handle; a warned cell that is not ringed has the handle over its veil
      check('…the handle as before: under a ringed warned row, over a warned row\'s veil where only another row is ringed',
        !bad((s) => (s.ringed ? s.handle === 0 : !s.crosses || s.handle > 0)).length
        && (mobile || got.some((s) => !s.ringed && s.crosses)), bad((s) => (s.ringed ? s.handle === 0 : !s.crosses || s.handle > 0)));
    }
  } catch (err) {
    check(`${tag} ran to the end`, false, String(err.stack || err));
    await shot(page, DIR, `${mobile ? 'phone' : 'desktop'}-${colorScheme}-veil-stopped`);
  }
  cleanRun(check, app, tag);
  await app.close();
}

const t0 = Date.now();
const SECTIONS = [['desktop', desktop], ['phone', phone],
  ['desktop veil', () => veil({ mobile: false, colorScheme: 'light' })], ['desktop dark veil', () => veil({ mobile: false, colorScheme: 'dark' })],
  ['phone veil', () => veil({ mobile: true, colorScheme: 'dark' })], ['phone light veil', () => veil({ mobile: true, colorScheme: 'light' })]];
for (const [name, run] of SECTIONS) if (!only || name.includes(only)) await run();
console.log(`\n${failures() ? `${failures()} FAILED` : 'all ok'} (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
process.exit(failures() ? 1 : 0);
