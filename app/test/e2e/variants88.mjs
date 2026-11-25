// 収納のしかたがちがう家具 in the page (design 2026-11-12 §4, §5.2): the 20 presets of round 3 in 家具をえらぶ (their
// sections, their cards, the search), each added from it and opened in the editor; the front views of フラップ扉, the
// 床板下のふた beds, 折れ戸, スライド式本棚, ガラスの引き戸 and the 畳 / wooden tops in the four places a front view shows
// (the piece's panel, the overview card, 段と仕切り's preview, the editor's list), on and off as the kinds change, with
// the editor's notes; ふた only in a bed's top row; each of the 20 through every kind its top row offers, a row more and
// a cell more (sweep); a thing registered behind a flap, under a lid, behind a fold door and on the back shelf of a
// スライド式本棚, found by the search, kept by a reload, carried by the CSV and a backup.
// The 3D view is a stand-in (these are the page's own drawings and the editor) except in "thumbs", which asks the real
// one for the cards' pictures. Desktop 1440 × 900 in the light; phone 390 × 844 (touch) in the dark. Expected values
// come from the model in the page. Screenshots: test/out/variants88/. Exit code 1 on any failure.
//   node test/e2e/variants88.mjs            every section
//   node test/e2e/variants88.mjs editor     only the sections whose name contains "editor"
import {
  model, checker, until, settle, shot, act, launchRoom, cleanRun, fid, openPiece, openById, editPiece, editById, editMode,
  layoutNotes, rowKind, watchToasts, toastSeen, toastLog, dialog, answer, typeField, sceneStarted, ELEV, PREVIEW, LOCATOR,
} from './round2-lib.mjs';
import {
  CATALOG, presetCard, templateCard, openCatalog, closeCatalog, searchCatalog, catalogCards, addPreset, addTemplate, toRoomView,
} from './catalog-lib.mjs';
import { waitForReady } from '../browser.mjs';
import { parseBackup } from '../../js/backup.js';

const only = process.argv[2] || '';
const { check, failures } = checker();
const DIR = 'variants88';
const OLD = model.PRESET_KEYS.slice(0, 68);
const NEW = model.PRESET_KEYS.slice(68, 88); // round 3 (the five ハンガーラック of 2026-11-18 follow)
const label = (key) => model.PRESETS[key].label;
const T = {
  lid: (cover) => `「ふた」はいちばん上の段だけです。ふたを開けると、${cover}ごと床板が上がります。`,
  lidShut: '奥行きが足りないため、引き出しが奥まで入ります。「ふた」は開きません。',
  slideOff: 'どの段も同じ数の「棚」で、列がそろっていると、前の棚が左右に動くスライド式になります。',
  foldOff: '中がすべて「棚」か「ハンガー掛け」のとき、折れ戸が付きます。',
  tallDoors: '同じ列で上下に続く扉は、1枚の扉になります。',
  closedVoids: '「なし」にした区画は、前板でふさがれます。',
  small: '区画が小さすぎます。段や区画を減らすか、家具を大きくしてください',
};
// The look-note slot of each new piece as it comes from the catalog (the others say nothing there).
const LOOK_NOTE = { floorbed: T.lid('マットレス'), lidbed: T.lid('マットレス'), longchestbed: T.lid('マットレス'), tatamibed: T.lid('畳') };
const FRONT_NOTE = { doorkitchen: T.closedVoids, counterboard: T.tallDoors, flaptvboard: T.tallDoors };
// A kana reading typed into the catalog's search for each piece.
const READING = {
  floorbed: 'ゆかした', lidbed: 'ふたしき', longchestbed: 'ながもの', tatamibed: 'たたみ', plasticchest: 'ぷらすちっく', oshiirechest: 'おしいれ',
  slidewardrobe: 'わーどろーぶ', foldcloset: 'おれど', slideshelf: 'すらいど', doorkitchen: 'ながしだい', slidecupboard: 'しょっきだな',
  flaprange: 'れんじだい', counterboard: 'かっぷぼーど', vanitydrawer: 'せんめんだい', vanityslide: 'かがみ', flapshoebox: 'げたばこ',
  slideshoebox: 'くつばこ', flaptvboard: 'てれびだい', drawertvboard: 'ひきだし', tatamiunit: 'こあがり',
};
const kindLabel = (k) => (k === 'void' ? 'なし（収納なし）' : model.CELL_KINDS[k]?.label ?? k);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// ------------------------------------------------------------------------------------------ front views

// The four places a front view shows, by their class prefix.
const PRE = { elev: 'elev', preview: 'ed-front', mini: 'mini', edmini: 'ed-mini' };
const cardMini = (id) => `.fcard[data-id="${id}"] .mini`;
const listMini = (id) => `.ed-flist .ed-frow[data-fid="${id}"] .ed-mini`;

// What a front view draws of round 3: the shapes by class, the cells by their face. null: no such view.
const drawn = (page, sel, pre) => page.evaluate(([s, p]) => {
  const root = document.querySelector(s);
  if (!root) return null;
  const n = (q) => root.querySelectorAll(q).length;
  const face = (v) => n(`.${p}-cell[data-face="${v}"]`);
  return {
    style: root.getAttribute('data-style'), look: root.getAttribute('data-look'),
    flap: n(`.${p}-flap`), flapCells: face('flap'), closed: face('closed'), fold: n(`.${p}-fold`), foldCells: face('fold'),
    unitbox: n(`.${p}-unitbox`), rail: n(`.${p}-rail`), back: face('back'), glass: face('glass'),
    tatami: n(`.${p}-tatami`), mattress: n(`.${p}-mattress`), top: n(`.${p}-top`),
  };
}, [sel, pre]);

// The model's side: what a front view of the stored piece `id` (or of a fresh piece of the preset `key`) has to draw.
// part: the part 段と仕切り shows (a bed with a 宮棚 and a 洗面化粧台 with its cabinet are edited one part at a time).
const wanted = (page, { id = null, key = null, part = false }) => page.evaluate(([i, k, asPart]) => {
  const { getState, model: m } = window.__shimai;
  const whole = k ? m.createFurniture(k) : getState().furniture.find((x) => x.id === i);
  if (!whole) return null;
  const several = m.isPartsBed(whole) || (m.hasParts(whole) && m.furnitureParts(whole).length > 1);
  const f = asPart && several ? m.partFurniture(whole, 'main') : whole;
  const cells = m.computeCells(f);
  const style = m.styleOf(f), look = m.lookOf(f) ?? null;
  const lids = m.lidBedLayout(f), fold = m.foldRule(f, cells), sf = m.slideFront(f, cells), runs = m.flapRuns(f, cells);
  const glassRows = m.glassSlideRows(f, cells);
  return {
    style, look,
    flap: runs.length, flapCells: runs.reduce((s, r) => s + r.cells.length, 0), closed: lids?.closed.length ?? 0,
    fold: fold?.pairs.length ?? 0, foldCells: fold?.cells.length ?? 0,
    unitbox: sf?.units.length ?? 0, rail: sf ? 2 : 0, back: sf?.back.cells.length ?? 0,
    glass: cells.filter((c) => (c.partRole ?? 'main') === 'main' && glassRows.includes(c.row)).length,
    tatami: look === 'tatami' ? 1 : 0,
    mattress: style === 'lidbed' ? (look === 'tatami' ? 0 : 1) : null,           // the other pieces: as before, not ours
    top: style === 'case' ? (m.PRESETS[f.type]?.woodTop === true ? 1 : 0) : null,
    lids: lids?.lids.length ?? 0, kinds: m.normalizeLayout(f.layout).rows.map((r) => r.cells.map((c) => c.kind).join(',')),
  };
}, [id, key, part]);

const VIEW_KEYS = ['style', 'look', 'flap', 'flapCells', 'closed', 'fold', 'foldCells', 'unitbox', 'rail', 'back', 'glass', 'tatami', 'mattress', 'top'];
// The keys on which a drawn view differs from the model ([] when it draws what the model says).
function differs(got, want) {
  if (!got || !want) return ['no view'];
  return VIEW_KEYS.filter((k) => want[k] !== null && got[k] !== want[k]).map((k) => `${k}: ${got[k]} ≠ ${want[k]}`);
}
const viewOf = async (page, sel, pre, want) => differs(await drawn(page, sel, pre), want);

// Round 3's shapes that are empty or stand out of their frame (2 px of slack: a rail is 2 px at least).
const strays = (page, sel, pre) => page.evaluate(([s, p]) => {
  const root = document.querySelector(s);
  const frame = root?.querySelector(`.${p}-frame`)?.getBoundingClientRect();
  if (!frame) return ['no frame'];
  const out = [];
  for (const n of root.querySelectorAll(`.${p}-flap, .${p}-fold, .${p}-unitbox, .${p}-rail, .${p}-tatami`)) {
    const r = n.getBoundingClientRect();
    const inside = r.left >= frame.left - 2 && r.right <= frame.right + 2 && r.top >= frame.top - 2 && r.bottom <= frame.bottom + 2;
    if (r.width < 1 || r.height < 1 || !inside) out.push(`${n.className}: ${[r.left - frame.left, r.top - frame.top, r.width, r.height].map((v) => Math.round(v)).join(',')}`);
  }
  return out;
}, [sel, pre]);

// ------------------------------------------------------------------------------------------ the editor

const CARDS = '.ed-furnview .ed-layout .ed-rows > .ed-card';
const rowCard = (page, i) => page.locator(CARDS).nth(i);
const edButton = (page, name) => page.locator('.ed-furnview').getByRole('button', { name, exact: true });
const sizeField = (page, what) => page.locator('.ed-furnview .ed-size').getByLabel(`${what}（cm）`, { exact: true });
const editorShows = (page, id) => until(page, (i) => window.__shimai.editor.debugInfo().furnitureId === i
  && !document.querySelector('.ed-furnview')?.closest('[hidden]'), id);
