# Fuse agent rules

Fuse is an Electron desktop app that acts as a technical co-founder with three personas: Fuse Mentor turns an idea into a locked spec, Fuse Agent builds it, and Fuse Bot explains the checks and gets it ready to ship. The models behind them are reached through one Cloudflare Worker, `services/fuse-proxy`. The product blueprint is in [docs/PRD.md](docs/PRD.md).

## Stack

npm workspaces, Electron with electron-vite, TypeScript (strict), React, Vite, Tailwind CSS v4. SQLite (`node:sqlite`) for local persistence. The proxy is a Cloudflare Worker, deployed with wrangler. Use npm, not pnpm or yarn. Node 22.18 or later is required.

## Commands

Run these from the repo root.

| Command | What it does |
| --- | --- |
| `npm install` | Install all workspaces. Run it once in every new worktree. |
| `npm run dev` | Start the app with hot reload. The first run downloads Electron. |
| `npm run build` | Build main, preload, and renderer into `apps/desktop/out/` |
| `npm run dist` | Build the Windows installer, `apps/desktop/release/Fuse-Setup.exe`. It needs `apps/desktop/.env`, and it is not signed |
| `npm run typecheck` | Typecheck every workspace |
| `npm test` | Run tests with Node's built-in test runner (`*.test.ts`) |
| `npm run dev -w services/fuse-proxy` | Run the proxy on this PC, with test keys from `services/fuse-proxy/.dev.vars` |
| `npm run deploy -w services/fuse-proxy` | Deploy the proxy. Only the user does this |
| `node scripts/upload-keys-to-cloudflare.mjs "<file>"` | Upload the key list to the proxy's secrets. Only the user does this |

Fuse needs `apps/desktop/.env`. Copy `.env.example` and fill in the Supabase project URL, the public anon key, and the proxy's URL. Never put a service role key, an OAuth client secret, or a provider's API key in Fuse: everything named `VITE_*` ships inside the app. `FUSE_PROXY_URL` in the environment wins over `VITE_FUSE_PROXY_URL`, for a proxy on this PC.

The installed Fuse and `npm run dev` share the same data in `%APPDATA%\Fuse`, and only one of them can be open at a time. The installed one changes only when a new installer runs.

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

The persona names are grouped under `window.fuse.personas`: their type is in `packages/shared/src/fuse-network.ts`, their channels are in `IPC_PERSONA_CHANNELS`, and their logic is in `apps/desktop/main/personas.ts`.

The sign-in methods are grouped under `window.fuse.auth`: their type is in `packages/shared/src/auth.ts`, their channels are in `IPC_AUTH_CHANNELS`, and their handlers are in `apps/desktop/main/sign-in.ts`.

`onRunEvent` and `onTelemetry` are the streams. A run's last event (`done` or `error`) is sent only after the run is on record, so the page reads `getMissionExecution` again when it arrives.

Keep Electron's `sandbox`, `contextIsolation`, and `nodeIntegration` settings at their secure defaults.

## The cloud proxy

The app sends `POST /v1/chat` with a persona, a task type, the persona's name, the messages, and the state of the session. The contract is in `packages/shared/src/fuse-network.ts`, and both sides import it. The proxy picks the provider, the key, and the model.

| Part | Where |
| --- | --- |
| Routes, limits, and the answer that keeps a slow connection open | `services/fuse-proxy/src/index.ts` |
| The checks on a request from outside | `services/fuse-proxy/src/chat-request.ts` |
| Key rotation, cooldowns, and failover between providers | `services/fuse-proxy/src/key-pool.ts` |
| Endpoints, and the models of each role | `services/fuse-proxy/src/providers.ts` |
| What each persona is told, and how its answer is read | `services/fuse-proxy/src/prompts.ts` |
| The app's side of it | `packages/agent-core/src/providers/fuse-proxy-client.ts` |
| From a key list to the secrets | `scripts/upload-keys-to-cloudflare.mjs` |

- **Provider keys live in the Worker's secrets only**: `FUSE_KEY_POOL_JSON`, and `FUSE_KEY_POOL_JSON_2` and so on, because a secret holds 5 KB. Never in the app, in git, in a log, in an error, or in an answer. `GET /health` returns counts.
- The user never enters a key and never picks a provider or a model. The app must not name one: a failure says what the user can do, and nothing about who failed.
- The proxy is public, and its rate limits per client and address protect the pool only roughly. Do not send it anything about the user.
- The log gets providers, models, and status codes. Never a key, a message, or what a provider wrote.
- A slow answer starts with spaces and status 200, so a client must look for `error` in the body before it trusts the status.
- Change the contract, the proxy, and the app in one commit. An app that is already installed keeps talking to the new proxy, so do not remove a field or give it a new meaning.

