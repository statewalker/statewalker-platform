// The layers of a map in its style: each is a source of vector tiles and the MapLibre layers that draw
// its areas, lines and points. A color by a property is worked out here from the values that the
// layer's command tells, so that a change of it asks for no more than tiles that say the value.

import type { Values } from "@statewalker/fragment.geo-layers/api";
import type { ExpressionSpecification, LayerSpecification, StyleSpecification } from "maplibre-gl";
import type { Layer, MapContent } from "../src/api.js";
import type { LayerModel } from "../src/views.js";

/** The colors of layers, and of the values of a property: told apart by those who see few colors
 * (Okabe and Ito's, darker where they are lines on a light map). */
export const COLORS = [
  ...["#0072b2", "#d55e00", "#009e73", "#cc79a7", "#e69f00", "#56b4e9", "#8a5fbf", "#7a7f00"],
] as const;
/** From the smallest fifth to the largest. */
export const STEPS = ["#a6cee3", "#6aaed6", "#3787c0", "#105ba4", "#08306b"] as const;
/** What has no value, or one of the rarer ones. */
export const OTHER = "#8a8f98";

export interface ToDraw {
  layer: Layer;
  model: LayerModel | undefined;
  values: Values | undefined;
}

export const isColor = (color: string) => CSS.supports("color", color);
/** The color of a layer without one: by its place among the others. */
export function colorOf(layers: readonly Layer[], id: string): string {
  const index = layers.findIndex((layer) => layer.id === id);
  const own = layers[index]?.color;
  return own && isColor(own) ? own : (COLORS[Math.max(0, index) % COLORS.length] as string);
}

/** What the colors of a property mean, in their order; undefined for values that are not known yet. */
export function legendOf(values: Values): { numbers: boolean; rows: Row[] } {
  const { most, steps, different } = values;
  // few numbers are kinds, many are measures
  if (steps.length > 1 && different > COLORS.length)
    return {
      numbers: true,
      rows: steps.map((from, i) => ({
        from,
        color: STEPS[Math.round((i * (STEPS.length - 1)) / (steps.length - 1))] as string,
      })),
    };
  // in the order of their names, not of how many there are: one edit must not exchange the colors
  const kinds = most
    .slice(0, COLORS.length)
    .sort(({ value: a }, { value: b }) =>
      typeof a === "number" && typeof b === "number" ? a - b : String(a) < String(b) ? -1 : 1,
    );
  return {
    numbers: false,
    rows: [
      ...kinds.map(({ value }, i) => ({ value, color: COLORS[i] as string })),
      ...(different > COLORS.length ? [{ color: OTHER }] : []),
    ],
  };
}
export interface Row {
  color: string;
  /** Exactly this, or from this number on, or what is left. */
  value?: string | number | boolean;
  from?: number;
}

type Expression = ExpressionSpecification;
function paintOf({ layer, values }: ToDraw, base: string): Expression {
  if (!layer.by || !values) return ["coalesce", ["get", "c"], base] as Expression;
  const { numbers, rows } = legendOf(values);
  const v: Expression = ["get", "v"];
  if (numbers) {
    const [first, ...others] = rows;
    return [
      "case",
      ["==", ["typeof", v], "number"],
      ["step", v, first?.color ?? OTHER, ...others.flatMap(({ from, color }) => [from, color])],
      OTHER,
    ] as unknown as Expression;
  }
  const named = rows.flatMap(({ value, color }) =>
    // a tile says yes and no as 1 and 0
    value === undefined ? [] : [String(typeof value === "boolean" ? Number(value) : value), color],
  );
  return named.length
    ? (["match", ["to-string", v], ...named, OTHER] as unknown as Expression)
    : (["literal", OTHER] as unknown as Expression);
}

export const sourceOf = (id: string) => `layer:${id}`;
/** The layer and the shape that a feature of the map is. */
export function shapeOf(feature: { source: string; properties: Record<string, unknown> }) {
  const [, layer] = /^layer:(.*)$/.exec(feature.source) ?? [];
  return layer === undefined ? undefined : { layer, id: String(feature.properties.id) };
}
export interface Shape {
  layer: string;
  id: string;
}

