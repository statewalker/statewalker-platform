// The public contract of the collections (statewalker/statewalker-root#1195): a collection is a
// small file of a project that names documents, of any project, by paths and masks. It is what a
// chat rests on: who asks chooses the documents, and the agent's rights are held to them
// (`withinFiles` of `@statewalker/core.sdk/access/tokens` takes `files` as they are).

import { declare, type Infer, s } from "@statewalker/core.sdk/schema";

export const ID = "org.statewalker.collections";
const { change, command, key } = declare(ID);

/** How the name of a collection's file ends. */
export const SUFFIX = ".collection.json";
/** The folder of a project where new ones are kept. */
export const FOLDER = "collections";

/** The most paths and masks of one: an agent held to them carries them with every call
 * (`MAX_WITHIN`), and what a chat leaves out goes beside them. */
export const MAX_FILES = 100;
/** The longest path or mask, in letters. */
export const MAX_PATH = 500;
/** The most documents that are listed. */
export const MAX_DOCUMENTS = 1000;

const Title = s.string({ pattern: /\S/, maxLength: 200, description: "Its title" });
const Uri = s.string({
  description: "The collection: its file's URI (from list)",
});
const Paths = (description: string) =>
  s.array(s.string({ minLength: 1, maxLength: MAX_PATH }), { maxItems: MAX_FILES, description });

const HOW =
  "<project>/<path> of a file, or of a folder for all it holds; * and ? in a name, ** for any folders; ! first leaves out";

const CollectionSchema = s.object({
  uri: s.string({ description: "Its file" }),
  title: s.string(),
  files: s.array(s.string(), { description: `What it takes, each ${HOW}` }),
});
/** A collection: its file, its title, and what it takes. */
export type Collection = Infer<typeof CollectionSchema>;

const DocumentSchema = s.object({
  uri: s.string(),
  path: s.string({ description: "<project>/<path>" }),
  size: s.integer({ minimum: 0 }),
  state: s.optional(
    s.enum(["read", "reading", "waiting", "unread", "off"], {
      description:
        "Whether the search has its text: read; reading, now; waiting for its turn; unread, it can't be (reason); off, the index of its project leaves it out. None: not known",
    }),
  ),
  reason: s.optional(
    s.enum(["kind", "scanned", "size", "protected", "unreadable", "failed"], {
      description: "Why it can't be read: it holds no text, is scanned, too large, protected…",
    }),
  ),
});
/** A document of a collection, as who asks may read it. */
export type CollectionDocument = Infer<typeof DocumentSchema>;

const NothingSchema = s.object({
  file: s.string({ description: "The path or mask, as the collection holds it" }),
  instead: s.optional(s.string({ description: "A path that may have been meant" })),
});
/** A line of a collection that finds nothing. */
export type FindsNothing = Infer<typeof NothingSchema>;

const NotFound = s.object(
  { collection: s.string() },
  { description: "No collection {collection}" },
);
const NotOne = s.object(
  { collection: s.string() },
  { description: "{collection} can't be read as a collection" },
);
const NotAPath = s.object(
  { file: s.string() },
  { description: 'Not a path of a project: "{file}" (<project>/<path>)' },
);
const TooMany = s.object(
  { most: s.integer() },
  { description: "Too many paths: {most} at most. Name their folders, or use masks" },
);
const LeftOut = s.object(
  { folder: s.string() },
  {
    description:
      "This collection leaves out {folder}, where its own documents are kept: change its paths first",
  },
);

const Exists = s.object({ uri: s.string() }, { description: "{uri} exists: choose another title" });
/** Makes a collection: a file in the project of its first path, or in `folder`. One that is given no
 * paths takes its own folder (`own-folder`), empty at first, in the first project its maker writes to. */
export const MakeCollection = command("make", {
  title: "New Collection",
  description:
    "Makes a collection: documents of any project, chosen by paths and masks, that a chat can rest on.",
  categories: ["Assistant"],
  tags: ["collections.write"],
  keywords: ["sources", "documents", "group", "notebook", "scope", "set"],
  expose: ["agent", "mcp"],
  input: {
    title: Title,
    files: Paths(`What it takes, each ${HOW}. None: what is added to its own folder later`),
    folder: s.optional(
      s.string({
        description: `The folder its file goes to (a URI); "${FOLDER}" in the project of its first path, or in your first project, when absent`,
      }),
    ),
  },
  output: CollectionSchema,
  errors: {
    "not-a-path": NotAPath,
    exists: Exists,
  },
});

/** The collections whose file the caller may read. */
export const ListCollections = command("list", {
  title: "Collections",
  description: "Lists the collections of documents: their titles and what each takes.",
  categories: ["Assistant"],
  tags: ["collections.read"],
  keywords: ["sources", "documents", "group", "notebook", "scope"],
  access: "read",
  expose: ["agent", "mcp"],
  input: {},
  output: s.object({ collections: s.array(CollectionSchema) }),
});

