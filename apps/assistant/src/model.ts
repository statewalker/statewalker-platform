// The model of the assistant's sessions (statewalker-root#272): the provider through the model
// proxy once the user stored its key in the vault (the proxy adds the key; the session never holds
// it), else the fake model. React-free; main.tsx gives it to the boot's agents.
import { type AgentModel, createFakeModel } from "@statewalker/system.agents";
import type { FragmentSecrets } from "@statewalker/system.profile";

/** The fragment whose server half is the model proxy (statewalker-root#272). */
export const MODEL_PROXY_ID = "org.statewalker.model-proxy";
/** The secrets it declares: the provider's key and endpoint, given to its server half alone. */
const MODEL_PROXY_SECRETS = ["MODEL_API_KEY", "MODEL_ENDPOINT"];

/**
 * The model of the assistant's sessions: each step goes to the model proxy while the provider's
 * key and endpoint are set in the vault, else to the fake model. The choice reads only whether
 * they are set, never a value; the proxy model carries no credential (statewalker-root#272).
 */
export function assistantModel(
  secrets: FragmentSecrets,
  proxy: AgentModel | undefined,
): AgentModel {
  const fake = createFakeModel();
  const providerSet = async () => {
    if (!proxy) return false;
    await secrets.settled();
    const entry = secrets.state().fragments.find((f) => f.fragment === MODEL_PROXY_ID);
    return MODEL_PROXY_SECRETS.every(
      (name) => entry?.secrets.find((s) => s.name === name)?.set === true,
    );
  };
  return {
    id: proxy ? "proxy, else fake" : fake.id,
    async next(request) {
      return (proxy && (await providerSet()) ? proxy : fake).next(request);
    },
  };
}
