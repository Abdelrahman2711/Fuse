# Fuse v1 PRD

Status: locked. Changes to this blueprint land on `main`.

## Product

Fuse is a technical co-founder on the desktop. The user knows it as three personas, and can rename each of them:

- **Fuse Mentor** (Planning & Spec) talks an idea through with the user until there is a spec worth building.
- **Fuse Agent** (Director & Builder) turns what the user asks for into an exact prompt, based on the locked spec, builds it, and shows that prompt and the changes it caused.
- **Fuse Bot** (Verifier & Ship) explains the checks and gets the mission ready to ship.

There is nothing to set up. The user never enters an API key and never picks a model or a provider. Fuse is not a form with fixed questions, and it never touches a project before the user allows it.

### Launch phases

| Phase | Scope |
| --- | --- |
| Phase 1 | Free GitHub launch for 50 users |
| Phase 2 | Paid scale-up |

## From sign-in to a mission

1. **Sign in** with Google or GitHub, once. The page opens in the system browser and returns to Fuse at `http://127.0.0.1:48291/auth/callback`, where Fuse listens only while a sign-in is open. The session is encrypted on the PC, so Fuse stays signed in after a restart and also opens offline.
2. **"What is your idea?"** follows every sign-in, every start without a mission, and every New mission. The user picks the folder. Nothing in it is read.
3. **The Mentor conversation** is an ordinary conversation. "hi" gets a friendly answer. While they talk, Fuse Mentor records what is settled on 11 checkpoints, and the user can open the spec at any time.
4. **Spec lock.** The user locks the spec. Nothing changes it after that.
5. **Build gate.** The user allows Fuse Agent to build in the project. Then the workspace opens at Build.

Sign-in opens the app and nothing more for now: missions, projects, and output stay on the PC.

### The 11 checkpoints

| Stage | Checkpoints |
| --- | --- |
| Plan | 1 Core Problem & Audience, 2 One-Sentence Pitch & Differentiation, 3 MVP Scope (Must-Haves vs. Cut List), 4 User Journey & Core Flows, 5 Look, Feel & Brand Identity |
| Spec | 6 Platform & Tech Stack, 7 AI, Agents & Integrations, 8 Auth, Data & Security, 9 Constraints, Hardware & Edge Cases, 10 Milestones & Build Order, 11 Final Blueprint Review & Spec Lock |

The checkpoints are progress, not questions. Fuse Mentor settles one only from what the user really said, never scolds, and follows the user when they change the subject. When no answer comes, the message goes back into the box with the reason.

### The build gate

Three permissions, which start off: read and write files in the project, create an isolated worktree and branch, and run the project's own commands. A build needs all three. They are stored per mission. Without them, the main process reads nothing, starts nothing, and sends no file for that mission.

## Agent lifecycle

Every mission moves through five stages, in this order:

**Plan → Spec → Build → Verify → Ship**

| Stage | What happens | Opens when |
| --- | --- | --- |
| Plan | The Mentor conversation, checkpoints 1 to 5 | Always |
| Spec | The Mentor conversation, checkpoints 6 to 11, and the lock | Checkpoint 5 is done |
| Build | The user talks to Fuse Agent, which plans the work and edits the mission's worktree | The spec is locked and the build is allowed |
| Verify | Fuse runs the project's own typecheck, build, and test scripts. | A build finished |
| Ship | Fuse commits the worktree and brings the base branch up to it, or discards it. | Every check passed, and no file changed since |

The main process enforces these gates. The rule is `stageBlocker` in `packages/shared/src/lifecycle.ts`, next to the stage names.

In the lifecycle bar, finished stages open for reading, and later stages stay locked. Discarding the changes returns a mission to Build, because its spec stays locked.

### The Director

- Every order becomes one prompt. It holds the order, the plan, the locked spec, a short summary of the workspace, and the checks that failed last.
- The prompt is stored with the order. "Director Prompt & Live Diff" under each run shows it, together with the changes in the worktree while Fuse Agent works.
- Fuse does not start a build by itself. The user presses Start build or asks for the work in a message. Small talk builds nothing.

### Running a build

- Fuse Agent answers with whole files, which Fuse writes into the worktree. It has no shell of its own.
- Files that hold secrets, such as `.env` and private keys, are never sent.
- One run per mission at a time. A run ends when it finishes, fails, or is stopped, and it never outlives Fuse.
- Every run, its output, and the last checks are stored on the PC.

### Deleting

- Deleting a mission stops its agent and removes its worktree, its branch, and its history.
- Deleting a workspace removes it and its missions from Fuse. Nothing in its folder is touched, so worktrees and `fuse/` branches that are left there stay too.

