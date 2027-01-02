// A map file drawn in an element, by what this browser draws with: ./board with WebGL, ./simple-board
// without. Both do the same for the editor and for a note.

import type { ClientContext } from "@statewalker/core.sdk/client";
import type { GeoBox } from "@statewalker/fragment.geo-layers/api";
import type { Drawn, Flavor } from "@statewalker/fragment.map-archives/api";
import { drawsSimply, flavorOf } from "@statewalker/fragment.map-archives/look";
import type { MapContent, Place } from "../src/api.js";
import type { Shape, ToDraw } from "./layers.js";

export interface Camera {
  center: [number, number];
  zoom: number;
  /** Of a map in 3D, in degrees: its tilt, and what is ahead. */
  pitch?: number;
  bearing?: number;
}

export interface BoardOptions {
  context: Pick<ClientContext, "request">;
  container: HTMLElement;
  drawn: Drawn;
  map: MapContent;
  layers: readonly ToDraw[];
  camera?: Camera;
  /** A picture is made of it: nothing in it is to be taken hold of. */
  still?: boolean;
  /** What a place without a name is called. */
  unnamed: string;
  /** It looks elsewhere now. */
  looked?(): void;
  select?(id: string | undefined): void;
  moved?(id: string, at: [number, number]): void;
  /** Somebody pressed on the map itself, at a place, and maybe on a shape of a layer there. */
  pressed?(at: [number, number], shape?: Shape): void;
}

export interface Board {
  readonly camera: Camera;
  show(map: MapContent, drawn: Drawn, layers: readonly ToDraw[], movable: boolean): void;
  /** Marks a shape of a layer. */
  choose(shape: Shape | undefined): void;
  /** Marks a place. */
  select(id: string | undefined): void;
  /** Gives the keys to a place, or to the map. */
  focus(id?: string): void;
  /** What the map is called, for who does not see it. */
  name(label: string): void;
  /** The hand that moves the map, or the one that puts a place. */
  hand(placing: boolean): void;
  /** Where a place is in the element, in pixels. */
  at(at: [number, number]): { x: number; y: number };
  look(camera: Camera, soon?: boolean): void;
  zoom(by: number): void;
  /** All places and what lies in `boxes`, or the map as it opens when there is nothing. */
  all(boxes?: readonly GeoBox[], places?: readonly Place[]): void;
  /** What is seen without the places, as the address of a picture, once all is there or after so many
   * ms. */
  picture(patience: number): Promise<string>;
  resize(): void;
  dispose(): void;
}

/** Throws where this browser can not draw at all. */
export async function boardIn(o: BoardOptions): Promise<Board> {
  if (drawsSimply()) return new (await import("./simple-board.js")).SimpleBoard(o);
  return (await import("./board.js")).GlBoard.in(o);
}

export const flavorIn = (look: MapContent["look"]): Flavor => (look === "auto" ? flavorOf() : look);
/** To a tenth of a meter. */
export const rounded = (v: number) => Math.round(v * 1e6) / 1e6;
/** What holds all of these, if there are any. */
export function boxOf(boxes: readonly GeoBox[], places: readonly Place[]): GeoBox | undefined {
  const all = [...boxes, ...places.map(({ at: [x, y] }): GeoBox => [x, y, x, y])];
  if (!all.length) return undefined;
  const edge = (i: number) => all.map((box) => box[i] as number);
  return [
    ...([Math.min(...edge(0)), Math.min(...edge(1))] as const),
    ...([Math.max(...edge(2)), Math.max(...edge(3))] as const),
  ];
}
/** How near to the edges that is, in pixels, and how close it comes at most. */
export const FIT = { padding: 70, maxZoom: 15 };
