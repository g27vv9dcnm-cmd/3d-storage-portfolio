// Catalog test (SPEC §13.6, §13.8): 家具を追加 → 家具をえらぶ with real clicks, keys and taps. On a 1440×900 desktop:
// each section button opens the catalog there, search and chips (with the empty states and the remembered
// section), every preset added through it and shown focused in the 3D view (この上に置く only on those with a top to
// use), a desk's 部品 (every part on and off, the confirm when things lose their place, the size notes, the wagon's
// sizes, 左右を入れ替える, an old desk converted, a free-form desk), 段と仕切り on one desk part, a bed's 宮棚 (on and off
// with the confirm, its sizes, a size it cannot take fitted with the bed's new size in a toast, 段と仕切り on the bed
// itself), a 壁に付ける棚 (床からの高さ in the state and the 3D view, above a desk without an overlap, the overlap
// warning when it is let down onto the desk), マイ家具 (save → add with fresh ids → delete).
// On a 360 px phone: the catalog full screen without sideways scrolling, a ハンガーラック added from it, its hang cell
// tapped in 3D and a thing registered there, a desk's 部品 within the width. A piece bigger than its room (toobig, PC
// and 360 px): added centred or copied, its toast says it sticks out through the walls (or that a 90° turn fits it) and
// stays until it can be read, unless the user moves on (turns it, pulls the sheet up full, opens the catalog again);
// coming while the phone's sheet is already full, it lies at the bottom, clear of the sheet's head.
// Light and dark screenshots: test/out/catalog/*.png (one per added piece: catalog-<key>.png).
// Exit code 1 on any failure.
//   node test/e2e/catalog.mjs                 all scenarios
//   node test/e2e/catalog.mjs parts phone     only the named ones ("all24" is the old name of "all")
//   node test/e2e/catalog.mjs all part=2/4    "all" with the second quarter of the presets only: the software-rendered 3D
//                                             view draws every piece beside all those before it, and 88 take half an hour
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { templateFromFurniture, createFurniture } from '../../js/model.js';
import { launchApp, waitForReady, screenshot, sleep, OUT_DIR } from '../browser.mjs';
import { CATALOG, openCatalog, closeCatalog, searchCatalog, addPreset, addTemplate, templateCard, toRoomView } from './catalog-lib.mjs';

const T = {
  section: '家具を追加',
  lead: '近い家具を選んで、大きさや段を変えて使います。',
  title: '家具をえらぶ',
  placeholder: '名前でさがす（例：ラック、机）',
  none: (q) => `「${q}」に合う家具はありません。近い家具を選んで、大きさや段を変えてみてください。`,
  mineEmpty: 'まだありません。家具を選んで「マイ家具に保存」を押すと、ここからいつでも追加できます。',
  partsHint: '机の上棚や袖を付けたり外したりできます。段の細かい調整は下の「段と仕切り」でできます。',
  fixed: 'この机は「段と仕切り」で自由に作られているため、部品の切り替えは使えません。',
  bedPartsHint: '頭の側の棚（宮棚）を付けたり外したりできます。',
  wallHint: '壁に付ける家具です。床からの高さを変えられます',
  overlapFloor: 'ほかの家具と重なっています。床の上でドラッグするか、壁からの距離を変えて動かしてください。',
  overlapFloating: 'ほかの家具と重なっています。ドラッグするか、壁からの距離や床からの高さを変えて動かしてください。',
};

let failures = 0;
function check(label, ok, detail) {
  if (ok) console.log(`  ✓ ${label}`);
  else {
    failures += 1;
    console.log(`  ✗ ${label}${detail === undefined ? '' : `  → ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`}`);
  }
}

const until = (page, fn, arg, timeout = 6000) =>
  page.waitForFunction(fn, arg, { timeout, polling: 50 }).then(() => true, () => false);

// ------------------------------------------------------------------------------------------ helpers

const DIR = path.join(OUT_DIR, 'catalog');

// Two frames, then every finite CSS animation or transition, then a pause.
async function settle(page, ms = 300) {
  await page.evaluate(async () => {
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const running = document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations !== Infinity);
    await Promise.race([Promise.all(running.map((a) => a.finished.catch(() => {}))), new Promise((r) => setTimeout(r, 2500))]);
  });
  await sleep(ms);
}

async function shot(page, name) {
  await settle(page);
  await mkdir(DIR, { recursive: true });
  return screenshot(page, `catalog/${name}`);
}

async function shotOf(locator, name) {
  await settle(locator.page());
  await mkdir(DIR, { recursive: true });
  await locator.scrollIntoViewIfNeeded();
  await locator.screenshot({ path: path.join(DIR, `${name}.png`) });
}

const pieceById = (page, id) => page.evaluate((fid) => {
  const f = window.__shimai.getState().furniture.find((x) => x.id === fid);
  return f ? JSON.parse(JSON.stringify(f)) : null;
}, id);

const summaryOf = (page, id) => page.evaluate((fid) => {
  const { getState, model } = window.__shimai;
  const f = getState().furniture.find((x) => x.id === fid);
  return f ? JSON.parse(JSON.stringify(model.deskSummary(f))) : null;
}, id);

// Waits until model.deskSummary of the piece passes `test`, a function run in the page on (summary, piece, arg):
// it sees nothing of this file, so values it needs come in as `arg`.
const waitSummary = (page, id, test, arg = null, timeout = 6000) => until(page, ([fid, src, a]) => {
  const { getState, model } = window.__shimai;
  const f = getState().furniture.find((x) => x.id === fid);
  return !!f && new Function('s', 'f', 'a', `return (${src})(s, f, a);`)(model.deskSummary(f), f, a);
}, [id, test.toString(), arg], timeout);

const sceneInfo = (page) => page.evaluate(() => window.__shimai.scene?.debugInfo?.() ?? null);

async function sceneIdle(page, timeout = 12000) {
  await page.evaluate(() => { window.__idleOnce = false; });
  return until(page, () => {
    const info = window.__shimai.scene?.debugInfo?.();
    if (!info) return false;
    const idle = !info.animating;
    const was = window.__idleOnce;
    window.__idleOnce = idle;
    return idle && was;
  }, null, timeout);
}

async function sceneReady(page) {
  await until(page, () => window.__shimai.getState().sceneStatus !== 'loading', null, 30000);
  await until(page, () => window.__shimai.scene?.debugInfo?.().warmed, null, 30000);
  return page.evaluate(() => window.__shimai.getState().sceneStatus === 'ready');
}

// The 3D view started and at rest: its start (shaders, the first frames) can hold the page's frames for seconds in a
// software-rendered browser, which would stall clicks that wait for a stable target.
async function started(page) {
  const ok = await sceneReady(page);
  await sceneIdle(page);
  // The first card picture compiles the 3D view's materials for its picture target (seconds in software WebGL):
  // done here once, so it does not hold the page while the test clicks.
  await page.evaluate(() => window.__shimai.actions.furnitureThumbnail(window.__shimai.model.createFurniture('desk'), { size: 64 }));
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  return ok;
}

// Every toast text since the page started (they replace each other quickly).
async function watchToasts(page) {
  await page.evaluate(() => {
    if (window.__toastLog) return;
    window.__toastLog = [];
    setInterval(() => {
      for (const n of document.querySelectorAll('.toast .toast-text')) {
        const t = n.textContent;
        if (window.__toastLog[window.__toastLog.length - 1] !== t && !window.__toastLog.slice(-6).includes(t)) window.__toastLog.push(t);
      }
    }, 40);
  });
}
const toastSeen = (page, text, timeout = 4000) => until(page, (t) => window.__toastLog.some((x) => x.includes(t)), text, timeout);
const toastLog = (page) => page.evaluate(() => [...window.__toastLog]);

async function dialog(page) {
  if (!await until(page, () => !!document.querySelector('.modal-layer:not(.is-closing) .dialog-card'), null, 4000)) return null;
  return page.evaluate(() => {
    const cards = document.querySelectorAll('.modal-layer:not(.is-closing) .dialog-card');
    const d = cards[cards.length - 1];
    return {
      title: d?.querySelector('.dialog-title')?.textContent ?? '',
      text: d?.querySelector('.dialog-text')?.textContent ?? '',
      buttons: [...(d?.querySelectorAll('button') ?? [])].map((b) => b.textContent.trim()),
    };
  });
}

async function answer(page, label) {
  await page.locator('.modal-layer:not(.is-closing) .dialog-card').last().getByRole('button', { name: label, exact: true }).click();
  return until(page, () => !document.querySelector('.modal-layer:not(.is-closing) .dialog-card'), null, 4000);
}

async function editMode(page, { mobile = false } = {}) {
  if (await page.evaluate(() => window.__shimai.getState().mode !== 'edit')) {
    const b = page.locator('.mode-btn[data-mode="edit"]');
    if (mobile) await b.tap();
    else await b.click();
  }
  return until(page, () => window.__shimai.getState().mode === 'edit' && window.__shimai.editor?.debugInfo?.().editing);
}

async function viewMode(page, { mobile = false } = {}) {
  const b = page.locator('.mode-btn[data-mode="view"]');
  if (mobile) await b.tap();
  else await b.click();
  return until(page, () => window.__shimai.getState().mode === 'view');
}

// What the open catalog shows.
const catalogInfo = (page) => page.evaluate((sel) => {
  const root = document.querySelector(sel);
  if (!root) return null;
  const empty = root.querySelector('.ed-cat-empty');
  return {
    title: root.querySelector('.big-panel-title')?.textContent ?? '',
    chip: root.querySelector('.ed-cat-chip[aria-pressed="true"]')?.dataset.chip ?? null,
    chips: [...root.querySelectorAll('.ed-cat-chip')].map((b) => ({
      key: b.dataset.chip, n: Number(b.querySelector('.ed-cat-chip-n')?.textContent), disabled: b.disabled,
    })),
    presets: [...root.querySelectorAll('.ed-preset[data-preset]')].map((b) => b.dataset.preset),
    templates: [...root.querySelectorAll('.ed-preset[data-template]')].map((b) => b.dataset.template),
    groups: [...root.querySelectorAll('.ed-cat-group-title')].filter((n) => !n.hidden).map((n) => n.firstChild?.textContent ?? ''),
    empty: empty && !empty.hidden ? empty.textContent.trim() : null,
    query: root.querySelector('.ed-cat-input')?.value ?? null,
  };
}, CATALOG);

const activeInfo = (page) => page.evaluate(() => {
  const a = document.activeElement;
  return { tag: a?.tagName ?? null, cls: String(a?.className ?? ''), preset: a?.dataset?.preset ?? null, chip: a?.dataset?.chip ?? null,
    catalog: a?.dataset?.catalog ?? null, inCatalog: !!a?.closest('.ed-catalog') };
});

// The open catalog's quiet text under 4.5:1 against what is behind it, opacity included: the search field's hint
// (its only visible label) and the count on every chip that can be pressed (マイ家具 0 too). → [] when all pass.
const lowHints = (page) => page.evaluate((sel) => {
  const root = document.querySelector(sel);
  const parse = (c) => {
    const p = c.match(/rgba?\(([^)]+)\)/)[1].split(/[ ,/]+/).filter(Boolean).map(Number);
    return { r: p[0], g: p[1], b: p[2], a: p[3] ?? 1 };
  };
  const lin = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  const lum = (c) => 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b);
  const ratio = (el, pseudo) => {
    let bg = null;
    for (let n = el; n && !bg; n = n.parentElement) {
      const c = parse(getComputedStyle(n).backgroundColor);
      if (c.a >= 1) bg = c;
    }
    const cs = getComputedStyle(el, pseudo);
    const fg = parse(cs.color);
    let a = Number(cs.opacity) * fg.a;
    for (let n = pseudo ? el : el.parentElement; n; n = n.parentElement) a *= Number(getComputedStyle(n).opacity);
    const shown = { r: fg.r * a + bg.r * (1 - a), g: fg.g * a + bg.g * (1 - a), b: fg.b * a + bg.b * (1 - a) };
    const [x, y] = [lum(shown), lum(bg)];
    return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
  };
  const out = [];
  const input = root.querySelector('.ed-cat-input');
  const ph = ratio(input, '::placeholder');
  if (ph < 4.5) out.push(`placeholder${document.activeElement === input ? ' (focused)' : ''} ${ph.toFixed(2)}`);
  for (const n of root.querySelectorAll('.ed-cat-chip:not(:disabled) .ed-cat-chip-n')) {
    const r = ratio(n);
    if (r < 4.5) out.push(`${n.parentElement.dataset.chip} "${n.textContent}" ${r.toFixed(2)}`);
  }
  return out;
}, CATALOG);

function cleanRun(app, label) {
  check(`${label}: no console errors`, app.consoleErrors.length === 0, app.consoleErrors.slice(0, 5));
  check(`${label}: no requests to other hosts`, app.blockedRequests.length === 0, app.blockedRequests);
}

const parts = (page) => page.locator('.ed-furnview .ed-parts');
const partLine = (page, key) => parts(page).locator(`.ed-prow[data-part="${key}"]`);
const segPick = (page, key, value) => partLine(page, key).locator(`.ed-seg-btn[data-value="${value}"]`).click();
const partField = (page, name) => parts(page).getByLabel(`${name}（cm）`, { exact: true });

async function typeField(locator, value) {
  await locator.fill(value);
  await locator.press('Enter');
}

const cmOf = (page, v) => page.evaluate((x) => window.__shimai.model.formatCm(x), v);

// model.wagonBox of a desk (its wagon's 幅 / 奥行き / 高さ), and what the ワゴン line's fields show.
const wagonOf = (page, id) => page.evaluate((fid) => {
  const { getState, model } = window.__shimai;
  const f = getState().furniture.find((x) => x.id === fid);
  return f ? model.wagonBox(f) : null;
}, id);
const wagonFields = async (page) => ({
  w: await partField(page, 'ワゴンの幅').inputValue(),
  d: await partField(page, 'ワゴンの奥行き').inputValue(),
  h: await partField(page, 'ワゴンの高さ').inputValue(),
});
const sameBox = async (page, box, shown) => !!box && shown.w === await cmOf(page, box.w)
  && shown.d === await cmOf(page, box.d) && shown.h === await cmOf(page, box.h);

// Whether the field of this input shows `text` as its quiet note (it fades after a few seconds): true, else what the
// field shows (false: nothing).
const noteOf = (locator, text) => locator.evaluate((input, t) => new Promise((resolve) => {
  const t0 = performance.now();
  const tick = () => {
    const m = input.closest('.ed-field')?.querySelector('.ed-msg');
    const shown = m && !m.hidden ? m.textContent : false;
    if (shown === t && m.classList.contains('is-note')) resolve(true);
    else if (performance.now() - t0 > 3000) resolve(shown);
    else setTimeout(tick, 40);
  };
  tick();
}), text);

// The inline error of a field when it is marked invalid, '' otherwise.
const errorOf = (locator) => locator.evaluate((el) => (el.getAttribute('aria-invalid') === 'true'
  ? document.getElementById(el.getAttribute('aria-describedby') || '')?.textContent || '?' : ''));

// ---------------------------------------------------------------------------------------- scenarios

