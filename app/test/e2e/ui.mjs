// UI test: drives the view-mode flows of SPEC §12 (scenarios 1–4, 7 and 8) through the panel, never through 3D taps,
// on a phone (390×844 and 360×740, touch) and a desktop (1440×900), light and dark, and checks keyboard use on the
// desktop. Screenshots of every screen go to test/out/ui-*.png. Exit code 1 on any failure.
//   node test/e2e/ui.mjs            all sections
//   node test/e2e/ui.mjs phone      only the sections whose name contains "phone"
import zlib from 'node:zlib';
import { launchApp, waitForReady, screenshot, sleep, sampleWithCase, sampleInCloset } from '../browser.mjs';

const only = process.argv[2] || '';
let failures = 0;
function check(label, ok, detail) {
  if (ok) console.log(`  ✓ ${label}`);
  else {
    failures += 1;
    console.log(`  ✗ ${label}${detail === undefined ? '' : `  → ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`}`);
  }
}

// ------------------------------------------------------------------------------------------ helpers

function crc32(buf) {
  let c = ~0;
  for (const b of buf) {
    c ^= b;
    for (let k = 0; k < 8; k += 1) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}

// A small RGB PNG (a striped "swimsuit" photo) without any dependency.
function makePng(width = 360, height = 270) {
  const row = width * 3 + 1;
  const raw = Buffer.alloc(row * height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const o = y * row + 1 + x * 3;
      const inSuit = Math.abs(x - width / 2) < width * 0.22 && y > height * 0.2 && y < height * 0.85;
      const stripe = Math.floor(y / 14) % 2 === 0;
      const [r, g, b] = inSuit ? (stripe ? [44, 79, 134] : [232, 195, 90]) : [214, 228, 236];
      raw[o] = r; raw[o + 1] = g; raw[o + 2] = b;
    }
  }
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([len, body, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

const PHOTO = { name: 'mizugi.png', mimeType: 'image/png', buffer: makePng() };

const info = (page) => page.evaluate(() => window.__shimai.ui.debugInfo());
const st = (page) => page.evaluate(() => {
  const s = window.__shimai.getState();
  return { selection: s.selection, query: s.query, mode: s.mode, items: s.items.length, canWrite: s.canWrite, storeKind: s.storeKind };
});
const act = (page, name, ...args) => page.evaluate(([n, a]) => window.__shimai.actions[n](...a), [name, args]);
const title = (page) => page.evaluate(() => document.getElementById('pv-title')?.textContent.trim());
const until = (page, fn, arg, timeout = 6000) => page.waitForFunction(fn, arg, { timeout }).then(() => true, () => false);
const visibleText = (page, sel) => page.evaluate((s) => Array.from(document.querySelectorAll(s))
  .filter((n) => n.getClientRects().length && !n.closest('[hidden]')).map((n) => n.textContent.trim()), sel);
const activeInfo = (page) => page.evaluate(() => {
  const a = document.activeElement;
  return { tag: a?.tagName, id: a?.id, cls: a?.className, act: a?.dataset?.act, text: a?.textContent?.trim().slice(0, 30), inModal: !!a?.closest('.modal-layer') };
});

// Two frames, then every finite CSS animation/transition (the animation clock only advances with frames, which
// the 3D view can make slow in a headless browser), then a pause.
async function settle(page, ms = 450) {
  await page.evaluate(async () => {
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const running = document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations !== Infinity);
    await Promise.race([Promise.all(running.map((a) => a.finished.catch(() => {}))), new Promise((r) => setTimeout(r, 2500))]);
  });
  await sleep(ms);
}

async function shot(page, name) {
  await settle(page);
  await screenshot(page, `ui-${name}`);
}

async function waitTitle(page, text) {
  return until(page, (t) => document.getElementById('pv-title')?.textContent.trim() === t, text);
}

async function waitToast(page, text) {
  return until(page, (t) => Array.from(document.querySelectorAll('.toast')).some((n) => n.textContent.includes(t)), text);
}

// A one-finger vertical drag through the Chrome DevTools protocol (real touch events).
async function touchDrag(page, x, y, dy, steps = 14) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  for (let i = 1; i <= steps; i += 1) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y + (dy * i) / steps }] });
    await sleep(16);
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
  await sleep(500);
}

// No horizontal scrolling anywhere and nothing (but dialogs) over the top bar.
async function layoutChecks(page, label) {
  const r = await page.evaluate(() => {
    const doc = document.documentElement;
    const wide = [doc, document.body, ...document.querySelectorAll('.pv-body, .editor-root, .form-body')]
      .filter((n) => n.getClientRects().length && n.scrollWidth > n.clientWidth + 1)
      .map((n) => `${n.className || n.tagName} ${n.scrollWidth}>${n.clientWidth}`);
    const bar = document.querySelector('.topbar-inner').getBoundingClientRect();
    const panel = document.getElementById('panel').getBoundingClientRect();
    const layout = document.getElementById('app').dataset.layout;
    const overlap = layout === 'mobile' ? panel.top < bar.bottom : panel.left < bar.right && panel.top < bar.bottom;
    return { wide, overlap, barBottom: Math.round(bar.bottom), panelTop: Math.round(panel.top), innerWidth, docWidth: doc.scrollWidth };
  });
  check(`${label}: no horizontal scroll`, r.wide.length === 0 && r.docWidth <= r.innerWidth, r);
  check(`${label}: the panel stays clear of the top bar`, !r.overlap, r);
}

async function insetsMatch(page, label) {
  const r = await page.evaluate(() => {
    const ui = window.__shimai.ui.debugInfo();
    const app = document.getElementById('app');
    const panel = document.getElementById('panel').getBoundingClientRect();
    const bar = document.querySelector('.topbar-inner').getBoundingClientRect();
    return { insets: ui.insets, sheet: ui.sheet, layout: app.dataset.layout, h: app.clientHeight, w: app.clientWidth,
      panelTop: panel.top, panelLeft: panel.left, barBottom: bar.bottom };
  });
  const i = r.insets || {};
  const ok = r.layout === 'mobile'
    ? Math.abs(i.bottom - (r.h - r.panelTop)) <= 2 && Math.abs(i.top - r.barBottom) <= 2
    : Math.abs(i.right - (r.w - r.panelLeft)) <= 2 && Math.abs(i.top - r.barBottom) <= 2;
  check(`${label}: reported insets match the covered area`, ok, r);
}

// ------------------------------------------------------------------------------------------ phone

