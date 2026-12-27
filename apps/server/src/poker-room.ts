import { randomBytes, randomInt, scrypt, timingSafeEqual } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { CloseCode, ErrorCode, Room, ServerError, type Client } from '@colyseus/core';
import { shuffleForServer } from '@game-night/engine-core/server';
import {
  createHoldemDeck,
  holdemEngine,
  POKER_CHAT_LIMIT,
  POKER_CHAT_MAX_LENGTH,
  POKER_REACTIONS,
  showHoldemCards,
  type ChipAward,
  type HoldemAction,
  type HoldemHand,
  type PokerCardAnimation,
  type PokerChatMessage,
  type PokerChipMotion,
  type PokerHandHistoryEntry,
  type PokerPreAction,
  type PokerRoomMetadata,
  type PokerRoomSettings,
  type PokerRoomView,
  type PokerSeatReaction,
} from '@game-night/game-poker';
import { z } from 'zod';
import { chooseBotAction } from './poker-bot.js';
import { Tournament } from './tournament.js';

const RECONNECT_SECONDS = 60;
const RESULTS_MS = 8_000;
const DEAL_MS = 1_100;
const BOARD_MS = 600;
const RUNOUT_MS = 1_000;
const SHOWDOWN_MS = 400;
const MAX_SEATS = 8;
const HAND_HISTORY_LIMIT = 10;
const CHAT_COOLDOWN_MS = 750;
const BOT_THINK_MS = 650;
const derivePassword = (password: string, salt: Buffer) =>
  new Promise<Buffer>((resolve, reject) => {
    scrypt(password, salt, 32, (error, hash) => {
      if (error) reject(error);
      else resolve(hash);
    });
  });
const passwordOption = z
  .string()
  .max(128)
  .refine((password) => password.trim().length > 0, 'A table password cannot be blank')
  .optional();
const chips = z
  .int()
  .positive()
  .max(Math.floor(Number.MAX_SAFE_INTEGER / MAX_SEATS));
const creatorProof = z.string().regex(/^[0-9a-f]{32}$/);
const roomOptions = z
  .object({
    name: z.string().trim().min(1).max(48),
    creatorToken: creatorProof,
    password: passwordOption,
    inviteOnly: z.boolean(),
    limit: z.enum(['no-limit', 'pot-limit', 'fixed-limit']),
    buyIn: chips,
    rebuys: z.boolean().default(false),
    smallBlind: chips,
    bigBlind: chips,
    turnSeconds: z.int().min(1).max(2_147_483).default(20),
    blindLevelMinutes: z.int().min(1).max(1440).nullable().default(null),
  })
  .refine(({ smallBlind, bigBlind, buyIn }) => smallBlind <= bigBlind && bigBlind <= buyIn, {
    message: 'Blinds must be in order and no greater than the buy-in',
  })
  .refine(({ blindLevelMinutes, rebuys }) => blindLevelMinutes === null || !rebuys, {
    message: 'Tournaments do not allow rebuys',
  });
const joinOptions = z.object({
  nickname: z.string().trim().min(1).max(24),
  creatorToken: creatorProof.optional(),
});
const joinPasswordOption = z.object({ password: passwordOption });
const seatPayload = z.object({
  seat: z
    .int()
    .min(0)
    .max(MAX_SEATS - 1),
});
const actionPayload = z.object({
  handNumber: z.int().positive(),
  turn: z.int().positive(),
  action: z.discriminatedUnion('type', [
    z.object({ type: z.literal('check') }),
    z.object({ type: z.literal('fold') }),
    z.object({ type: z.literal('call') }),
    z.object({ type: z.literal('raise-to'), amount: z.int().positive() }),
  ]),
});
const preActionPayload = z.object({
  handNumber: z.int().positive(),
  street: z.enum(['preflop', 'flop', 'turn', 'river']),
  action: z.enum(['check-fold', 'call-any']).nullable(),
});
const showPayload = z.object({ handNumber: z.int().positive() });
const pausePayload = z.object({ paused: z.boolean() });
const kickPayload = seatPayload.extend({ seatedOrder: z.int().positive() });
const chatPayload = z.object({ text: z.string().trim().min(1).max(POKER_CHAT_MAX_LENGTH) });
const reactionPayload = z.object({ reaction: z.enum(POKER_REACTIONS) });