// 家具を追加 in the room view and each of its buttons; the cards; the remembered section.
async function sections() {
  console.log('\n[sections] desktop 1440×900, light');
  const app = await launchApp();
  const { page } = app;
  try {
    check('the 3D view starts', await started(page));
    check('edit mode opens the editor', await editMode(page));
    const sec = page.locator('.ed-roomview .ed-sec').filter({ has: page.locator('.ed-cats') });
    const info = await sec.evaluate((n) => ({
      title: n.querySelector('.ed-sec-title')?.textContent,
      lead: n.querySelector('.ed-lead')?.textContent,
      cats: [...n.querySelectorAll('.ed-catbtn')].map((b) => ({
        key: b.dataset.catalog, label: b.querySelector('.ed-catbtn-label')?.textContent, n: b.querySelector('.ed-catbtn-n')?.textContent,
        aria: b.getAttribute('aria-label'), mini: !!b.querySelector('.ed-mini .ed-mini-frame'),
      })),
      all: n.querySelector('[data-catalog="all"]')?.textContent.trim(),
      mine: n.querySelector('[data-catalog="mine"]')?.textContent.trim(),
      mineAria: n.querySelector('[data-catalog="mine"]')?.getAttribute('aria-label'),
    }));
    const expected = await page.evaluate(() => {
      const { model } = window.__shimai;
      return model.CATEGORIES.map((c) => ({ key: c.key, label: c.label, n: model.PRESET_KEYS.filter((k) => model.PRESETS[k].category === c.key).length }));
    });
    check('a 家具を追加 section with its lead', info.title === T.section && info.lead === T.lead, info);
    check('one button per catalog section, with its count and a small front view',
      JSON.stringify(info.cats.map((c) => [c.key, c.label, c.n, c.mini])) === JSON.stringify(expected.map((c) => [c.key, c.label, `${c.n}種類`, true])), info.cats);
    check('…named for screen readers', info.cats.every((c, i) => c.aria === `${expected[i].label}（${expected[i].n}種類）を見る`), info.cats.map((c) => c.aria));
    check('すべての家具を見る and マイ家具 (0)', info.all === 'すべての家具を見る' && info.mine === 'マイ家具0' && info.mineAria === 'マイ家具（0個）を見る', info);
    // 家じゅうの収納 (design 2026-11-06 §2.2): the places under their own heading, after the kinds, two to a line.
    const placesInfo = await sec.evaluate((n) => {
      const grid = n.querySelector('.ed-cats-places');
      const head = grid?.previousElementSibling;
      const kinds = n.querySelector('.ed-cats:not(.ed-cats-places)');
      const btns = [...(grid?.querySelectorAll('.ed-catbtn') ?? [])];
      return {
        head: head?.matches('h4.ed-sec-title.ed-cats-head') ? head.textContent : null,
        afterKinds: !!kinds && !!head && kinds.nextElementSibling === head,
        kinds: [...(kinds?.querySelectorAll('.ed-catbtn') ?? [])].map((b) => b.dataset.catalog),
        places: btns.map((b) => b.dataset.catalog),
        cols: new Set(btns.map((b) => Math.round(b.getBoundingClientRect().left))).size,
        rows: new Set(btns.map((b) => Math.round(b.getBoundingClientRect().top))).size,
      };
    });
    const placeKeys = await page.evaluate(() => window.__shimai.model.CATEGORIES.filter((c) => c.place).map((c) => c.key));
    check('家じゅうの収納: a heading after the six kinds', placesInfo.head === '家じゅうの収納' && placesInfo.afterKinds
      && placesInfo.kinds.join() === 'desk,bed,shelf,storage,small,other', placesInfo);
    check('…with the 4 places in 2 columns', placesInfo.places.join() === placeKeys.join() && placeKeys.length === 4
      && placesInfo.cols === 2 && placesInfo.rows === 2, placesInfo);
    await shotOf(sec, 'room-section-light');

    const total = await page.evaluate(() => window.__shimai.model.PRESET_KEYS.length);
    for (const c of [...expected, { key: 'all', label: 'すべて', n: total }, { key: 'mine', label: 'マイ家具', n: 0 }]) {
      await openCatalog(page, c.key);
      const cat = await catalogInfo(page);
      // すべて lists section after section: the pieces of 2026-11-12 stand at the end of PRESET_KEYS, here each in its section
      const want = await page.evaluate((k) => {
        const { model } = window.__shimai;
        const inSection = (key) => model.PRESET_KEYS.filter((p) => model.PRESETS[p].category === key);
        return k === 'mine' ? [] : k === 'all' ? model.CATEGORIES.flatMap((x) => inSection(x.key)) : inSection(k);
      }, c.key);
      check(`${c.label}: the catalog opens there`, cat.title === T.title && cat.chip === c.key, cat);
      check(`${c.label}: ${want.length} cards`, JSON.stringify(cat.presets) === JSON.stringify(want), cat.presets);
      if (c.key === 'all') check('すべて: grouped by section', JSON.stringify(cat.groups) === JSON.stringify(expected.map((x) => x.label)), cat.groups);
      if (c.key === 'mine') check('マイ家具: the empty text', cat.empty === T.mineEmpty, cat.empty);
      if (c.key === 'all') {
        check('focus is in the search field (PC)', (await activeInfo(page)).cls.includes('ed-cat-input'), await activeInfo(page));
        const ph = await page.locator(`${CATALOG} .ed-cat-input`).getAttribute('placeholder');
        check('…with its placeholder', ph === T.placeholder, ph);
        // The chips in two groups on a PC (design 2026-11-06 §2.3): すべて…その他 on one line, the places below.
        const lines = await page.evaluate((sel) => Object.fromEntries([...document.querySelectorAll(`${sel} .ed-cat-chip`)]
          .map((b) => [b.dataset.chip, Math.round(b.getBoundingClientRect().top)])), CATALOG);
        const first = ['all', 'desk', 'bed', 'shelf', 'storage', 'small', 'other'];
        check('PC chips: すべて…その他 share one line, キッチン starts the next',
          first.every((k) => lines[k] === lines.all) && lines.kitchen > lines.other, lines);
        const groupName = await page.locator(`${CATALOG} .ed-cat-chips`).getAttribute('aria-label');
        check('…the chip group is named 種類や場所でしぼる', groupName === '種類や場所でしぼる', groupName);
        const cards = await page.evaluate((sel) => [...document.querySelectorAll(`${sel} .ed-preset[data-preset]`)].map((b) => ({
          key: b.dataset.preset, aria: b.getAttribute('aria-label'), name: b.querySelector('.ed-cat-name')?.textContent,
          note: b.querySelector('.ed-cat-note')?.textContent, dims: b.querySelector('.ed-cat-dims')?.textContent, button: b.tagName,
        })), CATALOG);
        const ref = await page.evaluate(() => {
          const { model } = window.__shimai;
          return Object.fromEntries(model.PRESET_KEYS.map((k) => {
            const f = model.createFurniture(k);
            return [k, { label: model.PRESETS[k].label, note: model.PRESETS[k].note,
              dims: `W${model.formatCm(f.width)} × D${model.formatCm(f.depth)} × H${model.formatCm(f.height)}` }];
          }));
        });
        const bad = cards.filter((x) => x.button !== 'BUTTON' || x.aria !== `${ref[x.key].label}を追加` || x.name !== ref[x.key].label
          || x.note !== ref[x.key].note || x.dims !== ref[x.key].dims);
        check('every card: a button named {label}を追加 with its note and W × D × H', bad.length === 0 && cards.length === total, bad.slice(0, 3));
        const cols = await page.evaluate((sel) => new Set([...document.querySelector(`${sel} .ed-cat-grid`).children]
          .map((li) => Math.round(li.getBoundingClientRect().left))).size, CATALOG);
        check('3–4 columns on a PC', cols >= 3 && cols <= 4, cols);
        check('pictures from the 3D view replace the front views', await until(page, (sel) =>
          document.querySelectorAll(`${sel} .ed-cat-item.has-pic`).length >= 4, CATALOG, 20000),
        await page.evaluate((sel) => document.querySelectorAll(`${sel} .ed-cat-item.has-pic`).length, CATALOG));
        await shot(page, 'catalog-desktop-light');
      }
      await closeCatalog(page);
      check(`${c.label}: 閉じる gives the focus back to its button`, (await activeInfo(page)).catalog === c.key, await activeInfo(page));
    }

    // The section picked last is remembered (also over a reload) for an opening that names none.
    await openCatalog(page, 'storage');
    await page.locator(`${CATALOG} .ed-cat-chip[data-chip="small"]`).click();
    const small = await page.evaluate(() => {
      const { model } = window.__shimai;
      return model.PRESET_KEYS.filter((k) => model.PRESETS[k].category === 'small');
    });
    check('a chip shows its section', JSON.stringify((await catalogInfo(page)).presets) === JSON.stringify(small)
      && small.join() === 'lidbox,basket,drawercase,clothcase,longcase,lettercase,openbox,filebox,oshiirechest', (await catalogInfo(page)).presets);
    await page.keyboard.press('Escape');
    check('Escape closes the catalog', await until(page, (sel) => !document.querySelector(sel), CATALOG));
    await page.reload();
    await waitForReady(page);
    await started(page);
    await editMode(page);
    await page.evaluate(() => window.__shimai.editor.openCatalog());
    check('the last section is remembered over a reload', await until(page, (sel) =>
      document.querySelector(`${sel} .ed-cat-chip[aria-pressed="true"]`)?.dataset.chip === 'small', CATALOG), await catalogInfo(page));
    await closeCatalog(page);
    await page.evaluate(() => { try { localStorage.removeItem('shimai.editor.catalog'); } catch { /* */ } });
  } catch (err) {
    check('sections ran to the end', false, String(err.stack || err));
    await shot(page, 'sections-stopped');
  }
  cleanRun(app, 'sections');
  await app.close();
}

// Search, chips while searching, the empty search, Escape, and adding from the keyboard.
async function search() {
  console.log('\n[search] desktop 1440×900, light');
  const app = await launchApp();
  const { page } = app;
  try {
    await started(page);
    await editMode(page);
    await watchToasts(page);
    await openCatalog(page, 'all');
    await settle(page);
    const low = await lowHints(page);
    check('the search hint and the chip counts (マイ家具 0 too) reach 4.5:1', low.length === 0, low);
    for (const q of ['ラック', 'つくえ', '机 引き出し', 'たんす']) {
      await searchCatalog(page, q);
      const want = await page.evaluate((text) => window.__shimai.model.searchPresets(text), q);
      const got = await catalogInfo(page);
      check(`「${q}」: the cards searchPresets finds, in its order`, JSON.stringify(got.presets) === JSON.stringify(want), { got: got.presets, want });
      const counts = await page.evaluate((keys) => {
        const { model } = window.__shimai;
        const out = { all: keys.length, mine: 0 };
        for (const c of model.CATEGORIES) out[c.key] = keys.filter((k) => model.PRESETS[k].category === c.key).length;
        return out;
      }, want);
      check(`「${q}」: every chip counts its matches`, got.chips.every((c) => c.n === counts[c.key]), got.chips);
    }
    await searchCatalog(page, 'ラック');
    await page.locator(`${CATALOG} .ed-cat-chip[data-chip="desk"]`).click();
    let got = await catalogInfo(page);
    check('a chip narrows the search to its section', got.chip === 'desk' && JSON.stringify(got.presets) === JSON.stringify(['rackdesk', 'ldesk']), got);
    check('…chips with nothing for these words are off', got.chips.filter((c) => c.disabled).map((c) => c.key).join() === 'bed,storage,small,other,mine', got.chips);
    await searchCatalog(page, 'たんす');
    got = await catalogInfo(page);
    const tansu = await page.evaluate(() => {
      const { model } = window.__shimai;
      const hits = model.searchPresets('たんす');
      return { hits, older: hits.filter((k) => model.PRESET_KEYS.indexOf(k) < 68) };
    });
    check('words with nothing in the chosen section show where they are found', got.chip === 'all'
      && JSON.stringify(got.presets) === JSON.stringify(tansu.hits) && tansu.older.join() === 'chest,lowchest,highchest', got);
    await searchCatalog(page, 'ぞう');
    got = await catalogInfo(page);
    check('nothing found: the empty text', got.empty === T.none('ぞう') && got.presets.length === 0, got);
    await shot(page, 'catalog-search-empty-light');
    await page.locator(`${CATALOG} .ed-cat-input`).press('Escape');
    got = await catalogInfo(page);
    const desks = await page.evaluate(() => {
      const { model } = window.__shimai;
      return model.PRESET_KEYS.filter((k) => model.PRESETS[k].category === 'desk');
    });
    check('Escape in the field empties it and keeps the catalog open', got && got.query === '' && got.chip === 'desk'
      && JSON.stringify(got.presets) === JSON.stringify(desks), got);
    await page.locator(`${CATALOG} .ed-cat-input`).press('Escape');
    check('…the next Escape closes it', await until(page, (sel) => !document.querySelector(sel), CATALOG));
    check('…the focus goes back to すべての家具を見る', (await activeInfo(page)).catalog === 'all', await activeInfo(page));

    // From the keyboard: type, ↓ to the first card, Enter adds it; the focus goes on with the new piece.
    const n0 = await page.evaluate(() => window.__shimai.getState().furniture.length);
    await page.keyboard.press('Enter');
    check('Enter on すべての家具を見る opens the catalog', await until(page, (sel) => !!document.querySelector(sel), CATALOG));
    await page.keyboard.type('カラー');
    await sleep(200);
    await page.keyboard.press('ArrowDown');
    check('↓ goes to the first card', (await activeInfo(page)).preset === 'colorbox', await activeInfo(page));
    await page.keyboard.press('Enter');
    check('Enter adds it and the catalog closes', await until(page, ([n, sel]) => window.__shimai.getState().furniture.length === n + 1
      && !document.querySelector(sel), [n0, CATALOG], 8000));
    const fid = await page.evaluate(() => window.__shimai.getState().selection.furnitureId);
    const f = await pieceById(page, fid);
    check('…the new カラーボックス is selected in the editor', f?.type === 'colorbox'
      && (await page.evaluate(() => window.__shimai.editor.debugInfo())).furnitureId === fid, f);
    check('…with a toast', await toastSeen(page, `「${f?.name}」を追加しました`), await toastLog(page));
    const a = await activeInfo(page);
    check('…and the focus is on the piece in the editor', a.cls.includes('ed-title-overlay') || a.cls.includes('ed-back'), a);
  } catch (err) {
    check('search ran to the end', false, String(err.stack || err));
    await shot(page, 'search-stopped');
  }
  cleanRun(app, 'search');
  await app.close();
}

