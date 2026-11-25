// Round 2's new shapes in the page (design 2026-11-06 §5.2, §5.3, §6, §7.5): the 洗面化粧台's 部品 (its mirror cabinet
// on and off from the keyboard, the confirm when a thing loses its place, the cabinet's sizes with their notes, the
// part switcher of 段と仕切り), the counters, the racks' bands and the table in the front views and in the editor's
// previews, and a 吊り戸棚 hung over a システムキッチン (no overlap, in the editor and in the 3D view). Desktop
// 1440 × 900 in the light; phone 390 × 844 (touch) in the dark. The 3D view is a stand-in except for the 吊り戸棚 (its
// overlap tint is the 3D view's). Expected values come from the model in the page. Screenshots: test/out/shapes68/.
// Exit code 1 on any failure.
//   node test/e2e/shapes68.mjs            every section
//   node test/e2e/shapes68.mjs vanity     only the sections whose name contains "vanity"
import {
  model, checker, until, settle, shot, act, sleep, launchRoom, cleanRun, fid, openPiece, openById, editPiece, editById,
  editMode, layoutNotes, watchToasts, toastSeen, toastLog, dialog, answer, typeField, noteOf, sceneStarted, sceneIdle,
  ELEV, PREVIEW,
} from './round2-lib.mjs';
import { addPreset } from './catalog-lib.mjs';

const only = process.argv[2] || '';
const { check, failures } = checker();
const DIR = 'shapes68';
const T = {
  hint: '鏡の裏の収納（ミラーキャビネット）を付けたり外したりできます。「サイズ」の高さを変えると、カウンターの高さが変わります。',
  mirrorcabNote: '扉はすべて鏡になります。「なし」にした区画は、物をしまわない鏡になります。',
  off: 'ミラーキャビネットを外したので、高さを85cmにしました',
  on: 'ミラーキャビネットを付けたので、高さを178cmにしました',
  title: '「ミラーキャビネット」を外しますか？',
  body: 'ミラーキャビネットに1個の物が登録されています。外すと「場所が未設定」になり、あとで別の場所に移せます。',
  tallNote: '入る大きさに合わせて、高さを120cmにしました',
  tallToast: 'ミラーキャビネットの高さを変えたので、高さを205cmにしました',
  deepNote: '入る大きさに合わせて、奥行きを30cmにしました',
};
const kindLabel = (k) => (k === 'void' ? 'なし（収納なし）' : model.CELL_KINDS[k]?.label ?? k);
const SEC = '.ed-furnview .ed-vanityparts';
const SWITCH = '.ed-furnview .ed-partsw';

// Waits until an input shows `text`.
async function valueIs(locator, text, ms = 4000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    if (await locator.inputValue().catch(() => null) === text) return true;
    await sleep(50);
  }
  return false;
}

const activeInfo = (page) => page.evaluate(() => {
  const a = document.activeElement;
  return a ? `${a.tagName}.${a.className}[${a.dataset?.value ?? ''}] ${a.textContent?.trim().slice(0, 20) ?? ''}` : null;
});

// What a front view draws, by class: the elevation (prefix elev) or the editor's preview (prefix ed-front).
const drawn = (page, sel, pre) => page.evaluate(([s, p]) => {
  const root = document.querySelector(s);
  const all = (q) => [...(root?.querySelectorAll(q) ?? [])];
  const bottom = (n) => parseFloat(n.style.top) + parseFloat(n.style.height);   // % from the top: 100 is the floor
  return {
    voids: root?.getAttribute('data-voids') ?? null,
    tops: all(`.${p}-top`).length,
    parts: all(`.${p}-part`).length,
    legs: all(`.${p}-part[data-role="leg"]`).length,
    open: all(`.${p}-open`).map(bottom),
    cells: all(`.${p}-cell`).length,
    drawers: all(`.${p}-cell[data-kind="drawer"]`).length,
    voidCells: all(`.${p}-void, .${p}-cell[data-kind="void"]`).length,
    mirrors: all(`.${p}-leaf[data-face="mirror"]`).length,
    full: all(`.${p}-leaf[data-face="mirror"][data-full]`).length,
    wood: all(`.${p}-leaf[data-face="wood"]`).length,
  };
}, [sel, pre]);
const elevOf = (page) => drawn(page, ELEV, 'elev');
const previewOf = (page) => drawn(page, PREVIEW, 'ed-front');

