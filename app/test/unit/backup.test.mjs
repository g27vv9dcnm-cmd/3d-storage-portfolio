// CSV export (物の一覧) and the backup format: file names, cells, rows, manifest + photos, parse, restore plan.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as m from '../../js/model.js';
import * as b from '../../js/backup.js';
import { createZip } from '../../js/zip.js';
import { buildZip } from './zip-fixture.mjs';

const SAMPLE = JSON.parse(readFileSync(new URL('../fixtures/sample.json', import.meta.url), 'utf8'));
const T = 1793368800000;
const now = new Date(2026, 10, 1, 9, 30).getTime();
const nov1 = new Date(2026, 10, 1, 12).getTime();
const oct20 = new Date(2026, 9, 20, 8, 15).getTime();
const PHOTO_ID = '0123456789abcdef0123456789abcdef';
const PNG_ID = 'fedcba9876543210fedcba9876543210';
const PNG = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0));
const JPEG = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 0xff, 0xd9]);
const utf8 = (s) => new TextEncoder().encode(s);
const pad = (n) => String(n).padStart(2, '0');
const ymd = (ms) => { const d = new Date(ms); return `${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())}`; };
const isCode = (code) => (e) => {
  assert.equal(e?.code, code, `expected ${code}, got ${JSON.stringify(e)} ${e?.stack ?? ''}`);
  assert.equal(typeof e.message, 'string');
  return true;
};

// The sample room as the store delivers it (normalised, frozen, sorted), plus: a 小物ケース resting on the タンス
// (test/browser.mjs sampleWithCase), a lent and an in-use thing, a photo, a name and memo Excel would trip over, an
// orphan whose piece is gone, one whose cell is gone, one in a void cell, a second room without a name, a thing of a
// deleted room and
// マイ家具 template.
function seed() {
  const s = structuredClone(SAMPLE);
  s.furniture['f-case'] = {
    roomId: 'sample-room', type: 'custom', name: '小物ケース', x: 60, z: -105, rotation: 0, width: 30, depth: 25, height: 20,
    restsOn: 'f-chest',
    layout: { rows: [{ h: 1, cells: [{ id: 'cs1', kind: 'drawer', w: 1 }] }, { h: 1, cells: [{ id: 'cs2', kind: 'drawer', w: 1 }] }] },
    color: '#f2f1ec', sample: true, createdAt: T + 1000, updatedAt: T + 1000,
  };
  s.items['i-case-1'] = { roomId: 'sample-room', furnitureId: 'f-case', cellId: 'cs1', name: 'ボタン電池', note: '', photo: null, sample: true, createdAt: T + 2000, updatedAt: T + 2000 };
  s.items['i-case-2'] = { roomId: 'sample-room', furnitureId: 'f-case', cellId: 'cs2', name: '予備の鍵', note: '', photo: null, sample: true, createdAt: T + 3000, updatedAt: T + 3000 };
  Object.assign(s.items['i-010'], { status: 'lent', lentTo: '田中さん', statusSince: nov1 });  // セーター
  Object.assign(s.items['i-017'], { status: 'inUse', statusSince: oct20 });                   // ハサミ
  s.items['i-001'].photo = PHOTO_ID;                                                          // アルバム
  s.items['i-tricky'] = { roomId: 'sample-room', furnitureId: 'f-colorbox', cellId: 'cb1', name: '=SUM(A1)', note: 'a,b "c"\n2行目', photo: null, createdAt: T + 9000000, updatedAt: T + 9000000 };
  s.items['i-gone'] = { roomId: 'sample-room', furnitureId: 'f-gone', cellId: 'x1', name: '迷子の鍵', note: '', photo: null, createdAt: T + 9100000, updatedAt: T + 9100000 };
  s.items['i-nocell'] = { roomId: 'sample-room', furnitureId: 'f-chest', cellId: 'zzz', name: '手袋', note: '', photo: null, createdAt: T + 9200000, updatedAt: T + 9200000 };
  s.items['i-void'] = { roomId: 'sample-room', furnitureId: 'f-desk', cellId: 'dkv1', name: '足元の箱', note: '', photo: null, createdAt: T + 9250000, updatedAt: T + 9250000 };
  s.rooms['room-2'] = { name: '  ', width: 300, depth: 250, height: 240, floor: 'tatami', wall: '#e6e3dc', order: 1, createdAt: T + 1000, updatedAt: T + 1000 };
  s.furniture['f-r2'] = {
    roomId: 'room-2', type: 'colorbox', name: 'ラック', x: 0, z: 0, rotation: 0, width: 42, depth: 29, height: 88, color: '#ffffff',
    layout: { rows: ['r2a', 'r2b', 'r2c'].map((id) => ({ h: 1, cells: [{ id, kind: 'shelf', w: 1 }] })) },
    createdAt: T + 2000, updatedAt: T + 2000,
  };
  s.items['i-r2'] = { roomId: 'room-2', furnitureId: 'f-r2', cellId: 'r2b', name: '工具箱', note: '', photo: null, createdAt: T + 9300000, updatedAt: T + 9300000 };
  s.items['i-lost'] = { roomId: 'r-deleted', furnitureId: null, cellId: null, name: '古い部屋の箱', note: '', photo: null };
  s.templates = {
    't-1': { name: 'マイ本棚', type: 'bookshelf', width: 80, depth: 30, height: 180, color: '#8b5e3c', layout: { rows: [{ h: 1, cells: [{ id: 'm1', kind: 'shelf', w: 1 }] }] }, createdAt: T + 3000, updatedAt: T + 3000 },
  };
  return s;
}