interface Member {
  nickname: string;
  isBot: boolean;
  connected: boolean;
  departed: boolean;
  seat: number | null;
  stack: number;
  seatedOrder: number | null;
  lastChatAt?: number;
  reconnect?: ReturnType<Room['allowReconnection']>;
}

export class PokerRoom extends Room {
  patchRate = null;
  maxMessagesPerSecond = 20;
  private settings!: PokerRoomSettings;
  private creatorToken: string | undefined;
  private listedMetadata!: PokerRoomMetadata;
  private passwordProof?: { salt: Buffer; hash: Buffer };
  private host: string | undefined;
  private seatingOrder = 0;
  private chatSequence = 0;
  private readonly chat: PokerChatMessage[] = [];
  private readonly members = new Map<string, Member>();
  private readonly handSeats = new Map<number, string>();
  private readonly pendingKicks = new Set<string>();
  private readonly preActions = new Map<string, PokerPreAction>();
  private readonly history: { entry: PokerHandHistoryEntry; participants: ReadonlySet<string> }[] =
    [];
  private handNames: PokerRoomView['handNames'] = [];
  private hand: HoldemHand | null = null;
  private handNumber = 0;
  private turn = 0;
  private paused = false;
  private tournament: Tournament | null = null;
  private animation: (Omit<PokerCardAnimation, 'elapsedMs'> & { startedAt: number }) | null = null;
  private chipMotionId = 0;
  private chipMotion: (Omit<PokerChipMotion, 'elapsedMs'> & { startedAt: number }) | null = null;
  private turnDeadline: number | null = null;
  private results: { startedAt: number; until: number } | null = null;
  private timer?: ReturnType<Room['clock']['setTimeout']>;

