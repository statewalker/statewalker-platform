# Use cases

What people come to do in applications of the platform, from the first click to a result they can
check. They validate the fragments, one goal at a time, and the applications, by combining goals
that belong together. A person, a test or an AI agent can carry them out.

The steps say what a person wants, not which button to press. If the way is not clear from the
screen, that is a finding.

## How to use them

- **Validate a fragment:** carry out the use cases that name it ([table](#fragments-and-their-use-cases)).
- **Validate an application:** carry out its [combinations](#combinations) in one workspace, from start to end, without
  cleaning up between two use cases.
- **Validate a change:** carry out the use cases of the fragments it touches, then one combination that holds them.
- **Vary them:** each works in the [variations](#variations) too: a phone, the keyboard alone, another language, a reload in the middle.

Everybody starts from a new workspace of the [kitchen sink](../apps/kitchen-sink), whose sample files the
steps name. In another application, bring files of the same kinds.

"Done when" is what a check reads. It is visible to a person, and a command says the same to a
test or an agent. A use case passes only when both agree.

## The people

| Person | Who they are | What they know |
| --- | --- | --- |
| **Alice** | Owns a cabin and has it renovated. The workspace is hers | Office programs, a phone. No programming, no git |
| **Bob** | The builder. Alice lets him in | Reads documents, on a phone, on the building site |
| **Carol** | A developer who helps Alice with the cabin's web pages | Code, git, tests. New to this platform |
| **Dan** | Compares offers and rules for a living | Research, citations, large piles of PDF files |

## Use cases

### Start and find the way

#### S1. The first five minutes (Alice)

She opened the address somebody sent, and wants to know what this is and what she can do with it.

1. Say what the application is for, from its first screen alone.
2. Open one sample file of a kind she knows, then come back to where she was.
3. Find the help, and in it how to do one thing she cares about.
4. Close everything, then get the first screen back.

**Done when** the welcome page and the files are in view again, and the help has told her how to do one thing.
Fragments: `system.workbench`, `system.help`, `system.explorer`, `org.statewalker.markdown`.

#### S2. Make it hers (Alice)

1. Switch the interface to another language and back.
2. Switch between light and dark.
3. Find which notifications she gets, and turn one off.
4. Give the panels the width and place she likes, then reload the page.

**Done when** the language, the theme, the notification and the layout are as she left them after the reload.
Fragments: `system.workbench`, `system.l10n`.

#### S3. Put my files in order (Alice)

1. Bring three files from her computer: a letter, a table and a photo.
2. Make a folder "Permits", move two of them into it, rename one. Try a name that is taken.
3. Bring all three again into "Permits", where two have the same names: replace one, keep both of the other. One of the three is too large or cannot be read.
4. Make a mistake: delete the wrong file. Learn, before or after, whether it can come back.
5. Take one file back to her computer.

**Done when** `system.files/list` shows the folder with its two files, no file was replaced without her choice, a file that failed to arrive is named and the one it would replace is whole, and the downloaded file equals the one she brought.
Fragments: `system.files`, `system.explorer`, `org.statewalker.image`.

#### S4. Only what I came to do (Alice)

The workspace has everything that Carol and Dan use too, and she wants the few things for her home.

1. Find out that the application can be seen in several ways, and choose the one for a household.
2. Open a file and one of her notes there, then look at the one for research, and come back.
3. From the household one, open a view that is not in it.
4. Move a panel, and put everything back as it was.
5. Reload the page.

**Done when** the household's places are in view after the reload, her file is still open, and nothing that she saw elsewhere is gone from the View menu.
Fragments: `org.statewalker.household`, `org.statewalker.research`, `org.statewalker.development`, `system.workbench`.

#### S5. My own places (Alice, with Bob)

The household's places are nearly right: she wants the Git view beside her files, and no Trash.

1. In the household perspective, put Git in Files and take the Trash out.
2. Keep what she sees under a name of hers, and reload the page.
3. Share it with the workspace. Bob chooses it.
4. Put the household one back as it was made.
5. Delete her own, then change her mind.

**Done when** hers is listed again for her and for Bob, with Git in Files, and the household one has the Trash and no Git.
Fragments: `org.statewalker.household`, `system.workbench`, `org.statewalker.git`.

### Documents

#### D1. Agree on an offer (Alice)

The roofer changed the date and the insulation. She must be able to show what was agreed before.

1. Open `documents/roof-offer.docx`. Keep it as it is now, under a name.
2. Change the date and the thickness of the insulation in the text, and make sure that it is saved.
3. See what differs between the two versions.
4. Bring the first version back, then the second one again.

**Done when** the document holds the new date, `org.statewalker.doc-versions/versions` lists the named version and the later one, and nothing that she wrote is lost.
Fragments: `org.statewalker.office`, `org.statewalker.doc-versions`, `org.statewalker.compare`.

#### D2. Understand a budget (Alice)

1. Open `documents/budget.xlsx` and find what the roof costs.
2. Open `data/temperatures.csv` as a table, then as a chart of the days and nights.
3. Ask the budget in SQL what was planned for the items that cost more than 1,000 so far.
   Add the temperatures as a table beside it, and save an answer as a file.
4. Show `documents/budget.sql` as a page and choose one work: its numbers and its chart follow.
5. Show `tools/supplies.sql` as a page, search for the nails, and add what is missing with its form.
6. Put the chart of the temperatures into `cabin/diary.md`, so that it follows the table.
7. Change one number of the table and look at the chart again.

**Done when** the diary shows the chart, with the changed number.
Fragments: `org.statewalker.office`, `org.statewalker.charts`, `org.statewalker.sql-tables`, `org.statewalker.sql-pages`, `org.statewalker.markdown`.

#### D3. Write a page (Alice)

She does not know Markdown.

1. Make a new page "Moving in" with a heading, a list, a table and the picture of the cabin.
2. Write it once as text beside its preview and once as rich text, and notice which is which.
3. Move to a heading through the page's outline.
4. Link it to the diary, follow the link, and come back.
5. Draw the plan of the rooms in "rooms.svg": two rectangles with a name in each. Give one another color, and move it.

**Done when** the file holds the heading, the list, the table, the picture and the link, both editors show the same text, and "rooms.svg" holds the two rectangles and their names.
Fragments: `org.statewalker.markdown`, `org.statewalker.portable-text`, `org.statewalker.image`, `org.statewalker.svg`, `org.statewalker.notes`.

#### D4. Read what I was given (Dan)

1. Open `documents/stove-manual.pdf`, find the word "chimney", and copy the sentence.
2. Open the slides and say what the third one is about.
3. Keep a web page and a pasted text as documents beside them.
4. Find the text of a scanned page or of a photo of a letter.
5. Open a file that nothing here can show: a `.zip`, a drawing in `.dwg`.
6. Join two PDFs into one, and make another without its first page.
7. Make a PDF of two photos, and a smaller copy of it for an email.
8. Black out a name and a part of a page of a PDF before it is given to others.
9. Fill in the form `documents/sweep-order.pdf`, and sign it by hand.
10. Make `documents/cabin.png` a small JPEG, hide a part of it, and copy a photo without the place where it was taken.
11. Save `welcome.md` as a PDF and as a Word file, and join it with the budget and the slides into one PDF with a table of contents.
12. Make a copy of a scanned PDF whose words can be found and copied, and black out a word of it.
13. Write down what is said in a recording, and make subtitles for a video of it; find a word said in another by the search, and listen to it from there, with the text beside the player.
14. Translate a Word offer, a presentation, a page of notes and the subtitles of a video into another language, with their layout as it was; bring the translation up to date after the original changed, with my corrections and our own terms kept.

**Done when** each document answers `system.files/read-document`, and the web page's file names its address and the day it was read. The files of 5 are named for what they are, with a way to take them to a program that opens them. The PDFs of 6 to 9 are new files, the one of 8 says the name nowhere, the one of 9 shows the answers and the signature, the pictures of 10, the documents of 11, the copies of 12, the texts of 13 and the translations of 14 are new files too, and the ones they were all made of are as before.
Fragments: `org.statewalker.pdf`, `org.statewalker.pdf-tools`, `org.statewalker.image`, `org.statewalker.image-tools`, `org.statewalker.document-tools`, `org.statewalker.office`, `org.statewalker.web-pages`, `org.statewalker.ocr`, `org.statewalker.transcripts`, `org.statewalker.translate`.

#### D5. Notes and what is left to do (Alice)

1. Write down a thought in a few seconds, without choosing a file name.
2. Write today's note, with a tag and a link to the diary.
3. Add three things to do, and finish one.
4. Find all the notes with that tag, and what links to the diary.
5. Export the notes.

**Done when** `org.statewalker.notes/list` and `org.statewalker.todos/list` hold them after a reload, and the export exists.
Fragments: `org.statewalker.notes`, `org.statewalker.notes-export`, `org.statewalker.todos`.

#### D6. Draw a plan (Alice)

She wants to show Bob where the stove goes.

1. Draw the room: the walls, the door, the stove and an arrow to it with a word, by hand or by asking the assistant.
2. Have the stove moved and turned, then take that back.
3. Bob colours the door meanwhile. Take back your own last change once more.
4. Make a second plan of walls and doors as objects, a door in one of the walls. Look at it in 3D, and move the wall with the door in it.

**Done when** the drawing's file holds the walls, the door, the stove and the arrow, the arrow still ends at the stove, and the door has Bob's colour. In the second plan the door went with its wall, in the drawing and in 3D.
Fragments: `org.statewalker.drawing`, `org.statewalker.floor-plan`.

#### D7. Plan a trip on a map (Alice)

She wants a map in her notes that works without the internet.

1. View › Base Maps: find a city, see how large its map is, and download it. Draw an area elsewhere and read its size, without downloading it.
2. Make a map of that city, and put three places on it: one by hand, two by asking the assistant. Name them, move one, then take that back.
3. Put the map in a note, and add a place to it there.
4. Open the map "A day in Paris" of the samples and its layers. Color the layer by another property, click a shape and read its card. Ask the assistant which shapes lie near the Louvre.
5. Turn the page dark.

**Done when** the map's file holds the places, the note shows the map with its streets and names, and the page asked no other server for anything. The credits of OpenStreetMap are on every map.
Fragments: `org.statewalker.map-archives`, `org.statewalker.maps`, `org.statewalker.geo-layers`.

### Find and ask

#### F1. Where was that written? (Alice)

1. Find every file that speaks of insulation, whatever its kind.
2. Find it again in other words than the document uses ("keeps the house warm").
3. Find a date by its pattern.
4. Open a result at the place that was found.

**Done when** the offer is among the results of 1 and 2, and it opens at the passage. A search that finds nothing says what to try.
Fragments: `org.statewalker.search`.

#### F2. Ask a few documents (Dan)

1. Make a collection of the offer, the budget and the manual. Leave the rest out.
2. See whether every document of it was read, and why not if not.
3. Ask a question whose answer is in the offer, and open the source of the answer.
4. Ask something the documents do not say.
5. Keep the answer to 3 as a note, with its sources.
6. Make a report from the collection.
7. Turn on the summaries of the project, having seen what they will cost, and see what each document is about.
8. Describe a table of the offers in `documents/offers.extraction.json` (who, price, date), see what filling it will
   cost, fill it, and ask it in SQL for the prices.

**Done when** the answer names its source, the source opens at its words, from the kept note too, and the answer to 4 is "not in these documents". The overview names a
document by what it is about, and only those Dan may read.
Fragments: `org.statewalker.collections`, `org.statewalker.chat`, `org.statewalker.assistant`, `system.agents`, `org.statewalker.reports`, `org.statewalker.notes`, `org.statewalker.summaries`, `org.statewalker.extractions`.

#### F3. A wiki of what we know (Dan)

1. Ask the wiki a question about the cabin, and check its sources.
2. Keep the answer.
3. Have a site written from the documents, read it as a website, correct one page with a remark.

**Done when** the kept answer is still there after a change of the sources, and every statement of the site links its words.
Fragments: `org.statewalker.wiki`, `org.statewalker.sites`, `org.statewalker.build-notebooks`.

#### F4. Let the assistant do it (Alice)

1. Choose a model and give its key.
2. Ask for a change of the offer in plain words.
3. See what the assistant wants to do before it does it. Refuse once, then agree.
4. Ask for a change of three files. Agree to all of them in this conversation, without a question for each, and see that another conversation asks again.
5. See what changed, and take it back.
6. Give the assistant a tool of an outside server.

**Done when** nothing changed before she agreed, and the files are as before after 5. Without a model, the application says what is missing and where to set it.
Fragments: `system.agents`, `org.statewalker.assistant`, `org.statewalker.chat`, `org.statewalker.mcp-servers`, `org.statewalker.git`.

### Make

#### M1. Change a web app (Carol)

1. Open the project `web`, and see it run.
2. Change the greeting, and see the change in the running page.
3. Break it, find the error from where it is reported, and correct it.
4. Change what a function does, see which test fails, and correct it.
5. Find where a function is used, and rename it everywhere.

**Done when** `org.statewalker.build/problems` is empty, `org.statewalker.build-tests/run` passes, and the page shows the new greeting.
Fragments: `org.statewalker.build`, `org.statewalker.build-modules`, `org.statewalker.build-bundle`, `org.statewalker.build-tests`, `org.statewalker.preview`, `org.statewalker.typescript`, `org.statewalker.javascript`, `org.statewalker.developer`.

#### M2. Keep the history of a project (Carol)

1. Put `web` under git, with a first commit.
2. Change two files, look at the changes, commit one of them, discard the other change.
3. Make a branch, change the same line there and on the first branch, merge, and settle the conflict.
4. Open the project as it was at the first commit, beside today's.

**Done when** `org.statewalker.git/status` is clean, and the log holds the commits and the merge.
Fragments: `org.statewalker.git`, `org.statewalker.compare`.

#### M3. A site of notebooks, for others (Carol)

1. Open the notebook of `lab`, change a cell, and see its result.
2. Build the site and look at it in the Preview, its form too.
3. Deploy it, open it at its address, and give the address to somebody.
4. Change a page. Check that the deployed site stays as it was, then deploy again, then go back to the first release.

**Done when** `org.statewalker.deploy/list` shows two releases with the first in use, and the address answers.
Fragments: `org.statewalker.build-notebooks`, `org.statewalker.build-astro`, `org.statewalker.preview`, `org.statewalker.deploy`, `org.statewalker.portable-text`.

#### M4. Work that runs by itself (Carol)

1. Run the script of `tools`, and read its answer and its log.
2. Write a new one that keeps a number, run it twice, and look at what it keeps.
3. Make it fail, and find the line from the failed run.
4. Have it run every hour, then stop that.

**Done when** `org.statewalker.scripts/runs` shows the good and the failed runs, and no schedule is left.
Fragments: `org.statewalker.scripts`, `system.jobs`.

#### M5. Add a feature to the application (Carol)

1. See what the workspace runs, and what each part is for.
2. Make a project of a new fragment, build it, and run it here.
3. Take it out again.

**Done when** its command answers after 2, and is gone after 3. Where installing is off, the application says so and who can turn it on.
Fragments: `system.fragments`, `org.statewalker.build-fragment`.

#### M6. A web app with a server (Carol)

1. Make a new project from "Web app with a server", and sign its guest book in the running page.
2. Change what the server answers, and see that the messages are still there.
3. Make the server fail, and find the line from its log.
4. Deploy it, sign there, and check that the project's own guest book stays as it was.

**Done when** `org.statewalker.workers/log` shows the requests and the failure, and `org.statewalker.workers/state` tells the project's Durable Object apart from the deployment's.
Fragments: `org.statewalker.workers`, `org.statewalker.build-bundle`, `org.statewalker.preview`, `org.statewalker.deploy`.

### Keep and share

#### K1. A second copy (Alice)

1. Attach another storage: a folder of her computer, or a bucket.
2. Keep `documents` the same in both, and see when it is done.
3. Change the same file in both, and choose which one stays.
4. Compare the two folders.
5. Stop it, and learn what stays where.

**Done when** `org.statewalker.compare/folders` finds no difference after 3, and both folders are whole after 5.
Fragments: `system.files`, `system.s3`, `org.statewalker.folder-sync`, `org.statewalker.compare`.

#### K2. Let Bob in (Alice, then Bob)

1. Invite Bob, to read only. Send him the link.
2. Bob opens it on his phone, finds the offer, and tries to change it.
3. Let Bob write. He changes the diary while Alice has it open.
4. See who is here. Take Bob's access back.

**Done when** `system.members/list` shows Bob with each role in turn and then not at all, Bob is told plainly what he may not do, and no words of either are lost.
Fragments: `system.members`, `system.files`, `system.workbench`.

#### K3. Agree step by step (Alice and Bob)

1. Start a process that asks for an approval.
2. Notice, from anywhere in the application, that it waits for an answer.
3. Answer it, and see what it does next.
4. Start another one, and cancel it.

**Done when** `org.statewalker.fsm-process/runs` shows one run done and one cancelled.
Fragments: `org.statewalker.fsm-process`, `system.jobs`, `system.workbench`.

#### K4. Work between two machines (Carol)

1. Share a project with another machine, and join it there.
2. Change it on both sides, and synchronize.
3. Show somebody a web app that runs on her own machine.
4. Talk about it in a Matrix room.

**Done when** both machines hold both changes. Without a mesh or a Matrix server, each view says what it needs and where to set it.
Fragments: `system.peers`, `org.statewalker.file-sync`, `org.statewalker.peershare`, `org.statewalker.matrix`.

## Combinations

Each is one story in one workspace. It shows what a single use case cannot: whether the result of one
part is at hand in the next, whether the words and the places stay the same, and whether the screen
stays in order.

| | Story | Use cases, in order | What must hold between them | Applications |
| --- | --- | --- | --- | --- |
| **A** | **The roof.** Alice brings the papers, agrees on the offer, lets Bob in, keeps a copy | S1, S3, D1, F1, K2, K1 | The version named in D1 is found in F1, seen by Bob in K2, and in the copy of K1 | `files`, `kitchen-sink` |
| **B** | **The cabin's year.** Alice collects measures, thoughts and pictures in one diary | S1, D2, D3, D5, F1 | The chart, the page and the notes link each other, and the links survive a move of the files | `notes`, `kitchen-sink` |
| **C** | **Which stove?** Dan reads manuals and web pages, asks them, and hands over a report | D4, F1, F2, F3 | What was kept in D4 is a source in F2 and F3, without adding it again | `research`, `kitchen-sink` |
| **D** | **The cabin's site.** Carol changes the app, commits, publishes | M1, M2, M3 | The commit holds what the tests passed on, and the release says which commit it is | `code-studio`, `kitchen-sink` |
| **E** | **The morning report.** A script reads the table, a page shows its result | M4, D2, M3 | The page asks the script for its data, before and after the deployment | `code-studio`, `kitchen-sink` |
| **F** | **The helper.** The assistant writes, a person decides | F4, D1, M1, M2 | Every change of the assistant can be seen and taken back with the same tools as a person's | `assistant`, `code-studio` |
| **G** | **Sign here.** Alice and Bob settle the extra work | K2, K3, D1 | The request shows the document that it is about, and the answer is found later | `processes`, `kitchen-sink` |
| **H** | **Make it ours.** Carol adds a feature that Alice then uses | M1, M5, S1 | The new command is in the menus and the help beside the others | `code-studio`, `kitchen-sink` |

## Variations

Run a combination again with one of them. The result must be the same.

| Variation | What to watch |
| --- | --- |
| **On a phone** (390 × 844) | Everything can be reached and read, nothing needs a hover or a right click |
| **The keyboard alone** | The focus is seen, follows the work, and comes back after a dialog |
| **Another language** | No text stays in English or is cut |
| **Reload in the middle** | The views, the places in them and the words being typed come back |
| **A slow or lost connection** | The person knows what is saved, and nothing is written twice |
| **A reader's access** | What may not be done is not offered, or says why |
| **An empty workspace** | Each view says what it is for and how to begin |
| **By an AI agent** | The same end is reached through commands alone. `apps/kitchen-sink/tests/agent.test.ts` holds the steps of an agent from outside (MCP); `apps/kitchen-sink/scripts/agent-cases.ts` gives the goals to the application's assistant, with a real model |

## What to look at

For each step, whoever carries it out answers:

1. **Found.** Was the next thing to do in view? Where did I look first?
2. **Understood.** Did the words say what will happen, in terms of my goal? Is one thing called by one name?
3. **Told.** Did I see that it worked, is still running, or failed, and what to do then?
4. **Forgiven.** Could I undo it, or was I warned?
5. **In order.** Were the steps in the order of my work, without a detour or a dead end?
6. **Reached.** By mouse, by keyboard and on a phone, with labels a screen reader can say?
7. **The same.** Does it look and behave like the same thing in the rest of the application?
8. **Helped.** Did the help (F1) answer the question I had here?

A finding names the use case and the step, what was expected, what happened, how bad it is, and has a picture:

- **Blocks**: the goal cannot be reached, or work is lost.
- **Misleads**: the goal is reached only by guessing, or the person believes something false.
- **Slows**: a detour, an unclear word, a missing hint.

## Fragments and their use cases

<!-- coverage:begin (tests/use-cases.test.ts) -->
| Fragment | Use cases |
| --- | --- |
| [`org.statewalker.assistant`](../fragments/org.statewalker.assistant) | F2, F4 |
| [`org.statewalker.build`](../fragments/org.statewalker.build) | M1 |
| [`org.statewalker.build-astro`](../fragments/org.statewalker.build-astro) | M3 |
| [`org.statewalker.build-bundle`](../fragments/org.statewalker.build-bundle) | M1, M6 |
| [`org.statewalker.build-fragment`](../fragments/org.statewalker.build-fragment) | M5 |
| [`org.statewalker.build-modules`](../fragments/org.statewalker.build-modules) | M1 |
| [`org.statewalker.build-notebooks`](../fragments/org.statewalker.build-notebooks) | F3, M3 |
| [`org.statewalker.build-tests`](../fragments/org.statewalker.build-tests) | M1 |
| [`org.statewalker.charts`](../fragments/org.statewalker.charts) | D2 |
| [`org.statewalker.chat`](../fragments/org.statewalker.chat) | F2, F4 |
| [`org.statewalker.collections`](../fragments/org.statewalker.collections) | F2 |
| [`org.statewalker.compare`](../fragments/org.statewalker.compare) | D1, M2, K1 |
| [`org.statewalker.deploy`](../fragments/org.statewalker.deploy) | M3, M6 |
| [`org.statewalker.developer`](../fragments/org.statewalker.developer) | M1 |
| [`org.statewalker.development`](../fragments/org.statewalker.development) | S4 |
| [`org.statewalker.doc-versions`](../fragments/org.statewalker.doc-versions) | D1 |
| [`org.statewalker.document-tools`](../fragments/org.statewalker.document-tools) | D4 |
| [`org.statewalker.drawing`](../fragments/org.statewalker.drawing) | D6 |
| [`org.statewalker.extractions`](../fragments/org.statewalker.extractions) | F2 |
| [`org.statewalker.file-sync`](../fragments/org.statewalker.file-sync) | K4 |
| [`org.statewalker.floor-plan`](../fragments/org.statewalker.floor-plan) | D6 |
| [`org.statewalker.folder-sync`](../fragments/org.statewalker.folder-sync) | K1 |
| [`org.statewalker.fsm-process`](../fragments/org.statewalker.fsm-process) | K3 |
| [`org.statewalker.geo-layers`](../fragments/org.statewalker.geo-layers) | D7 |
| [`org.statewalker.git`](../fragments/org.statewalker.git) | S5, F4, M2 |
| [`org.statewalker.household`](../fragments/org.statewalker.household) | S4, S5 |
| [`org.statewalker.image`](../fragments/org.statewalker.image) | S3, D3, D4 |
| [`org.statewalker.image-tools`](../fragments/org.statewalker.image-tools) | D4 |
| [`org.statewalker.javascript`](../fragments/org.statewalker.javascript) | M1 |
| [`org.statewalker.map-archives`](../fragments/org.statewalker.map-archives) | D7 |
| [`org.statewalker.maps`](../fragments/org.statewalker.maps) | D7 |
| [`org.statewalker.markdown`](../fragments/org.statewalker.markdown) | S1, D2, D3 |
| [`org.statewalker.matrix`](../fragments/org.statewalker.matrix) | K4 |
| [`org.statewalker.mcp-servers`](../fragments/org.statewalker.mcp-servers) | F4 |
| [`org.statewalker.notes`](../fragments/org.statewalker.notes) | D3, D5, F2 |
| [`org.statewalker.notes-export`](../fragments/org.statewalker.notes-export) | D5 |
| [`org.statewalker.ocr`](../fragments/org.statewalker.ocr) | D4 |
| [`org.statewalker.office`](../fragments/org.statewalker.office) | D1, D2, D4 |
| [`org.statewalker.pdf`](../fragments/org.statewalker.pdf) | D4 |
| [`org.statewalker.pdf-tools`](../fragments/org.statewalker.pdf-tools) | D4 |
| [`org.statewalker.peershare`](../fragments/org.statewalker.peershare) | K4 |
| [`org.statewalker.portable-text`](../fragments/org.statewalker.portable-text) | D3, M3 |
| [`org.statewalker.preview`](../fragments/org.statewalker.preview) | M1, M3, M6 |
| [`org.statewalker.reports`](../fragments/org.statewalker.reports) | F2 |
| [`org.statewalker.research`](../fragments/org.statewalker.research) | S4 |
| [`org.statewalker.scripts`](../fragments/org.statewalker.scripts) | M4 |
| [`org.statewalker.search`](../fragments/org.statewalker.search) | F1 |
| [`org.statewalker.sites`](../fragments/org.statewalker.sites) | F3 |
| [`org.statewalker.sql-pages`](../fragments/org.statewalker.sql-pages) | D2 |
| [`org.statewalker.sql-tables`](../fragments/org.statewalker.sql-tables) | D2 |
| [`org.statewalker.summaries`](../fragments/org.statewalker.summaries) | F2 |
| [`org.statewalker.svg`](../fragments/org.statewalker.svg) | D3 |
| [`org.statewalker.todos`](../fragments/org.statewalker.todos) | D5 |
| [`org.statewalker.transcripts`](../fragments/org.statewalker.transcripts) | D4 |
| [`org.statewalker.translate`](../fragments/org.statewalker.translate) | D4 |
| [`org.statewalker.typescript`](../fragments/org.statewalker.typescript) | M1 |
| [`org.statewalker.web-pages`](../fragments/org.statewalker.web-pages) | D4 |
| [`org.statewalker.wiki`](../fragments/org.statewalker.wiki) | F3 |
| [`org.statewalker.workers`](../fragments/org.statewalker.workers) | M6 |
| [`system.agents`](../fragments/system.agents) | F2, F4 |
| [`system.explorer`](../fragments/system.explorer) | S1, S3 |
| [`system.files`](../fragments/system.files) | S3, K1, K2 |
| [`system.fragments`](../fragments/system.fragments) | M5 |
| [`system.help`](../fragments/system.help) | S1 |
| [`system.jobs`](../fragments/system.jobs) | M4, K3 |
| [`system.l10n`](../fragments/system.l10n) | S2 |
| [`system.members`](../fragments/system.members) | K2 |
| [`system.peers`](../fragments/system.peers) | K4 |
| [`system.s3`](../fragments/system.s3) | K1 |
| [`system.workbench`](../fragments/system.workbench) | S1, S2, S4, S5, K2, K3 |
<!-- coverage:end -->
