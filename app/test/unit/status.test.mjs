// Item status (使用中 / 貸し出し中): stored fields, labels, dates, validation, 出ている物 order and search.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as m from '../../js/model.js';

const sample = JSON.parse(readFileSync(new URL('../fixtures/sample.json', import.meta.url), 'utf8'));
const withIds = (obj) => Object.entries(obj).map(([id, v]) => ({ ...v, id }));
const FURNITURE = withIds(sample.furniture);
const byId = Object.fromEntries(FURNITURE.map((f) => [f.id, f]));

const now = new Date(2026, 10, 1, 9, 30).getTime();          // 2026-11-01 09:30 local
const nov1 = new Date(2026, 10, 1, 12).getTime();             // a lent day is stored at 12:00 local
const item = (fields) => m.normalizeRecord('items', { name: '物', ...fields });

test('limits and status kinds', () => {
  assert.equal(m.LIMITS.lentToMax, 30);
  assert.deepEqual(m.ITEM_STATUS, { inUse: { label: '使用中' }, lent: { label: '貸し出し中' } });
  assert.ok(Object.isFrozen(m.ITEM_STATUS) && Object.isFrozen(m.ITEM_STATUS.lent));
});

test('normalizeRecord: items carry status, lentTo and statusSince', () => {
  const none = m.normalizeRecord('items', {});
  assert.equal(none.status, null);
  assert.equal(none.lentTo, '');
  assert.equal(none.statusSince, 0);
  const lent = m.normalizeRecord('items', { status: 'lent', lentTo: '田中さん', statusSince: nov1 });
  assert.deepEqual([lent.status, lent.lentTo, lent.statusSince], ['lent', '田中さん', nov1]);
  const inUse = m.normalizeRecord('items', { status: 'inUse', statusSince: nov1 });
  assert.deepEqual([inUse.status, inUse.lentTo, inUse.statusSince], ['inUse', '', nov1]);
  assert.equal(m.normalizeRecord('items', { status: 'lost' }).status, null);
  assert.equal(m.normalizeRecord('items', { status: 'toString' }).status, null, 'only the two kinds');
  assert.equal(m.normalizeRecord('items', { status: 'LENT' }).status, null);
  assert.equal(m.normalizeRecord('items', { status: 'inUse', lentTo: 'x' }).lentTo, '', 'lentTo only while lent');
  assert.equal(m.normalizeRecord('items', { status: null, lentTo: '田中さん' }).lentTo, '');
  assert.equal(m.normalizeRecord('items', { status: null, statusSince: 5 }).statusSince, 0, 'no status → no date');
  assert.equal(m.normalizeRecord('items', { status: 'lent', statusSince: 'x' }).statusSince, 0);
  assert.equal(m.normalizeRecord('items', { status: 'lent', lentTo: 7 }).lentTo, '7');
  assert.equal(m.normalizeRecord('items', { status: 'lent', lentTo: { a: 1 } }).lentTo, '');
  // Everything else about an item is as before.
  const full = { roomId: 'r', furnitureId: 'f', cellId: 'c', name: '靴下', note: 'メモ', photo: null, sample: true, createdAt: 1, updatedAt: 2 };
  assert.deepEqual(m.normalizeRecord('items', full), { ...full, status: null, lentTo: '', statusSince: 0 });
  const marked = { ...full, status: 'lent', lentTo: '田中さん', statusSince: nov1 };
  assert.deepEqual(m.normalizeRecord('items', marked), marked, 'a valid marked record comes back unchanged');
  // Other collections do not get the fields (and keep unknown fields as they are).
  assert.equal(m.normalizeRecord('rooms', { status: 'lent' }).status, 'lent');
  assert.equal('statusSince' in m.normalizeRecord('furniture', {}), false);
  assert.equal('lentTo' in m.normalizeRecord('templates', {}), false);
});

test('itemStatus and statusLabel', () => {
  assert.equal(m.itemStatus({ status: 'inUse' }), 'inUse');
  assert.equal(m.itemStatus({ status: 'lent' }), 'lent');
  for (const status of [null, undefined, '', 'lost', 'toString', 1, {}]) {
    assert.equal(m.itemStatus({ status }), null, String(status));
    assert.equal(m.statusLabel({ status }), '', String(status));
  }
  assert.equal(m.itemStatus(null), null);
  assert.equal(m.itemStatus(undefined), null);
  assert.equal(m.statusLabel({ status: 'inUse' }), '使用中');
  assert.equal(m.statusLabel({ status: 'lent' }), '貸し出し中');
  assert.equal(m.statusLabel(null), '');
});

