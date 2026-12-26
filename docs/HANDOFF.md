# Handoff — game-night

_Last updated: 2026-12-26 (host removal after the current hand)._ Read this first, then [PLAN.md](./PLAN.md).

## 1. Where we are

| Milestone (PLAN §7)                        | Status                                   |
| ------------------------------------------ | ---------------------------------------- |
| Day 1 — repo, monorepo tooling, CI, GitHub | ✅ Done                                  |
| Day 1–2 — renderer comparison              | ✅ 3D chosen and promoted                |
| Day 2–4 — poker rules engine               | ✅ NL/PL/FL, settlement, and showdown    |
| Day 4–6 — multiplayer server               | Core rooms tested; host controls pending |
| Day 6–9 — browser table                    | Lobby, live controls, and 3D state wired |
| Later milestones                           | Not started                              |

## 2. What exists

```
apps/web/                     Vite + React 19 + TS client
  src/App.tsx                 Lobby by default; #/demo keeps the scripted 3D table
  src/poker/                  Lobby discovery, invite join, room seats, live controls, and results
  src/table/
    Table3D.tsx               three.js via React Three Fiber + drei; seat labels use a projected DOM overlay
    cards.ts                  Card/Suit types, labels, demo shuffle (Math.random — NOT for real game)
    demo.ts                   Fake 8-seat hand, seat angles, chip denominations, chipsFor()
    timeline.ts               Demo animation timeline (seconds)
    art.ts                    Procedural canvas art: card faces/backs, chips, avatars, felt (placeholder for AI art)
    FpsMeter.tsx              DOM FPS badge
packages/game-poker/          Pure TypeScript Hold'em betting, hand evaluation, and pot settlement
packages/engine-core/         Shared GameEngine contract and Node-only cryptographic shuffle
apps/server/                  Colyseus lobby and poker rooms with personalized snapshots and timers
.github/workflows/ci.yml      format:check → lint → typecheck → test → build
docs/PLAN.md                  Full end-to-end plan & all product decisions
```

The owner chose full 3D after comparing the prototypes. The 2.5D prototype and its PixiJS/GSAP dependencies were removed.

The demo retains its scripted deal animations. The multiplayer scene uses the same 3D table and renders the latest server snapshot; dealing, card flips, and chip motion are not animated in multiplayer yet.

`@game-night/game-poker` evaluates the best five out of five to seven cards, compares hand ranks without breaking ties by suit, and settles final per-seat commitments. `settlePots` takes clockwise seat numbers (0–7); folded chips count toward pots but folded seats cannot win. Uncalled chips are returned separately, and odd chips go to tied winners clockwise from the dealer's left.

`holdemEngine` implements the shared game contract. Start a hand with a full deck in deal order, occupied seats, chip stacks, blinds, and a No-Limit, Pot-Limit, or Fixed-Limit setting. Legal actions report call amounts and raise-to bounds for the current actor. Actions advance the hand without mutating prior state; remaining streets run out if needed, then payouts update stacks. Send `getHoldemView` results to clients, never the server state: it includes only the viewer's cards and hands explicitly revealed at showdown.

At a contested all-in showdown, all live hands are revealed. Otherwise only pot winners show automatically; live losers may call `showHoldemCards` before the next hand. Folded players cannot reveal through that action.

Fixed-Limit allows one bet plus three raises per street. Lift that cap if only two players can still act before the cap is reached; a cap already reached stays in effect. The fixed bet is one big blind preflop/flop and two on the turn/river.

Multiplayer rooms use play chips and an eight-seat limit. The host starts the first hand; later hands deal automatically after an eight-second results/show-cards window if at least two connected seats still have chips. The server shuffles, validates each action against the session's seat and current turn, and publishes only personalized table views. The default turn time is 20 seconds (check if legal, otherwise fold); a dropped connection can reclaim its seat for 60 seconds. The turn clock continues during reconnect.

Host controls stay reserved during reconnect. If the host leaves permanently, the longest-seated connected player takes over; if there is no eligible player yet, the next eligible seated player takes over.

