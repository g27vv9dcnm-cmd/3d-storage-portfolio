// L字 desk tops (QA: a dotted z-fighting line ran across the top where the main board meets the wing's board).
// Every L-wing combination, each alone in its room, focused and then orbited (mouse drags) round the joint, so the
// screenshots can be held against each other (and against another build of the scene, see scene=).
//   node test/scene/desk-seam.mjs                      screenshots into test/out/scene-v2/desk-seam/
//   node test/scene/desk-seam.mjs scene=<file> out=x   serve another js/scene.js, screenshots into …/desk-seam-x/
//   node test/scene/desk-seam.mjs only=ldesk,wing-right
// Exit code 1 on console errors.
import { mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as model from '../../js/model.js';
import { launchScene, waitIdle, cover, INSETS } from './lib.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const T = 1793368800000;
const args = process.argv.slice(2);
const arg = (k) => args.find((a) => a.startsWith(`${k}=`))?.slice(k.length + 1) ?? null;
const sceneFile = arg('scene');
const only = arg('only')?.split(',') ?? null;
const OUT = path.join(HERE, '..', 'out', 'scene-v2', arg('out') ? `desk-seam-${arg('out')}` : 'desk-seam');

function deskWith(type, changes, name) {
  let f = model.createFurniture(type);
  for (const change of changes) {
    const res = model.applyDeskPart(f, change);
    if (!res.patch) throw new Error(`${type} ${JSON.stringify(change)}: ${res.errors?.[0]}`);
    f = { ...f, ...res.patch };
  }
  return { ...f, name };
}

const PIECES = [
  ['ldesk', model.createFurniture('ldesk')],                                                   // dark wood, wing right
  ['ldesk-mirror', deskWith('ldesk', [{ part: 'mirror' }], 'L字デスク（左右逆）')],              // wing left
  ['wing-right', deskWith('flatdesk', [{ part: 'wing', side: 'right' }], '平机＋L字右')],        // light wood
  ['wing-left', deskWith('desk', [{ part: 'wing', side: 'left' }], '片袖デスク＋L字左')],
  ['wing-wide', deskWith('desk2', [{ part: 'wing', side: 'left', w: 80 }], '両袖デスク＋L字広め')],
  ['wing-rack', deskWith('ldesk', [{ part: 'rack', side: 'right' }], 'L字デスク＋ラック')],      // the wing ends at a rack
].filter(([name]) => !only || only.includes(name));

function seed() {
  const rooms = {};
  const furniture = {};
  PIECES.forEach(([name, f], i) => {
    rooms[`r-${name}`] = { name, width: 400, depth: 360, height: 240, floor: 'oak', wall: '#e6e3dc', order: i, createdAt: T, updatedAt: T };
    furniture[`d-${name}`] = { ...f, roomId: `r-${name}`, x: 0, z: -40, rotation: 0, createdAt: T, updatedAt: T };
  });
  return { rooms, furniture, items: {} };
}

const act = (page, src, ...params) => page.evaluate(([s, p]) => new Function('s', 'p', s)(window.__shimai, p), [src, params]);

const app = await launchScene({ reducedMotion: 'reduce', seed: seed() });
const { page } = app;
let failed = false;
try {
  if (sceneFile) {
    const body = await readFile(path.resolve(sceneFile));
    await app.context.route('**/js/scene.js', (route) => route.fulfill({ status: 200, body, headers: { 'content-type': 'text/javascript; charset=utf-8' } }));
    await page.reload();
    await page.waitForFunction(() => window.__shimai?.scene?.debugInfo?.().warmed, null, { timeout: 60000, polling: 100 });
    app.consoleErrors.length = 0;
  }
  await mkdir(OUT, { recursive: true });
  await cover(page, INSETS.desktop.half);
  const settle = async () => {
    await page.waitForTimeout(60);
    await waitIdle(page, { timeout: 15000 });
  };
  const drag = async (dx, dy) => {
    const x = 520;
    const y = 520;
    await page.mouse.move(x, y);
    await page.mouse.down();
    for (let i = 1; i <= 12; i++) await page.mouse.move(x + (dx * i) / 12, y + (dy * i) / 12);
    await page.mouse.up();
    await settle();
  };
  for (const [name] of PIECES) {
    await act(page, 's.actions.switchRoom(p[0]);', `r-${name}`);
    await settle();
    await act(page, 's.actions.selectFurniture(p[0]);', `d-${name}`);
    await settle();
    await page.screenshot({ path: path.join(OUT, `${name}-front.png`) });
    await drag(-260, 0);
    await page.screenshot({ path: path.join(OUT, `${name}-right.png`) });
    await drag(520, 0);
    await page.screenshot({ path: path.join(OUT, `${name}-left.png`) });
    await drag(-260, 140);
    await page.screenshot({ path: path.join(OUT, `${name}-high.png`) });
    await act(page, 's.actions.back();');
    await settle();
  }
  console.log(`screenshots in ${OUT}`);
  if (app.consoleErrors.length) {
    failed = true;
    console.log('console errors', app.consoleErrors.slice(0, 5));
  }
} finally {
  await app.close();
}
process.exitCode = failed ? 1 : 0;
