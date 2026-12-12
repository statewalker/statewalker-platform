// PROTOTYPE: what this host can run. Applications are plain data (templates); fragments are the
// modules above. In the real platform the catalog is versioned archives (kernel.core archives.ts,
// resolver.ts); here every fragment is bundled with the Worker, one version each.
import explorer from "./explorer.js";
import files from "./files.js";
import image from "./image.js";
import markdown from "./markdown.js";
import pdf from "./pdf.js";

export const applications = new Map(
  [
    {
      id: "org.example.notes-app",
      version: "1.0.0",
      title: "Notes",
      fragments: [
        "org.example.files",
        "org.example.markdown",
        "org.example.explorer",
        "org.example.pdf",
      ],
      branding: { title: "Notes", accent: "#2f6fde" },
      settings: { "org.example.markdown/theme": "notes-light" }, // application-level defaults
    },
  ].map((a) => [a.id, a]),
);

export const fragments = new Map([files, markdown, image, explorer, pdf].map((f) => [f.id, f]));

export const catalog = { applications, fragments };
