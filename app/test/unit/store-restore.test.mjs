// Store additions for backups and restores (putRecord, readPhoto, existingPhotoIds, restorePhoto) in db and local
// mode, and the mock runtime's downloads namespace (test/mock-claude.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import '../mock-claude.js';
import { createStore } from '../../js/store.js';

const createMockClaude = globalThis.__createMockClaude;
const SEED = JSON.parse(readFileSync(new URL('../fixtures/sample.json', import.meta.url), 'utf8'));
const FAST = { retryMin: 5, retryMax: 10, resubscribeMs: 20 };
const QUOTA_MSG = '保存容量がいっぱいです。不要な物や写真を削除してください。';
const LOCAL_QUOTA_MSG = 'この端末の保存容量がいっぱいです。不要な物や写真を削除してください。';
const MiB = 1024 * 1024;
const PNG = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0));
// Bytes no runtime here can decode: what goes up must be exactly these.
const JPEG = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 0xff, 0xd9]);
const MISSING = '0'.repeat(32);

function waitFor(store, predicate, timeout = 2000) {
  return new Promise((resolve, reject) => {
    let unsub = () => {};
    const timer = setTimeout(() => { unsub(); reject(new Error('waitFor timed out')); }, timeout);
    unsub = store.subscribe((snap) => {
      if (!predicate(snap)) return;
      clearTimeout(timer);
      queueMicrotask(() => unsub());
      resolve(snap);
    });
  });
}

// Disposed when the test ends, failing or not: a store left resubscribing would keep the run from ever finishing.
async function dbStore(t, config = {}) {
  const { claude, control } = createMockClaude({ seed: SEED, ...config });
  const store = await createStore({ claude, timing: FAST });
  t.after(() => {
    control.clearFailures();
  });
  return { store, control, claude };
}

function memoryStorage({ quota = Infinity } = {}) {
  const map = new Map();
  const size = () => [...map.values()].reduce((s, v) => s + v.length, 0);
  return {
    map,
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem(k, v) {
      const before = map.get(k);
      map.set(k, String(v));
      if (size() > quota) {
        if (before === undefined) map.delete(k);
        else map.set(k, before);
        throw Object.assign(new Error('QuotaExceededError'), { name: 'QuotaExceededError' });
      }
    },
    removeItem: (k) => { map.delete(k); },
  };
}

