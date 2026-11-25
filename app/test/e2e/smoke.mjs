// Smoke test: boots the app on a phone and on a desktop with the sample seed and drives the core flow
// through window.__shimai. Exit code 1 on any failure. Screenshots go to test/out/.
import { launchApp, waitForReady, screenshot } from '../browser.mjs';

let failures = 0;
function check(label, ok, detail) {
  if (ok) console.log(`  ✓ ${label}`);
  else {
    failures += 1;
    console.log(`  ✗ ${label}${detail === undefined ? '' : `  → ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`}`);
  }
}

const summary = () => window.__shimai.getState();

async function run(mobile) {
  const name = mobile ? 'phone' : 'desktop';
  console.log(`\n[${name}]`);
  const app = await launchApp({ mobile });
  const { page } = app;
  try {
    const s = await page.evaluate(() => {
      const st = window.__shimai.getState();
      return { ready: st.ready, kind: st.storeKind, rooms: st.rooms.length, furniture: st.furniture.length, items: st.items.length, room: st.room?.name, layout: st.layout };
    });
    check('state.ready', s.ready === true, s);
    check('db mode with the sample room', s.kind === 'db' && s.room === 'サンプルの部屋', s);
    check('6 furniture, 27 items', s.furniture === 6 && s.items === 27, s);
    check(`layout is ${mobile ? 'mobile' : 'desktop'}`, s.layout === (mobile ? 'mobile' : 'desktop'), s.layout);

    await page.waitForFunction(() => window.__shimai.getState().sceneStatus !== 'loading', null, { timeout: 15000 });
    const sceneInfo = await page.evaluate(() => ({ status: window.__shimai.getState().sceneStatus, info: window.__shimai.scene?.debugInfo?.() }));
    check('3D scene ready with 6 pieces', sceneInfo.status === 'ready' && sceneInfo.info?.furnitureCount === 6, sceneInfo);

    const found = await page.evaluate(() => {
      window.__shimai.actions.setQuery('はさみ');
      return window.__shimai.getState().searchResults.map((r) => r.item.name);
    });
    check('setQuery("はさみ") finds ハサミ first', found[0] === 'ハサミ', found);
    const revealed = await page.evaluate(() => {
      const hit = window.__shimai.getState().searchResults[0].item;
      window.__shimai.actions.revealItem(hit.id);
      return window.__shimai.getState().selection;
    });
    check('revealItem selects デスク › センター引き出し', revealed.furnitureId === 'f-desk' && revealed.cellId === 'dk1' && revealed.itemId === 'i-017', revealed);
    await page.waitForTimeout(150);
    await screenshot(page, `smoke-${name}-search`);
    await page.evaluate(() => { window.__shimai.actions.clearQuery(); window.__shimai.actions.back(); window.__shimai.actions.back(); });

    const saved = await page.evaluate(async () => {
      const canvas = document.createElement('canvas');
      canvas.width = 640;
      canvas.height = 480;
      const g = canvas.getContext('2d');
      g.fillStyle = '#2c4f86';
      g.fillRect(0, 0, 640, 480);
      g.fillStyle = '#e8c35a';
      g.fillRect(120, 120, 300, 160);
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
      const photoFile = new File([blob], 'mizugi.png', { type: 'image/png' });
      const id = await window.__shimai.actions.saveItem({ name: '水着', note: '夏用', furnitureId: 'f-chest', cellId: 'ch2', photoFile });
      const item = window.__shimai.getState().items.find((i) => i.id === id);
      const url = window.__shimai.actions.photoUrl(item?.photo);
      const res = await fetch(url);
      return { id, photo: item?.photo, url, status: res.status, type: res.headers.get('content-type'), bytes: (await res.arrayBuffer()).byteLength };
    });
    check('saveItem with a PNG photo returns an id', !!saved.id && !!saved.photo, saved);
    check('photo is served from /_blob/<id> with 200', saved.url === `/_blob/${saved.photo}` && saved.status === 200 && saved.bytes > 0, saved);
    check('photo was re-encoded as JPEG', saved.type === 'image/jpeg', saved.type);

    await page.reload();
    await waitForReady(page);
    const persisted = await page.evaluate((id) => !!window.__shimai.getState().items.find((i) => i.id === id && i.name === '水着'), saved.id);
    check('the new item survives a reload', persisted);
    await page.evaluate((id) => window.__shimai.actions.selectItem(id), saved.id);
    const sel = await page.evaluate(summary);
    check('selecting it opens タンス › 2段目', sel.selection.furnitureId === 'f-chest' && sel.selection.cellId === 'ch2' && sel.selection.itemId === saved.id, sel.selection);
    await page.waitForTimeout(150);
    await screenshot(page, `smoke-${name}-item`);

    const removed = await page.evaluate(async ({ id }) => {
      await window.__shimai.actions.deleteItem(id);
      const st = window.__shimai.getState();
      return { stillThere: st.items.some((i) => i.id === id), selection: st.selection, items: st.items.length };
    }, saved);
    // Checked from Node: a 404 fetched by the page would itself log a console error.
    const blobStatus = (await fetch(new URL(`/_blob/${saved.photo}`, app.url))).status;
    check('deleteItem removes the item', !removed.stillThere && removed.items === 27, removed);
    check('…and its photo asset (404)', blobStatus === 404, blobStatus);
    check('…and deselects it', removed.selection.itemId === null, removed.selection);

    await page.waitForTimeout(100);
    check('no console errors', app.consoleErrors.length === 0, app.consoleErrors);
    check('no requests to other hosts', app.blockedRequests.length === 0, app.blockedRequests);
  } catch (error) {
    failures += 1;
    console.log(`  ✗ crashed: ${error.stack || error}`);
    await screenshot(page, `smoke-${name}-crash`).catch(() => {});
  } finally {
    await app.close();
  }
}

const started = Date.now();
await run(true);
await run(false);
console.log(`\n${failures ? `FAILED (${failures})` : 'PASSED'} in ${((Date.now() - started) / 1000).toFixed(1)} s`);
process.exit(failures ? 1 : 0);
