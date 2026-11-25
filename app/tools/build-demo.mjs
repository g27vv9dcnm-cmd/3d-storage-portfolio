// Builds demo.html: the app as a plain web page (e.g. GitHub Pages), with no claude.ai runtime.
// With no window.claude the app runs in its "local" mode (js/store.js) and keeps data in this browser's localStorage.
// The demo fills that storage with the sample room on first visit, and shows a small banner with a reset button.
//   node tools/build-demo.mjs        → writes demo.html next to index.html
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SKELETON_HEAD, SKELETON_TAIL } from '../test/server.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LOCAL_KEY = 'shimai.local.v1'; // must match js/store.js

const app = await readFile(path.join(ROOT, 'index.html'), 'utf8');
const sample = JSON.parse(await readFile(path.join(ROOT, 'test', 'fixtures', 'sample.json'), 'utf8'));
// The demo room also gets a door and a window, so their handles can be tried.
sample.rooms['sample-room'].openings = [
  { id: 'od0001', kind: 'door', wall: 'front', offset: 230, width: 80, height: 200, sill: 0, swing: 'in', hinge: 'left' },
  { id: 'ow0001', kind: 'window', wall: 'left', offset: 60, width: 165, height: 110, sill: 90 },
];
const seed = JSON.stringify({ rooms: sample.rooms, furniture: sample.furniture, items: sample.items, templates: {} })
  .replace(/</g, '\\u003c');

// Runs before js/main.js (module scripts wait for the document; this one does not).
const seedScript = `<script>
(function () {
  var KEY = ${JSON.stringify(LOCAL_KEY)}, FLAG = 'shimai.demo.seeded';
  var SEED = ${seed};
  try {
    if (!localStorage.getItem(FLAG)) {
      localStorage.setItem(KEY, JSON.stringify(SEED));
      localStorage.setItem(FLAG, '1');
    }
  } catch (e) { /* private mode: the app starts empty and keeps data in memory only */ }
  window.__demoReset = function () {
    try {
      Object.keys(localStorage).forEach(function (k) { if (k.indexOf('shimai.') === 0) localStorage.removeItem(k); });
    } catch (e) {}
    location.reload();
  };
})();
</script>`;

const banner = `<div id="demo-banner" role="note" style="position:fixed;left:12px;right:12px;margin:0 auto;width:fit-content;top:calc(64px + env(safe-area-inset-top));z-index:50;display:flex;gap:8px;align-items:center;max-width:calc(100vw - 24px);padding:6px 8px 6px 12px;border-radius:999px;background:#2c4f86;color:#fff;font:12px/1.4 system-ui,sans-serif;box-shadow:0 4px 14px rgb(0 0 0 / .18)">
<span>デモ版（サンプルの部屋）</span>
<button type="button" onclick="window.__demoReset()" style="flex:none;border:0;border-radius:999px;padding:3px 10px;background:#fff;color:#2c4f86;font:inherit;font-weight:600;cursor:pointer">最初に戻す</button>
<button type="button" aria-label="閉じる" onclick="this.parentNode.remove()" style="flex:none;border:0;background:none;color:#fff;font:16px/1 system-ui;cursor:pointer;padding:0 4px">×</button>
</div>`;

const head = SKELETON_HEAD.replace('<meta charset="utf-8">',
  '<meta charset="utf-8"><title>3D storage デモ</title>') ;
const html = head.replace('</head>', `${seedScript}</head>`) + app + banner + SKELETON_TAIL;
await writeFile(path.join(ROOT, 'demo.html'), html);
console.log('wrote demo.html', html.length, 'bytes');
