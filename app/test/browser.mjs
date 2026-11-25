// Launches the app in headless Chromium with the mock claude runtime (see SPEC §11).
//   const app = await launchApp({ mobile: true });   // waits until state.ready
//   await app.page.evaluate(() => window.__shimai.actions.setQuery('はさみ'));
//   assert.deepEqual(app.consoleErrors, []); await app.close();
import { createRequire } from 'node:module';
import { mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer, ROOT } from './server.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const HERE = path.dirname(fileURLToPath(import.meta.url));
const MOCK_PATH = path.join(HERE, 'mock-claude.js');
export const OUT_DIR = path.join(HERE, 'out');

const THREE_PREFIX = 'https://cdn.jsdelivr.net/npm/three@0.160.0/';
const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 '
  + '(KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
const TYPES = { '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json' };

let samplePromise = null;
export function loadSample() {
  samplePromise ??= readFile(path.join(HERE, 'fixtures', 'sample.json'), 'utf8').then(JSON.parse);
  return samplePromise;
}

// The sample room plus a 小物ケース (f-case, two drawers with one thing each) resting on the タンス.
export async function sampleWithCase() {
  const seed = structuredClone(await loadSample());
  seed.furniture['f-case'] = {
    roomId: 'sample-room', type: 'custom', name: '小物ケース', x: 60, z: -105, rotation: 0, width: 30, depth: 25, height: 20,
    restsOn: 'f-chest',
    layout: { rows: [{ h: 1, cells: [{ id: 'cs1', kind: 'drawer', w: 1 }] }, { h: 1, cells: [{ id: 'cs2', kind: 'drawer', w: 1 }] }] },
    color: '#f2f1ec', sample: true, createdAt: 1793368801000, updatedAt: 1793368801000,
  };
  seed.items['i-case-1'] = { roomId: 'sample-room', furnitureId: 'f-case', cellId: 'cs1', name: 'ボタン電池', note: '', photo: null, sample: true, createdAt: 1793368802000, updatedAt: 1793368802000 };
  seed.items['i-case-2'] = { roomId: 'sample-room', furnitureId: 'f-case', cellId: 'cs2', name: '予備の鍵', note: '', photo: null, sample: true, createdAt: 1793368803000, updatedAt: 1793368803000 };
  return seed;
}

// The sample room plus an 引き出しケース (f-dcase, three drawers, a thing in each of the first two) standing in the
// 押し入れ's 下段; withBasket adds a ふた付きのかご (f-basket, one thing in it) in the 本棚's 5段目.
export async function sampleInCloset({ withBasket = false } = {}) {
  const seed = structuredClone(await loadSample());
  const drawer = (id) => ({ h: 1, cells: [{ id, kind: 'drawer', w: 1 }] });
  seed.furniture['f-dcase'] = {
    roomId: 'sample-room', type: 'drawercase', name: '引き出しケース', x: -122.5, z: -9.5, rotation: 90, width: 26, depth: 35, height: 30,
    restsOn: 'f-closet', restsIn: 'cl3', layout: { rows: [drawer('dc1'), drawer('dc2'), drawer('dc3')] },
    color: '#eef0f2', sample: true, createdAt: 1793368801000, updatedAt: 1793368801000,
  };
  seed.items['i-dc-1'] = { roomId: 'sample-room', furnitureId: 'f-dcase', cellId: 'dc1', name: 'マスク', note: '', photo: null, sample: true, createdAt: 1793368802000, updatedAt: 1793368802000 };
  seed.items['i-dc-2'] = { roomId: 'sample-room', furnitureId: 'f-dcase', cellId: 'dc2', name: '使い捨てカイロ', note: '', photo: null, sample: true, createdAt: 1793368803000, updatedAt: 1793368803000 };
  if (withBasket) {
    seed.furniture['f-basket'] = {
      roomId: 'sample-room', type: 'basket', name: 'ふた付きのかご', x: -55, z: -118.5, rotation: 0, width: 38, depth: 27, height: 24,
      restsOn: 'f-bookshelf', restsIn: 'bs5', layout: { rows: [{ h: 1, cells: [{ id: 'bk1', kind: 'lid', w: 1, label: 'かごの中' }] }] },
      color: '#b98c58', sample: true, createdAt: 1793368804000, updatedAt: 1793368804000,
    };
    seed.items['i-bk-1'] = { roomId: 'sample-room', furnitureId: 'f-basket', cellId: 'bk1', name: 'はがき', note: '', photo: null, sample: true, createdAt: 1793368805000, updatedAt: 1793368805000 };
  }
  return seed;
}

