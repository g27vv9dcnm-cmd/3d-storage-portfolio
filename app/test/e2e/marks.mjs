// Marks test (design §6.7, plan Task 7): 使用中・貸し出し中 through real taps, clicks and keys. The 状態 block on the
// item screen and the lend dialog, the chips on item tiles and on the rows of things without a place, the third line
// of search results and the overview's 出ている物; moving, editing and deleting a marked thing; a read-only viewer;
// slow, late-reported and failing saves; a double tap or double click on a dialog's button that closes it; phones
// 390×844 and 360×740 (touch) and a desktop (1440×900), light and dark. Screenshots go to test/out/marks-*.png. Exit
// code 1 on any failure.
//   node test/e2e/marks.mjs            all sections
//   node test/e2e/marks.mjs phone      only the sections whose name contains "phone"
import { launchApp, loadSample, screenshot, sleep } from '../browser.mjs';

const only = process.argv[2] || '';
let failures = 0;
function check(label, ok, detail) {
  if (ok) console.log(`  ✓ ${label}`);
  else {
    failures += 1;
    console.log(`  ✗ ${label}${detail === undefined ? '' : `  → ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`}`);
  }
}
// A step the rest of the section builds on: when it fails, the section stops there.
function must(label, ok, detail) {
  check(label, ok, detail);
  if (!ok) throw new Error(`stopped after: ${label}`);
}

// ------------------------------------------------------------------------------------------ helpers

// 12:00 in Tokyo of a day (every page runs in Asia/Tokyo, see test/browser.mjs), as the lend dialog stores it.
const tokyoNoon = (y, m, d) => Date.UTC(y, m - 1, d, 3);
// 30 characters, the longest name the lend dialog takes.
const LONG_LENDER = '高校の同級生でとなりの部屋に住む山田花子さんと妹の桃子ちゃん';
const LONG_NAME = '冬用パジャマとフリースの上着（青い袋に入れてラベルを貼ってある）';

// The sample with marks: Tシャツ lent to 田中さん since 10/20, 旅行用ポーチ in use since 10/25 and 古いカメラ, a thing
// without a place, lent to 鈴木さん since 9/30. `long`: 漫画 lent to someone with a 30-character name and 冬用パジャマ
// (renamed long) in use.
async function markedSeed({ long = false } = {}) {
  const seed = structuredClone(await loadSample());
  Object.assign(seed.items['i-009'], { status: 'lent', lentTo: '田中さん', statusSince: tokyoNoon(2026, 10, 20), sample: false });
  Object.assign(seed.items['i-027'], { status: 'inUse', lentTo: '', statusSince: tokyoNoon(2026, 10, 25), sample: false });
  seed.items['i-lost'] = {
    roomId: 'sample-room', furnitureId: 'f-gone', cellId: 'x1', name: '古いカメラ', note: '', photo: null,
    status: 'lent', lentTo: '鈴木さん', statusSince: tokyoNoon(2026, 9, 30), createdAt: 1793368700000, updatedAt: 1793368700000,
  };
  if (long) {
    Object.assign(seed.items['i-002'], { status: 'lent', lentTo: LONG_LENDER, statusSince: tokyoNoon(2026, 10, 3), sample: false });
    Object.assign(seed.items['i-011'], { name: LONG_NAME, status: 'inUse', lentTo: '', statusSince: tokyoNoon(2026, 10, 28), sample: false });
  }
  return seed;
}

const act = (page, name, ...args) => page.evaluate(([n, a]) => window.__shimai.actions[n](...a), [name, args]);
const until = (page, fn, arg, timeout = 6000) => page.waitForFunction(fn, arg, { timeout }).then(() => true, () => false);
// A person looks before tapping a 状態 button that has just appeared (a tap within half a second ends a double tap).
const look = () => sleep(600);
const visibleText = (page, sel) => page.evaluate((s) => Array.from(document.querySelectorAll(s))
  .filter((n) => n.getClientRects().length && !n.closest('[hidden]')).map((n) => n.textContent.trim()), sel);
const activeInfo = (page) => page.evaluate(() => {
  const a = document.activeElement;
  return { tag: a?.tagName, act: a?.dataset?.act ?? null, text: a?.textContent?.trim().slice(0, 30), inModal: !!a?.closest('.modal-layer') };
});

// Reads `read()` until `cond` holds (or the time is up): { ok, v } with the last value read.
async function waitFor(read, cond, timeout = 6000) {
  const end = Date.now() + timeout;
  for (;;) {
    const v = await read();
    if (cond(v)) return { ok: true, v };
    if (Date.now() > end) return { ok: false, v };
    await sleep(80);
  }
}

// Two frames, then every finite CSS animation/transition, then a pause (as in test/e2e/ui.mjs).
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
  await screenshot(page, `marks-${name}`);
}

const waitTitle = (page, text) => until(page, (t) => document.getElementById('pv-title')?.textContent.trim() === t, text);
const waitToast = (page, text) => until(page, (t) => Array.from(document.querySelectorAll('.toast')).some((n) => n.textContent.includes(t)), text);

async function clearToasts(page) {
  await page.evaluate(() => document.querySelectorAll('#toast-root .toast').forEach((t) => t.click()));
  await until(page, () => !document.querySelector('#toast-root .toast'), null, 3000);
}

async function full(page) {
  await page.evaluate(() => window.__shimai.ui.setSheet('full'));
  await settle(page, 300);
}

async function overview(page) {
  await act(page, 'selectFurniture', null);
  return waitTitle(page, 'サンプルの部屋');
}

const today = (page) => page.evaluate(() => {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return {
    md: `${d.getMonth() + 1}/${d.getDate()}`, iso: `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`,
    noon: new Date(d.getFullYear(), d.getMonth(), d.getDate(), 12).getTime(), year: d.getFullYear(),
  };
});

const itemState = (page, id) => page.evaluate((i) => {
  const it = window.__shimai.getState().items.find((x) => x.id === i);
  return it ? {
    name: it.name, status: it.status ?? null, lentTo: it.lentTo ?? '', statusSince: it.statusSince ?? 0,
    sample: it.sample === true, furnitureId: it.furnitureId, cellId: it.cellId,
  } : null;
}, id);

// The 状態 block of the item screen as a person sees it.
const statusBlock = (page) => page.evaluate(() => {
  const vis = (n) => !!n && n.getClientRects().length > 0 && !n.closest('[hidden]');
  const b = document.querySelector('[data-screen="item"] .item-status');
  if (!vis(b)) return { shown: false, exists: !!b };
  const chip = b.querySelector('.chip-mark');
  const text = b.querySelector('.status-text');
  return {
    shown: true, status: b.dataset.status ?? null,
    caption: b.querySelector('.status-caption')?.textContent ?? '',
    chip: vis(chip) ? chip.textContent : '', chipStatus: vis(chip) ? chip.dataset.status ?? '' : '',
    text: vis(text) ? text.textContent : '',
    buttons: Array.from(b.querySelectorAll('.btn')).filter(vis).map((n) => n.textContent.trim()),
    beforeLoc: !!b.nextElementSibling?.classList.contains('item-loc'),
  };
});

// The open lend dialog, or null.
const lendDialog = (page) => page.evaluate(() => {
  const vis = (n) => !!n && n.getClientRects().length > 0 && !n.closest('[hidden]');
  const d = document.querySelector('.modal-layer:not(.is-closing) .dialog-lend');
  if (!d) return null;
  const who = d.querySelector('input[type="text"]');
  const day = d.querySelector('input[type="date"]');
  const a = document.activeElement;
  return {
    title: d.querySelector('.dialog-title')?.textContent ?? '',
    labels: Array.from(d.querySelectorAll('label')).map((l) => l.textContent),
    labelled: !!who && !!day && !!d.querySelector(`label[for="${who.id}"]`) && !!d.querySelector(`label[for="${day.id}"]`),
    who: who?.value ?? null, placeholder: who?.placeholder ?? null,
    count: d.querySelector('.field-count')?.textContent ?? '', over: !!d.querySelector('.field-count.is-over'),
    day: day?.value ?? null, max: day?.max ?? null,
    errors: Array.from(d.querySelectorAll('.field-msg.is-error')).filter(vis).map((n) => n.textContent),
    invalid: Array.from(d.querySelectorAll('input[aria-invalid="true"]')).map((n) => n.type),
    formMsg: vis(d.querySelector('.form-msg')) ? d.querySelector('.form-msg').textContent : '',
    buttons: Array.from(d.querySelectorAll('.btn')).filter(vis).map((n) => n.textContent.trim()),
    focus: a === who ? 'who' : a === day ? 'day' : a === d ? 'dialog' : a?.tagName ?? null,
  };
});
const lendOpen = (page) => until(page, () => !!document.querySelector('.modal-layer:not(.is-closing) .dialog-lend'));
const lendClosed = (page) => until(page, () => !document.querySelector('.dialog-lend'));

// The dialogs that are open (not closing).
const LIVE = '.modal-layer:not(.is-closing)';
const liveDialog = (page, sel = '') => page.evaluate((s) => !!document.querySelector(s), `${LIVE}${sel}`);
const dialogGone = (page) => until(page, (s) => !document.querySelector(s), LIVE, 2000);
// The middle of the box of `sel`, in whole CSS px.
const middle = (page, sel) => page.evaluate((s) => {
  const r = document.querySelector(s).getBoundingClientRect();
  return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
}, sel);
// What the page has at point p, under any dialog: "data-act:text" of the button there (e.g. "delete-item:削除"), "3d"
// for the 3D view, or a class. (An open dialog makes the page inert, which takes it out of hit testing: that is undone
// for the look.)
const under = (page, p) => page.evaluate(({ x, y }) => {
  const inert = Array.from(document.querySelectorAll('[inert]')).filter((n) => !n.closest('#modal-root'));
  inert.forEach((n) => { n.inert = false; });
  try {
    const hit = document.elementsFromPoint(x, y).find((n) => !n.closest('#modal-root'));
    if (hit?.tagName === 'CANVAS') return '3d';
    const b = hit?.closest('[data-act]');
    return b ? `${b.dataset.act}:${b.textContent.trim()}` : String(hit?.className ?? '');
  } finally {
    inert.forEach((n) => { n.inert = true; });
  }
}, p);
// From now on, what the presses and clicks that reach the page (not a dialog) land on; pageHits → them, and forgets them.
const watchPage = (page) => page.evaluate(() => {
  window.__hits = [];
  for (const type of ['pointerdown', 'click']) {
    document.addEventListener(type, (e) => {
      if (!e.isTrusted || e.target.closest?.('#modal-root')) return;
      const t = e.target.tagName === 'CANVAS' ? '3d' : e.target.closest?.('[data-act]')?.dataset.act ?? String(e.target.className);
      window.__hits.push(`${type}:${t}`);
    }, true);
  }
});
const pageHits = (page) => page.evaluate(() => window.__hits.splice(0));