test('formatShortDate: month/day this year, with the year otherwise', () => {
  assert.equal(m.formatShortDate(nov1, now), '11/1');
  assert.equal(m.formatShortDate(new Date(2026, 0, 5, 12).getTime(), now), '1/5');
  assert.equal(m.formatShortDate(new Date(2025, 10, 1, 12).getTime(), now), '2025/11/1');
  assert.equal(m.formatShortDate(new Date(2027, 0, 5, 12).getTime(), now), '2027/1/5');
  assert.equal(m.formatShortDate(new Date(2026, 11, 31, 23, 59).getTime(), now), '12/31', 'local calendar day');
  assert.equal(m.formatShortDate(0, now), '');
  assert.equal(m.formatShortDate(NaN, now), '');
  assert.equal(m.formatShortDate(-5, now), '');
  assert.equal(m.formatShortDate(Infinity, now), '');
  assert.equal(m.formatShortDate('1793368800000', now), '');
  assert.equal(m.formatShortDate(null, now), '');
  const today = new Date();
  assert.equal(m.formatShortDate(today.getTime()), `${today.getMonth() + 1}/${today.getDate()}`, 'now defaults to the clock');
});

test('statusDetail and statusText', () => {
  const cases = [
    [{ status: 'inUse', statusSince: nov1 }, '11/1から', '使用中・11/1から'],
    [{ status: 'lent', lentTo: '田中さん', statusSince: nov1 }, '田中さん・11/1から', '貸し出し中・田中さん・11/1から'],
    [{ status: 'lent', lentTo: '', statusSince: nov1 }, '11/1から', '貸し出し中・11/1から'],
    [{ status: 'lent', lentTo: '田中さん', statusSince: 0 }, '田中さん', '貸し出し中・田中さん'],
    [{ status: 'lent', lentTo: '', statusSince: 0 }, '', '貸し出し中'],
    [{ status: 'inUse', statusSince: 0 }, '', '使用中'],
    [{ status: 'inUse', statusSince: new Date(2025, 10, 1, 12).getTime() }, '2025/11/1から', '使用中・2025/11/1から'],
    [{ status: null, lentTo: '田中さん', statusSince: nov1 }, '', ''],
    [{}, '', ''],
  ];
  for (const [fields, detail, text] of cases) {
    const it = item(fields);
    assert.equal(m.statusDetail(it, now), detail, JSON.stringify(fields));
    assert.equal(m.statusText(it, now), text, JSON.stringify(fields));
  }
  // Raw records too: the name is shown as typed (no さん added), without surrounding spaces; only while lent.
  assert.equal(m.statusText({ status: 'lent', lentTo: '  山田 ', statusSince: nov1 }, now), '貸し出し中・山田・11/1から');
  assert.equal(m.statusText({ status: 'inUse', lentTo: '田中さん', statusSince: nov1 }, now), '使用中・11/1から');
  assert.equal(m.statusText(null, now), '');
  assert.equal(m.statusDetail(undefined, now), '');
});

test('textLength counts characters as people see them', () => {
  assert.equal(m.textLength(''), 0);
  assert.equal(m.textLength('田中さん'), 4);
  assert.equal(m.textLength('😀'), 1);
  assert.equal(m.textLength('👨‍👩‍👧'), 1);
  assert.equal(m.textLength('🇯🇵'), 1);
  assert.equal(m.textLength('か\u3099'), 1); // が written as か + a combining mark
  assert.equal(m.textLength(null), 0);
  assert.equal(m.textLength(12), 2);
  assert.equal(m.textStart('あいうえお', 3), 'あいう');
  assert.equal(m.textStart('😀👨‍👩‍👧🇯🇵x', 2), '😀👨‍👩‍👧');
  assert.equal(m.textStart('ab', 5), 'ab');
});

test('validateItem counts characters as people see them', () => {
  assert.deepEqual(m.validateItem({ name: `${'あ'.repeat(59)}😀`, note: `${'い'.repeat(199)}📦` }), []);
  assert.deepEqual(m.validateItem({ name: '😀'.repeat(61) }), ['名前は60文字以内にしてください']);
  assert.deepEqual(m.validateItem({ name: 'a', note: '📦'.repeat(201) }), ['メモは200文字以内にしてください']);
});

