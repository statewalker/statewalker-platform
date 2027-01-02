// The Sync view's texts, in English: the keys its `ctx.t` translates (its tab's title is its
// type's, `views.sync`).

export const TEXTS: Record<string, string> = {
  self: "This device:",
  offline:
    "This server is not linked to other devices, so no folder can be shared with them from here. The help (F1) says what this takes, and what else you can do.",
  shares: "Shared with peers",
  "shares.none": "Nothing shared yet.",
  joined: "Joined from peers",
  "joined.none": "Nothing joined yet.",
  project: "Folder to share, such as /notes/docs",
  peer: "The other device's id",
  mode: "Mode",
  "mode.read": "pulls only",
  "mode.write": "pulls and pushes",
  "mode.option.read": "Read: the peer pulls only",
  "mode.option.write": "Write: the peer pulls and pushes",
  share: "Share",
  unshare: "Unshare",
  "unshare.title": "Stop sharing {folder}?",
  "unshare.message":
    "{peer} can no longer get its changes. What was copied there stays there. To share it again takes a new link.",
  link: "Share link",
  folder: "Into a new folder, such as /notes/shared",
  join: "Join",
  sync: "Sync",
  leave: "Leave",
  "leave.title": "Leave the shared folder {folder}?",
  "leave.message":
    "The files stay here, and are no longer synchronized. To join again takes its link.",
  "ask.project": "Type the folder to share.",
  "ask.peer": "Type the id of the other device: its view Sync with Another Server shows it.",
  "ask.link": "Paste the link you were given. It starts with httpeers://",
  "ask.folder": "Type the folder to put the files in.",
  synced: "In sync.",
  conflicts: "Conflicts to resolve:",
};