// The overview's 出ている物 section.
const outSection = (page) => page.evaluate(() => {
  const vis = (n) => !!n && n.getClientRects().length > 0 && !n.closest('[hidden]');
  const sec = document.querySelector('[data-screen="overview"] .sec-out');
  if (!vis(sec)) return { shown: false, exists: !!sec };
  const prev = sec.previousElementSibling, next = sec.nextElementSibling;
  return {
    shown: true,
    title: sec.querySelector('.sec-title')?.firstChild?.textContent ?? '',
    count: sec.querySelector('.sec-count')?.textContent ?? '',
    rows: Array.from(sec.querySelectorAll('.row')).filter(vis).map((r) => ({
      id: r.dataset.id, name: r.querySelector('.row-name')?.textContent, sub: r.querySelector('.row-sub')?.textContent,
      thumb: vis(r.querySelector('.thumb')),
    })),
    prev: prev?.querySelector('.fcards') ? 'furniture' : String(prev?.className ?? ''),
    next: next?.querySelector('.tiles') ? 'recent' : String(next?.className ?? ''),
  };
});

// A search result row.
const resultRow = (page, id) => page.evaluate((i) => {
  const vis = (n) => !!n && n.getClientRects().length > 0 && !n.closest('[hidden]');
  const r = document.querySelector(`[data-screen="results"] .res-row[data-id="${i}"]`);
  if (!vis(r)) return null;
  const s = r.querySelector('.res-status');
  return {
    name: r.querySelector('.res-name')?.textContent, loc: r.querySelector('.res-loc')?.textContent,
    status: vis(s) ? s.textContent : '', marks: Array.from(s?.querySelectorAll('mark') ?? []).map((m) => m.textContent),
    lines: Array.from(r.querySelector('.res-text')?.children ?? []).filter(vis).length, label: r.getAttribute('aria-label'),
  };
}, id);

// The mark chip on an item tile of a screen.
const tileMark = (page, screen, id) => page.evaluate(([s, i]) => {
  const vis = (n) => !!n && n.getClientRects().length > 0 && !n.closest('[hidden]');
  const t = document.querySelector(`[data-screen="${s}"] .tile[data-id="${i}"]`);
  if (!vis(t)) return null;
  const chip = t.querySelector('.chip-mark');
  return { mark: vis(chip) ? chip.textContent : '', status: vis(chip) ? chip.dataset.status ?? '' : '', sample: vis(t.querySelector('.chip-sample')) };
}, [screen, id]);

// The mark chip on a row of 場所が未設定の物.
const orphanMark = (page, id) => page.evaluate((i) => {
  const vis = (n) => !!n && n.getClientRects().length > 0 && !n.closest('[hidden]');
  const sec = Array.from(document.querySelectorAll('[data-screen="overview"] .sec'))
    .find((s) => s.querySelector('.sec-title')?.textContent.startsWith('場所が未設定の物'));
  const r = sec?.querySelector(`.row[data-id="${i}"]`);
  if (!vis(r)) return null;
  const chip = r.querySelector('.chip-mark');
  const name = r.querySelector('.row-name');
  const c = chip?.getBoundingClientRect(), n = name?.getBoundingClientRect();
  return {
    name: name?.textContent, sub: r.querySelector('.row-sub')?.textContent, mark: vis(chip) ? chip.textContent : '',
    afterName: !!c && !!n && (c.left >= n.right - 1 || c.top >= n.bottom - 1),
  };
}, id);

// Contrast of the text of every visible element matching `sel` on its own background (WCAG ratio).
const contrasts = (page, sel) => page.evaluate((s) => {
  const parse = (c) => {
    let m = /^rgba?\(([^)]+)\)/.exec(c);
    if (m) {
      const [r, g, b, a = 1] = m[1].split(/[\s,/]+/).filter(Boolean).map(Number);
      return [r / 255, g / 255, b / 255, a];
    }
    m = /^color\(srgb ([^)]+)\)/.exec(c);
    if (m) {
      const [r, g, b, a = 1] = m[1].split(/[\s/]+/).filter(Boolean).map(Number);
      return [r, g, b, a];
    }
    return null;
  };
  const lum = ([r, g, b]) => {
    const f = (v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
  };
  return Array.from(document.querySelectorAll(s)).filter((n) => n.getClientRects().length && !n.closest('[hidden]')).map((n) => {
    const cs = getComputedStyle(n);
    const fg = parse(cs.color), bg = parse(cs.backgroundColor);
    if (!fg || !bg || bg[3] < 1) return { text: n.textContent, ratio: null, fg: cs.color, bg: cs.backgroundColor };
    const [hi, lo] = [lum(fg), lum(bg)].sort((x, y) => y - x);
    return { text: n.textContent, ratio: Math.round(((hi + 0.05) / (lo + 0.05)) * 100) / 100 };
  });
}, sel);

async function chipContrast(page, label) {
  const list = await contrasts(page, '.chip-mark');
  check(`${label}: the marks read clearly (contrast ≥ 4.5)`, list.length > 0 && list.every((c) => c.ratio !== null && c.ratio >= 4.5), list);
}

// No horizontal scrolling anywhere, dialogs included.
async function layoutChecks(page, label) {
  const r = await page.evaluate(() => {
    const doc = document.documentElement;
    const wide = [doc, document.body, ...document.querySelectorAll('.pv-body, .dialog')]
      .filter((n) => n.getClientRects().length && n.scrollWidth > n.clientWidth + 1)
      .map((n) => `${n.className || n.tagName} ${n.scrollWidth}>${n.clientWidth}`);
    return { wide, innerWidth, docWidth: doc.scrollWidth };
  });
  check(`${label}: no horizontal scroll`, r.wide.length === 0 && r.docWidth <= r.innerWidth, r);
}

// Whatever sticks out sideways of the boxes matching `sel`, and buttons or chips whose label is cut.
async function fits(page, sel, label) {
  const out = await page.evaluate((s) => {
    const vis = (n) => n.getClientRects().length > 0 && !n.closest('[hidden]');
    const list = [];
    const boxes = Array.from(document.querySelectorAll(s)).filter(vis);
    if (!boxes.length) list.push(`nothing matches ${s}`);
    for (const box of boxes) {
      const b = box.getBoundingClientRect();
      for (const n of box.querySelectorAll('*')) {
        if (!vis(n)) continue;
        const r = n.getBoundingClientRect();
        if (r.width === 0) continue;
        const name = n.getAttribute('class') || n.tagName;
        if (r.left < b.left - 0.5 || r.right > b.right + 0.5) list.push(`${name} ${Math.round(r.left)}–${Math.round(r.right)} outside ${Math.round(b.left)}–${Math.round(b.right)}`);
        if (n.matches('.btn, .chip') && n.scrollWidth > n.clientWidth + 1) list.push(`「${n.textContent.trim()}」 cut ${n.scrollWidth}>${n.clientWidth}`);
      }
    }
    return list;
  }, sel);
  check(`${label}: fits`, out.length === 0, out);
}

// ------------------------------------------------------------------------------------------ phone

