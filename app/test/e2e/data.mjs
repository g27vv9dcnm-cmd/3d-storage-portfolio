// データ: 物の一覧 (CSV), バックアップを保存, バックアップから戻す, and the 使用中/貸し出し中 marks they carry.
// The controller part drives js/main.js through window.__shimai.actions (desktop, sample seed, the mock runtime with its
// downloads namespace); backups saved in the page are parsed again here in Node with js/backup.js.
// The UI part (the データ section at the end of the overview, the restore dialogs) uses real clicks and taps on a
// phone (390×844 and 360×740, touch) and a desktop (1440×900), light and dark; screenshots go to test/out/data-*.png.
// Exit code 1 on any failure.
//   node test/e2e/data.mjs                 all scenarios
//   node test/e2e/data.mjs restore files   only the named ones
import { launchApp, screenshot, sleep } from '../browser.mjs';
import { parseBackup } from '../../js/backup.js';

let failures = 0;
function check(label, ok, detail) {
  if (ok) console.log(`  ✓ ${label}`);
  else {
    failures += 1;
    console.log(`  ✗ ${label}${detail === undefined ? '' : `  → ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`}`);
  }
}

const MSG = {
  readOnly: '閲覧のみのため、変更できません。',
  saveUnavailable: 'この画面ではファイルを保存できません。',
  savePromptOpen: '保存の確認がすでに開いています。閉じてから、もう一度お試しください。',
  saveTooLarge: 'ファイルが大きすぎるため、保存できませんでした。',
  saveFailed: 'ファイルを保存できませんでした。もう一度お試しください。',
  notBackup: 'しまいどころのバックアップではないため、読み込めませんでした。',
  backupTooNew: 'このバックアップは新しい版のしまいどころで作られたため、読み込めませんでした。ページを再読み込みしてから、もう一度お試しください。',
  backupTooLarge: 'ファイルが大きすぎるため、読み込めませんでした。',
  fileUnreadable: 'ファイルを読み込めませんでした。もう一度お試しください。',
  // Why it stopped: a wait, a full store, data gone, signed out, read-only, else the connection.
  restoreStopped: (total, done, code) => {
    const head = `${total}件のうち${done}件を戻しました。`;
    if (code === 'rate_limited' || code === 'resource_exhausted') return `${head}少し待ってから、同じファイルでもう一度戻すと、残りもそろいます。`;
    if (code === 'quota_exceeded' || code === 'quota_or_state') {
      return `${head}保存容量がいっぱいです。不要な物や写真を削除してから、同じファイルでもう一度戻すと、残りもそろいます。`;
    }
    if (code === 'revoked') return `${head}データを利用できなくなりました。ページを開き直してから、同じファイルでもう一度戻すと、残りもそろいます。`;
    if (code === 'upstream_auth') return `${head}ログイン状態を確認できませんでした。ページを再読み込みしてから、同じファイルでもう一度戻すと、残りもそろいます。`;
    if (['not_granted', 'capability_disabled', 'capability_removed', 'read_only'].includes(code)) return `${head}閲覧のみのため、変更できません。`;
    return `${head}通信状態を確認して、同じファイルでもう一度戻すと、残りもそろいます。`;
  },
};
const CSV_HEADER = '名前,部屋,家具,場所（段）,メモ,状態,貸した相手,日付,写真の有無,登録日';