  async onCreate(options: unknown) {
    const parsed = roomOptions.safeParse(options);
    if (!parsed.success) throw new ServerError(400, parsed.error.issues[0]!.message);
    const { creatorToken, password, ...settings } = parsed.data;
    this.creatorToken = creatorToken;
    this.settings = settings;
    if (password !== undefined) {
      const salt = randomBytes(16);
      this.passwordProof = { salt, hash: await derivePassword(password, salt) };
    }
    this.listedMetadata = this.listingMetadata();
    await this.setMatchmaking({
      private: settings.inviteOnly,
      metadata: this.listedMetadata,
    });
    this.onMessage('get-view', (client) => this.sendView(client));
    this.onMessage('get-chat', (client) => client.send('chat-history', this.chat));
    this.onMessage('chat', (client, payload: unknown) => {
      const member = this.members.get(client.sessionId);
      if (!this.canChat(member)) return this.reject(client, 'Spectators cannot post in table chat');
      const parsed = chatPayload.safeParse(payload);
      if (!parsed.success) {
        return this.reject(
          client,
          `Enter a chat message of 1 to ${POKER_CHAT_MAX_LENGTH} characters`,
        );
      }
      if (!this.takeChatCooldown(client, member)) return;
      const message = {
        id: ++this.chatSequence,
        seatedOrder: member.seatedOrder,
        nickname: member.nickname,
        text: parsed.data.text,
      };
      this.chat.push(message);
      if (this.chat.length > POKER_CHAT_LIMIT) this.chat.shift();
      this.broadcast('chat-message', message);
    });
    this.onMessage('react', (client, payload: unknown) => {
      const member = this.members.get(client.sessionId);
      if (!this.canChat(member)) return this.reject(client, 'Spectators cannot post reactions');
      const parsed = reactionPayload.safeParse(payload);
      if (!parsed.success) return this.reject(client, 'Choose a valid reaction');
      if (!this.takeChatCooldown(client, member)) return;
      const reaction: PokerSeatReaction = {
        seat: member.seat,
        seatedOrder: member.seatedOrder,
        reaction: parsed.data.reaction,
      };
      this.broadcast('seat-reaction', reaction);
    });
    this.onMessage('sit', (client, payload: unknown) => {
      if (this.tournament) return this.reject(client, 'Tournament seats are locked');
      const seat = seatPayload.safeParse(payload);
      const member = this.members.get(client.sessionId);
      if (!seat.success || !member || member.seat !== null) {
        return this.reject(client, 'Choose an available seat');
      }
      if (this.seatTaken(seat.data.seat)) {
        return this.reject(client, 'That seat is taken');
      }
      member.seat = seat.data.seat;
      member.stack = this.settings.buyIn;
      member.seatedOrder = ++this.seatingOrder;
      this.appointHost();
      this.dealIfReady();
      this.publish();
    });
    this.onMessage('add-bot', (client, payload: unknown) => {
      if (this.host !== client.sessionId) {
        return this.reject(client, 'Only the host can add bots');
      }
      if (this.settings.blindLevelMinutes !== null) {
        return this.reject(client, 'Bots are only available in casual rooms');
      }
      if (this.hand && this.hand.street !== 'complete') {
        return this.reject(client, 'Wait until the hand finishes to add a bot');
      }
      const requested = seatPayload.safeParse(payload);
      if (!requested.success || this.seatTaken(requested.data.seat)) {
        return this.reject(client, 'Choose an available seat for the bot');
      }
      const { seat } = requested.data;
      const seatedOrder = ++this.seatingOrder;
      this.members.set(`bot:${seatedOrder}`, {
        nickname: `Bot ${seat + 1}`,
        isBot: true,
        connected: true,
        departed: false,
        seat,
        seatedOrder,
        stack: this.settings.buyIn,
      });
      this.dealIfReady();
      this.publish();
    });
    this.onMessage('start', (client) => {
      if (this.host !== client.sessionId || this.handNumber !== 0) {
        return this.reject(client, 'Only the host can start the first hand');
      }
      if (this.paused) return this.reject(client, 'Resume dealing before starting the hand');
      if (!this.dealIfReady(true)) {
        return this.reject(client, 'Two funded seats are needed, including at least one human');
      }
      this.publish();
    });
    this.onMessage('set-pause', (client, payload: unknown) => {
      if (this.host !== client.sessionId) {
        return this.reject(client, 'Only the host can pause or resume dealing');
      }
      const update = pausePayload.safeParse(payload);
      if (!update.success) return this.reject(client, 'Invalid pause setting');
      if (this.tournament?.result) return this.reject(client, 'The tournament is over');
      this.paused = update.data.paused;
      this.tournament?.setPaused(this.paused, performance.now());
      if (!this.paused) this.dealIfReady();
      this.publish();
    });
    this.onMessage('rebuy', (client) => {
      const member = this.members.get(client.sessionId);
      if (!this.canRebuy(member)) {
        return this.reject(
          client,
          'Rebuys are only available at zero chips between hands in this room',
        );
      }
      member.stack = this.settings.buyIn;
      this.dealIfReady();
      this.publish();
    });
    this.onMessage('kick', (client, payload: unknown) => {
      if (this.host !== client.sessionId) {
        return this.reject(client, 'Only the host can remove a player');
      }
      const requested = kickPayload.safeParse(payload);
      if (!requested.success) return this.reject(client, 'Choose a seated player to remove');
      const { seat, seatedOrder } = requested.data;
      const target = [...this.members].find(
        ([, p]) => p.seat === seat && p.seatedOrder === seatedOrder,
      );
      if (!target || target[0] === client.sessionId || target[1].departed) {
        return this.reject(client, 'That player cannot be removed');
      }
      const [id, member] = target;
      if (member.isBot && this.hand && this.hand.street !== 'complete') {
        return this.reject(client, 'Wait until the hand finishes to remove a bot');
      }
      if (this.hand && this.hand.street !== 'complete' && this.handSeats.get(seat) === id) {
        this.pendingKicks.add(id);
      } else {
        this.removePlayer(id);
        this.finishTournamentIfReady();
      }
      this.publish();
    });
    this.onMessage('act', (client, payload: unknown) => {
      const parsedAction = actionPayload.safeParse(payload);
      if (!parsedAction.success) return this.reject(client, 'Invalid action');
      const { handNumber, turn, action } = parsedAction.data;
      const seat = this.handSeat(client);
      if (seat === undefined || handNumber !== this.handNumber || turn !== this.turn) {
        return this.reject(client, 'That turn is no longer available');
      }
      if (this.animation) return this.reject(client, 'Wait for the cards before acting');
      let before: HoldemHand;
      try {
        before = this.apply(seat, action);
      } catch (error) {
        if (!(error instanceof RangeError)) throw error;
        return this.reject(client, error.message);
      }
      this.afterAction(before);
    });
    this.onMessage('set-pre-action', (client, payload: unknown) => {
      const request = preActionPayload.safeParse(payload);
      if (!request.success) return this.reject(client, 'Invalid pre-action');
      const { handNumber, street, action } = request.data;
      const hand = this.hand;
      if (handNumber !== this.handNumber || hand?.street !== street) {
        return this.reject(client, 'That betting round is no longer available');
      }
      const id = client.sessionId;
      const seat = this.handSeat(client);
      const player = hand.players.find((p) => p.seat === seat);
      if (this.animation || hand.actingSeat === seat || !player || player.folded || !player.stack) {
        return this.reject(client, 'Pre-actions are only available while waiting for your turn');
      }
      if (action === null) this.preActions.delete(id);
      else this.preActions.set(id, action);
      this.sendView(client);
    });
    this.onMessage('show-cards', (client, payload: unknown) => {
      const show = showPayload.safeParse(payload);
      const seat = this.handSeat(client);
      if (
        !show.success ||
        show.data.handNumber !== this.handNumber ||
        seat === undefined ||
        !this.hand ||
        !this.inResultsWindow()
      ) {
        return this.reject(client, 'The show-cards window is closed');
      }
      try {
        this.hand = showHoldemCards(this.hand, seat);
      } catch (error) {
        if (!(error instanceof RangeError)) throw error;
        return this.reject(client, error.message);
      }
      this.recordHistory();
      this.publish();
    });
  }