// The sample room with an outline (the fixture ids; corners clockwise): L字 ('l'), 台形 ('trapezoid') or a corner cut
// off ('cut'), and the furniture where setRoomShape puts it (model.reshapeRoom: what the outline leaves outside moved
// to the nearest spot inside).
const SHAPES = {
  l: { outline: [['back', -180, -135], ['right', 180, -135], ['cl0001', 180, 25], ['cl0002', 40, 25], ['front', 40, 135], ['left', -180, 135]], moved: { 'f-desk': [150, -35] } },
  trapezoid: { outline: [['back', -180, -135], ['right', 90, -135], ['front', 180, 135], ['left', -180, 135]], moved: { 'f-colorbox': [104, -28.5], 'f-desk': [103.5, 55.5] } },
  cut: { outline: [['back', -180, -135], ['right', 180, -135], ['cc0001', 180, 55], ['front', 100, 135], ['left', -180, 135]], moved: { 'f-desk': [127.5, 17.5] } },
};
export async function sampleShaped(kind) {
  const shape = Object.hasOwn(SHAPES, kind) ? SHAPES[kind] : null;
  if (!shape) throw new Error(`sampleShaped: no shape "${kind}" (l, trapezoid, cut)`);
  const seed = structuredClone(await loadSample());
  seed.rooms['sample-room'].outline = shape.outline.map(([id, x, z]) => ({ id, x, z }));
  for (const [id, [x, z]] of Object.entries(shape.moved)) Object.assign(seed.furniture[id], { x, z });
  return seed;
}

// The sample room with sloped ceilings (design 2026-11-11), by default 屋根裏（片側が斜め）over its back wall: 120 cm
// at the wall, the flat 240 cm from 140 cm in (the 本棚 and the 押し入れ reach above it there).
export async function sampleSloped(slopes = [{ wall: 'back', low: 120, run: 140 }], kind = null) {
  const seed = kind ? await sampleShaped(kind) : structuredClone(await loadSample());
  seed.rooms['sample-room'].slopes = slopes;
  return seed;
}

// A box-like preset for launchApp({ extraPresets: TESTCASE }): added onto the selected piece, holds nothing itself.
export const TESTCASE = {
  testcase: {
    label: 'テストケース', placeOnTop: true, holdsOnTop: false,
    defaults: { name: 'テストケース', width: 20, depth: 20, height: 10, color: '#f2f1ec', rows: [{ h: 1, kinds: ['drawer'] }] },
  },
};

const PRESETS_START = 'export const PRESETS = deepFreeze({';

// js/model.js with more presets, inserted first into PRESETS.
async function modelWithPresets(presets) {
  const src = await readFile(path.join(ROOT, 'js', 'model.js'), 'utf8');
  const at = src.indexOf(PRESETS_START);
  if (at < 0) throw new Error(`extraPresets: "${PRESETS_START}" is not in js/model.js`);
  const end = at + PRESETS_START.length;
  const extra = Object.entries(presets).map(([key, def]) => `\n  ${JSON.stringify(key)}: ${JSON.stringify(def)},`).join('');
  return src.slice(0, end) + extra + src.slice(end);
}

async function installRoutes(context, baseUrl, blocked) {
  // Lowest priority (registered first): anything not served by us or routed below is a platform violation.
  await context.route('**/*', (route) => {
    const url = route.request().url();
    if (url.startsWith(baseUrl) || url.startsWith('data:') || url.startsWith('blob:')) return route.continue();
    blocked.push(url);
    return route.abort('blockedbyclient');
  });
  await context.route('https://fonts.googleapis.com/**', (route) =>
    route.fulfill({ status: 200, contentType: 'text/css', body: '' }));
  await context.route('https://fonts.gstatic.com/**', (route) =>
    route.fulfill({ status: 200, contentType: 'font/woff2', body: '' }));
  await context.route(`${THREE_PREFIX}**`, async (route) => {
    const rel = new URL(route.request().url()).pathname.slice('/npm/three@0.160.0/'.length);
    const file = path.join(ROOT, 'node_modules', 'three', path.normalize(rel));
    try {
      const body = await readFile(file);
      await route.fulfill({
        status: 200,
        body,
        headers: { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'access-control-allow-origin': '*' },
      });
    } catch {
      await route.fulfill({ status: 404, body: 'not found' });
    }
  });
}

