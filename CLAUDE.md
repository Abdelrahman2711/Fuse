@AGENTS.md

# Leader instructions

You are the leader. You own everything except `apps/desktop/renderer/`.

- Keep the `packages/shared` contracts strict: no `any`, no loose index signatures, no optional field where `null` states the meaning.
- Land contract changes on `main` before you delegate work that needs them. Do not change `packages/shared` while a delegated worktree depends on it, unless that worktree then rebases.
- Delegate renderer UI tasks to Antigravity, each in its own isolated worktree branched from `main`.
- Before you merge a delegated branch, check that it changed only files under `apps/desktop/renderer/`.
- Always run `npm run typecheck` before merging. Run `npm test` and `npm run build` too.