const stored = (page, id) => page.evaluate((i) => {
  const f = window.__shimai.getState().furniture.find((x) => x.id === i);
  return f ? JSON.parse(JSON.stringify(f)) : null;
}, id);
// Waits until the stored rows of the piece (its main part's) read `kinds` ('lid,lid | drawer,drawer').
const rowsAre = (page, id, kinds) => until(page, ([i, want]) => {
  const { getState, model: m } = window.__shimai;
  const whole = getState().furniture.find((x) => x.id === i);
  if (!whole) return false;
  const f = m.isPartsBed(whole) || (m.hasParts(whole) && m.furnitureParts(whole).length > 1) ? m.partFurniture(whole, 'main') : whole;
  return m.normalizeLayout(f.layout).rows.map((r) => r.cells.map((c) => c.kind).join(',')).join(' | ') === want;
}, [id, kinds]);

// Every row's kind menu in 段と仕切り (its enabled options) beside model.kindsFor for that row.
const kindMenus = (page, id) => page.evaluate(([i, sel]) => {
  const { getState, model: m } = window.__shimai;
  const f = getState().furniture.find((x) => x.id === i);
  const name = (k) => (k === 'void' ? 'なし（収納なし）' : m.CELL_KINDS[k]?.label ?? k);
  return [...document.querySelectorAll(sel)].map((card, r) => {
    const menu = card.querySelector('.ed-card-grid select');
    return { got: menu ? [...menu.options].filter((o) => !o.disabled).map((o) => o.textContent) : null, want: m.kindsFor(f, 'main', r).map(name) };
  });
}, [id, CARDS]);

// The first cell's own kind menu of a row (its cells opened).
async function cellMenu(page, row, cell = 0) {
  const card = rowCard(page, row);
  const toggle = card.locator('.ed-disclosure');
  if (await toggle.getAttribute('aria-expanded') !== 'true') await toggle.click();
  await until(page, ([sel, r]) => !document.querySelectorAll(sel)[r]?.querySelector('.ed-cellsbox')?.hidden, [CARDS, row]);
  return card.locator('.ed-cellrow').nth(cell).locator('select');
}
const options = (select) => select.evaluate((s) => [...s.options].filter((o) => !o.disabled).map((o) => o.textContent));

// The preview against the model, after a change: waits a moment for the write, then compares.
async function previewIs(page, id) {
  await settle(page, 200);
  const want = await wanted(page, { id, part: true });
  return { want, off: await viewOf(page, PREVIEW, PRE.preview, want), strays: await strays(page, PREVIEW, PRE.preview) };
}
const previewOk = (p) => p.off.length === 0 && p.strays.length === 0;

async function showPreview(page) {
  await page.locator('.ed-furnview .ed-layout').evaluate((n) => n.scrollIntoView({ block: 'start' }));
  await settle(page, 100);
}

// ------------------------------------------------------------------------------------------ 家具をえらぶ

// The cards of these presets in the open catalog: their texts and whether a drawing or a picture shows.
const cardInfo = (page, keys) => page.evaluate(([sel, list]) => Object.fromEntries(list.map((key) => {
  const card = document.querySelector(`${sel} .ed-preset[data-preset="${key}"]`);
  const text = (q) => card?.querySelector(q)?.textContent ?? null;
  return [key, {
    name: text('.ed-cat-name'), note: text('.ed-cat-note'), dims: text('.ed-cat-dims'),
    mini: card?.querySelectorAll('.ed-cat-mini .ed-mini .ed-mini-cell').length ?? 0,
    pic: !!card?.closest('.ed-cat-item')?.classList.contains('has-pic'),
  }];
})), [CATALOG, keys]);

async function pickChip(page, chip) {
  await page.locator(`${CATALOG} .ed-cat-chip[data-chip="${chip}"]`).click();
  return until(page, ([sel, c]) => !!document.querySelector(`${sel} .ed-cat-chip[data-chip="${c}"][aria-pressed="true"]`), [CATALOG, chip]);
}

async function catalog() {
  console.log('\n[catalog] desktop 1440×900, light: the 20 pieces in 家具をえらぶ, each added and opened in the editor');
  const app = await launchRoom({ keys: [], scene: false, width: 2000, depth: 2000 });
  const { page } = app;
  try {
    check('edit mode', await editMode(page));
    await watchToasts(page);

    // ---------------------------------------------------------------- the cards
    await openCatalog(page, 'all');
    const inOrder = (keys) => model.CATEGORIES.flatMap((c) => keys.filter((k) => model.PRESETS[k].category === c.key));
    const all = (await catalogCards(page)).map((c) => c.preset);
    check('すべての家具を見る: every card (93 since the ハンガーラックの形, 2026-11-18), section by section in catalog order',
      all.length === model.PRESET_KEYS.length && all.length === 93 && same(all, inOrder(model.PRESET_KEYS)), all.length);
    check('…the 68 older cards in the order they had', same(all.filter((k) => OLD.includes(k)), inOrder(OLD)));
    const sections = model.CATEGORIES.filter((c) => NEW.some((k) => model.PRESETS[k].category === c.key));
    check('the 20 are in ベッド, 棚・ラック, 収納家具, 小物入れ, キッチン, 洗面所・トイレ, 玄関 and リビング',
      sections.map((c) => c.label).join() === 'ベッド,棚・ラック,収納家具,小物入れ,キッチン,洗面所・トイレ,玄関,リビング', sections.map((c) => c.label));
    for (const cat of sections) {
      check(`${cat.label}: its chip`, await pickChip(page, cat.key));
      const cards = await catalogCards(page);
      const want = model.PRESET_KEYS.filter((k) => model.PRESETS[k].category === cat.key);
      const fresh = want.filter((k) => NEW.includes(k));
      const info = await cardInfo(page, fresh);
      check(`…its ${want.length} cards, the older ones first, then ${fresh.map(label).join('・')}`, same(cards.map((c) => c.preset), want)
        && fresh.every((k) => info[k].name === label(k)), cards.map((c) => c.preset));
      const bare = fresh.filter((k) => info[k].note !== model.PRESETS[k].note || !/^W[\d.]+ × D[\d.]+ × H[\d.]+$/.test(info[k].dims ?? '') || info[k].mini < 1);
      check('…each with its note, its size and a front view', bare.length === 0, bare.map((k) => [k, info[k]]));
      const off = [];
      for (const key of fresh) {
        const d = await viewOf(page, `${presetCard(key)} .ed-mini`, PRE.edmini, await wanted(page, { key }));
        if (d.length) off.push(`${key}: ${d.join('; ')}`);
      }
      check('…the cards\' front views draw what the model says', off.length === 0, off);
      if (['bed', 'storage', 'kitchen', 'entrance', 'living'].includes(cat.key)) {
        await page.locator(presetCard(fresh[0])).scrollIntoViewIfNeeded();
        await shot(page, DIR, `catalog-${cat.key}`);
      }
    }

    // ---------------------------------------------------------------- the search
    check('すべて again', await pickChip(page, 'all'));
    const missed = [];
    for (const key of NEW) {
      for (const q of [label(key), READING[key]]) {
        await searchCatalog(page, q);
        const got = (await catalogCards(page)).map((c) => c.preset);
        const want = model.searchPresets(q);
        if (!same(got, want) || !got.includes(key) || (q === label(key) && got[0] !== key)) missed.push(`${key} 「${q}」: ${got.join()}`);
      }
    }
    check('search: each of the 20 by its label (the first card) and by a kana reading, the cards as model.searchPresets lists them', missed.length === 0, missed);
    await searchCatalog(page, 'フラップ');
    const flaps = (await catalogCards(page)).map((c) => c.preset);
    check('「フラップ」 finds フラップ式の下駄箱, テレビ台（フラップ扉） and レンジ台', same(flaps, ['flapshoebox', 'flaptvboard', 'flaprange']), flaps);
    await shot(page, DIR, 'catalog-search-flap');
    await searchCatalog(page, '');
    await closeCatalog(page);

    // ---------------------------------------------------------------- each one added, in the editor
    const ids = {};
    for (const key of NEW) {
      const id = await addPreset(page, key);
      ids[key] = id;
      const open = !!id && await editorShows(page, id);
      const p = await previewIs(page, id);
      const notes = await layoutNotes(page);
      const menus = await kindMenus(page, id);
      const f = await stored(page, id);
      const said = await toastSeen(page, `「${f?.name}」を追加しました`);
      const ok = open && said && previewOk(p) && notes.look === (LOOK_NOTE[key] ?? null) && notes.front === (FRONT_NOTE[key] ?? null)
        && menus.length > 0 && menus.every((m) => same(m.got, m.want)) && model.validateFurniture(f).length === 0;
      check(`${label(key)}: added from its section, open in the editor; the preview, the notes and the kind menus as the model says`, ok,
        { open, said, off: p.off, strays: p.strays, notes, menus: menus.filter((m) => !same(m.got, m.want)) });
      if (['floorbed', 'tatamibed', 'foldcloset', 'slideshelf', 'slidecupboard', 'flaprange', 'flapshoebox', 'flaptvboard', 'plasticchest', 'tatamiunit'].includes(key)) {
        await showPreview(page);
        await shot(page, DIR, `editor-${key}`);
      }
    }
    const pieces = await page.evaluate(() => window.__shimai.getState().furniture.length);
    check('20 pieces stand in the room', pieces === 20, pieces);

    // ---------------------------------------------------------------- the same pieces in the other three places
    await toRoomView(page);
    let off = [];
    for (const key of NEW) {
      const d = await viewOf(page, listMini(ids[key]), PRE.edmini, await wanted(page, { id: ids[key] }));
      if (d.length) off.push(`${key}: ${d.join('; ')}`);
    }
    check('この部屋の家具: each row\'s front view draws what the model says', off.length === 0, off);
    await page.locator(`.ed-flist .ed-frow[data-fid="${ids.flaptvboard}"]`).scrollIntoViewIfNeeded();
    await shot(page, DIR, 'editor-list');
    off = [];
    for (const key of NEW) {
      const shown = await openById(page, ids[key]);
      const d = await viewOf(page, ELEV, PRE.elev, await wanted(page, { id: ids[key] }));
      const out = await strays(page, ELEV, PRE.elev);
      if (!shown || d.length || out.length) off.push(`${key}: ${[shown ? '' : 'not shown', ...d, ...out].filter(Boolean).join('; ')}`);
    }
    check('見る: each piece\'s front view draws what the model says, every shape inside its frame', off.length === 0, off);
    await act(page, 'selectFurniture', null);
    await until(page, (sel) => !!document.querySelector(sel), cardMini(ids.floorbed));
    off = [];
    for (const key of NEW) {
      const d = await viewOf(page, cardMini(ids[key]), PRE.mini, await wanted(page, { id: ids[key] }));
      if (d.length) off.push(`${key}: ${d.join('; ')}`);
    }
    check('the overview\'s cards: each front view draws what the model says', off.length === 0, off);
    await page.locator(`.fcard[data-id="${ids.flaptvboard}"]`).scrollIntoViewIfNeeded();
    await shot(page, DIR, 'overview-cards');
    cleanRun(check, app, 'catalog');
  } finally {
    await app.close();
  }
}