// The whole flow on a phone: mark, lend, change, the chips, search, 出ている物, move / edit / delete.
async function phoneLight() {
  console.log('\n[phone-light] 390×844');
  const app = await launchApp({ mobile: true });
  const { page } = app;
  try {
    await until(page, () => window.__shimai.getState().sceneStatus !== 'loading', null, 20000);
    await settle(page, 600);
    const day = await today(page);
    const oct20 = day.year === 2026 ? '10/20' : '2026/10/20';

    check('overview: no 出ている物 while nothing is out', await waitTitle(page, 'サンプルの部屋') && !(await outSection(page)).shown);

    // Tシャツ through the panel: タンス → 2段目 → Tシャツ.
    await full(page);
    await page.tap('.fcard[data-id="f-chest"]');
    must('tap タンス', await waitTitle(page, 'タンス'));
    await page.tap('[data-screen="furniture"] .elev-cell[data-c="ch2"]');
    must('tap 2段目', await waitTitle(page, '2段目'));
    await full(page);
    await page.tap('[data-screen="cell"] .tile[data-id="i-009"]');
    must('tap Tシャツ', await waitTitle(page, 'Tシャツ'));
    await full(page);

    let b = await statusBlock(page);
    must('the 状態 block: 状態 / しまってある, 使用中にする and 貸し出し中にする',
      b.shown && b.status === 'none' && b.caption === '状態' && b.text === 'しまってある' && b.chip === ''
      && b.buttons.join('|') === '使用中にする|貸し出し中にする', b);
    check('…right before しまってある場所', b.beforeLoc, b);
    check('…the 編集 / 移動 / 削除 row is as before', (await visibleText(page, '.item-actions .btn')).join('|') === '編集|移動|削除');
    check('…Tシャツ is a サンプル before it is marked', (await visibleText(page, '.pv-aside')).includes('サンプル'));
    await layoutChecks(page, 'item');
    await shot(page, 'phone-light-item');

    // 使用中にする → 使用中 since today; しまった → しまってある again.
    const t0 = Date.now();
    await page.tap('[data-act="mark-in-use"]');
    check('使用中にする → toast 使用中にしました', await waitToast(page, '使用中にしました'));
    let r = await waitFor(() => statusBlock(page), (x) => x.status === 'inUse');
    must('…the block turns 使用中', r.ok, r.v);
    check(`…chip 使用中, ${day.md}から, button しまった`, r.v.chip === '使用中' && r.v.chipStatus === 'inUse'
      && r.v.text === `${day.md}から` && r.v.buttons.join('|') === 'しまった', r.v);
    let it = await itemState(page, 'i-009');
    check('…stored: in use since now, and no longer a sample', it.status === 'inUse' && it.lentTo === ''
      && it.statusSince >= t0 - 2000 && it.statusSince <= Date.now() + 2000 && !it.sample, it);
    check('…the サンプル tag leaves the head', !(await visibleText(page, '.pv-aside')).includes('サンプル'));
    await chipContrast(page, 'phone light');
    await shot(page, 'phone-light-item-inuse');
    await look();
    await page.tap('[data-act="mark-stored"]');
    check('しまった → toast しまってある状態に戻しました', await waitToast(page, 'しまってある状態に戻しました'));
    r = await waitFor(() => statusBlock(page), (x) => x.status === 'none');
    check('…しまってある again, with both buttons', r.ok && r.v.text === 'しまってある' && r.v.chip === ''
      && r.v.buttons.join('|') === '使用中にする|貸し出し中にする', r.v);
    it = await itemState(page, 'i-009');
    check('…stored: no mark, no one, no day', it.status === null && it.lentTo === '' && it.statusSince === 0, it);

    // 貸し出し中にする: the dialog, a name too long, then 田中さん today.
    await look();
    await page.tap('[data-act="mark-lent"]');
    must('貸し出し中にする opens the lend dialog', await lendOpen(page));
    await settle(page, 200);
    let d = await lendDialog(page);
    check('…title 「Tシャツ」を貸し出し中にする', d.title === '「Tシャツ」を貸し出し中にする', d);
    check('…相手の名前（任意） (empty, 例：田中さん, 0/30) and 貸した日, both labelled', d.labels.join('|') === '相手の名前（任意）|貸した日'
      && d.labelled && d.who === '' && d.placeholder === '例：田中さん' && d.count === '0/30', d);
    check(`…貸した日 is today (${day.iso}), at most today`, d.day === day.iso && d.max === day.iso, d);
    check('…buttons やめる / 貸し出し中にする', d.buttons.join('|') === 'やめる|貸し出し中にする', d);
    check('…no keyboard pops up by itself on a phone', d.focus === 'dialog', d);
    await layoutChecks(page, 'lend dialog');
    await shot(page, 'phone-light-lend');
    await page.fill('.dialog-lend input[type="text"]', 'あ'.repeat(31));
    d = await lendDialog(page);
    check('31 characters → the counter reads 31/30 in red', d.count === '31/30' && d.over, d);
    await page.tap('.dialog-lend [type="submit"]');
    r = await waitFor(() => lendDialog(page), (x) => !!x && x.errors.length > 0);
    check('…貸し出し中にする → 相手の名前は30文字以内にしてください under the name', r.ok
      && r.v.errors.join('|') === '相手の名前は30文字以内にしてください' && r.v.invalid.join() === 'text', r.v);
    await sleep(300);
    it = await itemState(page, 'i-009');
    check('…nothing saved, the dialog stays', it.status === null && !!(await lendDialog(page)), it);
    await shot(page, 'phone-light-lend-error');
    // An emoji is one character: 29 + 😀 is 30, not 31.
    await page.fill('.dialog-lend input[type="text"]', `${'あ'.repeat(29)}😀`);
    d = await lendDialog(page);
    check('29 characters and an emoji → 30/30, not over, and the message goes', d.count === '30/30' && !d.over && d.errors.length === 0 && d.invalid.length === 0, d);
    await page.fill('.dialog-lend input[type="text"]', '田中さん');
    d = await lendDialog(page);
    check('田中さん → 4/30 and the message goes', d.count === '4/30' && !d.over && d.errors.length === 0 && d.invalid.length === 0, d);
    await page.tap('.dialog-lend [type="submit"]');
    check('貸し出し中にする → toast 貸し出し中にしました', await waitToast(page, '貸し出し中にしました'));
    check('…the dialog closes', await lendClosed(page));
    r = await waitFor(() => statusBlock(page), (x) => x.status === 'lent');
    check(`…chip 貸し出し中, 田中さん・${day.md}から, buttons しまった / 変更`, r.ok && r.v.chip === '貸し出し中'
      && r.v.chipStatus === 'lent' && r.v.text === `田中さん・${day.md}から` && r.v.buttons.join('|') === 'しまった|変更', r.v);
    it = await itemState(page, 'i-009');
    check('…stored: lent to 田中さん since today 12:00', it.status === 'lent' && it.lentTo === '田中さん' && it.statusSince === day.noon, it);
    await shot(page, 'phone-light-item-lent');

    // 変更: prefilled; the day moves to 10/20.
    await clearToasts(page);
    await look();
    await page.tap('[data-act="edit-lent"]');
    must('変更 opens the dialog again', await lendOpen(page));
    d = await lendDialog(page);
    check('…title 貸し出しの記録を変更, prefilled, button 保存する', d.title === '貸し出しの記録を変更' && d.who === '田中さん'
      && d.day === day.iso && d.count === '4/30' && d.buttons.join('|') === 'やめる|保存する', d);
    await page.fill('.dialog-lend input[type="date"]', '2026-10-20');
    await page.tap('.dialog-lend [type="submit"]');
    check('保存する → toast 保存しました', await waitToast(page, '保存しました'));
    check('…the dialog closes', await lendClosed(page));
    r = await waitFor(() => statusBlock(page), (x) => x.text === `田中さん・${oct20}から`);
    check(`…田中さん・${oct20}から`, r.ok && r.v.chip === '貸し出し中', r.v);
    it = await itemState(page, 'i-009');
    check('…stored: the chosen day at 12:00, the same person', it.statusSince === tokyoNoon(2026, 10, 20) && it.lentTo === '田中さん' && it.status === 'lent', it);

    // The day: none, or after today.
    await page.tap('[data-act="edit-lent"]');
    must('変更 once more', await lendOpen(page));
    await page.fill('.dialog-lend input[type="date"]', '');
    await page.tap('.dialog-lend [type="submit"]');
    r = await waitFor(() => lendDialog(page), (x) => !!x && x.errors.length > 0);
    check('no day → 貸した日を入力してください under it', r.ok && r.v.errors.join('|') === '貸した日を入力してください' && r.v.invalid.join() === 'date', r.v);
    await page.fill('.dialog-lend input[type="date"]', `${day.year + 1}-01-01`);
    r = await waitFor(() => lendDialog(page), (x) => !!x && x.errors.join('|') === '貸した日は今日までの日付にしてください');
    check('a day after today → 貸した日は今日までの日付にしてください', r.ok, r.v);
    await page.goBack({ timeout: 5000 }).catch(() => null);
    check('device back closes the dialog', await lendClosed(page));
    check('…and stays on Tシャツ, nothing changed', await waitTitle(page, 'Tシャツ')
      && (await itemState(page, 'i-009')).statusSince === tokyoNoon(2026, 10, 20));
    await page.tap('[data-act="edit-lent"]');
    must('変更 again', await lendOpen(page));
    await page.tap('.dialog-lend .btn-secondary');
    check('やめる closes it', await lendClosed(page));

    // The tile in タンス › 2段目.
    await page.tap('.back-btn');
    must('back → 2段目', await waitTitle(page, '2段目'));
    r = await waitFor(() => tileMark(page, 'cell', 'i-009'), (x) => x?.mark === '貸し出し中');
    check('the tile of Tシャツ in タンス › 2段目 shows 貸し出し中 (no サンプル any more)', r.ok && r.v.status === 'lent' && !r.v.sample, r.v);
    check('…the other tiles show no mark', (await visibleText(page, '[data-screen="cell"] .chip-mark')).length === 1);
    await full(page);
    await shot(page, 'phone-light-cell');

    // 最近しまった物: 旅行用ポーチ, marked 使用中 from its tile.
    must('the overview', await overview(page));
    await full(page);
    check('最近しまった物: 旅行用ポーチ has no mark yet', (await tileMark(page, 'overview', 'i-027'))?.mark === '');
    await page.tap('[data-screen="overview"] .tile[data-id="i-027"]');
    must('tap 旅行用ポーチ', await waitTitle(page, '旅行用ポーチ'));
    await full(page);
    await clearToasts(page);
    await page.tap('[data-act="mark-in-use"]');
    check('使用中にする → 使用中にしました', await waitToast(page, '使用中にしました'));
    must('…in use', (await waitFor(() => statusBlock(page), (x) => x.status === 'inUse')).ok);
    must('the overview again', await overview(page));
    await full(page);
    r = await waitFor(() => tileMark(page, 'overview', 'i-027'), (x) => x?.mark === '使用中');
    check('最近しまった物: its tile shows 使用中', r.ok && r.v.status === 'inUse', r.v);

    // 出ている物.
    r = await waitFor(() => outSection(page), (x) => x.shown && x.rows.length === 2);
    check('出ている物 (2) after 家具 and before 最近しまった物', r.ok && r.v.title === '出ている物' && r.v.count === '2'
      && r.v.prev === 'furniture' && r.v.next === 'recent', r.v);
    check(`…Tシャツ (${oct20}) first, then 旅行用ポーチ (${day.md})`, r.v.rows?.map((x) => x.id).join() === 'i-009,i-027', r.v.rows);
    check('…each row: photo or initial, name, the mark as its second line', r.v.rows?.[0]?.name === 'Tシャツ'
      && r.v.rows[0].sub === `貸し出し中・田中さん・${oct20}から` && r.v.rows[1]?.name === '旅行用ポーチ'
      && r.v.rows[1].sub === `使用中・${day.md}から` && r.v.rows.every((x) => x.thumb), r.v.rows);
    await layoutChecks(page, 'overview');
    await page.evaluate(() => document.querySelector('[data-screen="overview"] .sec-out')?.scrollIntoView({ block: 'start' }));
    await shot(page, 'phone-light-overview');
    await page.tap('[data-screen="overview"] .sec-out .row[data-id="i-009"]');
    must('tap Tシャツ there → its item screen', await waitTitle(page, 'Tシャツ'));
    // Opened from 出ている物: the back button goes straight back to the overview, not through 2段目 and タンス.
    await page.tap('.back-btn');
    must('…the back button → the overview at once', await waitTitle(page, 'サンプルの部屋'));
    await full(page);
    await page.tap('[data-screen="overview"] .sec-out .row[data-id="i-009"]');
    must('tap Tシャツ there again', await waitTitle(page, 'Tシャツ'));

    // Search: by the person, by the mark.
    await page.tap('#search-input');
    await page.keyboard.type('田中', { delay: 40 });
    must('search 田中', await waitTitle(page, '「田中」の検索結果'));
    r = await waitFor(() => resultRow(page, 'i-009'), (x) => !!x?.status);
    check(`…Tシャツ with a third line 貸し出し中・田中さん・${oct20}から, 田中 marked in it`, r.ok && r.v.lines === 3
      && r.v.status === `貸し出し中・田中さん・${oct20}から` && r.v.marks.join() === '田中' && r.v.loc === 'タンス › 2段目', r.v);
    check('…read out with the row', r.v?.label === `Tシャツ、タンス › 2段目、貸し出し中・田中さん・${oct20}から`, r.v);
    check('…the only result', (await visibleText(page, '[data-screen="results"] .res-name')).join() === 'Tシャツ');
    await layoutChecks(page, 'results');
    await shot(page, 'phone-light-results');
    await page.fill('#search-input', '貸し出し中');
    check('search 貸し出し中 lists Tシャツ', await until(page, () => document.getElementById('pv-title')?.textContent.trim() === '「貸し出し中」の検索結果'
      && Array.from(document.querySelectorAll('[data-screen="results"] .res-name')).map((n) => n.textContent).join() === 'Tシャツ'));
    await page.fill('#search-input', '使用中');
    check('search 使用中 lists 旅行用ポーチ', await until(page, () => document.getElementById('pv-title')?.textContent.trim() === '「使用中」の検索結果'
      && Array.from(document.querySelectorAll('[data-screen="results"] .res-name')).map((n) => n.textContent).join() === '旅行用ポーチ'));
    r = await waitFor(() => resultRow(page, 'i-027'), (x) => !!x?.status);
    check(`…with 使用中・${day.md}から`, r.ok && r.v.status === `使用中・${day.md}から` && r.v.marks.join() === '使用中', r.v);
    await page.fill('#search-input', '靴下');
    r = await waitFor(() => resultRow(page, 'i-007'), (x) => !!x);
    check('a thing that is put away has two lines only', r.ok && r.v.status === '' && r.v.lines === 2 && r.v.label === '靴下、タンス › 1段目・左', r.v);
    await page.tap('.search-clear');
    await page.evaluate(() => document.activeElement?.blur());
    must('clearing the search goes back to Tシャツ', await waitTitle(page, 'Tシャツ'));

    // Move and edit keep the mark; deleting takes it away.
    await full(page);
    await page.tap('.item-actions [data-act="move-item"]');
    must('the move dialog', await until(page, () => !!document.querySelector('.dialog-move')));
    await page.selectOption('.dialog-move select >> nth=1', 'ch3');
    await page.tap('.dialog-move [type=submit]');
    check('移動 → 移動しました', await waitToast(page, '移動しました'));
    r = await waitFor(() => itemState(page, 'i-009'), (x) => x?.cellId === 'ch3');
    b = await statusBlock(page);
    check('…moved to 3段目, still 貸し出し中・田中さん', r.ok && r.v.status === 'lent' && r.v.lentTo === '田中さん'
      && r.v.statusSince === tokyoNoon(2026, 10, 20) && b.chip === '貸し出し中' && b.text === `田中さん・${oct20}から`, { it: r.v, b });
    await clearToasts(page);
    await page.tap('.item-actions [data-act="edit-item"]');
    must('the edit form', await until(page, () => document.querySelector('.modal-sheet input.input')?.value === 'Tシャツ'));
    await page.fill('.modal-sheet input.input', 'Tシャツ（白）');
    await page.tap('.modal-sheet [type=submit]');
    check('編集 → 保存しました', await waitToast(page, '保存しました'));
    must('…renamed', await waitTitle(page, 'Tシャツ（白）'));
    it = await itemState(page, 'i-009');
    b = await statusBlock(page);
    check('…still 貸し出し中・田中さん', it.status === 'lent' && it.lentTo === '田中さん' && it.statusSince === tokyoNoon(2026, 10, 20)
      && b.chip === '貸し出し中' && b.text === `田中さん・${oct20}から`, { it, b });
    await page.tap('.item-actions [data-act="delete-item"]');
    must('the delete confirm', await until(page, () => !!document.querySelector('.modal-alert:not(.is-closing) .dialog[role="alertdialog"]')));
    await page.tap('.modal-alert:not(.is-closing) .btn-danger');
    check('削除 → 削除しました', await waitToast(page, '削除しました'));
    check('…gone', await until(page, () => !window.__shimai.getState().items.some((i) => i.id === 'i-009')));
    must('the overview', await overview(page));
    r = await waitFor(() => outSection(page), (x) => x.shown && x.rows.length === 1);
    check('…and from 出ている物: 旅行用ポーチ is left (1)', r.ok && r.v.count === '1' && r.v.rows[0].id === 'i-027', r.v);

    // The last one put away: the section goes.
    await full(page);
    await page.tap('[data-screen="overview"] .sec-out .row[data-id="i-027"]');
    must('tap 旅行用ポーチ in 出ている物', await waitTitle(page, '旅行用ポーチ'));
    await full(page);
    await clearToasts(page);
    await page.tap('[data-act="mark-stored"]');
    check('しまった → しまってある状態に戻しました', await waitToast(page, 'しまってある状態に戻しました'));
    must('…put away', (await waitFor(() => statusBlock(page), (x) => x.status === 'none')).ok);
    must('the overview', await overview(page));
    r = await waitFor(() => outSection(page), (x) => !x.shown);
    check('nothing out → no 出ている物', r.ok && r.v.exists, r.v);

    check('no console errors', app.consoleErrors.length === 0, app.consoleErrors);
    check('no requests to other hosts', app.blockedRequests.length === 0, app.blockedRequests);
  } finally {
    await app.close();
  }
}

