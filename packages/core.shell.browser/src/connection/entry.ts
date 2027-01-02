// Who a page opens as: the person this browser keeps, or what its address or an unfinished link asks
// first.

import type { deviceLinkIn, inviteIn } from "@statewalker/core.sdk/access/sign-in";
import type { OpenedLink, personAt, SignedIn } from "./person.js";

export interface Entry {
  /** Signed in: nothing is asked. */
  signed?: SignedIn;
  /** The device link to go on with: the address's, or one opened before the page was loaded again. */
  linking?: { name: string; link?: string };
  pending?: OpenedLink;
  /** Who is signed in in this browser meanwhile. */
  current?: SignedIn;
  /** The name whose key the host refused. */
  refused?: string;
  /** Why, when it was not the key: a keeper blocked them. */
  why?: string;
}

export async function entryOf(
  who: Pick<ReturnType<typeof personAt>, "name" | "signIn" | "enroll" | "resumeLink">,
  invited: ReturnType<typeof inviteIn>,
  linking: ReturnType<typeof deviceLinkIn>,
): Promise<Entry> {
  // the same link opened again goes on; a new one takes the place of an unfinished one
  const resumed = invited ? undefined : await who.resumeLink(linking?.link);
  if (resumed?.signed) return { signed: resumed.signed };
  const pending = resumed?.pending;
  const asked = { linking: linking ?? (pending && { name: pending.name }), pending };
  const name = await who.name();
  if (!name) return asked;
  let current: SignedIn;
  try {
    current = await who.signIn();
  } catch (e) {
    // the host refuses this key; anything else (it is away) is not a sign-in's failure
    const { status } = e as { status?: number };
    if (status === 403) return { ...asked, refused: name, why: (e as Error).message };
    if (status !== 401) throw e;
    return { ...asked, refused: name };
  }
  // a link to the name this browser already opens has nothing to add
  if (!invited && !pending && (!linking || linking.name === name)) return { signed: current };
  if (invited?.name === name) {
    // their own link: used up here, so that nobody who finds it can take the name. One that has
    // ended or was used already changes nothing for them.
    await who.enroll(invited).catch(() => {});
    return { signed: current };
  }
  return { ...asked, current };
}
