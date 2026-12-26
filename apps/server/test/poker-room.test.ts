import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { Client, CloseCode, ErrorCode, type Room } from '@colyseus/sdk';
import * as serverRandom from '@game-night/engine-core/server';
import { createHoldemDeck, type Card, type PokerRoomView } from '@game-night/game-poker';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { createGameServer } from '../src/server.js';

const http = createServer();
const server = createGameServer(http);
let client: Client;

beforeAll(async () => {
  await server.listen(0, '127.0.0.1');
  const address = http.address();
  if (!address || typeof address === 'string') throw new Error('Server did not bind a TCP port');
  client = new Client(`http://127.0.0.1:${address.port}`);
});

afterAll(async () => {
  await server.gracefullyShutdown(false);
});

function message<T>(
  room: Room,
  type: string,
  accept: (value: T) => boolean = () => true,
  timeout = 3000,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const off = room.onMessage(type, (value: T) => {
      if (accept(value)) {
        clearTimeout(timer);
        off();
        resolve(value);
      }
    });
    const timer = setTimeout(() => {
      off();
      reject(new Error(`Timed out waiting for '${type}'`));
    }, timeout);
  });
}

function view(room: Room) {
  const snapshot = message<PokerRoomView>(room, 'view');
  room.send('get-view');
  return snapshot;
}

function readyTurn(room: Room) {
  const snapshot = message<PokerRoomView>(room, 'view', (v) => v.turnDeadline !== null);
  room.send('get-view');
  return snapshot;
}

const options = (turnSeconds: number) => ({
  name: 'Friends table',
  nickname: 'Host',
  creatorToken: randomBytes(16).toString('hex'),
  inviteOnly: true,
  limit: 'no-limit',
  buyIn: 200,
  smallBlind: 5,
  bigBlind: 10,
  turnSeconds,
});

async function sit(room: Room, seat: number) {
  const snapshot = message<PokerRoomView>(room, 'view', (v) => v.yourSeat === seat);
  room.send('sit', { seat });
  await snapshot;
}

function observe<T extends Room>(room: T): T {
  room.onMessage('view', () => {});
  return room;
}

it('rejects invalid table settings without creating a playable room', async () => {
  await expect(client.create('poker', { ...options(20), smallBlind: 20 })).rejects.toThrow(
    'Blinds must be in order',
  );
});

it('lists public tables but never advertises invite-only tables or creator tokens', async () => {
  const privateHost = observe(await client.create('poker', options(20)));
  const publicSetup = { ...options(20), inviteOnly: false };
  const publicHost = observe(await client.create('poker', publicSetup));
  const lobby = await client.joinOrCreate('lobby', { filter: { name: 'poker' } });
  try {
    const listing = message<{ roomId: string; metadata?: object }[]>(lobby, 'rooms');
    lobby.send('filter', { name: 'poker' });
    const rooms = await listing;
    expect(rooms.map(({ roomId }) => roomId)).toContain(publicHost.roomId);
    expect(rooms.map(({ roomId }) => roomId)).not.toContain(privateHost.roomId);
    expect(JSON.stringify(rooms)).not.toContain(publicSetup.creatorToken);
  } finally {
    await Promise.all([lobby.leave(), publicHost.leave(), privateHost.leave()]);
  }
});

it.each([false, true])(
  'requires a table password for new joins (invite only: %s)',
  async (inviteOnly) => {
    const password = randomBytes(16).toString('hex');
    const host = observe(await client.create('poker', { ...options(20), inviteOnly, password }));
    const lobby = await client.joinOrCreate('lobby', { filter: { name: 'poker' } });
    let guest: Room | undefined;
    let returning: Room | undefined;
    try {
      const listing = message<{ roomId: string; metadata?: object }[]>(lobby, 'rooms');
      lobby.send('filter', { name: 'poker' });
      const publicTable = (await listing).find(({ roomId }) => roomId === host.roomId);
      if (inviteOnly) {
        expect(publicTable).toBeUndefined();
      } else {
        expect(publicTable?.metadata).toMatchObject({ passwordRequired: true });
        expect(JSON.stringify(publicTable)).not.toContain(password);
      }
      const hostView = await view(host);
      expect(hostView.isHost).toBe(true);
      expect(JSON.stringify(hostView)).not.toContain(password);

      await expect(client.joinById(host.roomId, { nickname: 'Guest' })).rejects.toMatchObject({
        code: ErrorCode.AUTH_FAILED,
        message: 'This table requires a password',
      });
      await expect(
        client.joinById(host.roomId, { nickname: 'Guest', password: `wrong-${password}` }),
      ).rejects.toMatchObject({ code: ErrorCode.AUTH_FAILED, message: 'Incorrect table password' });

      guest = observe(await client.joinById(host.roomId, { nickname: 'Guest', password }));
      await sit(guest, 4);
      const reserved = message<PokerRoomView>(host, 'view', (v) =>
        v.seats.some(({ seat, connected }) => seat === 4 && !connected),
      );
      const token = guest.reconnectionToken;
      guest.reconnection.enabled = false;
      guest.connection.close();
      await reserved;
      returning = observe(await client.reconnect(token));
      expect(await view(returning)).toMatchObject({ yourSeat: 4, isHost: false });
    } finally {
      await Promise.all([host.leave(), lobby.leave(), returning?.leave() ?? guest?.leave()]);
    }
  },
);