  async onAuth(_client: Client, options: unknown) {
    const proof = this.passwordProof;
    if (!proof) return true;
    const parsed = joinPasswordOption.safeParse(options);
    if (!parsed.success) throw new ServerError(ErrorCode.AUTH_FAILED, 'Invalid table password');
    const { password } = parsed.data;
    if (password === undefined) {
      throw new ServerError(ErrorCode.AUTH_FAILED, 'This table requires a password');
    }
    const hash = await derivePassword(password, proof.salt);
    if (!timingSafeEqual(hash, proof.hash)) {
      throw new ServerError(ErrorCode.AUTH_FAILED, 'Incorrect table password');
    }
    return true;
  }

  onJoin(client: Client, options: unknown) {
    const joined = joinOptions.safeParse(options);
    if (!joined.success) throw new ServerError(400, 'A nickname is required');
    if (this.creatorToken && joined.data.creatorToken === this.creatorToken) {
      this.host = client.sessionId;
      this.creatorToken = undefined;
    }
    this.members.set(client.sessionId, {
      nickname: joined.data.nickname,
      isBot: false,
      connected: true,
      departed: false,
      seat: null,
      stack: 0,
      seatedOrder: null,
    });
    this.publish();
  }

  onDrop(client: Client) {
    const member = this.members.get(client.sessionId);
    if (!member) return;
    member.connected = false;
    this.preActions.delete(client.sessionId);
    member.reconnect = this.allowReconnection(client, RECONNECT_SECONDS);
    this.publish();
  }