// The model's side of a piece (or of one of its parts): the counter band, the table's front legs, the drawers, the
// 「なし」 cells, the leaves.
const modelOf = (page, id, partRole = null) => page.evaluate(([i, role]) => {
  const { getState, model: m } = window.__shimai;
  const whole = getState().furniture.find((x) => x.id === i);
  const key = role ? m.furnitureParts(whole).find((p) => p.role === role)?.key : null;
  const f = key ? m.partFurniture(whole, key) : whole;
  const cells = m.computeCells(f);
  const style = m.styleOf(f);
  const leaves = style === 'vanity' ? m.vanityLeaves(f, cells) : [];
  const fixed = style === 'vanity' && role === 'mirrorcab' ? cells.filter((c) => c.kind === 'void').length : 0;
  return {
    top: m.counterLayout(f) ? 1 : 0,
    legs: style === 'table' ? m.tableLayout(f).legs.slice(0, 2).length : 0,
    parts: style === 'vanity' && !key ? m.furnitureParts(f).length : null,
    cells: cells.length,
    drawers: cells.filter((c) => c.kind === 'drawer').length,
    voids: cells.filter((c) => c.kind === 'void').length,
    mirrors: leaves.filter((L) => L.face === 'mirror').length + fixed,
    wood: leaves.filter((L) => L.face === 'wood').length,
    key,
    kinds: key ? m.kindsFor(whole, key, 0) : m.kindsFor(whole, 'main', 0),
    woodTop: m.PRESETS[f.type]?.woodTop === true,
    openVoid: m.PRESETS[f.type]?.openVoid === true,
  };
}, [id, partRole]);

const switcher = (page) => page.evaluate((sel) => {
  const root = document.querySelector(sel);
  return {
    shown: !!root && !root.hidden && !root.closest('[hidden]'),
    buttons: [...(root?.querySelectorAll('.ed-partsw-btn') ?? [])].map((b) => ({ text: b.textContent, pressed: b.getAttribute('aria-pressed') })),
  };
}, SWITCH);

async function pickPart(page, name) {
  await page.locator(`${SWITCH} .ed-partsw-btn`, { hasText: name }).click();
  const ok = await until(page, ([sel, n]) => document.querySelector(`${sel} .ed-partsw-btn[aria-pressed="true"]`)?.textContent === n, [SWITCH, name]);
  await settle(page, 150);
  return ok;
}

// The row's kind menu and its first cell's (the cells opened): their enabled options.
async function kindMenus(page, row = 0) {
  const card = page.locator('.ed-furnview .ed-layout .ed-rows > .ed-card').nth(row);
  const toggle = card.locator('.ed-disclosure');
  if (await toggle.getAttribute('aria-expanded') !== 'true') await toggle.click();
  await until(page, (r) => !document.querySelectorAll('.ed-furnview .ed-layout .ed-rows > .ed-card')[r]?.querySelector('.ed-cellsbox')?.hidden, row);
  return card.evaluate((n) => {
    const opts = (sel) => (sel ? [...sel.options].filter((o) => !o.disabled).map((o) => o.textContent) : null);
    return { row: opts(n.querySelector('.ed-card-grid select')), cell: opts(n.querySelector('.ed-cellrow select')),
      cellRows: n.querySelectorAll('.ed-cellsbox .ed-cellrow').length };
  });
}

// ------------------------------------------------------------------------------------------ 洗面化粧台