it('runs a private hand with per-client cards, reconnects, and deals again after results', async () => {
  const setup = options(20);
  const host = observe(await client.create('poker', setup));
  const guest = observe(await client.joinById(host.roomId, { nickname: 'Guest' }));
  const spectator = observe(await client.joinById(host.roomId, { nickname: 'Spectator' }));
  let returning: Room | undefined;
  try {
    expect(await view(host)).toMatchObject({ isHost: true, yourSeat: null, hand: null });
    expect(await view(guest)).toMatchObject({ isHost: false });
    await sit(host, 0);
    await sit(guest, 4);
    const denied = message<{ message: string }>(guest, 'room-error');
    guest.send('start');
    expect((await denied).message).toMatch('Only the host');
    expect((await view(spectator)).hand).toBeNull();

    const started = message<PokerRoomView>(host, 'view', (v) => v.handNumber === 1);
    host.send('start');
    const first = await started;
    const other = await view(guest);
    const publicView = await view(spectator);
    expect(first.hand?.yourCards).toHaveLength(2);
    expect(other.hand?.yourCards).toHaveLength(2);
    expect(first.hand?.yourCards).not.toEqual(other.hand?.yourCards);
    expect(publicView.hand).toMatchObject({ yourCards: null, legalActions: [], showdown: [] });
    const publicPayload = JSON.stringify(publicView);
    expect(publicPayload).not.toContain('holeCards');
    expect(publicPayload).not.toContain('"deck"');
    expect(publicPayload).not.toContain(setup.creatorToken);

    guest.reconnection.enabled = false;
    const reserved = message<PokerRoomView>(host, 'view', (v) =>
      v.seats.some(({ seat, connected }) => seat === 4 && !connected),
    );
    const token = guest.reconnectionToken;
    guest.connection.close();
    await reserved;
    returning = observe(await client.reconnect(token));
    expect(await view(returning)).toMatchObject({
      yourSeat: 4,
      handNumber: 1,
      hand: { yourCards: other.hand?.yourCards },
    });

    await readyTurn(host);
    const results = message<PokerRoomView>(host, 'view', (v) => v.hand?.street === 'complete');
    const acting = first.hand?.actingSeat === 0 ? host : returning;
    acting.send('act', { handNumber: 1, turn: first.turn, action: { type: 'fold' } });
    const result = await results;
    expect(result.hand).toMatchObject({ street: 'complete', board: [], showdown: [] });
    expect(result.chipMotion?.collected.map(({ amount }) => amount)).toEqual([5, 5]);
    expect(result.resultsUntil).toBeGreaterThan(Date.now());
    expect(result.resultsElapsedMs).toBeLessThan(300);
    const refreshedResult = await view(spectator);
    expect(refreshedResult.resultsUntil).toBe(result.resultsUntil);
    expect(refreshedResult.resultsElapsedMs).toBeGreaterThanOrEqual(result.resultsElapsedMs!);
    const second = await message<PokerRoomView>(host, 'view', (v) => v.handNumber === 2, 10_000);
    expect(second.hand?.dealerSeat).not.toBe(first.hand?.dealerSeat);
    expect(second.hand?.street).toBe('preflop');

    const stale = message<{ message: string }>(acting, 'room-error');
    acting.send('act', { handNumber: 1, turn: first.turn, action: { type: 'fold' } });
    expect((await stale).message).toMatch('no longer available');
  } finally {
    await Promise.all([host.leave(), spectator.leave(), returning?.leave() ?? guest.leave()]);
  }
}, 15_000);

