import type { BettingLimit } from '@game-night/game-poker';

export const limits: Record<BettingLimit, string> = {
  'no-limit': 'No-Limit',
  'pot-limit': 'Pot-Limit',
  'fixed-limit': 'Fixed-Limit',
};
