# Fuse v1 PRD

Status: locked. Changes to this blueprint land on `main`.

## Product

Fuse is a desktop command center for AI coding agents. It runs cloud agents and a built-in local model side by side, and moves each mission through one fixed lifecycle.

### Launch phases

| Phase | Scope |
| --- | --- |
| Phase 1 | Free GitHub launch for 50 users |
| Phase 2 | Paid scale-up |

## From sign-in to a mission

1. **Sign in** with Google or GitHub, once. The page opens in the system browser and returns to Fuse at `http://127.0.0.1:48291/auth/callback`, where Fuse listens only while a sign-in is open. The session is encrypted on the PC, so Fuse stays signed in after a restart and also opens offline.
2. **"What is your idea?"** follows every sign-in, every start without a mission, and every New mission. The user picks the agent and the folder.
3. **Questions.** The chosen agent reads the project and asks 3 or 4 questions about the idea, one at a time, with options and room for the user's own words. Any question can be skipped. When the agent cannot answer, a standard set follows with the reason.
4. **Launch.** The idea and the answers are stored with the mission as its brief. Every agent run of that mission gets them.

Sign-in opens the app and nothing more for now: missions, projects, and output stay on the PC.

## Agent lifecycle

Every mission moves through five stages, in this order:

**Plan → Spec → Build → Verify → Ship**

| Stage | What happens | Opens when |
| --- | --- | --- |
| Plan | An agent reads the project and writes a plan. It cannot edit files. | Always |
| Spec | Optional. An agent turns the plan into contracts and checks. It cannot edit files. | A plan finished |
| Build | An agent edits the mission's worktree. | The user approved a plan or spec |
| Verify | Fuse runs the project's own typecheck, build, and test scripts. | A build finished |
| Ship | Fuse commits the worktree and brings the base branch up to it, or discards it. | Every check passed, and no file changed since |

The main process enforces these gates. The rule is `stageBlocker` in `packages/shared/src/lifecycle.ts`, next to the stage names.

A mission only moves through the button of its current stage. In the lifecycle bar, finished stages open for reading, and later stages stay locked.

### Running agents

- **Claude** runs through the Claude Code CLI on the user's PC, with the user's own login. It gets the project's settings, not the user's personal hooks, plugins, or MCP servers.
- **Local Brain** runs through Ollama. It answers with text only, so it can plan and write specs but not build.
- Antigravity and Codex cannot run missions yet.
- One run per mission at a time. A run ends when it finishes, fails, or is stopped, and it never outlives Fuse.
- Every run, its output, and the last checks are stored on the PC.

### Deleting

- Deleting a mission stops its agent and removes its worktree, its branch, and its history.
- Deleting a workspace removes it and its missions from Fuse. Nothing in its folder is touched, so worktrees and `fuse/` branches that are left there stay too.

### Isolation

- In a git repository, each mission works in its own worktree, `.fuse-worktrees/mission-<id>`, on its own branch, `fuse/<title>`. The user's checkout stays untouched until Ship.
- Uncommitted changes in the checkout are not part of the mission.
- Ship never leaves a conflict in the checkout. When the base branch moved, Fuse merges it into the mission first and asks for new checks.
- Without a git repository, the agent edits the folder itself, and the UI says so before the user approves.
- Checks run the project's scripts on the user's PC without a sandbox. Only Node projects have checks for now.

## Visual identity: Obsidian and Cobalt

A native desktop app: an obsidian shell, one raised canvas, soft borders, and one blue accent. The binding design tokens and UI rules are in [AGENTS.md](../AGENTS.md).

| Role | Value |
| --- | --- |
| Window frame and rail | `#050507` |
| Canvas | `#0C0E12` |
| Cards and command dock | `#11141B` |
| Recessed pills and code | `#080A0E` |
| Borders | White at 7% |
| Accent (Cobalt) | `#2563EB` |

## Layout: two panes and a drawer

### Left rail: Mission and Fleet

- Fuse logo and app status
- Workspaces, and the missions of the active workspace
- Agent squad: connected agents and their models
- Local engine status
- Account, with Sign out

### Canvas: Command and Execution

- Header: breadcrumb, 5-stage lifecycle switch, live telemetry pill, window buttons
- Start screen with quick start actions when no mission is open
- Active mission stream: agent runs as they happen, with their steps, terminal output, and diffs
- Changed files and check results of the mission
- Next step bar: what this stage still needs, and the button that moves on
- Floating command dock with an agent selector, the current git branch, and Send or Stop

### Slide-over drawer: Hardware and Local Brain

- System load: CPU and RAM, plus GPU, VRAM, token, and latency meters once they are measured
- Hardware profile from the PC Spec Scanner, with a rescan action
- Local Brain engine status, recommended model, and Start or Stop for Ollama

## Hybrid local/cloud architecture

- **Cloud agents:** Claude, Antigravity, Codex, and others.
- **Local Brain:** a built-in local model for Free-tier users.

### Local Brain routing

The PC Spec Scanner detects the hardware, and Fuse picks one of two engines automatically.

| Order | Engine | Used when |
| --- | --- | --- |
| 1 | **Magnitude CLI** | The GPU is NVIDIA, AMD, Apple Silicon, or otherwise supports the Vulkan atomics Magnitude needs. Gives fast sparse-MoE streaming. |
| 2 | **Ollama** (`llama.cpp` with Vulkan or CPU) | Automatic fallback when `shaderBufferInt64Atomics` is missing, such as on Intel Iris Xe laptops, and on CPU-only machines. |

Routing rules:

- Magnitude's Vulkan backend needs `shaderBufferInt64Atomics`. NVIDIA and Apple GPUs use CUDA and Metal, so an unknown Vulkan capability does not rule them out. For every other GPU, unknown counts as missing and the machine falls back to Ollama.
- If no Magnitude model fits the GPU's memory, the machine falls back to Ollama.
- Ollama ignores integrated GPUs unless `OLLAMA_IGPU_ENABLE=1` is set, so Iris Xe laptops run on the CPU by default.
- RAM headroom: Fuse plans with the free RAM less a reserve of 2 GiB or 10% of total RAM, whichever is larger.
- Context cap: the largest step that fits next to the model. Steps are 8K, 16K, and 32K for Ollama, and 32K, 64K, and 128K for Magnitude.
- Users must never hit an out-of-memory crash or a 409 error from a local engine.

The model list and thresholds are in `packages/agent-core/src/local-brain/routing.ts`. They are estimates from published model sizes and GGUF headers. Replace them with measurements from real runs.

## Tech stack

| Area | Choice |
| --- | --- |
| Monorepo | npm workspaces (pnpm was not installed when the repo was created) |
| Desktop shell | Electron, built with electron-vite |
| Language | TypeScript, strict |
| Renderer | React, Vite, Tailwind CSS |
| Local persistence | SQLite through Node's built-in `node:sqlite` |
| Sign-in | Supabase Auth with Google and GitHub |

`node:sqlite` replaces `better-sqlite3`: Electron ships it, so no worktree or user machine needs native build tools, and the same store runs in plain Node tests.
