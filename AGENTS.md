# Fuse agent rules

Fuse is an Electron desktop app that acts as a technical co-founder: a Mentor that turns an idea into a locked spec, and a Director that briefs the engine that builds it. The product blueprint is in [docs/PRD.md](docs/PRD.md).

## Stack

npm workspaces, Electron with electron-vite, TypeScript (strict), React, Vite, Tailwind CSS v4. SQLite (`node:sqlite`) for local persistence. Use npm, not pnpm or yarn. Node 22.18 or later is required.

## Commands

Run these from the repo root.

| Command | What it does |
| --- | --- |
| `npm install` | Install all workspaces. Run it once in every new worktree. |
| `npm run dev` | Start the app with hot reload. The first run downloads Electron. |
| `npm run build` | Build main, preload, and renderer into `apps/desktop/out/` |
| `npm run typecheck` | Typecheck every workspace |
| `npm test` | Run tests with Node's built-in test runner (`*.test.ts`) |

Sign-in needs `apps/desktop/.env`. Copy `.env.example` and fill in the project URL and the public anon key. Never put a service role key or an OAuth client secret in Fuse: everything named `VITE_*` ships inside the app.

## Folder ownership

**Claude is the primary coder for the whole repo, backend and UI**, including `apps/desktop/renderer/`. No folder is reserved for another agent.

Antigravity is an optional helper. Claude may give it one small, isolated leaf component at a time, and the brief names the exact files. It never owns a zone, the design tokens, shared state, a contract, or a whole screen. It touches only the files in its brief.

Boundaries that hold no matter who writes the code:

- The renderer reaches the main process only through `window.fuse`, the typed IPC contract in `packages/shared`.
- The renderer imports from `@fuse/shared` only. It never imports `electron`, Node modules, or `@fuse/agent-core`. Test files may import `node:test` and `node:assert`.
- If a contract is missing something, extend the contract. Do not work around it with a cast, a local copy of a type, or a second channel.

## IPC contracts

`FuseIpcApi` in `packages/shared/src/ipc.ts` is the whole surface between the two sides. To add a method, update these in one commit:

1. `FuseIpcApi` and `IPC_INVOKE_CHANNELS` in `packages/shared/src/ipc.ts`
2. The handler in `apps/desktop/main/ipc.ts`
3. The bridge in `apps/desktop/preload/index.ts`

`npm run typecheck` fails if any of the three is missing. A `null` metric means "not measured": leave it out of the UI, and never show it as zero.

The key pool is grouped under `window.fuse.managedApi`: its type is in `packages/shared/src/managed-api.ts`, its channels are in `IPC_MANAGED_API_CHANNELS`, and its handlers are in `apps/desktop/main/managed-api.ts`.

The sign-in methods are grouped under `window.fuse.auth`: their type is in `packages/shared/src/auth.ts`, their channels are in `IPC_AUTH_CHANNELS`, and their handlers are in `apps/desktop/main/sign-in.ts`.

`onRunEvent`, `onTelemetry`, and `managedApi.onKeyUpdate` are the streams. A run's last event (`done` or `error`) is sent only after the run is on record, so the page reads `getMissionExecution` again when it arrives.

Keep Electron's `sandbox`, `contextIsolation`, and `nodeIntegration` settings at their secure defaults.

## Missions and runs

| Part | Where |
| --- | --- |
| Stage names, stage gates, shared by both sides | `packages/shared/src/lifecycle.ts` |
| The 11 checkpoints and the spec's fields | `packages/shared/src/spec-checkpoints.ts` |
| The Mentor: guided questions, the engine prompt, the parser, and `MISSION_SPEC.md` | `packages/agent-core/src/mentor/` |
| The Director: from an order to the engine's prompt | `packages/agent-core/src/director/` |
| The managed API: key rotation, failover between providers, token counts, and key checks | `packages/agent-core/src/providers/` |
| Providers, endpoints, and the models of each role | `packages/shared/src/managed-api.ts` |
| The key vault and the token ledger. Free of Electron | `apps/desktop/main/managed-api-store.ts` |
| Agent runners, one per CLI or engine | `packages/agent-core/src/runners/` |
| Worktrees, diffs, and merges | `packages/agent-core/src/git/` |
| Checks for Verify | `packages/agent-core/src/verify.ts` |
| Mentor sessions, the linked engine, and the spec lock. Free of Electron | `apps/desktop/main/mentor.ts` |
| From an engine config to a runner, and the permission checks | `apps/desktop/main/engines.ts` |
| One run per mission, the gates, and storage. Free of Electron, so tests can drive it | `apps/desktop/main/execution.ts` |
| The page's side of the conversation | `apps/desktop/renderer/src/lib/useMentor.ts` |
| The page's side of orders, runs, and checks | `apps/desktop/renderer/src/lib/useMission.ts` |
| The page's side of the key pool | `apps/desktop/renderer/src/lib/useManagedApi.ts` |
| Sign-in: the callback server and the stored session | `apps/desktop/main/sign-in.ts`, `callback-server.ts`, and `auth.ts` |
| Sign-in: the page's side | `apps/desktop/renderer/src/lib/useAuth.ts` |

