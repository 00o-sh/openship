// The composer and Tiptap must share the same ProseMirror instances.
export const editorSharedPackages = [
  "prosemirror-model",
  "prosemirror-state",
  "prosemirror-view",
] as const;
