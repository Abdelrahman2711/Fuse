# Fuse agent rules

Fuse is an Electron desktop command center for AI coding agents. The product blueprint is in [docs/PRD.md](docs/PRD.md).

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

## Folder ownership

| Owner | Folders |
| --- | --- |
| **Leader (Claude)** | `packages/shared/`, `packages/agent-core/`, `packages/mcp-server/`, `apps/desktop/main/`, `apps/desktop/preload/` |
| **UI Builder (Antigravity)** | `apps/desktop/renderer/` |

- Never modify a file outside your territory.
- The leader also owns everything not listed above: root files, `docs/`, every `package.json`, `package-lock.json`, and `apps/desktop/electron.vite.config.ts`. The UI Builder asks the leader for new dependencies.
- Cross-boundary communication goes strictly through the typed IPC contracts in `packages/shared`. The renderer reaches the main process only through `window.fuse`.
- The renderer imports from `@fuse/shared` only. It never imports `electron`, Node modules, or `@fuse/agent-core`.
- If a contract is missing something, stop and ask the leader. Do not work around it with a cast, a local copy of a type, or a second channel.

## IPC contracts

`FuseIpcApi` in `packages/shared/src/ipc.ts` is the whole surface between the two sides. To add a method, the leader updates, in one commit on `main`:

1. `FuseIpcApi` and `IPC_INVOKE_CHANNELS` in `packages/shared/src/ipc.ts`
2. The handler in `apps/desktop/main/ipc.ts`
3. The bridge in `apps/desktop/preload/index.ts`

`npm run typecheck` fails if any of the three is missing. A `null` metric means "not measured": show it as unavailable, never as zero.

Keep Electron's `sandbox`, `contextIsolation`, and `nodeIntegration` settings at their secure defaults.

## Design tokens: Cobalt / Electric Blue

These values are locked. They are defined as Tailwind colors in `apps/desktop/renderer/src/index.css`.

| Tailwind color | Value | Use |
| --- | --- | --- |
| `chassis` | `#0B0F17` | App background, deep slate/obsidian |
| `surface` | `#121826` | Elevated tactical panels |
| `edge` | `#1E293B` | 1px borders |
| `cobalt` | `#2563EB` | Primary accent, filled controls |
| `electric` | `#3B82F6` | Primary accent, active and focus states |
| `glow` | `#60A5FA` | Electric glow, live readouts |

## UI rules: Mission Control × Tactile

- Keep the three zones: left rail (Mission & Fleet), center canvas (Command & Execution), right inspector (Telemetry & Hardware).
- Use the token classes (`bg-surface`, `border-edge`). Do not hard-code token hex values in components.
- Separate panels with crisp 1px `edge` borders.
- Give controls a subtle tactile bevel and a visible pressed state.
- Show state with status LEDs, and always pair an LED with a text label.
- Set telemetry readouts in monospace.
- Reserve blue for actions, active state, and live data.
- The page draws its own 48px title bar with a drag region. The OS draws the window buttons over it, so keep content inside `env(titlebar-area-x)` and `env(titlebar-area-width)`.
- Every control works from the keyboard and has a visible focus ring.
- Show real data or an honest empty state. Never ship invented numbers.

## Code conventions

- Relative imports include the `.ts` or `.tsx` extension.
- Use only erasable TypeScript syntax: no enums, namespaces, or parameter properties.
