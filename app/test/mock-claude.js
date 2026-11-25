/* Test double for the claude.ai capability runtime: window.claude.use('db' | 'assets' | 'user' | 'downloads').
 * Follows the d.ts contracts: frozen namespaces, memoized use() for served names, path-grammar TypeErrors,
 * async first onSnapshot delivery with docChanges(), unchanged documents keep their snapshot object,
 * update() rejects invalid_argument on a missing document, doc() mints ids, at most 64 subscriptions.
 * downloads.save({ filename, data }) resolves { status: 'saved' } and records the file as a Blob typed from its
 * extension; it rejects rejected_extension (no allowlisted extension), bad_request (bad filename, empty or unknown
 * data) and rate_limited (another save still undecided), like downloads.d.ts.
 *
 * Browser: a Playwright init script, added after `window.__MOCK_CLAUDE__ = {...}` (see test/browser.mjs).
 *   config: { db, user: boolean (false → use() resolves null),
 *             assets?: boolean (default: served unless canWrite === false, like the real editor-only grant),
 *             downloads?: boolean (default true; false → use('downloads') resolves null),
 *             downloadsDelayMs?: number (ms use('downloads') takes to answer, either way; default useDelay;
 *               answerDownloads() makes a pending answer come at once),
 *             downloadsAnswer?: 'save' (default) | an error code every save then rejects with (e.g. 'declined'),
 *             canWrite: true | false | null (what user.can('data.write') answers; null = "unknown"),
 *             writable?: boolean (whether writes succeed; default canWrite !== false),
 *             seed?: { rooms, furniture, items } (loaded only while the mock db was never created),
 *             useDelay?: 30, writeLatency?: 8, snapshotDelay?: 12 (ms; a save prompt stays open writeLatency ms),
 *             lateSnapshots?: false (true: listeners hear about a write only after it resolves) }
 *   `window.__MOCK_CLAUDE__ = null` (or { absent: true }) installs nothing, like a page with no window.claude.
 *   Documents persist in localStorage, one key per document ("__mockdb__/<path>"; "__mockdb__" marks a database that
 *   was created), so pages of one context writing at the same time lose none of each other's writes; they sync
 *   across those pages via `storage` events.
 *   Test controls: window.__mockClaude = { failNext(op, code, {times, path}), clearFailures(), breakSubscriptions(code),
 *   revoke(), setWritable(bool), stats ({ writes, uploads (assets.upload calls), … }), subscriptionCount(), dump(), reset(),
 *   failNextDownload(code) (the next save rejects with it, once), answerDownloads(), saved() → [{ filename, size, type }],
 *   savedText(i) → Promise<string|null> (UTF-8, a BOM kept), savedBase64(i) → Promise<string|null> }.
 *   ops for failNext: 'set' | 'update' | 'delete' | 'get' | 'subscribe' | 'upload' | 'listAssets' | 'deleteAsset' | '*'
 *   ('subscribe' terminates the next onSnapshot on that path through its error callback).
 * Node: `await import('../mock-claude.js')`, then `globalThis.__createMockClaude(config, env?)` → { claude, control }
 *   (env defaults to an in-memory one; `control.env.blobs` holds uploaded bytes).
 */