const byCreated = (a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0) || String(a.id).localeCompare(String(b.id));
function snapshot(s) {
  const list = (c) => Object.entries(s[c] ?? {}).map(([id, v]) => m.deepFreeze({ ...m.normalizeRecord(c, v), id }));
  return {
    rooms: m.sortRooms(list('rooms')),
    furniture: list('furniture').sort(byCreated),
    items: list('items').sort(byCreated),
    templates: list('templates').sort(byCreated),
  };
}
const withoutId = (list) => Object.fromEntries(list.map(({ id, ...rest }) => [id, JSON.parse(JSON.stringify(rest))]));

// RFC 4180 records (CRLF between records, quotes around fields that need them); a bare LF outside quotes fails.
function parseCsv(text) {
  const records = [];
  let fields = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') {
      assert.equal(field, '', 'a quote only opens a field');
      quoted = true;
    } else if (ch === ',') {
      fields.push(field);
      field = '';
    } else if (ch === '\r' && text[i + 1] === '\n') {
      fields.push(field);
      records.push(fields);
      fields = [];
      field = '';
      i++;
    } else {
      assert.ok(ch !== '\n' && ch !== '\r', `a line break outside quotes at ${i}`);
      field += ch;
    }
  }
  assert.equal(quoted, false, 'quotes are closed');
  assert.deepEqual([field, fields], ['', []], 'the last record ends with CRLF');
  return records;
}

test('dateStamp and file names use the local date', () => {
  const late = new Date(2026, 10, 1, 23, 59).getTime();
  assert.equal(b.dateStamp(late), '2026-11-01');
  assert.equal(b.dateStamp(new Date(2026, 0, 5, 0, 0).getTime()), '2026-01-05');
  assert.equal(b.csvFileName(late), 'しまいどころ_物の一覧_2026-11-01.csv');
  assert.equal(b.backupFileName(late), 'しまいどころ_バックアップ_2026-11-01.zip');
  const d = new Date();
  assert.equal(b.dateStamp(), `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`);
  assert.deepEqual([b.BACKUP_APP, b.BACKUP_KIND, b.BACKUP_VERSION], ['shimaidokoro', 'backup', 1]);
});

test('csvCell: quoting and the formula guard', () => {
  const cases = [
    ['abc', 'abc'], ['a,b', '"a,b"'], ['say "hi"', '"say ""hi"""'], ['1行目\n2行目', '"1行目\n2行目"'],
    ['1行目\r\n2行目', '"1行目\r\n2行目"'], ['=SUM(A1)', "'=SUM(A1)"], ['+α', "'+α"], ['-5度', "'-5度"], ['@x', "'@x"],
    ['=a,b', `"'=a,b"`], ['\tタブ', "'\tタブ"], ['\r行', `"'\r行"`], [null, ''], [undefined, ''], [12, '12'], ['', ''],
    ['＝全角', '＝全角'], ['a=b', 'a=b'], ['日本語', '日本語'], ['"', '""""'],
  ];
  for (const [value, cell] of cases) assert.equal(b.csvCell(value), cell, JSON.stringify(value));
});

