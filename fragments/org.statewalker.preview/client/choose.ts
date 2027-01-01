// Choosing elements of the previewed page: the part of the page's script (`./frame`) that outlines
// what the pointer or the keys are at and tells what is chosen, and what makes a React element
// know the file and the line it is written at. What the page tells is bounded here and read again by
// the studio (`elementTold`): the page could tell anything.

/** The most an element's texts have, in characters. */
export const MOST = { name: 200, html: 300, path: 500, file: 500, places: 4 } as const;

/** An element of the page, as it tells of it. */
export interface ToldElement {
  /** "button". */
  tag: string;
  /** What it says, or what names it; "" for nothing. */
  name: string;
  /** Its opening tag. */
  html: string;
  /** A selector that finds it. */
  path: string;
  /** Where it is written, the nearest first: files by their paths in the project. */
  places: { file: string; line?: number }[];
}

/** `value` as an element, with nothing else in it; undefined when it is none. */
export function elementTold(value: unknown): ToldElement | undefined {
  if (!value || typeof value !== "object") return undefined;
  const { tag, name, html, path, places } = value as Record<string, unknown>;
  if (typeof tag !== "string" || !/^[a-z][a-z0-9:._-]{0,60}$/.test(tag)) return undefined;
  const text = (v: unknown, most: number) => (typeof v === "string" ? v.slice(0, most) : "");
  return {
    tag,
    name: text(name, MOST.name),
    html: text(html, MOST.html),
    path: text(path, MOST.path),
    places: (Array.isArray(places) ? places : []).slice(0, MOST.places).flatMap((place) => {
      const { file, line } = (place ?? {}) as Record<string, unknown>;
      if (typeof file !== "string" || !file || file.length > MOST.file) return [];
      return [
        { file, ...(Number.isInteger(line) && Number(line) > 0 ? { line: Number(line) } : {}) },
      ];
    }),
  };
}

/** What the modules tell the page's script each element's place by. */
const DRAWN = "__statewalkerDrawn";
const IMPORT =
  /import\s*\{([^{}]*\bjsxDEV\b[^{}]*)\}\s*from\s*("[^"\n]*jsx-dev-runtime[^"\n]*"|'[^'\n]*jsx-dev-runtime[^'\n]*')\s*;?/g;

/** A module of the output whose React elements tell where they are written: the compiler hands
 * `jsxDEV` the file and the line, which React 19 drops. No line of it moves. */
export function withDrawn(code: string): string {
  if (!code.includes("jsx-dev-runtime")) return code;
  let n = 0;
  return code.replace(IMPORT, (whole, names: string, from: string) => {
    if (whole.includes("\n")) return whole;
    const made: string[] = [];
    const taken = names.split(",").map((name) => {
      const [, as = "jsxDEV"] = /^\s*jsxDEV(?:\s+as\s+([\w$]+))?\s*$/.exec(name) ?? [];
      if (!/^\s*jsxDEV\b/.test(name)) return name;
      const own = `__own${n++}_${as}`;
      // a function, there before the module runs: another that imports it may draw first
      made.push(
        `function ${as}(t,p,k,s,f,o){const e=${own}(t,p,k,s,f,o);globalThis.${DRAWN}?.(e,f);return e}`,
      );
      return ` jsxDEV as ${own}`;
    });
    return `import {${taken.join(",")}} from ${from};${made.join("")}`;
  });
}

