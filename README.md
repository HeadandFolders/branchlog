# Branchlog

**AI-powered project management software that runs on your desktop.**

Break a project into connected branches on an infinite canvas. As you plan, a local AI model can ask for missing details or suggest smaller steps **without waiting for you to prompt it**. Open the Concept Map to see how today's work connects to the original goal.

![Branchlog's project canvas with AI comments on the left, a podcast production plan in the center, and smaller steps branching to the right](docs/screenshots/daily-canvas.png)

*The daily canvas in light mode. Both screenshots use a fictional podcast project and sample comments.*

## AI feedback as you plan

Once you [enable margin comments](#optional-connect-lm-studio), the model can leave a short note beside an entry when you pause typing. It can ask you to define a vague goal or suggest breaking a large task into smaller steps. For example:

| You write | The model might ask |
| --- | --- |
| Improve the podcast intro | Should the intro be shorter, or is the narration hard to hear over the music? |
| Publish the first episode | Would it help to split this into a final audio check, guest approval, and scheduling the release? |

The model can stay silent when an entry is already clear. It never rewrites your plan or creates tasks for you. Reply in the margin, turn a suggestion into a branch yourself, or use **Ask AI** in a branch when you want a direct answer.

## Trace a project from the first idea to delivery

For a podcast episode, the interview, sound recording, and cover art can develop in parallel. The Concept Map shows where each branch began and which work continued across days. For example, **Mix the opening scene** follows **Record the hive at dawn**. If the mix takes two days, both days belong to the same task.

| What happened | On the daily canvas | On the map |
| --- | --- | --- |
| One task led to another | Click the branch dot or press `Alt+Enter`. Use `Ctrl/Cmd+K` to branch from an earlier day. | A solid arrow points to the new task. |
| Work continued the next day | Unfinished tasks carry forward automatically by default. Turn this off in the menu, or let an individual task go. | A days badge groups the copies. Expand it to see the dashed link between them. |

![Dark Concept Map showing four days of podcast production, with solid arrows for follow-ups and a dashed line between two copies of Mix the opening scene](docs/screenshots/concept-map.png)

*Concept Map, dark theme. Open it with `Ctrl/Cmd+M`. Select a task to return to its page, or use `Ctrl/Cmd+K` on the map to find it.*

## Plan and review your work

- **Set the day's focus:** Add a goal or decision under the date. Press `Enter` for a new task or `Shift+Enter` for a line break.
- **Organize the canvas:** Drag and resize branches. Paste or drop reference images beside the work they inform, then resize or crop them without changing the originals.
- **Review progress:** Open **Calendar** to see when you completed work. Click a day to revisit its plan and notes.
- **Customize:** Open Theme Lab with `Ctrl/Cmd+Shift+T` to adjust the light and dark palettes.

## Run from source

Branchlog is local-first. You can plan and track projects offline without an account or a model. The app is in development; installers and one-file import/export are not available yet.

Use **Node.js 24** and npm. From a terminal:

```sh
git clone https://github.com/HeadandFolders/branchlog.git
cd branchlog
npm ci
npm run dev
```

The install script rebuilds `better-sqlite3` for Electron. If compilation fails, the script checks for a compatible prebuilt binary. If none is available, install a C++ toolchain (on Windows, Visual Studio Build Tools with **Desktop development with C++**) and retry.

## Optional: connect LM Studio

1. Load a model in LM Studio and start its local server.
2. Open **AI margin** with `Ctrl/Cmd+,`. Check the server address (default `http://localhost:1234/v1`) and choose **Test connection**.
3. Turn on **Enable margin comments**. By default, Branchlog waits for a 2.5-second pause in typing before requesting feedback on an eligible entry in the main list.

To give the model project context, link Markdown files under **Project briefs** and reference them with `@` in a task or day note. Branchlog reads the linked files but does not edit them. You can select a phrase in a response to keep it visible and hide the rest.

**Privacy:** Margin comments are off by default. AI requests send relevant notebook text and selected brief context to the configured server. Keep the server on `localhost` if you want that context to stay on this computer.

## Architecture

Branchlog uses Electron and TypeScript, with React Flow for the canvas, Zustand for UI state, and SQLite for persistence. The renderer uses a typed preload bridge. The main process validates requests, owns the database, and talks to LM Studio.

- **Day reads:** Tasks, comments, and replies travel together in one request. Three bulk queries avoid a database lookup per task. The [read benchmark](tests/ai-perf.spec.ts) isolates database time from rendering.
- **Map startup:** The Concept Map and its Dagre layout engine load only when the map opens. React Flow renders the visible nodes, and dragging a node saves its position once, on release.
- **Editing:** Text changes appear immediately. Writes are batched after 200 ms, with pending edits flushed when switching days or closing the window.

See [Architecture](ARCHITECTURE.md) for the data model and process boundaries.

### Local files and backups

The notebook lives in Electron's user data directory: `%APPDATA%\branchlog` on Windows, `~/Library/Application Support/branchlog` on macOS, or `~/.config/branchlog` on Linux by default.

The app keeps the seven most recent daily database backups in `backups/`. **Images are separate files.** To make a complete manual copy, close Branchlog and copy the entire user data directory, including `branchlog.sqlite` and `images/`. Keep any linked Markdown briefs separately.

### Development commands

| Command | Purpose |
| --- | --- |
| `npm run dev` | Launch Electron with renderer hot reload. |
| `npm run build` | Compile main, preload, and renderer into `out/`. This does not make an installer. |
| `npm run typecheck` | Check both TypeScript projects. |
| `npm run lint` | Run Oxlint. |
| `npm test` | Build and run Playwright. The Electron launcher currently targets Windows; AI tests use a mock server. |