test('itemsCsv: BOM, header, CRLF, one row per thing of every room, in place order', () => {
  const snap = snapshot(seed());
  const csv = b.itemsCsv(snap, { now });
  assert.ok(csv.startsWith('\uFEFF名前,部屋,家具,場所（段）,メモ,状態,貸した相手,日付,写真の有無,登録日\r\n'));
  assert.ok(csv.endsWith('\r\n'));
  const records = parseCsv(csv.slice(1));
  assert.equal(records.length, 1 + snap.items.length, 'a header and every thing');
  for (const r of records) assert.equal(r.length, 10);
  const lines = csv.slice(1).split('\r\n');
  const row = (name) => lines.find((l) => l.startsWith(`${name},`));
  const created = (id) => ymd(snap.items.find((i) => i.id === id).createdAt);

  assert.equal(row('Tシャツ'), `Tシャツ,サンプルの部屋,タンス,2段目,,しまってある,,,なし,${created('i-009')}`);
  assert.equal(row('セーター'), `セーター,サンプルの部屋,タンス,3段目,,貸し出し中,田中さん,2026/11/01,なし,${created('i-010')}`);
  assert.equal(row('ハサミ'), `ハサミ,サンプルの部屋,デスク,センター引き出し,,使用中,,2026/10/20,なし,${created('i-017')}`);
  assert.equal(row('アルバム'), `アルバム,サンプルの部屋,本棚,1段目,卒業アルバムと旅行の写真,しまってある,,,あり,${created('i-001')}`);
  assert.equal(row('ボタン電池'), `ボタン電池,サンプルの部屋,小物ケース（タンスの上）,1段目,,しまってある,,,なし,${created('i-case-1')}`);
  assert.ok(csv.includes(`'=SUM(A1),サンプルの部屋,カラーボックス,1段目,"a,b ""c""\n2行目",しまってある,,,なし,${created('i-tricky')}\r\n`));
  assert.equal(row('迷子の鍵'), `迷子の鍵,サンプルの部屋,,場所が未設定,,しまってある,,,なし,${created('i-gone')}`);
  assert.equal(row('手袋'), `手袋,サンプルの部屋,タンス,場所が未設定,,しまってある,,,なし,${created('i-nocell')}`);
  assert.equal(row('足元の箱'), `足元の箱,サンプルの部屋,デスク,場所が未設定,,しまってある,,,なし,${created('i-void')}`, 'a void cell is no place');
  assert.equal(row('工具箱'), `工具箱,名前のない部屋,ラック,2段目,,しまってある,,,なし,${created('i-r2')}`);
  assert.equal(row('古い部屋の箱'), '古い部屋の箱,,,場所が未設定,,しまってある,,,なし,', 'no room, no piece, no date');
  assert.equal(records.find((r) => r[0] === "'=SUM(A1)")[4], 'a,b "c"\n2行目', 'the memo is one field with its line break');

  // Rooms in order; in a room by piece (each support followed by what rests on it), cell, registration, name;
  // the room's orphans after its placed things; things of no known room last.
  assert.deepEqual(records.slice(1).map((r) => r[0]), [
    '夏用の掛け布団', '旅行用ポーチ',                                                   // ベッド
    'アルバム', '漫画 1〜40巻', '文庫本', '国語辞典', '家電の取扱説明書', 'ゲーム機の箱', // 本棚
    '靴下', 'ハンカチ', 'Tシャツ', 'セーター', '冬用パジャマ',                          // タンス
    'ボタン電池', '予備の鍵',                                                           // 小物ケース（タンスの上）
    '扇風機', 'ひな人形', '来客用の布団', '掃除機', '加湿器',                            // 押し入れ
    '救急箱', "'=SUM(A1)", '爪切り', '延長コード',                                      // カラーボックス
    'ハサミ', '定規', '充電ケーブル', '乾電池（単3）', '印鑑', '家電の保証書',          // デスク
    '迷子の鍵', '手袋', '足元の箱',                                                     // サンプルの部屋: 場所が未設定
    '工具箱',                                                                           // 名前のない部屋
    '古い部屋の箱',                                                                     // no known room
  ]);
  // Same name and place: registration order, then the name.
  const twins = snapshot({
    rooms: { r: { name: '部屋', order: 0 } },
    furniture: { f: { roomId: 'r', name: '棚', type: 'custom', layout: { rows: [{ h: 1, cells: [{ id: 'c', kind: 'shelf', w: 1 }] }] } } },
    items: {
      a: { roomId: 'r', furnitureId: 'f', cellId: 'c', name: 'い', createdAt: 5 },
      b: { roomId: 'r', furnitureId: 'f', cellId: 'c', name: 'あ', createdAt: 5 },
      c: { roomId: 'r', furnitureId: 'f', cellId: 'c', name: 'う', createdAt: 1 },
    },
  });
  assert.deepEqual(parseCsv(b.itemsCsv(twins).slice(1)).slice(1).map((r) => r[0]), ['う', 'あ', 'い']);
  // Records as they may come (not normalised): the status decides what the mark columns say.
  const raw = (id, patch) => ({ ...snap.items.find((i) => i.id === id), ...patch });
  const marks = parseCsv(b.itemsCsv({ ...snap, items: [
    raw('i-017', { lentTo: '残った名前' }),
    raw('i-009', { status: 'broken', lentTo: '誰か', statusSince: nov1 }),
    raw('i-010', { statusSince: 0 }),
  ] }).slice(1)).slice(1).map((r) => r.slice(5, 8));
  assert.deepEqual(marks, [['しまってある', '', ''], ['貸し出し中', '田中さん', ''], ['使用中', '', '2026/10/20']]);
  // Nothing at all: just the header.
  assert.equal(b.itemsCsv({ rooms: [], furniture: [], items: [] }), '\uFEFF名前,部屋,家具,場所（段）,メモ,状態,貸した相手,日付,写真の有無,登録日\r\n');
  assert.equal(b.itemsCsv({}), b.itemsCsv({ rooms: [], furniture: [], items: [] }));
});