/** Of the page's script (`tell`: tells the studio): `choose(on)`, asked by the studio. */
export const chooserScript = `
  // ---- choosing elements
  const drawn = new WeakMap();
  // told by the modules themselves (withDrawn)
  globalThis.${DRAWN} = (element, from) => {
    if (element && element.props && from && from.fileName) drawn.set(element.props, from);
  };
  const cut = (value, most) => String(value || "").replace(/\\s+/g, " ").trim().slice(0, most);
  const reactOf = (element, kind) => {
    for (const key in element) if (key.startsWith("__react" + kind + "$")) return element[key];
    return undefined;
  };
  // where it is written: what drew it, then what drew that
  const placesOf = (element) => {
    const places = [];
    const add = (file, line) => {
      if (file && places.length < ${MOST.places} && !places.some((p) => p.file === file && p.line === line))
        places.push(line > 0 ? { file, line } : { file });
    };
    for (let at = element; at; at = at.parentElement) {
      const from = drawn.get(reactOf(at, "Props"));
      if (!from) continue;
      add(from.fileName, from.lineNumber);
      for (let fiber = (reactOf(at, "Fiber") || {}).return; fiber; fiber = fiber.return) {
        // what uses the component it is in; an element around it says nothing more of it
        const by = typeof fiber.type === "string" ? undefined : drawn.get(fiber.memoizedProps);
        if (by) add(by.fileName, by.lineNumber);
      }
      break;
    }
    const file = element.closest("[data-source-file]");
    if (file) {
      const line = element.closest("[data-source-line]");
      add(file.dataset.sourceFile, line && file.contains(line) ? Number(line.dataset.sourceLine) : undefined);
    }
    return places;
  };
  const pathOf = (element) => {
    const parts = [];
    for (let at = element; at && at !== document.documentElement; at = at.parentElement) {
      if (at.id && document.querySelectorAll("#" + CSS.escape(at.id)).length === 1) {
        parts.unshift("#" + CSS.escape(at.id));
        break;
      }
      const same = at.parentElement ? [...at.parentElement.children].filter((e) => e.localName === at.localName) : [];
      parts.unshift(at.localName + (same.length > 1 ? ":nth-of-type(" + (same.indexOf(at) + 1) + ")" : ""));
    }
    return parts.join(" > ").slice(-${MOST.path});
  };
  const nameOf = (element) =>
    cut(element.getAttribute("aria-label") || element.innerText || element.getAttribute("alt") || element.getAttribute("placeholder") || element.getAttribute("title") || element.textContent, ${MOST.name});
  const told = (element) => ({
    tag: element.localName,
    name: nameOf(element),
    html: cut(element.cloneNode(false).outerHTML.replace(/<\\/[^<>]*>$/, ""), ${MOST.html}),
    path: pathOf(element),
    places: placesOf(element),
  });

  let layer, box, at;
  const seen = (element) => {
    const r = element.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && getComputedStyle(element).visibility !== "hidden";
  };
  const outline = () => {
    if (!box) return;
    const r = at && at.isConnected ? at.getBoundingClientRect() : undefined;
    box.style.display = r ? "block" : "none";
    if (r) Object.assign(box.style, { left: r.left + "px", top: r.top + "px", width: r.width + "px", height: r.height + "px" });
  };
  const move = (element, say) => {
    if (!element || element === at) return;
    at = element;
    outline();
    if (say) {
      at.scrollIntoView({ block: "nearest", inline: "nearest" });
      outline();
      tell({ kind: "at", element: told(at) });
    }
  };
  const under = (e) =>
    document.elementsFromPoint(e.clientX, e.clientY).find((found) => found !== layer && found !== document.documentElement);
  const chosen = () => {
    if (at && at.isConnected) tell({ kind: "chosen", element: told(at) });
  };
  // the next one in the page's order that is seen, forwards or back
  const step = (by) => {
    const all = [...document.body.querySelectorAll("*")].filter((e) => e !== layer && seen(e));
    const i = all.indexOf(at);
    return all[i < 0 ? 0 : (i + by + all.length) % all.length];
  };
  const KEYS = {
    ArrowDown: () => move(step(1), true),
    ArrowUp: () => move(step(-1), true),
    ArrowLeft: () => at && at.parentElement !== document.documentElement && move(at.parentElement, true),
    ArrowRight: () => at && move([...at.children].find(seen), true),
    Enter: chosen,
    " ": chosen,
    Escape: () => {
      choose(false);
      tell({ kind: "unchoosing" });
    },
  };
  // the page hears none of it
  const mine = (e) => {
    if (!layer) return;
    if (e.type === "keydown" && e.key === "Tab") return;
    e.stopImmediatePropagation();
    // scrolling goes on, and a tap is a click only when its touch is not prevented
    if (e.type === "wheel" || e.type.startsWith("touch")) return;
    e.preventDefault();
    if (e.type === "pointermove" || e.type === "pointerdown") move(under(e));
    if (e.type === "click") {
      move(under(e));
      chosen();
    }
    if (e.type === "keydown" && !e.ctrlKey && !e.metaKey && !e.altKey && Object.hasOwn(KEYS, e.key)) KEYS[e.key]();
  };
  for (const type of ["pointermove", "pointerdown", "pointerup", "pointerover", "pointerout", "mousedown", "mouseup", "mousemove", "mouseover", "mouseout", "click", "dblclick", "auxclick", "contextmenu", "touchstart", "touchend", "touchmove", "wheel", "keydown", "keypress", "keyup"])
    addEventListener(type, mine, { capture: true, passive: type === "wheel" || type.startsWith("touch") });
  addEventListener("scroll", outline, true);
  addEventListener("resize", outline);
  const choose = (on) => {
    if (on === !!layer) return;
    if (!on) {
      layer.remove();
      layer = box = at = undefined;
      return;
    }
    // over all of the page, so that nothing in it is pressed; a dialog lets nothing out of it be
    layer = document.createElement("div");
    layer.setAttribute("aria-hidden", "true");
    layer.style.cssText = "all:initial;position:fixed;inset:0;z-index:2147483647;cursor:crosshair;";
    box = document.createElement("div");
    box.style.cssText = "position:fixed;display:none;box-sizing:border-box;pointer-events:none;border:2px solid #2563eb;background:rgb(37 99 235 / .12);border-radius:2px;";
    layer.attachShadow({ mode: "closed" }).append(box);
    let inside;
    try {
      inside = [...document.querySelectorAll("dialog:modal")].at(-1);
    } catch {}
    (inside || document.documentElement).append(layer);
    focus();
  };
`;
