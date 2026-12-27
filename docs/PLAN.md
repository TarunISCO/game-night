# Online Table Games Platform — End-to-End Plan

Repo / working title: **game-night** (final brand name still TBD).

## 1. Decisions captured (from the product owner)

| Area              | Decision                                                                                                                                                                                  |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Audience          | Friends first (private invite rooms), public later                                                                                                                                        |
| Devices           | Desktop first for poker v1; retain basic mobile browser support without prioritizing phone-specific polish                                                                                |
| Money             | Play chips only — never real money                                                                                                                                                        |
| First game        | Texas Hold'em                                                                                                                                                                             |
| Long-term catalog | Teen Patti, Rummy, UNO-style, Blackjack, Ludo, Chess, Checkers, Snakes & Ladders, Monopoly-style, Scrabble-style, Connect Four, Pictionary, social deduction (Mafia, Secret-Hitler-style) |
| Social            | Text chat, emoji reactions, (voice post-v1), friends list, leaderboards/stats, achievements/daily rewards, spectators                                                                     |
| Identity          | Guest nickname now; real accounts later (v1.1)                                                                                                                                            |
| Stack             | TypeScript end-to-end: Node + **Colyseus** server, shared rules package; Python later for analytics                                                                                       |
| Visual            | "Premium realistic 3D table" — full 3D via React Three Fiber, chosen after comparing prototypes                                                                                           |
| Art               | AI-generated, you review                                                                                                                                                                  |
| Budget            | Free tiers                                                                                                                                                                                |
| Timeline          | Playable poker in ~1–2 weeks                                                                                                                                                              |
| Builder           | AI writes code; you review/learn                                                                                                                                                          |
| Repo              | Public GitHub repo: https://github.com/TarunISCO/game-night                                                                                                                               |
| Poker rules       | Betting structure chosen by host (NL / PL / FL), 8 seats max, 20s default timer, hold seat 60s then auto-check/fold, simple rule-based bots (hand strength + pot odds)                    |
| Host controls     | Blinds & buy-in, tournament blind increases, pause/resume, kick, rebuys, timer length, private/password room                                                                              |
| Economy           | v1 = casual rooms (chips reset per room). Ranked + persistent balance + daily refills → v1.1 with accounts                                                                                |

## 2. Product pillars (what makes it "hooking")

1. **Zero-friction entry** — open link → type nickname → seated in <10s. No signup in v1.
2. **Juice** — every action has feedback: chip slides/stacks, card flip & deal arcs, haptics on mobile, satisfying sounds, win celebration scaled to pot size.
3. **Social first** — emoji reactions thrown across the table, quick-chat, "show cards" after a win, hand-replay sharing.
4. **Readable at a glance** — pot, to-call, your hand strength hint (optional), timer ring around active avatar.
5. **Session loop (v1)** → **meta loop (v1.1+)**: daily chip refill, streaks, achievements, leaderboards, cosmetic unlocks (table felts, card backs, avatars) — cosmetics only, no pay-to-win.

## 3. Architecture

```
Browser (React + Vite + TS)
  ├─ UI shell (lobby, rooms, chat, settings)  — React + Tailwind
  ├─ Table renderer (React Three Fiber + three.js)
  ├─ Procedural Web Audio cues and server-timed table animations
  └─ Colyseus client  ── WebSocket ──┐
                                     ▼
Node server (Colyseus)
  ├─ LobbyRoom (list public/private rooms)
  ├─ PokerRoom  → uses @game-night/game-poker (authoritative)
  ├─ Bots (run server-side as virtual clients)
  └─ (v1.1) Postgres via Prisma/Drizzle: users, balances, stats, achievements

packages/
  ├─ engine-core: GameEngine interface, deterministic state machine, RNG, seat mgmt, timers
  └─ game-poker: pure rules (deal, betting rounds, side pots, hand evaluator, showdown)
```

**Key principles**

- **Server-authoritative**: clients send _intents_ (`bet 200`), server validates with shared rules, broadcasts state.
- **Hidden information**: hole cards are sent only to their owner (Colyseus `@filter`/per-client messages). Deck never leaves the server.
- **Fair shuffle**: `crypto.randomInt` Fisher–Yates on the server. (Later: commit-reveal hash per hand for provable fairness.)
- **Pure rules engine**: `(state, action) → newState` with no I/O → trivially unit-testable, reused for bots, replays and future games.
- **Plug-in game model**: each future game implements the same `GameEngine` interface (setup, legalActions, applyAction, views per player, isTerminal). Lobby/chat/seating/reconnect/spectate are shared across all games.

