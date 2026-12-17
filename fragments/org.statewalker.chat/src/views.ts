// The chat's two view types: a member's Sessions view and a session's view (its member in
// `params.user`, the session in `params.session`): a view reads as the member it was opened for,
// an action acts as its caller (whose own sessions the commands work on). Each is one component of the client half, which draws the
// object's whole data model; its actions run the chat's commands, and a failure shows as `status`.

import { viewType } from "@statewalker/core.kernel";
import {
  CHAT_SESSION,
  CHAT_SESSIONS,
  DeleteSession,
  NewSession,
  OpenSession,
  RenameSession,
  SESSION_TYPE,
  SESSIONS_TYPE,
  SendMessage,
} from "./api.js";
import { textsOf } from "./commands.js";
import type { Link } from "./server.js";

const failure = (e: unknown) => String((e as Error)?.message ?? e);

export const views = (f: Link) => [
  viewType({
    type: SESSIONS_TYPE,
    data: ["title", "sessions", "labels", "status"],
    async load(object, { workspace }) {
      const t = await textsOf(workspace);
      object.data.title = t("sessions.title", "Chats");
      const user = String((object.params as { user?: string })?.user ?? "");
      object.data.sessions = (await f.server.list(user)).map((s) => ({
        ...s,
        title: s.title || t("session.untitled", "New chat"),
      }));
      object.data.labels = {
        new: t("sessions.new", "New chat"),
        empty: t("sessions.empty", "No chats yet"),
        rename: t("sessions.rename", "Rename"),
        delete: t("sessions.delete", "Delete"),
        save: t("sessions.save", "Save"),
        cancel: t("sessions.cancel", "Cancel"),
      };
      object.data.status ??= "";
    },
    components: () => [{ id: "root", component: CHAT_SESSIONS }],
    actions: {
      async new({ object, scope }) {
        try {
          await scope.runtime.run(NewSession, {});
          object.data.status = "";
        } catch (e) {
          object.data.status = failure(e);
        }
      },
      async open({ object, input, scope }) {
        try {
          await scope.runtime.run(OpenSession, { id: String(input.id) });
        } catch (e) {
          object.data.status = failure(e);
        }
      },
      async rename({ object, input, scope }) {
        try {
          await scope.runtime.run(RenameSession, {
            id: String(input.id),
            title: String(input.title ?? ""),
          });
          object.data.status = "";
        } catch (e) {
          object.data.status = failure(e);
        }
      },
      async delete({ object, input, scope }) {
        try {
          await scope.runtime.run(DeleteSession, { id: String(input.id) });
          object.data.status = "";
        } catch (e) {
          object.data.status = failure(e);
        }
      },
    },
  }),
  viewType({
    type: SESSION_TYPE,
    data: ["title", "session", "events", "labels", "status", "busy"],
    async load(object, { workspace }) {
      const t = await textsOf(workspace);
      const params = object.params as { user?: string; session?: string };
      const user = String(params?.user ?? "");
      const id = String(params?.session ?? "");
      const session = await f.server.get(user, id);
      object.data.session = id;
      object.data.title = session.title || t("session.untitled", "New chat");
      object.data.events = await f.server.events(user, id);
      object.data.labels = {
        placeholder: t("session.placeholder", "Ask anything"),
        send: t("session.send", "Send"),
        empty: t("session.empty", "Start the conversation"),
        thinking: t("session.thinking", "Thinking…"),
        you: t("session.you", "You"),
        agent: t("session.agent", "Agent"),
        tool: t("session.tool", "Tool"),
      };
      object.data.status ??= "";
      object.data.busy ??= false;
    },
    components: () => [{ id: "root", component: CHAT_SESSION }],
    actions: {
      async send({ object, input, scope }) {
        const id = String(object.data.session ?? "");
        object.data.busy = true;
        try {
          await scope.runtime.run(SendMessage, { id, text: String(input.text ?? "") });
          object.data.status = "";
        } catch (e) {
          object.data.status = failure(e);
        } finally {
          object.data.busy = false;
        }
      },
    },
  }),
];
