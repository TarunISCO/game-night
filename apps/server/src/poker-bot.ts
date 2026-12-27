import {
  evaluateHoldemHand,
  rankValue,
  type Card,
  type HandRank,
  type HoldemAction,
  type HoldemView,
} from '@game-night/game-poker';

const madeHandStrength: Record<HandRank['category'], number> = {
  'high-card': 0.13,
  'one-pair': 0.39,
  'two-pair': 0.58,
  'three-of-a-kind': 0.73,
  straight: 0.8,
  flush: 0.85,
  'full-house': 0.92,
  'four-of-a-kind': 0.98,
  'straight-flush': 1,
};

function startingStrength([left, right]: readonly [Card, Card]): number {
  const high = Math.max(rankValue(left), rankValue(right));
  const low = Math.min(rankValue(left), rankValue(right));
  const suited = left.suit === right.suit;
  if (high === low) return high >= 10 ? 0.83 : 0.52;
  if (high === 14 && low >= 12) return 0.8;
  if (high >= 12 && low >= 10) return 0.63;
  if (suited && (high === 14 || high - low === 1)) return 0.43;
  if (high >= 12 || high - low === 1) return 0.26;
  return 0.14;
}

export function chooseBotAction(
  view: Pick<HoldemView, 'yourCards' | 'board' | 'legalActions' | 'actingSeat' | 'players' | 'pot'>,
  roll: number,
): HoldemAction {
  const { yourCards, board, legalActions, actingSeat, players, pot } = view;
  if (!yourCards || legalActions.length === 0) throw new Error('Bot has no legal turn');
  const strength = board.length
    ? madeHandStrength[evaluateHoldemHand([...board, ...yourCards]).category]
    : startingStrength(yourCards);
  const opponents = players.filter((player) => !player.folded && player.seat !== actingSeat);
  const confidence = strength - (opponents.length - 1) * 0.045 + (roll - 0.5) * 0.08;
  const raise = legalActions.find((action) => action.type === 'raise-to');
  if (raise && confidence >= 0.74) return { type: 'raise-to', amount: raise.min };
  if (legalActions.some((action) => action.type === 'check')) return { type: 'check' };
  const call = legalActions.find((action) => action.type === 'call');
  if (call && confidence >= call.amount / (pot + call.amount)) return { type: 'call' };
  return { type: 'fold' };
}