test('photoPath: the extension from the MIME type', () => {
  assert.equal(b.photoPath('abc', 'image/jpeg'), 'photos/abc.jpg');
  assert.equal(b.photoPath('abc', 'image/png'), 'photos/abc.png');
  assert.equal(b.photoPath('abc', 'image/webp'), 'photos/abc.webp');
  assert.equal(b.photoPath('abc', 'image/gif'), 'photos/abc.gif');
  assert.equal(b.photoPath('abc', 'IMAGE/PNG'), 'photos/abc.png');
  assert.equal(b.photoPath('abc', 'image/png; charset=binary'), 'photos/abc.png');
  for (const type of ['image/heic', '', undefined, null, 'application/octet-stream']) assert.equal(b.photoPath('abc', type), 'photos/abc.jpg');
});

function backupOf(snap, photos = new Map([[PHOTO_ID, new Blob([JPEG], { type: 'image/jpeg' })], [PNG_ID, new Blob([PNG], { type: 'image/png' })]])) {
  return b.buildBackup(snap, { createdAt: now, photos });
}

test('buildBackup: manifest with every record (without its id) and the photos as files', async () => {
  const snap = snapshot(seed());
  const jpeg = new Blob([JPEG], { type: 'image/jpeg' });
  const png = new Blob([PNG], { type: 'image/png' });
  const { manifest, entries } = b.buildBackup(snap, { createdAt: now, photos: new Map([[PHOTO_ID, jpeg], [PNG_ID, png], ['broken', null], ['empty', new Blob([])], ['../up', jpeg], ['bytes', JPEG]]) });
  assert.equal(manifest.app, 'shimaidokoro');
  assert.equal(manifest.kind, 'backup');
  assert.equal(manifest.version, 1);
  assert.equal(manifest.createdAt, now);
  assert.deepEqual(manifest.counts, { rooms: 2, furniture: 8, items: snap.items.length, templates: 1, photos: 2 });
  assert.deepEqual(manifest.rooms, withoutId(snap.rooms));
  assert.deepEqual(manifest.furniture, withoutId(snap.furniture));
  assert.deepEqual(manifest.items, withoutId(snap.items));
  assert.deepEqual(manifest.templates, withoutId(snap.templates));
  assert.equal(manifest.items['i-001'].photo, PHOTO_ID);
  assert.equal(manifest.items['i-010'].status, 'lent');
  assert.equal('id' in manifest.items['i-001'], false);
  assert.deepEqual(manifest.photos, { [PHOTO_ID]: `photos/${PHOTO_ID}.jpg`, [PNG_ID]: `photos/${PNG_ID}.png` });
  assert.deepEqual(entries.map((e) => e.name), ['backup.json', `photos/${PHOTO_ID}.jpg`, `photos/${PNG_ID}.png`]);
  assert.equal(new TextDecoder().decode(entries[0].data), JSON.stringify(manifest, null, 2));
  assert.equal(entries[1].data, jpeg, 'the photo Blob goes in as it is');
  assert.equal(entries[2].data, png);
  // Without photos or templates.
  const bare = b.buildBackup({ rooms: snap.rooms, furniture: snap.furniture, items: snap.items }, { createdAt: now });
  assert.deepEqual(bare.manifest.counts, { rooms: 2, furniture: 8, items: snap.items.length, templates: 0, photos: 0 });
  assert.deepEqual(bare.manifest.templates, {});
  assert.deepEqual(bare.manifest.photos, {});
  assert.deepEqual(bare.entries.map((e) => e.name), ['backup.json']);
});