  onReconnect(client: Client) {
    const member = this.members.get(client.sessionId);
    if (!member) throw new Error('Reconnection has no reserved member');
    member.connected = true;
    member.reconnect = undefined;
    this.appointHost();
    this.dealIfReady();
    this.publish();
  }

  onLeave(client: Client) {
    const member = this.members.get(client.sessionId);
    if (!member) return;
    member.connected = false;
    member.departed = true;
    this.preActions.delete(client.sessionId);
    this.pendingKicks.delete(client.sessionId);
    this.releaseHost(client.sessionId);
    const ownsLiveHand = this.hand?.street !== 'complete' && this.handSeat(client) !== undefined;
    if (!ownsLiveHand) {
      this.members.delete(client.sessionId);
      this.finishTournamentIfReady();
    }
    if (
      ownsLiveHand &&
      this.hand &&
      this.hand.street !== 'complete' &&
      this.hand.actingSeat === member.seat &&
      !this.animation
    ) {
      this.expireTurn();
      return;
    }
    this.publish();
  }

  private appointHost() {
    if (this.host !== undefined || this.creatorToken !== undefined) return;
    let earliest = Infinity;
    for (const [id, member] of this.members) {
      if (
        !member.isBot &&
        member.connected &&
        member.seatedOrder !== null &&
        member.seatedOrder < earliest
      ) {
        earliest = member.seatedOrder;
        this.host = id;
      }
    }
  }

  private seatTaken(seat: number) {
    return [...this.members.values()].some((member) => member.seat === seat);
  }

  private releaseHost(id: string) {
    if (this.host !== id) return;
    this.host = undefined;
    this.appointHost();
  }

  private handSeat(client: Client): number | undefined {
    const seat = this.members.get(client.sessionId)?.seat;
    return seat != null && this.handSeats.get(seat) === client.sessionId ? seat : undefined;
  }

  private canRebuy(member: Member | undefined): member is Member {
    return (
      this.settings.rebuys &&
      this.hand?.street === 'complete' &&
      !!member &&
      member.seat !== null &&
      member.stack === 0
    );
  }

  private canChat(
    member: Member | undefined,
  ): member is Member & { seat: number; seatedOrder: number } {
    return (
      member?.seat != null &&
      member.seatedOrder != null &&
      member.connected &&
      (!this.tournament || member.stack > 0)
    );
  }

  private takeChatCooldown(client: Client, member: Member): boolean {
    const now = performance.now();
    if (member.lastChatAt !== undefined && now - member.lastChatAt < CHAT_COOLDOWN_MS) {
      this.reject(client, 'Wait a moment before posting again');
      return false;
    }
    member.lastChatAt = now;
    return true;
  }

  private removePlayer(id: string) {
    const member = this.members.get(id);
    this.members.delete(id);
    this.pendingKicks.delete(id);
    this.releaseHost(id);
    member?.reconnect?.reject(new Error('Removed by the host'));
    this.clients.get(id)?.leave(CloseCode.CONSENTED, 'Removed by the host');
  }

