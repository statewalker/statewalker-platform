import { observe } from "@statewalker/fsm.process/triggers";

export const Prep = observe({ watch: [] }, () => "go");
