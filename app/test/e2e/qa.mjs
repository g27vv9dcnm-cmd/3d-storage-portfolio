// Integrator QA pass for v2 (SPEC §13): the cross-module checks, done with real clicks and taps through the catalog,
// the 3D view, the front views, the item form, the search and the 部品 controls, plus the QA screenshot set in
// test/out/qa/ (3d/, 3d-dark/, thumbs/, ui/; the list is printed at the end). Exit code 1 on any failure.
//   node test/e2e/qa.mjs                  every section
//   node test/e2e/qa.mjs desks mine       only the named sections (SECTIONS at the end of this file)
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import * as model from '../../js/model.js';
import { launchApp, loadSample, sleep, OUT_DIR } from '../browser.mjs';
import { CATALOG, openCatalog, closeCatalog, searchCatalog, addPreset, addTemplate, toRoomView } from './catalog-lib.mjs';

const QA = path.join(OUT_DIR, 'qa');
const T0 = 1793368800000;
const files = [];
let failures = 0;
let checks = 0;

function check(label, ok, detail) {
  checks += 1;
  if (ok) console.log(`  ✓ ${label}`);
  else {
    failures += 1;
    console.log(`  ✗ ${label}${detail === undefined ? '' : `  → ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`}`);
  }
  return !!ok;
}

const until = (page, fn, arg, timeout = 6000) =>
  page.waitForFunction(fn, arg, { timeout, polling: 50 }).then(() => true, () => false);

// ------------------------------------------------------------------------------------------ seeds

const roomDoc = (name, width, depth, i = 0) =>
  ({ name, width, depth, height: 240, floor: 'oak', wall: '#e6e3dc', order: i, createdAt: T0 + i, updatedAt: T0 + i });

function placed(f, roomId, at, i) {
  Object.assign(f, { roomId, x: at.x, z: at.z, rotation: at.r ?? 0, createdAt: T0 + 10 + i, updatedAt: T0 + 10 + i });
  const errors = model.validateFurniture(f);
  if (errors.length) throw new Error(`${f.type}: ${errors.join(' / ')}`);
  return f;
}

// A desk from a preset with model.applyDeskPart changes applied, as the editor would write them.
function deskWith(type, changes, name = null) {
  let f = model.createFurniture(type);
  for (const change of changes) {
    const res = model.applyDeskPart(f, change);
    if (!res.patch) throw new Error(`${type} ${JSON.stringify(change)}: ${res.errors?.join(' / ')}`);
    f = { ...f, ...res.patch };
  }
  if (name) f.name = name;
  return f;
}

const cellByLabel = (f, label) => model.storageCells(f).find((c) => model.cellLabel(f, c.id) === label)?.id ?? null;

function things(furniture, list) {
  const items = {};
  list.forEach(([fid, label, name], i) => {
    const f = furniture[fid];
    const cellId = cellByLabel(f, label);
    if (!cellId) throw new Error(`no cell ${label} in ${fid}`);
    items[`qi-${fid}-${i}`] = { roomId: f.roomId, furnitureId: fid, cellId, name, note: '', photo: null, createdAt: T0 + 100 + i, updatedAt: T0 + 100 + i };
  });
  return items;
}

const emptySeed = () => ({ rooms: { 'r-qa': roomDoc('QAの部屋', 520, 440) }, furniture: {}, items: {} });

// A room of the new kinds of furniture along its walls (fronts toward the middle).
const ROOM_PIECES = [
  ['q-loft', 'loftbed', { x: -170, z: -177.5 }],
  ['q-study', 'studydesk', { x: -10, z: -200 }],
  ['q-wall', 'wallunit', { x: 115, z: -210 }],
  ['q-steel', 'steelrack', { x: 230, z: -207.5 }],
  ['q-chestbed', 'chestbed', { x: -230, z: 60, r: 90 }],
  ['q-hanger', 'hangerrack', { x: 255, z: 0, r: 270 }],
  ['q-ldesk', 'ldesk', { x: 230, z: 150, r: 270 }],
  ['q-case', 'drawercase', { x: 262.5, z: -80, r: 270 }],
  ['q-lid', 'lidbox', { x: 265, z: -120, r: 270 }],
  ['q-basket', 'basket', { x: 266.5, z: -160, r: 270 }],
];
const ROOM_THINGS = [
  ['q-hanger', '下の棚', 'スニーカー'], ['q-basket', 'かごの中', '毛糸'], ['q-case', '1段目', 'ヘアゴム'],
  ['q-study', 'センター引き出し', '定規'], ['q-loft', 'ベッド下', 'スーツケース'], ['q-steel', '3段目', '工具箱'],
  ['q-chestbed', '1段目・左', '冬の掛け布団'], ['q-ldesk', 'L字側・1段目', 'プリンター用紙'], ['q-wall', '2段目・左', 'アルバム'],
];

function roomSeed() {
  const furniture = {};
  ROOM_PIECES.forEach(([id, type, at], i) => { furniture[id] = placed(model.createFurniture(type), 'r-qa', at, i); });
  return { rooms: { 'r-qa': roomDoc('新しい家具の部屋', 560, 460) }, furniture, items: things(furniture, ROOM_THINGS) };
}

// A legacy desk grid that cannot become parts (rows of 2 and 3 cells): 段と仕切り only.
function fixedDesk() {
  const row = (h, cells) => ({ h, cells: cells.map(([id, kind, w = 1]) => ({ id, kind, w })) });
  return {
    type: 'desk', name: '手作りの机', width: 120, depth: 60, height: 72, color: '#9a7b5f',
    layout: { rows: [row(0.3, [['fx1', 'drawer', 2], ['fx2', 'drawer']]), row(0.7, [['fxv', 'void'], ['fx3', 'shelf'], ['fx4', 'drawer']])] },
  };
}

async function sampleDesk() {
  const { furniture } = await loadSample();
  const { roomId, x, z, rotation, sample, createdAt, updatedAt, ...rest } = furniture['f-desk'];
  return JSON.parse(JSON.stringify(rest));
}

async function partsSeed() {
  const furniture = {
    'p-katasode': placed(model.createFurniture('desk'), 'r-qa', { x: -220, z: -220 }, 0),
    'p-study': placed(model.createFurniture('studydesk'), 'r-qa', { x: -40, z: -220 }, 1),
    'p-ldesk': placed(model.createFurniture('ldesk'), 'r-qa', { x: 180, z: -200 }, 2),
    'p-fixed': placed(fixedDesk(), 'r-qa', { x: -200, z: 120 }, 3),
    'p-legacy': placed(await sampleDesk(), 'r-qa', { x: 120, z: 150 }, 4),
  };
  const items = things(furniture, [
    ['p-study', 'センター引き出し', '定規'], ['p-study', 'ワゴン・1段目', '電卓'], ['p-study', '上棚・左', '図鑑'],
    ['p-katasode', '右袖・1段目', 'はさみ'], ['p-ldesk', 'L字側・1段目', '用紙'], ['p-legacy', '袖・2段目', 'のり'],
  ]);
  return { rooms: { 'r-qa': roomDoc('机の部屋', 700, 500) }, furniture, items };
}

// Desk part variants (SPEC §13.3), one room each so every shot shows that desk alone.
async function desksSeed() {
  const variants = [
    ['hutch', deskWith('desk', [{ part: 'hutch', on: true }], '片袖デスク＋上棚')],
    ['wagon-left', deskWith('flatdesk', [{ part: 'wagon', side: 'left' }], '平机＋ワゴン左')],
    ['wagon-right', deskWith('flatdesk', [{ part: 'wagon', side: 'right' }], '平机＋ワゴン右')],
    ['rack-left', deskWith('flatdesk', [{ part: 'rack', side: 'left' }], '平机＋ラック左')],
    ['rack-right', deskWith('flatdesk', [{ part: 'rack', side: 'right' }], '平机＋ラック右')],
    ['wing-left', deskWith('desk', [{ part: 'wing', side: 'left' }], '片袖デスク＋L字左')],
    ['wing-right', deskWith('flatdesk', [{ part: 'wing', side: 'right' }], '平机＋L字右')],
    ['mirror', deskWith('studydesk', [{ part: 'mirror' }], '学習机（左右入れ替え）')],
    ['pedestal-shelf', deskWith('desk', [{ part: 'pedestal', side: 'right', kind: 'shelf' }], '片袖デスク（袖が棚）')],
    ['pedestal-door', deskWith('desk', [{ part: 'pedestal', side: 'right', kind: 'door' }], '片袖デスク（袖が扉）')],
    ['legacy', { ...(await sampleDesk()), name: 'サンプルのデスク（旧）' }],
  ];
  const rooms = {};
  const furniture = {};
  variants.forEach(([key, f], i) => {
    const roomId = `r-${key}`;
    rooms[roomId] = roomDoc(`机 ${key}`, 360, 300, i);
    furniture[`d-${key}`] = placed(f, roomId, { x: 0, z: -150 + f.depth / 2 }, i);
  });
  return { seed: { rooms, furniture, items: {} }, keys: variants.map(([key]) => key) };
}

