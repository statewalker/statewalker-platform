// The kitchen sink: every fragment of the platform that is meant for people, in one application, to
// see and test how they work together. A new fragment joins it, or tests/kitchen-sink.test.ts names
// why not: the examples (hello, tally, planner) and the sandbox for unreviewed code stay out.

import { type Application, STANDARD_PLACES, VIEW_GROUPS } from "@statewalker/core.sdk";
import { ID as ASSISTANT } from "@statewalker/fragment.assistant/api";
import { ID as BUILD, PROBLEMS_TYPE, ShowProblems } from "@statewalker/fragment.build/api";
import { ID as BUILD_ASTRO } from "@statewalker/fragment.build-astro/api";
import { ID as BUILD_BUNDLE } from "@statewalker/fragment.build-bundle/api";
import { ID as BUILD_FRAGMENT } from "@statewalker/fragment.build-fragment/api";
import { ID as BUILD_MODULES } from "@statewalker/fragment.build-modules/api";
import { ID as BUILD_NOTEBOOKS } from "@statewalker/fragment.build-notebooks/api";
import { ID as BUILD_TESTS, ShowTests } from "@statewalker/fragment.build-tests/api";
import { ID as CHARTS } from "@statewalker/fragment.charts/api";
import { ID as CHAT, ShowReviews, ShowSessions } from "@statewalker/fragment.chat/api";
import { ID as COLLECTIONS, ShowCollections } from "@statewalker/fragment.collections/api";
import { ID as COMPARE } from "@statewalker/fragment.compare/api";
import { ID as DEPLOY, ShowDeployments } from "@statewalker/fragment.deploy/api";
import { ID as DEVELOPER } from "@statewalker/fragment.developer/api";
import { ID as DEVELOPMENT } from "@statewalker/fragment.development/api";
import { ID as DOC_VERSIONS } from "@statewalker/fragment.doc-versions/api";
import { ID as DOCUMENT_TOOLS } from "@statewalker/fragment.document-tools/api";
import { ID as DRAWING } from "@statewalker/fragment.drawing/api";
import { ID as EXTRACTIONS } from "@statewalker/fragment.extractions/api";
import { ID as FILE_SYNC, ShowSync } from "@statewalker/fragment.file-sync/api";
import { ID as FLOOR_PLAN } from "@statewalker/fragment.floor-plan/api";
import { ID as FOLDER_SYNC, ShowPairs } from "@statewalker/fragment.folder-sync/api";
import { ID as FSM_PROCESS } from "@statewalker/fragment.fsm-process/api";
import { ID as GEO_LAYERS } from "@statewalker/fragment.geo-layers/api";
import { ID as GIT, ShowHistory } from "@statewalker/fragment.git/api";
import { ID as HOUSEHOLD } from "@statewalker/fragment.household/api";
import { ID as IMAGE } from "@statewalker/fragment.image/api";
import { ID as IMAGE_TOOLS } from "@statewalker/fragment.image-tools/api";
import { ID as JAVASCRIPT } from "@statewalker/fragment.javascript/api";
import { ID as MAP_ARCHIVES } from "@statewalker/fragment.map-archives/api";
import { ID as MAPS } from "@statewalker/fragment.maps/api";
import { ID as MARKDOWN } from "@statewalker/fragment.markdown/api";
import { ID as MATRIX, ShowMatrix } from "@statewalker/fragment.matrix/api";
import { ID as MCP_SERVERS } from "@statewalker/fragment.mcp-servers/api";
import { ID as NOTES, ShowNotes } from "@statewalker/fragment.notes/api";
import { ID as NOTES_EXPORT } from "@statewalker/fragment.notes-export/api";
import { ID as OCR } from "@statewalker/fragment.ocr/api";
import { ID as OFFICE } from "@statewalker/fragment.office/api";
import { ID as PDF } from "@statewalker/fragment.pdf/api";
import { ID as PDF_TOOLS } from "@statewalker/fragment.pdf-tools/api";
import { ID as PEERSHARE, ShowGuest, ShowSharer } from "@statewalker/fragment.peershare/api";
import { ID as PORTABLE_TEXT } from "@statewalker/fragment.portable-text/api";
import { ID as PREVIEW, PREVIEW_TYPE, ShowPreview } from "@statewalker/fragment.preview/api";
import { ID as REPORTS, ShowReports } from "@statewalker/fragment.reports/api";
import { ID as RESEARCH } from "@statewalker/fragment.research/api";
import { ID as SCRIPTS } from "@statewalker/fragment.scripts/api";
import { ID as SEARCH, ShowSearch } from "@statewalker/fragment.search/api";
import { ShowSites, ID as SITES } from "@statewalker/fragment.sites/api";
import { ID as SQL_PAGES } from "@statewalker/fragment.sql-pages/api";
import { ID as SQL } from "@statewalker/fragment.sql-tables/api";
import { ID as SUMMARIES } from "@statewalker/fragment.summaries/api";
import { ID as SVG } from "@statewalker/fragment.svg/api";
import { ShowTodos, ID as TODOS } from "@statewalker/fragment.todos/api";
import { ID as TRANSCRIPTS } from "@statewalker/fragment.transcripts/api";
import { ID as TRANSLATE } from "@statewalker/fragment.translate/api";
import { ID as TYPESCRIPT } from "@statewalker/fragment.typescript/api";
import { ID as WEB_PAGES } from "@statewalker/fragment.web-pages/api";
import { ShowWiki, ID as WIKI } from "@statewalker/fragment.wiki/api";
import { ShowWorker, ID as WORKERS } from "@statewalker/fragment.workers/api";
import { ID as AGENTS } from "@statewalker/system.agents/api";
import { ID as EXPLORER, EXPLORER_TYPE, ShowExplorer } from "@statewalker/system.explorer/api";
import { ID as FILES, ShowTrash } from "@statewalker/system.files/api";
import { ID as FRAGMENTS } from "@statewalker/system.fragments/api";
import { ID as HELP } from "@statewalker/system.help/api";
import { ID as JOBS, ShowJobs } from "@statewalker/system.jobs/api";
import { ID as L10N } from "@statewalker/system.l10n/api";
import { ID as MEMBERS, ShowTeam } from "@statewalker/system.members/api";
import { ID as PEERS } from "@statewalker/system.peers/api";
import { ID as S3 } from "@statewalker/system.s3/api";
import { ShowOutline, ID as WORKBENCH } from "@statewalker/system.workbench/api";

