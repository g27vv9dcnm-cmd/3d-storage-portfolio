// 続けて登録 (design §6.7 "Item form", plan Task 5): several things registered in a row from one form.
// Phone 390×844 (touch, light) through the panel, the same phone with quick hands (double tap, held Enter), 360×740
// (light and dark) for the footer and the header, desktop 1440×900 with the keyboard. The name field must keep the
// focus through every 登録して次へ — right after the press, while the thing is saved and after — or a phone's keyboard
// drops after each thing. Screenshots go to test/out/register-*.png. Exit code 1 on any failure.
//   node test/e2e/register.mjs            all sections
//   node test/e2e/register.mjs small      only the sections whose name contains "small"
import zlib from 'node:zlib';
import { launchApp, screenshot, sleep } from '../browser.mjs';

const only = process.argv[2] || '';
let failures = 0;
function check(label, ok, detail) {
  if (ok) console.log(`  ✓ ${label}`);
  else {
    failures += 1;
    console.log(`  ✗ ${label}${detail === undefined ? '' : `  → ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`}`);
  }
}
// A step the rest of a section builds on: a failure stops the section.
class Stop extends Error {}
function must(ok, label, detail) {
  check(label, ok, detail);
  if (!ok) throw new Stop(label);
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

// A small RGB PNG (a striped "glove" photo) without any dependency.
function makePng(width = 360, height = 270) {
  const row = width * 3 + 1;
  const raw = Buffer.alloc(row * height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const o = y * row + 1 + x * 3;
      const inside = Math.abs(x - width / 2) < width * 0.22 && y > height * 0.2 && y < height * 0.85;
      const stripe = Math.floor(y / 14) % 2 === 0;
      const [r, g, b] = inside ? (stripe ? [44, 79, 134] : [232, 195, 90]) : [214, 228, 236];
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

const PHOTO = { name: 'tebukuro.png', mimeType: 'image/png', buffer: makePng() };

const FORM = '.modal-layer:not(.is-closing) form.form';
const NAME = `${FORM} input.input`;

const until = (page, fn, arg, timeout = 8000) => page.waitForFunction(fn, arg, { timeout }).then(() => true, () => false);
const act = (page, name, ...args) => page.evaluate(([n, a]) => window.__shimai.actions[n](...a), [name, args]);
const waitTitle = (page, text) => until(page, (t) => document.getElementById('pv-title')?.textContent.trim() === t, text);
const crumbs = (page) => page.evaluate(() => Array.from(document.querySelectorAll('.crumbs .crumb')).map((n) => n.textContent).join('|'));
const waitToast = (page, text) => until(page, (t) => Array.from(document.querySelectorAll('.toast .toast-text')).some((n) => n.textContent === t), text);
const toasts = (page) => page.evaluate(() => Array.from(document.querySelectorAll('.toast:not(.is-leaving) .toast-text')).map((n) => n.textContent));
const itemCount = (page) => page.evaluate(() => window.__shimai.getState().items.length);
// name → "furnitureId/cellId" (+ "+photo") of the stored things with these names.
const stored = (page, names) => page.evaluate((list) => Object.fromEntries(window.__shimai.getState().items
  .filter((i) => list.includes(i.name)).map((i) => [i.name, `${i.furnitureId}/${i.cellId}${i.photo ? '+photo' : ''}`])), names);
const formGone = (page) => until(page, () => !document.querySelector('.modal-layer'));
const button = (page, name) => page.locator(FORM).getByRole('button', { name, exact: true });
// The footer's 閉じる (the × in the header is called 閉じる too).
const footButton = (page, name) => page.locator(`${FORM} .form-foot`).getByRole('button', { name, exact: true });
const cellTiles = (page) => page.evaluate(() => Array.from(document.querySelectorAll('[data-screen="cell"] .tile-name')).map((n) => n.textContent));

// Two frames, then every finite CSS animation/transition, then a pause (as in ui.mjs).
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
  await screenshot(page, `register-${name}`);
}

// What the open form shows: its fields, the run chip and line under the title, the footer, the focus.
const formInfo = (page) => page.evaluate((sel) => {
  const f = document.querySelector(sel);
  if (!f) return null;
  const shown = (n) => !!n && n.getClientRects().length > 0 && !n.closest('[hidden]');
  const name = f.querySelector('input.input');
  const head = f.querySelector('.form-head');
  const leaves = Array.from(head.querySelectorAll('*')).filter((n) => n.children.length === 0 && shown(n));
  const chip = leaves.find((n) => n.textContent.startsWith('続けて登録中')) ?? null;
  const live = head.querySelector('[aria-live="polite"]');
  const body = f.querySelector('.form-body');
  const b = body.getBoundingClientRect(), r = name.getBoundingClientRect();
  const preview = f.querySelector('.pf-preview');
  const a = document.activeElement;
  return {
    title: head.querySelector('h2')?.textContent ?? null,
    name: name.value,
    note: f.querySelector('textarea')?.value ?? null,
    focused: a === name,
    active: a ? `${a.tagName}.${a.className} ${a.textContent?.trim().slice(0, 20) ?? ''}` : null,
    readOnly: name.readOnly,
    disabled: name.disabled,
    enterkeyhint: name.getAttribute('enterkeyhint'),
    chip: chip?.textContent ?? null,
    live: live?.textContent ?? null,
    liveShown: shown(live),
    buttons: Array.from(f.querySelectorAll('.form-foot button')).filter(shown).map((x) => x.textContent.trim()),
    place: Array.from(f.querySelectorAll('select')).map((s) => s.value),
    preview: preview?.dataset.state ?? null,
    previewSrc: preview?.querySelector('img')?.getAttribute('src') ?? null,
    busy: f.getAttribute('aria-busy') === 'true',
    errors: Array.from(f.querySelectorAll('.field-msg.is-error')).filter((n) => shown(n) && n.textContent).map((n) => n.textContent),
    message: shown(f.querySelector('.form-msg')) ? f.querySelector('.form-msg').textContent : null,
    scrollTop: Math.round(body.scrollTop),
    nameInView: r.top >= b.top - 1 && r.bottom <= b.bottom + 1,
    toasts: Array.from(document.querySelectorAll('.toast:not(.is-leaving) .toast-text')).map((n) => n.textContent),
  };
}, FORM);

// Records inside the page every change of the form's busy state (aria-busy) and every blur of the name field, so
// "while saving" is looked at the moment it happens rather than guessed by timing.
async function watchForm(page) {
  await page.evaluate((sel) => {
    const f = document.querySelector(sel);
    const name = f.querySelector('input.input');
    window.__regLog = [];
    name.addEventListener('blur', () => window.__regLog.push({ ev: 'blur', busy: f.getAttribute('aria-busy') === 'true' }));
    new MutationObserver(() => window.__regLog.push({
      ev: f.getAttribute('aria-busy') === 'true' ? 'busy' : 'idle',
      focused: document.activeElement === name, readOnly: name.readOnly, disabled: name.disabled, value: name.value,
      status: f.querySelector('.form-status')?.textContent ?? '',
    })).observe(f, { attributes: true, attributeFilter: ['aria-busy'] });
  }, FORM);
}

// Presses 登録して次へ with `press` and checks that the name field has the focus right after the press, while the
// thing is saved and after; waits for the chip 続けて登録中：{n}個目. → { info, log }
async function pressNext(page, label, press, n) {
  await page.evaluate(() => { window.__regLog.length = 0; });
  await press();
  const right = await formInfo(page);
  check(`${label}: right after the press the name field has the focus`, !!right?.focused, right && { active: right.active, busy: right.busy });
  const want = `続けて登録中：${n}個目`;
  const saved = await until(page, ([sel, text]) => {
    const f = document.querySelector(sel);
    return !!f && f.getAttribute('aria-busy') !== 'true'
      && Array.from(f.querySelectorAll('.form-head *')).some((x) => x.children.length === 0 && x.textContent === text && x.getClientRects().length > 0);
  }, [FORM, want]);
  const info = await formInfo(page);
  const log = await page.evaluate(() => window.__regLog.slice());
  check(`${label}: saved, the form stays open with the chip ${want}`, saved && info?.chip === want, info);
  const busy = log.filter((e) => e.ev === 'busy');
  check(`${label}: while saving the name field keeps the focus, empty and editable for the next name`,
    busy.length > 0 && busy.every((e) => e.focused && !e.readOnly && !e.disabled && e.value === ''), log);
  check(`${label}: …and never loses it`, !log.some((e) => e.ev === 'blur'), log);
  check(`${label}: after saving it has the focus, empty and editable`,
    !!info && info.focused && info.name === '' && !info.readOnly && !info.disabled, info);
  return { info, log };
}

const tapNext = (page) => () => button(page, '登録して次へ').tap();

// Opens the form from the cell screen of タンス › 2段目 (or `cell`) with a tap on 物を登録.
async function openFromCell(page, label, cell = 'ch2') {
  await act(page, 'selectCell', 'f-chest', cell);
  await page.evaluate(() => window.__shimai.ui.setSheet('half'));
  await settle(page, 200);
  await page.tap('[data-act="add-item"]');
  must(await until(page, (s) => !!document.querySelector(s), FORM), `${label}: the form opens`);
  await settle(page, 250);
  await watchForm(page);
}

// No horizontal scrolling anywhere in the page or the form.
async function noSideScroll(page, label) {
  const r = await page.evaluate(() => {
    const doc = document.documentElement;
    const wide = [doc, document.body, ...document.querySelectorAll('.form, .form-head, .form-body, .form-foot')]
      .filter((n) => n.getClientRects().length && n.scrollWidth > n.clientWidth + 1)
      .map((n) => `${n.className || n.tagName} ${n.scrollWidth}>${n.clientWidth}`);
    return { wide, innerWidth, docWidth: doc.scrollWidth };
  });
  check(`${label}: no horizontal scroll`, r.wide.length === 0 && r.docWidth <= r.innerWidth, r);
}

// The footer's buttons: one row, every label on one line and whole, inside the screen, 44 px or taller.
async function footerFits(page, label, labels) {
  const r = await page.evaluate((sel) => {
    const f = document.querySelector(sel);
    const foot = f.querySelector('.form-foot');
    const box = f.getBoundingClientRect();
    const btns = Array.from(foot.querySelectorAll('button')).filter((b) => b.getClientRects().length && !b.closest('[hidden]'));
    const lines = (b) => {
      const range = document.createRange();
      range.selectNodeContents(b);
      return new Set(Array.from(range.getClientRects()).filter((x) => x.width > 0).map((x) => Math.round(x.top))).size;
    };
    return {
      labels: btns.map((b) => b.textContent.trim()),
      tops: btns.map((b) => Math.round(b.getBoundingClientRect().top)),
      lines: btns.map(lines),
      cut: btns.filter((b) => b.scrollWidth > b.clientWidth + 1).map((b) => b.textContent.trim()),
      inside: btns.every((b) => { const x = b.getBoundingClientRect(); return x.left >= box.left - 0.5 && x.right <= box.right + 0.5; }),
      footWide: foot.scrollWidth > foot.clientWidth + 1,
      heights: btns.map((b) => Math.round(b.getBoundingClientRect().height)),
      widths: btns.map((b) => Math.round(b.getBoundingClientRect().width)),
    };
  }, FORM);
  check(`${label}: the footer holds ${labels.join(' · ')}`, r.labels.join('|') === labels.join('|'), r.labels);
  check(`${label}: …all in one row`, new Set(r.tops).size === 1, r);
  check(`${label}: …no label wraps or is cut off`, r.lines.every((n) => n === 1) && r.cut.length === 0, r);
  check(`${label}: …inside the screen`, r.inside && !r.footWide, r);
  check(`${label}: …each at least 44 px tall`, r.heights.every((h) => h >= 44), r.heights);
}

// The header: the title, the chip and the line stay whole inside it.
async function headFits(page, label) {
  const r = await page.evaluate((sel) => {
    const f = document.querySelector(sel);
    const head = f.querySelector('.form-head').getBoundingClientRect();
    const leaves = Array.from(f.querySelectorAll('.form-head *'))
      .filter((n) => n.children.length === 0 && n.textContent.trim() && n.getClientRects().length && !n.closest('[hidden]'));
    const out = leaves.filter((n) => {
      const b = n.getBoundingClientRect();
      return b.left < head.left - 0.5 || b.right > head.right + 0.5 || b.top < head.top - 0.5 || b.bottom > head.bottom + 0.5
        || n.scrollWidth > n.clientWidth + 1;
    }).map((n) => n.textContent);
    return { out, texts: leaves.map((n) => n.textContent) };
  }, FORM);
  check(`${label}: the header's title, chip and line stay whole inside it`, r.out.length === 0, r);
}

// WCAG contrast of the chip's text on the chip and of the line on the form.
function luminance(rgb) {
  const [r, g, b] = rgb.match(/[\d.]+/g).slice(0, 3).map(Number).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const contrast = (a, b) => {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};
async function readable(page, label) {
  const c = await page.evaluate((sel) => {
    const f = document.querySelector(sel);
    const head = f.querySelector('.form-head');
    const chip = Array.from(head.querySelectorAll('*')).find((n) => n.children.length === 0 && n.textContent.startsWith('続けて登録中'));
    const live = head.querySelector('[aria-live="polite"]');
    const cs = (n) => getComputedStyle(n);
    return { chipFg: cs(chip).color, chipBg: cs(chip).backgroundColor, lineFg: cs(live).color, formBg: cs(f).backgroundColor };
  }, FORM);
  const chip = contrast(c.chipFg, c.chipBg);
  const line = contrast(c.lineFg, c.formBg);
  check(`${label}: the chip is readable (contrast ${chip.toFixed(1)} ≥ 4.5)`, chip >= 4.5, c);
  check(`${label}: the line is readable (contrast ${line.toFixed(1)} ≥ 4.5)`, line >= 4.5, c);
}

// ------------------------------------------------------------------------------------------ phone 390

async function phoneRun() {
  console.log('\n[phone-run] 390×844 light, touch');
  // Every write takes 600 ms, so the saving state lasts long enough to be seen from outside as well.
  const app = await launchApp({ mobile: true, mock: { writeLatency: 600 } });
  const { page } = app;
  try {
    await until(page, () => window.__shimai.getState().sceneStatus !== 'loading', null, 20000);
    await settle(page, 600);
    const start = await itemCount(page);

    // タンス card → 2段目 → 物を登録, through the panel.
    await page.evaluate(() => window.__shimai.ui.setSheet('full'));
    await settle(page);
    await page.tap('.fcard[data-id="f-chest"]');
    must(await waitTitle(page, 'タンス'), 'tap the タンス card → タンス');
    await page.tap('[data-screen="furniture"] .elev-cell[data-c="ch2"]');
    must(await waitTitle(page, '2段目'), 'tap 2段目 → 2段目');
    await page.tap('[data-act="add-item"]');
    must(await until(page, (s) => !!document.querySelector(s), FORM), '物を登録 opens the form');
    await settle(page, 300);
    const open = await formInfo(page);
    must(open.buttons.join('|') === 'キャンセル|登録して次へ|登録する', 'the footer reads キャンセル · 登録して次へ · 登録する', open.buttons);
    check('…no run chip and no line yet', open.chip === null && !open.live, open);
    check('…the place is タンス / 2段目', open.place.join('|') === 'f-chest|ch2', open.place);
    check('…Enter in the name field still means 登録する (enterkeyhint="done")', open.enterkeyhint === 'done', open.enterkeyhint);
    await shot(page, 'phone-light-form');
    await watchForm(page);

    // 1. 靴下, without a photo.
    await page.tap(NAME);
    await page.keyboard.type('靴下');
    let { info } = await pressNext(page, '靴下', tapNext(page), 2);
    check('…the line 「靴下」を登録しました, polite and in view', info.live === '「靴下」を登録しました' && info.liveShown, info);
    check('…the place stays タンス / 2段目', info.place.join('|') === 'f-chest|ch2', info.place);
    check('…キャンセル now reads 閉じる', info.buttons.join('|') === '閉じる|登録して次へ|登録する', info.buttons);
    check('…Enter in the name field now means 登録して次へ (enterkeyhint="next")', info.enterkeyhint === 'next', info.enterkeyhint);
    check('…no error shown on the new empty form', info.errors.length === 0 && !info.message, info);
    check('…no toast while the form stays open', info.toasts.length === 0, info.toasts);
    check('…靴下 is stored in タンス / 2段目', (await stored(page, ['靴下']))['靴下'] === 'f-chest/ch2', await stored(page, ['靴下']));
    await shot(page, 'phone-light-run');

    // 2. 手袋, typed straight away (the keyboard never went), with a photo from the library.
    await page.keyboard.type('手袋');
    check('typing goes straight into the name field', (await formInfo(page)).name === '手袋');
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), button(page, '写真を選ぶ').tap()]);
    await chooser.setFiles(PHOTO);
    check('…the picked photo shows in the preview', await until(page, (s) => document.querySelector(`${s} .pf-preview`)?.dataset.state === 'image', FORM));
    await shot(page, 'phone-light-run-photo');
    let log;
    ({ info, log } = await pressNext(page, '手袋 with a photo (the focus was on 写真を選ぶ)', tapNext(page), 3));
    check('…the upload status showed while saving', log.some((e) => e.ev === 'busy' && e.status.includes('写真をアップロード中')), log);
    check('…the line 「手袋」を登録しました', info.live === '「手袋」を登録しました', info.live);
    check('…the preview is empty again', info.preview === 'empty' && !info.previewSrc, info);
    check('…手袋 is stored with its photo', (await stored(page, ['手袋']))['手袋'] === 'f-chest/ch2+photo', await stored(page, ['手袋']));

    // 3. マフラー, with Enter in the name field.
    await page.keyboard.type('マフラー');
    ({ info } = await pressNext(page, 'マフラー by Enter', () => page.keyboard.press('Enter'), 4));
    check('…the line 「マフラー」を登録しました', info.live === '「マフラー」を登録しました', info.live);
    check('…still no toast', info.toasts.length === 0, info.toasts);

    // 4. 登録する on the untouched empty form closes it with one summary toast.
    await button(page, '登録する').tap();
    check('登録する on the empty form closes it', await formGone(page));
    check('…toast 3個を登録しました', await waitToast(page, '3個を登録しました'));
    const after = await toasts(page);
    check('…and no other 登録しました toast', after.filter((t) => t.endsWith('登録しました')).length === 1, after);
    check('…the panel shows タンス › 2段目', (await waitTitle(page, '2段目')) && (await crumbs(page)) === 'サンプルの部屋|タンス', await crumbs(page));
    const tiles = await cellTiles(page);
    check('…with 靴下, 手袋 and マフラー', ['靴下', '手袋', 'マフラー'].every((n) => tiles.includes(n)), tiles);
    check('…and the photo on 手袋', await until(page, () => {
      const t = Array.from(document.querySelectorAll('[data-screen="cell"] .tile')).find((n) => n.querySelector('.tile-name')?.textContent === '手袋');
      return /^\/_blob\//.test(t?.querySelector('img')?.getAttribute('src') ?? '') && !!t.querySelector('.thumb.is-loaded');
    }));
    const three = await stored(page, ['靴下', '手袋', 'マフラー']);
    check('all three are stored in タンス / 2段目 (only 手袋 with a photo)', three['靴下'] === 'f-chest/ch2'
      && three['手袋'] === 'f-chest/ch2+photo' && three['マフラー'] === 'f-chest/ch2', three);
    check('…and nothing else was added', (await itemCount(page)) === start + 3, { start, now: await itemCount(page) });
    await shot(page, 'phone-light-run-closed');

    // The edit form has no 登録して次へ.
    await page.tap('[data-screen="cell"] .tile:has-text("靴下")');
    must(await waitTitle(page, '靴下'), 'the thing 靴下');
    await page.tap('.item-actions [data-act="edit-item"]');
    must(await until(page, (s) => !!document.querySelector(s), FORM), '編集 opens the form');
    const edit = await formInfo(page);
    check('the edit form has キャンセル · 保存する only (no 登録して次へ)', edit.buttons.join('|') === 'キャンセル|保存する', edit.buttons);
    check('…and no run chip', edit.chip === null, edit);
    await button(page, 'キャンセル').tap();
    check('…キャンセル closes it', await formGone(page));

    // An empty name: 登録して次へ explains and saves nothing.
    await openFromCell(page, 'validation');
    let count = await itemCount(page);
    await button(page, '登録して次へ').tap();
    check('登録して次へ with an empty name → 名前を入力してください', await until(page, (s) => Array.from(document.querySelectorAll(`${s} .field-msg.is-error`))
      .some((n) => n.textContent === '名前を入力してください'), FORM));
    info = await formInfo(page);
    check('…nothing saved, no chip, still キャンセル', (await itemCount(page)) === count && info.chip === null && info.buttons[0] === 'キャンセル', info);
    check('…the name field has the focus', info.focused, info.active);

    // A save that fails keeps what was typed (and the focus) for another try.
    await page.keyboard.type('ランプ');
    await page.evaluate(() => window.__mockClaude.failNext('set', 'quota_exceeded'));
    await button(page, '登録して次へ').tap();
    check('a failing save shows its message', await until(page, (s) => !!document.querySelector(`${s} .form-msg:not([hidden])`)?.textContent, FORM));
    info = await formInfo(page);
    check('…keeps ランプ, the focus and an editable field', info.name === 'ランプ' && info.focused && !info.readOnly && !info.disabled, info);
    check('…saves nothing and shows no chip', (await itemCount(page)) === count && info.chip === null, info);
    ({ info } = await pressNext(page, 'ランプ, again', tapNext(page), 2));
    check('…the message is gone on the next empty form', !info.message, info.message);

    // Closing with typed text after one was saved asks first; 破棄する then says 登録しました for the one.
    await page.keyboard.type('マスク');
    await footButton(page, '閉じる').tap();
    const ask = await until(page, () => document.querySelector('.modal-alert .dialog-title')?.textContent === '入力した内容を破棄しますか？');
    check('閉じる with typed text asks 入力した内容を破棄しますか？', ask);
    await shot(page, 'phone-light-discard');
    if (ask) await page.locator('.modal-alert').getByRole('button', { name: '破棄する', exact: true }).tap();
    check('…破棄する closes the form', await formGone(page));
    check('…toast 登録しました (one thing)', await waitToast(page, '登録しました'));
    const kept = await stored(page, ['ランプ', 'マスク']);
    check('…ランプ stored, マスク not', kept['ランプ'] === 'f-chest/ch2' && !kept['マスク'], kept);

    // Before any 登録して次へ, Enter in the name field still registers and closes.
    await openFromCell(page, 'enter');
    await page.tap(NAME);
    await page.keyboard.type('傘');
    await page.keyboard.press('Enter');
    check('Enter before any 登録して次へ registers and closes', await formGone(page));
    check('…toast 登録しました', await waitToast(page, '登録しました'));
    check('…傘 stored in タンス / 2段目', (await stored(page, ['傘']))['傘'] === 'f-chest/ch2', await stored(page, ['傘']));

    // Another place chosen before the second thing: it goes there, and so does the next one.
    await openFromCell(page, 'place');
    await page.tap(NAME);
    await page.keyboard.type('ハンカチ');
    await pressNext(page, 'ハンカチ', tapNext(page), 2);
    await page.selectOption(`${FORM} select >> nth=1`, 'ch3');
    await page.tap(NAME);
    await page.keyboard.type('タオル');
    ({ info } = await pressNext(page, 'タオル (3段目 chosen)', tapNext(page), 3));
    check('…the place stays at 3段目', info.place.join('|') === 'f-chest|ch3', info.place);
    await page.keyboard.type('バスタオル');
    ({ info } = await pressNext(page, 'バスタオル', tapNext(page), 4));
    check('…still 3段目', info.place.join('|') === 'f-chest|ch3', info.place);
    const places = await stored(page, ['ハンカチ', 'タオル', 'バスタオル']);
    check('ハンカチ in 2段目, タオル and バスタオル in 3段目', places['ハンカチ'] === 'f-chest/ch2' && places['タオル'] === 'f-chest/ch3'
      && places['バスタオル'] === 'f-chest/ch3', places);
    await footButton(page, '閉じる').tap();
    check('閉じる on the empty form closes without asking (the chosen place is no change)', await formGone(page)
      && !(await page.evaluate(() => !!document.querySelector('.modal-alert'))));
    check('…toast 3個を登録しました', await waitToast(page, '3個を登録しました'));
    check('…the panel shows the place of the last one: 3段目', await waitTitle(page, '3段目'));
    check('…with タオル and バスタオル', await until(page, () => {
      const names = Array.from(document.querySelectorAll('[data-screen="cell"] .tile-name')).map((n) => n.textContent);
      return names.includes('タオル') && names.includes('バスタオル');
    }));

    check('no console errors', app.consoleErrors.length === 0, app.consoleErrors);
    check('no requests to other hosts', app.blockedRequests.length === 0, app.blockedRequests);
  } finally {
    await app.close();
  }
}