// ------------------------------------------------------------------------------------------ the editor's actions

async function setRowKind(page, row, kind) {
  await rowKind(page, row).selectOption(kind);
}

async function lidbeds(page) {
  // ---------------------------------------------------------------- 床板下収納ベッド: ふた only in the top row
  const bed = fid('floorbed');
  check('床板下収納ベッド: open in the editor', await editPiece(page, 'floorbed'));
  let menus = await kindMenus(page, bed);
  check('ふた is offered in the top row only (ふた・引き出し・なし / 引き出し・なし)', same(menus.map((m) => m.got), [['ふた', '引き出し', 'なし（収納なし）'], ['引き出し', 'なし（収納なし）']])
    && menus.every((m) => same(m.got, m.want)), menus);
  check('…in the cells\' own menus too', same(await options(await cellMenu(page, 0)), ['ふた', '引き出し', 'なし（収納なし）'])
    && same(await options(await cellMenu(page, 1)), ['引き出し', 'なし（収納なし）']));
  let notes = await layoutNotes(page);
  check('the note: lidNote (マットレス)', notes.look === T.lid('マットレス') && notes.front === null, notes);
  let p = await previewIs(page, bed);
  check('the preview: the mattress over 2 ふた strips and 2 drawers, no ふた closed', previewOk(p) && p.want.lids === 2 && p.want.closed === 0
    && same(p.want.kinds, ['lid,lid', 'drawer,drawer']), p);
  check('部品 shows the bed with its 宮棚 (a front view of the whole bed)', (await viewOf(page, '.ed-furnview .ed-bedparts .ed-parts-fig .ed-mini', PRE.edmini,
    await wanted(page, { id: bed }))).length === 0);

  await edButton(page, '1段目を下へ移動').click();
  check('1段目を下へ移動: the ふた row, now second, becomes 引き出し (tidyLidRows)', await rowsAre(page, bed, 'drawer,drawer | drawer,drawer'), (await wanted(page, { id: bed, part: true })).kinds);
  p = await previewIs(page, bed);
  notes = await layoutNotes(page);
  check('…no ふた left: the note goes, the preview follows', previewOk(p) && p.want.lids === 0 && notes.look === null, { p, notes });
  menus = await kindMenus(page, bed);
  check('…ふた is still offered in the top row only', menus[0].got.includes('ふた') && !menus[1].got.includes('ふた') && menus.every((m) => same(m.got, m.want)), menus);
  await setRowKind(page, 0, 'lid');
  check('the top row set to ふた again', await rowsAre(page, bed, 'lid,lid | drawer,drawer'));
  notes = await layoutNotes(page);
  check('…the note is back', notes.look === T.lid('マットレス'), notes);
  await page.click('.ed-furnview [data-act="add-row"]');
  check('段を追加: the new row is 引き出し', await rowsAre(page, bed, 'lid,lid | drawer,drawer | drawer,drawer'));
  await rowCard(page, 0).getByRole('button', { name: '区画を増やす' }).click();
  check('区画を増やす in the top row: a third ふた', await rowsAre(page, bed, 'lid,lid,lid | drawer,drawer | drawer,drawer'));
  p = await previewIs(page, bed);
  check('…the preview draws 3 ふた strips', previewOk(p) && p.want.lids === 3, p);
  await edButton(page, '3段目を削除').click();
  if (await dialog(page)) await answer(page, '削除する');
  check('3段目を削除', await rowsAre(page, bed, 'lid,lid,lid | drawer,drawer'));

  // sizes: too shallow for a compartment behind the drawers → every ふた closed
  await typeField(sizeField(page, '奥行き'), '34');
  check('奥行き 34: stored', await until(page, (i) => window.__shimai.getState().furniture.find((x) => x.id === i)?.depth === 34, bed));
  p = await previewIs(page, bed);
  notes = await layoutNotes(page);
  check('…no room behind the drawers: the 3 ふた are drawn closed, with the note saying why', previewOk(p) && p.want.closed === 3 && p.want.lids === 0
    && notes.look === T.lidShut, { p, notes });
  await showPreview(page);
  await shot(page, DIR, 'editor-floorbed-shut');
  check('…the same in 見る', await openById(page, bed) && (await viewOf(page, ELEV, PRE.elev, await wanted(page, { id: bed }))).length === 0);
  await shot(page, DIR, 'elev-floorbed-shut');
  check('back in the editor', await editById(page, bed));
  await typeField(sizeField(page, '奥行き'), '97');
  await until(page, (i) => window.__shimai.getState().furniture.find((x) => x.id === i)?.depth === 97, bed);
  p = await previewIs(page, bed);
  notes = await layoutNotes(page);
  check('奥行き 97 again: the ふた open again', previewOk(p) && p.want.lids === 3 && p.want.closed === 0 && notes.look === T.lid('マットレス'), { p, notes });
  await typeField(sizeField(page, '高さ'), '5');
  await settle(page, 200);
  const low = await stored(page, bed);
  const msgs = await page.evaluate(() => [...document.querySelectorAll('.ed-furnview :is(.ed-basics, .ed-size) .ed-msg')].filter((m) => !m.hidden).map((m) => m.textContent));
  check('高さ 5 is refused in the field\'s words, the bed as it was', low.height === 83 && msgs.includes(T.small), { height: low.height, msgs });
  await sizeField(page, '高さ').press('Escape');
  await typeField(sizeField(page, '高さ'), '600');
  check('高さ 600 (the limit) is taken', await until(page, (i) => window.__shimai.getState().furniture.find((x) => x.id === i)?.height === 600, bed));
  p = await previewIs(page, bed);
  check('…the preview still draws the mattress and the ふた strips inside its frame', previewOk(p) && p.want.lids === 3, p);
  await typeField(sizeField(page, '高さ'), '83');
  await until(page, (i) => window.__shimai.getState().furniture.find((x) => x.id === i)?.height === 83, bed);

  // 宮棚 off and on
  const seg = (v) => page.locator(`.ed-furnview .ed-bedparts .ed-prow[data-part="miya"] .ed-seg-btn[data-value="${v}"]`);
  await seg('off').click();
  check('宮棚 なし: the bed is its main part alone', await until(page, (i) => {
    const { getState, model: m } = window.__shimai;
    return !m.bedSummary(getState().furniture.find((x) => x.id === i))?.miya;
  }, bed));
  check('…the toast says the new size', await until(page, () => window.__toastLog.some((t) => /^宮棚を外したので、幅を\d+cm・高さを\d+cmにしました$/.test(t))), await toastLog(page));
  p = await previewIs(page, bed);
  notes = await layoutNotes(page);
  check('…the ふた and their note stay', previewOk(p) && p.want.lids === 3 && notes.look === T.lid('マットレス'), { p, notes });
  await seg('on').click();
  check('宮棚 あり: back', await until(page, (i) => {
    const { getState, model: m } = window.__shimai;
    return !!m.bedSummary(getState().furniture.find((x) => x.id === i))?.miya;
  }, bed));
  p = await previewIs(page, bed);
  check('…the preview as the model says', previewOk(p) && p.want.lids === 3, p);

  // ---------------------------------------------------------------- フタ式収納ベッド: one row of ふた
  const lid = fid('lidbed');
  check('フタ式収納ベッド: open in the editor', await editPiece(page, 'lidbed'));
  check('…1段目を下へ移動 is off (one row)', await edButton(page, '1段目を下へ移動').isDisabled());
  await page.click('.ed-furnview [data-act="add-row"]');
  check('段を追加 under a row of ふた: the new row is 引き出し, not ふた', await rowsAre(page, lid, 'lid,lid | drawer,drawer'), (await wanted(page, { id: lid, part: true })).kinds);
  p = await previewIs(page, lid);
  check('…2 ふた over 2 drawers in the preview', previewOk(p) && p.want.lids === 2, p);
  await edButton(page, '2段目を上へ移動').click();
  check('2段目を上へ移動: the drawers on top, the ふた below them turned into 引き出し', await rowsAre(page, lid, 'drawer,drawer | drawer,drawer'));

  // ---------------------------------------------------------------- 畳ベッド: the note names the 畳, the top is 畳
  const tatami = fid('tatamibed');
  check('畳ベッド: open in the editor', await editPiece(page, 'tatamibed'));
  notes = await layoutNotes(page);
  p = await previewIs(page, tatami);
  check('the note says 畳ごと, the preview draws a 畳 top and no mattress', notes.look === T.lid('畳') && previewOk(p) && p.want.tatami === 1 && p.want.mattress === 0, { notes, p });
  const tseg = (v) => page.locator(`.ed-furnview .ed-bedparts .ed-prow[data-part="miya"] .ed-seg-btn[data-value="${v}"]`);
  await tseg('on').click();
  check('宮棚 あり on the 畳ベッド', await until(page, (i) => {
    const { getState, model: m } = window.__shimai;
    return !!m.bedSummary(getState().furniture.find((x) => x.id === i))?.miya;
  }, tatami));
  p = await previewIs(page, tatami);
  check('…the 畳 top stays in the preview and in 部品\'s drawing', previewOk(p) && p.want.tatami === 1
    && (await viewOf(page, '.ed-furnview .ed-bedparts .ed-parts-fig .ed-mini', PRE.edmini, await wanted(page, { id: tatami }))).length === 0, p);
  await showPreview(page);
  await shot(page, DIR, 'editor-tatamibed-miya');

  // ---------------------------------------------------------------- a ふた below the top row (data of another copy)
  const chest = fid('longchestbed');
  const layout = await page.evaluate((i) => {
    const { getState, model: m } = window.__shimai;
    const f = getState().furniture.find((x) => x.id === i);
    const main = m.partLayout(f.layout, 'main');
    const rows = main.rows.map((r, n) => (n === 0 ? { ...r, cells: r.cells.map((c) => ({ ...c, kind: 'drawer' })) }
      : n === 1 ? { ...r, cells: r.cells.map((c) => ({ ...c, kind: 'lid' })) } : r));
    return m.withPartLayout(f.layout, 'main', { ...main, rows });
  }, chest);
  await act(page, 'updateFurniture', chest, { layout });
  check('チェストベッド（長物収納） with ふた stored in its second row: open in the editor', await editPiece(page, 'longchestbed'));
  p = await previewIs(page, chest);
  notes = await layoutNotes(page);
  check('…they are drawn closed, and the note says where a ふた goes', previewOk(p) && p.want.closed === 2 && p.want.lids === 0 && notes.look === T.lid('マットレス'), { p, notes });
  await setRowKind(page, 0, 'lid');
  check('…the top row set to ふた: the ふた below become 引き出し', await rowsAre(page, chest, 'lid | drawer,drawer | drawer,drawer'), (await wanted(page, { id: chest, part: true })).kinds);
}

