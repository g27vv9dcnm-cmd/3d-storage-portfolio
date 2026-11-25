// Stand-in for js/ui.js in the scene tests (routed over it by test/scene/lib.mjs). It draws no real UI, only
// translucent blocks where the top bar and the sheet / side panel would be, so screenshots show the framing and
// taps on those areas are swallowed like in the app. window.__fakeUI.cover(insets) moves the blocks and reports
// the insets the way the real UI does.
export function createUI(root, { onInsets }) {
  const layer = document.createElement('div');
  layer.style.cssText = 'position:absolute;inset:0;pointer-events:none;z-index:30';
  const block = () => {
    const el = document.createElement('div');
    el.style.cssText = 'position:absolute;pointer-events:auto;background:var(--surface);opacity:.78;'
      + 'box-shadow:0 0 0 1px var(--line);display:none';
    layer.append(el);
    return el;
  };
  const sides = { top: block(), right: block(), bottom: block(), left: block() };
  root.append(layer);
  for (const id of ['topbar', 'panel']) {
    const el = document.getElementById(id);
    if (el) el.style.display = 'none';
  }
  const editorRoot = document.createElement('div');

  function cover(ins = {}) {
    const v = { top: 0, right: 0, bottom: 0, left: 0, ...ins };
    const place = (el, css, size) => {
      el.style.display = size > 0 ? 'block' : 'none';
      Object.assign(el.style, css);
    };
    place(sides.top, { left: '0', right: '0', top: '0', height: `${v.top}px` }, v.top);
    place(sides.bottom, { left: '0', right: '0', bottom: '0', height: `${v.bottom}px`, borderRadius: '16px 16px 0 0' }, v.bottom);
    place(sides.right, { right: '0', top: `${v.top}px`, bottom: `${v.bottom}px`, width: `${v.right}px` }, v.right);
    place(sides.left, { left: '0', top: `${v.top}px`, bottom: `${v.bottom}px`, width: `${v.left}px` }, v.left);
    onInsets?.(v);
  }

  window.__fakeUI = { cover };
  return {
    render() {},
    confirm: async () => false,
    choose: async () => null,
    toast() {},
    getEditorRoot: () => editorRoot,
  };
}
