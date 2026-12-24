// Every test's React trees unmount after it, so no render is left scheduled when the file's jsdom
// closes. Testing Library unmounts by itself only where `afterEach` is a global, and vitest runs
// here without globals: a menu bar left open could run React's work after `window` was gone
// ("window is not defined", statewalker-platform#470's CI).

import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

afterEach(cleanup);

// jsdom has no media queries: a wide page with a mouse
if (typeof window !== "undefined")
  window.matchMedia ??= ((query: string) => ({
    matches: false,
    media: query,
    addEventListener() {},
    removeEventListener() {},
  })) as unknown as typeof matchMedia;
