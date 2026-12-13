// PROTOTYPE fragment: images. Views only: a fragment may have no server half at all.

import { defineFragment } from "../../src/model/fragment.ts";
import { FileContent } from "../files/api.ts";
import { IMAGE } from "./api.ts";
import { views } from "./views.ts";

export default defineFragment({
  id: IMAGE,
  version: "1.0.0",
  title: "Images",
  requires: [FileContent],
  contributes: () => views(),
});