test('parseBackup round-trips a backup, photos included', async () => {
  const snap = snapshot(seed());
  const { manifest, entries } = backupOf(snap);
  const zip = await createZip(entries, { date: new Date(now) });
  for (const input of [zip, await zip.arrayBuffer(), new Uint8Array(await zip.arrayBuffer())]) {
    const parsed = await b.parseBackup(input);
    assert.deepEqual(parsed.manifest, manifest);
    assert.ok(parsed.photos instanceof Map);
    assert.deepEqual([...parsed.photos.keys()].sort(), [PHOTO_ID, PNG_ID].sort());
    const jpeg = parsed.photos.get(PHOTO_ID);
    assert.equal(jpeg.type, 'image/jpeg');
    assert.deepEqual(new Uint8Array(await jpeg.arrayBuffer()), JPEG);
    assert.equal(parsed.photos.get(PNG_ID).type, 'image/png');
    assert.deepEqual(new Uint8Array(await parsed.photos.get(PNG_ID).arrayBuffer()), PNG);
  }
});

test('parseBackup reads a backup zipped again by hand (a top folder, deflate, data descriptors, __MACOSX/)', async () => {
  const snap = snapshot(seed());
  const { manifest } = backupOf(snap);
  const json = utf8(JSON.stringify(manifest, null, 2));
  const dir = 'しまいどころ_バックアップ_2026-11-01/';
  for (const flags of [0x0800, 0]) {
    const zip = buildZip([
      { name: dir, data: new Uint8Array(0), flags },
      { name: `${dir}backup.json`, data: json, method: 8, descriptor: true, flags },
      { name: `${dir}photos/`, data: new Uint8Array(0), flags },
      { name: `${dir}photos/${PHOTO_ID}.jpg`, data: JPEG, method: 8, descriptor: true, flags },
      { name: `${dir}photos/${PNG_ID}.png`, data: PNG, method: 0, flags },
      { name: '__MACOSX/', data: new Uint8Array(0), flags },
      { name: `__MACOSX/${dir}._backup.json`, data: utf8('mac resource fork'), flags },
      { name: `__MACOSX/${dir}photos/._${PHOTO_ID}.jpg`, data: utf8('mac resource fork'), flags },
      { name: `${dir}.DS_Store`, data: utf8('finder'), flags },
    ]);
    const parsed = await b.parseBackup(zip);
    assert.deepEqual(parsed.manifest, manifest, `flags ${flags}`);
    assert.deepEqual(new Uint8Array(await parsed.photos.get(PHOTO_ID).arrayBuffer()), JPEG);
    assert.equal(parsed.photos.get(PNG_ID).type, 'image/png');
  }
  // Zipped again by Explorer on Japanese Windows after renaming the folder 「予備のバックアップ」: CP932 names, no
  // UTF-8 flag (予 is 0x97 0x5C there).
  const yobi = [0x97, 0x5c, 0x94, 0xf5, 0x82, 0xcc, 0x83, 0x6f, 0x83, 0x62, 0x83, 0x4e, 0x83, 0x41, 0x83, 0x62, 0x83, 0x76, 0x2f];
  const cp932 = (path) => Uint8Array.from([...yobi, ...utf8(path)]);
  const windows = buildZip([
    { nameBytes: cp932(''), data: new Uint8Array(0), flags: 0 },
    { nameBytes: cp932('backup.json'), data: json, method: 8, flags: 0 },
    { nameBytes: cp932(`photos/${PHOTO_ID}.jpg`), data: JPEG, method: 8, flags: 0 },
    { nameBytes: cp932(`photos/${PNG_ID}.png`), data: PNG, method: 8, flags: 0 },
  ]);
  const fromWindows = await b.parseBackup(windows);
  assert.deepEqual(fromWindows.manifest, manifest, 'a folder name with a 0x5C trail byte');
  assert.deepEqual(new Uint8Array(await fromWindows.photos.get(PHOTO_ID).arrayBuffer()), JPEG);
  // backup.json at the root wins over one in a folder.
  const both = await createZip([
    { name: 'backup.json', data: json },
    { name: 'old/backup.json', data: utf8('{}') },
  ]);
  assert.deepEqual((await b.parseBackup(both)).manifest.counts.photos, 0, 'the root one, whose photos are not in this ZIP');
});