// ------------------------------------------------------------------------------------------ helpers

async function settle(page, ms = 300) {
  await page.evaluate(async () => {
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const running = document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations !== Infinity);
    await Promise.race([Promise.all(running.map((a) => a.finished.catch(() => {}))), new Promise((r) => setTimeout(r, 2500))]);
  });
  await sleep(ms);
}

async function sceneIdle(page, timeout = 15000) {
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

async function shot(page, rel) {
  await settle(page);
  await sceneIdle(page);
  const file = path.join(QA, `${rel}.png`);
  await mkdir(path.dirname(file), { recursive: true });
  await page.screenshot({ path: file });
  files.push(rel);
}

async function shotOf(locator, rel) {
  await settle(locator.page());
  const file = path.join(QA, `${rel}.png`);
  await mkdir(path.dirname(file), { recursive: true });
  await locator.scrollIntoViewIfNeeded();
  await locator.screenshot({ path: file });
  files.push(rel);
}

// The 3D view started and at rest, with the picture renderer's shaders compiled (see catalog.mjs: started).
async function started(page) {
  await until(page, () => window.__shimai.getState().sceneStatus !== 'loading', null, 30000);
  await until(page, () => window.__shimai.scene?.debugInfo?.().warmed, null, 40000);
  await sceneIdle(page);
  await page.evaluate(() => window.__shimai.actions.furnitureThumbnail(window.__shimai.model.createFurniture('desk'), { size: 64 }));
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  return page.evaluate(() => window.__shimai.getState().sceneStatus === 'ready');
}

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
const toastSeen = (page, text, timeout = 5000) => until(page, (t) => window.__toastLog.some((x) => x.includes(t)), text, timeout);
const toastLog = (page) => page.evaluate(() => [...window.__toastLog]);

const DIALOG = '.modal-layer:not(.is-closing) .dialog-card';
async function dialog(page, timeout = 5000) {
  if (!await until(page, (sel) => !!document.querySelector(sel), DIALOG, timeout)) return null;
  return page.evaluate((sel) => {
    const cards = document.querySelectorAll(sel);
    const d = cards[cards.length - 1];
    return {
      title: d?.querySelector('.dialog-title')?.textContent ?? '',
      text: d?.querySelector('.dialog-text')?.textContent ?? '',
      buttons: [...(d?.querySelectorAll('button') ?? [])].map((b) => b.textContent.trim()),
    };
  }, DIALOG);
}
async function answer(page, label, mobile = false) {
  const b = page.locator(DIALOG).last().getByRole('button', { name: label, exact: true });
  if (mobile) await b.tap();
  else await b.click();
  return until(page, (sel) => !document.querySelector(sel), DIALOG, 5000);
}

async function editMode(page, mobile = false) {
  if (await page.evaluate(() => window.__shimai.getState().mode !== 'edit')) {
    const b = page.locator('.mode-btn[data-mode="edit"]');
    if (mobile) await b.tap();
    else await b.click();
  }
  return until(page, () => window.__shimai.getState().mode === 'edit' && window.__shimai.editor?.debugInfo?.().editing);
}

async function viewMode(page, mobile = false) {
  const b = page.locator('.mode-btn[data-mode="view"]');
  if (mobile) await b.tap();
  else await b.click();
  return until(page, () => window.__shimai.getState().mode === 'view');
}

const act = (page, name, ...args) => page.evaluate(([n, a]) => window.__shimai.actions[n](...a), [name, args]);
const st = (page) => page.evaluate(() => {
  const s = window.__shimai.getState();
  return { selection: { ...s.selection }, mode: s.mode, query: s.query };
});
const pieceOf = (page, id) => page.evaluate((fid) => {
  const f = window.__shimai.getState().furniture.find((x) => x.id === fid);
  return f ? JSON.parse(JSON.stringify(f)) : null;
}, id);
const summaryOf = (page, id) => page.evaluate((fid) => {
  const { getState, model: m } = window.__shimai;
  const f = getState().furniture.find((x) => x.id === fid);
  return f ? JSON.parse(JSON.stringify(m.deskSummary(f))) : null;
}, id);
const cellsOf = (page, id) => page.evaluate((fid) => {
  const { getState, model: m } = window.__shimai;
  const f = getState().furniture.find((x) => x.id === fid);
  return f ? m.storageCells(f).map((c) => ({ id: c.id, kind: c.kind, label: m.cellLabel(f, c.id), part: c.part ?? 'main' })) : [];
}, id);
// Where a thing is now: { furnitureId, cellId } with nulls for 場所が未設定.
const placeOf = (page, itemId) => page.evaluate((iid) => {
  const { getState, model: m } = window.__shimai;
  const s = getState();
  const item = s.items.find((i) => i.id === iid);
  if (!item) return null;
  const f = s.furniture.find((x) => x.id === item.furnitureId);
  const cell = f ? m.findCell(f, item.cellId) : null;
  return { furnitureId: f ? f.id : null, cellId: cell && cell.kind !== 'void' ? cell.id : null, orphan: m.isOrphan(item, new Map(s.furniture.map((x) => [x.id, x]))) };
}, itemId);
const itemByName = (page, name) => page.evaluate((n) => window.__shimai.getState().items.find((i) => i.name === n)?.id ?? null, name);

async function focusPiece(page, id) {
  await act(page, 'selectFurniture', id);
  const ok = await until(page, (fid) => window.__shimai.scene.debugInfo().focusedId === fid, id, 12000);
  await sceneIdle(page);
  return ok;
}

// A real tap / click on a cell's front in the 3D view (at scene.debugScreenPoint), '' when it was made.
async function tap3d(page, fid, cellId, mobile) {
  await sceneIdle(page);
  const pt = await page.evaluate(([f, c]) => window.__shimai.scene?.debugScreenPoint?.(f, c) ?? null, [fid, cellId]);
  if (!pt) return 'no point on screen';
  const hit = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.tagName ?? 'nothing', pt);
  if (hit !== 'CANVAS') return `the tap would land on ${hit}`;
  if (mobile) await page.touchscreen.tap(pt.x, pt.y);
  else await page.mouse.click(pt.x, pt.y);
  return '';
}

// A control on the phone: pulls the sheet up while the control is below its visible part (see catalog.mjs: tapPhone).
async function tapPhone(page, locator) {
  const target = locator.filter({ visible: true }).first();
  await target.waitFor({ state: 'visible', timeout: 8000 });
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

function cleanRun(app, label) {
  check(`${label}: no console errors`, app.consoleErrors.length === 0, app.consoleErrors.slice(0, 5).map((e) => e.slice(0, 300)));
  check(`${label}: no requests to other hosts`, app.blockedRequests.length === 0, app.blockedRequests);
}

// The page, and every box that could scroll sideways (a vertical scroller can too), except the catalog's chip strip
// on the phone, which is meant to.
const noSideScroll = (page) => page.evaluate(() => {
  const doc = document.scrollingElement;
  const wide = [...document.querySelectorAll('body *')].filter((n) => {
    if (!n.getClientRects().length || n.matches('.ed-cat-chips')) return false;
    const ox = getComputedStyle(n).overflowX;
    return (ox === 'auto' || ox === 'scroll') && n.scrollWidth > n.clientWidth + 1;
  }).map((n) => String(n.className).split(' ')[0] || n.tagName);
  return { page: doc.scrollWidth - doc.clientWidth, wide };
});

// The catalog's own picture of a card (a PNG data URL) once it has one.
async function cardPicture(page, key, timeout = 40000) {
  const card = page.locator(`${CATALOG} .ed-cat-item`).filter({ has: page.locator(`.ed-preset[data-preset="${key}"], .ed-preset[data-template="${key}"]`) });
  await card.scrollIntoViewIfNeeded().catch(() => {});
  const ok = await until(page, ([sel, k]) => {
    const b = document.querySelector(`${sel} .ed-preset[data-preset="${k}"], ${sel} .ed-preset[data-template="${k}"]`);
    return !!b?.closest('.ed-cat-item')?.classList.contains('has-pic');
  }, [CATALOG, key], timeout);
  if (!ok) return null;
  return page.evaluate(([sel, k]) => {
    const b = document.querySelector(`${sel} .ed-preset[data-preset="${k}"], ${sel} .ed-preset[data-template="${k}"]`);
    return b?.closest('.ed-cat-item')?.querySelector('img.ed-cat-img')?.getAttribute('src') ?? null;
  }, [CATALOG, key]);
}

async function savePng(dataUrl, rel) {
  const m = /^data:image\/png;base64,(.+)$/.exec(dataUrl ?? '');
  if (!m) return false;
  const file = path.join(QA, `${rel}.png`);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, Buffer.from(m[1], 'base64'));
  files.push(rel);
  return true;
}