// Every preset through the catalog in a large empty room, each shown focused in the 3D view.
async function allPresets() {
  console.log('\n[all] desktop 1440×900, light, empty database');
  const app = await launchApp({ seed: null });
  const { page } = app;
  try {
    await editMode(page);
    await watchToasts(page);
    await page.getByRole('button', { name: '部屋を作る' }).first().click();
    check('a room is made', await until(page, () => window.__shimai.getState().rooms.length === 1
      && window.__shimai.editor.debugInfo().view === 'room'));
    await page.locator('.ed-roomview [data-act="edit-part"] [data-value="room"]').click();
    for (const [label, value] of [['横幅（cm）', '2000'], ['奥行き（cm）', '1600']]) {
      await typeField(page.locator('.ed-roomview').getByLabel(label, { exact: true }), value);
    }
    check('…20 m × 16 m, room for everything', await until(page, () => {
      const r = window.__shimai.getState().room;
      return r?.width === 2000 && r?.depth === 1600;
    }));
    check('the 3D view is ready', await started(page));
    // すべて lists section after section (the pieces of 2026-11-12 stand at the end of PRESET_KEYS, here each in its section)
    const { every, bySection } = await page.evaluate(() => {
      const { model } = window.__shimai;
      return { every: model.PRESET_KEYS, bySection: model.CATEGORIES.flatMap((c) => model.PRESET_KEYS.filter((k) => model.PRESETS[k].category === c.key)) };
    });
    await openCatalog(page, 'all');
    const cards = (await catalogInfo(page)).presets;
    await closeCatalog(page);
    check(`${every.length} presets, every one in the catalog`, every.length > 0 && JSON.stringify(cards) === JSON.stringify(bySection), cards.length);
    const keys = PART ? every.filter((_, k) => Math.floor((k * PART.n) / every.length) === PART.i - 1) : every;
    if (PART) console.log(`  part ${PART.i}/${PART.n}: ${keys.length} presets, ${keys[0]} … ${keys.at(-1)}`);
    const withOnTop = [];
    const canHold = [];
    for (const [i, key] of keys.entries()) {
      const id = await addPreset(page, key);
      const f = await pieceById(page, id);
      const ok = f?.type === key && await until(page, (fid) => window.__shimai.getState().selection.furnitureId === fid
        && window.__shimai.editor.debugInfo().furnitureId === fid, id);
      const valid = await page.evaluate((fid) => {
        const { getState, model } = window.__shimai;
        const p = getState().furniture.find((x) => x.id === fid);
        return model.validateFurniture(p).length === 0 && model.storageCells(p).length > 0;
      }, id);
      if (await page.evaluate(() => [...document.querySelectorAll('.ed-furnview .ed-sec')]
        .some((n) => n.querySelector('.ed-sec-title')?.textContent === 'この上に置く' && !n.hidden))) withOnTop.push(key);
      if (await page.evaluate((fid) => {
        const { getState, model } = window.__shimai;
        const s = getState();
        return model.canHold(s.furniture.find((x) => x.id === fid), s.room);
      }, id)) canHold.push(key);
      await viewMode(page);
      const framed = await until(page, (fid) => {
        const s = window.__shimai.scene.debugInfo();
        return s.focusedId === fid && s.framed === 'piece' && s.furnitureCount >= 1;
      }, id, 8000);
      await sceneIdle(page);
      const info = await sceneInfo(page);
      check(`${key}: added from the catalog, valid, selected, focused in 3D (${i + 1} pieces)`,
        ok && valid && framed && info.furnitureCount === i + 1, { type: f?.type, valid, framed, count: info.furnitureCount });
      await shot(page, `catalog-${key}`);
      await editMode(page);
      await toRoomView(page);
    }
    // Nothing goes on a bed, a rack, a box or a desk with 上棚 / サイドラック / L字; the 押し入れ reaches the ceiling.
    check('この上に置く only on the pieces with a top to put things on (model.canHold)', withOnTop.join() === canHold.join(), { withOnTop, canHold });
    const OLD24 = ['flatdesk', 'desk', 'desk2', 'studydesk', 'ldesk', 'rackdesk', 'bed', 'chestbed', 'slatbed', 'loftbed', 'bookshelf',
      'colorbox', 'cubeshelf', 'steelrack', 'hangerrack', 'chest', 'wardrobe', 'cabinet', 'wallunit', 'closet', 'lidbox', 'basket',
      'drawercase', 'custom'];
    check('…of the old 24 presets the same ones as before', withOnTop.filter((k) => OLD24.includes(k)).join() === ['flatdesk', 'desk', 'desk2',
      'bookshelf', 'colorbox', 'cubeshelf', 'chest', 'wardrobe', 'cabinet', 'wallunit', 'custom'].filter((k) => keys.includes(k)).join(), withOnTop);
    const crowded = (await toastLog(page)).filter((t) => t.includes('重ねて置いています'));
    check('every piece found free floor', crowded.length === 0, crowded);
    const added = (await toastLog(page)).filter((t) => t.endsWith('を追加しました'));
    check('a toast for every piece', added.length === keys.length, added.length);
  } catch (err) {
    check('all ran to the end', false, String(err.stack || err));
    await shot(page, 'all-stopped');
  }
  cleanRun(app, 'all');
  await app.close();
}

// 部品 of a desk: every part on and off with its sizes, the notes, the confirm, 左右を入れ替える; the sample desk
// (an old grid) converted by its first change; a free-form desk; 段と仕切り on a desk part.
async function deskParts() {
  console.log('\n[parts] desktop 1440×900, light');
  const app = await launchApp();
  const { page } = app;
  try {
    await started(page);
    await editMode(page);
    await watchToasts(page);
    const id = await addPreset(page, 'desk');
    check('a 片袖デスク is added', !!id);
    await settle(page);
    const sec = parts(page);
    check('部品 is shown, above 段と仕切り', await sec.isVisible() && await page.evaluate(() => {
      const a = document.querySelector('.ed-furnview .ed-parts');
      const b = document.querySelector('.ed-furnview .ed-layout');
      return !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    }));
    check('…with its title and hint', (await sec.locator('.ed-sec-title').textContent()) === '部品'
      && (await sec.locator('.ed-hint').textContent()) === T.partsHint);
    const shown = await sec.evaluate((n) => ({
      lines: [...n.querySelectorAll('.ed-prow')].filter((l) => !l.hidden).map((l) => l.dataset.part),
      center: n.querySelector('[data-part="center"] [aria-pressed="true"]')?.dataset.value,
      left: n.querySelector('[data-part="pedestal-left"] select')?.value,
      right: n.querySelector('[data-part="pedestal-right"] select')?.value,
      rightSub: !n.querySelector('[data-part="pedestal-right"] .ed-prow-sub').hidden,
      mirror: !n.querySelector('[data-act="mirror"]').hidden,
      options: [...n.querySelectorAll('[data-part="pedestal-left"] option')].map((o) => o.textContent),
    }));
    check('the desk as it is: センター引き出し あり, 右袖 引き出し with its sizes, 左右を入れ替える',
      shown.center === 'on' && shown.left === '' && shown.right === 'drawer' && shown.rightSub && shown.mirror
      && shown.lines.join() === 'center,pedestal-left,pedestal-right,hutch,wagon,rack,wing', shown);
    check('袖: なし / 引き出し / 棚 / 扉', shown.options.join() === 'なし,引き出し,棚,扉', shown.options);
    const box = await sec.boundingBox();
    check('部品 fits the panel', box && box.width <= 400, box);
    await shotOf(sec, 'parts-light');

    // センター引き出し
    await segPick(page, 'center', 'off');
    check('センター引き出し なし', await waitSummary(page, id, (s) => s.mode === 'parts' && !s.center));
    await segPick(page, 'center', 'on');
    check('センター引き出し あり', await waitSummary(page, id, (s) => s.center));

    // 左袖: kind, rows, width, off
    await partLine(page, 'pedestal-left').locator('select').selectOption('shelf');
    check('左袖 棚', await waitSummary(page, id, (s) => s.pedestal.left?.kind === 'shelf' && s.pedestal.left.n === 3));
    await partLine(page, 'pedestal-left').getByRole('button', { name: '左袖の段数を増やす' }).click();
    check('左袖 段数 4', await waitSummary(page, id, (s) => s.pedestal.left?.n === 4));
    await partLine(page, 'pedestal-left').getByRole('button', { name: '左袖の段数を減らす' }).click();
    check('左袖 段数 3', await waitSummary(page, id, (s) => s.pedestal.left?.n === 3));
    await typeField(partField(page, '左袖の幅'), '45');
    check('左袖 幅 45', await waitSummary(page, id, (s) => s.pedestal.left?.w === 45));
    await typeField(partField(page, '左袖の幅'), '5');
    check('a width too small for drawers is fitted, and the field says so', await waitSummary(page, id, (s) => s.pedestal.left?.w > 5)
      && await until(page, () => [...document.querySelectorAll('.ed-parts .ed-msg.is-note')].some((n) => !n.hidden && n.textContent.includes('幅を'))),
    await summaryOf(page, id));
    await partLine(page, 'pedestal-left').locator('select').selectOption('');
    check('左袖 なし', await waitSummary(page, id, (s) => !s.pedestal.left));

    // 右袖: kind change keeps the rows
    await partLine(page, 'pedestal-right').locator('select').selectOption('door');
    check('右袖 扉', await waitSummary(page, id, (s) => s.pedestal.right?.kind === 'door'));
    await partLine(page, 'pedestal-right').locator('select').selectOption('drawer');
    check('右袖 引き出し', await waitSummary(page, id, (s) => s.pedestal.right?.kind === 'drawer'));

    // 上棚: the desk grows, 天板の高さ appears
    await segPick(page, 'hutch', 'on');
    check('上棚 あり', await waitSummary(page, id, (s, f) => !!s.hutch && f.height > 72));
    const h1 = (await pieceById(page, id)).height;
    check('…with a note on the new height', await toastSeen(page, `上棚を付けたので、高さを${h1}cmにしました`), await toastLog(page));
    check('…and 天板の高さ shown', await partLine(page, 'topH').isVisible());
    await partLine(page, 'hutch').getByRole('button', { name: '上棚の段数を増やす' }).click();
    check('上棚 段数 2', await waitSummary(page, id, (s) => s.hutch?.n === 2));
    await typeField(partField(page, '上棚の奥行き'), '30');
    check('上棚 奥行き 30', await waitSummary(page, id, (s) => s.hutch?.d === 30));
    await typeField(partField(page, '天板の高さ'), '70');
    check('天板の高さ 70', await waitSummary(page, id, (s) => s.topH === 70));
    await segPick(page, 'hutch', 'off');
    check('上棚 なし', await waitSummary(page, id, (s) => !s.hutch));
    check('…天板の高さ hidden again', await until(page, () => document.querySelector('.ed-parts [data-part="topH"]').hidden));

    // ワゴン
    await segPick(page, 'wagon', 'left');
    check('ワゴン 左', await waitSummary(page, id, (s) => s.wagon?.side === 'left' && s.wagon.n === 3));
    await partLine(page, 'wagon').getByRole('button', { name: 'ワゴンの段数を減らす' }).click();
    check('ワゴン 段数 2', await waitSummary(page, id, (s) => s.wagon?.n === 2));
    await segPick(page, 'wagon', 'right');
    check('ワゴン 右', await waitSummary(page, id, (s) => s.wagon?.side === 'right'));
    await segPick(page, 'wagon', '');
    check('ワゴン なし', await waitSummary(page, id, (s) => !s.wagon));

    // ワゴン sizes: 幅 / 奥行き / 高さ from model.wagonBox; a size the desk cannot take is fitted, and its field says so.
    await segPick(page, 'wagon', 'right');
    check('ワゴン 右 again', await waitSummary(page, id, (s) => s.wagon?.side === 'right'));
    let wbox = await wagonOf(page, id);
    let shownBox = await wagonFields(page);
    check('…its 幅 / 奥行き / 高さ fields show model.wagonBox', await partLine(page, 'wagon').locator('.ed-prow-sub').isVisible()
      && await sameBox(page, wbox, shownBox), { wbox, shownBox });
    await typeField(partField(page, 'ワゴンの幅'), '35');
    check('ワゴン 幅 35', await waitSummary(page, id, (s, f) => window.__shimai.model.wagonBox(f)?.w === 35));
    await typeField(partField(page, 'ワゴンの高さ'), '45');
    check('ワゴン 高さ 45', await waitSummary(page, id, (s, f) => window.__shimai.model.wagonBox(f)?.h === 45));
    await typeField(partField(page, 'ワゴンの奥行き'), '200');
    check('a wagon deeper than the desk is fitted', await waitSummary(page, id, (s, f) => window.__shimai.model.wagonBox(f)?.d < 200));
    wbox = await wagonOf(page, id);
    const deepNote = `入る大きさに合わせて、奥行きを${await cmOf(page, wbox.d)}cmにしました`;
    const deepShown = await noteOf(partField(page, 'ワゴンの奥行き'), deepNote);
    check('…its field says so with the model\'s note', deepShown === true, deepShown);
    check('…as the field\'s note, not a toast', !(await toastLog(page)).includes(deepNote), await toastLog(page));
    check('…and shows the depth it got', await partField(page, 'ワゴンの奥行き').inputValue() === await cmOf(page, wbox.d));
    const ws = await summaryOf(page, id);
    check('deskSummary keeps its shape: a wagon is its side and rows', JSON.stringify(Object.keys(ws.wagon)) === '["side","n"]', ws.wagon);
    await shotOf(partLine(page, 'wagon'), 'parts-wagon-light');
    await segPick(page, 'wagon', '');
    check('ワゴン なし again', await waitSummary(page, id, (s) => !s.wagon));

    // サイドラック: the desk widens
    const w0 = (await pieceById(page, id)).width;
    await segPick(page, 'rack', 'left');
    check('サイドラック 左: the desk widens', await waitSummary(page, id, (s, f, a) => s.rack?.side === 'left' && f.width > a, w0));
    const r1 = await pieceById(page, id);
    check('…with a note on the new size', await toastSeen(page, 'サイドラックを付けたので'), await toastLog(page));
    await partLine(page, 'rack').getByRole('button', { name: 'サイドラックの段数を増やす' }).click();
    check('サイドラック 段数 5', await waitSummary(page, id, (s) => s.rack?.n === 5));
    await typeField(partField(page, 'サイドラックの幅'), '35');
    check('サイドラック 幅 35', await waitSummary(page, id, (s) => s.rack?.w === 35));
    await segPick(page, 'rack', '');
    check('サイドラック なし: the desk narrows again', await waitSummary(page, id, (s, f, a) => !s.rack && f.width === a, w0), [r1.width, w0]);

    // L字: deeper, 本体の奥行き appears
    const d0 = (await pieceById(page, id)).depth;
    await segPick(page, 'wing', 'left');
    check('L字 左: the desk deepens', await waitSummary(page, id, (s, f, a) => s.wing?.side === 'left' && f.depth === a + 40, d0));
    check('…with a note on the new depth', await toastSeen(page, `L字を付けたので、奥行きを${d0 + 40}cmにしました`), await toastLog(page));
    check('…and 本体の奥行き shown', await partLine(page, 'mainD').isVisible());
    await typeField(partField(page, 'L字の幅'), '50');
    check('L字 幅 50', await waitSummary(page, id, (s) => s.wing?.w === 50));
    await typeField(partField(page, '本体の奥行き'), '65');
    check('本体の奥行き 65', await waitSummary(page, id, (s) => s.mainD === 65));
    await segPick(page, 'wing', '');
    check('L字 なし', await waitSummary(page, id, (s) => !s.wing));

    // 左右を入れ替える
    await page.locator('.ed-parts [data-act="mirror"]').click();
    check('左右を入れ替える moves 右袖 to the left', await waitSummary(page, id, (s) => s.pedestal.left?.kind === 'drawer' && !s.pedestal.right));
    check('…with a toast', await toastSeen(page, '左右を入れ替えました'), await toastLog(page));
    await page.locator('.ed-parts [data-act="mirror"]').click();
    check('…and back', await waitSummary(page, id, (s) => !!s.pedestal.right && !s.pedestal.left));

    // A thing in the pedestal: taking the pedestal off asks first.
    const cell = await page.evaluate((fid) => {
      const { getState, model } = window.__shimai;
      const f = getState().furniture.find((x) => x.id === fid);
      const p = model.furnitureParts(f).find((x) => x.role === 'pedestal');
      return model.computeCells(f).find((c) => c.part === p.key)?.id;
    }, id);
    await page.evaluate(([fid, cid]) => window.__shimai.actions.saveItem({ name: 'ホチキス', furnitureId: fid, cellId: cid }), [id, cell]);
    check('a thing is put in 右袖', await until(page, (cid) => window.__shimai.getState().items.some((i) => i.cellId === cid), cell));
    await partLine(page, 'pedestal-right').locator('select').selectOption('');
    let d = await dialog(page);
    check('右袖 なし with a thing in it asks first', d?.title === '「右袖」を外しますか？'
      && d.text === '右袖に1個の物が登録されています。外すと「場所が未設定」になり、あとで別の場所に移せます。' && d.buttons.includes('外す'), d);
    await answer(page, 'やめる');
    await settle(page, 200);
    check('…やめる keeps it', !!(await summaryOf(page, id)).pedestal.right
      && await partLine(page, 'pedestal-right').locator('select').inputValue() === 'drawer');
    await segPick(page, 'wing', 'right'); // L字 on that side takes the pedestal's place
    d = await dialog(page);
    check('L字 on the pedestal\'s side asks too', d?.title === '「右袖」を外しますか？', d);
    await answer(page, 'やめる');
    await partLine(page, 'pedestal-right').locator('select').selectOption('');
    await dialog(page);
    await answer(page, '外す');
    check('…外す takes it off', await waitSummary(page, id, (s) => !s.pedestal.right));
    check('…and the thing waits in 場所が未設定', await until(page, () => {
      const { getState, model } = window.__shimai;
      const s = getState();
      const it = s.items.find((i) => i.name === 'ホチキス');
      return !!it && model.isOrphan(it, s.furniture);
    }));

    // 段と仕切り on a part: put 右袖 back, edit its rows in its own view.
    await partLine(page, 'pedestal-right').locator('select').selectOption('drawer');
    check('右袖 back', await waitSummary(page, id, (s) => s.pedestal.right?.n === 3));
    const sw = page.locator('.ed-furnview .ed-partsw');
    await settle(page, 150);
    const names = await sw.locator('.ed-partsw-btn').allTextContents();
    check('段と仕切り: a part switcher, 天板下 first and pressed', await sw.isVisible() && names.join() === '天板下,右袖'
      && await sw.locator('.ed-partsw-btn[aria-pressed="true"]').textContent() === '天板下', names);
    check('…天板下 shows its 2 rows', await page.locator('.ed-rows > li').count() === 2);
    await sw.getByRole('button', { name: '右袖' }).click();
    check('右袖 picked: its 3 drawers', await until(page, () => document.querySelectorAll('.ed-rows > li').length === 3
      && document.querySelector('.ed-partsw-btn[aria-pressed="true"]')?.textContent === '右袖'));
    const kindOptions = await page.locator('.ed-rows > li').first().getByLabel('種類', { exact: true }).evaluate((s) => [...s.options].filter((o) => !o.disabled).map((o) => o.value));
    const kinds = await page.evaluate((fid) => {
      const { getState, model } = window.__shimai;
      const f = getState().furniture.find((x) => x.id === fid);
      const p = model.furnitureParts(f).find((x) => x.role === 'pedestal');
      return model.kindsFor(f, p.key, 0);
    }, id);
    check('…kinds from model.kindsFor', kindOptions.join() === kinds.join(), { kindOptions, kinds });
    const before = await pieceById(page, id);
    await page.locator('.ed-rows > li').first().getByLabel('種類', { exact: true }).selectOption('shelf');
    check('…its 1段目 becomes 棚, in the pedestal only', await until(page, (fid) => {
      const { getState, model } = window.__shimai;
      const f = getState().furniture.find((x) => x.id === fid);
      const p = model.furnitureParts(f).find((x) => x.role === 'pedestal');
      const main = model.furnitureParts(f).find((x) => x.role === 'main');
      const cells = model.computeCells(f);
      const ped = cells.filter((c) => c.part === p.key);
      return ped.filter((c) => c.row === 0).every((c) => c.kind === 'shelf') && ped.filter((c) => c.row > 0).every((c) => c.kind === 'drawer')
        && cells.filter((c) => c.part === main.key).map((c) => c.kind).join() === 'drawer,void';
    }, id));
    await page.locator('[data-act="add-row"]').click();
    check('…段を追加 adds a row to the pedestal', await waitSummary(page, id, (s) => s.pedestal.right?.n === 4));
    const after = await pieceById(page, id);
    check('…the desk keeps its size', after.width === before.width && after.height === before.height && after.depth === before.depth);
    await page.locator('.ed-furnview .ed-partsw').scrollIntoViewIfNeeded();
    await shot(page, 'parts-switcher-light');
    await partLine(page, 'pedestal-right').locator('select').selectOption('');
    check('taking the edited part off goes back to 天板下 (one part: no switcher)', await waitSummary(page, id, (s) => !s.pedestal.right)
      && await until(page, () => document.querySelector('.ed-furnview .ed-partsw').hidden && document.querySelectorAll('.ed-rows > li').length === 2));

    // The sample desk: an old grid, converted by its first change, every cell id kept.
    await toRoomView(page);
    await page.locator('.ed-frow[data-fid="f-desk"]').click();
    check('the sample デスク: 部品 offered', await until(page, () => window.__shimai.editor.debugInfo().furnitureId === 'f-desk')
      && (await summaryOf(page, 'f-desk')).mode === 'legacy' && await parts(page).locator('.ed-prows').isVisible());
    const held = await page.evaluate(() => window.__shimai.getState().items.filter((i) => i.furnitureId === 'f-desk').map((i) => i.cellId));
    await segPick(page, 'hutch', 'on');
    check('…上棚 あり converts it to parts', await waitSummary(page, 'f-desk', (s) => s.mode === 'parts' && !!s.hutch));
    check('…and every thing keeps its place', await page.evaluate((cells) => {
      const { getState, model } = window.__shimai;
      const f = getState().furniture.find((x) => x.id === 'f-desk');
      const ids = new Set(model.computeCells(f).map((c) => c.id));
      const now = getState().items.filter((i) => i.furnitureId === 'f-desk').map((i) => i.cellId);
      return cells.length === 6 && cells.every((c) => ids.has(c)) && JSON.stringify(now) === JSON.stringify(cells);
    }, held), held);

    // A free-form desk (its grid is no desk part layout): only the sentence.
    await page.evaluate((fid) => window.__shimai.actions.updateFurniture(fid, { layout: { rows: [
      { h: 1, cells: [1, 2, 3, 4].map((i) => ({ id: `free${i}`, kind: 'drawer', w: 1 })) }] } }), id);
    await toRoomView(page);
    await page.locator(`.ed-frow[data-fid="${id}"]`).click();
    check('a free-form desk: only the sentence', await until(page, () => {
      const n = document.querySelector('.ed-furnview .ed-parts');
      return !!n && !n.hidden && !n.querySelector('.ed-empty').hidden && n.querySelector('.ed-prows').hidden
        && n.querySelector('[data-act="mirror"]').hidden;
    }) && (await parts(page).locator('.ed-empty').textContent()) === T.fixed && (await summaryOf(page, id)).mode === 'fixed');
    // A ワゴン付きデスク: its ワゴン line with the wagon's sizes; a width too small for its drawers is fitted.
    const wd = await addPreset(page, 'wagondesk');
    await settle(page, 150);
    wbox = await wagonOf(page, wd);
    shownBox = await wagonFields(page);
    check('a ワゴン付きデスク: ワゴン 右 with its 幅 / 奥行き / 高さ', (await summaryOf(page, wd))?.wagon?.side === 'right'
      && await sameBox(page, wbox, shownBox), { wbox, shownBox });
    await typeField(partField(page, 'ワゴンの幅'), '5');
    check('…a width too small for its drawers is fitted', await waitSummary(page, wd, (s, f) => window.__shimai.model.wagonBox(f)?.w > 5));
    wbox = await wagonOf(page, wd);
    const narrowShown = await noteOf(partField(page, 'ワゴンの幅'), `入る大きさに合わせて、幅を${await cmOf(page, wbox.w)}cmにしました`);
    check('…with the model\'s note on its field', narrowShown === true, narrowShown);
    await typeField(partField(page, 'ワゴンの幅'), 'abc');
    check('…a width that is not a number stays with its message', await errorOf(partField(page, 'ワゴンの幅')) === '数字で入力してください');
    await partField(page, 'ワゴンの幅').press('Escape');

    await toRoomView(page);
    await page.locator('.ed-frow[data-fid="f-chest"]').click();
    check('not a desk: no 部品', await until(page, () => document.querySelector('.ed-furnview .ed-parts').hidden));
  } catch (err) {
    check('parts ran to the end', false, String(err.stack || err));
    await shot(page, 'parts-stopped');
  }
  cleanRun(app, 'parts');
  await app.close();
}