it('auto-folds a player who lets a call deadline expire', async () => {
  const host = observe(await client.create('poker', options(1)));
  const guest = observe(await client.joinById(host.roomId, { nickname: 'Guest' }));
  try {
    await sit(host, 0);
    await sit(guest, 4);
    const results = message<PokerRoomView>(host, 'view', (v) => v.hand?.street === 'complete');
    host.send('start');
    const result = await results;
    expect(result.hand?.players.filter(({ folded }) => folded)).toHaveLength(1);
    expect(result.hand?.board).toEqual([]);
  } finally {
    await Promise.all([host.leave(), guest.leave()]);
  }
});

it('opens a full turn after dealing and revealing cards, but not after every action', async () => {
  const host = observe(await client.create('poker', options(20)));
  const guest = observe(await client.joinById(host.roomId, { nickname: 'Guest' }));
  try {
    await sit(host, 0);
    await sit(guest, 4);
    const started = message<PokerRoomView>(host, 'view', (v) => v.handNumber === 1);
    host.send('start');
    const deal = await started;
    const dealReceivedAt = performance.now();
    const button = deal.hand?.actingSeat === 0 ? host : guest;
    const bigBlind = button === host ? guest : host;
    expect(deal).toMatchObject({
      animation: { dealMs: expect.any(Number), boardMs: 0 },
      hand: { legalActions: [] },
      turnDeadline: null,
    });
    expect(deal.animation?.dealMs).toBeGreaterThan(0);
    const rejected = message<{ message: string }>(button, 'room-error');
    button.send('act', { handNumber: 1, turn: deal.turn, action: { type: 'call' } });
    expect((await rejected).message).toMatch('Wait for the cards');

    const first = await readyTurn(button);
    expect(performance.now() - dealReceivedAt + deal.animation!.elapsedMs).toBeGreaterThanOrEqual(
      deal.animation!.dealMs - 50,
    );
    expect(first.turnDeadline! - Date.now()).toBeGreaterThan(19_700);
    expect(first).toMatchObject({
      animation: null,
      turn: deal.turn,
      hand: { legalActions: expect.arrayContaining([{ type: 'call', amount: 5 }]) },
    });

    const sameStreet = message<PokerRoomView>(bigBlind, 'view', (v) => v.turn > first.turn);
    button.send('act', { handNumber: 1, turn: first.turn, action: { type: 'call' } });
    const checked = await sameStreet;
    expect(checked).toMatchObject({
      animation: null,
      chipMotion: { wagers: [{ seat: deal.hand?.actingSeat, amount: 5 }], collected: [] },
      turnDeadline: expect.any(Number),
      hand: { street: 'preflop' },
    });

    const flop = message<PokerRoomView>(bigBlind, 'view', (v) => v.hand?.street === 'flop');
    bigBlind.send('act', { handNumber: 1, turn: checked.turn, action: { type: 'check' } });
    const revealing = await flop;
    const flopReceivedAt = performance.now();
    expect(revealing).toMatchObject({
      animation: { dealMs: 0, boardFrom: 0 },
      hand: { legalActions: [] },
      turnDeadline: null,
    });
    expect(revealing.animation?.boardMs).toBeGreaterThan(0);
    expect(revealing.hand?.board).toHaveLength(3);
    expect(revealing.chipMotion).toMatchObject({
      wagers: [],
      collected: [{ amount: 10 }, { amount: 10 }],
    });
    const flopTurn = await readyTurn(bigBlind);
    expect(
      performance.now() - flopReceivedAt + revealing.animation!.elapsedMs,
    ).toBeGreaterThanOrEqual(revealing.animation!.boardMs - 50);
    expect(flopTurn.turnDeadline! - Date.now()).toBeGreaterThan(19_700);
    expect(flopTurn).toMatchObject({
      animation: null,
      turn: revealing.turn,
      hand: { street: 'flop', legalActions: expect.arrayContaining([{ type: 'check' }]) },
    });

    const bet = message<PokerRoomView>(button, 'view', (v) => v.turn > flopTurn.turn);
    bigBlind.send('act', {
      handNumber: 1,
      turn: flopTurn.turn,
      action: { type: 'raise-to', amount: 10 },
    });
    const facingBet = await bet;
    const turn = message<PokerRoomView>(bigBlind, 'view', (v) => v.hand?.street === 'turn');
    button.send('act', { handNumber: 1, turn: facingBet.turn, action: { type: 'call' } });
    expect(await turn).toMatchObject({
      chipMotion: {
        wagers: [{ seat: deal.hand?.actingSeat, amount: 10 }],
        collected: [{ amount: 10 }, { amount: 10 }],
      },
      hand: { pot: 40 },
      turnDeadline: null,
    });
  } finally {
    await Promise.all([host.leave(), guest.leave()]);
  }
});