test('parseBackup: missing or empty photos are left out, counts come from what is there', async () => {
  const snap = snapshot(seed());
  const { manifest } = backupOf(snap);
  const zip = await createZip([
    { name: 'backup.json', data: JSON.stringify({ ...manifest, counts: { rooms: 99 }, templates: undefined }) },
    { name: `photos/${PNG_ID}.png`, data: new Uint8Array(0) },
  ]);
  const parsed = await b.parseBackup(zip);
  assert.equal(parsed.photos.size, 0);
  assert.deepEqual(parsed.manifest.templates, {}, 'a backup without templates has none');
  assert.deepEqual(parsed.manifest.counts, { rooms: 2, furniture: 8, items: snap.items.length, templates: 0, photos: 0 });
  assert.deepEqual(parsed.manifest.items, manifest.items, 'the records are all there');
  // A photo whose file has no known extension is still a Blob (the type is left to the upload).
  const odd = await createZip([
    { name: 'backup.json', data: JSON.stringify({ ...manifest, photos: { [PHOTO_ID]: `photos/${PHOTO_ID}.heic`, bad: 5 } }) },
    { name: `photos/${PHOTO_ID}.heic`, data: JPEG },
  ]);
  const oddParsed = await b.parseBackup(odd);
  assert.deepEqual([...oddParsed.photos.keys()], [PHOTO_ID]);
  assert.equal(oddParsed.photos.get(PHOTO_ID).type, '');
  assert.deepEqual(oddParsed.manifest.photos, { [PHOTO_ID]: `photos/${PHOTO_ID}.heic` });
});

test('parseBackup refuses anything that is not a しまいどころ backup', async () => {
  const snap = snapshot(seed());
  const { manifest } = backupOf(snap, new Map());
  const zipWith = (json, extra = []) => createZip([{ name: 'backup.json', data: typeof json === 'string' ? json : JSON.stringify(json) }, ...extra]);
  const notBackup = isCode('not_backup');
  for (const input of [PNG, new Blob([PNG], { type: 'image/png' }), utf8(JSON.stringify(manifest)), new Uint8Array(0), 'backup', null]) {
    await assert.rejects(b.parseBackup(input), notBackup);
  }
  await assert.rejects(b.parseBackup(await createZip([{ name: 'other.json', data: '{}' }])), notBackup, 'no backup.json');
  await assert.rejects(b.parseBackup(await createZip([{ name: 'a/b/backup.json', data: JSON.stringify(manifest) }])), notBackup, 'too deep');
  await assert.rejects(b.parseBackup(await createZip([
    { name: 'one/backup.json', data: JSON.stringify(manifest) },
    { name: 'two/backup.json', data: JSON.stringify(manifest) },
  ])), notBackup, 'two backups in different folders');
  const broken = [
    '{not json', '', 'null', '[]', '"backup"', '42',
    { ...manifest, app: 'other' }, { ...manifest, app: undefined }, { ...manifest, kind: 'export' },
    { ...manifest, version: '1' }, { ...manifest, version: 0 }, { ...manifest, version: 1.5 }, { ...manifest, version: -1 },
    { ...manifest, version: undefined },
    { ...manifest, createdAt: undefined }, { ...manifest, createdAt: 0 }, { ...manifest, createdAt: 'yesterday' },
    { ...manifest, items: [] }, { ...manifest, rooms: undefined }, { ...manifest, furniture: null }, { ...manifest, templates: [] },
    { ...manifest, items: { ...manifest.items, 'a/b': manifest.items['i-001'] } },
    { ...manifest, rooms: { ...manifest.rooms, '.': manifest.rooms['sample-room'] } },
    { ...manifest, furniture: { ...manifest.furniture, '..': manifest.furniture['f-bed'] } },
    { ...manifest, templates: { ['x'.repeat(201)]: manifest.templates['t-1'] } },
    { ...manifest, items: { ...manifest.items, '': manifest.items['i-001'] } },
    { ...manifest, items: { ...manifest.items, 'i-num': 5 } },
    { ...manifest, rooms: { ...manifest.rooms, 'r-null': null } },
  ];
  for (const json of broken) await assert.rejects(b.parseBackup(await zipWith(json)), notBackup, JSON.stringify(json).slice(0, 80));
  // A newer version is told apart (whatever else it holds), and so is a file over the limits.
  await assert.rejects(b.parseBackup(await zipWith({ ...manifest, version: 2 })), isCode('too_new'));
  await assert.rejects(b.parseBackup(await zipWith({ app: 'shimaidokoro', kind: 'backup', version: 3, items: [] })), isCode('too_new'));
  const huge = buildZip([
    { name: 'backup.json', data: utf8(JSON.stringify(manifest)) },
    { name: `photos/${PHOTO_ID}.jpg`, data: JPEG, method: 8, size: 65 * 1024 * 1024 },
  ]);
  await assert.rejects(b.parseBackup(huge), isCode('too_large'));
  // Valid ids of every kind the db allows.
  const ids = { ...manifest, items: { 'A-z_0.9~:@+': manifest.items['i-001'] } };
  assert.ok((await b.parseBackup(await zipWith(ids))).manifest.items['A-z_0.9~:@+']);
});