Host pause blocks new deals without interrupting current turns or the results window. Resume deals when that window has closed and at least two funded players are connected.

If the host enables rebuys when creating a room, seated players at zero chips may rebuy to the room buy-in between hands. Players with chips cannot top up.

The host can remove another seated player. Removal is queued if the player is in the current hand; they can still act and are included in settlement. The server frees the seat as soon as the hand settles, without waiting for the results window. Players outside the current hand are removed immediately. Removal invalidates the old reconnect reservation, not the invite link.

The Colyseus room names are `lobby` and `poker`. For development, use the [README](../README.md) server commands. Create `poker` with `name`, `nickname`, a client-generated 16-byte hex `creatorToken`, `inviteOnly`, `limit`, `buyIn`, `smallBlind`, `bigBlind`, and optional `turnSeconds` and `rebuys`. Join by room ID with `nickname`; invite-only rooms are not listed. Request a snapshot with `get-view`, and listen for `view` and `room-error`. Commands: `sit` (`seat`), `start`, `set-pause` (`paused`), `kick` (`seat`, `seatedOrder` from the snapshot), `act` (`handNumber`, `turn`, `action`), `show-cards` (`handNumber`), and `rebuy`. Keep creator and reconnect tokens private.

## 3. Pending decisions (ask the owner — do not assume)

1. **Live animation timing**: decide whether turns start immediately as they do now, or the server waits for the deal/reveal to finish before starting the clock.
2. **Brand name** (repo is `game-night`; working title only).
3. **License** for the public repo (none chosen yet → currently "all rights reserved" by default).
4. Hosting provider (at deploy time), second game, achievements/cosmetics (v1.1).

## 4. Next step — Host controls and live animation (PLAN Day 4–9)

- Complete remaining room controls. Invite-only rooms currently hide the listing but do not require a password.
- Add live deal, reveal, and pot animations driven by server updates; keep the scripted demo separate.

Paused after completing host removal. Formatting, lint, typecheck, all 37 tests, and the production build passed. A two-tab smoke test confirmed that the guest saw the queued notice and kept their cards during the hand; the host saw the guest's payout and freed seat, and the guest returned to the lobby without a resume option. The app has not been deployed.

## 5. Environment & gotchas

- Node 22, **pnpm 9.15.9** (installed globally for the user via `npm i -g pnpm`; corepack needed admin).
- **TypeScript pinned `~6.0.3`**: TS 7 is out but `typescript-eslint` 8.x supports `<6.1`. Revisit when it adds TS 7 support.
- Typecheck uses `tsc -p .` (noEmit), not `tsc -b`.
- **Don't use drei `<Html>`** — with React 19 StrictMode its per-label React roots raced on unmount and the hero seat disappeared. Use the projected DOM overlay pattern in `Table3D.tsx`.
- three r188 removed `PCFSoftShadowMap` → Canvas uses `shadows="percentage"`.
- Console warning `THREE.Clock … deprecated` comes from R3F internals — harmless.
- `vite.config.ts` raises `chunkSizeWarningLimit` because the lazy 3D chunk is ~1 MB minified.
- Windows PowerShell 5.1: read/write UTF-8 files with `[IO.File]` APIs (Get/Set-Content mangle `—`, `♠` etc.).
- The previous VS Code chat used `D:\Projects\online-poker`; continue repository work in `D:\Projects\game-night`.

## 6. Known 3D table polish items

- Placeholder procedural art → replace with reviewed AI art (log sources in `assets/LICENSES.md`).
- Measure FPS and check card and label readability on real phones in portrait and landscape. Run `pnpm dev` and use the printed Network URL on the same Wi-Fi.
- Pedestal/floor visible below the table in landscape; camera framing heuristic in `CameraRig` could be tuned.
- No sounds or haptics yet.

## 7. Working agreement with the owner

- Owner reviews and learns; the AI writes the code.
- **Ask questions instead of assuming** (owner's explicit instruction) — use structured questions for design/scope decisions.
- Keep the plan in `docs/PLAN.md` and this handoff up to date at the end of each session.