  private dealIfReady(hostStarting = false): boolean {
    if (this.animation || this.tournament?.result) return false;
    if (
      !hostStarting &&
      (!this.hand || this.hand.street !== 'complete' || this.inResultsWindow())
    ) {
      return false;
    }
    for (const member of this.members.values()) {
      if (member.isBot && this.canRebuy(member)) member.stack = this.settings.buyIn;
    }
    if (this.paused) return false;
    const entrants = this.fundedEntrants();
    const players = entrants.filter((p) => p.connected).sort((a, b) => a.seat - b.seat);
    if (players.length < 2 || !players.some((p) => !p.isBot)) return false;
    const previousButton = this.hand?.dealerSeat;
    const dealer =
      previousButton === undefined
        ? players[randomInt(players.length)]!
        : (players.find((p) => p.seat > previousButton) ?? players[0]!);
    const now = performance.now();
    const { blindLevelMinutes, limit } = this.settings;
    if (!this.tournament && blindLevelMinutes !== null) {
      const chipsInPlay = entrants.reduce((total, member) => total + member.stack, 0);
      // Fixed Limit doubles the big blind again for turn and river bets.
      const blindCap =
        limit === 'fixed-limit'
          ? Math.min(chipsInPlay, Math.floor(Number.MAX_SAFE_INTEGER / 2))
          : chipsInPlay;
      this.tournament = new Tournament(this.settings, blindLevelMinutes * 60_000, blindCap, now);
    }
    const { smallBlind, bigBlind } = this.tournament?.advanceBetweenHands(now) ?? this.settings;
    this.hand = holdemEngine.setup({
      players,
      dealerSeat: dealer.seat,
      smallBlind,
      bigBlind,
      limit,
      deck: shuffleForServer(createHoldemDeck()),
    });
    this.handSeats.clear();
    for (const { seat, id } of players) this.handSeats.set(seat, id);
    this.handNames = players.map(({ seat, nickname }) => ({ seat, nickname }));
    this.handNumber++;
    this.turn = 0;
    this.results = null;
    this.schedule(null);
    return true;
  }

  private fundedEntrants() {
    return [...this.members].flatMap(
      ([id, { seat, stack, nickname, connected, departed, isBot }]) =>
        !departed && seat !== null && stack > 0
          ? [{ id, seat, stack, nickname, connected, isBot }]
          : [],
    );
  }

  private finishTournamentIfReady() {
    if (!this.tournament || this.tournament.result || this.hand?.street !== 'complete') return;
    const entrants = this.fundedEntrants();
    if (entrants.length > 1) return;
    const last = entrants[0];
    this.tournament.finish(
      { winner: last ? { seat: last.seat, nickname: last.nickname } : null },
      performance.now(),
    );
  }

  private inResultsWindow(): boolean {
    return this.results !== null && performance.now() - this.results.startedAt < RESULTS_MS;
  }

  private apply(seat: number, action: HoldemAction) {
    const before = this.hand;
    if (!before) throw new RangeError('No hand is in progress');
    this.hand = holdemEngine.applyAction(before, seat, action);
    return before;
  }

  private applyTimeout() {
    if (!this.hand || this.hand.street === 'complete') return;
    const seat = this.hand.actingSeat;
    const canCheck = holdemEngine
      .legalActions(this.hand, seat)
      .some(({ type }) => type === 'check');
    this.apply(seat, { type: canCheck ? 'check' : 'fold' });
  }

  private actingMember() {
    if (!this.hand || this.hand.street === 'complete') return undefined;
    const id = this.handSeats.get(this.hand.actingSeat);
    const member = id === undefined ? undefined : this.members.get(id);
    if (!member) throw new Error('Acting seat is missing its owner');
    return member;
  }

  private actForBot() {
    const hand = this.hand;
    if (!hand || hand.street === 'complete' || !this.actingMember()?.isBot) {
      throw new Error('Bot timer has no acting bot');
    }
    const view = holdemEngine.view(hand, hand.actingSeat);
    const action = chooseBotAction(view, randomInt(100) / 100);
    this.afterAction(this.apply(hand.actingSeat, action));
  }

  private expireTurn() {
    const before = this.hand;
    if (!before || before.street === 'complete') return;
    this.applyTimeout();
    this.afterAction(before);
  }

  private afterAction(before: HoldemHand) {
    while (this.hand && this.hand.street !== 'complete') {
      if (this.actingMember()?.departed) this.applyTimeout();
      else if (this.hand.street !== before.street || !this.applyPreAction(this.hand.actingSeat)) {
        break;
      }
    }
    this.schedule(before);
    this.publish();
  }

