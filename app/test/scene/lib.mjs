// Shared helpers for the scene tests: boots the app with stand-ins for ui.js / editor.js (so only the controller
// and the real scene run) and waits for the scene to settle.
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchApp, waitForReady } from '../browser.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));

export const INSETS = {
  phone: { peek: { top: 72, right: 0, bottom: 220, left: 0 }, half: { top: 72, right: 0, bottom: 440, left: 0 } },
  desktop: { peek: { top: 72, right: 404, bottom: 0, left: 0 }, half: { top: 72, right: 404, bottom: 0, left: 0 } },
};

export async function launchScene({ mobile = false, colorScheme = 'light', reducedMotion = 'no-preference', ...rest } = {}) {
  const app = await launchApp({ mobile, colorScheme, reducedMotion, ...rest });
  const fake = async (file) => {
    const body = await readFile(path.join(HERE, file));
    return (route) => route.fulfill({ status: 200, body, headers: { 'content-type': 'text/javascript; charset=utf-8' } });
  };
  await app.context.route('**/js/ui.js', await fake('fake-ui.js'));
  await app.context.route('**/js/editor.js', await fake('fake-editor.js'));
  await app.page.reload();
  await waitForReady(app.page);
  await app.page.waitForFunction(() => window.__shimai.getState().sceneStatus !== 'loading', null, { timeout: 20000 });
  app.consoleErrors.length = 0; // the first load ran the real ui.js; only this run counts
  // SwiftShader compiles shaders very slowly: let the scene's shader warm-up finish before timing anything
  await app.page.waitForFunction(() => window.__shimai.scene?.debugInfo?.().warmed, null, { timeout: 40000, polling: 100 });
  await waitIdle(app.page);
  return app;
}

// Resolves once the scene has no frame scheduled and nothing animating (two checks in a row).
export async function waitIdle(page, { timeout = 8000 } = {}) {
  await page.evaluate(() => { window.__idleOnce = false; });
  try {
    await page.waitForFunction(() => {
      const info = window.__shimai.scene?.debugInfo?.();
      if (!info) return false;
      const idle = !info.animating;
      const was = window.__idleOnce;
      window.__idleOnce = idle;
      return idle && was;
    }, null, { timeout, polling: 60 });
  } catch (error) {
    const info = await page.evaluate(() => window.__shimai.scene?.debugInfo?.()).catch((e) => String(e));
    console.error('waitIdle: scene still busy', JSON.stringify(info));
    throw error;
  }
}

export function cover(page, insets) {
  return page.evaluate((ins) => window.__fakeUI.cover(ins), insets);
}

export function storageCells(page) {
  return page.evaluate(() => {
    const { getState, model } = window.__shimai;
    const st = getState();
    const out = [];
    for (const f of st.roomFurniture) {
      for (const c of model.storageCells(f)) out.push({ fid: f.id, cid: c.id, label: c.label, kind: c.kind, fname: f.name });
    }
    return out;
  });
}

export function selection(page) {
  return page.evaluate(() => window.__shimai.getState().selection);
}

export async function tapAt(page, mobile, pt) {
  if (mobile) await page.touchscreen.tap(pt.x, pt.y);
  else await page.mouse.click(pt.x, pt.y);
}
