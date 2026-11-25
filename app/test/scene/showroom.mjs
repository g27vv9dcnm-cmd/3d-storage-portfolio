// A second test room that exercises what the sample room does not: hinged doors (double and single), a cabinet
// mixing doors / drawers / an open shelf, dark and grey non-wood finishes, a tatami floor and odd rotations.
const T = 1793368800000;
const row = (h, cells) => ({ h, cells: cells.map(([id, kind, w = 1, label]) => ({ id, kind, w, ...(label ? { label } : {}) })) });

const furniture = {
  'w-wardrobe': {
    name: 'クローゼット', type: 'wardrobe', x: -150, z: -121, rotation: 0, width: 90, depth: 58, height: 180, color: '#d9c3a0',
    layout: { rows: [row(5, [['wd1', 'door'], ['wd2', 'door']]), row(1, [['wd3', 'drawer']])] },
  },
  'w-cabinet': {
    name: 'キャビネット', type: 'cabinet', x: -40, z: -130, rotation: 0, width: 80, depth: 40, height: 90, color: '#3e4249',
    layout: { rows: [row(1.5, [['cb-d1', 'door'], ['cb-d2', 'door']]), row(0.7, [['cb-k1', 'drawer'], ['cb-k2', 'drawer']]), row(1, [['cb-s1', 'shelf']])] },
  },
  'w-shelf': {
    name: '白い本棚', type: 'bookshelf', x: 60, z: -135, rotation: 0, width: 80, depth: 30, height: 180, color: '#f2f1ec',
    layout: { rows: [1, 1, 1, 1, 1].map((h, i) => row(h, [[`ws${i + 1}`, 'shelf']])) },
  },
  'w-chest': {
    name: 'ウォルナットのタンス', type: 'chest', x: 187.5, z: -40, rotation: 270, width: 90, depth: 45, height: 110, color: '#5b4033',
    layout: { rows: [row(0.75, [['wc1', 'drawer'], ['wc2', 'drawer'], ['wc3', 'drawer']]), row(1, [['wc4', 'drawer']]), row(1, [['wc5', 'drawer']])] },
  },
  'w-custom': {
    name: 'グレーの収納', type: 'custom', x: -190, z: 40, rotation: 90, width: 60, depth: 40, height: 90, color: '#a3a7ad',
    layout: { rows: [row(1, [['gc1', 'door']]), row(1, [['gc2', 'shelf'], ['gc3', 'shelf']])] },
  },
  'w-tv': {
    name: 'テレビ台', type: 'cabinet', x: 30, z: 128, rotation: 180, width: 150, depth: 40, height: 45, color: '#b98a5e',
    layout: { rows: [row(1, [['tv1', 'drawer'], ['tv2', 'shelf', 1.5], ['tv3', 'slide', 1.5]])] },
  },
};

const items = {
  'si-1': { furnitureId: 'w-cabinet', cellId: 'cb-d2', name: '工具セット' },
  'si-2': { furnitureId: 'w-wardrobe', cellId: 'wd1', name: '冬物コート' },
  'si-3': { furnitureId: 'w-tv', cellId: 'tv3', name: 'ゲームのコントローラー' },
};

export const SHOWROOM = {
  rooms: {
    'show-room': { name: 'テストの和室', width: 420, depth: 300, height: 240, floor: 'tatami', wall: '#efe9dc', order: 0, createdAt: T, updatedAt: T },
  },
  furniture: Object.fromEntries(Object.entries(furniture).map(([id, f]) => [id, { roomId: 'show-room', ...f, createdAt: T, updatedAt: T }])),
  items: Object.fromEntries(Object.entries(items).map(([id, it]) => [id, { roomId: 'show-room', note: '', photo: null, ...it, createdAt: T, updatedAt: T }])),
};
