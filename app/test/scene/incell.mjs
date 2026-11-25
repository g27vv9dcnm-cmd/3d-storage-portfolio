// Furniture standing in a compartment of another piece (棚・押し入れの中に箱を置く): drawn on the compartment's floor,
// that compartment opened for a selected box (a slide on the half holding it), taps through an open shelf to the box
// and onto a closed slide's compartment (on an open slide's closed half: that half opened when a box stands in it),
// a box's lid opened under the board above, labels only for a search hit or
// the edit-selected box, the support's compartment glowing with a hit, a selected box framed closely from in front of
// its support (below the ceiling, inside the room, opened in view), drags kept inside the compartment, carried along
// by the support, and back on the floor once its compartment is gone.
// Screenshots for review: test/out/scene-*-incell-*.png
//   node test/scene/incell.mjs [phone|desktop]      exit code 1 on any failure
import { sampleInCloset, screenshot } from '../browser.mjs';
import { launchScene, waitIdle, cover, selection, tapAt, INSETS } from './lib.mjs';
import { touchDrag, mouseDrag } from './drag.mjs';

const args = process.argv.slice(2);
const devices = ['desktop', 'phone'].filter((d) => !args.some((a) => a === 'phone' || a === 'desktop') || args.includes(d));
const files = [];
let failures = 0;
let checks = 0;

function check(label, ok, detail) {
  checks += 1;
  if (ok) return;
  failures += 1;
  console.log(`  ✗ ${label}${detail === undefined ? '' : `  → ${JSON.stringify(detail)}`}`);
}

const act = (page, src, ...params) => page.evaluate(([s, p]) => new Function('s', 'p', s)(window.__shimai, p), [src, params]);
const pose = (page, id) => act(page, 'return s.scene.debugPiecePose(p[0]);', id);
const point = (page, fid, cid) => act(page, 'return s.scene.debugScreenPoint(p[0], p[1]);', fid, cid ?? undefined);
const rec = (page, id) => act(page, `const f = s.getState().furniture.find((x) => x.id === p[0]);
  return f ? { x: f.x, z: f.z, rotation: f.rotation, restsOn: f.restsOn ?? null, restsIn: f.restsIn ?? null } : null;`, id);
// what the scene reports, with the lists it may not have yet as empty lists
const info = (page) => act(page, `const i = s.scene.debugInfo();
  for (const k of ['openCells', 'volumes', 'shownLabels', 'glowCells', 'ghosts']) i[k] = Array.isArray(i[k]) ? i[k] : [];
  return i;`);
const openSide = (page, fid, cid) => act(page, 'return s.scene.debugOpenSide ? s.scene.debugOpenSide(p[0], p[1]) : "(no debugOpenSide)";', fid, cid);
// whether piece `id` stands inside the space of its compartment `cid` of `sid` (clampInCell leaves it where it is)
const insideCell = (page, id, sid, cid) => act(page, `const all = s.getState().furniture;
  const f = all.find((x) => x.id === p[0]); const sup = all.find((x) => x.id === p[1]);
  const c = s.model.clampInCell(f, sup, s.model.findCell(sup, p[2]), f.x, f.z);
  return c.x === f.x && c.z === f.z;`, id, sid, cid);
const near = (a, b) => !!a && Object.keys(b).every((k) => Math.abs(a[k] - b[k]) < 1e-6);
// How piece `id` is framed: its body on screen and the area the UI leaves uncovered (CSS px), the camera (room cm),
// its local z in the frame of support `sid` and the front of that support (local z), and the room.
const framing = (page, id, sid) => act(page, `const r = s.scene.debugScreenRect(p[0]);
  const c = s.scene.debugInfo().camera;
  const cam = { x: c.x * 100, y: c.y * 100, z: c.z * 100 };
  const sup = s.getState().furniture.find((x) => x.id === p[1]);
  const { width, depth, height } = s.getState().room;
  return { ...r, cam, lz: s.model.toLocal(sup, cam.x, cam.z).lz, front: sup.depth / 2, room: { width, depth, height } };`, id, sid);
