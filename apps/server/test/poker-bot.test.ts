import type { Card, LegalHoldemAction } from '@game-night/game-poker';
import { expect, it } from 'vitest';
import { chooseBotAction } from '../src/poker-bot.js';

const card = (rank: Card['rank'], suit: Card['suit']): Card => ({ rank, suit });
const opponents = {
  actingSeat: 0,
  players: [
    { seat: 0, stack: 100, folded: false, streetCommitted: 0, lastAction: null },
    { seat: 4, stack: 60, folded: false, streetCommitted: 40, lastAction: 'raise' as const },
  ],
};

it('raises premium starting hands within the supplied legal bounds', () => {
  const action = chooseBotAction(
    {
      ...opponents,
      yourCards: [card('A', 'c'), card('K', 'h')],
      board: [],
      pot: 60,
      legalActions: [
        { type: 'fold' },
        { type: 'call', amount: 40 },
        { type: 'raise-to', min: 80, max: 80 },
      ],
    },
    0.5,
  );
  expect(action).toEqual({ type: 'raise-to', amount: 80 });
});

it('folds an expensive weak hand but calls the same hand when the pot odds improve', () => {
  const view = {
    ...opponents,
    yourCards: [card('7', 'c'), card('2', 'h')] as const,
    board: [card('A', 'd'), card('K', 's'), card('9', 'h')],
    pot: 60,
    legalActions: [{ type: 'fold' }, { type: 'call', amount: 40 }] satisfies LegalHoldemAction[],
  };
  expect(chooseBotAction(view, 0.5)).toEqual({ type: 'fold' });
  expect(chooseBotAction({ ...view, pot: 360 }, 0.5)).toEqual({ type: 'call' });
});
