// In place of each component of an installed fragment whose client half this page does not run
// (connection/client-half.ts): which fragment, and why.

import { Alert, AlertDescription, AlertTitle, Icon } from "@statewalker/core.ui.view-shadcn";
import type { LoadedHalf } from "../connection/index.js";
import { useT } from "./workbench.js";

type Refusal = Extract<LoadedHalf, { refused: string }>;

/** The component drawn for the fragment `id`'s own ones. */
export function refusedHalf(id: string, { refused, error }: Refusal) {
  const message = String((error as Error)?.message ?? error ?? "");
  return function RefusedHalf() {
    const t = useT();
    return (
      <Alert variant={refused === "failed" ? "destructive" : "default"} className="max-w-xl">
        <Icon name="alert" />
        <AlertTitle>{t("half.title", "This view can't be shown here")}</AlertTitle>
        <AlertDescription>
          {refused === "off"
            ? t(
                "half.off",
                "This application doesn't run the views of installed fragments ({id}).",
                {
                  id,
                },
              )
            : refused === "not-owner"
              ? t(
                  "half.owner",
                  "Only the owner of this workspace can see the views of the installed fragment {id}.",
                  { id },
                )
              : t("half.failed", "The views of {id} did not load: {message}", { id, message })}
        </AlertDescription>
      </Alert>
    );
  };
}