// ------------------------------------------------------------------------------------------ phone, quick hands

// Writes as fast as the mock goes (8 ms): the second tap of a double tap, or a held Enter, lands on the empty form the
// first one just left. It must save nothing and complain of nothing, while a deliberate press there still explains.
// At the end 登録する with a name typed saves that one too and closes.
async function phoneQuick() {
  console.log('\n[phone-quick] 390×844 light, touch, fast writes');
  const app = await launchApp({ mobile: true });
  const { page } = app;
  const chipShown = (n) => until(page, ([sel, text]) => {
    const f = document.querySelector(sel);
    return !!f && f.getAttribute('aria-busy') !== 'true'
      && Array.from(f.querySelectorAll('.form-head *')).some((x) => x.children.length === 0 && x.textContent === text && x.getClientRects().length > 0);
  }, [FORM, `続けて登録中：${n}個目`]);
  const complaints = async () => (await formInfo(page)).errors;
  try {
    await until(page, () => window.__shimai.getState().sceneStatus !== 'loading', null, 20000);
    await settle(page, 500);
    const start = await itemCount(page);
    await openFromCell(page, 'quick');
    await page.tap(NAME);
    await page.keyboard.type('ボタン');

    // A double tap: its second tap lands 60 ms after the first one's save has emptied the form. The page clicks it
    // itself, so a slow test machine cannot stretch the gap.
    await page.evaluate((sel) => {
      const f = document.querySelector(sel);
      const next = Array.from(f.querySelectorAll('.form-foot button')).find((b) => b.textContent.trim() === '登録して次へ');
      window.__second = null;
      const watch = new MutationObserver(() => {
        const chip = Array.from(f.querySelectorAll('.form-head *')).find((x) => x.children.length === 0 && x.textContent === '続けて登録中：2個目');
        if (!chip || chip.closest('[hidden]') || f.getAttribute('aria-busy') === 'true') return;
        watch.disconnect();
        setTimeout(() => {
          next.click();
          window.__second = { clicked: true };
        }, 60);
      });
      watch.observe(f, { subtree: true, childList: true, characterData: true, attributes: true });
    }, FORM);
    await button(page, '登録して次へ').tap();
    must(await chipShown(2), 'the first tap saves ボタン (chip 2個目)');
    must(await until(page, () => !!window.__second?.clicked), 'the second tap lands');
    await settle(page, 150);
    let info = await formInfo(page);
    check('the second tap of a double tap saves nothing more', (await itemCount(page)) === start + 1, { start, now: await itemCount(page) });
    check('…and shows no 名前を入力してください', (await complaints()).length === 0 && info.chip === '続けて登録中：2個目', info);
    check('…the name field keeps the focus', info.focused, info.active);

    // A held Enter: its repeats save nothing, even once the form has been empty for a while.
    await page.keyboard.type('クリップ');
    await page.keyboard.down('Enter');
    must(await chipShown(3), 'Enter saves クリップ (chip 3個目)');
    await sleep(700);
    await page.keyboard.down('Enter'); // a repeat: Enter is still held
    await page.keyboard.up('Enter');
    await settle(page, 150);
    info = await formInfo(page);
    check('a held Enter saves one thing', (await itemCount(page)) === start + 2, { start, now: await itemCount(page) });
    check('…and shows no 名前を入力してください', (await complaints()).length === 0, info);

    // A deliberate press on the empty form still says what is missing.
    await sleep(600);
    await button(page, '登録して次へ').tap();
    check('a deliberate 登録して次へ on the empty form → 名前を入力してください', await until(page, (s) => Array.from(document.querySelectorAll(`${s} .field-msg.is-error`))
      .some((n) => n.textContent === '名前を入力してください'), FORM));
    check('…and saves nothing', (await itemCount(page)) === start + 2);

    // 登録する with a name typed: saves this one too and closes, counting all three.
    await page.keyboard.type('メモ帳');
    check('typing a name clears the message', (await complaints()).length === 0, await complaints());
    await button(page, '登録する').tap();
    check('登録する with a name saves it and closes the form', await formGone(page));
    check('…toast 3個を登録しました', await waitToast(page, '3個を登録しました'));
    const three = await stored(page, ['ボタン', 'クリップ', 'メモ帳']);
    check('…ボタン, クリップ and メモ帳 stored in タンス / 2段目', ['ボタン', 'クリップ', 'メモ帳'].every((n) => three[n] === 'f-chest/ch2')
      && (await itemCount(page)) === start + 3, three);
    check('no console errors', app.consoleErrors.length === 0, app.consoleErrors);
  } finally {
    await app.close();
  }
}

