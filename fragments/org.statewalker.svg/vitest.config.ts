import { fragmentConfig } from "@statewalker/devkit.app.node/vitest";

export default fragmentConfig(import.meta.url, { workerd: ["tests/canvas.test.ts"] });
