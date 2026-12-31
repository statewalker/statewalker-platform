// The page's worker: built as an entry of its own, which its name in engine.ts asks for.
import { servePage } from "../src/engine/page-worker.js";

servePage(self);
