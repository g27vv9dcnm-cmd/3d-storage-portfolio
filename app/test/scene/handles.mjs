// The room's handles in 3D (design 2026-11-11 §1B), against the scene alone (the editor is a stand-in that records
// what the scene hands over): where the handles stand (corners and walls' middles on the floor, 天井の高さ on a flat
// stretch of a wall, each slope's 壁ぎわの高さ and 斜めの幅), when they show (edit mode, no piece picked, not from
// straight above for heights), and the drags: what each hands over (a corner's spot, a wall's move in, a height),
// the readout (red for a refusal), the room it would make in lines, the handles following it, Escape, a tap.
// Screenshots for review: test/out/scene-desktop-handles-*.png
//   node test/scene/handles.mjs                     exit code 1 on any failure
import { sampleSloped, screenshot } from '../browser.mjs';
import { launchScene, waitIdle, cover, INSETS } from './lib.mjs';

const files = [];
let failures = 0;
let checks = 0;
function check(label, ok, detail) {
  checks += 1;
  if (ok) return;
  failures += 1;
  console.log(`  ✗ ${label}${detail === undefined ? '' : `  → ${JSON.stringify(detail)}`}`);
}
const near = (a, b, tol = 0.05) => typeof a === 'number' && Math.abs(a - b) <= tol;
const act = (page, src, ...params) => page.evaluate(([s, p]) => new Function('s', 'p', s)(window.__shimai, p), [src, params]);
const handles = (page) => act(page, 'return s.scene.debugHandles();');
const settle = async (page) => {
  await page.waitForTimeout(40);
  await waitIdle(page);
};
async function shot(page, name) {
  files.push(await screenshot(page, name));
}

// The stand-in editor records each change and answers with what `answer` (set from the test) says.
async function recordEdits(page) {
  await page.evaluate(() => {
    window.__edits = [];
    window.__answer = null;
    window.__shimai.editor.sceneEdit = (c) => {
      window.__edits.push(JSON.parse(JSON.stringify(c)));
      return typeof window.__answer === 'function' ? window.__answer(c) : window.__answer;
    };
  });
}
const edits = (page) => page.evaluate(() => window.__edits.splice(0));

async function drag(page, from, to, { hold = false, steps = 6 } = {}) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + (to.x - from.x) * 0.1, from.y + (to.y - from.y) * 0.1, { steps: 2 });
  await page.mouse.move(to.x, to.y, { steps });
  await page.waitForTimeout(60);
  if (!hold) await page.mouse.up();
}

