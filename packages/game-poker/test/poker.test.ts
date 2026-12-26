import { describe, expect, it } from 'vitest';
import {
  compareHands,
  evaluateHoldemHand,
  settlePots,
  type Card,
  type PotSeat,
} from '../src/index.js';

type CardCode = `${Card['rank']}${Card['suit']}`;
const card = (code: CardCode): Card => ({
  rank: code[0] as Card['rank'],
  suit: code[1] as Card['suit'],
});
const cards = (...codes: CardCode[]) => codes.map(card);
const hand = (...codes: CardCode[]) => evaluateHoldemHand(cards(...codes));
const hole = (first: CardCode, second: CardCode) => [card(first), card(second)] as const;

describe("Hold'em hand evaluation", () => {
  it('ranks all nine categories from weakest to strongest', () => {
    const ranked = [
      hand('Ac', 'Kd', '9h', '7s', '3c'),
      hand('Ac', 'Ad', '9h', '7s', '3c'),
      hand('Ac', 'Ad', '9h', '9s', '3c'),
      hand('Ac', 'Ad', 'Ah', '7s', '3c'),
      hand('9c', '8d', '7h', '6s', '5c'),
      hand('Ac', 'Kc', '9c', '7c', '3c'),
      hand('Ac', 'Ad', 'Ah', '7s', '7c'),
      hand('Ac', 'Ad', 'Ah', 'As', '3c'),
      hand('9c', '8c', '7c', '6c', '5c'),
    ];
    expect(ranked.map(({ category }) => category)).toEqual([
      'high-card',
      'one-pair',
      'two-pair',
      'three-of-a-kind',
      'straight',
      'flush',
      'full-house',
      'four-of-a-kind',
      'straight-flush',
    ]);
    for (let i = 1; i < ranked.length; i++) {
      expect(compareHands(ranked[i]!, ranked[i - 1]!)).toBeGreaterThan(0);
    }
  });

  it('uses the higher trips in a full house and returns the actual best five cards', () => {
    const result = hand('2c', 'Kd', 'Kh', 'Ac', 'Ad', 'Ks', 'Ah');
    expect(result).toMatchObject({ category: 'full-house', tiebreak: [14, 13] });
    expect(result.bestFive).toHaveLength(5);
    expect(result.bestFive.map(({ rank }) => rank).sort()).toEqual(['A', 'A', 'A', 'K', 'K']);
  });

  it('treats the ace as low in a wheel but prefers a higher straight when available', () => {
    const wheel = hand('As', '2s', '3s', '4s', '5s', 'Ad', 'Kh');
    const sixHigh = hand('As', '2s', '3s', '4s', '5s', '6s', 'Kh');
    expect(wheel).toMatchObject({ category: 'straight-flush', tiebreak: [5] });
    expect(sixHigh).toMatchObject({ category: 'straight-flush', tiebreak: [6] });
    expect(sixHigh.bestFive).not.toContainEqual(card('As'));
    expect(compareHands(wheel, sixHigh)).toBeLessThan(0);
  });

  it('uses the last kicker to break a pair tie but does not rank suits', () => {
    const better = hand('Ac', 'Ad', 'Kh', 'Qs', '9c', '4s', '2d');
    const worse = hand('Ah', 'As', 'Kc', 'Qd', '8c', '4d', '2h');
    const equal = hand('Ah', 'As', 'Kc', 'Qd', '9s', '4d', '2h');
    expect(compareHands(better, worse)).toBeGreaterThan(0);
    expect(compareHands(better, equal)).toBe(0);
  });

  it('rejects duplicate cards or an incomplete hand', () => {
    expect(() => hand('As', 'As', '3s', '4s', '5s')).toThrow('Duplicate card');
    expect(() => hand('As', '2s', '3s', '4s')).toThrow('five to seven');
  });
});

