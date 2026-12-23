// The EmDash fragment's server part (spike, statewalker/statewalker-root#1062): it manages the
// application through what the host gives it (`ctx.application`), and announces what it changed.

import {
  type ApplicationStatus,
  changed,
  defineServer,
  type ServerOf,
} from "@statewalker/core.sdk";
import { type EmDashApi, EmDashChanged } from "./api.js";

const announced = (
  emit: (event: unknown) => void,
  status: ApplicationStatus | undefined,
): ApplicationStatus | null => {
  if (status) emit(changed(EmDashChanged, { state: status.state }));
  return status ?? null;
};

const methods = {
  status: async ({ application }) => (await application?.status()) ?? null,
  start: async ({ application, emit }) => announced(emit, await application?.start()),
  stop: async ({ application, emit }) => announced(emit, await application?.stop()),
  secret: async ({ application, emit }, name: string, value: string) =>
    announced(emit, await application?.secret(name, value || null)),
} satisfies ServerOf<EmDashApi>;

export const server = defineServer(methods);
