// Pixel baseline for everything v1 already drew (SPEC §13.5: the sample room and the box / closet / legacy desk /
// bed pieces must stay pixel-identical while new styles are added). Uses the fake UI, so concurrent UI work cannot
// change the pictures, and reduced motion, so every shot is an exact end state.
//   node test/scene/baseline.mjs capture test/out/baseline-v1          screenshots (+ list.txt) into a folder
//   node test/scene/baseline.mjs capture <dir> only=legacy-desktop-light   one set only
//   node test/scene/baseline.mjs compare test/out/baseline-v1 test/out/baseline-v2   differing pixels per file
// compare exits 1 when any file differs or is missing.
import { createRequire } from 'node:module';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { launchScene, waitIdle, cover, storageCells, INSETS } from './lib.mjs';

const T = 1793368800000;
const row = (h, cells) => ({ h, cells: cells.map(([id, kind, w = 1, label]) => ({ id, kind, w, ...(label ? { label } : {}) })) });
const rows = (prefix, kinds) => kinds.map((r, i) => row(r[0], r[1].map((kind, j) => [`${prefix}${i + 1}${'abcdef'[j]}`, kind])));

// The v1 presets as their defaults were (fixed ids, so the per-piece wood offsets are the same on every run),
// plus the sample room's legacy desk grid.
const LEGACY = {
  'lg-closet': { type: 'closet', name: '押し入れ', x: -230, z: -220, rotation: 0, width: 170, depth: 80, height: 240, color: '#c9a97e',
    layout: { rows: [row(0.2, [['lc1', 'slide', 1, '天袋']]), row(0.42, [['lc2', 'slide', 1, '上段']]), row(0.38, [['lc3', 'slide', 1, '下段']])] } },
  'lg-bookshelf': { type: 'bookshelf', name: '本棚', x: -90, z: -245, rotation: 0, width: 80, depth: 30, height: 180, color: '#b98a5e',
    layout: { rows: rows('lb', [1, 1, 1, 1, 1].map((h) => [h, ['shelf']])) } },
  'lg-chest': { type: 'chest', name: 'タンス', x: 10, z: -237.5, rotation: 0, width: 90, depth: 45, height: 110, color: '#8b5e3c',
    layout: { rows: rows('lt', [[0.75, ['drawer', 'drawer']], [1, ['drawer']], [1, ['drawer']], [1, ['drawer']]]) } },
  'lg-wardrobe': { type: 'wardrobe', name: 'クローゼット', x: 120, z: -231, rotation: 0, width: 90, depth: 58, height: 180, color: '#d9c3a0',
    layout: { rows: rows('lw', [[5, ['door', 'door']], [1, ['drawer']]]) } },
  'lg-cabinet': { type: 'cabinet', name: 'キャビネット', x: 230, z: -240, rotation: 0, width: 80, depth: 40, height: 90, color: '#6e5242',
    layout: { rows: rows('lk', [[1.5, ['door', 'door']], [0.7, ['drawer', 'drawer']], [1, ['shelf']]]) } },
  'lg-colorbox': { type: 'colorbox', name: 'カラーボックス', x: 305.5, z: -100, rotation: 270, width: 42, depth: 29, height: 88, color: '#f2f1ec',
    layout: { rows: rows('lx', [1, 1, 1].map((h) => [h, ['shelf']])) } },
  'lg-desk': { type: 'desk', name: 'デスク', x: 290, z: 70, rotation: 270, width: 120, depth: 60, height: 72, color: '#d4b48c',
    layout: { rows: [
      row(0.22, [['ld1', 'drawer', 2, 'センター引き出し'], ['ld2', 'drawer', 1, '袖・1段目']]),
      row(0.39, [['ldv1', 'void', 2], ['ld3', 'drawer', 1, '袖・2段目']]),
      row(0.39, [['ldv2', 'void', 2], ['ld4', 'drawer', 1, '袖・3段目']]),
    ] } },
  'lg-bed': { type: 'bed', name: 'ベッド', x: -272.5, z: 110, rotation: 90, width: 195, depth: 95, height: 45, color: '#a67b5b',
    layout: { rows: [row(1, [['le1', 'drawer', 1, 'ベッド下・左'], ['le2', 'drawer', 1, 'ベッド下・右']])] } },
  'lg-custom': { type: 'custom', name: '家具', x: 40, z: 30, rotation: 0, width: 60, depth: 40, height: 90, color: '#c8a27c',
    layout: { rows: rows('lu', [[1, ['shelf']], [1, ['shelf']]]) } },
};

