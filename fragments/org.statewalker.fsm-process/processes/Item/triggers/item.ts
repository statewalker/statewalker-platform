import { observe } from "@statewalker/fsm.process/triggers";

export const Work = observe({ watch: [] }, () => "done");