// The screen rect (CSS px) of the eight corners of a room-cm box, null when one is behind the camera.
const screenBox = (page, b) => act(page, `const b = p[0];
  const xs = [];
  const ys = [];
  for (const x of [b.x0, b.x1]) for (const y of [b.y0, b.y1]) for (const z of [b.z0, b.z1]) {
    const q = s.scene.debugProject({ x, y, z });
    if (!q) return null;
    xs.push(q.x);
    ys.push(q.y);
  }
  return { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) };`, b);
const within = (r, v) => !!r && r.left >= v.left && r.right <= v.right && r.top >= v.top && r.bottom <= v.bottom;
// the camera in front of the support, below the ceiling and inside the room
const placed = (fr) => fr.lz > fr.front && fr.cam.y < fr.room.height && Math.abs(fr.cam.x) < fr.room.width / 2
  && Math.abs(fr.cam.z) < fr.room.depth / 2;
// How wide (CSS px) the selected 引き出しケース in the 下段 showed at c697231, which framed the whole front of the 下段
// with it: 45.5×64.5 px on the phone (390×844, the sheet half up; drawer fronts 14–15 px high) and 119.5×169.2 px on
// the desktop (1440×900 beside the panel; drawer fronts 38 px high). Framed closely, it shows at least twice as wide.
const WIDE_C697231 = { phone: 45.5, desktop: 119.5 };

async function settle(page) {
  await page.waitForTimeout(60);
  await waitIdle(page);
}

// Switches the page theme the way the app watches it (data-theme), and waits for the scene to redraw.
async function theme(page, value) {
  await page.evaluate((v) => document.documentElement.setAttribute('data-theme', v), value);
  await page.waitForFunction((v) => window.__shimai.getState().theme === v, value, { timeout: 5000 });
  await settle(page);
}

// One picture in the light theme and one in the dark theme.
async function shots(page, device, name) {
  for (const t of ['light', 'dark']) {
    if (t === 'dark') await theme(page, 'dark');
    await settle(page);
    files.push(await screenshot(page, `scene-${device}-incell-${name}-${t}`));
  }
  await theme(page, 'light');
}

// True once the stored record of `id` passes `test` (an expression over f), false after the timeout.
async function until(page, id, test, timeout = 5000) {
  try {
    await page.waitForFunction(([fid, src]) => {
      const f = window.__shimai.getState().furniture.find((x) => x.id === fid);
      return !!f && new Function('f', `return (${src});`)(f);
    }, [id, test], { timeout, polling: 50 });
    return true;
  } catch {
    return false;
  }
}

const overview = async (page) => {
  await act(page, 's.actions.back(); s.actions.back(); s.actions.back(); s.actions.back();');
  await settle(page);
};

