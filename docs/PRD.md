# Fuse v1 PRD

Status: locked. Changes to this blueprint land on `main`.

## Product

Fuse is a desktop command center for AI coding agents. It runs cloud agents and a built-in local model side by side, and moves each mission through one fixed lifecycle.

### Launch phases

| Phase | Scope |
| --- | --- |
| Phase 1 | Free GitHub launch for 50 users |
| Phase 2 | Paid scale-up |

## Agent lifecycle

Every mission moves through five stages, in this order:

**Plan → Spec → Build → Verify → Ship**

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

### Canvas: Command and Execution

- Header: breadcrumb, 5-stage lifecycle switch, live telemetry pill, window buttons
- Start screen with quick start actions when no mission is open
- Active mission stream: agent timeline, code, and diffs
- Active worktree and files
- Floating command dock with an agent selector and the current git branch

### Slide-over drawer: Hardware and Local Brain

- System load: CPU and RAM, plus GPU, VRAM, token, and latency meters once they are measured
- Hardware profile from the PC Spec Scanner, with a rescan action
- Local Brain engine status and recommended model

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

The model list and thresholds are in `packages/agent-core/src/local-brain/routing.ts`. They are estimates from published model sizes and GGUF headers. Replace them with measurements once Fuse can run models.

## Tech stack

| Area | Choice |
| --- | --- |
| Monorepo | npm workspaces (pnpm was not installed when the repo was created) |
| Desktop shell | Electron, built with electron-vite |
| Language | TypeScript, strict |
| Renderer | React, Vite, Tailwind CSS |
| Local persistence | SQLite through Node's built-in `node:sqlite` |

`node:sqlite` replaces `better-sqlite3`: Electron ships it, so no worktree or user machine needs native build tools, and the same store runs in plain Node tests.