const MARK = "#111827";

/** `base` with the map's layers: over the land and the streets, and under the names. */
export function withLayers(
  base: StyleSpecification,
  layers: MapContent["layers"],
  all: readonly ToDraw[],
  chosen?: Shape,
): StyleSpecification {
  const sources: StyleSpecification["sources"] = { ...base.sources };
  const shapes: LayerSpecification[] = [];
  const names: LayerSpecification[] = [];
  for (const its of all) {
    const { layer, model } = its;
    if (layer.hidden || !model?.tiles) continue;
    const source = sourceOf(layer.id);
    sources[source] = {
      type: "vector",
      tiles: [`${model.tiles}/{z}/{x}/{y}${layer.by ? `/${encodeURIComponent(layer.by)}` : ""}`],
      maxzoom: model.deepest ?? 16,
    };
    const color = paintOf(its, colorOf(layers, layer.id));
    const opacity = layer.opacity ?? 1;
    const seen = (by: number) =>
      ["*", by * opacity, ["coalesce", ["get", "o"], 1]] as unknown as Expression;
    const part = (name: string) => ({ id: `${source}:${name}`, source, "source-layer": name });
    shapes.push(
      {
        ...part("f0"),
        type: "fill",
        paint: { "fill-color": color, "fill-opacity": seen(0.5), "fill-antialias": false },
      },
      {
        ...part("l0"),
        type: "line",
        layout: { "line-join": "round", "line-cap": "round" },
        paint: {
          "line-color": color,
          "line-opacity": opacity,
          "line-width": [
            "interpolate",
            ["linear"],
            ["zoom"],
            ...[6, 1, 14, ["coalesce", ["get", "w"], 2]],
          ] as unknown as Expression,
        },
      },
      {
        ...part("g0"),
        type: "circle",
        paint: {
          "circle-color": color,
          "circle-opacity": opacity,
          "circle-radius": ["interpolate", ["linear"], ["zoom"], 5, 2.5, 14, 6],
          "circle-stroke-color": "#ffffff",
          "circle-stroke-opacity": opacity,
          "circle-stroke-width": ["interpolate", ["linear"], ["zoom"], 8, 0, 12, 1.5],
        },
      },
    );
    if (chosen?.layer === layer.id) {
      const filter = ["==", ["get", "id"], chosen.id] as unknown as Expression;
      shapes.push(
        {
          ...part("l0"),
          id: `${source}:chosen-line`,
          type: "line",
          filter,
          paint: { "line-color": MARK, "line-width": 3 },
        },
        {
          ...part("g0"),
          id: `${source}:chosen-point`,
          type: "circle",
          filter,
          paint: {
            "circle-color": color,
            "circle-radius": 8,
            "circle-stroke-color": MARK,
            "circle-stroke-width": 3,
          },
        },
      );
    }
    // the fonts come with the base maps
    if (base.glyphs)
      names.push({
        ...part("t0"),
        type: "symbol",
        layout: {
          "text-field": ["get", "t"],
          "text-font": ["Noto Sans Regular"],
          "text-size": 12,
          "text-variable-anchor": ["center", "top", "bottom"],
          "text-radial-offset": 0.8,
        },
        paint: {
          "text-color": MARK,
          "text-halo-color": "rgba(255,255,255,0.9)",
          "text-halo-width": 1.5,
        },
      });
  }
  const first = base.layers.findIndex(({ type }) => type === "symbol");
  const at = first < 0 ? base.layers.length : first;
  return {
    ...base,
    sources,
    layers: [...base.layers.slice(0, at), ...shapes, ...base.layers.slice(at), ...names],
  };
}

/** The tiles that are to be asked for anew by who saw the change `seen`: "all", or those the changes
 * since then made wrong. */
export function wrongSince(seen: number, { rev, recent }: LayerModel): "all" | string[] {
  if (rev === seen) return [];
  const since = recent.filter((change) => change.rev > seen);
  // one change after another, or else all of them anew
  if (since[0]?.rev !== seen + 1 || since.at(-1)?.rev !== rev) return "all";
  return [...new Set(since.flatMap(({ tiles }) => tiles))];
}
