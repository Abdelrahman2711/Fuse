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
| `chassis` | `#0B0F17` | Title bar, center canvas, recessed wells |
| `surface` | `#121826` | Side panes, raised controls |
| `edge` | `#1E293B` | 1px borders and hairlines |
| `cobalt` | `#2563EB` | Primary action fill, selected switch position |
| `electric` | `#3B82F6` | Selection marker, focus ring, LED of a running agent |

Text uses Tailwind `slate` 100, 300, and 400. Those and the tokens above are the whole palette.

## UI rules: a precision desktop tool

The standard is Linear, Raycast, Warp, or a hardware console. A screen that could be an AI-generated SaaS template is a defect.

### Banned

- **Color:** purple, violet, indigo, magenta, cyan, and every gradient. Blue on anything that is not a primary action, a selection, a focused control, or a running agent. That includes headings, icons, readouts, meters, and badges.
- **Effects:** `backdrop-blur`, glows, colored shadows, neon outlines, background shapes.
- **Icons:** emoji, sparkles, robots, rockets, wands, icons inside a tile or circle, and icons that only repeat the label next to them.
- **Layout:** floating cards, cards inside cards, bento grids, vanity metric tiles, radii above 8px, padding above 16px.
- **Copy:** marketing words, encouragement, chatbot phrasing, exclamation marks, and text that explains the interface.
- **Motion:** `animate-pulse`, `animate-bounce`, `animate-spin`, skeleton shimmer, page transitions, and any transition over 150ms.

### Required

- **Panes:** three full-height panes divided by 1px `edge` hairlines: left rail (Mission & Fleet), center canvas (Command & Execution), right inspector (Telemetry & Hardware). Sections inside a pane stack and are divided by hairlines. Lists and readouts are rows.
- **Depth:** hairlines, an inner top highlight of `inset 0 1px 0 rgba(255,255,255,0.04)`, and steps between surfaces. Nothing else.
- **Density:** 4px and 8px grid. Radii are 4px to 6px, 8px at most for a dialog.
- **Controls:** they feel like physical switches, with distinct hover, pressed, active, and disabled states. Every control works from the keyboard and has a visible focus ring.
- **Type:** sans-serif for labels and prose. Monospace with `tabular-nums` for every number, unit, path, branch, timestamp, version, and model ID, so nothing shifts when a value updates.
- **Status:** an LED always has a text label. Solid means on, a hollow ring means off, and blue means an agent is running. Only a running agent's LED may animate, and quietly.
- **Errors:** an alert icon, a plain statement of what failed, and a way to retry. No separate error color.
- **Copy:** short, literal, and operational, such as `NO ACTIVE MISSION`, `HARDWARE IDLE`, or `READY`.
- **Data:** show real data or an honest empty state. Never ship invented numbers.
- **Tokens:** use the token classes (`bg-surface`, `border-edge`). Do not hard-code token hex values in components.
- **Title bar:** the page draws its own 48px title bar with a drag region. The OS draws the window buttons over it, so keep content inside `env(titlebar-area-x)` and `env(titlebar-area-width)`.

## Code conventions

- Relative imports include the `.ts` or `.tsx` extension.
- Use only erasable TypeScript syntax: no enums, namespaces, or parameter properties.
