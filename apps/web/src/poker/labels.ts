import type { BettingLimit, PokerReaction } from '@game-night/game-poker';

export const limits: Record<BettingLimit, string> = {
  'no-limit': 'No-Limit',
  'pot-limit': 'Pot-Limit',
  'fixed-limit': 'Fixed-Limit',
};

export const reactionLabels: Record<PokerReaction, { name: string; emoji: string }> = {
  applause: { name: 'Applause', emoji: '👏' },
  heart: { name: 'Heart', emoji: '❤️' },
  laugh: { name: 'Laugh', emoji: '😂' },
  wow: { name: 'Wow', emoji: '😮' },
};
