import { observe } from "@statewalker/fsm.process/triggers";

// Nothing to observe: only the state's timer (`after`) ends it.
export const Sleep = observe({ watch: [] }, () => undefined);
