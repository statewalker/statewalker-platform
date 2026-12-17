// Sidecar of the s3 fragment: its Russian texts (messages.json), shipped apart from it.

import { defineSidecar } from "@statewalker/core.kernel";
import { ID as S3 } from "@statewalker/system.s3/api";
import messages from "./messages.json" with { type: "json" };

export default defineSidecar({ of: S3, locale: "ru", messages });
