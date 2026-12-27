import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { Client, CloseCode, ErrorCode, type Room } from '@colyseus/sdk';
import * as serverRandom from '@game-night/engine-core/server';
import {
  createHoldemDeck,
  type Card,
  type PokerChatMessage,
  type PokerRoomView,
  type PokerSeatReaction,
} from '@game-night/game-poker';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { createGameServer } from '../src/server.js';
import { Tournament } from '../src/tournament.js';

const testClock = vi.hoisted(() => ({ offset: 0 }));
const testDealer = vi.hoisted(() => ({ next: undefined as number | undefined }));
vi.mock('node:perf_hooks', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:perf_hooks')>();
  return { ...actual, performance: { now: () => actual.performance.now() + testClock.offset } };
});
vi.mock('node:crypto', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:crypto')>();
  return {
    ...actual,
    randomInt: (max: number) => {
      const next = testDealer.next;
      testDealer.next = undefined;
      return next ?? actual.randomInt(max);
    },
  };
});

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

it.each([0, 1441, 1.5])(
  'rejects an invalid tournament interval (%s)',
  async (blindLevelMinutes) => {
    await expect(client.create('poker', { ...options(20), blindLevelMinutes })).rejects.toThrow();
  },
);

it('rejects tournaments configured with rebuys', async () => {
  await expect(
    client.create('poker', { ...options(20), blindLevelMinutes: 5, rebuys: true }),
  ).rejects.toThrow('Tournaments do not allow rebuys');
});

it('keeps bots out of tournaments', async () => {
  const host = observe(await client.create('poker', { ...options(20), blindLevelMinutes: 5 }));
  try {
    const denied = message<{ message: string }>(host, 'room-error');
    host.send('add-bot', { seat: 0 });
    expect((await denied).message).toMatch('only available in casual rooms');
    expect((await view(host)).seats).toEqual([]);
  } finally {
    await host.leave();
  }
});

it('requires a human before dealing and leaves host control with humans', async () => {
  const host = observe(await client.create('poker', options(20)));
  const guest = observe(await client.joinById(host.roomId, { nickname: 'Guest' }));
  try {
    const denied = message<{ message: string }>(guest, 'room-error');
    guest.send('add-bot', { seat: 0 });
    expect((await denied).message).toMatch('Only the host');
    for (const seat of [1, 2]) {
      const added = message<PokerRoomView>(host, 'view', (v) =>
        v.seats.some((p) => p.seat === seat),
      );
      host.send('add-bot', { seat });
      expect((await added).seats.find((p) => p.seat === seat)).toMatchObject({
        isBot: true,
        stack: 200,
      });
    }
    const noHuman = message<{ message: string }>(host, 'room-error');
    host.send('start');
    expect((await noHuman).message).toMatch('at least one human');
    expect((await view(guest)).hand).toBeNull();

    await sit(guest, 0);
    const promoted = message<PokerRoomView>(guest, 'view', (v) => v.isHost);
    await host.leave();
    const snapshot = await promoted;
    const bot = snapshot.seats.find((p) => p.isBot)!;
    const removed = message<PokerRoomView>(guest, 'view', (v) => v.seats.length === 2);
    guest.send('kick', { seat: bot.seat, seatedOrder: bot.seatedOrder });
    expect((await removed).seats.some((p) => p.seat === bot.seat)).toBe(false);
  } finally {
    await Promise.all([host.leave(), guest.leave()]);
  }
});

it('lets spectators read room chat but rejects unseated, invalid, and rate-limited posts', async () => {
  const host = observe(await client.create('poker', options(20)));
  const spectator = observe(await client.joinById(host.roomId, { nickname: 'Spectator' }));
  let lateJoiner: Room | undefined;
  try {
    const denied = message<{ message: string }>(spectator, 'room-error');
    spectator.send('chat', { text: 'Not seated' });
    expect((await denied).message).toMatch('Spectators cannot post');

    await sit(host, 0);
    for (const text of ['   ', 'x'.repeat(241)]) {
      const invalid = message<{ message: string }>(host, 'room-error');
      host.send('chat', { text });
      expect((await invalid).message).toMatch('1 to 240 characters');
    }

    const echo = message<PokerChatMessage>(host, 'chat-message');
    const incoming = message<PokerChatMessage>(spectator, 'chat-message');
    host.send('chat', { text: '  Good hand!  ', nickname: 'Spoofed', seatedOrder: 99 });
    const posted = await incoming;
    expect(await echo).toEqual(posted);
    expect(posted).toMatchObject({ text: 'Good hand!', nickname: 'Host', seatedOrder: 1 });
    const throttled = message<{ message: string }>(host, 'room-error');
    host.send('chat', { text: 'Too soon' });
    expect((await throttled).message).toMatch('Wait a moment');

    lateJoiner = observe(await client.joinById(host.roomId, { nickname: 'Late joiner' }));
    const history = message<PokerChatMessage[]>(lateJoiner, 'chat-history');
    lateJoiner.send('get-chat');
    expect(await history).toEqual([posted]);
  } finally {
    await Promise.all([host.leave(), spectator.leave(), lateJoiner?.leave()]);
  }
});

