import { fragmentConfig } from "../../packages/devkit.app.node/src/vitest/index.ts";

export default fragmentConfig(import.meta.url, { workerd: true });
