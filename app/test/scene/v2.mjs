// v2 scene check (SPEC §13.5): every catalog preset (model.PRESET_KEYS via createFurniture) and desk part variants
// (model.applyDeskPart), each alone in its own room. Per piece: a focused front-3/4 screenshot, no renders while
// idle, the framing (inside the uncovered area, not tiny), a real tap on every storage cell (selects it, opens it;
// back() closes it), a second tap on drawer fronts (closes), a tap from a lid or door cell to one sharing its front (the
// 跳ね上げ deck, a glass case's tall door) keeps that front open as it is, and a tap on such an open door shuts it;
// 0 console errors. Then renderThumbnail for every piece
// (PNG data URLs, cache, contact sheets to hold against the live view) and that thumbnails leave the main view as is,
// and every kind of desk part change on every desk preset drawn through renderThumbnail (deskVariants).
//   node test/scene/v2.mjs                      desktop light (all), plus phone and dark passes on a subset
//   node test/scene/v2.mjs only=lidbox,loftbed   just these pieces (every pass)
//   node test/scene/v2.mjs pass=desktop-light    one pass (desktop-light | desktop-dark | phone-light | thumbs | parts)
// Screenshots: test/out/scene-v2/<name>.png (+ -open, -dark, -phone variants, thumbs/). Exit code 1 on any failure.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as model from '../../js/model.js';
import { launchScene, waitIdle, cover, tapAt, INSETS } from './lib.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(HERE, '..', 'out', 'scene-v2');
const T = 1793368800000;
const args = process.argv.slice(2);
const only = args.find((a) => a.startsWith('only='))?.slice(5).split(',') ?? null;
const passArg = args.find((a) => a.startsWith('pass='))?.slice(5).split(',') ?? null;
let failures = 0;
let checks = 0;

function check(label, ok, detail) {
  checks += 1;
  if (ok) return;
  failures += 1;
  console.log(`  ✗ ${label}${detail === undefined ? '' : `  → ${JSON.stringify(detail)}`}`);
}

// ------------------------------------------------------------------------------------------- pieces
const PIECES = [];
for (const key of model.PRESET_KEYS) PIECES.push([key, model.createFurniture(key)]);

function variant(name, base, changes, extra = {}) {
  let f = model.createFurniture(base);
  for (const change of changes) {
    const res = model.applyDeskPart(f, change);
    if (!res.patch) throw new Error(`${name}: ${JSON.stringify(change)} refused: ${res.errors?.[0]}`);
    f = { ...f, ...res.patch };
  }
  const errors = model.validateFurniture({ ...f, ...extra });
  if (errors.length) throw new Error(`${name}: invalid ${errors[0]}`);
  PIECES.push([name, { ...f, ...extra }]);
}

