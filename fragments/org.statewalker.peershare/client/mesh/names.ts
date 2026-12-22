// The names the Sharer gives its Guests. An Invite is made for somebody; whoever redeems it carries
// that name in the Guests list. The hub keeps members by peer id and does not say which Invite each
// one came with, so the name is moved from the Invite to the peer as it is redeemed. The names stay
// in this browser, next to the hub's members: neither the Guest nor the link carries them.

import type { KeyValueStorage } from "@statewalker/httpeers-hub";

const KEY = "peershare-guest-names";

interface Kept {
  /** Invites not redeemed yet, by invitation id. */
  invites: Record<string, { name: string; expiresAt: number }>;
  /** Members, by peer id. */
  guests: Record<string, string>;
  /** When each member joined, by peer id: the hub stamps its members anew each time it starts. */
  joined: Record<string, number>;
}

export class GuestNames {
  private constructor(
    private readonly storage: KeyValueStorage,
    private readonly kept: Kept,
  ) {}

  static async load(storage: KeyValueStorage): Promise<GuestNames> {
    let kept: Partial<Kept> = {};
    try {
      kept = JSON.parse((await storage.get(KEY)) ?? "{}");
    } catch {
      // unreadable names are lost names: the Guests are still members, shown by their id
    }
    return new GuestNames(storage, {
      invites: kept.invites ?? {},
      guests: kept.guests ?? {},
      joined: kept.joined ?? {},
    });
  }

  of(peerId: string): string | undefined {
    return this.kept.guests[peerId];
  }

  /** When this member joined; unknown for one who did before the times were kept. */
  joinedAt(peerId: string): number | undefined {
    return this.kept.joined[peerId];
  }

  async invited(id: string, name: string, expiresAt: number): Promise<void> {
    const now = Date.now();
    for (const [old, invite] of Object.entries(this.kept.invites))
      if (invite.expiresAt <= now) delete this.kept.invites[old];
    if (name) this.kept.invites[id] = { name, expiresAt };
    await this.save();
  }

  async redeemed(id: string, peerId: string): Promise<void> {
    const invite = this.kept.invites[id];
    // a Guest who comes back with an unnamed Invite is not who the old name says
    if (invite) this.kept.guests[peerId] = invite.name;
    else delete this.kept.guests[peerId];
    this.kept.joined[peerId] = Date.now();
    delete this.kept.invites[id];
    await this.save();
  }

  async forget(peerId: string): Promise<void> {
    delete this.kept.guests[peerId];
    delete this.kept.joined[peerId];
    await this.save();
  }

  private save(): Promise<void> {
    return this.storage.set(KEY, JSON.stringify(this.kept));
  }
}