test('validateStatus: kinds, lender name length, lent day', () => {
  const ok = (v) => assert.deepEqual(m.validateStatus(v, now), [], JSON.stringify(v));
  ok({ status: null });
  ok({});
  ok({ status: 'inUse', since: null });
  ok({ status: 'inUse' });
  ok({ status: 'inUse', since: now });
  ok({ status: 'lent', lentTo: '田中さん', since: nov1 });
  ok({ status: 'lent', since: nov1 });
  ok({ status: 'lent', lentTo: `  ${'あ'.repeat(30)}  `, since: nov1 });
  ok({ status: 'lent', since: new Date(2026, 10, 1, 23, 59).getTime() });
  ok({ status: 'lent', since: new Date(2026, 10, 1, 23, 59, 59, 999).getTime() });
  ok({ status: 'lent', since: new Date(2020, 0, 1, 12).getTime() });
  assert.deepEqual(m.validateStatus(), []);
  assert.deepEqual(m.validateStatus({ status: 'lost' }, now), ['状態が正しくありません']);
  assert.deepEqual(m.validateStatus({ status: '' }, now), ['状態が正しくありません']);
  assert.deepEqual(m.validateStatus({ status: 'lent', lentTo: 'あ'.repeat(31), since: nov1 }, now),
    ['相手の名前は30文字以内にしてください']);
  // Characters as people count them: an emoji (two UTF-16 units, or several joined) is one.
  ok({ status: 'lent', lentTo: `${'あ'.repeat(29)}😀`, since: nov1 });
  ok({ status: 'lent', lentTo: `${'あ'.repeat(28)}👨‍👩‍👧🇯🇵`, since: nov1 });
  ok({ status: 'lent', lentTo: '😀'.repeat(30), since: nov1 });
  assert.deepEqual(m.validateStatus({ status: 'lent', lentTo: '😀'.repeat(31), since: nov1 }, now), ['相手の名前は30文字以内にしてください']);
  for (const since of [null, undefined, 0, -1, NaN, Infinity, '2026-11-01', String(nov1)]) {
    assert.deepEqual(m.validateStatus({ status: 'lent', since }, now), ['貸した日を入力してください'], String(since));
  }
  assert.deepEqual(m.validateStatus({ status: 'lent', since: new Date(2026, 10, 2, 0, 30).getTime() }, now),
    ['貸した日は今日までの日付にしてください']);
  assert.deepEqual(m.validateStatus({ status: 'lent', since: new Date(2026, 10, 2).getTime() }, now),
    ['貸した日は今日までの日付にしてください'], 'tomorrow begins at midnight');
  // Every failing rule, first failing first.
  assert.deepEqual(m.validateStatus({ status: 'lent', lentTo: 'x'.repeat(40), since: null }, now),
    ['相手の名前は30文字以内にしてください', '貸した日を入力してください']);
  assert.deepEqual(m.validateStatus({ status: 'gone', lentTo: 'x'.repeat(40) }, now),
    ['状態が正しくありません', '相手の名前は30文字以内にしてください']);
  // The default "now" is the clock: a day later than today is refused, today is fine.
  assert.deepEqual(m.validateStatus({ status: 'lent', since: Date.now() + 2 * 86400000 }), ['貸した日は今日までの日付にしてください']);
  assert.deepEqual(m.validateStatus({ status: 'lent', since: Date.now() }), []);
});