variant('desk-hutch', 'desk', [{ part: 'hutch', on: true }]);                                   // 片袖 + 上棚
variant('studydesk-mirror', 'studydesk', [{ part: 'mirror' }]);                                // 学習机, mirrored
variant('desk2-wing-left', 'desk2', [{ part: 'wing', side: 'left' }]);                          // 両袖 + L字 left
variant('rackdesk-left', 'rackdesk', [{ part: 'rack', side: 'left' }]);                         // rack on the left
variant('flatdesk-wagon-left', 'flatdesk', [{ part: 'wagon', side: 'left' }]);
variant('desk-wagon-left', 'desk', [{ part: 'wagon', side: 'left' }]);
variant('flatdesk-wagon-right', 'flatdesk', [{ part: 'wagon', side: 'right' }]);
variant('desk-pedestal-shelf', 'desk', [{ part: 'pedestal', side: 'right', kind: 'shelf', n: 2 }]);
variant('desk2-pedestal-doors', 'desk2', [{ part: 'pedestal', side: 'left', kind: 'door', n: 1 }, { part: 'pedestal', side: 'right', kind: 'door', n: 2 }]);
variant('ldesk-mirror', 'ldesk', [{ part: 'mirror' }]);
variant('studydesk-tall', 'studydesk', [{ part: 'topH', value: 76 }, { part: 'hutch', on: true, n: 2 }]);
variant('rackdesk-hutch', 'rackdesk', [{ part: 'hutch', on: true }, { part: 'wagon', side: 'left' }]);
// hang and lid in other styles (a rail with hangers; a flap hinged at its top)
PIECES.push(['wardrobe-hang', {
  ...model.createFurniture('wardrobe'),
  layout: { rows: [{ h: 5, cells: [{ id: 'wh1', kind: 'hang', w: 1 }] }, { h: 1, cells: [{ id: 'wh2', kind: 'drawer', w: 1 }] }] },
}]);
PIECES.push(['custom-lid-hang', {
  ...model.createFurniture('custom'), width: 80, depth: 45, height: 120,
  layout: { rows: [{ h: 1.4, cells: [{ id: 'ch1', kind: 'hang', w: 1 }] }, { h: 1, cells: [{ id: 'ch2', kind: 'lid', w: 1 }, { id: 'ch3', kind: 'lid', w: 1 }] }] },
}]);
PIECES.push(['lidbox-two', {
  ...model.createFurniture('lidbox'), width: 60,
  layout: { rows: [{ h: 1, cells: [{ id: 'lt1', kind: 'lid', w: 1 }, { id: 'lt2', kind: 'lid', w: 1 }] }] },
}]);
// parts beds (2026-11-05 §2.3): a すのこベッド and a 収納ベッド with a 宮棚 at +x, which grows W by d and H by h
for (const [name, base, block, cell] of [['slatbed-miya', 'slatbed', 'bmiya1', 'cmiya1'], ['bed-miya', 'bed', 'bmiya2', 'cmiya2']]) {
  const f = model.createFurniture(base);
  const g = {
    ...f, width: f.width + 24, height: f.height + 22,
    layout: { ...f.layout, blocks: [{ id: block, role: 'miya', d: 24, h: 22, rows: [{ h: 1, cells: [{ id: cell, kind: 'shelf', w: 1, label: '宮棚' }] }] }] },
  };
  const errors = model.validateFurniture(g);
  if (errors.length || !model.isPartsBed(g)) throw new Error(`${name}: not a valid parts bed: ${errors[0]}`);
  PIECES.push([name, g]);
}

const pick = only ? PIECES.filter(([name]) => only.includes(name)) : PIECES;
// phone and dark passes look at these (tiny, tall, every new style)
const SUBSET = ['studydesk', 'ldesk', 'rackdesk', 'slatbed', 'loftbed', 'steelrack', 'hangerrack', 'lidbox', 'basket', 'drawercase', 'chestbed', 'desk2-wing-left',
  'liftbed', 'miyabed', 'pipebed', 'bunkbed', 'slatbed-miya',
  'deskwagon', 'shelfwagon', 'wagondesk', 'glasscase', 'storagebench', 'openbox', 'filebox', 'dresser', 'wallshelf', 'lettercase',
  // 家じゅうの収納 (2026-11-06 §7.3): one piece of every round-2 look and style
  'shoebox', 'tallshoebox', 'cupboard', 'systemkitchen', 'wallcabinet', 'kitchencounter', 'gapwagon', 'laundrywagon',
  'toyrack', 'vanity', 'laundryrack', 'shoerack', 'centertable', 'randoseru',
  // 収納のしかたがちがう家具 (2026-11-12): one piece of every round-3 front, deck and top
  'floorbed', 'lidbed', 'tatamibed', 'plasticchest', 'foldcloset', 'slideshelf', 'slidecupboard', 'flaprange',
  'flapshoebox', 'flaptvboard', 'tatamiunit'];

function seedFor(list) {
  const rooms = {};
  const furniture = {};
  list.forEach(([name, f], i) => {
    const W = f.width;
    const D = f.depth;
    const rw = Math.max(280, Math.ceil((W + 200) / 10) * 10);
    const rd = Math.max(240, Math.ceil((D + 180) / 10) * 10);
    rooms[`r-${name}`] = { name, width: rw, depth: rd, height: 240, floor: 'oak', wall: '#e6e3dc', order: i, createdAt: T, updatedAt: T };
    furniture[`v2-${name}`] = { ...f, roomId: `r-${name}`, x: 0, z: -rd / 2 + D / 2 + 2, rotation: 0, createdAt: T, updatedAt: T };
  });
  return { rooms, furniture, items: {} };
}

