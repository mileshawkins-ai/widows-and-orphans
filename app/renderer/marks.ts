/** Marks drawn over the text by the app itself: page breaks, hyphens, layout flags, spelling. */
import type { PluginKey } from "@tiptap/pm/state";
import type { DecorationSet, EditorView } from "@tiptap/pm/view";

/**
 * Show a new set of marks, worked out for the document as it is now. These come at any moment (when
 * the preview is ready, say), also between a move of the caret and the browser's report of it, and
 * the editor would then put the caret back where it was. So it first takes in where the caret is.
 */
export function setMarks(view: EditorView, key: PluginKey<DecorationSet>, set: DecorationSet) {
  if (view.isDestroyed) return;
  const doc = view.state.doc;
  (view as unknown as { domSel?: { onSelectionChange?: () => void } }).domSel?.onSelectionChange?.();
  if (view.state.doc !== doc) return; // Something was typed as well: that draws the marks again.
  view.dispatch(view.state.tr.setMeta(key, set).setMeta("addToHistory", false));
}