- The renderer uses the gates to disable what would be refused. The main process enforces them.
- Only a stage gate moves a mission. A click on the lifecycle bar opens a finished stage for reading, and nothing else.
- Rename a stage in `STAGE_LABELS` only. Never write a stage name into a component.
- **Nothing runs without a grant.** Fuse never starts `claude`, `opencode`, `ollama`, or any other command for a mission, and never reads its folder, unless SQLite holds an `EnginePermissionGrant` for that mission and engine. The checks are in the main process, not only in the UI. Finding out whether a program is installed is a PATH lookup, never a run of it. The same holds for the managed API: without the grant, no request leaves for a mission.
- Three buttons are their own permission: Start for Ollama in the hardware drawer, Verify Pool in Settings, which sends one tiny request with each key, and Run checks in Verify, which needs the build grant too.
- A build needs all three permissions. An engine linked to the Mentor has a grant with all three off: it gets the conversation, no files, no tools, and an empty temporary folder.
- A key's secret goes from the import box to the vault, and never comes back: not over IPC, not into a log, an error, or a run event. The vault stores it encrypted by the operating system, and refuses to store it when that encryption is missing.
- The managed API sends the project's files to cloud providers. `isSecretFile` in `file-writer.ts` keeps `.env`, keys, and credentials out. Extend it, never bypass it.
- Every answered request goes into the token ledger, a key check included. When a provider sends no usage, the count is an estimate from the length of the text.
- The Director asks a model for a plan only when the managed API builds. Without an answer, the order goes out without a plan.
- When the linked engine cannot answer, the guided question follows with the reason, so the conversation never dead-ends.
- A locked spec never changes. Build opens only after the lock and an approved build engine. Discarding returns to Build.
- The engine's prompt comes only from `directOrder`. It is stored with the order, and the page shows it. Never add to a prompt after that.
- Never start a build without an order from the user.
- Deleting a mission ends its run, then removes its worktree, branch, and rows. Deleting a workspace removes rows only. Never touch its folder.
- Sign-in opens in the system browser and returns to `AUTH_CALLBACK_URL`, a server on `127.0.0.1` that runs only while a sign-in is open. Supabase must list that address. Never put anything from the request into its page.
- The page exchanges the code, because only its Supabase client holds the matching PKCE verifier. Only a missing stored session means signed out: a failed renewal does not, so Fuse also opens offline.
- A runner gets `access: 'none'` for the Mentor and `access: 'edit'` for a build. There is nothing between them.
- Never touch the user's checkout, except to fast-forward it at Ship.
- Never delete a worktree with `git worktree remove`: on Windows it can follow a junction out of the folder. Use `removeWorktree`.
- Ending a run ends everything it started. Test a change to `killTree` with a process that is still starting children.
- To add an engine, implement `AgentRunner`, add it to `createEngineRunner` in `apps/desktop/main/engines.ts`, and give it a card in `BuildEngineGate.tsx`. To let it write the Mentor's side too, add it to `listMentorEngines` in the renderer.

## Design direction

- **Product:** Fuse runs AI coding agents and a local model on the developer's own PC, and takes each mission from Plan to Ship.
- **Character:** exact, steady, current-carrying.
- **World:** the electrical panel. Obsidian enamel, a glass fuse, one live conductor.
- **Moment:** the logo on the start screen, and the code card inside a mission. Everything around them stays quiet.
- **Signature:** the Fuse logo, three parallel cobalt blades. Its geometry and colors are locked in `FuseLogo.tsx`. Never redraw, recolor, outline, or animate it. Use it in the rail header, on the sign-in and idea screens, on the browser page that ends a sign-in, and as the app icon (`apps/desktop/resources/`) only.

## Layout

Two panes, with no permanent right sidebar. Sign-in and "What is your idea?" come before them, each as one centered column on the bare shell (`FocusFrame.tsx`). The Mentor conversation and the build engine gate fill the canvas next to the rail.

- **Rail:** 248px, directly on the shell. Brand header, Workspaces, Missions, Agent squad, and at the bottom the engine status row, the Settings row, and the account row with Sign out.
- **Canvas:** one raised container, inset 8px from the top, right, and bottom of the window. It holds a 56px header, a content column of at most 780px, and the command dock.
- **Header:** breadcrumb on the left, the 5-stage switch in the center, and on the right the token pill once there is a key, the telemetry pill, and the window buttons.
- **Hardware drawer:** slides over the canvas from the telemetry pill or the engine row. It never moves the content under it.
- **Settings drawer:** the same kind of drawer, 640px wide, with the key pool and the token usage. It opens from the Settings row in the rail, from the token pill in the header, and from the Fuse Managed API card at the engine gate.

