import { describe, expect, it } from 'vitest';
import {
  applyHoldemAction,
  createHoldemDeck,
  getHoldemView,
  legalHoldemActions,
  showHoldemCards,
  startHoldemHand,
  type Card,
  type HoldemAction,
  type HoldemHand,
  type HoldemSetup,
} from '../src/index.js';

function start(stacks: readonly number[], overrides: Partial<HoldemSetup> = {}): HoldemHand {
  return startHoldemHand({
    dealerSeat: 0,
    smallBlind: 5,
    bigBlind: 10,
    limit: 'no-limit',
    players: stacks.map((stack, seat) => ({ seat, stack })),
    deck: createHoldemDeck(),
    ...overrides,
  });
}

function play(hand: HoldemHand, ...actions: readonly [number, HoldemAction][]): HoldemHand {
  return actions.reduce((state, [seat, action]) => applyHoldemAction(state, seat, action), hand);
}

const check = { type: 'check' } as const;
const call = { type: 'call' } as const;
const fold = { type: 'fold' } as const;
const raise = (amount: number): HoldemAction => ({ type: 'raise-to', amount });

function threePlayerDeck(): Card[] {
  const prefix: Card[] = [
    { rank: 'A', suit: 's' },
    { rank: 'K', suit: 's' },
    { rank: 'Q', suit: 's' },
    { rank: 'A', suit: 'h' },
    { rank: 'K', suit: 'h' },
    { rank: 'Q', suit: 'h' },
    { rank: '4', suit: 'c' },
    { rank: '2', suit: 'c' },
    { rank: '3', suit: 'd' },
    { rank: '7', suit: 'h' },
    { rank: '4', suit: 'd' },
    { rank: '8', suit: 's' },
    { rank: '4', suit: 'h' },
    { rank: '9', suit: 'c' },
  ];
  return [
    ...prefix,
    ...createHoldemDeck().filter(
      (card) => !prefix.some((used) => used.rank === card.rank && used.suit === card.suit),
    ),
  ];
}