  private applyPreAction(seat: number): boolean {
    const id = this.handSeats.get(seat);
    if (id === undefined || !this.hand) throw new Error('Pre-action is missing its acting player');
    const action = this.preActions.get(id);
    if (!action) return false;
    this.preActions.delete(id);
    const canCheck = holdemEngine
      .legalActions(this.hand, seat)
      .some(({ type }) => type === 'check');
    this.apply(seat, { type: canCheck ? 'check' : action === 'check-fold' ? 'fold' : 'call' });
    return true;
  }

  private recordChipMotion(before: HoldemHand | null, hand: HoldemHand) {
    const closedStreet =
      hand.street === 'complete' || (before !== null && before.street !== hand.street);
    const wagers: ChipAward[] = [];
    const collected: ChipAward[] = [];
    for (const { seat, committed } of hand.players) {
      const previous = before?.players.find((p) => p.seat === seat);
      const wager = committed - (previous?.committed ?? 0);
      if (wager > 0) wagers.push({ seat, amount: wager });
      if (closedStreet) {
        const refund =
          hand.street === 'complete'
            ? (hand.settlement.refunds.find((p) => p.seat === seat)?.amount ?? 0)
            : 0;
        const amount = (previous?.streetCommitted ?? 0) + wager - refund;
        if (amount > 0) collected.push({ seat, amount });
      }
    }
    if (wagers.length || collected.length) {
      this.chipMotion = {
        id: ++this.chipMotionId,
        startedAt: performance.now(),
        wagers,
        collected,
      };
    } else if (closedStreet) {
      this.chipMotion = null;
    }
  }

  private schedule(before: HoldemHand | null) {
    this.timer?.clear();
    this.timer = undefined;
    this.turnDeadline = null;
    const hand = this.hand;
    if (!hand) return;
    if (before?.street !== hand.street) this.preActions.clear();
    this.recordChipMotion(before, hand);
    if (hand.street === 'complete') {
      for (const { seat, stack } of hand.players) {
        const id = this.handSeats.get(seat);
        if (id === undefined) throw new Error('Settled seat is missing its owner');
        const member = this.members.get(id);
        if (member?.departed) this.members.delete(id);
        else if (member) member.stack = stack;
      }
      for (const id of this.pendingKicks) this.removePlayer(id);
      this.finishTournamentIfReady();
    } else {
      this.turn++;
    }

    const boardFrom = before?.board.length ?? 0;
    const newCards = hand.board.length - boardFrom;
    const dealMs = before === null ? DEAL_MS : 0;
    const boardMs = newCards > 3 ? RUNOUT_MS : newCards > 0 ? BOARD_MS : 0;
    const showdownMs = hand.street === 'complete' && hand.showdown.length ? SHOWDOWN_MS : 0;
    const duration = dealMs + boardMs + showdownMs;
    if (duration === 0) {
      this.startClock();
      return;
    }

    this.animation = { startedAt: performance.now(), dealMs, boardFrom, boardMs, showdownMs };
    this.timer = this.clock.setTimeout(() => {
      this.animation = null;
      if (this.actingMember()?.departed) {
        this.expireTurn();
        return;
      }
      this.startClock();
      this.publish();
    }, duration);
  }

  private startClock() {
    if (this.hand?.street === 'complete') {
      this.recordHistory();
      this.results = { startedAt: performance.now(), until: Date.now() + RESULTS_MS };
      this.timer = this.clock.setTimeout(() => {
        this.results = null;
        this.dealIfReady();
        this.publish();
      }, RESULTS_MS);
      return;
    }
    const delay = this.settings.turnSeconds * 1000;
    const bot = this.actingMember()?.isBot;
    const turnMs = bot ? Math.min(BOT_THINK_MS, delay) : delay;
    this.turnDeadline = Date.now() + turnMs;
    this.timer = this.clock.setTimeout(() => (bot ? this.actForBot() : this.expireTurn()), turnMs);
  }