// ------------------------------------------------------------------------------------------ sections

// Desktop, light: 家具を追加, the catalog (pictures for all 24, the empty search), then every preset added through the
// catalog and shown focused in the 3D view (3d/<key>.png), one at a time in an empty room.
async function desktop() {
  console.log('\n[desktop] 1440×900, light: the catalog and all 24 presets');
  const app = await launchApp({ seed: emptySeed() });
  const { page } = app;
  try {
    check('the 3D view starts', await started(page));
    check('edit mode', await editMode(page));
    await watchToasts(page);
    await shotOf(page.locator('.ed-roomview .ed-sec').filter({ has: page.locator('.ed-cats') }), 'ui/room-add-section');
    await openCatalog(page, 'all');
    check('pictures arrive in the catalog', await until(page, (sel) => document.querySelectorAll(`${sel} .ed-cat-item.has-pic`).length >= 4, CATALOG, 40000));
    await shot(page, 'ui/catalog-desktop-light');
    for (const key of model.PRESET_KEYS) {
      const url = await cardPicture(page, key);
      check(`catalog picture: ${key}`, !!url && await savePng(url, `thumbs/${key}`), url?.slice(0, 40));
    }
    await page.locator(`${CATALOG} .big-panel-body`).evaluate((n) => { n.scrollTop = 0; });
    await searchCatalog(page, 'ピアノ');
    const empty = await page.evaluate((sel) => document.querySelector(`${sel} .ed-cat-empty:not([hidden])`)?.textContent.trim() ?? null, CATALOG);
    check('a search without hits says so', empty === '「ピアノ」に合う家具はありません。近い家具を選んで、大きさや段を変えてみてください。', empty);
    await shot(page, 'ui/catalog-search-empty');
    await closeCatalog(page);

    for (const key of model.PRESET_KEYS) {
      const label = model.PRESETS[key].label;
      let id = null;
      try {
        id = await addPreset(page, key);
      } catch (err) {
        check(`${key}: added from the catalog`, false, String(err.message).slice(0, 300));
        continue;
      }
      const f = await pieceOf(page, id);
      const info = await page.evaluate(() => window.__shimai.scene.debugInfo());
      check(`${key}: added from the catalog (${label}), drawn in 3D`, f?.type === key && info.furnitureCount === 1, { type: f?.type, count: info.furnitureCount });
      check(`${key}: toast`, await toastSeen(page, `「${f?.name}」を追加しました`), await toastLog(page));
      await act(page, 'setMode', 'view');
      check(`${key}: focused in view mode`, await until(page, (fid) => window.__shimai.scene.debugInfo().focusedId === fid, id, 12000));
      await shot(page, `3d/${key}`);
      await act(page, 'deleteFurniture', id, { withItems: true });
      await act(page, 'setMode', 'edit');
      await until(page, () => !document.querySelector('.ed-roomview')?.hidden);
    }
    cleanRun(app, 'desktop');
  } catch (err) {
    check('desktop: ran to the end', false, err.stack);
    await shot(page, 'fail-desktop').catch(() => {});
  } finally {
    await app.close();
  }
}

// Phone, light: the catalog full screen and every preset added from it with taps.
async function phone() {
  console.log('\n[phone] 390×844, light: the catalog and all 24 presets');
  const app = await launchApp({ mobile: true, seed: emptySeed() });
  const { page } = app;
  try {
    check('the 3D view starts', await started(page));
    check('edit mode', await editMode(page, true));
    await watchToasts(page);
    await page.evaluate(() => window.__shimai.ui.setSheet('full'));
    await settle(page);
    await openCatalog(page, 'all', { mobile: true });
    check('pictures arrive in the catalog', await until(page, (sel) => document.querySelectorAll(`${sel} .ed-cat-item.has-pic`).length >= 2, CATALOG, 40000));
    const geo = await noSideScroll(page);
    check('the catalog has no sideways scrolling', geo.page <= 0 && !geo.wide.length, geo);
    await shot(page, 'ui/catalog-phone-light');
    await closeCatalog(page, { mobile: true });
    for (const key of model.PRESET_KEYS) {
      await page.evaluate(() => window.__shimai.ui.setSheet('full'));
      let id = null;
      try {
        id = await addPreset(page, key, { mobile: true });
      } catch (err) {
        check(`${key}: added from the catalog`, false, String(err.message).slice(0, 300));
        await closeCatalog(page, { mobile: true }).catch(() => {});
        continue;
      }
      const f = await pieceOf(page, id);
      const info = await page.evaluate(() => window.__shimai.scene.debugInfo());
      check(`${key}: added on the phone, drawn in 3D, selected`, f?.type === key && info.furnitureCount === 1 && info.selectedFurnitureId === id,
        { type: f?.type, count: info.furnitureCount, sel: info.selectedFurnitureId });
      if (['studydesk', 'hangerrack', 'lidbox', 'loftbed'].includes(key)) {
        await page.evaluate(() => window.__shimai.ui.setSheet('peek'));
        await shot(page, `3d/phone-edit-${key}`);
      }
      await act(page, 'deleteFurniture', id, { withItems: true });
      await until(page, () => !document.querySelector('.ed-roomview')?.hidden);
      // A person's pace before the next tap: the catalog closed under the finger that tapped the card, and for 500 ms
      // a tap within 40 px of it is a double tap's second half, dropped whole (ui.js TAP_SETTLE_MS, ECHO_PX). The
      // places' キッチン button (design 2026-11-06 §2.2) sits where the キッチンカウンター and ゴミ箱上ラック cards are.
      await sleep(600);
    }
    const geo2 = await noSideScroll(page);
    check('no sideways scrolling after all that', geo2.page <= 0 && !geo2.wide.length, geo2);
    cleanRun(app, 'phone');
  } catch (err) {
    check('phone: ran to the end', false, err.stack);
    await shot(page, 'fail-phone').catch(() => {});
  } finally {
    await app.close();
  }
}

// The room of new furniture: overviews on desktop and phone, light and dark; the 3D pieces in the dark theme; the
// catalog in the dark theme; the front views of four pieces in the phone's panel.
async function room() {
  const seed = roomSeed();
  for (const [mobile, scheme] of [[false, 'light'], [true, 'light'], [false, 'dark'], [true, 'dark']]) {
    const tag = `${mobile ? 'phone' : 'desktop'}-${scheme}`;
    console.log(`\n[room] ${tag}`);
    const app = await launchApp({ mobile, colorScheme: scheme, seed });
    const { page } = app;
    try {
      check(`${tag}: the 3D view starts with 10 pieces`, await started(page)
        && await page.evaluate(() => window.__shimai.scene.debugInfo().furnitureCount === 10));
      await sceneIdle(page);
      await shot(page, `3d/room-${tag}`);
      if (!mobile && scheme === 'dark') {
        for (const [id, type] of ROOM_PIECES) {
          check(`dark: ${type} focused`, await focusPiece(page, id));
          await shot(page, `3d-dark/${type}`);
        }
        await act(page, 'back');
        check('dark: edit mode', await editMode(page));
        await openCatalog(page, 'all');
        await until(page, (sel) => document.querySelectorAll(`${sel} .ed-cat-item.has-pic`).length >= 4, CATALOG, 40000);
        await shot(page, 'ui/catalog-desktop-dark');
        await closeCatalog(page);
      }
      if (mobile && scheme === 'dark') {
        check('dark phone: edit mode', await editMode(page, true));
        await page.evaluate(() => window.__shimai.ui.setSheet('full'));
        await openCatalog(page, 'all', { mobile: true });
        await until(page, (sel) => document.querySelectorAll(`${sel} .ed-cat-item.has-pic`).length >= 2, CATALOG, 40000);
        await shot(page, 'ui/catalog-phone-dark');
        await closeCatalog(page, { mobile: true });
      }
      if (mobile && scheme === 'light') {
        for (const [id, type] of ROOM_PIECES.filter(([, t]) => ['hangerrack', 'lidbox', 'studydesk', 'loftbed'].includes(t))) {
          check(`phone: ${type} focused above the sheet`, await focusPiece(page, id));
          const elev = await page.evaluate(() => {
            const root = document.querySelector('[data-screen="furniture"] .elev');
            const r = root?.getBoundingClientRect();
            return root ? { style: root.dataset.style, cells: root.querySelectorAll('.elev-cell').length, top: Math.round(r.top), bottom: Math.round(r.bottom), vh: innerHeight } : null;
          });
          check(`phone: ${type} front view in the panel`, !!elev && elev.cells > 0, elev);
          await page.evaluate(() => window.__shimai.ui.setSheet('half'));
          await shot(page, `ui/elevation-${type}`);
        }
      }
      cleanRun(app, tag);
    } catch (err) {
      check(`${tag}: ran to the end`, false, err.stack);
      await shot(page, `fail-room-${tag}`).catch(() => {});
    } finally {
      await app.close();
    }
  }
}