// Marks already there (dark): the chips on tiles and rows, 出ている物 in mark order, the item screens, the dialog.
async function darkScreens({ mobile }) {
  const tag = `${mobile ? 'phone' : 'desktop'}-dark`;
  console.log(`\n[${tag}] ${mobile ? '390×844' : '1440×900'}`);
  const app = await launchApp({ mobile, colorScheme: 'dark', seed: await markedSeed() });
  const { page } = app;
  try {
    await until(page, () => window.__shimai.getState().sceneStatus !== 'loading', null, 20000);
    await settle(page, 600);
    if (mobile) await full(page);
    const oct = (d) => (new Date().getFullYear() === 2026 ? `${d}` : `2026/${d}`);
    let r = await waitFor(() => outSection(page), (x) => x.shown && x.rows.length === 3);
    check('出ている物 (3): 古いカメラ (9/30), Tシャツ (10/20), 旅行用ポーチ (10/25)', r.ok && r.v.count === '3'
      && r.v.rows.map((x) => x.id).join() === 'i-lost,i-009,i-027', r.v);
    check('…with their marks', r.v.rows?.map((x) => x.sub).join('|')
      === `貸し出し中・鈴木さん・${oct('9/30')}から|貸し出し中・田中さん・${oct('10/20')}から|使用中・${oct('10/25')}から`, r.v.rows);
    const lost = await orphanMark(page, 'i-lost');
    check('場所が未設定の物: 古いカメラ with 貸し出し中 after its name', lost?.mark === '貸し出し中' && lost.afterName && lost.sub === '場所が未設定', lost);
    check('最近しまった物: 旅行用ポーチ shows 使用中', (await tileMark(page, 'overview', 'i-027'))?.mark === '使用中');
    await chipContrast(page, `${tag} overview`);
    await layoutChecks(page, 'overview');
    await shot(page, `${tag}-overview`);
    await page.evaluate(() => document.querySelector('[data-screen="overview"] .sec-out')?.scrollIntoView({ block: 'start' }));
    await shot(page, `${tag}-overview-out`);

    await act(page, 'selectItem', 'i-009');
    must('Tシャツ', await waitTitle(page, 'Tシャツ'));
    if (mobile) await full(page);
    const b = await statusBlock(page);
    check('the 状態 block: 貸し出し中 / 田中さん・10/20から / しまった, 変更', b.shown && b.chip === '貸し出し中'
      && b.text === `田中さん・${oct('10/20')}から` && b.buttons.join('|') === 'しまった|変更', b);
    await chipContrast(page, `${tag} item`);
    await shot(page, `${tag}-item-lent`);
    if (mobile) await page.tap('[data-act="edit-lent"]');
    else await page.click('[data-act="edit-lent"]');
    must('変更 → the dialog', await lendOpen(page));
    const d = await lendDialog(page);
    check('…prefilled with 田中さん and 2026-10-20', d.who === '田中さん' && d.day === '2026-10-20' && d.title === '貸し出しの記録を変更', d);
    await layoutChecks(page, 'dialog');
    await shot(page, `${tag}-lend`);
    await page.keyboard.press('Escape');
    check('Escape closes it', await lendClosed(page));

    await act(page, 'selectItem', 'i-027');
    must('旅行用ポーチ', await waitTitle(page, '旅行用ポーチ'));
    await shot(page, `${tag}-item-inuse`);
    await act(page, 'selectItem', 'i-007');
    must('靴下', await waitTitle(page, '靴下'));
    await shot(page, `${tag}-item-none`);
    await act(page, 'selectCell', 'f-chest', 'ch2');
    must('タンス › 2段目', await waitTitle(page, '2段目'));
    check('the tile of Tシャツ shows 貸し出し中', (await tileMark(page, 'cell', 'i-009'))?.mark === '貸し出し中');
    await chipContrast(page, `${tag} cell`);
    await shot(page, `${tag}-cell`);
    await act(page, 'setQuery', '貸し出し中');
    must('search 貸し出し中', await waitTitle(page, '「貸し出し中」の検索結果'));
    check('…lists 古いカメラ and Tシャツ', (await visibleText(page, '[data-screen="results"] .res-name')).sort().join() === ['Tシャツ', '古いカメラ'].sort().join());
    r = await waitFor(() => resultRow(page, 'i-lost'), (x) => !!x?.status);
    check('…古いカメラ: 場所が未設定, 貸し出し中・鈴木さん・9/30から', r.ok && r.v.loc === '場所が未設定' && r.v.status === `貸し出し中・鈴木さん・${oct('9/30')}から`, r.v);
    await layoutChecks(page, 'results');
    await shot(page, `${tag}-results`);
    check('no console errors', app.consoleErrors.length === 0, app.consoleErrors);
  } finally {
    await app.close();
  }
}

// 360×740: the 状態 block, the chips, 出ている物 and the dialog fit, with a 30-character name and a long thing name.
async function smallPhone({ scheme }) {
  const tag = `small-${scheme}`;
  console.log(`\n[${tag}] 360×740`);
  check('the long name has 30 characters', LONG_LENDER.length === 30, LONG_LENDER.length);
  const app = await launchApp({ mobile: true, colorScheme: scheme, viewport: { width: 360, height: 740 }, seed: await markedSeed({ long: true }) });
  const { page } = app;
  try {
    await until(page, () => window.__shimai.getState().sceneStatus !== 'loading', null, 20000);
    await settle(page, 600);
    await full(page);
    let r = await waitFor(() => outSection(page), (x) => x.shown && x.rows.length === 5);
    check('出ている物 lists the 5 marked things', r.ok && r.v.rows.map((x) => x.id).join() === 'i-lost,i-002,i-009,i-027,i-011', r.v);
    await layoutChecks(page, 'overview');
    await fits(page, '[data-screen="overview"] .sec-out .row', '出ている物 rows');
    await fits(page, '[data-screen="overview"] .tile', 'recent tiles');
    await fits(page, '[data-screen="overview"] .rows .row', 'rows of 場所が未設定の物');
    await page.evaluate(() => document.querySelector('[data-screen="overview"] .sec-out')?.scrollIntoView({ block: 'start' }));
    await shot(page, `${tag}-overview`);

    await act(page, 'selectItem', 'i-002');
    must('漫画 1〜40巻', await waitTitle(page, '漫画 1〜40巻'));
    await full(page);
    const b = await statusBlock(page);
    check('a 30-character name is shown whole', b.text === `${LONG_LENDER}・${new Date().getFullYear() === 2026 ? '' : '2026/'}10/3から`, b);
    await layoutChecks(page, 'item (lent)');
    await fits(page, '[data-screen="item"] .item-status', 'the 状態 block (lent)');
    await shot(page, `${tag}-item-lent`);
    await page.tap('[data-act="edit-lent"]');
    must('変更 → the dialog', await lendOpen(page));
    await settle(page, 200);
    await layoutChecks(page, 'dialog');
    await fits(page, '.dialog-lend', 'the lend dialog');
    const box = await page.evaluate(() => {
      const r2 = document.querySelector('.dialog-lend').getBoundingClientRect();
      return { left: r2.left, right: r2.right, top: r2.top, bottom: r2.bottom, w: innerWidth, h: innerHeight };
    });
    check('…inside the screen', box.left >= 0 && box.right <= box.w && box.top >= 0 && box.bottom <= box.h, box);
    await shot(page, `${tag}-lend`);
    await page.tap('.dialog-lend .btn-secondary');
    check('…やめる closes it', await lendClosed(page));

    await act(page, 'selectItem', 'i-007');
    must('靴下', await waitTitle(page, '靴下'));
    await full(page);
    await fits(page, '[data-screen="item"] .item-status', 'the 状態 block (しまってある)');
    const row = await page.evaluate(() => Array.from(document.querySelectorAll('[data-screen="item"] .status-actions .btn'))
      .filter((n) => !n.hidden).map((n) => Math.round(n.getBoundingClientRect().top)));
    check('…使用中にする and 貸し出し中にする side by side', row.length === 2 && row[0] === row[1], row);
    await shot(page, `${tag}-item-none`);
    await page.tap('[data-act="mark-lent"]');
    must('貸し出し中にする → the dialog', await lendOpen(page));
    await settle(page, 200);
    await layoutChecks(page, 'dialog (new)');
    await fits(page, '.dialog-lend', 'the lend dialog (new)');
    check('…its buttons on one row', await page.evaluate(() => new Set(Array.from(document.querySelectorAll('.dialog-lend .dialog-actions .btn'))
      .map((n) => Math.round(n.getBoundingClientRect().top))).size === 1));
    await shot(page, `${tag}-lend-new`);
    // An on-screen keyboard covers the lower part: the app reports the visible part on #modal-root (--vvh / --vvt).
    const lifted = await page.evaluate(() => {
      const m = document.getElementById('modal-root');
      m.style.setProperty('--vvh', '420px');
      m.style.setProperty('--vvt', '0px');
      const r = document.querySelector('.dialog-lend').getBoundingClientRect();
      const out = { top: r.top, bottom: r.bottom };
      m.style.setProperty('--vvh', `${Math.round(visualViewport.height)}px`);
      m.style.setProperty('--vvt', `${Math.round(visualViewport.offsetTop)}px`);
      return out;
    });
    check('…with an on-screen keyboard it moves up into the part still visible', lifted.bottom <= 410.5 && lifted.top >= 0, lifted);
    await page.tap('.dialog-lend .btn-secondary');
    check('…やめる closes it', await lendClosed(page));

    await act(page, 'selectItem', 'i-011');
    must('the long-named thing', await waitTitle(page, LONG_NAME));
    await full(page);
    await fits(page, '[data-screen="item"] .item-status', 'the 状態 block (使用中)');
    await shot(page, `${tag}-item-inuse`);
    await act(page, 'selectCell', 'f-chest', 'ch4');
    must('タンス › 4段目', await waitTitle(page, '4段目'));
    await fits(page, '[data-screen="cell"] .tile', 'a tile with a long name and a mark');
    await shot(page, `${tag}-cell`);
    await act(page, 'setQuery', '貸し出し中');
    must('search 貸し出し中', await waitTitle(page, '「貸し出し中」の検索結果'));
    await full(page);
    await layoutChecks(page, 'results');
    await fits(page, '[data-screen="results"] .res-row', 'result rows');
    await shot(page, `${tag}-results`);
    check('no console errors', app.consoleErrors.length === 0, app.consoleErrors);
  } finally {
    await app.close();
  }
}

