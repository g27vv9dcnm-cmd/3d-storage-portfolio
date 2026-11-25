// Tap test: every storage cell of the sample room must be selectable by a real tap/click at the point
// scene.debugScreenPoint reports, with the furniture focused and the phone sheet half open. Also checks furniture
// taps from the overview, chained cell taps with another compartment open, tap-to-close and tapping empty space.
//   node test/scene/taps.mjs [phone|desktop] [showroom]      exit code 1 on any failure
import { launchScene, waitIdle, cover, storageCells, selection, tapAt, INSETS } from './lib.mjs';
import { touchDrag, mouseDrag } from './drag.mjs';
import { SHOWROOM } from './showroom.mjs';

const args = process.argv.slice(2);
const devices = ['phone', 'desktop'].filter((d) => !args.some((a) => a === 'phone' || a === 'desktop') || args.includes(d));
const showroom = args.includes('showroom');
// the piece used for the drawer-toggle and drag checks, and where dragging it far right must stop
const SUBJECT = showroom ? { id: 'w-cabinet', cell: 'cb-k1', clampX: 210 - 40 } : { id: 'f-chest', cell: 'ch2', clampX: 180 - 45 };
let failures = 0;
let checks = 0;

function check(label, ok, detail) {
  checks += 1;
  if (ok) return;
  failures += 1;
  console.log(`  ✗ ${label}${detail === undefined ? '' : `  → ${JSON.stringify(detail)}`}`);
}

const act = (page, src, ...params) => page.evaluate(([s, p]) => new Function('s', 'p', s)(window.__shimai, p), [src, params]);
const point = (page, fid, cid) => act(page, 'return s.scene.debugScreenPoint(p[0], p[1]);', fid, cid ?? undefined);

async function settle(page) {
  await page.waitForTimeout(60);
  await waitIdle(page);
}

async function run(device) {
  const mobile = device === 'phone';
  console.log(`\n[${device}${showroom ? ' showroom' : ''}]`);
  const app = await launchScene({ mobile, ...(showroom ? { seed: SHOWROOM } : {}) });
  const { page } = app;
  try {
    const cells = await storageCells(page);
    const fids = [...new Set(cells.map((c) => c.fid))];

    // 1. furniture taps from the overview (sheet at peek)
    await cover(page, INSETS[device].peek);
    for (const fid of fids) {
      await act(page, 's.actions.back(); s.actions.back(); s.actions.back();');
      await settle(page);
      const pt = await point(page, fid);
      await tapAt(page, mobile, pt);
      await settle(page);
      const sel = await selection(page);
      check(`overview tap selects ${fid}`, sel.furnitureId === fid && !sel.cellId, { pt, sel });
    }

    // 2. every cell: focus its furniture, tap the cell
    await cover(page, INSETS[device].half);
    for (const c of cells) {
      await act(page, 's.actions.selectFurniture(p[0]);', c.fid);
      await settle(page);
      const pt = await point(page, c.fid, c.cid);
      if (!pt) {
        check(`${c.fid}/${c.cid} has a screen point`, false);
        continue;
      }
      await tapAt(page, mobile, pt);
      await settle(page);
      const sel = await selection(page);
      check(`tap selects ${c.fid}/${c.cid} (${c.fname} › ${c.label})`, sel.furnitureId === c.fid && sel.cellId === c.cid, { pt, sel });
      const info = await act(page, 'return s.scene.debugInfo().openCellId;');
      check(`${c.cid} opens`, info === c.cid, info);
    }

    // 3. chained: with a compartment open, tap the next one of the same furniture directly
    for (const fid of fids) {
      const list = cells.filter((c) => c.fid === fid);
      await act(page, 's.actions.selectCell(p[0], p[1]);', fid, list[0].cid);
      await settle(page);
      for (const c of [...list.slice(1), list[0]]) {
        const pt = await point(page, c.fid, c.cid);
        await tapAt(page, mobile, pt);
        await settle(page);
        const sel = await selection(page);
        check(`chained tap selects ${c.fid}/${c.cid}`, sel.furnitureId === c.fid && sel.cellId === c.cid, { pt, sel });
      }
    }

    // 4. tapping the front of the open drawer closes it; tapping again opens it
    await act(page, 's.actions.selectCell(p[0], p[1]);', SUBJECT.id, SUBJECT.cell);
    await settle(page);
    let pt = await point(page, SUBJECT.id, SUBJECT.cell);
    await tapAt(page, mobile, pt);
    await settle(page);
    let sel = await selection(page);
    check('tapping the open drawer closes it', sel.furnitureId === SUBJECT.id && !sel.cellId, sel);
    pt = await point(page, SUBJECT.id, SUBJECT.cell);
    await tapAt(page, mobile, pt);
    await settle(page);
    sel = await selection(page);
    check('tapping it again opens it', sel.cellId === SUBJECT.cell, sel);

    // 5. empty space (the background above the room) goes back to the overview
    await act(page, 's.actions.selectFurniture(p[0]);', SUBJECT.id);
    await settle(page);
    const view = page.viewportSize();
    const empty = mobile ? { x: view.width / 2, y: 90 } : { x: 60, y: view.height - 40 };
    const hitEmpty = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.tagName, empty);
    await tapAt(page, mobile, empty);
    await settle(page);
    sel = await selection(page);
    check(`tap on empty space (${hitEmpty}) returns to the overview`, !sel.furnitureId, sel);

    // 6. edit mode: drag the selected chest; the move snaps to whole cm and stays inside the room
    await act(page, 's.actions.setMode("edit");');
    await settle(page);
    await act(page, 's.sceneCallbacks.onEditSelect(p[0]);', SUBJECT.id);
    await settle(page);
    const chest = () => act(page, 'const f = s.getState().roomFurniture.find((x) => x.id === p[0]); return { x: f.x, z: f.z };', SUBJECT.id);
    const before = await chest();
    const camBefore = await act(page, 'return s.scene.debugInfo().camera;');
    const drag = mobile ? touchDrag : mouseDrag;
    let from = await point(page, SUBJECT.id);
    await drag(page, from, { x: from.x - 40, y: from.y + 6 }, { steps: 8 });
    await page.waitForTimeout(400);
    await settle(page);
    const moved = await chest();
    check(`edit drag moves ${SUBJECT.id}`, moved.x !== before.x || moved.z !== before.z, { before, moved });
    check('…to whole centimetres', Number.isInteger(moved.x) && Number.isInteger(moved.z), moved);
    const vp = page.viewportSize();
    for (let i = 0; i < 4; i++) {
      from = await point(page, SUBJECT.id);
      await drag(page, from, { x: Math.min(vp.width - 4, from.x + 900), y: from.y }, { steps: 12 });
      await page.waitForTimeout(400);
      await settle(page);
    }
    const clamped = await chest();
    check(`dragging past the wall stops at the wall (x = ${SUBJECT.clampX})`, clamped.x === SUBJECT.clampX, clamped);
    const camAfter = await act(page, 'return s.scene.debugInfo().camera;');
    const camMoved = Math.hypot(camAfter.x - camBefore.x, camAfter.y - camBefore.y, camAfter.z - camBefore.z);
    check('the camera stays put while dragging furniture', camMoved < 1e-6, { camBefore, camAfter });
    await act(page, 's.actions.setMode("view");');
    await settle(page);

    check('no console errors', app.consoleErrors.length === 0, app.consoleErrors);
  } finally {
    await app.close();
  }
}

for (const d of devices) await run(d);
console.log(`\n${failures ? `FAILED ${failures}/${checks}` : `PASSED ${checks} checks`}`);
process.exit(failures ? 1 : 0);
