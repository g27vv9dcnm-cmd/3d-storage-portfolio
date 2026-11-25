import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import '../mock-claude.js';
import { createStore } from '../../js/store.js';

const createMockClaude = globalThis.__createMockClaude;
const SEED = JSON.parse(readFileSync(new URL('../fixtures/sample.json', import.meta.url), 'utf8'));
const FAST = { retryMin: 5, retryMax: 10, resubscribeMs: 20 };
const QUOTA_MSG = '保存容量がいっぱいです。不要な物や写真を削除してください。';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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

async function dbStore(config = {}, extra = {}, before = () => {}) {
  const { claude, control } = createMockClaude({ seed: SEED, ...config });
  before(control);
  const statuses = [];
  const store = await createStore({ claude, onStatus: (s) => statuses.push(s), timing: FAST, ...extra });
  return { store, control, statuses, claude };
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

const PNG = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0));

test('db mode: ready only after rooms, furniture, items (and templates) all arrive', async () => {
  const { store } = await dbStore();
  assert.equal(store.kind, 'db');
  assert.equal(store.canWrite, true);
  assert.equal(store.canUpload, true);
  const seen = [];
  store.subscribe((s) => seen.push(s));
  assert.equal(seen[0].ready, false, 'subscribe delivers the current snapshot at once');
  const snap = await waitFor(store, (s) => s.ready);
  assert.equal(snap.rooms.length, 1);
  assert.equal(snap.furniture.length, 6);
  assert.equal(snap.items.length, 27);
  for (const s of seen.slice(0, -1)) assert.equal(s.ready, false);
  const chest = snap.furniture.find((f) => f.id === 'f-chest');
  assert.equal(chest.name, 'タンス');
  assert.ok(Object.isFrozen(chest) && Object.isFrozen(chest.layout.rows[0].cells[0]), 'records are deep-frozen');
  assert.deepEqual(snap.items.map((i) => i.id), [...snap.items].sort((a, b) => a.createdAt - b.createdAt).map((i) => i.id));
  assert.equal(store.photoUrl('abc'), '/_blob/abc');
  assert.equal(store.photoUrl(null), '');
  store.dispose();
});

test('db mode: add stamps times, update merges (arrays replace), delete removes', async () => {
  const { store, control } = await dbStore();
  await waitFor(store, (s) => s.ready);
  const before = Date.now();
  const id = await store.addItem({ id: 'ignored', roomId: 'sample-room', furnitureId: 'f-chest', cellId: 'ch2', name: '水着', note: '', photo: null, junk: undefined });
  let doc = control.dump()[`items/${id}`];
  assert.ok(doc, 'stored under the minted id');
  assert.equal(doc.id, undefined);
  assert.equal('junk' in doc, false);
  assert.ok(doc.createdAt >= before && doc.updatedAt === doc.createdAt);
  const snap = await waitFor(store, (s) => s.items.some((i) => i.id === id));
  assert.equal(snap.items.find((i) => i.id === id).name, '水着');

  await sleep(2);
  await store.updateItem(id, { note: '夏用', createdAt: 1 });
  doc = control.dump()[`items/${id}`];
  assert.equal(doc.note, '夏用');
  assert.equal(doc.name, '水着', 'merge keeps other fields');
  assert.ok(doc.updatedAt > doc.createdAt && doc.createdAt !== 1, 'createdAt is never overwritten');

  const rows = [{ h: 1, cells: [{ id: 'ch2', kind: 'shelf', w: 1 }] }];
  await store.updateFurniture('f-chest', { layout: { rows } });
  assert.deepEqual(control.dump()['furniture/f-chest'].layout.rows, rows, 'arrays replace wholesale');

  await store.deleteItem(id);
  assert.equal(control.dump()[`items/${id}`], undefined);
  await waitFor(store, (s) => !s.items.some((i) => i.id === id));
  await store.deleteItem(id); // idempotent
  store.dispose();
});

test('db mode: writes to one document never overlap', async () => {
  const { store, control } = await dbStore();
  await waitFor(store, (s) => s.ready);
  await Promise.all([0, 1, 2, 3, 4].map((i) => store.updateRoom('sample-room', { name: `部屋${i}` })));
  assert.equal(control.stats.maxConcurrent['rooms/sample-room'], 1);
  assert.equal(control.dump()['rooms/sample-room'].name, '部屋4', 'applied in call order');
  store.dispose();
});

