// The chat's two view types: a member's Sessions view and a session's view (its member in
// `params.user`, the session in `params.session`): a view reads as the member it was opened for,
// an action acts as its caller (whose own sessions the commands work on). Each is one component of the client half, which draws the
// object's whole data model; its actions run the chat's commands, and a failure shows as `status`.
// A turn streams into the session's view while it runs: `busy`, and `current`, the turn's events
// so far (the agent's text growing), written whole about every 100 ms; `events` is written once,
// when the turn ends (statewalker/statewalker-root#908).

import { viewType } from "@statewalker/core.kernel";
import { TurnStreams, throttled } from "@statewalker/fragment.assistant/api";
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

/** The turns streamed so far: each its own key of the assistant's `TurnStreams`. */
let turns = 0;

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
    data: ["title", "session", "events", "current", "labels", "status", "busy"],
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
      object.data.current ??= null;
    },
    components: () => [{ id: "root", component: CHAT_SESSION }],
    actions: {
      async send({ object, input, scope, flush }) {
        const id = String(object.data.session ?? "");
        const ws = scope.workspace;
        const stream = `${object.id}/${++turns}`;
        const shown = throttled(flush);
        const stop = ws.registry.has(TurnStreams.id)
          ? ws.require(TurnStreams).listen(stream, (events) => {
              object.data.current = events;
              shown.push();
            })
          : () => {};
        object.data.busy = true;
        await flush();
        try {
          await scope.runtime.run(SendMessage, { id, text: String(input.text ?? ""), stream });
          object.data.status = "";
        } catch (e) {
          object.data.status = failure(e);
        } finally {
          stop();
          shown.stop();
          // the turn is in `events` now (the reload after the action), written once
          object.data.current = null;
          object.data.busy = false;
        }
      },
    },
  }),
];
