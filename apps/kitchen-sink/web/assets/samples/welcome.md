# Kitchen sink

Every feature of the platform in one workspace. Open the files below, or use the menus.

**Documents**

- [An offer in Word](documents/roof-offer.docx): change it here, then see its versions (Versions… in its menu).
- [A budget in Excel](documents/budget.xlsx), [slides](documents/plan.pptx), [a manual in PDF](documents/stove-manual.pdf), [a form to fill in and sign](documents/sweep-order.pdf) (PDF, in its menu), [a picture](documents/cabin.png) (Picture, in its menu). Each text can be saved as a PDF or a Word file, in its menu too.
- The budget or [the temperatures](data/temperatures.csv) as tables: Query with SQL, in the file's menu. [A page made of queries](documents/budget.sql): Show as a Page, in its menu.
- [A diary in Markdown](cabin/diary.md), beside its preview, or as rich text: Open With, in its menu.
- [A map with places and a layer on it](documents/trip.map.json). Its streets come from a base map that you download once: View, Files, Base Maps, then Paris.

**A table as a chart**

```view
command: org.statewalker.charts/chart
args: { file: data/temperatures.csv, kind: line, x: month, y: [day, night], title: "At the cabin, °C" }
```

**Projects**

- `web`: an app that builds and runs as you type, with its tests. It is in the Preview.
- `lab`: a site of notebooks, with a form, a script behind it and data asked in SQL. Choose it in the Preview and build it; the first build takes about a minute.
- `tools`: scripts, with their runs, schedules and data. View, Scripts. [A page with a search and forms](tools/supplies.sql) that change its data: Show as a Page, in its menu.

**Folders**

- History: Git in the place Build, then Make it a repository.
- A copy in another storage: a folder's menu, Synchronize With…

**Assistant, wikis, processes**

- Chats, beside the Preview, once you choose a model in Settings.
- View, Wiki asks questions of your files and shows where each answer comes from.
- View, Processes starts processes with steps and requests, and opens their debugger.

These files are yours: change or delete them.
