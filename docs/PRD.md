# Fuse v1 PRD

Status: locked. Changes to this blueprint go through the leader on `main`.

## Product

Fuse is a 3-zone desktop command center for AI coding agents. It runs cloud agents and a built-in local model side by side, and moves each mission through one fixed lifecycle.

### Launch phases

| Phase | Scope |
| --- | --- |
| Phase 1 | Free GitHub launch for 50 users |
| Phase 2 | Paid scale-up |

## Agent lifecycle

Every mission moves through five stages, in this order:

**Plan → Spec → Build → Verify → Ship**

## Visual identity: Cobalt / Electric Blue

The aesthetic is a precision desktop tool. The binding UI rules are in [AGENTS.md](../AGENTS.md).

| Role | Value |
| --- | --- |
| Chassis (deep slate/obsidian background) | `#0B0F17` |
| Surface (elevated tactical panels) | `#121826` |
| Border (crisp, 1px) | `#1E293B` |
| Primary accent (Cobalt) | `#2563EB` |
| Primary accent (Electric Blue) | `#3B82F6` |

Controls feel like physical switches. State is shown with labeled status LEDs. Telemetry readouts are monospace.

## Layout: 3-zone command center

### Zone 1: left rail, Mission & Fleet

- Workspaces and projects
- 5-stage lifecycle tracker
- Roster of connected agents and models
- Local Brain quick-status pill

### Zone 2: center canvas, Command & Execution

- Active mission stream
- Agent timeline and diffs
- Tactile command composer

### Zone 3: right inspector, Telemetry & Hardware

- Live PC Spec Scanner readout: CPU, RAM, GPU, VRAM
- Local Brain engine status
- Active worktree and files
- Token and latency meters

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
