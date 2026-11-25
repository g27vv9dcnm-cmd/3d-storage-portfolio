// ZIP writer (stored entries) and reader (stored + deflate, data descriptors, CRC, limits) for backups.
import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { crc32, createZip, readZip } from '../../js/zip.js';
import { buildZip } from './zip-fixture.mjs';

const utf8 = (s) => new TextEncoder().encode(s);
const bytesOf = async (blob) => new Uint8Array(await blob.arrayBuffer());
const random = (n) => {
  const out = new Uint8Array(n);
  for (let i = 0; i < n; i += 65536) crypto.getRandomValues(out.subarray(i, Math.min(n, i + 65536)));
  return out;
};
const PNG = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0));
const isCode = (code) => (e) => {
  assert.equal(e?.code, code, `expected ${code}, got ${JSON.stringify(e)} ${e?.stack ?? ''}`);
  assert.equal(typeof e.message, 'string');
  return true;
};

const view = (bytes) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

test('crc32 (IEEE)', () => {
  assert.equal(crc32(utf8('123456789')), 0xCBF43926);
  assert.equal(crc32(new Uint8Array(0)), 0);
  const big = random(300 * 1024);
  assert.equal(crc32(big), zlib.crc32(big));
  assert.equal(crc32(big.subarray(1000, 5000)), zlib.crc32(big.subarray(1000, 5000)), 'views count from their offset');
  for (const n of [1, 7, 8, 9, 15, 12345]) assert.equal(crc32(big.subarray(3, 3 + n)), zlib.crc32(big.subarray(3, 3 + n)), `${n} bytes`);
  assert.equal(crc32(big.buffer), zlib.crc32(big), 'an ArrayBuffer too');
  assert.throws(() => crc32('123456789'), TypeError);
});

test('createZip → readZip round trip (UTF-8 names, binary data)', async () => {
  const photo = random(300 * 1024);
  const text = utf8('メモ: 1行目\n2行目');
  const blob = await createZip([
    { name: 'backup.json', data: utf8('{"a":1}') },
    { name: 'photos/ab.jpg', data: photo },
    { name: '日本語/名前.txt', data: text },
  ]);
  assert.ok(blob instanceof Blob);
  assert.equal(blob.type, 'application/zip');
  for (const input of [blob, await blob.arrayBuffer(), await bytesOf(blob)]) {
    const files = await readZip(input);
    assert.ok(files instanceof Map);
    assert.deepEqual([...files.keys()], ['backup.json', 'photos/ab.jpg', '日本語/名前.txt']);
    assert.deepEqual(new TextDecoder().decode(files.get('backup.json')), '{"a":1}');
    assert.ok(Buffer.from(files.get('photos/ab.jpg')).equals(Buffer.from(photo)));
    assert.ok(Buffer.from(files.get('日本語/名前.txt')).equals(Buffer.from(text)));
  }
  // A ZIP inside a bigger buffer is read from its own offset.
  const bytes = await bytesOf(blob);
  const padded = new Uint8Array(bytes.length + 20);
  padded.set(bytes, 7);
  assert.equal((await readZip(padded.subarray(7, 7 + bytes.length))).size, 3);
  // Nothing at all is a valid (empty) archive.
  const empty = await createZip([]);
  assert.equal(empty.size, 22);
  assert.equal((await readZip(empty)).size, 0);
});

test('createZip takes Blob and string data too', async () => {
  const blobData = new Blob([PNG], { type: 'image/png' });
  const zip = await createZip([
    { name: 'photos/x.png', data: blobData },
    { name: 'a.txt', data: 'こんにちは' },
    { name: 'b.bin', data: PNG.buffer.slice(0) },
  ]);
  const files = await readZip(zip);
  assert.ok(Buffer.from(files.get('photos/x.png')).equals(Buffer.from(PNG)));
  assert.equal(new TextDecoder().decode(files.get('a.txt')), 'こんにちは');
  assert.ok(Buffer.from(files.get('b.bin')).equals(Buffer.from(PNG)));
  await assert.rejects(createZip([{ name: '', data: PNG }]), TypeError);
  await assert.rejects(createZip([{ name: 'x', data: 42 }]), TypeError);
  await assert.rejects(createZip('nope'), TypeError);
});