// Page-side helpers (re-installed after every navigation by an init script).
function pageHelpers() {
  window.__t = {
    async png(w = 64, h = 48, color = '#2c4f86') {
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const g = c.getContext('2d');
      g.fillStyle = color;
      g.fillRect(0, 0, w, h);
      g.fillStyle = '#e8c35a';
      g.fillRect(w / 4, h / 4, w / 2, h / 2);
      const blob = await new Promise((resolve) => c.toBlob(resolve, 'image/png'));
      return new File([blob], 'photo.png', { type: 'image/png' });
    },
    async act(name, ...args) {
      try {
        const value = await window.__shimai.actions[name](...args);
        return { ok: true, value: value ?? null };
      } catch (e) {
        return { ok: false, code: e?.code ?? null, message: e?.message ?? String(e), done: e?.done ?? null, total: e?.total ?? null };
      }
    },
    get state() { return window.__shimai.getState(); },
    item(id) { return window.__shimai.getState().items.find((x) => x.id === id) ?? null; },
    // The local date in the page's own time zone (Asia/Tokyo here), as file names carry it.
    today() {
      const d = new Date();
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    },
    async savedFile(i = -1) {
      const list = window.__mockClaude.saved();
      const at = i < 0 ? list.length + i : i;
      const bin = atob(await window.__mockClaude.savedBase64(at));
      return new File([Uint8Array.from(bin, (ch) => ch.charCodeAt(0))], list[at].filename, { type: 'application/zip' });
    },
    async assetIds() {
      const assets = await window.claude.use('assets');
      return (await assets.list()).assets.map((a) => a.id).sort();
    },
    async bytes(blob) { return blob ? Array.from(new Uint8Array(await blob.arrayBuffer())) : null; },
    async served(id) {
      const res = await fetch(`/_blob/${id}`);
      return res.ok ? this.bytes(await res.blob()) : null;
    },
    same(a, b) { return !!a && !!b && a.length === b.length && a.every((x, i) => x === b[i]); },
    stable(v) {
      if (Array.isArray(v)) return `[${v.map((x) => this.stable(x)).join(',')}]`;
      if (v && typeof v === 'object') {
        return `{${Object.keys(v).filter((k) => v[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${this.stable(v[k])}`).join(',')}}`;
      }
      return JSON.stringify(v) ?? 'null';
    },
    // The store as it is now, record by record ('items/i-001' → its JSON with sorted keys).
    records() {
      const s = window.__shimai.store.getSnapshot();
      const out = {};
      for (const c of ['rooms', 'furniture', 'items', 'templates']) for (const r of s[c]) out[`${c}/${r.id}`] = this.stable(r);
      return out;
    },
    // readBackup; the summary (with its photo Blobs) stays in the page, a plain view of it comes back.
    async read(file) {
      const r = await this.act('readBackup', file);
      if (!r.ok) return r;
      this.summary = r.value;
      return { ok: true, createdAt: r.value.createdAt, counts: r.value.counts, photos: r.value.photos.size };
    },
    async restore(summary = this.summary) {
      const calls = [];
      const r = await this.act('restoreBackup', summary, { onProgress: (p) => calls.push({ done: p.done, total: p.total }) });
      return { ...r, calls };
    },
  };
}

async function open(options) {
  const app = await launchApp(options);
  await app.context.addInitScript(pageHelpers);
  await app.page.evaluate(pageHelpers);
  return app;
}

const act = (page, name, ...args) => page.evaluate(({ name, args }) => window.__t.act(name, ...args), { name, args });
const assetIds = (page) => page.evaluate(() => window.__t.assetIds());

async function until(page, fn, arg, timeout = 5000) {
  try {
    await page.waitForFunction(fn, arg, { timeout });
    return true;
  } catch {
    return false;
  }
}

// Chromium logs every 404 it is answered with; the ones a step asks for on purpose are taken out here, counted.
function take404s(app) {
  const found = app.consoleErrors.filter((e) => e.includes('404'));
  app.consoleErrors.splice(0, app.consoleErrors.length, ...app.consoleErrors.filter((e) => !e.includes('404')));
  return found.length;
}

async function finish(app, label = 'no console errors') {
  await sleep(100);
  check(label, app.consoleErrors.length === 0, app.consoleErrors);
  check('no requests to other hosts', app.blockedRequests.length === 0, app.blockedRequests);
  const concurrent = await app.page.evaluate(() => {
    const max = window.__mockClaude?.stats.maxConcurrent ?? {};
    return Object.entries(max).filter(([, n]) => n > 1);
  }).catch(() => []);
  check('never two writes at once to one document', concurrent.length === 0, concurrent);
}

// Gives an item a photo through saveItem (the way the item form does) → its new photo id.
async function givePhoto(page, id, color) {
  return page.evaluate(async ({ id, color }) => {
    const it = window.__t.item(id);
    const r = await window.__t.act('saveItem', {
      id, name: it.name, note: it.note, furnitureId: it.furnitureId, cellId: it.cellId, photoFile: await window.__t.png(64, 48, color),
    });
    return r.ok ? window.__t.item(id).photo : r;
  }, { id, color });
}

// ------------------------------------------------------------------------------------- scenarios

async function capability() {
  const app = await open({ mock: { downloadsDelayMs: 60000 } });
  try {
    const before = await app.page.evaluate(() => window.__shimai.getState().canDownload);
    check('state.canDownload: null while claude.use("downloads") has not answered', before === null, before);
    await app.page.evaluate(() => window.__mockClaude.answerDownloads());
    // The answer reaches the state in the page's next task; a busy machine can take more than 5 s for it.
    const known = await until(app.page, () => window.__shimai.getState().canDownload === true, null, 10000);
    check('…true once it answers', known);
    await finish(app);
  } finally {
    await app.close();
  }

  const bare = await open({ mock: null, seed: null });
  try {
    const s = await bare.page.evaluate(() => window.__shimai.getState().canDownload);
    check('no window.claude → false at once', s === false, s);
    await finish(bare);
  } finally {
    await bare.close();
  }

  for (const [label, options] of [['downloads: false', { mock: { downloads: false } }], ['no window.claude at all', { mock: null, seed: null }]]) {
    const off = await open(options);
    try {
      await sleep(300);
      const s = await off.page.evaluate(() => window.__shimai.getState().canDownload);
      check(`${label} → canDownload false`, s === false, s);
      let r = await act(off.page, 'exportItemsCsv');
      check(`…exportItemsCsv rejects: ${MSG.saveUnavailable}`, !r.ok && r.message === MSG.saveUnavailable, r);
      r = await act(off.page, 'saveBackup');
      check('…saveBackup too', !r.ok && r.message === MSG.saveUnavailable, r);
      await finish(off);
    } finally {
      await off.close();
    }
  }
}

async function marks() {
  const app = await open({});
  const { page } = app;
  const item = (id) => page.evaluate((iid) => {
    const it = window.__t.item(iid);
    return it ? { name: it.name, status: it.status, lentTo: it.lentTo, statusSince: it.statusSince, sample: it.sample, furnitureId: it.furnitureId, cellId: it.cellId } : null;
  }, id);
  try {
    const since = await page.evaluate(() => {
      const d = new Date();
      d.setDate(d.getDate() - 3);
      d.setHours(12, 0, 0, 0);
      return d.getTime();
    });
    let r = await act(page, 'setItemStatus', 'i-009', { status: 'lent', lentTo: '田中さん', since });
    let it = await item('i-009');
    check('setItemStatus lent: status, lentTo and statusSince in state', r.ok && it.status === 'lent' && it.lentTo === '田中さん' && it.statusSince === since, { r, it });
    check('…a sample item becomes the owner\'s own (sample: false)', it.sample === false, it);
    r = await act(page, 'moveItem', 'i-009', 'f-desk', 'dk2');
    it = await item('i-009');
    check('moveItem keeps the mark', r.ok && it.furnitureId === 'f-desk' && it.status === 'lent' && it.lentTo === '田中さん' && it.statusSince === since, { r, it });
    r = await act(page, 'saveItem', { id: 'i-009', name: 'Tシャツ（白）', note: '', furnitureId: 'f-desk', cellId: 'dk2' });
    it = await item('i-009');
    check('saveItem (rename) keeps the mark', r.ok && it.name === 'Tシャツ（白）' && it.status === 'lent' && it.statusSince === since, { r, it });
    r = await act(page, 'setItemStatus', 'i-009', { status: 'lent', lentTo: 'あ'.repeat(31), since });
    it = await item('i-009');
    check('a 31-character lender name is refused with the validation message',
      !r.ok && r.code === 'invalid' && r.message === '相手の名前は30文字以内にしてください' && it.lentTo === '田中さん', { r, it });
    r = await act(page, 'setItemStatus', 'i-009', {});
    it = await item('i-009');
    check('setItemStatus({}) clears it to null / \'\' / 0', r.ok && it.status === null && it.lentTo === '' && it.statusSince === 0, { r, it });
    r = await act(page, 'deleteItem', 'i-009');
    check('deleteItem → gone', r.ok && (await item('i-009')) === null, r);
    await finish(app);
  } finally {
    await app.close();
  }

  const ro = await open({ mock: { canWrite: false } });
  try {
    const r = await act(ro.page, 'setItemStatus', 'i-010', { status: 'inUse' });
    check(`read-only → rejects ${MSG.readOnly}`, !r.ok && r.message === MSG.readOnly, r);
    await finish(ro);
  } finally {
    await ro.close();
  }
}

async function csv() {
  const app = await open({});
  const { page } = app;
  try {
    await until(page, () => window.__shimai.getState().canDownload === true);
    let r = await act(page, 'exportItemsCsv');
    const out = await page.evaluate(async () => ({
      saved: window.__mockClaude.saved(), text: await window.__mockClaude.savedText(0), today: window.__t.today(),
    }));
    check('exportItemsCsv → "saved"', r.ok && r.value === 'saved', r);
    check(`…one file named しまいどころ_物の一覧_${out.today}.csv (text/csv)`,
      out.saved.length === 1 && out.saved[0].filename === `しまいどころ_物の一覧_${out.today}.csv` && out.saved[0].type === 'text/csv', out.saved);
    const lines = (out.text ?? '').split('\r\n');
    check('…BOM first, then the header', out.text?.startsWith(`﻿${CSV_HEADER}\r\n`), out.text?.slice(0, 80));
    check('…27 things, one row each, CRLF after every line', lines.length === 29 && lines[28] === '' && lines.slice(1, 28).every((l) => l.split(',').length >= 10), lines.length);
    check('…Tシャツ with its room and piece', lines.some((l) => l.startsWith('Tシャツ,サンプルの部屋,タンス,')), lines.slice(1, 4));

    await page.evaluate(() => { window.__mockClaude.config.downloadsAnswer = 'declined'; });
    r = await act(page, 'exportItemsCsv');
    check('the viewer declines → "declined" (no error)', r.ok && r.value === 'declined', r);
    await page.evaluate(() => { window.__mockClaude.config.downloadsAnswer = 'save'; });

    for (const [code, message] of [
      ['rate_limited', MSG.savePromptOpen], ['too_large', MSG.saveTooLarge], ['transform_error', MSG.saveFailed],
      ['bad_request', MSG.saveFailed], ['request_unknown', MSG.saveFailed], ['not_signed', MSG.saveFailed],
      ['extension_not_enabled', MSG.saveUnavailable], ['rejected_extension', MSG.saveUnavailable],
    ]) {
      await page.evaluate((c) => window.__mockClaude.failNextDownload(c), code);
      r = await act(page, 'exportItemsCsv');
      check(`${code} → ${message}`, !r.ok && r.message === message, r);
    }
    const both = await page.evaluate(() => Promise.all([window.__t.act('exportItemsCsv'), window.__t.act('exportItemsCsv')]));
    check('two saves at once: the second meets the open prompt (rate_limited)',
      both.filter((x) => x.ok && x.value === 'saved').length === 1 && both.some((x) => !x.ok && x.message === MSG.savePromptOpen), both);
    check('…and the save button stays (canDownload still true)', await page.evaluate(() => window.__shimai.getState().canDownload === true));

    await page.evaluate(() => window.__mockClaude.failNextDownload('unavailable'));
    r = await act(page, 'exportItemsCsv');
    const after = await page.evaluate(() => window.__shimai.getState().canDownload);
    check(`unavailable → ${MSG.saveUnavailable}, and canDownload turns false (save UI hidden)`, !r.ok && r.message === MSG.saveUnavailable && after === false, { r, after });
    const n = await page.evaluate(() => window.__mockClaude.saved().length);
    r = await act(page, 'exportItemsCsv');
    check('…after which no save is even tried', !r.ok && r.message === MSG.saveUnavailable && (await page.evaluate(() => window.__mockClaude.saved().length)) === n, r);
    await finish(app);
  } finally {
    await app.close();
  }

  // A code downloads.d.ts does not list is taken like unavailable (its own advice): the save buttons go away.
  const other = await open({});
  try {
    await until(other.page, () => window.__shimai.getState().canDownload === true);
    await other.page.evaluate(() => window.__mockClaude.failNextDownload('some_new_code'));
    const r = await act(other.page, 'exportItemsCsv');
    const after = await other.page.evaluate(() => window.__shimai.getState().canDownload);
    check(`an unknown code → ${MSG.saveUnavailable}, and canDownload turns false`, !r.ok && r.message === MSG.saveUnavailable && after === false, { r, after });
    await finish(other);
  } finally {
    await other.close();
  }
}

async function backup() {
  const app = await open({});
  const { page } = app;
  try {
    await until(page, () => window.__shimai.getState().canDownload === true);
    const pa = await givePhoto(page, 'i-009', '#2c4f86');
    const pb = await givePhoto(page, 'i-010', '#86502c');
    check('two things got photos', typeof pa === 'string' && typeof pb === 'string' && pa !== pb, { pa, pb });
    const run = await page.evaluate(async () => {
      const calls = [];
      const r = await window.__t.act('saveBackup', { onProgress: (p) => calls.push({ done: p.done, total: p.total }) });
      return { r, calls, saved: window.__mockClaude.saved(), b64: await window.__mockClaude.savedBase64(0), today: window.__t.today() };
    });
    check('saveBackup → { status: "saved", missingPhotos: 0 }', run.r.ok && run.r.value?.status === 'saved' && run.r.value?.missingPhotos === 0, run.r);
    check(`…one ZIP named しまいどころ_バックアップ_${run.today}.zip`,
      run.saved.length === 1 && run.saved[0].filename === `しまいどころ_バックアップ_${run.today}.zip` && run.saved[0].type === 'application/zip', run.saved);
    const last = run.calls.at(-1);
    check('…onProgress counts the photos read, up to 2/2',
      run.calls.length >= 2 && last?.done === 2 && last?.total === 2 && run.calls.every((c, i) => c.total === 2 && (i === 0 || c.done >= run.calls[i - 1].done)), run.calls);

    const parsed = await parseBackup(Buffer.from(run.b64 ?? '', 'base64'));
    const counts = parsed.manifest.counts;
    check('the ZIP parses again (in Node) with counts 1/6/27/0/2',
      counts.rooms === 1 && counts.furniture === 6 && counts.items === 27 && counts.templates === 0 && counts.photos === 2, counts);
    check('…and two photo Blobs, by their asset ids', parsed.photos.size === 2 && parsed.photos.has(pa) && parsed.photos.has(pb), [...parsed.photos.keys()]);
    const served = await page.evaluate(async ({ pa, pb }) => [await window.__t.served(pa), await window.__t.served(pb)], { pa, pb });
    const zipped = [await parsed.photos.get(pa)?.arrayBuffer(), await parsed.photos.get(pb)?.arrayBuffer()].map((b) => (b ? [...new Uint8Array(b)] : null));
    check('…the very bytes the page serves', zipped.every((z, i) => z && served[i] && z.length === served[i].length && z.every((x, j) => x === served[i][j])));
    check('…its records are the store\'s (Tシャツ with its photo id)', parsed.manifest.items['i-009']?.name === 'Tシャツ' && parsed.manifest.items['i-009']?.photo === pa, parsed.manifest.items['i-009']);
    const created = parsed.manifest.createdAt;
    check('…createdAt is when it was made', typeof created === 'number' && Math.abs(Date.now() - created) < 60000, created);

    // A photo whose asset went away behind the app's back (another device, the assets panel).
    await page.evaluate(async (id) => (await window.claude.use('assets')).delete(id), pb);
    const missing = await page.evaluate(async () => {
      const r = await window.__t.act('saveBackup');
      return { r, b64: await window.__mockClaude.savedBase64(1) };
    });
    check('a photo that is gone → { status: "saved", missingPhotos: 1 }', missing.r.ok && missing.r.value?.status === 'saved' && missing.r.value?.missingPhotos === 1, missing.r);
    const again = await parseBackup(Buffer.from(missing.b64 ?? '', 'base64'));
    check('…the ZIP holds the one photo left', again.manifest.counts.photos === 1 && again.photos.has(pa) && !again.photos.has(pb), again.manifest.counts);

    await page.evaluate(() => { window.__mockClaude.config.downloadsAnswer = 'declined'; });
    const declined = await act(page, 'saveBackup');
    check('declined → { status: "declined" }', declined.ok && declined.value?.status === 'declined', declined);
    await finish(app);
  } finally {
    await app.close();
  }
}

async function restore() {
  const app = await open({});
  const { page } = app;
  try {
    await until(page, () => window.__shimai.getState().canDownload === true);
    const pa = await givePhoto(page, 'i-009', '#2c4f86');
    const pb = await givePhoto(page, 'i-010', '#86502c');
    const tpl = await act(page, 'saveTemplate', 'f-desk');
    check('setup: two photos and a マイ家具', typeof pa === 'string' && typeof pb === 'string' && tpl.ok, { pa, pb, tpl });
    const tid = tpl.value?.id;
    const saved = await act(page, 'saveBackup');
    check('setup: the backup is saved', saved.ok && saved.value?.status === 'saved', saved);
    await page.evaluate(async () => {
      window.__t.atBackup = window.__t.records();
      window.__t.zip = await window.__t.savedFile(-1);
    });
    const assetsAtBackup = await assetIds(page);

    // What happens after the backup.
    const changed = await page.evaluate(async (tid) => {
      const t = window.__t;
      const it = t.item('i-009');
      const out = [];
      out.push(await t.act('saveItem', { id: 'i-009', name: 'Tシャツ（白）', note: it.note, furnitureId: it.furnitureId, cellId: it.cellId }));
      out.push(await t.act('deleteItem', 'i-010'));
      out.push(await t.act('deleteFurniture', 'f-bed'));
      out.push(await t.act('deleteTemplate', tid));
      out.push(await t.act('saveItem', { name: 'あとで買った物', note: '', furnitureId: 'f-chest', cellId: 'ch2' }));
      return out;
    }, tid);
    const newId = changed[4]?.value;
    check('then: rename, delete a thing with its photo, a piece, the マイ家具, add a new thing', changed.every((r) => r.ok), changed);
    const goneAsset = !(await assetIds(page)).includes(pb);
    check('…the deleted thing\'s photo is gone from the assets', goneAsset);

    const summary = await page.evaluate(() => window.__t.read(window.__t.zip));
    check('readBackup → its date and counts (1/6/27/1/2)', summary.ok && summary.photos === 2 && summary.counts?.rooms === 1 && summary.counts?.furniture === 6
      && summary.counts?.items === 27 && summary.counts?.templates === 1 && summary.counts?.photos === 2 && typeof summary.createdAt === 'number', summary);

    const before = await assetIds(page);
    const r = await page.evaluate(() => window.__t.restore());
    check('restoreBackup → { written: 4 } (the thing, the piece, the マイ家具, the rename)',
      r.ok && r.value?.written === 4 && r.value?.total === 35 && r.value?.unchanged === 31 && r.value?.done === 35 && r.value?.photosUploaded === 1, r);
    const doneCalls = r.calls.map((c) => c.done);
    check('…onProgress: done goes up to total, starting at the unchanged ones',
      doneCalls[0] === 31 && doneCalls.at(-1) === 35 && doneCalls.every((d, i) => i === 0 || d > doneCalls[i - 1]) && r.calls.every((c) => c.total === 35), r.calls);
    const after = await page.evaluate(({ newId }) => {
      const t = window.__t;
      const now = t.records();
      const diff = Object.keys({ ...now, ...t.atBackup }).filter((k) => now[k] !== t.atBackup[k]);
      return { diff, newOne: !!now[`items/${newId}`], photo: t.item('i-010')?.photo ?? null, renamed: t.item('i-009') };
    }, { newId });
    check('the store is as at the backup again, but for the new thing and one photo id',
      after.diff.length === 2 && after.diff.includes('items/i-010') && after.diff.includes(`items/${newId}`) && after.newOne, after.diff);
    const assetsNow = await assetIds(page);
    const added = assetsNow.filter((id) => !before.includes(id));
    check('the deleted thing\'s photo comes back under a new asset id', after.photo && after.photo !== pb && added.length === 1 && added[0] === after.photo, { photo: after.photo, added });
    const bytes = await page.evaluate(async ({ id, pb }) => {
      const t = window.__t;
      return t.same(await t.served(id), await t.bytes(t.summary.photos.get(pb)));
    }, { id: after.photo, pb });
    check('…which serves the very bytes of the backup\'s photo', bytes);
    const i010 = await page.evaluate((pb) => {
      const now = window.__t.records()['items/i-010'];
      const was = window.__t.atBackup['items/i-010'];
      return now && was && now.replace(/"photo":"[^"]*"/, `"photo":"${pb}"`) === was;
    }, pb);
    check('…and is otherwise the record of the backup (name, place, times)', i010);
    check('the renamed thing is Tシャツ again with its old photo (still stored, not uploaded again)',
      after.renamed?.name === 'Tシャツ' && after.renamed?.photo === pa && assetsNow.includes(pa), after.renamed);

    // The same file again: nothing left to do.
    let again = await page.evaluate(() => window.__t.restore());
    let assetsAgain = await assetIds(page);
    check('restoring the same file again → written 0, no upload',
      again.ok && again.value?.written === 0 && again.value?.photosUploaded === 0 && again.value?.unchanged === 35 && assetsAgain.length === assetsNow.length, { again, n: assetsAgain.length });
    const two = await page.evaluate(() => Promise.all([window.__t.restore(), window.__t.restore()]));
    check('one restore at a time: a second one while it runs is refused', two.filter((x) => x.ok).length === 1 && two.some((x) => !x.ok && x.code === 'busy'), two.map((x) => x.code ?? 'ok'));

    // The asset list cannot be read: the stored photos are found by asking for each.
    await act(page, 'saveItem', { id: 'i-009', name: 'Tシャツ（青）', note: '', furnitureId: 'f-chest', cellId: 'ch2' });
    take404s(app);
    await page.evaluate(() => window.__mockClaude.failNext('listAssets', 'unavailable'));
    again = await page.evaluate(() => window.__t.restore());
    assetsAgain = await assetIds(page);
    const probed404 = take404s(app);
    check('asset list down: stored photos found through GET /_blob/<id>, no second copy',
      again.ok && again.value?.written === 1 && again.value?.photosUploaded === 0 && assetsAgain.length === assetsNow.length
      && (await page.evaluate(() => window.__t.item('i-009')?.photo)) === pa, { again, n: assetsAgain.length });
    check('…(the one photo that is gone answered 404)', probed404 === 1, probed404);

    // A run that stops: the write of a thing fails (and its retry); what it uploaded for it is deleted again.
    const prep = await page.evaluate(async (tid) => {
      const t = window.__t;
      return [
        await t.act('saveItem', { id: 'i-009', name: 'Tシャツ（赤）', note: '', furnitureId: 'f-chest', cellId: 'ch2' }),
        await t.act('deleteFurniture', 'f-bed'),
        await t.act('deleteTemplate', tid),
        await t.act('deleteItem', 'i-010'),
      ];
    }, tid);
    check('setup: four changes again', prep.every((x) => x.ok), prep);
    const beforeStop = await assetIds(page);
    await page.evaluate(() => window.__mockClaude.failNext('set', 'unavailable', { times: 2, path: 'items/i-010' }));
    const stopped = await page.evaluate(() => window.__t.restore());
    check('a failing write stops the run with how far it got',
      !stopped.ok && stopped.code === 'unavailable' && stopped.total === 35 && stopped.done === 34 && stopped.message === MSG.restoreStopped(35, 34, 'unavailable'), stopped);
    const afterStop = await assetIds(page);
    check('…the photo uploaded for that thing is deleted again', afterStop.length === beforeStop.length && afterStop.every((id) => beforeStop.includes(id)), { beforeStop, afterStop });
    const partial = await page.evaluate((tid) => ({
      bed: !!window.__shimai.getState().furniture.find((f) => f.id === 'f-bed'),
      tpl: !!window.__shimai.getState().templates.find((x) => x.id === tid),
      shirt: window.__t.item('i-009')?.name,
      sweater: window.__t.item('i-010'),
    }), tid);
    check('…the steps before it are written, the failed one is not', partial.bed && partial.tpl && partial.shirt === 'Tシャツ' && partial.sweater === null, partial);
    again = await page.evaluate(() => window.__t.restore());
    const finalAssets = await assetIds(page);
    const sweater = await page.evaluate(() => window.__t.item('i-010'));
    check('the same file again finishes the rest',
      again.ok && again.value?.written === 1 && again.value?.photosUploaded === 1 && sweater?.name === 'セーター' && finalAssets.length === afterStop.length + 1 && finalAssets.includes(sweater?.photo), { again, sweater });
    again = await page.evaluate(() => window.__t.restore());
    check('…and once more: nothing left (no second copy of that photo)', again.ok && again.value?.written === 0 && again.value?.photosUploaded === 0 && (await assetIds(page)).length === finalAssets.length, again);
    check('restore never deleted an asset it did not make', assetsAtBackup.filter((id) => id !== pb).every((id) => finalAssets.includes(id)));
    await finish(app);
  } finally {
    await app.close();
  }
}

// A restore that stops says why, by the cause: a full store (the records; a full photo store does not stop it, see
// photosFull), a wait, data gone, read-only, and the connection for anything else; the same file again still
// finishes the rest.
async function stops() {
  const app = await open({});
  const { page } = app;
  try {
    await until(page, () => window.__shimai.getState().canDownload === true);
    const pa = await givePhoto(page, 'i-009', '#2c4f86');
    const pb = await givePhoto(page, 'i-010', '#86502c');
    const saved = await act(page, 'saveBackup');
    await page.evaluate(async () => { window.__t.zip = await window.__t.savedFile(-1); });
    const gone = await page.evaluate(async () => Promise.all(['i-001', 'i-002', 'i-003', 'i-009', 'i-010'].map((id) => window.__t.act('deleteItem', id))));
    const read = await page.evaluate(() => window.__t.read(window.__t.zip));
    check('setup: a backup with two photos, then five things deleted (two with their photos)',
      typeof pa === 'string' && typeof pb === 'string' && saved.ok && gone.every((r) => r.ok) && read.ok && read.counts?.items === 27, { saved, gone, read });
    const total = 34; // 1 room, 6 pieces, 27 things
    const run = async (op, code, opts) => {
      await page.evaluate(({ op, code, opts }) => window.__mockClaude.failNext(op, code, opts), { op, code, opts });
      const r = await page.evaluate(() => window.__t.restore());
      await page.evaluate(() => window.__mockClaude.clearFailures());
      return r;
    };
    const stoppedWith = (r, code, done) => !r.ok && r.code === code && r.total === total && r.done === done && r.message === MSG.restoreStopped(total, done, code);

    // Writing i-001 (the first step after the 29 unchanged ones) fails.
    let r = await run('set', 'quota_exceeded', { path: 'items/i-001' });
    check(`a full store → ${MSG.restoreStopped(total, 29, 'quota_exceeded')}`, stoppedWith(r, 'quota_exceeded', 29), r);
    r = await run('set', 'unavailable', { times: 2, path: 'items/i-001' });
    check(`the connection → ${MSG.restoreStopped(total, 29, 'unavailable')}`, stoppedWith(r, 'unavailable', 29), r);
    r = await run('set', 'network', { times: 2, path: 'items/i-001' });
    check('…an unknown code → the connection text', stoppedWith(r, 'network', 29), r);
    // i-001..i-003 written, then the photo of i-009 cannot go up (or its write fails).
    r = await run('upload', 'rate_limited');
    check(`too many at once → ${MSG.restoreStopped(total, 32, 'rate_limited')}`, stoppedWith(r, 'rate_limited', 32), r);
    r = await run('set', 'resource_exhausted', { path: 'items/i-009' });
    check('…the db\'s own "too many" → the same wait text', stoppedWith(r, 'resource_exhausted', 32), r);
    r = await run('upload', 'store_unavailable', { times: 2 });
    check('the photo store unreachable → the connection text', stoppedWith(r, 'store_unavailable', 32), r);
    r = await run('upload', 'upstream_auth');
    check(`the sign-in has lapsed → ${MSG.restoreStopped(total, 32, 'upstream_auth')}`, stoppedWith(r, 'upstream_auth', 32), r);
    r = await run('set', 'not_granted', { path: 'items/i-009' });
    check(`not granted → ${MSG.restoreStopped(total, 32, 'not_granted')}`, stoppedWith(r, 'not_granted', 32), r);
    r = await run('set', 'read_only', { times: 2, path: 'items/i-009' });
    check('read-only → the same', stoppedWith(r, 'read_only', 32), r);
    const left = await page.evaluate(() => ['i-001', 'i-002', 'i-003', 'i-009', 'i-010'].map((id) => !!window.__t.item(id)));
    check('…what got done stays (i-001..i-003 back, i-009 and i-010 not yet)', JSON.stringify(left) === JSON.stringify([true, true, true, false, false]), left);
    r = await page.evaluate(() => window.__t.restore());
    check('the same file again finishes the rest', r.ok && r.value?.written === 2 && r.value?.photosUploaded === 2, r);
    // Last, as it ends the page's access to its data.
    await act(page, 'deleteItem', 'i-010');
    r = await run('set', 'revoked', { path: 'items/i-010' });
    check(`data gone → ${MSG.restoreStopped(total, 33, 'revoked')}`, stoppedWith(r, 'revoked', 33), r);
    await finish(app);
  } finally {
    await app.close();
  }
}

async function files() {
  const app = await open({});
  const { page } = app;
  try {
    const out = await page.evaluate(async () => {
      const t = window.__t;
      const { createZip } = await import('/js/zip.js');
      const json = (v) => new TextEncoder().encode(JSON.stringify(v));
      const zip = async (entries, name = 'x.zip') => new File([await createZip(entries)], name, { type: 'application/zip' });
      const manifest = (extra) => ({ app: 'shimaidokoro', kind: 'backup', version: 1, createdAt: Date.now(), rooms: {}, furniture: {}, items: {}, templates: {}, photos: {}, ...extra });
      class Huge extends Blob { get size() { return 2 * 1024 * 1024 * 1024; } }
      class Gone extends Blob { arrayBuffer() { return Promise.reject(new DOMException('the file went away', 'NotReadableError')); } }
      return {
        png: await t.read(await t.png()),
        json: await t.read(new File([JSON.stringify(manifest())], 'backup.json', { type: 'application/json' })),
        noManifest: await t.read(await zip([{ name: 'hello.txt', data: new TextEncoder().encode('hi') }])),
        otherApp: await t.read(await zip([{ name: 'backup.json', data: json(manifest({ app: 'other' })) }])),
        v2: await t.read(await zip([{ name: 'backup.json', data: json(manifest({ version: 2 })) }])),
        huge: await t.read(new Huge(['PK'])),
        gone: await t.read(new Gone(['PK'])),
        nothing: await t.read(null),
        empty: await t.read(await zip([{ name: 'backup.json', data: json(manifest({ createdAt: 1793368800000 })) }])),
      };
    });
    const refused = (r, code, message) => !r.ok && r.code === code && r.message === message;
    check(`a PNG → ${MSG.notBackup}`, refused(out.png, 'not_backup', MSG.notBackup), out.png);
    check('a JSON file → the same', refused(out.json, 'not_backup', MSG.notBackup), out.json);
    check('a ZIP without backup.json → the same', refused(out.noManifest, 'not_backup', MSG.notBackup), out.noManifest);
    check('another app\'s backup.json → the same', refused(out.otherApp, 'not_backup', MSG.notBackup), out.otherApp);
    check('no file → the same', refused(out.nothing, 'not_backup', MSG.notBackup), out.nothing);
    check(`a version-2 backup → ${MSG.backupTooNew}`, refused(out.v2, 'too_new', MSG.backupTooNew), out.v2);
    check(`over 1.5 GiB → ${MSG.backupTooLarge}`, refused(out.huge, 'too_large', MSG.backupTooLarge), out.huge);
    check(`a file that cannot be read → ${MSG.fileUnreadable}`, refused(out.gone, 'unreadable', MSG.fileUnreadable), out.gone);
    check('an empty backup reads with its date and zero counts', out.empty.ok && out.empty.createdAt === 1793368800000
      && JSON.stringify(out.empty.counts) === JSON.stringify({ rooms: 0, furniture: 0, items: 0, templates: 0, photos: 0 }), out.empty);
    const r = await page.evaluate(() => window.__t.restore());
    check('…and restoring it writes nothing and deletes nothing', r.ok && r.value?.written === 0 && r.value?.total === 0
      && (await page.evaluate(() => window.__shimai.getState().items.length)) === 27, r);
    await finish(app);
  } finally {
    await app.close();
  }
}

async function readonly() {
  const app = await open({ mock: { canWrite: false } });
  const { page } = app;
  try {
    await until(page, () => window.__shimai.getState().canDownload === true);
    const s = await page.evaluate(() => ({ canWrite: window.__shimai.getState().canWrite, canDownload: window.__shimai.getState().canDownload }));
    check('a read-only viewer can still save files', s.canWrite === false && s.canDownload === true, s);
    let r = await act(page, 'exportItemsCsv');
    check('…exportItemsCsv → "saved"', r.ok && r.value === 'saved', r);
    r = await act(page, 'saveBackup');
    check('…saveBackup → "saved"', r.ok && r.value?.status === 'saved', r);
    const read = await page.evaluate(async () => window.__t.read(await window.__t.savedFile(-1)));
    check('…readBackup works', read.ok && read.counts?.items === 27, read);
    r = await page.evaluate(() => window.__t.restore());
    check(`…restoreBackup rejects ${MSG.readOnly}`, !r.ok && r.code === 'read_only' && r.message === MSG.readOnly, r);
    await finish(app);
  } finally {
    await app.close();
  }
}

async function local() {
  let zipB64 = null;
  let photoId = null;
  const app = await open({ mock: { db: false }, seed: null });
  const { page } = app;
  try {
    await until(page, () => window.__shimai.getState().canDownload === true);
    const made = await page.evaluate(async () => {
      const t = window.__t;
      const room = await t.act('addRoom');
      const f = await t.act('addFurniture', 'chest');
      const cell = window.__shimai.model.storageCells(window.__shimai.getState().furniture.find((x) => x.id === f.value))[0].id;
      const item = await t.act('saveItem', { name: 'ペン', note: '黒', furnitureId: f.value, cellId: cell, photoFile: await t.png(64, 48, '#2c864f') });
      return { kind: t.state.storeKind, room, f, item, photo: t.item(item.value)?.photo ?? null };
    });
    photoId = made.photo;
    check('local mode: a room, a タンス and a thing with a photo', made.kind === 'local' && made.room.ok && made.f.ok && made.item.ok && /^local_/.test(photoId ?? ''), made);
    const saved = await page.evaluate(async () => {
      const r = await window.__t.act('saveBackup');
      return { r, b64: await window.__mockClaude.savedBase64(0) };
    });
    zipB64 = saved.b64;
    check('…saveBackup → saved, the photo in it', saved.r.ok && saved.r.value?.status === 'saved' && saved.r.value?.missingPhotos === 0, saved.r);
    const parsed = await parseBackup(Buffer.from(zipB64 ?? '', 'base64'));
    check('…the ZIP holds 1/1/1/0/1', JSON.stringify(parsed.manifest.counts) === JSON.stringify({ rooms: 1, furniture: 1, items: 1, templates: 0, photos: 1 }), parsed.manifest.counts);
    const del = await page.evaluate((id) => window.__t.act('deleteItem', id).then((r) => ({ r })), made.item.value);
    check('…deleted (with its photo)', del.r.ok && (await page.evaluate((pid) => localStorage.getItem(`shimai.photo.${pid}`), photoId)) === null, del.r);
    const back = await page.evaluate(async (iid) => {
      const t = window.__t;
      const read = await t.read(await t.savedFile(0));
      const r = await t.restore();
      const it = t.item(iid);
      return { read, r, it: it && { name: it.name, photo: it.photo }, url: it ? window.__shimai.actions.photoUrl(it.photo).slice(0, 15) : '' };
    }, made.item.value);
    check('restore puts it back with its photo (kept on this device)',
      back.r.ok && back.r.value?.written === 1 && back.r.value?.photosUploaded === 1 && back.it?.name === 'ペン' && back.url.startsWith('data:image/'), back);
    check('…under the backup\'s own photo id', back.it?.photo === photoId, back.it);
    const again = await page.evaluate(async () => {
      const keys = () => Object.keys(localStorage).filter((k) => k.startsWith('shimai.photo.')).length;
      const n = keys();
      const r = await window.__t.restore();
      return { r, same: keys() === n };
    });
    check('…the same file again: nothing written, no second copy', again.r.ok && again.r.value?.written === 0 && again.r.value?.photosUploaded === 0 && again.same, again);
    await finish(app);
  } finally {
    await app.close();
  }

  // A device with no window.claude (no db, no downloads): files cannot be saved, a backup can still be put back.
  const bare = await open({ mock: null, seed: null });
  try {
    const out = await bare.page.evaluate(async (b64) => {
      const t = window.__t;
      const csvTry = await t.act('exportItemsCsv');
      const bin = atob(b64);
      const read = await t.read(new File([Uint8Array.from(bin, (ch) => ch.charCodeAt(0))], 'しまいどころ_バックアップ.zip', { type: 'application/zip' }));
      const r = await t.restore();
      const s = window.__shimai.getState();
      const it = s.items[0];
      return {
        canDownload: s.canDownload, csvTry, read, r, rooms: s.rooms.length, room: s.room?.name ?? null, furniture: s.furniture.length,
        item: it && { name: it.name, photo: it.photo }, url: it ? window.__shimai.actions.photoUrl(it.photo).slice(0, 15) : '',
      };
    }, zipB64 ?? '');
    check('no window.claude: canDownload false, exportItemsCsv refused', out.canDownload === false && !out.csvTry.ok && out.csvTry.message === MSG.saveUnavailable, out);
    check('…the backup restores into an empty device: room, piece, thing and photo',
      out.r.ok && out.r.value?.written === 3 && out.rooms === 1 && out.room === 'わたしの部屋' && out.furniture === 1 && out.item?.name === 'ペン'
      && out.item?.photo === photoId && out.url.startsWith('data:image/'), out);
    await finish(bare);
  } finally {
    await bare.close();
  }
}

// A backup made by hand: two things sharing one photo, one whose photo the assets store refuses (markup), one whose
// photo is in no ZIP and stored nowhere, and one with a BMP photo (it goes up as the JPEG the store makes of it).
async function handMadeZip(page) {
  return page.evaluate(async () => {
    const t = window.__t;
    const { createZip } = await import('/js/zip.js');
    const [P, Q, R, S] = ['a', 'b', 'c', 'd'].map((ch) => ch.repeat(32));
    const thing = (name, photo, n) => ({ roomId: 'sample-room', furnitureId: 'f-chest', cellId: 'ch2', name, note: '', photo, createdAt: 1793370400000 + n, updatedAt: 1793370400000 + n });
    const manifest = {
      app: 'shimaidokoro', kind: 'backup', version: 1, createdAt: 1793370500000, rooms: {}, furniture: {}, templates: {},
      items: {
        'x-a': thing('同じ写真A', P, 1), 'x-b': thing('同じ写真B', P, 2), 'x-c': thing('写真が壊れている物', Q, 3), 'x-d': thing('写真が見つからない物', R, 4),
        'x-e': thing('BMPの写真の物', S, 5),
      },
      photos: { [P]: `photos/${P}.png`, [Q]: `photos/${Q}.png`, [R]: `photos/${R}.png`, [S]: `photos/${S}.bmp` },
    };
    const png = new Uint8Array(await (await t.png(32, 24, '#123456')).arrayBuffer());
    // A 24-bit BMP, 40×30, two colours.
    const bmp = (() => {
      const w = 40, h = 30, row = Math.ceil((w * 3) / 4) * 4, size = 54 + row * h;
      const v = new DataView(new ArrayBuffer(size));
      v.setUint16(0, 0x4d42, true); v.setUint32(2, size, true); v.setUint32(10, 54, true); v.setUint32(14, 40, true);
      v.setInt32(18, w, true); v.setInt32(22, h, true); v.setUint16(26, 1, true); v.setUint16(28, 24, true); v.setUint32(34, row * h, true);
      for (let y = 0; y < h; y += 1) {
        for (let x = 0; x < w; x += 1) {
          const o = 54 + y * row + x * 3;
          const [r, g, b] = x < w / 2 ? [200, 60, 40] : [40, 90, 200];
          v.setUint8(o, b); v.setUint8(o + 1, g); v.setUint8(o + 2, r);
        }
      }
      return new Uint8Array(v.buffer);
    })();
    const zip = await createZip([
      { name: 'backup.json', data: new TextEncoder().encode(JSON.stringify(manifest)) },
      { name: `photos/${P}.png`, data: png },
      { name: `photos/${Q}.png`, data: new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>') },
      { name: `photos/${S}.bmp`, data: bmp },
    ]);
    t.handMade = new File([zip], 'しまいどころ_バックアップ_手作り.zip', { type: 'application/zip' });
    t.handMadePng = Array.from(png);
    return { P, Q, R, S };
  });
}

// id → its photo id (null: none), or 'missing' when there is no such thing.
const thingsOf = (page, ids) => page.evaluate((list) => Object.fromEntries(list.map((id) => {
  const it = window.__t.item(id);
  return [id, it ? it.photo : 'missing'];
})), ids);

async function photos() {
  const app = await open({});
  const { page } = app;
  try {
    await until(page, () => window.__shimai.getState().canDownload === true);
    const p1 = await givePhoto(page, 'i-011', '#4f2c86');
    await page.evaluate(async () => {
      await window.__t.act('saveBackup');
      window.__t.zip = await window.__t.savedFile(-1);
    });
    // Its asset deleted behind the app's back: the thing still points at it.
    await page.evaluate(async (id) => (await window.claude.use('assets')).delete(id), p1);
    let read = await page.evaluate(() => window.__t.read(window.__t.zip));
    let r = await page.evaluate(() => window.__t.restore());
    const back = await page.evaluate(() => window.__t.item('i-011')?.photo);
    check('a thing that points at a photo that is gone is written with a new upload, though it looks the same',
      read.ok && r.ok && r.value?.written === 1 && r.value?.photosUploaded === 1 && r.value?.unchanged === r.value?.total - 1 && back && back !== p1, { r, back });
    check('…the new photo has the backup\'s bytes', await page.evaluate(async ({ id, p1 }) => {
      const t = window.__t;
      return t.same(await t.served(id), await t.bytes(t.summary.photos.get(p1)));
    }, { id: back, p1 }));
    r = await page.evaluate(() => window.__t.restore());
    check('…and the same file again changes nothing', r.ok && r.value?.written === 0 && r.value?.photosUploaded === 0, r);

    const { P, S } = await handMadeZip(page);
    const assets0 = await assetIds(page);
    read = await page.evaluate(() => window.__t.read(window.__t.handMade));
    check('a hand-made backup: five things, three photos in the ZIP', read.ok && read.counts?.items === 5 && read.counts?.photos === 3, read);
    r = await page.evaluate(() => window.__t.restore());
    let got = await thingsOf(page, ['x-a', 'x-b', 'x-c', 'x-d', 'x-e']);
    const assets1 = await assetIds(page);
    check('…restored: one upload for the photo two things share, one for the BMP', r.ok && r.value?.written === 5 && r.value?.photosUploaded === 2
      && got['x-a'] && got['x-a'] === got['x-b'] && got['x-a'] !== P && got['x-e'] && got['x-e'] !== S && assets1.length === assets0.length + 2, { r, got });
    check('…a photo the assets store refuses: the thing comes back without it (the run goes on)', got['x-c'] === null, got);
    check('…a photo in no ZIP and stored nowhere: none', got['x-d'] === null, got);
    check('…the BMP went up as a JPEG', await page.evaluate(async (id) => {
      const b = await window.__t.served(id);
      return !!b && b[0] === 0xff && b[1] === 0xd8;
    }, got['x-e']));
    check('…and it says 2 photos did not come back (the refused one, the missing one)', r.value?.photosNotRestored === 2, r.value);
    const bmpPhoto = got['x-e'];
    r = await page.evaluate(() => window.__t.restore());
    check('…again: nothing written, no upload (not even the BMP\'s JPEG)', r.ok && r.value?.written === 0 && r.value?.photosUploaded === 0
      && (await assetIds(page)).length === assets1.length && r.value?.photosNotRestored === 2, r);
    got = await thingsOf(page, ['x-e']);
    check('…the BMP thing keeps the photo of the first run', got['x-e'] === bmpPhoto, { got, bmpPhoto });
    await finish(app);
  } finally {
    await app.close();
  }

  // No assets capability (photos cannot be added): the things come back without the photos that are gone.
  const off = await open({ mock: { assets: false } });
  try {
    await handMadeZip(off.page);
    const r = await off.page.evaluate(async () => {
      await window.__t.read(window.__t.handMade);
      return window.__t.restore();
    });
    const got = await thingsOf(off.page, ['x-a', 'x-b', 'x-c', 'x-d', 'x-e']);
    check('no assets capability: restored without the photos', r.ok && r.value?.written === 5 && r.value?.photosUploaded === 0
      && Object.values(got).every((p) => p === null), { r, got });
    check('…and it says the 4 photos did not come back', r.value?.photosNotRestored === 4, r.value);
    // Without the asset list each photo is asked for at its /_blob/ URL (all four gone: 404).
    check('…(the four photos asked for answered 404)', take404s(off) === 4);
    await finish(off);
  } finally {
    await off.close();
  }
}

// Photos cannot be added any more (the assets grant is refused or gone: not_granted, capability_disabled,
// capability_removed): the restore goes on without them instead of stopping at the first photo, says how many did
// not come back, and the page stops offering to add photos. The first one through the データ section.
async function uploadsOff() {
  for (const [i, code] of ['capability_disabled', 'not_granted', 'capability_removed'].entries()) {
    const app = await open({});
    const { page } = app;
    try {
      await until(page, () => window.__shimai.getState().canDownload === true && window.__shimai.getState().sceneStatus !== 'loading', null, 20000);
      await settle(page, 300);
      await recordToasts(page);
      const pa = await givePhoto(page, 'i-009', '#2c4f86');
      const pb = await givePhoto(page, 'i-010', '#86502c');
      const saved = await act(page, 'saveBackup');
      const backup = await lastSaved(page);
      const gone = await page.evaluate(() => Promise.all(['i-001', 'i-009', 'i-010'].map((id) => window.__t.act('deleteItem', id))));
      check(`${code}: setup (two photos, a backup, three things deleted)`, typeof pa === 'string' && typeof pb === 'string' && saved.ok && gone.every((x) => x.ok), { pa, pb, saved, gone });
      const uploads0 = await page.evaluate(() => window.__mockClaude.stats.uploads);
      await page.evaluate((c) => window.__mockClaude.failNext('upload', c, { times: 99 }), code);
      let r;
      if (i === 0) {
        const n = await toastCount(page);
        await chooseFile(page, backup.file);
        await waitDialog(page, UI.confirmTitle);
        await dialogButton(page, '戻す').click();
        check(`${code}: 戻す → ${UI.restored}, then ${UI.photosLost(2)}`, await waitToast(page, UI.photosLost(2), 10000), await toastsSince(page, n));
        const seen = await toastsSince(page, n);
        check('…a success toast, then an info toast; no stopped dialog', seen.length === 2 && seen[0].text.includes(UI.restored) && seen[0].kind === 'success'
          && seen[1].text.includes(UI.photosLost(2)) && seen[1].kind === 'info' && (await dialogState(page)) === null, seen);
        await shot(page, 'desktop-light-photoslost');
      } else {
        r = await page.evaluate(async () => {
          await window.__t.read(await window.__t.savedFile(-1));
          return window.__t.restore();
        });
        check(`${code}: the restore finishes without the photos`, r.ok && r.value?.written === 3 && r.value?.photosUploaded === 0 && r.value?.photosNotRestored === 2, r);
      }
      const after = await page.evaluate(() => ({
        uploads: window.__mockClaude.stats.uploads,
        canUpload: window.__shimai.getState().canUpload,
        things: ['i-001', 'i-009', 'i-010'].map((id) => { const it = window.__t.item(id); return it ? [it.name, it.photo] : null; }),
      }));
      check('…the three things are back, the two with photos without them',
        JSON.stringify(after.things) === JSON.stringify([['アルバム', null], ['Tシャツ', null], ['セーター', null]]), after.things);
      check('…one upload tried, not one per photo', after.uploads - uploads0 === 1, after.uploads - uploads0);
      check('…and photos are no longer offered on this page (canUpload false)', after.canUpload === false, after);
      await page.evaluate(() => window.__mockClaude.clearFailures());
      r = await page.evaluate(async () => {
        await window.__t.read(await window.__t.savedFile(-1));
        return window.__t.restore();
      });
      check('…the same file again: nothing written, no upload tried, the same 2 photos not back', r.ok && r.value?.written === 0 && r.value?.photosUploaded === 0
        && r.value?.photosNotRestored === 2 && (await page.evaluate(() => window.__mockClaude.stats.uploads)) === after.uploads, r);
      const form = await act(page, 'saveItem', { id: 'i-009', name: 'Tシャツ', note: '', furnitureId: 'f-chest', cellId: 'ch2', photoFile: null });
      check('…a thing can still be saved', form.ok, form);
      await finish(app);
    } finally {
      await app.close();
    }
  }
}

// The photo store is full (quota_or_state from the assets store, quota_exceeded as a store on the device says it):
// the things still come back, without the photos that could not go up, and it says how many; after the first refusal
// the run tries no more photos. Photos stay allowed on the page, and once there is room the same file brings them
// back. The first one through the データ section; the second also with the store full part way (one photo up).
async function photosFull() {
  for (const [i, code] of ['quota_or_state', 'quota_exceeded'].entries()) {
    const app = await open({});
    const { page } = app;
    try {
      await until(page, () => window.__shimai.getState().canDownload === true && window.__shimai.getState().sceneStatus !== 'loading', null, 20000);
      await settle(page, 300);
      await recordToasts(page);
      const pa = await givePhoto(page, 'i-009', '#2c4f86');
      const pb = await givePhoto(page, 'i-010', '#86502c');
      const saved = await act(page, 'saveBackup');
      const backup = await lastSaved(page);
      const gone = await page.evaluate(() => Promise.all(['i-001', 'i-009', 'i-010'].map((id) => window.__t.act('deleteItem', id))));
      check(`${code}: setup (two photos, a backup, three things deleted)`, typeof pa === 'string' && typeof pb === 'string' && saved.ok && gone.every((x) => x.ok), { pa, pb, saved, gone });
      const uploads0 = await page.evaluate(() => window.__mockClaude.stats.uploads);
      const assets0 = await assetIds(page);
      await page.evaluate((c) => window.__mockClaude.failNext('upload', c, { times: 99 }), code);
      let r;
      if (i === 0) {
        const n = await toastCount(page);
        await chooseFile(page, backup.file);
        await waitDialog(page, UI.confirmTitle);
        await dialogButton(page, '戻す').click();
        check(`${code}: 戻す → ${UI.restored}, then ${UI.photosLost(2)}`, await waitToast(page, UI.photosLost(2), 10000), await toastsSince(page, n));
        const seen = await toastsSince(page, n);
        check('…a success toast, then an info toast; no stopped dialog', seen.length === 2 && seen[0].text.includes(UI.restored) && seen[0].kind === 'success'
          && seen[1].text.includes(UI.photosLost(2)) && seen[1].kind === 'info' && (await dialogState(page)) === null, seen);
      } else {
        r = await page.evaluate(async () => {
          await window.__t.read(await window.__t.savedFile(-1));
          return window.__t.restore();
        });
        check(`${code}: the restore finishes without the photos (written 3, photosUploaded 0, photosNotRestored 2)`,
          r.ok && r.value?.written === 3 && r.value?.photosUploaded === 0 && r.value?.photosNotRestored === 2, r);
      }
      const after = await page.evaluate(() => ({
        uploads: window.__mockClaude.stats.uploads,
        canUpload: window.__shimai.getState().canUpload,
        things: ['i-001', 'i-009', 'i-010'].map((id) => { const it = window.__t.item(id); return it ? [it.name, it.photo] : null; }),
      }));
      check('…the three things are back, the two with photos without them',
        JSON.stringify(after.things) === JSON.stringify([['アルバム', null], ['Tシャツ', null], ['セーター', null]]), after.things);
      const assets1 = await assetIds(page);
      check('…one upload tried, not one per photo, and no photo stored', after.uploads - uploads0 === 1 && JSON.stringify(assets1) === JSON.stringify(assets0),
        { tried: after.uploads - uploads0, assets0, assets1 });
      check('…and photos are still offered on this page (canUpload true)', after.canUpload === true, after);
      // Room again: the same file brings the photos back.
      await page.evaluate(() => window.__mockClaude.clearFailures());
      r = await page.evaluate(async () => {
        await window.__t.read(await window.__t.savedFile(-1));
        return window.__t.restore();
      });
      check('…with room again, the same file: written 2, photosUploaded 2, photosNotRestored 0', r.ok && r.value?.written === 2
        && r.value?.photosUploaded === 2 && r.value?.photosNotRestored === 0, r);
      const back = await page.evaluate(async ({ pa, pb }) => {
        const t = window.__t;
        const same = async (id, from) => {
          const photo = t.item(id)?.photo;
          return !!photo && t.same(await t.served(photo), await t.bytes(t.summary.photos.get(from)));
        };
        return { shirt: await same('i-009', pa), sweater: await same('i-010', pb) };
      }, { pa, pb });
      check('…both photos are back, with the backup\'s bytes', back.shirt && back.sweater, back);
      if (i === 1) {
        // A mix: Tシャツ's photo goes up, then the store is full for セーター's: one uploaded, one not back.
        await page.evaluate(() => Promise.all(['i-009', 'i-010'].map((id) => window.__t.act('deleteItem', id))));
        r = await page.evaluate((c) => {
          let full = false;
          return window.__t.act('restoreBackup', window.__t.summary, {
            onProgress: () => {
              if (full || !window.__shimai.store.getSnapshot().items.some((x) => x.id === 'i-009' && x.photo)) return;
              full = true;
              window.__mockClaude.failNext('upload', c, { times: 99 });
            },
          });
        }, code);
        const mixed = await page.evaluate(() => ['i-009', 'i-010'].map((id) => !!window.__t.item(id)?.photo));
        check('a mix (Tシャツ\'s photo up, then the store full): written 2, photosUploaded 1, photosNotRestored 1; セーター without its photo',
          r.ok && r.value?.written === 2 && r.value?.photosUploaded === 1 && r.value?.photosNotRestored === 1 && JSON.stringify(mixed) === '[true,false]', { r, mixed });
        await page.evaluate(() => window.__mockClaude.clearFailures());
        r = await page.evaluate(() => window.__t.restore());
        check('…the same file again: only セーター\'s photo goes up (written 1, photosUploaded 1, photosNotRestored 0)',
          r.ok && r.value?.written === 1 && r.value?.photosUploaded === 1 && r.value?.photosNotRestored === 0, r);
      }
      await finish(app);
    } finally {
      await app.close();
    }
  }
}

// Test infrastructure: two pages of one context writing at the same time (as a restore in one tab while the other
// edits) lose none of each other's writes in the mock db, and each page hears about the other's.
async function twoTabs() {
  const app = await open({});
  try {
    const p1 = app.page;
    const p2 = await app.newPage();
    const write = (p, tag) => p.evaluate(async (tag) => {
      const db = await window.claude.use('db');
      for (let i = 0; i < 40; i += 1) await db.doc(`items/${tag}${i}`).set({ name: `${tag}${i}`, createdAt: 1, updatedAt: 1 });
    }, tag);
    await Promise.all([write(p1, 'tab1-'), write(p2, 'tab2-')]);
    const count = (p) => p.evaluate(() => {
      const all = Object.keys(window.__mockClaude.dump());
      return [all.filter((k) => k.startsWith('items/tab1-')).length, all.filter((k) => k.startsWith('items/tab2-')).length];
    });
    const seen = await until(p1, () => Object.keys(window.__mockClaude.dump()).filter((k) => /^items\/tab[12]-/.test(k)).length === 80, null, 5000);
    check('two tabs writing 40 documents each at once: all 80 are kept', seen, await count(p1));
    const other = await until(p2, () => Object.keys(window.__mockClaude.dump()).filter((k) => /^items\/tab[12]-/.test(k)).length === 80, null, 5000);
    check('…and the other tab has them all too', other, await count(p2));
    const fresh = await app.newPage();
    check('…a page opened afterwards reads all 80', JSON.stringify(await count(fresh)) === '[40,40]', await count(fresh));
    await finish(app);
  } finally {
    await app.close();
  }
}

// js/backup.js does not load: the generic message, and the next try loads it again.
async function moduleFails() {
  const app = await open({});
  const { page } = app;
  try {
    await until(page, () => window.__shimai.getState().canDownload === true);
    await page.route('**/js/backup.js', (route) => route.abort('failed'));
    const r = await act(page, 'exportItemsCsv');
    check('backup.js cannot load → うまくいきませんでした。もう一度お試しください。', !r.ok && r.code === 'load_failed' && r.message === 'うまくいきませんでした。もう一度お試しください。', r);
    const logged = app.consoleErrors.splice(0);
    check('…logged as the module that failed to load', logged.some((e) => e.includes('backup.js failed to load')), logged);
    await page.unroute('**/js/backup.js');
    const again = await act(page, 'exportItemsCsv');
    check('…once it can load, the next try works', again.ok && again.value === 'saved', again);
    await finish(app);
  } finally {
    await app.close();
  }
}

// ---------------------------------------------------------------------------------------------- UI

const UI = {
  title: 'データ',
  text: 'すべての部屋の物を、ファイルにして手元に残せます。',
  buttons: [
    ['csv', '物の一覧を書き出す', 'Excelで開ける表（CSV）で保存します'],
    ['backup', 'バックアップを保存', '部屋・家具・物・写真を1つのZIPファイルにまとめます'],
    ['restore', 'バックアップから戻す', '保存したZIPファイルを選んで、その時点の内容に戻します'],
  ],
  accept: '.zip,application/zip,application/x-zip-compressed',
  note: 'この画面ではファイルを保存できません。',
  csvSaved: '物の一覧を保存しました',
  backupSaved: 'バックアップを保存しました',
  missing: (n) => `写真${n}枚は読み込めなかったため、バックアップに入っていません。`,
  preparing: '準備しています…',
  collecting: /^写真を集めています…（[0-9]+\/[0-9]+）$/,
  reading: '読み込んでいます…',
  confirmTitle: 'バックアップから戻しますか？',
  // マイ家具 and 写真 only when there are some.
  confirmBody: (date, c) => `${date}のバックアップです。部屋${c.rooms}・家具${c.furniture}・物${c.items}${c.templates ? `・マイ家具${c.templates}` : ''}`
    + `${c.photos ? `・写真${c.photos}` : ''}を、この時点の内容に戻します。そのあとに追加したものは消えずに残ります。`,
  progressTitle: 'バックアップから戻しています',
  restored: 'バックアップから戻しました',
  same: 'バックアップと同じ内容のため、変更はありませんでした。',
  photosLost: (n) => `写真${n}枚は戻せませんでした。`,
  stoppedTitle: '途中で止まりました',
};
const SEL = {
  section: '[data-screen="overview"] .data-sec',
  csv: '[data-screen="overview"] .data-btn[data-data="csv"]',
  backup: '[data-screen="overview"] .data-btn[data-data="backup"]',
  restore: '[data-screen="overview"] .data-btn[data-data="restore"]',
};

// Two frames, then every finite CSS animation (the 3D view can make frames slow in a headless browser), then a pause.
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
  await screenshot(page, `data-${name}`);
}

// Every toast from now on, in order; clearToasts takes those on screen away (the same text again only rearms one).
async function recordToasts(page) {
  await page.evaluate(() => {
    window.__toasts = [];
    new MutationObserver((records) => {
      for (const r of records) {
        for (const n of r.addedNodes) if (n.classList?.contains('toast')) window.__toasts.push({ text: n.textContent.trim(), kind: n.dataset.kind });
      }
    }).observe(document.getElementById('toast-root'), { childList: true });
  });
}
const toastsSince = (page, from) => page.evaluate((i) => window.__toasts.slice(i), from);
const toastCount = (page) => page.evaluate(() => window.__toasts.length);
const clearToasts = (page) => page.evaluate(() => document.querySelectorAll('#toast-root .toast').forEach((n) => n.remove()));
const waitToast = (page, text, timeout = 8000) =>
  until(page, (t) => Array.from(document.querySelectorAll('.toast')).some((n) => n.textContent.includes(t)), text, timeout);

const dataState = (page) => page.evaluate(() => {
  const sec = document.querySelector('[data-screen="overview"] .data-sec');
  if (!sec) return null;
  const shown = (n) => !!n && n.getClientRects().length > 0 && !n.closest('[hidden]');
  const note = sec.querySelector('.data-note');
  return {
    shown: shown(sec),
    last: sec.parentElement?.lastElementChild === sec,
    title: sec.querySelector('.sec-title')?.textContent.trim(),
    text: sec.querySelector('.data-text')?.textContent.trim(),
    note: shown(note) ? note.textContent.trim() : null,
    accept: sec.querySelector('input[type="file"]')?.getAttribute('accept') ?? null,
    buttons: Array.from(sec.querySelectorAll('.data-btn')).map((b) => {
      const box = b.getBoundingClientRect();
      return {
        key: b.dataset.data, label: b.querySelector('.data-btn-label')?.textContent.trim(), cap: b.querySelector('.data-btn-cap')?.textContent.trim(),
        shown: shown(b), disabled: b.disabled || b.getAttribute('aria-disabled') === 'true', busy: b.classList.contains('is-busy'),
        spinner: !!b.querySelector('.spinner'), h: Math.round(box.height), w: Math.round(box.width), cut: b.scrollWidth > b.clientWidth + 1,
      };
    }),
  };
});

// The texts one data button shows from now on, and whether every data button was disabled while it was busy.
async function recordBusy(page, key) {
  await page.evaluate((k) => {
    const b = document.querySelector(`[data-screen="overview"] .data-btn[data-data="${k}"]`);
    const label = () => b.querySelector('.data-btn-label').textContent.trim();
    window.__busy = { texts: [label()], disabled: [] };
    new MutationObserver(() => {
      const t = label();
      if (window.__busy.texts.at(-1) !== t) window.__busy.texts.push(t);
      if (b.classList.contains('is-busy')) {
        window.__busy.disabled.push(Array.from(document.querySelectorAll('.data-btn'))
          .filter((x) => x.getClientRects().length).every((x) => x.disabled || x.getAttribute('aria-disabled') === 'true'));
      }
    }).observe(b, { subtree: true, childList: true, characterData: true, attributes: true });
  }, key);
}

// The top dialog: title, text, buttons, and the progress line and bar when it has them.
const dialogState = (page) => page.evaluate(() => {
  const top = Array.from(document.querySelectorAll('#modal-root .modal-layer:not(.is-closing)')).at(-1);
  if (!top) return null;
  const bar = top.querySelector('[role="progressbar"]');
  return {
    title: top.querySelector('.dialog-title')?.textContent.trim(),
    text: top.querySelector('.dialog-text:not(.progress-count)')?.textContent.trim() ?? null,
    buttons: Array.from(top.querySelectorAll('.dialog-actions .btn')).map((b) => b.textContent.trim()),
    progress: top.querySelector('.progress-count')?.textContent.trim() ?? null,
    bar: bar && { now: bar.getAttribute('aria-valuenow'), max: bar.getAttribute('aria-valuemax') },
    role: top.querySelector('.dialog')?.getAttribute('role'),
  };
});
// Each count of the top dialog's text (部屋1, 物27, マイ家具1 …) with the number of lines it takes (1: not broken).
const countBreaks = (page) => page.evaluate(() => {
  const top = Array.from(document.querySelectorAll('#modal-root .modal-layer:not(.is-closing)')).at(-1);
  const n = top?.querySelector('.dialog-text');
  if (!n) return [];
  const walker = document.createTreeWalker(n, NodeFilter.SHOW_TEXT);
  const nodes = [];
  let all = '';
  for (let t = walker.nextNode(); t; t = walker.nextNode()) {
    nodes.push([t, all.length]);
    all += t.data;
  }
  return Array.from(all.matchAll(/(?:部屋|マイ家具|家具|物|写真)[0-9]+/g), (m) => {
    const end = m.index + m[0].length;
    const [a, af] = nodes.findLast(([t, f]) => f <= m.index && m.index < f + t.data.length);
    const [b, bf] = nodes.findLast(([, f]) => f < end);
    const range = document.createRange();
    range.setStart(a, m.index - af);
    range.setEnd(b, end - bf);
    return { text: m[0], lines: new Set(Array.from(range.getClientRects()).filter((r) => r.width > 0).map((r) => Math.round(r.top + r.height / 2))).size };
  });
});
const waitDialog = (page, title, timeout = 8000) => until(page, (t) => {
  const top = Array.from(document.querySelectorAll('#modal-root .modal-layer:not(.is-closing)')).at(-1);
  return top?.querySelector('.dialog-title')?.textContent.trim() === t;
}, title, timeout);
const noDialog = (page, timeout = 8000) => until(page, () => !document.querySelector('#modal-root .modal-layer:not(.is-closing)'), null, timeout);
const dialogButton = (page, label) => page.locator('#modal-root .modal-layer:not(.is-closing) .dialog-actions .btn', { hasText: label });
// The label of the top dialog's button that has the focus (null: none of them has it).
const focusedButton = (page) => page.evaluate(() => {
  const a = document.activeElement;
  const top = Array.from(document.querySelectorAll('#modal-root .modal-layer:not(.is-closing)')).at(-1);
  return a && top?.querySelector('.dialog-actions')?.contains(a) && a.matches('.btn') ? a.textContent.trim() : null;
});

// 2026年11月1日 9:30, in the page's own time zone.
const dateText = (page, ms) => page.evaluate((t) => {
  const d = new Date(t);
  return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日 ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
}, ms);

// The last file the mock saved, as a file to choose again ({ name, mimeType, buffer }) and parsed.
async function lastSaved(page) {
  const saved = await page.evaluate(() => window.__mockClaude.saved());
  const b64 = await page.evaluate((i) => window.__mockClaude.savedBase64(i), saved.length - 1);
  const buffer = Buffer.from(b64 ?? '', 'base64');
  return { file: { name: saved.at(-1).filename, mimeType: 'application/zip', buffer }, parsed: await parseBackup(buffer) };
}

// バックアップから戻す (a click or a tap; the データ section's unless sel says which) and the file picked in the chooser
// it opens.
async function chooseFile(page, file, { tap = false, sel = SEL.restore } = {}) {
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser', { timeout: 5000 }),
    tap ? page.tap(sel) : page.click(sel),
  ]);
  await chooser.setFiles(file);
}

async function noSideScroll(page, label) {
  const r = await page.evaluate(() => {
    const doc = document.documentElement;
    const wide = [doc, document.body, ...document.querySelectorAll('.pv-body, .dialog')]
      .filter((n) => n.getClientRects().length && n.scrollWidth > n.clientWidth + 1)
      .map((n) => `${n.className || n.tagName} ${n.scrollWidth}>${n.clientWidth}`);
    return { wide, innerWidth, docWidth: doc.scrollWidth };
  });
  check(`${label}: no horizontal scroll`, r.wide.length === 0 && r.docWidth <= r.innerWidth, r);
}

async function showSection(page, mobile) {
  if (mobile) await page.evaluate(() => window.__shimai.ui.setSheet('full'));
  await settle(page, 300);
  // Down to the very end of the panel, as far as one can scroll it.
  await page.locator(SEL.section).evaluate((n) => {
    n.scrollIntoView({ block: 'end' });
    for (let p = n.parentElement; p; p = p.parentElement) {
      if (p.scrollHeight > p.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(p).overflowY)) p.scrollTop = p.scrollHeight;
    }
  });
  await settle(page, 200);
}

const sectionChecks = async (page, label) => {
  const d = await dataState(page);
  check(`${label}: the overview ends with データ`, d?.shown && d.last && d.title === UI.title, d);
  check(`${label}: …its text`, d?.text === UI.text, d?.text);
  check(`${label}: …three buttons with their captions, in order`,
    JSON.stringify(d?.buttons.map((b) => [b.key, b.label, b.cap])) === JSON.stringify(UI.buttons), d?.buttons);
  check(`${label}: …all shown, enabled, no note`, d?.buttons.every((b) => b.shown && !b.disabled) && d.note === null, d);
  check(`${label}: …the file input takes ZIP files`, d?.accept === UI.accept, d?.accept);
  return d;
};

async function uiDesktop() {
  const app = await open({});
  const { page } = app;
  try {
    await until(page, () => window.__shimai.getState().canDownload === true && window.__shimai.getState().sceneStatus !== 'loading', null, 20000);
    await settle(page, 500);
    await recordToasts(page);
    await sectionChecks(page, 'desktop');
    await showSection(page, false);
    await shot(page, 'desktop-light-section');

    await page.click(SEL.csv);
    check(`物の一覧を書き出す → toast ${UI.csvSaved}`, await waitToast(page, UI.csvSaved));
    let saved = await page.evaluate(() => window.__mockClaude.saved());
    check('…one CSV saved', saved.length === 1 && saved[0].type === 'text/csv', saved);

    // A backup with two photos and a マイ家具; saves made slow enough to see the busy state.
    await givePhoto(page, 'i-009', '#2c4f86');
    await givePhoto(page, 'i-010', '#86502c');
    await act(page, 'saveTemplate', 'f-desk');
    await clearToasts(page);
    await page.evaluate(() => { window.__mockClaude.config.writeLatency = 400; });
    await recordBusy(page, 'backup');
    await page.click(SEL.backup);
    check('バックアップを保存 → busy', await until(page, (s) => document.querySelector(s)?.classList.contains('is-busy'), SEL.backup));
    let d = await dataState(page);
    check('…every data button disabled, a spinner on the running one', d.buttons.every((b) => b.disabled) && d.buttons.find((b) => b.key === 'backup').spinner, d.buttons);
    await shot(page, 'desktop-light-busy');
    check(`…then toast ${UI.backupSaved}`, await waitToast(page, UI.backupSaved, 10000));
    const busy = await page.evaluate(() => window.__busy);
    check('…it said 準備しています… and 写真を集めています…（n/2）, then its own label again',
      busy.texts.includes(UI.preparing) && busy.texts.some((t) => UI.collecting.test(t) && t.endsWith('/2）')) && busy.texts.at(-1) === 'バックアップを保存', busy.texts);
    check('…every data button was disabled meanwhile', busy.disabled.length > 0 && busy.disabled.every(Boolean), busy.disabled);
    d = await dataState(page);
    check('…all enabled again afterwards', d.buttons.every((b) => !b.disabled && !b.busy && !b.spinner), d.buttons);
    await page.evaluate(() => { window.__mockClaude.config.writeLatency = 8; });
    const backup = await lastSaved(page);
    check('…the saved ZIP is a backup (1/6/27/1/2)', JSON.stringify(backup.parsed.manifest.counts) === JSON.stringify({ rooms: 1, furniture: 6, items: 27, templates: 1, photos: 2 }), backup.parsed.manifest.counts);

    await clearToasts(page);
    let n = await toastCount(page);
    await page.evaluate(() => { window.__mockClaude.config.downloadsAnswer = 'declined'; });
    await page.click(SEL.backup);
    await until(page, () => !document.querySelector('.data-btn.is-busy'));
    await sleep(300);
    check('declined → no toast at all', (await toastsSince(page, n)).length === 0, await toastsSince(page, n));
    await page.evaluate(() => { window.__mockClaude.config.downloadsAnswer = 'save'; });

    // A photo gone behind the app's back: saved without it, and told so.
    const p10 = await page.evaluate(() => window.__t.item('i-010').photo);
    await page.evaluate(async (id) => (await window.claude.use('assets')).delete(id), p10);
    n = await toastCount(page);
    await page.click(SEL.backup);
    check(`a photo that is gone → ${UI.backupSaved} and ${UI.missing(1)}`, await waitToast(page, UI.missing(1)), await toastsSince(page, n));
    const kinds = await toastsSince(page, n);
    check('…a success toast, then an info toast', kinds.length === 2 && kinds[0].text.includes(UI.backupSaved) && kinds[0].kind === 'success'
      && kinds[1].text.includes(UI.missing(1)) && kinds[1].kind === 'info', kinds);

    // Restore: changes after the backup.
    await act(page, 'deleteItem', 'i-009');
    await act(page, 'saveItem', { id: 'i-017', name: 'ハサミ（大）', note: '', furnitureId: 'f-desk', cellId: 'dk1' });
    const added = await act(page, 'saveItem', { name: 'あとで買った物', note: '', furnitureId: 'f-chest', cellId: 'ch2' });
    const counts = backup.parsed.manifest.counts;
    const body = UI.confirmBody(await dateText(page, backup.parsed.manifest.createdAt), counts);
    await chooseFile(page, backup.file);
    check(`バックアップから戻す → a file → ${UI.confirmTitle}`, await waitDialog(page, UI.confirmTitle));
    let dlg = await dialogState(page);
    check('…the date and the counts (マイ家具 included)', dlg?.text === body, { got: dlg?.text, want: body });
    const counts1440 = await countBreaks(page);
    check('…no count broken across two lines (物 and 27 stay together)', counts1440.length === 5 && counts1440.every((x) => x.lines === 1), counts1440);
    check('…buttons やめる / 戻す', JSON.stringify(dlg?.buttons) === JSON.stringify(['やめる', '戻す']), dlg?.buttons);
    check('…the focus starts on やめる', (await focusedButton(page)) === 'やめる', await focusedButton(page));
    await shot(page, 'desktop-light-confirm');
    await page.keyboard.press('Enter');
    check('Enter there → the dialog closes (やめる)', await noDialog(page));
    await sleep(200);
    check('…and nothing was written', await page.evaluate(() => window.__t.item('i-009') === null && window.__t.item('i-017')?.name === 'ハサミ（大）'));
    await chooseFile(page, backup.file);
    await waitDialog(page, UI.confirmTitle);
    await dialogButton(page, 'やめる').click();
    check('やめる (a click) → the dialog closes', await noDialog(page));
    await sleep(200);
    check('…and nothing was written', await page.evaluate(() => window.__t.item('i-009') === null && window.__t.item('i-017')?.name === 'ハサミ（大）'));

    // Writes slow enough (three of them: 1 s each) for the run to be still going while it is looked at.
    await page.evaluate(() => { window.__mockClaude.config.writeLatency = 1000; });
    n = await toastCount(page);
    await chooseFile(page, backup.file);
    await waitDialog(page, UI.confirmTitle);
    await dialogButton(page, '戻す').click();
    check(`戻す → ${UI.progressTitle}`, await waitDialog(page, UI.progressTitle));
    dlg = await dialogState(page);
    check('…with n/m件 and a bar', /^[0-9]+\/35件$/.test(dlg?.progress ?? '') && dlg?.bar?.max === '35', dlg);
    await page.keyboard.press('Escape');
    await sleep(150);
    check('…Escape does nothing while it runs', (await dialogState(page))?.title === UI.progressTitle);
    await page.goBack({ timeout: 3000 }).catch(() => null);
    await sleep(150);
    check('…nor does the back button', (await dialogState(page))?.title === UI.progressTitle);
    await shot(page, 'desktop-light-progress');
    check(`…then toast ${UI.restored}`, await waitToast(page, UI.restored, 15000), await toastsSince(page, n));
    check('…the progress dialog is gone', await noDialog(page));
    await page.evaluate(() => { window.__mockClaude.config.writeLatency = 8; });
    const back = await page.evaluate((newId) => ({
      shirt: window.__t.item('i-009')?.name, photo: !!window.__t.item('i-009')?.photo, scissors: window.__t.item('i-017')?.name, kept: !!window.__t.item(newId),
    }), added.value);
    check('…Tシャツ is back with a photo, ハサミ has its name back, the new thing stays', back.shirt === 'Tシャツ' && back.photo && back.scissors === 'ハサミ' && back.kept, back);
    const focus = await page.evaluate(() => document.activeElement?.dataset?.data ?? document.activeElement?.tagName);
    check('…focus is back on バックアップから戻す', focus === 'restore', focus);

    n = await toastCount(page);
    await chooseFile(page, backup.file);
    await waitDialog(page, UI.confirmTitle);
    await dialogButton(page, '戻す').click();
    check(`the same file again → ${UI.same}`, await waitToast(page, UI.same), await toastsSince(page, n));

    await chooseFile(page, { name: 'photo.png', mimeType: 'image/png', buffer: Buffer.from(await page.evaluate(async () => window.__t.bytes(await window.__t.png()))) });
    check(`a PNG chosen → ${MSG.notBackup}`, await waitToast(page, MSG.notBackup));
    check('…no dialog', (await dialogState(page)) === null);

    // A run that stops.
    await act(page, 'deleteItem', 'i-001');
    await page.evaluate(() => window.__mockClaude.failNext('set', 'unavailable', { times: 2 }));
    await chooseFile(page, backup.file);
    await waitDialog(page, UI.confirmTitle);
    await dialogButton(page, '戻す').click();
    check(`a failing write → ${UI.stoppedTitle}`, await waitDialog(page, UI.stoppedTitle));
    dlg = await dialogState(page);
    check('…with the message and only OK', dlg?.text === MSG.restoreStopped(35, 34, 'unavailable') && JSON.stringify(dlg?.buttons) === JSON.stringify(['OK']), dlg);
    await shot(page, 'desktop-light-stopped');
    await dialogButton(page, 'OK').click();
    check('…OK closes it', await noDialog(page));
    d = await dataState(page);
    check('…and the data buttons work again', d.buttons.every((b) => b.shown && !b.disabled), d.buttons);
    await finish(app);
  } finally {
    await app.close();
  }
}

async function uiPhone() {
  const app = await open({ mobile: true });
  const { page } = app;
  try {
    await until(page, () => window.__shimai.getState().canDownload === true && window.__shimai.getState().sceneStatus !== 'loading', null, 20000);
    await settle(page, 500);
    await recordToasts(page);
    await showSection(page, true);
    const d = await sectionChecks(page, 'phone');
    check('phone: the buttons are full width and at least 44 px high', d.buttons.every((b) => b.h >= 44 && b.w >= 330), d.buttons);
    await noSideScroll(page, 'phone');
    await shot(page, 'phone-light-section');

    await page.tap(SEL.csv);
    check(`tap 物の一覧を書き出す → ${UI.csvSaved}`, await waitToast(page, UI.csvSaved));
    await page.tap(SEL.backup);
    check(`tap バックアップを保存 → ${UI.backupSaved}`, await waitToast(page, UI.backupSaved));
    const backup = await lastSaved(page);

    await act(page, 'deleteItem', 'i-009');
    await act(page, 'deleteItem', 'i-010');
    await page.evaluate(() => { window.__mockClaude.config.writeLatency = 1000; }); // two writes: still running while looked at
    await chooseFile(page, backup.file, { tap: true });
    check(`tap バックアップから戻す → a file → ${UI.confirmTitle}`, await waitDialog(page, UI.confirmTitle));
    const dlg = await dialogState(page);
    const body = UI.confirmBody(await dateText(page, backup.parsed.manifest.createdAt), backup.parsed.manifest.counts);
    check('…its body (no マイ家具 when there is none, no 写真0)', dlg?.text === body && !dlg.text.includes('マイ家具') && !dlg.text.includes('写真0'), { got: dlg?.text, want: body });
    const counts390 = await countBreaks(page);
    check('…no count broken across two lines', counts390.length === 3 && counts390.every((x) => x.lines === 1), counts390);
    await noSideScroll(page, 'phone confirm');
    await shot(page, 'phone-light-confirm');
    await dialogButton(page, '戻す').tap();
    check(`tap 戻す → ${UI.progressTitle}`, await waitDialog(page, UI.progressTitle));
    await page.goBack({ timeout: 3000 }).catch(() => null);
    await sleep(150);
    check('…device back does nothing while it runs', (await dialogState(page))?.title === UI.progressTitle);
    await noSideScroll(page, 'phone progress');
    await shot(page, 'phone-light-progress');
    check(`…then toast ${UI.restored}`, await waitToast(page, UI.restored, 15000));
    await page.evaluate(() => { window.__mockClaude.config.writeLatency = 8; });
    check('…Tシャツ and セーター are back', await page.evaluate(() => window.__t.item('i-009')?.name === 'Tシャツ' && window.__t.item('i-010')?.name === 'セーター'));
    await finish(app);
  } finally {
    await app.close();
  }
}

async function uiSmall() {
  const app = await open({ mobile: true, viewport: { width: 360, height: 740 }, colorScheme: 'dark' });
  const { page } = app;
  try {
    await until(page, () => window.__shimai.getState().canDownload === true && window.__shimai.getState().sceneStatus !== 'loading', null, 20000);
    await settle(page, 500);
    await showSection(page, true);
    const d = await sectionChecks(page, '360 dark');
    check('360: no button cuts its text, each at least 44 px high', d.buttons.every((b) => !b.cut && b.h >= 44), d.buttons);
    await noSideScroll(page, '360');
    await shot(page, 'small-dark-section');
    await givePhoto(page, 'i-009', '#2c4f86');
    await page.tap(SEL.backup);
    await waitToast(page, UI.backupSaved);
    const backup = await lastSaved(page);
    await act(page, 'deleteItem', 'i-009');
    await act(page, 'saveTemplate', 'f-chest');
    await page.evaluate(() => { window.__mockClaude.config.writeLatency = 1000; }); // still running for the screenshot
    await chooseFile(page, backup.file, { tap: true });
    await waitDialog(page, UI.confirmTitle);
    await noSideScroll(page, '360 confirm');
    await shot(page, 'small-dark-confirm');
    await dialogButton(page, '戻す').tap();
    await waitDialog(page, UI.progressTitle);
    await noSideScroll(page, '360 progress');
    await shot(page, 'small-dark-progress');
    await waitToast(page, UI.restored, 15000);
    await page.evaluate(() => { window.__mockClaude.config.writeLatency = 8; });
    await act(page, 'deleteItem', 'i-009');
    await page.evaluate(() => window.__mockClaude.failNext('set', 'quota_exceeded'));
    await chooseFile(page, backup.file, { tap: true });
    await waitDialog(page, UI.confirmTitle);
    await dialogButton(page, '戻す').tap();
    check(`360: ${UI.stoppedTitle}`, await waitDialog(page, UI.stoppedTitle));
    const c = backup.parsed.manifest.counts;
    const total = c.rooms + c.furniture + c.templates + c.items;
    const text = (await dialogState(page))?.text;
    check('…a full store: its own text', text === MSG.restoreStopped(total, total - 1, 'quota_exceeded'), text);
    await noSideScroll(page, '360 stopped');
    await shot(page, 'small-dark-stopped');
    // It opens the moment the progress dialog closes: the device back still closes it and stays in the app.
    await page.goBack({ timeout: 3000 }).catch(() => null);
    check('…device back closes it', await noDialog(page));
    check('…and stays in the app', await page.evaluate(() => !!window.__shimai?.getState().ready).catch(() => false));
    await finish(app);
  } finally {
    await app.close();
  }
}

async function uiOff() {
  const off = await open({ mock: { downloads: false } });
  try {
    await until(off.page, () => window.__shimai.getState().sceneStatus !== 'loading', null, 20000);
    await settle(off.page, 500);
    const d = await dataState(off.page);
    const byKey = Object.fromEntries((d?.buttons ?? []).map((b) => [b.key, b]));
    check('downloads: false → the two save buttons hidden', byKey.csv && !byKey.csv.shown && byKey.backup && !byKey.backup.shown, d?.buttons);
    check(`…the note ${UI.note}`, d?.note === UI.note, d);
    check('…restore still there', byKey.restore?.shown && !byKey.restore.disabled, byKey.restore);
    await showSection(off.page, false);
    await shot(off.page, 'desktop-light-nodownloads');
    await finish(off);
  } finally {
    await off.close();
  }

  const ro = await open({ mock: { canWrite: false }, colorScheme: 'dark' });
  const { page } = ro;
  try {
    await until(page, () => window.__shimai.getState().canDownload === true && window.__shimai.getState().sceneStatus !== 'loading', null, 20000);
    await settle(page, 500);
    await recordToasts(page);
    let d = await dataState(page);
    let byKey = Object.fromEntries((d?.buttons ?? []).map((b) => [b.key, b]));
    check('read-only → restore hidden', byKey.restore && !byKey.restore.shown, d?.buttons);
    check('…the save buttons there, no note', byKey.csv?.shown && byKey.backup?.shown && d.note === null, d);
    await showSection(page, false);
    await shot(page, 'desktop-dark-readonly');
    await page.click(SEL.backup);
    check(`…バックアップを保存 works → ${UI.backupSaved}`, await waitToast(page, UI.backupSaved));
    // The capability goes away: the save buttons go with it.
    await page.evaluate(() => window.__mockClaude.failNextDownload('unavailable'));
    await page.click(SEL.csv);
    check(`downloads unavailable → error toast ${UI.note}`, await waitToast(page, UI.note));
    d = await dataState(page);
    byKey = Object.fromEntries((d?.buttons ?? []).map((b) => [b.key, b]));
    check('…and the save buttons give way to the note', byKey.csv && !byKey.csv.shown && byKey.backup && !byKey.backup.shown && d.note === UI.note, d);
    await finish(ro);
  } finally {
    await ro.close();
  }
}

// ------------------------------------------------------------- the empty screen (no room at all)

const EMPTY = {
  screen: '.screen[data-screen="empty"]', // (the panel's head carries data-screen too)
  restore: '.screen[data-screen="empty"] .data-btn[data-data="restore"]',
};

// The empty screen: whether it shows, 部屋を作る, its data buttons and its text.
const emptyState = (page) => page.evaluate((sel) => {
  const screen = document.querySelector(sel);
  if (!screen) return null;
  const shown = (n) => !!n && n.getClientRects().length > 0 && !n.closest('[hidden]');
  const box = (n) => {
    const r = n.getBoundingClientRect();
    return { top: Math.round(r.top), bottom: Math.round(r.bottom), left: Math.round(r.left), right: Math.round(r.right), h: Math.round(r.height), w: Math.round(r.width) };
  };
  const add = screen.querySelector('[data-act="add-room"]');
  return {
    shown: shown(screen),
    add: shown(add) ? box(add) : null,
    text: screen.textContent.replace(/\s+/g, ' ').trim(),
    accept: screen.querySelector('input[type="file"]')?.getAttribute('accept') ?? null,
    buttons: Array.from(screen.querySelectorAll('.data-btn')).map((b) => ({
      key: b.dataset.data, label: b.querySelector('.data-btn-label')?.textContent.trim(), cap: b.querySelector('.data-btn-cap')?.textContent.trim(),
      shown: shown(b), disabled: b.disabled || b.getAttribute('aria-disabled') === 'true', cut: b.scrollWidth > b.clientWidth + 1, ...box(b),
    })),
  };
}, EMPTY.screen);

// A backup of the sample room with a photo on Tシャツ, made in a page of its own.
async function sampleBackup() {
  const app = await open({});
  try {
    await until(app.page, () => window.__shimai.getState().canDownload === true);
    const photo = await givePhoto(app.page, 'i-009', '#2c4f86');
    const r = await act(app.page, 'saveBackup');
    const saved = await lastSaved(app.page);
    await finish(app, 'setup: no console errors');
    return { ...saved, photo, ok: r.ok && r.value?.status === 'saved' };
  } finally {
    await app.close();
  }
}

// What the screen and the top dialog are, every 15 ms from now on (one entry per change).
async function recordRun(page) {
  await page.evaluate(() => {
    const log = [];
    window.__run = log;
    const look = () => {
      const top = Array.from(document.querySelectorAll('#modal-root .modal-layer:not(.is-closing)')).at(-1);
      const title = top?.querySelector('.dialog-title')?.textContent.trim() ?? null;
      const screen = document.querySelector('.pv')?.dataset.current ?? null;
      const ov = Array.from(document.querySelectorAll('[data-screen="overview"] .data-btn')).filter((b) => b.getClientRects().length);
      const busy = ov.length ? ov.every((b) => b.getAttribute('aria-disabled') === 'true') : null;
      const last = log.at(-1);
      if (!last || last.screen !== screen || last.title !== title || last.busy !== busy) log.push({ screen, title, busy });
    };
    look();
    window.__runTimer = setInterval(look, 15);
  });
}
const stopRecording = (page) => page.evaluate(() => {
  clearInterval(window.__runTimer);
  return window.__run;
});

// The empty screen of a writer: バックアップから戻す (with its caption) below 部屋を作る, nothing else of データ.
async function emptyChecks(page, label, { phone }) {
  const e = await emptyState(page);
  const shownButtons = (e?.buttons ?? []).filter((b) => b.shown);
  const r = shownButtons[0];
  check(`${label}: the empty screen with 部屋を作る`, e?.shown && !!e.add, e);
  check(`${label}: …and one data button, バックアップから戻す with its caption`,
    shownButtons.length === 1 && JSON.stringify([r.key, r.label, r.cap]) === JSON.stringify(UI.buttons[2]) && !r.disabled, e?.buttons);
  check(`${label}: …no 物の一覧を書き出す, no バックアップを保存`, !e?.text.includes(UI.buttons[0][1]) && !e?.text.includes(UI.buttons[1][1]), e?.text);
  check(`${label}: …below 部屋を作る, with space between`, r && e.add && r.top - e.add.bottom >= 16, { add: e?.add, restore: r });
  check(`${label}: …whole and at least 44 px high${phone ? ', full width' : ''}`, r && !r.cut && r.h >= 44 && (!phone || r.w >= page.viewportSize().width - 60), r);
  check(`${label}: …its file input takes ZIP files`, e?.accept === UI.accept, e?.accept);
  await noSideScroll(page, label);
}

async function emptyRestore() {
  const backup = await sampleBackup();
  const counts = backup.parsed.manifest.counts;
  check('setup: a backup of the sample room with Tシャツ\'s photo (1/6/27/0/1)', backup.ok && typeof backup.photo === 'string'
    && JSON.stringify(counts) === JSON.stringify({ rooms: 1, furniture: 6, items: 27, templates: 0, photos: 1 }), counts);
  const want = [...new Uint8Array(await backup.parsed.photos.get(backup.photo).arrayBuffer())];

  // A restore from the empty screen, on a phone and on a desktop.
  for (const [label, name, options] of [
    ['phone 390 light', 'phone-light', { mobile: true, seed: null }],
    ['desktop 1440 dark', 'desktop-dark', { seed: null, colorScheme: 'dark' }],
  ]) {
    const phone = !!options.mobile;
    const app = await open(options);
    const { page } = app;
    try {
      await until(page, () => window.__shimai.getState().canWrite === true && window.__shimai.getState().sceneStatus !== 'loading', null, 20000);
      await settle(page, 500);
      await recordToasts(page);
      await emptyChecks(page, label, { phone });
      await shot(page, `empty-${name}`);

      await page.evaluate(() => { window.__mockClaude.config.writeLatency = 120; }); // slow enough to watch the screen change
      await chooseFile(page, backup.file, { tap: phone, sel: EMPTY.restore });
      check(`${label}: a file → ${UI.confirmTitle}`, await waitDialog(page, UI.confirmTitle));
      const dlg = await dialogState(page);
      const body = UI.confirmBody(await dateText(page, backup.parsed.manifest.createdAt), counts);
      check(`${label}: …its body and やめる / 戻す, as in データ`, dlg?.text === body && JSON.stringify(dlg?.buttons) === JSON.stringify(['やめる', '戻す']), dlg);
      check(`${label}: …the focus starts on やめる, as in データ`, (await focusedButton(page)) === 'やめる', await focusedButton(page));
      await shot(page, `empty-${name}-confirm`);
      await recordRun(page);
      if (phone) await dialogButton(page, '戻す').tap();
      else await dialogButton(page, '戻す').click();
      check(`${label}: 戻す → ${UI.progressTitle}`, await waitDialog(page, UI.progressTitle));
      check(`${label}: …then toast ${UI.restored}`, await waitToast(page, UI.restored, 20000), await page.evaluate(() => window.__toasts));
      await sleep(100);
      const log = await stopRecording(page);
      const a = log.findIndex((x) => x.screen === 'empty' && x.title === UI.progressTitle);
      const b = log.findIndex((x) => x.screen === 'overview' && x.title === UI.progressTitle);
      check(`${label}: the progress dialog opens over the empty screen`, a >= 0, log);
      check(`${label}: …and stays open while the first room turns it into the overview`, b > a && log.slice(a, b + 1).every((x) => x.title === UI.progressTitle), log);
      check(`${label}: …the overview's data buttons are unavailable while it runs`,
        log.filter((x) => x.screen === 'overview' && x.title === UI.progressTitle).every((x) => x.busy === true), log);
      const end = log.findIndex((x, i) => i > b && x.title !== UI.progressTitle);
      check(`${label}: …then it closes on the overview, no other dialog, the data buttons available again`,
        end > b && log.slice(end).every((x) => x.screen === 'overview' && x.title === null && x.busy === false), log.slice(Math.max(end, 0)));
      const toasts = await page.evaluate(() => window.__toasts);
      check(`${label}: …one toast, ${UI.restored}`, toasts.length === 1 && toasts[0].kind === 'success', toasts);
      await page.evaluate(() => { window.__mockClaude.config.writeLatency = 8; });
      const got = await page.evaluate(async () => {
        const s = window.__shimai.getState();
        const shirt = s.items.find((x) => x.id === 'i-009');
        return {
          rooms: s.rooms.length, furniture: s.furniture.length, items: s.items.length, room: s.room?.name ?? null,
          name: shirt?.name ?? null, photo: shirt?.photo ?? null, served: shirt?.photo ? await window.__t.served(shirt.photo) : null,
          focus: document.activeElement && document.activeElement !== document.body && !document.activeElement.closest('[hidden]'),
        };
      });
      check(`${label}: rooms, furniture and things are back (1/6/27)`, got.rooms === 1 && got.furniture === 6 && got.items === 27 && got.room === 'サンプルの部屋', got);
      check(`${label}: …Tシャツ with a photo serving the backup's bytes`, got.name === 'Tシャツ' && !!got.photo
        && Array.isArray(got.served) && got.served.length === want.length && got.served.every((x, i) => x === want[i]), { name: got.name, photo: got.photo });
      check(`${label}: …the focus is on something shown`, got.focus, got.focus);
      await shot(page, `empty-${name}-restored`);
      await finish(app);
    } finally {
      await app.close();
    }
  }

  // The layout on the other sizes and schemes.
  for (const [label, name, options] of [
    ['phone 390 dark', 'phone-dark', { mobile: true, seed: null, colorScheme: 'dark' }],
    ['phone 360 light', 'small-light', { mobile: true, seed: null, viewport: { width: 360, height: 740 } }],
    ['phone 360 dark', 'small-dark', { mobile: true, seed: null, viewport: { width: 360, height: 740 }, colorScheme: 'dark' }],
    ['desktop 1440 light', 'desktop-light', { seed: null }],
  ]) {
    const app = await open(options);
    try {
      await until(app.page, () => window.__shimai.getState().canWrite === true && window.__shimai.getState().sceneStatus !== 'loading', null, 20000);
      await settle(app.page, 500);
      await emptyChecks(app.page, label, { phone: !!options.mobile });
      await shot(app.page, `empty-${name}`);
      await finish(app);
    } finally {
      await app.close();
    }
  }
}