async function flaps(page) {
  // ---------------------------------------------------------------- レンジ台: フラップ扉 in the kind menus
  const range = fid('flaprange');
  check('レンジ台: open in the editor', await editPiece(page, 'flaprange'));
  const menus = await kindMenus(page, range);
  const want = ['引き出し', '棚', 'スライド棚', '扉', 'フラップ扉', '引き戸', 'ハンガー掛け', 'なし（収納なし）'];
  check('フラップ扉 is offered right after 扉, in every row', menus.length === 3 && menus.every((m) => same(m.got, want) && same(m.got, m.want)), menus);
  check('…in a cell\'s own menu too', same(await options(await cellMenu(page, 2)), want));
  let p = await previewIs(page, range);
  check('the preview: one flap under the スライド棚 and the drawer', previewOk(p) && p.want.flap === 1 && p.want.flapCells === 1, p);
  await setRowKind(page, 2, 'door');
  check('3段目 → 扉', await rowsAre(page, range, 'tray | drawer | door'));
  p = await previewIs(page, range);
  check('…the flap goes', previewOk(p) && p.want.flap === 0, p);
  await setRowKind(page, 2, 'flap');
  check('3段目 → フラップ扉', await rowsAre(page, range, 'tray | drawer | flap'));
  await rowCard(page, 2).getByRole('button', { name: '区画を増やす' }).click();
  check('区画を増やす: two flaps side by side', await rowsAre(page, range, 'tray | drawer | flap,flap'));
  p = await previewIs(page, range);
  check('…the preview draws both', previewOk(p) && p.want.flap === 2 && p.want.flapCells === 2, p);
  await setRowKind(page, 1, 'flap');
  check('2段目 → フラップ扉', await rowsAre(page, range, 'tray | flap | flap,flap'));
  p = await previewIs(page, range);
  check('…the preview draws the flaps model.flapRuns lists', previewOk(p) && p.want.flap >= 2 && p.want.flapCells === 3, p);
  await cellMenu(page, 1);
  await typeField(rowCard(page, 1).locator('.ed-cellrow').first().locator('input').nth(1), 'トースター');
  check('a flap cell named トースター: its label in the preview', await until(page, (sel) =>
    [...document.querySelectorAll(`${sel} .ed-front-cell[data-face="flap"] .ed-front-label`)].some((n) => n.textContent === 'トースター'), PREVIEW),
  await page.evaluate((sel) => [...document.querySelectorAll(`${sel} .ed-front-label`)].map((n) => n.textContent), PREVIEW));
  await showPreview(page);
  await shot(page, DIR, 'editor-flaprange-flaps');
  check('…its front view in 見る', await openById(page, range) && (await viewOf(page, ELEV, PRE.elev, await wanted(page, { id: range }))).length === 0
    && (await strays(page, ELEV, PRE.elev)).length === 0);
  await shot(page, DIR, 'elev-flaprange-flaps');

  // ---------------------------------------------------------------- テレビ台（フラップ扉）: one flap over two cells
  const tv = fid('flaptvboard');
  check('テレビ台（フラップ扉）: open in the editor', await editPiece(page, 'flaptvboard'));
  p = await previewIs(page, tv);
  let notes = await layoutNotes(page);
  let leaves = await page.evaluate((sel) => [...document.querySelectorAll(`${sel} .ed-front-cell[data-face="flap"]`)].map((n) => n.dataset.leaf).sort(), PREVIEW);
  check('one flap over the two middle cells (top and bottom), tallDoorsNote', previewOk(p) && p.want.flap === 1 && p.want.flapCells === 2
    && same(leaves, ['bottom', 'top']) && notes.front === T.tallDoors && notes.look === null, { p, leaves, notes });
  await (await cellMenu(page, 1, 1)).selectOption('drawer');
  check('the lower middle cell → 引き出し', await rowsAre(page, tv, 'drawer,flap,drawer | drawer,drawer,drawer'));
  p = await previewIs(page, tv);
  leaves = await page.evaluate((sel) => [...document.querySelectorAll(`${sel} .ed-front-cell[data-face="flap"]`)].map((n) => n.dataset.leaf), PREVIEW);
  check('…the flap covers the upper cell alone', previewOk(p) && p.want.flap === 1 && p.want.flapCells === 1 && same(leaves, ['one']), { p, leaves });
  await (await cellMenu(page, 1, 1)).selectOption('flap');
  check('…and both again as フラップ扉', await rowsAre(page, tv, 'drawer,flap,drawer | drawer,flap,drawer'));
  // sizes to the limits
  await typeField(sizeField(page, '幅'), '600');
  check('幅 600 (the limit) is taken', await until(page, (i) => window.__shimai.getState().furniture.find((x) => x.id === i)?.width === 600, tv));
  p = await previewIs(page, tv);
  check('…the flap inside the frame', previewOk(p) && p.want.flap === 1, p);
  await typeField(sizeField(page, '幅'), '5');
  await settle(page, 200);
  check('幅 5 is refused, the piece as it was', (await stored(page, tv)).width === 600);
  await sizeField(page, '幅').press('Escape');
  await typeField(sizeField(page, '幅'), '150');
  await until(page, (i) => window.__shimai.getState().furniture.find((x) => x.id === i)?.width === 150, tv);

  // ---------------------------------------------------------------- 複製, マイ家具, 削除
  const before = await page.evaluate(() => window.__shimai.getState().furniture.map((f) => f.id));
  await page.click('.ed-furnview [data-act="duplicate"]');
  check('複製 adds a copy', await until(page, (n) => window.__shimai.getState().furniture.length === n + 1, before.length));
  const copyId = await page.evaluate((ids) => window.__shimai.getState().furniture.find((f) => !ids.includes(f.id))?.id ?? null, before);
  check('…open in the editor, with the same kinds and the flap', !!copyId && await editorShows(page, copyId)
    && same((await wanted(page, { id: copyId })).kinds, ['drawer,flap,drawer', 'drawer,flap,drawer']) && previewOk(await previewIs(page, copyId)));
  await page.click('.ed-furnview [data-act="save-template"]');
  check('マイ家具に保存', await until(page, () => window.__shimai.getState().templates.length === 1));
  const tid = await page.evaluate(() => window.__shimai.getState().templates[0].id);
  await openCatalog(page, 'mine');
  const mine = await drawn(page, `${templateCard(tid)} .ed-mini`, PRE.edmini);
  check('…its card in マイ家具 draws the flap', mine?.flap === 1 && mine.flapCells === 2, mine);
  await shot(page, DIR, 'catalog-mine-flap');
  const made = await addTemplate(page, tid);
  check('added from マイ家具: a テレビ台 with its フラップ扉', !!made && await editorShows(page, made)
    && same((await wanted(page, { id: made })).kinds, ['drawer,flap,drawer', 'drawer,flap,drawer']) && previewOk(await previewIs(page, made)));
  await page.click('.ed-furnview [data-act="delete"]');
  const d = await dialog(page);
  check('削除 asks first', !!d && d.buttons.includes('削除する'), d);
  await answer(page, '削除する');
  check('…and removes it', await until(page, (i) => !window.__shimai.getState().furniture.some((f) => f.id === i), made));
}

