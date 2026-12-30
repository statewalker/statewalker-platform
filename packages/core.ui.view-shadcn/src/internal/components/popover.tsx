// shadcn/ui's Popover (Radix): a box beside what opened it, closed by a click outside or Escape.

import { Popover as PopoverPrimitive } from "radix-ui";
import type { ComponentProps } from "react";
import { cn } from "../cn.js";
import { useFragmentScope } from "../fragment-scope.js";

export function Popover(props: ComponentProps<typeof PopoverPrimitive.Root>) {
  return <PopoverPrimitive.Root data-slot="popover" {...props} />;
}

export function PopoverTrigger(props: ComponentProps<typeof PopoverPrimitive.Trigger>) {
  return <PopoverPrimitive.Trigger data-slot="popover-trigger" {...props} />;
}

export function PopoverContent({
  className,
  align = "center",
  sideOffset = 4,
  ...props
}: ComponentProps<typeof PopoverPrimitive.Content>) {
  const scope = useFragmentScope();
  return (
    <PopoverPrimitive.Portal>
      <PopoverPrimitive.Content
        {...scope}
        data-slot="popover-content"
        align={align}
        sideOffset={sideOffset}
        collisionPadding={4}
        className={cn(
          "z-[1000] w-72 rounded-md border bg-popover p-4 text-popover-foreground shadow-md outline-hidden",
          className,
        )}
        {...props}
      />
    </PopoverPrimitive.Portal>
  );
}