// The page's own fetch, as far as the store uses it: '/_blob/<id>' served from the mock's uploaded bytes.
function blobFetch(control, answer = null) {
  const calls = [];
  const fetch = async (url) => {
    calls.push(String(url));
    if (answer) return answer(url);
    const id = /^\/_blob\/([^/?#]+)$/.exec(String(url))?.[1];
    const stored = id ? control.env.blobs.get(id) : null;
    if (!stored) return new Response('not found', { status: 404 });
    return new Response(stored.bytes, { status: 200, headers: { 'content-type': stored.type } });
  };
  return { fetch, calls };
}

async function withFetch(fake, fn) {
  const real = globalThis.fetch;
  globalThis.fetch = fake.fetch;
  try {
    return await fn(fake.calls);
  } finally {
    globalThis.fetch = real;
  }
}

const bytesOf = async (blob) => new Uint8Array(await blob.arrayBuffer());

// What a browser does in uploadPhoto: decode and encode again (here every photo becomes the same small JPEG).
const REENCODED = Uint8Array.from([0xff, 0xd8, 0xff, 0xdb, 1, 2, 3, 0xff, 0xd9]);
async function withReencoder(fn) {
  const saved = { createImageBitmap: globalThis.createImageBitmap, OffscreenCanvas: globalThis.OffscreenCanvas };
  globalThis.createImageBitmap = async () => ({ width: 4000, height: 3000, close() {} });
  globalThis.OffscreenCanvas = class {
    constructor(width, height) { Object.assign(this, { width, height }); }
    getContext() { return { fillRect() {}, drawImage() {} }; }
    async convertToBlob({ type }) { return new Blob([REENCODED], { type }); }
  };
  try {
    return await fn();
  } finally {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete globalThis[k];
      else globalThis[k] = v;
    }
  }
}
const quiet = async (fn) => {
  const { warn, error } = console;
  console.warn = () => {};
  console.error = () => {};
  try {
    return await fn();
  } finally {
    console.warn = warn;
    console.error = error;
  }
};

// ---------------------------------------------------------------------------------------- putRecord

test('db mode: putRecord writes the whole document under its id and keeps its times', async (t) => {
  const { store, control } = await dbStore(t);
  await waitFor(store, (s) => s.ready);
  await store.putRecord('items', 'i-x', { id: 'ignored', name: 'a', note: '', junk: undefined, createdAt: 5, updatedAt: 6 });
  assert.deepEqual(control.dump()['items/i-x'], { name: 'a', note: '', createdAt: 5, updatedAt: 6 });
  let snap = await waitFor(store, (s) => s.items.some((i) => i.id === 'i-x'));
  const rec = snap.items.find((i) => i.id === 'i-x');
  assert.deepEqual([rec.id, rec.name, rec.createdAt, rec.updatedAt], ['i-x', 'a', 5, 6]);

  // A second write replaces the document: what it does not give is gone.
  await store.putRecord('items', 'i-x', { name: 'b', createdAt: 5, updatedAt: 7 });
  assert.deepEqual(control.dump()['items/i-x'], { name: 'b', createdAt: 5, updatedAt: 7 });
  // An existing document is replaced the same way.
  await store.putRecord('items', 'i-001', { roomId: 'sample-room', furnitureId: 'f-chest', cellId: 'ch2', name: '戻した物', createdAt: 1, updatedAt: 2 });
  assert.deepEqual(control.dump()['items/i-001'], { roomId: 'sample-room', furnitureId: 'f-chest', cellId: 'ch2', name: '戻した物', createdAt: 1, updatedAt: 2 });
  snap = await waitFor(store, (s) => s.items.find((i) => i.id === 'i-001')?.name === '戻した物');
  assert.equal(snap.items.find((i) => i.id === 'i-001').note, '', 'read back normalised');

  // Times: missing or not a number → now; 0 stays 0 (a record from before times were kept).
  const before = Date.now();
  await store.putRecord('rooms', 'room-new', { name: '書斎', createdAt: 'yesterday' });
  const room = control.dump()['rooms/room-new'];
  assert.ok(room.createdAt >= before && room.updatedAt >= before, JSON.stringify(room));
  await store.putRecord('furniture', 'f-zero', { roomId: 'room-new', name: '棚', createdAt: 0, updatedAt: 0 });
  assert.deepEqual([control.dump()['furniture/f-zero'].createdAt, control.dump()['furniture/f-zero'].updatedAt], [0, 0]);
  await store.putRecord('templates', 't-1', { name: 'マイ本棚', createdAt: 3, updatedAt: 4 });
  assert.equal(control.dump()['templates/t-1'].name, 'マイ本棚');

  // Only the app's collections, only real document ids.
  for (const [collection, id] of [['users', 'u1'], ['items/x/sub', 'y'], ['items', 'a/b'], ['items', ''], ['items', '..'], ['items', undefined], ['items', 7]]) {
    await assert.rejects(store.putRecord(collection, id, { name: 'x' }), (e) => e.code === 'invalid_argument' && typeof e.message === 'string',
      `${collection} ${id}`);
  }
  assert.deepEqual(Object.keys(control.dump()).filter((p) => !/^(rooms|furniture|items|templates)\/[^/]+$/.test(p)), []);
});

test('db mode: putRecord is retried once, never overlaps on one document, and fails like every write', async (t) => {
  const { store, control } = await dbStore(t);
  await waitFor(store, (s) => s.ready);
  control.failNext('set', 'unavailable');
  await store.putRecord('items', 'i-y', { name: 'retried', createdAt: 1, updatedAt: 1 });
  assert.equal(control.dump()['items/i-y'].name, 'retried');
  control.failNext('set', 'quota_exceeded');
  await assert.rejects(store.putRecord('items', 'i-z', { name: 'z' }), { code: 'quota_exceeded', message: QUOTA_MSG });
  control.failNext('set', 'unavailable', { times: 2 });
  await assert.rejects(store.putRecord('items', 'i-z', { name: 'z' }),
    (e) => e.code === 'unavailable' && /通信が不安定なため、保存できませんでした/.test(e.message));
  assert.equal(control.dump()['items/i-z'], undefined);

  await Promise.all([1, 2, 3].map((n) => store.putRecord('items', 'i-q', { name: `q${n}`, createdAt: n, updatedAt: n })));
  assert.equal(control.stats.maxConcurrent['items/i-q'], 1);
  assert.equal(control.dump()['items/i-q'].name, 'q3', 'in call order');

  // While live updates are down, this page's own write still shows.
  await quiet(async () => {
    control.failNext('subscribe', 'unavailable', { times: 50, path: 'items' });
    control.breakSubscriptions('unavailable');
    await new Promise((r) => setTimeout(r, 60));
    await store.putRecord('items', 'i-down', { name: '回線が切れている間', createdAt: 9, updatedAt: 9 });
    assert.ok(store.getSnapshot().items.some((i) => i.id === 'i-down'), 'read again after the write');
  });
  control.clearFailures();

  const ro = await dbStore(t, { canWrite: false });
  await assert.rejects(ro.store.putRecord('items', 'i-r', { name: 'r' }), { code: 'read_only', message: '閲覧のみのため、変更できません。' });
  assert.equal(ro.control.dump()['items/i-r'], undefined);
});

test('local mode: putRecord replaces the record under its id and keeps its times', async () => {
  const storage = memoryStorage();
  const store = await createStore({ claude: null, storage });
  const saved = () => JSON.parse(storage.getItem('shimai.local.v1'));
  await store.putRecord('items', 'i-x', { id: 'ignored', name: 'a', createdAt: 5, updatedAt: 6 });
  assert.deepEqual(saved().items['i-x'], { name: 'a', createdAt: 5, updatedAt: 6 });
  const rec = store.getSnapshot().items.find((i) => i.id === 'i-x');
  assert.deepEqual([rec.name, rec.createdAt, rec.updatedAt, rec.note], ['a', 5, 6, '']);
  await store.putRecord('items', 'i-x', { name: 'b', note: 'メモ', createdAt: 5, updatedAt: 7 });
  await store.putRecord('items', 'i-x', { name: 'c', createdAt: 5, updatedAt: 8 });
  assert.deepEqual(saved().items['i-x'], { name: 'c', createdAt: 5, updatedAt: 8 }, 'replaced, not merged');
  const before = Date.now();
  await store.putRecord('rooms', 'r-1', { name: '部屋' });
  assert.ok(saved().rooms['r-1'].createdAt >= before && saved().rooms['r-1'].updatedAt >= before);
  await store.putRecord('templates', 't-1', { name: 'マイ棚', createdAt: 0, updatedAt: 0 });
  assert.deepEqual([saved().templates['t-1'].createdAt, saved().templates['t-1'].updatedAt], [0, 0]);
  for (const [collection, id] of [['users', 'u1'], ['items', 'a/b'], ['items', ''], ['items', '.'], ['items', null]]) {
    await assert.rejects(store.putRecord(collection, id, { name: 'x' }), { code: 'invalid_argument' }, `${collection} ${id}`);
  }
  const reopened = await createStore({ claude: null, storage });
  assert.equal(reopened.getSnapshot().items.find((i) => i.id === 'i-x').name, 'c', 'kept across a reload');

  const tight = await createStore({ claude: null, storage: memoryStorage({ quota: 2000 }) });
  await assert.rejects(tight.putRecord('items', 'big', { name: 'x'.repeat(5000) }), { code: 'quota_exceeded', message: LOCAL_QUOTA_MSG });
  assert.deepEqual(tight.getSnapshot().items, []);
});

// ------------------------------------------------------------------------------------------- photos

test('db mode: existingPhotoIds asks the asset list, then the page\'s own /_blob/ URLs', async (t) => {
  const { store, control } = await dbStore(t);
  const a = await store.uploadPhoto(new Blob([PNG], { type: 'image/png' }));
  assert.deepEqual(await store.existingPhotoIds([a.id, MISSING]), new Set([a.id]));
  assert.deepEqual(await store.existingPhotoIds([a.id, a.id, null, '']), new Set([a.id]));
  assert.deepEqual(await store.existingPhotoIds([]), new Set());
  control.failNext('listAssets', 'store_unavailable');
  assert.deepEqual(await store.existingPhotoIds([a.id, MISSING]), new Set([a.id]), 'store_unavailable is retried once');

  // No list and, in Node, no page to GET /_blob/ from: unknown.
  control.failNext('listAssets', 'unavailable');
  assert.equal(await quiet(() => store.existingPhotoIds([a.id, MISSING])), null);
  // No list, but the page can GET its own /_blob/<id>: ok → stored, 404 → gone.
  await withFetch(blobFetch(control), async (calls) => {
    control.failNext('listAssets', 'upstream_error');
    assert.deepEqual(await quiet(() => store.existingPhotoIds([a.id, MISSING, a.id, '../x'])), new Set([a.id]));
    assert.deepEqual(calls.sort(), [`/_blob/${a.id}`, `/_blob/${MISSING}`].sort(), 'each photo asked for once');
  });
  // A GET that neither finds nor misses (a 500, a network error) leaves the answer unknown.
  await withFetch(blobFetch(control, () => new Response('', { status: 500 })), async () => {
    control.failNext('listAssets', 'unavailable');
    assert.equal(await quiet(() => store.existingPhotoIds([a.id])), null);
  });
  await withFetch(blobFetch(control, () => Promise.reject(new TypeError('Failed to fetch'))), async () => {
    control.failNext('listAssets', 'unavailable');
    assert.equal(await quiet(() => store.existingPhotoIds([a.id])), null);
  });

  // Without the assets capability (a viewer who cannot upload) only the GETs can answer.
  const ro = await dbStore(t, { assets: false });
  await withFetch(blobFetch(control), async () => {
    assert.deepEqual(await ro.store.existingPhotoIds([a.id, MISSING]), new Set([a.id]));
  });
});

test('db mode: readPhoto fetches the page\'s own /_blob/<id>; null when it is gone or cannot be read', async (t) => {
  const { store, control } = await dbStore(t);
  const a = await store.uploadPhoto(new Blob([PNG], { type: 'image/png' }));
  // Node cannot fetch a root-relative URL and has no <img>: null, not an error.
  assert.equal(await quiet(() => store.readPhoto(a.id)), null);
  await withFetch(blobFetch(control), async (calls) => {
    const blob = await store.readPhoto(a.id);
    assert.ok(blob instanceof Blob);
    assert.equal(blob.type, 'image/png');
    assert.deepEqual(await bytesOf(blob), PNG);
    assert.equal(await store.readPhoto(MISSING), null, '404');
    assert.equal(await store.readPhoto(null), null);
    assert.equal(await store.readPhoto(''), null);
    assert.equal(await store.readPhoto('../rooms'), null, 'not an asset id: nothing is fetched');
    assert.deepEqual(calls, [`/_blob/${a.id}`, `/_blob/${MISSING}`]);
  });
  await withFetch(blobFetch(control, () => new Response('', { status: 200 })), async () => {
    assert.equal(await quiet(() => store.readPhoto(a.id)), null, 'an empty answer is no photo');
  });
});

test('db mode: restorePhoto uploads the very bytes of a backup photo', async (t) => {
  const { store, control } = await dbStore(t);
  const res = await store.restorePhoto(new Blob([JPEG], { type: 'image/jpeg' }));
  assert.match(res.id, /^[0-9a-f]{32}$/);
  assert.equal(res.url, `/_blob/${res.id}`);
  assert.deepEqual(control.env.blobs.get(res.id), { type: 'image/jpeg', bytes: JPEG }, 'not re-encoded');
  for (const type of ['image/png', 'image/webp', 'image/gif']) {
    const r = await store.restorePhoto(new Blob([PNG], { type }));
    assert.deepEqual(control.env.blobs.get(r.id), { type, bytes: PNG }, type);
  }
  const alias = await store.restorePhoto(new Blob([JPEG], { type: 'image/jpg' }));
  assert.equal(control.env.blobs.get(alias.id).type, 'image/jpeg');
  // Anything else goes the way of uploadPhoto (re-encoded where the browser can decode it; refused here).
  await assert.rejects(store.restorePhoto(new Blob([PNG], { type: '' })), { code: 'unsupported_type' });
  await assert.rejects(store.restorePhoto(new Blob([new Uint8Array(21 * MiB)], { type: 'image/jpeg' })), { code: 'too_large' });
  await assert.rejects(store.restorePhoto(new Blob([], { type: 'image/jpeg' })), { code: 'invalid_request' });
  await assert.rejects(store.restorePhoto('not a blob'), { code: 'invalid_request' });
  control.failNext('upload', 'store_unavailable');
  assert.ok((await store.restorePhoto(new Blob([JPEG], { type: 'image/jpeg' }))).id, 'store_unavailable is retried once');
  control.failNext('upload', 'quota_or_state');
  await assert.rejects(store.restorePhoto(new Blob([JPEG], { type: 'image/jpeg' })),
    { code: 'quota_or_state', message: '写真の保存容量がいっぱいです。不要な写真を削除してください。' });

  const none = await dbStore(t, { assets: false });
  await assert.rejects(none.store.restorePhoto(new Blob([JPEG], { type: 'image/jpeg' })), { code: 'not_granted', message: '写真の追加は編集できる人だけが使えます。' });
  const ro = await dbStore(t, { canWrite: false, assets: true });
  await assert.rejects(ro.store.restorePhoto(new Blob([JPEG], { type: 'image/jpeg' })), { code: 'read_only' });
  assert.equal(ro.control.env.blobs.size, 0);
});

test('db mode: an upload refused as not allowed here turns photos off for the page (no more tries)', async () => {
  for (const code of ['not_granted', 'capability_disabled', 'capability_removed']) {
    const { claude, control } = createMockClaude({ seed: SEED });
    const seen = [];
    const store = await createStore({ claude, timing: FAST, onStatus: (patch) => seen.push(patch) });
    assert.equal(store.canUpload, true, code);
    control.failNext('upload', code, { times: 9 });
    await assert.rejects(store.restorePhoto(new Blob([JPEG], { type: 'image/jpeg' })), { code, message: '写真の追加は編集できる人だけが使えます。' });
    assert.equal(store.canUpload, false, `${code}: canUpload`);
    assert.ok(seen.some((p) => p.canUpload === false), `${code}: told the page`);
    const before = control.stats.uploads;
    await assert.rejects(store.uploadPhoto(new Blob([JPEG], { type: 'image/jpeg' })), { code: 'not_granted' });
    await assert.rejects(store.restorePhoto(new Blob([JPEG], { type: 'image/jpeg' })), { code: 'not_granted' });
    assert.equal(control.stats.uploads, before, `${code}: not asked again`);
    assert.equal(store.canWrite, true, `${code}: the things can still be written`);
  }
  // Other refusals leave photos on.
  const { claude, control } = createMockClaude({ seed: SEED });
  const store = await createStore({ claude, timing: FAST });
  for (const code of ['quota_or_state', 'rate_limited', 'upstream_auth', 'too_large']) {
    control.failNext('upload', code);
    await assert.rejects(store.restorePhoto(new Blob([JPEG], { type: 'image/jpeg' })), { code });
  }
  assert.equal(store.canUpload, true);
});

test('db mode: restoreCopy is what restorePhoto uploads (the same bytes, or the same new JPEG, every time)', async (t) => {
  const { store, control } = await dbStore(t);
  const jpeg = new Blob([JPEG], { type: 'image/jpeg' });
  assert.equal(await store.restoreCopy(jpeg), jpeg, 'taken as it is');
  await withReencoder(async () => {
    const heic = new Blob([JPEG], { type: 'image/heic' });
    const a = await store.restoreCopy(heic);
    const b = await store.restoreCopy(heic);
    assert.deepEqual(await bytesOf(a), REENCODED);
    assert.deepEqual(await bytesOf(b), await bytesOf(a));
    const up = await store.restorePhoto(heic);
    assert.deepEqual(control.env.blobs.get(up.id), { type: 'image/jpeg', bytes: REENCODED });
  });
  await assert.rejects(store.restoreCopy(new Blob([PNG], { type: '' })), { code: 'unsupported_type' });
});

test('restorePhoto keeps the bytes that uploadPhoto would encode again (db), and encodes like it does (local)', async (t) => {
  const { store, control } = await dbStore(t);
  const storage = memoryStorage();
  const local = await createStore({ claude: null, storage });
  await withReencoder(async () => {
    const uploaded = await store.uploadPhoto(new Blob([JPEG], { type: 'image/jpeg' }));
    assert.deepEqual(control.env.blobs.get(uploaded.id).bytes, REENCODED, 'uploadPhoto encodes again here');
    const restored = await store.restorePhoto(new Blob([JPEG], { type: 'image/jpeg' }));
    assert.deepEqual(control.env.blobs.get(restored.id).bytes, JPEG, 'restorePhoto does not');
    // Over the assets store's 20 MiB, or a type it does not take as it is: encoded again, like uploadPhoto.
    const big = await store.restorePhoto(new Blob([new Uint8Array(21 * MiB)], { type: 'image/jpeg' }));
    assert.deepEqual(control.env.blobs.get(big.id), { type: 'image/jpeg', bytes: REENCODED });
    const heic = await store.restorePhoto(new Blob([JPEG], { type: 'image/heic' }));
    assert.deepEqual(control.env.blobs.get(heic.id), { type: 'image/jpeg', bytes: REENCODED });
    // Local mode keeps photos small (≤ 800 px), so a restored one is encoded again too.
    const kept = await local.restorePhoto(new Blob([JPEG], { type: 'image/jpeg' }));
    assert.deepEqual(await bytesOf(await local.readPhoto(kept.id)), REENCODED);
  });
});

test('local mode: photos are read back from their data URLs; restorePhoto stores them like uploadPhoto', async () => {
  const storage = memoryStorage();
  const store = await createStore({ claude: null, storage });
  const photo = await store.uploadPhoto(new Blob([PNG], { type: 'image/png' }));
  const blob = await store.readPhoto(photo.id);
  assert.ok(blob instanceof Blob);
  assert.equal(blob.type, 'image/png');
  assert.deepEqual(await bytesOf(blob), PNG);
  assert.equal(await store.readPhoto('local_missing'), null);
  assert.equal(await store.readPhoto(null), null);
  assert.deepEqual(await store.existingPhotoIds([photo.id, 'local_missing', MISSING]), new Set([photo.id]));
  assert.deepEqual(await store.existingPhotoIds([]), new Set());

  const restored = await store.restorePhoto(new Blob([PNG], { type: 'image/png' }));
  assert.match(restored.id, /^local_/);
  assert.notEqual(restored.id, photo.id);
  assert.match(storage.getItem(`shimai.photo.${restored.id}`), /^data:image\/png;base64,/);
  assert.equal(store.photoUrl(restored.id), storage.getItem(`shimai.photo.${restored.id}`));

  const reopened = await createStore({ claude: null, storage });
  assert.deepEqual(await reopened.existingPhotoIds([photo.id, restored.id]), new Set([photo.id, restored.id]));
  assert.deepEqual(await bytesOf(await reopened.readPhoto(restored.id)), PNG);
  await reopened.deletePhoto(photo.id);
  assert.deepEqual(await reopened.existingPhotoIds([photo.id, restored.id]), new Set([restored.id]));

  // Deleted in another tab (its key gone from this device) after this page showed it: no longer stored, so a
  // restore puts the backup's copy back instead of keeping an id that points at nothing after a reload.
  assert.ok(reopened.photoUrl(restored.id).startsWith('data:'), 'shown here (and remembered by this page)');
  storage.removeItem(`shimai.photo.${restored.id}`);
  assert.deepEqual(await reopened.existingPhotoIds([restored.id]), new Set());
  // Without working localStorage the photos this page keeps in memory are the stored ones.
  const memoryOnly = await createStore({ claude: null, storage: null });
  const kept = await memoryOnly.uploadPhoto(new Blob([PNG], { type: 'image/png' }));
  assert.deepEqual(await memoryOnly.existingPhotoIds([kept.id, 'local_missing']), new Set([kept.id]));
  assert.deepEqual(await bytesOf(await memoryOnly.readPhoto(kept.id)), PNG);

  // A stored value that is not a data URL is no photo.
  storage.setItem('shimai.photo.local_broken', 'not a data url');
  assert.equal(await reopened.readPhoto('local_broken'), null);
  // Over this device's room: refused like uploadPhoto.
  const tight = await createStore({ claude: null, storage: memoryStorage({ quota: 100 }) });
  await assert.rejects(tight.restorePhoto(new Blob([PNG], { type: 'image/png' })), { code: 'quota_exceeded', message: LOCAL_QUOTA_MSG });
});

test('local mode: restorePhoto keeps a backup\'s photo under the backup\'s own id while that one is free here', async (t) => {
  const storage = memoryStorage();
  const store = await createStore({ claude: null, storage });
  const png = () => new Blob([PNG], { type: 'image/png' });
  const kept = await store.restorePhoto(png(), { id: 'local_frombackup' });
  assert.equal(kept.id, 'local_frombackup');
  assert.match(storage.getItem('shimai.photo.local_frombackup'), /^data:image\/png;base64,/);
  assert.equal(kept.url, storage.getItem('shimai.photo.local_frombackup'));
  // So the same restore run again finds it stored, and keeps it instead of adding a second copy.
  assert.deepEqual(await store.existingPhotoIds(['local_frombackup']), new Set(['local_frombackup']));
  // An asset id from claude.ai (a backup made there) is kept just the same.
  const hex = 'ab'.repeat(16);
  assert.equal((await store.restorePhoto(png(), { id: hex })).id, hex);
  assert.equal(store.photoUrl(hex), storage.getItem(`shimai.photo.${hex}`));
  // An id already taken here is never written over; one that is no photo id is not used.
  storage.setItem('shimai.photo.local_taken', 'data:image/png;base64,AAAA');
  const other = await store.restorePhoto(png(), { id: 'local_taken' });
  assert.match(other.id, /^local_/);
  assert.notEqual(other.id, 'local_taken');
  assert.equal(storage.getItem('shimai.photo.local_taken'), 'data:image/png;base64,AAAA');
  for (const id of ['../escape', '', null, 42]) assert.match((await store.restorePhoto(png(), { id })).id, /^local_[A-Za-z0-9]/);
  assert.match((await store.restorePhoto(png())).id, /^local_/);

  // db mode: the assets store names every upload itself.
  const db = await dbStore(t);
  const up = await db.store.restorePhoto(new Blob([JPEG], { type: 'image/jpeg' }), { id: hex });
  assert.notEqual(up.id, hex);
  assert.deepEqual(db.control.env.blobs.get(up.id).bytes, JPEG);
});

// ---------------------------------------------------------------------------------- mock downloads

test('mock downloads: save records the file with the type of its extension', async () => {
  const { claude, control } = createMockClaude({});
  const downloads = await claude.use('downloads');
  assert.ok(downloads && typeof downloads.save === 'function');
  assert.ok(Object.isFrozen(downloads));
  assert.equal(await claude.use('downloads'), downloads);
  assert.deepEqual(await downloads.save({ filename: 'a.csv', data: '﻿x' }), { status: 'saved' });
  assert.deepEqual(control.saved(), [{ filename: 'a.csv', size: 4, type: 'text/csv' }]);
  assert.equal(await control.savedText(0), '﻿x', 'the BOM is kept');

  const zip = Uint8Array.from([0x50, 0x4b, 5, 6, 0, 0, 255]);
  const name = 'しまいどころ_バックアップ_2026-11-01.zip';
  await downloads.save({ filename: name, data: new Blob([zip], { type: 'application/x-something' }) });
  assert.deepEqual(control.saved()[1], { filename: name, size: zip.length, type: 'application/zip' }, 'MIME from the extension');
  assert.equal(await control.savedBase64(1), Buffer.from(zip).toString('base64'));
  await downloads.save({ filename: 'b.JSON', data: new TextEncoder().encode('{}') });
  const buffer = Uint8Array.from([1, 2, 3]).buffer;
  const viewOfBuffer = new Uint8Array(buffer, 1); // made while the buffer is still the caller's
  await downloads.save({ filename: 'c.txt', data: buffer });
  assert.equal(buffer.byteLength, 0, 'an ArrayBuffer is transferred (detached), as downloads.d.ts says');
  assert.deepEqual(control.saved().slice(2), [{ filename: 'b.JSON', size: 2, type: 'application/json' }, { filename: 'c.txt', size: 3, type: 'text/plain' }]);
  assert.equal(await control.savedText(2), '{}');
  assert.equal(await control.savedText(9), null, 'no such file');

  // Refusals (nothing is recorded).
  for (const filename of ['noext', 'a.exe', 'a.', 'csv']) {
    await assert.rejects(downloads.save({ filename, data: 'x' }), (e) => e.code === 'rejected_extension' && typeof e.message === 'string', filename);
  }
  for (const request of [{ filename: 'a.csv', data: '' }, { filename: 'a.csv' }, { filename: 42, data: 'x' }, { filename: `${'a'.repeat(510)}.csv`, data: 'x' },
    { filename: 'a.csv', data: new Blob([]) }, { filename: 'a.csv', data: 12 }, undefined]) {
    await assert.rejects(downloads.save(request), { code: 'bad_request' }, JSON.stringify(request));
  }
  // Detached data (an ArrayBuffer already handed over, or a view on one) is bad_request too, not a thrown DOMException.
  await assert.rejects(downloads.save({ filename: 'c.txt', data: buffer }), { code: 'bad_request' }, 'the transferred buffer again');
  await assert.rejects(downloads.save({ filename: 'c.txt', data: viewOfBuffer }), { code: 'bad_request' }, 'a view on it');
  await assert.rejects(downloads.save({ filename: 'c.txt', data: new ArrayBuffer(0) }), { code: 'bad_request' }, 'empty');
  control.failNextDownload('rate_limited');
  await assert.rejects(downloads.save({ filename: 'a.csv', data: 'x' }), { code: 'rate_limited' });
  await downloads.save({ filename: 'again.csv', data: 'x' });
  // One prompt at a time: a second save while the first is undecided is refused.
  const first = downloads.save({ filename: 'one.csv', data: '1' });
  await assert.rejects(downloads.save({ filename: 'two.csv', data: '2' }), { code: 'rate_limited' });
  await first;
  assert.deepEqual(control.saved().map((f) => f.filename), ['a.csv', name, 'b.JSON', 'c.txt', 'again.csv', 'one.csv']);
});

test('mock downloads: the viewer can decline every save; downloads:false serves no namespace', async () => {
  const declining = createMockClaude({ downloadsAnswer: 'declined' });
  const downloads = await declining.claude.use('downloads');
  await assert.rejects(downloads.save({ filename: 'a.csv', data: 'x' }), (e) => e.code === 'declined' && typeof e.message === 'string');
  await assert.rejects(downloads.save({ filename: 'a.zip', data: new Blob(['x']) }), { code: 'declined' });
  assert.deepEqual(declining.control.saved(), []);
  const unavailable = createMockClaude({ downloadsAnswer: 'unavailable' });
  await assert.rejects((await unavailable.claude.use('downloads')).save({ filename: 'a.csv', data: 'x' }), { code: 'unavailable' });

  const none = createMockClaude({ downloads: false });
  assert.equal(await none.claude.use('downloads'), null);
  assert.ok(await none.claude.use('db'), 'the other capabilities are still served');
  assert.deepEqual(none.control.saved(), []);
});