async function fronts(page) {
  // ---------------------------------------------------------------- 折れ戸のクローゼット
  const closet = fid('foldcloset');
  check('折れ戸のクローゼット: open in the editor', await editPiece(page, 'foldcloset'));
  let p = await previewIs(page, closet);
  let notes = await layoutNotes(page);
  const sides = await page.evaluate((sel) => [...document.querySelectorAll(`${sel} .ed-front-fold`)].map((n) => n.dataset.side), PREVIEW);
  check('two pairs of fold doors over the 枕棚 and the ハンガーパイプ (drawn as dashed cells), no note', previewOk(p) && p.want.fold === 2 && p.want.foldCells === 2
    && same(sides, ['end', 'start']) && notes.look === null && notes.front === null, { p, sides, notes });
  await setRowKind(page, 1, 'drawer');
  check('2段目 → 引き出し', await rowsAre(page, closet, 'shelf | drawer'));
  p = await previewIs(page, closet);
  notes = await layoutNotes(page);
  check('…the fold doors go, and foldOffNote says when they come', previewOk(p) && p.want.fold === 0 && notes.look === T.foldOff, { p, notes });
  await showPreview(page);
  await shot(page, DIR, 'editor-foldcloset-off');
  await setRowKind(page, 1, 'hang');
  check('2段目 → ハンガー掛け', await rowsAre(page, closet, 'shelf | hang'));
  p = await previewIs(page, closet);
  notes = await layoutNotes(page);
  check('…the fold doors are back, the note gone', previewOk(p) && p.want.fold === 2 && notes.look === null, { p, notes });
  await rowCard(page, 0).getByRole('button', { name: '区画を増やす' }).click();
  check('区画を増やす in the 枕棚 row', await rowsAre(page, closet, 'shelf,shelf | hang'));
  p = await previewIs(page, closet);
  check('…the preview draws what model.foldRule says', previewOk(p), p);
  check('…in 見る too', await openById(page, closet) && (await viewOf(page, ELEV, PRE.elev, await wanted(page, { id: closet }))).length === 0
    && (await strays(page, ELEV, PRE.elev)).length === 0);

  // ---------------------------------------------------------------- スライド式本棚
  const shelf = fid('slideshelf');
  check('スライド式本棚: open in the editor', await editPiece(page, 'slideshelf'));
  p = await previewIs(page, shelf);
  notes = await layoutNotes(page);
  check('two front units, two rails, the 5 cells of the back shelf set back, no note', previewOk(p) && p.want.unitbox === 2 && p.want.rail === 2 && p.want.back === 5
    && p.want.look === 'slidefront' && notes.look === null, { p, notes });
  await rowCard(page, 0).getByRole('button', { name: '区画を減らす' }).click();
  if (await dialog(page)) await answer(page, '削除する');
  check('区画を減らす in the top row', await until(page, (i) => window.__shimai.model.normalizeLayout(window.__shimai.getState().furniture.find((x) => x.id === i).layout).rows[0].cells.length === 2, shelf));
  p = await previewIs(page, shelf);
  notes = await layoutNotes(page);
  check('…the rows no longer line up: a plain bookcase, and slideOffNote says when it slides', previewOk(p) && p.want.unitbox === 0 && p.want.rail === 0 && p.want.back === 0
    && p.want.look === null && notes.look === T.slideOff, { p, notes });
  await showPreview(page);
  await shot(page, DIR, 'editor-slideshelf-off');
  await rowCard(page, 0).getByRole('button', { name: '区画を増やす' }).click();
  await until(page, (i) => window.__shimai.model.normalizeLayout(window.__shimai.getState().furniture.find((x) => x.id === i).layout).rows[0].cells.length === 3, shelf);
  await rowCard(page, 0).getByRole('button', { name: '幅をそろえる' }).click().catch(() => {});
  p = await previewIs(page, shelf);
  notes = await layoutNotes(page);
  check('区画を増やす (three even cells again): it slides again, the note gone', previewOk(p) && p.want.unitbox === 2 && p.want.back === 5 && notes.look === null, { p, notes });
  await setRowKind(page, 2, 'drawer');
  await until(page, (i) => window.__shimai.model.normalizeLayout(window.__shimai.getState().furniture.find((x) => x.id === i).layout).rows[2].cells[0].kind === 'drawer', shelf);
  p = await previewIs(page, shelf);
  notes = await layoutNotes(page);
  check('3段目 → 引き出し: plain again, with the note', previewOk(p) && p.want.unitbox === 0 && notes.look === T.slideOff, { p, notes });
  await setRowKind(page, 2, 'shelf');
  await until(page, (i) => window.__shimai.model.normalizeLayout(window.__shimai.getState().furniture.find((x) => x.id === i).layout).rows[2].cells[0].kind === 'shelf', shelf);
  p = await previewIs(page, shelf);
  check('3段目 → 棚: it slides again', previewOk(p) && p.want.unitbox === 2, p);

  // ---------------------------------------------------------------- 食器棚（引き戸）: glass in the upper 引き戸
  const cup = fid('slidecupboard');
  check('食器棚（引き戸）: open in the editor', await editPiece(page, 'slidecupboard'));
  p = await previewIs(page, cup);
  check('the upper 引き戸 is glass, the lower one wood', previewOk(p) && p.want.glass === 1, p);
  const glassBox = await page.evaluate((sel) => {
    const g = document.querySelector(`${sel} .ed-front-cell[data-face="glass"]`);
    const w = [...document.querySelectorAll(`${sel} .ed-front-cell[data-kind="slide"]:not([data-face])`)][0];
    return { glass: g ? getComputedStyle(g).backgroundColor : null, wood: w ? getComputedStyle(w).backgroundColor : null };
  }, PREVIEW);
  check('…painted as a pane, unlike the wooden one', !!glassBox.glass && !!glassBox.wood && glassBox.glass !== glassBox.wood, glassBox);
  await setRowKind(page, 0, 'shelf');
  check('1段目 → 棚', await rowsAre(page, cup, 'shelf | drawer,drawer | slide'));
  p = await previewIs(page, cup);
  check('…no glass left', previewOk(p) && p.want.glass === 0, p);
  await setRowKind(page, 0, 'slide');
  check('1段目 → 引き戸', await rowsAre(page, cup, 'slide | drawer,drawer | slide'));
  p = await previewIs(page, cup);
  check('…the glass is back', previewOk(p) && p.want.glass === 1, p);

  // ---------------------------------------------------------------- 洗面化粧台（扉と引き出し）: its ミラーキャビネット
  const vanity = fid('vanitydrawer');
  check('洗面化粧台（扉と引き出し）: open in the editor', await editPiece(page, 'vanitydrawer'));
  const cab = (v) => page.locator(`.ed-furnview .ed-vanityparts .ed-prow[data-part="mirrorcab"] .ed-seg-btn[data-value="${v}"]`);
  const cabOn = (on) => until(page, ([i, want]) => {
    const { getState, model: m } = window.__shimai;
    return !!m.vanitySummary(getState().furniture.find((x) => x.id === i))?.mirrorcab === want;
  }, [vanity, on]);
  check('部品 offers ミラーキャビネット, あり', await cab('on').getAttribute('aria-pressed') === 'true');
  check('段と仕切り shows 洗面台の下: a door beside a drawer, twice', same((await wanted(page, { id: vanity, part: true })).kinds, ['door,drawer', 'door,drawer']));
  await cab('off').click();
  check('ミラーキャビネット なし', await cabOn(false));
  check('…the toast says the new height', await until(page, () => window.__toastLog.some((t) => /^ミラーキャビネットを外したので、高さを\d+cmにしました$/.test(t))), await toastLog(page));
  await cab('on').click();
  check('ミラーキャビネット あり', await cabOn(true));
  check('…the piece is valid again with its 3 mirror doors', model.validateFurniture(await stored(page, vanity)).length === 0
    && (await page.evaluate((i) => { const { getState, model: m } = window.__shimai; return m.storageCells(getState().furniture.find((x) => x.id === i)).length; }, vanity)) === 7);

  // ---------------------------------------------------------------- プラスチックチェスト: its wooden top stays
  const chest = fid('plasticchest');
  check('プラスチックチェスト: open in the editor', await editPiece(page, 'plasticchest'));
  p = await previewIs(page, chest);
  const menus = await kindMenus(page, chest);
  check('the wooden top band over 5 drawers; the kinds are 引き出し and 棚', previewOk(p) && p.want.top === 1 && menus.every((m) => same(m.got, ['引き出し', '棚'])), { p, menus });
  await setRowKind(page, 0, 'shelf');
  check('1段目 → 棚', await rowsAre(page, chest, 'shelf | drawer | drawer | drawer | drawer'));
  await typeField(sizeField(page, '高さ'), '600');
  await until(page, (i) => window.__shimai.getState().furniture.find((x) => x.id === i)?.height === 600, chest);
  p = await previewIs(page, chest);
  check('高さ 600: the top band stays', previewOk(p) && p.want.top === 1 && (await stored(page, chest)).height === 600, p);

  // ---------------------------------------------------------------- 畳ユニット
  const unit = fid('tatamiunit');
  check('畳ユニット: open in the editor', await editPiece(page, 'tatamiunit'));
  p = await previewIs(page, unit);
  check('a 畳 top over its 2 drawers', previewOk(p) && p.want.tatami === 1 && p.want.look === 'tatami', p);
  await setRowKind(page, 1, 'shelf');
  check('2段目 → 棚', await rowsAre(page, unit, 'drawer | shelf'));
  p = await previewIs(page, unit);
  check('…the 畳 top stays', previewOk(p) && p.want.tatami === 1, p);
}

const EDITED = ['floorbed', 'lidbed', 'longchestbed', 'tatamibed', 'flaprange', 'flaptvboard', 'foldcloset', 'slideshelf', 'slidecupboard',
  'vanitydrawer', 'plasticchest', 'tatamiunit'];