it('retains only the last 50 chat messages in order', async () => {
  const host = observe(await client.create('poker', options(20)));
  const players = [
    host,
    observe(await client.joinById(host.roomId, { nickname: 'One' })),
    observe(await client.joinById(host.roomId, { nickname: 'Two' })),
  ];
  try {
    for (const [seat, player] of players.entries()) {
      player.onMessage('chat-message', () => {});
      await sit(player, seat);
    }
    for (let i = 1; i <= 51; i++) {
      testClock.offset += 1_000;
      const sent = message<PokerChatMessage>(host, 'chat-message');
      players[(i - 1) % players.length]!.send('chat', { text: `Message ${i}` });
      await sent;
    }
    const history = message<PokerChatMessage[]>(host, 'chat-history');
    host.send('get-chat');
    expect((await history).map(({ text }) => text)).toEqual(
      Array.from({ length: 50 }, (_, index) => `Message ${index + 2}`),
    );
  } finally {
    testClock.offset = 0;
    await Promise.all(players.map((player) => player.leave()));
  }
});

it('broadcasts validated reactions from seated players without saving them in chat', async () => {
  const host = observe(await client.create('poker', options(20)));
  const spectator = observe(await client.joinById(host.roomId, { nickname: 'Spectator' }));
  try {
    const denied = message<{ message: string }>(spectator, 'room-error');
    spectator.send('react', { reaction: 'applause' });
    expect((await denied).message).toMatch('Spectators cannot post reactions');
    await sit(host, 4);

    const invalid = message<{ message: string }>(host, 'room-error');
    host.send('react', { reaction: 'unknown' });
    expect((await invalid).message).toMatch('valid reaction');

    const event = message<PokerSeatReaction>(spectator, 'seat-reaction');
    const echoed = message<PokerSeatReaction>(host, 'seat-reaction');
    host.send('react', { reaction: 'applause', seat: 0, seatedOrder: 100 });
    const received = await event;
    expect(received).toEqual({ reaction: 'applause', seat: 4, seatedOrder: 1 });
    expect(await echoed).toEqual(received);

    const throttled = message<{ message: string }>(host, 'room-error');
    host.send('chat', { text: 'Nice hand!' });
    expect((await throttled).message).toMatch('Wait a moment');
    const history = message<PokerChatMessage[]>(spectator, 'chat-history');
    spectator.send('get-chat');
    expect(await history).toEqual([]);
  } finally {
    await Promise.all([host.leave(), spectator.leave()]);
  }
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
    expect(rooms.find(({ roomId }) => roomId === publicHost.roomId)?.metadata).toMatchObject({
      smallBlind: 5,
      bigBlind: 10,
      seated: 0,
      maxSeats: 8,
      started: false,
    });

    const updated = message<[string, { metadata?: { seated: number } }]>(
      lobby,
      '+',
      ([id, room]) => id === publicHost.roomId && room.metadata?.seated === 1,
    );
    await sit(publicHost, 2);
    await updated;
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
    expect(refreshedResult.history).toEqual([]);
    expect((await view(returning)).history).toEqual(result.history);
    expect(result.history).toEqual([
      {
        handNumber: 1,
        handNames: result.handNames,
        board: [],
        settlement: result.hand?.settlement,
        showdown: [],
      },
    ]);
    const second = await message<PokerRoomView>(host, 'view', (v) => v.handNumber === 2, 10_000);
    expect(second.hand?.dealerSeat).not.toBe(first.hand?.dealerSeat);
    expect(second.hand?.street).toBe('preflop');
    expect(second.history).toEqual(result.history);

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

it.each([
  { preAction: 'check-fold', action: { type: 'call' }, outcome: 'check' },
  { preAction: 'check-fold', action: { type: 'raise-to', amount: 25 }, outcome: 'fold' },
  { preAction: 'call-any', action: { type: 'raise-to', amount: 25 }, outcome: 'all-in call' },
])(
  'executes a queued $outcome with the current legal actions',
  async ({ preAction, action, outcome }) => {
    const host = observe(await client.create('poker', { ...options(20), buyIn: 25 }));
    const guest = observe(await client.joinById(host.roomId, { nickname: 'Guest' }));
    const spectator = observe(await client.joinById(host.roomId, { nickname: 'Spectator' }));
    try {
      await sit(host, 0);
      await sit(guest, 4);
      const started = readyTurn(host);
      host.send('start');
      const first = await started;
      const button = first.hand?.actingSeat === 0 ? host : guest;
      const bigBlind = button === host ? guest : host;
      const request = { handNumber: 1, street: 'preflop', action: preAction };
      const denied = message<{ message: string }>(button, 'room-error');
      button.send('set-pre-action', request);
      expect((await denied).message).toMatch('waiting for your turn');

      const queued = message<PokerRoomView>(bigBlind, 'view', (v) => v.preAction === preAction);
      bigBlind.send('set-pre-action', request);
      await queued;
      expect((await view(button)).preAction).toBeNull();
      expect((await view(spectator)).preAction).toBeNull();
      const updated = message<PokerRoomView>(
        bigBlind,
        'view',
        (v) => v.turn > first.turn || v.hand?.street === 'complete',
      );
      button.send('act', { handNumber: 1, turn: first.turn, action });
      const result = await updated;
      expect(result.preAction).toBeNull();
      if (outcome === 'check') {
        expect(result.hand).toMatchObject({ street: 'flop', pot: 20 });
      } else if (outcome === 'fold') {
        expect(result.hand).toMatchObject({ street: 'complete', board: [] });
        expect(result.hand?.players.find((p) => p.seat === result.yourSeat)?.folded).toBe(true);
      } else {
        expect(result.hand).toMatchObject({ street: 'complete', showdown: expect.any(Array) });
        expect(result.hand?.showdown).toHaveLength(2);
        const awards = result.hand?.settlement?.pots.flatMap((pot) => pot.awards);
        expect(awards?.reduce((total, award) => total + award.amount, 0)).toBe(50);
      }
    } finally {
      await Promise.all([host.leave(), guest.leave(), spectator.leave()]);
    }
  },
);

it('clears pre-actions on cancellation, disconnect, and street changes', async () => {
  const host = observe(await client.create('poker', options(20)));
  const guest = observe(await client.joinById(host.roomId, { nickname: 'Guest' }));
  let returning: Room | undefined;
  try {
    await sit(host, 0);
    await sit(guest, 4);
    const started = readyTurn(host);
    host.send('start');
    const first = await started;
    const button = first.hand?.actingSeat === 0 ? host : guest;
    const bigBlind = button === host ? guest : host;
    const sameStreet = message<PokerRoomView>(bigBlind, 'view', (v) => v.turn > first.turn);
    button.send('act', { handNumber: 1, turn: first.turn, action: { type: 'call' } });
    const flop = message<PokerRoomView>(
      bigBlind,
      'view',
      (v) => v.hand?.street === 'flop' && v.turnDeadline !== null,
    );
    bigBlind.send('act', {
      handNumber: 1,
      turn: (await sameStreet).turn,
      action: { type: 'check' },
    });
    const flopTurn = await flop;
    const pass = message<PokerRoomView>(button, 'view', (v) => v.turn > flopTurn.turn);
    bigBlind.send('act', { handNumber: 1, turn: flopTurn.turn, action: { type: 'check' } });
    const buttonTurn = await pass;

    const request = { handNumber: 1, street: 'flop', action: 'call-any' };
    const stale = message<{ message: string }>(bigBlind, 'room-error');
    bigBlind.send('set-pre-action', { ...request, street: 'preflop' });
    expect((await stale).message).toMatch('betting round is no longer available');
    async function setPreAction(room: Room, action: 'call-any' | null) {
      const updated = message<PokerRoomView>(room, 'view', (v) => v.preAction === action);
      room.send('set-pre-action', { ...request, action });
      await updated;
    }
    await setPreAction(bigBlind, 'call-any');
    await setPreAction(bigBlind, null);
    await setPreAction(bigBlind, 'call-any');
    bigBlind.reconnection.enabled = false;
    const away = message<PokerRoomView>(button, 'view', (v) => v.seats.some((p) => !p.connected));
    const token = bigBlind.reconnectionToken;
    bigBlind.connection.close();
    await away;
    returning = observe(await client.reconnect(token));
    expect(await view(returning)).toMatchObject({ preAction: null, hand: { street: 'flop' } });

    await setPreAction(returning, 'call-any');
    const turn = message<PokerRoomView>(
      returning,
      'view',
      (v) => v.hand?.street === 'turn' && v.turnDeadline !== null,
    );
    button.send('act', { handNumber: 1, turn: buttonTurn.turn, action: { type: 'check' } });
    const next = await turn;
    expect(next.preAction).toBeNull();
    expect(next.hand?.actingSeat).toBe(next.yourSeat);
    expect(next.hand?.legalActions).toContainEqual({ type: 'check' });
  } finally {
    await Promise.all([host.leave(), guest.leave(), returning?.leave()]);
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
    expect(deal.chipMotion).not.toBeNull();
    expect(first.chipMotion?.id).toBe(deal.chipMotion?.id);

    const sameStreet = message<PokerRoomView>(bigBlind, 'view', (v) => v.turn > first.turn);
    button.send('act', { handNumber: 1, turn: first.turn, action: { type: 'call' } });
    const checked = await sameStreet;
    expect(checked).toMatchObject({
      animation: null,
      chipMotion: { wagers: [{ seat: deal.hand?.actingSeat, amount: 5 }], collected: [] },
      turnDeadline: expect.any(Number),
      hand: { street: 'preflop' },
    });
    expect(checked.chipMotion!.id).toBeGreaterThan(first.chipMotion!.id);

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
    expect(revealing.chipMotion!.id).toBeGreaterThan(checked.chipMotion!.id);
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

function rigHeadsUpDeck() {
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
  return vi.spyOn(serverRandom, 'shuffleForServer').mockImplementationOnce((items) => {
    const indices = [
      ...prefix,
      ...deck.filter((card) => !prefix.some((p) => p.rank === card.rank && p.suit === card.suit)),
    ].map((card) => deck.findIndex((p) => p.rank === card.rank && p.suit === card.suit));
    return indices.map((index) => items[index]!);
  });
}

it.each([true, false])(
  'plays a bot turn and handles its bust with rebuys enabled: %s',
  async (rebuys) => {
    const host = observe(await client.create('poker', { ...options(20), buyIn: 10, rebuys }));
    const stub = rigHeadsUpDeck();
    try {
      await sit(host, 0);
      const added = message<PokerRoomView>(host, 'view', (v) => v.seats.some((p) => p.isBot));
      host.send('add-bot', { seat: 4 });
      const bot = (await added).seats.find((p) => p.isBot)!;
      const started = message<PokerRoomView>(host, 'view', (v) => v.handNumber === 1);
      testDealer.next = 1;
      host.send('start');
      const first = await started;
      expect(first.hand).toMatchObject({ actingSeat: 4, showdown: [], legalActions: [] });
      expect(first.animation?.dealMs).toBeGreaterThan(0);
      expect(first.hand?.yourCards?.map(({ rank }) => rank)).toEqual(['A', 'A']);

      const invalidAdd = message<{ message: string }>(host, 'room-error');
      host.send('add-bot', { seat: 1 });
      expect((await invalidAdd).message).toMatch('until the hand finishes');
      const invalidRemove = message<{ message: string }>(host, 'room-error');
      host.send('kick', { seat: bot.seat, seatedOrder: bot.seatedOrder });
      expect((await invalidRemove).message).toMatch('until the hand finishes');
      const paused = message<PokerRoomView>(host, 'view', (v) => v.paused);
      host.send('set-pause', { paused: true });
      await paused;
      const results = message<PokerRoomView>(host, 'view', (v) => v.resultsUntil !== null, 5000);
      const finished = await results;
      expect(finished.hand?.showdown).toHaveLength(2);
      expect(finished.seats.find((p) => p.isBot)?.stack).toBe(0);
      const between = message<PokerRoomView>(host, 'view', (v) => v.resultsUntil === null, 10_000);
      const next = await between;
      expect(next).toMatchObject({ handNumber: 1, paused: true });
      expect(next.seats.find((p) => p.isBot)?.stack).toBe(rebuys ? 10 : 0);
    } finally {
      testDealer.next = undefined;
      stub.mockRestore();
      await host.leave();
    }
  },
  15_000,
);

it.each([
  { mode: 'casual with rebuys', rebuys: true, blindLevelMinutes: null },
  { mode: 'casual without rebuys', rebuys: false, blindLevelMinutes: null },
  { mode: 'tournament', rebuys: false, blindLevelMinutes: 5 },
])('settles an elimination hand in $mode', async ({ rebuys, blindLevelMinutes }) => {
  const host = observe(
    await client.create('poker', { ...options(20), buyIn: 10, rebuys, blindLevelMinutes }),
  );
  const guest = observe(await client.joinById(host.roomId, { nickname: 'Guest' }));
  const stub = rigHeadsUpDeck();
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
    if (blindLevelMinutes !== null) {
      expect(runout.canChat).toBe(false);
      expect(runout.tournament).toMatchObject({
        nextLevelInMs: null,
        result: {
          winner: other === host ? { seat: 0, nickname: 'Host' } : { seat: 4, nickname: 'Guest' },
        },
      });
      expect(runout.seats.find(({ seat }) => seat === runout.yourSeat)?.stack).toBe(0);
    }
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

it('adds voluntarily revealed cards to an existing result without retaining hidden hands', async () => {
  const host = observe(await client.create('poker', options(20)));
  const guest = observe(await client.joinById(host.roomId, { nickname: 'Guest' }));
  let lateJoiner: Room | undefined;
  const stub = rigHeadsUpDeck();
  try {
    await sit(host, 0);
    await sit(guest, 4);
    const started = readyTurn(host);
    host.send('start');
    let current = await started;
    const loser = current.hand?.actingSeat === 0 ? host : guest;
    for (let i = 0; i < 8; i++) {
      const actor = current.hand?.actingSeat === 0 ? host : guest;
      const updated = message<PokerRoomView>(
        host,
        'view',
        (v) => v.resultsUntil !== null || (v.turn > current.turn && v.turnDeadline !== null),
      );
      actor.send('act', {
        handNumber: 1,
        turn: current.turn,
        action: { type: i === 0 ? 'call' : 'check' },
      });
      current = await updated;
    }
    const before = await view(loser);
    expect(before.hand?.canShowCards).toBe(true);
    expect(before.history[0]?.board).toHaveLength(5);
    expect(before.history[0]?.showdown.map(({ seat }) => seat)).not.toContain(before.yourSeat);
    expect(before.history[0]?.showdown).toHaveLength(1);

    const shown = message<PokerRoomView>(loser, 'view', (v) => v.history[0]?.showdown.length === 2);
    loser.send('show-cards', { handNumber: 1 });
    const after = await shown;
    expect(after.history).toHaveLength(1);
    expect(after.history[0]?.showdown).toContainEqual(
      expect.objectContaining({ seat: before.yourSeat, holeCards: before.hand?.yourCards }),
    );
    lateJoiner = observe(await client.joinById(host.roomId, { nickname: 'Late joiner' }));
    expect((await view(lateJoiner)).history).toEqual([]);
    await sit(lateJoiner, 7);
    expect((await view(lateJoiner)).history).toEqual([]);
  } finally {
    stub.mockRestore();
    await Promise.all([host.leave(), guest.leave(), lateJoiner?.leave()]);
  }
}, 10_000);

it('locks tournament entry, keeps reserved stacks eligible, and raises blinds only in the next hand', async () => {
  const host = observe(await client.create('poker', { ...options(20), blindLevelMinutes: 1 }));
  const guest = observe(await client.joinById(host.roomId, { nickname: 'Guest' }));
  const away = observe(await client.joinById(host.roomId, { nickname: 'Away' }));
  let returning: Room | undefined;
  let spectator: Room | undefined;
  try {
    await sit(host, 0);
    await sit(guest, 4);
    await sit(away, 7);
    away.reconnection.enabled = false;
    const reserved = message<PokerRoomView>(host, 'view', (v) =>
      v.seats.some(({ seat, connected }) => seat === 7 && !connected),
    );
    const token = away.reconnectionToken;
    away.connection.close();
    await reserved;

    const started = readyTurn(host);
    host.send('start');
    const first = await started;
    expect(first.hand?.players.map(({ seat }) => seat).sort()).toEqual([0, 4]);
    expect(first.tournament).toMatchObject({ level: 1, result: null });
    expect(first.tournament?.nextLevelInMs).toBeGreaterThan(0);

    spectator = observe(await client.joinById(host.roomId, { nickname: 'Spectator' }));
    const denied = message<{ message: string }>(spectator, 'room-error');
    spectator.send('sit', { seat: 1 });
    expect((await denied).message).toMatch('Tournament seats are locked');
    expect(await view(spectator)).toMatchObject({
      yourSeat: null,
      hand: { yourCards: null, legalActions: [] },
    });

    testClock.offset += 30_000;
    const paused = message<PokerRoomView>(host, 'view', (v) => v.paused);
    host.send('set-pause', { paused: true });
    const timeLeft = (await paused).tournament?.nextLevelInMs;
    expect(timeLeft).toBeGreaterThan(0);
    testClock.offset += 120_000;
    expect((await view(host)).tournament?.nextLevelInMs).toBe(timeLeft);

    const resumed = message<PokerRoomView>(host, 'view', (v) => !v.paused);
    host.send('set-pause', { paused: false });
    await resumed;
    testClock.offset += 30_000;
    expect(await view(host)).toMatchObject({
      table: { smallBlind: 5, bigBlind: 10 },
      tournament: { level: 1, nextLevelInMs: 0 },
      turnDeadline: first.turnDeadline,
    });

    const result = message<PokerRoomView>(host, 'view', (v) => v.resultsUntil !== null);
    const actor = first.hand?.actingSeat === 0 ? host : guest;
    actor.send('act', { handNumber: 1, turn: first.turn, action: { type: 'fold' } });
    await result;

    const left = message<PokerRoomView>(host, 'view', (v) => v.seats.length === 2);
    await guest.leave();
    expect(await left).toMatchObject({ tournament: { result: null } });
    const waiting = await message<PokerRoomView>(
      host,
      'view',
      (v) => v.resultsUntil === null,
      10_000,
    );
    expect(waiting).toMatchObject({ handNumber: 1, tournament: { result: null } });

    returning = observe(await client.reconnect(token));
    const next = await view(returning);
    expect(next).toMatchObject({
      yourSeat: 7,
      handNumber: 2,
      table: { smallBlind: 10, bigBlind: 20 },
      tournament: { level: 2, result: null },
    });
    expect(next.hand?.players.map(({ streetCommitted }) => streetCommitted).sort()).toEqual([
      10, 20,
    ]);
    expect(next.hand?.players.reduce((total, p) => total + p.stack + p.streetCommitted, 0)).toBe(
      400 + (first.hand?.actingSeat === 0 ? -5 : 5),
    );
  } finally {
    testClock.offset = 0;
    await Promise.all([
      host.leave(),
      guest.leave(),
      spectator?.leave(),
      returning?.leave() ?? away.leave(),
    ]);
  }
}, 15_000);

it('retires forfeited stacks after settlement and can finish without a winner', async () => {
  const host = observe(await client.create('poker', { ...options(20), blindLevelMinutes: 1 }));
  const first = observe(await client.joinById(host.roomId, { nickname: 'One' }));
  const second = observe(await client.joinById(host.roomId, { nickname: 'Two' }));
  try {
    await sit(first, 0);
    await sit(second, 4);
    const started = readyTurn(host);
    host.send('start');
    const hand = await started;
    const departing = hand.hand?.actingSeat === 0 ? first : second;
    const target = hand.seats.find(({ seat }) => seat !== hand.hand?.actingSeat)!;
    const queued = message<PokerRoomView>(host, 'view', (v) => v.seats.some((p) => p.kickPending));
    host.send('kick', { seat: target.seat, seatedOrder: target.seatedOrder });
    expect(await queued).toMatchObject({ tournament: { result: null } });

    const settled = message<PokerRoomView>(host, 'view', (v) => v.hand?.street === 'complete');
    await departing.leave();
    const result = await settled;
    expect(result.hand?.settlement?.pots[0]?.awards).toEqual([{ seat: target.seat, amount: 10 }]);
    expect(result).toMatchObject({
      seats: [],
      tournament: { result: { winner: null }, nextLevelInMs: null },
    });
  } finally {
    await Promise.all([host.leave(), first.leave(), second.leave()]);
  }
});

it('advances multiple elapsed levels and saturates blinds at the chip cap', () => {
  const tournament = new Tournament({ smallBlind: 3, bigBlind: 7 }, 60_000, 40, 0);
  expect(tournament.advanceBetweenHands(180_000)).toEqual({ smallBlind: 24, bigBlind: 40 });
  expect(tournament.view(180_000)).toMatchObject({ level: 4, nextLevelInMs: 60_000 });
  expect(tournament.advanceBetweenHands(3_600_000)).toEqual({ smallBlind: 40, bigBlind: 40 });
  expect(tournament.view(3_600_000)).toMatchObject({ level: 5, nextLevelInMs: null });
});
