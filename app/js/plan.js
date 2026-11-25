// The shape view's figure (design 2026-11-05 §7.4, §7.5, §7.8): a room's outline seen from above, in SVG, with its
// walls, the length of each wall outside it, its corners and the pieces standing on the floor, and HTML buttons over
// it for the corners and the walls (keyboard and screen readers pick them; 44 px on touch). The figure draws and
// reports what the pointer does; the editor snaps, checks and saves. Room coordinates are cm (x to the right, z toward
// the front, so down the figure); the figure is laid out in CSS px.
import { wallsOf, cornerAngle } from './roomshape.js';
import { OPENING_KINDS, PAIR_SHARE, windowOpen } from './openings.js';

const NS = 'http://www.w3.org/2000/svg';
const DRAG_PX = 4;      // a corner pressed and moved farther than this is dragged
const CLOSE_PX = 24;    // a press let go this near the first corner closes the drawing (design §7.4)
const GAP = 6;          // px between a wall and its length
const DOT_R = 9;        // px: a corner's dot with its ring, which the lengths keep clear of
const NUDGE = 4;        // px: the step a length is slid or moved out by to clear a corner or another length
const PUSH_MAX = 28;    // px: how much farther out than GAP a length may go
const SEARCH = 2000;    // places tried at most when looking for room where no length covers anything
const MIN_H = 180;      // the figure's least height in px
const GRID = 50;        // cm between the lines of the grid shown while drawing
const JAMB = 4.5;       // px: half a jamb, the tick at each end of a door or a window
const SLIDE_OFF = 1.8;  // px: how far a sliding door's two leaves stand off the wall's line, one each side
const OUT_R = 12;       // px: the most a door opening out of the room is drawn outside the wall (the figure ends there)

// As model.formatCm: one decimal at most.
const fmt = (v) => String(Math.round((Number.isFinite(+v) ? +v : 0) * 10) / 10);

function svgEl(doc, tag, attrs = {}) {
  const node = doc.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  return node;
}

function boundsOf(points) {
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const p of points) {
    x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x);
    z0 = Math.min(z0, p.z); z1 = Math.max(z1, p.z);
  }
  return { x0, x1, z0, z1 };
}