export const LEGACY_SEED = {
  rooms: { 'lg-room': { name: '旧プリセット', width: 640, depth: 520, height: 240, floor: 'oak', wall: '#e6e3dc', order: 0, createdAt: T, updatedAt: T } },
  furniture: Object.fromEntries(Object.entries(LEGACY).map(([id, f]) => [id, { roomId: 'lg-room', ...f, createdAt: T, updatedAt: T }])),
  items: {},
};

// [name, device, theme, seed, shots]
const SETS = [
  ['sample-desktop-light', 'desktop', 'light', 'sample', ['overview', 'focus', 'open', 'search', 'edit']],
  ['sample-desktop-dark', 'desktop', 'dark', 'sample', ['overview', 'focus', 'open', 'search']],
  ['sample-phone-light', 'phone', 'light', 'sample', ['overview', 'focus', 'open', 'search']],
  ['legacy-desktop-light', 'desktop', 'light', LEGACY_SEED, ['overview', 'focus', 'open', 'edit']],
  ['legacy-desktop-dark', 'desktop', 'dark', LEGACY_SEED, ['focus', 'open']],
  ['legacy-phone-light', 'phone', 'light', LEGACY_SEED, ['focus']],
];

const act = (page, src, ...params) => page.evaluate(([s, p]) => new Function('s', 'p', s)(window.__shimai, p), [src, params]);

async function captureSet(dir, [name, device, theme, seed, shots], list) {
  const mobile = device === 'phone';
  const app = await launchScene({ mobile, colorScheme: theme, reducedMotion: 'reduce', seed });
  const { page } = app;
  const shot = async (label) => {
    const file = `${name}-${label}.png`;
    await page.screenshot({ path: path.join(dir, file) });
    list.push(file);
  };
  const settle = async () => {
    await page.waitForTimeout(40);
    await waitIdle(page);
  };
  try {
    const ins = INSETS[device];
    const cells = await storageCells(page);
    const fids = [...new Set(cells.map((c) => c.fid))];
    if (shots.includes('overview')) {
      await cover(page, ins.peek);
      await act(page, 's.actions.back(); s.actions.back(); s.actions.back();');
      await settle();
      await shot('overview');
    }
    await cover(page, ins.half);
    if (shots.includes('focus')) {
      for (const fid of fids) {
        await act(page, 's.actions.selectFurniture(p[0]);', fid);
        await settle();
        await shot(`focus-${fid}`);
      }
    }
    if (shots.includes('open')) {
      for (const c of cells) {
        await act(page, 's.actions.selectCell(p[0], p[1]);', c.fid, c.cid);
        await settle();
        await shot(`open-${c.fid}-${c.cid}`);
      }
    }
    if (shots.includes('search')) {
      await cover(page, ins.peek);
      await act(page, 's.actions.back(); s.actions.back(); s.actions.back(); s.actions.setQuery(p[0]);', '布団');
      await settle();
      await shot('search');
      await act(page, 's.actions.clearQuery();');
      await settle();
    }
    if (shots.includes('edit')) {
      await cover(page, ins.half);
      await act(page, 's.actions.back(); s.actions.back(); s.actions.back(); s.actions.setMode("edit");');
      await settle();
      await act(page, 's.sceneCallbacks.onEditSelect(p[0]);', fids[2]);
      await settle();
      await shot('edit');
      await act(page, 's.actions.setCameraPreset("top");');
      await settle();
      await shot('edit-top');
      await act(page, 's.actions.setCameraPreset("perspective"); s.actions.setMode("view");');
      await settle();
    }
    if (app.consoleErrors.length) {
      console.log(`${name}: console errors`, app.consoleErrors);
      process.exitCode = 1;
    }
  } finally {
    await app.close();
  }
}

