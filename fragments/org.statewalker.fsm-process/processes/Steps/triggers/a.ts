import { observe } from "@statewalker/fsm.process/triggers";

export const A = observe({ watch: [] }, () => "a");