function watchPage(page, consoleErrors) {
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(`[console] ${msg.text()}`);
  });
  page.on('pageerror', (error) => consoleErrors.push(`[pageerror] ${error.stack || error.message || error}`));
  return page;
}

/**
 * @param {object} o
 * @param {boolean} [o.mobile=false]  390×844 touch phone (dpr 3) instead of a 1440×900 desktop
 * @param {'sample'|object|null} [o.seed='sample']  data loaded into an empty mock db
 * @param {object|null} [o.mock={}]  mock config overrides (db/assets/user/canWrite/writable/…); null = no window.claude
 * @param {number} [o.port]  use an already running server on this port instead of starting one
 * @param {'light'|'dark'} [o.colorScheme='light'], @param {'reduce'|'no-preference'} [o.reducedMotion]
 * @param {{width:number,height:number}} [o.viewport], @param {number} [o.dpr]
 * @param {boolean} [o.wait=true]  wait for state.ready (or loadError) before resolving
 * @param {object} [o.extraPresets]  more presets for model.PRESETS ({ key: preset }), e.g. TESTCASE
 */
export async function launchApp({
  mobile = false, seed = 'sample', mock = {}, port, colorScheme = 'light', reducedMotion = 'no-preference',
  viewport, dpr, wait = true, headless = true, path: pagePath = '/', extraPresets = null,
} = {}) {
  const modelSource = extraPresets ? await modelWithPresets(extraPresets) : null;
  const server = port ? null : await startServer({ port: 0 });
  const baseUrl = server ? server.url : `http://127.0.0.1:${port}`;
  const browser = await chromium.launch({
    headless,
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  });
  const device = mobile
    ? { viewport: viewport || { width: 390, height: 844 }, deviceScaleFactor: dpr || 3, isMobile: true, hasTouch: true, userAgent: IPHONE_UA }
    : { viewport: viewport || { width: 1440, height: 900 }, deviceScaleFactor: dpr || 1 };
  const context = await browser.newContext({ ...device, colorScheme, reducedMotion, locale: 'ja-JP', timezoneId: 'Asia/Tokyo' });
  const blockedRequests = [];
  await installRoutes(context, baseUrl, blockedRequests);
  if (modelSource) {
    await context.route('**/js/model.js', (route) =>
      route.fulfill({ status: 200, body: modelSource, headers: { 'content-type': TYPES['.js'] } }));
  }

  if (mock === null) {
    await context.addInitScript({ content: 'window.__MOCK_CLAUDE__ = null;' });
  } else {
    const config = { db: true, user: true, canWrite: true, ...mock };
    if (seed === 'sample') config.seed = await loadSample();
    else if (seed && typeof seed === 'object') config.seed = seed;
    await context.addInitScript({ content: `window.__MOCK_CLAUDE__ = ${JSON.stringify(config)};` });
  }
  await context.addInitScript({ path: MOCK_PATH });

  const consoleErrors = [];
  const page = watchPage(await context.newPage(), consoleErrors);
  const url = baseUrl + pagePath;

  const close = async () => {
    await browser.close().catch(() => {});
    if (server) await server.close();
  };
  try {
    await page.goto(url);
    if (wait) await waitForReady(page);
  } catch (error) {
    await close();
    throw error;
  }
  return {
    browser, context, page, server, url, consoleErrors, blockedRequests, close,
    // Another page in the same context (shares the mock db, like a second device).
    async newPage({ goto = true, ready = true } = {}) {
      const p = watchPage(await context.newPage(), consoleErrors);
      if (goto) await p.goto(url);
      if (goto && ready) await waitForReady(p);
      return p;
    },
  };
}

export async function waitForReady(page, { timeout = 20000 } = {}) {
  await page.waitForFunction(() => {
    const s = window.__shimai?.getState?.();
    return !!s && (s.ready === true || !!s.loadError);
  }, null, { timeout });
  const loadError = await page.evaluate(() => window.__shimai.getState().loadError);
  if (loadError) throw new Error(`app failed to load: ${loadError}`);
}

export async function screenshot(page, name, options = {}) {
  await mkdir(OUT_DIR, { recursive: true });
  const file = path.join(OUT_DIR, `${name}.png`);
  await page.screenshot({ path: file, ...options });
  return file;
}

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
