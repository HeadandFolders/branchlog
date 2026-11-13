# Branchlog — agent handoff

Facts below are from the working tree on 2026-11-13 (code, tests, `package.json`, `package-lock.json`, git). `README.md` still says Phase 2 and that images come later. That is stale. Anything not confirmed is marked **unverified**.

## 1. Project in 5 lines

Branchlog is a local-first desktop notebook (Electron + React + TypeScript). Each day is checkbox tasks on an infinite canvas; a branch dot grows same-day work to the right, with arrows.

Two different cross-day links are in progress. **Carry** copies the same unfinished task onto a later day (`carriedFromId`, same `chainId`). **Branch** creates a new task on today from an earlier one (`parentId`). LM Studio margin comments are built (Phase 6 / Stage 6), and so is the activity calendar. The Concept Map is built too: a third view (`Cmd/Ctrl+M`) that draws one node per chain with an "N days" badge, expands into the per-day copies, and draws the two links differently — solid branch arrow, dashed carry line. It now reads as a mind map: chains can be gathered under a topic hub (right-click a node → "Add to topic"), the toolbar switches between Mind map and the old Timeline columns, a row nobody typed into never becomes a node, the unassigned chains sit in one block labelled "Unsorted", and "Organize with AI" offers topics for those chains as dashed spokes that become rows only if the person accepts. Pasted images are built (Phase 5).

The AI talks to LM Studio at the address the user configures (`http://localhost:1234/v1` by default), comments in the left margin, answers an explicit Ask AI in a right-side branch, proposes topics for the chains nobody filed on the concept map, and never edits the user's text. `src/main/lm-studio.ts` is the only code that opens a socket; the renderer never fetches. Comments are off until the user turns them on in the AI settings panel (Ctrl/Cmd+comma), and the map's "Organize with AI" is off with them. A project is a markdown brief the person links in that same panel, under "Project briefs", and the name typed there is what `@name` answers to in a task row or in the note under the date; the app only ever reads such a file and can never write to it.

Data stays in SQLite under the app user-data folder, with a daily backup that keeps 7 copies (`src/main/backup.ts`).

## 2. Stack and commands

App version `0.1.0`. Versions are the lockfile, not the `^` ranges.

| Package | Locked |
|---|---|
| electron | 45.2.3 |
| electron-vite | 6.0.0 |
| vite (via electron-vite) | 8.3.6 |
| react / react-dom | 19.3.1 |
| typescript | 7.0.2 |
| @xyflow/react | 12.12.1 |
| zustand | 5.1.0 |
| better-sqlite3 | 13.0.3 |
| tailwindcss | 4.3.5 |
| @playwright/test | 1.65.0 |
| oxlint | 1.92.0 |
| date-fns | 4.4.0 |
| lucide-react | 1.70.0 |
| @dagrejs/dagre | 3.1.3 (pulls @dagrejs/graphlib 4.0.6) |

| Command | What it does |
|---|---|
| `npm install` | Installs, then `postinstall` → `scripts/rebuild-native.cjs` |
| `npm run dev` | `electron-vite dev` |
| `npm run build` | Compile main, preload, renderer to `out/` |
| `npm run typecheck` | `tsc --noEmit` for node and web projects |
| `npm run lint` | `oxlint` |
| `npm test` | Same as `test:e2e`: `electron-vite build` then Playwright |
| `npm run test:e2e` | The only test script |

There is no `package` script and no electron-builder config. Windows, macOS, and Linux installers are not set up. `scripts/measure-first-paint.mjs` can copy the Electron dist, asar-pack `out/`, and rename `electron.exe` to `Branchlog.exe` for timing. It hardcodes `win32-x64`. That is a measurement harness, not Phase 7.

The renderer hot-reloads under `npm run dev`. Main (`src/main`) and preload (`src/preload`) do not hot-reload into the page. Tests set `ELECTRON_RENDERER_URL` empty and launch the built app, so they only see a fresh `electron-vite build` (the test script does that build).

`better-sqlite3` must match Electron's ABI. `postinstall` runs `electron-rebuild -f -w better-sqlite3`. If the compile fails and `prebuilds/<platform>-<arch>.node` exists, the script keeps that N-API prebuild and exits 0. This checkout's path contains spaces; compiling from source is unreliable here. Electron can load the prebuild without a C++ toolchain.

A production build replaces `src/shared/clock.ts` with `src/shared/clock-off.ts` (`electron.vite.config.ts`). Dev and `npm test` keep the real `clock.ts`, which honors `BRANCHLOG_NOW`.

## 3. File structure

```
src/main/                 Electron main. Only process that opens SQLite.
  index.ts                Window, boot, user-data override
  schema.ts               CREATE TABLE text. database.ts applies it
  database.ts             Task queries
  migrate.ts              Older tables, carry columns, chain index, orphan cleanup
  task-row.ts             Shared SELECT column list and row mapping
  validate.ts             Every IPC payload is parsed here
  ipc.ts                  Channel registration
  day-sync.ts             Replace one day's rows (undo), including carry links
  task-tree.ts            Delete and restore. The SQL is in task-delete.ts
  task-delete.ts          Delete descendants, relink the carry chain, restore
  carry.ts                Copy unfinished tasks forward. dropTask and undropTask are wired to `tasks:setDropped`. Also reads and writes the `autoCarry` row
  carry-skips.ts          The `carrySkips` rows: one per (chain, date) whose copy the user deleted. Recorded in the delete transaction, cleared by the restore, moved when a chain is re-keyed
  integrity.ts            Read-only check that no task points at a missing chainId / carriedFromId / parentId, one copy per chain per date, the key is the earliest copy, no skip outlives its chain
  carry-schedule.ts       Run carry at startup, focus, resume, and local midnight. carryOnDemand runs it when autoCarry is switched on
  carry-link.ts           Keep carriedFromId valid when a copy is deleted
  continuation.ts         New task on today from an earlier parent
  images.ts               Paste PNG, list the day's images
  map-data.ts             One read: every task with its map position and derived state, plus the topic state. One transactional write of mapPositions. loadMapData is also how ai-organize.ts reads the notebook, so map:load stays the page's only data source
  topic-store.ts          The only reader/writer of topics, chainTopics, topicPositions, topicDismissals. create/rename/delete/assign/replace + hub points + remembering a refused suggestion
  topic-chain.ts          moveTopicKeys when a chain is re-keyed (assignment and dismissals travel); pruneTopicLinks at boot
  layout-save.ts          Positions after separation settles
  settings.ts             autoSeparate, swipeToPan, highlightCarried, mapExpandChains, mapLayout, briefsMaxChars
  theme-store.ts          settings.theme JSON
  menu.ts                 System menu. Several items are disabled
  context-menu.ts         Edit + spelling context menu
  security.ts             CSP and webPreferences hardening
  backup.ts               Daily SQLite copy, keep 7
  window-state.ts         window-state.json
  ai-settings-store.ts    The `settings.ai` row. Only main reads or writes it
  lm-studio.ts            The only outbound network call in the app: /models and /chat/completions
  ai-store.ts             aiComments / aiReplies queries, the per-day left-comment cap, restore and replace
  ai-comment.ts           One automatic left comment: context, prompt, parse, save
  ai-ask.ts               An explicit Ask AI answer inside a right-side branch
  ai-organize.ts          The map's topic batch: unassigned chains read through map-data, numbered rows out, suggestions back — writes nothing
  ai-context.ts           Bounded day and lineage context: 5 ancestors, 30 tasks, 2000 chars
  ai-prompts.ts           The comment, ask, reply and organize system prompts (each with its no-thinking variant) and the message builders
  ai-parse.ts             Model JSON in, text or null out, with length caps. Also the numbered organize rows back to chainIds, and the dismissal key
  ai-validate.ts          Payload parsing for the AI request channels
  ai-flight.ts            One 'auto' slot plus one shared 'user' slot; a newer request aborts the older
  ai-request-ipc.ts       ai:requestComment, ai:ask, ai:reply, ai:cancel, ai:organize
  briefs.ts               The only reader of a brief file: link a folder or picked files, re-read, summary, rename. Never writes one
  ai-brief-context.ts     The reference block in front of the notebook text, the day note's refs, the two budgets
  day-note.ts             The one note a date carries. Blank is no row, 2000 chars is the cap
  project-ref.ts          Is this brief id still linked. The whole of a binding's validity
  ai-project.ts           Which project an answer belongs to, decided from the notebook, and when to hold instead of guessing
src/preload/              Only file that may call ipcRenderer / contextBridge
  index.ts                window.branchlog
  theme-boot.ts           Sync theme read, style tag before first paint
src/renderer/src/         React page. Talks to the notebook only via window.branchlog
  main.tsx                Mounts App
  App.tsx                 Shortcuts, menu actions, error boundary. Installs the AI trigger and settings shortcut
  temp-first-paint.ts     Startup probes. Still in the tree
  components/             One component per file. Daily canvas is DailyCanvas.tsx
                          Also EarlierSearch.tsx, ContinuationMark.tsx
                          Concept Map: ConceptMap.tsx, MapNode.tsx, MapTopicNode.tsx, MapToolbar.tsx,
                          MapLegend.tsx, MapDateLabels.tsx, MapUnsortedLabel.tsx,
                          MapTopicDialog.tsx, MapTopicSwatches.tsx, MapProposals.tsx
                          AI: AiCommentNode.tsx, AiCommentBody.tsx, KeepHideText.tsx, AiThinkingDots.tsx,
                          AiResolvedMarks.tsx, AiStatusNote.tsx, AiSettings.tsx, BranchAi.tsx
                          Briefs and the day note: BriefsPanel.tsx, BriefNameField.tsx, BriefAutocomplete.tsx,
                          BriefPicker.tsx, ProjectChip.tsx, ProjectHoldAction.tsx, DayNote.tsx
  lib/                    Non-component helpers. Map: map-shortcut.ts, map-keyboard.ts, map-search-bridge.ts
                          AI: ai-trigger.ts, ai-trigger-install.ts, canvas-ai.ts,
                          keep-ranges.ts, keep-selection.ts, ai-settings-keys.ts
                          Briefs: brief-complete-keys.ts (the document listener behind the @ list), caret.ts
  store/                  useNotebook and the write queue. Map: map.ts (graph, expansion set, topics + hub drag, pending suggestions, undo).
                          AI: ai-comments.ts, ai-settings.ts, ask-ai.ts
                          Briefs: briefs.ts (the one list), brief-complete.ts (the open @ list), day-note.ts, project-holds.ts
  styles/globals.css      Color tokens actually painted
  styles/theme-lab.css    Theme Lab panel
  styles/concept-map.css  The map canvas, pills, badges, links, legend, date labels
  styles/map-proposals.css The offered-topic spokes and the suggestion panel
  styles/ai-comments.css  The left comment node
  styles/ai-chat.css      Selectable chat text, keep highlighting, the resolved dots
  styles/ask-ai.css       The right-side Ask AI control and its answer
  styles/ai-settings.css  The AI settings panel
  styles/briefs.css       The Project briefs section, its badges and its pickers
  styles/brief-complete.css The @ list
  styles/day-note.css     The note under the date
src/shared/               Types and dates. No Electron, no React
  types.ts                Task, images, IPC shapes, type guards
  dates.ts                localDateKey, addDays, next local midnight
  clock.ts                The only now(). Test clock
  clock-off.ts            Production now()
  task-life.ts            open / done / dropped / carried / superseded. The page does not render it yet
  separate.ts             Rectangle separation. No React, no SQL
  map-graph.ts            Tasks in, collapsed chains + typed links out, optional topic hubs. visibleMapTasks hides whitespace-only rows. No React, no SQL
  map-layout.ts           dagre date columns and the mind-map ranks around a hub, chain expansion, place-near-parent, settle without moving placed nodes
  map-topics.ts           topic- node ids, the five colors and their tokens, the name rules main and the page share
  map-proposals.ts        Turning suggestions into a drawn graph: the ghost hub, the dashed spoke, nothing stored
  theme.ts                Token list, default palettes, theme-row checks
  ai-comments.ts          AiComment shape, guards, kept-range helpers, the right-side answer types
  ai-settings.ts          AiSettings shape, defaults, parseBaseUrl, isPrivateAddress
  ai-briefs.ts            Brief shape, caps, name rules and guards. Where a refusal message the panel shows comes from
  brief-refs.ts           The @ matcher, the caret query, the candidate list, the reserved request marker
  day-note.ts             Note shape, its 2000-char cap, its guards
  ai-budget.ts            The reserve held back from the loaded context for max_tokens
  project-attribution.ts  Which briefs can answer for a row, and the hold cap (3 per day)
tests/                    Playwright. launch.ts is the shared app launcher, mock-lm-studio.ts the fake LM Studio
scripts/rebuild-native.cjs
scripts/measure-first-paint.mjs
```