// 部品 of a bed (収納ベッド, 跳ね上げ式ベッド): the 宮棚 on and off (the confirm when things lose their place), its
// sizes with the notes, 段と仕切り on the bed itself (no switcher); a ロフトベッド has no 部品.
async function bedParts() {
  console.log('\n[bedparts] desktop 1440×900, light');
  const app = await launchApp();
  const { page } = app;
  const sec = page.locator('.ed-furnview .ed-bedparts');
  const miyaLine = sec.locator('.ed-prow[data-part="miya"]');
  const miyaField = (name) => sec.getByLabel(`${name}（cm）`, { exact: true });
  const miyaPick = (value) => miyaLine.locator(`.ed-seg-btn[data-value="${value}"]`).click();
  const bedOf = (id) => page.evaluate((fid) => {
    const { getState, model } = window.__shimai;
    const f = getState().furniture.find((x) => x.id === fid);
    return f ? { width: f.width, height: f.height, miya: model.bedSummary(f)?.miya ?? null } : null;
  }, id);
  const miyaIs = (id, test) => waitSummary(page, id, (s, f, a) =>
    new Function('m', `return (${a})(m);`)(window.__shimai.model.bedSummary(f)?.miya ?? null), test.toString());
  try {
    await started(page);
    await editMode(page);
    await watchToasts(page);
    for (const key of ['bed', 'liftbed']) {
      const label = await page.evaluate((k) => window.__shimai.model.PRESETS[k].label, key);
      const id = await addPreset(page, key);
      await settle(page, 150);
      check(`${label}: 部品 for its 宮棚, with the title and the hint, above 段と仕切り`, await sec.isVisible()
        && (await sec.locator('.ed-sec-title').textContent()) === '部品' && (await sec.locator('.ed-hint').textContent()) === T.bedPartsHint
        && await page.evaluate(() => {
          const a = document.querySelector('.ed-furnview .ed-bedparts');
          const b = document.querySelector('.ed-furnview .ed-layout');
          return !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
        }));
      check('…not the desk\'s 部品', await parts(page).isHidden());
      const b0 = await bedOf(id);
      const pressed = await miyaLine.locator('.ed-seg-btn[aria-pressed="true"]').getAttribute('data-value');
      check(`…宮棚 ${b0.miya ? 'あり' : 'なし'} as the bed is`, pressed === (b0.miya ? 'on' : 'off')
        && await miyaLine.locator('.ed-prow-sub').isVisible() === !!b0.miya, { pressed, b0 });
      if (!b0.miya) {
        await miyaPick('on');
        check('宮棚 あり', await miyaIs(id, (m) => !!m));
        const b1 = await bedOf(id);
        check('…the bed grows on its head side, with a note', b1.width > b0.width && b1.height > b0.height
          && await toastSeen(page, `宮棚を付けたので、幅を${await cmOf(page, b1.width)}cm・高さを${await cmOf(page, b1.height)}cmにしました`),
        await toastLog(page));
      }
      const b2 = await bedOf(id);
      const shown = { d: await miyaField('宮棚の奥行き').inputValue(), h: await miyaField('宮棚の高さ').inputValue() };
      check('…its 奥行き and 高さ from model.bedSummary', shown.d === await cmOf(page, b2.miya.d) && shown.h === await cmOf(page, b2.miya.h),
        { shown, miya: b2.miya });
      if (key === 'bed') await shotOf(sec, 'bedparts-light');
      await typeField(miyaField('宮棚の奥行き'), '30');
      check('宮棚 奥行き 30', await miyaIs(id, (m) => m?.d === 30));
      const b3 = await bedOf(id);
      check('…with a toast on the new width', await toastSeen(page, `宮棚の奥行きを変えたので、幅を${await cmOf(page, b3.width)}cmにしました`),
        await toastLog(page));
      await typeField(miyaField('宮棚の高さ'), '100');
      check('a 宮棚 height it cannot take is fitted', await miyaIs(id, (m) => !!m && m.h < 100));
      const b4 = await bedOf(id);
      const tallNote = `入る大きさに合わせて、高さを${await cmOf(page, b4.miya.h)}cmにしました`;
      const tallShown = await noteOf(miyaField('宮棚の高さ'), tallNote);
      check('…and its field says so', tallShown === true, tallShown);
      check('…as the field\'s note, not a toast', !(await toastLog(page)).includes(tallNote), await toastLog(page));
      check('…the bed\'s new 高さ still goes in a toast', await toastSeen(page,
        `宮棚の高さを変えたので、高さを${await cmOf(page, b4.height)}cmにしました`), await toastLog(page));
      await typeField(miyaField('宮棚の奥行き'), '50');
      check('a 宮棚 depth it cannot take is fitted', await miyaIs(id, (m) => !!m && m.d < 50 && m.d > 30));
      const bD = await bedOf(id);
      const deepNote = `入る大きさに合わせて、奥行きを${await cmOf(page, bD.miya.d)}cmにしました`;
      const deepShown = await noteOf(miyaField('宮棚の奥行き'), deepNote);
      check('…its field says so', deepShown === true, deepShown);
      check('…and the bed\'s new 幅 goes in a toast', await toastSeen(page,
        `宮棚の奥行きを変えたので、幅を${await cmOf(page, bD.width)}cmにしました`) && !(await toastLog(page)).includes(deepNote),
      await toastLog(page));
      await typeField(miyaField('宮棚の高さ'), '22');
      check('宮棚 高さ 22', await miyaIs(id, (m) => m?.h === 22));

      // 段と仕切り edits the bed itself (the 宮棚 has one fixed cell): no part switcher.
      const rows = await page.evaluate((fid) => {
        const { getState, model } = window.__shimai;
        return model.partFurniture(getState().furniture.find((x) => x.id === fid), 'main').layout.rows.length;
      }, id);
      await settle(page, 150);
      check('段と仕切り: the bed itself, no part switcher', await page.locator('.ed-furnview .ed-partsw').isHidden()
        && await page.locator('.ed-rows > li').count() === rows, rows);
      const before = await bedOf(id);
      const addRowBtn = page.locator('.ed-furnview [data-act="add-row"]');
      if (key === 'liftbed') {
        // Its deck lifts over one row of compartments: no 段を追加 (pressed anyway, as an off button can be).
        await addRowBtn.click({ force: true });
        await settle(page, 300);
        const n = await page.evaluate((fid) => {
          const { getState, model } = window.__shimai;
          return model.partFurniture(getState().furniture.find((x) => x.id === fid), 'main').layout.rows.length;
        }, id);
        check('…段を追加 is off for the 跳ね上げ式ベッド, and pressing it adds no row',
          await addRowBtn.getAttribute('aria-disabled') === 'true' && n === rows, { n, rows });
      } else {
        await addRowBtn.click();
        check('…段を追加 adds a row to the bed, the 宮棚 stays', await until(page, ([fid, n]) => {
          const { getState, model } = window.__shimai;
          const f = getState().furniture.find((x) => x.id === fid);
          return model.partFurniture(f, 'main').layout.rows.length === n + 1 && !!model.bedSummary(f)?.miya;
        }, [id, rows]));
      }
      const after = await bedOf(id);
      check('…and the bed keeps its size', after.width === before.width && after.height === before.height, { before, after });

      // A thing on the 宮棚: taking it off asks first.
      const cell = await page.evaluate((fid) => {
        const { getState, model } = window.__shimai;
        const f = getState().furniture.find((x) => x.id === fid);
        const p = model.furnitureParts(f).find((x) => x.role === 'miya');
        return model.computeCells(f).find((c) => c.part === p.key)?.id;
      }, id);
      await page.evaluate(([fid, cid]) => window.__shimai.actions.saveItem({ name: '目覚まし時計', furnitureId: fid, cellId: cid }), [id, cell]);
      check('a thing is put on the 宮棚', await until(page, (cid) => window.__shimai.getState().items.some((i) => i.cellId === cid), cell));
      await miyaPick('off');
      let d = await dialog(page);
      check('宮棚 なし with a thing on it asks first', d?.title === '「宮棚」を外しますか？'
        && d.text === '宮棚に1個の物が登録されています。外すと「場所が未設定」になり、あとで別の場所に移せます。' && d.buttons.includes('外す'), d);
      await answer(page, 'やめる');
      await settle(page, 200);
      check('…やめる keeps it', !!(await bedOf(id)).miya
        && await miyaLine.locator('.ed-seg-btn[aria-pressed="true"]').getAttribute('data-value') === 'on');
      await miyaPick('off');
      d = await dialog(page);
      await answer(page, '外す');
      check('…外す takes it off', await miyaIs(id, (m) => m === null));
      const b5 = await bedOf(id);
      check('…the bed is shorter again, with a note', b5.width < after.width
        && await toastSeen(page, `宮棚を外したので、幅を${await cmOf(page, b5.width)}cm・高さを${await cmOf(page, b5.height)}cmにしました`),
      await toastLog(page));
      check('…and the thing waits in 場所が未設定', await until(page, () => {
        const { getState, model } = window.__shimai;
        const s = getState();
        const it = s.items.find((i) => i.name === '目覚まし時計');
        return !!it && model.isOrphan(it, s.furniture);
      }));
      check('…its sizes are hidden', await miyaLine.locator('.ed-prow-sub').isHidden());
      await page.evaluate(() => {
        const it = window.__shimai.getState().items.find((i) => i.name === '目覚まし時計');
        return it ? window.__shimai.actions.deleteItem(it.id) : null;
      });
      await toRoomView(page);
    }
    const loft = await addPreset(page, 'loftbed');
    check('a ロフトベッド: no 部品', !!loft && await until(page, () => document.querySelector('.ed-furnview .ed-bedparts').hidden
      && document.querySelector('.ed-furnview .ed-parts').hidden));
  } catch (err) {
    check('bedparts ran to the end', false, String(err.stack || err));
    await shot(page, 'bedparts-stopped');
  }
  cleanRun(app, 'bedparts');
  await app.close();
}

