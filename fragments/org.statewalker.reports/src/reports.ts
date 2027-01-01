// The recipes there are, the reports made, and where a new one goes.

import { type CommandScope, childUri, isFail, parentUri, plainUri } from "@statewalker/core.sdk";
import { ReadFile, StatFile } from "@statewalker/system.files/api";
import { projectPaths } from "@statewalker/system.files/project-paths";
import { FOLDER, type MakeParams, RECIPE_SUFFIX, type Recipe } from "./api.js";
import { type Made, madeOf } from "./page.js";
import { type FullRecipe, recipeOf, SHIPPED } from "./recipes.js";
import type { Say } from "./texts.js";

type Scope = Pick<CommandScope, "runtime" | "workspace" | "caller">;

const textOf = async ({ runtime }: Scope, uri: string): Promise<string | undefined> => {
  try {
    if (!(await runtime.run(StatFile, { uri })).exists) return undefined;
    return (await runtime.run(ReadFile, { uri })).text;
  } catch (e) {
    if (isFail(e, StatFile, "bad-uri") || isFail(e, ReadFile, "not-a-file")) return undefined;
    throw e;
  }
};

/** A recipe by its id: one shipped, or a file's URI; undefined: none, or none the caller may read. */
export async function findRecipe(scope: Scope, id: string): Promise<FullRecipe | undefined> {
  const shipped = SHIPPED.find((r) => r.id === id);
  if (shipped || !id.endsWith(RECIPE_SUFFIX)) return shipped;
  const text = await textOf(scope, id);
  return text === undefined ? undefined : recipeOf(id, text);
}

export async function recipeWith(scope: Scope, id: string): Promise<FullRecipe> {
  const recipe = await findRecipe(scope, id);
  if (!recipe) throw new Error(`No recipe ${id}`);
  return recipe;
}

/** The files the caller may read whose path passes. */
async function filesWhere(scope: Scope, passes: (path: string) => boolean): Promise<string[]> {
  const projects = await projectPaths(scope);
  return projects.flatMap(({ uri, paths }) =>
    paths.filter(passes).map((path) => childUri(uri, path)),
  );
}

/** A recipe's name, a shipped one's in the reader's language. */
export const recipeTitle = (say: Say, recipe: FullRecipe) =>
  recipe.id.endsWith(RECIPE_SUFFIX) ? recipe.title : say(`recipe.${recipe.id}`);

export const titleOf = (say: Say, recipe: FullRecipe, collection: string) =>
  say("job.make", { recipe: recipeTitle(say, recipe), collection });

export async function allRecipes(scope: Scope, say: Say): Promise<Recipe[]> {
  const shipped = SHIPPED.map(({ id, shape }) => ({
    id,
    title: say(`recipe.${id}`),
    shape,
    description: say(`recipe.${id}.about`),
  }));
  const own = await Promise.all(
    (await filesWhere(scope, (path) => path.endsWith(RECIPE_SUFFIX))).map((uri) =>
      findRecipe(scope, uri).catch(() => undefined),
    ),
  );
  return [
    ...shipped,
    ...own
      .flatMap((r) => r ?? [])
      .map(({ instructions: _, ...recipe }) => recipe)
      .sort((a, b) => a.title.localeCompare(b.title)),
  ];
}

export async function reportAt(scope: Scope, uri: string) {
  const text = uri.endsWith(".md") ? await textOf(scope, uri) : undefined;
  return text === undefined ? undefined : madeOf(text);
}

/** The reports in the folders `reports`, the last made first. */
export async function allReports(
  scope: Scope,
  collection?: string,
): Promise<(Made & { uri: string })[]> {
  const files = await filesWhere(
    scope,
    (path) => path.endsWith(".md") && `/${path}`.includes(`/${FOLDER}/`),
  );
  const all = await Promise.all(
    files.map(async (uri) => ({ uri, made: await reportAt(scope, uri).catch(() => undefined) })),
  );
  return all
    .flatMap(({ uri, made }) => (made ? [{ uri, ...made }] : []))
    .filter((r) => !collection || r.collection === collection)
    .sort((a, b) => b.made.localeCompare(a.made));
}

const slug = (text: string) =>
  text
    .normalize()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);

/** Where a new report goes: the folder `reports` of the collection's project. */
export function pageFor(
  { workspace }: Scope,
  { collection, recipe }: Pick<MakeParams, "collection" | "recipe">,
): string {
  const root = workspace.projectOf(collection)?.root ?? workspace.resource(collection).mount.root;
  const nameOf = (uri: string) => slug(plainUri(uri).slice(plainUri(parentUri(uri)).length + 1));
  const from = nameOf(collection.replace(/\.collection\.json$/, ""));
  const what = nameOf(`x/${recipe.replace(RECIPE_SUFFIX, "").split("/").at(-1)}`);
  return childUri(root, `${FOLDER}/${from}-${what}.md`);
}
