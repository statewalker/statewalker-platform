// The view: a hook (it needs the page's own React), the page's model and its component library.
import type { ClientRenderer } from "@statewalker/core.sdk/client";
import { useModel } from "@statewalker/core.shell.browser";
import { Button, Popover, PopoverContent, PopoverTrigger } from "@statewalker/core.ui.view-shadcn";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { useState } from "react";

function ShownPanel({ client, surfaceId }: ComponentProps) {
  const [count, setCount] = useState(0);
  const { greeting } = useModel(client, surfaceId) ?? {};
  return (
    <div className="p-[13px] text-muted-foreground" data-testid="box">
      <p>shown v1, {greeting}</p>
      <Popover>
        <PopoverTrigger>Open</PopoverTrigger>
        <PopoverContent>
          <p className="ps-[17px]">Elsewhere in the page</p>
        </PopoverContent>
      </Popover>
      <Button onClick={() => setCount(count + 1)}>Clicked {count}</Button>
    </div>
  );
}

export function activate(renderer: ClientRenderer): void {
  renderer.component?.("ShownPanel", ShownPanel);
}