// A 壁に付ける棚 (design §5) in an empty room: added from the catalog at its height on the back wall, above a desk there
// without the overlap warning or the crowded note; 床からの高さ in the state and in the 3D view, past the ceiling (the
// field's note), not a number; no 置き場所, the wall hint; a new height that would reach through the ceiling lets it
// down (and says so); below the floor it is on it (the field's note), and there the overlap warning offers 床からの高さ
// while the desk's keeps the floor's words; the desk below keeps its own fields.
async function wallPieces() {
  console.log('\n[wall] desktop 1440×900, light, empty database');
  const app = await launchApp({ seed: null });
  const { page } = app;
  const view = page.locator('.ed-furnview');
  const yField = view.locator('.ed-basics').getByLabel('床からの高さ（cm）', { exact: true });
  const poseY = (fid) => page.evaluate((id) => window.__shimai.scene?.debugPiecePose?.(id)?.y ?? null, fid);
  const hints = () => page.evaluate(() => ({
    kbd: document.querySelector('.ed-furnview .ed-hint-kbd')?.textContent,
    touch: document.querySelector('.ed-furnview .ed-hint-touch')?.textContent,
  }));
  try {
    await editMode(page);
    await watchToasts(page);
    await page.getByRole('button', { name: '部屋を作る' }).first().click();
    check('a room is made', await until(page, () => window.__shimai.getState().rooms.length === 1
      && window.__shimai.editor.debugInfo().view === 'room'));
    check('the 3D view is ready', await started(page));
    const room = await page.evaluate(() => JSON.parse(JSON.stringify(window.__shimai.getState().room)));
    const desk = await addPreset(page, 'desk');
    await typeField(view.locator('.ed-basics').getByLabel('奥の壁から（cm）', { exact: true }), '0');
    check('a 片袖デスク against the back wall, in the middle', await until(page, ([fid, D]) => {
      const f = window.__shimai.getState().furniture.find((x) => x.id === fid);
      return !!f && f.x === 0 && f.z === -D / 2 + f.depth / 2;
    }, [desk, room.depth]), await pieceById(page, desk));
    check('…with no 床からの高さ', await yField.isHidden());

    const id = await addPreset(page, 'wallshelf');
    const w = await pieceById(page, id);
    const deskF = await pieceById(page, desk);
    check('a 壁に付ける棚 hangs at its 120 cm on the back wall, above the desk', w?.y === 120 && !w.restsOn
      && w.z === -room.depth / 2 + w.depth / 2 && Math.abs(w.x - deskF.x) + w.width / 2 <= deskF.width / 2, { w, desk: deskF });
    check('…added without the crowded note', await toastSeen(page, `「${w?.name}」を追加しました`)
      && !(await toastLog(page)).some((t) => t.includes('重ねて置いています')), await toastLog(page));
    check('…and no overlap warning', await view.locator('.ed-warn:not([data-note])').isHidden());
    check('3D: it hangs 120 cm up', await until(page, (fid) => window.__shimai.scene?.debugPiecePose?.(fid)?.y === 120, id), await poseY(id));
    check('床からの高さ 120, after 左の壁から and 奥の壁から', await yField.isVisible() && await yField.inputValue() === '120'
      && await page.evaluate(() => {
        const labels = [...document.querySelectorAll('.ed-furnview .ed-basics .ed-grid2 .ed-label')].map((n) => n.firstChild?.textContent);
        return labels.join() === '左の壁から,奥の壁から,床からの高さ';
      }));
    check('no 置き場所 for a wall piece', await view.locator('.ed-place').isHidden());
    const h1 = await hints();
    check('the hint: 壁に付ける家具です。床からの高さを変えられます', h1.kbd === T.wallHint && h1.touch === T.wallHint, h1);
    await shotOf(view.locator('.ed-basics'), 'wall-basics-light');

    await typeField(yField, '150');
    check('床からの高さ 150: in the state', await until(page, (fid) =>
      window.__shimai.getState().furniture.find((x) => x.id === fid)?.y === 150, id));
    check('…and in the 3D view', await until(page, (fid) => window.__shimai.scene.debugPiecePose(fid)?.y === 150, id), await poseY(id));
    await typeField(yField, '300');
    const top = room.height - w.height;
    check(`past the ceiling: just under it (${room.height} − ${w.height} = ${top})`, await until(page, ([fid, y]) =>
      window.__shimai.getState().furniture.find((x) => x.id === fid)?.y === y, [id, top]));
    const ceilShown = await noteOf(yField, `天井に収まるように、床からの高さを${await cmOf(page, top)}cmにしました`);
    check('…and the field says so', ceilShown === true, ceilShown);
    check('…shows it', await yField.inputValue() === await cmOf(page, top));
    check('…and so does the 3D view', await until(page, ([fid, y]) => window.__shimai.scene.debugPiecePose(fid)?.y === y, [id, top]), await poseY(id));
    await typeField(yField, 'abc');
    check('not a number: the field says so', await errorOf(yField) === '数字で入力してください', await errorOf(yField));
    check('…and nothing is written', (await pieceById(page, id)).y === top);
    await yField.press('Escape');
    await typeField(view.locator('.ed-size').getByLabel('高さ（cm）', { exact: true }), '40');
    const lower = room.height - 40;
    check(`a 40 cm shelf at ${top} cm would reach through the ceiling: it comes down to ${lower}`, await until(page, ([fid, y]) => {
      const f = window.__shimai.getState().furniture.find((x) => x.id === fid);
      return f?.height === 40 && f.y === y;
    }, [id, lower]), await pieceById(page, id));
    const downShown = await noteOf(yField, `天井に収まるように、床からの高さを${await cmOf(page, lower)}cmにしました`);
    check('…and 床からの高さ says so', downShown === true, downShown);
    check('…in the 3D view too', await until(page, ([fid, y]) => window.__shimai.scene.debugPiecePose(fid)?.y === y, [id, lower]), await poseY(id));

    // Below the floor: on the floor, and the field says so. Down there it overlaps the desk, and the warning offers
    // 床からの高さ as a way out; the desk's own warning keeps the floor's words.
    const warnText = () => page.evaluate(() => {
      const n = document.querySelector('.ed-furnview .ed-warn');
      return n && !n.hidden ? n.textContent : null;
    });
    await typeField(yField, '-20');
    check('below the floor: on it', await until(page, (fid) =>
      window.__shimai.getState().furniture.find((x) => x.id === fid)?.y === 0, id), await pieceById(page, id));
    const floorShown = await noteOf(yField, '床より下にはできないため、床からの高さを0cmにしました');
    check('…and the field says so', floorShown === true, floorShown);
    check('…shows 0', await yField.inputValue() === '0', await yField.inputValue());
    check('…over the desk: the overlap warning offers 床からの高さ', await until(page, (t) => {
      const n = document.querySelector('.ed-furnview .ed-warn');
      return !!n && !n.hidden && n.textContent === t;
    }, T.overlapFloating), await warnText());
    await toRoomView(page);
    await page.locator(`.ed-frow[data-fid="${desk}"]`).click();
    await until(page, (fid) => window.__shimai.editor.debugInfo().furnitureId === fid, desk);
    check('…the desk under it: the floor\'s words', await until(page, (t) => {
      const n = document.querySelector('.ed-furnview .ed-warn');
      return !!n && !n.hidden && n.textContent === t;
    }, T.overlapFloor), await warnText());
    await toRoomView(page);
    await page.locator(`.ed-frow[data-fid="${id}"]`).click();
    await until(page, (fid) => window.__shimai.editor.debugInfo().furnitureId === fid, id);
    await typeField(yField, '150');
    check('back up at 150: no overlap warning', await until(page, (fid) =>
      window.__shimai.getState().furniture.find((x) => x.id === fid)?.y === 150
        && document.querySelector('.ed-furnview .ed-warn').hidden, id), await warnText());

    await toRoomView(page);
    await page.locator(`.ed-frow[data-fid="${desk}"]`).click();
    await until(page, (fid) => window.__shimai.editor.debugInfo().furnitureId === fid, desk);
    const h2 = await hints();
    check('the desk below: no overlap warning, no 床からの高さ, its 置き場所 and its hint', await view.locator('.ed-warn:not([data-note])').isHidden()
      && await yField.isHidden() && await view.locator('.ed-place').isVisible() && h2.touch === '床の上でドラッグして動かせます', h2);
  } catch (err) {
    check('wall ran to the end', false, String(err.stack || err));
    await shot(page, 'wall-stopped');
  }
  cleanRun(app, 'wall');
  await app.close();
}

// マイ家具: save a changed desk, add it again (fresh ids), delete it.
async function mine() {
  console.log('\n[mine] desktop 1440×900, light');
  const app = await launchApp();
  const { page } = app;
  try {
    await started(page);
    await editMode(page);
    await watchToasts(page);
    const src = await addPreset(page, 'studydesk');
    await segPick(page, 'wagon', '');
    check('a 学習机 without its ワゴン', await waitSummary(page, src, (s) => !s.wagon && !!s.hutch));
    const save = page.locator('.ed-furnview [data-act="save-template"]');
    check('マイ家具に保存 in the head', await save.isVisible() && (await save.textContent()).trim() === 'マイ家具に保存');
    await save.dblclick(); // a double click saves once
    check('it is saved once', await until(page, () => window.__shimai.getState().templates.length === 1) && (await sleep(600), true)
      && await page.evaluate(() => window.__shimai.getState().templates.length === 1));
    const t = await page.evaluate(() => JSON.parse(JSON.stringify(window.__shimai.getState().templates[0])));
    check('…with a toast', await toastSeen(page, `マイ家具に「${t.name}」を保存しました`), await toastLog(page));
    const source = await pieceById(page, src);
    check('…as the piece is (no ワゴン)', t.type === 'studydesk' && JSON.stringify(t.layout) === JSON.stringify(source.layout), t);

    await toRoomView(page);
    check('マイ家具 counts 1', (await page.locator('.ed-roomview [data-catalog="mine"]').textContent()).trim() === 'マイ家具1');
    await openCatalog(page, 'mine');
    const got = await catalogInfo(page);
    check('the catalog at マイ家具 shows it', JSON.stringify(got.templates) === JSON.stringify([t.id]) && got.presets.length === 0, got);
    const card = page.locator(templateCard(t.id));
    check('…a card named {name}を追加', await card.getAttribute('aria-label') === `${t.name}を追加`);
    const del = page.locator(`${CATALOG} .ed-cat-del[data-delete="${t.id}"]`);
    check('…and its own マイ家具から削除 button', await del.getAttribute('aria-label') === `「${t.name}」をマイ家具から削除`);
    await searchCatalog(page, '学習');
    check('…found by what it was made from', JSON.stringify((await catalogInfo(page)).templates) === JSON.stringify([t.id]));
    await searchCatalog(page, '');
    await shot(page, 'catalog-mine-light');
    const id2 = await addTemplate(page, t.id);
    const f2 = await pieceById(page, id2);
    const ids = (l) => l.blocks ? [...l.rows, ...l.blocks.flatMap((b) => b.rows)].flatMap((r) => r.cells.map((c) => c.id))
      : l.rows.flatMap((r) => r.cells.map((c) => c.id));
    const shape = (l) => JSON.stringify(l, (k, v) => (k === 'id' ? undefined : v));
    const fresh = ids(f2.layout).every((x) => !ids(t.layout).includes(x) && !ids(source.layout).includes(x));
    check('adding it makes the same desk with fresh ids', f2.type === 'studydesk' && shape(f2.layout) === shape(t.layout) && fresh,
      { fresh, name: f2.name });
    check('…named after it', f2.name.startsWith(t.name), f2.name);
    check('…selected', await until(page, (fid) => window.__shimai.editor.debugInfo().furnitureId === fid, id2));

    await openCatalog(page, 'mine');
    await page.locator(`${CATALOG} .ed-cat-del[data-delete="${t.id}"]`).click();
    const d = await dialog(page);
    check('マイ家具から削除 asks first', d?.title === `「${t.name}」をマイ家具から削除しますか？` && d.buttons.includes('削除する'), d);
    await answer(page, '削除する');
    check('…and deletes it', await until(page, () => window.__shimai.getState().templates.length === 0));
    check('…with a toast', await toastSeen(page, `マイ家具から「${t.name}」を削除しました`), await toastLog(page));
    check('…the catalog says there is none', await until(page, ([sel, text]) =>
      document.querySelector(`${sel} .ed-cat-empty`)?.textContent.trim() === text, [CATALOG, T.mineEmpty]));
    check('…and the pieces stay', !!(await pieceById(page, src)) && !!(await pieceById(page, id2)));
    await closeCatalog(page);
  } catch (err) {
    check('mine ran to the end', false, String(err.stack || err));
    await shot(page, 'mine-stopped');
  }
  cleanRun(app, 'mine');
  await app.close();
}