test('planRestore: what differs from now becomes a step, in rooms → furniture → templates → items order', () => {
  const snap = snapshot(seed());
  const { manifest } = backupOf(snap, new Map());
  const total = snap.rooms.length + snap.furniture.length + snap.items.length + snap.templates.length;

  assert.deepEqual(b.planRestore(manifest, snap), { steps: [], unchanged: total, total }, 'nothing changed');

  // After the backup: an item renamed, an item deleted, a piece moved, a room deleted, a template deleted, a new item.
  const later = {
    rooms: snap.rooms.filter((r) => r.id !== 'room-2'),
    furniture: snap.furniture.map((f) => (f.id === 'f-bed' ? { ...f, x: f.x + 10, updatedAt: f.updatedAt + 5 } : f)),
    items: [
      ...snap.items.filter((i) => i.id !== 'i-003').map((i) => (i.id === 'i-009' ? { ...i, name: 'Tシャツ（白）', updatedAt: i.updatedAt + 5 } : i)),
      { ...m.normalizeRecord('items', { roomId: 'sample-room', furnitureId: 'f-chest', cellId: 'ch2', name: '新しい物', createdAt: now, updatedAt: now }), id: 'i-new' },
    ],
    templates: [],
  };
  const plan = b.planRestore(manifest, later);
  assert.deepEqual(plan.steps.map((s) => `${s.collection}/${s.id}`),
    ['rooms/room-2', 'furniture/f-bed', 'templates/t-1', 'items/i-003', 'items/i-009']);
  for (const s of plan.steps) {
    assert.deepEqual(s.body, m.normalizeRecord(s.collection, manifest[s.collection][s.id]), `${s.collection}/${s.id}`);
    assert.equal('id' in s.body, false);
  }
  assert.equal(plan.steps[1].body.x, snap.furniture.find((f) => f.id === 'f-bed').x, 'back where it was');
  assert.equal(plan.total, total);
  assert.equal(plan.unchanged, total - 5);

  // Key order (at any depth) and an older record without the newer fields are not changes.
  const reorder = (v) => (Array.isArray(v) ? v.map(reorder)
    : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).reverse().map((k) => [k, reorder(v[k])])) : v);
  const shuffled = Object.fromEntries(Object.entries(snap).map(([c, list]) => [c, list.map(reorder)]));
  assert.deepEqual(b.planRestore(manifest, shuffled).steps, []);
  const older = { ...snap, items: snap.items.map((i) => {
    if (i.status) return i;
    const { status, lentTo, statusSince, ...rest } = i;
    return rest;
  }) };
  assert.deepEqual(b.planRestore(manifest, older).steps, []);

  // Into an empty app: everything, a piece resting on another after the pieces it can rest on.
  const caseFirst = { ...manifest, furniture: { 'f-case': manifest.furniture['f-case'], ...manifest.furniture } };
  const all = b.planRestore(caseFirst, { rooms: [], furniture: [], items: [], templates: [] });
  assert.equal(all.steps.length, total);
  assert.equal(all.unchanged, 0);
  const order = all.steps.map((s) => s.collection);
  assert.deepEqual([...new Set(order)], ['rooms', 'furniture', 'templates', 'items']);
  const pieces = all.steps.filter((s) => s.collection === 'furniture').map((s) => s.id);
  assert.equal(pieces.at(-1), 'f-case');
  assert.equal(pieces.length, 8);
  assert.deepEqual(b.planRestore(manifest, {}).steps.length, total, 'missing lists count as empty');
});

