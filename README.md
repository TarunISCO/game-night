# Game Night

Browser-based table & board games to play online with friends — starting with Texas Hold'em.
Play chips only; no real money.

> Status: render prototypes (2.5D vs 3D) ready for review. See [docs/HANDOFF.md](docs/HANDOFF.md) and [docs/PLAN.md](docs/PLAN.md).

## Stack

- TypeScript end-to-end, pnpm monorepo
- Client: React 19 + Vite; table rendering via PixiJS (2.5D) or React-Three-Fiber (3D) — being decided
- Server (upcoming): Node + Colyseus, server-authoritative shared rules engine

## Getting started

Requirements: Node 22+, pnpm 9.

```bash
pnpm install
pnpm dev        # http://localhost:5173 — also prints a Network URL for testing on your phone
```

| Script           | What it does                    |
| ---------------- | ------------------------------- |
| `pnpm dev`       | Run the web app with hot reload |
| `pnpm build`     | Typecheck + production build    |
| `pnpm lint`      | ESLint                          |
| `pnpm typecheck` | TypeScript checks               |
| `pnpm test`      | Unit tests (once packages land) |
| `pnpm format`    | Prettier                        |

## Layout

```
apps/web        React client (prototypes live in src/proto/)
apps/server     Colyseus game server (upcoming)
packages/       Shared engine + game rules (upcoming)
docs/           Plan and handoff notes
```
