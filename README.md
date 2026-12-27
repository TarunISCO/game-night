# Game Night

Browser-based table & board games to play online with friends — starting with Texas Hold'em.
Play chips only; no real money.

> Status: the browser lobby and live 3D poker table are connected. See [docs/HANDOFF.md](docs/HANDOFF.md) and [docs/PLAN.md](docs/PLAN.md) for what's next.

## Stack

- TypeScript end-to-end, pnpm monorepo
- Client: React 19 + Vite; 3D table rendering via React Three Fiber and three.js
- Server: Node + Colyseus, server-authoritative shared rules engine

## Getting started

Requirements: Node 22+, pnpm 9.

Install with `pnpm install`, then start the multiplayer server:

```bash
pnpm --filter @game-night/server... build
pnpm --filter @game-night/server start
```

In another terminal, run `pnpm dev`. Open `http://localhost:5173`, choose a nickname, and create a table. Open the invite link in another browser tab or on a phone using Vite's Network URL. Take two seats, then select **Start first hand** on the host tab.

Joining a table starts you as a spectator. Choose an open seat to play in the next hand; tournament seats lock at the first deal.

The host can set an optional table password at creation for public or invite-only tables. Share it separately from the invite link. Players resuming a reserved seat do not need to enter it again.

The host can remove another seated player. **Remove after hand** lets that player finish the current hand, then closes their connection and frees their seat.

Choose **Single-table tournament** at creation to play until one entrant has chips left. Seats lock at the first deal, eliminated players can spectate, and there are no rebuys. Blinds double between hands at the host's chosen interval; host pause freezes that clock without interrupting a hand in progress.

While waiting to act, choose **Check/Fold** or **Call Any** for your next turn in the current betting round. Call Any can call all-in; both options check if no chips are owed. Select the active choice again to cancel it. Queued choices clear when the round ends or you disconnect.

At showdown, the first main-pot winner's best five cards are outlined on the table. Select another revealed hand to see its best five instead.

Open **Recent hands** for the board, payouts, refunds, and revealed cards from completed hands you played. The room retains its last 10 hands until it closes; folded and mucked cards are never recorded.

Seated players can post in **Table chat**; spectators can read. The room keeps the last 50 messages while open. **Mute** hides a sender for you without affecting anyone else.

Quick phrases send regular chat messages. Emoji reactions appear briefly above your seat and are not saved.

In casual rooms, the host can add or remove labeled bots between hands. You can play heads-up against a bot; at least one funded human must be connected to deal. Busted bots rebuy automatically only when the room allows rebuys.

Enable **Four-color deck** to make clubs green and diamonds blue on your live table. The setting is saved in your browser and does not affect other players.

Enable **Sound cues** for deals, newly revealed board cards, chip movement, payouts, and your turn. Sounds are off by default and the preference is saved in your browser. Joining or reconnecting does not replay cues from the current hand.

The server listens on `127.0.0.1:2567` by default (`HOST` and `PORT` override this). The local Vite proxy forwards matchmaking and WebSocket traffic to that address. To deploy separately, set `VITE_GAME_SERVER_URL` at web build time or serve the server behind the same-origin `/poker-server` prefix. Use HTTPS and secure WebSockets for non-local deployment so credentials are protected in transit.

The **3D demo** link opens the scripted table without needing the server.

| Script           | What it does                      |
| ---------------- | --------------------------------- |
| `pnpm dev`       | Run the web app with hot reload   |
| `pnpm build`     | Typecheck + production build      |
| `pnpm lint`      | ESLint                            |
| `pnpm typecheck` | TypeScript checks                 |
| `pnpm test`      | Unit and server integration tests |
| `pnpm format`    | Prettier                          |

## Layout

```
apps/web        React client (3D table lives in src/table/)
apps/server     Colyseus lobby and poker rooms
packages/
  engine-core/  Shared game contract and Node-only shuffle
  game-poker/   Pure Hold'em betting, hand evaluation, and pot settlement
docs/           Plan and handoff notes
```