it('finishes the deal before auto-folding a player who leaves during it', async () => {
  const host = observe(await client.create('poker', options(20)));
  const guest = observe(await client.joinById(host.roomId, { nickname: 'Guest' }));
  try {
    await sit(host, 0);
    await sit(guest, 4);
    const started = message<PokerRoomView>(host, 'view', (v) => v.animation !== null);
    host.send('start');
    const deal = await started;
    const actorSeat = deal.hand?.actingSeat;
    const [actor, remaining] = actorSeat === 0 ? [host, guest] : [guest, host];
    const left = message<PokerRoomView>(remaining, 'view', (v) =>
      v.seats.some(({ seat, connected }) => seat === actorSeat && !connected),
    );
    const complete = message<PokerRoomView>(remaining, 'view', (v) => v.resultsUntil !== null);
    await actor.leave();
    expect(await left).toMatchObject({ turnDeadline: null, hand: { street: 'preflop' } });
    expect((await complete).hand?.players.find((p) => p.seat === actorSeat)?.folded).toBe(true);
  } finally {
    await Promise.all([host.leave(), guest.leave()]);
  }
});

it('hands host controls to the longest-seated connected player, not the earliest joiner', async () => {
  const host = observe(await client.create('poker', options(20)));
  const earlyJoin = observe(await client.joinById(host.roomId, { nickname: 'Early join' }));
  const earlySeat = observe(await client.joinById(host.roomId, { nickname: 'Early seat' }));
  try {
    await sit(earlySeat, 5);
    await sit(earlyJoin, 0);
    const promoted = message<PokerRoomView>(earlySeat, 'view', (v) => v.isHost);
    await host.leave();
    expect(await promoted).toMatchObject({ yourSeat: 5, isHost: true });
    expect(await view(earlyJoin)).toMatchObject({ isHost: false });

    const started = message<PokerRoomView>(earlySeat, 'view', (v) => v.handNumber === 1);
    earlySeat.send('start');
    expect(await started).toMatchObject({ hand: { street: 'preflop' } });
  } finally {
    await Promise.all([host.leave(), earlyJoin.leave(), earlySeat.leave()]);
  }
});

it('lets only the host pause the next deal without changing the current turn', async () => {
  const host = observe(await client.create('poker', options(20)));
  const guest = observe(await client.joinById(host.roomId, { nickname: 'Guest' }));
  try {
    await sit(host, 0);
    await sit(guest, 4);
    const denied = message<{ message: string }>(guest, 'room-error');
    guest.send('set-pause', { paused: true });
    expect((await denied).message).toMatch('Only the host');
    const started = message<PokerRoomView>(host, 'view', (v) => v.turnDeadline !== null);
    host.send('start');
    const first = await started;

    const paused = message<PokerRoomView>(guest, 'view', (v) => v.paused);
    host.send('set-pause', { paused: true });
    expect(await paused).toMatchObject({ turn: first.turn, turnDeadline: first.turnDeadline });
    const afterWindow = message<PokerRoomView>(
      host,
      'view',
      (v) => v.hand?.street === 'complete' && v.resultsUntil === null,
      10_000,
    );
    const actor = first.hand?.actingSeat === 0 ? host : guest;
    actor.send('act', { handNumber: 1, turn: first.turn, action: { type: 'fold' } });
    expect(await afterWindow).toMatchObject({ paused: true, handNumber: 1 });

    const next = message<PokerRoomView>(host, 'view', (v) => v.handNumber === 2);
    host.send('set-pause', { paused: false });
    expect(await next).toMatchObject({ paused: false, hand: { street: 'preflop' } });
  } finally {
    await Promise.all([host.leave(), guest.leave()]);
  }
}, 15_000);