// ------------------------------------------------------------------------------------------ phone, taps while saving

// Writes of 600 ms, as on a slow connection: the second tap of a double tap on 登録して次へ lands while the first thing
// is still being saved, on the disabled button, and so may a tap on 閉じる or on the memo. None of them may take the
// focus from the name field (the browser would give it to the dialog, and a phone would close its keyboard), save a
// second thing or close the form.
async function phoneSlowTaps() {
  console.log('\n[phone-slow-taps] 390×844 light, touch, writes of 600 ms');
  const app = await launchApp({ mobile: true, mock: { writeLatency: 600 } });
  const { page } = app;
  const busy = () => until(page, (s) => document.querySelector(s)?.getAttribute('aria-busy') === 'true', FORM, 3000);
  // A tap where the person's finger lands, even on a disabled button (locator.tap() would wait for it to be enabled).
  const tapOn = async (locator) => {
    const b = await locator.boundingBox();
    await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2);
  };
  try {
    await until(page, () => window.__shimai.getState().sceneStatus !== 'loading', null, 20000);
    await settle(page, 500);
    const start = await itemCount(page);
    await openFromCell(page, 'slow');
    await page.tap(NAME);
    await page.keyboard.type('帽子');
    const next = button(page, '登録して次へ');

    let { info } = await pressNext(page, 'a double tap on 登録して次へ while 帽子 is saved', async () => {
      await tapOn(next);
      must(await busy(), '帽子 is being saved');
      await tapOn(next); // the second tap of the double tap, on the disabled button
    }, 2);
    check('…saves 帽子 once', (await itemCount(page)) === start + 1, { start, now: await itemCount(page) });
    check('…and shows no message', info.errors.length === 0 && !info.message, info);

    await page.keyboard.type('手袋');
    ({ info } = await pressNext(page, 'taps on 閉じる and on the memo while 手袋 is saved', async () => {
      await tapOn(next);
      must(await busy(), '手袋 is being saved');
      await tapOn(footButton(page, '閉じる'));
      await tapOn(page.locator(`${FORM} textarea`));
    }, 3));
    check('…the form stays open, 手袋 saved once', (await itemCount(page)) === start + 2 && info.buttons[0] === '閉じる', info);

    await footButton(page, '閉じる').tap();
    check('閉じる then closes the form', await formGone(page));
    check('…toast 2個を登録しました', await waitToast(page, '2個を登録しました'));
    check('no console errors', app.consoleErrors.length === 0, app.consoleErrors);
  } finally {
    await app.close();
  }
}

