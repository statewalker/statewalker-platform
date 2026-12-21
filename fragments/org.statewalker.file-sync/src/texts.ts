// The Sync view's texts, in English: the keys its `ctx.t` translates (its tab's title is its
// type's, `views.sync`).

export const TEXTS: Record<string, string> = {
  self: "This device:",
  offline: "This device is on no mesh: nothing can be shared or joined.",
  shares: "Shared with peers",
  "shares.none": "Nothing shared yet.",
  joined: "Joined from peers",
  "joined.none": "Nothing joined yet.",
  project: "Folder (resource://…)",
  peer: "Peer id",
  mode: "Mode",
  "mode.read": "pulls only",
  "mode.write": "pulls and pushes",
  "mode.option.read": "Read: the peer pulls only",
  "mode.option.write": "Write: the peer pulls and pushes",
  share: "Share",
  unshare: "Unshare",
  link: "Share link",
  folder: "Into folder (resource://…)",
  join: "Join",
  sync: "Sync",
  leave: "Leave",
  synced: "In sync.",
  conflicts: "Conflicts to resolve:",
};
