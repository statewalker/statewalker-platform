// The layers of a map as protomaps-leaflet draws them: what ./layers.ts says to MapLibre, for a browser
// without WebGL.

import {
  type Drawing,
  pictures,
  picturesAt,
  shapesAt,
  shapesNear,
  without,
  ZOOM,
} from "@statewalker/fragment.map-archives/simple";
import {
  CenteredTextSymbolizer,
  CircleSymbolizer,
  type Feature,
  GeomType,
  LineSymbolizer,
  linear,
  PolygonSymbolizer,
} from "protomaps-leaflet";
import type { MapContent } from "../src/api.js";
import type { BoardOptions } from "./boards.js";
import {
  colorOf,
  colorsOf,
  MARK,
  madeColors,
  type Shape,
  saidOf,
  type ToDraw,
  wrongSince,
} from "./layers.js";

type View = ReturnType<typeof shapesAt>;
type Rule = Drawing["paint"][number];

/** A size that grows with the zoom, as a map file counts it. */
const sized = (...stops: [number, number][]) => {
  const size = linear(stops);
  return (z: number) => size(z - ZOOM);
};
const numberIn = ({ props }: Feature, key: string, other: number) =>
  typeof props[key] === "number" ? (props[key] as number) : other;

/** The tiles of each layer, kept as long as it has the same address, but for those that changes made
 * wrong. */
export class Sources {
  #kept = new Map<string, { view: View; address: string; rev: number }>();

  constructor(private readonly context: BoardOptions["context"]) {}