  private recordHistory() {
    const hand = this.hand;
    if (hand?.street !== 'complete') throw new Error('Only completed hands can enter history');
    const entry: PokerHandHistoryEntry = {
      handNumber: this.handNumber,
      handNames: this.handNames,
      board: hand.board,
      settlement: hand.settlement,
      showdown: hand.showdown,
    };
    const latest = this.history[0];
    if (latest?.entry.handNumber === this.handNumber) {
      latest.entry = entry;
    } else {
      this.history.unshift({ entry, participants: new Set(this.handSeats.values()) });
      if (this.history.length > HAND_HISTORY_LIMIT) this.history.pop();
    }
  }

  private sendView(client: Client) {
    const member = this.members.get(client.sessionId);
    if (!member) return;
    const view = this.hand ? holdemEngine.view(this.hand, this.handSeat(client)) : null;
    const animation = this.animation;
    const chipMotion = this.chipMotion;
    const snapshot: PokerRoomView = {
      table: this.tournament ? { ...this.settings, ...this.tournament.blinds } : this.settings,
      isHost: this.host === client.sessionId,
      yourSeat: member.seat,
      canRebuy: this.canRebuy(member),
      canChat: this.canChat(member),
      seats: [...this.members].flatMap(([id, p]) => {
        if (p.seat === null || p.seatedOrder === null) return [];
        const handPlayer =
          view?.street !== 'complete' && this.handSeats.get(p.seat) === id
            ? view?.players.find((participant) => participant.seat === p.seat)
            : undefined;
        return [
          {
            seat: p.seat,
            nickname: p.nickname,
            isBot: p.isBot,
            connected: p.connected,
            stack: handPlayer?.stack ?? p.stack,
            seatedOrder: p.seatedOrder,
            kickPending: this.pendingKicks.has(id),
          },
        ];
      }),
      handNumber: this.handNumber,
      turn: this.turn,
      preAction: this.preActions.get(client.sessionId) ?? null,
      paused: this.paused,
      tournament: this.tournament?.view(performance.now()) ?? null,
      animation: animation && {
        elapsedMs: performance.now() - animation.startedAt,
        dealMs: animation.dealMs,
        boardFrom: animation.boardFrom,
        boardMs: animation.boardMs,
        showdownMs: animation.showdownMs,
      },
      chipMotion: chipMotion && {
        id: chipMotion.id,
        elapsedMs: performance.now() - chipMotion.startedAt,
        wagers: chipMotion.wagers,
        collected: chipMotion.collected,
      },
      turnDeadline: this.turnDeadline,
      resultsUntil: this.results?.until ?? null,
      resultsElapsedMs: this.results === null ? null : performance.now() - this.results.startedAt,
      hand: view && {
        ...view,
        legalActions: animation ? [] : view.legalActions,
        canShowCards: view.canShowCards && this.inResultsWindow(),
      },
      handNames: this.handNames,
      history: this.history.flatMap(({ entry, participants }) =>
        participants.has(client.sessionId) ? [entry] : [],
      ),
    };
    client.send('view', snapshot);
  }

  private publish() {
    for (const client of this.clients) this.sendView(client);
    const metadata = this.listingMetadata();
    if (JSON.stringify(metadata) !== JSON.stringify(this.listedMetadata)) {
      this.listedMetadata = metadata;
      this.setMetadata(metadata).catch((error: unknown) =>
        console.error('Could not update the room listing', error),
      );
    }
  }

  private listingMetadata(): PokerRoomMetadata {
    const { smallBlind, bigBlind } = this.tournament?.blinds ?? this.settings;
    return {
      name: this.settings.name,
      limit: this.settings.limit,
      buyIn: this.settings.buyIn,
      smallBlind,
      bigBlind,
      passwordRequired: this.passwordProof !== undefined,
      tournament: this.settings.blindLevelMinutes !== null,
      seated: [...this.members.values()].filter((member) => member.seat !== null).length,
      maxSeats: MAX_SEATS,
      started: this.handNumber > 0,
    };
  }

  private reject(client: Client, message: string) {
    client.send('room-error', { message });
  }
}
