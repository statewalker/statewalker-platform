// Toolbar: the WAI-ARIA toolbar pattern (role="toolbar", one tab stop, the arrow keys, Home and End
// between its items: Radix's Toolbar primitive) drawn with the kit's Button, Toggle, ToggleGroup
// and Separator (statewalker-platform#208). A separator that would start or end a line where the
// row wraps is hidden (`data-wrapped`, kept in the layout so the row does not reflow).

import type { VariantProps } from "class-variance-authority";
import { Toolbar as ToolbarPrimitive } from "radix-ui";
import * as React from "react";

import { cn } from "../cn.js";
import { Button, type buttonVariants } from "./button.js";
import { NativeSelect } from "./native-select.js";
import { Separator } from "./separator.js";
import { Toggle, toggleVariants } from "./toggle.js";

type Orientation = "horizontal" | "vertical";

const ToolbarContext = React.createContext<Orientation>("horizontal");

/** Marks each separator of `root` whose neighbours are not on its line (`data-wrapped`). */
function markWrapped(root: HTMLElement) {
  for (const separator of root.querySelectorAll<HTMLElement>("[data-slot=toolbar-separator]")) {
    const own = separator.getBoundingClientRect();
    const onLine = (el: Element | null) => {
      if (!el) return false;
      const r = el.getBoundingClientRect();
      return r.top === own.top || (r.top < own.bottom && own.top < r.bottom);
    };
    const wrapped =
      !onLine(separator.previousElementSibling) || !onLine(separator.nextElementSibling);
    if (wrapped !== separator.hasAttribute("data-wrapped"))
      separator.toggleAttribute("data-wrapped", wrapped);
  }
}

function Toolbar({
  className,
  orientation = "horizontal",
  ref,
  ...props
}: React.ComponentProps<typeof ToolbarPrimitive.Root>) {
  const own = React.useRef<HTMLDivElement>(null);
  React.useImperativeHandle(ref, () => own.current as HTMLDivElement);
  React.useLayoutEffect(() => {
    const root = own.current;
    if (!root || orientation !== "horizontal") return;
    const update = () => markWrapped(root);
    update();
    const resize = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(update);
    resize?.observe(root);
    const changes = new MutationObserver(update);
    changes.observe(root, { childList: true, subtree: true });
    window.addEventListener("resize", update);
    return () => {
      resize?.disconnect();
      changes.disconnect();
      window.removeEventListener("resize", update);
    };
  }, [orientation]);
  return (
    <ToolbarContext.Provider value={orientation}>
      <ToolbarPrimitive.Root
        ref={own}
        data-slot="toolbar"
        orientation={orientation}
        className={cn(
          "flex items-center gap-1",
          orientation === "horizontal" ? "flex-wrap" : "flex-col",
          className,
        )}
        {...props}
      />
    </ToolbarContext.Provider>
  );
}

/** Items that belong together; separators go between groups. */
function ToolbarGroup({ className, ...props }: React.ComponentProps<"div">) {
  const orientation = React.useContext(ToolbarContext);
  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset is a form's group, not a toolbar's
    <div
      role="group"
      data-slot="toolbar-group"
      className={cn(
        "flex items-center gap-0.5",
        orientation === "vertical" && "flex-col",
        className,
      )}
      {...props}
    />
  );
}

/** The kit's Separator across the toolbar's direction; hidden where the row wraps. */
function ToolbarSeparator({
  className,
  ...props
}: Omit<React.ComponentProps<typeof Separator>, "orientation" | "decorative">) {
  const orientation = React.useContext(ToolbarContext);
  return (
    <Separator
      data-slot="toolbar-separator"
      decorative={false}
      orientation={orientation === "horizontal" ? "vertical" : "horizontal"}
      className={cn(
        orientation === "horizontal" ? "mx-1 h-5 w-px" : "my-1 h-px w-5",
        "data-[wrapped]:invisible",
        className,
      )}
      {...props}
    />
  );
}

/** A Button in the toolbar's roving focus (ghost, small by default). */
function ToolbarButton({
  variant = "ghost",
  size = "sm",
  ...props
}: React.ComponentProps<typeof Button> & VariantProps<typeof buttonVariants>) {
  return (
    <ToolbarPrimitive.Button asChild>
      <Button data-slot="toolbar-button" variant={variant} size={size} {...props} />
    </ToolbarPrimitive.Button>
  );
}

/** A NativeSelect in the toolbar's roving focus: the left and right arrows leave it, the up and
 * down arrows go through its options. */
function ToolbarSelect({ disabled, ...props }: React.ComponentProps<typeof NativeSelect>) {
  return (
    <ToolbarPrimitive.Button asChild disabled={disabled}>
      <NativeSelect disabled={disabled} {...props} />
    </ToolbarPrimitive.Button>
  );
}

/** A Toggle (aria-pressed) in the toolbar's roving focus. */
function ToolbarToggle({ size = "sm", ...props }: React.ComponentProps<typeof Toggle>) {
  return (
    <ToolbarPrimitive.Button asChild>
      <Toggle data-slot="toolbar-toggle" size={size} {...props} />
    </ToolbarPrimitive.Button>
  );
}

const ToolbarToggleGroupContext = React.createContext<VariantProps<typeof toggleVariants>>({});

/** A ToggleGroup whose items take part in the toolbar's roving focus. */
function ToolbarToggleGroup({
  className,
  variant,
  size = "sm",
  children,
  ...props
}: React.ComponentProps<typeof ToolbarPrimitive.ToggleGroup> &
  VariantProps<typeof toggleVariants>) {
  return (
    <ToolbarPrimitive.ToggleGroup
      data-slot="toolbar-toggle-group"
      data-variant={variant}
      data-size={size}
      className={cn("flex w-fit items-center rounded-md", className)}
      {...props}
    >
      <ToolbarToggleGroupContext.Provider value={{ variant, size }}>
        {children}
      </ToolbarToggleGroupContext.Provider>
    </ToolbarPrimitive.ToggleGroup>
  );
}

function ToolbarToggleItem({
  className,
  ...props
}: React.ComponentProps<typeof ToolbarPrimitive.ToggleItem>) {
  const { variant, size } = React.useContext(ToolbarToggleGroupContext);
  return (
    <ToolbarPrimitive.ToggleItem
      data-slot="toolbar-toggle-item"
      className={cn(toggleVariants({ variant, size }), className)}
      {...props}
    />
  );
}

export {
  Toolbar,
  ToolbarButton,
  ToolbarGroup,
  ToolbarSelect,
  ToolbarSeparator,
  ToolbarToggle,
  ToolbarToggleGroup,
  ToolbarToggleItem,
};
