# Handoff — game-night

_Last updated: 2026-12-28 (professional room UI redesign)._ Read this first, then [PLAN.md](./PLAN.md).

## 1. Where we are

| Milestone (PLAN §7)                        | Status                                       |
| ------------------------------------------ | -------------------------------------------- |
| Day 1 — repo, monorepo tooling, CI, GitHub | ✅ Done                                      |
| Day 1–2 — renderer comparison              | ✅ 3D chosen and promoted                    |
| Day 2–4 — poker rules engine               | ✅ NL/PL/FL, settlement, and showdown        |
| Day 4–6 — multiplayer server               | Rooms, host controls, and tournaments        |
| Day 6–9 — browser table                    | Live 3D table, controls, and preferences     |
| Day 9–10 — social play                     | Chat, reactions, spectators, and casual bots |
| Day 11–12 — verification and deploy        | Desktop verified; deployment pending         |
| Day 13–14 — friends playtest               | Not started                                  |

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

The demo retains its scripted animations. The multiplayer scene animates the initial deal, board reveals (including all-in runouts), automatic showdown flips, bets, and pot collection. Wager and collection motion never add a delay to betting or results. Payout chips move from the pot to each winner during the existing results window. Snapshots include elapsed time so reconnecting clients do not replay animations from the start. The live table respects the system reduced-motion preference.

`@game-night/game-poker` evaluates the best five out of five to seven cards, compares hand ranks without breaking ties by suit, and settles final per-seat commitments. `settlePots` takes clockwise seat numbers (0–7); folded chips count toward pots but folded seats cannot win. Uncalled chips are returned separately, and odd chips go to tied winners clockwise from the dealer's left.

`holdemEngine` implements the shared game contract. Start a hand with a full deck in deal order, occupied seats, chip stacks, blinds, and a No-Limit, Pot-Limit, or Fixed-Limit setting. Legal actions report call amounts and raise-to bounds for the current actor. Actions advance the hand without mutating prior state; remaining streets run out if needed, then payouts update stacks. Send `getHoldemView` results to clients, never the server state: it includes only the viewer's cards and hands explicitly revealed at showdown.

At a contested all-in showdown, all live hands are revealed. Otherwise only pot winners show automatically; live losers may call `showHoldemCards` before the next hand. Folded players cannot reveal through that action.

After the reveal, the 3D table outlines the first main-pot winner's best five. The results panel lets any viewer select another revealed hand and lists its exact five cards. The highlight uses only the public showdown payload and resets on the next hand.

The room retains a compact summary of its last 10 completed hands. The `history` snapshot is filtered to the hands the session was dealt into. Record after the showdown animation and update the same entry if a player voluntarily shows cards during results. Never retain a deck or unrevealed cards in history.

Fixed-Limit allows one bet plus three raises per street. Lift that cap if only two players can still act before the cap is reached; a cap already reached stays in effect. The fixed bet is one big blind preflop/flop and two on the turn/river.

Multiplayer rooms use play chips and an eight-seat limit. The host starts the first hand; later hands deal automatically after an eight-second results/show-cards window if at least two connected seats still have chips. The server shuffles, validates each action against the session's seat and current turn, and publishes only personalized table views. Betting opens and the full turn clock starts after the short, server-timed deal or board reveal; on the same street it starts immediately. The results clock starts after automatic reveals. The default turn time is 20 seconds (check if legal, otherwise fold); a dropped connection can reclaim its seat for 60 seconds. The turn clock continues during reconnect.

Host controls stay reserved during reconnect. If the host leaves permanently, the longest-seated connected player takes over; if there is no eligible player yet, the next eligible seated player takes over.

Host pause blocks new deals without interrupting current turns or the results window. Resume deals when that window has closed and at least two funded players are connected.

If the host enables rebuys when creating a room, seated players at zero chips may rebuy to the room buy-in between hands. Players with chips cannot top up.

The host can remove another seated player. Removal is queued if the player is in the current hand; they can still act and are included in settlement. The server frees the seat as soon as the hand settles, without waiting for the results window. Players outside the current hand are removed immediately. Removal invalidates the old reconnect reservation, not the invite link.

Public and invite-only tables can have an optional password set at creation. All new joins, including spectators, must supply it; reconnect uses the reserved seat token instead. Room auth checks a salted password hash. The lobby advertises only `passwordRequired`, and invites do not contain passwords.