## 4. Repository layout (pnpm monorepo)

```
online-poker/
  apps/
    web/        React + Vite client
    server/     Colyseus server
  packages/
    engine-core/
    game-poker/
    ui-kit/     shared buttons, modals, theme tokens
  assets/       AI art (reviewed), sounds — with LICENSES.md
  docs/
```

Tooling: TypeScript strict, ESLint + Prettier, Vitest (rules), Playwright (E2E multi-client), GitHub Actions CI.

## 5. Poker v1 functional spec

- Rooms: public or invite-only, optional password set at creation, invite link, up to 8 seats, unlimited spectators. Passwords gate new joins, not reserved-seat reconnects, and are never included in invite links.
- Join starts in the same live table view as a spectator, with a prompt to take an open seat if entry is allowed. There is no separate Watch route.
- The host starts the first hand. Later hands deal automatically after an eight-second results and show-cards window as soon as at least two connected, funded seats are ready.
- If the host permanently leaves, host controls pass to the longest-seated connected player. A host who reconnects within the reservation window keeps control.
- Host pause stops new deals; the current hand, turn timer, and results window continue normally.
- In rooms with rebuys enabled, only players with zero chips may rebuy between hands, back to the room's buy-in. No top-ups.
- The host can remove another seated player. A player in the current hand keeps playing and is included in settlement, then is removed before the next deal. Players outside the current hand are removed immediately. Removal revokes the seat reservation.
- Host settings: betting structure (NL/PL/FL), blinds, buy-in, casual rebuys on/off, single-table tournament, turn timer (default 20s), pause/resume, kick.
- Tournaments lock entry at the first deal. Eliminated players may spectate; no rebuys. Blinds double every host-selected interval (whole minutes), with changes applied only to new hands. Host pause freezes the blind clock; waiting for connected players does not. Blinds stop increasing at the starting chip total or the lower Fixed-Limit numeric cap.
- Reserved seats stay eligible until they return or expire. Connected players can still deal if at least two are funded. Permanent departures and removals retire the player's remaining chips after settlement if they are in a hand. At a hand boundary, the last funded entrant wins; if none remain, the tournament ends without a winner.
- Gameplay: dealer button, SB/BB, preflop/flop/turn/river, fold/check/call/bet/raise/all-in, min-raise rules, **side pots**, split pots, showdown with best-5 highlight, muck/show option.
- Showdown: reveal all live hands if a live player is all-in when contested betting ends. Otherwise reveal pot winners and let other live players choose whether to show. Folded hands and the deck stay private.
- After the reveal, highlight the best five cards of the first main-pot winner on the table. Selecting another revealed hand switches the highlight, including side-pot winners, tied winners, and voluntarily shown hands. Uncontested hands have no highlight.
- Split each pot separately. Award leftover chips one each to tied winners clockwise from the dealer's left, and return uncalled chips separately.
- Fixed-Limit uses the big blind as the bet size preflop and on the flop, doubling on the turn and river. Cap each street at one bet plus three raises unless only two players can still bet before the cap is reached. A cap already reached stays in effect for that street.
- While waiting to act, queue Check/Fold (check if free, otherwise fold) or Call Any (check if free, otherwise call, including all-in). The choice is private and one-shot for the current betting round. Select it again to cancel or choose the other option to replace it. Disconnecting clears it.
- Disconnect: seat held 60s; on timeout auto-check else auto-fold; then sit-out.
- Bots: in casual rooms only, the host can add or remove labeled bots between hands. At least one connected, funded human must play in each new hand. A busted bot rebuys after results only if rebuys are enabled; otherwise it stays seated at zero. Bots never inherit host controls. Decisions use only their own cards, public game state, legal actions, hand strength, pot odds, and a small random adjustment.
- Table chat: seated participants can post; spectators (including eliminated tournament entrants) can read only. Retain the latest 50 messages while the room is open. Quick phrases send regular chat messages. Emoji reactions briefly appear above the sender's seat without entering chat history. Personal mute hides both.
- Recent hands: retain the last 10 completed hands in memory for the life of the room. Only players who were dealt into a hand see its history entry, including after a reserved-seat reconnect. The summary records the board, payouts, refunds, and revealed cards, not individual bets or hidden cards.

## 6. Visual & audio design