Renderer components: `DailyCanvas.tsx` (React Flow), `MainListNode.tsx`, `BranchNode.tsx`, `TaskBullet.tsx`, `ImageNode.tsx`, `DateHeader.tsx`, `DayNote.tsx`, `TopBar.tsx`, `DeleteNotice.tsx`, `ThemeLab.tsx`, `ThemeLabTools.tsx`, `ThemeTokenList.tsx`, `CalendarView.tsx`, `ConceptMap.tsx` (React Flow, lazy), `MapNode.tsx`, `MapTopicNode.tsx`, `MapToolbar.tsx`, `MapLegend.tsx`, `MapDateLabels.tsx`, `MapUnsortedLabel.tsx`, `MapTopicDialog.tsx`, `MapTopicSwatches.tsx`, `MapProposals.tsx`, `AiCommentNode.tsx`, `AiCommentBody.tsx`, `KeepHideText.tsx`, `AiThinkingDots.tsx`, `AiResolvedMarks.tsx`, `AiStatusNote.tsx`, `AiSettings.tsx`, `BriefsPanel.tsx`, `BriefNameField.tsx`, `BriefAutocomplete.tsx`, `BriefPicker.tsx`, `ProjectChip.tsx`, `ProjectHoldAction.tsx`, `BranchAi.tsx`.

