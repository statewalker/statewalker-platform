// A page's modules are JavaScript: the page's styles are built apart, by Tailwind. A package whose
// module imports a stylesheet of its own (Observable's inputs) would end the build, which bundles
// no CSS: the import stays and gives nothing, and who uses the package styles what it draws.

/** Leaves the stylesheets that modules import out of a page's build. */
export const stylesLeftOut = () => ({
  name: "styles-left-out",
  load(id: string) {
    return /\.css$/.test(id.replace(/\?.*$/, "")) ? { code: "", moduleType: "js" as const } : null;
  },
});