### Isolation

- In a git repository, each mission works in its own worktree, `.fuse-worktrees/mission-<id>`, on its own branch, `fuse/<title>`. The user's checkout stays untouched until Ship.
- Uncommitted changes in the checkout are not part of the mission.
- Ship never leaves a conflict in the checkout. When the base branch moved, Fuse merges it into the mission first and asks for new checks.
- Without a git repository, Fuse Agent edits the folder itself, and the UI says so before the user approves.
- Checks run the project's scripts on the user's PC without a sandbox. Only Node projects have checks for now.

## Visual identity

A native desktop app with the FounderOS look: dark graphite with a cool light, soft cards with large corners, thin large titles, dotted figures, and one pale blue accent. Each agent has a character and a color. The Fuse logo stays as it is. The binding design tokens and UI rules are in [AGENTS.md](../AGENTS.md).

## Layout: two panes and a drawer

### Left rail: Mission and Fleet

- Fuse logo and app status
- The pages about all missions: Home, Agents, Runs, Brain, Skills, and Usage
- Workspaces, and the missions of the active workspace
- Settings, and the account with Sign out

### Canvas: Command and Execution

- Header: breadcrumb, 5-stage lifecycle switch, token pill, live telemetry pill, window buttons
- Start screen with "What is your idea?" when no mission is open
- Plan and Spec: the Mentor conversation, the checkpoint progress, and the spec drawer
- After the lock: the build gate
- Build: the conversation with Fuse Agent, builds as they happen, and the Director Prompt & Live Diff toggle
- Verify and Ship: changed files, check results, and the conversation with Fuse Bot
- Next step bar: what this stage still needs, and the button that moves on
- Floating command dock with the persona, the current git branch, and Send or Stop

### Pages: all missions at once

A page fills the canvas and covers all workspaces. The header then shows its name, without the lifecycle switch. Pages show only what Fuse has on record, so they never open a project folder, run git, or start a build. Fuse opens with Home once there is a mission.

| Page | Shows | Status |
| --- | --- | --- |
| Home | What needs the user, what is done today, who is working, and all missions | Built |
| Agents | The three agents on a wheel with their skills, what each one does now, and which missions it holds | Built |
| Runs | Every build, with its order, its prompt, and its output | Built |
| Brain | Every record Fuse keeps on a brain of dots: agents, skills, missions, decisions, runs, and workspaces | Built |
| Skills | What each agent can do, and when Fuse uses it | Built |
| Usage | Tokens by day, by agent, and by mission. Never a cost | Built |
| Board | A free surface with tiles from the other pages | Planned |

Home:

- Tokens today by agent, and the runs of the last 7 days
- Open missions, finished missions, all runs, and workspaces
- Needs you: the missions that wait for an answer, the lock, the permission, a build, the checks, or the merge, oldest first
- What each agent is doing now, and what is done today
- The missions, with their progress
- The command dock at the bottom. It starts a new mission, or opens an open one with the text in its box, not sent

### Slide-over drawers

Hardware:

- System load: CPU and RAM, plus GPU, VRAM, token, and latency meters once they are measured
- Hardware profile from the PC Spec Scanner, with a rescan action

Settings:

- The names of the agents, and a reset to the defaults
- Token usage today and in this session, by agent

## The cloud proxy

- The app knows one public address, `VITE_FUSE_PROXY_URL`, and sends the persona, the kind of task, the messages, and the state of the session to `POST /v1/chat`.
- The proxy holds the API keys of seven providers as encrypted Worker secrets. It adds what each persona is told, picks the provider and the model, and moves on to the next key or provider when one is busy or fails.
- `GET /health` returns the number of keys per provider, never a key.
- Requests are limited per client and per address. The proxy does not check who the user is yet, so anyone who finds the address can use it. Checking the user's session is the next step before a wider launch.

The runners for command-line agents and the local model from before this design are still in `packages/agent-core`. The app does not use them.

## Tech stack

| Area | Choice |
| --- | --- |
| Monorepo | npm workspaces (pnpm was not installed when the repo was created) |
| Desktop shell | Electron, built with electron-vite |
| Language | TypeScript, strict |
| Renderer | React, Vite, Tailwind CSS |
| Local persistence | SQLite through Node's built-in `node:sqlite` |
| Sign-in | Supabase Auth with Google and GitHub |
| AI requests | A Cloudflare Worker, `services/fuse-proxy` |

`node:sqlite` replaces `better-sqlite3`: Electron ships it, so no worktree or user machine needs native build tools, and the same store runs in plain Node tests.
