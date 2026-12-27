import { assertDistinctCards, type Card } from './cards.js';
import { evaluateHoldemHand, type EvaluatedHand } from './evaluate.js';
import { settlePots, type PotSettlement } from './payouts.js';
import { clockwiseAfter, isSeat, MAX_SEATS } from './seats.js';

export type BettingLimit = 'no-limit' | 'pot-limit' | 'fixed-limit';
export type BettingStreet = 'preflop' | 'flop' | 'turn' | 'river';

export interface StartingSeat {
  readonly seat: number;
  readonly stack: number;
}

export interface HoldemSetup {
  readonly dealerSeat: number;
  readonly smallBlind: number;
  readonly bigBlind: number;
  readonly limit: BettingLimit;
  readonly players: readonly StartingSeat[];
  /** Full deck in deal order, supplied by the server. */
  readonly deck: readonly Card[];
}

export type HoldemAction =
  | { readonly type: 'fold' | 'check' | 'call' }
  | { readonly type: 'raise-to'; readonly amount: number };

export type HoldemLastAction = 'check' | 'call' | 'bet' | 'raise' | 'fold';

export type LegalHoldemAction =
  | { readonly type: 'fold' | 'check' }
  | { readonly type: 'call'; readonly amount: number }
  | { readonly type: 'raise-to'; readonly min: number; readonly max: number };

interface HandPlayer extends StartingSeat {
  readonly holeCards: readonly [Card, Card];
  readonly folded: boolean;
  readonly committed: number;
  readonly streetCommitted: number;
  readonly actedAt: number | null;
  /** This street's last voluntary action; folds and all-ins are read from folded/stack. */
  readonly lastAction: HoldemLastAction | null;
}

interface FixedLimitRound {
  readonly countedBet: number;
  readonly wagers: number;
  readonly capped: boolean;
}

interface BettingRound {
  readonly dealerSeat: number;
  readonly bigBlind: number;
  readonly limit: BettingLimit;
  readonly street: BettingStreet;
  readonly players: readonly HandPlayer[];
  readonly board: readonly Card[];
  readonly deck: readonly Card[];
  readonly currentBet: number;
  readonly minRaise: number;
  readonly shortBlinds: number;
  readonly fixedLimit: FixedLimitRound | null;
}

interface PlayingHand extends BettingRound {
  readonly actingSeat: number;
}

interface CompletedHand extends Omit<BettingRound, 'street'> {
  readonly street: 'complete';
  readonly settlement: PotSettlement;
  readonly showdown: readonly ShowdownHand[];
}

export interface ShowdownHand extends EvaluatedHand {
  readonly seat: number;
  readonly holeCards: readonly [Card, Card];
}

/** Server state, not a client payload. Use getHoldemView for client data. */
export type HoldemHand = PlayingHand | CompletedHand;

export function canShowHoldemCards(hand: HoldemHand, seat: number): boolean {
  return (
    hand.street === 'complete' &&
    hand.showdown.length > 0 &&
    hand.players.some((p) => p.seat === seat && !p.folded) &&
    !hand.showdown.some((p) => p.seat === seat)
  );
}

export function showHoldemCards(hand: HoldemHand, seat: number): HoldemHand {
  if (hand.street !== 'complete' || !canShowHoldemCards(hand, seat)) {
    throw new RangeError('This seat cannot show a hand');
  }
  const player = hand.players.find((p) => p.seat === seat)!;
  return { ...hand, showdown: [...hand.showdown, rankForShowdown(player, hand.board)] };
}

export function startHoldemHand(setup: HoldemSetup): HoldemHand {
  validateSetup(setup);
  const { dealerSeat, smallBlind, bigBlind, limit, deck } = setup;
  const order = clockwiseAfter(setup.players, dealerSeat);
  const headsUp = order.length === 2;
  const small = order[headsUp ? 1 : 0]!;
  const big = order[headsUp ? 0 : 1]!;
  const players = order.map((player, i): HandPlayer => {
    const blind = player === small ? smallBlind : player === big ? bigBlind : 0;
    const posted = Math.min(blind, player.stack);
    return {
      seat: player.seat,
      stack: player.stack - posted,
      holeCards: [deck[i]!, deck[i + order.length]!],
      folded: false,
      committed: posted,
      streetCommitted: posted,
      actedAt: null,
      lastAction: null,
    };
  });
  return advance(
    {
      dealerSeat,
      bigBlind,
      limit,
      street: 'preflop',
      players,
      board: [],
      deck: deck.slice(order.length * 2),
      currentBet: bigBlind,
      minRaise: bigBlind,
      shortBlinds:
        smallBlind - Math.min(smallBlind, small.stack) + (bigBlind - Math.min(bigBlind, big.stack)),
      fixedLimit:
        limit === 'fixed-limit' ? { countedBet: bigBlind, wagers: 1, capped: false } : null,
    },
    big.seat,
  );
}