// Each 使用中 / 貸し出し中 and each date with から in the visible texts of `sel`, with the number of lines it takes
// (1: not broken across lines).
const breaks = (page, sel) => page.evaluate((s) => {
  const out = [];
  for (const n of document.querySelectorAll(s)) {
    if (!n.getClientRects().length || n.closest('[hidden]')) continue;
    const walker = document.createTreeWalker(n, NodeFilter.SHOW_TEXT);
    const nodes = [];
    let all = '';
    for (let t = walker.nextNode(); t; t = walker.nextNode()) {
      nodes.push([t, all.length]);
      all += t.data;
    }
    for (const m of all.matchAll(/(?:\d{4}\/)?\d{1,2}\/\d{1,2}から|貸し出し中|使用中/g)) {
      const end = m.index + m[0].length;
      const [a, af] = nodes.findLast(([t, f]) => f <= m.index && m.index < f + t.data.length);
      const [b, bf] = nodes.findLast(([, f]) => f < end);
      const range = document.createRange();
      range.setStart(a, m.index - af);
      range.setEnd(b, end - bf);
      const tops = new Set(Array.from(range.getClientRects()).filter((r) => r.width > 0).map((r) => Math.round(r.top + r.height / 2)));
      if (tops.size) out.push({ text: m[0], lines: tops.size }); // (0: not shown, as a hidden button's label)
    }
  }
  return out;
}, sel);

// A mark's label and its date (2025/3/3から) are never split across two lines: 出ている物 rows, the item screen and
// search results on the narrowest phone.
async function noBreaks() {
  console.log('\n[phone-small-nobreak] 360×740');
  const seed = await markedSeed({ long: true });
  seed.items['i-005'] = { ...seed.items['i-005'], name: '文庫本', status: 'lent', lentTo: 'お隣の鈴木さん', statusSince: tokyoNoon(2025, 3, 3), sample: false };
  const app = await launchApp({ mobile: true, viewport: { width: 360, height: 740 }, seed });
  const { page } = app;
  try {
    await until(page, () => window.__shimai.getState().sceneStatus !== 'loading', null, 20000);
    await settle(page, 600);
    await full(page);
    const rows = await breaks(page, '[data-screen="overview"] .sec-out .row');
    check('出ている物: every label and date on one line', rows.length >= 12 && rows.every((x) => x.lines === 1), rows);
    check('…文庫本 shows 2025/3/3から', rows.some((x) => x.text === '2025/3/3から'), rows);
    await page.evaluate(() => document.querySelector('[data-screen="overview"] .sec-out')?.scrollIntoView({ block: 'start' }));
    await shot(page, 'small-light-nobreak-out');
    await act(page, 'selectItem', 'i-005');
    must('文庫本', await waitTitle(page, '文庫本'));
    await full(page);
    const item = await breaks(page, '[data-screen="item"] .status-value');
    check('the item screen: label and date on one line', item.length === 2 && item.every((x) => x.lines === 1), item);
    await act(page, 'setQuery', '鈴木');
    must('search 鈴木', await waitTitle(page, '「鈴木」の検索結果'));
    await full(page);
    const res = await breaks(page, '[data-screen="results"] .res-row');
    check('search results: label and date on one line', res.length >= 4 && res.every((x) => x.lines === 1), res);
    await shot(page, 'small-light-nobreak-results');
    check('no console errors', app.consoleErrors.length === 0, app.consoleErrors);
  } finally {
    await app.close();
  }
}

// Double taps on a phone. The second tap of a double tap lands where the first one did, on whatever is there by then:
// the button that took the place of the one pressed (使用中にする → しまった, しまった → 貸し出し中にする) or the
// backdrop of the dialog the first tap opened. A browser need not report it as a double tap (iOS gives every tap a
// detail of 1), so the taps here are two single clicks 150 ms apart at the same spot.
async function phoneDoubleTaps() {
  console.log('\n[phone-double-tap] 390×844');
  const app = await launchApp({ mobile: true });
  const { page } = app;
  const twice = async (x, y) => {
    await page.mouse.click(x, y);
    await sleep(150);
    await page.mouse.click(x, y);
  };
  // A point of the box of `sel`, at fx / fy of its width / height.
  const spot = (sel, fx = 0.5, fy = 0.5) => page.evaluate(([s, a, b]) => {
    const r = document.querySelector(s).getBoundingClientRect();
    return { x: r.left + r.width * a, y: r.top + r.height * b };
  }, [sel, fx, fy]);
  const shownToasts = () => page.evaluate(() => Array.from(document.querySelectorAll('#toast-root .toast')).map((t) => t.textContent.trim()));
  // Each step starts from a known mark (set through the action), a moment after the screen shows it.
  async function start(status, lentTo = '') {
    if (await lendDialog(page)) {
      await page.keyboard.press('Escape');
      await lendClosed(page);
    }
    await act(page, 'setItemStatus', 'i-009', status ? { status, lentTo, since: status === 'lent' ? Date.now() : null } : {});
    must(`(starts ${status ?? 'put away'})`, (await waitFor(() => statusBlock(page), (x) => x.status === (status ?? 'none'))).ok);
    await clearToasts(page);
    await sleep(700);
    await page.evaluate(() => window.__taps.splice(0));
  }
  try {
    await until(page, () => window.__shimai.getState().sceneStatus !== 'loading', null, 20000);
    await settle(page, 600);
    await act(page, 'selectItem', 'i-009');
    must('Tシャツ', await waitTitle(page, 'Tシャツ'));
    await full(page);
    // What each click landed on.
    await page.evaluate(() => {
      window.__taps = [];
      document.addEventListener('click', (e) => {
        const t = e.target.closest('[data-act]');
        window.__taps.push(t ? t.dataset.act : String(e.target.className));
      }, true);
    });
    const taps = () => page.evaluate(() => window.__taps.splice(0));

    // 使用中にする twice: the second tap lands on しまった, which took its place.
    await start(null);
    let p = await spot('[data-act="mark-in-use"]');
    await twice(p.x, p.y);
    await sleep(900);
    let it = await itemState(page, 'i-009');
    let b = await statusBlock(page);
    check('(the second tap lands on しまった)', (await taps()).join() === 'mark-in-use,mark-stored');
    check('a double tap on 使用中にする marks it once (the second tap, on しまった, does nothing)',
      it.status === 'inUse' && b.status === 'inUse' && b.buttons.join('|') === 'しまった', { it, b });
    check('…one toast: 使用中にしました', (await shownToasts()).join('|') === '使用中にしました', await shownToasts());

    // しまった twice: the second tap lands on 貸し出し中にする (the right part of the full-width しまった).
    await start('inUse');
    p = await spot('[data-act="mark-stored"]', 0.75);
    await twice(p.x, p.y);
    await sleep(900);
    check('(the second tap lands on 貸し出し中にする)', (await taps()).slice(0, 2).join() === 'mark-stored,mark-lent');
    it = await itemState(page, 'i-009');
    b = await statusBlock(page);
    check('a double tap on しまった puts it away and opens nothing', it.status === null && b.status === 'none'
      && !(await lendDialog(page)), { it, b, dialog: await lendDialog(page) });
    check('…one toast: しまってある状態に戻しました', (await shownToasts()).join('|') === 'しまってある状態に戻しました', await shownToasts());

    // しまった twice from 貸し出し中 (its left half): the second tap lands on 使用中にする.
    await start('lent', '田中さん');
    p = await spot('[data-act="mark-stored"]');
    await twice(p.x, p.y);
    await sleep(900);
    check('(the second tap lands on 使用中にする)', (await taps()).join() === 'mark-stored,mark-in-use');
    it = await itemState(page, 'i-009');
    check('a double tap on しまった of a lent thing only puts it away', it.status === null && it.lentTo === '', it);

    // 貸し出し中にする twice: the second tap lands on the backdrop of the dialog the first one opened.
    await start(null);
    p = await spot('[data-act="mark-lent"]');
    await twice(p.x, p.y);
    await sleep(700);
    check('(the second tap lands on the backdrop)', (await taps()).join() === 'mark-lent,modal-backdrop');
    check('a double tap on 貸し出し中にする opens the dialog, which stays open', !!(await lendDialog(page)));

    // 変更 twice: the same.
    await start('lent', '田中さん');
    p = await spot('[data-act="edit-lent"]');
    await twice(p.x, p.y);
    await sleep(700);
    check('a double tap on 変更 opens the dialog, which stays open', !!(await lendDialog(page)));
    // A tap beside a dialog that has been open a while still closes it.
    if (await lendDialog(page)) {
      await page.mouse.click(195, 300);
      check('…a later tap beside it closes it', await lendClosed(page));
    }
    it = await itemState(page, 'i-009');
    check('…still lent to 田中さん', it.status === 'lent' && it.lentTo === '田中さん', it);
    check('no console errors', app.consoleErrors.length === 0, app.consoleErrors);
  } finally {
    await app.close();
  }
}

