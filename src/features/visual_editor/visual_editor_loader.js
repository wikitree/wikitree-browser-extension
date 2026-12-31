let visualEditorPromise = null;

function loadVisualEditor() {
  if (!visualEditorPromise) {
    visualEditorPromise = import(
      /* webpackChunkName: "visual-editor" */
      "./visual_editor"
    ).catch((error) => {
      visualEditorPromise = null;
      throw error;
    });
  }
  return visualEditorPromise;
}

export async function openVisualEditor() {
  const module = await loadVisualEditor();
  return module.openVisualEditor();
}