test('db mode: deleteItems runs one delete at a time', async () => {
  const { claude: inner } = createMockClaude({ seed: SEED });
  const log = [];
  const claude = {
    async use(name) {
      const ns = await inner.use(name);
      if (name !== 'db' || !ns) return ns;
      return {
        collection: (p) => ns.collection(p),
        doc(p) {
          const ref = ns.doc(p);
          return { ...ref, async delete() { log.push(`+${p}`); await ref.delete(); log.push(`-${p}`); } };
        },
      };
    },
  };
  const store = await createStore({ claude, timing: FAST });
  await waitFor(store, (s) => s.ready);
  await store.deleteItems(['i-001', 'i-002', 'i-003']);
  assert.deepEqual(log, ['+items/i-001', '-items/i-001', '+items/i-002', '-items/i-002', '+items/i-003', '-items/i-003']);
  const snap = await waitFor(store, (s) => s.items.length === 24);
  assert.equal(snap.items.some((i) => i.id === 'i-002'), false);
  store.dispose();
});

test('db mode: unavailable is retried once, then reported in Japanese', async () => {
  const { store, control } = await dbStore();
  await waitFor(store, (s) => s.ready);
  control.failNext('update', 'unavailable');
  await store.updateRoom('sample-room', { name: 'リトライ成功' });
  assert.equal(control.dump()['rooms/sample-room'].name, 'リトライ成功');
  control.failNext('update', 'unavailable', { times: 2 });
  await assert.rejects(store.updateRoom('sample-room', { name: 'x' }), (e) => e.code === 'unavailable' && /通信が不安定なため、保存できませんでした/.test(e.message));
  control.failNext('delete', 'unavailable', { times: 2 });
  await assert.rejects(store.deleteItem('i-001'), (e) => /削除できませんでした/.test(e.message));
  control.failNext('set', 'some_future_code');
  const id = await store.addItem({ name: '未知のコードも1回リトライ', roomId: 'sample-room' });
  assert.ok(control.dump()[`items/${id}`]);
  store.dispose();
});

test('db mode: quota, busy and not-found errors carry user-facing messages', async () => {
  const { store, control } = await dbStore();
  await waitFor(store, (s) => s.ready);
  control.failNext('set', 'quota_exceeded');
  await assert.rejects(store.addItem({ name: 'x' }), { code: 'quota_exceeded', message: QUOTA_MSG });
  control.failNext('update', 'resource_exhausted');
  await assert.rejects(store.updateRoom('sample-room', { name: 'x' }), { code: 'resource_exhausted' });
  await assert.rejects(store.updateItem('does-not-exist', { name: 'x' }), { code: 'not_found' });
  assert.equal(store.canWrite, true, 'a missing document does not make the page read-only');
  store.dispose();
});

test('db mode: a read-only viewer is refused before any write', async () => {
  const { store, control } = await dbStore({ canWrite: false });
  assert.equal(store.canWrite, false);
  assert.equal(store.canUpload, false, 'assets are not granted to viewers');
  await waitFor(store, (s) => s.ready);
  const writes = control.stats.writes;
  await assert.rejects(store.addItem({ name: 'x' }), { code: 'read_only', message: '閲覧のみのため、変更できません。' });
  await assert.rejects(store.uploadPhoto(new Blob([PNG], { type: 'image/png' })), { code: 'not_granted' });
  assert.equal(control.stats.writes, writes);
  store.dispose();
});

test('db mode: unknown permission turns read-only after a refused write', async () => {
  for (const attempt of ['add', 'update']) {
    const { store, statuses } = await dbStore({ canWrite: null, writable: false });
    assert.equal(store.canWrite, true, 'null = unknown: keep the controls');
    await waitFor(store, (s) => s.ready);
    const write = attempt === 'add' ? store.addRoom({ name: '寝室' }) : store.updateRoom('sample-room', { name: '寝室' });
    await assert.rejects(write, { code: 'read_only', message: 'このページを編集する権限がないため、保存できませんでした。' });
    assert.equal(store.canWrite, false);
    assert.deepEqual(statuses, [{ canWrite: false }]);
    await assert.rejects(store.deleteItem('i-001'), { code: 'read_only' });
    store.dispose();
  }
});

