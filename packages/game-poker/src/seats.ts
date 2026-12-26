export const MAX_SEATS = 8;

export const isSeat = (seat: number): boolean =>
  Number.isInteger(seat) && seat >= 0 && seat < MAX_SEATS;

export function clockwiseAfter<T extends { readonly seat: number }>(
  players: readonly T[],
  seat: number,
): T[] {
  const offset = (player: T) => (player.seat - seat + MAX_SEATS - 1) % MAX_SEATS;
  return [...players].sort((a, b) => offset(a) - offset(b));
}