async function vanity() {
  console.log('\n[vanity] desktop 1440×900, light: a 洗面化粧台 added from the catalog, its 部品 and 段と仕切り');
  const app = await launchRoom({ keys: [], scene: false, width: 400, depth: 400 });
  const { page } = app;
  const sec = page.locator(SEC);
  const cabLine = sec.locator('.ed-prow[data-part="mirrorcab"]');
  const seg = (v) => cabLine.locator(`.ed-seg-btn[data-value="${v}"]`);
  const pressed = () => cabLine.locator('.ed-seg-btn[aria-pressed="true"]').getAttribute('data-value');
  const cabField = (what) => sec.getByLabel(`ミラーキャビネットの${what}（cm）`, { exact: true });
  const heightField = page.locator('.ed-furnview .ed-size').getByLabel('高さ（cm）', { exact: true });
  const focusOn = (v) => page.evaluate(([sel, val]) => document.activeElement
    === document.querySelector(`${sel} .ed-prow[data-part="mirrorcab"] .ed-seg-btn[data-value="${val}"]`), [SEC, v]);
  const stateOf = (id) => page.evaluate((i) => {
    const { getState, model: m } = window.__shimai;
    const f = getState().furniture.find((x) => x.id === i);
    return f ? { height: f.height, cab: m.vanitySummary(f)?.mirrorcab ?? null } : null;
  }, id);
  // Waits until model.vanitySummary(f).mirrorcab passes `test`, run in the page on (cabinet, piece, arg).
  const cabIs = (id, test, arg = null) => until(page, ([i, src, a]) => {
    const { getState, model: m } = window.__shimai;
    const f = getState().furniture.find((x) => x.id === i);
    return !!f && new Function('c', 'f', 'a', `return (${src})(c, f, a);`)(m.vanitySummary(f)?.mirrorcab ?? null, f, a);
  }, [id, test.toString(), arg]);
  try {
    check('edit mode', await editMode(page));
    await watchToasts(page);
    const id = await addPreset(page, 'vanity');
    check('洗面化粧台: added from the catalog (洗面所・トイレ), open in the editor', !!id && await until(page, (i) =>
      window.__shimai.editor.debugInfo().furnitureId === i && !document.querySelector('.ed-furnview')?.closest('[hidden]'), id));
    await settle(page, 200);

    // ---------------------------------------------------------------- 部品
    const head = await page.evaluate((sel) => {
      const a = document.querySelector(sel);
      const b = document.querySelector('.ed-furnview .ed-layout');
      return {
        title: a?.querySelector('.ed-sec-title')?.textContent ?? null,
        hint: a?.querySelector('.ed-hint')?.textContent ?? null,
        above: !!a && !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING),
        others: [...document.querySelectorAll('.ed-furnview .ed-parts, .ed-furnview .ed-bedparts')].every((n) => n.hidden),
      };
    }, SEC);
    check('部品 shows, titled 部品, with vanityPartsHint, above 段と仕切り (not the desk\'s or the bed\'s)', await sec.isVisible()
      && head.title === '部品' && head.hint === T.hint && head.above && head.others, head);
    check('…ミラーキャビネット あり is pressed, with its sizes', await pressed() === 'on' && await cabLine.locator('.ed-prow-sub').isVisible());
    const s0 = await stateOf(id);
    const preset = model.vanitySummary(model.createFurniture('vanity')).mirrorcab;
    check('…the sizes are model.vanitySummary\'s (the preset\'s)', await cabField('奥行き').inputValue() === model.formatCm(s0.cab.d)
      && await cabField('高さ').inputValue() === model.formatCm(s0.cab.h) && s0.cab.d === preset.d && s0.cab.h === preset.h && s0.height === 178,
    { s0, preset });
    check('…the fields\' aria names', await cabField('奥行き').count() === 1 && await cabField('高さ').count() === 1
      && await cabField('奥行き').getAttribute('aria-label') === 'ミラーキャビネットの奥行き（cm）'
      && await cabField('高さ').getAttribute('aria-label') === 'ミラーキャビネットの高さ（cm）');
    await sec.scrollIntoViewIfNeeded();
    await shot(page, DIR, 'vanity-parts-light');

    // ---------------------------------------------------------------- 段と仕切り: the two parts
    let sw = await switcher(page);
    check('段と仕切り: the part switcher shows 洗面台の下 and 鏡の裏, 洗面台の下 first', sw.shown
      && JSON.stringify(sw.buttons.map((b) => b.text)) === '["洗面台の下","鏡の裏"]' && sw.buttons[0].pressed === 'true', sw);
    let pv = await previewOf(page);
    let want = await modelOf(page, id, 'main');
    let notes = await layoutNotes(page);
    check('…洗面台の下: its counter band, its doors, no mirror, no note', pv.tops === 1 && want.top === 1 && pv.full === 0
      && pv.wood === want.wood && pv.cells === want.cells && notes.front === null && notes.look === null, { pv, want, notes });
    check('鏡の裏: picked', await pickPart(page, '鏡の裏'));
    pv = await previewOf(page);
    want = await modelOf(page, id, 'mirrorcab');
    check('…its 3 cells, each under a full mirror, data-voids="mirror"', pv.cells === 3 && want.cells === 3 && pv.full === 3
      && want.mirrors === 3 && pv.voids === 'mirror', { pv, want });
    const menus = await kindMenus(page, 0);
    check('…one row of 3 cells', await page.locator('.ed-furnview .ed-layout .ed-rows > .ed-card').count() === 1 && menus.cellRows === 3, menus);
    check('…the kind menus offer 扉・棚・なし (kindsFor)', JSON.stringify(want.kinds) === '["door","shelf","void"]'
      && JSON.stringify(menus.row) === JSON.stringify(want.kinds.map(kindLabel)) && JSON.stringify(menus.cell) === JSON.stringify(menus.row),
    { menus, kinds: want.kinds });
    notes = await layoutNotes(page);
    check('…mirrorcabNote under the preview', notes.front === T.mirrorcabNote && notes.look === null, notes);
    await page.locator('.ed-furnview .ed-layout').evaluate((n) => n.scrollIntoView({ block: 'start' }));
    await shot(page, DIR, 'vanity-mirrorcab-editor');

    // ---------------------------------------------------------------- なし and あり, from the keyboard
    await seg('off').focus();
    await page.keyboard.press('Enter');
    check('ミラーキャビネット なし (Enter): the cabinet is off', await cabIs(id, (c) => c === null));
    check('…the toast says so, verbatim', await toastSeen(page, T.off), await toastLog(page));
    check('…サイズ 高さ shows 85', await valueIs(heightField, '85'), await heightField.inputValue());
    await settle(page, 200);
    check('…the focus stays on なし', await focusOn('off'), await activeInfo(page));
    sw = await switcher(page);
    check('…its sizes hide, and 段と仕切り has one part (no switcher)', await cabLine.locator('.ed-prow-sub').isHidden() && !sw.shown, sw);
    check('…its front view', await openById(page, id));
    let ev = await elevOf(page);
    check('…no mirror leaf, the counter band', ev.mirrors === 0 && ev.tops === 1, ev);
    await shot(page, DIR, 'vanity-off-elev');
    check('back in the editor', await editById(page, id));
    await seg('on').focus();
    await page.keyboard.press('Space');
    check('ミラーキャビネット あり (Space): the cabinet is on', await cabIs(id, (c) => !!c));
    check('…the toast says so, verbatim', await toastSeen(page, T.on), await toastLog(page));
    check('…サイズ 高さ shows 178', await valueIs(heightField, '178'), await heightField.inputValue());
    await settle(page, 200);
    check('…the focus stays on あり', await focusOn('on'), await activeInfo(page));
    check('…its front view', await openById(page, id));
    ev = await elevOf(page);
    want = await modelOf(page, id);
    check('…3 full mirror leaves over the base\'s doors and its counter band', ev.full === 3 && ev.mirrors === 3 && want.mirrors === 3
      && ev.tops === 1 && ev.parts === want.parts && ev.wood === want.wood, { ev, want });
    await shot(page, DIR, 'vanity-on-elev');

    // ---------------------------------------------------------------- the confirm
    check('back in the editor', await editById(page, id));
    const cellId = await page.evaluate((i) => {
      const { getState, model: m } = window.__shimai;
      const f = getState().furniture.find((x) => x.id === i);
      return m.storageCells(f).find((c) => m.cellLabel(f, c.id) === '鏡の裏・左')?.id ?? null;
    }, id);
    const itemId = cellId ? await act(page, 'saveItem', { name: '歯ブラシ', note: '', furnitureId: id, cellId }) : null;
    check('a thing in 鏡の裏・左', !!itemId && await until(page, (i) => window.__shimai.getState().items.some((x) => x.id === i), itemId));
    const placeOf = () => page.evaluate((i) => {
      const { getState, model: m } = window.__shimai;
      const s = getState();
      const it = s.items.find((x) => x.id === i);
      return it ? { furnitureId: it.furnitureId, cellId: it.cellId, orphan: m.isOrphan(it, new Map(s.furniture.map((x) => [x.id, x]))) } : null;
    }, itemId);
    await seg('off').click();
    let d = await dialog(page);
    check('なし with the thing inside asks first, in the §5.3 words', d?.title === T.title && d.text === T.body && d.buttons.includes('外す'), d);
    await shot(page, DIR, 'vanity-confirm');
    await answer(page, 'やめる');
    await settle(page, 200);
    const kept = await placeOf();
    check('…やめる keeps the cabinet and the thing where it was', !!(await stateOf(id)).cab && await pressed() === 'on'
      && kept?.furnitureId === id && kept.cellId === cellId && !kept.orphan, kept);
    await seg('off').click();
    d = await dialog(page);
    check('…asked again', d?.title === T.title, d);
    await answer(page, '外す');
    check('…外す takes the cabinet off', await cabIs(id, (c) => c === null));
    check('…and the thing is 場所が未設定', await until(page, (i) => {
      const { getState, model: m } = window.__shimai;
      const s = getState();
      const it = s.items.find((x) => x.id === i);
      return !!it && m.isOrphan(it, new Map(s.furniture.map((x) => [x.id, x])));
    }, itemId), await placeOf());

    // ---------------------------------------------------------------- the cabinet's sizes
    await seg('on').click();
    check('あり again: the preset\'s cabinet', await cabIs(id, (c, f, a) => !!c && c.d === a.d && c.h === a.h && f.height === 178, preset));
    await typeField(cabField('高さ'), '200');
    check('高さ 200: fitted to 120', await cabIs(id, (c) => c?.h === 120));
    const tall = await noteOf(cabField('高さ'), T.tallNote);
    check('…the field\'s note: 入る大きさに合わせて、高さを120cmにしました', tall === true, tall);
    check('…the toast: ミラーキャビネットの高さを変えたので、高さを205cmにしました (the note is not a toast)',
      await toastSeen(page, T.tallToast) && !(await toastLog(page)).includes(T.tallNote) && (await stateOf(id)).height === 205, await toastLog(page));
    await typeField(cabField('高さ'), model.formatCm(preset.h));
    check('高さ back to the preset\'s', await cabIs(id, (c, f, a) => c?.h === a.h && f.height === 178, preset)
      && await toastSeen(page, 'ミラーキャビネットの高さを変えたので、高さを178cmにしました'), await toastLog(page));
    await sleep(300);
    const n0 = (await toastLog(page)).length;
    await typeField(cabField('奥行き'), '40');
    check('奥行き 40: fitted to 30', await cabIs(id, (c) => c?.d === 30));
    const deep = await noteOf(cabField('奥行き'), T.deepNote);
    check('…the field\'s note: 入る大きさに合わせて、奥行きを30cmにしました', deep === true, deep);
    await sleep(1200);
    const later = (await toastLog(page)).slice(n0);
    check('…and no toast (the 高さ stays)', later.length === 0 && (await stateOf(id)).height === 178, later);
    await sec.scrollIntoViewIfNeeded();
    await shot(page, DIR, 'vanity-sizes-light');
  } catch (err) {
    check('vanity ran to the end', false, String(err.stack || err));
    await shot(page, DIR, 'vanity-stopped');
  }
  cleanRun(check, app, 'vanity');
  await app.close();
}