// createPlan({ doc, label, front }) → { root, update, toScreen, fromScreen, on, handle, cancel, destroy }.
// update({ outline, pieces, selected, draw, frame }): the corners to draw ({ id, x, z }, clockwise), the footprints of
// the pieces on the floor (each a list of { x, z }), the picked wall or corner ({ kind, id } or null), the drawing in
// progress ({ points, hover, closed } or null) and the part of the room to show ({ x0, x1, z0, z1 }).
// Events: select ({ kind: 'wall' | 'corner', id } or null), drag / drop (corner id, { x, z } in cm as the pointer
// put it, gesture), dragcancel (corner id, gesture), drawpoint ({ x, z }), drawclose, hover ({ x, z } or null).
export function createPlan({ doc, label, front = '手前' }) {
  const win = doc.defaultView || globalThis;
  const svg = svgEl(doc, 'svg', { class: 'ed-plan-svg', 'aria-hidden': 'true', focusable: 'false' });
  const grid = svgEl(doc, 'g', { class: 'ed-plan-grid' });
  const ghost = svgEl(doc, 'polygon', { class: 'ed-plan-ghost' });
  const floor = svgEl(doc, 'polygon', { class: 'ed-plan-floor' });
  const pieceLayer = svgEl(doc, 'g', { class: 'ed-plan-pieces' });
  const walls = svgEl(doc, 'polygon', { class: 'ed-plan-walls' });
  const picked = svgEl(doc, 'line', { class: 'ed-plan-picked' });
  const openLayer = svgEl(doc, 'g', { class: 'ed-plan-openings' });
  const hits = svgEl(doc, 'g', { class: 'ed-plan-hits' });
  const drawLayer = svgEl(doc, 'g', { class: 'ed-plan-draw' });
  svg.append(grid, ghost, floor, pieceLayer, walls, picked, openLayer, hits, drawLayer);
  const handles = doc.createElement('div');
  handles.className = 'ed-plan-handles';
  const tip = doc.createElement('span');
  tip.className = 'ed-plan-tip';
  tip.hidden = true;
  const stage = doc.createElement('div');
  stage.className = 'ed-plan-stage';
  stage.append(svg, handles, tip);
  const caption = doc.createElement('p');
  caption.className = 'ed-plan-front';
  caption.textContent = front;
  const root = doc.createElement('div');
  root.className = 'ed-plan';
  root.tabIndex = -1;
  root.setAttribute('role', 'group');
  root.setAttribute('aria-label', label);
  root.setAttribute('data-sheet-nodrag', ''); // the phone's sheet leaves a finger on the figure alone
  root.append(stage, caption);

  const listeners = new Map();
  const emit = (type, ...args) => { for (const fn of listeners.get(type) ?? []) fn(...args); };
  const buttons = new Map();   // 'c:id' / 'w:id' → button
  let shown = null;            // the last update's arguments
  let L = null;                // the layout: px per cm (s), the origin (ox, oy), the stage's size (W, H)
  let room = { l: 0, r: 0, t: 0, b: 0 }; // px more on each side for the lengths moved out (placeLengths)
  let press = null;            // the pointer pressed on the figure
  let gesture = 0;

  const sx = (x) => L.ox + x * L.s;
  const sy = (z) => L.oy + z * L.s;
  const pointsOf = (list) => list.map((p) => `${sx(p.x).toFixed(2)},${sy(p.z).toFixed(2)}`).join(' ');
  const origin = () => {
    const r = stage.getBoundingClientRect();
    return { x: r.left + stage.clientLeft, y: r.top + stage.clientTop };
  };
  const cssPx = (name, fallback) => {
    const v = parseFloat(win.getComputedStyle?.(root).getPropertyValue(name));
    return Number.isFinite(v) ? v : fallback;
  };

  function toScreen(x, z) {
    if (!L) return null;
    const o = origin();
    return { x: o.x + sx(x), y: o.y + sy(z) };
  }

  function fromScreen(cx, cy) {
    if (!L) return null;
    const o = origin();
    return { x: (cx - o.x - L.ox) / L.s, z: (cy - o.y - L.oy) / L.s };
  }

  // The buttons in reading order (corner 1, wall 1, corner 2, wall 2 …), kept by id so the focus stays on one.
  function syncButtons(outline, selected) {
    const active = doc.activeElement;
    const had = active && handles.contains(active) ? active : null;
    const want = [];
    const ws = wallsOf(outline);
    outline.forEach((c, i) => {
      let cb = buttons.get(`c:${c.id}`);
      if (!cb) {
        cb = doc.createElement('button');
        cb.type = 'button';
        cb.className = 'ed-plan-corner';
        cb.dataset.corner = c.id;
        buttons.set(`c:${c.id}`, cb);
      }
      let wb = buttons.get(`w:${c.id}`);
      if (!wb) {
        wb = doc.createElement('button');
        wb.type = 'button';
        wb.className = 'ed-plan-wall';
        wb.dataset.wall = c.id;
        wb.append(doc.createElement('span'));
        wb.firstChild.className = 'ed-plan-len';
        buttons.set(`w:${c.id}`, wb);
      }
      const angle = fmt(cornerAngle(outline, i));
      const len = fmt(ws[i].length);
      setAttr(cb, 'aria-label', `角${i + 1}、角度${angle}°`);
      setAttr(cb, 'aria-pressed', String(selected?.kind === 'corner' && selected.id === c.id));
      setAttr(wb, 'aria-label', `壁${i + 1}、長さ${len}cm`);
      setAttr(wb, 'aria-pressed', String(selected?.kind === 'wall' && selected.id === c.id));
      if (wb.firstChild.textContent !== `${len}cm`) wb.firstChild.textContent = `${len}cm`;
      want.push(cb, wb);
    });
    const keep = new Set(want);
    for (const [key, b] of buttons) {
      if (keep.has(b)) continue;
      buttons.delete(key);
      b.remove();
    }
    want.forEach((b, i) => {
      if (handles.children[i] !== b) handles.insertBefore(b, handles.children[i] || null);
    });
    if (had && had.isConnected && doc.activeElement !== had) had.focus({ preventScroll: true });
  }

  // Room for the corners and, outside the walls, for their lengths (their buttons are 44 px on touch), each side, plus
  // what a length moved farther out needs (extra).
  function padsFor(ws, sizes, drawing, extra) {
    if (drawing) return { l: 14, r: 14, t: 14, b: 14 };
    const hit = cssPx('--plan-hit', 30);
    const wallHit = cssPx('--plan-wall-hit', 0);
    const pad = { l: hit / 2 + 4, r: hit / 2 + 4, t: hit / 2 + 4, b: hit / 2 + 4 };
    ws.forEach((w, i) => {
      const [lw, lh] = sizes[i];
      const ox = w.uz, oy = 0 - w.ux; // outward
      const d = GAP + (Math.abs(ox) * lw) / 2 + (Math.abs(oy) * lh) / 2;
      const ex = Math.abs(ox) * d + Math.max(lw, wallHit) / 2 + 2;
      const ey = Math.abs(oy) * d + Math.max(lh, wallHit) / 2 + 2;
      if (ox < -1e-3) pad.l = Math.max(pad.l, ex);
      if (ox > 1e-3) pad.r = Math.max(pad.r, ex);
      if (oy < -1e-3) pad.t = Math.max(pad.t, ey);
      if (oy > 1e-3) pad.b = Math.max(pad.b, ey);
    });
    if (extra) for (const k of ['l', 'r', 't', 'b']) pad[k] += extra[k];
    return pad;
  }

  function layout(ws, sizes, frame, drawing, extra) {
    const W = stage.clientWidth;
    if (!(W > 0)) return null;
    const pad = padsFor(ws, sizes, drawing, extra);
    const fw = Math.max(1, frame.x1 - frame.x0), fh = Math.max(1, frame.z1 - frame.z0);
    const maxH = Math.min(460, Math.max(260, (win.innerHeight || 800) * 0.55));
    let s = Math.min((W - pad.l - pad.r) / fw, (maxH - pad.t - pad.b) / fh);
    if (!(s > 0)) s = 0.05;
    const H = Math.max(MIN_H, Math.round(fh * s + pad.t + pad.b));
    return {
      W, H, s,
      ox: pad.l + (W - pad.l - pad.r - fw * s) / 2 - frame.x0 * s,
      oy: pad.t + (H - pad.t - pad.b - fh * s) / 2 - frame.z0 * s,
    };
  }

  // Where each wall's length goes ({ x, y } its middle, x0 … y1 its box, in px): outside the wall by its middle; when
  // that covers a corner or a length placed before it, slid along the wall, then moved farther out, a step at a time,
  // to the first place that covers neither. When a length still covers something (one placed before it can take the
  // only room it has, as round a notch), places where none covers anything are looked for, the walls with the fewest
  // of them first (SEARCH tries at most): each wall's places as before and then slid on past its ends until clear of
  // them, off the walls and outside the room. Where there are none (many short walls in a small figure), each length
  // where it covers least, a length's text before a corner.
  function placeLengths(outline, ws, sizes) {
    const dots = outline.map((c) => ({ x: sx(c.x), y: sy(c.z) }));
    const onDots = (r) => {
      let c = 0;
      for (const p of dots) {
        const dx = Math.max(r.x0, Math.min(p.x, r.x1)) - p.x, dy = Math.max(r.y0, Math.min(p.y, r.y1)) - p.y;
        c += Math.max(0, DOT_R + 2 - Math.hypot(dx, dy)) * 12;
      }
      return c;
    };
    const overlap = (r, q) => {
      const ow = Math.min(r.x1, q.x1) - Math.max(r.x0, q.x0) + 2, oh = Math.min(r.y1, q.y1) - Math.max(r.y0, q.y0) + 2;
      return ow > 0 && oh > 0 ? ow * oh : 0;
    };
    // A wall within 4 px of the place (it meets the box grown by 4), or the place's middle inside the room.
    const onWalls = (r) => dots.some((a, k) => {
      const b = dots[(k + 1) % dots.length];
      const x0 = r.x0 - 4, x1 = r.x1 + 4, y0 = r.y0 - 4, y1 = r.y1 + 4;
      if (Math.max(a.x, b.x) < x0 || Math.min(a.x, b.x) > x1 || Math.max(a.y, b.y) < y0 || Math.min(a.y, b.y) > y1) return false;
      // Not all of the box's corners on one side of the wall's line.
      const side = (x, y) => Math.sign((b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x));
      return Math.abs(side(x0, y0) + side(x1, y0) + side(x0, y1) + side(x1, y1)) < 4;
    });
    const inRoom = (r) => {
      let inside = false;
      dots.forEach((a, k) => {
        const b = dots[(k + 1) % dots.length];
        if ((a.y > r.y) !== (b.y > r.y) && r.x < a.x + ((r.y - a.y) * (b.x - a.x)) / (b.y - a.y)) inside = !inside;
      });
      return inside;
    };
    // Wall i's places in the order they are tried (with those past its ends: past), each handed to visit until it
    // returns true.
    const placesOf = (i, past, visit) => {
      const w = ws[i], [lw, lh] = sizes[i];
      const ox = w.uz, oy = 0 - w.ux; // outward
      const d = GAP + (Math.abs(ox) * lw) / 2 + (Math.abs(oy) * lh) / 2;
      const mx = sx((w.a.x + w.b.x) / 2), my = sy((w.a.z + w.b.z) / 2);
      // As far along the wall as keeps the length beside it.
      const slide = Math.max(0, (w.length * L.s - Math.abs(w.ux) * lw - Math.abs(w.uz) * lh) / 2);
      const along = Math.abs(w.ux) * lw + Math.abs(w.uz) * lh; // the length's size along the wall
      const at = (e, t) => {
        const x = mx + ox * (d + e) + w.ux * t, y = my + oy * (d + e) + w.uz * t;
        return { x, y, x0: x - lw / 2, x1: x + lw / 2, y0: y - lh / 2, y1: y + lh / 2 };
      };
      for (let e = 0; e <= PUSH_MAX; e += NUDGE) {
        for (let k = 0; k <= Math.ceil(slide / NUDGE); k += 1) {
          const t = Math.min(slide, k * NUDGE);
          if (visit(at(e, t)) || (t && visit(at(e, -t)))) return;
        }
      }
      if (!past) return;
      for (let e = 0; e <= PUSH_MAX; e += NUDGE) {
        for (let t = slide + NUDGE; t <= (w.length * L.s + along) / 2 + GAP; t += NUDGE) {
          if (visit(at(e, t)) || visit(at(e, -t))) return;
        }
      }
    };
    const placed = [];
    let clean = true;
    ws.forEach((_, i) => {
      let spot = null, least = Infinity;
      placesOf(i, false, (r) => {
        const c = placed.reduce((sum, q) => sum + overlap(r, q), onDots(r));
        if (c < least) { spot = r; least = c; }
        return !c;
      });
      placed.push(spot);
      if (least > 0) clean = false;
    });
    if (clean) return placed;
    const free = ws.map((_, i) => {
      const list = [];
      placesOf(i, true, (r) => {
        if (!onDots(r) && !onWalls(r) && !inRoom(r)) list.push(r);
        return false;
      });
      return list;
    });
    const order = ws.map((_, i) => i).sort((a, b) => free[a].length - free[b].length || a - b);
    const found = [];
    let tries = SEARCH;
    const fill = (k) => {
      if (k === order.length) return true;
      const before = order.slice(0, k);
      for (const r of free[order[k]]) {
        tries -= 1;
        if (tries < 0) return false;
        if (before.some((j) => overlap(r, found[j]))) continue;
        found[order[k]] = r;
        if (fill(k + 1)) return true;
      }
      return false;
    };
    return fill(0) ? found : placed;
  }

  // How far the lengths' buttons (44 px on touch) reach past the stage's edges, each side; null when they all fit.
  function beyond(spots, wallHit) {
    const over = { l: 0, r: 0, t: 0, b: 0 };
    for (const r of spots) {
      const hw = Math.max(r.x1 - r.x0, wallHit) / 2, hh = Math.max(r.y1 - r.y0, wallHit) / 2;
      over.l = Math.max(over.l, 2 - (r.x - hw));
      over.r = Math.max(over.r, r.x + hw + 2 - L.W);
      over.t = Math.max(over.t, 2 - (r.y - hh));
      over.b = Math.max(over.b, r.y + hh + 2 - L.H);
    }
    return Object.values(over).some((v) => v > 0.5) ? over : null;
  }

  function update(next) {
    shown = next;
    const { outline, pieces = [], selected = null, draw = null, openings = [], opening = null } = next;
    const frame = next.frame ?? boundsOf(outline);
    root.classList.toggle('is-drawing', !!draw);
    handles.hidden = !!draw;
    if (!draw) syncButtons(outline, selected);
    const ws = wallsOf(outline);
    // Every length's size before any button moves (a size read after a move lays the page out again).
    const sizes = ws.map((w) => {
      const pill = draw ? null : buttons.get(`w:${w.id}`)?.firstChild;
      return [pill?.offsetWidth || 48, pill?.offsetHeight || 22];
    });
    // A length that would be cut off at the stage's edge makes room on that side, and the figure is laid out again. A
    // corner being dragged (a frame given) keeps the layout the figure had when it was pressed, so the figure stays still
    // under the finger while the corner's walls turn and their lengths change.
    let spots = null;
    const held = next.frame && !draw && press?.corner && press.layout?.W === stage.clientWidth ? press.layout : null;
    if (held) {
      L = held;
      spots = placeLengths(outline, ws, sizes);
    } else if (next.frame) {
      L = layout(ws, sizes, frame, !!draw, room);
      if (L && !draw) spots = placeLengths(outline, ws, sizes);
    } else {
      room = { l: 0, r: 0, t: 0, b: 0 };
      for (let pass = 1; ; pass += 1) {
        L = layout(ws, sizes, frame, !!draw, room);
        if (!L || draw) break;
        spots = placeLengths(outline, ws, sizes);
        const over = pass < 3 ? beyond(spots, cssPx('--plan-wall-hit', 0)) : null;
        if (!over) break;
        room = { l: room.l + over.l, r: room.r + over.r, t: room.t + over.t, b: room.b + over.b };
      }
    }
    if (!L) return;
    stage.style.height = `${L.H}px`;
    svg.setAttribute('width', L.W);
    svg.setAttribute('height', L.H);
    svg.setAttribute('viewBox', `0 0 ${L.W} ${L.H}`);

    grid.replaceChildren();
    if (draw) {
      for (let x = Math.ceil(frame.x0 / GRID) * GRID; x <= frame.x1; x += GRID) {
        grid.append(svgEl(doc, 'line', { x1: sx(x), y1: sy(frame.z0), x2: sx(x), y2: sy(frame.z1) }));
      }
      for (let z = Math.ceil(frame.z0 / GRID) * GRID; z <= frame.z1; z += GRID) {
        grid.append(svgEl(doc, 'line', { x1: sx(frame.x0), y1: sy(z), x2: sx(frame.x1), y2: sy(z) }));
      }
    }
    // While drawing the room as it is stays as a dashed line to draw over.
    ghost.setAttribute('points', draw ? pointsOf(outline) : '');
    floor.setAttribute('points', draw ? '' : pointsOf(outline));
    walls.setAttribute('points', draw ? '' : pointsOf(outline));
    pieceLayer.replaceChildren(...(draw ? [] : pieces.map((p) => svgEl(doc, 'polygon', { points: pointsOf(p) }))));

    const pick = !draw && selected?.kind === 'wall' ? ws.find((w) => w.id === selected.id) : null;
    picked.setAttribute('visibility', pick ? 'visible' : 'hidden');
    if (pick) {
      const ends = { x1: sx(pick.a.x), y1: sy(pick.a.z), x2: sx(pick.b.x), y2: sy(pick.b.z) };
      for (const [k, v] of Object.entries(ends)) picked.setAttribute(k, v);
    }
    drawOpenings(draw ? [] : openings, opening);
    hits.replaceChildren(...(draw ? [] : ws.map((w) => svgEl(doc, 'line', {
      'data-hit': w.id, x1: sx(w.a.x), y1: sy(w.a.z), x2: sx(w.b.x), y2: sy(w.b.z),
    }))));

    if (!draw) {
      outline.forEach((c) => {
        const b = buttons.get(`c:${c.id}`);
        b.style.left = `${sx(c.x)}px`;
        b.style.top = `${sy(c.z)}px`;
      });
      ws.forEach((w, i) => {
        const b = buttons.get(`w:${w.id}`);
        b.style.left = `${spots[i].x}px`;
        b.style.top = `${spots[i].y}px`;
      });
    }
    drawDrawing(draw);
  }

  // The doors and windows (design 2026-11-12, 2026-11-15), as model.placedOpenings gives them (a, b: the ends on the
  // wall's inside line; line: the wall): a gap in the wall's line with a jamb at each end; in it a swinging leaf
  // standing open and the arc it sweeps (into the room, or out of it and then small: one for a 片開き戸, two for a
  // 両開き戸 and a 親子ドア), a 折れ戸's two panels folded, a 片引き戸's leaf beside the wall and its run dashed, an
  // 引き違い戸's two leaves, an 引き込み戸's leaf and its pocket in the wall, a window's pane (two side by side for
  // 引き違い, one with a stroke out for すべり出し, one for FIX). The one picked in the panel (`pickedId`) is drawn in the
  // accent colour.
  // How much of its own width a 片引き戸's run or an 引き込み戸's pocket has before the wall's end (1: all of it).
  const run = (p) => {
    const width = p.s1 - p.s0;
    const room = p.hinge === 'right' ? p.line.length - p.s1 : p.s0;
    return width > 0 ? Math.max(0, Math.min(1, room / width)) : 0;
  };

  function drawOpenings(list, pickedId) {
    const nodes = [];
    for (const p of list) {
      const w = p.line;
      if (!w || !p.a || !p.b) continue;
      const door = OPENING_KINDS[p.kind]?.group === 'door';
      const g = svgEl(doc, 'g', {
        class: `ed-plan-opening ${door ? 'is-door' : 'is-window'}${p.id === pickedId ? ' is-picked' : ''}`, 'data-opening': p.id, 'data-kind': p.kind,
      });
      const ax = sx(p.a.x), ay = sy(p.a.z), bx = sx(p.b.x), by = sy(p.b.z);
      const line = (cls, x1, y1, x2, y2) => svgEl(doc, 'line', { class: cls, x1: x1.toFixed(2), y1: y1.toFixed(2), x2: x2.toFixed(2), y2: y2.toFixed(2) });
      g.append(line('ed-plan-gap', ax, ay, bx, by));
      for (const [x, y] of [[ax, ay], [bx, by]]) g.append(line('ed-plan-jamb', x - w.nx * JAMB, y - w.nz * JAMB, x + w.nx * JAMB, y + w.nz * JAMB));
      const out = p.swing === 'out';
      const dir = out ? -1 : 1;
      const right = p.hinge === 'right';
      const len = Math.hypot(bx - ax, by - ay);
      const at = (t) => [ax + (bx - ax) * t, ay + (by - ay) * t];
      // a leaf hinged at h whose closed tip is at f, standing open at right angles and the arc it sweeps
      const swing = ([hx, hy], [fx, fy]) => {
        const full = Math.hypot(fx - hx, fy - hy);
        // (a door opening out of the room is drawn small, OUT_R at most: the figure has no room outside the walls)
        const r = out ? Math.min(full, OUT_R) : full;
        const tx = hx + dir * w.nx * r, ty = hy + dir * w.nz * r;
        const ex = full > 0 ? hx + (fx - hx) * (r / full) : fx, ey = full > 0 ? hy + (fy - hy) * (r / full) : fy;
        // (the arc runs from the open leaf's tip to the closed leaf's: clockwise on screen when the tip is to its left)
        const sweep = (tx - hx) * (ey - hy) - (ty - hy) * (ex - hx) > 0 ? 1 : 0;
        g.append(svgEl(doc, 'path', {
          class: 'ed-plan-arc', d: `M${tx.toFixed(2)} ${ty.toFixed(2)}A${r.toFixed(2)} ${r.toFixed(2)} 0 0 ${sweep} ${ex.toFixed(2)} ${ey.toFixed(2)}`,
        }));
        g.append(line('ed-plan-leaf', hx, hy, tx, ty));
      };
      const A = [ax, ay], B = [bx, by];
      if (p.kind === 'door') swing(right ? B : A, right ? A : B);
      else if (p.kind === 'doubleDoor') {
        swing(A, at(0.5));
        swing(B, at(0.5));
      } else if (p.kind === 'pairDoor') {
        const m = at(right ? 1 - PAIR_SHARE : PAIR_SHARE);
        swing(right ? B : A, m);
        swing(right ? A : B, m);
      } else if (p.kind === 'foldDoor') {
        // the two panels folded half way toward the hinge: a V standing out of the wall on the side it opens to
        const [hx, hy] = right ? B : A;
        const ux = ((right ? ax : bx) - hx) / (len || 1), uy = ((right ? ay : by) - hy) / (len || 1);
        const r = out ? Math.min(len / 2, OUT_R) : len / 2;
        const jx = hx + ux * r * 0.5 + dir * w.nx * r * 0.866, jy = hy + uy * r * 0.5 + dir * w.nz * r * 0.866;
        g.append(line('ed-plan-leaf', hx, hy, jx, jy), line('ed-plan-leaf', jx, jy, hx + ux * r, hy + uy * r));
      } else if (p.kind === 'singleSlide') {
        // the leaf beside the wall on its side, and dashed the stretch it runs over on the side it opens to
        const ox = dir * w.nx * SLIDE_OFF * 2, oy = dir * w.nz * SLIDE_OFF * 2;
        const k = run(p), ux = (bx - ax) * k, uy = (by - ay) * k;
        g.append(line('ed-plan-leaf', ax + ox, ay + oy, bx + ox, by + oy));
        if (right) g.append(line('ed-plan-arc', bx + ox, by + oy, bx + ux + ox, by + uy + oy));
        else g.append(line('ed-plan-arc', ax - ux + ox, ay - uy + oy, ax + ox, ay + oy));
      } else if (p.kind === 'slide') {
        const mx = (ax + bx) / 2, my = (ay + by) / 2, ox = w.nx * SLIDE_OFF, oy = w.nz * SLIDE_OFF;
        const lap = Math.min(4, len / 6), ux = w.ux * lap, uy = w.uz * lap;
        g.append(line('ed-plan-leaf', ax + ox, ay + oy, mx + ux + ox, my + uy + oy), line('ed-plan-leaf', mx - ux - ox, my - uy - oy, bx - ox, by - oy));
      } else if (p.kind === 'pocketSlide') {
        // the leaf in the wall's line, and dashed the pocket in the wall it goes into
        const k = run(p), ux = (bx - ax) * k, uy = (by - ay) * k;
        g.append(line('ed-plan-leaf', ax, ay, bx, by));
        if (right) g.append(line('ed-plan-pocket', bx, by, bx + ux, by + uy));
        else g.append(line('ed-plan-pocket', ax - ux, ay - uy, ax, ay));
      } else {
        const how = windowOpen(p);
        if (how === 'slide') {
          const mx = (ax + bx) / 2, my = (ay + by) / 2, ox = w.nx * SLIDE_OFF, oy = w.nz * SLIDE_OFF;
          const lap = Math.min(4, len / 6), ux = w.ux * lap, uy = w.uz * lap;
          g.append(line('ed-plan-pane', ax + ox, ay + oy, mx + ux + ox, my + uy + oy), line('ed-plan-pane', mx - ux - ox, my - uy - oy, bx - ox, by - oy));
        } else {
          g.append(line('ed-plan-pane', ax, ay, bx, by));
          // すべり出し: a stroke from its near end, out of the room
          if (how === 'casement') {
            const k = Math.min(14, len * 0.4) / (len || 1);
            g.append(line('ed-plan-sash', ax, ay, ax + (bx - ax) * k - w.nx * 8, ay + (by - ay) * k - w.nz * 8));
          }
        }
      }
      nodes.push(g);
    }
    openLayer.replaceChildren(...nodes);
  }

  function drawDrawing(draw) {
    drawLayer.replaceChildren();
    tip.hidden = true;
    if (!draw) return;
    const pts = draw.points ?? [];
    if (pts.length > 1) {
      drawLayer.append(svgEl(doc, draw.closed ? 'polygon' : 'polyline', { class: 'ed-plan-path', points: pointsOf(pts) }));
    }
    const last = pts[pts.length - 1];
    if (draw.hover && last && !draw.closed) {
      const h = draw.hover;
      drawLayer.append(svgEl(doc, 'line', { class: 'ed-plan-next', x1: sx(last.x), y1: sy(last.z), x2: sx(h.x), y2: sy(h.z) }));
      drawLayer.append(svgEl(doc, 'circle', { class: 'ed-plan-hover', cx: sx(h.x), cy: sy(h.z), r: 4 }));
      tip.textContent = `${fmt(Math.hypot(h.x - last.x, h.z - last.z))}cm`;
      tip.hidden = false;
      const tw = tip.offsetWidth, th = tip.offsetHeight;
      const x = Math.min(L.W - tw - 4, Math.max(4, sx(h.x) + 12));
      const y = Math.min(L.H - th - 4, Math.max(4, sy(h.z) - th - 10));
      tip.style.left = `${x}px`;
      tip.style.top = `${y}px`;
    }
    pts.forEach((p, i) => {
      const first = i === 0;
      drawLayer.append(svgEl(doc, 'circle', {
        class: first ? `ed-plan-first${pts.length >= 3 && !draw.closed ? ' is-closing' : ''}` : 'ed-plan-point',
        cx: sx(p.x), cy: sy(p.z), r: first ? 7 : 4.5,
      }));
    });
  }

  // ---------------------------------------------------------------------------------------- pointer

  function onDown(e) {
    if (!shown || !L || !e.isPrimary || (e.pointerType === 'mouse' && e.button !== 0)) return;
    if (shown.draw) {
      press = { id: e.pointerId, x: e.clientX, y: e.clientY, draw: true, moved: false };
      try { stage.setPointerCapture(e.pointerId); } catch { /* the pointer is gone */ }
      return;
    }
    const corner = e.target.closest?.('.ed-plan-corner');
    const wall = e.target.closest?.('.ed-plan-wall');
    const hit = e.target.closest?.('[data-hit]');
    if (corner) {
      const c = shown.outline.find((p) => p.id === corner.dataset.corner);
      if (!c) return;
      corner.focus({ preventScroll: true });
      emit('select', { kind: 'corner', id: c.id });
      gesture += 1;
      press = {
        id: e.pointerId, x: e.clientX, y: e.clientY, corner: c.id, cx: c.x, cz: c.z, s: L.s, layout: L, gesture, moved: false,
      };
      try { corner.setPointerCapture(e.pointerId); } catch { /* the pointer is gone */ }
    } else if (wall) {
      wall.focus({ preventScroll: true });
      emit('select', { kind: 'wall', id: wall.dataset.wall });
    } else if (hit) {
      emit('select', { kind: 'wall', id: hit.getAttribute('data-hit') });
    } else {
      emit('select', null);
    }
  }

  const dragPoint = (p, e) => ({ x: p.cx + (e.clientX - p.x) / p.s, z: p.cz + (e.clientY - p.y) / p.s });

  function onMove(e) {
    const p = press;
    if (p && e.pointerId === p.id) {
      if (!p.moved && Math.hypot(e.clientX - p.x, e.clientY - p.y) > DRAG_PX) p.moved = true;
      if (p.corner && p.moved) emit('drag', p.corner, dragPoint(p, e), p.gesture);
      return;
    }
    if (shown?.draw && e.pointerType === 'mouse' && !e.buttons) emit('hover', fromScreen(e.clientX, e.clientY));
  }

  function onUp(e) {
    const p = press;
    if (!p || e.pointerId !== p.id) return;
    press = null;
    if (p.draw) {
      // The corner goes where the press is let go, also after the finger slid to the place meant (design §7.4); a press
      // let go off the figure (a swipe out of it) adds none.
      const draw = shown?.draw;
      const r = stage.getBoundingClientRect();
      if (!draw || e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) return;
      const first = draw.points?.[0];
      if (first && draw.points.length >= 3) {
        const at = toScreen(first.x, first.z);
        if (Math.hypot(e.clientX - at.x, e.clientY - at.y) <= CLOSE_PX) {
          emit('drawclose');
          return;
        }
      }
      emit('drawpoint', fromScreen(e.clientX, e.clientY));
    } else if (p.corner && p.moved) {
      emit('drop', p.corner, dragPoint(p, e), p.gesture);
    }
  }

  function onCancel(e) {
    const p = press;
    if (!p || e.pointerId !== p.id) return;
    press = null;
    if (p.corner && p.moved) emit('dragcancel', p.corner, p.gesture);
  }

  // Enter or Space on a corner or a wall picks it (a pointer picks on its press).
  function onClick(e) {
    const b = e.target.closest?.('button');
    if (!b || e.detail !== 0) return;
    emit('select', b.dataset.corner != null ? { kind: 'corner', id: b.dataset.corner } : { kind: 'wall', id: b.dataset.wall });
  }

  const onLeave = (e) => { if (shown?.draw && e.pointerType === 'mouse') emit('hover', null); };

  stage.addEventListener('pointerdown', onDown);
  stage.addEventListener('pointermove', onMove);
  stage.addEventListener('pointerup', onUp);
  stage.addEventListener('pointercancel', onCancel);
  stage.addEventListener('pointerleave', onLeave);
  handles.addEventListener('click', onClick);

  // A new width (the panel, the phone turned) lays the figure out again.
  const resize = win.ResizeObserver ? new win.ResizeObserver(() => {
    if (shown && stage.clientWidth > 0 && stage.clientWidth !== L?.W) update(shown);
  }) : null;
  resize?.observe(root);

  return {
    root,
    update,
    toScreen,
    fromScreen,
    on(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    // The button of a corner or a wall (null when the figure has none).
    handle: (kind, id) => buttons.get(`${kind === 'corner' ? 'c' : 'w'}:${id}`) ?? null,
    // Forgets the press under way: a drag gives no more events (Esc, a shape from elsewhere).
    cancel() {
      press = null;
    },
    destroy() {
      resize?.disconnect();
      listeners.clear();
    },
  };
}

function setAttr(node, name, value) {
  if (node.getAttribute(name) !== value) node.setAttribute(name, value);
}

// A small static picture of an outline and the pieces on its floor (the room view's 部屋の形, the templates).
export function miniPlan(doc, outline, pieces = []) {
  const svg = svgEl(doc, 'svg', { class: 'ed-mplan', 'aria-hidden': 'true', focusable: 'false', preserveAspectRatio: 'xMidYMid meet' });
  if (!Array.isArray(outline) || outline.length < 3) return svg;
  const b = boundsOf(outline);
  const m = Math.max(b.x1 - b.x0, b.z1 - b.z0) * 0.06 || 1;
  svg.setAttribute('viewBox', `${b.x0 - m} ${b.z0 - m} ${b.x1 - b.x0 + 2 * m} ${b.z1 - b.z0 + 2 * m}`);
  const pts = (list) => list.map((p) => `${p.x},${p.z}`).join(' ');
  svg.append(svgEl(doc, 'polygon', { class: 'ed-mplan-floor', points: pts(outline), 'vector-effect': 'non-scaling-stroke' }));
  for (const p of pieces) svg.append(svgEl(doc, 'polygon', { class: 'ed-mplan-piece', points: pts(p) }));
  return svg;
}