// A double tap on a dialog's button that closes it: the second tap lands where the first one did, on the page that
// is behind the dialog by then (貸し出し中にする of the lend dialog over 削除, やめる of a confirm over 編集). For half a
// second it does nothing there, and only there: a tap a moment later works, and so do a tap a little further on, a key
// and a dialog that opens next. Real touch taps.
async function phoneGhostTaps() {
  console.log('\n[phone-ghost-tap] 390×844, touch');
  const seed = structuredClone(await loadSample());
  // A long note makes the item screen scroll, so that its 編集・移動・削除 row can be put under a dialog's buttons.
  seed.items['i-009'].note = `メモ：${'長いメモの行です。'.repeat(40)}`;
  const app = await launchApp({ mobile: true, seed });
  const { page } = app;
  const tap = (p) => page.touchscreen.tap(p.x, p.y);
  const away = (a, b) => Math.round(Math.hypot(a.x - b.x, a.y - b.y));
  const shownToasts = () => page.evaluate(() => Array.from(document.querySelectorAll('#toast-root .toast')).map((t) => t.textContent.trim()));
  // A button of the item screen (編集・移動・削除 are those of its last row: 写真を追加 is an edit-item too).
  const BTN = (act) => `.screen[data-screen="item"] ${act.endsWith('-item') ? '.item-actions ' : ''}[data-act="${act}"]`;
  // Scrolls the item screen so that its button `act` is right under point p → what is under p then.
  const putUnder = async (act, p) => {
    await page.evaluate(([sel, y]) => {
      const r = document.querySelector(sel).getBoundingClientRect();
      document.querySelector('.pv-body').scrollTop += r.top + r.height / 2 - y;
    }, [BTN(act), p.y]);
    await sleep(150);
    return under(page, p);
  };
  // A tap that closes the dialog, then the second tap of a double tap at the same spot, 150 ms after the first one
  // and once the dialog has begun to close → { closed, ms from the first tap to the second }.
  const doubleTap = async (p) => {
    const t0 = Date.now();
    await tap(p);
    const closed = await until(page, (s) => !document.querySelector(s), LIVE, 1000);
    await sleep(Math.max(0, 150 - (Date.now() - t0)));
    await tap(p);
    return { closed, ms: Date.now() - t0 };
  };
  const quick = (r) => r.closed && r.ms < 450;
  const confirmOpen = () => until(page, (s) => !!document.querySelector(s), `${LIVE} [role="alertdialog"]`);
  try {
    await until(page, () => window.__shimai.getState().sceneStatus !== 'loading', null, 20000);
    await settle(page, 600);
    await act(page, 'selectItem', 'i-009');
    must('Tシャツ', await waitTitle(page, 'Tシャツ'));
    await full(page);

    // Where 貸し出し中にする of the lend dialog is: 削除 goes under it.
    await page.evaluate((sel) => document.querySelector(sel).scrollIntoView({ block: 'center' }), BTN('mark-lent'));
    await look();
    await tap(await middle(page, BTN('mark-lent')));
    must('(the lend dialog)', await lendOpen(page));
    await settle(page, 100); // where it comes to rest
    const lendPoint = await middle(page, `${LIVE} .dialog-lend [type="submit"]`);
    await page.keyboard.press('Escape');
    must('(closed with Escape)', await lendClosed(page));
    must('(削除 is right under 貸し出し中にする)', (await putUnder('delete-item', lendPoint)) === 'delete-item:削除', await under(page, lendPoint));
    await watchPage(page);

    // A double tap on 貸し出し中にする: lent once, and the second tap does nothing to 削除.
    await look();
    await tap(await middle(page, BTN('mark-lent')));
    must('貸し出し中にする → the dialog', await lendOpen(page));
    await page.fill(`${LIVE} .dialog-lend input[type="text"]`, '山田さん');
    await sleep(600);
    await pageHits(page);
    let r = await doubleTap(lendPoint);
    check('(the second tap comes 150 ms after the first, once the dialog has closed)', quick(r), r);
    await sleep(700);
    const it = await itemState(page, 'i-009');
    check('a double tap on 貸し出し中にする lends it once, to 山田さん', it?.status === 'lent' && it.lentTo === '山田さん', it);
    let hits = await pageHits(page);
    check('…its second tap does nothing to 削除 behind it: nothing on the page gets it, no dialog opens',
      hits.length === 0 && !(await liveDialog(page)), { hits, dialog: await liveDialog(page) });
    check('…one toast: 貸し出し中にしました', (await shownToasts()).join('|') === '貸し出し中にしました', await shownToasts());
    check('…the focus is not on 削除', (await activeInfo(page)).act !== 'delete-item', await activeInfo(page));
    must('(削除 is still under that spot)', (await under(page, lendPoint)) === 'delete-item:削除', await under(page, lendPoint));
    await clearToasts(page);
    await tap(lendPoint);
    must('a tap there a moment later works: 削除 asks first', await confirmOpen());
    hits = await pageHits(page);
    check('…(削除 got it)', hits.join() === 'pointerdown:delete-item,click:delete-item', hits);

    // A double tap on やめる of that confirm, with 編集 behind it: nothing is deleted and no form opens.
    await settle(page, 100);
    const cancelPoint = await middle(page, `${LIVE} [role="alertdialog"] .btn-secondary`);
    must('(編集 is right under やめる)', (await under(page, cancelPoint)) === 'edit-item:編集', await under(page, cancelPoint));
    await sleep(600);
    r = await doubleTap(cancelPoint);
    check('(the second tap comes 150 ms after the first, once the confirm has closed)', quick(r), r);
    await sleep(700);
    hits = await pageHits(page);
    check('a double tap on やめる: nothing deleted, and its second tap does nothing to 編集 behind it (no form opens)',
      !!(await itemState(page, 'i-009')) && hits.length === 0 && !(await liveDialog(page)), { hits, dialog: await liveDialog(page) });
    check('…the focus is back on 削除', (await activeInfo(page)).act === 'delete-item', await activeInfo(page));
    await tap(cancelPoint);
    check('a tap there a moment later works: 編集 opens the form', await until(page, (s) => !!document.querySelector(s), `${LIVE}.modal-sheet`));
    await page.keyboard.press('Escape');
    must('(the form closes)', await dialogGone(page));

    // Right after a tap closes a dialog: a tap a little further on works, so does a key on 編集 (under that spot),
    // and a dialog that opens next takes a tap at that spot.
    const openConfirm = async () => {
      must('(削除 is under that spot, 編集 under やめる)', (await putUnder('delete-item', lendPoint)) === 'delete-item:削除'
        && (await under(page, cancelPoint)) === 'edit-item:編集', [await under(page, lendPoint), await under(page, cancelPoint)]);
      await look();
      await tap(lendPoint);
      must('(削除 asks)', await confirmOpen());
      await sleep(600);
    };
    await openConfirm();
    const movePoint = await middle(page, BTN('move-item'));
    let t0 = Date.now();
    await tap(cancelPoint);
    must('(やめる closes it)', await dialogGone(page));
    await tap(movePoint);
    let ms = Date.now() - t0;
    check(`a tap ${away(movePoint, cancelPoint)} px away right after works: 移動 opens its dialog`,
      ms < 450 && away(movePoint, cancelPoint) > 60 && await until(page, (s) => !!document.querySelector(s), `${LIVE} .dialog-move`), { ms });
    await page.keyboard.press('Escape');
    must('(closed)', await dialogGone(page));

    await openConfirm();
    t0 = Date.now();
    await tap(cancelPoint);
    must('(やめる closes it)', await dialogGone(page));
    await page.focus(BTN('edit-item'));
    await page.keyboard.press('Enter');
    ms = Date.now() - t0;
    check('Enter on 編集 (under that spot) right after works: the form opens',
      ms < 450 && await until(page, (s) => !!document.querySelector(s), `${LIVE}.modal-sheet`), { ms });
    await page.keyboard.press('Escape');
    must('(the form closes)', await dialogGone(page));

    await openConfirm();
    t0 = Date.now();
    await tap(cancelPoint);
    must('(やめる closes it)', await dialogGone(page));
    const next = await page.evaluate((live) => {
      window.__answer = 'none';
      window.__shimai.ui.confirm({ title: 'もう一つの確認', body: '次に開いたダイアログです。' }).then((v) => { window.__answer = v; });
      const d = document.querySelector(`${live} [role="alertdialog"]`);
      d.getAnimations().forEach((a) => a.finish()); // where it comes to rest
      const b = d.querySelector('.btn-secondary').getBoundingClientRect();
      return { x: Math.round(b.left + b.width / 2), y: Math.round(b.top + b.height / 2) };
    }, LIVE);
    check('(its やめる is at that spot too)', away(next, cancelPoint) < 8, { next, cancelPoint });
    await tap(cancelPoint);
    ms = Date.now() - t0;
    check('a dialog that opens right after takes a tap at that spot: its やめる answers',
      ms < 450 && await until(page, () => window.__answer === false, null, 2000), { ms, answer: await page.evaluate(() => window.__answer) });
    check('…closed', await dialogGone(page));
    check('Tシャツ is still there', !!(await itemState(page, 'i-009')));
    check('no console errors', app.consoleErrors.length === 0, app.consoleErrors);
  } finally {
    await app.close();
  }
}

// ------------------------------------------------------------------------------------------ desktop

