import { observe } from "@statewalker/fsm.process/triggers";

export const Final = observe({ watch: [] }, () => "fin");