  /** The layers that are seen, each with its tiles. */
  of(all: readonly ToDraw[]): { its: ToDraw; view: View }[] {
    const seen = all.flatMap((its) => {
      const { layer, model } = its;
      if (layer.hidden || !model?.tiles) return [];
      const by = layer.by && !model.made ? `/${encodeURIComponent(layer.by)}` : "";
      const address = `${model.tiles}/{z}/{x}/{y}${by}`;
      const was = this.#kept.get(layer.id);
      let view = was?.address === address ? was.view : undefined;
      const wrong = was && view ? wrongSince(was.rev, model) : [];
      if (!view || wrong === "all") {
        const { from, pictures } = model.made ?? {};
        const deepest = model.deepest ?? (model.made ? 14 : 16);
        view = (pictures ? picturesAt : shapesAt)(this.context, address, { deepest, from });
      } else if (wrong.length)
        view = without(
          view,
          wrong.map((name) => {
            const [z = 0, x = 0, y = 0] = name.split("/").map(Number);
            return { z, x, y };
          }),
        );
      this.#kept.set(layer.id, { view, address, rev: model.rev });
      return [{ its, view }];
    });
    const ids = new Set(seen.map(({ its }) => its.layer.id));
    for (const id of this.#kept.keys()) if (!ids.has(id)) this.#kept.delete(id);
    return seen;
  }
}

/** `base` with the map's layers: over the land and the streets, and under the names. */
export function drawingWith(
  base: Drawing,
  layers: MapContent["layers"],
  seen: ReturnType<Sources["of"]>,
  chosen?: Shape,
): Drawing {
  const sources = new Map(base.sources);
  const paint = [...base.paint];
  const names: Drawing["labels"] = [];
  for (const [i, { its, view }] of seen.entries()) {
    // not the layer's id: a name of a source may have no colon
    const dataSource = `layer${i}`;
    sources.set(dataSource, view);
    const color = colorOf(layers, its.layer.id);
    if (its.model?.made) {
      paint.push(...madeRules(its, dataSource, color));
      continue;
    }
    const { layer } = its;
    const colors = colorsOf(its, color);
    const fill = (_: number, f?: Feature) => colors(f?.props ?? {});
    const opacity = layer.opacity ?? 1;
    const radius = sized([5, 2.5], [14, 6]);
    const thin = linear([
      [6, 0],
      [14, 1],
    ]);
    paint.push(
      {
        ...{ dataSource, dataLayer: "f0" },
        symbolizer: new PolygonSymbolizer({
          fill,
          opacity: (_, f) => 0.5 * opacity * (f ? numberIn(f, "o", 1) : 1),
        }),
      },
      {
        ...{ dataSource, dataLayer: "l0" },
        symbolizer: new LineSymbolizer({
          ...{ color: fill, opacity, lineCap: "round", lineJoin: "round" },
          width: (z, f) => {
            const full = f ? numberIn(f, "w", 2) : 2;
            return 1 + (full - 1) * thin(z - ZOOM);
          },
        }),
      },
      {
        ...{ dataSource, dataLayer: "g0" },
        symbolizer: new CircleSymbolizer({
          ...{ fill, opacity, radius, stroke: "#ffffff" },
          width: sized([8, 0], [12, 1.5]),
        }),
      },
    );
    if (chosen?.layer === layer.id) {
      const filter: Rule["filter"] = (_, { props }) => String(props.id) === chosen.id;
      paint.push(
        {
          ...{ dataSource, dataLayer: "l0", filter },
          symbolizer: new LineSymbolizer({ color: MARK, width: 3 }),
        },
        {
          ...{ dataSource, dataLayer: "g0", filter },
          symbolizer: new CircleSymbolizer({ fill, radius: 8, stroke: MARK, width: 3 }),
        },
      );
    }
    names.push({
      ...{ dataSource, dataLayer: "t0" },
      symbolizer: new CenteredTextSymbolizer({
        ...{ labelProps: ["t"], font: "400 12px sans-serif" },
        ...{ fill: MARK, stroke: "rgba(255,255,255,0.9)", width: 1.5 },
      }),
    });
  }
  // the layers' own names first, as of two in one place the first is written
  return { ...base, sources, paint, labels: [...names, ...base.labels] };
}

function madeRules({ layer, model }: ToDraw, dataSource: string, color: string): Rule[] {
  const made = model?.made;
  if (!made) return [];
  const opacity = layer.opacity ?? 1;
  if (made.pictures) return [pictures(dataSource, opacity)];
  const parts = madeColors(layer, made.layers, color);
  const only =
    (type: GeomType): Rule["filter"] =>
    (_, { geomType }) =>
      geomType === type;
  const rules = (type: GeomType, symbolizer: (color: string) => Rule["symbolizer"]) =>
    parts.map(
      ({ name, color }): Rule => ({
        ...{ dataSource, dataLayer: name, filter: only(type), symbolizer: symbolizer(color) },
      }),
    );
  return [
    ...rules(GeomType.Polygon, (fill) => new PolygonSymbolizer({ fill, opacity: 0.35 * opacity })),
    ...rules(
      GeomType.Line,
      (color) => new LineSymbolizer({ color, opacity, width: sized([4, 1], [14, 2.5]) }),
    ),
    ...rules(
      GeomType.Point,
      (fill) => new CircleSymbolizer({ fill, opacity, radius: sized([5, 1.5], [14, 4]) }),
    ),
  ];
}

/** The shape of a layer at a place, the highest first. */
export function shapeAt(
  seen: ReturnType<Sources["of"]>,
  at: readonly [number, number],
  /** As Leaflet counts it. */
  zoom: number,
): Shape | undefined {
  for (const { its, view } of seen.toReversed()) {
    const { layer, model } = its;
    if (model?.made?.pictures) continue;
    const near = shapesNear(view, at, Math.round(zoom), 8);
    // points lie over lines, and lines over areas
    for (const type of [GeomType.Point, GeomType.Line, GeomType.Polygon]) {
      const found = near.findLast(
        ({ feature, layerName }) =>
          feature.geomType === type && (model?.made || /^[flg]0$/.test(layerName)),
      );
      if (!found) continue;
      const { feature, layerName } = found;
      return model?.made
        ? saidOf(layer.id, layerName, feature.props)
        : { layer: layer.id, id: String(feature.props.id) };
    }
  }
  return undefined;
}