async function editor() {
  console.log('\n[editor] desktop 1440×900, light: rows, kinds, sizes and 部品 of the new pieces');
  const app = await launchRoom({ keys: EDITED, scene: false, width: 1400, depth: 1400 });
  const { page } = app;
  try {
    await watchToasts(page);
    await lidbeds(page);
    await flaps(page);
    await fronts(page);
    const invalid = await page.evaluate(() => {
      const { getState, model: m } = window.__shimai;
      return getState().furniture.map((f) => [f.name, m.validateFurniture(f)]).filter(([, e]) => e.length);
    });
    check('after all of it every piece is valid', invalid.length === 0, invalid);
    cleanRun(check, app, 'editor');
  } finally {
    await app.close();
  }
}

// ------------------------------------------------------------------------------------------ every piece, every kind

// The look-note slot as the rules of §4.2 want it for the stored piece (null: nothing to say).
const lookNoteWanted = (page, id) => page.evaluate(([i, t]) => {
  const { getState, model: m } = window.__shimai;
  const f = getState().furniture.find((x) => x.id === i);
  const pre = m.PRESETS[f.type] ?? {};
  const cells = m.computeCells(f);
  if (pre.look === 'slidefront') return m.slideFront(f, cells) ? null : t.slideOff;
  if (pre.foldDoors === true) return m.foldRule(f, cells) ? null : t.foldOff;
  const lids = m.lidBedLayout(f);
  if (!lids || !(lids.lids.length || lids.closed.length)) return null;
  const shutTop = !lids.lids.length && cells.some((c) => c.row === 0 && lids.closed.includes(c.id));
  return shutTop ? t.lidShut : m.lookOf(f) === 'tatami' ? t.tatami : t.mattress;
}, [id, { slideOff: T.slideOff, foldOff: T.foldOff, lidShut: T.lidShut, tatami: T.lid('畳'), mattress: T.lid('マットレス') }]);

async function sweep() {
  console.log('\n[sweep] desktop 1440×900, light: each of the 20 through the kinds of its top row, a row more, a cell more');
  const app = await launchRoom({ keys: [...NEW, 'closet'], scene: false, width: 2000, depth: 2000 });
  const { page } = app;
  const topKinds = (id) => page.evaluate((i) => {
    const { getState, model: m } = window.__shimai;
    const whole = getState().furniture.find((x) => x.id === i);
    const f = m.isPartsBed(whole) || (m.hasParts(whole) && m.furnitureParts(whole).length > 1) ? m.partFurniture(whole, 'main') : whole;
    const rows = m.normalizeLayout(f.layout).rows;
    return { n: rows.length, top: rows[0].cells.map((c) => c.kind), valid: m.validateFurniture(whole).length === 0 };
  }, id);
  try {
    await watchToasts(page);
    for (const key of NEW) {
      const id = fid(key);
      const bad = [];
      // what the page shows of the piece as it is now, against the model: the preview, the note, the kind menus
      const look = async (what) => {
        const p = await previewIs(page, id);
        const notes = await layoutNotes(page);
        const want = await lookNoteWanted(page, id);
        const menus = await kindMenus(page, id);
        const now = await topKinds(id);
        if (!previewOk(p)) bad.push(`${what}: preview ${[...p.off, ...p.strays].join('; ')}`);
        if (notes.look !== want) bad.push(`${what}: note ${notes.look} ≠ ${want}`);
        if (!menus.every((m) => same(m.got, m.want))) bad.push(`${what}: kind menus`);
        if (!now.valid) bad.push(`${what}: not valid`);
        return now;
      };
      if (!await editPiece(page, key)) bad.push('does not open');
      const first = await look('as it comes');
      const kinds = await rowKind(page, 0).evaluate((menu) => [...menu.options].filter((o) => !o.disabled).map((o) => o.value));
      let tried = 0;
      for (const kind of kinds) {
        if (kind === 'void' && first.n < 2) continue;                 // a piece keeps one compartment at least
        await rowKind(page, 0).selectOption(kind);
        const took = await until(page, ([i, k]) => {
          const { getState, model: m } = window.__shimai;
          const whole = getState().furniture.find((x) => x.id === i);
          const f = m.isPartsBed(whole) || (m.hasParts(whole) && m.furnitureParts(whole).length > 1) ? m.partFurniture(whole, 'main') : whole;
          return m.normalizeLayout(f.layout).rows[0].cells.every((c) => c.kind === k);
        }, [id, kind], 4000);
        if (!took) bad.push(`1段目 → ${kindLabel(kind)}: not stored`);
        await look(`1段目 → ${kindLabel(kind)}`);
        tried += 1;
      }
      const back = first.top.every((k) => k === first.top[0]) ? first.top[0] : kinds.find((k) => k !== 'void');
      await rowKind(page, 0).selectOption(back);
      await settle(page, 150);
      const add = page.locator('.ed-furnview [data-act="add-row"]');
      if (await add.isEnabled()) {
        await add.click();
        if (!await until(page, ([i, n]) => {
          const { getState, model: m } = window.__shimai;
          const whole = getState().furniture.find((x) => x.id === i);
          const f = m.isPartsBed(whole) || (m.hasParts(whole) && m.furnitureParts(whole).length > 1) ? m.partFurniture(whole, 'main') : whole;
          return m.normalizeLayout(f.layout).rows.length === n + 1;
        }, [id, first.n], 4000)) bad.push('段を追加: no row more');
        await look('段を追加');
      }
      const more = rowCard(page, 0).getByRole('button', { name: '区画を増やす' });
      if (await more.isEnabled()) {
        await more.click();
        await look('区画を増やす');
      }
      const shown = await openById(page, id);
      const d = await viewOf(page, ELEV, PRE.elev, await wanted(page, { id }));
      const out = await strays(page, ELEV, PRE.elev);
      if (!shown || d.length || out.length) bad.push(`見る: ${[shown ? '' : 'not shown', ...d, ...out].filter(Boolean).join('; ')}`);
      check(`${label(key)}: ${tried} kinds in its top row, a row more, a cell more — the preview, the note, the menus and 見る follow the model`, bad.length === 0, bad);
    }

    // ---------------------------------------------------------------- 押入れチェスト into a 押し入れ
    check('押し入れ: open in the editor', await editPiece(page, 'closet'));
    const inside = page.locator('.ed-furnview .ed-sec', { has: page.locator('.ed-sec-title', { hasText: 'この中に置く' }) });
    await inside.getByLabel('段', { exact: true }).selectOption({ label: '下段' });
    const put = inside.locator('.ed-preset[data-preset="oshiirechest"]');
    check('この中に置く offers 押入れチェスト, named for the piece and the 段', await until(page, (sel) =>
      [...document.querySelectorAll('.ed-furnview .ed-sec .ed-preset[data-preset="oshiirechest"]')].some((b) => b.getAttribute('aria-label') === sel),
    '押入れチェストを「押し入れ」の「下段」に置く'), await put.getAttribute('aria-label'));
    await put.click();
    check('…a click puts one into 下段 and opens it', await until(page, (closet) => {
      const s = window.__shimai.getState();
      const f = s.furniture.find((x) => x.id === s.selection.furnitureId);
      return f?.type === 'oshiirechest' && f.restsOn === closet && !!f.restsIn && window.__shimai.editor.debugInfo().furnitureId === f.id;
    }, fid('closet')));
    check('…with its toast', await until(page, () => window.__toastLog.some((t) => /^「押入れチェスト 2」を「押し入れ」の「下段」に追加しました/.test(t))), await toastLog(page));
    cleanRun(check, app, 'sweep');
  } finally {
    await app.close();
  }
}

// ------------------------------------------------------------------------------------------ things in the new places

const FORM = '.modal-layer:not(.is-closing) form.form';
const title = (page, text) => until(page, (t) => document.getElementById('pv-title')?.textContent.trim() === t, text);

// The four places of §5.2: [piece, how its cell is found in the page, the thing].
const PLACES = [
  ['flapshoebox', 'flap', 'スニーカー'],
  ['floorbed', 'lid', '冬の毛布'],
  ['foldcloset', 'fold', '礼服'],
  ['slideshelf', 'back', '卒業アルバム'],
];
const placeOf = (page, key, how) => page.evaluate(([id, h]) => {
  const { getState, model: m } = window.__shimai;
  const f = getState().furniture.find((x) => x.id === id);
  const cells = m.computeCells(f);
  const c = h === 'flap' ? cells.find((x) => x.kind === 'flap')
    : h === 'lid' ? cells.find((x) => x.kind === 'lid')
      : h === 'fold' ? cells.find((x) => x.id === m.foldRule(f, cells)?.cells.at(-1))
        : cells.find((x) => x.id === m.slideFront(f, cells)?.back.cells[1]);
  return c ? { id: c.id, label: m.cellLabel(f, c.id), kind: c.kind, piece: m.furnitureName(f) } : null;
}, [fid(key), how]);
const thingNamed = (page, name) => page.evaluate((n) => {
  const it = window.__shimai.getState().items.find((x) => x.name === n);
  return it ? { id: it.id, furnitureId: it.furnitureId, cellId: it.cellId, status: it.status ?? null } : null;
}, name);

// Types the thing's name into the search, opens its one result. → { loc (the result's place), selection }.
async function findThing(page, name, { mobile = false } = {}) {
  const press = (sel) => (mobile ? page.tap(sel) : page.click(sel));
  await press('#search-input');
  await page.locator('#search-input').fill(name);
  const one = await until(page, (n) => {
    const rows = [...document.querySelectorAll('[data-screen="results"] .res-row')];
    return rows.length === 1 && rows[0].querySelector('.res-name')?.textContent === n;
  }, name);
  const loc = await page.evaluate(() => document.querySelector('[data-screen="results"] .res-row .res-loc')?.textContent ?? null);
  if (one) await press('[data-screen="results"] .res-row');
  const shown = one && await title(page, name);
  const selection = await page.evaluate(() => ({ ...window.__shimai.getState().selection }));
  const place = await page.evaluate(() => [...document.querySelectorAll('.loc-text')].filter((n) => n.getClientRects().length).map((n) => n.textContent).join(' '));
  await act(page, 'clearQuery');
  return { one, loc, shown, selection, place };
}

