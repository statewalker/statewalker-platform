// The translation sidecar of org.statewalker.portable-text: its German, French and Russian texts,
// one <locale>.json each. Nothing else of the fragment imports it.

import { defineSidecar } from "@statewalker/core.sdk";
import { ID } from "../api.js";
import de from "./de.json" with { type: "json" };
import fr from "./fr.json" with { type: "json" };
import ru from "./ru.json" with { type: "json" };

export default defineSidecar({ of: ID, locales: { de, fr, ru } });