it('lets a queued player finish their hand and removes them before the next deal', async () => {
  const host = observe(await client.create('poker', options(20)));
  const players = await Promise.all(
    ['One', 'Two', 'Three'].map(async (nickname) =>
      observe(await client.joinById(host.roomId, { nickname })),
    ),
  );
  try {
    for (const [seat, player] of players.entries()) await sit(player, seat);
    const started = message<PokerRoomView>(host, 'view', (v) => v.turnDeadline !== null);
    host.send('start');
    const first = await started;
    const target = first.seats.find(({ seat }) => seat === first.hand?.actingSeat)!;
    const { seat, seatedOrder } = target;
    const kicked = players[seat]!;
    const denied = message<{ message: string }>(kicked, 'room-error');
    kicked.send('kick', { seat, seatedOrder });
    expect((await denied).message).toMatch('Only the host');

    const before = await view(kicked);
    const queued = message<PokerRoomView>(kicked, 'view', (v) =>
      v.seats.some((p) => p.seat === seat && p.kickPending),
    );
    host.send('kick', { seat, seatedOrder });
    expect(await queued).toMatchObject({
      turn: before.turn,
      turnDeadline: before.turnDeadline,
      hand: { yourCards: before.hand?.yourCards, legalActions: before.hand?.legalActions },
    });
    const removed = new Promise<{ code: number; reason?: string }>((resolve) =>
      kicked.onLeave.once((code, reason) => resolve({ code, reason })),
    );

    let current = first;
    for (let i = 0; i < players.length; i++) {
      const actor = current.hand?.actingSeat;
      if (actor == null) throw new Error('Expected a player to act');
      const updated = message<PokerRoomView>(
        host,
        'view',
        (v) => v.turn > current.turn || v.hand?.street === 'complete',
      );
      players[actor]!.send('act', {
        handNumber: current.handNumber,
        turn: current.turn,
        action: actor === seat ? { type: 'raise-to', amount: 20 } : { type: 'fold' },
      });
      current = await updated;
    }
    expect(current.hand?.settlement?.pots[0]?.awards).toEqual([{ seat, amount: 25 }]);
    expect(current.seats.map((p) => p.seat)).not.toContain(seat);
    expect(await removed).toEqual({ code: CloseCode.CONSENTED, reason: 'Removed by the host' });
    await expect(client.reconnect(kicked.reconnectionToken)).rejects.toMatchObject({
      code: ErrorCode.MATCHMAKE_EXPIRED,
    });
    const next = await message<PokerRoomView>(host, 'view', (v) => v.handNumber === 2, 10_000);
    expect(next.hand?.players.map((p) => p.seat).sort((a, b) => a - b)).toEqual(
      [0, 1, 2].filter((p) => p !== seat),
    );
  } finally {
    await Promise.all([host, ...players].map((player) => player.leave()));
  }
}, 15_000);

it('revokes a removed seat reservation without targeting its later occupant', async () => {
  const host = observe(await client.create('poker', options(20)));
  const guest = observe(await client.joinById(host.roomId, { nickname: 'Guest' }));
  let replacement: Room | undefined;
  try {
    await sit(guest, 4);
    const away = message<PokerRoomView>(host, 'view', (v) =>
      v.seats.some((p) => p.seat === 4 && !p.connected),
    );
    guest.reconnection.enabled = false;
    guest.connection.close();
    const { seat, seatedOrder } = (await away).seats[0]!;
    const cleared = message<PokerRoomView>(host, 'view', (v) => v.seats.length === 0);
    host.send('kick', { seat, seatedOrder });
    await cleared;
    await expect(client.reconnect(guest.reconnectionToken)).rejects.toMatchObject({
      code: ErrorCode.MATCHMAKE_EXPIRED,
    });

    replacement = observe(await client.joinById(host.roomId, { nickname: 'Replacement' }));
    await sit(replacement, seat);
    const stale = message<{ message: string }>(host, 'room-error');
    host.send('kick', { seat, seatedOrder });
    expect((await stale).message).toMatch('That player cannot be removed');
    expect(await view(replacement)).toMatchObject({ yourSeat: seat });
  } finally {
    await Promise.all([host.leave(), guest.leave(), replacement?.leave()]);
  }
});