// The next name typed while 登録して次へ still saves the last one is kept: it is the next thing's name. A save that
// fails puts the thing back in the form (or, when a next name was typed meanwhile, keeps it and names the one that
// was not registered). A long name in the line under the title is shortened, so that を登録しました always shows.
async function phoneTypeAhead() {
  console.log('\n[phone-type-ahead] 360×740 light, touch, writes of 700 ms');
  const app = await launchApp({ mobile: true, viewport: { width: 360, height: 740 }, mock: { writeLatency: 700 } });
  const { page } = app;
  const busy = () => until(page, (s) => document.querySelector(s)?.getAttribute('aria-busy') === 'true', FORM, 3000);
  const idle = () => until(page, (s) => document.querySelector(s)?.getAttribute('aria-busy') !== 'true', FORM, 8000);
  try {
    await until(page, () => window.__shimai.getState().sceneStatus !== 'loading', null, 20000);
    await settle(page, 600);
    const start = await itemCount(page);
    await openFromCell(page, 'ahead');
    await page.tap(NAME);
    await page.keyboard.type('帽子');
    await button(page, '登録して次へ').tap();
    must(await busy(), '帽子 is being saved');
    let info = await formInfo(page);
    check('while 帽子 saves: the name field is empty, focused and editable', info.name === '' && info.focused && !info.readOnly && !info.disabled, info);
    check('…and shows no 名前を入力してください', info.errors.length === 0, info.errors);
    await page.keyboard.type('マフラー');
    check('…what is typed meanwhile goes in', (await formInfo(page)).name === 'マフラー', await formInfo(page));
    await idle();
    await sleep(100);
    info = await formInfo(page);
    check('帽子 saved: the line 「帽子」を登録しました and マフラー stays as the next name', info.live === '「帽子」を登録しました' && info.name === 'マフラー' && info.focused, info);
    check('…帽子 stored once', JSON.stringify(await stored(page, ['帽子', 'マフラー'])) === JSON.stringify({ 帽子: 'f-chest/ch2' }) && (await itemCount(page)) === start + 1, await stored(page, ['帽子', 'マフラー']));
    await button(page, '登録して次へ').tap();
    must(await busy(), 'マフラー is being saved');
    await idle();
    await sleep(100);
    info = await formInfo(page);
    check('then 登録して次へ saves マフラー', info.live === '「マフラー」を登録しました' && info.name === '' && (await stored(page, ['マフラー'])).マフラー === 'f-chest/ch2', info);

    // A save that fails, nothing typed meanwhile: the form is as it was, with the message.
    await page.keyboard.type('手袋');
    await page.evaluate(() => window.__mockClaude.failNext('set', 'unavailable', { times: 2 }));
    await button(page, '登録して次へ').tap();
    must(await busy(), '手袋 is being saved');
    await idle();
    await sleep(100);
    info = await formInfo(page);
    check('手袋 not saved: the name 手袋 is back, with the message why', info.name === '手袋' && info.message === '通信が不安定なため、保存できませんでした。もう一度お試しください。' && info.focused, info);
    check('…nothing stored', !(await stored(page, ['手袋'])).手袋, await stored(page, ['手袋']));

    // A save that fails while the next name is typed: that name stays, the message says which one was not registered.
    await page.evaluate(() => window.__mockClaude.failNext('set', 'unavailable', { times: 2 }));
    await button(page, '登録して次へ').tap();
    must(await busy(), '手袋 is being saved again');
    await page.keyboard.type('長靴');
    await idle();
    await sleep(100);
    info = await formInfo(page);
    check('手袋 fails again while 長靴 is typed: 長靴 stays, the message names 手袋',
      info.name === '長靴' && info.message === '「手袋」は登録されていません。通信が不安定なため、保存できませんでした。もう一度お試しください。', info);
    await page.fill(NAME, '手袋');
    await button(page, '登録して次へ').tap();
    await idle();
    await sleep(100);
    check('…手袋 then saves', (await stored(page, ['手袋'])).手袋 === 'f-chest/ch2' && (await formInfo(page)).message === null, await formInfo(page));

    // A long name: the line keeps を登録しました in view (two lines at most), the whole name for screen readers.
    const long = 'あいうえおかきくけこさしすせそたちつてとなにぬねのはひふへほまみむめもやゆよらりるれろわをんアイウエオカキクケコサ';
    await page.fill(NAME, long);
    await button(page, '登録して次へ').tap();
    await idle();
    await sleep(150);
    const line = await page.evaluate((sel) => {
      const n = document.querySelector(`${sel} .form-run-text`);
      const shownText = Array.from(n.childNodes).filter((c) => c.nodeType === 3 || c.getAttribute?.('aria-hidden') === 'true').map((c) => c.textContent).join('');
      const spoken = Array.from(n.querySelectorAll('.visually-hidden')).map((c) => c.textContent).join('');
      return { shownText, spoken, clipped: n.scrollHeight > n.clientHeight + 1, lines: Math.round(n.getBoundingClientRect().height / parseFloat(getComputedStyle(n).lineHeight)) };
    }, FORM);
    check(`a ${long.length}-character name: the line shows 「…」を登録しました in full, not clipped`, line.shownText.endsWith('…」を登録しました') && !line.clipped && line.lines <= 2, line);
    check('…and gives the whole name to screen readers', line.spoken === `「${long}」を登録しました`, line);
    await shot(page, 'small-light-longname');

    await footButton(page, '閉じる').tap();
    check('閉じる closes the form', await formGone(page));
    check('no console errors', app.consoleErrors.length === 0, app.consoleErrors);
  } finally {
    await app.close();
  }
}