test('db mode: revoked access stops writes and reports once', async () => {
  const { store, control, statuses } = await dbStore();
  await waitFor(store, (s) => s.ready);
  control.revoke();
  await sleep(5);
  assert.deepEqual(statuses, [{ revoked: true, canWrite: false }]);
  assert.equal(store.canWrite, false);
  assert.equal(store.revoked, true);
  await assert.rejects(store.updateRoom('sample-room', { name: 'x' }), { code: 'revoked' });
  store.dispose();
});

test('db mode: a dropped subscription is resubscribed, a second failure in a row is reported', async () => {
  const { warn, error } = console;
  console.warn = () => {};
  console.error = () => {};
  try {
    const { store, control, statuses } = await dbStore();
    await waitFor(store, (s) => s.ready);
    control.breakSubscriptions('unavailable');
    assert.equal(control.subscriptionCount(), 0);
    await sleep(FAST.resubscribeMs + 40);
    assert.equal(control.subscriptionCount(), 4, 'resubscribed (rooms, furniture, items, templates)');
    await store.updateRoom('sample-room', { name: '復帰' });
    await waitFor(store, (s) => s.rooms[0].name === '復帰');
    assert.deepEqual(statuses, []);
    store.dispose();

    const second = await dbStore({}, {}, (c) => c.failNext('subscribe', 'unavailable', { times: 2, path: 'items' }));
    await sleep(FAST.resubscribeMs + 60);
    assert.equal(second.statuses.length, 1);
    assert.equal(second.statuses[0].error.code, 'unavailable');
    assert.match(second.statuses[0].error.message, /読み込めませんでした/);
    assert.equal(second.store.getSnapshot().ready, false);
    second.store.dispose();

    const third = await dbStore({}, {}, (c) => c.failNext('subscribe', 'unavailable', { path: 'furniture' }));
    const snap = await waitFor(third.store, (s) => s.ready);
    assert.equal(snap.furniture.length, 6, 'recovered after one retry');
    assert.deepEqual(third.statuses, []);
    third.store.dispose();

    const fourth = await dbStore({}, {}, (c) => c.failNext('subscribe', 'invalid_argument', { path: 'rooms' }));
    await sleep(30);
    assert.equal(fourth.statuses[0]?.error.code, 'invalid_argument', 'non-transient errors are not retried');
    fourth.store.dispose();
  } finally {
    Object.assign(console, { warn, error });
  }
});

test('db mode: dropped subscriptions keep retrying with backoff; own writes still show while they are down', async () => {
  const { warn } = console;
  console.warn = () => {};
  try {
    const timing = { ...FAST, backoffMs: [80, 120] };
    const { store, control, statuses } = await dbStore({}, { timing });
    await waitFor(store, (s) => s.ready);
    control.failNext('subscribe', 'unavailable', { times: 2, path: 'items' });
    control.breakSubscriptions('some_future_code');
    await sleep(FAST.resubscribeMs + 20);
    assert.deepEqual(statuses, [{ live: false }], 'reported once the retry fails too');
    assert.equal(control.subscriptionCount(), 3, 'rooms, furniture and templates are back, items is waiting');
    const id = await store.addItem({ name: '通信が切れている間の物', roomId: 'sample-room' });
    assert.ok(store.getSnapshot().items.some((i) => i.id === id), 'read back after the write');
    const deadline = Date.now() + 2000;
    while (statuses.length < 2 && Date.now() < deadline) await sleep(10);
    assert.deepEqual(statuses, [{ live: false }, { live: true }], 'back after the backoff');
    assert.equal(control.subscriptionCount(), 4);
    await store.updateItem(id, { note: 'ライブ' });
    await waitFor(store, (s) => s.items.find((i) => i.id === id)?.note === 'ライブ');
    store.dispose();
  } finally {
    console.warn = warn;
  }
});