export function legalHoldemActions(hand: HoldemHand, seat: number): readonly LegalHoldemAction[] {
  if (hand.street === 'complete' || hand.actingSeat !== seat) return [];
  const player = hand.players.find((p) => p.seat === seat)!;
  const toCall = hand.currentBet - player.streetCommitted;
  const actions: LegalHoldemAction[] =
    toCall === 0
      ? [{ type: 'check' }]
      : [{ type: 'fold' }, { type: 'call', amount: Math.min(toCall, player.stack) }];

  const reopen = hand.fixedLimit ? Math.ceil(hand.minRaise / 2) : hand.minRaise;
  const actedSinceRaise = player.actedAt !== null && hand.currentBet - player.actedAt < reopen;
  const hasOpponent = hand.players.some((p) => p.seat !== seat && !p.folded && p.stack > 0);
  if (actedSinceRaise || !hasOpponent || player.stack <= toCall) return actions;

  if (hand.fixedLimit) {
    if (!hand.fixedLimit.capped) {
      // Below half a wager, a player with raising rights can complete to the fixed size.
      const increment = hand.minRaise - (hand.currentBet - hand.fixedLimit.countedBet);
      const target = hand.currentBet + Math.min(increment, player.stack - toCall);
      actions.push({ type: 'raise-to', min: target, max: target });
    }
    return actions;
  }

  const allIn = player.streetCommitted + player.stack;
  const pot = hand.players.reduce((total, p) => total + p.committed, 0);
  const maxIncrease =
    hand.limit === 'pot-limit'
      ? Math.min(
          player.stack - toCall,
          pot + toCall + (hand.street === 'preflop' ? hand.shortBlinds : 0),
        )
      : player.stack - toCall;
  const max = hand.currentBet + maxIncrease;
  if (maxIncrease >= hand.minRaise) {
    actions.push({ type: 'raise-to', min: hand.currentBet + hand.minRaise, max });
  } else if (max > hand.currentBet && max === allIn) {
    actions.push({ type: 'raise-to', min: allIn, max: allIn });
  }
  return actions;
}

export function applyHoldemAction(
  hand: HoldemHand,
  seat: number,
  action: HoldemAction,
): HoldemHand {
  if (hand.street === 'complete') throw new RangeError('The hand is already complete');
  if (seat !== hand.actingSeat) throw new RangeError('Action submitted out of turn');
  const legal = legalHoldemActions(hand, seat).find((option) => option.type === action.type);
  if (!legal) throw new RangeError('This action is not legal');
  if (
    action.type === 'raise-to' &&
    (legal.type !== 'raise-to' ||
      !Number.isSafeInteger(action.amount) ||
      action.amount < legal.min ||
      action.amount > legal.max)
  ) {
    throw new RangeError('Raise is outside the legal range');
  }

  const currentBet = action.type === 'raise-to' ? action.amount : hand.currentBet;
  const players = hand.players.map((player): HandPlayer => {
    if (player.seat !== seat) return player;
    const amount =
      action.type === 'raise-to'
        ? action.amount - player.streetCommitted
        : legal.type === 'call'
          ? legal.amount
          : 0;
    return {
      ...player,
      stack: player.stack - amount,
      committed: player.committed + amount,
      streetCommitted: player.streetCommitted + amount,
      folded: action.type === 'fold',
      actedAt: currentBet,
      lastAction:
        action.type === 'raise-to' ? (hand.currentBet === 0 ? 'bet' : 'raise') : action.type,
    };
  });
  const minRaise = hand.fixedLimit
    ? hand.minRaise
    : Math.max(hand.minRaise, currentBet - hand.currentBet);
  const fixedLimit = countFixedWager(hand, currentBet);
  return advance({ ...hand, players, currentBet, minRaise, fixedLimit }, seat);
}

function countFixedWager(round: BettingRound, target: number): FixedLimitRound | null {
  const fixed = round.fixedLimit;
  if (!fixed || target - fixed.countedBet < Math.ceil(round.minRaise / 2)) return fixed;
  const wagers = fixed.wagers + 1;
  const ableBeforeBet = round.players.filter((p) => !p.folded && p.stack > 0).length;
  return {
    countedBet: target,
    wagers,
    capped: fixed.capped || (wagers >= 4 && ableBeforeBet > 2),
  };
}