Single-table tournaments lock seating at the first deal with no rebuys. Busted players stay at the table as spectators. Blinds double between hands based on elapsed time, up to the starting chip total or the lower Fixed-Limit numeric cap. Only host pause freezes the blind clock. A reserved seat stays eligible, but two funded connected players can deal without it. Permanent departures and removals retire the remaining stack after any current hand settles. The last funded entrant wins, or the event ends without a winner if nobody is funded at a hand boundary.

Players waiting for their turn may queue Check/Fold or Call Any. Both check if free; Call Any can call all-in. The server consumes the choice once using the legal actions when the turn arrives and clears it on disconnect or a betting-round change. `set-pre-action` takes `handNumber`, `street`, and `action` (`check-fold`, `call-any`, or `null` to cancel). The `preAction` snapshot field is private to the player who queued it.

Table chat retains the last 50 plain-text messages per room. Seated players can post; spectators and eliminated tournament players are read-only. `chat` accepts `{ text }` (1–240 characters) and also carries quick phrases. `get-chat` returns `chat-history` on join or reconnect, and `chat-message` streams new messages separately from game snapshots. `react` accepts a preset reaction ID and broadcasts `seat-reaction` without retaining it. The projected seat badge expires after 2.5 seconds. Text and reactions share a 750 ms posting cooldown and use seating order for personal mute, which does not affect other viewers or a later occupant of the same seat.

In casual rooms the host can `add-bot` (`seat`) or `kick` a bot only between hands. Seat views include `isBot`. The server schedules bot turns after deal/reveal animations and passes only the bot's own hand view to the strategy. A funded connected human is required for each new hand. Bots never inherit host controls; at zero chips they rebuy after results only if rebuys are enabled.

Any new join starts as a spectator in the live table. Empty seats show a ＋ marker on the table when entry is allowed; its menu offers Sit here, plus Add bot and Copy invite link for the host. Taking a seat mid-hand does not grant cards or actions until the next deal.

The live table's Four-color deck setting colors diamonds blue and clubs green without changing ranks or suit symbols. It is off by default, stored per browser, and applied only to visible card faces. The scripted demo keeps the standard palette.

Sound cues are off by default and saved per browser. The live table synthesizes short tones for deals, board reveals, chip movement, payouts, and the viewer's actionable turn. During the last 10 seconds of the viewer's turn, soft ticks play once a second, then twice a second with rising pitch for the last 3 seconds. They are scheduled on the Web Audio clock when the turn starts and cancelled when the viewer acts, the turn changes, or sound is turned off. Sound compares consecutive snapshots, using the room's stable chip-motion ID to avoid repeating a wager or collection on unrelated updates. The first snapshot after join or reconnect establishes a baseline without playing anything. Audio does not change table timing.

The Colyseus room names are `lobby` and `poker`. For development, use the [README](../README.md) server commands. Create `poker` with `name`, `nickname`, a client-generated 16-byte hex `creatorToken`, `inviteOnly`, `limit`, `buyIn`, `smallBlind`, `bigBlind`, and optional `password`, `turnSeconds`, and `rebuys`. For a tournament, set `blindLevelMinutes` to a whole number from 1 to 1440 and omit rebuys. The `tournament` snapshot is populated from the first deal; it reports the current level, the remaining time until a level is due, and the result when finished. Join by room ID with `nickname` and `password` if required; invite-only rooms are not listed. Request a snapshot with `get-view`, and listen for `view` and `room-error`. Commands: `sit` (`seat`), `start`, `set-pause` (`paused`), `kick` (`seat`, `seatedOrder` from the snapshot), `act` (`handNumber`, `turn`, `action`), `show-cards` (`handNumber`), and `rebuy`. Keep creator and reconnect tokens private.

### Room UI (redesign approved by the owner)

The redesign followed an owner-approved layout mockup and shipped in four commits.

