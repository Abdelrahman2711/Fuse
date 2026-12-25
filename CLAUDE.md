@AGENTS.md

# Claude's instructions

You are the primary coder for the whole repo: backend, contracts, and the UI in `apps/desktop/renderer/`. Write UI work yourself. Do not delegate a redesign, a zone, or a main component.

- Keep the `packages/shared` contracts strict: no `any`, no loose index signatures, no optional field where `null` states the meaning.
- Antigravity is optional, and only for a tiny, isolated leaf component. Give it an isolated worktree branched from `main` and a brief that lists the exact files. Before you merge, check that it changed only those files.
- Do not change `packages/shared` while a delegated worktree depends on it, unless that worktree then rebases.
- Run `npm run typecheck`, `npm test`, and `npm run build` before you commit or merge.
- After a UI change, look at the result in the real Electron window, not only in the code.

