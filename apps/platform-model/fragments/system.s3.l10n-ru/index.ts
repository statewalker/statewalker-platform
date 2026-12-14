// Sidecar of the s3 fragment: its Russian texts (messages.json), shipped apart from it.

import { defineSidecar } from "../../src/model/fragment.ts";
import { ID as S3 } from "../system.s3/api.ts";
import messages from "./messages.json" with { type: "json" };

export default defineSidecar({ of: S3, locale: "ru", messages });
