// Fronts of round 2 in the front views (design 2026-11-06 §6, §7.5): one door over several cells (a leaf) with its
// face (wood, glass, mirror) and one knob at its handle height, closed 「なし」 cells, the counter band, on a room of all
// 68 presets (the 3D view is a stand-in: these are the page's own drawings). Desktop 1440 × 900: the view mode's front
// view (.elev) of 下駄箱, 背の高い下駄箱, 食器棚, システムキッチン and 吊り戸棚 against model.doorLeaves; every older preset
// without any of it; the minis; the compact locator (no knobs); the editor's 段と仕切り preview and its notes, live
// while a kind changes. Phone 390 × 844: the 下駄箱's leaves and a tap on one of its cells; the knobs of the 下駄箱, the
// 背の高い下駄箱 and the テレビ台 painted under the labels they meet (pixels: knobsOverLabels).
// Screenshots: test/out/fronts68/. Exit code 1 on any failure.
//   node test/e2e/fronts68.mjs            both
//   node test/e2e/fronts68.mjs phone      only the sections whose name contains "phone"
import {
  model, checker, until, settle, shot, act, launchRoom, cleanRun, fid, openPiece, editPiece, layoutNotes, rowKind,
  knobsOverLabels, leafKnobPixels, ELEV, PREVIEW, LOCATOR,
} from './round2-lib.mjs';

const only = process.argv[2] || '';
const { check, failures } = checker();
const OLD = model.PRESET_KEYS.slice(0, 46);
const DIR = 'fronts68';
// the pieces whose fronts have leaves (model.doorLeaves, model.vanityLeaves)
const LEAVES = ['shoebox', 'tallshoebox', 'tvboard', 'sanitarychest', 'vanity', 'cupboard', 'kitchenboard', 'wallcabinet'];
const N = {
  tallDoors: '同じ列で上下に続く扉は、1枚の扉になります。',
  cupboard: '上から続く扉だけの段は、ガラス扉になります。',
  mirrorLeft: '左の列の扉は、表が鏡になります。',
  closed: '「なし」にした区画は、前板でふさがれます。',
};

// What the view mode's front view shows of the leaves, against model.doorLeaves of the stored piece.
const leafInfo = (page, key) => page.evaluate(([sel, id]) => {
  const { getState, model: m } = window.__shimai;
  const f = getState().furniture.find((x) => x.id === id);
  const root = document.querySelector(sel);
  const want = m.doorLeaves(f);
  const box = (n) => {
    const r = n.getBoundingClientRect();
    return [r.left, r.top, r.right, r.bottom];
  };
  const union = (ids) => {
    const rs = ids.map((c) => root.querySelector(`.elev-cell[data-c="${c}"]`)).filter(Boolean).map(box);
    return rs.length ? [Math.min(...rs.map((r) => r[0])), Math.min(...rs.map((r) => r[1])), Math.max(...rs.map((r) => r[2])), Math.max(...rs.map((r) => r[3]))] : null;
  };
  const leaves = [...root.querySelectorAll('.elev-leaf')].map((n, i) => {
    const after = getComputedStyle(n, '::after');
    const u = want[i] ? union(want[i].cells) : null;
    const b = box(n);
    return {
      face: n.dataset.face, side: n.dataset.side ?? null, full: n.hasAttribute('data-full'), ky: n.style.getPropertyValue('--ky'),
      knob: after.content !== 'none' && parseFloat(after.width) > 0 && parseFloat(after.height) > 0,
      union: !!u && b.every((v, k) => Math.abs(v - u[k]) <= 1.5), left: b[0] - root.querySelector('.elev-frame').getBoundingClientRect().left,
    };
  });
  return {
    want: want.map((l) => ({ face: l.face, cells: l.cells, n: l.cells.length })),
    leaves,
    marks: [...root.querySelectorAll('.elev-cell')].map((n) => (n.dataset.leaf ? `${n.dataset.leaf}/${n.dataset.face}` : '-')),
    leafCells: [...root.querySelectorAll('.elev-cell[data-leaf]')].map((n) => ({ tag: n.tagName, c: n.dataset.c })),
    knobs: [...root.querySelectorAll('.elev-cell[data-leaf] .knob')].map((k) => getComputedStyle(k).display),
    hasKnob: root.querySelectorAll('.elev-cell[data-leaf].has-knob').length,
    voids: root.getAttribute('data-voids'),
    frameW: root.querySelector('.elev-frame').getBoundingClientRect().width,
  };
}, [ELEV, fid(key)]);