it('passes host controls again if the queued player inherited them during the hand', async () => {
  const host = observe(await client.create('poker', options(20)));
  const queued = observe(await client.joinById(host.roomId, { nickname: 'Queued' }));
  const remaining = observe(await client.joinById(host.roomId, { nickname: 'Remaining' }));
  try {
    await sit(queued, 0);
    await sit(remaining, 4);
    const started = message<PokerRoomView>(host, 'view', (v) => v.turnDeadline !== null);
    host.send('start');
    const first = await started;
    const target = first.seats.find((p) => p.seat === 0)!;
    const pending = message<PokerRoomView>(queued, 'view', (v) =>
      v.seats.some((p) => p.seat === 0 && p.kickPending),
    );
    host.send('kick', { seat: target.seat, seatedOrder: target.seatedOrder });
    await pending;

    const inherited = message<PokerRoomView>(queued, 'view', (v) => v.isHost);
    await host.leave();
    await inherited;
    const promoted = message<PokerRoomView>(remaining, 'view', (v) => v.isHost);
    const actor = first.hand?.actingSeat === 0 ? queued : remaining;
    actor.send('act', { handNumber: 1, turn: first.turn, action: { type: 'fold' } });
    expect(await promoted).toMatchObject({ hand: { street: 'complete' }, seats: [{ seat: 4 }] });
  } finally {
    await Promise.all([host.leave(), queued.leave(), remaining.leave()]);
  }
});

it.each([true, false])('only allows a busted seat to rebuy when enabled (%s)', async (rebuys) => {
  const host = observe(await client.create('poker', { ...options(20), buyIn: 10, rebuys }));
  const guest = observe(await client.joinById(host.roomId, { nickname: 'Guest' }));
  const deck = createHoldemDeck();
  // Heads-up order is big blind then button. Give the big blind aces on a dry board.
  const prefix: Card[] = [
    { rank: 'A', suit: 's' },
    { rank: 'Q', suit: 's' },
    { rank: 'A', suit: 'd' },
    { rank: 'Q', suit: 'd' },
    { rank: '4', suit: 'h' },
    { rank: '2', suit: 's' },
    { rank: '3', suit: 'd' },
    { rank: '7', suit: 'h' },
    { rank: '4', suit: 'c' },
    { rank: '8', suit: 'h' },
    { rank: '4', suit: 'd' },
    { rank: '9', suit: 'c' },
  ];
  const stub = vi.spyOn(serverRandom, 'shuffleForServer').mockImplementationOnce((items) => {
    const indices = [
      ...prefix,
      ...deck.filter((card) => !prefix.some((p) => p.rank === card.rank && p.suit === card.suit)),
    ].map((card) => deck.findIndex((p) => p.rank === card.rank && p.suit === card.suit));
    return indices.map((index) => items[index]!);
  });
  try {
    await sit(host, 0);
    await sit(guest, 4);
    const started = message<PokerRoomView>(host, 'view', (v) => v.turnDeadline !== null);
    host.send('start');
    const first = await started;
    const button = first.hand?.actingSeat === 0 ? host : guest;
    const other = button === host ? guest : host;
    const complete = message<PokerRoomView>(button, 'view', (v) => v.hand?.street === 'complete');
    button.send('act', { handNumber: 1, turn: first.turn, action: { type: 'call' } });
    const runout = await complete;
    expect(runout).toMatchObject({
      canRebuy: rebuys,
      animation: { dealMs: 0, boardFrom: 0 },
      resultsUntil: null,
      resultsElapsedMs: null,
      hand: { canShowCards: false },
    });
    expect(runout.hand?.board).toHaveLength(5);
    expect(runout.hand?.showdown.map(({ seat }) => seat).sort()).toEqual([0, 4]);
    expect(runout.animation?.boardMs).toBeGreaterThan(0);
    expect(runout.animation?.showdownMs).toBeGreaterThan(0);
    const results = await message<PokerRoomView>(button, 'view', (v) => v.resultsUntil !== null);
    expect(results.resultsUntil! - Date.now()).toBeGreaterThan(7_700);
    expect(results.animation).toBeNull();

    const denied = message<{ message: string }>(other, 'room-error');
    other.send('rebuy');
    expect((await denied).message).toMatch('zero chips');
    if (rebuys) {
      const funded = message<PokerRoomView>(button, 'view', (v) =>
        v.seats.some(({ seat, stack }) => seat === v.yourSeat && stack === 10),
      );
      button.send('rebuy');
      expect(await funded).toMatchObject({ handNumber: 1, canRebuy: false });
    } else {
      const disabled = message<{ message: string }>(button, 'room-error');
      button.send('rebuy');
      expect((await disabled).message).toMatch('zero chips');
    }
  } finally {
    stub.mockRestore();
    await Promise.all([host.leave(), guest.leave()]);
  }
});
