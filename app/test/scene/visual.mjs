// Screenshot matrix of the 3D scene (fake UI blocks stand in for the top bar and sheet/panel).
//   node test/scene/visual.mjs [phone|desktop] [light|dark] [overview,focus,open,search,edit] [only=f-chest] [showroom]
// With no device/theme/shot arguments it runs everything. Files: test/out/scene-<device>-<theme>-<shot>.png
import { screenshot } from '../browser.mjs';
import { launchScene, waitIdle, cover, storageCells, INSETS } from './lib.mjs';
import { touchDrag, mouseDrag } from './drag.mjs';
import { SHOWROOM } from './showroom.mjs';

const args = process.argv.slice(2);
const pickArg = (list) => {
  const chosen = list.filter((v) => args.includes(v));
  return chosen.length ? chosen : list;
};
const devices = pickArg(['phone', 'desktop']);
const themes = pickArg(['light', 'dark']);
const shotArg = args.find((a) => /^[a-z,]+$/.test(a) && a.split(',').every((s) => ['overview', 'focus', 'open', 'search', 'edit'].includes(s)));
const shots = shotArg ? shotArg.split(',') : ['overview', 'focus', 'open', 'search', 'edit'];
const only = args.find((a) => a.startsWith('only='))?.slice(5).split(',') ?? null;
const showroom = args.includes('showroom');
const files = [];

const act = (page, fn, ...a) => page.evaluate(([src, params]) => {
  // eslint-disable-next-line no-new-func
  return new Function('s', 'p', src)(window.__shimai, params);
}, [fn, a]);

async function shot(page, name) {
  files.push(await screenshot(page, name));
}

async function run(device, theme) {
  const mobile = device === 'phone';
  const app = await launchScene({ mobile, colorScheme: theme, ...(showroom ? { seed: SHOWROOM } : {}) });
  const { page } = app;
  const tag = `scene-${device}-${theme}${showroom ? '-showroom' : ''}`;
  try {
    const ins = INSETS[device];
    if (shots.includes('overview')) {
      await cover(page, ins.peek);
      await act(page, 's.actions.back(); s.actions.back();');
      await waitIdle(page);
      await shot(page, `${tag}-overview`);
    }
    const cells = await storageCells(page);
    const fids = [...new Set(cells.map((c) => c.fid))].filter((f) => !only || only.includes(f));
    if (shots.includes('focus')) {
      await cover(page, ins.half);
      for (const fid of fids) {
        await act(page, 's.actions.selectFurniture(p[0]);', fid);
        await waitIdle(page);
        await shot(page, `${tag}-focus-${fid}`);
      }
    }
    if (shots.includes('open')) {
      await cover(page, ins.half);
      for (const c of cells.filter((x) => fids.includes(x.fid))) {
        await act(page, 's.actions.selectCell(p[0], p[1]);', c.fid, c.cid);
        await waitIdle(page);
        await shot(page, `${tag}-open-${c.fid}-${c.cid}`);
      }
    }
    if (shots.includes('search')) {
      await cover(page, ins.peek);
      await act(page, 's.actions.back(); s.actions.back(); s.actions.back();');
      await act(page, 's.actions.setQuery(p[0]);', showroom ? 'コ' : '布団');
      await page.waitForTimeout(900);
      await shot(page, `${tag}-search`);
      await act(page, 's.actions.revealItem(s.getState().searchResults[0].item.id);');
      await cover(page, ins.half);
      await waitIdle(page, { timeout: 12000 });
      await shot(page, `${tag}-search-reveal`);
      await act(page, 's.actions.clearQuery(); s.actions.back(); s.actions.back(); s.actions.back();');
    }
    if (shots.includes('edit')) {
      await cover(page, mobile ? ins.peek : ins.half);
      await act(page, 's.actions.setMode("edit");');
      await waitIdle(page);
      const dragId = showroom ? 'w-cabinet' : 'f-chest';
      await act(page, 's.sceneCallbacks.onEditSelect(p[0]);', dragId);
      await waitIdle(page);
      await shot(page, `${tag}-edit`);
      const from = await act(page, 'return s.scene.debugScreenPoint(p[0]);', dragId);
      const to = { x: from.x - (mobile ? 70 : 160), y: from.y + (mobile ? 10 : 30) };
      const drag = mobile ? touchDrag : mouseDrag;
      await drag(page, from, to, { hold: true, steps: 12 });
      await page.waitForTimeout(120);
      await shot(page, `${tag}-edit-drag`);
      await drag.release(page, to);
      await page.waitForTimeout(500);
      await waitIdle(page);
      await shot(page, `${tag}-edit-dropped`);
      await act(page, 's.actions.setCameraPreset("top");');
      await waitIdle(page);
      await shot(page, `${tag}-edit-top`);
      await act(page, 's.actions.setCameraPreset("perspective"); s.actions.setMode("view");');
      await waitIdle(page);
    }
    if (app.consoleErrors.length) console.log(`${tag}: console errors`, app.consoleErrors);
  } finally {
    await app.close();
  }
}

for (const device of devices) {
  for (const theme of themes) await run(device, theme);
}
console.log(files.join('\n'));