// Keyboard: Enter on the buttons, Enter in the name field, Escape, where the focus goes; a double click marks once.
async function desktopKeyboard() {
  console.log('\n[desktop-light] 1440×900, keyboard');
  const app = await launchApp({ mobile: false });
  const { page } = app;
  try {
    await until(page, () => window.__shimai.getState().sceneStatus !== 'loading', null, 20000);
    await settle(page, 600);
    const day = await today(page);
    await act(page, 'selectItem', 'i-009');
    must('Tシャツ', await waitTitle(page, 'Tシャツ'));
    await page.focus('[data-act="mark-lent"]');
    await page.keyboard.press('Enter');
    must('Enter on 貸し出し中にする opens the dialog', await lendOpen(page));
    let d = await lendDialog(page);
    check('…the focus is in 相手の名前', d.focus === 'who', d);
    await page.keyboard.type('佐藤さん');
    await shot(page, 'desktop-light-lend');
    await page.keyboard.press('Enter');
    check('Enter in the field → 貸し出し中にしました', await waitToast(page, '貸し出し中にしました'));
    check('…closed', await lendClosed(page));
    let r = await waitFor(() => statusBlock(page), (x) => x.status === 'lent');
    check(`…佐藤さん・${day.md}から`, r.ok && r.v.text === `佐藤さん・${day.md}から`, r.v);
    check('…the focus goes to しまった (貸し出し中にする is gone)', await until(page, () => document.activeElement?.dataset.act === 'mark-stored'), await activeInfo(page));
    await page.keyboard.press('Tab');
    check('Tab → 変更', (await activeInfo(page)).act === 'edit-lent', await activeInfo(page));
    await page.keyboard.press('Enter');
    must('Enter on 変更 → the dialog', await lendOpen(page));
    d = await lendDialog(page);
    check('…focus in the name, prefilled', d.focus === 'who' && d.who === '佐藤さん' && d.title === '貸し出しの記録を変更', d);
    await page.keyboard.press('Escape');
    check('Escape closes it', await lendClosed(page));
    check('…focus back on 変更', await until(page, () => document.activeElement?.dataset.act === 'edit-lent'), await activeInfo(page));
    check('…nothing changed', (await itemState(page, 'i-009')).lentTo === '佐藤さん');
    await page.keyboard.press('Enter');
    must('変更 again', await lendOpen(page));
    await page.keyboard.press('Enter');
    check('保存する without a change just closes', await lendClosed(page));
    await shot(page, 'desktop-light-item-lent');
    await clearToasts(page);
    await page.focus('[data-act="mark-stored"]');
    await page.keyboard.press('Enter');
    check('Enter on しまった → しまってある状態に戻しました', await waitToast(page, 'しまってある状態に戻しました'));
    check('…the focus goes to 使用中にする', await until(page, () => document.activeElement?.dataset.act === 'mark-in-use'), await activeInfo(page));
    await clearToasts(page);
    await look();
    await page.dblclick('[data-act="mark-in-use"]');
    check('a double click on 使用中にする → 使用中にしました', await waitToast(page, '使用中にしました'));
    await sleep(700);
    const it = await itemState(page, 'i-009');
    check('…marked once: the second click does not take it back', it.status === 'inUse', it);
    r = await waitFor(() => statusBlock(page), (x) => x.status === 'inUse');
    check('…使用中 / しまった', r.ok && r.v.chip === '使用中' && r.v.buttons.join('|') === 'しまった', r.v);
    await shot(page, 'desktop-light-item-inuse');
    await overview(page);
    r = await waitFor(() => outSection(page), (x) => x.shown);
    check('出ている物: Tシャツ, 使用中', r.ok && r.v.rows.map((x) => `${x.name}:${x.sub}`).join() === `Tシャツ:使用中・${day.md}から`, r.v);
    await layoutChecks(page, 'overview');
    await page.evaluate(() => document.querySelector('[data-screen="overview"] .sec-out')?.scrollIntoView({ block: 'start' }));
    await shot(page, 'desktop-light-overview');
    await page.focus('[data-screen="overview"] .sec-out .row');
    await page.keyboard.press('Enter');
    check('Enter on its row opens Tシャツ', await waitTitle(page, 'Tシャツ'));
    await act(page, 'setQuery', '使用中');
    must('search 使用中', await waitTitle(page, '「使用中」の検索結果'));
    await shot(page, 'desktop-light-results');
    check('no console errors', app.consoleErrors.length === 0, app.consoleErrors);
  } finally {
    await app.close();
  }
}

// A database that tells about a write only after it resolved, and slow writes: the focus still lands on the next
// 状態 button, a second press while saving does nothing, the dialog cannot be closed halfway.
async function desktopLate() {
  console.log('\n[desktop-late] 1440×900, slow writes, snapshots after the write');
  const app = await launchApp({ mobile: false, mock: { lateSnapshots: true, writeLatency: 600 } });
  const { page } = app;
  try {
    await until(page, () => window.__shimai.getState().sceneStatus !== 'loading', null, 20000);
    await settle(page, 600);
    const day = await today(page);
    await act(page, 'selectItem', 'i-009');
    must('Tシャツ', await waitTitle(page, 'Tシャツ'));
    await page.focus('[data-act="mark-in-use"]');
    await page.keyboard.press('Enter');
    await sleep(350);
    const busy = await page.evaluate(() => {
      const b = document.querySelector('[data-screen="item"] .item-status');
      return { aria: b?.getAttribute('aria-busy'), opacity: getComputedStyle(b.querySelector('.status-actions')).opacity };
    });
    check('Enter on 使用中にする: while it saves the block says so and dims after a moment', busy.aria === 'true' && Number(busy.opacity) < 1, busy);
    await page.keyboard.press('Enter');
    check('…使用中にしました', await waitToast(page, '使用中にしました'));
    let r = await waitFor(() => statusBlock(page), (x) => x.status === 'inUse');
    check('…使用中', r.ok && r.v.buttons.join('|') === 'しまった', r.v);
    check('…the focus goes to しまった', await until(page, () => document.activeElement?.dataset.act === 'mark-stored'), await activeInfo(page));
    await sleep(900);
    let it = await itemState(page, 'i-009');
    check('…a second Enter while saving did nothing', it.status === 'inUse', it);
    check('…not busy any more', await page.evaluate(() => !document.querySelector('[data-screen="item"] .item-status').hasAttribute('aria-busy')));

    await clearToasts(page);
    await page.keyboard.press('Enter');
    check('Enter on しまった → しまってある状態に戻しました', await waitToast(page, 'しまってある状態に戻しました'));
    check('…the focus goes to 使用中にする', await until(page, () => document.activeElement?.dataset.act === 'mark-in-use'), await activeInfo(page));
    r = await waitFor(() => statusBlock(page), (x) => x.status === 'none');
    check('…しまってある', r.ok, r.v);

    await page.focus('[data-act="mark-lent"]');
    await page.keyboard.press('Enter');
    must('貸し出し中にする → the dialog', await lendOpen(page));
    await page.keyboard.type('鈴木さん');
    await page.keyboard.press('Enter');
    await sleep(150);
    const saving = await page.evaluate(() => {
      const d = document.querySelector('.dialog-lend');
      return {
        busy: d?.getAttribute('aria-busy'), submit: d?.querySelector('[type="submit"]').disabled,
        readOnly: d?.querySelector('input[type="text"]').readOnly, focus: document.activeElement === d?.querySelector('input[type="text"]'),
      };
    });
    check('…while it saves: the buttons wait, the field keeps the focus', saving.busy === 'true' && saving.submit && saving.readOnly && saving.focus, saving);
    await page.keyboard.press('Escape');
    check('…Escape does not close it halfway', !!(await lendDialog(page)));
    check('…貸し出し中にしました', await waitToast(page, '貸し出し中にしました'));
    check('…then it closes', await lendClosed(page));
    r = await waitFor(() => statusBlock(page), (x) => x.status === 'lent');
    check(`…鈴木さん・${day.md}から`, r.ok && r.v.text === `鈴木さん・${day.md}から`, r.v);
    check('…the focus goes to しまった', await until(page, () => document.activeElement?.dataset.act === 'mark-stored'), await activeInfo(page));
    it = await itemState(page, 'i-009');
    check('…stored once, at 12:00 today', it.status === 'lent' && it.lentTo === '鈴木さん' && it.statusSince === day.noon, it);

    // A save that fails: the message, nothing changes, the buttons and the dialog stay usable.
    await clearToasts(page);
    await page.evaluate(() => window.__mockClaude.failNext('update', 'quota_exceeded'));
    await page.keyboard.press('Enter');
    check('a failed しまった → the message as a toast', await waitToast(page, '保存容量がいっぱいです'));
    await sleep(300);
    r = await waitFor(() => statusBlock(page), (x) => x.status === 'lent');
    check('…still 貸し出し中 with しまった / 変更', r.ok && r.v.buttons.join('|') === 'しまった|変更', r.v);
    check('…the focus stays on しまった', (await activeInfo(page)).act === 'mark-stored', await activeInfo(page));
    await page.evaluate(() => window.__mockClaude.failNext('update', 'quota_exceeded'));
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');
    must('変更 → the dialog', await lendOpen(page));
    await page.keyboard.press('End');
    await page.keyboard.type('と弟');
    await page.keyboard.press('Enter');
    r = await waitFor(() => lendDialog(page), (x) => !!x && !!x.formMsg);
    check('a failed save → the message in the dialog, which stays open', r.ok && r.v.formMsg.startsWith('保存容量がいっぱいです'), r.v);
    const again = await page.evaluate(() => {
      const d = document.querySelector('.dialog-lend');
      return { submit: d.querySelector('[type="submit"]').disabled, readOnly: d.querySelector('input[type="text"]').readOnly, inside: d.contains(document.activeElement) };
    });
    check('…usable again, the focus inside it', !again.submit && !again.readOnly && again.inside, again);
    await page.keyboard.press('Enter');
    check('…the next try saves', await waitToast(page, '保存しました'));
    check('…and closes', await lendClosed(page));
    it = await itemState(page, 'i-009');
    check('…鈴木さんと弟', it.lentTo === '鈴木さんと弟' && it.statusSince === day.noon, it);
    check('no console errors', app.consoleErrors.length === 0, app.consoleErrors);
  } finally {
    await app.close();
  }
}

// ------------------------------------------------------------------------------------------ read-only

async function readOnly() {
  console.log('\n[readonly] a viewer who cannot edit');
  const app = await launchApp({ mobile: true, mock: { canWrite: false }, seed: await markedSeed() });
  const { page } = app;
  try {
    await settle(page, 500);
    await full(page);
    let r = await waitFor(() => outSection(page), (x) => x.shown && x.rows.length === 3);
    check('出ている物 is there for viewers too', r.ok, r.v);
    await act(page, 'selectItem', 'i-009');
    must('Tシャツ', await waitTitle(page, 'Tシャツ'));
    await full(page);
    const b = await statusBlock(page);
    check('a lent thing: 貸し出し中 and 田中さん・10/20から, no buttons', b.shown && b.chip === '貸し出し中'
      && b.text === `田中さん・${new Date().getFullYear() === 2026 ? '' : '2026/'}10/20から` && b.buttons.length === 0, b);
    await shot(page, 'readonly-item');
    await act(page, 'selectItem', 'i-007');
    must('靴下', await waitTitle(page, '靴下'));
    r = await waitFor(() => statusBlock(page), (x) => !x.shown);
    check('a thing that is put away: no 状態 block', r.ok && r.v.exists, r.v);
    await act(page, 'selectCell', 'f-chest', 'ch2');
    must('タンス › 2段目', await waitTitle(page, '2段目'));
    check('the tile shows 貸し出し中', (await tileMark(page, 'cell', 'i-009'))?.mark === '貸し出し中');
    check('no console errors', app.consoleErrors.length === 0, app.consoleErrors);
  } finally {
    await app.close();
  }
}