test('outItems: marked things, oldest mark first, unknown dates last, then by name', () => {
  const list = m.deepFreeze([
    { id: 'a', name: 'しまってある物', status: null, statusSince: 0 },
    { id: 'b', name: '傘', status: 'inUse', statusSince: 300 },
    { id: 'c', name: '本', status: 'lent', lentTo: '田中さん', statusSince: 100 },
    { id: 'd', name: '電卓', status: 'inUse', statusSince: 0 },
    { id: 'e', name: 'カメラ', status: 'lent', lentTo: '', statusSince: 200 },
    { id: 'f', name: '旧形式の物' },
    { id: 'g', name: '変な状態', status: 'lost', statusSince: 50 },
  ]);
  const before = JSON.stringify(list);
  assert.deepEqual(m.outItems(list).map((i) => i.id), ['c', 'e', 'b', 'd']);
  assert.equal(JSON.stringify(list), before, 'input not mutated');
  const ties = [
    { id: '1', name: 'い', status: 'inUse', statusSince: 100 },
    { id: '2', name: 'あ', status: 'lent', statusSince: 100 },
    { id: '3', name: 'え', status: 'inUse', statusSince: 0 },
    { id: '4', name: 'う', status: 'lent', statusSince: 0 },
    { id: '5', name: 'お', status: 'lent', statusSince: 'x' },
  ];
  assert.deepEqual(m.outItems(ties).map((i) => i.name), ['あ', 'い', 'う', 'え', 'お']);
  assert.deepEqual(m.outItems([]), []);
  assert.deepEqual(m.outItems(null), []);
  assert.deepEqual(m.outItems([null, undefined, { id: 'x', status: 'inUse', statusSince: 1 }]).map((i) => i.id), ['x']);
});

test('searchItems: marks are found by their words and by the lender', () => {
  const items = withIds(sample.items).map((it) => {
    if (it.id === 'i-009') return item({ ...it, status: 'lent', lentTo: '田中さん', statusSince: nov1 }); // Tシャツ (タンス)
    if (it.id === 'i-020') return item({ ...it, status: 'lent', statusSince: nov1 });                   // 乾電池（単3）(デスク)
    if (it.id === 'i-017') return item({ ...it, status: 'inUse', statusSince: nov1 });                  // ハサミ (デスク)
    return item(it);
  });
  items.push(item({ id: 'i-note', name: '田中のノート', furnitureId: 'f-bookshelf', cellId: 'bs1' }));
  items.push({ id: 'i-raw', name: '電卓', status: 'inUse', lentTo: '田中さん', statusSince: nov1 }); // not normalised
  const names = (q) => m.searchItems(items, byId, q).map((r) => r.item.name);
  const scores = (q) => Object.fromEntries(m.searchItems(items, byId, q).map((r) => [r.item.name, r.score]));

  const lent = ['Tシャツ', '乾電池（単3）'];
  for (const q of ['貸し出し中', '貸出', 'かしだし', 'カシダシ', '貸出中', '貸出し中', '貸し出し', 'かしだしちゅう']) {
    assert.deepEqual(new Set(names(q)), new Set(lent), q);
  }
  assert.deepEqual(scores('貸し出し中'), { Tシャツ: 20, '乾電池（単3）': 20 });
  const inUse = ['ハサミ', '電卓'];
  for (const q of ['使用中', '使用', 'しようちゅう', 'シヨウチュウ']) assert.deepEqual(new Set(names(q)), new Set(inUse), q);
  assert.equal(names('使用中').includes('Tシャツ'), false, 'a lent thing is not 使用中');
  assert.equal(names('貸し出し中').includes('ハサミ'), false, 'a thing in use is not 貸し出し中');

  // The lender: contained 50, the whole name 55; a name hit still ranks first.
  assert.deepEqual(names('田中'), ['田中のノート', 'Tシャツ']);
  assert.equal(scores('田中').Tシャツ, 50);
  assert.ok(scores('田中')['田中のノート'] >= 60);
  assert.deepEqual(scores('田中さん'), { Tシャツ: 55 });
  assert.deepEqual(names('タナカ'), [], 'kanji and kana are different words');
  assert.equal(names('田中').includes('電卓'), false, 'the lender of a thing that is not lent does not count');

  // Every word must match, marks included.
  assert.deepEqual(names('貸し出し中 タンス'), ['Tシャツ']);
  assert.equal(scores('貸し出し中 タンス').Tシャツ, 60);
  assert.deepEqual(names('使用中 デスク'), ['ハサミ']);
  assert.deepEqual(names('貸し出し中 はさみ'), []);

  // Things without a mark are not found by mark words; ordinary searches are as before.
  assert.deepEqual(names('はさみ'), ['ハサミ']);
  assert.deepEqual(names('tシャツ'), ['Tシャツ']);
  assert.equal(scores('はさみ').ハサミ, 100);
  const plain = withIds(sample.items).map(item);
  assert.deepEqual(m.searchItems(plain, byId, '貸し出し中'), []);
  assert.deepEqual(m.searchItems(plain, byId, '使用中'), []);
});