## Missions and runs

| Part | Where |
| --- | --- |
| Stage names, stage gates, shared by both sides | `packages/shared/src/lifecycle.ts` |
| The 11 checkpoints and the spec's fields | `packages/shared/src/spec-checkpoints.ts` |
| What an answer of the Mentor settles, checked on both sides | `packages/shared/src/spec-update.ts` |
| The spec's state and `MISSION_SPEC.md` | `packages/agent-core/src/mentor/` |
| The Director: from an order to the build prompt | `packages/agent-core/src/director/` |
| Token usage by persona | `packages/shared/src/token-usage.ts`, and the ledger in `apps/desktop/main/db/` |
| What a mission needs from the user, and the data behind the pages | `packages/shared/src/overview.ts`, and `apps/desktop/main/overview.ts` |
| Runners. The app uses `managed-runner.ts` only | `packages/agent-core/src/runners/` |
| Worktrees, diffs, and merges | `packages/agent-core/src/git/` |
| Checks for Verify | `packages/agent-core/src/verify.ts` |
| Mentor sessions and the spec lock. Free of Electron | `apps/desktop/main/mentor.ts` |
| The permission checks for a build | `apps/desktop/main/engines.ts` |
| One run per mission, the gates, and storage. Free of Electron, so tests can drive it | `apps/desktop/main/execution.ts` |
| The page's side of the conversation | `apps/desktop/renderer/src/lib/useMentor.ts` |
| The page's side of messages, runs, and checks | `apps/desktop/renderer/src/lib/useMission.ts` |
| The page's side of the persona names | `apps/desktop/renderer/src/lib/usePersonas.ts` |
| The pages about all missions, one file each, and their list | `apps/desktop/renderer/src/components/pages/`, and `lib/pages.ts` |
| Sign-in: the callback server and the stored session | `apps/desktop/main/sign-in.ts`, `callback-server.ts`, and `auth.ts` |
| Sign-in: the page's side | `apps/desktop/renderer/src/lib/useAuth.ts` |

- The renderer uses the gates to disable what would be refused. The main process enforces them.
- Only a stage gate moves a mission. A click on the lifecycle bar opens a finished stage for reading, and nothing else.
- Rename a stage in `STAGE_LABELS` only. Never write a stage name into a component.
- **Talk is natural.** Any message is welcome, "hi" included, and gets a normal answer. Never add a check that refuses short or off-topic text. The Mentor settles a checkpoint only from what the user really said, and the page shows the progress without asking for it.
- **Nothing is read, run, or built without a grant.** Fuse never reads a mission's folder, writes to it, or runs a command for it unless SQLite holds an `EnginePermissionGrant` for that mission, with all three permissions on. The checks are in the main process, not only in the UI. A conversation needs no grant: it sends the talk and the spec, and no files.
- Run checks in Verify is its own permission, and needs the build grant too.
- A build sends the project's files to the proxy and the AI services behind it. The gate says so. `isSecretFile` in `file-writer.ts` keeps `.env`, keys, and credentials out. Extend it, never bypass it.
- The pages read SQLite only. They run no git, read no project folder, and start no build. The stored checks can therefore be out of date, so a page says "Checks passed" and never "Ready to ship". Only the mission page compares them with the files.
- Every answer goes into the token ledger. When a provider sends no usage, the count is an estimate from the length of the text.
- A message that gets no answer is not kept. Its text goes back into the box, with the reason and a way to retry.
- A locked spec never changes. Build opens only after the lock and the grant. Discarding returns to Build.
- The build prompt comes only from `directOrder`. It is stored with the order, and the page shows it. Never add to a prompt after that.
- Never start a build unless the user asks for one: with the Start build button, or with a message that Fuse Agent answers with a plan.
- Deleting a mission ends its run, then removes its worktree, branch, and rows. Deleting a workspace removes rows only. Never touch its folder.
- Sign-in opens in the system browser and returns to `AUTH_CALLBACK_URL`, a server on `127.0.0.1` that runs only while a sign-in is open. Supabase must list that address. Never put anything from the request into its page.
- The page exchanges the code, because only its Supabase client holds the matching PKCE verifier. Only a missing stored session means signed out: a failed renewal does not, so Fuse also opens offline.
- Never touch the user's checkout, except to fast-forward it at Ship.
- Never delete a worktree with `git worktree remove`: on Windows it can follow a junction out of the folder. Use `removeWorktree`.
- Ending a run ends everything it started. Test a change to `killTree` with a process that is still starting children.
- The CLI and Ollama runners, and the model routing and status in `packages/agent-core/src/local-brain/`, are kept with their tests, and the app does not reach them. The hardware scan in the same folder is in use.

