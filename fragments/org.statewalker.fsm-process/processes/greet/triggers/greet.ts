import { observe } from "@statewalker/fsm.process/triggers";

export const Greet = observe({ watch: [] }, () => "done");