- **Lobby.** The Create dialog offers stake presets 10/20 · 1,000, 50/100 · 2,000 (default), and 250/500 · 10,000; these are client presets only. The host is seated automatically. Open tables have a Watch button.
- **Room bar.** Table name, stakes pill, hand number or tournament level, Copy invite, a Host ▾ menu (pause, manage players), a ⚙ menu (four-color deck, sound, shortcuts), the 💬 drawer toggle with an unread badge, and Leave.
- **Table.** Seats show D/SB/BB markers and per-seat action badges such as Check, Call, Raise, Fold, All-in, and Thinking…. The engine's PublicPlayer.lastAction drives the action badges. The acting seat has a timed ring and folded seats are dimmed. A hand-strength hint sits beside the viewer's plate (handHint.ts).
- **Chip stacks.** Each player's stack appears as 3D chips on the felt beside their cards, on the side opposite the dealer button. `stackColumns` in `demo.ts` builds up to four mixed-denomination columns, with about 60% in the top denomination and at most 10 chips per column. The columns are representative only; the exact amount stays on the nameplate. Chips come in 5, 25, 100, 500, 1K and 5K.
- **Results.** After a hand, a winner banner replaces the pot label and winning seats glow gold.
- **Dock.** Has a fixed height (108px on desktop) so the table doesn't resize when your turn starts. It sits below the table and shows status plus actions. Bet presets are Min, ½ Pot, Pot, and All-in; Pot equals the current bet plus the pot plus the amount to call. Keyboard shortcuts are F, C, R, and Enter. Pre-actions appear when it isn't your turn. Reveal picks use friendly hand names, and a gold next-hand bar counts down.
- **Drawer.** Chat (the default tab) and Players tabs, with Hand history collapsible under chat. Below 900px it stacks under the table.

## 3. Pending decisions (ask the owner — do not assume)

1. **Brand name** (repo is `game-night`; working title only).
2. **License** for the public repo (none chosen yet → currently "all rights reserved" by default).
3. Hosting provider (at deploy time), second game, achievements/cosmetics (v1.1).

## 4. Poker v1 desktop verification and next steps

Formatting, lint, typecheck, all 64 tests, and the production build passed locally and in GitHub CI. Production desktop Chrome checks covered public discovery, invite-only password joins, betting and pre-actions, all-in runouts and settlement, private cards and hand history, spectator access, tournament winners, casual bots, chat and reactions, four-color card textures, and all five optional sounds. Neither late joins nor automatic or reserved-seat reconnects replayed old sounds. The scripted 3D demo remains separate.

Poker v1 is on GitHub `main` and has not been deployed. Confirm hosting and deployment with the owner before the friends playtest. Existing mobile browser support is retained; phone-specific polish remains deferred.

## 5. Environment & gotchas

- Node 22, **pnpm 9.15.9** (installed globally for the user via `npm i -g pnpm`; corepack needed admin).
- **TypeScript pinned `~6.0.3`**: TS 7 is out but `typescript-eslint` 8.x supports `<6.1`. Revisit when it adds TS 7 support.
- Typecheck uses `tsc -p .` (noEmit), not `tsc -b`.
- **Don't use drei `<Html>`** — with React 19 StrictMode its per-label React roots raced on unmount and the hero seat disappeared. Use the projected DOM overlay pattern in `Table3D.tsx`.
- three r188 removed `PCFSoftShadowMap` → Canvas uses `shadows="percentage"`.
- Console warning `THREE.Clock … deprecated` comes from R3F internals — harmless.
- `vite.config.ts` raises `chunkSizeWarningLimit` because the lazy 3D chunk is ~1 MB minified.
- Windows PowerShell 5.1: read/write UTF-8 files with `[IO.File]` APIs (Get/Set-Content mangle `—`, `♠` etc.).
- If the UI behaves as if a recent change is missing (for example, Leave did nothing because `LiveRoom` had no `leave` prop), the running Vite dev server may be serving a stale cached module. Touch the source files or restart `pnpm dev`, then reload the page.
- The previous VS Code chat used `D:\Projects\online-poker`; continue repository work in `D:\Projects\game-night`.

## 6. Known 3D table polish items

- Placeholder procedural art → replace with reviewed AI art (log sources in `assets/LICENSES.md`).
- Measure FPS and check card and label readability on real phones in portrait and landscape. Run `pnpm dev` and use the printed Network URL on the same Wi-Fi.
- Pedestal/floor visible below the table in landscape; camera framing heuristic in `CameraRig` could be tuned.
- Scripted demo audio and mobile haptics are not implemented.

## 7. Working agreement with the owner

- Owner reviews and learns; the AI writes the code.
- **Ask questions instead of assuming** (owner's explicit instruction) — use structured questions for design/scope decisions.
- Keep the plan in `docs/PLAN.md` and this handoff up to date at the end of each session.