// Every storage cell of the room's new pieces tapped in 3D and in the front view (desktop), and on the phone for four
// of them; each selects that cell and opens it.
async function cells() {
  const seed = roomSeed();
  for (const mobile of [false, true]) {
    const tag = mobile ? 'phone' : 'desktop';
    console.log(`\n[cells] ${tag}`);
    const app = await launchApp({ mobile, seed });
    const { page } = app;
    try {
      check(`${tag}: the 3D view starts`, await started(page));
      const list = mobile ? ROOM_PIECES.filter(([, t]) => ['hangerrack', 'lidbox', 'studydesk', 'basket'].includes(t)) : ROOM_PIECES;
      for (const [id, type] of list) {
        await focusPiece(page, id);
        const cs = await cellsOf(page, id);
        const missed3d = [];
        const missedElev = [];
        for (const c of cs) {
          // 3D: from the piece's screen (nothing open), on the phone with the sheet at half as after choosing the
          // piece (a front-view tap below may have pulled it up over the 3D view)
          if (mobile) {
            await page.evaluate(() => window.__shimai.ui.setSheet('half'));
            await settle(page, 150);
          }
          const sel0 = (await st(page)).selection;
          if (sel0.furnitureId !== id || sel0.cellId) await focusPiece(page, id);
          const miss = await tap3d(page, id, c.id, mobile);
          const ok = !miss && await until(page, ([f, cid]) => {
            const s = window.__shimai.getState().selection;
            return s.furnitureId === f && s.cellId === cid;
          }, [id, c.id], 6000);
          await sceneIdle(page);
          const open = await page.evaluate(() => window.__shimai.scene.debugInfo().openCellId);
          if (!ok || open !== c.id) missed3d.push({ cell: c.label, kind: c.kind, miss, open });
          await act(page, 'back');
          await sceneIdle(page);
          // the front view in the panel
          if (mobile) await page.evaluate(() => window.__shimai.ui.setSheet('half'));
          const btn = page.locator(`[data-screen="furniture"] .elev-cell[data-c="${c.id}"]`);
          try {
            if (mobile) await tapPhone(page, btn);
            else await btn.click({ timeout: 8000 });
          } catch (err) {
            missedElev.push({ cell: c.label, err: String(err.message).split('\n')[0] });
            continue;
          }
          const ok2 = await until(page, ([f, cid]) => {
            const s = window.__shimai.getState().selection;
            return s.furnitureId === f && s.cellId === cid;
          }, [id, c.id], 6000);
          if (!ok2) missedElev.push({ cell: c.label });
          await act(page, 'back');
          await sceneIdle(page);
        }
        check(`${tag}: ${type}: all ${cs.length} cells tapped in 3D select and open`, !missed3d.length, missed3d);
        check(`${tag}: ${type}: all ${cs.length} cells chosen in the front view`, !missedElev.length, missedElev);
      }
      cleanRun(app, tag);
    } catch (err) {
      check(`${tag}: ran to the end`, false, err.stack);
      await shot(page, `fail-cells-${tag}`).catch(() => {});
    } finally {
      await app.close();
    }
  }
}

// Phone: things registered with the item form in the hanger rack's rail, the lidded box and two desk parts, then
// found by typing in the search field and revealed (cell open in 3D).
async function items() {
  console.log('\n[items] phone 390×844: register and search in hang / lid / desk parts');
  const seed = roomSeed();
  const app = await launchApp({ mobile: true, seed });
  const { page } = app;
  const cases = [
    ['q-hanger', 'ハンガー', 'コート', 'hang'],
    ['q-lid', '箱の中', '手紙', 'lid'],
    ['q-study', 'ワゴン・1段目', '電卓', 'drawer'],
    ['q-study', '上棚・右', '図鑑', 'shelf'],
    ['q-ldesk', 'L字側・2段目', 'ケーブル', 'shelf'],
  ];
  try {
    check('the 3D view starts', await started(page));
    await watchToasts(page);
    for (const [fid, label, name, kind] of cases) {
      const f = await pieceOf(page, fid);
      const cellId = model.storageCells(f).find((c) => model.cellLabel(f, c.id) === label)?.id;
      await focusPiece(page, fid);
      const miss = await tap3d(page, fid, cellId, true);
      const picked = !miss && await until(page, (c) => window.__shimai.getState().selection.cellId === c, cellId);
      if (!picked) {
        // the front view is the other way to choose it
        await page.evaluate(() => window.__shimai.ui.setSheet('half'));
        await tapPhone(page, page.locator(`[data-screen="furniture"] .elev-cell[data-c="${cellId}"]`));
      }
      check(`${label} (${kind}) chosen ${picked ? 'in 3D' : 'in the front view'}`, await until(page, (c) => window.__shimai.getState().selection.cellId === c, cellId), miss);
      const title = await page.evaluate(() => document.getElementById('pv-title')?.textContent.trim());
      check(`…its title is ${label}`, title === label, title);
      await tapPhone(page, page.locator('.pv-body [data-act="add-item"]'));
      check('＋ 物を登録 opens the form', await until(page, () => !!document.querySelector('.modal-layer form.form')));
      const form = page.locator('.modal-layer form.form');
      const placeText = await form.evaluate((n) => [...n.querySelectorAll('select')].map((s) => s.selectedOptions[0]?.textContent ?? ''));
      check('…with the place preselected', placeText.some((t) => t.startsWith(`${label}（`)), placeText);
      await form.locator('input.input[type="text"]').first().tap();
      await page.keyboard.type(name);
      await tapPhone(page, form.getByRole('button', { name: '登録する', exact: true }));
      check(`「${name}」 registered`, await toastSeen(page, '登録しました'), await toastLog(page));
      const placedOk = await until(page, ([n, f2, c]) => window.__shimai.getState().items.some((i) => i.name === n && i.furnitureId === f2 && i.cellId === c), [name, fid, cellId]);
      check(`…in ${label}`, placedOk);
      if (kind === 'hang' || kind === 'lid') await shot(page, `ui/registered-${kind}`);
      await act(page, 'back');
      await act(page, 'back');
      await sceneIdle(page);
    }
    // search by typing, then reveal from the results
    for (const [fid, label, name] of cases) {
      const input = page.locator('#search-input');
      await input.tap();
      await input.fill('');
      await page.keyboard.type(name);
      check(`search 「${name}」 lists it`, await until(page, (n) => [...document.querySelectorAll('.res-row .res-name')].some((x) => x.textContent === n), name));
      const loc = await page.evaluate((n) => [...document.querySelectorAll('.res-row')].find((r) => r.querySelector('.res-name')?.textContent === n)?.querySelector('.res-loc')?.textContent ?? null, name);
      const fname = (await pieceOf(page, fid)).name;
      check(`…at 「${fname} › ${label}」`, !!loc && loc.includes(`${fname} › ${label}`), loc);
      await page.keyboard.press('Enter').catch(() => {});
      await tapPhone(page, page.locator('.res-row').filter({ has: page.locator('.res-name', { hasText: name }) }));
      const iid = await itemByName(page, name);
      check('…tapping it reveals the thing', await until(page, (i) => window.__shimai.getState().selection.itemId === i, iid));
      await sceneIdle(page);
      const info = await page.evaluate(() => window.__shimai.scene.debugInfo());
      const sel = await st(page);
      check('…with its cell open in 3D', info.focusedId === fid && info.openCellId === sel.selection.cellId, { focused: info.focusedId, open: info.openCellId, sel: sel.selection });
      if (name === 'コート' || name === '手紙' || name === '電卓') await shot(page, `ui/revealed-${name === 'コート' ? 'hang' : name === '手紙' ? 'lid' : 'wagon'}`);
      await act(page, 'clearQuery');
      for (let i = 0; i < 3; i += 1) await act(page, 'back');
      await sceneIdle(page);
    }
    cleanRun(app, 'items');
  } catch (err) {
    check('items: ran to the end', false, err.stack);
    await shot(page, 'fail-items').catch(() => {});
  } finally {
    await app.close();
  }
}

// Desktop, edit mode: every desk part switched off and on with a thing inside (the confirm, 外す / やめる, the thing
// becomes 場所が未設定 and can be put back), the size notes, 左右を入れ替える, an old desk converted, a free-form desk;
// screenshots of the 部品 section and the part switcher (desktop and phone).
const parts = (page) => page.locator('.ed-furnview .ed-parts');
const partLine = (page, key) => parts(page).locator(`.ed-prow[data-part="${key}"]`);

async function segPick(page, key, value) {
  await partLine(page, key).locator(`.ed-seg-btn[data-value="${value}"]`).click();
}

