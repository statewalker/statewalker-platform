// The client modules builder's public contract (statewalker/statewalker-root#859, the projects
// ADR's decision 11): each TypeScript, JSX or JavaScript source of a project transformed on its
// own by webrun-modules into an ES module a browser loads, and every other file copied, into the
// manifest's output folder, path for path. Configured by the manifest's entry for it:
// `builders: [{ "id": "org.statewalker.build-modules", "cdn": "https://esm.sh/" }]`.

export const ID = "org.statewalker.build-modules";

/** The manifest's entry for this builder (every field optional). */
export interface ModulesConfig {
  /** Where a package's import goes (`react` → `<cdn>react`); `false` leaves it bare, for an
   * import map (default `https://esm.sh/`). */
  cdn?: string | false;
  /** JSX for production (`jsx()` of react/jsx-runtime) or development (default true). */
  production?: boolean;
}

export const DEFAULT_CDN = "https://esm.sh/";

/** The sources it transforms: what becomes `<path>.js`. */
export const MODULE_EXTENSIONS = [".ts", ".tsx", ".mts", ".jsx", ".js", ".mjs"];
