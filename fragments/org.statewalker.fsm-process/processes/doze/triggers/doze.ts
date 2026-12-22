import { observe } from "@statewalker/fsm.process/triggers";

// Nothing to observe: only the states' timers (`after`) move the run.
export const Doze = observe({ watch: [] }, () => undefined);
export const Sleep = observe({ watch: [] }, () => undefined);