// runs `src` as the body of an async function (s = window.__shimai, p = params) in the page
const act = (page, src, ...params) => page.evaluate(([s, p]) => {
  const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;
  return new AsyncFunction('s', 'p', s)(window.__shimai, p);
}, [src, params]);

async function settle(page) {
  await page.waitForTimeout(50);
  await waitIdle(page);
}

// ---------------------------------------------------------------------------------------- view passes
async function viewPass({ device, theme, list, taps, suffix }) {
  const mobile = device === 'phone';
  console.log(`\n[${device} ${theme}] ${list.length} pieces`);
  const app = await launchScene({ mobile, colorScheme: theme, reducedMotion: 'reduce', seed: seedFor(list) });
  const { page } = app;
  const cost = []; // draw calls / triangles of each piece's room
  try {
    const ins = INSETS[device];
    await cover(page, ins.half);
    for (const [name] of list) {
      const fid = `v2-${name}`;
      await act(page, 's.actions.switchRoom(p[0]);', `r-${name}`);
      await settle(page);
      await act(page, 's.actions.selectFurniture(p[0]);', fid);
      await settle(page);
      await page.screenshot({ path: path.join(OUT, `${name}${suffix}.png`) });
      // render on demand: nothing is drawn while nothing changes
      const r0 = await act(page, 'return s.scene.debugInfo();');
      await page.waitForTimeout(400);
      const r1 = await act(page, 'return s.scene.debugInfo().renderCount;');
      check(`${name}${suffix}: no renders while idle`, r1 === r0.renderCount, { renders: r1 - r0.renderCount });
      cost.push(`${name} ${r0.drawCalls}/${r0.triangles}`);
      // framing: the whole piece inside the uncovered area, and not lost in it
      const rect = await act(page, 'return s.scene.debugScreenRect(p[0]);', fid);
      const v = rect.visible;
      const pc = rect.piece;
      const inside = pc.left >= v.left - 2 && pc.right <= v.right + 2 && pc.top >= v.top - 2 && pc.bottom <= v.bottom + 2;
      const fill = Math.max((pc.right - pc.left) / (v.right - v.left), (pc.bottom - pc.top) / (v.bottom - v.top));
      check(`${name}${suffix}: framed inside the uncovered area`, inside, { piece: pc, visible: v });
      check(`${name}${suffix}: framed large enough (${fill.toFixed(2)})`, fill > 0.35, { fill });
      if (!taps) continue;
      const cells = await act(page, `
        const f = s.getState().roomFurniture.find((x) => x.id === p[0]);
        return s.model.storageCells(f).map((c) => ({ id: c.id, kind: c.kind, y0: c.y0, y1: c.y1 }));`, fid);
      // lid or door cells sharing one front (the 跳ね上げ deck, a tall glass door; 2026-11-05 §4.1) have the same
      // mover: the same box, closed (a cell without a mover shares nothing)
      const closed = {};
      for (const c of cells) {
        if (c.kind !== 'lid' && c.kind !== 'door') continue;
        const box = await act(page, 'return s.scene.debugMoverBox(p[0], p[1]);', fid, c.id);
        if (box) closed[c.id] = JSON.stringify(box);
      }
      const sibling = (c) => cells.find((o) => o.id !== c.id && o.kind === c.kind && closed[o.id] != null && closed[o.id] === closed[c.id]) ?? null;
      let first = true;
      for (const c of cells) {
        await act(page, 's.actions.selectFurniture(p[0]);', fid);
        await settle(page);
        const pt = await act(page, 'return s.scene.debugScreenPoint(p[0], p[1]);', fid, c.id);
        if (!pt) {
          check(`${name}/${c.id} (${c.kind}) has a screen point`, false);
          continue;
        }
        await tapAt(page, mobile, pt);
        await settle(page);
        const sel = await act(page, 'return s.getState().selection;');
        const info = await act(page, 'return s.scene.debugInfo();');
        check(`${name}/${c.id} (${c.kind}) tap selects it`, sel.furnitureId === fid && sel.cellId === c.id, { pt, sel });
        check(`${name}/${c.id} (${c.kind}) opens`, info.openCellId === c.id, { open: info.openCellId });
        if (first && sel.cellId === c.id) {
          await page.screenshot({ path: path.join(OUT, `${name}${suffix}-open.png`) });
          first = false;
        }
        if (c.kind === 'drawer') {
          // the drawer's front moved out with it: tapping it again pushes it closed
          const p2 = await act(page, 'return s.scene.debugScreenPoint(p[0], p[1]);', fid, c.id);
          await tapAt(page, mobile, p2);
          await settle(page);
          const s2 = await act(page, 'return s.getState().selection;');
          check(`${name}/${c.id} second tap on the open drawer closes it`, s2.furnitureId === fid && !s2.cellId, { p2, s2 });
        } else if (c.kind === 'shelf' || c.kind === 'hang' || c.kind === 'lid' || c.kind === 'tray') {
          // open in place: tapping it again keeps it selected
          const p2 = await act(page, 'return s.scene.debugScreenPoint(p[0], p[1]);', fid, c.id);
          await tapAt(page, mobile, p2);
          await settle(page);
          const s2 = await act(page, 'return s.getState().selection;');
          check(`${name}/${c.id} (${c.kind}) second tap keeps it`, s2.cellId === c.id, { p2, s2 });
          const sib = c.kind === 'lid' ? sibling(c) : null;
          if (sib && s2.cellId === c.id) {
            // a shared front stays open, as it is, while a tap moves the selection to a sibling
            const open = JSON.stringify(await act(page, 'return s.scene.debugMoverBox(p[0], p[1]);', fid, c.id));
            check(`${name}/${c.id} (grouped lid) the shared front opened`, open !== closed[c.id], { open, closed: closed[c.id] });
            const p3 = await act(page, 'return s.scene.debugScreenPoint(p[0], p[1]);', fid, sib.id);
            await tapAt(page, mobile, p3);
            await settle(page);
            const s3 = await act(page, 'return s.getState().selection;');
            const open3 = await act(page, 'return s.scene.debugInfo().openCellId;');
            const still = JSON.stringify(await act(page, 'return s.scene.debugMoverBox(p[0], p[1]);', fid, sib.id));
            check(`${name}/${c.id} → ${sib.id} tap on the sibling selects and opens it`, s3.cellId === sib.id && open3 === sib.id, { p3, s3, open3 });
            check(`${name}/${c.id} → ${sib.id} the shared front stays open`, still === open, { open, still });
          }
        } else if (c.kind === 'door' && sibling(c) && sel.cellId === c.id) {
          // a door shared by a column of cells (a glass case): a tap on a sibling's front selects that one and leaves
          // the door as it is; a tap on the open door itself (at the selected row's height) shuts it, as on any door
          const sib = sibling(c);
          const open = JSON.stringify(await act(page, 'return s.scene.debugMoverBox(p[0], p[1]);', fid, c.id));
          check(`${name}/${c.id} (grouped door) the shared door opened`, open !== closed[c.id], { open, closed: closed[c.id] });
          const p3 = await act(page, 'return s.scene.debugScreenPoint(p[0], p[1]);', fid, sib.id);
          await tapAt(page, mobile, p3);
          await settle(page);
          const s3 = await act(page, 'return s.getState().selection;');
          const open3 = await act(page, 'return s.scene.debugInfo().openCellId;');
          const still = JSON.stringify(await act(page, 'return s.scene.debugMoverBox(p[0], p[1]);', fid, sib.id));
          check(`${name}/${c.id} → ${sib.id} tap on the sibling selects and opens it`, s3.cellId === sib.id && open3 === sib.id, { p3, s3, open3 });
          check(`${name}/${c.id} → ${sib.id} the shared door stays open`, still === open, { open, still });
          const b = JSON.parse(still);
          // the row's height in the room: a hanging piece (the 吊り戸棚 at y 150) is drawn at its pose's y (0 on the floor)
          const py = (await act(page, 'return s.scene.debugPiecePose(p[0]);', fid))?.y ?? 0;
          const p4 = await act(page, 'return s.scene.debugProject(p[0]);', { x: (b.x0 + b.x1) / 2, y: py + (sib.y0 + sib.y1) / 2, z: (b.z0 + b.z1) / 2 });
          const { visible: v } = await act(page, 'return s.scene.debugScreenRect(p[0]);', fid);
          const shown = !!p4 && p4.x > v.left + 2 && p4.x < v.right - 2 && p4.y > v.top + 2 && p4.y < v.bottom - 2;
          check(`${name}/${sib.id} (grouped door) the open door shows in the uncovered area`, shown, { p4, v });
          if (shown) {
            await tapAt(page, mobile, p4);
            await settle(page);
            const s4 = await act(page, 'return s.getState().selection;');
            const shut = JSON.stringify(await act(page, 'return s.scene.debugMoverBox(p[0], p[1]);', fid, sib.id));
            check(`${name}/${sib.id} (grouped door) a tap on the open door shuts it`, s4.furnitureId === fid && !s4.cellId && shut === closed[sib.id], { p4, s4 });
          }
        }
        await act(page, 's.actions.back();');
        await settle(page);
        const after = await act(page, 'return s.scene.debugInfo().openCellId;');
        check(`${name}/${c.id} closes on back()`, after === null, { after });
        if ((c.kind === 'lid' || c.kind === 'door') && sibling(c)) {
          const shut = JSON.stringify(await act(page, 'return s.scene.debugMoverBox(p[0], p[1]);', fid, c.id));
          check(`${name}/${c.id} (grouped ${c.kind}) the shared front closes on back()`, shut === closed[c.id], { shut, closed: closed[c.id] });
        }
      }
    }
    check(`[${device} ${theme}] no console errors`, app.consoleErrors.length === 0, app.consoleErrors.slice(0, 5));
    console.log(`  draw calls / triangles (room + piece): ${cost.join(', ')}`);
  } finally {
    await app.close();
  }
}