test('the bytes are a standard ZIP (independent check)', async () => {
  const date = new Date(2026, 10, 1, 9, 30, 10);
  const data = [utf8('{"a":1}'), random(1000), utf8('名前')];
  const names = ['backup.json', 'photos/ab.jpg', '日本語/名前.txt'];
  const bytes = await bytesOf(await createZip(names.map((name, i) => ({ name, data: data[i] })), { date }));
  const v = view(bytes);
  assert.equal(v.getUint32(0, true), 0x04034b50, 'local header first');
  const end = bytes.length - 22;
  assert.equal(v.getUint32(end, true), 0x06054b50, 'end record last, no comment');
  assert.equal(v.getUint16(end + 8, true), 3);
  assert.equal(v.getUint16(end + 10, true), 3);
  const cdSize = v.getUint32(end + 12, true);
  const cdOffset = v.getUint32(end + 16, true);
  assert.equal(cdOffset + cdSize, end, 'central directory right before the end record');
  let p = cdOffset;
  for (let i = 0; i < 3; i++) {
    assert.equal(v.getUint32(p, true), 0x02014b50);
    const flags = v.getUint16(p + 8, true);
    assert.equal(flags & 0x0800, 0x0800, 'UTF-8 names');
    assert.equal(flags & 0x0009, 0, 'not encrypted, sizes in the headers');
    assert.equal(v.getUint16(p + 10, true), 0, 'stored');
    const t = v.getUint16(p + 12, true);
    const d = v.getUint16(p + 14, true);
    assert.deepEqual([(d >> 9) + 1980, (d >> 5) & 15, d & 31, t >> 11, (t >> 5) & 63, (t & 31) * 2], [2026, 11, 1, 9, 30, 10]);
    assert.equal(v.getUint32(p + 16, true), zlib.crc32(data[i]));
    assert.equal(v.getUint32(p + 20, true), data[i].length);
    assert.equal(v.getUint32(p + 24, true), data[i].length);
    const nameLen = v.getUint16(p + 28, true);
    assert.equal(new TextDecoder().decode(bytes.subarray(p + 46, p + 46 + nameLen)), names[i]);
    const local = v.getUint32(p + 42, true);
    assert.equal(v.getUint32(local, true), 0x04034b50);
    assert.equal(v.getUint16(local + 6, true), flags, 'local flags match');
    assert.equal(v.getUint32(local + 14, true), zlib.crc32(data[i]), 'local CRC');
    assert.equal(v.getUint16(local + 10, true), t);
    assert.equal(v.getUint16(local + 12, true), d);
    const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
    assert.ok(Buffer.from(bytes.subarray(start, start + data[i].length)).equals(Buffer.from(data[i])));
    p += 46 + nameLen + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
  }
  // The date defaults to now (local time, 2-second steps).
  const before = new Date();
  const nowZip = view(await bytesOf(await createZip([{ name: 'a', data: utf8('a') }])));
  const d = nowZip.getUint16(12, true);
  assert.deepEqual([(d >> 9) + 1980, (d >> 5) & 15, d & 31], [before.getFullYear(), before.getMonth() + 1, before.getDate()]);
});

test('createZip refuses what would need ZIP64', async () => {
  const one = { name: 'a', data: utf8('a') };
  await assert.rejects(createZip(new Array(65535).fill(one)), isCode('too_large'));
  await assert.rejects(createZip(new Array(70000).fill(one)), isCode('too_large'));
});

test('createZip makes no ZIP that readZip would refuse (the same limits; the file itself within the total)', async () => {
  const many = (n) => Array.from({ length: n }, (_, i) => ({ name: `photos/${i}.jpg`, data: utf8('x') }));
  await assert.rejects(createZip(many(20001)), isCode('too_large'));
  const most = await createZip(many(20000));
  assert.equal((await readZip(most)).size, 20000, 'the most it makes reads back');
  const a = { name: 'a.txt', data: utf8('x'.repeat(11)) };
  const b = { name: 'b.txt', data: utf8('y'.repeat(11)) };
  await assert.rejects(createZip([a, b], { limits: { maxEntries: 1 } }), isCode('too_large'));
  await assert.rejects(createZip([a, b], { limits: { maxEntrySize: 10 } }), isCode('too_large'));
  // The whole file (entries and headers) stays within maxTotalSize, so a chosen file over it is never one it made.
  const size = (await createZip([a, b])).size;
  await assert.rejects(createZip([a, b], { limits: { maxTotalSize: size - 1 } }), isCode('too_large'));
  const fits = await createZip([a, b], { limits: { maxTotalSize: size, maxEntrySize: 11, maxEntries: 2 } });
  assert.equal(fits.size, size);
  assert.equal((await readZip(fits, { maxTotalSize: size, maxEntrySize: 11, maxEntries: 2 })).size, 2);
});

