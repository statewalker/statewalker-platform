// The editor's texts, by key, in English; the sidecar `org.statewalker.svg.l10n` gives the other
// languages under the same keys, after `drawing.`.

export const LABELS = {
  canvas: "Drawing",
  unreadable: "This file is no drawing that can be shown. Open it as text.",
  select: "Select",
  rectangle: "Rectangle",
  ellipse: "Ellipse",
  circle: "Circle",
  line: "Line",
  text: "Text",
  group: "Group",
  image: "Picture",
  shape: "Shape",
  next: "New Shapes",
  words: "Text",
  "font-size": "Text Size",
  fill: "Fill",
  stroke: "Line Color",
  "stroke-width": "Line Width",
  opacity: "Opacity",
  x: "From the Left",
  y: "From the Top",
  width: "Width",
  height: "Height",
  duplicate: "Duplicate",
  raise: "Bring Forward",
  lower: "Send Backward",
  remove: "Delete Shape",
  zoom: "Zoom",
  fit: "Fit",
} as const;

export type Label = keyof typeof LABELS;
