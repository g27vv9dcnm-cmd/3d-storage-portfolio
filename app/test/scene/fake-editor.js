// Stand-in for js/editor.js in the scene tests: edit mode without the editor panel.
export function createEditor() {
  return { render() {}, destroy() {} };
}
