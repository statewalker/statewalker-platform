// A fragment for tests/runtime-supervisor.test.ts that requires an adapter nothing provides: its
// install is refused once its code is loaded, and the runtime stays on its previous code.
import { adapterToken, defineFragment } from "@statewalker/core.kernel";

export default defineFragment({
  id: "org.example.needy",
  title: "Needy",
  requires: [adapterToken<{ x(): void }>("org.example.missing/thing")],
});