test('readZip: deflated entries, with sizes in the local header or in data descriptors', async () => {
  const json = utf8(JSON.stringify({ app: 'shimaidokoro', note: 'あ'.repeat(500) }));
  const photo = random(50 * 1024);
  for (const descriptor of [false, true]) {
    for (const descriptorSignature of [true, false]) {
      const zip = buildZip([
        { name: 'backup.json', data: json, method: 8, descriptor, descriptorSignature },
        { name: 'photos/a.jpg', data: photo, method: 8, descriptor, descriptorSignature },
        { name: 'photos/b.jpg', data: PNG, method: 0, descriptor, descriptorSignature },
      ]);
      const files = await readZip(zip);
      const label = `descriptor ${descriptor}, signature ${descriptorSignature}`;
      assert.deepEqual([...files.keys()], ['backup.json', 'photos/a.jpg', 'photos/b.jpg'], label);
      assert.ok(Buffer.from(files.get('backup.json')).equals(Buffer.from(json)), label);
      assert.ok(Buffer.from(files.get('photos/a.jpg')).equals(Buffer.from(photo)), label);
      assert.ok(Buffer.from(files.get('photos/b.jpg')).equals(Buffer.from(PNG)), label);
    }
  }
  // An empty file deflated.
  const empty = await readZip(buildZip([{ name: 'empty.txt', data: new Uint8Array(0), method: 8 }]));
  assert.equal(empty.get('empty.txt').length, 0);
});

test('readZip leaves out folders and __MACOSX/, reads names as UTF-8 even without the flag', async () => {
  const zip = buildZip([
    { name: 'しまいどころ_バックアップ_2026-11-01/', data: new Uint8Array(0) },
    { name: 'しまいどころ_バックアップ_2026-11-01/backup.json', data: utf8('{}'), method: 8, flags: 0 },
    { name: '__MACOSX/', data: new Uint8Array(0) },
    { name: '__MACOSX/._backup.json', data: random(40), method: 99 },
    { name: '__MACOSX/しまいどころ_バックアップ_2026-11-01/._backup.json', data: random(40), flags: 0x0001 },
    { name: 'folder/', data: new Uint8Array(0) },
    { name: 'photos\\old-style.jpg', data: PNG },
  ]);
  const files = await readZip(zip);
  assert.deepEqual([...files.keys()], ['しまいどころ_バックアップ_2026-11-01/backup.json', 'photos/old-style.jpg']);
});

test('readZip reads names that Japanese Windows wrote in its own code page (CP932, no UTF-8 flag)', async () => {
  // Explorer's 圧縮フォルダー on Japanese Windows writes names in CP932 without bit 11. A trail byte 0x5C (as in
  // 予, ソ, 表, 十, 能) is not a backslash there and must not become a folder separator.
  const cp932 = (...parts) => Uint8Array.from(parts.flatMap((p) => (typeof p === 'string' ? [...utf8(p)] : p)));
  const YOBI = [0x97, 0x5c, 0x94, 0xf5, 0x82, 0xcc];                                   // 予備の
  const BACKUP = [0x83, 0x6f, 0x83, 0x62, 0x83, 0x4e, 0x83, 0x41, 0x83, 0x62, 0x83, 0x76]; // バックアップ
  const SOFA = [0x83, 0x5c, 0x83, 0x74, 0x83, 0x40];                                   // ソファ
  const HYO = [0x95, 0x5c];                                                             // 表
  const zip = buildZip([
    { nameBytes: cp932(YOBI, BACKUP, '/'), data: new Uint8Array(0), flags: 0 },
    { nameBytes: cp932(YOBI, BACKUP, '/backup.json'), data: utf8('{}'), method: 8, flags: 0 },
    { nameBytes: cp932(SOFA, '/', HYO, '.txt'), data: utf8('x'), flags: 0 },
    { nameBytes: cp932('old\\style.txt'), data: utf8('y'), flags: 0 },
  ]);
  assert.deepEqual([...(await readZip(zip)).keys()], ['予備のバックアップ/backup.json', 'ソファ/表.txt', 'old/style.txt']);
  // With bit 11 the name is UTF-8 whatever its bytes; without it, bytes that are UTF-8 stay UTF-8 (macOS).
  const flagged = buildZip([{ name: '予備のバックアップ/backup.json', data: utf8('{}') }]);
  assert.deepEqual([...(await readZip(flagged)).keys()], ['予備のバックアップ/backup.json']);
  const mac = buildZip([{ name: 'ソファ/表.txt', data: utf8('{}'), flags: 0 }]);
  assert.deepEqual([...(await readZip(mac)).keys()], ['ソファ/表.txt']);
});

test('readZip finds the end record behind a comment', async () => {
  const bytes = await bytesOf(await createZip([{ name: 'backup.json', data: utf8('{"a":1}') }]));
  const comment = random(100);
  const withComment = new Uint8Array(bytes.length + 100);
  withComment.set(bytes);
  withComment.set(comment, bytes.length);
  view(withComment).setUint16(bytes.length - 22 + 20, 100, true);
  assert.equal((await readZip(withComment)).size, 1);
  // A comment that looks like an end record itself.
  const tricky = new Uint8Array(100);
  tricky.set([0x50, 0x4b, 0x05, 0x06]);
  const zip = buildZip([{ name: 'a.txt', data: utf8('a') }], { comment: tricky });
  assert.deepEqual([...(await readZip(zip)).keys()], ['a.txt']);
  // The longest comment there can be.
  const longest = buildZip([{ name: 'a.txt', data: utf8('a') }], { comment: new Uint8Array(65535).fill(0x20) });
  assert.deepEqual([...(await readZip(longest)).keys()], ['a.txt']);
});