async function phoneFlows({ scheme = 'light' } = {}) {
  const tag = `phone-${scheme}`;
  console.log(`\n[${tag}] 390×844`);
  const app = await launchApp({ mobile: true, colorScheme: scheme });
  const { page } = app;
  try {
    await until(page, () => window.__shimai.getState().sceneStatus !== 'loading', null, 20000);
    await settle(page, 700);

    // Overview at peek.
    check('overview: room title', await waitTitle(page, 'サンプルの部屋'));
    check('overview: hint copy', (await visibleText(page, '.hint')).includes('家具をタップすると、引き出しや棚を選べます'));
    check('overview: 6 furniture cards', (await visibleText(page, '.fcard')).length === 6);
    check('overview: 6 recent things', (await visibleText(page, '[data-screen="overview"] .tiles .tile')).length === 6);
    check('overview: sheet starts at peek', (await info(page)).sheet === 'peek', await info(page));
    await insetsMatch(page, 'peek');
    await layoutChecks(page, 'overview');
    await shot(page, `${tag}-overview`);

    // Dragging the sheet by its handle snaps it open and closed.
    const handle = await page.locator('.sheet-handle').boundingBox();
    await touchDrag(page, handle.x + handle.width / 2, handle.y + handle.height / 2, -560);
    check('drag up → sheet full', (await info(page)).sheet === 'full', await info(page));
    await insetsMatch(page, 'full');
    await layoutChecks(page, 'full sheet');
    await shot(page, `${tag}-overview-full`);
    const h2 = await page.locator('.sheet-handle').boundingBox();
    await touchDrag(page, h2.x + h2.width / 2, h2.y + h2.height / 2, 260);
    check('drag down → sheet half', (await info(page)).sheet === 'half', await info(page));
    await insetsMatch(page, 'half');
    // Content drag at the top of a list pulls the sheet (Maps-like).
    const body = await page.locator('.pv-body').boundingBox();
    await touchDrag(page, body.x + body.width / 2, body.y + 80, -300);
    check('dragging the list up at its top grows the sheet', (await info(page)).sheet === 'full', await info(page));

    // Scenario 1 through the panel: タンス → elevation → 2段目 → Tシャツ.
    await page.tap('.fcard[data-id="f-chest"]');
    check('tap タンス card → furniture screen', await waitTitle(page, 'タンス'));
    check('…selection is f-chest', (await st(page)).selection.furnitureId === 'f-chest');
    const cells = await visibleText(page, '[data-screen="furniture"] .elev-cell .tape-text');
    check('…elevation shows 5 taped cells', cells.length === 5 && cells.includes('2段目'), cells);
    check('…dimensions in mono', (await visibleText(page, '.dims.mono')).some((t) => t.includes('W90 × D45 × H110 cm')));
    await layoutChecks(page, 'furniture');
    await shot(page, `${tag}-furniture`);
    await page.tap('[data-screen="furniture"] .elev-cell[data-c="ch2"]');
    check('tap 2段目 → cell screen', await waitTitle(page, '2段目'));
    check('…breadcrumb サンプルの部屋 › タンス', (await visibleText(page, '.crumb')).join('|') === 'サンプルの部屋|タンス');
    check('…items list shows Tシャツ', (await visibleText(page, '[data-screen="cell"] .tile-name')).includes('Tシャツ'));
    check('…サンプル chip on a sample thing', (await visibleText(page, '[data-screen="cell"] .chip-sample')).length >= 1);
    check('…the locator fills in 2段目', await page.evaluate(() => {
      const box = document.querySelector('[data-screen="cell"] .cell-locator').getBoundingClientRect();
      const on = document.querySelector('[data-screen="cell"] .cell-locator .elev-cell.is-selected')?.dataset.c;
      return on === 'ch2' && box.width >= 44 && box.height >= 44;
    }));
    await shot(page, `${tag}-cell`);

    // Item detail.
    await page.tap('[data-screen="cell"] .tile');
    check('tap Tシャツ → item screen', await waitTitle(page, 'Tシャツ'));
    check('…location text', (await visibleText(page, '.loc-text')).includes('タンス › 2段目'));
    check('…3Dで場所を見る', (await visibleText(page, '[data-act="show-3d"]')).includes('3Dで場所を見る'));
    check('…編集 / 移動 / 削除', (await visibleText(page, '.item-actions .btn')).join('|') === '編集|移動|削除');
    await shot(page, `${tag}-item`);
    await page.tap('[data-act="show-3d"]');
    check('3Dで場所を見る lowers the sheet to peek', await until(page, () => window.__shimai.ui.debugInfo().sheet === 'peek'));

    // Back button walks up.
    await page.evaluate(() => window.__shimai.ui.setSheet('half'));
    await settle(page);
    await page.tap('.back-btn');
    check('back → cell', await waitTitle(page, '2段目'));
    await page.tap('.back-btn');
    check('back → furniture', await waitTitle(page, 'タンス'));

    // Scenario 3: search, caret survives, clear returns to the previous screen.
    await page.tap('#search-input');
    await page.evaluate(() => { document.getElementById('search-input').__mark = 1; });
    await page.keyboard.type('単3', { delay: 40 });
    check('search: results title', await waitTitle(page, '「単3」の検索結果'));
    check('…finds 乾電池（単3）', (await visibleText(page, '.res-name')).includes('乾電池（単3）'));
    const caret = await page.evaluate(() => {
      const i = document.getElementById('search-input');
      return { same: i.__mark === 1, focused: document.activeElement === i, at: i.selectionStart, len: i.value.length };
    });
    check('…the field was never recreated and the caret stayed at the end', caret.same && caret.focused && caret.at === caret.len, caret);
    check('…sheet opened full while typing', (await info(page)).sheet === 'full');
    await page.tap('.search-clear');
    check('clear → back to the previous screen (タンス)', await waitTitle(page, 'タンス'));
    check('…query is empty', (await st(page)).query === '');

    await page.tap('#search-input');
    await page.keyboard.type('はさみ', { delay: 40 });
    check('search はさみ → 1件', await until(page, () => document.querySelector('.pv-aside')?.textContent === '1件'));
    const row = await page.evaluate(() => {
      const r = document.querySelector('[data-screen="results"] .res-row');
      return { name: r?.querySelector('.res-name')?.textContent, mark: r?.querySelector('mark')?.textContent, loc: r?.querySelector('.res-loc')?.textContent };
    });
    check('…ハサミ at デスク › センター引き出し, match marked', row.name === 'ハサミ' && row.mark === 'ハサミ' && row.loc === 'デスク › センター引き出し', row);
    await layoutChecks(page, 'results');
    await shot(page, `${tag}-results`);
    await page.tap('[data-screen="results"] .res-row');
    check('tap result → item ハサミ revealed', await waitTitle(page, 'ハサミ'));
    const sel = (await st(page)).selection;
    check('…desk drawer selected', sel.furnitureId === 'f-desk' && sel.cellId === 'dk1' && sel.itemId === 'i-017', sel);
    check('…keyboard closed (search blurred)', !(await page.evaluate(() => document.activeElement?.id === 'search-input')));
    check('…back button leads to 検索結果', (await visibleText(page, '.back-btn .back-text')).includes('検索結果'));
    await shot(page, `${tag}-revealed`);
    await page.tap('.back-btn');
    check('back → results again', await waitTitle(page, '「はさみ」の検索結果'));
    await page.fill('#search-input', 'zzzz');
    check('no results copy', await until(page, () => document.querySelector('[data-screen="results"] .empty-title')?.textContent === '見つかりませんでした。別の言葉でも探してみてください。'));
    await shot(page, `${tag}-noresults`);
    await page.tap('.search-clear');
    await page.evaluate(() => document.activeElement?.blur());

    // Scenario 2: register 水着 with a photo from the panel.
    await act(page, 'selectCell', 'f-chest', 'ch2');
    check('cell 2段目 again', await waitTitle(page, '2段目'));
    await page.tap('[data-act="add-item"]');
    check('form opens full screen', await until(page, () => !!document.querySelector('.modal-sheet form.form')));
    check('…#app[data-modal] while open', await page.evaluate(() => document.getElementById('app').hasAttribute('data-modal')));
    await settle(page, 400);
    const form = await page.evaluate(() => {
      const f = document.querySelector('.modal-sheet .dialog').getBoundingClientRect();
      const inputs = document.querySelectorAll('.modal-sheet input[type=file]');
      return { w: f.width, h: f.height, x: f.x, y: f.y, cam: inputs[0]?.getAttribute('capture'), accept: inputs[0]?.accept,
        place: Array.from(document.querySelectorAll('.modal-sheet select')).map((s) => s.value) };
    });
    check('…covers the screen', form.x === 0 && form.y === 0 && form.w === 390 && form.h >= 840, form);
    check('…camera input uses capture=environment', form.cam === 'environment' && form.accept === 'image/*', form);
    check('…place preselected (タンス / 2段目)', form.place.join('|') === 'f-chest|ch2', form.place);
    await shot(page, `${tag}-form-empty`);
    await page.tap('.modal-sheet [type=submit]');
    check('empty name → inline error', await until(page, () => document.querySelector('.modal-sheet .field-foot .field-msg.is-error')?.textContent === '名前を入力してください'));
    check('…and the name field is focused and marked invalid', await page.evaluate(() => document.activeElement?.matches('.modal-sheet input.input[aria-invalid="true"]')));
    await shot(page, `${tag}-form-error`);
    await page.locator('.modal-sheet input[type=file]').nth(1).setInputFiles(PHOTO);
    check('photo preview shows the picked image', await until(page, () => document.querySelector('.pf-preview')?.dataset.state === 'image'));
    await page.fill('.modal-sheet input.input', '水着');
    await shot(page, `${tag}-form-filled`);
    await page.tap('.modal-sheet [type=submit]');
    check('toast 登録しました', await waitToast(page, '登録しました'));
    check('form closed', await until(page, () => !document.querySelector('.modal-sheet')));
    const tile = await page.evaluate(() => {
      const t = Array.from(document.querySelectorAll('[data-screen="cell"] .tile')).find((n) => n.textContent.includes('水着'));
      const img = t?.querySelector('img');
      return { found: !!t, src: img?.getAttribute('src'), loaded: !!t?.querySelector('.thumb.is-loaded') };
    });
    check('tile 水着 with a photo from /_blob/', tile.found && /^\/_blob\//.test(tile.src || ''), tile);
    check('…thumbnail loaded', await until(page, () => !!Array.from(document.querySelectorAll('[data-screen="cell"] .tile'))
      .find((n) => n.textContent.includes('水着'))?.querySelector('.thumb.is-loaded')));
    await shot(page, `${tag}-registered`);
    await page.reload();
    await waitForReady(page);
    await act(page, 'selectCell', 'f-chest', 'ch2');
    check('after reload 水着 is still there', await until(page, () => Array.from(document.querySelectorAll('[data-screen="cell"] .tile-name')).some((n) => n.textContent === '水着')));

    // Scenario 4: rename, move, view the photo, delete with the in-page confirm.
    await page.evaluate(() => window.__shimai.ui.setSheet('full'));
    await settle(page);
    await page.tap('[data-screen="cell"] .tile:has-text("水着")');
    check('item 水着', await waitTitle(page, '水着'));
    await shot(page, `${tag}-item-photo`);
    await page.tap('[data-act="view-photo"]');
    check('photo viewer opens', await until(page, () => !!document.querySelector('.modal-viewer .viewer-img')));
    await shot(page, `${tag}-viewer`);
    await page.tap('.viewer-close');
    check('…and closes', await until(page, () => !document.querySelector('.modal-viewer')));
    await page.tap('.item-actions [data-act="edit-item"]');
    check('edit form prefilled', await until(page, () => document.querySelector('.modal-sheet input.input')?.value === '水着'));
    await shot(page, `${tag}-form-edit`);
    await page.fill('.modal-sheet input.input', '水着（青）');
    await page.tap('.modal-sheet [type=submit]');
    check('toast 保存しました', await waitToast(page, '保存しました'));
    check('title renamed', await waitTitle(page, '水着（青）'));
    await page.tap('.item-actions [data-act="move-item"]');
    check('move dialog', await until(page, () => !!document.querySelector('.dialog-move')));
    await shot(page, `${tag}-move`);
    await page.selectOption('.dialog-move select >> nth=1', 'ch3');
    await page.tap('.dialog-move [type=submit]');
    check('toast 移動しました', await waitToast(page, '移動しました'));
    check('…now in 3段目', await until(page, () => Array.from(document.querySelectorAll('.loc-text')).some((n) => n.textContent === 'タンス › 3段目')));
    const photoId = await page.evaluate(() => window.__shimai.getState().items.find((i) => i.name === '水着（青）')?.photo);
    await page.tap('[data-act="delete-item"]');
    await until(page, () => !!document.querySelector('.modal-alert:not(.is-closing) .dialog[role="alertdialog"]'));
    const dlg = await page.evaluate(() => {
      const layer = document.querySelector('.modal-alert:not(.is-closing)');
      return {
        title: layer?.querySelector('.dialog-title')?.textContent,
        text: layer?.querySelector('.dialog-text')?.textContent,
        buttons: Array.from(layer?.querySelectorAll('.btn') ?? []).map((b) => b.textContent),
        role: layer?.querySelector('.dialog')?.getAttribute('role'),
      };
    });
    check('delete confirm copy', dlg.title === '「水着（青）」を削除しますか？' && dlg.text === '写真も一緒に削除され、元に戻せません。'
      && dlg.buttons.join('|') === 'やめる|削除する' && dlg.role === 'alertdialog', dlg);
    await shot(page, `${tag}-confirm`);
    await page.tap('.modal-alert:not(.is-closing) .btn-danger');
    check('toast 削除しました', await waitToast(page, '削除しました'));
    check('…item gone', await until(page, () => !window.__shimai.getState().items.some((i) => i.name === '水着（青）')));
    // Checked from Node: a 404 fetched by the page would itself log a console error.
    const status = (await fetch(new URL(`/_blob/${photoId}`, app.url))).status;
    check('…its photo asset is gone (404)', status === 404, status);
    await shot(page, `${tag}-after-delete`);

    // Edit mode keeps the top bar; the panel hosts the editor root.
    await page.tap('.mode-btn[data-mode="edit"]');
    check('edit mode shows the editor root', await until(page, () => !document.querySelector('.editor-root').hidden && document.querySelector('.pv').hidden));
    await layoutChecks(page, 'edit mode');
    await page.tap('.mode-btn[data-mode="view"]');
    check('back to view mode', await until(page, () => !document.querySelector('.pv').hidden));

    check('no console errors', app.consoleErrors.length === 0, app.consoleErrors);
    check('no requests to other hosts', app.blockedRequests.length === 0, app.blockedRequests);
  } finally {
    await app.close();
  }
}

// 360×740: the narrowest phone; screens and the form must fit without horizontal scrolling.
async function smallPhone({ scheme = 'light' } = {}) {
  const tag = `small-${scheme}`;
  console.log(`\n[${tag}] 360×740`);
  const app = await launchApp({ mobile: true, colorScheme: scheme, viewport: { width: 360, height: 740 } });
  const { page } = app;
  try {
    await until(page, () => window.__shimai.getState().sceneStatus !== 'loading', null, 20000);
    await settle(page, 600);
    await layoutChecks(page, 'overview');
    await shot(page, `${tag}-overview`);
    await page.evaluate(() => window.__shimai.ui.setSheet('full'));
    await settle(page);
    await layoutChecks(page, 'full sheet');
    await insetsMatch(page, 'full');
    await shot(page, `${tag}-overview-full`);
    for (const [id, name] of [['f-desk', 'desk'], ['f-chest', 'chest'], ['f-closet', 'closet'], ['f-bookshelf', 'bookshelf'], ['f-colorbox', 'colorbox'], ['f-bed', 'bed']]) {
      await act(page, 'selectFurniture', id);
      await settle(page, 300);
      await layoutChecks(page, name);
      await shot(page, `${tag}-furniture-${name}`);
    }
    const legend = await visibleText(page, '.legend-row');
    await act(page, 'selectFurniture', 'f-desk');
    await settle(page, 300);
    const desk = await page.evaluate(() => ({
      badges: Array.from(document.querySelectorAll('[data-screen="furniture"] .elev-cell:is([data-fit="badge"], [data-fit^="key"])')).length,
      legend: Array.from(document.querySelectorAll('.legend-row')).filter((n) => n.getClientRects().length).map((n) => n.textContent),
      overflow: Array.from(document.querySelectorAll('[data-screen="furniture"] .elev-cell:not([data-fit="badge"]) .tape')).filter((t) => t.scrollWidth > t.clientWidth + 1).map((t) => t.textContent),
    }));
    check('tiny cells get letter keys explained by a legend', desk.badges === desk.legend.length, { desk, legend });
    check('…no taped label is cut off', desk.overflow.length === 0, desk.overflow);
    await act(page, 'selectCell', 'f-bed', 'bd2');
    await settle(page, 300);
    await shot(page, `${tag}-cell`);
    await page.evaluate(() => window.__shimai.ui.openItemForm({ furnitureId: 'f-bed', cellId: 'bd2' }));
    await settle(page, 400);
    await layoutChecks(page, 'form');
    await shot(page, `${tag}-form`);
    await page.keyboard.press('Escape');
    check('Escape closes an untouched form', await until(page, () => !document.querySelector('.modal-sheet')));
    check('no console errors', app.consoleErrors.length === 0, app.consoleErrors);
  } finally {
    await app.close();
  }
}

// Dark mode: every screen once.
async function darkScreens({ mobile }) {
  const tag = `${mobile ? 'phone' : 'desktop'}-dark`;
  console.log(`\n[${tag}]`);
  const app = await launchApp({ mobile, colorScheme: 'dark' });
  const { page } = app;
  try {
    await until(page, () => window.__shimai.getState().sceneStatus !== 'loading', null, 20000);
    await settle(page, 600);
    const theme = await page.evaluate(() => {
      const cs = getComputedStyle(document.getElementById('panel'));
      return { theme: window.__shimai.getState().theme, bg: cs.backgroundColor, color: cs.color };
    });
    check('dark theme applied to the panel', theme.theme === 'dark' && theme.bg !== theme.color && theme.bg !== 'rgb(251, 252, 253)', theme);
    await shot(page, `${tag}-overview`);
    if (mobile) await page.evaluate(() => window.__shimai.ui.setSheet('full'));
    await shot(page, `${tag}-overview-full`);
    await act(page, 'selectFurniture', 'f-desk');
    await shot(page, `${tag}-furniture`);
    await act(page, 'selectCell', 'f-chest', 'ch2');
    await shot(page, `${tag}-cell`);
    await act(page, 'selectItem', 'i-009');
    await shot(page, `${tag}-item`);
    await act(page, 'setQuery', 'はさみ');
    await shot(page, `${tag}-results`);
    await act(page, 'clearQuery');
    await page.evaluate(() => window.__shimai.ui.openItemForm({ itemId: 'i-009' }));
    await shot(page, `${tag}-form`);
    await page.keyboard.press('Escape');
    await settle(page, 300);
    const done = page.evaluate(() => window.__shimai.ui.confirm({ title: '「Tシャツ」を削除しますか？', body: '削除すると元に戻せません。', confirmLabel: '削除する', danger: true }));
    await shot(page, `${tag}-confirm`);
    await page.keyboard.press('Escape');
    check('ui.confirm resolves false on Escape', (await done) === false);
    await page.evaluate(() => window.__shimai.ui.toast('保存しました', { kind: 'success' }));
    await page.evaluate(() => window.__shimai.ui.toast('通信に失敗しました。もう一度お試しください。', { kind: 'error' }));
    await shot(page, `${tag}-toasts`);
    check('no console errors', app.consoleErrors.length === 0, app.consoleErrors);
  } finally {
    await app.close();
  }
}

// ------------------------------------------------------------------------------------------ desktop

async function desktopKeyboard() {
  console.log('\n[desktop-light] 1440×900, keyboard');
  const app = await launchApp({ mobile: false });
  const { page } = app;
  try {
    await until(page, () => window.__shimai.getState().sceneStatus !== 'loading', null, 20000);
    await settle(page, 600);
    await insetsMatch(page, 'desktop');
    await layoutChecks(page, 'desktop overview');
    await shot(page, 'desktop-light-overview');

    // "/" focuses the search; arrows reach the results; Enter reveals.
    await page.locator('body').click({ position: { x: 300, y: 860 } }).catch(() => {});
    await page.keyboard.press('/');
    check('"/" focuses the search field', (await activeInfo(page)).id === 'search-input');
    await page.keyboard.type('はさみ');
    check('results appear', await waitTitle(page, '「はさみ」の検索結果'));
    await shot(page, 'desktop-light-results');
    await page.keyboard.press('ArrowDown');
    check('ArrowDown moves to the first result', (await activeInfo(page)).cls === 'res-row');
    await page.keyboard.press('ArrowUp');
    check('ArrowUp from the first result returns to the field', (await activeInfo(page)).id === 'search-input');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    check('Enter reveals ハサミ', await waitTitle(page, 'ハサミ'));
    check('…focus moves to the screen title', (await activeInfo(page)).id === 'pv-title', await activeInfo(page));
    await shot(page, 'desktop-light-revealed');
    await page.keyboard.press('Escape');
    check('Escape → back to the results', await waitTitle(page, '「はさみ」の検索結果'));
    await page.keyboard.press('Escape');
    check('Escape again leaves the search (query cleared, selection kept)', await waitTitle(page, 'ハサミ'));
    check('…query empty', (await st(page)).query === '');
    for (let i = 0; i < 3; i += 1) await page.keyboard.press('Escape');
    check('Escape walks up to the overview', await waitTitle(page, 'サンプルの部屋'));

    // Tab order: search → mode switch → panel content.
    await page.focus('#search-input');
    await page.keyboard.press('Tab');
    check('Tab: search → 見る', (await activeInfo(page)).text === '見る');
    await page.keyboard.press('Tab');
    check('Tab: → 編集', (await activeInfo(page)).text === '編集');
    await page.keyboard.press('Tab');
    const firstCard = await activeInfo(page);
    check('Tab: → first furniture card', firstCard.cls === 'fcard', firstCard);
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');
    check('Enter on the third card (タンス) opens it', await waitTitle(page, 'タンス'));
    await page.keyboard.press('Tab');
    const cell = await activeInfo(page);
    check('Tab reaches the elevation grid (one stop)', /elev-cell/.test(cell.cls), cell);
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    const moved = await page.evaluate(() => document.activeElement?.dataset.c);
    check('Arrow keys move between cells', moved === 'ch3' || moved === 'ch2', moved);
    await page.keyboard.press('Enter');
    check('Enter opens the cell', await until(page, () => /段目/.test(document.getElementById('pv-title').textContent)));
    await shot(page, 'desktop-light-cell');
    await page.keyboard.press('Tab');
    check('Tab: title → the locator', (await activeInfo(page)).cls === 'cell-locator', await activeInfo(page));
    await page.keyboard.press('Enter');
    check('Enter on the locator zooms out to タンス', await waitTitle(page, 'タンス'));
    check('…focus returns to the cell just seen', await until(page, (c) => document.activeElement?.dataset.c === c
      && document.activeElement.classList.contains('is-recent'), moved), await activeInfo(page));

    // Form: Enter submits, Escape closes, focus is trapped and returned.
    await act(page, 'selectCell', 'f-bed', 'bd2');
    check('empty cell copy', await until(page, () => document.querySelector('[data-screen="cell"] .empty-title')?.textContent === 'まだ何も登録されていません'));
    await shot(page, 'desktop-light-cell-empty');
    await page.focus('[data-act="add-item"]');
    await page.keyboard.press('Enter');
    check('form opens with the name field focused', await until(page, () => document.activeElement?.matches('.modal-sheet input.input')));
    await shot(page, 'desktop-light-form');
    let trapped = true;
    for (let i = 0; i < 14; i += 1) {
      await page.keyboard.press('Tab');
      if (!(await activeInfo(page)).inModal) trapped = false;
    }
    for (let i = 0; i < 4; i += 1) {
      await page.keyboard.press('Shift+Tab');
      if (!(await activeInfo(page)).inModal) trapped = false;
    }
    check('Tab / Shift+Tab stay inside the dialog', trapped);
    check('the page behind is inert', await page.evaluate(() => document.getElementById('panel').inert && document.getElementById('topbar').inert));
    await page.keyboard.press('Escape');
    check('Escape closes the untouched form', await until(page, () => !document.querySelector('.modal-sheet')));
    check('…focus returns to 物を登録', (await activeInfo(page)).act === 'add-item', await activeInfo(page));
    await page.keyboard.press('Enter');
    await until(page, () => document.activeElement?.matches('.modal-sheet input.input'));
    await page.keyboard.type('布団カバー');
    await page.keyboard.press('Escape');
    check('Escape on a filled form asks before discarding', await until(page, () => document.querySelector('.modal-alert .dialog-title')?.textContent === '入力した内容を破棄しますか？'));
    await shot(page, 'desktop-light-discard');
    await page.keyboard.press('Escape');
    check('…Escape keeps editing', await until(page, () => !document.querySelector('.modal-alert') && !!document.querySelector('.modal-sheet')));
    await page.focus('.modal-sheet input.input');
    await page.keyboard.press('Enter');
    check('Enter in the name field registers', await waitToast(page, '登録しました'));
    check('…focus back on 物を登録', await until(page, () => document.activeElement?.dataset.act === 'add-item'));
    await shot(page, 'desktop-light-registered');

    // Delete through the keyboard; Escape on the confirm returns focus to 削除.
    await page.focus('[data-screen="cell"] .tile');
    await page.keyboard.press('Enter');
    check('item 布団カバー', await waitTitle(page, '布団カバー'));
    await shot(page, 'desktop-light-item');
    await page.focus('[data-act="delete-item"]');
    await page.keyboard.press('Enter');
    check('confirm focuses やめる first (danger)', await until(page, () => document.activeElement?.textContent === 'やめる'));
    await page.keyboard.press('Escape');
    check('Escape cancels; focus back on 削除', await until(page, () => !document.querySelector('.modal-alert') && document.activeElement?.dataset.act === 'delete-item'));
    await page.keyboard.press('Enter');
    await until(page, () => document.activeElement?.textContent === 'やめる');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');
    check('Tab + Enter deletes', await waitToast(page, '削除しました'));
    check('…focus lands on the title', await until(page, () => document.activeElement?.id === 'pv-title'));

    // ui.choose (used by the editor).
    const choice = page.evaluate(() => window.__shimai.ui.choose({
      title: '「タンス」を削除しますか？', body: '中に5個の物があります。',
      options: [{ value: 'all', label: '中の物も削除', danger: true }, { value: 'keep', label: '物は残す（場所が未設定に）' }],
    }));
    await until(page, () => !!document.querySelector('.dialog-choose'));
    await shot(page, 'desktop-light-choose');
    await page.click('.dialog-choose .choice >> nth=1');
    check('ui.choose resolves with the picked value', (await choice) === 'keep');

    check('no console errors', app.consoleErrors.length === 0, app.consoleErrors);
    check('no requests to other hosts', app.blockedRequests.length === 0, app.blockedRequests);
  } finally {
    await app.close();
  }
}

// ------------------------------------------------------------------------------------------ absence (§12-7)

async function absence() {
  console.log('\n[absence] read-only, local, no assets, loading, no room');
  {
    const app = await launchApp({ mobile: true, mock: { canWrite: false } });
    const { page } = app;
    try {
      await settle(page, 400);
      check('read-only notice', (await visibleText(page, '.notice')).includes('閲覧のみ：このページを編集する権限がありません'));
      check('…no mode switch', !(await page.isVisible('.mode-switch')));
      await act(page, 'selectCell', 'f-chest', 'ch2');
      await settle(page, 200);
      check('…no 物を登録', !(await page.isVisible('[data-act="add-item"]')));
      await act(page, 'selectCell', 'f-bed', 'bd2');
      await settle(page, 200);
      const empty = await page.evaluate(() => ({
        title: document.querySelector('[data-screen="cell"] .empty-title')?.textContent,
        invite: !!document.querySelector('[data-screen="cell"] .empty-text')?.getClientRects().length,
      }));
      check('…an empty cell says so without inviting viewers to register', empty.title === 'まだ何も登録されていません' && !empty.invite, empty);
      await act(page, 'selectItem', 'i-009');
      await settle(page, 200);
      check('…no 編集 / 移動 / 削除', !(await page.isVisible('.item-actions')));
      check('…no 写真を追加', !(await page.isVisible('.item-nophoto .btn')));
      await shot(page, 'readonly-item');
      check('no console errors', app.consoleErrors.length === 0, app.consoleErrors);
    } finally {
      await app.close();
    }
  }
  {
    const app = await launchApp({ mobile: true, mock: null });
    const { page } = app;
    try {
      await settle(page, 400);
      const s = await st(page);
      check('local mode without window.claude', s.storeKind === 'local', s);
      check('…local notice', (await visibleText(page, '.notice')).some((t) => t.startsWith('この端末の中だけに保存しています')));
      await shot(page, 'local-noroom');
      await page.tap('[data-act="add-room"]');
      check('…部屋を作る works', await until(page, () => window.__shimai.getState().rooms.length === 1));
      const cell = await page.evaluate(async () => {
        const { actions, model } = window.__shimai;
        const id = await actions.addFurniture('chest');
        actions.setMode('view');
        const f = window.__shimai.getState().furniture.find((x) => x.id === id);
        const c = model.storageCells(f)[0];
        actions.selectCell(id, c.id);
        return c.label;
      });
      check('…a chest can be placed', !!cell, cell);
      await page.evaluate(() => window.__shimai.ui.setSheet('half'));
      await settle(page, 300);
      await shot(page, 'local-cell');
      await page.tap('[data-act="add-item"]');
      await until(page, () => !!document.querySelector('.modal-sheet'));
      await page.fill('.modal-sheet input.input', 'ハンガー');
      await page.tap('.modal-sheet [type=submit]');
      check('…still usable: registering works', await waitToast(page, '登録しました'));
      check('no console errors', app.consoleErrors.length === 0, app.consoleErrors);
    } finally {
      await app.close();
    }
  }
  {
    const app = await launchApp({ mobile: true, mock: { assets: false } });
    const { page } = app;
    try {
      await act(page, 'selectCell', 'f-chest', 'ch2');
      await settle(page, 300);
      await page.tap('[data-act="add-item"]');
      await until(page, () => !!document.querySelector('.modal-sheet'));
      const r = await page.evaluate(() => ({
        buttons: document.querySelectorAll('.modal-sheet .pf-actions').length,
        files: document.querySelectorAll('.modal-sheet input[type=file]').length,
        note: document.querySelector('.modal-sheet .field-note')?.textContent,
      }));
      check('no assets → photo controls hidden', r.buttons === 0, r);
      check('…with the note', r.note === '写真の追加は編集できる人だけが使えます', r);
      await shot(page, 'noassets-form');
      check('no console errors', app.consoleErrors.length === 0, app.consoleErrors);
    } finally {
      await app.close();
    }
  }
  {
    const app = await launchApp({ mobile: true, mock: { useDelay: 2500 }, wait: false });
    const { page } = app;
    try {
      check('loading copy while the data arrives', await until(page, () => document.querySelector('.loading-line')?.textContent === '部屋を読み込んでいます…'));
      await shot(page, 'loading');
      await waitForReady(page);
      check('…then the room', await waitTitle(page, 'サンプルの部屋'));
    } finally {
      await app.close();
    }
  }
  {
    const app = await launchApp({ mobile: true, seed: { rooms: {}, furniture: {}, items: {} } });
    const { page } = app;
    try {
      await settle(page, 400);
      check('no room copy', (await visibleText(page, '.empty-room .empty-title')).includes('まだ部屋がありません — 編集モードで部屋と家具を作りましょう'));
      check('…部屋を作る button', (await visibleText(page, '[data-act="add-room"]')).includes('部屋を作る'));
      await shot(page, 'noroom');
      await page.tap('[data-act="add-room"]');
      check('部屋を作る → a room in edit mode', await until(page, () => window.__shimai.getState().rooms.length === 1 && window.__shimai.getState().mode === 'edit'));
      check('no console errors', app.consoleErrors.length === 0, app.consoleErrors);
    } finally {
      await app.close();
    }
  }
  {
    const app = await launchApp({ mobile: true });
    const { page } = app;
    try {
      await app.context.route('https://cdn.jsdelivr.net/**', (route) => route.fulfill({ status: 404, body: 'offline' }));
      await page.reload();
      await waitForReady(page);
      check('3D failure → a note on the stage', await until(page, () => !document.querySelector('.stage-note')?.hidden
        && document.querySelector('.stage-note-title')?.textContent === '3D表示を読み込めませんでした'));
      const r = await page.evaluate(() => {
        const note = document.querySelector('.stage-note').getBoundingClientRect();
        const panel = document.getElementById('panel').getBoundingClientRect();
        const bar = document.querySelector('.topbar-inner').getBoundingClientRect();
        return { noteTop: note.top, noteBottom: note.bottom, panelTop: panel.top, barBottom: bar.bottom, sheet: window.__shimai.ui.debugInfo().sheet };
      });
      check('…placed between the top bar and the sheet', r.noteTop >= r.barBottom - 1 && r.noteBottom <= r.panelTop + 1 && r.sheet !== 'peek', r);
      await shot(page, 'scene-failed');
    } finally {
      await app.close();
    }
  }
  {
    const app = await launchApp({ mobile: true, reducedMotion: 'reduce' });
    const { page } = app;
    try {
      // Ready means the data is in; the panel module starts alongside and can come up a moment later.
      await until(page, () => !!window.__shimai.ui);
      await page.evaluate(() => window.__shimai.ui.setSheet('full'));
      const r = await page.evaluate(() => {
        const p = document.getElementById('panel');
        return { snapping: p.classList.contains('is-snapping'), duration: getComputedStyle(p).transitionDuration };
      });
      check('reduced motion: the sheet jumps without animating', !r.snapping || parseFloat(r.duration) <= 0.01, r);
      check('no console errors', app.consoleErrors.length === 0, app.consoleErrors);
    } finally {
      await app.close();
    }
  }
}

// ---------------------------------------------------------------------------------------------- on top

// A 小物ケース resting on the タンス (sampleWithCase): its card right after the タンス, its place in the search
// results and the crumbs, registering a thing into it and the move picker; phones 390 (light, dark) and 360, desktop.
async function onTop() {
  const seed = await sampleWithCase();
  const configs = [
    { tag: 'phone-light', mobile: true, scheme: 'light' },
    { tag: 'phone-dark', mobile: true, scheme: 'dark' },
    { tag: 'small-light', mobile: true, scheme: 'light', viewport: { width: 360, height: 740 } },
    { tag: 'desktop-light', mobile: false, scheme: 'light' },
  ];
  for (const { tag, mobile, scheme, viewport } of configs) {
    console.log(`\n[ontop ${tag}]`);
    const app = await launchApp({ mobile, colorScheme: scheme, viewport, seed });
    const { page } = app;
    const press = (sel) => (mobile ? page.tap(sel) : page.click(sel));
    const crumbs = () => page.evaluate(() => Array.from(document.querySelectorAll('.crumbs .crumb')).map((n) => n.textContent));
    // The crumbs in view, and those of them cut short with an ellipsis.
    const shownCrumbs = () => page.evaluate(() => {
      const list = Array.from(document.querySelectorAll('.crumbs .crumb')).filter((n) => n.getClientRects().length && !n.closest('[hidden]'));
      return { text: list.map((n) => n.textContent), cut: list.filter((n) => n.scrollWidth > n.clientWidth + 1).map((n) => n.textContent) };
    });
    try {
      await until(page, () => window.__shimai.getState().sceneStatus !== 'loading', null, 20000);
      await settle(page, 600);
      if (mobile) await page.evaluate(() => window.__shimai.ui.setSheet('full'));
      await settle(page);

      // 1. The overview cards.
      const cards = await visibleText(page, '[data-screen="overview"] .fcard-name');
      check(`${tag}: the card 小物ケース（タンスの上） comes right after タンス`, cards[cards.indexOf('タンス') + 1] === '小物ケース（タンスの上）', cards);
      check(`${tag}: …named so for screen readers too`, (await page.getAttribute('.fcard[data-id="f-case"]', 'aria-label'))?.startsWith('小物ケース（タンスの上）、'));
      if (tag === 'small-light') {
        await layoutChecks(page, `${tag} overview`);
        const fit = await page.evaluate(() => {
          const card = document.querySelector('.fcard[data-id="f-case"]');
          const name = card.querySelector('.fcard-name');
          const c = card.getBoundingClientRect(), n = name.getBoundingClientRect();
          return { inside: n.left >= c.left - 0.5 && n.right <= c.right + 0.5 && n.top >= c.top - 0.5 && n.bottom <= c.bottom + 0.5,
            clipped: name.scrollWidth > name.clientWidth + 1, name: [n.left, n.right, n.top, n.bottom], card: [c.left, c.right, c.top, c.bottom] };
        });
        check(`${tag}: the title 小物ケース（タンスの上） stays inside its card`, fit.inside && !fit.clipped, fit);
      }
      if (tag === 'phone-light') await shot(page, 'phone-light-ontop-overview');

      // 2. Search 鍵: the place, the crumbs, the crumb of the support.
      await press('#search-input');
      await page.keyboard.type('鍵', { delay: 40 });
      check(`${tag}: search 鍵 → 予備の鍵 at タンスの上 › 小物ケース › 2段目`, await until(page, () => {
        const rows = Array.from(document.querySelectorAll('[data-screen="results"] .res-row'));
        return rows.length === 1 && rows[0].querySelector('.res-name')?.textContent === '予備の鍵'
          && rows[0].querySelector('.res-loc')?.textContent === 'タンスの上 › 小物ケース › 2段目';
      }));
      if (tag === 'phone-dark') await shot(page, 'phone-dark-ontop-results');
      await press('[data-screen="results"] .res-row');
      check(`${tag}: opening it shows 予備の鍵`, await waitTitle(page, '予備の鍵'));
      const path = await crumbs();
      check(`${tag}: …with the crumbs サンプルの部屋 › タンスの上 › 小物ケース › 2段目`, path.join('|') === 'サンプルの部屋|タンスの上|小物ケース|2段目', path);
      // Beside 検索結果 and the サンプル chip the whole trail may not fit: crumbs step out from the front, none is cut short.
      const inView = await shownCrumbs();
      check(`${tag}: …those in view whole, ending 小物ケース › 2段目`, inView.cut.length === 0 && inView.text.slice(-2).join('|') === '小物ケース|2段目', inView);
      check(`${tag}: …and the place reads タンスの上 › 小物ケース › 2段目`, (await visibleText(page, '.loc-text')).includes('タンスの上 › 小物ケース › 2段目'));
      if (tag === 'desktop-light') await shot(page, 'desktop-light-ontop-item');
      // Browsing to it (a plain back button) there is room for タンスの上.
      await act(page, 'clearQuery');
      await act(page, 'selectItem', 'i-case-2');
      check(`${tag}: browsing to 予備の鍵`, await waitTitle(page, '予備の鍵'));
      const browsed = await shownCrumbs();
      check(`${tag}: …タンスの上 and 小物ケース in view, whole`, browsed.cut.length === 0 && browsed.text.includes('タンスの上') && browsed.text.includes('小物ケース'), browsed);
      await press('.crumbs .crumb[data-id="f-chest"]');
      check(`${tag}: the crumb タンスの上 opens the タンス`, await waitTitle(page, 'タンス'));

      // 3. Register イヤホン in 小物ケース / 1段目 from the cell screen.
      await act(page, 'selectCell', 'f-case', 'cs1');
      check(`${tag}: the cell 1段目 of 小物ケース`, await waitTitle(page, '1段目'));
      const cellPath = await crumbs();
      check(`${tag}: …crumbs サンプルの部屋 › タンスの上 › 小物ケース`, cellPath.join('|') === 'サンプルの部屋|タンスの上|小物ケース', cellPath);
      if (tag === 'small-light') {
        await layoutChecks(page, `${tag} cell`);
        await shot(page, 'small-light-ontop-cell');
      }
      await press('[data-act="add-item"]');
      check(`${tag}: the form opens`, await until(page, () => !!document.querySelector('.modal-sheet form.form')));
      const form = await page.evaluate(() => {
        const sel = Array.from(document.querySelectorAll('.modal-sheet select'));
        return { value: sel.map((s) => s.value).join('|'), shown: sel[0]?.selectedOptions[0]?.textContent,
          options: Array.from(sel[0]?.options ?? []).map((o) => o.textContent) };
      });
      check(`${tag}: …the place is 小物ケース（タンスの上） / 1段目`, form.value === 'f-case|cs1' && form.shown === '小物ケース（タンスの上）', form);
      check(`${tag}: …listed right after タンス`, form.options[form.options.indexOf('タンス') + 1] === '小物ケース（タンスの上）', form.options);
      await page.fill('.modal-sheet input.input', 'イヤホン');
      await press('.modal-sheet [type=submit]');
      check(`${tag}: 登録しました`, await waitToast(page, '登録しました'));
      check(`${tag}: イヤホン is listed in 小物ケース / 1段目`, await until(page, () => Array.from(document.querySelectorAll('[data-screen="cell"] .tile-name'))
        .some((n) => n.textContent === 'イヤホン')));
      const ear = await page.evaluate(() => window.__shimai.getState().items.find((i) => i.name === 'イヤホン') ?? null);
      check(`${tag}: …and stored there`, ear?.furnitureId === 'f-case' && ear.cellId === 'cs1', ear);

      // 4. The move picker.
      await act(page, 'selectItem', ear?.id ?? null);
      check(`${tag}: the thing イヤホン`, await waitTitle(page, 'イヤホン'));
      await press('.item-actions [data-act="move-item"]');
      check(`${tag}: the move dialog opens`, await until(page, () => !!document.querySelector('.dialog-move')));
      const picks = await page.evaluate(() => Array.from(document.querySelector('.dialog-move select')?.options ?? []).map((o) => o.textContent));
      check(`${tag}: …lists 小物ケース（タンスの上） right after タンス`, picks[picks.indexOf('タンス') + 1] === '小物ケース（タンスの上）', picks);
      await press('.dialog-move .btn-secondary');
      check(`${tag}: …and closes`, await until(page, () => !document.querySelector('.dialog-move')));
      check(`${tag}: no console errors`, app.consoleErrors.length === 0, app.consoleErrors);
    } finally {
      await app.close();
    }
  }
}

// ---------------------------------------------------------------------------------------- in a compartment

// An 引き出しケース standing in the 押し入れ's 下段 (sampleInCloset): its card right after the 押し入れ, この中の箱 on
// 下段 above its things, the crumbs through 押し入れ › 下段 and the way back through them, its place in the search
// results and the move picker, and 下段 once its own things went elsewhere; phones 390 (light, dark) and 360, desktop
// with the keyboard (and its screens once more in dark).
async function inCell() {
  const seed = await sampleInCloset();
  // On the PC the 使い捨てカイロ was put away last, so that 最近しまった物 shows it (step 4).
  const recentSeed = structuredClone(seed);
  recentSeed.items['i-dc-2'].createdAt = 1793370420000;
  const configs = [
    { tag: 'phone', mobile: true, scheme: 'light' },
    { tag: 'small', mobile: true, scheme: 'light', viewport: { width: 360, height: 740 } },
    { tag: 'desktop', mobile: false, scheme: 'light' },
    { tag: 'phone', mobile: true, scheme: 'dark' },
  ];
  for (const { tag, mobile, scheme, viewport } of configs) {
    const name = `${tag}-${scheme}`;
    console.log(`\n[incell ${name}]`);
    const app = await launchApp({ mobile, colorScheme: scheme, viewport, seed: mobile ? seed : recentSeed });
    const { page } = app;
    const press = (sel) => (mobile ? page.tap(sel) : page.click(sel));
    const crumbs = () => page.evaluate(() => Array.from(document.querySelectorAll('.crumbs .crumb')).map((n) => n.textContent));
    // The crumbs in view, those cut short with an ellipsis, and whether the room crumb and each 押し入れ › 下段 crumb show.
    const shownCrumbs = () => page.evaluate(() => {
      const seen = (n) => !!n && n.getClientRects().length > 0 && !n.closest('[hidden]');
      const all = Array.from(document.querySelectorAll('.crumbs .crumb'));
      const list = all.filter(seen);
      return {
        text: list.map((n) => n.textContent), cut: list.filter((n) => n.scrollWidth > n.clientWidth + 1).map((n) => n.textContent),
        room: seen(all[0]), on: Array.from(document.querySelectorAll('.crumbs li.is-on')).map((li) => seen(li.querySelector('.crumb'))),
      };
    });
    // The cell screen: この中の箱 (shown?, its count, its cards), the things' tiles, whether the boxes come first.
    const cellView = () => page.evaluate(() => {
      const seen = (n) => !!n && n.getClientRects().length > 0 && !n.closest('[hidden]');
      const root = document.querySelector('.screen[data-screen="cell"]');
      const sec = Array.from(root.querySelectorAll('.sec')).find((s) => s.querySelector('.sec-title')?.firstChild?.textContent === 'この中の箱');
      const cards = sec ? Array.from(sec.querySelectorAll('.fcard')).filter(seen) : [];
      const tiles = Array.from(root.querySelectorAll('.tile')).filter(seen);
      return {
        sec: seen(sec), count: sec?.querySelector('.sec-count')?.textContent ?? null,
        cards: cards.map((c) => ({ id: c.dataset.id, name: c.querySelector('.fcard-name')?.textContent, dims: c.querySelector('.fcard-dims')?.textContent,
          count: c.querySelector('.fcard-count')?.textContent, label: c.getAttribute('aria-label') })),
        tiles: tiles.map((t) => t.querySelector('.tile-name')?.textContent),
        first: !!sec && tiles.length > 0 && sec.getBoundingClientRect().bottom <= tiles[0].getBoundingClientRect().top,
        meta: root.querySelector('.meta-count')?.textContent ?? null, empty: seen(root.querySelector('.empty-cell')),
      };
    });
    const backPresses = async (n, key = 'Enter') => {
      const titles = [];
      for (let i = 0; i < n; i += 1) {
        const before = await title(page);
        if (mobile) await page.tap('.pv-head .back-btn');
        else await page.keyboard.press(key);
        await until(page, (t) => document.getElementById('pv-title')?.textContent.trim() !== t, before, 3000);
        titles.push(await title(page));
      }
      return titles;
    };
    try {
      await until(page, () => window.__shimai.getState().sceneStatus !== 'loading', null, 20000);
      await settle(page, 600);
      if (mobile) await page.evaluate(() => window.__shimai.ui.setSheet('full'));
      await settle(page);

      // 1. The overview cards.
      const cards = await visibleText(page, '[data-screen="overview"] .fcard-name');
      check(`${name}: the card 引き出しケース（押し入れの下段） comes right after 押し入れ`, cards[cards.indexOf('押し入れ') + 1] === '引き出しケース（押し入れの下段）', cards);

      // 2. 押し入れ › 下段: この中の箱 above the things put there directly.
      await press('[data-screen="overview"] .fcard[data-id="f-closet"]');
      check(`${name}: 押し入れ`, await waitTitle(page, '押し入れ'));
      await press('[data-screen="furniture"] .elev-cell[data-c="cl3"]');
      check(`${name}: its 下段`, await waitTitle(page, '下段'));
      const c1 = await cellView();
      check(`${name}: この中の箱 with the 引き出しケース (its size, its count) above 掃除機 and 加湿器`, c1.sec && c1.count === '1' && c1.cards.length === 1
        && c1.cards[0].id === 'f-dcase' && c1.cards[0].name === '引き出しケース' && c1.cards[0].dims === 'W26 × D35 × H30 cm' && c1.cards[0].count === '2個'
        && c1.tiles.length === 2 && c1.tiles.includes('掃除機') && c1.tiles.includes('加湿器') && c1.first, c1);
      check(`${name}: …the card named so for screen readers too`, c1.cards[0]?.label === '引き出しケース、W26 × D35 × H30 cm、2個', c1.cards[0]?.label);
      check(`${name}: …the count and no empty note`, c1.meta === 'しまった物 2個' && !c1.empty, c1);
      await layoutChecks(page, `${name} 下段`);
      await shot(page, `${tag}-incell-cell-${scheme}`);

      // 3. The card → 引き出しケース → 2段目.
      await press('[data-screen="cell"] .fcard[data-id="f-dcase"]');
      check(`${name}: the card opens 引き出しケース`, await waitTitle(page, '引き出しケース'));
      const boxPath = await crumbs();
      check(`${name}: …crumbs サンプルの部屋 › 押し入れ › 下段`, boxPath.join('|') === 'サンプルの部屋|押し入れ|下段', boxPath);
      await layoutChecks(page, `${name} 引き出しケース`);
      await shot(page, `${tag}-incell-box-${scheme}`);
      await press('[data-screen="furniture"] .elev-cell[data-c="dc2"]');
      check(`${name}: its 2段目`, await waitTitle(page, '2段目'));
      const cellPath = await crumbs();
      check(`${name}: …crumbs サンプルの部屋 › 押し入れ › 下段 › 引き出しケース`, cellPath.join('|') === 'サンプルの部屋|押し入れ|下段|引き出しケース', cellPath);
      check(`${name}: …the tile 使い捨てカイロ`, (await visibleText(page, '[data-screen="cell"] .tile-name')).join('|') === '使い捨てカイロ');

      // 4. Back: 引き出しケース, 下段 (from the keyboard the focus on its card), 押し入れ, the overview.
      if (!mobile) await page.focus('.pv-head .back-btn');
      const up = await backPresses(2);
      check(`${name}: back → 引き出しケース → 下段`, up.join('|') === '引き出しケース|下段', up);
      if (!mobile) {
        check(`${name}: …the focus on the 引き出しケース card`, await until(page, () => !!document.activeElement?.matches('[data-screen="cell"] .fcard[data-id="f-dcase"]'), null, 2000),
          await activeInfo(page));
        // Enter on that card goes a step deeper, into the box: its title takes the focus, as on any screen one opens
        // (not the box's front view, as when coming back up to a piece); Escape brings the focus back to the card.
        await page.keyboard.press('Enter');
        check(`${name}: Enter on the card → 引き出しケース, the focus on its title`, await waitTitle(page, '引き出しケース')
          && await until(page, () => document.activeElement?.id === 'pv-title', null, 2000), await activeInfo(page));
        await page.keyboard.press('Escape');
        check(`${name}: …Escape → 下段, the focus on the card again`, await waitTitle(page, '下段')
          && await until(page, () => !!document.activeElement?.matches('[data-screen="cell"] .fcard[data-id="f-dcase"]'), null, 2000), await activeInfo(page));
        await page.keyboard.press('Escape');
        check(`${name}: Escape → 押し入れ`, await waitTitle(page, '押し入れ'));
        await page.keyboard.press('Escape');
        check(`${name}: Escape → the overview`, await waitTitle(page, 'サンプルの部屋'));
        // From 最近しまった物, the 使い捨てカイロ: Escape walks up through its drawer, the box, the 下段 and the 押し入れ, and
        // back on the overview its tile has the focus (the way back is kept through the box's compartment).
        await page.focus('[data-screen="overview"] .tiles .tile[data-id="i-dc-2"]');
        await page.keyboard.press('Enter');
        check(`${name}: Enter on its tile in 最近しまった物 → 使い捨てカイロ`, await waitTitle(page, '使い捨てカイロ'));
        const walk = await backPresses(5, 'Escape');
        check(`${name}: Escape → 2段目 → 引き出しケース → 下段 → 押し入れ → the overview`,
          walk.join('|') === '2段目|引き出しケース|下段|押し入れ|サンプルの部屋', walk);
        check(`${name}: …the focus on its tile in 最近しまった物`, await until(page, () =>
          !!document.activeElement?.matches('[data-screen="overview"] .tiles .tile[data-id="i-dc-2"]'), null, 2000), await activeInfo(page));
      } else {
        const rest = await backPresses(2);
        check(`${name}: back → 押し入れ → the overview`, rest.join('|') === '押し入れ|サンプルの部屋', rest);
      }

      // 5. Search.
      await press('#search-input');
      await page.keyboard.type('カイロ', { delay: 40 });
      check(`${name}: search カイロ → 使い捨てカイロ at 押し入れ › 下段 › 引き出しケース › 2段目`, await until(page, () => {
        const rows = Array.from(document.querySelectorAll('[data-screen="results"] .res-row'));
        return rows.length === 1 && rows[0].querySelector('.res-name')?.textContent === '使い捨てカイロ'
          && rows[0].querySelector('.res-loc')?.textContent === '押し入れ › 下段 › 引き出しケース › 2段目';
      }));
      await act(page, 'setQuery', '押し入れ');
      check(`${name}: search 押し入れ finds マスク and 使い捨てカイロ too`, await until(page, () => {
        const names = Array.from(document.querySelectorAll('[data-screen="results"] .res-name')).map((n) => n.textContent);
        return document.getElementById('pv-title')?.textContent.trim() === '「押し入れ」の検索結果' && names.includes('マスク') && names.includes('使い捨てカイロ');
      }));
      await act(page, 'clearQuery');

      // 6. 使い捨てカイロ: the whole trail, or on a narrow phone the room and then 押し入れ › 下段 together make way.
      await act(page, 'selectItem', 'i-dc-2');
      check(`${name}: 使い捨てカイロ`, await waitTitle(page, '使い捨てカイロ'));
      const itemPath = await crumbs();
      check(`${name}: …crumbs サンプルの部屋 › 押し入れ › 下段 › 引き出しケース › 2段目`, itemPath.join('|') === 'サンプルの部屋|押し入れ|下段|引き出しケース|2段目', itemPath);
      const inView = await shownCrumbs();
      check(`${name}: …those in view whole, 押し入れ › 下段 shown or hidden together, ending 引き出しケース › 2段目`, inView.cut.length === 0
        && inView.on.length === 2 && inView.on[0] === inView.on[1] && inView.text.slice(-2).join('|') === '引き出しケース|2段目', inView);
      if (tag === 'small') check(`${name}: …the room crumb has made way`, !inView.room, inView);
      check(`${name}: …the place reads 押し入れ › 下段 › 引き出しケース › 2段目`, (await visibleText(page, '.loc-text')).includes('押し入れ › 下段 › 引き出しケース › 2段目'));
      await layoutChecks(page, `${name} 使い捨てカイロ`);
      await shot(page, `${tag}-incell-item-${scheme}`);

      // 7. The move picker.
      await press('.item-actions [data-act="move-item"]');
      check(`${name}: the move dialog opens`, await until(page, () => !!document.querySelector('.dialog-move')));
      const picks = await page.evaluate(() => Array.from(document.querySelector('.dialog-move select')?.options ?? []).map((o) => o.textContent));
      check(`${name}: …lists 引き出しケース（押し入れの下段） right after 押し入れ`, picks[picks.indexOf('押し入れ') + 1] === '引き出しケース（押し入れの下段）', picks);
      await press('.dialog-move .btn-secondary');
      check(`${name}: …and closes`, await until(page, () => !document.querySelector('.dialog-move')));

      // 8. 下段 once 掃除機 and 加湿器 are elsewhere: the box still there, no empty note.
      await act(page, 'moveItem', 'i-015', 'f-bookshelf', 'bs1');
      await act(page, 'moveItem', 'i-016', 'f-bookshelf', 'bs1');
      await act(page, 'selectCell', 'f-closet', 'cl3');
      check(`${name}: 下段 again`, await waitTitle(page, '下段'));
      const c2 = await cellView();
      check(`${name}: …with only the box: the card, しまった物 0個, no まだ何も登録されていません`, c2.sec && c2.cards.length === 1 && c2.tiles.length === 0
        && c2.meta === 'しまった物 0個' && !c2.empty, c2);
      if (tag === 'desktop') {
        // The desktop's screens once more in dark.
        await page.emulateMedia({ colorScheme: 'dark' });
        await shot(page, 'desktop-incell-cell-dark');
        await act(page, 'selectFurniture', 'f-dcase');
        await waitTitle(page, '引き出しケース');
        await shot(page, 'desktop-incell-box-dark');
        await act(page, 'selectItem', 'i-dc-2');
        await waitTitle(page, '使い捨てカイロ');
        await shot(page, 'desktop-incell-item-dark');
      }
      check(`${name}: no console errors`, app.consoleErrors.length === 0, app.consoleErrors);
    } finally {
      await app.close();
    }
  }
}

// ------------------------------------------------------------------------------------------ run

const SECTIONS = [
  ['phone-light', () => phoneFlows({ scheme: 'light' })],
  ['phone-small', () => smallPhone({ scheme: 'light' })],
  ['phone-dark', () => darkScreens({ mobile: true })],
  ['desktop-keyboard', () => desktopKeyboard()],
  ['desktop-dark', () => darkScreens({ mobile: false })],
  ['absence', () => absence()],
  ['ontop', () => onTop()],
  ['incell', () => inCell()],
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