async function capture(dir, only) {
  await mkdir(dir, { recursive: true });
  const list = [];
  for (const set of SETS) {
    if (only && !only.includes(set[0])) continue;
    const t0 = Date.now();
    const n = list.length;
    await captureSet(dir, set, list);
    console.log(`${set[0]}: ${list.length - n} shots in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  }
  await writeFile(path.join(dir, only ? `list-${only.join('+')}.txt` : 'list.txt'), `${list.join('\n')}\n`);
}

// Decodes both PNGs in a page canvas and counts the pixels that differ (any channel).
async function compare(dirA, dirB) {
  const { chromium } = createRequire(import.meta.url)('playwright');
  const files = (await readdir(dirA)).filter((f) => f.endsWith('.png')).sort();
  const browser = await chromium.launch();
  const page = await browser.newPage();
  let bad = 0;
  let same = 0;
  try {
    for (const f of files) {
      let a;
      let b;
      try {
        [a, b] = await Promise.all([readFile(path.join(dirA, f)), readFile(path.join(dirB, f))]);
      } catch {
        console.log(`  ✗ ${f}: missing in ${dirB}`);
        bad += 1;
        continue;
      }
      if (a.equals(b)) {
        same += 1;
        continue;
      }
      const res = await page.evaluate(async ([ua, ub]) => {
        const load = async (u) => {
          const img = new Image();
          img.src = u;
          await img.decode();
          const c = document.createElement('canvas');
          c.width = img.naturalWidth;
          c.height = img.naturalHeight;
          const g = c.getContext('2d');
          g.drawImage(img, 0, 0);
          return g.getImageData(0, 0, c.width, c.height);
        };
        const [x, y] = await Promise.all([load(ua), load(ub)]);
        if (x.width !== y.width || x.height !== y.height) return { size: [x.width, x.height, y.width, y.height] };
        let n = 0;
        let max = 0;
        const box = [Infinity, Infinity, -Infinity, -Infinity];
        for (let i = 0; i < x.data.length; i += 4) {
          const d = Math.max(Math.abs(x.data[i] - y.data[i]), Math.abs(x.data[i + 1] - y.data[i + 1]), Math.abs(x.data[i + 2] - y.data[i + 2]));
          if (d) {
            n += 1;
            max = Math.max(max, d);
            const px = (i / 4) % x.width;
            const py = Math.floor(i / 4 / x.width);
            box[0] = Math.min(box[0], px);
            box[1] = Math.min(box[1], py);
            box[2] = Math.max(box[2], px);
            box[3] = Math.max(box[3], py);
          }
        }
        return { n, max, box, total: x.width * x.height };
      }, [`data:image/png;base64,${a.toString('base64')}`, `data:image/png;base64,${b.toString('base64')}`]);
      if (res.n === 0) {
        same += 1;
        continue;
      }
      bad += 1;
      const where = res.size ? '' : `in x ${res.box[0]}–${res.box[2]}, y ${res.box[1]}–${res.box[3]}`;
      console.log(`  ✗ ${f}: ${res.size ? `size ${res.size.join(' ')} (before w h, after w h)` : `${res.n} of ${res.total} pixels differ (max channel diff ${res.max}, ${where})`}`);
    }
  } finally {
    await browser.close();
  }
  console.log(`${same} of ${files.length} identical${bad ? `, ${bad} differ or are missing` : ''}`);
  process.exitCode = bad ? 1 : 0;
}

const [cmd, a, b] = process.argv.slice(2);
const only = process.argv.find((x) => x.startsWith('only='))?.slice(5).split(',') ?? null;
if (cmd === 'capture' && a) await capture(a, only);
else if (cmd === 'compare' && a && b) await compare(a, b);
else {
  console.log('usage: node test/scene/baseline.mjs capture <dir> [only=set,…] | compare <dirA> <dirB>');
  process.exitCode = 2;
}
