// Addresses `fragment://<fragment>/<path>` in what a page gives to a library that loads by itself, such
// as the style of a map: each is asked of the fragment's routes as the page's member. A library knows
// one way to load such an address for the whole page, so every fragment's page half gives it this one:
//
//   addProtocol("fragment", fragmentAddresses(context)); // MapLibre

import type { ClientContext } from "@statewalker/core.sdk/client";

export const FRAGMENT = "fragment";

/** Loads an address as MapLibre asks for it: `type: "json"` answers the value, any other its bytes. */
export const fragmentAddresses =
  (context: Pick<ClientContext, "request"> | (() => Pick<ClientContext, "request"> | undefined)) =>
  // biome-ignore lint/suspicious/noExplicitAny: JSON, or bytes
  async ({ url, type }: { url: string; type?: string }): Promise<{ data: any }> => {
    const [, fragment = "", path = ""] = /^fragment:\/\/([^/]+)\/(.*)$/.exec(url) ?? [];
    const page = typeof context === "function" ? context() : context;
    const response = await page?.request?.(fragment, path);
    if (!response?.ok) {
      await response?.body?.cancel();
      // a plain error with its status: it has to reach a library's Worker as it is
      throw Object.assign(new Error(`${response?.status ?? "No answer"}: ${url}`), {
        status: response?.status ?? 0,
      });
    }
    return { data: type === "json" ? await response.json() : await response.arrayBuffer() };
  };