test('db mode: records are repaired on the way in', async () => {
  const seed = { rooms: { r: { name: 12, width: 'wide' } }, furniture: {}, items: { i: { name: null, note: { a: 1 }, roomId: 'r' } } };
  const { claude } = createMockClaude({ seed });
  const store = await createStore({ claude, timing: FAST });
  const snap = await waitFor(store, (s) => s.ready);
  assert.equal(snap.rooms[0].name, '12');
  assert.equal(snap.rooms[0].width, 360);
  assert.deepEqual([snap.items[0].name, snap.items[0].note, snap.items[0].photo], ['', '', null]);
  store.dispose();
});

test('db mode: photos upload as-is when this runtime cannot decode them', async () => {
  const { store, control } = await dbStore();
  const res = await store.uploadPhoto(new Blob([PNG], { type: 'image/png' }));
  assert.match(res.id, /^[0-9a-f]{32}$/);
  assert.equal(res.url, `/_blob/${res.id}`);
  assert.equal(control.env.blobs.get(res.id).type, 'image/png');
  const jpg = await store.uploadPhoto(new File([PNG], 'IMG_0001.JPG', { type: '' }));
  assert.equal(control.env.blobs.get(jpg.id).type, 'image/jpeg', 'type inferred from the file name');
  control.failNext('upload', 'store_unavailable');
  assert.ok((await store.uploadPhoto(new Blob([PNG], { type: 'image/png' }))).id, 'store_unavailable retried once');
  await store.deletePhoto(res.id);
  assert.equal(control.env.blobs.has(res.id), false);
  await store.deletePhoto(null);
  await assert.rejects(store.uploadPhoto(new Blob(['hello'], { type: 'text/plain' })),
    { code: 'unsupported_type', message: 'この形式の画像は使えません。JPEG・PNG・WebP・GIFの写真を選んでください。' });
  await assert.rejects(store.uploadPhoto(new Blob([], { type: 'image/png' })), { code: 'invalid_request' });
  await assert.rejects(store.uploadPhoto('not a file'), { code: 'invalid_request' });
  await assert.rejects(store.uploadPhoto(new Blob([new Uint8Array(21 * 1024 * 1024)], { type: 'image/png' })), { code: 'too_large' });
  control.failNext('upload', 'quota_or_state');
  await assert.rejects(store.uploadPhoto(new Blob([PNG], { type: 'image/png' })), { code: 'quota_or_state', message: '写真の保存容量がいっぱいです。不要な写真を削除してください。' });
  control.failNext('deleteAsset', 'rate_limited');
  await assert.rejects(store.deletePhoto(jpg.id), { code: 'rate_limited' });
  store.dispose();
});

test('db mode without the assets capability cannot upload', async () => {
  const { store } = await dbStore({ assets: false });
  assert.equal(store.canUpload, false);
  assert.equal(store.canWrite, true);
  await assert.rejects(store.uploadPhoto(new Blob([PNG], { type: 'image/png' })), { code: 'not_granted', message: '写真の追加は編集できる人だけが使えます。' });
  store.dispose();
});

test('local mode when there is no db (absent, null, throwing or rejecting use())', async () => {
  const variants = [
    undefined,
    {},
    { use: async () => null },
    { use() { throw new Error('boom'); } },
    { use: () => Promise.reject(new Error('nope')) },
  ];
  const warn = console.warn;
  console.warn = () => {};
  try {
    for (const claude of variants) {
      const store = await createStore({ claude, storage: memoryStorage() });
      assert.equal(store.kind, 'local');
      assert.equal(store.canWrite, true);
      assert.equal(store.canUpload, true);
      assert.deepEqual(store.getSnapshot(), { ready: true, rooms: [], furniture: [], items: [], templates: [] }, 'starts empty');
    }
  } finally {
    console.warn = warn;
  }
  const { claude } = createMockClaude({ db: false });
  assert.equal((await createStore({ claude, storage: memoryStorage() })).kind, 'local');
});