// ---------------------------------------------------------------------------------------- thumbnails
async function thumbPass(list) {
  console.log(`\n[thumbnails] ${list.length} pieces`);
  await mkdir(path.join(OUT, 'thumbs'), { recursive: true });
  const app = await launchScene({ seed: seedFor(list) });
  const { page } = app;
  try {
    await cover(page, INSETS.desktop.half);
    const [firstName] = list[0];
    await act(page, 's.actions.switchRoom(p[0]); s.actions.selectFurniture(p[1]);', `r-${firstName}`, `v2-${firstName}`);
    await settle(page);
    const before = await page.screenshot();
    const renderBefore = await act(page, 'return s.scene.debugInfo().renderCount;');
    const t0 = Date.now();
    const results = await act(page, `
      const out = [];
      for (const [name, f, theme] of p[0]) {
        const t = performance.now();
        const url = await s.scene.renderThumbnail(f, { size: 160, theme });
        out.push({ name, theme, url, ms: performance.now() - t });
      }
      const again = await s.scene.renderThumbnail(p[0][0][1], { size: 160, theme: p[0][0][2] });
      return { out, cached: again === out[0].url };`,
    list.flatMap(([name, f]) => [[name, f, 'light'], ...(SUBSET.includes(name) ? [[name, f, 'dark']] : [])]));
    console.log(`  ${results.out.length} thumbnails in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
    check('thumbnail cache returns the same picture', results.cached);
    for (const r of results.out) {
      const ok = typeof r.url === 'string' && r.url.startsWith('data:image/png;base64,');
      check(`thumbnail ${r.name} ${r.theme} is a PNG data URL`, ok, typeof r.url);
      if (ok) await writeFile(path.join(OUT, 'thumbs', `${r.name}-${r.theme}.png`), Buffer.from(r.url.split(',')[1], 'base64'));
    }
    const bad = await act(page, 'return Promise.all([s.scene.renderThumbnail(null), s.scene.renderThumbnail({ type: "nope" })]);');
    check('renderThumbnail(null) → null; odd data → a string or null', bad[0] === null && (bad[1] === null || typeof bad[1] === 'string'), bad.map((x) => typeof x));
    const renderAfter = await act(page, 'return s.scene.debugInfo().renderCount;');
    check('thumbnails do not count as main-view renders', renderAfter === renderBefore, { renderBefore, renderAfter });
    // the main view after thumbnails: redraw it (setTheme re-applies the palette) and compare with before
    await act(page, 's.scene.setTheme("light");');
    await settle(page);
    const after = await page.screenshot();
    const diff = await page.evaluate(async ([a, b]) => {
      const load = async (u) => {
        const img = new Image();
        img.src = u;
        await img.decode();
        const c = document.createElement('canvas');
        c.width = img.naturalWidth;
        c.height = img.naturalHeight;
        const g = c.getContext('2d');
        g.drawImage(img, 0, 0);
        return g.getImageData(0, 0, c.width, c.height).data;
      };
      const [x, y] = await Promise.all([load(a), load(b)]);
      let n = 0;
      for (let i = 0; i < x.length; i += 4) if (x[i] !== y[i] || x[i + 1] !== y[i + 1] || x[i + 2] !== y[i + 2]) n += 1;
      return n;
    }, [`data:image/png;base64,${before.toString('base64')}`, `data:image/png;base64,${after.toString('base64')}`]);
    check('main view unchanged after thumbnails (redrawn)', diff === 0, { differingPixels: diff });
    // contact sheets to look at
    for (const theme of ['light', 'dark']) {
      const tiles = results.out.filter((r) => r.theme === theme && r.url);
      if (!tiles.length) continue;
      const sheet = await app.context.newPage();
      const bg = theme === 'dark' ? '#1a1f27' : '#fbfcfd';
      const ink = theme === 'dark' ? '#e6e9ee' : '#1d2430';
      await sheet.setContent(`<body style="margin:0;background:${bg};font:12px sans-serif;color:${ink}">
        <div style="display:grid;grid-template-columns:repeat(8,170px);gap:6px;padding:8px">${tiles.map((r) => `
          <figure style="margin:0;text-align:center"><img src="${r.url}" width="160" height="160" style="border:1px solid #8884;border-radius:8px">
          <figcaption>${r.name}</figcaption></figure>`).join('')}</div></body>`);
      await sheet.screenshot({ path: path.join(OUT, `thumbs-${theme}.png`), fullPage: true });
      await sheet.close();
    }
    check('[thumbnails] no console errors', app.consoleErrors.length === 0, app.consoleErrors.slice(0, 5));
  } finally {
    await app.close();
  }
}

// ------------------------------------------------------------------------------------- desk part matrix
// Every kind of applyDeskPart change on every desk preset (each alone, then seeded chains of three), drawn through
// renderThumbnail: each must build and draw (a PNG, no console errors). Contact sheet: thumbs-desk-parts.png.
const DESK_CHANGES = [
  { part: 'center', on: false }, { part: 'center', on: true },
  { part: 'pedestal', side: 'left', kind: 'drawer', n: 3 }, { part: 'pedestal', side: 'right', kind: 'drawer', n: 1 },
  { part: 'pedestal', side: 'right', kind: 'shelf', n: 3 }, { part: 'pedestal', side: 'left', kind: 'door', n: 1 },
  { part: 'pedestal', side: 'right', kind: null }, { part: 'pedestal', side: 'left', kind: null },
  { part: 'pedestal', side: 'right', w: 50 }, { part: 'pedestal', side: 'left', w: 30 },
  { part: 'hutch', on: true }, { part: 'hutch', on: true, n: 3 }, { part: 'hutch', on: true, d: 18 }, { part: 'hutch', on: false },
  { part: 'wagon', side: 'left' }, { part: 'wagon', side: 'right', n: 2 }, { part: 'wagon', side: null },
  { part: 'rack', side: 'right', n: 5 }, { part: 'rack', side: 'left', w: 45 }, { part: 'rack', side: null },
  { part: 'wing', side: 'right', w: 80 }, { part: 'wing', side: 'left' }, { part: 'wing', side: null },
  { part: 'topH', value: 76 }, { part: 'mainD', value: 50 }, { part: 'mirror' },
];

function deskVariants() {
  let seed = 7;
  const rand = () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };
  const label = (ch) => Object.entries(ch).map(([k, v]) => (k === 'part' ? v : `${k}=${v}`)).join(' ');
  const apply = (f, ch) => {
    const res = model.applyDeskPart(f, ch);
    return res.patch ? { ...f, ...res.patch } : null;
  };
  const out = [];
  let refused = 0;
  for (const key of model.PRESET_KEYS) {
    if (model.styleOf(key) !== 'desk') continue;
    const base = model.createFurniture(key);
    for (const ch of DESK_CHANGES) {
      const f = apply(base, ch);
      if (f && !model.validateFurniture(f).length) out.push([`${key}: ${label(ch)}`, f]);
      else refused += 1;
    }
    for (let k = 0; k < 6; k++) {
      let f = base;
      const names = [];
      for (let j = 0; j < 3; j++) {
        const ch = DESK_CHANGES[Math.floor(rand() * DESK_CHANGES.length)];
        const g = apply(f, ch);
        if (g) {
          f = g;
          names.push(label(ch));
        }
      }
      if (names.length && !model.validateFurniture(f).length) out.push([`${key}: ${names.join(' + ')}`, f]);
    }
  }
  return { list: out, refused };
}

async function partsPass() {
  const { list, refused } = deskVariants();
  console.log(`\n[desk parts] ${list.length} variants (${refused} single changes refused by the model, as expected)`);
  const app = await launchScene({ seed: seedFor(PIECES.slice(0, 1)) });
  const { page } = app;
  try {
    const t0 = Date.now();
    const out = await act(page, `
      const out = [];
      for (const [name, f] of p[0]) out.push({ name, url: await s.scene.renderThumbnail(f, { size: 128, theme: 'light' }) });
      return out;`, list);
    console.log(`  drawn in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
    for (const r of out) check(`desk part variant draws: ${r.name}`, typeof r.url === 'string' && r.url.startsWith('data:image/png'));
    const sheet = await app.context.newPage();
    await sheet.setContent(`<body style="margin:0;background:#fbfcfd;font:10px sans-serif;color:#1d2430">
      <div style="display:grid;grid-template-columns:repeat(10,136px);gap:4px;padding:6px">${out.map((r) => `
        <figure style="margin:0"><img src="${r.url ?? ''}" width="128" height="128" style="border:1px solid #8884;border-radius:6px">
        <figcaption style="height:26px;overflow:hidden">${r.name}</figcaption></figure>`).join('')}</div></body>`);
    await sheet.screenshot({ path: path.join(OUT, 'thumbs-desk-parts.png'), fullPage: true });
    await sheet.close();
    check('[desk parts] no console errors', app.consoleErrors.length === 0, app.consoleErrors.slice(0, 5));
  } finally {
    await app.close();
  }
}

// --------------------------------------------------------------------------------------------- run
await mkdir(OUT, { recursive: true });
const passes = [
  ['desktop-light', () => viewPass({ device: 'desktop', theme: 'light', list: pick, taps: true, suffix: '' })],
  ['desktop-dark', () => viewPass({ device: 'desktop', theme: 'dark', list: pick.filter(([n]) => only || SUBSET.includes(n)), taps: false, suffix: '-dark' })],
  ['phone-light', () => viewPass({ device: 'phone', theme: 'light', list: pick.filter(([n]) => only || SUBSET.includes(n)), taps: true, suffix: '-phone' })],
  ['thumbs', () => thumbPass(pick)],
  ['parts', () => partsPass()],
];
for (const [name, run] of passes) {
  if (passArg && !passArg.includes(name)) continue;
  const t0 = Date.now();
  await run();
  console.log(`  (${name}: ${((Date.now() - t0) / 1000).toFixed(1)} s)`);
}
console.log(`\n${checks - failures} of ${checks} checks passed`);
process.exitCode = failures ? 1 : 0;
