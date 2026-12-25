# Handoff — game-night

_Last updated: 2026-12-26 (end of session 1)._ Read this first, then [PLAN.md](./PLAN.md).

## 1. Where we are

| Milestone (PLAN §7)                        | Status                                     |
| ------------------------------------------ | ------------------------------------------ |
| Day 1 — repo, monorepo tooling, CI, GitHub | ✅ Done                                    |
| Day 1–2 — 2.5D vs 3D render prototypes     | ✅ Built — **waiting on owner's decision** |
| Day 2–4 — poker rules engine               | ⏭️ Next                                    |
| Later milestones                           | Not started                                |

## 2. What exists

```
apps/web/                     Vite + React 19 + TS client
  src/App.tsx                 Hash routes: #/ (compare page), #/25d, #/3d; top bar with FPS + "Deal again"
  src/proto/shared/
    cards.ts                  Card/Suit types, labels, prototype shuffle (Math.random — NOT for real game)
    demo.ts                   Fake 8-seat hand, seat angles, chip denominations, chipsFor()
    timeline.ts               Shared animation timeline (seconds) so both prototypes feel identical
    art.ts                    Procedural canvas art: card faces/backs, chips, avatars, felt (placeholder for AI art)
    FpsMeter.tsx              DOM FPS badge
  src/proto/table25d/         Option A — PixiJS v8 + GSAP. Table baked into one bitmap; fake perspective via depth scaling
  src/proto/table3d/          Option B — three.js via React-Three-Fiber v9 + drei. Real lights/shadows; seat labels are a DOM overlay projected per frame
.github/workflows/ci.yml      format:check → lint → typecheck → test → build
docs/PLAN.md                  Full end-to-end plan & all product decisions
```

Both prototypes: 8 seats, dealer button, staggered deal, hero card flip, bets slide in → collected to pot with count-up, flop/turn/river with flips, active-player timer ring, landscape + portrait layouts.

Measured (VS Code embedded browser — **not representative**, measure on real devices):
both ~60–70 FPS once warmed up. Gzipped JS: shared 70 KB, 2.5D chunk 118 KB, 3D chunk 269 KB.

## 3. Pending decisions (ask the owner — do not assume)

1. **Renderer: 2.5D (PixiJS) vs full 3D (R3F)** — owner compares on desktop + phone (`pnpm dev`, open the Network URL on the phone over the same Wi-Fi). After the decision, delete the losing prototype and promote the winner out of `src/proto/`.
2. **Brand name** (repo is `game-night`; working title only).
3. **License** for the public repo (none chosen yet → currently "all rights reserved" by default).
4. Hosting provider (at deploy time), second game, achievements/cosmetics (v1.1).

## 4. Next step after the renderer decision — Poker rules engine (PLAN Day 2–4)

- `packages/engine-core`: `GameEngine` interface (setup, legalActions, applyAction, per-player view, isTerminal), seat management, timers, crypto RNG (`crypto.randomInt` Fisher–Yates on server only).
- `packages/game-poker`: pure `(state, action) → state` rules: blinds, betting rounds, NL/PL/FL min/max raise rules, all-in, **side pots**, split pots, showdown + 7-card hand evaluator.
- Vitest with heavy unit coverage (hand rankings, side pots, raise rules), wired into root `pnpm test` (CI already calls it).
- Then Day 4–6: `apps/server` with Colyseus (lobby, rooms, hidden hole cards per client, reconnect 60s, timers).

## 5. Environment & gotchas

- Node 22, **pnpm 9.15.9** (installed globally for the user via `npm i -g pnpm`; corepack needed admin).
- **TypeScript pinned `~6.0.3`**: TS 7 is out but `typescript-eslint` 8.x supports `<6.1`. Revisit when it adds TS 7 support.
- Typecheck uses `tsc -p .` (noEmit), not `tsc -b`.
- **Don't use drei `<Html>`** — with React 19 StrictMode its per-label React roots raced on unmount and the hero seat disappeared. Use the projected DOM overlay pattern in `Table3D.tsx`.
- three r188 removed `PCFSoftShadowMap` → Canvas uses `shadows="percentage"`.
- Console warning `THREE.Clock … deprecated` comes from R3F internals — harmless.
- `vite.config.ts` raises `chunkSizeWarningLimit` because the lazy 3D chunk is ~1 MB minified.
- Windows PowerShell 5.1: read/write UTF-8 files with `[IO.File]` APIs (Get/Set-Content mangle `—`, `♠` etc.).
- Old folder `D:\Projects\online-poker` is empty and can be deleted.

## 6. Known prototype polish items (only matters for the chosen renderer)

- Placeholder procedural art → replace with reviewed AI art (log sources in `assets/LICENSES.md`).
- 2.5D: hero cards overlap the hero name plate slightly; text is small on phones.
- 3D: pedestal/floor visible below the table in landscape; camera framing heuristic in `CameraRig` could be tuned.
- No sounds or haptics yet.

## 7. Working agreement with the owner

- Owner reviews and learns; the AI writes the code.
- **Ask questions instead of assuming** (owner's explicit instruction) — use structured questions for design/scope decisions.
- Keep the plan in `docs/PLAN.md` and this handoff up to date at the end of each session.
