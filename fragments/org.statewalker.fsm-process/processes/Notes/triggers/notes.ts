import { observe } from "@statewalker/fsm.process/triggers";

export const Draft = observe({ watch: [] }, () => "next");
export const Final = observe({ watch: [] }, () => "done");