async function run(device) {
  const mobile = device === 'phone';
  console.log(`\n[${device}]`);
  const app = await launchScene({ mobile, seed: await sampleInCloset({ withBasket: true }) });
  const { page } = app;
  const ins = INSETS[device];
  const drag = mobile ? touchDrag : mouseDrag;
  const D = device;
  try {
    await cover(page, ins.peek);
    await overview(page);

    // 1. where they are drawn: on the floor of their compartment, turned like it
    const dc = await pose(page, 'f-dcase');
    check(`1. ${D}: the 引き出しケース stands on the floor of the 押し入れ's 下段 (−122.5, 4, −9.5), at 90°`,
      near(dc, { x: -122.5, y: 4, z: -9.5, rotation: 90 }), dc);
    const bk = await pose(page, 'f-basket');
    check('…the かご on the floor of the 本棚\'s 5段目 (−55, 6, −118.5), at 0°', near(bk, { x: -55, y: 6, z: -118.5, rotation: 0 }), bk);

    // 2. the overview: every compartment closed, the labels of the 押し入れ and the 本棚 but none of the boxes in them
    let i = await info(page);
    check(`2. ${D} overview: no compartment open`, i.openCells.length === 0, i.openCells);
    check('…labels on the 押し入れ and the 本棚, none on the boxes inside them',
      i.shownLabels.includes('f-closet') && i.shownLabels.includes('f-bookshelf')
      && !i.shownLabels.includes('f-dcase') && !i.shownLabels.includes('f-basket'), i.shownLabels);
    await shots(page, D, 'closed');

    // 3. the 押し入れ focused: a tap where the 引き出しケース stands behind the closed 下段 opens the 下段, on its side
    await cover(page, ins.half);
    await act(page, 's.actions.selectFurniture("f-closet");');
    await settle(page);
    let pt = await point(page, 'f-dcase');
    await tapAt(page, mobile, pt);
    await settle(page);
    let sel = await selection(page);
    i = await info(page);
    check(`3. ${D}: the 押し入れ focused, a tap on the 引き出しケース behind the closed 下段 selects the 下段`,
      sel.furnitureId === 'f-closet' && sel.cellId === 'cl3', { pt, sel });
    check('…which opens, alone', i.openCells.join() === 'f-closet/cl3', i.openCells);
    let side = await openSide(page, 'f-closet', 'cl3');
    check('…on the left, the half the 引き出しケース stands in', side === 'left', side);
    await shots(page, D, 'open');

    // 4. a tap on the 引き出しケース in the open half selects it; the 下段 stays open for it, without the yellow volume,
    // and the camera looks from in front of the 押し入れ, which does not fade
    pt = await point(page, 'f-dcase');
    await tapAt(page, mobile, pt);
    await settle(page);
    sel = await selection(page);
    i = await info(page);
    check(`4. ${D}: a tap on the 引き出しケース in the open half selects it`, sel.furnitureId === 'f-dcase' && !sel.cellId, { pt, sel });
    check('…the 下段 stays open for it, without the yellow volume',
      i.openCells.includes('f-closet/cl3') && !i.volumes.some((v) => v.startsWith('f-closet/')), { open: i.openCells, volumes: i.volumes });
    const cam = await act(page, `const c = s.scene.debugInfo().camera;
      return s.model.toLocal(s.getState().furniture.find((x) => x.id === 'f-closet'), c.x * 100, c.z * 100);`);
    check('…the camera stands in front of the 押し入れ', cam.lz > 40, cam);
    check('…and the 押し入れ does not fade', !i.ghosts.includes('f-closet'), i.ghosts);
    // framed closely, as a box on a top is, with a little of its 下段 around it
    let fr = await framing(page, 'f-dcase', 'f-closet');
    const wide = fr.piece.right - fr.piece.left;
    check(`…framed closely: ${Math.round(wide)} px wide, at least twice its ${WIDE_C697231[D]} px at c697231`,
      wide >= 2 * WIDE_C697231[D], fr.piece);
    check(`…all of it in view${mobile ? ' (above the sheet)' : ''}, the camera below the ceiling and inside the room`,
      within(fr.piece, fr.visible) && placed(fr), fr);
    side = await openSide(page, 'f-closet', 'cl3');
    check('…(still the left half)', side === 'left', side);
    await shots(page, D, 'box');
    pt = await point(page, 'f-dcase', 'dc2');
    await tapAt(page, mobile, pt);
    await settle(page);
    sel = await selection(page);
    i = await info(page);
    check('…a tap on its 2段目 opens that drawer, the 下段 still open',
      sel.furnitureId === 'f-dcase' && sel.cellId === 'dc2' && i.openCells.includes('f-dcase/dc2') && i.openCells.includes('f-closet/cl3'),
      { pt, sel, open: i.openCells });
    const drawer = await screenBox(page, await act(page, 'return s.scene.debugMoverBox("f-dcase", "dc2");'));
    fr = await framing(page, 'f-dcase', 'f-closet');
    check('…the 2段目 pulled out stays in view, and all of the box', within(drawer, fr.visible) && within(fr.piece, fr.visible), { drawer, fr });
    await act(page, 's.actions.back(); s.actions.back();');
    await settle(page);
    sel = await selection(page);
    i = await info(page);
    check('…back on the 下段 (from the 引き出しケース): still open, now with its yellow volume',
      sel.furnitureId === 'f-closet' && sel.cellId === 'cl3' && i.openCells.join() === 'f-closet/cl3' && i.volumes.join() === 'f-closet/cl3',
      { sel, open: i.openCells, volumes: i.volumes });

    // 5. the 本棚 focused: a tap on the かご through the open front of the 5段目 selects the かご; 30 cm to its side,
    // the 5段目
    await overview(page);
    await act(page, 's.actions.selectFurniture("f-bookshelf");');
    await settle(page);
    pt = await point(page, 'f-basket');
    await tapAt(page, mobile, pt);
    await settle(page);
    sel = await selection(page);
    check(`5. ${D}: the 本棚 focused, a tap on the かご through the open front of the 5段目 selects the かご`,
      sel.furnitureId === 'f-basket' && !sel.cellId, { pt, sel });
    fr = await framing(page, 'f-basket', 'f-bookshelf');
    check('…framed from in front of the 本棚, below the ceiling and inside the room, all of the かご in view',
      placed(fr) && within(fr.piece, fr.visible), fr);
    // its lid lifts only as far as the board over the 5段目 lets it (the 5段目 is 33 cm high, the かご 24 cm; closed,
    // the lid's top is at 30 cm)
    await act(page, 's.actions.selectCell("f-basket", "bk1");');
    await settle(page);
    const lid = await act(page, 'return s.scene.debugMoverBox ? s.scene.debugMoverBox("f-basket", "bk1") : null;');
    const ceiling = await act(page, `const f = s.getState().furniture.find((x) => x.id === 'f-bookshelf');
      return s.model.findCell(f, 'bs5').y1;`);
    check('…its lid opened, under the board over the 5段目', !!lid && lid.y1 > 32 && lid.y1 <= ceiling, { lid, ceiling });
    const lidShown = lid && await screenBox(page, lid);
    check('…in view', within(lidShown, fr.visible), { lidShown, visible: fr.visible });
    await shots(page, D, 'lid');
    await act(page, 's.actions.selectFurniture("f-bookshelf");');
    await settle(page);
    pt = await act(page, 'return s.scene.debugProject(p[0]);', { x: -25, y: 18, z: -105 });
    await tapAt(page, mobile, pt);
    await settle(page);
    sel = await selection(page);
    check('…a tap on the 5段目 30 cm to the side of the かご selects the 5段目', sel.furnitureId === 'f-bookshelf' && sel.cellId === 'bs5', { pt, sel });

    // 6. the half of the slide that opens: the one holding the selected box, or with more boxes for the compartment
    await overview(page);
    await act(page, 'return s.actions.moveFurniture("f-dcase", { x: -122.5, z: -90.5 });');
    let ok = await until(page, 'f-dcase', 'f.x === -122.5 && f.z === -90.5 && f.restsIn === "cl3"');
    await act(page, 's.actions.selectFurniture("f-dcase");');
    await settle(page);
    side = await openSide(page, 'f-closet', 'cl3');
    check(`6. ${D}: the 引き出しケース moved into the right half of the 下段 and selected: the right half opens`, ok && side === 'right', { ok, side });
    await act(page, 's.actions.selectCell("f-closet", "cl3");');
    await settle(page);
    side = await openSide(page, 'f-closet', 'cl3');
    check('…the 下段 itself selected: still the right half, where its only box is', side === 'right', side);
    await act(page, 's.actions.selectFurniture("f-dcase");');
    await settle(page);
    await act(page, 'return s.actions.moveFurniture("f-dcase", { x: -122.5, z: -9.5 });');
    ok = await until(page, 'f-dcase', 'f.x === -122.5 && f.z === -9.5 && f.restsIn === "cl3"');
    await settle(page);
    side = await openSide(page, 'f-closet', 'cl3');
    i = await info(page);
    check('…moved back into the left half while selected: the left half opens instead',
      ok && side === 'left' && i.openCells.includes('f-closet/cl3'), { ok, side, open: i.openCells });

    // 6a. a box in each half: the 下段 selected opens the half facing the room (a tie); a tap on the closed half where
    // the other box stands opens that half instead, and that box then answers a tap. The half last shown stays open on
    // the way back to the 下段; with no box behind the closed half, a tap there closes the 下段 as before.
    const id3 = await act(page, `const f = s.getState().furniture.find((x) => x.id === 'f-dcase');
      const { id, createdAt, updatedAt, ...rest } = f;
      return s.store.addFurniture({ ...rest, name: '引き出しケース 3', z: -90.5, sample: false });`);
    ok = await until(page, id3, 'f.restsIn === "cl3" && f.z === -90.5');
    await act(page, 's.actions.selectCell("f-closet", "cl3");');
    await settle(page);
    side = await openSide(page, 'f-closet', 'cl3');
    check(`6a. ${D}: a box in each half, the 下段 selected: the half facing the room opens`, ok && side === 'left', { ok, side });
    const at = await pose(page, id3);
    pt = await act(page, 'return s.scene.debugProject(p[0]);', { x: at.x + 17.5, y: 20, z: at.z });
    await tapAt(page, mobile, pt);
    await settle(page);
    sel = await selection(page);
    side = await openSide(page, 'f-closet', 'cl3');
    check('…a tap on the closed half where the other box stands opens that half, the 下段 still selected',
      sel.furnitureId === 'f-closet' && sel.cellId === 'cl3' && side === 'right', { pt, sel, side });
    pt = await point(page, id3);
    await tapAt(page, mobile, pt);
    await settle(page);
    sel = await selection(page);
    check('…that box then answers a tap', sel.furnitureId === id3 && !sel.cellId, { pt, sel });
    await act(page, 's.actions.back();');
    await settle(page);
    sel = await selection(page);
    side = await openSide(page, 'f-closet', 'cl3');
    check('…back on the 下段, its half stays open', sel.cellId === 'cl3' && side === 'right', { sel, side });
    await act(page, 's.actions.selectFurniture("f-dcase");');
    await settle(page);
    await act(page, 's.actions.back();');
    await settle(page);
    side = await openSide(page, 'f-closet', 'cl3');
    check('…the 引き出しケース selected and back: the left half, where it stands, stays open', side === 'left', side);
    await act(page, 'return s.store.deleteFurniture(p[0]);', id3);
    await page.waitForFunction((fid) => !window.__shimai.getState().furniture.some((f) => f.id === fid), id3, { timeout: 5000 });
    await overview(page);
    await act(page, 's.actions.selectCell("f-closet", "cl3");');
    await settle(page);
    pt = await act(page, 'return s.scene.debugProject(p[0]);', { x: at.x + 17.5, y: 20, z: at.z });
    await tapAt(page, mobile, pt);
    await settle(page);
    sel = await selection(page);
    i = await info(page);
    check('…with no box behind the closed half, a tap there closes the 下段',
      sel.furnitureId === 'f-closet' && !sel.cellId && i.openCells.length === 0, { pt, sel, open: i.openCells });

    // 6b. wherever a box stands, it is framed closely from in front of its support, below the ceiling and inside the
    // room, with a drawer or its lid open in view: the 引き出しケース in the 天袋, a かご in the カラーボックス (turned
    // at 270°)
    const reframe = async (id) => {
      await cover(page, ins.peek);
      await overview(page);
      await cover(page, ins.half);
      await act(page, 's.actions.selectFurniture(p[0]);', id);
      await settle(page);
    };
    // compartment `cid` of `id` opened: its moving part (drawer, lid) and all of `id` in view
    const openedInView = async (id, sid, cid) => {
      await act(page, 's.actions.selectCell(p[0], p[1]);', id, cid);
      await settle(page);
      const part = await screenBox(page, await act(page, 'return s.scene.debugMoverBox(p[0], p[1]);', id, cid));
      const f = await framing(page, id, sid);
      return { ok: within(part, f.visible) && within(f.piece, f.visible), part, f };
    };
    await act(page, 'return s.actions.placeFurniture("f-dcase", "f-closet", "cl1");');
    ok = await until(page, 'f-dcase', 'f.restsIn === "cl1"');
    await reframe('f-dcase');
    fr = await framing(page, 'f-dcase', 'f-closet');
    check(`6b. ${D}: the 引き出しケース in the 天袋 selected: framed from in front of the 押し入れ, below the ceiling and inside the room, all of it in view`,
      ok && placed(fr) && within(fr.piece, fr.visible), fr);
    await shots(page, D, 'high');
    let opened = await openedInView('f-dcase', 'f-closet', 'dc1');
    check('…its 1段目 pulled out stays in view', opened.ok, opened);
    await act(page, 'return s.actions.placeFurniture("f-dcase", "f-closet", "cl3");');
    ok = await until(page, 'f-dcase', 'f.restsIn === "cl3" && f.x === -122.5 && f.z === -9.5');
    check('…(back in the 下段)', ok, await rec(page, 'f-dcase'));
    const cb = await act(page, 'return s.actions.addFurniture("basket", { onto: "f-colorbox", cell: "cb2" });');
    ok = await until(page, cb, 'f.restsIn === "cb2"');
    await reframe(cb);
    fr = await framing(page, cb, 'f-colorbox');
    check('…a かご in the カラーボックス (turned at 270°) selected: framed from in front of it, below the ceiling and inside the room, all of it in view',
      ok && placed(fr) && within(fr.piece, fr.visible), fr);
    const cbLid = await act(page, 'return s.model.computeCells(s.getState().furniture.find((f) => f.id === p[0]))[0].id;', cb);
    opened = await openedInView(cb, 'f-colorbox', cbLid);
    check('…its lid open stays in view', opened.ok, opened);
    await shots(page, D, 'turned');
    await act(page, 'return s.store.deleteFurniture(p[0]);', cb);
    await page.waitForFunction((fid) => !window.__shimai.getState().furniture.some((f) => f.id === fid), cb, { timeout: 5000 });
    await settle(page);

    // 7. search: a thing in the 引き出しケース shows its label and the 押し入れ's (as a hit), and the 下段 glows with
    // the drawer
    await cover(page, ins.peek);
    await overview(page);
    await act(page, 's.actions.setQuery("マスク");');
    await settle(page);
    i = await info(page);
    check(`7. ${D}: search マスク: labels on the 引き出しケース and the 押し入れ`,
      i.shownLabels.includes('f-dcase') && i.shownLabels.includes('f-closet') && !i.shownLabels.includes('f-basket'), i.shownLabels);
    check('…its 1段目 glows, and the 押し入れ\'s 下段 with it',
      i.glowCells.includes('f-dcase/dc1') && i.glowCells.includes('f-closet/cl3') && i.glowCells.length === 2, i.glowCells);
    await shots(page, D, 'search');
    await act(page, 's.actions.clearQuery();');
    await settle(page);

    // 8. edit mode: the selected 引き出しケース opens its 下段 (no yellow volume), shows its label, and drags inside it
    await act(page, 's.actions.setMode("edit");');
    await settle(page);
    await act(page, 's.sceneCallbacks.onEditSelect("f-dcase");');
    await settle(page);
    i = await info(page);
    check(`8. ${D} edit: the 引き出しケース selected opens its 下段, without the yellow volume`,
      i.openCells.join() === 'f-closet/cl3' && i.volumes.length === 0, { open: i.openCells, volumes: i.volumes });
    check('…its label shows, the かご\'s does not', i.shownLabels.includes('f-dcase') && !i.shownLabels.includes('f-basket'), i.shownLabels);
    await shots(page, D, 'edit');
    const vp = page.viewportSize();
    const start = await rec(page, 'f-dcase');
    let moved = false;
    for (const dir of [-1, 1]) {
      const from = await point(page, 'f-dcase');
      const to = { x: Math.max(4, Math.min(vp.width - 4, from.x + dir * 900)), y: from.y };
      await drag(page, from, to, { steps: 12 });
      await page.waitForTimeout(450); // a refused move is put back after 400 ms
      await settle(page);
      const r = await rec(page, 'f-dcase');
      const inside = await insideCell(page, 'f-dcase', 'f-closet', 'cl3');
      check(`…dragged far ${dir < 0 ? 'left' : 'right'} (${mobile ? 'touch' : 'mouse'}): still in the 下段, inside it`,
        r.restsOn === 'f-closet' && r.restsIn === 'cl3' && inside, { from, to, r, inside });
      const p = await pose(page, 'f-dcase');
      check('…and drawn where it is stored', near(p, { x: r.x, y: 4, z: r.z }), { p, r });
      moved ||= r.x !== start.x || r.z !== start.z;
    }
    check('…(the drags moved it)', moved, { start, end: await rec(page, 'f-dcase') });
    await act(page, 'return s.actions.moveFurniture("f-dcase", { x: -122.5, z: -9.5 });');
    await until(page, 'f-dcase', 'f.x === -122.5 && f.z === -9.5');

    // the 押し入れ dragged 20 cm into the room: the 引き出しケース goes along, still in its 下段
    await act(page, 's.sceneCallbacks.onEditSelect("f-closet");');
    await settle(page);
    i = await info(page);
    check('…the 押し入れ selected instead: the 下段 closes', i.openCells.length === 0, i.openCells);
    const closetBefore = await rec(page, 'f-closet');
    const caseBefore = await rec(page, 'f-dcase');
    const from = await act(page, 'return s.scene.debugProject(p[0]);', { x: -100, y: 140, z: -50 });
    const to = await act(page, 'return s.scene.debugProject(p[0]);', { x: -80, y: 140, z: -50 });
    await drag(page, from, to, { steps: 12 });
    ok = await until(page, 'f-closet', `f.x !== ${closetBefore.x}`);
    const closetAfter = await rec(page, 'f-closet');
    ok = ok && await until(page, 'f-dcase', `f.x === ${caseBefore.x + closetAfter.x - closetBefore.x}`);
    await settle(page);
    const caseAfter = await rec(page, 'f-dcase');
    let p = await pose(page, 'f-dcase');
    check('…the 押し入れ dragged 20 cm into the room carries the 引き出しケース along, still in its 下段',
      ok && Math.abs(closetAfter.x - closetBefore.x - 20) <= 1 && caseAfter.z - caseBefore.z === closetAfter.z - closetBefore.z
      && caseAfter.restsIn === 'cl3' && near(p, { x: caseAfter.x, y: 4, z: caseAfter.z }), { closetBefore, closetAfter, caseBefore, caseAfter, p });

    // a second 引き出しケース written onto the same spot of the 下段 (by another device), selected: tinted red
    const id2 = await act(page, `const f = s.getState().furniture.find((x) => x.id === 'f-dcase');
      const { id, createdAt, updatedAt, ...rest } = f;
      return s.store.addFurniture({ ...rest, name: '引き出しケース 2', sample: false });`);
    await until(page, id2, 'f.restsIn === "cl3"');
    await act(page, 's.sceneCallbacks.onEditSelect(p[0]);', id2);
    await settle(page);
    i = await info(page);
    check('…a second 引き出しケース written onto its spot in the 下段, selected, is tinted red', i.selectedOverlap === true, i.selectedOverlap);
    await act(page, 'return s.store.deleteFurniture(p[0]);', id2);
    await page.waitForFunction((fid) => !window.__shimai.getState().furniture.some((f) => f.id === fid), id2, { timeout: 5000 });
    await settle(page);

    // 9. its compartment gone (another device): the 引き出しケース is drawn on the floor
    await act(page, 'return s.store.updateFurniture("f-dcase", { restsIn: "zz" });');
    ok = await until(page, 'f-dcase', 'f.restsIn === "zz"');
    await settle(page);
    p = await pose(page, 'f-dcase');
    check(`9. ${D}: its 下段 gone (restsIn zz): the 引き出しケース is drawn on the floor`, ok && p?.y === 0, p);

    check(`10. ${D}: no console errors`, app.consoleErrors.length === 0, app.consoleErrors);
  } finally {
    await app.close();
  }
}

for (const d of devices) {
  try {
    await run(d);
  } catch (error) {
    check(`${d}: crashed`, false, String(error.stack || error).split('\n').slice(0, 4).join(' | '));
  }
}
console.log(files.join('\n'));
console.log(`\n${failures ? `FAILED ${failures}/${checks}` : `PASSED ${checks} checks`}`);
process.exit(failures ? 1 : 0);