// Taps a piece's cell in the 3D view (phone), where the scene says it is on screen.
async function tapCell3d(page, fid, cellId) {
  await sceneIdle(page);
  const pt = await page.evaluate(([f, c]) => window.__shimai.scene?.debugScreenPoint?.(f, c) ?? null, [fid, cellId]);
  if (!pt) return 'no point on screen';
  const hit = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.tagName ?? 'nothing', pt);
  if (hit !== 'CANVAS') return `the tap would land on ${hit}`;
  await page.touchscreen.tap(pt.x, pt.y);
  return '';
}

// A control on the phone: in view, pulling the sheet up by its handle while it is still below the visible part.
async function tapPhone(page, locator) {
  const target = locator.filter({ visible: true }).first();
  await target.waitFor({ state: 'visible', timeout: 6000 });
  for (let i = 0; i < 3; i += 1) {
    await target.scrollIntoViewIfNeeded({ timeout: 2000 }).catch(() => {});
    await settle(page, 100);
    const reachable = await target.evaluate((n) => {
      const r = n.getBoundingClientRect();
      const x = r.left + r.width / 2;
      const y = r.top + r.height / 2;
      if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) return false;
      const top = document.elementFromPoint(x, y);
      return !!top && (top === n || n.contains(top));
    });
    if (reachable) break;
    await page.locator('.sheet-handle').tap();
    await settle(page, 150);
  }
  await target.tap();
}