// ------------------------------------------------------------------------------------------ front views

async function fronts() {
  console.log('\n[fronts] desktop 1440×900, light: the counters, the racks, the table and the vanity, drawn');
  const keys = ['systemkitchen', 'shoerack', 'laundryrack', 'centertable', 'vanity'];
  const app = await launchRoom({ keys, scene: false });
  const { page } = app;
  try {
    for (const key of keys) {
      const label = model.PRESETS[key].label;
      check(`${label}: its front view`, await openPiece(page, key));
      const ev = await elevOf(page);
      const want = await modelOf(page, fid(key));
      if (key === 'systemkitchen') {
        check(`${label}: one counter band and its closed 「なし」`, ev.tops === 1 && want.top === 1 && ev.voids === 'closed'
          && ev.voidCells === want.voids && want.voids === 2, { ev, want });
      } else if (key === 'shoerack') {
        check(`${label}: one wooden top band`, ev.tops === 1 && want.woodTop, { ev, want });
      } else if (key === 'laundryrack') {
        check(`${label}: an open band down to the floor`, want.openVoid && ev.open.length >= 1 && ev.open.some((b) => Math.abs(b - 100) < 0.01)
          && ev.tops === 0, { ev, want });
      } else if (key === 'centertable') {
        check(`${label}: its 2 front legs, one top band and its drawer`, ev.legs === 2 && want.legs === 2 && ev.tops === 1
          && ev.drawers === 1 && want.drawers === 1, { ev, want });
      } else {
        check(`${label}: its two parts, the counter band, 3 full mirrors`, ev.parts === want.parts && want.parts === 2 && ev.tops === 1
          && ev.full === 3 && ev.wood === want.wood, { ev, want });
      }
      await shot(page, DIR, `elev-${key}`);
    }
    for (const key of keys) {
      const label = model.PRESETS[key].label;
      check(`${label}: the editor`, await editPiece(page, key));
      const pv = await previewOf(page);
      if (key === 'systemkitchen') {
        check(`${label}: the preview has the counter band and data-voids="closed"`, pv.tops === 1 && pv.voids === 'closed', pv);
      } else if (key === 'shoerack') {
        check(`${label}: the preview has the top band`, pv.tops === 1, pv);
      } else if (key === 'laundryrack') {
        check(`${label}: the preview's open band reaches the floor`, pv.open.some((b) => Math.abs(b - 100) < 0.01), pv);
      } else if (key === 'centertable') {
        // (the preview draws no part boxes: its frame is the piece, as for a desk)
        check(`${label}: the preview has the top band and the drawer`, pv.tops === 1 && pv.drawers === 1 && pv.parts === 0, pv);
      } else {
        check(`${label}: 洗面台の下 has the counter band`, pv.tops === 1 && pv.full === 0, pv);
        check(`${label}: 鏡の裏`, await pickPart(page, '鏡の裏'));
        const cab = await previewOf(page);
        check(`${label}: 鏡の裏 has 3 full mirror leaves`, cab.full === 3 && cab.tops === 0, cab);
      }
      await page.locator('.ed-furnview .ed-layout').evaluate((n) => n.scrollIntoView({ block: 'start' }));
      await shot(page, DIR, `editor-${key}`);
    }
  } catch (err) {
    check('fronts ran to the end', false, String(err.stack || err));
    await shot(page, DIR, 'fronts-stopped');
  }
  cleanRun(check, app, 'fronts');
  await app.close();
}

