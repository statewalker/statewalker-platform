// The places of a map as buttons that stand on it, so that the keys and a screen reader reach them as
// any others.

import type { MapContent, Place } from "../src/api.js";
import type { BoardOptions } from "./boards.js";

/** With more places than these, a name is shown where somebody points at it only. */
const NAMED = 40;
const PIN = "#d4543b";

/** The sign of a place, its tip at the element's bottom in the middle. */
export function pin(color = PIN): SVGSVGElement {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 30");
  svg.setAttribute("class", "block h-[30px] w-6 drop-shadow");
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute(
    "d",
    "M12 29C7 21 2.5 16.500 2.500 11a9.500 9.500 0 0 1 19 0C21.500 16.500 17 21 12 29Z",
  );
  path.setAttribute("stroke", "#fff");
  path.setAttribute("stroke-width", "1.5");
  // set as a style: a color of a file is nothing but a color there
  path.style.fill = CSS.supports("color", color) ? color : PIN;
  const dot = document.createElementNS("http://www.w3.org/2000/svg", "circle");
  for (const [key, value] of Object.entries({ cx: 12, cy: 11, r: 3.5, fill: "#fff" }))
    dot.setAttribute(key, String(value));
  svg.append(path, dot);
  return svg;
}

/** A place's element as what draws the map holds it there, its bottom's middle on the place. */
export interface Stand {
  at(at: [number, number]): void;
  movable(movable: boolean): void;
  remove(): void;
}
/** Puts an element on the map. `dragged` is told when a hand begins to move it, and where it left it. */
export type Put = (
  element: HTMLElement,
  at: [number, number],
  dragged: (to?: [number, number]) => void,
) => Stand;

export class Places {
  #stands = new Map<string, { stand: Stand; element: HTMLElement; place: string }>();
  #places: readonly Place[] = [];
  #movable = false;
  #selected: string | undefined;

  constructor(
    private readonly o: Pick<BoardOptions, "still" | "unnamed" | "moved" | "select">,
    private readonly put: Put,
  ) {}

  show(places: MapContent["places"], movable: boolean) {
    this.#places = places;
    this.#movable = movable;
    this.#draw();
  }
  select(id: string | undefined) {
    this.#selected = id;
    this.#draw();
  }
  focus(id: string) {
    this.#stands.get(id)?.element.focus({ preventScroll: true });
  }
  dispose() {
    for (const { stand } of this.#stands.values()) stand.remove();
    this.#stands.clear();
  }

  #draw() {
    const places = this.#places;
    const ids = new Set(places.map((p) => p.id));
    for (const [id, { stand }] of this.#stands)
      if (!ids.has(id)) {
        stand.remove();
        this.#stands.delete(id);
      }
    const named = places.length <= NAMED;
    for (const place of places) {
      const selected = place.id === this.#selected;
      const key = JSON.stringify([place, named, selected, this.#movable]);
      const shown = this.#stands.get(place.id);
      if (shown?.place === key) continue;
      const its = shown ?? this.#new(place);
      this.#fill(its.element, place, named, selected);
      its.stand.movable(this.#movable && !this.o.still);
      its.stand.at(place.at);
      this.#stands.set(place.id, { ...its, place: key });
    }
  }

  #new({ id, at }: Place): { stand: Stand; element: HTMLElement } {
    const { still } = this.o;
    const element = document.createElement(still ? "span" : "button");
    element.dataset.mapPlace = id;
    element.className =
      "group absolute top-0 left-0 rounded-sm outline-none hover:z-10 focus-visible:z-10";
    let dragged = false;
    const stand = this.put(element, at, (to) => {
      dragged = true;
      if (!to) return;
      this.o.moved?.(id, to);
      // the keys are for it, such as those of Undo
      element.focus({ preventScroll: true });
      // the click that ends a drag comes after it
      setTimeout(() => {
        dragged = false;
      });
    });
    if (!still) {
      (element as HTMLButtonElement).type = "button";
      element.addEventListener("click", (e) => {
        e.stopPropagation();
        if (!dragged) this.o.select?.(id);
      });
    }
    return { stand, element };
  }

  #fill(element: HTMLElement, place: Place, named: boolean, selected: boolean) {
    const name = place.name ?? "";
    element.setAttribute("aria-label", name || this.o.unnamed);
    if (!this.o.still) element.setAttribute("aria-pressed", String(selected));
    const label = document.createElement("span");
    label.textContent = name;
    // on white in every look: it stands on a map, whatever the page's colours
    label.className = [
      "pointer-events-none absolute top-full left-1/2 w-max max-w-40 -translate-x-1/2 truncate rounded-sm bg-white/90 px-1 text-black text-xs",
      named || selected ? "" : "hidden group-hover:block group-focus-visible:block",
    ].join(" ");
    const sign = pin(place.color);
    if (selected) sign.classList.add("scale-125", "origin-bottom");
    sign.classList.add(
      "group-focus-visible:outline-2",
      "group-focus-visible:outline-offset-2",
      "group-focus-visible:outline-ring",
      "rounded-sm",
    );
    element.replaceChildren(sign, ...(name ? [label] : []));
  }
}