describe("Texas Hold'em pot settlement", () => {
  const board = cards('2c', '3d', '7h', '8s', '9c');
  const royalBoard = cards('As', 'Ks', 'Qs', 'Js', 'Ts');

  it('settles successive all-ins without awarding chips to folds or short stacks above their cap', () => {
    const result = settlePots({
      dealerSeat: 7,
      board,
      seats: [
        { seat: 4, committed: 120, folded: false, holeCards: hole('Qc', 'Qd') },
        { seat: 7, committed: 100, folded: true },
        { seat: 0, committed: 30, folded: false, holeCards: hole('Ac', 'Ad') },
        { seat: 2, committed: 70, folded: false, holeCards: hole('Kc', 'Kd') },
        { seat: 5, committed: 100, folded: false, holeCards: hole('Jc', 'Jd') },
      ],
    });
    expect(result).toEqual({
      pots: [
        { amount: 150, eligibleSeats: [0, 2, 4, 5], awards: [{ seat: 0, amount: 150 }] },
        { amount: 160, eligibleSeats: [2, 4, 5], awards: [{ seat: 2, amount: 160 }] },
        { amount: 90, eligibleSeats: [4, 5], awards: [{ seat: 4, amount: 90 }] },
      ],
      refunds: [{ seat: 4, amount: 20 }],
    });
  });

  it('awards odd chips clockwise from the button when three players tie on the board', () => {
    const result = settlePots({
      dealerSeat: 6,
      board: royalBoard,
      seats: [
        { seat: 4, committed: 10, folded: false, holeCards: hole('Ac', 'Kd') },
        { seat: 3, committed: 2, folded: true },
        { seat: 0, committed: 10, folded: false, holeCards: hole('Ah', 'Kc') },
        { seat: 7, committed: 10, folded: false, holeCards: hole('Ad', 'Kh') },
      ],
    });
    expect(result.pots).toEqual([
      {
        amount: 32,
        eligibleSeats: [7, 0, 4],
        awards: [
          { seat: 7, amount: 11 },
          { seat: 0, amount: 11 },
          { seat: 4, amount: 10 },
        ],
      },
    ]);
  });

  it('does not create extra odd chips by treating folded commitments as separate pots', () => {
    const result = settlePots({
      dealerSeat: 7,
      board: royalBoard,
      seats: [
        { seat: 0, committed: 10, folded: false, holeCards: hole('Ac', 'Kd') },
        { seat: 4, committed: 10, folded: false, holeCards: hole('Ah', 'Kc') },
        { seat: 1, committed: 1, folded: true },
        { seat: 2, committed: 2, folded: true },
        { seat: 3, committed: 3, folded: true },
      ],
    });
    expect(result.pots).toEqual([
      {
        amount: 26,
        eligibleSeats: [0, 4],
        awards: [
          { seat: 0, amount: 13 },
          { seat: 4, amount: 13 },
        ],
      },
    ]);
  });

  it('pays an uncontested pot before the flop without needing hole cards', () => {
    expect(
      settlePots({
        dealerSeat: 0,
        board: [],
        seats: [
          { seat: 1, committed: 50, folded: true },
          { seat: 0, committed: 100, folded: false },
        ],
      }),
    ).toEqual({
      pots: [{ amount: 100, eligibleSeats: [0], awards: [{ seat: 0, amount: 100 }] }],
      refunds: [{ seat: 0, amount: 50 }],
    });
  });

  it('rejects missing showdown cards and cards duplicated across players', () => {
    const seats: PotSeat[] = [
      { seat: 0, committed: 50, folded: false, holeCards: hole('Ac', 'Ad') },
      { seat: 1, committed: 50, folded: false },
    ];
    expect(() => settlePots({ dealerSeat: 0, board, seats })).toThrow('hole cards');
    expect(() => settlePots({ dealerSeat: 0, board: board.slice(0, 3), seats })).toThrow(
      'five-card board',
    );
    seats[1] = { seat: 1, committed: 50, folded: false, holeCards: hole('Ac', 'Kd') };
    expect(() => settlePots({ dealerSeat: 0, board, seats })).toThrow('Duplicate card');
  });

  it('rejects invalid chip totals and matched layers without eligible players', () => {
    const seats = [
      { seat: 0, committed: 50, folded: true },
      { seat: 1, committed: 50, folded: true },
      { seat: 2, committed: 30, folded: false },
    ];
    expect(() => settlePots({ dealerSeat: 0, board, seats })).toThrow('no eligible players');
    expect(() =>
      settlePots({
        dealerSeat: 0,
        board,
        seats: [...seats, { seat: 3, committed: Number.MAX_SAFE_INTEGER, folded: true }],
      }),
    ).toThrow('safe range');
  });
});
