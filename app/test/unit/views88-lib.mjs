// The front views of the 68 older presets as BASE drew them (design 2026-11-12 §5.1, §5.3 LOCK-VIEWS; BASE = master
// 8cf914c, the published Version 9). Not a test file: index.js loads only *.test.mjs.
// The fixture is not written by today's painters: this file runs the painters and the model of the tree it is given.
//   mkdir /tmp/base && git archive 8cf914c js | tar -x -C /tmp/base
//   node test/unit/views88-lib.mjs write /tmp/base/js      writes test/fixtures/views68.json, both painters' lists of
//                                                          the 68 older presets ({ [key]: { ui, editor } })
//   node test/unit/views88-lib.mjs check /tmp/base/js      exit code 1 when the file differs from what that tree draws
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { asJson, sizeOf, stablePiece } from './views-lib.mjs';
import { OLD68 } from './keys-lib.mjs';

export const FIXTURE68 = fileURLToPath(new URL('../fixtures/views68.json', import.meta.url));

// { [key]: { ui, editor } } for the 68 older presets, drawn by the modules of `dir` (a js/ folder).
async function listsOf(dir) {
  const load = (file) => import(pathToFileURL(path.resolve(dir, file)).href);
  const [m, ui, editor] = await Promise.all([load('model.js'), load('ui.js'), load('editor.js')]);
  const missing = OLD68.filter((key) => !m.PRESET_KEYS.includes(key));
  if (missing.length) throw new Error(`${dir} has no preset ${missing.join(', ')}`);
  return Object.fromEntries(OLD68.map((key) => {
    const f = stablePiece(m, key);
    const { W, H } = sizeOf(f);
    return [key, asJson({ ui: ui.frontView(m, f, W, H), editor: editor.frontShapes(m, f, W, H) })];
  }));
}

// The fixture's text: one list entry per line, so a change shows as the entries it touches (as views46.json).
function fixtureText(lists) {
  const painter = (v) => `{ "parts": ${JSON.stringify(v.parts)}, "list": [\n${v.list.map((e) => `    ${JSON.stringify(e)}`).join(',\n')}\n  ] }`;
  const keys = Object.entries(lists).map(([key, v]) => `"${key}": {\n  "ui": ${painter(v.ui)},\n  "editor": ${painter(v.editor)}\n}`);
  return `{\n${keys.join(',\n')}\n}\n`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [cmd, dir] = process.argv.slice(2);
  if ((cmd === 'write' || cmd === 'check') && dir) {
    const lists = await listsOf(dir);
    const text = fixtureText(lists);
    if (JSON.stringify(JSON.parse(text)) !== JSON.stringify(lists)) throw new Error('views68.json would not read back as written');
    if (cmd === 'write') {
      await writeFile(FIXTURE68, text);
      console.log(`wrote ${Object.keys(lists).length} presets to ${FIXTURE68}`);
    } else {
      const same = (await readFile(FIXTURE68, 'utf8')) === text;
      console.log(same ? `${FIXTURE68} is what ${dir} draws` : `${FIXTURE68} differs from what ${dir} draws`);
      process.exitCode = same ? 0 : 1;
    }
  } else {
    console.log('usage: node test/unit/views88-lib.mjs write|check <the js/ folder of BASE (git archive 8cf914c js)>');
    process.exitCode = 2;
  }
}