// ------------------------------------------------------------------------------------------ 吊り戸棚 over the kitchen

async function wall() {
  console.log('\n[wall] desktop 1440×900, light: a 吊り戸棚 added over a システムキッチン at the back wall (the 3D view on)');
  const app = await launchRoom({ keys: ['systemkitchen'], width: 400, depth: 400, at: { systemkitchen: { x: 0, z: -167.5 } } });
  const { page } = app;
  const basics = page.locator('.ed-furnview .ed-basics');
  const yField = basics.getByLabel('床からの高さ（cm）', { exact: true });
  const warn = basics.locator('.ed-warn:not([data-note])');
  const tinted = async () => {
    await sceneIdle(page);
    return page.evaluate(() => window.__shimai.scene.debugInfo().selectedOverlap);
  };
  try {
    check('the 3D view started', await sceneStarted(page));
    check('edit mode', await editMode(page));
    const id = await addPreset(page, 'wallcabinet');
    check('吊り戸棚: added from the catalog, open in the editor', !!id && await until(page, (i) =>
      window.__shimai.editor.debugInfo().furnitureId === i && !document.querySelector('.ed-furnview')?.closest('[hidden]'), id));
    await settle(page, 200);
    const pos = await page.evaluate(([c, k]) => {
      const { getState, model: m } = window.__shimai;
      const s = getState();
      const byId = new Map(s.furniture.map((x) => [x.id, x]));
      const cab = byId.get(c), kit = byId.get(k);
      return {
        y: cab.y, x: cab.x, z: cab.z,
        over: Math.abs(cab.x - kit.x) < (cab.width + kit.width) / 2 && Math.abs(cab.z - kit.z) < (cab.depth + kit.depth) / 2,
        conflict: m.conflicts(cab, kit, byId) || m.conflicts(kit, cab, byId),
      };
    }, [id, fid('systemkitchen')]);
    check('…hung at 150 over the kitchen (the back wall\'s middle), no conflict either way', pos.y === 150 && pos.over && !pos.conflict
      && pos.x === 0 && pos.z === -181.25, pos);
    check('…its 床からの高さ shows 150', await yField.isVisible() && await valueIs(yField, '150'), await yField.inputValue().catch(() => null));
    check('…the overlap note is hidden', await warn.isHidden());
    check('…the 3D view does not tint it', await tinted() === false);
    await shot(page, DIR, 'wall-cabinet-editor');
    check('システムキッチン: the editor', await editPiece(page, 'systemkitchen'));
    check('…its overlap note is hidden too', await warn.isHidden());
    check('…the 3D view does not tint it', await tinted() === false);
    // The note and the tint are live: let down to 60 it overlaps the kitchen (the shipped warning), at 150 it does not.
    check('吊り戸棚 again', await editById(page, id));
    await typeField(yField, '60');
    check('…at 60 it overlaps the kitchen: the note shows, the 3D view tints it', await until(page, (i) =>
      window.__shimai.getState().furniture.find((x) => x.id === i)?.y === 60, id) && await until(page, () =>
      !document.querySelector('.ed-furnview .ed-basics .ed-warn').hidden) && await tinted() === true);
    await typeField(yField, '150');
    check('…back at 150: no note, no tint', await until(page, (i) => window.__shimai.getState().furniture.find((x) => x.id === i)?.y === 150, id)
      && await until(page, () => document.querySelector('.ed-furnview .ed-basics .ed-warn').hidden) && await tinted() === false);
    await act(page, 'setMode', 'view');
    await act(page, 'selectFurniture', null);
    await sceneIdle(page);
    await shot(page, DIR, 'wall-cabinet-3d');
  } catch (err) {
    check('wall ran to the end', false, String(err.stack || err));
    await shot(page, DIR, 'wall-stopped');
  }
  cleanRun(check, app, 'wall');
  await app.close();
}