export const kitchenSinkApp: Application = {
  id: "org.statewalker.app.kitchen-sink",
  version: "1.0.0",
  title: "Kitchen sink",
  fragments: [
    // the platform's own: files, language, the workbench, help, the team, jobs
    FILES,
    L10N,
    WORKBENCH,
    HELP,
    MEMBERS,
    JOBS,
    EXPLORER,
    S3,
    PEERS,
    FRAGMENTS,
    // editors and viewers: text, pictures, office files, PDF, charts, web pages, scanned text
    MARKDOWN,
    PORTABLE_TEXT,
    TYPESCRIPT,
    JAVASCRIPT,
    IMAGE,
    SVG,
    IMAGE_TOOLS,
    DOCUMENT_TOOLS,
    OFFICE,
    PDF,
    PDF_TOOLS,
    OCR,
    TRANSCRIPTS,
    TRANSLATE,
    CHARTS,
    SQL,
    SQL_PAGES,
    WEB_PAGES,
    // versions and copies of files
    GIT,
    COMPARE,
    DOC_VERSIONS,
    FOLDER_SYNC,
    PEERSHARE,
    FILE_SYNC,
    // builders, tests, the running page and what is deployed
    BUILD,
    BUILD_BUNDLE,
    BUILD_MODULES,
    BUILD_NOTEBOOKS,
    BUILD_ASTRO,
    BUILD_FRAGMENT,
    BUILD_TESTS,
    PREVIEW,
    SCRIPTS,
    WORKERS,
    DEPLOY,
    // agents: the harness, the chats, outside tools, their work on projects
    AGENTS,
    ASSISTANT,
    CHAT,
    MCP_SERVERS,
    DEVELOPER,
    // search, and what is made from documents
    SEARCH,
    COLLECTIONS,
    WIKI,
    SITES,
    REPORTS,
    SUMMARIES,
    EXTRACTIONS,
    DRAWING,
    MAP_ARCHIVES,
    GEO_LAYERS,
    MAPS,
    FLOOR_PLAN,
    // notes, todos, processes, Matrix rooms
    NOTES,
    NOTES_EXPORT,
    TODOS,
    FSM_PROCESS,
    MATRIX,
    // its views once more, for one use case each
    HOUSEHOLD,
    RESEARCH,
    DEVELOPMENT,
  ],
  // a person may choose a style and an accent of their own (Settings, Appearance)
  branding: { title: "Kitchen sink", accent: "#1d5fd0", personal: { styles: true, accent: true } },
  // the library with something of every kind to run
  settings: { [`${FSM_PROCESS}/library`]: "examples" },
  // its places, each with its views around the documents; views that belong together are tabs of one.
  // One that none names, as of a fragment installed later, stands in the place that takes its tag
  places: [
    {
      ...STANDARD_PLACES.files,
      views: [ShowExplorer.id, ShowSearch.id, ShowTrash.id, VIEW_GROUPS.aboutFile],
    },
    {
      ...STANDARD_PLACES.notes,
      views: [
        { command: ShowNotes.id, place: { zone: "side" } },
        { command: ShowTodos.id, place: { zone: "side" } },
        VIEW_GROUPS.aboutFile,
      ],
    },
    {
      ...STANDARD_PLACES.assistant,
      views: [ShowSessions.id, ShowCollections.id, ShowWiki.id, ShowReports.id, ShowSites.id],
    },
    {
      ...STANDARD_PLACES.development,
      views: [
        ShowExplorer.id,
        ShowHistory.id,
        ShowOutline.id,
        VIEW_GROUPS.scripts,
        ShowPreview.id,
        ShowProblems.id,
        ShowTests.id,
        ShowWorker.id,
        ShowDeployments.id,
      ],
    },
    {
      ...STANDARD_PLACES.sharing,
      views: [
        ShowTeam.id,
        { ...VIEW_GROUPS.sharing, tabs: [ShowSharer.id, ShowGuest.id, ShowSync.id, ShowPairs.id] },
        ShowMatrix.id,
      ],
    },
    {
      ...STANDARD_PLACES.activity,
      views: [ShowJobs.id, VIEW_GROUPS.processes, ShowReviews.id],
    },
  ],
  // its initial layout, as the code studio's: files, their history and collections at the start,
  // the running page and the chats at the end, with the problems and the tests under them
  layout: [
    { command: ShowExplorer.id, place: { zone: "side" } },
    { command: ShowHistory.id, place: { beside: EXPLORER_TYPE, side: "tab" } },
    { command: ShowCollections.id, place: { beside: EXPLORER_TYPE, side: "tab" } },
    { command: ShowPreview.id, place: { zone: "aside", width: 460 } },
    { command: ShowSessions.id, place: { beside: PREVIEW_TYPE, side: "tab" } },
    { command: ShowProblems.id, place: { zone: "below", height: 240 } },
    { command: ShowTests.id, place: { beside: PROBLEMS_TYPE, side: "tab" } },
  ],
};