async function things() {
  console.log('\n[things] desktop 1440×900, light: a thing behind a flap, under a ふた, behind a fold door and on the back shelf');
  const app = await launchRoom({ keys: PLACES.map(([key]) => key), scene: false, width: 800, depth: 800 });
  const { page } = app;
  try {
    await watchToasts(page);
    const made = {};
    for (const [key, how, name] of PLACES) {
      const at = await placeOf(page, key, how);
      check(`${label(key)}: its front view`, await openPiece(page, key) && !!at, at);
      const want = await wanted(page, { id: fid(key) });
      check('…draws what the model says', (await viewOf(page, ELEV, PRE.elev, want)).length === 0 && (await strays(page, ELEV, PRE.elev)).length === 0,
        await drawn(page, ELEV, PRE.elev));
      await shot(page, DIR, `elev-${key}`);
      // a real click on the cell: nothing drawn over it takes the click
      await page.locator(`${ELEV} .elev-cell[data-c="${at.id}"]`).click();
      check(`a click on ${at.label} opens that place`, await title(page, at.label) && await page.evaluate(([f, c]) => {
        const s = window.__shimai.getState().selection;
        return s.furnitureId === f && s.cellId === c;
      }, [fid(key), at.id]), await page.evaluate(() => window.__shimai.getState().selection));
      check('…the small front view beside it marks the cell and draws the same shapes', await until(page, ([sel, c]) =>
        !!document.querySelector(`${sel} .elev-cell.is-selected[data-c="${c}"]`), [LOCATOR, at.id]) && (await viewOf(page, LOCATOR, PRE.elev, want)).length === 0,
      await drawn(page, LOCATOR, PRE.elev));
      await page.locator('[data-act="add-item"]').filter({ visible: true }).first().click();
      check('物を登録 opens the form', await until(page, (s) => !!document.querySelector(s), FORM));
      await page.locator(`${FORM} input.input`).first().fill(name);
      await page.locator(FORM).getByRole('button', { name: '登録する', exact: true }).click();
      check(`「${name}」 is registered there`, await until(page, ([n, f, c]) => window.__shimai.getState().items.some((x) => x.name === n && x.furnitureId === f && x.cellId === c),
        [name, fid(key), at.id]), await thingNamed(page, name));
      await until(page, () => !document.querySelector('.modal-layer'));
      made[key] = { at, thing: await thingNamed(page, name) };
      check('…listed in its place', await until(page, (n) => [...document.querySelectorAll('[data-screen="cell"] .tile-name')].some((x) => x.textContent === n), name));
      if (key === 'flapshoebox' || key === 'slideshelf') await shot(page, DIR, `cell-${key}`);
      check('…and counted in the piece\'s front view', await openPiece(page, key) && await until(page, ([sel, c]) =>
        document.querySelector(`${sel} .elev-cell[data-c="${c}"] .elev-count`)?.textContent === '1個', [ELEV, at.id]),
      await page.evaluate(([sel, c]) => document.querySelector(`${sel} .elev-cell[data-c="${c}"] .elev-count`)?.textContent ?? null, [ELEV, at.id]));
    }

    // ---------------------------------------------------------------- 使用中
    const shoe = made.flapshoebox;
    await act(page, 'setItemStatus', shoe.thing.id, { status: 'inUse' });
    await act(page, 'selectCell', fid('flapshoebox'), shoe.at.id);
    check('スニーカー marked 使用中: its tile behind the flap shows the mark', await until(page, (i) =>
      document.querySelector(`[data-screen="cell"] .tile[data-id="${i}"] .chip-mark`)?.textContent === '使用中', shoe.thing.id));
    await shot(page, DIR, 'cell-flap-inuse');

    // ---------------------------------------------------------------- the search opens the place
    for (const [key, , name] of PLACES) {
      const { at, thing } = made[key];
      const found = await findThing(page, name);
      check(`search 「${name}」: one result at ${at.piece} › ${at.label}`, found.one && found.loc === `${at.piece} › ${at.label}`, found);
      check('…opening it shows the thing in that place', found.shown && found.selection.furnitureId === fid(key) && found.selection.cellId === at.id
        && found.selection.itemId === thing.id && found.place.includes(`${at.piece} › ${at.label}`), found);
    }

    // ---------------------------------------------------------------- a reload keeps it
    await page.reload({ waitUntil: 'domcontentloaded', timeout: 90000 });
    await waitForReady(page, { timeout: 60000 });
    app.consoleErrors.length = 0;
    await watchToasts(page);
    for (const [key, , name] of PLACES) {
      const { at, thing } = made[key];
      const now = await thingNamed(page, name);
      check(`after a reload 「${name}」 is still at ${at.piece} › ${at.label}`, now?.id === thing.id && now.furnitureId === fid(key) && now.cellId === at.id, now);
    }
    check('…スニーカー still 使用中', (await thingNamed(page, 'スニーカー'))?.status === 'inUse');
    const again = await findThing(page, '卒業アルバム');
    check('…the search still opens the back shelf', again.one && again.shown && again.selection.cellId === made.slideshelf.at.id, again);
    let off = [];
    for (const [key] of PLACES) {
      const shown = await openPiece(page, key);
      const d = await viewOf(page, ELEV, PRE.elev, await wanted(page, { id: fid(key) }));
      if (!shown || d.length) off.push(`${key}: ${d.join('; ')}`);
    }
    check('…and the front views draw the same', off.length === 0, off);
    await act(page, 'selectFurniture', null);
    await until(page, (sel) => !!document.querySelector(sel), cardMini(fid('floorbed')));
    off = [];
    for (const [key] of PLACES) {
      const d = await viewOf(page, cardMini(fid(key)), PRE.mini, await wanted(page, { id: fid(key) }));
      const n = await page.evaluate((id) => document.querySelector(`.fcard[data-id="${id}"] .fcard-count`)?.textContent ?? null, fid(key));
      if (d.length || !/1/.test(n ?? '')) off.push(`${key}: ${d.join('; ')} count ${n}`);
    }
    check('the overview: each card with its front view and its 1 thing', off.length === 0, off);
    await shot(page, DIR, 'overview-things');
    cleanRun(check, app, 'things');
  } finally {
    await app.close();
  }
}

// ------------------------------------------------------------------------------------------ CSV and backup

const CSV_HEADER = '名前,部屋,家具,場所（段）,メモ,状態,貸した相手,日付,写真の有無,登録日';

async function data() {
  console.log('\n[data] desktop 1440×900, light: 物の一覧 (CSV) and a backup with a flap cell and a 床板下のふた bed');
  const things = [['flapshoebox', '1段目・左', 'スニーカー'], ['floorbed', '床板下・足側', '冬の毛布'], ['floorbed', '宮棚', '目覚まし時計'], ['flaptvboard', 'フラップ扉の中・上', 'ゲーム機']];
  const app = await launchRoom({ keys: ['flapshoebox', 'floorbed', 'flaptvboard'], things, scene: false, width: 800, depth: 800 });
  const { page } = app;
  const run = (name, ...args) => page.evaluate(async ([n, a]) => {
    try {
      return { ok: true, value: (await window.__shimai.actions[n](...a)) ?? null };
    } catch (e) {
      return { ok: false, message: e?.message ?? String(e) };
    }
  }, [name, args]);
  try {
    await until(page, () => window.__shimai.getState().canDownload === true);
    // ---------------------------------------------------------------- CSV
    let r = await run('exportItemsCsv');
    const text = await page.evaluate(() => window.__mockClaude.savedText(0));
    const lines = (text ?? '').split('\r\n');
    check('物の一覧を書き出す: saved, the header first', r.ok && r.value === 'saved' && text?.startsWith(`﻿${CSV_HEADER}\r\n`), { r, head: text?.slice(0, 60) });
    const rows = things.map(([key, cell, name]) => `${name},家じゅうの収納,${label(key)},${cell},`);
    check('…the 4 things with their room, their piece and their place (1段目・左, 床板下・足側, 宮棚, フラップ扉の中・上)',
      lines.length === 6 && rows.every((row) => lines.some((l) => l.startsWith(row))), lines.slice(1, 5));

    // ---------------------------------------------------------------- backup, then loss, then restore
    r = await run('saveBackup');
    check('バックアップを保存: saved', r.ok && r.value?.status === 'saved', r);
    const b64 = await page.evaluate(() => window.__mockClaude.savedBase64(1));
    const parsed = await parseBackup(Buffer.from(b64 ?? '', 'base64'));
    const kindsIn = (f) => model.computeCells(f).map((c) => c.kind);
    const byId = new Map(Object.entries(parsed.manifest.furniture));
    check('…the backup holds the フラップ扉 cells and the ふた of the bed as they are stored', byId.size === 3
      && kindsIn(byId.get(fid('flapshoebox'))).every((k) => k === 'flap') && kindsIn(byId.get(fid('floorbed'))).filter((k) => k === 'lid').length === 2
      && kindsIn(byId.get(fid('flaptvboard'))).filter((k) => k === 'flap').length === 2, [...byId.keys()]);
    const before = await page.evaluate(() => {
      const s = window.__shimai.store.getSnapshot();
      return JSON.stringify([s.furniture, s.items].map((list) => [...list].sort((a, b) => (a.id < b.id ? -1 : 1))));
    });
    const gone = [await run('deleteFurniture', fid('flapshoebox'), { withItems: true }), await run('deleteFurniture', fid('floorbed'), { withItems: true })];
    check('then the 下駄箱 and the bed are deleted with their things', gone.every((g) => g.ok)
      && await until(page, () => window.__shimai.getState().furniture.length === 1 && window.__shimai.getState().items.length === 1), gone);
    const restored = await page.evaluate(async () => {
      const list = window.__mockClaude.saved();
      const bin = atob(await window.__mockClaude.savedBase64(1));
      const file = new File([Uint8Array.from(bin, (ch) => ch.charCodeAt(0))], list[1].filename, { type: 'application/zip' });
      try {
        const summary = await window.__shimai.actions.readBackup(file);
        const out = await window.__shimai.actions.restoreBackup(summary);
        return { ok: true, counts: summary.counts, written: out.written, total: out.total };
      } catch (e) {
        return { ok: false, message: e?.message ?? String(e) };
      }
    });
    check('バックアップから戻す: the 2 pieces and their 3 things are written back', restored.ok && restored.written === 5 && restored.counts?.furniture === 3
      && restored.counts?.items === 4, restored);
    await until(page, () => window.__shimai.getState().furniture.length === 3 && window.__shimai.getState().items.length === 4);
    const after = await page.evaluate(() => {
      const s = window.__shimai.store.getSnapshot();
      return JSON.stringify([s.furniture, s.items].map((list) => [...list].sort((a, b) => (a.id < b.id ? -1 : 1))));
    });
    check('…the store is as it was at the backup', after === before);
    const off = [];
    for (const key of ['flapshoebox', 'floorbed', 'flaptvboard']) {
      const shown = await openPiece(page, key);
      const d = await viewOf(page, ELEV, PRE.elev, await wanted(page, { id: fid(key) }));
      if (!shown || d.length) off.push(`${key}: ${d.join('; ')}`);
    }
    check('…and the front views draw the flaps and the ふた again', off.length === 0, off);
    const found = await findThing(page, '冬の毛布');
    check('…「冬の毛布」 is found under its ふた again', found.one && found.loc === `${label('floorbed')} › 床板下・足側` && found.shown, found);
    cleanRun(check, app, 'data');
  } finally {
    await app.close();
  }
}