Store: `notebook.ts` (open day, plus `continuations`), `history.ts` (undo, `recordCarry`, `pushMapHistory`), `carry-sync.ts`, `continuation.ts`, `images.ts`, `task-size.ts`, `preferences.ts` (also `mapExpandChains` and `mapLayout`), `layout-commit.ts`, `layout-bridge.ts`, `delete-task.ts`, `delete-notice.ts`, `removed.ts`, `view.ts` (`daily` | `calendar` | `map`), `map.ts` (the map graph, the per-chain expansion set, the topics and hub points, the suggestions still on the table, drag, re-arrange, undo restore), `ai-comments.ts` (saved comments, answers, replies, kept ranges), `ai-settings.ts` (the settings row plus the panel), `ask-ai.ts` (the transient explicit request only), `briefs.ts` (the one brief list), `brief-complete.ts` (the open `@` list over a row or the note), `day-note.ts` (the open day's note, its only writer), `project-holds.ts` (the rows waiting to be asked which project). Styles: `continuation.css`, `day-note.css`, `briefs.css`, `brief-complete.css`.

| Cross-cutting thing | Where it lives |
|---|---|
| Focus a new field | `focusRequest` / `focusAt` on `useNotebook`. `useTaskFieldFocus` in `lib/field-focus.ts` applies it via `lib/focus-field.ts`. Creates set the request inside `createTask` / `createBranch` (and `store/continuation.ts`), with `anchor: true`. A pending request also asks `lib/reveal-viewport.ts` to pan at the current zoom; that is the only call site, and no create path pans by itself. An `anchor` request parks the new row on the writing line (60% of the pane below its top), any other request only slides the row inside the screen, and a row already at its target leaves the canvas untouched. |
| Create a task | Not one function. Main-list rows: `useNotebook.createTask` → `tasks.createSync`. Same-day branches: `useNotebook.createBranch` → `tasks.createBranchSync`. A new task from an earlier day: `store/continuation.ts` → `tasks:createContinuation`. Callers: `lib/task-keys.ts` (Enter), `lib/new-task.ts` (Ctrl/Cmd+N), `lib/branch-from.ts` (dot and Alt+Enter; an earlier day calls the continuation path). The renderer mints ids with `crypto.randomUUID()`. Carry copies are minted in `src/main/carry.ts`, not in the renderer. |
| Today's date | `now()` in `src/shared/clock.ts`, `localDateKey()` in `src/shared/dates.ts`. The header uses `lib/today.ts` (midnight, focus, wake on `clock:resume`). |
| Undo / redo | `src/renderer/src/store/history.ts`. Dropped when the day changes. Theme Lab undo is separate, in `lib/theme-engine.ts`. |
| Color tokens | Painted defaults in `styles/globals.css`. Saved theme and the token list in `src/shared/theme.ts`. Hex outside `globals.css`, `theme-lab.css`, and `theme.ts` fails `tests/theme-source.spec.ts`. |
| AI requests | Main owns every LM Studio call. `src/main/lm-studio.ts` is the only `fetch` in the app. `src/main/ai-flight.ts` holds one `auto` slot and one shared `user` slot, so a newer request aborts the older and a reused id cannot revive it. Prompts are in `ai-prompts.ts`, JSON parsing in `ai-parse.ts`. The map's topic batch is `ai:organize` → `src/main/ai-organize.ts`, which reads the notebook through `loadMapData` rather than through the page, numbers its rows instead of sending uuids, and answers with suggestions only. The page never fetches and never re-implements any of it. |
| AI text selection and Keep | `KeepHideText.tsx` with `lib/keep-ranges.ts` (merge, clamp, UTF-16 offsets) and `lib/keep-selection.ts` (offsets to a DOM range and back). Saved as `aiComments.keptRanges`; only the debounced write in `store/ai-comments.ts`. Nothing else the AI does may move focus or the caret. |
| A project and its `@` name | A project is one `aiBriefs` row: a linked markdown file plus the name the person typed for it. The panel (`components/BriefsPanel.tsx`, inside `AiSettings.tsx`) links through `briefs:linkFolder` / `briefs:linkFiles`, switches `briefs:setEnabled` / `briefs:setAlwaysInclude`, re-reads, renames (`briefs:setName` → `renameBrief` in `src/main/briefs.ts`) and removes; every row of it comes from `briefs:list`, and only main ever opens the file. Typing `@` in a task row or in the day note opens the candidate list (`components/BriefAutocomplete.tsx` over `store/brief-complete.ts`, keyed by `lib/brief-complete-keys.ts`); a choice inserts text at the caret through the field's own store and nothing else. A row's mention becomes `tasks.projectId` (`projectRefForText`, `src/shared/brief-refs.ts`); the note's mentions bind no row and are matched again in main when a prompt is assembled (`src/main/ai-brief-context.ts`). `@r` is the reserved request marker and is offered in rows only. |
| The Concept Map | `components/ConceptMap.tsx` (lazy import in `App.tsx`) over `store/map.ts`, which is the only reader of `map:load` and the only writer of `map:savePositions` and the `topics:*` channels. Chains, hubs and links come from `src/shared/map-graph.ts`, positions from `src/shared/map-layout.ts` (`layoutMapGraph` = date columns, `layoutMindMapGraph` = ranks around a hub; `railPoint` puts a hub on the left rail in timeline shape), and the shared topic helpers — `topicNodeId`, `topicColorToken`, the name rules — from `src/shared/map-topics.ts`. `map:load` is the map's only data source: it returns tasks with their points and derived states, plus topics, `chainTopics` and `topicPositions` in the same read. Whitespace-only tasks are filtered by `visibleMapTasks` in that read, so an empty row is never a node and never gets a point written. Pan and zoom reuse `lib/canvas-navigation.ts` with the same `swipeToPan` setting; zoom stays inside React Flow's viewport transform, so `webContents.getZoomFactor()` never moves. The shortcut is `lib/map-shortcut.ts`, the node keys `lib/map-keyboard.ts`, the Ctrl/Cmd+K bridge `lib/map-search-bridge.ts`. Opening a day reuses `goToDate` + `focusAt`; the map reads no task rows from `useNotebook`. Activating a hub is the one exception to that exit — it opens the topic dialog instead. An offered topic is drawn before it is filed: `applyProposals` in `src/shared/map-proposals.ts` hangs each suggestion off the real hub when that topic exists and off a name-keyed ghost hub when it does not, `MapProposals.tsx` is the Accept / Dismiss / "Accept all" list, Accept is the ordinary `topics:assign` or `topics:create` and Accept all is one `topics:replace` (so one undo for the batch), while Dismiss is the only write `topics:dismiss` makes — a `topicDismissals` row that keeps that pair out of every later batch. `expansionPoints` takes the layout mode: an opening chain keeps its spot and lays its earlier copies along the date columns in Timeline, or trails them one column pitch to the left in Mind map. |

`nodeTypes` is a module-level constant in `DailyCanvas.tsx`, and the same in `ConceptMap.tsx`. Node `data` is `{}`. Daily nodes read the task from the store; map nodes read their node from `useMap`.

Several files are already past the ~300-line guide: `notebook.ts`, `history.ts`, `globals.css`, `MainListNode.tsx`, `DailyCanvas.tsx`, `concept-map.css` (383), `ConceptMap.tsx` (329), `tests/map.spec.ts` (870). Put new behavior in a new file.

## 4. Architecture

Renderer → `useNotebook` (or `useImages`) → `window.branchlog` (preload type-checks the reply) → `ipc.ts` → `validate.ts` → `database.ts` / `images.ts` / `task-tree.ts` → SQLite. The row comes back the same way. Creates wait for SQLite and show the row the database returned. Text, position, and branch size update the store immediately and write after 200ms. A failed text save is tried once more (800ms), then the store shows an error. Checking a box waits for IPC and rolls the store back on failure. Closing the window calls `flushPendingSync`.

Dragging does not write. `onNodeDrag` does not call `window.branchlog`. `onNodeDragStop` calls `updatePosition` once. Resize of a branch is the same: size is recorded on pointer-up, then the 200ms write in `task-size.ts`. The Concept Map is the same shape on its own tables: `onNodeDragStop` calls `useMap.moveNode` once, and `moveNode` is the only drag-path writer of `mapPositions` (task nodes) and of `topicPositions` (hub nodes, through `topics:savePositions`). Pan, zoom and expand write nothing.

The map is the third view and the only lazy chunk in the renderer: `App.tsx` imports `ConceptMap.tsx` with `lazy()` and mounts it only when `useView` says `map`, so a startup run never parses dagre. One `map:load` round trip brings back every task with its saved position and its derived chain state, plus the topics, the chain assignments and the hub points (`src/main/map-data.ts`, one `SELECT … LEFT JOIN mapPositions` plus `deriveChainStates`, then `listTopicState()`); the page does not ask per node, and there is no second map data source. `visibleMapTasks` drops a task whose text is only whitespace before anything else, so an empty row is not a node, a collapsed chain takes the text and state of its latest non-empty copy, an all-empty chain is omitted, and `buildMapGraph` skips any link that would point at a dropped row. `buildMapGraph` collapses each `chainId` to one node with an "N days" badge and, when there are topics, adds one hub node per topic keyed `topic-<id>` plus one `topic` link from the hub to each chain that answers to it — drawn thin, muted and with no arrowhead, while branch and carry links are unchanged. `layoutMapGraph` puts the chains it has never seen into date columns; `layoutMindMapGraph` ranks them around their hub, and unassigned chains sit in one block by an "Unsorted" label with no hub. `store/map.ts` owns the expansion set for the session, the points, the topic state and the open dialog, and the one write per drag or "Re-arrange"; undo goes through the same `history.ts` stack as tasks, via `pushMapHistory` / `pushTopicHistory` and `setMapRestorer` / `setTopicRestorer`, and a topic undo replaces all three tables in one `topics:replace`. The map takes no task rows from `useNotebook` and writes nothing to `tasks`. Its one shared path is leaving the map: clicking a node calls `goToDate` plus `focusAt`, the same day-opening the calendar uses; activating a hub is the exception — it opens the topic dialog. The daily canvas never reads `mapPositions` or `topicPositions`.

AI is the same shape with one addition: `window.branchlog.ai` → `ipc.ts` / `ai-request-ipc.ts` → `validate.ts` + `ai-validate.ts` → `ai-store.ts` / `ai-comment.ts` / `ai-ask.ts` → SQLite, and `lm-studio.ts` for the network. A comment or answer comes back on an async reply, so the page paints without waiting for the model. Nothing at boot touches the network: main does no AI work until the page asks, and the page asks only when `enabled` is on and typing has paused (`lib/ai-trigger.ts`, 12 characters minimum, `pauseDelayMs` default 2500, `maxCommentsPerDay` default 30 counted on `side = 'left'` only). The trigger comments on main-list rows only, and never on a done or let-go task. Closing the window flushes pending kept-range writes.

`branchlog.sqlite` is `app.getPath('userData')/branchlog.sqlite`. WAL, foreign keys on. Tests pass `--branchlog-profile` / `BRANCHLOG_USER_DATA` and must keep doing that.

| Table | Key columns | Used by the app |
|---|---|---|
| `tasks` | id, text, done, dateCreated, dateCompleted, parentId (cascade), x, y, width, height, side (`main` \| `right`), orderIndex, carriedFromId, chainId, droppedAt | Yes. `x`/`y`/`width`/`height` are the daily canvas. Main list ignores size. Unique `(chainId, dateCreated)`. `chainId` defaults to the row id via trigger `tasks_fill_chain`. |
| `images` | id, dateKey, fileName, x, y, width, height, cropLeft, cropTop, cropRight, cropBottom | Yes. File is `userData/images/<id>.png`. Crop columns are trimmed fractions; the file is never rewritten. |
| `carrySkips` | chainId, dateKey, createdAt, unique (chainId, dateKey) | Yes, by the carry engine only. One row per (chain, date) whose copy the user deleted, written in the same transaction as the delete and cleared by the restore, so the engine never recreates that day's copy. It blocks one date only: the next day carries again from the newest copy that still exists, and the window is measured from the later of the newest copy and the newest skip. `src/main/carry-skips.ts` owns every read and write; the page never touches it. |
| `settings` | key, value | Yes: `autoSeparate`, `swipeToPan`, `theme`, `autoCarry` (on unless the value is `0`), `highlightCarried` (on unless the value is `0`), `mapExpandChains` (off unless the value is `1` — the map's "Show carried copies" switch), `mapLayout` (`mind` unless the row says `timeline` — the toolbar's "Map shape" segment), `carryWindowDays` (default 14, else 0–3660), `briefsMaxChars` (default 6,000, else 500–60,000). The TopBar menu switches `autoCarry` and `highlightCarried`; the map toolbar switches `mapExpandChains` and `mapLayout`; `carryWindowDays` still has no UI. `ai` holds one JSON row, the AI settings, owned by `src/main/ai-settings-store.ts`. |
| `mapPositions` | taskId, x, y | Yes, by the Concept Map only. `src/main/map-data.ts` reads it with every task in one `LEFT JOIN`, and writes it through `map:savePositions` in one transaction — one row per drag, one per node on "Re-arrange". The daily canvas ignores it; `tasks.x`/`y` are a separate position for the same task. `taskId` is `ON DELETE CASCADE`, so a deleted task's position goes with it. |
| `topics` | id, name (unique `COLLATE NOCASE`), color (`accent-dot` \| `carried` \| `edge-ai` \| `finished-later` \| `dropped`), createdAt | Yes, by the Concept Map only. One row per hub. `src/main/topic-store.ts` owns every read and write; the page never touches the table. A color is a token name, never a hex, so a hub repaints with the theme. |
| `chainTopics` | chainId (primary key), topicId (cascade), createdAt | Yes. The assignment is per chain, not per copy, so carrying never re-declares it and one topic means the same thing on every day of that chain. `moveTopicKeys` in `src/main/topic-chain.ts` moves the row when a delete re-keys the chain, and `pruneTopicLinks` drops rows whose chain no longer has copies at boot. Deleting the topic unlinks the chains and touches no task. |
| `topicPositions` | topicId (primary key, cascade), x, y | Yes. The hub's place on the map, written on a hub drag through `topics:savePositions`, per hub on "Re-arrange", and by the undo's `topics:replace`. It is a third coordinate space: `tasks.x`/`y` stay the daily canvas and `mapPositions` stays the task node's place. |
| `aiComments` | id, taskId, side, type (`question` \| `remark` \| `correction`), text, status (`open` \| `resolved`), keptRanges, x, y, createdAt | Yes. `side` is `left` for the AI's own margin comment and `right` for an answer to an explicit ask. `src/main/ai-store.ts` owns every query; the per-day cap counts `left` only. `keptRanges` is a JSON array of UTF-16 `[start, end]` pairs, merged on write and clamped on read |
| `topicDismissals` | (chainId, topicName) primary key, createdAt | Yes, by "Organize with AI" only. One row per pair the person refused: `topicName` is stored normalized (`src/shared/map-topics.ts`), `src/main/topic-store.ts` owns every read and write, and `src/main/ai-organize.ts` filters a new batch against it. `chainId` has no foreign key — the name may never have become a `topics` row — so `topic-chain.ts` moves these rows with `moveTopicKeys` and drops them with `pruneTopicLinks`. A dismissal is not an undo entry. Never read by `map:load` or the renderer |
| `aiReplies` | id, commentId, role (`user` \| `ai`), text, keptRanges, createdAt | Yes. The chat thread under one comment. `keptRanges` trims a reply the same way a comment is trimmed |
| `aiBriefs` | id, name (unique apart from case), filePath, summary, contentHash, mtimeMs, enabled, alwaysInclude, createdAt, updatedAt | Yes. One row per linked project brief, and it is a link, not a copy: the file is only ever read, by `src/main/briefs.ts`. `name` is what a `@` mention answers to and the person edits it in the Project briefs panel (`briefs:setName` → `renameBrief`), which changes this row only — never the file, never a task's text. `tasks.projectId` points here with `ON DELETE SET NULL`, so removing a brief unbinds its rows. The two switches are what the prompt assembly reads |
| `dayNotes` | dateKey (primary key), text, updatedAt | Yes. The one note a date carries, under the date in the header. `src/main/day-note.ts` owns the table and 2,000 is the cap; a blank note owns no row. It is not a task: no checkbox, no carry, no place in the day's totals or the comment cap. A `@` in it names briefs for the day's prompts and binds no row |

Do not break:

- The renderer never opens the database, and never imports `electron`, `better-sqlite3`, `node:fs`, or `src/main`.
- The preload never runs SQL. The main process never draws the page.
- Every IPC input is validated in `validate.ts` before it reaches SQLite.
- Positions save once at the end of a drag, never per frame. Do not rebuild nodes or edges while `draggingId` is set. The same holds on the map: `moveNode` writes `mapPositions` for a task node and `topicPositions` for a hub on drag stop only.
- The Concept Map has its own data path — `map:load` for every read (tasks, states, topics, assignments, both position tables) and `map:savePositions` / `topics:*` for the writes — and no task store in common with the daily page: `ConceptMap.tsx` imports `useNotebook` only for `goToDate` and `focusAt` when a node opens its day, and reads no rows from it. `Map*.tsx` never import `dagre`; the layout lives in `src/shared/map-layout.ts`, which pulls in no React and no Electron. Nothing else may read the three topic tables, and no topic path may write `tasks`.
- A task whose text is only whitespace has no map node. `visibleMapTasks` in `src/shared/map-graph.ts` is the one filter and it runs in the main-process read, not in the renderer. Do not move it to the page, and do not write a `mapPositions` row for a task the map cannot show.
- A topic assignment is per `chainId`, so every copy of a chain answers to the same hub and a carry never copies the choice. Deleting a topic unlinks its chains; it never deletes, re-texts or re-dates a task.
- An "Organize with AI" answer writes nothing on its own. A suggestion is a `TopicSuggestion` in the map store, drawn by `applyProposals` and gone when the panel closes; only Accept (the ordinary `topics:assign` / `topics:create`) or Accept all (one `topics:replace`) reaches SQLite. A Dismiss writes its one `topicDismissals` row and nothing else. An offline host, comments off, or an unusable answer leaves one calm line in the panel and changes no node.
- The map chunk is lazy. Nothing in the startup path may import `ConceptMap.tsx` statically; `tests/map-perf.spec.ts` fails if the map's code appears in the index chunk or the first-paint band moves.
- Deleting a task deletes all descendants on every day, in one transaction, and is undoable (`task-tree.ts`, `DeleteNotice.tsx`). Images are not attached to a task, so a delete does not remove them. AI rows and `mapPositions` go away by foreign key.
- Edges are derived from `parentId`. They are not saved.
- A same-day branch is `side: 'right'` plus `parentId`, stored on the parent's `dateCreated` (`createBranch` in `database.ts`).
- A cross-day **branch** is a new row on today (`side: 'main'`, `carriedFromId` null, its own `chainId`) whose `parentId` is the earlier task (`continuation.ts`). The earlier day is not rewritten. `ContinuationMark` is the dot for that link.
- A **carry** is a copy, not a move. New id, same text, same `chainId`, `carriedFromId` points at the source row. The source stays on its day.
- Deleting a carried copy deletes that copy for that day only. The chain stays alive and carries again from the newest copy that still exists; the deleted date gets a `carrySkips` row so the engine does not write it again, and the undo removes that row. Deleting the first copy re-keys `chainId` to the next surviving copy and moves the skips with it. Only let go (`dropTask`) stops a chain for good.
- The AI never writes task text. No AI module touches `tasks.text`; comments, answers and replies live only in `aiComments` and `aiReplies`.
- A comment or answer arriving must never steal focus, move the caret, drop typed characters, or re-render the field being typed in. There is no `focus()` call anywhere in AI code.
- Only `src/main/lm-studio.ts` opens a socket. The renderer has no `fetch`. Do not add one and do not widen CSP for it.
- AI comments stay with the exact task copy they were made for and are never carried to a later day. Deleting a comment is undoable (`store/ai-comments.ts` + `ai:restoreComments`), as is deleting its task.
- A brief is a link, never a copy. Only `src/main/briefs.ts` opens the file and nothing in the app writes to one. Renaming changes that row's `name` and nothing else: the app never rewrites a task's or the note's text, so an `@oldname` still on screen stays as it was typed and simply stops matching, while the row keeps the `tasks.projectId` binding it made by id.
- The `@` list has one owner: `lib/brief-complete-keys.ts` listens on the document and `store/brief-complete.ts` writes through the field's own store — a row through `useNotebook.updateText`, the day note through `useDayNote.change`, which is also the only place the note's cap is enforced. Opening the list focuses nothing and moves no caret; no field component may grow a second copy of it.
- All painted colors come from tokens. Do not put a hex in a component.
- Task fields do not live in React Flow `data`, in a second store, or in component state.
- One owner per fact. See `ARCHITECTURE.md`.

## 5. Plan and status

| Item | Status | Evidence |
|---|---|---|
| **Phase 1. Desktop scaffold and daily page** | **Done** | Electron window, menu, SQLite, React Flow page |
| Checkbox bullets | Done | `TaskBullet.tsx`, `tests/task-editing.spec.ts` |
| Enter splits; Shift+Enter breaks the line; Backspace on an empty task deletes it | Done | `lib/task-keys.ts`, `task-editing.spec.ts`, `task-enter-focus.spec.ts` |
| Persistence per date | Done | `tasks:listByDate`, `goToDate`, restart checks in `task-branch-caret.spec.ts` |
| **Phase 2. Same-day branching** | **Done** | |
| Branch dot, branches on the right, arrows | Done | `TaskBullet.tsx` (`Branch from this task`), `canvas-graph.ts`, `BranchNode.tsx` |
| Dragging | Done | `DailyCanvas.tsx` `onNodeDragStop`; `task-undo.spec.ts` restores a moved branch |
| Resize branch nodes only | Done | `NodeResizer` only in `BranchNode.tsx`. Main list is skipped in `onNodesChange`. `task-branch-size.spec.ts` |
| Delete with descendants, undoable | Done | `task-tree.ts`, `tests/task-delete.spec.ts`, `DeleteNotice.tsx` |
| Alt+Enter | Done | `menu.ts`, `lib/branch-from.ts`, `task-enter-focus.spec.ts` |
| Collision avoidance | Done | `src/shared/separate.ts`, `tests/separate.spec.ts`, `tests/task-separate.spec.ts`. Setting `autoSeparate`, on when the row is missing |
| **Phase 3. Cross-day links and Concept Map** | **Partial** | Carry and branch are different. See the rules under this table |
| Branch: a new task from an earlier one | Done | `continuation.ts`, `EarlierSearch.tsx` (Cmd/Ctrl+K), branch dot on an earlier day (`branch-from.ts`), `ContinuationMark.tsx`, `tests/task-continuation.spec.ts`. Menu item is enabled. Same-day `createBranch` is unchanged |
| Carry: the same unfinished task onto a later day | Done | `carry.ts`, `carry-schedule.ts`, `carry-sync.ts`. Automatic copy at startup, focus, resume, and midnight. Let-go is wired (`tasks:setDropped`, `LetGoAction.tsx`). Specs: `task-carry.spec.ts`, `task-carry-marks.spec.ts`, `task-let-go.spec.ts`, `task-carry-delete.spec.ts` |
| Concept Map | Done, and now measured | Menu `Concept Map` (`CmdOrCtrl+M`, `registerAccelerator: false`) and the toolbar both open it. `src/main/map-data.ts` + `map:load` read every task with its `mapPositions` row in one query; `src/shared/map-graph.ts` collapses chains, `src/shared/map-layout.ts` lays them out with dagre; `ConceptMap.tsx` (lazy) draws it. Specs: `tests/map-graph.spec.ts` (19), `tests/map-layout.spec.ts` (14), `tests/map-proposals.spec.ts` (6), `tests/map.spec.ts` (18 E2E), `tests/map-perf.spec.ts` (4). Run on 2026-11-12: the four non-perf files and `ai-organize.spec.ts` are green — `map.spec.ts` + `ai-organize.spec.ts` together "24 passed (5.0m)". `map-perf.spec.ts` was not run: another agent has that file open mid-edit. |
| Concept map: a blank row is not a node | Done | `visibleMapTasks` in `src/shared/map-graph.ts` drops whitespace-only tasks inside the `map:load` read, so a collapsed chain takes the text and state of its latest copy that says something, an all-blank chain becomes no node, and a link to a dropped row goes with it. Covered in `tests/map-graph.spec.ts` and `tests/map.spec.ts` |
| Concept map: topic hubs | Done | Tables `topics`, `chainTopics`, `topicPositions` (`src/main/topic-store.ts` is the only owner, `topic-chain.ts` keeps an assignment with its chain). A hub is a `kind: 'topic'` node keyed `topic-<id>`, joined by a thin line with no arrowhead; right-click → "Add to topic" (`MapTopicDialog.tsx`, `MapTopicSwatches.tsx`), `MapUnsortedLabel.tsx` for the chains nobody chose, and the toolbar's "Map shape" segment (`settings.mapLayout`, `mind` when the row is missing) over `layoutMindMapGraph` / `layoutMapGraph`. Undo goes through `pushTopicHistory` and the one `topics:replace` |
| Concept map: AI-suggested topics | Done | Toolbar "Organize with AI" → `ai:organize` → `src/main/ai-organize.ts` (one batch of unassigned chains, numbered rows, existing topic names, `topic_assignments` schema, "prefer null over guessing"). Each offer is drawn by `src/shared/map-proposals.ts` as a dashed spoke from a real or ghost hub, listed in `MapProposals.tsx` with Accept / Dismiss / "Accept all", and reaches SQLite only on accept. A Dismiss writes one `topicDismissals` row so that pair is never offered again; offline, comments-off and no-offer each show one calm line. Specs: `tests/ai-organize.spec.ts` (6 E2E, against `tests/mock-lm-studio.ts`), `tests/map-proposals.spec.ts` (6), `tests/ai-parse.spec.ts` (13, 5 of them the organize reply) |
| **Phase 4. Activity calendar** | **Done** | `CalendarView.tsx` behind `view === 'calendar'` in `App.tsx`, the menu item (`show-calendar`) is enabled, and `tasks:activityCounts` in `ipc.ts` feeds it. `dateCompleted` is the local date when a box is checked. Spec: `tests/calendar.spec.ts`. Not covered here: the calendar on a database that also has carried and finished-later copies |
| **Phase 5. Images** | **Done** | |
| Paste anywhere on the canvas | Done | `lib/paste-image.ts`, `images.ts`, `ImageNode.tsx`. Accepts PNG/JPEG bitmaps, browser "copy image" (html alongside), and copied image files (via `text/uri-list`). A rejected paste shows an error. Longest edge capped at 480. `task-separate.spec.ts` ("a pasted image separates"), `image-paste.spec.ts` |
| Move | Done | Drag stop calls `useImages.move` |
| Drag and drop image files | Done | `lib/drop-image.ts`, `images:drop` channel (`dropImage` in `src/main/images.ts`), `tests/image-drop.spec.ts`. Bytes are read in the renderer and decoded in main like a paste. Non-image drops show an error |
| Resize | Done | `NodeResizer` in `ImageNode.tsx` (corners, aspect kept), `images:resize` channel, `resize` in `store/images.ts`, `tests/image-resize.spec.ts` |
| Crop | Done | Non-destructive. `cropLeft/cropTop/cropRight/cropBottom` fractions on the row (`migrate-images.ts`), `ImageCrop.tsx` edge-midpoint handles on a selected image (corner handles still resize), math in `lib/image-crop.ts`, saved through `images:resize`, undo via image history, `tests/image-crop.spec.ts`. The PNG file is never rewritten |
| Delete | Done | Backspace on a selected image (`ImageDeleteKeys.tsx`, reads React Flow selection) or the axe button on the selection (`ImageNode.tsx`), `useImages.remove` → `images:delete` (`deleteImages` in `src/main/images.ts`), row removed and PNG kept so undo restores it, `tests/image-delete.spec.ts` |
| **Phase 6. LM Studio margin comments** | **Done** | Stage 6, all five parts below. Everything stays off until `Enable margin comments` is ticked |
| Settings, client, mock server | Done | `AiSettings.tsx` opens with Ctrl/Cmd+comma and closes with Escape; `ai-settings-store.ts` owns the `settings.ai` row; `lm-studio.ts` is the only `fetch` (60s chat, 10s models, `AbortSignal.any`, `response_format` fallback). Specs: `ai-settings-parse.spec.ts`, `ai-settings.spec.ts`, `ai-client.spec.ts`. Tests talk to `tests/mock-lm-studio.ts`, never a real model |
| Automatic comments in the left margin | Done | `ai-comment.ts`, `ai-context.ts` (5 ancestors, 30 tasks, 2000 chars), `ai-prompts.ts`, `ai-parse.ts`, `lib/ai-trigger.ts`, `AiCommentNode.tsx`, `AiThinkingDots.tsx`, `AiStatusNote.tsx`. Per-day cap counts `side = 'left'`; an offline host leaves a calm note, not a dialog. Specs: `ai-comments.spec.ts`, `ai-comments-safety.spec.ts`, `ai-trigger.spec.ts`, `ai-context.spec.ts`, `ai-parse.spec.ts`, `ai-migration.spec.ts` |
| Keep and hide | Done | `KeepHideText.tsx` with `lib/keep-ranges.ts` and `lib/keep-selection.ts`; `keptRanges` is UTF-16 `[start, end]` JSON on the row, merged on write and clamped on read; the staged phrase uses the Custom Highlight API, the pin sits beside the axe, hover reveals the whole chat with kept phrases still marked. Specs: `ai-keep.spec.ts`, `ai-chat-interaction.spec.ts`, `ai-trim-presentation.spec.ts` |
| Ask AI in a right-side branch | Done | `BranchAi.tsx` (the Ask AI button), `ai-ask.ts`, `ai-request-ipc.ts`, `store/ask-ai.ts`, `ai-flight.ts` (one `auto` slot, one shared `user` slot; a newer ask aborts the older). Answers are `side = 'right'` and do not consume the left cap. Specs: `ai-ask.spec.ts`, `ai-ask-core.spec.ts`, `ai-ask-safety.spec.ts` |
| Hardening and evidence | Done | Every AI payload is validated (`validate.ts`, `ai-validate.ts`), all four system prompts demote notebook text to context, `applySchema` in `src/main/schema.ts` is the single boot order and reports per-step timings. `tests/ai-perf.spec.ts` measures the AI cost on this machine: `db-migrate-ai` 0.1–0.5 ms of a ~7–14 ms database init, a 500-comment left-only notebook widened in 8 ms (one time), a day with 200 tasks and 60 comments × 2 replies read in 1–1.4 ms in three queries, and the daily cap count in 0.2–0.4 ms on two indexes. Typing cost is asserted behaviorally, not in milliseconds (`ai-comments-safety.spec.ts`, `ai-ask-safety.spec.ts`) |
| **Phase 7. Packaging** | **Not started** | No installer script. Export and Import menu items are `enabled: false`. The first-paint script can assemble a Windows folder only |

Extras, outside the phases:

| Extra | Status | Evidence |
|---|---|---|
| Undo / redo | Done | `store/history.ts`, `tests/task-undo.spec.ts`, Edit menu. Theme undo is a second stack (`theme-lab-store.spec.ts`) |
| Hierarchy-aware copy and paste | Partial | Cross-task copy/cut joins main-list lines with newlines (`lib/list-edit.ts`, `task-clipboard.spec.ts`). A multi-line paste stays in one task (that spec asserts it). Nothing rebuilds a parent/child tree from the clipboard. Enter on a branch does create a sibling branch (`task-enter-focus.spec.ts`) |
| Theme Lab | Done | `ThemeLab.tsx`, `lib/theme-engine.ts`, `theme-store.ts`, `theme-lab.spec.ts`, `theme-lab-store.spec.ts`, `theme-lab-perf.spec.ts`, `theme-source.spec.ts`. Shortcut Ctrl/Cmd+Shift+T |
| Trackpad swipe-to-pan | Done | `lib/canvas-navigation.ts`, setting `swipeToPan`, `tests/canvas-pan.spec.ts`. Viewport is not saved |
| Startup performance work | Partial | `temp-first-paint.ts`, `src/shared/temp-timing.ts`, `scripts/measure-first-paint.mjs`, `first-paint-results/*.json`. Probes are still compiled in. `tempCountRender` increments a counter even when not measuring. No written report. The `db-*` step marks now come from `applySchema`, so `db-migrate-ai` appears in a fresh run without further wiring; `tests/ai-perf.spec.ts` prints the same steps without a window |
| Test suite | Done | Playwright only. See Testing. Carry and AI both have specs now |
| Project briefs and `@` references | Done, and the name is now the person's | One `aiBriefs` row per linked markdown file, and `src/main/briefs.ts` is the only module that opens it — a link, never a copy. The "Project briefs" section of the AI settings panel (`BriefsPanel.tsx`) links a folder or picked files, switches use and always-include, re-reads, renames (`BriefNameField.tsx` → `briefs:setName`) and removes; the typed name is what `@` answers to in a task row (`tasks.projectId`) and in the note under the date, where it names briefs for the day and binds no row. Specs: `briefs.spec.ts` (14, no window), `briefs-ui.spec.ts` (9 windowed), `ai-brief-context.spec.ts` (15, no window), `ai-attribution-ui.spec.ts` (10 windowed). Run on 2026-11-13 with the test clock: `briefs.spec.ts` 14 passed and `briefs-ui.spec.ts` 9 passed — the two other files were not re-run. |

**We are currently in Phase 3, and Phase 3 is now code-complete.** The carry let-go state, its marks and its settings are built, and so is the Concept Map — including the mind-map rework it was given in November: blank rows filtered out of `map:load`, topic hubs with a Mind map / Timeline shape switch, and "Organize with AI", which proposes topics and files only what the person accepts. The map specs have been run green on 2026-11-12 (section 5 and 7); `tests/map-perf.spec.ts` is the one map file still unrun, because another agent has it mid-edit. The one open step is refusing a branch from a finished task (not enforced).

### Phase 3 rules in force

These are the decisions for the work underway. The code only partly matches them. Do not invent a second link type.

**Carry and branch stay different.** Carry is the same task continuing (`carriedFromId` + shared `chainId`). Branch is a new task (`parentId` across dates). On the Concept Map, draw the two links differently.

| Decision | What to build | What is there now |
|---|---|---|
| Carry is a copy, not a move. The source day keeps its row | Keep | `carryForward` inserts a new row. The source is not updated |
| Dropped is the escape. Struck through, and never carried again | Page control that calls `dropTask` / `undropTask` | Done. `tasks:setDropped` (`validate.ts` `parseTaskDrop`, `carry.ts` `dropTask` / `undropTask`), `LetGoAction.tsx`, strike-through in `task-states.css`, `tests/task-let-go.spec.ts`. Candidates skip `droppedAt` |
| Carry a task with its unfinished branches. Leave finished branches behind | Keep | A right-side child is copied beside its parent only when that parent is also copied. A finished row (`dateCompleted` set) is not a candidate. An unfinished branch whose parent is not copied becomes a main-list row and keeps the old `parentId` |
| Automatic carry, or ask each morning ("3 unfinished. Bring forward?") | A setting. Automatic is the simple default; asking is the calmer one | `autoCarry` defaults on and is a TopBar menu switch, live: turning it on runs a carry at once. No morning prompt. Window is `carryWindowDays`, default 14, no UI |
| Finishing the latest copy marks every earlier copy. Unchecking that latest copy reopens them all | One checkbox write updates the chain | `updateTask` writes only the row you clicked |
| An earlier copy finished this way looks different from a task finished on its own day: "finished later, on Nov 9", tooltip, click jumps to that day | Marker plus tooltip, not a new meaning piled onto color alone | Done. `data-state="finished-later"` row in `task-states.css`, double tick (`CheckCheck`) in `TaskBullet.tsx`, hover text "Finished Nov 9" plus the "Activate to open." wording in its accessible name, and the activation jumps. `--finished-later` is the color, the tick is the shape |
| The calendar counts only the day the work was actually completed | When Phase 4 is built, one `dateCompleted` lights one day | `dateCompleted` is the local date of that single checkbox write. Calendar UI is not started |
| No branch from a finished task | Refuse in `branch-from.ts`, `createContinuation`, and `EarlierSearch` | Not enforced. Search still lists done tasks, struck through, and a click still continues them |
| Carried tasks: a small marker and "carried N days" on hover. Age tint is optional and a setting. Do not add another required color (AI teal, done, finished-later, and carried is too many) | Marker like the continuation dot. Tint only if the setting is on | Done. `CarriedMark.tsx` (curved arrow, `--carried-strong`), hover "Carried from Nov 7 · day 3", row tint in three `color-mix` steps by days carried, capped at 3 (`data-tint`). `highlightCarried` switch removes the tint and the marker color only — the shape, the tooltips and the data stay |
| Concept Map: one node per chain, badge "N days", expand on click | New view. Do not grow `DailyCanvas.tsx` | Done. `ConceptMap.tsx` is its own React Flow canvas, lazy-loaded, and `DailyCanvas.tsx` is untouched. A collapsed chain is one node keyed by `chainId` with a "N days" badge and the date range; the badge (click or Enter) expands into the copies in date order joined by carry lines, with each branch arrow still on its own copy. The expansion is remembered per chain for the session and, behind the toolbar's "Show carried copies" (`settings.mapExpandChains`, off when the row is missing), for every chain at once. |
| Task state is one of: open, done, finished later, carried, dropped | Derive it. Do not store a second copy of the same fact | Stored facts are `dateCompleted`, `droppedAt`, `carriedFromId`, and "a later row shares `chainId`". `src/main/task-state.ts` derives them for the visible day in one query; `src/renderer/src/store/chain-states.ts` holds that map and `src/shared/task-life.ts` is the classifier carry uses. The page paints `data-state`, `data-carried` and `data-tint` from that map and stores nothing new |

Carry runs in the main process (`installCarrySchedule` from `index.ts`) and the page adopts the rows in `useCarrySync` / `recordCarry`. `tests/task-carry.spec.ts`, `task-carry-marks.spec.ts`, `task-let-go.spec.ts` and `task-carry-delete.spec.ts` now cover that path.

## 6. Known bugs and open issues

No `TODO` or `FIXME` in source. No `test.skip` or `test.fixme`. The suite was not run for this document, so a green or red `npm test` is **unverified**.

| Sev | Issue | Where |
|---|---|---|
| High, unverified | First word on a blank day sometimes comes back shortened or scrambled (`origin` → `gino`). The spec is fully commented out, so Playwright never runs it. | `tests/task-first-word.spec.ts`. Caret logic that may be involved: `lib/focus-field.ts` |
| Medium | E2E launch hardcodes `node_modules/electron/dist/electron.exe`. macOS and Linux launches will not find that file. | `tests/launch.ts` |
| Low | The map is no longer built-but-unmeasured: on 2026-11-12 `map-graph` (19), `map-layout` (14), `map-proposals` (6), `map.spec` (18 E2E) and `ai-organize` (6 E2E) all ran green against the test clock. The run found one real bug and fixed it: expanding a chain in Mind map shape sent its earlier copies to the timeline's date columns, so they landed far from the node being read; `expansionPoints` now takes the layout mode and trails them one column pitch to the left of the spot the chain held (locked by a new `map-layout` test). Still unmeasured: `tests/map-perf.spec.ts`, which another agent has mid-edit — treat the map's chunk and first-paint claims as the previous segment's, not this one's. | `tests/map.spec.ts`, `map-graph.spec.ts`, `map-layout.spec.ts`, `map-proposals.spec.ts`, `ai-organize.spec.ts`, `src/shared/map-layout.ts` |
| Low | `map-perf.spec.ts` budgets are ceilings, not measurements: `LAYOUT_BUDGET_MS = 700` sits above the 310.0ms the 2,301-node dagre pass printed on this machine on 2026-11-09, and `FIRST_PAINT_MARGIN_MS = 1500` is added to a machine band whose own max is 6733ms. It catches a regime change, not a regression. | `tests/map-perf.spec.ts`, `tests/fixtures/first-paint-baseline.json` |
| Low | `EDITOR_AUDIT.md` is stale. Undo, Up/Down, Escape, context menu, direction, and focus rings now have specs (`task-undo`, `task-navigation`, `task-a11y`). The audit still says those are missing. Multi-line paste still does not split into bullets; the clipboard spec locks that | `EDITOR_AUDIT.md` vs those specs |
| Low | Startup probes were meant to be removed after a report. There is no `FIRST_PAINT_REPORT.md`. JSON runs live in `first-paint-results/` | `temp-first-paint.ts`, `temp-timing.ts` |
| Low | A failed `autoSeparate` or `swipeToPan` read is returned as `true`, so a broken settings read looks like the feature is on | `src/main/ipc.ts` |
| Low | `README.md` says Phase 2 and that images, the map, the calendar, and AI are all later. Images and Theme Lab are already in the tree | `README.md` |
| Low | A kept-range write that fails is surfaced ("Could not save that kept text.") but not retried, unlike a task text save, which tries once more at 800ms | `writeKept` in `src/renderer/src/store/ai-comments.ts` |
| Low | The offline note stays until the next success or a settings change; nothing re-probes the host on a timer | `AiStatusNote.tsx`, `offline` in `store/ai-comments.ts` |
| Low | A blank model field costs an extra `/models` round trip on every request. That is how model switching stays live without a cache | `resolveModel` in `src/main/lm-studio.ts` |
| Low | An `@` accept leaves a separating space after the name and the field shows it, but a day note is stored trimmed, so after a restart the note ends on the name itself and the next `@` there needs its own space before it opens the list | `writeDayNote` in `src/main/day-note.ts`, `applyRefAccept` in `src/shared/brief-refs.ts` |
| Low, unverified | In theory a kept range can split a UTF-16 surrogate pair, because validation bounds `end` by `text.length` only. No known browser selection produces it, and no test proves either way | `src/main/ai-validate.ts`, `src/renderer/src/lib/keep-ranges.ts` |

`COLOR_AUDIT.md` is a finished token pass, not an open bug list. `transparent`, `none`, and the system `Highlight` keywords were left on purpose. No `HEALTH_REPORT.md` or `TEST_COVERAGE.md`.

`first-paint-results/summary.json` is raw timings from a measurement machine. It is not a conclusion. Do not treat its seeded row counts as a user's notebook.

## 7. Testing

`playwright.config.ts`: `tests/`, one worker, not parallel, 60s test timeout, 10s expect. `npm test` builds, then runs every `*.spec.ts`.

`tests/launch.ts` starts the built app against a temp profile and is the shared launcher. `closeApp` kills the process. On Windows it also taskkills by pid and by the profile path.

The fake clock is compiled in, not read at run time: `electron.vite.config.ts:25` keeps `src/shared/clock.ts` only for `npm run dev`, for the lifecycle events `test` and `test:e2e`, or when `BRANCHLOG_ENABLE_TEST_CLOCK=1`. A bare `npx playwright test` uses whatever is in `out/`, so a plain `npm run build` — including one from another agent in this same checkout — silently strips the clock and every `BRANCHLOG_NOW` spec starts failing on real dates. For a scoped run, build it in: `BRANCHLOG_ENABLE_TEST_CLOCK=1 npx electron-vite build && npx playwright test tests/<spec>.ts`, and confirm with `grep -c branchlogNow out/main/index.js`.

No AI spec ever touches a real model. `tests/mock-lm-studio.ts` is a local HTTP server that speaks the LM Studio API and is what the app points its base URL at; `ai-helpers.ts`, `ai-chat-helpers.ts` and `ai-ask-helpers.ts` hold the shared enable/wait/mouse-selection helpers. The mock is started per test and closed with the app.

| Spec | Covers |
|---|---|
| `dates.spec.ts` | `localDateKey` and midnight. No Electron window. Spawns `date-zone-cli.ts` |
| `separate.spec.ts` | Rectangle separation. No window |
| `theme-source.spec.ts` | No raw colors outside the token files. Reads source, and built CSS if `out/` exists |
| `today.spec.ts` | "Today" label, midnight, daylight saving, time zone. Uncommitted |
| `task-editing.spec.ts` | Typing, Backspace, paste as plain text, caret |
| `task-navigation.spec.ts` | Up/Down between main-list bullets, Escape |
| `task-a11y.spec.ts` | Direction, tab, focus ring, spellcheck, edit menu, context menu |
| `task-clipboard.spec.ts` | Multi-line paste stays one bullet; cut across tasks |
| `task-undo.spec.ts` | Undo/redo of text, paste, split, delete, checkbox, move |
| `task-delete.spec.ts` | Descendants, including a hand-inserted other-day child; orphan cleanup on startup |
| `task-enter-focus.spec.ts` | Enter, Alt+Enter, Ctrl/Cmd+N, focus of the new field |
| `task-continuation.spec.ts` | Branch dot on an earlier day, and the earlier-task search, write today and leave that day unchanged |
| `task-branch-caret.spec.ts` | Branch-dot click focuses the new branch; text survives restart |
| `task-branch-size.spec.ts` | Wrap, resize, arrow on the checkbox; default size for an old notebook |
| `carry.spec.ts`, `task-carry.spec.ts` | The carry engine on its own (chain ids, dropped and finished rows skipped, delete relinks, `autoCarry` off, 5000 rows on the index) and the page receiving copies at midnight and after a restart |
| `carry-delete.spec.ts`, `task-carry-delete.spec.ts` | Deleting a finished parent keeps carried subtrees; deleting a middle copy removes only its same-day carried branches |
| `task-chain-state.spec.ts`, `task-chain-state-ui.spec.ts` | Derived chain states on the rows themselves (finished-later and dropped read backward without rewriting an earlier copy, a finished copy is not carried, one indexed per-day query inside its budget), and the page side: the read-only checkbox that navigates to the finishing copy and the calendar lighting the real completion day |
| `task-carry-marks.spec.ts` | Finished-later look (color from `--finished-later`, the double tick, the hover date), the carried marker with its day count, the three tint steps and the cap, `highlightCarried` off, and the same marks on branch nodes |
| `task-let-go.spec.ts` | Let-go hover persistence, its size and keyboard path, one undo step, the strike-through and the "Let go on" date, and no copy the next day. `autoCarry` off stops carrying and on brings the copies forward live |
| `map-graph.spec.ts` | No window, 19 tests. Chains collapse to one node keyed by `chainId`, copies order by date, the latest copy wins, a single-copy chain is a plain node with its saved position, expansion becomes one node per copy, `expandAll` ignores the session set, `parentId` is a branch link and `carriedFromId` a carry link, links that collapse onto one pair draw once and separate when the chain opens, links inside a collapsed chain are skipped, a missing link target is skipped not crashed, the collapsed node takes its latest copy's state, a whitespace-only task earns no node, an all-empty chain is omitted while the chain keeps its latest non-empty copy and links pointing at an omitted task go with it, `dateColumns` are the distinct node dates ascending, and topics add one hub node with one edge per chain answering to it — drawn once for a collapsed chain, to the latest copy when open, skipped for a chain not drawn, still a hub with nothing assigned, and byte-identical to the old node set when the notebook has no topics |
| `map-layout.spec.ts` | No window, 14 tests. One ascending column per date, a column stacks from `MAP_TOP` with the row gap and the estimated height, no overlap even with branches feeding one column, a fresh node beside a placed parent (branch first, then carry, then its own column), expansion keeps the representative copy exactly where the chain sat — on the timeline the earlier copies go to their own date columns, on the mind map they trail one `MAP_COLUMN_PITCH` to the left — the mind map hangs a hub's chains off it and leaves the rest in one block, keeps every node it is handed and stacks hubs with nothing under them, an empty topic is still a hub and a hub with no chains reports no Unsorted block, the timeline rail holds hubs left of the date columns, settling moves only the new node, estimated height grows with each wrapped line |
| `map-proposals.spec.ts` | No window, 6 tests. An offered pair is a drawing, not a filing: a name the notebook has never used grows a ghost hub beside the chain, two rows naming one topic answer with one hub carrying both spokes, an existing name hangs off the real hub and adds no ghost while its stored members stay exactly as saved, a chain the map does not show and a pair already drawn leave the graph untouched, an expanded chain takes its spoke on its newest copy, and a chain standing only on offer leaves the Unsorted block and reads beside its ghost in mind shape |
| `map.spec.ts` | 18 windowed tests: opens from menu / `Ctrl+M` / toolbar and closes back; the calm empty state; a task with nothing written is no node but stays on its day; the legend chip; both link kinds with their own arrow and token color; the "N days" badge expands into date columns; one position row per drag, restored after restart, undone in one step; Re-arrange as one undo for the whole batch; expansion that leaves placed nodes alone and spreads copies without overlaps (a collision names the pill's own text, not just the uuid); "Show carried copies" persisting across a restart; the derived states collapsed and expanded; a click that opens the day and focuses the copy; pan, ctrl+wheel zoom and `getZoomFactor() === 1`; `Ctrl+K` centering a node plus arrow and Enter navigation; a topic gathers its chains into a hub with one undo for the write; the hub dialog renames, recolors and unlinks without touching a task; the Mind map / Timeline toggle and the choice surviving a restart; a hub drag is one position row, survives restart, and undoes in one step |
| `map-perf.spec.ts` | 4 tests: the map ships in its own chunk and never loads at startup; first paint stays inside the recorded baseline band from `tests/fixtures/first-paint-baseline.json`; a 2,000-task + 300-branch notebook opens, pans and drags inside budget; graph build and dagre layout stay inside budget. Every measured number prints to the test log — `map:load` round trip, open ms, node/edge counts, pan and drag fps, the layout pass |
| `task-separate.spec.ts` | Auto-separate for create, drop, resize, text growth, images; undo; setting off |
| `image-paste.spec.ts`, `image-drop.spec.ts`, `image-resize.spec.ts`, `image-crop.spec.ts`, `image-persist.spec.ts`, `image-migrate.spec.ts`, `image-delete.spec.ts` | Paste from clipboard flavors and copied files, file drop with its error, corner resize with undo and restart, crop of two sides with undo, redo, and restart, a dropped image surviving a close and reopen, an old database without the crop columns loading and cropping after the startup migration, and delete by Backspace or the axe button with undo, redo, the typing guard, and restart |
| `canvas-pan.spec.ts` | Swipe-to-pan, pinch zoom, setting survives restart |
| `theme-lab.spec.ts`, `theme-lab-store.spec.ts`, `theme-lab-perf.spec.ts` | Theme Lab edits, presets, import, undo, first frame, drag does not re-render nodes, and the four task-state tokens (`carried`, `carried-strong`, `finished-later`, `dropped`) listed and repainted live |
| `ai-settings-parse.spec.ts` | `parseBaseUrl`, `isPrivateAddress`, the defaults, the settings round-trip and every rejected field. No window |
| `ai-settings.spec.ts` | The panel, Ctrl/Cmd+comma and Escape, the enable switch, the "would be sent" warning on a non-private address, test connection, the model field, caps and bounds |
| `ai-client.spec.ts` | `lm-studio.ts` against the mock: `/models`, chat, timeouts, abort, the `response_format` fallback, malformed JSON |
| `ai-parse.spec.ts`, `ai-context.spec.ts` | Model JSON to text with length caps; the 5-ancestor, 30-task, 2000-character context budget. 13 tests in the parse file, 5 of them the organize reply: a numbered row to a chain, an existing name keeping its id and spelling, a declined or unknown row and a second answer for one row dropped, a wrong shape yielding nothing, a topic name held to one headline, and a refused pair never offered again on that chain |
| `ai-comments.spec.ts` | A comment for the right task at the right place, resolve and reopen, the per-day cap, comments survive a restart |
| `ai-comments-safety.spec.ts` | Typing through a slow answer keeps every character and comments only the final text; checking the task done while the model thinks produces no comment |
| `ai-trigger.spec.ts` | The pause, the 12-character minimum, main-list rows only, done and let-go rows skipped, the per-task sent set |
| `ai-keep.spec.ts` | Keep and un-keep, merged ranges, the 200ms debounced write, undo |
| `ai-chat-interaction.spec.ts` | Phrase selection by mouse and with Ctrl held, the pending highlight, the pin beside the axe, no scrollbar, the chat staying open while a reply is pending, blur clears a staged phrase |
| `ai-trim-presentation.spec.ts` | Keep leaves only the kept phrases visible, hover reveals the whole chat with the kept phrases still marked, and a resolved dot sits beside its own task |
| `ai-ask.spec.ts`, `ai-ask-core.spec.ts`, `ai-ask-safety.spec.ts` | The Ask AI button and its answer thread in a branch; the prompts (including the notebook-text-is-context guard), flight slots and parsing with no window; an answer arriving mid-typing preserves the field and the caret, cancel leaves no offline note, a newer ask wins |
| `ai-organize.spec.ts` | 6 windowed tests, all against `tests/mock-lm-studio.ts`: an offer is a dashed ghost hub and one panel row while `topics`, `chainTopics` and `topicDismissals` stay empty, and the batch sent is numbered text plus dates with no uuid in it and the `topic_assignments` schema on the request; Accept writes the topic and the link and one `Ctrl+Z` takes both back; Dismiss writes only the case-folded `chainId -> topic` pair and the next run answers "No topic this time." without a second request; Accept all files both offers as one undo; a name the notebook already uses hangs off that real hub instead of growing a second one and its row is not sent again; a closed host says "LM Studio is offline." and changes nothing; margin comments off says so and never posts to the model |
| `ai-migration.spec.ts` | The old `side IN ('left')` database: rows, offsets, positions and indexes preserved, rollback on failure, and one boot order that reports every step |
| `ai-perf.spec.ts` | The measured AI cost, no window: `initDatabase` boot steps including `db-migrate-ai`, a 500-comment left-only notebook widened once inside budget, the day read with 200 tasks and 60 comments × 2 replies in three queries, and the daily cap count with its `EXPLAIN QUERY PLAN`. Numbers print to the log |
| `task-first-word.spec.ts` | Commented out. Not collected |
| `briefs.spec.ts` | 14 tests, no window, against a temp profile: what a folder link takes and what it skips, the picked-path link and the outside-link refusal, the summary rules, the head and its cap, staleness by hash, a path re-resolved on every read, the two switches assembly reads, and the name — a rename keeps id, path, hash and summary and never touches the file, refuses blank / over 80 / path characters / `r` / a name another brief holds with the reason it gave, and after a rename the new name is the reference while the old word is only text |
| `briefs-ui.spec.ts` | 9 windowed tests: the empty day's note affordance and a note that comes back after a restart without becoming a task, a note that holds no place in the day total, spends no comment and binds no row, a row written whole into the New task box landing with its binding, `@` offering the request first and then the briefs and binding the one chosen, the panel's name field taking what is typed and surviving a restart, a name another brief holds refused with the field going back to the stored name, a rename that leaves the row's text and its binding alone while the old word stops offering anything, and the note under the date completing a brief name — no `@r` there, the caret back after the insert, and no row bound |
| `ai-brief-context.spec.ts` | 15 tests, no window: the reference block assembly — always-include first, then the bound briefs in name order, then the day note, an unreadable brief left out, an unchanged brief keeping its exact bytes — the two budgets and which one wins, the demotion of brief text inside its fence, the `@` matcher's own rules (longest name, word boundary, no email, `@r` reserved), and a binding that rides a carry and comes back with an undo or a whole-row create |
| `ai-attribution-ui.spec.ts` | 10 windowed tests: which project an answer belongs to, the chip and the "which project?" hold, and the ask that clarifies first |

Rule: every feature or bug fix ships with tests for exactly that feature. Do not add tests for a feature that is not built. Do not weaken a test to make it pass. The workspace rule also asks for `npm run typecheck` and `npm run lint` before you call a task done. `npm test` does not run those.

## 8. Working rules

- Read `.cursor/rules/branchlog.mdc`, `DESIGN.md`, and `BRANCHLOG.md` before a UI or feature change. If you add or move a layer, a data owner, an IPC channel, or a table, update `ARCHITECTURE.md` in the same change.
- A new IPC channel is added together in `src/shared/types.ts`, `src/preload/index.ts`, `src/main/validate.ts`, and `src/main/ipc.ts`. The query stays in `database.ts` (or the one module that already owns that table).
- Diagnose the root cause before fixing a bug. No workarounds. A `try/catch` may surface a failure, roll back, or rethrow. It must not swallow the error and continue. Do not add `setTimeout`, `requestAnimationFrame`, or `queueMicrotask` to paper over a race. The 200ms timers in the store batch writes. They are not a bug-fix pattern.
- Change only what the task asks. No unrelated reformatting. One component per file.
- Use the shared mechanisms in the table above. Do not write a second focus path, a second create path, a second `now()`, a second undo stack for tasks, or a second palette.
- Run `npm test` before finishing and report the result. Also run typecheck and lint.
- Git: if another agent may be working at the same time, show `git status` first. Stage only the files you changed. Never `git add .` or `git commit -a`. Prefer a separate branch or worktree. Do not commit unless the user asked.
- Never read or edit real user data. Do not open `userdata/`, `branchlog.sqlite`, or `backups/`. Tests use a temporary profile from `launch.ts`.

## 9. Git state

Branch `main`. A full `git status` was not repeated for this edit. Confirmed from `git log -5` and a path-limited status:

- `5328dcd` Branch an earlier task onto today without rewriting that earlier day.
- `01e8868` Show Today only on the current local day.
- `fe9b9c9` Add Theme Lab so color tokens can be edited live without shifting the default palette.
- `853dd37` Pan the daily canvas with a trackpad swipe, and keep pinch and modifier-scroll zoom.
- `c4a7221` Record the first-paint measurement runs, their packaged builds, and the profiles from those runs.

`src/main/continuation.ts` is modified. `src/main/carry.ts` is untracked, and other carry files may be too. Run `git status` before staging. Do not `git add .`.

`userdata/` is on disk. Do not read it.

## 10. Where to start

1. **Let a carried task go.** Landed. `dropTask` / `undropTask` are wired through `types.ts`, `preload/index.ts`, `validate.ts` (`parseTaskDrop`) and `ipc.ts` (`tasks:setDropped`); `LetGoAction.tsx` is the hover and keyboard control and its hover names only the action ("Let go (won't carry over)", then "Undo drop"), while the struck-through row's slashed-circle marker is the only place carrying the "Let go on {date}" fact, so one phrase is never both a command and a record. One `Ctrl/Cmd+Z` undoes it. `tests/task-let-go.spec.ts` covers it, and a dropped task is not copied the next day.

2. **Finishing the latest copy closes the chain.** Landed, as a derivation rather than a write: `src/main/task-state.ts` answers the visible day's ids in one indexed query, and an earlier copy reads finished-later from the earliest `dateCompleted` on a later row. Earlier copies keep null completion fields, so the calendar still lights only the day actually finished. The look is `CheckCheck` in `--finished-later` with dimmed text, a read-only checkbox whose activation opens and focuses the finishing copy, plus "Finished {date}".

3. **Refuse a branch from a finished task.** `lib/branch-from.ts`, `createContinuation` in `continuation.ts`, and `EarlierSearch.tsx` (`choose` still runs for a struck-through done row). Cover it in `tests/task-continuation.spec.ts`.

After that: the Concept Map. **Landed** — one node per `chainId` with an "N days" badge (`MapNode.tsx`), expand and collapse in the session, "Show carried copies" behind `settings.mapExpandChains`, dagre date columns (`src/shared/map-layout.ts`), one position write per drag, undo through the task history stack, `Cmd/Ctrl+M` to open, `Cmd/Ctrl+K` to center a node, Enter to open that day. **It was then reworked to read as a mind map, in three steps, and the evidence is now on record:** a whitespace-only row never becomes a node (`visibleMapTasks`, filtered inside the `map:load` read in main), chains gather under topic hubs with a Mind map / Timeline shape switch and one "Unsorted" block for what nobody filed, and the toolbar's "Organize with AI" proposes topics for those chains as dashed spokes that stay drawings until Accept. Green on 2026-11-12: `map-graph` 19, `map-layout` 14, `map-proposals` 6, `map.spec` 18 windowed and `ai-organize` 6 windowed (the two windowed files together printed "24 passed (5.0m)"). `map-perf.spec.ts` is the one map file still unrun — another agent has it mid-edit — so its chunk and first-paint claims are the previous segment's. Two known rough edges worth picking up: a dismissal has no way to be un-done or listed, so a "no" to one pair is permanent from the person's side, and nothing on the map orders chains *within* a hub — dagre ranks the hubs, not the spokes. The carried-days marker is built (`CarriedMark.tsx`, "Carried from {date} · day N", tint only behind `highlightCarried`). Image resize (Phase 5) is done: corners with the aspect kept, saved through `images:resize`.

**Stage 6 (Phase 6, the LM Studio margin) is built and evidenced.** `tests/ai-perf.spec.ts` holds the startup and read numbers (section 5), so a run of `scripts/measure-first-paint.mjs` is only needed for the whole-window first-paint report, not for the AI. Typing cost is proven by behavior, not milliseconds, in `ai-comments-safety.spec.ts` and `ai-ask-safety.spec.ts`. The four AI limits in section 6 are the open list. Two rules for anyone continuing it: the only `fetch` in the app is `src/main/lm-studio.ts`, and no AI code may call `focus()` or write `tasks.text`.