// Puts a thing into a piece's cell (by label) through the controller and returns its id.
async function putThing(page, fid, label, name) {
  const f = await pieceOf(page, fid);
  const cellId = model.storageCells(f).find((c) => model.cellLabel(f, c.id) === label)?.id;
  if (!cellId) throw new Error(`no cell ${label} in ${fid}: ${model.storageCells(f).map((c) => model.cellLabel(f, c.id)).join(', ')}`);
  return act(page, 'saveItem', { name, note: '', furnitureId: fid, cellId });
}

// Switches a part off through its control with a thing inside: the confirm (やめる first when asked), then 外す.
async function removeWithThing(page, { fid, part, label, thing, pick, cancelFirst = false, shotName = null }) {
  const itemId = await putThing(page, fid, label, thing);
  await until(page, (i) => window.__shimai.getState().items.some((x) => x.id === i), itemId);
  const expectTitle = `「${part}」を外しますか？`;
  if (cancelFirst) {
    await pick();
    const d0 = await dialog(page);
    check(`${part}: asks first (${thing} inside)`, d0?.title === expectTitle && d0.text === `${part}に1個の物が登録されています。外すと「場所が未設定」になり、あとで別の場所に移せます。`, d0);
    await answer(page, 'やめる');
    const p0 = await placeOf(page, itemId);
    check(`${part}: やめる keeps the part and the thing`, p0 && !p0.orphan && p0.furnitureId === fid, p0);
  }
  await pick();
  const d = await dialog(page);
  check(`${part}: the confirm says ${expectTitle}`, d?.title === expectTitle && d.buttons.includes('外す'), d);
  if (shotName) await shot(page, shotName);
  await answer(page, '外す');
  const gone = await until(page, (i) => {
    const { getState, model: m } = window.__shimai;
    const s = getState();
    const item = s.items.find((x) => x.id === i);
    return !!item && m.isOrphan(item, new Map(s.furniture.map((x) => [x.id, x])));
  }, itemId);
  check(`${part}: 外す leaves ${thing} 場所が未設定`, gone, await placeOf(page, itemId));
  return itemId;
}

