// View-mode test for the v2 furniture (SPEC §13.7) and ui.openPanel (§13.6): a room of the new kinds of furniture
// built by model.createFurniture (hanger rack, lidded box and basket, drawer case, study desk with its parts, loft
// bed, steel rack, chest bed, and from the 2026-11 round (design §7) two wagons, an open box and a file box, a glass
// case, beds with a 宮棚, a pipe bed, a bunk bed, a dresser and a wall shelf), on a phone (390×844, touch) and a
// desktop (1440×900). Checks each piece's front view in the panel and on its overview card (and, on the desktop, that
// the editor's minis draw the same picture; the glass case's shelf lines against its panes in both themes), taps cells
// in it, registers a thing on the hanger rack's rail, finds things by their part-prefixed places, and opens and closes
// a big panel (Escape, device back, 閉じる) with the focus going back. The desktop section also drives the マイ家具 and
// desk-part actions of the controller. Screenshots go to test/out/view-v2/.
// Exit code 1 on any failure.
//   node test/e2e/view-v2.mjs            both
//   node test/e2e/view-v2.mjs phone      only the sections whose name contains "phone"
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import * as model from '../../js/model.js';
import { launchApp, screenshot, sleep, OUT_DIR } from '../browser.mjs';

const only = process.argv[2] || '';
let failures = 0;
function check(label, ok, detail) {
  if (ok) console.log(`  ✓ ${label}`);
  else {
    failures += 1;
    console.log(`  ✗ ${label}${detail === undefined ? '' : `  → ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`}`);
  }
}