// ------------------------------------------------------------------------------------------ phone 360

async function smallPhone(scheme) {
  const tag = `small-${scheme}`;
  console.log(`\n[${tag}] 360×740`);
  const app = await launchApp({ mobile: true, colorScheme: scheme, viewport: { width: 360, height: 740 } });
  const { page } = app;
  try {
    await until(page, () => window.__shimai.getState().sceneStatus !== 'loading', null, 20000);
    await settle(page, 500);
    await openFromCell(page, tag);
    await footerFits(page, `${tag} new form`, ['キャンセル', '登録して次へ', '登録する']);
    await noSideScroll(page, `${tag} new form`);
    await shot(page, `${tag}-form`);

    await page.tap(NAME);
    await page.keyboard.type('ハンカチ');
    // As if one had scrolled down to the place picker: the next form starts at the top again.
    const scrolled = await page.evaluate((s) => {
      const b = document.querySelector(`${s} .form-body`);
      b.scrollTop = b.scrollHeight;
      return Math.round(b.scrollTop);
    }, FORM);
    check(`${tag}: the form body scrolls (it is longer than the screen)`, scrolled > 0, scrolled);
    const { info } = await pressNext(page, `${tag} ハンカチ`, tapNext(page), 2);
    check(`${tag}: …the next form starts at the top`, info.scrollTop === 0, info.scrollTop);
    check(`${tag}: …with the name field in view`, info.nameInView, info);
    await footerFits(page, `${tag} run`, ['閉じる', '登録して次へ', '登録する']);
    await headFits(page, `${tag} run`);
    await readable(page, `${tag} run`);
    await noSideScroll(page, `${tag} run`);
    await shot(page, `${tag}-run`);

    await footButton(page, '閉じる').tap();
    check(`${tag}: 閉じる on the empty form closes it`, await formGone(page));
    check(`${tag}: …toast 登録しました`, await waitToast(page, '登録しました'));
    check('no console errors', app.consoleErrors.length === 0, app.consoleErrors);
  } finally {
    await app.close();
  }
}

