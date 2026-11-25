// 3D room for しまいどころ (SPEC §7, §10): a procedural diorama built from the data — wood-grain floor, plaster
// walls with baseboards, and every piece of furniture assembled from model.computeCells().
// Rendering is on demand only: camera moves, animations and data changes request a frame; nothing runs while idle.
// Units: 1 three.js unit = 1 m. Data and the model helpers use cm (CM converts).
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import * as model from './model.js';

const CM = 0.01;
const DEG = Math.PI / 180;
const TAP_SLOP = 8;            // px a tap may wander (SPEC §7)
const TAP_MS = 600;
const DRAG_SLOP = 4;           // px before an edit-mode press on the selected piece becomes a drag
const FLY_MS = 620;
const OPEN_MS = 420;
const FADE_MS = 240;
const INSET_MS = 300;
const PULSE_MS = 5600;         // search glows pulse this long, then hold steady
const PULSE_PERIOD = 1300;
const GHOST = 0.16;            // opacity of furniture standing between the camera and the focused piece
const WALL_T = 9;              // cm
const STUB_H = 4;              // cm a cut-away wall keeps
const CUT_MARGIN = 0.25;       // m: a wall is cut once the camera is this close to its plane (or beyond it)
const BASE_H = 7;              // cm diorama slab under the floor
const SKIRT_H = 6;             // cm baseboard (巾木)
const SKIRT_T = 1.2;           // cm it stands out from the wall
const BACK_MIN = SKIRT_T + 0.2; // drawn back panels are at least this thick so a baseboard never shows inside a piece
const GAP = 0.25;              // cm between a front and the frame around it
const KICK_IN = 6;             // cm a counter's plinth is set back (the v1 kick: 1.2; design 2026-11-06 §4.0)
const PROUD = 0.2;             // cm a front stands out of the carcass
const DRAWER_OPEN = 0.6;       // drawers slide out this fraction of their depth
const DOOR_OPEN = 100 * DEG;
const TRAY_OPEN = 0.68;        // a スライド棚 comes out this fraction of its board (キッチンカウンター: 25.4 of 37.3 cm)
const SIDE_OPEN = 0.82;        // a すき間ワゴン slides out this fraction of its depth (at most D − 4) …
const SIDE_YAW = 50 * DEG;     // … and is framed from the side its shelves open on
const LID_OPEN = 100 * DEG;    // lids and flaps swing up this far
const DECK_OPEN = 50 * DEG;    // a 跳ね上げ式ベッド's deck lifts its front edge this far
const FLAP_OPEN = 80 * DEG;    // a フラップ扉 drops forward this far on its bottom edge …
const FLAP_TILT = 35 * DEG;    // … and a 下駄箱's tilts this far, the bin for the shoes on its back
const FOLD_OPEN = 85 * DEG;    // each panel of a 折れ戸 turns this far: the pair stands out at its jamb, folded
const TILE = 60;               // cm covered by one texture tile
const THUMB_AZ = 32 * DEG;     // thumbnails look from front-left …
const THUMB_EL = 24 * DEG;     // … and above
const THUMB_FILL = 0.84;       // the piece spans this much of the picture
const THUMB_CACHE = 96;
const MAX_POLAR = 84 * DEG;
const SIDES = ['top', 'right', 'bottom', 'left'];
// The top view looks from far away through a very narrow lens: practically orthographic (a 240 cm piece leans
// out of its footprint by a few cm at most), yet the same camera, controls and flights as the angled view.
const TOP_FOV = 0.04;

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const lerp = (a, b, t) => a + (b - a) * t;
const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - ((-2 * t + 2) ** 3) / 2);
const dimOf = (v) => (Number.isFinite(+v) && +v > 0 ? +v : 1);
const numOf = (v, d = 0) => (Number.isFinite(+v) ? +v : d);
const HEX = /^#[0-9a-f]{6}$/i;
const now = () => performance.now();

function hashString(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

// Small deterministic PRNG so textures and per-piece details look the same on every load.
function mulberry(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// --------------------------------------------------------------------------------------- geometry

const _v = new THREE.Vector3();
const _nm = new THREE.Matrix3();
const _m4 = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _s3 = new THREE.Vector3();
const _p3 = new THREE.Vector3();

// Matrix for a unit geometry: position and size in cm, rotation in radians.
function placeM(x, y, z, sx, sy, sz, rx = 0, ry = 0, rz = 0) {
  return _m4.compose(_p3.set(x * CM, y * CM, z * CM), _q.setFromEuler(_e.set(rx, ry, rz)), _s3.set(sx * CM, sy * CM, sz * CM));
}

// Collects boxes (cm, axis-aligned in the local frame) and other geometry into one BufferGeometry, so a carcass
// draws in a single call. Box UVs run along each face's longer side (wood grain), measured in TILE units.
class Batch {
  constructor() {
    this.pos = [];
    this.nor = [];
    this.uv = [];
    this.idx = [];
    this.n = 0;
  }

  // skip bits: 1 +x, 2 −x, 4 +y, 8 −y, 16 +z, 32 −z
  box(x0, y0, z0, x1, y1, z1, skip = 0, uo = 0, vo = 0) {
    if (x1 - x0 < 1e-4 || y1 - y0 < 1e-4 || z1 - z0 < 1e-4) return this;
    if (!(skip & 1)) this.rect(x1, y0, z1, x1, y0, z0, x1, y1, z0, x1, y1, z1, 1, 0, 0, z1 - z0, y1 - y0, uo, vo);
    if (!(skip & 2)) this.rect(x0, y0, z0, x0, y0, z1, x0, y1, z1, x0, y1, z0, -1, 0, 0, z1 - z0, y1 - y0, uo, vo);
    if (!(skip & 4)) this.rect(x0, y1, z1, x1, y1, z1, x1, y1, z0, x0, y1, z0, 0, 1, 0, x1 - x0, z1 - z0, uo, vo);
    if (!(skip & 8)) this.rect(x0, y0, z0, x1, y0, z0, x1, y0, z1, x0, y0, z1, 0, -1, 0, x1 - x0, z1 - z0, uo, vo);
    if (!(skip & 16)) this.rect(x0, y0, z1, x1, y0, z1, x1, y1, z1, x0, y1, z1, 0, 0, 1, x1 - x0, y1 - y0, uo, vo);
    if (!(skip & 32)) this.rect(x1, y0, z0, x0, y0, z0, x0, y1, z0, x1, y1, z0, 0, 0, -1, x1 - x0, y1 - y0, uo, vo);
    return this;
  }

  rect(ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz, nx, ny, nz, ea, eb, uo, vo) {
    const s = CM;
    const i = this.n;
    this.pos.push(ax * s, ay * s, az * s, bx * s, by * s, bz * s, cx * s, cy * s, cz * s, dx * s, dy * s, dz * s);
    this.nor.push(nx, ny, nz, nx, ny, nz, nx, ny, nz, nx, ny, nz);
    const t = 1 / TILE;
    if (ea >= eb) this.uv.push(uo * t, vo * t, (uo + ea) * t, vo * t, (uo + ea) * t, (vo + eb) * t, uo * t, (vo + eb) * t);
    else this.uv.push(uo * t, vo * t, uo * t, (vo + ea) * t, (uo + eb) * t, (vo + ea) * t, (uo + eb) * t, vo * t);
    this.idx.push(i, i + 1, i + 2, i, i + 2, i + 3);
    this.n += 4;
  }

  // A quad a b c d (each [x, y, z] in cm, in rect's order) with uv from uvOf(x, y, z) → [u, v] in cm: a piece of a
  // larger face keeps that face's texture mapping, so a face can be drawn split where other faces meet it.
  quad(a, b, c, d, nx, ny, nz, uvOf) {
    const s = CM;
    const t = 1 / TILE;
    const i = this.n;
    for (const [x, y, z] of [a, b, c, d]) {
      const [u, v] = uvOf(x, y, z);
      this.pos.push(x * s, y * s, z * s);
      this.nor.push(nx, ny, nz);
      this.uv.push(u * t, v * t);
    }
    this.idx.push(i, i + 1, i + 2, i, i + 2, i + 3);
    this.n += 4;
    return this;
  }

  // A triangle a b c, its points and uvs as in quad (counter-clockwise seen from the side it faces).
  tri(a, b, c, nx, ny, nz, uvOf) {
    const s = CM;
    const t = 1 / TILE;
    const i = this.n;
    for (const [x, y, z] of [a, b, c]) {
      const [u, v] = uvOf(x, y, z);
      this.pos.push(x * s, y * s, z * s);
      this.nor.push(nx, ny, nz);
      this.uv.push(u * t, v * t);
    }
    this.idx.push(i, i + 1, i + 2);
    this.n += 3;
    return this;
  }

  // Appends any geometry (position/normal/uv, indexed or not) transformed by a matrix in metres.
  geometry(g, matrix) {
    const p = g.attributes.position;
    const nr = g.attributes.normal;
    const uv = g.attributes.uv;
    _nm.getNormalMatrix(matrix);
    const base = this.n;
    for (let k = 0; k < p.count; k++) {
      _v.fromBufferAttribute(p, k).applyMatrix4(matrix);
      this.pos.push(_v.x, _v.y, _v.z);
      _v.fromBufferAttribute(nr, k).applyMatrix3(_nm).normalize();
      this.nor.push(_v.x, _v.y, _v.z);
      if (uv) this.uv.push(uv.getX(k), uv.getY(k));
      else this.uv.push(0, 0);
    }
    if (g.index) for (let k = 0; k < g.index.count; k++) this.idx.push(base + g.index.getX(k));
    else for (let k = 0; k < p.count; k++) this.idx.push(base + k);
    this.n += p.count;
    return this;
  }

  build() {
    if (!this.n) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setIndex(this.idx);
    g.computeBoundingBox();
    g.computeBoundingSphere();
    return g;
  }
}

// Search glow / selection frame: a soft fill with a crisp border, centred, w × h cm, border b cm (vertex alpha).
// ----------------------------------------------------------------- sloped ceilings (design 2026-11-11 §2)

// The ceiling's pieces over a room, each [ax, az, c]: the height ax·x + az·z + c (cm). The flat height H, and one per
// slope (model.roomSlopes: low at its wall's line, rising k per cm in). Inside the room (every point on the inner side
// of a sloped wall) the ceiling is the least of them, so it is linear wherever no two of them meet.
function ceilingPieces(H, slopes) {
  return [[0, 0, H], ...slopes.map((v) => [v.k * v.nx, v.k * v.nz, v.low - v.k * (v.a.x * v.nx + v.a.z * v.nz)])];
}
const pieceAt = (q, x, z) => q[0] * x + q[1] * z + q[2];
const lowestAt = (pieces, x, z) => pieces.reduce((m, q) => Math.min(m, pieceAt(q, x, z)), Infinity);

// Where (cm along wall w from its start, strictly inside it) the ceiling over its line turns: where two pieces meet.
function wallTurns(w, pieces) {
  const lines = pieces.map((q) => [pieceAt(q, w.a.x, w.a.z), q[0] * w.ux + q[1] * w.uz]); // c + m·t along the wall
  const out = new Set();
  for (let i = 0; i < lines.length; i++) {
    for (let j = i + 1; j < lines.length; j++) {
      const dm = lines[j][1] - lines[i][1];
      if (Math.abs(dm) < 1e-9) continue;
      const t = (lines[i][0] - lines[j][0]) / dm;
      if (t > 1e-6 && t < w.length - 1e-6) out.add(Math.round(t * 1e6) / 1e6);
    }
  }
  return [...out].sort((a, b) => a - b);
}

// The convex polygon `poly` ({x, z} points) cut to where the linear g(p) ≥ 0, in the same turning order.
function clipConvex(poly, g) {
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % poly.length];
    const gp = g(p);
    const gq = g(q);
    if (gp >= 0) out.push(p);
    if ((gp > 0 && gq < 0) || (gp < 0 && gq > 0)) {
      const t = gp / (gp - gq);
      out.push({ x: p.x + t * (q.x - p.x), z: p.z + t * (q.z - p.z) });
    }
  }
  return out;
}
const polyArea = (poly) => Math.abs(poly.reduce((a, p, i) => {
  const q = poly[(i + 1) % poly.length];
  return a + p.x * q.z - q.x * p.z;
}, 0)) / 2;

// The unit normal of the triangle a b c ([x, y, z] each), turned to point up (sign 1) or down (−1).
function triNormal(a, b, c, sign) {
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
  const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
  let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
  const len = Math.hypot(nx, ny, nz) || 1;
  const k = (Math.sign(ny) === sign || ny === 0 ? 1 : -1) / len;
  nx *= k; ny *= k; nz *= k;
  return [nx, ny, nz];
}

// A prism over the convex footprint `poly` (cm, turned so that its sides face out, as prism in buildShapedRoom) whose
// bottom and top follow y0(x, z) and y1(x, z), each linear between `cuts` (cm along wall w from its start): its sides
// split at the cuts (uvs along each and up), its top or bottom sliced there (uvs along w).
function slopedPrism(bt, poly, y0, y1, { sides = true, top = false, bottom = false, w, cuts = [] }) {
  const along = (p) => (p.x - w.a.x) * w.ux + (p.z - w.a.z) * w.uz;
  const k = poly.length;
  for (let i = 0; sides && i < k; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % k];
    const len = Math.hypot(q.x - p.x, q.z - p.z);
    if (len < 1e-4) continue;
    const ux = (q.x - p.x) / len;
    const uz = (q.z - p.z) / len;
    const ap = along(p);
    const aq = along(q);
    const pts = [p];
    if (Math.abs(aq - ap) > 1e-9) {
      const ss = cuts.map((t) => (t - ap) / (aq - ap)).filter((v) => v > 1e-9 && v < 1 - 1e-9).sort((a, b) => a - b);
      for (const v of ss) pts.push({ x: p.x + v * (q.x - p.x), z: p.z + v * (q.z - p.z) });
    }
    pts.push(q);
    const uv = (x, y, z) => [(x - p.x) * ux + (z - p.z) * uz, y];
    for (let j = 0; j + 1 < pts.length; j++) {
      const a = pts[j];
      const b = pts[j + 1];
      const [a0, a1, b0, b1] = [y0(a.x, a.z), y1(a.x, a.z), y0(b.x, b.z), y1(b.x, b.z)];
      if (a1 - a0 < 1e-4 && b1 - b0 < 1e-4) continue;
      bt.quad([a.x, a0, a.z], [b.x, b0, b.z], [b.x, b1, b.z], [a.x, a1, a.z], -uz, 0, ux, uv);
    }
  }
  if (!top && !bottom) return bt;
  const uv = (x, y, z) => [(x - w.a.x) * w.ux + (z - w.a.z) * w.uz, (x - w.a.x) * w.nx + (z - w.a.z) * w.nz];
  const bounds = [-Infinity, ...cuts, Infinity];
  for (let i = 0; i + 1 < bounds.length; i++) {
    let slice = poly;
    if (bounds[i] > -Infinity) slice = clipConvex(slice, (p) => along(p) - bounds[i]);
    if (bounds[i + 1] < Infinity) slice = clipConvex(slice, (p) => bounds[i + 1] - along(p));
    if (slice.length < 3 || polyArea(slice) < 1e-6) continue;
    for (let j = 1; j + 1 < slice.length; j++) {
      const [o, p, q] = [slice[0], slice[j], slice[j + 1]];
      if (top) {
        const a = [o.x, y1(o.x, o.z), o.z], b = [p.x, y1(p.x, p.z), p.z], c = [q.x, y1(q.x, q.z), q.z];
        bt.tri(a, b, c, ...triNormal(a, b, c, 1), uv);
      }
      if (bottom) {
        const a = [o.x, y0(o.x, o.z), o.z], b = [q.x, y0(q.x, q.z), q.z], c = [p.x, y0(p.x, p.z), p.z];
        bt.tri(a, b, c, ...triNormal(a, b, c, -1), uv);
      }
    }
  }
  return bt;
}

// The sloped parts of the ceiling over `outline` (pieces: ceilingPieces) as triangles facing down into the room (a
// camera above them sees through: their backs are not drawn); the flat part is left open as in a room without slopes.
function slopedCeiling(bt, outline, pieces, H) {
  const tris = THREE.ShapeUtils.triangulateShape(outline.map((p) => new THREE.Vector2(p.x, p.z)), []);
  let parts = tris.map((t) => t.map((i) => ({ x: outline[i].x, z: outline[i].z })));
  for (let i = 0; i < pieces.length; i++) {
    for (let j = i + 1; j < pieces.length; j++) {
      const A = pieces[i][0] - pieces[j][0];
      const B = pieces[i][1] - pieces[j][1];
      const C = pieces[i][2] - pieces[j][2];
      if (Math.abs(A) + Math.abs(B) < 1e-9) continue;
      const g = (p) => A * p.x + B * p.z + C;
      parts = parts.flatMap((poly) => [clipConvex(poly, g), clipConvex(poly, (p) => -g(p))])
        .filter((poly) => poly.length >= 3 && polyArea(poly) > 1e-4);
    }
  }
  const uv = (x, y, z) => [x, z];
  for (const poly of parts) {
    const ys = poly.map((p) => Math.min(H, lowestAt(pieces, p.x, p.z)));
    if (ys.every((y) => y >= H - 1e-6)) continue;
    for (let j = 1; j + 1 < poly.length; j++) {
      let a = [poly[0].x, ys[0], poly[0].z];
      let b = [poly[j].x, ys[j], poly[j].z];
      let c = [poly[j + 1].x, ys[j + 1], poly[j + 1].z];
      // facing down: seen from below, counter-clockwise
      const n = triNormal(a, b, c, -1);
      const ux = b[0] - a[0], uz = b[2] - a[2], vx = c[0] - a[0], vz = c[2] - a[2];
      if (uz * vx - ux * vz > 0) [b, c] = [c, b]; // the winding's normal points up: turn it over
      bt.tri(a, b, c, n[0], n[1], n[2], uv);
    }
  }
  return bt;
}

function frameGeometry(w, h, b, fillAlpha) {
  const pos = [];
  const col = [];
  const idx = [];
  const quad = (x0, y0, x1, y1, a) => {
    const i = pos.length / 3;
    pos.push(x0 * CM, y0 * CM, 0, x1 * CM, y0 * CM, 0, x1 * CM, y1 * CM, 0, x0 * CM, y1 * CM, 0);
    for (let k = 0; k < 4; k++) col.push(1, 1, 1, a);
    idx.push(i, i + 1, i + 2, i, i + 2, i + 3);
  };
  const x = w / 2;
  const y = h / 2;
  quad(-x + b, -y + b, x - b, y - b, fillAlpha);
  quad(-x, y - b, x, y, 1);
  quad(-x, -y, x, -y + b, 1);
  quad(-x, -y + b, -x + b, y - b, 1);
  quad(x - b, -y + b, x, y - b, 1);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
  g.setIndex(idx);
  g.computeBoundingSphere();
  return g;
}

// ---------------------------------------------------------------------------------------- textures

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

// Neutral wood grain, multiplied by the furniture colour. Grain runs along u; tiles both ways.
function grainCanvas() {
  const W = 512;
  const H = 512;
  const c = makeCanvas(W, H);
  const g = c.getContext('2d');
  const R = mulberry(7);
  g.fillStyle = '#f2f2f2';
  g.fillRect(0, 0, W, H);
  for (let i = 0; i < 26; i++) {
    const y = R() * H;
    const h = 4 + R() * 34;
    const a = 0.025 + R() * 0.045;
    g.fillStyle = R() < 0.6 ? `rgba(90,70,50,${a})` : `rgba(255,255,255,${a * 2})`;
    for (const dy of [-H, 0, H]) g.fillRect(0, y + dy, W, h);
  }
  for (let i = 0; i < 230; i++) {
    const y0 = R() * H;
    const k1 = 1 + Math.floor(R() * 3);
    const a1 = 0.6 + R() * 3.2;
    const p1 = R() * 6.283;
    const k2 = 3 + Math.floor(R() * 5);
    const a2 = R() * 1.1;
    const p2 = R() * 6.283;
    g.lineWidth = 0.5 + R() * 1.5;
    g.strokeStyle = `rgba(80,58,38,${0.035 + R() * 0.1})`;
    for (const dy of [-H, 0, H]) {
      g.beginPath();
      for (let x = 0; x <= W; x += 8) {
        const y = y0 + dy + a1 * Math.sin((x / W) * 6.2832 * k1 + p1) + a2 * Math.sin((x / W) * 6.2832 * k2 + p2);
        if (x === 0) g.moveTo(x, y);
        else g.lineTo(x, y);
      }
      g.stroke();
    }
  }
  for (let i = 0; i < 1400; i++) {
    const x = R() * W;
    const y = R() * H;
    const l = 2 + R() * 9;
    g.fillStyle = `rgba(70,50,32,${0.035 + R() * 0.07})`;
    g.fillRect(x, y, l, 0.9);
    if (x + l > W) g.fillRect(x - W, y, l, 0.9);
  }
  return c;
}

function speckleCanvas(seed, base, count, darkMax, lightMax, rMax) {
  const S = 256;
  const c = makeCanvas(S, S);
  const g = c.getContext('2d');
  const R = mulberry(seed);
  g.fillStyle = base;
  g.fillRect(0, 0, S, S);
  for (let i = 0; i < count; i++) {
    const x = R() * S;
    const y = R() * S;
    const r = 0.4 + R() * rMax;
    g.fillStyle = R() < 0.5 ? `rgba(0,0,0,${R() * darkMax})` : `rgba(255,255,255,${R() * lightMax})`;
    for (const ox of [-S, 0, S]) {
      for (const oy of [-S, 0, S]) {
        const px = x + ox;
        const py = y + oy;
        if (px < -4 || px > S + 4 || py < -4 || py > S + 4) continue;
        g.beginPath();
        g.arc(px, py, r, 0, 6.2832);
        g.fill();
      }
    }
  }
  return c;
}

// Washi for fusuma: warm paper with fibres and a faint scattered motif.
function washiCanvas() {
  const S = 512;
  const c = makeCanvas(S, S);
  const g = c.getContext('2d');
  const R = mulberry(23);
  g.fillStyle = '#f8f5ee';
  g.fillRect(0, 0, S, S);
  for (let i = 0; i < 50; i++) {
    const x = R() * S;
    const y = R() * S;
    const r = 20 + R() * 70;
    const grad = g.createRadialGradient(x, y, 0, x, y, r);
    grad.addColorStop(0, `rgba(200,180,150,${0.02 + R() * 0.03})`);
    grad.addColorStop(1, 'rgba(200,180,150,0)');
    g.fillStyle = grad;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  }
  for (let i = 0; i < 650; i++) {
    const x = R() * S;
    const y = R() * S;
    const len = 6 + R() * 26;
    const ang = R() * 6.2832;
    const bend = (R() - 0.5) * 10;
    g.strokeStyle = `rgba(150,128,96,${0.05 + R() * 0.09})`;
    g.lineWidth = 0.4 + R() * 0.8;
    g.beginPath();
    g.moveTo(x, y);
    g.quadraticCurveTo(x + (Math.cos(ang) * len) / 2 + bend, y + (Math.sin(ang) * len) / 2 - bend, x + Math.cos(ang) * len, y + Math.sin(ang) * len);
    g.stroke();
  }
  // faint 青海波-like arcs, staggered
  g.strokeStyle = 'rgba(176,150,112,0.07)';
  g.lineWidth = 1.2;
  const step = 64;
  for (let row = -1; row <= S / (step / 2) + 1; row++) {
    for (let col = -1; col <= S / step + 1; col++) {
      const cx = col * step + (row % 2 ? step / 2 : 0);
      const cy = row * (step / 2);
      for (const r of [28, 20, 12]) {
        g.beginPath();
        g.arc(cx, cy, r, Math.PI * 1.02, Math.PI * 1.98);
        g.stroke();
      }
    }
  }
  return c;
}

// Oak flooring sized to the room: planks along the longer side, staggered joints, grain and bevels.
function oakFloorCanvas(Wcm, Dcm) {
  const ppc = clamp(2048 / Math.max(Wcm, Dcm), 1.2, 4);
  const c = makeCanvas(Wcm * ppc, Dcm * ppc);
  const g = c.getContext('2d');
  const R = mulberry(hashString(`oak${Wcm}x${Dcm}`));
  const along = Wcm >= Dcm;
  const L = along ? c.width : c.height;
  const S = along ? c.height : c.width;
  const P = (a, b) => (along ? [a, b] : [b, a]);
  const rect = (a, b, la, lb) => {
    const [x, y] = P(a, b);
    const [w, h] = P(la, lb);
    g.fillRect(x, y, w, h);
  };
  const plank = 13 * ppc;
  for (let b = 0; b < S; b += plank) {
    let a = -R() * 150 * ppc;
    while (a < L) {
      const len = (80 + R() * 110) * ppc;
      const hue = 31 + (R() - 0.5) * 5;
      const sat = 40 + (R() - 0.5) * 8;
      const lig = 63 + (R() - 0.5) * 7;
      g.fillStyle = `hsl(${hue} ${sat}% ${lig}%)`;
      rect(a, b, len, plank);
      g.save();
      g.beginPath();
      const [cx, cy] = P(a, b);
      const [cw, ch] = P(len, plank);
      g.rect(cx, cy, cw, ch);
      g.clip();
      const lines = 5 + Math.floor(R() * 6);
      for (let k = 0; k < lines; k++) {
        const off = b + R() * plank;
        const amp = R() * plank * 0.14;
        const ph = R() * 6.28;
        const freq = (0.6 + R() * 1.6) / len;
        g.strokeStyle = `rgba(110,70,38,${0.05 + R() * 0.1})`;
        g.lineWidth = 0.5 + R() * 1.1;
        g.beginPath();
        for (let t = 0; t <= len; t += 6) {
          const [x, y] = P(a + t, off + amp * Math.sin(t * freq * 6.2832 + ph));
          if (t === 0) g.moveTo(x, y);
          else g.lineTo(x, y);
        }
        g.stroke();
      }
      g.restore();
      g.fillStyle = 'rgba(70,44,24,0.42)';
      rect(a + len - 1, b, 1.1, plank);
      a += len;
    }
    g.fillStyle = 'rgba(70,44,24,0.45)';
    rect(0, b + plank - 1.1, L, 1.1);
    g.fillStyle = 'rgba(255,255,255,0.16)';
    rect(0, b, L, 0.9);
  }
  return c;
}

// Tatami mats (畳) laid in a running bond: half mats at the ends, 縁 (heri) on the long edges.
function tatamiCanvas(Wcm, Dcm) {
  const ppc = clamp(2048 / Math.max(Wcm, Dcm), 1.2, 4);
  const c = makeCanvas(Wcm * ppc, Dcm * ppc);
  const g = c.getContext('2d');
  const R = mulberry(hashString(`tatami${Wcm}x${Dcm}`));
  const along = Wcm >= Dcm;
  const Lcm = along ? Wcm : Dcm;
  const Scm = along ? Dcm : Wcm;
  const rows = Math.max(1, Math.round(Scm / 88));
  const mw = Scm / rows;
  const cols = Math.max(1, Math.round(Lcm / (mw * 2)));
  const ml = Lcm / cols;
  const P = (a, b) => (along ? [a * ppc, b * ppc] : [b * ppc, a * ppc]);
  const rect = (a0, b0, a1, b1) => {
    const [x0, y0] = P(a0, b0);
    const [x1, y1] = P(a1, b1);
    g.fillRect(Math.min(x0, x1), Math.min(y0, y1), Math.abs(x1 - x0), Math.abs(y1 - y0));
  };
  const mat = (a0, a1, b0, b1) => {
    const hue = 52 + (R() - 0.5) * 6;
    const sat = 30 + (R() - 0.5) * 8;
    const lig = 64 + (R() - 0.5) * 6;
    g.fillStyle = `hsl(${hue} ${sat}% ${lig}%)`;
    rect(a0, b0, a1, b1);
    for (let a = a0 + 0.8; a < a1; a += 1.55) {
      g.fillStyle = R() < 0.5 ? 'rgba(90,80,40,0.07)' : 'rgba(255,255,230,0.09)';
      rect(a, b0, a + 0.7, b1);
    }
    g.fillStyle = 'rgba(70,60,30,0.10)';
    for (let k = 1; k < 4; k++) rect(a0, b0 + ((b1 - b0) * k) / 4 - 0.15, a1, b0 + ((b1 - b0) * k) / 4 + 0.15);
    const heri = 3.2;
    g.fillStyle = '#3b3f35';
    rect(a0, b0, a1, b0 + heri);
    rect(a0, b1 - heri, a1, b1);
    g.fillStyle = 'rgba(255,255,255,0.12)';
    rect(a0, b0 + heri - 0.5, a1, b0 + heri - 0.2);
    rect(a0, b1 - heri + 0.2, a1, b1 - heri + 0.5);
    g.fillStyle = 'rgba(40,36,20,0.45)';
    rect(a0, b0, a0 + 0.3, b1);
    rect(a1 - 0.3, b0, a1, b1);
  };
  for (let r = 0; r < rows; r++) {
    const offset = r % 2 ? ml / 2 : 0;
    for (let a = -offset; a < Lcm - 0.01; a += ml) mat(Math.max(0, a), Math.min(Lcm, a + ml), r * mw, (r + 1) * mw);
  }
  return c;
}

// The woven face of a tatami mat on a piece of furniture (畳ベッド, 畳ユニット; design 2026-11-12 §3.1), in its own
// colour: 8 目 (the ridges the warp pulls up, 1.5 cm each) run along u, the rush crossing them as fine lines. One tile
// is 12 cm and repeats seamlessly; the cloth edges are geometry (addTatami), not part of the picture.
function igusaCanvas() {
  const S = 256;
  const N = 8;
  const s = S / N;
  const c = makeCanvas(S, S);
  const g = c.getContext('2d');
  const R = mulberry(73);
  g.fillStyle = '#b9b780';
  g.fillRect(0, 0, S, S);
  for (let j = 0; j < N; j++) {
    const y = j * s;
    const l = (R() - 0.5) * 0.05;            // one ridge a little lighter or darker than the next
    g.fillStyle = l > 0 ? `rgba(255,255,220,${l})` : `rgba(70,66,24,${-l})`;
    g.fillRect(0, y, S, s);
    for (let x = 0; x < S; x += 4) {         // the rush: a stalk every 4 px, each its own shade
      const a = R();
      g.fillStyle = a < 0.5 ? `rgba(84,80,30,${0.05 + a * 0.16})` : `rgba(255,255,224,${0.04 + (a - 0.5) * 0.2})`;
      g.fillRect(x + (j % 2) * 2, y, 2, s);
    }
    const shade = g.createLinearGradient(0, y, 0, y + s);   // each ridge is round: light on its back, dark in the furrow
    shade.addColorStop(0, 'rgba(60,56,20,0.26)');
    shade.addColorStop(0.2, 'rgba(60,56,20,0)');
    shade.addColorStop(0.55, 'rgba(255,255,226,0.1)');
    shade.addColorStop(0.85, 'rgba(60,56,20,0)');
    shade.addColorStop(1, 'rgba(60,56,20,0.2)');
    g.fillStyle = shade;
    g.fillRect(0, y, S, s);
  }
  return c;
}

// Soft rounded-rectangle shadow under the diorama slab.
function blobCanvas() {
  const S = 512;
  const c = makeCanvas(S, S);
  const g = c.getContext('2d');
  g.shadowColor = 'rgba(0,0,0,1)';
  g.shadowBlur = 56;
  g.shadowOffsetX = 2000;
  g.fillStyle = '#000';
  g.fillRect(84 - 2000, 84, S - 168, S - 168);
  return c;
}

// Alpha ramps up from every edge to a flat middle. Mapped 9-slice style under each piece, so the contact shadow
// keeps the same soft rim whatever the furniture's size. Quadratic falloff: dark at the base, a long faint tail.
function contactCanvas() {
  const S = 64;
  const c = makeCanvas(S, S);
  const g = c.getContext('2d');
  const img = g.createImageData(S, S);
  const ramp = (i) => {
    const t = Math.min(1, Math.min(i + 0.5, S - i - 0.5) / (S / 2 - 6));
    return t * t;
  };
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) img.data[(y * S + x) * 4 + 3] = Math.round(255 * ramp(x) * ramp(y));
  }
  g.putImageData(img, 0, 0);
  return c;
}

// Floor grid (cm in, m out) for the contact shadow: the inner quad samples the texture's flat centre and the rim
// fades out from `inset` inside the footprint to `out` beyond it. `shared` sides (1 −x, 2 +x, 4 −z, 8 +z) have no
// rim, so footprints that touch there join without a seam.
function contactGeometry(x0, z0, x1, z1, inset, out, shared = 0) {
  const o = (bit) => (shared & bit ? 0 : out);
  const n = (bit) => (shared & bit ? 0 : inset);
  const xs = [x0 - o(1), x0 + n(1), x1 - n(2), x1 + o(2)];
  const zs = [z0 - o(4), z0 + n(4), z1 - n(8), z1 + o(8)];
  const ux = [shared & 1 ? 0.5 : 0, 0.5, 0.5, shared & 2 ? 0.5 : 1];
  const uz = [shared & 4 ? 0.5 : 0, 0.5, 0.5, shared & 8 ? 0.5 : 1];
  const pos = [];
  const uvs = [];
  const idx = [];
  for (let j = 0; j < 4; j++) {
    for (let i = 0; i < 4; i++) {
      pos.push(xs[i] * CM, 0, zs[j] * CM);
      uvs.push(ux[i], 1 - uz[j]);
    }
  }
  for (let j = 0; j < 3; j++) {
    for (let i = 0; i < 3; i++) {
      const a = j * 4 + i;
      idx.push(a, a + 4, a + 1, a + 1, a + 4, a + 5);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(idx);
  return geo;
}

// One contact-shadow geometry from several footprints [{ x0, z0, x1, z1, shared?, inset?, out? }] (feet, posts, the
// parts of an L-shaped desk).
function contactPatches(rects, inset, out) {
  const pos = [];
  const uvs = [];
  const idx = [];
  for (const r of rects) {
    const g = contactGeometry(r.x0, r.z0, r.x1, r.z1, r.inset ?? inset, r.out ?? out, r.shared ?? 0);
    const base = pos.length / 3;
    for (const v of g.attributes.position.array) pos.push(v);
    for (const v of g.attributes.uv.array) uvs.push(v);
    for (const i of g.index.array) idx.push(base + i);
    g.dispose();
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(idx);
  return geo;
}

// Basket weave (neutral, multiplied by the furniture colour): flat weavers along u over and under round stakes.
// 8 × 8 crossings per tile, so it repeats seamlessly.
function wovenCanvas() {
  const S = 256;
  const N = 8;
  const s = S / N;
  const c = makeCanvas(S, S);
  const g = c.getContext('2d');
  const R = mulberry(41);
  g.fillStyle = '#6b5f50';
  g.fillRect(0, 0, S, S);
  const strand = (x, y, w, h, along) => {
    const grad = along ? g.createLinearGradient(0, y, 0, y + h) : g.createLinearGradient(x, 0, x + w, 0);
    const l = 0.9 + R() * 0.1;
    grad.addColorStop(0, `rgba(${Math.round(150 * l)},${Math.round(144 * l)},${Math.round(136 * l)},1)`);
    grad.addColorStop(0.45, `rgba(${Math.round(250 * l)},${Math.round(246 * l)},${Math.round(238 * l)},1)`);
    grad.addColorStop(1, `rgba(${Math.round(120 * l)},${Math.round(112 * l)},${Math.round(104 * l)},1)`);
    g.fillStyle = grad;
    roundRectPath(g, x, y, w, h, Math.min(w, h) * 0.3);
    g.fill();
  };
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const x = i * s;
      const y = j * s;
      // the strand on top at this crossing covers the one underneath
      if ((i + j) % 2) {
        strand(x + s * 0.12, y - 1, s * 0.76, s + 2, false);
        strand(x - 1, y + s * 0.06, s + 2, s * 0.88, true);
      } else {
        strand(x - 1, y + s * 0.06, s + 2, s * 0.88, true);
        strand(x + s * 0.12, y - 1, s * 0.76, s + 2, false);
      }
    }
  }
  return c;
}

// The dresser's mirror (2026-11-05 §4.10). Nothing is reflected, so it is a fixed picture of a mirror: cool and light
// at the top, a little darker below, with a few soft light streaks across it. Not tiled: it covers the mirror once.
function mirrorCanvas() {
  const S = 256;
  const c = makeCanvas(S, S);
  const g = c.getContext('2d');
  const base = g.createLinearGradient(0, 0, S * 0.3, S);
  base.addColorStop(0, '#f4f7f9');
  base.addColorStop(0.5, '#d5dde2');
  base.addColorStop(1, '#aebbc3');
  g.fillStyle = base;
  g.fillRect(0, 0, S, S);
  g.translate(S / 2, S / 2);
  g.rotate(-0.62);
  for (const [x, w, a] of [[-74, 52, 0.5], [-14, 18, 0.34], [38, 34, 0.24]]) {
    const s = g.createLinearGradient(x - w / 2, 0, x + w / 2, 0);
    s.addColorStop(0, 'rgba(255,255,255,0)');
    s.addColorStop(0.5, `rgba(255,255,255,${a})`);
    s.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = s;
    g.fillRect(x - w / 2, -S, w, 2 * S);
  }
  return c;
}

function luminance(css) {
  const c = new THREE.Color();
  try { c.set(css); } catch { return 0; }
  return 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
}

function roundRectPath(g, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  g.beginPath();
  g.moveTo(x + rr, y);
  g.lineTo(x + w - rr, y);
  g.arcTo(x + w, y, x + w, y + rr, rr);
  g.lineTo(x + w, y + h - rr);
  g.arcTo(x + w, y + h, x + w - rr, y + h, rr);
  g.lineTo(x + rr, y + h);
  g.arcTo(x, y + h, x, y + h - rr, rr);
  g.lineTo(x, y + rr);
  g.arcTo(x, y, x + rr, y, rr);
  g.closePath();
}

// -------------------------------------------------------------------------------- carcass layout

// Splits the inner rectangle into solid frame boards: everything that is neither a storage interior nor
// open (void) space. Dividers are kept only where a storage cell needs them (SPEC §7). A desk part passes its own
// box `{ x0, x1, y0, y1 }` and a frame with separate left / right sides.
function carcassLayout(cells, m, W, H, box = null) {
  const xin0 = (box ? box.x0 : -W / 2) + (m.left ?? m.side);
  const xin1 = (box ? box.x1 : W / 2) - (m.right ?? m.side);
  const yb = (box ? box.y0 : 0) + m.bottom;
  const yt = (box ? box.y1 : H) - m.top;
  const uniq = (list, lo, hi) => {
    const out = [];
    for (const v of list.filter((x) => x >= lo - 1e-6 && x <= hi + 1e-6).sort((a, b) => a - b)) {
      if (!out.length || v - out[out.length - 1] > 1e-4) out.push(v);
    }
    return out;
  };
  const X = uniq([xin0, xin1, ...cells.flatMap((c) => [c.x0, c.x1])], xin0, xin1);
  const Y = uniq([yb, yt, ...cells.flatMap((c) => [c.y0, c.y1])], yb, yt);
  const nx = X.length - 1;
  const ny = Y.length - 1;
  if (nx < 1 || ny < 1) return { frame: [], back: [], plinth: [] };
  // 1 storage interior, 2 void, 0 divider (undecided) → 3 solid
  const cls = new Int8Array(nx * ny);
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const cx = (X[i] + X[i + 1]) / 2;
      const cy = (Y[j] + Y[j + 1]) / 2;
      const cell = cells.find((c) => cx > c.x0 && cx < c.x1 && cy > c.y0 && cy < c.y1);
      cls[j * nx + i] = cell ? (cell.kind === 'void' ? 2 : 1) : 0;
    }
  }
  const at = (arr, i, j) => (i < 0 || j < 0 || i >= nx || j >= ny ? -1 : arr[j * nx + i]);
  const pass1 = cls.slice();
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      if (cls[j * nx + i] !== 0) continue;
      if (at(cls, i - 1, j) === 1 || at(cls, i + 1, j) === 1 || at(cls, i, j - 1) === 1 || at(cls, i, j + 1) === 1) pass1[j * nx + i] = 3;
    }
  }
  const solid = pass1.slice();
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      if (pass1[j * nx + i] !== 0) continue;
      const n = [at(pass1, i - 1, j), at(pass1, i + 1, j), at(pass1, i, j - 1), at(pass1, i, j + 1)].filter((v) => v === 3).length;
      solid[j * nx + i] = n >= 2 ? 3 : 2;
    }
  }
  const merge = (want) => {
    const rects = [];
    const used = new Uint8Array(nx * ny);
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++) {
        if (!want(solid[j * nx + i]) || used[j * nx + i]) continue;
        let i1 = i;
        while (i1 + 1 < nx && want(solid[j * nx + i1 + 1]) && !used[j * nx + i1 + 1]) i1++;
        let j1 = j;
        for (;;) {
          if (j1 + 1 >= ny) break;
          let ok = true;
          for (let k = i; k <= i1; k++) if (!want(solid[(j1 + 1) * nx + k]) || used[(j1 + 1) * nx + k]) ok = false;
          if (!ok) break;
          j1++;
        }
        for (let jj = j; jj <= j1; jj++) for (let ii = i; ii <= i1; ii++) used[jj * nx + ii] = 1;
        rects.push({ x0: X[i], x1: X[i1 + 1], y0: Y[j], y1: Y[j1 + 1] });
      }
    }
    return rects;
  };
  const plinth = [];
  for (let i = 0; i < nx; i++) {
    const v = solid[i];
    if (v !== 1 && v !== 3) continue;
    const last = plinth[plinth.length - 1];
    if (last && Math.abs(last.x1 - X[i]) < 1e-4) last.x1 = X[i + 1];
    else plinth.push({ x0: X[i], x1: X[i + 1] });
  }
  return { frame: merge((v) => v === 3), back: merge((v) => v === 1 || v === 3), plinth };
}

// ------------------------------------------------------------------- fronts (design 2026-11-06 §4.1, §4.2)
const LEAF_SETBACK = 2;   // cm: a board behind a leaf over several cells ends this far behind the front (0.4 clear of the door)

// A carcass sees closed 「なし」 cells as storage (kind 'closed'): boards round them, the back behind them, a plinth under
// them (M4).
function closedVoidCells(cells) {
  return cells.map((c) => (c.kind === 'void' ? { ...c, kind: 'closed' } : c));
}

// The frame rects with the boards behind each leaf over several cells cut back to zf − LEAF_SETBACK: a rect inside the
// leaf's y-range that overlaps its x-range becomes the part left of the leaf, the part behind it (with z1) and the part
// right of it. Vertical dividers, the top board and the plinth never lie inside a leaf. Board tops (and so what stands
// on them) are unchanged.
function splitForLeaves(rects, leaves, zf) {
  let out = rects;
  for (const L of leaves) {
    if (L.cells.length < 2) continue;
    const next = [];
    for (const r of out) {
      const inside = r.x1 > L.x0 + 1e-4 && r.x0 < L.x1 - 1e-4 && r.y0 >= L.y0 - 1e-4 && r.y1 <= L.y1 + 1e-4;
      if (!inside) { next.push(r); continue; }
      if (r.x0 < L.x0 - 1e-4) next.push({ ...r, x1: L.x0 });
      next.push({ ...r, x0: Math.max(r.x0, L.x0), x1: Math.min(r.x1, L.x1), z1: zf - LEAF_SETBACK });
      if (r.x1 > L.x1 + 1e-4) next.push({ ...r, x0: L.x1 });
    }
    out = next;
  }
  return out;
}

// Cell id → its leaf's run { leaf, group } (one entry shared by the leaf's cells; the group is made by the first cell).
function leafRuns(leaves) {
  const runs = new Map();
  for (const leaf of leaves) {
    const run = { leaf, group: null };
    for (const id of leaf.cells) runs.set(id, run);
  }
  return runs;
}

// ------------------------------------------------------------------------------------------- scene

export function createScene(container, callbacks = {}) {
  if (!container) throw new Error('scene: missing container');
  const cb = callbacks || {};

  // ------------------------------------------------------------------------------------ renderer
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(2, globalThis.devicePixelRatio || 1));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false; // re-rendered only when something that casts moves
  const canvas = renderer.domElement;
  canvas.style.cssText = 'display:block;width:100%;height:100%;outline:none;'
    + '-webkit-tap-highlight-color:transparent;user-select:none;-webkit-user-select:none;-webkit-touch-callout:none';
  canvas.setAttribute('aria-hidden', 'true');
  container.append(canvas);

  const scene = new THREE.Scene();
  const bgColor = new THREE.Color('#e7eaee');
  scene.background = bgColor;

  const hemi = new THREE.HemisphereLight(0xffffff, 0xbfa98a, 1.3);
  const sun = new THREE.DirectionalLight(0xfff3e2, 2.6);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.02;
  const fill = new THREE.DirectionalLight(0xe3ebff, 0.3);
  // soft light from just above the viewer, so fronts facing away from the sun still read clearly
  const camLight = new THREE.DirectionalLight(0xffffff, 0.5);
  const SUN_DIR = new THREE.Vector3(-0.28, 1, 0.38).normalize();
  const FILL_DIR = new THREE.Vector3(0.62, 0.42, -0.5).normalize();
  scene.add(hemi, sun, sun.target, fill, fill.target, camLight, camLight.target);

  const roomGroup = new THREE.Group();
  const furnitureGroup = new THREE.Group();
  scene.add(roomGroup, furnitureGroup);

  // ------------------------------------------------------------------------ shared resources
  const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy?.() || 1);
  const makeTexture = (c, repeat = true) => {
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = aniso;
    return t;
  };
  const tex = {
    grain: makeTexture(grainCanvas()),
    plaster: makeTexture(speckleCanvas(11, '#f4f4f4', 2600, 0.025, 0.5, 1.5)),
    carpet: makeTexture(speckleCanvas(31, '#ededed', 7000, 0.14, 0.4, 1.1)),
    washi: makeTexture(washiCanvas()),
    blob: makeTexture(blobCanvas(), false),
    contact: makeTexture(contactCanvas(), false),
  };
  const unitCyl = new THREE.CylinderGeometry(1, 1, 1, 14, 1);
  const wireCyl = new THREE.CylinderGeometry(1, 1, 1, 6, 1, true); // thin wires: hangers
  const unitSphere = new THREE.SphereGeometry(1, 12, 8);
  const unitPlane = new THREE.PlaneGeometry(1, 1);
  const unitRing = new THREE.RingGeometry(0.86, 1, 40, 1); // burner rings (design 2026-11-06 §4.0)
  const hitMat = new THREE.MeshBasicMaterial({ side: THREE.FrontSide });
  const ghostDepthMat = new THREE.MeshBasicMaterial({
    colorWrite: false, transparent: true, depthWrite: true, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1,
  });
  const noRaycast = () => {};
  const contactMat = new THREE.MeshBasicMaterial({ map: tex.contact, transparent: true, depthWrite: false, color: 0x000000, opacity: 0.3, toneMapped: false });
  const glowMat = new THREE.MeshBasicMaterial({
    color: 0xe8c35a, vertexColors: true, transparent: true, depthWrite: false, toneMapped: false,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
  const outlineMat = new THREE.LineBasicMaterial({ color: 0x2c4f86, transparent: true, opacity: 0.95, toneMapped: false });
  const outlineHiddenMat = new THREE.LineBasicMaterial({ color: 0x2c4f86, transparent: true, opacity: 0.28, depthTest: false, toneMapped: false });
  const footFillMat = new THREE.MeshBasicMaterial({
    color: 0x2c4f86, transparent: true, opacity: 0.16, depthWrite: false, toneMapped: false,
    polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
  });
  const footLineMat = new THREE.MeshBasicMaterial({
    color: 0x2c4f86, transparent: true, opacity: 0.9, depthWrite: false, toneMapped: false,
    polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5,
  });
  const gridMinorMat = new THREE.LineBasicMaterial({ color: 0x1d2430, transparent: true, opacity: 0.1, depthWrite: false, toneMapped: false });
  const gridMajorMat = new THREE.LineBasicMaterial({ color: 0x1d2430, transparent: true, opacity: 0.24, depthWrite: false, toneMapped: false });
  // the floor an inward door sweeps, shown in edit mode (design 2026-11-12)
  const swingFillMat = new THREE.MeshBasicMaterial({ color: 0x2c4f86, transparent: true, opacity: 0.1, depthWrite: false, toneMapped: false });
  const swingLineMat = new THREE.LineBasicMaterial({ color: 0x2c4f86, transparent: true, opacity: 0.5, depthWrite: false, toneMapped: false });
  const WHITE = new THREE.Color(1, 1, 1);
  const BLACK = new THREE.Color(0, 0, 0);
  const tapeColor = new THREE.Color('#e8c35a');
  const aiColor = new THREE.Color('#2c4f86');
  const dangerColor = new THREE.Color('#b3261e');

  // ------------------------------------------------------------------------------------- state
  let disposed = false;
  let contextLost = false;
  let rafId = 0;
  let renderCount = 0;
  let shadowDirty = true;
  let theme = 'light';
  let themeVals = readTheme();
  let mode = 'view';
  let preset = 'perspective';
  let room = null;
  let roomKey = '';
  let roomBaseKey = ''; // the room without its doors and windows (setRoom: kept materials when only they change)
  let roomRes = null;
  let selection = { furnitureId: null, cellId: null };
  let focusedId = null;      // view mode: the piece the selection points at
  let editSelectedId = null; // edit mode: outlined piece
  let editPart = 'furniture';   // design 2026-11-19: 'room' while 編集モード edits the room (setEditPart)
  const roomPart = () => mode === 'edit' && editPart === 'room' && !editSelectedId;
  let pendingFocus = null;
  let framed = null;         // { kind: 'overview' | 'top' | 'piece', id } the pose the camera was last sent to
  let hitsByPiece = new Map();
  let hitsKey = '';
  let pulseT0 = -Infinity;
  let viewW = 0;
  let viewH = 0;
  let reducedMotion = false;
  let shownOnce = false;
  let userActive = false;
  let controlsLive = false;
  let internalUpdate = false;
  let drag = null;
  let tap = null;
  let resyncTimer = 0;
  const pieces = new Map();
  const pieceList = [];
  const yById = new Map();       // cm each piece's bottom stands above the floor: its support's top, or its own y
  let furnitureById = new Map(); // the furniture as last set, for the model's rules about resting on a top
  let furnitureList = [];
  const labelSprites = [];
  const movingCells = new Set();
  const fadingPieces = new Set();
  const glows = [];
  const pointers = new Map();
  const insetsNow = { top: 0, right: 0, bottom: 0, left: 0 };
  const insetsFrom = { top: 0, right: 0, bottom: 0, left: 0 };
  const insetsTarget = { top: 0, right: 0, bottom: 0, left: 0 };
  let insetAnim = null; // { t0 }

  const rmq = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)') ?? null;
  reducedMotion = !!rmq?.matches;
  const onMotionPref = () => {
    reducedMotion = !!rmq?.matches;
    controls.enableDamping = !reducedMotion;
    requestRender();
  };

  // ------------------------------------------------------------------------- camera + controls
  const camera = new THREE.PerspectiveCamera(36, 1, 0.05, 300);
  camera.position.set(0, 3.6, 5.6);
  const fitCam = new THREE.PerspectiveCamera(36, 1, 0.05, 300);
  const raycaster = new THREE.Raycaster();

  // Our pointer listeners go first (capture, registered before OrbitControls) so an edit-mode drag on the
  // selected piece can switch the controls off before they see the press.
  canvas.addEventListener('pointerdown', onPointerDown, true);
  canvas.addEventListener('pointermove', onPointerMove, true);
  canvas.addEventListener('pointerup', onPointerUp, true);
  canvas.addEventListener('pointercancel', onPointerCancel, true);
  canvas.addEventListener('pointerleave', onPointerLeave);
  canvas.addEventListener('webglcontextlost', onContextLost);
  canvas.addEventListener('webglcontextrestored', onContextRestored);

  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = !reducedMotion;
  controls.dampingFactor = 0.14;
  controls.rotateSpeed = 0.75;
  controls.zoomSpeed = 0.9;
  controls.panSpeed = 0.9;
  controls.screenSpacePanning = true;
  controls.zoomToCursor = true;
  controls.minDistance = 0.35;
  controls.maxDistance = 40;
  controls.maxPolarAngle = MAX_POLAR;
  controls.target.set(0, 0.4, 0);
  camera.lookAt(controls.target);
  controls.addEventListener('start', () => {
    fly.active = false;
    userActive = true;
    controlsLive = true;
    requestRender();
  });
  controls.addEventListener('change', () => {
    if (!internalUpdate) {
      controlsLive = true;
      if (userActive) framed = null; // the viewer moved the camera: stop re-framing on layout changes
    }
    requestRender();
  });
  controls.addEventListener('end', () => {
    userActive = false;
    requestRender();
  });
  rmq?.addEventListener?.('change', onMotionPref);

  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(() => resize()) : null;
  ro?.observe(container);
  globalThis.addEventListener?.('resize', resize);
  const fontSet = globalThis.document?.fonts;
  const onFonts = () => redrawLabels();
  fontSet?.addEventListener?.('loadingdone', onFonts);
  fontSet?.ready?.then(() => { if (!disposed) redrawLabels(); }).catch(() => {});

  // ------------------------------------------------------------------------------------ theme
  function readTheme() {
    let cs = null;
    try { cs = getComputedStyle(container); } catch { cs = null; }
    const v = (name, d) => (cs?.getPropertyValue(name) || '').trim() || d;
    return {
      bg: v('--bg', '#e7eaee'), surface: v('--surface', '#fbfcfd'), ink: v('--ink', '#1d2430'),
      ink2: v('--ink-2', '#5a6474'), line: v('--line', '#d3d9e1'), ai: v('--ai', '#2c4f86'),
      tape: v('--tape', '#e8c35a'), tapeInk: v('--tape-ink', '#3d3110'), danger: v('--danger', '#b3261e'),
      font: v('--font-body', 'system-ui, sans-serif'),
    };
  }

  function safeColor(target, value, fallback) {
    try { target.set(value); } catch { target.set(fallback); }
    return target;
  }

  // dark theme: the room at lamp-lit evening, warm and a little dimmer, against the dark page
  function applyLights(dark) {
    hemi.color.set(dark ? '#c3c6d0' : '#ffffff');
    hemi.groundColor.set(dark ? '#5a4634' : '#c4ae90');
    hemi.intensity = dark ? 1.05 : 1.5;
    sun.color.set(dark ? '#ffd2a1' : '#fff4e4');
    sun.intensity = dark ? 2.0 : 2.4;
    fill.color.set(dark ? '#8a96b4' : '#e3ebff');
    fill.intensity = dark ? 0.22 : 0.3;
    camLight.color.set(dark ? '#ffe6c8' : '#fffaf2');
    camLight.intensity = dark ? 0.42 : 0.5;
    renderer.toneMappingExposure = dark ? 0.95 : 1.0;
  }

  function applyPalette() {
    themeVals = readTheme();
    const t = themeVals;
    const dark = theme === 'dark';
    safeColor(bgColor, t.bg, dark ? '#11151c' : '#e7eaee');
    safeColor(tapeColor, t.tape, '#e8c35a');
    safeColor(aiColor, t.ai, '#2c4f86');
    safeColor(dangerColor, t.danger, '#b3261e');
    applyLights(dark);
    glowMat.color.copy(tapeColor);
    outlineMat.color.copy(aiColor);
    outlineHiddenMat.color.copy(aiColor);
    swingFillMat.color.copy(aiColor);
    swingLineMat.color.copy(aiColor);
    safeColor(gridMinorMat.color, t.ink, '#1d2430');
    safeColor(gridMajorMat.color, t.ink, '#1d2430');
    gridMinorMat.opacity = dark ? 0.12 : 0.09;
    gridMajorMat.opacity = dark ? 0.26 : 0.22;
    for (const p of pieceList) {
      if (p.volume) p.volume.material.color.copy(tapeColor);
      tintPiece(p);
    }
    applyEditVisuals();
    updateRoomColors();
    redrawLabels();
    shadowDirty = true;
    requestRender();
  }

  // ------------------------------------------------------------------------------------- room
  function wallColor(out) {
    safeColor(out, HEX.test(room?.wall ?? '') ? room.wall : '#e6e3dc', '#e6e3dc');
    if (theme === 'dark') out.multiplyScalar(0.62);
    return out;
  }

  function updateRoomColors() {
    if (roomRes) {
      const dark = theme === 'dark';
      wallColor(roomRes.mats.plaster.color);
      roomRes.mats.cap.color.set(dark ? '#4b4640' : '#6d665e');
      roomRes.mats.base.color.set(dark ? '#3b3732' : '#7a736a');
      roomRes.mats.trim.color.set(dark ? '#5e4a39' : '#9a7656');
      roomRes.mats.leaf.color.set(dark ? '#8d775f' : '#d9c4a6');
      roomRes.mats.sash.color.set(dark ? '#8b8d90' : '#eceae6');
      roomRes.mats.metal.color.set(dark ? '#7b7f85' : '#9da2a8');
      roomRes.mats.glass.opacity = dark ? 0.2 : 0.24;
      roomRes.mats.floor.color.copy(roomRes.floorTint).multiplyScalar(dark ? 0.8 : 1);
      roomRes.blob.material.opacity = dark ? 0.55 : 0.2;
    }
    contactMat.opacity = theme === 'dark' ? 0.5 : 0.36;
    const plaster = new THREE.Color();
    wallColor(plaster);
    for (const p of pieceList) {
      const m = p.mats.peek('plaster');
      if (m) m.color.copy(plaster);
    }
  }

  // `keep`: its materials and textures stay (buildRoom's reuse).
  function disposeRoom(keep = false) {
    if (!roomRes) return;
    roomGroup.remove(roomRes.group);
    for (const g of roomRes.geos) g.dispose();
    if (!keep) {
      for (const m of Object.values(roomRes.mats)) m.dispose();
      for (const t of roomRes.texs) t.dispose();
    }
    roomRes.blob.material.dispose();
    roomRes = null;
  }


  // ------------------------------------------------------------------- doors and windows (design 2026-11-12)
  const FRAME_W = 2.2;           // cm a door's or a window's frame stands into its opening
  const CASING = 3;              // cm it lies over the wall around the opening
  const FRAME_OUT = 0.8;         // cm it stands out from both faces of the wall

  // The convex polygon `poly` ({ x, z } cm) between lo and hi cm along wall w from its start (either may be ±Infinity).
  function clipAlong(poly, w, lo, hi) {
    const along = (p) => (p.x - w.a.x) * w.ux + (p.z - w.a.z) * w.uz;
    const cut = (pts, keep, edge) => {
      const out = [];
      for (let i = 0; i < pts.length; i++) {
        const p = pts[i], q = pts[(i + 1) % pts.length];
        const sp = along(p), sq = along(q);
        if (keep(sp)) out.push(p);
        if (keep(sp) !== keep(sq)) {
          const t = (edge - sp) / (sq - sp);
          out.push({ x: p.x + (q.x - p.x) * t, z: p.z + (q.z - p.z) * t });
        }
      }
      return out;
    };
    let pts = poly;
    if (Number.isFinite(lo)) pts = cut(pts, (v) => v >= lo - 1e-9, lo);
    if (Number.isFinite(hi) && pts.length) pts = cut(pts, (v) => v <= hi + 1e-9, hi);
    return pts.length >= 3 ? pts : null;
  }

  // A prism over the convex footprint `poly` (turned so that its sides face out) from y0 to y1 into batch bt, as
  // buildShapedRoom's, with every side's texture measured from wall w's start: the pieces a wall is cut into around
  // its openings carry the plaster on as one wall does. A side that lies across the wall at one of `ends` (cm along
  // it) is left out: there the piece meets the next one, and a face inside the wall would show as a hairline where
  // its edges lie in the wall's faces.
  function wallPrism(bt, poly, y0, y1, w, { sides = true, top = false, bottom = false, ends = [] } = {}) {
    if (!poly || y1 - y0 < 1e-4) return bt;
    const k = poly.length;
    const along = (p) => (p.x - w.a.x) * w.ux + (p.z - w.a.z) * w.uz;
    for (let i = 0; sides && i < k; i++) {
      const p = poly[i];
      const q = poly[(i + 1) % k];
      const len = Math.hypot(q.x - p.x, q.z - p.z);
      if (len < 1e-4) continue;
      if (ends.some((e) => Math.abs(along(p) - e) < 1e-6 && Math.abs(along(q) - e) < 1e-6)) continue;
      const ux = (q.x - p.x) / len;
      const uz = (q.z - p.z) / len;
      bt.quad([p.x, y0, p.z], [q.x, y0, q.z], [q.x, y1, q.z], [p.x, y1, p.z], -uz, 0, ux, (x, y, z) => [(x - w.a.x) * ux + (z - w.a.z) * uz, y]);
    }
    const uv = (x, y, z) => [(x - w.a.x) * w.ux + (z - w.a.z) * w.uz, (x - w.a.x) * w.nx + (z - w.a.z) * w.nz];
    for (let i = 1; i + 1 < k; i++) {
      const [o, p, q] = [poly[0], poly[i], poly[i + 1]];
      if (top) bt.tri([o.x, y1, o.z], [p.x, y1, p.z], [q.x, y1, q.z], 0, 1, 0, uv);
      if (bottom) bt.tri([o.x, y0, o.z], [q.x, y0, q.z], [p.x, y0, p.z], 0, -1, 0, uv);
    }
    return bt;
  }

  // The two sides of an opening in wall w (the wall's cut faces at s0 and s1 cm along it, from y0 to y1), facing
  // into the opening; `span` is the wall's footprint between s0 and s1.
  function wallJambs(bt, span, w, s0, s1, y0, y1) {
    if (!span || y1 - y0 < 1e-4) return bt;
    const along = (p) => (p.x - w.a.x) * w.ux + (p.z - w.a.z) * w.uz;
    for (const [s, sign] of [[s0, 1], [s1, -1]]) {
      // (a side p → q faces (−dz, dx) of its direction d, as wallPrism's: here that is ±the wall's direction)
      const dx = sign * w.uz, dz = -sign * w.ux;
      const pts = span.filter((p) => Math.abs(along(p) - s) < 1e-6).sort((p, q) => (p.x - q.x) * dx + (p.z - q.z) * dz);
      if (pts.length !== 2) continue;
      const [p, q] = pts;
      bt.quad([p.x, y0, p.z], [q.x, y0, q.z], [q.x, y1, q.z], [p.x, y1, p.z], sign * w.ux, 0, sign * w.uz,
        (x, y, z) => [(x - w.a.x) * dx + (z - w.a.z) * dz, y]);
    }
    return bt;
  }

  // The body of wall w (footprint `foot`, H cm high) with a hole for each of its openings (`cuts`, placed openings
  // sorted along the wall): the wall between them at full height, under and over each what is left of it, and the
  // hole's two sides. Where two of these pieces meet there is no face (wallPrism's `ends`).
  function openWallBody(foot, w, H, cuts) {
    const bt = new Batch();
    let from = -Infinity;
    for (const c of cuts) {
      const top = Math.min(c.y1, H);
      wallPrism(bt, clipAlong(foot, w, from, c.s0), 0, H, w, { ends: [from, c.s0] });
      const span = clipAlong(foot, w, c.s0, c.s1);
      wallPrism(bt, span, 0, c.y0, w, { top: true, ends: [c.s0, c.s1] });
      wallPrism(bt, span, top, H, w, { bottom: true, ends: [c.s0, c.s1] });
      wallJambs(bt, span, w, c.s0, c.s1, c.y0, top);
      from = c.s1;
    }
    wallPrism(bt, clipAlong(foot, w, from, Infinity), 0, H, w, { ends: [from] });
    return bt;
  }

  // The point `t` cm along wall w's line, as [x, z].
  function atAlong(w, t) {
    return [w.a.x + t * w.ux, w.a.z + t * w.uz];
  }

  // openWallBody under a sloped ceiling: the wall's top follows topAt(x, z) (cut at `turns`, as slopedPrism), and the
  // wall over each opening runs from the opening's top up to it. Openings stay under the ceiling over them
  // (openingProblem), so the part over one is never upside down.
  function slopedOpenWallBody(foot, w, topAt, cuts, turns) {
    const bt = new Batch();
    let from = -Infinity;
    const opt = { w, cuts: turns };
    for (const c of cuts) {
      const top = c.y1;
      const left = clipAlong(foot, w, from, c.s0);
      if (left) slopedPrism(bt, left, () => 0, topAt, opt);
      const span = clipAlong(foot, w, c.s0, c.s1);
      wallPrism(bt, span, 0, c.y0, w, { top: true, ends: [c.s0, c.s1] });
      if (span) slopedPrism(bt, span, () => top, (x, z) => Math.max(top, topAt(x, z)), { ...opt, bottom: true });
      wallJambs(bt, span, w, c.s0, c.s1, c.y0, top);
      from = c.s1;
    }
    const rest = clipAlong(foot, w, from, Infinity);
    if (rest) slopedPrism(bt, rest, () => 0, topAt, opt);
    return bt;
  }

  // A trim (the baseboard or the ceiling trim) over the footprint `poly` from y0 to y1, left out where an opening
  // reaches into it.
  function openTrim(bt, poly, w, y0, y1, cuts, faces) {
    let from = -Infinity;
    for (const c of cuts.filter((x) => x.y0 < y1 - 1e-6 && x.y1 > y0 + 1e-6)) {
      wallPrism(bt, clipAlong(poly, w, from, c.s0 - CASING), y0, y1, w, faces);
      from = c.s1 + CASING;
    }
    wallPrism(bt, clipAlong(poly, w, from, Infinity), y0, y1, w, faces);
    return bt;
  }

  // The frames, leaves and panes of wall w's openings, in a group laid along the wall: x from the wall's start along
  // it, y up, z into the room (the wall's inner face at 0, its outer face at −WALL_T). The group goes into the wall's
  // `full` group (hidden with the wall when it is cut away); every mesh blocks taps as the wall did.
  function buildOpeningParts(res, add, w, H, cuts) {
    const T = WALL_T;
    const g = new THREE.Group();
    g.position.set(w.a.x * CM, 0, w.a.z * CM);
    g.rotation.y = Math.atan2(-w.uz, w.ux);
    const bt = { frame: new Batch(), leaf: new Batch(), sash: new Batch(), glass: new Batch(), metal: new Batch() };
    cuts.forEach((c, i) => {
      const { s0, s1, y0 } = c;
      const y1 = Math.min(c.y1, H);
      const top = Math.min(y1 + CASING, H - 0.05);
      // (the casings of two that stand close share the wall between them, half each)
      const cl = i > 0 ? Math.min(CASING, (s0 - cuts[i - 1].s1) / 2) : CASING;
      const cr = i + 1 < cuts.length ? Math.min(CASING, (cuts[i + 1].s0 - s1) / 2) : CASING;
      const z0 = -T - FRAME_OUT, z1 = FRAME_OUT;
      const door = model.OPENING_KINDS[c.kind]?.group === 'door';
      const f = door ? bt.frame : bt.sash;
      // the frame round the opening: both jambs, the head, and under a window its rail (a stool board when it is
      // above the floor)
      f.box(s0 - cl, y0, z0, s0 + FRAME_W, top, z1);
      f.box(s1 - FRAME_W, y0, z0, s1 + cr, top, z1);
      f.box(s0 + FRAME_W, y1 - FRAME_W, z0, s1 - FRAME_W, top, z1);
      if (door) bt.frame.box(s0 + FRAME_W, 0, -T, s1 - FRAME_W, 0.8, 0);
      else {
        f.box(s0 + FRAME_W, y0, z0, s1 - FRAME_W, y0 + FRAME_W, z1);
        if (y0 > 0.5) bt.frame.box(s0 - cl, y0 - 2, -T, s1 + cr, y0, 3.2);
      }
      const a = s0 + FRAME_W, b = s1 - FRAME_W;            // the clear opening
      const lo = door ? 0.8 : y0 + FRAME_W, hi = y1 - FRAME_W;
      if (b - a < 4 || hi - lo < 4) return;
      const hy = Math.min(95, lo + (hi - lo) * 0.5);
      // a leaf closed over x0…x1 between lz0 and lz1 (z), and a lever on both faces at hx pointing `dir` along the wall
      const leaf = (x0, x1, lz0, lz1) => bt.leaf.box(x0, lo + 0.2, lz0, x1, hi - 0.3, lz1);
      const lever = (hx, dir, lz0, lz1) => {
        for (const [zn, zf] of [[lz1, lz1 + 4.2], [lz0 - 4.2, lz0]]) {
          bt.metal.box(hx - 1, hy - 1, zn, hx + 1, hy + 1, zf);
          const arm = zf === lz0 ? [zn, zn + 1.4] : [zf - 1.4, zf];
          bt.metal.box(Math.min(hx, hx + dir * 11), hy - 0.9, arm[0], Math.max(hx, hx + dir * 11), hy + 0.9, arm[1]);
        }
      };
      // a recessed pull on both faces of a sliding leaf (its faces at zc ± 1.5)
      const pull = (px, zc) => {
        bt.metal.box(px, hy - 7, zc + 1.5, px + 2.4, hy + 7, zc + 1.8);
        bt.metal.box(px, hy - 7, zc - 1.8, px + 2.4, hy + 7, zc - 1.5);
      };
      const inward = c.swing !== 'out';
      const lz0 = inward ? -3.8 : -T + 0.4, lz1 = inward ? -0.4 : -T + 3.8;
      const right = c.hinge === 'right';
      const mid = (a + b) / 2;
      if (c.kind === 'door') {
        // the leaf, closed, flush with the face it opens toward; a lever on the side away from the hinge
        leaf(a + 0.3, b - 0.3, lz0, lz1);
        lever(right ? a + 6.5 : b - 6.5, right ? 1 : -1, lz0, lz1);
      } else if (c.kind === 'doubleDoor' || c.kind === 'pairDoor') {
        // two leaves meeting at `m` (the middle; a 親子ドア's big leaf on its hinge side), the lever on each of a 両開き
        // by the meeting edge, on the big one of a 親子
        const big = (b - a) * model.PAIR_SHARE;
        const m = c.kind === 'doubleDoor' ? mid : right ? b - big : a + big;
        leaf(a + 0.3, m - 0.15, lz0, lz1);
        leaf(m + 0.15, b - 0.3, lz0, lz1);
        if (c.kind === 'doubleDoor' || !right) lever(m - 6.5, -1, lz0, lz1);
        if (c.kind === 'doubleDoor' || right) lever(m + 6.5, 1, lz0, lz1);
      } else if (c.kind === 'foldDoor') {
        // two panels with a seam between them, a knob on the free one by the seam
        leaf(a + 0.3, mid - 0.3, lz0, lz1);
        leaf(mid + 0.3, b - 0.3, lz0, lz1);
        const kx = right ? mid - 4 : mid + 4;
        bt.metal.box(kx - 1.2, hy - 1.2, lz1, kx + 1.2, hy + 1.2, lz1 + 2.6);
        bt.metal.box(kx - 1.2, hy - 1.2, lz0 - 2.6, kx + 1.2, hy + 1.2, lz0);
      } else if (c.kind === 'singleSlide') {
        // one leaf in front of the wall's face on its side (the room's, or the other), over the frame, a rail above
        // the way it slides (to the hinge side), a pull by its other edge
        const zc = inward ? FRAME_OUT + 1.9 : -T - FRAME_OUT - 1.9;
        bt.leaf.box(a - 2.5, lo + 0.2, zc - 1.5, b + 2.5, y1 - 0.2, zc + 1.5);
        const run = b - a + 5;
        const r0 = Math.max(0.5, right ? a - 3 : a - 3 - run), r1 = Math.min(w.length - 0.5, right ? b + 3 + run : b + 3);
        const ry = Math.min(y1 + 2.2, H - 0.1);
        if (ry > y1) bt.metal.box(r0, y1, zc - 1.6, r1, ry, zc + 1.6);
        pull(right ? a + 3 : b - 5.4, zc);
      } else if (c.kind === 'slide') {
        // two leaves that slide past each other (closed: each over its half, lapping in the middle), a recessed pull
        // by the outer edge of each, on both faces
        const lap = Math.min(2, (b - a) / 8);
        for (const [x0, x1, zc, px] of [[a + 0.3, mid + lap, -T / 2 - 1.7, a + 5.6], [mid - lap, b - 0.3, -T / 2 + 1.7, b - 8]]) {
          bt.leaf.box(x0, lo + 0.2, zc - 1.5, x1, hi - 0.3, zc + 1.5);
          pull(px, zc);
        }
      } else if (c.kind === 'pocketSlide') {
        // one leaf in the middle of the wall, going into it on the hinge side; a pull by its free edge
        bt.leaf.box(a + 0.3, lo + 0.2, -T / 2 - 1.5, b - 0.3, hi - 0.3, -T / 2 + 1.5);
        pull(right ? a + 5.6 : b - 8, -T / 2);
      } else {
        // panes: two that slide past each other (引き違い), else one (FIX; すべり出し with a handle on the room's side),
        // each a sash round its glass
        const how = model.windowOpen(c);
        const panes = how === 'slide' ? [[a, mid + 1.6, -T / 2 - 1.3], [mid - 1.6, b, -T / 2 + 1.3]] : [[a, b, -T / 2]];
        const R = 2.6;
        for (const [px0, px1, zc] of panes) {
          bt.sash.box(px0, lo, zc - 1.1, px0 + R, hi, zc + 1.1);
          bt.sash.box(px1 - R, lo, zc - 1.1, px1, hi, zc + 1.1);
          bt.sash.box(px0 + R, lo, zc - 1.1, px1 - R, lo + R, zc + 1.1);
          bt.sash.box(px0 + R, hi - R, zc - 1.1, px1 - R, hi, zc + 1.1);
          bt.glass.box(px0 + R, lo + R, zc - 0.2, px1 - R, hi - R, zc + 0.2);
        }
        if (how === 'casement') {
          const zc = -T / 2, hw = Math.min(6, (b - a) / 6);
          bt.metal.box(mid - hw, lo + 0.6, zc + 1.1, mid + hw, lo + 2, zc + 2.4);
        }
      }
    });
    const mats = { frame: res.mats.trim, leaf: res.mats.leaf, sash: res.mats.sash, glass: res.mats.glass, metal: res.mats.metal };
    for (const [name, batch] of Object.entries(bt)) {
      const geo = batch.build();
      if (!geo) continue;
      const mesh = add(geo, mats[name], { receive: name !== 'glass' });
      mesh.userData.blocker = true;
      mesh.userData.openingPart = name;
      if (name === 'glass') mesh.renderOrder = 2;
      res.blockers.push(mesh);
      g.add(mesh);
    }
    g.userData.openings = cuts.map((c) => c.id);
    return g;
  }

  // The room's placed openings by wall id, each wall's sorted along it; and, for the edit mode, the floor each inward
  // door sweeps (a fan and its edge, shown with the grid).
  function openingsByWall(r, outline) {
    const by = new Map();
    for (const p of model.placedOpenings(r, outline)) {
      if (!by.has(p.wall)) by.set(p.wall, []);
      by.get(p.wall).push(p);
    }
    for (const list of by.values()) list.sort((p, q) => p.s0 - q.s0);
    return by;
  }

  function buildSwings(res, by) {
    const group = new THREE.Group();
    for (const list of by.values()) {
      for (const area of list.flatMap((p) => model.openingAreas(p).map((x) => x.poly))) {
        const geo = new THREE.ShapeGeometry(new THREE.Shape(area.map((q) => new THREE.Vector2(q.x * CM, -q.z * CM))));
        res.geos.push(geo);
        const fan = new THREE.Mesh(geo, swingFillMat);
        fan.rotation.x = -Math.PI / 2;
        fan.position.y = 0.003;
        fan.renderOrder = 1;
        fan.raycast = noRaycast;
        const edge = new THREE.BufferGeometry().setFromPoints([...area, area[0]].map((q) => new THREE.Vector3(q.x * CM, 0.0035, q.z * CM)));
        res.geos.push(edge);
        const line = new THREE.Line(edge, swingLineMat);
        line.renderOrder = 1;
        line.raycast = noRaycast;
        group.add(fan, line);
      }
    }
    group.visible = mode === 'edit';
    res.group.add(group);
    res.swings = group;
    res.openings = by;
  }

  // `reuse`: the room drawn before, when only its doors and windows changed (one moved in 3D, every frame): its floor
  // texture and materials are kept, not made again (each new material is a new shader to compile, slow on a phone).
  function buildRoom(r, reuse = null) {
    // Out-of-range sizes (bad data) are drawn at the nearest size the model allows.
    const L = model.LIMITS;
    const sized = (v, lo, hi) => Math.min(hi, Math.max(lo, dimOf(v)));
    // a room with an outline (one the model takes: anything else is drawn as the rectangle) is as wide and deep as
    // the outline's bounds
    const shape = model.isShaped(r) && !model.outlineProblem(r.outline) ? r.outline : null;
    const box = shape && model.outlineBounds(shape);
    const Wc = shape ? box.x1 - box.x0 : sized(r.width, L.roomMin, L.roomMax);
    const Dc = shape ? box.z1 - box.z0 : sized(r.depth, L.roomMin, L.roomMax);
    const Hc = sized(r.height, L.roomHeightMin, L.roomHeightMax);
    // sloped ceilings (design 2026-11-11), over the room as drawn; a room with slopes and no outline is drawn from its
    // rectangle as an outline (a stored outline the model does not take: no slopes)
    const drawn = shape || !model.isShaped(r) ? { ...r, width: Wc, depth: Dc, height: Hc } : null;
    const slopes = drawn ? model.roomSlopes(drawn) : [];
    // lowered corners (design 2026-11-20): more planes of the ceiling, drawn as the slopes are
    const cornerPlanes = drawn ? model.roomCornerPlanes(drawn) : [];
    const outline = shape ?? (slopes.length || cornerPlanes.length ? model.rectOutline(Wc, Dc) : null);
    const group = new THREE.Group();
    const res = { group, geos: [], texs: [], walls: [], blockers: [], W: Wc, D: Dc, H: Hc, cx: 0, cz: 0, outline: null, floor: null, grid: null, blob: null, floorTint: new THREE.Color(1, 1, 1) };
    res.slopes = slopes;
    res.ceilingPieces = slopes.length || cornerPlanes.length ? [...ceilingPieces(Hc, slopes), ...cornerPlanes] : null;
    res.ceiling = null;
    const floorKind = r.floor in model.FLOORS ? r.floor : 'oak';
    let floorMap;
    if (reuse) {
      res.texs = reuse.texs;
      res.mats = reuse.mats;
      res.floorTint.copy(reuse.floorTint);
    } else if (floorKind === 'gray') {
      floorMap = tex.carpet;
      floorMap.repeat.set(Wc / 45, Dc / 45);
      res.floorTint.set('#8e939a');
    } else {
      floorMap = makeTexture(floorKind === 'tatami' ? tatamiCanvas(Wc, Dc) : oakFloorCanvas(Wc, Dc), false);
      res.texs.push(floorMap);
    }
    if (!reuse) res.mats = {
      floor: new THREE.MeshStandardMaterial({ map: floorMap, roughness: floorKind === 'oak' ? 0.6 : 0.92, metalness: 0 }),
      plaster: new THREE.MeshStandardMaterial({ map: tex.plaster, roughness: 0.95, metalness: 0 }),
      cap: new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0 }),
      base: new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0 }),
      trim: new THREE.MeshStandardMaterial({ map: tex.grain, roughness: 0.6, metalness: 0 }),
      // doors and windows (design 2026-11-12): a door's leaf, a window's frame and sashes, its glass, handles
      leaf: new THREE.MeshStandardMaterial({ map: tex.grain, roughness: 0.62, metalness: 0 }),
      sash: new THREE.MeshStandardMaterial({ roughness: 0.45, metalness: 0.25 }),
      glass: new THREE.MeshStandardMaterial({ color: new THREE.Color('#c3d0d6'), roughness: 0.08, metalness: 0, transparent: true, opacity: 0.24, depthWrite: false }),
      metal: new THREE.MeshStandardMaterial({ roughness: 0.35, metalness: 0.55 }),
    };
    const add = (geo, mat, opts = {}) => {
      if (!geo) return new THREE.Group(); // nothing to draw (degenerate box)
      res.geos.push(geo);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.receiveShadow = opts.receive !== false;
      mesh.castShadow = false;
      group.add(mesh);
      return mesh;
    };
    if (outline) return buildShapedRoom(res, outline, add, r);
    const holes = openingsByWall(r, model.rectOutline(Wc, Dc));
    const lines = new Map(model.wallsOf(model.rectOutline(Wc, Dc)).map((w) => [w.id, w]));
    const floorGeo = new THREE.PlaneGeometry(Wc * CM, Dc * CM);
    const floor = add(floorGeo, res.mats.floor);
    floor.rotation.x = -Math.PI / 2;
    floor.userData.blocker = true;
    res.blockers.push(floor);
    res.floor = floor;

    const T = WALL_T;
    const slab = new Batch().box(-Wc / 2 - T, -BASE_H, -Dc / 2 - T, Wc / 2 + T, -0.05, Dc / 2 + T, 4);
    add(slab.build(), res.mats.base, { receive: false });

    // walls: full height, and a low stub shown while the wall is cut away
    const defs = [
      { name: 'back', box: [-Wc / 2 - T, -Dc / 2 - T, Wc / 2 + T, -Dc / 2], cut: (c) => c.z < (-Dc / 2) * CM + CUT_MARGIN },
      { name: 'front', box: [-Wc / 2 - T, Dc / 2, Wc / 2 + T, Dc / 2 + T], cut: (c) => c.z > (Dc / 2) * CM - CUT_MARGIN },
      { name: 'left', box: [-Wc / 2 - T, -Dc / 2, -Wc / 2, Dc / 2], cut: (c) => c.x < (-Wc / 2) * CM + CUT_MARGIN },
      { name: 'right', box: [Wc / 2, -Dc / 2, Wc / 2 + T, Dc / 2], cut: (c) => c.x > (Wc / 2) * CM - CUT_MARGIN },
    ];
    for (const d of defs) {
      const [x0, z0, x1, z1] = d.box;
      const full = new THREE.Group();
      const stub = new THREE.Group();
      // a wall with doors or windows (design 2026-11-12) is drawn from its footprint, with a hole for each
      const cuts = holes.get(d.name) ?? null;
      const w = lines.get(d.name);
      const ext = d.name === 'back' || d.name === 'front' ? T : 0;
      const pa = { x: w.a.x - ext * w.ux, z: w.a.z - ext * w.uz };
      const pb = { x: w.b.x + ext * w.ux, z: w.b.z + ext * w.uz };
      const foot = [pa, pb, { x: pb.x - T * w.nx, z: pb.z - T * w.nz }, { x: pa.x - T * w.nx, z: pa.z - T * w.nz }];
      const body = cuts ? openWallBody(foot, w, Hc, cuts) : new Batch().box(x0, 0, z0, x1, Hc, z1, 4 | 8);
      const cap = new Batch().box(x0, 0, z0, x1, Hc, z1, 1 | 2 | 8 | 16 | 32);
      const sBody = new Batch().box(x0, 0, z0, x1, STUB_H, z1, 4 | 8);
      const sCap = new Batch().box(x0, 0, z0, x1, STUB_H, z1, 1 | 2 | 8 | 16 | 32);
      const wallMesh = add(body.build(), res.mats.plaster);
      const capMesh = add(cap.build(), res.mats.cap, { receive: false });
      wallMesh.userData.blocker = true;
      capMesh.userData.blocker = true;
      wallMesh.userData.wallBody = d.name;
      res.blockers.push(wallMesh, capMesh);
      full.add(wallMesh, capMesh);
      stub.add(add(sBody.build(), res.mats.plaster), add(sCap.build(), res.mats.cap, { receive: false }));
      // baseboard (巾木) and ceiling trim (廻り縁) on the inner face
      const trim = new Batch();
      const st = SKIRT_T;
      const inner = { back: [-Wc / 2, -Dc / 2, Wc / 2, -Dc / 2 + st], front: [-Wc / 2, Dc / 2 - st, Wc / 2, Dc / 2],
        left: [-Wc / 2, -Dc / 2 + st, -Wc / 2 + st, Dc / 2 - st], right: [Wc / 2 - st, -Dc / 2 + st, Wc / 2, Dc / 2 - st] }[d.name];
      const crown = { back: [-Wc / 2, -Dc / 2, Wc / 2, -Dc / 2 + 1.6], front: [-Wc / 2, Dc / 2 - 1.6, Wc / 2, Dc / 2],
        left: [-Wc / 2, -Dc / 2 + 1.6, -Wc / 2 + 1.6, Dc / 2 - 1.6], right: [Wc / 2 - 1.6, -Dc / 2 + 1.6, Wc / 2, Dc / 2 - 1.6] }[d.name];
      if (cuts) {
        // the same boxes as footprints along the wall (the side walls' trims stop short of the back and front ones)
        const strip = (t) => {
          const i = ext ? 0 : t;
          const qa = { x: w.a.x + i * w.ux, z: w.a.z + i * w.uz };
          const qb = { x: w.b.x - i * w.ux, z: w.b.z - i * w.uz };
          return [{ x: qa.x + t * w.nx, z: qa.z + t * w.nz }, { x: qb.x + t * w.nx, z: qb.z + t * w.nz }, qb, qa];
        };
        openTrim(trim, strip(st), w, 0, SKIRT_H, cuts, { top: true });
        openTrim(trim, strip(1.6), w, Hc - 3.2, Hc - 0.05, cuts, { bottom: true });
      } else {
        trim.box(inner[0], 0, inner[1], inner[2], SKIRT_H, inner[3], 8);
        trim.box(crown[0], Hc - 3.2, crown[1], crown[2], Hc - 0.05, crown[3], 4);
      }
      const trimMesh = add(trim.build(), res.mats.trim);
      trimMesh.userData.wallTrim = d.name;
      full.add(trimMesh);
      if (cuts) full.add(buildOpeningParts(res, add, w, Hc, cuts));
      stub.visible = false;
      group.add(full, stub);
      res.walls.push({ name: d.name, full, stub, cut: false, isCut: d.cut });
    }

    // soft shadow under the slab
    const blobMat = new THREE.MeshBasicMaterial({ map: tex.blob, transparent: true, depthWrite: false, color: 0x000000, opacity: 0.2, toneMapped: false });
    const k = 512 / 344;
    const blobGeo = new THREE.PlaneGeometry((Wc + 2 * T) * CM * k, (Dc + 2 * T) * CM * k);
    const blob = new THREE.Mesh(blobGeo, blobMat);
    blob.raycast = noRaycast;
    res.geos.push(blobGeo);
    blob.rotation.x = -Math.PI / 2;
    blob.position.y = -BASE_H * CM - 0.004;
    blob.renderOrder = -1;
    group.add(blob);
    res.blob = blob;

    // edit grid: 10 cm minor / 50 cm major lines, aligned to the room origin
    const minor = [];
    const major = [];
    const y = 0.0025;
    for (let x = Math.ceil(-Wc / 2 / 10) * 10; x <= Wc / 2 + 1e-6; x += 10) {
      (Math.round(x) % 50 === 0 ? major : minor).push(x * CM, y, (-Dc / 2) * CM, x * CM, y, (Dc / 2) * CM);
    }
    for (let z = Math.ceil(-Dc / 2 / 10) * 10; z <= Dc / 2 + 1e-6; z += 10) {
      (Math.round(z) % 50 === 0 ? major : minor).push((-Wc / 2) * CM, y, z * CM, (Wc / 2) * CM, y, z * CM);
    }
    const grid = new THREE.Group();
    for (const [list, mat] of [[minor, gridMinorMat], [major, gridMajorMat]]) {
      if (!list.length) continue;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(list, 3));
      res.geos.push(g);
      const lines = new THREE.LineSegments(g, mat);
      lines.raycast = noRaycast;
      lines.renderOrder = 1;
      grid.add(lines);
    }
    grid.visible = mode === 'edit';
    group.add(grid);
    res.grid = grid;
    buildDrops(res, add, r);
    buildSwings(res, holes);
    return res;
  }

  // 下がり天井 (design 2026-11-18): each box's four sides and its underside, up to the ceiling over it (no top: seen
  // from above, the room shows through it); never in the way of a tap or a drag. Both kinds of room (rectangle, outline).
  function buildDrops(res, add, r) {
    const { W: Wc, D: Dc, H: Hc } = res;
    const pieces = res.ceilingPieces;
    const drops = model.roomDrops({ ...r, width: Wc, depth: Dc, height: Hc });
    res.drops = drops;
    if (drops.length) {
      const bt = new Batch();
      const flat = { a: { x: 0, z: 0 }, ux: 1, uz: 0, nx: 0, nz: 1 };
      const topAt = (x, z) => (pieces ? Math.min(Hc, lowestAt(pieces, x, z)) : Hc);
      for (const d of drops) {
        const top = (x, z) => Math.max(d.low, topAt(x, z));
        slopedPrism(bt, [{ x: d.x0, z: d.z1 }, { x: d.x1, z: d.z1 }, { x: d.x1, z: d.z0 }, { x: d.x0, z: d.z0 }], () => d.low, top, { w: flat });
        const y = d.low;
        const uv = (x, yy, z) => [x, z];
        bt.tri([d.x0, y, d.z0], [d.x1, y, d.z0], [d.x1, y, d.z1], 0, -1, 0, uv);
        bt.tri([d.x0, y, d.z0], [d.x1, y, d.z1], [d.x0, y, d.z1], 0, -1, 0, uv);
      }
      const mesh = add(bt.build(), res.mats.plaster, { receive: false });
      mesh.raycast = noRaycast;
      mesh.userData.drops = true;
      res.dropMesh = mesh;
    }
  }

  // A room with an outline (design 2026-11-05 §7.10), drawn from it: the floor, the slab under it, one wall per side
  // (its full height and its stub, the baseboard and the ceiling trim on its inner face) and the edit grid. Walls and
  // trims meet on the mitre lines of the corners; where a sharp corner would put the mitre point more than 3 times as
  // far out as the wall is thick, its tip is cut off (bevelled) instead. `res` comes from buildRoom with its materials
  // (the floor's textures, made for W × D, are laid over the bounds as on a W × D floor) and `add`.
  function buildShapedRoom(res, outline, add, r) {
    const { group, W: Wc, D: Dc, H: Hc } = res;
    const b = model.outlineBounds(outline);
    res.cx = (b.x0 + b.x1) / 2;
    res.cz = (b.z0 + b.z1) / 2;
    res.outline = outline;
    res.samples = null; // the points a wall may hide (sampleRoom), worked out on the next frame
    const walls = model.wallsOf(outline);
    const n = walls.length;
    const T = WALL_T;

    // the floor: shape points (x, −z) for its −π/2 turn, uvs over the bounds
    const floorGeo = new THREE.ShapeGeometry(new THREE.Shape(outline.map((p) => new THREE.Vector2(p.x * CM, -p.z * CM))));
    const fp = floorGeo.attributes.position;
    for (let i = 0; i < fp.count; i++) floorGeo.attributes.uv.setXY(i, (fp.getX(i) / CM - b.x0) / Wc, (b.z1 + fp.getY(i) / CM) / Dc);
    const floor = add(floorGeo, res.mats.floor);
    floor.rotation.x = -Math.PI / 2;
    floor.userData.blocker = true;
    res.blockers.push(floor);
    res.floor = floor;

    // Corner k of the outline offset by d cm along the walls' normals (into the room for d > 0): where the offset lines
    // of wall k − 1 (ending there) and wall k (starting there) meet; or, on the outside of a turn where that point lies
    // more than 3·|d| from the corner, `end` and `start` on those two lines with `mid` between them, on the mitre line.
    const joins = (d) => walls.map((w, k) => {
      const v = walls[(k + n - 1) % n];
      const sx = v.nx + w.nx;
      const sz = v.nz + w.nz;
      const m = d / (1 + v.nx * w.nx + v.nz * w.nz);
      const turn = v.ux * w.uz - v.uz * w.ux; // > 0 at a corner of less than 180°
      if (d * turn < 0 && Math.abs(m) * Math.hypot(sx, sz) > 3 * Math.abs(d)) {
        const end = { x: w.a.x + d * v.nx, z: w.a.z + d * v.nz };
        const start = { x: w.a.x + d * w.nx, z: w.a.z + d * w.nz };
        return { end, start, mid: { x: (end.x + start.x) / 2, z: (end.z + start.z) / 2 }, bevel: true };
      }
      const p = { x: w.a.x + m * sx, z: w.a.z + m * sz };
      return { end: p, start: p, mid: p, bevel: false };
    });
    // The strip between wall w's line and its offset by d (joins J): along the line, out on the mitre line at its
    // end, back along the offset line and in on the mitre line at its start, turned so that its sides face out. A wall
    // too short for the offsets at both of its corners ends in a point instead.
    const band = (w, J, d) => {
      const s = J[w.index];
      const e = J[(w.index + 1) % n];
      const along = (p) => (p.x - w.a.x) * w.ux + (p.z - w.a.z) * w.uz;
      const far = along(e.end) > along(s.start)
        ? [...(e.bevel ? [e.mid] : []), e.end, s.start, ...(s.bevel ? [s.mid] : [])]
        : [{ x: (e.end.x + s.start.x) / 2, z: (e.end.z + s.start.z) / 2 }];
      const poly = [w.a, w.b, ...far];
      return d > 0 ? poly.reverse() : poly;
    };
    // A prism over the convex footprint `poly` (cm, turned so that its sides face out) from y0 to y1 into batch bt:
    // its sides (uvs along each and up), and its top or its bottom (uvs along wall w).
    const prism = (bt, poly, y0, y1, { sides = true, top = false, bottom = false, w = null } = {}) => {
      const k = poly.length;
      for (let i = 0; sides && i < k; i++) {
        const p = poly[i];
        const q = poly[(i + 1) % k];
        const len = Math.hypot(q.x - p.x, q.z - p.z);
        if (len < 1e-4) continue;
        const ux = (q.x - p.x) / len;
        const uz = (q.z - p.z) / len;
        bt.quad([p.x, y0, p.z], [q.x, y0, q.z], [q.x, y1, q.z], [p.x, y1, p.z], -uz, 0, ux, (x, y, z) => [(x - p.x) * ux + (z - p.z) * uz, y]);
      }
      const uv = (x, y, z) => [(x - w.a.x) * w.ux + (z - w.a.z) * w.uz, (x - w.a.x) * w.nx + (z - w.a.z) * w.nz];
      for (let i = 1; i + 1 < k; i++) {
        const [o, p, q] = [poly[0], poly[i], poly[i + 1]];
        if (top) bt.tri([o.x, y1, o.z], [p.x, y1, p.z], [q.x, y1, q.z], 0, 1, 0, uv);
        if (bottom) bt.tri([o.x, y0, o.z], [q.x, y0, q.z], [p.x, y0, p.z], 0, -1, 0, uv);
      }
      return bt;
    };

    // the slab, under the floor out to the walls' outer faces (its bottom, never seen from above the floor, left out),
    // and its outer corners for the overview, each with the walls (indices) that end there
    const OUT = joins(-T);
    const rim = [];
    OUT.forEach((j, k) => {
      if (j.bevel) rim.push({ ...j.end, walls: [(k + n - 1) % n] }, { ...j.start, walls: [k] });
      else rim.push({ ...j.mid, walls: [(k + n - 1) % n, k] });
    });
    res.rim = rim;
    add(prism(new Batch(), [...rim].reverse(), -BASE_H, -0.05).build(), res.mats.base, { receive: false });

    // walls: full height, and a low stub shown while the wall is cut away
    const SKIRT = joins(SKIRT_T);
    const CROWN = joins(1.6);
    const holes = openingsByWall(r, outline);
    const pieces = res.ceilingPieces;
    for (const w of walls) {
      const foot = band(w, OUT, -T);
      const full = new THREE.Group();
      const stub = new THREE.Group();
      // a wall with doors or windows (design 2026-11-12) has a hole for each
      const holeList = holes.get(w.id) ?? null;
      // under a sloped ceiling the wall's top and its 廻り縁 follow the ceiling over its inner line (the height at the
      // nearest point of that line, so walls meeting at a corner meet at the same height)
      // (cut also at its ends: past them, round its corners, the top keeps the corner's height)
      const turns = pieces ? [0, ...wallTurns(w, pieces), w.length] : null;
      const topAt = pieces && ((x, z) => {
        const t = clamp((x - w.a.x) * w.ux + (z - w.a.z) * w.uz, 0, w.length);
        return Math.min(Hc, lowestAt(pieces, w.a.x + t * w.ux, w.a.z + t * w.uz));
      });
      const body = pieces ? (holeList ? slopedOpenWallBody(foot, w, topAt, holeList, turns) : slopedPrism(new Batch(), foot, () => 0, topAt, { w, cuts: turns }))
        : holeList ? openWallBody(foot, w, Hc, holeList) : prism(new Batch(), foot, 0, Hc);
      const wallMesh = add(body.build(), res.mats.plaster);
      wallMesh.userData.wallBody = w.id;
      const capMesh = add((pieces ? slopedPrism(new Batch(), foot, () => 0, topAt, { sides: false, top: true, w, cuts: turns })
        : prism(new Batch(), foot, 0, Hc, { sides: false, top: true, w })).build(), res.mats.cap, { receive: false });
      wallMesh.userData.blocker = true;
      capMesh.userData.blocker = true;
      res.blockers.push(wallMesh, capMesh);
      full.add(wallMesh, capMesh);
      stub.add(add(prism(new Batch(), foot, 0, STUB_H).build(), res.mats.plaster),
        add(prism(new Batch(), foot, 0, STUB_H, { sides: false, top: true, w }).build(), res.mats.cap, { receive: false }));
      // baseboard (巾木) and ceiling trim (廻り縁) on the inner face
      const trim = new Batch();
      if (holeList) openTrim(trim, band(w, SKIRT, SKIRT_T), w, 0, SKIRT_H, holeList, { top: true });
      else prism(trim, band(w, SKIRT, SKIRT_T), 0, SKIRT_H, { top: true, w });
      if (pieces) {
        // the 廻り縁 under a sloped top, left out where an opening reaches into it
        const crown = band(w, CROWN, 1.6);
        const crownAt = (poly) => poly && slopedPrism(trim, poly, (x, z) => topAt(x, z) - 3.2, (x, z) => topAt(x, z) - 0.05, { bottom: true, w, cuts: turns });
        let from = -Infinity;
        const reach = (holeList ?? []).filter((c) => c.y1 > Math.min(topAt(...atAlong(w, c.s0)), topAt(...atAlong(w, c.s1))) - 3.2 - 1e-6);
        for (const c of reach) {
          crownAt(clipAlong(crown, w, from, c.s0 - CASING));
          from = c.s1 + CASING;
        }
        crownAt(clipAlong(crown, w, from, Infinity));
      } else if (holeList) openTrim(trim, band(w, CROWN, 1.6), w, Hc - 3.2, Hc - 0.05, holeList, { bottom: true });
      else prism(trim, band(w, CROWN, 1.6), Hc - 3.2, Hc - 0.05, { bottom: true, w });
      const trimMesh = add(trim.build(), res.mats.trim);
      trimMesh.userData.wallTrim = w.id;
      full.add(trimMesh);
      if (holeList) full.add(buildOpeningParts(res, add, w, Hc, holeList));
      stub.visible = false;
      group.add(full, stub);
      // cut away while the camera is less than CUT_MARGIN inside the wall's line, or beyond it
      res.walls.push({ name: w.id, full, stub, cut: false, line: w,
        isCut: (c) => ((c.x / CM - w.a.x) * w.nx + (c.z / CM - w.a.z) * w.nz) * CM < CUT_MARGIN });
    }

    // the sloped parts of the ceiling (never in the way of a tap or a drag)
    if (pieces) {
      const ceiling = add(slopedCeiling(new Batch(), outline, pieces, Hc).build(), res.mats.plaster, { receive: false });
      ceiling.raycast = noRaycast;
      res.ceiling = ceiling;
    }

    buildDrops(res, add, r);

    // soft shadow under the slab, over its bounds: blobCanvas with the slab's outline in place of its rectangle (the
    // same rectangle for a rectangular outline), so that no shadow fills a notch
    const bc = makeCanvas(512, 512);
    const bg = bc.getContext('2d');
    bg.shadowColor = 'rgba(0,0,0,1)';
    bg.shadowBlur = 56;
    bg.shadowOffsetX = 2000;
    bg.fillStyle = '#000';
    bg.beginPath();
    for (const p of rim) bg.lineTo(84 - 2000 + ((p.x - b.x0 + T) / (Wc + 2 * T)) * 344, 84 + ((p.z - b.z0 + T) / (Dc + 2 * T)) * 344);
    bg.fill();
    const blobTex = makeTexture(bc, false);
    res.texs.push(blobTex);
    const blobMat = new THREE.MeshBasicMaterial({ map: blobTex, transparent: true, depthWrite: false, color: 0x000000, opacity: 0.2, toneMapped: false });
    const k = 512 / 344;
    const blobGeo = new THREE.PlaneGeometry((Wc + 2 * T) * CM * k, (Dc + 2 * T) * CM * k);
    const blob = new THREE.Mesh(blobGeo, blobMat);
    blob.raycast = noRaycast;
    res.geos.push(blobGeo);
    blob.rotation.x = -Math.PI / 2;
    blob.position.set(res.cx * CM, -BASE_H * CM - 0.004, res.cz * CM);
    blob.renderOrder = -1;
    group.add(blob);
    res.blob = blob;

    // edit grid: 10 cm minor / 50 cm major lines, aligned to the room origin, inside the outline
    const minor = [];
    const major = [];
    const y = 0.0025;
    const clipped = (list, x0, z0, x1, z1) => {
      for (const [ax, az, bx, bz] of model.clipToOutline(outline, x0, z0, x1, z1)) list.push(ax * CM, y, az * CM, bx * CM, y, bz * CM);
    };
    for (let x = Math.ceil(b.x0 / 10) * 10; x <= b.x1 + 1e-6; x += 10) clipped(Math.round(x) % 50 === 0 ? major : minor, x, b.z0, x, b.z1);
    for (let z = Math.ceil(b.z0 / 10) * 10; z <= b.z1 + 1e-6; z += 10) clipped(Math.round(z) % 50 === 0 ? major : minor, b.x0, z, b.x1, z);
    const grid = new THREE.Group();
    for (const [list, mat] of [[minor, gridMinorMat], [major, gridMajorMat]]) {
      if (!list.length) continue;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(list, 3));
      res.geos.push(g);
      const lines = new THREE.LineSegments(g, mat);
      lines.raycast = noRaycast;
      lines.renderOrder = 1;
      grid.add(lines);
    }
    grid.visible = mode === 'edit';
    group.add(grid);
    res.grid = grid;
    buildSwings(res, holes);
    return res;
  }

  // In a room with an outline: how far (cm) from (x, z) (room cm) along the direction (vx, vz) (a horizontal unit
  // vector, or the horizontal part of one) until `keep` cm inside the nearest wall it moves toward, a wall counting
  // only where that point lies on it or within `ends` cm beyond its ends, and only when (x, z) lies inside its line or
  // at most `behind` cm behind it (in a room that turns in, the line of a wall across the room can pass in front of
  // (x, z): that wall is not in the way); Infinity when none does.
  function toWall(x, z, vx, vz, keep, ends, behind = 0) {
    let c = Infinity;
    for (const { line: w } of roomRes.walls) {
      const nv = w.nx * vx + w.nz * vz;
      if (nv > -1e-6) continue;
      const s = (x - w.a.x) * w.nx + (z - w.a.z) * w.nz;
      if (s < -behind) continue;
      // a point behind the line counts only beside the wall itself, not where the line runs on past its ends
      if (s < 0) {
        const own = (x - w.a.x) * w.ux + (z - w.a.z) * w.uz;
        if (own < -ends || own > w.length + ends) continue;
      }
      const t = (s - keep) / -nv;
      const along = (x + t * vx - w.a.x) * w.ux + (z + t * vz - w.a.z) * w.uz;
      if (along >= -ends && along <= w.length + ends) c = Math.min(c, t);
    }
    return c;
  }

  function fitShadowCamera() {
    const W = (roomRes?.W ?? 360) * CM;
    const D = (roomRes?.D ?? 270) * CM;
    const H = (roomRes?.H ?? 240) * CM;
    const r = Math.hypot(W, D, H) / 2 + 0.3;
    // on the middle of the room's bounds, each light as far off in its own direction
    sun.target.position.set((roomRes?.cx ?? 0) * CM, 0, (roomRes?.cz ?? 0) * CM);
    sun.position.copy(SUN_DIR).multiplyScalar(9).add(sun.target.position);
    fill.target.position.copy(sun.target.position);
    fill.position.copy(FILL_DIR).multiplyScalar(9).add(fill.target.position);
    const c = sun.shadow.camera;
    c.left = -r;
    c.right = r;
    c.top = r;
    c.bottom = -r;
    c.near = 1;
    c.far = 20;
    c.updateProjectionMatrix();
    sun.updateMatrixWorld();
    sun.target.updateMatrixWorld();
    fill.updateMatrixWorld();
    fill.target.updateMatrixWorld();
    shadowDirty = true;
  }

  // --------------------------------------------------------------------------------- furniture
  function pieceMaterials(f) {
    const list = [];
    const cache = new Map();
    const color = new THREE.Color();
    safeColor(color, HEX.test(f.color ?? '') ? f.color : '#c8a27c', '#c8a27c');
    const hsl = {};
    color.getHSL(hsl, THREE.SRGBColorSpace);
    const woody = hsl.s > 0.14 && hsl.l > 0.1 && hsl.l < 0.88;
    const lum = 0.2126 * color.r + 0.7152 * color.g + 0.0722 * color.b;
    const std = (o) => new THREE.MeshStandardMaterial({ roughness: 0.8, metalness: 0, ...o });
    const make = {
      wood: () => std({ color, map: woody ? tex.grain : null, roughness: woody ? 0.68 : 0.5 }),
      front: () => std({ color: color.clone().lerp(WHITE, 0.035), map: woody ? tex.grain : null, roughness: woody ? 0.62 : 0.42 }),
      inner: () => std({ color: color.clone().multiplyScalar(woody ? 0.62 : 0.8), map: woody ? tex.grain : null, roughness: 0.9 }),
      kick: () => std({ color: color.clone().multiplyScalar(0.42), roughness: 0.9 }),
      ply: () => std({ color: new THREE.Color('#e2cca6'), map: tex.grain, roughness: 0.8 }),
      metal: () => std({ color: new THREE.Color(lum < 0.07 ? '#d3cbbd' : '#3a332d'), roughness: 0.36, metalness: 0.5 }),
      plaster: () => std({ color: wallColor(new THREE.Color()), map: tex.plaster, roughness: 0.95 }),
      paper: () => std({ color: new THREE.Color('#f6f0e2'), map: tex.washi, roughness: 0.95 }),
      lacquer: () => std({ color: new THREE.Color('#2b2521'), roughness: 0.4 }),
      pullDark: () => std({ color: new THREE.Color('#1b1815'), roughness: 0.6 }),
      linen: () => std({ color: new THREE.Color('#f4f1ea'), roughness: 0.97 }),
      sheet: () => std({ color: new THREE.Color('#fbfaf6'), roughness: 0.97 }),
      duvet: () => std({ color: new THREE.Color('#8c9cbb'), roughness: 0.96 }),
      // 畳 on furniture (design 2026-11-12 §3.1): the woven face, and the cloth along a mat's long sides (縁)
      tatami: () => std({ color: new THREE.Color('#ffffff'), map: igusaTexture(), roughness: 0.94 }),
      heri: () => std({ color: new THREE.Color('#3b3f35'), roughness: 0.9 }),
      // v2 styles (SPEC §13.5)
      steel: () => std({ color: color.clone().lerp(WHITE, 0.25), roughness: 0.3, metalness: 0.45 }),
      pipe: () => std({ color, roughness: 0.36, metalness: 0.15 }),
      rail: () => std({ color: new THREE.Color('#c9cdd2'), roughness: 0.28, metalness: 0.5 }),
      wire: () => std({ color: new THREE.Color('#b4b8be'), roughness: 0.32, metalness: 0.45 }),
      caster: () => std({ color: new THREE.Color('#2f3034'), roughness: 0.55 }),
      foot: () => std({ color: new THREE.Color('#3b3c40'), roughness: 0.6 }),
      plastic: () => std({ color, roughness: 0.42 }),
      frost: () => std({ color: color.clone().lerp(WHITE, 0.6), roughness: 0.3, transparent: true, opacity: 0.78, depthWrite: false }),
      pull: () => std({ color: color.clone().multiplyScalar(0.82), roughness: 0.45 }),
      skin: () => std({ color, roughness: 0.8 }),
      woven: () => std({ color, map: wovenTexture(), roughness: 0.92 }),
      rim: () => std({ color: color.clone().multiplyScalar(0.7), roughness: 0.75 }),
      // the 宮棚 of a metal bed: wood in a woody colour, else a board that reads as one by the pipes — walnut by a
      // dark frame, off-white otherwise (2026-11-05 §4.9)
      board: () => (woody ? std({ color, map: tex.grain, roughness: 0.68 })
        : lum < 0.2 ? std({ color: new THREE.Color('#6e5341'), map: tex.grain, roughness: 0.66 })
          : std({ color: new THREE.Color('#ebe6dc'), roughness: 0.55 })),
      // a glass door's pane (2026-11-05 §4.3; its mesh casts no shadow) and the dresser's mirror (§4.10)
      glass: () => std({ color: new THREE.Color('#c3d0d6'), roughness: 0.08, transparent: true, opacity: 0.22, depthWrite: false }),
      mirror: () => std({ color: new THREE.Color('#ffffff'), map: mirrorTexture(), roughness: 0.2 }),
      // 家じゅうの収納 (design 2026-11-06 §4.0): a kitchen's worktop, a vanity's counter and basin, the cooktop's glass
      // (and the grill window), the wooden top of a シューズラック (the frame's colour when woody, else walnut by a dark
      // frame, natural oak otherwise)
      counter: () => std({ color: new THREE.Color('#dcd8d0'), roughness: 0.4 }),
      ceramic: () => std({ color: new THREE.Color('#f7f7f4'), roughness: 0.22 }),
      cooktop: () => std({ color: new THREE.Color('#1e1f22'), roughness: 0.18 }),
      topWood: () => std({ color: woody ? color : new THREE.Color(lum < 0.2 ? '#6e5341' : '#c9a77f'), map: tex.grain, roughness: 0.66 }),
      // ハンガーラックの形 (design 2026-11-18 §3): the カバー付きハンガーラック's non-woven cover and its zippers
      fabric: () => std({ color, roughness: 0.97 }),
      zip: () => std({ color: color.clone().multiplyScalar(0.45), roughness: 0.6 }),
    };
    return {
      list,
      woody,
      dark: lum < 0.12,
      get(key) {
        let m = cache.get(key);
        if (!m) {
          m = (make[key] ?? make.wood)();
          m.userData.baseEmissive = 0;
          cache.set(key, m);
          list.push(m);
        }
        return m;
      },
      peek: (key) => cache.get(key) ?? null,
    };
  }

  // Shared, made the first time a basket needs it (disposed with the other textures).
  function wovenTexture() {
    if (!tex.woven) {
      tex.woven = makeTexture(wovenCanvas());
      tex.woven.repeat.set(TILE / 8, TILE / 8); // one weave tile ≈ 8 cm
    }
    return tex.woven;
  }

  // The same for the dresser's mirror (one picture, not tiled).
  function mirrorTexture() {
    tex.mirror ??= makeTexture(mirrorCanvas(), false);
    return tex.mirror;
  }

  // And for the face of a tatami mat on furniture.
  function igusaTexture() {
    if (!tex.igusa) {
      tex.igusa = makeTexture(igusaCanvas());
      tex.igusa.repeat.set(TILE / 12, TILE / 12); // one tile is 12 cm: 8 目
    }
    return tex.igusa;
  }

  function geometryKey(f) {
    return JSON.stringify([f.type, f.width, f.depth, f.height, f.color, f.layout]);
  }

  // opts.thumb: a stand-alone copy for renderThumbnail (no label).
  function buildPiece(f, opts = {}) {
    const W = dimOf(f.width);
    const D = dimOf(f.depth);
    const H = dimOf(f.height);
    const type = f.type in model.PRESETS ? f.type : 'custom';
    // v1 looks (box, closet, bed, the legacy desk grid) keep their code path below; v2 styles go to buildStyled, and
    // so does a bed with a 宮棚 (a parts bed)
    const style = model.styleOf(f);
    const styled = !(style === 'box' || style === 'closet' || (style === 'bed' && !model.isPartsBed(f))
      || (style === 'desk' && !model.isPartsDesk(f)));
    const m = model.frameMetrics({ ...f, type });
    const cells = model.computeCells(f);
    const counter = styled ? null : model.counterLayout(f);     // システムキッチン's counter (null for every older piece)
    const hooks = styled ? 0 : Math.min(4, Math.max(0, Math.floor(Number(model.PRESETS[type]?.hooks) || 0)));  // M11
    const mats = pieceMaterials(f);
    const R = mulberry(hashString(String(f.id)));
    const root = new THREE.Group();
    root.name = `piece:${f.id}`;
    const piece = {
      id: f.id, data: f, type, style, W, D, H, root, mats, key: geometryKey(f), name: '',
      geos: [], cells: new Map(), cellList: [], solidMeshes: [], ghostMeshes: null, ghostPass: false,
      extent: { x0: -W / 2, x1: W / 2, y0: 0, y1: H, z0: -D / 2, z1: D / 2 },
      reach: 0,
      lift: 0, // cm an opened lid rises above the top
      fade: 1, fadeFrom: 1, fadeTarget: 1, fadeT0: 0, ghost: false,
      label: null, labelW: 0, labelH: 0, labelOpacity: 1, labelFrom: 1, labelTarget: 1, labelT0: 0, labelKey: '',
      overlap: false, outline: null, volume: null, contact: null,
      localBox: new THREE.Box3(), worldBox: new THREE.Box3(),
      samples: [], worldSamples: [],
    };
    if (!styled && model.PRESETS[type]?.look === 'bins') piece.tub = { look: 'bins', rails: true };  // おもちゃ収納 (§4.6)
    const bodies = new Map();
    const B = (key) => {
      let b = bodies.get(key);
      if (!b) bodies.set(key, (b = new Batch()));
      return b;
    };
    const rnd = () => R() * TILE;
    const zf = D / 2;
    const zb = -D / 2;
    const zIn = zb + Math.min(Math.max(m.back, BACK_MIN), D / 2);
    const xin0 = -W / 2 + m.side;
    const xin1 = W / 2 - m.side;
    const rule = styled ? null : model.frontRule(f);            // M1–M4 and round 1's glass (null: today's fronts)
    const leaves = rule ? model.doorLeaves(f, cells) : [];
    // 第3弾's fronts on this path (design 2026-11-12 §1, §3.2), each null / [] for every older piece: a スライド式本棚's
    // units, a 折れ戸, the rows whose 引き戸 are glass, the フラップ扉 over several cells
    const sf = styled ? null : model.slideFront(f, cells);
    const fold = styled ? null : model.foldRule(f, cells);
    const glassRows = styled ? [] : model.glassSlideRows(f, cells);
    const tallFlaps = styled ? [] : model.flapRuns(f, cells).filter((r) => r.cells.length > 1);
    const layout = styled ? { frame: [], back: [], plinth: [] } : carcassLayout(rule?.closed ? closedVoidCells(cells) : cells, m, W, H);
    const closet = style === 'closet';
    const bed = style === 'bed';
    const shell = closet ? 'plaster' : 'wood';

    // outer shell
    let contactRects = null;
    if (styled) {
      contactRects = buildStyled({ f, piece, B, rnd, R, W, D, H, m, cells, type, style });
    } else if (bed) {
      const deck = H - m.top;
      const rim = Math.min(H - 2, deck + 6);
      const head = H + 26;
      B('wood').box(-W / 2, 0, zb, xin0, rim, zf, 0, rnd(), rnd());
      B('wood').box(xin1, 0, zb, W / 2, head, zf, 0, rnd(), rnd());
      B('wood').box(xin0, deck, zf - 2.2, xin1, rim, zf, 0, rnd(), rnd());
      B('wood').box(xin0, deck, zb, xin1, rim, zb + 2.2, 0, rnd(), rnd());
      B('inner').box(xin0, deck, zb + 2.2, xin1, deck + 1.2, zf - 2.2);
      piece.extent.y1 = head;
      const soft = (key, x0, y0, z0, x1, y1, z1, r) => {
        if (x1 - x0 < 1 || y1 - y0 < 1 || z1 - z0 < 1) return;
        const g = new RoundedBoxGeometry((x1 - x0) * CM, (y1 - y0) * CM, (z1 - z0) * CM, 3, r * CM);
        B(key).geometry(g, placeM((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, 100, 100, 100));
        g.dispose();
      };
      const mx0 = xin0 + 0.4;
      const mx1 = xin1 - 0.4;
      const top = H;
      const bedTop = deck + 1.2;
      soft('linen', mx0, bedTop, zb + 2.6, mx1, top, zf - 2.6, 3.2);
      const pw = Math.min(58, (D - 12) * 0.62);
      const pl = Math.min(44, (mx1 - mx0) * 0.28);
      soft('sheet', mx1 - pl - 4, top - 1.5, -pw / 2, mx1 - 4, top + 9, pw / 2, 4.5);
      const duvetEnd = mx1 - Math.min(60, (mx1 - mx0) * 0.34);
      soft('duvet', mx0 - 0.8, top - 2.6, zb + 1.6, duvetEnd, top + 4.4, zf - 1.6, 3);
      soft('sheet', duvetEnd - 13, top + 2.6, zb + 2.2, duvetEnd + 0.6, top + 5.4, zf - 2.2, 1.4);
    } else {
      B(shell).box(-W / 2, 0, zb, xin0, H - m.top, zf, 0, rnd(), rnd());
      B(shell).box(xin1, 0, zb, W / 2, H - m.top, zf, 0, rnd(), rnd());
      if (style === 'desk') {
        B('wood').box(-W / 2 - 1.2, H - m.top, zb, W / 2 + 1.2, H, zf + 2.2, 0, rnd(), rnd());
        piece.extent.x0 -= 1.2;
        piece.extent.x1 += 1.2;
        piece.extent.z1 += 2.2;
      } else if (style === 'box' && model.PRESETS[type]?.look === 'tatami' && !counter) {
        addTatamiTop({ B, rnd, piece }, W, D, H, m);            // 畳ユニット: the top is a mat (design 2026-11-12 §3.1)
      } else if (!counter) {                                     // the shipped top board; a counter replaces it
        B(shell).box(-W / 2, H - m.top, zb, W / 2, H, zf, 0, rnd(), rnd());
      }
    }
    if (closet) {
      // 柱 (pillars) and 鴨居 (lintel) facing the front, standing slightly proud; 敷居 sill below
      const fw = m.side + 1.4;
      B('wood').box(-W / 2 - 0.6, 0, zf - 3, -W / 2 + fw, H + 0.3, zf + 0.6, 0, rnd(), rnd());
      B('wood').box(W / 2 - fw, 0, zf - 3, W / 2 + 0.6, H + 0.3, zf + 0.6, 0, rnd(), rnd());
      B('wood').box(-W / 2 + fw, H - m.top - 1.2, zf - 3, W / 2 - fw, H + 0.3, zf + 0.5, 0, rnd(), rnd());
      B('wood').box(xin0, 0, zIn, xin1, m.bottom, zf + 0.3, 0, rnd(), rnd());
      piece.extent.x0 -= 0.6;
      piece.extent.x1 += 0.6;
      piece.extent.y1 = H + 0.3;
      piece.extent.z1 += 0.6;
    }
    // inner frame (shelves, rails, dividers), back panel and plinth; the boards behind a leaf over several cells are
    // set back (§4.1), except round 1's glass case, which keeps its boards
    let frameRects = leaves.length && !rule.round1Glass ? splitForLeaves(layout.frame, leaves, zf) : layout.frame;
    if (frameRects !== layout.frame) piece.setBack = frameRects.filter((r) => r.z1 != null).length;
    // (第3弾: the boards inside a flap over several cells are set back like a leaf's; a スライド式本棚 has the boards of
    // its back shelf in place of the grid's)
    if (tallFlaps.length) {
      frameRects = splitForLeaves(frameRects, tallFlaps, zf);
      piece.setBack = frameRects.filter((r) => r.z1 != null).length;
    }
    if (sf) frameRects = slideBackBoards(sf, cells);
    for (const r of frameRects) {
      // closets: the 中段 boards show a wood edge, the rest of the board is plaster-white
      if (closet) {
        B('wood').box(r.x0, r.y0, zf - 3, r.x1, r.y1, zf + 0.3, 0, rnd(), rnd());
        B('ply').box(r.x0, r.y0, zIn, r.x1, r.y1, zf - 3, 0, rnd(), rnd());
      } else {
        B('wood').box(r.x0, r.y0, zIn, r.x1, r.y1, r.z1 ?? zf, 0, rnd(), rnd());
      }
    }
    for (const r of layout.back) B(closet ? 'ply' : 'inner').box(r.x0, r.y0, zb, r.x1, r.y1, zIn, 0, rnd(), rnd());
    if (rule?.closed) addClosedPanels({ piece, B, rnd, zf }, cells);   // M4, §4.2
    if (!closet && m.bottom > 0.05) {
      const bb = Math.min(1.8, m.bottom);
      for (const run of layout.plinth) {
        B('wood').box(run.x0, m.bottom - bb, zIn, run.x1, m.bottom, zf, 0, rnd(), rnd());
        if (m.bottom - bb > 0.3) B('kick').box(run.x0, 0, zIn, run.x1, m.bottom - bb, zf - (counter ? KICK_IN : 1.2));
      }
    }

    // compartments (v2 styles add theirs per part in buildStyled)
    const ctx = { piece, m, zf, zIn, R, rnd, type, style };
    if (leaves.length) ctx.leaves = leafRuns(leaves);           // the leaf doors (コレクションケース's glass doors among them)
    if (glassRows.length) ctx.glassRows = glassRows;
    if (sf) addSlideFront({ ...ctx, B }, sf, cells);            // its units and its own compartments
    else if (!styled) for (const c of cells) if (c.kind !== 'void') addCompartment(ctx, c);
    if (fold) addFoldDoors({ ...ctx, B }, fold);

    if (counter) addCounterTop({ B, rnd, piece, zf, kickZ: zf - KICK_IN }, counter);   // §4.3 (M5)
    if (hooks) addSideHooks({ B, piece }, W, D, H, hooks);                              // §4.9 (M11)
    for (const [key, batch] of bodies) {
      const geo = batch.build();
      if (!geo) continue;
      piece.geos.push(geo);
      const mesh = new THREE.Mesh(geo, mats.get(key));
      mesh.castShadow = true;
      if (style === 'vanity' && key === 'mirror') mesh.castShadow = false;               // the cabinet's fixed mirrors
      mesh.receiveShadow = true;
      mesh.userData = { fid: f.id, cellId: null, part: 'body' };
      root.add(mesh);
      piece.solidMeshes.push(mesh);
    }

    // soft contact shadow where the piece meets the floor
    const contactGeo = contactRects
      ? contactPatches(contactRects, Math.min(1.5, W / 4, D / 4), 7)
      : contactGeometry(-W / 2, zb, W / 2, zf, Math.min(1.5, W / 4, D / 4), 7);
    piece.geos.push(contactGeo);
    piece.contact = new THREE.Mesh(contactGeo, contactMat);
    piece.contact.position.y = 0.0008;
    piece.contact.renderOrder = -1;
    piece.contact.raycast = noRaycast;
    root.add(piece.contact);

    // framing and occlusion helpers (cm → m, local frame)
    const e = piece.extent;
    e.z1 = Math.max(e.z1, zf + 3); // handles
    piece.localBox.min.set(e.x0 * CM, e.y0 * CM, e.z0 * CM);
    piece.localBox.max.set(e.x1 * CM, e.y1 * CM, e.z1 * CM);
    for (const sx of [-0.4, 0, 0.4]) {
      for (const sy of [0.15, 0.5, 0.85]) piece.samples.push(new THREE.Vector3(sx * W * CM, sy * H * CM, zf * CM));
    }
    piece.samples.push(new THREE.Vector3(0, H * CM, 0));
    piece.worldSamples = piece.samples.map((s) => s.clone());

    if (!opts.thumb) makeLabel(piece, f.name);
    placePiece(piece, f);
    for (const cs of piece.cellList) if (cs.hinge) fitLid(piece, cs);
    return piece;
  }

  // A box's lid opens ~100° (leaning back a little) unless the wall behind the piece is closer than that needs; then
  // it stops between 90° and 100° instead of swinging into the wall. A box standing against the wall (the hinge line
  // closer to it than the lid is thick, or behind it: the lid overhangs the box) opens its lid upright and slides it
  // forward while it opens (hinge.shift cm), so the plate stands just in front of the wall instead of inside it.
  // A box standing in a compartment has that compartment's sides and back as walls too (its front is open), and a lid
  // that would rise into the board above stops lower, its free edge just under that board.
  function fitLid(p, cs) {
    cs.amount = -LID_OPEN;
    if (!cs.hinge) return;
    cs.hinge.shift = 0;
    if (!roomRes) return;
    const r = numOf(p.data.rotation) * DEG;
    const sin = Math.sin(r);
    const cos = Math.cos(r);
    const bx = -sin; // the piece's back, in room coordinates
    const bz = -cos;
    const home = p.cellId ? p.support : null;
    const cell = home?.cells.get(p.cellId)?.cell;
    const space = cell ? model.cellSpace(home.data, cell) : null;
    const rs = home ? numOf(home.data.rotation) * DEG : 0;
    const lbx = bx * Math.cos(rs) - bz * Math.sin(rs); // the piece's back, in the support's frame
    const lbz = bx * Math.sin(rs) + bz * Math.cos(rs);
    let c = Infinity; // cm from the hinge line to the wall behind it
    for (const x of [cs.hinge.x0, cs.hinge.x1]) {
      const hx = p.root.position.x / CM + x * cos + cs.hinge.z * sin;
      const hz = p.root.position.z / CM - x * sin + cs.hinge.z * cos;
      // in a room with an outline, the nearest of its walls behind the hinge line (one up to 2 cm behind a wall, as for
      // a box flush against it, gives c < 0 there too)
      if (roomRes.outline) c = Math.min(c, toWall(hx, hz, bx, bz, 0, 2, 2));
      else {
        if (bx > 1e-6) c = Math.min(c, (roomRes.W / 2 - hx) / bx);
        if (bx < -1e-6) c = Math.min(c, (-roomRes.W / 2 - hx) / bx);
        if (bz > 1e-6) c = Math.min(c, (roomRes.D / 2 - hz) / bz);
        if (bz < -1e-6) c = Math.min(c, (-roomRes.D / 2 - hz) / bz);
      }
      if (!space) continue;
      const dx = hx - home.root.position.x / CM;
      const dz = hz - home.root.position.z / CM;
      const lx = dx * Math.cos(rs) - dz * Math.sin(rs);
      const lz = dx * Math.sin(rs) + dz * Math.cos(rs);
      if (lbx > 1e-6) c = Math.min(c, (space.x1 - lx) / lbx);
      if (lbx < -1e-6) c = Math.min(c, (space.x0 - lx) / lbx);
      if (lbz < -1e-6) c = Math.min(c, (space.z0 - lz) / lbz);
    }
    // and any corner of the outline behind the box between the lid's ends: one standing into the room (an L's inner
    // corner) can lie closer than the walls behind those ends
    if (roomRes.outline) {
      for (const q of roomRes.outline) {
        const dx = q.x - p.root.position.x / CM;
        const dz = q.z - p.root.position.z / CM;
        const lx = dx * cos - dz * sin; // in the piece's frame
        const lz = dx * sin + dz * cos;
        if (lx > cs.hinge.x0 + 0.05 && lx < cs.hinge.x1 - 0.05 && lz < -p.D / 2) c = Math.min(c, cs.hinge.z - lz);
      }
    }
    // past 90° the lid's free edge and its thickness lean back: len·sin φ + t·cos φ must stay within c
    const len = cs.lift;
    const t = cs.hinge.t;
    const room = c - 0.3;
    const k = Math.hypot(len, t);
    // under a compartment's ceiling the free edge (len·sin φ + t·cos φ above the hinge line) stays below it
    const head = space ? space.height - cs.mover.position.y / CM - 0.5 : Infinity;
    if (head < k) {
      cs.amount = -(head <= t ? 0 : clamp(Math.asin(head / k) - Math.atan2(t, len), 0, LID_OPEN));
      return;
    }
    if (len * Math.sin(LID_OPEN - 90 * DEG) + t * Math.cos(LID_OPEN - 90 * DEG) <= room) return;
    const phi = room <= t ? 0 : Math.asin(clamp(room / k, -1, 1)) - Math.atan2(t, len);
    cs.amount = -(90 * DEG + clamp(phi, 0, LID_OPEN - 90 * DEG));
    // upright, the plate takes t cm behind the hinge line (a box pushed into the wall by odd data keeps its lid on it)
    cs.hinge.shift = clamp(t - room, 0, len / 4);
  }

  // A front that several cells open together (the 跳ね上げ deck, a tall glass door; design 2026-11-05 §4.1). A grouped
  // cell keeps its own open state (t/target), taps, glow, volume and framing; its `mover` is the group's, which
  // applyCell drives by the largest eased t of the group's cells (`apply(k)` poses it for k 0…1), so the front stays
  // open while any of them is open. A cell that opens while a sibling is open starts where the front is
  // (applyOpenTargets), so moving the selection between them never closes it in between.
  function makeGroup(mover, apply) {
    return { mover, apply, cells: [] };
  }

  function joinGroup(cs, group) {
    cs.group = group;
    cs.mover = group.mover;
    group.cells.push(cs);
  }

  // Compartment state for one storage cell; the kind's builder adds its parts, front, glow and volume.
  // ctx.zFace (v2 styles) is the cm where the compartment's front ends, used for framing (inView).
  function addCompartment(ctx, c) {
    const root = ctx.piece.root;
    const cs = {
      id: c.id, kind: c.kind, cell: c, pieceId: ctx.piece.id, mover: null, amount: 0,
      t: 0, from: 0, target: 0, t0: 0, hit: null, front: new THREE.Vector3(), frontParent: root,
      glowParent: root, glowPos: new THREE.Vector3(), glowW: c.x1 - c.x0 + 1.2, glowH: c.y1 - c.y0 + 1.2,
      volumeParent: root, volumeBox: null,
      zFace: ctx.zFace ?? null, reach: 0, lift: 0, keepHit: false,
    };
    const tub = ctx.tub ?? ctx.piece.tub ?? null;            // a drawer without a front board (§4.6)
    if (c.kind === 'drawer') (tub ? buildTubDrawer(ctx, cs, tub) : buildDrawer(ctx, cs));
    else if (c.kind === 'door') buildDoor(ctx, cs);
    else if (c.kind === 'slide') buildSlide(ctx, cs);
    else if (c.kind === 'hang') (ctx.hangAlongZ ? buildHangZ : buildHang)(ctx, cs);
    else if (c.kind === 'lid') buildLid(ctx, cs);
    else if (c.kind === 'tray') buildTray(ctx, cs);
    else if (c.kind === 'flap') buildFlap(ctx, cs);
    else if (ctx.side) buildSideShelf(ctx, cs);
    else buildShelf(ctx, cs);
    if (tub?.rails && (c.kind === 'drawer' || c.kind === 'shelf')) addBinRails(ctx, cs);
    addHitPlane(ctx, cs);
    ctx.piece.cells.set(c.id, cs);
    ctx.piece.cellList.push(cs);
    return cs;
  }

  // Meshes for a mover's batches (drawer/door/sliding panel); parts tagged for picking.
  function flushMover(ctx, cs, batches, parent, parts) {
    for (const [key, batch] of batches) {
      const geo = batch.build();
      if (!geo) continue;
      ctx.piece.geos.push(geo);
      const mesh = new THREE.Mesh(geo, ctx.piece.mats.get(key));
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.userData = { fid: cs.pieceId, cellId: cs.id, part: parts[key] ?? 'front', cs };
      parent.add(mesh);
      ctx.piece.solidMeshes.push(mesh);
    }
  }

  // The same for meshes that are the piece's own (cellId null: a tap on one selects the piece, which closes what is
  // open), in a mover of their own: the panels of a 折れ戸, a スライド式本棚's moving unit. Returns the meshes.
  function flushBody(piece, batches, parent) {
    const out = [];
    for (const [key, batch] of batches) {
      const geo = batch.build();
      if (!geo) continue;
      piece.geos.push(geo);
      const mesh = new THREE.Mesh(geo, piece.mats.get(key));
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.userData = { fid: piece.id, cellId: null, part: 'body' };
      parent.add(mesh);
      piece.solidMeshes.push(mesh);
      out.push(mesh);
    }
    return out;
  }

  function batchMap() {
    const map = new Map();
    const get = (key) => {
      let b = map.get(key);
      if (!b) map.set(key, (b = new Batch()));
      return b;
    };
    return { map, get };
  }

  function addBarHandle(batch, cx, cy, zFront, len, vertical) {
    const r = 0.5;
    const so = 2.1;
    const post = 0.36;
    batch.geometry(unitCyl, vertical
      ? placeM(cx, cy, zFront + so, r, len, r)
      : placeM(cx, cy, zFront + so, r, len, r, 0, 0, Math.PI / 2));
    const off = len / 2 - Math.min(1.4, len * 0.12);
    for (const s of [-1, 1]) {
      const px = vertical ? cx : cx + s * off;
      const py = vertical ? cy + s * off : cy;
      batch.geometry(unitCyl, placeM(px, py, zFront + so / 2, post, so, post, Math.PI / 2, 0, 0));
    }
  }

  // ctx.look 'case': a plastic drawer — thin frosted front, a small pull at its top edge, a plastic box.
  function buildDrawer(ctx, cs) {
    const { piece, zf, rnd } = ctx;
    const c = cs.cell;
    const plastic = ctx.look === 'case';
    const mover = new THREE.Group();
    piece.root.add(mover);
    cs.mover = mover;
    const b = batchMap();
    const x0 = c.x0 + GAP;
    const x1 = c.x1 - GAP;
    const y0 = c.y0 + GAP;
    const y1 = c.y1 - GAP;
    const ft = plastic ? clamp(c.depth * 0.02, 0.5, 0.8) : clamp(c.depth * 0.05, 1.2, 1.9);
    const zFront = zf + PROUD;
    b.get(plastic ? 'frost' : 'front').box(x0, y0, zFront - ft, x1, y1, zFront, 0, rnd(), rnd());
    const bd = Math.max(2, c.depth - ft - 1.2);
    const bh = Math.max(2, (y1 - y0) * 0.78 - 1);
    const t = 1.1;
    const bx0 = c.x0 + 0.7;
    const bx1 = c.x1 - 0.7;
    const by0 = c.y0 + 0.6;
    const by1 = by0 + bh;
    const bz1 = zFront - ft;
    const bz0 = bz1 - bd;
    b.get(plastic ? 'plastic' : 'ply')
      .box(bx0, by0, bz0, bx0 + t, by1, bz1)
      .box(bx1 - t, by0, bz0, bx1, by1, bz1)
      .box(bx0 + t, by0, bz0, bx1 - t, by1, bz0 + t)
      .box(bx0 + t, by0, bz0 + t, bx1 - t, by0 + 0.8, bz1);
    if (plastic) {
      // finger pull: a short lip along the top edge of the front
      const pw = clamp((x1 - x0) * 0.32, 3, 9);
      const cx = (x0 + x1) / 2;
      b.get('pull').box(cx - pw / 2, y1 - Math.min(1.6, (y1 - y0) * 0.2), zFront, cx + pw / 2, y1 - 0.25, zFront + 0.9);
    } else {
      addBarHandle(b.get('metal'), (x0 + x1) / 2, (y0 + y1) / 2, zFront, clamp((x1 - x0) * 0.36, 6, 16), false);
    }
    flushMover(ctx, cs, b.map, mover, { front: 'front', metal: 'front', ply: 'box', plastic: 'box' });
    cs.amount = Math.min(c.depth * DRAWER_OPEN, bd);
    cs.front.set(((c.x0 + c.x1) / 2) * CM, ((c.y0 + c.y1) / 2) * CM, zFront * CM);
    cs.frontParent = mover;
    cs.glowParent = mover;
    cs.glowPos.set(((c.x0 + c.x1) / 2) * CM, ((c.y0 + c.y1) / 2) * CM, (zFront + 0.08) * CM);
    cs.volumeParent = mover;
    cs.volumeBox = [bx0 + t + 0.3, by0 + 0.9, bz0 + t + 0.3, bx1 - t - 0.3, by1 - 0.4, bz1 - 0.3];
    piece.reach = Math.max(piece.reach, cs.amount);
  }

  function buildDoor(ctx, cs) {
    const run = ctx.leaves?.get(cs.id);
    if (run) {
      buildLeafDoor(ctx, cs, run);
      return;
    }
    const { piece, zf, zIn, rnd } = ctx;
    const c = cs.cell;
    const hingeLeft = ctx.hingeLeft ? ctx.hingeLeft(c) : (c.x0 + c.x1) / 2 <= 0.5;
    const x0 = c.x0 + GAP;
    const x1 = c.x1 - GAP;
    const y0 = c.y0 + GAP;
    const y1 = c.y1 - GAP;
    const w = x1 - x0;
    const ft = 1.8;
    const zFront = zf + PROUD;
    const mover = new THREE.Group();
    mover.position.set((hingeLeft ? x0 : x1) * CM, 0, zFront * CM);
    piece.root.add(mover);
    cs.mover = mover;
    const lx0 = hingeLeft ? 0 : -w;
    const lx1 = hingeLeft ? w : 0;
    const b = batchMap();
    b.get('front').box(lx0, y0, -ft, lx1, y1, 0, 0, rnd(), rnd());
    const hx = hingeLeft ? w - 3.4 : -w + 3.4;
    addBarHandle(b.get('metal'), hx, (y0 + y1) / 2, 0, clamp((y1 - y0) * 0.2, 8, 22), true);
    flushMover(ctx, cs, b.map, mover, { front: 'front', metal: 'front' });
    cs.amount = hingeLeft ? -DOOR_OPEN : DOOR_OPEN;
    cs.front.set(((c.x0 + c.x1) / 2) * CM, ((c.y0 + c.y1) / 2) * CM, zf * CM);
    cs.glowParent = mover;
    cs.glowPos.set(((lx0 + lx1) / 2) * CM, ((y0 + y1) / 2) * CM, 0.08 * CM);
    cs.volumeBox = [c.x0 + 0.6, c.y0 + 0.6, zIn + 0.4, c.x1 - 0.6, c.y1 - 0.6, zf - 0.5];
    addInsidePlane(ctx, cs, zIn + 0.3);
    piece.reach = Math.max(piece.reach, w * 0.98);
  }

  // The door of a leaf (design 2026-11-06 §4.1; round 1's glass door generalised): one door over the leaf's cells, hinged
  // as the model says. The leaf's first cell to be built (its top cell, computeCells order) makes the mover, the group
  // (makeGroup) and the meshes; every cell of the leaf joins the group, so the door opens for any of them, and each keeps
  // its own front, hit plane (on the door plane), glow (on the door, at its row), volume and inside plane. Faces: 'glass'
  // (round 1's frame round a pane, a small knob), 'wood' (a board, a bar handle at the leaf's knob height), 'mirror' (the
  // wooden door with a mirror on its face) and, on a mirror cabinet (leaf.full), a full mirror with a finger pull.
  function buildLeafDoor(ctx, cs, run) {
    const { piece, zf, zIn, rnd } = ctx;
    const c = cs.cell;
    const L = run.leaf;
    const hingeLeft = L.hinge === 'left';
    const x0 = L.x0 + GAP;
    const x1 = L.x1 - GAP;
    const y0 = L.y0 + GAP;
    const y1 = L.y1 - GAP;
    const w = x1 - x0;
    const lx0 = hingeLeft ? 0 : -w;
    const lx1 = hingeLeft ? w : 0;
    const amount = hingeLeft ? -DOOR_OPEN : DOOR_OPEN;
    if (!run.group) {
      const ft = 1.8;
      const mover = new THREE.Group();
      mover.position.set((hingeLeft ? x0 : x1) * CM, 0, (zf + PROUD) * CM);
      piece.root.add(mover);
      run.group = makeGroup(mover, (k) => {
        mover.rotation.y = k * amount;
      });
      const b = batchMap();
      let grip; // a point inside the knob, handle or pull (mover cm): debugFronts reports it, tests tap it (§4.13)
      if (L.face === 'glass') {
        // round 1's glass door, statement for statement (2026-11-05 §4.3); `grip` draws nothing
        const sw = clamp(w * 0.08, 2.2, 3.2); // stiles and rails
        b.get('front')
          .box(lx0, y0, -ft, lx0 + sw, y1, 0, 0, rnd(), rnd())
          .box(lx1 - sw, y0, -ft, lx1, y1, 0, 0, rnd(), rnd())
          .box(lx0 + sw, y1 - sw, -ft, lx1 - sw, y1, 0, 0, rnd(), rnd())
          .box(lx0 + sw, y0, -ft, lx1 - sw, y0 + sw, 0, 0, rnd(), rnd());
        // the pane's edges sit in the frame
        b.get('glass').box(lx0 + sw - 0.4, y0 + sw - 0.4, -ft / 2 - 0.2, lx1 - sw + 0.4, y1 - sw + 0.4, -ft / 2 + 0.2);
        const kx = hingeLeft ? lx1 - sw / 2 : lx0 + sw / 2;
        const ky = (y0 + y1) / 2;
        b.get('metal')
          .geometry(unitCyl, placeM(kx, ky, 0.7, 0.35, 1.4, 0.35, Math.PI / 2, 0, 0))
          .geometry(unitSphere, placeM(kx, ky, 1.6, 0.9, 0.9, 0.7));
        grip = [kx, ky, 2.2]; // the knob's sphere spans z 0.9…2.3
      } else {
        b.get('front').box(lx0, y0, -ft, lx1, y1, 0, 0, rnd(), rnd());
        const len = clamp((y1 - y0) * 0.2, 8, 22); // = the model's handle length (it measures the cell, 0.5 more)
        if (L.full) {
          // a mirror cabinet's door: the mirror over the whole board (0.4 in), a finger pull on the free edge at the knob
          b.get('mirror').geometry(unitPlane, placeM((lx0 + lx1) / 2, (y0 + y1) / 2, 0.05, w - 0.8, y1 - y0 - 0.8, 1));
          const px1 = hingeLeft ? lx1 - 0.6 : lx0 + 1.4;
          b.get('pullDark').box(px1 - 0.8, L.knob - len / 2, 0, px1, L.knob + len / 2, 0.35);
          grip = [px1 - 0.4, L.knob, 0.3];
        } else {
          const hx = hingeLeft ? w - 3.4 : -w + 3.4; // today's door handle, at the leaf's handle height
          addBarHandle(b.get('metal'), hx, L.knob, 0, len, true);
          grip = [hx, L.knob, 2.5]; // the bar (r 0.5) is centred 2.1 in front of the door
          if (L.face === 'mirror') {
            // inset 3 cm from the hinge side, the top and the bottom, 6.5 cm from the free side (the handle's strip)
            const mx0 = hingeLeft ? lx0 + 3 : lx0 + 6.5;
            const mx1 = hingeLeft ? lx1 - 6.5 : lx1 - 3;
            b.get('mirror').geometry(unitPlane, placeM((mx0 + mx1) / 2, (y0 + y1) / 2, 0.05, mx1 - mx0, y1 - y0 - 6, 1));
          }
        }
      }
      flushMover(ctx, cs, b.map, mover, {});
      // a pane or a mirror casts no shadow (light into the case; no acne from a plane 0.05 off the board)
      for (const o of mover.children) {
        if (o.material === piece.mats.peek('glass') || o.material === piece.mats.peek('mirror')) o.castShadow = false;
      }
      piece.reach = Math.max(piece.reach, w * 0.98);
      (piece.leafDoors ??= []).push({ key: L.key, cells: L.cells, face: L.face, full: !!L.full, hinge: L.hinge, mover, grip });
    }
    joinGroup(cs, run.group);
    cs.amount = amount;
    cs.front.set(((c.x0 + c.x1) / 2) * CM, ((c.y0 + c.y1) / 2) * CM, zf * CM);
    cs.glowParent = cs.mover;
    cs.glowPos.set(((lx0 + lx1) / 2) * CM, ((c.y0 + c.y1) / 2) * CM, 0.08 * CM);
    cs.volumeBox = [c.x0 + 0.6, c.y0 + 0.6, zIn + 0.4, c.x1 - 0.6, c.y1 - 0.6, zf - 0.5];
    addInsidePlane(ctx, cs, zIn + 0.3);
  }

  // フラップ扉 (kind flap, design 2026-11-12 §3.2, N1): one panel per run of model.flapRuns, hinged on its bottom edge at
  // the front and dropping forward by FLAP_OPEN, a bar handle near its top edge. Built like a leaf door: the run's first
  // cell (its top cell) makes the mover, the group and the meshes; every cell of the run joins the group and keeps its
  // own front, hit plane, glow (on the panel, at its row), volume and inside planes (its back and, without a bin, its
  // floor). A run of one cell is a group of one, so applyCell needs no kind of its own. A stored flap is drawn in every
  // style (the runs are per part).
  // A `tilt` run (the 下駄箱's) opens FLAP_TILT and carries a bin for the shoes on the panel's back: a floor, a low back
  // wall and wedge sides (part 'box': a tap into it keeps the compartment selected) with the volume riding in it. The
  // bin is as deep as the compartment lets its back wall rise; a tilt run over several cells has none (a board is in
  // its way).
  // The angle is cut where the handle of a bottom row's flap would dip under its part's floor (a flap 0.25 cm above
  // the floor, a low one in a desk's 上棚); the panel itself never goes below its hinge line.
  function buildFlap(ctx, cs) {
    const { piece, zf, zIn, rnd, m } = ctx;
    const c = cs.cell;
    if (!piece.flaps) {
      piece.flaps = new Map();
      const all = model.computeCells(piece.data);
      for (const run of model.flapRuns(piece.data, all)) {
        const entry = { run, group: null, low: all.find((q) => q.id === run.cells[run.cells.length - 1]) ?? null };
        for (const id of run.cells) piece.flaps.set(id, entry);
      }
    }
    // (a cell the model lists in no run would be a flap of its own)
    const F = piece.flaps.get(c.id)
      ?? { run: { key: `flap:${c.id}`, cells: [c.id], x0: c.x0, x1: c.x1, y0: c.y0, y1: c.y1, tilt: false }, group: null, low: c };
    const L = F.run;
    const x0 = L.x0 + GAP;
    const x1 = L.x1 - GAP;
    const y0 = L.y0 + GAP;
    const h = L.y1 - GAP - y0;
    const ft = 1.8;
    const zFront = zf + PROUD;
    const cx = (x0 + x1) / 2;
    if (!F.group) {
      const low = F.low ?? c;
      const hy = h - Math.min(3.2, h * 0.25);       // the handle's height on the panel
      const out = 2.6;                              // … and how far its bar stands out (addBarHandle)
      const floor = low.row === low.rowCount - 1 ? low.y0 - m.bottom + 0.3 : -Infinity;
      // open by θ the bar's outer edge is at y0 + hy·cos θ − out·sin θ: the lowest point of the flap
      const cut = Math.acos(clamp((floor - y0) / Math.hypot(hy, out), -1, 1)) - Math.atan2(out, hy);
      const amount = clamp(cut, 0, L.tilt ? FLAP_TILT : FLAP_OPEN);
      const mover = new THREE.Group();
      mover.position.set(0, y0 * CM, zFront * CM);
      piece.root.add(mover);
      F.group = makeGroup(mover, (k) => {
        mover.rotation.x = k * amount;
      });
      const b = batchMap();
      b.get('front').box(x0, 0, -ft, x1, h, 0, 0, rnd(), rnd());
      // (no wider than the panel: the flaps of a small 下駄箱 stand side by side)
      addBarHandle(b.get('metal'), cx, hy, 0, Math.min(clamp((x1 - x0) * 0.3, 6, 16), Math.max(1, x1 - x0 - 1)), false);
      flushMover(ctx, cs, b.map, mover, { front: 'front', metal: 'front' });
      F.bin = null;
      if (L.tilt && L.cells.length === 1 && x1 - x0 >= 8) {
        // the bin (mover cm: y up the panel from the hinge, z behind its face): open by θ its back wall's top stands
        // hb·cos θ + d·sin θ above the hinge line, which has to stay under the compartment's top
        const t = 0.7;
        const hb = clamp(h * 0.3, 2, 12);
        const hs = Math.max(hb, h * 0.62);          // the sides' height at the panel
        const sin = Math.sin(amount);
        const room = sin > 1e-3 ? (h - 0.8 - hb * Math.cos(amount)) / sin : Infinity;
        const d = Math.min(zf - zIn - 3, room);
        if (d >= ft + 4) {
          const bx0 = x0 + 0.5;
          const bx1 = x1 - 0.5;
          const bin = batchMap();
          const w = bin.get('ply');
          w.box(bx0, 0.3, -d, bx1, 0.3 + t, -ft)                    // floor
            .box(bx0, 0.3 + t, -d, bx1, hb, -d + t);                // back wall
          const uv = (x, y, z) => [z, y];
          const run = d - t - ft;                                   // the sides' slanted edge runs this far forward
          const n = Math.hypot(run, hs - hb);
          for (const [xa, xb] of [[bx0, bx0 + t], [bx1 - t, bx1]]) {
            w.quad([xa, 0.3 + t, -d + t], [xa, 0.3 + t, -ft], [xa, hs, -ft], [xa, hb, -d + t], -1, 0, 0, uv)
              .quad([xb, 0.3 + t, -ft], [xb, 0.3 + t, -d + t], [xb, hb, -d + t], [xb, hs, -ft], 1, 0, 0, uv)
              .quad([xb, hb, -d + t], [xa, hb, -d + t], [xa, hs, -ft], [xb, hs, -ft], 0, run / n, -(hs - hb) / n, uv);
          }
          flushMover(ctx, cs, bin.map, mover, { ply: 'box' });
          F.bin = [bx0 + t + 0.3, 0.5 + t, -d + t + 0.3, bx1 - t - 0.3, (hb + hs) / 2, -ft - 0.3];
        }
      }
      F.amount = amount;
      F.reach = h * Math.sin(amount) + out;
      piece.reach = Math.max(piece.reach, F.reach);
      (piece.flapDoors ??= []).push({ key: L.key, cells: L.cells, tilt: !!L.tilt, bin: F.bin, amount, mover, grip: [cx, hy, 2.5] });
    }
    joinGroup(cs, F.group);
    cs.amount = F.amount;
    cs.reach = F.reach;
    cs.front.set(((c.x0 + c.x1) / 2) * CM, ((c.y0 + c.y1) / 2) * CM, zf * CM);
    cs.glowParent = cs.mover;
    cs.glowPos.set(cx * CM, ((c.y0 + c.y1) / 2 - y0) * CM, 0.08 * CM);
    if (F.bin) {
      cs.volumeParent = cs.mover;
      cs.volumeBox = F.bin;
    } else {
      cs.volumeBox = [c.x0 + 0.6, c.y0 + 0.6, zIn + 0.4, c.x1 - 0.6, c.y1 - 0.6, zf - 0.5];
      // the dropped flap shows the compartment from above: a tap on its floor keeps it selected, as one on its back
      addTopPlane(ctx, cs, c.y0 + 0.15, zIn, zf - 0.5);
    }
    addInsidePlane(ctx, cs, zIn + 0.3);
  }

  // The fixed front panels of a piece's 「なし」 cells (M4 on the box path; the mirror cabinet's fixed mirrors, §4.4): a
  // drawer front's thickness, flush with the drawers beside it, no handle. Body meshes (cellId null): no compartment,
  // hit plane, glow or volume; a tap on one selects the piece and opens nothing.
  function addClosedPanels(env, cells) {
    const { piece, B, rnd, zf } = env;
    for (const c of cells) {
      if (c.kind !== 'void') continue;
      const ft = clamp(c.depth * 0.05, 1.2, 1.9);
      B('front').box(c.x0 + GAP, c.y0 + GAP, zf + PROUD - ft, c.x1 - GAP, c.y1 - GAP, zf + PROUD, 0, rnd(), rnd());
      (piece.closed ??= []).push({ id: c.id, x: (c.x0 + c.x1) / 2, y: (c.y0 + c.y1) / 2, z: zf + PROUD });
    }
  }

  function buildSlide(ctx, cs) {
    const { piece, zf, zIn, style, rnd } = ctx;
    const c = cs.cell;
    const fusuma = style === 'closet';
    const glass = !fusuma && !!ctx.glassRows?.includes(c.row);   // ガラスの引き戸 (design 2026-11-12 §3.2, N5)
    const w = c.x1 - c.x0;
    const ov = Math.min(3, w * 0.06);
    const pw = (w + ov) / 2;
    const pt = fusuma ? 2 : 1.6;
    const zF1 = zf;
    const zF0 = zf - pt;
    const zB1 = zf - pt - 0.4;
    const zB0 = zB1 - pt;
    const still = batchMap();
    const moving = batchMap();
    const inset = clamp(pw * 0.09, 4, 8);
    const panel = (b, px0, px1, pz0, pz1, pullX) => {
      const py = (c.y0 + c.y1) / 2;
      if (fusuma) {
        const fw = clamp(Math.min(px1 - px0, c.y1 - c.y0) * 0.035, 1.1, 1.9);
        b.get('lacquer')
          .box(px0, c.y1 - fw, pz0, px1, c.y1, pz1 + 0.15)
          .box(px0, c.y0, pz0, px1, c.y0 + fw, pz1 + 0.15)
          .box(px0, c.y0 + fw, pz0, px0 + fw, c.y1 - fw, pz1 + 0.15)
          .box(px1 - fw, c.y0 + fw, pz0, px1, c.y1 - fw, pz1 + 0.15);
        b.get('paper').box(px0 + fw, c.y0 + fw, pz0 + 0.3, px1 - fw, c.y1 - fw, pz1, 0, rnd(), rnd());
        const r = clamp((c.y1 - c.y0) * 0.055, 1.5, 2.5);
        b.get('metal').geometry(unitCyl, placeM(pullX, py, pz1 + 0.12, r, 0.26, r, Math.PI / 2, 0, 0));
        b.get('pullDark').geometry(unitCyl, placeM(pullX, py, pz1 + 0.2, r * 0.66, 0.22, r * 0.66, Math.PI / 2, 0, 0));
      } else if (glass) {
        glassPanel(b, c, px0, px1, pz0, pz1, pullX < (px0 + px1) / 2, rnd);
      } else {
        b.get('front').box(px0, c.y0 + GAP, pz0, px1, c.y1 - GAP, pz1, 0, rnd(), rnd());
        const sh = clamp((c.y1 - c.y0) * 0.22, 4, 12);
        b.get('pullDark').box(pullX - 0.6, py - sh / 2, pz1 - 0.05, pullX + 0.6, py + sh / 2, pz1 + 0.08);
      }
    };
    panel(still, c.x0, c.x0 + pw, zB0, zB1, c.x0 + inset);
    panel(moving, c.x1 - pw, c.x1, zF0, zF1, c.x1 - inset);
    const stillGroup = new THREE.Group();
    const mover = new THREE.Group();
    piece.root.add(stillGroup, mover);
    flushMover(ctx, cs, still.map, stillGroup, {});
    flushMover(ctx, cs, moving.map, mover, {});
    // either panel can slide; which one is decided when the compartment opens (see pickSlidePanel)
    cs.slide = { back: stillGroup, front: mover, dist: pw - ov };
    cs.mover = mover;
    if (glass) addGlassShelves(ctx, cs, zB0);
    cs.amount = -(pw - ov);
    cs.front.set(((c.x0 + c.x1) / 2) * CM, ((c.y0 + c.y1) / 2) * CM, zf * CM);
    cs.glowPos.set(((c.x0 + c.x1) / 2) * CM, ((c.y0 + c.y1) / 2) * CM, (zf + 0.24) * CM);
    cs.volumeBox = [c.x0 + 0.6, c.y0 + 0.6, zIn + 0.4, c.x1 - 0.6, c.y1 - 0.6, zB0 - 0.4];
    addInsidePlane(ctx, cs, zIn + 0.3);
  }

  // A sliding panel with a pane (ガラスの引き戸, design 2026-11-12 §3.2: 食器棚（引き戸）'s top row): a wooden frame round
  // the glass doors' pane, the pull a dark slot on the outer stile (pullLeft: the left one).
  function glassPanel(b, c, px0, px1, pz0, pz1, pullLeft, rnd) {
    const y0 = c.y0 + GAP;
    const y1 = c.y1 - GAP;
    const sw = clamp(Math.min(px1 - px0, y1 - y0) * 0.08, 2.2, 3.2);   // stiles and rails
    b.get('front')
      .box(px0, y0, pz0, px0 + sw, y1, pz1, 0, rnd(), rnd())
      .box(px1 - sw, y0, pz0, px1, y1, pz1, 0, rnd(), rnd())
      .box(px0 + sw, y1 - sw, pz0, px1 - sw, y1, pz1, 0, rnd(), rnd())
      .box(px0 + sw, y0, pz0, px1 - sw, y0 + sw, pz1, 0, rnd(), rnd());
    const zm = (pz0 + pz1) / 2;
    b.get('glass').box(px0 + sw - 0.4, y0 + sw - 0.4, zm - 0.2, px1 - sw + 0.4, y1 - sw + 0.4, zm + 0.2);
    const px = pullLeft ? px0 + sw / 2 : px1 - sw / 2;
    const py = (y0 + y1) / 2;
    const sh = clamp((y1 - y0) * 0.22, 4, 12);
    b.get('pullDark').box(px - 0.5, py - sh / 2, pz1 - 0.05, px + 0.5, py + sh / 2, pz1 + 0.08);
  }

  // Behind glass sliding panels: the panes cast no shadow (light into the case, as a glass door's), and the compartment
  // shows fixed shelf boards about every 28 cm (model.glassBoardsIn; part 'inside': a tap on one keeps the compartment
  // selected). The compartment stays one cell; a box standing in it stays under the lowest board (model.cellSpace).
  function addGlassShelves(ctx, cs, zPanels) {
    const { piece, zIn, rnd } = ctx;
    const c = cs.cell;
    const pane = piece.mats.peek('glass');
    for (const g of [cs.slide.back, cs.slide.front]) for (const o of g.children) if (o.material === pane) o.castShadow = false;
    const boards = model.glassBoardsIn(c);
    const z1 = zPanels - 1.2;
    if (!boards.length || z1 - zIn < 4) return;
    const b = batchMap();
    for (const bd of boards) b.get('wood').box(c.x0, bd.y0, zIn, c.x1, bd.y1, z1, 0, rnd(), rnd());
    flushMover(ctx, cs, b.map, piece.root, { wood: 'inside' });
    cs.glassBoards = boards.length;
  }

  // The boards of a スライド式本棚's back shelf (frame rects with z1, as splitForLeaves makes them): one per row line,
  // across the whole inner width, ending 0.4 cm behind sf.zSplit, where the front units' backs stand.
  function slideBackBoards(sf, cells) {
    const col = sf.back.cells.map((id) => cells.find((c) => c.id === id)).filter(Boolean);   // top → bottom
    const out = [];
    for (let i = 0; i + 1 < col.length; i++) {
      out.push({ x0: sf.back.x0, x1: sf.back.x1, y0: col[i + 1].y1, y1: col[i].y0, z1: sf.zSplit - 0.4 });
    }
    return out;
  }

  // スライド式本棚 (look slidefront while model.slideFront holds; design 2026-11-12 §3.2, N3): behind sf.zSplit the back
  // shelf (slideBackBoards, in the carcass); in front of it one unit per front column — a box of its own (sides, a top
  // and a bottom, a shelf at every row line, a thin back) between two pairs of thin rails. The unit of sf.mover is a
  // mover (body meshes, flushBody) that every cell of the back shelf opens (makeGroup): selecting one slides the unit
  // sf.dx cm over the gap, which uncovers the back shelf where the unit stood, and it returns when the cell closes.
  // A back cell's hit plane, front point and glow are that opening (`win`: the gap while shut, the unit's place while
  // open — it travels against the unit), set back behind the units' backs, so a tap on the unit standing in front of
  // it answers for the unit; its volume is its row of the back shelf, across the whole width. The moving unit's own
  // cells ride on it (hit plane, front, glow, volume), the other units' stay; all of them open like shelves (nothing
  // moves; selecting one lets the unit go home). The compartments are added here, in the model's order.
  function addSlideFront(env, sf, cells) {
    const { piece, B, rnd, m, zf, zIn } = env;
    const byId = new Map(cells.map((c) => [c.id, c]));
    const column = (ids) => ids.map((id) => byId.get(id)).filter(Boolean);
    const back = column(sf.back.cells);
    const yLow = Math.min(...back.map((c) => c.y0));
    const yHigh = Math.max(...back.map((c) => c.y1));
    const zs = sf.zSplit;
    const rail = 0.5;                              // the rails' height
    const bt = 1;                                  // a unit's boards
    const e = Math.min(m.divider * 0.4, 0.7);      // its sides stand this far into the dividers' place
    const uy0 = yLow + rail + 0.15;
    const uy1 = yHigh - rail - 0.15;
    const uz0 = zs + 0.1;
    const uz1 = zf - 0.2;
    for (const k of [0.22, 0.78]) {
      const z = lerp(uz0, uz1, k);
      B('rail')
        .box(sf.back.x0, yLow, z - 0.4, sf.back.x1, yLow + rail, z + 0.4)
        .box(sf.back.x0, yHigh - rail, z - 0.4, sf.back.x1, yHigh, z + 0.4);
    }
    const mover = new THREE.Group();
    const win = new THREE.Group();
    piece.root.add(mover, win);
    const unitOf = new Map();                      // cell id → its unit's inner box and whether it moves
    let home = null;                               // the moving unit's column
    for (const u of sf.units) {
      const own = column(u.cells);
      // 0.15 clear of the carcass's sides, where it stands and (the moving one) where it stops
      const x0 = Math.max(u.x0 - e, sf.back.x0 + 0.15, u.moves ? sf.back.x0 + 0.15 - sf.dx : -Infinity);
      const x1 = Math.min(u.x1 + e, sf.back.x1 - 0.15, u.moves ? sf.back.x1 - 0.15 - sf.dx : Infinity);
      const b = u.moves ? batchMap() : null;
      const wood = b ? b.get('wood') : B('wood');
      wood
        .box(x0, uy0, uz0, x0 + bt, uy1, uz1, 0, rnd(), rnd())
        .box(x1 - bt, uy0, uz0, x1, uy1, uz1, 0, rnd(), rnd())
        .box(x0 + bt, uy1 - bt, uz0, x1 - bt, uy1, uz1, 0, rnd(), rnd())
        .box(x0 + bt, uy0, uz0, x1 - bt, uy0 + bt, uz1, 0, rnd(), rnd());
      for (let i = 0; i + 1 < own.length; i++) wood.box(x0 + bt, own[i + 1].y1, uz0 + 0.4, x1 - bt, own[i].y0, uz1, 0, rnd(), rnd());
      (b ? b.get('inner') : B('inner')).box(x0 + bt, uy0 + bt, uz0, x1 - bt, uy1 - bt, uz0 + 0.4);
      if (b) flushBody(piece, b.map, mover);
      if (u.moves) home = u;
      for (const c of own) unitOf.set(c.id, { moves: !!u.moves, x0: x0 + bt, x1: x1 - bt });
    }
    const gc = (sf.gap.x0 + sf.gap.x1) / 2;
    const gw = sf.gap.x1 - sf.gap.x0;
    const uc = home ? (home.x0 + home.x1) / 2 : gc;
    const shrink = home && gw > 1e-6 ? (home.x1 - home.x0) / gw : 1;
    const group = makeGroup(mover, (k) => {
      mover.position.x = k * sf.dx * CM;
      // the opening: the gap's rectangle carried to where the unit stood (and as wide as the unit)
      const s = lerp(1, shrink, k);
      win.scale.x = s;
      win.position.x = (gc * (1 - s) + k * (uc - gc)) * CM;
    });
    group.amount = sf.dx;
    const zHit = zs - 0.3;
    const ctx = { piece: env.piece, m, zf, zIn, R: env.R, rnd, type: env.type, style: env.style };
    for (const c of cells) {
      if (c.kind === 'void') continue;
      const cs = addCompartment(ctx, c);
      const u = unitOf.get(c.id);
      if (u) {
        cs.volumeBox = [Math.max(c.x0, u.x0) + 0.3, Math.max(c.y0, uy0 + bt) + 0.3, uz0 + 0.7,
          Math.min(c.x1, u.x1) - 0.3, Math.min(c.y1, uy1 - bt) - 0.5, zf - 0.4];
        if (!u.moves) continue;
        cs.mover = mover;                          // it rides on the unit; a shelf has no motion of its own (applyCell)
        mover.add(cs.hit);
        cs.frontParent = mover;
        cs.glowParent = mover;
        cs.volumeParent = mover;
      } else if (sf.back.cells.includes(c.id)) {
        joinGroup(cs, group);
        cs.amount = sf.dx;
        win.add(cs.hit);
        cs.hit.position.z = zHit * CM;
        cs.frontParent = win;
        cs.front.z = zHit * CM;
        cs.glowParent = win;
        cs.glowPos.z = (zHit + 0.05) * CM;
        cs.volumeBox = [sf.back.x0 + 0.5, c.y0 + 0.3, zIn + 0.4, sf.back.x1 - 0.5, c.y1 - 0.5, zs - 0.8];
      }
    }
    piece.slideFront = { sf, mover, win };
  }

  // 折れ戸 (`foldDoors` while model.foldRule holds; design 2026-11-12 §3.2, N4): every pair of the rule is two panels,
  // the first turning on its jamb, the second on the first one's free edge, the other way and twice as far: its far
  // edge stays on the line of the track, and open (FOLD_OPEN) the two stand out at the jamb, back to back. The panels
  // hang in front of the carcass, under a head rail on its top board (a box standing in a 棚 or ハンガー掛け reaches the
  // front, model.cellFront), so no board is set back. A small knob by the fold. All pairs are one group that every
  // cell of the rule joins: opening any of them folds every pair, and it stays folded while the selection moves
  // between them. The cells behind are built by their usual builders (before this is called); their hit planes and
  // glows stand just in front of the panels' faces, so a tap on a shut door selects the cell behind the tapped point
  // (the knobs take no taps of their own). The panels are the piece's (body meshes): a tap on a folded pair selects the
  // piece, which shuts the doors, whichever cell was open.
  function addFoldDoors(env, rule) {
    const { piece, B, rnd, zf } = env;
    const ft = 1.8;
    const z0 = zf + PROUD;                         // the panels' backs
    const y0 = rule.y0 + GAP;
    const y1 = rule.y1 - GAP;
    const slit = 0.3;                              // between a pair's two panels
    const meet = rule.pairs.length > 1 ? GAP / 2 : GAP;   // two pairs share the gap where they meet
    const ky = y1 - y0 > 40 ? clamp(98, y0 + 12, y1 - 12) : (y0 + y1) / 2;   // the knobs' height
    const doors = new THREE.Group();
    piece.root.add(doors);
    const pairs = [];
    let reach = 0;
    for (const P of rule.pairs) {
      const s = P.hinge === 'right' ? -1 : 1;      // the way the pair runs from its jamb
      const jamb = s > 0 ? P.x0 + GAP : P.x1 - GAP;
      const pw = (Math.abs((s > 0 ? P.x1 - meet : P.x0 + meet) - jamb) - slit) / 2;
      if (!(pw > 0.5)) continue;
      const a = new THREE.Group();
      a.position.set(jamb * CM, 0, z0 * CM);
      const b = new THREE.Group();
      b.position.set(s * (pw + slit / 2) * CM, 0, 0);   // the fold's axis: on the backs, in the middle of the slit
      a.add(b);
      doors.add(a);
      const first = batchMap();
      first.get('front').box(Math.min(0, s * pw), y0, 0, Math.max(0, s * pw), y1, ft, 0, rnd(), rnd());
      flushBody(piece, first.map, a);
      const second = batchMap();
      const bx = [s * slit / 2, s * (slit / 2 + pw)];
      second.get('front').box(Math.min(...bx), y0, 0, Math.max(...bx), y1, ft, 0, rnd(), rnd());
      flushBody(piece, second.map, b);
      const kx = s * (slit / 2 + Math.min(4.5, pw * 0.3));
      const knob = batchMap();
      const kr = clamp(pw * 0.06, 0.9, 1.6);       // a round knob, big enough to show on a tall door
      knob.get('metal')
        .geometry(unitCyl, placeM(kx, ky, ft + 0.8, kr * 0.4, 1.6, kr * 0.4, Math.PI / 2, 0, 0))
        .geometry(unitSphere, placeM(kx, ky, ft + 1.8, kr, kr, kr * 0.7));
      for (const o of flushBody(piece, knob.map, b)) o.raycast = noRaycast;
      pairs.push({ key: P.key, hinge: P.hinge, s, a, b, grip: [kx, ky, ft + 2] });
      reach = Math.max(reach, pw + ft);
    }
    // the head rail the panels hang from, on the front of the top board
    B('wood').box(rule.x0, rule.y1, zf, rule.x1, Math.min(piece.H, rule.y1 + 2.6), z0 + ft + 0.5, 0, rnd(), rnd());
    const group = makeGroup(doors, (k) => {
      for (const q of pairs) {
        q.a.rotation.y = -q.s * k * FOLD_OPEN;
        q.b.rotation.y = q.s * 2 * k * FOLD_OPEN;
      }
    });
    const zFace = z0 + ft;
    for (const id of rule.cells) {
      const cs = piece.cells.get(id);
      if (!cs) continue;
      joinGroup(cs, group);
      cs.amount = FOLD_OPEN;
      cs.reach = reach;
      cs.hit.position.z = (zFace + 0.12) * CM;
      cs.glowPos.z = (zFace + 0.08) * CM;
    }
    piece.reach = Math.max(piece.reach, reach);
    piece.extent.z1 = Math.max(piece.extent.z1, zFace + 3);
    piece.foldDoors = { rule, pairs, doors };
  }

  function buildShelf(ctx, cs) {
    const { zf, zIn } = ctx;
    const c = cs.cell;
    cs.front.set(((c.x0 + c.x1) / 2) * CM, ((c.y0 + c.y1) / 2) * CM, zf * CM);
    cs.glowPos.set(((c.x0 + c.x1) / 2) * CM, ((c.y0 + c.y1) / 2) * CM, (zf + 0.06) * CM);
    cs.volumeBox = [c.x0 + 0.5, c.y0 + 0.3, zIn + 0.4, c.x1 - 0.5, c.y1 - 0.5, zf - 0.4];
  }

  // スライド棚 (kind tray, design 2026-11-06 §4.5): an open compartment whose board (on two fixed metal runners) slides
  // out along +z with its front lip, like a drawer without walls. The lip is the front (a tap on it while open pushes
  // the board back); the board is the box; the opening keeps its hit plane (keepHit), so a tap into the compartment
  // above the board keeps it selected; the runners are inside. The volume rides on the board.
  function buildTray(ctx, cs) {
    const { piece, zf, zIn, rnd } = ctx;
    const c = cs.cell;
    const mover = new THREE.Group();
    piece.root.add(mover);
    cs.mover = mover;
    const h = c.y1 - c.y0;
    const bt = clamp(h * 0.045, 1.2, 1.8);          // the board
    const lip = clamp(h * 0.09, 2.4, 3.6);          // its front edge stands up as the pull
    const bx0 = c.x0 + 0.5;
    const bx1 = c.x1 - 0.5;
    const by0 = c.y0 + 1;                           // on the runners
    const bz0 = zIn + 0.5;
    const bz1 = zf - 0.2;
    const cx = (c.x0 + c.x1) / 2;
    const b = batchMap();
    b.get('wood').box(bx0, by0, bz0, bx1, by0 + bt, bz1 - 1.4, 0, rnd(), rnd());
    b.get('front').box(bx0, by0, bz1 - 1.4, bx1, by0 + bt + lip, bz1, 0, rnd(), rnd());
    const pw = clamp((bx1 - bx0) * 0.3, 6, 12);     // a finger hollow along the lip's top
    b.get('pullDark').box(cx - pw / 2, by0 + bt + lip - 1.3, bz1 - 0.02, cx + pw / 2, by0 + bt + lip - 0.4, bz1 + 0.06);
    flushMover(ctx, cs, b.map, mover, { wood: 'box', front: 'front', pullDark: 'front' });
    const r = batchMap();
    for (const x of [c.x0 + 0.1, c.x1 - 1.1]) r.get('metal').box(x, c.y0, zIn + 0.4, x + 1, c.y0 + 1, zf - 0.6);
    flushMover(ctx, cs, r.map, piece.root, { metal: 'inside' });
    const depth = bz1 - bz0;
    cs.amount = Math.max(0, Math.min(depth * TRAY_OPEN, depth - 4));   // a board too shallow to slide stays put
    cs.reach = cs.amount;
    cs.keepHit = true;
    piece.reach = Math.max(piece.reach, cs.amount);
    cs.front.set(cx * CM, ((c.y0 + c.y1) / 2) * CM, zf * CM);           // the opening (root): debugScreenPoint, taps
    cs.glowPos.set(cx * CM, ((c.y0 + c.y1) / 2) * CM, (zf + 0.06) * CM); // the glow frames the opening
    cs.volumeParent = mover;
    cs.volumeBox = [bx0 + 0.4, by0 + bt + 0.2, bz0 + 0.4, bx1 - 0.4, c.y1 - 0.5, bz1 - 1.6];
  }

  // A drawer that is an open tub with no front board (design 2026-11-06 §4.6): おもちゃ収納's plastic bins hanging on
  // rails (look 'bins', v1 box path) and ランドリーワゴン's woven baskets in their steel frame ('laundry'). Its front
  // wall is the front (glow, the drawer's hit plane on the mover, a grip slot under the rim); the other walls, the
  // bottom and the rim are the box; a plane at the rim keeps taps into its open top on it; it slides out like a
  // drawer. T: { look, rails?, x0?, x1?, z0?, z1? } (the laundry frame narrows the baskets to pass between its posts).
  function buildTubDrawer(ctx, cs, T) {
    const { piece, zf, zIn, rnd } = ctx;
    const c = cs.cell;
    const laundry = T.look === 'laundry';
    const wall = laundry ? 'woven' : 'plastic';
    const t = laundry ? 0.6 : 0.5;
    const tx0 = Math.max(c.x0 + 0.3, T.x0 ?? -Infinity);
    const tx1 = Math.min(c.x1 - 0.3, T.x1 ?? Infinity);
    const ty0 = laundry ? c.y0 : c.y0 + 0.4;            // a basket stands on its ring; a bin hangs 0.4 above the board
    const ty1 = laundry ? c.y1 - 0.2 : c.y1 - 0.6;
    const tz0 = T.z0 ?? zIn + 0.4;
    const tz1 = T.z1 ?? zf - 0.6;                       // a little inside the opening: no board in front
    const w = tx1 - tx0;
    const h = ty1 - ty0;
    const rh = laundry ? clamp(h * 0.05, 1, 1.6) : clamp(h * 0.08, 0.8, 1.4);
    const mover = new THREE.Group();
    piece.root.add(mover);
    cs.mover = mover;
    const front = batchMap();
    const box = batchMap();
    front.get(wall).box(tx0, ty0, tz1 - t, tx1, ty1, tz1, 0, rnd(), rnd());
    box.get(wall)
      .box(tx0, ty0, tz0, tx0 + t, ty1, tz1 - t, 0, rnd(), rnd())
      .box(tx1 - t, ty0, tz0, tx1, ty1, tz1 - t, 0, rnd(), rnd())
      .box(tx0 + t, ty0, tz0, tx1 - t, ty1, tz0 + t, 0, rnd(), rnd())
      .box(tx0 + t, ty0, tz0 + t, tx1 - t, ty0 + t, tz1 - t, 0, rnd(), rnd());
    const o = 0.25;                                     // the rim stands out round the top (a bin hangs on it)
    front.get('rim').box(tx0 - o, ty1 - rh, tz1 - t, tx1 + o, ty1, tz1 + o);
    box.get('rim')
      .box(tx0 - o, ty1 - rh, tz0, tx0, ty1, tz1 - t)
      .box(tx1, ty1 - rh, tz0, tx1 + o, ty1, tz1 - t)
      .box(tx0, ty1 - rh, tz0 - o, tx1, ty1, tz0);
    if (w >= 14 && h >= 8) {
      // the grip: a slot with round ends under the rim, the colour in shade (buildBin's hand hole)
      const hw = Math.min(laundry ? 12 : 10, w * 0.3);
      const hh = clamp(h * 0.14, 1.6, 2.6);
      const hy = ty1 - rh - 0.9 - hh / 2;
      const gx = (tx0 + tx1) / 2;
      front.get('kick').box(gx - hw / 2 + hh / 2, hy - hh / 2, tz1, gx + hw / 2 - hh / 2, hy + hh / 2, tz1 + 0.04, 32);
      for (const s of [-1, 1]) front.get('kick').geometry(unitCyl, placeM(gx + s * (hw / 2 - hh / 2), hy, tz1 + 0.02, hh / 2, 0.04, hh / 2, Math.PI / 2, 0, 0));
    }
    flushMover(ctx, cs, front.map, mover, {});
    flushMover(ctx, cs, box.map, mover, { [wall]: 'box', rim: 'box' });
    cs.amount = Math.min(c.depth * DRAWER_OPEN, tz1 - tz0 - 2);
    cs.tub = T.look;
    const cx = (c.x0 + c.x1) / 2;
    const cy = (ty0 + ty1) / 2;
    cs.front.set(cx * CM, cy * CM, tz1 * CM);
    cs.frontParent = mover;
    cs.glowParent = mover;
    cs.glowPos.set(cx * CM, cy * CM, (tz1 + 0.08) * CM);
    cs.glowW = w + 1.2;
    cs.glowH = h + 1.2;
    cs.volumeParent = mover;
    cs.volumeBox = [tx0 + t + 0.3, ty0 + t + 0.2, tz0 + t + 0.3, tx1 - t - 0.3, ty1 - 0.4, tz1 - t - 0.3];
    addTopPlane(ctx, cs, ty1 - 0.3, tz0 + t, tz1 - t, mover);
    piece.reach = Math.max(piece.reach, cs.amount);
  }

  // おもちゃ収納's rails: a thin strip on each side of a bin's compartment (and of the empty rail row's), just under
  // where a bin's rim hangs. Fixed; part 'inside', so a tap on one keeps the compartment selected.
  function addBinRails(ctx, cs) {
    const { piece, zf, zIn } = ctx;
    const c = cs.cell;
    const ty1 = c.y1 - 0.6;
    const rh = clamp((ty1 - c.y0 - 0.4) * 0.08, 0.8, 1.4);
    const y1 = ty1 - rh - 0.1;
    const r = batchMap();
    r.get('inner')
      .box(c.x0, y1 - 0.6, zIn + 0.6, c.x0 + 0.3, y1, zf - 0.8)
      .box(c.x1 - 0.3, y1 - 0.6, zIn + 0.6, c.x1, y1, zf - 0.8);
    flushMover(ctx, cs, r.map, piece.root, { inner: 'inside' });
  }

  // Invisible pick target over the cell front, widened into the frame around it so small drawers are easy to hit.
  function addHitPlane(ctx, cs) {
    const { piece, m, zf } = ctx;
    const c = cs.cell;
    const eL = c.col === 0 ? Math.min(m.left ?? m.side, 3) : m.divider / 2;
    const eR = c.col === c.colCount - 1 ? Math.min(m.right ?? m.side, 3) : m.divider / 2;
    const eT = c.row === 0 ? Math.min(m.top, 3) : m.divider / 2;
    const eB = c.row === c.rowCount - 1 ? Math.min(m.bottom, 3) : m.divider / 2;
    const x0 = c.x0 - eL;
    const x1 = c.x1 + eR;
    const y0 = c.y0 - eB;
    const y1 = c.y1 + eT;
    const hit = new THREE.Mesh(unitPlane, hitMat);
    hit.visible = false;
    hit.scale.set((x1 - x0) * CM, (y1 - y0) * CM, 1);
    hit.position.set(((x0 + x1) / 2) * CM, ((y0 + y1) / 2) * CM, (zf + PROUD + 0.12) * CM);
    hit.userData = { fid: cs.pieceId, cellId: cs.id, part: 'hit', hit: true, cs };
    (cs.kind === 'drawer' || cs.moveHit ? cs.mover : piece.root).add(hit);
    cs.hit = hit;
  }

  // Level with the open top of a box (at y, across the cell from z0 to z1): taps into it from above keep the
  // compartment selected. A tub's rides on its mover (`parent`).
  function addTopPlane(ctx, cs, y, z0, z1, parent = ctx.piece.root) {
    const c = cs.cell;
    const plane = new THREE.Mesh(unitPlane, hitMat);
    plane.visible = false;
    plane.rotation.x = -Math.PI / 2;
    plane.scale.set((c.x1 - c.x0) * CM, (z1 - z0) * CM, 1);
    plane.position.set(((c.x0 + c.x1) / 2) * CM, y * CM, ((z0 + z1) / 2) * CM);
    plane.userData = { fid: cs.pieceId, cellId: cs.id, part: 'inside', hit: true, cs };
    parent.add(plane);
  }

  // Behind an open door or sliding panel: taps on the revealed inside keep the compartment selected.
  function addInsidePlane(ctx, cs, z) {
    const c = cs.cell;
    const plane = new THREE.Mesh(unitPlane, hitMat);
    plane.visible = false;
    plane.scale.set((c.x1 - c.x0) * CM, (c.y1 - c.y0) * CM, 1);
    plane.position.set(((c.x0 + c.x1) / 2) * CM, ((c.y0 + c.y1) / 2) * CM, z * CM);
    plane.userData = { fid: cs.pieceId, cellId: cs.id, part: 'inside', hit: true, cs };
    ctx.piece.root.add(plane);
  }

  // ------------------------------------------------------------------- v2 kinds and styles (§13.5)
  // Clothes rail across the cell 3–4 cm below its top with a few empty wire hangers; it opens like a shelf. A hanger
  // rack's top row hangs from the frame's own top rail (ctx.railAt).
  function buildHang(ctx, cs) {
    const { piece, zf, zIn } = ctx;
    const c = cs.cell;
    const framed = ctx.railAt?.(c) ?? null;
    const ry = framed ?? c.y1 - 3.5;
    const rz = ctx.railZ ?? (zIn + zf) / 2;
    const len = c.x1 - c.x0;
    const b = batchMap();
    if (framed == null) {
      const rr = clamp(len * 0.012, 0.6, 1.1);
      b.get('rail').geometry(unitCyl, placeM((c.x0 + c.x1) / 2, ry, rz, rr, len, rr, 0, 0, Math.PI / 2));
      // a bracket at each end
      for (const x of [c.x0 + 0.4, c.x1 - 0.4]) b.get('rail').box(x - 0.4, ry - rr * 1.7, rz - rr * 1.7, x + 0.4, ry + rr * 1.7, rz + rr * 1.7);
    }
    const hw = Math.min(40, zf - zIn - 4);
    const drop = Math.min(19, c.y1 - c.y0 - 5);
    if (hw >= 8 && drop >= 7 && len >= 8) {
      const n = clamp(Math.round(len / 24), 2, 4);
      for (let i = 0; i < n; i++) addWireHanger(b.get('wire'), c.x0 + len * (0.22 + (0.56 * i) / (n - 1)), ry, rz, hw, drop);
    }
    flushMover(ctx, cs, b.map, piece.root, { rail: 'inside', wire: 'inside' });
    cs.keepHit = true;
    cs.front.set(((c.x0 + c.x1) / 2) * CM, ((c.y0 + c.y1) / 2) * CM, zf * CM);
    cs.glowPos.set(((c.x0 + c.x1) / 2) * CM, ((c.y0 + c.y1) / 2) * CM, (zf + 0.06) * CM);
    cs.volumeBox = [c.x0 + 0.5, c.y0 + 0.3, zIn + 0.4, c.x1 - 0.5, c.y1 - 0.5, zf - 0.4];
  }

  // An empty wire hanger hooked over a rail at (ry, rz) in the y–z plane at x: `hw` cm wide, `drop` cm deep.
  function addWireHanger(b, x, ry, rz, hw, drop) {
    const r = 0.24;
    const seg = (y0, z0, y1, z1) => {
      const len = Math.hypot(y1 - y0, z1 - z0);
      if (len > 1e-3) b.geometry(wireCyl, placeM(x, (y0 + y1) / 2, (z0 + z1) / 2, r, len + r, r, Math.atan2(z1 - z0, y1 - y0), 0, 0));
    };
    // the hook: from its tip in front of the rail, over the top and down the back to the twisted neck
    const hr = 1.9;
    const a0 = -0.6;
    let py = ry + hr * Math.sin(a0);
    let pz = rz + hr * Math.cos(a0);
    for (let k = 1; k <= 6; k++) {
      const a = a0 + (k / 6) * (Math.PI + 1.2);
      const ny = ry + hr * Math.sin(a);
      const nz = rz + hr * Math.cos(a);
      seg(py, pz, ny, nz);
      py = ny;
      pz = nz;
    }
    const neck = ry - hr - 2.2;
    seg(py, pz, neck, rz);
    const apex = neck - 1.2;
    seg(neck, rz, apex, rz);
    const bar = ry - drop;
    seg(apex, rz, bar, rz - hw / 2);
    seg(apex, rz, bar, rz + hw / 2);
    seg(bar, rz - hw / 2, bar, rz + hw / 2);
  }

  // The hanging space of a コーナーハンガーラック's side arm (design 2026-11-18 §3): its rail runs along z, from the back
  // to the front, in the middle of the arm (x), and the hangers on it lie in the x–y plane. Otherwise as buildHang: the
  // top row hangs from the frame's own rail (ctx.railAt), it opens like a shelf, its front is the arm's front.
  function buildHangZ(ctx, cs) {
    const { piece, zf, zIn } = ctx;
    const c = cs.cell;
    const framed = ctx.railAt?.(c) ?? null;
    const ry = framed ?? c.y1 - 3.5;
    const rx = (c.x0 + c.x1) / 2;
    const len = zf - zIn;
    const b = batchMap();
    if (framed == null) {
      const rr = clamp(len * 0.012, 0.6, 1.1);
      b.get('rail').geometry(unitCyl, placeM(rx, ry, (zIn + zf) / 2, rr, len, rr, Math.PI / 2, 0, 0));
      for (const z of [zIn + 0.4, zf - 0.4]) b.get('rail').box(rx - rr * 1.7, ry - rr * 1.7, z - 0.4, rx + rr * 1.7, ry + rr * 1.7, z + 0.4);
    }
    const hw = Math.min(40, c.x1 - c.x0 - 4);
    const drop = Math.min(19, c.y1 - c.y0 - 5);
    if (hw >= 8 && drop >= 7 && len >= 8) {
      const n = clamp(Math.round(len / 24), 2, 4);
      for (let i = 0; i < n; i++) addWireHangerX(b.get('wire'), zIn + len * (0.22 + (0.56 * i) / (n - 1)), ry, rx, hw, drop);
    }
    flushMover(ctx, cs, b.map, piece.root, { rail: 'inside', wire: 'inside' });
    cs.keepHit = true;
    cs.front.set(((c.x0 + c.x1) / 2) * CM, ((c.y0 + c.y1) / 2) * CM, zf * CM);
    cs.glowPos.set(((c.x0 + c.x1) / 2) * CM, ((c.y0 + c.y1) / 2) * CM, (zf + 0.06) * CM);
    cs.volumeBox = [c.x0 + 0.5, c.y0 + 0.3, zIn + 0.4, c.x1 - 0.5, c.y1 - 0.5, zf - 0.4];
  }

  // addWireHanger turned a quarter: hooked over a rail along z at (rx, ry), the hanger in the x–y plane at z.
  function addWireHangerX(b, z, ry, rx, hw, drop) {
    const r = 0.24;
    const seg = (y0, x0, y1, x1) => {
      const len = Math.hypot(y1 - y0, x1 - x0);
      if (len > 1e-3) b.geometry(wireCyl, placeM((x0 + x1) / 2, (y0 + y1) / 2, z, r, len + r, r, 0, 0, Math.atan2(-(x1 - x0), y1 - y0)));
    };
    const hr = 1.9;
    const a0 = -0.6;
    let py = ry + hr * Math.sin(a0);
    let px = rx + hr * Math.cos(a0);
    for (let k = 1; k <= 6; k++) {
      const a = a0 + (k / 6) * (Math.PI + 1.2);
      const ny = ry + hr * Math.sin(a);
      const nx = rx + hr * Math.cos(a);
      seg(py, px, ny, nx);
      py = ny;
      px = nx;
    }
    const neck = ry - hr - 2.2;
    seg(py, px, neck, rx);
    const apex = neck - 1.2;
    seg(neck, rx, apex, rx);
    const bar = ry - drop;
    seg(apex, rx, bar, rx - hw / 2);
    seg(apex, rx, bar, rx + hw / 2);
    seg(bar, rx - hw / 2, bar, rx + hw / 2);
  }

  // A lid lifted around its back edge (~100°). In a lidbox the top row's lids are the box's lid, a little larger than
  // the box with a lip (ctx.lid); anywhere else a lid is a flap over the compartment front, hinged at its top edge.
  function buildLid(ctx, cs) {
    if (ctx.deck) {
      buildDeckLid(ctx, cs); // a 跳ね上げ式ベッド: the deck is the lid
      return;
    }
    if (ctx.bedLid) {
      buildBedLid(ctx, cs);  // a 床板下のふた bed: the deck is the lid of what lies behind the drawers
      return;
    }
    const { piece, zf, zIn, rnd, m } = ctx;
    const c = cs.cell;
    const L = ctx.lid;
    const mover = new THREE.Group();
    piece.root.add(mover);
    cs.mover = mover;
    cs.amount = -LID_OPEN;
    cs.front.set(((c.x0 + c.x1) / 2) * CM, ((c.y0 + c.y1) / 2) * CM, zf * CM);
    const b = batchMap();
    if (L && c.row === 0) {
      const { W, D } = piece;
      const lx0 = c.col === 0 ? -W / 2 - L.ov : c.x0 - m.divider / 2;
      const lx1 = c.col === c.colCount - 1 ? W / 2 + L.ov : c.x1 + m.divider / 2;
      const len = D + 2 * L.ov;
      const lt = Math.min(0.45, L.ov + 0.1);
      mover.position.set(0, L.wallTop * CM, (-D / 2 - L.ov) * CM);
      b.get(L.skin).box(lx0, 0, 0, lx1, L.plate, len, 0, rnd(), rnd());
      // the lips' tops lie under the plate and the side lips' ends against the front and back lips (skipped, see
      // buildLidBox); a plain board (lip 0: 収納ベンチ, ドレッサー) has none
      if (L.lip > 0) {
        b.get(L.trim)
          .box(lx0, -L.lip, len - lt, lx1, 0, len, 4)
          .box(lx0, -L.lip, 0, lx1, 0, lt, 4)
          .box(lx0, -L.lip, lt, lx0 + lt, 0, len - lt, 4 | 16 | 32)
          .box(lx1 - lt, -L.lip, lt, lx1, 0, len - lt, 4 | 16 | 32);
      }
      const tw = clamp((lx1 - lx0) * 0.2, 3, 9);
      const cx = (lx0 + lx1) / 2;
      if (L.tab) b.get(L.tab).box(cx - tw / 2, -L.lip * 0.8, len, cx + tw / 2, Math.min(L.plate, 0.6), len + 0.8);
      if (L.mirror) {
        // the dresser's mirror on the underside, L.mirror cm in from the edges, its top toward the free edge: the
        // opened lid stands with it facing the room
        const mi = L.mirror;
        b.get('mirror').geometry(unitPlane, placeM(cx, -0.05, len / 2, lx1 - lx0 - 2 * mi, len - 2 * mi, 1, Math.PI / 2, 0, 0));
      }
      flushMover(ctx, cs, b.map, mover, {}); // every part is 'front': tapping the open lid closes it
      cs.keepHit = true;
      cs.lift = len;
      cs.hinge = { z: -D / 2 - L.ov, x0: lx0, x1: lx1, t: L.plate, shift: 0 };
      piece.lift = Math.max(piece.lift, len);
      cs.glowPos.set(((c.x0 + c.x1) / 2) * CM, ((c.y0 + c.y1) / 2) * CM, (zf + L.ov + 0.1) * CM);
      cs.volumeBox = [c.x0 + 0.5, c.y0 + 0.3, zIn + 0.4, c.x1 - 0.5, c.y1 - 0.5, zf - L.front - 0.4];
      addTopPlane(ctx, cs, c.y1 - 0.3, zIn, zf - L.front); // taps into the opened box keep the compartment selected
      return;
    }
    const x0 = c.x0 + GAP;
    const x1 = c.x1 - GAP;
    const h = c.y1 - c.y0 - 2 * GAP;
    const zFront = zf + PROUD;
    mover.position.set(0, (c.y1 - GAP) * CM, zFront * CM);
    b.get('front').box(x0, -h, -1.6, x1, 0, 0, 0, rnd(), rnd());
    addBarHandle(b.get('metal'), (x0 + x1) / 2, -h + Math.min(3.2, h * 0.25), 0, clamp((x1 - x0) * 0.3, 6, 16), false);
    flushMover(ctx, cs, b.map, mover, { front: 'front', metal: 'front' });
    cs.glowParent = mover;
    cs.glowPos.set(((x0 + x1) / 2) * CM, (-h / 2) * CM, 0.08 * CM);
    cs.volumeBox = [c.x0 + 0.6, c.y0 + 0.6, zIn + 0.4, c.x1 - 0.6, c.y1 - 0.6, zf - 0.5];
    addInsidePlane(ctx, cs, zIn + 0.3);
    cs.reach = h;
    piece.reach = Math.max(piece.reach, h);
  }

  // Small swivel caster: a wheel (axle along x) in a fork under a plate; the floor at y, the body's underside at top.
  function addCaster(B, x, y, z, r, top) {
    const w = r * 0.8;
    B('caster').geometry(unitCyl, placeM(x, y + r, z, r, w, r, 0, 0, Math.PI / 2));
    const ay = y + r;
    B('metal')
      .box(x - w / 2 - 0.3, ay - 0.5, z - r * 0.45, x - w / 2 - 0.05, top - 0.3, z + r * 0.45)
      .box(x + w / 2 + 0.05, ay - 0.5, z - r * 0.45, x + w / 2 + 0.3, top - 0.3, z + r * 0.45)
      .box(x - w / 2 - 0.3, top - 0.6, z - r * 0.75, x + w / 2 + 0.3, top, z + r * 0.75);
  }

  // Metal wire shelf with its top at y: a rim band all round, wires along the depth, two support wires under them.
  function wireShelf(b, x0, x1, z0, z1, y, rim) {
    const t = 0.32;
    b.box(x0, y - rim, z1 - t, x1, y, z1)
      .box(x0, y - rim, z0, x1, y, z0 + t)
      .box(x0, y - rim, z0 + t, x0 + t, y, z1 - t)
      .box(x1 - t, y - rim, z0 + t, x1, y, z1 - t);
    const n = Math.max(2, Math.round((x1 - x0) / 2.6));
    for (let i = 1; i < n; i++) {
      const x = x0 + ((x1 - x0) * i) / n;
      b.box(x - 0.16, y - 0.36, z0 + t, x + 0.16, y - 0.04, z1 - t);
    }
    for (const k of [0.28, 0.72]) {
      const z = lerp(z0, z1, k);
      b.box(x0 + t, y - Math.min(rim, 1), z - 0.2, x1 - t, y - 0.36, z + 0.2);
    }
  }

  // Mattress, a pillow at the +x end and a duvet folded back, in the bed builder's proportions (cm).
  function addBedding(B, mx0, mx1, mz0, mz1, y0, top) {
    const soft = (key, x0, sy0, z0, x1, y1, z1, r) => {
      if (x1 - x0 < 1 || y1 - sy0 < 1 || z1 - z0 < 1) return;
      const g = new RoundedBoxGeometry((x1 - x0) * CM, (y1 - sy0) * CM, (z1 - z0) * CM, 3, r * CM);
      B(key).geometry(g, placeM((x0 + x1) / 2, (sy0 + y1) / 2, (z0 + z1) / 2, 100, 100, 100));
      g.dispose();
    };
    const zc = (mz0 + mz1) / 2;
    soft('linen', mx0, y0, mz0, mx1, top, mz1, 3.2);
    const pw = Math.min(58, (mz1 - mz0 - 6.8) * 0.62);
    const pl = Math.min(44, (mx1 - mx0) * 0.28);
    soft('sheet', mx1 - pl - 4, top - 1.5, zc - pw / 2, mx1 - 4, top + 9, zc + pw / 2, 4.5);
    const duvetEnd = mx1 - Math.min(60, (mx1 - mx0) * 0.34);
    soft('duvet', mx0 - 0.8, top - 2.6, mz0 - 1, duvetEnd, top + 4.4, mz1 + 1, 3);
    soft('sheet', duvetEnd - 13, top + 2.6, mz0 - 0.4, duvetEnd + 0.6, top + 5.4, mz1 + 0.4, 1.4);
  }

  // Tatami mats (畳; look tatami, design 2026-11-12 §3.1) filling x0…x1 × z0…z1 from y0 up to y1 (cm): the cloth edges
  // (縁) run along the long sides and over them, and a length of 150 cm or more is two mats end to end. The woven face
  // runs its 目 along the mat. Returns the mats' rectangles (debugBed).
  function addTatami(B, x0, x1, z0, z1, y0, y1) {
    const alongX = x1 - x0 >= z1 - z0;
    const a0 = alongX ? x0 : z0;
    const len = alongX ? x1 - x0 : z1 - z0;
    const b0 = alongX ? z0 : x0;
    const b1 = alongX ? z1 : x1;
    const mats = [];
    if (len < 1 || b1 - b0 < 1 || y1 - y0 < 0.05) return mats;
    const n = len >= 150 ? 2 : 1;
    const hw = Math.min(clamp((b1 - b0) * 0.05, 0.5, 3), (b1 - b0) * 0.25);
    const joint = 0.2;                                    // each mat ends this far from the middle of the joint
    // a box in the mat's own axes (p along it, q across); lo / hi: its faces toward −q / +q, hidden where parts meet
    const lo = alongX ? 32 : 2;
    const hi = alongX ? 16 : 1;
    const box = (key, p0, q0, p1, q1, skip) => (alongX ? B(key).box(p0, y0, q0, p1, y1, q1, skip) : B(key).box(q0, y0, p0, q1, y1, p1, skip));
    for (let i = 0; i < n; i++) {
      const p0 = a0 + (len * i) / n + (i ? joint : 0);
      const p1 = a0 + (len * (i + 1)) / n - (i < n - 1 ? joint : 0);
      box('heri', p0, b0, p1, b0 + hw, hi | 8);
      box('heri', p0, b1 - hw, p1, b1, lo | 8);
      box('tatami', p0, b0 + hw, p1, b1 - hw, lo | hi | 4 | 8);
      // the face: its 目 along the mat whatever the mat's proportions (a box maps along its face's longer side), and
      // not the same picture on both mats
      const uv = alongX ? (x, y, z) => [x + i * 7.3, z] : (x, y, z) => [z + i * 7.3, x];
      const [fx0, fx1, fz0, fz1] = alongX ? [p0, p1, b0 + hw, b1 - hw] : [b0 + hw, b1 - hw, p0, p1];
      B('tatami').quad([fx0, y1, fz1], [fx1, y1, fz1], [fx1, y1, fz0], [fx0, y1, fz0], 0, 1, 0, uv);
      mats.push(alongX ? { x0: p0, x1: p1, z0: b0, z1: b1 } : { x0: b0, x1: b1, z0: p0, z1: p1 });
    }
    return mats;
  }

  // 畳ユニット (look tatami on style box): in place of the top board, a wooden rim round a mat that lies on a thin board
  // and stands a little out of the rim. The mat's top is the piece's top: things stand on it.
  function addTatamiTop(env, W, D, H, m) {
    const { B, rnd, piece } = env;
    const y0 = H - m.top;
    const bt = Math.min(1.2, m.top * 0.25);
    const rw = clamp(Math.min(W, D) * 0.03, 0.6, 1.8);
    const ry = H - Math.min(0.5, m.top * 0.2);
    B('wood')
      .box(-W / 2, y0, D / 2 - rw, W / 2, ry, D / 2, 0, rnd(), rnd())
      .box(-W / 2, y0, -D / 2, W / 2, ry, -D / 2 + rw, 0, rnd(), rnd())
      .box(-W / 2, y0, -D / 2 + rw, -W / 2 + rw, ry, D / 2 - rw, 0, rnd(), rnd())
      .box(W / 2 - rw, y0, -D / 2 + rw, W / 2, ry, D / 2 - rw, 0, rnd(), rnd())
      .box(-W / 2 + rw, y0, -D / 2 + rw, W / 2 - rw, y0 + bt, D / 2 - rw, 0, rnd(), rnd());
    piece.tatami = addTatami(B, -W / 2 + rw, W / 2 - rw, -D / 2 + rw, D / 2 - rw, y0 + bt, H);
  }

  // Pieces in a v2 style: the body goes into the piece's batches, compartments are added part by part (each with its
  // own frame and front). Returns the contact-shadow footprints.
  function buildStyled(S) {
    if (S.style === 'desk') return buildDeskParts(S);
    if (S.style === 'bed') return buildPartsBoxBed(S);        // only a parts bed (with a 宮棚) gets here
    if (S.style === 'slatbed') return buildSlatBed(S);
    if (S.style === 'loftbed') return buildLoftBed(S);
    if (S.style === 'liftbed') return buildLiftBed(S);
    if (S.style === 'lidbed') return buildLidBed(S);
    if (S.style === 'pipebed') return buildPipeBed(S);
    if (S.style === 'bunkbed') return buildBunkBed(S);
    if (S.style === 'rack') return buildSteelRack(S);
    if (S.style === 'hanger') return buildHangerRack(S);
    if (S.style === 'lidbox') return buildLidBox(S);
    if (S.style === 'wagon') return buildWagon(S);
    if (S.style === 'bin') return buildBin(S);
    if (S.style === 'dresser') return buildDresser(S);
    if (S.style === 'vanity') return buildVanity(S);
    if (S.style === 'table') return buildTable(S);
    return buildCase(S);
  }

  // Front (z1), inner back and back (cm) of a part. A wing's back is free depth under the top, not a board: its
  // storage faces front.
  function partDepth(part) {
    const free = part.role === 'wing' ? Math.max(0, part.m.back - BACK_MIN) : 0;
    const zb = part.z0 + free;
    const zf = part.z1;
    return { zb, zf, zIn: zb + Math.min(Math.max(part.m.back - free, BACK_MIN), (zf - zb) / 2) };
  }

  // Compartment context of a part (its frame and front). A door in a one-column side part hinges on the outer side.
  function partCtx(S, part, z, extra = null) {
    const sided = part.role !== 'main' && !!part.side;
    const cx = (part.x0 + part.x1) / 2;
    return {
      piece: S.piece, m: part.m, zf: z.zf, zIn: z.zIn, R: S.R, rnd: S.rnd, type: S.type, style: S.style, zFace: z.zf + 3,
      hingeLeft: (c) => (sided && c.colCount === 1 ? part.side === 'left' : (c.x0 + c.x1) / 2 <= cx + 0.5),
      ...extra,
    };
  }

  function addCompartments(ctx, cells) {
    for (const c of cells) if (c.kind !== 'void') addCompartment(ctx, c);
  }

  // One part's carcass inside its own box: side panels where its frame has them (a main part's are the desk's legs;
  // a wing's inner side only encloses its storage), a top board if the frame has one, the inner frame, back and plinth.
  // `mat` replaces every wood key (plastic cases). `opt` (design 2026-11-06 §4.4): top (default true) draws the top
  // board; plinth (default true) the plinth runs; kickIn (default 1.2) the kick's set-back; closed draws closed 「なし」
  // cells as storage (M4); leaves sets the boards behind them back (§4.1).
  function partCarcass(S, part, own, z, mat = null, opt = {}) {
    const { B, rnd } = S;
    const k = (key) => mat ?? key;
    const { m, x0, x1, y0, y1 } = part;
    const { zb, zIn, zf } = z;
    const yt = y1 - m.top;
    if (m.left > 0.05) B(k('wood')).box(x0, y0, part.side === 'left' ? part.z0 : zb, x0 + m.left, yt, zf, 0, rnd(), rnd());
    if (m.right > 0.05) B(k('wood')).box(x1 - m.right, y0, part.side === 'right' ? part.z0 : zb, x1, yt, zf, 0, rnd(), rnd());
    if (m.top > 0.05 && opt.top !== false) B(k('wood')).box(x0, yt, zb, x1, y1, zf, 0, rnd(), rnd());
    const layout = carcassLayout(opt.closed ? closedVoidCells(own) : own, m, x1 - x0, y1 - y0, part);
    const frame = opt.leaves?.length ? splitForLeaves(layout.frame, opt.leaves, zf) : layout.frame;
    if (frame !== layout.frame) S.piece.setBack = (S.piece.setBack ?? 0) + frame.filter((r) => r.z1 != null).length;
    for (const r of frame) B(k('wood')).box(r.x0, r.y0, zIn, r.x1, r.y1, r.z1 ?? zf, 0, rnd(), rnd());
    for (const r of layout.back) B(k('inner')).box(r.x0, r.y0, zb, r.x1, r.y1, zIn, 0, rnd(), rnd());
    if (m.bottom > 0.05 && opt.plinth !== false) {
      const bb = Math.min(1.8, m.bottom);
      for (const run of layout.plinth) {
        B(k('wood')).box(run.x0, y0 + m.bottom - bb, zIn, run.x1, y0 + m.bottom, zf, 0, rnd(), rnd());
        if (m.bottom - bb > 0.3) B(k('kick')).box(run.x0, y0, zIn, run.x1, y0 + m.bottom - bb, zf - (opt.kickIn ?? 1.2));
      }
    }
  }

  // A counter (design 2026-11-06 §4.3, M5) from model.counterLayout (piece cm): the slab round the bowl's opening, the
  // bowl (floor, four walls, the drain), the faucet, the cooktop with its burner rings and the grill window. Body meshes.
  // env: { B, rnd, piece, zf (the front the grill window sits on), kickZ (for debugShapes) }.
  function addCounterTop(env, L) {
    const { B, rnd, piece } = env;
    const slab = B(L.kind === 'kitchen' ? 'counter' : 'ceramic');
    const s = L.sink;
    if (!s) slab.box(L.x0, L.y0, L.z0, L.x1, L.y1, L.z1, 0, rnd(), rnd());
    else {
      slab
        .box(L.x0, L.y0, L.z0, L.x1, L.y1, s.z0, 0, rnd(), rnd())     // behind the opening
        .box(L.x0, L.y0, s.z1, L.x1, L.y1, L.z1, 0, rnd(), rnd())     // in front of it
        .box(L.x0, L.y0, s.z0, s.x0, L.y1, s.z1, 0, rnd(), rnd())     // left of it
        .box(s.x1, L.y0, s.z0, L.x1, L.y1, s.z1, 0, rnd(), rnd());    // right of it
      const t = 0.8;
      const o = 0.05;                                                // the walls' outer faces sit 0.05 inside the slab
      const top = L.y1 - 0.1;
      B(L.kind === 'kitchen' ? 'rail' : 'ceramic')
        .box(s.x0, s.y - t, s.z0, s.x1, s.y, s.z1)                                 // floor
        .box(s.x0 - o, s.y, s.z0 - o, s.x0 - o + t, top, s.z1 + o)                 // walls: left, right, back, front
        .box(s.x1 + o - t, s.y, s.z0 - o, s.x1 + o, top, s.z1 + o)
        .box(s.x0 - o + t, s.y, s.z0 - o, s.x1 + o - t, top, s.z0 - o + t)
        .box(s.x0 - o + t, s.y, s.z1 + o - t, s.x1 + o - t, top, s.z1 + o);
      const d = s.drain;
      B('rail').geometry(unitCyl, placeM(d.x, s.y + 0.03, d.z, d.r + 0.8, 0.06, d.r + 0.8));
      B('pullDark').geometry(unitCyl, placeM(d.x, s.y + 0.06, d.z, d.r, 0.12, d.r));
    }
    const fa = L.faucet;
    if (fa) {
      const b = B('rail');
      if (fa.type === 'gooseneck') {                                  // kitchen: its top is fa.y1 (110.2)
        const ya = fa.y1 - 1.2;                                       // the spout's axis
        b.geometry(unitCyl, placeM(fa.x, fa.y0 + 0.3, fa.z, 2.6, 0.6, 2.6))                                // escutcheon
          .geometry(unitCyl, placeM(fa.x, (fa.y0 + ya - 0.6) / 2, fa.z, 1.8, ya - 0.6 - fa.y0, 1.8))        // column
          .geometry(unitSphere, placeM(fa.x, ya - 0.6, fa.z, 1.8, 1.8, 1.8))                               // elbow
          .geometry(unitCyl, placeM(fa.x, ya, fa.z + fa.reach / 2, 1.2, fa.reach, 1.2, Math.PI / 2, 0, 0)) // spout
          .geometry(unitCyl, placeM(fa.x, ya - 3, fa.z + fa.reach, 1.1, 6, 1.1))                           // nozzle, 6 down
          .box(fa.x + 1.8, ya - 9, fa.z - 0.5, fa.x + 3, ya - 4, fa.z + 0.5);                              // lever
      } else if (fa.type === 'wall') {                                // vanity with its cabinet: out of the cabinet's band
        b.geometry(unitCyl, placeM(fa.x, fa.y0, fa.z + fa.reach / 2, 1.1, fa.reach, 1.1, Math.PI / 2, 0, 0))
          .geometry(unitCyl, placeM(fa.x, fa.y0 - 1, fa.z + fa.reach - 1, 1, 2, 1))                       // nozzle, 2 down
          .box(fa.x - 0.8, fa.y0 + 1.1, fa.z + 0.5, fa.x + 0.8, fa.y1, fa.z + 4.5);                       // lever, top 92.5
      } else {                                                        // vanity without it: on the deck behind the basin
        const ya = fa.y0 + 12;
        b.geometry(unitCyl, placeM(fa.x, fa.y0 + 0.3, fa.z, 2.2, 0.6, 2.2))
          .geometry(unitCyl, placeM(fa.x, fa.y0 + 6.5, fa.z, 1.5, 13, 1.5))
          .geometry(unitCyl, placeM(fa.x, ya, fa.z + fa.reach / 2, 1.1, fa.reach, 1.1, Math.PI / 2, 0, 0))
          .geometry(unitCyl, placeM(fa.x, ya - 1.25, fa.z + fa.reach, 1, 2.5, 1))
          .box(fa.x - 0.6, fa.y0 + 13, fa.z - 0.6, fa.x + 0.6, fa.y1, fa.z + 3);                           // lever, top 100.5
      }
    }
    const c = L.cooktop;
    if (c) {
      B('cooktop').box(c.x0, L.y1 - 0.3, c.z0, c.x1, L.y1 + 0.6, c.z1);          // the slab's top face is hidden in it
      for (const r of c.burners) B('wire').geometry(unitRing, placeM(r.x, L.y1 + 0.68, r.z, r.r, r.r, 1, -Math.PI / 2, 0, 0));
    }
    const g = L.grill;
    if (g) B('cooktop').box(g.x0, g.y0, env.zf + PROUD, g.x1, g.y1, env.zf + PROUD + 0.15);   // on グリル's closed panel
    piece.counter = {
      kind: L.kind, sink: s, faucet: fa, cooktop: c && { x0: c.x0, x1: c.x1, z0: c.z0, z1: c.z1 },
      rings: c ? c.burners.length : 0, grill: g, kickZ: env.kickZ ?? null,
    };
    piece.extent.z1 = Math.max(piece.extent.z1, L.z1);
    piece.extent.y1 = Math.max(piece.extent.y1, fa?.y1 ?? 0);
  }

  // Bag hooks on the right side panel's outer face (M11, ランドセルラック; design 2026-11-06 §4.9): drawn only — body
  // meshes, no cell, no tap; the front views do not draw them.
  function addSideHooks(env, W, D, H, n) {
    const { B, piece } = env;
    const y = (H * 2) / 3;
    for (let i = 0; i < n; i++) {
      const z = -D / 2 + (D * (i + 1)) / (n + 1);
      B('metal')
        .box(W / 2, y - 1.6, z - 0.9, W / 2 + 0.3, y + 1.6, z + 0.9)                                  // plate
        .geometry(unitCyl, placeM(W / 2 + 2.05, y - 0.8, z, 0.35, 3.5, 0.35, 0, 0, Math.PI / 2))      // arm along +x
        .geometry(unitCyl, placeM(W / 2 + 3.8, y - 0.1, z, 0.35, 1.4, 0.35))                          // upturned tip
        .geometry(unitSphere, placeM(W / 2 + 3.8, y + 0.6, z, 0.45, 0.45, 0.45));                     // ball
    }
    piece.extent.x1 = Math.max(piece.extent.x1, W / 2 + 4.3);
    piece.hooks = n;
  }

  // Desk wagon: a closed drawer unit on four small casters, with a gap under its body. Returns where the casters
  // stand ({ x, z } cm).
  function wagonBody(S, part, own, z) {
    const { B, rnd } = S;
    const { m, x0, x1, y0, y1 } = part;
    const { zb, zIn, zf } = z;
    const under = y0 + clamp(m.bottom - 2, 1, 6); // underside of the body
    const yt = y1 - m.top;
    B('wood')
      .box(x0, under, zb, x0 + m.left, yt, zf, 0, rnd(), rnd())
      .box(x1 - m.right, under, zb, x1, yt, zf, 0, rnd(), rnd())
      .box(x0, yt, zb, x1, y1, zf, 0, rnd(), rnd())
      .box(x0 + m.left, under, zb, x1 - m.right, y0 + m.bottom, zf, 0, rnd(), rnd());
    const layout = carcassLayout(own, m, x1 - x0, y1 - y0, part);
    for (const r of layout.frame) B('wood').box(r.x0, r.y0, zIn, r.x1, r.y1, zf, 0, rnd(), rnd());
    for (const r of layout.back) B('inner').box(r.x0, r.y0, zb, r.x1, r.y1, zIn, 0, rnd(), rnd());
    const r = clamp((under - y0) * 0.36, 0.6, 1.8);
    const inset = Math.max(2.4, r + 1.2);
    const spots = [];
    for (const x of [x0 + inset, x1 - inset]) {
      for (const zc of [zb + inset, zf - inset]) {
        addCaster(B, x, y0, zc, r, under);
        spots.push({ x, z: zc });
      }
    }
    return spots;
  }

  // Desk side rack: open-sided wooden shelves — corner posts, a board under every row and over the top, a thin back.
  function openRack(S, part, own, z) {
    const { B, rnd } = S;
    const { m, x0, x1, y0, y1 } = part;
    const { zb, zIn, zf } = z;
    const p = clamp(Math.max(m.left, m.right) * 1.4, 1.6, 3); // post section
    for (const px of [x0, x1 - p]) for (const pz of [zb, zf - p]) B('wood').box(px, y0, pz, px + p, y1, pz + p, 0, rnd(), rnd());
    const xa = x0 + 0.15;
    const xb = x1 - 0.15;
    const yb = y0 + m.bottom;
    const yt = y1 - m.top;
    B('wood').box(xa, yt, zb + 0.15, xb, y1 - 0.1, zf - 0.15, 0, rnd(), rnd());
    B('wood').box(xa, yb - Math.min(1.8, m.bottom), zb + 0.15, xb, yb, zf - 0.15, 0, rnd(), rnd());
    const layout = carcassLayout(own, m, x1 - x0, y1 - y0, part);
    const xin0 = x0 + m.left;
    const xin1 = x1 - m.right;
    for (const r of layout.frame) {
      // shelf boards run out to the posts; column dividers keep their own width
      const rx0 = r.x0 <= xin0 + 1e-6 ? xa : r.x0;
      const rx1 = r.x1 >= xin1 - 1e-6 ? xb : r.x1;
      B('wood').box(rx0, r.y0, zIn, rx1, r.y1, zf - 0.15, 0, rnd(), rnd());
    }
    for (const r of layout.back) B('inner').box(r.x0, r.y0, zb + 0.3, r.x1, r.y1, zIn, 0, rnd(), rnd());
  }

  // Desk in parts mode (SPEC §13.3): each part from furnitureParts is its own carcass in its box — the main part's
  // side panels are the legs, pedestals and the L wing stand under the top, the wagon rolls on casters, side racks are
  // open shelves, the hutch stands on the top — and one top board covers the deskTop(f) rects.
  function buildDeskParts(S) {
    const { f, piece, B, rnd, W, D, cells } = S;
    const parts = model.furnitureParts(f);
    const top = model.deskTop(f);
    for (const part of parts) {
      const own = cells.filter((c) => c.part === part.key);
      const z = partDepth(part);
      if (part.role === 'rack') openRack(S, part, own, z);
      else if (part.role === 'wagon') wagonBody(S, part, own, z);
      else partCarcass(S, part, own, z);
      addCompartments(partCtx(S, part, z), own);
    }
    // the top board: 1.2 cm over its outer edges (not into a side rack) and 2.2 cm over the front, like the v1 desk
    const e = piece.extent;
    const oL = parts.some((q) => q.role === 'rack' && q.side === 'left') ? 0 : 1.2;
    const oR = parts.some((q) => q.role === 'rack' && q.side === 'right') ? 0 : 1.2;
    const [a, w] = top.rects;
    const mx0 = a.x0 - oL;
    const mx1 = a.x1 + oR;
    const zj = a.z1 + 2.2; // the main board's front edge, where an L wing's board joins it
    const uo = rnd();
    const vo = rnd();
    // with a wing, only the main board's side faces come from box(), the rest is drawn below
    B('wood').box(mx0, top.y0, a.z0, mx1, top.y1, zj, w ? 4 | 8 | 16 | 32 : 0, uo, vo);
    e.x0 = Math.min(e.x0, mx0);
    e.x1 = Math.max(e.x1, mx1);
    e.z1 = Math.max(e.z1, zj);
    if (!w) return [{ x0: -W / 2, z0: -D / 2, x1: W / 2, z1: a.z1 }];
    // the L wing's own board in front of it (its back face is in the joint too), the grain running on from the main
    // board's (box UVs: u along x from the box's x0, v from its front edge back)
    const left = parts.find((q) => q.role === 'wing')?.side === 'left';
    const wx0 = w.x0 - (left ? oL : 1.2);
    const wx1 = w.x1 + (left ? 1.2 : oR);
    // the main board's top, bottom and back in two pieces split at the wing's inner edge (xi) and its front face only
    // beside the wing, all with box()'s mapping for the whole board: every edge along the joint then has the same two
    // vertices on both sides. A face left inside the joint ties in depth with the top surfaces, and an edge shared only
    // in part leaves pixel cracks; either shows along the seam as a dotted line.
    const xi = left ? wx1 : wx0;
    const { y0, y1 } = top;
    const z0 = a.z0;
    const flat = mx1 - mx0 >= zj - z0; // box() runs u along a face's longer side
    const wide = mx1 - mx0 >= y1 - y0;
    const uvTop = (x, y, z) => (flat ? [uo + x - mx0, vo + zj - z] : [uo + zj - z, vo + x - mx0]);
    const uvBottom = (x, y, z) => (flat ? [uo + x - mx0, vo + z - z0] : [uo + z - z0, vo + x - mx0]);
    const uvBack = (x, y) => (wide ? [uo + mx1 - x, vo + y - y0] : [uo + y - y0, vo + mx1 - x]);
    const uvFront = (x, y) => (wide ? [uo + x - mx0, vo + y - y0] : [uo + y - y0, vo + x - mx0]);
    const wood = B('wood');
    for (const [p0, p1] of [[mx0, xi], [xi, mx1]]) {
      if (p1 - p0 < 1e-4) continue;
      wood.quad([p0, y1, zj], [p1, y1, zj], [p1, y1, z0], [p0, y1, z0], 0, 1, 0, uvTop);
      wood.quad([p0, y0, z0], [p1, y0, z0], [p1, y0, zj], [p0, y0, zj], 0, -1, 0, uvBottom);
      wood.quad([p1, y0, z0], [p0, y0, z0], [p0, y1, z0], [p1, y1, z0], 0, 0, -1, uvBack);
    }
    const [fx0, fx1] = left ? [xi, mx1] : [mx0, xi];
    if (fx1 - fx0 > 1e-4) wood.quad([fx0, y0, zj], [fx1, y0, zj], [fx1, y1, zj], [fx0, y1, zj], 0, 0, 1, uvFront);
    wood.box(wx0, y0, zj, wx1, y1, w.z1 + 2.2, 32, uo + wx0 - mx0, vo - (w.z1 - a.z1));
    e.z1 = Math.max(e.z1, w.z1 + 2.2);
    // floor shadow: the band under the main top, split where the wing joins it, plus the wing; joined edges seamless
    const xs = [-W / 2];
    for (const x of [w.x0, w.x1, W / 2]) if (x > xs[xs.length - 1] + 0.01) xs.push(x);
    const rects = [];
    for (let i = 0; i + 1 < xs.length; i++) {
      const wing = xs[i] >= w.x0 - 0.01 && xs[i + 1] <= w.x1 + 0.01;
      rects.push({ x0: xs[i], z0: -D / 2, x1: xs[i + 1], z1: a.z1, shared: (i > 0 ? 1 : 0) | (i + 2 < xs.length ? 2 : 0) | (wing ? 8 : 0) });
    }
    rects.push({ x0: w.x0, z0: a.z1, x1: w.x1, z1: w.z1, shared: 4 });
    return rects;
  }

  // すのこベッド: legs (a middle pair on long beds), side rails, a slatted deck on ledges, the headboard at the +x end
  // like `bed`, bedding on the slats; nothing closes the space under the deck. With a 宮棚 (a parts bed) the bed is
  // drawn in its main part's box (mattress top bedTop) with a foot-like end at +x, and the 宮棚 is the headboard.
  // (Without one, the main part is the whole box: the same numbers, rnd() and B() order as before.)
  function buildSlatBed(S) {
    const { piece, B, rnd, W, D } = S;
    const { main, miya, cells } = bedParts(S);
    const { m, x0, x1 } = main;
    const H = main.y1;                      // the mattress top
    const zb = -D / 2;
    const zf = D / 2;
    const deck = H - m.top;                 // top of the slats
    const leg = clamp(m.side * 1.4, 3, 7);
    const rh = clamp(deck * 0.3, 4, 11);    // rail height under the deck
    const rt = 2.4;
    const head = miya ? deck + 2.5 : H + 26;
    const ry = deck - rh;
    const xc = (x0 + x1) / 2;
    const long = x1 - x0 > 150;
    const hx0 = miya ? x1 - 0.5 - rt : x1 - leg / 2 - 1.3; // headboard faces (an end rail by the 宮棚)
    const hx1 = miya ? x1 - 0.5 : x1 - leg / 2 + 1.3;
    for (const z0 of [zb, zf - leg]) {
      B('wood').box(x0, 0, z0, x0 + leg, deck + 2.5, z0 + leg, 0, rnd(), rnd());
      B('wood').box(x1 - leg, 0, z0, x1, head, z0 + leg, 0, rnd(), rnd());
      if (long) B('wood').box(xc - leg / 2, 0, z0, xc + leg / 2, ry, z0 + leg, 0, rnd(), rnd());
    }
    B('wood')
      .box(x0 + leg, ry, zb, x1 - leg, deck + 2, zb + rt, 0, rnd(), rnd())
      .box(x0 + leg, ry, zf - rt, x1 - leg, deck + 2, zf, 0, rnd(), rnd())
      .box(x0 + 0.5, ry, zb + leg, x0 + 0.5 + rt, deck + 2, zf - leg, 0, rnd(), rnd())
      .box(hx0, ry, zb + leg, hx1, miya ? deck + 2 : head - 3, zf - leg, 0, rnd(), rnd());
    // slats across the bed on ledges along the rails, a centre beam under them
    const sx0 = x0 + 0.5 + rt + 0.3;
    const sx1 = hx0 - 0.3;
    const n = Math.max(3, Math.round((sx1 - sx0) / 11));
    const pitch = (sx1 - sx0) / n;
    const sw = Math.min(8, pitch * 0.68);
    for (let i = 0; i < n; i++) {
      const x = sx0 + (i + 0.5) * pitch;
      B('wood').box(x - sw / 2, deck - 1.5, zb + rt, x + sw / 2, deck, zf - rt, 0, rnd(), rnd());
    }
    B('inner')
      .box(sx0, deck - 3.5, zb + rt, sx1, deck - 1.5, zb + rt + 1.8)
      .box(sx0, deck - 3.5, zf - rt - 1.8, sx1, deck - 1.5, zf - rt)
      .box(sx0, deck - 7.5, -1.5, sx1, deck - 1.5, 1.5);
    if (long) B('inner').box(xc - 2, 0, -2, xc + 2, deck - 7.5, 2);
    addBedding(B, sx0 + 0.2, sx1 - 0.2, zb + rt + 0.4, zf - rt - 0.4, deck, H);
    piece.extent.y1 = Math.max(piece.extent.y1, head);
    addCompartments(partCtx(S, main, partDepth(main)), cells);
    if (miya) addMiya(S, miya);
    return [{ x0: -W / 2, z0: zb, x1: W / 2, z1: zf }];
  }

  // ロフトベッド: four tall posts, rails round the deck, slats, head and foot boards, guard rails with a gap for the
  // ladder at the −x end of the front, bedding on the deck; open below. The loft* helpers draw these parts for the
  // 二段ベッド too, in the order (rnd() and B()) the ロフトベッド has always drawn them.
  function buildLoftBed(S) {
    const { piece, B, rnd, W, D, H, m, cells } = S;
    const zb = -D / 2;
    const zf = D / 2;
    const p = clamp(m.side, 3, 6);              // post section
    const deck = H - m.top;                      // top of the space below
    const rh = clamp(m.top * 0.26, 5, 12);       // deck rails
    const rt = 2.4;
    const slat = deck + rh - 3.5;                // top of the slats
    const top = Math.max(slat + 4, Math.min(H - 8, slat + 14)); // mattress top
    loftPosts(S, p, H);
    loftRails(S, p, rt, deck, rh, H - 2);
    const { sx0, sx1 } = loftSlats(S, rt, slat);
    const ladder = loftLadderSpan(W, p);
    loftGuards(S, p, rt, [H - 3, (top + H) / 2 - 1.2], ladder.lx1, deck + rh);
    loftLadder(S, ladder, H - 2, deck + rh - 2);
    addBedding(B, sx0 + 0.2, sx1 - 0.2, zb + rt + 0.4, zf - rt - 0.4, slat, top);
    piece.extent.z1 = Math.max(piece.extent.z1, ladder.lz1);
    const part = model.furnitureParts(S.f)[0];
    addCompartments(partCtx(S, part, partDepth(part)), cells);
    return loftFeet(S, p, ladder);
  }

  // Posts p cm square at the four corners, from the floor to y1.
  function loftPosts(S, p, y1) {
    const { B, rnd, W, D } = S;
    for (const x0 of [-W / 2, W / 2 - p]) for (const z0 of [-D / 2, D / 2 - p]) B('wood').box(x0, 0, z0, x0 + p, y1, z0 + p, 0, rnd(), rnd());
  }

  // Rails round a deck from y (rh high, rt thick) along the back and the front between the posts, and the end boards
  // at −x and +x from y up to `end`.
  function loftRails(S, p, rt, y, rh, end) {
    const { B, rnd, W, D } = S;
    const zb = -D / 2;
    const zf = D / 2;
    B('wood')
      .box(-W / 2 + p, y, zb, W / 2 - p, y + rh, zb + rt, 0, rnd(), rnd())
      .box(-W / 2 + p, y, zf - rt, W / 2 - p, y + rh, zf, 0, rnd(), rnd())
      .box(-W / 2 + 0.5, y, zb + p, -W / 2 + 0.5 + rt, end, zf - p, 0, rnd(), rnd())
      .box(W / 2 - 0.5 - rt, y, zb + p, W / 2 - 0.5, end, zf - p, 0, rnd(), rnd());
  }

  // Slats (tops at `slat`) between the end boards, on a ledge along each rail; their x span.
  function loftSlats(S, rt, slat) {
    const { B, rnd, W, D } = S;
    const zb = -D / 2;
    const zf = D / 2;
    const sx0 = -W / 2 + 0.5 + rt + 0.3;
    const sx1 = W / 2 - 0.5 - rt - 0.3;
    const n = Math.max(3, Math.round((sx1 - sx0) / 11));
    const pitch = (sx1 - sx0) / n;
    for (let i = 0; i < n; i++) {
      const x = sx0 + (i + 0.5) * pitch;
      B('wood').box(x - pitch * 0.34, slat - 1.5, zb + rt, x + pitch * 0.34, slat, zf - rt, 0, rnd(), rnd());
    }
    B('inner')
      .box(sx0, slat - 3.5, zb + rt, sx1, slat - 1.5, zb + rt + 1.8)
      .box(sx0, slat - 3.5, zf - rt - 1.8, sx1, slat - 1.5, zf - rt);
    return { sx0, sx1 };
  }

  // Where the ladder stands: lw wide from the −x post along the front, its stiles 3 cm in front of the bed.
  function loftLadderSpan(W, p) {
    const lw = clamp(W * 0.19, 30, 42);
    const lx0 = -W / 2 + p + 1.5;
    return { lw, lx0, lx1: lx0 + lw };
  }

  // Guard rails at the heights gy: along the back, and along the front from the ladder to the head end; the guard's
  // end post by the ladder from y0 to the top.
  function loftGuards(S, p, rt, gy, lx1, y0) {
    const { B, rnd, W, D, H } = S;
    const zb = -D / 2;
    const zf = D / 2;
    for (const y of gy) {
      B('wood').box(-W / 2 + p, y, zb + 0.2, W / 2 - p, y + 2.6, zb + 0.2 + rt, 0, rnd(), rnd());
      B('wood').box(lx1, y, zf - 0.2 - rt, W / 2 - p, y + 2.6, zf - 0.2, 0, rnd(), rnd());
    }
    B('wood').box(lx1 - 3, y0, zf - 0.2 - rt, lx1, H - 0.4, zf - 0.2, 0, rnd(), rnd()); // guard end post
  }

  // The ladder: two stiles in front of the −x end up to `stile`, rungs up to reachY; sets the span's z (lz0, lz1).
  function loftLadder(S, ladder, stile, reachY) {
    const { B, rnd, D } = S;
    const { lw, lx0, lx1 } = ladder;
    const lz0 = D / 2 + 0.05;
    const lz1 = D / 2 + 3.05;
    for (const x of [lx0, lx1 - 3]) B('wood').box(x, 0, lz0, x + 3, stile, lz1, 0, rnd(), rnd());
    const rungs = Math.max(2, Math.round(reachY / 28));
    for (let i = 1; i <= rungs; i++) {
      B('wood').geometry(unitCyl, placeM((lx0 + lx1) / 2, (reachY * i) / rungs, (lz0 + lz1) / 2, 1.3, lw - 5.8, 1.3, 0, 0, Math.PI / 2));
    }
    Object.assign(ladder, { lz0, lz1 });
  }

  // Contact patches under the four posts and the ladder's stiles.
  function loftFeet(S, p, ladder) {
    const { W, D } = S;
    const zb = -D / 2;
    const zf = D / 2;
    const feet = [];
    for (const x of [-W / 2 + p / 2, W / 2 - p / 2]) for (const z of [zb + p / 2, zf - p / 2]) feet.push({ x, z, s: p / 2 + 0.5 });
    for (const x of [ladder.lx0 + 1.5, ladder.lx1 - 1.5]) feet.push({ x, z: (ladder.lz0 + ladder.lz1) / 2, s: 2 });
    return feet.map(({ x, z, s }) => ({ x0: x - s, z0: z - s, x1: x + s, z1: z + s, inset: 0.8, out: 5 }));
  }

  // ---- beds of 2026-11-05 (design §3, §4.6–§4.9): 跳ね上げ式, パイプ, 二段, and the 宮棚 of a parts bed

  // A bed's main part, its 宮棚 part (a parts bed only, else null) and the main part's cells. The bed itself is always
  // drawn from the main part's box (mattress top = its y1 = model.bedTop), never from the 宮棚's cells.
  function bedParts(S) {
    const parts = model.furnitureParts(S.f);
    const main = parts.find((q) => q.role === 'main') ?? parts[0];
    const miya = model.isPartsBed(S.f) ? parts.find((q) => q.role === 'miya') ?? null : null;
    return { main, miya, cells: miya ? S.cells.filter((c) => c.part === main.key) : S.cells };
  }

  // 収納ベッド / チェストベッド with a 宮棚 (style bed, model.isPartsBed): the v1 bed (end boards, rims, deck board,
  // bedding, the frame, drawers) drawn on the main part, its +x end as low as the foot end, plus the 宮棚 (addMiya).
  // Without a 宮棚 a bed stays on the v1 path in buildPiece.
  function buildPartsBoxBed(S) {
    const { piece, B, rnd, W } = S;
    const { main, miya, cells } = bedParts(S);
    const { m, x0, x1 } = main;
    const H = main.y1;
    const z = partDepth(main);
    const { zb, zIn, zf } = z;
    const xin0 = x0 + m.left;
    const xin1 = x1 - m.right;
    const deck = H - m.top;
    const rim = Math.min(H - 2, deck + 6);
    const head = miya ? rim : H + 26;
    B('wood').box(x0, 0, zb, xin0, rim, zf, 0, rnd(), rnd());
    B('wood').box(xin1, 0, zb, x1, head, zf, 0, rnd(), rnd());
    B('wood').box(xin0, deck, zf - 2.2, xin1, rim, zf, 0, rnd(), rnd());
    B('wood').box(xin0, deck, zb, xin1, rim, zb + 2.2, 0, rnd(), rnd());
    B('inner').box(xin0, deck, zb + 2.2, xin1, deck + 1.2, zf - 2.2);
    piece.extent.y1 = Math.max(piece.extent.y1, head);
    addBedding(B, xin0 + 0.4, xin1 - 0.4, zb + 2.6, zf - 2.6, deck + 1.2, H);
    const layout = carcassLayout(cells, m, x1 - x0, H, main);
    for (const r of layout.frame) B('wood').box(r.x0, r.y0, zIn, r.x1, r.y1, zf, 0, rnd(), rnd());
    for (const r of layout.back) B('inner').box(r.x0, r.y0, zb, r.x1, r.y1, zIn, 0, rnd(), rnd());
    if (m.bottom > 0.05) {
      const bb = Math.min(1.8, m.bottom);
      for (const run of layout.plinth) {
        B('wood').box(run.x0, m.bottom - bb, zIn, run.x1, m.bottom, zf, 0, rnd(), rnd());
        if (m.bottom - bb > 0.3) B('kick').box(run.x0, 0, zIn, run.x1, m.bottom - bb, zf - 1.2);
      }
    }
    addCompartments(partCtx(S, main, z), cells);
    if (miya) addMiya(S, miya);
    return [{ x0: -W / 2, z0: zb, x1: W / 2, z1: zf }];
  }

  // 跳ね上げ式ベッド (design §4.6): a base box (end panels from the frame, a closed front, back and bottom, the
  // dividers of carcassLayout) whose lid cells are the compartments under the deck, a fixed rim round the deck and the
  // headboard at +x (or the 宮棚). The deck board with the mattress and bedding is one mover for every lid cell
  // (makeGroup, buildDeckLid), turning on the mattress's top-back edge: opening lifts its front edge by DECK_OPEN.
  // The hinge line sits rt + 0.4 cm in front of the back, more than the bedding above it leans back at 50°
  // (≤ 3.9 cm), so nothing swings behind the back line or into a wall; the front edge has 1.5 cm to clear the rim.
  // A void cell has no compartment: the front, back, bottom and deck close it.
  function buildLiftBed(S) {
    const { f, piece, B, rnd, W } = S;
    const { main, miya, cells } = bedParts(S);
    const { m, x0, x1 } = main;
    const top = main.y1;                         // the mattress top
    const z = partDepth(main);
    const { zb, zIn, zf } = z;
    const u = top - m.top;                       // top of the base box and of its compartments
    const xin0 = x0 + m.left;
    const xin1 = x1 - m.right;
    const ft = Math.min(1.8, Math.max(0.6, m.side * 0.45)); // the base box's front board
    const rt = clamp(m.side, 4, 5);              // rim round the deck
    const rimTop = Math.min(top - 4, u + 8);
    const dt = clamp(m.top * 0.11, 1.8, 3);      // deck board
    B('wood')
      .box(x0, 0, zb, xin0, u, zf, 0, rnd(), rnd())
      .box(xin1, 0, zb, x1, u, zf, 0, rnd(), rnd())
      .box(xin0, 0, zf - ft, xin1, u, zf, 0, rnd(), rnd());
    if (m.bottom > 0.05) B('wood').box(xin0, 0, zIn, xin1, m.bottom, zf - ft, 0, rnd(), rnd());
    B('inner').box(xin0, 0, zb, xin1, u, zIn, 0, rnd(), rnd());
    for (const r of carcassLayout(cells, m, x1 - x0, top, main).frame) {
      B('wood').box(r.x0, r.y0, zIn, r.x1, r.y1, zf - ft, 0, rnd(), rnd());
    }
    // the rim: back and front between the ends, the foot end, and the head end or the headboard
    const head = miya ? rimTop : top + 26;
    B('wood')
      .box(x0 + rt, u, zb, x1 - rt, rimTop, zb + rt, 0, rnd(), rnd())
      .box(x0 + rt, u, zf - rt, x1 - rt, rimTop, zf, 0, rnd(), rnd())
      .box(x0, u, zb, x0 + rt, rimTop, zf, 0, rnd(), rnd())
      .box(x1 - rt, u, zb, x1, head, zf, 0, rnd(), rnd());
    piece.extent.y1 = Math.max(piece.extent.y1, head);
    // the deck: body meshes (cellId null) in the shared mover, whose origin is the hinge line
    const mx0 = x0 + rt + 0.4;
    const mx1 = x1 - rt - 0.4;
    const mz0 = zb + rt + 0.4;
    const mz1 = zf - rt - 1.5;
    const mover = new THREE.Group();
    mover.position.set(0, top * CM, mz0 * CM);
    piece.root.add(mover);
    const d = batchMap();
    d.get('inner').box(mx0, u, mz0, mx1, u + dt, mz1, 0, rnd(), rnd());
    addBedding(d.get, mx0, mx1, mz0, mz1, u + dt, top);
    for (const [key, batch] of d.map) {
      const geo = batch.build();
      if (!geo) continue;
      piece.geos.push(geo);
      const mesh = new THREE.Mesh(geo, piece.mats.get(key));
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.position.set(0, -top * CM, -mz0 * CM);
      mesh.userData = { fid: f.id, cellId: null, part: 'body' };
      mover.add(mesh);
      piece.solidMeshes.push(mesh);
    }
    const group = makeGroup(mover, (k) => {
      mover.rotation.x = -k * DECK_OPEN;
    });
    // Where the opened deck's front edges are (cm; dy, dz from the hinge line, turned by DECK_OPEN): the bedding's top
    // front edge and the deck board's bottom one. The lift counts from the hinge, not from the compartments' tops, and
    // lifted the edges stand well behind the front, so framing (inView) checks them where they are.
    const at = (dy, dz) => ({
      y: top + dy * Math.cos(DECK_OPEN) + dz * Math.sin(DECK_OPEN),
      z: mz0 + dz * Math.cos(DECK_OPEN) - dy * Math.sin(DECK_OPEN),
    });
    const edges = [at(5.4, mz1 + 1 - mz0), at(u - top, mz1 - mz0)];
    addCompartments(partCtx(S, main, z, { deck: { group, front: ft, lift: (mz1 - mz0) * Math.sin(DECK_OPEN), edges } }), cells);
    if (miya) addMiya(S, miya);
    return [{ x0: -W / 2, z0: zb, x1: W / 2, z1: zf }];
  }

  // A compartment under a 跳ね上げ deck (ctx.deck from buildLiftBed): the deck is its lid, shared with the other lid
  // cells (joinGroup). The base box's front stays where it is, so its hit plane keeps working while open (keepHit);
  // a horizontal plane over the compartment keeps taps into it on this cell. No hinge: fitLid leaves it alone.
  function buildDeckLid(ctx, cs) {
    const { piece, zf, zIn } = ctx;
    const c = cs.cell;
    const deck = ctx.deck;
    joinGroup(cs, deck.group);
    cs.amount = -DECK_OPEN;
    cs.keepHit = true;
    cs.lift = deck.lift;
    cs.liftEdges = deck.edges;
    piece.lift = Math.max(piece.lift, deck.lift);
    const cx = (c.x0 + c.x1) / 2;
    cs.front.set(cx * CM, ((c.y0 + c.y1) / 2) * CM, zf * CM);
    cs.glowPos.set(cx * CM, ((c.y0 + c.y1) / 2) * CM, (zf + 0.06) * CM);
    const z1 = zf - deck.front;
    cs.volumeBox = [c.x0 + 0.6, c.y0 + 0.6, zIn + 0.4, c.x1 - 0.6, c.y1 - 0.6, z1 - 0.4];
    const plane = new THREE.Mesh(unitPlane, hitMat);
    plane.visible = false;
    plane.rotation.x = -Math.PI / 2;
    plane.scale.set((c.x1 - c.x0) * CM, (z1 - zIn) * CM, 1);
    plane.position.set(cx * CM, (c.y1 - 0.3) * CM, ((zIn + z1) / 2) * CM);
    plane.userData = { fid: cs.pieceId, cellId: cs.id, part: 'inside', hit: true, cs };
    piece.root.add(plane);
  }

  // 床板下のふたのベッド (style lidbed, design 2026-11-12 §3.1: 床板下収納ベッド, フタ式収納ベッド, チェストベッド（長物収納）,
  // 畳ベッド), drawn from model.lidBedLayout like the 跳ね上げ bed: the base box, the rim round the deck, the headboard at
  // +x (the 宮棚 instead; neither where the preset says headboard: false) and one deck mover (the deck board with the
  // mattress and bedding, or with tatami mats on look tatami) that every ふた of the top row lifts. Under the deck it
  // differs: the drawers at the front are real ones, `drawerDepth` deep, with a partition behind them, and a ふた's
  // compartment is the space behind that (the whole depth in a bed without drawers), between dividers at its cell's
  // edges. A fixed cover board lies over all that is no ふた's compartment, so the lifted deck shows those compartments
  // and nothing else; the walls end under it. In front a ふた's cell is a band of the fixed frame (its tap target,
  // with the rim above it); a ふた without a compartment and a 「なし」 cell are closed boards.
  // The deck turns on the mattress's top-back edge as the 跳ね上げ bed's does (nothing swings behind the back line or
  // past the ends, so not into a wall, the headboard or the 宮棚); the gap at its front is as wide as its lowest edge
  // swings forward before it has risen past the rim.
  function buildLidBed(S) {
    const { f, piece, B, rnd, W, type } = S;
    const { main, miya, cells } = bedParts(S);
    const { m, x0, x1 } = main;
    const preset = model.PRESETS[type] ?? {};
    const tatami = preset.look === 'tatami';
    const lay = model.lidBedLayout(f) ?? { drawerDepth: null, lids: [], closed: [] };
    const top = main.y1;                         // the mattress top (the mats' on a 畳ベッド)
    const z = partDepth(main);
    const { zb, zIn, zf } = z;
    const u = top - m.top;                       // top of the base box, where the cells end
    const xin0 = x0 + m.left;
    const xin1 = x1 - m.right;
    const ft = Math.min(1.8, (zf - zb) * 0.2);   // the front board (the model's LID_FRONT)
    const pt = 1.5;                              // the partition behind the drawers (its LID_PARTITION)
    const rt = clamp(m.side, 4, 5);              // rim round the deck
    const rimTop = tatami ? Math.max(u, top - 1.2) : Math.min(top - 4, u + 8);  // a mat lies in its frame, just out of it
    const dt = Math.min(clamp(m.top * 0.11, 1.8, 3), m.top * 0.5);              // deck board
    const dd = lay.drawerDepth;                  // null: no drawer
    const bay = dd == null ? zIn : Math.max(zIn, zf - dd);                      // the back of the drawers' space
    const open = new Map(lay.lids.map((q) => [q.id, q]));
    const fixed = (c) => c.kind === 'lid' || c.kind === 'void';
    const plain = cells.every(fixed);            // nothing opens at the front: one closed board, as on the 跳ね上げ bed
    // walls under the deck end below the cover board (where the deck never lifts there is none)
    const yw = open.size ? u - Math.min(1.2, (u - m.bottom) * 0.2) : u;
    B('wood')
      .box(x0, 0, zb, xin0, u, zf, 0, rnd(), rnd())
      .box(xin1, 0, zb, x1, u, zf, 0, rnd(), rnd());
    B('inner').box(xin0, 0, zb, xin1, u, zIn, 0, rnd(), rnd());
    if (plain) {
      B('wood').box(xin0, 0, zf - ft, xin1, u, zf, 0, rnd(), rnd());
      if (m.bottom > 0.05) B('wood').box(xin0, 0, zIn, xin1, m.bottom, zf - ft, 0, rnd(), rnd());
    } else {
      // a frame round the drawers: the bottom board, rails and dividers as deep as the drawers' space, and a board
      // in every cell that does not open
      if (m.bottom > 0.05) B('wood').box(xin0, 0, zIn, xin1, m.bottom, zf, 0, rnd(), rnd());
      for (const r of carcassLayout(closedVoidCells(cells), m, x1 - x0, top, main).frame) {
        B('wood').box(r.x0, r.y0, bay, r.x1, r.y1, zf, 0, rnd(), rnd());
      }
      for (const c of cells) if (fixed(c)) B('wood').box(c.x0, c.y0, zf - ft, c.x1, c.y1, zf, 0, rnd(), rnd());
      if (bay - pt > zIn) B('wood').box(xin0, m.bottom, bay - pt, xin1, yw, bay, 0, rnd(), rnd());
    }
    if (open.size) {
      // left to right along the top row: a wall in each gap that has a compartment beside it, and the cover over
      // everything but the compartments (and a top-row drawer's own space, which stays open under the deck)
      const lz1 = lay.lids[0].z1;
      const zc = zf - ft;
      const cover = (xa, xb, za, zz) => B('wood').box(xa, yw, za, xb, u, zz, 0, rnd(), rnd());
      let x = xin0;
      let beside = false;
      for (const c of [...cells.filter((q) => q.row === 0), null]) {
        const q = c ? open.get(c.id) ?? null : null;
        const gx = c ? c.x0 : xin1;
        if (beside || q) B('wood').box(x, m.bottom, zIn, gx, yw, lz1, 0, rnd(), rnd());
        cover(x, gx, zIn, plain ? zc : bay);     // in front of that the frame's own divider reaches the deck
        if (!c) break;
        if (q) cover(c.x0, c.x1, q.z1, zc);
        else cover(c.x0, c.x1, zIn, fixed(c) ? zc : bay);
        x = c.x1;
        beside = !!q;
      }
    }
    // the rim: back and front between the ends, the foot end, and the head end or the headboard
    const head = miya || preset.headboard === false ? rimTop : top + 26;
    B('wood')
      .box(x0 + rt, u, zb, x1 - rt, rimTop, zb + rt, 0, rnd(), rnd())
      .box(x0 + rt, u, zf - rt, x1 - rt, rimTop, zf, 0, rnd(), rnd())
      .box(x0, u, zb, x0 + rt, rimTop, zf, 0, rnd(), rnd())
      .box(x1 - rt, u, zb, x1, head, zf, 0, rnd(), rnd());
    piece.extent.y1 = Math.max(piece.extent.y1, head);
    // the deck: body meshes (cellId null) in the shared mover, whose origin is the hinge line. Its lowest front edge
    // (`thick` below the hinge, `room − gap` in front of it) first swings forward as it rises: by `swing` at most
    // before it is above the rim, if it starts that far behind it.
    const mx0 = x0 + rt + 0.4;
    const mx1 = x1 - rt - 0.4;
    const mz0 = zb + rt + 0.4;
    const thick = top - u;
    const room = zf - rt - mz0;
    const swing = room - Math.sqrt(Math.max(0, room * room - Math.max(0, thick * thick - (top - rimTop) ** 2)));
    const gap = Math.max(tatami ? 0.6 : 1.5, swing + 0.05);
    const mz1 = zf - rt - gap;
    const mover = new THREE.Group();
    mover.position.set(0, top * CM, mz0 * CM);
    piece.root.add(mover);
    const d = batchMap();
    d.get('inner').box(mx0, u, mz0, mx1, u + dt, mz1, 0, rnd(), rnd());
    if (tatami) piece.tatami = addTatami(d.get, mx0, mx1, mz0, mz1, u + dt, top);
    else addBedding(d.get, mx0, mx1, mz0, mz1, u + dt, top);
    for (const [key, batch] of d.map) {
      const geo = batch.build();
      if (!geo) continue;
      piece.geos.push(geo);
      const mesh = new THREE.Mesh(geo, piece.mats.get(key));
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.position.set(0, -top * CM, -mz0 * CM);
      mesh.userData = { fid: f.id, cellId: null, part: 'body' };
      mover.add(mesh);
      piece.solidMeshes.push(mesh);
    }
    const group = makeGroup(mover, (k) => {
      mover.rotation.x = -k * DECK_OPEN;
    });
    // where the opened deck's front edges are, for framing (see buildLiftBed): the top one (the bedding's, or the
    // mats') and the deck board's bottom one
    const at = (dy, dz) => ({
      y: top + dy * Math.cos(DECK_OPEN) + dz * Math.sin(DECK_OPEN),
      z: mz0 + dz * Math.cos(DECK_OPEN) - dy * Math.sin(DECK_OPEN),
    });
    const edges = [tatami ? at(0, mz1 - mz0) : at(5.4, mz1 + 1 - mz0), at(u - top, mz1 - mz0)];
    const bedLid = { group, lift: (mz1 - mz0) * Math.sin(DECK_OPEN), edges, boxes: open };
    // a drawer is as deep as its space, not as the bed (anything else that opens at the front ends there too: zIn)
    const own = dd == null ? cells : cells.map((c) => (c.kind === 'drawer' ? { ...c, z0: c.z1 - dd, depth: dd } : c));
    addCompartments(partCtx(S, main, z, { zIn: bay, bedLid }), own);
    // the rim above a ふた's band answers for it too: the band alone is a low strip to tap
    for (const q of lay.lids) {
      const hit = piece.cells.get(q.id)?.hit;
      if (!hit) continue;
      const y0 = (hit.position.y - hit.scale.y / 2) / CM;
      const y1 = Math.max((hit.position.y + hit.scale.y / 2) / CM, rimTop);
      hit.scale.y = (y1 - y0) * CM;
      hit.position.y = ((y0 + y1) / 2) * CM;
    }
    piece.lidBed = {
      top, u, rim: { top: rimTop, x0: x0 + rt, x1: x1 - rt, z0: zb + rt, z1: zf - rt }, head, cover: yw,
      hinge: { y: top, z: mz0 }, deck: { x0: mx0, x1: mx1, z0: mz0, z1: mz1 }, gap, swing,
      drawerDepth: dd, bay, lids: lay.lids.map((q) => q.id), closed: [...lay.closed],
    };
    if (miya) addMiya(S, miya);
    return [{ x0: -W / 2, z0: zb, x1: W / 2, z1: zf }];
  }

  // A ふた of a 床板下のふた bed (ctx.bedLid from buildLidBed). One with a compartment under the deck shares the deck with
  // the others (joinGroup), as buildDeckLid's do: its band of the front stays where it is, so its hit plane keeps
  // working while open (keepHit); its volume is model.lidBedLayout's box behind the drawers, a horizontal plane over
  // that keeps taps into it on this cell, and framing (inView) looks at the box's floor as well as at the lifted deck
  // (liftEdges). One without a compartment is a closed board: it selects (and keeps on a second tap), nothing moves —
  // a group of its own with no mover.
  function buildBedLid(ctx, cs) {
    const { piece, zf } = ctx;
    const c = cs.cell;
    const bed = ctx.bedLid;
    const q = bed.boxes.get(c.id) ?? null;
    const cx = (c.x0 + c.x1) / 2;
    cs.keepHit = true;
    cs.front.set(cx * CM, ((c.y0 + c.y1) / 2) * CM, zf * CM);
    cs.glowPos.set(cx * CM, ((c.y0 + c.y1) / 2) * CM, (zf + 0.06) * CM);
    if (!q) {
      joinGroup(cs, makeGroup(null, () => {}));
      cs.volumeBox = [cx, c.y0, zf, cx, c.y0, zf];   // nothing to fill
      return;
    }
    joinGroup(cs, bed.group);
    cs.amount = -DECK_OPEN;
    cs.lift = bed.lift;
    cs.liftEdges = [...bed.edges, { y: q.y0, z: q.z0 }, { y: q.y0, z: q.z1 }];
    piece.lift = Math.max(piece.lift, bed.lift);
    cs.volumeBox = [q.x0 + 0.6, q.y0 + 0.6, q.z0 + 0.4, q.x1 - 0.6, q.y1 - 0.6, q.z1 - 0.4];
    const plane = new THREE.Mesh(unitPlane, hitMat);
    plane.visible = false;
    plane.rotation.x = -Math.PI / 2;
    plane.scale.set((q.x1 - q.x0) * CM, (q.z1 - q.z0) * CM, 1);
    plane.position.set(cx * CM, (q.y1 - 0.3) * CM, ((q.z0 + q.z1) / 2) * CM);
    plane.userData = { fid: cs.pieceId, cellId: cs.id, part: 'inside', hit: true, cs };
    piece.root.add(plane);
  }

  // パイプベッド / 宮棚付きベッド (design §4.7): round legs on caps (a middle pair on long beds), side and end rails just
  // above the open ベッド下 cell (so boxes under the deck stay below them), a mesh deck level with the rails' tops, the
  // mattress and bedding; a headboard frame with vertical bars at +x, 16 cm above the mattress top (or the 宮棚), and
  // a lower foot frame at −x, 4 cm above it; everything metal in the furniture colour (the pipe material).
  function buildPipeBed(S) {
    const { piece, B, D } = S;
    const { main, miya, cells } = bedParts(S);
    const { m, x0, x1 } = main;
    const top = main.y1;
    const zb = -D / 2;
    const zf = D / 2;
    const u = top - m.top;                       // the cell's top
    const r = clamp(m.side * 0.6, 1.3, 2.1);     // legs (Ø ≈ 3.6 cm)
    const rr = r * 0.85;                         // rails
    const ry = u + 0.4 + rr;                     // rails' axis
    const deck = ry + rr;                        // top of the mesh deck
    const xs = [x0 + r, x1 - r];
    const zs = [zb + r, zf - r];
    const span = zs[1] - zs[0];
    const xc = (x0 + x1) / 2;
    const foot = top + 4;                        // top of the foot frame
    const head = miya ? deck + 1 : top + 16;     // top of the headboard frame (by a 宮棚: of the head legs)
    const pipe = B('pipe');
    const cap = 1.2;
    const legs = [];
    const leg = (x, z, y1) => {
      B('foot').geometry(unitCyl, placeM(x, cap / 2, z, r * 1.12, cap, r * 1.12));
      pipe.geometry(unitCyl, placeM(x, (cap + y1) / 2, z, r, y1 - cap, r));
      legs.push([x, z]);
    };
    for (const z of zs) {
      leg(xs[0], z, foot - r);
      leg(xs[1], z, miya ? head : head - r);
      if (x1 - x0 > 150) leg(xc, z, ry);
    }
    for (const z of zs) pipe.geometry(unitCyl, placeM(xc, ry, z, rr, xs[1] - xs[0], rr, 0, 0, Math.PI / 2));
    for (const x of xs) pipe.geometry(unitCyl, placeM(x, ry, 0, rr, span, rr, Math.PI / 2, 0, 0));
    wireShelf(pipe, xs[0], xs[1], zs[0], zs[1], deck, 1);
    // an end frame: a top pipe bent into the legs (a ball at each corner) and vertical bars down to the end rail
    const frame = (x, y) => {
      pipe.geometry(unitCyl, placeM(x, y, 0, r, span, r, Math.PI / 2, 0, 0));
      for (const z of zs) pipe.geometry(unitSphere, placeM(x, y, z, r, r, r));
      const n = Math.max(3, Math.round(span / 12));
      for (let i = 1; i < n; i++) pipe.geometry(unitCyl, placeM(x, (ry + y) / 2, zs[0] + (span * i) / n, r * 0.42, y - ry, r * 0.42));
    };
    frame(xs[0], foot - r);
    if (miya) {
      for (const z of zs) pipe.geometry(unitSphere, placeM(xs[1], head, z, r, r, r));
    } else {
      frame(xs[1], head - r);
      pipe.geometry(unitCyl, placeM(xs[1], top + 2, 0, rr * 0.8, span, rr * 0.8, Math.PI / 2, 0, 0));
      piece.extent.y1 = Math.max(piece.extent.y1, head);
    }
    addBedding(B, xs[0] + r + 0.4, xs[1] - r - 0.4, zb + 1.4, zf - 1.4, deck, top);
    addCompartments(partCtx(S, main, partDepth(main)), cells);
    const contact = legs.map(([x, z]) => ({ x0: x - r - 0.8, z0: z - r - 0.8, x1: x + r + 0.8, z1: z + r + 0.8, inset: 0.8, out: 4 }));
    if (miya) {
      addMiya(S, miya);
      contact.push({ x0: miya.x0, z0: zb, x1: miya.x1, z1: zf });
    }
    return contact;
  }

  // 二段ベッド (design §3, §4.8): the ロフトベッド's parts twice — four posts the full height (H = the top of the upper
  // guard), a lower deck at the top of the ベッド下 cell (u) and an upper one at u + 0.55·(H − u), each with rails,
  // end boards at ±x, slats on ledges and bedding; guard rails round the upper deck with a gap where the ladder at
  // the −x end of the front reaches it. Storage: the open cell under the lower deck.
  function buildBunkBed(S) {
    const { piece, B, W, D, H, m, cells } = S;
    const zb = -D / 2;
    const zf = D / 2;
    const p = clamp(m.side, 3, 6);              // post section
    const rt = 2.4;
    const u = H - m.top;                         // top of the space below
    const yu = u + 0.55 * (H - u);               // the upper deck
    const rh = clamp((yu - u) * 0.16, 6, 11);    // deck rails
    const slat0 = u + rh - 3.5;                  // tops of the slats
    const slat1 = yu + rh - 3.5;
    const top0 = Math.max(slat0 + 4, Math.min(yu - 25, slat0 + 13)); // mattress tops
    const top1 = Math.max(slat1 + 4, Math.min(H - 16, slat1 + 13));
    loftPosts(S, p, H);
    loftRails(S, p, rt, u, rh, Math.min(yu - 6, top0 + 9));
    loftRails(S, p, rt, yu, rh, H - 2);
    const { sx0, sx1 } = loftSlats(S, rt, slat0);
    loftSlats(S, rt, slat1);
    const ladder = loftLadderSpan(W, p);
    loftGuards(S, p, rt, [H - 3, (top1 + H) / 2 - 1.2], ladder.lx1, yu + rh);
    loftLadder(S, ladder, H - 2, yu + rh - 2);
    for (const [y0, y1] of [[slat0, top0], [slat1, top1]]) addBedding(B, sx0 + 0.2, sx1 - 0.2, zb + rt + 0.4, zf - rt - 0.4, y0, y1);
    piece.extent.z1 = Math.max(piece.extent.z1, ladder.lz1);
    const part = model.furnitureParts(S.f)[0];
    addCompartments(partCtx(S, part, partDepth(part)), cells);
    return loftFeet(S, p, ladder);
  }

  // The 宮棚 of a parts bed (design §4.9), in its part box at +x from the floor to H: the headboard's back at +x, an
  // end panel at −z, the top board, the shelf floor at the mattress top + 1.5 (the frame's bottom) and toward the
  // mattress the headboard below the shelf rising into a lip; in the bed's wood, on a パイプベッド a board (see
  // pieceMaterials). The shelf is open toward the mattress above the lip and at the +z end, which is the cell's front
  // (model.cellSpace runs to it, so boxes stand there like on any shelf); below the shelf the +z end is closed.
  // A target over the mattress side selects the shelf from the bed, a box standing in it answering instead (as the
  // front target does).
  function addMiya(S, part) {
    const { piece, B, rnd, cells } = S;
    const { m, x0, x1, y1 } = part;
    const z = partDepth(part);
    const { zb, zf } = z;
    const own = cells.filter((c) => c.part === part.key);
    const k = S.style === 'pipebed' ? 'board' : 'wood';
    const xi = x1 - m.right;                     // inner face of the back
    const yf = m.bottom;                         // the shelf floor's top
    const yt = y1 - m.top;                       // under the top board
    const ze = zb + m.back;                      // inner face of the end panel
    const ft = Math.min(1.8, yf);
    const lip = clamp((yt - yf) * 0.2, 2, 4);
    B(k)
      .box(xi, 0, zb, x1, yt, zf, 0, rnd(), rnd())
      .box(x0, yt, zb, x1, y1, zf, 0, rnd(), rnd())
      .box(x0, 0, zb, xi, yt, ze, 0, rnd(), rnd())
      .box(x0, 0, ze, x0 + m.left, yf + lip, zf, 0, rnd(), rnd())
      .box(x0 + m.left, yf - ft, ze, xi, yf, zf, 0, rnd(), rnd())
      .box(x0 + m.left, 0, zf - 1.5, xi, yf - ft, zf, 0, rnd(), rnd());
    addCompartments(partCtx(S, part, z), own);
    for (const c of own) {
      const cs = piece.cells.get(c.id);
      if (!cs) continue;
      const hit = new THREE.Mesh(unitPlane, hitMat);
      hit.visible = false;
      hit.rotation.y = -Math.PI / 2; // faces −x, the mattress
      hit.scale.set((c.z1 - c.z0) * CM, (c.y1 - c.y0) * CM, 1);
      hit.position.set((x0 - 0.12) * CM, ((c.y0 + c.y1) / 2) * CM, ((c.z0 + c.z1) / 2) * CM);
      hit.userData = { fid: cs.pieceId, cellId: cs.id, part: 'hit', hit: true, cs };
      piece.root.add(hit);
    }
  }

  // スチールラック: round posts at the corners on adjuster feet, a wire shelf under every row, collars where shelves
  // meet posts; no panels, thin metal dividers only where a row has columns. An open top row is the top shelf's own
  // surface (a 5段 rack has 5 shelves) and the posts end just above it; a top row with a rail, drawers or doors gets a
  // shelf over it too, at the posts' tops. Two preset flags (design 2026-11-06 §4.8, M10): `woodTop` (シューズラック)
  // closes the top row with a wooden board that holds things, the posts ending under it; `openVoid` (ランドリーラック)
  // leaves an all-「なし」 row without a wire shelf (the washer space reaches the floor) and stands the frame to H with
  // a top frame of four bars.
  function buildSteelRack(S) {
    const { B, rnd, W, D, H, m, cells } = S;
    const part = model.furnitureParts(S.f)[0];
    const zb = -D / 2;
    const zf = D / 2;
    const r = clamp(Math.min(W, D) * 0.03, 0.6, 1.25); // post radius (Ø ≈ 2.5 cm)
    const foot = clamp(m.bottom * 0.2, 0.6, 1.6);
    const px = [-W / 2 + r, W / 2 - r];
    const pz = [zb + r, zf - r];
    const rim = clamp(m.divider, 0.8, 2.6);
    const rows = [...new Map(cells.map((c) => [c.row, c])).values()];
    const pre = model.PRESETS[S.type] ?? {};
    const woodTop = pre.woodTop === true;        // シューズラック: a wooden board closes the top row and holds things
    const openVoid = pre.openVoid === true;      // ランドリーラック: nothing under the washer; the frame stands to H
    const allVoid = (row) => cells.every((c) => c.row !== row || c.kind === 'void');
    const open = !woodTop && rows.length > 0 && cells.every((c) => c.row !== 0 || c.kind === 'shelf' || c.kind === 'void');
    const top = woodTop ? H - m.top : openVoid ? H : open ? Math.min(H, rows[0].y0 + 3) : H; // the posts' tops
    const contact = [];
    for (const x of px) {
      for (const z of pz) {
        B('steel').geometry(unitCyl, placeM(x, (foot + top) / 2, z, r, top - foot, r));
        B('foot').geometry(unitCyl, placeM(x, foot / 2, z, r * 1.35, foot, r * 1.35));
        if (!woodTop) B('foot').geometry(unitCyl, placeM(x, top + 0.2, z, r * 1.05, 0.4, r * 1.05)); // (the board covers them)
        contact.push({ x0: x - 2, z0: z - 2, x1: x + 2, z1: z + 2, inset: 0.8, out: 4 });
      }
    }
    // (the piece's extent keeps the full height: the open top row is the space on the top shelf)
    S.piece.extent.y1 = Math.max(S.piece.extent.y1, top + 0.4);
    const levels = rows.filter((c) => !(openVoid && allVoid(c.row))).map((c) => c.y0);
    if (rows.length && !open && !woodTop) levels.push(Math.min(H, rows[0].y1 + rim));
    for (const y of levels) {
      wireShelf(B('steel'), -W / 2 + r * 0.3, W / 2 - r * 0.3, zb + r * 0.3, zf - r * 0.3, y, rim);
      for (const x of px) for (const z of pz) B('steel').geometry(unitCyl, placeM(x, y - rim / 2 - 0.5, z, r + 0.32, rim + 1.6, r + 0.32));
    }
    for (const c of cells) {
      // nothing over the open top shelf holds a divider, nor does a washer space
      if (c.col === 0 || (open && c.row === 0) || (openVoid && allVoid(c.row))) continue;
      const prev = cells.find((q) => q.row === c.row && q.col === c.col - 1);
      const x = prev ? (prev.x1 + c.x0) / 2 : c.x0;
      B('steel').box(x - 0.2, c.y0, zb + r, x + 0.2, c.y1, zf - r);
    }
    if (woodTop) B('topWood').box(-W / 2, H - m.top, zb, W / 2, H, zf, 0, rnd(), rnd());
    if (openVoid) {                                // the frame's top: two bars along the width, two along the depth
      const rb = r * 0.8;
      for (const z of pz) B('steel').geometry(unitCyl, placeM(0, H - rb, z, rb, px[1] - px[0], rb, 0, 0, Math.PI / 2));
      for (const x of px) B('steel').geometry(unitCyl, placeM(x, H - rb, 0, rb, pz[1] - pz[0], rb, Math.PI / 2, 0, 0));
    }
    S.piece.rack = { levels, postTop: top, woodTop: woodTop ? [H - m.top, H] : null, topBars: openVoid ? 4 : 0 };
    addCompartments(partCtx(S, part, partDepth(part)), cells);
    return contact;
  }

  // ハンガーラック: two pipe side frames on casters (a foot bar along the depth, vertical pipes at both ends, a bar over
  // the top), the top rail across the width at the top of the hanging space, wire shelves for shelf compartments;
  // painted metal in the furniture colour.
  function buildHangerRack(S) {
    const look = model.lookOf(S.f);                         // ハンガーラックの形 (design 2026-11-18); null: as shipped
    if (look) return buildHangerLook(S, look);
    const { B, W, D, H, m, cells } = S;
    const part = model.furnitureParts(S.f)[0];
    const zb = -D / 2;
    const zf = D / 2;
    const r = clamp(m.side * 0.5, 0.7, 1.4);              // pipe radius
    const wheel = clamp(m.bottom * 0.24, 1, 2.4);          // caster wheel radius
    const fr = r * 1.1;                                     // foot bar radius
    const footY = wheel * 2 + 0.6 + fr;                     // foot bar axis
    const railY = H - Math.max(r, m.top / 2);               // top bars and the top rail
    const xs = [-W / 2 + r, W / 2 - r];
    const inZ = Math.min(3, D * 0.12);
    const vz = [zb + inZ, zf - inZ];                        // vertical pipes
    const span = vz[1] - vz[0];
    const contact = [];
    for (const x of xs) {
      B('pipe').geometry(unitCyl, placeM(x, footY, 0, fr, D - 1, fr, Math.PI / 2, 0, 0));
      for (const z of [zb + 0.25, zf - 0.25]) B('foot').geometry(unitCyl, placeM(x, footY, z, fr * 1.04, 0.6, fr * 1.04, Math.PI / 2, 0, 0));
      for (const z of vz) {
        B('pipe').geometry(unitCyl, placeM(x, (footY + railY) / 2, z, r, railY - footY, r));
        B('pipe').geometry(unitSphere, placeM(x, railY, z, r, r, r));
      }
      B('pipe').geometry(unitCyl, placeM(x, railY, 0, r, span, r, Math.PI / 2, 0, 0));
      B('pipe').geometry(unitSphere, placeM(x, railY, 0, r * 1.3, r * 1.3, r * 1.3));
      for (const z of [zb + wheel + 0.6, zf - wheel - 0.6]) {
        addCaster(B, x, 0, z, wheel, footY - fr * 0.7);
        contact.push({ x0: x - 2.5, z0: z - 2.5, x1: x + 2.5, z1: z + 2.5, inset: 0.8, out: 4 });
      }
    }
    B('pipe').geometry(unitCyl, placeM(0, railY, 0, r, W - 2 * r, r, 0, 0, Math.PI / 2));
    for (const c of cells) {
      if (c.kind === 'hang' && c.row > 0) {
        // a lower rail (drawn by buildHang) is carried by a cross bar on each side frame
        for (const x of xs) B('pipe').geometry(unitCyl, placeM(x, c.y1 - 3.5, 0, r * 0.8, span, r * 0.8, Math.PI / 2, 0, 0));
      } else if (c.kind === 'shelf') {
        wireShelf(B('pipe'), c.x0 - r, c.x1 + r, vz[0] - r, vz[1] + r, c.y0, 1.5);
        if (c.y0 - 1.5 > footY + fr + 0.3) {
          for (const x of xs) B('pipe').geometry(unitCyl, placeM(x, c.y0 - 0.8, 0, r * 0.75, span, r * 0.75, Math.PI / 2, 0, 0));
        }
      }
    }
    addCompartments(partCtx(S, part, partDepth(part), { railZ: 0, railAt: (c) => (c.row === 0 ? railY : null) }), cells);
    return contact;
  }

  // ハンガーラックの形 (design 2026-11-18 §3): a rack whose preset has a look gets the frame of that look; its cells
  // are a ハンガーラック's (buildHang, buildShelf: the rail of the top row is the frame's own, ctx.railAt). Returns the
  // contact-shadow footprints. piece.hangerLook tells the tests what was built (debugHangers).
  function buildHangerLook(S, look) {
    if (look === 'aframe') return buildAFrameRack(S);
    if (look === 'tension') return buildTensionRack(S);
    if (look === 'wall') return buildWallHanger(S);
    if (look === 'corner') return buildCornerRack(S, model.cornerArm(S.f));
    return buildCoverRack(S);
  }

  // How far a wire hanger's hook (addWireHanger, addWireHangerX) stands above its rail: a frame's own top rail sits at
  // least this far under the piece's top, so the piece is drawn within its height.
  const HOOK_UP = 2.4;

  // A pipe or rod from (x, y0, z0) to (x, y1, z1) in the y–z plane: the legs of an A, a wall bracket's brace.
  function rodYZ(b, x, y0, z0, y1, z1, r) {
    const len = Math.hypot(y1 - y0, z1 - z0);
    if (len > 1e-3) b.geometry(unitCyl, placeM(x, (y0 + y1) / 2, (z0 + z1) / 2, r, len, r, Math.atan2(z1 - z0, y1 - y0), 0, 0));
  }
  const rodX = (b, z, xa, xb, y, r) => b.geometry(unitCyl, placeM((xa + xb) / 2, y, z, r, Math.abs(xb - xa), r, 0, 0, Math.PI / 2));
  const rodZ = (b, x, za, zb, y, r) => b.geometry(unitCyl, placeM(x, y, (za + zb) / 2, r, Math.abs(zb - za), r, Math.PI / 2, 0, 0));

  // A型ハンガーラック: each side frame two round legs from the apex (the top rail) down to the floor, splayed to the
  // front and the back, with a spreader low between them; the top rail joins the apexes. A lower hanging row gets a
  // bar across each A at its rail; a shelf row a board as deep as the A is wide there.
  function buildAFrameRack(S) {
    const { B, W, D, H, m, cells } = S;
    const part = model.furnitureParts(S.f)[0];
    const r = clamp(m.side * 0.42, 0.8, 1.8);              // leg radius
    const xs = [-W / 2 + r * 1.3, W / 2 - r * 1.3];         // the apex knobs (r × 1.3) inside the width
    const railY = H - Math.max(r * 1.3, m.top / 2, HOOK_UP); // the apex and the top rail; the hangers' hooks under H
    const foot = Math.max(0, D / 2 - r * 1.2);              // the legs' feet, in front and behind
    const half = (y) => foot * clamp((railY - y) / railY, 0, 1);   // half the A's width (leg axes) at y
    const spread = clamp(H * 0.12, 6, 30);                  // the spreader's height
    const contact = [];
    for (const x of xs) {
      for (const s of [-1, 1]) {
        rodYZ(B('wood'), x, r, s * foot, railY, 0, r);       // from r up, so the tilted end stays above the floor
        B('foot').geometry(unitCyl, placeM(x, 0.3, s * foot, r * 1.2, 0.6, r * 1.2));
        contact.push({ x0: x - 2.5, z0: s * foot - 2.5, x1: x + 2.5, z1: s * foot + 2.5, inset: 0.8, out: 4 });
      }
      rodZ(B('wood'), x, -half(spread), half(spread), spread, r * 0.75);
      B('wood').geometry(unitSphere, placeM(x, railY, 0, r * 1.3, r * 1.3, r * 1.3));
    }
    rodX(B('wood'), 0, xs[0], xs[1], railY, r);
    const levels = [];
    for (const c of cells) {
      if (c.kind === 'hang' && c.row > 0) {
        const y = c.y1 - 3.5;
        for (const x of xs) rodZ(B('wood'), x, -half(y), half(y), y, r * 0.7);
      } else if (c.kind === 'shelf') {
        const hz = half(c.y0) - r;
        if (hz < 2) continue;
        B('wood').box(xs[0], c.y0 - 1.5, -hz, xs[1], c.y0, hz);
        levels.push(c.y0);
      }
    }
    S.piece.hangerLook = { look: 'aframe', railY, foot, levels };
    addCompartments(partCtx(S, part, partDepth(part), { railZ: 0, railAt: (c) => (c.row === 0 ? railY : null) }), cells);
    return contact;
  }

  // 突っ張りハンガーラック: a pole at each side from a pad on the floor to a pad on the ceiling (the top of the piece), with
  // the collar that presses it in; no base, no feet. Each hanging row's rail runs between the poles (buildHang draws
  // it with its brackets), each shelf is a wire shelf on a bracket at each pole.
  function buildTensionRack(S) {
    const { B, W, D, H, m, cells } = S;
    const part = model.furnitureParts(S.f)[0];
    const r = clamp(m.side * 0.5, 1, 2);                    // pole radius
    const pad = clamp(m.bottom * 0.4, 1, 2.2);              // the pads at the floor and at the ceiling
    const pr = Math.min(r * 2, D / 2, W / 4);
    const xs = [-W / 2 + pr, W / 2 - pr];                   // the pads inside the width
    const contact = [];
    for (const x of xs) {
      B('pipe').geometry(unitCyl, placeM(x, H / 2, 0, r, H - 2 * pad, r));
      B('foot').geometry(unitCyl, placeM(x, pad / 2, 0, pr, pad, pr));
      B('foot').geometry(unitCyl, placeM(x, H - pad / 2, 0, pr, pad, pr));
      const cy = H - pad - clamp(H * 0.06, 6, 16);          // the collar that presses the pole in
      B('pipe').geometry(unitCyl, placeM(x, cy, 0, r * 1.3, 4, r * 1.3));
      contact.push({ x0: x - pr - 1, z0: -pr - 1, x1: x + pr + 1, z1: pr + 1, inset: 0.8, out: 4 });
    }
    const levels = [];
    for (const c of cells) {
      if (c.kind !== 'shelf') continue;
      const z0 = -D / 2 + 0.5, z1 = D / 2 - 0.5;
      wireShelf(B('pipe'), c.x0, c.x1, z0, z1, c.y0, 1.5);
      for (const x of xs) B('pipe').box(x - r * 0.7, c.y0 - 4, z0 + 1, x + r * 0.7, c.y0 - 1.5, z1 - 1);
      levels.push(c.y0);
    }
    S.piece.hangerLook = { look: 'tension', pads: [[0, pad], [H - pad, H]], levels };
    addCompartments(partCtx(S, part, partDepth(part), { railZ: 0 }), cells);
    return contact;
  }

  // 壁付けハンガー (a wall piece): two brackets — a plate screwed to the wall, an arm out to the bar, a brace under the
  // arm — and the bar across the width, which is the top row's rail.
  function buildWallHanger(S) {
    const { B, W, D, H, m, cells } = S;
    const part = model.furnitureParts(S.f)[0];
    const zb = -D / 2;
    const plate = clamp(m.back, 0.5, 1.5);
    const rr = clamp(W * 0.012, 0.8, 1.3);                  // the bar
    const ry = H - Math.max(rr + 0.8, m.top + 0.5, HOOK_UP);
    const rz = 0;                                           // the bar, half the depth from the wall
    const pw = clamp(W * 0.02, 1.2, 2);                     // half a bracket's width
    const bx = [-W / 2 + pw, W / 2 - pw];
    for (const x of bx) {
      B('pipe').box(x - pw, 0, zb, x + pw, H, zb + plate);
      B('pipe').box(x - 0.6, ry - 1.2, zb + plate, x + 0.6, ry + 1.2, rz + rr + 0.6);
      rodYZ(B('pipe'), x, Math.min(1.5, H / 4), zb + plate, ry - 1.2, lerp(zb + plate, rz, 0.75), 0.45);
      for (const y of [H * 0.22, H * 0.78]) B('metal').geometry(unitCyl, placeM(x, y, zb + plate + 0.1, 0.45, 0.25, 0.45, Math.PI / 2, 0, 0));
    }
    rodX(B('pipe'), rz, -W / 2 + 0.3, W / 2 - 0.3, ry, rr);
    S.piece.hangerLook = { look: 'wall', bar: { y: ry, z: rz }, brackets: bx };
    addCompartments(partCtx(S, part, partDepth(part), { railZ: rz, railAt: (c) => (c.row === 0 ? ry : null) }), cells);
    return [];
  }

  // コーナーハンガーラック (model.cornerArm): posts round the L, the L's outline at the top, a rail along the middle of
  // each arm (the back arm's across the width, the side arm's from the back to the front), a wire shelf on each arm
  // for a shelf row, adjuster feet. Each arm's cells get their own front: the side arm's is the piece's front, the
  // back arm's the arm's front (arm.z1); the side arm's hanging spaces run along z (buildHangZ).
  function buildCornerRack(S, arm) {
    const { B, W, D, H, m, cells } = S;
    const part = model.furnitureParts(S.f)[0];
    const zb = -D / 2, zf = D / 2;
    const r = clamp(m.side * 0.5, 0.7, 1.4);
    const railY = H - Math.max(r, m.top / 2, HOOK_UP);
    const foot = clamp(m.bottom * 0.3, 1, 2.5);
    const fr = r * 1.5;                                     // the feet; the outer posts stand this far in
    const xL = -W / 2 + fr, xR = W / 2 - fr, xI = arm.x1 - r;
    const zB = zb + fr, zF = zf - fr, zI = arm.z1 - r;
    const posts = [[xL, zB], [xR, zB], [xR, zI], [xI, zI], [xI, zF], [xL, zF]];   // round the L
    const contact = [];
    for (const [x, z] of posts) {
      B('pipe').geometry(unitCyl, placeM(x, (foot + railY) / 2, z, r, railY - foot, r));
      B('pipe').geometry(unitSphere, placeM(x, railY, z, r, r, r));
      B('foot').geometry(unitCyl, placeM(x, foot / 2, z, fr, foot, fr));
      contact.push({ x0: x - 2.5, z0: z - 2.5, x1: x + 2.5, z1: z + 2.5, inset: 0.8, out: 4 });
    }
    posts.forEach(([x0, z0], i) => {
      const [x1, z1] = posts[(i + 1) % posts.length];
      if (z0 === z1) rodX(B('pipe'), z0, x0, x1, railY, r * 0.85);
      else rodZ(B('pipe'), x0, z0, z1, railY, r * 0.85);
    });
    const backZ = (zb + arm.z1) / 2, sideX = (-W / 2 + arm.x1) / 2;   // the rails, in the middle of the arms
    rodX(B('pipe'), backZ, xL, xR, railY, r);
    rodZ(B('pipe'), sideX, zB, zF, railY, r);
    const levels = [];
    for (const c of cells) {
      if (c.kind !== 'shelf') continue;
      if (c.col === 0) wireShelf(B('pipe'), -W / 2 + 0.3, arm.x1 - 0.3, zb + 0.3, zf - 0.3, c.y0, 1.5);
      else wireShelf(B('pipe'), c.x0 - (c.col === 1 ? m.divider - 0.3 : 0), c.x1 + 0.3 * (c.col === c.colCount - 1), zb + 0.3, arm.z1 - 0.3, c.y0, 1.5);
      levels.push(c.y0);
    }
    S.piece.hangerLook = { look: 'corner', arm: { ...arm }, rails: { backZ, sideX, y: railY }, posts: posts.length, levels: [...new Set(levels)] };
    const z = partDepth(part);
    const railAt = (c) => (c.row === 0 ? railY : null);
    const side = partCtx(S, part, { zf, zIn: arm.z1 }, { railAt, hangAlongZ: true });
    const back = partCtx(S, part, { zf: arm.z1, zIn: z.zIn }, { railAt, railZ: backZ });
    for (const c of cells) if (c.kind !== 'void') addCompartment(c.col === 0 ? side : back, c);
    return contact;
  }

  // カバー付きハンガーラック: a pipe frame inside (a post in each corner, the top rail, a wire shelf for a shelf row, feet
  // that show under the cover), the fabric cover round the top, the sides and the back with zippers down its front
  // edges and along the top, and its front: one panel that every cell opens (makeGroup), rolled up to a roll under the
  // top while any of them is open.
  const COVER_KEEP = 0.07;          // the part of the front panel left hanging when it is rolled up
  function buildCoverRack(S) {
    const { B, W, D, H, m, cells, piece } = S;
    const part = model.furnitureParts(S.f)[0];
    const zb = -D / 2, zf = D / 2;
    const ft = 0.3;                                         // the fabric
    const y0 = clamp(m.bottom * 0.6, 1.5, 4);               // the cover's hem; the feet show under it
    const r = clamp(m.side * 0.45, 0.6, 1.1);
    const railY = H - ft - r - 1.2;
    const px = [-W / 2 + ft + r + 0.4, W / 2 - ft - r - 0.4];
    const pz = [zb + ft + r + 0.4, zf - ft - r - 0.4];
    const contact = [];
    for (const x of px) {
      for (const z of pz) {
        B('pipe').geometry(unitCyl, placeM(x, (y0 + railY) / 2, z, r, railY - y0, r));
        B('foot').geometry(unitCyl, placeM(x, y0 / 2, z, r * 1.4, y0, r * 1.4));
        contact.push({ x0: x - 2.5, z0: z - 2.5, x1: x + 2.5, z1: z + 2.5, inset: 0.8, out: 4 });
      }
      rodZ(B('pipe'), x, pz[0], pz[1], railY, r);
    }
    rodX(B('pipe'), 0, px[0], px[1], railY, r);
    const levels = [];
    for (const c of cells) {
      if (c.kind !== 'shelf') continue;
      wireShelf(B('pipe'), c.x0, c.x1, pz[0] - r, pz[1] + r, c.y0, 1.5);
      levels.push(c.y0);
    }
    // the cover
    B('fabric')
      .box(-W / 2, H - ft, zb, W / 2, H, zf)
      .box(-W / 2, y0, zb, -W / 2 + ft, H - ft, zf)
      .box(W / 2 - ft, y0, zb, W / 2, H - ft, zf)
      .box(-W / 2 + ft, y0, zb, W / 2 - ft, H - ft, zb + ft);
    const zt = 0.35;                                        // the zippers' tape
    B('zip')
      .box(-W / 2 - 0.05, y0, zf - 0.7, -W / 2 + zt, H - ft, zf + 0.05)
      .box(W / 2 - zt, y0, zf - 0.7, W / 2 + 0.05, H - ft, zf + 0.05)
      .box(-W / 2 + zt, H - zt, zf - 0.7, W / 2 - zt, H + 0.05, zf + 0.05);
    // the front panel hangs from the top (its geometry from y = −hp to 0 in its group), the roll at its hem
    const hp = H - ft - y0;
    const front = new THREE.Group();
    front.position.set(0, (H - ft) * CM, (zf - ft) * CM);
    piece.root.add(front);
    const panel = new THREE.Group();
    front.add(panel);
    const sheet = batchMap();
    sheet.get('fabric').box(-W / 2 + ft, -hp, 0, W / 2 - ft, 0, ft);
    sheet.get('zip').box(-0.4, -hp, ft, 0.4, -0.6, ft + 0.08);   // the middle zipper down the front
    flushBody(piece, sheet.map, panel);
    const roll = new THREE.Group();
    front.add(roll);
    const tube = batchMap();
    tube.get('fabric').geometry(unitCyl, placeM(0, 0, 0, 1, W - 2 * ft - 1, 1, 0, 0, Math.PI / 2));
    flushBody(piece, tube.map, roll);
    const pose = (k) => {
      const keep = 1 - (1 - COVER_KEEP) * k;
      const rr = 0.7 + 2.6 * k;                             // the roll grows as the panel winds onto it
      panel.scale.y = keep;
      roll.scale.set(1, rr, rr);
      roll.position.set(0, (-hp * keep + rr * 0.35) * CM, (ft + rr) * CM);
      cover.k = k;
    };
    const cover = { k: 0, hp, y0, keep: COVER_KEEP, front, panel, roll };
    pose(0);
    addCompartments(partCtx(S, part, partDepth(part), { railZ: 0, railAt: (c) => (c.row === 0 ? railY : null) }), cells);
    const group = makeGroup(front, pose);
    for (const cs of piece.cellList) {
      joinGroup(cs, group);
      cs.amount = 1;
    }
    piece.extent.z1 = Math.max(piece.extent.z1, zf + 3.4 * 2);
    piece.hangerLook = { look: 'cover', cover, railY, levels };
    return contact;
  }

  // ふた付きの箱 / かご: thin walls, a lid a little larger than the box with a lip (buildLid); look 'basket' is woven
  // with smooth rims, look 'wood' (収納ベンチ) is wooden boards under a plain lid. A shelf compartment stays open at
  // the front.
  function buildLidBox(S) {
    const { B, rnd, W, D, H, cells, type } = S;
    const part = model.furnitureParts(S.f)[0];
    const { m } = part;
    const z = partDepth(part);
    const { zb, zIn, zf } = z;
    const look = model.PRESETS[type]?.look;
    const basket = look === 'basket';
    const wood = look === 'wood'; // 収納ベンチ: wooden boards as thick as the frame's, a plain lid (2026-11-05 §4.4)
    const skin = basket ? 'woven' : wood ? 'wood' : 'skin';
    const plate = wood ? clamp(m.top, 0.6, 4) : clamp(m.top * 0.5, 0.3, 1);
    const wallTop = H - plate;
    const front = Math.max(0.4, m.left);
    const xin0 = -W / 2 + m.left;
    const xin1 = W / 2 - m.right;
    // A face hidden in a joint but touching the outside shows along the seam as a dotted line (it ties in depth with
    // the outer face there), so those faces are skipped; a box with just a row of lids gets its front as one slab
    // that the walls, floor and dividers stop behind.
    const slab = cells.every((c) => c.kind === 'lid' && c.row === 0);
    const zs = slab ? zf - front : zf;
    const hid = slab ? 16 : 0;
    B(skin)
      .box(-W / 2, 0, zb, xin0, wallTop, zs, hid, rnd(), rnd())
      .box(xin1, 0, zb, W / 2, wallTop, zs, hid, rnd(), rnd())
      .box(xin0, 0, zb, xin1, wallTop, zIn, 3, rnd(), rnd())
      .box(xin0, 0, zIn, xin1, m.bottom, zs, 3 | hid, rnd(), rnd());
    if (slab) B(skin).box(-W / 2, 0, zs, W / 2, wallTop, zf, 0, rnd(), rnd());
    const layout = carcassLayout(cells, m, W, H, part);
    for (const r of layout.frame) B(skin).box(r.x0, r.y0, zIn, r.x1, r.y1, zs, hid, rnd(), rnd());
    for (const c of cells) {
      // the front wall closes lidded (top row) and empty compartments; lower lids are flaps, shelves stay open
      if (!slab && (c.kind === 'void' || (c.kind === 'lid' && c.row === 0))) {
        B(skin).box(c.x0, c.y0, zf - front, c.x1, c.row === 0 ? wallTop : c.y1, zf, 3, rnd(), rnd());
      }
      // compartments in the top row without a lid get a fixed top
      if (c.row === 0 && c.kind !== 'lid') B(skin).box(c.x0 - m.divider / 2, c.y1, zb, c.x1 + m.divider / 2, H, zf, 0, rnd(), rnd());
    }
    if (basket) {
      const rb = clamp(H * 0.05, 0.6, 1.4);
      B('rim')
        .box(-W / 2 - 0.15, 0, zf, W / 2 + 0.15, rb, zf + 0.15)
        .box(-W / 2 - 0.15, 0, zb - 0.15, W / 2 + 0.15, rb, zb)
        .box(-W / 2 - 0.15, 0, zb, -W / 2, rb, zf)
        .box(W / 2, 0, zb, W / 2 + 0.15, rb, zf);
    }
    const lid = wood
      ? { plate, wallTop, front, skin, ov: clamp(m.left * 0.7, 0.5, 1.5), lip: 0, trim: skin, tab: null }
      : {
        plate, wallTop, front, skin, ov: clamp(m.left * 0.55, 0.2, 0.5), lip: clamp(H * 0.11, 0.6, 3.2),
        trim: basket ? 'rim' : skin, tab: basket ? 'rim' : 'pull',
      };
    addCompartments(partCtx(S, part, z, { lid }), cells);
    return [{ x0: -W / 2, z0: zb, x1: W / 2, z1: zf }];
  }

  // 引き出しケース (style case): a thin light plastic carcass with frosted drawers (buildDrawer, look 'case'). A preset
  // with `woodTop` (プラスチックチェスト, design 2026-11-12 §3.2, N6) has a wooden board for its top instead of the
  // plastic one, in the same place (H − top … H), so what stands on it stands as before.
  function buildCase(S) {
    const part = model.furnitureParts(S.f)[0];
    const z = partDepth(part);
    const woodTop = model.PRESETS[S.type]?.woodTop === true && part.m.top > 0.05;
    partCarcass(S, part, S.cells, z, 'plastic', woodTop ? { top: false } : {});
    if (woodTop) {
      S.B('topWood').box(part.x0, part.y1 - part.m.top, z.zb, part.x1, part.y1, z.zf, 0, S.rnd(), S.rnd());
      S.piece.woodTop = true;
    }
    addCompartments(partCtx(S, part, z, { look: 'case' }), S.cells);
    return [{ x0: -S.W / 2, z0: -S.D / 2, x1: S.W / 2, z1: S.D / 2 }];
  }

  // ---- pieces of 2026-11-05 (design §4.2–§4.5, §4.10)

  // ワゴン / 3段ワゴン (style wagon, design §4.2): the whole piece is one part on four casters, a closed drawer unit like
  // a desk wagon (wagonBody) or, when no compartment has a front (the 3段ワゴン), an open cart (openWagon). Contact
  // patches under the casters. A wagon look whose rule holds for the cells (model.wagonLook, design 2026-11-06 §4.6,
  // §4.7) has its own body: the すき間ワゴン that slides out whole, the ランドリーワゴン's frame round its baskets.
  function buildWagon(S) {
    const part = model.furnitureParts(S.f)[0];
    const z = partDepth(part);
    const wl = model.wagonLook(S.f);
    let spots;
    if (wl?.look === 'side') spots = sideWagon(S, part, z, wl);            // they add their own compartments
    else if (wl?.look === 'laundry') spots = laundryWagon(S, part, z, wl);
    else {
      const open = S.cells.every((c) => c.kind === 'shelf' || c.kind === 'void');
      spots = open ? openWagon(S, part, S.cells, z) : wagonBody(S, part, S.cells, z);
      addCompartments(partCtx(S, part, z), S.cells);
    }
    return spots.map((s) => ({ x0: s.x - 2.5, z0: s.z - 2.5, x1: s.x + 2.5, z1: s.z + 2.5, inset: 0.8, out: 4 }));
  }

  // An open cart: round posts at the corners, a tray under every row and a board over the top, each running out to the
  // posts (the trays with walls at the sides and back, about half as high as the space over them like a plastic
  // kitchen wagon's, in the frame's margins, so the compartments stay clear; their fronts stay open), on casters at
  // the corners. Returns where the casters stand ({ x, z } cm).
  function openWagon(S, part, own, z) {
    const { B, rnd } = S;
    const { m, x0, x1, y0, y1 } = part;
    const { zb, zf } = z;
    const under = y0 + clamp(m.bottom - 2, 1, 6); // underside of the bottom tray
    const pr = clamp(Math.min(m.left, m.right) * 0.6, 0.5, 1.2); // post radius
    // (their ends just inside the bottom tray and the top board)
    const py0 = under + 0.1;
    const py1 = y1 - Math.min(0.1, m.top / 2);
    for (const px of [x0 + pr, x1 - pr]) {
      for (const pz of [zb + pr, zf - pr]) B('pipe').geometry(unitCyl, placeM(px, (py0 + py1) / 2, pz, pr, py1 - py0, pr));
    }
    const xin0 = x0 + m.left;
    const xin1 = x1 - m.right;
    const trays = [{ y0: under, y1: y0 + m.bottom }];
    const layout = carcassLayout(own, m, x1 - x0, y1 - y0, part);
    for (const r of layout.frame) {
      const l = r.x0 <= xin0 + 1e-6;
      const rr = r.x1 >= xin1 - 1e-6;
      if (l && rr) trays.push({ y0: r.y0, y1: r.y1 });
      else B('plastic').box(l ? x0 + 0.1 : r.x0, r.y0, zb + 0.1, rr ? x1 - 0.1 : r.x1, r.y1, zf - 0.1, 0, rnd(), rnd());
    }
    for (const t of trays) {
      B('plastic').box(x0 + 0.1, t.y0, zb + 0.1, x1 - 0.1, t.y1, zf - 0.1, 0, rnd(), rnd());
      // walls as high as the lowest compartment standing on the tray allows
      const space = Math.min(Infinity, ...own.filter((c) => Math.abs(c.y0 - t.y1) < 1e-4).map((c) => c.y1 - c.y0));
      if (!(space >= 6 && space < Infinity)) continue;
      const rh = clamp(space * 0.45, 1.5, 10);
      const rt = Math.min(0.4, m.back * 0.7, m.left * 0.4, m.right * 0.4);
      B('plastic')
        .box(x0 + pr, t.y1, zb + 0.1, x1 - pr, t.y1 + rh, zb + 0.1 + rt)
        .box(x0 + 0.1, t.y1, zb + pr, x0 + 0.1 + rt, t.y1 + rh, zf - pr)
        .box(x1 - 0.1 - rt, t.y1, zb + pr, x1 - 0.1, t.y1 + rh, zf - pr);
    }
    if (m.top > 0.05) B('plastic').box(x0 + 0.1, y1 - m.top, zb + 0.1, x1 - 0.1, y1, zf - 0.1, 0, rnd(), rnd());
    const r = clamp((under - y0) * 0.36, 0.6, 1.8);
    const inset = r + 0.2;
    const spots = [];
    for (const x of [x0 + inset, x1 - inset]) {
      for (const zc of [zb + inset, zf - inset]) {
        addCaster(B, x, y0, zc, r, under);
        spots.push({ x, z: zc });
      }
    }
    return spots;
  }

  // ランドリーワゴン (look 'laundry', model.wagonLook; design 2026-11-06 §4.6): no box — four thin steel posts on
  // casters up to the frame's top, a ring of bars at the bottom (all round) and under every basket or shelf and at the
  // frame's top (sides and back only: the front stays open for the baskets to come out). A shelf is a steel plate on
  // its ring; the baskets are the drawer cells (tubs); a basket in the top row stands above the frame. Returns the
  // casters' spots.
  function laundryWagon(S, part, z, wl) {
    const { B, cells } = S;
    const { m, x0, x1, y0, y1 } = part;
    const { zb, zf } = z;
    const under = y0 + clamp(m.bottom - 2, 1, 6);
    const pr = clamp(Math.min(x1 - x0, zf - zb) * 0.02, 0.5, 0.9);   // post radius
    const br = pr * 0.75;                                            // bar radius
    const top = wl.frameTop;
    for (const px of [x0 + pr, x1 - pr]) {
      for (const pz of [zb + pr, zf - pr]) B('pipe').geometry(unitCyl, placeM(px, (under + top) / 2, pz, pr, top - under, pr));
    }
    const lx = x1 - x0 - 2 * pr;
    const lz = zf - zb - 2 * pr;
    const ring = (y, front) => {
      const b = B('pipe');
      b.geometry(unitCyl, placeM((x0 + x1) / 2, y, zb + pr, br, lx, br, 0, 0, Math.PI / 2));
      if (front) b.geometry(unitCyl, placeM((x0 + x1) / 2, y, zf - pr, br, lx, br, 0, 0, Math.PI / 2));
      for (const px of [x0 + pr, x1 - pr]) b.geometry(unitCyl, placeM(px, y, (zb + zf) / 2, br, lz, br, Math.PI / 2, 0, 0));
    };
    // a ring just under each basket or shelf, one at the bottom, one at the frame's top; two within 2 cm are one (the
    // higher, keeping the front bar)
    const ys = [{ y: under + br, front: true }, ...wl.rings.map((y) => ({ y: y - br, front: false }))];
    if (top < y1 - 0.01) ys.push({ y: top - br, front: false });
    ys.sort((a, b) => a.y - b.y);
    const kept = [];
    for (const q of ys) {
      const last = kept[kept.length - 1];
      if (last && q.y - last.y < 2) Object.assign(last, { y: q.y, front: last.front || q.front });
      else kept.push({ ...q });
    }
    for (const q of kept) ring(q.y, q.front);
    for (const c of cells) if (c.kind === 'shelf') B('steel').box(x0 + 2 * pr, c.y0 - 0.5, zb + 2 * pr, x1 - 2 * pr, c.y0, zf - pr);
    const r = clamp((under - y0) * 0.36, 0.6, 1.8);
    const inset = r + 0.2;
    const spots = [];
    for (const x of [x0 + inset, x1 - inset]) {
      for (const zc of [zb + inset, zf - inset]) {
        addCaster(B, x, y0, zc, r, under);
        spots.push({ x, z: zc });
      }
    }
    addCompartments(partCtx(S, part, z, {
      tub: { look: 'laundry', x0: x0 + 2 * pr + 0.1, x1: x1 - 2 * pr - 0.1, z0: zb + 2 * pr + 0.1, z1: zf - 0.3 },
    }), cells);
    return spots;
  }

  // すき間ワゴン (look 'side', model.wagonLook; design 2026-11-06 §4.7): a closed front panel with a vertical bar
  // handle, a closed right side (+x), the shelves open on the left side (−x) with a low lip on each, on four casters.
  // frame.back is the front panel and the back board together. The whole body is one mover that every shelf opens
  // (makeGroup): selecting a shelf slides the wagon out along +z, as far as the wall in front allows (fitSideSlide).
  // Its body meshes are the piece's (cellId null, like the 跳ね上げ deck): a tap on them selects the piece, which
  // pushes the wagon back. The handle is the front of the shelf at its height (flushed with that shelf after the
  // compartments), so pulling it opens the wagon. The contact shadow stays on the root (so debugMoverBox measures the
  // wagon alone) and is moved with the wagon by the group's apply. Returns the casters' spots.
  function sideWagon(S, part, z, wl) {
    const { f, piece, rnd, cells } = S;
    const { m, x0, x1, y0, y1 } = part;
    const { zb, zf } = z;
    const fp = clamp(m.back * 0.55, 1.5, 3.2);       // the front panel
    const zc0 = zb + Math.max(0.6, m.back - fp);     // behind the shelves: the back board
    const zc1 = zf - fp;
    const under = y0 + clamp(m.bottom - 2, 1, 6);
    const yt = y1 - m.top;
    const mover = new THREE.Group();
    piece.root.add(mover);
    const b = batchMap();
    b.get('front').box(x0, under, zc1, x1, y1, zf, 0, rnd(), rnd());
    b.get('wood')
      .box(x0, under, zb, x1, y1, zc0, 0, rnd(), rnd())                        // back board
      .box(x1 - m.right, under, zc0, x1, yt, zc1, 0, rnd(), rnd())             // the closed side (+x)
      .box(x0, yt, zc0, x1, y1, zc1, 0, rnd(), rnd())                          // top
      .box(x0, under, zc0, x1 - m.right, y0 + m.bottom, zc1, 0, rnd(), rnd()); // bottom
    const xin0 = x0 + m.left;
    for (const r of carcassLayout(cells, m, x1 - x0, y1 - y0, part).frame) {
      b.get('wood').box(r.x0 <= xin0 + 1e-6 ? x0 : r.x0, r.y0, zc0, r.x1, r.y1, zc1, 0, rnd(), rnd());  // out to the open side
    }
    for (const c of cells) {
      if (c.kind === 'void') continue;
      const lh = clamp((c.y1 - c.y0) * 0.12, 2, 4.5);   // a lip along the open edge keeps bottles in
      b.get('wood').box(x0, c.y0, zc0, x0 + 0.8, c.y0 + lh, zc1, 0, rnd(), rnd());
    }
    const r = clamp((under - y0) * 0.36, 0.6, 1.8);
    const inset = Math.max(2.4, r + 1.2);
    const spots = [];
    for (const x of [x0 + inset, x1 - inset]) {
      for (const zc of [zb + inset, zf - inset]) {
        addCaster(b.get, x, y0, zc, r, under);
        spots.push({ x, z: zc });
      }
    }
    for (const [key, batch] of b.map) {             // body meshes in the mover (as buildLiftBed's deck)
      const geo = batch.build();
      if (!geo) continue;
      piece.geos.push(geo);
      const mesh = new THREE.Mesh(geo, piece.mats.get(key));
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.userData = { fid: f.id, cellId: null, part: 'body' };
      mover.add(mesh);
      piece.solidMeshes.push(mesh);
    }
    const full = Math.min((zf - zb) * SIDE_OPEN, zf - zb - 4);
    const group = makeGroup(mover, (k) => {
      mover.position.z = k * group.amount * CM;
      if (piece.contact) piece.contact.position.z = mover.position.z;   // made after the builder; applied later
    });
    Object.assign(group, { full, amount: full, x0, x1, z1: zf + 2.6, fit: (p) => fitSideSlide(p, group) });
    piece.sideOpen = true;
    piece.reach = Math.max(piece.reach, full);
    addCompartments(partCtx(S, part, z, { side: { group, x0, z0: zc0, z1: zc1 } }), cells);
    // the handle: the front of the shelf nearest its middle (wagonLook only gives a handle when there is a shelf), so a
    // tap on it answers as a grouped front (§4.1): the shelf at the tap's height, or the open one
    const hy = (wl.handle.y0 + wl.handle.y1) / 2;
    const gap = (c) => Math.max(c.y0 - hy, hy - c.y1, 0);
    const at = cells.filter((c) => c.kind === 'shelf').reduce((a, c) => (gap(c) < gap(a) ? c : a));
    const hb = batchMap();
    addBarHandle(hb.get('metal'), (x0 + x1) / 2, hy, zf, wl.handle.y1 - wl.handle.y0, true);
    flushMover({ piece }, piece.cells.get(at.id), hb.map, mover, {});
    return spots;
  }

  // A shelf of a すき間ワゴン: the wagon is its mover (joinGroup). Its hit plane is the front panel's strip at its
  // height, on the wagon (cs.moveHit); its glow and volume go with the wagon; a plane over its open side (−x) keeps taps
  // there on it. It opens like a shelf: a second tap keeps it.
  function buildSideShelf(ctx, cs) {
    const { side, zf } = ctx;
    const c = cs.cell;
    joinGroup(cs, side.group);
    cs.reach = side.group.full;
    cs.moveHit = true;
    const cx = (c.x0 + c.x1) / 2;
    const cy = (c.y0 + c.y1) / 2;
    cs.front.set(cx * CM, cy * CM, zf * CM);
    cs.frontParent = cs.mover;
    cs.glowParent = cs.mover;
    cs.glowPos.set(cx * CM, cy * CM, (zf + 0.06) * CM);
    cs.volumeParent = cs.mover;
    cs.volumeBox = [c.x0 + 0.5, c.y0 + 0.3, side.z0 + 0.4, c.x1 - 0.5, c.y1 - 0.5, side.z1 - 0.4];
    const plane = new THREE.Mesh(unitPlane, hitMat);
    plane.visible = false;
    plane.rotation.y = -Math.PI / 2;                 // facing −x; its width runs along z
    plane.scale.set((side.z1 - side.z0) * CM, (c.y1 - c.y0) * CM, 1);
    plane.position.set((side.x0 - 0.15) * CM, cy * CM, ((side.z0 + side.z1) / 2) * CM);
    plane.userData = { fid: cs.pieceId, cellId: cs.id, part: 'inside', hit: true, cs };
    cs.mover.add(plane);
  }

  // How far a すき間ワゴン slides out: its full travel, or 1 cm short of the wall its front faces (room coordinates, as
  // fitLid). Other furniture in front is not looked at, as for drawers.
  function fitSideSlide(p, group) {
    group.amount = group.full;
    if (!roomRes) return;
    const r = numOf(p.data.rotation) * DEG;
    const sin = Math.sin(r);
    const cos = Math.cos(r);                         // the piece's front in room coordinates is (sin, cos)
    let c = Infinity;
    for (const x of [group.x0, group.x1]) {
      const hx = p.root.position.x / CM + x * cos + group.z1 * sin;
      const hz = p.root.position.z / CM - x * sin + group.z1 * cos;
      // in a room with an outline, the nearest of its walls ahead of the handle's front (the handle of a wagon flush
      // against a wall stands 2.6 cm into it, which gives c < 0 there too)
      if (roomRes.outline) {
        c = Math.min(c, toWall(hx, hz, sin, cos, 0, 2, 3));
        continue;
      }
      if (sin > 1e-6) c = Math.min(c, (roomRes.W / 2 - hx) / sin);
      if (sin < -1e-6) c = Math.min(c, (-roomRes.W / 2 - hx) / sin);
      if (cos > 1e-6) c = Math.min(c, (roomRes.D / 2 - hz) / cos);
      if (cos < -1e-6) c = Math.min(c, (-roomRes.D / 2 - hz) / cos);
    }
    // and any corner of the outline ahead of the wagon between its sides: one standing into the room (an L's inner
    // corner) can lie closer than the walls ahead of its ends
    if (roomRes.outline) {
      for (const q of roomRes.outline) {
        const dx = q.x - p.root.position.x / CM;
        const dz = q.z - p.root.position.z / CM;
        const lx = dx * cos - dz * sin; // in the piece's frame
        const lz = dx * sin + dz * cos;
        // (a corner the wagon's side only passes, level with it, is not ahead of it: 0.05 cm of slack)
        if (lx > group.x0 + 0.05 && lx < group.x1 - 0.05 && lz > p.D / 2) c = Math.min(c, lz - group.z1);
      }
    }
    group.amount = clamp(c - 1, 0, group.full);
  }

  // 収納ボックス / ファイルボックス (style bin, design §4.5): an open-top box, its walls (as thick as the frame's) up to H
  // and a bottom, no lid and no fixed top. A top-row compartment is closed at the front by its wall (its glow and hit
  // plane are on it) and reached from above (an inside plane at the rim); a lower row is open at the front. look
  // 'file' (ファイルボックス): the side walls are cut on a slant, the front wall ≈ 55 % of H rising to the full height
  // ≈ 60 % of the depth back.
  function buildBin(S) {
    const { B, rnd, W, D, H, cells, type } = S;
    const part = model.furnitureParts(S.f)[0];
    const { m } = part;
    const z = partDepth(part);
    const { zb, zIn, zf } = z;
    const file = model.PRESETS[type]?.look === 'file';
    const front = Math.max(0.4, m.left);
    const yF = file ? H * 0.55 : H; // top of the front wall
    const zk = zf - D * 0.6; // where a file box's sides reach the full height
    const xin0 = -W / 2 + m.left;
    const xin1 = W / 2 - m.right;
    // with only a top row the front is one slab that the sides, bottom and dividers stop behind (see buildLidBox)
    const slab = cells.every((c) => c.row === 0);
    const zs = slab ? zf - front : zf;
    const hid = slab ? 16 : 0;
    const wall = B('plastic');
    for (const [xa, xb] of [[-W / 2, xin0], [xin1, W / 2]]) {
      if (file) slantWall(wall, xa, xb, zb, zs, yF, zk, H, !slab);
      else wall.box(xa, 0, zb, xb, H, zs, hid, rnd(), rnd());
    }
    wall.box(xin0, 0, zb, xin1, H, zIn, 3, rnd(), rnd())
      .box(xin0, 0, zIn, xin1, m.bottom, zs, 3 | hid, rnd(), rnd());
    if (slab) wall.box(-W / 2, 0, zs, W / 2, yF, zf, 0, rnd(), rnd());
    const layout = carcassLayout(cells, m, W, H, part);
    for (const r of layout.frame) wall.box(r.x0, r.y0, zIn, r.x1, file ? Math.min(r.y1, yF) : r.y1, zs, hid, rnd(), rnd());
    for (const c of cells) {
      // the front wall closes the top row (and an empty compartment); lower rows stay open
      if (!slab && (c.row === 0 || c.kind === 'void')) wall.box(c.x0, c.y0, zf - front, c.x1, c.row === 0 ? yF : c.y1, zf, 3, rnd(), rnd());
    }
    const ctx = partCtx(S, part, z);
    for (const c of cells) {
      if (c.kind === 'void') continue;
      const cs = addCompartment(ctx, c);
      if (c.row !== 0) continue;
      const yT = Math.max(c.y0 + 1, Math.min(c.y1, yF));
      const cx = (c.x0 + c.x1) / 2;
      cs.glowPos.set(cx * CM, ((c.y0 + yT) / 2) * CM, (zf + 0.06) * CM);
      cs.glowH = yT - c.y0 + 1.2;
      cs.volumeBox = [c.x0 + 0.5, c.y0 + 0.3, zIn + 0.4, c.x1 - 0.5, yT - 0.5, zf - front - 0.4];
      addTopPlane(ctx, cs, c.y1 - 0.3, zIn, zf - front);
      if (file || c.x1 - c.x0 < 14 || yT - c.y0 < 12) continue;
      // a storage box's hand hole near the top of the front wall: a slot with round ends, the box's colour in shade
      const hw = Math.min(10, (c.x1 - c.x0) * 0.32);
      const hh = 2.6;
      const hy = yT - 2.2 - hh / 2;
      // (the round ends stop a little behind the slot's face, which has no end faces, so no seam shows between them)
      B('kick').box(cx - hw / 2 + hh / 2, hy - hh / 2, zf, cx + hw / 2 - hh / 2, hy + hh / 2, zf + 0.04, 1 | 2 | 32);
      for (const s of [-1, 1]) B('kick').geometry(unitCyl, placeM(cx + s * (hw / 2 - hh / 2), hy, zf + 0.0125, hh / 2, 0.025, hh / 2, Math.PI / 2, 0, 0));
    }
    return [{ x0: -W / 2, z0: zb, x1: W / 2, z1: zf }];
  }

  // A file box's side wall from xa to xb: the full height H from its back zb to zk, cut on a slant from there down to
  // yF at its front zs. The front face is drawn only when nothing stands against it (`front`).
  function slantWall(b, xa, xb, zb, zs, yF, zk, H, front) {
    const uv = (x, y, zz) => [zz, y];
    const n = Math.hypot(zs - zk, H - yF);
    b.quad([xa, 0, zb], [xa, 0, zs], [xa, yF, zs], [xa, yF, zb], -1, 0, 0, uv)
      .quad([xa, yF, zb], [xa, yF, zs], [xa, H, zk], [xa, H, zb], -1, 0, 0, uv)
      .quad([xb, 0, zs], [xb, 0, zb], [xb, yF, zb], [xb, yF, zs], 1, 0, 0, uv)
      .quad([xb, yF, zs], [xb, yF, zb], [xb, H, zb], [xb, H, zk], 1, 0, 0, uv)
      .quad([xa, 0, zb], [xb, 0, zb], [xb, 0, zs], [xa, 0, zs], 0, -1, 0, uv)
      .quad([xb, 0, zb], [xa, 0, zb], [xa, H, zb], [xb, H, zb], 0, 0, -1, uv)
      .quad([xa, H, zk], [xb, H, zk], [xb, H, zb], [xa, H, zb], 0, 1, 0, uv)
      .quad([xa, yF, zs], [xb, yF, zs], [xb, H, zk], [xa, H, zk], 0, (zs - zk) / n, (H - yF) / n, uv);
    if (front) b.quad([xa, 0, zs], [xb, 0, zs], [xb, yF, zs], [xa, yF, zs], 0, 0, 1, uv);
  }

  // ドレッサー (style dresser, low type, design §4.10): a wooden carcass (sides, back, frame boards, a plinth) whose top
  // board is the lid of the top row: buildLid's box lid (hinged at the back; fitLid stands it upright by a wall) with
  // a mirror on its underside, facing the room when it is open. Under it a shallow tray (the compartment) behind a
  // front apron; the lower rows are drawers and shelves as usual. A top-row compartment that is no lid gets a fixed
  // board like the lid.
  function buildDresser(S) {
    const { B, rnd, W, D, H, cells } = S;
    const part = model.furnitureParts(S.f)[0];
    const { m } = part;
    const z = partDepth(part);
    const { zb, zIn, zf } = z;
    const plate = clamp(m.top, 0.8, 4);
    const wallTop = H - plate;
    const front = Math.max(0.6, m.left);
    const ov = 0.6;
    B('wood')
      .box(-W / 2, 0, zb, -W / 2 + m.left, wallTop, zf, 0, rnd(), rnd())
      .box(W / 2 - m.right, 0, zb, W / 2, wallTop, zf, 0, rnd(), rnd());
    const layout = carcassLayout(cells, m, W, H, part);
    for (const r of layout.frame) B('wood').box(r.x0, r.y0, zIn, r.x1, r.y1, zf, 0, rnd(), rnd());
    for (const r of layout.back) B('inner').box(r.x0, r.y0, zb, r.x1, r.y1, zIn, 0, rnd(), rnd());
    if (m.bottom > 0.05) {
      const bb = Math.min(1.8, m.bottom);
      for (const run of layout.plinth) {
        B('wood').box(run.x0, m.bottom - bb, zIn, run.x1, m.bottom, zf, 0, rnd(), rnd());
        if (m.bottom - bb > 0.3) B('kick').box(run.x0, 0, zIn, run.x1, m.bottom - bb, zf - 1.2);
      }
    }
    for (const c of cells) {
      if (c.row !== 0) continue;
      if (c.kind === 'lid') {
        B('wood').box(c.x0, c.y0, zf - front, c.x1, wallTop, zf, 3, rnd(), rnd()); // the tray's front apron
      } else {
        const x0 = c.col === 0 ? -W / 2 - ov : c.x0 - m.divider / 2;
        const x1 = c.col === c.colCount - 1 ? W / 2 + ov : c.x1 + m.divider / 2;
        B('wood').box(x0, wallTop, zb - ov, x1, H, zf + ov, 0, rnd(), rnd());
      }
    }
    const lid = { plate, wallTop, front, skin: 'wood', ov, lip: 0, trim: 'wood', tab: 'pull', mirror: 3 };
    addCompartments(partCtx(S, part, z, { lid }), cells);
    return [{ x0: -W / 2, z0: zb, x1: W / 2, z1: zf }];
  }

  // 洗面化粧台 (style vanity, design 2026-11-06 §4.4): the base under a ceramic counter with its basin and, on a parts
  // vanity, the mirror cabinet on the counter's back: full mirror doors (model.vanityLeaves), a light strip in its top
  // block, the band the wall faucet comes out of, fixed mirrors on its 「なし」 cells. Full-footprint contact.
  function buildVanity(S) {
    const { B, rnd } = S;
    const leaves = model.vanityLeaves(S.f, S.cells);
    let kickZ = null;
    for (const part of model.furnitureParts(S.f)) {
      const own = S.cells.filter((c) => c.part === part.key);
      const L = leaves.filter((l) => l.part === part.key);
      const z = partDepth(part);
      const cab = part.role === 'mirrorcab';
      partCarcass(S, part, own, z, null, cab ? { plinth: false, closed: true, leaves: L } : { top: false, kickIn: KICK_IN, leaves: L });
      if (cab) {
        const { m, x0, x1, y0, y1 } = part;
        B('wood').box(x0 + m.left, y0, z.zIn, x1 - m.right, y0 + m.bottom, z.zf, 0, rnd(), rnd());   // the faucet's band
        if (m.top > 3) B('sheet').box(x0 + m.left + 0.5, y1 - m.top + 1.5, z.zf - 0.3, x1 - m.right - 0.5, y1 - 1.5, z.zf + 0.25);
        const voids = own.filter((c) => c.kind === 'void');
        addClosedPanels({ piece: S.piece, B, rnd, zf: z.zf }, voids);                                  // fixed, not compartments
        for (const c of voids) {
          B('mirror').geometry(unitPlane, placeM((c.x0 + c.x1) / 2, (c.y0 + c.y1) / 2, z.zf + PROUD + 0.05, c.x1 - c.x0 - 0.9, c.y1 - c.y0 - 0.9, 1));
        }
      } else kickZ = z.zf - KICK_IN;
      addCompartments(partCtx(S, part, z, L.length ? { leaves: leafRuns(L) } : null), own);
    }
    const counter = model.counterLayout(S.f);
    if (counter) addCounterTop({ B, rnd, piece: S.piece, zf: S.D / 2, kickZ }, counter);
    return [{ x0: -S.W / 2, z0: -S.D / 2, x1: S.W / 2, z1: S.D / 2 }];
  }

  // センターテーブル (style table, design 2026-11-06 §4.9): a top board on four square legs, an apron round the top row
  // (side boards between the legs; the boards and back carcassLayout gives, kept to the apron), open below. Contact
  // patches under the legs.
  function buildTable(S) {
    const { B, rnd, cells } = S;
    const part = model.furnitureParts(S.f)[0];
    const T = model.tableLayout(S.f);
    const z = partDepth(part);
    const { m, x0, x1 } = part;
    const ld = T.legs[0].z1 - T.legs[0].z0;
    for (const l of T.legs) B('wood').box(l.x0, 0, l.z0, l.x1, T.top.y0, l.z1, 0, rnd(), rnd());
    B('wood').box(x0, T.apron.y0, z.zb + ld, x0 + m.left, T.apron.y1, z.zf - ld, 0, rnd(), rnd());
    B('wood').box(x1 - m.right, T.apron.y0, z.zb + ld, x1, T.apron.y1, z.zf - ld, 0, rnd(), rnd());
    B('wood').box(x0, T.top.y0, z.zb, x1, T.top.y1, z.zf, 0, rnd(), rnd());
    const layout = carcassLayout(cells, m, x1 - x0, part.y1 - part.y0, part);
    for (const r of layout.frame) B('wood').box(r.x0, r.y0, z.zIn, r.x1, r.y1, z.zf, 0, rnd(), rnd());
    for (const r of layout.back) if (r.y0 >= T.apron.y0 - 0.01) B('inner').box(r.x0, r.y0, z.zb, r.x1, r.y1, z.zIn, 0, rnd(), rnd());
    addCompartments(partCtx(S, part, z), cells);
    return T.legs.map((l) => ({ x0: l.x0 - 1, z0: l.z0 - 1, x1: l.x1 + 1, z1: l.z1 + 1, inset: 0.8, out: 4 }));
  }

  // A piece resting on another one stands on its top (yById, filled by setFurniture before pieces are placed). One
  // that rests on nothing above the floor (a wall shelf, 2026-11-05 §4.11) floats: it has no floor shadow.
  function placePiece(p, f) {
    p.y = yById.get(f.id) ?? 0;
    p.floating = p.y > 0 && !model.supportOf(f, furnitureById);
    if (p.contact) p.contact.visible = !p.floating && !p.ghostPass;
    p.root.position.set(numOf(f.x) * CM, p.y * CM, numOf(f.z) * CM);
    p.root.rotation.set(0, numOf(f.rotation) * DEG, 0);
    p.root.updateMatrixWorld(true);
    updatePieceBounds(p);
    shadowDirty = true;
  }

  function updatePieceBounds(p) {
    p.worldBox.copy(p.localBox).applyMatrix4(p.root.matrixWorld);
    for (let i = 0; i < p.samples.length; i++) p.worldSamples[i].copy(p.samples[i]).applyMatrix4(p.root.matrixWorld);
  }

  // p.kids: the pieces resting on p's top or standing in its compartments; p.support: the piece p rests on or stands
  // in, p.cellId: the compartment of it p stands in (null on its top) (set by setFurniture once every piece is built).
  function linkKids() {
    for (const p of pieceList) p.kids = [];
    for (const p of pieceList) {
      p.support = pieces.get(model.surfaceOf(p.data, furnitureById)) ?? null;
      p.cellId = (p.support && model.cellOf(p.data, furnitureById)?.id) ?? null;
      p.support?.kids.push(p);
    }
  }

  // The same, as drawn right now: the dragged piece counts where the drag holds it.
  function drawnSupport(p) {
    return drag?.started && drag.id === p.id ? pieces.get(drag.restsOn) ?? null : p.support ?? null;
  }

  function drawnKids(p) {
    const kids = p.kids ?? [];
    const d = drag?.started ? pieces.get(drag.id) : null;
    if (!d || (d.support === p) === (drawnSupport(d) === p)) return kids;
    return drawnSupport(d) === p ? [...kids, d] : kids.filter((q) => q !== d);
  }

  // The compartment (a computeCells cell of its support) p stands in as drawn right now, or null.
  function drawnCell(p) {
    const s = drawnSupport(p);
    const id = drag?.started && drag.id === p.id ? drag.restsIn : p.cellId;
    return (s && id && s.cells.get(id)?.cell) || null;
  }

  // How far (cm) what lies flat under p (its contact shadow, its footprint pad) may reach past each side of p, in
  // p's frame: up to `reach`, but on a top only as far as that top's edges, in a compartment only as far as the space
  // in it (model.cellSpace), and never into p itself.
  const _pc = new THREE.Vector3();
  function roomAround(p, reach) {
    const s = drawnSupport(p);
    if (!s) return { x0: reach, x1: reach, z0: reach, z1: reach };
    const cell = drawnCell(p);
    const b = cell ? model.cellSpace(s.data, cell) : { x0: -s.W / 2, x1: s.W / 2, z0: -s.D / 2, z1: s.D / 2 };
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const [bx, bz] of [[b.x0, b.z0], [b.x1, b.z0], [b.x0, b.z1], [b.x1, b.z1]]) {
      p.root.worldToLocal(s.root.localToWorld(_pc.set(bx * CM, 0, bz * CM)));
      x0 = Math.min(x0, _pc.x / CM);
      x1 = Math.max(x1, _pc.x / CM);
      z0 = Math.min(z0, _pc.z / CM);
      z1 = Math.max(z1, _pc.z / CM);
    }
    const cut = (v) => Math.round(Math.min(reach, Math.max(0, v)) * 100) / 100;
    return { x0: cut(-p.W / 2 - x0), x1: cut(x1 - p.W / 2), z0: cut(-p.D / 2 - z0), z1: cut(z1 - p.D / 2) };
  }

  // The contact shadow of a piece on a top fades out by that top's edges instead of hanging past them: every point of
  // its grids (see contactGeometry; one per foot or post, contactPatches) is held inside the top. The points under
  // the piece stay where they are, so a box keeps its fade; a post at the very edge has its shadow end there.
  function fitContact(p) {
    const g = p.contact?.geometry;
    if (!g) return;
    const a = g.attributes.position.array;
    const base = (p.contactBase ??= Float32Array.from(a));
    const m = roomAround(p, Infinity);
    const x0 = (-p.W / 2 - m.x0) * CM, x1 = (p.W / 2 + m.x1) * CM;
    const z0 = (-p.D / 2 - m.z0) * CM, z1 = (p.D / 2 + m.z1) * CM;
    let moved = false;
    for (let k = 0; k < a.length; k += 3) {
      const x = Math.fround(Math.min(x1, Math.max(x0, base[k])));
      const z = Math.fround(Math.min(z1, Math.max(z0, base[k + 2])));
      if (a[k] === x && a[k + 2] === z) continue;
      a[k] = x;
      a[k + 2] = z;
      moved = true;
    }
    if (!moved) return;
    g.attributes.position.needsUpdate = true;
    g.computeBoundingSphere();
  }

  function disposePiece(p) {
    furnitureGroup.remove(p.root);
    for (const g of p.geos) g.dispose();
    for (const m of p.mats.list) m.dispose();
    p.ghostMat?.dispose();
    if (p.label) {
      p.label.material.map?.dispose();
      p.label.material.dispose();
    }
    removeVolume(p);
    removeOutline(p);
    for (const cs of p.cellList) movingCells.delete(cs);
    fadingPieces.delete(p);
  }

  // ------------------------------------------------------------------------------------- labels
  const measureCtx = makeCanvas(4, 4).getContext('2d');
  let labelFont = 12.5; // px; a little larger on big screens (see resize)

  // style: 'plain' | 'hit' (search pin, tape colours) | 'sel' (edit-mode selection, accent colours)
  function labelCanvas(text, style) {
    const t = themeVals;
    const hit = style === 'hit';
    const sel = style === 'sel';
    const dpr = clamp(globalThis.devicePixelRatio || 1, 1, 3);
    const fs = labelFont;
    const padX = 9;
    const icon = hit ? 14 : 0;
    const h = Math.ceil(fs + 11);
    const arrow = 5;
    const margin = 4;
    const font = `600 ${fs}px ${t.font}`;
    measureCtx.font = font;
    let label = text || '家具';
    const maxW = 170;
    if (measureCtx.measureText(label).width > maxW) {
      while (label.length > 1 && measureCtx.measureText(`${label}…`).width > maxW) label = label.slice(0, -1);
      label += '…';
    }
    const tw = Math.ceil(measureCtx.measureText(label).width);
    const w = tw + padX * 2 + icon;
    const cw = w + margin * 2;
    const ch = h + arrow + margin * 2;
    const c = makeCanvas(cw * dpr, ch * dpr);
    const g = c.getContext('2d');
    g.scale(dpr, dpr);
    g.translate(margin, margin);
    roundRectPath(g, 0, 0, w, h, h / 2);
    g.moveTo(w / 2 - arrow, h - 0.5);
    g.lineTo(w / 2, h + arrow);
    g.lineTo(w / 2 + arrow, h - 0.5);
    g.closePath();
    g.shadowColor = 'rgba(16,24,40,0.22)';
    g.shadowBlur = 3;
    g.shadowOffsetY = 1;
    g.fillStyle = hit ? t.tape : sel ? t.ai : t.surface;
    g.fill();
    g.shadowColor = 'transparent';
    if (!hit && !sel) {
      g.strokeStyle = t.line;
      g.lineWidth = 1;
      g.stroke();
    }
    if (hit) {
      // map-pin glyph
      const px = padX + 4;
      const py = h / 2;
      g.fillStyle = t.tapeInk;
      g.beginPath();
      g.arc(px, py - 1.6, 4.2, Math.PI * 0.85, Math.PI * 2.15);
      g.lineTo(px, py + 5);
      g.closePath();
      g.fill();
      g.fillStyle = t.tape;
      g.beginPath();
      g.arc(px, py - 1.6, 1.6, 0, 6.2832);
      g.fill();
    }
    g.fillStyle = hit ? t.tapeInk : sel ? (luminance(t.ai) > 0.45 ? t.bg : '#ffffff') : t.ink;
    g.font = font;
    g.textBaseline = 'middle';
    g.fillText(label, padX + icon, h / 2 + 0.5);
    return { canvas: c, w: cw, h: ch, anchorY: (margin - 0.5) / ch };
  }

  function makeLabel(p, name) {
    const mat = new THREE.SpriteMaterial({ transparent: true, depthTest: false, depthWrite: false, sizeAttenuation: false, toneMapped: false });
    const sprite = new THREE.Sprite(mat);
    sprite.renderOrder = 50;
    sprite.userData = { fid: p.id, part: 'label' };
    p.label = sprite;
    p.root.add(sprite);
    drawLabel(p, name);
  }

  function drawLabel(p, name = p.data.name) {
    const hit = isHit(p);
    const style = mode === 'edit' && p.id === editSelectedId ? 'sel' : hit ? 'hit' : 'plain';
    const key = `${name}|${style}|${labelFont}|${theme}|${themeVals.font}|${themeVals.tape}|${themeVals.surface}|${themeVals.ai}`;
    if (p.labelKey === key && p.label.material.map) return;
    p.labelKey = key;
    const { canvas: c, w, h, anchorY } = labelCanvas(String(name ?? '').trim(), style);
    const old = p.label.material.map;
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.generateMipmaps = false;
    t.minFilter = THREE.LinearFilter;
    p.label.material.map = t;
    p.label.material.needsUpdate = true;
    old?.dispose();
    p.labelW = w;
    p.labelH = h;
    p.labelAnchorY = anchorY;
    p.label.center.set(0.5, anchorY - (p.labelLift || 0) / h);
    p.label.renderOrder = style === 'plain' ? 50 : 51;
    placeLabel(p);
    scaleLabel(p);
  }

  // Above the piece, and above the pieces on its top.
  function placeLabel(p) {
    let top = p.extent.y1;
    for (const q of drawnKids(p)) top = Math.max(top, (q.root.position.y - p.root.position.y) / CM + q.extent.y1);
    p.label.position.set(0, (top + 6) * CM, 0);
  }

  // Labels of a support and of the pieces on its top would sit in one spot, and labels keep their size on screen
  // however far away they are: where they would overlap, they stack on screen instead (lowest first, the support's
  // on top), each lifted just above the ones below it. Run before every render, for the camera of that frame.
  const _lp = new THREE.Vector3();
  const stack = [];
  const onScreen = (p) => {
    if (!p.label.visible) return false;
    p.root.localToWorld(_lp.copy(p.label.position)).project(camera);
    p.labelX = ((_lp.x + 1) / 2) * viewW;
    p.labelY = ((1 - _lp.y) / 2) * viewH;
    return true;
  };
  // screen rows of the bubble, arrow included (px; the canvas has a 4 px margin, see labelCanvas)
  const bubbleTop = (p) => p.labelY - p.labelLift - p.labelH + 7.5;
  const bubbleBottom = (p) => p.labelY - p.labelLift - 0.5;
  function stackLabels() {
    for (const p of pieceList) p.labelLift = 0;
    for (const s of pieceList) {
      const kids = drawnKids(s);
      if (!kids.length) continue;
      stack.length = 0;
      for (const p of kids) if (onScreen(p)) stack.push(p);
      stack.sort((a, b) => b.labelY - a.labelY);
      if (onScreen(s)) stack.push(s);
      for (let i = 1; i < stack.length; i++) {
        const p = stack[i];
        for (let moved = true; moved;) {
          moved = false;
          for (let j = 0; j < i; j++) {
            const q = stack[j];
            if (Math.abs(p.labelX - q.labelX) >= (p.labelW + q.labelW) / 2 - 8 + 3) continue; // side by side
            if (bubbleBottom(p) <= bubbleTop(q) - 2.5 || bubbleBottom(q) <= bubbleTop(p) - 2.5) continue;
            p.labelLift += bubbleBottom(p) - bubbleTop(q) + 3; // 3 px above it: every lift is ≥ 0.5 px
            moved = true;
          }
        }
      }
    }
    for (const p of pieceList) {
      const cy = p.labelAnchorY - p.labelLift / p.labelH;
      if (p.label.center.y !== cy) p.label.center.y = cy;
    }
  }

  function scaleLabel(p) {
    const P = camera.projectionMatrix.elements;
    const k = viewH > 0 && P[5] > 0 ? 2 / (P[5] * viewH) : 0.001;
    p.label.scale.set(p.labelW * k, p.labelH * k, 1);
  }

  function redrawLabels() {
    if (disposed) return;
    themeVals = readTheme();
    for (const p of pieceList) {
      p.labelKey = '';
      drawLabel(p);
    }
    requestRender();
  }

  function labelShown(p) {
    return p.label.visible && p.labelTarget > 0 && p.labelOpacity > 0.3;
  }

  // A search hit is in one of p's compartments, or in a box standing in one of them (its support counts as found too).
  function isHit(p) {
    return hitsByPiece.has(p.id) || !!p.kids?.some((q) => q.cellId && hitsByPiece.has(q.id));
  }

  function updateLabelTargets() {
    const searching = hitsByPiece.size > 0;
    for (const p of pieceList) {
      const hit = isHit(p);
      let target;
      // a box in a compartment stands under its support's label: it is named only as a search hit (view mode) or
      // while it is selected (edit mode: its label is where it is taken, the support's front covering it)
      if (roomPart()) target = 0;
      else if (p.cellId) target = (mode === 'edit' ? p.id === editSelectedId : hit && p.id !== focusedId) ? 1 : 0;
      // any other piece selected in edit mode drops its label: its handles stand around it where the label would
      // cover them, and the panel names it
      else if (mode === 'edit') target = p.id === editSelectedId ? 0 : 1;
      else if (focusedId) target = hit && p.id !== focusedId ? 1 : 0;
      else target = searching && !hit ? 0.45 : 1;
      if (p.labelTarget !== target) {
        p.labelFrom = p.labelOpacity;
        p.labelTarget = target;
        p.labelT0 = now();
        if (reducedMotion || !shownOnce) {
          p.labelOpacity = target;
          applyLabelOpacity(p);
        } else {
          fadingPieces.add(p);
        }
      }
    }
  }

  function applyLabelOpacity(p) {
    p.label.material.opacity = p.labelOpacity;
    p.label.visible = p.labelOpacity > 0.01;
  }

  // ---------------------------------------------------------------------------- search glows
  function rebuildGlows() {
    for (const g of glows) {
      g.parent?.remove(g);
      g.geometry.dispose();
    }
    glows.length = 0;
    const glow = (p, cid) => {
      const cs = p.cells.get(cid);
      if (!cs || glows.some((g) => g.userData.fid === p.id && g.userData.cellId === cid)) return;
      const b = clamp(Math.min(cs.glowW, cs.glowH) * 0.07, 0.6, 1.5);
      const mesh = new THREE.Mesh(frameGeometry(cs.glowW, cs.glowH, b, 0.3), glowMat);
      mesh.raycast = noRaycast;
      mesh.position.copy(cs.glowPos);
      mesh.renderOrder = 6;
      mesh.userData.fid = p.id;
      mesh.userData.cellId = cid;
      mesh.visible = !p.ghostPass;
      cs.glowParent.add(mesh);
      glows.push(mesh);
    };
    for (const [fid, set] of hitsByPiece) {
      const p = pieces.get(fid);
      if (!p) continue;
      for (const cid of set) glow(p, cid);
      // a box in a compartment lights that compartment of its support as well (a closed slide or door hides the box)
      if (p.cellId) glow(p.support, p.cellId);
    }
  }

  // ----------------------------------------------------------------------- selection visuals
  function removeVolume(p) {
    if (!p.volume) return;
    p.volume.parent?.remove(p.volume);
    p.volume.geometry.dispose();
    p.volume.material.dispose();
    p.volume = null;
  }

  // Translucent tape-yellow volume inside the selected compartment.
  function ensureVolume(p, cs) {
    if (p.volume?.userData.cellId === cs.id) return;
    removeVolume(p);
    const [x0, y0, z0, x1, y1, z1] = cs.volumeBox;
    if (x1 - x0 < 0.5 || y1 - y0 < 0.5 || z1 - z0 < 0.5) return;
    const geo = new THREE.BoxGeometry((x1 - x0) * CM, (y1 - y0) * CM, (z1 - z0) * CM);
    // as bright as the compartment is open (one already open for a box in it shows the volume at once)
    const mat = new THREE.MeshBasicMaterial({
      color: tapeColor.clone(), transparent: true, opacity: 0.3 * easeInOut(cs.t), depthWrite: false, toneMapped: false,
    });
    // over a dark finish a yellow tint turns olive; adding light instead reads as a lit, warm interior
    if (p.mats.dark) mat.blending = THREE.AdditiveBlending;
    const mesh = new THREE.Mesh(geo, mat);
    mesh.raycast = noRaycast;
    mesh.position.set(((x0 + x1) / 2) * CM, ((y0 + y1) / 2) * CM, ((z0 + z1) / 2) * CM);
    mesh.renderOrder = 4;
    mesh.userData = { cellId: cs.id };
    cs.volumeParent.add(mesh);
    p.volume = mesh;
  }

  function applyCell(cs) {
    const k = easeInOut(cs.t);
    if (cs.group) cs.group.apply(Math.max(...cs.group.cells.map((c) => easeInOut(c.t))));
    else if (cs.kind === 'drawer' || cs.kind === 'tray') cs.mover.position.z = k * cs.amount * CM;
    else if (cs.kind === 'door') cs.mover.rotation.y = k * cs.amount;
    else if (cs.kind === 'slide') cs.mover.position.x = k * cs.amount * CM;
    else if (cs.kind === 'lid') {
      cs.mover.rotation.x = k * cs.amount;
      if (cs.hinge) cs.mover.position.z = (cs.hinge.z + k * cs.hinge.shift) * CM;
    }
    const p = pieces.get(cs.pieceId);
    if (p?.volume?.userData.cellId === cs.id) p.volume.material.opacity = 0.3 * k;
    shadowDirty = true;
  }

  // Slide open the panel that uncovers the half slideSide picks.
  function pickSlidePanel(p, cs) {
    const right = slideSide(p, cs) > 0;
    cs.slide.side = right ? 1 : -1;
    cs.mover = right ? cs.slide.front : cs.slide.back;
    cs.amount = right ? -cs.slide.dist : cs.slide.dist;
    cs.slide.front.position.x = 0;
    cs.slide.back.position.x = 0;
  }

  // The half of slide compartment cs of p to uncover, seen from its front: +1 the right one, −1 the left one. The half
  // holding the centre of the box shown in it (boxShown); for the compartment itself the half picked while it stayed
  // open (a tap on its closed half, a box shown in it), else the half holding more of the boxes in it; else (or on a
  // tie) the half facing the room origin (the middle of a room without an outline), where model.cellFront puts a new
  // box.
  function slideSide(p, cs) {
    const half = (q) => {
      const at = drag?.started && drag.id === q.id ? drag : q.data;
      return halfAt(p, cs, numOf(at.x), numOf(at.z));
    };
    const box = boxShown();
    if (box?.support === p && box.cellId === cs.id) return half(box) || roomSide(p, true);
    if (cs.picked) return cs.picked;
    let n = 0;
    for (const q of p.kids ?? []) if (q.cellId === cs.id) n += half(q);
    return Math.sign(n) || roomSide(p, true);
  }

  // The half of slide compartment cs of p that the room point (x, z) (cm) lies in, seen from its front: +1, −1, or 0 in
  // the middle.
  function halfAt(p, cs, x, z) {
    const lx = model.toLocal(p.data, x, z).lx - (cs.cell.x0 + cs.cell.x1) / 2;
    return lx > 1e-6 ? 1 : lx < -1e-6 ? -1 : 0;
  }

  // The box in a compartment that is selected (in edit mode, the edit-selected piece): its support's compartment
  // opens to show it. Null when the selected piece stands in none.
  function boxShown() {
    const q = pieces.get(mode === 'edit' ? editSelectedId : selection.furnitureId);
    return q?.cellId ? q : null;
  }

  function applyOpenTargets() {
    const t = now();
    const box = boxShown();
    for (const p of pieceList) {
      for (const cs of p.cellList) {
        const selected = mode === 'view' && p.id === selection.furnitureId && cs.id === selection.cellId;
        // the compartment of the box shown in it opens too, without the yellow volume (the box is what is selected)
        const showing = box?.support === p && box.cellId === cs.id;
        let target = selected || showing ? 1 : 0;
        // a slide keeps the half last picked (a tap on its closed half, a box shown in it) while it stays open
        if (!target) cs.picked = 0;
        else if (showing && cs.slide) cs.picked = slideSide(p, cs);
        if (selected) ensureVolume(p, cs);
        cs.reopen = false;
        if (target === 1 && cs.slide && cs.t > 0 && cs.slide.side !== slideSide(p, cs)) {
          // open on the other half: it closes, then opens the half it should (stepCells); without motion at once
          if (reducedMotion || !shownOnce) {
            pickSlidePanel(p, cs);
            Object.assign(cs, { target: 1, from: 1, t: 1 });
            applyCell(cs);
            continue;
          }
          cs.reopen = true;
          target = 0;
        }
        if (cs.target === target) continue;
        if (target === 1 && cs.slide && cs.t === 0) pickSlidePanel(p, cs);
        if (target === 1 && cs.hinge && cs.t === 0) fitLid(p, cs);
        // a すき間ワゴン starting to slide out stops short of the wall in front (fitSideSlide)
        if (target === 1 && cs.group?.fit && cs.group.cells.every((q) => q.t === 0)) cs.group.fit(p);
        // a front shared with a sibling (makeGroup) opens from where it is, so switching between them keeps it open
        if (target === 1 && cs.group && cs.t === 0) cs.t = Math.max(...cs.group.cells.map((c) => c.t));
        cs.target = target;
        cs.from = cs.t;
        cs.t0 = t;
        if (reducedMotion || !shownOnce) {
          cs.t = target;
          applyCell(cs);
        } else {
          movingCells.add(cs);
        }
      }
      if (p.volume && !(mode === 'view' && p.id === selection.furnitureId && p.cells.get(selection.cellId)?.id === p.volume.userData.cellId)) {
        // it fades out as its compartment closes, and goes at once when the compartment stays open for a box in it
        const cs = p.cells.get(p.volume.userData.cellId);
        if (!cs || cs.t <= 0 || reducedMotion || cs.target === 1 || cs.reopen) removeVolume(p);
      }
    }
  }

  function removeOutline(p) {
    if (!p.outline) return;
    p.root.remove(p.outline.group);
    for (const g of p.outline.geos) g.dispose();
    p.outline = null;
  }

  function ensureOutline(p) {
    const m = roomAround(p, 5); // the footprint pad's margin
    const padKey = `${m.x0} ${m.x1} ${m.z0} ${m.z1}`;
    if (p.outline?.padKey === padKey) return p.outline;
    removeOutline(p);
    const e = p.extent;
    const geos = [];
    const group = new THREE.Group();
    const w = (e.x1 - e.x0) * CM;
    const h = (e.y1 - e.y0) * CM;
    const d = (e.z1 - e.z0) * CM;
    const box = new THREE.BoxGeometry(w, h, d);
    const edges = new THREE.EdgesGeometry(box);
    box.dispose();
    edges.translate(((e.x0 + e.x1) / 2) * CM, ((e.y0 + e.y1) / 2) * CM, ((e.z0 + e.z1) / 2) * CM);
    geos.push(edges);
    const lines = new THREE.LineSegments(edges, outlineMat);
    const hidden = new THREE.LineSegments(edges, outlineHiddenMat);
    lines.renderOrder = 8;
    hidden.renderOrder = 9;
    // footprint pad on the floor, or on the top the piece stands on
    const fx0 = -p.W / 2 - m.x0;
    const fx1 = p.W / 2 + m.x1;
    const fz0 = -p.D / 2 - m.z0;
    const fz1 = p.D / 2 + m.z1;
    const fillGeo = new THREE.PlaneGeometry((fx1 - fx0) * CM, (fz1 - fz0) * CM);
    fillGeo.rotateX(-Math.PI / 2);
    fillGeo.translate(((fx0 + fx1) / 2) * CM, 0.003, ((fz0 + fz1) / 2) * CM);
    const ring = new Batch();
    const b = 2;
    ring.box(fx0, 0.25, fz0, fx1, 0.3, fz0 + b, 0).box(fx0, 0.25, fz1 - b, fx1, 0.3, fz1, 0)
      .box(fx0, 0.25, fz0 + b, fx0 + b, 0.3, fz1 - b, 0).box(fx1 - b, 0.25, fz0 + b, fx1, 0.3, fz1 - b, 0);
    const ringGeo = ring.build();
    geos.push(fillGeo, ringGeo);
    const fillMesh = new THREE.Mesh(fillGeo, footFillMat);
    const ringMesh = new THREE.Mesh(ringGeo, footLineMat);
    fillMesh.renderOrder = 2;
    ringMesh.renderOrder = 3;
    for (const o of [lines, hidden, fillMesh, ringMesh]) o.raycast = noRaycast;
    group.add(lines, hidden, fillMesh, ringMesh);
    p.root.add(group);
    p.outline = { group, geos, padKey };
    return p.outline;
  }

  // Red for the selected piece: it overlaps another piece in the same place (the floor, one top or one compartment; a
  // support and the pieces on it or in it never count), and while it is dragged over a top, also when it cannot go
  // onto that top (held in a compartment, when it does not fit in there).
  function overlapsOthers(p) {
    const d = drag?.id === p.id && drag.started ? drag : null;
    const f = d ? { ...p.data, x: d.x, z: d.z, restsOn: d.restsOn, restsIn: d.restsIn } : p.data;
    const holder = d?.restsOn ? furnitureById.get(d.restsOn) : null;
    const problem = holder && (d.restsIn
      ? model.cellPlacementProblem(f, holder, model.findCell(holder, d.restsIn), furnitureList)
      : model.placementProblem(f, holder, room, furnitureList));
    if (problem) return true;
    // in the way of a door that opens into the room (design 2026-11-12)
    if (model.swingBlocked(f, room, furnitureById)) return true;
    // (and, under a sloped ceiling, when its top is above the ceiling over it: design 2026-11-11 §1)
    if (room && model.shapedCeiling(room) && model.hitsCeiling(f, room, furnitureById)) return true;
    return pieceList.some((q) => model.conflicts(f, q.data, furnitureById));
  }

  function tintPiece(p) {
    const selected = mode === 'edit' && p.id === editSelectedId;
    for (const m of p.mats.list) {
      if (selected && p.overlap) m.emissive.copy(dangerColor).multiplyScalar(0.32);
      else if (selected) m.emissive.copy(aiColor).multiplyScalar(0.1);
      else m.emissive.copy(BLACK);
    }
  }

  function applyEditVisuals() {
    for (const p of pieceList) {
      const selected = mode === 'edit' && p.id === editSelectedId;
      if (!selected) {
        removeOutline(p);
        p.overlap = false;
        tintPiece(p);
        continue;
      }
      ensureOutline(p);
      p.overlap = overlapsOthers(p);
      tintPiece(p);
    }
    const col = pieces.get(editSelectedId)?.overlap ? dangerColor : aiColor;
    footFillMat.color.copy(col);
    footLineMat.color.copy(col);
    outlineMat.color.copy(col);
    outlineHiddenMat.color.copy(col);
    if (roomRes?.grid) roomRes.grid.visible = mode === 'edit';
    if (roomRes?.swings) roomRes.swings.visible = mode === 'edit';
  }

  // -------------------------------------------------------------------------------- occlusion
  const _ray = new THREE.Ray();
  const _box = new THREE.Box3();
  const _dir = new THREE.Vector3();
  const _hitPt = new THREE.Vector3();
  const _hides = new Set();

  function occludes(q, f, camPos) {
    _box.copy(q.worldBox).expandByScalar(-0.01);
    if (_box.isEmpty()) return false;
    for (const s of f.worldSamples) {
      _dir.subVectors(s, camPos);
      const len = _dir.length();
      if (len < 1e-6) continue;
      _dir.divideScalar(len);
      _ray.set(camPos, _dir);
      if (_ray.intersectBox(_box, _hitPt) && _hitPt.distanceTo(camPos) < len - 0.02) return true;
    }
    return false;
  }

  // Furniture between the camera and the focused piece turns into a faint ghost (and stops catching taps). A piece
  // resting on the focused one only covers its top: it stays. One resting on a ghost fades with it, rather than hang
  // solid in the air in front of the focused piece (catching the taps meant for it). A focused piece in a compartment
  // is seen through the open front of that compartment: its support stays.
  function updateOccluders(camPos = camera.position) {
    const f = mode === 'view' && focusedId ? pieces.get(focusedId) : null;
    const t = now();
    _hides.clear();
    // 編集モード's 部屋 (design 2026-11-19): every piece is a faint ghost, out of the way of the room's handles and taps
    if (roomPart()) for (const p of pieceList) _hides.add(p);
    const home = f?.cellId ? f.support : null;
    if (f) for (const p of pieceList) if (p !== f && p.support !== f && p !== home && occludes(p, f, camPos)) _hides.add(p);
    for (const p of pieceList) {
      const ghost = _hides.has(p) || (p !== f && _hides.has(p.support));
      if (ghost === p.ghost) continue;
      p.ghost = ghost;
      p.fadeFrom = p.fade;
      p.fadeTarget = ghost ? GHOST : 1;
      p.fadeT0 = t;
      if (reducedMotion || !shownOnce) {
        p.fade = p.fadeTarget;
        applyFade(p);
      } else {
        fadingPieces.add(p);
      }
    }
  }

  function applyFade(p) {
    const ghosted = p.fade < 0.999;
    if (p.ghostPass !== ghosted) {
      setGhostPass(p, ghosted);
      if (p.contact) p.contact.visible = !ghosted && !p.floating;
      for (const g of glows) if (g.userData.fid === p.id) g.visible = !ghosted;
    }
    if (ghosted) p.ghostMat.opacity = Math.min(0.8, p.fade);
  }

  function ghostMaterial(color) {
    return new THREE.MeshLambertMaterial({ color, transparent: true, depthWrite: false, opacity: 0.8 });
  }

  // A faded piece swaps to one plain translucent material (a single shader shared by every ghost, so fading
  // never compiles per-material variants mid-flight) and first draws a depth-only copy of itself, so only its
  // front-most surfaces blend in: it reads as one clean pane instead of a tangle of inner boards. Glows and the
  // selection volume (lower renderOrder) are drawn before it and stay visible behind it.
  function setGhostPass(p, on) {
    p.ghostPass = on;
    if (on && !p.ghostMeshes) {
      p.ghostMat = ghostMaterial(p.mats.get('wood').color.clone().lerp(WHITE, 0.35));
      p.ghostMeshes = [];
      for (const mesh of p.solidMeshes) {
        mesh.userData.material = mesh.material;
        const g = new THREE.Mesh(mesh.geometry, ghostDepthMat);
        g.raycast = noRaycast;
        g.renderOrder = 30;
        g.position.copy(mesh.position);
        g.quaternion.copy(mesh.quaternion);
        g.scale.copy(mesh.scale);
        mesh.parent.add(g);
        p.ghostMeshes.push(g);
      }
    }
    if (!p.ghostMeshes) return;
    for (const g of p.ghostMeshes) g.visible = on;
    for (const mesh of p.solidMeshes) {
      mesh.renderOrder = on ? 31 : 0;
      mesh.material = on ? p.ghostMat : mesh.userData.material;
    }
  }

  // ----------------------------------------------------------------------------- projection
  function effectiveInsets(ins, out) {
    const w = Math.max(1, viewW);
    const h = Math.max(1, viewH);
    let { top, right, bottom, left } = ins;
    const minW = w * 0.4;
    const minH = h * 0.26;
    if (w - left - right < minW) {
      const s = Math.max(0, w - minW) / Math.max(1, left + right);
      left *= s;
      right *= s;
    }
    if (h - top - bottom < minH) {
      const s = Math.max(0, h - minH) / Math.max(1, top + bottom);
      top *= s;
      bottom *= s;
    }
    out.top = top;
    out.right = right;
    out.bottom = bottom;
    out.left = left;
    return out;
  }

  // Vertical field of view across the canvas: wide enough that a portrait phone still sees ~30° across.
  function baseFov() {
    const a = Math.max(0.2, viewW / Math.max(1, viewH));
    return clamp(2 * Math.atan(Math.tan(15 * DEG) / a), 34 * DEG, 62 * DEG);
  }

  const _ins = { top: 0, right: 0, bottom: 0, left: 0 };
  let fovK = 1; // field-of-view factor: 1, or TOP_FOV in the top view (animated by camera flights)
  // Shifts the projection centre into the area the UI leaves uncovered (camera.setViewOffset), keeping the
  // pixel scale of the canvas unchanged.
  function applyProjection(cam, ins, k = fovK) {
    const w = Math.max(1, viewW);
    const h = Math.max(1, viewH);
    const e = effectiveInsets(ins, _ins);
    const fullW = w + Math.abs(e.left - e.right);
    const fullH = h + Math.abs(e.top - e.bottom);
    cam.aspect = fullW / fullH;
    cam.fov = (2 * Math.atan((Math.tan((baseFov() * k) / 2) * fullH) / h)) / DEG;
    cam.setViewOffset(fullW, fullH, Math.max(0, e.right - e.left), Math.max(0, e.bottom - e.top), w, h);
    cam.updateProjectionMatrix();
  }

  function updateProjection() {
    applyProjection(camera, insetsNow);
    for (const p of pieceList) scaleLabel(p);
    wallsStale = true; // (what the camera has in view changed)
  }

  function visibleRect(ins) {
    const w = Math.max(1, viewW);
    const h = Math.max(1, viewH);
    const e = effectiveInsets(ins, _ins);
    return { x0: -1 + (2 * e.left) / w, x1: 1 - (2 * e.right) / w, y0: -1 + (2 * e.bottom) / h, y1: 1 - (2 * e.top) / h };
  }

  // ---------------------------------------------------------------------------------- framing
  const pose = { pos: new THREE.Vector3(), target: new THREE.Vector3(), k: 1 };
  const _fitTarget = new THREE.Vector3();
  const _right = new THREE.Vector3();
  const _up = new THREE.Vector3();
  const fitPts = Array.from({ length: 64 }, () => new THREE.Vector3());
  let fitPad = new Float32Array(64 * 2); // px a point needs around it: half width, height above (labels)
  let fitCount = 0;
  const addFit = (x, y, z, padX = 0, padUp = 0) => {
    // (full, as with many pieces in the room: twice the slots)
    if (fitCount >= fitPts.length) {
      const n = fitPts.length * 2;
      while (fitPts.length < n) fitPts.push(new THREE.Vector3());
      const pad = new Float32Array(n * 2);
      pad.set(fitPad);
      fitPad = pad;
    }
    fitPad[fitCount * 2] = padX;
    fitPad[fitCount * 2 + 1] = padUp;
    fitPts[fitCount++].set(x, y, z);
  };

  function placeFitCam(target, dir, d) {
    fitCam.position.copy(dir).multiplyScalar(d).add(target);
    fitCam.up.set(0, 1, 0);
    fitCam.lookAt(target);
    fitCam.updateMatrixWorld();
  }

  function fitsAt(rect, margin) {
    const mx = ((rect.x1 - rect.x0) * margin) / 2;
    const my = ((rect.y1 - rect.y0) * margin) / 2;
    const kx = 2 / Math.max(1, viewW);
    const ky = 2 / Math.max(1, viewH);
    for (let i = 0; i < fitCount; i++) {
      _v.copy(fitPts[i]).applyMatrix4(fitCam.matrixWorldInverse);
      if (_v.z > -0.1) return false;
      _v.applyMatrix4(fitCam.projectionMatrix);
      const px = fitPad[i * 2] * kx;
      const py = fitPad[i * 2 + 1] * ky;
      if (_v.x - px < rect.x0 + mx || _v.x + px > rect.x1 - mx || _v.y < rect.y0 + my || _v.y + py > rect.y1 - my) return false;
    }
    return true;
  }

  function solveDistance(dir, target, rect, margin, far = 250) {
    let lo = 0.2;
    let hi = far;
    placeFitCam(target, dir, hi);
    if (!fitsAt(rect, margin)) return hi;
    for (let i = 0; i < 26; i++) {
      const mid = (lo + hi) / 2;
      placeFitCam(target, dir, mid);
      if (fitsAt(rect, margin)) hi = mid;
      else lo = mid;
    }
    return hi;
  }

  // Smallest distance along `dir` at which every fit point lands inside the visible rect, centred in it. Only the
  // first `core` points set the horizontal centre, so a door that would swing out to one side keeps its piece centred.
  function fitPose(dir, target0, ins, margin, out, k = 1, core = Infinity) {
    out.k = k;
    applyProjection(fitCam, ins, k);
    const rect = visibleRect(ins);
    const target = _fitTarget.copy(target0);
    let d = 1;
    const far = 250 / Math.min(1, k); // a narrow lens needs to stand back further
    for (let iter = 0; iter < 3; iter++) {
      d = solveDistance(dir, target, rect, margin, far);
      placeFitCam(target, dir, d);
      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      const kx = 2 / Math.max(1, viewW);
      const ky = 2 / Math.max(1, viewH);
      for (let i = 0; i < fitCount; i++) {
        _v.copy(fitPts[i]).project(fitCam);
        if (i < core) {
          minX = Math.min(minX, _v.x - fitPad[i * 2] * kx);
          maxX = Math.max(maxX, _v.x + fitPad[i * 2] * kx);
        }
        minY = Math.min(minY, _v.y);
        maxY = Math.max(maxY, _v.y + fitPad[i * 2 + 1] * ky);
      }
      const cx = (minX + maxX) / 2 - (rect.x0 + rect.x1) / 2;
      const cy = (minY + maxY) / 2 - (rect.y0 + rect.y1) / 2;
      const P = fitCam.projectionMatrix.elements;
      _right.setFromMatrixColumn(fitCam.matrixWorld, 0);
      _up.setFromMatrixColumn(fitCam.matrixWorld, 1);
      target.addScaledVector(_right, (cx * d) / P[0]).addScaledVector(_up, (cy * d) / P[5]);
    }
    d = solveDistance(dir, target, rect, margin, far);
    out.target.copy(target);
    out.pos.copy(dir).multiplyScalar(d).add(target);
    return out;
  }

  const _dirV = new THREE.Vector3();
  const _t0 = new THREE.Vector3();

  // +1 when the middle of the room's bounds (the room origin with `origin`) lies to the piece's right (local +x), seen
  // from its front; −1 otherwise.
  function roomSide(p, origin = false) {
    const r = numOf(p.data.rotation) * DEG;
    const x = p.root.position.x - (origin ? 0 : roomRes?.cx ?? 0) * CM;
    const z = p.root.position.z - (origin ? 0 : roomRes?.cz ?? 0) * CM;
    return -x * Math.cos(r) + z * Math.sin(r) >= 0 ? 1 : -1;
  }

  // A piece in a compartment is seen from its support's front, however it is turned in there, and framed as closely as
  // a box on a top, with a little of that compartment around it (so the camera stands outside the support, looking
  // in). There the camera also stays below the ceiling, looking less steeply down into a high compartment, and inside
  // the room as long as the box itself, opened, still fits in view from there.
  function piecePose(p, ins, out) {
    const home = p.cellId ? p.support : null;
    const c = home?.cells.get(p.cellId)?.cell;
    const r = numOf((home ?? p).data.rotation) * DEG;
    const nx = Math.sin(r);
    const nz = Math.cos(r);
    const rx = Math.cos(r);
    const rz = -Math.sin(r);
    // a すき間ワゴン is framed from the side its shelves open on (−x), SIDE_YAW round from its front
    const yaw = !home && p.sideOpen ? -SIDE_YAW : 12 * DEG * roomSide(home ?? p);
    const hx = nx * Math.cos(yaw) + rx * Math.sin(yaw);
    const hz = nz * Math.cos(yaw) + rz * Math.sin(yaw);
    let elev = clamp(lerp(30, 12, (p.extent.y1 - 60) / 110), 12, 30) * DEG;
    const aim = () => _dirV.set(hx * Math.cos(elev), Math.sin(elev), hz * Math.cos(elev)).normalize();
    fitCount = 0;
    const e = p.extent;
    const mw = p.root.matrixWorld;
    for (const x of [e.x0, e.x1]) for (const y of [e.y0, e.y1]) for (const z of [e.z0, e.z1]) addFit(x * CM, y * CM, z * CM);
    // room in front for drawers and doors to open into without moving the camera again
    if (p.reach > 0) for (const x of [e.x0, e.x1]) for (const y of [e.y0, e.y1]) addFit(x * CM, y * CM, (e.z1 + p.reach) * CM);
    // and above for a lid to lift into (it leans back a little at ~100°; in a compartment, up to the board above)
    const lift = c ? Math.min(p.lift, c.y1 - c.y0 - e.y1) : p.lift;
    if (lift > 0) for (const x of [e.x0, e.x1]) for (const z of [e.z0 - lift * 0.2, e.z0]) addFit(x * CM, (e.y1 + lift) * CM, z * CM);
    for (let i = 0; i < fitCount; i++) fitPts[i].applyMatrix4(mw);
    const own = fitCount;
    // and what stands on its top (world box corners)
    for (const q of p.kids ?? []) {
      const b = q.worldBox;
      for (const x of [b.min.x, b.max.x]) for (const y of [b.min.y, b.max.y]) for (const z of [b.min.z, b.max.z]) addFit(x, y, z);
    }
    // and the front of the compartment it stands in, across its width and above it by a margin (cm) but within the
    // compartment: the boards and the edge of the opening nearest to it, not the whole front
    if (c) {
      const m = Math.max(15, 0.4 * Math.max(p.W, p.D, p.H));
      let x0 = Infinity;
      let x1 = -Infinity;
      let y1 = -Infinity;
      for (let i = 0; i < 8; i++) {
        home.root.worldToLocal(_v.copy(fitPts[i]));
        x0 = Math.min(x0, _v.x / CM);
        x1 = Math.max(x1, _v.x / CM);
        y1 = Math.max(y1, _v.y / CM);
      }
      for (const x of [Math.max(c.x0, x0 - m), Math.min(c.x1, x1 + m)]) {
        for (const y of [c.y0, Math.min(c.y1, y1 + m)]) {
          home.root.localToWorld(_v.set(x * CM, y * CM, c.z1 * CM));
          addFit(_v.x, _v.y, _v.z);
        }
      }
    }
    p.worldBox.getCenter(_t0);
    fitPose(aim(), _t0, ins, 0.1, out, 1, 8);
    if (!c || !roomRes) return out;
    // under the ceiling: a lower angle (down to a little below level) until the camera fits under it
    const ceiling = (roomRes.H - 10) * CM;
    for (let i = 0; i < 4 && out.pos.y > ceiling + 1e-4; i++) {
      elev = Math.asin(clamp((ceiling - out.target.y) / out.pos.distanceTo(out.target), -0.25, Math.sin(elev) - 0.02));
      fitPose(aim(), _t0, ins, 0.1, out, 1, 8);
    }
    // inside the room, 10 cm off the walls, unless the box itself with its drawers or lid open no longer fits in view
    // from there; and never closer than 10 cm in front of the support
    let d = out.pos.distanceTo(out.target);
    let wall = Infinity;
    const W = (roomRes.W / 2 - 10) * CM;
    const D = (roomRes.D / 2 - 10) * CM;
    // (in a room with an outline, 10 cm inside the nearest of its walls that the camera would stand on, or within 10 cm
    // beyond its ends, along the view ray)
    if (roomRes.outline) wall = toWall(out.target.x / CM, out.target.z / CM, _dirV.x, _dirV.z, 10, 10) * CM;
    else {
      if (Math.abs(_dirV.x) > 1e-6) wall = Math.min(wall, (Math.sign(_dirV.x) * W - out.target.x) / _dirV.x);
      if (Math.abs(_dirV.z) > 1e-6) wall = Math.min(wall, (Math.sign(_dirV.z) * D - out.target.z) / _dirV.z);
    }
    if (d > wall) {
      const all = fitCount;
      fitCount = own;
      d = Math.max(wall, solveDistance(_dirV, out.target, visibleRect(ins), 0.1));
      fitCount = all;
    }
    const lz = home.root.worldToLocal(_v.copy(out.target)).z;
    d = Math.max(d, ((home.D / 2 + 10) * CM - lz) / (Math.cos(yaw) * Math.cos(elev)));
    out.pos.copy(_dirV).multiplyScalar(d).add(out.target);
    return out;
  }

  function overviewPose(ins, out) {
    if (!roomRes) {
      out.target.set(0, 0.4, 0);
      out.pos.set(0, 3.6, 5.6);
      out.k = 1;
      return out;
    }
    const W = roomRes.W * CM;
    const D = roomRes.D * CM;
    const H = roomRes.H * CM;
    const rect = visibleRect(ins);
    const aspect = ((rect.x1 - rect.x0) * viewW) / Math.max(1, (rect.y1 - rect.y0) * viewH);
    const az = (aspect < 0.95 ? 9 : 26) * DEG;
    const el = (aspect < 0.95 ? 44 : 38) * DEG;
    _dirV.set(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
    if (roomRes.outline) {
      // the slab's outer corners as it draws them, and the same corners at H where a wall that stays standing ends:
      // every wall first, then without the walls cut away from there (when any are), as for the side walls below
      const fillRim = (standing) => {
        fitCount = 0;
        for (const c of roomRes.rim) addFit(c.x * CM, -BASE_H * CM, c.z * CM);
        for (const c of roomRes.rim) if (c.walls.some((k) => standing[k])) addFit(c.x * CM, H, c.z * CM);
        for (const p of pieceList) {
          _box.copy(p.worldBox);
          addFit(_box.min.x, _box.max.y, _box.min.z);
          addFit(_box.max.x, _box.max.y, _box.max.z);
          _v.copy(p.label.position);
          p.root.localToWorld(_v);
          addFit(_v.x, _v.y, _v.z, p.labelW / 2, p.labelH);
        }
      };
      fillRim(roomRes.walls.map(() => true));
      _t0.set(roomRes.cx * CM, H * 0.22, roomRes.cz * CM);
      fitPose(_dirV, _t0, ins, 0.05, out);
      const standing = roomRes.walls.map((w) => !w.isCut(out.pos));
      if (standing.includes(false)) {
        fillRim(standing);
        fitPose(_dirV, _t0, ins, 0.05, out);
      }
      return out;
    }
    const t = WALL_T * CM;
    const fillPoints = (withSides) => {
      fitCount = 0;
      // the slab's outer bottom edge and the outer top corners of the walls that stay standing
      for (const x of [-W / 2 - t, W / 2 + t]) for (const z of [-D / 2 - t, D / 2 + t]) addFit(x, -BASE_H * CM, z);
      addFit(-W / 2 - t, H, -D / 2 - t);
      addFit(W / 2 + t, H, -D / 2 - t);
      if (withSides.left) addFit(-W / 2 - t, H, D / 2 + t);
      if (withSides.right) addFit(W / 2 + t, H, D / 2 + t);
      for (const p of pieceList) {
        _box.copy(p.worldBox);
        addFit(_box.min.x, _box.max.y, _box.min.z);
        addFit(_box.max.x, _box.max.y, _box.max.z);
        _v.copy(p.label.position);
        p.root.localToWorld(_v);
        addFit(_v.x, _v.y, _v.z, p.labelW / 2, p.labelH);
      }
    };
    fillPoints({ left: true, right: true });
    _t0.set(0, H * 0.22, 0);
    fitPose(_dirV, _t0, ins, 0.05, out);
    // drop the far corners of side walls that end up cut away from there, then fit again
    const left = out.pos.x >= -W / 2 + CUT_MARGIN;
    const right = out.pos.x <= W / 2 - CUT_MARGIN;
    if (!left || !right) {
      fillPoints({ left, right });
      fitPose(_dirV, _t0, ins, 0.05, out);
    }
    return out;
  }

  function topPose(ins, out) {
    const W = (roomRes?.W ?? 360) * CM;
    const D = (roomRes?.D ?? 270) * CM;
    const cx = (roomRes?.cx ?? 0) * CM; // the middle of the room's bounds
    const cz = (roomRes?.cz ?? 0) * CM;
    _dirV.set(0, 1, 0.001).normalize();
    fitCount = 0;
    // (in a room with an outline, the slab's outer corners: a sharp corner reaches further out than a wall is thick)
    if (roomRes?.outline) for (const c of roomRes.rim) addFit(c.x * CM, 0, c.z * CM);
    else for (const x of [cx - W / 2, cx + W / 2]) for (const z of [cz - D / 2, cz + D / 2]) addFit(x, 0, z);
    for (const p of pieceList) {
      addFit(p.worldBox.min.x, p.worldBox.max.y, p.worldBox.min.z);
      addFit(p.worldBox.max.x, p.worldBox.max.y, p.worldBox.max.z);
      _v.copy(p.label.position);
      p.root.localToWorld(_v);
      addFit(_v.x, _v.y, _v.z, p.labelW / 2, p.labelH);
    }
    _t0.set(cx, 0, cz);
    return fitPose(_dirV, _t0, ins, 0.05, out, TOP_FOV);
  }

  function framedPose(fr, ins, out) {
    if (fr?.kind === 'piece') {
      const p = pieces.get(fr.id);
      if (p) return piecePose(p, ins, out);
    }
    if (fr?.kind === 'top') return topPose(ins, out);
    return overviewPose(ins, out);
  }

  // ------------------------------------------------------------------------------- camera fly
  const fly = {
    active: false, t0: 0, dur: FLY_MS, dTheta: 0, fromK: 1, toK: 1,
    fromT: new THREE.Vector3(), toT: new THREE.Vector3(), fromS: new THREE.Spherical(), toS: new THREE.Spherical(),
  };
  const _sph = new THREE.Spherical();
  const _a = new THREE.Vector3();
  const _b = new THREE.Vector3();

  // OrbitControls keeps damping deltas privately; flushing them through one undamped update and putting the
  // camera back drops any leftover inertia so it cannot nudge the camera after a flight.
  function discardInertia() {
    _a.copy(camera.position);
    _b.copy(controls.target);
    const damping = controls.enableDamping;
    controls.enableDamping = false;
    internalUpdate = true;
    controls.update();
    internalUpdate = false;
    controls.enableDamping = damping;
    camera.position.copy(_a);
    controls.target.copy(_b);
    camera.lookAt(_b);
    controlsLive = false;
  }

  function flyTo(p, animate = true, dur = FLY_MS) {
    if (!fly.active && fovK === p.k && camera.position.distanceToSquared(p.pos) < 1e-8 && controls.target.distanceToSquared(p.target) < 1e-8) return;
    discardInertia();
    if (!animate || reducedMotion || !shownOnce) {
      fly.active = false;
      if (fovK !== p.k) {
        fovK = p.k;
        updateProjection();
        updateControlLimits();
      }
      controls.target.copy(p.target);
      camera.position.copy(p.pos);
      camera.lookAt(p.target);
      requestRender();
      return;
    }
    fly.fromT.copy(controls.target);
    fly.toT.copy(p.target);
    fly.fromS.setFromVector3(_a.subVectors(camera.position, controls.target));
    fly.toS.setFromVector3(_a.subVectors(p.pos, p.target));
    let d = fly.toS.theta - fly.fromS.theta;
    d = ((((d + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) - Math.PI;
    fly.dTheta = d;
    fly.fromK = fovK;
    fly.toK = p.k;
    fly.t0 = now();
    fly.dur = dur;
    fly.active = true;
    requestRender();
  }

  function stepFly(t) {
    const u = clamp((t - fly.t0) / fly.dur, 0, 1);
    const k = easeInOut(u);
    controls.target.lerpVectors(fly.fromT, fly.toT, k);
    _sph.radius = fly.fromS.radius * Math.pow(fly.toS.radius / Math.max(1e-6, fly.fromS.radius), k);
    _sph.phi = lerp(fly.fromS.phi, fly.toS.phi, k);
    _sph.theta = fly.fromS.theta + fly.dTheta * k;
    camera.position.setFromSpherical(_sph).add(controls.target);
    camera.lookAt(controls.target);
    if (fly.fromK !== fly.toK) {
      // geometric, like the distance, so the room's size on screen changes smoothly
      fovK = fly.fromK * Math.pow(fly.toK / fly.fromK, k);
      updateProjection();
    }
    if (u >= 1) {
      fly.active = false;
      updateControlLimits();
      discardInertia();
      return false;
    }
    return true;
  }

  function flyToFramed(animate, dur) {
    if (!framed) return;
    framedPose(framed, insetsTarget, pose);
    flyTo(pose, animate, dur);
    if (framed.kind === 'piece') updateOccluders(pose.pos);
    else updateOccluders();
  }

  // Where the piece the camera frames stands, with what it stands in and what stands on or in it ('' when it frames no
  // piece): what its framing is worked out from.
  function framedSpot() {
    const p = framed?.kind === 'piece' ? pieces.get(framed.id) : null;
    if (!p) return '';
    return [p, p.support, ...(p.kids ?? [])].filter(Boolean)
      .map((q) => `${q.id}:${q.data.x},${q.data.z},${q.data.rotation},${q.y}`).join('|');
  }

  function focusPiece(id, animate = true) {
    if (!pieces.has(id)) {
      pendingFocus = id;
      return;
    }
    pendingFocus = null;
    framed = { kind: 'piece', id };
    flyToFramed(animate);
  }

  // After the viewer has moved the camera around the focused piece, picking another of its compartments keeps
  // that view as long as the compartment (opened) stays inside the uncovered area.
  function inView(p, cellId) {
    const rect = visibleRect(insetsTarget);
    const cs = cellId ? p.cells.get(cellId) : null;
    const e = p.extent;
    fitCount = 0;
    if (cs) {
      const c = cs.cell;
      const reach = cs.kind === 'drawer' ? cs.amount : cs.kind === 'door' ? c.x1 - c.x0 : cs.reach;
      const z1 = cs.zFace ?? e.z1; // a desk part's own front
      for (const x of [c.x0, c.x1]) for (const y of [c.y0, c.y1 + cs.lift]) for (const z of [z1, z1 + reach]) addFit(x * CM, y * CM, z * CM);
      // an opened 跳ね上げ deck: its front edges where they are, high up and well behind the front
      for (const q of cs.liftEdges ?? []) for (const x of [c.x0, c.x1]) addFit(x * CM, q.y * CM, q.z * CM);
    } else {
      for (const x of [e.x0, e.x1]) for (const y of [e.y0, e.y1]) for (const z of [e.z0, e.z1]) addFit(x * CM, y * CM, z * CM);
    }
    camera.updateMatrixWorld();
    for (let i = 0; i < fitCount; i++) {
      _v.copy(fitPts[i]).applyMatrix4(p.root.matrixWorld).applyMatrix4(camera.matrixWorldInverse);
      if (_v.z > -0.05) return false;
      _v.applyMatrix4(camera.projectionMatrix);
      if (_v.x < rect.x0 || _v.x > rect.x1 || _v.y < rect.y0 || _v.y > rect.y1) return false;
    }
    return true;
  }

  function configureControls() {
    const top = preset === 'top' && mode === 'edit';
    controls.enableRotate = !top;
    controls.minPolarAngle = 0;
    controls.maxPolarAngle = top ? 0.002 : MAX_POLAR;
    controls.touches.ONE = top ? THREE.TOUCH.PAN : THREE.TOUCH.ROTATE;
    controls.mouseButtons.LEFT = top ? THREE.MOUSE.PAN : THREE.MOUSE.ROTATE;
  }

  function updateControlLimits() {
    const diag = roomRes ? Math.hypot(roomRes.W, roomRes.D, roomRes.H) * CM : 4.5;
    const s = 1 / Math.min(1, fovK); // the same zoom range on screen with the narrow top-view lens
    controls.minDistance = 0.35 * s;
    controls.maxDistance = clamp(diag * 4.5, 8, 60) * s;
  }

  // Near and far planes hug the room, which matters when the top view stands far back.
  function fitClipPlanes() {
    const span = (roomRes ? Math.hypot(roomRes.W, roomRes.D, roomRes.H) * CM : 5) + 2;
    const d = camera.position.distanceTo(controls.target);
    const near = Math.max(0.05, d - span);
    const far = Math.max(300, d + 2 * span);
    if (Math.abs(camera.near - near) < 1e-4 && Math.abs(camera.far - far) < 1e-3) return;
    camera.near = near;
    camera.far = far;
    camera.updateProjectionMatrix();
  }

  function clampTarget() {
    if (!roomRes) return;
    const W = (roomRes.W * CM) / 2;
    const D = (roomRes.D * CM) / 2;
    const H = roomRes.H * CM;
    const cx = roomRes.cx * CM; // the middle of the room's bounds
    const cz = roomRes.cz * CM;
    const t = controls.target;
    const x = clamp(t.x, cx - W, cx + W);
    const y = clamp(t.y, 0, H);
    const z = clamp(t.z, cz - D, cz + D);
    if (x !== t.x || y !== t.y || z !== t.z) {
      camera.position.x += x - t.x;
      camera.position.y += y - t.y;
      camera.position.z += z - t.z;
      t.set(x, y, z);
    }
  }

  function stepControls() {
    _a.copy(camera.position);
    _b.copy(controls.target);
    controls.update();
    clampTarget();
    const moved = _a.distanceToSquared(camera.position) + _b.distanceToSquared(controls.target);
    // stop once the glide drops below ~0.1 px per frame instead of rendering an invisible tail
    const eps = 6e-5 * camera.position.distanceTo(controls.target);
    if (!userActive && moved < eps * eps) {
      controlsLive = false;
      return false;
    }
    return true;
  }

  // ------------------------------------------------------------------------------ cut-away walls
  const _vp = new THREE.Matrix4();
  let wallsStale = false; // the room's sample points or the view changed: cut the walls again on the next frame

  // A room with an outline: the points of the room a standing wall may hide from the camera (room cm): the outline's
  // corners (along their bisectors) and the middles of its walls, each pulled 5 cm inside, the floor points of a grid
  // over the bounds at most 25 cm apart (the middles of its cells) inside the outline, and the top corners of the
  // footprint of each piece resting on nothing. Each wall keeps those beyond its line, the only ones it can hide: the
  // point's index, its distance from the line (negative) and how far along the wall it lies.
  function sampleRoom() {
    const { outline, walls } = roomRes;
    const pts = [];
    const add = (x, z) => {
      if (model.pointInOutline(outline, x, z)) pts.push(x, 0, z);
    };
    walls.forEach(({ line: w }, k) => {
      const v = walls[(k + walls.length - 1) % walls.length].line;
      const bx = v.nx + w.nx;
      const bz = v.nz + w.nz;
      const l = Math.hypot(bx, bz);
      add(w.a.x + (5 * bx) / l, w.a.z + (5 * bz) / l);
      add((w.a.x + w.b.x) / 2 + 5 * w.nx, (w.a.z + w.b.z) / 2 + 5 * w.nz);
    });
    // (the grid row by row: its points within the parts of the row inside the outline)
    const b = model.outlineBounds(outline);
    const ni = Math.ceil((b.x1 - b.x0) / 25);
    const nj = Math.ceil((b.z1 - b.z0) / 25);
    for (let j = 0; j < nj; j++) {
      const z = b.z0 + ((j + 0.5) * (b.z1 - b.z0)) / nj;
      for (const [x0, , x1] of model.clipToOutline(outline, b.x0, z, b.x1, z)) {
        for (let i = 0; i < ni; i++) {
          const x = b.x0 + ((i + 0.5) * (b.x1 - b.x0)) / ni;
          if (x > x0 && x < x1) pts.push(x, 0, z);
        }
      }
    }
    for (const f of furnitureList) {
      if (model.supportOf(f, furnitureById)) continue;
      const y = (yById.get(f.id) ?? 0) + dimOf(f.height);
      for (const c of model.footprintCorners(f)) pts.push(c.x, y, c.z);
    }
    roomRes.samples = pts;
    for (const w of walls) {
      const { a, ux, uz, nx, nz } = w.line;
      w.behind = [];
      for (let i = 0; i < pts.length; i += 3) {
        const s = (pts[i] - a.x) * nx + (pts[i + 2] - a.z) * nz;
        if (s < -0.01) w.behind.push(i, s, (pts[i] - a.x) * ux + (pts[i + 2] - a.z) * uz);
      }
    }
  }

  // Whether sample point i lies in the camera's view (_vp: its view-projection matrix).
  function sampleSeen(i) {
    const p = roomRes.samples;
    const e = _vp.elements;
    const x = p[i] * CM;
    const y = p[i + 1] * CM;
    const z = p[i + 2] * CM;
    const w = e[3] * x + e[7] * y + e[11] * z + e[15];
    return w > 0 && Math.abs(e[0] * x + e[4] * y + e[8] * z + e[12]) <= w && Math.abs(e[1] * x + e[5] * y + e[9] * z + e[13]) <= w
      && Math.abs(e[2] * x + e[6] * y + e[10] * z + e[14]) <= w;
  }

  // Whether the standing part of wall w (its line between its ends, from the floor to its full height) hides from the
  // camera, which stands inside its line, a sample point the camera has in view: the segment between them crosses it.
  function hidesRoom(w) {
    const { a, ux, uz, nx, nz, length } = w.line;
    const cx = camera.position.x / CM;
    const cy = camera.position.y / CM;
    const cz = camera.position.z / CM;
    const sc = (cx - a.x) * nx + (cz - a.z) * nz;
    const ac = (cx - a.x) * ux + (cz - a.z) * uz;
    const p = roomRes.samples;
    const b = w.behind;
    for (let k = 0; k < b.length; k += 3) {
      const t = sc / (sc - b[k + 1]);
      const along = ac + t * (b[k + 2] - ac);
      const y = cy + t * (p[b[k] + 1] - cy);
      if (along >= 0 && along <= length && y >= 0 && y <= roomRes.H && sampleSeen(b[k])) return true;
    }
    return false;
  }

  function updateWalls() {
    if (!roomRes) return;
    wallsStale = false;
    const top = preset === 'top' && mode === 'edit';
    // (in a room with an outline, a wall the camera stands inside of is also cut where it would hide part of the room)
    const shaped = !!roomRes.outline && !top;
    if (shaped) {
      if (!roomRes.samples) sampleRoom();
      _vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    }
    for (const w of roomRes.walls) {
      const cut = top || w.isCut(camera.position) || (shaped && hidesRoom(w));
      if (cut === w.cut) continue;
      w.cut = cut;
      w.full.visible = !cut;
      w.stub.visible = cut;
    }
    // a sloped ceiling shows only to a camera below the flat ceiling's height: from above it the room stays open, as
    // a room without slopes is (from below the plane of a slope but outside the room it would hide the room)
    if (roomRes.ceiling) roomRes.ceiling.visible = !top && camera.position.y < roomRes.H * CM;
  }

  // ---------------------------------------------------------------------------------- picking
  const _ndc = new THREE.Vector2();
  const hitList = [];
  const pickRoots = [furnitureGroup, roomGroup];

  function shown(o) {
    for (let x = o; x; x = x.parent) if (!x.visible) return false;
    return true;
  }

  function setRay(cx, cy) {
    const r = canvas.getBoundingClientRect();
    if (!r.width || !r.height) return false;
    _ndc.set(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1);
    camera.updateMatrixWorld();
    raycaster.setFromCamera(_ndc, camera);
    return true;
  }

  function pick(cx, cy, labels = true) {
    if (!setRay(cx, cy)) return null;
    hitList.length = 0;
    if (labels) raycaster.intersectObjects(labelSprites, false, hitList);
    for (const h of hitList) {
      const p = pieces.get(h.object.userData.fid);
      if (p && labelShown(p) && shown(p.root)) return { fid: p.id, cellId: null, part: 'label', point: h.point.clone() };
    }
    hitList.length = 0;
    raycaster.intersectObjects(pickRoots, true, hitList);
    // The front target of a shelf or a hanging space is no surface: a box standing in that compartment, met next
    // along the ray, answers instead.
    let front = null;
    for (const h of hitList) {
      const o = h.object;
      const u = o.userData;
      if (u.blocker) {
        if (shown(o)) return front;
        continue;
      }
      if (!u.fid || u.part === 'label') continue;
      const p = pieces.get(u.fid);
      if (!p || p.ghost) continue;
      if (u.hit) {
        // an open drawer/door/sliding panel answers with its real parts, not with the closed-front target
        // (shelves, hanging space and a lifted lid keep it: their front stays where it was)
        if (u.part === 'hit' && u.cs.target === 1 && u.cs.kind !== 'shelf' && !u.cs.keepHit) continue;
        if (!shown(o.parent)) continue;
      } else if (!shown(o)) continue;
      const hit = { fid: u.fid, cellId: u.cellId ?? null, part: u.part, point: h.point.clone() };
      if (front) return p.support?.id === front.fid && p.cellId === front.cellId ? hit : front;
      if (u.part === 'hit' && (u.cs.kind === 'shelf' || u.cs.kind === 'hang') && p.kids?.some((q) => q.cellId === u.cellId)) {
        front = hit;
        continue;
      }
      return hit;
    }
    return front;
  }

  // ---------------------------------------------------------------------------------- pointers
  function setCursor(c) {
    if (canvas.style.cursor !== c) canvas.style.cursor = c;
  }

  function onPointerDown(e) {
    pointers.set(e.pointerId, true);
    if (pointers.size === 1) {
      tap = { id: e.pointerId, x: e.clientX, y: e.clientY, t: now(), ok: e.pointerType !== 'mouse' || e.button === 0 };
    } else {
      tap = null;
      if (drag && !drag.started) endDrag(false);
      if (grab && !grab.started) endGrab(false);
      if (hdrag) {
        // a second finger drops the handle; the controls never saw the first, so the camera waits for both to lift
        endHandleDrag(false);
        controls.enabled = false;
        controlsHeld = true;
      }
    }
    if (mode !== 'edit' || pointers.size !== 1 || !tap?.ok || drag || grab || hdrag || e.ctrlKey || e.metaKey || e.shiftKey) return;
    // a handle of the selected piece first, then the picked door or window, then the selected piece (design 2026-11-18)
    // (the label of a selected box in a compartment, where it is taken to move it, before its handles)
    let hit = pick(e.clientX, e.clientY);
    // another piece's label over the selected one (a box on a タンス, under the タンス's label) does not hide it
    if (hit?.part === 'label' && hit.fid !== editSelectedId && editSelectedId) {
      const body = pick(e.clientX, e.clientY, false);
      if (body?.fid === editSelectedId) hit = body;
    }
    const onLabel = hit && hit.part === 'label' && hit.fid === editSelectedId;
    const key = editSelectedId && !onLabel ? pickHandle(e.clientX, e.clientY) : null;
    if (key && armResize(e, key)) return;
    const edge = !key && openingPick ? pickOpenHandle(e.clientX, e.clientY) : null;
    if (edge && armOpening(e, edge)) return;
    if (openingPick) {
      const o = pickOpening(e.clientX, e.clientY);
      if (o && o.id === openingPick && !(hit && !roomPart() && hit.point.distanceTo(raycaster.ray.origin) < o.d)) {
        armOpening(e);
        return;
      }
    }
    // a handle of the room (no piece picked): its drag, not a tap or the camera
    // (the tap stays: a press let go without moving is a tap on what lies under the handle)
    if (handlesActive()) {
      const rh = handleAt(e.clientX, e.clientY, e.pointerType !== 'mouse');
      if (rh && armHandle(e, rh)) return;
    }
    if (editSelectedId && hit && hit.fid === editSelectedId) armDrag(e, hit.point);
  }

  function onPointerMove(e) {
    if (tap && tap.id === e.pointerId && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) > TAP_SLOP) tap = null;
    if (hdrag && hdrag.pointerId === e.pointerId) {
      moveHandle(e);
      return;
    }
    if (grab && grab.pointerId === e.pointerId) {
      if (grab.kind === 'resize') moveResize(e);
      else moveOpening(e);
      return;
    }
    if (drag && drag.pointerId === e.pointerId) {
      moveDrag(e);
      return;
    }
    if (e.pointerType === 'mouse' && !pointers.size) queueHover(e.clientX, e.clientY);
  }

  function releaseControls() {
    if (controlsHeld && !pointers.size) {
      controlsHeld = false;
      controls.enabled = true;
    }
  }

  function onPointerUp(e) {
    pointers.delete(e.pointerId);
    releaseControls();
    if (hdrag && hdrag.pointerId === e.pointerId) {
      const started = hdrag.started;
      endHandleDrag(started);
      if (started) {
        tap = null;
        return;
      }
    }
    if (grab && grab.pointerId === e.pointerId) {
      const started = grab.started;
      endGrab(true);
      if (started) {
        tap = null;
        return;
      }
    }
    if (drag && drag.pointerId === e.pointerId) {
      const started = drag.started;
      endDrag(true);
      if (started) {
        tap = null;
        return;
      }
    }
    if (tap && tap.id === e.pointerId) {
      const t = tap;
      tap = null;
      if (t.ok && now() - t.t <= TAP_MS && Math.hypot(e.clientX - t.x, e.clientY - t.y) <= TAP_SLOP) {
        // A tap selects rather than moves the camera, so the panel resize it causes must still re-frame the view
        // (the controls only report the end of their gesture after this handler).
        if (!pointers.size) userActive = false;
        handleTap(t.x, t.y);
      }
    }
  }

  function onPointerCancel(e) {
    pointers.delete(e.pointerId);
    releaseControls();
    if (hdrag?.pointerId === e.pointerId) endHandleDrag(false);
    if (tap?.id === e.pointerId) tap = null;
    if (grab && grab.pointerId === e.pointerId) endGrab(false);
    if (drag && drag.pointerId === e.pointerId) cancelDrag();
  }

  function onPointerLeave() {
    if (!pointers.size && !drag && !grab && !hdrag) setCursor('');
  }

  function handleTap(x, y) {
    if (mode === 'edit' && (pickHandle(x, y) || pickOpenHandle(x, y))) return; // (a tap on a handle keeps what is picked)
    const hit = pick(x, y);
    if (mode === 'edit') {
      // a door or window nearer than the piece under the pointer is picked (design 2026-11-18 §2); in 部屋 the pieces
      // are faded and never in front
      const o = pickOpening(x, y);
      if (o && !(hit && !roomPart() && hit.point.distanceTo(raycaster.ray.origin) < o.d)) {
        cb.onOpeningTap?.(o.id);
        return;
      }
      // 辺の数字 (design 2026-11-20): in 部屋, a tap on an edge of the room (a wall's foot or top, a corner's upright)
      if (roomPart() && handlesActive()) {
        const edge = edgeAt(x, y);
        if (edge) {
          cb.onRoomEdgeTap?.({ ...edge, cx: x, cy: y });
          return;
        }
      }
      cb.onEditSelect?.(hit && !roomPart() ? hit.fid : null);
      return;
    }
    if (!hit) {
      cb.onTapEmpty?.();
      return;
    }
    let cellId = null;
    if (hit.cellId && hit.fid === focusedId) {
      const p = pieces.get(hit.fid);
      let cs = p?.cells.get(hit.cellId);
      // a front several compartments share (a tall glass door) is tagged with one of them: it answers for the open one,
      // and while they are all shut for the one at the height it was tapped (its knob is half way up the door: with an
      // even number of rows on a shelf, less than 1 cm from the rows on either side)
      if (cs?.group && hit.part === 'front') {
        const ly = p.root.worldToLocal(hit.point.clone()).y / CM;
        cs = cs.group.cells.find((q) => q.target === 1)
          ?? cs.group.cells.find((q) => ly >= q.cell.y0 - 1 && ly <= q.cell.y1 + 1) ?? cs;
      }
      const isOpen = cs && cs.target === 1;
      // a tap on the closed half of an open slide where a box stands opens that half (the other one closes)
      if (isOpen && hit.part === 'front' && cs.slide && openOtherHalf(p, cs, hit.point)) return;
      // tapping the front of the open drawer/door pushes it closed again
      cellId = isOpen && hit.part === 'front' && cs.kind !== 'shelf' ? null : cs?.id ?? hit.cellId;
    }
    cb.onTap?.({ furnitureId: hit.fid, cellId });
  }

  // A tap at `point` on the panels of the open slide compartment cs of p: when it falls on the half the panels cover and
  // a box stands in that half, that half opens instead (see applyOpenTargets). False otherwise.
  function openOtherHalf(p, cs, point) {
    const side = halfAt(p, cs, point.x / CM, point.z / CM);
    if (!side || side === cs.slide.side) return false;
    const there = (q) => q.cellId === cs.id && halfAt(p, cs, numOf(q.data.x), numOf(q.data.z)) === side;
    if (!(p.kids ?? []).some(there)) return false;
    cs.picked = side;
    applyOpenTargets();
    requestRender();
    return true;
  }

  let hoverX = 0;
  let hoverY = 0;
  let hoverRaf = 0;
  function queueHover(x, y) {
    hoverX = x;
    hoverY = y;
    if (!hoverRaf) hoverRaf = requestAnimationFrame(doHover);
  }

  function doHover() {
    hoverRaf = 0;
    if (disposed || drag || grab || hdrag || pointers.size) return;
    if (mode === 'edit' && editSelectedId && pickHandle(hoverX, hoverY)) {
      setCursor('grab');
      return;
    }
    const edge = mode === 'edit' && openingPick ? pickOpenHandle(hoverX, hoverY) : null;
    if (edge) {
      setCursor(edge === 'left' || edge === 'right' ? 'ew-resize' : 'ns-resize');
      return;
    }
    // (the picked door or window is taken before the room's handles, as a press takes it)
    if (handlesActive() && handleAt(hoverX, hoverY, false)) {
      setCursor('grab');
      return;
    }
    const hit = pick(hoverX, hoverY);
    let cursor = '';
    if (hit) cursor = mode === 'edit' && hit.fid === editSelectedId ? 'grab' : 'pointer';
    const o = mode === 'edit' ? pickOpening(hoverX, hoverY) : null;
    if (o && !(hit && hit.point.distanceTo(raycaster.ray.origin) < o.d)) cursor = o.id === openingPick ? 'grab' : 'pointer';
    setCursor(cursor);
  }

  // --------------------------------------------------------------------------- edit-mode drag
  // The piece slides on the horizontal plane through the point that was grabbed, so that point (the top of a tall
  // piece, a label) stays under the pointer instead of running ahead of it. Over the top of a piece that can hold
  // it, the piece goes onto that top: each surface gets its own plane, as high as the grabbed point would be with
  // the piece standing there, and the highest top whose plane meets the pointer above that top wins.
  const dragPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const _fp = new THREE.Vector3();

  function dragPoint(cx, cy) {
    if (!setRay(cx, cy)) return null;
    return raycaster.ray.intersectPlane(dragPlane, _fp);
  }

  // Where the piece's centre goes (whole cm) with the grabbed point under the pointer and the piece standing on a
  // surface hs cm high, how far along the pointer ray that is, and whether the grabbed point would then be beyond the
  // walls, outside the outline of a room that has one (the pointer shows a wall there, not that surface); null when
  // the ray misses that plane.
  function dragSpot(hs) {
    dragPlane.constant = -(drag.gy + (hs - drag.baseY) * CM);
    const pt = raycaster.ray.intersectPlane(dragPlane, _fp);
    if (!pt) return null;
    const out = !!room && (roomRes?.outline ? !model.pointInOutline(roomRes.outline, pt.x / CM, pt.z / CM)
      : Math.abs(pt.x / CM) > dimOf(room.width) / 2 || Math.abs(pt.z / CM) > dimOf(room.depth) / 2);
    return { x: Math.round(pt.x / CM + drag.ox), z: Math.round(pt.z / CM + drag.oz), d: pt.distanceTo(raycaster.ray.origin), out };
  }

  function armDrag(e, grabbed) {
    const p = pieces.get(editSelectedId);
    if (!p) return;
    const gy = Math.max(0, Number.isFinite(grabbed?.y) ? grabbed.y : 0);
    dragPlane.constant = -gy;
    const pt = dragPoint(e.clientX, e.clientY);
    if (!pt) return;
    drag = {
      id: p.id, pointerId: e.pointerId, sx: e.clientX, sy: e.clientY, started: false,
      ox: numOf(p.data.x) - pt.x / CM, oz: numOf(p.data.z) - pt.z / CM, x: numOf(p.data.x), z: numOf(p.data.z),
      gy, baseY: p.y, hs: p.y, restsOn: model.surfaceOf(p.data, furnitureById), restsIn: p.cellId ?? null,
      carries: p.kids.length > 0, // a piece with others on its top or in it stays on the floor
      // a wall shelf keeps its height and lands on no top (2026-11-05 §4.11), also one let down to the floor
      floating: !!p.floating || model.isWallPiece(p.data),
    };
    controls.enabled = false;
    try { canvas.setPointerCapture(e.pointerId); } catch { /* not capturable */ }
  }

  // Draws the dragged piece where the drag holds it, and the pieces on its top moved along with it.
  function placeDrag(p) {
    const dx = drag.x - numOf(p.data.x);
    const dz = drag.z - numOf(p.data.z);
    const dy = drag.hs - p.y;
    p.root.position.set(drag.x * CM, drag.hs * CM, drag.z * CM);
    p.root.updateMatrixWorld(true);
    updatePieceBounds(p);
    for (const q of p.kids) {
      q.root.position.set((numOf(q.data.x) + dx) * CM, (q.y + dy) * CM, (numOf(q.data.z) + dz) * CM);
      q.root.updateMatrixWorld(true);
      updatePieceBounds(q);
    }
  }

  function moveDrag(e) {
    if (!drag.started) {
      if (Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < DRAG_SLOP) return;
      drag.started = true;
      tap = null;
      fly.active = false;
      setCursor('grabbing');
    }
    const p = pieces.get(drag.id);
    if (!p) {
      cancelDrag();
      return;
    }
    if (!setRay(e.clientX, e.clientY)) return;
    let holder = null;
    let spot = null;
    // A piece in a compartment stays in it (a drag takes it nowhere else): it slides on that compartment's floor.
    const home = drag.restsIn ? pieces.get(drag.restsOn) : null;
    const cell = home?.cells.get(drag.restsIn)?.cell ?? null;
    if (cell) {
      holder = { q: home, hs: p.y };
      spot = dragSpot(p.y);
      if (!spot) return;
    } else if (!drag.carries && !drag.floating) {
      for (const q of pieceList) {
        // a top the piece is too big for is passed over (2026-11-19): the piece slides on the floor instead. Lifted
        // onto a top, the grabbed point of a tall piece is far above it and the piece comes far toward the camera, so
        // on a slanting view (a phone's) a small pull of a tall piece behind a desk read as "onto the desk", went red
        // and back on release (the owner's 複製 that would not move).
        if (q === p || !model.canHold(q.data, room) || !model.fitsOnTop(p.data, q.data)) continue;
        const hs = dimOf(q.data.height);
        const s = dragSpot(hs);
        if (!s || !model.pointOnTop(q.data, s.x, s.z)) continue;
        if (!holder || hs > holder.hs || (hs === holder.hs && s.d < spot.d)) {
          holder = { q, hs };
          spot = s;
        }
      }
    }
    if (!holder) {
      const level = drag.floating ? drag.baseY : 0;
      spot = dragSpot(level);
      if (!spot) return;
      // Over a wall there is no floor under the pointer, and kept inside the room the piece would land at the foot of
      // the wall, often inside the piece it is held on: one that fits there stays on that top until the pointer
      // reaches the floor.
      const q = spot.out && !drag.carries && !drag.floating ? pieces.get(drag.restsOn) : null;
      const s = q && model.canHold(q.data, room) && model.fitsOnTop(p.data, q.data) ? dragSpot(dimOf(q.data.height)) : null;
      if (s) {
        holder = { q, hs: dimOf(q.data.height) };
        spot = s;
      }
    }
    let x;
    let z;
    if (cell) {
      ({ x, z } = model.clampInCell(p.data, home.data, cell, spot.x, spot.z));
    } else if (holder) {
      // kept on the top when it fits there; one too big for it shows where it was dropped (and turns red)
      ({ x, z } = model.fitsOnTop(p.data, holder.q.data) ? model.clampOnTop(p.data, holder.q.data, spot.x, spot.z) : spot);
    } else {
      ({ x, z } = room ? model.clampToRoom(p.data, room, spot.x, spot.z) : spot);
    }
    const hs = holder ? holder.hs : drag.floating ? drag.baseY : 0;
    const restsOn = holder ? holder.q.id : null;
    const restsIn = cell ? cell.id : null;
    if (x === drag.x && z === drag.z && hs === drag.hs && restsOn === drag.restsOn && restsIn === drag.restsIn) return;
    const surface = restsOn !== drag.restsOn || restsIn !== drag.restsIn;
    Object.assign(drag, { x, z, hs, restsOn, restsIn });
    placeDrag(p);
    fitContact(p);
    if (surface) for (const q of pieceList) placeLabel(q); // a top's label clears the piece held over it
    if (cell) applyOpenTargets(); // a slide opens the half it is moved into
    applyEditVisuals();
    shadowDirty = true;
    requestRender();
  }

  function endDrag(commit) {
    const d = drag;
    drag = null;
    controls.enabled = true;
    try { canvas.releasePointerCapture(d.pointerId); } catch { /* already released */ }
    setCursor('');
    if (!d.started) return;
    if (commit) {
      cb.onFurnitureDragEnd?.(d.id, { x: d.x, z: d.z, restsOn: d.restsOn, restsIn: d.restsIn });
      // if the controller refuses the move, put the piece back where the data says it is
      clearTimeout(resyncTimer);
      resyncTimer = setTimeout(() => resyncPiece(d.id), 400);
    } else {
      resyncPiece(d.id);
    }
  }

  function cancelDrag() {
    if (drag) endDrag(false);
  }

  function resyncPiece(id) {
    if (disposed || drag?.id === id) return;
    const p = pieces.get(id);
    if (!p) return;
    placePiece(p, p.data);
    for (const q of p.kids) placePiece(q, q.data);
    if (drag?.started && pieces.has(drag.id)) placeDrag(pieces.get(drag.id)); // one of them may ride on the dragged piece
    for (const q of pieceList) {
      placeLabel(q);
      fitContact(q);
    }
    applyOpenTargets(); // the half of a slide holding a box put back
    applyEditVisuals();
    requestRender();
  }

  function onKeyDown(e) {
    if (e.key === 'Escape' && grab?.started) {
      e.stopPropagation();
      endGrab(false);
    } else if (e.key === 'Escape' && drag?.started) {
      e.stopPropagation();
      cancelDrag();
    } else if (e.key === 'Escape' && hdrag?.started) {
      e.stopPropagation();
      endHandleDrag(false);
    }
  }
  globalThis.addEventListener?.('keydown', onKeyDown, true);


  // ----------------------------------------------------- handles and doors/windows to grab (design 2026-11-18)
  // §1: the selected piece shows a round handle on its right, left, front, back and top; pulling one stretches the
  // piece on that side only (the opposite face stays), whole cm, shown at once (cb.onFurnitureResize: false when the
  // size fields would refuse it, and the handle stops there), saved once when let go (cb.onFurnitureResizeEnd).
  // §2: the door or window picked in the edit mode (setOpeningPick) is marked; grabbed, it slides along its wall (a
  // window also up and down) as far as it goes (cb.onOpeningDrag), saved once when let go (cb.onOpeningDragEnd).
  // (drawn over the name labels, renderOrder 50, which never hide a handle)
  const HANDLE_KEYS = ['+x', '-x', '+z', '-z', '+y'];
  const pieceHandleGroup = new THREE.Group();
  pieceHandleGroup.visible = false;
  pieceHandleGroup.renderOrder = 60;
  const handleGeo = new THREE.SphereGeometry(1, 20, 14);
  const pieceHandleMat = new THREE.MeshBasicMaterial({ color: 0x2c4f86, depthTest: false, depthWrite: false, transparent: true, toneMapped: false });
  const handleRimMat = new THREE.MeshBasicMaterial({ color: 0xffffff, depthTest: false, depthWrite: false, transparent: true, toneMapped: false });
  const pieceHandles = new Map();
  // one round handle (rim, dot and a larger hit sphere for a finger) under `parent`
  function makeHandle(key, parent) {
    const g = new THREE.Group();
    const rim = new THREE.Mesh(handleGeo, handleRimMat);
    rim.renderOrder = 60;
    rim.raycast = noRaycast;
    const dot = new THREE.Mesh(handleGeo, pieceHandleMat);
    dot.scale.setScalar(0.72);
    dot.renderOrder = 61;
    dot.raycast = noRaycast;
    // the hit area: a sphere a bit larger than the handle, for a finger
    const hit = new THREE.Mesh(handleGeo, new THREE.MeshBasicMaterial({ visible: false }));
    hit.scale.setScalar(1.6);
    hit.userData.handle = key;
    g.add(rim, dot, hit);
    parent.add(g);
    return g;
  }
  for (const key of HANDLE_KEYS) pieceHandles.set(key, makeHandle(key, pieceHandleGroup));
  scene.add(pieceHandleGroup);
  const handleHits = [...pieceHandles.values()].map((g) => g.children[2]);
  // §3 (2026-11-19): the picked door or window has a handle on its left, right and top edge (a window also on its
  // bottom one); pulled, that edge moves along the wall or up and down, the opposite one stays (cb.onOpeningDrag with
  // { edge, at }), as far as it goes, saved once when let go (cb.onOpeningDragEnd).
  const OPEN_EDGES = ['left', 'right', 'top', 'bottom'];
  const openHandleGroup = new THREE.Group();
  openHandleGroup.visible = false;
  openHandleGroup.renderOrder = 60;
  const openHandles = new Map(OPEN_EDGES.map((key) => [key, makeHandle(key, openHandleGroup)]));
  scene.add(openHandleGroup);
  const openHandleHits = [...openHandles.values()].map((g) => g.children[2]);
  let coarsePointer = false;
  try { coarsePointer = !!globalThis.matchMedia?.('(pointer: coarse)')?.matches; } catch { /* no media queries */ }

  const openMarkMat = new THREE.MeshBasicMaterial({ color: 0x2c4f86, transparent: true, opacity: 0.22, depthWrite: false, toneMapped: false });
  const openMarkLineMat = new THREE.LineBasicMaterial({ color: 0x2c4f86, depthTest: false, transparent: true, toneMapped: false });
  let openingPick = null;   // the id of the picked door or window
  let openMark = null;      // { group, wall, geos }
  let grab = null;          // { kind: 'resize' | 'opening', … } while a handle or a door/window is held

  const _hv = new THREE.Vector3();

  // The local points of the handles of piece data f (cm, from its bottom centre) and their outward axes.
  function handleSpots(f) {
    const w = dimOf(f.width), d = dimOf(f.depth), h = dimOf(f.height);
    return {
      '+x': { at: [w / 2, h / 2, 0], axis: [1, 0, 0], size: 'width' },
      '-x': { at: [-w / 2, h / 2, 0], axis: [-1, 0, 0], size: 'width' },
      '+z': { at: [0, h / 2, d / 2], axis: [0, 0, 1], size: 'depth' },
      '-z': { at: [0, h / 2, -d / 2], axis: [0, 0, -1], size: 'depth' },
      '+y': { at: [0, h, 0], axis: [0, 1, 0], size: 'height' },
    };
  }

  function handlePiece() {
    if (mode !== 'edit' || !editSelectedId || (drag && drag.started) || grab?.kind === 'opening') return null;
    const p = pieces.get(editSelectedId);
    return p && !p.ghost && shown(p.root) ? p : null;
  }

  // Puts the handles on the selected piece, each as big on screen wherever it is (14 px across, 20 px on a touch
  // screen) and a little outside its side, so that on a piece small on screen they do not cover each other (the back
  // one goes up behind it, the right one to its right); or hides them.
  const _ha = new THREE.Vector3();
  const _hc = new THREE.Vector3();
  // Where handle `key` of piece p sits before it is pushed outside its side (world, into out). None sits over the
  // middle of a face, where a piece is taken to move it: a side the camera sees has its handle at its foot (on the
  // floor in front of it), a side turned away at its top edge (above the piece on screen), and the top one over the
  // top corner farthest from the camera.
  const _hl = new THREE.Vector3();
  function handleBase(p, key, s, out) {
    const f = p.data;
    const w = dimOf(f.width), d = dimOf(f.depth), h = dimOf(f.height);
    p.root.updateMatrixWorld();
    p.root.worldToLocal(_hl.copy(camera.position)).divideScalar(CM);
    if (key === '+y') out.set(_hl.x >= 0 ? -w / 2 : w / 2, h, _hl.z >= 0 ? -d / 2 : d / 2);
    else {
      const seen = key[1] === 'x' ? (key[0] === '+' ? _hl.x > w / 2 : _hl.x < -w / 2) : (key[0] === '+' ? _hl.z > d / 2 : _hl.z < -d / 2);
      out.set(s.at[0], seen ? 0 : h, s.at[2]);
    }
    return p.root.localToWorld(out.multiplyScalar(CM));
  }

  function updateHandles() {
    const p = handlePiece();
    pieceHandleGroup.visible = !!p;
    if (!p) return;
    const spots = handleSpots(p.data);
    const px = coarsePointer ? 10 : 7;
    const perPx = (2 * Math.tan((camera.fov * DEG) / 2)) / Math.max(1, viewH);
    for (const key of HANDLE_KEYS) {
      const g = pieceHandles.get(key);
      const s = spots[key];
      handleBase(p, key, s, _hv);
      const w = Math.max(0.0012, _hv.distanceTo(camera.position) * perPx); // world size of one screen px there
      _ha.set(...s.axis).applyQuaternion(p.root.quaternion);
      _hc.subVectors(camera.position, _hv).normalize();
      // a handle pointing (almost) at the camera is left out: pulled, a few px would be tens of cm (the top view's top)
      const along = Math.abs(_ha.dot(_hc));
      g.visible = along < 0.9;
      // pushed out (px + 6) screen px however much the camera foreshortens the axis, so it clears the piece's outline
      _hv.addScaledVector(_ha, (w * (px + 6)) / Math.sqrt(Math.max(0.19, 1 - along * along)));
      g.position.copy(_hv);
      g.scale.setScalar(w * px);
    }
    pieceHandleMat.color.copy(aiColor);
  }

  // The handle under the pointer, or null.
  function pickHandle(cx, cy) {
    if (!pieceHandleGroup.visible || !setRay(cx, cy)) return null;
    pieceHandleGroup.updateMatrixWorld(true);
    hitList.length = 0;
    raycaster.intersectObjects(handleHits, false, hitList);
    const h = hitList.find((x) => x.object.parent.visible);
    return h ? h.object.userData.handle : null;
  }

  // Where along the line through o (world) in direction a (unit) the pointer ray comes closest, in cm from o; null
  // when the ray runs along the line.
  function alongAxis(o, a) {
    const r = raycaster.ray;
    _hv.subVectors(o, r.origin);
    const b = a.dot(r.direction);
    const den = 1 - b * b;
    if (den < 1e-4) return null;
    const dd = a.dot(_hv);
    const e = r.direction.dot(_hv);
    return ((b * e - dd) / den) / CM;
  }

  function armResize(e, key) {
    const p = pieces.get(editSelectedId);
    if (!p) return false;
    const s = handleSpots(p.data)[key];
    const origin = handleBase(p, key, s, new THREE.Vector3());
    const axis = new THREE.Vector3(...s.axis).applyQuaternion(p.root.quaternion).normalize();
    if (!setRay(e.clientX, e.clientY)) return false;
    const s0 = alongAxis(origin, axis);
    if (s0 == null) return false;
    const f = p.data;
    grab = {
      kind: 'resize', id: p.id, key, size: s.size, pointerId: e.pointerId, sx: e.clientX, sy: e.clientY, started: false,
      origin, axis, s0, base: dimOf(f[s.size]), x: numOf(f.x), z: numOf(f.z), last: dimOf(f[s.size]),
    };
    cb.onGrabStart?.();
    controls.enabled = false;
    try { canvas.setPointerCapture(e.pointerId); } catch { /* not capturable */ }
    return true;
  }

  // The change that gives the held piece `size` cm on the held side, its other side where it was.
  function resizePatch(size, g = grab) {
    if (g.size === 'height') return { height: size };
    const shift = (size - g.base) / 2;
    return { [g.size]: size, x: Math.round((g.x + g.axis.x * shift) * 10) / 10, z: Math.round((g.z + g.axis.z * shift) * 10) / 10 };
  }

  function moveResize(e) {
    const g = grab;
    if (!g.started) {
      if (Math.hypot(e.clientX - g.sx, e.clientY - g.sy) < DRAG_SLOP) return;
      g.started = true;
      tap = null;
      fly.active = false;
      setCursor('grabbing');
    }
    if (!setRay(e.clientX, e.clientY)) return;
    const s = alongAxis(g.origin, g.axis);
    if (s == null) return;
    g.want = Math.max(1, Math.round(g.base + s - g.s0));
    // one move a frame (each redraws the piece)
    if (!g.raf) g.raf = requestAnimationFrame(() => {
      if (grab === g) {
        g.raf = 0;
        sendResize();
      }
    });
  }

  // The held side as far toward the size wanted as the size fields let it go: 1 cm at a time from the size shown, so
  // it stops at the first wall, ceiling or neighbour on the way (and a fast pull past one does not jump it).
  function sendResize() {
    const g = grab;
    if (!g || g.kind !== 'resize') return;
    if (g.raf) cancelAnimationFrame(g.raf);
    g.raf = 0;
    const want = g.want ?? g.last;
    const step = want > g.last ? 1 : -1;
    let at = g.last;
    while (at !== want && cb.onFurnitureResize?.(g.id, resizePatch(at + step))) at += step;
    g.last = at;
    requestRender();
  }

  // ---- doors and windows
  // The picked door or window as the room places it, with its wall, or null.
  function pickedPlaced() {
    if (!openingPick || !roomRes?.openings) return null;
    for (const list of roomRes.openings.values()) {
      const p = list.find((q) => q.id === openingPick);
      if (p) return p;
    }
    return null;
  }

  function disposeMark() {
    if (!openMark) return;
    openMark.group.removeFromParent();
    for (const geo of openMark.geos) geo.dispose();
    openMark = null;
  }

  // The mark on the picked door or window: a tinted box through its wall with an outline drawn over everything.
  function updateOpeningMark() {
    disposeMark();
    const p = mode === 'edit' ? pickedPlaced() : null;
    if (!p) return;
    const w = p.line;
    const g = new THREE.Group();
    g.position.set(w.a.x * CM, 0, w.a.z * CM);
    g.rotation.y = Math.atan2(-w.uz, w.ux);
    const y1 = Math.min(p.y1, roomRes.H ?? p.y1);
    const len = p.s1 - p.s0, hgt = Math.max(1, y1 - p.y0), dep = WALL_T + 4;
    const box = new THREE.BoxGeometry(len * CM, hgt * CM, dep * CM);
    const edges = new THREE.EdgesGeometry(box);
    const fill = new THREE.Mesh(box, openMarkMat);
    const line = new THREE.LineSegments(edges, openMarkLineMat);
    fill.raycast = noRaycast;
    line.raycast = noRaycast;
    fill.renderOrder = 18;
    line.renderOrder = 19;
    for (const o of [fill, line]) o.position.set(((p.s0 + p.s1) / 2) * CM, (p.y0 + hgt / 2) * CM, (2 - dep / 2) * CM);
    g.add(fill, line);
    roomGroup.add(g);
    openMarkMat.color.copy(aiColor);
    openMarkLineMat.color.copy(aiColor);
    openMark = { group: g, wall: p.wall, geos: [box, edges] };
  }

  // The edge handles of the picked door or window (§3): on the room side of its wall, each pushed outside its edge by
  // a few screen px (so the middle stays free to move it), as big on screen wherever it is; hidden with the mark (its
  // wall cut away) and while the whole door or window is held.
  const _ow = new THREE.Vector3();
  function updateOpenHandles() {
    const p = mode === 'edit' && !(grab?.kind === 'opening' && !grab.edge) ? pickedPlaced() : null;
    const rec = p && roomRes?.walls.find((x) => x.name === p.wall);
    openHandleGroup.visible = !!p && !rec?.cut;
    if (!openHandleGroup.visible) return;
    const w = p.line;
    const door = model.OPENING_KINDS[p.kind]?.group === 'door';
    const y1 = Math.min(p.y1, roomRes.H ?? p.y1);
    const sm = (p.s0 + p.s1) / 2, ym = (p.y0 + y1) / 2;
    const px = coarsePointer ? 10 : 7;
    const perPx = (2 * Math.tan((camera.fov * DEG) / 2)) / Math.max(1, viewH);
    const spots = { left: [p.s0, ym, -1, 0], right: [p.s1, ym, 1, 0], top: [sm, y1, 0, 1], bottom: [sm, p.y0, 0, -1] };
    for (const key of OPEN_EDGES) {
      const g = openHandles.get(key);
      g.visible = !(key === 'bottom' && door);
      if (!g.visible) continue;
      const [sAt, yAt, du, dy] = spots[key];
      // 3 cm out of the wall on the room side (the side the mark faces)
      _ow.set((w.a.x + sAt * w.ux + 3 * w.nx) * CM, yAt * CM, (w.a.z + sAt * w.uz + 3 * w.nz) * CM);
      const k = Math.max(0.0012, _ow.distanceTo(camera.position) * perPx);
      _ow.x += du * w.ux * k * (px + 6);
      _ow.z += du * w.uz * k * (px + 6);
      _ow.y += dy * k * (px + 6);
      g.position.copy(_ow);
      g.scale.setScalar(k * px);
    }
    pieceHandleMat.color.copy(aiColor);
  }

  // The edge handle of the picked door or window under the pointer, or null.
  function pickOpenHandle(cx, cy) {
    if (mode !== 'edit' || !openHandleGroup.visible || !setRay(cx, cy)) return null;
    openHandleGroup.updateMatrixWorld(true);
    hitList.length = 0;
    raycaster.intersectObjects(openHandleHits, false, hitList);
    const h = hitList.find((x) => x.object.parent.visible);
    return h ? h.object.userData.handle : null;
  }

  // Hidden while its wall is cut away (the camera is behind it).
  function updateMarkShown() {
    if (!openMark) return;
    const rec = roomRes?.walls.find((x) => x.name === openMark.wall);
    openMark.group.visible = !rec?.cut;
  }

  // The door or window the pointer ray meets first on a wall the view shows, nearer than any wall body in front of
  // it: { id, d } (d: the distance along the ray, world units), or null. (Only in the edit mode.)
  function pickOpening(cx, cy) {
    if (mode !== 'edit' || !roomRes?.openings || !setRay(cx, cy)) return null;
    const r = raycaster.ray;
    let best = null;
    for (const [wallId, list] of roomRes.openings) {
      const rec = roomRes.walls.find((x) => x.name === wallId);
      if (!rec || rec.cut) continue;
      for (const p of list) {
        const w = p.line;
        const den = r.direction.x * w.nx + r.direction.z * w.nz;
        if (Math.abs(den) < 1e-6) continue;
        const t = ((w.a.x * CM - r.origin.x) * w.nx + (w.a.z * CM - r.origin.z) * w.nz) / den;
        if (!(t > 0)) continue;
        const x = (r.origin.x + r.direction.x * t) / CM, y = (r.origin.y + r.direction.y * t) / CM, z = (r.origin.z + r.direction.z * t) / CM;
        const s = (x - w.a.x) * w.ux + (z - w.a.z) * w.uz;
        if (s < p.s0 || s > p.s1 || y < p.y0 || y > Math.min(p.y1, roomRes.H ?? p.y1)) continue;
        if (!best || t < best.d) best = { id: p.id, d: t };
      }
    }
    if (!best) return null;
    hitList.length = 0;
    raycaster.intersectObjects(roomRes.blockers, false, hitList);
    const wall = hitList.find((h) => shown(h.object));
    return wall && wall.distance < best.d - WALL_T * 1.5 * CM ? null : best;
  }

  // The point where the pointer ray meets the wall of placed opening p, as cm along it and above the floor.
  function onWall(p) {
    const r = raycaster.ray, w = p.line;
    const den = r.direction.x * w.nx + r.direction.z * w.nz;
    if (Math.abs(den) < 1e-6) return null;
    const t = ((w.a.x * CM - r.origin.x) * w.nx + (w.a.z * CM - r.origin.z) * w.nz) / den;
    if (!(t > 0)) return null;
    const x = (r.origin.x + r.direction.x * t) / CM, z = (r.origin.z + r.direction.z * t) / CM;
    return { s: (x - w.a.x) * w.ux + (z - w.a.z) * w.uz, y: (r.origin.y + r.direction.y * t) / CM };
  }

  // `edge` (§3): one of OPEN_EDGES when its handle is held, else the whole door or window is moved. False when the
  // pointer is not on its wall.
  function armOpening(e, edge = null) {
    const p = pickedPlaced();
    if (!p || !setRay(e.clientX, e.clientY)) return false;
    const at = onWall(p);
    if (!at) return false;
    const door = model.OPENING_KINDS[p.kind]?.group === 'door';
    const base = { left: p.offset, right: p.offset + p.width, top: p.sill + p.height, bottom: p.sill }[edge];
    grab = {
      kind: 'opening', id: p.id, door, line: p.line, pointerId: e.pointerId, sx: e.clientX, sy: e.clientY, started: false,
      s0: at.s, y0: at.y, offset: p.s0, sill: p.sill, to: null, raf: 0, edge, base,
    };
    cb.onGrabStart?.();
    controls.enabled = false;
    try { canvas.setPointerCapture(e.pointerId); } catch { /* not capturable */ }
    return true;
  }

  function sendOpening() {
    const g = grab;
    if (!g || g.kind !== 'opening') return;
    if (g.raf) cancelAnimationFrame(g.raf);
    g.raf = 0;
    if (g.to) {
      const r = cb.onOpeningDrag?.(g.id, g.to);
      if (r) g.shown = r;
    }
  }

  function moveOpening(e) {
    const g = grab;
    if (!g.started) {
      if (Math.hypot(e.clientX - g.sx, e.clientY - g.sy) < DRAG_SLOP) return;
      g.started = true;
      tap = null;
      fly.active = false;
      setCursor('grabbing');
    }
    if (!setRay(e.clientX, e.clientY)) return;
    const at = onWall({ line: g.line });
    if (!at) return;
    let to;
    if (g.edge) to = { edge: g.edge, at: Math.round(g.base + (g.edge === 'left' || g.edge === 'right' ? at.s - g.s0 : at.y - g.y0)) };
    else {
      to = { offset: Math.round(g.offset + at.s - g.s0) };
      if (!g.door) to.sill = Math.round(g.sill + at.y - g.y0);
    }
    g.to = to;
    // one move a frame (each rebuilds the wall)
    if (!g.raf) g.raf = requestAnimationFrame(() => {
      if (grab === g) {
        g.raf = 0;
        sendOpening();
      }
    });
  }

  function endGrab(commit) {
    const g = grab;
    if (!g) return;
    if (g.started && commit) {
      if (g.kind === 'opening') sendOpening();
      else sendResize();
    }
    if (g.raf) cancelAnimationFrame(g.raf);
    grab = null;
    controls.enabled = true;
    try { canvas.releasePointerCapture(g.pointerId); } catch { /* already released */ }
    setCursor('');
    if (g.started) {
      // what was shown last goes along: that is what is saved
      if (g.kind === 'resize') cb.onFurnitureResizeEnd?.(g.id, commit, g.last !== g.base ? resizePatch(g.last, g) : null);
      else cb.onOpeningDragEnd?.(g.id, commit, g.shown ? { offset: g.shown.offset, sill: g.shown.sill, width: g.shown.width, height: g.shown.height } : null);
    }
    requestRender();
  }

  // ------------------------------------------------------------------------------ frame loop
  function requestRender() {
    if (!rafId && !disposed) rafId = requestAnimationFrame(frame);
  }

  function stepInsets(t) {
    const u = clamp((t - insetAnim.t0) / INSET_MS, 0, 1);
    const k = easeInOut(u);
    for (const key of SIDES) insetsNow[key] = lerp(insetsFrom[key], insetsTarget[key], k);
    updateProjection();
    if (u >= 1) {
      insetAnim = null;
      return false;
    }
    return true;
  }

  function stepCells(t) {
    if (!movingCells.size) return false;
    for (const cs of movingCells) {
      const dist = Math.abs(cs.target - cs.from);
      const u = dist > 0 ? clamp((t - cs.t0) / (OPEN_MS * dist), 0, 1) : 1;
      cs.t = lerp(cs.from, cs.target, u);
      applyCell(cs);
      if (u >= 1) {
        const p = pieces.get(cs.pieceId);
        if (cs.target === 0 && cs.reopen && p) {
          // a slide closed on one half opens the other one now (see applyOpenTargets)
          pickSlidePanel(p, cs);
          Object.assign(cs, { reopen: false, target: 1, from: 0, t0: t });
          continue;
        }
        movingCells.delete(cs);
        if (cs.target === 0 && p?.volume?.userData.cellId === cs.id) removeVolume(p);
      }
    }
    return movingCells.size > 0;
  }

  function stepFades(t) {
    if (!fadingPieces.size) return false;
    for (const p of fadingPieces) {
      let busy = false;
      if (p.fade !== p.fadeTarget) {
        const u = clamp((t - p.fadeT0) / FADE_MS, 0, 1);
        p.fade = u >= 1 ? p.fadeTarget : lerp(p.fadeFrom, p.fadeTarget, u);
        applyFade(p);
        busy ||= u < 1;
      }
      if (p.labelOpacity !== p.labelTarget) {
        const u = clamp((t - p.labelT0) / FADE_MS, 0, 1);
        p.labelOpacity = u >= 1 ? p.labelTarget : lerp(p.labelFrom, p.labelTarget, u);
        applyLabelOpacity(p);
        busy ||= u < 1;
      }
      if (!busy) fadingPieces.delete(p);
    }
    return fadingPieces.size > 0;
  }

  function stepPulse(t) {
    if (!glows.length) return false;
    const age = t - pulseT0;
    if (reducedMotion || age >= PULSE_MS) {
      glowMat.opacity = 0.85;
      return false;
    }
    glowMat.opacity = 0.5 + 0.5 * (0.5 + 0.5 * Math.cos((age / PULSE_PERIOD) * Math.PI * 2));
    return true;
  }

  const camPrev = new THREE.Vector3(NaN, NaN, NaN);
  const tgtPrev = new THREE.Vector3(NaN, NaN, NaN);

  function frame(t) {
    rafId = 0;
    if (disposed || contextLost || viewW < 2 || viewH < 2) return;
    let busy = false;
    if (insetAnim) busy = stepInsets(t) || busy;
    if (fly.active) busy = stepFly(t) || busy;
    else if (controlsLive && controls.enabled) busy = stepControls() || busy;
    busy = stepCells(t) || busy;
    busy = stepFades(t) || busy;
    busy = stepPulse(t) || busy;
    camera.updateMatrixWorld();
    if (!camPrev.equals(camera.position) || !tgtPrev.equals(controls.target)) {
      camPrev.copy(camera.position);
      tgtPrev.copy(controls.target);
      updateWalls();
      camLight.position.copy(camera.position).y += 1.5;
      camLight.target.position.copy(controls.target);
      camLight.updateMatrixWorld();
      camLight.target.updateMatrixWorld();
      if (!fly.active && focusedId && mode === 'view') updateOccluders();
    } else if (wallsStale) updateWalls();
    if (shadowDirty) {
      renderer.shadowMap.needsUpdate = true;
      shadowDirty = false;
    }
    fitClipPlanes();
    stackLabels();
    scaleHandles();
    updateHandles();
    updateMarkShown();
    updateOpenHandles();
    renderer.render(scene, camera);
    renderCount += 1;
    if (!shownOnce) warmTimer = setTimeout(warmUp, 700);
    else if (warm && !warm.ready) {
      scene.remove(warm.group);
      warm.ready = true;
      warm.ms = now() - warm.t0;
    }
    shownOnce = true;
    if (busy) requestRender();
  }

  // Shaders that only appear later (ghosts, glows, the selection volume, edit outlines) are compiled shortly
  // after the first frame by drawing one invisible, zero-area triangle with each material, so the first focus
  // or search does not stall on shader compilation. The warm-up materials stay alive: disposing them would
  // release the compiled programs again.
  let warmTimer = 0;
  let warm = null;
  function warmUp() {
    warmTimer = 0;
    if (disposed || contextLost || warm) return;
    const dot = new THREE.BufferGeometry();
    dot.setAttribute('position', new THREE.Float32BufferAttribute(new Array(9).fill(0), 3));
    dot.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0], 3));
    dot.setAttribute('color', new THREE.Float32BufferAttribute(new Array(12).fill(1), 4));
    const ghost = ghostMaterial(WHITE);
    const volume = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, toneMapped: false });
    const group = new THREE.Group();
    for (const mat of [ghost, ghostDepthMat, glowMat, volume, outlineMat, outlineHiddenMat]) {
      const o = mat.isLineBasicMaterial ? new THREE.LineSegments(dot, mat) : new THREE.Mesh(dot, mat);
      o.frustumCulled = false;
      o.receiveShadow = true;
      o.raycast = noRaycast;
      group.add(o);
    }
    warm = { group, mats: [ghost, volume], geos: [dot], ready: false, t0: now(), ms: 0 };
    scene.add(group);
    requestRender();
  }

  function resize() {
    if (disposed) return;
    const w = Math.max(1, Math.round(container.clientWidth));
    const h = Math.max(1, Math.round(container.clientHeight));
    if (w === viewW && h === viewH) return;
    viewW = w;
    viewH = h;
    renderer.setSize(w, h, false);
    updateProjection();
    const font = Math.min(w, h) >= 600 ? 13.5 : 12.5;
    if (font !== labelFont) {
      labelFont = font;
      redrawLabels();
    }
    if (framed) flyToFramed(false);
    requestRender();
  }

  function onContextLost(e) {
    e.preventDefault();
    contextLost = true;
    if (rafId) cancelAnimationFrame(rafId);
    rafId = 0;
    flushThumbs();
  }

  function onContextRestored() {
    contextLost = false;
    shadowDirty = true;
    refreshHandles();
    requestRender();
  }

  // ----------------------------------------------------------------------------- thumbnails
  // Catalog / マイ家具 pictures (SPEC §13.5): the piece alone, built by the same builders, seen from front-left-above
  // and fitted to the picture, drawn by the main renderer into an offscreen target (no second WebGL context) and read
  // back as a PNG data URL with a transparent background. Cached by geometry + theme + size; one per animation frame.
  const thumbCache = new Map(); // key → Promise<string|null>, oldest first
  const thumbQueue = [];
  const thumbCam = new THREE.PerspectiveCamera(30, 1, 0.01, 100);
  let thumbRaf = 0;
  let thumbTarget = null;
  const _clear = new THREE.Color();

  function renderThumbnail(f, opts = null) {
    const { size = 160, theme: th } = opts && typeof opts === 'object' ? opts : {};
    if (disposed || contextLost || !f || typeof f !== 'object') return Promise.resolve(null);
    const px = clamp(Math.round(numOf(size, 160)), 16, 1024);
    const dark = (th ?? theme) === 'dark';
    let key;
    try { key = `${geometryKey(f)}|${dark ? 'd' : 'l'}|${px}`; } catch { return Promise.resolve(null); }
    let pr = thumbCache.get(key);
    if (pr) {
      thumbCache.delete(key); // most recently used last
      thumbCache.set(key, pr);
      return pr;
    }
    pr = new Promise((resolve) => thumbQueue.push({ f, px, dark, resolve }));
    thumbCache.set(key, pr);
    // a picture that could not be drawn is tried again next time
    pr.then((url) => { if (!url && thumbCache.get(key) === pr) thumbCache.delete(key); });
    while (thumbCache.size > THUMB_CACHE) thumbCache.delete(thumbCache.keys().next().value);
    if (!thumbRaf) thumbRaf = requestAnimationFrame(thumbStep);
    return pr;
  }

  function thumbStep() {
    thumbRaf = 0;
    const job = thumbQueue.shift();
    if (!job) return;
    let url = null;
    try {
      url = drawThumb(job);
    } catch (err) {
      console.warn('[scene] thumbnail failed', err);
    }
    job.resolve(url);
    if (thumbQueue.length) thumbRaf = requestAnimationFrame(thumbStep);
    else releaseThumbTarget();
  }

  function flushThumbs() {
    if (thumbRaf) cancelAnimationFrame(thumbRaf);
    thumbRaf = 0;
    for (const job of thumbQueue.splice(0)) job.resolve(null);
    releaseThumbTarget();
  }

  function releaseThumbTarget() {
    thumbTarget?.dispose();
    thumbTarget = null;
  }

  // Front-left-above, centred on the piece's extent (opened lids and reach left out) and filling THUMB_FILL of it.
  function fitThumbCamera(p) {
    const e = p.extent;
    _dirV.set(-Math.sin(THUMB_AZ) * Math.cos(THUMB_EL), Math.sin(THUMB_EL), Math.cos(THUMB_AZ) * Math.cos(THUMB_EL));
    _t0.set(((e.x0 + e.x1) / 2) * CM, ((e.y0 + e.y1) / 2) * CM, ((e.z0 + e.z1) / 2) * CM);
    const tan = Math.tan((thumbCam.fov * DEG) / 2);
    const radius = (Math.hypot(e.x1 - e.x0, e.y1 - e.y0, e.z1 - e.z0) / 2) * CM;
    let d = radius / tan;
    for (let iter = 0; iter < 6; iter++) {
      thumbCam.position.copy(_dirV).multiplyScalar(d).add(_t0);
      thumbCam.lookAt(_t0);
      thumbCam.updateMatrixWorld();
      let x0 = Infinity;
      let x1 = -Infinity;
      let y0 = Infinity;
      let y1 = -Infinity;
      for (let i = 0; i < 8; i++) {
        _v.set((i & 1 ? e.x1 : e.x0) * CM, (i & 2 ? e.y1 : e.y0) * CM, (i & 4 ? e.z1 : e.z0) * CM).applyMatrix4(thumbCam.matrixWorldInverse);
        const k = 1 / (Math.max(1e-4, -_v.z) * tan);
        x0 = Math.min(x0, _v.x * k);
        x1 = Math.max(x1, _v.x * k);
        y0 = Math.min(y0, _v.y * k);
        y1 = Math.max(y1, _v.y * k);
      }
      _right.setFromMatrixColumn(thumbCam.matrixWorld, 0);
      _up.setFromMatrixColumn(thumbCam.matrixWorld, 1);
      _t0.addScaledVector(_right, ((x0 + x1) / 2) * d * tan).addScaledVector(_up, ((y0 + y1) / 2) * d * tan);
      d *= Math.max(x1 - x0, y1 - y0) / 2 / THUMB_FILL;
    }
    thumbCam.position.copy(_dirV).multiplyScalar(d).add(_t0);
    thumbCam.lookAt(_t0);
    thumbCam.near = Math.max(0.01, d - radius * 2);
    thumbCam.far = d + radius * 3;
    thumbCam.updateProjectionMatrix();
    thumbCam.updateMatrixWorld();
  }

  function drawThumb({ f, px, dark }) {
    if (disposed || contextLost || renderer.getContext().isContextLost?.()) return null;
    if (!thumbTarget || thumbTarget.width !== px) {
      releaseThumbTarget();
      // Drawn as on screen: r160 tone-maps and sRGB-encodes in the shaders only for the canvas or an XR target, so
      // the target says it is one (same shader programs as the main view) and keeps 8-bit RGBA, no sRGB format.
      thumbTarget = new THREE.WebGLRenderTarget(px, px, { samples: 4, colorSpace: THREE.SRGBColorSpace, internalFormat: 'RGBA8' });
      thumbTarget.isXRRenderTarget = true;
    }
    const prevTheme = theme;
    theme = dark ? 'dark' : 'light'; // plaster (closets) and lights follow the requested theme
    let p = null;
    const info = renderer.info.render;
    const saved = {
      target: renderer.getRenderTarget(), alpha: renderer.getClearAlpha(), bg: scene.background,
      room: roomGroup.visible, furniture: furnitureGroup.visible, contact: contactMat.opacity,
      handles: handleGroup.visible, pieceHandles: pieceHandleGroup.visible, openHandles: openHandleGroup.visible, preview: preview.visible,
      frame: info.frame, calls: info.calls, triangles: info.triangles, points: info.points, lines: info.lines,
    };
    renderer.getClearColor(_clear);
    _a.copy(camLight.position);
    _b.copy(camLight.target.position);
    try {
      p = buildPiece({ ...f, id: 'thumb', x: 0, z: 0, rotation: 0 }, { thumb: true });
      scene.add(p.root);
      roomGroup.visible = false;
      furnitureGroup.visible = false;
      handleGroup.visible = false;
      pieceHandleGroup.visible = false;
      openHandleGroup.visible = false;
      preview.visible = false;
      scene.background = null;
      applyLights(dark);
      contactMat.opacity = dark ? 0.5 : 0.36;
      fitThumbCamera(p);
      camLight.position.copy(thumbCam.position).y += 1.5;
      camLight.target.position.copy(_t0);
      camLight.updateMatrixWorld();
      camLight.target.updateMatrixWorld();
      renderer.shadowMap.needsUpdate = true;
      renderer.setRenderTarget(thumbTarget);
      renderer.setClearColor(0x000000, 0);
      renderer.render(scene, thumbCam);
      const buf = new Uint8Array(px * px * 4);
      renderer.readRenderTargetPixels(thumbTarget, 0, 0, px, px, buf);
      return pngFromPixels(buf, px);
    } finally {
      if (p) {
        scene.remove(p.root);
        disposePiece(p);
      }
      theme = prevTheme;
      renderer.setRenderTarget(saved.target);
      renderer.setClearColor(_clear, saved.alpha);
      scene.background = saved.bg;
      roomGroup.visible = saved.room;
      furnitureGroup.visible = saved.furniture;
      handleGroup.visible = saved.handles;
      pieceHandleGroup.visible = saved.pieceHandles;
      openHandleGroup.visible = saved.openHandles;
      preview.visible = saved.preview;
      contactMat.opacity = saved.contact;
      applyLights(prevTheme === 'dark');
      camLight.position.copy(_a);
      camLight.target.position.copy(_b);
      camLight.updateMatrixWorld();
      camLight.target.updateMatrixWorld();
      Object.assign(info, { frame: saved.frame, calls: saved.calls, triangles: saved.triangles, points: saved.points, lines: saved.lines });
      shadowDirty = true; // the shadow map now holds the thumbnail's piece
    }
  }

  // GL rows run bottom-up and blending over the transparent clear leaves colours premultiplied.
  function pngFromPixels(buf, px) {
    const c = makeCanvas(px, px);
    const g = c.getContext('2d');
    const img = g.createImageData(px, px);
    const row = px * 4;
    for (let y = 0; y < px; y++) {
      const src = (px - 1 - y) * row;
      const dst = y * row;
      for (let i = 0; i < row; i += 4) {
        const a = buf[src + i + 3];
        if (!a) continue;
        const k = 255 / a;
        img.data[dst + i] = Math.min(255, Math.round(buf[src + i] * k));
        img.data[dst + i + 1] = Math.min(255, Math.round(buf[src + i + 1] * k));
        img.data[dst + i + 2] = Math.min(255, Math.round(buf[src + i + 2] * k));
        img.data[dst + i + 3] = a;
      }
    }
    g.putImageData(img, 0, 0);
    return c.toDataURL('image/png');
  }

  // --------------------------------------------------------------------------- data updates
  function refreshAfterPieces() {
    labelSprites.length = 0;
    for (const p of pieceList) labelSprites.push(p.label);
    rebuildGlows();
    applyOpenTargets();
    updateLabelTargets();
    applyEditVisuals();
    updateOccluders(fly.active ? fly.toT : camera.position);
    if (pendingFocus && pieces.has(pendingFocus) && mode === 'view') focusPiece(pendingFocus, true);
    shadowDirty = true;
    requestRender();
  }

  // initial size, palette and camera
  viewW = Math.max(1, Math.round(container.clientWidth));
  viewH = Math.max(1, Math.round(container.clientHeight));
  labelFont = Math.min(viewW, viewH) >= 600 ? 13.5 : 12.5;
  renderer.setSize(viewW, viewH, false);
  updateProjection();
  configureControls();
  fitShadowCamera();
  applyPalette();

  // ------------------------------------------------------------------------------- public API
  // ------------------------------------------------------------------------ room handles (design 2026-11-11 §1B)
  // In 編集モード with no piece picked (the editor says when: setRoomHandles), the room shows handles: a round one at
  // each corner and a filled one at each wall's middle, on the floor; diamonds for the flat ceiling's height (on the
  // middle of the flat stretch of a wall in sight), each slope's 壁ぎわの高さ (on its wall) and its 斜めの幅 (at the
  // fold, hollow). A drag asks the page what the change would make (onRoomEdit: move → { text, error, room }): the
  // readout next to the pointer (a refusal in red), the room it would make drawn in lines, the handles where they
  // would be. Letting go hands the change over to be saved (end); the room as saved redraws everything.
  const HANDLE_PX = { corner: 22, wall: 18, height: 22, low: 22, run: 20, top: 22 };
  const HANDLE_PAD = 6; // px around a handle's picture on its texture (its shadow)
  const handleGroup = new THREE.Group();
  handleGroup.visible = false;
  scene.add(handleGroup);
  const handleMats = new Map(); // kind → SpriteMaterial
  let handlesWanted = false;
  let handles = [];             // { key, kind, id, value, n, pos: { x, y, z } cm, sprite }
  let handlesKey = '';
  let heightWall = null;        // the wall the 天井の高さ diamond stands on (chosen when the handles come up)
  let hdrag = null;             // { key, kind, id, value, n, pointerId, sx, sy, started, g, base, change, touch }
  let controlsHeld = false;     // a second finger came during a handle press: the camera waits for every finger to lift
  const hPlane = new THREE.Plane();
  const _hp = new THREE.Vector3();
  const previewMat = new THREE.LineBasicMaterial({ color: 0x2c4f86, transparent: true, opacity: 0.95, depthTest: false, depthWrite: false, toneMapped: false });
  const preview = new THREE.LineSegments(new THREE.BufferGeometry(), previewMat);
  preview.renderOrder = 59;
  preview.frustumCulled = false;
  preview.visible = false;
  preview.raycast = noRaycast;
  scene.add(preview);
  const readout = container.ownerDocument.createElement('div');
  readout.className = 'scene-readout';
  readout.hidden = true;
  readout.style.cssText = 'position:absolute;left:0;top:0;z-index:3;pointer-events:none;padding:5px 10px;border-radius:8px;'
    + 'background:var(--surface,#fbfcfd);color:var(--ink,#1d2430);font:700 13px/1.4 var(--font-body,system-ui,sans-serif);'
    + 'box-shadow:0 2px 10px rgba(0,0,0,.2);max-width:min(300px,80%);';
  container.append(readout);

  const isHeightKind = (kind) => kind === 'height' || kind === 'low' || kind === 'run' || kind === 'top';

  function handleTexture(kind) {
    const px = HANDLE_PX[kind];
    const s = 3;
    const n = Math.ceil((px + HANDLE_PAD * 2) * s);
    const c = container.ownerDocument.createElement('canvas');
    c.width = c.height = n;
    const g = c.getContext('2d');
    if (!g) return null;
    const m = n / 2;
    const r = (px / 2) * s;
    g.shadowColor = 'rgba(0,0,0,0.35)';
    g.shadowBlur = 3 * s;
    g.shadowOffsetY = 1 * s;
    g.beginPath();
    if (kind === 'corner' || kind === 'wall') g.arc(m, m, r - 1.5 * s, 0, Math.PI * 2);
    else {
      const k = r - 1 * s;
      g.moveTo(m, m - k);
      g.lineTo(m + k, m);
      g.lineTo(m, m + k);
      g.lineTo(m - k, m);
      g.closePath();
    }
    const hollow = kind === 'corner' || kind === 'run';
    g.fillStyle = hollow ? themeVals.surface : themeVals.ai;
    g.fill();
    g.shadowColor = 'transparent';
    g.lineWidth = (hollow ? 3 : 2) * s;
    g.strokeStyle = hollow ? themeVals.ai : themeVals.surface;
    g.stroke();
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.generateMipmaps = false;
    t.minFilter = THREE.LinearFilter;
    return t;
  }

  function handleMat(kind) {
    const key = `${themeVals.ai}|${themeVals.surface}`;
    let mat = handleMats.get(kind);
    if (!mat) {
      mat = new THREE.SpriteMaterial({ transparent: true, depthTest: false, depthWrite: false, sizeAttenuation: false, toneMapped: false });
      handleMats.set(kind, mat);
    }
    if (mat.userData.key !== key) {
      mat.map?.dispose();
      mat.map = handleTexture(kind);
      mat.userData.key = key;
      mat.needsUpdate = true;
    }
    return mat;
  }

  // The middle of the longest stretch of wall w where the ceiling is flat (at H), with its length; null when none.
  function flatStretch(r, w, H) {
    const steps = Math.max(2, Math.min(400, Math.ceil(w.length / 5)));
    let best = null, from = null;
    const flatAt = (t) => model.ceilingAt(r, w.a.x + w.ux * t + w.nx * 0.5, w.a.z + w.uz * t + w.nz * 0.5) >= H - 0.05;
    for (let i = 0; i <= steps + 1; i += 1) {
      const t = (Math.min(i, steps) / steps) * w.length;
      const flat = i <= steps && flatAt(t);
      if (flat && from === null) from = t;
      if (!flat && from !== null) {
        const to = (Math.min(i - 1, steps) / steps) * w.length;
        if (!best || to - from > best.length) best = { t: (from + to) / 2, length: to - from };
        from = null;
      }
    }
    return best;
  }

  // The handles of room r (the room as it is, or the one a drag would make): their places in cm.
  function handleSpecs(r) {
    const outline = model.roomOutline(r);
    if (!outline?.length) return [];
    const H = dimOf(r.height);
    const ws = model.wallsOf(outline);
    const out = [];
    const mid = (w) => ({ x: (w.a.x + w.b.x) / 2, z: (w.a.z + w.b.z) / 2 });
    for (const c of outline) out.push({ key: `c:${c.id}`, kind: 'corner', id: c.id, pos: { x: c.x, y: 0, z: c.z } });
    for (const w of ws) {
      const m = mid(w);
      out.push({ key: `w:${w.id}`, kind: 'wall', id: w.id, n: { x: w.nx, z: w.nz }, pos: { x: m.x, y: 0, z: m.z } });
    }
    if (preset === 'top') return out; // seen from straight above, a height cannot be dragged
    // 天井の高さ: on the wall chosen when the handles came up, else the one in sight (not cut), farthest from the camera,
    // with the longest flat stretch
    let hw = null;
    const flats = ws.map((w) => ({ w, f: flatStretch(r, w, H) })).filter((x) => x.f && x.f.length >= 10);
    hw = flats.find((x) => x.w.id === heightWall) ?? null;
    if (!hw && flats.length) {
      const cutNames = new Set((roomRes?.walls ?? []).filter((x) => x.cut).map((x) => x.name));
      const far = (x) => {
        const p = { x: x.w.a.x + x.w.ux * x.f.t, z: x.w.a.z + x.w.uz * x.f.t };
        return Math.hypot(p.x * CM - camera.position.x, p.z * CM - camera.position.z);
      };
      flats.sort((p, q) => (cutNames.has(p.w.name ?? p.w.id) - cutNames.has(q.w.name ?? q.w.id)) || (far(q) - far(p)));
      hw = flats[0];
      heightWall = hw.w.id;
    }
    if (hw) {
      const t = hw.f.t;
      out.push({ key: 'h', kind: 'height', id: hw.w.id, value: H, pos: { x: hw.w.a.x + hw.w.ux * t, y: H, z: hw.w.a.z + hw.w.uz * t } });
    }
    // 角の高さ (design 2026-11-20): at the top of each corner on the outline's convex hull; dragged, that corner's top
    const hullIds = model.hullCornerIds(outline);
    for (const c of outline) {
      if (!hullIds.has(c.id)) continue;
      const y = model.cornerTop(r, c.id);
      out.push({ key: `t:${c.id}`, kind: 'top', id: c.id, value: y, pos: { x: c.x, y, z: c.z } });
    }
    // この壁の高さ (design 2026-11-19): on each flat wall that can slope, at its top; dragged down, the ceiling slopes
    // from it (a quarter along the wall that has the 天井の高さ handle in its middle)
    const sloped = new Set(model.roomSlopes(r).map((s) => s.wall));
    for (const w of ws) {
      // (not on a wall too short to keep it clear of the corners' tops, nor where a lowered corner tips its top)
      if (sloped.has(w.id) || !model.slopeWallOk(outline, w.id) || w.length < 60) continue;
      const t = w.length * (hw?.w.id === w.id ? 0.25 : 0.5);
      if (model.ceilingAt(r, w.a.x + w.ux * t, w.a.z + w.uz * t) < H - 0.05) continue;
      out.push({ key: `l:${w.id}`, kind: 'low', id: w.id, value: H, n: { x: w.nx, z: w.nz },
        pos: { x: w.a.x + w.ux * t, y: H, z: w.a.z + w.uz * t } });
    }
    for (const s of model.roomSlopes(r)) {
      const w = ws.find((x) => x.id === s.wall);
      if (!w) continue;
      const m = mid(w);
      const n = { x: w.nx, z: w.nz };
      out.push({ key: `l:${w.id}`, kind: 'low', id: w.id, value: s.low, n, pos: { x: m.x, y: s.low, z: m.z } });
      const d = Math.min(s.run, model.wallReach(outline, w.id));
      out.push({ key: `r:${w.id}`, kind: 'run', id: w.id, value: s.run, shown: d, n,
        pos: { x: m.x + n.x * d, y: Math.min(H, s.low + d * s.k), z: m.z + n.z * d } });
    }
    return out;
  }

  // The handles of room r on screen: made again when their set changes, otherwise moved.
  function layoutHandles(r) {
    const specs = r ? handleSpecs(r) : [];
    const key = specs.map((x) => x.key).join('|');
    if (key !== handlesKey) {
      handlesKey = key;
      for (const h of handles) handleGroup.remove(h.sprite);
      handles = specs.map((x) => {
        const sprite = new THREE.Sprite(handleMat(x.kind));
        sprite.renderOrder = 60;
        sprite.raycast = noRaycast;
        handleGroup.add(sprite);
        return { ...x, sprite };
      });
    } else {
      handles.forEach((h, i) => Object.assign(h, specs[i], { sprite: h.sprite }));
    }
    for (const h of handles) {
      h.sprite.material = handleMat(h.kind);
      h.sprite.position.set(h.pos.x * CM, h.pos.y * CM, h.pos.z * CM);
    }
  }

  function handlesActive() {
    return handlesWanted && mode === 'edit' && !editSelectedId && !!room && !drag && !contextLost;
  }

  // Shown or hidden as the editor, the mode, the pick and the room say; laid out for the room as it is.
  function refreshHandles() {
    const on = handlesActive();
    if (!on && hdrag) endHandleDrag(false);
    if (on && !handleGroup.visible) heightWall = null; // chosen again for the camera of now
    handleGroup.visible = on;
    if (on && !hdrag) layoutHandles(room);
    if (!on) {
      readout.hidden = true;
      preview.visible = false;
    }
    requestRender();
  }

  const _hdir = new THREE.Vector3();
  const STEEP_SIN = Math.sin((70 * Math.PI) / 180);
  function scaleHandles() {
    if (!handleGroup.visible) return;
    const P = camera.projectionMatrix.elements;
    const k = viewH > 0 && P[5] > 0 ? 2 / (P[5] * viewH) : 0.001;
    // looking down steeper than 70°, a height cannot be dragged up and down well: its diamonds rest (as from above)
    const steep = camera.getWorldDirection(_hdir).y < -STEEP_SIN;
    for (const h of handles) {
      if (h.kind === 'height' || h.kind === 'low' || h.kind === 'top') h.sprite.visible = !steep || hdrag?.key === h.key;
      const grow = hdrag?.started && hdrag.key === h.key ? 1.25 : 1;
      const s = (HANDLE_PX[h.kind] * grow + HANDLE_PAD * 2) * k;
      h.sprite.scale.set(s, s, 1);
    }
  }

  // The room's edge nearest the tap (client px) within EDGE_PX: a wall's foot or top line ({ kind: 'wall', id, value:
  // its length }) or the upright at a corner on the outline's hull ({ kind: 'corner', id, value: its top }); null when
  // none is that near.
  const EDGE_PX = 16;
  function edgeAt(cx, cy) {
    const r = room;
    const outline = r ? model.roomOutline(r) : null;
    if (!outline?.length) return null;
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    camera.updateMatrixWorld();
    const v = new THREE.Vector3();
    const at = (x, y, z) => {
      v.set(x * CM, y * CM, z * CM).project(camera);
      if (v.z > 1 || v.z < -1) return null;
      return { x: rect.left + ((v.x + 1) / 2) * rect.width, y: rect.top + ((1 - v.y) / 2) * rect.height };
    };
    const seg = (a, b) => {
      if (!a || !b) return Infinity;
      const dx = b.x - a.x, dy = b.y - a.y, L2 = dx * dx + dy * dy;
      const t = L2 > 0 ? clamp(((cx - a.x) * dx + (cy - a.y) * dy) / L2, 0, 1) : 0;
      return Math.hypot(cx - (a.x + dx * t), cy - (a.y + dy * t));
    };
    let best = null;
    let bestD = EDGE_PX;
    const hull = model.hullCornerIds(outline);
    for (const c of outline) {
      if (!hull.has(c.id)) continue;
      const top = model.cornerTop(r, c.id);
      const d = seg(at(c.x, 0, c.z), at(c.x, top, c.z));
      if (d < bestD) { bestD = d; best = { kind: 'corner', id: c.id, value: top }; }
    }
    for (const w of model.wallsOf(outline)) {
      let d = seg(at(w.a.x, 0, w.a.z), at(w.b.x, 0, w.b.z));
      const steps = 8;
      const topAt = (t) => {
        const x = w.a.x + (w.b.x - w.a.x) * t, z = w.a.z + (w.b.z - w.a.z) * t;
        return at(x, model.ceilingAt(r, x + w.nx * 0.01, z + w.nz * 0.01), z);
      };
      let prev = topAt(0);
      for (let i = 1; i <= steps; i += 1) {
        const next = topAt(i / steps);
        d = Math.min(d, seg(prev, next));
        prev = next;
      }
      // (a wall's edge a little ahead of a corner's upright where both are as near)
      if (d < bestD - 0.5) { bestD = d; best = { kind: 'wall', id: w.id, value: w.length }; }
    }
    return best;
  }

  // The handle under the pointer (client px), the nearest when several are; null when none.
  function handleAt(cx, cy, touch) {
    if (!handleGroup.visible || !handles.length) return null;
    const r = canvas.getBoundingClientRect();
    if (!r.width || !r.height) return null;
    camera.updateMatrixWorld();
    let best = null;
    let bestD = Infinity;
    for (const h of handles) {
      if (!h.sprite.visible) continue;
      _hp.copy(h.sprite.position).project(camera);
      if (_hp.z > 1 || _hp.z < -1) continue;
      const x = r.left + ((_hp.x + 1) / 2) * r.width;
      const y = r.top + ((1 - _hp.y) / 2) * r.height;
      const d = Math.hypot(cx - x, cy - y);
      if (d <= HANDLE_PX[h.kind] / 2 + (touch ? 12 : 5) && d < bestD) {
        best = h;
        bestD = d;
      }
    }
    return best;
  }

  function armHandle(e, h) {
    const at = new THREE.Vector3(h.pos.x * CM, h.pos.y * CM, h.pos.z * CM);
    if (h.kind === 'height' || h.kind === 'low' || h.kind === 'top') {
      // up and down on the upright plane through the handle that faces the camera
      const dir = camera.getWorldDirection(new THREE.Vector3());
      dir.y = 0;
      if (dir.lengthSq() < 1e-8) return false;
      hPlane.setFromNormalAndCoplanarPoint(dir.normalize(), at);
    } else {
      hPlane.setFromNormalAndCoplanarPoint(new THREE.Vector3(0, 1, 0), at);
    }
    if (!setRay(e.clientX, e.clientY)) return false;
    const g = raycaster.ray.intersectPlane(hPlane, new THREE.Vector3());
    if (!g) return false;
    hdrag = {
      key: h.key, kind: h.kind, id: h.id, value: h.value, shown: h.shown ?? h.value, n: h.n, base: { ...h.pos },
      pointerId: e.pointerId, sx: e.clientX, sy: e.clientY, started: false, change: null,
      g: { x: g.x / CM, y: g.y / CM, z: g.z / CM }, touch: e.pointerType !== 'mouse',
    };
    controls.enabled = false;
    try { canvas.setPointerCapture(e.pointerId); } catch { /* not capturable */ }
    return true;
  }

  function moveHandle(e) {
    const d = hdrag;
    if (!d.started) {
      if (Math.hypot(e.clientX - d.sx, e.clientY - d.sy) < (d.touch ? TAP_SLOP : DRAG_SLOP)) return;
      d.started = true;
      setCursor('grabbing');
      cb.onRoomEdit?.({ phase: 'start', kind: d.kind, id: d.id });
    }
    if (!setRay(e.clientX, e.clientY)) return;
    const p = raycaster.ray.intersectPlane(hPlane, _hp);
    if (!p) return;
    const dx = p.x / CM - d.g.x, dy = p.y / CM - d.g.y, dz = p.z / CM - d.g.z;
    const along = d.n ? dx * d.n.x + dz * d.n.z : 0;
    const change = { kind: d.kind, id: d.id };
    if (d.kind === 'corner') Object.assign(change, { x: d.base.x + dx, z: d.base.z + dz });
    else if (d.kind === 'wall') change.offset = along;
    else if (d.kind === 'run') change.value = Math.abs(along) < 0.5 ? d.value : d.shown + along;
    else change.value = d.value + dy;
    d.change = change;
    let res = null;
    try { res = cb.onRoomEdit?.({ phase: 'move', ...change }) ?? null; } catch (err) { console.error('[scene] onRoomEdit', err); }
    showEdit(res, e.clientX, e.clientY, d.touch);
  }

  // The readout next to the pointer (above a finger), the room the change would make in lines, the handles on it.
  function showEdit(res, cx, cy, touch) {
    const text = res?.error || res?.text || '';
    readout.textContent = text;
    readout.hidden = !text;
    readout.style.color = res?.error ? 'var(--danger,#b3261e)' : '';
    readout.dataset.error = res?.error ? 'true' : 'false';
    if (text) {
      // in the part of the stage the page leaves uncovered (the top bar, the sheet or the panel), above the pointer,
      // or below it when there is no room above
      const r = container.getBoundingClientRect();
      const w = readout.offsetWidth, h = readout.offsetHeight;
      const ins = insetsTarget;
      const minX = ins.left + 8, minY = ins.top + 8;
      const x = clamp(cx - r.left + (touch ? -w / 2 : 16), minX, Math.max(minX, r.width - ins.right - w - 8));
      let y = cy - r.top - h - (touch ? 56 : 14);
      if (y < minY) y = cy - r.top + (touch ? 48 : 22);
      y = clamp(y, minY, Math.max(minY, r.height - ins.bottom - h - 8));
      readout.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
    }
    if (res?.room) {
      drawPreview(res.room, !!res.error);
      layoutHandles(res.room);
    }
    requestRender();
  }

  // Room r in lines: the floor's edge, the corners' posts and the ceiling along each wall.
  function drawPreview(r, bad) {
    const outline = model.roomOutline(r);
    if (!outline?.length) return;
    const v = [];
    const top = (x, z) => model.ceilingAt(r, x, z);
    for (const w of model.wallsOf(outline)) {
      v.push(w.a.x, 0.5, w.a.z, w.b.x, 0.5, w.b.z);
      v.push(w.a.x, 0, w.a.z, w.a.x, top(w.a.x + w.nx * 0.01, w.a.z + w.nz * 0.01), w.a.z);
      const steps = Math.max(1, Math.min(80, Math.ceil(w.length / 10)));
      let px = w.a.x, pz = w.a.z, py = top(px + w.nx * 0.01, pz + w.nz * 0.01);
      for (let i = 1; i <= steps; i += 1) {
        const x = w.a.x + (w.b.x - w.a.x) * (i / steps), z = w.a.z + (w.b.z - w.a.z) * (i / steps);
        const y = top(x + w.nx * 0.01, z + w.nz * 0.01);
        v.push(px, py, pz, x, y, z);
        px = x;
        py = y;
        pz = z;
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(v.map((q) => q * CM), 3));
    preview.geometry.dispose();
    preview.geometry = geo;
    safeColor(previewMat.color, bad ? themeVals.danger : themeVals.ai, bad ? '#b3261e' : '#2c4f86');
    preview.visible = true;
  }

  // The drag is over: handed over to be saved (commit) or dropped; the handles go back to the room as it is.
  function endHandleDrag(commit) {
    const d = hdrag;
    if (!d) return;
    hdrag = null;
    controls.enabled = true;
    try { canvas.releasePointerCapture(d.pointerId); } catch { /* released */ }
    readout.hidden = true;
    preview.visible = false;
    setCursor('');
    if (d.started) {
      try { cb.onRoomEdit?.({ phase: commit && d.change ? 'end' : 'cancel', ...(d.change ?? { kind: d.kind, id: d.id }) }); }
      catch (err) { console.error('[scene] onRoomEdit', err); }
    }
    if (handleGroup.visible && room) layoutHandles(room);
    requestRender();
  }

  const api = {
    setRoom(r) {
      room = r || null;
      // the room without its doors and windows: its materials are kept when only they change (one dragged in 3D)
      const base = r ? JSON.stringify([r.width, r.depth, r.height, r.floor, r.wall, r.outline, r.slopes, r.cornerHeights, r.drops]) : '';
      const key = r ? JSON.stringify([base, r.openings]) : '';
      if (key !== roomKey) {
        const reuse = r && roomRes && base === roomBaseKey ? roomRes : null;
        roomKey = key;
        roomBaseKey = base;
        disposeRoom(!!reuse);
        if (r) {
          roomRes = buildRoom(r, reuse);
          roomGroup.add(roomRes.group);
          for (const w of roomRes.walls) w.cut = false;
          // an open すき間ワゴン (another device changed the room) stops short of the wall in front as it is now
          for (const p of pieceList) {
            for (const cs of p.cellList) {
              if (cs.group?.fit && cs.target === 1) {
                cs.group.fit(p);
                applyCell(cs);
              }
            }
          }
        }
        updateRoomColors();
        fitShadowCamera();
        updateControlLimits();
        camPrev.set(NaN, NaN, NaN);
        if (framed) flyToFramed(false);
        if (hdrag) endHandleDrag(false); // the room changed under the drag (another page, or the save of one)
        // the selected piece may stand in a door's swing now, or no longer (design 2026-11-12), or be under the
        // ceiling as it is now
        applyEditVisuals();
        updateOpeningMark();
      }
      refreshHandles();
      requestRender();
    },

    // The door or window picked in the edit mode (design 2026-11-18 §2), null for none.
    setOpeningPick(id) {
      const next = id || null;
      if (next === openingPick) return;
      openingPick = next;
      if (grab?.kind === 'opening' && grab.id !== next) endGrab(false);
      updateOpeningMark();
      requestRender();
    },

    setFurniture(list) {
      const next = Array.isArray(list) ? list.filter((f) => f && f.id != null) : [];
      const spotWas = framedSpot();
      // how high every piece stands, before any is built or placed (a support resized or a piece moved onto
      // another top changes it)
      furnitureList = next;
      furnitureById = new Map(next.map((f) => [f.id, f]));
      yById.clear();
      for (const f of next) yById.set(f.id, model.effectiveY(f, furnitureById));
      const seen = new Set();
      let changed = false;
      for (const f of next) {
        seen.add(f.id);
        const old = pieces.get(f.id);
        const key = geometryKey(f);
        if (old && old.key === key) {
          const y = yById.get(f.id);
          // (a piece put on a top level with where it floated, or taken off one, stops or starts floating in place)
          const moved = old.data.x !== f.x || old.data.z !== f.z || old.data.rotation !== f.rotation || old.y !== y
            || old.floating !== (y > 0 && !model.supportOf(f, furnitureById));
          old.data = f;
          if (moved && drag?.id !== f.id) {
            placePiece(old, f);
            // an open すき間ワゴン (another device moved it) stops short of the wall in front of where it is now
            for (const cs of old.cellList) {
              if (cs.group?.fit && cs.target === 1) {
                cs.group.fit(old);
                applyCell(cs);
              }
            }
          }
          if ((f.name ?? '') !== (old.name ?? '')) {
            old.name = f.name ?? '';
            drawLabel(old, f.name);
          }
          continue;
        }
        const state = old ? { fade: old.fade, ghost: old.ghost, labelOpacity: old.labelOpacity, labelTarget: old.labelTarget } : null;
        if (old) {
          disposePiece(old);
          pieces.delete(f.id);
        }
        let p;
        try {
          p = buildPiece(f);
        } catch (err) {
          console.error('[scene] could not build furniture', f.id, err);
          continue;
        }
        p.name = f.name ?? '';
        if (state) Object.assign(p, state, { fadeTarget: state.fade, labelFrom: state.labelOpacity });
        applyFade(p);
        applyLabelOpacity(p);
        pieces.set(f.id, p);
        furnitureGroup.add(p.root);
        changed = true;
      }
      for (const [id, p] of pieces) {
        if (seen.has(id)) continue;
        disposePiece(p);
        pieces.delete(id);
        changed = true;
        if (drag?.id === id) cancelDrag();
      }
      pieceList.length = 0;
      for (const f of next) {
        const p = pieces.get(f.id);
        if (p && !pieceList.includes(p)) pieceList.push(p);
      }
      linkKids();
      // the piece being dragged (rebuilt, or carrying pieces that just moved) stays where the pointer holds it
      if (drag?.started && pieces.has(drag.id)) placeDrag(pieces.get(drag.id));
      for (const p of pieceList) {
        drawLabel(p); // a support is a search hit while a box found in it stands in it
        placeLabel(p);
        fitContact(p);
      }
      if (changed) {
        // keep the open compartment open (the selected one, or the one of the box shown in it), without replaying its
        // animation
        const box = boxShown();
        for (const p of pieceList) {
          for (const cs of p.cellList) {
            const selected = mode === 'view' && p.id === selection.furnitureId && cs.id === selection.cellId;
            if (cs.target === 0 && (selected || (box?.support === p && box.cellId === cs.id)) && cs.t === 0) {
              if (cs.slide) pickSlidePanel(p, cs);
              if (cs.hinge) fitLid(p, cs); // under the board above, now that it is known to stand in a compartment
              // a すき間ワゴン built again stops short of the wall in front, as when it first slid out
              if (cs.group?.fit && cs.group.cells.every((q) => q.t === 0)) cs.group.fit(p);
              cs.target = 1;
              cs.t = 1;
              cs.from = 1;
              if (selected) ensureVolume(p, cs);
              applyCell(cs);
            }
          }
        }
      }
      // (in a room with an outline, the pieces a wall may hide from the camera)
      if (roomRes?.outline) {
        roomRes.samples = null;
        wallsStale = true;
      }
      // in a room with an outline, the piece the camera frames, moved by another page (a new shape's moves land after
      // the room, which framed it where it stood), is framed again where it stands now
      const spot = framedSpot();
      if (roomRes?.outline && mode === 'view' && !userActive && spotWas && spot && spot !== spotWas) flyToFramed(true);
      refreshAfterPieces();
    },

    setMode(m) {
      if ((m !== 'view' && m !== 'edit') || m === mode) return;
      mode = m;
      if (mode === 'edit') {
        editSelectedId = selection.furnitureId;
        focusedId = null;
      } else {
        cancelDrag();
        endGrab(false);
        editSelectedId = null;
        focusedId = selection.furnitureId;
      }
      updateOpeningMark();
      configureControls();
      applyOpenTargets();
      applyEditVisuals();
      for (const p of pieceList) drawLabel(p);
      updateLabelTargets();
      updateOccluders();
      camPrev.set(NaN, NaN, NaN);
      refreshHandles();
      requestRender();
    },

    setSelection(sel, { focus = true } = {}) {
      const fid = sel?.furnitureId ?? null;
      const cid = sel?.cellId ?? null;
      selection = { furnitureId: fid, cellId: cid };
      if (mode === 'view') {
        // the viewer's own camera (framed is cleared when they move it) is kept while the target stays in view;
        // a framing the app chose, such as the room view edit mode leaves behind, is not
        const same = fid && fid === focusedId && !fly.active && !framed && pieces.has(fid);
        focusedId = fid;
        applyOpenTargets();
        updateLabelTargets();
        if (focus && fid && !(same && inView(pieces.get(fid), cid))) focusPiece(fid, true);
        else {
          if (!fid && framed?.kind === 'piece') framed = null;
          updateOccluders();
        }
      } else {
        editSelectedId = fid;
        if (drag && drag.id !== fid) cancelDrag();
        if (grab?.kind === 'resize' && grab.id !== fid) endGrab(false);
        applyOpenTargets(); // the compartment of a selected box opens
        applyEditVisuals();
        for (const p of pieceList) drawLabel(p);
        updateLabelTargets();
        updateOccluders(); // 部屋's ghosts go when a piece is picked
        refreshHandles();
      }
      requestRender();
    },

    setSearchHits(list) {
      const next = new Map();
      for (const h of Array.isArray(list) ? list : []) {
        if (!h?.furnitureId || !h.cellId) continue;
        if (!next.has(h.furnitureId)) next.set(h.furnitureId, new Set());
        next.get(h.furnitureId).add(h.cellId);
      }
      const key = [...next].map(([f, s]) => `${f}:${[...s].sort().join(',')}`).sort().join('|');
      if (key === hitsKey) return;
      hitsKey = key;
      hitsByPiece = next;
      rebuildGlows();
      for (const p of pieceList) drawLabel(p);
      updateLabelTargets();
      pulseT0 = now();
      requestRender();
    },

    focusOverview({ animate = true } = {}) {
      pendingFocus = null;
      framed = { kind: preset === 'top' && mode === 'edit' ? 'top' : 'overview' };
      flyToFramed(animate);
    },

    setViewportInsets(ins = {}) {
      const next = {
        top: Math.max(0, numOf(ins.top)), right: Math.max(0, numOf(ins.right)),
        bottom: Math.max(0, numOf(ins.bottom)), left: Math.max(0, numOf(ins.left)),
      };
      if (SIDES.every((k) => Math.abs(next[k] - insetsTarget[k]) < 0.5)) return;
      const animate = shownOnce && !reducedMotion;
      Object.assign(insetsFrom, insetsNow);
      Object.assign(insetsTarget, next);
      if (animate) {
        insetAnim = { t0: now() };
      } else {
        insetAnim = null;
        Object.assign(insetsNow, next);
        updateProjection();
      }
      if (framed && !userActive) {
        const remaining = fly.active ? Math.max(0, fly.dur - (now() - fly.t0)) : 0;
        flyToFramed(animate, Math.max(INSET_MS, remaining));
      }
      requestRender();
    },

    setTheme(t) {
      theme = t === 'dark' ? 'dark' : 'light';
      applyPalette();
      refreshHandles();
    },

    // The room's handles (design 2026-11-11 §1B): on while the editor shows the room (or its shape) with no piece
    // picked; shown only in edit mode with no piece picked.
    // 家具 or 部屋 in 編集モード (design 2026-11-19): with 'room' (and no piece picked) the pieces are faint ghosts without
    // labels and are not picked.
    setEditPart(p) {
      const next = p === 'room' ? 'room' : 'furniture';
      if (next === editPart) return;
      editPart = next;
      updateOccluders();
      updateLabelTargets();
      requestRender();
    },

    setRoomHandles(on) {
      if (!!on === handlesWanted) return;
      handlesWanted = !!on;
      refreshHandles();
    },

    setCameraPreset(p) {
      if ((p !== 'perspective' && p !== 'top') || p === preset) return;
      preset = p;
      configureControls();
      camPrev.set(NaN, NaN, NaN);
      if (mode === 'edit') {
        framed = { kind: p === 'top' ? 'top' : 'overview' };
        flyToFramed(true);
      }
      if (hdrag) endHandleDrag(false);
      heightWall = null;
      refreshHandles();
      requestRender();
    },

    // Not part of the SPEC contract: the room's handles as drawn (client px; shown: on screen now) and the readout.
    // 辺の数字: what a tap at (x, y) client px would find; and a point on the screen on a wall's foot line or top (top:
    // true), or at the middle of a corner's upright
    debugEdgeAt: (x, y) => edgeAt(x, y),
    debugEdgePoint(kind, id, { top = false } = {}) {
      const outline = room ? model.roomOutline(room) : null;
      const rect = canvas.getBoundingClientRect();
      if (!outline) return null;
      camera.updateMatrixWorld();
      const v = new THREE.Vector3();
      let p = null;
      if (kind === 'corner') {
        const c = outline.find((q) => q.id === id);
        if (c) p = [c.x, model.cornerTop(room, c.id) / 2, c.z];
      } else {
        const w = model.wallsOf(outline).find((q) => q.id === id);
        if (w) {
          const x = (w.a.x + w.b.x) / 2, z = (w.a.z + w.b.z) / 2;
          p = [x, top ? model.ceilingAt(room, x + w.nx * 0.01, z + w.nz * 0.01) : 0, z];
        }
      }
      if (!p) return null;
      v.set(p[0] * CM, p[1] * CM, p[2] * CM).project(camera);
      return { x: rect.left + ((v.x + 1) / 2) * rect.width, y: rect.top + ((1 - v.y) / 2) * rect.height };
    },
    debugHandles() {
      const r = canvas.getBoundingClientRect();
      camera.updateMatrixWorld();
      const list = handles.map((h) => {
        _hp.copy(h.sprite.position).project(camera);
        return {
          key: h.key, kind: h.kind, id: h.id, value: h.value ?? null, pos: { ...h.pos }, visible: h.sprite.visible,
          x: r.left + ((_hp.x + 1) / 2) * r.width, y: r.top + ((1 - _hp.y) / 2) * r.height,
        };
      });
      return {
        shown: handleGroup.visible, handles: list, dragging: !!hdrag?.started,
        readout: readout.hidden ? null : { text: readout.textContent, error: readout.dataset.error === 'true' },
        preview: preview.visible,
      };
    },

    // A point (CSS px, viewport coordinates) where a tap lands on this furniture or compartment: the first
    // candidate, in the area the UI leaves uncovered, that the scene's own picking resolves to the target.
    debugScreenPoint(furnitureId, cellId) {
      const p = pieces.get(furnitureId);
      if (!p) return null;
      scene.updateMatrixWorld(true);
      camera.updateMatrixWorld();
      const r = canvas.getBoundingClientRect();
      const rect = visibleRect(insetsTarget);
      const toScreen = (world, dy = 0) => {
        _v.copy(world).project(camera);
        if (_v.z < -1 || _v.z > 1) return null;
        const inside = _v.x > rect.x0 && _v.x < rect.x1 && _v.y > rect.y0 && _v.y < rect.y1;
        return { x: r.left + ((_v.x + 1) / 2) * r.width, y: r.top + ((1 - _v.y) / 2) * r.height - dy, inside };
      };
      const candidates = [];
      if (cellId) {
        const cs = p.cells.get(cellId);
        if (!cs) return null;
        const c = cs.cell;
        for (const [fx, fy] of [[0.5, 0.5], [0.5, 0.3], [0.5, 0.72], [0.28, 0.5], [0.72, 0.5], [0.25, 0.25], [0.75, 0.25], [0.25, 0.78], [0.75, 0.78]]) {
          const w = new THREE.Vector3(lerp(c.x0, c.x1, fx) * CM, lerp(c.y0, c.y1, fy) * CM, cs.front.z);
          candidates.push(toScreen(cs.frontParent.localToWorld(w)));
        }
      } else {
        if (labelShown(p)) candidates.push(toScreen(p.label.getWorldPosition(new THREE.Vector3()), p.labelH * 0.55 + (p.labelLift || 0)));
        const e = p.extent;
        for (const [fx, fy, fz] of [[0.5, 0.5, 1], [0.5, 0.5, 0.5], [0.5, 1, 0.5], [0.3, 0.6, 1], [0.7, 0.6, 1], [0.5, 0.2, 1]]) {
          const w = new THREE.Vector3(lerp(e.x0, e.x1, fx) * CM, lerp(e.y0, e.y1, fy) * CM, lerp(e.z0, e.z1, fz) * CM);
          candidates.push(toScreen(p.root.localToWorld(w)));
        }
      }
      const valid = candidates.filter(Boolean);
      for (const pt of valid) {
        if (!pt.inside) continue;
        const hit = pick(pt.x, pt.y);
        if (hit && hit.fid === furnitureId && (!cellId || hit.cellId === cellId)) return { x: pt.x, y: pt.y };
      }
      const fallback = valid.find((pt) => pt.inside) ?? valid[0];
      return fallback ? { x: fallback.x, y: fallback.y } : null;
    },

    // CSS px bounds of a piece's body on screen, of its label's bubble (as the framing reckons it: centred over its
    // anchor, its height above it) and of the area the UI leaves uncovered (tests).
    debugScreenRect(furnitureId) {
      const p = pieces.get(furnitureId);
      if (!p) return null;
      scene.updateMatrixWorld(true);
      camera.updateMatrixWorld();
      const r = canvas.getBoundingClientRect();
      const px = (nx, ny) => [r.left + ((nx + 1) / 2) * r.width, r.top + ((1 - ny) / 2) * r.height];
      // the corners of the piece's own box (its world box is wider than the piece when it is turned off the right angles)
      const b = p.localBox;
      const xs = [];
      const ys = [];
      for (const x of [b.min.x, b.max.x]) for (const y of [b.min.y, b.max.y]) for (const z of [b.min.z, b.max.z]) {
        _v.set(x, y, z).applyMatrix4(p.root.matrixWorld).project(camera);
        const [sx, sy] = px(_v.x, _v.y);
        xs.push(sx);
        ys.push(sy);
      }
      p.root.localToWorld(_v.copy(p.label.position)).project(camera);
      const [lx, ly] = px(_v.x, _v.y);
      const v = visibleRect(insetsTarget);
      const [left, top] = px(v.x0, v.y1);
      const [right, bottom] = px(v.x1, v.y0);
      return {
        piece: { left: Math.min(...xs), top: Math.min(...ys), right: Math.max(...xs), bottom: Math.max(...ys) },
        label: { left: lx - p.labelW / 2, top: ly - p.labelH, right: lx + p.labelW / 2, bottom: ly },
        visible: { left, top, right, bottom },
      };
    },

    // Where a piece is drawn (cm, degrees; live during a drag), and where a room point (cm) shows in viewport CSS px
    // (tests).
    debugPiecePose(furnitureId) {
      const p = pieces.get(furnitureId);
      if (!p) return null;
      const r6 = (v) => Math.round(v * 1e6) / 1e6 + 0;
      const o = p.root;
      return { x: r6(o.position.x / CM), y: r6(o.position.y / CM), z: r6(o.position.z / CM), rotation: r6(o.rotation.y / DEG) };
    },

    // The outer edges (room cm) of each grid of a piece's contact shadow, as drawn (tests); none for a floating piece.
    debugContact(furnitureId) {
      const p = pieces.get(furnitureId);
      const a = p?.contact?.geometry.attributes.position.array;
      if (!a) return null;
      if (p.floating) return [];
      p.contact.updateMatrixWorld();
      const r2 = (v) => Math.round(v * 100) / 100 + 0;
      const grids = [];
      for (let o = 0; o < a.length; o += 48) {
        let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
        for (const v of [0, 3, 12, 15]) {
          p.contact.localToWorld(_v.set(a[o + v * 3], a[o + v * 3 + 1], a[o + v * 3 + 2]));
          x0 = Math.min(x0, _v.x / CM);
          x1 = Math.max(x1, _v.x / CM);
          z0 = Math.min(z0, _v.z / CM);
          z1 = Math.max(z1, _v.z / CM);
        }
        grids.push({ x0: r2(x0), x1: r2(x1), z0: r2(z0), z1: r2(z1) });
      }
      return grids;
    },

    // A piece's shapes (tests, design 2026-11-06 §4.13; local cm): its extent, its counter (addCounterTop), its rack's
    // levels and tops, its hooks.
    debugShapes(furnitureId) {
      const p = pieces.get(furnitureId);
      if (!p) return null;
      const e = p.extent;
      return {
        extent: { x0: e.x0, x1: e.x1, y0: e.y0, y1: e.y1, z0: e.z0, z1: e.z1 }, counter: p.counter ?? null,
        rack: p.rack ?? null, hooks: p.hooks ?? 0,
      };
    },

    debugProject({ x = 0, y = 0, z = 0 } = {}) {
      camera.updateMatrixWorld();
      _v.set(numOf(x) * CM, numOf(y) * CM, numOf(z) * CM).project(camera);
      if (_v.z < -1 || _v.z > 1) return null;
      const r = canvas.getBoundingClientRect();
      return { x: r.left + ((_v.x + 1) / 2) * r.width, y: r.top + ((1 - _v.y) / 2) * r.height };
    },

    // The doors and windows as drawn (tests): each placed opening with its wall, whether its parts show (hidden with a
    // wall that is cut away) and the materials its wall's parts use; and whether the floor fans of the inward doors show.
    // Not part of the SPEC contract (tests): the handles of the selected piece as client px ({ key: { x, y } }, null when
    // none are shown), and the picked door or window's mark (its id while it is shown).
    debugPieceHandles() {
      updateHandles();
      if (!pieceHandleGroup.visible) return null;
      const r = canvas.getBoundingClientRect();
      const out = {};
      for (const [key, g] of pieceHandles) {
        if (!g.visible) continue;
        const v = g.position.clone().project(camera);
        out[key] = { x: r.left + ((v.x + 1) / 2) * r.width, y: r.top + ((1 - v.y) / 2) * r.height };
      }
      return out;
    },
    // the picked door or window's edge handles as client px ({ left, right, top, bottom? }), or null (tests)
    debugOpenHandles() {
      updateOpenHandles();
      if (!openHandleGroup.visible) return null;
      const r = canvas.getBoundingClientRect();
      const out = {};
      for (const [key, g] of openHandles) {
        if (!g.visible) continue;
        const v = g.position.clone().project(camera);
        out[key] = { x: r.left + ((v.x + 1) / 2) * r.width, y: r.top + ((1 - v.y) / 2) * r.height };
      }
      return out;
    },
    debugOpeningMark() {
      updateMarkShown();
      return openMark && openMark.group.visible ? openingPick : null;
    },
    // The client px of the point s cm along opening `id`'s wall from its start, y cm above the floor (tests).
    debugWallPoint(id, s, y) {
      let p = null;
      for (const list of roomRes?.openings?.values() ?? []) p = p ?? list.find((q) => q.id === id);
      if (!p) return null;
      const w = p.line;
      const v = new THREE.Vector3((w.a.x + s * w.ux) * CM, y * CM, (w.a.z + s * w.uz) * CM).project(camera);
      const r = canvas.getBoundingClientRect();
      return { x: r.left + ((v.x + 1) / 2) * r.width, y: r.top + ((1 - v.y) / 2) * r.height };
    },

    debugOpenings() {
      if (!roomRes?.openings) return { list: [], swings: 0, swingsShown: false };
      const list = [];
      for (const w of roomRes.walls) {
        const parts = w.full.children.find((o) => o.userData.openings);
        for (const c of roomRes.openings.get(w.name) ?? []) {
          list.push({ id: c.id, kind: c.kind, wall: w.name, shown: !!parts && shown(parts),
            parts: parts ? parts.children.map((m) => m.userData.openingPart) : [] });
        }
      }
      return { list, swings: roomRes.swings ? roomRes.swings.children.length / 2 : 0, swingsShown: !!roomRes.swings && shown(roomRes.swings) };
    },

    // What a ray from one room point to another (each [x, y, z] in cm) meets first among the room's standing parts
    // (tests): { what: 'wall' | 'trim' | 'opening' | 'other', wall or part, at: cm from the start } or null. `only`
    // narrows it to the walls' bodies ('wall') or their trims ('trim').
    debugRoomRay(from, to, only = null) {
      if (!roomRes) return null;
      roomRes.group.updateMatrixWorld(true);
      const a = new THREE.Vector3(numOf(from?.[0]) * CM, numOf(from?.[1]) * CM, numOf(from?.[2]) * CM);
      const b = new THREE.Vector3(numOf(to?.[0]) * CM, numOf(to?.[1]) * CM, numOf(to?.[2]) * CM);
      const len = a.distanceTo(b);
      const ray = new THREE.Raycaster(a, b.clone().sub(a).normalize(), 0, len);
      const pool = [];
      for (const w of roomRes.walls) {
        w.full.traverse((o) => {
          if (!o.isMesh) return;
          const u = o.userData;
          if (only === 'wall' ? !u.wallBody : only === 'trim' ? !u.wallTrim : false) return;
          pool.push(o);
        });
      }
      const hit = ray.intersectObjects(pool, false)[0];
      if (!hit) return null;
      const u = hit.object.userData;
      const at = Math.round((hit.distance / CM) * 100) / 100;
      if (u.wallBody) return { what: 'wall', wall: u.wallBody, at };
      if (u.wallTrim) return { what: 'trim', wall: u.wallTrim, at };
      if (u.openingPart) return { what: 'opening', part: u.openingPart, at };
      return { what: 'other', at };
    },

    // Whether a ray straight down at the room point (x, z) (cm) meets the floor (tests).
    debugFloorAt(x, z) {
      if (!roomRes?.floor) return false;
      roomRes.floor.updateMatrixWorld(true);
      const ray = new THREE.Raycaster(new THREE.Vector3(numOf(x) * CM, 10, numOf(z) * CM), new THREE.Vector3(0, -1, 0));
      return ray.intersectObject(roomRes.floor, false).length > 0;
    },

    // A 床板下のふた bed as built and the tatami mats of a piece (tests, design 2026-11-12 §5.2; local cm): `lidBed`
    // (buildLidBed: the levels, the rim's inner faces, the deck's box and hinge line, the gap in front of it, the
    // drawers' depth, the ids of the ふた with a compartment and of those without) and `tatami` (addTatami's mats); null
    // where a piece has none. `drawn`: the room-cm bounds of all its solid meshes as they stand now.
    debugBed(furnitureId) {
      const p = pieces.get(furnitureId);
      if (!p) return null;
      p.root.updateMatrixWorld(true);
      const b = new THREE.Box3();
      for (const o of p.solidMeshes) b.expandByObject(o, true);
      const r2 = (v) => Math.round((v / CM) * 100) / 100 + 0;
      return {
        lidBed: p.lidBed ?? null, tatami: p.tatami ?? null,
        drawn: { x0: r2(b.min.x), x1: r2(b.max.x), y0: r2(b.min.y), y1: r2(b.max.y), z0: r2(b.min.z), z1: r2(b.max.z) },
      };
    },

    // The height (cm) of the sloped ceiling or a 下がり天井 box as drawn over the room point (x, z): a ray straight up
    // from the floor; null where none is drawn (the flat part, or a room without either) (tests).
    debugCeilingAt(x, z) {
      const meshes = [roomRes?.ceiling, roomRes?.dropMesh].filter(Boolean);
      if (!meshes.length) return null;
      const ray = new THREE.Raycaster(new THREE.Vector3(numOf(x) * CM, 0.01, numOf(z) * CM), new THREE.Vector3(0, 1, 0));
      const hits = [];
      for (const c of meshes) {
        c.updateMatrixWorld(true);
        THREE.Mesh.prototype.raycast.call(c, ray, hits);
      }
      return hits.length ? Math.round((Math.min(...hits.map((h) => h.point.y)) / CM) * 1000) / 1000 : null;
    },

    // The height (cm) of the top of wall `wallId` as drawn, `t` cm along it from its start, halfway through its
    // thickness: a ray straight down onto the standing wall; null when it misses (tests).
    debugWallTop(wallId, t) {
      const wl = roomRes?.walls.find((v) => v.name === wallId);
      if (!wl?.line) return null;
      const w = wl.line;
      const x = w.a.x + numOf(t) * w.ux - (WALL_T / 2) * w.nx;
      const z = w.a.z + numOf(t) * w.uz - (WALL_T / 2) * w.nz;
      wl.full.updateMatrixWorld(true);
      const ray = new THREE.Raycaster(new THREE.Vector3(x * CM, 20, z * CM), new THREE.Vector3(0, -1, 0));
      const hits = ray.intersectObject(wl.full, true);
      return hits.length ? Math.round((hits[0].point.y / CM) * 1000) / 1000 : null;
    },

    // A ハンガーラックの形 rack as built (tests, design 2026-11-18 §5; local cm): its look and what its builder records
    // (the A's apex and feet, the 突っ張り poles' pads, the wall bar, the corner rack's arm and rails, the cover's front
    // as it stands now: `open` 0 closed … 1 rolled up, its panel's scale and the roll's radius), the cells and the
    // front (z) and inside depth of each, and `drawn`: the room-cm bounds of all its solid meshes. null for an unknown
    // id or a piece without a look.
    debugHangers(furnitureId) {
      const p = pieces.get(furnitureId);
      const h = p?.hangerLook;
      if (!h) return null;
      p.root.updateMatrixWorld(true);
      const b = new THREE.Box3();
      for (const o of p.solidMeshes) if (shown(o)) b.expandByObject(o, true);
      const r2 = (v) => Math.round(v * 100) / 100 + 0;
      const out = { ...h };
      if (h.cover) {
        const c = h.cover;
        out.cover = { open: r2(c.k), panel: r2(c.panel.scale.y), roll: r2(c.roll.scale.y), hp: r2(c.hp) };
      }
      out.cells = p.cellList.map((cs) => ({ id: cs.id, kind: cs.kind, front: r2(cs.front.z / CM), grouped: !!cs.group }));
      out.drawn = { x0: r2(b.min.x / CM), x1: r2(b.max.x / CM), y0: r2(b.min.y / CM), y1: r2(b.max.y / CM), z0: r2(b.min.z / CM), z1: r2(b.max.z / CM) };
      return out;
    },

    // Room-cm bounds of a compartment's moving part (drawer, door, sliding panel or lid) as drawn (tests).
    debugMoverBox(furnitureId, cellId) {
      const m = pieces.get(furnitureId)?.cells.get(cellId)?.mover;
      if (!m) return null;
      const b = new THREE.Box3().setFromObject(m, true);
      const r2 = (v) => Math.round((v / CM) * 100) / 100 + 0;
      return { x0: r2(b.min.x), x1: r2(b.max.x), y0: r2(b.min.y), y1: r2(b.max.y), z0: r2(b.min.z), z1: r2(b.max.z) };
    },

    // The fronts of a piece (tests, design 2026-11-06 §4.13): its leaf doors (key, cell ids, face, full, hinge, the
    // material keys of the door's meshes and of those that cast no shadow, and `grip`: a point inside the knob, handle or
    // pull in room cm, as the door stands now), its closed panels (id and the centre of the panel's face in room cm) and
    // how many boards are set back behind leaves; null for an unknown id.
    debugFronts(furnitureId) {
      const p = pieces.get(furnitureId);
      if (!p) return null;
      const keys = ['front', 'metal', 'glass', 'mirror', 'pullDark'];
      const keyOf = (o) => keys.find((k) => p.mats.peek(k) === o.material) ?? 'other';
      const r2 = (v) => Math.round(v * 100) / 100 + 0;
      p.root.updateMatrixWorld(true);
      return {
        leaves: (p.leafDoors ?? []).map((d) => {
          const meshes = d.mover.children.filter((o) => o.isMesh && o.userData.part === 'front');
          const g = d.mover.localToWorld(new THREE.Vector3(d.grip[0] * CM, d.grip[1] * CM, d.grip[2] * CM));
          return {
            key: d.key, cells: [...d.cells], face: d.face, full: d.full, hinge: d.hinge,
            mats: [...new Set(meshes.map(keyOf))].sort(),
            noShadow: [...new Set(meshes.filter((o) => !o.castShadow).map(keyOf))].sort(),
            grip: { x: r2(g.x / CM), y: r2(g.y / CM), z: r2(g.z / CM) },
          };
        }),
        closed: (p.closed ?? []).map((c) => {
          const v = p.root.localToWorld(new THREE.Vector3(c.x * CM, c.y * CM, c.z * CM));
          return { id: c.id, center: { x: r2(v.x / CM), y: r2(v.y / CM), z: r2(v.z / CM) } };
        }),
        setBack: p.setBack ?? 0,
      };
    },

    // 第3弾's fronts of a piece as they stand now (tests, design 2026-11-12 §5.2; angles in degrees, points in room cm):
    // its flaps (key, cell ids, tilt, whether it carries a bin, the angle it opens to and stands at, the material keys
    // of its meshes, `grip`: a point inside its handle, `inside`: a point in its bin, just before the bin's back
    // wall), its fold doors (per pair: key, hinge, the angles of its two panels — the second one's against the first —
    // and `grip`: a point inside its knob), its slide front (the gap's and the mover's columns, the travel in all and
    // so far, the back cells, the moving unit's cells, the centre of the opening the back shelf shows through), how
    // many sliding panels have a pane and how many boards stand behind them, and whether its top is the wooden board;
    // null for an unknown id.
    debugVariants(furnitureId) {
      const p = pieces.get(furnitureId);
      if (!p) return null;
      const keys = ['front', 'metal', 'ply', 'glass', 'pullDark'];
      const keyOf = (o) => keys.find((k) => p.mats.peek(k) === o.material) ?? 'other';
      const r2 = (v) => Math.round(v * 100) / 100 + 0;
      const at = (o, g) => {
        const v = o.localToWorld(new THREE.Vector3(g[0] * CM, g[1] * CM, g[2] * CM));
        return { x: r2(v.x / CM), y: r2(v.y / CM), z: r2(v.z / CM) };
      };
      p.root.updateMatrixWorld(true);
      const pane = p.mats.peek('glass');
      const slides = p.cellList.filter((cs) => cs.slide);
      const sf = p.slideFront;
      return {
        flaps: (p.flapDoors ?? []).map((d) => ({
          key: d.key, cells: [...d.cells], tilt: d.tilt, bin: !!d.bin, open: r2(d.amount / DEG), angle: r2(d.mover.rotation.x / DEG),
          mats: [...new Set(d.mover.children.filter((o) => o.isMesh && p.solidMeshes.includes(o)).map(keyOf))].sort(),
          grip: at(d.mover, d.grip),
          inside: d.bin ? at(d.mover, [(d.bin[0] + d.bin[3]) / 2, (d.bin[1] + d.bin[4]) / 2, d.bin[2]]) : null,
        })),
        fold: p.foldDoors ? p.foldDoors.pairs.map((q) => ({
          key: q.key, hinge: q.hinge, angles: [r2(q.a.rotation.y / DEG), r2(q.b.rotation.y / DEG)], grip: at(q.b, q.grip),
        })) : null,
        slide: sf ? {
          gap: sf.sf.gap.col, mover: sf.sf.mover, dx: r2(sf.sf.dx), travel: r2(sf.mover.position.x / CM),
          back: [...sf.sf.back.cells], riding: p.cellList.filter((cs) => cs.mover === sf.mover && !cs.group).map((cs) => cs.id),
          opening: at(sf.win, [(sf.sf.gap.x0 + sf.sf.gap.x1) / 2, 0, sf.sf.zSplit]),
        } : null,
        glass: {
          panels: slides.reduce((n, cs) => n + [cs.slide.back, cs.slide.front].filter((g) => g.children.some((o) => o.material === pane)).length, 0),
          boards: slides.reduce((n, cs) => n + (cs.glassBoards ?? 0), 0),
        },
        woodTop: !!p.woodTop,
      };
    },

    // CSS px bounds of every vertex of a compartment's moving part as drawn (an opened 跳ね上げ deck), and of the area
    // the UI leaves uncovered; `behind` when a vertex is behind the camera (tests).
    debugMoverScreenRect(furnitureId, cellId) {
      const p = pieces.get(furnitureId);
      const m = p?.cells.get(cellId)?.mover;
      if (!m) return null;
      scene.updateMatrixWorld(true);
      camera.updateMatrixWorld();
      const r = canvas.getBoundingClientRect();
      const px = (nx, ny) => [r.left + ((nx + 1) / 2) * r.width, r.top + ((1 - ny) / 2) * r.height];
      const solid = new Set(p.solidMeshes);
      const b = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
      let behind = false;
      m.traverse((o) => {
        const a = solid.has(o) && shown(o) ? o.geometry.attributes.position : null;
        for (let i = 0; i < (a?.count ?? 0); i++) {
          _v.fromBufferAttribute(a, i).applyMatrix4(o.matrixWorld).project(camera);
          if (_v.z < -1 || _v.z > 1) behind = true;
          const [sx, sy] = px(_v.x, _v.y);
          b.left = Math.min(b.left, sx);
          b.right = Math.max(b.right, sx);
          b.top = Math.min(b.top, sy);
          b.bottom = Math.max(b.bottom, sy);
        }
      });
      if (!Number.isFinite(b.left)) return null;
      const v = visibleRect(insetsTarget);
      const [left, top] = px(v.x0, v.y1);
      const [right, bottom] = px(v.x1, v.y0);
      return { mover: b, visible: { left, top, right, bottom }, behind };
    },

    // The half of a slide compartment that is open or opening, seen from its front: 'left' | 'right', or null (tests).
    debugOpenSide(furnitureId, cellId) {
      const cs = pieces.get(furnitureId)?.cells.get(cellId);
      return cs?.slide && cs.target === 1 ? (cs.slide.side > 0 ? 'right' : 'left') : null;
    },

    // How a compartment moves (tests, design 2026-11-06 §4.13): its kind, the cm it travels (a group's current
    // travel), whether its front target stays tappable while open, how many compartments share its mover, and its tub
    // look ('bins' | 'laundry' | null).
    debugMotion(furnitureId, cellId) {
      const cs = pieces.get(furnitureId)?.cells.get(cellId);
      if (!cs) return null;
      const r2 = (v) => Math.round(v * 100) / 100 + 0;
      return { kind: cs.kind, amount: r2(cs.group?.amount ?? cs.amount), reach: r2(cs.reach), keepHit: !!cs.keepHit,
        grouped: cs.group?.cells.length ?? 1, tub: cs.tub ?? null };
    },

    debugInfo() {
      let openCellId = null;
      const p = pieces.get(selection.furnitureId);
      const cs = p?.cells.get(selection.cellId);
      if (mode === 'view' && cs && cs.target === 1) openCellId = cs.id;
      // the room's bounds, and the bounds of all it draws but its soft shadow and the grid (cm)
      let roomBox = null;
      let roomExtent = null;
      if (roomRes) {
        const { W, D } = roomRes;
        roomBox = roomRes.outline ? model.outlineBounds(roomRes.outline) : { x0: -W / 2, x1: W / 2, z0: -D / 2, z1: D / 2 };
        const e = new THREE.Box3();
        roomRes.group.updateMatrixWorld(true);
        for (const o of roomRes.group.children) if (o !== roomRes.blob && o !== roomRes.grid) e.expandByObject(o, true);
        const r6 = (v) => Math.round((v / CM) * 1e6) / 1e6 + 0;
        roomExtent = { x0: r6(e.min.x), x1: r6(e.max.x), z0: r6(e.min.z), z1: r6(e.max.z) };
      }
      return {
        furnitureCount: pieces.size,
        openCellId,
        selectedFurnitureId: selection.furnitureId,
        selectedOverlap: mode === 'edit' && !!pieces.get(editSelectedId)?.overlap,
        mode,
        focusedId,
        preset,
        framed: framed ? framed.kind : null,
        animating: !!(rafId || fly.active || insetAnim || movingCells.size || fadingPieces.size || controlsLive),
        busy: { raf: !!rafId, fly: fly.active, insets: !!insetAnim, cells: movingCells.size, fades: [...fadingPieces].map((x) => x.id), controls: !!controlsLive, grab: grab?.kind ?? null, drag: !!drag },
        renderCount,
        ghosts: pieceList.filter((x) => x.ghost).map((x) => x.id),
        // 'furnitureId/cellId' of the compartments open or opening, of the selection volumes, of the glowing ones;
        // the pieces whose labels show
        openCells: pieceList.flatMap((x) => x.cellList.filter((c) => c.target === 1).map((c) => `${x.id}/${c.id}`)),
        volumes: pieceList.filter((x) => x.volume).map((x) => `${x.id}/${x.volume.userData.cellId}`),
        shownLabels: pieceList.filter(labelShown).map((x) => x.id),
        glowCells: glows.map((g) => `${g.userData.fid}/${g.userData.cellId}`),
        cutWalls: roomRes ? roomRes.walls.filter((w) => w.cut).map((w) => w.name) : [],
        ceilingShown: !!roomRes?.ceiling?.visible,
        walls: roomRes ? roomRes.walls.map((w) => w.name) : [],
        roomBox,
        roomExtent,
        camera: { x: camera.position.x, y: camera.position.y, z: camera.position.z, tx: controls.target.x, ty: controls.target.y, tz: controls.target.z },
        warmed: !!warm?.ready,
        warmMs: warm?.ms ?? null,
        drawCalls: renderer.info.render.calls,
        triangles: renderer.info.render.triangles,
      };
    },

    renderThumbnail,

    dispose() {
      if (disposed) return;
      disposed = true;
      flushThumbs();
      thumbCache.clear();
      if (rafId) cancelAnimationFrame(rafId);
      if (hoverRaf) cancelAnimationFrame(hoverRaf);
      if (grab?.raf) cancelAnimationFrame(grab.raf);
      disposeMark();
      handleGeo.dispose();
      for (const m of [pieceHandleMat, handleRimMat, openMarkMat, openMarkLineMat, ...handleHits.map((h) => h.material)]) m.dispose();
      clearTimeout(resyncTimer);
      clearTimeout(warmTimer);
      if (warm) {
        for (const m of warm.mats) m.dispose();
        for (const g of warm.geos) g.dispose();
      }
      ro?.disconnect();
      globalThis.removeEventListener?.('resize', resize);
      globalThis.removeEventListener?.('keydown', onKeyDown, true);
      rmq?.removeEventListener?.('change', onMotionPref);
      fontSet?.removeEventListener?.('loadingdone', onFonts);
      readout.remove();
      for (const m of handleMats.values()) {
        m.map?.dispose();
        m.dispose();
      }
      preview.geometry.dispose();
      previewMat.dispose();
      canvas.removeEventListener('pointerdown', onPointerDown, true);
      canvas.removeEventListener('pointermove', onPointerMove, true);
      canvas.removeEventListener('pointerup', onPointerUp, true);
      canvas.removeEventListener('pointercancel', onPointerCancel, true);
      canvas.removeEventListener('pointerleave', onPointerLeave);
      canvas.removeEventListener('webglcontextlost', onContextLost);
      canvas.removeEventListener('webglcontextrestored', onContextRestored);
      controls.dispose();
      for (const p of pieceList) disposePiece(p);
      pieces.clear();
      pieceList.length = 0;
      for (const g of glows) g.geometry.dispose();
      glows.length = 0;
      disposeRoom();
      for (const t of Object.values(tex)) t.dispose();
      for (const g of [unitCyl, wireCyl, unitSphere, unitPlane]) g.dispose();
      for (const m of [hitMat, ghostDepthMat, contactMat, glowMat, outlineMat, outlineHiddenMat, footFillMat, footLineMat, gridMinorMat, gridMajorMat]) m.dispose();
      renderer.dispose();
      canvas.remove();
    },
  };

  requestRender();
  return api;
}
