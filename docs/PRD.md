# Fuse v1 PRD

Status: locked. Changes to this blueprint land on `main`.

## Product

Fuse is a technical co-founder on the desktop. It has two jobs:

- **The Mentor** talks an idea through with the user, one checkpoint at a time, until there is a spec worth building.
- **The Director** turns each of the user's orders into an exact prompt for the build engine, based on the locked spec, and shows that prompt and the changes it caused.

The engine that writes the code is the user's choice: their own command-line agent, OpenCode, a local model, or later Fuse's own API. Fuse is not a form with fixed questions, and it never runs a command that the user did not allow.

### Launch phases

| Phase | Scope |
| --- | --- |
| Phase 1 | Free GitHub launch for 50 users |
| Phase 2 | Paid scale-up |

## From sign-in to a mission

1. **Sign in** with Google or GitHub, once. The page opens in the system browser and returns to Fuse at `http://127.0.0.1:48291/auth/callback`, where Fuse listens only while a sign-in is open. The session is encrypted on the PC, so Fuse stays signed in after a restart and also opens offline.
2. **"What is your idea?"** follows every sign-in, every start without a mission, and every New mission. The user picks the folder. Nothing in it is read.
3. **The Mentor conversation** goes through 11 checkpoints. It asks, pushes back on vague answers, suggests, and records each decision in the spec, which the user can open at any time.
4. **Spec lock.** The user locks the spec. Nothing changes it after that.
5. **Build engine gate.** The user picks one of four engines and allows what it may do. Then the workspace opens at Build.

Sign-in opens the app and nothing more for now: missions, projects, and output stay on the PC.

### The 11 checkpoints

| Stage | Checkpoints |
| --- | --- |
| Plan | 1 Core Problem & Audience, 2 One-Sentence Pitch & Differentiation, 3 MVP Scope (Must-Haves vs. Cut List), 4 User Journey & Core Flows, 5 Look, Feel & Brand Identity |
| Spec | 6 Platform & Tech Stack, 7 AI, Agents & Integrations, 8 Auth, Data & Security, 9 Constraints, Hardware & Edge Cases, 10 Milestones & Build Order, 11 Final Blueprint Review & Spec Lock |

The Mentor works without any engine: its guided questions are part of Fuse and run nothing. The user can link Claude Code, OpenCode, or Local Brain to write the Mentor's side. A linked engine gets the conversation only, with no project files and no tools. When it cannot answer, the guided question follows with the reason, so the conversation never dead-ends.

### The build engine gate

| Engine | What it needs |
| --- | --- |
| Connect Your MCP / Local Agent | A command that reads its instructions from standard input, and three permissions that start off |
| Guided OpenCode Setup | OpenCode on the PC. Fuse looks it up in the PATH and does not run it. The same three permissions |
| Local Open-Source Model (Local Brain) | Ollama, a model that fits in the free RAM with 3 GB to spare, and one confirmation |
| Fuse Managed API (Tokens) | Coming next: a managed key pool with token metering. The types are in place, the service is not |

The three permissions are: read and write files in the workspace, create an isolated worktree and branch, and run terminal commands. A build needs all three. They are stored per mission and engine. Without them, the main process starts nothing for that mission.

## Agent lifecycle

Every mission moves through five stages, in this order:

**Plan → Spec → Build → Verify → Ship**

| Stage | What happens | Opens when |
| --- | --- | --- |
| Plan | The Mentor conversation, checkpoints 1 to 5 | Always |
| Spec | The Mentor conversation, checkpoints 6 to 11, and the lock | Checkpoint 5 is done |
| Build | The Director briefs the engine, and the engine edits the mission's worktree | The spec is locked and a build engine is approved |
| Verify | Fuse runs the project's own typecheck, build, and test scripts. | A build finished |
| Ship | Fuse commits the worktree and brings the base branch up to it, or discards it. | Every check passed, and no file changed since |

The main process enforces these gates. The rule is `stageBlocker` in `packages/shared/src/lifecycle.ts`, next to the stage names.

In the lifecycle bar, finished stages open for reading, and later stages stay locked. Discarding the changes returns a mission to Build, because its spec stays locked.

### The Director

- Every order becomes one prompt. It holds the order, the locked spec, a short summary of the workspace, and the checks that failed last.
- The prompt is stored with the order. "Director Prompt & Live Diff" under each run shows it, together with the changes in the worktree while the engine works.
- Fuse does not start a build by itself. The user presses Start build or sends an order.

### Running agents

- **Claude Code** runs through its CLI on the user's PC, with the user's own login. It gets the project's settings, not the user's personal hooks, plugins, or MCP servers.
- **OpenCode** runs through its CLI with rules that Fuse sets, so a project's own config cannot loosen them.
- **Any other command-line agent** gets the prompt on standard input. Fuse shows its output as text. An MCP server address is refused with the reason, because a server cannot build on its own.
- **Local Brain** runs through Ollama and answers with whole files, which Fuse writes into the worktree.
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
- Start screen with "What is your idea?" when no mission is open
- Plan and Spec: the Mentor conversation, the checkpoint progress, and the spec drawer
- After the lock: the build engine gate
- Build: orders, engine runs as they happen, and the Director Prompt & Live Diff toggle
- Verify and Ship: changed files and check results
- Next step bar: what this stage still needs, and the button that moves on
- Floating command dock with the approved engine, the current git branch, and Send or Stop

### Slide-over drawer: Hardware and Local Brain

- System load: CPU and RAM, plus GPU, VRAM, token, and latency meters once they are measured
- Hardware profile from the PC Spec Scanner, with a rescan action
- Local Brain engine status, recommended model, and Start or Stop for Ollama

## Hybrid local/cloud architecture

- **Cloud agents:** Claude Code, OpenCode, and any other command-line agent the user has.
- **Local Brain:** a local model for Free-tier users.

### Local Brain routing

The PC Spec Scanner detects the hardware, and Fuse recommends one of two engines. Builds and the Mentor use Ollama for now, whatever the recommendation is.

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