// ------------------------------------------------------------------------------------------ desktop

async function desktopKeyboard() {
  console.log('\n[desktop] 1440×900 light, keyboard');
  const app = await launchApp({ mobile: false, mock: { writeLatency: 600 } });
  const { page } = app;
  const active = () => page.evaluate(() => {
    const a = document.activeElement;
    return { tag: a?.tagName, text: a?.textContent?.trim().slice(0, 20), act: a?.dataset?.act ?? null };
  });
  try {
    await until(page, () => window.__shimai.getState().sceneStatus !== 'loading', null, 20000);
    await settle(page, 600);
    await act(page, 'selectCell', 'f-chest', 'ch2');
    must(await waitTitle(page, '2段目'), 'タンス › 2段目');
    await page.focus('[data-act="add-item"]');
    await page.keyboard.press('Enter');
    must(await until(page, (s) => document.activeElement?.matches(`${s} input.input`), FORM), 'Enter on 物を登録 opens the form, the name field focused');
    await settle(page, 250);
    await watchForm(page);
    await footerFits(page, 'desktop new form', ['キャンセル', '登録して次へ', '登録する']);

    // Tab from the name field to 登録して次へ (right after キャンセル), Enter on it.
    await page.keyboard.type('靴下');
    const order = [];
    for (let i = 0; i < 12; i += 1) {
      await page.keyboard.press('Tab');
      const a = await active();
      order.push(a.text || a.tag);
      if (a.text === '登録して次へ') break;
    }
    check('Tab reaches 登録して次へ right after キャンセル', order.at(-1) === '登録して次へ' && order.at(-2) === 'キャンセル', order);
    let { info } = await pressNext(page, 'desktop 靴下 (Enter on 登録して次へ)', () => page.keyboard.press('Enter'), 2);
    check('…the line 「靴下」を登録しました', info.live === '「靴下」を登録しました', info.live);

    // Then Enter in the name field.
    await page.keyboard.type('手袋');
    ({ info } = await pressNext(page, 'desktop 手袋 (Enter in the name field)', () => page.keyboard.press('Enter'), 3));
    await footerFits(page, 'desktop run', ['閉じる', '登録して次へ', '登録する']);
    await headFits(page, 'desktop run');
    await readable(page, 'desktop run');
    await shot(page, 'desktop-run');

    // Escape on the untouched form closes it, says how many, and gives the focus back to 物を登録.
    await page.keyboard.press('Escape');
    check('Escape on the empty form closes it', await formGone(page));
    check('…toast 2個を登録しました', await waitToast(page, '2個を登録しました'));
    check('…the focus is back on 物を登録', await until(page, () => document.activeElement?.dataset.act === 'add-item'), await active());
    const two = await stored(page, ['靴下', '手袋']);
    check('…靴下 and 手袋 stored in タンス / 2段目', two['靴下'] === 'f-chest/ch2' && two['手袋'] === 'f-chest/ch2', two);
    await shot(page, 'desktop-closed');
    check('no console errors', app.consoleErrors.length === 0, app.consoleErrors);
    check('no requests to other hosts', app.blockedRequests.length === 0, app.blockedRequests);
  } finally {
    await app.close();
  }
}

