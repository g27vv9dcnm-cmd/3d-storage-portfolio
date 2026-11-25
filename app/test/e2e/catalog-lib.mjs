// Furniture catalog helpers for the browser tests (SPEC §13.6, §13.8). In edit mode the room view's 家具を追加 has a
// button per catalog section, すべての家具を見る and マイ家具; each opens 家具をえらぶ (ui.openPanel). A card adds its
// piece, and the catalog closes once the piece stands in the room, selected (the editor then shows that piece).
//   await openCatalog(page, 'storage');         // a section key, 'all' (すべての家具を見る) or 'mine'
//   const id = await addPreset(page, 'chest');  // opens the catalog at the piece's section, clicks its card, waits
//   const id2 = await addTemplate(page, tid);   // the same for a マイ家具 card
// Every helper takes { mobile } (taps instead of clicks) or { press(locator, what) } for a caller's own way of
// reaching and pressing a control (e.g. scenarios.mjs, which opens the phone sheet first).

export const CATALOG = '.modal-layer:not(.is-closing) .ed-catalog';
export const presetCard = (key) => `${CATALOG} .ed-preset[data-preset="${key}"]`;
export const templateCard = (id) => `${CATALOG} .ed-preset[data-template="${id}"]`;

// Frames are flowing again: in a software-rendered browser the 3D view (its start, a picture for a card) can hold
// the page's frames for seconds, and a click waits for a target that stays put over two frames.
const frames = (page) => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));

function presser(page, { mobile = false, press } = {}) {
  if (press) return press;
  return async (locator, what) => {
    const target = locator.first();
    try {
      await frames(page);
      await target.waitFor({ state: 'visible', timeout: 30000 });
      await target.scrollIntoViewIfNeeded({ timeout: 10000 }).catch(() => {});
      if (mobile) await target.tap({ timeout: 30000 });
      else await target.click({ timeout: 30000 });
    } catch (err) {
      const log = String(err.message).split('\n').filter((l) => l.trim()).slice(0, 8).join(' | ');
      throw new Error(`could not ${mobile ? 'tap' : 'click'} ${what}: ${log}`);
    }
  };
}

async function waitUntil(page, fn, arg, what, timeout = 30000) {
  try {
    await page.waitForFunction(fn, arg, { timeout, polling: 50 });
  } catch {
    throw new Error(`timed out: ${what}`);
  }
}

export const isCatalogOpen = (page) => page.evaluate((sel) => !!document.querySelector(sel), CATALOG);

const furnitureIds = (page) => page.evaluate(() => window.__shimai.getState().furniture.map((f) => f.id));

// The editor's room view (家具を追加 is there): leaves a piece's view with the back button when needed. From a box on
// or in another piece, ← goes to that piece first (SPEC §18 item 9), then to the room view.
export async function toRoomView(page, opts = {}) {
  const inRoom = () => page.evaluate(() => {
    const v = document.querySelector('.ed-roomview');
    return !!v && !v.hidden && !v.closest('[hidden]');
  });
  if (await inRoom()) return;
  const press = presser(page, opts);
  const shown = () => window.__shimai.editor?.debugInfo?.().furnitureId ?? null;
  for (let i = 0; i < 2; i += 1) {
    const from = await page.evaluate(shown);
    await press(page.locator('.ed-back').filter({ visible: true }), 'the editor back button');
    await waitUntil(page, (id) => {
      const v = document.querySelector('.ed-roomview');
      return (!!v && !v.hidden) || (window.__shimai.editor?.debugInfo?.().furnitureId ?? null) !== id;
    }, from, 'the editor room view');
    if (await inRoom()) return;
  }
  await waitUntil(page, () => {
    const v = document.querySelector('.ed-roomview');
    return !!v && !v.hidden;
  }, null, 'the editor room view');
}

// Opens 家具をえらぶ from the room view at `category` ('all', 'mine' or a model.CATEGORIES key) and waits until it
// shows that chip (one that has nothing to show opens anyway). → the catalog locator.
export async function openCatalog(page, category = 'all', opts = {}) {
  if (await isCatalogOpen(page)) await closeCatalog(page, opts);
  await toRoomView(page, opts);
  const press = presser(page, opts);
  // 家具を追加 is in 家具 (design 2026-11-19), not in 部屋
  const part = page.locator('.ed-roomview [data-act="edit-part"] [data-value="furniture"]');
  if (await part.count() && await part.getAttribute('aria-pressed') !== 'true') await press(part, 'the 家具 switch');
  await press(page.locator(`.ed-roomview [data-catalog="${category}"]`), `the 家具を追加 button for ${category}`);
  await waitUntil(page, ({ sel, category }) => {
    const root = document.querySelector(sel);
    return !!root && !!root.querySelector(`.ed-cat-chip[data-chip="${category}"][aria-pressed="true"]`);
  }, { sel: CATALOG, category }, `the catalog at ${category}`);
  return page.locator(CATALOG);
}

// Closes the catalog with its 閉じる button and waits until it is gone.
export async function closeCatalog(page, opts = {}) {
  if (!(await isCatalogOpen(page))) return;
  const press = presser(page, opts);
  await press(page.locator(`${CATALOG} .big-panel-close`), 'the catalog 閉じる button');
  await waitUntil(page, (sel) => !document.querySelector(sel), CATALOG, 'the catalog to close');
}

// Types into the search field (replacing what is there) and waits for the cards to follow.
export async function searchCatalog(page, text) {
  const input = page.locator(`${CATALOG} .ed-cat-input`);
  await input.fill(text);
  await waitUntil(page, ({ sel, text }) => document.querySelector(`${sel} .ed-cat-input`)?.value === text, { sel: CATALOG, text }, 'the search text');
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
}

// The cards on screen: [{ preset, template, label }], top to bottom.
export const catalogCards = (page) => page.evaluate((sel) => [...document.querySelectorAll(`${sel} .ed-preset`)].map((b) => ({
  preset: b.dataset.preset ?? null,
  template: b.dataset.template ?? null,
  label: b.querySelector('.ed-cat-name')?.textContent ?? '',
})), CATALOG);

async function addFrom(page, selector, what, open, opts) {
  const before = await furnitureIds(page);
  if (!(await page.locator(selector).count())) await open();
  const press = presser(page, opts);
  await press(page.locator(selector), what);
  await waitUntil(page, ({ n, sel }) => window.__shimai.getState().furniture.length === n + 1 && !document.querySelector(sel),
    { n: before.length, sel: CATALOG }, `${what} to add one piece and close the catalog`, opts.timeout ?? 40000);
  const after = await furnitureIds(page);
  return after.find((id) => !before.includes(id)) ?? null;
}

// Adds a catalog preset through the catalog (opened at the piece's section unless it is open already).
// → the new piece's id.
export async function addPreset(page, key, opts = {}) {
  const category = opts.category ?? await page.evaluate((k) => window.__shimai.model.PRESETS[k]?.category ?? 'all', key);
  return addFrom(page, presetCard(key), `the ${key} card`, () => openCatalog(page, category, opts), opts);
}

// Adds a マイ家具 template through the catalog's マイ家具 chip. → the new piece's id.
export async function addTemplate(page, templateId, opts = {}) {
  return addFrom(page, templateCard(templateId), `the マイ家具 card ${templateId}`, () => openCatalog(page, 'mine', opts), opts);
}