// ------------------------------------------------------------------------------------------ phone, dark

const PHONE = ['floorbed', 'tatamibed', 'flapshoebox', 'flaptvboard', 'foldcloset', 'slideshelf', 'slidecupboard', 'plasticchest', 'tatamiunit'];

async function phone() {
  console.log('\n[phone] 390×844 (touch), dark: the front views and the editor of the new pieces');
  const app = await launchRoom({ keys: PHONE, things: [['flapshoebox', '2段目・右', '長靴'], ['slideshelf', '奥3段目', '図鑑']], scene: false, mobile: true, colorScheme: 'dark', width: 1200, depth: 1200 });
  const { page } = app;
  try {
    await watchToasts(page);
    let off = [];
    for (const key of PHONE) {
      const shown = await openPiece(page, key, { mobile: true });
      const d = await viewOf(page, ELEV, PRE.elev, await wanted(page, { id: fid(key) }));
      const out = await strays(page, ELEV, PRE.elev);
      const wide = await page.evaluate((sel) => {
        const r = document.querySelector(`${sel} .elev-frame`)?.getBoundingClientRect();
        return !r || r.left < 0 || r.right > innerWidth + 0.5;
      }, ELEV);
      if (!shown || d.length || out.length || wide) off.push(`${key}: ${[shown ? '' : 'not shown', wide ? 'wider than the screen' : '', ...d, ...out].filter(Boolean).join('; ')}`);
      await page.locator(`${ELEV} .elev-frame`).scrollIntoViewIfNeeded();
      await shot(page, DIR, `phone-dark-elev-${key}`);
    }
    check('見る: each front view draws what the model says, inside its frame and the screen', off.length === 0, off);

    // a tap on a flap cell and on a back-shelf cell opens them
    for (const [key, how, thing] of [['flapshoebox', 'flap', null], ['slideshelf', 'back', null]]) {
      const at = await placeOf(page, key, how);
      await openPiece(page, key, { mobile: true });
      await page.locator(`${ELEV} .elev-cell[data-c="${at.id}"]`).scrollIntoViewIfNeeded();
      await page.locator(`${ELEV} .elev-cell[data-c="${at.id}"]`).tap();
      check(`${label(key)}: a tap on ${at.label} opens that place`, await title(page, at.label), thing);
    }
    const found = await findThing(page, '図鑑', { mobile: true });
    check('search 「図鑑」: at スライド式本棚 › 奥3段目, and it opens', found.one && found.loc === 'スライド式本棚 › 奥3段目' && found.shown, found);
    await shot(page, DIR, 'phone-dark-item');

    // the overview's cards
    await act(page, 'selectFurniture', null);
    await page.evaluate(() => window.__shimai.ui.setSheet?.('full'));
    await until(page, (sel) => !!document.querySelector(sel), cardMini(fid('floorbed')));
    off = [];
    for (const key of PHONE) {
      const d = await viewOf(page, cardMini(fid(key)), PRE.mini, await wanted(page, { id: fid(key) }));
      if (d.length) off.push(`${key}: ${d.join('; ')}`);
    }
    check('the overview\'s cards draw what the model says', off.length === 0, off);
    await settle(page, 200);
    await shot(page, DIR, 'phone-dark-overview');

    // the editor
    off = [];
    for (const key of ['floorbed', 'tatamibed', 'flaptvboard', 'foldcloset', 'slideshelf', 'slidecupboard']) {
      const shown = await editPiece(page, key, { mobile: true });
      const p = await previewIs(page, fid(key));
      const notes = await layoutNotes(page);
      const wide = await page.evaluate((sel) => {
        const r = document.querySelector(`${sel} .ed-front-frame`)?.getBoundingClientRect();
        return !r || r.left < 0 || r.right > innerWidth + 0.5;
      }, PREVIEW);
      if (!shown || !previewOk(p) || wide || notes.look !== (LOOK_NOTE[key] ?? null)) off.push(`${key}: ${JSON.stringify({ shown, off: p.off, strays: p.strays, wide, look: notes.look })}`);
      await page.locator(PREVIEW).evaluate((n) => n.scrollIntoView({ block: 'center' }));
      await shot(page, DIR, `phone-dark-editor-${key}`);
    }
    check('編集: 段と仕切り\'s preview draws what the model says, inside the screen, with the piece\'s note', off.length === 0, off);
    check('折れ戸のクローゼット in the editor', await editPiece(page, 'foldcloset', { mobile: true }));
    await rowKind(page, 1).selectOption('drawer');
    check('2段目 → 引き出し: foldOffNote, whole on the phone', await until(page, (t) => {
      const rows = document.querySelector('.ed-furnview .ed-layout > .ed-rows');
      const note = rows?.previousElementSibling;
      return !!note && !note.hidden && note.textContent === t && note.scrollWidth <= note.clientWidth + 1;
    }, T.foldOff), await layoutNotes(page));
    await page.locator(PREVIEW).evaluate((n) => n.scrollIntoView({ block: 'start' }));
    await shot(page, DIR, 'phone-dark-editor-fold-off');
    const id = await addPreset(page, 'flaprange', { mobile: true });
    check('レンジ台 added from the catalog by taps, open in the editor', !!id && await editorShows(page, id) && previewOk(await previewIs(page, id)));
    await page.locator(PREVIEW).evaluate((n) => n.scrollIntoView({ block: 'center' }));
    await shot(page, DIR, 'phone-dark-editor-flaprange');
    cleanRun(check, app, 'phone');
  } finally {
    await app.close();
  }
}

// ------------------------------------------------------------------------------------------ the cards' pictures

// The real 3D view draws a picture for every card (the builders of round 3 are the 3D tasks'; here only that the page
// gets its pictures and stays quiet).
async function thumbs() {
  console.log('\n[thumbs] desktop 1440×900, light, the real 3D view: a picture on each of the 20 cards');
  const app = await launchRoom({ keys: [], width: 400, depth: 400 });
  const { page } = app;
  try {
    check('the 3D view starts', await sceneStarted(page));
    check('edit mode', await editMode(page));
    const lost = [];
    for (const cat of model.CATEGORIES) {
      const fresh = NEW.filter((k) => model.PRESETS[k].category === cat.key);
      if (!fresh.length) continue;
      await openCatalog(page, cat.key);
      for (const key of fresh) {
        await page.locator(presetCard(key)).scrollIntoViewIfNeeded();
        const ok = await until(page, (sel) => {
          const li = document.querySelector(sel)?.closest('.ed-cat-item');
          const img = li?.querySelector('.ed-cat-img');
          return !!li && li.classList.contains('has-pic') && !!img && !img.hidden && img.naturalWidth > 0;
        }, presetCard(key), 30000);
        if (!ok) lost.push(key);
      }
      if (cat.key === 'bed' || cat.key === 'kitchen') await shot(page, DIR, `thumbs-${cat.key}`);
    }
    check('every one of the 20 cards shows its picture', lost.length === 0, lost);
    await closeCatalog(page);
    cleanRun(check, app, 'thumbs');
  } finally {
    await app.close();
  }
}

const t0 = Date.now();
for (const [name, run] of Object.entries({ catalog, editor, sweep, things, data, phone, thumbs })) {
  if (only && !name.includes(only)) continue;
  try {
    await run();
  } catch (err) {
    check(`${name} ran to the end`, false, String(err?.stack ?? err).split('\n').slice(0, 5).join(' | '));
  }
}
console.log(`\n${failures() ? `${failures()} FAILED` : 'all ok'} (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
process.exit(failures() ? 1 : 0);
