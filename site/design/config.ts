// What platform.statewalker.com's chrome shows around every page: the badge, the top bar's links,
// the footer's columns and the home page's hero words. Pages never import this.

export const repo = "https://github.com/statewalker/statewalker-platform";

// Nothing is released yet (the human postponed releases): the pages describe `main`.
export const badge = "main · not yet released";

export const header = [
  { label: "Why", link: "/why/" },
  { label: "The parts", link: "/parts/" },
  { label: "Guide", link: "/guide/" },
  { label: "Modules", link: "/modules/" },
  { label: "Demos", link: "/demos/" },
];

/** The home page's menu, where the top bar has no room: the home page has no sidebar. */
export const menu = [
  { label: "Why", link: "/why/" },
  { label: "The parts", link: "/parts/" },
  { label: "Architecture", link: "/architecture/" },
  { label: "Runs everywhere", link: "/runs-everywhere/" },
  { label: "Elements", link: "/elements/" },
  { label: "Compared", link: "/compared/" },
  { label: "Demos", link: "/demos/" },
  { label: "Build a fragment", link: "/build-a-fragment/" },
  { label: "Fragment guide", link: "/guide/" },
  { label: "Package reference", link: "/reference/" },
  { label: "Modules", link: "/modules/" },
  { label: "GitHub", link: repo },
];

export const footer: { title: string; text?: string; links?: { label: string; link: string }[] }[] =
  [
    {
      title: "Learn",
      links: [
        { label: "Why", link: "/why/" },
        { label: "The parts", link: "/parts/" },
        { label: "Architecture", link: "/architecture/" },
        { label: "Runs everywhere", link: "/runs-everywhere/" },
        { label: "Elements", link: "/elements/" },
        { label: "Compared", link: "/compared/" },
      ],
    },
    {
      title: "Build",
      links: [
        { label: "Build a fragment", link: "/build-a-fragment/" },
        { label: "Fragment guide", link: "/guide/" },
        { label: "Package reference", link: "/reference/" },
        { label: "Modules", link: "/modules/" },
        { label: "Demos", link: "/demos/" },
      ],
    },
    {
      title: "Project",
      links: [
        { label: "GitHub", link: repo },
        { label: "CellB", link: "https://cellb.dev/" },
      ],
    },
    { title: "Licence", text: "MIT" },
  ];

/** The home page's hero: the pill above the headline and its second, gradient line. */
export const hero = {
  eyebrow: "Open source, MIT · not yet released",
  subtitle: "features come to your context",
};