// ------------------------------------------------------------------------------------------ phone

async function phone() {
  console.log('\n[phone] 390×844, dark, touch: the 洗面化粧台\'s 部品, the front views');
  const keys = ['systemkitchen', 'shoerack', 'laundryrack', 'centertable'];
  const app = await launchRoom({ keys, scene: false, mobile: true, colorScheme: 'dark' });
  const { page } = app;
  const sec = page.locator(SEC);
  const seg = (v) => sec.locator(`.ed-prow[data-part="mirrorcab"] .ed-seg-btn[data-value="${v}"]`);
  try {
    check('edit mode', await editMode(page));
    await watchToasts(page);
    await page.evaluate(() => window.__shimai.ui.setSheet?.('full'));
    await settle(page, 300);
    const id = await addPreset(page, 'vanity', { mobile: true });
    check('洗面化粧台: added from the catalog with a tap', !!id && await until(page, (i) => window.__shimai.editor.debugInfo().furnitureId === i, id));
    await page.evaluate(() => window.__shimai.ui.setSheet?.('full'));
    await settle(page, 300);
    await sec.scrollIntoViewIfNeeded();
    const geo = await page.evaluate((sel) => {
      const root = document.querySelector(sel);
      const doc = document.scrollingElement;
      const panel = document.querySelector('.editor-root');
      const small = [...root.querySelectorAll('button, input')].filter((n) => n.getClientRects().length && !n.closest('[hidden]'))
        .map((n) => n.getBoundingClientRect()).filter((r) => r.width < 43.5 || r.height < 43.5).length;
      return {
        sideways: Math.max(doc.scrollWidth - doc.clientWidth, panel ? panel.scrollWidth - panel.clientWidth : 0),
        outside: [...root.querySelectorAll('button, input')].filter((n) => n.getClientRects().length && n.getBoundingClientRect().right > innerWidth + 0.5).length,
        small,
      };
    }, SEC);
    check('phone: 部品 fits (no sideways scroll, every control on screen, targets ≥ 44 px)', await sec.isVisible()
      && geo.sideways <= 0 && geo.outside === 0 && geo.small === 0, geo);
    await shot(page, DIR, 'phone-vanity-parts-dark');
    await seg('off').tap();
    check('phone: なし (tap), with the toast', await toastSeen(page, T.off), await toastLog(page));
    await seg('on').tap();
    check('phone: あり (tap), with the toast', await toastSeen(page, T.on), await toastLog(page));
    check('phone: 鏡の裏 in 段と仕切り', await pickPart(page, '鏡の裏'));
    const cab = await previewOf(page);
    check('phone: …its 3 full mirror leaves', cab.full === 3, cab);
    await page.locator('.ed-furnview .ed-layout').evaluate((n) => n.scrollIntoView({ block: 'start' }));
    await shot(page, DIR, 'phone-vanity-mirrorcab-dark');
    for (const [key, test] of [
      ['systemkitchen', (e) => e.tops === 1 && e.voids === 'closed'],
      ['shoerack', (e) => e.tops === 1],
      ['laundryrack', (e) => e.open.some((b) => Math.abs(b - 100) < 0.01)],
      ['centertable', (e) => e.legs === 2 && e.tops === 1 && e.drawers === 1],
    ]) {
      check(`phone: the ${model.PRESETS[key].label}'s front view`, await openPiece(page, key, { mobile: true }));
      const ev = await elevOf(page);
      check(`phone: …drawn as on the PC`, test(ev), ev);
      await shot(page, DIR, `phone-${key}-dark`);
    }
    check('phone: the 洗面化粧台\'s front view', await openById(page, id, { mobile: true }));
    const ev = await elevOf(page);
    check('phone: …3 full mirrors, the counter band', ev.full === 3 && ev.tops === 1, ev);
    await shot(page, DIR, 'phone-vanity-dark');
  } catch (err) {
    check('phone ran to the end', false, String(err.stack || err));
    await shot(page, DIR, 'phone-stopped');
  }
  cleanRun(check, app, 'phone');
  await app.close();
}

const t0 = Date.now();
for (const [name, run] of [['vanity', vanity], ['fronts', fronts], ['wall', wall], ['phone', phone]]) if (!only || name.includes(only)) await run();
console.log(`\n${failures() ? `${failures()} FAILED` : 'all ok'} (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
process.exit(failures() ? 1 : 0);
