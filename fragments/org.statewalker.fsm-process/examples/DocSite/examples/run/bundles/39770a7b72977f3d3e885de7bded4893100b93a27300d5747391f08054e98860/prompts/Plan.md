Explore the folder `source` with Glob, Grep and Read (absolute paths under it): its README,
architecture notes, `docs/`, the packages and their READMEs, the command-line entry points.

Propose the site's table of contents in `toc`: 8 to 10 sections, ordered as a reader would read
them, covering every one of these topics at least once:

- `architecture`: how the project is built, its parts and how they depend on each other;
- `how-to`: short task-oriented guides;
- `tutorial`: step-by-step walkthroughs from an empty folder to a working result;
- `commands`: the commands and scripts a user runs, with their options;
- `agents`: how to use the project with coding agents (agent instructions, skills, tools).

Each item is `{ "id", "title", "topic", "prompt" }`. `id` is a short lowercase slug (letters,
digits and dashes), unique: it names the page. `prompt` is 2 to 4 sentences telling the section's
writer what to explain and which files or folders of `source` to read first.

In `inventory`, list the files (paths relative to `source`, at most 200) the sections are likely
to cite: the ones you saw exist.