// The phone: the catalog full screen, a ハンガーラック from it, its hang cell tapped in 3D, a thing registered there;
// a desk's 部品 within 360 px.
async function phone() {
  console.log('\n[phone] 360×780, light');
  const app = await launchApp({ mobile: true, viewport: { width: 360, height: 780 } });
  const { page } = app;
  try {
    check('the 3D view starts', await started(page));
    check('edit mode opens the editor', await editMode(page, { mobile: true }));
    await watchToasts(page);
    await page.evaluate(() => window.__shimai.ui.setSheet('full'));
    await settle(page, 300);
    await shotOf(page.locator('.ed-roomview .ed-sec').filter({ has: page.locator('.ed-cats') }), 'room-section-phone-light');
    const targets = await page.evaluate(() => [...document.querySelectorAll('.ed-roomview :is(.ed-catbtn, .ed-addmore .ed-btn)')]
      .map((b) => Math.round(Math.min(b.getBoundingClientRect().width, b.getBoundingClientRect().height))));
    check('家具を追加: touch targets ≥ 44 px', targets.every((v) => v >= 44), targets);
    // The room view at 360 px with 家じゅうの収納 (design 2026-11-06 §2.2): nothing scrolls sideways.
    const room = await page.evaluate(() => {
      const view = document.querySelector('.ed-roomview');
      const over = [...view.querySelectorAll('*')].filter((n) => n.getClientRects().length && n.getBoundingClientRect().right > innerWidth + 0.5);
      let scrolls = 0;
      for (let n = view; n; n = n.parentElement) if (n.scrollWidth > n.clientWidth + 0.5 && getComputedStyle(n).overflowX !== 'hidden') scrolls += 1;
      return { vw: innerWidth, doc: document.scrollingElement.scrollWidth - document.scrollingElement.clientWidth, scrolls,
        over: over.slice(0, 4).map((n) => `${n.className} ${Math.round(n.getBoundingClientRect().right)}`),
        places: document.querySelectorAll('.ed-roomview .ed-cats-places .ed-catbtn').length };
    });
    check('the room view at 360 px: no sideways scroll, the 4 places inside', room.doc <= 0 && room.scrolls === 0 && !room.over.length
      && room.places === 4, room);
    await openCatalog(page, 'all', { mobile: true });
    await settle(page, 400);
    const low = await lowHints(page);
    check('the search hint and the chip counts reach 4.5:1', low.length === 0, low);
    const geo = await page.evaluate((sel) => {
      const root = document.querySelector(sel);
      const r = root.getBoundingClientRect();
      const body = root.querySelector('.big-panel-body');
      const items = [...root.querySelectorAll('.ed-cat-grid')][0].children;
      const chips = root.querySelector('.ed-cat-chips');
      const tap = [...root.querySelectorAll('.ed-cat-chip, .big-panel-close, .ed-preset')]
        .map((n) => Math.round(Math.min(n.getBoundingClientRect().width, n.getBoundingClientRect().height)));
      return {
        rect: [r.left, r.top, r.width, r.height].map(Math.round), vw: innerWidth, vh: innerHeight,
        pageScroll: document.scrollingElement.scrollWidth - document.scrollingElement.clientWidth,
        bodyScroll: body.scrollWidth - body.clientWidth,
        outside: [...root.querySelectorAll('.ed-preset')].filter((n) => n.getBoundingClientRect().right > innerWidth + 0.5).length,
        cols: new Set([...items].map((li) => Math.round(li.getBoundingClientRect().left))).size,
        chipsScroll: chips.scrollWidth > chips.clientWidth,
        chipTops: new Set([...root.querySelectorAll('.ed-cat-chip')].map((b) => Math.round(b.getBoundingClientRect().top))).size,
        minTap: Math.min(...tap),
        focusInField: ['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName),
      };
    }, CATALOG);
    check('the catalog is full screen', geo.rect[0] === 0 && geo.rect[1] === 0 && geo.rect[2] === geo.vw && geo.rect[3] === geo.vh, geo);
    check('…without sideways scrolling', geo.pageScroll <= 0 && geo.bodyScroll <= 0 && geo.outside === 0, geo);
    check('…cards in 2 columns', geo.cols === 2, geo.cols);
    check('…chips in one row that scrolls sideways', geo.chipsScroll, geo);
    check('…all of them on one line (the places too)', geo.chipTops === 1, geo.chipTops);
    check('…touch targets ≥ 44 px', geo.minTap >= 44, geo.minTap);
    check('…and no keyboard: the focus is not in the search field', !geo.focusInField);
    check('pictures load on the phone too', await until(page, (sel) => document.querySelectorAll(`${sel} .ed-cat-item.has-pic`).length >= 2, CATALOG, 20000));
    await shot(page, 'catalog-phone-light');

    const fid = await addPreset(page, 'hangerrack', { mobile: true });
    const f = await pieceById(page, fid);
    check('the ハンガーラック is added from the catalog', f?.type === 'hangerrack', f);
    check('…with a toast', await toastSeen(page, `「${f?.name}」を追加しました`), await toastLog(page));
    const hang = await page.evaluate((id) => {
      const { getState, model } = window.__shimai;
      return model.computeCells(getState().furniture.find((x) => x.id === id)).find((c) => c.kind === 'hang')?.id ?? null;
    }, fid);
    check('…with a hang cell', !!hang);
    check('見る keeps it selected', await viewMode(page, { mobile: true })
      && await until(page, (id) => window.__shimai.getState().selection.furnitureId === id, fid));
    await until(page, (id) => window.__shimai.scene.debugInfo().focusedId === id, fid, 8000);
    const miss = await tapCell3d(page, fid, hang);
    check('its hang cell can be tapped in 3D', !miss, miss);
    check('…which selects it', await until(page, (c) => window.__shimai.getState().selection.cellId === c, hang),
      await page.evaluate(() => window.__shimai.getState().selection));
    await shot(page, 'phone-hang-cell');
    const before = await page.evaluate(() => window.__shimai.getState().items.length);
    await tapPhone(page, page.locator('.pv-body [data-act="add-item"]'));
    check('＋ 物を登録 opens the form', await until(page, () => !!document.querySelector('.modal-layer form.form')));
    const form = page.locator('.modal-layer form.form');
    await form.locator('input.input[type="text"]').first().tap();
    await page.keyboard.type('ワンピース');
    await tapPhone(page, form.getByRole('button', { name: '登録する', exact: true }));
    check('…registered', await toastSeen(page, '登録しました'), await toastLog(page));
    check('…in the hang cell', await until(page, ([n, id, c]) => {
      const items = window.__shimai.getState().items;
      return items.length === n + 1 && items.some((i) => i.name === 'ワンピース' && i.furnitureId === id && i.cellId === c);
    }, [before, fid, hang]));
    await shot(page, 'phone-hang-registered');

    // 部品 on the phone: compact rows inside 360 px with touch-sized controls (a 学習机 shows most kinds of them).
    check('edit mode again', await editMode(page, { mobile: true }));
    await page.evaluate(() => window.__shimai.ui.setSheet('full'));
    await settle(page, 300);
    const did = await addPreset(page, 'studydesk', { mobile: true });
    check('a 学習机 from the catalog on the phone', !!did
      && await until(page, (id) => window.__shimai.editor.debugInfo().furnitureId === id, did));
    await page.evaluate(() => window.__shimai.ui.setSheet('full'));
    await settle(page, 300);
    const fit = await parts(page).evaluate((root) => {
      const box = (n) => n.getBoundingClientRect();
      const name = (n) => n.getAttribute('aria-label') || n.textContent.trim();
      const ctl = [...root.querySelectorAll('button, select, input')].filter((n) => n.getClientRects().length);
      return {
        vw: innerWidth, rect: [box(root).left, box(root).right].map(Math.round), controls: ctl.length,
        out: ctl.filter((n) => box(n).left < -0.5 || box(n).right > innerWidth + 0.5).map(name),
        small: ctl.filter((n) => Math.min(box(n).width, box(n).height) < 44)
          .map((n) => `${name(n)} ${Math.round(box(n).width)}×${Math.round(box(n).height)}`),
        doc: document.scrollingElement.scrollWidth - document.scrollingElement.clientWidth,
      };
    });
    check('部品 fits 360 px', fit.controls > 10 && !fit.out.length && fit.doc <= 0 && fit.rect[1] <= fit.vw, fit);
    check('…with touch targets ≥ 44 px', !fit.small.length, fit.small);
    await parts(page).evaluate((n) => n.scrollIntoView({ block: 'start' })); // taller than the screen: its top part
    await until(page, () => !document.querySelector('.toast'), null, 8000);
    await shot(page, 'parts-phone-light');
  } catch (err) {
    check('phone ran to the end', false, String(err.stack || err));
    await shot(page, 'phone-stopped');
  }
  cleanRun(app, 'phone');
  await app.close();
}

// Dark screenshots: the room section, the catalog (PC and phone) and 部品.
async function dark() {
  console.log('\n[dark] desktop 1440×900 and phone 360×780');
  {
    const app = await launchApp({ colorScheme: 'dark' });
    const { page } = app;
    try {
      await started(page);
      await editMode(page);
      await shotOf(page.locator('.ed-roomview .ed-sec').filter({ has: page.locator('.ed-cats') }), 'room-section-dark');
      await openCatalog(page, 'all');
      check('dark PC: pictures load', await until(page, (sel) => document.querySelectorAll(`${sel} .ed-cat-item.has-pic`).length >= 4, CATALOG, 20000));
      const low = await lowHints(page);
      check('dark PC: the search hint and the chip counts reach 4.5:1', low.length === 0, low);
      await shot(page, 'catalog-desktop-dark');
      await closeCatalog(page);
      await addPreset(page, 'studydesk');
      await shotOf(parts(page), 'parts-dark');
    } catch (err) {
      check('dark PC ran to the end', false, String(err.stack || err));
    }
    cleanRun(app, 'dark PC');
    await app.close();
  }
  {
    const app = await launchApp({ mobile: true, viewport: { width: 360, height: 780 }, colorScheme: 'dark' });
    const { page } = app;
    try {
      await started(page);
      await editMode(page, { mobile: true });
      await page.evaluate(() => window.__shimai.ui.setSheet('full'));
      await settle(page, 300);
      await shotOf(page.locator('.ed-roomview .ed-sec').filter({ has: page.locator('.ed-cats') }), 'room-section-phone-dark');
      await openCatalog(page, 'storage', { mobile: true });
      check('dark phone: pictures load', await until(page, (sel) => document.querySelectorAll(`${sel} .ed-cat-item.has-pic`).length >= 2, CATALOG, 20000));
      const low = await lowHints(page);
      check('dark phone: the search hint and the chip counts reach 4.5:1', low.length === 0, low);
      await shot(page, 'catalog-phone-dark');
    } catch (err) {
      check('dark phone ran to the end', false, String(err.stack || err));
    }
    cleanRun(app, 'dark phone');
    await app.close();
  }
}

// A piece bigger than its room (review 11-06, D2): the add keeps it (centred across the room, through the walls), and
// its toast says so in the words of SPEC §9's refusal: a round-2 preset, an older one, a マイ家具 template and a 複製
// alike. When one 90° turn fits it, the note says that instead of blaming its size (data r3). That toast stays until it
// can be read (a second and a tenth of a second a character, 3.2–10 s), and goes at once when the user moves on: the
// piece turned so that it fits, the phone's sheet pulled up full, 家具を追加's catalog opened again (data r3). One that
// comes while the phone's sheet is already full lies at the bottom, clear of the sheet's head, and the toasts' place
// comes back once it has gone; a dialog opened then takes it away (data4). この上に置く, この中に置く and a piece that
// fits keep their toasts and their times. The toast wraps inside the screen and inside its rounded background, on a PC
// and at 360 px (with the crowded note too). Rooms and a マイ家具 come from the seed.
async function tooBig() {
  const T0 = 1793368800000;
  const room = (name, width, depth, order) => ({ name, width, depth, height: 240, floor: 'oak', wall: '#e6e3dc', order,
    createdAt: T0 + order, updatedAt: T0 + order });
  const note = (r) => `。部屋（横幅${r.width}cm・奥行き${r.depth}cm）に収まらない大きさのため、壁からはみ出しています`;
  // One 90° turn (向き's +90° or −90°) fits it.
  const turnNote = (r) => `。この向きでは部屋（横幅${r.width}cm・奥行き${r.depth}cm）に収まらないため、壁からはみ出しています。90°回すと収まります`;
  const big = (name, r, n = note) => `「${name}」を追加しました${n(r)}`;
  const CROWDED = '。空いている場所がないため、ほかの家具と重ねて置いています';
  // How long a toast with the note stays: a second to notice it, then a tenth of a second a character (about 10
  // characters a second), at least the info toast's 3.2 s and at most 10 s.
  const readMs = (text) => Math.max(3200, Math.min(10000, 1000 + 100 * [...text].length));
  const sec = (page, title) => page.locator('.ed-furnview .ed-sec', { has: page.locator('.ed-sec-title', { hasText: title }) });
  const exactToast = (page, text) => until(page, (t) => window.__toastLog.includes(t), text, 5000);
  // Where the piece stands, its turn, and whether it fits its room as it is and turned 90°.
  const standing = (page, id) => page.evaluate((fid) => {
    const { getState, model } = window.__shimai;
    const s = getState();
    const f = s.furniture.find((x) => x.id === fid);
    const r = f && s.rooms.find((x) => x.id === f.roomId);
    return f && { type: f.type, name: f.name, x: f.x, z: f.z, rot: f.rotation, restsOn: f.restsOn ?? null, fits: model.fitsRoom(f, r),
      fitsTurned: model.fitsRoom({ ...f, rotation: (f.rotation + 90) % 360 }, r) };
  }, id);
  // Every toast as it stands once its entry animation is over (under load the checks can come later): its kind, inside
  // the screen, its lines, and every line inside the rounded background. And how long each toast stayed before it
  // began to leave (__toastLives): from the moment it was put on screen (the observer runs once the task that put it
  // there is done, so a little after its timer started) to its is-leaving.
  const watchToastFits = (page) => page.evaluate(() => {
    window.__toastFits = [];
    window.__toastLives = [];
    const measure = (n) => {
      const r = n.getBoundingClientRect();
      const span = n.querySelector('.toast-text');
      const rad = Math.min(parseFloat(getComputedStyle(n).borderTopLeftRadius) || 0, r.width / 2, r.height / 2);
      const inside = (x, y) => {
        const cx = Math.min(Math.max(x, r.left + rad), r.right - rad);
        const cy = Math.min(Math.max(y, r.top + rad), r.bottom - rad);
        return (x - cx) ** 2 + (y - cy) ** 2 <= rad ** 2 + 1;
      };
      const range = document.createRange();
      range.selectNodeContents(span);
      const lines = [...range.getClientRects()].filter((q) => q.width > 0);
      const out = lines.filter((q) => ![[q.left, q.top], [q.right, q.top], [q.left, q.bottom], [q.right, q.bottom]].every(([x, y]) => inside(x, y)));
      return {
        text: span?.textContent ?? '', kind: n.dataset.kind, vw: innerWidth, box: [r.left, r.top, r.width, r.height].map(Math.round),
        lines: new Set(lines.map((q) => Math.round(q.top))).size, out: out.map((q) => [q.left, q.top, q.right, q.bottom].map(Math.round)),
        onScreen: r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight,
      };
    };
    new MutationObserver((list) => {
      for (const m of list) {
        for (const n of m.addedNodes) {
          if (!n.classList?.contains('toast')) continue;
          n.__born = performance.now();
          requestAnimationFrame(() => Promise.all(n.getAnimations().map((a) => a.finished.catch(() => {})))
            .then(() => window.__toastFits.push(measure(n))));
        }
        const n = m.target;
        if (m.type === 'attributes' && n.__born != null && n.__life == null && n.classList.contains('is-leaving')) {
          n.__life = performance.now() - n.__born;
          window.__toastLives.push({ text: n.querySelector('.toast-text')?.textContent ?? '', ms: Math.round(n.__life) });
        }
      }
    }).observe(document.getElementById('toast-root'), { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
  });
  const toastFit = async (page, text) => ((await until(page, (t) => window.__toastFits.some((x) => x.text === t), text, 5000))
    ? page.evaluate((t) => window.__toastFits.find((x) => x.text === t), text) : null);
  const readable = (fit, minLines) => !!fit && fit.onScreen && fit.lines >= minLines && fit.out.length === 0;
  // Waits until the toast with this text begins to leave, and → how long it stayed (ms), or null. The caller toasts and
  // clicks nothing meanwhile: a fourth toast or a click on it would take it away early.
  const toastLife = async (page, text) => ((await until(page, (t) => window.__toastLives.some((x) => x.text === t), text, 16000))
    ? page.evaluate((t) => window.__toastLives.find((x) => x.text === t).ms, text) : null);
  // It stayed its reading time and no longer: 0.5 s is left for the observer's late start under load (the toast's own
  // 3.2 s is seconds short of every reading time checked here), 1 s for a late timer (one over 100 characters shows
  // the 10 s cap).
  const readLong = (ms, text) => ms != null && ms >= readMs(text) - 500 && ms <= readMs(text) + 1000;
  const lifeCheck = async (page, text, label) => {
    const ms = await toastLife(page, text);
    check(`${label} (${readMs(text) / 1000} s for ${[...text].length} characters)`, readLong(ms, text), { ms, want: readMs(text) });
  };
  // A toast without the note keeps its kind's time (success 2.6 s), give or take 0.5 s: as a long one, a 28-character
  // success toast would stay 3.8 s.
  const kindCheck = async (page, text, want, label) => {
    const ms = await toastLife(page, text);
    check(`${label} (${want / 1000} s)`, ms != null && Math.abs(ms - want) <= 500, { ms, want });
  };
  // The toast with this text is on screen and `act` runs. → { up: it was there just before, left: it began to leave
  // within 2 s, life: how long it had stayed (ms) }. Seconds short of its reading time: the act took it away.
  const leavesWith = async (page, text, act) => {
    const up = await page.evaluate((t) => [...document.querySelectorAll('#toast-root .toast:not(.is-leaving) .toast-text')]
      .some((n) => n.textContent === t), text);
    await act();
    const left = await until(page, (t) => window.__toastLives.some((x) => x.text === t), text, 2000);
    const life = left ? await page.evaluate((t) => window.__toastLives.find((x) => x.text === t).ms, text) : null;
    return { up, left, life, want: readMs(text) };
  };
  const tookAway = (r) => r.up && r.left && r.life < r.want - 1500;
  // The toast with this text is off the page (its leaving animation over).
  const toastGone = (page, text) => until(page, (t) => ![...document.querySelectorAll('#toast-root .toast-text')]
    .some((n) => n.textContent === t), text, 2000);
  // Nothing lies over the middle of the first visible match (a toast would): a tap there reaches it. null: none shown.
  const reachable = (page, sel) => page.evaluate((s) => {
    const n = [...document.querySelectorAll(s)].find((x) => x.getClientRects().length > 0 && !x.closest('[hidden]'));
    if (!n) return null;
    const r = n.getBoundingClientRect();
    const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return !!top && (top === n || n.contains(top));
  }, sel);
  // One real tap on the middle of the first visible match → whether `done` (run in the page on arg) holds within 1.5 s.
  const tapAt = async (page, sel, done, arg = null) => {
    const box = await page.locator(sel).filter({ visible: true }).first().boundingBox();
    if (!box) return false;
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
    return until(page, done, arg, 1500);
  };
  // Scrolls the phone sheet's content until the control sits on screen, the sheet left at its snap. → reachable.
  const inSheetView = (locator) => locator.evaluate((n) => {
    const scroller = n.closest('[data-sheet-scroll]') ?? n.closest('.editor-root');
    for (let i = 0; i < 3; i += 1) {
      const r = n.getBoundingClientRect();
      if (r.top >= 0 && r.bottom <= innerHeight - 16) break;
      if (scroller) scroller.scrollTop += r.bottom - (innerHeight - 80);
    }
    const r = n.getBoundingClientRect();
    const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return !!top && (top === n || n.contains(top));
  });
  const sheetAt = (page) => page.evaluate(() => window.__shimai.ui.debugInfo().sheet);
  // Where the toasts stand: the top of their column (#toast-root; empty, it keeps its place), and the box of the live
  // toast with this text once its entry animation is over, with the window's height. atEdge: its bottom `px` over the
  // window's bottom edge.
  const toastsTop = (page) => page.evaluate(() => Math.round(document.getElementById('toast-root').getBoundingClientRect().top));
  const toastBox = (page, text) => page.evaluate(async (t) => {
    const n = [...document.querySelectorAll('#toast-root .toast:not(.is-leaving)')]
      .find((x) => x.querySelector('.toast-text')?.textContent === t);
    if (!n) return null;
    await Promise.all(n.getAnimations().map((a) => a.finished.catch(() => {})));
    const r = n.getBoundingClientRect();
    return { top: Math.round(r.top), bottom: Math.round(r.bottom), vh: innerHeight };
  }, text);
  const atEdge = (b, px) => !!b && Math.abs(b.bottom - (b.vh - px)) <= 1;
  // One real tap on the middle of the live toast with this text (a tap takes a toast away).
  const tapToast = async (page, text) => {
    const box = await page.locator('#toast-root .toast:not(.is-leaving)')
      .filter({ has: page.locator('.toast-text', { hasText: text }) }).first().boundingBox();
    if (box) await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  };
  const DIALOG = '.modal-layer:not(.is-closing) .dialog-card';
  const toastShot = async (page, text, name) => {
    await mkdir(DIR, { recursive: true });
    const n = page.locator('.toast').filter({ has: page.locator('.toast-text', { hasText: text }) }).first();
    await n.screenshot({ path: path.join(DIR, `${name}.png`), timeout: 3000 }).catch(() => {});
    await page.screenshot({ path: path.join(DIR, `${name}-screen.png`) });
  };

  // 300 cm deep: three システムキッチン (65 cm deep) side by side still leave free floor for the カラーボックス. Turned
  // 90°, a システムキッチン (255 × 65) fits 240 × 300: each note says so.
  console.log('\n[toobig] desktop 1440×900, light, a 240×300 キッチン');
  {
    const kitchen = room('キッチン', 240, 300, 0);
    const app = await launchApp({ seed: { rooms: { 'r-k': kitchen }, furniture: {}, items: {} } });
    const { page } = app;
    try {
      check('the 3D view starts', await started(page));
      await editMode(page);
      await watchToasts(page);
      await watchToastFits(page);
      const k = await addPreset(page, 'systemkitchen');
      const kf = await standing(page, k);
      check('a システムキッチン (255 cm) is added to the 240 cm room, centred across it; turned 90°, it would fit',
        kf?.type === 'systemkitchen' && kf.x === 0 && !kf.fits && kf.fitsTurned && !kf.restsOn, kf);
      const kText = big(kf?.name, kitchen, turnNote);
      check('…its toast says this way round it sticks out through the walls, and a 90° turn fits it', await exactToast(page, kText),
        await toastLog(page));
      const kFit = await toastFit(page, kText);
      check('…an info toast that wraps inside the screen and its rounded background', readable(kFit, 2) && kFit.kind === 'info', kFit);
      await toastShot(page, kText, 'toobig-toast-desktop');
      const kAt = await toastBox(page, kText);
      check('…where a PC\'s toasts stand, as before: the stage\'s foot, 24 px over the window\'s edge', atEdge(kAt, 24), kAt);
      await lifeCheck(page, kText, '…and stays until it can be read');

      // マイ家具: a template that does not fit gets the same note.
      const save = page.locator('.ed-furnview [data-act="save-template"]');
      await save.click();
      check('the システムキッチン is saved to マイ家具', await until(page, () => window.__shimai.getState().templates.length === 1));
      const t = await page.evaluate(() => JSON.parse(JSON.stringify(window.__shimai.getState().templates[0])));
      const k2 = await addTemplate(page, t.id);
      const k2f = await standing(page, k2);
      check('…added from マイ家具, it does not fit either, until turned', k2f?.type === 'systemkitchen' && !k2f.fits && k2f.fitsTurned
        && !k2f.restsOn, k2f);
      check('…and its toast says the same', await exactToast(page, big(k2f?.name, kitchen, turnNote)), await toastLog(page));

      // 複製 of the first: the copy goes through the same free-floor search as an add and sticks out the same way; its
      // toast says so (it was a plain 複製しました, a success).
      await page.locator('.ed-furnview .ed-title-overlay').selectOption(k);
      check('the first システムキッチン opens again for 複製', await until(page, (fid) => window.__shimai.editor.debugInfo().furnitureId === fid, k));
      const ids = await page.evaluate(() => window.__shimai.getState().furniture.map((f) => f.id));
      await page.locator('.ed-furnview [data-act="duplicate"]').click();
      const copied = await until(page, (n) => window.__shimai.getState().furniture.length === n + 1, ids.length);
      const k3 = copied ? await page.evaluate(() => window.__shimai.getState().selection.furnitureId) : null;
      const k3f = k3 && !ids.includes(k3) ? await standing(page, k3) : null;
      check('複製 puts the copy on the free floor beside them, through the walls too', k3f?.type === 'systemkitchen' && k3f.x === 0
        && !k3f.fits && k3f.fitsTurned && !k3f.restsOn && k3f.z !== kf?.z && k3f.z !== k2f?.z, k3f);
      const dText = `複製しました${turnNote(kitchen)}`;
      check('…its toast says this way round it sticks out, and a 90° turn fits it', await exactToast(page, dText), await toastLog(page));
      const dFit = await toastFit(page, dText);
      check('…an info toast inside the screen and its rounded background', readable(dFit, 2) && dFit.kind === 'info', dFit);
      await lifeCheck(page, dText, '…that stays until it can be read');

      // この上に置く on the kitchen that sticks out: today's toast, for today's 2.6 s.
      await page.locator('.ed-furnview .ed-title-overlay').selectOption(k);
      check('the first システムキッチン opens again', await until(page, (fid) => window.__shimai.editor.debugInfo().furnitureId === fid, k));
      await sec(page, 'この上に置く').locator('.ed-preset[data-preset="lidbox"]').click();
      const lid = await until(page, () => {
        const s = window.__shimai.getState();
        return s.furniture.find((x) => x.id === s.selection.furnitureId)?.type === 'lidbox';
      });
      const lidF = lid ? await standing(page, await page.evaluate(() => window.__shimai.getState().selection.furnitureId)) : null;
      check('この上に置く puts a ふた付きの箱 on it', lidF?.restsOn === k, lidF);
      const lidText = `「${lidF?.name}」を「${kf?.name}」の上に追加しました`;
      check('…with today\'s toast', await exactToast(page, lidText), await toastLog(page));
      await kindCheck(page, lidText, 2600, '…a success toast that keeps its time');

      // A piece that fits: today's toast, a success, for today's 2.6 s.
      const c = await addPreset(page, 'colorbox');
      const cf = await standing(page, c);
      check('a カラーボックス fits beside them', cf?.fits && !cf.restsOn, cf);
      const cText = `「${cf?.name}」を追加しました`;
      check('…with today\'s toast', await exactToast(page, cText), await toastLog(page));
      check('…a success', (await toastFit(page, cText))?.kind === 'success');
      await kindCheck(page, cText, 2600, '…that keeps its time');
      check('no other toast carries the note', (await toastLog(page)).filter((x) => x.includes('はみ出しています')).length === 3,
        await toastLog(page));
    } catch (err) {
      check('toobig desktop ran to the end', false, String(err.stack || err));
      await shot(page, 'toobig-desktop-stopped');
    }
    cleanRun(app, 'toobig desktop');
    await app.close();
  }

  // Neither the beds nor the システムキッチン fit 180 × 160 either way round: the note blames their size. A マイ家具 with a
  // long name (seeded) makes a note toast of over 100 characters, which stays 10 s and no longer. While a note toast is
  // up and the sheet is up full, the toasts lie at the bottom (data4), and their place comes back once it has gone.
  console.log('\n[toobig] phone 360×780, light, a 180×160 洗面所');
  {
    const wash = room('洗面所', 180, 160, 0);
    const LONG = '実家から持ってきたステンレス天板のシステムキッチン（食洗機つき）';
    const templates = { 't-long': { ...templateFromFurniture(createFurniture('systemkitchen')), name: LONG, createdAt: T0, updatedAt: T0 } };
    const app = await launchApp({ mobile: true, viewport: { width: 360, height: 780 }, seed: { rooms: { 'r-w': wash }, furniture: {}, items: {}, templates } });
    const { page } = app;
    try {
      check('the 3D view starts', await started(page));
      check('edit mode opens the editor', await editMode(page, { mobile: true }));
      await watchToasts(page);
      await watchToastFits(page);
      const place = await toastsTop(page); // the toasts' place: under the top bar
      const b = await addPreset(page, 'slatbed', { mobile: true });
      const bf = await standing(page, b);
      check('an older すのこベッド (196 cm) is added to the 180 cm room, centred across it; turned, it would not fit either',
        bf?.type === 'slatbed' && bf.x === 0 && !bf.fits && !bf.fitsTurned, bf);
      const bText = big(bf?.name, wash);
      check('…its toast says it sticks out through the walls', await exactToast(page, bText), await toastLog(page));
      const bFit = await toastFit(page, bText);
      check('…wrapping inside 360 px and its rounded background', readable(bFit, 3) && bFit.kind === 'info', bFit);
      await toastShot(page, bText, 'toobig-toast-phone');
      await lifeCheck(page, bText, '…and stays until it can be read');

      // この中に置く into the bed's ベッド下: today's toast.
      await page.evaluate(() => window.__shimai.ui.setSheet('full'));
      await settle(page, 300);
      const inside = sec(page, 'この中に置く');
      await inside.getByLabel('段', { exact: true }).selectOption({ label: 'ベッド下' });
      await tapPhone(page, inside.locator('.ed-preset[data-preset="drawercase"]'));
      const box = await until(page, () => {
        const s = window.__shimai.getState();
        return s.furniture.find((x) => x.id === s.selection.furnitureId)?.type === 'drawercase';
      });
      const boxF = box ? await standing(page, await page.evaluate(() => window.__shimai.getState().selection.furnitureId)) : null;
      check('この中に置く puts a 引き出しケース under the bed', boxF?.restsOn === b, boxF);
      check('…with today\'s toast', await exactToast(page, `「${boxF?.name}」を「${bf?.name}」の「ベッド下」に追加しました`), await toastLog(page));

      // No free floor left: both notes, still inside 360 px. The sheet was pulled up full before this toast came: it
      // lies at the bottom, over the sheet's content (which scrolls), and the sheet's head takes the first tap. A tap on
      // the handle lowers the sheet, and the note goes back to the toasts' place for the rest of its time.
      const k = await addPreset(page, 'systemkitchen', { mobile: true });
      const kf = await standing(page, k);
      check('a システムキッチン does not fit either way round, and finds no free floor', kf?.type === 'systemkitchen' && !kf.fits
        && !kf.fitsTurned, kf);
      const kText = big(kf?.name, wash) + CROWDED;
      check('…its toast gives both notes', await exactToast(page, kText), await toastLog(page));
      const kFit = await toastFit(page, kText);
      check('…wrapping inside 360 px and its rounded background', readable(kFit, 4) && kFit.kind === 'info', kFit);
      await toastShot(page, kText, 'toobig-toast-phone-crowded');
      check('…the sheet full before it came', await sheetAt(page) === 'full');
      const kLow = await toastBox(page, kText);
      check('…it lies at the bottom, 16 px over the screen\'s edge', atEdge(kLow, 16), kLow);
      const head = { handle: await reachable(page, '.sheet-handle'), back: await reachable(page, '.ed-back'),
        camera: await reachable(page, '.ed-cam'), name: await reachable(page, '.ed-furnview .ed-titlebox') };
      check('…the sheet\'s head is free: its handle, the back and camera buttons, the piece\'s name', Object.values(head).every(Boolean), head);
      check('…a real tap on the handle lowers the sheet', await tapAt(page, '.sheet-handle', () => window.__shimai.ui.debugInfo().sheet === 'half'));
      const kBack = await toastBox(page, kText);
      check('…and the note, still up, goes back to the toasts\' place', kBack?.top === place, { kBack, place });
      await lifeCheck(page, kText, '…and stays until it can be read, 10 s at most');

      // Over 100 characters: 10 s, not more. The sheet up full again (no note up to take away): this one lies at the
      // bottom for all its time, and once it has gone the toasts are back in their place.
      await page.evaluate(() => window.__shimai.ui.setSheet('full'));
      await settle(page, 300);
      const lt = await addTemplate(page, 't-long', { mobile: true });
      const ltf = await standing(page, lt);
      check('a マイ家具 with a long name does not fit either', ltf?.name === LONG && !ltf.fits && !ltf.fitsTurned, ltf);
      const ltText = big(LONG, wash) + CROWDED;
      check('…its toast gives both notes', await exactToast(page, ltText), await toastLog(page));
      const ltFit = await toastFit(page, ltText);
      check('…wrapping inside 360 px and its rounded background', readable(ltFit, 5) && ltFit.kind === 'info', ltFit);
      const ltLow = await toastBox(page, ltText);
      check('…lying at the bottom, the sheet full', atEdge(ltLow, 16) && await sheetAt(page) === 'full', ltLow);
      await lifeCheck(page, ltText, '…and stays 10 s, no longer');
      await toastGone(page, ltText);
      check('…then the toasts are back in their place', await toastsTop(page) === place, { top: await toastsTop(page), place });

      // 複製 of it, the sheet still full: the same note, at the bottom. A tap on it takes it away, and the toasts are
      // back in their place.
      const n = await page.evaluate(() => window.__shimai.getState().furniture.length);
      await page.locator('.ed-furnview [data-act="duplicate"]').filter({ visible: true }).first().tap();
      const dText = `複製しました${note(wash)}${CROWDED}`;
      check('複製 of it with the sheet full: the copy and its note', await until(page, (c) => window.__shimai.getState().furniture.length === c + 1, n)
        && await exactToast(page, dText), await toastLog(page));
      const dLow = await toastBox(page, dText);
      check('…lying at the bottom', atEdge(dLow, 16), dLow);
      const tapped = await leavesWith(page, dText, () => tapToast(page, dText));
      check('…a tap on it takes it away', tookAway(tapped), tapped);
      await toastGone(page, dText);
      check('…and the toasts are back in their place', await toastsTop(page) === place, { top: await toastsTop(page), place });

      // A ベッド, the sheet still full: its note lies at the bottom, where the phone's dialogs rise. 削除 opens one, and
      // the note goes at once (the user has moved on): the dialog's buttons take the first tap. やめる keeps the ベッド.
      const bed = await addPreset(page, 'bed', { mobile: true });
      const bedF = await standing(page, bed);
      const bedText = big(bedF?.name, wash) + CROWDED;
      check('a ベッド does not fit either; its note', bedF?.type === 'bed' && !bedF.fits && await exactToast(page, bedText), { bedF, log: await toastLog(page) });
      const bedLow = await toastBox(page, bedText);
      check('…lying at the bottom, the sheet full', atEdge(bedLow, 16) && await sheetAt(page) === 'full', bedLow);
      const asked = await leavesWith(page, bedText, () => tapAt(page, '.ed-furnview [data-act="delete"]', (sel) => !!document.querySelector(sel), DIALOG));
      check('削除 opens its dialog, and the note goes at once', tookAway(asked) && await page.locator(DIALOG).count() === 1, asked);
      await toastGone(page, bedText);
      const buttons = { cancel: await reachable(page, `${DIALOG} .btn-secondary`), remove: await reachable(page, `${DIALOG} .btn-danger`) };
      check('…the dialog\'s buttons are free', buttons.cancel && buttons.remove, buttons);
      check('…やめる closes it at the first tap, and the ベッド stays', await tapAt(page, `${DIALOG} .btn-secondary`,
        (sel) => !document.querySelector(sel), DIALOG) && !!await standing(page, bed));
      check('…the toasts are back in their place', await toastsTop(page) === place, { top: await toastsTop(page), place });
    } catch (err) {
      check('toobig phone ran to the end', false, String(err.stack || err));
      await shot(page, 'toobig-phone-stopped');
    }
    cleanRun(app, 'toobig phone');
    await app.close();
  }

  // A 3畳 bedroom entered as 180 × 270: a bed or a システムキッチン fits it only turned 90°, and each note says so. A note
  // toast stays its reading time unless the user moves on, and then it goes at once and the first tap works: the piece
  // turned so that it fits (the note no longer holds), the sheet pulled up full (its head, with the back and camera
  // buttons, lies under the toasts), 家具を追加's catalog opened again (its search field and chips lie under them).
  console.log('\n[toobig] phone 360×780, light, a 180×270 寝室');
  {
    const bedroom = room('寝室', 180, 270, 0);
    const app = await launchApp({ mobile: true, viewport: { width: 360, height: 780 }, seed: { rooms: { 'r-b': bedroom }, furniture: {}, items: {} } });
    const { page } = app;
    try {
      check('the 3D view starts', await started(page));
      check('edit mode opens the editor', await editMode(page, { mobile: true }));
      await watchToasts(page);
      await watchToastFits(page);
      const b = await addPreset(page, 'slatbed', { mobile: true });
      const bf = await standing(page, b);
      check('a すのこベッド (196 cm) is added across the 180 cm room; turned 90°, it would fit', bf?.type === 'slatbed' && bf.x === 0
        && !bf.fits && bf.fitsTurned, bf);
      const bText = big(bf?.name, bedroom, turnNote);
      check('…its toast says this way round it sticks out through the walls, and a 90° turn fits it', await exactToast(page, bText),
        await toastLog(page));
      const bFit = await toastFit(page, bText);
      check('…wrapping inside 360 px and its rounded background', readable(bFit, 3) && bFit.kind === 'info', bFit);
      await toastShot(page, bText, 'toobig-toast-phone-turn');

      // +90° in 向き, the sheet left at half: the bed fits, and its note goes at once.
      const plus = page.locator('.ed-furnview [data-act="rot-plus"]').filter({ visible: true }).first();
      check('+90° can be tapped with the sheet at half', await inSheetView(plus) && await sheetAt(page) === 'half');
      const turned = await leavesWith(page, bText, () => tapAt(page, '.ed-furnview [data-act="rot-plus"]',
        (fid) => window.__shimai.getState().furniture.find((x) => x.id === fid)?.rotation === 90, b));
      const bt = await standing(page, b);
      check('+90° turns the bed, and it fits', bt?.rot === 90 && bt.fits, bt);
      check('…its note goes at once', tookAway(turned) && await sheetAt(page) === 'half', turned);
      check('…and nothing else is said', (await toastLog(page)).at(-1) === bText, await toastLog(page));

      // A システムキッチン beside it (no free floor left): pulling the sheet up full takes its note away, and the back
      // and camera buttons in the sheet's head take the first tap.
      const k = await addPreset(page, 'systemkitchen', { mobile: true });
      const kf = await standing(page, k);
      check('a システムキッチン is added across the room; turned, it would fit', kf?.type === 'systemkitchen' && !kf.fits && kf.fitsTurned, kf);
      const kText = big(kf?.name, bedroom, turnNote) + CROWDED;
      check('…its toast says so, with the crowded note', await exactToast(page, kText), await toastLog(page));
      check('…the sheet at half', await sheetAt(page) === 'half');
      const pulled = await leavesWith(page, kText, () => page.locator('.sheet-handle').tap());
      check('pulling the sheet up full takes the note away at once', tookAway(pulled) && await sheetAt(page) === 'full', pulled);
      await toastGone(page, kText);
      await settle(page, 200);
      const head = { back: await reachable(page, '.ed-back'), camera: await reachable(page, '.ed-cam') };
      check('…the back and camera buttons in the sheet\'s head are free', head.back && head.camera, head);
      check('…and the first tap on the back button goes back', await tapAt(page, '.ed-back', () => window.__shimai.editor.debugInfo().view === 'room'));

      // A ベッド (no free floor either), the sheet at half again: back in the room view, opening 家具を追加's catalog
      // takes its note away, and the catalog's search field and chips take the first tap.
      await page.locator('.sheet-handle').tap();
      check('the sheet goes back to half', await until(page, () => window.__shimai.ui.debugInfo().sheet === 'half'));
      await settle(page, 200);
      const b2 = await addPreset(page, 'bed', { mobile: true });
      const b2f = await standing(page, b2);
      const b2Text = big(b2f?.name, bedroom, turnNote) + CROWDED;
      check('a ベッド is added across the room, with the same note', b2f?.type === 'bed' && !b2f.fits && b2f.fitsTurned
        && await exactToast(page, b2Text), { b2f, log: await toastLog(page) });
      await toRoomView(page, { mobile: true });
      const reopened = await leavesWith(page, b2Text, () => openCatalog(page, 'all', { mobile: true }));
      check('opening 家具を追加\'s catalog takes the note away at once', tookAway(reopened), reopened);
      await toastGone(page, b2Text);
      await settle(page, 200);
      const tools = { search: await reachable(page, `${CATALOG} .ed-cat-input`), chip: await reachable(page, `${CATALOG} .ed-cat-chip`) };
      check('…the search field and the chips are free', tools.search && tools.chip, tools);
      check('…and the first tap on the search field takes the focus', await tapAt(page, `${CATALOG} .ed-cat-input`,
        (sel) => !!document.activeElement?.matches?.(`${sel} .ed-cat-input`), CATALOG));
      await shot(page, 'toobig-phone-catalog-again');
      await closeCatalog(page, { mobile: true });
    } catch (err) {
      check('toobig phone (寝室) ran to the end', false, String(err.stack || err));
      await shot(page, 'toobig-phone-turn-stopped');
    }
    cleanRun(app, 'toobig phone (寝室)');
    await app.close();
  }
}

const SCENARIOS = { sections, search, all: allPresets, parts: deskParts, bedparts: bedParts, wall: wallPieces, mine, phone, dark,
  toobig: tooBig };
const ALIASES = { all24: 'all' }; // its old name
const args = process.argv.slice(2);
const slice = args.map((a) => /^part=(\d+)\/(\d+)$/.exec(a)).find(Boolean);
const PART = slice ? { i: Number(slice[1]), n: Number(slice[2]) } : null;   // "all": one slice of the presets
const wanted = [...new Set(args.filter((a) => !a.startsWith('part=')).map((n) => ALIASES[n] ?? n))];
const names = wanted.length ? wanted : Object.keys(SCENARIOS);
for (const name of names) {
  if (!SCENARIOS[name]) {
    console.log(`unknown scenario: ${name} (${Object.keys(SCENARIOS).join(', ')})`);
    process.exit(2);
  }
}
const t0 = Date.now();
for (const name of names) await SCENARIOS[name]();
console.log(`\n${failures ? `${failures} FAILED` : 'all ok'} (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
process.exit(failures ? 1 : 0);
