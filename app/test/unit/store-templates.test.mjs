// マイ家具 (templates/{id}, SPEC §13.4) in the store: the fourth collection, in db mode against the mock and in
// local mode.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import '../mock-claude.js';
import { createStore } from '../../js/store.js';
import { createFurniture, templateFromFurniture, validateFurniture } from '../../js/model.js';

const createMockClaude = globalThis.__createMockClaude;
const SEED = JSON.parse(readFileSync(new URL('../fixtures/sample.json', import.meta.url), 'utf8'));
const FAST = { retryMin: 5, retryMax: 10, resubscribeMs: 20 };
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

function memoryStorage() {
  const map = new Map();
  return {
    map,
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); },
  };
}

const bookshelf = () => templateFromFurniture({ ...createFurniture('bookshelf'), name: 'わたしの本棚' });

test('db mode: templates are listed (repaired, oldest first) and ready waits for them', async () => {
  const good = { ...bookshelf(), createdAt: 2, updatedAt: 2 };
  const bad = { name: 7, type: 'nope', width: 'wide', depth: -3, height: 9999, color: 'red', frame: { side: 1 }, partKey: 'main', createdAt: 1 };
  const { claude: inner } = createMockClaude({ seed: { ...SEED, templates: { 't-good': good, 't-bad': bad } } });
  // Holds the templates subscription back until released, so the other three arrive first.
  let release = null;
  const claude = {
    async use(name) {
      const ns = await inner.use(name);
      if (name !== 'db' || !ns) return ns;
      return {
        doc: (p) => ns.doc(p),
        collection(p) {
          const ref = ns.collection(p);
          if (p !== 'templates') return ref;
          return {
            ...ref,
            onSnapshot(next, error) {
              let unsub = () => {};
              release = () => { unsub = ref.onSnapshot(next, error); };
              return () => unsub();
            },
          };
        },
      };
    },
  };
  const store = await createStore({ claude, timing: FAST });
  await sleep(80);
  const early = store.getSnapshot();
  assert.equal(early.ready, false, 'not ready without the templates');
  assert.equal(early.furniture.length, 6, 'the other collections did arrive');
  assert.deepEqual(early.templates, []);
  release();
  const snap = await waitFor(store, (s) => s.ready);
  assert.deepEqual(snap.templates.map((t) => t.id), ['t-bad', 't-good'], 'oldest first');
  const [b, g] = snap.templates;
  assert.equal(g.name, 'わたしの本棚');
  assert.deepEqual(g.layout, good.layout, 'the layout is kept as stored');
  assert.deepEqual([b.name, b.type, b.width, b.depth, b.height, b.color], ['7', 'custom', 60, 5, 600, '#c8a27c'], 'repaired');
  assert.equal('frame' in b || 'partKey' in b, false, 'view-only fields are dropped');
  assert.ok(Object.isFrozen(g) && Object.isFrozen(g.layout.rows[0].cells[0]), 'deep-frozen like every record');
  store.dispose();
});

test('db mode: addTemplate / updateTemplate / deleteTemplate', async () => {
  const { claude, control } = createMockClaude({ seed: SEED });
  const store = await createStore({ claude, timing: FAST });
  await waitFor(store, (s) => s.ready);
  assert.deepEqual(store.getSnapshot().templates, [], 'a database without templates has none');
  const before = Date.now();
  const data = { id: 'ignored', ...bookshelf() };
  const id = await store.addTemplate(data);
  let doc = control.dump()[`templates/${id}`];
  assert.ok(doc, 'stored under templates/<minted id>');
  assert.equal(doc.id, undefined);
  assert.equal(doc.name, 'わたしの本棚');
  assert.ok(doc.createdAt >= before && doc.updatedAt === doc.createdAt);
  assert.deepEqual(validateFurniture({ ...doc, x: 0, z: 0 }), [], 'a template is a valid piece without a place');
  let snap = await waitFor(store, (s) => s.templates.some((t) => t.id === id));
  assert.equal(snap.templates.find((t) => t.id === id).type, 'bookshelf');

  await sleep(2);
  await Promise.all([1, 2, 3, 4].map((i) => store.updateTemplate(id, { name: `本棚${i}`, createdAt: 1 })));
  assert.equal(control.stats.maxConcurrent[`templates/${id}`], 1, 'one write at a time per template');
  doc = control.dump()[`templates/${id}`];
  assert.equal(doc.name, '本棚4', 'applied in call order');
  assert.equal(doc.width, 80, 'update merges');
  assert.ok(doc.updatedAt > doc.createdAt && doc.createdAt !== 1, 'createdAt is never overwritten');
  snap = await waitFor(store, (s) => s.templates.find((t) => t.id === id)?.name === '本棚4');

  await assert.rejects(store.updateTemplate('missing', { name: 'x' }), { code: 'not_found' });
  await store.deleteTemplate(id);
  assert.equal(control.dump()[`templates/${id}`], undefined);
  await waitFor(store, (s) => s.templates.length === 0);
  await store.deleteTemplate(id); // idempotent
  store.dispose();
});

test('db mode: a read-only viewer cannot save templates; a failed write says so in Japanese', async () => {
  const viewer = createMockClaude({ seed: SEED, canWrite: false });
  const ro = await createStore({ claude: viewer.claude, timing: FAST });
  await waitFor(ro, (s) => s.ready);
  await assert.rejects(ro.addTemplate(bookshelf()), { code: 'read_only', message: '閲覧のみのため、変更できません。' });
  ro.dispose();

  const { claude, control } = createMockClaude({ seed: SEED });
  const store = await createStore({ claude, timing: FAST });
  await waitFor(store, (s) => s.ready);
  control.failNext('set', 'quota_exceeded');
  await assert.rejects(store.addTemplate(bookshelf()), { code: 'quota_exceeded', message: '保存容量がいっぱいです。不要な物や写真を削除してください。' });
  control.failNext('set', 'unavailable');
  assert.ok(await store.addTemplate(bookshelf()), 'unavailable is retried once');
  store.dispose();
});

test('local mode: templates are kept with the rest, and older saved data without them still loads', async () => {
  const storage = memoryStorage();
  storage.setItem('shimai.local.v1', JSON.stringify({ rooms: { r1: { name: '寝室', order: 0 } }, furniture: {}, items: {} }));
  const store = await createStore({ claude: null, storage });
  let snap = store.getSnapshot();
  assert.equal(snap.rooms[0].name, '寝室');
  assert.deepEqual(snap.templates, []);

  const id = await store.addTemplate(bookshelf());
  assert.equal(store.getSnapshot().templates[0].id, id);
  await store.updateTemplate(id, { name: '大きな本棚', width: 'wide' });
  snap = store.getSnapshot();
  assert.equal(snap.templates[0].name, '大きな本棚');
  assert.equal(snap.templates[0].width, 80, 'repaired on the way in');
  await assert.rejects(store.updateTemplate('nope', { name: 'x' }), { code: 'not_found' });

  const reopened = await createStore({ claude: null, storage });
  assert.deepEqual(reopened.getSnapshot().templates.map((t) => [t.id, t.name]), [[id, '大きな本棚']], 'persisted');
  assert.equal(reopened.getSnapshot().rooms.length, 1);
  await reopened.deleteTemplate(id);
  assert.deepEqual(reopened.getSnapshot().templates, []);
  assert.deepEqual(JSON.parse(storage.getItem('shimai.local.v1')).templates, {});
});
