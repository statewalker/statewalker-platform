#!/usr/bin/env node
// Makes a one-time link that lets a person sign in to a deployed application:
//
//   AUTH_SECRET_KEY=<the host's key> statewalker-invite <name> <the application's address>
//
// `--recover` lets whoever opens the link use a name that is taken: for a person who lost the browser
// that held their key. They keep what was shared with them; their browsers before open nothing any
// more. `--reassign` gives a taken name to somebody else, without what was shared with it.
// `--keeper` makes them a keeper of the host, who invites others and blocks them (Settings > People);
// a person who has the name already opens the link in their own browser.
// `--days <n>` is how long the link works (seven days by default).
// The key is read from the environment, never from the command line, which other users can see.

import { parseArgs } from "node:util";
import { inviteLink } from "@statewalker/core.sdk/access/sign-in";
import { issueInvite } from "@statewalker/core.sdk/access/tokens";

const USAGE =
  "usage: AUTH_SECRET_KEY=<key> statewalker-invite <name> <address> [--recover | --reassign] [--keeper] [--days <n>]";

try {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      recover: { type: "boolean" },
      reassign: { type: "boolean" },
      keeper: { type: "boolean" },
      days: { type: "string", default: "7" },
    },
  });
  const [name, address] = positionals;
  const secret = process.env.AUTH_SECRET_KEY;
  const days = Number(values.days);
  if (!name || !address || !secret || !(days > 0)) throw new Error(USAGE);
  const invite = issueInvite(secret, name, {
    ttl: days * 86_400_000,
    recover: values.recover ?? false,
    reassign: values.reassign ?? false,
    keeper: values.keeper ?? false,
  });
  console.log(inviteLink(address, name, invite));
} catch (e) {
  console.error(String((e as Error).message));
  process.exitCode = 1;
}