// A screenshot with 段と仕切り at the top of the editor's panel.
async function layoutShot(page, name) {
  await page.locator('.ed-furnview .ed-layout').evaluate((n) => n.scrollIntoView({ block: 'start' }));
  await shot(page, DIR, name);
}

async function desktop() {
  console.log('\n[desktop] 1440×900, light: a room of the 68 presets');
  const app = await launchRoom({ keys: model.PRESET_KEYS, scene: false });
  const { page } = app;
  try {
    // ---------------------------------------------------------------- 下駄箱: two tall leaves over five rows
    check('下駄箱: its front view', await openPiece(page, 'shoebox'));
    let info = await leafInfo(page, 'shoebox');
    check('下駄箱: 2 wooden leaves, knobs at the right of the left one and the left of the right one',
      JSON.stringify(info.leaves.map((l) => [l.face, l.side])) === JSON.stringify([['wood', 'end'], ['wood', 'start']]), info.leaves);
    check('…as model.doorLeaves (2 leaves of 5 cells)', info.want.length === 2 && info.want.every((l) => l.n === 5 && l.face === 'wood'), info.want);
    check('…10 cells marked per column top, mid ×3, bottom', JSON.stringify(info.marks)
      === JSON.stringify(['top/wood', 'top/wood', ...Array(6).fill('mid/wood'), 'bottom/wood', 'bottom/wood']), info.marks);
    check('…the cells draw no knob of their own', info.knobs.length === 10 && info.knobs.every((d) => d === 'none'), { knobs: info.knobs, hasKnob: info.hasKnob });
    check('…each leaf draws one knob', info.leaves.every((l) => l.knob), info.leaves);
    check('…each leaf covers its cells', info.leaves.every((l) => l.union), info.leaves);
    check('…the cells are still buttons', info.leafCells.length === 10 && info.leafCells.every((c) => c.tag === 'BUTTON'), info.leafCells);
    await shot(page, DIR, 'shoebox-elev');
    // a leaf cell opens its cell screen, where the compact locator fills it with the tape
    const mid = info.leafCells[4].c;
    await page.locator(`${ELEV} .elev-cell[data-c="${mid}"]`).click();
    check('…a click on a cell behind a leaf opens that cell', await until(page, (c) => window.__shimai.getState().selection.cellId === c, mid),
      await page.evaluate(() => window.__shimai.getState().selection));
    const loc = await page.evaluate((c) => {
      const cell = document.querySelector(`.cell-locator .elev.is-compact .elev-cell[data-c="${c}"]`);
      if (!cell) return null;
      const probe = document.createElement('span');
      probe.style.background = 'var(--tape)';
      cell.parentElement.append(probe);
      const tape = getComputedStyle(probe).backgroundColor;
      probe.remove();
      return { selected: cell.classList.contains('is-selected'), leaf: cell.dataset.leaf, bg: getComputedStyle(cell).backgroundColor, tape };
    }, mid);
    check('…the compact locator fills the selected leaf cell with the tape', !!loc && loc.selected && loc.leaf === 'mid' && loc.bg === loc.tape, loc);
    await shot(page, DIR, 'shoebox-cell');
    // the locator draws no knob, as round 1's did not, so none stands out of a narrow piece (review fix 11-06, fronts V3)
    const knobbed = [];
    const outside = [];
    for (const key of LEAVES) {
      const cell = await page.evaluate((id) => {
        const { getState, model: m } = window.__shimai;
        return m.storageCells(getState().furniture.find((x) => x.id === id))[0].id;
      }, fid(key));
      await act(page, 'selectCell', fid(key), cell);
      if (!await until(page, ([sel, c]) => !!document.querySelector(`${sel} .elev-cell.is-selected[data-c="${c}"]`), [LOCATOR, cell])) {
        knobbed.push(`${key}: no locator`);
        continue;
      }
      const px = await leafKnobPixels(page);
      if (px.knobs || px.inside || px.outside) knobbed.push(`${key}: ${JSON.stringify(px)}`);
      if (px.outside) outside.push(`${key}: ${px.outside} px`);
    }
    check('the cell screen\'s locator: no knob pixel outside the piece (サニタリーチェスト, 洗面化粧台, 食器棚 …)', outside.length === 0, outside);
    check('…no knob at all on the 8 pieces with leaves', knobbed.length === 0, knobbed);

    // ---------------------------------------------------------------- 背の高い下駄箱: the left leaf a mirror
    check('背の高い下駄箱: its front view', await openPiece(page, 'tallshoebox'));
    info = await leafInfo(page, 'tallshoebox');
    const mirrors = info.leaves.filter((l) => l.face === 'mirror');
    check('背の高い下駄箱: one mirror leaf, the left one', info.leaves.length === 2 && mirrors.length === 1
      && mirrors[0].left < info.frameW / 2 && info.leaves[1].face === 'wood', info.leaves);
    check('…each leaf covers its 8 cells', info.want.every((l) => l.n === 8) && info.leaves.every((l) => l.union), info);
    await shot(page, DIR, 'tallshoebox-elev');

    // ---------------------------------------------------------------- 食器棚: glass over ①②, wood on ④
    check('食器棚: its front view', await openPiece(page, 'cupboard'));
    info = await leafInfo(page, 'cupboard');
    check('食器棚: 2 glass leaves over rows ①② and 2 wooden ones', JSON.stringify(info.leaves.map((l) => l.face)) === JSON.stringify(['glass', 'glass', 'wood', 'wood'])
      && info.want.slice(0, 2).every((l) => l.n === 2), { leaves: info.leaves, want: info.want });
    check('…④\'s cells are one-cell wooden leaves', JSON.stringify(info.marks.slice(-2)) === JSON.stringify(['one/wood', 'one/wood']), info.marks);
    check('…①② top/bottom glass, ③ plain', JSON.stringify(info.marks.slice(0, 5)) === JSON.stringify(['top/glass', 'top/glass', 'bottom/glass', 'bottom/glass', '-']), info.marks);
    check('…every leaf covers its cells and has its knob', info.leaves.every((l) => l.union && l.knob), info.leaves);
    await shot(page, DIR, 'cupboard-elev');

    // ---------------------------------------------------------------- システムキッチン: closed voids and the counter
    check('システムキッチン: its front view', await openPiece(page, 'systemkitchen'));
    const sk = await page.evaluate((sel) => {
      const root = document.querySelector(sel);
      const drawer = root.querySelector('.elev-cell[data-kind="drawer"]');
      const probe = document.createElement('span');
      probe.style.background = 'var(--surface)';
      root.append(probe);
      const surface = getComputedStyle(probe).backgroundColor;
      probe.remove();
      const voids = [...root.querySelectorAll('.elev-void')];
      return {
        voids: root.getAttribute('data-voids'), n: voids.length, tags: voids.map((v) => v.tagName),
        bgs: voids.map((v) => getComputedStyle(v).backgroundColor), drawer: getComputedStyle(drawer).backgroundColor, surface,
        tops: [...root.querySelectorAll('.elev-top')].map((t) => {
          const r = t.getBoundingClientRect();
          const fr = root.querySelector('.elev-frame').getBoundingClientRect();
          return { left: Math.round(r.left - fr.left), right: Math.round(fr.right - r.right), top: Math.round(r.top - fr.top), h: Math.round(r.height) };
        }),
        leaves: root.querySelectorAll('.elev-leaf').length,
      };
    }, ELEV);
    check('システムキッチン: data-voids="closed"', sk.voids === 'closed', sk);
    check('…its 2 「なし」 are front panels, not buttons', sk.n === 2 && sk.tags.every((t) => t === 'SPAN')
      && sk.bgs.every((b) => b === sk.drawer && b !== sk.surface), sk);
    check('…one counter band along the top, no leaves', sk.tops.length === 1 && sk.tops[0].left === 0 && sk.tops[0].right === 0
      && sk.tops[0].top === 0 && sk.tops[0].h > 0 && sk.leaves === 0, sk.tops);
    await shot(page, DIR, 'systemkitchen-elev');

    // ---------------------------------------------------------------- 吊り戸棚
    check('吊り戸棚: its front view', await openPiece(page, 'wallcabinet'));
    info = await leafInfo(page, 'wallcabinet');
    check('吊り戸棚: 2 wooden leaves of 2 cells, the knob at 0.831', info.leaves.length === 2 && info.leaves.every((l) => l.face === 'wood' && l.ky === '0.831')
      && info.want.every((l) => l.n === 2), info);

    // ---------------------------------------------------------------- the 46 older presets
    const bad = [];
    for (const key of OLD) {
      if (!await openPiece(page, key)) {
        bad.push(`${key}: no front view`);
        continue;
      }
      const o = await page.evaluate((sel) => {
        const root = document.querySelector(sel);
        return { leaf: root.querySelectorAll('.elev-leaf, [data-leaf]').length, voids: root.hasAttribute('data-voids'),
          newShapes: root.querySelectorAll('.elev-bar, .elev-handle').length };
      }, ELEV);
      if (o.leaf || o.voids || o.newShapes) bad.push(`${key}: ${JSON.stringify(o)}`);
    }
    check('the 46 older presets (コレクションケース too): no leaf, no data-leaf, no data-voids', bad.length === 0, bad);

    // ---------------------------------------------------------------- the minis
    await act(page, 'selectFurniture', null);
    await until(page, () => !window.__shimai.getState().selection.furnitureId);
    await settle(page, 200);
    const minis = await page.evaluate((keys) => {
      const card = (k) => document.querySelector(`.fcard[data-id="f-${k}"] .mini`);
      return {
        shoebox: card('shoebox')?.querySelectorAll('.mini-leaf').length ?? null,
        cupboardGlass: card('cupboard')?.querySelectorAll('.mini-leaf[data-face="glass"]').length ?? null,
        kitchen: card('systemkitchen')?.getAttribute('data-voids') ?? null,
        old: keys.filter((k) => card(k)?.querySelector('.mini-leaf, [data-leaf]') || card(k)?.hasAttribute('data-voids')),
      };
    }, OLD);
    check('overview cards: the 下駄箱\'s mini has its 2 leaves, the 食器棚\'s 2 glass ones', minis.shoebox === 2 && minis.cupboardGlass === 2, minis);
    check('…the システムキッチン\'s mini has data-voids="closed", the older ones nothing new', minis.kitchen === 'closed' && minis.old.length === 0, minis);

    // ---------------------------------------------------------------- the editor
    check('edit mode: the 下駄箱', await editPiece(page, 'shoebox'));
    const listMini = await page.evaluate(() => document.querySelectorAll('.ed-frow[data-fid="f-shoebox"] .ed-mini-leaf').length);
    let prev = await page.evaluate((sel) => ({
      leaves: document.querySelectorAll(`${sel} .ed-front-leaf`).length,
      leafCells: document.querySelectorAll(`${sel} .ed-front-cell[data-leaf]`).length,
      pulls: [...document.querySelectorAll(`${sel} .ed-front-cell[data-leaf] > .ed-front-pull`)].map((p) => getComputedStyle(p).display),
    }), PREVIEW);
    check('the 下駄箱\'s 段と仕切り preview: 2 leaves over 10 cells, the cells without pulls', prev.leaves === 2 && prev.leafCells === 10
      && prev.pulls.every((d) => d === 'none'), prev);
    let notes = await layoutNotes(page);
    check('…the note on its tall doors', notes.front === N.tallDoors && notes.look === null, notes);
    await layoutShot(page, 'shoebox-editor');
    // the 3rd row becomes 棚: the doors above and below are leaves of their own, at once
    await rowKind(page, 2).selectOption('shelf');
    check('…its 3rd row becomes 棚', await until(page, (id) => {
      const f = window.__shimai.getState().furniture.find((x) => x.id === id);
      return window.__shimai.model.computeCells(f).filter((c) => c.row === 2).every((c) => c.kind === 'shelf');
    }, fid('shoebox')));
    const four = await until(page, (sel) => document.querySelectorAll(`${sel} .ed-front-leaf`).length === 4, PREVIEW, 1500);
    prev = await page.evaluate((sel) => document.querySelectorAll(`${sel} .ed-front-leaf`).length, PREVIEW);
    check('…the preview shows 4 leaves at once', four, prev);
    const wantFour = await page.evaluate((id) => window.__shimai.model.doorLeaves(window.__shimai.getState().furniture.find((x) => x.id === id)).length, fid('shoebox'));
    check('…as many as model.doorLeaves', prev === wantFour, wantFour);
    await layoutShot(page, 'shoebox-editor-shelf');

    check('edit mode: the 背の高い下駄箱', await editPiece(page, 'tallshoebox'));
    notes = await layoutNotes(page);
    check('…tall doors and the left mirror', notes.front === N.tallDoors + N.mirrorLeft, notes);
    prev = await page.evaluate((sel) => document.querySelectorAll(`${sel} .ed-front-leaf[data-face="mirror"]`).length, PREVIEW);
    check('…one mirror leaf in the preview', prev === 1, prev);

    check('edit mode: the 食器棚', await editPiece(page, 'cupboard'));
    notes = await layoutNotes(page);
    check('…tall doors and the glass top', notes.front === N.tallDoors + N.cupboard, notes);
    prev = await page.evaluate((sel) => ({
      glass: document.querySelectorAll(`${sel} .ed-front-leaf[data-face="glass"]`).length,
      all: document.querySelectorAll(`${sel} .ed-front-leaf`).length,
    }), PREVIEW);
    check('…4 leaves in the preview, 2 of glass', prev.all === 4 && prev.glass === 2, prev);
    await layoutShot(page, 'cupboard-editor');

    check('edit mode: the システムキッチン', await editPiece(page, 'systemkitchen'));
    notes = await layoutNotes(page);
    check('…the note on its closed 「なし」', notes.front === N.closed, notes);
    const skPrev = await page.evaluate((sel) => {
      const root = document.querySelector(sel);
      const v = root.querySelector('.ed-front-cell[data-kind="void"]');
      const d = root.querySelector('.ed-front-cell[data-kind="drawer"]');
      return { voids: root.getAttribute('data-voids'), bg: getComputedStyle(v).backgroundColor, drawer: getComputedStyle(d).backgroundColor,
        outline: getComputedStyle(v).outlineStyle, tops: root.querySelectorAll('.ed-front-top').length };
    }, PREVIEW);
    check('…the preview: data-voids="closed", the 「なし」 a dashed front panel, the counter band', skPrev.voids === 'closed'
      && skPrev.bg === skPrev.drawer && skPrev.outline === 'dashed' && skPrev.tops === 1, skPrev);
    await layoutShot(page, 'systemkitchen-editor');

    const loud = [];
    for (const key of OLD) {
      if (!await editPiece(page, key)) {
        loud.push(`${key}: no editor`);
        continue;
      }
      const n = await layoutNotes(page);
      const p = await page.evaluate((sel) => ({ leaves: document.querySelectorAll(`${sel} .ed-front-leaf, ${sel} [data-leaf]`).length,
        voids: document.querySelector(sel)?.hasAttribute('data-voids') }), PREVIEW);
      if (n.front !== null || n.look !== null || p.leaves || p.voids) loud.push(`${key}: ${JSON.stringify({ ...n, ...p })}`);
    }
    check('the 46 older presets: no note, no leaf, no data-voids in 段と仕切り', loud.length === 0, loud);

    // the minis of the furniture list and of the catalog
    await act(page, 'selectFurniture', null);
    await until(page, () => !document.querySelector('.ed-roomview')?.closest('[hidden]') && !document.querySelector('.ed-roomview')?.hidden);
    const rowMinis = await page.evaluate(() => ({
      tall: document.querySelectorAll('.ed-frow[data-fid="f-tallshoebox"] .ed-mini-leaf').length,
      mirror: document.querySelectorAll('.ed-frow[data-fid="f-tallshoebox"] .ed-mini-leaf[data-face="mirror"]').length,
    }));
    check('the furniture list\'s minis: leaves (the 背の高い下駄箱\'s left one a mirror)', listMini >= 2 && rowMinis.tall === 2 && rowMinis.mirror === 1, { listMini, rowMinis });
    await page.locator('.ed-roomview [data-catalog="entrance"]').click();
    const cat = await until(page, () => !!document.querySelector('.modal-layer:not(.is-closing) .ed-catalog .ed-cat-chip[data-chip="entrance"][aria-pressed="true"]'), null, 10000);
    const catMini = await page.evaluate(() => {
      const card = (k) => document.querySelector(`.modal-layer:not(.is-closing) .ed-catalog .ed-preset[data-preset="${k}"]`);
      return { shoebox: card('shoebox')?.querySelectorAll('.ed-mini-leaf').length ?? null, tall: card('tallshoebox')?.querySelectorAll('.ed-mini-leaf[data-face="mirror"]').length ?? null };
    });
    check('the catalog\'s cards: the 下駄箱\'s 2 leaves, the 背の高い下駄箱\'s mirror', cat && catMini.shoebox === 2 && catMini.tall === 1, catMini);
    await page.keyboard.press('Escape');
    await until(page, () => !document.querySelector('.modal-layer:not(.is-closing) .ed-catalog'));
  } catch (err) {
    check('desktop ran to the end', false, String(err.stack || err));
    await shot(page, DIR, 'desktop-stopped');
  }
  cleanRun(check, app, 'desktop');
  await app.close();
}

