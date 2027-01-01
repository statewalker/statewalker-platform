// The scripts' views show the project their member works in: the server half says which one that is
// (`current`) and which it was when the view was read (`seen`).

import { runOn } from "@statewalker/core.shell.browser";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { useEffect } from "react";

/** Reads the view again, on the project its member turned to elsewhere. */
export function useFollowing(
  client: ComponentProps["client"],
  surfaceId: string,
  { current, seen }: { current?: string | null; seen?: string | null },
): void {
  const behind = !!current && current !== (seen ?? "");
  useEffect(() => {
    if (behind) runOn(client, surfaceId, "show", { follow: true });
  }, [behind, current, client, surfaceId]);
}
