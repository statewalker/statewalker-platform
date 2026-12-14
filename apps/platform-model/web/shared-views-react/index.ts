// COPIED from statewalker-shared packages/shared-views-react/src/index.ts at 9dc9573 (NOTES.md §13).
export { BASIC_COMPONENT_TYPES, bindable, type ComponentSchema, viewsCatalog } from "./catalog.ts";
export { basicComponents, createRegistry } from "./components.tsx";
export {
  accepts,
  browserPickFiles,
  type FileFunctions,
  formatSize,
  type OpenedFile,
  type UploadArgs,
  type UploadRequest,
} from "./files.ts";
export {
  type MirrorChange,
  type MirrorOptions,
  type Preview,
  SurfaceMirror,
  type Transfer,
} from "./mirror.ts";
export {
  A2uiNode,
  childNodes,
  Fallback,
  useClientChanges,
  useOutcomes,
  useSignal,
} from "./node.tsx";
export {
  FilePreview,
  PreviewBody,
  type PreviewKind,
  previewKind,
  renderMarkdown,
  Transfers,
} from "./preview.tsx";
export {
  type ComponentEntry,
  type ComponentMap,
  type ComponentProps,
  ComponentRegistry,
  type ComponentRenderer,
} from "./registry.ts";
export {
  type SurfacesOptions,
  useSurfaceMirror,
  ViewsSurface,
  ViewsSurfaces,
  type ViewsSurfacesProps,
} from "./surfaces.tsx";