describe("Hold'em hand flow", () => {
  it('posts heads-up blinds, gives the big blind its option, and burns before each street', () => {
    const deck = createHoldemDeck();
    const initial = start([], {
      dealerSeat: 7,
      players: [
        { seat: 7, stack: 100 },
        { seat: 2, stack: 100 },
      ],
      deck,
    });
    expect(getHoldemView(initial, 7)).toMatchObject({
      actingSeat: 7,
      street: 'preflop',
      pot: 15,
      players: [
        { seat: 2, stack: 90, streetCommitted: 10 },
        { seat: 7, stack: 95, streetCommitted: 5 },
      ],
      yourCards: [deck[1], deck[3]],
      legalActions: expect.arrayContaining([{ type: 'call', amount: 5 }]),
    });
    const called = play(initial, [7, call]);
    expect(legalHoldemActions(called, 2)).toContainEqual(check);
    const flop = play(called, [2, check]);
    expect(getHoldemView(flop)).toMatchObject({
      actingSeat: 2,
      street: 'flop',
      board: deck.slice(5, 8),
      pot: 20,
    });
    const final = play(
      flop,
      [2, check],
      [7, check],
      [2, check],
      [7, check],
      [2, check],
      [7, check],
    );
    const result = getHoldemView(final);
    expect(result).toMatchObject({
      street: 'complete',
      actingSeat: null,
      board: [deck[5], deck[6], deck[7], deck[9], deck[11]],
      pot: 0,
      settlement: { pots: [{ amount: 20 }] },
    });
    expect(result.players.reduce((total, { stack }) => total + stack, 0)).toBe(200);
  });

  it('starts left of the big blind and rejects out-of-turn and undersized raises without mutating state', () => {
    const initial = start([100, 100, 100, 100]);
    expect(getHoldemView(initial).actingSeat).toBe(3);
    expect(() => applyHoldemAction(initial, 2, call)).toThrow('out of turn');
    expect(() => applyHoldemAction(initial, 3, raise(19))).toThrow('legal range');
    expect(() => applyHoldemAction(initial, 3, raise(20.5))).toThrow('legal range');
    const raised = play(initial, [3, raise(35)]);
    expect(legalHoldemActions(raised, 0)).toContainEqual({ type: 'raise-to', min: 60, max: 100 });
    const folded = play(raised, [0, fold], [1, fold], [2, fold]);
    expect(getHoldemView(folded)).toMatchObject({
      street: 'complete',
      board: [],
      settlement: {
        pots: [{ amount: 25, awards: [{ seat: 3, amount: 25 }] }],
        refunds: [{ seat: 3, amount: 25 }],
      },
    });
    expect(getHoldemView(initial)).toMatchObject({ actingSeat: 3, pot: 15 });
  });

  it('does not reopen action for a single short all-in, but does for multiple totaling a full raise', () => {
    const exercise = (smallBlindStack: number) =>
      play(
        start([25, smallBlindStack, 100, 100, 100]),
        [3, raise(20)],
        [4, call],
        [0, raise(25)],
        [1, smallBlindStack === 30 ? raise(30) : call],
        [2, call],
      );
    const single = exercise(100);
    expect(legalHoldemActions(single, 3)).toEqual([fold, { type: 'call', amount: 5 }]);
    expect(() => applyHoldemAction(single, 3, raise(35))).toThrow('not legal');
    const cumulative = exercise(30);
    expect(legalHoldemActions(cumulative, 3)).toContainEqual({
      type: 'raise-to',
      min: 40,
      max: 100,
    });
  });

  it('only asks the last player with chips to match the actual short big blind', () => {
    const hand = start([100, 7]);
    expect(legalHoldemActions(hand, 0)).toEqual([fold, { type: 'call', amount: 2 }]);
    const done = getHoldemView(play(hand, [0, call]));
    expect(done.street).toBe('complete');
    expect(done.board).toHaveLength(5);
    expect(done.settlement?.pots).toMatchObject([{ amount: 14 }]);
  });

  it('runs the board after multiple all-ins and credits side pots and refunds to stacks', () => {
    const deck = threePlayerDeck();
    const hand = play(start([100, 30, 70], { deck }), [0, raise(100)], [1, call], [2, call]);
    const view = getHoldemView(hand);
    expect(view).toMatchObject({
      street: 'complete',
      players: [
        { seat: 1, stack: 90 },
        { seat: 2, stack: 80 },
        { seat: 0, stack: 30 },
      ],
      settlement: {
        pots: [
          { amount: 90, awards: [{ seat: 1, amount: 90 }] },
          { amount: 80, awards: [{ seat: 2, amount: 80 }] },
        ],
        refunds: [{ seat: 0, amount: 30 }],
      },
    });
    expect(() => applyHoldemAction(hand, 0, call)).toThrow('already complete');
  });

  describe('Showdown visibility', () => {
    it('reveals winners and lets live losers show without leaking folded cards or changing payouts', () => {
      const deck = threePlayerDeck();
      const hand = play(
        start([100, 100, 100], { deck }),
        [0, fold],
        [1, call],
        [2, check],
        [1, check],
        [2, check],
        [1, check],
        [2, check],
        [1, check],
        [2, check],
      );
      const spectator = getHoldemView(hand);
      expect(spectator.showdown).toMatchObject([{ seat: 1, holeCards: [deck[0], deck[3]] }]);
      expect(spectator.showdown[0]?.bestFive).toHaveLength(5);
      expect(getHoldemView(hand, 2).canShowCards).toBe(true);
      expect(getHoldemView(hand, 0).canShowCards).toBe(false);
      expect(() => showHoldemCards(hand, 0)).toThrow('cannot show');

      const shown = showHoldemCards(hand, 2);
      expect(getHoldemView(shown).showdown).toMatchObject([
        { seat: 1 },
        { seat: 2, holeCards: [deck[1], deck[4]] },
      ]);
      expect(getHoldemView(shown).settlement).toBe(spectator.settlement);
      expect(() => showHoldemCards(shown, 2)).toThrow('cannot show');
      expect(getHoldemView(hand).showdown).toHaveLength(1);
    });

    it('reveals all live cards only when an all-in showdown is complete, never folded cards', () => {
      const deck = threePlayerDeck();
      const raised = play(start([100, 30, 100], { deck }), [0, fold], [1, raise(30)]);
      expect(getHoldemView(raised).showdown).toEqual([]);
      const complete = play(raised, [2, call]);
      expect(getHoldemView(complete).showdown).toMatchObject([
        { seat: 1, holeCards: [deck[0], deck[3]] },
        { seat: 2, holeCards: [deck[1], deck[4]] },
      ]);
      const uncontested = play(raised, [2, fold]);
      expect(getHoldemView(uncontested).showdown).toEqual([]);
      expect(() => showHoldemCards(uncontested, 1)).toThrow('cannot show');
    });
  });

  it("exposes only the viewer's cards and gives spectators no private state or legal actions", () => {
    const deck = createHoldemDeck();
    const hand = start([100, 100, 100], { deck });
    const viewer = getHoldemView(hand, 0);
    expect(viewer.yourCards).toEqual([deck[2], deck[5]]);
    expect(viewer.legalActions).not.toHaveLength(0);
    expect(viewer).not.toHaveProperty('deck');
    expect(viewer.players).toEqual([
      { seat: 1, stack: 95, folded: false, streetCommitted: 5, lastAction: null },
      { seat: 2, stack: 90, folded: false, streetCommitted: 10, lastAction: null },
      { seat: 0, stack: 100, folded: false, streetCommitted: 0, lastAction: null },
    ]);
    expect(getHoldemView(hand)).toMatchObject({ yourCards: null, legalActions: [] });
    expect(getHoldemView(hand, 1).legalActions).toEqual([]);
  });

  it("reports each seat's last action for the street and keeps folds across streets", () => {
    const lastActions = (hand: HoldemHand) =>
      getHoldemView(hand).players.map((p) => [p.seat, p.lastAction]);
    const preflop = play(start([200, 200, 200, 200]), [3, raise(30)], [0, call], [1, fold]);
    expect(lastActions(preflop)).toEqual([
      [1, 'fold'],
      [2, null],
      [3, 'raise'],
      [0, 'call'],
    ]);
    const flop = play(preflop, [2, call], [2, check], [3, raise(40)]);
    expect(getHoldemView(flop).street).toBe('flop');
    expect(lastActions(flop)).toEqual([
      [1, 'fold'],
      [2, 'check'],
      [3, 'bet'],
      [0, null],
    ]);
  });
});