async function partsSection() {
  const seed = await partsSeed();
  console.log('\n[parts] desktop 1440×900: every part on and off with things inside');
  const app = await launchApp({ seed });
  const { page } = app;
  const orphans = [];
  try {
    check('the 3D view starts', await started(page));
    check('edit mode', await editMode(page));
    await watchToasts(page);
    // screenshots of the 部品 section
    for (const [fid, name] of [['p-katasode', 'katasode'], ['p-study', 'studydesk'], ['p-ldesk', 'ldesk'], ['p-fixed', 'fixed']]) {
      await act(page, 'selectFurniture', fid);
      await until(page, (f) => window.__shimai.editor.debugInfo().furnitureId === f, fid);
      await settle(page);
      await shotOf(parts(page), `ui/parts-${name}-desktop`);
      if (fid === 'p-fixed') {
        const text = await parts(page).evaluate((n) => [...n.querySelectorAll('p')].filter((p) => !p.hidden).map((p) => p.textContent.trim()));
        check('a free-form desk shows only the sentence', text.includes('この机は「段と仕切り」で自由に作られているため、部品の切り替えは使えません。')
          && await parts(page).locator('.ed-prow').filter({ visible: true }).count() === 0, text);
      }
      if (fid === 'p-study') await shotOf(page.locator('.ed-furnview .ed-layout'), 'ui/partswitcher');
    }

    // 学習机: hutch (with the confirm shot), wagon (やめる first), center drawer
    await act(page, 'selectFurniture', 'p-study');
    await until(page, () => window.__shimai.editor.debugInfo().furnitureId === 'p-study');
    const zukan = await itemByName(page, '図鑑');
    await segPick(page, 'hutch', 'off');
    const d = await dialog(page);
    check('上棚 off asks first: 「上棚」を外しますか？', d?.title === '「上棚」を外しますか？'
      && d.text === '上棚に1個の物が登録されています。外すと「場所が未設定」になり、あとで別の場所に移せます。' && d.buttons.includes('外す'), d);
    await shot(page, 'ui/orphan-confirm');
    await answer(page, '外す');
    check('…図鑑 is 場所が未設定', await until(page, (i) => {
      const { getState, model: m } = window.__shimai;
      const s = getState();
      return m.isOrphan(s.items.find((x) => x.id === i), new Map(s.furniture.map((x) => [x.id, x])));
    }, zukan));
    orphans.push(zukan);
    check('…the desk is 72 cm high again', await until(page, () => window.__shimai.getState().furniture.find((f) => f.id === 'p-study').height === 72));
    check('…with the note', await toastSeen(page, '高さを72cmにしました'), await toastLog(page));
    await segPick(page, 'hutch', 'on');
    check('上棚 on: 117 cm, 2 shelves, a note', await until(page, () => {
      const f = window.__shimai.getState().furniture.find((x) => x.id === 'p-study');
      return f.height === 117 && window.__shimai.model.deskSummary(f).hutch?.n === 1;
    }) && await toastSeen(page, '高さを117cmにしました'), await toastLog(page));
    check('…the thing stays 場所が未設定 (new cells)', (await placeOf(page, zukan))?.orphan);
    const calc = await itemByName(page, '電卓');
    await segPick(page, 'wagon', '');
    const dw = await dialog(page);
    check('ワゴン off asks first', dw?.title === '「ワゴン」を外しますか？', dw);
    await answer(page, 'やめる');
    check('…やめる keeps the wagon and 電卓', (await summaryOf(page, 'p-study')).wagon?.side === 'right' && !(await placeOf(page, calc)).orphan);
    await segPick(page, 'wagon', '');
    await dialog(page);
    await answer(page, '外す');
    check('…外す: no wagon, 電卓 場所が未設定', await until(page, () => !window.__shimai.model.deskSummary(window.__shimai.getState().furniture.find((f) => f.id === 'p-study')).wagon)
      && (await placeOf(page, calc)).orphan);
    orphans.push(calc);
    await segPick(page, 'wagon', 'left');
    check('ワゴン 左: on the left', await until(page, () => window.__shimai.model.deskSummary(window.__shimai.getState().furniture.find((f) => f.id === 'p-study')).wagon?.side === 'left'));
    const ruler = await itemByName(page, '定規');
    await segPick(page, 'center', 'off');
    const dc = await dialog(page);
    check('センター引き出し off asks first', dc?.title === '「センター引き出し」を外しますか？', dc);
    await answer(page, '外す');
    check('…定規 場所が未設定', await until(page, (i) => {
      const { getState, model: m } = window.__shimai;
      const s = getState();
      return m.isOrphan(s.items.find((x) => x.id === i), new Map(s.furniture.map((x) => [x.id, x])));
    }, ruler));
    orphans.push(ruler);
    await segPick(page, 'center', 'on');
    check('センター引き出し on again', await until(page, () => window.__shimai.model.deskSummary(window.__shimai.getState().furniture.find((f) => f.id === 'p-study')).center));
    // 右袖: on as 引き出し, a thing in it, then なし
    await parts(page).locator('.ed-prow[data-part="pedestal-right"] select').selectOption('drawer');
    check('右袖 引き出し: on', await until(page, () => !!window.__shimai.model.deskSummary(window.__shimai.getState().furniture.find((f) => f.id === 'p-study')).pedestal.right));
    orphans.push(await removeWithThing(page, {
      fid: 'p-study', part: '右袖', label: '右袖・1段目', thing: 'ペン',
      pick: () => parts(page).locator('.ed-prow[data-part="pedestal-right"] select').selectOption(''),
    }));
    // サイドラック 右: wider, a thing in it, off
    const w0 = (await pieceOf(page, 'p-study')).width;
    await segPick(page, 'rack', 'right');
    check('サイドラック 右: 30 cm wider', await until(page, (w) => window.__shimai.getState().furniture.find((f) => f.id === 'p-study').width === w + 30, w0));
    orphans.push(await removeWithThing(page, { fid: 'p-study', part: '右ラック', label: '右ラック・1段目', thing: 'ノート', pick: () => segPick(page, 'rack', '') }));
    check('…and back to its width', await until(page, (w) => window.__shimai.getState().furniture.find((f) => f.id === 'p-study').width === w, w0));
    // L字 左: deeper, a thing in it, off (やめる first)
    const d0 = (await pieceOf(page, 'p-study')).depth;
    await segPick(page, 'wing', 'left');
    check('L字 左: 40 cm deeper', await until(page, (dd) => window.__shimai.getState().furniture.find((f) => f.id === 'p-study').depth === dd + 40, d0));
    orphans.push(await removeWithThing(page, { fid: 'p-study', part: 'L字側', label: 'L字側・1段目', thing: 'ファイル', cancelFirst: true, pick: () => segPick(page, 'wing', '') }));
    check('…and back to its depth', await until(page, (dd) => window.__shimai.getState().furniture.find((f) => f.id === 'p-study').depth === dd, d0));
    // 左右を入れ替える
    const before = await summaryOf(page, 'p-study');
    await parts(page).locator('[data-act="mirror"]').click();
    check('左右を入れ替える: the wagon changes side', await until(page, (side) => window.__shimai.model.deskSummary(window.__shimai.getState().furniture.find((f) => f.id === 'p-study')).wagon?.side === side,
      before.wagon?.side === 'left' ? 'right' : 'left') && await toastSeen(page, '左右を入れ替えました'), await toastLog(page));
    await shotOf(parts(page), 'ui/parts-studydesk-after-desktop');

    // 片袖デスク: the right pedestal with はさみ, kinds and n (no confirm), then off
    await act(page, 'selectFurniture', 'p-katasode');
    await until(page, () => window.__shimai.editor.debugInfo().furnitureId === 'p-katasode');
    const scissors = await itemByName(page, 'はさみ');
    await parts(page).locator('.ed-prow[data-part="pedestal-right"] select').selectOption('shelf');
    check('右袖 引き出し → 棚 keeps はさみ in its place', await until(page, () => window.__shimai.model.deskSummary(window.__shimai.getState().furniture.find((f) => f.id === 'p-katasode')).pedestal.right?.kind === 'shelf')
      && !(await placeOf(page, scissors)).orphan);
    await parts(page).locator('.ed-prow[data-part="pedestal-right"] select').selectOption('');
    const dp = await dialog(page);
    check('右袖 off asks first', dp?.title === '「右袖」を外しますか？', dp);
    await answer(page, '外す');
    check('…はさみ 場所が未設定', await until(page, (i) => {
      const { getState, model: m } = window.__shimai;
      const s = getState();
      return m.isOrphan(s.items.find((x) => x.id === i), new Map(s.furniture.map((x) => [x.id, x])));
    }, scissors));
    orphans.push(scissors);

    // L字デスク: the left pedestal (棚) with a thing off; then the wing (用紙 in it) is the last place for things and
    // cannot go; with the pedestal back, the wing and 用紙 off
    await act(page, 'selectFurniture', 'p-ldesk');
    await until(page, () => window.__shimai.editor.debugInfo().furnitureId === 'p-ldesk');
    orphans.push(await removeWithThing(page, {
      fid: 'p-ldesk', part: '左袖', label: '左袖・1段目', thing: 'クリップ',
      pick: () => parts(page).locator('.ed-prow[data-part="pedestal-left"] select').selectOption(''),
    }));
    const paper = await itemByName(page, '用紙');
    await segPick(page, 'wing', '');
    check('the last part with places for things stays: it says why', await toastSeen(page, '物をしまえる区画を1つ以上作ってください')
      && (await summaryOf(page, 'p-ldesk')).wing?.side === 'right' && !(await placeOf(page, paper)).orphan, await toastLog(page));
    await parts(page).locator('.ed-prow[data-part="pedestal-left"] select').selectOption('shelf');
    check('左袖 棚 again', await until(page, () => window.__shimai.model.deskSummary(window.__shimai.getState().furniture.find((f) => f.id === 'p-ldesk')).pedestal.left?.kind === 'shelf'));
    await segPick(page, 'wing', '');
    const dl = await dialog(page);
    check('L字 off asks first', dl?.title === '「L字側」を外しますか？', dl);
    await answer(page, '外す');
    check('…用紙 場所が未設定, the desk 40 cm less deep', await until(page, (i) => {
      const { getState, model: m } = window.__shimai;
      const s = getState();
      const f = s.furniture.find((x) => x.id === 'p-ldesk');
      return f.depth === 60 && m.isOrphan(s.items.find((x) => x.id === i), new Map(s.furniture.map((x) => [x.id, x])));
    }, paper));
    orphans.push(paper);

    // the sample's old desk grid: converted by its first change, every cell id and label kept
    await act(page, 'selectFurniture', 'p-legacy');
    await until(page, () => window.__shimai.editor.debugInfo().furnitureId === 'p-legacy');
    const old = await cellsOf(page, 'p-legacy');
    await segPick(page, 'hutch', 'on');
    check('the old desk takes a 上棚', await until(page, () => !!window.__shimai.model.deskSummary(window.__shimai.getState().furniture.find((f) => f.id === 'p-legacy')).hutch));
    const now = await cellsOf(page, 'p-legacy');
    check('…keeping every cell id and label', old.every((c) => now.some((n) => n.id === c.id && n.label === c.label)), { old, now });
    check('…and のり where it was', !(await placeOf(page, await itemByName(page, 'のり'))).orphan);
    const sw = await page.evaluate(() => [...document.querySelectorAll('.ed-partsw .ed-partsw-btn')].map((b) => b.textContent));
    check('…its 段と仕切り switches between 天板下, 右袖, 上棚', JSON.stringify(sw) === JSON.stringify(['天板下', '右袖', '上棚']), sw);

    // view mode: the orphans are listed, and one can be put back
    await viewMode(page);
    await act(page, 'back');
    await act(page, 'back');
    const listed = await page.evaluate(() => {
      const sec = [...document.querySelectorAll('[data-screen="overview"] .sec')].find((s) => s.querySelector('.sec-title')?.textContent.startsWith('場所が未設定の物'));
      return sec && !sec.hidden ? sec.querySelectorAll('.rows > li').length : 0;
    });
    check(`view mode lists the ${orphans.length} things 場所が未設定`, listed === orphans.length, { listed, orphans: orphans.length });
    await page.evaluate(() => [...document.querySelectorAll('[data-screen="overview"] .sec')]
      .find((s) => s.querySelector('.sec-title')?.textContent.startsWith('場所が未設定の物'))?.scrollIntoView({ block: 'start' }));
    await until(page, () => !document.querySelector('#toast-root .toast'), null, 8000); // the shot shows the list, not the notes before it
    await shot(page, 'ui/orphans-listed');
    const f = await pieceOf(page, 'p-study');
    const target = model.storageCells(f).find((c) => c.kind === 'drawer');
    await act(page, 'moveItem', calc, 'p-study', target.id);
    check('a 場所が未設定 thing can be put back in a drawer', !(await placeOf(page, calc)).orphan);
    cleanRun(app, 'parts');
  } catch (err) {
    check('parts: ran to the end', false, err.stack);
    await shot(page, 'fail-parts').catch(() => {});
  } finally {
    await app.close();
  }

  console.log('\n[parts] phone 360×740: the 部品 section');
  const phoneApp = await launchApp({ mobile: true, seed, viewport: { width: 360, height: 740 } });
  try {
    const p = phoneApp.page;
    check('phone: the 3D view starts', await started(p));
    check('phone: edit mode', await editMode(p, true));
    for (const [fid, name] of [['p-katasode', 'katasode'], ['p-study', 'studydesk'], ['p-ldesk', 'ldesk'], ['p-fixed', 'fixed']]) {
      await act(p, 'selectFurniture', fid);
      await until(p, (fi) => window.__shimai.editor.debugInfo().furnitureId === fi, fid);
      await p.evaluate(() => window.__shimai.ui.setSheet('full'));
      await settle(p);
      if (fid === 'p-study') {
        // the piece's head: name, size, マイ家具に保存 / 複製 / 削除 at 360 px
        await p.evaluate(() => document.querySelector('.ed-furnview .ed-head')?.scrollIntoView({ block: 'start' }));
        const head = await p.evaluate(() => [...document.querySelectorAll('.ed-furnview .ed-head-actions button')]
          .map((b) => { const r = b.getBoundingClientRect(); return { t: b.textContent.trim(), r: Math.round(r.right), h: Math.round(r.height) }; }));
        check('phone: マイ家具に保存 / 複製 / 削除 fit 360 px', head.length === 3 && head.every((b) => b.r <= 360 && b.h >= 44), head);
        await shot(p, 'ui/furniture-head-phone360');
      }
      await p.evaluate(() => document.querySelector('.ed-furnview .ed-parts')?.scrollIntoView({ block: 'start' }));
      const geo = await noSideScroll(p);
      check(`phone: ${name}: the 部品 section fits the width`, geo.page <= 0 && !geo.wide.length, geo);
      const small = await p.evaluate(() => [...document.querySelectorAll('.ed-furnview .ed-parts :is(button, select, input)')]
        .filter((n) => n.getClientRects().length && !n.closest('[hidden]'))
        .map((n) => ({ t: n.textContent.trim() || n.getAttribute('aria-label') || n.tagName, h: Math.round(n.getBoundingClientRect().height) }))
        .filter((x) => x.h < 44));
      check(`phone: ${name}: touch targets ≥ 44 px`, !small.length, small);
      await shot(p, `ui/parts-${name}-phone`);
    }
    cleanRun(phoneApp, 'parts phone');
  } catch (err) {
    check('parts phone: ran to the end', false, err.stack);
  } finally {
    await phoneApp.close();
  }
}