// A read-only viewer of an empty db: the empty screen says so, and offers nothing to do.
async function emptyReadonly() {
  for (const [label, options] of [['desktop', { seed: null, mock: { canWrite: false } }], ['phone', { mobile: true, seed: null, mock: { canWrite: false } }]]) {
    const app = await open(options);
    const { page } = app;
    try {
      await until(page, () => window.__shimai.getState().canWrite === false && window.__shimai.getState().sceneStatus !== 'loading', null, 20000);
      await settle(page, 500);
      const e = await emptyState(page);
      check(`read-only ${label}: the empty screen, no 部屋を作る`, e?.shown && e.add === null && e.text.includes('編集できる人が部屋を作ると'), e);
      check(`read-only ${label}: …and no バックアップから戻す`, e && e.buttons.every((b) => !b.shown), e?.buttons);
      await shot(page, `empty-${label}-readonly`);
      await finish(app);
    } finally {
      await app.close();
    }
  }
}

// While claude.use('downloads') has not answered (state.canDownload null) the save buttons stay, never the note; a
// press meanwhile waits for the answer: saved when there are downloads, else the buttons give way to the note, which
// takes the focus, with no error.
async function downloadsWait() {
  // Remembers whether the note ever showed, from now on (once the overview is there).
  const watchNote = async (page) => {
    check('the overview with データ is there', await until(page, () => !!document.querySelector('[data-screen="overview"] .data-note'), null, 20000));
    await watchNoteNow(page);
  };
  const watchNoteNow = (page) => page.evaluate(() => {
    const note = document.querySelector('[data-screen="overview"] .data-note');
    window.__noteSeen = false;
    const look = () => { if (note.getClientRects().length && !note.closest('[hidden]')) window.__noteSeen = true; };
    look();
    new MutationObserver(look).observe(note, { attributes: true });
    window.__noteTimer = setInterval(look, 20);
  });
  const shownKeys = async (page) => {
    const d = await dataState(page);
    return { keys: (d?.buttons ?? []).filter((b) => b.shown).map((b) => b.key), note: d?.note ?? null, busy: (d?.buttons ?? []).filter((b) => b.busy).map((b) => b.key) };
  };

  // The answer comes when answerDownloads() says so (a minute at most).
  const app = await open({ mock: { downloadsDelayMs: 60000 } });
  const { page } = app;
  try {
    await recordToasts(page);
    await watchNote(page);
    const s = await page.evaluate(() => window.__shimai.getState().canDownload);
    let d = await shownKeys(page);
    check('waiting for downloads: canDownload null, the three buttons shown, no note',
      s === null && JSON.stringify(d.keys) === JSON.stringify(['csv', 'backup', 'restore']) && d.note === null, { s, d });
    await page.click(SEL.csv);
    await sleep(300);
    d = await shownKeys(page);
    const early = await page.evaluate(() => ({ s: window.__shimai.getState().canDownload, saved: window.__mockClaude.saved().length, toasts: window.__toasts.length }));
    check('物の一覧を書き出す pressed meanwhile: busy, nothing saved yet', early.s === null && d.busy.includes('csv') && early.saved === 0 && early.toasts === 0, { early, d });
    await page.evaluate(() => window.__mockClaude.answerDownloads());
    check(`…saved once the answer comes → ${UI.csvSaved}`, await waitToast(page, UI.csvSaved, 10000), await page.evaluate(() => window.__toasts));
    const after = await page.evaluate(() => ({ s: window.__shimai.getState().canDownload, saved: window.__mockClaude.saved(), toasts: window.__toasts, seen: window.__noteSeen }));
    check('…one CSV saved, one toast', after.s === true && after.saved.length === 1 && after.saved[0].type === 'text/csv' && after.toasts.length === 1, after);
    check('…the note never showed', after.seen === false, after.seen);
    await finish(app);
  } finally {
    await app.close();
  }

  const off = await open({ mock: { downloads: false, downloadsDelayMs: 60000 } });
  try {
    const p = off.page;
    await recordToasts(p);
    await watchNote(p);
    const s = await p.evaluate(() => window.__shimai.getState().canDownload);
    const d0 = await shownKeys(p);
    check('no downloads, not answered yet: the save buttons still shown, no note', s === null && d0.keys.includes('backup') && d0.note === null, { s, d0 });
    await p.focus(SEL.backup);
    await p.keyboard.press('Enter');
    await sleep(200);
    const d1 = await shownKeys(p);
    check('バックアップを保存 (Enter) meanwhile: busy', d1.busy.includes('backup'), d1);
    await p.evaluate(() => window.__mockClaude.answerDownloads());
    check('the answer (none) comes', await until(p, () => window.__shimai.getState().canDownload === false, null, 10000));
    await sleep(300);
    const d2 = await shownKeys(p);
    check(`…the save buttons give way to the note ${UI.note}`, JSON.stringify(d2.keys) === JSON.stringify(['restore']) && d2.note === UI.note && d2.busy.length === 0, d2);
    const focus = await p.evaluate(() => document.activeElement?.classList.contains('data-note'));
    check('…the focus is on the note', focus, await p.evaluate(() => document.activeElement?.outerHTML.slice(0, 80)));
    const toasts = await p.evaluate(() => window.__toasts);
    check('…and no error toast (the note says it)', toasts.length === 0, toasts);
    await showSection(p, false);
    await shot(p, 'desktop-light-nodownloads-late');
    await finish(off);
  } finally {
    await off.close();
  }
}

const SCENARIOS = {
  capability, marks, csv, backup, restore, stops, photos, uploadsoff: uploadsOff, photosfull: photosFull, files, readonly, local,
  modulefails: moduleFails, twotabs: twoTabs,
  uidesktop: uiDesktop, uiphone: uiPhone, uismall: uiSmall, uioff: uiOff,
  emptyrestore: emptyRestore, emptyreadonly: emptyReadonly, downloadswait: downloadsWait,
};

const only = process.argv.slice(2);
const started = Date.now();
for (const [name, run] of Object.entries(SCENARIOS)) {
  if (only.length && !only.includes(name)) continue;
  console.log(`\n[${name}]`);
  try {
    await run();
  } catch (error) {
    failures += 1;
    console.log(`  ✗ crashed: ${error.stack || error}`);
  }
}
console.log(`\n${failures ? `FAILED (${failures})` : 'PASSED'} in ${((Date.now() - started) / 1000).toFixed(1)} s`);
process.exit(failures ? 1 : 0);
