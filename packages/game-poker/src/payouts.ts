import { assertDistinctCards, type Card } from './cards.js';
import { compareHands, evaluateHoldemHand, type HandRank } from './evaluate.js';
import { clockwiseAfter, isSeat } from './seats.js';

export interface PotSeat {
  readonly seat: number;
  readonly committed: number;
  readonly folded: boolean;
  readonly holeCards?: readonly [Card, Card];
}

export interface SettlementInput {
  readonly dealerSeat: number;
  readonly board: readonly Card[];
  readonly seats: readonly PotSeat[];
}

export interface ChipAward {
  readonly seat: number;
  readonly amount: number;
}

export interface SettledPot {
  readonly amount: number;
  readonly eligibleSeats: readonly number[];
  readonly awards: readonly ChipAward[];
}

export interface PotSettlement {
  readonly pots: readonly SettledPot[];
  readonly refunds: readonly ChipAward[];
}

/** Settles final commitments for seats numbered 0-7 clockwise, including folded seats. */
export function settlePots({ dealerSeat, board, seats }: SettlementInput): PotSettlement {
  validateSettlement(dealerSeat, board, seats);
  const ordered = clockwiseAfter(seats, dealerSeat);
  const levels = [...new Set(ordered.map(({ committed }) => committed))]
    .filter((amount) => amount > 0)
    .sort((a, b) => a - b);

  const pots: { amount: number; eligible: PotSeat[] }[] = [];
  const refunds: ChipAward[] = [];
  let previous = 0;
  for (const level of levels) {
    const contributors = ordered.filter(({ committed }) => committed >= level);
    const amount = (level - previous) * contributors.length;
    previous = level;

    if (contributors.length === 1) {
      refunds.push({ seat: contributors[0]!.seat, amount });
      continue;
    }

    const eligible = contributors.filter(({ folded }) => !folded);
    if (eligible.length === 0) throw new RangeError('A matched pot has no eligible players');

    // Eligibility can only shrink at higher levels. Folded chips add to a pot without splitting it.
    const last = pots.at(-1);
    if (last && last.eligible.length === eligible.length) last.amount += amount;
    else pots.push({ amount, eligible });
  }

  const ranks = new Map<number, HandRank>();
  const rankFor = (player: PotSeat): HandRank => {
    const cached = ranks.get(player.seat);
    if (cached) return cached;
    if (board.length !== 5) throw new RangeError('A contested pot requires a five-card board');
    if (!player.holeCards)
      throw new RangeError("A contested pot requires each player's hole cards");
    const rank = evaluateHoldemHand([...board, ...player.holeCards]);
    ranks.set(player.seat, rank);
    return rank;
  };

  return {
    pots: pots.map(({ amount, eligible }) => {
      const winners = eligible.length === 1 ? eligible : winningSeats(eligible, rankFor);
      const share = Math.floor(amount / winners.length);
      const remainder = amount % winners.length;
      return {
        amount,
        eligibleSeats: eligible.map(({ seat }) => seat),
        awards: winners.map(({ seat }, i) => ({ seat, amount: share + (i < remainder ? 1 : 0) })),
      };
    }),
    refunds,
  };
}

function winningSeats(eligible: readonly PotSeat[], rankFor: (player: PotSeat) => HandRank) {
  let best: HandRank | undefined;
  let winners: PotSeat[] = [];
  for (const player of eligible) {
    const rank = rankFor(player);
    const comparison = best ? compareHands(rank, best) : 1;
    if (comparison > 0) {
      best = rank;
      winners = [player];
    } else if (comparison === 0) {
      winners.push(player);
    }
  }
  return winners;
}

function validateSettlement(dealerSeat: number, board: readonly Card[], seats: readonly PotSeat[]) {
  if (!isSeat(dealerSeat)) throw new RangeError('Invalid dealer seat');
  if (board.length !== 0 && (board.length < 3 || board.length > 5)) {
    throw new RangeError('The board must be empty or have three to five cards');
  }

  const cards = [...board];
  const seenSeats = new Set<number>();
  let total = 0;
  for (const { seat, committed, holeCards } of seats) {
    if (!isSeat(seat) || seenSeats.has(seat)) throw new RangeError('Invalid or duplicate seat');
    seenSeats.add(seat);
    if (!Number.isSafeInteger(committed) || committed < 0) {
      throw new RangeError('Chip commitments must be non-negative safe integers');
    }
    total += committed;
    if (!Number.isSafeInteger(total))
      throw new RangeError('Total chip commitments exceed safe range');
    if (holeCards) {
      if (holeCards.length !== 2) throw new RangeError('Each player must have two hole cards');
      cards.push(...holeCards);
    }
  }
  assertDistinctCards(cards);
}