describe('Pot-Limit sizing', () => {
  it('counts a call before capping a raise and uses the actual pot postflop', () => {
    const hand = start([200, 200, 200], { limit: 'pot-limit' });
    expect(legalHoldemActions(hand, 0)).toContainEqual({ type: 'raise-to', min: 20, max: 35 });
    expect(() => applyHoldemAction(hand, 0, raise(36))).toThrow('legal range');
    const flop = play(hand, [0, call], [1, call], [2, check]);
    expect(legalHoldemActions(flop, 1)).toContainEqual({ type: 'raise-to', min: 10, max: 30 });
    const bet = play(flop, [1, raise(20)]);
    expect(legalHoldemActions(bet, 2)).toContainEqual({ type: 'raise-to', min: 40, max: 90 });
  });

  describe('Fixed-Limit betting', () => {
    const limit = 'fixed-limit' as const;

    it('allows three raises preflop and keeps the cap after a later fold makes it heads-up', () => {
      const capped = play(
        start([200, 200, 200], { limit }),
        [0, raise(20)],
        [1, raise(30)],
        [2, raise(40)],
      );
      expect(legalHoldemActions(capped, 0)).toEqual([fold, { type: 'call', amount: 20 }]);
      expect(legalHoldemActions(play(capped, [0, fold]), 1)).toEqual([
        fold,
        { type: 'call', amount: 10 },
      ]);
    });

    it('permits a fourth raise if only two players could bet before hitting the cap', () => {
      const headsUp = play(
        start([200, 200, 200], { limit }),
        [0, raise(20)],
        [1, fold],
        [2, raise(30)],
        [0, raise(40)],
      );
      expect(legalHoldemActions(headsUp, 2)).toContainEqual({ type: 'raise-to', min: 50, max: 50 });
    });

    it('resets the preflop cap on the flop and doubles the fixed bet on the turn and river', () => {
      const flop = play(
        start([200, 200, 200], { limit }),
        [0, raise(20)],
        [1, raise(30)],
        [2, raise(40)],
        [0, call],
        [1, call],
      );
      expect(legalHoldemActions(flop, 1)).toContainEqual({ type: 'raise-to', min: 10, max: 10 });
      const turn = play(flop, [1, check], [2, check], [0, check]);
      expect(legalHoldemActions(turn, 1)).toContainEqual({ type: 'raise-to', min: 20, max: 20 });
      const river = play(turn, [1, check], [2, check], [0, check]);
      expect(legalHoldemActions(river, 1)).toContainEqual({ type: 'raise-to', min: 20, max: 20 });
    });

    it('completes an under-half wager but only reopens prior action at the half-bet threshold', () => {
      const shortBet = (amount: number) =>
        play(
          start([200, 200, 10 + amount, 200], { limit }),
          [3, call],
          [0, call],
          [1, call],
          [2, check],
          [1, check],
          [2, raise(amount)],
        );
      const four = shortBet(4);
      expect(legalHoldemActions(four, 3)).toContainEqual({ type: 'raise-to', min: 10, max: 10 });
      expect(legalHoldemActions(play(four, [3, call], [0, call]), 1)).toEqual([
        fold,
        { type: 'call', amount: 4 },
      ]);
      const five = shortBet(5);
      expect(legalHoldemActions(play(five, [3, call], [0, call]), 1)).toContainEqual({
        type: 'raise-to',
        min: 15,
        max: 15,
      });
    });
  });

  it('uses nominal short blinds preflop and actual contributions on the flop', () => {
    const hand = start([200, 2, 6, 200], { limit: 'pot-limit' });
    expect(getHoldemView(hand).pot).toBe(8);
    expect(legalHoldemActions(hand, 3)).toContainEqual({ type: 'raise-to', min: 20, max: 35 });
    const flop = play(hand, [3, call], [0, call]);
    expect(getHoldemView(flop).pot).toBe(28);
    expect(legalHoldemActions(flop, 3)).toContainEqual({ type: 'raise-to', min: 10, max: 28 });
  });
});
