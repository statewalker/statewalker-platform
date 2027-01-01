// The bookmarks fragment's public contract: its id, its commands (title, input, output, errors),
// its adapter, its typed change and its view. It imports only core.sdk's declaration and schema
// API, so a build can evaluate it into `api.json`.

import type { Failed } from "@statewalker/core.sdk";
import { declare, type Infer, s } from "@statewalker/core.sdk/schema";

export const ID = "org.statewalker.bookmarks";
const { command, adapter, change, viewObject } = declare(ID);

/** The longest title, in characters. */
export const MAX_TITLE = 200;

const Url = s.string({
  pattern: /^https?:\/\/\S+$/,
  maxLength: 2000,
  description: "The page's address (http or https)",
});
const Title = s.string({
  pattern: /\S/,
  maxLength: MAX_TITLE,
  description: `Its title (1 to ${MAX_TITLE} characters)`,
});
const BookmarkSchema = s.object({ url: s.string(), title: s.string() });
const ListSchema = s.object({ items: s.array(BookmarkSchema) });

/** A bookmark: its address and its title. */
export type Bookmark = Infer<typeof BookmarkSchema>;
/** Every bookmark, in the order added. */
export type BookmarkList = Infer<typeof ListSchema>;

/** Adds a bookmark; every bookmark. */
export const AddBookmark = command("add", {
  title: "Add bookmark",
  categories: ["Files"],
  tags: ["bookmarks.write"],
  expose: ["agent", "mcp"],
  input: { url: Url, title: Title }, // a record of schemas: a strict object
  output: ListSchema,
  errors: {
    exists: s.object({ url: s.string() }, { description: 'Already bookmarked: "{url}"' }),
  },
});

/** Every bookmark. */
export const ListBookmarks = command("list", {
  title: "Bookmarks",
  categories: ["Files"],
  tags: ["bookmarks.read"],
  access: "read",
  expose: ["agent", "mcp"],
  input: {},
  output: ListSchema,
});

/** Removes the bookmark of `url`; every bookmark left. */
export const RemoveBookmark = command("remove", {
  title: "Remove bookmark",
  categories: ["Files"],
  tags: ["bookmarks.write"],
  expose: ["agent", "mcp"],
  input: { url: s.string({ description: "The bookmark's address" }) },
  output: ListSchema,
  errors: {
    "not-found": s.object({ url: s.string() }, { description: 'No bookmark "{url}"' }),
  },
});

/** Opens the Bookmarks view. */
export const ShowBookmarks = command("show", {
  title: "Bookmarks",
  categories: ["Files"],
  tags: ["bookmarks", "files"],
  access: "read",
  output: s.object({ surfaceId: s.string() }),
});

/** The bookmarks, as commands, views and other fragments reach them: the runtime half's only
 * gateway to the server part, acting as its caller (`ServerOf<BookmarksApi>` in server.ts). */
export interface BookmarksApi {
  list(): Promise<BookmarkList>;
  /** `failed("exists")` when `url` is bookmarked already. */
  add(url: string, title: string): Promise<BookmarkList | Failed<"exists", { url: string }>>;
  /** `failed("not-found")` when no bookmark has `url`. */
  remove(url: string): Promise<BookmarkList | Failed<"not-found", { url: string }>>;
}
export const Bookmarks = adapter<BookmarksApi>("bookmarks");

/** The bookmarks changed: the server part announces it, open views that declare it reload. */
export const BookmarksChanged = change<BookmarkList>("bookmarks-changed");

/** The Bookmarks view's object (one per runtime) and its type. */
export const BookmarksView = viewObject("bookmarks");
