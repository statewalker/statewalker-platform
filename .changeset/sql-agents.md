---
"@statewalker/system.files": minor
---

Agents and schedules ask data files in SQL.

- `org.statewalker.sql-tables` has the command `databases`, which finds the databases of the projects with their tables and the data files in none, and gives agents a skill that says how a question is answered from data files. What `query` answered is drawn with its query, its files and its rows, in a chat and by a `view` block. A script that was granted `query` asks too, also by its schedule.
- An agent finds collections, reports, their recipes and a chart's misspelled file, and a database follows the files that an agent moves: these commands called `find-files`, which agents may not run. `@statewalker/system.files/project-paths` (`projectPaths`) gives a command the files of all projects as its caller may see them.
- In the agent's shell, `files` and `database` take paths, as `file` does.