function advance(initial: BettingRound, afterSeat: number): HoldemHand {
  let round = initial;
  const live = round.players.filter((p) => !p.folded);
  if (live.length === 1) return finish(round);

  const able = live.filter((p) => p.stack > 0);
  if (able.length <= 1) {
    const facing = Math.max(...live.map((p) => p.streetCommitted));
    const last = able[0];
    if (last && last.streetCommitted < facing) {
      return { ...round, currentBet: facing, actingSeat: last.seat };
    }
    while (round.street !== 'river') round = nextStreet(round);
    return finish(round);
  }

  const pending = able.filter((p) => p.actedAt === null || p.streetCommitted < round.currentBet);
  if (pending.length > 0) {
    return { ...round, actingSeat: clockwiseAfter(pending, afterSeat)[0]!.seat };
  }
  if (round.street === 'river') return finish(round);
  round = nextStreet(round);
  return { ...round, actingSeat: clockwiseAfter(able, round.dealerSeat)[0]!.seat };
}

function nextStreet(round: BettingRound): BettingRound {
  const count = round.street === 'preflop' ? 3 : 1;
  const street = round.street === 'preflop' ? 'flop' : round.street === 'flop' ? 'turn' : 'river';
  return {
    ...round,
    street,
    board: [...round.board, ...round.deck.slice(1, count + 1)],
    deck: round.deck.slice(count + 1),
    players: round.players.map((p) => ({
      ...p,
      streetCommitted: 0,
      actedAt: null,
      lastAction: p.folded ? p.lastAction : null,
    })),
    currentBet: 0,
    minRaise: round.fixedLimit && street !== 'flop' ? 2 * round.bigBlind : round.bigBlind,
    fixedLimit: round.fixedLimit ? { countedBet: 0, wagers: 0, capped: false } : null,
  };
}

function finish(round: BettingRound): CompletedHand {
  const settlement = settlePots({
    dealerSeat: round.dealerSeat,
    board: round.board,
    seats: round.players,
  });
  const awards = settlement.pots.flatMap((pot) => pot.awards);
  const credits = new Map<number, number>();
  for (const { seat, amount } of [...settlement.refunds, ...awards]) {
    credits.set(seat, (credits.get(seat) ?? 0) + amount);
  }
  const live = round.players.filter((p) => !p.folded);
  const winners = new Set(awards.map(({ seat }) => seat));
  const revealAll = live.some((p) => p.stack === 0);
  const showdown =
    live.length < 2
      ? []
      : live
          .filter((p) => revealAll || winners.has(p.seat))
          .map((p) => rankForShowdown(p, round.board));
  return {
    ...round,
    street: 'complete',
    players: round.players.map((p) => ({ ...p, stack: p.stack + (credits.get(p.seat) ?? 0) })),
    settlement,
    showdown,
  };
}

function rankForShowdown(player: HandPlayer, board: readonly Card[]): ShowdownHand {
  return {
    seat: player.seat,
    holeCards: player.holeCards,
    ...evaluateHoldemHand([...board, ...player.holeCards]),
  };
}

function validateSetup({ dealerSeat, smallBlind, bigBlind, players, deck, limit }: HoldemSetup) {
  const positiveChips = (amount: number) => Number.isSafeInteger(amount) && amount > 0;
  if (!positiveChips(smallBlind) || !positiveChips(bigBlind) || smallBlind > bigBlind) {
    throw new RangeError(
      'Blinds must be positive chip amounts and the small blind cannot exceed the big blind',
    );
  }
  if (limit !== 'no-limit' && limit !== 'pot-limit' && limit !== 'fixed-limit')
    throw new RangeError('Unsupported betting limit');
  if (limit === 'fixed-limit' && !Number.isSafeInteger(2 * bigBlind)) {
    throw new RangeError('Fixed-Limit big bet exceeds safe chip range');
  }
  if (players.length < 2 || players.length > MAX_SEATS)
    throw new RangeError('A hand requires two to eight players');
  const seats = new Set<number>();
  let total = 0;
  for (const { seat, stack } of players) {
    if (!isSeat(seat) || seats.has(seat)) throw new RangeError('Invalid or duplicate seat');
    if (!positiveChips(stack))
      throw new RangeError('Starting stacks must be positive chip amounts');
    seats.add(seat);
    total += stack;
    if (!Number.isSafeInteger(total))
      throw new RangeError('Total starting chips exceed safe range');
  }
  if (!seats.has(dealerSeat)) throw new RangeError('The dealer must be seated in the hand');
  if (deck.length !== 52) throw new RangeError('A hand requires a full 52-card deck');
  assertDistinctCards(deck);
}
