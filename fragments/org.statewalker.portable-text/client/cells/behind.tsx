// What a piece of code gives, with the code behind it: a live cell's result, a diagram. The code is in
// view while the block is worked in: from a press on what it shows, on its button or on its line,
// until the focus or the pointer goes elsewhere. A pinned one's code stays.

import { Button, Icon } from "@statewalker/core.ui.view-shadcn";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { t } from "../i18n.js";

/** How long after a press the code closes: what is under the pointer moves with it, and a second
 * press would be on something else. */
const AFTER_PRESS = 350;
let pressed = false;
let released = 0;
if (typeof document !== "undefined") {
  const up = () => {
    pressed = false;
    released = Date.now();
  };
  document.addEventListener("pointerdown", () => (pressed = true), true);
  for (const type of ["pointerup", "pointercancel", "dragend"])
    document.addEventListener(type, up, true);
}

/** Runs `close`, at once after a key, and once the pointer has been let go for a moment after a press;
 * returns what calls it off. */
function closing(close: () => void): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const look = () => {
    const left = pressed ? AFTER_PRESS : released + AFTER_PRESS - Date.now();
    if (left > 0) timer = setTimeout(look, left);
    else close();
  };
  look();
  return () => clearTimeout(timer);
}

export function CodeBehind({
  code,
  stays,
  pinned,
  selected,
  opened,
  pin,
  line,
  icon = "code-xml",
  children,
}: {
  code: ReactNode;
  /** The code stays in view. */
  stays: boolean;
  /** Because its block says so. */
  pinned: boolean;
  /** The cursor of the note is on the block. */
  selected: boolean;
  /** Called as the reader opens the code: it may take the keys. */
  opened?: (() => void) | undefined;
  /** Keeps the code in view, or not; absent where that can't be changed. */
  pin?: ((on: boolean) => void) | undefined;
  /** What a line says of the code where there is nothing else to see. */
  line?: string | undefined;
  icon?: string;
  /** What the code gives; it calls `show` as it is pressed. */
  children(show: () => void): ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  // the note's cursor came to it, or left
  useEffect(() => {
    if (!selected && !box.current?.contains(document.activeElement))
      return closing(() => setOpen(false));
    if (selected) setOpen(true);
    return undefined;
  }, [selected]);
  // what is pressed or takes the focus elsewhere closes it
  useEffect(() => {
    if (!open) return;
    const elsewhere = ({ target }: Event) => {
      if (!(target instanceof Element) || box.current?.contains(target)) return;
      // a menu or a list over the page is still about this block
      if (target.closest("[role=menu], .cm-tooltip")) return;
      stop?.();
      stop = closing(() => setOpen(false));
    };
    let stop: (() => void) | undefined;
    const escaped = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented) setOpen(false);
    };
    const own = box.current;
    document.addEventListener("focusin", elsewhere);
    document.addEventListener("pointerdown", elsewhere, true);
    own?.addEventListener("keydown", escaped);
    return () => {
      stop?.();
      document.removeEventListener("focusin", elsewhere);
      document.removeEventListener("pointerdown", elsewhere, true);
      own?.removeEventListener("keydown", escaped);
    };
  }, [open]);
  const shown = stays || open;
  const show = () => {
    setOpen(true);
    opened?.();
  };
  const label = open ? t("cells.hide", {}, "Hide code") : t("cells.show", {}, "Show code");
  const pinning = pinned
    ? t("cells.unpin", {}, "Show the code only while it is edited")
    : t("cells.pin", {}, "Keep the code in view");
  return (
    <div ref={box} className="sw-pt-cell" data-open={shown || undefined}>
      <div className="sw-pt-cell-tools">
        {stays ? null : (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-6 text-muted-foreground"
            aria-label={label}
            aria-expanded={open}
            title={label}
            onClick={() => (open ? setOpen(false) : show())}
          >
            <Icon name="code-xml" className="size-4" />
          </Button>
        )}
        {pin ? (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-6 text-muted-foreground aria-pressed:text-foreground"
            aria-label={pinning}
            aria-pressed={pinned}
            title={pinning}
            onClick={() => pin(!pinned)}
          >
            <Icon name="pin" className="size-4" />
          </Button>
        ) : null}
      </div>
      {children(show)}
      {!shown && line !== undefined ? (
        <button type="button" className="sw-pt-cell-line" onClick={show}>
          <Icon name={icon} className="size-3.5 shrink-0" />
          <span className="truncate">{line || t("cells.show", {}, "Show code")}</span>
        </button>
      ) : null}
      {shown ? code : null}
    </div>
  );
}