/** A collection, its file read again: what a chat asks at each turn. */
export const GetCollection = command("get", {
  title: "Collection",
  categories: ["Assistant"],
  tags: ["collections.read"],
  access: "read",
  input: { collection: Uri },
  output: CollectionSchema,
  errors: { "not-found": NotFound, "not-a-collection": NotOne },
});

/** The documents of a collection that the caller may read, by path. */
export const ListDocuments = command("documents", {
  title: "Documents of a Collection",
  description:
    "Lists the documents of a collection, and whether the search has the text of each, or why not.",
  categories: ["Assistant"],
  tags: ["collections.read"],
  keywords: ["sources", "files", "state", "read", "unread"],
  access: "read",
  expose: ["agent", "mcp"],
  input: { collection: Uri },
  output: s.object({
    collection: CollectionSchema,
    documents: s.array(DocumentSchema),
    partial: s.boolean({ description: `Whether it has more documents than these` }),
    nothing: s.array(NothingSchema, {
      description: "Its paths and masks that choose no document the caller may read",
    }),
  }),
  errors: { "not-found": NotFound, "not-a-collection": NotOne },
});

/** Changes a collection: its title, what it takes. */
export const ChangeCollection = command("change", {
  title: "Change a Collection",
  description: "Changes the title of a collection, or adds and removes paths and masks.",
  categories: ["Assistant"],
  tags: ["collections.write"],
  keywords: ["sources", "documents", "add", "remove", "rename"],
  expose: ["agent", "mcp"],
  input: {
    collection: Uri,
    title: s.optional(Title),
    add: s.optional(Paths(`What it takes too, each ${HOW}`)),
    remove: s.optional(Paths("What it no longer takes, each as `files` of list names it")),
  },
  output: CollectionSchema,
  errors: {
    "not-found": NotFound,
    "not-a-collection": NotOne,
    "not-a-path": NotAPath,
    "too-many": TooMany,
  },
});

/** Removes a collection: the file that names its documents, not the documents. Its notice offers Undo. */
export const RemoveCollection = command("remove", {
  title: "Delete Collection",
  categories: ["Assistant"],
  tags: ["collections.write"],
  input: {
    collection: Uri,
    confirm: s.optional(s.boolean({ description: "false: without asking the person" })),
  },
  output: s.union([
    s.object({ collection: Uri }),
    s.object({ cancelled: s.literal(true, { description: "The person kept it" }) }),
  ]),
  errors: { "not-found": NotFound, "not-a-collection": NotOne },
});
/** Brings a removed collection back as it was (the Undo of its notice). */
export const RestoreCollection = command("restore", {
  title: "Bring a Deleted Collection Back",
  categories: ["Assistant"],
  tags: ["collections.write"],
  input: { collection: Uri, text: s.string({ description: "Its file's text, as it was" }) },
  output: CollectionSchema,
  errors: { exists: Exists, "not-a-collection": NotOne },
});

/** Asks which collection takes these files and folders, or makes one of them. */
export const AddTo = command("add-to", {
  title: "Add to Collection…",
  categories: ["Assistant"],
  tags: ["collections.write"],
  input: {
    uris: s.array(s.string(), { minItems: 1, maxItems: MAX_FILES, description: "Their URIs" }),
  },
  output: s.union([
    s.object({ collection: s.string({ description: "The collection's file" }) }),
    s.object({ cancelled: s.literal(true) }),
  ]),
});

/** The folder a collection keeps documents of its own in, beside its file and named as it is
 * ("papers" of papers.collection.json): made when there is none, and taken by the collection. */
export const OwnFolder = command("own-folder", {
  title: "Folder of a Collection",
  categories: ["Assistant"],
  tags: ["collections.write"],
  input: { collection: Uri },
  output: s.object({ folder: s.string({ description: "Its address (a URI)" }) }),
  errors: {
    "not-found": NotFound,
    "not-a-collection": NotOne,
    "too-many": TooMany,
    "left-out": LeftOut,
  },
});

/** Opens the Collections view. */
export const ShowCollections = command("show", {
  title: "Collections",
  categories: ["Assistant"],
  tags: ["collections", "assistant"],
  access: "read",
  output: s.object({ surfaceId: s.string() }),
});

/** A collection was made, changed or went, whoever did it. */
export const CollectionsChanged = change("collections-changed");

/** The view of the collections, one per member. */
export const COLLECTIONS_TYPE = key("collections");
export const collectionsView = (user: string) =>
  `collections-${user.toLowerCase().replace(/[^a-z0-9-]+/g, "-")}`;
/** The view of one: what its file opens in. */
export const COLLECTION_TYPE = key("collection");

/** The client half's components. */
export const COLLECTIONS_PANEL = "CollectionsPanel";
export const COLLECTION_PANEL = "CollectionPanel";
