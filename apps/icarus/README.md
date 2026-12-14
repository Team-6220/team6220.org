# Icarus (`/apps/icarus`)

Tasks and the team Gantt chart. It replaces the Gantt chart Google Sheets (one per season). The plan and the reasons
behind it are in [Operations Icarus](https://github.com/Team-6220/team6220.org/wiki/Operations-Icarus). It is built
to the design (`S_ica_*` in the apps redesign), and each screen is its own address and menu item.

## Screens

| Screen | Address | What it is |
| --- | --- | --- |
| Gantt chart | `/apps/icarus` | The design's grid: a column per day, tasks grouped under each subteam, projects as boxes below them, milestones as ◆ rows, events, today, weekends and breaks. Drag a bar to move it, drag an end to resize it, click it to change its status, click an empty spot to add a task. **Import** (old CSV or XLSX sheets, `.icarus`) and **Export** (the sheet's CSV, `.icarus`, print) |
| Kanban board | `/apps/icarus/board` | Columns by status, subteam, person or label. Drag a card to change it |
| Tasks | `/apps/icarus/all` | Season tasks, each project's tasks and tasks with no dates, with search, filters and Open/Closed |
| Task | `/apps/icarus/task?t=<id>` | One task like a GitHub issue: Markdown description with `@person`, `t14`, `p3` and `#41` mentions, attached files in Drive, comments, labels, dates, relationships, the GitHub issue, materials (tick when received) and parts being made. `?new=1` starts a new one |
| Log | `/apps/icarus/log` | Everything started, done, edited, commented on, reopened or cancelled, by day, with the days a task took |
| Projects | `/apps/icarus/projects` | The list shared with Production and BOM, each with a colour. Leads create and edit them and connect a GitHub repository |
| People | `/apps/icarus/people` | Everyone's subteams and GitHub username. Members pick their own; Leads and Mentors change anyone's |
| Plan the season | `/apps/icarus/plan` | Seasons, events (looked up by code on The Blue Alliance), milestones and templates (Leads) |

**Who can change what.** Leads can change anything. Members can move, resize and change the status of tasks they own
(and ones they made); Guests can only look. Projects, milestones, events, seasons and templates are Lead-only on the
server. Tasks are written straight to Wix by members, like Inventory items, so "only owners and leads can edit a task"
is a rule of the screen, not of the server.

## Where things are

```
apps/icarus/src/
  Icarus.tsx     signs the person in, loads everything once (shared.tsx), and shows the screen the address names
  shared.tsx     the loaded data every screen gets: tasks, people, projects, the season, how to run a change
  Gantt.tsx      the chart (all the numbers come from icarus.buildGantt)
  exchange.ts    the Import and Export buttons
  Board.tsx  Tasks.tsx  Log.tsx  Projects.tsx  People.tsx  Plan.tsx
  TaskPage.tsx   the task page; TaskSide.tsx is its right-hand column
  Editor.tsx     the Markdown editor (toolbar, mentions, attachments); Markdown.tsx draws the text
  labels.ts      a label's colour comes from its name
  Menu.tsx       "Export ▾" and "+ New ▾"
  icarus.css
packages/data/src/icarus/
  index.ts       the functions the screens call
  gantt.ts       works out the chart: days, groups, projects, bars, events, breaks
  log.ts         builds the Log from the history and the comments
  exchange.ts    reads old sheets (CSV, XLSX) and writes and reads .icarus files
  templates.ts   templates and the two built-in ones
  dates.ts       date arithmetic on "yyyy-mm-dd" text
  mock.ts        demo data and the demo copy of the server rules
packages/data/src/ops/server/icarus.ts   Lead-only planning changes, and the task file upload and download
```

Attached files go to the team's Drive through the Files helper (`backend/apps-script/files`, its `icarus` area).

## Run it

```sh
pnpm dev                                 # http://localhost:4321/apps/icarus  (demo data, signed in as a lead)
pnpm --filter @team6220/data test        # the chart's numbers, the Log, import and export, templates, the planning rules
```

Add `?demo=member`, `lead`, `mentor`, `supervisor`, `pending` or `signed-out` to see each role. The demo season
always starts three weeks before today, so the chart shows done, running, overdue and upcoming tasks.

## Going live

See [Operations Setup](https://github.com/Team-6220/team6220.org/wiki/Operations-Setup).
