// The catalog keys by round, for the unit tests that pin the catalog (design 2026-11-12 §5.1). Not a test file:
// index.js loads only *.test.mjs.

// Version 9's catalog (rounds 0–2), in order: PRESET_KEYS.slice(0, 68) for good.
export const OLD68 = Object.freeze([
  'flatdesk', 'desk', 'desk2', 'studydesk', 'ldesk', 'rackdesk', 'wagondesk', 'deskwagon', 'dresser',
  'bed', 'chestbed', 'slatbed', 'loftbed', 'liftbed', 'miyabed', 'pipebed', 'bunkbed',
  'bookshelf', 'colorbox', 'cubeshelf', 'steelrack', 'hangerrack', 'doorshelf', 'slimshelf', 'glasscase', 'shelfwagon', 'wallshelf',
  'chest', 'wardrobe', 'cabinet', 'wallunit', 'closet', 'lowchest', 'highchest', 'tallchest', 'nightstand', 'storagebench',
  'lidbox', 'basket', 'drawercase', 'clothcase', 'longcase', 'lettercase', 'openbox', 'filebox',
  'custom',
  'cupboard', 'kitchenboard', 'systemkitchen', 'wallcabinet', 'kitchencounter', 'gapwagon', 'binrack', 'pantry',
  'vanity', 'laundryrack', 'sanitarychest', 'laundrywagon', 'toiletrack',
  'shoebox', 'tallshoebox', 'shoerack', 'umbrellastand',
  'tvboard', 'centertable', 'undercounter', 'randoseru', 'toyrack',
]);

// Round 3 (収納のしかたがちがう家具, design 2026-11-12 Appendix A), after `toyrack` in this order.
export const NEW20 = Object.freeze([
  'floorbed', 'lidbed', 'longchestbed', 'tatamibed',
  'plasticchest', 'oshiirechest', 'slidewardrobe', 'foldcloset',
  'slideshelf',
  'doorkitchen', 'slidecupboard', 'flaprange', 'counterboard',
  'vanitydrawer', 'vanityslide',
  'flapshoebox', 'slideshoebox',
  'flaptvboard', 'drawertvboard', 'tatamiunit',
]);

// The 68 older keys of a list of keys, in its order. The search pins of older words compare through it: a round-3
// preset may match an older word, the older presets keep their order among themselves.
export const old68 = (keys) => keys.filter((k) => OLD68.includes(k));

// Version 11's catalog (rounds 0–3): PRESET_KEYS.slice(0, 88) for good.
export const OLD88 = Object.freeze([...OLD68, ...NEW20]);

// ハンガーラックの形 (design 2026-11-18 §1), after `tatamiunit` in this order.
export const NEW5 = Object.freeze(['ahanger', 'tensionhanger', 'wallhanger', 'cornerhanger', 'coverhanger']);

// The 88 older keys of a list of keys, in its order (search pins of round-3 words compare through it).
export const old88 = (keys) => keys.filter((k) => OLD88.includes(k));