// マイ家具: an adjusted desk saved, added again from the catalog with fresh ids, deleted from マイ家具.
async function mine() {
  console.log('\n[mine] desktop: マイ家具 save → add → delete');
  const f = deskWith('studydesk', [{ part: 'wagon', side: 'left' }, { part: 'hutch', on: true, n: 2 }], 'わたしの机');
  const seed = emptySeed();
  seed.furniture['m-desk'] = placed(f, 'r-qa', { x: 0, z: -190 }, 0);
  const app = await launchApp({ seed });
  const { page } = app;
  try {
    check('the 3D view starts', await started(page));
    check('edit mode', await editMode(page));
    await watchToasts(page);
    await act(page, 'selectFurniture', 'm-desk');
    await until(page, () => window.__shimai.editor.debugInfo().furnitureId === 'm-desk');
    await page.locator('.ed-furnview [data-act="save-template"]').click();
    check('マイ家具に保存: toast', await toastSeen(page, 'マイ家具に「わたしの机」を保存しました'), await toastLog(page));
    check('…one template', await until(page, () => window.__shimai.getState().templates.length === 1));
    const t = await page.evaluate(() => JSON.parse(JSON.stringify(window.__shimai.getState().templates[0])));
    check('…with the size and parts, no place', t.name === 'わたしの机' && t.width === f.width && t.height === f.height
      && Array.isArray(t.layout.blocks) && !('x' in t) && !('roomId' in t), t);
    await openCatalog(page, 'mine');
    const url = await cardPicture(page, t.id);
    check('the マイ家具 card gets its picture', !!url);
    const note = await page.evaluate((sel) => document.querySelector(`${sel} .ed-preset[data-template] .ed-cat-note`)?.textContent ?? null, CATALOG);
    check('…and says what it holds', !!note && note.includes('引き出し'), note);
    await shot(page, 'ui/catalog-mykagu');
    const id = await addTemplate(page, t.id);
    const added = await pieceOf(page, id);
    const tIds = model.layoutCellIds(t.layout);
    const nIds = model.layoutCellIds(added.layout);
    const oIds = model.layoutCellIds(f.layout);
    check('adding it makes 「わたしの机 2」', added?.name === 'わたしの机 2', added?.name);
    check('…with the same shape', added.width === t.width && added.depth === t.depth && added.height === t.height
      && JSON.stringify(model.deskSummary(added)) === JSON.stringify(model.deskSummary({ ...t, id: 'x' })));
    check('…and fresh cell ids', nIds.length === tIds.length && nIds.every((x) => !tIds.includes(x) && !oIds.includes(x)), { nIds, tIds });
    check('…toast', await toastSeen(page, '「わたしの机 2」を追加しました'), await toastLog(page));
    await toRoomView(page);
    await openCatalog(page, 'mine');
    await page.locator(`${CATALOG} .ed-cat-del`).first().click();
    const d = await dialog(page);
    check('マイ家具から削除 asks first', d?.title === '「わたしの机」をマイ家具から削除しますか？', d);
    await answer(page, '削除する');
    check('…removed, the empty text shows', await until(page, () => window.__shimai.getState().templates.length === 0)
      && await until(page, (sel) => document.querySelector(`${sel} .ed-cat-empty:not([hidden])`)?.textContent.trim()
        === 'まだありません。家具を選んで「マイ家具に保存」を押すと、ここからいつでも追加できます。', CATALOG));
    check('…the pieces in the room stay', (await page.evaluate(() => window.__shimai.getState().furniture.length)) === 2);
    await closeCatalog(page);
    cleanRun(app, 'mine');
  } catch (err) {
    check('mine: ran to the end', false, err.stack);
    await shot(page, 'fail-mine').catch(() => {});
  } finally {
    await app.close();
  }
}

// Desk part variants, each alone in its room and focused (3d/desk-<variant>.png), plus a wagon drawer open.
async function desks() {
  console.log('\n[desks] desktop: desk part variants');
  const { seed, keys } = await desksSeed();
  const app = await launchApp({ seed });
  const { page } = app;
  try {
    check('the 3D view starts', await started(page));
    for (const key of keys) {
      await act(page, 'switchRoom', `r-${key}`);
      await until(page, (k) => window.__shimai.getState().roomId === `r-${k}` && window.__shimai.scene.debugInfo().furnitureCount === 1, key, 10000);
      await sceneIdle(page);
      check(`desk ${key}: focused`, await focusPiece(page, `d-${key}`));
      await shot(page, `3d/desk-${key}`);
      if (key === 'wagon-right' || key === 'hutch') {
        const f = await pieceOf(page, `d-${key}`);
        const c = model.storageCells(f).find((x) => x.partRole === (key === 'hutch' ? 'hutch' : 'wagon'));
        await act(page, 'selectCell', `d-${key}`, c.id);
        await until(page, (cid) => window.__shimai.scene.debugInfo().openCellId === cid, c.id, 8000);
        await shot(page, `3d/desk-${key}-open`);
      }
      await act(page, 'back');
      await act(page, 'back');
    }
    cleanRun(app, 'desks');
  } catch (err) {
    check('desks: ran to the end', false, err.stack);
    await shot(page, 'fail-desks').catch(() => {});
  } finally {
    await app.close();
  }
}

// Read-only (user.can('data.write') false): no edit mode, so no catalog, 部品 or マイ家具 controls; writes refused.
async function readonly() {
  console.log('\n[readonly] canWrite false');
  const seed = roomSeed();
  seed.templates = { 't-ro': { ...model.templateFromFurniture(model.createFurniture('hangerrack')), name: '白いラック', createdAt: T0, updatedAt: T0 } };
  for (const mobile of [false, true]) {
    const app = await launchApp({ mobile, seed, mock: { canWrite: false } });
    const { page } = app;
    const tag = mobile ? 'phone' : 'desktop';
    try {
      check(`${tag}: the 3D view starts`, await started(page));
      const s = await page.evaluate(() => ({ canWrite: window.__shimai.getState().canWrite, templates: window.__shimai.getState().templates.length }));
      check(`${tag}: read-only, templates still read`, s.canWrite === false && s.templates === 1, s);
      const vis = await page.evaluate(() => {
        const seen = (sel) => [...document.querySelectorAll(sel)].filter((n) => n.getClientRects().length && !n.closest('[hidden]')).length;
        return { modeBtns: seen('.mode-btn'), catalog: seen('.ed-catbtn, .ed-catalog'), parts: seen('.ed-parts'), save: seen('[data-act="save-template"]'),
          notice: [...document.querySelectorAll('.notices .notice')].map((n) => n.textContent.trim()) };
      });
      check(`${tag}: no 見る / 編集 switch, no catalog, 部品 or マイ家具 controls`, !vis.modeBtns && !vis.catalog && !vis.parts && !vis.save, vis);
      check(`${tag}: the read-only notice`, vis.notice.some((t) => t.includes('閲覧のみ')), vis.notice);
      await act(page, 'setMode', 'edit');
      check(`${tag}: edit mode cannot be entered`, (await st(page)).mode === 'view');
      const refused = await page.evaluate(async () => {
        const a = window.__shimai.actions;
        const out = {};
        for (const [k, fn] of [['add', () => a.addFurniture('desk')], ['addT', () => a.addFurniture({ template: 't-ro' })],
          ['save', () => a.saveTemplate('q-study')], ['del', () => a.deleteTemplate('t-ro')],
          ['part', () => a.updateFurniture('q-study', window.__shimai.model.applyDeskPart(window.__shimai.getState().furniture.find((f) => f.id === 'q-study'), { part: 'hutch', on: false }).patch)]]) {
          try { await fn(); out[k] = 'done'; } catch (e) { out[k] = e?.code; }
        }
        return out;
      });
      check(`${tag}: the actions refuse (read_only)`, Object.values(refused).every((c) => c === 'read_only'), refused);
      await focusPiece(page, 'q-hanger');
      const cell = (await cellsOf(page, 'q-hanger')).find((c) => c.kind === 'hang');
      await act(page, 'selectCell', 'q-hanger', cell.id);
      await sceneIdle(page);
      const add = await page.evaluate(() => [...document.querySelectorAll('.pv-body [data-act="add-item"]')].filter((n) => n.getClientRects().length && !n.closest('[hidden]')).length);
      check(`${tag}: the hang cell opens, without ＋ 物を登録`, add === 0 && (await page.evaluate(() => window.__shimai.scene.debugInfo().openCellId)) === cell.id);
      if (!mobile) await shot(page, 'ui/readonly-hang');
      cleanRun(app, `readonly ${tag}`);
    } catch (err) {
      check(`readonly ${tag}: ran to the end`, false, err.stack);
    } finally {
      await app.close();
    }
  }
}

