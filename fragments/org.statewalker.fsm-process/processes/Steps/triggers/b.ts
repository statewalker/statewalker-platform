import { observe } from "@statewalker/fsm.process/triggers";

export const B = observe({ watch: [] }, () => "b");