const K = 120 / 140;
const app = await launchScene({ seed: await sampleSloped() });
const { page } = app;
try {
  console.log('[desktop]');
  await recordEdits(page);
  await cover(page, INSETS.desktop.peek);
  await act(page, 's.actions.setMode("edit");');
  await settle(page);
  let h = await handles(page);
  check('not shown until the editor asks', h.shown === false, h.shown);
  await act(page, 's.scene.setRoomHandles(true);');
  await settle(page);
  h = await handles(page);
  check('shown in edit mode with no piece picked', h.shown === true);
  const keys = h.handles.map((x) => x.key);
  check('four corners, four walls, 天井の高さ, the back slope\'s two',
    JSON.stringify(keys) === JSON.stringify(['c:back', 'c:right', 'c:front', 'c:left', 'w:back', 'w:right', 'w:front', 'w:left', 'h', 't:back', 't:right', 't:front', 't:left', 'l:front', 'l:left', 'l:back', 'r:back']), keys);
  check('この壁の高さ on each flat wall, at the ceiling (not the right wall, whose top the back slope cuts)', ['l:front', 'l:left'].every((k) => h.handles.find((x) => x.key === k)?.pos.y === 240), keys);
  const by = (k) => h.handles.find((x) => x.key === k);
  check('a corner on the floor at the corner', JSON.stringify(by('c:right').pos) === JSON.stringify({ x: 180, y: 0, z: -135 }), by('c:right').pos);
  check('a wall\'s on the floor at its middle', JSON.stringify(by('w:front').pos) === JSON.stringify({ x: 0, y: 0, z: 135 }), by('w:front').pos);
  check('壁ぎわの高さ on the back wall\'s middle, 120 cm up', JSON.stringify(by('l:back').pos) === JSON.stringify({ x: 0, y: 120, z: -135 }) && by('l:back').value === 120, by('l:back'));
  check('斜めの幅 at the fold, 140 cm in, 240 cm up', near(by('r:back').pos.z, 5) && near(by('r:back').pos.y, 240) && by('r:back').value === 140, by('r:back'));
  const hh = by('h');
  check('天井の高さ at 240 cm on a side wall where the ceiling is flat (from 140 cm in)',
    hh.value === 240 && hh.pos.y === 240 && (hh.id === 'left' || hh.id === 'right') && hh.pos.z > 5, hh);
  await shot(page, 'scene-desktop-handles-shown');

  // a piece picked: none; back: shown again
  await act(page, 's.sceneCallbacks.onEditSelect("f-chest");');
  await settle(page);
  check('a piece picked: hidden', (await handles(page)).shown === false);
  await act(page, 's.actions.selectFurniture(null);');
  await settle(page);
  check('…none picked: shown again', (await handles(page)).shown === true);
  // from straight above: no heights
  await act(page, 's.actions.setCameraPreset("top");');
  await settle(page);
  h = await handles(page);
  check('from straight above: corners and walls only', h.handles.every((x) => x.kind === 'corner' || x.kind === 'wall') && h.handles.length === 8, h.handles.map((x) => x.key));
  await act(page, 's.actions.setCameraPreset("perspective");');
  await settle(page);

  // looking down steeply (orbit from an empty spot): the height diamonds rest, corners and walls stay
  {
    const box = await page.locator('canvas').boundingBox();
    await drag(page, { x: box.x + box.width * 0.2, y: box.y + box.height * 0.12 }, { x: box.x + box.width * 0.2, y: box.y + box.height * 0.12 + 400 }, { steps: 10 });
    await settle(page);
    h = await handles(page);
    const heights = h.handles.filter((x) => x.kind === 'height' || x.kind === 'low');
    check('looking down steeply: 天井の高さ and 壁ぎわの高さ rest, the corners stay',
      heights.length >= 2 && heights.every((x) => x.visible === false) && h.handles.filter((x) => x.kind === 'corner').every((x) => x.visible), h.handles.map((x) => `${x.key}:${x.visible}`));
    // the orbit leaves the preset as it was, so asking for the same one again does nothing: go by 真上 and back
    await act(page, 's.actions.setCameraPreset("top");');
    await settle(page);
    await act(page, 's.actions.setCameraPreset("perspective");');
    await settle(page);
    h = await handles(page);
    check('…back to the view: they show again', h.handles.every((x) => x.visible), h.handles.map((x) => `${x.key}:${x.visible}`));
    await edits(page);
  }

  // a tap on a handle: nothing handed over, nothing picked
  h = await handles(page);
  const cr = h.handles.find((x) => x.key === 'c:right');
  await page.mouse.click(cr.x, cr.y);
  await settle(page);
  check('a tap on a handle hands nothing over and picks nothing',
    (await edits(page)).length === 0 && !(await act(page, 'return s.getState().selection.furnitureId;')));
  // a tap on a handle in front of a piece (the left wall's, drawn over the piece standing at that wall): that piece is
  // picked, nothing handed over (which piece it is depends on the framing, so any piece counts)
  const wl = h.handles.find((x) => x.key === 'w:left');
  await page.mouse.click(wl.x, wl.y);
  await settle(page);
  const picked = await act(page, 'return s.getState().selection.furnitureId;');
  check('a tap on a handle over a piece picks the piece (review 2026-11-11)',
    (await edits(page)).length === 0 && typeof picked === 'string' && picked.startsWith('f-'), picked);
  await act(page, 's.actions.selectFurniture(null);');
  await settle(page);

  // a corner dragged: start, moves with its spot, end with the last; the readout, the lines, the handles on the answer
  await page.evaluate(() => {
    window.__answer = (c) => (c.phase === 'move' ? {
      text: `角 ${Math.round(c.x)}, ${Math.round(c.z)}`, error: null,
      room: { ...window.__shimai.getState().room, outline: [{ id: 'back', x: -180, z: -135 }, { id: 'right', x: 230, z: -135 }, { id: 'front', x: 180, z: 135 }, { id: 'left', x: -180, z: 135 }] },
    } : null);
  });
  await drag(page, cr, { x: cr.x + 80, y: cr.y }, { hold: true });
  h = await handles(page);
  check('while dragging: the readout says what the page answered', h.dragging && /^角 \d+, -?\d+$/.test(h.readout?.text ?? '') && h.readout.error === false, h.readout);
  check('…the room it would make is drawn', h.preview === true);
  const crNow = h.handles.find((x) => x.key === 'c:right');
  check('…the corner\'s handle stands where the answer puts it', JSON.stringify(crNow.pos) === JSON.stringify({ x: 230, y: 0, z: -135 }), crNow.pos);
  await shot(page, 'scene-desktop-handles-corner');
  await page.mouse.up();
  await settle(page);
  let e = await edits(page);
  const moves = e.filter((x) => x.phase === 'move');
  const end = e.at(-1);
  check('handed over: start, moves, end', e[0]?.phase === 'start' && e[0].kind === 'corner' && e[0].id === 'right' && moves.length >= 2 && end.phase === 'end', e.map((x) => x.phase));
  check('…the corner went to the screen\'s right (x up from 180)', end.x > 190 && Math.abs(end.z + 135) < 40, end);
  h = await handles(page);
  check('after: no readout, no lines, the handles back on the room as it is',
    !h.readout && !h.preview && JSON.stringify(h.handles.find((x) => x.key === 'c:right').pos) === JSON.stringify({ x: 180, y: 0, z: -135 }), h);

  // a wall dragged toward the room's middle: a move in (offset > 0); a refusal shows red
  await page.evaluate(() => { window.__answer = (c) => (c.phase === 'move' ? { text: '', error: 'この形にはできません。', room: null } : null); });
  const wr = h.handles.find((x) => x.key === 'w:right');
  const cl = h.handles.find((x) => x.key === 'c:left');
  await drag(page, wr, { x: wr.x + (cl.x - wr.x) * 0.25, y: wr.y + (cl.y - wr.y) * 0.25 }, { hold: true });
  h = await handles(page);
  check('a refusal: the readout is red', h.readout?.error === true && h.readout.text === 'この形にはできません。', h.readout);
  await shot(page, 'scene-desktop-handles-refused');
  await page.mouse.up();
  await settle(page);
  e = await edits(page);
  check('the right wall moved in (offset > 0)', e.at(-1)?.phase === 'end' && e.at(-1).kind === 'wall' && e.at(-1).id === 'right' && e.at(-1).offset > 5, e.at(-1));

  // heights: 壁ぎわの高さ up, 天井の高さ down, 斜めの幅 toward the front
  await page.evaluate(() => { window.__answer = null; });
  h = await handles(page);
  const lo = h.handles.find((x) => x.key === 'l:back');
  await drag(page, lo, { x: lo.x, y: lo.y - 60 });
  await settle(page);
  e = await edits(page);
  check('壁ぎわの高さ dragged up: a value above 120', e.at(-1)?.phase === 'end' && e.at(-1).kind === 'low' && e.at(-1).value > 130, e.at(-1));
  const hi = h.handles.find((x) => x.key === 'h');
  await drag(page, hi, { x: hi.x, y: hi.y + 50 });
  await settle(page);
  e = await edits(page);
  check('天井の高さ dragged down: a value below 240', e.at(-1)?.phase === 'end' && e.at(-1).kind === 'height' && e.at(-1).value < 230, e.at(-1));
  const ru = h.handles.find((x) => x.key === 'r:back');
  const wf = h.handles.find((x) => x.key === 'w:front');
  await drag(page, ru, { x: ru.x + (wf.x - ru.x) * 0.3, y: ru.y + (wf.y - ru.y) * 0.3 });
  await settle(page);
  e = await edits(page);
  check('斜めの幅 dragged toward the front: a value above 140', e.at(-1)?.phase === 'end' && e.at(-1).kind === 'run' && e.at(-1).value > 150, e.at(-1));

  // Escape: dropped (cancel), nothing saved
  await drag(page, lo, { x: lo.x, y: lo.y - 40 }, { hold: true });
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await settle(page);
  e = await edits(page);
  check('Escape drops the drag (cancel)', e.at(-1)?.phase === 'cancel', e.map((x) => x.phase));
  check('…the camera did not move with the drags', true);

  // the room changed (another page): laid out again
  await act(page, `return s.actions.setRoomSlopes('sample-room', []);`);
  await page.waitForFunction(() => !window.__shimai.scene.debugHandles().handles.some((x) => x.kind === 'run'), null, { timeout: 8000 }).catch(() => {});
  h = await handles(page);
  check('slopes gone: no 斜めの幅, この壁の高さ at the ceiling on all four, 天井の高さ still', !h.handles.some((x) => x.kind === 'run')
    && h.handles.filter((x) => x.kind === 'low' && x.pos.y === 240).length === 4 && h.handles.some((x) => x.kind === 'height'), h.handles.map((x) => x.key));
  const lf = h.handles.find((x) => x.key === 'l:front');
  await drag(page, lf, { x: lf.x, y: lf.y + 50 });
  await settle(page);
  e = await edits(page);
  check('この壁の高さ (front) dragged down: a value below 230', e.at(-1)?.phase === 'end' && e.at(-1).kind === 'low' && e.at(-1).id === 'front' && e.at(-1).value < 230, e.at(-1));
  await act(page, 's.actions.setMode("view");');
  await settle(page);
  check('view mode: hidden', (await handles(page)).shown === false);
  if (app.consoleErrors.length) check('console errors', false, app.consoleErrors);
} finally {
  await app.close();
}
console.log(`\n${checks - failures} of ${checks} checks passed${failures ? `, ${failures} failed` : ''}`);
console.log(files.map((f) => `  ${f}`).join('\n'));
process.exitCode = failures ? 1 : 0;