- Renderer comparison complete: the owner chose full 3D (React Three Fiber, felt material, real-time lights) over the 2.5D PixiJS prototype.
- Open the multiplayer lobby by default and keep the scripted 3D demo on a separate route.
- In multiplayer, open betting and start the full turn clock after a short, server-timed deal or board reveal. Actions on the same street do not wait. Keep the full results window after an all-in runout or showdown reveal.
- Animate wagers from seats and collect chips into the pot alongside existing transitions, without adding a wait.
- Animate payout chips during the results window without extending it.
- Live table sound is off by default. Opt in for cues on deals, board reveals, chip movement, payouts, and your turn. The browser saves the preference, and joining or reconnecting does not replay old cues.
- Room layout (owner-approved redesign): top room bar, the 3D table as the focus, an action dock below the table with bet presets and F/C/R/Enter shortcuts, and a Chat/Players drawer on the right. The table shows blind markers, action badges, a hand-strength hint, a winner banner, and ＋ markers on open seats. A soft countdown tick plays in the last 10 seconds of your turn when sound is on.
- Design system: dark premium palette, felt color themes, typography, motion durations, sound set.
- AI art pipeline: generate → you review → optimize (WebP/KTX2) → record source/license in `assets/LICENSES.md`.
- Accessibility: optional four-color deck (keeps suit symbols and makes diamonds blue and clubs green), system reduced-motion preference, readable font sizes on mobile.

## 7. Milestones (≈ 2 weeks to playable poker)

| Day   | Deliverable                                                                  |
| ----- | ---------------------------------------------------------------------------- |
| 1     | Repo, monorepo tooling, CI, GitHub repo (public)                             |
| 1–2   | Renderer comparison complete: full 3D chosen and promoted                    |
| 2–4   | Poker rules engine + hand evaluator + side pots, heavily unit-tested         |
| 4–6   | Colyseus server: lobby, rooms, seating, timers, reconnect, hidden cards      |
| 6–9   | Client table: 3D renderer, action bar, animations, sounds, responsive layout |
| 9–10  | Host controls, chat/emojis, spectators, bots                                 |
| 11–12 | Multi-client E2E tests, polish pass, deploy to free hosting                  |
| 13–14 | Friends playtest → bug fixes & tuning                                        |

The poker v1 feature set and multi-client desktop acceptance are complete. Hosting selection, deployment, and the friends playtest are still pending.

**Roadmap after v1**

- Card-theme sets chosen at table setup (for example football, cricket, nature, tech), to be confirmed with the owner before design work.
- v1.1: accounts (Google/Discord), Postgres, persistent balance, daily refills, ranked rooms, stats, leaderboards, achievements, friends list.
- v1.2: voice chat (evaluate WebRTC P2P vs LiveKit free tier), hand replays & sharing.
- v2: second card game reusing card infra (Teen Patti → Rummy → UNO-style → Blackjack).
- v2.x: board games (Connect Four, Checkers, Chess, Ludo, Snakes & Ladders), then Scrabble-style, Monopoly-style, Pictionary (canvas sync), social deduction (Mafia, Secret-Hitler-style).

## 8. Hosting (free tier — verify current limits at deploy time)

- Frontend: Cloudflare Pages / Vercel / Netlify (static).
- Game server: needs long-lived WebSockets → candidates Render, Koyeb, Fly.io etc. Free tiers may sleep when idle (cold start ~30s) — acceptable for friends; revisit before public launch.
- DB (v1.1): Supabase or Neon free Postgres.

## 9. Risks & legal notes

- **Gambling**: chips have no cash value and can't be bought/withdrawn → keep it that way; add a "no real money" notice. If you ever sell chips, legal review is required.
- **IP**: "UNO", "Monopoly", "Scrabble", "Secret Hitler" are trademarks/copyrighted designs → ship with original names/themes/art (e.g., "Color Clash", "Property Tycoon"). Secret Hitler is CC BY-NC-SA: non-commercial with attribution only; an original theme is safer.
- **Cheating among friends**: server-authoritative + hidden info filtering; no client-side deck.
- **Mobile performance**: test the 3D table on real phones in portrait and landscape.
- **Free hosting sleep/limits**.

## 10. Open questions (to decide later, not assumed)

- Brand name, logo, domain.
- Exact hosting provider (at deploy time).
- Achievement list, cosmetic catalog, leaderboard metrics (v1.1).
- Which game comes second.