// ------------------------------------------------------------------------------------------ IME

// A Japanese conversion still open (not yet committed) when 登録して次へ or 登録する is pressed: the press waits for
// the commit (500 ms at most), so the name saved is the committed text and the next field starts empty; the field
// is never emptied while a conversion is open. The IME is driven through CDP (Input.imeSetComposition opens and
// updates a conversion, Input.insertText commits it).
async function phoneIme() {
  console.log('\n[phone-ime] 390×844 light, touch, a Japanese conversion open while pressing');
  const app = await launchApp({ mobile: true, mock: { writeLatency: 300 } });
  const { page } = app;
  const cdp = await page.context().newCDPSession(page);
  const compose = (text) => cdp.send('Input.imeSetComposition', { text, selectionStart: text.length, selectionEnd: text.length });
  const commit = (text) => cdp.send('Input.insertText', { text });
  try {
    await until(page, () => window.__shimai.getState().sceneStatus !== 'loading', null, 20000);
    await settle(page, 600);
    const start = await itemCount(page);
    await openFromCell(page, 'ime');
    await page.tap(NAME);
    await page.evaluate((sel) => {
      const name = document.querySelector(sel);
      window.__ime = [];
      for (const t of ['compositionstart', 'compositionend']) name.addEventListener(t, () => window.__ime.push(`${t}:${name.value}`));
    }, NAME);

    // 1. すいとう being converted, 登録して次へ tapped, the commit (水筒) 100 ms later.
    await compose('すいとう');
    must((await formInfo(page)).name === 'すいとう', 'a conversion is open in the name field (すいとう)', await formInfo(page));
    let { info } = await pressNext(page, 'ime 水筒', async () => {
      await button(page, '登録して次へ').tap();
      await sleep(100);
      await commit('水筒');
    }, 2);
    let got = await stored(page, ['水筒', 'すいとう']);
    check('…the thing saved is 水筒, the committed text (not すいとう)', got['水筒'] === 'f-chest/ch2' && !got['すいとう'], got);
    check('…the line 「水筒」を登録しました', info.live === '「水筒」を登録しました', info.live);
    check('…one thing saved', (await itemCount(page)) === start + 1, await itemCount(page));
    await sleep(400);
    check('…and the next field stays empty', (await formInfo(page)).name === '', await formInfo(page));

    // 2. A second tap while the first waits for the commit saves nothing more.
    await compose('てぶくろ');
    ({ info } = await pressNext(page, 'ime 手袋 (double tap)', async () => {
      await button(page, '登録して次へ').tap();
      await sleep(120);
      await button(page, '登録して次へ').tap();
      await sleep(80);
      await commit('手袋');
    }, 3));
    got = await stored(page, ['手袋', 'てぶくろ']);
    check('…手袋 saved once', got['手袋'] === 'f-chest/ch2' && !got['てぶくろ'] && (await itemCount(page)) === start + 2, { got, n: await itemCount(page) });
    await sleep(400);
    check('…the next field stays empty', (await formInfo(page)).name === '', await formInfo(page));

    // 3. A conversion that is not committed within 500 ms: what it shows is saved, and the field is not emptied
    // while the conversion is open; once it is committed as it was, the field empties for the next thing.
    await compose('ぼうし');
    await page.evaluate(() => { window.__regLog.length = 0; });
    await button(page, '登録して次へ').tap();
    const late = await until(page, ([sel, text]) => Array.from(document.querySelectorAll(`${sel} .form-head *`))
      .some((x) => x.children.length === 0 && x.textContent === text && x.getClientRects().length > 0), [FORM, '続けて登録中：4個目']);
    await sleep(300);
    info = await formInfo(page);
    got = await stored(page, ['ぼうし']);
    check('no commit within 500 ms: ぼうし (as shown) saved', late && got['ぼうし'] === 'f-chest/ch2', { late, got });
    check('…the field keeps ぼうし while the conversion is open, focused', info.name === 'ぼうし' && info.focused && !info.disabled, info);
    await commit('ぼうし');
    await sleep(200);
    info = await formInfo(page);
    check('…committed as it was: the field empties for the next thing', info.name === '' && info.focused && info.errors.length === 0, info);
    check('…never blurred', !(await page.evaluate(() => window.__regLog.some((e) => e.ev === 'blur'))), await page.evaluate(() => window.__regLog));

    // 4. 登録する pressed without moving the focus (as a tap on iOS does), the commit 100 ms later.
    await compose('かさ');
    await page.evaluate((sel) => Array.from(document.querySelectorAll(`${sel} .form-foot button`)).find((b) => b.textContent.trim() === '登録する').click(), FORM);
    await sleep(100);
    await commit('傘');
    check('登録する during a conversion: the form closes', await formGone(page));
    got = await stored(page, ['傘', 'かさ']);
    check('…the thing saved is 傘, the committed text', got['傘'] === 'f-chest/ch2' && !got['かさ'], got);
    check('…toast 4個を登録しました', await waitToast(page, '4個を登録しました'), await toasts(page));
    check('…every name stored once', (await itemCount(page)) === start + 4, await itemCount(page));
    const ime = await page.evaluate(() => window.__ime);
    check('(the IME events came in pairs)', ime.filter((e) => e.startsWith('compositionstart')).length === ime.filter((e) => e.startsWith('compositionend')).length, ime);
    check('no console errors', app.consoleErrors.length === 0, app.consoleErrors);
  } finally {
    await app.close();
  }
}

// ------------------------------------------------------------------------------------------ run

const SECTIONS = [
  ['phone-run', () => phoneRun()],
  ['phone-quick', () => phoneQuick()],
  ['phone-slow-taps', () => phoneSlowTaps()],
  ['phone-small-light', () => smallPhone('light')],
  ['phone-small-dark', () => smallPhone('dark')],
  ['desktop-keyboard', () => desktopKeyboard()],
  ['phone-ime', () => phoneIme()],
  ['phone-type-ahead', () => phoneTypeAhead()],
];

const started = Date.now();
for (const [name, fn] of SECTIONS) {
  if (only && !name.includes(only)) continue;
  try {
    await fn();
  } catch (error) {
    if (error instanceof Stop) console.log(`  … ${name} stopped`);
    else {
      failures += 1;
      console.log(`  ✗ ${name} crashed: ${error.stack || error}`);
    }
  }
}
console.log(`\n${failures ? `FAILED (${failures})` : 'PASSED'} in ${((Date.now() - started) / 1000).toFixed(1)} s`);
process.exit(failures ? 1 : 0);