test('a box in a compartment: the CSV names it with its place, a backup keeps restsIn', async () => {
  // The seed plus an 引き出しケース in the 押し入れ's 下段 (test/browser.mjs sampleInCloset) with a thing in its 1段目.
  const s = seed();
  s.furniture['f-dcase'] = {
    roomId: 'sample-room', type: 'drawercase', name: '引き出しケース', x: -122.5, z: -9.5, rotation: 90, width: 26, depth: 35, height: 30,
    restsOn: 'f-closet', restsIn: 'cl3',
    layout: { rows: ['dc1', 'dc2', 'dc3'].map((id) => ({ h: 1, cells: [{ id, kind: 'drawer', w: 1 }] })) },
    color: '#eef0f2', sample: true, createdAt: T + 1000, updatedAt: T + 1000,
  };
  s.items['i-dc-1'] = { roomId: 'sample-room', furnitureId: 'f-dcase', cellId: 'dc1', name: 'マスク', note: '', photo: null, sample: true, createdAt: T + 2000, updatedAt: T + 2000 };
  const snap = snapshot(s);
  const lines = b.itemsCsv(snap, { now }).slice(1).split('\r\n');
  assert.ok(lines.some((l) => l.startsWith('マスク,サンプルの部屋,引き出しケース（押し入れの下段）,1段目,')), lines.find((l) => l.startsWith('マスク,')));

  const { entries } = backupOf(snap);
  const { manifest } = await b.parseBackup(await createZip(entries, { date: new Date(now) }));
  assert.equal(manifest.furniture['f-dcase'].restsIn, 'cl3');
  assert.deepEqual(b.planRestore(manifest, snap).steps, [], 'nothing changed');
  const moved = { ...snap, furniture: snap.furniture.map((f) => (f.id === 'f-dcase' ? { ...f, restsIn: 'cl2', updatedAt: f.updatedAt + 5 } : f)) };
  const plan = b.planRestore(manifest, moved);
  assert.deepEqual(plan.steps.map((st) => `${st.collection}/${st.id}`), ['furniture/f-dcase'], 'put in another cell since');
  assert.equal(plan.steps[0].body.restsIn, 'cl3', 'back into 下段');
  assert.equal(plan.steps[0].body.restsOn, 'f-closet');
});

test('a room with an outline: a backup keeps it, and a restore of the same state has no step', async () => {
  // The L-shaped outline of design 2026-11-05 (plan fixture L) on the sample room.
  const L = [
    { id: 'back', x: -180, z: -135 }, { id: 'right', x: 180, z: -135 }, { id: 'cl0001', x: 180, z: 25 },
    { id: 'cl0002', x: 40, z: 25 }, { id: 'front', x: 40, z: 135 }, { id: 'left', x: -180, z: 135 },
  ];
  const s = seed();
  // Width and depth as an older page may have left them: the outline's bounds win.
  Object.assign(s.rooms['sample-room'], { outline: L, width: 300, depth: 200 });
  const snap = snapshot(s);
  const room = snap.rooms.find((r) => r.id === 'sample-room');
  assert.deepEqual(room.outline, L);
  assert.deepEqual([room.width, room.depth], [360, 270]);
  const { manifest, entries } = backupOf(snap);
  assert.deepEqual(manifest.rooms['sample-room'], withoutId([room])['sample-room']);
  const parsed = await b.parseBackup(await createZip(entries, { date: new Date(now) }));
  assert.deepEqual(parsed.manifest.rooms['sample-room'], manifest.rooms['sample-room'], 'back unchanged');
  assert.deepEqual(parsed.manifest.rooms['sample-room'].outline, L);
  assert.deepEqual(b.planRestore(parsed.manifest, snap).steps, [], 'nothing changed');
});

test('a room with doors and windows: a backup keeps them, and a restore puts them back or takes them away', async () => {
  // design 2026-11-12: rooms/{id}.openings
  const openings = [
    { id: 'odoor1', kind: 'door', wall: 'back', offset: 270, width: 80, height: 200, sill: 0, swing: 'in', hinge: 'right' },
    { id: 'owin01', kind: 'window', wall: 'right', offset: 50, width: 165, height: 110, sill: 90 },
  ];
  const s = seed();
  s.rooms['sample-room'].openings = openings;
  const snap = snapshot(s);
  const room = snap.rooms.find((r) => r.id === 'sample-room');
  assert.deepEqual(room.openings, openings);
  const { manifest, entries } = backupOf(snap);
  assert.deepEqual(manifest.rooms['sample-room'].openings, openings);
  const parsed = await b.parseBackup(await createZip(entries, { date: new Date(now) }));
  assert.deepEqual(parsed.manifest.rooms['sample-room'].openings, openings, 'back unchanged');
  assert.deepEqual(b.planRestore(parsed.manifest, snap).steps, [], 'nothing changed');
  // into a room that has none: one step, the room with them
  const bare = snapshot(seed());
  const put = b.planRestore(parsed.manifest, bare).steps;
  assert.deepEqual(put.map((x) => [x.collection, x.id]), [['rooms', 'sample-room']]);
  assert.deepEqual(put[0].body.openings, openings);
  // a backup from before them into a room that has them: one step, the room without the field
  const old = await b.parseBackup(await createZip(backupOf(bare).entries, { date: new Date(now) }));
  const take = b.planRestore(old.manifest, snap).steps;
  assert.deepEqual(take.map((x) => [x.collection, x.id]), [['rooms', 'sample-room']]);
  assert.equal('openings' in take[0].body, false);
});
