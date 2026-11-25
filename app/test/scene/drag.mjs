// Pointer drags for the scene tests: real touch input through CDP (Playwright's touchscreen only taps) and mouse.
//   await touchDrag(page, from, to, { steps, hold })  — hold: true leaves the finger down; touchDrag.release(page, to)
const sessions = new WeakMap();

async function cdp(page) {
  let s = sessions.get(page);
  if (!s) {
    s = await page.context().newCDPSession(page);
    sessions.set(page, s);
  }
  return s;
}

const lerpPt = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });

export async function touchDrag(page, from, to, { steps = 10, hold = false, stepMs = 16 } = {}) {
  const s = await cdp(page);
  await s.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: from.x, y: from.y, id: 1 }] });
  for (let i = 1; i <= steps; i++) {
    const p = lerpPt(from, to, i / steps);
    await page.waitForTimeout(stepMs);
    await s.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: p.x, y: p.y, id: 1 }] });
  }
  if (!hold) await touchDrag.release(page, to);
}
touchDrag.release = async (page) => {
  const s = await cdp(page);
  await s.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
};

// Two fingers moving apart/together (pinch) or in parallel (pan): from/to are [p0, p1] pairs.
export async function touchPair(page, from, to, { steps = 10, stepMs = 16 } = {}) {
  const s = await cdp(page);
  const pts = (a, b) => [{ x: a.x, y: a.y, id: 1 }, { x: b.x, y: b.y, id: 2 }];
  await s.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pts(from[0], from[1]) });
  for (let i = 1; i <= steps; i++) {
    await page.waitForTimeout(stepMs);
    await s.send('Input.dispatchTouchEvent', {
      type: 'touchMove', touchPoints: pts(lerpPt(from[0], to[0], i / steps), lerpPt(from[1], to[1], i / steps)),
    });
  }
  await s.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}

export async function mouseDrag(page, from, to, { steps = 10, hold = false, stepMs = 16 } = {}) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  for (let i = 1; i <= steps; i++) {
    const p = lerpPt(from, to, i / steps);
    await page.waitForTimeout(stepMs);
    await page.mouse.move(p.x, p.y);
  }
  if (!hold) await page.mouse.up();
}
mouseDrag.release = async (page) => {
  await page.mouse.up();
};
