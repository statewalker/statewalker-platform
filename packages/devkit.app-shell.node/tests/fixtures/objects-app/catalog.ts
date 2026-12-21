// The objects test application: its one fragment, on the platform's hosts.
import { type Application, newCatalog } from "@statewalker/core.kernel";
import objects from "./fragment.js";

export const objectsApp: Application = {
  id: "org.example.objects.app",
  version: "0.0.0",
  title: "Objects",
  fragments: [objects.id],
};

export const catalog = newCatalog([objectsApp], [objects]);