The window works down to 1180 x 720 without overflow.

## Design tokens: Obsidian and Cobalt

These values are locked. They are defined in `apps/desktop/renderer/src/index.css` and used through their Tailwind names.

| Tailwind name | Value | Use |
| --- | --- | --- |
| `shell` | `#050507` | Window frame and rail |
| `canvas` | `#0C0E12` | Canvas container and drawer |
| `card` | `#11141B` | Cards, dock, dialog, menus |
| `raised` | `#12151C` | Active workspace row, tags |
| `well` | `#080A0E` | Recessed pills, code, inputs |
| `line` | white at 7% | Borders |
| `line-strong` | white at 12% | The same border on hover |
| `hover` | white at 4% | Hovered row or icon button |
| `ink` | `#F4F5F7` | Primary text |
| `dim` | `#9CA3AF` | Secondary text |
| `mute` | `#6B7280` | Section labels, times, placeholders, separators |
| `cobalt` | `#2563EB` | Current stage, active dot, focus ring of the dock and the idea box, primary button |
| `cobalt-hover` | `#3B82F6` | Hovered primary button |
| `cobalt-soft` | `#60A5FA` | Highlighted code |

`mute` is about 4:1 on the dark surfaces, below the 4.5:1 that WCAG AA asks for. Never use it for text the user must read to act. Use `dim` for that.

The main process repeats `shell` as the window background in `apps/desktop/main/index.ts`, so change both together.

## UI rules

The standard is a native app with the finish of Linear, Arc, or an Apple pro app. A screen that could be an AI-generated SaaS template is a defect.

### Surfaces and space

- Depth comes from the steps `shell`, `canvas`, `card`, from recessed `well` surfaces, and from `line` borders. The canvas and cards have a 1px inner top highlight (`shadow-specular`). Rows inside a list or card have no divider lines between them. Space does the grouping.
- Only things that float (dock, dialog, menus, drawer) carry a shadow, and it is black, soft, and neutral.
- Spacing sits on a 4px grid. Same thing, same size: one row height and one gap per list, 16px padding in every card.
- Radii: 4 to 8px for tags, rows, inputs, and buttons, 12px for cards, 16px for the canvas, dock, and dialog. Only pills and status dots are fully round.

### Color

- Cobalt is reserved for the current lifecycle stage, active dots, the focused dock or idea box, and the primary button. The Fuse logo and highlighted code are the only other blue.
- Load bars, selected rows, and keyboard focus rings are neutral.
- Diff lines are the one place with green and red: a 10% tint behind added and removed lines, next to the + and - signs.
- No gradients, glows, colored shadows, glass, `backdrop-blur`, or background shapes. No purple, violet, indigo, or magenta.
- Errors use an alert icon, bright text, and a way to retry. There is no separate error color.

### Type and icons

- Inter for interface text. JetBrains Mono for live metrics, branch names, paths, times, and code. Both fonts ship with the app. Every number uses `tabular-nums`.
- Sizes are 11, 12, 13, and 14px, and 22px bold with -0.02em tracking for a mission title or a question. The sign-in and idea headings are 32px bold with -0.03em. Other text is 400 or 500. The brand name is 600, and 16px on the sign-in screen.
- Sentence case, with one exception: rail section labels are uppercase, 11px, `tracking-wider`, in `mute`.
- Icons come from `lucide-react`, 14 to 16px with a 1.5 stroke, in the color of the text beside them. No emoji, sparkles, robots, rockets, or wands, and no icon inside a tile or circle.

### Controls and motion

- A delete asks in place, inside the row: `Delete?`, Confirm, and Cancel. The keyboard starts on Cancel.
- Every control has hover, pressed, disabled, and focus states, works from the keyboard, and shows a 2px focus ring.
- Transitions name their properties and take 120ms with `ease-out`. Never animate width, height, or layout position. Nothing loops, pulses, or bounces.
- A status dot always has a text equivalent: solid is on, hollow is off, cobalt is active.

### Copy and data

- Short and literal, no marketing words, greetings, or exclamation marks. No trailing period on labels, headings, and one-line descriptions.
- Leave out a metric that was not measured. Never print "Not measured", and never ship invented numbers.
- The UI must not suggest that an agent will act when none will. The dock says what Send does, for example "Asks the next question. No agent runs", "Runs Claude Code", or "Saves a note".

### Window

- The window has no native title bar. The rail header and the canvas header are the drag region, and controls inside them opt out.
- On Windows and Linux the page draws minimize, maximize, and close, and calls `window.fuse.controlWindow`. On macOS the system draws its own buttons over the rail header.

## Code conventions

- Relative imports include the `.ts` or `.tsx` extension.
- Use only erasable TypeScript syntax: no enums, namespaces, or parameter properties.
