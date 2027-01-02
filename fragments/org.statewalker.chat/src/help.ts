// What the help says of the chats. English here; the other languages
// are the sidecar's, under `help.*`.

import type { HelpContribution } from "@statewalker/system.workbench/api";
import { AskAbout, NewSession, RestOn, SESSION_TYPE, SESSIONS_TYPE, ShowSessions } from "./api.js";

export const chatHelp: HelpContribution = {
  topics: [
    {
      id: "chats",
      group: "assistant",
      order: 10,
      title: "Ask the assistant about your files",
      text: `**File › New Chat** opens a conversation with the assistant. It searches your files, reads what it finds and answers. It can also work for you: write a page, change a file, start a build.

- Type **@** and a part of its name to name a file or a folder in your question.
- A right click on a file offers **Ask About This File**.
- Over the field where you type, choose the documents the chat rests on: all of them, or those of a collection.
- Where the application has outside services, a chat begins with none. The line over the field shows which it may use, and you check them there; or the assistant asks you for one and says why.
- Some data must not get out: mark the connection as restricted, or name the folder in **Settings**, **Restricted folders**. Once a chat has read from there, it asks you before it sends anything outside, and a line over the field says so.
- What it looked up or ran stands in the answer as one line. Click the line to see the result.
- **What it read**, under an answer, lists the files and what outside services answered, also weeks later.
- When an answer changed files, the line under it says how many. Click it to see which, or **Undo** to put them back. A file that someone changed since stays as it is until you agree.
- To see first what it would do, choose **Plan** beside the field: it reads, changes nothing and answers with a plan. You can edit the plan; **Build this** has it carried out.
- To speak of something you see in a page, press **Choose elements for the chat** over its preview and click it. It waits over the field, and the assistant is told which file and line it is written in.
- It can try the page itself, as you would: it asks first, you see each step over the preview, and **Stop** there ends it.
- **Stop** ends an answer. What you send meanwhile waits for its turn.

**View › Chats** lists your conversations and finds words in them. They are yours alone: nobody else in the workspace sees them.

It can be wrong: open the files it names before you rely on an answer. If it says that no model is chosen, see [Choose a model and give its key](help:system.agents/model).`,
      keywords: [
        "chat",
        "assistant",
        "ask",
        "question",
        "answer",
        "ai",
        "conversation",
        "agent",
        "bot",
      ],
      views: [SESSIONS_TYPE, SESSION_TYPE],
      commands: [NewSession.id, ShowSessions.id, AskAbout.id, RestOn.id],
    },
  ],
};
