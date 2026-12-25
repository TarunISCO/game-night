# Copilot instructions — game-night

Before doing anything, read `docs/HANDOFF.md` (current status, pending decisions, gotchas) and `docs/PLAN.md` (product decisions and roadmap).

- The owner explicitly asked: **do not assume anything — ask clarifying questions** for any design, scope or behavioural decision.
- The AI writes the code; the owner reviews and learns, so explain non-obvious choices briefly.
- TypeScript strict, pnpm workspaces (`apps/*`, `packages/*`). Keep game rules pure and server-authoritative; never ship the deck or other players' hidden cards to clients.
- Validate with `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build` (same as CI).
- On Windows PowerShell 5.1 use `[IO.File]` APIs for UTF-8 text files.
- Update `docs/HANDOFF.md` at the end of each session.