// Coming back to the overview with the keyboard (the panel's back button or the device back) gives the focus to the
// entry the thing was opened from, as other lists do: its row in 出ている物, its tile in 最近しまった物, its row in
// 場所が未設定の物; a furniture card gets it back as before, and so does one when the way back left that thing's path.
// A thing opened in 出ている物 goes back to the overview in one step; from the other lists, through its cell and piece.
async function desktopReturn() {
  console.log('\n[desktop-return] 1440×900, keyboard, back to the overview');
  const app = await launchApp({ mobile: false, seed: await markedSeed() });
  const { page } = app;
  const OV = '.screen[data-screen="overview"]';
  const entry = {
    out: (id) => `${OV} .sec-out .row[data-id="${id}"]`,
    recent: (id) => `${OV} .tiles .tile[data-id="${id}"]`,
    orphans: (id) => `${OV} .sec:not(.sec-out) .rows .row[data-id="${id}"]`,
    card: (id) => `${OV} .fcard[data-id="${id}"]`,
  };
  const title = () => page.evaluate(() => document.getElementById('pv-title')?.textContent.trim());
  // Which overview entry has the focus: "out:i-009", "recent:…", "orphans:…", "card:f-bed", or what else has it.
  const focused = () => page.evaluate((ov) => {
    const a = document.activeElement;
    const root = document.querySelector(ov);
    if (!a || !root || root.hidden || !root.contains(a)) return `elsewhere: ${a?.tagName}.${a?.className} ${(a?.textContent ?? '').trim().slice(0, 16)}`;
    const list = a.classList.contains('fcard') ? 'card' : a.closest('.sec-out') ? 'out' : a.closest('.tiles') ? 'recent' : a.closest('.rows') ? 'orphans' : 'other';
    return `${list}:${a.dataset.id ?? ''}`;
  }, OV);
  // Enter on an overview entry → the screen it opens.
  const open = async (list, id, want) => {
    await page.focus(entry[list](id));
    await page.keyboard.press('Enter');
    must(`Enter on ${list}:${id} → ${want}`, await waitTitle(page, want));
  };
  // The panel's back button, pressed with Enter until the overview shows → the titles on the way.
  const backWithKeys = async () => {
    await page.focus('.pv-head .back-btn');
    const titles = [];
    for (let i = 0; i < 4; i += 1) {
      const before = await title();
      await page.keyboard.press('Enter');
      await until(page, (t) => document.getElementById('pv-title')?.textContent.trim() !== t, before, 3000);
      titles.push(await title());
      if (titles.at(-1) === 'サンプルの部屋') break;
    }
    return titles;
  };
  try {
    await until(page, () => window.__shimai.getState().sceneStatus !== 'loading', null, 20000);
    await settle(page, 600);
    must('the overview', await waitTitle(page, 'サンプルの部屋'));

    // 出ている物 → Tシャツ (in タンス › 2段目): back goes straight to the overview, not through its cell and its piece.
    await open('out', 'i-009', 'Tシャツ');
    let titles = await backWithKeys();
    check('back from Tシャツ → the overview at once (not 2段目 → タンス)', titles.join('|') === 'サンプルの部屋', titles);
    check('…the focus is on Tシャツ\'s row in 出ている物 (not the タンス card)', (await focused()) === 'out:i-009', await focused());

    // The same with the device back, from a button on its screen.
    await open('out', 'i-009', 'Tシャツ');
    await page.focus('[data-act="mark-stored"]');
    await page.goBack({ timeout: 3000 }).catch(() => null);
    check('device back from Tシャツ → the overview at once', await waitTitle(page, 'サンプルの部屋'), await title());
    check('…the focus is on its row in 出ている物', await until(page, () => document.activeElement?.closest('.sec-out') !== null, null, 2000) && (await focused()) === 'out:i-009', await focused());

    // Escape and the device back with the focus where opening it put it (the title, which stays): its row gets it too.
    for (const [how, press] of [['Escape', () => page.keyboard.press('Escape')], ['device back', () => page.goBack({ timeout: 3000 }).catch(() => null)]]) {
      await open('out', 'i-009', 'Tシャツ');
      must('…the title has the focus', await until(page, () => document.activeElement?.id === 'pv-title', null, 2000));
      await press();
      check(`${how} from Tシャツ's title → the overview at once`, await waitTitle(page, 'サンプルの部屋'), await title());
      check('…the focus is on its row in 出ている物 (not left on the title)', await until(page, () => document.activeElement?.closest('.sec-out') !== null, null, 2000)
        && (await focused()) === 'out:i-009', await focused());
    }

    // 出ている物 → 古いカメラ (no place): back once.
    await open('out', 'i-lost', '古いカメラ');
    titles = await backWithKeys();
    check('back from 古いカメラ → the overview', titles.join('|') === 'サンプルの部屋', titles);
    check('…the focus is on 古いカメラ\'s row in 出ている物', (await focused()) === 'out:i-lost', await focused());

    // The same with the device back, from a button on the item screen.
    await open('out', 'i-lost', '古いカメラ');
    await page.focus('[data-act="mark-stored"]');
    await page.goBack({ timeout: 3000 }).catch(() => null);
    check('device back from 古いカメラ → the overview', await waitTitle(page, 'サンプルの部屋'), await title());
    check('…the focus is on its row in 出ている物', await until(page, () => document.activeElement?.closest('.sec-out') !== null, null, 2000) && (await focused()) === 'out:i-lost', await focused());

    // 最近しまった物 → 旅行用ポーチ (also in 出ている物): back to its tile.
    await open('recent', 'i-027', '旅行用ポーチ');
    titles = await backWithKeys();
    check('back from 旅行用ポーチ through its cell and ベッド → the overview', titles.length === 3 && titles.at(-2) === 'ベッド' && titles.at(-1) === 'サンプルの部屋', titles);
    check('…the focus is on its tile in 最近しまった物 (not its 出ている物 row, not the ベッド card)', (await focused()) === 'recent:i-027', await focused());

    // The same with Escape, the focus where opening it put it (the title, which stays on every screen on the way):
    // back on the overview its tile takes it from the title.
    await open('recent', 'i-027', '旅行用ポーチ');
    must('…the title has the focus', await until(page, () => document.activeElement?.id === 'pv-title', null, 2000));
    titles = [];
    for (let i = 0; i < 4; i += 1) {
      const before = await title();
      await page.keyboard.press('Escape');
      await until(page, (t) => document.getElementById('pv-title')?.textContent.trim() !== t, before, 3000);
      titles.push(await title());
      if (titles.at(-1) === 'サンプルの部屋') break;
    }
    check('Escape from 旅行用ポーチ\'s title walks back through its cell and ベッド to the overview', titles.length === 3
      && titles.at(-2) === 'ベッド' && titles.at(-1) === 'サンプルの部屋', titles);
    check('…the focus is on its tile in 最近しまった物 (not left on the title)', await until(page, () => !!document.activeElement?.closest('.tiles'), null, 2000)
      && (await focused()) === 'recent:i-027', await focused());

    // 場所が未設定の物 → 古いカメラ.
    await open('orphans', 'i-lost', '古いカメラ');
    titles = await backWithKeys();
    check('back from 古いカメラ (opened in 場所が未設定の物) → the overview', titles.join('|') === 'サンプルの部屋', titles);
    check('…the focus is on its row in 場所が未設定の物', (await focused()) === 'orphans:i-lost', await focused());

    // A furniture card still gets the focus back.
    await open('card', 'f-bed', 'ベッド');
    titles = await backWithKeys();
    check('back from ベッド → the overview', titles.join('|') === 'サンプルの部屋', titles);
    check('…the focus is on the ベッド card', (await focused()) === 'card:f-bed', await focused());

    // Leaving Tシャツ's path on the way (another cell of タンス): its row is forgotten, the card gets the focus.
    await open('out', 'i-009', 'Tシャツ');
    await act(page, 'selectCell', 'f-chest', 'ch1l');
    must('then another cell of タンス', await until(page, () => !['Tシャツ', '2段目'].includes(document.getElementById('pv-title')?.textContent.trim()), null, 3000));
    titles = await backWithKeys();
    check('back → タンス → the overview', titles.join('|') === 'タンス|サンプルの部屋', titles);
    check('…the focus is on the タンス card', (await focused()) === 'card:f-chest', await focused());
    check('no console errors', app.consoleErrors.length === 0, app.consoleErrors);
  } finally {
    await app.close();
  }
}

// A double click on a dialog's button that closes it: the second click lands on the 3D view, which is behind the
// dialog by then, and does nothing there; a click a moment later works.
async function desktopGhostClick() {
  console.log('\n[desktop-ghost-click] 1440×900, a double click');
  const app = await launchApp({ mobile: false });
  const { page } = app;
  const title = () => page.evaluate(() => document.getElementById('pv-title')?.textContent.trim());
  try {
    await until(page, () => window.__shimai.getState().sceneStatus !== 'loading', null, 20000);
    await settle(page, 600);
    await act(page, 'selectItem', 'i-009');
    must('Tシャツ', await waitTitle(page, 'Tシャツ'));
    await settle(page, 900); // the view has come to タンス
    await page.click('[data-act="mark-lent"]');
    must('貸し出し中にする → the dialog', await lendOpen(page));
    await settle(page, 100); // where it comes to rest
    const p = await middle(page, `${LIVE} .dialog-lend [type="submit"]`);
    must('(the 3D view is right behind 貸し出し中にする)', (await under(page, p)) === '3d', await under(page, p));
    await page.keyboard.type('佐藤さん');
    await sleep(600);
    await watchPage(page);
    const t0 = Date.now();
    await page.mouse.click(p.x, p.y);
    const closed = await until(page, (s) => !document.querySelector(s), LIVE, 1000);
    await sleep(Math.max(0, 120 - (Date.now() - t0)));
    await page.mouse.down({ clickCount: 2 });
    await page.mouse.up({ clickCount: 2 });
    const ms = Date.now() - t0;
    check('(the second click of the double click comes once the dialog has closed)', closed && ms < 450, { closed, ms });
    await sleep(700);
    const it = await itemState(page, 'i-009');
    check('a double click on 貸し出し中にする lends it once, to 佐藤さん', it?.status === 'lent' && it.lentTo === '佐藤さん', it);
    const hits = await pageHits(page);
    const sel = await page.evaluate(() => ({ ...window.__shimai.getState().selection }));
    check('…its second click does nothing to the 3D view behind it: still Tシャツ',
      hits.length === 0 && sel.itemId === 'i-009' && (await title()) === 'Tシャツ', { hits, sel, title: await title() });
    must('(the 3D view is still behind that spot)', (await under(page, p)) === '3d', await under(page, p));
    await page.mouse.click(p.x, p.y);
    check('a click there a moment later works: the 3D view takes it (Tシャツ is left)',
      await until(page, () => document.getElementById('pv-title')?.textContent.trim() !== 'Tシャツ', null, 3000), await title());
    check('…(the 3D view got it)', (await pageHits(page)).join() === 'pointerdown:3d,click:3d');
    check('no console errors', app.consoleErrors.length === 0, app.consoleErrors);
  } finally {
    await app.close();
  }
}

// ------------------------------------------------------------------------------------------ run

const SECTIONS = [
  ['phone-light', () => phoneLight()],
  ['phone-dark', () => darkScreens({ mobile: true })],
  ['phone-small-light', () => smallPhone({ scheme: 'light' })],
  ['phone-small-dark', () => smallPhone({ scheme: 'dark' })],
  ['phone-small-nobreak', () => noBreaks()],
  ['phone-double-tap', () => phoneDoubleTaps()],
  ['phone-ghost-tap', () => phoneGhostTaps()],
  ['desktop-keyboard', () => desktopKeyboard()],
  ['desktop-late', () => desktopLate()],
  ['desktop-return', () => desktopReturn()],
  ['desktop-ghost-click', () => desktopGhostClick()],
  ['desktop-dark', () => darkScreens({ mobile: false })],
  ['readonly', () => readOnly()],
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
