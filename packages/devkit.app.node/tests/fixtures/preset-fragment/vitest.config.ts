import { fragmentConfig } from "../../../src/vitest/index.ts";

export default fragmentConfig(import.meta.url, { workerd: true });
