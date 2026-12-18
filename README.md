# Branchlog

**A local-first desktop notebook that remembers where each task came from.**

Start with today's checklist. When a task leads to another, branch it to the right. When the same work takes another day, carry it forward. Yesterday's page stays intact, and the Concept Map shows how the work unfolded.

![Branchlog daily canvas with a podcast checklist, two margin notes on the left, and follow-up tasks on the right](docs/screenshots/daily-canvas.png)

*Daily canvas, light theme. The screenshots use a fictional podcast project and sample comments.*

## Follow a task across days

Suppose you recorded a beehive for a podcast. **Mix the opening scene** is a new task that came out of that recording. If the mix is still unfinished tomorrow, it's the same task, not another follow-up.

| What happened | In the notebook | On the map |
| --- | --- | --- |
| One task led to another | Click the branch dot or press `Alt+Enter`. Use `Ctrl/Cmd+K` to branch from an earlier day. | A solid arrow points to the new task. |
| Work continued the next day | Unfinished tasks carry forward automatically by default. Turn this off in the menu, or let an individual task go. | A days badge groups the copies. Expand it to see the dashed link between them. |

![Dark Concept Map showing four days of podcast production, with solid arrows for follow-ups and a dashed line between two copies of Mix the opening scene](docs/screenshots/concept-map.png)

*Concept Map, dark theme. Open it with `Ctrl/Cmd+M`. Select a task to return to its page, or use `Ctrl/Cmd+K` on the map to find it.*

## Working in the notebook

- **Write:** Press `Enter` for a new task or `Shift+Enter` for a line break. Add a note under the date for context that doesn't need a checkbox.
- **Arrange:** Drag and resize branches on the canvas. Paste or drop images, then resize or crop them without changing the original image.
- **Review:** Open **Calendar** from the menu to see which days you completed work. Click a day to reopen its page.
- **Customize:** Open Theme Lab with `Ctrl/Cmd+Shift+T` to adjust the light and dark palettes.

## Run from source

Branchlog is in development. The notebook works offline without an account or a model. Installers and one-file notebook import/export are not available yet.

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
3. Turn on **Enable margin comments**. Suggestions appear on the left. For a specific question, use **Ask AI** in a branch. Select a phrase to keep it visible and hide the rest of the answer.

Under **Project briefs**, link Markdown files and reference them with `@` in a task or day note. Branchlog reads the linked files but does not edit them. Model responses stay separate from your writing.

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
