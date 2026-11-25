// Front-view helpers for the unit tests (design 2026-11-06 §7.1.3, §7.4 LOCK-VIEWS). Not a test file: index.js loads
// only *.test.mjs. Pieces built here have stable ids, so a front-view list is the same on every run.
//   node test/unit/views-lib.mjs write     writes test/fixtures/views46.json, both painters' lists of the 46 older
//                                          presets ({ [key]: { ui: frontView(…), editor: frontShapes(…) } })
import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { frontView } from '../../js/ui.js';
import { frontShapes } from '../../js/editor.js';
import * as model from '../../js/model.js';

export const FIXTURE = fileURLToPath(new URL('../fixtures/views46.json', import.meta.url));
export const OLD_COUNT = 46; // the presets of rounds 0 and 1: PRESET_KEYS.slice(0, 46)

// `f` with its cell ids rewritten in layout order (the main rows, then each block's rows) as `${key}-c1` … and its
// block ids as `${key}-b1` … (labels, kinds and sizes untouched).
export function withStableIds(f, key) {
  let n = 0;
  const rows = (list) => list.map((r) => ({ ...r, cells: r.cells.map((c) => ({ ...c, id: `${key}-c${(n += 1)}` })) }));
  const layout = { ...f.layout, rows: rows(f.layout.rows) };
  if (Array.isArray(f.layout.blocks)) layout.blocks = f.layout.blocks.map((b, i) => ({ ...b, id: `${key}-b${i + 1}`, rows: rows(b.rows) }));
  return { ...f, layout };
}

// createFurniture(key) with stable ids.
export const stablePiece = (m, key) => withStableIds(m.createFurniture(key), key);

// The size a mini front view passes to the painters (ui.js miniElevation, editor.js frontVars).
export const sizeOf = (f) => ({ W: Math.max(1, Number(f.width) || 1), H: Math.max(1, Number(f.height) || 1) });

// Both painters' results for a piece: { ui, editor }.
export function paint(m, f) {
  const { W, H } = sizeOf(f);
  return { ui: frontView(m, f, W, H), editor: frontShapes(m, f, W, H) };
}

// A result as the fixture stores it (JSON drops undefined fields).
export const asJson = (v) => JSON.parse(JSON.stringify(v));

// { [key]: { ui, editor } } for the 46 older presets.
export function oldLists(m = model) {
  return Object.fromEntries(m.PRESET_KEYS.slice(0, OLD_COUNT).map((key) => [key, asJson(paint(m, stablePiece(m, key)))]));
}

// The fixture's text: one list entry per line, so a change shows as the entries it touches.
function fixtureText(lists) {
  const painter = (v) => `{ "parts": ${JSON.stringify(v.parts)}, "list": [\n${v.list.map((e) => `    ${JSON.stringify(e)}`).join(',\n')}\n  ] }`;
  const keys = Object.entries(lists).map(([key, v]) => `"${key}": {\n  "ui": ${painter(v.ui)},\n  "editor": ${painter(v.editor)}\n}`);
  return `{\n${keys.join(',\n')}\n}\n`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv[2] === 'write') {
    const lists = oldLists();
    const text = fixtureText(lists);
    if (JSON.stringify(JSON.parse(text)) !== JSON.stringify(lists)) throw new Error('views46.json would not read back as written');
    await writeFile(FIXTURE, text);
    console.log(`wrote ${Object.keys(lists).length} presets to ${FIXTURE}`);
  } else {
    console.log('usage: node test/unit/views-lib.mjs write');
    process.exitCode = 2;
  }
}