// WCAG contrast of two sRGB byte triples (null when one is missing).
function contrast(a, b) {
  if (!a || !b) return null;
  const lum = (c) => c.map((v) => v / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
    .reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
// The least contrast of a glass door's shelf lines and outlines against its pane (light: 1.57:1, with the default
// colour #5a4636).
const GLASS_LINES = 1.4;

// ------------------------------------------------------------------------------------------ the room

const T0 = 1793368800000;
const ROOM = { id: 'r-v2', name: '新しい家具の部屋', width: 1000, depth: 600, height: 240 };
// id, preset, position (cm, room centre at 0), name when the preset's is shared, and what the front view must show.
const PIECES = [
  { id: 'f-hanger', type: 'hangerrack', x: 180, z: 0, style: 'hanger' },
  { id: 'f-lidbox', type: 'lidbox', x: 80, z: 185, style: 'lidbox' },
  { id: 'f-basket', type: 'basket', x: 130, z: 186, style: 'lidbox', look: 'basket' },
  { id: 'f-case', type: 'drawercase', x: 30, z: 180, style: 'case' },
  { id: 'f-desk', type: 'studydesk', x: 30, z: -170, style: 'desk' },
  { id: 'f-loft', type: 'loftbed', x: -135, z: -145, style: 'loftbed' },
  { id: 'f-rack', type: 'steelrack', x: 140, z: -177, style: 'rack' },
  { id: 'f-bed', type: 'chestbed', x: -140, z: 150, style: 'bed' },
  { id: 'f-wagon', type: 'deskwagon', x: 30, z: -271, style: 'wagon' },
  { id: 'f-swagon', type: 'shelfwagon', x: 300, z: 100, style: 'wagon', name: '3段ワゴン' },
  { id: 'f-obox', type: 'openbox', x: 370, z: 100, style: 'bin' },
  { id: 'f-fbox', type: 'filebox', x: 420, z: 100, style: 'bin', look: 'file' },
  { id: 'f-glass', type: 'glasscase', x: 150, z: -280, style: 'box', look: 'glass' },
  { id: 'f-lift', type: 'liftbed', x: -370, z: 0, style: 'liftbed', name: '跳ね上げ式ベッド' },
  { id: 'f-miya', type: 'miyabed', x: -380, z: -250, style: 'pipebed', name: '宮棚付きベッド' },
  { id: 'f-pipe', type: 'pipebed', x: -130, z: -251, style: 'pipebed', name: 'パイプベッド' },
  { id: 'f-bunk', type: 'bunkbed', x: 370, z: 247, style: 'bunkbed' },
  { id: 'f-dresser', type: 'dresser', x: 260, z: -279.5, style: 'dresser' },
  { id: 'f-wall', type: 'wallshelf', x: 380, z: -292, style: 'box' },
];
// Things in some cells: [piece id, cell label, name].
const THINGS = [
  ['f-hanger', '下の棚', 'スニーカー'],
  ['f-lidbox', '箱の中', '年賀状'],
  ['f-basket', 'かごの中', '毛糸'],
  ['f-case', '1段目', 'ヘアゴム'],
  ['f-desk', 'センター引き出し', '定規'],
  ['f-desk', 'ワゴン・2段目', 'ホッチキス'],
  ['f-desk', '上棚・右', '英和辞書'],
  ['f-loft', 'ベッド下', 'スーツケース'],
  ['f-rack', '3段目', '工具箱'],
  ['f-bed', '1段目・左', '冬の掛け布団'],
  ['f-swagon', '2段目', '洗剤'],
  ['f-obox', '箱の中', 'タオル'],
  ['f-glass', '1段目・左', 'ミニカー'],
  ['f-lift', '足側', 'シーツ'],
  ['f-lift', '宮棚', 'めがね'],
  ['f-bunk', 'ベッド下', '寝袋'],
];

function buildSeed() {
  const furniture = {};
  const cellIds = {};
  PIECES.forEach((p, i) => {
    const f = model.createFurniture(p.type, { roomId: ROOM.id, ...(p.name ? { name: p.name } : {}) });
    Object.assign(f, { x: p.x, z: p.z, rotation: 0, createdAt: T0 + i, updatedAt: T0 + i });
    const errors = model.validateFurniture(f);
    if (errors.length) throw new Error(`${p.type}: ${errors.join(' / ')}`);
    furniture[p.id] = f;
    cellIds[p.id] = Object.fromEntries(model.storageCells(f).map((c) => [model.cellLabel(f, c.id), c.id]));
  });
  const items = {};
  THINGS.forEach(([fid, label, name], i) => {
    const cellId = cellIds[fid][label];
    if (!cellId) throw new Error(`no cell ${label} in ${fid}`);
    items[`i-${i + 1}`] = { roomId: ROOM.id, furnitureId: fid, cellId, name, note: '', photo: null, createdAt: T0 + 100 + i, updatedAt: T0 + 100 + i };
  });
  const { id, ...room } = ROOM;
  const rooms = { [id]: { ...room, floor: 'oak', wall: '#e6e3dc', order: 0, createdAt: T0, updatedAt: T0 } };
  return { seed: { rooms, furniture, items }, cellIds };
}

const { seed: SEED, cellIds: CELLS } = buildSeed();

// ------------------------------------------------------------------------------------------ helpers

const st = (page) => page.evaluate(() => {
  const s = window.__shimai.getState();
  return { selection: s.selection, query: s.query, mode: s.mode };
});
const act = (page, name, ...args) => page.evaluate(([n, a]) => window.__shimai.actions[n](...a), [name, args]);
const until = (page, fn, arg, timeout = 6000) => page.waitForFunction(fn, arg, { timeout }).then(() => true, () => false);
const visibleText = (page, sel) => page.evaluate((s) => Array.from(document.querySelectorAll(s))
  .filter((n) => n.getClientRects().length && !n.closest('[hidden]')).map((n) => n.textContent.trim()), sel);
const waitTitle = (page, text) => until(page, (t) => document.getElementById('pv-title')?.textContent.trim() === t, text);
const waitToast = (page, text) => until(page, (t) => Array.from(document.querySelectorAll('.toast')).some((n) => n.textContent.includes(t)), text);
const activeInfo = (page) => page.evaluate(() => {
  const a = document.activeElement;
  return { tag: a?.tagName, cls: String(a?.className ?? ''), id: a?.id, mark: a?.dataset?.mark ?? null, inModal: !!a?.closest('.modal-layer') };
});

// Two frames, every finite CSS animation, then a pause (see test/e2e/ui.mjs).
async function settle(page, ms = 350) {
  await page.evaluate(async () => {
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const running = document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations !== Infinity);
    await Promise.race([Promise.all(running.map((a) => a.finished.catch(() => {}))), new Promise((r) => setTimeout(r, 2500))]);
  });
  await sleep(ms);
}

async function shot(page, name) {
  await settle(page);
  await mkdir(path.join(OUT_DIR, 'view-v2'), { recursive: true });
  return screenshot(page, `view-v2/${name}`);
}

// What the furniture screen's front view draws, in px relative to its frame.
const elevInfo = (page) => page.evaluate(() => {
  const root = document.querySelector('[data-screen="furniture"] .elev');
  const frame = root?.querySelector('.elev-frame');
  if (!frame) return null;
  const fr = frame.getBoundingClientRect();
  const box = (n) => {
    const r = n.getBoundingClientRect();
    return { l: r.left - fr.left, r: r.right - fr.left, t: r.top - fr.top, b: r.bottom - fr.top, w: r.width, h: r.height };
  };
  const children = Array.from(frame.children);
  // The front view's colours, as a cell would paint them.
  const token = (name) => {
    const probe = document.createElement('span');
    probe.style.background = `var(${name})`;
    root.append(probe);
    const colour = getComputedStyle(probe).backgroundColor;
    probe.remove();
    return colour;
  };
  // a computed colour (it may be oklab()) as sRGB bytes, painted on a 1 px canvas; null when the canvas cannot read it
  const rgbOf = (colour) => {
    const g = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
    g.fillStyle = '#010203';
    g.fillStyle = colour;
    if (g.fillStyle === '#010203') return null;
    g.fillRect(0, 0, 1, 1);
    return Array.from(g.getImageData(0, 0, 1, 1).data.slice(0, 3));
  };
  return {
    style: root.dataset.style, look: root.dataset.look ?? null, parts: frame.classList.contains('is-parts'),
    frame: { w: fr.width, h: fr.height }, floor: getComputedStyle(frame, '::after').borderBottomStyle,
    tokens: { front: token('--front'), recess: token('--recess'), pane: token('--pane') },
    // a glass door's pane and the shelf lines and door outlines seen against it
    glassRgb: { pane: rgbOf(token('--pane')), line: rgbOf(token('--pane-line')) },
    cells: Array.from(frame.querySelectorAll('.elev-cell')).map((n) => ({
      c: n.dataset.c, kind: n.dataset.kind, face: n.dataset.face ?? null, aria: n.getAttribute('aria-label'),
      at: children.indexOf(n), ...box(n), bg: getComputedStyle(n).backgroundImage, color: getComputedStyle(n).backgroundColor,
      count: n.querySelector('.elev-count')?.textContent ?? '',
    })),
    shapes: Array.from(frame.querySelectorAll('.elev-shape')).map((n) => ({
      shape: Array.from(n.classList).find((c) => c !== 'elev-shape').replace('elev-', ''), role: n.dataset.role ?? null,
      at: children.indexOf(n), ...box(n),
    })),
    outside: children.map(box).filter((b) => b.l < -1 || b.t < -1 || b.r > fr.width + 1 || b.b > fr.height + 1),
    wide: document.documentElement.scrollWidth > innerWidth || Array.from(document.querySelectorAll('.pv-body'))
      .some((n) => n.scrollWidth > n.clientWidth + 1),
  };
});

// Each mini front view's drawing: its root's attributes and the frame's children in order (a cell's kind and face or
// a shape and its role, with the placed box), so the view mode's cards and the editor's minis compare one to one.
const miniSigs = (page, sel, idAttr) => page.evaluate(([s, ia]) => {
  const sig = (root) => {
    const frame = root.firstElementChild;
    const items = Array.from(frame.children, (n) => {
      const cls = Array.from(n.classList);
      const what = cls.some((c) => /(^|-)mini-cell$/.test(c)) ? `cell ${n.dataset.kind}${n.dataset.face ? ` ${n.dataset.face}` : ''}`
        : `${cls.find((c) => /mini-(?!shape)/.test(c))?.replace(/^(ed-)?mini-/, '')}${n.dataset.role ? ` ${n.dataset.role}` : ''}`;
      return `${what} @${n.style.left},${n.style.top},${n.style.width},${n.style.height}`;
    });
    return [root.closest(`[${ia}]`)?.getAttribute(ia), {
      style: root.dataset.style ?? null, look: root.dataset.look ?? null, parts: frame.classList.contains('is-parts'), items,
    }];
  };
  return Object.fromEntries(Array.from(document.querySelectorAll(s), sig));
}, [sel, idAttr]);

// The 段と仕切り preview of the selected piece in the editor.
const previewInfo = (page) => page.evaluate(() => {
  const root = document.querySelector('.ed-furnview .ed-layout .ed-front');
  if (!root) return null;
  const shapes = Array.from(root.querySelectorAll('.ed-front-shape'),
    (n) => Array.from(n.classList).find((c) => c !== 'ed-front-shape').replace('ed-front-', ''));
  // a glass door's pane and its shelf lines, as sRGB bytes (as elevInfo reads them)
  const rgb = (name) => {
    const probe = document.createElement('span');
    probe.style.background = `var(${name})`;
    root.append(probe);
    const colour = getComputedStyle(probe).backgroundColor;
    probe.remove();
    const g = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
    g.fillStyle = '#010203';
    g.fillStyle = colour;
    if (g.fillStyle === '#010203') return null;
    g.fillRect(0, 0, 1, 1);
    return Array.from(g.getImageData(0, 0, 1, 1).data.slice(0, 3));
  };
  return {
    style: root.dataset.style ?? null, look: root.dataset.look ?? null, shapes,
    cells: Array.from(root.querySelectorAll('.ed-front-cell')).map((n) => ({ kind: n.dataset.kind, face: n.dataset.face ?? null })),
    glassRgb: { pane: rgb('--pane'), line: rgb('--pane-line') },
  };
});

// The checks every front view must pass, then the piece's own ones.
function checkElevation(tag, p, v) {
  const f = SEED.furniture[p.id];
  const cells = model.storageCells(f);
  if (!v) {
    check(`${tag} ${p.type}: front view shown`, false, 'no .elev');
    return;
  }
  check(`${tag} ${p.type}: style ${p.style}${p.look ? ` / look ${p.look}` : ''}`, v.style === p.style && v.look === (p.look ?? null), [v.style, v.look]);
  check(`${tag} ${p.type}: one button per compartment (${cells.length})`, v.cells.length === cells.length
    && cells.every((c) => v.cells.some((n) => n.c === c.id && n.kind === c.kind)), v.cells.map((n) => `${n.c}/${n.kind}`));
  check(`${tag} ${p.type}: each names its kind`, v.cells.every((n) => n.aria?.includes(`（${model.CELL_KINDS[n.kind].label}）`)), v.cells.map((n) => n.aria));
  check(`${tag} ${p.type}: everything inside the frame`, v.outside.length === 0, v.outside);
  check(`${tag} ${p.type}: no horizontal scroll`, !v.wide);
  const shapes = (name, role) => v.shapes.filter((s) => s.shape === name && (role === undefined || s.role === role));
  const cellsTop = Math.min(...v.cells.map((n) => n.t));
  switch (p.type) {
    case 'hangerrack': {
      const hang = v.cells.find((n) => n.kind === 'hang');
      check(`${tag} hanger rack: the rail compartment is labelled ハンガー掛け`, hang?.aria?.startsWith('ハンガー（ハンガー掛け）'), hang?.aria);
      check(`${tag} hanger rack: a rail is drawn in it`, /gradient/.test(hang?.bg ?? ''), hang?.bg);
      check(`${tag} hanger rack: open below with two casters`, shapes('open').length === 1 && shapes('caster').length === 2, v.shapes);
      break;
    }
    case 'lidbox':
    case 'basket': {
      const lid = v.cells[0];
      check(`${tag} ${p.type}: one ふた compartment with a lid line`, v.cells.length === 1 && lid.kind === 'lid' && /gradient/.test(lid.bg), lid);
      break;
    }
    case 'studydesk': {
      const main = shapes('part', 'main')[0], wagon = shapes('part', 'wagon')[0], hutch = shapes('part', 'hutch')[0];
      const tops = shapes('top');
      check(`${tag} study desk: parts mode with main, wagon and hutch`, v.parts && main && wagon && hutch, v.shapes);
      check(`${tag} study desk: a thin top board`, tops.length >= 1 && tops.every((t) => t.h >= 1 && t.h <= v.frame.h * 0.05), tops);
      const top = tops[0];
      const hutchCells = v.cells.filter((n) => n.t < (top?.t ?? 0));
      check(`${tag} study desk: the hutch shelves sit above the top board`, hutchCells.length === 2 && hutchCells.every((n) => n.b <= top.t + 1), hutchCells);
      const wagonCells = v.cells.filter((n) => n.aria?.startsWith('ワゴン・'));
      check(`${tag} study desk: the wagon (a later part) is drawn over the main part, its drawers inside it`,
        wagon?.at > main?.at && wagonCells.length === 3 && wagonCells.every((n) => n.at > wagon.at && n.l >= wagon.l - 1
          && n.r <= wagon.r + 1 && n.t >= wagon.t - 1 && n.b <= wagon.b + 1), { wagon, wagonCells });
      check(`${tag} study desk: wagon on casters`, shapes('caster').length === 2, v.shapes);
      break;
    }
    case 'loftbed': {
      const mat = shapes('mattress')[0];
      check(`${tag} loft bed: the mattress lies on the top deck`, !!mat && mat.b <= cellsTop + 1 && mat.t < v.frame.h * 0.35, { mat, cellsTop, h: v.frame.h });
      check(`${tag} loft bed: open guard space above it`, shapes('open').some((s) => s.b <= mat.t + 1), v.shapes);
      break;
    }
    case 'chestbed': {
      const mat = shapes('mattress')[0];
      check(`${tag} chest bed: a mattress strip over the drawers`, !!mat && Math.abs(mat.b - cellsTop) <= 1.5 && mat.t <= 1, { mat, cellsTop });
      break;
    }
    case 'steelrack':
      check(`${tag} steel rack: open between the posts below the lowest shelf`, shapes('open').length === 1, v.shapes);
      break;
    case 'deskwagon':
    case 'shelfwagon': {
      // Its body lifted by the caster gap, the casters under it, as a desk's wagon part.
      const body = shapes('part', 'main')[0], open = shapes('open')[0], casters = shapes('caster');
      check(`${tag} ${p.type}: the body is the drawing (parts), lifted off the floor`, v.parts && shapes('part').length === 1 && body
        && body.t <= 1 && body.l <= 1 && body.r >= v.frame.w - 1 && body.b < v.frame.h - 2, { body, frame: v.frame });
      check(`${tag} ${p.type}: two casters in the open gap under it`, casters.length === 2 && open && open.at < body.at
        && Math.abs(open.t - body.b) <= 1 && open.b >= v.frame.h - 1 && casters.every((c) => c.at > body.at && c.t >= body.b - 1
        && c.b >= v.frame.h - 1) && casters[0].r < v.frame.w / 2 && casters[1].l > v.frame.w / 2, { open, casters });
      check(`${tag} ${p.type}: the compartments drawn over the body, inside it`, v.cells.every((n) => n.at > body.at
        && n.t >= body.t - 1 && n.b <= body.b + 1), v.cells);
      break;
    }
    case 'openbox':
    case 'filebox': {
      const wall = v.cells[0];
      check(`${tag} ${p.type}: the top row is the box's front wall, not the dark recess`, v.cells.length === 1 && wall.face === 'panel'
        && wall.kind === 'shelf' && wall.color !== v.tokens.recess && /linear-gradient/.test(wall.bg), wall);
      if (p.look === 'file') {
        check(`${tag} file box: the wall lower, its top cut on a slant (the inside above it)`, /^linear-gradient\(162deg/.test(wall.bg), wall.bg);
      } else {
        check(`${tag} open box: a solid panel with the rim line along its top`, wall.color === v.tokens.front && !/deg/.test(wall.bg), wall);
      }
      check(`${tag} ${p.type}: no extra shapes`, !v.parts && v.shapes.length === 0, v.shapes);
      break;
    }
    case 'glasscase': {
      // A pane per door column (one tall glass door in the 3D view) behind its door cells: the gaps between them are the
      // shelves seen through the glass.
      const panes = shapes('glass');
      const doors = v.cells.filter((n) => n.kind === 'door');
      check(`${tag} glass case: one pane per column of doors, behind them`, panes.length === 2 && panes.every((g) => {
        const own = doors.filter((n) => Math.abs(n.l - g.l) <= 1 && Math.abs(n.r - g.r) <= 1);
        return own.length === 5 && own.every((n) => n.at > g.at) && Math.abs(g.t - Math.min(...own.map((n) => n.t))) <= 1
          && Math.abs(g.b - Math.max(...own.map((n) => n.b))) <= 1;
      }), { panes, doors });
      check(`${tag} glass case: the doors tinted as glass`, doors.length === 10 && v.tokens.pane !== v.tokens.front
        && doors.every((n) => n.color === v.tokens.pane && n.bg === 'none'), { doors: doors.map((n) => n.color), tokens: v.tokens });
      const cr = contrast(v.glassRgb.pane, v.glassRgb.line);
      check(`${tag} glass case: the shelves and door outlines show against the panes (${cr?.toFixed(2)}:1)`, cr >= GLASS_LINES, v.glassRgb);
      check(`${tag} glass case: nothing else drawn`, !v.parts && v.shapes.length === 2, v.shapes);
      break;
    }
    case 'liftbed':
    case 'miyabed': {
      // A parts bed: the bed on its main part (its mattress up to the mattress top), the 宮棚 a box at +x up to H.
      const main = shapes('part', 'main')[0], miya = shapes('part', 'miya')[0], mats = shapes('mattress');
      const topPx = v.frame.h * (1 - model.bedTop(f) / f.height);
      const shelf = v.cells.find((n) => n.aria?.startsWith('宮棚（'));
      const under = v.cells.filter((n) => n !== shelf);
      check(`${tag} ${p.type}: a parts drawing: the bed and its 宮棚`, v.parts && main && miya && shapes('part').length === 2
        && miya.at > main.at, v.shapes);
      check(`${tag} ${p.type}: the 宮棚 a raised box at the head end (+x), floor to top`, miya.r >= v.frame.w - 1
        && Math.abs(miya.l - main.r) <= 1 && miya.t <= 1 && miya.b >= v.frame.h - 1, { miya, main });
      check(`${tag} ${p.type}: the main part up to the mattress top (bedTop)`, main.l <= 1 && main.b >= v.frame.h - 1
        && Math.abs(main.t - topPx) <= 1 && main.t > miya.t + 2, { main, topPx });
      check(`${tag} ${p.type}: one mattress, over the main part only, from the deck to the mattress top`, mats.length === 1
        && Math.abs(mats[0].l - main.l) <= 1 && Math.abs(mats[0].r - main.r) <= 1 && Math.abs(mats[0].t - topPx) <= 1
        && Math.abs(mats[0].b - Math.min(...under.map((n) => n.t))) <= 1.5, { mats, main, topPx });
      check(`${tag} ${p.type}: the 宮棚 cell in its box, above the mattress top`, !!shelf && shelf.at > miya.at
        && shelf.l >= miya.l - 1 && shelf.r <= miya.r + 1 && shelf.b <= topPx + 1, shelf);
      check(`${tag} ${p.type}: the bed's compartments under the mattress, in the main part`, under.length >= 1 && under.every((n) =>
        n.at > main.at && n.at < miya.at && n.l >= main.l - 1 && n.r <= main.r + 1 && n.t >= mats[0].b - 1), under);
      break;
    }
    case 'pipebed': {
      const mat = shapes('mattress')[0];
      check(`${tag} pipe bed: a mattress strip over the deck`, !v.parts && v.shapes.length === 1 && !!mat
        && Math.abs(mat.b - cellsTop) <= 1.5 && mat.t <= 1 && mat.l <= 1 && mat.r >= v.frame.w - 1, { mat, cellsTop });
      check(`${tag} pipe bed: open below the deck (ベッド下, a shelf)`, v.cells.length === 1 && v.cells[0].kind === 'shelf'
        && v.cells[0].color === v.tokens.recess && v.cells[0].b >= v.frame.h - 1, v.cells);
      break;
    }
    case 'bunkbed': {
      // Decks as the 3D view builds them: the lower on the ベッド下 cell (u), the upper at u + 0.55·(H − u).
      const mats = shapes('mattress').sort((a, b) => b.t - a.t), opens = shapes('open').sort((a, b) => b.t - a.t);
      const u = Math.max(...model.computeCells(f).map((c) => c.y1));
      const deckPx = v.frame.h * (1 - (u + 0.55 * (f.height - u)) / f.height);
      const cell = v.cells[0];
      check(`${tag} bunk bed: two decks, each with a mattress and open space above`, !v.parts && mats.length === 2
        && opens.length === 2 && v.shapes.length === 4, v.shapes);
      if (mats.length === 2 && opens.length === 2) {
        check(`${tag} bunk bed: the lower deck on the ベッド下 cell, open up to the upper deck`, mats[0].b < cell.t
          && mats[0].b > cell.t - v.frame.h * 0.12 && Math.abs(opens[0].b - mats[0].t) <= 1 && Math.abs(opens[0].t - deckPx) <= 1,
        { mats, opens, cell, deckPx });
        check(`${tag} bunk bed: the upper mattress on that deck, under the open guard and its top rail`, mats[1].b < deckPx
          && mats[1].b > deckPx - v.frame.h * 0.12 && Math.abs(opens[1].b - mats[1].t) <= 1 && opens[1].t >= 1, { mats, opens });
      }
      check(`${tag} bunk bed: ベッド下 open below the lower deck`, cell.kind === 'shelf' && cell.color === v.tokens.recess
        && cell.b >= v.frame.h - 1, cell);
      break;
    }
    case 'dresser': {
      const top = v.cells.reduce((a, n) => (n.t < a.t ? n : a));
      check(`${tag} dresser: the top cell a lid with its line, nothing else drawn`, top.kind === 'lid' && /gradient/.test(top.bg)
        && !v.parts && v.shapes.length === 0, { top, shapes: v.shapes });
      break;
    }
    case 'wallshelf':
      check(`${tag} wall shelf: drawn as it is, on the floor line`, !v.parts && v.shapes.length === 0 && v.floor === 'solid'
        && v.cells.length === 1 && v.cells[0].color === v.tokens.recess, { shapes: v.shapes, floor: v.floor });
      break;
    default:
      check(`${tag} ${p.type}: plain front (no extra shapes)`, !v.parts && v.shapes.length === 0, v.shapes);
  }
}

// The open big panel, measured.
const panelInfo = (page) => page.evaluate(() => {
  const layer = document.querySelector('.modal-panel:not(.is-closing)');
  const d = layer?.querySelector('.dialog');
  if (!d) return null;
  const r = d.getBoundingClientRect();
  const head = d.querySelector('.big-panel-head').getBoundingClientRect();
  const body = d.querySelector('.big-panel-body');
  const close = d.querySelector('.big-panel-close');
  const cr = close.getBoundingClientRect();
  return {
    x: r.x, y: r.y, w: r.width, h: r.height, vw: innerWidth, vh: innerHeight,
    role: d.getAttribute('role'), modal: d.getAttribute('aria-modal'),
    label: document.getElementById(d.getAttribute('aria-labelledby'))?.textContent,
    close: { label: close.getAttribute('aria-label'), w: cr.width, h: cr.height },
    headTop: head.top, bodyScroll: body.scrollHeight > body.clientHeight + 10, bodyOverflowX: body.scrollWidth > body.clientWidth + 1,
    inert: ['stage', 'panel', 'topbar'].every((id) => document.getElementById(id)?.inert === true),
    appModal: document.getElementById('app').hasAttribute('data-modal'),
    history: !!history.state?.shimai,
  };
});

// Opens a panel the way the editor will: 40 rows to scroll and a search field marked data-autofocus in the header.
async function openTestPanel(page) {
  return page.evaluate(() => {
    window.__panelLog = [];
    const rows = Array.from({ length: 40 }, (_, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'btn btn-secondary btn-block';
      b.textContent = `家具 ${i + 1}`;
      b.style.marginBottom = '8px';
      return b;
    });
    const field = document.createElement('input');
    field.type = 'search';
    field.className = 'input';
    field.setAttribute('aria-label', '家具を探す');
    field.setAttribute('data-autofocus', '');
    field.placeholder = '家具を探す';
    const p = window.__shimai.ui.openPanel({ title: 'すべての家具', body: rows, toolbar: field, onClose: (why) => window.__panelLog.push(why) });
    window.__panel = p;
    return { keys: Object.keys(p).sort(), bodyIsScroller: p.body?.classList.contains('big-panel-body'), el: p.el?.classList.contains('big-panel') };
  });
}

const panelGone = (page) => until(page, () => !document.querySelector('.modal-panel'));
const panelLog = (page) => page.evaluate(() => window.__panelLog.slice());

// Opener → panel → Escape / device back / 閉じる / close(): each closes it, says why once, and gives the focus back.
async function panelFlows(page, tag, { desktop, openerSel, expectTitle }) {
  const markOpener = () => page.evaluate((sel) => {
    const o = document.querySelector(sel);
    o.dataset.mark = 'opener';
    o.focus();
    return document.activeElement === o;
  }, openerSel);
  check(`${tag}: the opener takes focus`, await markOpener());
  const api = await openTestPanel(page);
  check(`${tag}: openPanel → { el, body, close, … }`, api.el && api.bodyIsScroller && ['body', 'close', 'el'].every((k) => api.keys.includes(k)), api);
  await settle(page);
  let p = await panelInfo(page);
  check(`${tag}: a modal dialog named by its title`, p?.role === 'dialog' && p.modal === 'true' && p.label === 'すべての家具', p);
  if (desktop) {
    check(`${tag}: a large centred dialog`, p.w >= 900 && p.w <= 1040 && Math.abs(p.x + p.w / 2 - p.vw / 2) <= 1
      && Math.abs(p.y + p.h / 2 - p.vh / 2) <= 1 && p.h >= 700, p);
  } else {
    check(`${tag}: full screen`, p.x === 0 && p.y === 0 && p.w === p.vw && p.h >= p.vh - 1, p);
  }
  check(`${tag}: 閉じる button, at least 44×44`, p.close.label === '閉じる' && p.close.w >= 44 && p.close.h >= 44, p.close);
  check(`${tag}: the page behind is inert`, p.inert && p.appModal, p);
  check(`${tag}: device back has an entry to take`, p.history, p);
  const a = await activeInfo(page);
  if (desktop) check(`${tag}: focus goes to the [data-autofocus] field`, a.tag === 'INPUT' && a.inModal, a);
  else check(`${tag}: focus is in the panel but not on a text field (no keyboard)`, a.inModal && a.tag !== 'INPUT' && a.tag !== 'TEXTAREA', a);
  check(`${tag}: the body scrolls, not sideways`, p.bodyScroll && !p.bodyOverflowX, p);
  await page.evaluate(() => { const b = document.querySelector('.big-panel-body'); b.scrollTop = b.scrollHeight; });
  await sleep(100);
  const p2 = await panelInfo(page);
  check(`${tag}: the header stays put while the body scrolls`, Math.abs(p2.headTop - p.headTop) < 0.5, [p.headTop, p2.headTop]);
  await shot(page, `${tag}-panel`);
  if (desktop) {
    for (let i = 0; i < 45; i += 1) await page.keyboard.press('Tab');
    check(`${tag}: Tab stays inside the panel`, (await activeInfo(page)).inModal, await activeInfo(page));
  }

  // Escape (from the search field, which does not use it).
  if (desktop) await page.focus('.big-panel input');
  await page.keyboard.press('Escape');
  check(`${tag}: Escape closes it`, await panelGone(page));
  check(`${tag}: …onClose('dismiss') once`, (await panelLog(page)).join() === 'dismiss', await panelLog(page));
  check(`${tag}: …focus back on the opener`, (await activeInfo(page)).mark === 'opener', await activeInfo(page));
  check(`${tag}: …the page is live again`, await page.evaluate(() => !document.getElementById('panel').inert && !document.getElementById('app').hasAttribute('data-modal')));

  // Device back.
  await markOpener();
  await openTestPanel(page);
  await settle(page);
  const before = await page.evaluate(() => document.getElementById('pv-title')?.textContent.trim());
  await page.goBack({ timeout: 5000 }).catch(() => null);
  check(`${tag}: device back closes it`, await panelGone(page));
  check(`${tag}: …onClose('dismiss')`, (await panelLog(page)).join() === 'dismiss', await panelLog(page));
  check(`${tag}: …and goes no further (same screen: ${expectTitle})`, before === expectTitle && await waitTitle(page, expectTitle), before);
  check(`${tag}: …focus back on the opener`, (await activeInfo(page)).mark === 'opener', await activeInfo(page));
  check(`${tag}: …still inside the app`, await page.evaluate(() => !!window.__shimai));

  // 閉じる.
  await markOpener();
  await openTestPanel(page);
  await settle(page);
  if (desktop) await page.click('.big-panel-close');
  else await page.tap('.big-panel-close');
  check(`${tag}: 閉じる closes it`, await panelGone(page));
  check(`${tag}: …focus back on the opener`, (await activeInfo(page)).mark === 'opener', await activeInfo(page));

  // close() from code; a second close() does nothing.
  await markOpener();
  await openTestPanel(page);
  const closed = await page.evaluate(() => {
    window.__panel.close();
    window.__panel.close();
    return window.__panel.closed;
  });
  check(`${tag}: close() closes it once ('close')`, closed && await panelGone(page) && (await panelLog(page)).join() === 'close', await panelLog(page));
  check(`${tag}: …focus back on the opener`, (await activeInfo(page)).mark === 'opener', await activeInfo(page));
  // The back entry the panel used is gone again, so one device back still walks up from the screen behind.
  await settle(page);
  check(`${tag}: …the screen behind keeps its own back entry`, await page.evaluate(() => history.state?.shimai === true));
  await page.evaluate(() => { delete document.querySelector('[data-mark="opener"]')?.dataset.mark; });
}

// ------------------------------------------------------------------------------------------ phone

// full: the whole flow; otherwise the front views only (the dark run).
async function phone({ scheme = 'light', full = true } = {}) {
  const tag = `phone-${scheme}`;
  console.log(`\n[${tag}] 390×844`);
  const app = await launchApp({ mobile: true, colorScheme: scheme, seed: SEED });
  const { page } = app;
  try {
    await until(page, () => window.__shimai.getState().sceneStatus !== 'loading', null, 20000);
    await settle(page, 500);
    check('room title', await waitTitle(page, ROOM.name));
    const cards = await page.evaluate(() => Array.from(document.querySelectorAll('.fcard')).map((n) => ({
      id: n.dataset.id, style: n.querySelector('.mini')?.dataset.style, parts: !!n.querySelector('.mini-frame.is-parts'),
      top: n.querySelectorAll('.mini-top').length, mat: n.querySelectorAll('.mini-mattress').length,
      cells: n.querySelectorAll('.mini-cell:not([data-kind="void"])').length, casters: n.querySelectorAll('.mini-caster').length,
      miya: n.querySelectorAll('.mini-part[data-role="miya"]').length, glass: n.querySelectorAll('.mini-glass').length,
      panel: n.querySelectorAll('.mini-cell[data-face="panel"]').length, look: n.querySelector('.mini')?.dataset.look ?? null,
    })));
    check('overview: a card per piece', cards.length === PIECES.length, cards.map((c) => c.id));
    check('overview: each card draws its piece', PIECES.every((p) => cards.find((c) => c.id === p.id)?.style === p.style), cards);
    const deskCard = cards.find((c) => c.id === 'f-desk');
    check('overview: the desk card shows its parts and top board', deskCard?.parts && deskCard.top >= 1 && deskCard.cells === 6, deskCard);
    check('overview: both beds show a mattress', ['f-loft', 'f-bed'].every((id) => cards.find((c) => c.id === id)?.mat === 1), cards);
    const card = (id) => cards.find((c) => c.id === id) ?? {};
    check('overview: the wagons stand on two casters', ['f-wagon', 'f-swagon'].every((id) => card(id).parts
      && card(id).casters === 2), cards);
    check('overview: the beds with a 宮棚 show it and one mattress', ['f-lift', 'f-miya'].every((id) => card(id).parts
      && card(id).miya === 1 && card(id).mat === 1), cards);
    check('overview: the pipe bed one mattress, the bunk bed two', card('f-pipe').mat === 1 && card('f-bunk').mat === 2, cards);
    check('overview: the boxes\' front walls, the glass case\'s panes', card('f-obox').panel === 1 && card('f-fbox').panel === 1
      && card('f-fbox').look === 'file' && card('f-glass').glass === 2 && card('f-glass').look === 'glass', cards);
    await page.evaluate(() => window.__shimai.ui.setSheet('full'));
    await shot(page, `${tag}-overview`);

    for (const p of PIECES) {
      await act(page, 'selectFurniture', p.id);
      const name = SEED.furniture[p.id].name;
      check(`${p.type}: furniture screen ${name}`, await waitTitle(page, name));
      await page.evaluate(() => window.__shimai.ui.setSheet('full'));
      await settle(page);
      checkElevation(tag, p, await elevInfo(page));
      await shot(page, `${tag}-${p.type}`);
    }
    if (!full) {
      check('no console errors', app.consoleErrors.length === 0, app.consoleErrors);
      return;
    }

    // Tapping cells in the front view.
    await act(page, 'selectFurniture', 'f-desk');
    await waitTitle(page, '学習机');
    await page.evaluate(() => window.__shimai.ui.setSheet('full'));
    await settle(page);
    await page.tap(`[data-screen="furniture"] .elev-cell[data-c="${CELLS['f-desk']['ワゴン・2段目']}"]`);
    check('tap the wagon\'s 2段目 → its screen', await waitTitle(page, 'ワゴン・2段目'));
    check('…lists ホッチキス', (await visibleText(page, '[data-screen="cell"] .tile-name')).includes('ホッチキス'));
    check('…breadcrumb room › 学習机', (await visibleText(page, '.crumb')).join('|') === `${ROOM.name}|学習机`);
    check('…the locator marks the wagon drawer', await page.evaluate((c) => document.querySelector('[data-screen="cell"] .cell-locator .elev-cell.is-selected')?.dataset.c === c, CELLS['f-desk']['ワゴン・2段目']));
    await shot(page, `${tag}-desk-wagon-cell`);
    await page.tap('.back-btn');
    check('back → 学習机', await waitTitle(page, '学習机'));
    await settle(page);
    await page.tap(`[data-screen="furniture"] .elev-cell[data-c="${CELLS['f-desk']['上棚・右']}"]`);
    check('tap 上棚・右 (the hutch) → its screen with 英和辞書', await waitTitle(page, '上棚・右')
      && (await visibleText(page, '[data-screen="cell"] .tile-name')).includes('英和辞書'));
    check('…kind chip 棚', (await visibleText(page, '[data-screen="cell"] .chip-kind')).join() === '棚');

    await act(page, 'selectFurniture', 'f-loft');
    await waitTitle(page, 'ロフトベッド');
    await settle(page);
    await page.tap(`[data-screen="furniture"] .elev-cell[data-c="${CELLS['f-loft']['ベッド下']}"]`);
    check('loft bed: tap ベッド下 → スーツケース', await waitTitle(page, 'ベッド下')
      && (await visibleText(page, '[data-screen="cell"] .tile-name')).includes('スーツケース'));

    await act(page, 'selectFurniture', 'f-basket');
    await waitTitle(page, 'ふた付きのかご');
    await settle(page);
    await page.tap(`[data-screen="furniture"] .elev-cell[data-c="${CELLS['f-basket']['かごの中']}"]`);
    check('basket: tap かごの中 → 毛糸, kind ふた', await waitTitle(page, 'かごの中')
      && (await visibleText(page, '[data-screen="cell"] .tile-name')).includes('毛糸')
      && (await visibleText(page, '[data-screen="cell"] .chip-kind')).join() === 'ふた');

    // Register a thing on the hanger rack's rail.
    const hangId = CELLS['f-hanger']['ハンガー'];
    await act(page, 'selectFurniture', 'f-hanger');
    await waitTitle(page, 'ハンガーラック');
    await page.evaluate(() => window.__shimai.ui.setSheet('full'));
    await settle(page);
    await page.tap(`[data-screen="furniture"] .elev-cell[data-c="${hangId}"]`);
    check('hanger rack: tap the rail → ハンガー', await waitTitle(page, 'ハンガー'));
    check('…kind chip ハンガー掛け', (await visibleText(page, '[data-screen="cell"] .chip-kind')).join() === 'ハンガー掛け');
    check('…nothing there yet', (await visibleText(page, '[data-screen="cell"] .empty-title')).length === 1);
    await page.tap('[data-act="add-item"]');
    check('form opens', await until(page, () => !!document.querySelector('.modal-sheet form.form')));
    await settle(page);
    const place = await page.evaluate(() => Array.from(document.querySelectorAll('.modal-sheet select')).map((s) => ({ value: s.value, text: s.selectedOptions[0]?.textContent })));
    check('…place preselected: ハンガーラック / ハンガー（ハンガー掛け）', place[0]?.value === 'f-hanger' && place[1]?.value === hangId
      && place[1]?.text === 'ハンガー（ハンガー掛け）', place);
    await page.fill('.modal-sheet input.input', 'ワンピース');
    await shot(page, `${tag}-hang-form`);
    await page.tap('.modal-sheet [type=submit]');
    check('toast 登録しました', await waitToast(page, '登録しました'));
    check('form closed', await until(page, () => !document.querySelector('.modal-sheet')));
    const saved = await page.evaluate(() => window.__shimai.getState().items.find((i) => i.name === 'ワンピース'));
    check('…stored on the rail', saved?.furnitureId === 'f-hanger' && saved?.cellId === hangId, saved);
    check('…tile on the cell screen', await until(page, () => Array.from(document.querySelectorAll('[data-screen="cell"] .tile-name')).some((n) => n.textContent === 'ワンピース')));
    await shot(page, `${tag}-hang-registered`);
    await page.tap('.back-btn');
    await waitTitle(page, 'ハンガーラック');
    await settle(page);
    const rail = (await elevInfo(page))?.cells.find((n) => n.c === hangId);
    check('…the rail counts 1 in the front view', rail?.aria === 'ハンガー（ハンガー掛け）、1個', rail?.aria);

    // Search finds things by their part-prefixed places.
    await page.tap('#search-input');
    await page.keyboard.type('ホッチキス', { delay: 30 });
    check('search ホッチキス → 1件', await until(page, () => document.querySelector('.pv-aside')?.textContent === '1件'));
    const row = await page.evaluate(() => {
      const r = document.querySelector('[data-screen="results"] .res-row');
      return { name: r?.querySelector('.res-name')?.textContent, loc: r?.querySelector('.res-loc')?.textContent };
    });
    check('…at 学習机 › ワゴン・2段目', row.name === 'ホッチキス' && row.loc === '学習机 › ワゴン・2段目', row);
    await shot(page, `${tag}-search`);
    await page.tap('[data-screen="results"] .res-row');
    check('tap result → item ホッチキス', await waitTitle(page, 'ホッチキス'));
    const sel = (await st(page)).selection;
    check('…in the wagon drawer', sel.furnitureId === 'f-desk' && sel.cellId === CELLS['f-desk']['ワゴン・2段目'], sel);
    check('…location text', (await visibleText(page, '.loc-text')).includes('学習机 › ワゴン・2段目'));
    await page.tap('.back-btn');
    await waitTitle(page, '「ホッチキス」の検索結果');
    await page.fill('#search-input', '辞書');
    check('search 辞書 → 学習机 › 上棚・右', await until(page, () => document.querySelector('[data-screen="results"] .res-loc')?.textContent === '学習机 › 上棚・右'));
    await page.fill('#search-input', 'ワンピース');
    check('search ワンピース → ハンガーラック › ハンガー', await until(page, () => document.querySelector('[data-screen="results"] .res-loc')?.textContent === 'ハンガーラック › ハンガー'));
    await page.tap('.search-clear');
    await page.evaluate(() => document.activeElement?.blur());

    // The big panel, opened from the furniture screen's back button.
    await act(page, 'selectFurniture', 'f-desk');
    await waitTitle(page, '学習机');
    await settle(page);
    await panelFlows(page, tag, { desktop: false, openerSel: '.back-btn', expectTitle: '学習机' });

    check('no console errors', app.consoleErrors.length === 0, app.consoleErrors);
    check('no requests to other hosts', app.blockedRequests.length === 0, app.blockedRequests);
  } finally {
    await app.close();
  }
}

// ------------------------------------------------------------------------------------------ desktop

async function desktop({ scheme = 'light' } = {}) {
  const tag = `desktop-${scheme}`;
  console.log(`\n[${tag}] 1440×900`);
  const app = await launchApp({ colorScheme: scheme, seed: SEED });
  const { page } = app;
  try {
    await until(page, () => window.__shimai.getState().sceneStatus !== 'loading', null, 20000);
    await settle(page, 500);
    const cardSigs = await miniSigs(page, '.fcard[data-id] .fcard-mini .mini', 'data-id');
    check('overview: a mini front view per piece', PIECES.every((p) => cardSigs[p.id]?.items.length > 0), Object.keys(cardSigs));
    for (const p of PIECES) {
      await act(page, 'selectFurniture', p.id);
      check(`${p.type}: furniture screen`, await waitTitle(page, SEED.furniture[p.id].name));
      await settle(page);
      checkElevation(tag, p, await elevInfo(page));
      if (['studydesk', 'hangerrack', 'loftbed', 'basket'].includes(p.type) || scheme === 'light') await shot(page, `${tag}-${p.type}`);
    }

    // Clicking cells, and the keyboard: arrows move between the desk's parts.
    await act(page, 'selectFurniture', 'f-desk');
    await waitTitle(page, '学習机');
    await settle(page);
    await page.click(`[data-screen="furniture"] .elev-cell[data-c="${CELLS['f-desk']['ワゴン・1段目']}"]`);
    check('click ワゴン・1段目 → its screen', await waitTitle(page, 'ワゴン・1段目'));
    await page.click('.back-btn');
    await waitTitle(page, '学習机');
    await settle(page);
    const center = CELLS['f-desk']['センター引き出し'];
    await page.focus(`[data-screen="furniture"] .elev-cell[data-c="${center}"]`);
    await page.keyboard.press('ArrowUp');
    const up = await page.evaluate(() => document.activeElement?.dataset.c);
    check('ArrowUp from センター引き出し reaches the hutch', [CELLS['f-desk']['上棚・左'], CELLS['f-desk']['上棚・右']].includes(up), up);
    await page.focus(`[data-screen="furniture"] .elev-cell[data-c="${center}"]`);
    await page.keyboard.press('ArrowDown');
    check('ArrowDown from センター引き出し reaches the wagon', await page.evaluate((c) => document.activeElement?.dataset.c === c, CELLS['f-desk']['ワゴン・1段目']));
    await page.keyboard.press('Enter');
    check('Enter opens it', await waitTitle(page, 'ワゴン・1段目'));
    await page.click('.back-btn');
    await waitTitle(page, '学習机');

    // The editor draws the same pictures (editor.js frontShapes is ui.js frontView's twin).
    await act(page, 'selectFurniture', null);
    await act(page, 'setMode', 'edit');
    check('edit mode', await until(page, () => !!window.__shimai.editor?.debugInfo?.().editing, null, 8000));
    await settle(page);
    const rowSigs = await miniSigs(page, '.ed-frow[data-fid] .ed-frow-mini .ed-mini', 'data-fid');
    const differ = PIECES.filter((p) => JSON.stringify(rowSigs[p.id]) !== JSON.stringify(cardSigs[p.id]));
    check('editor: each list row\'s mini is the overview card\'s picture (same cells, shapes, places, style, look)',
      differ.length === 0, differ.map((p) => ({ id: p.id, card: cardSigs[p.id], row: rowSigs[p.id] })));
    check('editor: the minis carry data-style', PIECES.every((p) => rowSigs[p.id]?.style === p.style), rowSigs);
    const count = (v, shape) => v.shapes.filter((x) => x === shape).length;
    for (const [id, want, ok] of [
      ['f-wagon', 'casters under the body, open below', (v) => count(v, 'caster') === 2 && count(v, 'open') === 1],
      ['f-obox', 'the front wall', (v) => v.cells.length === 1 && v.cells[0].face === 'panel'],
      ['f-glass', 'a pane per column', (v) => count(v, 'glass') === 2],
      ['f-lift', 'its main part with the mattress', (v) => v.shapes.join() === 'mattress' && v.cells.length === 2
        && v.cells.every((c) => c.kind === 'lid')],
      ['f-bunk', 'two decks', (v) => count(v, 'mattress') === 2 && count(v, 'open') === 2],
      ['f-dresser', 'plain', (v) => v.shapes.length === 0],
    ]) {
      await act(page, 'selectFurniture', id);
      const shown = await until(page, (fid) => window.__shimai.editor.debugInfo().furnitureId === fid
        && !document.querySelector('.ed-furnview')?.closest('[hidden]'), id);
      await settle(page, 150);
      const v = await previewInfo(page);
      const p = PIECES.find((x) => x.id === id);
      check(`editor: the ${p.type} preview carries data-style ${p.style}, ${want}`, shown && v?.style === p.style
        && v.look === (p.look ?? null) && ok(v), v);
      if (p.look === 'glass') {
        const cr = contrast(v?.glassRgb.pane, v?.glassRgb.line);
        check(`editor: the glass case preview's shelves and door outlines show against the panes (${cr?.toFixed(2)}:1)`,
          cr >= GLASS_LINES, v?.glassRgb);
      }
    }
    await act(page, 'selectFurniture', null);
    await act(page, 'setMode', 'view');
    check('back to view mode', await until(page, () => window.__shimai.getState().mode === 'view'));
    await settle(page);

    if (scheme === 'light') {
      await act(page, 'selectFurniture', 'f-hanger');
      await waitTitle(page, 'ハンガーラック');
      await settle(page);
      await panelFlows(page, tag, { desktop: true, openerSel: '.back-btn', expectTitle: 'ハンガーラック' });
      await controllerChecks(page);
    }

    check('no console errors', app.consoleErrors.length === 0, app.consoleErrors);
    check('no requests to other hosts', app.blockedRequests.length === 0, app.blockedRequests);
  } finally {
    await app.close();
  }
}

// マイ家具 (SPEC §13.4) and desk-part patches (§13.3) through the controller, as the editor will use them.
async function controllerChecks(page) {
  console.log('  [controller]');
  const r = await page.evaluate(async () => {
    const { actions, model, getState } = window.__shimai;
    const S = getState;
    const out = {};
    const err = (e) => ({ code: e?.code, message: e?.message, errors: e?.errors });
    const desk = S().furniture.find((f) => f.id === 'f-desk');
    out.saved = await actions.saveTemplate('f-desk');
    out.savedAgain = await actions.saveTemplate('f-desk');
    out.templates = S().templates.map((t) => ({ id: t.id, name: t.name, type: t.type, x: t.x, roomId: t.roomId, w: t.width, blocks: t.layout?.blocks?.length }));
    out.missing = await actions.saveTemplate('nope').then(() => 'resolved', err);
    const fid = await actions.addFurniture({ template: out.saved.id });
    const f = S().furniture.find((x) => x.id === fid);
    const deskCells = model.storageCells(desk).map((c) => c.id);
    out.added = {
      id: fid, selected: S().selection.furnitureId === fid, name: f?.name, type: f?.type, roomId: f?.roomId,
      parts: model.isPartsDesk(f), cells: model.storageCells(f).length, sameIds: model.storageCells(f).some((c) => deskCells.includes(c.id)),
      valid: model.validateFurniture(f).length === 0, overlaps: S().roomFurniture.some((o) => o.id !== fid && model.overlaps(o, f)),
    };
    out.addMissing = await actions.addFurniture({ template: 'nope' }).then(() => 'resolved', err);
    out.preset = await actions.addFurniture('lidbox').then((id) => S().furniture.find((x) => x.id === id)?.name, err);

    // A rack on the right of a desk standing against the right wall: it grows, and stays in the room.
    const room = S().room;
    await actions.moveFurniture(fid, { x: room.width / 2 - f.width / 2, z: 0 });
    const g0 = S().furniture.find((x) => x.id === fid);
    const res = model.applyDeskPart(g0, { part: 'rack', side: 'right' });
    out.rackPatch = { keys: Object.keys(res.patch ?? {}).sort(), note: res.note, errors: res.errors };
    out.rackResult = await actions.updateFurniture(fid, res.patch).then((v) => v === undefined ? 'undefined' : v, err);
    const g1 = S().furniture.find((x) => x.id === fid);
    const fp = model.footprint(g1);
    out.rack = { w0: g0.width, w1: g1.width, x0: g0.x, x1: g1.x, inside: fp.x1 <= room.width / 2 + 0.01 && fp.x0 >= -room.width / 2 - 0.01, parts: model.furnitureParts(g1).map((p) => p.role) };
    // The same change near no wall keeps the main top where it was (the piece grows to the rack's side).
    const free = await actions.addFurniture({ template: out.saved.id });
    await actions.moveFurniture(free, { x: 40, z: 80 });
    const h0 = S().furniture.find((x) => x.id === free);
    const top0 = model.deskTop(h0).rects[0];
    await actions.updateFurniture(free, model.applyDeskPart(h0, { part: 'rack', side: 'right' }).patch);
    const h1 = S().furniture.find((x) => x.id === free);
    const top1 = model.deskTop(h1).rects[0];
    const at = (g, rect) => model.localToRoom(g, (rect.x0 + rect.x1) / 2, (rect.z0 + rect.z1) / 2);
    out.anchor = { before: at(h0, top0), after: at(h1, top1), w0: h0.width, w1: h1.width };
    // Taking the part off again: the layout loses it, the size shrinks back.
    const res2 = model.applyDeskPart(h1, { part: 'rack', side: null });
    await actions.updateFurniture(free, res2.patch);
    const h2 = S().furniture.find((x) => x.id === free);
    out.removed = { w: h2.width, roles: model.furnitureParts(h2).map((p) => p.role), valid: model.validateFurniture(h2).length === 0 };
    // L字 on a desk against the front wall: deeper, pushed back inside the room.
    const wingId = await actions.addFurniture({ template: out.saved.id });
    await actions.moveFurniture(wingId, { x: -60, z: room.depth / 2 });
    const w1 = S().furniture.find((x) => x.id === wingId);
    const wing = model.applyDeskPart(w1, { part: 'wing', side: 'right' });
    out.wingKeys = Object.keys(wing.patch ?? {}).sort();
    await actions.updateFurniture(wingId, wing.patch);
    const w2 = S().furniture.find((x) => x.id === wingId);
    const fw = model.footprint(w2);
    out.wing = { d1: w1.depth, d2: w2.depth, z1: w1.z, z2: w2.z, inside: fw.z1 <= room.depth / 2 + 0.01 && fw.z0 >= -room.depth / 2 - 0.01
      && fw.x1 <= room.width / 2 + 0.01 && fw.x0 >= -room.width / 2 - 0.01 };
    // 上棚 off and on again: only the height changes, the piece stays where it is.
    const off = model.applyDeskPart(w2, { part: 'hutch', on: false });
    await actions.updateFurniture(wingId, off.patch);
    const w3 = S().furniture.find((x) => x.id === wingId);
    const on = model.applyDeskPart(w3, { part: 'hutch', on: true });
    await actions.updateFurniture(wingId, on.patch);
    const w4 = S().furniture.find((x) => x.id === wingId);
    out.hutch = { h2: w2.height, h3: w3.height, h4: w4.height, offKeys: Object.keys(off.patch ?? {}).sort(), note: on.note,
      still: w3.x === w2.x && w3.z === w2.z && w4.x === w2.x && w4.z === w2.z, roles: model.furnitureParts(w4).map((p) => p.role) };

    // A bad patch is refused with the model's message.
    out.badPatch = await actions.updateFurniture(free, { width: 9999 }).then(() => 'resolved', err);

    // Too big for a small room: refused with a Japanese message, nothing written.
    const small = await actions.addRoom({ name: 'せまい部屋', width: 120, depth: 120, height: 240 });
    actions.switchRoom(small);
    const sid = await actions.addFurniture({ template: out.saved.id });
    const s0 = S().furniture.find((x) => x.id === sid);
    const big = model.applyDeskPart(s0, { part: 'rack', side: 'right' });
    out.tooBig = await actions.updateFurniture(sid, big.patch).then(() => 'resolved', err);
    out.tooBigKept = S().furniture.find((x) => x.id === sid)?.width === s0.width;

    // Thumbnails: a data URL when the 3D view can draw one, null otherwise; never a throw.
    const thumb = await actions.furnitureThumbnail(s0, { size: 96 });
    out.thumb = thumb === null ? null : typeof thumb === 'string' ? thumb.slice(0, 22) : typeof thumb;
    out.thumbNull = await actions.furnitureThumbnail(null);
    out.thumbBad = await actions.furnitureThumbnail({ type: 'nope' }).then((v) => (v === null || typeof v === 'string' ? 'ok' : typeof v), () => 'rejected');

    await actions.deleteTemplate(out.savedAgain.id);
    await actions.deleteTemplate(out.savedAgain.id); // already gone is fine
    out.afterDelete = S().templates.map((t) => t.id);
    return out;
  });
  check('saveTemplate → { id, name } (学習机)', typeof r.saved?.id === 'string' && r.saved.name === '学習机', r.saved);
  check('…a second save gets a new name', r.savedAgain?.name && r.savedAgain.name !== '学習机' && r.savedAgain.name.startsWith('学習机'), r.savedAgain);
  check('…state.templates lists both, without a place', r.templates.length === 2 && r.templates.every((t) => t.type === 'studydesk' && t.x === undefined && t.roomId === undefined && t.blocks === 2), r.templates);
  check('…a missing piece: not_found', r.missing?.code === 'not_found' && /見つかりません/.test(r.missing.message), r.missing);
  check('addFurniture({ template }) adds a selected copy with fresh cell ids', r.added.selected && r.added.type === 'studydesk' && r.added.parts
    && r.added.cells === 6 && !r.added.sameIds && r.added.valid && !r.added.overlaps, r.added);
  check('…named uniquely in the room', r.added.name && r.added.name !== '学習机' && r.added.name.startsWith('学習机'), r.added.name);
  check('…a missing template: not_found with a Japanese message', r.addMissing?.code === 'not_found' && r.addMissing.message === 'このマイ家具は見つかりませんでした。ほかの画面で削除された可能性があります。', r.addMissing);
  check('…a preset key still works', r.preset === 'ふた付きの箱 2' || /^ふた付きの箱/.test(r.preset ?? ''), r.preset);
  check('desk part patch: { layout, width }', r.rackPatch.keys.join() === 'layout,width' && r.rackPatch.errors.length === 0, r.rackPatch);
  check('…updateFurniture resolves undefined', r.rackResult === 'undefined', r.rackResult);
  check('…grown against the wall it stays inside the room', r.rack.w1 > r.rack.w0 && r.rack.inside && r.rack.x1 < r.rack.x0 && r.rack.parts.includes('rack'), r.rack);
  check('…away from walls the main top stays where it was', Math.abs(r.anchor.before.x - r.anchor.after.x) < 0.11
    && Math.abs(r.anchor.before.z - r.anchor.after.z) < 0.11 && r.anchor.w1 > r.anchor.w0, r.anchor);
  check('…L字 against the front wall: deeper and pushed back inside', r.wingKeys.includes('depth') && r.wing.d2 > r.wing.d1
    && r.wing.inside && r.wing.z2 < r.wing.z1, { keys: r.wingKeys, ...r.wing });
  check('…上棚 off and on: the height follows, the place stays', r.hutch.offKeys.includes('height') && r.hutch.h3 < r.hutch.h2
    && r.hutch.h4 > r.hutch.h3 && r.hutch.still && r.hutch.roles.includes('hutch'), r.hutch);
  check('…taking the part off shrinks it back', r.removed.valid && !r.removed.roles.includes('rack') && r.removed.w === r.anchor.w0, r.removed);
  check('…a bad size is refused (invalid, the model\'s message)', r.badPatch?.code === 'invalid' && typeof r.badPatch.message === 'string' && r.badPatch.message.length > 0, r.badPatch);
  check('…too big for the room: invalid with the room size, nothing written', r.tooBig?.code === 'invalid'
    && r.tooBig.message === '部屋（横幅120cm・奥行き120cm）に収まらない大きさです。' && r.tooBigKept, r.tooBig);
  check('furnitureThumbnail → a data URL or null, never a throw', (r.thumb === null || r.thumb.startsWith('data:image/')) && r.thumbNull === null && r.thumbBad === 'ok', r);
  check('deleteTemplate removes it (twice is fine)', r.afterDelete.length === 1 && r.afterDelete[0] === r.saved.id, r.afterDelete);
}

// ------------------------------------------------------------------------------------------ run

const SECTIONS = [
  ['phone-light', () => phone({ scheme: 'light' })],
  ['phone-dark', () => phone({ scheme: 'dark', full: false })],
  ['desktop-light', () => desktop({ scheme: 'light' })],
  ['desktop-dark', () => desktop({ scheme: 'dark' })],
];

const started = Date.now();
for (const [name, fn] of SECTIONS) {
  if (only && !name.includes(only)) continue;
  try {
    await fn();
  } catch (error) {
    failures += 1;
    console.log(`  ✗ ${name} crashed: ${error.stack || error}`);
  }
}
console.log(`\n${failures ? `FAILED (${failures})` : 'PASSED'} in ${((Date.now() - started) / 1000).toFixed(1)} s`);
process.exit(failures ? 1 : 0);