## Design direction

- **Product:** Fuse takes each mission from Plan to Ship with three personas, and builds in the developer's own repository on their own PC.
- **Character:** exact, steady, current-carrying.
- **World:** the electrical panel. Obsidian enamel, a glass fuse, one live conductor.
- **Moment:** the logo on the start screen, and the code card inside a mission. Everything around them stays quiet.
- **Signature:** the Fuse logo, three parallel cobalt blades. Its geometry and colors are locked in `FuseLogo.tsx`. Never redraw, recolor, outline, or animate it. Use it in the rail header, on the sign-in and idea screens, on the browser page that ends a sign-in, and as the app icon (`apps/desktop/resources/`) only.

## Layout

Two panes, with no permanent right sidebar. Sign-in and "What is your idea?" come before them, each as one centered column on the bare shell (`FocusFrame.tsx`). The Mentor conversation and the build gate fill the canvas next to the rail.

- **Rail:** 248px, directly on the shell. Brand header, the pages, Workspaces, Missions, Personas, and at the bottom the Settings row and the account row with Sign out. Everything between the header and the Settings row scrolls as one.
- **Canvas:** one raised container, inset 8px from the top, right, and bottom of the window. It holds a 56px header, a content column of at most 780px, and the command dock. A page has a column of at most 1040px instead, and its dock, if it has one, scrolls with it.
- **Pages:** Home, Board, Team, Memory, Runs, and Usage, about the missions of all workspaces. A page is in the rail once it is built, and never as a placeholder. Fuse opens with Home. Each page has a loading, an empty, and an error state. `App.tsx` only switches between them.
- **Header:** breadcrumb on the left, the 5-stage switch in the center, and on the right the token pill once tokens were used, the telemetry pill, and the window buttons. On a page, its name takes the place of the breadcrumb and the switch.
- **Hardware drawer:** slides over the canvas from the telemetry pill. It never moves the content under it.
- **Settings drawer:** the same drawer, with the persona names and the token usage. It opens from the Settings row and the Personas section in the rail, and from the token pill in the header.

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
- Charts are neutral too: `ink`, `dim`, and `mute`, with a text label and a number for each series. A series keeps its shade: Fuse Mentor is `ink`, Fuse Agent is `dim`, and Fuse Bot is `mute`. Cobalt marks only what is active now.
- A plain dot grid is the one background pattern, and only Board may use it.
- Diff lines are the one place with green and red: a 10% tint behind added and removed lines, next to the + and - signs.
- No gradients, glows, colored shadows, glass, `backdrop-blur`, or background shapes. No purple, violet, indigo, or magenta.
- Errors use an alert icon, bright text, and a way to retry. There is no separate error color.

### Type and icons

- Inter for interface text. JetBrains Mono for live metrics, branch names, paths, times, and code. Both fonts ship with the app. Every number uses `tabular-nums`.
- Sizes are 11, 12, 13, and 14px, and 22px bold with -0.02em tracking for a mission title, a question, or a figure. The sign-in and idea headings are 32px bold with -0.03em. Other text is 400 or 500. The brand name is 600, and 16px on the sign-in screen.
- `DotNumber` sets a number in 5 x 7 dots, in `ink` and without a glow, like a readout on the electrical panel. It is for the one or two main figures of a page, and nothing else. Smaller figures are 22px bold.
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
- The UI must not suggest that an agent will act when none will. The dock says what Send does, for example "Fuse Mentor answers. Nothing is built yet", or "Answers, or builds what you ask for". Use the persona's name as the user set it.

### Window

- The window has no native title bar. The rail header and the canvas header are the drag region, and controls inside them opt out.
- On Windows and Linux the page draws minimize, maximize, and close, and calls `window.fuse.controlWindow`. On macOS the system draws its own buttons over the rail header.

## Code conventions

- Relative imports include the `.ts` or `.tsx` extension.
- Use only erasable TypeScript syntax: no enums, namespaces, or parameter properties.

# Git Sync Rules
- Before making any code changes, run `git pull --rebase` to get the latest updates.
- After finishing any code changes, automatically run:
  `git add .`
  `git commit -m "<short description of what you changed>"`
  `git push`
- If `git push` is rejected, run `git pull --rebase` and push again.