async function phone() {
  console.log('\n[phone] 390×844, dark: the 下駄箱, the 背の高い下駄箱, the テレビ台 and the 食器棚');
  const app = await launchRoom({ keys: ['shoebox', 'tallshoebox', 'tvboard', 'cupboard', 'systemkitchen'], scene: false, mobile: true, colorScheme: 'dark' });
  const { page } = app;
  try {
    check('phone: the 下駄箱\'s front view', await openPiece(page, 'shoebox', { mobile: true }));
    const info = await leafInfo(page, 'shoebox');
    check('phone: 2 wooden leaves, each covering its cells with one knob', info.leaves.length === 2
      && info.leaves.every((l) => l.face === 'wood' && l.union && l.knob), info.leaves);
    // the knobs meet 1段目's count and tape, which are painted over them (review fix 11-06, fronts V2)
    let over = await knobsOverLabels(page);
    check('phone: …its knobs meet 1段目\'s labels, and are painted under them', over.knobs === 2 && over.lap > 0 && over.onTop === 0, over);
    await shot(page, DIR, 'phone-shoebox');
    const cell = info.leafCells[0].c;
    await page.locator(`${ELEV} .elev-cell[data-c="${cell}"]`).tap();
    check('phone: a tap on a cell behind a leaf opens it', await until(page, (c) => window.__shimai.getState().selection.cellId === c, cell),
      await page.evaluate(() => window.__shimai.getState().selection));
    // back from it: the cell is ringed (is-recent), the knobs stay under the labels
    check('phone: back at the 下駄箱', await openPiece(page, 'shoebox', { mobile: true }));
    const recent = await page.evaluate((sel) => document.querySelector(`${sel} .elev-cell.is-recent`)?.dataset.c ?? null, ELEV);
    over = await knobsOverLabels(page);
    check('phone: …that cell ringed, the knobs still under the labels', recent === cell && over.lap > 0 && over.onTop === 0, { recent, ...over });
    for (const key of ['tallshoebox', 'tvboard']) {
      check(`phone: the ${model.PRESETS[key].label}'s front view`, await openPiece(page, key, { mobile: true }));
      over = await knobsOverLabels(page);
      check('phone: …its knobs meet tapes and counts, and are painted under them', over.knobs === 2 && over.lap > 0 && over.onTop === 0, over);
      await shot(page, DIR, `phone-${key}-dark`);
    }
    check('phone: the 食器棚\'s front view', await openPiece(page, 'cupboard', { mobile: true }));
    const cb = await leafInfo(page, 'cupboard');
    check('phone: 2 glass and 2 wooden leaves', JSON.stringify(cb.leaves.map((l) => l.face)) === JSON.stringify(['glass', 'glass', 'wood', 'wood']), cb.leaves);
    await shot(page, DIR, 'phone-cupboard-dark');
    check('phone: the システムキッチン\'s front view', await openPiece(page, 'systemkitchen', { mobile: true }));
    await shot(page, DIR, 'phone-systemkitchen-dark');
  } catch (err) {
    check('phone ran to the end', false, String(err.stack || err));
    await shot(page, DIR, 'phone-stopped');
  }
  cleanRun(check, app, 'phone');
  await app.close();
}

const t0 = Date.now();
for (const [name, run] of [['desktop', desktop], ['phone', phone]]) if (!only || name.includes(only)) await run();
console.log(`\n${failures() ? `${failures()} FAILED` : 'all ok'} (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
process.exit(failures() ? 1 : 0);
