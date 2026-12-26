import type { GameEngine } from '@game-night/engine-core';
import {
  applyHoldemAction,
  legalHoldemActions,
  startHoldemHand,
  type HoldemAction,
  type HoldemHand,
  type HoldemSetup,
  type LegalHoldemAction,
} from './hand.js';
import { getHoldemView, type HoldemView } from './view.js';

export const holdemEngine: GameEngine<
  HoldemSetup,
  HoldemHand,
  HoldemAction,
  LegalHoldemAction,
  HoldemView
> = {
  setup: startHoldemHand,
  legalActions: legalHoldemActions,
  applyAction: applyHoldemAction,
  view: getHoldemView,
  isTerminal: (hand) => hand.street === 'complete',
};