test('local mode: CRUD, merge semantics and persistence across reloads', async () => {
  const storage = memoryStorage();
  const store = await createStore({ claude: null, storage });
  const seen = [];
  store.subscribe((s) => seen.push(s));
  const roomId = await store.addRoom({ name: '寝室', width: 300, depth: 250, height: 240, floor: 'tatami', order: 0 });
  const fid = await store.addFurniture({ roomId, name: '本棚', layout: { rows: [{ h: 1, cells: [{ id: 'a', kind: 'shelf', w: 1 }] }] } });
  const iid = await store.addItem({ roomId, furnitureId: fid, cellId: 'a', name: '辞書', note: '', photo: null });
  assert.equal(seen.at(-1).items[0].name, '辞書', 'listeners hear about a write before it resolves');
  await store.updateFurniture(fid, { layout: { rows: [] }, name: '大きな本棚' });
  await store.updateRoom(roomId, { floor: 'gray' });
  await assert.rejects(store.updateItem('nope', { name: 'x' }), { code: 'not_found' });
  const snap = store.getSnapshot();
  assert.deepEqual(snap.furniture[0].layout.rows, []);
  assert.equal(snap.rooms[0].floor, 'gray');
  assert.equal(snap.rooms[0].name, '寝室');
  assert.ok(Object.isFrozen(snap.items[0]));
  assert.ok(storage.getItem('shimai.local.v1'));

  const reopened = await createStore({ claude: null, storage });
  const again = reopened.getSnapshot();
  assert.equal(again.items[0].id, iid);
  assert.equal(again.furniture[0].name, '大きな本棚');
  await reopened.deleteItems([iid]);
  await reopened.deleteFurniture(fid);
  await reopened.deleteRoom(roomId);
  assert.deepEqual(reopened.getSnapshot(), { ready: true, rooms: [], furniture: [], items: [], templates: [] });
});

test('local mode: photos as data URLs, quota errors leave data untouched', async () => {
  const storage = memoryStorage({ quota: 4000 });
  const store = await createStore({ claude: null, storage });
  const photo = await store.uploadPhoto(new Blob([PNG], { type: 'image/png' }));
  assert.match(photo.url, /^data:image\/png;base64,/);
  assert.equal(store.photoUrl(photo.id), photo.url);
  const fresh = await createStore({ claude: null, storage });
  assert.equal(fresh.photoUrl(photo.id), photo.url, 'readable after a reload');
  await store.deletePhoto(photo.id);
  assert.equal(store.photoUrl(photo.id), '');
  assert.equal(storage.getItem(`shimai.photo.${photo.id}`), null);

  const id = await store.addItem({ name: 'ok' });
  await assert.rejects(store.addItem({ name: 'x'.repeat(5000) }),
    { code: 'quota_exceeded', message: 'この端末の保存容量がいっぱいです。不要な物や写真を削除してください。' });
  assert.deepEqual(store.getSnapshot().items.map((i) => i.id), [id]);
  await assert.rejects(store.uploadPhoto(new Blob([new Uint8Array(3000)], { type: 'image/png' })), { code: 'quota_exceeded' });
  await assert.rejects(store.uploadPhoto(new Blob([new Uint8Array(2 * 1024 * 1024)], { type: 'image/jpeg' })), { code: 'too_large' });
});

test('local mode: unreadable data is backed up, not lost', async () => {
  const storage = memoryStorage();
  storage.setItem('shimai.local.v1', '{broken');
  const error = console.error;
  console.error = () => {};
  try {
    const store = await createStore({ claude: null, storage });
    assert.deepEqual(store.getSnapshot().rooms, []);
    assert.equal(storage.getItem('shimai.local.v1.broken'), '{broken');
  } finally {
    console.error = error;
  }
});

test('local mode without any storage still works for this visit', async () => {
  const store = await createStore({ claude: null, storage: null });
  assert.equal(store.kind, 'local');
  assert.equal(store.persistent, false);
  const id = await store.addRoom({ name: '仮の部屋' });
  assert.equal(store.getSnapshot().rooms[0].id, id);
});

test('unsubscribe stops deliveries', async () => {
  const store = await createStore({ claude: null, storage: memoryStorage() });
  let calls = 0;
  const unsub = store.subscribe(() => { calls += 1; });
  await store.addRoom({ name: 'a' });
  unsub();
  await store.addRoom({ name: 'b' });
  assert.equal(calls, 2);
});