// Local mode (no db): a room, a piece from the catalog, マイ家具 saved, kept across a reload, added, deleted.
async function local() {
  console.log('\n[local] db null: マイ家具 on this device');
  const app = await launchApp({ mock: null, seed: null });
  const { page } = app;
  try {
    const s = await page.evaluate(() => ({ kind: window.__shimai.getState().storeKind, notice: [...document.querySelectorAll('.notices .notice')].map((n) => n.textContent.trim()) }));
    check('local mode with its notice', s.kind === 'local' && s.notice.some((t) => t.includes('この端末の中だけに保存しています')), s);
    await page.getByRole('button', { name: '部屋を作る' }).first().click();
    check('部屋を作る makes a room', await until(page, () => window.__shimai.getState().rooms.length === 1 && !!window.__shimai.getState().room, null, 10000));
    check('the 3D view starts', await started(page));
    check('edit mode', await editMode(page));
    await watchToasts(page);
    const id = await addPreset(page, 'hangerrack');
    check('a ハンガーラック from the catalog', !!id);
    await page.locator('.ed-furnview [data-act="save-template"]').click();
    check('マイ家具に保存 works locally', await toastSeen(page, 'マイ家具に「ハンガーラック」を保存しました') && await until(page, () => window.__shimai.getState().templates.length === 1), await toastLog(page));
    await page.reload();
    await page.waitForFunction(() => window.__shimai?.getState?.().ready, null, { timeout: 20000 });
    const kept = await page.evaluate(() => window.__shimai.getState().templates.map((t) => t.name));
    check('…and is still there after a reload', JSON.stringify(kept) === JSON.stringify(['ハンガーラック']), kept);
    check('the 3D view starts again', await started(page));
    check('edit mode', await editMode(page));
    const tid = await page.evaluate(() => window.__shimai.getState().templates[0].id);
    const id2 = await addTemplate(page, tid);
    const f2 = await pieceOf(page, id2);
    check('adding it from マイ家具 makes 「ハンガーラック 2」', f2?.name === 'ハンガーラック 2' && f2.type === 'hangerrack', f2?.name);
    await toRoomView(page);
    await openCatalog(page, 'mine');
    await page.locator(`${CATALOG} .ed-cat-del`).first().click();
    await dialog(page);
    await answer(page, '削除する');
    check('マイ家具から削除 works locally', await until(page, () => window.__shimai.getState().templates.length === 0));
    await closeCatalog(page);
    await page.reload();
    await page.waitForFunction(() => window.__shimai?.getState?.().ready, null, { timeout: 20000 });
    check('…and stays deleted after a reload', (await page.evaluate(() => window.__shimai.getState().templates.length)) === 0);
    cleanRun(app, 'local');
  } catch (err) {
    check('local: ran to the end', false, err.stack);
    await shot(page, 'fail-local').catch(() => {});
  } finally {
    await app.close();
  }
}

// Reduced motion: the camera jumps, a lid and a wagon drawer open at once, the catalog appears without animating.
async function reduced() {
  console.log('\n[reduced] prefers-reduced-motion: reduce');
  const app = await launchApp({ seed: roomSeed(), reducedMotion: 'reduce' });
  const { page } = app;
  try {
    check('the 3D view starts', await started(page));
    const frames = (n) => page.evaluate((k) => new Promise((r) => {
      let i = 0;
      const step = () => (++i >= k ? r() : requestAnimationFrame(step));
      requestAnimationFrame(step);
    }), n);
    for (const [fid, label] of [['q-lid', '箱の中'], ['q-study', 'ワゴン・1段目'], ['q-wall', '1段目・左']]) {
      await act(page, 'selectFurniture', fid);
      await frames(3);
      const a = await page.evaluate(() => window.__shimai.scene.debugInfo());
      check(`${fid}: the camera is there at once`, a.focusedId === fid && !a.animating, { focused: a.focusedId, animating: a.animating });
      const f = await pieceOf(page, fid);
      const c = model.storageCells(f).find((x) => model.cellLabel(f, x.id) === label);
      await act(page, 'selectCell', fid, c.id);
      await frames(3);
      const b = await page.evaluate(() => window.__shimai.scene.debugInfo());
      check(`${fid}: ${label} (${c.kind}) is open at once`, b.openCellId === c.id && !b.animating, { open: b.openCellId, animating: b.animating });
      if (fid === 'q-lid') await shot(page, 'ui/reduced-lid-open');
      await act(page, 'back');
      await act(page, 'back');
    }
    check('edit mode', await editMode(page));
    await page.locator('.ed-roomview [data-catalog="all"]').click();
    await frames(2);
    const anim = await page.evaluate(() => document.getAnimations().filter((x) => x.playState === 'running'
      && x.effect?.getComputedTiming().iterations !== Infinity && x.effect?.getComputedTiming().duration > 20).length);
    check('the catalog appears without a running animation', anim === 0, anim);
    await closeCatalog(page);
    cleanRun(app, 'reduced');
  } catch (err) {
    check('reduced: ran to the end', false, err.stack);
  } finally {
    await app.close();
  }
}

// A Windows laptop (1366×768 at 125 %): the catalog dialog fits with its header, keyboard focus is visible, Tab and
// Enter add a piece, and the 部品 section of a 学習机.
async function windows() {
  console.log('\n[windows] 1366×768 at 125 %: the catalog by keyboard');
  const app = await launchApp({ seed: emptySeed(), viewport: { width: 1366, height: 768 }, dpr: 1.25 });
  const { page } = app;
  try {
    check('the 3D view starts', await started(page));
    check('edit mode', await editMode(page));
    await openCatalog(page, 'desk');
    const geo = await page.evaluate((sel) => {
      const root = document.querySelector(sel);
      const r = root.getBoundingClientRect();
      const head = root.querySelector('.big-panel-head').getBoundingClientRect();
      const body = root.querySelector('.big-panel-body');
      return { rect: [r.left, r.top, r.right, r.bottom].map(Math.round), vw: innerWidth, vh: innerHeight, head: Math.round(head.height),
        bodyH: body.clientHeight, sideScroll: body.scrollWidth > body.clientWidth, focus: document.activeElement?.className ?? '' };
    }, CATALOG);
    check('the catalog dialog fits the window', geo.rect[0] >= 0 && geo.rect[1] >= 0 && geo.rect[2] <= geo.vw && geo.rect[3] <= geo.vh && geo.bodyH > 300 && !geo.sideScroll, geo);
    check('…the search field has the focus', String(geo.focus).includes('ed-cat-input'), geo.focus);
    await page.keyboard.type('学習');
    await page.keyboard.press('ArrowDown');
    const ring = await page.evaluate(() => {
      const a = document.activeElement;
      const cs = getComputedStyle(a);
      return { preset: a?.dataset?.preset ?? null, outline: cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) >= 2, shadow: cs.boxShadow };
    });
    check('↓ moves to the first card, with a visible focus ring', ring.preset === 'studydesk' && (ring.outline || ring.shadow !== 'none'), ring);
    await shot(page, 'ui/catalog-windows-1366');
    const n = await page.evaluate(() => window.__shimai.getState().furniture.length);
    await page.keyboard.press('Enter');
    check('Enter adds it and the catalog closes', await until(page, ([k, sel]) => window.__shimai.getState().furniture.length === k + 1 && !document.querySelector(sel), [n, CATALOG], 40000));
    // (on its title's piece switcher when the room has others, else on the editor's back button above it)
    check('…the focus goes on with the new piece', await until(page, () => window.__shimai.editor.debugInfo().view === 'furniture'
      && !!document.activeElement?.matches('.ed-title-overlay, .ed-back, .ed-furnview *')), await page.evaluate(() => document.activeElement?.className));
    await settle(page);
    await shot(page, 'ui/parts-studydesk-windows');
    cleanRun(app, 'windows');
  } catch (err) {
    check('windows: ran to the end', false, err.stack);
    await shot(page, 'fail-windows').catch(() => {});
  } finally {
    await app.close();
  }
}

// ------------------------------------------------------------------------------------------ run

const SECTIONS = { desktop, phone, room, cells, items, parts: partsSection, mine, desks, readonly, local, reduced, windows };
const wanted = process.argv.slice(2);
const unknown = wanted.filter((w) => !SECTIONS[w]);
if (unknown.length) {
  console.log(`unknown section(s): ${unknown.join(', ')}; known: ${Object.keys(SECTIONS).join(', ')}`);
  process.exit(2);
}
const started0 = Date.now();
for (const [name, fn] of Object.entries(SECTIONS)) {
  if (wanted.length && !wanted.includes(name)) continue;
  const t = Date.now();
  await fn();
  console.log(`  (${name}: ${((Date.now() - t) / 1000).toFixed(1)} s)`);
}
console.log(`\nscreenshots (test/out/qa/):\n${files.map((f) => `  ${f}.png`).join('\n')}`);
console.log(`\n${failures ? `FAILED (${failures} of ${checks})` : `PASSED (${checks} checks)`} in ${((Date.now() - started0) / 1000).toFixed(1)} s`);
process.exit(failures ? 1 : 0);