test('readZip refuses anything that is not a readable ZIP', async () => {
  const good = await bytesOf(await createZip([
    { name: 'backup.json', data: utf8('{"a":1}') },
    { name: 'photos/a.jpg', data: random(2000) },
  ]));
  const notZip = isCode('not_zip');
  for (const input of [random(1000), PNG, new Uint8Array(0), new ArrayBuffer(0), new Blob([]), new Blob([PNG]),
    good.slice(0, good.length >> 1), good.slice(0, good.length - 1), good.slice(1), 'PK', null, undefined, 42, {}]) {
    await assert.rejects(readZip(input), notZip);
  }
  // One byte of stored data changed: the CRC no longer matches.
  const nameLen = view(good).getUint16(26, true);
  const flipped = good.slice();
  flipped[30 + nameLen + 2] ^= 0xff;
  await assert.rejects(readZip(flipped), notZip);
  // Encrypted, another method, a CRC that does not match, a ZIP64 marker, a name twice.
  await assert.rejects(readZip(buildZip([{ name: 'a.txt', data: utf8('secret'), flags: 0x0801 }])), notZip);
  await assert.rejects(readZip(buildZip([{ name: 'a.txt', data: utf8('bzip2'), method: 12 }])), notZip);
  await assert.rejects(readZip(buildZip([{ name: 'a.txt', data: utf8('abc'), crc: 1234 }])), notZip);
  await assert.rejects(readZip(buildZip([{ name: 'a.txt', data: utf8('abc') }, { name: 'a.txt', data: utf8('abd') }])), notZip);
  const zip64 = good.slice();
  view(zip64).setUint16(zip64.length - 22 + 8, 0xFFFF, true);
  view(zip64).setUint16(zip64.length - 22 + 10, 0xFFFF, true);
  await assert.rejects(readZip(zip64), notZip);
  const zip64Offset = good.slice();
  view(zip64Offset).setUint32(zip64Offset.length - 22 + 16, 0xFFFFFFFF, true);
  await assert.rejects(readZip(zip64Offset), notZip);
  // Deflate data that is broken, cut short, or larger / smaller than the directory says.
  const text = utf8('x'.repeat(1000));
  await assert.rejects(readZip(buildZip([{ name: 'a.txt', data: text, method: 8, comp: random(50) }])), notZip);
  const deflated = new Uint8Array(zlib.deflateRawSync(text));
  await assert.rejects(readZip(buildZip([{ name: 'a.txt', data: text, method: 8, comp: deflated.subarray(0, 5) }])), notZip);
  await assert.rejects(readZip(buildZip([{ name: 'a.txt', data: text, method: 8, size: 10 }])), notZip, 'a bomb stops early');
  await assert.rejects(readZip(buildZip([{ name: 'a.txt', data: text, method: 8, size: 2000 }])), notZip);
  // A central directory that points outside the file.
  const outside = good.slice();
  view(outside).setUint32(outside.length - 22 + 16, outside.length, true);
  await assert.rejects(readZip(outside), notZip);
});

test('readZip limits: entries, entry size, total size', async () => {
  const zip = await createZip([{ name: 'a.txt', data: utf8('x'.repeat(11)) }, { name: 'b.txt', data: utf8('y'.repeat(11)) }]);
  const tooLarge = isCode('too_large');
  await assert.rejects(readZip(zip, { maxEntrySize: 10 }), tooLarge);
  await assert.rejects(readZip(zip, { maxEntries: 1 }), tooLarge);
  await assert.rejects(readZip(zip, { maxTotalSize: 20 }), tooLarge);
  assert.equal((await readZip(zip, { maxEntrySize: 11, maxEntries: 2, maxTotalSize: 22 })).size, 2);
  // Folders and __MACOSX/ count toward the entries, not toward the sizes.
  const mac = buildZip([{ name: '__MACOSX/._a.txt', data: random(30) }, { name: 'a.txt', data: utf8('x') }]);
  assert.equal((await readZip(mac, { maxEntrySize: 1 })).size, 1);
  await assert.rejects(readZip(mac, { maxEntries: 1 }), tooLarge);
  // A deflated entry is limited by what it inflates to.
  const big = buildZip([{ name: 'a.txt', data: new Uint8Array(100000), method: 8 }]);
  assert.ok(big.length < 1000);
  await assert.rejects(readZip(big, { maxEntrySize: 50000 }), tooLarge);
});