(function () {
  'use strict';
  const G = globalThis;
  const DB_KEY = '__mockdb__';          // the database was created (seeded or written to)
  const DOC_PREFIX = '__mockdb__/';      // + a document path → its JSON
  const ASSET_KEY = '__mockassets__';
  const SEGMENT = /^[A-Za-z0-9_\-.~:@+]+$/;
  const META = Object.freeze({ fromCache: false, hasPendingWrites: false });
  const OPS = new Set(['==', '!=', '<', '<=', '>', '>=', 'in', 'not-in', 'array-contains']);
  const ACCEPTED = new Set([
    'image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/svg+xml', 'video/mp4', 'video/webm',
    'application/pdf', 'font/woff2', 'font/woff', 'font/ttf', 'font/otf',
    'text/csv', 'text/markdown', 'application/json', 'text/plain', 'text/css', 'text/javascript',
  ]);
  const TEXT_TYPES = new Set(['text/csv', 'text/markdown', 'application/json', 'text/plain', 'text/css', 'text/javascript']);
  // downloads.d.ts: the extensions a save may carry, and the MIME type each one is saved with.
  const DOWNLOAD_TYPES = Object.freeze({
    gif: 'image/gif', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', mp4: 'video/mp4',
    webm: 'video/webm', mov: 'video/quicktime', txt: 'text/plain', json: 'application/json', md: 'text/markdown',
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', epub: 'application/epub+zip',
    csv: 'text/csv', ttf: 'font/ttf', html: 'text/html', svg: 'image/svg+xml', pdf: 'application/pdf',
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', zip: 'application/zip',
    fig: 'application/octet-stream',
  });
  const USER_ID = 'u_mockviewer';
  const AVATAR = 'data:image/svg+xml,' + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><circle cx="16" cy="16" r="16" fill="#8a94a6"/></svg>');
  const MiB = 1024 * 1024;

  const encoder = new TextEncoder();
  const utf8 = (s) => encoder.encode(s).length;
  const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const err = (code, message) => ({ code, message: message || code });
  const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

  function isPlainObject(v) {
    if (v === null || typeof v !== 'object' || Array.isArray(v)) return false;
    const proto = Object.getPrototypeOf(v);
    return proto === Object.prototype || proto === null;
  }

  function deepFreeze(v) {
    if (v && typeof v === 'object' && !Object.isFrozen(v)) {
      Object.freeze(v);
      for (const k of Object.keys(v)) deepFreeze(v[k]);
    }
    return v;
  }

  function mergeDeep(base, patch) {
    const out = Object.assign({}, base);
    for (const k of Object.keys(patch)) {
      const v = patch[k];
      out[k] = isPlainObject(v) && isPlainObject(base[k]) ? mergeDeep(base[k], v) : v;
    }
    return out;
  }

  function randomChars(n, alphabet) {
    const bytes = new Uint8Array(n);
    G.crypto.getRandomValues(bytes);
    let s = '';
    for (const b of bytes) s += alphabet[b % alphabet.length];
    return s;
  }
  const autoId = () => randomChars(20, 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789');
  const hex32 = () => randomChars(32, '0123456789abcdef');

  function checkPath(path, kind) {
    if (typeof path !== 'string' || path === '') throw new TypeError(`${kind} path must be a non-empty string`);
    if (utf8(path) > 1000) throw new TypeError('path is longer than 1000 bytes');
    const segs = path.split('/');
    if (segs.length > 16) throw new TypeError(`path has ${segs.length} segments; at most 16 are allowed`);
    for (const s of segs) {
      if (!s) throw new TypeError(`path "${path}" has an empty segment`);
      if (s === '.' || s === '..' || !SEGMENT.test(s)) {
        throw new TypeError(`path segment "${s}" may only use letters, digits and _ - . ~ : @ +`);
      }
      if (utf8(s) > 200) throw new TypeError('path segment is longer than 200 bytes');
    }
    const even = segs.length % 2 === 0;
    if (kind === 'document' && !even) {
      throw new TypeError(`a document path needs an even number of segments; "${path}" has ${segs.length}`);
    }
    if (kind === 'collection' && even) {
      throw new TypeError(`a collection path needs an odd number of segments; "${path}" has ${segs.length}`);
    }
  }

  function checkBody(body) {
    if (!isPlainObject(body)) return 'the document body must be a plain JSON object';
    let problem = null;
    const walk = (v, depth, where) => {
      if (problem) return;
      if (depth > 32) { problem = 'the document is nested deeper than 32 levels'; return; }
      if (v === null || typeof v === 'string' || typeof v === 'boolean') return;
      if (typeof v === 'number') { if (!Number.isFinite(v)) problem = `non-finite number at ${where}`; return; }
      if (Array.isArray(v)) { v.forEach((x, i) => walk(x, depth + 1, `${where}[${i}]`)); return; }
      if (isPlainObject(v)) {
        for (const k of Object.keys(v)) walk(v[k], depth + 1, where ? `${where}.${k}` : k);
        return;
      }
      problem = `unsupported value (${typeof v}) at ${where || 'the top level'}`;
    };
    walk(body, 1, '');
    if (problem) return problem;
    if (utf8(JSON.stringify(body)) > 256 * 1024) return 'the document is larger than 256 KiB';
    return null;
  }

  function sameValue(a, b) {
    if (a === b) return true;
    if (a && b && typeof a === 'object' && typeof b === 'object') return JSON.stringify(a) === JSON.stringify(b);
    return false;
  }

  function matches(data, f) {
    const v = data[f.field];
    switch (f.op) {
      case '==': return sameValue(v, f.value);
      case '!=': return v !== undefined && !sameValue(v, f.value);
      case '<': return v !== undefined && v < f.value;
      case '<=': return v !== undefined && v <= f.value;
      case '>': return v !== undefined && v > f.value;
      case '>=': return v !== undefined && v >= f.value;
      case 'in': return f.value.some((x) => sameValue(v, x));
      case 'not-in': return v !== undefined && !f.value.some((x) => sameValue(v, x));
      case 'array-contains': return Array.isArray(v) && v.some((x) => sameValue(x, f.value));
      default: return false;
    }
  }

  function compareField(a, b, order) {
    const va = a[order.field], vb = b[order.field];
    if (va === undefined && vb === undefined) return 0;
    if (va === undefined) return 1; // missing fields sort last
    if (vb === undefined) return -1;
    let c;
    if (typeof va === typeof vb && (typeof va === 'number' || typeof va === 'string' || typeof va === 'boolean')) c = cmp(va, vb);
    else c = cmp(typeof va, typeof vb);
    return order.dir === 'desc' ? -c : c;
  }

  function memoryEnv() {
    const map = new Map();
    const blobs = new Map();
    return {
      storage: {
        get: (k) => (map.has(k) ? map.get(k) : null),
        set: (k, v) => { map.set(k, String(v)); },
        remove: (k) => { map.delete(k); },
        keys: () => [...map.keys()],
      },
      onExternalChange: null,
      blobs,
      async putBlob(id, blob, type) { blobs.set(id, { type, bytes: new Uint8Array(await blob.arrayBuffer()) }); },
      async deleteBlob(id) { return blobs.delete(id); },
    };
  }

  function browserEnv() {
    let ls = null;
    try {
      ls = G.localStorage;
      ls.setItem('__mock_probe__', '1');
      ls.removeItem('__mock_probe__');
    } catch {
      ls = null; // opaque origins (about:blank) have no storage
    }
    const mem = memoryEnv();
    return {
      storage: ls
        ? {
          get: (k) => ls.getItem(k),
          set: (k, v) => ls.setItem(k, v),
          remove: (k) => ls.removeItem(k),
          keys: () => Array.from({ length: ls.length }, (_, i) => ls.key(i)).filter((k) => k !== null),
        }
        : mem.storage,
      onExternalChange: ls
        ? (cb) => G.addEventListener('storage', (e) => {
          if (e.key === null || e.key === DB_KEY || e.key.startsWith(DOC_PREFIX)) cb();
        })
        : null,
      async putBlob(id, blob, type) {
        const res = await fetch('/_blob/' + id, { method: 'PUT', headers: { 'content-type': type }, body: blob });
        if (!res.ok) throw new Error(`blob upload failed with HTTP ${res.status}`);
      },
      async deleteBlob(id) {
        const res = await fetch('/_blob/' + id, { method: 'DELETE' });
        if (!res.ok) return false;
        const body = await res.json().catch(() => ({}));
        return !!body.deleted;
      },
    };
  }

  function createMockClaude(config, env) {
    const cfg = Object.assign(
      { db: true, user: true, canWrite: true, useDelay: 30, writeLatency: 8, snapshotDelay: 12, lateSnapshots: false },
      config || {},
    );
    env = env || memoryEnv();
    const canWriteAnswer = cfg.canWrite === undefined ? true : cfg.canWrite; // true | false | null
    let writable = cfg.writable !== undefined ? !!cfg.writable : canWriteAnswer !== false;
    const canEdit = cfg.canEdit !== undefined ? !!cfg.canEdit : canWriteAnswer !== false;
    const isOwner = cfg.isOwner !== undefined ? !!cfg.isOwner : canEdit;
    let revoked = false;
    const failures = [];
    const pendingDownloads = []; // use('downloads') calls still waiting for their answer
    const stats = { writes: 0, uploads: 0, inflight: {}, maxConcurrent: {} };

    // ------------------------------------------------------------------------------- documents
    const docs = new Map(); // path → { json, data, version, snap }
    let versionCounter = 0;
    const idOf = (p) => p.slice(p.lastIndexOf('/') + 1);
    const parentOf = (p) => p.slice(0, p.lastIndexOf('/'));

    function readAll() {
      const all = {};
      for (const key of env.storage.keys()) {
        if (!key.startsWith(DOC_PREFIX)) continue;
        try {
          const v = JSON.parse(env.storage.get(key));
          if (isPlainObject(v)) all[key.slice(DOC_PREFIX.length)] = v;
        } catch { /* not one of ours */ }
      }
      return all;
    }
    const makeEntry = (json) => ({ json, data: deepFreeze(JSON.parse(json)), version: ++versionCounter, snap: null });

    function syncFromStorage() {
      const all = readAll();
      const changed = [];
      for (const p of Object.keys(all)) {
        const json = JSON.stringify(all[p]);
        const cur = docs.get(p);
        if (!cur || cur.json !== json) { docs.set(p, makeEntry(json)); changed.push(p); }
      }
      for (const p of [...docs.keys()]) if (!(p in all)) { docs.delete(p); changed.push(p); }
      return changed;
    }

    // One key per document: a write never reads and writes back the others (another page may be writing them).
    function persist(path, body) {
      if (body) env.storage.set(DOC_PREFIX + path, JSON.stringify(body));
      else env.storage.remove(DOC_PREFIX + path);
      if (env.storage.get(DB_KEY) === null) env.storage.set(DB_KEY, '1');
    }

    function applyLocal(path, body) {
      if (!body) return docs.delete(path);
      const json = JSON.stringify(body);
      if (docs.get(path)?.json === json) return false;
      docs.set(path, makeEntry(json));
      return true;
    }

    // A database kept the old way (all documents as one JSON under DB_KEY) is split into its documents.
    const legacy = env.storage.get(DB_KEY);
    if (legacy && legacy.trim().startsWith('{')) {
      try {
        const all = JSON.parse(legacy);
        if (isPlainObject(all)) for (const p of Object.keys(all)) env.storage.set(DOC_PREFIX + p, JSON.stringify(all[p]));
      } catch { /* unreadable: an empty database */ }
      env.storage.set(DB_KEY, '1');
    }
    // Seed a database that was never created (reset() removes it again); deleting every document does not reseed.
    if (cfg.seed && env.storage.get(DB_KEY) === null) {
      for (const coll of Object.keys(cfg.seed)) {
        const byId = cfg.seed[coll];
        if (!isPlainObject(byId)) continue;
        for (const id of Object.keys(byId)) env.storage.set(`${DOC_PREFIX}${coll}/${id}`, JSON.stringify(byId[id]));
      }
      env.storage.set(DB_KEY, '1');
    }
    syncFromStorage();
    if (env.onExternalChange) {
      env.onExternalChange(() => {
        const changed = syncFromStorage();
        if (changed.length) notify(changed);
      });
    }

    function docSnap(path) {
      const e = docs.get(path);
      if (!e) return Object.freeze({ id: idOf(path), exists: false, data: () => undefined, metadata: META });
      if (!e.snap) e.snap = Object.freeze({ id: idOf(path), exists: true, data: () => e.data, metadata: META });
      return e.snap;
    }

    function evaluate(q) {
      const rows = [];
      for (const [p, e] of docs) {
        if (parentOf(p) !== q.path) continue;
        if (!q.filters.every((f) => matches(e.data, f))) continue;
        rows.push({ id: idOf(p), version: e.version, snap: docSnap(p), data: e.data });
      }
      rows.sort(q.order ? (a, b) => compareField(a.data, b.data, q.order) || cmp(a.id, b.id) : (a, b) => cmp(a.id, b.id));
      return q.limit ? rows.slice(0, q.limit) : rows;
    }

    function diffRows(prev, next) {
      const changes = [];
      const nextIdx = new Map(next.map((r, i) => [r.id, i]));
      const prevIdx = new Map(prev.map((r, i) => [r.id, i]));
      prev.forEach((r, i) => {
        if (!nextIdx.has(r.id)) changes.push({ type: 'removed', doc: r.snap, oldIndex: i, newIndex: -1 });
      });
      next.forEach((r, i) => {
        const oi = prevIdx.get(r.id);
        if (oi === undefined) changes.push({ type: 'added', doc: r.snap, oldIndex: -1, newIndex: i });
        else if (prev[oi].version !== r.version) changes.push({ type: 'modified', doc: r.snap, oldIndex: oi, newIndex: i });
      });
      return changes;
    }

    function querySnapshot(rows, changes) {
      const list = Object.freeze(rows.map((r) => r.snap));
      const frozenChanges = Object.freeze(changes.map((c) => Object.freeze(c)));
      return Object.freeze({
        docs: list, size: list.length, empty: list.length === 0, docChanges: () => frozenChanges, metadata: META,
      });
    }

    function takeFailure(op, path) {
      const i = failures.findIndex((f) => (f.op === op || f.op === '*') && (!f.path || f.path === path));
      if (i < 0) return null;
      const f = failures[i];
      f.times -= 1;
      if (f.times <= 0) failures.splice(i, 1);
      return err(f.code, `injected ${f.code}`);
    }

    function read(op, path, fn) {
      return new Promise((resolve, reject) => {
        const injected = takeFailure(op, path);
        setTimeout(() => {
          if (revoked) return reject(err('revoked', 'access to this artifact was withdrawn'));
          if (injected) return reject(injected);
          try { resolve(fn()); } catch (e) { reject(e); }
        }, cfg.writeLatency);
      });
    }

    function write(op, path, body) {
      stats.inflight[path] = (stats.inflight[path] || 0) + 1;
      stats.maxConcurrent[path] = Math.max(stats.maxConcurrent[path] || 0, stats.inflight[path]);
      const settle = () => { stats.inflight[path] -= 1; };
      return new Promise((resolve, reject) => {
        const fail = (e) => setTimeout(() => { settle(); reject(e); }, cfg.writeLatency);
        if (revoked) return fail(err('revoked', 'access to this artifact was withdrawn'));
        const injected = takeFailure(op, path);
        if (injected) return fail(injected);
        if (!writable) return fail(err('invalid_argument', 'this viewer may not write this document'));
        let next = null;
        if (op !== 'delete') {
          const problem = checkBody(body);
          if (problem) return fail(err('invalid_argument', problem));
          // Merge against the stored copy, not this page's cache: another tab may have written since.
          const stored = readAll()[path];
          if (op === 'update' && !isPlainObject(stored)) return fail(err('invalid_argument', `update() needs an existing document (${path})`));
          next = op === 'update' ? mergeDeep(stored, body) : JSON.parse(JSON.stringify(body));
          const after = checkBody(next);
          if (after) return fail(err('invalid_argument', after));
        }
        try {
          persist(path, next);
        } catch {
          return fail(err('quota_exceeded', 'the mock database storage is full'));
        }
        stats.writes += 1;
        const changed = applyLocal(path, next);
        if (changed && !cfg.lateSnapshots) notify([path]); // latency compensation: listeners first
        setTimeout(() => {
          settle();
          resolve();
          if (changed && cfg.lateSnapshots) notify([path]);
        }, cfg.writeLatency);
      });
    }

    // ------------------------------------------------------------------------------- listeners
    const listeners = new Set();

    function reportTerminal(e) {
      if (typeof G.reportError === 'function') G.reportError(Object.assign(new Error(e.message), { code: e.code }));
      else console.error('[mock db] terminal subscription error', e);
    }

    function terminate(L, e) {
      if (!L.active) return;
      L.active = false;
      listeners.delete(L);
      clearTimeout(L.timer);
      if (L.error) L.error(e);
      else reportTerminal(e);
    }

    function deliver(L) {
      L.timer = null;
      if (!L.active) return;
      const first = !L.delivered;
      L.delivered = true;
      let payload;
      if (L.target.kind === 'doc') {
        const e = docs.get(L.target.path);
        const key = e ? e.version : 0;
        if (!first && key === L.prev) return;
        L.prev = key;
        payload = docSnap(L.target.path);
      } else {
        const rows = evaluate(L.target.q);
        const prev = L.prev || [];
        const changes = diffRows(prev, rows);
        const sameOrder = prev.length === rows.length && prev.every((r, i) => r.id === rows[i].id);
        if (!first && !changes.length && sameOrder) return;
        L.prev = rows;
        payload = querySnapshot(rows, changes);
      }
      try {
        L.next(payload);
      } catch (e) {
        setTimeout(() => { throw e; }, 0); // a throwing listener surfaces like any uncaught error
      }
    }

    function subscribe(target, next, error) {
      if (typeof next !== 'function') throw new TypeError('onSnapshot(next) needs a callback');
      const L = { target, next, error: typeof error === 'function' ? error : null, prev: null, active: true, delivered: false, timer: null };
      const unsubscribe = () => {
        L.active = false;
        listeners.delete(L);
        clearTimeout(L.timer);
      };
      let refusal = null;
      if (revoked) refusal = err('revoked', 'access to this artifact was withdrawn');
      else if (target.kind === 'query' && target.q.problem) refusal = err('invalid_argument', target.q.problem);
      else if (listeners.size >= 64) refusal = err('resource_exhausted', 'at most 64 active subscriptions per view');
      else refusal = takeFailure('subscribe', target.kind === 'doc' ? target.path : target.q.path);
      if (refusal) {
        setTimeout(() => terminate(L, refusal), 0);
        return unsubscribe;
      }
      listeners.add(L);
      L.timer = setTimeout(() => deliver(L), cfg.snapshotDelay);
      return unsubscribe;
    }

    function notify(paths) {
      for (const L of listeners) {
        if (!L.active || !L.delivered || L.timer) continue; // the pending delivery will carry it
        const hit = L.target.kind === 'doc'
          ? paths.includes(L.target.path)
          : paths.some((p) => parentOf(p) === L.target.q.path);
        if (hit) L.timer = setTimeout(() => deliver(L), 0);
      }
    }

    // ---------------------------------------------------------------------------------- refs
    function makeQuery(path, filters, order, limit, problem) {
      const q = { path, filters, order, limit, problem };
      return Object.freeze({
        where(field, op, value) {
          let p = problem;
          if (!p && filters.length >= 10) p = 'at most 10 filters per query';
          if (!p && (typeof field !== 'string' || !field)) p = 'where() needs a field name';
          if (!p && !OPS.has(op)) p = `unsupported operator "${op}"`;
          if (!p && (op === 'in' || op === 'not-in') && (!Array.isArray(value) || value.length > 30)) {
            p = `"${op}" takes an array of at most 30 values`;
          }
          return makeQuery(path, filters.concat([{ field, op, value }]), order, limit, p);
        },
        orderBy(field, dir = 'asc') {
          let p = problem;
          if (!p && order) p = 'only one orderBy() per query';
          if (!p && dir !== 'asc' && dir !== 'desc') p = 'orderBy() direction must be "asc" or "desc"';
          return makeQuery(path, filters, { field, dir }, limit, p);
        },
        limit(n) {
          const p = problem || (!Number.isInteger(n) || n < 1 || n > 1000 ? 'limit() takes an integer from 1 to 1000' : null);
          return makeQuery(path, filters, order, n, p);
        },
        get() {
          return read('get', path, () => {
            if (q.problem) throw err('invalid_argument', q.problem);
            const rows = evaluate(q);
            return querySnapshot(rows, diffRows([], rows));
          });
        },
        onSnapshot(next, error) {
          return subscribe({ kind: 'query', q }, next, error);
        },
      });
    }

    const leases = new Map();
    function acquire(path, opts) {
      return read('acquire', path, () => {
        if (!opts || typeof opts.holder !== 'string' || !opts.holder) throw err('invalid_argument', 'acquire() needs a holder');
        const now = Date.now();
        const ttl = Math.min(600000, Math.max(1000, opts.ttlMs || 30000));
        const cur = leases.get(path);
        if (cur && cur.expires > now && cur.holder !== opts.holder) {
          return Object.freeze({ acquired: false, expiresAt: new Date(cur.expires).toISOString() });
        }
        const lease = { holder: opts.holder, expires: now + ttl };
        leases.set(path, lease);
        if (isPlainObject(opts.data)) {
          const next = mergeDeep(docs.get(path)?.data || {}, opts.data);
          persist(path, next);
          if (applyLocal(path, next)) notify([path]);
        }
        return Object.freeze({
          acquired: true, version: docs.get(path)?.version ?? 0, expiresAt: new Date(lease.expires).toISOString(), holder: opts.holder,
        });
      });
    }

    function docRef(path) {
      checkPath(path, 'document');
      return Object.freeze({
        id: idOf(path),
        path,
        get: () => read('get', path, () => docSnap(path)),
        set: (data) => write('set', path, data),
        update: (data) => write('update', path, data),
        delete: () => write('delete', path),
        acquire: (opts) => acquire(path, opts),
        onSnapshot: (next, error) => subscribe({ kind: 'doc', path }, next, error),
        collection: (sub) => collRef(`${path}/${sub}`),
      });
    }

    function collRef(path) {
      checkPath(path, 'collection');
      return Object.freeze(Object.assign({}, makeQuery(path, [], null, 0, null), {
        path,
        doc: (id) => docRef(`${path}/${id === undefined ? autoId() : id}`),
        add(data) {
          const ref = docRef(`${path}/${autoId()}`);
          return ref.set(data).then(() => ref);
        },
      }));
    }

    const dbNs = Object.freeze({ doc: (path) => docRef(path), collection: (path) => collRef(path) });

    // ---------------------------------------------------------------------------------- assets
    function assetIndex() {
      try {
        const v = JSON.parse(env.storage.get(ASSET_KEY) || '{}');
        return isPlainObject(v) ? v : {};
      } catch {
        return {};
      }
    }

    const assetsNs = Object.freeze({
      async upload(blob, options) {
        stats.uploads += 1;
        await delay(cfg.writeLatency);
        const injected = takeFailure('upload', null);
        if (injected) throw injected;
        if (typeof Blob === 'undefined' || !(blob instanceof Blob)) throw err('invalid_request', 'upload() needs a Blob or File');
        if (!blob.size) throw err('invalid_request', 'the blob is empty');
        const type = options && options.type != null ? String(options.type) : blob.type;
        if (!type) throw err('invalid_request', 'blob.type is empty: pass options.type');
        if (type.includes(';') || !ACCEPTED.has(type)) throw err('unsupported_type', `content type "${type}" is not accepted`);
        const limit = type === 'image/svg+xml' ? 2 * MiB : type === 'text/css' || type === 'text/javascript' ? 16 * MiB : 20 * MiB;
        if (blob.size > limit) throw err('too_large', `the file is larger than ${limit / MiB} MiB`);
        if (!TEXT_TYPES.has(type) && type !== 'image/svg+xml') {
          const head = (await blob.slice(0, 64).text()).trimStart();
          if (head.startsWith('<')) throw err('unsupported_type', 'a binary type must not start with markup');
        }
        const id = hex32();
        try {
          await env.putBlob(id, blob, type);
        } catch (e) {
          throw err('upstream_error', String(e && e.message || e));
        }
        const index = assetIndex();
        index[id] = { contentType: type, sizeBytes: blob.size, createdAt: new Date().toISOString() };
        env.storage.set(ASSET_KEY, JSON.stringify(index));
        return Object.freeze({ id, url: '/_blob/' + id, sizeBytes: blob.size, contentType: type });
      },
      async list() {
        await delay(cfg.writeLatency);
        const injected = takeFailure('listAssets', null);
        if (injected) throw injected;
        const index = assetIndex();
        const assets = Object.keys(index).map((id) => Object.freeze({ id, url: '/_blob/' + id, ...index[id] }));
        assets.sort((a, b) => cmp(a.createdAt, b.createdAt));
        const bytes = assets.reduce((s, a) => s + (a.sizeBytes || 0), 0);
        return Object.freeze({
          assets: Object.freeze(assets),
          usage: Object.freeze({ files: assets.length, bytes, maxFiles: 5000, maxBytes: 1024 * MiB }),
        });
      },
      async delete(ref) {
        await delay(cfg.writeLatency);
        const injected = takeFailure('deleteAsset', null);
        if (injected) throw injected;
        const m = /^(?:\/_blob\/)?([0-9a-f]{32})$/.exec(String(ref ?? ''));
        if (!m) throw err('invalid_request', 'delete() needs an asset id or its url');
        const id = m[1];
        const removed = await env.deleteBlob(id).catch(() => false);
        const index = assetIndex();
        const had = Object.prototype.hasOwnProperty.call(index, id);
        delete index[id];
        env.storage.set(ASSET_KEY, JSON.stringify(index));
        return Object.freeze({ deleted: !!(removed || had) });
      },
    });

    // ------------------------------------------------------------------------------- downloads
    // downloads.d.ts: an allowlisted extension, non-empty data, one undecided prompt at a time; the viewer's answer
    // comes from cfg.downloadsAnswer. Each saved file is kept as a Blob whose type comes from its extension.
    const savedFiles = [];
    const downloadFailures = [];
    let promptOpen = false;

    function downloadBlob(data) {
      if (typeof data === 'string') return new Blob([data]);
      if (typeof Blob !== 'undefined' && data instanceof Blob) return data; // handed over as it is
      if (data instanceof ArrayBuffer) {
        if (!data.byteLength) return null; // empty, or detached by an earlier save: bad_request
        // Transferred, like the real runtime does: the caller's buffer is detached after the call.
        return new Blob([typeof structuredClone === 'function' ? structuredClone(data, { transfer: [data] }) : data.slice(0)]);
      }
      if (ArrayBuffer.isView(data)) {
        try {
          return new Blob([new Uint8Array(data.buffer, data.byteOffset, data.byteLength).slice()]);
        } catch {
          return null; // a view on a detached buffer
        }
      }
      return null;
    }

    const downloadsNs = Object.freeze({
      async save(request) {
        const filename = request && request.filename;
        if (typeof filename !== 'string' || !filename || filename.length > 512) {
          throw err('bad_request', 'filename must be a string of 1 to 512 characters');
        }
        const ext = (/\.([A-Za-z0-9]+)$/.exec(filename) || [])[1];
        const type = ext && Object.prototype.hasOwnProperty.call(DOWNLOAD_TYPES, ext.toLowerCase()) ? DOWNLOAD_TYPES[ext.toLowerCase()] : null;
        if (!type) throw err('rejected_extension', `"${filename}" has no allowed extension`);
        const blob = downloadBlob(request.data);
        if (!blob || !blob.size) throw err('bad_request', 'data must be a non-empty string, Blob, ArrayBuffer or view');
        if (promptOpen) throw err('rate_limited', 'a save prompt is already open');
        promptOpen = true;
        try {
          await delay(cfg.writeLatency);
          const injected = downloadFailures.shift();
          if (injected) throw err(injected, `injected ${injected}`);
          const answer = cfg.downloadsAnswer == null ? 'save' : String(cfg.downloadsAnswer);
          if (answer !== 'save') throw err(answer, `the viewer answered ${answer}`);
          savedFiles.push({ filename, blob: new Blob([blob], { type }) });
          return Object.freeze({ status: 'saved' });
        } finally {
          promptOpen = false;
        }
      },
    });

    async function savedBytes(i) {
      const f = savedFiles[i];
      return f ? new Uint8Array(await f.blob.arrayBuffer()) : null;
    }

    // ------------------------------------------------------------------------------------ user
    const later = (v) => new Promise((resolve) => setTimeout(() => resolve(v), 2));
    const profile = (id) => Object.freeze({
      id, name: '', avatarUrl: AVATAR, color: '#8a94a6', email: null, isMe: id === USER_ID, guest: false,
    });
    const userNs = Object.freeze({
      isOwner: () => later(isOwner),
      canEdit: () => later(canEdit),
      can: (name) => later(canWriteAnswer === null ? null
        : name === 'data.write' ? !!canWriteAnswer
          : name === 'files.write' || name === 'assets.write' ? canEdit : false),
      me: () => later(Object.freeze({ id: USER_ID, name: '', avatarUrl: AVATAR, color: '#8a94a6', email: null, isOwner, canEdit })),
      id: () => later(USER_ID),
      profiles: (ids) => later(Object.freeze(Object.fromEntries(
        [...new Set([].concat(ids || []).map(String))].map((id) => [id, profile(id)])))),
      name: () => later(''),
      avatarUrl: () => later(null),
      search: () => later(Object.freeze([])),
      email: () => later(null),
    });

    // ------------------------------------------------------------------------------------- use
    const served = {
      db: cfg.db !== false,
      assets: cfg.assets === true || (cfg.assets !== false && canWriteAnswer !== false),
      user: cfg.user !== false,
      downloads: cfg.downloads !== false,
    };
    const namespaces = { db: dbNs, assets: assetsNs, user: userNs, downloads: downloadsNs };
    const memo = {};
    const claude = Object.freeze({
      use(name) {
        if (memo[name]) return memo[name];
        const ns = served[name] && Object.prototype.hasOwnProperty.call(namespaces, name) ? namespaces[name] : null;
        const p = new Promise((resolve) => {
          if (name !== 'downloads') {
            setTimeout(() => resolve(ns), cfg.useDelay);
            return;
          }
          const answer = () => {
            clearTimeout(timer);
            const i = pendingDownloads.indexOf(answer);
            if (i >= 0) pendingDownloads.splice(i, 1);
            resolve(ns);
          };
          const timer = setTimeout(answer, Number.isFinite(cfg.downloadsDelayMs) ? cfg.downloadsDelayMs : cfg.useDelay);
          pendingDownloads.push(answer);
        });
        if (ns) memo[name] = p;
        return p;
      },
    });

    const control = Object.freeze({
      failNext(op, code, opts) {
        failures.push({ op, code, times: (opts && opts.times) || 1, path: (opts && opts.path) || null });
      },
      clearFailures() { failures.length = 0; },
      breakSubscriptions(code) {
        for (const L of [...listeners]) terminate(L, err(code || 'unavailable', `injected ${code || 'unavailable'}`));
      },
      revoke() {
        revoked = true;
        for (const L of [...listeners]) terminate(L, err('revoked', 'access to this artifact was withdrawn'));
      },
      setWritable(v) { writable = !!v; },
      failNextDownload(code) { downloadFailures.push(String(code || 'unavailable')); },
      answerDownloads() { for (const answer of pendingDownloads.slice()) answer(); },
      saved: () => savedFiles.map((f) => ({ filename: f.filename, size: f.blob.size, type: f.blob.type })),
      async savedText(i) {
        const bytes = await savedBytes(i);
        return bytes ? new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes) : null;
      },
      async savedBase64(i) {
        const bytes = await savedBytes(i);
        if (!bytes) return null;
        let bin = '';
        for (let j = 0; j < bytes.length; j += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(j, j + 0x8000));
        return btoa(bin);
      },
      stats,
      subscriptionCount: () => listeners.size,
      dump() {
        const out = {};
        for (const [p, e] of docs) out[p] = e.data;
        return out;
      },
      reset() {
        for (const key of env.storage.keys()) if (key.startsWith(DOC_PREFIX)) env.storage.remove(key);
        env.storage.remove(DB_KEY);
        env.storage.remove(ASSET_KEY);
        const changed = syncFromStorage();
        if (changed.length) notify(changed);
      },
      config: cfg,
      env,
    });

    return { claude, control };
  }

  createMockClaude.memoryEnv = memoryEnv;
  G.__createMockClaude = createMockClaude;

  if (typeof window !== 'undefined' && typeof document !== 'undefined') {
    const cfg = G.__MOCK_CLAUDE__;
    if (cfg === null || (cfg && cfg.absent)) return; // simulate a page with no window.claude at all
    if (G.__mockClaude) return;
    const { claude, control } = createMockClaude(cfg || {}, browserEnv());
    Object.defineProperty(G, 'claude', { value: claude, enumerable: true, configurable: true, writable: false });
    G.__mockClaude = control;
  }
})();
